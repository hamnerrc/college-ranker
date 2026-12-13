/** The seven factors, in display order. The last three are scaled by the wildcard. */
export const FACTOR_KEYS = [
  'smallClasses', 'affordability', 'location', 'social', 'academics', 'research', 'prestige',
] as const;
export type FactorKey = (typeof FACTOR_KEYS)[number];
export type FactorMap<T> = Record<FactorKey, T>;

/** Ratings worked out when the page is built. Academics and research are then adjusted for the user's majors. */
export const FIXED_KEYS = ['smallClasses', 'academics', 'research', 'prestige'] as const;
export type FixedKey = (typeof FIXED_KEYS)[number];

/** Things about a place that the quiz asks about, each scored 0-10 when the page is built. */
export const TRAIT_KEYS = ['sports', 'campus', 'city', 'students', 'mountains', 'coast', 'happy', 'dry', 'safe', 'carFree'] as const;
export type TraitKey = (typeof TRAIT_KEYS)[number];
export type Traits = Record<TraitKey, number>;

/** A quiz answer: no, some, a lot. */
export type Want = 0 | 1 | 2;

type N = number | null; // null: the school doesn't report it

/** Numbers the page itself needs, to price a school, place it and describe it. */
export const PAGE_FIELDS = [
  'id', 'public', 'locale', 'lat', 'lon', 'undergrads', 'ratio', 'admit', 'admitIn', 'admitOut', 'tests', 'sat25', 'sat75', 'gradRate', 'earn10', 'metroPop', 'winterF', 'summerF',
  'coa', 'tuitionIn', 'tuitionOut', 'net', 'net1', 'net2', 'net3', 'net4', 'net5',
  'grantPct', 'pellPct', 'pellAvg', 'statePct', 'stateAvg', 'instPct', 'instAvg', 'debt', 'borrowPct',
] as const;

export interface School {
  id: number; // federal UNITID
  name: string;
  alias: string; // formal name and nicknames, for search
  city: string;
  state: string;
  service: boolean; // military or maritime academy
  wue: boolean; // in the Western Undergraduate Exchange
  public: 0 | 1;
  locale: number; // NCES code, 11 (large city) to 43 (remote rural)
  lat: number;
  lon: number;
  undergrads: number;
  ratio: N; // students per faculty member
  women: boolean; // admits only women as undergraduates
  men: boolean;
  admit: N; // share admitted, 0-1
  admitIn: N; // the same for in-state and out-of-state US applicants, where known to differ
  admitOut: N;
  tests: 0 | 1 | 2 | null; // SAT or ACT: not looked at, optional, required
  middle: number; // where its average applicant sits, in SAT points (see chances.ts)
  base: number; // and that person's log-odds of getting in
  sat25: N; // a quarter of students scored below this, out of 1600
  sat75: N;
  gradRate: N; // within six years
  earn10: N; // median pay ten years after entry
  metroPop: N; // thousands
  winterF: number; // average Dec-Feb temperature
  summerF: number; // average Jun-Aug daytime high
  coa: N; // full yearly cost before aid (in-state if public)
  tuitionIn: N;
  tuitionOut: N;
  net: N; // average price paid by students with grants, then by family income:
  net1: N; // under $30k
  net2: N; // $30-48k
  net3: N; // $48-75k
  net4: N; // $75-110k
  net5: N; // over $110k
  grantPct: N; // share of first-years with any grant
  pellPct: N;
  pellAvg: N;
  statePct: N;
  stateAvg: N;
  instPct: N; // share of first-years with the school's own grants
  instAvg: N;
  debt: N; // typical federal loans owed at graduation, among borrowers
  borrowPct: N;
}

/** Facts used only at build time, to work out ratings and traits. */
export interface Facts extends Omit<School, 'wue' | 'women' | 'men' | 'middle' | 'base'> {
  wue: 0 | 1;
  flag: string | null;
  grads: number;
  sat: N;
  score: N; // typical SAT or ACT of enrolled students, in SAT points, fall 2023
  scoreShare: N; // percent of them who sent one
  score2019: N; // the same before most schools made tests optional
  retention: N;
  research: N; // yearly research spending, $ millions
  cited: N; // lifetime citations
  papers: N; // published 2020-25
  majors: number; // how many of our majors have at least five graduates a year
  endow: N; // $ millions
  partTime: N;
  dorm: N; // beds per undergraduate
  sports: number; // 0 none, 1 small-college, 2 D1, 3 D1 with football, 4 power conference
  nearbyStudents: number; // at other colleges within 10 miles
  wetDays: number; // days a year with a tenth of an inch of rain or more
  relief: number; // feet from campus up to the highest ground within 50 miles
  coast: number; // miles to an ocean or Great Lake
  walk: N; // EPA walkability near campus, 1-20
  crime: N; // robberies, assaults and burglaries a year per 1,000 students
}
