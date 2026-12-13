import { describe, expect, it } from 'vitest';
import { initialState, readState, reducer, type Action, type AppState } from '../src/state.ts';

const run = (actions: Action[], from: AppState = initialState()) => actions.reduce(reducer, from);

describe('profiles', () => {
  const tuned = run([
    { type: 'weight', factor: 'affordability', value: 9 }, { type: 'wildcard', value: 2 }, { type: 'picker', patch: { gpa: 3.7, count: 12, single: 'women' } },
    { type: 'override', id: 110662, factor: 'social', value: 3 }, { type: 'manualNet', id: 110662, value: 15_000 },
    { type: 'majors', majors: ['1107', '3025'] }, { type: 'social', patch: { size: 'small', wants: { coast: 2, sports: 0 } } },
    { type: 'location', patch: { zip: '981', distance: 'near', wants: { safe: 1 } } },
    { type: 'saveProfile', name: 'Cost first' },
  ]);

  it('bring back sliders, wildcard, overrides and typed prices', () => {
    const later = run([{ type: 'reset' }, { type: 'clearOverrides' }, { type: 'weight', factor: 'prestige', value: 10 }], tuned);
    const back = run([{ type: 'loadProfile', name: 'Cost first' }], later);
    expect(back.prefs).toEqual(tuned.prefs);
    expect(back.prefs.overrides[110662]).toEqual({ social: 3 });
    expect(later.prefs.majors).toEqual(['', '']);
    expect(later.prefs.social.wants).toEqual({});
    expect(back.prefs.majors).toEqual(['1107', '3025']);
    expect(back.prefs.social.wants).toEqual({ coast: 2, sports: 0 });
  });

  it('do not change when sliders move afterwards', () => {
    expect(run([{ type: 'weight', factor: 'affordability', value: 0 }], tuned).profiles[0].prefs.weights.affordability).toBe(9);
  });

  it('survive a trip through storage', () => {
    expect(readState(JSON.parse(JSON.stringify(tuned)))).toEqual(tuned);
  });
});

describe('a first visit', () => {
  it('starts with no applied schools or answers', () => {
    const s = initialState();
    expect(s.applied).toEqual([]);
    expect(s.prefs.majors).toEqual(['', '']);
    expect(s.prefs.cost.homeState).toBe(null);
  });
});

describe('reset', () => {
  it('neutralizes sliders and tastes but keeps facts the user entered', () => {
    const s = run([
      { type: 'weight', factor: 'social', value: 10 }, { type: 'location', patch: { climate: 'warm' } },
      { type: 'cost', patch: { homeState: 'CA' } }, { type: 'override', id: 1, factor: 'social', value: 4 },
      { type: 'toggleApplied', id: 110662 }, { type: 'reset' },
    ]);
    expect(s.prefs.weights).toEqual(initialState().prefs.weights);
    expect(s.prefs.location.climate).toBe('any');
    expect(s.prefs.cost.homeState).toBe('CA');
    expect(s.prefs.overrides[1]).toEqual({ social: 4 });
    expect(s.applied).toEqual([110662]);
  });
});

describe('quiz answers', () => {
  it('can be cleared without forgetting home or the sliders', () => {
    const s = run([
      { type: 'weight', factor: 'social', value: 9 }, { type: 'majors', majors: ['5138', ''] },
      { type: 'location', patch: { zip: '606', distance: 'far' } }, { type: 'clearQuiz' },
    ]);
    expect(s.prefs.majors).toEqual(['', '']);
    expect(s.prefs.location).toMatchObject({ zip: '606', distance: 'any' });
    expect(s.prefs.weights.social).toBe(9);
  });

  it('start blank for settings saved before the quiz existed', () => {
    const old = JSON.parse(JSON.stringify(run([{ type: 'weight', factor: 'social', value: 8 }])));
    delete old.prefs.social; delete old.prefs.majors; delete old.prefs.location.wants; delete old.prefs.location.zip;
    expect(readState(old)).toEqual(run([{ type: 'weight', factor: 'social', value: 8 }]));
  });

  it('drop anything that isn’t a real answer', () => {
    const s = readState({ prefs: { majors: ['1107', '<b>'], social: { size: 'huge', wants: { coast: 7, sports: 1, nope: 2 } }, location: { zip: '98x', distance: 'near' } } });
    expect(s.prefs.majors).toEqual(['1107', '']);
    expect(s.prefs.social).toEqual({ size: 'any', wants: { sports: 1 } });
    expect(s.prefs.location).toMatchObject({ zip: '', distance: 'near' });
  });
});

describe('overrides', () => {
  it('disappear completely when the last one is removed', () => {
    const s = run([{ type: 'override', id: 5, factor: 'social', value: 4 }, { type: 'override', id: 5, factor: 'social', value: null }]);
    expect(s.prefs.overrides).toEqual({});
  });
});

describe('damaged saved data', () => {
  it.each([null, 42, 'x', [], {}, { prefs: 7, applied: 'no', profiles: [{}, 3] }])('%j falls back to defaults', (bad) => {
    expect(readState(bad)).toEqual(initialState());
  });

  it('clamps out-of-range values and drops junk', () => {
    const s = readState({ prefs: { weights: { social: 99, prestige: 'high' }, wildcard: -3, overrides: { 7: { social: 50, nope: 1 }, abc: { social: 1 } } } });
    expect(s.prefs.weights.social).toBe(10);
    expect(s.prefs.weights.prestige).toBe(5);
    expect(s.prefs.wildcard).toBe(0);
    expect(readState({ prefs: { picker: { count: 900, gpa: 'A', single: 'all', keep: 1 } } }).prefs.picker).toEqual({ count: 20, gpa: null, single: 'none', keep: false });
    expect(s.prefs.overrides).toEqual({ 7: { social: 10 } });
  });
});
