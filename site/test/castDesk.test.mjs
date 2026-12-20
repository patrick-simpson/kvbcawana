// The Cast control window, SUPER SIMPLE (owner 2026-12-01: "All of this feels over complicated.
// Is there a way we can make it super simple, but if someone wanted to explore and go into the
// weeds they could"; the approved mock-ups cast-mockups/v12-simple/shots; "Yeah let's do it").
// The desk drawn in a real browser (Playwright's Chromium, the lobby computer's engine) against a
// stand-in Worker: Add's seven tiles each add to the END of the list, or with "Show it now" go
// straight on the TV; Take it down sits beside Black; a video's controls show only for a video;
// Connect a phone; More. Skipped where Playwright or its browser is missing.
//
// CAST_DESK_SHOTS=<dir> saves the screenshots.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from '../../shared/classroomRemote.js';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(SITE, '..');
const CAST = path.join(SITE, 'cast');

let chromium = null;
try {
  chromium = createRequire(import.meta.url)('playwright').chromium;
} catch { /* no Playwright: the browser tests skip */ }

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.svg': 'image/svg+xml' };
function serve() {
  const server = createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = rel.startsWith('/shared/') ? path.join(ROOT, rel) : path.join(CAST, rel.endsWith('/') ? `${rel}index.html` : rel);
    if (!file.startsWith(ROOT) || rel.includes('..')) { res.writeHead(403).end(); return; }
    try {
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(readFileSync(file));
    } catch { res.writeHead(404).end(); }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const PLAN = R.sanitizePlan({
  rev: 2,
  sections: [{ id: R.PLAN_FIRST_SECTION, title: 'Plan', entries: [
    { id: 'bentry00001', item: { id: 'bentry00001', kind: 'text', text: 'Welcome, families!' } },
    { id: 'bentry00002', item: { id: 'bentry00002', kind: 'timer', seconds: 300, title: 'Game time in' } },
  ] }],
});

/** A stand-in Worker: the desk's state, presses, the plan (PUT, show), YouTube, files, kick, reveal. */
function standIn(o = {}) {
  const w = { plan: structuredClone(PLAN), stage: R.sanitizeStage(o.stage || null), now: o.now || null, presenter: Boolean(o.presenter), presses: [], edits: [], shows: [], uploads: [], kicks: 0, reveals: 0 };
  const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  let files = 0;
  w.handle = async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '');
    const m = req.method();
    if (m === 'GET' && p === '/v1/cast/desk/state') return json(route, 200, { rev: 1, stage: w.stage, now: w.now, screenOnline: true, serverNow: Date.now(), code: '482913', presenter: w.presenter, house: { line: '' }, plan: w.plan });
    if (m === 'POST' && p === '/v1/cast/desk/press') {
      const body = req.postDataJSON();
      w.presses.push(body);
      if (body.action === 'item') w.stage = R.sanitizeStage({ rev: (w.stage.rev || 0) + 1, show: { button: { ...body.data.item, id: `bpress${String(w.presses.length).padStart(5, '0')}` }, at: Date.now(), page: 1 } });
      if (body.action === 'back') w.stage = R.sanitizeStage({ rev: (w.stage.rev || 0) + 1, show: null });
      if (body.action === 'black') w.stage = R.sanitizeStage({ ...w.stage, rev: (w.stage.rev || 0) + 1, black: body.data.on === true });
      return json(route, 200, { ok: true, screenOnline: true, button: 'bpress00001' });
    }
    if (m === 'PUT' && p === '/v1/cast/desk/plan') {
      const body = req.postDataJSON();
      const { sections, problem } = R.cleanPlanSections(body.sections);
      if (problem) return json(route, 400, { ok: false, error: 'That plan could not be read.' });
      w.plan = R.sanitizePlan({ ...w.plan, rev: w.plan.rev + 1, sections });
      w.edits.push(w.plan);
      return json(route, 200, { ok: true, plan: w.plan });
    }
    if (m === 'POST' && p === '/v1/cast/desk/plan/show') { w.shows.push(req.postDataJSON()); return json(route, 200, { ok: true, plan: w.plan, screenOnline: true }); }
    if (m === 'GET' && p === '/v1/cast/desk/youtube') return json(route, 200, { results: [{ youtube: 'dQw4w9WgXcQ', title: 'Awana theme song (with words)', channel: 'Awana Clubs', seconds: 221 }, { youtube: 'oHg5SJYRHA0', title: 'Awana theme song · sing-along', channel: 'Kids Worship', seconds: 192 }] });
    if (m === 'POST' && p === '/v1/cast/desk/files') {
      const body = req.postDataJSON();
      files += 1;
      w.uploads.push(body);
      return json(route, 200, { ok: true, id: `fupload${String(files).padStart(10, '0')}`, parts: 1, partBytes: 1 << 20 });
    }
    const part = /^\/v1\/cast\/desk\/files\/(f[a-z0-9]+)\/(\d+|done)$/.exec(p);
    if (part && m === 'PUT') return json(route, 200, { ok: true });
    if (part && m === 'POST') {
      const up = w.uploads.at(-1);
      return json(route, 200, { ok: true, id: part[1], kind: /pdf/.test(up.type) ? 'pdf' : 'image', type: up.type, bytes: up.bytes, name: up.name });
    }
    if (m === 'POST' && p === '/v1/cast/kick') { w.kicks += 1; w.presenter = false; return json(route, 200, { ok: true }); }
    if (m === 'POST' && p === '/v1/cast/desk/reveal') { w.reveals += 1; return json(route, 200, { ok: true }); }
    if (m === 'GET' && p === '/v1/cast/desk/slides') return json(route, 200, { ok: true, index: { decks: [], bytes: 0, max: 1e9 } });
    return json(route, 404, { ok: false, error: `stand-in: no ${m} ${p}` });
  };
  return w;
}

