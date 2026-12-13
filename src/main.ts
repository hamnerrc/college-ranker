/**
 * The page. Built to stay cheap: it does nothing until you touch something, folds
 * fast slider movement into one update per frame, keeps only the rows in view, and
 * rewrites only the bits of text that actually changed.
 */
import { blankRatings, findZip, INDEX, loadMajor, SCHOOLS, STATES, traitsOf } from './data/schools.ts';
import { $, input, make, put } from './dom.ts';
import { chanceOf, kindOf, rateFor, type Kind } from './model/chances.ts';
import { DEFAULT_HIDDEN, FACTORS, STRESS_POINTS, STRESS_WORDS } from './model/config.ts';
import { affordabilityRating, estimateCost, fourYears, type CostEstimate, type CostMode } from './model/cost.ts';
import { locationRating, milesBetween } from './model/location.ts';
import { KINDS, outlook, pick, type Option } from './model/picks.ts';
import { academicsRating, researchRating, strength, type Major } from './model/program.ts';
import { rank, rankOf, weightShares, wildcardMultiplier } from './model/ranking.ts';
import { socialRating } from './model/social.ts';
import { FACTOR_KEYS, type FactorKey } from './model/types.ts';
import { makeQuiz } from './quiz.ts';
import { initialState, readState, reducer, type Action, type AppState, type PickerSettings, type Preferences } from './state.ts';
import './style.css';

const commas = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const count = (x: number) => commas.format(x);
const usd = (x: number) => `$${count(Math.round(x / 100) * 100)}`; // to the nearest $100
const short = (x: number) => String(Math.round(x * 10) / 10);
const rounded = (x: number) => (x < 20 ? x : x < 100 ? Math.round(x / 5) * 5 : Math.round(x / 10) * 10);

// --- state, saved to this browser ---------------------------------------------
const KEY = 'college-calculator:v1';
let state: AppState = load();
let undo: AppState | null = null;
let saveTimer = 0;

function load(): AppState {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return readState(JSON.parse(saved));
  } catch { /* storage blocked or damaged: start fresh */ }
  return initialState();
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    put($('note'), 'This browser won’t save settings. Use Download backup.');
  }
}
addEventListener('pagehide', () => { if (saveTimer) save(); });

/** Apply a change. `message` is for big ones, and comes with an Undo. */
function act(action: Action, message?: string) {
  const before = state;
  state = reducer(state, action);
  undo = message ? before : null;
  $('note').replaceChildren(...(message ? [`${message} `, make('button', { className: 'link', textContent: 'Undo', onclick: () => act({ type: 'replace', state: undo! }) })] : []));
  if (message || action.type === 'replace') showControls();
  if (!saveTimer) saveTimer = window.setTimeout(save, 800);
  refreshSoon();
}

// --- numbers behind the list ----------------------------------------------------
const K = FACTOR_KEYS.length;
const [AFFORD, PLACE, FUN, ACADEMICS, RESEARCH] = (['affordability', 'location', 'social', 'academics', 'research'] as const).map((k) => FACTOR_KEYS.indexOf(k));
const general = blankRatings(); // from public facts alone
const estimates = general.slice(); // fitted to the user's quiz answers and finances
const ratings = general.slice(); // with the user's own ratings on top
const scores = new Float64Array(SCHOOLS.length);
let order = new Uint16Array(0); // indexes of visible schools, best first
let shares: number[] = [];
let rated: Preferences | null = null; // the preferences `ratings` was worked out for
let visibleFor: number[] | null = null;
let majors: Major[] = []; // the chosen ones
const related = new Map<string, Major[]>(); // and what can stand in for each

const costOf = (i: number): CostEstimate => estimateCost(SCHOOLS[i], state.prefs.cost, state.prefs.manualNet[SCHOOLS[i].id]);

