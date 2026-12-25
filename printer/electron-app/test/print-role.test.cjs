'use strict';
// What the app does when its job of printing name tags begins (main.js startPrintRole, applyRoles and the
// step of appReady that starts the jobs): at a start of the app, and when the setup turns the job on. They are cut out of main.js and run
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
    rolesStore: { writeRoles: (dir, next) => next }, display: { isRunning: () => false, forgetCast() {}, start: call('screen'), stop: call('screen off') }, refreshTray() {}, deviceSync: { nudge() {} },
  };
  vm.createContext(ctx);
  vm.runInContext(`let printRoleStarted = false;\n${fn('async function startPrintRole(')}${fn('async function applyRoles(')}
const startFailed = () => {};
async function launch() {\n${piece('  // 5. The roles.\n', '  refreshTray();\n\n  if (!roles.setupDone)')}}
this.out = { startPrintRole, applyRoles, launch };`, ctx);
  return { ...ctx.out, did, ctx };
}

describe('the job of printing begins', () => {
  it('the part that prints starts, once', async () => {
    const w = world();
    await w.startPrintRole();
    await w.startPrintRole();
    assert.deepEqual(w.did.filter((d) => d === 'server'), ['server']);
  });

  // With one monitor and both jobs "KVBC Awana was updated." stood on the TV picture for five seconds.
  it('the small card comes after the screen, at a start of the app and when a job is turned on', async () => {
    const order = (w) => w.did.filter((d) => /^(server|screen|card)$/.test(d));
    for (const [roles, want] of [
      [{ display: true }, ['server', 'screen', 'card']],
      [{ display: false }, ['server', 'card']],
      [{ print: false, display: true }, ['screen']],
    ]) {
      const w = world({ roles });
      await w.launch();
      assert.deepEqual(order(w), want);
    }
    const w = world({ roles: { print: false, setupDone: false } });
    await w.applyRoles({ print: true, display: true, setupDone: true }, { fromWizard: true });
    assert.deepEqual(order(w), ['server', 'screen', 'card']);
  });

  it('it comes all the same when the part that prints, or the screen, does not start', async () => {
    let w = world({ roles: { display: true } });
    w.ctx.startServer = () => { throw new Error('x'); };
    await w.launch();
    assert.deepEqual(w.did.filter((d) => /^(screen|card)$/.test(d)), ['screen', 'card']);
    w = world({ roles: { display: true } });
    w.ctx.display.start = () => { throw new Error('x'); };
    await assert.rejects(w.launch());
    assert.ok(w.did.includes('card'));
  });

  it('a TV computer has no small card', async () => {
    const w = world({ roles: { print: false, display: false } });
    await w.applyRoles({ print: false, display: true, setupDone: true });
    assert.deepEqual(w.did, ['screen']);
  });
});

describe('the TV job is turned on again', () => {
  it('a Cast that was up when it was turned off is over first, also when the app has to open again', async () => {
    const cast = async (before, next) => {
      const w = world({ roles: before });
      w.ctx.app.relaunch = () => {};
      w.ctx.display.forgetCast = () => { w.did.push('forget cast'); };
      await w.applyRoles({ setupDone: true, ...next });
      return w.did.filter((d) => /cast|screen/.test(d));
    };
    assert.deepEqual(await cast({ print: true, display: false }, { print: true, display: true }), ['forget cast', 'screen']);
    assert.deepEqual(await cast({ print: true, display: false }, { print: false, display: true }), ['forget cast'], 'the app opens again, and the screen with it');
    // A new name, or the other job: Cast stays.
    assert.deepEqual(await cast({ print: true, display: true }, { print: true, display: true, name: 'Lobby' }), ['screen']);
    assert.deepEqual(await cast({ print: true, display: false }, { print: true, display: false, name: 'Desk' }), []);
  });
});

describe('no label printer is chosen yet', () => {
  const NONE = { checkinUrl: 'https://awana.example.org/checkin' };

  it('the window comes up at the page that chooses one, and nothing opens over it', async () => {
    const w = world({ config: NONE });
    await w.startPrintRole();
    assert.deepEqual(w.did, ['server', 'window printer']);
  });

  it('a computer that is not set up yet asks its own questions, one of them this', async () => {
    const w = world({ config: NONE, roles: { setupDone: false } });
    await w.startPrintRole();
    assert.deepEqual(w.did, ['server']);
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

  it('the church\'s page, on a TV computer that was given the name tag job later: nobody ever saved an address there', async () => {
    const store = require('../src/config-store');
    const { isSafeExternalUrl } = require('../src/safe-url');
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'awana-print-role-'));
    try {
      const file = path.join(dir, 'config.json');
      store.saveConfig(file, { launchOnBoot: true });    // the first setup, a TV and nothing else
      assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { launchOnBoot: true });
      store.saveConfig(file, { printerName: 'D450' });   // the setup's printer page, after the job was turned on
      const start = async (more) => {
        const w = world({ config: store.loadConfig(file), ...more });
        w.ctx.isSafeExternalUrl = isSafeExternalUrl;
        await w.startPrintRole();
        return opened(w);
      };
      assert.deepEqual(await start(), [`browser ${store.CHECKIN_URL} startup`]);
      assert.deepEqual(await start({ extension: 'updated', argv: ['--updated'] }), [`chrome again ${store.CHECKIN_URL}`]);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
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
