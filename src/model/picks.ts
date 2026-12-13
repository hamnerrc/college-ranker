/**
 * Which schools to apply to: the list with the best expected result.
 *
 * You can only attend one college, so a list is worth the best school on it that says
 * yes. Adding a school helps by (chance it admits you) x (how much better it is than what
 * you'd otherwise have). Picking the biggest gain each time is the known approach when
 * applications cost the same (Chade and Smith, "Simultaneous Search", 2006). Three
 * things keep that honest about how rough the numbers are:
 *
 *  1. Scores a few tenths apart are really ties, and visits and aid offers change minds.
 *     So each school's worth is its score give or take a bit. Without this, a list chases
 *     2% chances at schools that score a hair higher.
 *  2. Decisions aren't independent. If your essays are weaker than your grades suggest,
 *     that hurts everywhere at once. So results are averaged over a few versions of you,
 *     from unlucky to lucky, which makes safeties count for more.
 *  3. The numbers of reaches, targets and safeties are held to a common counselor's mix.
 */
import { logit, type Kind } from './chances.ts';

export interface Option { school: number; chance: number; kind: Kind; score: number }

export const KINDS: Kind[] = ['reach', 'target', 'safety'];

/** How many of each kind in a list of n: about a quarter safeties, the rest split, targets first. */
export function mix(n: number): Record<Kind, number> {
  const safety = Math.max(1, Math.round(n / 4)), reach = Math.floor((n - safety) / 2);
  return { reach, target: n - safety - reach, safety };
}

/** How much of the luck is shared by every school, in log-odds, and the versions of you to average over. */
const SHARED = 0.8;
const LUCK = [[-2.857, 0.0113], [-1.356, 0.2221], [0, 0.5333], [1.356, 0.2221], [2.857, 0.0113]] as const;
const STRETCH = Math.sqrt(1 + 0.35 * SHARED ** 2); // keeps the average chance the same
const given = (chance: number) => LUCK.map(([z]) => 1 / (1 + Math.exp(-(logit(chance) * STRETCH + SHARED * z))));

/** Chance of at least one yes, and how many to expect. */
export function outlook(list: Option[]): { any: number; offers: number } {
  const odds = list.map((o) => given(o.chance));
  return {
    any: 1 - LUCK.reduce((t, [, w], j) => t + w * odds.reduce((no, p) => no * (1 - p[j]), 1), 0),
    offers: list.reduce((t, o) => t + o.chance, 0),
  };
}

/** How much your real preference may differ from the score, as a standard deviation. */
const CHANGE_OF_MIND = 0.4;
/** Below this it's a lottery ticket, not a plan. */
const HOPELESS = 0.02;
const LEVELS = 16;

/** The best n. Schools in `keep` are on the list whatever happens, and count toward it. */
export function pick(all: Option[], n: number, keep: ReadonlySet<number> = new Set()): Option[] {
  const options = all.filter((o) => o.chance >= HOPELESS || keep.has(o.school));
  // With no offers you'd still find somewhere, so count each school from an ordinary one up.
  const sorted = options.map((o) => o.score).sort((a, b) => a - b), ordinary = sorted[sorted.length >> 1] ?? 0;
  const top = (sorted.at(-1) ?? 0) + 2.5 * CHANGE_OF_MIND, step = (top - ordinary) / LEVELS;
  const odds = options.map((o) => given(o.chance));
  // How likely each school is to turn out better than each level of good.
  const beats = options.map((o) => Float64Array.from({ length: LEVELS }, (_, t) => 1 / (1 + Math.exp((1.7 * (ordinary + (t + 0.5) * step - o.score)) / CHANGE_OF_MIND))));
  const chosen: number[] = options.flatMap((o, c) => (keep.has(o.school) ? [c] : []));
  const fixed = chosen.length, rest = Math.max(0, n - fixed);

  /** The option that adds most to `list`, or -1. */
  const best = (list: number[], allowed: (kind: Kind) => boolean): number => {
    // For each version of you and each level: the chance nothing on the list gets you that far.
    const short = LUCK.map(([, w], j) => Float64Array.from({ length: LEVELS }, (_, t) => list.reduce((no, c) => no * (1 - odds[c][j] * beats[c][t]), w)));
    const taken = new Set(list);
    let winner = -1, most = -1;
    for (let c = 0; c < options.length; c++) {
      if (taken.has(c) || !allowed(options[c].kind)) continue;
      let gain = 0;
      for (let j = 0; j < LUCK.length; j++) {
        let better = 0;
        for (let t = 0; t < LEVELS; t++) better += short[j][t] * beats[c][t];
        gain += odds[c][j] * better;
      }
      if (gain > most) { most = gain; winner = c; }
    }
    return winner;
  };

  // How many of each kind are still to find. If the kept schools lean one way, trim the rest to fit.
  const want = mix(n), left = { ...want };
  for (const c of chosen) left[options[c].kind] = Math.max(0, left[options[c].kind] - 1);
  while (left.reach + left.target + left.safety > rest) left[KINDS.reduce((a, k) => (left[k] > left[a] ? k : a))]--;

  while (chosen.length < fixed + rest) {
    let c = best(chosen, (k) => left[k] > 0);
    if (c < 0) c = best(chosen, () => true); // none left of that kind
    if (c < 0) break;
    left[options[c].kind]--;
    chosen.push(c);
  }
  // Early picks were made without knowing the later ones, so give each a chance to be replaced.
  for (let round = 0, moved = true; moved && round < 3; round++) {
    moved = false;
    for (let i = fixed; i < chosen.length; i++) {
      const c = best(chosen.filter((_, j) => j !== i), (k) => k === options[chosen[i]].kind);
      if (c >= 0 && c !== chosen[i]) { chosen[i] = c; moved = true; }
    }
  }
  return chosen.map((c) => options[c]);
}
