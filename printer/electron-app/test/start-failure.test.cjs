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
