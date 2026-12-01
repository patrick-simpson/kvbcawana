// Cast slides (KVBC Awana 12): the ONE renderer, site/cast/slides/render.js
// (docs/CAST-SLIDES-FORMAT.md section 2). The editor, the thumbnails, the phone and the TV
// all draw with it, so it is tested in a real browser (Playwright's Chromium, the lobby
// computer's engine): skipped where Playwright or its browser is missing.
//
// CAST_SLIDES_SHOTS=<dir> saves the review screenshots (each slide at 1920 x 1080, and the
// 320 px thumbnails).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizeDeck } from '../../shared/castSlides.js';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(SITE, '..');
const CAST = path.join(SITE, 'cast');
const read = (...p) => readFileSync(path.join(SITE, ...p), 'utf8');
const render = read('cast', 'slides', 'render.js');
const SAMPLE = JSON.parse(read('cast', 'slides', 'sample-deck.json'));

/* ── Without a browser ── */

test('the renderer builds DOM only: never HTML from a string', () => {
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|createContextualFragment/.test(render));
  // Only the two shared modules, beside it on the Cast site.
  const imports = [...render.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]);
  assert.deepEqual(imports, ['../shared/castSlides.js', '../shared/classroomRemote.js']);
  // Scripture reads its pages with the TV's own rule (shared scriptureRuns).
  assert.match(render, /scriptureRuns\(item\.pages\[n - 1\]\)/);
  assert.match(read('cast', 'screen', 'screen.js'), /R\.scriptureRuns\(/);
});

test('the sample deck is clean as it stands, covers every kind and is six slides', () => {
  assert.deepEqual(sanitizeDeck(SAMPLE), SAMPLE);
  assert.equal(SAMPLE.slides.length, 6);
  const kinds = new Set(SAMPLE.slides.flatMap((s) => s.items.map((i) => i.kind)));
  assert.deepEqual([...kinds].sort(), ['clock', 'countdown', 'image', 'scripture', 'shape', 'text', 'video']);
  const shapes = new Set(SAMPLE.slides.flatMap((s) => s.items.filter((i) => i.kind === 'shape').map((i) => i.shape)));
  assert.deepEqual([...shapes].sort(), ['arrow', 'ellipse', 'line', 'rect']);
});

test('the build copies the cleaner and the renderer into Cast\'s site', () => {
  const build = read('build.mjs');
  assert.match(build, /cpSync\(path\.join\(ROOT, 'shared', 'castSlides\.js'\), path\.join\(out, 'shared', 'castSlides\.js'\)\);/);
  assert.match(build, /for \(const f of \['render\.js', 'motion\.js', 'slides\.css', 'demo\.html', 'demo\.js', 'sample-deck\.json'\]\) cpSync\(path\.join\(src, 'slides', f\), path\.join\(out, 'slides', f\)\);/);
  for (const f of ['shared/castSlides.js', 'slides/render.js', 'slides/motion.js', 'slides/slides.css', 'slides/demo.html']) assert.ok(build.includes(`'${f}'`), f);
});

test('the motion module (12.1) builds no HTML, imports nothing, and moves only with no-preference for motion', () => {
  const motion = read('cast', 'slides', 'motion.js');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(motion));
  assert.ok(!/^import /m.test(motion));
  assert.match(motion, /prefers-reduced-motion: no-preference/);
  // Every animation is a Web Animation (nothing that depends on a stylesheet).
  assert.ok(!/classList\.add\('(?!cs-unbuilt)/.test(motion));
});

test('the check page is unlinked and says noindex; the stylesheet brings the church fonts', () => {
  const demo = read('cast', 'slides', 'demo.html');
  assert.match(demo, /<meta name="robots" content="noindex, nofollow">/);
  for (const f of ['index.html', path.join('screen', 'index.html'), path.join('desk', 'index.html')]) assert.ok(!read('cast', f).includes('slides/demo'), f);
  const css = read('cast', 'slides', 'slides.css');
  for (const font of ['Jost-Variable.ttf', 'Almarai-Light.ttf', 'Almarai-Regular.ttf', 'Almarai-Bold.ttf']) assert.ok(css.includes(`url('../church/fonts/${font}')`), font);
});

/* ── In the browser ── */

let chromium = null;
try {
  chromium = createRequire(import.meta.url)('playwright').chromium;
} catch { /* no Playwright: the browser tests skip */ }

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf' };
/** site/cast as the Cast site lays it out, with /shared/ from the repo's shared/ (as the build copies it). */
function serve() {
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const rel = decodeURIComponent(url.pathname);
    const file = rel.startsWith('/shared/') ? path.join(ROOT, rel) : path.join(CAST, rel);
    if (!file.startsWith(ROOT) || rel.includes('..')) { res.writeHead(403).end(); return; }
    try {
      const body = readFileSync(file);
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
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

/** A page on the check page, failing the test on any error the page logs or throws. */
async function open(t, query, viewport = { width: 1920, height: 1080 }) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/i\.ytimg\.com|ERR_|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  // YouTube's poster is not fetched in tests (no network needed): an empty answer.
  await page.route('https://i.ytimg.com/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.goto(`${origin}/slides/demo.html${query}`);
  await page.waitForFunction(() => window.__slidesReady);
  await page.evaluate(() => window.__slidesReady);
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, [], 'the page logged no errors');
  });
  return page;
}

