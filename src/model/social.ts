/**
 * "Fun" means different things to different people, so this rating is built from the
 * quiz. Until any of it is answered, everything listed here counts equally.
 */
import { logAnchors, scale } from './scale.ts';
import type { Traits, Want } from './types.ts';

export type Size = 'any' | 'small' | 'medium' | 'large';
export const SOCIAL_WANTS = {
  sports: 'Big sports',
  campus: 'Most live on campus',
  city: 'City life',
  students: 'Many students nearby',
  mountains: 'Mountains',
  coast: 'Ocean or Great Lake',
} as const;
export type SocialKey = keyof typeof SOCIAL_WANTS;
export interface SocialSettings { size: Size; wants: Partial<Record<SocialKey, Want>> }
export const DEFAULT_SOCIAL: SocialSettings = { size: 'any', wants: {} };

/** How much each answer (no, some, a lot) counts. */
export const WANT_WEIGHT = [0, 1, 3] as const;

const SIZE_FIT = {
  any: logAnchors([[300, 1.5], [1000, 3.5], [3000, 5.8], [8000, 7.5], [20_000, 9], [40_000, 10]]), // more people, more going on
  small: logAnchors([[300, 8], [1000, 10], [3000, 10], [6000, 7], [12_000, 4], [25_000, 2], [45_000, 1]]),
  medium: logAnchors([[500, 2], [1500, 4.5], [3500, 8], [5500, 10], [13_000, 10], [20_000, 7.5], [35_000, 4], [60_000, 2.5]]),
  large: logAnchors([[500, 1], [2000, 2], [6000, 4.5], [12_000, 7.5], [20_000, 10], [60_000, 10]]),
};

export function socialRating(undergrads: number, t: Traits, want: SocialSettings): number {
  const keys = Object.keys(SOCIAL_WANTS) as SocialKey[];
  const answered = Object.keys(want.wants).length > 0 || want.size !== 'any';
  const sizeWeight = want.size === 'any' ? 1 : 3;
  // First-years coming back is the nearest thing in public data to students liking the place.
  let total = scale(Math.log10(undergrads + 1), SIZE_FIT[want.size]) * sizeWeight + t.happy;
  let weight = sizeWeight + 1;
  for (const k of keys) {
    const w = answered ? WANT_WEIGHT[want.wants[k] ?? 0] : 1;
    total += t[k] * w;
    weight += w;
  }
  return total / weight;
}
