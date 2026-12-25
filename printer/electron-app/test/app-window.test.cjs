'use strict';
// The one window (src/app-window.js) on a stand-in Electron: one window, the right page, locked, seen or
// not, and its place. What only a real Electron can show (the title bar, the keys) was tried in the harness.
const { describe, it, mock } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { decide, emptyMemory, HOLD_MS } = require('../src/corner-card');

const PAGE = path.resolve('/app/static/window/index.html');
const PAGE_URL = pathToFileURL(PAGE).href;
const DESK = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const TV = { id: 2, workArea: { x: 1920, y: 0, width: 1920, height: 1080 } };

function load(o = {}) {
  const dir = o.dir || fs.mkdtempSync(path.join(os.tmpdir(), 'app-window-'));
  const wins = [];
  const handlers = new Map();
  const ons = new Map();
  class Emitter {
    constructor() { this.on_ = {}; }
    on(n, f) { (this.on_[n] ||= []).push(f); return this; }
    once(n, f) { return this.on(n, f); }
    emit(n, ...a) { for (const f of this.on_[n] || []) f(...a); }
  }
  class FakeWin extends Emitter {
    constructor(opts) {
      super();
      Object.assign(this, { opts, gone: false, visible: false, minimized: false, focused: false, did: [], bounds: { x: opts.x, y: opts.y, width: opts.width + (o.grows || 0), height: opts.height + (o.grows || 0) } });
      this.webContents = Object.assign(new Emitter(), {
        sent: [],
        setWindowOpenHandler: (f) => { this.openHandler = f; },
        send: (ch, v) => { this.webContents.sent.push([ch, v]); },
      });
      wins.push(this);
    }
    isDestroyed() { return this.gone; } isVisible() { return this.visible; } isMinimized() { return this.minimized; } isFocused() { return this.focused; } isMaximized() { return Boolean(this.max); }
    show() { const was = this.visible; this.visible = true; this.did.push('show'); if (!was) this.emit('show'); }
    focus() { this.focused = true; } moveTop() { this.did.push('top'); } maximize() { this.max = true; }
    minimize() { this.minimized = true; this.emit('minimize'); } restore() { this.minimized = false; this.emit('restore'); }
    setMenu(m) { this.menu = m; } getNormalBounds() { return this.bounds; }
    loadFile(f) { this.file = f; return Promise.resolve(); }
    close() { this.emit('close'); this.destroy(); }
    destroy() { if (this.gone) return; this.gone = true; this.visible = false; this.emit('closed'); }
  }
  const own = {};
  const electron = {
    BrowserWindow: FakeWin,
    ipcMain: { handle: (n, f) => handlers.set(n, f), on: (n, f) => ons.set(n, f) },
    screen: { getAllDisplays: () => o.displays || [DESK, TV], getPrimaryDisplay: () => (o.displays || [DESK])[0] },
    session: { fromPartition: (name) => { own.name = name; return { setPermissionRequestHandler: (f) => { own.ask = f; }, setPermissionCheckHandler: (f) => { own.check = f; } }; } },
  };
  const orig = Module._load;
  Module._load = function (req, ...rest) { return req === 'electron' ? electron : orig.call(this, req, ...rest); };
  const file = path.join(__dirname, '..', 'src', 'app-window.js');
  delete require.cache[file];
  let mod;
  try { mod = require(file); } finally { Module._load = orig; }
  const pc = { mod, dir, wins, own, handlers, ons, log: [], events: [], reads: 0, asked: [], state: 'Ready' };
  pc.win = mod.createAppWindow({
    userData: dir, pageFile: PAGE, preload: '/app/static/window/preload.cjs',
    read: () => { pc.reads++; if (pc.readFails) throw new Error('no'); return { answer: pc.state }; },
    broken: () => ({ answer: 'Checking' }),
    act: async (...a) => { pc.asked.push(['act', ...a]); if (pc.actFails) throw new Error('EPERM C:\\Users\\someone'); return { ok: true, say: '', page: '', card: '' }; },
    setup: Object.fromEntries(['state', 'printers', 'signIn', 'identify', 'save', 'finish'].map((k) => [k, async (...a) => { pc.asked.push([k, ...a]); return k; }])),
    owner: async () => 'owner',
    tvMonitor: () => (o.tv === undefined ? null : o.tv),
    opened: () => pc.events.push('opened'), closed: () => pc.events.push('closed'), failed: () => pc.events.push('failed'),
    idleSeconds: () => pc.idle || 0, now: o.now, log: (m) => pc.log.push(m),
  });
  pc.last = () => wins[wins.length - 1];
  pc.event = (over = {}) => ({ sender: pc.last().webContents, senderFrame: { parent: null, url: PAGE_URL, ...over } });
  pc.up = () => { ons.get('window:ready')(pc.event()); pc.last().emit('ready-to-show'); return pc.last(); };
  pc.sent = (ch) => pc.last().webContents.sent.filter(([c]) => c === ch).map(([, v]) => v);
  return pc;
}

