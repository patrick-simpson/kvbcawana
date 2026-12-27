// KVBC Awana (v9, ROADMAP.md#kvbc-awana-one-app): one app for every KVBC Awana computer.
// It was the Club Label Printer; it keeps that app's appId and "name", so the
// check-in laptop upgrades in place from the printer feed and keeps its data.
// Each computer has roles (src/roles.js, roles.json in userData): the PRINT
// SERVER (everything that was the printer app; it runs only while print is
// on) and the DISPLAY (the sound room app's main process,
// src/display/display.js; it runs only while display is on). It has ONE window
// (src/app-window.js): what this computer is doing, help, and the setup
// (src/setup-wizard.js answers it). The tray, opening the app again and every
// notice open that window. Signed in,
// the computer is a row on awana.kvbchurch.org/settings (src/device-sync.js),
// which can change its roles and display hours from any device.
const { app, BrowserWindow, Tray, Menu, shell, nativeImage, dialog, Notification, safeStorage, net: electronNet } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { execFile, execFileSync, spawn } = require('child_process');
const { removeShortcuts, findOldBrandShortcuts } = require('./src/shortcuts');
const configStore = require('./src/config-store');
const extensionSync = require('./src/extension-sync');
const updateProgress = require('./src/update-progress');
const { createUpdateState } = require('./src/update-state');
const chromeRestart = require('./src/chrome-restart');
const rolesStore = require('./src/roles');
const handoff = require('./src/handoff');
const repairInstaller = require('./src/repair-installer');
const oldApp = require('./src/old-app');
const { createDisplay } = require('./src/display/display');
const { createSetup, signedInWord } = require('./src/setup-wizard');
const { createAppWindow } = require('./src/app-window');
const { createWindowFacts, nothingKnown, tagsTodayFrom } = require('./src/window-facts');
const { answer, about } = require('./src/answer');
const { scene } = require('./src/window-scene');
const { createWindowDo, pageFor } = require('./src/window-do');
const { trayLook, nobodyDue, CAN_WAIT } = require('./src/tray-look');
const { trayImage } = require('./src/tray-picture');
const { create: createCornerCard } = require('./src/corner-card');
const { ownerRows } = require('./src/owner-rows');
const { createAskAgain } = require('./src/ask-again');
const { createNotices, NOTICES } = require('./src/notices');
const { createQuitQuestion } = require('./src/quit-question');
const { askHealth, postLocal } = require('./src/local-server');
const { createSyncSession } = require('./src/sync-session');
const { createDeviceSync } = require('./src/device-sync');
const { readLogTail } = require('./src/log-tail');
const stationFace = require('./src/station');
const serverWatch = require('./src/server-watch');
const powerHold = require('./src/power-hold');
const { createAppLog } = require('./src/app-log');
const { findDisplay } = require('./src/display/displays');
const { CHOOSABLE } = require('./src/display/screens');

// Screen sharing to Cast and the classroom (owner 2026-11-08; shared/screenShare.js): the
// screen pages answer a laptop's offer with this computer's REAL local address, so a
// laptop on the guest Wi-Fi (another network, mDNS names do not resolve there) can
// reach it through the one UniFi firewall rule. Chromium hides it behind an mDNS name
// by default; this app's pages are the church's own.
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');

// Every user-visible name (windows, tray, notifications, dialogs).
const APP_NAME = 'KVBC Awana';

// ── Safe external opens ───────────────────────────────────────────────────────
// shell.openExternal() hands its argument to the OS handler, so on Windows a
// non-http scheme can launch a local program. config.checkinUrl reaches it from
// three call sites below, and POST /config used to accept that value from any
// caller with no validation — a poisoned config.json was therefore an arbitrary
// URI aimed at the shell.
//
// The server now refuses to PERSIST an unsafe checkinUrl (see
// security.isSafeExternalUrl in print-server/security.js). This is the second
// half of that fix: validate again at the sink, because a config.json can also
// be edited by hand or arrive from an older install. Deliberately implemented
// locally rather than requiring the server module — these calls can run before
// the server has loaded (or when it failed to start entirely).
// (src/safe-url.js: shared with the display and the Cast desk.)
const { isSafeExternalUrl } = require('./src/safe-url');

function openExternalSafely(value, context) {
  if (!isSafeExternalUrl(value)) {
    console.error(`[security] Refusing to open unsafe URL from ${context}:`, value);
    dialog.showMessageBox({
      type: 'warning', title: APP_NAME,
      message: 'The address of the check-in page does not look right, so it was not opened.',
      detail: 'It has to start with https://. A director can change it in the KVBC Awana window.',
    }).then(() => openWindow('owner')).catch(() => {});
    return false;
  }
  shell.openExternal(value);
  return true;
}

/** The tray's "Open the log": the file in Notepad, or its folder when nothing has been written yet. */
function openTheLog() {
  appLog.flush();
  const target = fs.existsSync(appLog.file) ? appLog.file : path.dirname(appLog.file);
  shell.openPath(target).then((err) => { if (err) console.warn('[log] could not open it:', err); }).catch(() => {});
}

// Single instance lock — prevent two copies of the server running on port 3456
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

// The print server writes its data (config.json, clubbers.csv, history…) to
// AWANA_DATA_DIR. A packaged app must never write inside resources/, so point
// it at userData BEFORE the server module is ever required.
process.env.AWANA_DATA_DIR = app.getPath('userData');

// The app's own log (src/app-log.js): every console line also goes to awana.log, so a print computer
// that had a bad night can be read the next morning. Started before anything else prints a line.
const appLog = createAppLog({ file: path.join(app.getPath('userData'), 'awana.log') });
appLog.install(console);
process.on('exit', () => appLog.flush());

const CONFIG_PATH = path.join(app.getPath('userData'), 'config.json');
const PORT = 3456;
const isAutoStart = process.argv.includes('--auto-start');
// The installer starts the app with --updated: when, or null (the small card's "was updated").
const updatedAt = process.argv.includes('--updated') ? Date.now() : null;
// Where every setting and tool lives now that the print dashboard (and the
// Wi-Fi phone page, and the firewall rule it needed) is retired: the one
// settings page, opened in Chrome on this computer, which finds the print
// server on localhost by itself.
const SETTINGS_URL = 'https://awana.kvbchurch.org/settings';

let tray = null;
// What this computer is (src/roles.js). Read before anything starts, in
// app.whenReady below; until then nothing runs.
let roles = rolesStore.normalizeRoles(null);
let display = null;       // src/display/display.js, created once; runs only while roles.display
let appWindow = null;     // src/app-window.js: THE window
let windowFacts = null;   // src/window-facts.js: what it is made from
let setup = null;         // src/setup-wizard.js: what answers its setup pages
let askAgain = null;      // src/ask-again.js: the second ask that tells a blip from an outage
let corner = null;        // src/corner-card.js: the small card over the check-in page, on a computer that prints
let trayNow = { line: '', trouble: false }; // src/tray-look.js: the window's sentence, for the icon near the clock
let syncSession = null;   // src/sync-session.js
let syncClient = null;    // print-server/sync-client.js (loaded in app.whenReady)
let deviceSync = null;    // src/device-sync.js: this computer's row on /settings
let screenBell = null;    // the live channel's ring for this computer's own actions (print-server/station-wake.js)
let stationKeys = null;   // print-server/station-keys.js: the station key and the history key (safeStorage only)
// Online check-in P2: this computer as a print station. 'off' | 'refused' (safeStorage
// cannot keep the key: the station role is refused, fail closed) | 'signed-out' | 'waiting' | 'ready'.
let stationState = { state: 'off', error: '' };
let historyNone = false;   // the church has no history key yet
let stationLoop = null;
let stationChecked = 0;    // CHECK THE PRINTER count last announced
let pdfWindow = null;  // hidden window used for printer enumeration
let serverInstance = null;
let serverModule = null;
let currentConfig = null;
// Surfaced in the tray and the window — a broken server must be SEEN,
// never silently degraded (the old slim-fallback path hid exactly this).
let serverState = { status: 'starting', error: null };
let lastHealth = null;                       // {at, body}: what the print server's /health last said
let testTagAt = null;                        // when a test tag from the window last went out well
let updateReady = { version: null, at: null }; // which update waits to go in, and since when
// Full update lifecycle, surfaced in the tray AND the window so
// "is this thing updating itself?" is answerable at a glance:
//   checking → available (downloading, percent) → downloaded (restart to apply)
// upToDate is set by an explicit check that found nothing, so the UI can say
// "✓ up to date" instead of silently doing nothing.
// The state lives in src/update-state.js: every electron-updater event goes
// through its one state machine (a stale download error cannot outlive the
// event that made it untrue); the object is updated in place.
const updateMachine = createUpdateState();
const updateState = updateMachine.state;
// This computer's row on /settings shows the running version and how the
// update is going (src/update-progress.js createAppReport, sent by
// device-sync's hello); a hello comes sooner when that moved enough.
const appReport = updateProgress.createAppReport();
function reportUpdate() {
  if (deviceSync) deviceSync.reportSoon();
}
// The check-in extension's folder (src/extension-sync.js): 10.0.0 to 12.9 neutered
// it to a stub; from 12.10.0 (owner 2026-12-12) it holds the check-in sniff
// (printer/extension/). `updated` (the files changed) restarts Chrome once so it loads them.
let extensionState = { action: 'skipped', version: null, targetDir: null };

// ─── The check-in extension ──────────────────────────────────────────────────

// The one folder 9.x copied the extension into (never resources/: it survived
// every update), which the check-in laptop's Chrome still loads unpacked.
const EXTENSION_DIR = path.join(app.getPath('userData'), 'chrome-extension');
// The bundled copy: resources/extension when packaged, printer/extension in a checkout.
const EXTENSION_SOURCE = app.isPackaged ? path.join(process.resourcesPath, 'extension') : path.join(__dirname, '..', 'extension');

function installBundledExtension() {
  extensionState = extensionSync.installExtension({ targetDir: EXTENSION_DIR, sourceDir: EXTENSION_SOURCE });
  const { action, error } = extensionState;
  if (error) console.warn(`[extension] ${action}: ${error}`);
  else if (action !== 'current') console.log(`[extension] ${action}: ${EXTENSION_DIR} holds the check-in extension`);
  return extensionState;
}

// ─── Config helpers ─────────────────────────────────────────────────────────

// Both delegate to src/config-store.js — see the long comment there for why a
// write MUST be a merge rather than a whole-file replace. Kept as thin local
// wrappers so the many call sites don't each have to thread CONFIG_PATH.
const loadConfig = () => configStore.loadConfig(CONFIG_PATH);
const saveConfig = (patch) => configStore.saveConfig(CONFIG_PATH, patch);

// ─── Auto-launch on boot ─────────────────────────────────────────────────────

function applyLoginItemSettings(config) {
  // Skip in dev — it would register the bare electron.exe as a login item.
  if (!app.isPackaged) return;
  app.setLoginItemSettings({
    openAtLogin: config.launchOnBoot !== false,
    args: ['--auto-start'],
  });
}

// ─── Auto-update (electron-updater + GitHub Releases) ────────────────────────

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch (e) {
  console.warn('[update] electron-updater unavailable:', e.message);
}

// Rebuild the tray to reflect current server/update state. Safe to call from
// any event handler: no-ops until the initial buildTray has run.
function refreshTray() {
  if (tray && currentConfig) buildTray(currentConfig);
}

/** Something the window shows may have changed. Costs nothing while nobody sees it (src/window-feed.js). */
function windowChanged() {
  if (appWindow) appWindow.changed();
}

// The operator's reversed policy: a mid-club release only ever happens
// because they shipped an urgent fix, so the app quits and re-installs the
// MOMENT a download finishes — no more "Restart to update" waiting for a
// human. A label mid-print should still get to finish, though: since 9.0.0
// print-server/server.js exports isBusy() (a label printing, waiting its
// turn, or a phone check-in still to be driven), so a print server polls it
// below, capped at AUTO_INSTALL_BUSY_CAP_MS. Without one (a display-only
// computer) a short fixed grace is the whole wait.
const AUTO_INSTALL_GRACE_MS = 5000;
const UPDATE_EVERY_MS = 10 * 60 * 1000;
const AUTO_INSTALL_BUSY_CAP_MS = 60000;
const AUTO_INSTALL_POLL_MS = 1000;

