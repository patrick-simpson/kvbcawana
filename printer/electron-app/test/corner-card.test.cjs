'use strict';
// The small card (src/corner-card.js): when it shows, which one, that its words are the answer's own,
// and that its window can never take the keyboard.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { answer } = require('../src/answer');
const { nothingKnown } = require('../src/window-facts');
const { decide, hush, create, emptyMemory, widthFor, CARD_WORDS, HOLD_MS, HUSH_MS, UPDATED_MS, MAX_WIDTH, MAX_HEIGHT, OPEN_WITHIN_MS, TASKBAR_ROOM, PRESS_GUARD_MS, FLAT_BELOW } = require('../src/corner-card');
const { SAY } = require('../src/window-do');

const MIN = 60 * 1000;
const NOW = Date.UTC(2027, 0, 6, 22, 40);

function facts(patch = {}) {
  const f = nothingKnown(NOW);
  const base = {
    computer: { setUp: 'yes', name: 'Check-in desk', tags: 'yes', screen: 'no', version: '13.0.0' },
    server: { state: 'running', gaveUp: 'no' },
    signIn: { tags: 'in', app: 'in' },
    station: { state: 'taking' },
    internet: { state: 'ok' },
    printer: { name: 'D450', state: 'ok', lookedAt: NOW - 30000, ageMs: 30000, fixing: 'no' },
    labels: { printing: 'no', waiting: 0, check: 0, failing: 'no', today: 0, practice: 'no' },
    children: { count: 84, readAt: NOW - 24 * 60 * MIN },
    screen: { id: 'lobby', cast: 'no', up: 'no', why: 'off', tv: 'there', page: 'ok' },
    update: { state: 'up to date' },
    night: { today: 'yes', phase: 'check-in', next: '2027-01-06', date: '2027-01-06', minutes: 17 * 60 + 40 },
  };
  for (const from of [base, patch]) for (const [k, v] of Object.entries(from)) Object.assign(f[k], v);
  return f;
}
const OFF = { printer: { state: 'offline' } };
const STOPPED = { server: { state: 'stopped' } };
const SIGNED_OUT = { signIn: { tags: 'out' } };
const CHECK = { labels: { check: 1 } };

/** One look: input for decide(), with the quiet defaults of a desk laptop at check-in. */
const look = (patch = {}, trouble = OFF, at = NOW) => ({
  now: at, prints: true, answer: answer(facts(trouble)), windowSeen: false, monitorCount: 1, primaryId: 1,
  screenUp: false, screenMonitorId: undefined, shutdownCardUp: false, updatedAt: null, ...patch,
});
/** Run looks one after the other: [[ms from start, patch, trouble]]. Returns the last result. */
function run(steps) {
  let memory = emptyMemory(); let out;
  for (const [t, patch, trouble] of steps) { out = decide(memory, look(patch, trouble, NOW + t)); memory = out.memory; }
  return out;
}

const GONE = { internet: { state: 'gone', since: NOW - 2 * MIN, lastTry: NOW - 1000 } };
const FIXING = { printer: { state: 'offline', fixing: 'yes' } };
const STARTING = { server: { state: 'starting' } };
const STILL_OFF = { printer: { state: 'offline', lastFix: 'failed', lastFixAt: NOW } };

