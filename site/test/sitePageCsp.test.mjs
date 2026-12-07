// SITE-SEC-05 (security review 2026-12-06): the signed-in pages that carried only
// `frame-ancestors 'self'` now say which scripts may run: this site's own files and each inline
// script by its sha256, never 'unsafe-inline' or eval. For each page the policy is read from the
// BUILT _headers, the built site is served from a local static server with exactly those
// headers, and a real Chromium (muted, every request to another host refused, no real sign-in)
// must show its sign-in screen with ZERO CSP violations.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { appPagePolicy, inlineScriptHashes } from '../lib/securityHeaders.js';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(SITE, 'dist');
const built = existsSync(path.join(DIST, '_headers'));
const headers = built ? readFileSync(path.join(DIST, '_headers'), 'utf8') : '';
const inlineScriptHashesOf = (html) => inlineScriptHashes(html, (t) => createHash('sha256').update(t, 'utf8').digest('base64'));
const directives = (policy) => Object.fromEntries(policy.split('; ').map((d) => { const [k, ...v] = d.split(' '); return [k, v]; }));

/** The Content-Security-Policy lines of one _headers rule (the page's own rule, not `/*`). */
function cspsOf(rule) {
  const lines = headers.split('\n');
  const out = [];
  for (let at = lines.indexOf(rule); at >= 0 && at < lines.length; at = lines.indexOf(rule, at + 1)) {
    for (let i = at + 1; i < lines.length && lines[i].startsWith('  '); i += 1) {
      const m = lines[i].match(/^ {2}Content-Security-Policy: (.*)$/);
      if (m) out.push(m[1]);
    }
  }
  return out;
}

/**
 * One entry per page that has the policy: the _headers rule, its address, what to wait for
 * (its sign-in screen), and what to do on it.
 */
const PAGES = [
  {
    name: 'the handbook form reader', rule: '/tools/handbook-form/*', url: '/tools/handbook-form/', ready: '#read', frames: false,
    // With a saved session the page reads the Worker (answered 401 here) and says so: its script ran.
    act: async (page) => {
      await page.evaluate(() => localStorage.setItem('awanaSyncSession.v1', 'v1.1.1760000000.abcdefghijklmnopqrstuvwxyz0123'));
      await page.reload();
      await page.click('#read');
      await page.waitForFunction(() => /Sign in at awana/.test(document.getElementById('status').textContent));
    },
  },
  {
    name: 'the print tool (with its srcdoc letter preview)', rule: '/tools/print/*', url: '/tools/print/', ready: '#text', frames: true, session: true,
    // A saved session that the (stand-in) Worker accepts; a letter typed in draws the preview frame, whose own script must run.
    act: async (page) => {
      await page.fill('#text', ['November Update', '', 'A short note for the families.', '', '## Events', '- Nov 4: Parents night'].join(String.fromCharCode(10)));
      await page.waitForFunction(() => {
        const f = document.getElementById('preview');
        return f && f.contentDocument && f.contentDocument.documentElement.dataset.fit;
      }, null, { timeout: 15000 });
    },
  },
  {
    name: 'the check-in page', rule: '/checkin/*', url: '/checkin/', ready: '#pin', frames: false,
    // The sign-in screen: a passphrase typed and sent runs the page's own script and the transport module it imports.
    act: async (page) => {
      await page.fill('#pin', 'a wrong passphrase');
      await page.press('#pin', 'Enter');
      await page.waitForTimeout(1500);
    },
  },
  {
    name: 'the check-in page, Trek and Journey (/checkin/ym/)', rule: '/checkin/*', url: '/checkin/ym/', ready: '#pin', frames: false,
  },
  {
    name: 'the check-in page as the home page showcase twin', rule: '/checkin/*', url: '/checkin/showcase.html', ready: '#pin', frames: false,
    // The twin plays a make-believe club night: let it draw the signed-in screens too.
    act: async (page) => { await page.waitForTimeout(6000); },
  },
];

