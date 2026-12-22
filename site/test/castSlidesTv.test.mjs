// Cast slides on the TV (KVBC Awana 12; docs/CAST-SLIDES-FORMAT.md section 5): the real TV
// page (site/cast/screen/) drawing a stage item `slide` with the ONE renderer, against a
// stand-in Worker, in Playwright's Chromium (the lobby computer's engine). Skipped where
// Playwright or its browser is missing.
//
// The page is served as https://cast.test (every request answered here), so it is the TV
// as it runs: its own /api, its live channel (a stand-in WebSocket the test rings through),
// and YouTube's player a stand-in too (nothing reaches the network, no sound).
//
// CAST_TV_SHOTS=<dir> saves the review screenshots (each sample slide at 1920 x 1080 and
// 1280 x 720, and the redraw before and after).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from './browser.mjs';
import { crc32, deflateSync } from 'node:zlib';
import { sanitizeDeck } from '../../shared/castSlides.js';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(SITE, '..');
const CAST = path.join(SITE, 'cast');
const SAMPLE = sanitizeDeck(JSON.parse(readFileSync(path.join(CAST, 'slides', 'sample-deck.json'), 'utf8')));
const ORIGIN = 'https://cast.test';
const SESSION = 'v1.1.1.abcdefghijklmnopqrstuvwxyz012345';
const TOKEN = 'tabcdefghijklmnopqrstuvwxyz0123';
// The Worker's clock runs an hour ahead of this computer's in these tests: what the TV
// counts must come from the Worker's clock (its offset), never its own.
const SKEW_MS = 60 * 60 * 1000;


const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf' };

/** A real PNG of one colour (the store table's stand-in): 160 x 90, the church's green. */
function storeTablePng(w = 160, h = 90, rgb = [0x34, 0x4f, 0x3d]) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => rgb).flat())]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
/** A quiet WAV tone of `seconds` (8 kHz, 8-bit mono, a very soft square wave): the slides' sound. */
function toneWav(seconds = 6) {
  const rate = 8000;
  const n = rate * seconds;
  const b = Buffer.alloc(44 + n);
  b.write('RIFF', 0, 'ascii'); b.writeUInt32LE(36 + n, 4); b.write('WAVE', 8, 'ascii');
  b.write('fmt ', 12, 'ascii'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34);
  b.write('data', 36, 'ascii'); b.writeUInt32LE(n, 40);
  for (let i = 0; i < n; i += 1) b[44 + i] = 128 + ((i >> 4) & 1 ? 2 : -2);
  return b;
}
const ASSETS = {
  alogowhite0001: readFileSync(path.join(CAST, 'church', 'kvbc-logo-white.png')),
  alogoink000001: readFileSync(path.join(CAST, 'church', 'kvbc-logo.png')),
  astoretable001: storeTablePng(),
  amusic00000001: toneWav(),
  aother00000001: toneWav(),
};
const ASSET_TYPES = { amusic00000001: 'audio/wav', aother00000001: 'audio/wav' };

/** The stand-in Worker: one room, its stage, the decks, and every request counted. */
function world() {
  const w = {
    deck: structuredClone(SAMPLE),
    stage: { rev: 1 },
    reports: [],
    reads: { screen: 0, deck: 0, assets: {} },
    deckGone: false,
  };
  w.put = (slideId, over = {}) => {
    const extra = { ...(over.builds ? { builds: over.builds } : {}), ...(over.build ? { build: over.build } : {}), ...(over.section ? { section: over.section } : {}) };
    w.stage = { rev: w.stage.rev + 1, show: { at: Date.now() + SKEW_MS, page: 1, ...extra, button: { id: `bslide${String(w.stage.rev).padStart(4, '0')}`, kind: 'slide', deck: w.deck.id, slide: slideId, title: over.title || 'A slide' } } };
    return w.stage.show.button;
  };
  /** A press that moves only the build state of the slide up (12.1). */
  w.build = (n) => { w.stage = { ...w.stage, rev: w.stage.rev + 1, show: { ...w.stage.show, build: n } }; };
  return w;
}

