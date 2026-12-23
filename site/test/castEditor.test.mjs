// Cast slides: the slide editor in the Cast control window (site/cast/desk/slides/), driven
// in a real browser (Playwright's Chromium, the lobby computer's engine) against a stand-in
// Worker that speaks docs/CAST-SLIDES-FORMAT.md section 4. Every gesture the owner's bar
// names ("clean and intuitive and not buggy"): make a deck, add text, type, bold a word, move
// with the mouse and the arrows, snap to the middle, resize, undo / redo, reorder slides,
// delete, the debounced save (the exact PUT bodies), a stale save, pictures sent as assets
// (and sent again when the Worker had deleted one), Present, the import bridge.
// Skipped where Playwright or its browser is missing.
//
// CAST_EDITOR_SHOTS=<dir> saves screenshots of the states it reaches.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from './browser.mjs';
import zlib from 'node:zlib';
import { sanitizeDeck, layoutSlide } from '../../shared/castSlides.js';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(SITE, '..');
const CAST = path.join(SITE, 'cast');
const SHOTS = process.env.CAST_EDITOR_SHOTS || '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });


const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf' };
function serve() {
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const rel = decodeURIComponent(url.pathname);
    const file = rel.startsWith('/shared/') ? path.join(ROOT, rel) : rel.startsWith('/copyright/') ? path.join(SITE, rel, 'index.html') : path.join(CAST, rel.endsWith('/') ? `${rel}index.html` : rel);
    if (rel.includes('..')) { res.writeHead(403).end(); return; }
    try { res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(readFileSync(file)); } catch { res.writeHead(404).end(); }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/** A real PNG of w x h in one colour (so the browser decodes it and the Worker's first-bytes check would pass). */
function png(w, h, [r, g, b] = [185, 164, 142]) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => [r, g, b]).flat())]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: h }, () => row)))), chunk('IEND', Buffer.alloc(0))]);
}
const PNG = png(40, 30);

let n = 0;
const rid = (p) => `${p}${String(++n).padStart(12, '0')}`;

/** The stand-in Worker: decks, assets and the desk's state, in memory, with switches to fail. */
function worker() {
  const w = {
    decks: new Map(), assets: new Map(), puts: [], posts: [], presses: [], uploads: [], calls: [],
    stage: { rev: 1 }, next: [], bytes: 1024 * 1024 * 3, max: 1024 ** 3,
  };
  w.add = (title, slides) => {
    const d = sanitizeDeck({ v: 1, id: rid('d'), title, rev: 1, updatedAt: new Date().toISOString(), slides });
    w.decks.set(d.id, d);
    return d;
  };
  w.handle = (method, p, raw) => {
    const body = raw && raw.length && !p.includes('/assets/') ? JSON.parse(raw.toString()) : undefined;
    w.calls.push(`${method} ${p}`);
    const j = (status, b) => ({ status, body: JSON.stringify(b), type: 'application/json' });
    if (w.next.length && w.next[0].when(method, p)) return w.next.shift().answer();
    if (p === '/v1/cast/desk/state') return j(200, { code: '482913', presenter: false, screenOnline: true, serverNow: Date.now(), stage: w.stage, now: {}, house: { line: '' }, lineup: { rev: 1, entries: [] } });
    if (p === '/v1/cast/desk/press') { w.presses.push(body); if (body.action === 'item') w.stage = { rev: w.stage.rev + 1, show: { at: Date.now(), page: 1, button: { ...body.data.item, id: rid('b') } } }; return j(200, { ok: true, screenOnline: true }); }
    if (p === '/v1/cast/desk/slides' && method === 'GET') {
      const decks = [...w.decks.values()].map((d) => ({ id: d.id, title: d.title, slides: d.slides.length, updatedAt: d.updatedAt }));
      return j(200, { rev: 1, decks, bytes: w.bytes, max: w.max });
    }
    if (p === '/v1/cast/desk/slides' && method === 'POST') {
      w.posts.push(body);
      const slides = body.deck ? body.deck.slides : [{ id: rid('s'), background: { color: '#f6f2ea' }, items: [] }];
      return j(200, { deck: w.add(body.title, slides) });
    }
    const m = /^\/v1\/cast\/desk\/slides\/(d[a-z0-9]+)$/.exec(p);
    if (m) {
      const d = w.decks.get(m[1]);
      if (!d) return j(404, { error: 'none' });
      if (method === 'GET') return j(200, { deck: d });
      if (method === 'DELETE') { w.decks.delete(d.id); return j(200, { ok: true }); }
      if (method === 'PUT') {
        w.puts.push(body);
        if (body.baseRev !== d.rev) return j(409, { reason: 'stale', deck: d });
        const missing = sanitizeDeck(body.deck).slides.flatMap((s) => [s.background.asset, ...s.items.map((i) => i.asset)]).filter((a) => a && !w.assets.has(a));
        if (missing.length) return j(400, { reason: 'asset-missing', missing });
        const saved = sanitizeDeck({ ...body.deck, id: d.id, rev: d.rev + 1, updatedAt: new Date().toISOString() });
        w.decks.set(d.id, saved);
        return j(200, { deck: saved });
      }
    }
    if (p === '/v1/cast/desk/slides/assets' && method === 'POST') {
      const id = rid('a');
      w.assets.set(id, { type: body.type, bytes: body.bytes, name: body.name, parts: [], done: false });
      w.uploads.push({ id, ...body });
      return j(200, { id, parts: Math.max(1, Math.ceil(body.bytes / 64)), partBytes: 64 });
    }
    const a = /^\/v1\/cast\/desk\/slides\/assets\/(a[a-z0-9]+)(?:\/(\d+|done))?$/.exec(p);
    if (a) {
      const asset = w.assets.get(a[1]);
      if (!asset) return j(404, { error: 'none' });
      if (a[2] === 'done') { asset.done = true; return j(200, { asset: { id: a[1], type: asset.type, bytes: asset.bytes } }); }
      if (a[2] !== undefined) { asset.parts.push(raw ? raw.length : 0); return j(200, { ok: true }); }
      return { status: 200, body: PNG, type: 'image/png' };
    }
    return j(404, { error: `no route ${method} ${p}` });
  };
  return w;
}

