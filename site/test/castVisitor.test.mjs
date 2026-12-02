// Cast for the one-time VISITOR (owner 2026-12-02: "clean and intuitive and not buggy"): the
// presenter's own timer ("My time"), the presenter view on a laptop, the PowerPoint check after
// a file is chosen, and the invite a helper sends ahead with its rehearsal. The pure helpers
// (site/cast/logic.js, site/cast/pptxcheck.js), and the pages drawn in a real browser
// (Playwright's Chromium) against a stand-in Worker: skipped where Playwright or its browser is
// missing. No sound ever plays (--mute-audio).
//
// CAST_VISITOR_SHOTS=<dir> saves the screenshots (the phone at 390 x 844, the laptop at
// 1366 x 768, the desk at 1920 x 1080 and 1366 x 768).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from '../../shared/classroomRemote.js';
import { TALK_KEY, TALK_PICKS, talkFrom, talkMinutes, talkView, talkWarnMs } from '../cast/logic.js';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(SITE, '..');
const CAST = path.join(SITE, 'cast');
const read = (...p) => readFileSync(path.join(SITE, ...p), 'utf8');
const page = read('cast', 'index.html');
const appJs = read('cast', 'app.js');
const presentJs = read('cast', 'present.js');

/* ── A. My time: the presenter's own timer ── */

test('My time: minutes 1 to 180, the quick picks, a saved timer read back safely', () => {
  assert.deepEqual(TALK_PICKS, [5, 10, 15, 20, 30]);
  assert.equal(talkMinutes('12'), 12);
  assert.equal(talkMinutes(' 30 '), 30);
  for (const bad of ['', '0', '181', '2.5', 'ten', null, undefined, -5]) assert.equal(talkMinutes(bad), 0, String(bad));
  assert.deepEqual(talkFrom(JSON.stringify({ min: 10, startedAt: 5000 })), { min: 10, startedAt: 5000 });
  assert.deepEqual(talkFrom(JSON.stringify({ min: 10 })), { min: 10, startedAt: 0 });
  assert.equal(talkFrom('{"min": 900}'), null);
  assert.equal(talkFrom('not json'), null);
  assert.equal(talkFrom(null), null);
});

test('My time: used counts up, left counts down; amber at 5 min left (or the last third), red at 0, then over', () => {
  const t = { min: 20, startedAt: 1_000_000 };
  const at = (ms) => talkView(t, t.startedAt + ms);
  assert.deepEqual([at(0).used, at(0).left, at(0).tone], ['0:00', '20:00 left', 'calm']);
  assert.deepEqual([at(192_000).used, at(192_000).left], ['3:12', '16:48 left']);
  assert.equal(at(15 * 60000 - 1000).tone, 'calm');
  assert.equal(at(15 * 60000).tone, 'amber', '5 minutes left');
  assert.deepEqual([at(20 * 60000).tone, at(20 * 60000).left], ['red', '0:00 over']);
  assert.deepEqual([at(22 * 60000 + 10_000).left, at(22 * 60000 + 10_000).line], ['2:10 over', '22:10 used · 2:10 over']);
  assert.equal(at(25 * 60000).fraction, 1);
  // A short talk turns amber at its last third (6 min: at 2 min left).
  assert.equal(talkWarnMs(6 * 60000), 2 * 60000);
  const short = { min: 6, startedAt: 0.5 };
  assert.equal(talkView({ ...short, startedAt: 1 }, 1 + 3.9 * 60000).tone, 'calm');
  assert.equal(talkView({ ...short, startedAt: 1 }, 1 + 4 * 60000).tone, 'amber');
  // Not started yet: it waits for the first thing on the TV.
  const waiting = talkView({ min: 10, startedAt: 0 }, 5);
  assert.equal(waiting.started, false);
  assert.equal(waiting.line, '10 min · starts when your first thing goes up');
  assert.equal(talkView(null, 0), null);
});