let installInFlight = false;
function performQuitAndInstall(reason) {
  if (!autoUpdater) return;
  // Once an install has been handed to NSIS, every further trigger (the
  // push event, the 24h poll, a manual click, a second release landing
  // mid-install) must be ignored: two installers interleaving over the same
  // directory is exactly how an install ends up with half a node_modules.
  if (installInFlight) {
    console.log(`[update] Ignoring "${reason}" — an install is already in flight`);
    return;
  }
  installInFlight = true;
  console.log(`[update] ${reason}`);
  app.isQuitting = true;
  // The installer relaunches the app with no arguments, which the display
  // would read as a person opening it (a three-hour Show at 2 am).
  if (display) display.prepareInstall();
  // isSilent=true: this is an unattended kiosk box, nobody is at the
  // keyboard mid-club-night to click through an installer window.
  // isForceRunAfter=true: electron-updater only relaunches the app
  // automatically after a NON-silent install unless this is set — and the
  // entire point of this change is that the print server comes back up on
  // its own with no one there to double-click the shortcut.
  //
  // A way back (7.11.1): quitAndInstall normally never returns, but when it
  // throws, or returns and the app is still here two minutes later, the
  // in-flight flag used to stay set for the life of the process and every
  // later update was ignored until someone killed the app. Now the flag is
  // dropped and the app goes on serving; the next update gets a fresh try.
  const giveUp = (why) => {
    console.warn(`[update] The install did not happen (${why}); the app goes on serving and will try the next update.`);
    installInFlight = false;
    app.isQuitting = false;
    if (display) display.cancelInstall();
  };
  try {
    autoUpdater.quitAndInstall(true, true);
    const t = setTimeout(() => { if (installInFlight) giveUp('still running two minutes after quitAndInstall'); }, 2 * 60 * 1000);
    if (t && typeof t.unref === 'function') t.unref();
  } catch (e) {
    giveUp(e && e.message ? e.message : String(e));
  }
}

// KVBC Awana v9: updates install right away whatever the roles (the sound
// room's rule, owner 2026-10-11). The print role adds no idle gate: the only
// wait is the fixed grace above, or, if the server ever exports isBusy(), at
// most AUTO_INSTALL_BUSY_CAP_MS. A display-only computer has no print server,
// so it takes the grace alone.
function scheduleAutoInstall(info) {
  if (roles.print && serverModule && typeof serverModule.isBusy === 'function') {
    const startedAt = Date.now();
    const poll = () => {
      let stillBusy = false;
      try { stillBusy = !!serverModule.isBusy(); } catch { stillBusy = false; }
      if (!stillBusy || Date.now() - startedAt >= AUTO_INSTALL_BUSY_CAP_MS) {
        performQuitAndInstall(`Installing v${info.version} now (${stillBusy ? 'busy-cap reached' : 'server idle'})`);
      } else {
        setTimeout(poll, AUTO_INSTALL_POLL_MS);
      }
    };
    poll();
  } else {
    setTimeout(
      () => performQuitAndInstall(`Installing v${info.version} after ${AUTO_INSTALL_GRACE_MS}ms grace period`),
      AUTO_INSTALL_GRACE_MS
    );
  }
}

let updaterStarted = false;
function setupAutoUpdater() {
  if (!autoUpdater || !app.isPackaged || updaterStarted) return;
  updaterStarted = true;
  autoUpdater.autoDownload = true;
  // Safety net only: performQuitAndInstall() above is what actually drives
  // the restart now. This just means "if the app quits before that timer
  // fires for any reason, install on the way out" rather than silently
  // discarding an already-downloaded update.
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.disableWebInstaller = true;

  autoUpdater.on('checking-for-update', () => {
    updateMachine.apply('checking');
    refreshTray();
  });
  autoUpdater.on('update-available', (info) => {
    updateMachine.apply('available', info);
    if (serverModule && serverModule.setLatestVersion) serverModule.setLatestVersion(info.version);
    refreshTray();  // shows "Downloading update vX…"
    reportUpdate();
  });
  autoUpdater.on('update-not-available', () => {
    updateMachine.apply('not-available');
    refreshTray();  // shows "✓ Up to date"
    reportUpdate();
  });
  autoUpdater.on('download-progress', (p) => {
    // The tray is repainted at most about once a second (the module decides).
    const { repaint } = updateMachine.apply('progress', p);
    if (repaint) refreshTray();
    reportUpdate();
  });
  autoUpdater.on('update-downloaded', (info) => {
    updateMachine.apply('downloaded', info);
    // The updater says so again at every look until it is in: the first time counts.
    if (updateReady.version !== updateState.downloaded) updateReady = { version: updateState.downloaded, at: Date.now() };
    refreshTray();  // shows "Updating to vX… restarting"
    reportUpdate();
    scheduleAutoInstall(info);
  });
  autoUpdater.on('error', (e) => {
    console.warn('[update] ', e && e.message);
    // Only a download that was under way is worth a message; a failed check
    // while offline stays quiet, as before (the machine tells them apart).
    updateMachine.apply('error');
    refreshTray();
    reportUpdate();
  });

  const check = () => autoUpdater.checkForUpdates().catch(() => { /* offline is fine */ });
  check();
  // Every ten minutes, the sound room app's rhythm (v9). A Pusher release
  // ping used to be the laptop's fast path; it is gone, so this poll is the
  // only path: a release reaches the check-in laptop within ten minutes. The
  // feed is a static file on the site, so asking often costs nothing.
  setInterval(check, UPDATE_EVERY_MS);
}

// ─── Windows ─────────────────────────────────────────────────────────────────

function getIconPath() {
  const p = path.join(__dirname, 'build', 'icon.png');
  return fs.existsSync(p) ? p : null;
}

function createPdfWindow() {
  pdfWindow = new BrowserWindow({
    show: false,
    width: 400,
    height: 200,
    webPreferences: { nodeIntegration: false, contextIsolation: true }
  });
  pdfWindow.loadURL('about:blank');
  // A renderer crash leaves a dead window; forget it so the next use makes a new one.
  pdfWindow.webContents.on('render-process-gone', () => {
    try { if (pdfWindow && !pdfWindow.isDestroyed()) pdfWindow.destroy(); } catch { /* gone */ }
    pdfWindow = null;
  });
}

/** The hidden printer-enumeration window, made again if a crash took it. */
function getPdfWindow() {
  if (!pdfWindow || pdfWindow.isDestroyed()) createPdfWindow();
  return pdfWindow;
}

// ── The one window (src/app-window.js) ──

/**
 * Bring it up on `page` (src/window-actions.js PAGES). Without a page it stays where the person is; a new one
 * starts at home, or at the setup on a computer that is not set up yet.
 */
function openWindow(page = '', card = '') {
  // No window: the app is still starting, or its start failed and there never will be one. Then the repair box
  // is all there is to see, so whoever opens the app, clicks its notice or its icon gets it (again).
  if (!appWindow) { sayStartFailed(); return; }
  appWindow.open({ page: page || (roles.setupDone || appWindow.isOpen() ? '' : 'setup'), card });
}

/** The page that what is wrong right now needs: what a click on a notice wants to see. */
function openAtTrouble() {
  let id = '';
  try { id = answer(windowFacts.read()).id; } catch { id = ''; }
  openWindow(pageFor(id));
}

/** The Electron id of the monitor the TV is, or null (no such job, or it is not there). */
function tvMonitorId() {
  const tv = roles.display ? findDisplay(require('electron').screen.getAllDisplays(), display.info().monitor) : null;
  return tv ? tv.id : null;
}

/** The usual club hours, as the print server has them (Wednesday 3:30 to 10 pm). Nobody to ask: yes, so nothing is kept quiet. */
function inClubHours() {
  try { return serverModule.inStationWindow() !== false; } catch { return true; }
}

/** What the small card goes by (src/corner-card.js): the window's own facts and answer, looked at once. */
function cardFacts() {
  const facts = windowFacts.read();
  const says = answer(facts);
  // The label printer is off between clubs: the card would come back every 15 minutes all week.
  const quiet = nobodyDue(facts, inClubHours());
  return {
    prints: roles.print === true && roles.setupDone === true && !(quiet && CAN_WAIT.has(says.id)),
    answer: says,
    windowSeen: appWindow.inFront(), // left open behind the check-in page it tells nobody anything
    // With the TV gone its page is only a window on this monitor, the one with the check-in page.
    screenUp: facts.screen.up === 'yes' && facts.screen.tv !== 'gone',
    screenMonitorId: tvMonitorId() ?? undefined,
    shutdownCardUp: Number.isFinite(facts.screen.turnsOffAt),
    night: quiet ? 'another day' : facts.night.phase,
    tagsWaiting: facts.labels.waiting,
    updatedAt,
  };
}

/** Could not come up at all (its page is missing, or crashed twice). Everything else goes on. */
function windowFailed() {
  dialog.showMessageBox({
    type: 'warning', title: APP_NAME, message: 'The KVBC Awana window could not open.',
    detail: 'Name tags and the TV go on as they are. Click the icon near the clock with the right mouse button for the menu.',
  }).catch(() => {});
}

const notices = createNotices({ Notification, open: openAtTrouble, log: (m) => console.warn(m) });

/** Everything the window shows, from one look at the facts. */
function windowState(facts) {
  const says = answer(facts);
  return { answer: says, scene: scene(facts, says), about: about(facts) };
}

// ─── Tray ─────────────────────────────────────────────────────────────────────

/** The picture near the clock: the printer, with a warning sign while something needs a person. */
function trayPicture(trouble) {
  // One file in the size that Windows asks for at the main monitor's scaling (src/tray-picture.js).
  const { scaleFactor } = require('electron').screen.getPrimaryDisplay();
  const picture = (sign) => trayImage(nativeImage, path.join(__dirname, 'build'), scaleFactor, sign);
  const sign = trouble ? picture(true) : null;
  if (sign && !sign.isEmpty()) return sign;
  return getIconPath() ? picture(false) : nativeImage.createEmpty();
}

/** Another scaling, or another main monitor: the picture in its size. */
function paintTray() {
  if (tray) tray.setImage(trayPicture(trayNow.trouble));
}

/** The tray says what the window says. Looked at every few seconds, painted only when it changed. */
function lookForTray() {
  let next = { line: '', trouble: false };
  try { const facts = windowFacts.read(); next = trayLook(facts, answer(facts), inClubHours()); } catch { /* nothing to say yet */ }
  if (next.line === trayNow.line && next.trouble === trayNow.trouble) return;
  trayNow = next;
  refreshTray();
}

let trayFault = '';   // why the last menu could not be made, '' when it was
/**
 * The icon near the clock and its menu, made or made again. Never throws: who calls it may be putting a new
 * version in, starting the part that prints or fixing the printer, and none of those may stop halfway because
 * of a menu. A menu that cannot be made stays as it was, and the log says why (once, until one works again).
 */
function buildTray(config) {
  try {
    makeTray(config);
    trayFault = '';
  } catch (e) {
    const what = String((e && e.message) || e);
    if (what !== trayFault) console.error('[tray] The menu could not be made:', e);
    trayFault = what;
  }
  windowChanged();   // whatever changed the menu may change the window too
}

