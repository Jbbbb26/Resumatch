import assert from 'node:assert/strict';
import test from 'node:test';
import { getApplicationMatchSnapshot, matchSnapshotFromAnalysis } from '../src/data/applicationMatchSnapshot.js';

test('application breakdown is fixed to its saved score even when a live analysis changes', () => {
  const saved = { score: 96, requirements: [{ text: 'Zendesk', status: 'met' }] };
  const application = { match_score: 96, applicant_details: { matchAnalysis: saved } };
  assert.equal(getApplicationMatchSnapshot(application), saved);
  application.latestAnalysis = { score: 10, requirements: [{ text: 'Zendesk', status: 'missing' }] };
  assert.equal(getApplicationMatchSnapshot(application), saved);
});

test('legacy or inconsistent applications have no historical breakdown', () => {
  assert.equal(getApplicationMatchSnapshot({ match_score: 96, applicant_details: {} }), null);
  assert.equal(getApplicationMatchSnapshot({
    match_score: 96,
    applicant_details: { matchAnalysis: { score: 10, requirements: [] } },
  }), null);
});

test('review snapshot preserves the exact requirement statuses shown to the candidate', () => {
  const review = { jobId: 'job', score: 96, coverage: 1, overallSimilarity: 0.75,
    requirements: [{ text: 'Zendesk', status: 'met' }], computedAt: '2026-12-04T10:00:00Z' };
  assert.deepEqual(matchSnapshotFromAnalysis(review), {
    score: 96, coverage: 1, overallSimilarity: 0.75,
    requirements: review.requirements, computedAt: review.computedAt,
  });
});
