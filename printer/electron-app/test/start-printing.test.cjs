'use strict';
// How main.js starts, tries again and restarts the part that prints (13.0.0). main.js cannot run without
// Electron and must never start a print server here, so its own functions are cut out of the file and run
// with stand-ins: `require` hands back a made-up print server that listens, waits or fails when told to.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const serverWatch = require('../src/server-watch');
const { NOTICES } = require('../src/notices');
const { createWindowFacts } = require('../src/window-facts');
const { answer } = require('../src/answer');

const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
function piece(a, b) {
  const i = main.indexOf(a);
  const j = main.indexOf(b, i + a.length);
  assert.ok(i >= 0 && j > i, `${a} ... ${b}`);
  assert.equal(main.indexOf(a, i + 1), -1, `twice: ${a}`);
  return main.slice(i, j);
}
const fn = (head) => `${piece(head, '\n}\n')}\n}\n`;
const turn = () => new Promise((r) => { setImmediate(r); });

/** `load`: what require() of the print server does. Each start of the made-up one waits in `starts` for up() or down(). */
function rig({ load = null, over = {} } = {}) {
  const did = [];
  const starts = [];
  const boxes = [];
  const print = {
    setPrinterName: (n) => did.push(`printer ${n}`),
    applySavedConfig() {},
    setLatestVersion() {},
    startListening() {
      const one = {};
      one.ready = new Promise((resolve, reject) => { one.up = resolve; one.down = () => reject(new Error('Port 3456 is still in use after 5 attempts.')); });
      starts.push(one);
      return one;
    },
    stopListening: () => did.push('stopped'),
    ...over.print,
  };
  const ctx = {
    APP_NAME: 'KVBC Awana', PORT: 3456, NOTICES, serverWatch, path, __dirname, process: { env: {}, resourcesPath: 'resources' }, Promise,
    roles: { print: true, display: false, setupDone: true }, app: { isPackaged: true }, updateState: {}, safeStorage: {},
    loadConfig: () => ({ printerName: 'D450' }), currentConfig: null, serverModule: null, serverInstance: null, lastHealth: null,
    require: (file) => { did.push(`load ${path.basename(file)}`); return load ? load(print) : print; },
    console: { log() {}, warn() {}, error: (...a) => did.push(`log ${a.map((x) => (x && x.message) || x).join(' ')}`) },
    notices: { tell: (n) => did.push(`notice ${Object.keys(NOTICES).find((k) => NOTICES[k] === n)}`) },
    buildTray: () => did.push('tray'), openWindow: (page) => did.push(`window ${page}`), windowChanged() {}, probeServer: async () => true,
    dialog: { showMessageBox: (box) => { boxes.push(box); return new Promise(() => {}); } }, shell: { openExternal() {} }, downloadAndRunRepairInstaller() {}, REPAIR_INSTALLER_URL: 'https://x.test',
    ...over.ctx,
  };
  vm.createContext(ctx);
  vm.runInContext(`let serverState = { status: 'starting', error: null };
${piece('let startFailureKind = null;', '\n// ─── Self-repair for a broken install')}
${piece('let repairOffered = false;', '\n// Downloads the full installer')}
${fn('function sayRepairFailed(')}
${piece('let healthMisses = 0;\nasync function watchServer() {', '\nsetInterval(')}
this.main = { sayRepairFailed, startServer, watchServer, state: () => serverState, kind: () => startFailureKind, retry: startRetry, misses: () => healthMisses };`, ctx);
  const facts = createWindowFacts({ roles: () => ctx.roles, serverState: ctx.main.state, startFailureKind: ctx.main.kind, startGaveUp: () => ctx.main.retry.gaveUp(), healthMisses: ctx.main.misses });
  const count = (what) => did.filter((d) => d === what).length;
  return { ...ctx.main, ctx, did, starts, boxes, count, word: () => ctx.main.state().status, says: () => answer(facts.read()).id };
}

