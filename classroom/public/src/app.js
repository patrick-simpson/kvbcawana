// The downstairs classroom screen (CLAUDE.md "App: classroom/"). Rules in
// logic.js; this file is the clock, the page and the lobby frame.
//
// One live connection only: the embedded lobby's (../lobby/?club=sparks).
// It leaves tonight's per-club counts in localStorage (awanaClubCounts.v1,
// numbers only) and, because this page asked with ?club=, hands each
// sanitized check-in UP to this page (lobby/src/lib/embed.js hostCheckin:
// id, first name, club, oneOff; nothing else). Names live in memory only.

const own = new URL(import.meta.url);
const L = await import(new URL(`./logic.js${own.search}`, own).href);
// Backwards Night's text turner (backwards.js), with the page's own ?v=.
const BW = await import(new URL(`./backwards.js${own.search}`, own).href);
// The share banner's words and queue (shared/shareBanner.js, a byte copy beside this file).
const SB = await import(new URL(`./shared/shareBanner.js${own.search}`, own).href);
// The joyful moves (shared/joy.js, a byte copy beside this file, and moves.js, how this page
// draws them). Without them the screen works the same: a number and a name just change.
let J = null;
let MV = null;
try {
  [J, MV] = await Promise.all(['./shared/joy.js', './moves.js'].map((m) => import(new URL(`${m}${own.search}`, own).href)));
} catch { J = null; }

const params = new URLSearchParams(window.location.search);
const CONFIGURE = params.get('configure') === '1';
// ?preview=<state> draws one fixed moment (mock-ups, the layout test); ?now=<ISO> runs the clock from then.
const PREVIEW = params.get('preview') || '';
const NOW_FROM = Date.parse(params.get('now') || '');
// ?lowPower=1: no animation at all, for this address only (index.html hands it to the lobby frame).
const LOW_POWER = params.get('lowPower') === '1';
const CLOCK_OFFSET = Number.isFinite(NOW_FROM) ? NOW_FROM - Date.now() : 0;
const now = () => new Date(Date.now() + CLOCK_OFFSET);

const LOBBY = new URL('../lobby/', window.location.href);
const SCHEDULE_URL = new URL('shared/schedule.json', LOBBY).href;
const FEED_URL = new URL('calendar-feed.json', LOBBY).href;
// The rule sits beside this script (src/shared/clubNight.js, a generated copy
// of shared/clubNight.js) and is asked for with this script's own ?v=.
const RULE_URL = new URL(`./shared/clubNight.js${own.search}`, own).href;
const NIGHT_REFRESH_MS = 6 * 60 * 60 * 1000;
const BEAR_KEY = 'awanaClassroomBear.v1';
const CHALK_KEY = 'awanaClassroomChalk.v1';
// KVBC Awana's display (printer/electron-app/src/display/pen-watch.js) fires
// this on the page when SMART Ink's toolbar comes up: a pen left the tray.
export const PEN_LIFTED_EVENT = 'awana:pen-lifted';
export const CHECKIN_MESSAGE = 'awana-display:checkin';
// The embedded lobby says when it puts the game time projector up for the
// opening ceremony (lobby/src/lib/embed.js hostMirror: {type, up}).
export const MIRROR_MESSAGE = 'awana-display:ceremony-mirror';
/** Backwards Night, told by the embedded lobby (lobby src/lib/embed.js hostBackwards). */
export const BACKWARDS_MESSAGE = 'awana-display:backwards';
/** A share banner, handed up by the embedded lobby (lobby src/lib/embed.js hostShares). */
export const SHARES_MESSAGE = 'awana-display:shares';

const root = document.documentElement;
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
const frame = /** @type {HTMLIFrameElement | null} */ (document.getElementById('lobby'));
const cards = { cubbies: $('cubbies'), sparks: $('sparks') };
const welcomeEls = { cubbies: $('welcome-cubbies'), sparks: $('welcome-sparks') };
const boardEl = $('board');
const boardChip = /** @type {HTMLElement} */ (boardEl.querySelector('.cr-chip'));
const undoBtn = /** @type {HTMLButtonElement} */ (boardEl.querySelector('.cr-board-undo'));
const penBtn = /** @type {HTMLButtonElement} */ ($('pen-btn'));
const motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
const motionOk = () => !LOW_POWER && !(motionQuery && motionQuery.matches);
root.classList.toggle('cr-motion', motionOk());
motionQuery?.addEventListener?.('change', () => root.classList.toggle('cr-motion', motionOk()));

// Each doodle its own beat in the arrival and the ambient drift.
document.querySelectorAll('.cr-d').forEach((d, i) => /** @type {HTMLElement} */ (d).style.setProperty('--i', String(i % 9)));

