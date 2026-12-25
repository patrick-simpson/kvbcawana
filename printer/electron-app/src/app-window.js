// THE window (docs/rules/printer-app.md, "The window"): the one place that says what this computer is doing
// and lets a person do something about it, on a computer that prints, on a TV computer and on one that is
// not set up. It replaced the print server's status window and the setup wizard's own window (13.0.0).
//
// This file owns the window itself: its size and place, its title bar, its lock (its own page and nothing
// else), who may speak to it, and when it is told something. What it shows comes from `read` (facts, answer,
// scene), what a button does from `act`, the setup pages from src/setup-wizard.js. main.js hands those in.
//
//   - One window. open() makes it, or brings the one there is to the front, on the page asked for.
//   - It costs nothing while nobody sees it: src/window-feed.js reads only while it is up and not minimized.
//   - It answers its own top page, and nobody else: not a frame inside it, not another window.
//   - A page that cannot load, or that crashes twice, closes the window and says so (`broken`): never an
//     empty one, and never an old "Ready" left standing.
'use strict';

const { BrowserWindow, ipcMain, screen, session } = require('electron');
const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');
const { createWindowFeed } = require('./window-feed');
const { PAGES } = require('./window-actions');

const SIZE = Object.freeze({ width: 920, height: 640 });
const MIN = Object.freeze({ width: 720, height: 560 });
/** So much of its top edge must be on a monitor, or nobody could take hold of the window. */
const GRIP = Object.freeze({ width: 160, height: 32 });
const PLACE_FILE = 'window.json';
/** Windows' three buttons over the page's own sky. White: every sky of static/window/window.css is dark enough for it. */
const TITLE_BAR = Object.freeze({ color: '#00000000', symbolColor: '#FFFFFF', height: 40 });
const SKY = '#34569A';   // the page's sky on a good night, so nothing flashes white before it has drawn
const SHOW_ANYWAY_MS = 4000;
const CRASH_AGAIN_MS = 60 * 1000;
const NO_ANSWER = Object.freeze({ ok: false, say: 'That did not work. Try again.' });

/** Windows makes a window some pixels bigger than it was asked for: at 150 percent 3 or 4 at every opening. */
const SAME_PLACE = 12;

const whole = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * Where the window goes: its place from last time when that is still on a monitor, and never on the TV's
 * own monitor when there is another. Null: no place worth using, so the middle of `fallback`.
 * @param {any} saved                                what window.json holds
 * @param {Array<{ id: number, workArea: { x: number, y: number, width: number, height: number } }>} displays
 * @param {number | null} [tv]                       the monitor the TV screen is on
 */
function goodPlace(saved, displays, tv = null) {
  if (!saved || typeof saved !== 'object' || ![saved.x, saved.y, saved.width, saved.height].every(whole)) return null;
  const grip = (/** @type {any} */ wa) => {
    const across = Math.min(saved.x + saved.width, wa.x + wa.width) - Math.max(saved.x, wa.x);
    return across >= GRIP.width && saved.y >= wa.y - 8 && saved.y + GRIP.height <= wa.y + wa.height;
  };
  const on = displays.find((d) => grip(d.workArea));
  if (!on || (on.id === tv && displays.length > 1)) return null;
  return {
    x: Math.round(saved.x),
    y: Math.round(saved.y),
    width: Math.round(Math.min(Math.max(saved.width, MIN.width), Math.max(on.workArea.width, MIN.width))),
    height: Math.round(Math.min(Math.max(saved.height, MIN.height), Math.max(on.workArea.height, MIN.height))),
  };
}

/** The monitor a window without a place opens on: the main one, unless that is the TV and there is another. */
function monitorFor(displays, primary, tv = null) {
  return (primary.id === tv && displays.find((d) => d.id !== tv)) || primary;
}

/**
 * @param {{
 *   userData: string, pageFile: string, preload: string, iconPath?: string,
 *   read: () => object, broken: () => object,        { answer, scene, about }, and the same when it cannot be read
 *   act: (name: unknown, value: unknown) => Promise<object>,
 *   setup: any,                                       src/setup-wizard.js createSetup()
 *   owner: () => object | Promise<object>,
 *   tvMonitor?: () => number | null,                  the monitor the TV screen is on, so the window is not put there
 *   opened?: () => void, closed?: () => void, failed?: () => void,
 *   idleSeconds?: () => number, now?: () => number, log?: (m: string) => void,
 * }} deps
 */