describe('one window, on the right page', () => {
  it('comes up only when its page has drawn and has been told what to say', () => {
    const pc = load();
    pc.win.open({ page: 'printer' });
    const w = pc.last();
    w.emit('ready-to-show');
    assert.equal(w.visible, false);
    pc.ons.get('window:ready')(pc.event());
    assert.equal(w.visible, true);
    assert.equal(w.focused, true);
    assert.deepEqual(w.webContents.sent[0], ['window:state', { answer: 'Ready' }]);
    assert.deepEqual(pc.sent('window:page'), [{ page: 'printer', card: '' }]);
  });
  it('a page that never says so does not keep the window away', () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      const pc = load();
      pc.win.open();
      mock.timers.tick(3900);
      assert.equal(pc.last().visible, false);
      mock.timers.tick(200);
      assert.equal(pc.last().visible, true);
    } finally { mock.timers.reset(); }
  });
  it('opened again it is the same window: it comes to the front, and turns only when a page was asked for', () => {
    const pc = load();
    pc.win.open();
    const w = pc.up();
    pc.win.open();
    assert.equal(pc.wins.length, 1);
    assert.deepEqual(pc.sent('window:page'), [{ page: 'home', card: '' }]); // a click on the icon leaves a person where they are
    w.minimize();
    pc.win.open({ page: 'help', card: 'check' });
    assert.equal(w.minimized, false);
    assert.deepEqual(pc.sent('window:page')[1], { page: 'help', card: 'check' });
    w.close();
    pc.win.open();
    assert.equal(pc.wins.length, 2);
    assert.deepEqual(pc.events, ['opened', 'opened', 'opened', 'closed', 'opened']);
  });
  it('a page nobody knows is the home page, and a card goes with Help only', () => {
    const pc = load();
    pc.win.open({ page: '../setup.html', card: 'x' });
    pc.up();
    pc.win.open({ page: 'sign', card: 'x' });
    assert.deepEqual(pc.sent('window:page'), [{ page: 'home', card: '' }, { page: 'sign', card: '' }]);
  });
  it('asked for while it is still loading: no empty window, and the newest page wins', () => {
    const pc = load();
    pc.win.open();
    pc.win.open({ page: 'sign' });
    assert.equal(pc.last().visible, false);
    pc.up();
    assert.deepEqual(pc.sent('window:page'), [{ page: 'sign', card: '' }]);
  });
});

