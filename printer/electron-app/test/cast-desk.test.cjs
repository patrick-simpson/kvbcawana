'use strict';
// The Cast desk (11.0.0, owner 2026-11-09): KVBC Awana's back-of-house "Cast control"
// window (src/display/cast-desk.js), and who may have the computer's sign-in through the
// bridge (screens.js castHostAllowed).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { createCastDesk, deskDisplay, monitorChoices, DESK_URL, DESK_TITLE } = require('../src/display/cast-desk');
const { castHostAllowed } = require('../src/display/screens');
const { waitFor } = require('./expect.cjs');

const D = (id, x) => ({ id, bounds: { x, y: 0, width: 1920, height: 1080 }, workArea: { x, y: 0, width: 1920, height: 1040 } });

describe('which monitor the desk goes on', () => {
  it('none with one monitor; the primary; the next one when the Cast TV is on the primary', () => {
    const a = D(1, 0); const b = D(2, 1920); const c = D(3, 3840);
    assert.equal(deskDisplay([a], a, 1), null);
    assert.equal(deskDisplay([a], a, null), null);
    assert.equal(deskDisplay([], a, null), null);
    assert.equal(deskDisplay([a, b], a, 2), a, 'the TV elsewhere: the primary');
    assert.equal(deskDisplay([a, b], a, 1), b, 'the TV on the primary: the next display');
    assert.equal(deskDisplay([b, a, c], a, 1), b);
    assert.equal(deskDisplay([a, b], b, 2), a);
    assert.equal(deskDisplay([a, b], null, 1), b, 'no primary known: the first, unless the TV is there');
  });
});

/** A stand-in Electron: windows, screen and shell, recording what happens. */
function fakeElectron(displays, primaryId) {
  const made = [];
  class FakeWindow extends EventEmitter {
    constructor(opts) {
      super();
      this.opts = opts;
      this.bounds = { x: opts.x, y: opts.y, width: opts.width, height: opts.height };
      this.destroyed = false; this.maximized = false; this.shown = false; this.url = '';
      this.webContents = new EventEmitter();
      this.webContents.setWindowOpenHandler = (fn) => { this.webContents.openHandler = fn; };
      made.push(this);
    }
    loadURL(u) { this.url = u; this.emit('ready-to-show'); }
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; this.emit('closed'); }
    close() { const e = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }; this.emit('close', e); if (!e.defaultPrevented) this.destroy(); }
    getBounds() { return this.bounds; }
    setBounds(b) { this.bounds = b; }
    maximize() { this.maximized = true; }
    unmaximize() { this.maximized = false; }
    isMaximized() { return this.maximized; }
    show() { this.shown = true; }
  }
  const screen = { list: displays, primary: primaryId, getAllDisplays() { return this.list; }, getPrimaryDisplay() { return this.list.find((d) => d.id === this.primary) || this.list[0]; } };
  const opened = [];
  return { made, screen, BrowserWindow: FakeWindow, shell: { openExternal: (u) => opened.push(u) }, opened };
}

function desk(displays, primaryId, tv) {
  const e = fakeElectron(displays, primaryId);
  const t = { tv };
  const d = createCastDesk({ BrowserWindow: e.BrowserWindow, screen: e.screen, shell: e.shell, preload: '/app/static/display/cast-preload.cjs', log: () => {}, tvDisplayId: () => t.tv });
  return { e, d, t };
}

