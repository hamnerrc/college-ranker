/**
 * The ranking: score = sum(weight x rating) / sum(weight).
 *
 * The wildcard ("Will a top college still pay off?") changes only the weights of the three "conventional advantage"
 * factors. It never touches ratings or any other weight.
 *
 * Ratings sit in one flat array (seven numbers per school), so re-ranking every
 * school takes well under a millisecond and creates nothing to clean up.
 */
import { FACTORS } from './config.ts';
import { FACTOR_KEYS, type FactorMap } from './types.ts';

const K = FACTOR_KEYS.length;

/**
 * 0 keeps 5%, not zero: "largely irrelevant" still lets these factors break ties,
 * and a ranking still exists if they're all someone cares about.
 */
export const wildcardMultiplier = (wildcard: number) => Math.max(0.05, wildcard / 10);

/** Each factor's share of the score, in FACTOR_KEYS order. All zero if nothing has weight. */
export function weightShares(weights: FactorMap<number>, wildcard: number): number[] {
  const w = FACTOR_KEYS.map((k) => weights[k] * (FACTORS[k].wildcard ? wildcardMultiplier(wildcard) : 1));
  const total = w.reduce((a, b) => a + b, 0);
  return total > 0 ? w.map((x) => x / total) : w;
}

export function scoreOf(ratings: Float32Array, school: number, shares: number[]): number {
  let s = 0;
  for (let k = 0; k < K; k++) s += ratings[school * K + k] * shares[k];
  return s;
}

/**
 * Sort `order` (school indexes) best first and fill `scores`. Schools are stored
 * alphabetically, so breaking ties by index keeps the order from flickering.
 */
export function rank(ratings: Float32Array, shares: number[], order: Uint16Array, scores: Float64Array): void {
  for (const i of order) scores[i] = scoreOf(ratings, i, shares);
  order.sort((a, b) => scores[b] - scores[a] || a - b);
}

/** One school's rank without sorting everything. */
export function rankOf(school: number, ratings: Float32Array, shares: number[], order: Uint16Array): number {
  const mine = scoreOf(ratings, school, shares);
  let better = 0;
  for (const i of order) {
    const s = scoreOf(ratings, i, shares);
    if (s > mine || (s === mine && i < school)) better++;
  }
  return better + 1;
}
