/** Everything the app remembers, and every way it can change. */
import { DEFAULT_HIDDEN, DEFAULT_WEIGHTS, DEFAULT_WILDCARD } from './model/config.ts';
import { DEFAULT_COST, type CostSettings } from './model/cost.ts';
import { DEFAULT_LOCATION, PLACE_WANTS, type LocationSettings } from './model/location.ts';
import { clamp } from './model/scale.ts';
import { DEFAULT_SOCIAL, SOCIAL_WANTS, type SocialSettings } from './model/social.ts';
import { FACTOR_KEYS, type FactorKey, type FactorMap, type Want } from './model/types.ts';

/** The picker's questions. The test score and home state are with the costs, which use them too. */
export interface PickerSettings {
  count: number; // schools to apply to
  gpa: number | null; // unweighted
  single: 'none' | 'women' | 'men'; // which single-sex colleges to consider
  keep: boolean; // build around the schools already applied to
}
export const DEFAULT_PICKER: PickerSettings = { count: 8, gpa: null, single: 'none', keep: false };

/** What a saved profile captures. */
export interface Preferences {
  weights: FactorMap<number>;
  wildcard: number;
  cost: CostSettings;
  picker: PickerSettings;
  location: LocationSettings;
  social: SocialSettings;
  /** First and second choice, as ids from model/majors.ts; '' for none. */
  majors: [string, string];
  /** Ratings the user replaced, by school id. */
  overrides: Record<number, Partial<FactorMap<number>>>;
  /** Net prices the user typed in, by school id. */
  manualNet: Record<number, number>;
}

export interface Profile {
  name: string;
  savedAt: string;
  prefs: Preferences;
}

export interface AppState {
  prefs: Preferences;
  // These are facts about the search rather than tastes, so profiles share them.
  applied: number[];
  hidden: number[];
  profiles: Profile[];
  activeProfile: string | null;
}

export const initialState = (): AppState => ({
  prefs: {
    weights: { ...DEFAULT_WEIGHTS }, wildcard: DEFAULT_WILDCARD,
    cost: { ...DEFAULT_COST }, picker: { ...DEFAULT_PICKER }, location: { ...DEFAULT_LOCATION }, social: { ...DEFAULT_SOCIAL }, majors: ['', ''], overrides: {}, manualNet: {},
  },
  applied: [],
  hidden: [...DEFAULT_HIDDEN],
  profiles: [],
  activeProfile: null,
});

export type Action =
  | { type: 'weight'; factor: FactorKey; value: number }
  | { type: 'wildcard'; value: number }
  | { type: 'cost'; patch: Partial<CostSettings> }
  | { type: 'picker'; patch: Partial<PickerSettings> }
  | { type: 'location'; patch: Partial<LocationSettings> }
  | { type: 'social'; patch: Partial<SocialSettings> }
  | { type: 'majors'; majors: [string, string] }
  | { type: 'clearQuiz' }
  | { type: 'override'; id: number; factor: FactorKey; value: number | null }
  | { type: 'manualNet'; id: number; value: number | null }
  | { type: 'clearOverrides'; id?: number }
  | { type: 'toggleApplied'; id: number }
  | { type: 'toggleHidden'; id: number }
  | { type: 'unhideAll' }
  | { type: 'reset' }
  | { type: 'saveProfile'; name: string }
  | { type: 'loadProfile'; name: string }
  | { type: 'deleteProfile'; name: string }
  | { type: 'replace'; state: AppState };

const toggle = (list: number[], id: number) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

/** Copy of a record with one key set, or removed when the value is null. */
function withKey<T>(record: Record<number, T>, key: number, value: T | null): Record<number, T> {
  const { [key]: _, ...rest } = record;
  return value === null ? rest : { ...rest, [key]: value };
}

/** Every quiz answer cleared, except where home is. */
function blankQuiz(prefs: Preferences): Partial<Preferences> {
  const d = initialState().prefs;
  return { majors: d.majors, social: d.social, location: { ...d.location, zip: prefs.location.zip } };
}