let browser = null;
let server = null;
let origin = '';
let why = '';
before(async () => {
  if (!chromium) { why = 'Playwright is not installed'; return; }
  try { browser = await chromium.launch({ args: ['--mute-audio'] }); } catch (e) { why = `no Chromium for Playwright (${String(e.message).split('\n')[0]})`; return; }
  server = await serve();
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { await browser?.close(); server?.close(); });

/** The desk page signed in against a stand-in Worker. */
async function desk(t, { w = worker(), viewport = { width: 1600, height: 900 }, host = {} } = {}) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ytimg|ERR_/.test(m.text())) errors.push(m.text()); });
  await page.route('https://i.ytimg.com/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.route(`${origin}/api/**`, async (r) => {
    const req = r.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '');
    const out = w.handle(req.method(), p, req.postDataBuffer());
    await r.fulfill({ status: out.status, body: out.body, contentType: out.type });
  });
  await page.addInitScript(({ base, host2 }) => {
    window.castBase = base;
    window.castSlidesTuning = { saveMs: 500 };
    window.awanaCastHost = { material: null, session: async () => 'v1.1.1.abcdefghijklmnopqrstuvwxyz' };
    if (host2.importDeck) {
      window.awanaCastHost.importDeck = async (bytes, name) => {
        window.__imported = { bytes: bytes.length, name };
        const png = Uint8Array.from(atob(host2.png), (c) => c.charCodeAt(0));
        return {
          ok: true,
          deck: { v: 1, title: 'Grand Prix', slides: [
            { background: { color: '#000000' }, notes: 'Say hello', items: [{ id: '', kind: 'text', x: 100, y: 100, w: 900, h: 200, valign: 'top', font: 'Jost', size: 96, weight: 700, color: '#ffffff', lineHeight: 1.1, letterSpacing: 0, paragraphs: [{ align: 'left', runs: [{ text: 'Awana Grand Prix' }] }] }] },
            { background: {}, items: [] },
          ] },
          backgrounds: [png, png],
          report: [{ slide: 1, warnings: ['Font “Bebas Neue” drawn in Jost'] }, { slide: 2, warnings: [] }],
        };
      };
    }
  }, { base: `${origin}/api`, host2: { ...host, png: PNG.toString('base64') } });
  await page.goto(`${origin}/desk/index.html`);
  await page.waitForSelector('#desk:not([hidden])');
  // The desk's plan (window.castDesk) is its own test's: here a stand-in records what Present hands
  // it, or (no presentDeck) it is taken away so Present falls back to the press.
  await page.evaluate((plan) => {
    window.__saved = [];
    window.castDesk = plan
      ? { presentDeck: async (deck) => { window.__presented = deck.id; return { ok: true }; }, deckSaved: (deck) => { window.__saved.push(deck.rev); } }
      : { deckSaved: (deck) => { window.__saved.push(deck.rev); } };
  }, Boolean(host.presentDeck));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, [], 'the page logged no errors');
  });
  return { page, w };
}

const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };

/** More, Slideshows (12.2, super simple: the place is in the title bar's More). */
async function openSlides(page) {
  await page.click('#btn-more');
  await page.click('#more-slides');
}

/** The editor's More (…): one of its items. */
async function editorMore(page, words) {
  await page.click('#slides-editor .sl-top button[aria-label="More"]');
  await page.locator('.sl-menu button', { hasText: words }).first().click();
}

/** The full side panel (More options): the tests of the inspector's controls open it first. */
async function moreOptions(page) {
  if (await page.evaluate(() => document.getElementById('slides-editor').dataset.more === 'true')) return;
  await editorMore(page, /^More options$/);
  await page.waitForFunction(() => document.getElementById('slides-editor').dataset.more === 'true');
  await laidOut(page);
}

/**
 * The slide is at its place and size for the side panel. The panel comes in at once and the
 * editor lays the slide out again on the next frame, and once more on the frame after its size
 * watcher has seen the column change. A place or a scale read before that is the old, bigger
 * slide's (on GitHub's Linux computer a press then landed above the box, and a drag of 100 made
 * 112, IP-20261223-03). Nobody can press that fast: only a test reads the place between frames.
 */
async function laidOut(page) {
  await page.evaluate(() => new Promise((done) => {
    let frames = 3;
    const next = () => { if (frames === 0) done(); else { frames -= 1; requestAnimationFrame(next); } };
    next();
  }));
}

/** Open the Slides place and make a new deck: the editor is open on it, with More options. */
async function newDeck(page, { simple = false } = {}) {
  await openSlides(page);
  await page.waitForSelector('#slides-lib:not([hidden])');
  await page.getByRole('button', { name: 'New slideshow' }).first().click();
  await page.waitForSelector('#slides-editor .sl-stagebox .cs-stage');
  if (!simple) await moreOptions(page);
}

/** Open a deck from the Slides list: the editor is open on it. */
async function openDeck(page, id, { simple = false } = {}) {
  await openSlides(page);
  await page.locator(`.sl-deck[data-deck="${id}"] .open`).click();
  await page.waitForSelector('#slides-editor .sl-stagebox .cs-stage .cs-item');
  if (!simple) await moreOptions(page);
}

const scale = (page) => page.evaluate(() => {
  const st = document.querySelector('#slides-editor .sl-stagebox');
  return st.getBoundingClientRect().width / 1920;
});
/** An item's box on screen. */
async function boxOf(page, id) {
  return page.evaluate((i) => {
    const r = document.querySelector(`#slides-editor .sl-stagebox .cs-item[data-item="${i}"]`).getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  }, id);
}
const lastPut = (w) => w.puts[w.puts.length - 1];
const putItems = (w) => lastPut(w).deck.slides[0].items;
async function waitPuts(page, w, count, ms = 4000) {
  const end = Date.now() + ms;
  while (w.puts.length < count && Date.now() < end) await page.waitForTimeout(50);
  assert.ok(w.puts.length >= count, `${count} save(s) (got ${w.puts.length})`);
}
const savedState = (page) => page.locator('#slides-editor .sl-saved').innerText();

test('a new slideshow opens in the editor; text is added, typed, saved once after typing stops', async (t) => {
  if (!browser) { t.skip(why); return; }
  const { page, w } = await desk(t);
  await newDeck(page, { simple: true });
  assert.deepEqual(w.posts, [{ title: 'New slideshow' }]);
  await shot(page, 'editor-new');
  // The title box has the focus, its words selected (a fresh deck): typing names it.
  await page.keyboard.type('Store Night');
  await page.keyboard.press('Enter');
  await page.click('#slides-editor .sl-top button:has-text("Text")');
  await page.waitForSelector('#slides-editor .cs-text-body[contenteditable="true"]');
  await page.keyboard.type('Store opens at 7:15');
  await page.waitForTimeout(150);
  assert.equal(w.puts.length, 0, 'nothing saved while typing');
  await waitPuts(page, w, 1);
  await page.waitForTimeout(700);
  assert.equal(w.puts.length, 1, 'one save for the whole burst');
  const put = lastPut(w);
  assert.equal(put.baseRev, 1);
  assert.equal(put.deck.title, 'Store Night');
  const text = put.deck.slides[0].items.find((i) => i.kind === 'text');
  assert.deepEqual(text.paragraphs, [{ align: 'center', runs: [{ text: 'Store opens at 7:15' }] }]);
  assert.equal(await savedState(page), 'Saved');
  // Never HTML in what is stored.
  assert.ok(!JSON.stringify(put).includes('<'), 'no markup stored');
  await shot(page, 'editor-typed');
});