/* ── Is tonight a club night? The lobby's own rule and files. ────── */
const night = { rule: null, schedule: null, feed: null, ready: false };
async function loadJson(url) {
  try {
    const r = await fetch(`${url}?b=${Date.now()}`, { cache: 'no-store' });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
async function loadNight() {
  try { night.rule = night.rule || await import(RULE_URL); } catch { /* not a club night until it loads */ }
  const [schedule, feed] = await Promise.all([loadJson(SCHEDULE_URL), loadJson(FEED_URL)]);
  if (schedule) night.schedule = schedule;
  if (feed) night.feed = feed;
  night.ready = Boolean(night.rule);
  tick();
}

function church(at) {
  const zone = night.schedule && typeof night.schedule.timezone === 'string' ? night.schedule.timezone : 'America/New_York';
  if (night.rule) {
    try {
      const p = night.rule.zonedParts(at, zone);
      return { ...p, seconds: p.minutes * 60 + at.getSeconds(), clubNight: night.rule.clubNightToday(at, { schedule: night.schedule, feed: night.feed }) === true };
    } catch { /* below */ }
  }
  return { dateKey: '', minutes: NaN, seconds: NaN, clubNight: false };
}

/* ── The count chips: the kit's stepped chip, built around its text ── */
const PLATE = { cubbies: '#2F4F8A', sparks: '#B82B32' };
const CHIP_LABEL = 'CHECKED IN';
let measure = null;
function em(text) {
  try {
    measure = measure || document.createElement('canvas').getContext('2d');
    measure.font = "100px 'Paytone One'";
    const w = measure.measureText(text).width / 100;
    if (w > 0) return w;
  } catch { /* the estimate below */ }
  return [...text].reduce((s, ch) => s + (ch === ' ' ? 0.3 : 0.64), 0);
}
function chipSvg(club, value) {
  const g = L.chipGeometry(em(CHIP_LABEL), em(value));
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `-0.04 -0.04 ${g.width.toFixed(3)} ${g.height.toFixed(3)}`);
  svg.setAttribute('aria-hidden', 'true');
  const path = (attrs) => { const p = document.createElementNS(ns, 'path'); for (const [k, v] of Object.entries(attrs)) p.setAttribute(k, v); svg.append(p); };
  path({ d: g.d, fill: PLATE[club], transform: 'translate(0.12 0.07)' });
  path({ d: g.d, fill: 'none', stroke: '#fff', 'stroke-width': '0.045' });
  for (const [t, at] of [[CHIP_LABEL, g.label], [value, g.value]]) {
    const text = document.createElementNS(ns, 'text');
    text.setAttribute('x', String(at.x));
    text.setAttribute('y', String(at.y));
    text.setAttribute('font-size', String(at.size));
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('dominant-baseline', 'central');
    text.setAttribute('lengthAdjust', 'spacingAndGlyphs');
    text.setAttribute('textLength', at.width.toFixed(3));
    text.textContent = t;
    svg.append(text);
  }
  return { svg, width: g.width, height: g.height };
}
/* ── One thing at a time (shared/joy.js createDirector) ──────────── */
// The joyful moves ask it first. It says no while something else plays, with no
// motion wanted, and in the calm moments: the opening ceremony, anything the
// Sparks remote put up, the share banner, and the black board (someone is teaching).
const calm = () => CONFIGURE || !MV.faceReady() || Boolean(board) || mirrorSaid || mirrorShown || shareUp || Boolean(stageApi && stageApi.showing());
/** A card's own chip can be seen, and its card is not still arriving. */
const chipInView = (club) => phase === club && !board && !cards[club].classList.contains('is-arriving');
const joy = J && J.createDirector({
  still: () => Boolean(PREVIEW) || !motionOk(),
  places: { 'chip-cubbies': () => chipInView('cubbies'), 'chip-sparks': () => chipInView('sparks'), welcome: () => true },
  // On Backwards Night a welcome comes in plainly: its words turn as a whole (backwards.js), letters would not.
  calm: ({ id }) => calm() || (id === 'welcome' && backwardsCards.on()),
  // The piece's own id, nothing else: never a name.
  failed: (id) => console.warn(`classroom: the move "${id}" stopped early`),
});

/** Counts a piece's time from its first frame on the screen: a slow computer can be a while getting there.
 *  @param {string} id @param {number} ms how long it takes @param {Element} el what moves @param {() => void} [then] */
function fromFirstFrame(id, ms, el, then) {
  // An animation taken away before its first frame says so by failing: nothing to do then.
  el.getAnimations({ subtree: true }).pop()?.ready.then(() => { joy.longer(id, ms); then?.(); }, () => {});
}

/* ── Tonight's number on each card, which turns over (joy.js createCount) ── */
/** Words as they are read on the screen: on Backwards Night, backwards. */
const asRead = (words) => (backwardsCards.on() ? BW.backwardsText(words) : words);
/** @param {'cubbies' | 'sparks'} club */
function cardCount(club) {
  const chip = /** @type {HTMLElement} */ (cards[club].querySelector('.cr-chip'));
  const show = (n) => drawChip(chip, club, n);
  if (!joy) {
    let shown = null;
    return { set: (n) => { if (n !== shown) show(shown = n); }, get shown() { return shown; } };
  }
  return J.createCount({
    joy, id: `count-${club}`, place: `chip-${club}`, show,
    turn: ({ from, to, extraTurn, piece }) => {
      MV.turnNumber(J, { chip, from: asRead(String(from)), to: asRead(String(to)), extraTurn, piece, em, value: L.chipGeometry(em(CHIP_LABEL), em(String(to))).value });
      fromFirstFrame(`count-${club}`, J.tipMs(to) + 50, chip);
    },
  });
}
const counts = { cubbies: cardCount('cubbies'), sparks: cardCount('sparks') };
// A child's count lands a moment before the name (the lobby has to unseal the
// name first). The number waits that moment, so the name goes up first and the
// number turns after it: joy.md, "A count can arrive a moment before the name".
const COUNT_WAIT_MS = 600;
const risen = {};
function setCount(club, n) {
  const c = counts[club];
  if (n != null && c.shown != null && n > c.shown && motionOk() && chipInView(club)) {
    risen[club] = risen[club] || Date.now();
    if (Date.now() - risen[club] < COUNT_WAIT_MS) return;
  } else risen[club] = 0;
  c.set(n);
}

function readCounts() { try { return localStorage.getItem(L.CLUB_COUNTS_KEY); } catch { return null; } }
/** Draws a chip with its number, plainly (null = no chip). */
function drawChip(chip, club, n) {
  chip.hidden = n == null;
  if (n == null || chip.dataset.value === `${club}:${n}`) return;
  chip.dataset.value = `${club}:${n}`;
  const { svg, width, height } = chipSvg(club, String(n));
  chip.replaceChildren(svg);
  chip.style.width = `${width.toFixed(3)}em`;
  chip.style.height = `${height.toFixed(3)}em`;
  chip.setAttribute('aria-label', `${club === 'cubbies' ? 'Cubbies' : 'Sparks'} checked in: ${n}`);
}
function drawChips(nowMs, forced) {
  const count = (club) => (forced != null ? forced : L.clubCountFrom(readCounts(), nowMs, club));
  for (const club of L.VIEWS.map((v) => v.view)) if (counts[club]) setCount(club, count(club));
  // The black board's chip is for one club at a time, and never turns: someone is teaching there.
  const club = boardChip.dataset.club;
  if (club === 'cubbies' || club === 'sparks') drawChip(boardChip, club, count(club));
  else boardChip.hidden = true;
}
// The letters are in: every chip is measured again in its own face. Asked for by
// name, because on the black nothing uses them yet, and a name is measured the moment it comes.
Promise.all(["1em 'Paytone One'", "1em 'Londrina Solid'"].map((f) => document.fonts?.load(f))).catch(() => {}).then(() => document.fonts?.ready).then(() => {
  for (const el of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('.cr-chip'))) delete el.dataset.value;
  joy?.done('welcome');
  for (const club of Object.keys(said)) if (said[club]) writePlate(club);
  for (const [club, c] of Object.entries(counts)) if (c.shown != null) drawChip(cards[club].querySelector('.cr-chip'), club, c.shown);
  drawChips(now().getTime(), PREVIEW ? previewCount() : null);
});
window.addEventListener('storage', (e) => { if (e.key === L.CLUB_COUNTS_KEY) drawChips(now().getTime()); });