/** Answer every request of the page from site/cast (and /shared from the repo) or the stand-in Worker. */
async function route(page, w) {
  await page.route('https://i.ytimg.com/**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.route(`${ORIGIN}/**`, async (r) => {
    const req = r.request();
    const url = new URL(req.url());
    const p = decodeURIComponent(url.pathname);
    const json = (o, status = 200) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(o) });
    if (p.startsWith('/api/')) {
      const api = p.slice(4);
      // The presenter's page (the phone): its token, read-only slide routes, and the state it polls.
      if (req.headers()['x-cast-token'] === TOKEN) {
        if (api === '/v1/cast/state') return json({ ok: true, serverNow: Date.now() + SKEW_MS, screenOnline: true, stage: w.stage, now: w.now || null, plan: { rev: 0, sections: [] }, lineup: { rev: 0, entries: [] } });
        const pa = api.match(/^\/v1\/cast\/slides\/assets\/([a-z0-9]+)$/);
        if (pa) return ASSETS[pa[1]] ? r.fulfill({ status: 200, contentType: 'image/png', body: ASSETS[pa[1]] }) : json({ ok: false }, 404);
        const pd = api.match(/^\/v1\/cast\/slides\/([a-z0-9]+)$/);
        if (pd) { w.reads.phoneDeck = (w.reads.phoneDeck || 0) + 1; return pd[1] === w.deck.id && !w.deckGone ? json({ ok: true, deck: w.deck }) : json({ ok: false, reason: 'no-deck' }, 404); }
        return json({ ok: true });
      }
      if (req.headers().authorization !== `Bearer ${SESSION}`) return json({ ok: false }, 401);
      if (api === '/v1/cast/open') return json({ ok: true, code: '482913' });
      if (api === '/v1/cast/close') return json({ ok: true });
      if (api === '/v1/cast/screen') {
        w.reads.screen += 1;
        return json({ ok: true, code: '482913', watch: true, presenter: true, serverNow: Date.now() + SKEW_MS, stage: w.stage, house: { line: '' } });
      }
      if (api === '/v1/cast/screen/now') { w.reports.push(JSON.parse(req.postData() || '{}').now); return json({ ok: true, watch: true }); }
      const asset = api.match(/^\/v1\/cast\/screen\/slides\/assets\/([a-z0-9]+)$/);
      if (asset) {
        w.reads.assets[asset[1]] = (w.reads.assets[asset[1]] || 0) + 1;
        const body = ASSETS[asset[1]];
        return body ? r.fulfill({ status: 200, contentType: ASSET_TYPES[asset[1]] || 'image/png', body }) : json({ ok: false, reason: 'no-asset' }, 404);
      }
      const deck = api.match(/^\/v1\/cast\/screen\/slides\/([a-z0-9]+)$/);
      if (deck) {
        w.reads.deck += 1;
        if (w.deckGone || deck[1] !== w.deck.id) return json({ ok: false, reason: 'no-deck' }, 404);
        return json({ ok: true, deck: w.deck });
      }
      return json({ ok: false }, 404);
    }
    const file = p.startsWith('/shared/') ? path.join(ROOT, p) : path.join(CAST, p.endsWith('/') ? `${p}index.html` : p);
    if (p.includes('..')) return r.fulfill({ status: 403, body: '' });
    try {
      return r.fulfill({ status: 200, contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: readFileSync(file) });
    } catch { return r.fulfill({ status: 404, body: '' }); }
  });
}

/** Before the page: the session, a stand-in live channel, and a stand-in YouTube player. */
function standIns(session) {
  localStorage.setItem('awanaSyncSession.v1', session);
  window.castScreenTuning = { fadeMs: 60 };
  window.__rings = [];
  class FakeSocket {
    constructor() { window.__ws = this; setTimeout(() => this.onopen && this.onopen(), 0); }
    send() {}
    close() {}
  }
  window.WebSocket = FakeSocket;
  window.__ring = (d) => window.__ws && window.__ws.onmessage && window.__ws.onmessage({ data: JSON.stringify({ e: 'changed', d }) });
  window.__yt = { made: 0, calls: [] };
  window.castYouTube = {
    Player: class {
      constructor(host, o) {
        window.__yt.made += 1;
        const f = document.createElement('iframe');
        f.className = 'fake-yt';
        f.dataset.video = o.videoId;
        f.dataset.vars = JSON.stringify(o.playerVars);
        host.replaceWith(f);
        this.f = f;
        this.state = -1;
        const target = this;
        for (const m of ['mute', 'unMute', 'setVolume', 'playVideo', 'pauseVideo', 'seekTo']) {
          this[m] = (...a) => { window.__yt.calls.push([m, ...a]); if (m === 'playVideo') this.state = 1; if (m === 'pauseVideo') this.state = 2; };
        }
        setTimeout(() => o.events.onReady({ target }), 10);
      }
      getPlayerState() { return this.state; }
      getIframe() { return this.f; }
      destroy() { window.__yt.calls.push(['destroy']); this.f.remove(); }
    },
  };
}

let browser = null;
let why = '';
before(async () => {
  if (!chromium) { why = 'Playwright is not installed'; return; }
  try {
    browser = await chromium.launch({ args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'] });
  } catch (e) { why = `no Chromium for Playwright (${String(e.message).split('\n')[0]})`; }
});
after(async () => { await browser?.close(); });

/** The TV page up with the stand-ins, failing the test on any error the page logs or throws. */
async function tv(t, w, viewport = { width: 1920, height: 1080 }, { reducedMotion = 'no-preference' } = {}) {
  const page = await browser.newPage({ viewport, reducedMotion });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/i\.ytimg\.com|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await route(page, w);
  await page.addInitScript(standIns, SESSION);
  await page.goto(`${ORIGIN}/screen/`);
  await page.waitForFunction(() => window.__ws && document.querySelector('#code-a').textContent === '482',);
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, [], 'the page logged no errors');
  });
  return page;
}

/** Put a slide up (as a press would) and ring: the TV reads the stage and draws it. */
async function putUp(page, w, slideId, over) {
  const b = w.put(slideId, over);
  await page.evaluate(() => window.__ring({ what: 'cast', rev: 1 }));
  await page.waitForFunction((id) => {
    const show = document.getElementById('show');
    const stage = show.querySelector('.slide-host .cs-stage');
    return !show.hidden && show.classList.contains('is-in') && stage && stage.dataset.slide === id && getComputedStyle(show).opacity === '1';
  }, slideId);
  await page.evaluate(() => document.fonts.ready);
  // The settle-in (church.css cast-settle: a whisper larger, easing to size) finished.
  await page.evaluate(() => Promise.all(document.getAnimations().filter((x) => x.effect?.getTiming().iterations !== Infinity).map((x) => x.finished.catch(() => {}))));
  return b;
}