describe('locked', () => {
  it('sandboxed, with no menu, going nowhere, opening nothing and allowed nothing', () => {
    const pc = load();
    pc.win.open();
    const w = pc.last();
    const p = w.opts.webPreferences;
    assert.deepEqual([p.sandbox, p.contextIsolation, p.nodeIntegration, p.partition], [true, true, false, 'kvbc-window']);
    assert.equal(w.menu, null);
    assert.equal(w.opts.title, 'KVBC Awana');
    assert.deepEqual(w.openHandler({ url: 'https://example.com' }), { action: 'deny' });
    for (const event of ['will-navigate', 'will-redirect', 'will-frame-navigate', 'will-attach-webview']) {
      let stopped = false;
      w.webContents.emit(event, { preventDefault: () => { stopped = true; } });
      assert.ok(stopped, event);
    }
    assert.equal(pc.own.name, 'kvbc-window');
    let allowed = null;
    pc.own.ask({}, 'media', (yes) => { allowed = yes; });
    assert.equal(allowed, false);
    assert.equal(pc.own.check(), false);
  });
  it('answers its own top page only', async () => {
    const pc = load();
    pc.win.open();
    pc.up();
    const act = pc.handlers.get('window:act');
    assert.equal((await act(pc.event(), 'look-again')).ok, true);
    for (const bad of [pc.event({ parent: {} }), pc.event({ url: 'https://example.com/' }), pc.event({ url: `${PAGE_URL}/../other.html` }), { ...pc.event(), senderFrame: null }, { ...pc.event(), sender: {} }]) {
      assert.deepEqual(await act(bad, 'look-again'), { ok: false, say: 'That did not work. Try again.', page: '', card: '' });
    }
    assert.equal((await act(pc.event({ url: `${PAGE_URL}#help` }), 'look-again')).ok, true);
    assert.equal(pc.asked.length, 2);
    // Every other way in is behind the same check.
    const n = pc.asked.length;
    for (const [channel, fn] of pc.handlers) await fn({ ...pc.event(), sender: {} }, 'x'); // eslint-disable-line no-unused-vars
    assert.equal(pc.asked.length, n);
    pc.ons.get('window:close')({ ...pc.event(), sender: {} });
    assert.equal(pc.win.isOpen(), true);
    pc.ons.get('window:close')(pc.event());
    assert.equal(pc.win.isOpen(), false);
  });
  it('a fault is a plain sentence; its own text goes to nobody', async () => {
    const pc = load();
    pc.win.open();
    pc.up();
    pc.actFails = true;
    const r = await pc.handlers.get('window:act')(pc.event(), 'look-again');
    assert.deepEqual(r, { ok: false, say: 'That did not work. Try again.', page: '', card: '' });
    assert.ok(!pc.log.join().includes('someone'));
  });
  it('the preload has the contract\'s names and no others, and each has somebody to answer it', () => {
    const preload = fs.readFileSync(path.join(__dirname, '..', 'static', 'window', 'preload.cjs'), 'utf8');
    let bridge = null;
    const calls = [];
    const orig = Module._load;
    Module._load = function (req, ...rest) {
      if (req !== 'electron') return orig.call(this, req, ...rest);
      const note = (how) => (ch, ...a) => { calls.push([how, ch, ...a]); return Promise.resolve(); };
      return { contextBridge: { exposeInMainWorld: (name, api) => { bridge = { name, api }; } }, ipcRenderer: { on: note('on'), send: note('send'), invoke: note('invoke') } };
    };
    try { const m = new Module('preload'); m._compile(preload, 'preload.cjs'); } finally { Module._load = orig; }
    assert.equal(bridge.name, 'kvbc');
    assert.deepEqual(Object.keys(bridge.api), ['ready', 'onState', 'onPage', 'act', 'setup', 'owner', 'close']);
    assert.deepEqual(Object.keys(bridge.api.setup), ['state', 'printers', 'signIn', 'identify', 'save', 'finish']);
    const pc = load();
    for (const f of [...Object.values(bridge.api).filter((x) => typeof x === 'function'), ...Object.values(bridge.api.setup)]) f('a', 'b');
    for (const [how, ch] of calls) assert.ok(how === 'on' ? ['window:state', 'window:page'].includes(ch) : how === 'send' ? pc.ons.has(ch) : pc.handlers.has(ch), `${how} ${ch}`);
    assert.equal(calls.filter(([how]) => how === 'invoke').length, pc.handlers.size);
    assert.ok(!/require\((?!'electron'\))/.test(preload)); // sandboxed: it has nothing else
  });
});