/* ── The phase, and the hand-offs through black ────────────────── */
// Into a black gap the card animates OUT first; out of one, the next card (or
// the lobby) animates IN. Gaps come from shared/transitionGap.js via logic.js.
let phase = /** @type {string} */ ('');
let clubs = /** @type {string[]} */ ([]);
const SWAP_MS = 2400;
/** `still`: the swoop covers the screen, so the next screen is simply there, finished. */
function setPhase(next, first, still = false) {
  if (next === phase) return;
  const was = phase;
  phase = next;
  if (still) { show(next, 'none'); return; }
  if (L.cardClub(/** @type {any} */ (was)) && next === 'black' && motionOk() && !first) {
    const card = cards[/** @type {'cubbies' | 'sparks'} */ (was)];
    card.classList.remove('is-arriving', 'is-calm');
    card.classList.add('is-leaving');
    root.dataset.phase = was;
    setTimeout(() => { card.classList.remove('is-leaving'); if (phase === 'black') show('black'); }, SWAP_MS);
    return;
  }
  show(next, was === 'black' && !first ? 'is-entering' : 'is-arriving');
}
function show(next, how = 'is-arriving') {
  root.dataset.phase = next;
  for (const [club, el] of Object.entries(cards)) {
    const on = club === next;
    el.hidden = !on;
    el.classList.remove('is-arriving', 'is-calm', 'is-leaving', 'is-entering');
    if (on && motionOk()) {
      el.classList.add(how);
      if (how === 'is-entering') el.classList.add('is-arriving');
      setTimeout(() => { el.classList.remove('is-arriving', 'is-entering'); el.classList.add('is-calm'); }, 3200);
    }
  }
  if (frame) {
    frame.classList.remove('is-entering');
    if (next === 'lobby' && how === 'is-entering' && motionOk()) {
      frame.classList.add('is-entering');
      setTimeout(() => frame.classList.remove('is-entering'), SWAP_MS + 100);
    }
  }
  drawWelcomes();
}

/* ── Easter eggs ────────────────────────────────────────────────── */
function drawHoney(seconds, ms) {
  const honey = /** @type {HTMLElement} */ (cards.cubbies.querySelector('.cr-honey'));
  const p = L.honeyProgress(seconds + (ms % 1000) / 1000);
  if (p == null || !motionOk()) { honey.style.opacity = '0'; return; }
  // Runs slowly, a drop gathering at its tip; the last tenth it lets go.
  const run = Math.min(1, p / 0.9);
  honey.style.opacity = p > 0.97 ? String((1 - p) / 0.03) : '1';
  honey.style.setProperty('--drip', `calc(${(run * 15).toFixed(2)} * var(--u))`);
  honey.style.setProperty('--drop', (1.6 + run * 1.6).toFixed(2));
}
let bearDoneFor = '';
try { bearDoneFor = localStorage.getItem(BEAR_KEY) || ''; } catch { /* memory only */ }
// Off since 2026-10-22 (the Cubbies card is plain black, the count alone); kept for a later night.
const BEAR_ON = false;
function maybeBear(dateKey, minutes) {
  if (!BEAR_ON || !dateKey || bearDoneFor === dateKey || phase !== 'cubbies' || board || !motionOk()) return;
  if (minutes !== L.bearMinute(dateKey) || welcomingNow().length) return;
  bearDoneFor = dateKey;
  try { localStorage.setItem(BEAR_KEY, dateKey); } catch { /* memory only */ }
  const bear = /** @type {HTMLElement} */ (cards.cubbies.querySelector('.cr-bear'));
  bear.classList.remove('is-peeking');
  void bear.offsetWidth;
  bear.classList.add('is-peeking');
  setTimeout(() => bear.classList.remove('is-peeking'), L.BEAR_MS + 200);
}

