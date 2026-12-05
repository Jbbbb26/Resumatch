/** Only an analysis saved with this application may explain its stored score. */
export function matchSnapshotFromAnalysis(analysis) {
  if (!analysis || !Number.isFinite(Number(analysis.score)) || !Array.isArray(analysis.requirements)) return null;
  return {
    score: analysis.score,
    coverage: analysis.coverage,
    overallSimilarity: analysis.overallSimilarity,
    requirements: analysis.requirements,
    computedAt: analysis.computedAt,
  };
}

export function getApplicationMatchSnapshot(application) {
  const saved = application?.applicant_details?.matchAnalysis;
  const score = Number(application?.match_score);
  if (!saved || !Number.isFinite(score) || !Number.isFinite(Number(saved.score))
    || Math.round(Number(saved.score)) !== Math.round(score)
    || !Array.isArray(saved.requirements)) return null;
  return saved;
}