describe('it costs nothing while nobody sees it', () => {
  it('read while it is up; not when minimized, not when closed; and fresh when it is back', () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    let t = 1000;
    const wait = (ms) => { for (let i = 0; i < ms; i += 100) { t += 100; mock.timers.tick(100); } };
    try {
      const pc = load({ now: () => t });
      pc.win.changed();
      wait(10000);
      assert.equal(pc.reads, 0); // no window at all
      pc.win.open();
      const w = pc.up();
      const first = pc.reads;
      wait(4100);
      assert.ok(pc.reads >= first + 2);
      w.minimize();
      const then = pc.reads;
      pc.state = 'Stopped';
      pc.win.changed();
      wait(10000);
      assert.equal(pc.reads, then);
      w.restore();
      assert.deepEqual(pc.sent('window:state').at(-1), { answer: 'Stopped' });
      w.close();
      const closed = pc.reads;
      wait(10000);
      assert.equal(pc.reads, closed);
      assert.equal(pc.win.inFront(), false);
    } finally { mock.timers.reset(); }
  });
  it('left open behind the check-in page it is not in front: then the small card has to say it', () => {
    const pc = load();
    /** Name tags stopped, and the window as it is now: does the small card come after its 30 seconds? */
    const card = () => {
      const input = { prints: true, answer: { id: 'stopped', sentence: 'x', small: '' }, windowSeen: pc.win.inFront(), monitorCount: 1, primaryId: 1, screenUp: false, night: 'club' };
      return Boolean(decide(decide(emptyMemory(), { ...input, now: 0 }).memory, { ...input, now: HOLD_MS }).card);
    };
    assert.equal(card(), true); // no window at all
    pc.win.open();
    const w = pc.up();
    assert.equal(card(), false);
    w.focused = false; // "Open check-in": Chrome lies over it, and Windows still calls it visible
    assert.deepEqual([w.isVisible(), w.isMinimized(), card()], [true, false, true]);
    pc.win.open(); // a click on the icon near the clock
    assert.equal(card(), false);
    w.minimize();
    assert.equal(card(), true);
  });
  it('when the answer cannot be read it says it is checking, also in its first word', () => {
    const pc = load();
    pc.readFails = true;
    pc.win.open();
    pc.up();
    assert.deepEqual(pc.sent('window:state')[0], { answer: 'Checking' });
  });
});

describe('when its page breaks', () => {
  it('a crash opens it again once, on the same page; a second one closes it and says so', () => {
    let t = 100000;
    const pc = load({ now: () => t });
    pc.win.open({ page: 'help', card: 'tv' });
    pc.up().webContents.emit('render-process-gone', {}, { reason: 'crashed' });
    assert.equal(pc.wins.length, 2);
    assert.equal(pc.wins[0].gone, true);
    pc.up();
    assert.deepEqual(pc.sent('window:page'), [{ page: 'help', card: 'tv' }]);
    t += 5000;
    pc.last().webContents.emit('render-process-gone', {}, { reason: 'crashed' });
    assert.equal(pc.wins.length, 2);
    assert.equal(pc.win.isOpen(), false);
    assert.equal(pc.events.filter((e) => e === 'failed').length, 1);
  });
  it('a page that is not there closes it and says so; a load that was only stopped does not', () => {
    const pc = load();
    pc.win.open();
    pc.last().webContents.emit('did-fail-load', {}, -3, '', '', true);
    pc.last().webContents.emit('did-fail-load', {}, -6, '', '', false);
    assert.equal(pc.win.isOpen(), true);
    pc.last().webContents.emit('did-fail-load', {}, -6, '', '', true);
    assert.equal(pc.win.isOpen(), false);
    assert.ok(pc.events.includes('failed'));
  });
});

