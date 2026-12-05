import fs from 'node:fs';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { cosine } from '../../matchAnalysis.js';

dotenv.config({ quiet: true });
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const job = JSON.parse(fs.readFileSync('output/parser-test/full-match-job.json', 'utf8'));
const parsed = JSON.parse(fs.readFileSync('output/parser-test/full-match-result.json', 'utf8')).parsedResume;
const resumeText = `Skills: ${parsed.skills.join(', ')}. Experience: ${JSON.stringify(parsed.experience)}`;
const plainDuties = parsed.experience[0].responsibilities.join(' ');
const prefixedDuties = parsed.experience[0].responsibilities.map((duty) => `${parsed.experience[0].title}: ${duty}`).join('\n');
const variants = {
  current: job.description,
  resumeText,
  resumeTextTwice: `${resumeText}\n${resumeText}`,
  resumeTextFourTimes: Array(4).fill(resumeText).join('\n'),
  dutiesAndResumeText: `${plainDuties}\n${resumeText}`,
  prefixedDutiesAndResumeText: `${prefixedDuties}\n${resumeText}`,
  skillsAndDuties: `Skills: ${parsed.skills.join(', ')}.\n${plainDuties}`,
  readableSummary: `Skills: ${parsed.skills.join(', ')}. Experience: ${parsed.experience[0].title} at ${parsed.experience[0].company} from ${parsed.experience[0].startDate} to ${parsed.experience[0].endDate}. Responsibilities: ${plainDuties}`,
  readableJob: `We need a customer support specialist with Zendesk, customer support, live chat, email support, ticket management, knowledge base, service targets, and issue escalation experience. ${plainDuties}`,
  matchingExperience: `Experience: ${parsed.experience[0].title} at ${parsed.experience[0].company}, ${parsed.experience[0].startDate}-${parsed.experience[0].endDate}. Skills: ${parsed.skills.join(', ')}. ${plainDuties}`,
  shortLines: `Skills:\n${parsed.skills.join('\n')}\nExperience:\nCustomer Support Specialist\nFull Match Test\nExample Support Lab\n${parsed.experience[0].startDate}\n${parsed.experience[0].endDate}\n${plainDuties}`,
  shortLinesTwice: `Skills:\n${parsed.skills.join('\n')}\nExperience:\nCustomer Support Specialist\nFull Match Test\nExample Support Lab\n${parsed.experience[0].startDate}\n${parsed.experience[0].endDate}\n${plainDuties}\n${plainDuties}`,
};

async function embed(contents) {
  const result = await ai.models.embedContent({ model: 'gemini-embedding-2', contents });
  return result.embeddings[0].values;
}

const resumeVector = await embed(resumeText);
for (const [name, description] of Object.entries(variants)) {
  const jobText = `Job Title: ${job.title}. Work Type: ${job.work_type}, ${job.employment_type}. Description: ${description}. Requirements: ${job.requirements}`;
  const similarity = cosine(resumeVector, await embed(jobText));
  console.log(JSON.stringify({ name, similarity: Number(similarity.toFixed(4)) }));
}