/** Wait (in node) until `cond()` holds, at most `ms`. */
async function until(cond, ms = 3000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 25));
  }
}

const shotsDir = process.env.CAST_TV_SHOTS;
async function shot(page, name) {
  if (!shotsDir) return;
  mkdirSync(shotsDir, { recursive: true });
  await page.evaluate(() => document.getAnimations().forEach((a) => { try { a.finish(); } catch { /* fine */ } }));
  await page.screenshot({ path: path.join(shotsDir, name) });
}

for (const vp of [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }]) {
  test(`the TV draws every sample slide natively, fitted to ${vp.width} x ${vp.height}; the deck and each picture read once`, async (t) => {
    if (!browser) { t.skip(why || 'no browser'); return; }
    const w = world();
    const page = await tv(t, w, vp);
    for (const [i, slide] of SAMPLE.slides.entries()) {
      await putUp(page, w, slide.id, { title: `Slide ${i + 1}` });
      const info = await page.evaluate(() => {
        const stage = document.querySelector('#show .slide-host .cs-stage');
        const r = stage.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, mode: stage.dataset.mode, items: stage.querySelectorAll(':scope > .cs-item').length, text: stage.textContent, onTop: document.getElementById('show').contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2)) };
      });
      assert.equal(info.mode, 'tv');
      assert.ok(Math.abs(info.w - vp.width) < 1.5 && Math.abs(info.h - vp.height) < 1.5, `stage fills the screen (${info.w} x ${info.h})`);
      assert.ok(Math.abs(info.x) < 1 && Math.abs(info.y) < 1);
      assert.equal(info.items, slide.items.length, 'every item drawn');
      assert.equal(info.onTop, true, 'the slide is what the screen shows');
      // Real words, not a picture of them.
      for (const it of slide.items.filter((x) => x.kind === 'text')) {
        const words = it.paragraphs.flatMap((p) => p.runs.map((r) => r.text)).join('').replace(/\s+/g, ' ').trim().slice(0, 12);
        assert.ok(info.text.replace(/\s+/g, ' ').includes(words), `"${words}" on the TV`);
      }
      await shot(page, `tv-${vp.width}x${vp.height}-${i + 1}.png`);
    }
    // One deck read for six slides (kept by id + rev), each picture once (kept by id).
    assert.equal(w.reads.deck, 1);
    for (const [id, n] of Object.entries(w.reads.assets)) assert.equal(n, 1, id);
    assert.deepEqual(Object.keys(w.reads.assets).sort(), ['alogoink000001', 'alogowhite0001', 'astoretable001']);
  });
}

test('the code on the TV: every number is clear of the QR code beside it, at any screen size', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const page = await tv(t, world());
  await page.evaluate(() => {
    document.getElementById('card').classList.remove('code-hidden');
    document.getElementById('house').hidden = true;
    document.getElementById('qr').hidden = false;
    document.getElementById('code-a').textContent = '888';
    document.getElementById('code-b').textContent = '888';
  });
  for (const [width, height] of [[1920, 1080], [1280, 720], [3840, 2160], [1024, 768]]) {
    await page.setViewportSize({ width, height });
    const [end, qr] = await page.evaluate(() => {
      const r = document.createRange();
      r.selectNodeContents(document.getElementById('code-b'));
      return [r.getBoundingClientRect().right, document.getElementById('qr').getBoundingClientRect().left];
    });
    assert.ok(end + 8 < qr, `${width} x ${height}: the last number ends at ${end}, the QR starts at ${qr}`);
  }
});

test('the countdown counts from when the slide went up, on the Worker\'s clock; the clock ticks', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const w = world();
  const page = await tv(t, w);
  const game = SAMPLE.slides.find((s) => s.items.some((i) => i.kind === 'countdown'));
  const count = game.items.find((i) => i.kind === 'countdown');
  await putUp(page, w, game.id);
  const first = await page.evaluate(() => document.querySelector('.cs-figures[data-live="countdown"]').dataset.text);
  // Up a moment ago by the Worker's clock (an hour ahead of this computer's): the full length or a second under it.
  const [m, s] = first.split(':').map(Number);
  assert.ok(count.seconds - (m * 60 + s) <= 2 && count.seconds - (m * 60 + s) >= 0, `counting from the start: ${first}`);
  await page.waitForFunction((t0) => document.querySelector('.cs-figures[data-live="countdown"]').dataset.text !== t0, first, { timeout: 3000 });
  // The clock reads the Worker's time (this test's Worker is an hour ahead).
  const clock = await page.evaluate((skew) => {
    const d = new Date(Date.now() + skew);
    const want = `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`;
    return { want, got: document.querySelector('.cs-figures[data-live="clock"]').dataset.text };
  }, SKEW_MS);
  assert.ok(clock.got.startsWith(clock.want), `${clock.got} vs ${clock.want}`);
});

