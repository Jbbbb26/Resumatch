import { profileFullName, uploadResumeVersion } from './src/data/activeResume.js';
// PUT /api/resume: read a candidate's PDF resume with Gemini and fill in
// their profile. When the resume can't be read, the response says why and what
// to do next: { success: false, code, message, nextStep, retryable }.
import { filterResumeSkills } from './src/data/skillFilters.js';
import { normalizeWorkDate } from './src/data/profileValidation.js';
import { validateLocation, validatePhone } from './src/data/validation.js';
import { resumeEmbeddingText } from './embeddingText.js';

export const MAX_RESUME_BYTES = 10 * 1024 * 1024;
// Measured 17 Dec 2026 on a demo resume: gemini-3.5-flash-lite read it in
// 1.2-1.8 s; gemini-3.6-flash took 55-225 s for the same result (and often did
// not answer a one-line prompt within 20 s), which broke the 5-second target.
const PARSE_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_PARSE_MODEL = 'gemini-3.1-flash-lite';
const PARSE_CONFIG = { responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: 'low' } };
// One model call may take this long before the other model is tried.
export const PARSE_ATTEMPT_TIMEOUT_MS = 12_000;
const EMBEDDING_MODEL = 'gemini-embedding-2';
// Reading (and retrying) must finish well inside the 60-second requirement;
// past this the candidate gets a clear error and can try again.
export const RESUME_AI_DEADLINE_MS = 25_000;

export const RESUME_ERRORS = Object.freeze({
  FILE_MISSING: {
    status: 404, retryable: false,
    message: "We couldn't find the resume file you uploaded.",
    nextStep: 'Upload your resume again.',
  },
  TOO_LARGE: {
    status: 413, retryable: false,
    message: 'Your resume file is larger than 10 MB.',
    nextStep: 'Save a smaller PDF (for example, without large images) and upload it again.',
  },
  NOT_PDF: {
    status: 422, retryable: false,
    message: "This file isn't a readable PDF.",
    nextStep: 'Open your resume in Word or Google Docs, choose File → Download/Save as → PDF, and upload that file.',
  },
  PASSWORD_PROTECTED: {
    status: 422, retryable: false,
    message: 'Your PDF is password-protected, so it can’t be read.',
    nextStep: 'Open it, choose Print → Save as PDF to make an unprotected copy, and upload that copy.',
  },
  NO_TEXT: {
    status: 422, retryable: false,
    message: "We couldn't find any resume details in this file.",
    nextStep: 'It may be a scanned image or a photo. Upload a PDF exported from Word or Google Docs, or click "Edit Data" to fill in your details yourself.',
  },
  INVALID_RESULT: {
    status: 502, retryable: true,
    message: 'The resume reader returned an incomplete result.',
    nextStep: 'Choose the PDF again to retry. If it keeps happening, fill in your details manually.',
  },
  NOT_A_RESUME: {
    status: 422, retryable: false,
    message: "This file doesn't look like a resume or CV.",
    nextStep: 'Check that you picked the right file, then upload your resume.',
  },
  READER_BUSY: {
    status: 503, retryable: true,
    message: 'The resume reader is busy right now.',
    nextStep: 'Click "Try again" in a minute.',
  },
  READER_UNREACHABLE: {
    status: 503, retryable: true,
    message: "We couldn't reach the resume reader.",
    nextStep: 'Check your connection and click "Try again".',
  },
  READER_SLOW: {
    status: 504, retryable: true,
    message: 'Reading your resume took too long.',
    nextStep: 'Click "Try again". If it keeps happening, upload a smaller PDF or click "Fill in my details manually".',
  },
  SAVE_FAILED: {
    status: 500, retryable: true,
    message: "We read your resume but couldn't save the details to your profile.",
    nextStep: 'Click "Try again".',
  },
  UNKNOWN: {
    status: 500, retryable: true,
    message: 'Something went wrong while reading your resume.',
    nextStep: 'Click "Try again". If it keeps happening, upload a different PDF or click "Edit Data" to fill in your details yourself.',
  },
});

export class ResumeReadError extends Error {
  constructor(code, cause) {
    super(RESUME_ERRORS[code]?.message || code);
    this.code = code;
    this.cause = cause;
  }
}

