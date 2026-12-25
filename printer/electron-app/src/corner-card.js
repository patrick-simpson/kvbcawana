// The small card (docs/rules/printer-app.md, "the small card"): ONE card in the bottom corner of the
// main monitor for the few things that need a person while the check-in page fills the screen. Where
// the one window is not open, and a notice would go unseen.
//
//   The printer is not connected        [Fix it]         answer ids off, missing, stilloff (and fixing, as it goes)
//   Name tags are not printing          [Start printing] stopped, blocked, blockedforgood, broken (and starting, as it goes)
//   This computer is signed out         [Sign in]        signedout
//   Check the printer                   [I looked at it] check, checkmany
//   The app was updated                 [Show me]        an event, not a trouble
//
// Every word on it is src/answer.js's own (its sentence, its small line, its button's label), or what a
// button of the card answered (src/window-do.js SAY), in place of the small line. The few exceptions are
// CARD_WORDS below ("Not now", "Close", "Show me", and what the update says); they are the only words
// of this file, test/corner-card.test.cjs holds them to the same rules as answer.js's WORDS, and the lead
// may move them into answer.js's WORDS (it is the wire lane's file).
//
// Two halves:
//   decide(memory, input)  pure (test/corner-card.test.cjs): whether a card shows, and which. No clock,
//                          no Electron, no timer. `memory` comes back changed, never mutated.
//   create({ ... })        the window: a frameless card that sits above a full-screen page and NEVER takes
//                          the keyboard (focusable: false, shown with showInactive), so a name being typed
//                          on the check-in page is never lost. It exists only while a card shows.
//
// What a press answers (create, press()): the big window takes the keyboard, so it opens only for an answer
// with a page that is there within 2 seconds of the press, while the person still looks at the card ("Sign in").
// "Fix it" can take a minute, and by then somebody types a child's name on the check-in page: an answer that
// comes later opens nothing. The card keeps it: its sentence stands in place of the small line, and with a
// page the button is "Show me", which opens that page when it is pressed. So "It did not start. Restart this
// computer." is read on the card. It goes when the trouble changes, a button is pressed or "Not now".
//
// The rules (decide):
//   - Only on a computer that prints.
//   - Never while the one window is in front (it says the same, bigger). Open behind the check-in page does
//     not count: "Open check-in" leaves it there.
//   - Never on a TV's monitor (with two monitors: the TV's is the main one, its screen up or not), nor on
//     a computer with one monitor that is showing a screen.
//   - Outside the club evening (another day, or after pickup) the printer, signed out and check cards show
//     only when a tag is really waiting: the label printer runs on a battery and is off between clubs.
//   - Never while the shutdown card sits in the same corner.
//   - Only when the trouble has lasted 30 seconds (a printer that blinks, a lost ask, a restart).
//   - One card at a time: the worst thing, the one sentence of the answer.
//   - It goes away by itself when the trouble is over.
//   - "Not now" keeps it away for that trouble for 15 minutes. It is forgotten early only when the answer
//     says all is well (ready or printing). Fixing, starting, checking, a worse trouble or a lost ask do
//     not end it: the app repairs the printer by itself every few minutes during club.
//   - When nobody can tell whether there is club (a computer that only prints has no calendar, `night` is
//     'not known'), "Not now" about the printer holds until a tag is really waiting for it. With no club
//     nobody turns it on; with club the first child's tag brings the card back.
'use strict';

const HOLD_MS = 30 * 1000;
const HUSH_MS = 15 * 60 * 1000;
const UPDATED_MS = 2 * 60 * 1000;       // "was updated" is news for two minutes, not a trouble
const POLL_MS = 5 * 1000;
const PRESS_GAP_MS = 2000;              // a second press of the same button inside this is ignored
const OPEN_WITHIN_MS = 2000;            // an answer to a press that comes later than this never opens the window
const MAX_WIDTH = 380;
const MAX_HEIGHT = 190;                 // about 140 as a rule; two lines of title and three of the longest answer are never cut
const MARGIN = 16;
// A taskbar that hides, or the taller one a touch screen brings up, comes over the work area Windows named,
// and over the card: its foot stays 80 px above the bottom of the monitor, and 2 more for what Windows rounds
// at 125 and 150 percent (the window comes out a pixel taller than it was asked to be).
const TASKBAR_ROOM = 82;
const PRESS_GUARD_MS = 600;             // a finger already on its way to a tile when the card pops up
const FLAT_BELOW = 1500;                // a work area narrower than this gets the flat card: no picture

