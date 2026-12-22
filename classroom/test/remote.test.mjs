// The Sparks remote (public/remote/): its pure words and choices, and the page
// in real Chromium against a stand-in sync Worker served by this test (tiles,
// presses, the video and PDF controls, the editor with an upload in parts,
// a stale save, Sparky's long press, phone width).
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as logic from '../public/remote/logic.js';
import * as R from '../../shared/classroomRemote.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, '..', 'public');
const CHROMIUM = process.env.PLAYWRIGHT_CHROMIUM || '/opt/pw-browsers/chromium';
let chromium = null;
try { ({ chromium } = await import('playwright-core')); } catch { /* skipped below */ }
const SKIP = !chromium || !existsSync(CHROMIUM) ? 'no Chromium here (set PLAYWRIGHT_CHROMIUM)' : false;
if (SKIP) console.log(`# Sparks remote page tests skipped: ${SKIP}`);

describe('the remote\'s words', () => {
  it('says what the TV shows', () => {
    const stage = { show: { button: { id: 'bvideo01', kind: 'video', title: 'Sparky Song' }, at: 1, page: 1 }, preview: null };
    const now = { view: 'video', button: 'bvideo01', video: { t: 75, d: 200, paused: true, muted: false, volume: 80 } };
    assert.deepEqual(logic.nowWords({ now, stage, screenOnline: true }), { kicker: 'On the classroom TV · Video', main: 'Sparky Song', sub: '1:15 / 3:20 · paused · volume 80%', live: true });
    assert.equal(logic.nowWords({ now: null, stage, screenOnline: false }).sub, 'Waiting for the classroom TV to pick it up…');
    assert.equal(logic.nowWords({ now: { view: 'sparks' }, stage: { show: null, preview: null }, screenOnline: true }).main, 'Sparks Large Group Time');
    assert.equal(logic.nowWords({ now: null, stage: { show: null }, screenOnline: false }).main, 'The classroom TV is not on');
    assert.equal(logic.clock(3725), '1:02:05');
  });
  it('names a scripture button Scripture, like the editor does', () => {
    const stage = { show: { button: { id: 'bscrip001', kind: 'scripture', title: 'John 3:16' }, page: 1 }, preview: null };
    assert.deepEqual(logic.nowWords({ now: null, stage, screenOnline: true }), { kicker: 'On the classroom TV · Scripture', main: 'John 3:16', sub: 'Showing until you press Take it off the TV.', live: true });
  });
  it('turns the editor rows into the shared list, and names the first problem', () => {
    const rows = {
      videos: [{ id: 'bvideo01', title: 'Song', link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m5s' }, { id: 'bvideo02', title: '', link: '' }],
      items: [{ id: 'btext001', kind: 'text', title: 'Verse', heading: '', text: 'Hi', look: 'board' }, { id: 'bfile001', kind: 'file', title: 'Map', file: 'fabcdefghijkl0001', type: 'image/png', fileKind: 'image' }],
    };
    const out = logic.buttonsFromRows(rows, R);
    assert.equal(out.ok, true);
    assert.deepEqual(out.buttons.videos, [{ id: 'bvideo01', title: 'Song', youtube: 'dQw4w9WgXcQ', start: 65 }]);
    assert.equal(out.buttons.items.length, 2);
    const bad = logic.buttonsFromRows({ videos: [{ id: 'bvideo01', title: 'x', link: 'https://vimeo.com/1' }], items: [] }, R);
    assert.deepEqual(bad, { ok: false, error: 'Video 1: paste a YouTube link (youtube.com or youtu.be).', at: 'video-0' });
    assert.equal(logic.buttonsFromRows({ videos: [], items: [{ id: 'bfile001', kind: 'file', title: 'Map' }] }, R).at, 'item-0');
    assert.deepEqual(logic.rowsFromButtons(out.buttons).videos[0], { id: 'bvideo01', title: 'Song', link: 'https://youtu.be/dQw4w9WgXcQ?t=65' });
    assert.match(logic.newButtonId(), /^b[a-z0-9]{10}$/);
  });
  it('a video file row: a clip button, the words for it, and back to a row', () => {
    const clip = { id: 'bclip0001', kind: 'file', want: 'clip', title: 'Skit', file: 'fabcdefghijkl0003', type: 'video/mp4', fileKind: 'clip' };
    const out = logic.buttonsFromRows({ videos: [], items: [clip] }, R);
    assert.equal(out.ok, true);
    assert.deepEqual(out.buttons.items, [{ id: 'bclip0001', kind: 'clip', title: 'Skit', file: 'fabcdefghijkl0003', type: 'video/mp4' }]);
    assert.deepEqual(logic.rowsFromButtons(out.buttons).items[0], { id: 'bclip0001', kind: 'file', title: 'Skit', file: 'fabcdefghijkl0003', type: 'video/mp4', fileKind: 'clip', want: 'clip' });
    // A clip row with no file says so in video words; a picture row keeps its own.
    assert.deepEqual(logic.buttonsFromRows({ videos: [], items: [{ id: 'bclip0002', kind: 'file', want: 'clip', title: 'Skit' }] }, R), { ok: false, error: 'Button 1: choose a video.', at: 'item-0' });
    assert.match(logic.buttonsFromRows({ videos: [], items: [{ id: 'bfile001', kind: 'file', title: 'Map' }] }, R).error, /picture or PDF/);
    // The TV card names it a video, with the video's time words.
    const stage = { show: { button: { id: 'bclip0001', kind: 'clip', title: 'Skit' }, page: 1 } };
    const now = { view: 'clip', button: 'bclip0001', video: { t: 5, d: 60, paused: false, muted: false, volume: 100 } };
    assert.deepEqual(logic.nowWords({ now, stage, screenOnline: true }), { kicker: 'On the classroom TV · Video', main: 'Skit', sub: '0:05 / 1:00 · volume 100%', live: true });
  });
});

const SESSION = `v1.1.${Date.now()}.${'s'.repeat(43)}`;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const W = {};
const reset = () => Object.assign(W, {
  rev: 1,
  buttons: { videos: [{ id: 'bvideo01', title: 'Sparky Song', youtube: 'dQw4w9WgXcQ', start: 0 }], items: [{ id: 'btext001', kind: 'text', title: 'Verse', text: 'Hi', look: 'page' }, { id: 'bpdf0001', kind: 'pdf', title: 'Handbook', file: 'fabcdefghijkl0001', type: 'application/pdf' }] },
  stage: { rev: 0, show: null, preview: null, cmds: [] },
  now: null, presses: [], puts: [], parts: [], stale: false, signals: [], answer: null, hold: null, refuse: false, buttonsFail: 0,
});
let server; let base; let browser;

before(async () => {
  if (SKIP) return;
  server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (url.pathname.startsWith('/api/')) {
      if (req.headers.authorization !== `Bearer ${SESSION}`) { send(401, {}); return; }
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', async () => {
        const raw = Buffer.concat(chunks);
        const p = url.pathname.slice(4);
        const body = req.headers['content-type'] === 'application/json' && raw.length ? JSON.parse(raw) : null;
        if (p === '/v1/scripture/esv') { W.esv = (W.esv || []).concat(url.searchParams.get('q')); send(200, { ok: true, passages: url.searchParams.get('q').split('; ').map((piece) => { const [a, b] = piece.split(':')[1].split('-').map(Number); const verses = []; for (let n = a; n <= (b || a); n += 1) verses.push({ n, t: `ESV words ${n}` }); return { verses }; }) }); return; }
        if (p === '/v1/classroom/remote/state') { send(200, { buttons: W.buttons, rev: W.rev, stage: W.stage, now: W.now, screenOnline: true, serverNow: Date.now(), watchMs: 30000 }); return; }
        if (p === '/v1/classroom/signal' && req.method === 'POST') { W.signals.push(body.signal); send(200, { ok: true }); return; }
        if (p === '/v1/classroom/signal' && req.method === 'GET') { send(200, { signal: W.answer, id: url.searchParams.get('id') }); return; }
        if (p === '/v1/classroom/remote') {
          W.presses.push(body);
          if (W.refuse) { send(500, {}); return; }
          if (W.hold) await W.hold;
          if (body.action === 'screen') { const b = { id: 'bscreen001', kind: 'screen', title: body.data.title }; W.stage = { ...W.stage, rev: W.stage.rev + 1, show: { button: b, at: Date.now(), page: 1 } }; send(200, { ok: true, screenOnline: true, button: b.id }); return; }
          if (body.action === 'show') { const b = [...W.buttons.videos.map((v) => ({ ...v, kind: 'video' })), ...W.buttons.items].find((x) => x.id === body.data.button); W.stage = { ...W.stage, rev: W.stage.rev + 1, show: { button: b, at: Date.now(), page: 1 } }; }
          if (body.action === 'back') W.stage = { ...W.stage, rev: W.stage.rev + 1, show: null };
          send(200, { ok: true, screenOnline: true });
          return;
        }
        if (p === '/v1/classroom/buttons' && req.method === 'GET') { if (W.hold) await W.hold; if (W.buttonsFail) { W.buttonsFail -= 1; send(500, {}); return; } send(200, { rev: W.rev, buttons: W.buttons }); return; }
        if (p === '/v1/classroom/buttons' && req.method === 'PUT') {
          W.puts.push(body);
          if (W.stale) { W.stale = false; W.rev += 1; send(409, { reason: 'stale', rev: W.rev, buttons: W.buttons }); return; }
          W.rev += 1; W.buttons = body.buttons; send(200, { ok: true, rev: W.rev, buttons: W.buttons }); return;
        }
        if (p === '/v1/classroom/files' && req.method === 'POST') { send(200, { ok: true, id: 'fnewfile00000001', parts: Math.ceil(body.bytes / 1000), partBytes: 1000 }); return; }
        if (/^\/v1\/classroom\/files\/fnewfile00000001\/\d+$/.test(p)) { W.parts.push(raw.length); send(200, { ok: true }); return; }
        if (p === '/v1/classroom/files/fnewfile00000001/done') { send(200, { ok: true, id: 'fnewfile00000001', type: 'image/png', bytes: W.parts.reduce((a, b) => a + b, 0), kind: 'image' }); return; }
        send(404, {});
      });
      return;
    }
    // The Bible folder the build copies to /classroom/bible/ (site/cast/bible/).
    const BIBLE = path.join(HERE, '..', '..', 'site', 'cast', 'bible');
    if (url.pathname.startsWith('/classroom/bible/')) {
      const bf = path.join(BIBLE, url.pathname.slice('/classroom/bible/'.length));
      if (!bf.startsWith(BIBLE) || !existsSync(bf)) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': TYPES[path.extname(bf)] || 'application/octet-stream' });
      res.end(readFileSync(bf));
      return;
    }
    const rel = url.pathname.replace(/^\/classroom\//, '');
    const file = path.join(PUBLIC, rel.endsWith('/') ? `${rel}index.html` : rel);
    if (!url.pathname.startsWith('/classroom/') || !file.startsWith(PUBLIC) || !existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: CHROMIUM });
});
after(async () => { await browser?.close(); server?.close(); });

