/**
 * The quiz: majors, what's fun, and where. It isn't built until first opened. Answers
 * apply as they're given, live in the preferences, and so are saved with profiles.
 */
import { findZip, MAJOR_GROUPS } from './data/schools.ts';
import { $, make } from './dom.ts';
import { PLACE_WANTS, REGIONS, type Climate, type Distance, type PlaceKey, type Setting } from './model/location.ts';
import { SOCIAL_WANTS, type Size, type SocialKey } from './model/social.ts';
import type { Want } from './model/types.ts';
import type { Action, Preferences } from './state.ts';

const ANSWERS = ['No', 'A bit', 'A lot'];

export function makeQuiz(prefs: () => Preferences, act: (a: Action, message?: string) => void, done: () => void) {
  let show: (() => void)[] = []; // each puts one control in line with the saved answers

  function choice<T extends string>(label: string, options: [T, string][], get: () => T, set: (v: T) => void) {
    const select = make('select', { onchange: () => set(select.value as T) }, ...options.map(([value, text]) => make('option', { value, textContent: text })));
    show.push(() => { select.value = get(); });
    return make('label', { className: 'field' }, label, select);
  }

  function major(label: string, n: 0 | 1) {
    const select = make('select', { onchange: () => {
      const majors: [string, string] = [...prefs().majors];
      majors[n] = select.value;
      if (majors[0] === majors[1]) majors[1 - n] = ''; // the same one twice means one
      if (!majors[0]) majors.reverse();
      act({ type: 'majors', majors });
      update();
    } }, make('option', { value: '', textContent: n ? 'None' : 'Undecided' }),
    ...[...MAJOR_GROUPS].map(([group, list]) => make('optgroup', { label: group }, ...list.map((m) => make('option', { value: m.id, textContent: m.name })))));
    show.push(() => { select.value = prefs().majors[n]; });
    return make('label', { className: 'field' }, label, select);
  }

  /** Questions answered no, a bit or a lot, lined up in columns. */
  function grid<K extends string>(questions: Record<K, string>, get: () => Partial<Record<K, Want>>, set: (w: Partial<Record<K, Want>>) => void) {
    const rows = (Object.keys(questions) as K[]).map((k) => {
      const radios = ANSWERS.map((a, v) => make('input', { type: 'radio', name: `q-${k}`, ariaLabel: a, onchange: () => set({ ...get(), [k]: v as Want }) }));
      show.push(() => radios.forEach((r, v) => { r.checked = get()[k] === v; }));
      const row = make('div', { className: 'ask' }, make('span', { textContent: questions[k] }), ...radios.map((r) => make('label', {}, r)));
      row.setAttribute('role', 'radiogroup');
      row.setAttribute('aria-label', questions[k]);
      return row;
    });
    return make('div', {}, make('div', { className: 'ask head', ariaHidden: 'true' }, ...['Does it matter?', ...ANSWERS].map((a) => make('span', { textContent: a }))), ...rows);
  }

  function build() {
    const place = (patch: Partial<Preferences['location']>) => act({ type: 'location', patch });
    const zipNote = make('p', { className: 'soft' });
    const zip = make('input', { inputMode: 'numeric', maxLength: 5, autocomplete: 'off', placeholder: 'Optional', oninput: () => {
      zip.value = zip.value.replace(/\D/g, '');
      const home = findZip(zip.value);
      place({ zip: zip.value });
      if (home && prefs().cost.homeState !== home.state) act({ type: 'cost', patch: { homeState: home.state } });
      note();
    } });
    const note = () => {
      const home = findZip(prefs().location.zip);
      zipNote.textContent = home ? `That’s in ${home.state}.` : prefs().location.zip.length >= 3 ? 'No US area has that ZIP code.' : prefs().location.distance !== 'any' ? 'Add a ZIP code to use distance.' : '';
    };
    show.push(() => { if (document.activeElement !== zip) zip.value = prefs().location.zip; }, note);

    const regions = Object.keys(REGIONS).map((r) => make('input', { type: 'checkbox', value: r, onchange: () => place({ regions: regions.filter((c) => c.checked).map((c) => c.value) }) }));
    show.push(() => regions.forEach((c) => { c.checked = prefs().location.regions.includes(c.value); }));

    $('quiz').append(
      make('p', { className: 'soft', textContent: 'Skip anything that doesn’t matter to you. Rankings update as you answer.' }),
      make('div', { className: 'halves' }, make('div', {},
      make('h2', { textContent: 'What might you study?' }),
      major('1st choice', 0),
      major('2nd choice', 1),
      make('h2', { textContent: 'What would make college fun?' }),
      choice<Size>('Size', [['any', 'Any'], ['small', 'Small, under 4,000'], ['medium', 'Medium'], ['large', 'Large, 15,000+']], () => prefs().social.size, (size) => act({ type: 'social', patch: { size } })),
      grid<SocialKey>(SOCIAL_WANTS, () => prefs().social.wants, (wants) => act({ type: 'social', patch: { wants } })),
      ), make('div', {},
      make('h2', { textContent: 'Where?' }),
      make('label', { className: 'field' }, 'Home ZIP', zip),
      zipNote,
      choice<Distance>('From home', [['any', 'Any'], ['near', 'Within 2 hours’ drive'], ['mid', 'A longer drive'], ['far', 'A flight away']], () => prefs().location.distance, (distance) => { place({ distance }); note(); }),
      choice<Setting>('Setting', [['any', 'Any'], ['city', 'Big city'], ['mid', 'Mid-size or suburb'], ['town', 'College town'], ['rural', 'Small town or rural']], () => prefs().location.setting, (setting) => place({ setting })),
      choice<Climate>('Weather', [['any', 'Any'], ['warm', 'Warm winters'], ['mild', 'Mild all year'], ['seasons', 'Four seasons with snow']], () => prefs().location.climate, (climate) => place({ climate })),
      grid<PlaceKey>(PLACE_WANTS, () => prefs().location.wants, (wants) => place({ wants })),
      make('fieldset', {}, make('legend', { textContent: 'Regions you’d prefer' }), ...regions.map((c) => make('label', {}, c, ` ${c.value}`))),
      )),
      make('p', {},
        make('button', { type: 'button', className: 'button', textContent: 'See schools', onclick: done }),
        make('button', { type: 'button', className: 'link', textContent: 'Clear answers', onclick: () => act({ type: 'clearQuiz' }, 'Quiz answers cleared.') })),
    );
  }

  const update = () => show.forEach((f) => f());
  return {
    open() {
      if (show.length === 0) build();
      update();
    },
    update,
  };
}
