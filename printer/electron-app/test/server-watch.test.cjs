'use strict';
// The print server's port check and its start-up retries (src/server-watch.js), and how main.js uses them.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { isPortFree, findPortOwner, createStartRetry, RETRY_MAX, decideStopIt, stopItAndContinue, findPortOwnerFirst, findPortOwnerQuick, parseNetstatOwner, parseTasklistName } = require('../src/server-watch');

const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');

function listen(host) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, host, () => resolve(s));
  });
}
const close = (s) => new Promise((r) => s.close(r));

describe('the port check looks where the print server listens', () => {
  it('a port held on 127.0.0.1 is busy (0.0.0.0 said free: the box that offers to stop the other program never came)', async () => {
    const held = await listen('127.0.0.1');
    try {
      assert.equal(await isPortFree(held.address().port), false);
    } finally { await close(held); }
  });

  it('a port nobody holds is free, and stays free after the check', async () => {
    const s = await listen('127.0.0.1');
    const port = s.address().port;
    await close(s);
    assert.equal(await isPortFree(port), true);
    assert.equal(await isPortFree(port), true);
  });
});

describe('who holds the port is asked off the main thread', () => {
  it('reads the answer, and never throws', async () => {
    const answer = (out, err) => (cmd, args, opts, cb) => { setImmediate(() => cb(err || null, out)); };
    assert.deepEqual(await findPortOwner(3456, answer('{"pid":4242,"name":"node"}')), { pid: 4242, name: 'node' });
    assert.equal(await findPortOwner(3456, answer('')), null);
    assert.equal(await findPortOwner(3456, answer('not json')), null);
    assert.equal(await findPortOwner(3456, answer('', new Error('timed out'))), null);
    assert.equal(await findPortOwner(3456, () => { throw new Error('no powershell'); }), null);
  });

  it('asks with a callback, not execFileSync, and the port is a number in the script', async () => {
    let seen = null;
    await findPortOwner('3456; calc', (cmd, args, opts, cb) => { seen = { cmd, args, opts }; cb(null, ''); });
    assert.equal(seen.cmd, 'powershell');
    assert.ok(seen.args.every((a) => !/calc/.test(a)), 'nothing but a number goes into the script');
    assert.equal(seen.opts.timeout, 10000);
  });

  it('main.js uses these, waits for the owner, and no longer asks on its own thread', () => {
    assert.match(main, /require\('\.\/src\/server-watch'\)/);
    assert.match(main, /const owner = await serverWatch\.findPortOwnerFirst\(PORT\);/);
    assert.match(main, /await serverWatch\.isPortFree\(PORT\)/);
    assert.doesNotMatch(main, /Get-NetTCPConnection/);
    assert.doesNotMatch(main, /probe\.listen\(port, '0\.0\.0\.0'\)/);
  });
});