function makeTray(config) {
  const icon = trayPicture(trayNow.trouble);

  if (!tray) {
    tray = new Tray(icon);
    // One click: the window, on a computer that prints, a TV computer and one not set up.
    tray.on('click', () => openWindow());
  } else {
    tray.setImage(icon);
  }

  const failed = roles.print && serverState.status === 'failed';
  const named = roles.name ? `${APP_NAME}: ${roles.name}` : APP_NAME;
  const tip = [named];
  const up = roles.display && display && display.isRunning() ? display.statusLine() : '';
  if (failed) tip.push('Name tags are not printing. Click to see why.');
  else if (!roles.setupDone) tip.push('Not set up yet. Click to set it up.');
  else if (trayNow.line && (roles.print || trayNow.trouble)) tip.push(trayNow.line); // a TV computer's own line says more
  if (up) tip.push(up);
  // This computer's row on /settings (src/device-sync.js).
  const dev = deviceSync ? deviceSync.status() : null;
  if (dev && dev.state === 'signed-out' && !/signed (out|in)/.test(trayNow.line)) tip.push('Signed out. Click to sign in.');
  if (dev && dev.pending) tip.push('Name tags turn off once the last label prints');
  if (updateState.downloaded) tip.push('Update ready, restarting...');
  else if (updateState.progressLine) tip.push(updateState.progressLine);
  // Windows cuts a tray tooltip at 127 characters: the last lines go, not half a word.
  while (tip.length > 2 && tip.join('\n').length > 127) tip.pop();
  if (tip.join('\n').length > 127) tip[0] = APP_NAME;
  tray.setToolTip(tip.join('\n').slice(0, 127));

  // Owner 2026-11-08: the menu was messy. Native Windows menu kept; short
  // status at the top, warnings stay top-level, the rest in four groups:
  // Screen, Cast, Printing, App (Quit last).
  const groups = roles.display && display && display.isRunning() ? display.menuGroups() : null;
  const stationItems = roles.print ? stationFace.stationMenuItems(stationView()) : [];
  const stationItem = (item) => (item.action
    ? { label: item.label, enabled: item.enabled !== false, click: () => stationClick(item.action) }
    : { label: item.label, enabled: false });
  const isWarning = (item) => item.label.startsWith('⚠');

  const template = [{ label: `Open ${APP_NAME}`, click: () => openWindow() }];
  if (roles.name) template.push({ label: roles.name, enabled: false });
  const statusLines = [];
  if (groups) statusLines.push(groups.status);
  if (roles.print && !failed && roles.setupDone && trayNow.line) statusLines.push(trayNow.line);
  for (const line of statusLines.slice(0, 2)) template.push({ label: line, enabled: false });

  // Warnings, always top-level.
  if (!roles.setupDone) {
    template.push({ label: 'Set up this computer...', click: () => openWindow('setup') });
  }
  if (dev && dev.state === 'signed-out') {
    template.push({ label: '⚠ This computer is signed out: sign in...', click: () => openWindow('sign') });
  }
  // Cast takes this computer's own sign-in (not the lobby page's). Without one its TV
  // screen can only say "needs to be signed in", so say where to do it, here and in the
  // Cast menu (owner 2026-11-11: "there's no option to sign it in").
  const castNeedsSignIn = Boolean(groups && roles.setupDone && roles.display && !(dev && dev.state === 'signed-out') && !deviceSession());
  const castSignIn = { label: '⚠ Cast needs this computer signed in: sign in...', click: () => openWindow('sign') };
  if (castNeedsSignIn) template.push(castSignIn);
  if (failed) {
    template.push({ label: '⚠ Name tags are not printing: see why...', click: () => openWindow('home') });
  } else if (roles.print && roles.setupDone && !config.printerName) {
    template.push({ label: '⚠ No label printer is chosen: choose it...', click: () => openWindow('printer') });
  }
  for (const item of stationItems.filter(isWarning)) template.push(stationItem(item));
  if (dev && dev.pending) {
    template.push({ label: 'Name tags turn off once the last label prints', enabled: false });
  }
  if (groups) template.push(...groups.warnings);

  template.push({ type: 'separator' });

  if (groups) {
    template.push(groups.settingsItem);
    template.push({ label: 'Screen', submenu: groups.screen });
    if (castNeedsSignIn) groups.cast.unshift({ label: 'Sign this computer in (needed for Cast)...', click: () => openWindow('sign') }, { type: 'separator' });
    template.push({ label: 'Cast', submenu: groups.cast });
    template.push({ type: 'separator' });
  }

  if (roles.print) {
    const printing = [
      { label: `Printer: ${config.printerName || '(system default)'}`, enabled: false },
      { label: `Print server: http://localhost:${PORT}`, enabled: false },
      ...stationItems.filter((i) => !isWarning(i)).map(stationItem),
      {
        // The easy button. When the server is down this (re)starts it in one
        // click; when it's up, it's a harmless restart for "when in doubt",
        // after the tag that is printing.
        label: failed ? '▶ Start printing' : 'Restart the part that prints',
        click: failed ? () => { startPrinting().catch((e) => console.warn('[server]', e && e.message)); } : restartFromTray
      },
      {
        // Owner 2026-12-09: switches the laptop's Bluetooth off and on and waits for the
        // label printer to come back (print-server/printer-repair.js). The app also does
        // it by itself when the printer drops; this is the button for "do it now".
        label: printerRepairRunning ? 'Fixing the label printer connection…' : 'Fix the label printer connection',
        enabled: !failed && !printerRepairRunning,
        click: () => fixPrinterConnection()
      },
    ];
    // The deeper reset needs Windows' permission once (owner 2026-12-09: "One-time setup").
    if (process.platform === 'win32' && !failed && fullResetState && fullResetState !== 'ready') {
      printing.push({
        label: fullResetState === 'old' ? 'Update the full printer reset…' : 'Set up the full printer reset…',
        enabled: !fullResetSettingUp,
        click: () => setUpFullPrinterReset()
      });
    }
    if (config.checkinUrl) {
      printing.push({
        label: 'Open Check-in Page',
        click: () => openExternalSafely(config.checkinUrl, 'tray menu')
      });
    }
    template.push({ label: 'Printing', submenu: printing });
    template.push({
      // Printer, labels, name tags, schedule, diagnostics: all on the one page.
      label: 'Settings page...',
      click: () => openExternalSafely(SETTINGS_URL, 'tray menu')
    });
    template.push({ type: 'separator' });
  }

  const appMenu = [{ label: `Version ${app.getVersion()}`, enabled: false }];
  // Update status: always show exactly where the auto-updater is.
  if (autoUpdater && app.isPackaged) {
    if (updateState.downloaded) {
      // Automatic now (see scheduleAutoInstall) — this is no longer a click
      // target, just a status line for "yes, it's about to restart itself".
      appMenu.push({
        label: 'Update ready, restarting...',
        enabled: false
      });
    } else if (updateState.available) {
      appMenu.push({ label: updateState.progressLine || `Downloading update v${updateState.available}...`, enabled: false });
    } else if (updateState.error) {
      appMenu.push({ label: updateState.error, enabled: false });
    } else if (updateState.checking) {
      appMenu.push({ label: 'Checking for updates…', enabled: false });
    } else {
      appMenu.push({
        label: updateState.upToDate ? '✓ Up to date. Check again' : 'Check for updates',
        click: () => autoUpdater.checkForUpdates().catch(() => { /* offline */ })
      });
    }
  }
  appMenu.push({ type: 'separator' });
  appMenu.push({
    label: 'Start with Windows', type: 'checkbox', checked: autostartOn(), enabled: app.isPackaged,
    click: (item) => setAutostart(item.checked),
  });
  if (roles.setupDone) appMenu.push({ label: 'Set up this computer...', click: () => openWindow('setup') });
  appMenu.push({ label: 'Open the log', click: () => openTheLog() });
  template.push({ label: 'App', submenu: appMenu });

  template.push({ type: 'separator' });
  template.push({
    label: 'Quit',
    // Quitting stops label printing for the night (owner 2026-11-29): 'before-quit' asks first.
    click: () => app.quit()
  });

  tray.setContextMenu(Menu.buildFromTemplate(template));
}

// Asked by every way a person can quit; an update, a repair and a changed job set app.isQuitting first.
const quitQuestion = createQuitQuestion({
  wanted: () => roles.print === true,
  ask: (box) => dialog.showMessageBox(box),
  quit: () => { app.isQuitting = true; app.quit(); },
});

// ─── Start with Windows (both roles) ─────────────────────────────────────────
// One login item for the whole app: config.json's launchOnBoot (default on),
// the key the printer's setup always owned. The display's "Start with
// Windows" switch and the tray's checkbox write the same key.

function autostartOn() {
  if (!app.isPackaged) return false;
  return (currentConfig || loadConfig() || {}).launchOnBoot !== false;
}

function setAutostart(on) {
  if (!app.isPackaged) return;
  currentConfig = saveConfig({ launchOnBoot: on === true });
  applyLoginItemSettings(currentConfig);
  refreshTray();
}

// ─── Port conflict handling ──────────────────────────────────────────────────
// Another program (a second copy of the server, say) can hold port 3456 on
// boot. Detect the squatter, name it, and offer a one-click stop — the old
// behaviour was five silent retries and then nothing.

// isPortFree (the address the print server really uses, 127.0.0.1) and findPortOwner (off the
// main thread) are in src/server-watch.js.

function stopPortOwner(owner) {
  try {
    // Kill the whole process tree.
    execFileSync('taskkill', ['/PID', String(owner.pid), '/T', '/F'], { timeout: 10000, windowsHide: true });
    return true;
  } catch (e) {
    console.warn('[port] Could not stop process:', e.message);
    return false;
  }
}

/**
 * Is another program in the way? Says so (true), and asks a person who is there whether to stop it. One
 * question at a time. A press while its box waits for a click takes that box away and brings a new one: the
 * old one can lie behind the check-in page, where nobody sees it, and a box cannot be called to the front.
 * While the answer is being carried out a press brings nothing.
 */
let portQuestion = null;   // { box }: what takes the box away (an AbortController), null while the answer is carried out
async function resolvePortConflict({ asked = false } = {}) {
  const before = portQuestion;   // the one that was there when the person pressed
  if (process.platform !== 'win32') return false;
  if (await serverWatch.isPortFree(PORT)) return false;
  const owner = await serverWatch.findPortOwnerFirst(PORT);
  const desc = owner ? `${owner.name} (PID ${owner.pid})` : 'another program';
  if (isAutoStart && !asked) {
    // Nobody is at the keyboard on a login-item auto-start: a modal here held
    // the whole boot, server included, until someone clicked. Go on; the
    // server's own start fails on the busy port and says so once (startServer),
    // the window shows it, and the watchdog retries every minute until the
    // port is free or a person presses Start printing.
    console.warn(`[port] Port ${PORT} is in use by ${desc}; auto-start continues without the dialog.`);
    return true;
  }
  if (portQuestion) {
    // One that came during the two looks above (two presses at once) is in front already.
    if (portQuestion !== before || !portQuestion.box) return true;
    portQuestion.box.abort();
  }
  const mine = { box: null };
  portQuestion = mine;
  /** The box, about this program: true for "Stop it". One that was taken away says nothing any more. */
  const ask = async (program, detail) => {
    mine.box = new AbortController();
    try {
      const { response } = await dialog.showMessageBox({
        type: 'warning',
        title: APP_NAME,
        message: `Name tags cannot print. Another program is in the way: ${program}.`,
        detail,
        buttons: ['Stop it', 'Leave it'],
        defaultId: 0,
        cancelId: 1,
        signal: mine.box.signal,
      });
      return response === 0 && portQuestion === mine;
    } finally { mine.box = null; }
  };
  // The box is shown beside the start, never in front of it: after an update nobody is at the
  // desk to click, and a start that waited for the click held back the server, the TV and this
  // computer's settings row. The server starts at once (and the watchdog retries it each minute);
  // a click on "Stop it" stops the other program and starts the server again.
  ask(desc, 'This is usually an older copy of this app that is still running. Stop it, so that name tags can print?').then(async (yes) => {
    if (!yes) return;
    // The box may have sat on screen while the watchdog started the server, or the other program may
    // be gone or changed. src/server-watch.js decides: it stops only the same program (number and
    // name), starts the server when the port is free, and otherwise says what is in the way.
    await serverWatch.stopItAndContinue(owner, {
      serverRunning: () => serverState.status === 'running',
      isPortFree: () => serverWatch.isPortFree(PORT),
      lookNow: () => serverWatch.findPortOwnerQuick(PORT),
      stop: stopPortOwner,
      ask: (program) => ask(`${program.name} (PID ${program.pid})`, 'Stop it, so that name tags can print?').catch(() => false),
      wait: (ms) => new Promise((r) => setTimeout(r, ms)),
      start: () => startServer(loadConfig() || {}),
      say: (message) => dialog.showMessageBox({ type: 'warning', title: APP_NAME, message, buttons: ['OK'] }).catch(() => {}),
    });
  }).catch((e) => console.warn('[port] The question box failed:', e && e.message)).finally(() => {
    if (portQuestion !== mine) return;   // a press asked it anew: that one is the question now
    portQuestion = null;
    if (corner) corner.forget();   // "Answer the question on the screen." is no longer so
  });
  return true;
}

/** "Start printing", from the window and the tray. When another program is in the way, the person is asked first. */
async function startPrinting() {
  if (startFailureKind === 'listen' && await resolvePortConflict({ asked: true })) return 'in the way';
  startServer(currentConfig || loadConfig() || {}, { stay: true });
  return 'started';
}