test('a save rings: the slide is redrawn in place, never blank, the same stage on the screen', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const w = world();
  const page = await tv(t, w);
  const welcome = SAMPLE.slides[0];
  await putUp(page, w, welcome.id);
  await shot(page, 'tv-redraw-before.png');
  const reads = { ...w.reads };
  // Watch every frame from here: the stage must stay up, at full opacity, with words on it.
  await page.evaluate(() => {
    const stage = document.querySelector('#show .slide-host .cs-stage');
    stage.__mark = 'first';
    window.__blank = 0;
    window.__frames = 0;
    const look = () => {
      const show = document.getElementById('show');
      const s = show.querySelector('.slide-host .cs-stage');
      window.__frames += 1;
      if (show.hidden || getComputedStyle(show).opacity !== '1' || !s || !s.textContent.trim() || s.getBoundingClientRect().width < 100) window.__blank += 1;
      if (!window.__stopLook) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  w.deck = { ...structuredClone(SAMPLE), rev: SAMPLE.rev + 1 };
  w.deck.slides[0].items.find((i) => i.id === 'iwelcometitle1').paragraphs[0].runs[0].text = 'Welcome, everyone!';
  await page.evaluate((rev) => window.__ring({ what: 'cast', deck: 'dstorenight2026', rev }), w.deck.rev);
  await page.waitForFunction(() => document.querySelector('#show .slide-host .cs-stage').textContent.includes('Welcome, everyone!'));
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => {
    window.__stopLook = true;
    const stages = document.querySelectorAll('#show .cs-stage');
    return { blank: window.__blank, frames: window.__frames, same: stages[0].__mark === 'first', stages: stages.length, holder: document.querySelectorAll('.slide-holder').length, text: stages[0].textContent };
  });
  assert.equal(after.blank, 0, `never blank (${after.frames} frames watched)`);
  assert.ok(after.frames > 5);
  assert.equal(after.same, true, 'the same stage element: swapped in place, not faded');
  assert.equal(after.stages, 1);
  assert.equal(after.holder, 0, 'the out-of-sight build is gone');
  assert.ok(!after.text.includes('Welcome, families!'));
  // The ring read the deck once, and never the stage (a save is about the deck only).
  assert.equal(w.reads.deck, reads.deck + 1);
  assert.equal(w.reads.screen, reads.screen);
  // The report names the deck's new rev (a preview reads it again).
  await until(() => w.reports.some((r) => r && r.rev === w.deck.rev));
  const last = w.reports.filter((r) => r && r.view === 'slide').at(-1);
  assert.deepEqual({ deck: last.deck, slide: last.slide, rev: last.rev }, { deck: 'dstorenight2026', slide: welcome.id, rev: w.deck.rev });
  await shot(page, 'tv-redraw-after.png');
  // A ring with the rev already drawn, or for a deck not up, reads nothing.
  await page.evaluate((rev) => window.__ring({ what: 'cast', deck: 'dstorenight2026', rev }), w.deck.rev);
  await page.evaluate(() => window.__ring({ what: 'cast', deck: 'dotherdeck00001', rev: 9 }));
  await page.waitForTimeout(200);
  assert.equal(w.reads.deck, reads.deck + 1);
});

test('a video in a slide plays per its settings and plays on through a redraw of the words around it', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const w = world();
  const page = await tv(t, w);
  const vs = SAMPLE.slides.find((s) => s.items.some((i) => i.kind === 'video'));
  const video = vs.items.find((i) => i.kind === 'video');
  await putUp(page, w, vs.id);
  await page.waitForFunction(() => window.__yt.calls.some((c) => c[0] === 'playVideo'));
  const one = await page.evaluate(() => {
    const f = document.querySelector('#show .cs-video iframe.fake-yt');
    f.__mark = 'first';
    return { made: window.__yt.made, video: f.dataset.video, vars: JSON.parse(f.dataset.vars), calls: window.__yt.calls.map((c) => c[0]) };
  });
  assert.equal(one.made, 1);
  assert.equal(one.video, video.youtube);
  assert.equal(one.vars.start, Math.floor(video.start || 0));
  if (video.muted) assert.ok(one.calls.includes('mute')); else assert.ok(one.calls.includes('unMute') && one.calls.includes('setVolume'));
  // Black pauses it; Show again plays it on (a slide has no Play button).
  w.stage = { ...w.stage, rev: w.stage.rev + 1, black: true };
  await page.evaluate(() => window.__ring({ what: 'cast', rev: 2 }));
  await page.waitForFunction(() => !document.getElementById('black').hidden);
  assert.equal(await page.evaluate(() => window.__yt.calls.at(-1)[0]), 'pauseVideo');
  w.stage = { ...w.stage, rev: w.stage.rev + 1 };
  delete w.stage.black;
  await page.evaluate(() => window.__ring({ what: 'cast', rev: 3 }));
  await page.waitForFunction(() => document.getElementById('black').hidden);
  assert.equal(await page.evaluate(() => window.__yt.calls.at(-1)[0]), 'playVideo');
  // The kicker's words change; the video does not.
  w.deck = { ...structuredClone(SAMPLE), rev: SAMPLE.rev + 1 };
  w.deck.slides.find((s) => s.id === vs.id).items.find((i) => i.kind === 'text').paragraphs[0].runs[0].text = 'Everybody sing';
  await page.evaluate((rev) => window.__ring({ what: 'cast', deck: 'dstorenight2026', rev }), w.deck.rev);
  await page.waitForFunction(() => document.querySelector('#show .cs-stage').textContent.includes('Everybody sing'));
  const two = await page.evaluate(() => ({ made: window.__yt.made, same: document.querySelector('#show .cs-video iframe.fake-yt')?.__mark === 'first', destroyed: window.__yt.calls.some((c) => c[0] === 'destroy') }));
  assert.deepEqual(two, { made: 1, same: true, destroyed: false });
  // Its start time changes: a new player, the old one stopped.
  w.deck = { ...structuredClone(w.deck), rev: w.deck.rev + 1 };
  w.deck.slides.find((s) => s.id === vs.id).items.find((i) => i.kind === 'video').start = 42;
  await page.evaluate((rev) => window.__ring({ what: 'cast', deck: 'dstorenight2026', rev }), w.deck.rev);
  await page.waitForFunction(() => window.__yt.made === 2);
  const three = await page.evaluate(() => ({ frames: document.querySelectorAll('#show iframe.fake-yt').length, start: JSON.parse(document.querySelector('#show iframe.fake-yt').dataset.vars).start, destroyed: window.__yt.calls.some((c) => c[0] === 'destroy') }));
  assert.deepEqual(three, { frames: 1, start: 42, destroyed: true });
});