test('every sample slide draws at 1920 x 1080: real text, every item placed', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const page = await open(t, '?only=big&slide=1');
  const shots = process.env.CAST_SLIDES_SHOTS;
  if (shots) mkdirSync(shots, { recursive: true });
  for (let n = 1; n <= 6; n += 1) {
    await page.goto(`${origin}/slides/demo.html?only=big&slide=${n}`);
    await page.waitForFunction(() => window.__slidesReady);
    await page.evaluate(() => window.__slidesReady);
    const info = await page.evaluate(() => {
      const stage = document.querySelector('#big .cs-stage');
      const r = stage.getBoundingClientRect();
      return {
        w: r.width, h: r.height, x: r.x, y: r.y,
        mode: stage.dataset.mode,
        items: [...stage.querySelectorAll(':scope > .cs-item')].map((b) => ({ kind: b.dataset.kind, id: b.dataset.item, left: b.offsetLeft, top: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight })),
        text: stage.textContent,
      };
    });
    const slide = SAMPLE.slides[n - 1];
    assert.deepEqual([info.w, info.h, info.x, info.y], [1920, 1080, 0, 0], `slide ${n} fills the screen`);
    assert.equal(info.mode, 'edit');
    assert.deepEqual(info.items.map((i) => i.id), slide.items.map((i) => i.id), 'one box an item, in order, with its id (edit mode)');
    info.items.forEach((b, i) => {
      const it = slide.items[i];
      assert.deepEqual([b.kind, b.left, b.top, b.w, b.h], [it.kind, it.x, it.y, it.w, it.h], `${it.id} sits where the deck says`);
    });
    for (const it of slide.items.filter((i) => i.kind === 'text')) {
      for (const p of it.paragraphs) for (const r of p.runs) assert.ok(info.text.includes(r.text), `"${r.text}" is drawn as text`);
    }
    if (shots) await page.screenshot({ path: path.join(shots, `slide-${n}-1920.png`) });
  }
});

test('the fonts are the church\'s own: Jost and Almarai load and are used', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const page = await open(t, '?only=big&slide=2');
  const fonts = await page.evaluate(() => ({
    jost: document.fonts.check("600 100px 'Jost'"),
    almarai: document.fonts.check("400 50px 'Almarai'"),
    loaded: [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/['"]/g, '')),
  }));
  assert.ok(fonts.jost && fonts.almarai);
  assert.ok(fonts.loaded.includes('Jost') && fonts.loaded.includes('Almarai'), fonts.loaded.join());
});

test('Scripture: the page with small verse numbers, the reference above; the next page by opts', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const page = await open(t, '?only=big&slide=4');
  const v = await page.evaluate(async () => {
    const R = await import('/slides/render.js');
    const deck = await (await fetch('/slides/sample-deck.json')).json();
    const verse = document.querySelector('#big .cs-verse');
    const words = verse.querySelector('.cs-verse-words');
    const second = R.renderSlide(deck.slides[3], { scripturePage: 2 });
    const third = R.renderSlide(deck.slides[3], { live: { iverse00000001: { page: 9 } } });
    return {
      ref: verse.querySelector('.cs-verse-ref').textContent,
      vn: [...words.querySelectorAll('sup.cs-vn')].map((s) => s.textContent),
      words: words.textContent,
      size: parseFloat(words.style.fontSize),
      fits: words.offsetHeight + verse.querySelector('.cs-verse-ref').offsetHeight < verse.clientHeight,
      foot: verse.querySelector('.cs-verse-foot')?.textContent,
      page2: second.querySelector('.cs-verse-words').textContent,
      foot2: second.querySelector('.cs-verse-foot').textContent,
      foot3: third.querySelector('.cs-verse-foot').textContent,
    };
  });
  assert.equal(v.ref, 'Psalm 119:105-106 (KJV)');
  assert.deepEqual(v.vn, ['105']);
  assert.match(v.words, /Thy word is a lamp unto my feet/);
  assert.ok(v.size > 60 && v.size <= 150, `fitted big (${v.size})`);
  assert.ok(v.fits);
  assert.equal(v.foot, '1 of 2');
  assert.match(v.page2, /^106I have sworn/);
  assert.equal(v.foot2, '2 of 2');
  assert.equal(v.foot3, '2 of 2', 'a page past the end is the last');
});

