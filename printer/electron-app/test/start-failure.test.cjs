'use strict';
// A fault anywhere while the app starts must end in the repair box and a running
// updater, for every role (going-back-3). main.js cannot run without Electron, so
// the wiring is pinned at the source and the failure handler is run on its own.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');

describe('a failed start', () => {
  it('the whole start-up body runs under one catch', () => {
    assert.match(main, /app\.whenReady\(\)\.then\(appReady\)\.catch\(startFailed\);/);
    assert.match(main, /\nasync function appReady\(\) \{\n  const userData = app\.getPath\('userData'\);/);
  });

  it('the updater starts once, and can be started again by the failure path', () => {
    assert.match(main, /if \(!autoUpdater \|\| !app\.isPackaged \|\| updaterStarted\) return;\n  updaterStarted = true;/);
  });

  it('a failure while the print part starts reaches the repair box too, and the screen still starts', () => {
    const i = main.indexOf("console.error('[roles] print server failed to start:', e);");
    assert.ok(i > 0);
    const after = main.slice(i, i + 400);
    assert.match(after, /startFailed\(e\);/);
    assert.ok(after.indexOf('startFailed(e)') < after.indexOf('if (roles.display) display.start();'));
  });

  function run(error, calls = []) {
    const start = main.indexOf('let startFailureShown');
    const end = main.indexOf('async function appReady');
    const ctx = {
      console: { error() {}, warn() {} },
      setupAutoUpdater: () => calls.push('updater'),
      offerRepairInstall: (text, message) => calls.push(['box', text, message]),
    };
    vm.createContext(ctx);
    vm.runInContext(main.slice(start, end) + '\nthis.startFailed = startFailed;', ctx);
    ctx.startFailed(error);
    return { ctx, calls };
  }

  it('starts the updater and shows the repair box with the first line of the error only', () => {
    const { calls } = run(new Error('Cannot find module \'x\'\n    at secret/path:1'));
    assert.equal(calls[0], 'updater');
    assert.equal(calls[1][0], 'box');
    assert.equal(calls[1][1], "Cannot find module 'x'");
    assert.match(calls[1][2], /could not finish starting/);
    assert.doesNotMatch(calls[1][2], /—|--/);
  });

  it('shows the box once, however many times it fails', () => {
    const { ctx, calls } = run(new Error('a'));
    ctx.startFailed(new Error('b'));
    assert.equal(calls.filter((c) => Array.isArray(c)).length, 1);
    assert.equal(calls.filter((c) => c === 'updater').length, 2);
  });

  it('a throwing updater does not hide the box', () => {
    const calls = [];
    const start = main.indexOf('let startFailureShown');
    const ctx = {
      console: { error() {}, warn() {} },
      setupAutoUpdater: () => { throw new Error('nope'); },
      offerRepairInstall: () => calls.push('box'),
    };
    vm.createContext(ctx);
    vm.runInContext(main.slice(start, main.indexOf('async function appReady')) + '\nthis.f = startFailed;', ctx);
    ctx.f(undefined);
    assert.deepEqual(calls, ['box']);
  });
});

describe('a start that failed, and the person closed the box', () => {
  const cut = (a, b) => { const i = main.indexOf(a); const j = main.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return main.slice(i, j); };
  const turn = () => new Promise((r) => { setImmediate(r); });
  /** The app with this job, whose start failed. `open()`: a person opens it again. Each box waits for its answer. */
  function app(roles, { appWindow = null, fail = true } = {}) {
    const boxes = [];
    const handlers = {};
    const did = [];
    const ctx = {
      console: { error() {}, warn() {} }, Array, String, setupAutoUpdater() {}, roles: { setupDone: true, ...roles }, appWindow, APP_NAME: 'KVBC Awana', REPAIR_INSTALLER_URL: 'https://x.test',
      app: { on: (name, f) => { handlers[name] = f; } }, ensureServerRunning: async () => {}, display: { requestShow() {} }, shell: { openExternal: () => did.push('page') },
      downloadAndRunRepairInstaller: () => did.push('repair'), dialog: { showMessageBox: (box) => new Promise((response) => { boxes.push({ box, press: async (n) => { response({ response: n }); await turn(); } }); }) },
    };
    vm.createContext(ctx);
    vm.runInContext([cut('function openWindow(', '/** The page that what is wrong'), cut('let repairOffered', '// Downloads the full installer'), cut('function sayRepairFailed(', 'function downloadAndRunRepairInstaller'),
      cut('let startFailureShown', 'async function appReady'), cut("app.on('second-instance'", '// Keep process alive'), 'this.startFailed = startFailed; this.sayRepairFailed = sayRepairFailed;'].join('\n'), ctx);
    if (fail) ctx.startFailed(new Error("Cannot find module 'x'"));
    return { ctx, boxes, did, open: async () => { handlers['second-instance']({}, ['KVBC Awana.exe']); await turn(); } };
  }
  const JOBS = [['prints name tags', { print: true, display: false }], ['runs a TV', { print: false, display: true }]];

  for (const [job, roles] of JOBS) {
    it(`opened again it shows the box again, in the same words, as often as it is closed (a computer that ${job})`, async () => {
      const a = app(roles);
      assert.equal(a.boxes.length, 1);
      for (const [n, button] of [[2, 2], [3, 1], [4, 2]]) {
        await a.boxes[n - 2].press(button);
        await a.open();
        assert.equal(a.boxes.length, n);
        assert.deepEqual(a.boxes[n - 1].box, a.boxes[0].box);
      }
      assert.deepEqual(a.did, ['page']);
    });
    it(`no second box while the first is up, and none while the repair is on its way (a computer that ${job})`, async () => {
      const a = app(roles);
      await a.open();
      await a.open();
      assert.equal(a.boxes.length, 1);
      await a.boxes[0].press(0);
      await a.open();
      assert.deepEqual([a.boxes.length, a.did], [1, ['repair']]);
      a.ctx.sayRepairFailed('no internet');       // its own box, and then it may be offered again
      await a.open();
      assert.deepEqual(a.boxes.map((b) => b.box.message.slice(0, 27)), ['KVBC Awana could not finish', 'The repair did not work. No', 'KVBC Awana could not finish']);
    });
  }
  it('an app that is only still starting, or that has its window, shows no box', async () => {
    const starting = app(JOBS[0][1], { fail: false });
    await starting.open();
    assert.equal(starting.boxes.length, 0);
    const opened = [];
    const up = app(JOBS[0][1], { appWindow: { isOpen: () => true, open: () => opened.push(1) } });
    await up.boxes[0].press(2);
    await up.open();
    assert.deepEqual([up.boxes.length, opened.length], [1, 1], 'the window says what is wrong by itself');
  });
});
