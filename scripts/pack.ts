/**
 * Boil data/schools.json and data/programs.json down to what the page needs:
 * src/data/packed.json. Runs as part of `npm run build`. All the scoring of public
 * facts happens here, so the page neither carries those facts nor spends time on them.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fitPool } from '../src/model/chances.ts';
import { encode, encodeCount, encodePay, encodeScore, SKIP } from '../src/model/code.ts';
import { MAJOR_LIST, rateMajor, type Program } from '../src/model/majors.ts';
import { blend, RECIPES, TRAITS } from '../src/model/ratings.ts';
import { FIXED_KEYS, PAGE_FIELDS, TRAIT_KEYS, type Facts } from '../src/model/types.ts';

const at = (p: string) => new URL(`../${p}`, import.meta.url);
const read = <T>(p: string) => JSON.parse(readFileSync(at(p), 'utf8')) as T;
const raw = read<{ fields: string[]; rows: unknown[][] }>('data/schools.json');
const programs = read<{
  degrees: Record<string, [id: number, degrees: number, pay: number | null, measured: number][]>;
  papers: Record<string, Record<string, number>>; // school -> research subject -> papers
  zips: Record<string, [state: string, lat: number, lon: number]>;
}>('data/programs.json');

const facts = raw.rows
  .map((r) => Object.fromEntries(raw.fields.map((f, i) => [f, r[i]])) as unknown as Facts)
  .sort((a, b) => a.name.localeCompare(b.name));
const index = new Map(facts.map((s, i) => [s.id, i]));

// --- majors -------------------------------------------------------------------
const allDegrees = new Float64Array(facts.length);
for (const list of Object.values(programs.degrees)) for (const [id, n] of list) allDegrees[index.get(id)!] += n;
facts.forEach((s) => (s.majors = 0));

const median = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1] ?? 0;

const majors = MAJOR_LIST.map((m) => {
  const offered = new Map<number, { degrees: number; paid: number; measured: number }>();
  for (const cip of m.cips)
    for (const [id, n, pay, measured] of programs.degrees[cip] ?? []) {
      const i = index.get(id)!, p = offered.get(i) ?? { degrees: 0, paid: 0, measured: 0 };
      p.degrees += n;
      if (pay !== null && measured > 0) { p.paid += pay * measured; p.measured += measured; }
      offered.set(i, p);
    }
  for (const [i, p] of offered) {
    if (p.degrees < 1.5) offered.delete(i); // a stray graduate isn't a program
    else if (p.degrees >= 5) facts[i].majors++;
  }
  const scores = rateMajor(new Map([...offered].map(([i, p]): [number, Program] => {
    const s = facts[i];
    const papers = Object.entries(programs.papers[s.id] ?? {}).reduce((t, [sub, n]) => (m.research.some((r) => sub.startsWith(r)) ? t + n : t), 0);
    return [i, { degrees: p.degrees, share: p.degrees / allDegrees[i], papers, perStudent: papers / (s.undergrads + s.grads) }];
  })));
  const pay = (p: { paid: number; measured: number }) => (p.measured > 0 ? p.paid / p.measured : null);
  // Four characters a school: gap since the last one, score, degrees, pay.
  let text = '', last = -1;
  for (const [i, p] of [...offered].sort((a, b) => a[0] - b[0])) {
    let gap = i - last - 1;
    for (; gap >= 90; gap -= 90) text += SKIP;
    text += encode(gap) + encodeScore(scores.get(i)!) + encodeCount(p.degrees) + encodePay(pay(p));
    last = i;
  }
  return { id: m.id, name: m.name, group: m.group, near: m.near, pay: Math.round(median([...offered.values()].map(pay).filter((x) => x !== null))), schools: text };
});

// --- who applies where ----------------------------------------------------------
// Where few students send scores, those who do are the high ones, so average in 2019.
const reported = (s: Facts) => (s.score !== null && s.score2019 !== null && (s.scoreShare ?? 0) < 60 ? (s.score + s.score2019) / 2 : s.score ?? s.score2019);
// A school with no scores at all gets the usual one for its graduation rate.
const known = facts.filter((s) => reported(s) !== null && s.gradRate !== null), mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const [gx, gy] = [mean(known.map((s) => s.gradRate!)), mean(known.map((s) => reported(s)!))];
const slope = mean(known.map((s) => (s.gradRate! - gx) * (reported(s)! - gy))) / mean(known.map((s) => (s.gradRate! - gx) ** 2));
const pools = facts.map((s) => fitPool(s.admit ?? 1, reported(s) ?? gy + slope * ((s.gradRate ?? gx) - gx), s.public ? 'public' : 'private'));

// --- ZIP codes: each state's three-digit prefixes with tenths of a degree -------------
const zips = Object.entries(programs.zips).map(([zip, [state, lat, lon]]) => `${zip}${state}${Math.round(lat * 10)},${Math.round(-lon * 10)}`).join(' ');

const text = (get: (s: Facts) => string) => facts.map((s) => get(s).replace(/\s+/g, ' ').trim()).join('\n');
const packed = {
  name: text((s) => s.name),
  alias: text((s) => s.alias.slice(0, 90)),
  city: text((s) => s.city),
  state: text((s) => s.state),
  service: facts.filter((s) => s.flag === 'service').map((s) => s.id),
  wue: facts.filter((s) => s.wue).map((s) => s.id),
  women: facts.filter((s) => s.flag?.includes('women')).map((s) => s.id),
  men: facts.filter((s) => / men|^men/.test(s.flag ?? '')).map((s) => s.id),
  middle: pools.map((p) => Math.round(p.middle)),
  base: pools.map((p) => Math.round(p.base * 100)), // hundredths
  numbers: PAGE_FIELDS.map((f) => facts.map((s) => (f === 'lat' || f === 'lon' ? Math.round(s[f] * 100) / 100 : s[f]))),
  ratings: FIXED_KEYS.map((k) => facts.map((s) => Math.round(blend(RECIPES[k], s) * 100))), // hundredths
  traits: TRAIT_KEYS.map((k) => facts.map((s) => encodeScore(blend(TRAITS[k], s))).join('')),
  majors, zips,
};
const json = JSON.stringify(packed), size = (x: unknown) => `${Math.round(JSON.stringify(x).length / 1000)} KB`;
writeFileSync(at('src/data/packed.json'), json);
console.log(`packed ${facts.length} schools and ${majors.length} majors, ${size(packed)} (majors ${size(majors)})`);