let browser = null;
let server = null;
let origin = '';
let why = '';
before(async () => {
  if (!chromium) { why = 'Playwright is not installed'; return; }
  try {
    browser = await chromium.launch({ args: ['--mute-audio'] });
  } catch (e) {
    why = `no Chromium for Playwright (${String(e.message).split('\n')[0]})`;
    return;
  }
  server = await serve();
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await browser?.close();
  server?.close();
});

const shots = process.env.CAST_DESK_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

async function open(t, o = {}, viewport = { width: 1920, height: 1080 }) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_|i\.ytimg|cdnjs/.test(m.text())) errors.push(m.text()); });
  const w = standIn(o);
  await page.route(`${origin}/api/**`, w.handle);
  await page.route('https://**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.addInitScript(({ base }) => {
    window.castBase = base;
    window.castDeskTuning = { pollMs: 300 };
    window.awanaCastHost = { session: async () => `v1.1.1.${'a'.repeat(32)}` };
  }, { base: `${origin}/api` });
  await page.goto(`${origin}/desk/`);
  await page.waitForSelector('#plan-list .pl-row');
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, [], 'the page logged no errors');
  });
  return { page, w };
}

const lastEntry = (w) => w.plan.sections.at(-1).entries.at(-1).item;
const PNG = readFileSync(path.join(CAST, 'church', 'kvbc-logo.png'));
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

/** Add, a tile, then its form (the tiles are where Add opens). */
async function tile(page, title) {
  if (await page.locator('#add-dlg').isHidden()) await page.click('#btn-add');
  await page.locator('.tiles .tile', { hasText: title }).click();
  await page.waitForSelector('#add-foot:not([hidden])');
}

