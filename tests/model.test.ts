import { describe, expect, it } from 'vitest';
import facts from '../data/schools.json';
import programs from '../data/programs.json';
import { blankRatings, findZip, INDEX, loadMajor, MAJOR_GROUPS, SCHOOLS, traitsOf } from '../src/data/schools.ts';
import { DEFAULT_HIDDEN, DEFAULT_WEIGHTS } from '../src/model/config.ts';
import { affordabilityRating, DEFAULT_COST, estimateCost, fourYears } from '../src/model/cost.ts';
import { DEFAULT_LOCATION, locationRating, milesBetween, REGIONS, type LocationSettings } from '../src/model/location.ts';
import { MAJOR_LIST } from '../src/model/majors.ts';
import { academicsRating, researchRating, strength } from '../src/model/program.ts';
import { rank, rankOf, scoreOf, weightShares } from '../src/model/ranking.ts';
import { RECIPES, TRAITS } from '../src/model/ratings.ts';
import { DEFAULT_SOCIAL, socialRating, type SocialSettings } from '../src/model/social.ts';
import { FACTOR_KEYS, TRAIT_KEYS, type FactorKey } from '../src/model/types.ts';

const K = FACTOR_KEYS.length;
const at = (k: FactorKey) => FACTOR_KEYS.indexOf(k);
const ratings = blankRatings();
SCHOOLS.forEach((s, i) => {
  ratings[i * K + at('affordability')] = affordabilityRating(estimateCost(s, DEFAULT_COST).net, null);
  ratings[i * K + at('location')] = locationRating(s, traitsOf(i), DEFAULT_LOCATION, null);
  ratings[i * K + at('social')] = socialRating(s.undergrads, traitsOf(i), DEFAULT_SOCIAL);
});
const everyone = () => Uint16Array.from(SCHOOLS.keys());
const ranked = (shares: number[], order = everyone()) => {
  const scores = new Float64Array(SCHOOLS.length);
  rank(ratings, shares, order, scores);
  return { order, scores };
};
const named = (name: string) => SCHOOLS.find((s) => s.name === name)!;
const weights = (w: Partial<typeof DEFAULT_WEIGHTS>) => ({ ...Object.fromEntries(FACTOR_KEYS.map((k) => [k, 0])), ...w }) as typeof DEFAULT_WEIGHTS;

describe('data', () => {
  it('has over a thousand schools with unique ids and names, alphabetical', () => {
    expect(SCHOOLS.length).toBeGreaterThan(1000);
    expect(INDEX.size).toBe(SCHOOLS.length);
    expect(new Set(SCHOOLS.map((s) => s.name)).size).toBe(SCHOOLS.length);
    expect(SCHOOLS.every((s, i) => i === 0 || SCHOOLS[i - 1].name.localeCompare(s.name) <= 0)).toBe(true);
  });

  it('hides only the service academies by default', () => {
    expect(SCHOOLS.filter((s) => s.service).map((s) => s.id).sort()).toEqual([...DEFAULT_HIDDEN].sort());
  });

  it('gives no two schools the same research record', () => {
    const c = facts.fields.indexOf('cited');
    const cited = facts.rows.map((r) => r[c] as number | null).filter((x) => x !== null && x >= 100_000);
    expect(new Set(cited).size).toBe(cited.length);
  });

  it('puts every mainland state in a region', () => {
    const covered = new Set(Object.values(REGIONS).flat());
    expect([...new Set(SCHOOLS.map((s) => s.state))].filter((s) => !covered.has(s)).sort()).toEqual(['GU', 'PR', 'VI']);
  });
});

describe('ratings', () => {
  it('are all within 0-10, from recipes that add up to 100%', () => {
    expect(ratings.every((r) => r >= 0 && r <= 10)).toBe(true);
    for (const [k, list] of Object.entries({ ...RECIPES, ...TRAITS })) expect(list.reduce((t, i) => t + i.weight, 0), k).toBeCloseTo(1, 9);
  });
});

const majors = MAJOR_LIST.map((m) => loadMajor(m.id)!);
const index = (name: string) => SCHOOLS.findIndex((s) => s.name === name);

