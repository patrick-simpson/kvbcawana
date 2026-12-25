'use strict';
// A stand-in Electron for the TV's tests (display-tv.test.cjs): the REAL createDisplay runs
// against windows and pages made of plain objects that remember what was done to them. No
// window opens, nothing goes over the network, no program starts, nothing can reach a printer.
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

const rect = (x, y, width, height) => ({ x, y, width, height });
const LAPTOP = { id: 1, label: 'Laptop', bounds: rect(0, 0, 1920, 1080), workArea: rect(0, 0, 1920, 1040), size: { width: 1920, height: 1080 } };
const TV = { id: 2, label: 'LobbyTV', bounds: rect(1920, 0, 1920, 1080), workArea: rect(1920, 0, 1920, 1080), size: { width: 1920, height: 1080 } };

// Club on Wednesday, November 11 and 18, 2026 (Eastern is UTC-5 then).
const SCHEDULE = { meeting: { day: 3, start: '18:00' }, timezone: 'America/New_York', specialDates: {} };
const FEED = { generatedAt: '2026-11-01T12:00:00Z', events: [{ date: '2026-11-11', kind: 'club' }, { date: '2026-11-18', kind: 'club' }] };
const at = (iso) => Date.parse(`${iso}-05:00`);

/** Anything else of Electron: every call is a harmless no-op. */
function fake() {
  const f = new Proxy(function () {}, {
    get: (_t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => 0 : f),
    apply: () => f,
    construct: () => f,
  });
  return f;
}

class Page extends EventEmitter {
  constructor() {
    super();
    this.url = '';
    this.loads = []; // every address or file asked for, in order
    this.frozen = false; // a stuck page: no question is ever answered
    this.crashed = 0;
    this.session = fake();
    this.arrived = true; // false: the line is so slow that no page is there yet
    this.ended = false;
    this.takesFront = () => {};
    const page = this;
    this.mainFrame = {
      get url() { return page.arrived ? page.url : ''; },
      executeJavaScript: () => (page.frozen || !page.arrived ? new Promise(() => {}) : Promise.resolve(1)),
    };
  }
  /** Electron 44, seen for real: a page loaded where one had ended puts its window in front, with the keyboard. */
  anew() { if (this.ended) { this.ended = false; this.takesFront(); } }
  loadURL(url) { this.url = url; this.loads.push(url); this.anew(); return Promise.resolve(); }
  loadFile(file, how = {}) {
    const q = new URLSearchParams(how.query || {}).toString();
    this.url = `file:///${path.basename(file)}${q ? `?${q}` : ''}`;
    this.loads.push(this.url);
    this.anew();
    return Promise.resolve();
  }
  getURL() { return this.url; }
  getTitle() { return ''; }
  forcefullyCrashRenderer() { this.crashed += 1; this.frozen = false; this.ended = true; this.emit('render-process-gone', {}, { reason: 'killed' }); }
  insertCSS() { return Promise.resolve(''); }
  executeJavaScript() { return Promise.resolve(); }
  setWindowOpenHandler() {}
  send() {}
}