/* ── The black board (a leader lifted a pen) ─────────────────────── */
// Memory only: { from, view, at }. It lasts for the period it started in
// (logic.js boardUp); the next scheduled screen takes over.
let board = /** @type {{ from: number, view: string, at: number } | null} */ (null);
let undoTimer = 0;
let spillTimer = 0;
/** @param {string} how  @param {{ x: number, y: number }} [from]  where the ink comes from (default: the pen tray, bottom centre) */
function startBoard(how, from) {
  if (board || CONFIGURE || PREVIEW) return;
  // Over something the Sparks remote put up, a lifted (or touching) pen just
  // draws on it with SMART Ink (owner 2026-10-19); only the pen button blacks it out.
  if (how !== 'pen button' && stageApi && stageApi.showing()) return;
  const c = church(now());
  const p = L.boardPeriod(c.minutes, night.ready && c.clubNight);
  if (!p) return;
  board = { from: p.from, view: p.view, at: Date.now() };
  stageApi?.pauseVideo();
  clubs = L.boardClubs(p.view);
  console.info(`classroom: black board (${how}) until ${Math.floor(p.until / 60)}:${String(p.until % 60).padStart(2, '0')}`);
  clearTimeout(undoTimer);
  undoTimer = window.setTimeout(drawBoard, L.BOARD_UNDO_MS + 50);
  drawBoard();
  spill(from || { x: window.innerWidth / 2, y: window.innerHeight });
  drawChips(now().getTime());
  drawWelcomes();
}
/** The ink spill (style.css cr-spill): black floods the screen from `from`. */
function spill(from) {
  clearTimeout(spillTimer);
  boardEl.classList.remove('is-spilling', 'is-spilled');
  if (!motionOk()) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const size = Math.min(w, h) * 0.4;
  boardEl.style.setProperty('--spill-x', `${from.x}px`);
  boardEl.style.setProperty('--spill-y', `${from.y}px`);
  boardEl.style.setProperty('--spill-size', `${size}px`);
  boardEl.style.setProperty('--spill-scale', L.spillScale(from.x, from.y, w, h, size).toFixed(3));
  void boardEl.offsetWidth;
  boardEl.classList.add('is-spilling');
  spillTimer = window.setTimeout(() => {
    boardEl.classList.remove('is-spilling');
    boardEl.classList.add('is-spilled');
  }, L.SPILL_MS);
}
/** "Show the card again": the ink runs back to where it came from, off the card already
    there (style.css is-draining). The black's own end on the clock has none of this. */
const DRAIN_MS = 600;
let drainTimer = 0;
function drain() {
  if (!motionOk()) return;
  boardEl.hidden = false;
  boardEl.classList.add('is-draining');
  drainTimer = window.setTimeout(endDrain, DRAIN_MS);
}
function endDrain() {
  clearTimeout(drainTimer);
  if (!boardEl.classList.contains('is-draining')) return;
  boardEl.classList.remove('is-draining');
  boardEl.hidden = !board;
}
function endBoard() {
  board = null;
  clearTimeout(undoTimer);
  clearTimeout(spillTimer);
  boardEl.classList.remove('is-spilling', 'is-spilled');
  clearInk();
  drawBoard();
}
function drawBoard() {
  const up = Boolean(board);
  if (up) endDrain();
  boardEl.hidden = !up && !boardEl.classList.contains('is-draining');
  root.classList.toggle('cr-board-up', up);
  boardChip.dataset.club = up ? L.boardClubs(board.view)[0] : '';
  undoBtn.hidden = !(up && (PREVIEW || Date.now() - board.at < L.BOARD_UNDO_MS));
  // Offered only when a board can start now (startBoard's own rule): a gap or
  // an off hour has no period to start, so the button would do nothing.
  const at = church(now());
  const canStart = Boolean(L.boardPeriod(at.minutes, night.ready && at.clubNight));
  penBtn.hidden = up || CONFIGURE || !canStart || !(['cubbies', 'sparks', 'lobby'].includes(phase) || Boolean(stageApi && stageApi.showing()));
  if (up) sizeInk();
}
window.addEventListener(PEN_LIFTED_EVENT, () => startBoard('pen lifted'));
penBtn.addEventListener('click', () => {
  const r = penBtn.getBoundingClientRect();
  startBoard('pen button', { x: r.left + r.width / 2, y: r.top + r.height / 2 });
});
// A pen touching a card is the backup for a computer that cannot see SMART
// Ink's toolbar (the lobby frame takes no pointer events: style.css).
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'pen' && !board && e.target !== penBtn && !penBtn.contains(/** @type {Node} */ (e.target))) startBoard('pen touch', { x: e.clientX, y: e.clientY });
});
undoBtn.addEventListener('click', () => {
  if (!board) return;
  const view = board.view;
  endBoard();
  drain();
  clubs = L.welcomeClubsAt(church(now()).minutes, night.ready && church(now()).clubNight);
  show(view, 'none');
  drawChips(now().getTime());
});