function recalculate() {
  const p = state.prefs;
  const newCost = !rated || rated.cost !== p.cost || rated.manualNet !== p.manualNet;
  const newPlace = !rated || rated.location !== p.location;
  const newFun = !rated || rated.social !== p.social;
  const newMajors = !rated || rated.majors !== p.majors;
  if (newMajors) {
    const load = (ids: string[]) => ids.map(loadMajor).filter((m) => m !== null);
    majors = load(p.majors);
    related.clear();
    for (const m of majors) related.set(m.id, load(m.near));
  }
  if (newCost || newPlace || newFun || newMajors) {
    const home = findZip(p.location.zip), traits = traitsOf(0);
    SCHOOLS.forEach((s, i) => {
      const at = i * K;
      if (newPlace || newFun) traitsOf(i, traits);
      if (newCost) estimates[at + AFFORD] = affordabilityRating(costOf(i).net, p.cost.budget);
      if (newPlace) estimates[at + PLACE] = locationRating(s, traits, p.location, home);
      if (newFun) estimates[at + FUN] = socialRating(s.undergrads, traits, p.social);
      if (newMajors) {
        const strengths = majors.map((m) => strength(m, i, related.get(m.id)!));
        estimates[at + ACADEMICS] = academicsRating(general[at + ACADEMICS], strengths);
        estimates[at + RESEARCH] = researchRating(general[at + RESEARCH], majors, strengths, i);
      }
    });
  }
  if (newCost || newPlace || newFun || newMajors || rated!.overrides !== p.overrides) {
    ratings.set(estimates);
    for (const [id, mine] of Object.entries(p.overrides)) {
      const i = INDEX.get(+id);
      if (i !== undefined) FACTOR_KEYS.forEach((k, j) => { if (mine[k] !== undefined) ratings[i * K + j] = mine[k]; });
    }
  }
  rated = p;
  if (visibleFor !== state.hidden) {
    visibleFor = state.hidden;
    const skip = new Set(state.hidden);
    order = Uint16Array.from(SCHOOLS.keys()).filter((i) => !skip.has(SCHOOLS[i].id));
  }
  shares = weightShares(p.weights, p.wildcard);
  rank(ratings, shares, order, scores);
}

let queued = false;
function refreshSoon() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    recalculate();
    showLabels();
    showList();
    showMine();
    showPicksSoon();
    detail?.update();
  });
}

// --- rows, shared by the list and "Your schools" -----------------------------------
interface Row { li: HTMLLIElement; button: HTMLButtonElement; rank: HTMLElement; name: HTMLElement; place: HTMLElement; price: HTMLElement; score: HTMLElement; school: number }

function addRow(to: HTMLElement, rows: Row[]): Row {
  const cell = () => make('span');
  const [rankEl, who, price, score, name, place] = [cell(), cell(), cell(), cell(), make('b'), make('small')];
  who.append(name, ' ', place);
  const button = make('button', { type: 'button', className: 'row' }, rankEl, who, price, score);
  const row: Row = { li: make('li', {}, button), button, rank: rankEl, name, place, price, score, school: -1 };
  button.onclick = () => openSchool(row.school === open ? -1 : row.school);
  to.append(row.li);
  rows.push(row);
  return row;
}

/** Fill the first `items.length` rows and hide the rest. Each item is a place in `order`. `first` replaces the rank. */
function fill(to: HTMLElement, rows: Row[], items: number[], applied: Set<number> | null, first?: (school: number) => string) {
  const nothing = shares.every((s) => s === 0);
  items.forEach((pos, n) => {
    const i = order[pos], s = SCHOOLS[i], row = rows[n] ?? addRow(to, rows), is = !!applied?.has(s.id);
    row.school = i;
    put(row.name, s.name);
    put(row.place, `${is ? 'applied · ' : ''}${s.city}, ${s.state}`);
    put(row.rank, first ? first(i) : count(pos + 1));
    put(row.price, usd(costOf(i).net));
    put(row.score, nothing ? '–' : scores[i].toFixed(2));
    row.button.classList.toggle('applied', is);
    if (row.button.ariaPressed !== String(i === open)) row.button.ariaPressed = String(i === open);
    if (row.li.hidden) row.li.hidden = false;
  });
  for (let n = items.length; n < rows.length; n++) if (!rows[n].li.hidden) rows[n].li.hidden = true;
}

// --- the list -------------------------------------------------------------------
const listRows: Row[] = [];
const STEP = 4; // rows are refilled after scrolling past this many, not on every pixel
let found = new Uint16Array(0); // places in `order` that match the search
let from = 0; // the first row that exists
let rowHeight = 32, inView = 20;

