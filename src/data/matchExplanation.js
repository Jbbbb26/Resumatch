export const MATCH_SCORE_DEFAULTS = Object.freeze({
  coverageWeight: 0.85,
  overallWeight: 0.15,
  partialAt: 0.73,
});

const clamp01 = (value) => Math.max(0, Math.min(1, value));
const toNumber = (value) => (value === null || value === undefined || value === '' ? null : Number(value));

export function overallCreditFor(similarity) {
  const value = toNumber(similarity);
  if (value === null || !Number.isFinite(value)) return 0;
  return clamp01(value);
}

export function explainMatchScore(analysis) {
  if (!analysis) return null;
  const coverageWeight = Number(analysis.coverageWeight ?? MATCH_SCORE_DEFAULTS.coverageWeight);
  const overallWeight = Number(analysis.overallWeight ?? MATCH_SCORE_DEFAULTS.overallWeight);
  const coverage = clamp01(Number(analysis.coverage) || 0);
  const similarity = toNumber(analysis.overallSimilarity);
  const rawOverallCredit = overallCreditFor(similarity);
  const overallCredit = rawOverallCredit;
  const coveragePoints = 100 * coverageWeight * coverage;
  const overallPoints = 100 * overallWeight * overallCredit;
  return {
    coverage,
    coveragePoints,
    coverageWeight,
    similarity,
    rawOverallCredit,
    overallCredit,
    overallPoints,
    overallWeight,
    total: coveragePoints + overallPoints,
    score: Number.isFinite(Number(analysis.score)) ? Math.round(Number(analysis.score)) : Math.round(coveragePoints + overallPoints),
  };
}