// Which trouble each answer id of src/answer.js is. `fixing` (the printer) and `starting` (the part that
// prints) say that somebody's press is at work: a card only for a trouble that is already known, to say so in
// a calm color, with its button gone.
const KIND_OF = Object.freeze({
  off: 'printer', missing: 'printer', stilloff: 'printer',
  stopped: 'tags', blocked: 'tags', blockedforgood: 'tags', broken: 'tags',
  signedout: 'signin',
  check: 'check', checkmany: 'check',
});

const GOING_ON = Object.freeze(['fixing', 'starting']);

// What the card draws beside the words, and how loud it is. The look has its own pictures; this says
// which. Every trouble has its own sign too (static/card-art.js), never color alone. While it is being put
// right the tone is 'work': the window's own calm color, and no sign that says "cannot".
const LOOK = Object.freeze({
  printer: { picture: 'printer', tone: 'bad' },
  tags: { picture: 'printer', tone: 'bad' },
  signin: { picture: 'lock', tone: 'look' },
  check: { picture: 'printer', tone: 'look' },
  updated: { picture: 'star', tone: 'look' },
});

// The update's news says only what is true on every computer, so it has no small line.
const CARD_WORDS = Object.freeze({
  later: 'Not now',
  close: 'Close',
  show: 'Show me',
  updated: { sentence: 'KVBC Awana was updated.', small: '' },
});

// The answers that say all is well: only these end a "Not now" early.
const ALL_WELL = Object.freeze(['ready', 'printing', 'printingcount']);
// The parts of the evening when a church computer may be asked about its printer; elsewhere only a tag
// that is really waiting makes it worth a card.
const QUIET_NIGHTS = Object.freeze(['another day', 'after']);
// The kinds that are about the label printer and the sign-in, which are quiet between clubs.
const QUIET_KINDS = Object.freeze(['printer', 'signin', 'check']);

/** The card is as wide as it can be up to 380, and none is cut off on a 1280 px work area (a 1080p laptop at
 *  150 percent). */
const widthFor = (wa) => Math.min(MAX_WIDTH, Math.max(200, wa.width - 2 * MARGIN));
/** Where the card's foot stands on this monitor (Electron's Display). */
const footFor = ({ workArea: wa, bounds }) => Math.min(wa.y + wa.height - MARGIN, bounds ? bounds.y + bounds.height - TASKBAR_ROOM : Infinity);

// said: what the last press answered, { kind, say, page, card, id }, or null. `id` is the answer it first stood under.
const emptyMemory = () => ({ since: {}, hushed: {}, shown: null, updatedHushed: 0, said: null });

/** The trouble an answer is about, or null. `memory` says whether the printer's trouble is already known
 *  (its card is up, its 30 seconds are running or it was sent away with "Not now"): then fixing is it. A
 *  start is the tags' trouble only while its card is up: every start of the app is one too. */
function kindOf(answer, memory = {}, now = 0) {
  if (!answer || typeof answer.id !== 'string') return null;
  if (Object.hasOwn(KIND_OF, answer.id)) return KIND_OF[answer.id];
  if (answer.id === 'fixing') {
    const held = memory.shown === 'printer'
      || Number.isFinite(memory.since && memory.since.printer)
      || (Number.isFinite(memory.hushed && memory.hushed.printer) && memory.hushed.printer > now);
    if (held) return 'printer';
  }
  if (answer.id === 'starting' && memory.shown === 'tags') return 'tags';
  return null;
}

/** Is this computer's main monitor the one a screen (a TV) is on? */
function mainMonitorIsTv({ monitorCount, primaryId, screenUp, screenMonitorId }) {
  if (!(monitorCount > 1)) return Boolean(screenUp);              // one monitor: only while it shows a screen
  // Two or more: the TV's monitor is the main one whether or not its screen is up at this moment.
  if (screenMonitorId === undefined || screenMonitorId === null) return false;
  return screenMonitorId === primaryId;
}

/** Is what a press answered still about this answer? Not once it is being put right, or something else is wrong. */
const stillSo = (said, trouble, answer) => Boolean(said && said.kind === trouble && !GOING_ON.includes(answer.id) && (!said.id || said.id === answer.id));

/** What a press answered, under the card's sentence: "Still not connected." is not said twice. */
const under = (say, title) => (say !== title && say.startsWith(title) ? say.slice(title.length).trim() : say);

