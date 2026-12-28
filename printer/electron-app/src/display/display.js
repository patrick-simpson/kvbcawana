// The display role of KVBC Awana (v9, ROADMAP.md#kvbc-awana-one-app): the sound room app's
// main process (lobby/desktop/main.js, Awana Lobby Display 2.0.0), moved in
// as a module that main.js starts only when this computer's display role is
// on and stops when it is turned off. Its behaviour is the sound room app's
// (CLAUDE.md, "The sound room desktop app"), with three changes:
//
// - The hours are this computer's (settings.hours, default 16:00 to 20:00),
//   not a fixed 5:00 to 8:00 pm (owner, 2026-10-11).
// - The tray, the updater, Start with Windows and the single-instance lock
//   belong to main.js, shared with the print server: this module hands
//   main.js its tray items (menuItems) and asks for a tray refresh (onChange).
//   Updates install the moment they download (the sound room's rule, now the
//   whole app's); prepareInstall() marks the relaunch quiet first.
// - Its files are in userData\display\ (state.json, sources.json,
//   display.log); the browser profile is still `persist:lobby`.
//
// It puts the LIVE screen page (the lobby, the projector or Journey; see
// screens.js) full screen on the remembered monitor on club nights, within the
// hours, and takes it down again. Everything about WHEN lives in the pure
// modules beside this file; this file only wires them to Electron.
'use strict';

const { BrowserWindow, WebContentsView, dialog, globalShortcut, ipcMain, net, powerMonitor, powerSaveBlocker, screen, session, shell, systemPreferences } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const { openExternalIfSafe } = require('../safe-url');
const { clubNightToday, displayWindow, nextClubNight } = require('./clubNight');
const { NO_OVERRIDES, decideVisibility, hide, showNow, tidy } = require('./visibility');
const { findDisplay, rememberDisplay } = require('./displays');
const { CAST_ORIGIN, CHOOSABLE, castHostAllowed, isScreenPage, screenFor, screenUrls } = require('./screens');
const { createSlidesLocal, CONV_ID_RE } = require('./slides-local');
const { createDeckImport } = require('./deck-import');
const { createCastDesk, monitorChoices } = require('./cast-desk');
const { createCastPreview } = require('./cast-preview');
const { createCastClicker } = require('./cast-clicker');
const { hoursMinutes, moveToFourPm, normalizeSettings, offAfterHours, parseTime, settingsForScreen } = require('./settings');
const { shutdownDeadline, shutdownStep } = require('./shutdown');
const { createPenWatch } = require('./pen-watch');
const { createInkClear, HUSH_MS } = require('./ink-clear');
const { previewOpenUntil, PREVIEW_POLL_MS } = require('./classroom-preview');
const { ANSWER_MS, BEAT_MS, createHeartbeat } = require('./heartbeat');
const { AGAIN_MS, leaveAs } = require('./handover');
const { createStage } = require('./stage');

const APP_NAME = 'KVBC Awana';
const SOURCES_EVERY_MS = 60 * 60 * 1000; // re-read the schedule and feed hourly
const RETRY_LOAD_MS = 30 * 1000;
const CURSOR_IDLE_MS = 3000;
const TV_GONE_MS = 15 * 1000; // how long a TV that Windows lost may take to come back
// What the volunteer calls the monitor it goes on, in titles and the tray: one for every screen of screens.js.
const WHERE = { lobby: 'the lobby TV', projector: 'the projector', journey: 'the Journey screen', classroom: 'the downstairs classroom screen', cast: 'the TV for Cast' };
const IPC_HANDLES = ['configure:get', 'configure:set', 'cast:session', 'cast:preview', 'cast:idle', 'cast:slides', 'cast:convert-slides', 'cast:convert-remote', 'cast:import-deck', 'cast:monitors', 'cast:set-monitors', 'cast:identify', 'cast:clicker'];
const IPC_EVENTS = ['card:cancel', 'chooser:choose', 'chooser:cancel', 'configure:choose-monitor', 'configure:reload-screen',
  'configure:reload-settings', 'configure:open-log', 'configure:cancel-shutdown'];

/**
 * @param {{
 *   userData: string, staticDir: string, iconPath: string, isPackaged: boolean, version: () => string,
 *   quietStart: boolean, smoke?: boolean,
 *   getAutostart: () => boolean, setAutostart: (on: boolean) => void,
 *   onChange: () => void,
 *   castSession?: () => string | null,
 *   slidesLocal?: ReturnType<typeof createSlidesLocal>,
 *   deckImport?: ReturnType<typeof createDeckImport>,
 * }} opts
 */
