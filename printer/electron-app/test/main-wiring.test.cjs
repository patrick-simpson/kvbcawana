'use strict';
// main.js cannot run without Electron, so the rules that keep the roles apart
// are pinned at the source, the printer's way (scripts/test-config-store.cjs).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const display = fs.readFileSync(path.join(__dirname, '..', 'src', 'display', 'display.js'), 'utf8');
const page = fs.readFileSync(path.join(__dirname, '..', 'static', 'window', 'index.html'), 'utf8');
const signing = fs.readFileSync(path.join(__dirname, '..', 'static', 'window', 'bits.js'), 'utf8');
const preload = fs.readFileSync(path.join(__dirname, '..', 'static', 'window', 'preload.cjs'), 'utf8');

describe('main.js keeps the roles apart', () => {
  it('the print server starts only while the print role is on', () => {
    assert.match(main, /function startServer\(config, opts\) \{\n  if \(!roles\.print\) return;/);
    assert.match(main, /async function ensureServerRunning\(context\) \{\n  if \(!roles\.print\) return false;/);
    assert.match(main, /if \(roles\.print\) await startPrintRole\(\);/);
  });

  it('a restart of the print server reads config.json again, so a printer picked on the settings page stays picked', () => {
    const start = main.indexOf('function startServer(config, opts) {');
    const read = main.indexOf('const onDisk = loadConfig();', start);
    assert.ok(start > 0 && read > start && read < main.indexOf('const fullServerDir', start), 'read before anything else uses config');
    assert.match(main.slice(read, read + 120), /if \(onDisk\) \{ config = onDisk; currentConfig = onDisk; \}/);
  });

  it('the display starts only while the display role is on', () => {
    assert.match(main, /if \(roles\.display\) display\.start\(\);/);
    assert.match(main, /if \(!roles\.display && display\.isRunning\(\)\) display\.stop\(\);/);
  });

  it('the roles are decided before anything else writes to userData, and the window opens by itself only when setup is not done', () => {
    const ready = main.indexOf('app.whenReady().then');
    const decide = main.indexOf('rolesStore.decideStartRoles', ready);
    assert.ok(decide > ready);
    for (const later of ['await startPrintRole();', 'saveConfig({ launchOnBoot: pendingHandoff', 'createDisplay({']) {
      assert.ok(main.indexOf(later, ready) > decide, later);
    }
    assert.match(main, /if \(!roles\.setupDone\) openWindow\('setup'\);/);
  });

  it('updates install right away: no idle gate for either role', () => {
    assert.match(main, /setInterval\(check, UPDATE_EVERY_MS\)/);
    assert.match(main, /const UPDATE_EVERY_MS = 10 \* 60 \* 1000;/);
    assert.match(main, /if \(display\) display\.prepareInstall\(\);/);
    // The only wait is the fixed grace, or a busy poll capped at a minute.
    assert.match(main, /const AUTO_INSTALL_BUSY_CAP_MS = 60000;/);
    assert.doesNotMatch(main + display, /isVisible\(\)[^\n]*quitAndInstall|decideVisibility[^\n]*install/);
  });

  it('the display module never owns the updater, the single-instance lock or the login item itself', () => {
    assert.doesNotMatch(display, /electron-updater|requestSingleInstanceLock|setLoginItemSettings/);
  });
});

describe('the setup', () => {
  it('a narrow bridge: the names of WINDOW.md and nothing else', () => {
    const calls = [...preload.matchAll(/^\s{2,4}(\w+): /gm)].map((m) => m[1]);
    assert.deepEqual(calls, ['ready', 'onState', 'onPage', 'act', 'setup', 'state', 'printers', 'signIn', 'identify', 'save', 'finish', 'owner', 'close']);
    assert.deepEqual([...preload.matchAll(/require\('([^']+)'\)/g)].map((m) => m[1]), ['electron'], 'nothing a sandboxed preload lacks');
  });

  it('each of its calls is answered by src/app-window.js, which checks who asks, and by nobody else', () => {
    const win = fs.readFileSync(path.join(__dirname, '..', 'src', 'app-window.js'), 'utf8');
    const channels = [...preload.matchAll(/ipcRenderer\.(?:invoke|send)\('([^']+)'/g)].map((m) => m[1]);
    assert.equal(channels.length, 10, channels.join());
    for (const c of channels) {
      assert.ok(win.includes(`answer('${c}', `) || win.includes(`ipcMain.on('${c}', (event) => { if (fromWindow(event))`) || win.includes(`ipcMain.on('${c}', (event) => {\n    if (!fromWindow(event)) return;`), c);
      assert.ok(!main.includes(`'${c}'`), `${c} is not answered in main.js`);
    }
  });

  it('a strict CSP and the brand kit from the print server\'s mirror', () => {
    assert.match(page, /Content-Security-Policy" content="default-src 'none';/);
    // static/window is one folder deeper than static: three up is printer/ in development and resources/ installed.
    assert.match(page, /href="\.\.\/\.\.\/\.\.\/print-server\/public\/brand\/fonts\.css"/);
    assert.ok(fs.existsSync(path.join(__dirname, '..', '..', 'print-server', 'public', 'brand', 'fonts.css')));
  });

  it('never stores the passphrase: main.js only hands it through', () => {
    assert.match(signing, /box\.value = '';/);
    assert.doesNotMatch(main, /(saveConfig|applyConfig)\(\{[^}]*passphrase/);
    assert.doesNotMatch(main, /(let|const|var) \w*[pP]assphrase/, 'no copy of it is kept');
    assert.doesNotMatch(main, /console\.\w+\([^)]*passphrase/);
  });
});

describe('the repair installer download', () => {
  const start = main.indexOf('function downloadRepairInstaller');
  const body = main.slice(start, main.indexOf('function probeServer', start));
  it('handles a write error and never runs an incomplete file', () => {
    assert.match(body, /file\.on\('error'/);
    assert.match(body, /received !== expected/);
    assert.match(body, /fs\.unlinkSync\(dest\)/);
  });
  it('the feed and the download have a time limit and a size cap (PRT2-SEC-05)', () => {
    const feed = main.slice(main.indexOf('function fetchRepairFeed'), main.indexOf('function downloadAndRunRepairInstaller'));
    assert.match(feed, /REPAIR_FEED_TIMEOUT_MS/);
    assert.match(feed, /size > REPAIR_FEED_MAX_BYTES/);
    assert.match(main, /const REPAIR_DOWNLOAD_MAX_BYTES = 300 \* 1024 \* 1024;/);
    assert.match(body, /received > REPAIR_DOWNLOAD_MAX_BYTES\) \{ fail\(/);
    assert.match(body, /expected > REPAIR_DOWNLOAD_MAX_BYTES/);
    assert.match(body, /REPAIR_DOWNLOAD_STALL_MS/);
    assert.match(body, /REPAIR_DOWNLOAD_TIMEOUT_MS/);
    // a refused or timed-out download deletes the partial file and its folder
    assert.match(body, /const fail = [\s\S]*request\.abort\(\)[\s\S]*fs\.unlinkSync\(dest\)[\s\S]*removeRepairDir/);
  });
  it('a repair that failed says what to do in a box that holds up nothing, and the fault goes to the log', () => {
    const at = main.indexOf('function sayRepairFailed');
    const asked = []; const logged = [];
    const say = new Function('dialog', 'APP_NAME', 'REPAIR_INSTALLER_URL', 'console', `${main.slice(at, main.indexOf('\n}\n', at) + 3)} return sayRepairFailed;`)(
      { showMessageBox: (box) => { asked.push(box); return Promise.reject(new Error('closed')); } }, 'KVBC Awana', 'https://church.example/app', { error: (...a) => logged.push(a.join(' ')) });
    assert.equal(say('HTTP 503'), undefined);
    assert.equal(asked.length, 1);
    assert.equal(asked[0].message, 'The repair did not work. Nothing was changed.');
    assert.match(asked[0].detail, /https:\/\/church\.example\/app$/);
    assert.doesNotMatch(JSON.stringify(asked[0]), /503/, 'no raw fault on the screen');
    assert.match(logged[0], /HTTP 503/);
    assert.equal((main.match(/sayRepairFailed\(/g) || []).length, 4, 'the feed, the folder and the download all say it');
  });
  it('checks the installer\'s sha512 against the feed before it is opened', () => {
    const i = main.indexOf('function downloadRepairInstaller');
    const fn = main.slice(i, main.indexOf('function probeServer', i));
    assert.match(fn, /verifyInstaller\(dest, feedText\)/);
    assert.ok(fn.indexOf('verifyInstaller') < fn.indexOf('shell.openPath'));
  });
});

describe('the old windows are gone (13.0.0)', () => {
  it('main.js opens the one window and no other: no status window, no wizard, none of their calls', () => {
    assert.doesNotMatch(main, /statusHandle|createSetupWindow|setupWindow|openWizard|createSetupWizard|preload\.js'|'dist'/);
    assert.equal((main.match(/new BrowserWindow\(/g) || []).length, 1, 'only the hidden one that lists the printers');
    assert.equal((main.match(/createAppWindow\(/g) || []).length, 1);
    // Every call of the window is answered in src/app-window.js (tested above): main.js has no ipcMain of its own.
    assert.doesNotMatch(main, /ipcMain|roles:get|roles:set|deviceSnapshot|fromOwnPage/);
  });
});

describe('the hidden printer window', () => {
  it('is made again after a crash, and every use goes through getPdfWindow', () => {
    assert.match(main, /function getPdfWindow\(\) \{\n  if \(!pdfWindow \|\| pdfWindow\.isDestroyed\(\)\) createPdfWindow\(\);/);
    assert.match(main, /render-process-gone/);
    assert.doesNotMatch(main, /[^t]pdfWindow\.webContents\.getPrintersAsync/);
  });
});

describe('the display role saves its state durably', () => {
  it('flushes the temp file to disk before renaming it into place', () => {
    const i = display.indexOf('function writeJson');
    const body = display.slice(i, display.indexOf('let state =', i));
    assert.match(body, /fs\.fsyncSync\(fd\)/);
    assert.ok(body.indexOf('fsyncSync') < body.indexOf('renameSync'));
  });
});

describe('a second launch', () => {
  it('opens the window, whatever this computer does, and never without the print server being looked at', () => {
    const fn = main.slice(main.indexOf("app.on('second-instance'"), main.indexOf("app.on('window-all-closed'"));
    assert.match(fn, /if \(roles\.setupDone && roles\.print\) ensureServerRunning\('app relaunched'\)/);
    assert.match(fn, /if \(roles\.setupDone && roles\.display && display\) display\.requestShow\(\);\n  openWindow\(\);\n\}\);/);
  });

  it('ignores Windows\' own --autostart launch, so it never counts as a manual Show', () => {
    assert.match(main, /app\.on\('second-instance', \(event, argv\) => \{\n(?:  \/\/.*\n)+  if \(Array\.isArray\(argv\) && \(argv\.includes\('--auto-start'\) \|\| argv\.includes\('--autostart'\)\)\) return;/);
  });
});

describe('show-screen from a phone (Send to a TV, owner 2026-12-09; 12.7.0)', () => {
  const fn = main.slice(main.indexOf('onAction: (action, data) => {'), main.indexOf('    log: (...a) => console.log(...a),\n  });\n', main.indexOf('onAction: (action, data) => {')));

  it('only show-screen, only with the display role, only a choosable screen', () => {
    assert.ok(fn.length > 0, 'onAction is wired');
    assert.match(fn, /if \(action !== 'show-screen'\) return;\n      if \(!roles\.display \|\| !display\)/);
    assert.match(fn, /if \(!CHOOSABLE\.some\(\(s\) => s\.id === id\)\) \{/);
  });

  it('logged in display.log, then display.showScreen(id) and nothing else to the TV: a Cast gives way to it in one change (13.0.0)', () => {
    assert.match(fn, /display\.log\('screen from a phone:', id\);/);
    // castOff first went by the screen before Cast: outside the hours, the Windows desktop. display-tv.test.cjs looks at the TV.
    assert.deepEqual([...fn.matchAll(/display\.(\w+)\(/g)].map((m) => m[1]), ['log', 'showScreen']);
    assert.match(fn, /display\.showScreen\(id, \{ keepSettings: true \}\)/);
    assert.match(fn, /refreshTray\(\);/);
  });

  it('no show-presentation and no Presentation screen any more (10.13.0)', () => {
    assert.ok(!/show-presentation/.test(main), 'main.js takes no show-presentation');
    assert.ok(!/showScreen\('presentation'\)/.test(main));
  });

  it('the bell: one live-channel socket, display role only, no station id; its own ring wakes device-sync; stopped on quit', () => {
    assert.match(main, /const bellWanted = \(\) => roles\.display && roles\.setupDone;/);
    assert.match(main, /signedIn: \(\) => \{ const s = bellWanted\(\) \? deviceSession\(\) : null;/);
    assert.match(main, /match: \(data\) => wake\.isScreenRing\(data, roles\.deviceId\)/);
    assert.match(main, /stationId: \(\) => '',/);
    assert.match(main, /onWake: \(\) => \{ if \(deviceSync\) deviceSync\.wake\(\); \}/);
    assert.match(main, /if \(screenBell\) screenBell\.stop\(\);/);
    assert.equal((main.match(/screenBell = wake\.startStationWake\(/g) || []).length, 1, 'one socket');
  });

  it('showScreen lets a tray Hide go, switches another screen as if chosen, and never reloads the same screen up', () => {
    const fn = display.slice(display.indexOf('function showScreen(id, how = {})'), display.indexOf('/** New hours apply at once'));
    assert.match(fn, /state\.overrides = NO_OVERRIDES/);
    assert.match(fn, /blackDismissed = false/);
    assert.match(fn, /setScreen\(id\); return 'switched';/);
    assert.match(fn, /if \(lobby\) return 'already';/);
  });

  it('a screen from a phone keeps this computer\'s hours and shutdown (keepSettings, weekly review IP-20261216-01)', () => {
    const fn = display.slice(display.indexOf('function showScreen(id, how = {})'), display.indexOf('/** New hours apply at once'));
    assert.match(fn, /keepSettingsOnce = Boolean\(how && how\.keepSettings\);\n\s*setScreen\(id\); return 'switched';/);
  });
});

describe('Cast on its own site signs in with the computer\'s own sign-in (11.0.0, owner 2026-11-09)', () => {
  const castPreload = fs.readFileSync(path.join(__dirname, '..', 'static', 'display', 'cast-preload.cjs'), 'utf8');
  it('only the Cast screen\'s window gets the bridge, sandboxed and isolated like every window', () => {
    assert.match(display, /\.\.\.\(urls\(\)\.screen\.id === 'cast' \? \{ preload: staticFile\('cast-preload\.cjs'\) \} : \{\}\),/);
    const open = display.slice(display.indexOf('function openLobby()'), display.indexOf('const wc = lobby.webContents;'));
    assert.match(open, /contextIsolation: true,\n\s*sandbox: true,\n\s*nodeIntegration: false,/);
    // Two windows carry the bridge: the Cast screen and the Cast desk (cast-desk.js).
    assert.equal((display.match(/staticFile\('cast-preload\.cjs'\)/g) || []).length, 2);
  });
  it('the preload exposes session, preview, idle (11.6.0), the local slides\' three (2026-11-29), importDeck (KVBC Awana 12), the Monitors page\'s three (11.7.0) and material, on Cast\'s own origin only', () => {
    assert.match(castPreload, /if \(window\.location\.origin === 'https:\/\/cast\.kvbchurch\.org'\) \{/);
    assert.match(castPreload, /contextBridge\.exposeInMainWorld\('awanaCastHost', \{\n\s*session: \(\) => ipcRenderer\.invoke\('cast:session'\),\n(?:\s*\/\/[^\n]*\n)*\s*preview: \(\) => ipcRenderer\.invoke\('cast:preview'\),\n(?:\s*\/\/[^\n]*\n)*\s*idle: \(\) => ipcRenderer\.invoke\('cast:idle'\),\n(?:\s*\/\/[^\n]*\n)*\s*slides: \(\) => ipcRenderer\.invoke\('cast:slides'\),\n\s*convertSlides: \(bytes, name\) => ipcRenderer\.invoke\('cast:convert-slides', bytes, name\),\n\s*convertRemote: \(id\) => ipcRenderer\.invoke\('cast:convert-remote', id\),\n(?:\s*\/\/[^\n]*\n)*\s*importDeck: \(bytes, name\) => ipcRenderer\.invoke\('cast:import-deck', bytes, name\),\n(?:\s*\/\/[^\n]*\n)*\s*monitors: \(\) => ipcRenderer\.invoke\('cast:monitors'\),\n\s*setMonitors: \(patch\) => ipcRenderer\.invoke\('cast:set-monitors', patch\),\n\s*identify: \(\) => ipcRenderer\.invoke\('cast:identify'\),\n(?:\s*\/\/[^\n]*\n)*\s*clicker: \(on\) => ipcRenderer\.invoke\('cast:clicker', on === true\),\n\s*onClicker: \(fn\) => \{\n[^]*?\n\s*\},\n(?:\s*\/\/[^\n]*\n)*\s*material: [^\n]*\n\s*\}\);/);
    assert.equal((castPreload.match(/ipcRenderer\./g) || []).length, 15, 'ten calls, then clicker mode (invoke, removeAllListeners, on) and its off message (removeAllListeners, on)');
  });
  it('PowerPoint made here (owner 2026-11-29): slides answers the TV and the desk, convertSlides the desk only, convertRemote the TV only with this computer\'s sign-in and Cast\'s own /api', () => {
    for (const ch of ['cast:slides', 'cast:convert-slides', 'cast:convert-remote']) {
      assert.match(display, new RegExp(`const IPC_HANDLES = \\[[^\\]]*'${ch}'`));
    }
    assert.match(display, /ipcMain\.handle\('cast:slides', \(event\) => castSlides\(event\)\);/);
    assert.match(display, /ipcMain\.handle\('cast:convert-slides', \(event, bytes, name\) => castConvertSlides\(event, bytes, name\)\);/);
    assert.match(display, /ipcMain\.handle\('cast:convert-remote', \(event, id\) => castConvertRemote\(event, id\)\);/);
    const tv = display.slice(display.indexOf('function fromCastTv(event)'), display.indexOf('async function castSlides(event)'));
    assert.match(tv, /event\.sender === lobby\.webContents && urls\(\)\.screen\.id === 'cast'/);
    assert.match(tv, /fromDeskWindow: false,/);
    assert.match(tv, /isTopFrame: Boolean\(frame && !frame\.parent\)/);
    const fn = display.slice(display.indexOf('async function castSlides(event)'), display.indexOf('function wireIpc()'));
    assert.match(fn, /if \(!fromCastTv\(event\) && !fromDesk\(event\)\) return \{ local: false \};/);
    assert.match(fn, /async function castConvertSlides\(event, bytes, name\) \{\n\s*if \(!fromDesk\(event\)\) return \{ ok: false, reason: 'refused' \};/);
    assert.match(fn, /async function castConvertRemote\(event, id\) \{\n\s*if \(!fromCastTv\(event\) \|\| state\.settings\.screen !== 'cast'\) return \{ ok: false \};/);
    assert.match(fn, /CONV_ID_RE\.test\(id\)/);
    assert.match(fn, /slides\.convertRemote\(id, \{ base: `\$\{CAST_ORIGIN\}\/api`, session \}\)/);
  });
  it('cast:idle (owner 2026-11-26, an hour unused) is checked like the sign-in, the TV window only, and turns Cast off', () => {
    const fn = display.slice(display.indexOf('function castIdle(event)'), display.indexOf('const castPreview = createCastPreview'));
    assert.match(fn, /event\.sender === lobby\.webContents && urls\(\)\.screen\.id === 'cast'/);
    assert.match(fn, /fromDeskWindow: false,/);
    assert.match(fn, /isTopFrame: Boolean\(frame && !frame\.parent\)/);
    assert.match(fn, /if \(!allowed \|\| state\.settings\.screen !== 'cast'\) \{[^}]*return false; \}/);
    assert.match(fn, /log\('cast off: unused an hour'\);\n\s*castOff\(\);/);
    assert.match(display, /ipcMain\.handle\('cast:idle', \(event\) => castIdle\(event\)\);/);
    assert.match(display, /const IPC_HANDLES = \[[^\]]*'cast:idle'/);
  });
  it('the main process checks the sender: the Cast window, its top frame, Cast\'s TV page', () => {
    const fn = display.slice(display.indexOf('function castSession(event)'), display.indexOf('function wireIpc()'));
    assert.match(fn, /event\.sender === lobby\.webContents && urls\(\)\.screen\.id === 'cast'/);
    assert.match(fn, /isTopFrame: Boolean\(frame && !frame\.parent\)/);
    assert.match(fn, /frameUrl: frame \? frame\.url : ''/);
    assert.match(fn, /if \(!allowed\) \{[^}]*return null; \}/);
    assert.match(display, /ipcMain\.handle\('cast:session', \(event\) => castSession\(event\)\);/);
    assert.match(display, /const IPC_HANDLES = \[[^\]]*'cast:session'/);
  });
  it('main.js hands over the bare session string of this computer\'s own sign-in', () => {
    assert.match(main, /castSession: \(\) => \{\n\s*const sess = deviceSession\(\);\n\s*return sess && syncClient && syncClient\.isValidSession\(sess\.session\) \? sess\.session : null;\n\s*\},/);
  });
});

describe('the Cast desk follows Cast (11.0.0, owner 2026-11-09: a back-of-house window on the other monitor)', () => {
  it('Cast on or off (the tray, or another screen chosen) opens or closes it; display changes re-place it; it comes back with the app', () => {
    const set = display.slice(display.indexOf('function setScreen(id)'), display.indexOf('function showScreen(id, how = {})'));
    assert.match(set, /castDesk\.set\(next\.screen === 'cast'\);/);
    // (13.0.0: not while a lost TV is given its time; display-tv.test.cjs runs that.)
    assert.match(display, /\n\s*place\(\);\n\s*\/\/[^\n]*\n\s*if \(!tvWait && !onItsWay\) castDesk\.refresh\(\);/);
    assert.match(display, /if \(!SMOKE\) castDesk\.set\(state\.settings\.screen === 'cast'\);/);
    const stop = display.slice(display.indexOf('function stop()'), display.indexOf('function prepareInstall()'));
    assert.match(stop, /castDesk\.set\(false\);/);
  });
  it('the TV\'s monitor is the screen\'s own; the desk gets the Cast bridge; the bridge also answers the desk window, only on /desk/', () => {
    assert.match(display, /tvDisplayId: \(\) => target\(\)\.display\.id,/);
    assert.match(display, /preload: staticFile\('cast-preload\.cjs'\),\n\s*iconPath: opts\.iconPath,/);
    assert.match(display, /fromDeskWindow: castDesk\.isWindow\(event\.sender\) && urls\(\)\.screen\.id === 'cast',/);
  });
});

describe('Cast from the tray (owner 2026-11-08: "enabled by right clicking on the icon in the task bar")', () => {
  it('a checkbox in the display\'s tray items turns Cast on and off', () => {
    assert.match(display, /label: 'Cast \(screen sharing\)', type: 'checkbox', checked: state\.settings\.screen === 'cast', click: \(\) => \(state\.settings\.screen === 'cast' \? castOff\(\) : castOn\(\)\)/);
  });

  it('on remembers the screen before and shows Cast whatever the hours; off goes back to it', () => {
    const on = display.slice(display.indexOf('function castOn()'), display.indexOf('function castOff()'));
    assert.match(on, /state\.castReturn = state\.settings\.screen;/);
    assert.match(on, /showScreen\('cast'\);/);
    const off = display.slice(display.indexOf('function castOff()'), display.indexOf('/** New hours apply at once'));
    assert.match(off, /setScreen\(back\);/);
    assert.match(off, /: 'lobby';/);
  });

  it('turning Cast off closes the room with this computer\'s own sign-in', () => {
    assert.match(main, /onCast: \(on\) => \{/);
    // "Clear the TV and show the code" (owner 2026-11-08; "Show Cast code" until 2026-11-29):
    // only while Cast is up; it asks first (askCastReset), then main.js resets the room.
    assert.match(display, /\{ label: 'Clear the TV and show the code', enabled: state\.settings\.screen === 'cast', click: askCastReset \}/);
    assert.doesNotMatch(display, /'Show Cast code'/);
    assert.match(main, /onCastReset: \(\) => \{/);
    assert.match(display, /\{ label: 'Disconnect the presenter', enabled: state\.settings\.screen === 'cast', click: castKick \}/);
    assert.match(main, /'\/v1\/cast\/kick', \{ method: 'POST', body: \{\}, session: sess\.session \}/);
    assert.match(main, /'\/v1\/cast\/reset', \{ method: 'POST', body: \{\}, session: sess\.session \}/);
    assert.match(main, /syncClient\.syncRequest\(sess\.url, '\/v1\/cast\/close', \{ method: 'POST'/);
  });

  it('screen pages answer with the real local address (no mDNS hiding), set before the app is ready', () => {
    assert.match(main, /app\.commandLine\.appendSwitch\('disable-features', 'WebRtcHideLocalIpsWithMdns'\);/);
    assert.ok(main.indexOf("appendSwitch('disable-features'") < main.indexOf('app.whenReady()'));
  });
});

describe('the tray menu is grouped (owner 2026-11-08: "redesign the context menu ... it seems messy")', () => {
  const tray = main.slice(main.indexOf('function buildTray(config)'), main.indexOf('tray.setContextMenu('));

  it('has the Screen, Cast, Printing and App submenus', () => {
    assert.match(tray, /\{ label: 'Screen', submenu: groups\.screen \}/);
    assert.match(tray, /\{ label: 'Cast', submenu: groups\.cast \}/);
    assert.match(tray, /\{ label: 'Printing', submenu: printing \}/);
    assert.match(tray, /\{ label: 'App', submenu: appMenu \}/);
  });

  it('keeps warnings top-level and puts Quit last', () => {
    assert.ok(tray.indexOf('Name tags are not printing: see why') < tray.indexOf("label: 'Printing'"));
    assert.ok(tray.indexOf('groups.warnings') < tray.indexOf("label: 'Screen'"));
    const last = tray.lastIndexOf('template.push(');
    assert.match(tray.slice(last), /^template\.push\(\{\n\s+label: 'Quit',\n(?:\s+\/\/[^\n]*\n)*\s+click: \(\) => app\.quit\(\)\n/);
  });

  it('asks before Quit on a print computer, by every way a person quits (owner 2026-11-29)', () => {
    // The question itself, and that one box is up at a time: test/quit-question.test.cjs. That it is asked: test/main-window.test.cjs.
    for (const dir of ['.', 'src', 'src/display']) {
      for (const f of fs.readdirSync(path.join(__dirname, '..', dir)).filter((n) => /\.c?js$/.test(n))) {
        assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', dir, f), 'utf8'), /showMessageBoxSync|showErrorBox/, `${dir}/${f}: a box that waits must not hold up the tags`);
      }
    }
    assert.match(main, /createQuitQuestion\(\{\n  wanted: \(\) => roles\.print === true,\n  ask: \(box\) => dialog\.showMessageBox\(box\),/);
    // The three that are no person quitting say so first.
    for (const [from, to] of [['function performQuitAndInstall(', 'autoUpdater.quitAndInstall('], ['return shell.openPath(dest)', 'app.quit();'], ['app.relaunch({', 'app.quit();']]) {
      const i = main.indexOf(from);
      assert.ok(i > 0 && main.slice(i, main.indexOf(to, i)).includes('app.isQuitting = true;'), from);
    }
  });

  it('says where to sign in when Cast has no sign-in to use (owner 2026-11-11)', () => {
    // Only a set-up display computer with no sign-in of its own, and not when the
    // "signed out" warning already says it.
    assert.match(tray, /const castNeedsSignIn = Boolean\(groups && roles\.setupDone && roles\.display && !\(dev && dev\.state === 'signed-out'\) && !deviceSession\(\)\);/);
    assert.match(tray, /if \(castNeedsSignIn\) template\.push\(castSignIn\);/);
    assert.match(tray, /label: '⚠ Cast needs this computer signed in: sign in\.\.\.', click: \(\) => openWindow\('sign'\)/);
    // Top-level with the other warnings, and first in the Cast menu.
    assert.ok(tray.indexOf('castNeedsSignIn) template.push') < tray.indexOf("label: 'Screen'"));
    assert.match(tray, /if \(castNeedsSignIn\) groups\.cast\.unshift\(\{ label: 'Sign this computer in \(needed for Cast\)\.\.\.', click: \(\) => openWindow\('sign'\) \}, \{ type: 'separator' \}\);/);
  });

  it('has "Fix the label printer connection" in the Printing menu (owner 2026-12-09)', () => {
    const printing = tray.slice(tray.indexOf('const printing = ['), tray.indexOf("label: 'Printing'"));
    assert.match(printing, /label: printerRepairRunning \? 'Fixing the label printer connection…' : 'Fix the label printer connection',/);
    assert.match(printing, /enabled: !failed && !printerRepairRunning,\n\s+click: \(\) => fixPrinterConnection\(\)/);
    // The window's button and the tray's do the same; the tray's ends in Windows' own box.
    const fix = main.slice(main.indexOf('async function repairLabelPrinter()'), main.indexOf('async function stationClick('));
    assert.match(fix, /if \(printerRepairRunning\) return null;/);
    assert.match(fix, /r = await serverModule\.repairPrinter\(\);/);
    assert.match(fix, /async function fixPrinterConnection\(\) \{\n  const r = await repairLabelPrinter\(\);[\s\S]*?dialog\.showMessageBox\(\{/);
    assert.match(main, /fixPrinter: repairLabelPrinter,/);
  });

  it('offers the full printer reset\'s one-time setup, and keeps a tray item until it is done (owner 2026-12-09)', () => {
    assert.match(main, /setTimeout\(\(\) => \{ offerFullPrinterReset\(\)\.catch\(\(\) => \{\}\); \}, 20 \* 1000\)/);
    const offer = main.slice(main.indexOf('async function offerFullPrinterReset()'), main.indexOf('async function setUpFullPrinterReset()'));
    assert.match(offer, /if \(!app\.isPackaged \|\| !roles\.print\) return;/);
    assert.match(offer, /if \(asked && asked\.state === state\) return;/, 'asked once per state');
    assert.match(offer, /buttons: \['Set it up', 'Not now'\]/);
    const setup = main.slice(main.indexOf('async function runFullPrinterResetSetup()'), main.indexOf('async function stationClick('));
    assert.match(setup, /async function setUpFullPrinterReset\(\) \{\n  const r = await runFullPrinterResetSetup\(\);/);
    assert.match(setup, /r = await serverModule\.setupFullPrinterReset\(\);/);
    const printing = tray.slice(tray.indexOf('const printing = ['), tray.indexOf("label: 'Printing'"));
    assert.match(printing, /fullResetState && fullResetState !== 'ready'/);
    assert.match(printing, /'Set up the full printer reset…'/);
  });

  it('the display hands main.js its groups', () => {
    assert.match(display, /function menuGroups\(\)/);
    assert.match(display, /\{ label: 'Screen', submenu: g\.screen \}/);
  });
});

describe('the port question never holds the start', () => {
  const fn = main.slice(main.indexOf('async function resolvePortConflict('), main.indexOf('/** "Start printing"'));
  // What it does, run for real with made-up boxes: test/start-printing.test.cjs.
  it('the box is not awaited, and a click on "Stop it" starts the server again', () => {
    assert.match(fn, /\n  ask\(desc, /);
    assert.doesNotMatch(fn, /await ask\(/);
    assert.match(fn, /stop: stopPortOwner,[\s\S]*start: \(\) => startServer\(loadConfig\(\) \|\| \{\}\)/);
  });
  it('a click goes through the tested decision, never a silent return', () => {
    const click = fn.slice(fn.indexOf('.then(async'));
    assert.match(click, /serverWatch\.stopItAndContinue\(owner, \{/);
    assert.match(click, /lookNow: \(\) => serverWatch\.findPortOwnerQuick\(PORT\)/);
    assert.match(click, /serverState\.status === 'running'/);
    assert.match(click, /say: /);
    assert.match(click, /ask: \(program\) => ask\(/, 'without the second question a yes would end in silence');
  });
  it('the start goes on to the server, the TV and the settings row without waiting for a click', () => {
    assert.ok(fn.indexOf('.then(') > fn.indexOf('showMessageBox'));
    assert.doesNotMatch(fn, /await new Promise[\s\S]*return;\s*\}\s*\n\s*dialog/);
  });
});
