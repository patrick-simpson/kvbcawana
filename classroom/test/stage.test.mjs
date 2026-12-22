// The Sparks remote's half of the classroom screen (public/src/stage.js) in
// real Chromium, against a stand-in sync Worker served by this test: the
// stage it follows, the swoop, each kind of button, video commands run once,
// no welcome over a video, the TV's report, a /settings preview, the
// doorbell from its own lobby frame, and Sparky. YouTube and pdf.js are
// stand-ins (window.classroomYouTube, window.classroomPdfLib): no network.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(HERE, '..', 'public');
const SCHEDULE = path.join(HERE, '..', '..', 'shared', 'schedule.json');
const CHROMIUM = process.env.PLAYWRIGHT_CHROMIUM || '/opt/pw-browsers/chromium';
let chromium = null;
try { ({ chromium } = await import('playwright-core')); } catch { /* skipped below */ }
const SKIP = !chromium || !existsSync(CHROMIUM) ? 'no Chromium here (set PLAYWRIGHT_CHROMIUM)' : false;
if (SKIP) console.log(`# classroom stage tests skipped: ${SKIP}`);

const SESSION = `v1.1.${Date.now()}.${'s'.repeat(43)}`;
const CLIP = Buffer.from('not really a video, only bytes: the page needs a <video> element and its events');
const PNG = readFileSync(path.join(PUBLIC, 'art', 'sparky-flying.png'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const LOBBY_STAND_IN = `<!doctype html><script>
  addEventListener('message', (e) => { if (e.data && e.data.post) parent.postMessage(e.data.post, location.origin); });
</script>`;

const worker = { stage: { rev: 0, show: null, preview: null, cmds: [] }, watch: true, reads: 0, now: [], remote: [], offer: null, answers: [], fileReads: [] };
const resetWorker = () => Object.assign(worker, { stage: { rev: 0, show: null, preview: null, cmds: [] }, watch: true, reads: 0, now: [], remote: [], offer: null, answers: [], fileReads: [] });
let server;
let base;
let browser;

before(async () => {
  if (SKIP) return;
  server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type }); res.end(type === 'application/json' ? JSON.stringify(body) : body); };
    if (url.pathname.startsWith('/api/')) {
      if (req.headers.authorization !== `Bearer ${SESSION}`) { send(401, { error: 'signed out' }); return; }
      let raw = '';
      req.on('data', (c) => { raw += c; });
      req.on('end', () => {
        const body = raw ? JSON.parse(raw) : null;
        const p = url.pathname.slice(4);
        if (p === '/v1/classroom/stage') { worker.reads += 1; send(200, { stage: worker.stage, watch: worker.watch, serverNow: Date.now() }); return; }
        if (p === '/v1/classroom/now') { worker.now.push(body.now); send(200, { ok: true, watch: worker.watch }); return; }
        if (p === '/v1/classroom/remote') { worker.remote.push(body); worker.stage = { ...worker.stage, rev: worker.stage.rev + 1, show: body.action === 'back' ? null : worker.stage.show }; send(200, { ok: true }); return; }
        if (p === '/v1/classroom/signal' && req.method === 'GET') { send(200, { signal: worker.offer, id: url.searchParams.get('id') }); return; }
        if (p === '/v1/classroom/signal' && req.method === 'POST') { worker.answers.push(body.signal); send(200, { ok: true }); return; }
        if (p.startsWith('/v1/classroom/files/')) { worker.fileReads.push(p); send(200, p.endsWith('0004') ? CLIP : PNG, p.endsWith('0004') ? 'video/webm' : 'image/png'); return; }
        send(404, { error: 'no' });
      });
      return;
    }
    if (url.pathname === '/lobby/') { res.writeHead(200, { 'content-type': 'text/html' }); res.end(LOBBY_STAND_IN); return; }
    if (url.pathname === '/lobby/shared/schedule.json') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(readFileSync(SCHEDULE)); return; }
    const rel = url.pathname.replace(/^\/classroom\//, '');
    const file = path.join(PUBLIC, rel === '' ? 'index.html' : rel);
    if (!url.pathname.startsWith('/classroom/') || !file.startsWith(PUBLIC) || !existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ executablePath: CHROMIUM, args: ['--mute-audio'] });
});
after(async () => { await browser?.close(); server?.close(); });

