// A review's score is the mean of its criteria. A team's peer score drops the single
// highest and single lowest review score and averages the rest (all of them if under three).
export const reviewScore = (scores) => scores.reduce((a, b) => a + b, 0) / scores.length;

export function peerScore(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const kept = sorted.length >= 3 ? sorted.slice(1, -1) : sorted;
  return kept.reduce((a, b) => a + b, 0) / kept.length;
}
