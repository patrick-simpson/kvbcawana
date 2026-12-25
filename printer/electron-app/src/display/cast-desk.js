// @ts-check
// The Cast desk (11.0.0, owner 2026-11-09): a back-of-house "Cast control" window on the
// lobby computer, shown ONLY while Cast is on and only when the computer has two or more
// monitors (one monitor: nothing changes). It loads https://cast.kvbchurch.org/desk/
// (site/cast/desk/): the code, its QR and everything a presenter can do, alongside the
// one phone presenter (worker/src/routes.md 10.18 "The desk").
//
// - Monitor: the one chosen on the desk's own Monitors page (owner 2026-11-29, KVBC Awana
//   11.7.0: "a settings menu" for the monitor the controls live on and the one the TV
//   picture lives on), else Automatic: the Windows primary display, unless the Cast TV is
//   on it, then the next display. A chosen monitor that is gone, or that is now the TV's,
//   falls back to Automatic. Checked again whenever a display is added, removed or moved
//   (display.js's screen listeners call refresh()).
// - A NORMAL window: maximized on that monitor, the standard title bar, resizable,
//   movable, minimizable, in the taskbar, never full screen, never topmost (it never
//   covers the TV). Closing it by hand TURNS CAST OFF (owner 2026-11-29, KVBC Awana 11.7.0:
//   "when the controls window is closed that should also disable casting"): onClosedByHand,
//   display.js's castOff, the tray's checkbox. The app closing it (Cast off, one monitor
//   left) is not "by hand" and changes nothing else. A close by hand ASKS first (owner
//   2026-11-29: "Let's add an are you sure prompt"; KVBC Awana 11.8.0): Windows' own
//   message box on that window, "Turn Cast off?", Turn Cast off / Keep Cast on (the safe
//   one is the default and Esc); kept on, nothing happens.
// - Same profile as the screens (persist:lobby), sandboxed and isolated, with the Cast
//   bridge (static/display/cast-preload.cjs); its window may navigate only within
//   https://cast.kvbchurch.org/desk/, anything else opens in the browser.
'use strict';

const os = require('os');
const { isScreenPage } = require('./screens');
const { openExternalIfSafe } = require('../safe-url');

const DESK_URL = 'https://cast.kvbchurch.org/desk/';
const DESK_TITLE = 'KVBC Awana – Cast control';

/**
 * The window material (owner 2026-11-09, a Windows 11 look): Mica on Windows 11 22H2 and
 * later (OS build 22621+, from os.release() like "10.0.22631"), nothing anywhere else.
 * @param {string} platform process.platform
 * @param {string} release os.release()
 * @returns {'mica' | null}
 */
function deskMaterial(platform, release) {
  if (platform !== 'win32') return null;
  const build = parseInt(String(release || '').split('.')[2], 10);
  return Number.isFinite(build) && build >= 22621 ? 'mica' : null;
}

/**
 * Which monitor the desk goes on: null with fewer than two; else the chosen one (when it is
 * there and not the TV's); else the primary, unless the Cast TV is on it, then the first
 * other display.
 * @param {{ id: number }[]} displays
 * @param {{ id: number } | null | undefined} primary
 * @param {number | null | undefined} tvId
 * @param {number | null | undefined} [chosenId] the Monitors page's choice (null = Automatic)
 */
function deskDisplay(displays, primary, tvId, chosenId = null) {
  if (!Array.isArray(displays) || displays.length < 2) return null;
  const chosen = chosenId != null ? displays.find((d) => d.id === chosenId) : null;
  if (chosen && chosen.id !== tvId) return chosen;
  const main = primary && displays.find((d) => d.id === primary.id) ? displays.find((d) => d.id === primary.id) : displays[0];
  if (main && main.id !== tvId) return main;
  return displays.find((d) => d.id !== tvId) || null;
}

/**
 * What the desk's Monitors page lists (owner 2026-11-29): every monitor, numbered as the
 * tray's "Choose monitor" cards and the Identify numbers number them (Windows' own order),
 * with its name, size, and which one is the main display, the TV picture's and the desk's.
 * `desk` is 'auto' or the chosen monitor's id (a choice that is gone or now the TV's reads
 * 'auto', as deskDisplay treats it).
 * @param {{ displays: { id: number, label?: string, size: { width: number, height: number } }[],
 *   primaryId: number | null, tvId: number | null, chosenDeskId: number | null, deskId: number | null }} o
 */