// Ink, only where SMART Ink is not running (it draws on a layer of its own,
// above this window, and keeps the pen from reaching the page): white lines.
const ink = /** @type {HTMLCanvasElement} */ (boardEl.querySelector('.cr-board-ink'));
const inkCtx = ink.getContext('2d');
let stroke = /** @type {{ id: number, x: number, y: number } | null} */ (null);
function sizeInk() {
  const ratio = window.devicePixelRatio || 1;
  const w = Math.round(window.innerWidth * ratio);
  const h = Math.round(window.innerHeight * ratio);
  if (ink.width === w && ink.height === h) return;
  ink.width = w;
  ink.height = h;
}
function clearInk() { inkCtx?.clearRect(0, 0, ink.width, ink.height); }
function inkAt(e) { const r = ink.getBoundingClientRect(); const k = ink.width / (r.width || 1); return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k }; }
ink.addEventListener('pointerdown', (e) => {
  if (!inkCtx) return;
  ink.setPointerCapture?.(e.pointerId);
  stroke = { id: e.pointerId, ...inkAt(e) };
});
ink.addEventListener('pointermove', (e) => {
  if (!inkCtx || !stroke || stroke.id !== e.pointerId) return;
  const p = inkAt(e);
  inkCtx.strokeStyle = '#ffffff';
  inkCtx.lineCap = 'round';
  inkCtx.lineJoin = 'round';
  inkCtx.lineWidth = Math.max(3, ink.width / 400);
  inkCtx.beginPath();
  inkCtx.moveTo(stroke.x, stroke.y);
  inkCtx.lineTo(p.x, p.y);
  inkCtx.stroke();
  stroke = { id: e.pointerId, ...p };
});
for (const ev of ['pointerup', 'pointercancel']) ink.addEventListener(ev, () => { stroke = null; });
window.addEventListener('resize', () => { if (board) sizeInk(); });

/* The chalk Cubbie (easter egg): once a night, CHALK_AFTER_MS into a board. */
let chalkDoneFor = '';
try { chalkDoneFor = localStorage.getItem(CHALK_KEY) || ''; } catch { /* memory only */ }
function maybeChalk(dateKey) {
  if (!board || !dateKey || chalkDoneFor === dateKey || !motionOk()) return;
  if (Date.now() - board.at < L.CHALK_AFTER_MS || welcomingNow().length) return;
  chalkDoneFor = dateKey;
  try { localStorage.setItem(CHALK_KEY, dateKey); } catch { /* memory only */ }
  const chalk = /** @type {HTMLElement} */ (boardEl.querySelector('.cr-chalk'));
  chalk.classList.remove('is-drawing');
  void chalk.offsetWidth;
  chalk.classList.add('is-drawing');
  setTimeout(() => chalk.classList.remove('is-drawing'), L.CHALK_MS + 200);
}

/* ── Welcomes: one card per club, for the clubs of the moment ──── */
let welcomes = L.emptyWelcomes();
// No welcome over a video the remote put up (owner 2026-10-18); over a picture or text, yes.
// A remote video or a shared screen: nobody is welcomed (no card, no ding) over it.
const isMediaShow = () => Boolean(stageApi && ['video', 'clip', 'screen'].includes(stageApi.showing()));
const welcomingNow = () => (stageApi && isMediaShow() ? [] : L.welcomesUp(welcomes, clubs, now().getTime()));
/** Where a club's plate goes: on its own card it sits in the card's place; on the black, centred, or
 *  side by side when both clubs have one. The Cubbies card is plain black since 2026-10-22: centred there too. */
const slotFor = (club, up) => (board ? 'center' : L.cardClub(/** @type {any} */ (phase)) && phase !== 'cubbies' ? 'card' : up.length > 1 ? (club === 'cubbies' ? 'left' : 'right') : 'center');
/** What each plate says: its words, how many children, its place; `wrote` is what it was last given. In memory
 *  only, never read back from the page: on Backwards Night the page says something else. */
const said = { cubbies: null, sparks: null };
const wrote = { cubbies: '', sparks: '' };
function writePlate(club) {
  const el = welcomeEls[club];
  const { words, slot } = said[club];
  el.dataset.slot = slot;
  const names = /** @type {HTMLElement} */ (el.querySelector('.cr-welcome-names'));
  names.style.setProperty('--names-size', String(L.welcomeSize(words, slot, club, em)));
  if (wrote[club] !== words) { wrote[club] = words; names.textContent = words; }
}
function drawWelcomes() {
  const up = welcomingNow();
  // A plate that goes or has to move while a name is being built on it: the name is there at once.
  if (spelling && (!up.includes(spelling.club) || slotFor(spelling.club, up) !== said[spelling.club].slot)) joy.done('welcome');
  for (const [club, el] of Object.entries(welcomeEls)) {
    if (!up.includes(club)) {
      if (!el.hidden && !el.classList.contains('is-out')) {
        if (!motionOk()) el.hidden = true;
        else {
          el.classList.remove('is-in');
          el.classList.add('is-out');
          setTimeout(() => { if (el.classList.contains('is-out')) { el.hidden = true; el.classList.remove('is-out'); } }, 600);
        }
      }
      continue;
    }
    const names = welcomes.cards[club].names;
    const next = { words: L.welcomeWords(names), count: names.length, slot: slotFor(club, up) };
    const was = !el.hidden && !el.classList.contains('is-out') ? said[club] : null;
    if (was && was.words === next.words && was.slot === next.slot) continue;
    said[club] = next;
    if (!was) {
      writePlate(club);
      el.classList.remove('is-in', 'is-out');
      el.hidden = false;
      spell(club);
      el.classList.add('is-in');
    } else if (was.words === next.words) writePlate(club); // it only makes room for the other club's
    else if (!(was.count === 1 && next.count === 2 && was.slot === next.slot && addName(club))) swapNames(club);
  }
  root.classList.toggle('cr-welcoming', up.length > 0);
}

