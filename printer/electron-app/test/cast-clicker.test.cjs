'use strict';
// Clicker mode (owner 2026-12-02; src/display/cast-clicker.js): while it is on, the church's
// USB clicker drives Cast's Next / Back / Black whichever window has focus (Electron's
// globalShortcut), and NO shortcut is ever left registered: it ends with clicker mode, Cast
// off, the desk window closing or its page going away, the display stopping, the app quitting.
// Only the desk window's own page may turn it on (display.js fromDesk).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createCastClicker, CLICKER_KEYS, CLICKER_IDLE_MS } = require('../src/display/cast-clicker');

const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');

/** A stand-in for Electron's globalShortcut: what is registered, now. `busy` = taken by another program. */
function shortcuts(busy = []) {
  const on = new Map();
  return {
    on,
    register(acc, fn) { if (busy.includes(acc) || on.has(acc)) return false; on.set(acc, fn); return true; },
    unregister(acc) { on.delete(acc); },
    isRegistered: (acc) => on.has(acc),
  };
}

/** A stand-in for the desk window's webContents: what it was sent, and its listeners. */
function page() {
  const listeners = new Map();
  return {
    sent: [],
    destroyed: false,
    send(ch, v) { this.sent.push([ch, v]); },
    on(ev, fn) { listeners.set(ev, fn); },
    removeListener(ev, fn) { if (listeners.get(ev) === fn) listeners.delete(ev); },
    isDestroyed() { return this.destroyed; },
    emit(ev, ...a) { const fn = listeners.get(ev); if (fn) fn(...a); },
    listeners,
  };
}

describe('clicker mode: the keys', () => {
  it('takes PageDown, PageUp, B and "." (never an arrow key) and hands each press to the desk page', () => {
    assert.deepEqual(CLICKER_KEYS.map((k) => [k.accelerator, k.press]), [['PageDown', 'next'], ['PageUp', 'back'], ['B', 'black'], ['.', 'black']]);
    const gs = shortcuts();
    const logs = [];
    const c = createCastClicker({ globalShortcut: gs, log: (...a) => logs.push(a.join(' ')) });
    const desk = page();
    assert.deepEqual(c.start(desk), { ok: true, on: true, keys: ['PageDown', 'PageUp', 'B', '.'], missing: [] });
    assert.equal(c.isOn(), true);
    gs.on.get('PageDown')();
    gs.on.get('PageUp')();
    gs.on.get('B')();
    gs.on.get('.')();
    assert.deepEqual(desk.sent, [['cast:clicker-key', 'next'], ['cast:clicker-key', 'back'], ['cast:clicker-key', 'black'], ['cast:clicker-key', 'black']]);
    for (const k of ['Right', 'Left', 'F5', 'Escape']) assert.equal(gs.isRegistered(k), false, k);
  });

  it('stop gives back exactly the keys it took, any number of times', () => {
    const gs = shortcuts();
    gs.register('Ctrl+Alt+P', () => {}); // someone else's
    const c = createCastClicker({ globalShortcut: gs, log: () => {} });
    const desk = page();
    c.start(desk);
    c.stop('off');
    c.stop('again');
    assert.deepEqual([...gs.on.keys()], ['Ctrl+Alt+P'], 'only its own keys went');
    assert.equal(c.isOn(), false);
    assert.equal(desk.listeners.size, 0, 'its listeners on the page went too');
  });

  it('turning it on twice never registers twice; a key held by another program is skipped, all of them = taken', () => {
    const gs = shortcuts(['B']);
    const c = createCastClicker({ globalShortcut: gs, log: () => {} });
    assert.deepEqual(c.start(page()).keys, ['PageDown', 'PageUp', '.']);
    assert.deepEqual(c.start(page()).keys, ['PageDown', 'PageUp', '.']);
    assert.equal(gs.on.size, 3);
    c.stop();
    const all = shortcuts(['PageDown', 'PageUp']);
    const c2 = createCastClicker({ globalShortcut: all, log: () => {} });
    assert.deepEqual(c2.start(page()), { ok: false, on: false, reason: 'taken' });
    assert.equal(all.on.size, 0, 'a half-taken set is given back');
    assert.deepEqual(createCastClicker({ globalShortcut: undefined, log: () => {} }).start(page()), { ok: false, on: false, reason: 'unavailable' });
  });

  it('the page going away ends it: closed, crashed, or a new page (a same-page change does not)', () => {
    for (const [ev, arg, ends] of [['destroyed', undefined, true], ['render-process-gone', {}, true], ['did-start-navigation', { isMainFrame: true, isSameDocument: false }, true], ['did-start-navigation', { isMainFrame: true, isSameDocument: true }, false], ['did-start-navigation', { isMainFrame: false, isSameDocument: false }, false]]) {
      const gs = shortcuts();
      const c = createCastClicker({ globalShortcut: gs, log: () => {} });
      const desk = page();
      c.start(desk);
      desk.emit(ev, arg);
      assert.equal(gs.on.size === 0, ends, `${ev} ${JSON.stringify(arg)}`);
      c.stop();
    }
    // A press after the page died: nothing sent, the keys given back.
    const gs = shortcuts();
    const c = createCastClicker({ globalShortcut: gs, log: () => {} });
    const desk = page();
    c.start(desk);
    desk.destroyed = true;
    gs.on.get('PageDown')();
    assert.deepEqual(desk.sent, []);
    assert.equal(gs.on.size, 0);
  });
});