function createAppWindow(deps) {
  const log = deps.log || (() => {});
  const now = deps.now || Date.now;
  const placeFile = path.join(deps.userData, PLACE_FILE);
  const ownPage = path.resolve(deps.pageFile).toLowerCase();
  /** @type {BrowserWindow | null} */
  let win = null;
  let ready = false;       // its page has loaded and listens
  let painted = false;     // and there is something to see
  let turnTo = { page: 'home', card: '' };
  let showTimer = null;
  let crashedAt = -Infinity;
  /** @type {any} */
  let cameUpAt = null;     // the place it came up with, and the one that was asked for

  const alive = () => Boolean(win && !win.isDestroyed());
  const isSeen = () => alive() && win.isVisible() && !win.isMinimized();
  /** The one a person has in front of them. Windows calls a window visible also when Chrome lies all over it. */
  const inFront = () => isSeen() && win.isFocused();
  const send = (channel, value) => { if (alive() && ready) win.webContents.send(channel, value); };
  const feed = createWindowFeed({ read: deps.read, broken: deps.broken, send: (s) => send('window:state', s), now, log });

  // ── its place ──
  function readPlace() {
    try { return JSON.parse(fs.readFileSync(placeFile, 'utf8')); } catch { return null; }
  }
  function keepPlace() {
    if (!alive()) return;
    try {
      let at = win.getNormalBounds();
      // Nobody moved it: the place that was asked for is kept, not the one Windows made of it. Else it grew at
      // every opening.
      if (cameUpAt && cameUpAt.asked && ['x', 'y', 'width', 'height'].every((k) => Math.abs(at[k] - cameUpAt.got[k]) <= SAME_PLACE)) at = cameUpAt.asked;
      const place = { ...at, maximized: win.isMaximized() };
      fs.writeFileSync(`${placeFile}.tmp`, JSON.stringify(place));
      fs.renameSync(`${placeFile}.tmp`, placeFile);
    } catch (e) { log(`[window] could not keep its place: ${e && e.code}`); }
  }
  const tv = () => { try { const id = deps.tvMonitor ? deps.tvMonitor() : null; return whole(id) ? id : null; } catch { return null; } };

  // ── showing it ──
  function show() {
    clearTimeout(showTimer);
    showTimer = null;
    if (!alive()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
  /** Up once its page has drawn and has been told what to say, so nobody sees an empty window. */
  function showWhenReady() { if (alive() && ready && painted && !win.isVisible()) show(); }

  function create() {
    const displays = screen.getAllDisplays();
    const saved = readPlace();
    const place = goodPlace(saved, displays, tv());
    const wa = monitorFor(displays, screen.getPrimaryDisplay(), tv()).workArea;
    const width = Math.min(SIZE.width, wa.width);
    const height = Math.min(SIZE.height, wa.height);
    ready = false;
    painted = false;
    const mine = new BrowserWindow({
      ...(place || { x: wa.x + Math.round((wa.width - width) / 2), y: wa.y + Math.round((wa.height - height) / 2), width, height, useContentSize: true }),
      // A small laptop at 150 percent has less room than the window would like.
      minWidth: Math.min(MIN.width, wa.width),
      minHeight: Math.min(MIN.height, wa.height),
      show: false,
      title: 'KVBC Awana',
      icon: deps.iconPath,
      backgroundColor: SKY,
      titleBarStyle: 'hidden',
      titleBarOverlay: { ...TITLE_BAR },
      webPreferences: {
        preload: deps.preload,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: false,
        // A browser profile of its own, in memory: it has nothing to do with the screens' or Cast's.
        partition: 'kvbc-window',
      },
    });
    win = mine;
    cameUpAt = { asked: place, got: mine.getNormalBounds() };
    if (place && saved.maximized === true) mine.maximize();
    // No File menu (its Exit stopped the tags without asking). Copy, paste and select all are the page's own keys.
    mine.setMenu(null);
    mine.on('page-title-updated', (e) => e.preventDefault());

    // Locked to its own page: it goes nowhere, opens nothing, and asks for nothing.
    const wc = mine.webContents;
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    for (const event of ['will-navigate', 'will-redirect', 'will-frame-navigate', 'will-attach-webview']) wc.on(event, (e) => e.preventDefault());

    mine.on('show', () => { if (win === mine && ready) feed.seen(); });
    mine.on('restore', () => { if (win === mine && ready) feed.seen(); });
    mine.on('hide', () => { if (win === mine) feed.unseen(); });
    mine.on('minimize', () => { if (win === mine) feed.unseen(); });
    mine.on('close', () => { if (win === mine) keepPlace(); });
    mine.on('closed', () => {
      if (win !== mine) return;
      win = null;
      ready = false;
      clearTimeout(showTimer);
      feed.unseen();
      if (deps.closed) deps.closed();
    });
    mine.once('ready-to-show', () => { if (win === mine) { painted = true; showWhenReady(); } });
    wc.on('did-fail-load', (_e, code, _text, _url, isMainFrame) => { if (win === mine && isMainFrame && code !== -3) giveUp(`its page did not load (${code})`); });
    wc.on('render-process-gone', (_e, details) => {
      if (win !== mine) return;
      const again = now() - crashedAt > CRASH_AGAIN_MS;
      crashedAt = now();
      log(`[window] its page crashed: ${details && details.reason}`);
      if (!again) { giveUp('its page crashed twice'); return; }
      const page = { ...turnTo };
      mine.destroy();
      open(page);
    });
    showTimer = setTimeout(() => { if (win === mine && !mine.isVisible()) { log('[window] shown before its page was ready'); show(); } }, SHOW_ANYWAY_MS);
    showTimer.unref?.();
    mine.loadFile(deps.pageFile).catch(() => { /* told by did-fail-load */ });
  }

  function giveUp(why) {
    log(`[window] closed: ${why}`);
    if (alive()) win.destroy();
    if (deps.failed) deps.failed();
  }

  /**
   * Bring the window up, on `page` (one of PAGES) with a help card's id if there is one. Without a page: a
   * window that is open stays where the person is, a new one starts at home.
   * @param {{ page?: string, card?: string }} [to]
   */
  function open(to = {}) {
    const page = PAGES.includes(to.page) ? to.page : '';
    const next = { page: page || 'home', card: page === 'help' && typeof to.card === 'string' ? to.card : '' };
    if (deps.opened) deps.opened();
    if (alive()) {
      if (page) { turnTo = next; send('window:page', next); }
      if ((ready && painted) || win.isVisible()) show(); // still loading: it comes up when it can be read
      return;
    }
    turnTo = next;
    create();
  }

  /**
   * Something else came up over it (a TV screen, on a computer with one monitor). The one a person is
   * working in comes back to the front, but not one that was left open and forgotten.
   */
  function keepInFront() {
    if (inFront() && (deps.idleSeconds ? deps.idleSeconds() : 0) < 60) win.moveTop();
  }

  // ── who may speak to it ──
  /** Only this window's own top page. `senderFrame` is null when the page has gone meanwhile. */
  function fromWindow(event) {
    if (!alive() || event.sender !== win.webContents) return false;
    const frame = event.senderFrame;
    if (!frame || frame.parent) return false;
    try { return path.resolve(fileURLToPath(frame.url)).toLowerCase() === ownPage; } catch { return false; }
  }
  /** An answer for the page and nothing else: a fault is a plain sentence, and its own text stays here. */
  function answer(channel, refused, fn) {
    ipcMain.handle(channel, async (event, ...args) => {
      if (!fromWindow(event)) { log(`[security] refused ${channel}: not the window's own page`); return refused; }
      try { return await fn(...args); } catch (e) {
        log(`[window] ${channel} failed: ${(e && (e.code || e.name)) || 'fault'}`);
        return refused;
      }
    });
  }
  answer('window:act', { ...NO_ANSWER, page: '', card: '' }, (name, value) => deps.act(name, value));
  answer('window:setup-state', null, () => deps.setup.state());
  answer('window:setup-printers', [], () => deps.setup.printers());
  answer('window:setup-sign-in', NO_ANSWER, (passphrase) => deps.setup.signIn(passphrase));
  answer('window:setup-identify', false, () => deps.setup.identify());
  answer('window:setup-save', { ...NO_ANSWER, state: null, restarts: false }, (patch) => deps.setup.save(patch));
  answer('window:setup-finish', NO_ANSWER, (choices) => deps.setup.finish(choices));
  answer('window:owner', { rows: [], startWithWindows: 'off', fullReset: '', checkinUrl: '' }, () => deps.owner());
  ipcMain.on('window:ready', (event) => {
    if (!fromWindow(event)) return;
    ready = true;
    let state;
    try { state = deps.read(); } catch { state = deps.broken(); }
    if (isSeen()) feed.seen(); else send('window:state', state);
    send('window:page', turnTo);
    showWhenReady();
  });
  ipcMain.on('window:close', (event) => { if (fromWindow(event)) win.close(); });

  // Nothing the page shows needs the camera, the clipboard's contents, a notice or anything else.
  const own = session && typeof session.fromPartition === 'function' ? session.fromPartition('kvbc-window') : null;
  if (own) {
    own.setPermissionRequestHandler((_wc, _permission, answerTo) => answerTo(false));
    own.setPermissionCheckHandler(() => false);
  }

  return {
    open,
    inFront,
    keepInFront,
    isOpen: alive,
    /** A fact changed (src/window-feed.js: sent only when it is seen and the answer differs). */
    changed: () => feed.changed(),
    close: () => { if (alive()) win.close(); },
  };
}

module.exports = { createAppWindow, goodPlace, monitorFor, SIZE, MIN, TITLE_BAR, PLACE_FILE };