/* ── A name built letter by letter (moves.js spellName, joinName; owner 2026-12-23) ── */
/** The name being built: whose plate, since when, how long it takes, and its piece. */
let spelling = /** @type {null | { club: string, asked: number, from: number, ms: number, first: boolean, piece: any, clear: () => void }} */ (null);
/** Two children this close together come up as one: the plate is not there yet. */
const TOGETHER_MS = 240;
const lettersIn = (club) => MV.lettersOf(said[club].words).length;
/** Asks to build names on a plate. False: nothing is built, and the plate shows them as it is.
 *  `from` is its first frame (0 = not there yet), `asked` when it was asked for. */
function build(club, ms, start) {
  return Boolean(joy) && joy.offer({
    id: 'welcome', place: 'welcome', ms,
    play: (piece) => {
      const s = spelling = { club, asked: performance.now(), from: 0, ms, first: false, piece, clear: () => {} };
      start(piece);
      fromFirstFrame('welcome', ms, welcomeEls[club], () => { s.from = performance.now(); });
    },
    // However it ended: the plate says what it should.
    end: () => { spelling = null; writePlate(club); },
  });
}
/** Whether the whole plate may give a little under the "!": only the Sparks one, on the black between clubs. */
const gives = (club) => club === 'sparks' && said[club].slot !== 'card';
/** A plate comes up with one name, or two at once. */
function spell(club, start = 480) {
  if (!joy) return;
  if (said[club].count > 2) { joy.offer({ id: 'welcome', place: 'welcome', ms: 700 }); return; } // plainly; the number waits for it
  build(club, MV.spellTimes(lettersIn(club) - 1, start).ms, (piece) => {
    spelling.first = true;
    spelling.clear = MV.spellName(J, { piece, plate: welcomeEls[club], start, gives: gives(club) });
  });
}
/** A second child while the plate is up. False: it is not built. */
function addName(club) {
  if (!joy) return false;
  const join = (piece) => MV.joinName(J, { piece, plate: welcomeEls[club], change: () => writePlate(club), gives: gives(club), opens: club === 'sparks' });
  const ms = MV.joinTimes(MV.lettersOf(`&${said[club].words.split(' & ').pop()}`).length - 1).ms;
  if (!spelling) return build(club, ms, join);
  if (spelling.club !== club || !spelling.first) return false;
  const gone = spelling.from ? performance.now() - spelling.from : 0;
  if (gone < TOGETHER_MS) { // both at the door at once
    joy.done('welcome');
    spell(club, 480 - gone);
    return true;
  }
  // The first name is finished first; the second child's follows it.
  const { piece, clear, asked, from } = spelling;
  spelling.first = false;
  joy.longer('welcome', spelling.ms - gone + ms);
  piece.at(from - asked + spelling.ms, () => { clear(); joy.longer('welcome', ms); join(piece); fromFirstFrame('welcome', ms, welcomeEls[club]); });
  return true;
}
/** Three or more, or nothing is to be built: the words change, with a small squish. */
function swapNames(club) {
  if (spelling && spelling.club === club) joy.done('welcome');
  writePlate(club);
  const names = /** @type {HTMLElement} */ (welcomeEls[club].querySelector('.cr-welcome-names'));
  if (!motionOk()) return;
  names.classList.remove('is-more');
  void names.offsetWidth;
  names.classList.add('is-more');
  joy?.offer({ id: 'welcome', place: 'welcome', ms: 520 }); // the number waits for it
}
// Another size of window: letters measured for the old one would lie wrong.
window.addEventListener('resize', () => joy?.done('welcome'));

let audio = null;
/** A soft two-note ding, made here (no sound file). */
function ding() {
  try {
    audio = audio || new AudioContext();
    if (audio.state === 'suspended') audio.resume();
    const t = audio.currentTime + 0.02;
    for (const [freq, at, gain] of [[1318.5, 0, 0.16], [1760, 0.12, 0.12]]) {
      const osc = audio.createOscillator();
      const g = audio.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0, t + at);
      g.gain.linearRampToValueAtTime(gain, t + at + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + at + 1.1);
      osc.connect(g).connect(audio.destination);
      osc.start(t + at);
      osc.stop(t + at + 1.2);
    }
  } catch { /* no sound here */ }
}

window.addEventListener('message', (event) => {
  if (!frame || event.source !== frame.contentWindow || event.origin !== window.location.origin) return;
  const d = event.data;
  if (!d || typeof d !== 'object' || d.type !== CHECKIN_MESSAGE) return;
  if (stageApi && isMediaShow()) return;
  const r = L.welcomeFor(welcomes, d, clubs, now().getTime());
  if (!r.ding) return;
  welcomes = r.state;
  drawWelcomes();
  ding();
});