test('My time stays on this device: sessionStorage only, never a request, never on the TV', () => {
  assert.equal(TALK_KEY, 'awanaCastTalk.v1');
  assert.doesNotMatch(presentJs, /fetch\(|request\(|localStorage|XMLHttpRequest|WebSocket/);
  assert.match(presentJs, /window\.sessionStorage/);
  assert.doesNotMatch(read('cast', 'screen', 'screen.js'), /talk/i);
  assert.doesNotMatch(read('cast', 'desk', 'desk.js'), /talk|TALK_KEY/);
  // The ⋯ menu's way in, the small link once something is up, the box by the preview.
  assert.match(page, /<button class="mitem" type="button" id="btn-talk"[^>]*>My time \(a timer only you see\)<\/button>/);
  assert.match(page, /<button class="talk-set" type="button" id="talk-set"[^>]*>Set a timer<\/button>/);
  assert.match(page, /<div class="talk" id="talk" data-talk data-tone="calm" role="timer" hidden>/);
  assert.match(page, /Only you see this timer: never on the TV\./);
  // It starts when the first thing goes up; Done ends it.
  assert.match(appJs, /if \(id\) talk\.seenUp\(\);/);
  assert.match(appJs, /if \(takeDown\) talk\.set\(0\);/);
});

/* ── In the browser: the presenter's page against a stand-in Worker ── */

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

export const SLIDES_FILE = 'fslides00000000001';
const pdfItem = (id = 'bstagebtn01') => ({ id, kind: 'pdf', file: SLIDES_FILE, type: 'application/pdf', title: 'Mission trip to Peru' });

/**
 * A stand-in Worker for the presenter's routes: the state, presses, files, PowerPoint
 * conversion (its notes sealed with the page's own key), the plan's show.
 */
function standIn(o = {}) {
  const w = {
    stage: R.sanitizeStage(o.stage || null), plan: R.sanitizePlan(o.plan || null), presses: [], requests: [], uploads: [], key: '', notes: o.notes || null,
  };
  const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  w.handle = async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '');
    const m = req.method();
    w.requests.push(`${m} ${p}`);
    if (m === 'GET' && p === '/v1/cast/state') {
      const shown = w.stage.show ? w.stage.show.button : null;
      const now = shown && shown.kind === 'pdf' ? { view: 'pdf', button: shown.id, page: w.stage.show.page, pages: 6 } : null;
      return json(route, 200, { rev: 1, stage: w.stage, now, screenOnline: true, serverNow: Date.now(), plan: w.plan });
    }
    if (m === 'POST' && p === '/v1/cast/press') {
      const body = req.postDataJSON();
      w.presses.push(body);
      const rev = (w.stage.rev || 0) + 1;
      if (body.action === 'item') w.stage = R.sanitizeStage({ rev, show: { button: { ...body.data.item, id: 'bstagebtn01' }, at: Date.now(), page: 1 } });
      if (body.action === 'page' && w.stage.show) w.stage = R.sanitizeStage({ ...w.stage, rev, show: { ...w.stage.show, page: Math.max(1, Math.min(6, body.data.to || w.stage.show.page + (body.data.step || 0))) } });
      if (body.action === 'back') w.stage = R.sanitizeStage({ rev, show: null });
      if (body.action === 'black') w.stage = R.sanitizeStage({ ...w.stage, rev, black: body.data.on === true });
      return json(route, 200, { ok: true, screenOnline: true });
    }
    if (m === 'GET' && p === `/v1/cast/files/${SLIDES_FILE}`) return route.fulfill({ status: 200, contentType: 'application/pdf', body: Buffer.from('%PDF-1.4\n%%EOF\n') });
    if (m === 'GET' && p === `/v1/cast/files/${SLIDES_FILE}/notes`) {
      if (!w.key || !w.notes) return json(route, 404, { ok: false });
      const k = await crypto.subtle.importKey('raw', Buffer.from(w.key, 'base64url'), 'AES-GCM', false, ['encrypt']);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(JSON.stringify({ v: 1, notes: w.notes }))));
      return route.fulfill({ status: 200, contentType: 'application/octet-stream', body: Buffer.concat([Buffer.from(iv), Buffer.from(ct)]) });
    }
    if (m === 'POST' && p === '/v1/cast/convert') { w.uploads.push(req.postDataJSON()); return json(route, 200, { ok: true, id: 'cconvert00000001x', parts: 1, partBytes: 1 << 24 }); }
    if (m === 'PUT' && /^\/v1\/cast\/convert\/c[a-z0-9]+\/\d+$/.test(p)) return json(route, 200, { ok: true });
    if (m === 'POST' && /^\/v1\/cast\/convert\/c[a-z0-9]+\/start$/.test(p)) { w.key = req.postDataJSON().key; return json(route, 200, { ok: true, where: o.where || 'cloud' }); }
    if (m === 'GET' && /^\/v1\/cast\/convert\/c[a-z0-9]+$/.test(p)) return json(route, 200, { ok: true, status: 'done', where: o.where || 'cloud', notes: Boolean(w.notes), file: { id: SLIDES_FILE, kind: 'pdf', type: 'application/pdf', bytes: 812345, name: 'Mission trip to Peru.pdf' } });
    return json(route, 404, { ok: false, error: `stand-in: no ${m} ${p}` });
  };
  return w;
}