test('from one slide to the next the TV cross-fades (12.1: never through black, never through the church logo)', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const w = world();
  const page = await tv(t, w);
  await putUp(page, w, SAMPLE.slides[0].id);
  // Every frame of the change: while the slide layer is not fully in, the house slide (the
  // logo) must not show through (the e2e click-through saw the logo between every two slides).
  await page.evaluate(() => {
    window.__seen = { house: 0, frames: 0, dark: 0, both: 0, stop: false };
    (function f() {
      const s = window.__seen;
      if (s.stop) return;
      s.frames += 1;
      const house = document.getElementById('house');
      if (!house.classList.contains('is-away') || Number(getComputedStyle(house).opacity) > 0.01) s.house += 1;
      const show = document.getElementById('show');
      if (show.hidden || Number(getComputedStyle(show).opacity) < 0.999) s.dark += 1;
      if (show.querySelectorAll('.slide-host').length === 2) s.both += 1;
      requestAnimationFrame(f);
    })();
  });
  await putUp(page, w, SAMPLE.slides[1].id);
  await page.waitForFunction(() => document.querySelectorAll('#show .slide-host').length === 1);
  const seen = await page.evaluate(() => { window.__seen.stop = true; return window.__seen; });
  assert.ok(seen.frames > 3, 'frames were sampled');
  assert.equal(seen.house, 0, 'the logo stayed away the whole change');
  assert.equal(seen.dark, 0, 'the screen never dipped to black');
  assert.ok(seen.both > 0, 'the next slide came in over the one up (both drawn at once)');
  // Taken down: nothing up, the house slide comes back.
  w.stage = { rev: w.stage.rev + 1 };
  await page.evaluate(() => window.__ring({ what: 'cast', rev: 3 }));
  await page.waitForFunction(() => document.getElementById('show').hidden && !document.getElementById('house').classList.contains('is-away'));
});

test('a deleted deck, or a slide no longer in its deck, gives way to the house slide', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const w = world();
  const page = await tv(t, w);
  await putUp(page, w, SAMPLE.slides[1].id);
  w.deckGone = true;
  const reads = w.reads.deck;
  await page.evaluate(() => window.__ring({ what: 'cast', deck: 'dstorenight2026', rev: 0, deleted: true }));
  await page.waitForFunction(() => document.getElementById('show').hidden && !document.getElementById('house').classList.contains('is-away'));
  assert.equal(w.reads.deck, reads, 'a delete reads nothing');
  await until(() => w.reports.filter((r) => r && r.view === 'slide').at(-1)?.gone === true);
  await shot(page, 'tv-deleted-house.png');
  // A slide id the deck does not have: the house slide straight away.
  w.deckGone = false;
  w.put('snotinthedeck01');
  await page.evaluate(() => window.__ring({ what: 'cast', rev: 9 }));
  await page.waitForFunction(() => document.getElementById('show').hidden && !document.getElementById('house').classList.contains('is-away'));
  // Put back (an undo at the desk): the next save draws it.
  w.deck = { ...structuredClone(SAMPLE), rev: SAMPLE.rev + 1 };
  w.deck.slides[0] = { ...w.deck.slides[0], id: 'snotinthedeck01' };
  await page.evaluate((rev) => window.__ring({ what: 'cast', deck: 'dstorenight2026', rev }), w.deck.rev);
  await page.waitForFunction(() => {
    const show = document.getElementById('show');
    return !show.hidden && show.querySelector('.cs-stage')?.dataset.slide === 'snotinthedeck01' && getComputedStyle(show).opacity === '1';
  });
  assert.equal(await page.evaluate(() => document.getElementById('card').classList.contains('is-away')), true);
});

test('the pointer moves over the slide\'s own box', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const w = world();
  const page = await tv(t, w, { width: 1280, height: 900 }); // letterboxed: the slide is not the whole window
  const b = await putUp(page, w, SAMPLE.slides[0].id);
  await page.evaluate((id) => window.__ring({ what: 'cast', pointer: { x: 0.75, y: 0.5, on: true, button: id } }), b.id);
  await page.waitForFunction(() => document.getElementById('pointer').classList.contains('is-on'));
  const at = await page.evaluate(() => {
    const r = document.querySelector('#show .cs-stage').getBoundingClientRect();
    const d = document.getElementById('pointer').getBoundingClientRect();
    return { cx: d.x + d.width / 2, cy: d.y + d.height / 2, want: { x: r.x + 0.75 * r.width, y: r.y + 0.5 * r.height }, top: r.y };
  });
  assert.ok(at.top > 50, 'letterboxed');
  assert.ok(Math.abs(at.cx - at.want.x) < 3 && Math.abs(at.cy - at.want.y) < 3, JSON.stringify(at));
  // Another button's pointer, or Black: no dot.
  await page.evaluate(() => window.__ring({ what: 'cast', pointer: { x: 0.5, y: 0.5, on: true, button: 'bsomethingelse' } }));
  await page.waitForFunction(() => !document.getElementById('pointer').classList.contains('is-on'));
});

