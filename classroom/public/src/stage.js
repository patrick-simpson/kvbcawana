// The Sparks remote's half of the classroom screen (owner 2026-10-18;
// worker/src/routes.md 10.13). The remote (../remote/) presses a button; the
// sync Worker keeps the STAGE (what this screen should show); this module
// reads it, sweeps the handbook's arcs across the screen and shows the video,
// picture, PDF page or text underneath, until someone presses Back (the
// remote wins over the schedule, owner). A /settings preview of one look
// (stage.preview) is handed to app.js, which shows that look for its minute.
//
// - Signed in through the embedded lobby's sign-in (the shared slot
//   awanaSyncSession.v1, same origin); not signed in = nothing here runs.
// - Reads GET /v1/classroom/stage when the embedded lobby passes the doorbell
//   up (`awana-display:sync-doorbell`, what 'classroom', checked: its own
//   frame, its own origin) and every POLL_MS as the fallback.
// - Momentary commands (a video's pause, seek, volume; Sparky's flight) are
//   run once by id; ones from before this page loaded are not.
// - Reports what it shows (POST /v1/classroom/now) only while a remote
//   watches (the Worker's `watch`): on a change, and every 10 s in a video.
// - YouTube: the privacy-enhanced player (youtube-nocookie.com) through
//   YouTube's own IFrame API, no controls, no related videos. Its ads are
//   YouTube's (owner accepted). Pictures and PDFs come from the Worker (it
//   copied every link), read with the session into a blob URL; PDFs are drawn
//   by pdf.js (cdnjs, loaded the first time a PDF shows).
// - A shared screen (owner 2026-11-08: "Screen sharing would be super cool"):
//   the remote's laptop offers its screen through the Worker
//   (/v1/classroom/signal, memory only); this page fetches the offer, answers it
//   ONCE (shared/screenShare.js answerShare) and shows the stream full screen in
//   a <video>. The picture goes laptop to TV over the church network, not
//   through the Worker. Back, or another button, closes the connection.

const SESSION_KEY = 'awanaSyncSession.v1';
const SESSION_RE = /^v1\.\d+\.\d+\.[A-Za-z0-9_-]{20,}$/;
export const DOORBELL_MESSAGE = 'awana-display:sync-doorbell';
const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
// Fingerprints of the exact files (subresource integrity, owner 2026-11-09: refuse an
// altered copy if the CDN were ever tampered with). Checked against cdnjs's own
// published sha512s; change them together with the version above.
const PDFJS_SRI = 'sha512-q+4liFwdPC/bNdhUpZx6aXDx/h77yEQtn4I1slHydcbZK34nLaR3cAeYSJshoxIOq3mjEf7xJE8YWIUHMn+oCQ==';
const PDFJS_WORKER_SRI = 'sha512-BbrZ76UNZq5BhH7LL7pn9A4TKQpQeNCHOo65/akfelcIBbcVvYWOFQKPXIrykE3qZxYjmDX573oa4Ywsc7rpTw==';
/** pdf.js's worker, fetched with its fingerprint and handed over as a blob (a Worker cannot check one).
    It gets `loadMs` to come over whole, like the scripts. */
async function pdfWorkerUrl() {
  const res = await fetch(fresh(`${PDFJS}pdf.worker.min.js`), { integrity: PDFJS_WORKER_SRI, mode: 'cors', credentials: 'omit', signal: AbortSignal.timeout ? AbortSignal.timeout(tuning().loadMs) : undefined });
  if (!res.ok) throw new Error('pdf.js worker');
  return URL.createObjectURL(new Blob([await res.text()], { type: 'text/javascript' }));
}
const YT_API = 'https://www.youtube.com/iframe_api';
/** A web address for a script or file this page asks another site for. The first ask is the plain
    address; each later ask (the one before it failed, or never answered) gets a harmless `retry=N`
    on the end. A request that stalled is still waiting inside the browser, and the same address
    would join it, so a press after the internet came back would fail the same way (2026-12-22).
    Both cdnjs and YouTube ignore the extra word; the fingerprints are of the file, not its address. */
const asked = new Map();
function fresh(url) {
  const n = (asked.get(url) || 0) + 1;
  asked.set(url, n);
  return n === 1 ? url : `${url}${url.includes('?') ? '&' : '?'}retry=${n - 1}`;
}
// pollMs: the doorbell (passed up by the embedded lobby) brings a press at once;
// the poll is only its safety net, and keeps the remote's "the TV is on" (the
// Worker's CLASSROOM_ONLINE_MS, 45 s) true. Every 5 s around the clock was most of
// the account's free daily requests (2026-11-03), so 30 s.
const TUNING = { pollMs: 30000, reportVideoMs: 10000, swoopMs: 900,  timeoutMs: 8000, loadMs: 10000, offerMs: 1500, offerWaitMs: 60000 };
const V = new URL(import.meta.url).search; // the build stamp, carried to the modules this loads
const tuning = () => Object.assign({}, TUNING, window.classroomStageTuning || {});