/* ── The opening ceremony (owner 2026-10-19) ─────────────────────── */
// "When the opening is happening ALL screens should show the games projector
// display. Classroom and journey included." The embedded lobby runs the
// projector mirror itself (lobby/src/lib/ceremonyMirror.js: from 10 seconds
// before 6:00 until T&T game time) and says when it is up; this page raises
// the lobby frame over EVERYTHING for it (the black, a card, the black board
// with its drawing, a picture or text from the Sparks remote, a /settings
// preview). "Really the only thing that should stop the opening from playing
// properly is a video" (owner): a remote video PLAYING keeps it down (and
// one started during the opening takes the screen back). Nothing under it is
// changed; the board and its ink are there again when the opening ends. It
// waits MIRROR_REVEAL_MS after the word so the lobby's own mirror has
// finished arriving (never a glimpse of the lobby).
const MIRROR_REVEAL_MS = 800;
const MIRROR_LEAVE_MS = 600;
let mirrorSaid = false;
let mirrorSince = 0;
let mirrorShown = false;
let mirrorLeaveTimer = 0;
// The share banner (owner 2026-11-23; shared/shareBanner.js): shares the owner hands out,
// shown in the bottom third over whatever is up, never over a video the remote is playing.
// Names from the embedded lobby only (its own frame and origin), memory only.
const shareBox = document.createElement('div');
shareBox.className = 'cr-share';
shareBox.hidden = true;
shareBox.setAttribute('role', 'status');
document.body.append(shareBox);
const shareQueue = SB.createShareQueue();
let shareUp = false;
function showShare(gift) {
  const w = SB.shareWords(gift);
  const say = (t) => (backwardsCards.on() ? BW.backwardsText(t) : t);
  shareBox.textContent = '';
  const coins = document.createElement('div');
  coins.className = 'cr-share-coins';
  for (let i = 0; i < 3; i++) { const c = document.createElement('i'); c.style.setProperty('--i', String(i)); coins.append(c); }
  const names = document.createElement('div');
  names.className = 'cr-share-names';
  names.textContent = say(w.names);
  const line = document.createElement('div');
  line.className = 'cr-share-line';
  line.textContent = say(w.line);
  const copy = document.createElement('div');
  copy.append(names, line);
  shareBox.append(coins, copy);
  shareBox.hidden = false;
  shareUp = true;
  setTimeout(() => { shareBox.hidden = true; shareBox.textContent = ''; shareUp = false; }, SB.SHARE_BANNER_MS);
}
if (!CONFIGURE) {
  window.addEventListener('message', (event) => {
    if (!frame || event.source !== frame.contentWindow || event.origin !== window.location.origin) return;
    const d = event.data;
    if (!d || typeof d !== 'object' || d.type !== SHARES_MESSAGE || !Array.isArray(d.kids)) return;
    const kids = d.kids.slice(0, 20).map((k) => ({ firstName: String((k && k.firstName) || '').split(/\s+/)[0].slice(0, 40), club: String((k && k.club) || '').slice(0, 40) })).filter((k) => k.firstName);
    const shares = Number.isInteger(d.shares) && d.shares >= 1 && d.shares <= 20 ? d.shares : 0;
    if (kids.length && shares) shareQueue.add({ kids, shares }, Date.now());
  });
  setInterval(() => {
    if (shareUp) return;
    const gift = shareQueue.take(Date.now(), Boolean(stageApi && stageApi.videoPlaying()));
    if (gift) showShare(gift);
  }, 1000);
}
// Backwards Night (owner 2026-11-23): the lobby frame says when; the cards' own words turn (backwards.js).
const backwardsCards = BW.createBackwards(['cubbies', 'sparks', 'welcome-cubbies', 'welcome-sparks', 'board']
  .map((id) => document.getElementById(id)).filter((el) => el !== null));
window.addEventListener('message', (event) => {
  if (!frame || event.source !== frame.contentWindow || event.origin !== window.location.origin) return;
  const d = event.data;
  if (!d || typeof d !== 'object' || d.type !== BACKWARDS_MESSAGE || CONFIGURE) return;
  backwardsCards.set(d.on === true);
});
window.addEventListener('message', (event) => {
  if (!frame || event.source !== frame.contentWindow || event.origin !== window.location.origin) return;
  const d = event.data;
  if (!d || typeof d !== 'object' || d.type !== MIRROR_MESSAGE) return;
  const up = d.up === true;
  if (up && !mirrorSaid) mirrorSince = Date.now();
  mirrorSaid = up;
  drawMirror();
});
function drawMirror() {
  const video = Boolean(stageApi && stageApi.videoPlaying());
  const want = mirrorSaid && !video && !CONFIGURE && !PREVIEW && Date.now() - mirrorSince >= MIRROR_REVEAL_MS;
  if (want === mirrorShown) return;
  mirrorShown = want;
  clearTimeout(mirrorLeaveTimer);
  root.classList.toggle('cr-mirror', want);
  root.classList.remove('cr-mirror-leaving');
  // The opening ended: it fades back to whatever is under it. A video
  // starting: it simply goes (the video is under it, already playing).
  if (!want && !mirrorSaid && motionOk()) {
    root.classList.add('cr-mirror-leaving');
    mirrorLeaveTimer = window.setTimeout(() => root.classList.remove('cr-mirror-leaving'), MIRROR_LEAVE_MS);
  }
  console.info(`classroom: opening ceremony ${want ? 'on screen' : 'off screen'}`);
}

/* ── The clock ──────────────────────────────────────────────────── */
let first = true;
function tick(still = false) {
  if (PREVIEW) return;
  if (!still) stageApi?.syncLook();
  const at = now();
  const c = church(at);
  const clubNight = night.ready && c.clubNight;
  // A board goes when its period does: the next screen comes straight up
  // (no card fading out from under the black).
  const boardEnded = Boolean(board) && !L.boardUp(board, c.minutes, clubNight);
  if (boardEnded) endBoard();
  // A /settings preview shows one look for its minute, whatever the clock says.
  const look = stageApi ? stageApi.previewLook() : '';
  const lookClubs = look ? (L.VIEWS.find((v) => v.view === look)?.clubs || []) : null;
  clubs = board ? L.boardClubs(board.view) : lookClubs || L.welcomeClubsAt(c.minutes, clubNight);
  setPhase(look || L.phaseAt(c.minutes, clubNight), first || boardEnded, still);
  first = false;
  drawBoard();
  drawWelcomes();
  drawChips(at.getTime());
  if (phase === 'cubbies' && !board) { drawHoney(c.seconds, at.getMilliseconds()); maybeBear(c.dateKey, c.minutes); }
  maybeChalk(c.dateKey);
  drawMirror();
  stageApi?.report();
}