describe('when the small card shows', () => {
  it('is quiet for the first 30 seconds of a trouble, then shows', () => {
    const early = run([[0, {}], [HOLD_MS - 1000, {}]]);
    assert.equal(early.card, null);
    assert.equal(early.wakeAt, NOW + HOLD_MS);
    const later = run([[0, {}], [HOLD_MS, {}]]);
    assert.equal(later.card.kind, 'printer');
  });

  it('says the answer\'s own words and button, for each of the four troubles', () => {
    for (const [trouble, kind] of [[OFF, 'printer'], [STOPPED, 'tags'], [SIGNED_OUT, 'signin'], [CHECK, 'check']]) {
      const a = answer(facts(trouble));
      const { card } = run([[0, {}, trouble], [HOLD_MS, {}, trouble]]);
      assert.equal(card.kind, kind);
      assert.equal(card.title, a.sentence);
      assert.equal(card.body, a.small);
      assert.deepEqual(card.main, { action: a.button.action, value: a.button.value, label: a.button.label });
    }
    assert.equal(run([[0, {}, OFF], [HOLD_MS, {}, OFF]]).card.main.label, 'Fix it');
    assert.equal(run([[0, {}, STOPPED], [HOLD_MS, {}, STOPPED]]).card.main.label, 'Start printing');
    assert.equal(run([[0, {}, SIGNED_OUT], [HOLD_MS, {}, SIGNED_OUT]]).card.main.label, 'Sign in');
    assert.equal(run([[0, {}, CHECK], [HOLD_MS, {}, CHECK]]).card.main.label, 'I looked at it');
  });

  it('is not for troubles a person here cannot fix with one press', () => {
    for (const trouble of [{ internet: { state: 'gone', since: NOW - 2 * MIN, lastTry: NOW - 1000 } }, { printer: { state: 'jam' } }, {}]) {
      assert.equal(run([[0, {}, trouble], [5 * MIN, {}, trouble]]).card, null);
    }
  });

  it('never shows on a computer that does not print', () => {
    assert.equal(run([[0, { prints: false }], [HOLD_MS, { prints: false }]]).card, null);
  });

  it('never shows while the one window is open and seen, and shows at once when it is shut on an old trouble', () => {
    assert.equal(run([[0, { windowSeen: true }], [HOLD_MS, { windowSeen: true }]]).card, null);
    assert.equal(run([[0, { windowSeen: true }], [HOLD_MS + 1000, { windowSeen: false }]]).card.kind, 'printer');
  });

  it('never shows on a TV\'s monitor', () => {
    const two = { monitorCount: 2, primaryId: 7, screenUp: true };
    assert.equal(run([[0, { ...two, screenMonitorId: 7 }], [HOLD_MS, { ...two, screenMonitorId: 7 }]]).card, null);
    // The TV is the other monitor: the card belongs on this one.
    assert.equal(run([[0, { ...two, screenMonitorId: 9 }], [HOLD_MS, { ...two, screenMonitorId: 9 }]]).card.kind, 'printer');
  });

  it('never shows on a one-monitor computer that is showing a screen, and does when the screen is down', () => {
    const one = { monitorCount: 1, screenUp: true };
    assert.equal(run([[0, one], [HOLD_MS, one]]).card, null);
    assert.equal(run([[0, { monitorCount: 1, screenUp: false }], [HOLD_MS, { monitorCount: 1, screenUp: false }]]).card.kind, 'printer');
  });

  // cards-2: "Not now" lasts its 15 minutes on the very night the card is for.
  describe('"Not now" lasts until its 15 minutes are up', () => {
    /** The card is up at HOLD_MS and Not now is pressed there; then looks [[ms after that, trouble]]. Returns the card of each. */
    function afterNotNow(looks, pressedWhile = OFF) {
      let m = decide(emptyMemory(), look({}, pressedWhile, NOW)).memory;
      const shown = decide(m, look({}, pressedWhile, NOW + HOLD_MS));
      assert.ok(shown.card);
      m = hush(shown.memory, shown.card, NOW + HOLD_MS);
      return looks.map(([t, trouble]) => {
        const out = decide(m, look({}, trouble, NOW + HOLD_MS + t));
        m = out.memory;
        return out.card;
      });
    }
    it('the app repairing the printer by itself every 5 minutes does not bring the card back', () => {
      const cards = afterNotNow([[60 * 1000, OFF], [4 * MIN, FIXING], [4 * MIN + 30 * 1000, OFF], [5 * MIN, OFF], [9 * MIN, FIXING], [10 * MIN, OFF], [14 * MIN, OFF]]);
      assert.deepEqual(cards, [null, null, null, null, null, null, null]);
    });
    it('and it comes back after the 15 minutes if the printer is still off', () => {
      const cards = afterNotNow([[5 * MIN, FIXING], [6 * MIN, { printer: { state: 'offline' } }], [HUSH_MS + 1000, OFF]]);
      assert.equal(cards[2].kind, 'printer');
    });
    it('Not now pressed while it says Fixing the printer holds too', () => {
      let m = decide(emptyMemory(), look({}, OFF, NOW)).memory;
      const shown = decide(m, look({}, OFF, NOW + HOLD_MS));
      const fixing = decide(shown.memory, look({}, FIXING, NOW + HOLD_MS + 1000));
      assert.equal(fixing.card.kind, 'printer');
      m = hush(fixing.memory, fixing.card, NOW + HOLD_MS + 1000);
      const a = decide(m, look({}, FIXING, NOW + HOLD_MS + 2000));
      const b = decide(a.memory, look({}, FIXING, NOW + HOLD_MS + 7000));
      const c = decide(b.memory, look({}, OFF, NOW + HOLD_MS + 12 * 1000));
      assert.deepEqual([a.card, b.card, c.card], [null, null, null]);
      assert.equal(decide(c.memory, look({}, OFF, NOW + HOLD_MS + 75 * 1000)).card, null);
    });
    it('when nobody can tell whether there is club, it holds until a tag is really waiting', () => {
      const unsure = { night: 'not known', tagsWaiting: 0 };
      const pressed = (kindOf, patch) => {
        const shown = decide(decide(emptyMemory(), look(patch, kindOf)).memory, look(patch, kindOf, NOW + HOLD_MS));
        return hush(shown.memory, shown.card, NOW + HOLD_MS);
      };
      const at = (ms, patch, trouble = OFF, m = pressed(OFF, unsure)) => decide(m, look(patch, trouble, NOW + HOLD_MS + ms));
      const late = at(3 * 60 * MIN, unsure);
      assert.deepEqual([late.card, late.wakeAt], [null, null], 'and no timer for a moment that is over');
      // The app fixing it, and one look that says nothing, are not a tag.
      const m = [[4 * 60 * MIN, FIXING], [4 * 60 * MIN + 5000, { printer: { state: 'not known' } }]].reduce((mem, [t, trouble]) => at(t, unsure, trouble, mem).memory, late.memory);
      const again = at(4 * 60 * MIN + 10000, unsure, OFF, m);
      assert.equal(at(4 * 60 * MIN + 60000, unsure, OFF, again.memory).card, null);
      assert.equal(at(5 * 60 * MIN, { ...unsure, tagsWaiting: 1 }).card.kind, 'printer');
      assert.equal(at(5 * MIN, { ...unsure, tagsWaiting: 1 }).card, null, 'its 15 minutes hold with a tag too');
      // Nobody could count the tags: the 15 minutes, not the evening. The same on an evening that is known.
      for (const patch of [{ night: 'not known' }, { night: 'club', tagsWaiting: 0 }]) assert.equal(at(HUSH_MS + 1000, patch).card.kind, 'printer');
      // Only the printer is off between clubs. Signed out, no tag could ever wait here to say that there is club.
      for (const [trouble, kind] of [[SIGNED_OUT, 'signin'], [CHECK, 'check'], [STOPPED, 'tags']]) {
        assert.equal(at(HUSH_MS + 1000, unsure, trouble, pressed(trouble, unsure)).card.kind, kind);
      }
    });
    it('one look that is not known for a few seconds does not end it', () => {
      const cards = afterNotNow([[10 * 1000, { printer: { state: 'not known' } }], [15 * 1000, OFF], [95 * 1000, OFF]]);
      assert.deepEqual(cards, [null, null, null]);
    });
    it('a worse trouble for a moment, or the internet gone for a while, does not end it', () => {
      const worse = { ...OFF, ...SIGNED_OUT };
      assert.deepEqual(afterNotNow([[10 * 1000, worse], [20 * 1000, OFF], [60 * 1000, OFF]]), [null, null, null]);
      const gone = { ...OFF, ...GONE };
      assert.deepEqual(afterNotNow([[MIN, gone], [5 * MIN, gone], [6 * MIN, OFF], [7 * MIN, OFF]]), [null, null, null, null]);
    });
    it('a printer that is really fixed does end it: broken again is a new trouble with its 30 seconds', () => {
      let m = decide(emptyMemory(), look({}, OFF, NOW)).memory;
      const shown = decide(m, look({}, OFF, NOW + HOLD_MS));
      m = hush(shown.memory, shown.card, NOW + HOLD_MS);
      m = decide(m, look({}, {}, NOW + HOLD_MS + 5000)).memory;
      assert.deepEqual(m.hushed, {});
      const again = decide(m, look({}, OFF, NOW + HOLD_MS + 8000));
      assert.equal(again.card, null);
      assert.ok(decide(again.memory, look({}, OFF, NOW + HOLD_MS + 8000 + HOLD_MS)).card);
    });
  });

  // cards-3: the printer is off between clubs.
  it('between clubs only a tag that is really waiting brings the card, and the news card stays', () => {
    const day = { night: 'another day' };
    for (const trouble of [OFF, SIGNED_OUT, CHECK]) {
      assert.equal(run([[0, day, trouble], [HOLD_MS, day, trouble], [16 * MIN, day, trouble]]).card, null);
      const waiting = { ...day, tagsWaiting: 1 };
      assert.ok(run([[0, waiting, trouble], [HOLD_MS, waiting, trouble]]).card);
    }
    assert.equal(run([[0, { night: 'after' }], [HOLD_MS, { night: 'after' }]]).card, null);
    // The club evening, and a night that is not known, are as before.
    for (const night of ['before', 'check-in', 'club', 'pickup', 'not known', undefined]) {
      assert.equal(run([[0, { night }], [HOLD_MS, { night }]]).card.kind, 'printer', String(night));
    }
    // Name tags that are not printing is not about the battery.
    assert.equal(run([[0, day, STOPPED], [HOLD_MS, day, STOPPED]]).card.kind, 'tags');
    assert.equal(decide(emptyMemory(), look({ night: 'another day', updatedAt: NOW - 5000 }, {})).card.kind, 'updated');
  });

  // cards-4: a TV's monitor, up or not.
  it('never shows on the main monitor when that is the TV\'s, whether or not its screen is up now', () => {
    for (const screenUp of [true, false]) {
      const two = { monitorCount: 2, primaryId: 7, screenUp, screenMonitorId: 7 };
      assert.equal(run([[0, two], [HOLD_MS, two]]).card, null, `up ${screenUp}`);
    }
    const other = { monitorCount: 2, primaryId: 7, screenUp: false, screenMonitorId: 9 };
    assert.equal(run([[0, other], [HOLD_MS, other]]).card.kind, 'printer');
  });

  it('keeps out of the shutdown card\'s corner', () => {
    assert.equal(run([[0, { shutdownCardUp: true }], [HOLD_MS, { shutdownCardUp: true }]]).card, null);
  });

  it('shows one card, the worst: a signed out computer outranks a printer that is off', () => {
    const both = { ...OFF, ...SIGNED_OUT };
    assert.equal(run([[0, {}, both], [HOLD_MS, {}, both]]).card.kind, 'signin');
  });

  it('goes away by itself when the trouble is over, and starts its 30 seconds again for the next one', () => {
    let m = emptyMemory();
    m = decide(m, look({}, OFF, NOW)).memory;
    const shown = decide(m, look({}, OFF, NOW + HOLD_MS));
    assert.ok(shown.card);
    const over = decide(shown.memory, look({}, {}, NOW + HOLD_MS + 1000));
    assert.equal(over.card, null);
    assert.equal(over.memory.shown, null);
    assert.deepEqual(over.memory.since, {});
    const back = decide(over.memory, look({}, OFF, NOW + HOLD_MS + 5000));
    assert.equal(back.card, null);
  });

  it('"Not now" keeps that trouble away for 15 minutes, and a new trouble is not hushed', () => {
    let m = emptyMemory();
    m = decide(m, look({}, OFF, NOW)).memory;
    const shown = decide(m, look({}, OFF, NOW + HOLD_MS));
    m = hush(shown.memory, shown.card, NOW + HOLD_MS);
    assert.equal(decide(m, look({}, OFF, NOW + HOLD_MS + HUSH_MS - 1000)).card, null);
    assert.equal(decide(m, look({}, OFF, NOW + HOLD_MS + HUSH_MS + 1000)).card.kind, 'printer');
    // Fixed, then broken again: a new trouble, 30 seconds first.
    const fixed = decide(m, look({}, {}, NOW + HOLD_MS + 2000));
    const again = decide(fixed.memory, look({}, OFF, NOW + HOLD_MS + 4000));
    assert.equal(again.card, null);
    assert.ok(decide(again.memory, look({}, OFF, NOW + HOLD_MS + 4000 + HOLD_MS)).card);
    // Another kind of trouble is its own.
    assert.ok(decide(m, look({}, SIGNED_OUT, NOW + HOLD_MS + 1000)).card === null); // its own 30 seconds
  });

  it('while the printer is being fixed, its card stays and loses its buttons; with no card up, fixing shows none', () => {
    let m = decide(emptyMemory(), look({}, OFF, NOW)).memory;
    const shown = decide(m, look({}, OFF, NOW + HOLD_MS));
    const fixing = decide(shown.memory, look({}, { printer: { state: 'offline', fixing: 'yes' } }, NOW + HOLD_MS + 1000));
    assert.equal(fixing.card.kind, 'printer');
    assert.equal(fixing.card.main, null);
    assert.equal(fixing.card.title, answer(facts({ printer: { state: 'offline', fixing: 'yes' } })).sentence);
    assert.equal(run([[0, {}, { printer: { state: 'offline', fixing: 'yes' } }], [HOLD_MS, {}, { printer: { state: 'offline', fixing: 'yes' } }]]).card, null);
  });

  it('while it is being put right the card is calm: another tone, and nothing that says "cannot"', () => {
    const shown = run([[0, {}], [HOLD_MS, {}]]);
    assert.equal(shown.card.tone, 'bad');
    assert.equal(decide(shown.memory, look({}, FIXING, NOW + HOLD_MS + 1000)).card.tone, 'work');
    const tags = run([[0, {}, STOPPED], [HOLD_MS, {}, STOPPED]]);
    assert.equal(tags.card.tone, 'bad');
    assert.equal(decide(tags.memory, look({}, STARTING, NOW + HOLD_MS + 1000)).card.tone, 'work');
  });

  it('a start that somebody pressed for keeps the card of name tags, so that how it went can be read there', () => {
    const shown = run([[0, {}, STOPPED], [HOLD_MS, {}, STOPPED]]);
    const starting = decide(shown.memory, look({}, STARTING, NOW + HOLD_MS + 1000));
    assert.deepEqual([starting.card.kind, starting.card.title, starting.card.main], ['tags', answer(facts(STARTING)).sentence, null]);
    // It did not work: the card is there at once, not after another 30 seconds.
    assert.equal(decide(starting.memory, look({}, STOPPED, NOW + HOLD_MS + 7000)).card.title, 'Name tags are not printing.');
    // It worked: the card goes.
    assert.equal(decide(starting.memory, look({}, {}, NOW + HOLD_MS + 7000)).card, null);
    // Every start of the app is one too: no card for it.
    assert.equal(run([[0, {}, STARTING], [HOLD_MS, {}, STARTING], [2 * HOLD_MS, {}, STARTING]]).card, null);
    assert.equal(run([[0, {}, STOPPED], [1000, {}, STARTING], [HOLD_MS + 1000, {}, STARTING]]).card, null);
  });

  it('says the app was updated for two minutes, once, and only when nothing is wrong', () => {
    const at = NOW - 10 * 1000;
    const quiet = decide(emptyMemory(), look({ updatedAt: at }, {}));
    assert.equal(quiet.card.kind, 'updated');
    assert.equal(quiet.card.main.label, 'Show me');
    assert.equal(decide(emptyMemory(), look({ updatedAt: NOW - UPDATED_MS - 1000 }, {})).card, null);
    const m = hush(quiet.memory, quiet.card, NOW, at);
    assert.equal(decide(m, look({ updatedAt: at }, {})).card, null);
    assert.equal(decide(emptyMemory(), look({ updatedAt: at, windowSeen: true }, {})).card, null);
    assert.equal(decide(emptyMemory(), look({ updatedAt: at, prints: false }, {})).card, null);
  });

  it('does not change what it is given', () => {
    const m = emptyMemory(); const before = JSON.stringify(m);
    decide(m, look({}, OFF));
    assert.equal(JSON.stringify(m), before);
  });
});

