import assert from 'node:assert/strict';
import test from 'node:test';
import { cacheCandidateProfile, clearCandidateProfileCache, getCachedCandidateProfile,
  invalidateCachedCandidateProfile, isCandidateProfileCacheFresh, PROFILE_CACHE_FRESH_MS,
  updateCachedCandidateProfile } from '../src/data/candidateProfileCache.js';

test('candidate profile cache is isolated by user and returns independent snapshots', () => {
  clearCandidateProfileCache();
  const profile = { phone: '09171234567', experiences: [{ title: 'Engineer' }] };
  cacheCandidateProfile('candidate-a', profile, 1000);
  profile.experiences[0].title = 'Changed outside cache';
  assert.equal(getCachedCandidateProfile('candidate-a').profile.experiences[0].title, 'Engineer');
  assert.equal(getCachedCandidateProfile('candidate-b'), null);
  const read = getCachedCandidateProfile('candidate-a');
  read.profile.experiences[0].title = 'Changed after read';
  assert.equal(getCachedCandidateProfile('candidate-a').profile.experiences[0].title, 'Engineer');
  updateCachedCandidateProfile('candidate-a', { phone: '09998887777' });
  assert.equal(getCachedCandidateProfile('candidate-a').profile.phone, '09998887777');
  invalidateCachedCandidateProfile('candidate-a');
  assert.equal(getCachedCandidateProfile('candidate-a'), null);
});

test('cache freshness window is bounded and clearing removes private profile data', () => {
  clearCandidateProfileCache();
  cacheCandidateProfile('candidate-a', { location: 'Manila' }, 1000);
  const cached = getCachedCandidateProfile('candidate-a');
  assert.equal(isCandidateProfileCacheFresh(cached, 1000 + PROFILE_CACHE_FRESH_MS - 1), true);
  assert.equal(isCandidateProfileCacheFresh(cached, 1000 + PROFILE_CACHE_FRESH_MS), false);
  clearCandidateProfileCache();
  assert.equal(getCachedCandidateProfile('candidate-a'), null);
});
