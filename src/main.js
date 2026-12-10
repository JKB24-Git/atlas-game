import './style.css';
import { createMap } from './map.js';
import { t, getLang, setLang, onLangChange, countryName } from './i18n.js';
import { WORLD_IDS } from './world.js';

const STORE_KEY = 'atlas.progress.v1';
const CONTINENTS = [
  { id: 'europe' },
  { id: 'asia' },
  { id: 'africa' },
  { id: 'north-america' },
  { id: 'south-america' },
  { id: 'oceania' },
];

const $ = (id) => document.getElementById(id);

const dom = {
  brand: $('brand'),
  langToggle: $('lang-toggle'),
  topbarCenter: $('topbar-center'),
  topbarRight: $('topbar-right'),
  screens: {
    home: $('screen-home'),
    game: $('screen-game'),
    results: $('screen-results'),
  },
  grid: $('continent-grid'),
  worldCard: $('world-card'),
  worldCount: $('world-count'),
  worldBar: $('world-bar'),
  worldPractice: $('world-practice'),
  homeProgress: $('home-progress'),
  reset: $('reset-progress'),
  map: $('map'),
  stage: $('stage'),
  prompt: $('prompt'),
  promptEyebrow: $('prompt-eyebrow'),
  promptName: $('prompt-name'),
  promptFeedback: $('prompt-feedback'),
  promptBar: $('prompt-bar'),
  promptCounter: $('prompt-counter'),
  zoomIn: $('zoom-in'),
  zoomOut: $('zoom-out'),
  zoomReset: $('zoom-reset'),
  mapTip: $('map-tip'),
  toast: $('toast'),
  flash: $('flash'),
  resultCard: $('result-card'),
  resEyebrow: $('res-eyebrow'),
  resTitle: $('res-title'),
  resSub: $('res-sub'),
  resStats: $('res-stats'),
  resChips: $('res-chips'),
  resActions: $('res-actions'),
  missedBlock: $('missed-block'),
};

const state = {
  screen: 'home',
  mode: 'idle',
  countries: [],
  byId: new Map(),
  map: null,
  continent: null,
  queue: [],
  target: null,
  solved: new Set(),
  missed: new Set(),
  lastMissed: [],
  poolSize: 0,
  placed: 0,
  wrongOnTarget: 0,
  hinted: false,
  streak: 0,
  bestStreak: 0,
  startedAt: 0,
  elapsed: 0,
  locked: false,
  practice: false,
  timers: [],
};

let progress = { missed: {} };

// ---------------------------------------------------------------- storage
function loadProgress() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.missed) {
      progress = { missed: parsed.missed };
    }
  } catch {
    progress = { missed: {} };
  }
}

function saveProgress() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(progress));
  } catch {
    /* storage may be blocked; the game still works for this session */
  }
}

function missedFor(continent) {
  const raw = progress.missed[continent];
  if (!Array.isArray(raw)) return [];
  return raw.filter((id) => state.byId.has(id));
}

// ---------------------------------------------------------------- helpers
function later(fn, ms) {
  const id = setTimeout(fn, ms);
  state.timers.push(id);
  return id;
}

function clearTimers() {
  for (const id of state.timers) clearTimeout(id);
  state.timers = [];
}