test('the phone shows the slide on the TV drawn by the renderer, one slide (no Back / Next), read again on a newer rev', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const w = world();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  t.after(async () => { await page.close(); assert.deepEqual(errors, [], 'the page logged no errors'); });
  await route(page, w);
  await page.addInitScript((token) => { localStorage.setItem('awanaCastToken.v1', JSON.stringify({ token: token, until: Date.now() + 3600000 })); }, TOKEN);
  const tonight = SAMPLE.slides[1];
  const b = w.put(tonight.id, { title: 'Store opens at 7:15' });
  w.now = { view: 'slide', button: b.id, title: b.title, deck: w.deck.id, slide: tonight.id, rev: w.deck.rev };
  await page.goto(`${ORIGIN}/`);
  await page.waitForFunction((id) => document.querySelector('#ctl-pdf .slide-native .cs-stage')?.dataset.slide === id, tonight.id);
  await page.evaluate(() => document.fonts.ready);
  const view = await page.evaluate(() => {
    const root = document.getElementById('ctl-pdf');
    const stage = root.querySelector('.slide-native .cs-stage');
    const box = root.querySelector('.slide-now').getBoundingClientRect();
    const r = stage.getBoundingClientRect();
    const shown = (sel) => { const el = root.querySelector(sel); return Boolean(el && el.offsetParent); };
    return {
      mode: stage.dataset.mode, main: document.getElementById('tv-main').textContent,
      fits: Math.abs(r.width - box.width) < 1.5 && Math.abs(r.height - box.height) < 1.5,
      row: shown('.slide-row'), strip: shown('[data-slide-strip]'), canvas: shown('[data-slide="now"]'), text: stage.textContent,
    };
  });
  assert.equal(view.mode, 'thumb');
  assert.equal(view.main, 'On the TV now: a slide, Store opens at 7:15');
  assert.ok(view.fits, 'the slide fills the preview box');
  assert.deepEqual([view.row, view.strip, view.canvas], [false, false, false], 'one slide: no Back / Next, no strip');
  assert.match(view.text, /Opening · Handbook · Store/);
  if (shotsDir) { mkdirSync(shotsDir, { recursive: true }); await page.screenshot({ path: path.join(shotsDir, 'phone-slide.png'), fullPage: false }); }
  // Polls with the same rev read nothing more; the TV reporting a newer rev reads the deck again.
  await page.waitForTimeout(2500);
  assert.equal(w.reads.phoneDeck, 1);
  w.deck = { ...structuredClone(SAMPLE), rev: SAMPLE.rev + 1 };
  w.deck.slides[1].items.find((i) => i.id === 'itonighttitle1').paragraphs[0].runs[0].text = 'Opening · Store';
  w.now = { ...w.now, rev: w.deck.rev };
  await page.waitForFunction(() => document.querySelector('#ctl-pdf .slide-native .cs-stage').textContent.includes('Opening · Store'), null, { timeout: 6000 });
  assert.equal(w.reads.phoneDeck, 2);
});

/* ── Motion and sound (KVBC Awana 12.1) ── */

/** A deck for motion: three slides of one section, a fourth of another (the world's deck replaced). */
function motionDeck() {
  const deck = structuredClone(SAMPLE);
  const rect = (id, x, extra = {}) => ({ id, kind: 'shape', shape: 'rect', x, y: 400, w: 300, h: 300, fill: '#344f3d', ...extra });
  const sound = (id, asset, extra = {}) => ({ id, kind: 'audio', asset, x: 1740, y: 60, w: 120, h: 120, ...extra });
  deck.slides = [
    { id: 'smotion000001', background: { color: '#f6f2ea' }, items: [rect('ifirst00000001', 100), sound('isong000000001', 'amusic00000001', { keep: true, loop: true, volume: 30 })] },
    {
      id: 'smotion000002', background: { color: '#344f3d' }, transition: { kind: 'push', ms: 600 },
      items: [
        rect('ialways0000001', 100),
        rect('ibuildone00001', 500, { build: { order: 1, effect: 'fade' } }),
        rect('ibuildone00002', 900, { build: { order: 1, effect: 'rise' } }),
        rect('ibuildtwo00001', 1300, { build: { order: 2, effect: 'appear' } }),
      ],
    },
    { id: 'smotion000003', background: { color: '#b9a48e' }, transition: { kind: 'wipe', ms: 500 }, items: [rect('ithird00000001', 100)] },
    { id: 'smotion000004', background: { color: '#3a332a' }, transition: { kind: 'none', ms: 400 }, items: [rect('ifourth0000001', 100), sound('iother00000001', 'aother00000001')] },
  ];
  return deck;
}