async function open(size = { width: 390, height: 844 }, { share = false } = {}) {
  reset();
  const page = await browser.newPage({ viewport: size, hasTouch: true });
  await page.addInitScript(({ api, session, share: sharable }) => {
    // A phone's browser has no screen picker; the page must leave the tile out.
    if (!sharable) Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { value: undefined, configurable: true });
    if (sharable) {
      // A stand-in screen picker and WebRTC connection: the picture itself never goes anywhere here.
      window.__share = { tracks: [], asked: [], pcs: [] };
      navigator.mediaDevices.getDisplayMedia = async (opts) => {
        window.__share.asked.push(opts);
        const track = { kind: 'video', l: {}, stopped: false, addEventListener(t, f) { (this.l[t] ||= []).push(f); }, stop() { this.stopped = true; } };
        window.__share.tracks.push(track);
        return { getTracks: () => [track], getVideoTracks: () => [track] };
      };
      window.RTCPeerConnection = class {
        constructor() { this.l = {}; this.iceGatheringState = 'complete'; this.connectionState = 'new'; this.closed = false; window.__share.pcs.push(this); }
        addEventListener(t, f) { (this.l[t] ||= []).push(f); }
        removeEventListener() {}
        addTrack() {}
        getSenders() { return []; }
        async createOffer() { return { type: 'offer', sdp: 'v=0\r\noffer' }; }
        async setLocalDescription(d) { this.localDescription = d; }
        async setRemoteDescription(d) { this.remote = d; this.connectionState = 'connected'; for (const f of this.l.connectionstatechange || []) f(); }
        close() { this.closed = true; }
      };
    }
    localStorage.setItem('awanaSyncSession.v1', session);
    window.sparksRemoteBase = api;
    window.sparksRemoteTuning = { pollMs: 200, holdMs: 300 };
  }, { api: `${base}/api`, session: SESSION, share });
  await page.goto(`${base}/classroom/remote/`);
  await page.waitForSelector('#remote:not([hidden]) .tile');
  return page;
}

