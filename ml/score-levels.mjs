export function validThresholds(thresholds) {
  const { suspect, likely_malicious: high } = thresholds ?? {};
  return Number.isFinite(suspect) && Number.isFinite(high) && suspect >= 0 && suspect < high && high <= 1;
}

export function classifyUrlScore(score, thresholds) {
  if (!Number.isFinite(score) || score < 0 || score > 1 || !validThresholds(thresholds)) return 'unevaluated';
  if (score >= thresholds.likely_malicious) return 'likely_malicious';
  return score >= thresholds.suspect ? 'suspect' : 'below_threshold';
}