/**
 * "Restart printing", from the window and the tray: Start printing, but never under a name tag that is
 * printing or waiting its turn. After a minute of waiting nothing is restarted: 'busy'. Pressed twice (or in
 * both places) it is one restart.
 */
const RESTART_WAIT_MS = 60 * 1000;
let restarting = null;
function restartPrinting() {
  const go = async () => {
    for (const end = Date.now() + RESTART_WAIT_MS; serverBusy();) {
      if (Date.now() >= end) return 'busy';
      await new Promise((r) => { setTimeout(r, 1000); });
    }
    return startPrinting();
  };
  if (!restarting) restarting = go().finally(() => { restarting = null; });
  return restarting;
}

function restartFromTray() {
  restartPrinting().then((how) => { if (how === 'busy') notices.tell(NOTICES.busy); }, (e) => console.warn('[server]', e && e.message));
}

// ─── Print server ─────────────────────────────────────────────────────────────

// How the last start failed: 'listen' (the port stayed busy; the watchdog tries again), 'start' (the code
// could not load: its own box and the repair installer) or 'settings' (it loaded, and then something else
// stopped it, which installing it again would not cure). Only 'listen' is repeated. src/server-watch.js.
let startFailureKind = null;
const startRetry = serverWatch.createStartRetry();

function startServer(config, opts) {
  if (!roles.print) return;  // a display-only computer runs no print server
  // The watchdog's quiet retry of a failed listen counts itself; any other start (a person's click,
  // the launch, the restart of a hung server) starts the count over.
  // `stay`: a start that fails brings no window up. It is long after the launch, somebody may be typing on
  // the check-in page, and the notice says it, with the small card or the place where it was asked for.
  const quietly = Boolean(opts && opts.retry === true);
  if (quietly) startRetry.begin(); else startRetry.reset();
  // The caller's copy of config.json can be old: the settings page saves a new printer straight
  // to the file. Restarting with the old copy put the previous printer back.
  const onDisk = loadConfig();
  if (onDisk) { config = onDisk; currentConfig = onDisk; }
  if (serverInstance) {
    // The server that is really bound, whichever listen attempt got there
    // (the object startListening() returns is only the first attempt's).
    if (serverModule && serverModule.stopListening) serverModule.stopListening();
    else serverInstance.close();
    serverInstance = null;
  }
  lastHealth = null;   // what the one before it said is not about this one
  healthMisses = 0;    // nor are the calls it did not answer
  // The FULL print server (roster enrichment, dedup, history, live-channel relay,
  // phone check-in) is the ONLY server. @napi-rs/canvas ships prebuilt
  // N-API binaries, so the old "native module didn't load" failure mode is
  // gone — and if the server still fails, we show it loudly instead of
  // silently degrading to a feature-poor fallback like pre-5.0 builds did.
  let loading = true;
  try {
    const fullServerDir = app.isPackaged
      ? path.join(process.resourcesPath, 'print-server')
      : path.join(__dirname, '..', 'print-server');
    const fullServerPath = path.join(fullServerDir, 'server.js');
    if (config.printerName) process.env.PRINTER_NAME = config.printerName;
    serverModule = require(fullServerPath);
    loading = false;
    // The require cache keeps this module alive across restarts, so its
    // load-time state (printer name from env, config.json snapshot) goes
    // stale the moment settings change — and is EMPTY when the server starts
    // before first-time setup. Push the current truth into the live module.
    if (serverModule.setPrinterName) serverModule.setPrinterName(config.printerName || '');
    // The sync session and display key are kept with safeStorage, never in config.json
    // (10.14.0): plain text left there by an older version moves out
    // on this first call. Before applySavedConfig, which lays them over config.json.
    if (serverModule.useSecretStorage) {
      try { serverModule.useSecretStorage({ safeStorage }); } catch (e) { console.warn('[secrets] could not start:', e && e.message); }
    }
    if (serverModule.applySavedConfig) serverModule.applySavedConfig(loadConfig() || {});
    // Operator alerts (#3 contract drift, etc.): the server decides WHEN,
    // this shell decides HOW: a system notification, so it lands even when
    // no window is open.
    if (serverModule.setOpsAlertHandler) serverModule.setOpsAlertHandler(({ title, body }) => notices.tell({ title, body }));
    if (updateState.available) serverModule.setLatestVersion(updateState.available);
    serverInstance = serverModule.startListening();
    // The bind is asynchronous and retries a busy port for about 20 s, so
    // "running" is said only once it is true. Until 7.11.1 the tray said
    // Running the moment the module loaded, and a port still held by a
    // previous instance left labels unprintable behind a green tray icon,
    // with the failure on a console no packaged app shows. A quiet retry is no
    // start yet: until it really listens, name tags are still not printing.
    if (!quietly) serverState = { status: 'starting', error: null };
    console.log('[server] Print server starting from', fullServerDir);
    const started = serverInstance;
    (started.ready || Promise.resolve(started)).then(() => {
      if (serverInstance !== started) return;   // restarted meanwhile
      serverState = { status: 'running', error: null };
      startFailureKind = null;
      console.log('[server] Print server is listening on port', PORT);
      if (currentConfig) buildTray(currentConfig);
      // Name tags are taken from the service only now (ensureStation): those that waited come out within seconds.
      ensureStation().catch(() => {});
      // Asked now, not at the next minute: practice mode is known from nowhere else, and "Ready" waits for it.
      probeServer(5000).catch(() => {});
      // It took the watchdog's retries to get here: say it is back, once.
      if (startRetry.running()) notices.tell(NOTICES.back);
    }, (err) => {
      if (serverInstance !== started) return;
      serverState = { status: 'failed', error: err && err.message ? err.message : String(err) };
      startFailureKind = 'listen';
      startRetry.ended();
      stopTakingTags();
      console.error('[server] Print server could not listen:', serverState.error);
      if (currentConfig) buildTray(currentConfig);
      // Told once. A retry of the watchdog that fails again stays quiet.
      if (startRetry.failureNotice()) notices.tell(NOTICES.stopped);
    });
  } catch (e) {
    const text = String((e && e.message) || e || 'unknown error');
    serverState = { status: 'failed', error: `${text}\n${(e && e.stack) || ''}` };
    startFailureKind = 'settings';
    startRetry.ended();
    stopTakingTags();
    console.error('[server] Print server failed to start:', e);
    // Code that cannot be loaded is the signature of an interrupted or
    // interleaved update: a missing file, a native part that is gone ("Cannot
    // find native binding"), a file cut off in the middle (a SyntaxError) — not
    // a bug the operator can screenshot their way out of. Offer the actual fix:
    // pull the full installer from the latest release and run it. Settings,
    // roster and history live in userData and survive the reinstall. Loading
    // reads nothing of a person's that can make it throw (print-server
    // config.js puts a damaged config.json right by itself); what comes after
    // it does, so a fault there never says that the install is broken, unless
    // it is a part that only then was asked for and is not there.
    if (loading || /cannot find (module|native binding)/i.test(text)) startFailureKind = 'start';
    if (startFailureKind !== 'start' || !offerRepairInstall(text.split('\n')[0].slice(0, 300))) {
      // The window says what is so and what to do; the fault itself is under "For the owner" and in the log.
      notices.tell(NOTICES.stopped);
      if (!(opts && opts.stay)) openWindow('home');
    }
  }
  if (currentConfig) buildTray(currentConfig);
}

// ─── Self-repair for a broken install ────────────────────────────────────────
// The site's stable link to the newest installer (/download/club-label-printer
// is the same target, for links made before 9.0.0).
const REPAIR_INSTALLER_URL =
  'https://awana.kvbchurch.org/download/kvbc-awana';

// The box is shown beside the start, once in a run; false when it has been already. A repair that did
// not work (sayRepairFailed) says to try again, so then it may be offered again. So it may on an app that
// has no window, once its box was closed: a person who opens the app must see something. Never while the box is
// still up or the repair is on its way: two boxes, or the 245 MB a second time.
let repairOffered = false;
function offerRepairInstall(errMessage, message) {
  if (repairOffered) return false;
  repairOffered = true;
  dialog.showMessageBox({
    type: 'error',
    title: `${APP_NAME}: the update needs repair`,
    message: message || 'The last update was cut short and part of the app is missing. No name tags can print until it is repaired.',
    detail: 'Repair now gets the whole app again. The settings, the list and the print history are kept.\n\nFor the person who looks after it: ' + errMessage,
    buttons: ['Repair now (download installer)', 'Open releases page', 'Close'],
    defaultId: 0,
    cancelId: 2,
  }).then(({ response }) => {
    if (response === 0) { downloadAndRunRepairInstaller(); return; }
    if (response === 1) shell.openExternal('https://github.com/patrick-simpson/kvbcawana/releases');
    if (!appWindow) repairOffered = false;
  }).catch(() => { /* dialog dismissed */ });
  return true;
}

// Downloads the full installer (Electron's net follows GitHub's redirects,
// plain https.get does not) to temp and launches it VISIBLY — the operator
// clicks through it, so nothing installs behind their back — then quits so
// NSIS can replace the app files.
// Before it is run, its sha512 must match the one the update feed names
// (src/repair-installer.js). The feed is read first, so a feed that cannot be
// read refuses before 245 MB are downloaded; a mismatch deletes the file.
// Limits (PRT2-SEC-05): the feed is a small text file and the installer about 245 MB, so
// a feed that stalls, or either one that runs on past its size, is stopped.
const REPAIR_FEED_TIMEOUT_MS = 30_000;
const REPAIR_FEED_MAX_BYTES = 1024 * 1024;
const REPAIR_DOWNLOAD_STALL_MS = 60_000;      // no bytes at all for a minute
const REPAIR_DOWNLOAD_TIMEOUT_MS = 20 * 60_000; // the whole download
const REPAIR_DOWNLOAD_MAX_BYTES = 300 * 1024 * 1024;

function fetchRepairFeed() {
  return new Promise((resolve, reject) => {
    const req = electronNet.request(repairInstaller.FEED_URL);
    let done = false;
    const end = (fn, v) => { if (done) return; done = true; clearTimeout(timer); fn(v); };
    const timer = setTimeout(() => { try { req.abort(); } catch { /* already over */ } end(reject, new Error('the update feed took too long')); }, REPAIR_FEED_TIMEOUT_MS);
    req.on('response', (res) => {
      if (res.statusCode !== 200) { end(reject, new Error('HTTP ' + res.statusCode)); return; }
      const parts = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > REPAIR_FEED_MAX_BYTES) { try { req.abort(); } catch { /* already over */ } end(reject, new Error('the update feed is too big')); return; }
        parts.push(c);
      });
      res.on('end', () => end(resolve, Buffer.concat(parts).toString('utf8')));
      res.on('error', (e) => end(reject, e));
    });
    req.on('error', (e) => end(reject, e));
    req.end();
  });
}

// The repair did not happen: what to do, in plain words; the fault itself goes to the log.
// Name tags may be printing meanwhile, so this box must not hold up the app.
function sayRepairFailed(why) {
  console.error('[repair] The installer was not run:', why);
  repairOffered = false;
  dialog.showMessageBox({
    type: 'warning', title: APP_NAME,
    message: 'The repair did not work. Nothing was changed.',
    detail: 'Check the internet, then try again. Or open this address in a browser and run the file it gives you:\n' + REPAIR_INSTALLER_URL,
    buttons: ['OK'],
  }).catch(() => {});
}

function downloadAndRunRepairInstaller() {
  fetchRepairFeed().then(
    (feedText) => downloadRepairInstaller(feedText),
    (err) => sayRepairFailed('the update feed could not be read, so the installer cannot be checked (' + ((err && err.message) || err) + ')')
  );
}

