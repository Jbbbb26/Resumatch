import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeJobsForCandidate, jobEmbeddingText, scoreAnalysis } from '../matchAnalysis.js';

const vectorAt = (similarity) => [similarity, Math.sqrt(1 - similarity ** 2)];
const requirement = (text) => ({ text, source: 'requirement', weight: 1, vector: [1, 0] });
const evidence = (text, type, similarity) => ({ text, type, vector: vectorAt(similarity) });

test('recognizes a named degree even when embedding similarity is low', () => {
  const result = scoreAnalysis({
    requirements: [requirement('A computer science degree or equivalent practical experience is welcome.')],
    evidence: [evidence('Bachelor of Science in Computer Science from Metro Manila Technical College', 'education', 0.64)],
    overallSimilarity: NaN,
  });
  assert.equal(result.requirements[0].status, 'met');
  assert.equal(result.requirements[0].evidenceType, 'education');
  assert.equal(result.requirements[0].credit, 1);
});

test('does not treat an unrelated degree as satisfying a named field', () => {
  const result = scoreAnalysis({
    requirements: [requirement('A nursing degree is required.')],
    evidence: [evidence('Bachelor of Science in Computer Science', 'education', 0.64)],
    overallSimilarity: NaN,
  });
  assert.equal(result.requirements[0].status, 'missing');
});

test('does not confuse computer engineering with computer science', () => {
  const result = scoreAnalysis({
    requirements: [requirement('A computer science degree is required.')],
    evidence: [evidence('Bachelor of Science in Computer Engineering', 'education', 0.64)],
    overallSimilarity: NaN,
  });
  assert.equal(result.requirements[0].status, 'missing');
});

test('does not count a bachelor degree as a required master degree', () => {
  const result = scoreAnalysis({
    requirements: [requirement('A master degree in computer science is required.')],
    evidence: [evidence('Bachelor of Science in Computer Science', 'education', 0.64)],
    overallSimilarity: NaN,
  });
  assert.equal(result.requirements[0].status, 'missing');
});

test('a degree alone only partly covers a degree plus experience requirement', () => {
  const result = scoreAnalysis({
    requirements: [requirement('A computer science degree and five years of experience are required.')],
    evidence: [evidence('Bachelor of Science in Computer Science', 'education', 0.64)],
    overallSimilarity: NaN,
  });
  assert.equal(result.requirements[0].status, 'partial');
  assert.equal(result.requirements[0].credit, 0.5);
});

test('marks explicitly related test work as partial when the full requirement is not shown', () => {
  const result = scoreAnalysis({
    requirements: [requirement('Ability to write automated tests and explain technical decisions clearly.')],
    evidence: [evidence('Junior Software Developer: Added Jest tests and reviewed pull requests through Git.', 'experience', 0.72)],
    overallSimilarity: NaN,
  });
  assert.equal(result.requirements[0].status, 'partial');
  assert.match(result.requirements[0].evidence, /Jest tests/);
  assert.equal(result.requirements[0].credit, 0.5);
});

test('does not override a low similarity result based on a shared generic term', () => {
  const result = scoreAnalysis({
    requirements: [requirement('Ability to write automated tests and explain technical decisions clearly.')],
    evidence: [evidence('Junior Software Developer: Added Jest tests.', 'experience', 0.5)],
    overallSimilarity: NaN,
  });
  assert.equal(result.requirements[0].status, 'missing');
});

test('job embedding uses visible copy instead of recruiter-editor HTML', () => {
  const base = { title: 'Support Specialist', work_type: 'Remote', employment_type: 'Full-time' };
  const plain = jobEmbeddingText({ ...base, description: 'Zendesk\nCustomer support', requirements: 'Answer tickets.' });
  const rich = jobEmbeddingText({ ...base,
    description: '<p>Zendesk</p><p>Customer&nbsp;support</p>', requirements: '<p>Answer&nbsp;tickets.</p>' });
  assert.equal(rich, plain);
});

test('match cache refreshes when the whole-job embedding changes', async () => {
  const profile = { resume_embedding: [1, 0], skills: ['Zendesk'] };
  const job = { id: 'test-job', title: 'Support Specialist', description: 'Answer tickets with Zendesk.',
    requirements: 'Answer tickets with Zendesk.', job_embedding: [1, 0], status: 'active', is_archived: false };
  let cached = [];
  let writes = 0;
  const embeddedTexts = [];
  const supabase = { from(table) {
    if (table === 'candidate_profiles') return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profile, error: null }) }) }) };
    if (table === 'job_postings') return { select: () => ({ in: async () => ({ data: [job], error: null }) }) };
    return {
      select: () => ({ eq: () => ({ in: async () => ({ data: cached, error: null }) }) }),
      upsert: async (rows) => { cached = rows; writes += 1; return { error: null }; },
    };
  } };
  const ai = { models: { embedContent: async ({ contents }) => {
    embeddedTexts.push(contents);
    return { embeddings: [{ values: [1, 0] }] };
  } } };
  const args = { supabase, ai, candidateId: 'test-candidate', jobIds: ['test-job'] };
  const first = await analyzeJobsForCandidate(args);
  assert.equal(first['test-job'].score, 100);
  job.job_embedding = [0, 1];
  const second = await analyzeJobsForCandidate(args);
  assert.equal(second['test-job'].score, 85);
  assert.equal(writes, 2);
  assert.ok(embeddedTexts.length > 0);
  assert.ok(embeddedTexts.every((contents) => contents === contents.toLowerCase()));
});
