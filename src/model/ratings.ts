/**
 * Recipes for everything worked out from public facts alone: four ratings, and the
 * traits that the quiz lets people weigh for themselves.
 *
 * Each is a weighted average of scored facts. These are opinions about which
 * facts matter, written as data: change a weight or an anchor, then run
 * `npm run build`. Nothing here runs in the page.
 *
 * When a school doesn't report a fact, that line is dropped and the others take
 * up its weight (California's public schools, for instance, ignore SATs).
 */
import { logScale, scale, type Anchors } from './scale.ts';
import type { Facts, FixedKey, TraitKey } from './types.ts';

interface Ingredient {
  label: string;
  weight: number;
  get: (s: Facts) => number | null;
  anchors: Anchors;
  log?: boolean;
}

const enrolled = (s: Facts) => s.undergrads + s.grads;

const ADMIT: Anchors = [[0.03, 10], [0.08, 9.3], [0.15, 8.5], [0.25, 7.5], [0.4, 6.2], [0.55, 5], [0.7, 3.8], [0.85, 2.8], [1, 1.5]];
const SAT: Anchors = [[900, 0.5], [1050, 2.5], [1150, 4], [1250, 5.5], [1350, 7], [1450, 8.5], [1520, 9.5], [1560, 10]];
const GRAD_RATE: Anchors = [[0.2, 0.5], [0.4, 2.5], [0.6, 4.8], [0.75, 6.8], [0.85, 8.2], [0.93, 9.5], [0.97, 10]];
const CITED: Anchors = [[0, 1], [0.1, 2.5], [1, 5], [5, 7], [20, 8.6], [60, 9.8], [100, 10]]; // millions

const WALK: Anchors = [[4, 0.5], [7, 2.5], [10, 5], [13, 7.5], [15.5, 9], [18, 10]]; // EPA's 1-20 index
const METRO: Anchors = [[20, 2], [150, 4], [500, 5.5], [1500, 7.2], [4000, 8.8], [10_000, 10]]; // thousands

export const RECIPES: Record<FixedKey, Ingredient[]> = {
  // The school as a whole. Chosen majors are added in program.ts.
  academics: [
    { label: 'Average SAT', weight: 0.3, get: (s) => s.sat, anchors: SAT },
    { label: 'Graduation rate', weight: 0.25, get: (s) => s.gradRate, anchors: GRAD_RATE },
    { label: 'Majors with graduates every year', weight: 0.2, get: (s) => s.majors,
      anchors: [[2, 1], [10, 3], [20, 5], [32, 7], [48, 8.7], [70, 10]] },
    { label: 'Research papers per student, 2020-25', weight: 0.15, log: true, get: (s) => (s.papers === null ? null : (s.papers / enrolled(s)) * 100),
      anchors: [[0, 0.5], [3, 2], [10, 3.5], [40, 5.5], [120, 7.5], [300, 9], [900, 10]] },
    { label: 'Research papers, 2020-25', weight: 0.1, log: true, get: (s) => s.papers,
      anchors: [[0, 0.5], [100, 2], [600, 3.8], [3000, 5.8], [12_000, 7.6], [35_000, 8.9], [90_000, 10]] },
  ],
  research: [
    { label: 'Research spending, $ millions', weight: 0.22, get: (s) => s.research, log: true,
      anchors: [[0, 1], [1, 2.2], [10, 4], [50, 5.8], [200, 7.5], [600, 9], [1200, 10]] },
    { label: 'Research spending per student', weight: 0.13, log: true,
      get: (s) => (s.research === null ? null : (s.research * 1e6) / enrolled(s)),
      anchors: [[0, 1], [300, 2.5], [1500, 4.5], [6000, 6.5], [20_000, 8.5], [60_000, 10]] },
    { label: 'Citations to its research', weight: 0.17, get: (s) => (s.cited === null ? null : s.cited / 1e6), log: true, anchors: CITED },
    { label: 'Median pay ten years after entry', weight: 0.38, get: (s) => s.earn10,
      anchors: [[30_000, 0.5], [42_000, 2.5], [52_000, 4], [65_000, 5.8], [80_000, 7.5], [95_000, 8.7], [115_000, 9.6], [140_000, 10]] },
    { label: 'Metro population, for the job market', weight: 0.1, get: (s) => s.metroPop ?? 20, log: true, anchors: METRO },
  ],
  smallClasses: [
    { label: 'Students per faculty member', weight: 0.5, get: (s) => s.ratio,
      anchors: [[4, 10], [7, 9.3], [9, 8.5], [12, 7], [15, 5.5], [18, 4], [22, 2.6], [28, 1]] },
    { label: 'Number of undergraduates', weight: 0.35, get: (s) => s.undergrads, log: true,
      anchors: [[500, 10], [1500, 9], [3000, 7.8], [6000, 6.2], [12_000, 4.3], [25_000, 2.5], [45_000, 1]] },
    { label: 'Undergraduates as a share of students', weight: 0.15, get: (s) => s.undergrads / enrolled(s),
      anchors: [[0.25, 1.5], [0.5, 4], [0.7, 6], [0.85, 8], [0.97, 10]] },
  ],
  prestige: [
    { label: 'Admit rate', weight: 0.3, get: (s) => s.admit, anchors: ADMIT },
    { label: 'Average SAT', weight: 0.2, get: (s) => s.sat, anchors: SAT },
    { label: 'Graduation rate', weight: 0.15, get: (s) => s.gradRate, anchors: GRAD_RATE },
    { label: 'Citations to its research', weight: 0.2, get: (s) => (s.cited === null ? null : s.cited / 1e6), log: true, anchors: CITED },
    { label: 'Endowment, $ millions', weight: 0.15, get: (s) => s.endow, log: true,
      anchors: [[0, 0.5], [20, 2], [100, 4], [500, 6], [2000, 7.8], [8000, 9.2], [25_000, 10]] },
  ],
};