describe('a print server that could not listen is started again by the watchdog', () => {
  it('only a failed listen is retried, and only up to the cap', () => {
    const r = createStartRetry(3);
    assert.equal(r.shouldRetry('failed', 'listen'), true);
    assert.equal(r.shouldRetry('failed', 'start'), false, 'a start that threw has its own box and the repair installer');
    assert.equal(r.shouldRetry('running', 'listen'), false);
    assert.equal(r.shouldRetry('starting', 'listen'), false);
    for (let i = 0; i < 3; i++) { assert.equal(r.shouldRetry('failed', 'listen'), true); r.begin(); assert.equal(r.gaveUp(), false); r.ended(); }
    assert.equal(r.shouldRetry('failed', 'listen'), false, 'the cap');
    assert.equal(r.gaveUp(), true);
    assert.equal(RETRY_MAX, 20);
  });

  it('one retry at a time: the word stays failed while one runs, so the retry itself keeps count', () => {
    const r = createStartRetry();
    r.begin();
    assert.equal(r.shouldRetry('failed', 'listen'), false);
    r.ended();
    assert.equal(r.shouldRetry('failed', 'listen'), true);
    for (const over of ['reset', 'running']) {
      r.begin();
      r[over]();
      assert.equal(r.shouldRetry('failed', 'listen'), true, over);
    }
  });

  it('one notice when it fails, one when it is back, nothing in between', () => {
    const r = createStartRetry();
    assert.equal(r.failureNotice(), true, 'the first failure is told');
    r.begin();
    assert.equal(r.failureNotice(), false, 'a retry that fails again stays quiet');
    r.begin();
    assert.equal(r.failureNotice(), false);
    assert.equal(r.running(), true, 'back after retries: say so');
    assert.equal(r.tries(), 0);
    assert.equal(r.running(), false, 'an ordinary start says nothing');
    assert.equal(r.failureNotice(), true, 'and the next failure is told again');
  });

  it('a start a person asks for starts the count over', () => {
    const r = createStartRetry(2);
    r.begin(); r.begin();
    assert.equal(r.shouldRetry('failed', 'listen'), false);
    r.reset();
    assert.equal(r.shouldRetry('failed', 'listen'), true);
    assert.equal(r.failureNotice(), true);
  });

  it('main.js wires it: the watchdog retries a failed listen quietly, and says when it is back', () => {
    assert.match(main, /startFailureKind = 'listen'/);
    assert.match(main, /startFailureKind = 'start'/);
    assert.match(main, /startRetry\.shouldRetry\(serverState\.status, startFailureKind\)/);
    assert.match(main, /startServer\(currentConfig \|\| loadConfig\(\) \|\| \{\}, \{ retry: true \}\)/);
    assert.match(main, /if \(startRetry\.failureNotice\(\)\) notices\.tell\(NOTICES\.stopped\);/);
    assert.match(main, /if \(startRetry\.running\(\)\) notices\.tell\(NOTICES\.back\);/);
  });
});