/** The transition the last slide up played: its new host's animations (keyframe properties) as it came in. */
async function watchTurn(page) {
  await page.evaluate(() => {
    window.__turn = null;
    const show = document.getElementById('show');
    const mo = new MutationObserver(() => {
      const hosts = show.querySelectorAll('.slide-host');
      if (hosts.length < 2 || window.__turn) return;
      const next = hosts[hosts.length - 1];
      const look = () => {
        if (next.style.visibility === 'hidden') { requestAnimationFrame(look); return; }
        window.__turn = next.getAnimations().map((a) => Object.keys(a.effect.getKeyframes()[0]).filter((k) => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)).join());
      };
      look();
    });
    mo.observe(show, { childList: true });
  });
}

test('12.1: each slide comes up with its own transition (push, wipe, none) and the old drawing goes', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const w = world();
  w.deck = motionDeck();
  const page = await tv(t, w);
  await putUp(page, w, 'smotion000001');
  const turns = {};
  for (const [id, kind] of [['smotion000002', 'push'], ['smotion000003', 'wipe'], ['smotion000004', 'none']]) {
    await watchTurn(page);
    w.put(id, { builds: id === 'smotion000002' ? 2 : 0, build: id === 'smotion000002' ? 2 : 0 });
    await page.evaluate(() => window.__ring({ what: 'cast', rev: 1 }));
    await page.waitForFunction((sid) => {
      const hosts = document.querySelectorAll('#show .slide-host');
      return hosts.length === 1 && hosts[0].querySelector('.cs-stage').dataset.slide === sid;
    }, id);
    turns[kind] = await page.evaluate(() => window.__turn);
    await shot(page, `tv-motion-${kind}.png`);
  }
  assert.deepEqual(turns.push, ['transform'], 'push: the next slide slides in');
  assert.deepEqual(turns.wipe, ['clipPath'], 'wipe: the next slide is uncovered');
  assert.deepEqual(turns.none, [], 'none: a cut');
});

test('12.1: with reduce motion on, a slide turns at once (no transition, no build effect)', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const w = world();
  w.deck = motionDeck();
  const page = await tv(t, w, undefined, { reducedMotion: 'reduce' });
  await putUp(page, w, 'smotion000001');
  await watchTurn(page);
  w.put('smotion000002', { builds: 2 });
  await page.evaluate(() => window.__ring({ what: 'cast', rev: 1 }));
  await page.waitForFunction(() => document.querySelectorAll('#show .slide-host').length === 1 && document.querySelector('#show .cs-stage').dataset.slide === 'smotion000002');
  assert.deepEqual(await page.evaluate(() => window.__turn), []);
  w.build(1);
  await page.evaluate(() => window.__ring({ what: 'cast', rev: 2 }));
  await page.waitForFunction(() => document.querySelector('[data-build="1"]').style.visibility === '');
  assert.equal(await page.evaluate(() => document.getAnimations().filter((a) => a.effect?.target?.dataset?.build).length), 0);
});

test('12.1: builds: hidden as the slide comes up, revealed a step at a time with their effects, hidden again on Back', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const w = world();
  w.deck = motionDeck();
  const page = await tv(t, w);
  await putUp(page, w, 'smotion000002', { builds: 2 });
  const vis = () => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#show .cs-stage > .cs-item[data-build]')].map((b) => [`${b.dataset.build}:${b.dataset.effect}`, getComputedStyle(b).visibility])));
  assert.deepEqual(await vis(), { '1:fade': 'hidden', '1:rise': 'hidden', '2:appear': 'hidden' });
  await shot(page, 'tv-build-0.png');
  // Step 1: both of its items come in together, each with its own effect.
  w.build(1);
  await page.evaluate(() => window.__ring({ what: 'cast', rev: 2 }));
  await page.waitForFunction(() => document.querySelector('[data-build="1"]').style.visibility === '');
  const effects = await page.evaluate(() => [...document.querySelectorAll('#show .cs-stage > .cs-item[data-build="1"]')].map((b) => b.getAnimations().map((a) => Object.keys(a.effect.getKeyframes()[0]).filter((k) => ['opacity', 'translate'].includes(k)).sort().join()).join()));
  assert.deepEqual(effects, ['opacity', 'opacity,translate']);
  assert.deepEqual(await vis(), { '1:fade': 'visible', '1:rise': 'visible', '2:appear': 'hidden' });
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))));
  await shot(page, 'tv-build-1.png');
  w.build(2);
  await page.evaluate(() => window.__ring({ what: 'cast', rev: 3 }));
  await page.waitForFunction(() => document.querySelector('[data-build="2"]').style.visibility === '');
  assert.deepEqual(await vis(), { '1:fade': 'visible', '1:rise': 'visible', '2:appear': 'visible' });
  await shot(page, 'tv-build-2.png');
  // Back: the last step hides at once; the slide itself never redraws.
  await page.evaluate(() => { document.querySelector('#show .cs-stage').__mark = 'same'; });
  w.build(1);
  await page.evaluate(() => window.__ring({ what: 'cast', rev: 4 }));
  await page.waitForFunction(() => document.querySelector('[data-build="2"]').style.visibility === 'hidden');
  assert.equal(await page.evaluate(() => document.querySelector('#show .cs-stage').__mark), 'same');
  // A save of the deck keeps the build state the TV shows.
  w.deck = { ...structuredClone(w.deck), rev: w.deck.rev + 1 };
  w.deck.slides[1].background.color = '#3a332a';
  await page.evaluate((rev) => window.__ring({ what: 'cast', deck: 'dstorenight2026', rev }), w.deck.rev);
  await page.waitForFunction(() => document.querySelector('#show .cs-stage').style.backgroundColor === 'rgb(58, 51, 42)');
  assert.deepEqual(await vis(), { '1:fade': 'visible', '1:rise': 'visible', '2:appear': 'hidden' });
});