describe('the desk window', () => {
  it('opens maximized on the right monitor only while Cast is on, with two monitors', () => {
    const { e, d } = desk([D(1, 0), D(2, 1920)], 1, 2);
    d.refresh();
    assert.equal(e.made.length, 0, 'Cast off: nothing');
    d.set(true);
    assert.equal(e.made.length, 1);
    const w = e.made[0];
    assert.equal(w.url, DESK_URL);
    assert.equal(w.opts.title, DESK_TITLE);
    assert.equal(w.bounds.x, 0, 'the primary (the TV is on display 2)');
    assert.ok(w.maximized && w.shown);
    // A normal window: never full screen or topmost, in the taskbar, the standard frame.
    for (const k of ['fullscreen', 'alwaysOnTop', 'skipTaskbar', 'frame', 'kiosk']) assert.equal(w.opts[k], undefined, k);
    // Sandboxed, isolated, the screens' profile, the Cast bridge.
    assert.deepEqual(
      { p: w.opts.webPreferences.partition, c: w.opts.webPreferences.contextIsolation, s: w.opts.webPreferences.sandbox, n: w.opts.webPreferences.nodeIntegration, pre: w.opts.webPreferences.preload },
      { p: 'persist:lobby', c: true, s: true, n: false, pre: '/app/static/display/cast-preload.cjs' },
    );
    d.set(false);
    assert.equal(w.destroyed, true, 'Cast off: closed');
    assert.equal(d.isOpen(), false);
  });

  it('one monitor: the desk opens as a normal window in the middle, not maximized, and Cast off closes it', () => {
    const { e, d } = desk([D(1, 0)], 1, 1);
    d.set(true);
    assert.equal(e.made.length, 1);
    const w = e.made[0];
    assert.equal(w.maximized, false, 'not maximized over the TV page');
    assert.ok(w.shown);
    assert.ok(w.opts.width < 1920 && w.opts.height < 1080, 'smaller than the screen');
    assert.ok(w.opts.x > 0 && w.opts.y > 0, 'in the middle');
    for (const k of ['fullscreen', 'alwaysOnTop', 'skipTaskbar', 'frame', 'kiosk']) assert.equal(w.opts[k], undefined, k);
    d.refresh();
    assert.equal(e.made.length, 1, 'a refresh does not open another or move it');
    assert.equal(d.displayId(), null, 'the Monitors page still has no desk monitor to show');
    d.set(false);
    assert.equal(w.destroyed, true);
  });
  it('the TV unplugged while Cast is on (two monitors become one): an open desk stays; opened then, it is a normal window', () => {
    const { e, d } = desk([D(1, 0), D(2, 1920)], 1, 2);
    e.screen.list.pop();
    d.set(true);
    assert.equal(e.made.length, 1);
    assert.equal(e.made[0].maximized, false);
  });

  it('goes to the next display when the TV is on the primary, and follows display changes', () => {
    const { e, d, t } = desk([D(1, 0), D(2, 1920)], 1, 1);
    d.set(true);
    assert.equal(e.made[0].bounds.x, 1920);
    // The TV moves to display 2: the desk comes back to the primary.
    t.tv = 2;
    d.refresh();
    assert.equal(e.made.length, 1, 'moved, not reopened');
    assert.ok(e.made[0].bounds.x < 1920);
    // A monitor unplugged: one left, the maximized desk is replaced by a normal window; plugged back in, it is maximized again.
    e.screen.list = [D(1, 0)];
    d.refresh();
    assert.equal(e.made[0].destroyed, true);
    assert.equal(e.made.length, 2);
    assert.equal(e.made[1].maximized, false);
    e.screen.list = [D(1, 0), D(2, 1920)];
    d.refresh();
    assert.equal(e.made[1].destroyed, true);
    assert.equal(e.made.length, 3);
    assert.equal(e.made[2].maximized, true);
  });

  it('closed by hand it stays away until Cast is next switched on', () => {
    const { e, d } = desk([D(1, 0), D(2, 1920)], 1, 2);
    d.set(true);
    e.made[0].close();
    assert.equal(d.isOpen(), false);
    d.refresh();
    d.set(true); // still on: not a new switch-on
    assert.equal(e.made.length, 1, 'not reopened while Cast stays on');
    d.set(false);
    d.set(true);
    assert.equal(e.made.length, 2, 'Cast switched on again: back');
  });

  it('stays on its page: anything else opens in the browser', () => {
    const { e, d } = desk([D(1, 0), D(2, 1920)], 1, 2);
    d.set(true);
    const wc = e.made[0].webContents;
    const nav = (url) => { const ev = { prevented: false, preventDefault() { this.prevented = true; } }; wc.emit('will-navigate', ev, url); return ev.prevented; };
    assert.equal(nav('https://cast.kvbchurch.org/desk/?x=1'), false);
    assert.equal(nav('https://cast.kvbchurch.org/screen/'), true);
    assert.equal(nav('https://cast.kvbchurch.org/'), true);
    assert.equal(nav('https://evil.example/desk/'), true);
    assert.deepEqual(wc.openHandler({ url: 'https://youtube.com/x' }), { action: 'deny' });
    assert.ok(e.opened.includes('https://evil.example/desk/'));
    // The page's own title never renames the window.
    const t = { prevented: false, preventDefault() { this.prevented = true; } };
    e.made[0].emit('page-title-updated', t);
    assert.equal(t.prevented, true);
    assert.equal(d.isWindow(wc), true);
    assert.equal(d.isWindow({}), false);
  });
});