function downloadRepairInstaller(feedText) {
  // A fresh private folder and a random name, created exclusively (10.14.0): never a
  // fixed name in the shared temp folder that something else could own or swap.
  let where;
  try { where = repairInstaller.makeRepairPath(os.tmpdir()); } catch (e) {
    sayRepairFailed((e && e.message) || 'could not make a temp folder');
    return;
  }
  const dest = where.file;
  const file = fs.createWriteStream(dest, { flags: 'wx' });
  // The digest of the bytes as they arrived; the file is hashed again right before it
  // is opened, and both must match the feed.
  const streamHash = crypto.createHash('sha512');
  const request = electronNet.request(REPAIR_INSTALLER_URL);
  let failed = false;
  let stallTimer = null;
  let overallTimer = null;
  const fail = (why) => {
    if (failed) return;
    failed = true;
    clearTimeout(stallTimer);
    clearTimeout(overallTimer);
    try { request.abort(); } catch { /* already over */ }
    try { file.destroy(); } catch { /* ignore */ }
    try { fs.unlinkSync(dest); } catch { /* a half file must never be run */ }
    repairInstaller.removeRepairDir(where.dir);
    sayRepairFailed(why);
  };
  // A full disk or a locked temp file is an 'error' on the stream; with no
  // listener it would be an uncaught exception in the main process.
  file.on('error', (err) => fail(err.message || 'could not write the installer'));
  request.on('response', (response) => {
    if (response.statusCode !== 200) { fail('HTTP ' + response.statusCode); return; }
    const expected = Number([].concat(response.headers['content-length'] || [])[0]) || 0;
    let received = 0;
    if (expected > REPAIR_DOWNLOAD_MAX_BYTES) { fail('the installer is bigger than expected'); return; }
    const stalled = () => fail('download stalled');
    stallTimer = setTimeout(stalled, REPAIR_DOWNLOAD_STALL_MS);
    response.on('data', (chunk) => {
      if (failed) return;
      received += chunk.length;
      if (received > REPAIR_DOWNLOAD_MAX_BYTES) { fail('the installer is bigger than expected'); return; }
      clearTimeout(stallTimer);
      stallTimer = setTimeout(stalled, REPAIR_DOWNLOAD_STALL_MS);
      streamHash.update(chunk);
      file.write(chunk);
    });
    response.on('end', () => {
      clearTimeout(stallTimer);
      clearTimeout(overallTimer);
      if (failed) return;
      // A connection cut short can still end cleanly: running half an installer is worse than none.
      if (expected && received !== expected) { fail('download incomplete'); return; }
      const arrived = streamHash.digest('base64');
      file.end(() => {
        if (failed) return;
        if (!repairInstaller.digestsMatch(repairInstaller.parseFeedSha512(feedText), arrived)) {
          fail('Refused to run it: the downloaded installer does not match the checksum in the update feed.');
          return;
        }
        // Hashed again from disk immediately before it is opened: the file that runs is
        // the file that was checked.
        repairInstaller.verifyInstaller(dest, feedText).then((check) => {
          if (failed) return;
          if (!check.ok) { fail('Refused to run it: ' + check.reason + '.'); return; }
          return shell.openPath(dest).then((openErr) => {
            if (openErr) { fail(openErr); return; }
            app.isQuitting = true;
            app.quit();
          });
        });
      });
    });
    response.on('error', () => fail('download interrupted'));
  });
  request.on('error', (err) => fail(err.message || 'network error'));
  overallTimer = setTimeout(() => fail('the download took too long'), REPAIR_DOWNLOAD_TIMEOUT_MS);
  request.end();
}

// True when something is actually answering on the server port — the ground
// truth "is it running?", regardless of what this process thinks it started.
// What our own server says there is kept, with the time, for the window's facts.
async function probeServer(timeoutMs = 2500) {
  const { ok, body } = await askHealth(PORT, timeoutMs);
  if (ok && body && serverState.status === 'running') { lastHealth = { at: Date.now(), body }; windowChanged(); }
  return ok;
}

// The tray's word is checked against the port once a minute. Two misses in
// a row (the server died, or hung) restart it and say so; a server still
// starting, or one the shell already knows has failed, is left to its own
// retries. Until 7.11.1 nothing probed after launch, so a dead server kept
// its green tray icon all evening.
let healthMisses = 0;
async function watchServer() {
  // A server that could not listen (another program held the port) is tried again here, quietly,
  // up to a cap; the first failure was told, and so will be the coming back (startServer).
  if (roles.print && startRetry.shouldRetry(serverState.status, startFailureKind)) {
    healthMisses = 0;
    console.log(`[server] Print server is not running: starting it again (try ${startRetry.tries() + 1} of ${serverWatch.RETRY_MAX}).`);
    startServer(currentConfig || loadConfig() || {}, { retry: true });
    return;
  }
  if (!roles.print || serverState.status !== 'running') { healthMisses = 0; return; }
  const asked = serverInstance;
  if (await probeServer(5000)) { healthMisses = 0; return; }
  if (serverInstance !== asked) return;   // restarted while it was asked: that was the one before
  healthMisses += 1;
  windowChanged();
  console.warn(`[server] /health did not answer (${healthMisses} in a row)`);
  if (healthMisses < 2) return;
  healthMisses = 0;
  serverState = { status: 'failed', error: 'The print server stopped answering and is being restarted.' };
  if (currentConfig) buildTray(currentConfig);
  notices.tell(NOTICES.hung);
  startServer(currentConfig || loadConfig() || {}, { stay: true });
}
setInterval(() => { watchServer().catch((e) => console.warn('[server] health probe failed:', e.message)); }, 60_000).unref?.();

// Launching the app is the operator's "make it work" gesture — every entry
// point (fresh launch, second launch via the desktop shortcut) funnels
// through here: if nothing answers on the port, start the server.
async function ensureServerRunning(context) {
  if (!roles.print) return false;
  if (await probeServer()) return true;
  console.log(`[server] Nothing answering on port ${PORT} (${context}) — starting the print server.`);
  startServer(currentConfig || loadConfig() || {});
  return false;
}

// ─── What the window's buttons and pages do ───────────────────────────────────
// src/window-do.js says which button does what and what it answers; these are the parts only main.js can do.

/** Windows' printers (Electron's own list: no subprocess). */
async function listPrinters() {
  try {
    const printers = await getPdfWindow().webContents.getPrintersAsync();
    return printers.map((p) => ({ name: p.name }));
  } catch { return []; }
}

/** config.json, merged, and everything that runs is told. A new printer is used at once: nothing is restarted. */
function applyConfig(patch) {
  currentConfig = saveConfig(patch);
  if ('launchOnBoot' in patch) applyLoginItemSettings(currentConfig);
  if (roles.print && serverModule) {
    if (serverModule.applySavedConfig) serverModule.applySavedConfig(currentConfig);
    if ('printerName' in patch && serverModule.afterWake) serverModule.afterWake();   // look at the new one now
  }
  refreshTray();
}

/** The part that prints, once it has started: {ok}, or why not. A start takes up to half a minute (a busy port). */
async function printPartReady() {
  const started = serverInstance;
  if (!roles.print || !started || serverState.status === 'failed') return false;
  let timer = null;
  const late = new Promise((r) => { timer = setTimeout(() => r(false), 30 * 1000); });
  const ready = Promise.resolve(started.ready).then(() => true, () => false);
  try { return await Promise.race([ready, late]); } finally { clearTimeout(timer); }
}

/** A test tag: the whole way through, as a check-in's. Only src/window-do.js asks, for a person who pressed. */
async function sendTestTag() {
  if (!(await printPartReady())) return serverState.status === 'starting' ? 'starting' : 'bad';
  const { status, body } = await postLocal(PORT, '/canary', {}, 30 * 1000);
  if (status === 0) return 'unsure';
  const stage = body && Array.isArray(body.stages) ? body.stages.find((s) => s && s.stage === 'print') : null;
  if (stage && stage.passed === true) return 'sent';
  return stage && stage.outcomeUnknown === true ? 'unsure' : 'bad';
}

/** "Look again": the printer, the tags and the church service, all of them now. */
function lookAgain() {
  if (roles.print) {
    if (serverModule && serverModule.afterWake) serverModule.afterWake();
    ensureStation().catch(() => {});
    probeServer(5000).catch(() => {});
  }
  deviceSync.wake().catch(() => {});
}

/** checkForUpdates() resolves once the feed is read, so the updater's events have already set updateState. */
async function lookForUpdate() {
  updateMachine.apply('check-requested');
  try { await autoUpdater.checkForUpdates(); } catch { updateMachine.apply('check-failed'); }
  refreshTray();
}

/** "Put it in now": 'now', 'after' the tag that is printing (a minute at most), or 'later', when it is here. */
function installFromWindow() {
  // Not here yet: look now. 'update-downloaded' puts it in as it lands.
  if (!updateState.downloaded) { if (autoUpdater) autoUpdater.checkForUpdates().catch(() => { /* offline */ }); return 'later'; }
  // The window says so first. A tag that starts printing meanwhile is waited for too.
  const how = serverBusy() ? 'after' : 'now';
  setTimeout(() => scheduleAutoInstall({ version: updateState.downloaded }), 1500);
  return how;
}

function createDo() {
  return createWindowDo({
    roles: () => roles,
    printerName: () => (loadConfig() || {}).printerName || '',
    openCheckin: () => {
      const url = (loadConfig() || {}).checkinUrl || configStore.CHECKIN_URL;
      return isSafeExternalUrl(url) && openExternalSafely(url, 'the window');
    },
    openSettingsPage: () => openExternalSafely(SETTINGS_URL, 'the window'),
    openLog: openTheLog,
    testTag: sendTestTag,
    testTagSent: () => { testTagAt = Date.now(); windowChanged(); },
    fixPrinter: repairLabelPrinter,
    lookedAtPrinter: () => { stationClick('clear-check').catch(() => {}); },
    printing: () => (serverState.status === 'running' && healthMisses === 0 ? 'running' : serverState.status === 'starting' ? 'starting' : 'failed'),
    startPrinting,
    restartPrinting,
    setUpFullReset: runFullPrinterResetSetup,
    lookAgain,
    update: () => updateState,
    canUpdate: () => Boolean(autoUpdater && app.isPackaged),
    lookForUpdate,
    installUpdate: installFromWindow,
    startWithWindows: (on) => { setAutostart(on); return app.isPackaged; },
    display: () => display,
    appSignedIn: () => Boolean(deviceSession()),
    log: (m) => console.log(m),
  });
}

/** "For the owner". */
function ownerPage() {
  const config = loadConfig() || {};
  return {
    rows: ownerRows(windowFacts.read(), {
      address: `http://localhost:${PORT}`, serverError: serverState.error, stationError: stationState.error,
      history: stationView().history, logFile: appLog.file,
    }),
    startWithWindows: autostartOn() ? 'on' : 'off',
    tagPrinting: serverBusy(),   // what "Restart printing" would wait for, right now
    fullReset: { ready: 'ready', 'not-set-up': 'set up', old: 'old' }[fullResetState] || '',
    checkinUrl: config.checkinUrl || configStore.CHECKIN_URL,
  };
}

/** A yes or no question in Windows' own box, beside the work. Cancel is the default and Esc. */
function askInBox({ message, detail, yes }) {
  return dialog.showMessageBox({ type: 'question', title: APP_NAME, message, detail, buttons: [yes, 'Cancel'], defaultId: 1, cancelId: 1, noLink: true })
    .then(({ response }) => response === 0, () => false);
}

// ─── App lifecycle ────────────────────────────────────────────────────────────

// Deliberately NOT renamed alongside the v5.9.0 "Club Label Printer" rebrand
// (see changes.md), same as package.json's "name"/"appId" — this is the
// Windows taskbar-grouping/registry identity electron-builder's install and
// update machinery keys off, invisible to the operator either way. Changing
// it would make Windows treat the rebrand as a different app: a new install
// directory, a broken electron-updater upgrade path, and a stranded old copy
// nobody asked for. Only user-visible strings (window titles, tray text,
// shortcuts) changed.
app.setAppUserModelId('com.kvbc.awana-label-printer');

// ─── Roles: what runs on this computer ──────────────────────────────────────

const printServerDir = () => (app.isPackaged
  ? path.join(process.resourcesPath, 'print-server')
  : path.join(__dirname, '..', 'print-server'));

let printRoleStarted = false;

/**
 * Everything the printer app did at launch, now only when the print role is
 * on: the port check, the check-in extension, the server,
 * the release ping, the check-in page, the old-shortcut offer.
 * `turnedOn`: the role was just turned on, by the setup or from afar, in an app that was running already:
 * the check-in page does not come up by itself over the window that asks to print a test tag. That page
 * has a button for it (static/window/page-setup.js).
 */