function shuffle(list) {
  const arr = list.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function formatTime(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function continentName(id) {
  return t(`continents.${id}`);
}

function countriesOf(continent) {
  return state.countries.filter((c) => c.continent === continent);
}

// The pool for a round: one continent, or the curated worldwide set.
function poolFor(continent) {
  if (continent === 'world') {
    return WORLD_IDS.map((id) => state.byId.get(id)).filter(Boolean);
  }
  return countriesOf(continent);
}

function masteredCount(continent) {
  if (!Array.isArray(progress.missed[continent])) return 0;
  return Math.max(0, poolFor(continent).length - missedFor(continent).length);
}

function setFeedback(text, tone = '') {
  dom.promptFeedback.textContent = text;
  dom.promptFeedback.className = 'prompt-feedback' + (tone ? ` is-${tone}` : '');
}

const FLASH_GOOD = [52, 211, 153];
const FLASH_WARN = [251, 191, 36];

// Green at a clean find, more yellow with each wrong click, fully yellow with a hint.
function goodFlashRgb() {
  const factor = state.hinted ? 1 : Math.min(1, state.wrongOnTarget / 3);
  const [r, g, b] = FLASH_GOOD.map((from, i) =>
    Math.round(from + (FLASH_WARN[i] - from) * factor)
  );
  return `${r}, ${g}, ${b}`;
}

function flashHue(kind) {
  dom.flash.classList.remove('is-on', 'is-good', 'is-bad');
  void dom.flash.offsetWidth;
  if (kind === 'good') dom.flash.style.setProperty('--flash-rgb', goodFlashRgb());
  dom.flash.classList.add(kind === 'good' ? 'is-good' : 'is-bad', 'is-on');
}

let toastTimer = null;
function showToast(text) {
  dom.toast.textContent = text;
  dom.toast.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => dom.toast.classList.remove('is-on'), 1500);
}

// ---------------------------------------------------------------- screens
function showScreen(name) {
  state.screen = name;
  for (const [key, node] of Object.entries(dom.screens)) {
    const active = key === name;
    node.classList.toggle('is-active', active);
    node.hidden = !active;
  }
  renderTopbar();
  if (name !== 'game') state.map.setInteractive(false);
}

function renderTopbar() {
  dom.topbarCenter.replaceChildren();
  dom.topbarRight.replaceChildren();

  if (state.screen === 'game') {
    const label = document.createElement('span');
    label.className = 'topbar-label';
    const dot = document.createElement('span');
    dot.className = 'dot';
    label.append(dot, document.createTextNode(continentName(state.continent)));
    dom.topbarCenter.appendChild(label);

    const hint = document.createElement('button');
    hint.type = 'button';
    hint.className = 'ghost-btn is-hint';
    hint.innerHTML =
      '<svg viewBox="0 0 16 16"><path d="M8 2.2a4 4 0 0 0-2.4 7.2c.5.4.7.9.7 1.4v.4h3.4v-.4c0-.5.2-1 .7-1.4A4 4 0 0 0 8 2.2ZM6.6 13.6h2.8"/></svg>';
    hint.appendChild(document.createTextNode(t('hint')));
    hint.addEventListener('click', useHint);
    hint.disabled = state.mode !== 'playing';

    const exit = document.createElement('button');
    exit.type = 'button';
    exit.className = 'ghost-btn';
    exit.textContent = t('exit');
    exit.addEventListener('click', goHome);

    dom.topbarRight.append(hint, exit);
  }

  if (state.screen === 'results') {
    const home = document.createElement('button');
    home.type = 'button';
    home.className = 'ghost-btn';
    home.textContent = t('allContinents');
    home.addEventListener('click', goHome);
    dom.topbarRight.appendChild(home);
  }
}

// ---------------------------------------------------------------- home
function renderHome() {
  state.continent = null;
  dom.grid.replaceChildren();

  for (const continent of CONTINENTS) {
    const list = countriesOf(continent.id);
    const missed = missedFor(continent.id);
    const mastered = masteredCount(continent.id);
    const pct = list.length ? (mastered / list.length) * 100 : 0;
    const name = continentName(continent.id);

    const card = document.createElement('div');
    card.className = 'continent-card';
    card.setAttribute('role', 'button');
    card.tabIndex = 0;
    card.dataset.continent = continent.id;
    card.setAttribute('aria-label', t('playContinent', name, list.length));

    const thumb = document.createElement('div');
    thumb.className = 'thumb';
    const thumbSvg = state.map.thumb(continent.id);
    if (thumbSvg) thumb.appendChild(thumbSvg);
    card.appendChild(thumb);

    const body = document.createElement('div');
    body.className = 'card-body';
    const heading = document.createElement('h2');
    heading.className = 'card-name';
    heading.textContent = name;
    const count = document.createElement('span');
    count.className = 'card-count';
    count.textContent = t('countriesCount', list.length);
    body.append(heading, count);
    card.appendChild(body);

    const foot = document.createElement('div');
    foot.className = 'card-foot';
    const bar = document.createElement('div');
    bar.className = 'card-bar';
    const fill = document.createElement('i');
    fill.style.width = `${pct}%`;
    bar.appendChild(fill);
    const masteredLabel = document.createElement('span');
    masteredLabel.className = 'card-mastered';
    masteredLabel.textContent = `${mastered}/${list.length}`;
    foot.append(bar, masteredLabel);

    if (missed.length) {
      const practice = document.createElement('button');
      practice.type = 'button';
      practice.className = 'card-practice';
      practice.textContent = t('practiseN', missed.length);
      practice.addEventListener('click', (event) => {
        event.stopPropagation();
        startRound(continent.id, missed, true);
      });
      foot.appendChild(practice);
    }
    card.appendChild(foot);

    const start = () => startRound(continent.id);
    card.addEventListener('click', start);
    card.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        start();
      }
    });

    dom.grid.appendChild(card);
  }

  const worldPool = poolFor('world');
  const worldMissed = missedFor('world');
  const worldMastered = masteredCount('world');
  dom.worldCount.textContent = t('countriesCount', worldPool.length);
  dom.worldBar.style.width = `${worldPool.length ? (worldMastered / worldPool.length) * 100 : 0}%`;
  dom.worldPractice.hidden = worldMissed.length === 0;
  dom.worldPractice.textContent = t('practiseN', worldMissed.length);
  dom.worldCard.setAttribute('aria-label', t('playWorld', worldPool.length));

  let masteredTotal = 0;
  for (const continent of CONTINENTS) {
    masteredTotal += masteredCount(continent.id);
  }
  dom.homeProgress.textContent =
    masteredTotal > 0
      ? t('mastered', masteredTotal, state.countries.length)
      : t('allCountries', state.countries.length);
}