describe('the bridge answers the desk window only on the desk page, the TV window only on the TV page', () => {
  it('each window its own folder; never both, never neither; top frame only', () => {
    const tv = { fromCastWindow: true, isTopFrame: true, frameUrl: 'https://cast.kvbchurch.org/screen/' };
    const dk = { fromCastWindow: false, fromDeskWindow: true, isTopFrame: true, frameUrl: 'https://cast.kvbchurch.org/desk/' };
    assert.equal(castHostAllowed(tv), true);
    assert.equal(castHostAllowed(dk), true);
    assert.equal(castHostAllowed({ ...dk, frameUrl: 'https://cast.kvbchurch.org/screen/' }), false, 'the TV page in the desk window');
    assert.equal(castHostAllowed({ ...tv, frameUrl: 'https://cast.kvbchurch.org/desk/' }), false, 'the desk page in the TV window');
    assert.equal(castHostAllowed({ ...dk, frameUrl: 'https://cast.kvbchurch.org/' }), false, 'the presenter page');
    assert.equal(castHostAllowed({ ...dk, isTopFrame: false }), false);
    assert.equal(castHostAllowed({ ...dk, frameUrl: 'https://kvbc-cast.pages.dev/desk/' }), false);
    assert.equal(castHostAllowed({ ...dk, fromCastWindow: true }), false, 'both at once is nonsense');
    assert.equal(castHostAllowed({ ...dk, fromDeskWindow: false }), false, 'neither');
  });
});

// The desk's Monitors page (owner 2026-11-29, 11.7.0): the controls' monitor can be chosen.
describe('cast desk: the chosen monitor (Monitors page)', () => {
  const a = { id: 1, label: 'Booth', size: { width: 1920, height: 1080 } };
  const b = { id: 2, label: 'Lobby TV', size: { width: 3840, height: 2160 } };
  const c = { id: 3, label: '', size: { width: 1280, height: 720 } };
  it('a chosen monitor wins, unless it is gone or it is the TV\'s: then Automatic', () => {
    assert.equal(deskDisplay([a, b, c], a, 2, 3), c, 'chosen and free');
    assert.equal(deskDisplay([a, b, c], a, 2, 2), a, 'chosen is the TV: Automatic (the primary)');
    assert.equal(deskDisplay([a, b, c], a, 2, 9), a, 'chosen is unplugged: Automatic');
    assert.equal(deskDisplay([a, b], a, 1, null), b, 'Automatic as before');
    assert.equal(deskDisplay([a], a, 2, 1), null, 'one monitor: no desk, whatever was chosen');
  });
  it('lists every monitor numbered in Windows order, with the main, the TV and the desk marked', () => {
    const v = monitorChoices({ displays: [a, b, c], primaryId: 1, tvId: 2, chosenDeskId: 3, deskId: 3 });
    assert.deepEqual(v.monitors.map((m) => [m.n, m.id, m.label, m.size, m.primary, m.tv, m.desk]), [
      [1, 1, 'Booth', '1920 x 1080', true, false, false],
      [2, 2, 'Lobby TV', '3840 x 2160', false, true, false],
      [3, 3, '', '1280 x 720', false, false, true],
    ]);
    assert.equal(v.tv, 2);
    assert.equal(v.desk, 3);
  });
  it('reads Automatic when nothing is chosen, the choice is the TV\'s, or it is gone; no TV = null', () => {
    assert.equal(monitorChoices({ displays: [a, b], primaryId: 1, tvId: 2, chosenDeskId: null, deskId: 1 }).desk, 'auto');
    assert.equal(monitorChoices({ displays: [a, b], primaryId: 1, tvId: 2, chosenDeskId: 2, deskId: 1 }).desk, 'auto');
    assert.equal(monitorChoices({ displays: [a, b], primaryId: 1, tvId: 2, chosenDeskId: 7, deskId: 1 }).desk, 'auto');
    assert.equal(monitorChoices({ displays: [a, b], primaryId: 1, tvId: 9, chosenDeskId: null, deskId: 1 }).tv, null);
  });
  it('the app answers the page only from the desk window, and the TV monitor is the screen\'s own', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const display = fs.readFileSync(path.join(__dirname, '..', 'src', 'display', 'display.js'), 'utf8');
    assert.match(display, /const IPC_HANDLES = \[[^\]]*'cast:monitors', 'cast:set-monitors', 'cast:identify'[,\]]/);
    for (const fn of ['castMonitors', 'castSetMonitors', 'castIdentify']) {
      assert.match(display, new RegExp(`function ${fn}\\(event[^)]*\\) \\{\\n\\s*if \\(!fromDesk\\(event\\)\\) return`), `${fn} checks the desk window first`);
    }
    assert.match(display, /fromCastWindow: false,\n\s*fromDeskWindow: castDesk\.isWindow\(event\.sender\) && urls\(\)\.screen\.id === 'cast'/);
    // "Same as the lobby": the TV picture's monitor is state.display, the tray's Choose monitor.
    assert.match(display, /state\.display = rememberDisplay\(d\);\n[^]*?log\('cast: TV picture moved to monitor'/);
    // The controls never land on the TV's monitor.
    assert.match(display, /if \(tv && tv\.id === d\.id\) return \{ ok: false, reason: 'same'/);
    assert.match(display, /if \(desk && desk\.id === d\.id\) state\.deskDisplay = null;/);
  });
});

