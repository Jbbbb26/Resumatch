import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeForEmbedding, resumeEmbeddingText } from '../embeddingText.js';
import { jobEmbeddingText } from '../matchAnalysis.js';

test('embedding input ignores casing, extra spaces, and line ending differences', () => {
  assert.equal(normalizeForEmbedding('  ZENDESK\r\n  CUSTOMER   SUPPORT  '),
    normalizeForEmbedding('Zendesk\nCustomer support'));
});

test('the same parsed resume in mixed and uppercase produces identical embedding input', () => {
  const mixed = { skills: ['Zendesk', 'Live chat'], experience: [{
    title: 'Customer Support Specialist', company: 'Example Support Lab',
    responsibilities: ['Answer customer questions by email.'],
  }] };
  const uppercase = { skills: ['ZENDESK', 'LIVE CHAT'], experience: [{
    title: 'CUSTOMER SUPPORT SPECIALIST', company: 'EXAMPLE SUPPORT LAB',
    responsibilities: ['ANSWER CUSTOMER QUESTIONS BY EMAIL.'],
  }] };
  assert.equal(resumeEmbeddingText(mixed), resumeEmbeddingText(uppercase));
});

test('job embedding input ignores recruiter-editor HTML and casing', () => {
  const base = { work_type: 'Remote', employment_type: 'Full-time' };
  const plain = jobEmbeddingText({ ...base, title: 'Support Specialist',
    description: 'Zendesk\nCustomer support', requirements: 'Answer tickets.' });
  const richUppercase = jobEmbeddingText({ ...base, title: 'SUPPORT SPECIALIST',
    description: '<p>ZENDESK</p><p>CUSTOMER&nbsp;SUPPORT</p>', requirements: '<p>ANSWER&nbsp;TICKETS.</p>' });
  assert.equal(plain, richUppercase);
});
