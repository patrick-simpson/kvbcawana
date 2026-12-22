// Cast: the phone's preview of the slides on the TV (owner 2026-11-08: "Support pptx
// upload and show a preview on the phone screen"; current + next, like the
// Presentation controls). Shown while a PDF (a PDF, a converted PowerPoint, Google
// Slides) is up on the TV:
//   - the slide on the TV, big, with "Slide 3 of 12";
//   - the next slide, smaller, beside Back / Next;
//   - a strip of every slide; a tap puts that slide on the TV (press page {to}).
// The PDF is the room's own file (GET /v1/cast/files/:id with this page's token, or the
// file the presenter just chose, never fetched twice), drawn by pdf.js (cdnjs, the
// version the TV uses), loaded on the first slides. A press shows at once here and
// the TV's answer (the 2 s state poll) confirms it. Strip thumbnails are drawn only
// when scrolled into view; the big slides keep a few drawn pages so Next is instant.
// No pdf.js (offline, blocked): Back/Next and the slide number still work.
// Slides that are a range of their deck (owner 2026-11-29: a deck split in the line-up):
// Back stops at the range's first slide, Next at its last ("End of these slides"), the
// label counts within it and the strip shows only its slides. The loading and drawing
// here (openPdfData, renderPdfPage, paintSlide, fillSlideStrip) are also what the
// line-up's strip of an entry's slides uses: one copy.
//
// The pointer (owner 2026-11-15: "Drag on the phone's preview and a dot follows on the
// TV"): press and drag on the big slide (attachPointer, also the desk's live miniature)
// and the finger's place goes to the TV as fractions of the slide, the newest only, at
// most one every CAST_POINTER_GAP_MS and never a second while one is on its way; lifting
// the finger sends one last place with `on: false`. A small dot shows here where it points.
// Nothing is sent while no finger is down.
//
// A Cast slide (KVBC Awana 12, a stage item `slide {deck, slide}`): the same big box shows
// the slide drawn by the ONE renderer (slides/render.js, 'thumb' mode: what the TV draws,
// videos as their still, never played here), its deck read once through GET
// /v1/cast/slides/:id with this page's credential (the desk's twin through conn.path) and
// read again only when the TV reports a newer rev; its pictures through .../slides/assets/:id
// as blob: URLs (a video file is never downloaded for a preview). A single slide has no
// Back / Next or strip: the line-up's Next moves on. The pointer works over it too.

import { containRect, createPointerThrottle, pointIn, slideView } from './logic.js';
import { fitStage, renderSlide, settleSlide } from './slides/render.js';
import { sanitizeDeck } from './shared/castSlides.js';
import { reducedMotion } from './slides/motion.js';

