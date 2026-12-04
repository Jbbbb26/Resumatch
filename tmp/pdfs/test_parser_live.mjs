import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { createParseResumeHandler } from '../../resumeParser.js';

dotenv.config({ quiet: true });

const pdf = fs.readFileSync('output/pdf/parser-test-resume.pdf');
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
let saved;
const supabase = {
  storage: { from: () => ({ download: async () => ({ data: new Blob([pdf]), error: null }) }) },
  from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { phone: '', location: '', resume_data: {} }, error: null }) }) }),
    update: (payload) => {
      saved = payload;
      return { eq: async () => ({ error: null }) };
    },
  }),
};
const response = {
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
};
const timeout = setTimeout(() => {
  console.error('Live parser test timed out after 60 seconds.');
  process.exit(2);
}, 60000);
timeout.unref();

await createParseResumeHandler({ supabase, ai })(
  { user: { id: 'parser-test-user' }, body: { userId: 'parser-test-user', fileName: 'parser-test-user-resume.pdf', originalFileName: 'parser-test-resume.pdf' } },
  response,
);

if (!response.body?.success) {
  console.error(JSON.stringify({ success: false, status: response.statusCode, code: response.body?.code, message: response.body?.message }));
  process.exitCode = 1;
} else {
  const target = path.resolve('output/parser-test/parser-result.json');
  fs.writeFileSync(target, `${JSON.stringify({
    ...response.body.data,
    embeddingDimensions: saved.resume_embedding.length,
  }, null, 2)}\n`);
  console.log(JSON.stringify({ success: true, target, skills: saved.skills.length, experience: saved.experience.length, embeddingDimensions: saved.resume_embedding.length }));
}
