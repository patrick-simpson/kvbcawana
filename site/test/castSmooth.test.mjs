// How things change on the TV and on the presenter's own page (2026-12-22, the design check): no
// black between photos, no blink on the presenter's slide, one letter size through a Bible
// passage, Black always fully black, and a YouTube video that will not play says so. The real
// pages over one stand-in room (castStandIn.mjs), in Playwright's Chromium; skipped without it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from './browser.mjs';
import { openDesk, openPhone, openTv, room, serveCast } from './castStandIn.mjs';
import { VIDEO_FAILED_WORDS, tvWords } from '../cast/logic.js';

let browser = null;
let site = null;
let why = '';
before(async () => {
  if (!chromium) { why = 'Playwright is not installed'; return; }
  try { browser = await chromium.launch({ args: ['--mute-audio'] }); } catch (e) { why = `no Chromium for Playwright (${String(e.message).split('\n')[0]})`; return; }
  site = await serveCast();
});
after(async () => { await browser?.close(); site?.close(); });

/** A test in the browser: skipped without one, and any error a page logs fails it. */
function shows(name, run) {
  test(name, async (t) => {
    if (!browser) { t.skip(why || 'no browser'); return; }
    const pages = [];
    const keep = async (p) => { const page = await p; pages.push(page); return page; };
    const w = room();
    try {
      await run({ w, tv: (o) => keep(openTv(browser, w, site.origin, o)), phone: (o) => keep(openPhone(browser, w, site.origin, o)), desk: (o) => keep(openDesk(browser, w, site.origin, o)) });
      for (const p of pages) assert.deepEqual(p.errors, [], 'the pages logged no errors');
    } finally { for (const p of pages) await p.close(); }
  });
}