async function startPrintRole({ turnedOn = false } = {}) {
  if (printRoleStarted) return;
  printRoleStarted = true;

  const oldBrandShortcuts = findOldBrandShortcuts();

  await resolvePortConflict(); // returns at once: the box, if any, is shown beside the start

  // The check-in extension goes in its folder before anything else here
  // (src/extension-sync.js); Chrome is restarted below when its files changed.
  installBundledExtension();

  const config = loadConfig() || {};
  currentConfig = config;

  // The server starts on EVERY launch of a print server — including the very
  // first one, before its printer is chosen. Without a configured printer it
  // prints to the system default until the setup save restarts it with the
  // chosen one.
  startServer(config);
  buildTray(config);
  startStationLoop();
  // The full printer reset's one-time setup (owner 2026-12-09): look, and offer it once.
  setTimeout(() => { offerFullPrinterReset().catch(() => {}); }, 20 * 1000).unref?.();

  // This launch changed the extension's files (the stub or an older version
  // replaced): restart Chrome once so it loads them, on the check-in page only,
  // at any hour (owner, 7.4.1, 2026-10-16 and 2026-12-12). Packaged builds
  // only; it replaces the startup open.
  const restartChromeNow = app.isPackaged && extensionState.action === 'updated'
    && !!config.printerName && isSafeExternalUrl(config.checkinUrl);

  if (!config.printerName) {
    // A computer that prints with no printer yet (an old config without one).
    if (roles.setupDone) openWindow('printer');
  } else if (restartChromeNow) {
    chromeRestart.restartChrome({
      url: String(config.checkinUrl).trim(),
      execFileSync, spawn, existsSync: fs.existsSync,
      openExternal: (u) => shell.openExternal(u),
      sleep: (ms) => new Promise(r => setTimeout(r, ms)),
      log: (m) => console.log(m),
    }).catch((e) => console.warn('[chrome] restart failed:', e && e.message));
  } else if (!turnedOn && !(isAutoStart || process.argv.includes('--updated'))) {
    // On login-item auto-start stay silent; only open the browser when a
    // person launched the app. The installer
    // relaunches after an update with --updated and no --auto-start: that is
    // not a person opening the app, and a second check-in tab in front of the
    // one in use would lose its walk-in and checked-out lists.
    openExternalSafely(config.checkinUrl, 'startup');
  }

  // Not awaited: on an unattended start (an update's relaunch, Windows'
  // sign-in) nobody clicks, and the display and /settings must not wait.
  offerShortcutCleanup(oldBrandShortcuts).catch((e) => console.warn('[shortcuts]', e && e.message));
}

/** The old-shortcut offers, once each. */
async function offerShortcutCleanup(oldBrandShortcuts) {
  // The app was renamed ("Awana Label Printer" until 5.9.0, "Club Label
  // Printer" until 9.0.0). The installer renames the shortcuts it made
  // itself, but not copies a person made; offer once.
  if (oldBrandShortcuts.length) {
    const { response } = await dialog.showMessageBox({
      type: 'info',
      title: 'App renamed',
      message: `This app is now called "${APP_NAME}" (same app, same settings — just the name).`,
      detail: 'Remove the shortcut(s) with its old name?\n\n' + oldBrandShortcuts.join('\n'),
      buttons: ['Remove old shortcut(s)', 'Keep them'],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) removeShortcuts(oldBrandShortcuts);
  }
}

/**
 * The print server's own sign-in, with the passphrase that was just typed (its /config/sync-login; it keeps
 * its session with safeStorage). Never throws. The passphrase is only handed through: not kept, not logged.
 * @returns {Promise<{ ok: boolean, reason?: 'not-started' | 'unreachable' | 'refused' }>}
 */
async function signPrintServerIn(passphrase) {
  const failed = (reason) => { console.warn('[setup] The print server could not sign in:', reason); return { ok: false, reason }; };
  if (!(await printPartReady())) return failed('not-started');
  const url = await syncSession.syncUrl();
  if (!url) return failed('unreachable');
  const { status } = await postLocal(PORT, '/config/sync-login', { passphrase, url }, 20 * 1000);
  if (status !== 200) return failed(status === 0 ? 'unreachable' : 'refused');
  console.log('[setup] The print server is signed in to the check-in website.');
  return { ok: true };
}

/** Everything that waits for a sign-in tries again now, not at the end of its own minute. */
function signedInNow() {
  if (roles.print) {
    if (serverModule && serverModule.afterWake) serverModule.afterWake();
    startStationLoop();
    ensureStation().catch(() => {});
  }
  if (deviceSync) deviceSync.start();
  if (screenBell) screenBell.reopen();
  refreshTray();
}

/**
 * Applies a checked roles change (rolesStore.checkRolesChange) and starts or
 * stops what it switches. The ONE path for a role change: the setup pages and
 * /settings' computer device (ROADMAP.md#kvbc-awana-one-app).
 * Turning print OFF restarts the app: the print server module, once loaded,
 * keeps club-night timers of its own that only a fresh process is rid of.
 */
async function applyRoles(next, { fromWizard = false } = {}) {
  const before = roles;
  roles = rolesStore.writeRoles(app.getPath('userData'), next);
  console.log('[roles] now', JSON.stringify(roles));
  const relaunch = before.print && !roles.print;
  // Cast that was up when the TV job was turned off does not come back with it, also not after a relaunch.
  if (roles.display && !before.display) display.forgetCast();
  if (!relaunch) {
    if (roles.print && !printRoleStarted) await startPrintRole({ turnedOn: true });
    if (roles.display && !display.isRunning()) display.start({ firstRun: fromWizard });
    if (roles.print) corner.start();   // after the screen, as at a start of the app (appReady)
  }
  if (!roles.display && display.isRunning()) display.stop();
  refreshTray();
  if (deviceSync) deviceSync.nudge();
  if (relaunch) {
    // The display comes back as it was, not as a person's launch (a three-hour Show now).
    if (display.isRunning()) display.prepareInstall();
    setTimeout(() => {
      app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--auto-start') });
      app.isQuitting = true;
      app.quit();
    }, 1500);
  }
  return { relaunch };
}

// A label printing, waiting its turn, or a phone check-in still to come
// (print-server/server.js isBusy()). No print server, never busy.
function serverBusy() {
  try { return Boolean(roles.print && serverModule && typeof serverModule.isBusy === 'function' && serverModule.isBusy()); } catch { return false; }
}

// ─── Online check-in P2: this computer as a print station ────────────────────
// The key pair is made once and kept only through safeStorage (print-server/
// station-keys.js); where safeStorage cannot encrypt the station role is
// REFUSED (fail closed: no key, no registration, the old paths carry on). The
// public key is registered with the Worker (no pairing step); only then does
// the print server switch to cloud mode (configureCloud: it takes its jobs from
// the Worker and the Worker publishes the tally), so a Worker that does not
// know stations yet changes nothing.

function stationView() {
  // The label puller's own, and those that nobody took from the service (print-server/tag-times.js).
  const check = serverModule && serverModule.cloudStatus ? ((serverModule.cloudStatus().jobs || {}).checkThePrinter || []).length + serverModule.tagTimes().unsure : 0;
  const keys = stationKeys ? stationKeys.status() : { history: 'locked' };
  return { station: stationState.state, error: stationState.error, history: historyNone && keys.history !== 'ready' ? 'none' : keys.history, check };
}

function setStation(next) {
  const changed = next.state !== stationState.state || (next.error || '') !== stationState.error;
  stationState = { state: next.state, error: next.error || '' };
  if (changed) { console.log('[station]', stationState.state, stationState.error); refreshTray(); }
}

const NOT_RUNNING = 'the print server is not running';
/**
 * Make the key, register it, and put the print server in cloud mode. Never throws. Cloud mode takes the name
 * tags from the service and posts each to this computer's own port, once: with nobody there, or another
 * program, the service was told that the tag is printed or dead, and the child had none. So tags are taken
 * only while our own print server really listens; until then they wait at the service (startServer).
 */
async function ensureStation() {
  if (!roles.print || !stationKeys || ensureStation.running) return;
  ensureStation.running = true;
  try {
    const k = await stationKeys.ensure();
    if (!k.ok) { setStation({ state: 'refused', error: k.error }); return; }
    const s = deviceSession();
    if (!s) { setStation({ state: 'signed-out' }); return; }
    roles = rolesStore.ensureDeviceId(app.getPath('userData'), roles);
    const r = await stationKeys.register({ base: s.url, session: s.session, stationId: roles.deviceId, name: roles.name || os.hostname() });
    if (!r.ok) { setStation({ state: r.reason === 'signed-out' ? 'signed-out' : 'waiting', error: r.reason }); return; }
    if (serverModule && serverModule.configureCloud && !ensureStation.configured && serverState.status === 'running') {
      const c = serverModule.configureCloud({
        stationId: roles.deviceId,
        ring: () => stationKeys.ring(),
        historyRing: () => stationKeys.historyRing(),
        historyPub: () => stationKeys.historyPub(),
      });
      ensureStation.configured = c && c.ok === true;
    }
    setStation({ state: ensureStation.configured ? 'ready' : 'waiting', error: ensureStation.configured ? '' : NOT_RUNNING });
  } catch (e) {
    console.warn('[station]', e && e.message);
    setStation({ state: 'waiting', error: e && e.message });
  } finally { ensureStation.running = false; }
}

/** The part that prints did not start: no name tag is taken any more. It listens again: ensureStation(). */
function stopTakingTags() {
  if (serverModule && serverModule.stopCloud) serverModule.stopCloud();
  ensureStation.configured = false;
  if (stationState.state === 'ready') setStation({ state: 'waiting', error: NOT_RUNNING });
}

/** The passphrase is at hand (the setup pages): open the history key with it and keep it. Never throws. {ok, reason} */
async function unlockHistoryKey(passphrase) {
  if (!roles.print || !stationKeys) return { ok: false, reason: 'not-started' };
  try {
    const s = deviceSession();
    if (!s) return { ok: false, reason: 'signed-out' };
    roles = rolesStore.ensureDeviceId(app.getPath('userData'), roles);
    const r = await stationKeys.unlockHistory({ base: s.url, session: s.session, stationId: roles.deviceId, passphrase });
    historyNone = !r.ok && r.reason === 'no-history-key';
    if (!r.ok && !historyNone) console.warn('[station] history key:', r.reason);
    refreshTray();
    return { ok: r.ok === true, reason: r.reason };
  } catch (e) { console.warn('[station] history key:', e && e.message); return { ok: false, reason: 'failed' }; }
}

function startStationLoop() {
  if (stationLoop) return;
  ensureStation().catch(() => {});
  let rounds = 0;
  stationLoop = setInterval(() => {
    rounds++;
    // Until it works, and then every ten minutes (a repeat register is harmless and keeps the Worker's row fresh).
    if (stationState.state !== 'ready' || rounds % 20 === 0) ensureStation().catch(() => {});
    const check = stationView().check;
    if (check !== stationChecked) {
      if (check > stationChecked) notices.tell(NOTICES.check);
      stationChecked = check;
      refreshTray();
    }
  }, 30 * 1000);
  if (stationLoop.unref) stationLoop.unref();
}

// "Fix it" in the window and the tray's "Fix the label printer connection" (owner 2026-12-09): the
// print server's Bluetooth repair. Null: one is going on already.
let printerRepairRunning = false;
async function repairLabelPrinter() {
  if (printerRepairRunning) return null;
  if (!serverModule || typeof serverModule.repairPrinter !== 'function') return { outcome: 'error', steps: [] };
  printerRepairRunning = true;
  refreshTray();
  let r = null;
  try { r = await serverModule.repairPrinter(); } catch (e) { console.warn('[printer-repair]', e && e.message); r = { outcome: 'error', steps: [] }; }
  // It worked, and the last look at the printer is from before: a new one first, so the window goes from
  // "Fixing the printer." straight to what is so, never back to "not connected". Not after one that did not
  // work: the old look still says it, and a new one could start the app's own repair over the words that
  // tell the person what to do.
  if (r && ['fixed', 'was-fine'].includes(r.outcome) && serverModule.lookAtPrinterNow) {
    try { await serverModule.lookAtPrinterNow(); } catch (e) { console.warn('[printer-repair] the look after it:', e && e.message); }
  }
  printerRepairRunning = false;
  await lookFullPrinterReset();
  return r;
}

/** From the tray: then Windows' own box with what happened, step by step. */
async function fixPrinterConnection() {
  const r = await repairLabelPrinter();
  if (!r) return;
  const good = r.outcome === 'fixed' || r.outcome === 'was-fine';
  dialog.showMessageBox({
    type: good ? 'info' : 'warning', title: APP_NAME,
    message: (r && r.message) || 'The repair could not run.',
    detail: r && r.steps && r.steps.length ? `What the app did:\n${r.steps.map((s) => `• ${s}`).join('\n')}` : undefined,
  }).catch(() => {});
}

// The full printer reset (print-server/printer-repair.js, step 3): restarts Windows'
// Bluetooth service, the printer's Bluetooth device and the print queue service. Those
// need an administrator, so it is set up ONCE (Windows asks), then a scheduled task runs
// it whenever the repair climbs that far. Offered once per version of the reset; the
// tray keeps "Set up the full printer reset…" until it is done.
let fullResetState = null;        // 'ready' | 'not-set-up' | 'old' | null (not looked yet)
let fullResetSettingUp = false;
const FULL_RESET_ASKED = path.join(app.getPath('userData'), 'printer-reset-asked.json');
async function lookFullPrinterReset() {
  if (process.platform !== 'win32' || !serverModule || typeof serverModule.checkFullPrinterReset !== 'function') return null;
  try { fullResetState = await serverModule.checkFullPrinterReset(); } catch { fullResetState = null; }
  refreshTray();
  return fullResetState;
}
async function offerFullPrinterReset() {
  if (!app.isPackaged || !roles.print) return;
  const state = await lookFullPrinterReset();
  if (state !== 'not-set-up' && state !== 'old') return;
  let asked = null;
  try { asked = JSON.parse(fs.readFileSync(FULL_RESET_ASKED, 'utf8')); } catch { asked = null; }
  if (asked && asked.state === state) return;
  try { fs.writeFileSync(FULL_RESET_ASKED, JSON.stringify({ state, at: new Date().toISOString() })); } catch { /* asked again next time */ }
  const { response } = await dialog.showMessageBox({
    type: 'question', title: APP_NAME, buttons: ['Set it up', 'Not now'], defaultId: 0, cancelId: 1,
    message: 'Let the app fully reset the label printer when it drops?',
    detail: 'When switching Bluetooth off and on is not enough, the app can restart Windows\' Bluetooth service, the printer\'s Bluetooth device and the print queue. Windows asks for permission once, now; after that it runs by itself. You can also do this later: tray icon → Printing → Set up the full printer reset.',
  });
  if (response === 0) await setUpFullPrinterReset();
}
/** Windows asks an administrator once. {ok, outcome}, or null: it is being asked already. */
async function runFullPrinterResetSetup() {
  if (fullResetSettingUp || !serverModule || typeof serverModule.setupFullPrinterReset !== 'function') return null;
  fullResetSettingUp = true;
  refreshTray();
  let r = null;
  try { r = await serverModule.setupFullPrinterReset(); } catch { r = { ok: false, outcome: 'failed' }; }
  fullResetSettingUp = false;
  await lookFullPrinterReset();
  return r;
}

/** From the tray, and from the one-time offer: then Windows' own box with how it went. */
async function setUpFullPrinterReset() {
  const r = await runFullPrinterResetSetup();
  if (!r) return;
  const words = r.ok
    ? 'The full printer reset is set up. The app will use it by itself when the label printer drops and the quick fixes do not help.'
    : (r.outcome === 'declined'
      ? 'Windows permission was not given, so the full reset is not set up. The quick fixes still run. Try again any time: tray icon → Printing → Set up the full printer reset.'
      : 'The full reset could not be set up. The quick fixes still run. Try again from the tray (Printing → Set up the full printer reset) with an administrator account.');
  dialog.showMessageBox({ type: r.ok ? 'info' : 'warning', title: APP_NAME, message: words }).catch(() => {});
}

async function stationClick(action) {
  if (action === 'wizard') { openWindow('sign'); return; }
  if (action === 'clear-check') {
    if (serverModule && serverModule.clearCheckThePrinter) serverModule.clearCheckThePrinter();
    stationChecked = 0;
    refreshTray();
    return;
  }
  if (action === 'import-history') {
    const { response } = await dialog.showMessageBox({
      type: 'question', title: APP_NAME, buttons: ['Import', 'Cancel'], defaultId: 1, cancelId: 1,
      message: 'Import this computer\'s history into the church\'s sealed history?',
      detail: 'Print history and attendance on this computer are sealed with the church\'s history key and sent to the check-in website. Nothing is removed here, and running it again stores nothing twice.',
    });
    if (response !== 0) return;
    const r = serverModule && serverModule.importLaptopHistory ? await serverModule.importLaptopHistory() : { ok: false, error: 'The print server is not running.' };
    dialog.showMessageBox({ type: r.ok ? 'info' : 'warning', title: APP_NAME, message: stationFace.importResultText(r) }).catch(() => {});
  }
}

// ─── This computer on /settings (src/device-sync.js) ─────────────────────────

/** The four keys /settings keeps for a computer (SCREEN_SPECS.computer). */
function deviceSettings() {
  const { hours } = display.info().settings;
  return { printRole: roles.print, displayRole: roles.display, displayFrom: hours.start, displayUntil: hours.end };
}

/**
 * The bearer for the screen registry: the app's own sign-in (the setup's,
 * safeStorage), else, on a print server, the print server's own (an 8.x
 * laptop that never ran the setup is still listed). None until setup is
 * done, so a computer half way through it is never changed from
 * outside.
 */
function deviceSession() {
  if (!roles.setupDone || !syncSession) return null;
  const own = syncSession.session();
  if (own) return { url: own.url, session: own.session };
  if (roles.print && syncClient) {
    // The print server's own sign-in (kept with safeStorage since 10.14.0, so asked of
    // the server); config.json only for a server older than that.
    const fromServer = serverModule && typeof serverModule.syncSignIn === 'function' ? serverModule.syncSignIn() : undefined;
    const c = fromServer !== undefined ? (fromServer ? { syncUrl: fromServer.url, syncSession: fromServer.session } : {}) : (loadConfig() || {});
    if (syncClient.isValidSyncUrl(c.syncUrl) && syncClient.isValidSession(c.syncSession)) return { url: c.syncUrl, session: c.syncSession };
  }
  return null;
}

/**
 * A change from /settings, through the paths the setup and the Settings
 * window take: the hours through display.configure, the roles through the
 * same check and applyRoles() as the setup window's own save (print off
 * restarts the app). device-sync.js never asks for print off while the print
 * server is busy; the check here refuses it anyway if a label started since.
 */
async function applyDeviceSettings(s) {
  const { hours } = display.info().settings;
  if (s.displayFrom !== hours.start || s.displayUntil !== hours.end) {
    display.configure({ hours: { start: s.displayFrom, end: s.displayUntil } });
  }
  if (s.printRole === roles.print && s.displayRole === roles.display) return { ok: true };
  const check = rolesStore.checkRolesChange(roles, { print: s.printRole, display: s.displayRole }, { printing: serverBusy() });
  if (!check.ok) return check;
  await applyRoles(check.roles);
  return { ok: true };
}

/** Awana Lobby Display goes once its hand-off is applied; tried each start until it is gone. */
function removeOldAppIfHandedOff() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  const userData = app.getPath('userData');
  const rec = handoff.readHandoffDone(userData);
  if (!rec || rec.oldAppRemoved === true) return;
  const run = (cmd, args) => new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout: 120000 }, (err, stdout) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout || '') });
    });
  });
  oldApp.removeOldApp({
    run,
    exists: (p) => { try { return fs.existsSync(p); } catch { return false; } },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    fromExe: rec.from && typeof rec.from.exe === 'string' ? rec.from.exe : null,
    log: (m) => console.log(m),
  }).then((r) => {
    console.log('[old-app]', JSON.stringify(r));
    handoff.markOldAppRemoved(userData, r);
  });
}

