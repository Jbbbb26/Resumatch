import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { GoogleGenAI } from '@google/genai';
import { jobEmbeddingText } from '../matchAnalysis.js';
import { resumeEmbeddingText } from '../embeddingText.js';

const apply = process.argv.includes('--apply');
const pageSize = 250;
const { SUPABASE_URL: url, SUPABASE_SERVICE_KEY: key, GEMINI_API_KEY: geminiKey } = process.env;
if (!url || !key || (apply && !geminiKey)) throw new Error('Set SUPABASE_URL, SUPABASE_SERVICE_KEY, and GEMINI_API_KEY before applying.');

const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

async function allRows(query) {
  const rows = [];
  for (let start = 0; ; start += pageSize) {
    const { data, error } = await query().range(start, start + pageSize - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if ((data || []).length < pageSize) return rows;
  }
}

const [jobs, profiles] = await Promise.all([
  allRows(() => supabase.from('job_postings')
    .select('id,title,work_type,employment_type,description,requirements')
    .not('job_embedding', 'is', null).order('id')),
  allRows(() => supabase.from('candidate_profiles')
    .select('id,skills,experience,resume_data')
    .not('resume_embedding', 'is', null).order('id')),
]);
console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry run', jobs: jobs.length, resumes: profiles.length }));
if (!apply) {
  console.log('Deploy the normalization code first, then run this script with --apply to regenerate stored vectors.');
  process.exit(0);
}

const ai = new GoogleGenAI({ apiKey: geminiKey });
async function embed(contents) {
  const result = await ai.models.embedContent({ model: 'gemini-embedding-2', contents });
  const values = result?.embeddings?.[0]?.values;
  if (!Array.isArray(values) || values.length !== 3072) throw new Error('Gemini did not return a 3,072-value embedding.');
  return values;
}

// Finish Gemini calls before modifying the database, so a model outage cannot
// leave a mix of old and new vectors. Re-running --apply safely overwrites all.
const jobVectors = [];
for (const job of jobs) jobVectors.push(await embed(jobEmbeddingText(job)));
const resumeVectors = [];
for (const profile of profiles) {
  const skills = Array.isArray(profile.skills) ? profile.skills : profile.resume_data?.skills || [];
  const experience = Array.isArray(profile.experience) ? profile.experience : profile.resume_data?.experience || [];
  resumeVectors.push(await embed(resumeEmbeddingText({ skills, experience })));
}

for (let index = 0; index < jobs.length; index += 1) {
  const { error } = await supabase.from('job_postings').update({ job_embedding: jobVectors[index] }).eq('id', jobs[index].id);
  if (error) throw error;
}
for (let index = 0; index < profiles.length; index += 1) {
  const { error } = await supabase.from('candidate_profiles').update({ resume_embedding: resumeVectors[index] }).eq('id', profiles[index].id);
  if (error) throw error;
}
console.log(JSON.stringify({ updatedJobs: jobs.length, updatedResumes: profiles.length,
  note: 'Analysis cache version 4 forces fresh comparisons when the updated backend reads these records.' }));
