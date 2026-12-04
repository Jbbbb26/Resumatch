export const RECOMMENDATION_CANDIDATE_COUNT = 20;
export const RECOMMENDATION_LIMIT = 10;
export const RECOMMENDATION_MIN_SCORE = 60;

export function finalMatchScoreOf(job) {
  const raw = job.match_score ?? job.matchScore ?? job.match;
  const score = Number(raw);
  return raw != null && Number.isFinite(score) && score >= 0 ? Math.round(score) : null;
}

/** Select the strongest final 85/15 scores after any search filters have run. */
export function selectStrongRecommendations(jobs) {
  return [...jobs]
    .filter((job) => (finalMatchScoreOf(job) ?? -1) >= RECOMMENDATION_MIN_SCORE)
    .sort((left, right) => {
      const difference = finalMatchScoreOf(right) - finalMatchScoreOf(left);
      if (difference) return difference;
      return (Date.parse(right.created_at || '') || 0) - (Date.parse(left.created_at || '') || 0);
    })
    .slice(0, RECOMMENDATION_LIMIT);
}