async function open(query, { pollMs = 150 } = {}) {
  resetWorker();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.addInitScript(({ api, session, pollMs: poll }) => {
    localStorage.setItem('awanaSyncSession.v1', session);
    window.classroomSyncBase = api;
    window.classroomStageTuning = { pollMs: poll, swoopMs: 300, reportVideoMs: 400 };
    window.__yt = { made: [], calls: [] };
    class Player {
      constructor(host, opts) {
        this.opts = opts; this.state = -1; this.volume = 100; this.muted = false; this.t = 0;
        window.__yt.made.push({ videoId: opts.videoId, host: opts.host, playerVars: opts.playerVars });
        window.__yt.player = this;
        setTimeout(() => { opts.events.onReady({ target: this }); }, 20);
      }
      playVideo() { window.__yt.calls.push('play'); this.state = 1; this.opts.events.onStateChange({ data: 1 }); }
      pauseVideo() { window.__yt.calls.push('pause'); this.state = 2; this.opts.events.onStateChange({ data: 2 }); }
      getPlayerState() { return this.state; }
      seekTo(s) { window.__yt.calls.push(`seek:${Math.round(s)}`); this.t = s; }
      getCurrentTime() { return this.t; }
      getDuration() { return 200; }
      getVolume() { return this.volume; }
      setVolume(v) { window.__yt.calls.push(`volume:${v}`); this.volume = v; }
      isMuted() { return this.muted; }
      mute() { this.muted = true; }
      unMute() { this.muted = false; }
      destroy() { window.__yt.calls.push('destroy'); }
      end() { this.state = 0; this.opts.events.onStateChange({ data: 0 }); }
    }
    window.classroomYouTube = { Player };
    // A stand-in WebRTC connection: it answers an offer and can be handed a stream.
    window.__rtc = { made: [] };
    window.RTCPeerConnection = class {
      constructor() { this.l = {}; this.iceGatheringState = 'complete'; this.closed = false; window.__rtc.made.push(this); }
      addEventListener(t, f) { (this.l[t] ||= []).push(f); }
      removeEventListener() {}
      async setRemoteDescription(d) { this.remote = d; }
      async createAnswer() { return { type: 'answer', sdp: 'v=0\r\nanswer' }; }
      async setLocalDescription(d) { this.localDescription = d; }
      close() { this.closed = true; }
      deliver() { for (const f of this.l.track || []) f({ streams: [new MediaStream()] }); }
    };
    window.__pdf = { rendered: [] };
    window.classroomPdfLib = {
      getDocument: () => ({ promise: (window.__pdf.gate || Promise.resolve()).then(() => ({ numPages: 3, destroy() { window.__pdf.destroyed = (window.__pdf.destroyed || 0) + 1; }, getPage: async (n) => ({ getViewport: ({ scale }) => ({ width: 600 * scale, height: 800 * scale }), render: () => { window.__pdf.rendered.push(n); return { promise: Promise.resolve() }; } }) })) }),
    };
  }, { api: `${base}/api`, session: SESSION, pollMs });
  await page.goto(`${base}/classroom/${query}`);
  return page;
}

const show = (button, at = Date.now(), page = 1) => { worker.stage = { ...worker.stage, rev: worker.stage.rev + 1, show: { button, at, page } }; };
const TEXT = { id: 'btext001', kind: 'text', title: 'Verse', heading: 'Memory verse', text: 'Love one another.\nJohn 13:34', look: 'page' };
const VIDEO = { id: 'bvideo01', kind: 'video', title: 'Sparky Song', youtube: 'dQw4w9WgXcQ', start: 5 };
const SCREEN = { id: 'bscreen001', kind: 'screen', title: 'Shared screen' };
const CLUB_NIGHT = '?now=2026-10-14T23:10:00Z'; // Sparks Large Group Time