test('bold a word: Ctrl+B over the selection splits the run; the saved deck has the bold run', async (t) => {
  if (!browser) { t.skip(why); return; }
  const { page, w } = await desk(t);
  await newDeck(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('t');
  await page.keyboard.type('Store opens at 7:15');
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Control+b');
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await page.keyboard.press('Escape');
  await waitPuts(page, w, 1);
  await page.waitForTimeout(800);
  const text = putItems(w).find((i) => i.kind === 'text');
  assert.deepEqual(text.paragraphs[0].runs, [{ text: 'Store opens at ' }, { text: '7:15!', bold: true }]);
  // Drawn bold on the canvas by the renderer.
  const weight = await page.evaluate(() => getComputedStyle(document.querySelectorAll('#slides-editor .sl-stagebox .cs-text-body span')[1]).fontWeight);
  assert.ok(Number(weight) >= 700, weight);
  // The inspector's B shows on for the selected word when the whole box is bold? (mixed: off)
  assert.equal(await page.locator('.sl-insp button[aria-label^="Bold"]').getAttribute('aria-pressed'), 'false');
});

test('a real double-click on words starts typing there (the press captured the pointer on the slide)', async (t) => {
  if (!browser) { t.skip(why); return; }
  const w = worker();
  const s = layoutSlide('blank', () => 0.3);
  s.id = 'sblank0000002';
  s.items = [{ id: 'iwords0000001', kind: 'text', x: 200, y: 300, w: 1200, h: 200, valign: 'middle', font: 'Jost', size: 96, weight: 600, color: '#3a332a', lineHeight: 1.1, letterSpacing: 0, paragraphs: [{ align: 'left', runs: [{ text: 'Store opens' }] }] }];
  const d = w.add('Double-click', [s]);
  const { page } = await desk(t, { w });
  await openDeck(page, d.id);
  const b = await boxOf(page, 'iwords0000001');
  // The mouse's own double-click (not a dblclick dispatched on the item): the first press
  // selects the box and captures the pointer, so the dblclick arrives at the viewport.
  await page.mouse.dblclick(b.x + 40, b.y + b.h / 2);
  await page.waitForSelector('#slides-editor .cs-item[data-item="iwords0000001"] .cs-text-body[contenteditable="true"]', { timeout: 3000 });
  await page.keyboard.press('End');
  await page.keyboard.type(' at 7');
  await page.keyboard.press('Escape');
  await waitPuts(page, w, 1);
  assert.deepEqual(putItems(w)[0].paragraphs, [{ align: 'left', runs: [{ text: 'Store opens at 7' }] }]);
});

test('move with the mouse and the arrows; snapping to the middle; undo and redo', async (t) => {
  if (!browser) { t.skip(why); return; }
  const w = worker();
  const s = layoutSlide('blank', () => 0.3);
  s.id = 'sblank0000001';
  s.items = [{ id: 'ibox000000001', kind: 'shape', shape: 'rect', x: 100, y: 100, w: 400, h: 200, fill: '#b9a48e' }];
  const d = w.add('Moves', [s]);
  const { page } = await desk(t, { w });
  await openDeck(page, d.id);
  const k = await scale(page);
  const b = await boxOf(page, 'ibox000000001');
  // Drag by (60, 30) stage px with Alt held (no snapping).
  await page.mouse.move(b.x + 20, b.y + 20);
  await page.mouse.down();
  await page.keyboard.down('Alt');
  await page.mouse.move(b.x + 20 + 30 * k, b.y + 20 + 15 * k, { steps: 4 });
  await page.mouse.move(b.x + 20 + 60 * k, b.y + 20 + 30 * k, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  let it = await page.evaluate(() => document.querySelector('#slides-editor .sl-stagebox .cs-item[data-item="ibox000000001"]').style.cssText);
  assert.match(it, /left: 160px/);
  assert.match(it, /top: 130px/);
  // Arrows: 1 px, Shift 10 px. The page's clock stands still for the three presses: a pause over
  // 1.2 s between two of them rightly makes a second undo step, and a slow computer took that long.
  await page.evaluate(() => { const at = Date.now(); window.__now = Date.now; Date.now = () => at; });
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await page.evaluate(() => { Date.now = window.__now; });
  it = await page.evaluate(() => document.querySelector('#slides-editor .sl-stagebox .cs-item[data-item="ibox000000001"]').style.cssText);
  assert.match(it, /left: 162px/);
  assert.match(it, /top: 140px/);
  // Snap: drag so the box's middle lands 5 stage px right of the slide's middle.
  const b2 = await boxOf(page, 'ibox000000001');
  const want = 960 - 200 + 5 - 162; // stage px to move so its left is 765 (middle 965)
  await page.mouse.move(b2.x + 20, b2.y + 20);
  await page.mouse.down();
  await page.mouse.move(b2.x + 20 + (want / 2) * k, b2.y + 20, { steps: 3 });
  await page.mouse.move(b2.x + 20 + want * k, b2.y + 20, { steps: 3 });
  const guide = await page.locator('#slides-editor .sl-glab').allInnerTexts();
  assert.ok(guide.includes('Middle of the slide'), guide.join());
  assert.equal(await page.locator('#slides-editor .sl-readout').count(), 1, 'the readout shows while dragging');
  await shot(page, 'editor-snap');
  await page.mouse.up();
  it = await page.evaluate(() => document.querySelector('#slides-editor .sl-stagebox .cs-item[data-item="ibox000000001"]').style.cssText);
  assert.match(it, /left: 760px/, 'snapped to the middle');
  assert.equal(await page.locator('#slides-editor .sl-glab').count(), 0, 'guides go on release');
  // Undo: back before the snap; again: before the arrows (the nudges are one step).
  await page.keyboard.press('Control+z');
  it = await page.evaluate(() => document.querySelector('#slides-editor .sl-stagebox .cs-item[data-item="ibox000000001"]').style.cssText);
  assert.match(it, /left: 162px/);
  await page.keyboard.press('Control+z');
  it = await page.evaluate(() => document.querySelector('#slides-editor .sl-stagebox .cs-item[data-item="ibox000000001"]').style.cssText);
  assert.match(it, /left: 160px/);
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+y');
  it = await page.evaluate(() => document.querySelector('#slides-editor .sl-stagebox .cs-item[data-item="ibox000000001"]').style.cssText);
  assert.match(it, /left: 760px/);
});

test('resize by a handle; Shift on a corner keeps the shape', async (t) => {
  if (!browser) { t.skip(why); return; }
  const w = worker();
  const s = { id: 'sresize000001', background: { color: '#f6f2ea' }, items: [{ id: 'ibox000000002', kind: 'shape', shape: 'rect', x: 200, y: 200, w: 400, h: 200, fill: '#344f3d' }] };
  const d = w.add('Sizes', [s]);
  const { page } = await desk(t, { w });
  await openDeck(page, d.id);
  const k = await scale(page);
  const b = await boxOf(page, 'ibox000000002');
  await page.mouse.click(b.x + 30, b.y + 30);
  const e = await page.locator('#slides-editor .sl-hd[data-h="e"]').boundingBox();
  await page.mouse.move(e.x + e.width / 2, e.y + e.height / 2);
  await page.mouse.down();
  await page.keyboard.down('Alt');
  await page.mouse.move(e.x + e.width / 2 + 100 * k, e.y + e.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  let st = await page.evaluate(() => document.querySelector('#slides-editor .sl-stagebox .cs-item[data-item="ibox000000002"]').style.cssText);
  assert.match(st, /width: 500px/);
  assert.match(st, /height: 200px/);
  const se = await page.locator('#slides-editor .sl-hd[data-h="se"]').boundingBox();
  await page.mouse.move(se.x + se.width / 2, se.y + se.height / 2);
  await page.mouse.down();
  await page.keyboard.down('Shift');
  await page.keyboard.down('Alt');
  await page.mouse.move(se.x + se.width / 2 + 100 * k, se.y + se.height / 2 + 5 * k, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await page.keyboard.up('Shift');
  st = await page.evaluate(() => document.querySelector('#slides-editor .sl-stagebox .cs-item[data-item="ibox000000002"]').style.cssText);
  assert.match(st, /width: 600px/);
  assert.match(st, /height: 240px/, 'the shape kept (500 x 200 -> 600 x 240)');
  // The inspector shows the numbers.
  assert.equal(await page.locator('.sl-insp input[aria-label="Width"]').inputValue(), '600');
});

test('slides: new from a layout, reorder by dragging, hide and delete from the right-click menu', async (t) => {
  if (!browser) { t.skip(why); return; }
  const { page, w } = await desk(t);
  await newDeck(page);
  await page.click('#slides-editor .newslide button[aria-label="New slide with a layout"]');
  await page.click('.sl-lp button[aria-label="New Verse slide"]');
  await page.click('#slides-editor .newslide button:has-text("New slide")');
  assert.equal(await page.locator('#slides-editor .sl-ti').count(), 3);
  await page.waitForTimeout(100);
  // Drag slide 3 above slide 1.
  const third = await page.locator('#slides-editor .sl-ti').nth(2).locator('.pick').boundingBox();
  const first = await page.locator('#slides-editor .sl-ti').nth(0).locator('.pick').boundingBox();
  const idsBefore = await page.evaluate(() => [...document.querySelectorAll('#slides-editor .sl-ti .cs-stage')].map((s) => s.dataset.slide));
  await page.mouse.move(third.x + 40, third.y + 20);
  await page.mouse.down();
  await page.mouse.move(third.x + 40, third.y - 30, { steps: 4 });
  await page.mouse.move(first.x + 40, first.y + 5, { steps: 6 });
  await page.mouse.up();
  const idsAfter = await page.evaluate(() => [...document.querySelectorAll('#slides-editor .sl-ti .cs-stage')].map((s) => s.dataset.slide));
  assert.deepEqual(idsAfter, [idsBefore[2], idsBefore[0], idsBefore[1]]);
  // Hide slide 2 from its menu, then delete it.
  await page.locator('#slides-editor .sl-ti').nth(1).locator('.pick').click({ button: 'right' });
  await page.click('.sl-menu button:has-text("Hide this slide")');
  assert.equal(await page.locator('#slides-editor .sl-ti').nth(1).getAttribute('data-hidden'), 'true');
  await page.locator('#slides-editor .sl-ti').nth(1).locator('.pick').click({ button: 'right' });
  await page.click('.sl-menu button:has-text("Delete")');
  assert.equal(await page.locator('#slides-editor .sl-ti').count(), 2);
  await waitPuts(page, w, 1);
  await page.waitForTimeout(800);
  assert.deepEqual(lastPut(w).deck.slides.map((s) => s.id), [idsBefore[2], idsBefore[1]]);
  // Undo brings it back where it was.
  await page.keyboard.press('Control+z');
  assert.equal(await page.locator('#slides-editor .sl-ti').count(), 3);
});

test('Delete removes the selected item; Ctrl+D and Ctrl+C / Ctrl+V copy it; Escape lets go', async (t) => {
  if (!browser) { t.skip(why); return; }
  const w = worker();
  const s = { id: 'sdelete000001', background: { color: '#f6f2ea' }, items: [{ id: 'ibox000000003', kind: 'shape', shape: 'ellipse', x: 300, y: 300, w: 200, h: 200, fill: '#b9a48e' }] };
  const d = w.add('Delete', [s]);
  const { page } = await desk(t, { w });
  await openDeck(page, d.id);
  const b = await boxOf(page, 'ibox000000003');
  await page.mouse.click(b.x + b.w / 2, b.y + b.h / 2);
  await page.keyboard.press('Control+d');
  assert.equal(await page.locator('#slides-editor .sl-stagebox .cs-item').count(), 2, 'Ctrl+D');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await page.waitForTimeout(50);
  assert.equal(await page.locator('#slides-editor .sl-stagebox .cs-item').count(), 3, 'Ctrl+V');
  await page.keyboard.press('Delete');
  assert.equal(await page.locator('#slides-editor .sl-stagebox .cs-item').count(), 2, 'Delete');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#slides-editor .sl-selb:not(.ghost)').count(), 0, 'nothing selected');
  assert.match(await page.locator('.sl-insp h2').innerText(), /^Slide 1$/);
});

test('the save: one PUT after a burst of changes, the exact body; the next one carries the new rev', async (t) => {
  if (!browser) { t.skip(why); return; }
  const w = worker();
  const s = { id: 'ssave00000001', background: { color: '#f6f2ea' }, items: [{ id: 'ibox000000004', kind: 'shape', shape: 'rect', x: 0, y: 0, w: 100, h: 100, fill: '#344f3d' }] };
  const d = w.add('Saves', [s]);
  const { page } = await desk(t, { w });
  await openDeck(page, d.id);
  const b = await boxOf(page, 'ibox000000004');
  await page.mouse.click(b.x + 10, b.y + 10);
  for (let i = 0; i < 5; i += 1) await page.keyboard.press('ArrowRight');
  await waitPuts(page, w, 1);
  await page.waitForTimeout(700);
  assert.equal(w.puts.length, 1);
  assert.deepEqual(w.puts[0], {
    baseRev: 1,
    deck: { v: 1, id: d.id, title: 'Saves', rev: 1, updatedAt: d.updatedAt, slides: [{ id: 'ssave00000001', background: { color: '#f6f2ea' }, items: [{ id: 'ibox000000004', kind: 'shape', x: 5, y: 0, w: 100, h: 100, shape: 'rect', fill: '#344f3d' }] }] },
  });
  await page.keyboard.press('ArrowDown');
  await waitPuts(page, w, 2);
  assert.equal(w.puts[1].baseRev, 2, 'the Worker’s new rev');
  assert.equal(w.puts[1].deck.slides[0].items[0].y, 1);
  // Leaving saves what is waiting at once.
  await page.keyboard.press('ArrowDown');
  await page.click('#slides-editor button[aria-label="Back to the slideshows"]');
  await page.waitForSelector('#slides-editor', { state: 'detached' });
  assert.equal(w.puts.length, 3);
  assert.equal(w.decks.get(d.id).slides[0].items[0].y, 2);
});

test('a stale save opens the newest copy and says so plainly; a refused save says Not saved with Try again', async (t) => {
  if (!browser) { t.skip(why); return; }
  const w = worker();
  const d = w.add('Stale', [{ id: 'sstale0000001', background: { color: '#f6f2ea' }, items: [{ id: 'ibox000000005', kind: 'shape', shape: 'rect', x: 0, y: 0, w: 100, h: 100 }] }]);
  const { page } = await desk(t, { w });
  await openDeck(page, d.id);
  // Someone else saved meanwhile (rev 2, a new title).
  w.decks.set(d.id, sanitizeDeck({ ...d, rev: 2, title: 'Changed elsewhere' }));
  const b = await boxOf(page, 'ibox000000005');
  await page.mouse.click(b.x + 10, b.y + 10);
  await page.keyboard.press('ArrowRight');
  await waitPuts(page, w, 1);
  await page.waitForSelector('#slides-editor .sl-toast');
  assert.match(await page.locator('#slides-editor .sl-toast').innerText(), /changed somewhere else, so its newest copy is open now/);
  assert.equal(await page.locator('#slides-editor .sl-title input').inputValue(), 'Changed elsewhere');
  // Next: the Worker refuses (500) once; Not saved, Try again saves.
  w.next.push({ when: (m, p) => m === 'PUT', answer: () => ({ status: 500, body: '{}', type: 'application/json' }) });
  await page.click('#slides-editor .sl-stagebox .cs-item[data-item="ibox000000005"]');
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.querySelector('#slides-editor .sl-saved').innerText.includes('Not saved'));
  await page.click('#slides-editor .sl-saved button:has-text("Try again")');
  await page.waitForFunction(() => document.querySelector('#slides-editor .sl-saved').innerText === 'Saved');
  assert.equal(w.decks.get(d.id).rev, 3);
});

test('leaving while saving is paused (429) asks "Not saved yet"; Leave keeps the library on what the Worker has', async (t) => {
  if (!browser) { t.skip(why); return; }
  const w = worker();
  const d = w.add('Paused', [{ id: 'spause0000001', background: { color: '#f6f2ea' }, items: [{ id: 'ibox000000009', kind: 'shape', shape: 'rect', x: 0, y: 0, w: 100, h: 100 }] }]);
  const { page } = await desk(t, { w });
  await openDeck(page, d.id);
  const puts = () => w.calls.filter((c) => c === `PUT /v1/cast/desk/slides/${d.id}`).length;
  const busy = () => ({ status: 429, body: '{"error":"slow-down"}', type: 'application/json' });
  const waitPut = async (count) => {
    const end = Date.now() + 4000;
    while (puts() < count && Date.now() < end) await page.waitForTimeout(50);
    assert.ok(puts() >= count, `${count} PUT(s) (got ${puts()})`);
  };
  w.next.push({ when: (m) => m === 'PUT', answer: busy }, { when: (m) => m === 'PUT', answer: busy });
  const b = await boxOf(page, 'ibox000000009');
  await page.mouse.click(b.x + 10, b.y + 10);
  await page.keyboard.press('ArrowRight');
  await waitPut(1);
  await page.click('#slides-editor button[aria-label="Back to the slideshows"]');
  const dlg = page.locator('.sl-dlg').filter({ hasText: 'Not saved yet' });
  await dlg.waitFor();
  assert.match(await dlg.innerText(), /Saving is paused for a moment/);
  assert.equal(await page.locator('#slides-editor').count(), 1, 'the editor is still open');
  // Stay: the next try goes through.
  await dlg.getByRole('button', { name: 'Stay and try again' }).click();
  await page.waitForFunction(() => document.querySelector('#slides-editor .sl-saved').innerText === 'Saved');
  assert.equal(w.decks.get(d.id).slides[0].items[0].x, 1);
  // Again, and this time Leave: the change is lost, and the library keeps the Worker's copy.
  w.next.push({ when: (m) => m === 'PUT', answer: busy }, { when: (m) => m === 'PUT', answer: busy });
  await page.click('#slides-editor .sl-stagebox .cs-item[data-item="ibox000000009"]');
  await page.keyboard.press('ArrowDown');
  await waitPut(puts() + 1);
  await page.click('#slides-editor button[aria-label="Back to the slideshows"]');
  await dlg.waitFor();
  await dlg.getByRole('button', { name: 'Leave' }).click();
  await page.waitForSelector('#slides-editor', { state: 'detached' });
  assert.equal(w.decks.get(d.id).slides[0].items[0].y, 0, 'the Worker never had the last change');
});

test('a picture: chosen, sent as an asset in parts, put on the slide; sent again unseen when the Worker had deleted it', async (t) => {
  if (!browser) { t.skip(why); return; }
  const { page, w } = await desk(t);
  await newDeck(page);
  await page.keyboard.press('Escape');
  const chooser = page.waitForEvent('filechooser');
  await page.click('#slides-editor .sl-top button:has-text("Picture")');
  await (await chooser).setFiles({ name: 'table.png', mimeType: 'image/png', buffer: PNG });
  await page.waitForSelector('#slides-editor .sl-stagebox .cs-image');
  assert.equal(w.uploads.length, 1);
  const up = w.uploads[0];
  assert.deepEqual({ type: up.type, bytes: up.bytes, name: up.name }, { type: 'image/png', bytes: PNG.length, name: 'table.png' });
  assert.equal(w.assets.get(up.id).parts.reduce((a, b) => a + b, 0), PNG.length, 'every byte sent, in parts');
  assert.ok(w.assets.get(up.id).done);
  await waitPuts(page, w, 1);
  await page.waitForTimeout(700);
  const img = putItems(w).find((i) => i.kind === 'image');
  assert.equal(img.asset, up.id);
  // Fitted to its own shape (4 x 3).
  assert.equal(Math.round((img.w / img.h) * 3), 4);
  // The Worker deletes it (a save without it would); Undo-like: the next save names it missing.
  w.assets.delete(up.id);
  await page.keyboard.press('ArrowLeft');
  await waitPuts(page, w, 3);
  await page.waitForTimeout(300);
  assert.equal(w.uploads.length, 2, 'sent again from the bytes kept in memory');
  const again = lastPut(w).deck.slides[0].items.find((i) => i.kind === 'image');
  assert.equal(again.asset, w.uploads[1].id, 'the deck names the new id');
  await page.waitForFunction(() => document.querySelector('#slides-editor .sl-saved').innerText === 'Saved');
});

test('the desk’s own keys wait while the editor is open; Present goes up through the press (or the plan)', async (t) => {
  if (!browser) { t.skip(why); return; }
  const { page, w } = await desk(t);
  await newDeck(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('b');
  await page.keyboard.press('n');
  await page.waitForTimeout(200);
  assert.deepEqual(w.presses, [], 'B and N did nothing to the TV');
  await editorMore(page, 'Present from the start');
  await page.waitForFunction(() => document.querySelector('#slides-editor .sl-toast'));
  assert.equal(w.presses.length, 1);
  const item = w.presses[0].data.item;
  assert.equal(item.kind, 'slide');
  assert.equal(w.presses[0].action, 'item');
  const deckId = [...w.decks.keys()][0];
  assert.equal(item.deck, deckId);
  assert.equal(item.slide, w.decks.get(deckId).slides[0].id);
  // The state poll tells the editor this slide is on the TV: the LIVE chip.
  await page.waitForSelector('#slides-editor .sl-tvchip:not([hidden])', { timeout: 6000 });
  assert.match(await page.locator('#slides-editor .sl-tvchip').innerText(), /LIVE\s*Slide 1 is on the TV/);
  await shot(page, 'editor-live');
});

test('Present hands the deck to the plan when the desk has castDesk.presentDeck', async (t) => {
  if (!browser) { t.skip(why); return; }
  const { page, w } = await desk(t, { host: { presentDeck: true } });
  await newDeck(page);
  await editorMore(page, 'Present from the start');
  await page.waitForFunction(() => window.__presented);
  assert.equal(await page.evaluate(() => window.__presented), [...w.decks.keys()][0]);
  assert.deepEqual(w.presses, []);
  // Each save tells the plan (its thumbnails of this deck redraw).
  await page.click('#slides-editor .sl-top button:has-text("Text")');
  await page.keyboard.type('Hi');
  await page.waitForFunction(() => window.__saved.length > 0, null, { timeout: 5000 });
});

test('the Slides list: cards with covers, search, duplicate and delete (asked first)', async (t) => {
  if (!browser) { t.skip(why); return; }
  const w = worker();
  let seed = 1;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const a = w.add('Store Night', [layoutSlide('title', random)]);
  w.add('Parent night', [layoutSlide('title-text', random)]);
  const { page } = await desk(t, { w, viewport: { width: 1920, height: 1080 } });
  await openSlides(page);
  await page.waitForSelector('.sl-deck .sl-thumb .cs-stage');
  assert.equal(await page.locator('.sl-deck').count(), 2);
  assert.equal(await page.locator('#place-count').innerText(), '2');
  assert.equal(await page.locator('#place-tv').isVisible(), true, 'the title bar has the way back');
  await shot(page, 'slides-list');
  await page.fill('.sl-search input', 'parent');
  assert.equal(await page.locator('.sl-deck').count(), 1);
  await page.fill('.sl-search input', '');
  await page.locator(`.sl-deck[data-deck="${a.id}"] button[aria-label="More for Store Night"]`).click();
  await page.click('.sl-menu button:has-text("Duplicate")');
  await page.waitForFunction(() => document.querySelectorAll('.sl-deck').length === 3);
  assert.ok([...w.decks.values()].some((d) => d.title === 'Store Night (copy)'));
  await page.locator(`.sl-deck[data-deck="${a.id}"] button[aria-label="More for Store Night"]`).click();
  await page.click('.sl-menu button:has-text("Delete")');
  await page.waitForSelector('.sl-dlg');
  assert.match(await page.locator('.sl-dlg h2').innerText(), /Delete “Store Night”\?/);
  await page.click('.sl-dlg button:has-text("Delete")');
  await page.waitForFunction(() => document.querySelectorAll('.sl-deck').length === 2);
  assert.equal(w.decks.has(a.id), false);
  // Back to the TV.
  await page.click('#place-tv');
  assert.equal(await page.locator('.cols').isVisible(), true);
});

test('Import a PowerPoint: the bridge makes the deck; each background is an asset; the summary opens it', async (t) => {
  if (!browser) { t.skip(why); return; }
  const { page, w } = await desk(t, { host: { importDeck: true }, viewport: { width: 1920, height: 1080 } });
  await openSlides(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import a PowerPoint' }).first().click();
  await (await chooser).setFiles({ name: 'Grand Prix.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer: Buffer.from('PK fake pptx') });
  await page.waitForSelector('.sl-dlg .sl-ilist');
  assert.equal(w.uploads.length, 2, 'a background each');
  assert.equal(w.posts.length, 1);
  const posted = w.posts[0].deck;
  assert.equal(posted.slides.length, 2);
  assert.equal(posted.slides[0].background.asset, w.uploads[0].id);
  assert.equal(posted.slides[0].background.color, '#000000');
  assert.match(posted.slides[0].items[0].id, /^i[a-z0-9]{16}$/, 'ids given');
  assert.equal(posted.slides[0].notes, 'Say hello');
  assert.match(await page.locator('.sl-dlg').innerText(), /Grand Prix is ready/);
  assert.match(await page.locator('.sl-dlg').innerText(), /1 text box, editable/);
  assert.match(await page.locator('.sl-dlg').innerText(), /Bebas Neue/);
  await shot(page, 'import-result');
  await page.click('.sl-dlg button:has-text("Open in the editor")');
  await page.waitForSelector('#slides-editor .sl-stagebox .cs-text');
  assert.equal(await page.locator('#slides-editor .sl-title input').inputValue(), 'Grand Prix');
});

test('without the app’s bridge, Import says it needs the KVBC Awana app', async (t) => {
  if (!browser) { t.skip(why); return; }
  const { page } = await desk(t);
  await openSlides(page);
  await page.getByRole('button', { name: 'Import a PowerPoint' }).first().click();
  await page.waitForSelector('.sl-dlg');
  assert.match(await page.locator('.sl-dlg h2').innerText(), /needs the KVBC Awana app/);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.sl-dlg').count(), 0);
});

/* ── 12.1: the polish from the end-to-end run, and motion and sound ── */

/** A quiet WAV tone (8 kHz, 8-bit mono): the sound a slide plays. */
function toneWav(seconds = 1) {
  const rate = 8000;
  const len = rate * seconds;
  const b = Buffer.alloc(44 + len);
  b.write('RIFF', 0, 'ascii'); b.writeUInt32LE(36 + len, 4); b.write('WAVE', 8, 'ascii');
  b.write('fmt ', 12, 'ascii'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34);
  b.write('data', 36, 'ascii'); b.writeUInt32LE(len, 40);
  b.fill(128, 44);
  return b;
}

test('12.1: a text box grows downward as words are typed and pasted, never spilling; past the slide, a quiet note', async (t) => {
  if (!browser) { t.skip(why); return; }
  const w = worker();
  const s = layoutSlide('blank', () => 0.3);
  s.id = 'sgrow00000001';
  s.items = [
    { id: 'iwords0000001', kind: 'text', x: 200, y: 300, w: 1200, h: 130, valign: 'top', font: 'Jost', size: 96, weight: 600, color: '#3a332a', lineHeight: 1.1, letterSpacing: 0, paragraphs: [{ align: 'left', runs: [{ text: 'Store opens' }] }] },
  ];
  const d = w.add('Grow', [s]);
  const { page } = await desk(t, { w });
  await openDeck(page, d.id);
  const b = await boxOf(page, 'iwords0000001');
  await page.mouse.dblclick(b.x + 40, b.y + 40);
  await page.waitForSelector('#slides-editor .cs-item[data-item="iwords0000001"] .cs-text-body[contenteditable="true"]');
  await page.keyboard.press('End');
  const height = () => page.evaluate(() => parseFloat(document.querySelector('#slides-editor .cs-item[data-item="iwords0000001"]').style.height));
  const wordsFit = () => page.evaluate(() => {
    const box = document.querySelector('#slides-editor .cs-item[data-item="iwords0000001"]');
    return box.querySelector('.cs-text-body').offsetHeight <= box.offsetHeight + 1;
  });
  assert.equal(await height(), 130);
  // A second line: the box grows (downward: its top stays) to hold it.
  await page.keyboard.press('Enter');
  await page.keyboard.type('at 7:15');
  assert.ok(await height() > 200, `grew to ${await height()}`);
  assert.ok(await wordsFit(), 'the words fit their box');
  assert.equal(await page.evaluate(() => document.querySelector('#slides-editor .cs-item[data-item="iwords0000001"]').style.top), '300px');
  assert.equal(await page.locator('.sl-insp .sl-past').isVisible(), false);
  await shot(page, 'editor-grow-typed');
  // A paste of many lines: it grows past the foot of the slide, and the inspector says so, quietly.
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', '\nBring your shares\nShop with kindness\nSay thank you\nHave fun\nSee you next week\nWednesday at 6:30\nGame time after');
    document.querySelector('#slides-editor .cs-text-body[contenteditable="true"]').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await page.waitForFunction(() => parseFloat(document.querySelector('#slides-editor .cs-item[data-item="iwords0000001"]').style.height) > 900);
  assert.ok(await wordsFit(), 'the pasted words fit their box');
  await page.waitForSelector('.sl-insp .sl-past:not([hidden])');
  assert.equal(await page.locator('.sl-insp .sl-past').innerText(), 'These words go past the slide.');
  await shot(page, 'editor-grow-past');
  await page.keyboard.press('Escape');
  await waitPuts(page, w, 1);
  await page.waitForTimeout(700);
  const saved = lastPut(w).deck.slides[0].items[0];
  assert.ok(saved.h > 900 && saved.y === 300, `saved grown: ${saved.y} + ${saved.h}`);
  // A smaller size in the inspector never shrinks it (it only grows); a bigger one grows it more.
  await page.locator('.sl-insp input[aria-label="Size"]').fill('140');
  await page.locator('.sl-insp input[aria-label="Size"]').press('Enter');
  await page.waitForFunction((h0) => parseFloat(document.querySelector('#slides-editor .cs-item[data-item="iwords0000001"]').style.height) > h0, saved.h);
  assert.ok(await wordsFit());
});

test('12.1: the storage bar reads in one unit ("0.5 MB of 1 GB used · 1 GB free")', async (t) => {
  if (!browser) { t.skip(why); return; }
  const w = worker();
  w.bytes = 503 * 1024;
  w.max = 1024 ** 3;
  w.add('Store Night', [layoutSlide('title', () => 0.4)]);
  const { page } = await desk(t, { w, viewport: { width: 1920, height: 1080 } });
  await openSlides(page);
  await page.waitForSelector('.sl-storage');
  const words = await page.locator('.sl-storage').innerText();
  assert.match(words, /0\.5 MB of 1 GB used/);
  assert.match(words, /1 GB free/);
  assert.ok(!/1024 MB|KB of/.test(words), words);
});

test('12.1: Transition, Build and Sound in the editor: badges, the thumbnail note, the saved deck, and Preview', async (t) => {
  if (!browser) { t.skip(why); return; }
  const w = worker();
  const s1 = layoutSlide('title', () => 0.2);
  s1.id = 'smotion000001';
  const s2 = layoutSlide('blank', () => 0.3);
  s2.id = 'smotion000002';
  s2.items = [
    { id: 'ileft00000001', kind: 'shape', shape: 'rect', x: 200, y: 300, w: 400, h: 400, fill: '#344f3d' },
    { id: 'iright0000001', kind: 'shape', shape: 'ellipse', x: 1200, y: 300, w: 400, h: 400, fill: '#b9a48e' },
  ];
  const d = w.add('Motion', [s1, s2]);
  const { page } = await desk(t, { w });
  await openDeck(page, d.id);
  await page.locator('#slides-editor .sl-tl li[data-i="1"] .pick').click();
  await page.waitForFunction(() => document.querySelector('#slides-editor .sl-stagebox .cs-stage').dataset.slide === 'smotion000002');
  // The slide's Transition: Push.
  await page.waitForSelector('.sl-insp button[aria-label="Push"]');
  assert.match(await page.locator('.sl-insp').innerText(), /The standard: a 0\.4 s fade/);
  await page.click('.sl-insp button[aria-label="Push"]');
  await page.waitForFunction(() => document.querySelector('#slides-editor .sl-tl li[data-i="1"] .motion')?.textContent === 'Push');
  // Builds: the square fades in first, the circle rises second; each wears its step.
  const pick = async (id) => { const b = await boxOf(page, id); await page.mouse.click(b.x + b.w / 2, b.y + b.h / 2); await page.waitForSelector('.sl-insp select[aria-label="Build"]'); };
  await pick('ileft00000001');
  await page.selectOption('.sl-insp select[aria-label="Build"]', 'fade');
  await pick('iright0000001');
  await page.selectOption('.sl-insp select[aria-label="Build"]', 'rise');
  await page.waitForFunction(() => document.querySelectorAll('#slides-editor .sl-buildno').length === 2);
  assert.deepEqual(await page.locator('#slides-editor .sl-buildno').allInnerTexts(), ['1', '2']);
  assert.match(await page.locator('.sl-insp').innerText(), /Comes in on Next: step 2 of 2/);
  // A sound from the Insert menu: sent as an asset, a small speaker on the canvas only.
  await page.keyboard.press('Escape');
  await page.click('#slides-editor .sl-top button:has-text("Layout")');
  const chooser = page.waitForEvent('filechooser');
  await page.click('.sl-menu button:has-text("Sound")');
  const wav = toneWav();
  await (await chooser).setFiles({ name: 'welcome-music.wav', mimeType: 'audio/wav', buffer: wav });
  await page.waitForSelector('#slides-editor .sl-stagebox .cs-audio svg.cs-speaker');
  const up = w.uploads.at(-1);
  assert.deepEqual({ type: up.type, bytes: up.bytes, name: up.name }, { type: 'audio/wav', bytes: wav.length, name: 'welcome-music.wav' });
  // Its panel: keep playing into the next slides of the section (background music).
  await page.waitForSelector('.sl-insp [aria-label="Keep playing into the next slides of this section"]');
  await page.click('.sl-insp [aria-label="Keep playing into the next slides of this section"]');
  await page.waitForFunction(() => document.querySelector('#slides-editor .sl-tl li[data-i="1"] .motion')?.textContent === 'Push · 2 builds · Sound');
  await shot(page, 'editor-motion');
  await waitPuts(page, w, 1);
  await page.waitForTimeout(900);
  const slide = lastPut(w).deck.slides[1];
  assert.deepEqual(slide.transition, { kind: 'push', ms: 400 });
  assert.deepEqual(slide.items.map((i) => [i.kind, i.build || null]), [['shape', { order: 1, effect: 'fade' }], ['shape', { order: 2, effect: 'rise' }], ['audio', null]]);
  assert.deepEqual(slide.items[2], { id: slide.items[2].id, kind: 'audio', x: 1740, y: 60, w: 120, h: 120, asset: up.id, keep: true });
  // Preview: the transition from slide 1, then each build, in the canvas; then it goes by itself.
  await page.keyboard.press('Escape');
  await editorMore(page, 'Preview this slide');
  await page.waitForSelector('#slides-editor .sl-preview');
  await page.waitForFunction(() => /^Push · 0\.4 s/.test(document.querySelector('#slides-editor .sl-pvcap').textContent));
  await page.waitForFunction(() => document.querySelector('#slides-editor .sl-pvcap')?.textContent === 'Build 1 of 2', null, { timeout: 4000 });
  const mid = await page.evaluate(() => [...document.querySelectorAll('#slides-editor .sl-preview .cs-item[data-build]')].map((b) => b.style.visibility || 'shown'));
  assert.deepEqual(mid, ['shown', 'hidden']);
  await shot(page, 'editor-preview');
  await page.waitForFunction(() => document.querySelector('#slides-editor .sl-pvcap')?.textContent === 'Build 2 of 2', null, { timeout: 4000 });
  await page.waitForSelector('#slides-editor .sl-preview', { state: 'detached', timeout: 6000 });
  // Esc stops a preview at once.
  await editorMore(page, 'Preview this slide');
  await page.waitForSelector('#slides-editor .sl-preview');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#slides-editor .sl-preview', { state: 'detached', timeout: 1000 });
});

// Owner 2026-12-01, super simple (mock-ups cast-mockups/v12-simple/shots/5 and 6): a slim toolbar
// and Done; a small panel by what is selected; More options brings the full side panel.
test('the editor, super simple: Text, Picture, Video, Layout, Undo and Done; the small panel by a text box; More options', async (t) => {
  if (!browser) { t.skip(why); return; }
  const w = worker();
  const s = layoutSlide('blank', () => 0.3);
  s.id = 'sblank0000003';
  s.notes = 'Cubbies and Sparks shop first.';
  s.items = [{ id: 'iwords0000002', kind: 'text', x: 200, y: 300, w: 1200, h: 200, valign: 'middle', font: 'Jost', size: 96, weight: 600, color: '#3a332a', lineHeight: 1.1, letterSpacing: 0, paragraphs: [{ align: 'left', runs: [{ text: 'Store opens' }] }] }];
  const d = w.add('Simple', [s]);
  const { page } = await desk(t, { w, viewport: { width: 1920, height: 1080 } });
  await openDeck(page, d.id, { simple: true });
  // The toolbar's words, left to right; Present, Preview and Redo are in More.
  const words = await page.locator('#slides-editor .sl-top > button').evaluateAll((bs) => bs.map((b) => b.textContent.trim() || b.getAttribute('aria-label')));
  assert.deepEqual(words, ['Back to the slideshows', 'Text', 'Picture', 'Video', 'Layout', 'Undo', 'More', 'Done']);
  // Nothing selected: no side panel, no notes, no zoom bar; Slide options waits in the corner.
  const shown = (sel) => page.locator(sel).isVisible();
  assert.deepEqual([await shown('#slides-editor .sl-side'), await shown('#slides-editor .sl-notes'), await shown('#slides-editor .sl-bar'), await shown('#slides-editor .sl-slideopts')], [false, false, false, true]);
  // A text box picked: the small panel beside it, its size, colours, B and I.
  const b = await boxOf(page, 'iwords0000002');
  await page.mouse.click(b.x + b.w / 2, b.y + b.h / 2);
  await page.waitForSelector('#slides-editor .sl-floaty:not([hidden])');
  const f = await page.locator('#slides-editor .sl-floaty').boundingBox();
  assert.ok(f.x >= b.x + b.w, 'the small panel sits beside the box, not over it');
  assert.equal(await page.locator('#slides-editor .sl-floaty .stepr .v').innerText(), '96');
  assert.equal(await page.locator('#slides-editor .sl-floaty .sw').count(), 5);
  await shot(page, 'editor-simple');
  await page.click('#slides-editor .sl-floaty button[aria-label="Bigger"]');
  await page.waitForFunction(() => document.querySelector('#slides-editor .sl-floaty .stepr .v')?.textContent === '106');
  await page.click('#slides-editor .sl-floaty button[aria-label="Color: Green"]');
  await page.click('#slides-editor .sl-floaty button[aria-label^="Bold"]');
  await waitPuts(page, w, 1);
  await page.waitForTimeout(1800);
  const it = lastPut(w).deck.slides[0].items[0];
  assert.equal(it.size, 106);
  assert.equal(it.color, '#344f3d');
  assert.equal(it.paragraphs[0].runs[0].bold, true);
  // More options: the full side panel, the notes and the zoom; the small panel goes.
  await page.click('#slides-editor .sl-floaty .moreo');
  await page.waitForSelector('#slides-editor .sl-side', { state: 'visible' });
  assert.equal(await shown('#slides-editor .sl-floaty'), false);
  assert.equal(await shown('#slides-editor .sl-notes'), true);
  assert.equal(await page.locator('#slides-editor .sl-notes textarea').inputValue(), 'Cubbies and Sparks shop first.');
  assert.equal(await page.locator('.sl-insp input[aria-label="Size"]').inputValue(), '106');
  await shot(page, 'editor-more-options');
  await page.click('#slides-editor .sl-sidehead button:has-text("Close")');
  await page.waitForSelector('#slides-editor .sl-side', { state: 'hidden' });
  // Done leaves for the slideshows.
  await page.click('#slides-editor .sl-top button:has-text("Done")');
  await page.waitForSelector('#slides-editor', { state: 'detached' });
});