test('each page has its own script-limiting policy, with its inline scripts by fingerprint', { skip: !built && 'site/dist is not built' }, () => {
  for (const p of PAGES) {
    const found = cspsOf(p.rule);
    assert.equal(found.length, 1, `${p.name}: one policy on ${p.rule}`);
    const html = readFileSync(path.join(DIST, p.url.endsWith('/') ? `${p.url}index.html` : p.url), 'utf8');
    for (const h of inlineScriptHashesOf(html)) assert.ok(found[0].includes(h), `${p.name}: inline script ${h} is allowed`);
    const d = directives(found[0]);
    assert.equal(d['script-src'][0], "'self'", p.name);
    assert.ok(d['script-src'].slice(1).every((s) => /^'sha256-[A-Za-z0-9+/]{43}='$/.test(s)), `${p.name}: only fingerprints beside 'self'`);
    assert.ok(!/unsafe-eval/.test(found[0]) && !d['script-src'].includes("'unsafe-inline'"), p.name);
    assert.deepEqual(d['frame-ancestors'], ["'self'"], p.name);
    assert.deepEqual(d['object-src'], ["'none'"], p.name);
  }
});

test('the policy helper refuses a bad origin or fingerprint', () => {
  assert.throws(() => appPagePolicy({ origin: 'http://awana.kvbchurch.org' }));
  assert.throws(() => appPagePolicy({ origin: 'https://awana.kvbchurch.org', scriptHashes: ["'unsafe-inline'"] }));
  assert.match(appPagePolicy({ origin: 'https://awana.kvbchurch.org' }), /script-src 'self'; /);
});

let chromium = null;
try { chromium = createRequire(import.meta.url)('playwright').chromium; } catch { /* no Playwright: the browser test skips */ }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
let server = null;
let browser = null;
let why = '';

before(async () => {
  if (!built) { why = 'site/dist is not built'; return; }
  if (!chromium) { why = 'Playwright is not installed'; return; }
  server = createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(DIST, rel.endsWith('/') ? `${rel}index.html` : rel);
    if (!file.startsWith(DIST) || rel.includes('..')) { res.writeHead(403).end(); return; }
    const h = { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' };
    for (const p of PAGES) {
      const base = p.rule.replace(/\*$/, '');
      if (rel.startsWith(base)) h['content-security-policy'] = cspsOf(p.rule)[0];
    }
    try { res.writeHead(200, h).end(readFileSync(file)); } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try { browser = await chromium.launch({ args: ['--mute-audio'] }); } catch (e) { why = `Chromium would not start: ${e.message}`; }
});
after(async () => { if (browser) await browser.close(); if (server) await new Promise((r) => server.close(r)); });

for (const p of PAGES) {
  test(`${p.name}: its sign-in screen loads and works with no CSP violation`, async (t) => {
    if (why || !browser) { t.skip(why || 'no browser'); return; }
    const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
    const page = await ctx.newPage();
    await page.route((u) => u.hostname !== '127.0.0.1', (route) => route.abort());
    await page.route('**/api/**', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: '{"error":"no"}' }));
    const consoleCsp = [];
    page.on('console', (m) => { if (/content security policy/i.test(m.text())) consoleCsp.push(m.text()); });
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    if (p.session) {
      // Signed in from a saved session, against a stand-in service on this same server.
      await page.route('**/api/v1/journey', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
      const port = server.address().port;
      await page.addInitScript((b) => { window.letterheadSyncBase = b; localStorage.setItem('awanaSyncSession.v1', 'v1.1.1760000000.abcdefghijklmnopqrstuvwxyz0123'); }, `http://127.0.0.1:${port}/api`);
    }
    await page.addInitScript(() => {
      window.__csp = [];
      document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
    });
    await page.goto(`http://127.0.0.1:${server.address().port}${p.url}`);
    await page.waitForSelector(p.ready, { state: p.session ? 'visible' : 'attached' });
    if (p.act) await p.act(page);
    await page.waitForTimeout(300);
    assert.deepEqual(await page.evaluate(() => window.__csp), [], `${p.name}: violations`);
    assert.deepEqual(consoleCsp, []);
    assert.deepEqual(pageErrors, []);
    // The policy is enforced: an inline script of the attacker's is refused.
    await page.evaluate(() => { const s = document.createElement('script'); s.textContent = 'window.__ran = 1'; document.head.append(s); });
    assert.equal(await page.evaluate(() => window.__ran), undefined);
    assert.equal((await page.evaluate(() => window.__csp)).length, 1);
    await ctx.close();
  });
}