describe('majors', () => {
  it('offers a large list, each with a unique id, real program codes and real stand-ins', () => {
    expect(MAJOR_LIST.length).toBeGreaterThan(100);
    expect([...MAJOR_GROUPS.values()].flat().length).toBe(MAJOR_LIST.length);
    const ids = new Set(MAJOR_LIST.map((m) => m.id));
    expect(ids.size).toBe(MAJOR_LIST.length);
    for (const m of MAJOR_LIST) {
      for (const cip of m.cips) expect(programs.degrees, `${m.name} ${cip}`).toHaveProperty(cip);
      for (const n of m.near) expect(ids.has(n), `${m.name} near ${n}`).toBe(true);
    }
  });

  it('has research behind every major', () => {
    const subjects = new Set(Object.values(programs.papers as Record<string, object>).flatMap((p) => Object.keys(p)));
    for (const m of MAJOR_LIST) expect(m.research.some((r) => [...subjects].some((s) => s.startsWith(r))), m.name).toBe(true);
  });

  it('unpacks to the numbers that went in', () => {
    for (const m of MAJOR_LIST.filter((_, i) => i % 9 === 0)) {
      const packed = loadMajor(m.id)!, want = new Map<number, number>();
      for (const cip of m.cips) for (const [id, n] of (programs.degrees as Record<string, number[][]>)[cip]) want.set(id, (want.get(id) ?? 0) + n);
      SCHOOLS.forEach((s, i) => {
        const n = want.get(s.id) ?? 0;
        if (n < 1.5) expect(packed.degrees[i], `${m.name} at ${s.name}`).toBe(0);
        else expect(Math.abs(packed.degrees[i] - n), `${m.name} at ${s.name}: ${n} became ${packed.degrees[i]}`).toBeLessThan(1 + n * 0.06);
      });
    }
  });

  it('keeps every combination within 0-10', () => {
    for (const m of majors) for (let i = 0; i < SCHOOLS.length; i += 13) {
      const both = [strength(m, i, []), strength(majors[0], i, [])];
      const a = academicsRating(ratings[i * K + at('academics')], both);
      const r = researchRating(ratings[i * K + at('research')], [m, majors[0]], both, i);
      for (const x of [a, r]) if (!(x >= 0 && x <= 10)) expect.fail(`${m.name} at ${SCHOOLS[i].name}: ${x}`);
    }
  });

  it('gives half credit at most for a related major', () => {
    const cog = loadMajor('3025')!, near = cog.near.map((id) => loadMajor(id)!);
    const i = SCHOOLS.findIndex((_, i) => cog.degrees[i] === 0 && near.some((m) => m.degrees[i] > 0));
    expect(strength(cog, i, near)).toBeLessThanOrEqual(5);
    expect(strength(cog, i, near)).toBeGreaterThan(strength(cog, i, []));
    expect(strength(cog, index('UC San Diego'), near)).toBeGreaterThan(8);
  });

  it('does not credit a school’s careers in a subject it doesn’t teach', () => {
    const nursing = loadMajor('5138')!, i = index('MIT'), usual = ratings[i * K + at('research')];
    expect(nursing.degrees[i]).toBe(0);
    expect(researchRating(usual, [nursing], [strength(nursing, i, [])], i)).toBeLessThan(usual - 2);
  });

  it('leaves academics alone when none is chosen', () => expect(academicsRating(7.3, [])).toBe(7.3));
});

describe('the quiz', () => {
  const fun = (name: string, want: Partial<SocialSettings>) => socialRating(named(name).undergrads, traitsOf(index(name)), { ...DEFAULT_SOCIAL, ...want });
  const place = (name: string, want: Partial<LocationSettings>, zip = '') => locationRating(named(name), traitsOf(index(name)), { ...DEFAULT_LOCATION, ...want }, findZip(zip));

  it('changes fun to match the answers', () => {
    expect(fun('University of Colorado Boulder', { wants: { mountains: 2 } })).toBeGreaterThan(fun('University of Miami', { wants: { mountains: 2 } }) + 2);
    expect(fun('University of Miami', { wants: { coast: 2 } })).toBeGreaterThan(fun('University of Colorado Boulder', { wants: { coast: 2 } }) + 2);
    expect(fun('Williams College', { size: 'small' })).toBeGreaterThan(fun('UCLA', { size: 'small' }));
    expect(fun('UCLA', { size: 'large' })).toBeGreaterThan(fun('Williams College', { size: 'large' }));
  });

  it('keeps every trait within 0-10 at every school', () => {
    for (let i = 0; i < SCHOOLS.length; i++) for (const k of TRAIT_KEYS) { const t = traitsOf(i)[k]; if (!(t >= 0 && t <= 10)) expect.fail(`${k} at ${SCHOOLS[i].name}`); }
  });

  it('finds ZIP codes by their first three digits', () => {
    expect(findZip('90024')).toMatchObject({ state: 'CA' });
    expect(findZip('606')).toMatchObject({ state: 'IL' });
    expect(milesBetween(findZip('10001')!, named('Columbia University'))).toBeLessThan(25);
    for (const bad of ['', '9', '000', 'abc', '(((']) expect(findZip(bad)).toBe(null);
  });

  it('judges distance from home both ways, and only with a ZIP code', () => {
    expect(place('UCLA', { distance: 'near' }, '902')).toBeGreaterThan(place('Boston University', { distance: 'near' }, '902'));
    expect(place('UCLA', { distance: 'far' }, '902')).toBeLessThan(place('Boston University', { distance: 'far' }, '902'));
    expect(place('UCLA', { distance: 'near' })).toBe(place('UCLA', {}));
  });
});