// ── the window ───────────────────────────────────────────────────────────────

function fakes(wa = { x: 0, y: 0, width: 1366, height: 728 }) {
  const made = [];
  class BrowserWindow {
    constructor(opts) {
      this.opts = opts; this.visible = false; this.destroyed = false; this.calls = []; this.sent = [];
      this.bounds = { x: opts.x, y: opts.y, width: opts.width, height: opts.height };
      const handlers = {}; const ipc = {};
      this.handlers = handlers; this.ipcHandlers = ipc;
      this.webContents = {
        on: (n, f) => { handlers[n] = f; }, setWindowOpenHandler() {},
        ipc: { on: (n, f) => { ipc[n] = f; } }, send: (n, v) => this.sent.push([n, v]),
      };
      made.push(this);
    }
    on(n, f) { this.handlers['win:' + n] = f; }
    loadFile(f) { this.file = f; }
    getContentSize() { return [this.bounds.width, this.bounds.height]; }
    setBounds(b) { this.bounds = b; }
    setAlwaysOnTop(...a) { this.calls.push(['setAlwaysOnTop', ...a]); }
    showInactive() { this.visible = true; this.calls.push(['showInactive']); }
    show() { this.calls.push(['show']); }
    focus() { this.calls.push(['focus']); }
    isVisible() { return this.visible; }
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; }
  }
  // A monitor with the usual 48 px taskbar under its work area.
  const bounds = { x: wa.x, y: wa.y, width: wa.width, height: wa.height + 48 };
  const screen = { getPrimaryDisplay: () => ({ id: 1, workArea: wa, bounds }), getAllDisplays: () => [{ id: 1 }] };
  return { made, BrowserWindow, screen, bounds };
}