test('Add: one question, seven tiles; each source goes on the END of the list, and its box closes', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page, w } = await open(t);
  await page.click('#btn-add');
  await page.waitForSelector('#add-dlg:not([hidden])');
  assert.equal(await page.textContent('#page-title'), 'What do you want to show?');
  assert.deepEqual(await page.locator('.tiles .tile b').allInnerTexts(), ['Slides', 'PowerPoint', 'Video', 'Verse', 'Picture', 'Countdown', 'Words']);
  if (shots) await page.screenshot({ path: path.join(shots, 'desk-add.png') });
  // Esc closes it, and Ctrl+K opens it again.
  await page.keyboard.press('Escape');
  await page.waitForSelector('#add-dlg', { state: 'hidden' });
  await page.locator('body').click({ position: { x: 600, y: 1050 } });
  await page.keyboard.press('Control+k');
  await page.waitForSelector('#add-dlg:not([hidden])');

  const added = async (kind) => {
    await page.waitForFunction((k) => document.getElementById('add-dlg').hidden && [...document.querySelectorAll('.pl-row')].at(-1)?.dataset.kind === k, kind);
    assert.equal(lastEntry(w).kind, kind);
  };
  // Words.
  await tile(page, 'Words');
  assert.equal(await page.textContent('#add-go'), 'Add');
  await page.fill('#text-body', 'Store opens at 7:15');
  await page.click('#add-go');
  await added('text');
  assert.equal(lastEntry(w).text, 'Store opens at 7:15');
  // Enter in a form adds too (never straight on the TV while "Show it now" is off).
  await tile(page, 'Countdown');
  await page.click('#timer-picks [data-min="2"]');
  await page.locator('#timer-title').fill('Starting in');
  await page.locator('#timer-title').press('Enter');
  await added('timer');
  assert.equal(lastEntry(w).seconds, 120);
  // The clock is Countdown's other tab.
  await tile(page, 'Countdown');
  await page.click('#tab-p-clock');
  await page.click('#add-go');
  await added('clock');
  // A verse (the King James served by the site).
  await tile(page, 'Verse');
  await page.fill('#sc-ref', 'John 3:16');
  await page.waitForSelector('#sc-preview:not([hidden])');
  await page.click('#add-go');
  await added('scripture');
  // A video: search, pick a row (it is picked, not played), Add.
  await tile(page, 'Video');
  await page.fill('#yt-q', 'awana theme song');
  await page.press('#yt-q', 'Enter');
  await page.waitForSelector('.result');
  await page.locator('.result').nth(1).click();
  assert.equal(await page.locator('.result').nth(1).getAttribute('aria-pressed'), 'true');
  assert.deepEqual(w.presses, [], 'a pick never plays it');
  if (shots) await page.screenshot({ path: path.join(shots, 'desk-add-video.png') });
  await page.click('#add-go');
  await added('video');
  assert.equal(lastEntry(w).youtube, 'oHg5SJYRHA0');
  // Facebook: the Video tile's second tab.
  await tile(page, 'Video');
  await page.click('#tab-p-fb');
  await page.fill('#fb-link', 'https://www.facebook.com/kvbchurch/videos/1234567890');
  await page.click('#add-go');
  await added('facebook');
  // A picture: the one button chooses the file, which goes into the list (never up).
  await tile(page, 'Picture');
  assert.equal(await page.textContent('#add-go'), 'Choose pictures to add…');
  let chooser = page.waitForEvent('filechooser');
  await page.click('#add-go');
  await (await chooser).setFiles({ name: 'store.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForFunction(() => [...document.querySelectorAll('.pl-row')].at(-1)?.dataset.kind === 'image');
  assert.equal(lastEntry(w).kind, 'image');
  await page.keyboard.press('Escape');
  // PowerPoint (a PDF here): chosen, sent, added.
  await tile(page, 'PowerPoint');
  chooser = page.waitForEvent('filechooser');
  await page.click('#add-go');
  await (await chooser).setFiles({ name: 'Talk.pdf', mimeType: 'application/pdf', buffer: PDF });
  await added('pdf');
  assert.deepEqual(w.presses, [], 'nothing went on the TV');
  // Every one went on the end of the one section, in order.
  assert.deepEqual(w.plan.sections.flatMap((s) => s.entries.map((e) => e.item.kind)), ['text', 'timer', 'text', 'timer', 'clock', 'scripture', 'video', 'facebook', 'image', 'pdf']);
  // Slides: the slideshows (Make, edit and bring in slides).
  await tile(page, 'Slides').catch(() => {});
  await page.waitForSelector('#slides-lib:not([hidden])');
  assert.equal(await page.locator('#place-tv').isVisible(), true);
  await page.click('#place-tv');
  await page.waitForSelector('#tv', { state: 'visible' });
});

