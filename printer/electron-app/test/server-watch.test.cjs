'use strict';
// The print server's port check and its start-up retries (src/server-watch.js), and how main.js uses them.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const path = require('path');
const { isPortFree, findPortOwner, createStartRetry, RETRY_MAX } = require('../src/server-watch');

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
    assert.match(main, /const owner = await serverWatch\.findPortOwner\(PORT\);/);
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
    for (let i = 0; i < 3; i++) { assert.equal(r.shouldRetry('failed', 'listen'), true); r.begin(); }
    assert.equal(r.shouldRetry('failed', 'listen'), false, 'the cap');
    assert.equal(r.gaveUp(), true);
    assert.equal(RETRY_MAX, 20);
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
    assert.match(main, /if \(startRetry\.failureNotice\(\)\) \{/);
    assert.match(main, /if \(startRetry\.running\(\)\) \{/);
  });
});