/**
 * @param {{
 *   rules: any, root: HTMLElement, frame: HTMLIFrameElement | null, motionOk: () => boolean,
 *   screen: () => { phase: string, board: boolean }, onChange: () => void, onShow: () => void,
 *   onLook: () => void,
 * }} deps
 */
export async function createStage(deps) {
  const R = deps.rules;
  const isPlayable = (kind) => R.CLASSROOM_PLAYABLE_KINDS.includes(kind);
  const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));
  const layer = $('show');
  const swoop = $('swoop');
  const loadedAt = Date.now();
  let base = '';
  let stage = R.sanitizeStage(null);
  let skew = 0; // server clock minus ours
  let watch = false;
  let showKey = ''; // which show is drawn (button id + when it went up)
  let shownPage = 0;
  let pdfDoc = null; // { file, doc }
  let showGen = 0; // bumped by clear(): a PDF still loading for an earlier show is stale
  let pdfPages = 0;
  let player = null; // the YouTube player
  let playerReady = false;
  let media = null; // the playing video's controls, YouTube's or a clip's (see ytMedia / clipMedia)
  let blobUrl = '';
  let share = null; // the shared screen on show: { id, pc, video, answered, timer, until }
  let lastReport = '';
  let reportTimer = 0;
  let busy = Promise.resolve();
  let drawnLook = ''; // the preview or held look on the screen; it changes only under the swoop
  let changing = 0; // sweeps waiting or running
  const ran = new Set();

  const session = () => {
    let s = '';
    try { s = (localStorage.getItem(SESSION_KEY) || '').trim(); } catch { /* none */ }
    return SESSION_RE.test(s) ? s : '';
  };

  async function request(path, opts = {}) {
    const s = session();
    if (!base || !s) return { ok: false, status: 0, body: null };
    try {
      const res = await fetch(base + path, {
        method: opts.method || 'GET',
        headers: { Authorization: `Bearer ${s}`, ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
        cache: 'no-store',
        signal: AbortSignal.timeout ? AbortSignal.timeout(tuning().timeoutMs) : undefined,
      });
      if (opts.raw) return { ok: res.ok, status: res.status, res };
      return { ok: res.ok, status: res.status, body: await res.json().catch(() => null) };
    } catch { return { ok: false, status: 0, body: null }; }
  }

  /* ── The service's address: the site's shared/sync.json ── */
  try {
    if (typeof window.classroomSyncBase === 'string') base = window.classroomSyncBase;
    else {
      const r = await fetch(new URL('../lobby/shared/sync.json', window.location.href).href, { cache: 'no-store' });
      const d = r.ok ? await r.json() : null;
      const url = d && typeof d.url === 'string' ? d.url.trim().replace(/\/+$/, '') : '';
      if (/^https:\/\/[^\s?#]+$/.test(url)) base = url;
    }
  } catch { /* no service: nothing here runs */ }

  /* ── Reading the stage ── */
  async function read() {
    const r = await request('/v1/classroom/stage');
    if (!r.ok || !r.body) return;
    if (typeof r.body.serverNow === 'number') skew = r.body.serverNow - Date.now();
    watch = r.body.watch === true;
    apply(R.sanitizeStage(r.body.stage));
  }
  const serverNow = () => Date.now() + skew;

  function apply(next) {
    stage = next;
    const key = next.show ? `${next.show.button.id}@${next.show.at}` : '';
    if (key !== showKey) {
      const was = showKey;
      showKey = key;
      queue(() => change(next.show, Boolean(was)));
    } else if (next.show && next.show.button.kind === 'screen') {
      wantOffer(); // a doorbell or a read: the offer may have come since
    } else if (next.show && next.show.button.kind === 'pdf' && next.show.page !== shownPage) {
      busy = busy.then(() => drawPdfPage(next.show.page, true)).catch(() => {});
    } else if (next.show && next.show.button.kind === 'scripture' && next.show.page !== shownPage) {
      drawScripturePage(next.show.button, next.show.page);
    }
    for (const c of next.cmds) {
      if (ran.has(c.id)) continue;
      ran.add(c.id);
      // A command from before this page loaded (a reload) is not run again.
      if (c.at - skew < loadedAt - 1000) continue;
      if (c.action === 'sparky') sparky();
      if (c.action === 'video') videoCmd(c.data);
    }
    deps.onChange();
    report();
  }

  /** One change at a time, in the order they were asked for. */
  function queue(work) {
    changing += 1;
    busy = busy.then(work).catch(() => {}).then(() => { changing -= 1; });
  }

  /* ── A look (the Sparks screen tile, a /settings preview) goes up and comes down
     under the swoop too (2026-12-22). app.js reads previewLook() on its clock, which
     stays what is DRAWN until the band covers the screen; it calls this each tick, as
     a look also ends by the time alone. ── */
  function syncLook() {
    if (changing || wantedLook() === drawnLook) return;
    // Nobody would see it: under a button's picture, or a /settings minute under the black board.
    const covered = Boolean(stage.show) || (deps.screen().board && !(stage.preview && stage.preview.held));
    if (covered) { takeLook(); return; }
    queue(async () => {
      if (wantedLook() === drawnLook) return; // pressed and taken off again before it began
      await sweep(takeLook, !wantedLook());
    });
  }
  /** Draws the look wanted NOW (a press may have changed it while the band came in). */
  function takeLook() {
    const next = wantedLook();
    if (next === drawnLook) return;
    drawnLook = next;
    // The Sparks screen from the remote takes the black board down, as any button does.
    if (next && stage.preview && stage.preview.held) deps.onShow();
    deps.onLook();
  }

  /* ── The handbook swoop: yellow and teal arcs sweep across; the change happens under them ── */
  // In two halves (style.css .cr-swoop): the band comes in and stops covering the
  // whole screen; the change is made and painted; then it goes on across. However
  // slow the computer, the change is never seen.
  async function sweep(swap, back) {
    if (!deps.motionOk()) { swap(); return; }
    const half = tuning().swoopMs / 2;
    swoop.classList.remove('is-sweeping', 'is-parting', 'is-back');
    void swoop.offsetWidth;
    swoop.style.setProperty('--swoop-ms', `${half * 2}ms`);
    swoop.classList.toggle('is-back', Boolean(back));
    swoop.classList.add('is-sweeping');
    try {
      await bandDone(half);
      try { swap(); } finally { await painted(); }
      swoop.classList.add('is-parting');
      await bandDone(half);
    } finally {
      swoop.classList.remove('is-sweeping', 'is-parting', 'is-back');
    }
  }
  /** The band's half has run (its own word; a window nobody can see gives none, so never longer than half a second over). */
  function bandDone(ms) {
    const band = /** @type {Element} */ (swoop.firstElementChild);
    return new Promise((done) => {
      const end = () => { clearTimeout(timer); band.removeEventListener('animationend', end); done(null); };
      const timer = setTimeout(end, ms + 500);
      band.addEventListener('animationend', end);
    });
  }
  /** What was just drawn is on the screen (two frames; a hidden window draws none). */
  function painted() {
    return new Promise((done) => {
      const timer = setTimeout(done, 200, null);
      requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(timer); done(null); }));
    });
  }

  async function change(show) {
    // Fetch first (a picture or a PDF), so the sweep uncovers it whole.
    let prepared = null;
    if (show && (show.button.kind === 'image' || show.button.kind === 'pdf')) prepared = await fetchFile(show.button.file);
    // Words are measured in their own letters, never in a stand-in while those load.
    if (show && (show.button.kind === 'text' || show.button.kind === 'scripture')) await lettersReady();
    if (show && showKey !== `${show.button.id}@${show.at}`) return; // replaced while fetching
    await sweep(() => {
      takeLook(); // a button and the Sparks screen change places in one sweep
      clear();
      if (!show) { layer.hidden = true; root().removeAttribute('data-show'); deps.onShow(); return; }
      layer.hidden = false;
      root().dataset.show = show.button.kind;
      deps.onShow();
      const b = show.button;
      if (b.kind === 'video') playVideo(b);
      else if (b.kind === 'clip') playClip(b);
      else if (b.kind === 'text') drawText(b);
      else if (b.kind === 'scripture') drawScripture(b, show.page);
      else if (b.kind === 'image') drawImage(prepared);
      else if (b.kind === 'pdf') { shownPage = 0; openPdf(b.file, prepared, show.page); }
      else if (b.kind === 'screen') openShare(b);
    }, !show && !wantedLook());
  }
  const root = () => deps.root;
  /** The page's letters are in, or two seconds are up. */
  function lettersReady() {
    const css = getComputedStyle(deps.root);
    const want = ['--cr-body', '--cr-shout', '--cr-label'].map((v) => css.getPropertyValue(v).trim()).filter(Boolean);
    const loads = want.map((family, i) => document.fonts.load(`${i ? 400 : 600} 40px ${family}`).catch(() => null));
    return Promise.race([Promise.all(loads), new Promise((done) => { setTimeout(done, 2000, null); })]);
  }

  function clear() {
    endShare();
    if (player) { try { player.destroy(); } catch { /* gone */ } }
    player = null;
    playerReady = false;
    if (media) { try { media.destroy(); } catch { /* gone */ } }
    media = null;
    layer.replaceChildren();
    layer.className = 'cr-layer cr-show';
    if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = ''; }
    pdfPages = 0;
    shownPage = 0;
    showGen += 1;
    if (pdfDoc) { const old = pdfDoc.doc; pdfDoc = null; try { old.destroy(); } catch { /* gone */ } }
  }

  async function fetchFile(file) {
    const r = await request(`/v1/classroom/files/${encodeURIComponent(file)}`, { raw: true });
    if (!r.ok) return null;
    try { return await r.res.blob(); } catch { return null; }
  }

  /* ── Text: the handbook page or the black board, as big as fits ── */
  function drawText(b) {
    layer.classList.add(b.look === 'board' ? 'cr-show--board' : 'cr-show--page');
    const page = document.createElement('div');
    page.className = 'cr-show-page';
    if (b.heading) {
      const h = document.createElement('p');
      h.className = 'cr-show-heading';
      h.textContent = b.heading;
      page.append(h);
    }
    const words = document.createElement('p');
    words.className = 'cr-show-words';
    words.textContent = b.text;
    page.append(words);
    layer.append(page);
    if (b.look !== 'board') {
      const badge = document.createElement('div');
      badge.className = 'cr-show-badge';
      badge.setAttribute('aria-hidden', 'true');
      const mark = document.createElement('img');
      mark.src = 'brand/logos/sparks-color.svg';
      mark.alt = '';
      badge.append(mark);
      layer.append(badge);
    }
    fitText(words, page);
  }

  /* ── Scripture (owner 2026-11-29): on the handbook page, the reference above, a page at a time ── */
  function drawScripture(b, page) {
    layer.classList.add('cr-show--page', 'cr-show--scripture');
    const box = document.createElement('div');
    box.className = 'cr-show-page';
    const h = document.createElement('p');
    h.className = 'cr-show-heading';
    h.textContent = b.label;
    const words = document.createElement('p');
    words.className = 'cr-show-words cr-show-verse';
    const count = document.createElement('p');
    count.className = 'cr-show-count';
    box.append(h, words, count);
    layer.append(box);
    const badge = document.createElement('div');
    badge.className = 'cr-show-badge';
    badge.setAttribute('aria-hidden', 'true');
    const mark = document.createElement('img');
    mark.src = 'brand/logos/sparks-color.svg';
    mark.alt = '';
    badge.append(mark);
    layer.append(badge);
    fitPages(words, box, b.pages, b.version);
    drawScripturePage(b, page);
  }
  /** Verse numbers small, the rest plain words (text only, never HTML). */
  function fillVerse(words, text) {
    words.replaceChildren(...R.scriptureRuns(text).map((r) => {
      if (r.n) { const sup = document.createElement('sup'); sup.className = 'cr-vn'; sup.textContent = r.n; return sup; }
      return document.createTextNode(`${r.t} `);
    }));
  }
  /** One letter size for the whole passage (2026-12-22): the fullest page decides, and the words'
      box is as tall as it, so the reference never moves and a short last page starts where the
      others did. */
  function fitPages(words, box, pages, version) {
    if (!Array.isArray(pages) || !pages.length) return;
    const count = box.querySelector('.cr-show-count');
    count.textContent = pages.length > 1 || version === 'ESV' ? '1' : ''; // its line is there while measuring
    words.style.minHeight = '';
    let size = 16;
    for (const text of pages) { fillVerse(words, text); size = Math.min(size, fitText(words, box, size)); }
    words.style.setProperty('--words-size', String(size));
    let tall = 0;
    for (const text of pages) { fillVerse(words, text); tall = Math.max(tall, words.getBoundingClientRect().height); }
    if (pages.length > 1) words.style.minHeight = `${tall}px`;
  }

  /** The page asked for. A turn fades the words alone: the page, its heading and the badge
      stay still, and a press during it starts from the page then shown. */
  function drawScripturePage(b, page) {
    const box = layer.querySelector('.cr-show--scripture .cr-show-page');
    if (!box || !Array.isArray(b.pages)) return;
    const n = Math.min(Math.max(1, page || 1), b.pages.length);
    box.querySelector('.cr-verse-old')?.remove();
    let words = box.querySelector('.cr-show-verse');
    if (shownPage && shownPage !== n && deps.motionOk()) {
      const old = words;
      words = old.cloneNode(false);
      words.classList.add('is-turning');
      const { width, height } = getComputedStyle(old);
      const { offsetTop, offsetLeft } = old;
      old.replaceWith(words);
      old.classList.remove('is-turning', 'cr-show-verse');
      old.classList.add('cr-verse-old');
      old.setAttribute('aria-hidden', 'true');
      Object.assign(old.style, { minHeight: '', top: `${offsetTop}px`, left: `${offsetLeft}px`, width, height });
      old.addEventListener('animationend', () => old.remove());
      box.append(old);
    }
    shownPage = n;
    fillVerse(words, b.pages[n - 1]);
    // The ESV names esv.org wherever its text shows (Crossway, https://api.esv.org/#copyright).
    box.querySelector('.cr-show-count').textContent = [b.pages.length > 1 ? `${n} of ${b.pages.length}` : '', b.version === 'ESV' ? 'esv.org' : ''].filter(Boolean).join(' · ');
    report();
  }

  /** The biggest size (in u) at which the words fit their page, `most` at most. */
  function fitText(el, box, most = 16) {
    const fits = (size) => {
      el.style.setProperty('--words-size', String(size));
      return box.scrollHeight <= box.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1;
    };
    if (most < 16 && fits(most)) return most;
    let lo = 2;
    let hi = most;
    for (let i = 0; i < 14; i += 1) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid; else hi = mid;
    }
    el.style.setProperty('--words-size', String(lo));
    return lo;
  }

  /* ── A picture ── */
  function drawImage(blob) {
    layer.classList.add('cr-show--image');
    if (!blob) { missing('The picture could not be loaded.'); return; }
    blobUrl = URL.createObjectURL(blob);
    const img = document.createElement('img');
    img.className = 'cr-show-img';
    img.alt = '';
    img.src = blobUrl;
    layer.append(img);
  }

  function missing(words) {
    const p = document.createElement('p');
    p.className = 'cr-show-missing';
    p.textContent = words;
    layer.append(p);
    return p;
  }

  /* ── A PDF, one page at a time ── */
  async function pdfLib() {
    if (window.classroomPdfLib) return window.classroomPdfLib;
    if (!window.pdfjsLib) await loadScript((s, ok) => {
      s.src = fresh(`${PDFJS}pdf.min.js`);
      s.integrity = PDFJS_SRI;
      s.crossOrigin = 'anonymous';
      s.onload = ok;
    });
    // Its second half too, or it opens nothing (asked for again if it did not come last time).
    if (!window.pdfjsLib.GlobalWorkerOptions.workerSrc) window.pdfjsLib.GlobalWorkerOptions.workerSrc = await pdfWorkerUrl();
    return window.pdfjsLib;
  }

  async function openPdf(file, blob, page) {
    layer.classList.add('cr-show--pdf');
    if (!blob) { missing('The PDF could not be loaded. Check the internet, then press it again.'); return; }
    const gen = showGen;
    const wait = missing('Loading the PDF…');
    try {
      const lib = await pdfLib();
      if (gen !== showGen) return;
      const data = new Uint8Array(await blob.arrayBuffer());
      if (gen !== showGen) return;
      const doc = await lib.getDocument({ data, isEvalSupported: false }).promise;
      if (gen !== showGen) { try { doc.destroy(); } catch { /* gone */ } return; }
      pdfDoc = { file, doc };
      pdfPages = doc.numPages;
      await drawPdfPage(page, false);
      wait.remove();
    } catch {
      if (gen !== showGen) return;
      wait.remove();
      missing('The PDF could not be opened. Check the internet, then press it again.');
    }
  }

  async function drawPdfPage(page, animate) {
    if (!pdfDoc || !pdfPages) return;
    const gen = showGen;
    const n = Math.min(Math.max(1, page), pdfPages);
    const p = await pdfDoc.doc.getPage(n);
    if (gen !== showGen) return;
    const ratio = window.devicePixelRatio || 1;
    const v1 = p.getViewport({ scale: 1 });
    const scale = Math.min(window.innerWidth / v1.width, window.innerHeight / v1.height) * ratio;
    const viewport = p.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.className = 'cr-show-pdf';
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    await p.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    if (gen !== showGen) return; // the show changed while this page drew: drop the canvas
    const old = layer.querySelector('.cr-show-pdf');
    if (animate && deps.motionOk()) canvas.classList.add('is-turning');
    if (old) old.replaceWith(canvas); else layer.append(canvas);
    shownPage = n;
    report();
  }

  /* ── A shared screen ── */
  function openShare(b) {
    layer.classList.add('cr-show--screen');
    const video = document.createElement('video');
    video.className = 'cr-show-screen';
    video.autoplay = true;
    video.playsInline = true;
    video.hidden = true;
    const wait = document.createElement('p');
    wait.className = 'cr-show-missing';
    wait.textContent = 'Waiting for the shared screen…';
    layer.append(video, wait);
    share = { id: b.id, pc: null, video, wait, answered: '', busy: false, timer: 0, until: Date.now() + tuning().offerWaitMs };
    wantOffer();
  }

  /** Looks for the remote's offer now, and again until it is answered (the doorbell makes it sooner). */
  async function wantOffer() {
    const s = share;
    if (!s || s.answered || s.busy) return;
    s.busy = true;
    try {
      const r = await request(`/v1/classroom/signal?type=offer&id=${encodeURIComponent(s.id)}`);
      const sig = r.ok && r.body ? R.sanitizeSignal(r.body.signal) : null;
      if (share !== s) return;
      // Never answer the same offer twice (a second answer would be refused by the laptop anyway).
      if (sig && sig.type === 'offer' && sig.id === s.id && sig.sdp !== s.answered) {
        s.answered = sig.sdp;
        const lib = await import(`./shared/screenShare.js${V}`);
        const ice = await request(`/v1/classroom/ice?id=${encodeURIComponent(s.id)}`);
        const iceServers = ice.ok && ice.body && Array.isArray(ice.body.iceServers) ? ice.body.iceServers : [];
        if (share !== s) return;
        const pc = await lib.answerShare({
          iceServers,
          offerSdp: sig.sdp,
          sendAnswer: async (sdp) => {
            const a = await request('/v1/classroom/signal', { method: 'POST', body: { signal: { type: 'answer', id: s.id, sdp } } });
            if (!a.ok) throw new Error('answer refused');
          },
          onStream: (stream) => {
            if (share !== s) return;
            s.video.srcObject = stream;
            s.video.muted = false;
            s.video.hidden = false;
            s.wait.remove();
            // Sound first; a browser that refuses unmuted autoplay still gets the picture.
            s.video.play().catch(() => { s.video.muted = true; s.video.play().catch(() => {}); });
            report(true);
          },
          onState: () => report(),
        });
        if (share !== s) { try { pc.close(); } catch { /* closed */ } return; }
        s.pc = pc;
        return;
      }
    } catch {
      if (share === s) s.answered = ''; // try the next offer
    } finally {
      s.busy = false;
    }
    if (share === s && !s.answered && Date.now() < s.until) s.timer = window.setTimeout(wantOffer, tuning().offerMs);
  }

  function endShare() {
    const s = share;
    share = null;
    if (!s) return;
    clearTimeout(s.timer);
    if (s.pc) { try { s.pc.close(); } catch { /* closed */ } }
    s.video.srcObject = null;
  }

  /** Another site's script, given `loadMs` to say it is ready. One that failed or never
      answered is taken off the page, so the next press asks for it afresh.
      @param {(s: HTMLScriptElement, ok: (v?: any) => void) => void} set */
  function loadScript(set) {
    const s = document.createElement('script');
    return new Promise((ok, no) => {
      const timer = setTimeout(no, tuning().loadMs, new Error('no answer'));
      set(s, (v) => { clearTimeout(timer); ok(v); });
      s.onerror = () => { clearTimeout(timer); no(new Error('not loaded')); };
      document.head.append(s);
    }).catch((e) => { s.remove(); throw e; });
  }

  /* ── YouTube ── */
  let ytLoading = null; // the one try under way; a press meanwhile waits on it too
  function ytApi() {
    if (window.classroomYouTube) return Promise.resolve(window.classroomYouTube);
    if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
    if (ytLoading) return ytLoading;
    // YouTube's script loads a second one, and asks for it only if window.YT is not there
    // yet. After a try that got the first and not the second, both are cleared away (set to
    // undefined: the script declares it with var, so it cannot be deleted).
    window.YT = undefined;
    document.getElementById('www-widgetapi-script')?.remove();
    ytLoading = loadScript((s, ok) => {
      window.onYouTubeIframeAPIReady = () => { if (window.YT && window.YT.Player) ok(window.YT); };
      s.src = fresh(YT_API);
    }).finally(() => { ytLoading = null; });
    return ytLoading;
  }

  const VIDEO_FAILED = 'The video could not be loaded. Check the internet, then press it again.';
  async function playVideo(b) {
    layer.classList.add('cr-show--video');
    const host = document.createElement('div');
    host.id = 'cr-yt';
    layer.append(host);
    const gen = showGen;
    const wait = missing('Loading the video…');
    /** @param {string} words */
    const failed = (words) => {
      if (gen !== showGen || over) return;
      over = true;
      clearTimeout(timer);
      if (player) { try { player.destroy(); } catch { /* gone */ } }
      player = null;
      media = null;
      layer.replaceChildren();
      missing(words);
      report();
    };
    let timer = 0;
    let over = false;
    let YT;
    try { YT = await ytApi(); } catch { failed(VIDEO_FAILED); return; }
    if (gen !== showGen) return;
    // The player's own page is YouTube's too, and can hang the same way.
    timer = window.setTimeout(() => failed(VIDEO_FAILED), tuning().loadMs);
    player = new YT.Player(host, {
      host: 'https://www.youtube-nocookie.com',
      videoId: b.youtube,
      width: '100%',
      height: '100%',
      playerVars: { autoplay: 1, controls: 0, rel: 0, modestbranding: 1, playsinline: 1, iv_load_policy: 3, fs: 0, disablekb: 1, start: b.start || 0, origin: window.location.origin },
      events: {
        onReady: (e) => { if (gen !== showGen || over) return; clearTimeout(timer); wait.remove(); playerReady = true; media = ytMedia(); try { e.target.playVideo(); } catch { /* blocked */ } report(); },
        onStateChange: (e) => {
          if (over) return;
          if (e.data === 0) ended();
          report();
        },
        // 5 is the player itself; the rest say this video is gone, private or not allowed here.
        onError: (e) => failed(e && e.data === 5 ? VIDEO_FAILED : 'YouTube will not play this video here. It may have been taken down.'),
      },
    });
  }

  /** The video finished: back to the schedule for everyone (owner). */
  function ended() {
    const at = stage.show && stage.show.at;
    request('/v1/classroom/remote', { method: 'POST', body: { action: 'back' } }).then((r) => {
      // The service could not be told: take it down here anyway.
      if (!r.ok && stage.show && stage.show.at === at) apply({ ...stage, show: null });
    });
  }

  /** The YouTube player behind the one set of controls a video press uses. */
  function ytMedia() {
    return {
      play: () => player.playVideo(),
      pause: () => player.pauseVideo(),
      paused: () => player.getPlayerState() !== 1,
      seekBy: (by) => player.seekTo(Math.max(0, player.getCurrentTime() + by), true),
      mute: () => player.mute(),
      unmute: () => player.unMute(),
      muted: () => player.isMuted(),
      volume: () => player.getVolume(),
      setVolume: (v) => player.setVolume(v),
      t: () => player.getCurrentTime(),
      d: () => player.getDuration(),
      destroy: () => {},
    };
  }

  /** An uploaded clip: the file comes over with the session, then plays in a <video>. */
  async function playClip(b) {
    layer.classList.add('cr-show--video');
    const wait = document.createElement('p');
    wait.className = 'cr-show-missing';
    wait.textContent = 'Loading the video…';
    layer.append(wait);
    const key = showKey;
    const blob = await fetchFile(b.file);
    if (showKey !== key || !layer.contains(wait)) return; // replaced while it came over
    wait.remove();
    if (!blob) { missing(VIDEO_FAILED); return; }
    blobUrl = URL.createObjectURL(blob);
    const v = document.createElement('video');
    v.className = 'cr-show-screen';
    v.playsInline = true;
    v.autoplay = true;
    v.src = blobUrl;
    v.addEventListener('ended', ended);
    for (const ev of ['play', 'pause', 'volumechange']) v.addEventListener(ev, () => report());
    layer.append(v);
    media = {
      play: () => { v.play().catch(() => {}); },
      pause: () => v.pause(),
      paused: () => v.paused,
      seekBy: (by) => { v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + by)); },
      mute: () => { v.muted = true; },
      unmute: () => { v.muted = false; },
      muted: () => v.muted,
      volume: () => Math.round(v.volume * 100),
      setVolume: (n) => { v.volume = n / 100; },
      t: () => v.currentTime,
      d: () => v.duration || 0,
      destroy: () => { v.pause(); v.removeAttribute('src'); v.load(); },
    };
    // Sound on; a browser that refuses it plays muted rather than not at all.
    v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
    report();
  }

  function videoCmd(d) {
    if (!media || !d) return;
    try {
      if (d.op === 'toggle') { if (media.paused()) media.play(); else media.pause(); }
      if (d.op === 'play') media.play();
      if (d.op === 'pause') media.pause();
      if (d.op === 'mute') media.mute();
      if (d.op === 'unmute') media.unmute();
      if (d.op === 'seek') media.seekBy(d.by);
      if (d.op === 'volume') {
        const v = Math.min(100, Math.max(0, Math.round((media.volume() + d.step * R.CLASSROOM_VOLUME_STEP_PCT) / 10) * 10));
        media.setVolume(v);
        if (v > 0 && media.muted()) media.unmute();
      }
    } catch { /* the player is not ready */ }
    setTimeout(report, 250);
  }

  /** The black board went up over a video: hold it there. */
  function pauseVideo() {
    if (media) { try { media.pause(); } catch { /* fine */ } }
  }

  /* ── Sparky's flight (the easter egg: a long press on the remote's mark) ── */
  function sparky() {
    if (!deps.motionOk()) return;
    const s = $('sparky-fly');
    s.classList.remove('is-flying');
    void s.offsetWidth;
    s.classList.add('is-flying');
    setTimeout(() => s.classList.remove('is-flying'), 2600);
    whoosh();
  }

  function whoosh() {
    try {
      const ctx = new AudioContext();
      const len = Math.floor(ctx.sampleRate * 1.1);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) ch[i] = (Math.random() * 2 - 1) * Math.sin((Math.PI * i) / len);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 1.4;
      f.frequency.setValueAtTime(300, ctx.currentTime);
      f.frequency.exponentialRampToValueAtTime(2400, ctx.currentTime + 0.55);
      f.frequency.exponentialRampToValueAtTime(500, ctx.currentTime + 1.1);
      const g = ctx.createGain();
      g.gain.value = 0.22;
      src.connect(f).connect(g).connect(ctx.destination);
      src.start();
      src.onended = () => ctx.close();
    } catch { /* no sound here */ }
  }

  /* ── The report (only while a remote watches) ── */
  function nowReport() {
    const sc = deps.screen();
    const b = stage.show && stage.show.button;
    const out = { view: b ? b.kind : sc.board ? 'board' : sc.phase || 'off' };
    if (b) { out.button = b.id; out.title = b.title; }
    if (b && b.kind === 'screen' && !(share && !share.video.hidden)) out.view = 'waiting'; // not on screen yet
    if (b && b.kind === 'pdf' && pdfPages) { out.page = shownPage || 1; out.pages = pdfPages; }
    if (b && b.kind === 'scripture' && Array.isArray(b.pages)) { out.page = Math.min(shownPage || 1, b.pages.length); out.pages = b.pages.length; }
    if (b && isPlayable(b.kind) && media) {
      try { out.video = { t: media.t(), d: media.d(), paused: media.paused(), muted: media.muted(), volume: media.volume() }; } catch { /* not yet */ }
    }
    if (previewLook()) out.preview = previewLook();
    if (sc.board) out.board = true;
    return R.sanitizeClassroomNow(out);
  }

  function report(force) {
    if (!watch) return;
    const now = nowReport();
    if (!now) return;
    const text = JSON.stringify(now);
    if (!force && text === lastReport) return;
    lastReport = text;
    request('/v1/classroom/now', { method: 'POST', body: { now } }).then((r) => { if (r.ok && r.body) watch = r.body.watch === true; });
  }

  /** The look on the screen now. */
  const previewLook = () => drawnLook;
  function wantedLook() {
    return stage.preview && stage.preview.until > serverNow() ? stage.preview.look : '';
  }

  /* ── Wiring ── */
  window.addEventListener('message', (event) => {
    if (!deps.frame || event.source !== deps.frame.contentWindow || event.origin !== window.location.origin) return;
    const d = event.data;
    if (d && typeof d === 'object' && d.type === DOORBELL_MESSAGE && d.what === 'classroom') read();
  });
  window.addEventListener('storage', (e) => { if (e.key === SESSION_KEY) read(); });
  // The backup read runs on the club evening only (owner 2026-11-03: Wednesday
  // 3:30-10 pm Eastern, shared/clubNight.js clubEveningNow, handed in by app.js);
  // any other time the doorbell alone brings a press (the remote may then say the
  // TV is off: accepted by the owner).
  setInterval(() => { if (typeof deps.backupNow !== 'function' || deps.backupNow()) read(); }, tuning().pollMs);
  reportTimer = window.setInterval(() => { if (stage.show && isPlayable(stage.show.button.kind)) report(true); }, tuning().reportVideoMs);
  void reportTimer;
  read();

  return {
    /** The look a /settings preview asked for, or ''. */
    previewLook,
    syncLook,
    /** What the remote has up ('' = nothing). */
    showing: () => (stage.show ? stage.show.button.kind : ''),
    /** A remote video is playing (or buffering) now, or a shared screen is live: the things the opening ceremony never covers. */
    videoPlaying: () => {
      if (stage.show && stage.show.button.kind === 'screen') return Boolean(share && !share.video.hidden);
      if (!stage.show || !isPlayable(stage.show.button.kind) || !media) return false;
      if (stage.show.button.kind === 'clip') return !media.paused(); // a clip waiting to load is not playing yet
      try { const s = player.getPlayerState(); return s === 1 || s === 3; } catch { return false; }
    },
    pauseVideo,
    report: () => report(),
    read,
  };
}
