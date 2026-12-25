'use strict';
// The small card (src/corner-card.js): when it shows, which one, that its words are the answer's own,
// and that its window can never take the keyboard.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { answer } = require('../src/answer');
const { nothingKnown } = require('../src/window-facts');
const { decide, hush, create, emptyMemory, HOLD_MS, HUSH_MS, UPDATED_MS, MAX_WIDTH, MAX_HEIGHT } = require('../src/corner-card');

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
  const screen = { getPrimaryDisplay: () => ({ id: 1, workArea: wa }), getAllDisplays: () => [{ id: 1 }] };
  return { made, BrowserWindow, screen };
}

function makeCard(extra = {}) {
  const f = fakes(extra.wa);
  let t = NOW; const acts = []; let opened = 0; let input = { prints: true, answer: answer(facts(OFF)), windowSeen: false, screenUp: false, updatedAt: null };
  const timers = { setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {} };
  const card = create({
    screen: f.screen, BrowserWindow: f.BrowserWindow, read: () => input, act: (n, v) => acts.push([n, v]), open: () => { opened++; },
    staticFile: (n) => 'static/' + n, now: () => t, ...timers,
  });
  return { ...f, card, acts, opened: () => opened, at: (ms) => { t = NOW + ms; }, set: (p) => { input = { ...input, ...p }; } };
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

  it('sits in the bottom right corner of the main monitor, at most 380 x 150, inside its work area', () => {
    for (const wa of [{ x: 0, y: 0, width: 1366, height: 728 }, { x: 0, y: 0, width: 1920, height: 1032 }]) {
      const c = makeCard({ wa });
      c.at(0); c.card.evaluate(); c.at(HOLD_MS); c.card.evaluate();
      const w = c.made[0];
      w.ipcHandlers['corner:size']({ sender: w.webContents }, 400);
      const b = w.bounds;
      assert.ok(b.width <= 380 && b.height <= 150, JSON.stringify(b));
      assert.ok(b.x + b.width <= wa.width && b.y + b.height <= wa.height);
      assert.ok(b.x > wa.width / 2 && b.y > wa.height / 2);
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
    assert.deepEqual(c.acts, []);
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