/** Lower-case names to search, built the first time someone searches. */
let haystack: string[] | null = null;
function matcher(): ((i: number) => boolean) | null {
  const q = input('search').value.trim().toLowerCase();
  if (!q) return null;
  if (q.length === 2 && STATES.includes(q.toUpperCase())) return (i) => SCHOOLS[i].state === q.toUpperCase();
  haystack ??= SCHOOLS.map((s) => `${s.name} ${s.alias} ${s.city}`.toLowerCase());
  const words = q.split(/\s+/);
  return (i) => words.every((w) => haystack![i].includes(w));
}

/** The list changed: search again, then show the part in view. */
function showList() {
  if (view !== 'schools') return;
  const matches = matcher(), nothing = shares.every((s) => s === 0);
  found = Uint16Array.from(order.keys());
  if (matches) found = found.filter((pos) => matches(order[pos]));
  $('list').style.height = `${found.length * rowHeight}px`;
  showRows();

  // One line of help at a time, most useful first.
  const [text, link, to] = nothing ? ['Every slider is at 0. Raise one to rank schools.']
    : found.length === 0 ? ['No school matches.']
      : !quizTaken() ? ['New here?', 'Take the short quiz so this fits you', 'quiz']
        : state.prefs.cost.homeState === null ? ['Public colleges show out-of-state costs.', 'Set your home state', 'costs']
          : state.prefs.picker.gpa === null ? ['Ready to apply?', 'Pick a mix of reaches, targets and safeties', 'picker'] : [''];
  put($('status'), text);
  put($('hintGo'), link ?? '');
  $('hintGo').dataset.to = to;
  $('hint').hidden = !text;
  put($('count'), `${count(found.length)} ${found.length === 1 ? 'school' : 'schools'}. Scores compare them. They aren’t your odds of getting in.`);
  const n = state.hidden.length, academies = n === DEFAULT_HIDDEN.length && DEFAULT_HIDDEN.every((id) => state.hidden.includes(id));
  if ($('hidden').dataset.n !== `${n}${academies}`) {
    $('hidden').dataset.n = `${n}${academies}`;
    $('hidden').replaceChildren(...(n ? [academies ? '5 military academies hidden. ' : `${n} hidden. `, make('button', { className: 'link', textContent: 'Show', onclick: () => act({ type: 'unhideAll' }) })] : []));
  }
}

function showRows() {
  const top = Math.floor($('scroller').scrollTop / rowHeight);
  from = Math.max(0, Math.floor(top / STEP) * STEP - STEP);
  // Rows are reused, so if one has the keyboard's attention, hand it to wherever that school went.
  const focused = listRows.find((r) => r.button === document.activeElement), school = focused?.school;
  fill($('list'), listRows, [...found.subarray(from, from + inView + 3 * STEP)], new Set(state.applied));
  $('list').style.paddingTop = `${from * rowHeight}px`;
  if (focused && focused.school !== school) listRows.find((r) => r.school === school && !r.li.hidden)?.button.focus({ preventScroll: true });
}

/** Learn how many rows fit. Runs when the list's box appears or changes size. */
function measure() {
  if (view !== 'schools' || !listRows.length) return;
  const box = $('scroller'), height = listRows[0].button.offsetHeight;
  if (!height) return; // out of sight
  if (height !== rowHeight) { box.scrollTop *= height / rowHeight; rowHeight = height; }
  inView = Math.ceil(box.clientHeight / rowHeight);
  $('columns').style.paddingRight = `${8 + box.offsetWidth - box.clientWidth}px`; // line up with rows beside a scrollbar
  showList();
}

// --- your schools ------------------------------------------------------------------
const mineRows: Row[] = [];
function showMine() {
  const applied = new Set(state.applied), items: number[] = [];
  order.forEach((i, pos) => { if (applied.has(SCHOOLS[i].id)) items.push(pos); });
  fill($('mineList'), mineRows, items, null);
  put($('mineNote'), items.length ? '' : 'None yet. Open a school and tick “I applied here” to keep it in view.');
}