test('the ESV names esv.org beside the page count (Crossway\'s terms)', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const page = await open(t, '?only=big&slide=4');
  const foot = await page.evaluate(async () => {
    const R = await import('/slides/render.js');
    const slide = { id: 'sesv0000000001', items: [{ id: 'iesv0000000001', kind: 'scripture', x: 0, y: 0, w: 1920, h: 1080, ref: 'John 3:16', version: 'ESV', pages: ['[16] For God so loved the world'] }] };
    return R.renderSlide(slide).querySelector('.cs-verse-foot')?.textContent;
  });
  assert.equal(foot, 'esv.org');
});

test('countdown and clock: m:ss from endsAt and now, h:mm am/pm; updateLive moves them', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const page = await open(t, '?only=big&slide=6');
  const r = await page.evaluate(async () => {
    const R = await import('/slides/render.js');
    const deck = await (await fetch('/slides/sample-deck.json')).json();
    const slide = deck.slides[5];
    const shown = [...document.querySelectorAll('#big .cs-figures')].map((f) => f.dataset.text);
    let t = new Date(2026, 10, 25, 9, 5, 0).getTime();
    const opts = { now: () => t, live: { igamecount0001: { endsAt: t + 61000 } } };
    const stage = R.renderSlide(slide, opts);
    const read = () => [...stage.querySelectorAll('.cs-figures')].map((f) => f.dataset.text);
    const first = read();
    t += 2500;
    const next = R.updateLive(stage, slide, opts);
    const second = read();
    t += 120000;
    R.updateLive(stage, slide, opts);
    return { shown, first, second, next, held: read(), title: stage.querySelector('.cs-face-title').textContent, cells: stage.querySelectorAll('.cs-cell').length };
  });
  assert.deepEqual(r.shown, ['6:42 pm', '5:00'], 'the clock at the page\'s fixed time; a countdown not running shows its length');
  assert.deepEqual(r.first, ['9:05 am', '1:01']);
  assert.deepEqual(r.second, ['9:05 am', '0:59'], 'rounded up');
  assert.ok(r.next > 0 && r.next <= 1000);
  assert.deepEqual(r.held, ['9:07 am', '0:00'], 'holds at 0:00');
  assert.equal(r.title, 'Game time in');
});

test('video: a poster and a play mark in thumb and edit; the TV mounts its own player', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const page = await open(t, '?only=big&slide=5');
  const r = await page.evaluate(async () => {
    const R = await import('/slides/render.js');
    const deck = await (await fetch('/slides/sample-deck.json')).json();
    const slide = deck.slides[4];
    const big = document.querySelector('#big .cs-video');
    const mounted = [];
    const tv = R.renderSlide(slide, { mode: 'tv', media: { mount: (el, item) => { mounted.push(item.youtube); el.append(Object.assign(document.createElement('div'), { className: 'player' })); } } });
    const tvNoHook = R.renderSlide(slide, { mode: 'tv' });
    const file = R.renderSlide({ id: 'sfile000000001', items: [{ id: 'ifile000000001', kind: 'video', x: 0, y: 0, w: 640, h: 360, asset: 'aclip000000001', start: 5 }] }, { assetUrl: () => '/clip.mp4' });
    await new Promise((res) => setTimeout(res, 20));
    const v = file.querySelector('video');
    return {
      poster: big.querySelector('img').getAttribute('src'),
      play: !!big.querySelector('svg.cs-play circle'),
      tv: { mounted, player: !!tv.querySelector('.cs-video .player'), poster: !!tv.querySelector('.cs-video img') },
      noHook: !!tvNoHook.querySelector('.cs-video img'),
      file: { src: v.getAttribute('src'), preload: v.preload, muted: v.muted, autoplay: v.autoplay },
    };
  });
  assert.equal(r.poster, 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
  assert.ok(r.play);
  assert.deepEqual(r.tv, { mounted: ['dQw4w9WgXcQ'], player: true, poster: false });
  assert.ok(r.noHook, 'no player hook: the poster');
  assert.deepEqual(r.file, { src: '/clip.mp4#t=5', preload: 'metadata', muted: true, autoplay: false });
});

