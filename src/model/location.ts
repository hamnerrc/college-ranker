/**
 * Location is mostly taste, so this rating comes from the quiz. With nothing answered
 * it is a generic guess: more to do nearby and gentler weather score higher.
 */
import { logAnchors, scale, type Anchors } from './scale.ts';
import { WANT_WEIGHT } from './social.ts';
import type { School, Traits, Want } from './types.ts';

export type Setting = 'any' | 'city' | 'mid' | 'town' | 'rural';
export type Climate = 'any' | 'warm' | 'mild' | 'seasons';

export type Distance = 'any' | 'near' | 'mid' | 'far';

/** Parts of the quiz answered no, some or a lot. */
export const PLACE_WANTS = {
  dry: 'Few rainy days',
  safe: 'Low campus crime',
  carFree: 'Easy without a car',
} as const;
export type PlaceKey = keyof typeof PLACE_WANTS;

export interface LocationSettings {
  setting: Setting;
  climate: Climate;
  regions: string[]; // empty = no preference
  zip: string; // home ZIP code, or just its first three digits
  distance: Distance; // from home; ignored until there's a ZIP code
  wants: Partial<Record<PlaceKey, Want>>;
}
export const DEFAULT_LOCATION: LocationSettings = { setting: 'any', climate: 'any', regions: [], zip: '', distance: 'any', wants: {} };

/** Somewhere's latitude and longitude. */
export type Point = { lat: number; lon: number };

export function milesBetween(a: Point, b: Point): number {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 3959 * 2 * Math.asin(Math.sqrt(h));
}

const DISTANCE_FIT: Record<Exclude<Distance, 'any'>, Anchors> = {
  near: [[60, 10], [100, 9], [150, 7], [220, 4.5], [400, 2], [900, 0.5]], // up to about two hours' drive
  mid: [[0, 3], [60, 5], [130, 9], [180, 10], [320, 10], [450, 7.5], [800, 3.5], [1800, 1]], // a longer drive
  far: [[0, 0.5], [150, 1.5], [400, 5], [700, 8.5], [1000, 10]], // likely a flight
};

export const REGIONS: Record<string, string[]> = {
  Pacific: ['CA', 'OR', 'WA', 'HI', 'AK'],
  'Mountain & Southwest': ['AZ', 'CO', 'ID', 'MT', 'NV', 'NM', 'UT', 'WY'],
  Midwest: ['IL', 'IN', 'IA', 'KS', 'MI', 'MN', 'MO', 'NE', 'ND', 'OH', 'SD', 'WI'],
  South: ['AL', 'AR', 'FL', 'GA', 'KY', 'LA', 'MS', 'NC', 'OK', 'SC', 'TN', 'TX', 'VA', 'WV'],
  'Mid-Atlantic': ['NY', 'NJ', 'PA', 'DE', 'MD', 'DC'],
  'New England': ['CT', 'ME', 'MA', 'NH', 'RI', 'VT'],
};

/** How well each census setting (in LOCALES order) fits each preference, 0-10. */
const LOCALES = [11, 12, 13, 21, 22, 23, 31, 32, 33, 41, 42, 43]; // cities, suburbs, towns, rural
const METRO = logAnchors([[20, 2], [100, 4], [300, 5.5], [1000, 7.5], [3000, 9], [10_000, 10]]);
const FIT: Record<Setting, number[]> = {
  any: [9, 8, 7, 7.5, 6.5, 6, 5.5, 4.5, 4, 5, 3.5, 2.5],
  city: [10, 8, 4.5, 7, 4.5, 3.5, 3, 2, 1.5, 3, 1.5, 1],
  mid: [6, 10, 7.5, 10, 9, 7.5, 5.5, 4, 3.5, 5.5, 3, 2],
  town: [2.5, 6, 10, 4, 7, 9, 8, 8, 7.5, 6, 4, 3],
  rural: [1, 1.5, 4, 2.5, 3, 5, 7, 8, 9, 8.5, 10, 10],
};

function settingScore(s: School, want: Setting): number {
  const fit = FIT[want][LOCALES.indexOf(s.locale)] ?? 5;
  if (want !== 'any' && want !== 'city') return fit;
  // A suburb of New York and a suburb of Boise are different places: weigh metro size too.
  return fit * 0.5 + 0.5 * scale(Math.log10((s.metroPop ?? 20) + 1), METRO);
}

function climateScore(s: School, want: Climate): number {
  const summer = () => scale(s.summerF, [[70, 9.5], [76, 10], [82, 8.5], [88, 6], [94, 3.5], [102, 1]]);
  switch (want) {
    case 'warm': return scale(s.winterF, [[20, 1], [35, 3], [45, 5.5], [55, 8.5], [62, 10]]);
    case 'mild': return Math.min(summer(), scale(s.winterF, [[25, 1], [35, 4], [45, 8], [50, 10], [65, 10], [75, 8]]));
    case 'seasons': return scale(s.winterF, [[0, 5], [18, 8.5], [25, 10], [34, 10], [42, 6], [52, 2], [65, 0]]);
    case 'any': return 0.5 * summer() + 0.5 * scale(s.winterF, [[10, 2], [25, 4.5], [35, 6.5], [45, 8], [55, 10], [65, 10], [75, 8.5]]);
  }
}

export function locationRating(s: School, t: Traits, want: LocationSettings, home: Point | null): number {
  let total = 0, weight = 0;
  const add = (score: number, w: number) => { total += score * w; weight += w; };
  if (want.setting !== 'any') add(settingScore(s, want.setting), 3);
  if (want.climate !== 'any') add(climateScore(s, want.climate), 2.5);
  if (want.regions.length > 0) add(want.regions.some((r) => REGIONS[r]?.includes(s.state)) ? 10 : 1.5, 3);
  if (home && want.distance !== 'any') add(scale(milesBetween(s, home), DISTANCE_FIT[want.distance]), 3);
  for (const k of Object.keys(PLACE_WANTS) as PlaceKey[]) add(t[k], WANT_WEIGHT[want.wants[k] ?? 0]);
  // What hasn't been answered still counts, but only a little once something has.
  const quiet = weight > 0 ? 0.5 : 1;
  if (want.setting === 'any') add(settingScore(s, 'any'), 1.5 * quiet);
  if (want.climate === 'any') add(climateScore(s, 'any'), quiet);
  return total / weight;
}