export function reducer(state: AppState, a: Action): AppState {
  const { prefs } = state;
  const set = (patch: Partial<Preferences>): AppState => ({ ...state, prefs: { ...prefs, ...patch } });
  switch (a.type) {
    case 'weight': return set({ weights: { ...prefs.weights, [a.factor]: a.value } });
    case 'wildcard': return set({ wildcard: a.value });
    case 'cost': return set({ cost: { ...prefs.cost, ...a.patch } });
    case 'picker': return set({ picker: { ...prefs.picker, ...a.patch } });
    case 'location': return set({ location: { ...prefs.location, ...a.patch } });
    case 'social': return set({ social: { ...prefs.social, ...a.patch } });
    case 'majors': return set({ majors: a.majors });
    case 'clearQuiz': return set(blankQuiz(prefs));
    case 'override': {
      const { [a.factor]: _, ...rest } = prefs.overrides[a.id] ?? {};
      const next = a.value === null ? rest : { ...rest, [a.factor]: a.value };
      return set({ overrides: withKey(prefs.overrides, a.id, Object.keys(next).length > 0 ? next : null) });
    }
    case 'manualNet': return set({ manualNet: withKey(prefs.manualNet, a.id, a.value) });
    case 'clearOverrides':
      return a.id === undefined
        ? set({ overrides: {}, manualNet: {} })
        : set({ overrides: withKey(prefs.overrides, a.id, null), manualNet: withKey(prefs.manualNet, a.id, null) });
    case 'toggleApplied': return { ...state, applied: toggle(state.applied, a.id) };
    case 'toggleHidden': return { ...state, hidden: toggle(state.hidden, a.id) };
    case 'unhideAll': return { ...state, hidden: [] };
    case 'reset': {
      // Tastes go back to neutral. Facts the user worked to enter stay put.
      const d = initialState().prefs;
      return { ...set({ weights: d.weights, wildcard: d.wildcard, ...blankQuiz(prefs) }), activeProfile: null };
    }
    case 'saveProfile': {
      const saved: Profile = { name: a.name, savedAt: new Date().toISOString(), prefs };
      const others = state.profiles.filter((p) => p.name !== a.name);
      return { ...state, profiles: [...others, saved].sort((x, y) => x.name.localeCompare(y.name)), activeProfile: a.name };
    }
    case 'loadProfile': {
      const p = state.profiles.find((x) => x.name === a.name);
      return p ? { ...state, prefs: p.prefs, activeProfile: p.name } : state;
    }
    case 'deleteProfile':
      return {
        ...state, profiles: state.profiles.filter((p) => p.name !== a.name),
        activeProfile: state.activeProfile === a.name ? null : state.activeProfile,
      };
    case 'replace': return a.state;
  }
}

// ---------------------------------------------------------------------------
// Reading saved data back. It may come from an older version or an edited file,
// so check every value and fall back to defaults rather than trusting it.
// ---------------------------------------------------------------------------
type Bag = Record<string, unknown>;
const bag = (x: unknown): Bag => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Bag) : {});
const number = (x: unknown, lo: number, hi: number, fallback: number) =>
  typeof x === 'number' && Number.isFinite(x) ? clamp(x, lo, hi) : fallback;
const oneOf = <T,>(x: unknown, options: readonly T[], fallback: T) => (options.includes(x as T) ? (x as T) : fallback);
const ids = (x: unknown, fallback: number[]) =>
  Array.isArray(x) ? [...new Set(x.filter((v): v is number => Number.isInteger(v)))] : fallback;

/** Quiz answers of 0, 1 or 2 for the questions that exist. */
function wants<K extends string>(x: unknown, questions: Record<K, string>): Partial<Record<K, Want>> {
  const given = bag(x);
  return Object.fromEntries((Object.keys(questions) as K[]).filter((k) => [0, 1, 2].includes(given[k] as number)).map((k) => [k, given[k]])) as Partial<Record<K, Want>>;
}
const majorId = (x: unknown) => (typeof x === 'string' && /^\d{4}$/.test(x) ? x : '');

