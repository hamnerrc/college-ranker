import { decode, decodeCount, decodePay, decodeScore } from '../model/code.ts';
import type { Major } from '../model/program.ts';
import { FACTOR_KEYS, FIXED_KEYS, PAGE_FIELDS, TRAIT_KEYS, type School, type Traits } from '../model/types.ts';
import packed from './packed.json' with { type: 'json' };

const lines = (s: string) => s.split('\n');
const alias = lines(packed.alias), city = lines(packed.city), state = lines(packed.state);
const service = new Set(packed.service), wue = new Set(packed.wue), women = new Set(packed.women), men = new Set(packed.men);

/** Every school, alphabetical. Elsewhere a school is usually referred to by its index here. */
export const SCHOOLS: School[] = lines(packed.name).map((name, i) => {
  const s = { name, alias: alias[i], city: city[i], state: state[i] } as School;
  PAGE_FIELDS.forEach((f, j) => ((s as unknown as Record<string, number | null>)[f] = packed.numbers[j][i]));
  s.service = service.has(s.id);
  s.wue = wue.has(s.id);
  s.women = women.has(s.id);
  s.men = men.has(s.id);
  s.middle = packed.middle[i];
  s.base = packed.base[i] / 100;
  return s;
});
export const INDEX = new Map(SCHOOLS.map((s, i) => [s.id, i]));
export const STATES = [...new Set(state)].sort();

/** Estimated ratings, seven per school. Those that depend on the user start blank or unadjusted. */
export function blankRatings(): Float32Array {
  const out = new Float32Array(SCHOOLS.length * FACTOR_KEYS.length);
  FIXED_KEYS.forEach((key, j) => {
    const k = FACTOR_KEYS.indexOf(key);
    packed.ratings[j].forEach((r, i) => (out[i * FACTOR_KEYS.length + k] = r / 100));
  });
  return out;
}

/** What the quiz asks about, for one school. Pass `into` to reuse an object. */
export function traitsOf(i: number, into = {} as Traits): Traits {
  TRAIT_KEYS.forEach((k, j) => (into[k] = decodeScore(packed.traits[j], i)));
  return into;
}

/** Majors to choose from: group, then id and name. */
export const MAJOR_GROUPS = new Map<string, { id: string; name: string }[]>();
for (const m of packed.majors) MAJOR_GROUPS.set(m.group, [...(MAJOR_GROUPS.get(m.group) ?? []), m]);

/** Unpack one major, or null for an unknown id. Only the chosen ones are ever unpacked. */
export function loadMajor(id: string): Major | null {
  const m = packed.majors.find((x) => x.id === id);
  if (!m) return null;
  const n = SCHOOLS.length;
  const out: Major = { id, name: m.name, near: m.near, pay: m.pay, score: new Float32Array(n), degrees: new Uint16Array(n), earn: new Float32Array(n) };
  for (let at = 0, i = -1; at < m.schools.length; ) {
    if (m.schools[at] === '~') { i += 90; at++; continue; }
    i += decode(m.schools, at) + 1;
    out.score[i] = decodeScore(m.schools, at + 1);
    out.degrees[i] = decodeCount(m.schools, at + 2);
    out.earn[i] = decodePay(m.schools, at + 3);
    at += 4;
  }
  return out;
}

/** Where a ZIP code is, from its first three digits: right to within about 20 miles. */
export function findZip(zip: string): { state: string; lat: number; lon: number } | null {
  const hit = /^\d{3}/.test(zip) && packed.zips.match(new RegExp(`(?:^| )${zip.slice(0, 3)}([A-Z]{2})(-?\\d+),(-?\\d+)`));
  return hit ? { state: hit[1], lat: +hit[2] / 10, lon: -hit[3] / 10 } : null;
}