function makeCard(extra = {}) {
  const f = fakes(extra.wa);
  let t = NOW; const acts = []; let opened = 0; const opens = []; let input = { prints: true, answer: answer(facts(OFF)), windowSeen: false, screenUp: false, updatedAt: null };
  const timers = { setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {} };
  const card = create({
    screen: f.screen, BrowserWindow: f.BrowserWindow, read: () => input, act: (n, v) => { acts.push([n, v]); return extra.gives; }, open: (...a) => { opened++; opens.push(a); },
    staticFile: (n) => 'static/' + n, now: () => t, ...timers,
  });
  return { ...f, card, acts, opens, opened: () => opened, at: (ms) => { t = NOW + ms; }, set: (p) => { input = { ...input, ...p }; } };
}

describe('the small card\'s window', () => {
  it('opens only once the trouble has lasted 30 seconds, in a window that cannot take the keyboard', () => {
    const c = makeCard();
    c.card.evaluate();
    assert.equal(c.made.length, 0);
    c.at(HOLD_MS);
    c.card.evaluate();
    assert.equal(c.made.length, 1);
    const w = c.made[0];
    assert.equal(w.opts.focusable, false);
    assert.equal(w.opts.alwaysOnTop, true);
    assert.equal(w.opts.show, false);
    assert.equal(w.opts.frame, false);
    assert.equal(w.opts.skipTaskbar, true);
    assert.ok(w.opts.width <= MAX_WIDTH && w.opts.height <= MAX_HEIGHT);
    assert.ok(w.opts.webPreferences.sandbox && w.opts.webPreferences.contextIsolation && !w.opts.webPreferences.nodeIntegration);
    assert.match(w.file, /card\.html$/);
    // Shown above everything, without taking focus.
    w.ipcHandlers['corner:size']({ sender: w.webContents }, 140);
    assert.deepEqual(w.calls.map((x) => x[0]), ['setAlwaysOnTop', 'showInactive']);
    assert.equal(w.calls.some((x) => x[0] === 'focus' || x[0] === 'show'), false);
  });

  it('sits in the bottom right corner of the main monitor, at most 380 x 190, inside its work area', () => {
    for (const wa of [{ x: 0, y: 0, width: 1366, height: 728 }, { x: 0, y: 0, width: 1920, height: 1032 }]) {
      const c = makeCard({ wa });
      c.at(0); c.card.evaluate(); c.at(HOLD_MS); c.card.evaluate();
      const w = c.made[0];
      w.ipcHandlers['corner:size']({ sender: w.webContents }, 400);
      const b = w.bounds;
      assert.ok(b.width <= 380 && b.height <= 190, JSON.stringify(b));
      assert.ok(b.x + b.width <= wa.width && b.y + b.height <= wa.height);
      assert.ok(b.x > wa.width / 2 && b.y > wa.height / 2);
    }
  });

  // In a real test the taskbar of a touch screen (72 px, over the work area Windows had named) cut through its buttons.
  it('its foot stays 80 px and a little above the bottom of the monitor, whatever the taskbar does', () => {
    for (const [area, bounds, foot] of [
      [{ x: 0, y: 0, width: 1600, height: 1067 }, { x: 0, y: 0, width: 1600, height: 1067 }, 985],     // a taskbar that hides
      [{ x: 0, y: 0, width: 1920, height: 1032 }, { x: 0, y: 0, width: 1920, height: 1080 }, 998],
      [{ x: 0, y: 0, width: 1600, height: 900 }, { x: 0, y: 0, width: 1600, height: 1067 }, 884],      // more than 80 is taken already
      [{ x: -1920, y: 200, width: 1920, height: 1080 }, { x: -1920, y: 200, width: 1920, height: 1080 }, 1198],
    ]) {
      const c = makeCard({ wa: area });
      Object.assign(c.bounds, bounds);
      c.card.evaluate(); c.at(HOLD_MS); c.card.evaluate();
      const w = c.made[0];
      assert.equal(w.bounds.y + w.bounds.height, foot, 'as it comes up');
      for (const height of [100, 143, 190]) {
        w.ipcHandlers['corner:size']({ sender: w.webContents }, height);
        assert.deepEqual([w.bounds.y + w.bounds.height, w.bounds.height], [foot, height]);
        assert.ok(bounds.y + bounds.height - foot >= TASKBAR_ROOM && TASKBAR_ROOM > 80);
      }
    }
  });

  // cards-1: a narrow work area must not cut the card.
  it('is 380 wide on every work area from 1093 up, and never wider than the work area less its margins', () => {
    for (const width of [1093, 1280, 1366, 1536, 1920, 2560]) {
      assert.equal(widthFor({ width }), 380, String(width));
      const c = makeCard({ wa: { x: 0, y: 0, width, height: 720 } });
      c.card.evaluate(); c.at(HOLD_MS); c.card.evaluate();
      const w = c.made[0];
      w.ipcHandlers['corner:size']({ sender: w.webContents }, 143);
      assert.equal(w.bounds.width, 380);
      assert.ok(w.bounds.x >= 0 && w.bounds.x + w.bounds.width <= width, JSON.stringify(w.bounds));
      assert.ok(w.bounds.height >= 143);
    }
    assert.ok(widthFor({ width: 300 }) <= 300 - 32);
  });

  // cards-5: a finger on its way to a tile, and a flatter card on a narrow screen.
  it('ignores a press in the first moments after it appears, and takes the next one', () => {
    const c = makeCard();
    c.card.evaluate(); c.at(HOLD_MS); c.card.evaluate();
    const w = c.made[0];
    w.ipcHandlers['corner:size']({ sender: w.webContents }, 143);        // shown now
    w.ipcHandlers['corner:press']({ sender: w.webContents }, 'main');
    w.ipcHandlers['corner:press']({ sender: w.webContents }, 'later');
    assert.deepEqual(c.acts, []);
    assert.equal(w.destroyed, false);
    c.at(HOLD_MS + PRESS_GUARD_MS + 10);
    w.ipcHandlers['corner:press']({ sender: w.webContents }, 'main');
    assert.deepEqual(c.acts, [['fix-printer', null]]);
  });

  it('is as tall as its words need, flat or with its picture, up to 190', () => {
    for (const width of [1280, 1920]) {
      const c = makeCard({ wa: { x: 0, y: 0, width, height: 800 } });
      c.card.evaluate(); c.at(HOLD_MS); c.card.evaluate();
      const w = c.made[0];
      for (const [says, want] of [[168, 168], [186, 186], [400, MAX_HEIGHT]]) {
        w.ipcHandlers['corner:size']({ sender: w.webContents }, says);
        assert.equal(w.bounds.height, want);
      }
    }
    assert.equal(MAX_HEIGHT, 190);
  });

  it('asks for the flat card (no picture, the small line kept) on a work area narrower than 1500, and not on a wide one', () => {
    for (const [width, flat] of [[1366, true], [FLAT_BELOW - 1, true], [FLAT_BELOW, false], [1920, false]]) {
      const c = makeCard({ wa: { x: 0, y: 0, width, height: 800 } });
      c.card.evaluate(); c.at(HOLD_MS); c.card.evaluate();
      const w = c.made[0];
      w.handlers['did-finish-load']();
      assert.equal(w.sent[0][1].flat, flat, String(width));
    }
  });

  it('sends the answer\'s words once the page has loaded, and takes the card away when the trouble is over', () => {
    const c = makeCard();
    c.card.evaluate(); c.at(HOLD_MS); c.card.evaluate();
    const w = c.made[0];
    w.handlers['did-finish-load']();
    const [name, shown] = w.sent[0];
    assert.equal(name, 'corner:show');
    assert.equal(shown.title, answer(facts(OFF)).sentence);
    c.set({ answer: answer(facts({})) });
    c.card.evaluate();
    assert.equal(w.destroyed, true);
  });

  it('runs the answer\'s action for the main button, and only that', () => {
    const c = makeCard();
    c.card.evaluate(); c.at(HOLD_MS); c.card.evaluate();
    const w = c.made[0];
    w.ipcHandlers['corner:press']({ sender: w.webContents }, 'main');
    assert.deepEqual(c.acts, [['fix-printer', null]]);
    // A press from some other page does nothing.
    c.at(HOLD_MS + 5000);
    w.ipcHandlers['corner:press']({ sender: {} }, 'main');
    w.ipcHandlers['corner:press']({ sender: w.webContents, senderFrame: { parent: {} } }, 'main');
    assert.equal(c.acts.length, 1);
  });

  it('turns the window to the page a button gives back at once (Sign in opens it at sign)', async () => {
    for (const [gives, want] of [
      [{ ok: true, page: 'sign' }, [['sign', '']]],
      [Promise.resolve({ ok: true, page: 'printer', card: 'fix' }), [['printer', 'fix']]],
      [{ ok: false, say: 'It did not start. Restart this computer.' }, []],
      [{ ok: true, say: '' }, []],
      [undefined, []],
      [{ then: (_, failed) => failed(new Error('x')) }, []],
    ]) {
      const c = makeCard({ gives });
      c.card.evaluate(); c.at(HOLD_MS); c.card.evaluate();
      const w = c.made[0];
      w.ipcHandlers['corner:press']({ sender: w.webContents }, 'main');
      await new Promise((r) => setImmediate(r));
      assert.deepEqual(c.opens, want);
    }
  });

  // The window takes the keyboard. "Fix it" can take a minute, and by then somebody types a child's name.
  describe('an answer that comes after the press', () => {
    const turn = () => new Promise((r) => { setImmediate(r); });
    const drawn = (c) => { const w = c.made.at(-1); const s = w.sent.at(-1)[1]; return [s.title, s.body, s.main && s.main.label]; };
    /** A card with its button pressed at 0 s: `answers(ms, r, patch)` is its answer, so many ms later. */
    async function pressed(trouble = OFF) {
      let give = null;
      const c = makeCard({ gives: new Promise((r) => { give = r; }) });
      const facts2 = (t) => answer(facts(t));
      c.set({ answer: facts2(trouble) });
      c.card.evaluate(); c.at(HOLD_MS); c.card.evaluate();
      c.made[0].handlers['did-finish-load']();
      c.press = (which, ms) => { c.at(HOLD_MS + ms); c.card._press(which); };
      c.look = (t, ms) => { c.at(HOLD_MS + ms); c.set({ answer: facts2(t) }); return c.card.evaluate(); };
      c.press('main', 1000);
      assert.equal(c.acts.length, 1);
      c.answers = async (ms, r, t = trouble) => { c.at(HOLD_MS + 1000 + ms); c.set({ answer: facts2(t) }); give(r); await turn(); };
      return c;
    }
    const PAGE = { ok: false, say: SAY['not-found'], page: 'printer', card: '' };

    it('opens the window within two seconds of the press, and never later', async () => {
      for (const [ms, opens] of [[0, 1], [1000, 1], [OPEN_WITHIN_MS, 1], [OPEN_WITHIN_MS + 1, 0], [5000, 0], [60000, 0], [10 * MIN, 0]]) {
        const c = await pressed();
        await c.answers(ms, PAGE);
        assert.deepEqual(c.opens, opens ? [['printer', '']] : [], `${ms} ms`);
        for (const later of [5000, 60000]) c.look(OFF, 1000 + ms + later);
        assert.equal(c.opens.length, opens, 'and nothing opens afterwards');
      }
    });

    it('the late one stands on the card, with "Show me" for its page, which opens only when it is pressed', async () => {
      const c = await pressed();
      await c.answers(60000, PAGE);
      assert.deepEqual(drawn(c), ['The label printer is not connected.', SAY['not-found'], 'Show me']);
      c.press('main', 70000);
      assert.deepEqual(c.opens, [['printer', '']]);
      assert.equal(c.acts.length, 1, 'the button did not try the printer once more');
      c.look(OFF, 71000);
      assert.deepEqual(drawn(c), ['The label printer is not connected.', 'Turn it on, then press Fix it.', 'Fix it'], 'then the card is as before');
    });

    it('a sentence with no page is read on the card, however soon it comes, and the window stays shut', async () => {
      for (const ms of [500, 7000]) {
        const c = await pressed(STOPPED);
        c.look(STARTING, 1200);
        assert.deepEqual(drawn(c), ['Starting. One moment.', 'The part that prints is getting ready.', null]);
        await c.answers(ms, { ok: false, say: SAY.notStarted, page: '', card: '' }, STOPPED);
        assert.deepEqual(drawn(c), ['Name tags are not printing.', 'It did not start. Restart this computer.', 'Start printing']);
        assert.deepEqual(c.opens, []);
        assert.equal(c.made.length, 1, 'the same card all the time');
      }
    });

    it('does not say the same words twice', async () => {
      const c = await pressed();
      await c.answers(40000, { ok: false, say: SAY['still-offline'] }, STILL_OFF);
      assert.deepEqual(drawn(c), ['Still not connected.', 'Turn the printer off and on, then try again.', 'Try again']);
    });

    it('stands there until the trouble changes: over, another one, being fixed again, or 10 minutes later', async () => {
      const kept = async () => { const c = await pressed(); await c.answers(40000, { ok: false, say: SAY.denied }, STILL_OFF); return c; };
      let c = await kept();
      assert.equal(c.look(STILL_OFF, 5 * MIN).body, SAY.denied);
      assert.equal(c.look(OFF, 11 * MIN).body, 'Turn it on, then press Fix it.');
      c = await kept();
      assert.equal(c.look(FIXING, 60000).body, 'Write tags by hand until it is back.');
      assert.equal(c.look(STILL_OFF, 65000).body, answer(facts(STILL_OFF)).small, 'that was the try before it');
      c = await kept();
      assert.equal(c.look({}, 60000), null);
      c.look(OFF, 65000);
      assert.equal(c.look(OFF, 65000 + HOLD_MS).body, 'Turn it on, then press Fix it.');
      c = await kept();
      c.look(SIGNED_OUT, 60000);
      assert.equal(c.look(SIGNED_OUT, 60000 + HOLD_MS).body, answer(facts(SIGNED_OUT)).small);
    });

    it('goes with the next press and with "Not now", also one that was still on its way', async () => {
      let c = await pressed();
      await c.answers(40000, { ok: false, say: SAY.denied }, STILL_OFF);
      c.press('main', 50000);
      assert.equal(c.card.evaluate().body, answer(facts(STILL_OFF)).small);
      c = await pressed();
      await c.answers(40000, { ok: false, say: SAY.denied }, STILL_OFF);
      c.press('later', 50000);
      assert.equal(c.card.current(), null);
      assert.equal(c.look(STILL_OFF, 50000 + HUSH_MS + 1000).body, answer(facts(STILL_OFF)).small);
      c = await pressed();
      c.press('later', 2000);
      await c.answers(1500, PAGE);
      assert.deepEqual([c.opens, c.card.current()], [[], null], 'sent away: it opens nothing and does not come back');
    });

    it('"The printer is back." is no line for a card that says it is not connected', async () => {
      const c = await pressed();
      await c.answers(20000, { ok: true, say: SAY.fixed, page: '', card: '' });
      assert.equal(c.card.current().body, 'Turn it on, then press Fix it.');
      c.look({}, 25000);
      assert.equal(c.card.current(), null);
    });

    it('is forgotten when main.js says that its question was answered', async () => {
      const BLOCKED = { server: { state: 'port taken', gaveUp: 'no' } };
      const c = await pressed(BLOCKED);
      await c.answers(900, { ok: false, say: SAY.inTheWay });
      assert.deepEqual([c.card.current().body, c.opens], [SAY.inTheWay, []]);
      c.card.forget();
      assert.equal(c.card.evaluate().body, answer(facts(BLOCKED)).small);
    });

    it('a card whose button changes is drawn again', async () => {
      const c = await pressed();
      const { sent } = c.made[0];
      const before = sent.length;
      await c.answers(40000, { ok: false, say: '', page: 'owner', card: '' });
      assert.equal(sent.length, before + 1);
      assert.deepEqual(drawn(c), ['The label printer is not connected.', 'Turn it on, then press Fix it.', 'Show me']);
    });
  });

  it('"Not now" takes the card away and keeps it away', () => {
    const c = makeCard();
    c.card.evaluate(); c.at(HOLD_MS); c.card.evaluate();
    const w = c.made[0];
    w.ipcHandlers['corner:press']({ sender: w.webContents }, 'later');
    assert.equal(w.destroyed, true);
    c.at(HOLD_MS + 10 * MIN); c.card.evaluate();
    assert.equal(c.made.length, 1);
    c.at(HOLD_MS + 16 * MIN); c.card.evaluate();
    assert.equal(c.made.length, 2);
  });

  it('the update card\'s button opens the window, not an action', () => {
    const c = makeCard();
    c.set({ answer: answer(facts({})), updatedAt: NOW - 1000 });
    c.card.evaluate();
    const w = c.made[0];
    w.ipcHandlers['corner:press']({ sender: w.webContents }, 'main');
    assert.equal(c.opened(), 1);
    assert.deepEqual(c.opens, [['home', '']]);
    assert.deepEqual(c.acts, []);
  });
});