function monitorChoices({ displays, primaryId, tvId, chosenDeskId, deskId }) {
  const list = Array.isArray(displays) ? displays : [];
  const monitors = list.map((d, i) => ({
    n: i + 1,
    id: d.id,
    label: typeof d.label === 'string' ? d.label.slice(0, 80) : '',
    size: `${d.size.width} x ${d.size.height}`,
    primary: d.id === primaryId,
    tv: d.id === tvId,
    desk: d.id === deskId,
  }));
  const chosen = chosenDeskId != null && chosenDeskId !== tvId && list.some((d) => d.id === chosenDeskId);
  return { monitors, tv: list.some((d) => d.id === tvId) ? tvId : null, desk: chosen ? chosenDeskId : 'auto' };
}

/**
 * @param {{
 *   BrowserWindow: any, screen: any, shell: any, dialog?: any,
 *   preload: string, iconPath?: string, log: (...a: any[]) => void,
 *   tvDisplayId: () => number | null,
 *   chosenDeskId?: () => number | null,
 *   onClosedByHand?: () => void,
 *   onClosed?: () => void,
 *   platform?: string, release?: string,
 * }} deps
 */
function createCastDesk({ BrowserWindow, screen, shell, dialog = null, preload, iconPath, log, tvDisplayId, chosenDeskId = () => null, onClosedByHand = () => {}, onClosed = () => {}, platform = process.platform, release = os.release() }) {
  /** @type {any} */
  let win = null;
  /** The open window was made for a lone monitor (a normal window), not a second one. */
  let winSingle = false;
  let on = false;
  // Closed by hand: away until Cast is next switched on.
  let dismissed = false;
  let closingByApp = false;
  // The app is quitting or installing an update (IP-20261202-03): Windows closes this window
  // then, never asked (nobody may be there to answer) and never as "closed by hand" (Cast stays the
  // chosen screen).
  let appQuitting = false;

  const where = () => deskDisplay(screen.getAllDisplays(), screen.getPrimaryDisplay(), tvDisplayId(), chosenDeskId());
  /** With exactly one monitor (the only one, or the TV is unplugged or asleep) that monitor: the
   * desk then opens as a normal window of its own beside the TV page instead of not at all
   * (cast-app-5: the helper had no Display code, Black or Next, only the tray). */
  const soleDisplay = () => {
    const all = screen.getAllDisplays();
    return Array.isArray(all) && all.length === 1 ? all[0] : null;
  };

  function place(display, single = false) {
    if (!win || win.isDestroyed()) return;
    if (single) return; // a normal window the helper may move and size
    const wa = display.workArea;
    const b = win.getBounds();
    const inside = b.x >= wa.x && b.y >= wa.y && b.x < wa.x + wa.width && b.y < wa.y + wa.height;
    if (!inside) {
      if (win.isMaximized()) win.unmaximize();
      win.setBounds({ x: wa.x + 40, y: wa.y + 40, width: Math.max(800, wa.width - 80), height: Math.max(560, wa.height - 80) });
      win.maximize();
    }
  }

  function open(display, single = false) {
    const wa = display.workArea;
    const material = deskMaterial(platform, release);
    // One monitor: a window about two thirds of the screen, in the middle, not maximized.
    const w = single ? Math.min(wa.width, Math.max(900, Math.round(wa.width * 0.66))) : wa.width;
    const h = single ? Math.min(wa.height, Math.max(560, Math.round(wa.height * 0.75))) : wa.height;
    const x = single ? wa.x + Math.round((wa.width - w) / 2) : wa.x;
    const y = single ? wa.y + Math.round((wa.height - h) / 2) : wa.y;
    winSingle = single;
    win = new BrowserWindow({
      show: false,
      title: DESK_TITLE,
      icon: iconPath,
      x, y, width: w, height: h,
      minWidth: 900, minHeight: 560,
      autoHideMenuBar: true,
      ...(material ? { backgroundMaterial: material, backgroundColor: '#00000000' } : { backgroundColor: '#F3F3F3' }),
      webPreferences: {
        partition: 'persist:lobby',
        preload,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: true,
        ...(material ? { additionalArguments: [`--awana-cast-material=${material}`] } : {}),
      },
    });
    const wc = win.webContents;
    wc.setWindowOpenHandler(({ url }) => {
      openExternalIfSafe(shell, url);
      return { action: 'deny' };
    });
    wc.on('will-navigate', (event, url) => {
      if (isScreenPage(url, DESK_URL)) return;
      event.preventDefault();
      openExternalIfSafe(shell, url);
    });
    // The window keeps its own name in the taskbar, whatever the page calls itself.
    win.on('page-title-updated', (event) => event.preventDefault());
    const me = win;
    let asking = false;
    let sure = false;
    win.on('close', (event) => {
      if (closingByApp) return;
      if (appQuitting) { log('cast desk closed: the app is quitting'); return; }
      // Are you sure? (11.8.0) Windows' own message box, on this window; Keep Cast on is the default.
      // Beside the work, never in front of it (13.0.0): a box the app waits for holds up the name tags on
      // a computer that prints too. So this close is put off, and done after a yes.
      if (!sure && dialog && typeof dialog.showMessageBox === 'function') {
        event.preventDefault();
        if (asking) return;
        asking = true;
        Promise.resolve(dialog.showMessageBox(me, {
          type: 'question',
          title: DESK_TITLE,
          message: 'Turn Cast off?',
          detail: 'Closing this window turns Cast off. Whatever is on the TV stops, and the screen from before comes back.',
          buttons: ['Turn Cast off', 'Keep Cast on'],
          defaultId: 1,
          cancelId: 1,
          noLink: true,
        })).then(({ response }) => {
          asking = false;
          if (response !== 0) { log('cast desk close: kept Cast on'); return; }
          if (me.isDestroyed()) return;   // Cast went off some other way while the box was up
          sure = true;
          me.close();
        }).catch((e) => { asking = false; log('cast desk close: the question could not be shown', e && e.message); });
        return;
      }
      dismissed = true;
      log('cast desk closed by hand: Cast goes off');
      // After the window has finished closing: Cast off closes the desk again, which must
      // not happen inside this window's own close.
      setTimeout(() => { try { onClosedByHand(); } catch { /* best effort */ } }, 0);
    });
    // Closed however (by hand or by the app): clicker mode's keys go back (display.js).
    win.on('closed', () => { if (win === me) win = null; try { onClosed(); } catch { /* best effort */ } });
    win.once('ready-to-show', () => {
      if (!win || win.isDestroyed()) return;
      if (!single) win.maximize();
      win.show();
    });
    win.loadURL(DESK_URL);
    log('cast desk opened on display', display.id, single ? '(the only monitor, as a normal window)' : '');
  }

  function close() {
    try { onClosed(); } catch { /* best effort */ }
    if (!win || win.isDestroyed()) { win = null; return; }
    closingByApp = true;
    try { win.destroy(); } finally { closingByApp = false; }
    win = null;
    log('cast desk closed');
  }

  /** Up when Cast is on and nobody closed it: on the right monitor, or as a normal window when there is only one. */
  function refresh() {
    if (!on || dismissed) { close(); return; }
    const display = where();
    const sole = display ? null : soleDisplay();
    if (!display && !sole) { close(); return; }
    // Monitors came or went: a window made for the other case is made again (not left maximized over the TV page).
    if (win && !win.isDestroyed() && winSingle !== !display) close();
    if (win && !win.isDestroyed()) place(display || sole, !display);
    else open(display || sole, !display);
  }

  return {
    /** Cast switched on (a fresh start: a window closed by hand comes back) or off. @param {boolean} castOn */
    set(castOn) {
      if (castOn && !on) dismissed = false;
      on = castOn;
      refresh();
    },
    refresh,
    close,
    /** The app is quitting or installing an update (true), or the install was cancelled (false). @param {boolean} [flag] */
    quitting(flag = true) { appQuitting = flag === true; },
    /** Whether an IPC sender is this window's own page. @param {any} sender */
    /** The window itself (to be a dialog's parent), or null. */
    window: () => (win && !win.isDestroyed() ? win : null),
    isWindow: (sender) => Boolean(win && !win.isDestroyed() && sender === win.webContents),
    isOpen: () => Boolean(win && !win.isDestroyed()),
    /** The monitor the desk is on now (or would be on), or null. */
    displayId: () => { const d = where(); return d ? d.id : null; },
  };
}

module.exports = { createCastDesk, deskDisplay, monitorChoices, deskMaterial, DESK_URL, DESK_TITLE };
