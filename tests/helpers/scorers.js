// Scorers that stand in for the context model.
const rank = (weights, candidates) => candidates
  .map(text => ({ text, score: weights[text] ?? 0.01 }))
  .sort((a, b) => b.score - a.score);

export const fakeScorer = weights => ({ score: async (left, candidates) => rank(weights, candidates) });

export const slowScorer = (ms, weights = {}) => ({
  score: (left, candidates) => new Promise(r => setTimeout(() => r(rank(weights, candidates)), ms)),
});
