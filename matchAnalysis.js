// Per-requirement match analysis driven by embeddings (no hardcoded skill lists).
//
// 1. The job posting is split into individual requirement / responsibility lines.
// 2. The candidate's resume is split into evidence items (skills, duties, education, summary).
// 3. Every line and item is embedded with the same Gemini model used for job/resume vectors.
// 4. Prose requirements use their closest resume evidence by cosine similarity;
//    short named skills need literal evidence before they count as covered.
// 5. The score is the weighted requirement coverage plus a small share of the
//    overall resume-to-job similarity from the stored embeddings.
//
// Results are cached in public.job_match_analysis and only recomputed when the
// job text, the resume, or the scoring settings change.

import { createHash } from 'node:crypto';
import { normalizeForEmbedding } from './embeddingText.js';

export const EMBEDDING_MODEL = 'gemini-embedding-2';
const ANALYSIS_VERSION = 7;
const EMBED_CONCURRENCY = 6; // parallel Gemini requests

// Similarity calibration for short text pairs. These are not domain rules: they
// translate cosine similarity into "how well is this requirement covered".
// Tune them with env vars after looking at the [match-analysis] dev logs.
const num = (name, fallback) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) ? value : fallback;
};
export const MATCH_SETTINGS = Object.freeze({
  floor: num('MATCH_SIM_FLOOR', 0.68), // at or below: no credit
  ceiling: num('MATCH_SIM_CEILING', 0.85), // at or above: full credit
  metAt: num('MATCH_SIM_MET', 0.8),
  partialAt: num('MATCH_SIM_PARTIAL', 0.73),
  coverageWeight: 0.85,
  overallWeight: 0.15,
  requirementWeight: 1,
  responsibilityWeight: 0.5,
  maxRequirements: 15,
  maxResponsibilities: 10,
  maxEvidence: 60,
});

const clamp01 = (value) => Math.max(0, Math.min(1, value));

/* ------------------------------------------------------------------ text splitting */

const decodeEntities = (text) => text
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'");

export function plainText(value) {
  return decodeEntities(String(value ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' '));
}

// The recruiter editor stores HTML. Embed the visible words so its tags and
// &nbsp; entities do not change the job vector when the wording is unchanged.
export function jobEmbeddingText({ title, work_type, employment_type, description, requirements, required_skills = [], preferred_skills = [] }) {
  const visible = (value) => plainText(value).split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
  return normalizeForEmbedding(`Job Title: ${title}. Work Type: ${work_type}, ${employment_type}. Description: ${visible(description)}. Requirements: ${visible(requirements)}. Required skills: ${required_skills.join(', ')}. Preferred skills: ${preferred_skills.join(', ')}`);
}

const wordCount = (text) => text.split(/\s+/).filter(Boolean).length;

// Short Title Case lines such as "Qualifications and Requirements" are headings.
const isHeading = (line) => wordCount(line) <= 5 && !/[.!?]$/.test(line)
  && line.split(/\s+/).every((word) => /^[A-Z&/]/.test(word) || /^(and|or|of|the|for|to|&)$/i.test(word));

const genericRequirementHeading = /^(?:(?:(?:minimum|required|preferred|technical|core)\s+)?(?:requirements?|qualifications?|skills?)|must[- ]?haves?|nice[- ]?to[- ]?haves?)$/i;

// Split posting copy into one line per bullet / sentence that says something.
export function splitLines(value, { allowShort = false } = {}) {
  const lines = [];
  const minWords = allowShort ? 1 : 3;
  for (const raw of plainText(value).split(/\n|•|▪|◦|·/)) {
    const line = raw.replace(/^\s*(?:[-*–]|\d+[.)])\s+/, '').replace(/\s+/g, ' ').trim();
    if (wordCount(line) < minWords || /:$/.test(line)
      || (allowShort ? genericRequirementHeading.test(line) : isHeading(line))) continue;
    // Long paragraphs become separate sentences so each one can be matched.
    const parts = wordCount(line) > 35 ? line.split(/(?<=[.!?])\s+(?=[A-Z])/) : [line];
    for (const part of parts) if (wordCount(part) >= minWords) lines.push(part.trim());
  }
  return [...new Set(lines)];
}