/** @param {{ displays?: any[], primary?: any, state?: object, now: string, fetch?: (url: string) => Promise<any> }} how */
function world(how) {
  const w = { windows: [], displays: how.displays || [LAPTOP, TV], primary: how.primary || LAPTOP, fetched: [], fetch: how.fetch || (() => Promise.reject(new Error('no internet in tests'))) };
  const monitor = new EventEmitter();
  w.opened = []; // addresses sent to the computer's own browser
  w.calm = false; // Windows set to show no animations
  w.answers = new Map(); // what the app answers a page on each channel (ipcMain.handle)
  w.focused = null; // the window of ours that has the keyboard
  let height = 0; // whatever was put in front last is the highest
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.calls = [];
      this.bounds = rect(options.x || 0, options.y || 0, options.width || 800, options.height || 600);
      this.visible = false;
      this.full = false;
      this.dead = false;
      this.enabled = true;
      this.onTop = false;
      this.height = 0;
      this.opacity = 1;
      this.opacities = [];
      this.webContents = new Page();
      this.webContents.takesFront = () => this.takeFront();
      this.contentView = { addChildView() {} };
      w.windows.push(this);
    }
    isDestroyed() { return this.dead; }
    destroy() { if (this.dead) return; this.dead = true; this.visible = false; if (w.focused === this) w.focused = null; this.emit('closed'); }
    static getFocusedWindow() { return w.focused; }
    takeFront() { this.height = ++height; if (w.focused !== this) { w.focused = this; this.emit('focus'); } }
    isVisible() { return this.visible; }
    isMinimized() { return false; }
    isEnabled() { return this.enabled; }
    isFullScreen() { return this.full; }
    getBounds() { return { ...this.bounds }; }
    getContentSize() { return [this.bounds.width, this.bounds.height]; }
    setBounds(b) { this.calls.push('setBounds'); this.bounds = { ...b }; }
    setFullScreen(on) {
      this.calls.push(`setFullScreen ${on}`);
      if (this.full && !on) this.visible = true; // as Electron does on Windows, hidden or not
      this.full = on;
    }
    setAlwaysOnTop(on) { this.onTop = on; if (on) this.height = ++height; }
    isAlwaysOnTop() { return this.onTop; }
    setOpacity(o) { this.opacity = o; this.opacities.push(o); }
    setTitle(title) { this.title = title; }
    show() { this.calls.push('show'); this.visible = true; this.takeFront(); }
    showInactive() { this.calls.push('showInactive'); this.visible = true; this.height = ++height; }
    hide() { this.calls.push('hide'); this.visible = false; }
    focus() { this.calls.push('focus'); this.takeFront(); }
    moveTop() { this.calls.push('moveTop'); this.height = ++height; }
    loadURL(url) { return this.webContents.loadURL(url); }
    loadFile(file, options) { return this.webContents.loadFile(file, options); }
  }
  const lookup = (url) => { w.fetched.push(String(url)); return w.fetch(String(url)); };
  const electron = {
    BrowserWindow,
    WebContentsView: class { constructor() { this.webContents = new Page(); } setBackgroundColor() {} setBounds() {} },
    ipcMain: { handle: (channel, f) => w.answers.set(channel, f), on() {}, removeHandler: (channel) => w.answers.delete(channel), removeAllListeners() {} },
    systemPreferences: { getAnimationSettings: () => ({ prefersReducedMotion: w.calm }) },
    net: { fetch: () => Promise.reject(new Error('no internet in tests')) },
    session: { fromPartition: () => ({ fetch: lookup, on() {}, setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, flushStorageData() {} }) },
    powerMonitor: { on() {}, removeListener() {} },
    powerSaveBlocker: { start: () => 1, stop() {}, isStarted: () => true },
    globalShortcut: fake(), shell: { openExternal: (url) => { w.opened.push(url); return Promise.resolve(); }, openPath() {} }, dialog: fake(),
    screen: {
      getAllDisplays: () => w.displays, getPrimaryDisplay: () => w.primary,
      on: (e, f) => monitor.on(e, f), removeListener: (e, f) => monitor.removeListener(e, f),
    },
  };
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'awana-tv-'));
  const dir = path.join(userData, 'display');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ hoursFrom4pm: true, display: { id: TV.id, label: TV.label, bounds: TV.bounds }, ...how.state }));
  fs.writeFileSync(path.join(dir, 'sources.json'), JSON.stringify({ schedule: SCHEDULE, feed: FEED, fetchedAt: 0 }));

  // Programs it would start (shutdown.exe, PowerShell) are only written down, never started.
  const started = [];
  const program = (cmd, args) => { started.push([cmd, ...(args || [])]); return fake(); };
  const programs = { spawn: program, execFile: program, exec: program };

  const file = require.resolve('../src/display/display.js');
  const real = Module._load;
  Module._load = function (request, ...rest) {
    if (request === 'electron') return electron;
    if (request === 'child_process' || request === 'node:child_process') return programs;
    return real.call(this, request, ...rest);
  };
  for (const loaded of Object.keys(require.cache)) if (loaded.startsWith(path.dirname(file) + path.sep)) delete require.cache[loaded];
  let display;
  try {
    display = require(file).createDisplay({
      userData, staticDir: path.join(__dirname, '..', 'static', 'display'), iconPath: '', isPackaged: false, version: () => '0.0.0', quietStart: true,
      getAutostart: () => false, setAutostart() {}, onChange() {}, ...how.opts,
    });
  } finally { Module._load = real; }

  const isTv = (win) => !/Screen settings|Cast control|monitor|choose|shutting/i.test(win.options.title || '');
  return Object.assign(w, {
    display,
    started,
    /** The TV's window, or undefined when nothing is up. */
    tv: () => w.windows.filter((win) => !win.dead && isTv(win)).at(-1),
    /** What somebody looking at a monitor sees: the window in front there. undefined = the Windows desktop. */
    seen: (on = TV) => w.windows.filter((win) => !win.dead && win.visible && win.bounds.x >= on.bounds.x && win.bounds.x < on.bounds.x + on.bounds.width)
      .sort((a, b) => Number(a.onTop) - Number(b.onTop) || a.height - b.height).at(-1),
    window: (title) => w.windows.filter((win) => !win.dead && String(win.options.title || '').includes(title)).at(-1),
    unplug: () => { w.displays = w.displays.filter((d) => d.id !== TV.id); monitor.emit('display-removed'); },
    plugIn: () => { w.displays = [...w.displays, TV]; monitor.emit('display-added'); },
    saved: () => JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')),
    logText: () => { try { return fs.readFileSync(path.join(dir, 'display.log'), 'utf8'); } catch { return ''; } },
  });
}

module.exports = { LAPTOP, TV, at, world };
