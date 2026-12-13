/**
 * Net price: what one year would plausibly cost *this* family at *this* school.
 *
 * Built on the federal average net price by family income (what aided students
 * actually paid after grants), with these adjustments:
 *
 *  1. Incomes above the top federal bracket ($110k+) drift toward full price,
 *     less at schools that discount nearly everyone.
 *  2. Federal figures for public schools cover in-state students only, so
 *     out-of-state prices add the tuition gap and remove aid meant for residents.
 *  3. With no family details, "average" means all first-years: aided students at
 *     their net price, everyone else at full price. The federal average alone
 *     covers aided students only, which makes wealthy private schools look cheap.
 *  4. Regional deals cap the out-of-state gap: the Western Undergraduate Exchange
 *     at 150% of in-state tuition, and Minnesota's agreements with Wisconsin and
 *     North Dakota at about in-state tuition. Both are assumed to be granted.
 *  5. With a test score, merit aid is scaled by where that score falls among the
 *     school's own students.
 *  6. A price you type in (from an award letter or the school's calculator)
 *     always beats the estimate.
 *
 * Not modelled: assets, siblings in college, named scholarships, or exchanges that
 * cover only certain majors (Midwest Student Exchange, Academic Common Market, New
 * England's Tuition Break).
 */
import { clamp, scale, type Anchors } from './scale.ts';
import type { School } from './types.ts';

export type CostMode = 'average' | 'income' | 'sai' | 'sticker';

export interface CostSettings {
  homeState: string | null; // null: not given, so public schools are priced out-of-state
  mode: CostMode;
  income: number; // yearly household income
  sai: number; // FAFSA Student Aid Index (replaced the EFC in 2024)
  scholarships: number; // outside awards you could take anywhere, per year
  budget: number | null; // comfortable yearly spend; null = judge prices in general
  score: number | null; // SAT (400-1600) or ACT (1-36), for merit aid
}

export const DEFAULT_COST: CostSettings = {
  homeState: null, mode: 'average', income: 90_000, sai: 10_000, scholarships: 0, budget: null, score: null,
};

export interface CostEstimate {
  net: number;
  sticker: number;
  residency: 'in-state' | 'out-of-state' | null; // null for private schools
  deal: 'Western Undergraduate Exchange' | 'Minnesota reciprocity' | null; // regional rate assumed
  merit: number; // typical yearly merit aid here, already in the price
  manual: boolean;
}

/** Typical family income inside each federal bracket. The last is open-ended. */
const BRACKET_INCOMES = [15_000, 39_000, 61_500, 92_500, 150_000] as const;
/** By this income, need-based aid has gone nearly everywhere. */
const FULL_PAY_INCOME = 300_000;

/** Rough family-of-four income behind a given SAI. */
const SAI_TO_INCOME: Anchors = [
  [-1500, 15_000], [0, 40_000], [3_000, 58_000], [8_000, 80_000], [15_000, 105_000],
  [25_000, 140_000], [40_000, 185_000], [60_000, 240_000], [85_000, 300_000],
];
/** Rough Pell grant by income. Pell follows the student to any state. */
const PELL_BY_INCOME: Anchors = [[30_000, 7_400], [45_000, 6_000], [60_000, 3_500], [80_000, 1_000], [95_000, 0]];
/** Share of a public school's own grants a non-resident can expect, relative to residents. */
const NONRESIDENT_AID = 0.5;

/**
 * Prices by bracket can zigzag at small schools (a handful of students each).
 * Merge neighbours until price never falls as income rises.
 */
function smoothCurve(points: [number, number][]): [number, number][] {
  const blocks = points.map(([x, y]) => ({ xs: [x], y }));
  for (let i = 1; i < blocks.length; ) {
    if (i > 0 && blocks[i - 1].y > blocks[i].y) {
      const a = blocks[i - 1], b = blocks[i];
      const y = (a.y * a.xs.length + b.y * b.xs.length) / (a.xs.length + b.xs.length);
      blocks.splice(i - 1, 2, { xs: [...a.xs, ...b.xs], y });
      i = Math.max(1, i - 1);
    } else i++;
  }
  return blocks.flatMap((b) => b.xs.map((x): [number, number] => [x, b.y]));
}

const WUE_STATES = new Set(['AK', 'AZ', 'CA', 'CO', 'HI', 'ID', 'MT', 'NV', 'NM', 'ND', 'OR', 'SD', 'UT', 'WA', 'WY', 'GU']);
const MINNESOTA_DEALS = ['WI', 'ND'];

/** A regional tuition rate open to residents of `home`, and what's left of the out-of-state gap under it. */
function regionalDeal(s: School, home: string | null, gap: number): { deal: CostEstimate['deal']; gap: number } {
  if (home && ((home === 'MN' && MINNESOTA_DEALS.includes(s.state)) || (s.state === 'MN' && MINNESOTA_DEALS.includes(home))))
    return { deal: 'Minnesota reciprocity', gap: 0 };
  const capped = 0.5 * (s.tuitionIn ?? 0);
  if (home && s.wue && WUE_STATES.has(home) && capped < gap) return { deal: 'Western Undergraduate Exchange', gap: capped };
  return { deal: null, gap };
}