// Owner 2026-11-29 (11.7.0): "when the controls window is closed that should also disable casting".
describe('cast desk: closing it by hand turns Cast off', () => {
  it('a close by hand calls onClosedByHand once, after the window is gone; the app closing it does not', async () => {
    const e = fakeElectron([D(1, 0), D(2, 1920)], 1);
    let calls = 0;
    let openWhenCalled = null;
    const d = createCastDesk({ BrowserWindow: e.BrowserWindow, screen: e.screen, shell: e.shell, preload: '/p.cjs', log: () => {}, tvDisplayId: () => 2,
      onClosedByHand: () => { calls += 1; openWhenCalled = d.isOpen(); d.set(false); } });
    d.set(true);
    e.made[0].close();
    assert.equal(calls, 0, 'not inside the window\'s own close');
    await waitFor(() => calls === 1, 'the close-by-hand call');
    assert.equal(calls, 1);
    assert.equal(openWhenCalled, false, 'the window is already gone');
    // Cast on again, then the APP closes it (Cast off, a monitor unplugged): no call.
    d.set(true);
    d.set(false);
    d.set(true);
    e.screen.list = [D(1, 0)];
    d.refresh();
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(calls, 1);
  });
  it('display.js wires it to castOff, only while Cast is the screen', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const display = fs.readFileSync(path.join(__dirname, '..', 'src', 'display', 'display.js'), 'utf8');
    assert.match(display, /onClosedByHand: \(\) => \{\n\s*if \(state\.settings\.screen !== 'cast'\) return;\n\s*log\('cast off: controls window closed'\);\n\s*castOff\(\);/);
  });
});