describe('"Stop it and continue" always ends somewhere a person can see', () => {
  const NODE = { pid: 4242, name: 'node' };
  function rig(over = {}) {
    const calls = [];
    const gone = { free: false };
    const deps = {
      serverRunning: () => false,
      isPortFree: async () => gone.free,
      lookNow: async () => ({ pid: 4242, name: 'node.exe' }),
      stop: (o) => { calls.push(['stop', o.pid]); gone.free = true; return true; },
      wait: async () => {},
      start: () => calls.push(['start']),
      say: (m) => calls.push(['say', m]),
      ...over,
    };
    return { deps, calls };
  }
  it('cannot be told: nothing is stopped and a box says so', async () => {
    const { deps, calls } = rig({ lookNow: async () => null });
    assert.equal(await stopItAndContinue(NODE, deps), 'cannot-tell');
    assert.deepEqual(calls.map((c) => c[0]), ['say']);
    assert.match(calls[0][1], /could not tell/);
  });
  it('the port is free: the server starts, nothing is stopped', async () => {
    const { deps, calls } = rig({ isPortFree: async () => true });
    assert.equal(await stopItAndContinue(NODE, deps), 'port-free');
    assert.deepEqual(calls, [['start']]);
  });
  it('another program holds it now: nothing is stopped and a box says so', async () => {
    const { deps, calls } = rig({ lookNow: async () => ({ pid: 999, name: 'chrome.exe' }) });
    assert.equal(await stopItAndContinue(NODE, deps), 'other-program');
    assert.deepEqual(calls.map((c) => c[0]), ['say']);
    // the same number with another name is another program too
    const b = rig({ lookNow: async () => ({ pid: 4242, name: 'chrome.exe' }) });
    assert.equal(await stopItAndContinue(NODE, b.deps), 'other-program');
    assert.deepEqual(b.calls.map((c) => c[0]), ['say']);
  });
  it('the same program (number and name): stopped, then the server starts', async () => {
    const { deps, calls } = rig();
    assert.equal(await stopItAndContinue(NODE, deps), 'same-program');
    assert.deepEqual(calls, [['stop', 4242], ['start']]);
  });
  it('a program that will not stop is said out loud, and the server is not started on top of it', async () => {
    const { deps, calls } = rig({ stop: () => false });
    await stopItAndContinue(NODE, deps);
    assert.deepEqual(calls.map((c) => c[0]), ['say']);
  });
  it('taskkill answers an error but the port is free: the server starts', async () => {
    const { deps, calls } = rig({ stop: () => false, isPortFree: (() => { let n = 0; return async () => ++n > 1; })() });
    assert.equal(await stopItAndContinue(NODE, deps), 'same-program');
    assert.deepEqual(calls, [['start']]);
  });
  it('the server got the port while waiting after the stop: it is left alone', async () => {
    let running = false;
    const { deps, calls } = rig({ serverRunning: () => running, wait: async () => { running = true; } });
    await stopItAndContinue(NODE, deps);
    assert.deepEqual(calls, [['stop', 4242]]);
  });
  it('the same name but another number is another program: nothing is stopped', async () => {
    const { deps, calls } = rig({ lookNow: async () => ({ pid: 999, name: 'node.exe' }) });
    assert.equal(await stopItAndContinue(NODE, deps), 'other-program');
    assert.deepEqual(calls.map((c) => c[0]), ['say']);
    assert.match(calls[0][1], /node\.exe \(PID 999\)/);
  });
  it('the box could not name it but the second look can: asked again with its name', async () => {
    const asked = [];
    const { deps, calls } = rig({ ask: async (p) => { asked.push(p); return true; } });
    assert.equal(await stopItAndContinue(null, deps), 'ask-again');
    assert.deepEqual(asked, [{ pid: 4242, name: 'node.exe' }]);
    assert.deepEqual(calls, [['stop', 4242], ['start']]);
    const no = rig({ ask: async () => false });
    await stopItAndContinue(null, no.deps);
    assert.deepEqual(no.calls, []);
  });
  it('the second box answered yes after the program changed: nothing is stopped', async () => {
    let looks = 0;
    const { deps, calls } = rig({ ask: async () => true, lookNow: async () => (++looks === 1 ? { pid: 4242, name: 'node.exe' } : { pid: 999, name: 'chrome.exe' }) });
    assert.equal(await stopItAndContinue(null, deps), 'ask-again');
    assert.equal(looks, 2);
    assert.deepEqual(calls.map((c) => c[0]), ['say']);
    const gone = rig({ ask: async () => true, lookNow: (() => { let n = 0; return async () => (++n === 1 ? { pid: 4242, name: 'node.exe' } : null); })() });
    await stopItAndContinue(null, gone.deps);
    assert.deepEqual(gone.calls.map((c) => c[0]), ['say']);
  });
  it('our own server came up during the look: no box, nothing stopped', async () => {
    let running = false;
    const { deps, calls } = rig({ serverRunning: () => running, lookNow: async () => { running = true; return { pid: 4242, name: 'KVBC Awana.exe' }; } });
    assert.equal(await stopItAndContinue(null, deps), 'already-running');
    assert.deepEqual(calls, []);
  });
  it('the first look is the quick one, the slow one only when it finds nobody', async () => {
    const seen = [];
    const run = (cmd, args, o, cb) => {
      seen.push(cmd);
      if (cmd === 'netstat') cb(null, '  TCP    127.0.0.1:3456    0.0.0.0:0    LISTENING    77\r\n');
      else cb(null, '"node.exe","77","Console","1","50,000 K"\r\n');
    };
    assert.deepEqual(await findPortOwnerFirst(3456, run), { pid: 77, name: 'node.exe' });
    assert.deepEqual(seen, ['netstat', 'tasklist']);
    const run2 = (cmd, a, o, cb) => cb(null, cmd === 'powershell' ? '{"pid":5,"name":"x"}' : '');
    assert.deepEqual(await findPortOwnerFirst(3456, run2), { pid: 5, name: 'x' });
  });
  it('the server already runs: nothing happens and no lookup is made', async () => {
    let looked = 0;
    const { deps, calls } = rig({ serverRunning: () => true, isPortFree: async () => { looked++; return false; }, lookNow: async () => { looked++; return null; } });
    assert.equal(await decideStopIt(NODE, deps), 'already-running');
    assert.equal(await stopItAndContinue(NODE, deps), 'already-running');
    assert.equal(looked, 0);
    assert.deepEqual(calls, []);
  });
  it('the first look found nobody by name and no second look either: not stopped blind', async () => {
    const { deps, calls } = rig({ lookNow: async () => null });
    assert.equal(await stopItAndContinue(null, deps), 'cannot-tell');
    assert.deepEqual(calls.map((c) => c[0]), ['say']);
  });
});