function createDisplay(opts) {
  const DEV = !opts.isPackaged;
  // Development runs may point at a local preview instead (AWANA_LOBBY_SITE)
  // and fake the clock (AWANA_LOBBY_NOW, an ISO time that then runs on); a
  // packaged install ignores both.
  const SITE = (DEV && process.env.AWANA_LOBBY_SITE) || 'https://awana.kvbchurch.org/lobby/';
  const SCHEDULE_URL = new URL('shared/schedule.json', SITE).href;
  const FEED_URL = new URL('calendar-feed.json', SITE).href;
  const CLOCK_OFFSET = (() => {
    const fake = DEV && process.env.AWANA_LOBBY_NOW ? Date.parse(process.env.AWANA_LOBBY_NOW) : NaN;
    return Number.isFinite(fake) ? fake - Date.now() : 0;
  })();
  const now = () => new Date(Date.now() + CLOCK_OFFSET);
  // The release pipeline's install check: open the screen at once whatever the
  // clock says, write what loaded to smoke.json, and touch nothing else.
  const SMOKE = opts.smoke === true;

  /* ── Files in userData\display ───────────────────────────────────── */

  const dir = path.join(opts.userData, 'display');
  const statePath = path.join(dir, 'state.json');
  const sourcesPath = path.join(dir, 'sources.json');
  // The club night whose opening already ended Cast (castEndedFor below): its own small file,
  // because state.json is rewritten by older apps and must not gain fields (KVBC Awana 13).
  const castEndedPath = path.join(dir, 'cast-ended.json');
  const logPath = path.join(dir, 'display.log');
  const staticFile = (name) => path.join(opts.staticDir, name);

  // A file that is not JSON quotes a piece of itself in its error, and on a computer that
  // prints as well the file may be the history: then only the kind of error and the place.
  const errorText = (e) => (e instanceof SyntaxError || e.name === 'SyntaxError'
    ? [e.name, ...String(e.stack || '').split('\n').filter((l) => /^\s+at /.test(l))].join('\n') : e.stack || e.message);
  function log(...parts) {
    const line = `${new Date().toISOString()} ${parts.map((p) => (p instanceof Error ? errorText(p) : typeof p === 'string' ? p : JSON.stringify(p))).join(' ')}\n`;
    try {
      fs.mkdirSync(dir, { recursive: true });
      if (fs.existsSync(logPath) && fs.statSync(logPath).size > 1024 * 1024) fs.renameSync(logPath, `${logPath}.1`);
      fs.appendFileSync(logPath, line);
    } catch { /* logging never breaks the display */ }
    if (DEV) process.stdout.write(`[display] ${line}`);
  }

  function readJson(file, fallback) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
  }

  /** Written to a temp file and renamed, so a power cut never leaves half a file. */
  function writeJson(file, value) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      // Flushed to disk before the rename: a Windows sign-out or power cut right
      // after a Hide/Show must not leave the old choice (or an empty file) behind.
      const fd = fs.openSync(tmp, 'w');
      try {
        fs.writeSync(fd, JSON.stringify(value, null, 2));
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      fs.renameSync(tmp, file);
    } catch (err) { log('write failed', file, err); }
  }

  let state = { display: null, overrides: NO_OVERRIDES, settings: normalizeSettings(null) };
  const saveState = () => writeJson(statePath, state);
  let sources = { schedule: null, feed: null, fetchedAt: 0 };
  const hours = () => hoursMinutes(state.settings.hours);

  // The screen this PC shows, and where it lives. Its window stays inside that
  // screen's folder: awana.kvbchurch.org also serves the other screens and the
  // printer's site.
  const urls = () => screenUrls(SITE, state.settings.screen);
  const pageUrl = () => urls().page;
  const isSitePage = (url) => isScreenPage(url, urls().base);
  const where = () => WHERE[urls().screen.id];

  // The Cast desk (11.0.0, owner 2026-11-09): KVBC Awana's back-of-house "Cast control"
  // window, up only while Cast is on and only with two or more monitors, on the primary
  // one unless the Cast TV is there (cast-desk.js). The TV's monitor is the screen's own.
  const castDesk = createCastDesk({
    BrowserWindow, screen, shell, dialog, log,
    preload: staticFile('cast-preload.cjs'),
    iconPath: opts.iconPath,
    tvDisplayId: () => target().display.id,
    // The desk's Monitors page (11.7.0): its own monitor, or null = Automatic.
    chosenDeskId: () => { const d = findDisplay(screen.getAllDisplays(), state.deskDisplay); return d ? d.id : null; },
    // Closing the controls window by hand turns Cast off, as the tray's checkbox (owner 2026-11-29).
    onClosedByHand: () => {
      if (state.settings.screen !== 'cast') return;
      log('cast off: controls window closed');
      castOff();
    },
    // However it closes, the clicker's keys go back to the computer (owner 2026-12-02).
    onClosed: () => castClicker.stop('the controls window closed'),
  });
  // Clicker mode (owner 2026-12-02, cast-clicker.js): the church's clicker drives Cast's Next /
  // Back / Black whichever window has focus. Never left on: see stop() callers.
  const castClicker = createCastClicker({ globalShortcut, log, onChange: () => updateTray() });

  let running = false;
  // The downstairs classroom's black board: SMART Ink's toolbar coming up (a
  // pen lifted from the tray) is passed to the page (pen-watch.js).
  const penWatch = createPenWatch({
    log,
    onLift: () => {
      if (!lobby || lobby.isDestroyed() || urls().screen.id !== 'classroom' || !isSitePage(lobby.webContents.getURL())) return;
      lobby.webContents.executeJavaScript("window.dispatchEvent(new Event('awana:pen-lifted'))").catch(() => {});
    },
  });
  // The classroom's SMART Ink, cleared 10 s before the opening and on each half
  // hour of club (ink-clear.js); the pen watch is hushed while it restarts.
  const inkClear = createInkClear({ log, onClear: () => penWatch.hush(HUSH_MS) });
  function inkTick() {
    if (SMOKE || urls().screen.id !== 'classroom') return;
    const t = now();
    inkClear.tick(t, { schedule: sources.schedule, timeZone: churchZone(), clubNight: clubNightToday(t, sources), closeMin: hours().closeMin });
  }
  const timers = new Set();
  // The classroom screen's /settings preview (worker/src/routes.md 10.13): while
  // the screen is closed, ask the sync service every PREVIEW_POLL_MS whether a
  // preview waits; one that does opens the screen until it ends.
  let previewUntil = 0;
  let blackDismissed = false; // the classroom's all-day black screen, put away by hand (memory only)
  let previewAsking = false;
  async function checkClassroomPreview() {
    if (!running || previewAsking || urls().screen.id !== 'classroom' || typeof opts.classroomStage !== 'function') return;
    if (lobby && previewUntil <= Date.now()) return; // open by the schedule: the page itself shows a preview
    previewAsking = true;
    try {
      const until = previewOpenUntil(await opts.classroomStage(), Date.now());
      if (until > previewUntil + 1000) {
        previewUntil = until;
        log('classroom preview: the screen opens until', new Date(until).toISOString());
        evaluate();
        later(evaluate, until - Date.now() + 200);
      }
    } catch (err) {
      log('classroom preview check failed', err);
    } finally {
      previewAsking = false;
    }
  }
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };
  const every = (fn, ms) => { const t = setInterval(fn, ms); timers.add(t); return t; };

  /* ── The schedule and the feed ─────────────────────────────────── */

  async function fetchJson(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);
    try {
      const res = await net.fetch(`${url}?t=${Date.now()}`, { signal: ctrl.signal, cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Keeps the last good copy of each file on disk: a church whose internet is
   * down at 5 pm still opens on the right night. A file that fails to load or
   * does not look like itself keeps the copy we had.
   */
  async function refreshSources() {
    const [schedule, feed] = await Promise.allSettled([fetchJson(SCHEDULE_URL), fetchJson(FEED_URL)]);
    if (!running) return;
    let changed = false;
    if (schedule.status === 'fulfilled' && schedule.value && typeof schedule.value === 'object' && schedule.value.meeting) {
      sources.schedule = schedule.value;
      changed = true;
    } else if (schedule.status === 'rejected') log('schedule fetch failed', String(schedule.reason));
    if (feed.status === 'fulfilled' && feed.value && Array.isArray(feed.value.events)) {
      sources.feed = feed.value;
      changed = true;
    } else if (feed.status === 'rejected') log('feed fetch failed', String(feed.reason));
    if (changed) {
      sources.fetchedAt = Date.now();
      writeJson(sourcesPath, sources);
    }
    evaluate(true);
  }

  /* ── The screen's window ────────────────────────────────────────── */

  /** @type {BrowserWindow | null} */
  let lobby = null;
  let blocker = -1;
  let retryTimer = null;
  let closingByApp = false;
  let placedAs = null; // 'fullscreen' | 'windowed'
  let tvWait = null; // running while the TV is gone and its page waits out of sight
  let cardsShown = 0; // how often this window's page had to give way to the card
  let coming = false; // `lobby` is loading out of sight: it goes up once its page has drawn itself
  let pageIs = 'loading'; // loading | ok | failed: the page in `lobby`, for facts()
  // The screen before, still on the TV while the next one loads (13.0.0, handover.js, stage.js).
  // `"handover": false` in state.json, written there by hand, brings back the way until 13:
  // the old screen closes first. The app itself never writes it.
  const stage = createStage({
    later: (fn, ms) => later(fn, ms),
    calm: () => { try { return systemPreferences.getAnimationSettings().prefersReducedMotion; } catch { return false; } },
  });
  const handoverOn = () => state.handover !== false && !SMOKE;
  // "Set up on this screen": the page in a normal window on the booth's main
  // monitor, so the display login, file pickers and Save dialogs are where the
  // volunteer is sitting instead of on the lobby TV. Ends with the showing.
  let setupMode = false;

  /**
   * Where the screen goes: the remembered monitor, full screen. With nothing
   * remembered and only one monitor, that one. Otherwise (the TV is off or
   * unplugged, or nobody has picked yet) a normal window on the main screen,
   * so someone notices; it moves to the TV the moment Windows sees it. A TV that
   * was up a moment ago gets TV_GONE_MS first (place).
   */
  function target() {
    if (setupMode) return { display: screen.getPrimaryDisplay(), fullscreen: false };
    const displays = screen.getAllDisplays();
    const saved = findDisplay(displays, state.display);
    if (saved) return { display: saved, fullscreen: true };
    if (!state.display && displays.length === 1) return { display: displays[0], fullscreen: true };
    return { display: screen.getPrimaryDisplay(), fullscreen: false };
  }

  /** @param {boolean} [focus]  a person asked for it; the scheduled open never steals focus from the booth */
  function place(focus = false) {
    // The next page is still drawing itself, or the old one is just fading away: comeUp puts it
    // in its place. A person who asks for it gets it now. And with the TV gone, the old one
    // must not land on the main monitor.
    if (focus) coming = false;
    if (focus || !target().fullscreen) stage.drop();
    if (!coming && !stage.covering()) putUp(focus);
  }

  function putUp(focus = false) {
    if (!lobby || lobby.isDestroyed()) return;
    const { display, fullscreen } = target();
    // The TV went away under its page (switched off, another input, a loose cable). Often
    // it is back in a second: the page waits out of sight, still running, instead of
    // landing on the check-in page or the Cast controls someone is using. Not when a
    // person asked to see it.
    if (!fullscreen && placedAs === 'fullscreen' && state.display && !setupMode && !focus) {
      if (tvWait) return;
      log('the TV is gone: its page waits');
      lobby.hide();
      tvWait = later(() => { tvWait = null; placedAs = null; place(); castDesk.refresh(); }, TV_GONE_MS);
      updateTray();
      return;
    }
    clearTimeout(tvWait);
    tvWait = null;
    // Asked first: Windows calls a hidden window visible as soon as it leaves full screen.
    const hidden = !lobby.isVisible();
    let moved = false;
    const wa = display.workArea;
    if (fullscreen) {
      const b = display.bounds;
      const current = lobby.getBounds();
      const onIt = lobby.isFullScreen() && current.x === b.x && current.y === b.y && current.width === b.width && current.height === b.height;
      if (!onIt) {
        moved = true;
        if (lobby.isFullScreen()) lobby.setFullScreen(false);
        lobby.setBounds(b);
        lobby.setFullScreen(true);
      }
      // Shown inactive, a fullscreen window is not raised above the TV's own
      // taskbar ("taskbar on all displays"), which would cover the house waves
      // all night: keep it topmost there. Only on a TV that is NOT the main
      // monitor: on a one-screen PC, topmost would lock the volunteer out of
      // every other window.
      lobby.setAlwaysOnTop(screen.getAllDisplays().length > 1 && display.id !== screen.getPrimaryDisplay().id, 'screen-saver');
      stage.keepInFront();
      lobby.setTitle(APP_NAME);
      placedAs = 'fullscreen';
    } else {
      lobby.setAlwaysOnTop(false);
      if (placedAs !== 'windowed') {
        moved = true;
        if (lobby.isFullScreen()) lobby.setFullScreen(false);
        const width = Math.min(1280, Math.round(wa.width * 0.8));
        const height = Math.round(width * 9 / 16);
        lobby.setBounds({ x: wa.x + Math.round((wa.width - width) / 2), y: wa.y + Math.round((wa.height - height) / 2), width, height });
      }
      lobby.setTitle(setupMode
        ? `${APP_NAME}: setting up (choose "Back to ${where()}" in the tray when done)`
        : state.display
          ? `${APP_NAME}: ${where()} is not connected (it will move there when it is)`
          : `${APP_NAME}: choose ${where()} from the tray icon`);
      placedAs = 'windowed';
    }
    if (hidden) {
      if (focus) lobby.show(); else lobby.showInactive();
      stage.keepInFront();
    }
    if (focus) lobby.focus();
    // A screen (re)opened while someone is in Settings, say on switching screens
    // on a one-monitor PC, must not bury the window they are working in. Only then:
    // this runs every minute, and Settings left open jumped in front of the Cast
    // controls each time.
    else if (hidden || moved) {
      if (config && !config.isDestroyed() && config.isVisible()) config.moveTop();
      if (opts.onShown) opts.onShown(); // the app's own window (main.js)
    }
    updateTray();
  }

  const CURSOR_CSS = 'html.lobby-cursor-idle, html.lobby-cursor-idle * { cursor: none !important; }';
  // The mouse lives in the booth: it hides itself over the TV after a few
  // seconds of stillness, and comes back the moment it moves.
  const CURSOR_JS = `(() => {
    if (window.__lobbyCursor) return; window.__lobbyCursor = true;
    const root = document.documentElement; let t = 0;
    const wake = () => { root.classList.remove('lobby-cursor-idle'); clearTimeout(t); t = setTimeout(() => root.classList.add('lobby-cursor-idle'), ${CURSOR_IDLE_MS}); };
    addEventListener('mousemove', wake, true); addEventListener('mousedown', wake, true); wake();
  })();`;

  /** The card that stands in for a page that cannot load (screens.js `card`), until it can. */
  function showOffline(wc, crashed = false) {
    pageIs = 'failed';
    const show = () => { wc.loadFile(staticFile('offline.html'), { query: { card: urls().screen.card } }).catch(() => {}); };
    show();
    // From a window's second failed load on, the card comes up without its words (seen in
    // Electron 44). Loaded once more a moment later, it has them.
    cardsShown += 1;
    if (cardsShown > 1) later(() => { if (cardUp(wc)) show(); }, 1500);
    tryAgainLater(wc, crashed);
  }

  /** The card is what the TV shows: not another screen since, nor "Reload the screen". */
  const cardUp = (wc) => Boolean(lobby) && !lobby.isDestroyed() && lobby.webContents === wc && !isSitePage(wc.getURL());

  /**
   * The next try. The card stays still meanwhile: the address is asked out of sight, and the
   * TV goes to it only once it answers. After three crashes the page is simply loaded: its
   * address was never the trouble, and with no internet it may still open from its saved copy.
   * While the screen before still has the TV the tries come quickly: a page that answers
   * before the card gets the TV (KEEP_MS) goes up as if nothing had happened.
   */
  function tryAgainLater(wc, crashed) {
    clearTimeout(retryTimer);
    const soon = !crashed && coming && stage.working();
    retryTimer = setTimeout(async () => {
      if (!cardUp(wc)) return;
      const go = crashed || await addressAnswers(pageUrl());
      if (!cardUp(wc)) return;
      if (go) lobby.loadURL(pageUrl()); else tryAgainLater(wc, false);
    }, soon ? AGAIN_MS : RETRY_LOAD_MS);
  }

  async function addressAnswers(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);
    try {
      const res = await session.fromPartition('persist:lobby').fetch(url, { signal: ctrl.signal, cache: 'no-store' });
      await res.text();
      return res.ok;
    } catch { return false; } finally { clearTimeout(timer); }
  }

  function openLobby() {
    if (lobby && !lobby.isDestroyed()) { place(); return; }
    // (The screen before still has the TV: the next one takes its place there.)
    if (!stage.covering()) placedAs = null;
    cardsShown = 0;
    pageIs = 'loading';
    lobby = new BrowserWindow({
      show: false,
      title: APP_NAME,
      icon: opts.iconPath,
      backgroundColor: urls().screen.background,
      autoHideMenuBar: true,
      webPreferences: {
        // One persistent profile: the page's own settings (display login,
        // slides) and its offline cache survive every restart.
        partition: 'persist:lobby',
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        autoplayPolicy: 'no-user-gesture-required',
        spellcheck: false,
        // The Cast screen alone (11.0.0): its page on cast.kvbchurch.org asks for this
        // computer's sign-in through one bridge (castSession below). No other screen
        // gets a preload. A screen change closes this window and opens a new one.
        ...(urls().screen.id === 'cast' ? { preload: staticFile('cast-preload.cjs') } : {}),
      },
    });
    pageAlive();
    const wc = lobby.webContents;
    // A window that has given its place to the next screen (stepAside) is only a picture on
    // the TV: nothing its page still does counts.
    const thisWindow = lobby;
    wc.setWindowOpenHandler(({ url }) => {
      openExternalIfSafe(shell, url);
      return { action: 'deny' };
    });
    wc.on('will-navigate', (event, url) => {
      if (lobby !== thisWindow) { event.preventDefault(); return; }
      if (isSitePage(url)) return;
      event.preventDefault();
      openExternalIfSafe(shell, url);
    });
    if (SMOKE) {
      wc.once('did-finish-load', () => later(() => writeJson(path.join(dir, 'smoke.json'), {
        version: opts.version(), url: wc.getURL(), title: wc.getTitle(), fullscreen: lobby?.isFullScreen() ?? false, at: new Date().toISOString(),
      }), 3000));
    }
    wc.on('dom-ready', () => {
      if (!isSitePage(wc.getURL())) return;
      wc.insertCSS(CURSOR_CSS).catch(() => {});
      wc.executeJavaScript(CURSOR_JS).catch(() => {});
    });
    wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
      if (!isMainFrame || code === -3 /* aborted by a newer load */ || lobby !== thisWindow) return;
      log('page failed to load', code, desc, url);
      showOffline(wc);
    });
    // A 404 or 5xx from Pages is a failed load too, never a page to sit on.
    wc.on('did-navigate', (_e, url, code) => {
      if (!isSitePage(url) || lobby !== thisWindow) return; // the card is no page
      if (code >= 400) {
        log('page answered', code, url);
        showOffline(wc);
      } else pageIs = 'ok';
    });
    // A crashed page is reloaded after a short wait, then longer waits; after
    // three crashes in ten minutes the offline card takes the screen and its
    // 30 s retry carries on. A page that HANGS is given 20 s and then ended,
    // which is a crash like any other: a stuck page cannot be loaded over, its
    // old address stays up (seen in Electron 44, 13.0.0).
    const crashes = [];
    const reloadAfterCrash = (why, details) => {
      const t = Date.now();
      while (crashes.length && t - crashes[0] > 10 * 60 * 1000) crashes.shift();
      crashes.push(t);
      log(why, details, `(${crashes.length} in the last 10 minutes)`);
      if (crashes.length >= 3) { giveBackFront(thisWindow); showOffline(wc, true); return; }
      later(() => { if (lobby === thisWindow && !lobby.isDestroyed()) { giveBackFront(thisWindow); lobby.loadURL(pageUrl()); } }, 3000 * crashes.length);
    };
    let hungTimer = null;
    wc.on('render-process-gone', (_e, details) => {
      // The stuck page is gone: never end the fresh one for it.
      clearTimeout(hungTimer);
      hungTimer = null;
      if (lobby !== thisWindow) return;
      pageAlive();
      pageIs = 'loading';
      reloadAfterCrash('page crashed', details);
    });
    wc.on('unresponsive', () => {
      clearTimeout(hungTimer);
      hungTimer = setTimeout(() => {
        hungTimer = null;
        if (lobby === thisWindow && !lobby.isDestroyed()) endPage('page hung for 20 s');
      }, 20_000);
    });
    wc.on('responsive', () => { clearTimeout(hungTimer); hungTimer = null; });
    // The page's own double-click fullscreen can leave the window part of it
    // behind when it ends; put the screen back where it belongs.
    lobby.on('leave-html-full-screen', () => later(place, 50));
    // Closing it by hand (Alt+F4, or the window's X while it is windowed) is
    // the tray's Hide: gone until the next club night.
    lobby.on('close', (event) => {
      if (closingByApp || lobby !== thisWindow) return;
      // The setup window's X means "done setting up", never "hide tonight".
      if (setupMode) {
        event.preventDefault();
        setupMode = false;
        placedAs = null;
        place();
        return;
      }
      state.overrides = hide(state.overrides, currentWindow());
      blackDismissed = true;
      saveState();
      log('closed by hand: hidden until the next club night');
    });
    lobby.on('closed', () => {
      // This window's own timers go with it, even when a newer window already took its place.
      clearTimeout(hungTimer);
      hungTimer = null;
      // A stale 'closed' from a window already replaced (Hide, then Show at
      // once) must not drop the reference to the live one.
      if (lobby !== thisWindow) return;
      clearTimeout(retryTimer);
      lobby = null;
      placedAs = null;
      penWatch.stop();
      updateTray();
    });
    if (handoverOn()) {
      coming = true;
      stage.drawn(lobby).then((inTime) => comeUp(thisWindow, inTime));
    } else {
      lobby.once('ready-to-show', () => place());
      // A page that hangs before its first paint still gets a window.
      later(() => { if (lobby && !lobby.isDestroyed() && !lobby.isVisible()) place(); }, 10_000);
    }
    lobby.loadURL(pageUrl());
    log('screen opened', urls().screen.id);
    if (urls().screen.id === 'classroom' && !SMOKE) penWatch.start();
  }

  /**
   * The page in `win` has drawn itself, or has had its time (`inTime` false: it goes up as it
   * is). It goes up under the screen before, if one still has the TV, which then fades away.
   */
  function comeUp(win, inTime) {
    if (!coming || lobby !== win || win.isDestroyed()) return;
    coming = false;
    if (!inTime) log('the page has not drawn itself yet: shown as it is');
    try { putUp(); } finally { stage.giveWay(win); }
  }

  /**
   * Called right before a page is loaded into a window whose page has ended: Electron then
   * brings that window to the front and gives it the keyboard (seen in Electron 44). On a
   * computer with one monitor that hid the Cast controls behind the TV's page. Whichever
   * window of ours had them gets them back.
   */
  function giveBackFront(win) {
    const had = BrowserWindow.getFocusedWindow();
    if (!had || had === win) return;
    const back = () => { if (!had.isDestroyed() && had.isVisible()) had.focus(); };
    win.once('focus', back);
    later(() => win.removeListener('focus', back), 5000); // from then on it is a person's click
  }

  /**
   * Is the page still alive? Asked every BEAT_MS while a screen is up (heartbeat.js): a
   * page that stops answering is ended, and the crash path above loads it again (three
   * times in ten minutes at most, like any crash).
   */
  const heartbeat = createHeartbeat();
  let question = null; // the one waiting for its answer
  function pageAlive() { question = null; heartbeat.answered(); }
  function endPage(why) {
    log(why);
    lobby.webContents.forcefullyCrashRenderer();
  }
  function askPage() {
    if (!heartbeat.round(Date.now())) return;
    // Not while somebody is at it: setting up, or one of the page's own Windows boxes is
    // open (it locks the window, and the page waits for the answer). The frame is asked,
    // because webContents waits for a page that is still loading; before the first page
    // has arrived (a slow line), or right after a crash, there is nobody to answer.
    let frame = null;
    try {
      if (lobby && !lobby.isDestroyed() && !setupMode && lobby.isEnabled() && lobby.webContents.mainFrame.url) frame = lobby.webContents.mainFrame;
    } catch { /* a page that is gone throws when it is looked at */ }
    if (!frame) { pageAlive(); return; }
    const mine = {};
    question = mine;
    const answer = () => { if (question === mine) pageAlive(); };
    // A refusal is an answer too: the page is just changing.
    try { frame.executeJavaScript('1').then(answer, answer); } catch { answer(); }
    later(() => {
      if (question !== mine || !lobby || lobby.isDestroyed()) return;
      if (heartbeat.miss(urls().screen.id === 'cast')) endPage('page stopped answering');
    }, ANSWER_MS);
  }

  /**
   * Keeps the PC and its screens awake while the screen is up AND all through
   * a club night before the close: a PC switched on at 4:15 and left alone
   * would otherwise be asleep (or its screens off) when the hours begin, and a
   * timer cannot wake a sleeping machine. 'prevent-display-sleep' blocks
   * system sleep too.
   */
  function holdAwake(want) {
    if (want && blocker < 0) blocker = powerSaveBlocker.start('prevent-display-sleep');
    if (!want) stopBlocker();
  }

  function stopBlocker() {
    if (blocker >= 0 && powerSaveBlocker.isStarted(blocker)) powerSaveBlocker.stop(blocker);
    blocker = -1;
  }

  /** What ends with a showing, whether its window closes now or gives way to the next screen's. */
  function endShowing() {
    clearTimeout(retryTimer);
    clearTimeout(tvWait);
    tvWait = null;
    setupMode = false;
    coming = false;
    penWatch.stop();
    // Chromium writes localStorage lazily: commit tonight's login, tally and
    // seen-set before the page goes, so a reboot or power cut loses nothing.
    try { if (lobby) lobby.webContents.session.flushStorageData(); } catch { /* best effort */ }
  }

  /**
   * Another screen was chosen (13.0.0): the one that is up keeps the TV until the next has
   * drawn itself (handover.js leaveAs), where until 13 it closed first and the Windows
   * desktop showed. evaluate() then opens the next one, or closes them both.
   * @param {string} from  the screen that is up
   */
  function stepAside(from) {
    // Changed again before the last choice was up: the screen before it still has the TV.
    const held = coming || !lobby ? stage.held() : null;
    const win = held ? held.win : lobby;
    const next = target();
    const how = leaveAs({
      on: handoverOn(),
      up: win && win.isVisible() && win.isFullScreen() ? win.getBounds() : null,
      target: next.fullscreen ? next.display.bounds : null,
      from: held ? held.id : from,
      to: state.settings.screen,
    });
    if (how === 'cut') { closeLobby(); return; }
    endShowing();
    const old = lobby;
    lobby = null;
    if (!held) stage.hold(win, from);
    else if (old && !old.isDestroyed()) old.destroy(); // it never came up
    if (how === 'dark') stage.darken();
  }

  function closeLobby() {
    stage.drop();
    endShowing();
    if (!lobby || lobby.isDestroyed()) return;
    closingByApp = true;
    try { lobby.destroy(); } finally { closingByApp = false; }
    lobby = null;
    placedAs = null;
    log('screen closed');
  }

  /**
   * The clock closed the screen (13.0.0): it fades away in 0.6 s, where until 13 it was cut
   * off. Closed for everybody else from the first moment on, as in stepAside. A person's Hide
   * is closeLobby, at once; so is anything not filling its monitor, or still loading.
   */
  function fadeLobby() {
    if (stage.leaving()) return; // the clock asked again meanwhile (the calendar on the hour, then the minute)
    if (!handoverOn() || coming || !lobby || lobby.isDestroyed() || !lobby.isVisible() || !lobby.isFullScreen()) { closeLobby(); return; }
    endShowing();
    stage.hold(lobby, state.settings.screen);
    lobby = null;
    placedAs = null;
    log('screen closed');
    stage.leave();
  }

  /* ── The clock ──────────────────────────────────────────────────── */

  const currentWindow = () => displayWindow(now(), sources, hours());
  let lastReason = null;
  // The club night (its dateKey) whose opening already ended a Cast left on from earlier.
  // A Cast switched on by hand during the window is not ended again. Kept in cast-ended.json
  // too, so an update or a restart inside the window does not end that Cast (loadState).
  let castEndedFor = null;
  function markCastEnded(dateKey) {
    if (castEndedFor === dateKey) return;
    castEndedFor = dateKey;
    writeJson(castEndedPath, { dateKey });
  }

  /**
   * The schedule itself has the screen up right now (inside the window and
   * not hidden for it), whatever a manual Show also says. Judged WITHOUT the
   * manual override on purpose: a Show from before the open is still running
   * an hour in, and a second click then must not stretch the showing past the
   * close.
   */
  function scheduledNow(t = now()) {
    const win = displayWindow(t, sources, hours());
    return win.inWindow && state.overrides.hiddenForWindow !== win.windowKey;
  }

  /**
   * "Show it" from a person (the tray, or opening the app again). Already up
   * for club night, it only brings the window back where it belongs.
   */
  function requestShow() {
    if (!running) return;
    const t = now();
    blackDismissed = false; // Cast and the classroom's black, put away and asked for again, are back to stay
    if (state.settings.screen === 'cast') {
      // Cast is up for as long as it is chosen, so it needs no three hours: they outlived it, and the lobby stood on
      // the TV of a Sunday service once Cast was switched off. Any left from before, or a Hide, are let go too.
      if (state.overrides !== NO_OVERRIDES) { state.overrides = NO_OVERRIDES; saveState(); }
    } else if (!scheduledNow(t)) {
      state.overrides = showNow(state.overrides, t.getTime());
      saveState();
    }
    evaluate();
    if (lobby && !lobby.isDestroyed()) place(true);
  }

  /**
   * "Hide until the next club night": whatever is up is put away, the classroom's black too, outside the hours.
   * Not Cast: a visitor would lose their slides and their place. Its own switch ends it, Black blanks the TV.
   */
  function hideScreen() {
    if (!running || state.settings.screen === 'cast') return;
    state.overrides = hide(state.overrides, currentWindow());
    blackDismissed = true;
    saveState();
    evaluate();
  }

  /** "Resume schedule": what a person asked for (Show now, Hide) is let go. */
  function followHours() {
    if (!running) return;
    state.overrides = NO_OVERRIDES;
    saveState();
    evaluate();
  }

  /** "Reload the screen". False when nothing is up. */
  function reloadScreen() {
    if (!running || !lobby || lobby.isDestroyed()) return false;
    lobby.loadURL(pageUrl());
    return true;
  }

  /**
   * The whole rule, re-asked every minute on the minute and after anything changes.
   * @param {boolean} [byClock]  nobody did anything: the minute tick, or the hourly look at the calendar
   */
  function evaluate(byClock = false) {
    if (!running) return;
    const t = now();
    const win = displayWindow(t, sources, hours());
    // Cast left on from earlier in the week must not take over club night (IP-20261111-01):
    // when the club night's window opens and Cast is the chosen screen, turn it off as the
    // tray would. castOff re-runs evaluate with the earlier screen chosen, so stop here.
    if (win.inWindow && state.settings.screen === 'cast' && castEndedFor !== win.dateKey && !SMOKE) {
      markCastEnded(win.dateKey);
      log('cast off: club night');
      castOff();
      return;
    }
    const tidied = tidy(state.overrides, win, t.getTime());
    if (tidied !== state.overrides) { state.overrides = tidied; saveState(); }
    let { visible, reason } = SMOKE ? { visible: true, reason: 'manual' } : decideVisibility(win, state.overrides, t.getTime());
    // A /settings preview on the classroom screen opens it for its minute (classroom-preview.js).
    if (!visible && previewUntil > Date.now() && urls().screen.id === 'classroom') { visible = true; reason = 'preview'; }
    // The downstairs classroom keeps its (black) screen up all day (owner
    // 2026-10-19: "when the screen is not being used the app should launch a
    // black screen"), so the TV never shows the Windows desktop. Closing it
    // by hand (or Hide in the tray) puts it away until the next scheduled window.
    if (win.inWindow) blackDismissed = false;
    if (!visible && reason === 'off' && urls().screen.id === 'classroom' && !blackDismissed && !SMOKE) { visible = true; reason = 'black'; }
    // A screen that is up whenever it is chosen (`always`: Cast), whatever the hours say;
    // closing its window by hand puts it away (like the classroom's black).
    if (!visible && reason === 'off' && urls().screen.always && !blackDismissed && !SMOKE) { visible = true; reason = 'always'; }
    if (reason !== lastReason) { log('state', reason, win.dateKey); lastReason = reason; }
    if (visible) openLobby(); else if (byClock) fadeLobby(); else closeLobby();
    const clubNightAhead = nextClubNight(t, sources, 60, hours()) === win.dateKey && win.minutes < hours().closeMin;
    // A PC asleep at the shutdown time never shuts down: an armed shutdown
    // keeps it awake past the close until its time comes.
    const shutdownAhead = checkShutdown(t, win);
    // The all-day black screen does not keep the PC or its TV awake.
    holdAwake((visible && reason !== 'black') || clubNightAhead || shutdownAhead);
    updateTray();
  }

  let tickTimer = null;
  function scheduleTick() {
    clearTimeout(tickTimer);
    if (!running) return;
    // On the minute (plus a hair), so the open and the close land on time.
    // The next tick is armed BEFORE the rule runs: a throw inside evaluate()
    // must not end the schedule for good.
    const ms = 60_000 - (now().getTime() % 60_000) + 150;
    tickTimer = setTimeout(() => {
      scheduleTick();
      try { evaluate(true); } catch (err) { log('evaluate failed', err); }
    }, ms);
  }

  /* ── The optional club-night shutdown ───────────────────────────── */

  // In memory on purpose (shutdown.js): a restart disarms tonight's.
  let armedFor = null;
  let cancelledFor = null;
  /** @type {{ dateKey: string, deadline: number, timer: NodeJS.Timeout, card: BrowserWindow | null } | null} */
  let warning = null;

  /**
   * Re-asked with the schedule every minute. Starts the two-minute warning
   * when it is due; turning the setting off stops one already running.
   * Returns whether a shutdown is still ahead tonight (to keep the PC awake).
   */
  function checkShutdown(t, win) {
    const { enabled, at } = state.settings.shutdown;
    const atMin = parseTime(at);
    const on = enabled && atMin != null && !SMOKE;
    if (!on) { if (warning) stopWarning('turned off'); return false; }
    const clubNight = clubNightToday(t, sources);
    const step = shutdownStep({ enabled: on, atMin }, { dateKey: win.dateKey, minutes: win.minutes, clubNight, armedFor, cancelledFor });
    if (step === 'arm') armedFor = win.dateKey;
    // Once running, a warning runs to its end (or a Cancel).
    if (step === 'warn' && !warning) startWarning(win.dateKey, shutdownDeadline(t.getTime(), win.minutes, atMin));
    return Boolean(warning) || step === 'arm';
  }

  /** The warning: a small card in the corner of the main monitor, never a dialog. */
  function startWarning(dateKey, deadline) {
    log('shutdown warning', { dateKey, at: new Date(deadline).toISOString() });
    const timer = setTimeout(shutDownNow, Math.max(0, deadline - now().getTime()));
    warning = { dateKey, deadline, timer, card: null };
    const wa = screen.getPrimaryDisplay().workArea;
    const width = 380;
    const height = 96;
    const card = new BrowserWindow({
      x: wa.x + wa.width - width - 20,
      y: wa.y + wa.height - height - 20,
      width, height,
      frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
      alwaysOnTop: true, skipTaskbar: true, show: false, focusable: true, backgroundColor: '#1E2230',
      title: `${APP_NAME}: shutting down`,
      webPreferences: { preload: staticFile('card-preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    warning.card = card;
    card.on('closed', () => { if (warning?.card === card) warning.card = null; });
    card.loadFile(staticFile('shutdown.html'), {
      query: { deadline: String(deadline - CLOCK_OFFSET), at: fmtTime(deadline) },
    });
    // Above a full-screen screen on a one-monitor PC, without taking the focus.
    card.once('ready-to-show', () => { card.setAlwaysOnTop(true, 'screen-saver'); card.showInactive(); });
    updateTray();
  }

  function stopWarning(why) {
    if (!warning) return;
    log('shutdown stopped:', why);
    clearTimeout(warning.timer);
    if (warning.card && !warning.card.isDestroyed()) warning.card.destroy();
    warning = null;
    updateTray();
  }

  /** "Not tonight": the card's Cancel, the tray's, or the window's. Holds for this night only. False when none was coming. */
  function cancelShutdown() {
    if (!warning) return false;
    cancelledFor = warning.dateKey;
    stopWarning('cancelled for tonight');
    return true;
  }

  function shutDownNow() {
    if (!warning) return;
    // A timer that fires long after its time (the PC slept through the
    // countdown after all) is not a warning anyone saw: stand down.
    if (now().getTime() - warning.deadline > 60_000) { stopWarning('missed its time (asleep?)'); return; }
    log('shutting down the PC');
    try { session.fromPartition('persist:lobby').flushStorageData(); } catch { /* best effort */ }
    warning.card?.webContents.send('card:shutting-down');
    if (DEV || process.platform !== 'win32') {
      log('(development run: not shutting down)');
      later(() => stopWarning('development run'), 5000);
      return;
    }
    // No /f: an app holding unsaved work (a sermon file in the booth) gets to
    // ask, rather than lose it.
    execFile('shutdown.exe', ['/s', '/t', '0'], (err) => {
      if (err) { log('shutdown failed', err); stopWarning('shutdown.exe failed'); }
    });
  }

  /* ── Choosing the monitor ──────────────────────────────────────── */

  /** @type {Map<number, { win: BrowserWindow, display: Electron.Display }>} */
  const choosers = new Map();

  function closeChoosers() {
    for (const { win } of choosers.values()) if (!win.isDestroyed()) win.destroy();
    choosers.clear();
  }

  /** One numbered card on every monitor; the one clicked becomes the screen's monitor. */
  function openChooser() {
    if (!running) return;
    closeChoosers();
    const displays = screen.getAllDisplays();
    const savedHere = findDisplay(displays, state.display);
    displays.forEach((display, i) => {
      const wa = display.workArea;
      const width = Math.min(620, wa.width - 40);
      const height = Math.min(420, wa.height - 40);
      const win = new BrowserWindow({
        x: wa.x + Math.round((wa.width - width) / 2),
        y: wa.y + Math.round((wa.height - height) / 2),
        width, height,
        frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
        alwaysOnTop: true, skipTaskbar: true, show: false, backgroundColor: '#FAA41D',
        title: `${APP_NAME}: choose ${where()}`,
        webPreferences: { preload: staticFile('chooser-preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
      });
      const id = win.webContents.id;
      choosers.set(id, { win, display });
      win.on('closed', () => choosers.delete(id));
      win.loadFile(staticFile('chooser.html'), {
        query: {
          n: String(i + 1),
          label: display.label || `Monitor ${i + 1}`,
          size: `${display.size.width} x ${display.size.height}`,
          current: savedHere && savedHere.id === display.id ? '1' : '',
          what: urls().screen.short,
        },
      });
      // Above the topmost screen on the TV.
      win.once('ready-to-show', () => { win.setAlwaysOnTop(true, 'screen-saver'); win.show(); win.moveTop(); });
    });
  }

  function chooseDisplay(display) {
    state.display = rememberDisplay(display);
    saveState();
    log('monitor chosen', state.display);
    closeChoosers();
    place();
    evaluate();
  }

  /* ── The screen it shows ────────────────────────────────────────── */

  // Set by castOff and by showScreen's `keepSettings` (a phone's Send to a TV): the next
  // setScreen puts the screen id in and leaves hours and shutdown alone (the screen is not
  // newly chosen by hand, so its defaults must not apply).
  let keepSettingsOnce = false;

  /** Switches the screen. One that is up is replaced at once, on the same monitor. */
  function setScreen(id) {
    const next = keepSettingsOnce
      ? normalizeSettings({ ...state.settings, screen: screenFor(id).id })
      : settingsForScreen(state.settings, id);
    keepSettingsOnce = false;
    const was = state.settings.screen;
    if (next.screen === was) return;
    const wasUp = Boolean(lobby) || stage.covering();
    state.settings = next;
    saveState();
    log('screen chosen', next.screen);
    // Cast on or off (the tray switch, or another screen chosen while it was up): its desk follows.
    castDesk.set(next.screen === 'cast');
    blackDismissed = false; // a screen chosen by hand comes up (Cast, the classroom's black)
    if (wasUp) stepAside(was);
    evaluate();
    // Here and not in castOff: the Screen menu and the Screen settings window come this way too.
    if (was === 'cast') closeCastRoom();
    loadConfigScreen();
  }

  /**
   * Shows a screen now (Cast's tray switch; a phone's Send to a TV, 12.7.0; it was
   * first the presentation's "Show on the lobby computer", removed in 10.13.0). Another
   * screen is switched as if chosen by hand; the same screen already up is left
   * alone (its page, and the deck opened in it, are not reloaded); the same screen
   * put away (closed by hand, the tray's Hide) comes back. With `keepSettings` (a
   * phone's Send to a TV, weekly review IP-20261216-01) the screen's defaults are NOT
   * applied: a phone never changes this computer's hours or shutdown. Outside those hours
   * a phone's screen comes up for the tray's three hours (Show now), without taking the
   * keyboard: until 13.0.0 the phone said "the TV switches" and nothing came up.
   * @param {string} id
   * @param {{keepSettings?: boolean}} [how]
   */
  function showScreen(id, how = {}) {
    if (!running) loadState();
    // A Hide (or a Show) from the tray is let go, as Resume schedule does: the
    // screen is up whenever it is the chosen screen and nothing hides it.
    if (state.overrides !== NO_OVERRIDES) { state.overrides = NO_OVERRIDES; saveState(); }
    // The classroom (black all day) and Cast are up whatever the hours.
    const { id: next, always } = screenFor(id);
    if (how && how.keepSettings && !currentWindow().inWindow && !always && next !== 'classroom') {
      state.overrides = showNow(NO_OVERRIDES, now().getTime());
      saveState();
    }
    blackDismissed = false;
    if (settingsForScreen(state.settings, id).screen !== state.settings.screen) {
      keepSettingsOnce = Boolean(how && how.keepSettings);
      setScreen(id); return 'switched';
    }
    if (lobby) return 'already';
    log('screen shown from afar', id);
    evaluate();
    return 'shown';
  }

  /**
   * Cast on (the tray switch, owner 2026-11-08): the screen now up is remembered and
   * the Cast screen goes up whatever the hours or a tray Hide said (showScreen).
   */
  function castOn() {
    if (state.settings.screen === 'cast') return;
    state.castReturn = state.settings.screen;
    // Cast switched on by hand inside a club night's window stays on for that night.
    const w = currentWindow();
    if (w.inWindow) markCastEnded(w.dateKey);
    saveState();
    log('cast on (was', state.castReturn, ')');
    showScreen('cast');
    if (opts.onCast) { try { opts.onCast(true); } catch { /* best effort */ } }
  }

  /** Cast off: back to the screen before it (setScreen closes the room). */
  function castOff() {
    castClicker.stop('cast off');
    if (state.settings.screen !== 'cast') return;
    const back = screenBefore();
    log('cast off, back to', back);
    keepSettingsOnce = true;
    setScreen(back);
  }

  /**
   * Cast has gone off, whichever way: main.js closes the room (no code, nothing kept), so the
   * next visitor never gets the last one's slides, nor finds the last one still in charge.
   */
  function closeCastRoom() {
    sweepSlideFolders();
    if (opts.onCast) { try { opts.onCast(false); } catch { /* best effort */ } }
  }

  /**
   * "Clear the TV and show the code" (owner 2026-11-08: "Add a display code button", in
   * the tray too; called "Show Cast code" until 2026-11-29): while Cast is up, main.js
   * resets the room (POST /v1/cast/reset): whatever is up comes down, whoever is
   * connected is let go, the TV shows the SAME code again.
   */
  function castReset() {
    if (state.settings.screen !== 'cast') return;
    log('cast: show the code (room reset)');
    if (opts.onCastReset) { try { opts.onCastReset(); } catch { /* best effort */ } }
  }

  /**
   * The tray's item asks first (owner 2026-11-29), in Windows' own box like the Cast
   * control window's "Turn Cast off?": it takes everything off the TV and lets the
   * presenter go. Only the TV page knows whether anything is up or a presenter is
   * connected, so the app always asks. Cancel is the default and Esc; Cancel changes
   * nothing. Answers true when the room was reset.
   */
  function askCastReset() {
    if (state.settings.screen !== 'cast') return Promise.resolve(false);
    if (!dialog || typeof dialog.showMessageBox !== 'function') { castReset(); return Promise.resolve(true); }
    return Promise.resolve(dialog.showMessageBox({
      type: 'question',
      title: `${APP_NAME}: Cast`,
      message: 'Take everything off the TV and disconnect the presenter?',
      detail: 'The TV shows the Cast code again (the same code), and whoever is presenting is let go.',
      buttons: ['Clear the TV', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    })).then((answer) => {
      if (!answer || answer.response !== 0) { log('cast: clear the TV cancelled'); return false; }
      castReset();
      return true;
    }, () => false);
  }

  /** The Cast control window to the front. False when there is none. */
  function openCastControls() {
    const w = castDesk.window();
    if (!w) return false;
    if (w.isMinimized()) w.restore();
    w.show();
    w.focus();
    return true;
  }

  /**
   * "Disconnect the presenter" (owner 2026-11-08: "an option that you can click on the
   * desktop that lets you disconnect a device"): main.js lets whoever is connected go
   * (POST /v1/cast/kick); what is on the TV stays, and the next person can join.
   */
  function castKick() {
    if (state.settings.screen !== 'cast') return;
    log('cast: disconnect the presenter');
    if (opts.onCastKick) { try { opts.onCastKick(); } catch { /* best effort */ } }
  }

  /** The screen that was up before Cast, and comes back after it. */
  function screenBefore() {
    return typeof state.castReturn === 'string' && state.castReturn !== 'cast' ? state.castReturn : 'lobby';
  }

  /**
   * The TV job is turned on again on a computer that showed Cast when it was turned off. That Cast is over (its
   * room was closed then, stop()): the screen before it is the chosen one again, with the hours as they are, and
   * the setup can choose another. Until 13.0.0 Cast came up by itself, and the setup offered no screen.
   */
  function forgetCast() {
    if (running) return;
    loadState();
    if (state.settings.screen !== 'cast') return;
    state.settings = normalizeSettings({ ...state.settings, screen: screenFor(screenBefore()).id });
    saveState();
  }

  /** New hours apply at once: the screen opens or closes on the next evaluate. */
  function setHours(h) {
    const next = offAfterHours({ ...state.settings, hours: h });
    state.settings = next;
    saveState();
    log('hours', next.hours);
    evaluate();
  }

  /* ── The configurator (Settings, from the tray) ────────────────── */

  // A normal window on the booth's main monitor. Its left column is the
  // display's own settings (static/display/configure.html, a small preload
  // bridge); the rest is the chosen screen's own settings page (its
  // `?configure=1` mode) in the same browser profile, so every change there
  // reaches the live screen through the profile's shared storage, and the
  // screen-side buttons are relayed to it over a BroadcastChannel
  // (CLAUDE.md, "Configure mode"). The screen is never reloaded.

  /** @type {BrowserWindow | null} */
  let config = null;
  /** @type {WebContentsView | null} */
  let configView = null;
  // The left column and the header of configure.html: change both together.
  const CONFIG_HEADER = 64;
  const CONFIG_SIDE = 360;
  let configRetry = null;

  /** The Display settings window's own page (configure.html), never the remote settings view inside it. */
  function fromConfigWindow(event) {
    const frame = event && event.senderFrame;
    return Boolean(config && !config.isDestroyed() && event && event.sender === config.webContents && (!frame || !frame.parent));
  }

  /** The shutdown warning card's own page. */
  function fromShutdownCard(event) {
    return Boolean(warning && warning.card && !warning.card.isDestroyed() && event && event.sender === warning.card.webContents);
  }

  function layoutConfig() {
    if (!config || config.isDestroyed() || !configView) return;
    const [width, height] = config.getContentSize();
    configView.setBounds({ x: CONFIG_SIDE, y: CONFIG_HEADER, width: Math.max(0, width - CONFIG_SIDE), height: Math.max(0, height - CONFIG_HEADER) });
  }

  function loadConfigScreen() {
    if (!configView) return;
    configView.webContents.loadURL(urls().configure).catch(() => {});
  }

  function openConfigurator() {
    if (!running) return;
    if (config && !config.isDestroyed()) {
      if (config.isMinimized()) config.restore();
      config.show();
      config.focus();
      return;
    }
    const wa = screen.getPrimaryDisplay().workArea;
    const width = Math.min(1280, wa.width - 40);
    const height = Math.min(820, wa.height - 40);
    config = new BrowserWindow({
      x: wa.x + Math.round((wa.width - width) / 2),
      y: wa.y + Math.round((wa.height - height) / 2),
      width, height, minWidth: 900, minHeight: 560,
      show: false,
      title: `${APP_NAME}: Screen settings`,
      icon: opts.iconPath,
      backgroundColor: '#F6F4EF',
      autoHideMenuBar: true,
      webPreferences: { preload: staticFile('configure-preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    configView = new WebContentsView({
      webPreferences: { partition: 'persist:lobby', contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
    });
    configView.setBackgroundColor('#F6F4EF');
    config.contentView.addChildView(configView);
    const vc = configView.webContents;
    vc.setWindowOpenHandler(({ url }) => {
      openExternalIfSafe(shell, url);
      return { action: 'deny' };
    });
    vc.on('will-navigate', (event, url) => {
      if (isSitePage(url)) return;
      event.preventDefault();
      openExternalIfSafe(shell, url);
    });
    vc.on('did-fail-load', (_e, code, _desc, url, isMainFrame) => {
      if (!isMainFrame || code === -3) return;
      log('settings page failed to load', code, url);
      vc.loadFile(staticFile('settings-offline.html')).catch(() => {});
      clearTimeout(configRetry);
      configRetry = setTimeout(loadConfigScreen, RETRY_LOAD_MS);
    });
    // The window's own page (configure.html) never goes anywhere else; a link is the browser's job.
    config.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    config.webContents.on('will-navigate', (event) => event.preventDefault());
    config.on('resize', layoutConfig);
    const thisWindow = config;
    config.on('closed', () => {
      clearTimeout(configRetry);
      if (config !== thisWindow) return;
      config = null;
      configView = null;
    });
    config.loadFile(staticFile('configure.html'));
    config.once('ready-to-show', () => { layoutConfig(); config?.show(); });
    layoutConfig();
    loadConfigScreen();
    log('settings opened');
  }

  function configState() {
    const displays = screen.getAllDisplays();
    const saved = findDisplay(displays, state.display);
    return {
      version: opts.version(),
      dev: DEV,
      settings: state.settings,
      screens: CHOOSABLE.map(({ id, name, defaults }) => ({ id, name, ...(defaults ? { hours: defaults.hours } : {}) })),
      monitor: saved ? (saved.label || `${saved.size.width} x ${saved.size.height}`) : null,
      monitors: displays.length,
      where: where(),
      status: statusLine(),
      autostart: opts.getAutostart(),
      warning: warning ? { at: fmtTime(warning.deadline) } : null,
    };
  }

  function pushConfigState() {
    if (config && !config.isDestroyed()) config.webContents.send('configure:state', configState());
  }

  function applyPatch(patch) {
    if (!patch || typeof patch !== 'object') return;
    if (typeof patch.screen === 'string') setScreen(patch.screen);
    if (patch.hours && typeof patch.hours === 'object') setHours({ ...state.settings.hours, ...patch.hours });
    if (patch.shutdown && typeof patch.shutdown === 'object') {
      state.settings = normalizeSettings({ ...state.settings, shutdown: { ...state.settings.shutdown, ...patch.shutdown } });
      saveState();
      log('shutdown settings', state.settings.shutdown);
      evaluate();
    }
    if (typeof patch.autostart === 'boolean') opts.setAutostart(patch.autostart);
  }

  /**
   * The Cast TV page's bridge (static/display/cast-preload.cjs, 11.0.0): this computer's
   * sign-in, the bare session string the page keeps in its own awanaSyncSession.v1 slot
   * on cast.kvbchurch.org. Only for the Cast screen's own window, from its top frame,
   * showing https://cast.kvbchurch.org/screen/ (castHostAllowed); anything else gets null.
   * @param {Electron.IpcMainInvokeEvent} event
   */
  function castSession(event) {
    const frame = event.senderFrame;
    const allowed = castHostAllowed({
      fromCastWindow: Boolean(lobby && !lobby.isDestroyed() && event.sender === lobby.webContents && urls().screen.id === 'cast'),
      fromDeskWindow: castDesk.isWindow(event.sender) && urls().screen.id === 'cast',
      isTopFrame: Boolean(frame && !frame.parent),
      frameUrl: frame ? frame.url : '',
    });
    if (!allowed) { log('cast: sign-in refused to', frame ? frame.url : '(no frame)'); return null; }
    let s = null;
    try { s = opts.castSession ? opts.castSession() : null; } catch { s = null; }
    if (typeof s !== 'string' || !s) { log('cast: no sign-in to hand over'); return null; }
    log('cast: sign-in handed to the Cast page');
    return s;
  }

  /**
   * Cast unused an hour (owner 2026-11-26, the request budget; 11.6.0): the Cast TV page
   * (site/cast/screen/screen.js) asks through its bridge once nothing has been up, nobody
   * connected, the code not shown and the TV not clicked for an hour. Accepted only from
   * the Cast screen's own window, its top frame, on Cast's TV page (castSession's check;
   * never the desk), while Cast is the screen: then Cast goes off exactly as the tray's
   * checkbox does (castOff: back to the screen before it, no screen defaults re-applied).
   * @param {Electron.IpcMainInvokeEvent} event
   */
  function castIdle(event) {
    const frame = event.senderFrame;
    const allowed = castHostAllowed({
      fromCastWindow: Boolean(lobby && !lobby.isDestroyed() && event.sender === lobby.webContents && urls().screen.id === 'cast'),
      fromDeskWindow: false,
      isTopFrame: Boolean(frame && !frame.parent),
      frameUrl: frame ? frame.url : '',
    });
    if (!allowed || state.settings.screen !== 'cast') { log('cast: idle refused to', frame ? frame.url : '(no frame)'); return false; }
    log('cast off: unused an hour');
    castOff();
    return true;
  }

  /**
   * The desk's live TV miniature (cast-preview.js): a small JPEG of the Cast TV window, only
   * for the desk window's top frame on /desk/ while Cast is the screen up; else null.
   */
  const castPreview = createCastPreview({
    now: () => Date.now(),
    capture: async () => {
      if (!lobby || lobby.isDestroyed() || !lobby.isVisible() || lobby.isMinimized()) return null;
      const img = await lobby.webContents.capturePage();
      if (!img || img.isEmpty()) return null;
      const size = img.getSize();
      const small = size.width > 640 ? img.resize({ width: 640, quality: 'good' }) : img;
      return 'data:image/jpeg;base64,' + small.toJPEG(70).toString('base64');
    },
  });
  async function castPreviewFor(event) {
    try {
      const frame = event.senderFrame;
      const allowed = castHostAllowed({
        fromCastWindow: false,
        fromDeskWindow: castDesk.isWindow(event.sender) && urls().screen.id === 'cast',
        isTopFrame: Boolean(frame && !frame.parent),
        frameUrl: frame ? frame.url : '',
      });
      if (!allowed) return null;
      return await castPreview.get();
    } catch { return null; }
  }

  /* ── The desk's Monitors page (owner 2026-11-29, 11.7.0) ──────────────
     "There should be the monitor that the controls live on and the monitor that the
     output lives on ... a settings menu that can help define each." The Cast control
     window lists every monitor (cast:monitors), sets either one (cast:set-monitors) and
     flashes each monitor's number on it (cast:identify). The TV picture's monitor IS the
     screen's own (state.display, the tray's "Choose monitor"): owner, "Same as the lobby".
     The controls' monitor is state.deskDisplay (null = Automatic, cast-desk.js). Answered
     only to the desk window's top frame on /desk/ while Cast is the screen. */

  /** @param {Electron.IpcMainInvokeEvent} event */
  function fromDesk(event) {
    const frame = event.senderFrame;
    return castHostAllowed({
      fromCastWindow: false,
      fromDeskWindow: castDesk.isWindow(event.sender) && urls().screen.id === 'cast',
      isTopFrame: Boolean(frame && !frame.parent),
      frameUrl: frame ? frame.url : '',
    });
  }

  function monitorsNow() {
    const displays = screen.getAllDisplays();
    const tv = findDisplay(displays, state.display);
    const chosen = findDisplay(displays, state.deskDisplay);
    return monitorChoices({
      displays,
      primaryId: screen.getPrimaryDisplay().id,
      tvId: tv ? tv.id : null,
      chosenDeskId: chosen ? chosen.id : null,
      deskId: castDesk.displayId(),
    });
  }

  /** @param {Electron.IpcMainInvokeEvent} event */
  function castMonitors(event) {
    if (!fromDesk(event)) return null;
    return monitorsNow();
  }

  /**
   * @param {Electron.IpcMainInvokeEvent} event
   * @param {{ tv?: unknown, desk?: unknown }} patch tv = a monitor id; desk = a monitor id or 'auto'
   */
  function castSetMonitors(event, patch) {
    if (!fromDesk(event)) return null;
    if (!patch || typeof patch !== 'object') return { ok: false, reason: 'bad', ...monitorsNow() };
    const displays = screen.getAllDisplays();
    const byId = (/** @type {unknown} */ id) => (Number.isInteger(id) ? displays.find((d) => d.id === id) : undefined);
    if (patch.tv !== undefined) {
      const d = byId(patch.tv);
      if (!d) return { ok: false, reason: 'gone', ...monitorsNow() };
      state.display = rememberDisplay(d);
      // The controls never share the TV's monitor: a choice now on it goes back to Automatic.
      const desk = findDisplay(displays, state.deskDisplay);
      if (desk && desk.id === d.id) state.deskDisplay = null;
      log('cast: TV picture moved to monitor', state.display);
    }
    if (patch.desk !== undefined) {
      if (patch.desk === 'auto') {
        state.deskDisplay = null;
        log('cast: controls on the automatic monitor');
      } else {
        const d = byId(patch.desk);
        if (!d) return { ok: false, reason: 'gone', ...monitorsNow() };
        const tv = findDisplay(displays, state.display);
        if (tv && tv.id === d.id) return { ok: false, reason: 'same', ...monitorsNow() };
        state.deskDisplay = rememberDisplay(d);
        log('cast: controls moved to monitor', state.deskDisplay);
      }
    }
    saveState();
    place();
    castDesk.refresh();
    updateTray();
    pushConfigState();
    return { ok: true, ...monitorsNow() };
  }

  /** Each monitor's number, big on it, for IDENTIFY_MS (as Windows' own Identify). */
  const IDENTIFY_MS = 3000;
  /** @type {BrowserWindow[]} */
  let identifiers = [];
  let identifyTimer = null;
  function closeIdentifiers() {
    for (const w of identifiers) if (!w.isDestroyed()) w.destroy();
    identifiers = [];
    if (identifyTimer) { clearTimeout(identifyTimer); identifyTimer = null; }
  }

  /**
   * Clicker mode (owner 2026-12-02): the desk window's page only (fromDesk, while Cast is the
   * screen) turns it on or off; the key presses go back to that page (cast:clicker-key).
   * @param {Electron.IpcMainInvokeEvent} event @param {unknown} on
   */
  function castClickerFor(event, on) {
    if (!fromDesk(event)) { log('cast clicker: refused'); return { ok: false, on: false, reason: 'refused' }; }
    if (on !== true) { castClicker.stop('turned off at the desk'); return { ok: true, on: false }; }
    return castClicker.start(event.sender);
  }

  /** @param {Electron.IpcMainInvokeEvent} event */
  function castIdentify(event) {
    if (!fromDesk(event)) return false;
    closeIdentifiers();
    const { monitors } = monitorsNow();
    const displays = screen.getAllDisplays();
    displays.forEach((display, i) => {
      const m = monitors[i];
      const wa = display.workArea;
      const width = Math.min(440, wa.width - 40);
      const height = Math.min(300, wa.height - 40);
      const win = new BrowserWindow({
        x: wa.x + Math.round((wa.width - width) / 2),
        y: wa.y + Math.round((wa.height - height) / 2),
        width, height,
        frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
        focusable: false, alwaysOnTop: true, skipTaskbar: true, show: false, backgroundColor: '#FAA41D',
        title: `${APP_NAME}: monitor ${i + 1}`,
        webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
      });
      win.setIgnoreMouseEvents(true);
      identifiers.push(win);
      win.loadFile(staticFile('identify.html'), {
        query: {
          n: String(i + 1),
          label: (m && m.label) || `Monitor ${i + 1}`,
          size: `${display.size.width} x ${display.size.height}`,
          role: m && m.tv ? 'TV picture' : m && m.desk ? 'Cast controls' : '',
        },
      });
      win.once('ready-to-show', () => { if (win.isDestroyed()) return; win.setAlwaysOnTop(true, 'screen-saver'); win.showInactive(); });
    });
    identifyTimer = setTimeout(closeIdentifiers, IDENTIFY_MS);
    return true;
  }

  /* ── PowerPoint made into slides on this computer (owner 2026-11-29) ──
     "PowerPoint is installed locally": the desk's own PowerPoint is made here
     (cast:convert-slides, the desk window only, trusted), and a phone's is made here
     first when the Worker rings the TV page (cast:convert-remote, the TV window only;
     the Worker hands it to the cloud on any failure). cast:slides tells both pages
     whether this computer can. slides-local.js does the work, one at a time. */
  const slides = opts.slidesLocal || createSlidesLocal({ log });

  /** @param {Electron.IpcMainInvokeEvent} event */
  function fromCastTv(event) {
    const frame = event.senderFrame;
    return castHostAllowed({
      fromCastWindow: Boolean(lobby && !lobby.isDestroyed() && event.sender === lobby.webContents && urls().screen.id === 'cast'),
      fromDeskWindow: false,
      isTopFrame: Boolean(frame && !frame.parent),
      frameUrl: frame ? frame.url : '',
    });
  }

  /** A presenter's deck left unscrambled in the temp folder by a crash or an update goes (slides-local.js sweepWorkDirs). */
  function sweepSlideFolders() {
    try { if (typeof slides.sweepOld === 'function') slides.sweepOld(); } catch { /* best effort */ }
  }

  /** { local } for the TV page and the desk: can this computer make slides itself? */
  async function castSlides(event) {
    if (!fromCastTv(event) && !fromDesk(event)) return { local: false };
    try { return { local: (await slides.powerPointAvailable()) === true }; } catch { return { local: false }; }
  }

  /** The desk's chosen PowerPoint (.pptx, .ppt, .odp; 40 MB) -> { ok, pdf } | { ok: false, reason }. */
  async function castConvertSlides(event, bytes, name) {
    if (!fromDesk(event)) return { ok: false, reason: 'refused' };
    log('cast: the desk asked for slides made here');
    return slides.convertSlides(bytes, name);
  }

  /* Cast slides (KVBC Awana 12, owner 2026-11-29: "Import as editable slides"): the desk's
     PowerPoint made into a deck of editable text over PowerPoint's own pictures
     (deck-import.js; docs/CAST-SLIDES-FORMAT.md section 6). The desk window only, like
     convertSlides; in slides-local's queue, so one PowerPoint job runs at a time. */
  // An old binary .ppt cannot be checked for links to outside computers, so the desk is
  // asked before it is opened (owner 2026-12-07, PRT2-SEC-01). Cancel is the default.
  const confirmOldPpt = opts.confirmOldPpt || (async () => {
    if (!dialog || typeof dialog.showMessageBox !== 'function') return false;
    const parent = castDesk.window();
    const answer = await dialog.showMessageBox(...(parent ? [parent] : []), {
      type: 'warning',
      title: `${APP_NAME}: Cast`,
      message: 'Open this older PowerPoint file (.ppt) anyway?',
      detail: 'This older kind of PowerPoint file cannot be checked for links to other computers. It is safest to open it in PowerPoint and save it as a .pptx first, then import that.',
      buttons: ['Open anyway', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    return Boolean(answer) && answer.response === 0;
  });
  const deckImport = opts.deckImport || createDeckImport({
    log,
    confirmOldPpt,
    powerPointAvailable: () => slides.powerPointAvailable(),
    ...(slides.queued ? { queued: slides.queued } : {}),
  });

  /** The desk's PowerPoint (.pptx, .ppt, .odp; 100 MB) -> { ok, deck, backgrounds, report } | { ok: false, reason }. */
  async function castImportDeck(event, bytes, name) {
    if (!fromDesk(event)) return { ok: false, reason: 'refused' };
    log('cast: the desk asked for a PowerPoint imported as slides');
    const r = await deckImport.importDeck(bytes, name);
    if (!r.ok) return { ok: false, reason: r.reason };
    // Plain Uint8Arrays over the bridge (a Buffer would arrive as one anyway).
    return { ok: true, deck: r.deck, report: r.report, backgrounds: r.backgrounds.map((b) => new Uint8Array(b.buffer, b.byteOffset, b.byteLength)) };
  }

  /** A phone's PowerPoint the Worker rang the TV page about -> { ok }. */
  async function castConvertRemote(event, id) {
    if (!fromCastTv(event) || state.settings.screen !== 'cast') return { ok: false };
    if (typeof id !== 'string' || !CONV_ID_RE.test(id)) return { ok: false };
    let session = null;
    try { session = opts.castSession ? opts.castSession() : null; } catch { session = null; }
    if (typeof session !== 'string' || !session) { log('cast: no sign-in to make a phone\'s slides with'); return { ok: false }; }
    log('cast: making a phone\'s slides here');
    const r = await slides.convertRemote(id, { base: `${CAST_ORIGIN}/api`, session });
    return { ok: r.ok === true };
  }

  function wireIpc() {
    ipcMain.handle('cast:preview', (event) => castPreviewFor(event));
    ipcMain.on('card:cancel', (event) => { if (fromShutdownCard(event)) cancelShutdown(); });
    ipcMain.handle('cast:session', (event) => castSession(event));
    ipcMain.handle('cast:idle', (event) => castIdle(event));
    ipcMain.handle('cast:slides', (event) => castSlides(event));
    ipcMain.handle('cast:convert-slides', (event, bytes, name) => castConvertSlides(event, bytes, name));
    ipcMain.handle('cast:convert-remote', (event, id) => castConvertRemote(event, id));
    ipcMain.handle('cast:import-deck', (event, bytes, name) => castImportDeck(event, bytes, name));
    ipcMain.handle('cast:monitors', (event) => castMonitors(event));
    ipcMain.handle('cast:set-monitors', (event, patch) => castSetMonitors(event, patch));
    ipcMain.handle('cast:identify', (event) => castIdentify(event));
    ipcMain.handle('cast:clicker', (event, on) => castClickerFor(event, on));
    ipcMain.on('chooser:choose', (event) => {
      const picked = choosers.get(event.sender.id);
      if (picked) chooseDisplay(picked.display);
    });
    ipcMain.on('chooser:cancel', (event) => { if (choosers.has(event.sender.id)) closeChoosers(); });
    ipcMain.handle('configure:get', (event) => (fromConfigWindow(event) ? configState() : null));
    ipcMain.handle('configure:set', (event, patch) => {
      if (!fromConfigWindow(event)) return null;
      applyPatch(patch);
      updateTray();
      return configState();
    });
    ipcMain.on('configure:choose-monitor', (event) => { if (fromConfigWindow(event)) openChooser(); });
    ipcMain.on('configure:reload-screen', (event) => { if (fromConfigWindow(event) && lobby && !lobby.isDestroyed()) lobby.loadURL(pageUrl()); });
    ipcMain.on('configure:reload-settings', (event) => { if (fromConfigWindow(event)) loadConfigScreen(); });
    ipcMain.on('configure:open-log', (event) => { if (fromConfigWindow(event)) shell.openPath(logPath); });
    ipcMain.on('configure:cancel-shutdown', (event) => { if (fromConfigWindow(event)) cancelShutdown(); });
  }

  function unwireIpc() {
    for (const ch of IPC_HANDLES) ipcMain.removeHandler(ch);
    for (const ch of IPC_EVENTS) ipcMain.removeAllListeners(ch);
  }

  /* ── The tray (main.js builds it; these are the display's lines) ── */

  const churchZone = () => sources.schedule?.timezone || 'America/New_York';
  const fmtTime = (ms) => {
    try { return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: churchZone() }); }
    catch { return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); }
  };
  const clock = (min) => {
    const h = Math.floor(min / 60) % 24; const m = min % 60;
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  };

  function statusLine() {
    const t = now();
    const win = displayWindow(t, sources, hours());
    const { reason } = decideVisibility(win, state.overrides, t.getTime());
    if (reason === 'off' && urls().screen.always) {
      const name = urls().screen.short; // the screen's own short name ("Cast")
      return blackDismissed ? `${name}: put away until it is switched on again` : `${name}: on screen now`;
    }
    if (reason === 'schedule') return `On screen for club night, until ${clock(hours().closeMin)}`;
    if (reason === 'manual') return `Shown by hand, until ${fmtTime(state.overrides.manualUntil)}`;
    if (reason === 'hidden') return 'Hidden until the next club night';
    const next = nextClubNight(t, sources, 60, hours());
    if (!next) return 'No club night in the next two months';
    const [y, m, d] = next.split('-').map(Number);
    const day = new Date(y, m - 1, d).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
    return `Next club night: ${day}, ${clock(hours().openMin)}`;
  }

  function updateTray() {
    if (!running) return;
    try { opts.onChange(); } catch (err) { log('tray refresh failed', err); }
    pushConfigState();
  }

  /**
   * The display's part of the tray menu, in groups (owner 2026-11-08: the menu
   * was messy; main.js lays the groups out): `status` is the one short line,
   * `warnings` stay top-level, `settingsItem` is top-level, `screen` and `cast`
   * are the contents of the "Screen" and "Cast" submenus.
   */
  function menuGroups() {
    if (!running) return null;
    const t = now();
    const overridden = state.overrides.manualUntil > t.getTime() || state.overrides.hiddenForWindow != null;
    const warnings = [];
    if (lobby && placedAs === 'windowed') {
      const w = where();
      warnings.push({ label: state.display ? `${w[0].toUpperCase()}${w.slice(1)} not found: showing in a window` : `No monitor chosen for ${w} yet`, enabled: false });
    }
    if (warning) {
      warnings.push({ label: `Shutting down at ${fmtTime(warning.deadline)}`, enabled: false });
      warnings.push({ label: 'Cancel tonight’s shutdown', click: cancelShutdown });
    }
    return {
      status: `Showing: ${statusLine()}`,
      warnings,
      settingsItem: { label: 'Screen settings...', click: openConfigurator },
      screen: [
        ...CHOOSABLE.map(({ id, name }) => ({
          label: name, type: 'radio', checked: state.settings.screen === id, click: () => setScreen(id),
        })),
        { type: 'separator' },
        // Not for a screen that is up and black by its page's own clock (the classroom, screens.js `lit`): it would
        // light nothing. Put away by hand, it is how the black comes back over the Windows desktop.
        ...(lobby && urls().screen.lit ? [] : [{ label: 'Show now (for 3 hours)', enabled: !scheduledNow(t), click: requestShow }]),
        // Whatever is up can be put away, the classroom's black too, outside the hours. Not Cast: a
        // visitor would lose their slides and their place. Its own switch ends it, Black blanks the TV.
        { label: 'Hide until the next club night', enabled: Boolean(lobby) && state.settings.screen !== 'cast', click: hideScreen },
        { label: 'Resume schedule', enabled: overridden, click: followHours },
        { type: 'separator' },
        setupMode
          ? { label: `Back to ${where()}`, click: () => { setupMode = false; placedAs = null; place(true); } }
          : { label: 'Set up on this screen (in a window)', click: () => { setupMode = true; requestShow(); place(true); } },
        { label: `Choose ${where()}...`, click: openChooser },
        { label: 'Reload the screen', enabled: Boolean(lobby), click: reloadScreen },
        { label: 'Open the screen log', click: () => shell.openPath(logPath) },
      ],
      cast: [
        // Cast (owner 2026-11-08: "enabled by right clicking on the icon in the task bar").
        { label: 'Cast (screen sharing)', type: 'checkbox', checked: state.settings.screen === 'cast', click: () => (state.settings.screen === 'cast' ? castOff() : castOn()) },
        { label: 'Clear the TV and show the code', enabled: state.settings.screen === 'cast', click: askCastReset },
        { label: 'Disconnect the presenter', enabled: state.settings.screen === 'cast', click: castKick },
        // Clicker mode takes PageDown, PageUp, B and . from every program: while it is on, the
        // tray says so, and one click gives the keys back.
        ...(castClicker.isOn() ? [{ label: 'Clicker is on (click to turn off)', type: 'checkbox', checked: true, click: () => castClicker.stop('turned off from the tray', { tell: 'tray' }) }] : []),
      ],
    };
  }

  /** The display's items as one flat list (kept for callers that want no submenus). */
  function menuItems() {
    const g = menuGroups();
    if (!g) return [];
    return [
      { label: g.status, enabled: false },
      ...g.warnings,
      g.settingsItem,
      { label: 'Screen', submenu: g.screen },
      ...g.cast,
    ];
  }

  /* ── Start and stop ─────────────────────────────────────────────── */

  const onDisplaysChanged = (ev) => () => {
    log('displays changed', ev);
    // The TV is gone while its page is still on the way to it: once drawn, that page waits
    // for the TV like one that was up there (putUp).
    const onItsWay = coming && Boolean(state.display) && !target().fullscreen;
    if (onItsWay) placedAs = 'fullscreen';
    place();
    // While a lost TV is given its time, the Cast controls stay as they are too.
    if (!tvWait && !onItsWay) castDesk.refresh();
    if (!state.display && screen.getAllDisplays().length > 1 && !choosers.size) openChooser();
  };
  const screenListeners = ['display-added', 'display-removed', 'display-metrics-changed'].map((ev) => [ev, onDisplaysChanged(ev)]);
  const onResume = () => { evaluate(); scheduleTick(); refreshSources(); };
  const onUnlock = () => evaluate();

  // A download's file name, never a path: just the last part, letters, digits and a few
  // safe marks. '' when nothing usable is left.
  function safeDownloadName(item) {
    let name = '';
    try { name = path.basename(String(item.getFilename() || '')); } catch { name = ''; }
    return name.replace(/[^A-Za-z0-9 ._()-]/g, '_').replace(/^\.+/, '').slice(0, 120);
  }
  function downloadAllowed(item, wc) {
    if (!configView || !wc || wc !== configView.webContents) return false;
    let url = '';
    try { url = String(item.getURL() || ''); } catch { url = ''; }
    if (!url.startsWith('blob:')) return false;
    return /\.(json|csv)$/i.test(safeDownloadName(item));
  }

  let sessionWired = false;
  let uncaughtWired = false;
  function wireSession() {
    if (sessionWired) return;
    sessionWired = true;
    // Deny by default what the remote page may ask for: in Chrome each of
    // these would prompt, and Electron's default is to grant them all
    // silently (the booth microphone, the clipboard, OS protocol handlers from
    // an iframe). The screens use fullscreen (double-click), the screen wake
    // lock and persistent storage; nothing else.
    const lobbySession = session.fromPartition('persist:lobby');
    const ALLOWED = new Set(['fullscreen', 'screen-wake-lock', 'persistent-storage', 'clipboard-sanitized-write']);
    lobbySession.setPermissionRequestHandler((_wc, permission, callback) => callback(ALLOWED.has(permission)));
    lobbySession.setPermissionCheckHandler((_wc, permission) => ALLOWED.has(permission));
    // Downloads (10.14.0): only the operator's Display settings window may save a file,
    // and only what its own page made in the browser (the settings and slide exports,
    // History's CSV: blob: links, .json or .csv). Those go straight to Downloads and the
    // file is shown. Anything else, from the TV window, an iframe, or a link to a file on
    // the web, is cancelled: a remote page must never be able to drop files on the PC.
    lobbySession.on('will-download', (_e, item, wc) => {
      if (!downloadAllowed(item, wc)) {
        log('download refused', safeDownloadName(item) || '(no name)');
        item.cancel();
        return;
      }
      const { app } = require('electron');
      const file = path.join(app.getPath('downloads'), safeDownloadName(item));
      item.setSavePath(file);
      item.once('done', (_ev, st) => { if (st === 'completed') shell.showItemInFolder(file); log('download', st, file); });
    });
  }

  function loadState() {
    const saved = readJson(statePath, {});
    state = { display: null, overrides: NO_OVERRIDES, ...(saved && typeof saved === 'object' ? saved : {}) };
    if (!state.overrides || typeof state.overrides !== 'object') state.overrides = NO_OVERRIDES;
    state.settings = normalizeSettings(state.settings);
    // Once per computer: hours that opened after 4:00 pm open at 4:00 pm now
    // (owner 2026-10-21). /settings hears of it through device-sync's usual
    // "local change" path.
    if (!state.hoursFrom4pm) {
      state.settings = moveToFourPm(state.settings);
      state.hoursFrom4pm = true;
      saveState();
    }
    sources = { schedule: null, feed: null, fetchedAt: 0, ...readJson(sourcesPath, {}) };
    const ended = readJson(castEndedPath, null);
    castEndedFor = ended && typeof ended.dateKey === 'string' ? ended.dateKey : null;
  }

  /** @param {{ firstRun?: boolean }} [how]  firstRun: the role was just turned on (the wizard) */
  function start(how = {}) {
    if (running) return;
    running = true;
    // An uncaught error in the main process would otherwise put Electron's
    // modal error dialog on the lobby TV. Log it and carry on; the schedule
    // and the window's own reload path do the recovering. Installed once, the
    // first time the display role runs (a print-only computer keeps
    // Electron's default).
    if (!uncaughtWired) {
      uncaughtWired = true;
      process.on('uncaughtException', (err) => { log('uncaught exception', err); });
      process.on('unhandledRejection', (reason) => { log('unhandled rejection', reason instanceof Error ? reason : new Error(String(reason))); });
    }
    loadState();
    sweepSlideFolders();
    wireSession();
    wireIpc();
    log(`start ${opts.version()}`, { site: SITE, argv: process.argv.slice(1), clockOffset: CLOCK_OFFSET });
    // The app keeps the church's clock (schedule.json's timezone); the page
    // keeps the PC's. They only disagree if Windows is set to the wrong zone.
    const pcZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (pcZone !== churchZone()) log(`warning: this computer's time zone is ${pcZone}, the church's is ${churchZone()}`);

    // Started by hand rather than by Windows at sign-in, or just turned on in
    // the wizard: the person wants to see it (and to sign the screen in). An
    // update's relaunch (quietRelaunch, set by prepareInstall or the sound
    // room's hand-off) is not a person.
    const quiet = SMOKE || (opts.quietStart && !how.firstRun) || state.quietRelaunch === true;
    if (state.quietRelaunch) { delete state.quietRelaunch; saveState(); }
    if (!quiet && !scheduledNow()) {
      state.overrides = showNow(state.overrides, now().getTime());
      saveState();
    }

    evaluate();
    scheduleTick();
    refreshSources();
    every(checkClassroomPreview, PREVIEW_POLL_MS);
    every(inkTick, 1000);
    every(askPage, BEAT_MS);
    every(refreshSources, SOURCES_EVERY_MS);

    // First run with more than one monitor and none chosen: ask which one.
    if (!SMOKE && !state.display && screen.getAllDisplays().length > 1) openChooser();

    for (const [ev, fn] of screenListeners) screen.on(ev, fn);
    // Cast left on when the app last stopped: its desk comes back with it.
    if (!SMOKE) castDesk.set(state.settings.screen === 'cast');
    powerMonitor.on('resume', onResume);
    powerMonitor.on('unlock-screen', onUnlock);
  }

  /** Turns the display role off: every window it owns closes, every timer stops. */
  function stop() {
    castClicker.stop('display stopped');
    if (!running) return;
    log('stop');
    stopWarning('display turned off');
    closeChoosers();
    castDesk.set(false);
    closeIdentifiers();
    closeLobby();
    if (config && !config.isDestroyed()) config.destroy();
    config = null;
    configView = null;
    clearTimeout(tickTimer);
    clearTimeout(retryTimer);
    clearTimeout(configRetry);
    for (const t of timers) { clearTimeout(t); clearInterval(t); }
    timers.clear();
    stopBlocker();
    for (const [ev, fn] of screenListeners) screen.removeListener(ev, fn);
    powerMonitor.removeListener('resume', onResume);
    powerMonitor.removeListener('unlock-screen', onUnlock);
    unwireIpc();
    running = false;
    // Never for a quit or an update (beforeQuit): the same room comes back after those.
    if (state.settings.screen === 'cast') closeCastRoom();
  }

  /** The installer's relaunch has no --auto-start: mark it quiet first. */
  function prepareInstall() {
    // The update's quit closes the Cast control window: no "Turn Cast off?" box (IP-20261202-03).
    castDesk.quitting(true);
    if (!running) return;
    state.quietRelaunch = true;
    saveState();
    closingByApp = true;
  }

  /** The install did not happen after all: the next launch is a person's again. */
  function cancelInstall() {
    castDesk.quitting(false);
    if (!running) return;
    state.quietRelaunch = false;
    saveState();
    closingByApp = false;
  }

  function beforeQuit() {
    closingByApp = true;
    castClicker.stop('the app is quitting');
    castDesk.quitting(true);
    try { if (lobby && !lobby.isDestroyed()) lobby.webContents.session.flushStorageData(); } catch { /* best effort */ }
  }

  /**
   * The wizard's choices (and, later, /settings'): screen, hours, and a
   * monitor by its Electron display id. Works whether or not the role is
   * running yet (state.json is the record).
   *
   * The TV is left alone unless its screen or its monitor really changed (13.0.0): until
   * then every Finish, for a new name or a new sign-in, closed it and loaded it again. And
   * Cast goes on and off by its own switch, never from here: while it is on the screen
   * asked for is not taken, or Cast's controls and its room would stay behind without it.
   *
   * New hours, or "yes, off after club", never leave a computer that goes off before its
   * hours end (settings.js offAfterHours); a time somebody chose is moved for nothing else.
   */
  function configure({ screen: screenId, hours: h, monitorId, offAfterClub } = {}) {
    if (!running) loadState();
    const was = state.settings.screen;
    const castIsOn = running && was === 'cast';
    if (!castIsOn && CHOOSABLE.some(({ id }) => id === screenId)) state.settings = settingsForScreen(state.settings, screenId);
    const newHours = Boolean(h) && typeof h === 'object';
    if (newHours) state.settings = normalizeSettings({ ...state.settings, hours: h });
    if (typeof offAfterClub === 'boolean') state.settings = normalizeSettings({ ...state.settings, shutdown: { ...state.settings.shutdown, enabled: offAfterClub } });
    if (newHours || offAfterClub === true) state.settings = offAfterHours(state.settings);
    if (monitorId != null) {
      const d = screen.getAllDisplays().find((x) => x.id === monitorId);
      if (d) state.display = rememberDisplay(d);
    }
    saveState();
    if (running) {
      if (state.settings.screen !== was) {
        blackDismissed = false; // as setScreen: a screen chosen by hand comes up
        stepAside(was);
        evaluate();
        loadConfigScreen();
      } else {
        // Another monitor: the page moves there as it is. New hours only open or close it.
        if (monitorId != null) { place(); castDesk.refresh(); }
        evaluate();
        pushConfigState();
      }
    }
    return state.settings;
  }

  /** For the tray tooltip and the /settings hook. */
  function info() {
    if (!running) loadState();
    return { running, settings: state.settings, monitor: state.display, status: running ? statusLine() : null, castReturn: state.castReturn };
  }

  /**
   * What the TV does right now, for the app's one window (src/window-facts.js displayFacts). Undefined when
   * there is nobody to ask. Cheap: nothing is asked of the page or of the internet.
   */
  function facts() {
    if (!running) return undefined;
    const up = Boolean(lobby) && !lobby.isDestroyed();
    return {
      up,
      reason: lastReason,
      manualUntil: state.overrides.manualUntil,
      // Its monitor blinked a moment ago (place): nobody knows yet whether it is gone.
      tv: tvWait ? null : setupMode || target().fullscreen ? 'there' : state.display ? 'gone' : 'none chosen',
      page: !up ? null : pageIs === 'ok' && coming ? 'loading' : pageIs,
      shutdownAt: warning ? warning.deadline : null,
    };
  }

  /** The church's schedule and calendar as this display has them; without the role there are none here. */
  const calendar = () => (running ? { schedule: sources.schedule, feed: sources.feed } : { schedule: null, feed: null });

  return {
    start, stop, isRunning: () => running, facts, calendar,
    menuItems, menuGroups, statusLine, requestShow, openConfigurator, openChooser,
    hideScreen, followHours, reloadScreen, cancelShutdown,
    prepareInstall, cancelInstall, beforeQuit, configure, showScreen, castOn, castOff, forgetCast, castReset, askCastReset, castKick, openCastControls, info, log,
  };
}

module.exports = { createDisplay, APP_NAME };
