/**
 * A rough chance of getting in, as a first-year applicant.
 *
 * Start from the school's real admit rate, then ask how this student compares with
 * the people who apply there:
 *
 *  1. Grades and test scores go on one scale, SAT points. A GPA counts as the SAT of
 *     the school where that GPA is typical.
 *  2. Each school's applicants are assumed to spread out normally on that scale. Where
 *     their middle sits is solved for, so that admitting by these rules gives back both
 *     the school's admit rate and its students' typical score.
 *  3. Grades and scores move the odds by the slopes below, set by comparing the results
 *     with admit rates by GPA and by score that five universities have published (see
 *     tests/chances.test.ts). Public universities lean harder on grades. For private ones
 *     grades count a little more here than at the two in that set, Princeton and Stanford,
 *     where nearly every applicant has top grades.
 *  4. A missing GPA or score is guessed from the other one, halfway back to the
 *     average applicant. So is a score the school doesn't look at, or one below that
 *     guess where sending it is optional: better not to send it.
 *  5. Being far ahead of the other applicants stops helping so much: plenty of people
 *     with perfect numbers are turned away, and a GPA can't go past 4.
 *  6. In-state and out-of-state rates replace the overall one where they're published.
 *
 * Not modelled, because no public data covers it: essays, activities, course rigor,
 * the high school, early decision, legacy, or the major applied to.
 */
import { actToSat } from './cost.ts';
import { scale, type Anchors } from './scale.ts';
import type { School } from './types.ts';

export interface Student {
  gpa: number | null; // unweighted, out of 4
  score: number | null; // SAT (400-1600) or ACT (1-36)
  home: string | null; // state; 'none' for elsewhere, null if not given
}

/** Unweighted GPA, and the typical SAT at a school whose students average it. */
const GPA_TO_SAT: Anchors = [
  [1.5, 600], [2, 700], [2.5, 820], [3, 950], [3.25, 1030], [3.5, 1130], [3.7, 1240], [3.8, 1310], [3.9, 1400], [4, 1520],
];
export const gpaToSat = (gpa: number) => scale(gpa, GPA_TO_SAT);

/** How far 100 points of grades and of test score move the log-odds. */
export interface Slopes { grades: number; test: number }
export const SLOPES: Record<'public' | 'private', Slopes> = { public: { grades: 1, test: 0.2 }, private: { grades: 0.3, test: 0.4 } };
/** How far applicants to one school spread out, in SAT points. UC's published counts put theirs at about 175. */
const SPREAD = { public: 170, private: 150 };
/** How closely grades and scores go together, 0-1. */
const TOGETHER = 0.5;

/** Past this much of an edge, in log-odds, more of it counts half. */
const FAR_AHEAD = 1.2;

const logistic = (x: number) => 1 / (1 + Math.exp(-x));
export const logit = (p: number) => Math.log(p / (1 - p));
const sure = (p: number) => Math.min(0.985, Math.max(0.005, p));

/** A standard normal curve in slices, for averaging over people. */
const CURVE = Array.from({ length: 41 }, (_, i) => (i - 20) / 5).map((z) => [z, Math.exp((-z * z) / 2)] as const);
const TOTAL = CURVE.reduce((t, [, w]) => t + w, 0);

/** Build time: where a school's average applicant sits, in SAT points, and that person's log-odds. */
export function fitPool(admit: number, typical: number, type: 'public' | 'private'): { middle: number; base: number } {
  const b = SLOPES[type], rate = sure(admit), s = SPREAD[type] / 100;
  const spread = s * Math.sqrt(b.grades ** 2 + b.test ** 2 + 2 * TOGETHER * b.grades * b.test);
  const admitted = (base: number) => CURVE.reduce((t, [z, w]) => t + w * logistic(base + spread * z), 0) / TOTAL;
  let lo = -20, hi = 20;
  for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (admitted(mid) < rate) lo = mid; else hi = mid; }
  // How far admitted students' scores run above the average applicant's.
  const pull = CURVE.reduce((t, [z, w]) => t + w * z * logistic(lo + spread * z), 0) / TOTAL / rate;
  const above = ((SPREAD[type] * s * (b.test + TOGETHER * b.grades)) / spread) * pull;
  return { middle: typical - above, base: lo };
}

type Pool = Pick<School, 'public' | 'state' | 'admit' | 'admitIn' | 'admitOut' | 'tests' | 'middle' | 'base'>;

/** The published admit rate that fits where this student lives. */
export function rateFor(s: Pool, home: string | null): number | null {
  if (home === 'none') return s.admit;
  return (home === s.state ? s.admitIn : s.public ? s.admitOut : (s.admitOut ?? s.admitIn)) ?? s.admit;
}

/** Chance of admission, 0-1. Null if the school doesn't say how many it admits. */
export function chanceOf(s: Pool, student: Student): number | null {
  const rate = rateFor(s, student.home);
  if (rate === null || s.admit === null) return null;
  const grades = student.gpa === null ? null : gpaToSat(student.gpa) - s.middle;
  const given = student.score === null ? null : actToSat(student.score) - s.middle;
  if (grades === null && given === null) return rate;
  const b = SLOPES[s.public ? 'public' : 'private'];
  const guess = TOGETHER * (grades ?? given!);
  const test = grades === null ? given! : given === null || s.tests === 0 ? guess : s.tests === 1 ? Math.max(given, guess) : given;
  const x = (b.grades * (grades ?? guess) + b.test * (grades === null && s.tests === 0 ? guess : test)) / 100;
  const ahead = x > FAR_AHEAD ? FAR_AHEAD + (x - FAR_AHEAD) / 2 : x;
  return sure(logistic(s.base + ahead + logit(sure(rate)) - logit(sure(s.admit))));
}

export type Kind = 'reach' | 'target' | 'safety';

/**
 * The usual labels. Whatever a student's numbers, a school that turns away four in five
 * is a reach, and one that turns away most people isn't safe.
 */
export function kindOf(chance: number, rate: number): Kind {
  if (chance < 0.3 || rate < 0.2) return 'reach';
  return chance >= 0.8 && rate >= 0.5 ? 'safety' : 'target';
}
