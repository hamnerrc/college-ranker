/**
 * Turning raw facts into 0-10 scores.
 *
 * Every conversion is a short list of anchor points, e.g. [[0.05, 9.8], [0.5, 5]]
 * meaning "a 5% admit rate scores 9.8, a 50% admit rate scores 5", with straight
 * lines between. Anchors are easy to read, easy to argue with, and don't shift
 * when schools are added (percentiles would).
 */
export type Anchors = ReadonlyArray<readonly [x: number, score: number]>;

export function scale(x: number, anchors: Anchors): number {
  if (x <= anchors[0][0]) return anchors[0][1];
  for (let i = 1; i < anchors.length; i++) {
    const [x1, y1] = anchors[i];
    if (x <= x1) {
      const [x0, y0] = anchors[i - 1];
      return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return anchors[anchors.length - 1][1];
}

/** Same, but evenly spaced by ratio: for quantities spanning many orders of magnitude. */
export function logScale(x: number, anchors: Anchors): number {
  return scale(Math.log10(x + 1), logAnchors(anchors));
}
/** The same anchors, converted once; then use scale(Math.log10(x + 1), ...). */
export const logAnchors = (anchors: Anchors): Anchors => anchors.map(([a, y]) => [Math.log10(a + 1), y] as const);

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