dom.worldCard.addEventListener('click', () => startRound('world'));
dom.worldCard.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    startRound('world');
  }
});
dom.worldPractice.addEventListener('click', (event) => {
  event.stopPropagation();
  startRound('world', missedFor('world'), true);
});

let resetArmed = false;
let resetTimer = null;

function disarmReset() {
  if (!resetArmed) return;
  resetArmed = false;
  clearTimeout(resetTimer);
  dom.reset.classList.remove('is-arming');
  dom.reset.textContent = t('reset');
}

dom.reset.addEventListener('click', () => {
  if (!resetArmed) {
    resetArmed = true;
    dom.reset.classList.add('is-arming');
    dom.reset.textContent = t('resetArmed');
    clearTimeout(resetTimer);
    resetTimer = setTimeout(disarmReset, 3200);
    return;
  }
  disarmReset();
  progress = { missed: {} };
  saveProgress();
  renderHome();
});

function goHome() {
  clearTimers();
  state.mode = 'idle';
  state.locked = false;
  state.map.clearMarks();
  dom.toast.classList.remove('is-on');
  renderHome();
  showScreen('home');
}

// ---------------------------------------------------------------- round
function startRound(continent, ids = null, practice = false) {
  clearTimers();
  dom.toast.classList.remove('is-on');
  state.continent = continent;
  state.practice = practice;
  state.mode = 'playing';
  state.locked = false;
  state.solved = new Set();
  state.missed = new Set();
  state.placed = 0;
  state.wrongOnTarget = 0;
  state.hinted = false;
  state.streak = 0;
  state.bestStreak = 0;
  state.startedAt = Date.now();
  state.elapsed = 0;

  const pool = ids ? ids.map((id) => state.byId.get(id)).filter(Boolean) : poolFor(continent);
  state.queue = shuffle(pool);
  state.poolSize = state.queue.length;
  state.target = null;

  state.map.clearMarks();
  showScreen('game');
  state.map.setInteractive(true);
  state.map.showContinent(continent, true);
  dom.prompt.classList.remove('is-wrong', 'is-right');

  dom.promptEyebrow.textContent = practice ? t('practiceEyebrow') : t('findOnMap');
  dom.promptCounter.textContent = `0 / ${state.poolSize}`;
  dom.promptBar.style.width = '0%';
  setFeedback(practice ? t('feedbackPractice') : t('feedbackDefault'));

  later(nextTarget, 120);
}