// Whatever throws while the app starts, the person gets the repair box and the
// updater is running (it is what can fix a half-copied install). The body is
// appReady() below, so a failure anywhere in it lands here, for every role.
app.whenReady().then(appReady).catch(startFailed);

let startFailureShown = '';   // the first line of what stopped the start, or '' = none did
function startFailed(e) {
  const text = String((e && e.message) || e || 'unknown error').split('\n')[0].slice(0, 300) || 'unknown error';
  console.error('[start] the app could not finish starting:', e);
  try { setupAutoUpdater(); } catch (err) { console.warn('[update] could not start after a failed start:', err && err.message); }
  if (startFailureShown) return;
  startFailureShown = text;
  sayStartFailed();
}

/** The app could not finish starting: the repair box, in the same words each time. Nothing while no start failed. */
function sayStartFailed() {
  if (!startFailureShown) return;
  offerRepairInstall(startFailureShown, 'KVBC Awana could not finish starting. It is still looking for an update that may fix it. If nothing changes in 15 minutes, use Repair now.');
}

async function appReady() {
  const userData = app.getPath('userData');
  // A repair installer run earlier has finished by now: its private temp folder goes.
  repairInstaller.sweepRepairDirs(os.tmpdir());
  createPdfWindow();
  setupAutoUpdater();

  // 1. What this computer is (src/roles.js), decided before anything writes
  // to userData: a roles.json, else the sound room's hand-off, else printer
  // data from Club Label Printer 8.x (a print server, never the setup or
  // the display), else a new install (the setup).
  const pendingHandoff = handoff.readHandoff(userData);
  const decided = rolesStore.decideStartRoles({
    saved: rolesStore.readRoles(userData),
    handoff: pendingHandoff,
    printerData: rolesStore.hasPrinterData(userData),
  });
  roles = decided.roles;
  if (pendingHandoff) {
    const applied = handoff.applyHandoff(userData, pendingHandoff);
    console.log('[handoff] Awana Lobby Display handed over:', JSON.stringify(applied));
    if (applied.applied) saveConfig({ launchOnBoot: pendingHandoff.startWithWindows });
  }
  if (decided.write) {
    try { roles = rolesStore.writeRoles(userData, roles); } catch (e) { console.warn('[roles] could not save:', e.message); }
  }
  console.log(`[roles] ${decided.source}:`, JSON.stringify(roles));

  // 2. The pieces both roles share.
  display = createDisplay({
    userData,
    staticDir: path.join(__dirname, 'static', 'display'),
    iconPath: getIconPath() || undefined,
    isPackaged: app.isPackaged,
    version: () => app.getVersion(),
    // Windows' sign-in start (the login item passes --auto-start; the sound
    // room app's own passed --autostart) is quiet: no three-hour Show.
    quietStart: isAutoStart || process.argv.includes('--autostart'),
    smoke: process.argv.includes('--display-smoke-test'),
    getAutostart: autostartOn,
    setAutostart,
    // A change in the display's Settings window goes up to /settings too.
    onChange: () => { refreshTray(); if (deviceSync) deviceSync.nudge(); },
    // A screen came up on this monitor: the window a person is working in stays in front of it.
    onShown: () => { if (appWindow) appWindow.keepInFront(); },
    // Cast turned off from the tray (owner 2026-11-08): the room closes at once, so the
    // old code joins nothing and nothing a presenter put up is kept (routes.md 10.18).
    onCast: (on) => {
      refreshTray();
      if (on) return;
      const sess = deviceSession();
      if (!sess || !syncClient) return;
      syncClient.syncRequest(sess.url, '/v1/cast/close', { method: 'POST', body: {}, session: sess.session })
        .then((r) => console.log('[cast] room closed:', r && r.status))
        .catch((e) => console.log('[cast] could not close the room:', e && e.message));
    },
    // The tray's "Clear the TV and show the code" (owner 2026-11-08; asks first since
    // 2026-11-29, display.js askCastReset): everything down, nobody connected,
    // the same code on the TV (routes.md 10.18 POST /v1/cast/reset).
    onCastReset: () => {
      const sess = deviceSession();
      if (!sess || !syncClient) return;
      syncClient.syncRequest(sess.url, '/v1/cast/reset', { method: 'POST', body: {}, session: sess.session })
        .then((r) => console.log('[cast] room reset:', r && r.status))
        .catch((e) => console.log('[cast] could not reset the room:', e && e.message));
    },
    // The tray's "Disconnect the presenter" (owner 2026-11-08): the phone or laptop is
    // let go, what is on the TV stays (routes.md 10.18 POST /v1/cast/kick).
    // Cast's own site (11.0.0, owner 2026-11-09): the TV page on cast.kvbchurch.org cannot
    // read the lobby's sign-in (another origin), so the display hands it this computer's
    // own (display.js castSession checks the caller first), the bare session string.
    castSession: () => {
      const sess = deviceSession();
      return sess && syncClient && syncClient.isValidSession(sess.session) ? sess.session : null;
    },
    onCastKick: () => {
      const sess = deviceSession();
      if (!sess || !syncClient) return;
      syncClient.syncRequest(sess.url, '/v1/cast/kick', { method: 'POST', body: {}, session: sess.session })
        .then((r) => console.log('[cast] presenter disconnected:', r && r.status))
        .catch((e) => console.log('[cast] could not disconnect the presenter:', e && e.message));
    },
    // The classroom screen's /settings preview (display/classroom-preview.js;
    // worker/src/routes.md 10.13), asked with this computer's own sign-in.
    classroomStage: async () => {
      const s = deviceSession();
      if (!s || !syncClient) return null;
      const res = await syncClient.syncRequest(s.url, '/v1/classroom/stage?from=app', { session: s.session });
      return res && res.ok ? res.body : null;
    },
  });
  syncClient = require(path.join(printServerDir(), 'sync-client.js'));
  syncSession = createSyncSession({ userData, safeStorage, syncClient });
  stationKeys = require(path.join(printServerDir(), 'station-keys.js')).createStationKeys({
    dir: userData, safeStorage, request: require(path.join(printServerDir(), 'cloud-request.js')).cloudRequest,
    log: (...a) => console.log(...a),
  });
  deviceSync = await createDeviceSync({
    userData,
    deviceId: () => {
      roles = rolesStore.ensureDeviceId(userData, roles);
      return roles.deviceId;
    },
    session: deviceSession,
    protocol: syncClient.protocol,
    request: (base, p, opts) => syncClient.syncRequest(base, p, opts),
    name: () => roles.name || os.hostname(),
    setName: async (name) => {
      const check = rolesStore.checkRolesChange(roles, { name });
      if (check.ok) await applyRoles(check.roles);
    },
    local: deviceSettings,
    apply: applyDeviceSettings,
    busy: serverBusy,
    report: () => appReport.read(app.getVersion(), updateState),
    // Every 2 minutes on the club evening, every 15 the rest of the week (owner 2026-11-03).
    clubEvening: () => require('./src/display/clubNight').clubEveningNow(new Date()),
    // The display log's tail for /settings (worker/src/routes.md 10.7a): display.js writes it here.
    // A computer that prints sends the app's log (the print server's lines are there); a screen only, the display's own.
    logTail: () => {
      const own = () => readLogTail(appLog.file);
      const screen = () => readLogTail(path.join(userData, 'display', 'display.log'));
      const first = roles.print ? own() : screen();
      return first.length ? first : (roles.print ? screen() : own());
    },
    onStatus: (st) => { console.log('[device]', st.state, st.pending ? `(held: ${JSON.stringify(st.pending)})` : ''); refreshTray(); if (askAgain) askAgain.heard(); },
    onSignedOut: (s) => {
      // The app's own sign-in is dropped, as a screen drops its session on a
      // 401; the print server's own (config.json) is the print server's.
      const own = syncSession.session();
      if (own && own.session === s.session) syncSession.signOut();
    },
    // An action from afar. Send to a TV (owner 2026-12-09; 12.6.0, docs/SEND-TO-TV.md):
    // a phone picked this computer's TV for a screen. Display role only; a Cast that is
    // on gives way to it in one change (showScreen closes its room), never castOff first:
    // that went by the screen before Cast, the Windows desktop outside the hours. The same
    // screen already up is left alone (display.showScreen never reloads it). Shown
    // WITHOUT the screen's defaults (`keepSettings`, IP-20261216-01): a phone never
    // changes this computer's hours or its shutdown.
    onAction: (action, data) => {
      if (action !== 'show-screen') return;
      if (!roles.display || !display) { console.log('[device] show-screen: this computer has no display role'); return; }
      const id = data && data.screen;
      if (!CHOOSABLE.some((s) => s.id === id)) { console.log('[device] show-screen: not a screen here:', id); return; }
      display.log('screen from a phone:', id);
      console.log('[device] show-screen:', id, display.showScreen(id, { keepSettings: true }));
      refreshTray();
    },
    log: (...a) => console.log(...a),
  });
  askAgain = createAskAgain({ ask: () => deviceSync.wake(), state: () => deviceSync.status().state });
  // The ring for this computer's actions (the Worker rings `screen-action` with its
  // id when one is queued): a hello at once instead of at the next 2 or 15 minute
  // one, so a phone's Send to a TV shows at once (12.6.0; 10.8.0-10.12.x had it
  // for the presentation's button). Only with the display role (its one action is the
  // display's). ONE socket, never a poll (the daily request budget); down = the next hello.
  {
    const wake = require(path.join(printServerDir(), 'station-wake.js'));
    const bellWanted = () => roles.display && roles.setupDone;
    screenBell = wake.startStationWake({
      signedIn: () => { const s = bellWanted() ? deviceSession() : null; return s ? { base: s.url, session: s.session } : null; },
      stationId: () => '',
      match: (data) => wake.isScreenRing(data, roles.deviceId),
      onWake: () => { if (deviceSync) deviceSync.wake(); },
      tag: '[device]',
      log: (m) => console.log(m),
    });
  }
  // A print computer stays awake in its club window (Windows' idle sleep only: a closed lid still
  // sleeps), and after any sleep looks at the printer, the sockets and the sign-in again (13.0.0).
  const { powerMonitor, powerSaveBlocker, screen } = require('electron');
  {
    const hold = powerHold.createPowerHold({
      blocker: powerSaveBlocker,
      wanted: () => !!(roles.print && serverModule && typeof serverModule.inStationWindow === 'function' && serverModule.inStationWindow()),
      log: (m) => console.log(m),
    });
    hold.update();
    setInterval(() => hold.update(), 60_000).unref?.();
    powerMonitor.on('resume', () => powerHold.afterResume({
      server: roles.print ? serverModule : null,
      bell: screenBell,
      station: () => { if (roles.print && stationKeys) ensureStation().catch(() => {}); },
      askAgain,
      hold,
      log: (m) => console.log(m),
    }));
  }
  // 3. The one window, and what it is made from. Each getter asks only what is known already; one that has
  // nobody to ask yet throws or gives undefined, and that reads "not known" (src/window-facts.js GETTERS).
  windowFacts = createWindowFacts({
    roles: () => roles,
    version: () => app.getVersion(),
    serverState: () => serverState,
    startFailureKind: () => startFailureKind,
    startGaveUp: () => startRetry.gaveUp(),
    healthMisses: () => healthMisses,
    health: () => lastHealth,
    tagSignIn: () => Boolean(serverModule.syncSignIn()),
    appSignIn: () => syncSession.status(),
    device: () => deviceSync.status(),
    station: () => stationState,
    cloud: () => serverModule.cloudStatus(),
    bell: () => screenBell.status(),
    printerName: () => loadConfig().printerName,
    printerLook: () => serverModule.printerLook(),
    repair: () => serverModule.printerRepairStatus(),
    repairAsked: () => printerRepairRunning,
    busy: () => (serverModule ? serverBusy() : undefined),
    tagsToday: () => tagsTodayFrom(serverModule.tonightCheckins()),
    testTagAt: () => testTagAt,
    tagTimes: () => serverModule.tagTimes(),
    displayInfo: () => (roles.display ? display.info() : undefined),
    displayFacts: () => display.facts(),
    schedule: () => display.calendar().schedule,
    feed: () => display.calendar().feed,
    clubNights: () => serverModule.clubNights(),
    update: () => updateState,
    updateReadyAt: () => updateReady.at,
    installing: () => installInFlight,
  });
  lookForTray();
  setInterval(lookForTray, 5000).unref?.();
  screen.on('display-metrics-changed', paintTray);
  setup = createSetup({
    staticDir: path.join(__dirname, 'static'),
    roles: () => roles,
    config: () => loadConfig() || {},
    display: () => display,
    signedIn: () => signedInWord(windowFacts.read().signIn, roles.print, stationView().history),
    hostname: () => os.hostname(),
    printers: listPrinters,
    printing: serverBusy,
    appSignIn: (passphrase) => syncSession.signIn(passphrase),
    printSignIn: signPrintServerIn,
    openHistory: unlockHistoryKey,
    signedInNow,
    applyRoles,
    saveConfig: applyConfig,
    ask: askInBox,
    log: (m) => console.log(m),
  });
  const windowDo = createDo();
  appWindow = createAppWindow({
    userData,
    pageFile: path.join(__dirname, 'static', 'window', 'index.html'),
    preload: path.join(__dirname, 'static', 'window', 'preload.cjs'),
    iconPath: getIconPath() || undefined,
    read: () => windowState(windowFacts.read()),
    broken: () => windowState(nothingKnown()),
    act: windowDo.do,
    setup,
    owner: ownerPage,
    tvMonitor: tvMonitorId,
    opened: () => askAgain.windowOpened(),
    closed: () => setup.windowClosed(),
    failed: windowFailed,
    idleSeconds: () => powerMonitor.getSystemIdleTime(),
    log: (m) => console.log(m),
  });
  // 4. The small card. A press on it goes the same checked way as one in the window. What it answers goes
  // back to the card, which alone decides whether the window opens (never for an answer that comes late).
  corner = createCornerCard({
    screen,
    BrowserWindow,
    read: cardFacts,
    act: windowDo.do,
    open: openWindow,
    staticFile: (name) => path.join(__dirname, 'static', name),
    log: (...a) => console.log(...a),
  });

  // The check-in page (owner 2026-11-29): a computer still set to TwoTimTwo's
  // check-in page is moved to the church's (src/config-store.js). Written once
  // here, before the print server reads config.json, so every reader agrees.
  try {
    if (configStore.migrateConfigFile(CONFIG_PATH)) console.log(`[config] check-in page moved to ${configStore.CHECKIN_URL}`);
  } catch (e) { console.warn('[config] could not save the new check-in page:', e && e.message); }

  const config = loadConfig() || {};
  currentConfig = config;
  applyLoginItemSettings(config);
  buildTray(config);

  // 5. The roles.
  // A print server that fails to start must not keep the display, the setup
  // or /settings from starting.
  try {
    if (roles.print) await startPrintRole();
  } catch (e) {
    console.error('[roles] print server failed to start:', e);
    startFailed(e);   // the repair box too (shown once); the screen and settings row still start below
  }
  try {
    if (roles.display) display.start();
  } finally {
    // The small card after the screen: with one monitor and both jobs it cannot know before then that the
    // TV picture is on this monitor, and "KVBC Awana was updated." stood on it for five seconds.
    if (roles.print) corner.start();
  }
  refreshTray();

  if (!roles.setupDone) openWindow('setup');
  removeOldAppIfHandedOff();
  // 6. This computer's row on /settings (does nothing until it is signed in
  // and set up, then says hello every two minutes).
  deviceSync.start();
}