export function jobItems(job) {
  const { maxRequirements, maxResponsibilities, requirementWeight, responsibilityWeight } = MATCH_SETTINGS;
  const requiredSkills = (Array.isArray(job.required_skills) ? job.required_skills : [])
    .map((text) => ({ text, source: 'required_skill', weight: requirementWeight }));
  const preferredSkills = (Array.isArray(job.preferred_skills) ? job.preferred_skills : [])
    .map((text) => ({ text, source: 'preferred_skill', weight: responsibilityWeight }));
  const requirements = splitLines(job.requirements, { allowShort: true }).slice(0, maxRequirements)
    .map((text) => ({ text, source: 'requirement', weight: requirementWeight }));
  const seen = new Set(requirements.map((item) => item.text));
  const responsibilities = splitLines(job.description).filter((text) => !seen.has(text))
    .slice(0, maxResponsibilities)
    .map((text) => ({ text, source: 'description', weight: responsibilityWeight }));
  return [...requiredSkills, ...requirements, ...preferredSkills, ...responsibilities];
}

const asArray = (value) => (Array.isArray(value) ? value : []);
const skillName = (skill) => (typeof skill === 'string' ? skill : skill?.name || '').trim();

export function resumeItems(profile) {
  const resume = profile?.resume_data && typeof profile.resume_data === 'object' ? profile.resume_data : {};
  const items = [];
  const add = (text, type) => {
    const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
    if (clean && !items.some((item) => item.text === clean)) items.push({ text: clean, type });
  };

  const summary = resume.summary ?? resume.professionalSummary ?? profile?.summary ?? '';
  for (const sentence of plainText(summary).split(/(?<=[.!?])\s+/)) if (wordCount(sentence) >= 3) add(sentence, 'summary');

  for (const entry of Array.isArray(resume.experience) ? resume.experience : asArray(profile?.experience)) {
    const title = [entry?.title, entry?.company && `at ${entry.company}`].filter(Boolean).join(' ');
    if (title) add(title, 'experience');
    const duties = [...asArray(entry?.responsibilities), entry?.description].filter(Boolean);
    for (const duty of duties) add(entry?.title ? `${entry.title}: ${duty}` : duty, 'experience');
  }

  for (const entry of Array.isArray(resume.education) ? resume.education : asArray(profile?.education)) {
    add([entry?.degree, entry?.degreeLevel, entry?.fieldOfStudy || entry?.field, entry?.school && `from ${entry.school}`]
      .filter(Boolean).join(' '), 'education');
  }

  const skills = [...new Set(asArray(Array.isArray(resume.skills) ? resume.skills : profile?.skills)
    .map(skillName).filter(Boolean))];
  for (const skill of skills) add(skill, 'skill');

  return items.slice(0, MATCH_SETTINGS.maxEvidence);
}

/* ------------------------------------------------------------------ math */

export function cosine(left, right) {
  if (!left || !right || left.length !== right.length || !left.length) return null;
  let dot = 0; let l = 0; let r = 0;
  for (let i = 0; i < left.length; i += 1) {
    dot += left[i] * right[i]; l += left[i] * left[i]; r += right[i] * right[i];
  }
  const denominator = Math.sqrt(l * r);
  return denominator > 0 ? dot / denominator : null;
}

// pgvector values come back from PostgREST as a "[0.1,0.2,...]" string.
export function parseVector(value) {
  if (Array.isArray(value)) return value.map(Number);
  if (typeof value === 'string' && value.trim().startsWith('[')) {
    try { return JSON.parse(value).map(Number); } catch { return null; }
  }
  return null;
}

const credit = (similarity) => clamp01((similarity - MATCH_SETTINGS.floor) / (MATCH_SETTINGS.ceiling - MATCH_SETTINGS.floor));
const statusFor = (similarity) => (similarity >= MATCH_SETTINGS.metAt ? 'met'
  : similarity >= MATCH_SETTINGS.partialAt ? 'partial' : 'missing');

