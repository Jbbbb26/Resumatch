const entries = new Map();
const MAX_ENTRIES = 30;
export const PROFILE_CACHE_FRESH_MS = 60_000;

export function isCandidateProfileCacheFresh(entry, now = Date.now()) {
  return Boolean(entry && now >= entry.updatedAt && now - entry.updatedAt < PROFILE_CACHE_FRESH_MS);
}

// Session memory only: never persist candidate profile data in browser storage.
export function getCachedCandidateProfile(userId) {
  const entry = userId ? entries.get(userId) : null;
  return entry ? { updatedAt: entry.updatedAt, profile: structuredClone(entry.profile) } : null;
}

export function cacheCandidateProfile(userId, profile, now = Date.now()) {
  if (!userId) return;
  entries.delete(userId);
  entries.set(userId, { profile: structuredClone(profile), updatedAt: now });
  if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value);
}

export function updateCachedCandidateProfile(userId, changes) {
  const current = getCachedCandidateProfile(userId);
  if (current) cacheCandidateProfile(userId, { ...current.profile, ...changes });
}

export function invalidateCachedCandidateProfile(userId) {
  entries.delete(userId);
}

export function clearCandidateProfileCache() {
  entries.clear();
}