describe('clicker mode: the wiring', () => {
  const display = read('src', 'display', 'display.js');
  const desk = read('src', 'display', 'cast-desk.js');
  const preload = read('static', 'display', 'cast-preload.cjs');

  it('only the desk window\'s own page may turn it on (the gate every desk call uses)', () => {
    assert.match(display, /const IPC_HANDLES = \[[^\]]*'cast:clicker'\]/);
    assert.match(display, /function castClickerFor\(event, on\) \{\n\s*if \(!fromDesk\(event\)\) \{ log\('cast clicker: refused'\); return \{ ok: false, on: false, reason: 'refused' \}; \}/);
    assert.match(display, /ipcMain\.handle\('cast:clicker', \(event, on\) => castClickerFor\(event, on\)\);/);
    assert.match(display, /return castClicker\.start\(event\.sender\);/);
  });

  it('never left registered: Cast off, the display stopping, the app quitting, the desk window closing however', () => {
    assert.match(display, /function castOff\(\) \{\n\s*castClicker\.stop\('cast off'\);/);
    assert.match(display, /function stop\(\) \{\n\s*castClicker\.stop\('display stopped'\);/);
    assert.match(display, /function beforeQuit\(\) \{\n\s*closingByApp = true;\n\s*castClicker\.stop\('the app is quitting'\);/);
    assert.match(display, /onClosed: \(\) => castClicker\.stop\('the controls window closed'\),/);
    assert.match(desk, /win\.on\('closed', \(\) => \{ if \(win === me\) win = null; try \{ onClosed\(\); \}/);
    assert.match(desk, /function close\(\) \{\n\s*try \{ onClosed\(\); \}/);
    assert.match(read('main.js'), /app\.on\('before-quit', \(event\) => \{[^]*?display\.beforeQuit\(\);/);
  });

  it('the bridge: clicker(on) and onClicker(fn), only the three presses passed on', () => {
    assert.match(preload, /clicker: \(on\) => ipcRenderer\.invoke\('cast:clicker', on === true\),/);
    assert.match(preload, /ipcRenderer\.on\('cast:clicker-key', \(_event, press\) => \{ if \(press === 'next' \|\| press === 'back' \|\| press === 'black'\) fn\(press\); \}\);/);
  });

  it('the desk window closing calls onClosed (by hand or by the app)', () => {
    const { createCastDesk } = require('../src/display/cast-desk');
    const made = [];
    class W {
      constructor() { this.handlers = {}; this.webContents = { setWindowOpenHandler() {}, on() {} }; this.destroyed = false; made.push(this); }
      on(ev, fn) { this.handlers[ev] = fn; } once() {} loadURL() {} isDestroyed() { return this.destroyed; }
      destroy() { this.destroyed = true; if (this.handlers.closed) this.handlers.closed(); }
    }
    const display = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
    let closed = 0;
    const d = createCastDesk({
      BrowserWindow: W, shell: {}, preload: '/p.cjs', log: () => {}, tvDisplayId: () => 2, onClosed: () => { closed += 1; },
      screen: { getAllDisplays: () => [display, { id: 2, workArea: display.workArea }], getPrimaryDisplay: () => display },
    });
    d.set(true);
    assert.equal(made.length, 1);
    d.set(false);
    assert.ok(closed >= 1, 'Cast off closed it, and said so');
    const before = closed;
    d.set(true);
    made[1].handlers.close({ preventDefault() {} });
    made[1].handlers.closed();
    assert.ok(closed > before, 'closed by hand, and said so');
  });
});

describe('clicker mode: held keys, the tray, and turning itself off (cast-app-6)', () => {
  /** A fake clock: timers run when time is moved. */
  function clock() {
    let now = 0;
    const timers = new Map();
    let n = 0;
    return {
      setTimer: (fn, ms) => { const id = ++n; timers.set(id, { at: now + ms, fn }); return id; },
      clearTimer: (id) => timers.delete(id),
      advance(ms) {
        now += ms;
        for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn(); }
      },
      pending: () => timers.size,
    };
  }

  it('start names the keys another program held; none missing when it got them all', () => {
    const a = createCastClicker({ globalShortcut: shortcuts(['PageUp', 'B']), log: () => {} });
    const r = a.start(page());
    assert.deepEqual(r.missing, ['PageUp', 'B']);
    assert.equal(r.ok, true);
    const b = createCastClicker({ globalShortcut: shortcuts(), log: () => {} });
    assert.deepEqual(b.start(page()).missing, []);
  });

  it('30 minutes with no press: the keys go back and the desk page is told', () => {
    const gs = shortcuts();
    const c = clock();
    const logs = [];
    const k = createCastClicker({ globalShortcut: gs, log: (...a) => logs.push(a.join(' ')), setTimer: c.setTimer, clearTimer: c.clearTimer });
    const desk = page();
    k.start(desk);
    c.advance(CLICKER_IDLE_MS - 1000);
    assert.equal(k.isOn(), true, 'not yet');
    c.advance(2000);
    assert.equal(k.isOn(), false);
    assert.equal(gs.on.size, 0, 'every key given back');
    assert.deepEqual(desk.sent.at(-1), ['cast:clicker-off', 'idle']);
    assert.equal(c.pending(), 0);
  });

  it('every press starts the 30 minutes again, so a talk is never cut off', () => {
    const gs = shortcuts();
    const c = clock();
    const k = createCastClicker({ globalShortcut: gs, log: () => {}, setTimer: c.setTimer, clearTimer: c.clearTimer });
    k.start(page());
    for (let i = 0; i < 6; i += 1) { c.advance(25 * 60 * 1000); gs.on.get('PageDown')(); }
    assert.equal(k.isOn(), true, 'three hours of a talk, a press every 25 minutes');
    c.advance(31 * 60 * 1000);
    assert.equal(k.isOn(), false);
  });

  it('turning it off by hand leaves no timer; a tray stop tells the desk, a desk stop does not', () => {
    const c = clock();
    const k = createCastClicker({ globalShortcut: shortcuts(), log: () => {}, setTimer: c.setTimer, clearTimer: c.clearTimer });
    const desk = page();
    k.start(desk);
    k.stop('turned off at the desk');
    assert.equal(c.pending(), 0);
    assert.deepEqual(desk.sent, []);
    k.start(desk);
    k.stop('turned off from the tray', { tell: 'tray' });
    assert.deepEqual(desk.sent, [['cast:clicker-off', 'tray']]);
  });

  it('every on and off asks the tray to redraw', () => {
    let drawn = 0;
    const k = createCastClicker({ globalShortcut: shortcuts(), log: () => {}, onChange: () => { drawn += 1; } });
    k.start(page());
    assert.equal(drawn, 1);
    k.stop('x');
    assert.equal(drawn, 2);
    k.stop('again');
    assert.equal(drawn, 2, 'nothing changed, nothing redrawn');
  });

  it('the tray item shows only while it is on, and the bridge carries the app\'s "off" to the desk page', () => {
    assert.match(read('src/display/display.js'), /castClicker\.isOn\(\) \? \[\{ label: 'Clicker is on \(click to turn off\)', type: 'checkbox', checked: true, click: \(\) => castClicker\.stop\('turned off from the tray', \{ tell: 'tray' \}\) \}\] : \[\]/);
    assert.match(read('static/display/cast-preload.cjs'), /onClickerOff: \(fn\) => \{[^]*?ipcRenderer\.on\('cast:clicker-off'/);
    assert.match(read('..', '..', 'site', 'cast', 'desk', 'desk.js'), /clickerHost\.onClickerOff\(\(why\) =>/);
  });
});