function nextTarget() {
  if (state.mode !== 'playing') return;
  if (!state.queue.length) {
    finishRound();
    return;
  }
  state.target = state.queue.shift();
  state.wrongOnTarget = 0;
  state.hinted = false;
  state.locked = false;

  dom.prompt.classList.remove('is-wrong', 'is-right');
  dom.promptName.textContent = countryName(state.target);
  dom.promptName.classList.remove('is-swap');
  void dom.promptName.offsetWidth;
  dom.promptName.classList.add('is-swap');
  setFeedback(t('feedbackDefault'));
  dom.promptCounter.textContent = `${state.placed} / ${state.poolSize}`;
  dom.promptBar.style.width = `${(state.placed / state.poolSize) * 100}%`;
}

function refreshPromptText() {
  if (!state.target) return;
  dom.promptEyebrow.textContent = state.practice ? t('practiceEyebrow') : t('findOnMap');
  dom.promptName.textContent = countryName(state.target);
  setFeedback(state.practice ? t('feedbackPractice') : t('feedbackDefault'));
}

function animatePromptState(kind) {
  dom.prompt.classList.remove('is-wrong', 'is-right');
  void dom.prompt.offsetWidth;
  dom.prompt.classList.add(kind === 'right' ? 'is-right' : 'is-wrong');
}

function useHint() {
  if (state.mode !== 'playing' || !state.target || state.locked || state.hinted) return;
  state.hinted = true;
  state.missed.add(state.target.id);
  state.map.hint(state.target.id);
  setFeedback(t('hintShown'), 'warn');
}

function onPick(id) {
  if (state.screen !== 'game' || state.mode !== 'playing' || state.locked) return;
  const country = state.byId.get(id);
  if (!country) return;
  if (state.solved.has(id)) return;

  if (id === state.target.id) {
    handleCorrect(country);
  } else {
    handleWrong(country);
  }
}

function handleCorrect(country) {
  state.locked = true;
  state.solved.add(country.id);
  state.placed += 1;
  state.streak += 1;
  state.bestStreak = Math.max(state.bestStreak, state.streak);

  const clean = state.wrongOnTarget === 0 && !state.hinted;
  if (!clean) state.missed.add(country.id);

  // The found country keeps a colour for the number of tries it needed.
  state.map.markCorrect(country.id, state.hinted ? 0.5 : Math.min(1, state.wrongOnTarget / 4));
  flashHue('good');
  animatePromptState('right');
  if (clean) {
    const praise = t('praise');
    setFeedback(praise[Math.floor(Math.random() * praise.length)], 'good');
  } else {
    setFeedback(t('feedbackFound'), 'good');
  }
  dom.promptCounter.textContent = `${state.placed} / ${state.poolSize}`;
  dom.promptBar.style.width = `${(state.placed / state.poolSize) * 100}%`;

  later(() => {
    state.locked = false;
    nextTarget();
  }, clean ? 520 : 680);
}

function handleWrong(country) {
  state.wrongOnTarget += 1;
  state.streak = 0;
  // A wrong pick glows red and then goes away again.
  state.map.markWrong(country.id);
  flashHue('bad');
  animatePromptState('wrong');
  showToast(t('toastWrong', countryName(country)));
  setFeedback(t('feedbackWrong'), 'bad');

  if (state.wrongOnTarget === 3 && !state.hinted) {
    state.hinted = true;
    state.missed.add(state.target.id);
    state.map.hint(state.target.id);
    setFeedback(t('hintFound'), 'warn');
  }
}

// ---------------------------------------------------------------- results
function finishRound() {
  state.mode = 'results';
  state.locked = true;
  state.elapsed = Date.now() - state.startedAt;
  state.map.setInteractive(false);

  const missed = [...state.missed];
  state.lastMissed = missed;
  progress.missed[state.continent] = missed;
  saveProgress();

  renderResults({ missed });
}