/**
 * How far a school's own grants look like merit discounts rather than need-based aid, 0-1.
 * Where nearly every student gets one, most are discounts that survive at high incomes.
 * Where about half do, they follow need.
 */
const discounting = (s: School) => clamp(((s.instPct ?? 0) - 55) / 40, 0, 1);

/** Typical merit aid for an admitted student. Federal data doesn't separate it out, so this is inferred. */
export const typicalMerit = (s: School) => Math.round(discounting(s) * (s.instAvg ?? 0));

/** ACT to SAT, from the testing companies' 2018 concordance. */
const ACT_TO_SAT: Anchors = [[9, 590], [12, 710], [16, 890], [20, 1040], [24, 1180], [28, 1310], [32, 1430], [34, 1500], [36, 1590]];
/** A score from either test, on the SAT scale. */
export const actToSat = (score: number) => (score <= 36 ? scale(score, ACT_TO_SAT) : score);
/** Merit aid relative to typical, by score: -1 is the school's 25th percentile, 1 its 75th. */
const MERIT_BY_SCORE: Anchors = [[-2, 0.2], [-1, 0.6], [0, 1], [1, 1.4], [2, 1.7]];

function meritChange(s: School, score: number | null): number {
  if (score === null || s.sat25 === null || s.sat75 === null) return 0;
  const sat = actToSat(score);
  const place = (sat - (s.sat25 + s.sat75) / 2) / Math.max(40, (s.sat75 - s.sat25) / 2);
  return typicalMerit(s) * (scale(place, MERIT_BY_SCORE) - 1);
}

/** Assumed yearly rise in prices, for the four-year total. */
export const YEARLY_RISE = 0.03;
export const fourYears = (net: number) => net * (1 + (1 + YEARLY_RISE) + (1 + YEARLY_RISE) ** 2 + (1 + YEARLY_RISE) ** 3);

/** Net price at a given income, for a private school or an in-state student. */
function priceAtIncome(s: School, income: number, sticker: number): number {
  const curve = [s.net1, s.net2, s.net3, s.net4, s.net5]
    .map((y, i): [number, number | null] => [BRACKET_INCOMES[i], y])
    .filter((p): p is [number, number] => p[1] !== null);
  if (curve.length === 0) return s.net ?? sticker;
  const points = smoothCurve(curve);
  const top = points[points.length - 1][1];
  points.push([FULL_PAY_INCOME, Math.max(top, sticker - typicalMerit(s))]);
  return scale(income, points);
}

export function estimateCost(s: School, c: CostSettings, manualNet?: number): CostEstimate {
  const residency = s.public && !s.service ? (c.homeState === s.state ? 'in-state' : 'out-of-state') : null;
  const inState = s.coa ?? s.net ?? 0;
  const fullGap = residency === 'out-of-state' ? Math.max(0, (s.tuitionOut ?? 0) - (s.tuitionIn ?? 0)) : 0;
  const { deal, gap } = regionalDeal(s, c.homeState, fullGap);
  const sticker = inState + gap, merit = typicalMerit(s);
  if (manualNet !== undefined) return { net: manualNet, sticker, residency, deal, merit, manual: true };

  let net: number;
  if (c.mode === 'sticker') {
    net = sticker;
  } else {
    const income = c.mode === 'income' ? c.income : c.mode === 'sai' ? scale(c.sai, SAI_TO_INCOME) : null;
    net = income === null ? (s.net ?? inState) : priceAtIncome(s, income, inState);
    if (residency === 'out-of-state') {
      const grants = Math.max(0, inState - net);
      const pell = Math.min(grants, income === null
        ? ((s.pellPct ?? 0) / (s.grantPct || 100)) * (s.pellAvg ?? 0)
        : scale(income, PELL_BY_INCOME));
      const own = (s.instPct ?? 0) * (s.instAvg ?? 0);
      const state = (s.statePct ?? 0) * (s.stateAvg ?? 0);
      const ownShare = own + state > 0 ? own / (own + state) : 0;
      net = sticker - pell - (grants - pell) * ownShare * NONRESIDENT_AID;
    }
    if (income === null) {
      const aided = (s.grantPct ?? 100) / 100;
      net = aided * net + (1 - aided) * sticker;
    }
    // Merit aid reduces tuition; it rarely touches rent and food.
    const living = Math.max(0, inState - (s.tuitionIn ?? 0));
    net = clamp(net - meritChange(s, c.score), Math.min(net, living), Math.max(net, sticker));
  }
  return { net: Math.max(0, Math.round(net - c.scholarships)), sticker, residency, deal, merit, manual: false };
}

/** Price to rating when no budget is given... */
const PRICE_ANCHORS: Anchors = [
  [0, 10], [10_000, 9], [20_000, 7.5], [30_000, 6], [40_000, 4.5], [50_000, 3.3], [60_000, 2.2], [75_000, 1], [90_000, 0],
];
/** ...and as a multiple of your budget when one is. */
const BUDGET_ANCHORS: Anchors = [[0, 10], [0.5, 9.3], [1, 7.5], [1.25, 5], [1.5, 3], [2, 1], [2.5, 0]];

export function affordabilityRating(net: number, budget: number | null): number {
  return budget ? scale(net / budget, BUDGET_ANCHORS) : scale(net, PRICE_ANCHORS);
}
