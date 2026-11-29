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

import { containRect, createPointerThrottle, pointIn, slideView } from './logic.js';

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

/** A drawn page copied onto a canvas already in the page; it eases in. @param {HTMLCanvasElement} target @param {HTMLCanvasElement | null} src */
export function paintSlide(target, src) {
  if (!src) return;
  target.width = src.width;
  target.height = src.height;
  target.getContext('2d').drawImage(src, 0, 0);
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
 * }} o
 *   `onPage`: told the slide this page shows (at once on a press), for the speaker notes.
 */
export function createPreview({ root, fetchPdf, go, point, gapMs = 125, onPage }) {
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

  // The pointer: drag on the big slide (only once it is drawn).
  if (point) {
    attachPointer(q('.slide-now'), {
      gapMs,
      send: point,
      rect: () => (root.hidden || !cur || drawn.now < 1 || !nowCanvas.height ? null : containRect(nowCanvas.getBoundingClientRect(), nowCanvas.width / nowCanvas.height)),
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
      shownFile = file;
      range = slides && (slides.from || slides.to) ? { from: slides.from, to: slides.to } : null;
      tvPage = page || 1;
      reported = pagesReported || 0;
      if ((!cur || cur.file !== file) && loadingFile !== file && failedFile !== file) open(file);
      draw();
    },
    hide() {
      root.hidden = true;
      pending = null;
    },
    /** The slide's shape (width / height) as drawn here; 0 before it is. */
    pageRatio() { return cur && nowCanvas.height ? nowCanvas.width / nowCanvas.height : 0; },
  };
}