/* ── A new build: reload when nothing is on screen for someone ──── */
const BUILD = document.querySelector('meta[name="classroom-build"]')?.getAttribute('content') || 'dev';
async function checkBuild() {
  if (BUILD === 'dev' || PREVIEW) return;
  try {
    const r = await fetch(`version.json?b=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return;
    const v = await r.json();
    if (!v || typeof v.build !== 'string' || v.build === BUILD) return;
    const page = await fetch(`${window.location.pathname}?b=${Date.now()}`, { cache: 'no-store' });
    if (!page.ok || !(await page.text()).includes(v.build)) return;
    if (mirrorShown) return; // nor over the opening ceremony
    if (welcomingNow().length || phase === 'cubbies' || phase === 'sparks' || phase === 'lobby') return; // only while black, no welcome up
    if (stageApi && (stageApi.showing() || stageApi.previewLook())) return; // nor under something the remote put up
    window.location.reload();
  } catch { /* no news */ }
}

function previewCount() { return Number(params.get('count') || (PREVIEW.includes('sparks') ? 18 : 12)); }

/* ── Preview: one fixed moment, for the mock-ups and the layout test ── */
function preview(what) {
  root.classList.add('cr-preview');
  const NAMES = { cubbies: ['Ava', 'Ben', 'Cara'], sparks: ['Micah'] };
  const club = what === 'welcome-gap' ? 'black' : what.includes('sparks') ? 'sparks' : what.includes('lobby') || what === 'black' ? (what === 'black' ? 'black' : 'lobby') : 'cubbies';
  phase = club;
  show(club, 'none');
  // ?preview=board-cubbies|board-sparks|board-lobby|board-welcome: the black board.
  if (what.startsWith('board')) {
    board = { from: 0, view: club, at: Date.now() };
    clubs = L.boardClubs(club);
  }
  drawBoard();
  for (const el of Object.values(cards)) el.classList.remove('is-calm');
  drawChips(0, previewCount());
  if (what === 'honey') {
    const honey = /** @type {HTMLElement} */ (cards.cubbies.querySelector('.cr-honey'));
    honey.style.opacity = '1';
    honey.style.setProperty('--drip', 'calc(10 * var(--u))');
    honey.style.setProperty('--drop', '2.7');
  }
  if (what === 'bear') {
    const bear = /** @type {HTMLElement} */ (cards.cubbies.querySelector('.cr-bear'));
    bear.style.translate = '0 calc(-20 * var(--u))';
    bear.style.rotate = '-3deg';
  }
  const welcomed = { 'welcome-cubbies': ['cubbies'], 'welcome-sparks': ['sparks'], 'welcome-gap': ['cubbies', 'sparks'], 'board-welcome': ['cubbies'] }[what];
  if (welcomed) {
    clubs = welcomed;
    for (const c of welcomed) welcomes.cards[c] = { names: NAMES[c], until: Number.MAX_SAFE_INTEGER };
    drawWelcomes();
  }
}

/* ── The Sparks remote (src/stage.js; worker/src/routes.md 10.13) ── */
let stageApi = /** @type {null | { previewLook: () => string, syncLook: () => void, showing: () => string, videoPlaying: () => boolean, pauseVideo: () => void, report: () => void }} */ (null);
async function startStage() {
  try {
    const [rules, mod] = await Promise.all([
      import(new URL(`./shared/classroomRemote.js${own.search}`, own).href),
      import(new URL(`./stage.js${own.search}`, own).href),
    ]);
    stageApi = await mod.createStage({
      rules, root, frame, motionOk,
      screen: () => ({ phase, board: Boolean(board) }),
      // Backup reads on the club evening only (shared/clubNight.js); rule not loaded yet = read.
      backupNow: () => (night.rule && typeof night.rule.clubEveningNow === 'function' ? night.rule.clubEveningNow(now()) : true),
      onChange: () => tick(),
      // A look went up or came down, under the swoop.
      onLook: () => tick(true),
      // Something new went up: the black board steps aside for it.
      onShow: () => { if (board) endBoard(); drawWelcomes(); },
    });
  } catch { /* the remote's half only; the schedule runs without it */ }
}

if (CONFIGURE) {
  root.dataset.phase = 'configure';
} else if (PREVIEW) {
  preview(PREVIEW);
} else {
  tick();
  startStage();
  loadNight();
  setInterval(() => tick(), 250);
  setInterval(loadNight, NIGHT_REFRESH_MS);
  setInterval(checkBuild, 3 * 60 * 1000);
  window.addEventListener('online', () => { loadNight(); checkBuild(); });
  // Send to a TV (owner 2026-12-09; docs/SEND-TO-TV.md): a phone opening this page gets a
  // small button to the phone page (shared/sendToTvButton.js, a byte copy beside this file,
  // with this script's ?v=); it decides itself, never on the classroom PC or in the app.
  import(new URL(`./shared/sendToTvButton.js${own.search}`, own).href)
    .then((m) => m.mountSendToTvButton('classroom', window, { zIndex: 5 }))  // under the welcomes (7), the pen button (8) and the swoop (9)
    .catch(() => { /* no button */ });
}
