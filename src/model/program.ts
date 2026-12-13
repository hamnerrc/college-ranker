/** Folding the user's chosen majors into the academics and research ratings. */
import { scale, type Anchors } from './scale.ts';

/** One major, unpacked for every school. Zero degrees means no graduates were reported. */
export interface Major {
  id: string;
  name: string;
  near: string[]; // related majors, for schools without this one
  pay: number; // median pay for this major across all schools
  score: Float32Array; // 0-10 by school
  degrees: Uint16Array; // a year, approximate
  earn: Float32Array; // median pay five years after graduating; 0 if not reported
}

/** With majors chosen, how much of "academics" is those majors rather than the school overall. */
const MAJOR_SHARE = 0.6;
/** The first choice counts a bit more than the second. */
const FIRST_SHARE = 0.6;
/** Share of "research & career" that comes from pay in the chosen majors. */
const PAY_SHARE = 0.3;
const NOT_OFFERED = 1;

/** Pay compared with the same major elsewhere. */
const PAY: Anchors = [[0.6, 0.5], [0.8, 3], [1, 5.5], [1.2, 7.5], [1.5, 9], [2, 10]];

/** A school's strength in a major, with half credit for a related one if it lacks this one. */
export function strength(m: Major, i: number, related: Major[]): number {
  if (m.degrees[i] > 0) return m.score[i];
  return Math.max(NOT_OFFERED, ...related.map((r) => (r.degrees[i] > 0 ? r.score[i] / 2 : 0)));
}

const mix = (values: number[]) => (values.length === 2 ? values[0] * FIRST_SHARE + values[1] * (1 - FIRST_SHARE) : values[0]);

export function academicsRating(general: number, strengths: number[]): number {
  return strengths.length === 0 ? general : general * (1 - MAJOR_SHARE) + mix(strengths) * MAJOR_SHARE;
}

/** `strengths` are the same ones given to academicsRating. */
export function researchRating(general: number, majors: Major[], strengths: number[], i: number): number {
  const pay = majors.flatMap((m, n) => {
    if (m.earn[i] > 0) return [scale(m.earn[i] / m.pay, PAY)];
    // No pay reported says nothing, unless it's because the school doesn't teach the subject.
    return m.degrees[i] === 0 && strengths[n] <= NOT_OFFERED ? [NOT_OFFERED] : [];
  });
  return pay.length === 0 ? general : general * (1 - PAY_SHARE) + mix(pay) * PAY_SHARE;
}