describe('its place', () => {
  const at = (x, y, width = 920, height = 640) => ({ x, y, width, height });
  it('is kept when it closes and used the next time', () => {
    const pc = load();
    pc.win.open();
    const w = pc.up();
    assert.deepEqual(w.bounds, at(500, 200)); // the middle of the main monitor
    w.bounds = at(40, 60, 1000, 700);
    w.close();
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(pc.dir, 'window.json'), 'utf8')), { ...at(40, 60, 1000, 700), maximized: false });
    pc.win.open();
    assert.deepEqual(pc.last().bounds, at(40, 60, 1000, 700));
    assert.equal(pc.last().opts.useContentSize, undefined); // what was kept is the whole window
    pc.last().max = true;
    pc.last().close();
    pc.win.open();
    assert.equal(pc.last().max, true);
  });
  it('does not grow by the few pixels Windows adds at every opening (seen at 125 and 150 percent)', () => {
    const pc = load({ grows: 4 });
    const kept = () => JSON.parse(fs.readFileSync(path.join(pc.dir, 'window.json'), 'utf8'));
    fs.writeFileSync(path.join(pc.dir, 'window.json'), JSON.stringify({ ...at(120, 60, 960, 600), maximized: false }));
    for (let i = 0; i < 5; i++) { pc.win.open(); pc.up().close(); }
    assert.deepEqual(kept(), { ...at(120, 60, 960, 600), maximized: false });
    pc.win.open();
    pc.up().bounds = at(300, 60, 964, 604); // a person moved it
    pc.last().close();
    assert.deepEqual(kept(), { ...at(300, 60, 964, 604), maximized: false });
  });
  it('a place on a monitor that is gone, off the edge, on the TV, or no place at all is not used', () => {
    const { goodPlace, monitorFor } = load().mod;
    const both = [DESK, TV];
    assert.deepEqual(goodPlace(at(2000, 100), both), at(2000, 100));
    assert.equal(goodPlace(at(2000, 100), [DESK]), null);      // that monitor is gone
    assert.equal(goodPlace(at(2000, 100), both, 2), null);     // the TV screen would lie over it
    assert.deepEqual(goodPlace(at(100, 100), [DESK], 1), at(100, 100)); // one monitor for both: there is no other
    assert.equal(goodPlace(at(-900, 100), both), null);        // nothing left to take hold of
    assert.equal(goodPlace(at(100, -400), both), null);
    assert.equal(goodPlace(at(100, 1030), both), null);
    for (const odd of [null, 'x', {}, { x: '1', y: 1, width: 1, height: 1 }, { x: NaN, y: 1, width: 900, height: 600 }]) assert.equal(goodPlace(odd, both), null);
    assert.deepEqual(goodPlace(at(10, 10, 400, 300), both), at(10, 10, 720, 560));
    assert.deepEqual(goodPlace(at(10, 10, 9000, 9000), both), at(10, 10, 1920, 1040));
    assert.equal(monitorFor(both, DESK, 1).id, 2);
    assert.equal(monitorFor([DESK], DESK, 1).id, 1);
    assert.equal(monitorFor(both, DESK, 2).id, 1);
  });
  it('a small laptop at 150 percent gets a window that fits', () => {
    const small = { id: 1, workArea: { x: 0, y: 0, width: 911, height: 472 } };
    const pc = load({ displays: [small] });
    pc.win.open();
    const { width, height, minWidth, minHeight } = pc.last().opts;
    assert.deepEqual([width, height, minWidth, minHeight], [911, 472, 720, 472]);
  });
  it('a damaged place file is no place', () => {
    const pc = load();
    fs.writeFileSync(path.join(pc.dir, 'window.json'), '{"x":');
    pc.win.open();
    assert.equal(pc.last().bounds.x, 500);
  });
});

describe('a TV screen that opens over it (one monitor)', () => {
  it('the window a person is working in comes back to the front, not one that was forgotten', () => {
    const pc = load();
    pc.win.keepInFront(); // no window: nothing
    pc.win.open();
    const w = pc.up();
    pc.win.keepInFront();
    assert.equal(w.did.at(-1), 'top');
    w.did = [];
    pc.idle = 3600;
    pc.win.keepInFront();
    pc.idle = 0;
    w.focused = false;
    pc.win.keepInFront();
    assert.deepEqual(w.did, []);
  });
});