test('pictures and shapes: crop, radius, border; rect, ellipse, line and arrow as vectors', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const page = await open(t, '?only=big&slide=3');
  const r = await page.evaluate(() => {
    const stage = document.querySelector('#big .cs-stage');
    const pic = stage.querySelector('.cs-image');
    const img = pic.querySelector('img');
    const kinds = [...stage.querySelectorAll('.cs-shape')].map((s) => (s.querySelector('svg') ? [...s.querySelector('svg').children].map((c) => c.tagName).join('+') : getComputedStyle(s.querySelector('.cs-fill')).borderRadius));
    return {
      viewBox: img.style.getPropertyValue('object-view-box'),
      loaded: img.naturalWidth,
      radius: getComputedStyle(pic).borderRadius,
      ring: getComputedStyle(pic.querySelector('.cs-ring')).borderTopWidth,
      kinds,
      rotated: [...stage.querySelectorAll('.cs-item')].filter((b) => b.style.transform.startsWith('rotate(')).length,
    };
  });
  assert.equal(r.viewBox, 'inset(10% 15% 10% 25%)');
  assert.equal(r.loaded, 1600);
  assert.equal(r.radius, '32px');
  assert.equal(r.ring, '8px');
  assert.deepEqual(r.kinds, ['50%', 'line+polygon', '5px']);
  assert.equal(r.rotated, 3);
});

test('a thumbnail is the same slide scaled: every box and fitted size match the big one', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const page = await open(t, '?thumb=320');
  for (let n = 0; n < 6; n += 1) {
    if (n) {
      await page.click(`.thumb:nth-child(${n + 1})`);
      await page.evaluate(async () => { const R = await import('/slides/render.js'); await R.settleSlide(document.querySelector('#big .cs-stage')); });
    }
    const r = await page.evaluate((i) => {
      const geo = (stage) => [...stage.querySelectorAll('*')].map((e) => [e.tagName, e.className.baseVal ?? e.className, e.offsetLeft ?? 0, e.offsetTop ?? 0, e.offsetWidth ?? 0, e.offsetHeight ?? 0, getComputedStyle(e).fontSize].join(' '));
      const big = document.querySelector('#big .cs-stage');
      const thumb = document.querySelectorAll('.thumb .cs-stage')[i];
      const r = thumb.getBoundingClientRect();
      const b = thumb.parentElement.getBoundingClientRect();
      return { big: geo(big), thumb: geo(thumb), scale: r.width / 1920, mode: thumb.dataset.mode, ids: thumb.querySelectorAll('[data-item]').length, gap: [r.x - b.x, r.y - b.y, b.right - r.right, b.bottom - r.bottom] };
    }, n);
    assert.deepEqual(r.gap.map((g) => Math.round(g)), [0, 0, 0, 0], `slide ${n + 1}: the thumbnail fills its 16:9 button exactly`);
    assert.deepEqual(r.thumb, r.big, `slide ${n + 1}: the thumbnail lays out exactly as the big slide`);
    assert.ok(Math.abs(r.scale - 320 / 1920) < 1e-6);
    assert.equal(r.mode, 'thumb');
    assert.equal(r.ids, 0, 'no editor ids on a thumbnail');
  }
  const shots = process.env.CAST_SLIDES_SHOTS;
  if (shots) {
    mkdirSync(shots, { recursive: true });
    await page.locator('#thumbs').screenshot({ path: path.join(shots, 'thumbs-320.png') });
  }
});