function renderResults({ missed }) {
  const total = state.poolSize;
  const clean = total - missed.length;
  const perfect = missed.length === 0;
  const name = continentName(state.continent);

  dom.resultCard.classList.toggle('is-perfect', perfect);
  dom.resEyebrow.textContent = state.practice
    ? t('practiceComplete', name)
    : t('roundComplete', name);

  let titleText;
  let subText;

  if (perfect) {
    titleText = state.practice ? t('perfectPractice') : t('perfectRound');
    subText = state.practice ? t('subPerfectPractice', name) : t('subPerfectRound', name);
  } else {
    titleText = state.practice
      ? t('titlePracticeMissed', missed.length)
      : t('titleRoundClean', clean, total);
    subText = state.practice ? t('subPractice') : t('subRound', missed.length);
  }

  dom.resTitle.textContent = titleText;
  dom.resSub.textContent = subText;

  dom.resStats.replaceChildren();
  const stats = [
    { value: `${clean}/${total}`, label: t('cleanFinds') },
    { value: String(state.bestStreak), label: t('bestStreak') },
    { value: formatTime(state.elapsed), label: t('time') },
  ];
  for (const stat of stats) {
    const cell = document.createElement('div');
    cell.className = 'stat';
    const value = document.createElement('span');
    value.className = 'stat-value';
    value.textContent = stat.value;
    const label = document.createElement('span');
    label.className = 'stat-label';
    label.textContent = stat.label;
    cell.append(value, label);
    dom.resStats.appendChild(cell);
  }

  dom.resChips.replaceChildren();
  dom.missedBlock.hidden = perfect;
  if (!perfect) {
    const sorted = missed
      .map((id) => countryName(state.byId.get(id)))
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, getLang()));
    for (const label of sorted) {
      const item = document.createElement('li');
      item.textContent = label;
      dom.resChips.appendChild(item);
    }
  }

  dom.resActions.replaceChildren();
  const addButton = (label, kind, onClick) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className =
      kind === 'primary' ? 'primary-btn' : kind === 'secondary' ? 'secondary-btn' : 'text-btn';
    button.textContent = label;
    button.addEventListener('click', onClick);
    dom.resActions.appendChild(button);
  };

  if (!perfect) {
    addButton(t('practiseMissed', missed.length), 'primary', () =>
      startRound(state.continent, missed, true)
    );
    addButton(t('fullRound', name), 'secondary', () => startRound(state.continent));
  } else {
    addButton(t('chooseContinent'), 'primary', goHome);
    addButton(t('playAgain', name), 'secondary', () => startRound(state.continent));
  }

  showScreen('results');
}

// ---------------------------------------------------------------- language
function applyLanguage() {
  document.documentElement.lang = getLang();
  document.title = t('pageTitle');

  for (const node of document.querySelectorAll('[data-i18n]')) {
    node.textContent = t(node.dataset.i18n);
  }
  for (const node of document.querySelectorAll('[data-i18n-aria]')) {
    node.setAttribute('aria-label', t(node.dataset.i18nAria));
  }

  const next = getLang() === 'de' ? 'en' : 'de';
  dom.langToggle.textContent = next.toUpperCase();
  dom.langToggle.setAttribute('aria-label', t(next === 'de' ? 'switchToGerman' : 'switchToEnglish'));
  dom.langToggle.title = dom.langToggle.getAttribute('aria-label');

  disarmReset();

  if (!state.map) return;
  if (state.screen === 'home') {
    renderHome();
    return;
  }
  renderTopbar();
  if (state.screen === 'game') refreshPromptText();
  if (state.screen === 'results') renderResults({ missed: state.lastMissed });
}

dom.langToggle.addEventListener('click', () => {
  setLang(getLang() === 'de' ? 'en' : 'de');
});

onLangChange(applyLanguage);

// ---------------------------------------------------------------- wiring
dom.brand.addEventListener('click', () => {
  if (state.screen === 'home') return;
  goHome();
});

dom.zoomIn.addEventListener('click', () => state.map.zoomBy(0.6));
dom.zoomOut.addEventListener('click', () => state.map.zoomBy(1.6));
dom.zoomReset.addEventListener('click', () => state.map.fitContinent(true));

window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && state.screen === 'game') {
    goHome();
  }
  if (event.key === 'h' && state.screen === 'game') {
    useHint();
  }
});

dom.map.addEventListener('pointerdown', () => {
  dom.mapTip.style.opacity = '0';
});
dom.map.addEventListener('wheel', () => {
  dom.mapTip.style.opacity = '0';
}, { passive: true });

async function boot() {
  applyLanguage();
  loadProgress();
  let data;
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}data/countries.json`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    data = await response.json();
  } catch (error) {
    dom.homeProgress.textContent = t('loadError', error.message);
    return;
  }

  state.countries = data;
  state.byId = new Map(data.map((c) => [c.id, c]));
  state.map = createMap(dom.map, data, { onPick, getName: countryName });
  renderHome();
  showScreen('home');
}

boot();