app.on('second-instance', (event, argv) => {
  // Windows' own start-at-sign-in launch (--autostart) reaching a copy that is
  // already running is not a person opening the app: nothing to show.
  if (Array.isArray(argv) && (argv.includes('--auto-start') || argv.includes('--autostart'))) return;
  // Opening the app again (the Start menu or the desktop icon) while it runs
  // in the tray: the window, always. A print server: almost always "it isn't
  // printing", so make sure the server is actually up. A display: "show it"
  // too (the sound room app's rule), under the window on a one-monitor computer.
  if (roles.setupDone && roles.print) ensureServerRunning('app relaunched').catch(() => {});
  if (roles.setupDone && roles.display && display) display.requestShow();
  openWindow();
});

// Keep process alive for the tray when all windows are closed
app.on('window-all-closed', () => {
  if (!app.isQuitting) {
    // intentionally do nothing — app lives in tray
  }
});

app.on('before-quit', (event) => {
  // A person quits (the tray, a window's own menu): a computer that prints asks first, beside the work
  // (src/quit-question.js). An update, a repair and a changed job set isQuitting before they quit, and
  // Windows shutting down never comes here: none of those is asked.
  if (!app.isQuitting && roles.print) { event.preventDefault(); quitQuestion.asked(); return; }
  app.isQuitting = true;
  if (askAgain) askAgain.stop();
  if (corner) corner.stop();
  if (display) display.beforeQuit();
  if (screenBell) screenBell.stop();
  if (serverModule && serverModule.stopListening) serverModule.stopListening();
  else if (serverInstance) serverInstance.close();
  if (pdfWindow && !pdfWindow.isDestroyed()) pdfWindow.destroy();
});