/**
 * @param {{since: Object, hushed: Object, shown: string|null, updatedHushed: number, said?: any}} memory
 * @param {{
 *   now: number, prints: boolean, answer: any, windowSeen: boolean,
 *   monitorCount: number, primaryId: any, screenUp: boolean, screenMonitorId: any,
 *   shutdownCardUp: boolean, updatedAt: number|null,
 *   night?: string, tagsWaiting?: number,
 * }} input   night: facts.night.phase; tagsWaiting: facts.labels.waiting (both from the facts; left out = not known)
 * @returns {{ memory: any, card: null | { kind: string, id: string, picture: string, tone: string, title: string, body: string,
 *   main: null | {action: string, value: string|null, label: string, page?: string, card?: string}, later: string }, wakeAt: number|null }}
 *   main.page: the button opens the window there and does nothing else
 */
function decide(memory, input) {
  const { now } = input;
  const next = { since: { ...memory.since }, hushed: { ...memory.hushed }, shown: memory.shown, updatedHushed: memory.updatedHushed || 0, said: null };
  const answer = input.answer;
  const trouble = input.prints ? kindOf(answer, memory, now) : null;

  // A trouble that is over is forgotten: the next one is a new trouble with its 30 seconds. Its "Not now"
  // is kept for its 15 minutes, unless the answer says all is well (a look that is not known, a printer
  // being fixed, a worse trouble, the internet gone for a while: none of those is the printer fixed).
  for (const kind of Object.keys(next.since)) if (kind !== trouble) delete next.since[kind];
  const untilATag = input.night === 'not known' && input.tagsWaiting === 0;
  const hushed = (kind) => Number.isFinite(next.hushed[kind]) && (next.hushed[kind] > now || (kind === 'printer' && untilATag));
  for (const kind of Object.keys(next.hushed)) {
    if ((kind === trouble && !hushed(kind)) || !input.prints || (answer && ALL_WELL.includes(answer.id))) delete next.hushed[kind];
  }
  if (trouble && !Number.isFinite(next.since[trouble])) next.since[trouble] = now;
  if (stillSo(memory.said, trouble, answer)) next.said = { ...memory.said, id: answer.id };

  // Between clubs, a printer that is off is the usual thing: a card only for a tag that is really waiting.
  const quiet = QUIET_KINDS.includes(trouble) && QUIET_NIGHTS.includes(input.night) && !(input.tagsWaiting > 0);

  const place = input.prints
    && !input.windowSeen
    && !input.shutdownCardUp
    && !mainMonitorIsTv(input);

  let card = null;
  let wakeAt = null;
  if (place && trouble && !quiet) {
    const lasted = now - next.since[trouble];
    if (lasted < HOLD_MS) wakeAt = next.since[trouble] + HOLD_MS;
    else if (!hushed(trouble)) {
      const goingOn = GOING_ON.includes(answer.id);
      const { said } = next;
      const its = !goingOn && answer.button ? { action: answer.button.action, value: answer.button.value ?? null, label: answer.button.label } : null;
      card = {
        kind: trouble,
        id: answer.id,
        ...LOOK[trouble],
        ...(goingOn ? { tone: 'work' } : {}),
        title: answer.sentence,
        body: said && said.say ? under(said.say, answer.sentence) : answer.small,
        main: said && said.page ? { action: 'open-window', value: null, label: CARD_WORDS.show, page: said.page, card: said.card } : its,
        later: CARD_WORDS.later,
      };
    } else if (next.hushed[trouble] > now) wakeAt = next.hushed[trouble];
  }
  // News: the app was updated. Only when nothing is wrong, and only for two minutes.
  const news = Number.isFinite(input.updatedAt) && now - input.updatedAt >= 0 && now - input.updatedAt < UPDATED_MS && next.updatedHushed !== input.updatedAt;
  if (!card && place && !trouble && news) {
    card = {
      kind: 'updated', id: 'updated', ...LOOK.updated,
      title: CARD_WORDS.updated.sentence, body: CARD_WORDS.updated.small,
      main: { action: 'open-window', value: null, label: CARD_WORDS.show, page: 'home', card: '' }, later: CARD_WORDS.close,
    };
    wakeAt = input.updatedAt + UPDATED_MS;
  }
  next.shown = card ? card.kind : null;
  return { memory: next, card, wakeAt };
}

/** "Not now" for the card that shows: that trouble stays away for 15 minutes; the update's news, for good. */
function hush(memory, card, now, updatedAt) {
  const next = { since: { ...memory.since }, hushed: { ...memory.hushed }, shown: memory.shown, updatedHushed: memory.updatedHushed || 0, said: null };
  if (!card) return next;
  if (card.kind === 'updated') next.updatedHushed = updatedAt;
  else next.hushed[card.kind] = now + HUSH_MS;
  return next;
}

// ── the window ───────────────────────────────────────────────────────────────