/** A pdf.js stand-in: six drawn slides (the real one comes from cdnjs, which the tests never reach). */
function fakePdfLib() {
  const colors = ['#344F3D', '#3A332A', '#8C7760', '#2E4A6B', '#6B2E3A', '#4A4A4A'];
  const titles = ['Mission trip to Peru', 'Where we went', 'The village school', 'What we built', 'How you can help', 'Thank you'];
  window.castPdfLib = {
    getDocument: () => ({
      promise: Promise.resolve({
        numPages: 6,
        destroy() {},
        getPage: async (n) => ({
          getViewport: ({ scale }) => ({ width: 1600 * scale, height: 900 * scale }),
          render: ({ canvasContext: c, viewport: v }) => {
            const s = v.width / 1600;
            c.fillStyle = colors[(n - 1) % 6]; c.fillRect(0, 0, v.width, v.height);
            c.fillStyle = '#F6F2EA'; c.font = `500 ${Math.round(96 * s)}px sans-serif`; c.fillText(titles[(n - 1) % 6], 110 * s, 380 * s);
            c.globalAlpha = 0.6; c.font = `${Math.round(44 * s)}px sans-serif`; c.fillText(`Slide ${n} of 6`, 110 * s, 480 * s);
            for (let i = 0; i < 3; i += 1) c.fillRect(110 * s, (580 + i * 70) * s, (900 - i * 180) * s, 22 * s);
            c.globalAlpha = 1;
            return { promise: Promise.resolve() };
          },
        }),
      }),
    }),
  };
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

const shots = process.env.CAST_VISITOR_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const shot = async (pg, name, o = {}) => { if (shots) await pg.screenshot({ path: path.join(shots, name), ...o }); };

/** The presenter's page, joined (a token in this tab), against the stand-in. */
async function openPhone(t, o = {}, viewport = { width: 390, height: 844 }) {
  const pg = await browser.newPage({ viewport, deviceScaleFactor: viewport.width < 600 ? 2 : 1, reducedMotion: 'reduce' });
  const errors = [];
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_|i\.ytimg|cdnjs/.test(m.text())) errors.push(m.text()); });
  const w = standIn(o);
  await pg.route(`${origin}/api/**`, w.handle);
  await pg.route('https://**', (r) => r.fulfill({ status: 404, body: '' }));
  await pg.addInitScript(fakePdfLib);
  await pg.addInitScript(({ base, talk }) => {
    window.castBase = base;
    window.castTuning = { pollMs: 300 };
    sessionStorage.setItem('awanaCastToken.v1', `t${'a'.repeat(30)}`);
    if (talk) sessionStorage.setItem('awanaCastTalk.v1', JSON.stringify(talk));
  }, { base: `${origin}/api`, talk: o.talk || null });
  await pg.goto(`${origin}/`);
  await pg.waitForSelector('#present:not([hidden])');
  t.after(async () => {
    await pg.close();
    assert.deepEqual(errors, [], 'the page logged no errors');
  });
  return { page: pg, w };
}