describe('the app itself', () => {
  it('is never named and never stopped, also while its status does not say running yet', async () => {
    const did = [];
    const deps = { serverRunning: () => false, isPortFree: async () => false, lookNow: async () => ({ pid: process.pid, name: 'KVBC Awana.exe' }),
      stop: () => did.push('stop'), start: () => did.push('start'), wait: async () => {}, say: () => did.push('say'), ask: async () => { did.push('ask'); return true; } };
    for (const owner of [null, { pid: process.pid, name: 'KVBC Awana' }]) assert.equal(await stopItAndContinue(owner, deps), 'already-running');
    assert.deepEqual(did, []);
  });
});

describe('the quick second look (netstat, then tasklist)', () => {
  const NETSTAT = [
    'Active Connections', '',
    '  Proto  Local Address          Foreign Address        State           PID',
    '  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1100',
    '  TCP    127.0.0.1:3456         0.0.0.0:0              LISTENING       4242',
    '  TCP    127.0.0.1:34560        0.0.0.0:0              LISTENING       7',
    '  TCP    127.0.0.1:3456         127.0.0.1:50000        ESTABLISHED     9',
  ].join('\r\n');
  it('reads the listener on exactly that port', () => {
    assert.equal(parseNetstatOwner(NETSTAT, 3456), 4242);
    assert.equal(parseNetstatOwner(NETSTAT, 3457), null);
    // A program on every address is not the one in the way when another holds 127.0.0.1.
    const everywhere = '  TCP    0.0.0.0:3456           0.0.0.0:0              LISTENING       55';
    assert.equal(parseNetstatOwner(`${everywhere}\r\n${NETSTAT}`, 3456), 4242);
    assert.equal(parseNetstatOwner(everywhere, 3456), 55);
    assert.equal(parseNetstatOwner('', 3456), null);
    assert.equal(parseTasklistName('"node.exe","4242","Console","1","50,000 K"\r\n'), 'node.exe');
    assert.equal(parseTasklistName('INFO: No tasks are running which match the specified criteria.'), '');
  });
  it('asks netstat then tasklist, with short limits, and never throws', async () => {
    const seen = [];
    const run = (cmd, args, opts, cb) => { seen.push([cmd, opts.timeout]); setImmediate(() => cb(null, cmd === 'netstat' ? NETSTAT : '"node.exe","4242","Console","1","1 K"')); };
    assert.deepEqual(await findPortOwnerQuick(3456, run), { pid: 4242, name: 'node.exe' });
    assert.deepEqual(seen.map((s) => s[0]), ['netstat', 'tasklist']);
    assert.ok(seen.every((s) => s[1] <= 5000));
    assert.equal(await findPortOwnerQuick(3456, (c, a, o, cb) => cb(new Error('x'))), null);
    assert.equal(await findPortOwnerQuick(3456, () => { throw new Error('x'); }), null);
  });
});