test('text stays text: a run that looks like HTML is drawn as words', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const page = await open(t, '?only=big');
  const r = await page.evaluate(async () => {
    const R = await import('/slides/render.js');
    const stage = R.renderSlide({ id: 'shtml000000001', items: [{ id: 'ihtml000000001', kind: 'text', x: 0, y: 0, w: 800, h: 200, paragraphs: [{ align: 'center', runs: [{ text: '<img src=x onerror="window.hit=1">', font: "Jost'; color: red" }] }] }] });
    document.body.append(stage);
    await new Promise((res) => setTimeout(res, 50));
    return { imgs: stage.querySelectorAll('img').length, text: stage.textContent, hit: window.hit ?? 0, family: getComputedStyle(stage.querySelector('.cs-text-body')).fontFamily };
  });
  assert.deepEqual([r.imgs, r.hit], [0, 0]);
  assert.equal(r.text, '<img src=x onerror="window.hit=1">');
  assert.match(r.family, /^Jost/, 'a font that is not a family name falls back to Jost');
});

test('never throws: junk, a broken asset source, a throwing player, odd numbers', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const page = await open(t, '?only=big');
  const r = await page.evaluate(async () => {
    const R = await import('/slides/render.js');
    const junk = [null, undefined, 0, 'x', [], {}, { id: 'sjunk000000001' }, { id: 'sjunk000000001', items: 'no', background: 3 },
      { id: 'sjunk000000001', items: [null, 1, { kind: 'text' }, { id: 'ijunk000000001', kind: 'text', x: 1, y: 1, w: 1, h: 1, paragraphs: [{ runs: [{ text: 5 }, null] }, 7] },
        { id: 'ijunk000000002', kind: 'image', x: 0, y: 0, w: 9, h: 9, asset: 'ajunk000000001', crop: { x: 0.9, y: 0.9, w: 0.5, h: 0.5 } },
        { id: 'ijunk000000003', kind: 'video', x: 0, y: 0, w: 9, h: 9, youtube: 'dQw4w9WgXcQ' },
        { id: 'ijunk000000004', kind: 'scripture', x: 0, y: 0, w: 4, h: 4, ref: 'x', pages: ['no numbers at all'] },
        { id: 'ijunk000000005', kind: 'countdown', x: 0, y: 0, w: 4, h: 4, seconds: 1e9 },
        { id: 'ijunk000000006', kind: 'shape', shape: 'arrow', x: 0, y: 0, w: 4, h: 4, strokeWidth: 80 }] }];
    const opts = [{}, null, { mode: 'tv', media: { mount() { throw new Error('player'); } }, assetUrl() { throw new Error('no'); } },
      { mode: 'edit', assetUrl: () => Promise.reject(new Error('gone')), now: () => NaN, skew: 'x', scripturePage: -4 }];
    const out = [];
    for (const s of junk) for (const o of opts) {
      try {
        const stage = R.renderSlide(s, o);
        R.updateLive(stage, s, o || undefined);
        out.push(stage.className);
      } catch (e) { out.push(`threw: ${e.message}`); }
    }
    await new Promise((res) => setTimeout(res, 30));
    return out;
  });
  assert.ok(r.every((c) => c === 'cs-stage'), r.find((c) => c !== 'cs-stage'));
});

test('fitStage keeps 16:9 inside any box, centred', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const page = await open(t, '?only=big');
  const r = await page.evaluate(async () => {
    const R = await import('/slides/render.js');
    const stage = R.renderSlide({ id: 'sfit0000000001', items: [] });
    const tall = R.fitStage(stage, { width: 400, height: 900 });
    const tallPos = [stage.style.left, stage.style.top];
    const wide = R.fitStage(stage, { width: 3840, height: 1000 });
    return { tall, tallPos, wide, left: stage.style.left, zero: R.fitStage(stage, { width: 0, height: 0 }) };
  });
  assert.equal(r.tall, 400 / 1920);
  assert.deepEqual(r.tallPos, ['0px', '337.5px']); // (900 - 1080 x 400/1920) / 2
  assert.equal(r.wide, 1000 / 1080);
  assert.equal(r.left, `${Math.round(((3840 - 1920 * (1000 / 1080)) / 2) * 100) / 100}px`);
  assert.equal(r.zero, 0);
});
