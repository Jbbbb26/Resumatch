/**
 * Read-only parser evaluation against a manually labeled PDF manifest.
 * Usage: node scripts/resume-acceptance.js tests/fixtures/resume-acceptance.example.json
 * Add --enforce with at least 30 labeled valid PDFs to check extraction
 * precision and reject runs whose measured lower bound exceeds five seconds.
 * Full parsing + matching latency and throughput require a staging test.
 */
import { readFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { configuredGeminiKeys, createGeminiFailover } from '../geminiFailover.js';
import { resumeEmbeddingText } from '../embeddingText.js';
import { generateResumeContent, inspectPdf, interpretReply, RESUME_PARSE_PROMPT } from '../resumeParser.js';

const normalize = (value) => String(value ?? '').normalize('NFKC').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');

function fieldValues(data = {}) {
  const values = new Set();
  const add = (field, value) => { const text = normalize(value); if (text) values.add(`${field}:${text}`); };
  for (const field of ['phone', 'location']) add(field, data[field]);
  for (const skill of data.skills || []) add('skill', typeof skill === 'string' ? skill : skill?.name);
  for (const row of data.experience || []) {
    for (const field of ['title', 'company', 'startDate', 'endDate']) add(`experience.${field}`, row[field]);
    for (const duty of row.responsibilities || []) add('experience.responsibility', duty);
  }
  for (const row of data.education || []) {
    for (const field of ['degree', 'school', 'year']) add(`education.${field}`, row[field]);
  }
  return values;
}

export function evaluateParseResult(actual, expected) {
  const parsed = fieldValues(actual);
  const labeled = fieldValues(expected);
  const truePositive = [...parsed].filter((field) => labeled.has(field)).length;
  return { truePositive, falsePositive: parsed.size - truePositive,
    falseNegative: labeled.size - truePositive };
}

async function main() {
  dotenv.config({ quiet: true });
  const manifestPath = process.argv[2];
  if (!manifestPath) throw new Error('Pass a labeled JSON manifest path.');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (!Array.isArray(manifest.cases) || !manifest.cases.length) throw new Error('The manifest needs a nonempty cases array.');
  const ai = createGeminiFailover({ keys: configuredGeminiKeys(),
    makeClient: (apiKey) => new GoogleGenAI({ apiKey }) });
  const rows = [];
  let tp = 0; let fp = 0; let fn = 0;
  let failures = 0; let validCount = 0;
  for (const item of manifest.cases) {
    const pdf = await readFile(resolve(dirname(manifestPath), item.pdf));
    const start = performance.now();
    let parsed; let code = ''; let parseMs = null;
    try {
      if (inspectPdf(pdf).encrypted) throw new Error('PASSWORD_PROTECTED');
      const response = await generateResumeContent(ai,
        [{ inlineData: { data: pdf.toString('base64'), mimeType: 'application/pdf' } }, RESUME_PARSE_PROMPT]);
      parsed = interpretReply(response?.text);
      parseMs = Math.round(performance.now() - start);
      const vector = await ai.models.embedContent({ model: 'gemini-embedding-2', contents: resumeEmbeddingText(parsed) });
      if (!vector?.embeddings?.[0]?.values?.length) throw new Error('NO_EMBEDDING');
    } catch (error) {
      code = error?.code || error?.message || 'UNKNOWN';
    }
    const elapsedMs = Math.round(performance.now() - start);
    if (item.expectedError) {
      const passed = code === item.expectedError;
      if (!passed) failures += 1;
      rows.push({ id: item.id, result: code || 'unexpected success', expected: item.expectedError, parseMs, elapsedMs, passed });
      continue;
    }
    validCount += 1;
    if (code) {
      failures += 1;
      const expectedCount = fieldValues(item.expected).size;
      fn += expectedCount;
      rows.push({ id: item.id, result: code, parseMs, elapsedMs, precision: 0, recall: 0, passed: false });
      continue;
    }
    const counts = evaluateParseResult(parsed, item.expected);
    tp += counts.truePositive; fp += counts.falsePositive; fn += counts.falseNegative;
    rows.push({ id: item.id, result: 'parsed', parseMs, embeddingMs: elapsedMs - parseMs, elapsedMs,
      precision: counts.truePositive / Math.max(1, counts.truePositive + counts.falsePositive),
      recall: counts.truePositive / Math.max(1, counts.truePositive + counts.falseNegative),
      passed: true });
  }
  const precision = tp / Math.max(1, tp + fp);
  const recall = tp / Math.max(1, tp + fn);
  console.table(rows);
  console.log(JSON.stringify({ validCount, cases: rows.length, precision, recall, failures,
    slowLowerBoundCases: rows.filter((row) => row.result === 'parsed' && row.elapsedMs >= 5000).length,
    latencyScope: 'PDF inspection, Gemini parsing, and resume embedding only; matching, database, and HTTP time are excluded' }, null, 2));
  if (failures) process.exitCode = 1;
  if (process.argv.includes('--enforce')) {
    if (validCount < 30) throw new Error('At least 30 labeled valid PDFs are required for sign-off.');
    if (failures || precision < 0.9 || rows.some((row) => row.result === 'parsed' && row.elapsedMs >= 5000)) {
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}