test('Add with "Show it now": straight on the TV, and the box closes once it is up', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page, w } = await open(t);
  await tile(page, 'Words');
  await page.check('#add-now');
  assert.equal(await page.textContent('#add-go'), 'Show on the TV');
  await page.fill('#text-body', 'Welcome!');
  await page.click('#add-go');
  await page.waitForSelector('#add-dlg', { state: 'hidden' });
  assert.equal(w.presses.at(-1).action, 'item');
  assert.equal(w.presses.at(-1).data.item.kind, 'text');
  assert.equal(w.edits.length, 0, 'nothing went into the list');
  // The video picked and shown at once.
  await tile(page, 'Video');
  await page.check('#add-now');
  await page.fill('#yt-q', 'theme');
  await page.press('#yt-q', 'Enter');
  await page.locator('.result').first().click();
  await page.click('#add-go');
  await page.waitForSelector('#add-dlg', { state: 'hidden' });
  assert.equal(w.presses.at(-1).data.item.kind, 'video');
});

test('Back, Next, Black and Take it down: Take it down small beside Black, only while something is up', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page, w } = await open(t);
  assert.equal(await page.locator('#btn-down').isVisible(), false, 'nothing up: no Take it down');
  assert.equal(await page.textContent('#cmd-next-sub'), 'Welcome, families!');
  await page.click('#cmd-next');
  await page.waitForTimeout(200);
  assert.deepEqual(w.shows.at(-1), { next: true });
  await tile(page, 'Words');
  await page.check('#add-now');
  await page.fill('#text-body', 'Up now');
  await page.click('#add-go');
  await page.waitForSelector('#btn-down', { state: 'visible' });
  const black = await page.locator('#btn-black').boundingBox();
  const down = await page.locator('#btn-down').boundingBox();
  assert.ok(Math.abs(down.y - black.y) < 2 && down.x > black.x + black.width - 1 && down.x - (black.x + black.width) < 16, 'beside Black, on its right');
  assert.ok(down.width < black.width, 'smaller than Black');
  assert.equal(await page.textContent('#btn-down'), 'Take it down');
  // B and Del, as the buttons.
  await page.locator('body').click({ position: { x: 600, y: 1060 } });
  await page.keyboard.press('b');
  await page.waitForFunction(() => document.getElementById('btn-black').getAttribute('aria-pressed') === 'true');
  assert.deepEqual(w.presses.at(-1), { action: 'black', data: { on: true } });
  await page.keyboard.press('Delete');
  await page.waitForFunction(() => document.getElementById('btn-down').hidden);
  assert.equal(w.presses.at(-1).action, 'back');
});

