'use strict';
// What the app does when its job of printing name tags begins (main.js startPrintRole and applyRoles): at a
// start of the app, and when the setup turns the job on. The two functions are cut out of main.js and run
// with stand-ins; no print server, no browser, no window.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
function piece(a, b) {
  const i = main.indexOf(a);
  const j = main.indexOf(b, i + a.length);
  assert.ok(i >= 0 && j > i, `${a} ... ${b}`);
  assert.equal(main.indexOf(a, i + 1), -1, `twice: ${a}`);
  return main.slice(i, j);
}
const fn = (head) => `${piece(head, '\n}\n')}\n}\n`;

function world({ config = { printerName: 'D450', checkinUrl: 'https://awana.example.org/checkin' }, roles = {}, argv = [], extension = 'current' } = {}) {
  const did = [];
  const call = (name, back) => (...a) => { did.push([name, ...a.filter((x) => typeof x === 'string')].join(' ')); return back; };
  const ctx = {
    roles: { print: true, display: false, setupDone: true, ...roles }, isAutoStart: argv.includes('--auto-start'), process: { argv }, currentConfig: null, loadConfig: () => config,
    findOldBrandShortcuts: () => [], offerShortcutCleanup: async () => {}, resolvePortConflict: async () => false, installBundledExtension() {}, extensionState: { action: extension },
    startServer: call('server'), buildTray() {}, startStationLoop() {}, corner: { start: call('card') }, offerFullPrinterReset: async () => {}, setTimeout: () => ({}),
    app: { isPackaged: true, getPath: () => 'u' }, isSafeExternalUrl: () => true, chromeRestart: { restartChrome: async (o) => { did.push(`chrome again ${o.url}`); } }, execFileSync() {}, spawn() {}, fs, shell: {},
    openWindow: call('window'), openExternalSafely: call('browser'), console: { log() {}, warn() {}, error() {} },
    rolesStore: { writeRoles: (dir, next) => next }, display: { isRunning: () => false, start: call('screen'), stop: call('screen off') }, refreshTray() {}, deviceSync: { nudge() {} },
  };
  vm.createContext(ctx);
  vm.runInContext(`let printRoleStarted = false;\n${fn('async function startPrintRole(')}${fn('async function applyRoles(')}\nthis.out = { startPrintRole, applyRoles };`, ctx);
  return { ...ctx.out, did, ctx };
}

describe('the job of printing begins', () => {
  it('the part that prints and the small card start, once', async () => {
    const w = world();
    await w.startPrintRole();
    await w.startPrintRole();
    assert.deepEqual(w.did.filter((d) => d === 'server' || d === 'card'), ['server', 'card']);
  });

  it('a TV computer has no small card', async () => {
    const w = world({ roles: { print: false, display: false } });
    await w.applyRoles({ print: false, display: true, setupDone: true });
    assert.deepEqual(w.did, ['screen']);
  });
});

describe('no label printer is chosen yet', () => {
  const NONE = { checkinUrl: 'https://awana.example.org/checkin' };

  it('the window comes up at the page that chooses one, and nothing opens over it', async () => {
    const w = world({ config: NONE });
    await w.startPrintRole();
    assert.deepEqual(w.did, ['server', 'card', 'window printer']);
  });

  it('a computer that is not set up yet asks its own questions, one of them this', async () => {
    const w = world({ config: NONE, roles: { setupDone: false } });
    await w.startPrintRole();
    assert.deepEqual(w.did, ['server', 'card']);
  });
});

describe('the check-in page opens by itself', () => {
  const opened = (w) => w.did.filter((d) => /^(browser|chrome|window)/.test(d));
  const PAGE = 'https://awana.example.org/checkin';

  it('when a person opens the app, and not at Windows\' start or after an update', async () => {
    for (const [argv, want] of [[[], [`browser ${PAGE} startup`]], [['--auto-start'], []], [['--updated'], []]]) {
      const w = world({ argv });
      await w.startPrintRole();
      assert.deepEqual(opened(w), want, argv.join());
    }
  });

  it('not when the setup in the window has just turned the job on, the first time or later', async () => {
    for (const how of [{ fromWizard: true }, undefined]) {
      const w = world({ roles: { print: false, setupDone: false } });
      await w.applyRoles({ print: true, display: false, setupDone: true }, how);
      assert.ok(w.did.includes('server'));
      assert.deepEqual(opened(w), []);
    }
  });
});