describe('AI wildcard', () => {
  const w = { ...DEFAULT_WEIGHTS, academics: 8, affordability: 6 };
  it('scales only academics, research and prestige', () => {
    const [none, half, full] = [0, 5, 10].map((x) => weightShares(w, x));
    const ratio = (s: number[], a: FactorKey, b: FactorKey) => s[at(a)] / s[at(b)];
    for (const s of [none, half, full]) expect(ratio(s, 'affordability', 'location')).toBeCloseTo(6 / 5, 9);
    expect(ratio(full, 'academics', 'location')).toBeCloseTo(8 / 5, 9);
    expect(ratio(half, 'academics', 'location')).toBeCloseTo(4 / 5, 9);
    expect(ratio(none, 'academics', 'location')).toBeCloseTo(0.4 / 5, 9);
    expect(ratio(none, 'academics', 'prestige')).toBeCloseTo(8 / 5, 9);
  });
});

describe('ranking', () => {
  it('sorts best first, the same way whatever order it starts from', () => {
    const shares = weightShares(DEFAULT_WEIGHTS, 5);
    const { order, scores } = ranked(shares);
    for (let p = 1; p < order.length; p++) expect(scores[order[p]]).toBeLessThanOrEqual(scores[order[p - 1]]);
    expect(ranked(shares, everyone().reverse()).order).toEqual(order);
  });

  it('finds one school’s rank without sorting', () => {
    const shares = weightShares(DEFAULT_WEIGHTS, 3), { order } = ranked(shares);
    for (let p = 0; p < order.length; p += 97) expect(rankOf(order[p], ratings, shares, order)).toBe(p + 1);
  });

  it('follows a single factor when only that one counts, at any wildcard', () => {
    for (const wildcard of [0, 10]) {
      const shares = weightShares(weights({ prestige: 7 }), wildcard), top = ranked(shares).order[0];
      expect(scoreOf(ratings, top, shares)).toBeCloseTo(ratings[top * K + at('prestige')], 6);
    }
  });

  it('survives every weight being zero', () => {
    expect(ranked(weightShares(weights({}), 5)).scores.every((s) => s === 0)).toBe(true);
  });
});

describe('net price', () => {
  const ucla = named('UCLA'), stanford = named('Stanford University');
  const price = (s: typeof ucla, patch: object) => estimateCost(s, { ...DEFAULT_COST, ...patch });

  it('charges out-of-state students more at public schools only', () => {
    expect(price(ucla, { homeState: 'CA' }).net + 25_000).toBeLessThan(price(ucla, { homeState: 'WA' }).net);
    expect(price(ucla, {}).residency).toBe('out-of-state');
    expect(price(stanford, { homeState: 'CA' }).net).toBe(price(stanford, { homeState: 'WA' }).net);
  });

  it('never falls as income rises, at any school', () => {
    for (const s of SCHOOLS)
      for (const homeState of [null, s.state])
        for (let income = 20_000, last = 0; income <= 400_000; income += 20_000) {
          const { net } = price(s, { mode: 'income', income, homeState });
          if (net < last - 1) expect.fail(`${s.name} at ${income}`);
          last = net;
        }
  });

  it('caps out-of-state tuition where a regional exchange applies', () => {
    const asu = named('University of Arizona');
    expect(price(asu, { homeState: 'CA' })).toMatchObject({ deal: 'Western Undergraduate Exchange' });
    expect(price(asu, { homeState: 'CA' }).net).toBeLessThan(price(asu, { homeState: 'TX' }).net);
    expect(price(asu, { homeState: 'CA' }).net).toBeGreaterThan(price(asu, { homeState: 'AZ' }).net);
    expect(price(asu, { homeState: 'AZ' }).deal).toBe(null);
    expect(price(named('University of Washington (Seattle)'), { homeState: 'CA' }).deal).toBe(null);
    expect(price(named('University of Wisconsin, Madison'), { homeState: 'MN' }).deal).toBe('Minnesota reciprocity');
  });

  it('gives higher scores more merit aid, only where there is merit aid', () => {
    const cwru = named('Case Western Reserve University');
    expect(price(cwru, { score: 1580 }).net).toBeLessThan(price(cwru, {}).net);
    expect(price(cwru, { score: 1300 }).net).toBeGreaterThan(price(cwru, {}).net);
    expect(price(cwru, { score: 36 }).net).toBeLessThan(price(cwru, { score: 30 }).net);
    expect(price(stanford, { score: 1600 }).net).toBe(price(stanford, {}).net);
    for (const s of SCHOOLS) for (const score of [400, 1000, 1600]) { const c = price(s, { score }); if (c.net < 0 || c.net > Math.max(c.sticker, price(s, {}).net)) expect.fail(`${s.name} at ${score}`); }
  });

  it('adds up four years with prices rising', () => {
    expect(fourYears(10_000)).toBeCloseTo(41_836, 0);
  });

  it('subtracts scholarships, stops at zero, and lets a typed price win', () => {
    expect(price(stanford, { mode: 'income', income: 30_000, scholarships: 50_000 }).net).toBe(0);
    expect(estimateCost(ucla, DEFAULT_COST, 12_345)).toMatchObject({ net: 12_345, manual: true });
  });

  it('rates cheaper as better, with or without a budget', () => {
    expect(affordabilityRating(10_000, null)).toBeGreaterThan(affordabilityRating(40_000, null));
    expect(affordabilityRating(30_000, 30_000)).toBe(7.5);
    expect(affordabilityRating(60_000, 30_000)).toBe(1);
  });
});
