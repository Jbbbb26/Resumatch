import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RECOMMENDATION_CANDIDATE_COUNT, RECOMMENDATION_LIMIT, RECOMMENDATION_MIN_SCORE,
  selectStrongRecommendations,
} from '../src/data/recommendations.js';

test('Recommended uses the final score and excludes weak vector candidates', () => {
  const jobs = [
    { id: 'weak', match: 10 },
    { id: 'strong', match: 94 },
    { id: 'boundary', match: RECOMMENDATION_MIN_SCORE },
    { id: 'unscored', match: null },
  ];
  assert.deepEqual(selectStrongRecommendations(jobs).map((job) => job.id), ['strong', 'boundary']);
  assert.equal(jobs[0].id, 'weak');
});

test('Recommended scores more candidates than it shows and keeps the best ten', () => {
  assert.ok(RECOMMENDATION_CANDIDATE_COUNT > RECOMMENDATION_LIMIT);
  assert.ok(RECOMMENDATION_CANDIDATE_COUNT <= 25); // match-analysis endpoint's request limit
  const jobs = Array.from({ length: RECOMMENDATION_CANDIDATE_COUNT }, (_, index) => ({
    id: `job-${index}`, match: 60 + index,
  }));
  const result = selectStrongRecommendations(jobs);
  assert.equal(result.length, RECOMMENDATION_LIMIT);
  assert.equal(result[0].id, `job-${RECOMMENDATION_CANDIDATE_COUNT - 1}`);
  assert.equal(result.at(-1).id, `job-${RECOMMENDATION_CANDIDATE_COUNT - RECOMMENDATION_LIMIT}`);
});