const evidenceWords = (text) => String(text || '').toLowerCase().match(/[a-z][a-z0-9+#.]*/g) || [];
const namedSkillRequirement = (requirement) => ['required_skill', 'preferred_skill'].includes(requirement.source)
  || (requirement.source === 'requirement' && wordCount(requirement.text) <= 2
    && /^[\p{L}\p{N}+#. /-]+$/u.test(requirement.text)
    && !/\b(years?|degree|experience|license|certification)\b/i.test(requirement.text));
const namedSkillEvidence = (name, evidence) => {
  const tokens = String(name).normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}+#]+/gu) || [];
  if (!tokens.length) return null;
  const escaped = tokens.map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}+#])${escaped.join('[\\s.\\/-]*')}(?![\\p{L}\\p{N}+#])`, 'iu');
  return evidence.find((item) => pattern.test(item.text)) || null;
};
const singular = (word) => word.length > 4 && word.endsWith('s') ? word.slice(0, -1) : word;
const genericWords = new Set(['ability', 'about', 'after', 'also', 'clear', 'clearly', 'degree', 'equivalent',
  'experience', 'hands', 'have', 'least', 'more', 'practical', 'required', 'skill', 'skills', 'their',
  'with', 'work', 'write', 'year', 'years']);

// Education is structured evidence. A degree in the named field should not be
// discarded because a long requirement sentence embeds below a cosine cutoff.
function explicitDegreeEvidence(requirement, evidence) {
  const lower = requirement.toLowerCase();
  if (!/\b(degree|diploma|bachelor|master|doctorate)\b/.test(lower)) return null;
  const requiredLevel = /\b(?:master|masters)\b/.test(lower) ? 'master'
    : /\b(?:bachelor|bachelors)\b/.test(lower) ? 'bachelor'
      : /\b(?:doctorate|doctoral|phd)\b/.test(lower) ? 'doctorate' : '';
  const degreeClause = lower.split(/\bor\b/)[0];
  const beforeDegree = degreeClause.split(/\b(?:degree|diploma)\b/)[0];
  const afterDegree = degreeClause.match(/\b(?:degree|diploma)\s+in\s+([^,.;]+)/)?.[1] || '';
  const fieldText = afterDegree || beforeDegree;
  const fieldWords = evidenceWords(fieldText).map(singular)
    .filter((word) => word.length > 2 && !genericWords.has(word)
      && !['the', 'bachelor', 'bachelors', 'master', 'masters'].includes(word));
  return evidence.find((item) => item.type === 'education'
    && /\b(degree|diploma|bachelor|master|doctorate)\b/i.test(item.text)
    && (!requiredLevel || (requiredLevel === 'doctorate'
      ? /\b(?:doctorate|doctoral|phd)\b/i.test(item.text)
      : new RegExp(`\\b${requiredLevel}`).test(item.text.toLowerCase())))
    && (!fieldWords.length || evidenceWords(item.text).map(singular).join(' ').includes(fieldWords.join(' ')))) || null;
}

function relatedTextEvidence(requirement, evidence, similarity) {
  if (similarity < 0.7) return null;
  if (/\b(degree|diploma|bachelor|master|doctorate)\b/i.test(requirement)) return null;
  const clauses = requirement.split(/\s+and\s+/i);
  const terms = clauses.map((clause) => evidenceWords(clause).map(singular)
    .filter((word) => word.length >= 4 && !genericWords.has(word)));
  return evidence.find((item) => terms.some((clauseWords) => clauseWords.some((word) =>
    evidenceWords(item.text).map(singular).includes(word)))) || null;
}

/** Pure scoring step: requirement vectors vs. resume vectors. */
export function scoreAnalysis({ requirements, evidence, overallSimilarity }) {
  const rows = requirements.map((requirement) => {
    let best = null;
    for (const item of evidence) {
      const similarity = cosine(requirement.vector, item.vector);
      if (similarity != null && (!best || similarity > best.similarity)) best = { item, similarity };
    }
    const similarity = best?.similarity ?? 0;
    if (namedSkillRequirement(requirement)) {
      const support = namedSkillEvidence(requirement.text, evidence);
      return {
        text: requirement.text, source: requirement.source, weight: requirement.weight,
        similarity: Math.round(similarity * 1000) / 1000,
        credit: support ? 1 : 0, status: support ? 'met' : 'missing',
        matchMethod: 'named_skill', evidence: support?.text || null,
        evidenceType: support?.type || null,
      };
    }
    let status = best ? statusFor(similarity) : 'missing';
    let matchMethod = 'embedding';
    let support = status !== 'missing' ? best?.item : null;
    if (status !== 'met') {
      const degree = explicitDegreeEvidence(requirement.text, evidence);
      if (degree) {
        // A degree proves only that part of a conjunctive requirement.
        status = /\band\b/i.test(requirement.text) ? 'partial' : 'met';
        matchMethod = 'explicit';
        support = degree;
      } else if (status === 'missing') {
        const related = relatedTextEvidence(requirement.text, evidence, similarity);
        if (related) {
          status = 'partial';
          matchMethod = 'explicit';
          support = related;
        }
      }
    }
    const rowCredit = status === 'met' && matchMethod === 'explicit' ? 1
      : status === 'partial' && matchMethod === 'explicit' ? Math.max(0.5, credit(similarity))
        : credit(similarity);
    return {
      text: requirement.text,
      source: requirement.source,
      weight: requirement.weight,
      similarity: Math.round(similarity * 1000) / 1000,
      credit: Math.round(rowCredit * 1000) / 1000,
      status,
      matchMethod,
      evidence: support?.text || null,
      evidenceType: support?.type || null,
    };
  });

  const totalWeight = rows.reduce((sum, row) => sum + row.weight, 0);
  const overall = Number.isFinite(overallSimilarity) ? clamp01(overallSimilarity) : 0;
  const coverage = totalWeight ? rows.reduce((sum, row) => sum + row.credit * row.weight, 0) / totalWeight : 0;
  const hasEvidence = evidence.length > 0;
  const score = hasEvidence
    ? Math.round(100 * clamp01(MATCH_SETTINGS.coverageWeight * coverage + MATCH_SETTINGS.overallWeight * overall))
    : 0;

  return {
    score,
    coverage: Math.round(coverage * 1000) / 1000,
    overallSimilarity: Number.isFinite(overallSimilarity) ? Math.round(overallSimilarity * 1000) / 1000 : null,
    requirements: rows,
  };
}

/* ------------------------------------------------------------------ embeddings + cache */

// Wrap low-level errors (e.g. Node's bare "fetch failed") with the step that
// failed and the underlying network cause, so the UI and logs are actionable.
function stepError(step, error) {
  const cause = error?.cause;
  const causeText = cause ? (cause.code || cause.message || String(cause)) : '';
  const base = error?.message || String(error);
  const details = error?.details || error?.hint || '';
  const wrapped = new Error(`${step} failed: ${base}${causeText ? ` (${causeText})` : ''}${details ? ` - ${details}` : ''}`);
  wrapped.cause = error;
  return wrapped;
}

// Network blips (DNS hiccups, timeouts, resets) and Gemini overload are worth retrying.
const TRANSIENT_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET', 'UND_ERR_HEADERS_TIMEOUT']);
const isTransient = (error) => TRANSIENT_CODES.has(error?.cause?.code)
  || [429, 500, 503].includes(error?.status) || error?.message === 'fetch failed';

// gemini-embedding-2 combines all parts of one request into a single vector,
// so every text is embedded in its own request. Vectors are kept in memory so
// the same resume line or job line is only embedded once per server run.
const vectorCache = new Map();
const VECTOR_CACHE_LIMIT = 5000;

async function embedOne(ai, text) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const result = await ai.models.embedContent({ model: EMBEDDING_MODEL, contents: normalizeForEmbedding(text) });
      const values = result?.embeddings?.[0]?.values;
      if (!Array.isArray(values) || !values.length) throw new Error('Embedding service returned no vector.');
      return values;
    } catch (error) {
      if (attempt >= 4 || !isTransient(error)) throw stepError('Gemini embedding request', error);
      const wait = (error?.status === 429 ? 3000 : 1000) * attempt;
      console.warn(`[match-analysis] Gemini request failed (${error.cause?.code || error.status || error.message}), retrying in ${wait / 1000}s...`);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

async function embedTexts(ai, texts) {
  const normalizedTexts = texts.map(normalizeForEmbedding);
  const missing = [...new Set(normalizedTexts)].filter((text) => !vectorCache.has(text));
  let next = 0;
  const worker = async () => {
    while (next < missing.length) {
      const text = missing[next];
      next += 1;
      const vector = await embedOne(ai, text);
      if (vectorCache.size >= VECTOR_CACHE_LIMIT) vectorCache.delete(vectorCache.keys().next().value);
      vectorCache.set(text, vector);
    }
  };
  await Promise.all(Array.from({ length: Math.min(EMBED_CONCURRENCY, missing.length) }, worker));
  return normalizedTexts.map((text) => vectorCache.get(text));
}

function inputHash(job, jobList, evidence, resumeEmbedding) {
  const { maxEvidence, ...settings } = MATCH_SETTINGS; // eslint-disable-line no-unused-vars
  return createHash('sha256').update(JSON.stringify({
    v: ANALYSIS_VERSION, model: EMBEDDING_MODEL, settings,
    title: job.title,
    jobEmbedding: job.job_embedding,
    resumeEmbedding,
    job: jobList.map(({ text, source }) => [text, source]),
    resume: evidence.map(({ text, type }) => [text, type]),
  })).digest('hex');
}

const toResult = (row) => ({
  jobId: row.job_id,
  score: row.score,
  coverage: row.coverage,
  overallSimilarity: row.overall_similarity,
  requirements: row.requirements || [],
  computedAt: row.computed_at,
});

/**
 * Analyse how well a candidate matches each job. Returns { [jobId]: result }.
 * Cached results are reused when nothing relevant has changed.
 */
export async function analyzeJobsForCandidate({ supabase, ai, candidateId, jobIds }) {
  const [{ data: profile, error: profileError }, { data: jobs, error: jobsError }, { data: cached, error: cacheError }] = await Promise.all([
    supabase.from('candidate_profiles').select('*').eq('id', candidateId).maybeSingle(),
    supabase.from('job_postings')
      .select('id,title,description,requirements,required_skills,preferred_skills,job_embedding,status,is_archived')
      .in('id', jobIds),
    supabase.from('job_match_analysis').select('*').eq('candidate_id', candidateId).in('job_id', jobIds),
  ]);
  if (profileError) throw stepError('Supabase read of candidate_profiles', profileError);
  if (jobsError) throw stepError('Supabase read of job_postings', jobsError);
  if (cacheError) throw stepError('Supabase read of job_match_analysis (has the migration been run?)', cacheError);

  const evidence = resumeItems(profile);
  const cacheByJob = new Map((cached || []).map((row) => [row.job_id, row]));
  const results = {};
  const pending = [];

  for (const job of jobs || []) {
    if (job.status && job.status !== 'active') continue;
    if (job.is_archived) continue;
    const items = jobItems(job);
    const hash = inputHash(job, items, evidence, profile?.resume_embedding);
    const hit = cacheByJob.get(job.id);
    if (hit && hit.input_hash === hash) results[job.id] = toResult(hit);
    else pending.push({ job, items, hash });
  }
  if (!pending.length) return results;

  // One embedding batch for the resume and every uncached job's lines.
  const resumeTexts = evidence.map((item) => item.text);
  const jobTexts = pending.flatMap(({ items }) => items.map((item) => item.text));
  const vectors = await embedTexts(ai, [...resumeTexts, ...jobTexts]);
  const evidenceVectors = evidence.map((item, index) => ({ ...item, vector: vectors[index] }));
  const resumeVector = parseVector(profile?.resume_embedding);

  let offset = resumeTexts.length;
  const rows = [];
  for (const { job, items, hash } of pending) {
    const requirements = items.map((item, index) => ({ ...item, vector: vectors[offset + index] }));
    offset += items.length;
    const overallSimilarity = cosine(resumeVector, parseVector(job.job_embedding));
    const analysis = scoreAnalysis({ requirements, evidence: evidenceVectors, overallSimilarity: overallSimilarity ?? NaN });

    if (process.env.NODE_ENV !== 'production') {
      console.log(`[match-analysis] ${job.title}: score ${analysis.score}, coverage ${analysis.coverage}, overall ${analysis.overallSimilarity}`);
      for (const row of analysis.requirements) console.log(`  ${row.similarity.toFixed(3)} ${row.status.padEnd(7)} ${row.text.slice(0, 70)}`);
    }

    const row = {
      candidate_id: candidateId,
      job_id: job.id,
      input_hash: hash,
      score: analysis.score,
      coverage: analysis.coverage,
      overall_similarity: analysis.overallSimilarity,
      requirements: analysis.requirements,
      computed_at: new Date().toISOString(),
    };
    rows.push(row);
    results[job.id] = toResult(row);
  }

  const { error: saveError } = await supabase.from('job_match_analysis').upsert(rows, { onConflict: 'candidate_id,job_id' });
  if (saveError) throw stepError('Supabase write of job_match_analysis', saveError);
  return results;
}
