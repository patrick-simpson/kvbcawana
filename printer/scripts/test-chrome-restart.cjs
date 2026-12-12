#!/usr/bin/env node
// Chrome restarts after an update (7.4.1; since 10.0.0 once, when the
// extension is retired): closed, then reopened on the check-in page only. Drives electron-app/src/chrome-restart.js with fakes for
// tasklist, taskkill and the launch, so it runs anywhere.
'use strict';
const fs = require('fs');
const path = require('path');
const cr = require('../electron-app/src/chrome-restart.js');

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) passed++;
  else { failed++; console.log(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
}

const URL = 'https://kvbchurch.twotimtwo.com/clubber/checkin';
const ENV = { ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' };
const EXE = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

function rig({ running = true, installed = true, dies = true } = {}) {
  const r = { calls: [], spawned: null, opened: null, alive: running };
  r.execFileSync = (cmd, args) => {
    r.calls.push([cmd, ...args].join(' '));
    if (cmd === 'tasklist') return r.alive ? 'chrome.exe  1234 Console  1  100,000 K' : 'INFO: No tasks are running which match the specified criteria.';
    if (cmd === 'taskkill' && dies) r.alive = false;
    return '';
  };
  r.spawn = (exe, args, opts) => { r.spawned = { exe, args, opts }; return { unref() {} }; };
  r.existsSync = (p) => installed && p === EXE;
  r.openExternal = async (u) => { r.opened = u; };
  r.sleep = async () => {};
  return r;
}

(async () => {
  console.log('\nchrome restart after an update');
  let r = rig();
  let out = await cr.restartChrome({ url: URL, env: ENV, platform: 'win32', ...r });
  check('Chrome is closed, every window and its children', r.calls.includes('taskkill /IM chrome.exe /T /F') && out.closed, r.calls.join(' | '));
  check('and reopened on the check-in page only, without the restore bubble', r.spawned && r.spawned.exe === EXE
    && JSON.stringify(r.spawned.args) === JSON.stringify(['--hide-crash-restore-bubble', '--new-window', URL]) && out.launched === 'chrome', JSON.stringify(r.spawned));
  check('launched detached, so it outlives the app', r.spawned && r.spawned.opts.detached === true);

  r = rig();
  const { EventEmitter } = require('events');
  const child = Object.assign(new EventEmitter(), { unref() {} });
  r.spawn = () => child;
  out = await cr.restartChrome({ url: URL, env: ENV, platform: 'win32', ...r });
  let threw = false;
  try { child.emit('error', new Error('spawn ENOENT')); } catch { threw = true; }
  check('a launch that fails after spawn is handled and falls back to the default browser', !threw && r.opened === URL);

  r = rig({ running: false });
  out = await cr.restartChrome({ url: URL, env: ENV, platform: 'win32', ...r });
  check('Chrome not running: nothing to close, it is opened on the check-in page', !r.calls.some(c => c.startsWith('taskkill')) && r.spawned && out.launched === 'chrome');

  r = rig({ installed: false });
  out = await cr.restartChrome({ url: URL, env: ENV, platform: 'win32', ...r });
  check('Chrome not found: the check-in page opens in the default browser', r.opened === URL && out.launched === 'default-browser');

  r = rig({ dies: false });
  out = await cr.restartChrome({ url: URL, env: ENV, platform: 'win32', ...r });
  check('a Chrome that will not close does not hang the app', out.closed === false && r.spawned);

  r = rig();
  out = await cr.restartChrome({ url: URL, env: ENV, platform: 'linux', ...r });
  check('Windows only', out.launched === 'not-windows' && !r.calls.length);

  check('per-user and per-machine installs are both looked for', cr.chromeCandidates(ENV).some(p => p.startsWith('C:\\Users')) && cr.chromeCandidates(ENV).includes(EXE));

  const main = fs.readFileSync(path.join(__dirname, '..', 'electron-app', 'main.js'), 'utf8');
  // 12.10.0 (owner 2026-12-12): once, on the launch that changed the check-in extension's files
  // (the stub or an older version replaced; src/extension-sync.js installExtension).
  check('it runs on the launch that updated the extension, packaged builds only',
    /const restartChromeNow = app\.isPackaged && extensionState\.action === 'updated'/.test(main));
  check('after the extension is written', main.indexOf('installBundledExtension();\n') > 0 && main.indexOf('installBundledExtension();\n') < main.indexOf('const restartChromeNow'));
  check('with a check-in address judged safe first', /restartChromeNow = [^;]*isSafeExternalUrl\(config\.checkinUrl\)/.test(main));

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