test('12.1: a slide\'s sound plays (never drawn on the TV); background music keeps playing inside its section, and stops for another section, Black and Take it down', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const w = world();
  w.deck = motionDeck();
  const page = await tv(t, w);
  const playing = () => page.evaluate(() => [...document.querySelectorAll('#sounds audio')].map((a) => ({ asset: a.dataset.asset, paused: a.paused, loop: a.loop, volume: Math.round(a.volume * 100), mark: a.__mark || '' })));
  await putUp(page, w, 'smotion000001', { section: 'bsectionmusic' });
  await page.waitForFunction(() => { const a = document.querySelector('#sounds audio'); return a && !a.paused && a.currentTime > 0.05; });
  assert.deepEqual(await playing(), [{ asset: 'amusic00000001', paused: false, loop: true, volume: 30, mark: '' }]);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#show .cs-item[data-kind="audio"]')).visibility), 'hidden', 'no speaker on the TV');
  await page.evaluate(() => { document.querySelector('#sounds audio').__mark = 'first'; });
  // The next slide of the same section, no sound of its own: the music plays on, the same player.
  w.put('smotion000002', { section: 'bsectionmusic' });
  await page.evaluate(() => window.__ring({ what: 'cast', rev: 1 }));
  await page.waitForFunction(() => document.querySelectorAll('#show .slide-host').length === 1 && document.querySelector('#show .cs-stage').dataset.slide === 'smotion000002');
  const t0 = await page.evaluate(() => document.querySelector('#sounds audio').currentTime);
  await page.waitForTimeout(300);
  assert.deepEqual(await playing(), [{ asset: 'amusic00000001', paused: false, loop: true, volume: 30, mark: 'first' }]);
  assert.ok(await page.evaluate((x) => document.querySelector('#sounds audio').currentTime > x, t0), 'still playing, not started over');
  // Black stops it; Show again starts only the slide's own sounds (this one has none).
  w.stage = { ...w.stage, rev: w.stage.rev + 1, black: true };
  await page.evaluate(() => window.__ring({ what: 'cast', rev: 2 }));
  await page.waitForFunction(() => document.querySelectorAll('#sounds audio').length === 0);
  w.stage = { ...w.stage, rev: w.stage.rev + 1 };
  delete w.stage.black;
  await page.evaluate(() => window.__ring({ what: 'cast', rev: 3 }));
  await page.waitForFunction(() => document.getElementById('black').hidden);
  assert.deepEqual(await playing(), []);
  // Back on the first slide: its music again; then a slide of ANOTHER section with its own sound.
  w.put('smotion000001', { section: 'bsectionmusic' });
  await page.evaluate(() => window.__ring({ what: 'cast', rev: 4 }));
  await page.waitForFunction(() => { const a = document.querySelector('#sounds audio'); return a && !a.paused; });
  w.put('smotion000004', { section: 'bsectionother' });
  await page.evaluate(() => window.__ring({ what: 'cast', rev: 5 }));
  await page.waitForFunction(() => { const a = [...document.querySelectorAll('#sounds audio')]; return a.length === 1 && a[0].dataset.asset === 'aother00000001' && !a[0].paused; });
  assert.deepEqual((await playing()).map((x) => [x.asset, x.loop, x.volume]), [['aother00000001', false, 100]]);
  // Take it down: silence.
  w.stage = { rev: w.stage.rev + 1 };
  await page.evaluate(() => window.__ring({ what: 'cast', rev: 6 }));
  await page.waitForFunction(() => document.getElementById('show').hidden && document.querySelectorAll('#sounds audio').length === 0);
});

test('12.1: the phone\'s preview shows the build state the TV shows', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const w = world();
  w.deck = motionDeck();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  t.after(async () => { await page.close(); });
  await route(page, w);
  await page.addInitScript((token) => { localStorage.setItem('awanaCastToken.v1', JSON.stringify({ token: token, until: Date.now() + 3600000 })); }, TOKEN);
  w.put('smotion000002', { builds: 2, build: 1 });
  await page.goto(`${ORIGIN}/`);
  await page.waitForFunction(() => document.querySelector('#ctl-pdf .slide-native .cs-stage')?.dataset.slide === 'smotion000002');
  const hidden = () => page.evaluate(() => [...document.querySelectorAll('#ctl-pdf .slide-native .cs-item[data-build]')].map((b) => `${b.dataset.build}:${b.style.visibility || 'shown'}`));
  assert.deepEqual(await hidden(), ['1:shown', '1:shown', '2:hidden']);
  // The plan's Next says what it does now: the next part of this slide.
  assert.match(await page.evaluate(() => document.getElementById('plan-next-sub')?.textContent || ''), /^Build 2 of 2$/);
  w.build(2);
  await page.waitForFunction(() => document.querySelector('#ctl-pdf .slide-native .cs-item[data-build="2"]')?.style.visibility === '', null, { timeout: 6000 });
});
