import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { evaluateParseResult } from '../scripts/resume-acceptance.js';
import { inspectPdf } from '../resumeParser.js';

test('labeled extraction counts supported, invented, and missing details separately', () => {
  const expected = { skills: ['React', 'SQL'], experience: [{ title: 'Engineer', company: 'Example' }] };
  const actual = { skills: ['react', 'Docker'], experience: [{ title: 'Engineer' }] };
  assert.deepEqual(evaluateParseResult(actual, expected), {
    truePositive: 2, falsePositive: 1, falseNegative: 2,
  });
});

test('the labeled example includes a structurally valid PDF fixture', () => {
  const pdf = readFileSync(new URL('./fixtures/synthetic-standard-resume.pdf', import.meta.url));
  assert.equal(inspectPdf(pdf).encrypted, false);
  const twoColumn = readFileSync(new URL('./fixtures/synthetic-two-column-resume.pdf', import.meta.url));
  assert.equal(inspectPdf(twoColumn).encrypted, false);
  const corrupt = readFileSync(new URL('./fixtures/synthetic-corrupt-resume.pdf', import.meta.url));
  assert.throws(() => inspectPdf(corrupt), { code: 'NOT_PDF' });
});