/** What the quiz asks about, one score each. */
export const TRAITS: Record<TraitKey, Ingredient[]> = {
  sports: [{ label: 'College sports, none to power conference', weight: 1, get: (s) => s.sports, anchors: [[0, 1], [1, 3.5], [2, 6], [3, 8], [4, 10]] }],
  campus: [
    { label: 'Dorm beds per undergraduate', weight: 0.65, get: (s) => s.dorm, anchors: [[0, 1], [0.1, 3], [0.25, 5.5], [0.45, 7.5], [0.7, 9], [0.95, 10]] },
    { label: 'Share of students who are full-time', weight: 0.35, get: (s) => (s.partTime === null ? null : 1 - s.partTime), anchors: [[0.5, 1], [0.75, 4], [0.88, 6.5], [0.95, 8.5], [0.99, 10]] },
  ],
  city: [
    { label: 'Metro population', weight: 0.5, get: (s) => s.metroPop ?? 20, log: true, anchors: METRO },
    { label: 'Walkability near campus', weight: 0.5, get: (s) => s.walk, anchors: WALK },
  ],
  students: [{ label: 'College students within 10 miles, including this school’s', weight: 1, get: (s) => s.nearbyStudents + enrolled(s), log: true,
    anchors: [[500, 1], [3000, 3], [12_000, 5], [35_000, 7], [90_000, 8.7], [250_000, 10]] }],
  mountains: [{ label: 'Highest ground within 50 miles, feet above campus', weight: 1, get: (s) => s.relief,
    anchors: [[200, 1], [800, 2.5], [1800, 5], [3500, 7.5], [5500, 9], [8000, 10]] }],
  coast: [{ label: 'Miles to an ocean or Great Lake', weight: 1, get: (s) => s.coast, anchors: [[2, 10], [10, 9], [30, 7], [60, 5], [120, 2.5], [250, 1]] }],
  happy: [{ label: 'First-years who return', weight: 1, get: (s) => s.retention, anchors: [[0.45, 0.5], [0.65, 3], [0.78, 5.5], [0.88, 7.5], [0.95, 9.2], [0.99, 10]] }],
  dry: [{ label: 'Rainy or snowy days a year', weight: 1, get: (s) => s.wetDays, anchors: [[15, 10], [35, 9], [55, 7], [75, 4.5], [95, 2.5], [125, 0.5]] }],
  safe: [{ label: 'Robberies, assaults and burglaries a year per 1,000 students', weight: 1, get: (s) => s.crime, anchors: [[0.2, 10], [0.5, 8.5], [1, 6.5], [2, 4], [4, 1.5], [7, 0.5]] }],
  carFree: [{ label: 'Walkability near campus, including distance to transit', weight: 1, get: (s) => s.walk, anchors: WALK }],
};

export function blend(ingredients: Ingredient[], s: Facts): number {
  let total = 0, used = 0;
  for (const i of ingredients) {
    const x = i.get(s);
    if (x === null) continue;
    total += (i.log ? logScale : scale)(x, i.anchors) * i.weight;
    used += i.weight;
  }
  return used === 0 ? 5 : total / used;
}
