import fs from 'node:fs';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { createParseResumeHandler } from '../../resumeParser.js';
import { cosine, jobEmbeddingText, jobItems, resumeItems, scoreAnalysis } from '../../matchAnalysis.js';
import { normalizeForEmbedding } from '../../embeddingText.js';

dotenv.config({ quiet: true });
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const uppercase = process.argv.includes('--uppercase');
const pdfName = uppercase ? 'full-match-test-resume-uppercase.pdf' : 'full-match-test-resume.pdf';
const pdf = fs.readFileSync(`output/pdf/${pdfName}`);
const job = JSON.parse(fs.readFileSync('output/parser-test/full-match-job.json', 'utf8'));
const output = uppercase ? 'output/parser-test/full-match-uppercase-result.json' : 'output/parser-test/full-match-result.json';

const deadline = setTimeout(() => {
  console.error('Full-match live test timed out after five minutes.');
  process.exit(2);
}, 300000);
deadline.unref();

let profile;
const supabase = {
  storage: { from: () => ({ download: async () => ({ data: new Blob([pdf]), error: null }) }) },
  from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { phone: '', location: '', resume_data: {} }, error: null }) }) }),
    update: (payload) => {
      profile = payload;
      return { eq: async () => ({ error: null }) };
    },
  }),
};
const response = {
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
};
await createParseResumeHandler({ supabase, ai })(
  { user: { id: 'full-match-test-user' }, body: { userId: 'full-match-test-user', fileName: 'full-match-test-user-resume.pdf', originalFileName: pdfName } },
  response,
);
if (!response.body?.success) {
  console.error(JSON.stringify({ stage: 'parse', code: response.body?.code, message: response.body?.message }));
  process.exit(1);
}

const jobText = jobEmbeddingText(job);
const vectors = new Map();
async function embed(text) {
  if (vectors.has(text)) return vectors.get(text);
  let result;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      result = await ai.models.embedContent({ model: 'gemini-embedding-2', contents: normalizeForEmbedding(text) });
      break;
    } catch (error) {
      if (attempt === 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
    }
  }
  const values = result?.embeddings?.[0]?.values;
  if (!Array.isArray(values)) throw new Error('No embedding returned.');
  vectors.set(text, values);
  return values;
}

const items = jobItems(job);
const evidence = resumeItems(profile);
const allTexts = [...new Set([jobText, ...items.map((item) => item.text), ...evidence.map((item) => item.text)])];
for (let i = 0; i < allTexts.length; i += 4) {
  const batch = allTexts.slice(i, i + 4);
  await Promise.all(batch.map(embed));
  console.log(`Embedded ${Math.min(i + 4, allTexts.length)}/${allTexts.length} comparison texts.`);
}
const jobVector = vectors.get(jobText);
const overallSimilarity = cosine(profile.resume_embedding, jobVector);
const analysis = scoreAnalysis({
  requirements: items.map((item) => ({ ...item, vector: vectors.get(item.text) })),
  evidence: evidence.map((item) => ({ ...item, vector: vectors.get(item.text) })),
  overallSimilarity,
});
const result = {
  job: job.title,
  candidate: 'Maya Torres (fictional test data)',
  score: analysis.score,
  coverage: analysis.coverage,
  overallSimilarity: analysis.overallSimilarity,
  requirements: analysis.requirements,
  parsedResume: response.body.data,
};
fs.writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify({ score: result.score, coverage: result.coverage, overallSimilarity: result.overallSimilarity, statuses: result.requirements.map((item) => item.status) }));