/**
 * @param {{
 *   screen: any, BrowserWindow: any,
 *   read: () => { prints: boolean, answer: any, windowSeen: boolean, screenUp: boolean, screenMonitorId?: any, shutdownCardUp?: boolean, updatedAt?: number|null,
 *                 night?: string (facts.night.phase), tagsWaiting?: number (facts.labels.waiting) },
 *   act: (name: string, value?: string|null) => any,   // what the button does: { ok, say, page, card } (src/window-do.js). It opens nothing itself
 *   open: (page: string, card: string) => void,        // the big window, at this page
 *   staticFile: (name: string) => string,
 *   now?: () => number, log?: (...a: any[]) => void,
 *   setTimeout?: any, clearTimeout?: any, setInterval?: any, clearInterval?: any,
 * }} o
 */
function create(o) {
  const { screen, BrowserWindow, act, open, read, staticFile } = o;
  const now = o.now || Date.now;
  const log = o.log || (() => {});
  const timers = {
    setTimeout: o.setTimeout || setTimeout, clearTimeout: o.clearTimeout || clearTimeout,
    setInterval: o.setInterval || setInterval, clearInterval: o.clearInterval || clearInterval,
  };
  let memory = emptyMemory();
  let card = null;          // the card that shows
  let win = null;
  let ready = false;
  let wake = null;
  let poll = null;
  let showTimer = null;
  let lastPress = { which: '', at: 0 };
  let updatedAt = null;
  let shownAt = null;       // when the card came up: presses in the first moments are ignored
  let asked = null;         // the press whose answer is awaited: one object for each press, none after "Not now"

  const workArea = () => screen.getPrimaryDisplay().workArea;
  const flat = () => workArea().width < FLAT_BELOW;
  function place(height) {
    if (!win || win.isDestroyed()) return;
    const wa = workArea();
    const width = widthFor(wa);
    const h = Math.max(60, Math.min(MAX_HEIGHT, Math.round(height || win.getContentSize()[1] || 120)));
    win.setBounds({ x: wa.x + wa.width - width - MARGIN, y: footFor(screen.getPrimaryDisplay()) - h, width, height: h });
  }

  function send() {
    if (win && !win.isDestroyed() && ready && card) {
      // A card that changes under a finger is a new card: the press guard starts again.
      if (shownAt !== null) shownAt = now();
      win.webContents.send('corner:show', { ...card, flat: flat() });
    }
  }
  function reveal(mine) {
    mine.setAlwaysOnTop(true, 'screen-saver');
    mine.showInactive();
    shownAt = now();
  }

  function openWindow() {
    const wa = workArea();
    const width = widthFor(wa);
    ready = false;
    win = new BrowserWindow({
      x: wa.x + wa.width - width - MARGIN, y: footFor(screen.getPrimaryDisplay()) - 120, width, height: 120,
      useContentSize: true,
      frame: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
      alwaysOnTop: true, skipTaskbar: true, show: false, backgroundColor: '#00000000', hasShadow: false,
      // The keyboard stays where it was: a card that is not focusable never takes it, not even when it is
      // clicked. (On Windows this also keeps it out of the taskbar.)
      focusable: false,
      title: 'KVBC Awana: a small card', transparent: true,
      webPreferences: { preload: staticFile('corner-preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false },
    });
    const mine = win;
    mine.on('closed', () => { if (win === mine) { win = null; ready = false; shownAt = null; } });
    mine.webContents.on('did-finish-load', () => { ready = true; send(); });
    // A card is never a place to browse to.
    mine.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    mine.webContents.on('will-navigate', (e) => e.preventDefault());
    const fromCard = (event) => Boolean(win === mine && event && event.sender === mine.webContents && (!event.senderFrame || !event.senderFrame.parent));
    mine.webContents.ipc.on('corner:size', (event, h) => {
      if (!fromCard(event) || !Number.isFinite(h)) return;
      place(h);
      if (!mine.isVisible()) reveal(mine);
    });
    mine.webContents.ipc.on('corner:press', (event, which) => { if (fromCard(event)) press(which); });
    mine.loadFile(staticFile('card.html'));
    // If the page never says how tall it is, show it anyway.
    showTimer = timers.setTimeout(() => {
      showTimer = null;
      if (win === mine && !mine.isDestroyed() && !mine.isVisible()) { place(120); reveal(mine); }
    }, 1500);
  }

  function closeWindow() {
    if (showTimer) { timers.clearTimeout(showTimer); showTimer = null; }
    if (win && !win.isDestroyed()) win.destroy();
    win = null; ready = false; shownAt = null;
  }

  function press(which) {
    if (!card) return;
    const at = now();
    if (shownAt !== null && at - shownAt < PRESS_GUARD_MS) return;
    if (lastPress.which === which && at - lastPress.at < PRESS_GAP_MS) return;
    lastPress = { which, at };
    if (which === 'later') {
      asked = null;
      memory = hush(memory, card, at, updatedAt);
      log('corner card: not now', card.kind);
      evaluate();
      return;
    }
    if (which !== 'main' || !card.main) return;
    log('corner card: pressed', card.main.action);
    const { main } = card;
    const mine = asked = { kind: card.kind, at };
    memory = card.kind === 'updated' ? hush(memory, card, at, updatedAt) : { ...memory, said: null };
    try {
      if (main.page) open(main.page, main.card || '');
      else Promise.resolve(act(main.action, main.value)).then((r) => answered(mine, r)).catch((err) => log('corner card: action failed', err && err.message));
    } catch (err) { log('corner card: action failed', err && err.message); }
    // Look again soon: the answer changes at once (fixing, or gone).
    timers.setTimeout(evaluate, 700);
  }

  /** What a press answered: { ok, say, page, card }. The rules are at the top of this file. */
  function answered(mine, r) {
    if (asked !== mine || !r || typeof r !== 'object') return;   // another press since, or "Not now"
    asked = null;
    const text = (v) => (typeof v === 'string' ? v : '');
    const [say, page, help] = [text(r.say), text(r.page), text(r.card)];
    const took = now() - mine.at;
    if (page && took >= 0 && took <= OPEN_WITHIN_MS) { open(page, help); return; }
    // "The printer is back." needs no line: the card goes when it is so, and until then it would not be true.
    if (page || (say && r.ok === false)) memory = { ...memory, said: { kind: mine.kind, say, page, card: help, id: null } };
    evaluate();
  }

  function schedule(wakeAt) {
    if (wake) { timers.clearTimeout(wake); wake = null; }
    if (Number.isFinite(wakeAt)) wake = timers.setTimeout(() => { wake = null; evaluate(); }, Math.max(250, wakeAt - now() + 50));
  }

  /** Everything of the card that a person sees, or that its button does. */
  const face = (c) => JSON.stringify([c.id, c.tone, c.title, c.body, c.main]);

  /** Look at the facts now: shows, changes or takes away the card. */
  function evaluate(inputOverride) {
    let facts;
    try { facts = inputOverride || read(); } catch (err) { log('corner card: read failed', err && err.message); return null; }
    const wa = screen.getAllDisplays ? screen.getAllDisplays() : [];
    const primary = screen.getPrimaryDisplay();
    updatedAt = Number.isFinite(facts.updatedAt) ? facts.updatedAt : null;
    const out = decide(memory, {
      now: now(), prints: facts.prints === true, answer: facts.answer, windowSeen: facts.windowSeen === true,
      monitorCount: wa.length || 1, primaryId: primary && primary.id, screenUp: facts.screenUp === true, screenMonitorId: facts.screenMonitorId,
      shutdownCardUp: facts.shutdownCardUp === true, updatedAt,
      night: typeof facts.night === 'string' ? facts.night : undefined,
      tagsWaiting: Number.isFinite(facts.tagsWaiting) ? facts.tagsWaiting : undefined,
    });
    memory = out.memory;
    const was = card;
    card = out.card;
    schedule(out.wakeAt);
    if (!card) { if (win) closeWindow(); return card; }
    if (!win || win.isDestroyed()) openWindow();
    else {
      place();
      if (!was || face(was) !== face(card)) send();
    }
    return card;
  }

  return {
    /** Start looking, every few seconds: cheap, and a card with no trouble costs nothing but this. */
    start() { if (!poll) { poll = timers.setInterval(() => evaluate(), POLL_MS); evaluate(); } },
    stop() {
      if (poll) { timers.clearInterval(poll); poll = null; }
      if (wake) { timers.clearTimeout(wake); wake = null; }
      card = null; asked = null; memory = emptyMemory(); closeWindow();
    },
    /** What the last press answered is no longer so (the question it spoke of was answered). */
    forget() { memory = { ...memory, said: null }; if (poll) evaluate(); },
    /** For main.js to call when something changed that it knows first (a press in the window, a wake). */
    evaluate,
    current: () => card,
    // For the tests.
    _press: press,
  };
}

module.exports = { decide, hush, create, kindOf, mainMonitorIsTv, emptyMemory, CARD_WORDS, PRESS_GUARD_MS, OPEN_WITHIN_MS, TASKBAR_ROOM, FLAT_BELOW, widthFor, footFor, KIND_OF, LOOK, HOLD_MS, HUSH_MS, UPDATED_MS, POLL_MS, MAX_WIDTH, MAX_HEIGHT };
