'use strict';
// The two calls to this computer's own print server (src/local-server.js), against a stand-in on a free port.
const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const net = require('net');
const { askHealth, postLocal } = require('../src/local-server');

const open = [];
function serve(handler) {
  return new Promise((resolve) => {
    const s = http.createServer(handler);
    open.push(s);
    s.listen(0, '127.0.0.1', () => resolve(s.address().port));
  });
}
after(() => { for (const s of open) { s.closeAllConnections?.(); s.close(); } });

describe('asking /health', () => {
  it('hands over what it says', async () => {
    const port = await serve((req, res) => { assert.equal(req.url, '/health'); res.end(JSON.stringify({ rehearsal: true })); });
    assert.deepEqual(await askHealth(port), { ok: true, body: { rehearsal: true } });
  });

  it('answers with nothing to read is still answering; a refusal is not', async () => {
    assert.deepEqual(await askHealth(await serve((_q, res) => res.end('{"half": '))), { ok: true, body: null });
    assert.deepEqual(await askHealth(await serve((_q, res) => { res.statusCode = 500; res.end('{}'); })), { ok: false, body: null });
  });

  it('nobody there, and one that never answers', async () => {
    const probe = net.createServer();
    const port = await new Promise((r) => { probe.listen(0, '127.0.0.1', () => { const p = probe.address().port; probe.close(() => r(p)); }); });
    assert.deepEqual(await askHealth(port), { ok: false, body: null });
    assert.deepEqual(await askHealth(await serve(() => {}), 80), { ok: false, body: null });
  });

  it('one that stops in the middle: it is there, and what it said is not used', async () => {
    const port = await serve((_q, res) => { res.setHeader('content-length', '100'); res.write('{"rehearsal": true'); });
    assert.deepEqual(await askHealth(port, 80), { ok: true, body: null });
  });
});

describe('asking it to do something', () => {
  it('JSON there, JSON back, and no Origin', async () => {
    let seen = null;
    const port = await serve((req, res) => {
      let text = '';
      req.on('data', (c) => { text += c; });
      req.on('end', () => { seen = { method: req.method, url: req.url, body: JSON.parse(text), origin: req.headers.origin }; res.statusCode = 401; res.end('{"error":"no"}'); });
    });
    assert.deepEqual(await postLocal(port, '/config/sync-login', { url: 'x' }, 1000), { status: 401, body: { error: 'no' } });
    assert.deepEqual(seen, { method: 'POST', url: '/config/sync-login', body: { url: 'x' }, origin: undefined });
  });

  it('no answer in time is status 0, never a yes', async () => {
    assert.deepEqual(await postLocal(await serve(() => {}), '/canary', {}, 80), { status: 0, body: null });
  });
});