const UP = { rev: 3, show: { button: pdfItem(), at: 1, page: 2 } };

test('My time on the phone: set from the small link, starts with what is up, amber, then red and over; nothing sent', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page: pg, w } = await openPhone(t, { stage: UP });
  await pg.waitForSelector('#present[data-view="up"]');
  await pg.waitForSelector('#talk-set:not([hidden])');
  assert.equal(await pg.isHidden('#talk'), true, 'no timer until one is asked for');
  await pg.click('#talk-set');
  await pg.waitForSelector('#talk-pick:not([hidden])');
  await shot(pg, 'A1-timer-pick-390.png');
  await pg.click('#talk-picks [data-talk-min="10"]');
  await pg.waitForSelector('#talk:not([hidden])');
  assert.equal(await pg.isHidden('#talk-pick'), true);
  assert.equal(await pg.isHidden('#talk-set'), true);
  assert.equal(await pg.getAttribute('#talk', 'data-tone'), 'calm');
  assert.match(await pg.textContent('#talk .talk-left'), /^(10:00|9:5\d) left$/);
  const saved = JSON.parse(await pg.evaluate(() => sessionStorage.getItem('awanaCastTalk.v1')));
  assert.equal(saved.min, 10);
  assert.ok(saved.startedAt > 0, 'started at once: something is already up');
  await shot(pg, 'A2-timer-calm-390.png');
  // 7 minutes into a 10-minute talk (the last third): amber. 12 minutes in: red, counting over.
  await pg.evaluate(() => { const s = JSON.parse(sessionStorage.getItem('awanaCastTalk.v1')); s.startedAt = Date.now() - 420000; sessionStorage.setItem('awanaCastTalk.v1', JSON.stringify(s)); });
  await pg.reload();
  await pg.waitForSelector('#talk[data-tone="amber"]');
  assert.match(await pg.textContent('#talk .talk-left'), /^[23]:\d\d left$/);
  await shot(pg, 'A3-timer-amber-390.png');
  await pg.evaluate(() => { const s = JSON.parse(sessionStorage.getItem('awanaCastTalk.v1')); s.startedAt = Date.now() - 730000; sessionStorage.setItem('awanaCastTalk.v1', JSON.stringify(s)); });
  await pg.reload();
  await pg.waitForSelector('#talk[data-tone="red"]');
  assert.match(await pg.textContent('#talk .talk-left'), /^2:1\d over$/);
  await shot(pg, 'A4-timer-over-390.png');
  // Typed minutes, from the ⋯ menu; then No timer.
  await pg.click('#btn-menu');
  await pg.click('#btn-talk');
  await pg.fill('#talk-min', '25');
  await pg.click('#talk-go');
  await pg.waitForFunction(() => /^2[45]:\d\d left$/.test(document.querySelector('#talk .talk-left').textContent));
  await pg.click('#talk .talk-edit');
  await pg.click('#talk-off');
  await pg.waitForSelector('#talk', { state: 'hidden' });
  assert.equal(await pg.evaluate(() => sessionStorage.getItem('awanaCastTalk.v1')), null);
  // Never a request of its own: only the state reads went out.
  assert.deepEqual([...new Set(w.requests)], ['GET /v1/cast/state', `GET /v1/cast/files/${SLIDES_FILE}`]);
});

test('My time waits for the first thing on the TV, then starts by itself (a laptop)', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page: pg, w } = await openPhone(t, { talk: { min: 15, startedAt: 0 } }, { width: 1366, height: 768 });
  await pg.waitForSelector('#present[data-view="choose"]');
  assert.equal(JSON.parse(await pg.evaluate(() => sessionStorage.getItem('awanaCastTalk.v1'))).startedAt, 0);
  w.stage = R.sanitizeStage(UP);
  await pg.waitForSelector('#present[data-view="up"]');
  await pg.waitForSelector('#talk[data-started="true"]');
  assert.ok(JSON.parse(await pg.evaluate(() => sessionStorage.getItem('awanaCastTalk.v1'))).startedAt > 0);
  await shot(pg, 'A5-timer-laptop-1366.png');
});