describe('a quiet retry of a busy port', () => {
  /** A print server whose first start found another program in its place. */
  async function busy() {
    const r = rig();
    r.startServer({});
    assert.equal(r.word(), 'starting', 'the start itself is a start');
    r.starts[0].down();
    await turn();
    assert.deepEqual([r.word(), r.says(), r.count('notice stopped')], ['failed', 'blocked', 1]);
    return r;
  }

  it('the warning stays through a retry that fails', async () => {
    const r = await busy();
    await r.watchServer();
    assert.equal(r.starts.length, 2, 'it is tried again');
    assert.deepEqual([r.word(), r.says()], ['failed', 'blocked'], 'and name tags are still not printing');
    await turn();
    assert.equal(r.word(), 'failed');
    r.starts[1].down();
    await turn();
    assert.deepEqual([r.word(), r.says(), r.count('notice stopped')], ['failed', 'blocked', 1], 'told once');
  });

  it('and goes when one works', async () => {
    const r = await busy();
    await r.watchServer();
    r.starts[1].up();
    await turn();
    assert.equal(r.word(), 'running');
    assert.notEqual(r.says(), 'blocked');
    assert.deepEqual([r.count('notice stopped'), r.count('notice back')], [1, 1]);
  });

  it('a second retry never begins while one is running', async () => {
    const r = await busy();
    await r.watchServer();
    await r.watchServer();
    await r.watchServer();
    assert.equal(r.starts.length, 2);
    r.starts[1].down();
    await turn();
    await r.watchServer();
    assert.equal(r.starts.length, 3, 'the next minute tries again');
  });

  it('"restart this computer" is said when the last try has failed, not while it runs', async () => {
    const r = await busy();
    for (let i = 1; i <= serverWatch.RETRY_MAX; i++) {
      await r.watchServer();
      assert.equal(r.says(), 'blocked', `try ${i}`);
      r.starts[i].down();
      await turn();
    }
    assert.equal(r.says(), 'blockedforgood');
    await r.watchServer();
    assert.equal(r.starts.length, serverWatch.RETRY_MAX + 1);
  });

  it('a person who presses Start printing during one sees a start, and that one counts', async () => {
    const r = await busy();
    await r.watchServer();
    r.startServer({});
    assert.equal(r.word(), 'starting');
    r.starts[1].down();   // the retry before it, let go
    await turn();
    assert.equal(r.word(), 'starting');
    r.starts[2].down();
    await turn();
    assert.deepEqual([r.word(), r.count('notice stopped')], ['failed', 2], 'they asked, so they are told');
    await r.watchServer();
    assert.equal(r.starts.length, 4);
  });
});

describe('a print server that cannot start', () => {
  // The two messages as Node and @napi-rs/canvas say them after an update that was cut short.
  const NATIVE = 'Cannot find native binding. npm has a bug related to optional dependencies (https://github.com/npm/cli/issues/4828). Please try `npm i` again after removing both package-lock.json and node_modules directory.';
  const faults = {
    'a missing native part': () => new Error(NATIVE),
    'a file cut off in the middle': () => new SyntaxError('Unexpected end of input'),
    'a missing file': () => Object.assign(new Error("Cannot find module 'express'\nRequire stack:\n- server.js"), { code: 'MODULE_NOT_FOUND' }),
  };
  const cannotLoad = (fault) => rig({ load: () => { throw fault(); } });

  for (const [what, fault] of Object.entries(faults)) {
    it(`${what}: the repair is offered, and nothing waits for the click`, () => {
      const r = cannotLoad(fault);
      r.startServer({}); // the box never answers here: this must come back all the same
      assert.equal(r.boxes.length, 1);
      const box = r.boxes[0];
      assert.match(box.message, /The last update was cut short and part of the app is missing\./);
      assert.match(box.buttons[0], /^Repair now/);
      const said = fault().message.split('\n')[0];
      assert.ok(box.detail.endsWith(said), 'the fault, for the person who looks after it');
      assert.ok(!`${box.title} ${box.message} ${box.buttons.join(' ')}`.includes(said));
      assert.ok(r.did.some((d) => d.startsWith('log ') && d.includes(said)));
      assert.deepEqual([r.word(), r.kind(), r.says()], ['failed', 'start', 'broken']);
    });
  }

  it('once in a run; after that the window says it, and a repair that did not work may be tried again', () => {
    const r = cannotLoad(faults['a missing native part']);
    r.startServer({});
    assert.equal(r.count('window home'), 0, 'the box is enough');
    r.startServer({});
    assert.deepEqual([r.boxes.length, r.count('window home'), r.count('notice stopped')], [1, 1, 1]);
    r.sayRepairFailed('HTTP 503');
    r.startServer({});
    assert.equal(r.boxes.filter((b) => /^Repair now/.test(b.buttons[0])).length, 2);
  });

  it('it is not tried again by itself', async () => {
    const r = cannotLoad(faults['a missing file']);
    r.startServer({});
    await r.watchServer();
    assert.equal(r.did.filter((d) => d === 'load server.js').length, 1);
  });

  it('a fault after it loaded is no broken install: no repair is offered, the window says that it stopped', () => {
    for (const over of [
      { print: { applySavedConfig() { throw new TypeError('displayKey.trim is not a function'); } } },
      { print: { startListening() { throw new RangeError('options.port should be >= 0 and < 65536.'); } } },
    ]) {
      const r = rig({ over });
      r.startServer({});
      assert.deepEqual([r.boxes.length, r.word(), r.says(), r.count('notice stopped'), r.count('window home')], [0, 'failed', 'stopped', 1, 1]);
      assert.equal(r.did.filter((d) => d.startsWith('notice ') || d.startsWith('window ')).join(), 'notice stopped,window home', 'and never the fault itself');
    }
  });

  it('a part that is only asked for later and is not there is the same damage', () => {
    const r = rig({ over: { print: { startListening() { throw new Error(NATIVE); } } } });
    r.startServer({});
    assert.deepEqual([r.boxes.length, r.kind()], [1, 'start']);
  });
});