function readPrefs(x: unknown): Preferences {
  const d = initialState().prefs;
  const p = bag(x), w = bag(p.weights), c = bag(p.cost), l = bag(p.location), so = bag(p.social), pk = bag(p.picker);
  const majors = Array.isArray(p.majors) ? p.majors : [];
  const weights = { ...d.weights };
  for (const k of FACTOR_KEYS) weights[k] = number(w[k], 0, 10, d.weights[k]);
  const overrides: Preferences['overrides'] = {};
  for (const [id, values] of Object.entries(bag(p.overrides))) {
    const kept = FACTOR_KEYS.filter((k) => typeof bag(values)[k] === 'number').map((k) => [k, number(bag(values)[k], 0, 10, 5)]);
    if (Number.isInteger(+id) && kept.length > 0) overrides[+id] = Object.fromEntries(kept);
  }
  const manualNet: Preferences['manualNet'] = {};
  for (const [id, v] of Object.entries(bag(p.manualNet))) if (Number.isInteger(+id) && typeof v === 'number') manualNet[+id] = number(v, 0, 200_000, 0);
  return {
    weights, overrides, manualNet,
    wildcard: number(p.wildcard, 0, 10, d.wildcard),
    cost: {
      homeState: typeof c.homeState === 'string' ? c.homeState : null,
      mode: oneOf(c.mode, ['average', 'income', 'sai', 'sticker'] as const, d.cost.mode),
      income: number(c.income, 0, 5_000_000, d.cost.income),
      sai: number(c.sai, -1500, 999_999, d.cost.sai),
      scholarships: number(c.scholarships, 0, 200_000, 0),
      budget: typeof c.budget === 'number' ? number(c.budget, 1000, 500_000, 1000) : null,
      score: typeof c.score === 'number' ? number(c.score, 1, 1600, 1000) : null,
    },
    picker: {
      count: Math.round(number(pk.count, 1, 20, d.picker.count)),
      gpa: typeof pk.gpa === 'number' ? number(pk.gpa, 0, 4, 3) : null,
      single: oneOf(pk.single, ['none', 'women', 'men'] as const, 'none'),
      keep: pk.keep === true,
    },
    location: {
      setting: oneOf(l.setting, ['any', 'city', 'mid', 'town', 'rural'] as const, 'any'),
      climate: oneOf(l.climate, ['any', 'warm', 'mild', 'seasons'] as const, 'any'),
      regions: Array.isArray(l.regions) ? l.regions.filter((r): r is string => typeof r === 'string') : [],
      zip: typeof l.zip === 'string' && /^\d{0,5}$/.test(l.zip) ? l.zip : '',
      distance: oneOf(l.distance, ['any', 'near', 'mid', 'far'] as const, 'any'),
      wants: wants(l.wants, PLACE_WANTS),
    },
    social: { size: oneOf(so.size, ['any', 'small', 'medium', 'large'] as const, 'any'), wants: wants(so.wants, SOCIAL_WANTS) },
    majors: [majorId(majors[0]), majorId(majors[1])],
  };
}

export function readState(x: unknown): AppState {
  const d = initialState(), s = bag(x);
  const profiles = (Array.isArray(s.profiles) ? s.profiles : [])
    .map(bag)
    .filter((p) => typeof p.name === 'string' && p.name !== '')
    .map((p): Profile => ({ name: p.name as string, savedAt: typeof p.savedAt === 'string' ? p.savedAt : '', prefs: readPrefs(p.prefs) }));
  return {
    prefs: readPrefs(s.prefs), profiles,
    applied: ids(s.applied, d.applied), hidden: ids(s.hidden, d.hidden),
    activeProfile: profiles.some((p) => p.name === s.activeProfile) ? (s.activeProfile as string) : null,
  };
}