test('a video: play / pause, a time bar and volume under the picture, gone when no video is up', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const video = { id: 'bvideo00001', kind: 'video', youtube: 'dQw4w9WgXcQ', title: 'Awana theme song' };
  const { page, w } = await open(t, { stage: { rev: 3, show: { button: video, at: 1, page: 1 } }, now: { view: 'video', button: 'bvideo00001', video: { t: 65, d: 221, paused: false, muted: false, volume: 70 } } });
  await page.waitForSelector('#ctl-video', { state: 'visible' });
  assert.equal(await page.locator('#tv-progress').isVisible(), true);
  assert.equal(await page.textContent('#pg-t'), '1:05');
  assert.equal(await page.textContent('#vol-level'), 'Volume 70%');
  const pic = await page.locator('#tv-mini').boundingBox();
  const bar = await page.locator('#tv-progress').boundingBox();
  const cmds = await page.locator('#cmd-next').boundingBox();
  assert.ok(bar.y > pic.y + pic.height - 1 && bar.y < cmds.y, 'under the picture, above the buttons');
  if (shots) await page.screenshot({ path: path.join(shots, 'desk-video.png') });
  await page.click('#btn-play');
  await page.waitForTimeout(200);
  assert.deepEqual(w.presses.at(-1), { action: 'video', data: { op: 'toggle' } });
  // Taken down: the video's controls go with it.
  await page.click('#btn-down');
  await page.waitForSelector('#ctl-video', { state: 'hidden' });
  assert.equal(await page.locator('#tv-progress').isVisible(), false);
});

test('Connect a phone: the code big and the QR; once a phone is, "Phone connected" and Disconnect', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page, w } = await open(t);
  assert.equal(await page.textContent('#connect-words'), 'Connect a phone or laptop');
  await page.click('#btn-connect');
  await page.waitForSelector('#conn-dlg:not([hidden])');
  assert.equal(await page.textContent('#desk-code'), '482 913');
  await page.waitForSelector('#desk-qr-box:not([hidden])');
  assert.equal(await page.locator('#btn-kick').isVisible(), false);
  if (shots) await page.screenshot({ path: path.join(shots, 'desk-connect.png') });
  await page.click('#btn-reveal');
  await page.waitForTimeout(200);
  assert.equal(w.reveals, 1);
  await page.click('#conn-close');
  await page.waitForSelector('#conn-dlg', { state: 'hidden' });
  // A phone joins: the button says so, and its box offers Disconnect.
  w.presenter = true;
  await page.waitForFunction(() => document.getElementById('connect-words').textContent === 'Presenter connected');
  assert.equal(await page.locator('#btn-connect .pdot').isVisible(), true);
  await page.click('#btn-connect');
  await page.waitForSelector('#btn-kick', { state: 'visible' });
  await page.click('#btn-kick');
  await page.waitForFunction(() => document.getElementById('connect-words').textContent === 'Connect a phone or laptop');
  assert.equal(w.kicks, 1);
});

test('More: Slideshows, House slide (Show now), Monitors, Keyboard shortcuts', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page } = await open(t);
  await page.click('#btn-more');
  await page.waitForSelector('#more-menu:not([hidden])');
  assert.deepEqual(await page.locator('#more-menu b:visible').allInnerTexts(), ['Slideshows', 'House slide', 'Monitors', 'Invite a presenter', 'Keyboard shortcuts']);
  assert.equal(await page.locator('#house-show').isDisabled(), true, 'nothing up: the house slide is already showing');
  if (shots) await page.screenshot({ path: path.join(shots, 'desk-more.png') });
  await page.click('#more-house');
  await page.waitForSelector('#set-dlg:not([hidden])');
  assert.equal(await page.textContent('#set-title'), 'House slide');
  assert.equal(await page.locator('#house-line').isVisible(), true);
  await page.keyboard.press('Escape');
  await page.click('#btn-more');
  await page.click('#more-monitors');
  await page.waitForSelector('#p-monitors:not([hidden])');
  assert.equal(await page.locator('#mon-tv').isVisible(), true);
  await page.keyboard.press('Escape');
  await page.click('#btn-more');
  await page.click('#btn-keys');
  await page.waitForSelector('#keys-tip:not([hidden])');
  assert.match(await page.locator('#keys-tip').innerText(), /Ctrl\s*K\s*Add something/);
  await page.keyboard.press('Escape');
  await page.waitForSelector('#keys-tip', { state: 'hidden' });
});
