import { describe, expect, it } from 'vitest';
import { SCHOOLS } from '../src/data/schools.ts';
import { chanceOf, fitPool, kindOf, logit, rateFor, type Kind, type Student } from '../src/model/chances.ts';
import { KINDS, mix, outlook, pick, type Option } from '../src/model/picks.ts';

const named = (name: string) => SCHOOLS.find((s) => s.name === name)!;
const student = (s: Partial<Student> = {}): Student => ({ gpa: null, score: null, home: null, ...s });

/**
 * Admit rates (%) these universities published by GPA and by SAT score, with the overall
 * rate and typical score that year. UC bands are weighted GPAs, turned into rough unweighted
 * ones here (4.00+ to about 3.9, 3.70-3.99 to 3.67, 3.30-3.69 to 3.42, 3.00-3.29 to 3.1), and
 * ACT bands are in SAT points.
 *   UC: "Freshman admission profile", fall 2018. Princeton: Class of 2022. Stanford: fall 2016.
 */
const PUBLISHED: [name: string, type: 'public' | 'private', overall: number, typical: number, byGpa: [number, number][], byScore: [number, number][]][] = [
  ['UC Davis', 'public', 0.412, 1300, [[3.88, 75], [3.67, 30.5], [3.42, 9.5], [3.1, 2.9]], [[1480, 61.4], [1310, 44]]],
  ['UC San Diego', 'public', 0.302, 1370, [[3.9, 55.7], [3.67, 18.3], [3.42, 4.5]], [[1480, 52], [1310, 27.5]]],
  ['UCLA', 'public', 0.141, 1422, [[3.92, 25.5], [3.67, 3.7], [3.42, 1.4]], [[1480, 30.7], [1310, 9.7]]],
  ['Princeton', 'private', 0.055, 1495, [[4, 8.1], [3.95, 5.8], [3.85, 4.1], [3.75, 2.8], [3.65, 2.8], [3.55, 2.4]], [[1540, 8], [1435, 4.5], [1315, 3], [1180, 1.1]]],
  ['Stanford', 'private', 0.048, 1494, [[4, 6], [3.85, 4], [3.5, 1]], [[1580, 10], [1500, 7], [1300, 4], [1100, 1]]],
];

describe('chances', () => {
  it('come close to admit rates universities have published by GPA and by score', () => {
    const misses: number[] = [];
    for (const [name, type, admit, typical, byGpa, byScore] of PUBLISHED) {
      const school = { public: type === 'public' ? 1 : 0, state: '', admit, admitIn: null, admitOut: null, tests: 2, ...fitPool(admit, typical, type) } as const;
      const compare = (who: Student, real: number) => {
        const miss = logit(chanceOf(school, who)!) - logit(real / 100);
        expect(Math.abs(miss), `${name} ${JSON.stringify(who)}: ${(100 * chanceOf(school, who)!).toFixed(1)}% against ${real}%`).toBeLessThan(1);
        misses.push(miss);
      };
      for (const [gpa, real] of byGpa) compare(student({ gpa }), real);
      for (const [score, real] of byScore) compare(student({ score }), real);
    }
    // Typically within a factor of about 1.6 in odds, e.g. 30% against 21-41%.
    expect(Math.sqrt(misses.reduce((t, x) => t + x * x, 0) / misses.length)).toBeLessThan(0.5);
  });

  it('are the published rate when nothing is known about the student', () => {
    for (const s of SCHOOLS) expect(chanceOf(s, student({ home: 'none' }))).toBe(s.admit);
  });

  it('never fall with a better GPA, anywhere', () => {
    for (const s of SCHOOLS) {
      if (s.admit === null) continue;
      let last = 0;
      for (const gpa of [2, 2.5, 3, 3.5, 3.8, 4]) { const p = chanceOf(s, student({ gpa }))!; expect(p).toBeGreaterThanOrEqual(last); last = p; }
    }
  });

  it('use in-state and out-of-state rates where they’re published', () => {
    const unc = named('University of North Carolina at Chapel Hill'), who = { gpa: 3.9, score: 1450 };
    expect(rateFor(unc, 'NC')).toBe(0.37);
    expect(rateFor(unc, 'OH')).toBe(0.096);
    expect(chanceOf(unc, { ...who, home: 'NC' })!).toBeGreaterThan(2 * chanceOf(unc, { ...who, home: 'OH' })!);
    const rochester = named('University of Rochester');
    expect(rateFor(rochester, 'OR')).toBe(0.586); // the overall rate is pulled down by international applicants
    expect(rateFor(rochester, 'NY')).toBe(rochester.admit); // not published, so the overall one
  });

  it('ignore scores where they aren’t looked at, and weak ones where they’re optional', () => {
    const ucla = named('UCLA'), rochester = named('University of Rochester'), purdue = named('Purdue University');
    expect(chanceOf(ucla, student({ gpa: 3.9, score: 1590 }))).toBe(chanceOf(ucla, student({ gpa: 3.9 })));
    expect(chanceOf(rochester, student({ gpa: 3.9, score: 900 }))).toBe(chanceOf(rochester, student({ gpa: 3.9 })));
    expect(chanceOf(purdue, student({ gpa: 3.9, score: 900 }))!).toBeLessThan(chanceOf(purdue, student({ gpa: 3.9 }))!);
  });

  it('never call a very selective college a target, or a selective one safe', () => {
    for (const s of SCHOOLS) {
      const p = chanceOf(s, student({ gpa: 4, score: 1600 }));
      if (p === null) continue;
      if (s.admit! < 0.2) expect(kindOf(p, s.admit!), s.name).toBe('reach');
      else if (s.admit! < 0.5) expect(kindOf(p, s.admit!), s.name).not.toBe('safety');
    }
  });
});

