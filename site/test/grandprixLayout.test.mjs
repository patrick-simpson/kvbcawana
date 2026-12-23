// The Grand Prix sign-up page in a real browser (owner's finding website-7): from 900 px wide the
// race date, countdown, closing date and form share one centred 640 px column, the "Sign-ups open"
// star at that column's top right; under 900 px the phone layout is left alone. This measures the
// laid-out page, so a later rule that overrides the 900 px block fails here (the CSS-text test in
// grandprix.test.mjs would not notice).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from './browser.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { signupPage } = await import(pathToFileURL(path.join(ROOT, 'site/grandprix/render.mjs')));
const { seasonTokens } = await import(pathToFileURL(path.join(ROOT, 'site/grandprix/logic.js')));
const gpm = await import(pathToFileURL(path.join(ROOT, 'shared/grandPrix.js')));

let dir; let server; let browser; let port; let why = '';
const season = gpm.GP_SEASON_DEFAULT;
const STATES = {
  open: { open: true, season },
  closed: { open: false, why: 'deadline', season },
  soon: { open: false, why: 'not-set-up', season },
};

before(async () => {
  if (!chromium) { why = 'Playwright is not installed'; return; }
  dir = mkdtempSync(path.join(os.tmpdir(), 'gp-layout-'));
  const g = path.join(ROOT, 'site/grandprix');
  cpSync(g, dir, { recursive: true });
  mkdirSync(path.join(dir, 'shared'), { recursive: true });
  for (const f of readdirSync(path.join(ROOT, 'shared'))) {
    if (f.endsWith('.js') && !f.includes('test') && statSync(path.join(ROOT, 'shared', f)).isFile()) copyFileSync(path.join(ROOT, 'shared', f), path.join(dir, 'shared', f));
  }
  copyFileSync(path.join(ROOT, 'shared/brand/fonts/figtree-latin-wght-normal.woff2'), path.join(dir, 'fonts/figtree.woff2'));
  writeFileSync(path.join(dir, 'index.html'), signupPage(readFileSync(path.join(g, 'index.html'), 'utf8'), seasonTokens(season, gpm)));
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
  server = http.createServer((q, r) => {
    const m = new URL(q.url, 'http://x').pathname.match(/^\/grandprix\/(.*)$/);
    let f = m && path.join(dir, m[1] || 'index.html');
    if (f && existsSync(f) && statSync(f).isDirectory()) f = path.join(f, 'index.html');
    if (!f || !existsSync(f)) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': types[path.extname(f)] || 'application/octet-stream' });
    r.end(readFileSync(f));
  }).listen(0);
  port = server.address().port;
  // No Chromium on this computer: skip and say so. CI's site job and Windows job require it (browser.mjs).
  try { browser = await chromium.launch({ args: ['--mute-audio'] }); } catch (e) { why = `no Chromium: ${String(e.message).split('\n')[0]}`; }
});
after(async () => {
  if (browser) await browser.close();
  if (server) server.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

async function measure(width, state) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  const pg = await ctx.newPage();
  await pg.route('**/api/**', (route) => (route.request().url().endsWith('/v1/grandprix') ? route.fulfill({ json: STATES[state] }) : route.fulfill({ status: 404, json: {} })));
  await pg.goto(`http://localhost:${port}/grandprix/`, { waitUntil: 'networkidle' });
  await pg.waitForTimeout(400);
  const m = await pg.evaluate(() => {
    const r = (s) => { const e = document.querySelector(s); if (!e || !e.getClientRects().length) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)]; };
    return { date: r('.hero-date'), cd: r('#countdown'), dl: r('#deadline'), star: r('.sticker'), card: r('.card'), sw: document.documentElement.scrollWidth };
  });
  await ctx.close();
  return m;
}

for (const state of ['open', 'closed', 'soon']) {
  test(`from 900 px the date, countdown, closing date and star share the card's column (${state})`, async (t) => {
    if (why) return t.skip(why);
    for (const w of [900, 1280, 1920]) {
      const m = await measure(w, state);
      const left = (w - 640) / 2;
      assert.deepEqual(m.card, [left, left + 640], `card at ${w}`);
      assert.equal(m.date[0], left, `date starts at the column at ${w}`);
      assert.equal(m.date[1], left + 640, `date ends at the column at ${w}`);
      assert.equal(m.dl[0], left, `closing date starts at the column at ${w}`);
      if (m.cd) assert.ok(m.cd[0] === left && m.cd[1] <= left + 640, `countdown inside the column at ${w}`);
      assert.ok(m.star[1] <= left + 640 && m.star[1] >= left + 640 - 12, `star at the column's right edge at ${w}`);
      assert.ok(m.sw <= w, `no sideways scroll at ${w}`);
    }
  });
}

test('on a phone the hero keeps its own padding, not the computer column', async (t) => {
  if (why) return t.skip(why);
  const m = await measure(390, 'open');
  assert.deepEqual(m.date, [18, 372]);
  assert.deepEqual(m.card, [10, 380]);
  assert.equal(m.sw, 390);
});