// --- the picker ------------------------------------------------------------------------
const GROUPS: Record<Kind, [one: string, many: string, means: string]> = {
  reach: ['reach', 'reaches', 'you’d need some luck'], target: ['target', 'targets', 'could go either way'], safety: ['safety', 'safeties', 'very likely'],
};
const groups = KINDS.map((kind) => ({ kind, title: make('h3'), list: make('ol'), rows: [] as Row[] }));
/** Majors that often have their own, tougher admissions: computing, engineering, nursing, business. */
const CROWDED = /^(11|14|5138|52)/;
let picked: Option[] = [];
let picking = 0;

const percentOf = (p: number) => (p < 0.01 ? '<1%' : p > 0.95 ? '95%+' : p < 0.1 ? `${Math.round(p * 100)}%` : `${Math.round(p * 20) * 5}%`);
function chance(i: number): { chance: number; kind: Kind } | null {
  const { picker, cost } = state.prefs, p = chanceOf(SCHOOLS[i], { gpa: picker.gpa, score: cost.score, home: cost.homeState });
  return p === null ? null : { chance: p, kind: kindOf(p, rateFor(SCHOOLS[i], cost.homeState)!) };
}

/** Picking takes a few milliseconds, so wait for a pause rather than doing it all through a drag. */
function showPicksSoon() {
  clearTimeout(picking);
  if (view === 'picker') picking = window.setTimeout(choose, 120);
}

function choose() {
  const { picker, cost, majors: wanted } = state.prefs, applied = new Set(state.applied);
  const keep = new Set<number>(), options: Option[] = [];
  for (const i of order) {
    const s = SCHOOLS[i], c = chance(i);
    if (!c) continue;
    if (picker.keep && applied.has(s.id)) keep.add(i);
    else if (s.service || (s.women && picker.single !== 'women') || (s.men && picker.single !== 'men')) continue;
    else if (cost.budget !== null && costOf(i).net > cost.budget) continue;
    else if (majors[0] && majors[0].degrees[i] === 0) continue;
    options.push({ school: i, ...c, score: scores[i] });
  }
  const nothing = shares.every((x) => x === 0);
  picked = nothing ? [] : pick(options, picker.count, keep);

  const { any, offers } = outlook(picked), bad = input('gpa').validity.rangeOverflow;
  put($('outlook'), bad ? 'Use your unweighted GPA, which is 4.0 or lower.'
    : nothing ? 'Every slider is at 0. Raise one so there’s something to pick by.'
      : !picked.length ? 'Nothing fits. Try a higher budget or a different major.'
        : `You’d likely get into about ${Math.max(1, Math.round(offers))} of these ${picked.length}. Chance of at least one: ${any > 0.95 ? 'over 95%' : percentOf(any)}.`);
  const notes = [
    picker.gpa === null && cost.score === null ? 'Add your GPA for your own chances. For now these are each college’s overall admit rate.' : 'Chances are rough estimates. Essays, activities and classes matter too.',
    majors[0] && CROWDED.test(wanted[0]) ? `${majors[0].name} is often harder to get into than the college itself.` : '',
    cost.budget !== null ? `Only schools within your ${usd(cost.budget)} budget.` : '',
    picked.length && picked.length < picker.count ? `Only ${picked.length} fit.` : keep.size > picker.count ? `You’ve already applied to ${keep.size}.` : '',
    'Don’t like one? Open it and choose Hide school.',
  ];
  put($('pickNote'), notes.filter(Boolean).join(' '));
  drawPicks();
}

function drawPicks() {
  const applied = new Set(state.applied), at = new Map(Array.from(order, (i, pos) => [i, pos]));
  for (const { kind, title, list, rows } of groups) {
    const mine = picked.filter((o) => o.kind === kind && at.has(o.school)).sort((a, b) => b.score - a.score), [one, many, means] = GROUPS[kind];
    title.hidden = !mine.length;
    put(title, `${mine.length} ${mine.length === 1 ? one : many}: ${means}`);
    const odds = new Map(mine.map((o) => [o.school, percentOf(o.chance)]));
    fill(list, rows, mine.map((o) => at.get(o.school)!), applied, (i) => odds.get(i)!);
  }
}

// --- moving around -------------------------------------------------------------------
type View = 'sliders' | 'schools' | 'quiz' | 'costs' | 'picker' | 'profiles' | 'about';
let view: View = 'schools';