const NETWORK_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET', 'UND_ERR_HEADERS_TIMEOUT']);

/** Map a Gemini SDK error to one of the RESUME_ERRORS codes. */
export function classifyAiError(error) {
  if (error instanceof ResumeReadError) return error.code;
  const status = Number(error?.status);
  const text = String(error?.message || '');
  if (status === 429 || status === 503 || /overloaded|resource exhausted|unavailable/i.test(text)) return 'READER_BUSY';
  if (NETWORK_CODES.has(error?.cause?.code) || text === 'fetch failed') return 'READER_UNREACHABLE';
  if (status === 400 && /pdf|document|mime|invalid argument|unable to process|no pages/i.test(text)) return 'NOT_PDF';
  return 'UNKNOWN';
}

const isTransient = (error) => ['READER_BUSY', 'READER_UNREACHABLE'].includes(classifyAiError(error));

async function withRetries(task, attempts = 3) {
  let delay = 2000;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await task();
    } catch (error) {
      if (attempt >= attempts || !isTransient(error)) throw error;
      console.warn(`Gemini request failed (${error?.status || error?.cause?.code || error?.message}). Retrying in ${delay / 1000}s...`);
      await new Promise((resolve) => setTimeout(resolve, delay));
      delay *= 2;
    }
  }
}

/** Reject with READER_SLOW if the task is still running after ms. */
export function withDeadline(task, ms = RESUME_AI_DEADLINE_MS) {
  let timer;
  return Promise.race([
    Promise.resolve().then(task),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new ResumeReadError('READER_SLOW')), ms); }),
  ]).finally(() => clearTimeout(timer));
}

/** Try another PDF-capable model when the main one is busy, missing or too slow. */
export async function generateResumeContent(ai, contents, attemptMs = PARSE_ATTEMPT_TIMEOUT_MS) {
  const attempt = (model) => withDeadline(() => ai.models.generateContent({ model, contents, config: PARSE_CONFIG }), attemptMs);
  try {
    return await attempt(PARSE_MODEL);
  } catch (error) {
    const slow = error instanceof ResumeReadError && error.code === 'READER_SLOW';
    if (!slow && classifyAiError(error) !== 'READER_BUSY' && Number(error?.status) !== 404) throw error;
    console.warn(`Resume model ${PARSE_MODEL} ${slow ? 'too slow' : `unavailable (${error?.status || 'unknown status'})`}; trying ${FALLBACK_PARSE_MODEL}.`);
    return withRetries(() => attempt(FALLBACK_PARSE_MODEL), 2);
  }
}

/** Quick checks on the raw file before sending it to Gemini. */
export function inspectPdf(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new ResumeReadError('NOT_PDF');
  if (buffer.length > MAX_RESUME_BYTES) throw new ResumeReadError('TOO_LARGE');
  const head = buffer.subarray(0, 1024).toString('latin1');
  if (!head.includes('%PDF-')) throw new ResumeReadError('NOT_PDF');
  const tail = buffer.subarray(Math.max(0, buffer.length - 4096)).toString('latin1');
  const end = /startxref\s+(\d+)\s+%%EOF[\s\x00]*$/.exec(tail);
  const offset = Number(end?.[1]);
  const xref = Number.isSafeInteger(offset) && offset > 0 && offset < buffer.length
    ? buffer.subarray(offset, Math.min(buffer.length, offset + 4096)).toString('latin1') : '';
  const document = buffer.toString('latin1');
  if (!/\/Root\s+\d+\s+\d+\s+R\b/.test(document)
    || (!/^xref\b[\s\S]*?\btrailer\b/.test(xref)
      && !/^\d+\s+\d+\s+obj\b[\s\S]*?\/Type\s*\/XRef\b/.test(xref))) {
    throw new ResumeReadError('NOT_PDF');
  }
  return { encrypted: document.includes('/Encrypt') };
}