describe('the Sparks remote on the classroom screen', { skip: SKIP }, () => {
  it('text goes up under the swoop, on the handbook page, and Back takes it down', async () => {
    const page = await open(CLUB_NIGHT);
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    show(TEXT);
    await page.waitForSelector('.cr-swoop.is-sweeping', { state: 'attached', timeout: 3000 });
    await page.waitForSelector('#show:not([hidden]) .cr-show-words');
    assert.equal(await page.textContent('.cr-show-words'), 'Love one another.\nJohn 13:34');
    assert.equal(await page.textContent('.cr-show-heading'), 'Memory verse');
    assert.equal(await page.evaluate(() => document.getElementById('show').classList.contains('cr-show--page')), true);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.show), 'text');
    // The words fill their page but stay on it.
    const fit = await page.evaluate(() => { const w = document.querySelector('.cr-show-words').getBoundingClientRect(); const p = document.querySelector('.cr-show-page').getBoundingClientRect(); return { inside: w.bottom <= p.bottom + 1 && w.right <= p.right + 1, size: parseFloat(getComputedStyle(document.querySelector('.cr-show-words')).fontSize) }; });
    assert.ok(fit.inside, 'the words stay on the page');
    assert.ok(fit.size > 40, `the words are big (${fit.size}px)`);
    worker.stage = { ...worker.stage, rev: worker.stage.rev + 1, show: null };
    await page.waitForSelector('#show', { state: 'hidden' });
    assert.equal(await page.evaluate(() => document.documentElement.dataset.show), undefined);
    await page.close();
  });

  it('the swoop covers the whole screen at the moment the change is made, wide or 4:3, up and Back', async () => {
    for (const [width, height] of [[1280, 720], [1024, 768], [1920, 1080]]) {
      const page = await open(CLUB_NIGHT);
      await page.setViewportSize({ width, height });
      await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
      // Each time the show layer goes up or comes down: is every edge of the screen under the sun?
      await page.evaluate(() => {
        window.__cover = [];
        const sun = document.querySelector('.cr-swoop-sun');
        new MutationObserver(() => {
          const back = sun.getScreenCTM().inverse();
          let bare = 0;
          for (let x = 0; x <= 20; x += 1) for (let y = 0; y <= 20; y += 1) {
            const at = new DOMPoint((x / 20) * innerWidth, (y / 20) * innerHeight).matrixTransform(back);
            if (!sun.isPointInFill(at)) bare += 1;
          }
          window.__cover.push({ bare, back: document.getElementById('swoop').classList.contains('is-back') });
        }).observe(document.getElementById('show'), { attributes: true, attributeFilter: ['hidden'] });
      });
      show(TEXT);
      await page.waitForFunction(() => window.__cover.length === 1);
      await page.waitForFunction(() => !document.querySelector('.cr-swoop.is-sweeping'));
      worker.stage = { ...worker.stage, rev: worker.stage.rev + 1, show: null };
      await page.waitForFunction(() => window.__cover.length === 2);
      assert.deepEqual(await page.evaluate(() => window.__cover), [{ bare: 0, back: false }, { bare: 0, back: true }], `${width}x${height}`);
      await page.waitForFunction(() => !document.querySelector('.cr-swoop.is-sweeping'));
      await page.close();
    }
  });

  // Owner 2026-11-29: Scripture on the classroom TV too, on the handbook page, a page at a time.
  it('Scripture goes up on the handbook page: the reference, small verse numbers, its pages stepped', async () => {
    const page = await open(CLUB_NIGHT);
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    const SC = { id: 'bscript001', kind: 'scripture', title: 'John 3:16-4:1 (ESV)', ref: 'John 3:16-4:1', version: 'ESV', label: 'John 3:16-4:1 (ESV)', pages: ['[16] For God so loved the world that He gave His one and only Son. [17] For God did not send His Son into the world to condemn the world.', '[36] Whoever believes in the Son has eternal life. [4:1] Now when Jesus learned that the Pharisees had heard 130 more.'] };
    show(SC);
    await page.waitForSelector('#show:not([hidden]) .cr-show-verse');
    assert.equal(await page.textContent('.cr-show-heading'), 'John 3:16-4:1 (ESV)');
    assert.deepEqual(await page.$$eval('.cr-show-verse .cr-vn', (n) => n.map((x) => x.textContent)), ['16', '17']);
    assert.equal(await page.textContent('.cr-show-count'), '1 of 2 · esv.org', 'the ESV names esv.org (Crossway)');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.show), 'scripture');
    const fit = await page.evaluate(() => { const w = document.querySelector('.cr-show-verse').getBoundingClientRect(); const p = document.querySelector('.cr-show-page').getBoundingClientRect(); return w.bottom <= p.bottom + 1 && w.right <= p.right + 1; });
    assert.ok(fit, 'the verses stay on the page');
    worker.stage = { ...worker.stage, rev: worker.stage.rev + 1, show: { ...worker.stage.show, page: 2 } };
    await page.waitForFunction(() => document.querySelector('.cr-show-count').textContent === '2 of 2 · esv.org');
    assert.deepEqual(await page.$$eval('.cr-show-verse .cr-vn', (n) => n.map((x) => x.textContent)), ['36', '4:1']);
    // A numeral in the words stays part of the words.
    assert.match(await page.textContent('.cr-show-verse'), /heard 130 more/);
    await page.screenshot({ path: process.env.CLASSROOM_SHOTS ? `${process.env.CLASSROOM_SHOTS}/scripture.png` : '/dev/null' }).catch(() => {});
    await page.close();
  });

  it('a Scripture passage keeps one letter size; a page turn fades only the words and ends on the page asked for last', async () => {
    const page = await open(CLUB_NIGHT);
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    const pages = ['[1] The LORD is my shepherd; I shall not want. '.repeat(12), '[2] He maketh me to lie down in green pastures. '.repeat(9), '[3] He restoreth my soul.'];
    const sc = { id: 'bscript002', kind: 'scripture', title: 'Psalm 23 (KJV)', ref: 'Psalms 23:1-3', version: 'KJV', label: 'Psalms 23:1-3 (KJV)', pages };
    const turn = (n) => { worker.stage = { ...worker.stage, rev: worker.stage.rev + 1, show: { ...worker.stage.show, page: n } }; };
    const at = () => page.evaluate(() => {
      const w = document.querySelector('.cr-show-verse');
      const p = document.querySelector('.cr-show-page');
      const top = (s) => Math.round(document.querySelector(s).getBoundingClientRect().top);
      return { size: w.style.getPropertyValue('--words-size'), heading: top('.cr-show-heading'), count: top('.cr-show-count'), words: top('.cr-show-verse'), fits: p.scrollHeight <= p.clientHeight + 1 };
    });
    show(sc);
    await page.waitForSelector('#show:not([hidden]) .cr-show-verse');
    await page.waitForFunction(() => !document.querySelector('.cr-swoop.is-sweeping'));
    const first = await at();
    assert.equal(first.fits, true);
    await page.evaluate(() => {
      window.__turns = [];
      new MutationObserver(() => { if (document.querySelector('.cr-verse-old')) window.__turns.push(document.querySelector('.cr-show').getAnimations({ subtree: true }).map((a) => a.animationName).sort().join()); }).observe(document.getElementById('show'), { childList: true, subtree: true });
    });
    turn(2);
    await page.waitForFunction(() => document.querySelector('.cr-show-count').textContent === '2 of 3');
    turn(3);
    await page.waitForFunction(() => document.querySelector('.cr-show-count').textContent === '3 of 3' && !document.querySelector('.cr-verse-old'));
    assert.match(await page.textContent('.cr-show-verse'), /^3He restoreth/);
    assert.deepEqual(await at(), first, 'one size, and nothing but the words changed');
    assert.ok((await page.evaluate(() => window.__turns)).every((names) => names === 'cr-fade,cr-out'), 'only the words move');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => !document.documentElement.classList.contains('cr-motion'));
    await page.evaluate(() => { window.__turns = []; });
    turn(2);
    await page.waitForFunction(() => document.querySelector('.cr-show-count').textContent === '2 of 3');
    assert.deepEqual(await page.evaluate(() => window.__turns), [], 'reduced motion: the page is simply there');
    await page.close();
  });

  it('YouTube that does not load says so, and the next press tries again', async () => {
    const page = await open(CLUB_NIGHT);
    let asked = 0;
    let blocked = true;
    await page.route('https://www.youtube.com/iframe_api*', (route) => {
      asked += 1;
      if (blocked) return route.abort();
      return route.fulfill({ contentType: 'text/javascript', body: 'window.YT = window.__standIn; window.onYouTubeIframeAPIReady();' });
    });
    await page.evaluate(() => { window.__standIn = window.classroomYouTube; window.classroomYouTube = undefined; window.classroomStageTuning.loadMs = 1500; });
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    const words = () => page.evaluate(() => document.getElementById('show').textContent);
    show(VIDEO);
    await page.waitForFunction(() => /could not be loaded/.test(document.getElementById('show').textContent));
    assert.equal(await words(), 'The video could not be loaded. Check the internet, then press it again.');
    assert.equal(await page.evaluate(() => document.querySelectorAll('script[src*="youtube"]').length), 0, 'the failed script is off the page');
    // The internet is back: the same button pressed again plays it, the words gone.
    blocked = false;
    show(VIDEO);
    await page.waitForFunction(() => window.__yt.calls.includes('play'));
    assert.equal(asked, 2);
    assert.equal(await words(), '');
    // A video YouTube will not play any more: said, and the words stay.
    await page.evaluate(() => window.__yt.player.opts.events.onError({ data: 100 }));
    assert.equal(await words(), 'YouTube will not play this video here. It may have been taken down.');
    await page.close();
  });

  it('YouTube whose second script fails is asked for afresh too', async () => {
    const page = await open(CLUB_NIGHT);
    // The same shape as YouTube's own iframe_api: it asks for its second script only while YT.loading is not set.
    await page.route('https://www.youtube.com/iframe_api*', (route) => route.fulfill({ contentType: 'text/javascript', body: `
      var YT; if (!window.YT) YT = { loading: 0, loaded: 0 };
      if (!YT.loading) { YT.loading = 1; (function () {
        window.onYTReady = function () { YT.loaded = 1; window.onYouTubeIframeAPIReady(); };
        var a = document.createElement('script'); a.id = 'www-widgetapi-script'; a.src = 'https://www.youtube.com/s/player/www-widgetapi.js';
        var b = document.getElementsByTagName('script')[0]; b.parentNode.insertBefore(a, b);
      })(); }` }));
    let asked = 0;
    let blocked = true;
    await page.route('**/www-widgetapi.js', (route) => {
      asked += 1;
      if (blocked) return route.abort();
      return route.fulfill({ contentType: 'text/javascript', body: 'window.YT.Player = window.__standIn.Player; window.onYTReady();' });
    });
    await page.evaluate(() => { window.__standIn = window.classroomYouTube; window.classroomYouTube = undefined; window.classroomStageTuning.loadMs = 1500; });
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    show(VIDEO);
    await page.waitForFunction(() => document.getElementById('show').textContent === 'The video could not be loaded. Check the internet, then press it again.');
    assert.equal(asked, 1);
    blocked = false;
    show(VIDEO);
    await page.waitForFunction(() => window.__yt.calls.includes('play'), null, { timeout: 8000 });
    assert.equal(asked, 2);
    assert.equal(await page.evaluate(() => document.getElementById('show').textContent), '');
    await page.close();
  });

  it('a script request that stalled is not joined again: the next press asks with a new address', async () => {
    const page = await open(CLUB_NIGHT);
    const urls = [];
    // Like the browser: the plain address is stuck for good, and asking for it again joins that.
    await page.route('https://www.youtube.com/iframe_api*', (route) => {
      const u = route.request().url();
      urls.push(u);
      if (u === 'https://www.youtube.com/iframe_api') return; // never answered
      return route.fulfill({ contentType: 'text/javascript', body: 'window.YT = window.__standIn; window.onYouTubeIframeAPIReady();' });
    });
    await page.evaluate(() => { window.__standIn = window.classroomYouTube; window.classroomYouTube = undefined; window.classroomStageTuning.loadMs = 1500; });
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    show(VIDEO);
    await page.waitForFunction(() => document.getElementById('show').textContent.startsWith('The video could not be loaded.'));
    show(VIDEO);
    await page.waitForFunction(() => window.__yt.calls.includes('play'), null, { timeout: 8000 });
    assert.deepEqual(urls, ['https://www.youtube.com/iframe_api', 'https://www.youtube.com/iframe_api?retry=1'], 'the first ask is plain, the retry is new');
    await page.close();
  });

  it('a PDF reader that stalled is asked for with a new address on the next press', async () => {
    const page = await open(CLUB_NIGHT);
    const urls = [];
    await page.route('**/pdf.min.js*', (route) => {
      urls.push(route.request().url());
      if (!/retry=/.test(route.request().url())) return; // never answered
      return route.fulfill({ contentType: 'text/javascript', body: 'window.pdfjsLib = window.__standIn;' });
    });
    await page.evaluate(() => { window.__standIn = window.classroomPdfLib; window.classroomPdfLib = undefined; window.pdfjsLib = undefined; window.classroomStageTuning.loadMs = 1500; });
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    const pdf = { id: 'bpdf00011', kind: 'pdf', title: 'Song sheet', file: 'fabcdefghijkl0005', type: 'application/pdf' };
    show(pdf);
    await page.waitForFunction(() => document.getElementById('show').textContent === 'The PDF could not be opened. Check the internet, then press it again.', null, { timeout: 8000 });
    show(pdf);
    await page.waitForFunction(() => document.getElementById('show').textContent === 'Loading the PDF…');
    for (let i = 0; i < 50 && urls.length < 2; i += 1) await new Promise((r) => setTimeout(r, 100));
    assert.equal(urls.length, 2);
    assert.ok(!/\?/.test(urls[0]) && /[?&]retry=1$/.test(urls[1]), 'plain first, new address after');
    await page.close();
  });

  it('a script that never answers is given up on, with loading words until then; a PDF says it is loading', async () => {
    const page = await open(CLUB_NIGHT);
    await page.route('https://www.youtube.com/iframe_api*', () => { /* never answered */ });
    await page.evaluate(() => { window.classroomYouTube = undefined; window.classroomStageTuning.loadMs = 1500; });
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    show(VIDEO);
    await page.waitForFunction(() => document.getElementById('show').textContent === 'Loading the video…');
    await page.waitForFunction(() => document.getElementById('show').textContent.startsWith('The video could not be loaded.'));
    // The PDF reader held back: the words, then the page and no words.
    await page.evaluate(() => {
      const real = window.classroomPdfLib;
      window.classroomPdfLib = { getDocument: (o) => ({ promise: new Promise((ok) => { window.__openPdf = ok; }).then(() => real.getDocument(o).promise) }) };
    });
    show({ id: 'bpdf00009', kind: 'pdf', title: 'Song sheet', file: 'fabcdefghijkl0005', type: 'application/pdf' });
    await page.waitForFunction(() => document.getElementById('show').textContent === 'Loading the PDF…' && window.__openPdf);
    await page.evaluate(() => window.__openPdf());
    await page.waitForSelector('.cr-show-pdf');
    assert.equal(await page.evaluate(() => document.getElementById('show').textContent), '');
    await page.close();
  });

  it('a PDF reader whose second half never answers is given up on, and asked for again at the next press', async () => {
    const page = await open(CLUB_NIGHT);
    let asked = 0;
    await page.route('**/pdf.worker.min.js*', () => { asked += 1; /* never answered */ });
    await page.evaluate(() => { window.classroomPdfLib = undefined; window.pdfjsLib = { GlobalWorkerOptions: {} }; window.classroomStageTuning.loadMs = 1500; });
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    const pdf = { id: 'bpdf00010', kind: 'pdf', title: 'Song sheet', file: 'fabcdefghijkl0005', type: 'application/pdf' };
    const gaveUp = () => page.waitForFunction(() => document.getElementById('show').textContent === 'The PDF could not be opened. Check the internet, then press it again.', null, { timeout: 8000 });
    show(pdf);
    await page.waitForFunction(() => document.getElementById('show').textContent === 'Loading the PDF…');
    await gaveUp();
    show(pdf);
    await page.waitForFunction(() => document.getElementById('show').textContent === 'Loading the PDF…');
    await gaveUp();
    assert.equal(asked, 2);
    // The file itself did not come over: the same advice.
    await page.route('**/v1/classroom/files/**', (route) => route.abort());
    show(pdf);
    await page.waitForFunction(() => document.getElementById('show').textContent === 'The PDF could not be loaded. Check the internet, then press it again.');
    await page.close();
  });

  it('a video plays in the privacy-enhanced player; commands run once; no welcome over it; it ends back to the schedule', async () => {
    const page = await open(CLUB_NIGHT);
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    // A command from before the page loaded is never run.
    worker.stage = { ...worker.stage, cmds: [{ id: 'old1', action: 'video', data: { op: 'pause' }, at: Date.now() - 60000 }] };
    show(VIDEO);
    await page.waitForFunction(() => window.__yt.made.length === 1 && window.__yt.calls.includes('play'));
    const made = await page.evaluate(() => window.__yt.made[0]);
    assert.equal(made.videoId, 'dQw4w9WgXcQ');
    assert.equal(made.host, 'https://www.youtube-nocookie.com');
    assert.equal(made.playerVars.rel, 0);
    assert.equal(made.playerVars.controls, 0);
    assert.equal(made.playerVars.start, 5);
    worker.stage = { ...worker.stage, rev: worker.stage.rev + 1, cmds: [...worker.stage.cmds, { id: 'c1', action: 'video', data: { op: 'toggle' }, at: Date.now() }, { id: 'c2', action: 'video', data: { op: 'volume', step: -1 }, at: Date.now() }] };
    await page.waitForFunction(() => window.__yt.calls.includes('pause') && window.__yt.calls.includes('volume:90'));
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => window.__yt.calls.filter((c) => c === 'pause').length), 1, 'each command once');
    // A Sparks child checks in during the video: no ding, no card.
    const frame = page.frame({ url: /\/lobby\/\?club=sparks/ });
    await frame.evaluate((m) => window.postMessage({ post: m }, location.origin), { type: 'awana-display:checkin', id: 'm1', firstName: 'Micah', club: 'Sparks' });
    await page.waitForTimeout(300);
    assert.equal(await page.isHidden('#welcome-sparks'), true);
    // The report says what is playing.
    await page.waitForFunction(() => true);
    assert.ok(worker.now.some((n) => n.view === 'video' && n.button === 'bvideo01' && n.video && n.video.d === 200));
    // It ends: the TV tells the service, and the schedule comes back.
    await page.evaluate(() => window.__yt.player.end());
    await page.waitForSelector('#show', { state: 'hidden' });
    assert.deepEqual(worker.remote.at(-1), { action: 'back' });
    await page.close();
  });

  it('an uploaded video plays in a <video>, takes the video presses, reports, and ends back to the schedule', async () => {
    const page = await open(CLUB_NIGHT);
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    show({ id: 'bclip0001', kind: 'clip', title: 'Skit', file: 'fabcdefghijkl0004', type: 'video/webm' });
    await page.waitForSelector('#show:not([hidden]) video.cr-show-screen');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.show), 'clip');
    assert.match(await page.getAttribute('video.cr-show-screen', 'src'), /^blob:/);
    assert.ok(worker.fileReads.some((p) => p.endsWith('fabcdefghijkl0004')), 'read with the session');
    assert.equal(await page.evaluate(() => document.querySelector('video.cr-show-screen').playsInline), true);
    // The video presses reach the clip.
    worker.stage = { ...worker.stage, rev: worker.stage.rev + 1, cmds: [
      { id: 'k1', action: 'video', data: { op: 'volume', step: -1 }, at: Date.now() },
      { id: 'k2', action: 'video', data: { op: 'mute' }, at: Date.now() },
    ] };
    await page.waitForFunction(() => { const v = document.querySelector('video.cr-show-screen'); return v.muted && Math.round(v.volume * 100) === 90; });
    worker.stage = { ...worker.stage, rev: worker.stage.rev + 1, cmds: [...worker.stage.cmds, { id: 'k3', action: 'video', data: { op: 'unmute' }, at: Date.now() }] };
    await page.waitForFunction(() => !document.querySelector('video.cr-show-screen').muted);
    // The report says what is on, as for a YouTube video.
    await page.waitForFunction(() => true);
    await new Promise((r) => setTimeout(r, 600));
    assert.ok(worker.now.some((n) => n.view === 'clip' && n.button === 'bclip0001' && n.video && n.video.volume === 90 && n.video.muted === false), JSON.stringify(worker.now.slice(-2)));
    // It ends: the TV tells the service, and the schedule comes back.
    await page.evaluate(() => document.querySelector('video.cr-show-screen').dispatchEvent(new Event('ended')));
    await page.waitForSelector('#show', { state: 'hidden' });
    assert.deepEqual(worker.remote.at(-1), { action: 'back' });
    await page.close();
  });

  it('a picture is read from the service with the sign-in; a PDF turns its pages', async () => {
    const page = await open(CLUB_NIGHT);
    show({ id: 'bimg0001', kind: 'image', title: 'Map', file: 'fabcdefghijkl0001', type: 'image/png' });
    await page.waitForSelector('#show:not([hidden]) img.cr-show-img');
    assert.match(await page.getAttribute('img.cr-show-img', 'src'), /^blob:/);
    await page.waitForFunction(() => document.querySelector('img.cr-show-img').naturalWidth > 0);
    show({ id: 'bpdf0001', kind: 'pdf', title: 'Handbook', file: 'fabcdefghijkl0002', type: 'application/pdf' });
    await page.waitForSelector('#show:not([hidden]) canvas.cr-show-pdf');
    await page.waitForFunction(() => window.__pdf.rendered.includes(1));
    worker.stage = { ...worker.stage, rev: worker.stage.rev + 1, show: { ...worker.stage.show, page: 3 } };
    await page.waitForFunction(() => window.__pdf.rendered.includes(3));
    await page.waitForFunction(() => true);
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(worker.now.some((n) => n.view === 'pdf' && n.page === 3 && n.pages === 3), JSON.stringify(worker.now.slice(-3)));
    await page.close();
  });

  it('a PDF that finishes loading after the show changed is dropped, and the old one is let go', async () => {
    const page = await open(CLUB_NIGHT);
    await page.evaluate(() => { window.__pdf.gate = new Promise((r) => { window.__pdf.release = r; }); });
    show({ id: 'bpdf0002', kind: 'pdf', title: 'Slow', file: 'fabcdefghijkl0003', type: 'application/pdf' });
    await page.waitForSelector('#show:not([hidden]) .cr-show--pdf, #show.cr-show--pdf');
    show(TEXT);
    await page.waitForSelector('#show:not([hidden]) .cr-show-text, #show:not([hidden])');
    await page.waitForFunction(() => !document.querySelector('#show.cr-show--pdf'));
    await page.evaluate(() => window.__pdf.release());
    await page.waitForTimeout(400);
    assert.equal(await page.locator('canvas.cr-show-pdf').count(), 0);
    assert.deepEqual(await page.evaluate(() => window.__pdf.rendered), []);
    assert.equal(await page.evaluate(() => window.__pdf.destroyed || 0), 1);
    await page.close();
  });

  it('a /settings preview shows its look for its minute on a night with no club', async () => {
    const page = await open('?now=2026-10-13T16:00:00Z'); // a Tuesday noon
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'off');
    // Off the club evening the page reads nothing by itself (owner 2026-11-03)...
    await page.waitForTimeout(400);
    const reads = worker.reads;
    await page.waitForTimeout(600);
    assert.equal(worker.reads, reads, 'no backup reads on a Tuesday');
    // ...the Worker's doorbell for the preview (classroom.js press rings) brings it.
    worker.stage = { ...worker.stage, rev: 1, preview: { look: 'cubbies', until: Date.now() + 3000 } };
    const frame = page.frame({ url: /\/lobby\/\?club=sparks/ });
    await frame.evaluate(() => window.postMessage({ post: { type: 'awana-display:sync-doorbell', what: 'classroom', rev: 1 } }, location.origin));
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'cubbies');
    assert.equal(await page.isVisible('#cubbies'), true);
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'off', null, { timeout: 8000 });
    await page.close();
  });

  it('the Sparks screen goes up and comes off under the swoop, whole; a fast press then Back never shows it', async () => {
    const page = await open('?now=2026-10-14T23:40:00Z'); // the Sparks lobby
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'lobby');
    await page.evaluate(() => {
      window.__phases = [];
      const swoop = document.getElementById('swoop');
      new MutationObserver(() => {
        const phase = document.documentElement.dataset.phase;
        if (window.__phases.at(-1)?.phase === phase) return;
        const sparks = document.getElementById('sparks');
        window.__phases.push({ phase, under: swoop.classList.contains('is-sweeping'), parting: swoop.classList.contains('is-parting'), back: swoop.classList.contains('is-back'), arriving: sparks.classList.contains('is-arriving') });
      }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-phase'] });
    });
    const hold = (on) => { worker.stage = { ...worker.stage, rev: worker.stage.rev + 1, preview: on ? { look: 'sparks', until: Date.now() + 60000, held: true } : null }; };
    hold(true);
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    // The whole card is there under the band: nothing of it flies in afterwards.
    assert.equal(await page.isVisible('#sparks .cr-headline'), true);
    await page.waitForFunction(() => !document.querySelector('.cr-swoop.is-sweeping'));
    hold(false);
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'lobby');
    assert.deepEqual(await page.evaluate(() => window.__phases), [
      { phase: 'sparks', under: true, parting: false, back: false, arriving: false },
      { phase: 'lobby', under: true, parting: false, back: true, arriving: false },
    ]);
    await page.waitForFunction(() => !document.querySelector('.cr-swoop.is-sweeping'));
    // Taken off while the band is still coming in: what it uncovers is the lobby.
    await page.evaluate(() => { window.classroomStageTuning.swoopMs = 900; });
    hold(true);
    await page.waitForSelector('.cr-swoop.is-sweeping', { state: 'attached' });
    hold(false);
    await page.waitForFunction(() => !document.querySelector('.cr-swoop.is-sweeping'));
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.phase), 'lobby');
    assert.equal(await page.evaluate(() => window.__phases.length), 2, 'the Sparks screen was never shown');
    // From a button straight to the Sparks screen: one sweep, not two.
    show(TEXT);
    await page.waitForSelector('#show:not([hidden]) .cr-show-words');
    await page.waitForFunction(() => !document.querySelector('.cr-swoop.is-sweeping'));
    await page.evaluate(() => { window.__sweeps = 0; const s = document.getElementById('swoop'); let on = false; new MutationObserver(() => { const now = s.classList.contains('is-sweeping'); if (now && !on) window.__sweeps += 1; on = now; }).observe(s, { attributes: true }); });
    worker.stage = { ...worker.stage, rev: worker.stage.rev + 1, show: null, preview: { look: 'sparks', until: Date.now() + 60000, held: true } };
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks' && document.getElementById('show').hidden);
    await page.waitForFunction(() => !document.querySelector('.cr-swoop.is-sweeping'));
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => window.__sweeps), 1);
    await page.close();
  });

  it('with reduced motion the Sparks screen is simply there', async () => {
    const page = await open('?now=2026-10-14T23:40:00Z');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'lobby' && !document.documentElement.classList.contains('cr-motion'));
    await page.evaluate(() => { window.__swept = false; const s = document.getElementById('swoop'); new MutationObserver(() => { window.__swept = window.__swept || s.classList.contains('is-sweeping'); }).observe(s, { attributes: true }); });
    worker.stage = { ...worker.stage, rev: worker.stage.rev + 1, preview: { look: 'sparks', until: Date.now() + 60000, held: true } };
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    assert.equal(await page.evaluate(() => window.__swept), false);
    await page.close();
  });

  it('the lobby frame\'s doorbell makes it read at once; a stranger\'s message does nothing; Sparky flies', async () => {
    const page = await open(CLUB_NIGHT, { pollMs: 60000 });
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    await page.waitForTimeout(200);
    const reads = worker.reads;
    await page.evaluate(() => window.postMessage({ type: 'awana-display:sync-doorbell', what: 'classroom', rev: 1 }, location.origin));
    await page.waitForTimeout(300);
    assert.equal(worker.reads, reads, 'not from the page itself');
    worker.stage = { ...worker.stage, rev: 2, cmds: [{ id: 's1', action: 'sparky', at: Date.now() }] };
    const frame = page.frame({ url: /\/lobby\/\?club=sparks/ });
    await frame.evaluate(() => window.postMessage({ post: { type: 'awana-display:sync-doorbell', what: 'classroom', rev: 2 } }, location.origin));
    await page.waitForFunction(() => document.getElementById('sparky-fly').classList.contains('is-flying'), null, { timeout: 2000 });
    assert.ok(worker.reads > reads);
    await page.close();
  });

  // Owner 2026-11-08: "Screen sharing would be super cool."
  it('a shared screen: answers the offer once, shows the stream, no welcome over it, and Back lets it go', async () => {
    const page = await open(CLUB_NIGHT);
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    show(SCREEN);
    await page.waitForSelector('#show:not([hidden]) .cr-show-screen', { state: 'attached' });
    assert.equal(await page.locator('#show .cr-show-missing').textContent(), 'Waiting for the shared screen…');
    worker.offer = { type: 'offer', id: SCREEN.id, sdp: 'v=0\r\noffer' };
    await page.waitForFunction(() => window.__rtc.made.length === 1);
    await page.waitForTimeout(700); // several more reads and retries: still one answer
    assert.deepEqual(worker.answers, [{ type: 'answer', id: SCREEN.id, sdp: 'v=0\r\nanswer' }]);
    assert.equal(await page.evaluate(() => window.__rtc.made[0].remote.sdp), 'v=0\r\noffer');
    await page.evaluate(() => window.__rtc.made[0].deliver());
    await page.waitForSelector('#show video.cr-show-screen:not([hidden])');
    assert.equal(await page.evaluate(() => document.querySelector('.cr-show-screen').srcObject instanceof MediaStream), true);
    // It reports as a shared screen, and a welcome never lands over it.
    const frame = page.frame({ url: /\/lobby\/\?club=sparks/ });
    await frame.evaluate((m) => window.postMessage({ post: m }, location.origin), { type: 'awana-display:checkin', id: 'm1', firstName: 'Micah', club: 'Sparks' });
    await page.waitForTimeout(500);
    assert.equal(await page.isHidden('#welcome-sparks'), true);
    assert.equal(worker.now.at(-1).view, 'screen');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.show), 'screen');
    // The pen button is still there to black it out.
    assert.equal(await page.isHidden('#pen-btn'), false);
    // Back: the connection closes and the video goes.
    worker.stage = { ...worker.stage, rev: worker.stage.rev + 1, show: null };
    await page.waitForFunction(() => window.__rtc.made[0].closed === true);
    await page.waitForSelector('.cr-show-screen', { state: 'detached' });
    await page.close();
  });

  it('a lifted pen over a video just draws on it; the pen button blacks it out and pauses the video; a new button takes the board down', async () => {
    const page = await open(CLUB_NIGHT);
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    show(VIDEO);
    await page.waitForFunction(() => window.__yt.calls.includes('play'));
    await page.evaluate(() => window.dispatchEvent(new Event('awana:pen-lifted')));
    await page.waitForTimeout(400);
    assert.equal(await page.isHidden('#board'), true);
    assert.equal(await page.evaluate(() => window.__yt.calls.includes('pause')), false);
    await page.click('#pen-btn');
    await page.waitForSelector('#board:not([hidden])');
    assert.ok(await page.evaluate(() => window.__yt.calls.includes('pause')));
    const top = await page.evaluate(() => document.elementFromPoint(640, 360).closest('#board') !== null);
    assert.equal(top, true);
    show(TEXT);
    await page.waitForSelector('#board', { state: 'hidden', timeout: 3000 });
    await page.waitForSelector('#show:not([hidden]) .cr-show-words');
    await page.close();
  });

  // Owner 2026-10-19: "If someone's on a black screen with drawing, that
  // should still transition to opening. Really the only thing that should
  // stop the opening from playing properly is a video."
  it('the opening ceremony goes over the remote\'s text and the black board, never over a playing video', async () => {
    const word = (up) => ({ type: 'awana-display:ceremony-mirror', up });
    const mirrorUp = (page) => page.evaluate(() => document.documentElement.classList.contains('cr-mirror'));
    const page = await open(CLUB_NIGHT);
    await page.waitForFunction(() => document.documentElement.dataset.phase === 'sparks');
    const frame = page.frame({ url: /\/lobby\/\?club=sparks/ });
    const say = (up) => frame.evaluate((m) => window.postMessage({ post: m }, location.origin), word(up));
    // Text from the remote, then the pen button's black board over it.
    show(TEXT);
    await page.waitForSelector('#show:not([hidden]) .cr-show-words');
    await page.click('#pen-btn');
    await page.waitForSelector('#board:not([hidden])');
    await say(true);
    await page.waitForFunction(() => document.documentElement.classList.contains('cr-mirror'), null, { timeout: 3000 });
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('lobby')).zIndex), '20');
    await say(false);
    await page.waitForFunction(() => !document.documentElement.classList.contains('cr-mirror'));
    assert.equal(await page.isHidden('#board'), false, 'the board and its drawing are still there');
    // A playing video: the opening stays off it; paused, it covers it.
    show(VIDEO);
    await page.waitForFunction(() => window.__yt.calls.includes('play'));
    await say(true);
    await page.waitForTimeout(1300);
    assert.equal(await mirrorUp(page), false, 'the video plays on');
    await page.evaluate(() => window.__yt.player.pauseVideo());
    await page.waitForFunction(() => document.documentElement.classList.contains('cr-mirror'), null, { timeout: 3000 });
    await page.evaluate(() => window.__yt.player.playVideo());
    await page.waitForFunction(() => !document.documentElement.classList.contains('cr-mirror'), null, { timeout: 3000 });
    await page.close();
  });
});