function go(to: View) {
  if (innerWidth < 1200) openSchool(-1); // where it would be in the way
  view = to;
  document.body.dataset.view = to;
  for (const b of $('nav').querySelectorAll('button')) {
    if (b.dataset.to === to) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  for (const s of ['schools', 'quiz', 'costs', 'picker', 'profiles', 'about']) $(s).hidden = s !== to;
  if (to === 'quiz') quiz.open();
  if (to === 'schools') showList();
  if (to === 'picker') choose();
}

// --- one school, opened -----------------------------------------------------------
let open = -1; // its index
let detail: { update: () => void } | null = null;

function openSchool(i: number) {
  if (i === open) return;
  open = i;
  document.body.classList.toggle('open', i >= 0);
  $('mine').hidden = i >= 0;
  $('school').hidden = i < 0;
  detail = i < 0 ? null : buildDetail(i);
  if (i < 0) $('school').replaceChildren();
  else if (innerWidth <= 720) scrollTo(0, 0);
  showList();
  if (view === 'picker') drawPicks();
}

function buildDetail(i: number) {
  const s = SCHOOLS[i], percent = (x: number) => `${Math.round(x * 100)}%`;
  const lines = new Map<string, [dt: HTMLElement, dd: HTMLElement]>(['Cost a year', 'Real cost', 'Four years', 'Discount', 'Scholarships', 'Debt', '1st major', '2nd major', 'Typical pay', 'Admission', 'Your chance', 'Students', 'From home']
    .map((label) => [label, [make('dt', { textContent: label }), make('dd')]]));
  const list = make('dl', {}, ...[...lines.values()].flat());
  /** One labelled fact. Hides the line when there's nothing to say. */
  const say = (label: string, text: string | false) => {
    const [dt, dd] = lines.get(label)!;
    put(dd, text || '');
    dt.hidden = dd.hidden = !text;
  };

  const net = make('input', { type: 'number', min: '0', max: '200000', step: '500', placeholder: 'If you know it', ariaLabel: 'Real cost a year, if you know it', value: String(state.prefs.manualNet[s.id] ?? '') });
  net.onchange = () => act({ type: 'manualNet', id: s.id, value: net.value === '' || !net.checkValidity() ? null : net.valueAsNumber });
  lines.get('Real cost')![1].append('$ ', net);
  const appliedBox = make('input', { type: 'checkbox', onchange: () => act({ type: 'toggleApplied', id: s.id }) });

  const rates = FACTOR_KEYS.map((k, j) => {
    const slider = make('input', { type: 'range', min: '0', max: '10', step: '0.5', ariaLabel: `${FACTORS[k].label}, your rating` });
    const value = make('output');
    const back = make('button', { type: 'button', textContent: '↺', onclick: () => act({ type: 'override', id: s.id, factor: k, value: null }) });
    // Show the number while dragging; re-rank on release.
    slider.oninput = () => put(value, Number(slider.value).toFixed(1));
    slider.onchange = () => act({ type: 'override', id: s.id, factor: k, value: Number(slider.value) });
    return { el: make('div', { className: 'rate', title: FACTORS[k].help }, make('span', { textContent: FACTORS[k].label }), slider, value, back), slider, value, back, k, j };
  });
  const ranks = STRESS_POINTS.map(() => make('span')), where = make('p', { className: 'soft' });

  const update = () => {
    const cost = costOf(i), mine = state.prefs.overrides[s.id] ?? {}, home = findZip(state.prefs.location.zip);
    put(where, `${s.city}, ${s.state} · ${s.service ? 'military academy' : s.public ? 'public' : 'private'}${cost.residency ? `, ${cost.residency}` : ''} · ranked ${count(rankOf(i, ratings, shares, order))}`);
    say('Cost a year', cost.manual ? `${usd(cost.net)}, the number you entered` : `${usd(cost.net)} (${usd(cost.sticker)} before aid)`);
    say('Four years', `${usd(fourYears(cost.net))}, if costs rise 3% a year`);
    say('Discount', cost.deal !== null && !cost.manual && `Assumes you get the ${cost.deal} rate. You have to apply, and some majors don’t qualify.`);
    say('Scholarships', !s.service && (cost.merit >= 2000 ? `Often given for grades or scores, around ${usd(cost.merit)} a year` : 'Rarely given for grades or scores'));
    say('Debt', s.debt !== null && (s.borrowPct !== null ? `${s.borrowPct}% borrow, owing about ${usd(s.debt)}` : `Borrowers owe about ${usd(s.debt)}`));
    say('Typical pay', s.earn10 !== null && `${usd(s.earn10)}, ten years after starting`);
    say('Admission', s.admit !== null && `${percent(s.admit)} get in${s.gradRate !== null ? `, ${percent(s.gradRate)} graduate` : ''}`);
    const { picker, cost: given } = state.prefs, mineToo = picker.gpa !== null || given.score !== null ? chance(i) : null;
    say('Your chance', mineToo !== null && `About ${percentOf(mineToo.chance)}, a ${mineToo.kind}`);
    say('Students', `${count(s.undergrads)} undergrads${s.ratio !== null ? `, ${s.ratio} per professor` : ''}`);
    ['1st major', '2nd major'].forEach((label, n) => {
      const m = majors[n] as Major | undefined, degrees = m ? rounded(m.degrees[i]) : 0;
      say(label, !!m && (degrees === 0 ? `${m.name}: no graduates reported, so it may not be offered`
        : `${m.name}: ${count(degrees)} ${degrees === 1 ? 'graduate' : 'graduates'} a year${m.earn[i] > 0 ? `, earning ${usd(m.earn[i])} in five years` : ''}`));
    });
    say('From home', home !== null && `About ${count(Math.max(10, Math.round(milesBetween(s, home) / 10) * 10))} miles`);
    for (const { slider, value, back, k, j } of rates) {
      const r = ratings[i * K + j];
      slider.value = String(r);
      put(value, r.toFixed(1));
      back.hidden = mine[k] === undefined;
      back.title = back.ariaLabel = `Use the estimate, ${estimates[i * K + j].toFixed(1)}`;
    }
    STRESS_POINTS.forEach((w, n) => put(ranks[n], count(rankOf(i, ratings, weightShares(state.prefs.weights, w), order))));
    if (document.activeElement !== net) net.value = String(state.prefs.manualNet[s.id] ?? '');
    appliedBox.checked = state.applied.includes(s.id);
  };
  update();

  $('school').replaceChildren(
    make('div', {}, make('h2', { textContent: s.name }), make('button', { type: 'button', className: 'link', textContent: 'Close', onclick: () => openSchool(-1) })),
    where,
    list,
    make('p', { className: 'soft', textContent: 'Estimated ratings. Drag any you disagree with.' }),
    ...rates.map((r) => r.el),
    make('div', { id: 'stress' }, make('p', { textContent: 'Its rank if a top college pays off:' }), ...STRESS_WORDS.map((textContent) => make('span', { textContent })), ...ranks),
    make('p', { className: 'actions' },
      make('label', {}, appliedBox, ' I applied here'),
      make('a', { href: `https://collegescorecard.ed.gov/school/?${s.id}`, target: '_blank', rel: 'noreferrer', textContent: 'Official US data' }),
      make('button', { type: 'button', className: 'link', textContent: 'Hide school', onclick: () => { openSchool(-1); act({ type: 'toggleHidden', id: s.id }, `${s.name} hidden.`); } })));
  return { update };
}

// --- controls ----------------------------------------------------------------------
const outputs = {} as Record<FactorKey | 'wildcard', HTMLOutputElement>;
const wildText = make('p', { id: 'wildText' });
let stops: HTMLButtonElement[] = [];
/** For the three sliders the wildcard scales: what each one counts as, and a veil that fades the part of its bar that doesn't count. */
const scaled = FACTOR_KEYS.filter((k) => FACTORS[k].wildcard).map((k) => ({ k, counts: make('small'), veil: make('i') }));

function slider(id: FactorKey | 'wildcard', label: string, help: string, change: (v: number) => void) {
  const range = make('input', { id, type: 'range', min: '0', max: '10', step: '0.5', oninput: () => change(Number(range.value)) });
  outputs[id] = make('output');
  return make('div', { className: 'slider', title: help }, make('label', { htmlFor: id, textContent: label }), outputs[id], range);
}

function buildControls() {
  const factor = (k: FactorKey) => {
    const e = slider(k, FACTORS[k].label, FACTORS[k].help, (value) => act({ type: 'weight', factor: k, value }));
    const part = scaled.find((x) => x.k === k);
    if (part) e.append(part.counts, part.veil);
    return e;
  };
  const wild = slider('wildcard', 'Will a top college still pay off?', '', (value) => act({ type: 'wildcard', value }));
  stops = STRESS_POINTS.map((v, n) => make('button', {
    type: 'button', textContent: STRESS_WORDS[n], onclick: () => { input('wildcard').value = String(v); act({ type: 'wildcard', value: v }); },
  }));
  stops.forEach((b, n) => { b.style.left = `calc(8px + (100% - 16px) * ${STRESS_POINTS[n] / 10})`; });
  outputs.wildcard.remove(); // the words under the slider say it better than a number
  wild.querySelector('label')!.after(make('p', { textContent: 'AI may take over many of the jobs a top degree leads to. Your guess?' }));
  wild.append(make('div', { id: 'stops' }, ...stops));
  const group = make('div', { id: 'payoff' }, wild, wildText, ...scaled.map(({ k }) => factor(k)));
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Will a top college still pay off?');
  $('sliders').append(...FACTOR_KEYS.filter((k) => !FACTORS[k].wildcard).map(factor), group);

  $('homeState').append(...STATES.map((s) => make('option', { textContent: s })));
  $('pickState').append(...[...$<HTMLSelectElement>('homeState').options].map((o) => o.cloneNode(true)));
  $('picks').append(...groups.flatMap((g) => [g.title, g.list]));
  const choice = <T extends string>(id: string, set: (v: T) => Action) => { $(id).onchange = () => { act(set($<HTMLSelectElement>(id).value as T)); showFields(); }; };
  for (const id of ['homeState', 'pickState']) choice(id, (v) => ({ type: 'cost', patch: { homeState: v || null } }));
  choice<PickerSettings['single']>('single', (single) => ({ type: 'picker', patch: { single } }));
  choice<CostMode>('mode', (mode) => ({ type: 'cost', patch: { mode } }));
  /** A number box. `set` gets null when it's emptied, and nothing while what's typed makes no sense. */
  const numeric = (id: string, set: (v: number | null) => void) => {
    const e = input(id), { validity: v } = e;
    e.oninput = () => { if (!v.rangeOverflow && !v.rangeUnderflow && !v.badInput) set(e.value === '' ? null : e.valueAsNumber); else showPicksSoon(); };
  };
  for (const id of ['income', 'sai', 'scholarships'] as const) numeric(id, (v) => { if (v !== null || id === 'scholarships') act({ type: 'cost', patch: { [id]: v ?? 0 } }); });
  numeric('budget', (budget) => act({ type: 'cost', patch: { budget } }));
  for (const id of ['score', 'pickScore']) numeric(id, (score) => act({ type: 'cost', patch: { score } }));
  numeric('gpa', (gpa) => act({ type: 'picker', patch: { gpa } }));
  numeric('many', (v) => { if (v !== null) act({ type: 'picker', patch: { count: Math.round(v) } }); });
  input('keep').onchange = () => act({ type: 'picker', patch: { keep: input('keep').checked } });
  for (const b of $('nav').querySelectorAll('button')) b.onclick = () => go(b.dataset.to as View);
  $('hintGo').onclick = () => go($('hintGo').dataset.to as View);
  $('reset').onclick = () => act({ type: 'reset' }, 'Reset.');
  input('search').oninput = () => { $('scroller').scrollTop = 0; showList(); };
  $('scroller').addEventListener('scroll', () => {
    if (Math.max(0, Math.floor($('scroller').scrollTop / rowHeight / STEP) * STEP - STEP) !== from) showRows();
  }, { passive: true });
  let resizing = 0;
  addEventListener('resize', () => {
    cancelAnimationFrame(resizing);
    resizing = requestAnimationFrame(() => { if (view === 'sliders' && innerWidth > 720) go('schools'); });
  });
  new ResizeObserver(measure).observe($('scroller'));

  $('save').onsubmit = (e) => {
    e.preventDefault();
    const name = input('profileName').value.trim();
    if (name) act({ type: 'saveProfile', name }, `Saved “${name}”.`);
    input('profileName').value = '';
  };
  $('export').onclick = () => {
    const href = URL.createObjectURL(new Blob([JSON.stringify(state)], { type: 'application/json' }));
    make('a', { href, download: 'college-preferences.json' }).click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };
  $('import').onclick = () => input('file').click();
  input('file').onchange = async () => {
    const f = input('file').files?.[0];
    if (!f) return;
    let data: unknown = null;
    try { data = JSON.parse(await f.text()); } catch { /* reported below */ }
    if (data && typeof data === 'object' && 'prefs' in data) act({ type: 'replace', state: readState(data) }, 'Backup loaded.');
    else put($('note'), 'That isn’t a backup from this page.');
    input('file').value = '';
  };
}

/** Set every control from state: at startup, and after a reset, undo or profile change. */
function showControls() {
  const { weights, wildcard, cost, picker } = state.prefs;
  for (const k of FACTOR_KEYS) input(k).value = String(weights[k]);
  input('wildcard').value = String(wildcard);
  $<HTMLSelectElement>('mode').value = cost.mode;
  $<HTMLSelectElement>('single').value = picker.single;
  input('many').value = String(picker.count);
  input('gpa').value = picker.gpa === null ? '' : String(picker.gpa);
  input('keep').checked = picker.keep;
  input('income').value = String(cost.income);
  input('sai').value = String(cost.sai);
  input('scholarships').value = String(cost.scholarships);
  input('budget').value = cost.budget === null ? '' : String(cost.budget);
  $('saved').replaceChildren(...state.profiles.map(({ name }) => make('li', {},
    make('span', { textContent: name === state.activeProfile ? `${name} (loaded)` : name }),
    make('button', { type: 'button', className: 'link', textContent: 'Load', onclick: () => act({ type: 'loadProfile', name }, `Loaded “${name}”.`) }),
    make('button', { type: 'button', className: 'link', textContent: 'Delete', onclick: () => act({ type: 'deleteProfile', name }, `Deleted “${name}”.`) }))));
  quiz.update();
  showFields();
}

/** Show only the aid question that applies. */
function showFields() {
  const mode = state.prefs.cost.mode;
  input('income').parentElement!.hidden = mode !== 'income';
  input('sai').parentElement!.hidden = mode !== 'sai';
}

/** Leads into the three sliders the answer scales. */
function wildMeaning(w: number): string {
  const p = Math.round(wildcardMultiplier(w) * 100);
  return `So these three ${w === 0 ? 'barely count' : w === 10 ? 'count in full' : p === 50 ? 'count half as much' : `count ${p}% as much`}:`;
}

/** Has any quiz question been answered? */
function quizTaken(): boolean {
  const { majors, social, location } = state.prefs;
  return majors[0] !== '' || social.size !== 'any' || location.setting !== 'any' || location.climate !== 'any' || location.distance !== 'any'
    || location.regions.length + Object.keys(social.wants).length + Object.keys(location.wants).length > 0;
}

function showLabels() {
  for (const k of FACTOR_KEYS) put(outputs[k], short(state.prefs.weights[k]));
  const { weights, wildcard } = state.prefs, by = wildcardMultiplier(wildcard);
  put(wildText, wildMeaning(wildcard));
  input('wildcard').setAttribute('aria-valuetext', wildMeaning(wildcard).slice(3, -1));
  stops.forEach((b, n) => b.setAttribute('aria-pressed', String(STRESS_POINTS[n] === wildcard)));
  for (const { k, counts, veil } of scaled) {
    put(counts, by < 1 && weights[k] > 0 ? `counts as ${short(Math.round(weights[k] * by * 10) / 10)}` : '');
    veil.style.setProperty('--from', String(weights[k] * by / 10));
    veil.style.setProperty('--to', String(weights[k] / 10));
  }
  // These two are asked in more than one place, and the quiz can set the home state from a ZIP code.
  const { homeState, score } = state.prefs.cost;
  for (const [id, now] of [['homeState', homeState], ['pickState', homeState], ['score', score], ['pickScore', score]] as const) {
    const e = input(id);
    if (e.value !== String(now ?? '') && e !== document.activeElement) e.value = String(now ?? '');
  }
  $('keepRow').hidden = !state.applied.length;
  put($('keepText'), `Include the ${state.applied.length} you applied to`);
}

const quiz = makeQuiz(() => state.prefs, act, () => go('schools'));
buildControls();
showControls();
recalculate();
showLabels();
showMine();
go('schools');