/** A one-color picture of a shape, as a photo to choose. */
async function photo(page, w, h, color, name) {
  const b64 = await page.evaluate(([x, y, c]) => {
    const cv = document.createElement('canvas');
    cv.width = x; cv.height = y;
    const g = cv.getContext('2d');
    g.fillStyle = c; g.fillRect(0, 0, x, y);
    return cv.toDataURL('image/png').split(',')[1];
  }, [w, h, color]);
  return { name, mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}
const isIn = (page) => page.waitForFunction(() => document.querySelector('#show').classList.contains('is-in') && getComputedStyle(document.querySelector('#show')).opacity === '1');
const video = { kind: 'video', youtube: 'dQw4w9WgXcQ', title: 'Welcome song' };

/* ── A YouTube video that will not play ── */

test('the phone says a video would not play, from the TV’s report as it is', () => {
  const stage = { show: { button: { id: 'b1', kind: 'video', title: 'Welcome song' }, page: 1 } };
  const now = { view: 'video', button: 'b1', title: VIDEO_FAILED_WORDS };
  assert.deepEqual(tvWords({ stage, now, screenOnline: true }), { main: 'This video could not be played.', sub: 'Show something else, or try it again.', online: true });
  assert.match(tvWords({ stage, now: { ...now, button: 'b0' }, screenOnline: true }).main, /On the TV now: a YouTube video/, 'an earlier video’s report is not this one’s');
});

shows('a video says it is loading until it plays, then nothing is over it', async ({ w, tv }) => {
  const page = await tv();
  w.put(video);
  // Found and read in one step: the video may start, and the words go, before a second look.
  const said = await page.waitForFunction(() => document.querySelector('.status.is-cover')?.textContent);
  assert.match(await said.jsonValue(), /Loading the video…\s*Welcome song/);
  await page.waitForSelector('.status', { state: 'detached' });
  assert.equal(await page.locator('.fake-yt').count(), 1);
});

shows('an advert or a slow start is never called a failure', async ({ w, tv }) => {
  const page = await tv({ youtube: 'advert', tuning: { videoWaitMs: 500, videoCoverMs: 300 } });
  w.put(video);
  await page.waitForSelector('.fake-yt');
  await page.waitForSelector('.status', { state: 'detached' });
  await page.waitForTimeout(900);
  assert.equal(await page.locator('.status').count(), 0);
  assert.equal(await page.locator('.fake-yt').count(), 1);
});

for (const youtube of ['refuses', 'blocked', 'silent']) {
  shows(`a video that will not play (${youtube}) says so on the TV and the phone, and the next one is tried afresh`, async ({ w, tv, phone }) => {
    const page = await tv({ youtube, tuning: { videoWaitMs: 1200 } });
    const ph = await phone();
    w.put(video);
    await page.waitForFunction((words) => document.querySelector('.status')?.textContent === words, VIDEO_FAILED_WORDS);
    assert.equal(await page.locator('.fake-yt').count(), 0);
    await ph.waitForFunction((words) => document.querySelector('#tv-main').textContent === words, VIDEO_FAILED_WORDS);
    assert.equal(await ph.isVisible('#ctl-video'), false, 'nothing to pause');
    assert.equal(await ph.isVisible('#btn-else'), true);
    if (youtube === 'blocked') {
      assert.equal(await page.locator('script[src*="youtube.com"]').count(), 0, 'the dead script is put away');
      const asked = page.waitForRequest(/youtube\.com\/iframe_api/);
      w.put(video);
      await asked;
    }
  });
}

/* ── Photos ── */

shows('photos step with Back and Next, straight from one to the next on the TV', async ({ w, tv, phone }) => {
  const page = await tv();
  const ph = await phone();
  await ph.click('[aria-controls="p-pics"]');
  await ph.setInputFiles('#pic-input', [await photo(ph, 1600, 900, '#ffffff', 'wide.png'), await photo(ph, 600, 900, '#ffffff', 'tall.png'), await photo(ph, 900, 900, '#ffffff', 'square.png')]);
  await ph.waitForFunction(() => document.querySelectorAll('#thumbs .thumb').length === 3);
  await ph.click('#thumbs .thumb >> nth=0');
  await ph.waitForSelector('#ctl-pics:not([hidden])');
  await isIn(page);
  assert.equal(await ph.textContent('#pic-label'), 'Photo 1 of 3');
  assert.equal(await ph.textContent('#steer-next-words'), 'Next photo');
  assert.equal(await ph.isDisabled('#steer-back'), true, 'the first has none before it');
  // Every frame of the change: the layer stays up, and the middle is never dark (white on white).
  await page.evaluate(() => {
    /** @type {any} */ (window).__low = 1;
    const look = () => { const s = document.querySelector('#show'); /** @type {any} */ (window).__low = Math.min(/** @type {any} */ (window).__low, Number(getComputedStyle(s).opacity), s.querySelectorAll('.pic').length ? 1 : 0); requestAnimationFrame(look); };
    look();
  });
  await ph.click('#steer-next');
  await page.waitForFunction(() => { const i = document.querySelectorAll('.pic img'); return i.length === 1 && /** @type {HTMLImageElement} */ (i[0]).naturalWidth === 600; });
  assert.equal(await page.evaluate(() => /** @type {any} */ (window).__low), 1);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.pic')).backgroundColor), 'rgb(0, 0, 0)');
  // Two quick ones here show at once, and the TV ends on the last.
  await ph.click('#steer-next');
  await ph.waitForFunction(() => document.querySelector('#pic-label').textContent === 'Photo 3 of 3');
  await ph.click('#steer-back');
  await ph.click('#steer-back');
  await ph.waitForFunction(() => document.querySelector('#pic-label').textContent === 'Photo 1 of 3');
  await page.waitForFunction(() => { const i = document.querySelectorAll('.pic img'); return i.length === 1 && /** @type {HTMLImageElement} */ (i[0]).naturalWidth === 1600; });
  // A tap in the row; then the last one has no Next.
  await ph.click('#pic-row .thumb >> nth=2');
  await ph.waitForFunction(() => document.querySelector('#steer-next-words').textContent === 'The end');
  assert.equal(await ph.isDisabled('#steer-next'), true);
});

shows('a photo put up from the plan keeps the plan’s Next', async ({ w, phone }) => {
  const ph = await phone();
  await ph.click('[aria-controls="p-pics"]');
  await ph.setInputFiles('#pic-input', [await photo(ph, 90, 60, '#884422', 'a.png'), await photo(ph, 90, 60, '#224488', 'b.png')]);
  await ph.waitForFunction(() => document.querySelectorAll('#thumbs .thumb').length === 2);
  const file = await ph.getAttribute('#thumbs .thumb >> nth=0', 'data-file');
  const item = { id: 'bentry00000001', kind: 'image', file, type: 'image/png', title: 'a' };
  const b = w.put(item);
  w.plan = { rev: 2, sections: [{ id: 'bsection00001', title: 'Tonight', entries: [{ id: 'bentry00000001', item }, { id: 'bentry00000002', item: { id: 'bentry00000002', kind: 'text', text: 'Welcome', look: 'page' } }] }], on: 'bentry00000001', button: b.id };
  await ph.waitForSelector('#ctl-pics:not([hidden])');
  await ph.waitForFunction(() => /^Next: /.test(document.querySelector('#steer-next-words').textContent));
});

shows('the desk marks the photo that is really on the TV, whoever put it up', async ({ w, desk }) => {
  const d = await desk();
  await d.setInputFiles('#pic-input', [await photo(d, 90, 60, '#884422', 'a.png'), await photo(d, 90, 60, '#224488', 'b.png')]);
  await d.waitForFunction(() => document.querySelectorAll('#thumbs .thumb').length === 2);
  const tap = (i) => d.evaluate((n) => /** @type {HTMLElement} */ (document.querySelectorAll('#thumbs .thumb')[n]).click(), i);
  const marked = (want) => d.waitForFunction((x) => [...document.querySelectorAll('#thumbs .thumb')].map((t) => t.getAttribute('aria-pressed')).join() === x, want, { timeout: 8000 });
  const file = await d.getAttribute('#thumbs .thumb >> nth=0', 'data-file');
  await tap(0);
  await marked('true,false');
  await tap(1);
  await marked('false,true');
  await d.waitForTimeout(500); // the TV's own answer has come back
  // The first one again, from the plan or the presenter's phone; then slides.
  w.put({ kind: 'image', file, type: 'image/png', title: 'a' });
  await marked('true,false');
  w.put({ kind: 'pdf', file: 'f000000000999', type: 'application/pdf', title: 'Slides' });
  await marked('false,false');
});

/* ── Slides ── */

const SLIDES = { kind: 'pdf', file: 'f000000000000', type: 'application/pdf', title: 'Mission trip to Peru' };
const withSlides = (w) => { w.files.set(SLIDES.file, { type: SLIDES.type, body: Buffer.from('%PDF-1.4'), name: 'Peru.pdf' }); w.put(SLIDES); };

shows('the presenter’s slide changes with the old one under the new, and at once with less motion', async ({ w, phone }) => {
  withSlides(w);
  const ph = await phone();
  const painted = () => ph.waitForFunction(() => /** @type {HTMLElement} */ (document.querySelector('[data-slide="now"]')).dataset.painted === '1');
  await painted();
  await ph.waitForTimeout(400);
  // Three quick Nexts: never more than one old slide, always an opaque new one.
  const seen = await ph.evaluate(async () => {
    const out = [];
    for (let i = 0; i < 3; i += 1) {
      /** @type {HTMLElement} */ (document.querySelector('#steer-next')).click();
      for (let f = 0; f < 6; f += 1) {
        await new Promise((r) => requestAnimationFrame(r));
        out.push([document.querySelectorAll('.slide-now .slide-was').length, getComputedStyle(document.querySelector('[data-slide="now"]')).opacity]);
      }
    }
    return out;
  });
  assert.ok(seen.every(([n, o]) => n <= 1 && o === '1'), JSON.stringify(seen));
  assert.ok(seen.some(([n]) => n === 1), 'a fade did play');
  await ph.waitForFunction(() => !document.querySelector('.slide-was'));
  const calm = await phone({ reduced: true });
  await calm.waitForFunction(() => /** @type {HTMLElement} */ (document.querySelector('[data-slide="now"]')).dataset.painted === '1');
  const olds = await calm.evaluate(async () => {
    /** @type {HTMLElement} */ (document.querySelector('#steer-back')).click();
    let most = 0;
    for (let f = 0; f < 10; f += 1) { await new Promise((r) => requestAnimationFrame(r)); most = Math.max(most, document.querySelectorAll('.slide-was').length); }
    return most;
  });
  assert.equal(olds, 0);
});

shows('a PDF page cross-fades over the last with no swelling, and quick Nexts leave one page', async ({ w, tv }) => {
  withSlides(w);
  const page = await tv();
  await isIn(page);
  await page.waitForTimeout(1000);
  w.press({ action: 'page', data: { step: 1 } });
  await page.waitForSelector('#show canvas.is-next');
  assert.deepEqual(await page.evaluate(() => document.querySelector('#show canvas.is-next').getAnimations().map((a) => /** @type {any} */ (a).animationName)), ['cast-fade']);
  assert.equal(await page.locator('#show canvas').count(), 2, 'the last page stays under it');
  await page.waitForFunction(() => document.querySelectorAll('#show canvas').length === 1);
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#show canvas')).opacity), '1');
  for (let i = 0; i < 3; i += 1) { w.press({ action: 'page', data: { step: 1 } }); await page.waitForTimeout(90); }
  await page.waitForTimeout(700);
  assert.equal(await page.locator('#show canvas').count(), 1);
  assert.equal(w.now.page, 5);
});

/* ── A Bible passage, and Black ── */

const words = (n, from) => Array.from({ length: n }, (_, i) => `[${from + i}] The LORD is my shepherd; I shall not want, he maketh me to lie down in green pastures.`).join(' ');
const PASSAGE = { kind: 'scripture', version: 'KJV', ref: 'Psalm 23', label: 'Psalm 23 (KJV)', title: 'Psalm 23 (KJV)', pages: [words(6, 1), words(4, 7), words(1, 11)] };

shows('every page of a passage has one letter size, and only the words change', async ({ w, tv }) => {
  const page = await tv();
  w.put(PASSAGE);
  await isIn(page);
  await page.waitForTimeout(1000);
  const size = () => page.evaluate(() => getComputedStyle(document.querySelector('.verse-words:not(.is-old)')).fontSize);
  const first = await size();
  const fits = () => page.evaluate(() => { const e = document.querySelector('.verse-words:not(.is-old)'); return e.scrollHeight <= e.clientHeight + 2; });
  assert.equal(await fits(), true);
  await page.evaluate(() => { /** @type {any} */ (document.querySelector('.verse-logo')).same = true; });
  w.press({ action: 'page', data: { step: 1 } });
  await page.waitForSelector('.verse-words.is-old', { state: 'attached' });
  assert.equal(await page.locator('.verse-words').count(), 2, 'the old words fade as the new ones come');
  await page.waitForSelector('.verse-words.is-old', { state: 'detached' });
  assert.equal(await size(), first);
  w.press({ action: 'page', data: { step: 1 } });
  await page.waitForFunction(() => /11/.test(document.querySelector('.verse-words').textContent));
  assert.equal(await size(), first);
  assert.equal(await page.evaluate(() => /** @type {any} */ (document.querySelector('.verse-logo')).same), true, 'the page behind was never drawn again');
  await page.setViewportSize({ width: 1024, height: 768 });
  w.press({ action: 'page', data: { to: 1 } });
  await page.waitForFunction(() => document.querySelectorAll('.verse-words').length === 1 && /^\s*1/.test(document.querySelector('.verse-words').textContent));
  assert.equal(await fits(), true, 'fitted again to the new window');
});

shows('Black fades but always ends fully black, whatever is tapped in between', async ({ w, tv }) => {
  const page = await tv();
  w.put(PASSAGE);
  await isIn(page);
  const black = (on) => w.press({ action: 'black', data: { on } });
  const rest = () => page.evaluate(() => { const b = /** @type {HTMLElement} */ (document.querySelector('#black')); return b.hidden ? 'away' : getComputedStyle(b).opacity; });
  black(true);
  await page.waitForFunction(() => !document.querySelector('#black').hidden);
  await page.waitForTimeout(400);
  assert.equal(await rest(), '1');
  for (const on of [false, true, false, true]) { black(on); await page.waitForTimeout(90); }
  await page.waitForTimeout(400);
  assert.equal(await rest(), '1');
  black(false);
  await page.waitForTimeout(500);
  assert.equal(await rest(), 'away');
});

shows('with less motion every one of these changes is instant', async ({ w, tv }) => {
  const page = await tv({ reduced: true });
  w.put(PASSAGE);
  await isIn(page);
  await page.evaluate(() => {
    /** @type {any} */ (window).__odd = [];
    const look = () => {
      const b = /** @type {HTMLElement} */ (document.querySelector('#black'));
      if (!b.hidden && getComputedStyle(b).opacity !== '1') /** @type {any} */ (window).__odd.push('black');
      if (document.querySelector('.is-old')) /** @type {any} */ (window).__odd.push('words');
      requestAnimationFrame(look);
    };
    look();
  });
  w.press({ action: 'page', data: { step: 1 } });
  await page.waitForFunction(() => /7/.test(document.querySelector('.verse-words').textContent));
  w.press({ action: 'black', data: { on: true } });
  await page.waitForFunction(() => !document.querySelector('#black').hidden);
  await page.waitForTimeout(200);
  assert.deepEqual(await page.evaluate(() => /** @type {any} */ (window).__odd), []);
});

/* ── The video's buttons ── */

shows('a video’s buttons are two rows, on a narrow phone and a laptop', async ({ w, tv, phone }) => {
  await tv();
  w.put(video);
  for (const viewport of [{ width: 360, height: 740 }, { width: 1366, height: 768 }]) {
    const ph = await phone({ viewport });
    await ph.waitForSelector('#ctl-video:not([hidden])');
    await ph.waitForTimeout(1000); // the page has arrived
    const box = (s) => ph.locator(s).boundingBox();
    const [back, play, ahead, mute, other] = [await box('[data-by="-10"]'), await box('#btn-play'), await box('[data-by="10"]'), await box('#btn-mute'), await box('#btn-else')];
    assert.ok(back.y === play.y && play.y === ahead.y, 'one row');
    assert.ok(play.width > back.width);
    assert.ok(mute.y > back.y + back.height && other.y >= mute.y + mute.height + 10);
    for (const b of [back, play, ahead, mute]) assert.ok(b.height >= 44);
    assert.equal(await ph.evaluate(() => [...document.querySelectorAll('#ctl-video button')].every((b) => b.scrollWidth <= b.clientWidth)), true, 'no words cut');
    assert.equal(await ph.evaluate(() => document.documentElement.scrollWidth), viewport.width);
  }
});
