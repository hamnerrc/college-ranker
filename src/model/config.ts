/** Everything you are likely to want to tweak: factors, defaults, hidden schools. */
import type { FactorMap } from './types.ts';

export interface FactorInfo {
  label: string;
  help: string;
  /** True if the "Will a top college still pay off?" slider scales this factor's weight. */
  wildcard: boolean;
}

export const FACTORS: FactorMap<FactorInfo> = {
  smallClasses: { label: 'Small classes', wildcard: false, help: 'Student–faculty ratio, size, undergraduate focus' },
  affordability: { label: 'Affordability', wildcard: false, help: 'Your estimated net price' },
  location: { label: 'Location', wildcard: false, help: 'Built from your quiz answers: setting, weather, distance and more' },
  social: { label: 'Social life', wildcard: false, help: 'Built from your quiz answers about what’s fun for you' },
  academics: { label: 'Academics', wildcard: true, help: 'Strength in your majors, plus SAT, graduation rate and research overall' },
  research: { label: 'Research & careers', wildcard: true, help: 'Research spending, graduates’ pay (in your majors too), nearby jobs' },
  prestige: { label: 'Prestige', wildcard: true, help: 'Selectivity, reputation, endowment' },
};

/** Neutral starting point: everything matters equally, AI's effect is uncertain. */
export const DEFAULT_WEIGHTS: FactorMap<number> = {
  academics: 5, research: 5, smallClasses: 5, affordability: 5, location: 5, social: 5, prestige: 5,
};
/** Where "Will a top college still pay off?" starts. The code calls that slider the wildcard. */
export const DEFAULT_WILDCARD = 5;

/** Answers to that question worth comparing, and what the page calls each one. */
export const STRESS_POINTS = [0, 3, 5, 7, 10] as const;
export const STRESS_WORDS = ['Barely', 'A bit', 'Partly', 'Mostly', 'Fully'];

/**
 * The five US service academies start out hidden. They cost little or nothing, but
 * in exchange for years of service, so a $0 price would flatter them unfairly.
 * One click in the app brings them back.
 */
export const DEFAULT_HIDDEN: readonly number[] = [128328, 130624, 164155, 197027, 197036];