/** The renderer's stylesheet, added to the page the first time a slide is drawn here. */
function slidesCss() {
  if (document.querySelector('link[data-cs-css]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('./slides/slides.css', import.meta.url).href;
  link.dataset.csCss = '';
  document.head.append(link);
}

/** The dot here lingers this long after the finger lifts (the TV's does too). */
export const POINTER_LINGER_MS = 1000;

/**
 * Press-and-drag on `el` points on the TV.
 * @param {HTMLElement} el the surface (position: relative); the dot is drawn inside it
 * @param {{ rect: () => ({ left: number, top: number, width: number, height: number } | null), send: (p: { x: number, y: number, on: boolean }) => unknown, gapMs: number }} o
 *   `rect` = where the slide is drawn now (client px), null when there is nothing to point at
 */
export function attachPointer(el, { rect, send, gapMs }) {
  const dot = document.createElement('span');
  dot.className = 'pointer-dot';
  dot.setAttribute('aria-hidden', 'true');
  dot.hidden = true;
  el.append(dot);
  const throttle = createPointerThrottle({ gapMs, send });
  let id = null;
  let last = null;
  let hideTimer = 0;
  function linger() {
    dot.classList.add('is-up');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { dot.hidden = true; dot.classList.remove('is-up'); }, POINTER_LINGER_MS);
  }
  function place(e, on) {
    const r = rect();
    if (!r) return false;
    last = { ...pointIn(r, e.clientX, e.clientY), on };
    const box = el.getBoundingClientRect();
    dot.style.transform = `translate(${r.left - box.left + last.x * r.width}px, ${r.top - box.top + last.y * r.height}px) translate(-50%, -50%)`;
    clearTimeout(hideTimer);
    dot.hidden = false;
    dot.classList.remove('is-up');
    if (!on) linger();
    throttle.push(last);
    return true;
  }
  el.addEventListener('pointerdown', (e) => {
    if (id !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if (!place(e, true)) return;
    id = e.pointerId;
    try { el.setPointerCapture(id); } catch { /* fine */ }
    e.preventDefault();
  });
  el.addEventListener('pointermove', (e) => { if (e.pointerId === id) place(e, true); });
  const end = (e) => {
    if (e.pointerId !== id) return;
    id = null;
    if (e.type === 'pointerup' && place(e, false)) return;
    // A cancelled drag (the browser took the gesture): the last place, lifted.
    if (last) { last = { ...last, on: false }; throttle.push(last); linger(); }
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
// Fingerprints of the exact files (subresource integrity, owner 2026-11-09: refuse an
// altered copy if the CDN were ever tampered with). Checked against cdnjs's own
// published sha512s; change them together with the version above.
const PDFJS_SRI = 'sha512-q+4liFwdPC/bNdhUpZx6aXDx/h77yEQtn4I1slHydcbZK34nLaR3cAeYSJshoxIOq3mjEf7xJE8YWIUHMn+oCQ==';
const PDFJS_WORKER_SRI = 'sha512-BbrZ76UNZq5BhH7LL7pn9A4TKQpQeNCHOo65/akfelcIBbcVvYWOFQKPXIrykE3qZxYjmDX573oa4Ywsc7rpTw==';
/** pdf.js's worker, fetched with its fingerprint and handed over as a blob (a Worker cannot check one). */
async function pdfWorkerUrl() {
  const res = await fetch(`${PDFJS}pdf.worker.min.js`, { integrity: PDFJS_WORKER_SRI, mode: 'cors', credentials: 'omit' });
  if (!res.ok) throw new Error('pdf.js worker');
  return URL.createObjectURL(new Blob([await res.text()], { type: 'text/javascript' }));
}
/** A press shows here before the TV confirms it, at most this long. */
export const PENDING_MS = 4000;
const BIG_KEEP = 8;
const THUMB_CSS_PX = 128;

let libPromise = null;
function pdfLib() {
  if (window.castPdfLib) return Promise.resolve(window.castPdfLib);
  if (!libPromise) {
    libPromise = new Promise((resolve, reject) => {
      if (window.pdfjsLib) { resolve(window.pdfjsLib); return; }
      const s = document.createElement('script');
      s.src = `${PDFJS}pdf.min.js`;
      s.integrity = PDFJS_SRI;
      s.crossOrigin = 'anonymous';
      s.onload = () => {
        pdfWorkerUrl().then((url) => {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = url;
          resolve(window.pdfjsLib);
        }, () => { libPromise = null; reject(new Error('pdf.js worker')); });
      };
      s.onerror = () => { libPromise = null; reject(new Error('pdf.js')); };
      document.head.append(s);
    });
  }
  return libPromise;
}

/**
 * A PDF's bytes opened with pdf.js (loaded on first use). Shared by the preview and the
 * line-up's slide strip (owner 2026-11-29), so there is one copy of the loading.
 * @param {ArrayBuffer} data
 */
export async function openPdfData(data) {
  const lib = await pdfLib();
  return lib.getDocument({ data: new Uint8Array(data), isEvalSupported: false }).promise;
}

/** One page of an opened PDF drawn at a width (CSS px), as its own canvas. @param {any} doc @param {number} n @param {number} cssWidth */
export async function renderPdfPage(doc, n, cssWidth) {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const scale = Math.min((cssWidth * dpr) / base.width, 1600 / base.width);
  const vp = page.getViewport({ scale });
  const c = document.createElement('canvas');
  c.width = Math.round(vp.width);
  c.height = Math.round(vp.height);
  await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
  return c;
}

/** One picture gives way to the next here in this long, ms. */
export const SWAP_MS = 200;

/**
 * Call just before `el` (a canvas or an <img> filling its box) changes picture: a copy of what it
 * shows now is laid over it and fades away, so the new one comes up out of the old one and the
 * dark box behind never shows (2026-12-22: every Next blinked white, dark, white). A second change
 * in the middle drops the first copy at once. Nothing with "reduce motion" on: the change is instant.
 * @param {HTMLElement} el
 */
export function fadeFrom(el) {
  const box = /** @type {HTMLElement} */ (el.parentElement);
  for (const g of box.querySelectorAll(':scope > .slide-was')) g.remove();
  if (reducedMotion() || typeof el.animate !== 'function' || !el.offsetWidth) return;
  const was = /** @type {HTMLElement} */ (el.cloneNode(false));
  if (el instanceof HTMLCanvasElement) {
    const c = /** @type {HTMLCanvasElement} */ (was).getContext('2d');
    if (!c || !el.width) return;
    c.drawImage(el, 0, 0);
  }
  for (const a of ['id', 'data-slide']) was.removeAttribute(a);
  was.className = 'slide-was';
  was.setAttribute('aria-hidden', 'true');
  Object.assign(was.style, { position: 'absolute', inset: 'auto', left: `${el.offsetLeft}px`, top: `${el.offsetTop}px`, width: `${el.offsetWidth}px`, height: `${el.offsetHeight}px`, pointerEvents: 'none' });
  el.after(was);
  const gone = () => was.remove();
  was.animate([{ opacity: 1 }, { opacity: 0 }], { duration: SWAP_MS, easing: 'linear', fill: 'forwards' }).finished.then(gone, gone);
}

/** A drawn page copied onto a canvas already in the page: the first eases in, the next fades over it. @param {HTMLCanvasElement} target @param {HTMLCanvasElement | null} src */
export function paintSlide(target, src) {
  if (!src) return;
  const first = !target.dataset.painted;
  target.dataset.painted = '1';
  if (!first) fadeFrom(target);
  target.width = src.width;
  target.height = src.height;
  target.getContext('2d').drawImage(src, 0, 0);
  if (!first) { target.classList.remove('m-again'); return; }
  // The slide eases in (church.css motion; nothing under "reduce motion").
  target.classList.remove('m-again');
  void target.offsetWidth;
  target.classList.add('m-again');
}

/**
 * A strip of slide buttons, slides `first` to `last` of an opened PDF, each thumbnail drawn
 * only when it is scrolled into view (or at once with no IntersectionObserver). The preview's
 * strip and the line-up's (owner 2026-11-29: "a deck item that can be expanded to jump to a
 * slide") are both this. The number on each is the deck's own slide number.
 * @param {HTMLElement} strip emptied and filled
 * @param {{ doc: any, first: number, last: number, onPick: (n: number) => void, label?: (n: number) => string, thumbPx?: number }} o
 * @returns {{ stop: () => void }} stop = no more thumbnails drawn (the strip is going)
 */
export function fillSlideStrip(strip, { doc, first, last, onPick, label = (n) => `Show slide ${n} on the TV`, thumbPx = THUMB_CSS_PX }) {
  let live = true;
  const drawn = new Set();
  async function thumb(n, el) {
    if (!live || drawn.has(n)) return;
    drawn.add(n);
    try {
      const c = await renderPdfPage(doc, n, thumbPx);
      if (live) paintSlide(el.querySelector('canvas'), c);
    } catch { drawn.delete(n); }
  }
  const observer = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((entries) => { for (const e of entries) if (e.isIntersecting) thumb(Number(/** @type {HTMLElement} */ (e.target).dataset.page), e.target); }, { root: strip, rootMargin: '0px 200px' })
    : null;
  strip.textContent = '';
  for (let n = first; n <= last; n += 1) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'strip-slide';
    b.dataset.page = String(n);
    b.setAttribute('aria-label', label(n));
    const c = document.createElement('canvas');
    const num = document.createElement('span');
    num.textContent = String(n);
    b.append(c, num);
    b.addEventListener('click', () => onPick(n));
    strip.append(b);
    if (observer) observer.observe(b); else thumb(n, b);
  }
  return { stop() { live = false; if (observer) observer.disconnect(); } };
}

/**
 * @param {{
 *   root: HTMLElement,
 *   fetchPdf: (fileId: string) => Promise<ArrayBuffer | null>,
 *   go: (to: number, step?: number) => void,
 *   point?: (p: { x: number, y: number, on: boolean }) => unknown, gapMs?: number,
 *   onPage?: (file: string, page: number) => void,
 *   fetchDeck?: (deckId: string) => Promise<{ deck?: any, gone?: boolean } | null>,
 *   fetchAsset?: (assetId: string) => Promise<Blob | null>,
 * }} o
 *   `onPage`: told the slide this page shows (at once on a press), for the speaker notes.
 *   `fetchDeck` / `fetchAsset`: a Cast slide's deck and pictures (null = no answer).
 *   `onSlide`: told the Cast slide drawn (its `notes` for the presenter's notes box), or null.
 *   `onLoaded`: told a PDF's page count once it is read (the rehearsal steps on past its end).
 */
export function createPreview({ root, fetchPdf, go, point, gapMs = 125, onPage, onSlide, onLoaded, fetchDeck, fetchAsset }) {
  const q = (sel) => /** @type {any} */ (root.querySelector(sel));
  const nowCanvas = q('[data-slide="now"]');
  const nextCanvas = q('[data-slide="next"]');
  const nextBox = q('[data-slide-box="next"]');
  const label = q('[data-slide-label]');
  const strip = q('[data-slide-strip]');
  const backBtn = q('[data-step="-1"]');
  const nextBtn = q('[data-step="1"]');

  const endWord = q('.slide-endword');
  /** @type {{ file: string, doc: any, pages: number, big: Map<number, HTMLCanvasElement> } | null} */
  let cur = null;
  /** The slides' range of the deck on the TV (owner 2026-11-29), or null for the whole deck. */
  let range = null;
  let stripKey = '';
  let stripFill = null;
  let loadingFile = '';
  let failedFile = '';
  let tvPage = 1;
  let reported = 0;
  let shownFile = '';
  /** @type {{ page: number, until: number } | null} */
  let pending = null;
  let drawn = { now: 0, next: -1 };

  const local = new Map(); // fileId -> Blob the presenter chose (never fetched again)

  function pages() { return cur ? cur.pages : reported; }
  function shownPage() {
    if (pending && Date.now() < pending.until && pending.page !== tvPage) return pending.page;
    pending = null;
    return tvPage;
  }

  async function open(file) {
    loadingFile = file;
    root.dataset.preview = 'loading';
    try {
      const blob = local.get(file);
      const data = blob ? await blob.arrayBuffer() : await fetchPdf(file);
      if (!data) throw new Error('no file');
      const doc = await openPdfData(data);
      if (loadingFile !== file) { doc.destroy(); return; }
      if (cur) cur.doc.destroy();
      cur = { file, doc, pages: doc.numPages, big: new Map() };
      drawn = { now: 0, next: -1 };
      stripKey = '';
      root.dataset.preview = 'ready';
      if (onLoaded) onLoaded(file, doc.numPages);
      draw();
    } catch {
      if (loadingFile === file) { failedFile = file; root.dataset.preview = 'none'; }
    } finally {
      if (loadingFile === file) loadingFile = '';
    }
  }

  async function big(n) {
    const doc = cur;
    if (doc.big.has(n)) return doc.big.get(n);
    const c = await renderPdfPage(doc.doc, n, Math.max(nowCanvas.clientWidth || 360, 320));
    if (cur !== doc) return null;
    doc.big.set(n, c);
    while (doc.big.size > BIG_KEEP) doc.big.delete(doc.big.keys().next().value);
    return c;
  }

  const paint = paintSlide;

  async function draw() {
    const v = slideView(shownPage(), pages(), range);
    label.textContent = v.label;
    // The end of a range is the end of THESE slides (more of the deck may come later).
    if (endWord) endWord.textContent = v.ranged ? 'End of these slides' : 'End of the slides';
    buildStrip();
    if (onPage && shownFile) onPage(shownFile, v.now);
    backBtn.disabled = v.first;
    nextBtn.disabled = v.last;
    for (const b of strip.children) b.setAttribute('aria-current', String(Number(b.dataset.page) === v.now));
    nextBox.dataset.end = String(v.last);
    if (!cur) return;
    const doc = cur;
    if (drawn.now !== v.now) {
      drawn.now = v.now;
      const c = await big(v.now).catch(() => null);
      if (cur === doc && drawn.now === v.now) paint(nowCanvas, c);
      const active = strip.querySelector(`[data-page="${v.now}"]`);
      if (active && active.scrollIntoView) active.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    }
    if (drawn.next !== v.next) {
      drawn.next = v.next;
      if (v.next) {
        const c = await big(v.next).catch(() => null);
        if (cur === doc && drawn.next === v.next) paint(nextCanvas, c);
      }
    }
    // The one after next, ready before it is asked for (never past a range's end).
    if (v.next && v.next < (v.hi || doc.pages)) big(v.next + 1).catch(() => {});
  }

  /** The strip: only the range's slides (owner 2026-11-29), redrawn when the deck or range changes. */
  function buildStrip() {
    if (!cur) return;
    const last = Math.min(range && range.to ? range.to : cur.pages, cur.pages);
    const first = Math.min(range && range.from ? range.from : 1, last);
    const key = `${cur.file}:${first}-${last}`;
    if (key === stripKey) return;
    stripKey = key;
    if (stripFill) stripFill.stop();
    stripFill = fillSlideStrip(strip, { doc: cur.doc, first, last, onPick: jump });
  }

  function jump(n) {
    const v = slideView(n, pages(), range);
    pending = { page: v.now, until: Date.now() + PENDING_MS };
    draw();
    go(v.now);
  }

  /* ── A Cast slide (KVBC Awana 12): the one renderer's drawing, as on the TV ── */

  const native = document.createElement('div');
  native.className = 'slide-native';
  native.hidden = true;
  Object.assign(native.style, { position: 'absolute', inset: '0', overflow: 'hidden' });
  q('.slide-now').append(native);
  /** The slide shown: { key (deck@slide), deckId, slideId } and what is drawn. */
  let sl = null;
  /** Decks read here: id -> { rev, deck }; only the one up is kept. */
  let deckKept = null;
  let deckLoading = '';
  /** The pictures of the deck kept: id -> Promise<url> (revoked when another deck comes up). */
  const pics = new Map();
  let picsDeck = '';
  let slideStage = null;
  let slideRev = 0;
  const parts = [q('.slide-row'), strip, nowCanvas].filter(Boolean);

  /** Slide mode on or off: the big box shows the drawing; Back / Next, the next slide and the strip go. @param {boolean} on */
  function slideMode(on) {
    native.hidden = !on;
    for (const el of parts) el.hidden = on;
    if (!on) { sl = null; slideStage = null; native.replaceChildren(); }
  }

  function dropPictures() {
    for (const p of pics.values()) p.then((u) => { if (u) URL.revokeObjectURL(u); }, () => {});
    pics.clear();
  }

  /** A picture of the slide (videos left out: a preview never downloads a video file). */
  function pictureUrl(id, videoIds) {
    if (videoIds.has(id) || !fetchAsset) return Promise.reject(new Error('not here'));
    if (!pics.has(id)) {
      const p = fetchAsset(id).then((b) => (b ? URL.createObjectURL(b) : Promise.reject(new Error('no picture'))));
      p.catch(() => { if (pics.get(id) === p) pics.delete(id); });
      pics.set(id, p);
    }
    return /** @type {Promise<string>} */ (pics.get(id));
  }

  function slideNote(words) {
    const p = document.createElement('p');
    Object.assign(p.style, { position: 'absolute', inset: '0', margin: '0', display: 'grid', placeItems: 'center', padding: '12px', textAlign: 'center', color: '#F6F2EA', font: '400 15px/1.3 var(--body, system-ui)' });
    p.textContent = words;
    native.replaceChildren(p);
    slideStage = null;
  }

  function fitSlide() { if (slideStage && !native.hidden) fitStage(slideStage, native); }
  if (typeof ResizeObserver === 'function') new ResizeObserver(fitSlide).observe(native);

  /** Draw the slide out of the kept deck (or say why not). */
  async function drawSlide() {
    if (!sl) return;
    const want = sl;
    if (!deckKept || deckKept.id !== want.deckId) return;
    if (deckKept.gone) { slideNote('This slide is no longer there. The TV shows the church logo.'); return; }
    const slide = deckKept.deck.slides.find((s) => s.id === want.slideId);
    if (onSlide) onSlide(slide || null);
    if (!slide) { slideNote('This slide is no longer there. The TV shows the church logo.'); return; }
    if (picsDeck !== want.deckId) { dropPictures(); picsDeck = want.deckId; }
    const videoIds = new Set(slide.items.filter((i) => i.kind === 'video' && i.asset).map((i) => i.asset));
    slidesCss();
    // The build state the TV shows (12.1): its built items not revealed yet are left out.
    const stage = renderSlide(slide, { mode: 'thumb', assetUrl: (id) => pictureUrl(id, videoIds), autoFit: false, build: want.build });
    stage.style.cursor = 'inherit';
    native.replaceChildren(stage);
    slideStage = stage;
    fitSlide();
    await settleSlide(stage);
  }

  async function loadDeck(deckId) {
    if (!fetchDeck || deckLoading === deckId) return;
    deckLoading = deckId;
    if (!slideStage) slideNote('Loading the slide…');
    const got = await fetchDeck(deckId).catch(() => null);
    if (deckLoading !== deckId) return;
    deckLoading = '';
    const deck = got && got.deck ? sanitizeDeck(got.deck) : null;
    if (got && got.gone) deckKept = { id: deckId, rev: 0, gone: true, deck: null };
    else if (deck && deck.id === deckId) deckKept = { id: deckId, rev: deck.rev, deck };
    else if (!slideStage) { slideNote('The slide could not be loaded here. It is on the TV.'); return; }
    else return;
    if (sl && sl.deckId === deckId) await drawSlide();
  }

  // The pointer: drag on the big slide (only once it is drawn), or on a Cast slide's drawing.
  if (point) {
    attachPointer(q('.slide-now'), {
      gapMs,
      send: point,
      rect: () => {
        if (root.hidden) return null;
        if (sl) return slideStage && slideStage.isConnected ? slideStage.getBoundingClientRect() : null;
        return !cur || drawn.now < 1 || !nowCanvas.height ? null : containRect(nowCanvas.getBoundingClientRect(), nowCanvas.width / nowCanvas.height);
      },
    });
  }

  backBtn.addEventListener('click', () => {
    const v = slideView(shownPage() - 1, pages(), range);
    pending = { page: v.now, until: Date.now() + PENDING_MS };
    draw();
    go(0, -1);
  });
  nextBtn.addEventListener('click', () => {
    const v = slideView(shownPage() + 1, pages(), range);
    pending = { page: v.now, until: Date.now() + PENDING_MS };
    draw();
    go(0, 1);
  });

  return {
    /** The presenter chose this file (keep it: no download for the preview). @param {string} file @param {Blob} blob */
    remember(file, blob) { local.set(file, blob); },
    /**
     * A PDF is on the TV at this page. `slides` = the item's range of the deck (owner
     * 2026-11-29), when it is one: Back, Next, the end words and the strip keep to it.
     * @param {string} file @param {number} page @param {number} pagesReported @param {{ from?: number, to?: number }} [slides]
     */
    show(file, page, pagesReported, slides) {
      root.hidden = false;
      if (sl) {
        slideMode(false);
        root.dataset.preview = cur && cur.file === file ? 'ready' : failedFile === file ? 'none' : 'loading';
      }
      shownFile = file;
      range = slides && (slides.from || slides.to) ? { from: slides.from, to: slides.to } : null;
      tvPage = page || 1;
      reported = pagesReported || 0;
      if ((!cur || cur.file !== file) && loadingFile !== file && failedFile !== file) open(file);
      draw();
    },
    /**
     * A Cast slide is on the TV (KVBC Awana 12): drawn here with the renderer. `rev` = the
     * deck's rev the TV reports drawing (0 = not reported): a newer one than the kept deck's
     * is read again, so an edit at the desk shows here too.
     * @param {{ deck: string, slide: string }} item @param {number} [rev]
     */
    /** A Cast slide on the TV (rev: the deck's the TV drew; build: the steps it shows, 12.1). */
    showSlide(item, rev = 0, build = 0) {
      root.hidden = false;
      const key = `${item.deck}@${item.slide}#${build}`;
      if (!sl) {
        slideMode(true);
        root.dataset.preview = 'slide';
      }
      const changed = !sl || sl.key !== key;
      sl = { key, deckId: item.deck, slideId: item.slide, build };
      const stale = !deckKept || deckKept.id !== item.deck || (rev > 0 && !deckKept.gone && rev > deckKept.rev);
      if (stale) { if (rev > slideRev || !deckKept || deckKept.id !== item.deck) loadDeck(item.deck); }
      else if (changed) drawSlide();
      slideRev = rev;
    },
    hide() {
      root.hidden = true;
      pending = null;
      if (sl) { slideMode(false); root.dataset.preview = cur ? 'ready' : 'none'; }
    },
    /**
     * Draw the slides again at the size their boxes are now (the presenter view makes the big
     * one bigger, owner 2026-12-02): the kept drawings were made for the old size.
     */
    refresh() {
      if (cur) { cur.big.clear(); drawn = { now: 0, next: -1 }; draw(); }
      fitSlide();
    },
    /** The slide's shape (width / height) as drawn here; 0 before it is (a Cast slide is 16:9). */
    pageRatio() {
      if (sl) return slideStage ? 16 / 9 : 0;
      return cur && nowCanvas.height ? nowCanvas.width / nowCanvas.height : 0;
    },
  };
}
