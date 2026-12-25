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
    configureCloud: () => { did.push('takes tags'); return { ok: true }; },
    stopCloud: () => did.push('takes no tags'),
    ...over.print,
  };
  const ctx = {
    APP_NAME: 'KVBC Awana', PORT: 3456, NOTICES, serverWatch, path, __dirname, process: { env: {}, resourcesPath: 'resources' }, Promise,
    roles: { print: true, display: false, setupDone: true }, app: { isPackaged: true, getPath: () => 'data' }, updateState: {}, safeStorage: {},
    loadConfig: () => ({ printerName: 'D450' }), currentConfig: null, serverModule: null, serverInstance: null, lastHealth: null,
    require: (file) => { did.push(`load ${path.basename(file)}`); return load ? load(print) : print; },
    console: { log() {}, warn() {}, error: (...a) => did.push(`log ${a.map((x) => (x && x.message) || x).join(' ')}`) },
    notices: { tell: (n) => did.push(`notice ${Object.keys(NOTICES).find((k) => NOTICES[k] === n)}`) },
    serverBusy: () => false, resolvePortConflict: async () => false, setTimeout, Date,
    buildTray: () => did.push('tray'), openWindow: (page) => did.push(`window ${page}`), windowChanged() {}, probeServer: async () => true,
    dialog: { showMessageBox: (box) => { boxes.push(box); return new Promise(() => {}); } }, shell: { openExternal() {} }, downloadAndRunRepairInstaller() {}, REPAIR_INSTALLER_URL: 'https://x.test',
    // This computer as a print station: signed in, and let in at once.
    stationKeys: { ensure: async () => ({ ok: true }), register: async () => ({ ok: true }) }, deviceSession: () => ({ url: 'https://x.test', session: 's' }),
    rolesStore: { ensureDeviceId: (_dir, r) => r }, os: { hostname: () => 'desk' }, refreshTray() {},
    ...over.ctx,
  };
  vm.createContext(ctx);
  vm.runInContext(`let serverState = { status: 'starting', error: null };
let stationState = { state: 'off', error: '' };
${piece('function setStation(next) {', '\n/** The passphrase is at hand')}
${piece('let startFailureKind = null;', '\n// ─── Self-repair for a broken install')}
${fn('async function startPrinting(')}
${piece('const RESTART_WAIT_MS', '\n// ─── Print server ──')}
${piece('let repairOffered = false;', '\n// Downloads the full installer')}
${fn('function sayRepairFailed(')}
${piece('let healthMisses = 0;\nasync function watchServer() {', '\nsetInterval(')}
this.main = { sayRepairFailed, startPrinting, restartPrinting, restartFromTray, startServer, watchServer, ensureStation, station: () => stationState, state: () => serverState, kind: () => startFailureKind, retry: startRetry, misses: () => healthMisses };`, ctx);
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