// Owner 2026-11-29 (11.8.0): "Let's add an are you sure prompt".
describe('cast desk: closing it by hand asks first', () => {
  const make = (answer) => {
    const e = fakeElectron([D(1, 0), D(2, 1920)], 1);
    const asked = [];
    let calls = 0;
    const dialog = { showMessageBox: async (win, o) => { asked.push(o); return { response: await answer }; } };
    const d = createCastDesk({ BrowserWindow: e.BrowserWindow, screen: e.screen, shell: e.shell, dialog, preload: '/p.cjs', log: () => {}, tvDisplayId: () => 2,
      onClosedByHand: () => { calls += 1; } });
    d.set(true);
    return { e, d, asked, calls: () => calls };
  };
  it('Keep Cast on: the window stays, Cast stays on', async () => {
    const t = make(1);
    t.e.made[0].close();
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(t.asked.length, 1);
    assert.equal(t.asked[0].message, 'Turn Cast off?');
    assert.deepEqual(t.asked[0].buttons, ['Turn Cast off', 'Keep Cast on']);
    assert.equal(t.asked[0].defaultId, 1, 'the safe answer is the default');
    assert.equal(t.asked[0].cancelId, 1, 'Esc keeps Cast on');
    assert.equal(t.d.isOpen(), true);
    assert.equal(t.calls(), 0);
  });
  it('Turn Cast off: the window closes and Cast goes off', async () => {
    const t = make(0);
    t.e.made[0].close();
    await waitFor(() => t.calls() === 1, 'Cast going off');
    assert.equal(t.d.isOpen(), false);
    assert.equal(t.calls(), 1);
  });
  it('the app closing it never asks', () => {
    const t = make(1);
    t.d.set(false);
    assert.equal(t.asked.length, 0);
  });
  it('the app does not wait for the answer (the name tags go on), and one box is up at a time', async () => {
    let say;
    const t = make(new Promise((r) => { say = r; }));
    t.e.made[0].close();
    t.e.made[0].close();
    assert.equal(t.asked.length, 1);
    assert.equal(t.d.isOpen(), true, 'nothing closes before the answer');
    say(1);
    await new Promise((r) => setTimeout(r, 5));
    t.e.made[0].close();
    assert.equal(t.asked.length, 2, 'asked again the next time');
  });
  it('Cast went off while the box was up: a late yes closes nothing and turns nothing off', async () => {
    let say;
    const t = make(new Promise((r) => { say = r; }));
    t.e.made[0].close();
    t.d.set(false);
    t.d.set(true);
    say(0);
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(t.d.isOpen(), true, 'the new controls stay');
    assert.equal(t.calls(), 0);
  });
});

describe('cast desk: the app quitting or installing an update closes it without asking (IP-20261202-03)', () => {
  const make = () => {
    const e = fakeElectron([D(1, 0), D(2, 1920)], 1);
    const asked = [];
    let calls = 0;
    const dialog = { showMessageBox: async (win, o) => { asked.push(o); return { response: 1 }; } };
    const d = createCastDesk({ BrowserWindow: e.BrowserWindow, screen: e.screen, shell: e.shell, dialog, preload: '/p.cjs', log: () => {}, tvDisplayId: () => 2,
      onClosedByHand: () => { calls += 1; } });
    d.set(true);
    return { e, d, asked, calls: () => calls };
  };
  it('quitting: Windows closing the window brings no box and never turns Cast off', async () => {
    const t = make();
    t.d.quitting(true);
    t.e.made[0].close();
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(t.asked.length, 0, 'no "Turn Cast off?" box holding the app');
    assert.equal(t.d.isOpen(), false, 'the window closes');
    assert.equal(t.calls(), 0, 'not a close by hand: Cast stays the chosen screen');
  });
  it('an install cancelled: closing by hand asks again', async () => {
    const t = make();
    t.d.quitting(true);
    t.d.quitting(false);
    t.e.made[0].close();
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(t.asked.length, 1);
    assert.equal(t.d.isOpen(), true);
  });
  it('display.js marks it in beforeQuit and prepareInstall, and clears it in cancelInstall', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const display = fs.readFileSync(path.join(__dirname, '..', 'src', 'display', 'display.js'), 'utf8');
    const body = (name) => display.slice(display.indexOf(`function ${name}()`), display.indexOf('\n  }\n', display.indexOf(`function ${name}()`)));
    assert.match(body('beforeQuit'), /castDesk\.quitting\(true\);/);
    assert.match(body('prepareInstall'), /^[^]*?\{\n(\s*\/\/[^\n]*\n)*\s*castDesk\.quitting\(true\);\n\s*if \(!running\) return;/, 'before the running check');
    assert.match(body('cancelInstall'), /castDesk\.quitting\(false\);/);
  });
});
