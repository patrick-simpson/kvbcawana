// The TV and the presenter's page over ONE stand-in room, for the tests of how things change on
// the two screens (castSmooth.test.mjs): what the phone presses, the TV shows. The pages are the
// real ones, served from the repo; the Worker, YouTube and pdf.js are stand-ins, and nothing
// reaches the network.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from '../../shared/classroomRemote.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.svg': 'image/svg+xml' };
const SESSION = 'v1.1.1.abcdefghijklmnopqrstuvwxyz012345';

/** site/cast as its own site, /shared beside it. @param {string} [root] another checkout's files */
export function serveCast(root = REPO) {
  const cast = path.join(root, 'site', 'cast');
  const server = createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url || '/', 'http://x').pathname);
    const i = rel.indexOf('/shared/');
    const file = i >= 0 ? path.join(root, rel.slice(i)) : path.join(cast, rel.endsWith('/') ? `${rel}index.html` : rel);
    if (rel.includes('..')) { res.writeHead(403).end(); return; }
    try { res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(readFileSync(file)); } catch { res.writeHead(404).end(); }
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ origin: `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`, close: () => server.close() })));
}

/** One room: its stage, its files, every press, and the TV's last report. */
export function room() {
  const w = { stage: R.sanitizeStage(null), now: null, presses: [], reports: [], files: new Map(), plan: R.sanitizePlan(null), n: 0 };
  const id = (p) => { w.n += 1; return `${p}${String(w.n).padStart(12, '0')}`; };
  w.put = (item, page = 1) => {
    w.stage = R.sanitizeStage({ rev: (w.stage.rev || 0) + 1, show: { button: { ...item, id: id('b') }, at: Date.now(), page } });
    w.now = null;
    return w.stage.show.button;
  };
  w.press = ({ action, data = {} }) => {
    const rev = (w.stage.rev || 0) + 1;
    const show = w.stage.show;
    if (action === 'item') w.put(data.item);
    if (action === 'page' && show) w.stage = R.sanitizeStage({ ...w.stage, rev, show: { ...show, page: Math.max(1, data.to || show.page + (data.step || 0)) } });
    if (action === 'back') w.stage = R.sanitizeStage({ rev, show: null });
    if (action === 'black') w.stage = R.sanitizeStage({ ...w.stage, rev, black: data.on === true });
  };
  w.handle = async (route) => {
    const req = route.request();
    // The desk's routes are the presenter's, under /desk.
    const p = new URL(req.url()).pathname.replace(/^\/api/, '').replace('/v1/cast/desk/', '/v1/cast/');
    const m = req.method();
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (p === '/v1/cast/open') return json({ ok: true, code: '482913' });
    if (p === '/v1/cast/screen') return json({ ok: true, code: '482913', watch: true, presenter: true, serverNow: Date.now(), stage: w.stage, house: { line: '' } });
    if (p === '/v1/cast/screen/now') { w.now = R.sanitizeClassroomNow(req.postDataJSON().now); w.reports.push(w.now); return json({ ok: true, watch: true }); }
    if (p === '/v1/cast/state') return json({ rev: 1, stage: w.stage, now: w.now, screenOnline: true, serverNow: Date.now(), plan: w.plan });
    if (p === '/v1/cast/press') { const b = req.postDataJSON(); w.presses.push(b); w.press(b); return json({ ok: true, screenOnline: true }); }
    if (p === '/v1/cast/files' && m === 'POST') {
      const b = req.postDataJSON();
      const f = id('f');
      w.files.set(f, { type: b.type, body: null, name: b.name });
      return json({ ok: true, id: f, parts: 1, partBytes: 1 << 24 });
    }
    const part = /^\/v1\/cast\/files\/(f\d+)\/(\d+|done)$/.exec(p);
    if (part) {
      const f = w.files.get(part[1]);
      if (part[2] !== 'done') { f.body = req.postDataBuffer(); return json({ ok: true }); }
      return json({ id: part[1], kind: f.type === 'application/pdf' ? 'pdf' : 'image', type: f.type, bytes: f.body.length, name: f.name });
    }
    const got = /^\/v1\/cast\/(?:screen\/)?files\/([a-z0-9]+)$/.exec(p);
    if (got && w.files.has(got[1])) { const f = w.files.get(got[1]); return route.fulfill({ status: 200, contentType: f.type, body: f.body }); }
    return json({ ok: true });
  };
  return w;
}