describe('the Sparks remote page', { skip: SKIP }, () => {
  it('shows the shared buttons; a tap puts one up; the right controls appear; Back takes it down', async () => {
    const page = await open();
    // The fixed Sparks screen tile (owner 2026-11-04) and Scripture (2026-11-29) first, then the shared buttons.
    assert.deepEqual(await page.$$eval('.tile:not([hidden])', (ts) => ts.map((t) => [t.dataset.kind, t.firstChild.textContent])), [['look', 'Sparks screen'], ['scripture', 'Scripture'], ['video', 'Sparky Song'], ['text', 'Verse'], ['pdf', 'Handbook']]);
    assert.equal(await page.isHidden('#btn-back'), true);
    await page.click('.tile[data-button="bvideo01"]');
    await page.waitForSelector('#video:not([hidden])');
    assert.deepEqual(W.presses[0], { action: 'show', data: { button: 'bvideo01' } });
    await page.waitForFunction(() => document.querySelector('.tile[data-button="bvideo01"]').getAttribute('aria-pressed') === 'true');
    W.now = { view: 'video', button: 'bvideo01', video: { t: 30, d: 200, paused: false, muted: false, volume: 100 } };
    await page.waitForFunction(() => document.getElementById('now-sub').textContent.startsWith('0:30 / 3:20'));
    await page.click('#video [data-op="seek"][data-by="10"]');
    await page.click('#video [data-op="volume"][data-step="-1"]');
    assert.deepEqual(W.presses.slice(1), [{ action: 'video', data: { op: 'seek', by: 10 } }, { action: 'video', data: { op: 'volume', step: -1 } }]);
    await page.click('.tile[data-button="bpdf0001"]');
    await page.waitForSelector('#pdf:not([hidden])');
    assert.equal(await page.isHidden('#video'), true);
    await page.click('#pdf [data-step="1"]');
    assert.deepEqual(W.presses.at(-1), { action: 'page', data: { step: 1 } });
    await page.click('#btn-back');
    await page.waitForSelector('#btn-back', { state: 'hidden' });
    assert.deepEqual(W.presses.at(-1), { action: 'back' });
    // The Sparks screen: a held look, until Back.
    await page.click('#tile-sparks');
    await page.waitForFunction(() => document.getElementById('press-note').textContent.startsWith('The Sparks screen is going up'));
    assert.deepEqual(W.presses.at(-1), { action: 'preview', data: { look: 'sparks', hold: true } });
    // Nothing on a phone runs off its right edge.
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.close();
  });

  it('a tapped tile says Sending at once and stays under the thumb; the answer shows wherever the page is scrolled to', async () => {
    const page = await open({ width: 390, height: 640 });
    W.buttons.items.push({ id: 'btext002', kind: 'text', title: 'Rules', text: 'Hi', look: 'page' }, { id: 'btext003', kind: 'text', title: 'Snack', text: 'Hi', look: 'page' });
    await page.waitForSelector('.tile[data-button="btext003"]');
    await page.evaluate(() => { document.querySelector('.tile[data-button="bvideo01"]').scrollIntoView({ block: 'center' }); });
    const tile = '.tile[data-button="bvideo01"]';
    const kind = () => page.textContent(`${tile} .tile-kind`);
    const top = () => page.evaluate((s) => Math.round(document.querySelector(s).getBoundingClientRect().top), tile);
    const seen = () => page.evaluate(() => { const n = document.getElementById('press-note'); const r = n.getBoundingClientRect(); return getComputedStyle(n).position === 'fixed' && n.dataset.up === 'true' && r.bottom <= innerHeight && r.top > innerHeight / 2; });
    let go;
    W.hold = new Promise((ok) => { go = ok; });
    const was = await top();
    await page.click(tile);
    assert.equal(await kind(), 'Sending…');
    assert.equal(await seen(), true);
    // The list is redrawn while it waits: the mark stays.
    W.buttons.items[0].title = 'New name';
    await page.waitForFunction(() => document.querySelector('.tile[data-button="btext001"]').firstChild.textContent === 'New name');
    assert.equal(await kind(), 'Sending…');
    W.hold = null;
    go();
    await page.waitForFunction((s) => document.querySelector(s).getAttribute('aria-pressed') === 'true' && !document.querySelector(s).hasAttribute('aria-busy'), tile);
    assert.equal(await kind(), 'Video');
    assert.equal(await page.isVisible('#video'), true);
    assert.equal(await top(), was, 'the video controls opened above it and it did not move');
    assert.match(await page.textContent('#press-note'), /is going up ✓/);
    assert.equal(await seen(), true);
    // Another tile: the controls close again, and it stays put too.
    const other = '.tile[data-button="btext003"]';
    await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), other);
    const otherTop = await page.evaluate((s) => Math.round(document.querySelector(s).getBoundingClientRect().top), other);
    await page.click(other);
    await page.waitForSelector('#video', { state: 'hidden' });
    assert.ok(Math.abs(await page.evaluate((s) => Math.round(document.querySelector(s).getBoundingClientRect().top), other) - otherTop) <= 1);
    // A press that did not go out: said, and the tile is itself again.
    W.refuse = true;
    await page.click(tile);
    await page.waitForFunction(() => document.getElementById('press-note').textContent === 'That did not reach the service. Try again.');
    await page.waitForFunction((s) => !document.querySelector(s).hasAttribute('aria-busy'), tile);
    assert.equal(await kind(), 'Video');
    await page.close();
  });

  it('side by side, the buttons stay put when a video is replaced by a text button', async () => {
    const page = await open({ width: 1000, height: 400 });
    // A long video name: the left column (what is on the TV and its controls) is the taller one,
    // so the page gets shorter when the video goes.
    W.buttons.videos[0].title = 'The whole Sparks handbook song for large group time with every verse and the actions';
    W.buttons.items = [W.buttons.items[0]];
    await page.waitForFunction(() => document.querySelectorAll('.tile[data-button]').length === 2);
    const tile = '.tile[data-button="btext001"]';
    const top = () => page.evaluate((s) => Math.round(document.querySelector(s).getBoundingClientRect().top), tile);
    await page.click('.tile[data-button="bvideo01"]');
    await page.waitForSelector('#video:not([hidden])');
    await page.evaluate(() => scrollTo(0, 100000));
    const y = await page.evaluate(() => scrollY);
    assert.ok(y > 0, 'the page is scrolled down');
    const was = await top();
    await page.click(tile);
    await page.waitForSelector('#video', { state: 'hidden' });
    await page.waitForFunction((s) => document.querySelector(s).getAttribute('aria-pressed') === 'true', tile);
    assert.equal(await top(), was, 'the video controls went and the buttons did not move');
    assert.equal(await page.evaluate(() => scrollY), y);
    // Back at the top of the page the room is given up again.
    await page.evaluate(() => scrollTo(0, 0));
    await page.click('#btn-back');
    await page.waitForFunction(() => document.getElementById('btn-back').hidden);
    assert.equal(await page.evaluate(() => document.querySelector('.cols').style.minHeight), '');
    await page.close();
  });

  it('one page of Scripture has no Pages card; two have', async () => {
    const page = await open();
    const passage = (pages) => ({ rev: W.stage.rev + 1, preview: null, cmds: [], show: { button: { id: 'bscrip001', kind: 'scripture', title: 'Psalms 23 (KJV)', ref: 'Psalms 23:1-6', version: 'KJV', label: 'Psalms 23:1-6 (KJV)', pages }, at: Date.now(), page: 1 } });
    W.stage = passage(['[1] The LORD is my shepherd.']);
    await page.waitForSelector('#btn-back:not([hidden])');
    assert.equal(await page.isHidden('#pdf'), true);
    W.stage = passage(['[1] The LORD is my shepherd.', '[2] He maketh me to lie down.']);
    await page.waitForSelector('#pdf:not([hidden])');
    await page.close();
  });

  it('edits the shared list: a video, a text button, a picture uploaded in parts; a stale save reloads', async () => {
    const page = await open();
    await page.click('#btn-edit');
    await page.waitForSelector('#editor:not([hidden]) .edit-row');
    await page.click('#add-video');
    const vrows = await page.$$('#edit-videos .edit-row');
    await vrows[1].$eval('.f-title', (el) => { el.value = 'Bible Song'; el.dispatchEvent(new Event('input')); });
    await vrows[1].$eval('.f-link', (el) => { el.value = 'not a link'; el.dispatchEvent(new Event('input')); });
    await page.click('#edit-save');
    await page.waitForFunction(() => document.getElementById('edit-note').textContent.startsWith('Video 2:'));
    assert.equal(W.puts.length, 0);
    await vrows[1].$eval('.f-link', (el) => { el.value = 'https://youtu.be/aaaaaaaaaaa'; el.dispatchEvent(new Event('input')); });
    await page.click('#add-file');
    const fileRow = (await page.$$('#edit-items .edit-row')).at(-1);
    const png = readFileSync(path.join(PUBLIC, 'art', 'sparky-flying.png')).subarray(0, 2500);
    await (await fileRow.$('.f-input')).setInputFiles({ name: 'Map.png', mimeType: 'image/png', buffer: png });
    await page.waitForFunction(() => [...document.querySelectorAll('.f-file')].some((p) => p.textContent.startsWith('Picture ready')));
    assert.deepEqual(W.parts, [1000, 1000, 500]);
    W.stale = true;
    await page.click('#edit-save');
    await page.waitForFunction(() => document.getElementById('edit-note').textContent.startsWith('Someone else changed'));
    // Their list is back in the editor; make the change again and save.
    await page.click('#add-text');
    const textRow = (await page.$$('#edit-items .edit-row')).at(-1);
    await textRow.$eval('.f-text', (el) => { el.value = 'Line up!'; el.dispatchEvent(new Event('input')); });
    await textRow.$eval('.f-look input[value="board"]', (el) => { el.checked = true; el.dispatchEvent(new Event('change')); });
    await page.click('#edit-save');
    await page.waitForSelector('#editor', { state: 'hidden' });
    const saved = W.puts.at(-1);
    assert.equal(saved.buttons.items.at(-1).text, 'Line up!');
    assert.equal(saved.buttons.items.at(-1).look, 'board');
    await page.close();
  });

  it('Edit buttons says it is loading, and says so under itself when the list does not come', async () => {
    const page = await open();
    let go;
    W.hold = new Promise((ok) => { go = ok; });
    W.buttonsFail = 1;
    await page.click('#btn-edit');
    assert.deepEqual([await page.textContent('#btn-edit'), await page.isDisabled('#btn-edit')], ['Loading…', true]);
    W.hold = null;
    go();
    await page.waitForSelector('#edit-fail:not(:empty)');
    assert.equal(await page.isVisible('#edit-fail'), true);
    assert.equal(await page.textContent('#edit-fail'), 'Could not load the buttons. Check the internet, then try again.');
    assert.deepEqual([await page.textContent('#btn-edit'), await page.isDisabled('#btn-edit')], ['Edit buttons', false]);
    await page.click('#btn-edit');
    await page.waitForSelector('#editor:not([hidden]) .edit-row');
    // The press bar sits above the editor's Save row, never over it.
    const over = await page.evaluate(() => { document.getElementById('press-note').textContent = 'x'; const n = document.getElementById('press-note').getBoundingClientRect(); const row = document.querySelector('.save-row').getBoundingClientRect(); return n.bottom > row.top && n.top < row.bottom; });
    assert.equal(over, false);
    await page.click('#edit-cancel');
    assert.equal(await page.textContent('#edit-fail'), '');
    await page.close();
  });

  // Owner 2026-11-08: "Screen sharing would be super cool."
  it('Share my screen is hidden where the browser cannot share (a phone)', async () => {
    const page = await open();
    await page.waitForFunction(() => document.querySelectorAll('.tile').length > 1);
    assert.equal(await page.isHidden('#tile-share'), true);
    await page.close();
  });

  it('Share my screen: the press, the offer, the answer, Stop; and the browser\'s own Stop ends it too', async () => {
    const page = await open({ width: 1280, height: 720 }, { share: true });
    assert.equal(await page.isVisible('#tile-share'), true);
    await page.click('#tile-share');
    await page.waitForSelector('#sharing:not([hidden])');
    assert.deepEqual(await page.evaluate(() => window.__share.asked), [{ video: { frameRate: 30 }, audio: true }]);
    await page.waitForFunction(() => document.getElementById('sharing-note').textContent.startsWith('Waiting for the TV'));
    assert.deepEqual(W.presses[0], { action: 'screen', data: { title: 'Shared screen' } });
    assert.deepEqual(W.signals, [{ type: 'offer', id: 'bscreen001', sdp: 'v=0\r\noffer' }]);
    // The TV answers: it is sharing.
    W.answer = { type: 'answer', id: 'bscreen001', sdp: 'v=0\r\nanswer' };
    await page.waitForFunction(() => document.getElementById('sharing-note').textContent.startsWith('Sharing your screen'));
    assert.equal(await page.evaluate(() => window.__share.pcs[0].remote.sdp), 'v=0\r\nanswer');
    assert.equal(await page.isDisabled('#tile-share'), true);
    // Stop: tracks stop, the connection closes, Back goes up.
    await page.click('#btn-stop-share');
    await page.waitForSelector('#sharing', { state: 'hidden' });
    assert.equal(await page.evaluate(() => window.__share.tracks[0].stopped && window.__share.pcs[0].closed), true);
    assert.deepEqual(W.presses.at(-1), { action: 'back' });
    // Again, ended by the browser's own "Stop sharing".
    await page.click('#tile-share');
    await page.waitForFunction(() => window.__share.pcs.length === 2 && document.getElementById('sharing-note').textContent.startsWith('Sharing your screen'));
    await page.evaluate(() => { for (const f of window.__share.tracks[1].l.ended) f(); });
    await page.waitForSelector('#sharing', { state: 'hidden' });
    assert.deepEqual(W.presses.at(-1), { action: 'back' });
    await page.close();
  });

  it('a long press on the Sparks mark sends Sparky; a tap does not', async () => {
    const page = await open();
    const box = await page.locator('#mark').boundingBox();
    await page.mouse.move(box.x + 10, box.y + 10);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(450);
    assert.equal(W.presses.length, 0);
    await page.mouse.down();
    await page.waitForTimeout(450);
    await page.mouse.up();
    await page.waitForFunction(() => document.getElementById('press-note').textContent.startsWith('Whoosh'));
    assert.deepEqual(W.presses, [{ action: 'sparky' }]);
    await page.close();
  });
});

