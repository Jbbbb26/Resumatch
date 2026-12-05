import fs from 'node:fs';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { cosine, plainText } from '../../matchAnalysis.js';

dotenv.config({ quiet: true });
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const job = JSON.parse(fs.readFileSync('output/parser-test/full-match-job.json', 'utf8'));
const parsed = JSON.parse(fs.readFileSync('output/parser-test/full-match-result.json', 'utf8')).parsedResume;
const resumeText = `Skills: ${parsed.skills.join(', ')}. Experience: ${JSON.stringify(parsed.experience)}`;
const toHtml = (value) => value.split('\n').map((line) => `<p>${line.replaceAll(' ', '&nbsp;')}</p>`).join('');
const normalized = (value) => plainText(value).replace(/\s+/g, ' ').trim();
const htmlDescription = toHtml(job.description);
const htmlRequirements = toHtml(job.requirements);
const variants = {
  originalFixture: { title: job.title, description: job.description, requirements: job.requirements },
  titleOnlyChanged: { title: 'Customer Support Specialist', description: job.description, requirements: job.requirements },
  htmlOnlyChanged: { title: job.title, description: htmlDescription, requirements: htmlRequirements },
  liveFormatting: { title: 'Customer Support Specialist', description: htmlDescription, requirements: htmlRequirements },
  normalizedLive: { title: 'Customer Support Specialist', description: normalized(htmlDescription), requirements: normalized(htmlRequirements) },
  normalizedFixture: { title: job.title, description: normalized(htmlDescription), requirements: normalized(htmlRequirements) },
  decodedPreservedLive: { title: 'Customer Support Specialist', description: plainText(htmlDescription).trim(), requirements: plainText(htmlRequirements).trim() },
  decodedPreservedFixture: { title: job.title, description: plainText(htmlDescription).trim(), requirements: plainText(htmlRequirements).trim() },
};
async function embed(contents) {
  const result = await ai.models.embedContent({ model: 'gemini-embedding-2', contents });
  return result.embeddings[0].values;
}
const resumeVector = await embed(resumeText);
for (const [name, variant] of Object.entries(variants)) {
  const text = `Job Title: ${variant.title}. Work Type: ${job.work_type}, ${job.employment_type}. Description: ${variant.description}. Requirements: ${variant.requirements}`;
  const similarity = cosine(resumeVector, await embed(text));
  console.log(JSON.stringify({ name, similarity: Number(similarity.toFixed(4)) }));
}