/** In the page: pdf.js drawing six white pages, as most slides are. */
function fakePdf() {
  /** @type {any} */ (window).castPdfLib = { getDocument: () => ({ promise: Promise.resolve({
    numPages: 6, destroy() {},
    getPage: async (n) => ({
      getViewport: ({ scale }) => ({ width: 1600 * scale, height: 900 * scale }),
      render: ({ canvasContext: c, viewport: v }) => {
        const s = v.width / 1600;
        c.fillStyle = '#FFFFFF'; c.fillRect(0, 0, v.width, v.height);
        c.fillStyle = '#344F3D'; c.fillRect(0, 0, v.width, 60 * s);
        c.fillStyle = '#3A332A'; c.font = `500 ${Math.round(110 * s)}px sans-serif`;
        c.fillText(['Mission trip to Peru', 'Where we went', 'The village school', 'What we built', 'How you can help', 'Thank you'][n - 1], 110 * s, 380 * s);
        c.font = `${Math.round(54 * s)}px sans-serif`; c.fillText(`Slide ${n} of 6`, 110 * s, 500 * s);
        return { promise: Promise.resolve() };
      },
    }),
  }) }) };
}

/** In the page: YouTube's player as the test asks ('plays', 'refuses' or 'silent'). @param {string} how */
function fakeYouTube(how) {
  /** @type {any} */ (window).castYouTube = { Player: class {
    constructor(host, o) {
      const f = document.createElement('iframe');
      f.className = 'fake-yt';
      host.replaceWith(f);
      this.f = f; this.state = -1; this.o = o;
      if (how === 'silent') return;
      setTimeout(() => o.events.onReady({ target: this }), 30);
      if (how === 'refuses') setTimeout(() => o.events.onError && o.events.onError({ data: 150, target: this }), 120);
    }
    say(data) { this.state = data; this.o.events.onStateChange({ data, target: this }); }
    playVideo() { if (how === 'plays') setTimeout(() => this.say(1), 60); }
    pauseVideo() { this.say(2); }
    getPlayerState() { return this.state; }
    getIframe() { return this.f; }
    getCurrentTime() { return 3; }
    getDuration() { return 200; }
    isMuted() { return false; }
    getVolume() { return 60; }
    mute() {} unMute() {} setVolume() {} seekTo() {}
    destroy() { this.f.remove(); }
  } };
}

async function open(browser, w, origin, url, { viewport, reduced = false, scale = 1, before = null }) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: scale, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text())) page.errors.push(m.text()); });
  await page.route(/^https:/, (r) => r.abort()); // nothing outside this machine is ever asked for
  await page.route(`${origin}/api/**`, w.handle);
  await page.addInitScript(fakePdf);
  await page.addInitScript((base) => { /** @type {any} */ (window).castBase = base; }, `${origin}/api`);
  if (before) await before(page);
  await page.goto(url);
  return page;
}

/** The TV. `youtube`: 'plays', 'refuses', 'silent', or 'blocked' (its script never loads). */
export function openTv(browser, w, origin, { youtube = 'plays', tuning = {}, viewport = { width: 1280, height: 720 }, reduced = false } = {}) {
  return open(browser, w, origin, `${origin}/screen/`, { viewport, reduced, before: async (page) => {
    if (youtube !== 'blocked') await page.addInitScript(fakeYouTube, youtube);
    await page.addInitScript(({ s, t }) => {
      localStorage.setItem('awanaSyncSession.v1', s);
      /** @type {any} */ (window).castScreenTuning = { pollMs: 60, idlePollMs: 60, ...t };
    }, { s: SESSION, t: tuning });
  } });
}

/** The presenter's page, already connected. */
export function openPhone(browser, w, origin, { viewport = { width: 390, height: 844 }, reduced = false } = {}) {
  return open(browser, w, origin, `${origin}/`, { viewport, reduced, scale: viewport.width < 600 ? 2 : 1, before: (page) => page.addInitScript(() => {
    /** @type {any} */ (window).castTuning = { pollMs: 200 };
    localStorage.setItem('awanaCastToken.v1', JSON.stringify({ token: `t${'a'.repeat(30)}`, until: Date.now() + 3600000 }));
  }) });
}

/** The desk window on the lobby computer, signed in. */
export function openDesk(browser, w, origin, { viewport = { width: 1366, height: 768 }, reduced = false } = {}) {
  return open(browser, w, origin, `${origin}/desk/`, { viewport, reduced, before: (page) => page.addInitScript((s) => {
    /** @type {any} */ (window).castDeskTuning = { pollMs: 200 };
    /** @type {any} */ (window).awanaCastHost = { session: async () => s };
  }, SESSION) });
}
