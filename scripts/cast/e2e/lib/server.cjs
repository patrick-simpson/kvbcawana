// cast.kvbchurch.org on this computer: site/dist-cast served over HTTPS (a throwaway
// self-signed certificate, trusted by the harness's own Electron session only) with the
// site's real _headers (CSP included, joined the way Cloudflare Pages joins them), and
// /api/* passed to the local Worker as the Pages Function does (the /api prefix taken
// off), the live channel's WebSocket upgrade included. Electron reaches it through
// --host-resolver-rules, so the pages run on their real origin with the real preload.
const https = require('https');
const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ttf': 'font/ttf', '.woff2': 'font/woff2',
  '.txt': 'text/plain', '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4',
};

/** A self-signed certificate for cast.kvbchurch.org (openssl: Git for Windows has one). */
function certificate(dir) {
  const key = path.join(dir, 'cast.key');
  const crt = path.join(dir, 'cast.crt');
  if (!fs.existsSync(key) || !fs.existsSync(crt)) {
    fs.mkdirSync(dir, { recursive: true });
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', crt, '-days', '7',
      '-subj', '/CN=cast.kvbchurch.org', '-addext', 'subjectAltName=DNS:cast.kvbchurch.org'], { stdio: 'ignore' });
  }
  return { key: fs.readFileSync(key), cert: fs.readFileSync(crt) };
}

/** _headers as [{ re, headers: [[name, value]] }] (Cloudflare Pages' rules: * is any run of characters). */
function readHeaders(file) {
  const rules = [];
  if (!fs.existsSync(file)) return rules;
  let cur = null;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      const re = new RegExp(`^${line.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
      cur = { re, headers: [] };
      rules.push(cur);
    } else if (cur) {
      const i = line.indexOf(':');
      cur.headers.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
    }
  }
  return rules;
}

function headersFor(rules, pathname) {
  const out = {};
  for (const r of rules) {
    if (!r.re.test(pathname)) continue;
    for (const [k, v] of r.headers) {
      const key = k.toLowerCase();
      out[key] = out[key] ? `${out[key]}, ${v}` : v; // Pages joins a header set twice with a comma
    }
  }
  return out;
}

/**
 * @param {{ root: string, port: number, worker: string, certDir: string, log?: Function }} o
 * @returns {Promise<{ close: () => void, requests: { method: string, path: string, status: number }[] }>}
 */
function startSite({ root, port, worker, certDir, fixtures = '', log = () => {} }) {
  const rules = readHeaders(path.join(root, '_headers'));
  const w = new URL(worker);
  const requests = [];
  const server = https.createServer(certificate(certDir), (req, res) => {
    const u = new URL(req.url, 'https://cast.kvbchurch.org');
    // The harness's own files (the PowerPoints, a picture, a video) for the pages' file pickers.
    if (fixtures && u.pathname.startsWith('/__e2e/')) {
      const file = path.join(fixtures, path.basename(decodeURIComponent(u.pathname)));
      if (!fs.existsSync(file)) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
      return;
    }
    if (u.pathname === '/api' || u.pathname.startsWith('/api/')) {
      const target = u.pathname.replace(/^\/api/, '') + u.search;
      const headers = { ...req.headers, host: w.host, 'cf-connecting-ip': '127.0.0.1' };
      const p = http.request({ host: w.hostname, port: w.port, method: req.method, path: target, headers }, (pr) => {
        requests.push({ method: req.method, path: target.split('?')[0], status: pr.statusCode });
        res.writeHead(pr.statusCode, pr.headers);
        pr.pipe(res);
      });
      p.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
      req.pipe(p);
      return;
    }
    let f = decodeURIComponent(u.pathname);
    if (f.endsWith('/')) f += 'index.html';
    const file = path.join(root, f);
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      if (fs.existsSync(path.join(file, 'index.html'))) { res.writeHead(308, { Location: `${u.pathname}/` }); res.end(); return; }
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', ...headersFor(rules, u.pathname) });
    fs.createReadStream(file).pipe(res);
  });
  // The live channel: /api/v1/live?session=... upgraded straight through to the Worker.
  server.on('upgrade', (req, socket, head) => {
    const u = new URL(req.url, 'https://cast.kvbchurch.org');
    if (!u.pathname.startsWith('/api/')) { socket.destroy(); return; }
    const up = net.connect(Number(w.port), w.hostname, () => {
      const lines = [`${req.method} ${u.pathname.replace(/^\/api/, '')}${u.search} HTTP/1.1`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const k = req.rawHeaders[i];
        lines.push(`${k}: ${k.toLowerCase() === 'host' ? w.host : req.rawHeaders[i + 1]}`);
      }
      up.write(`${lines.join('\r\n')}\r\n\r\n`);
      if (head && head.length) up.write(head);
      up.pipe(socket);
      socket.pipe(up);
    });
    const end = () => { up.destroy(); socket.destroy(); };
    up.on('error', end);
    socket.on('error', end);
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => {
    log('site: https://cast.kvbchurch.org ->', `127.0.0.1:${port}`);
    resolve({ close: () => server.close(), requests });
  }));
}

module.exports = { startSite, readHeaders, headersFor };