describe('the picker', () => {
  const option = (school: number, chance: number, score: number): Option => ({ school, chance, score, kind: kindOf(chance, chance) });
  const count = (list: Option[], kind: Kind) => list.filter((o) => o.kind === kind).length;
  // Better schools are harder to get into, with some scatter.
  const market = Array.from({ length: 300 }, (_, i) => option(i, 0.02 + 0.96 * (i / 299), 8 - 3 * (i / 299) + ((i * 37) % 11) / 10));

  it('mixes reaches, targets and safeties, whatever the number', () => {
    expect(mix(8)).toEqual({ reach: 3, target: 3, safety: 2 });
    for (let n = 1; n <= 20; n++) {
      const list = pick(market, n), want = mix(n);
      expect(KINDS.reduce((t, k) => t + want[k], 0)).toBe(n);
      expect(new Set(list.map((o) => o.school)).size).toBe(n);
      for (const k of KINDS) expect(count(list, k), `${n} ${k}`).toBe(want[k]);
    }
  });

  it('prefers the better school at the same chance, and the likelier one at the same score', () => {
    const list = pick([option(0, 0.9, 6), option(1, 0.9, 7), option(2, 0.5, 8), option(3, 0.4, 8), option(4, 0.5, 5), option(5, 0.5, 5)], 2);
    expect(list.map((o) => o.school).sort()).toEqual([1, 2]);
  });

  it('doesn’t chase long shots for a hair’s difference in score', () => {
    const list = pick([option(0, 0.03, 7.7), option(1, 0.25, 7.5), option(2, 0.5, 7.4), option(3, 0.9, 7.3), option(4, 0.9, 5), option(5, 0.9, 5), option(6, 0.9, 5), option(7, 0.005, 9)], 3);
    expect(list.map((o) => o.school).sort()).toEqual([1, 2, 3]);
  });

  it('can’t be improved by trading one school for another of its kind', () => {
    const floor = [...market].sort((a, b) => a.score - b.score)[150].score;
    // Expected best, worked out the long way: the chance of doing better than each level, added up.
    const value = (list: Option[]) => [[-2.857, 0.0113], [-1.356, 0.2221], [0, 0.5333], [1.356, 0.2221], [2.857, 0.0113]].reduce((total, [z, w]) => {
      let v = 0;
      for (let t = floor; t < 11; t += 0.02) {
        v += 0.02 * (1 - list.reduce((no, o) => no * (1 - 1 / (1 + Math.exp(-(logit(o.chance) * Math.sqrt(1 + 0.35 * 0.64) + 0.8 * z))) / (1 + Math.exp((1.7 * (t - o.score)) / 0.4))), 1));
      }
      return total + w * v;
    }, 0);
    const list = pick(market, 8), best = value(list);
    for (const out of list) for (const o of market) {
      if (o.kind === out.kind && !list.includes(o)) expect(value([...list.filter((x) => x !== out), o])).toBeLessThanOrEqual(best + 0.002);
    }
  });

  it('keeps schools already applied to and fills in around them', () => {
    const keep = new Set([0, 1, 2, 3]); // all long shots
    const list = pick(market, 8, keep);
    expect(list).toHaveLength(8);
    for (const i of keep) expect(list.some((o) => o.school === i)).toBe(true);
    expect(count(list, 'safety')).toBe(2);
    expect(pick(market, 2, keep)).toHaveLength(4);
  });

  it('gives what it can when little fits', () => {
    expect(pick([], 8)).toEqual([]);
    expect(pick(market.slice(0, 5), 8)).toHaveLength(5);
  });

  it('knows bad luck can strike everywhere at once', () => {
    const { any, offers } = outlook(Array.from({ length: 5 }, (_, i) => option(i, 0.3, 7)));
    expect(offers).toBeCloseTo(1.5);
    expect(any).toBeLessThan(1 - 0.7 ** 5); // what five independent tries would give
    expect(any).toBeGreaterThan(0.6);
  });
});