const PROMPT = `
You are an expert HR parsing AI. Read the attached resume document and extract the data into a strict JSON object.
Only return valid JSON, no markdown formatting or extra text.

If the document is clearly not a resume or CV, return exactly {"error": "not_a_resume"}.
If you cannot read any text in it (for example it is a blank page or an unreadable image), return exactly {"error": "unreadable"}.
Do not include spoken languages such as English, Filipino, or Tagalog in skills.
Extract the candidate's own phone number and current city or location if clearly present.
Do not use an employer's contact information or a job's work arrangement as the candidate's location.
Use an empty string for phone or location when missing or uncertain; never guess.

Required JSON Structure:
{
  "experience": [
    { "title": "Job Title", "company": "Company Name", "startDate": "YYYY", "endDate": "YYYY", "responsibilities": ["task 1", "task 2"] }
  ],
  "education": [
    { "degree": "Degree Name", "school": "School Name", "year": "YYYY-YYYY" }
  ],
  "skills": ["Skill 1", "Skill 2"],
  "phone": "+63 917 123 4567 or empty string",
  "location": "Candidate city or area, province or empty string"
}
`;
export const RESUME_PARSE_PROMPT = PROMPT;

export function normalizeResumeContact(parsed) {
  const phone = typeof parsed?.phone === 'string' ? parsed.phone.trim() : '';
  const location = typeof parsed?.location === 'string' ? parsed.location.trim() : '';
  return {
    phone: phone && !validatePhone(phone, false) ? phone : '',
    location: location && !validateLocation(location, 'Location', false) ? location : '',
  };
}

export function mergeResumeContact(existing, extracted) {
  return {
    phone: String(existing?.phone || '').trim() || extracted.phone || '',
    location: String(existing?.location || '').trim() || extracted.location || '',
  };
}

const resumeText = (value) => typeof value === 'string' ? value.trim() : '';

function normalizeExperience(value) {
  return (Array.isArray(value) ? value : []).flatMap((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
    const title = resumeText(entry.title);
    if (!title) return [];
    return [{
      title,
      company: resumeText(entry.company),
      startDate: normalizeWorkDate(resumeText(entry.startDate)),
      endDate: normalizeWorkDate(resumeText(entry.endDate)),
      responsibilities: (Array.isArray(entry.responsibilities) ? entry.responsibilities : [])
        .map(resumeText).filter(Boolean),
    }];
  });
}

function normalizeEducation(value) {
  return (Array.isArray(value) ? value : []).flatMap((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
    const degree = resumeText(entry.degree);
    const school = resumeText(entry.school);
    if (!degree && !school) return [];
    return [{ degree, school, year: resumeText(entry.year) }];
  });
}

