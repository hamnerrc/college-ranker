/**
 * Packing small numbers into text, one character each, so that tens of thousands of
 * them cost the page almost nothing until they're needed. Values run from 0 to 89.
 */
const FIRST = 35; // '#'; skips the backslash, which JSON would have to escape
export const encode = (v: number) => String.fromCharCode(v < 57 ? FIRST + v : FIRST + 1 + v);
export const decode = (text: string, at: number) => {
  const c = text.charCodeAt(at) - FIRST;
  return c > 57 ? c - 1 : c;
};
export const SKIP = '~'; // in a list of schools: none of the next 90

export const encodeScore = (x: number) => encode(Math.round(x * 8.9)); // 0-10
export const decodeScore = (text: string, at: number) => decode(text, at) / 8.9;
/** Counts up to about 2,000, to within 5%. */
export const encodeCount = (n: number) => encode(Math.min(89, Math.max(1, Math.round(Math.log2(n + 1) * 8))));
export const decodeCount = (text: string, at: number) => Math.round(2 ** (decode(text, at) / 8) - 1) || 1;
/** Yearly pay in $3,000 steps; 0 means unknown. */
export const encodePay = (x: number | null) => encode(x === null ? 0 : Math.min(89, Math.max(1, Math.round(x / 3000))));
export const decodePay = (text: string, at: number) => decode(text, at) * 3000;
