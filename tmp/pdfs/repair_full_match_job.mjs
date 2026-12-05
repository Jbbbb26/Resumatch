import assert from 'node:assert/strict';
import fs from 'node:fs';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { GoogleGenAI } from '@google/genai';
import { analyzeJobsForCandidate, jobEmbeddingText, plainText } from '../../matchAnalysis.js';

dotenv.config({ quiet: true });
const testJobId = '7c86b695-a217-4651-a38a-71a47c7b4d1a';
const fixture = JSON.parse(fs.readFileSync('output/parser-test/full-match-job.json', 'utf8'));
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } });
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const visible = (value) => plainText(value).split('\n')
  .map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');

const timeout = setTimeout(() => {
  console.error('Timed out while updating the fictional test job.');
  process.exit(2);
}, 240000);
timeout.unref();

const { data: job, error: jobError } = await supabase.from('job_postings')
  .select('id,title,description,requirements,work_type,employment_type,status,is_archived,job_embedding')
  .eq('id', testJobId).single();
if (jobError) throw jobError;
assert.equal(job.title, 'Customer Support Specialist');
assert.equal(job.status, 'active');
assert.equal(job.is_archived, false);
assert.equal(visible(job.description), fixture.description);
assert.equal(visible(job.requirements), fixture.requirements);
assert.equal(job.work_type, fixture.work_type);
assert.equal(job.employment_type, fixture.employment_type);

const { data: analyses, error: analysisError } = await supabase.from('job_match_analysis')
  .select('candidate_id,score').eq('job_id', testJobId);
if (analysisError) throw analysisError;
assert.equal(analyses.length, 1);
assert.equal(analyses[0].score, 93);

const contents = jobEmbeddingText({ ...job, title: fixture.title });
const embedding = await ai.models.embedContent({ model: 'gemini-embedding-2', contents });
const values = embedding?.embeddings?.[0]?.values;
assert.equal(values?.length, 3072);

const update = await supabase.from('job_postings')
  .update({ title: fixture.title, job_embedding: values })
  .eq('id', testJobId).eq('title', job.title).select('id,title').single();
if (update.error) throw update.error;

try {
  const result = await analyzeJobsForCandidate({
    supabase, ai, candidateId: analyses[0].candidate_id, jobIds: [testJobId],
  });
  const score = result[testJobId];
  if (score?.score !== 100) throw new Error(`Recomputed score was ${score?.score ?? 'missing'}, not 100.`);
  console.log(JSON.stringify({ success: true, title: fixture.title, score: score.score,
    coverage: score.coverage, overallSimilarity: score.overallSimilarity,
    requirementStatuses: score.requirements.map((row) => row.status) }));
} catch (error) {
  await supabase.from('job_postings').update({ title: job.title, job_embedding: job.job_embedding }).eq('id', testJobId);
  await analyzeJobsForCandidate({ supabase, ai, candidateId: analyses[0].candidate_id, jobIds: [testJobId] });
  throw error;
}