describe('name tags are taken from the service only while our own print server listens', () => {
  // Taken in any other moment each one is posted once, to a closed port or to another program, and the service
  // is told that it is printed, or dead: the child has no tag, and none comes when printing is back.
  const tags = (r) => r.did.filter((d) => /^takes/.test(d));

  it('not while it starts, not while another program holds its place, and at once when it listens', async () => {
    const r = rig();
    r.startServer({});
    await r.ensureStation();
    assert.deepEqual([tags(r), { ...r.station() }], [[], { state: 'waiting', error: 'the print server is not running' }], 'still starting');
    r.starts[0].down();
    await turn();
    await r.ensureStation();   // the station's own round, every half minute
    assert.deepEqual([r.says(), tags(r).includes('takes tags')], ['blocked', false], 'they wait at the service');
    await r.watchServer();
    await r.ensureStation();
    assert.equal(tags(r).includes('takes tags'), false, 'nor during a quiet retry');
    r.starts[1].up();
    await turn();
    assert.deepEqual([r.word(), tags(r).at(-1), r.station().state], ['running', 'takes tags', 'ready'], 'nobody has to wait for the next round');
  });

  it('one that was asked for while it started counts once it listens', async () => {
    let letIn = null;
    const r = rig({ over: { ctx: { stationKeys: { ensure: async () => ({ ok: true }), register: () => new Promise((y) => { letIn = y; }) } } } });
    r.startServer({});
    const asked = r.ensureStation();
    r.starts[0].up();
    await turn();
    letIn({ ok: true });
    await asked;
    assert.deepEqual(tags(r), ['takes tags']);
  });

  it('a restart that fails lets go of them, and the one after it takes them again', async () => {
    for (const how of ['the port', 'a fault']) {
      let bad = false;
      const r = rig({ over: { print: { applySavedConfig() { if (bad) throw new TypeError('x'); } } } });
      r.startServer({});
      r.starts[0].up();
      await turn();
      assert.deepEqual([tags(r), r.station().state], [['takes tags'], 'ready'], how);
      bad = how === 'a fault';
      r.startServer({});
      if (!bad) { r.starts[1].down(); await turn(); }
      assert.deepEqual([r.word(), tags(r), r.station().state], ['failed', ['takes tags', 'takes no tags'], 'waiting'], how);
      await r.ensureStation();
      assert.equal(tags(r).length, 2, how);
      bad = false;
      r.startServer({});
      r.starts.at(-1).up();
      await turn();
      assert.deepEqual([tags(r).at(-1), r.station().state], ['takes tags', 'ready'], how);
    }
  });

  it('a restart that works leaves the one that asks for them as it is', async () => {
    const r = rig();
    r.startServer({});
    r.starts[0].up();
    await turn();
    r.startServer({});
    r.starts[1].up();
    await turn();
    assert.deepEqual(tags(r), ['takes tags']);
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

  it('long after the launch it brings no window up over the check-in page: a press, and a hung one', async () => {
    let bad = false;
    const r = rig({ over: { print: { applySavedConfig() { if (bad) throw new TypeError('x'); } } } });
    r.startServer({});
    r.starts[0].up();
    await turn();
    bad = true;
    assert.equal(await r.startPrinting(), 'started');
    assert.deepEqual([r.word(), r.count('notice stopped'), r.count('window home')], ['failed', 1, 0]);
    bad = false;
    r.startServer({});
    r.starts[1].up();
    await turn();
    bad = true;
    r.ctx.probeServer = async () => false;
    await r.watchServer();
    await r.watchServer();
    assert.deepEqual([r.word(), r.count('notice hung'), r.count('notice stopped'), r.count('window home')], ['failed', 1, 2, 0]);
  });

  it('a part that is only asked for later and is not there is the same damage', () => {
    const r = rig({ over: { print: { startListening() { throw new Error(NATIVE); } } } });
    r.startServer({});
    assert.deepEqual([r.boxes.length, r.kind()], [1, 'start']);
  });
});

describe('the question about another program in the way', () => {
  /**
   * main.js's own resolvePortConflict and startPrinting, with a port that is taken and a box that waits in `boxes` for its answer.
   * One that is taken away answers as Windows' does: as if it was cancelled. `up()`: the boxes on the screen, by their place in `boxes`.
   */
  function question({ isAutoStart = false, watch = {}, ...more } = {}) {
    const boxes = [];
    const did = [];
    const ctx = {
      APP_NAME: 'KVBC Awana', PORT: 3456, process: { platform: 'win32' }, console: { warn() {} }, isAutoStart, setTimeout, startFailureKind: 'listen', currentConfig: {}, loadConfig: () => ({}),
      serverState: { status: 'failed' }, stopPortOwner() {}, startServer: () => did.push('start'), corner: { forget: () => did.push('forget') },
      serverWatch: { isPortFree: async () => false, findPortOwnerFirst: async () => ({ pid: 7, name: 'old.exe' }), findPortOwnerQuick: async () => null, stopItAndContinue: async () => { did.push('stop it'); }, ...watch },
      AbortController,
      dialog: {
        showMessageBox: (box) => new Promise((answer, fail) => {
          const one = { ...box, up: true, answer: (n) => { one.up = false; answer({ response: n }); }, fail: (e) => { one.up = false; fail(e); } };
          if (box.signal) box.signal.addEventListener('abort', () => { if (one.up) one.answer(box.cancelId); });
          boxes.push(one);
        }),
      },
      ...more,
    };
    vm.createContext(ctx);
    vm.runInContext(`${piece('let portQuestion = null;', '\n/** "Start printing", from the window')}${fn('async function startPrinting(')}\nthis.out = { startPrinting, resolvePortConflict };`, ctx);
    return { ...ctx.out, boxes, did, up: () => boxes.flatMap((b, i) => (b.up ? [i] : [])) };
  }
  const settled = async () => { for (let i = 0; i < 5; i++) await turn(); };

  it('there is one box, however many presses; a press takes the one that waits away and brings it anew, in front', async () => {
    const q = question();
    // Two at the same moment (the window and the tray) are one question.
    assert.deepEqual(await Promise.all([q.startPrinting(), q.startPrinting()]), ['in the way', 'in the way']);
    assert.deepEqual([q.boxes.length, q.up()], [1, [0]]);
    // The check-in page was clicked and lies over it: the next press must not only say that there is a question.
    assert.equal(await q.startPrinting(), 'in the way');
    await settled();
    assert.deepEqual([q.boxes.length, q.up()], [2, [1]]);
    assert.equal(q.boxes[1].message, q.boxes[0].message);
    await Promise.all([q.startPrinting(), q.startPrinting()]);
    await settled();
    assert.deepEqual([q.boxes.length, q.up()], [3, [2]], 'two at once, with one open, bring one too');
    assert.deepEqual(q.did, [], 'and there still is a question: the small card goes on saying so');
    q.boxes[2].answer(1);
    await settled();
    assert.deepEqual([q.did, q.up()], [['forget'], []], 'left alone, and the small card no longer says that there is a question');
    await q.startPrinting();
    assert.deepEqual(q.up(), [3], 'the next press may ask again');
    q.boxes[3].fail(new Error('x'));
    await settled();
    await q.startPrinting();
    assert.deepEqual(q.up(), [4], 'also after a box that could not be shown');
  });

  it('nothing waits for the click, and "Stop it" stops that program and starts the part that prints', async () => {
    const old = { pid: 7, name: 'old.exe' };
    const stopped = [];
    const q = question({
      watch: { stopItAndContinue: serverWatch.stopItAndContinue, findPortOwnerQuick: async () => old, isPortFree: async () => stopped.length > 0 },
      stopPortOwner: (o) => stopped.push(o), setTimeout: (f) => setImmediate(f),
    });
    assert.equal(await q.resolvePortConflict(), true, 'here already, with the box still open');
    assert.deepEqual([q.up(), stopped, q.did], [[0], [], []]);
    q.boxes[0].answer(0);
    for (let i = 0; i < 4; i++) await settled();
    assert.deepEqual([stopped, q.did, q.boxes.length], [[old], ['start', 'forget'], 1]);
  });

  it('"Stop it" on the new box is done, once; a click that the old one took as it went is not', async () => {
    const q = question();
    await q.startPrinting();
    const old = q.boxes[0];
    old.up = false;   // clicked just now: Windows has the answer, the app not yet
    await q.startPrinting();
    old.answer(0);
    await settled();
    assert.deepEqual([q.did, q.up()], [[], [1]], 'the question is still there');
    q.boxes[1].answer(0);
    await settled();
    assert.deepEqual(q.did, ['stop it', 'forget']);
  });

  it('the one of the launch counts too, and one stays one while its answer is carried out', async () => {
    let over = null;
    const q = question({ watch: { stopItAndContinue: () => new Promise((r) => { over = r; }) } });
    await q.resolvePortConflict();
    await q.startPrinting();
    await settled();
    assert.deepEqual([q.boxes.length, q.up()], [2, [1]], 'the check-in page opens over the one of the launch');
    q.boxes[1].answer(0);
    await settled();
    await q.startPrinting();
    assert.deepEqual([q.boxes.length, q.up()], [2, []], 'it is stopping the program');
    over();
    await settled();
    assert.deepEqual(q.did, ['forget']);
    await q.startPrinting();
    assert.deepEqual(q.up(), [2]);
  });

  it('the second box, which asks again with the program\'s name, comes to the front the same way', async () => {
    const old = { pid: 7, name: 'old.exe' };
    let first = null;   // who holds the port cannot be told at first
    const q = question({ watch: { stopItAndContinue: serverWatch.stopItAndContinue, findPortOwnerFirst: async () => first, findPortOwnerQuick: async () => old } });
    await q.startPrinting();
    assert.match(q.boxes[0].message, /in the way: another program\.$/);
    q.boxes[0].answer(0);
    await settled();
    assert.deepEqual(q.up(), [1]);
    assert.match(q.boxes[1].message, /in the way: old\.exe \(PID 7\)\.$/);
    first = old;
    await q.startPrinting();
    await settled();
    assert.deepEqual([q.boxes.length, q.up(), q.did], [3, [2], []]);
    assert.match(q.boxes[2].message, /old\.exe \(PID 7\)\.$/);
  });

  it('a port that is free again is just used, with the question still open', async () => {
    let free = false;
    const q = question({ watch: { isPortFree: async () => free } });
    await q.startPrinting();
    free = true;
    assert.equal(await q.startPrinting(), 'started');
    assert.deepEqual([q.boxes.length, q.did], [1, ['start']]);
  });

  it('Windows\' own start still asks nothing', async () => {
    const q = question({ isAutoStart: true });
    assert.equal(await q.resolvePortConflict(), true);
    assert.equal(q.boxes.length, 0);
    await q.startPrinting();
    assert.equal(q.boxes.length, 1, 'a person who presses is asked');
  });
});

describe('"Restart printing"', () => {
  /** One that runs, with a clock of its own: `tags(ms)` says whether a tag is printing then. */
  async function running(tags = () => false) {
    let t = 0;
    const r = rig({ over: { ctx: { Date: { now: () => t }, setTimeout: (f, ms) => { t += ms; setImmediate(f); }, serverBusy: () => tags(t) } } });
    r.startServer({});
    r.starts[0].up();
    await turn();
    assert.equal(r.word(), 'running');
    r.did.length = 0;
    return { ...r, at: () => t };
  }

  it('stops the one that runs and starts it again', async () => {
    const r = await running();
    assert.equal(await r.restartPrinting(), 'started');
    assert.deepEqual([r.count('stopped'), r.starts.length, r.word()], [1, 2, 'starting']);
    r.starts[1].up();
    await turn();
    assert.equal(r.word(), 'running');
  });

  it('never while a tag is printing: it waits for it, and restarts right after', async () => {
    let seen = null;
    const r = await running((t) => t < 4000);
    const over = r.restartPrinting().then((how) => { seen = how; });
    await turn();
    assert.deepEqual([r.count('stopped'), r.starts.length], [0, 1]);
    await over;
    assert.deepEqual([seen, r.count('stopped'), r.starts.length], ['started', 1, 2]);
    assert.ok(r.at() >= 4000 && r.at() <= 5000, String(r.at()));
  });

  it('after a minute of tags nothing is restarted, and the tray says so', async () => {
    const r = await running(() => true);
    assert.equal(await r.restartPrinting(), 'busy');
    assert.ok(r.at() >= 60000 && r.at() <= 62000, String(r.at()));
    assert.deepEqual([r.count('stopped'), r.starts.length, r.word()], [0, 1, 'running']);
    r.restartFromTray();
    for (let i = 0; i < 500 && !r.count('notice busy'); i++) await turn();
    assert.equal(r.count('notice busy'), 1);
    assert.equal(r.starts.length, 1);
  });

  it('two presses are one restart, and the next one works again', async () => {
    const r = await running((t) => t < 3000);
    assert.deepEqual(await Promise.all([r.restartPrinting(), r.restartPrinting()]), ['started', 'started']);
    assert.equal(r.starts.length, 2);
    await r.restartPrinting();
    assert.equal(r.starts.length, 3);
  });

  it('a call the one before it did not answer is not counted against the new one', async () => {
    const r = await running();
    let answer = null;
    r.ctx.probeServer = () => new Promise((resolve) => { answer = resolve; });
    let watching = r.watchServer();
    answer(false);
    await watching;
    assert.equal(r.misses(), 1);
    watching = r.watchServer();
    await r.restartPrinting();
    assert.equal(r.misses(), 0);
    answer(false);
    await watching;
    assert.equal(r.misses(), 0, 'also one that was still on its way');
    assert.equal(r.starts.length, 2, 'and it is not started once more');
  });
});