/** Turn Gemini's reply into resume data, or throw a ResumeReadError. */
export function interpretReply(text) {
  const raw = String(text || '').replace(/```(?:json)?/gi, '').trim();
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) { try { parsed = JSON.parse(match[0]); } catch { parsed = null; } }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new ResumeReadError('INVALID_RESULT');
  if (parsed.error === 'not_a_resume') throw new ResumeReadError('NOT_A_RESUME');
  if (parsed.error === 'unreadable') throw new ResumeReadError('NO_TEXT');
  if (parsed.error) throw new ResumeReadError('INVALID_RESULT');

  const data = {
    experience: normalizeExperience(parsed.experience),
    education: normalizeEducation(parsed.education),
    skills: filterResumeSkills(parsed.skills),
    ...normalizeResumeContact(parsed),
  };
  if (!data.experience.length && !data.education.length && !data.skills.length) throw new ResumeReadError('INVALID_RESULT');
  return data;
}

export function createParseResumeHandler({ supabase, ai, deadlineMs = RESUME_AI_DEADLINE_MS }) {
  const fail = (res, code, cause) => {
    const info = RESUME_ERRORS[code] || RESUME_ERRORS.UNKNOWN;
    console.error(`Resume read failed [${code}]:`, cause?.message || cause || '');
    return res.status(info.status).json({
      success: false, code, message: info.message, nextStep: info.nextStep, retryable: info.retryable,
      error: info.message, // kept for older clients
    });
  };

  return async function parseResumeHandler(req, res) {
    if (req.method !== 'PUT') {
      return res.status(405).json({ success: false, message: 'Use the resume upload endpoint.' });
    }
    const userId = req.user.id;
    let originalFileName;
    try { originalFileName = decodeURIComponent(req.headers['x-resume-filename'] || ''); }
    catch { return fail(res, 'NOT_PDF'); }
    if (!/\.pdf$/i.test(originalFileName) || !Buffer.isBuffer(req.body)) return fail(res, 'NOT_PDF');
    console.log(`Processing resume for user: ${userId}`);

    const buffer = req.body;
    const bucket = supabase.storage.from('resumes');

    try {
      const { encrypted } = inspectPdf(buffer);
      if (encrypted) throw new ResumeReadError('PASSWORD_PROTECTED');
    } catch (error) {
      return fail(res, classifyAiError(error), error);
    }

    // Reading the profile and storing the file don't depend on Gemini's answer, so they run
    // while Gemini reads the PDF instead of after it. Settles to { ok, existing, fileName } or { ok: false, error }.
    const storing = (async () => {
      const { data: existing, error: existingError } = await supabase.from('candidate_profiles')
        .select('resume_data, phone, location, firstName, lastName').eq('id', userId).maybeSingle();
      if (existingError) throw existingError;
      if (!existing) throw new Error('Candidate profile is unavailable.');
      const { path: fileName, error: uploadError } = await uploadResumeVersion(bucket, userId, profileFullName(existing), buffer);
      if (uploadError) throw uploadError;
      return { ok: true, existing, fileName };
    })().catch((error) => ({ ok: false, error }));

    let structuredData;
    let vectorArray;
    try {
      ({ structuredData, vectorArray } = await withDeadline(async () => {
        const response = await generateResumeContent(ai,
          [{ inlineData: { data: buffer.toString('base64'), mimeType: 'application/pdf' } }, PROMPT]);
        const data = interpretReply(response?.text);
        const embeddingResult = await withRetries(() => ai.models.embedContent({ model: EMBEDDING_MODEL, contents: resumeEmbeddingText(data) }));
        const vector = embeddingResult?.embeddings?.[0]?.values;
        if (!Array.isArray(vector)) throw new Error('Embedding service returned no vector.');
        return { structuredData: data, vectorArray: vector };
      }, deadlineMs));
    } catch (error) {
      // The resume could not be read: don't keep the file that was stored alongside.
      const stored = await storing;
      if (stored.ok) await bucket.remove([stored.fileName]).catch(() => {});
      return fail(res, classifyAiError(error), error);
    }

    const stored = await storing;
    if (!stored.ok) return fail(res, 'SAVE_FAILED', stored.error);
    const { existing, fileName } = stored;
    try {
      // Keep the candidate's personal/social links; they don't come from the resume.
      const links = existing?.resume_data?.links;
      const displayName = originalFileName.split(/[\\/]/).pop().trim().slice(0, 255);
      const { phone: extractedPhone, location: extractedLocation, ...resumeFields } = structuredData;
      const contact = mergeResumeContact(existing, { phone: extractedPhone, location: extractedLocation });
      const resumeData = {
        ...resumeFields,
        activeFile: { name: fileName, metadata: { size: buffer.length } },
        ...(links && { links }),
        ...(displayName && { originalFileName: displayName }),
      };

      const update = supabase.from('candidate_profiles').update({
        resume_data: resumeData,
        skills: structuredData.skills,
        experience: structuredData.experience,
        education: structuredData.education,
        ...(extractedPhone && !String(existing?.phone || '').trim() ? { phone: extractedPhone } : {}),
        ...(extractedLocation && !String(existing?.location || '').trim() ? { location: extractedLocation } : {}),
        resume_embedding: vectorArray,
        resume_status: 'Parsed successfully',
        last_synced: new Date().toISOString(),
      }).eq('id', userId);
      const { data: saved, error: updateError } = await update.select('id').maybeSingle();
      if (updateError || !saved) {
        // If the server confirmed failure, the file was never made active.
        if (!updateError || updateError.code) await bucket.remove([fileName]);
        throw updateError || new Error('Candidate profile is unavailable.');
      }
      console.log('Resume parsed and vectorized.');
      return res.json({ success: true, data: { ...resumeData, ...contact }, message: 'Resume parsed and vectorized successfully.' });
    } catch (error) {
      return fail(res, 'SAVE_FAILED', error);
    }
  };
}