// Owner 2026-11-29: "add this feature to the sparks casting"; picked: straight to the TV and saved as a button.
describe('the Sparks remote: Scripture', { skip: SKIP }, () => {
  it('suggests books, previews as you type, shows it on the TV, picks a version, saves it as a button', async () => {
    const page = await open();
    await page.click('#tile-scripture');
    await page.waitForSelector('#scripture:not([hidden])');
    await page.waitForSelector('#sc-ver option', { state: 'attached' });
    // KJV first and the default.
    assert.deepEqual(await page.$$eval('#sc-ver option', (o) => o.map((x) => x.value)), ['KJV', 'ESV']);
    assert.equal(await page.inputValue('#sc-ver'), 'KJV');
    await page.fill('#sc-ref', 'jo');
    await page.waitForSelector('#sc-suggest:not([hidden]) li');
    const books = await page.$$eval('#sc-suggest li', (li) => li.map((x) => x.textContent));
    assert.ok(books.includes('John') && books.includes('1 John'), books.join(','));
    await page.click('#sc-suggest li:text-is("John")');
    assert.equal(await page.inputValue('#sc-ref'), 'John ');
    await page.type('#sc-ref', '3:16-17');
    await page.waitForSelector('#sc-preview:not([hidden])');
    assert.equal(await page.textContent('#sc-label'), 'John 3:16-17 (KJV)');
    assert.match(await page.textContent('#sc-text'), /^16For God so loved the world/);
    await page.click('#sc-show');
    await page.waitForFunction(() => document.getElementById('press-note').textContent.includes('is going up'));
    const sent = W.presses.at(-1);
    assert.equal(sent.action, 'item');
    assert.deepEqual([sent.data.item.kind, sent.data.item.version, sent.data.item.ref], ['scripture', 'KJV', 'John 3:16-17']);
    assert.match(sent.data.item.pages[0], /^\[16\] For God so loved/);
    // The ESV comes through the Worker, with its notice shown.
    await page.selectOption('#sc-ver', 'ESV');
    assert.equal(await page.isHidden('#sc-notice'), false);
    await page.waitForFunction(() => document.getElementById('sc-label').textContent === 'John 3:16-17 (ESV)');
    assert.deepEqual(W.esv, ['John 3:16-17']);
    // Saved as a button: the shared list gets it, the version kept.
    await page.click('#sc-save');
    await page.waitForFunction(() => document.getElementById('sc-note').textContent.startsWith('Saved'));
    const saved = W.puts.at(-1).buttons.items.at(-1);
    assert.deepEqual([saved.kind, saved.label], ['scripture', 'John 3:16-17 (ESV)']);
    await page.close();
  });
});
