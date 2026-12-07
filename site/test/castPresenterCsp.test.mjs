// CAST-SEC-04 (security review 2026-12-06): the presenter's page (/) and the renderer's check
// page (/slides/*) carry a Content-Security-Policy with a script-src of this site's own files
// and cdnjs only. The policy is read from the BUILT _headers, the built site is served from a
// local static server with exactly those headers, and a real Chromium (muted, every request to
// another host refused) must load both pages with ZERO CSP violations.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { presenterPagePolicy } from '../lib/securityHeaders.js';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(SITE, 'dist-cast');
const built = existsSync(path.join(DIST, '_headers'));
const headers = built ? readFileSync(path.join(DIST, '_headers'), 'utf8') : '';
const directives = (policy) => Object.fromEntries(policy.split('; ').map((d) => { const [k, ...v] = d.split(' '); return [k, v]; }));

/** The Content-Security-Policy line of one _headers rule. */
function cspOf(rule) {
  const lines = headers.split('\n');
  const at = lines.indexOf(rule);
  if (at < 0) return null;
  for (let i = at + 1; i < lines.length && lines[i].startsWith('  '); i += 1) {
    const m = lines[i].match(/^ {2}Content-Security-Policy: (.*)$/);
    if (m) return m[1];
  }
  return null;
}

test('the policy: scripts from this site and cdnjs only, never inline or eval', () => {
  const csp = presenterPagePolicy({ origin: 'https://cast.kvbchurch.org' });
  const d = directives(csp);
  assert.deepEqual(d['script-src'], ["'self'", 'https://cdnjs.cloudflare.com']);
  assert.deepEqual(d['frame-src'], ["'none'"]);
  assert.deepEqual(d['object-src'], ["'none'"]);
  assert.deepEqual(d['frame-ancestors'], ["'self'"]);
  assert.ok(!/unsafe-eval/.test(csp));
  assert.throws(() => presenterPagePolicy({ origin: 'http://cast.kvbchurch.org' }));
});

test('the built _headers give both / and /slides/* that policy', { skip: !built && 'site/dist-cast is not built' }, () => {
  const want = presenterPagePolicy({ origin: 'https://cast.kvbchurch.org' });
  assert.equal(cspOf('/'), want);
  assert.equal(cspOf('/slides/*'), want);
  for (const f of ['index.html', 'slides/demo.html']) {
    const html = readFileSync(path.join(DIST, f), 'utf8');
    for (const m of html.matchAll(/<script\b([^>]*)>/g)) assert.match(m[1], /\bsrc=/, `${f}: an inline script would be blocked`);
    assert.ok(!/\son[a-z]+\s*=/.test(html.replace(/<style[\s\S]*?<\/style>/g, '')), `${f}: an inline handler would be blocked`);
  }
});

let chromium = null;
try { chromium = createRequire(import.meta.url)('playwright').chromium; } catch { /* no Playwright: the browser test skips */ }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.svg': 'image/svg+xml' };
let server = null;
let browser = null;
let why = '';

before(async () => {
  if (!built) { why = 'site/dist-cast is not built'; return; }
  if (!chromium) { why = 'Playwright is not installed'; return; }
  const csps = { root: cspOf('/'), slides: cspOf('/slides/*') };
  server = createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(DIST, rel.endsWith('/') ? `${rel}index.html` : rel);
    if (!file.startsWith(DIST) || rel.includes('..')) { res.writeHead(403).end(); return; }
    const h = { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' };
    if (rel === '/') h['content-security-policy'] = csps.root;
    if (rel.startsWith('/slides/')) h['content-security-policy'] = csps.slides;
    try { res.writeHead(200, h).end(readFileSync(file)); } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try { browser = await chromium.launch({ args: ['--mute-audio'] }); } catch (e) { why = `Chromium would not start: ${e.message}`; }
});
after(async () => { if (browser) await browser.close(); if (server) await new Promise((r) => server.close(r)); });

/** A page that records every CSP violation (event and console) and every request it tried to make elsewhere. */
async function watch(url) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const refused = [];
  await page.route((u) => u.hostname !== '127.0.0.1', (route) => { refused.push(route.request().url()); return route.abort(); });
  await page.route('**/api/**', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"Not found."}' }));
  const consoleCsp = [];
  page.on('console', (m) => { if (/content security policy/i.test(m.text())) consoleCsp.push(m.text()); });
  await page.addInitScript(() => {
    window.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  await page.goto(url);
  return { ctx, page, refused, consoleCsp, violations: () => page.evaluate(() => window.__csp) };
}

test('the presenter page and a demo slide load with no CSP violation', async (t) => {
  if (why || !browser) { t.skip(why || 'no browser'); return; }
  const base = `http://127.0.0.1:${server.address().port}`;

  const a = await watch(`${base}/`);
  await a.page.waitForSelector('#code');
  // qrcode-generator's cdnjs script is allowed to START (the sandbox refuses the network, not the policy).
  await a.page.evaluate(async () => {
    const { qrcodeLib } = await import('/qr.js');
    await qrcodeLib().catch(() => {});
  });
  await a.page.waitForTimeout(300);
  assert.deepEqual(await a.violations(), []);
  assert.deepEqual(a.consoleCsp, []);
  assert.ok(a.refused.some((u) => u.startsWith('https://cdnjs.cloudflare.com/')), 'the qr script was asked for from cdnjs');
  await a.ctx.close();

  const b = await watch(`${base}/slides/demo.html`);
  await b.page.waitForSelector('#big > *');
  await b.page.waitForSelector('.thumb');
  await b.page.locator('.thumb').nth(1).click();
  await b.page.waitForTimeout(300);
  assert.deepEqual(await b.violations(), []);
  assert.deepEqual(b.consoleCsp, []);
  assert.ok(await b.page.locator('#big > *').count() > 0, 'a slide is drawn');
  await b.ctx.close();

  // The policy really is enforced: an inline script is refused.
  const c = await watch(`${base}/`);
  await c.page.evaluate(() => { const s = document.createElement('script'); s.textContent = 'window.__ran = 1'; document.head.append(s); });
  assert.equal(await c.page.evaluate(() => window.__ran), undefined);
  assert.equal((await c.violations()).length, 1);
  await c.ctx.close();
});
