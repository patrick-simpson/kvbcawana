// How the app asks its own print server on this computer (127.0.0.1 only): is it there, and please do this.
// Electron-free (test/local-server.test.cjs, with a small stand-in server).
'use strict';

const http = require('http');

const MAX_BYTES = 2 * 1024 * 1024;

/** The answer's JSON, or null: cut short, too big, too slow or not JSON. */
function readJson(res, done) {
  const parts = [];
  let size = 0;
  res.on('data', (c) => {
    size += c.length;
    if (size > MAX_BYTES) { res.destroy(); done(null); return; }
    parts.push(c);
  });
  res.on('end', () => { try { done(res.complete ? JSON.parse(Buffer.concat(parts).toString('utf8')) : null); } catch { done(null); } });
  res.on('error', () => done(null));
  res.on('close', () => done(null));
}

/**
 * `ok`: something answers there with a 200, whatever this process thinks it started. `body`: what /health
 * says, or null when it did not come whole.
 * @param {number} port @param {number} [timeoutMs]
 * @returns {Promise<{ ok: boolean, body: any }>}
 */
function askHealth(port, timeoutMs = 2500) {
  return new Promise((resolve) => {
    let ok = false;
    const req = http.get({ host: '127.0.0.1', port, path: '/health' }, (res) => {
      ok = res.statusCode === 200;
      if (!ok) { res.resume(); finish(null); return; }
      readJson(res, finish);
    });
    const timer = setTimeout(() => finish(null), timeoutMs);
    function finish(body) { clearTimeout(timer); resolve({ ok, body }); req.destroy(); }
    req.on('error', () => finish(null));
  });
}

/**
 * A POST with JSON. No Origin header: the print server trusts a caller on this computer without one
 * (isTrustedConfigOrigin). status 0: no answer, or not in time; nobody knows then whether it was done.
 * @param {number} port @param {string} path @param {object} data @param {number} timeoutMs
 * @returns {Promise<{ status: number, body: any }>}
 */
function postLocal(port, path, data, timeoutMs) {
  return new Promise((resolve) => {
    const body = JSON.stringify(data);
    const req = http.request({ host: '127.0.0.1', port, path, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } },
      (res) => readJson(res, (answer) => finish({ status: res.statusCode || 0, body: answer })));
    const timer = setTimeout(() => finish({ status: 0, body: null }), timeoutMs);
    function finish(answer) { clearTimeout(timer); resolve(answer); req.destroy(); }
    req.on('error', () => finish({ status: 0, body: null }));
    req.end(body);
  });
}

module.exports = { askHealth, postLocal };