describe('the words of the card that are its own', () => {
  const strings = (o) => (typeof o === 'string' ? [o] : Object.values(o).flatMap(strings));
  const own = strings(CARD_WORDS).filter(Boolean);
  it('are plain, short and calm, like the words of answer.js', () => {
    assert.ok(own.length >= 4);
    for (const line of own) {
      assert.doesNotMatch(line, /[\u2013\u2014]| - |!|\u2026|\.\.\./, line);
      assert.doesNotMatch(line, /\b(server|log|queue|sync|error|failed|offline|station|window)\b/i, line);
      assert.ok(line.split(/\s+/).length <= 8, line);
    }
  });
  it('say nothing that is true on one computer and not another (a laptop that only prints has no TV)', () => {
    assert.equal(CARD_WORDS.updated.small, '');
    for (const line of own) assert.doesNotMatch(line, /\bTV\b|printer/i, line);
  });
  it('hold every word the card page shows that the answer does not (Close is one)', () => {
    assert.equal(CARD_WORDS.close, 'Close');
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'corner-card.js'), 'utf8');
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\/\/.*$/gm, '');
    const quoted = [...code.matchAll(/'([^'\n]*)'/g)].map((m) => m[1]).filter((t) => /^[A-Z][a-z]+( [a-z]+)*\.?$/.test(t) && t.includes(' ') || /^(Close|Show me|Not now)$/.test(t));
    assert.deepEqual(quoted.filter((t) => !/^(Close|Show me|Not now|KVBC Awana was updated\.)$/.test(t)), []);
    // The three words are in the table, not strewn about the code below it.
    assert.equal(quoted.filter((t) => /^(Close|Show me|Not now)$/.test(t)).length, 3);
  });
});

describe('the small card\'s page', () => {
  const dir = path.join(__dirname, '..', 'static');
  const html = fs.readFileSync(path.join(dir, 'card.html'), 'utf8');
  it('has no inline script, loads only its own files, and is in the installer', () => {
    assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)/);
    assert.match(html, /script-src file:/);
    assert.doesNotMatch(html, /unsafe-inline/);
    assert.ok(fs.existsSync(path.join(dir, 'card.js')) && fs.existsSync(path.join(dir, 'card.css')) && fs.existsSync(path.join(dir, 'corner-preload.cjs')));
    const pkg = require('../package.json');
    assert.ok(pkg.build.files.includes('static/**'));
  });
  it('carries no words of its own except through the card it is given', () => {
    const js = fs.readFileSync(path.join(dir, 'card.js'), 'utf8');
    assert.doesNotMatch(js, /printer is|Fix it|Sign in|Start printing|Not now/);
  });
});
