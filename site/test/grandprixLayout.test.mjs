// The Grand Prix sign-up page in a real browser (owner's finding website-7; the look 2026-12-27):
// on a wide screen the red top spans the window, and the wordmark, the date, the closing line and
// the form start at one left edge; a phone keeps its own side room. The white lines on the red are
// big or bold enough to read, and nothing scrolls sideways.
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

async function openPage(width, state) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: 'block' });
  const pg = await ctx.newPage();
  await pg.route('**/api/**', (route) => (route.request().url().endsWith('/v1/grandprix') ? route.fulfill({ json: STATES[state] }) : route.fulfill({ status: 404, json: {} })));
  await pg.goto(`http://localhost:${port}/grandprix/`, { waitUntil: 'networkidle' });
  await pg.waitForTimeout(400);
  return { ctx, pg };
}

async function measure(width, state) {
  const { ctx, pg } = await openPage(width, state);
  const m = await pg.evaluate(() => {
    const r = (s) => { const e = document.querySelector(s); if (!e || !e.getClientRects().length) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)]; };
    // Where the words a person sees begin: past the ones only a screen reader hears.
    const words = (s) => { const e = document.querySelector(s); const t = document.createRange(); t.selectNodeContents(e); const quiet = e.querySelector('.sr-only'); if (quiet) t.setStartAfter(quiet); const c = getComputedStyle(e); return { left: Math.round(t.getBoundingClientRect().left), lines: Math.round(e.getBoundingClientRect().height / parseFloat(c.lineHeight)), px: parseFloat(c.fontSize), weight: Number(c.fontWeight) }; };
    const mark = document.querySelector('.mark');   // it leans, so its place in the page, not its slanted outline
    return { hero: r('.hero'), top: r('.top'), nav: r('.top-nav a'), mark: Math.round(mark.offsetLeft + mark.offsetParent.getBoundingClientRect().left), date: words('.hero-date'), dl: words('#deadline'), card: r('.card'), sw: document.documentElement.scrollWidth };
  });
  await ctx.close();
  return m;
}

for (const state of ['open', 'closed', 'soon']) {
  test(`on a wide screen the red spans the window and its words start at the card's edge (${state})`, async (t) => {
    if (why) return t.skip(why);
    for (const w of [768, 1280, 1920]) {
      const m = await measure(w, state);
      const left = (w - 640) / 2;
      assert.deepEqual(m.card, [left, left + 640], `card at ${w}`);
      assert.deepEqual([m.top, m.hero], [[0, w], [0, w]], `the red spans the window at ${w}`);
      assert.deepEqual([m.mark, m.date.left, m.dl.left], [left, left, left], `wordmark, date and closing line start at the column at ${w}`);
      assert.equal(m.nav[1], left + 640, `FAQs ends at the column at ${w}`);
      assert.ok(m.sw <= w, `no sideways scroll at ${w}`);
    }
  });
}

test('on a phone the top keeps its own side room, and both white lines are big or bold enough on the red', async (t) => {
  if (why) return t.skip(why);
  for (const w of [320, 360, 390]) {
    const m = await measure(w, 'open');
    assert.deepEqual(m.card, [10, w - 10]);
    assert.equal(m.sw, w);
    // White on #EF494A is 3.7:1, enough for large type only: 24 px, or bold from 14 pt (18.67 px).
    assert.ok(m.date.px >= 24 && m.dl.px >= 18.66 && m.dl.weight >= 700, JSON.stringify(m));
    assert.deepEqual([m.date.lines, m.dl.lines], [1, 1], `one line each at ${w}`);
  }
});

test('the box being filled in has a solid dark line, and one marked wrong keeps its red line too', async (t) => {
  if (why) return t.skip(why);
  const { ctx, pg } = await openPage(360, 'open');
  const look = () => pg.evaluate(() => {
    const c = getComputedStyle(document.activeElement);
    return { id: document.activeElement.id, wrong: document.activeElement.getAttribute('aria-invalid') === 'true', line: `${c.outlineStyle} ${c.outlineWidth} ${c.outlineColor}`, border: c.borderTopColor, inner: c.boxShadow };
  });
  const ink = 'rgb(30, 30, 34)'; const red = 'rgb(200, 48, 47)';
  for (const id of ['r0-first', 'r0-league']) {
    await pg.focus(`#${id}`);
    assert.deepEqual(await look(), { id, wrong: false, line: `solid 2px ${ink}`, border: ink, inner: 'none' });
  }
  await pg.click('#submit');
  const bad = await look();
  await ctx.close();
  assert.deepEqual([bad.id, bad.wrong, bad.line, bad.border], ['r0-first', true, `solid 2px ${ink}`, red]);
  assert.ok(bad.inner.includes(red), bad.inner);
});

test('the Sign up bar is solid: the form under it never shows through', async (t) => {
  if (why) return t.skip(why);
  const { ctx, pg } = await openPage(390, 'open');
  const color = await pg.evaluate(() => getComputedStyle(document.querySelector('.dock')).backgroundColor);
  await ctx.close();
  assert.equal(color, 'rgb(255, 255, 255)');
});

test('the closed card keeps "4 PM" on one line on the smallest phone', async (t) => {
  if (why) return t.skip(why);
  const { ctx, pg } = await openPage(320, 'closed');
  const { words, lines } = await pg.evaluate(() => {
    const text = document.querySelector('#closed-text').firstChild;
    const at = text.data.indexOf('4\u00a0PM');
    const time = document.createRange();
    time.setStart(text, Math.max(at, 0));
    time.setEnd(text, Math.max(at, 0) + 4);
    return { words: text.data, lines: time.getClientRects().length };
  });
  await ctx.close();
  assert.match(words, /at 4\u00a0PM\./);
  assert.equal(lines, 1);
});
