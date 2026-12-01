// Cast slides (KVBC Awana 12): the ONE renderer (docs/CAST-SLIDES-FORMAT.md section 2).
// The editor's canvas, the thumbnails, the phone's preview and the TV all draw a slide with
// renderSlide, so what is edited is exactly what the TV shows.
//
// DOM only: createElement / createElementNS / textContent / style, never markup, so a
// slide's words are always words. The stage is a 1920 x 1080 box (.cs-stage) of absolutely
// placed items, scaled by the caller with CSS (fitStage below): real text and vector
// shapes, sharp at any size, never a picture of the slide.
//
// It cleans the slide itself first (shared castSlides.js, idempotent), so a slide straight
// off the wire never throws here; a slide that cannot be cleaned draws an empty stage.

import { CHURCH, DEFAULT_BACKGROUND, STAGE_H, STAGE_W, itemStep, sanitizeSlide } from '../shared/castSlides.js';
import { scriptureRuns } from '../shared/classroomRemote.js';

const SVG = 'http://www.w3.org/2000/svg';
const HEADING_STACK = "'Jost', 'Futura', 'Century Gothic', system-ui, sans-serif";
const BODY_STACK = "'Almarai', system-ui, 'Segoe UI', sans-serif";

/** A family name as CSS: the name quoted, then Jost (the format's fallback). @param {string} [font] */
export function fontStack(font) {
  if (!font || font === CHURCH.heading) return HEADING_STACK;
  if (font === CHURCH.body) return BODY_STACK;
  return `'${font}', ${HEADING_STACK}`;
}

function el(tag, className) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  return e;
}
function svgEl(tag, attrs) {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}
/** A picture of the slide: no words of its own, never dragged, and a broken one draws nothing (never the browser's broken mark). */
function picture(className) {
  const img = el('img', className);
  img.alt = '';
  img.decoding = 'async';
  img.draggable = false;
  img.addEventListener('error', () => { img.style.visibility = 'hidden'; });
  return img;
}
const px = (n) => `${Math.round(n * 100) / 100}px`;

/** The asset's address, sync or async, onto an element's attribute; a failure leaves it empty. */
function setAsset(opts, id, apply) {
  if (!id || typeof opts.assetUrl !== 'function') return;
  try {
    Promise.resolve(opts.assetUrl(id)).then((url) => { if (typeof url === 'string' && url) apply(url); }, () => {});
  } catch { /* no address: the item draws without it */ }
}

/* ── Text ── */

function drawText(item, box) {
  box.classList.add('cs-text');
  box.style.justifyContent = item.valign === 'middle' ? 'center' : item.valign === 'bottom' ? 'flex-end' : 'flex-start';
  const body = el('div', 'cs-text-body');
  Object.assign(body.style, {
    fontFamily: fontStack(item.font),
    fontSize: px(item.size),
    fontWeight: String(item.weight),
    color: item.color,
    lineHeight: String(item.lineHeight),
    letterSpacing: `${item.letterSpacing}em`,
    textTransform: item.caps ? 'uppercase' : 'none',
  });
  for (const p of item.paragraphs) {
    const para = el('p', 'cs-p');
    para.style.textAlign = p.align;
    // Spaced letters end with one spacing after the last letter: hang it past the right
    // edge so a centred or right-set line (a tan caps kicker) sits truly centred / flush.
    if (item.letterSpacing > 0 && (p.align === 'center' || p.align === 'right')) para.style.marginRight = `-${item.letterSpacing}em`;
    const runs = p.runs.filter((r) => r.text);
    if (!runs.length) para.textContent = '​'; // an empty line keeps its height
    for (const r of runs) {
      const span = el('span');
      span.textContent = r.text;
      // Letter spacing is in em of the run's OWN size (an inherited em is already pixels).
      span.style.letterSpacing = `${item.letterSpacing}em`;
      if (r.bold) span.style.fontWeight = item.weight >= 600 ? '900' : '700';
      if (r.italic) span.style.fontStyle = 'italic';
      if (r.underline) span.style.textDecoration = 'underline';
      if (r.color) span.style.color = r.color;
      if (r.size) span.style.fontSize = px(r.size);
      if (r.font) span.style.fontFamily = fontStack(r.font);
      para.append(span);
    }
    body.append(para);
  }
  box.append(body);
}

/* ── A picture ── */

const viewBoxSupported = () => typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('object-view-box', 'inset(1% 1% 1% 1%)');

/**
 * Place a cropped picture without object-view-box: the inner picture sized so the crop
 * region covers (or fits) the box, offset so the region sits in it. Needs the natural size.
 */
function placeCropped(img, item) {
  const { crop } = item;
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  if (!nw || !nh) return;
  const rw = crop.w * nw;
  const rh = crop.h * nh;
  const s = item.fit === 'contain' ? Math.min(item.w / rw, item.h / rh) : Math.max(item.w / rw, item.h / rh);
  const left = (item.w - rw * s) / 2 - crop.x * nw * s;
  const top = (item.h - rh * s) / 2 - crop.y * nh * s;
  Object.assign(img.style, { objectFit: 'fill', width: px(nw * s), height: px(nh * s), left: px(left), top: px(top), right: 'auto', bottom: 'auto' });
}

function drawImage(item, box, opts) {
  box.classList.add('cs-image');
  if (item.radius) box.style.borderRadius = px(item.radius);
  const img = picture('cs-img');
  img.style.objectFit = item.fit;
  if (item.crop) {
    const { x, y, w, h } = item.crop;
    const pc = (n) => `${Math.round(n * 1e5) / 1e3}%`;
    if (viewBoxSupported()) img.style.setProperty('object-view-box', `inset(${pc(y)} ${pc(1 - x - w)} ${pc(1 - y - h)} ${pc(x)})`);
    else img.addEventListener('load', () => placeCropped(img, item));
  }
  setAsset(opts, item.asset, (url) => { img.src = url; });
  box.append(img);
  if (item.border) {
    const ring = el('div', 'cs-ring');
    ring.style.border = `${px(item.border.width)} solid ${item.border.color}`;
    if (item.radius) ring.style.borderRadius = px(item.radius);
    box.append(ring);
  }
}

/* ── Shapes ── */

function drawShape(item, box) {
  box.classList.add('cs-shape');
  const stroke = item.stroke;
  const sw = item.strokeWidth ?? (stroke ? 4 : 0);
  if (item.shape === 'rect' || item.shape === 'ellipse') {
    const fill = item.fill === null ? 'transparent' : item.fill || (stroke ? 'transparent' : CHURCH.sand);
    const s = el('div', 'cs-fill');
    s.style.background = fill;
    if (stroke && sw > 0) s.style.border = `${px(sw)} solid ${stroke}`;
    s.style.borderRadius = item.shape === 'ellipse' ? '50%' : px(item.radius || 0);
    box.append(s);
    return;
  }
  // A line or an arrow: across the middle of the box, left to right (castSlides.js).
  const color = stroke || item.fill || CHURCH.charcoal;
  const width = Math.max(sw || 6, 1);
  const { w, h } = item;
  const svg = svgEl('svg', { width: w, height: h, viewBox: `0 0 ${w} ${h}`, class: 'cs-svg', 'aria-hidden': 'true' });
  const mid = h / 2;
  if (item.shape === 'line') {
    svg.append(svgEl('line', { x1: 0, y1: mid, x2: w, y2: mid, stroke: color, 'stroke-width': width, 'stroke-linecap': 'butt' }));
  } else {
    const head = Math.min(Math.max(width * 3.2, 16), w * 0.6);
    const half = Math.max(head * 0.6, width);
    svg.append(
      svgEl('line', { x1: 0, y1: mid, x2: Math.max(0, w - head + 1), y2: mid, stroke: color, 'stroke-width': width }),
      svgEl('polygon', { points: `${w},${mid} ${w - head},${mid - half} ${w - head},${mid + half}`, fill: color }),
    );
  }
  box.append(svg);
}

/* ── Video ── */

/** The round play mark over a poster, sized to the box. */
function playGlyph(item) {
  const d = Math.min(Math.max(Math.min(item.w, item.h) * 0.22, 36), 220);
  const svg = svgEl('svg', { width: d, height: d, viewBox: '0 0 100 100', class: 'cs-play', 'aria-hidden': 'true' });
  svg.style.width = px(d);
  svg.style.height = px(d);
  svg.append(
    svgEl('circle', { cx: 50, cy: 50, r: 48, fill: 'rgba(20, 17, 14, 0.62)', stroke: 'rgba(255, 255, 255, 0.9)', 'stroke-width': 3 }),
    svgEl('polygon', { points: '40,30 72,50 40,70', fill: '#ffffff' }),
  );
  return svg;
}

/** A video's poster: YouTube's own picture, or a file's first frame (at its start). */
function drawPoster(item, box, opts) {
  if (item.youtube) {
    const img = picture('cs-img');
    img.style.objectFit = 'cover';
    img.src = `https://i.ytimg.com/vi/${item.youtube}/hqdefault.jpg`;
    box.append(img);
  } else {
    const v = el('video', 'cs-img');
    v.muted = true;
    v.preload = 'metadata';
    v.playsInline = true;
    v.setAttribute('muted', '');
    v.style.objectFit = 'cover';
    setAsset(opts, item.asset, (url) => { v.src = `${url}#t=${item.start || 0.1}`; });
    box.append(v);
  }
  box.append(playGlyph(item));
}

function drawVideo(item, box, opts) {
  box.classList.add('cs-video');
  if (opts.mode === 'tv' && opts.media && typeof opts.media.mount === 'function') {
    try {
      opts.media.mount(box, item);
      return;
    } catch { /* the TV's player failed: the poster instead */ }
  }
  drawPoster(item, box, opts);
}

/* ── Scripture ── */

/** A first guess at the words' size from the box and the length (the fit refines it once on screen). */
function verseGuess(chars, w, h) {
  const s = Math.sqrt((w * h) / Math.max(chars, 1) / 0.62);
  return Math.min(Math.max(s * 0.78, 24), 150);
}

function drawScripture(item, box, opts) {
  box.classList.add('cs-verse');
  const live = opts.live?.[item.id];
  const want = Number(live?.page ?? opts.scripturePage ?? 1);
  const n = Math.min(Math.max(1, Number.isFinite(want) ? Math.round(want) : 1), item.pages.length);
  const color = item.color || CHURCH.charcoal;
  const refSize = Math.min(Math.max(item.h * 0.05, 18), 64);
  box.style.setProperty('--cs-ref', px(refSize));

  const ref = el('p', 'cs-verse-ref');
  ref.textContent = item.label;
  const rule = el('div', 'cs-verse-rule');
  const words = el('p', 'cs-verse-words');
  words.style.fontFamily = item.font ? fontStack(item.font) : BODY_STACK;
  words.style.color = color;
  const runs = scriptureRuns(item.pages[n - 1]);
  for (const r of runs) {
    if (r.n) {
      const s = el('sup', 'cs-vn');
      s.textContent = r.n;
      words.append(s);
    } else words.append(document.createTextNode(`${r.t} `));
  }
  const chars = runs.reduce((k, r) => k + (r.t ? r.t.length : 0), 0);
  if (item.size) words.style.fontSize = px(item.size);
  else {
    words.style.fontSize = px(verseGuess(chars, item.w * 0.96, item.h - refSize * 3.4));
    words.dataset.fit = '1';
  }
  box.append(ref, rule, words);
  // The page count and, for the ESV, esv.org (Crossway's terms: wherever its text shows).
  const foot = [item.pages.length > 1 ? `${n} of ${item.pages.length}` : '', item.version === 'ESV' ? 'esv.org' : ''].filter(Boolean).join(' · ');
  if (foot) {
    const f = el('p', 'cs-verse-foot');
    f.textContent = foot;
    box.append(f);
  }
}

/* ── Countdown and clock ── */

/** m:ss, rounded up; 60:00 never 1:00:00. @param {number} s */
export function minSec(s) {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}
/** The time of day, 12-hour: { time: '6:05', ampm: 'pm' }. @param {Date} d */
export function clockParts(d) {
  const h = d.getHours();
  return { time: `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`, ampm: h < 12 ? 'am' : 'pm' };
}
const nowOf = (opts) => {
  const n = typeof opts.now === 'function' ? Number(opts.now()) : Date.now();
  return (Number.isFinite(n) ? n : Date.now()) + (Number.isFinite(opts.skew) ? opts.skew : 0);
};
/** The seconds a countdown shows: from `endsAt` when it runs, else its full length. */
function countdownLeft(item, opts) {
  const endsAt = Number(opts.live?.[item.id]?.endsAt);
  if (!Number.isFinite(endsAt)) return item.seconds;
  return Math.max(0, (endsAt - nowOf(opts)) / 1000);
}

/** The figures as fixed cells (the colon a narrow one), so nothing shifts as they change. */
function setFigures(figures, text, ampm) {
  const cells = [...text].map((ch) => {
    const s = el('span', ch === ':' ? 'cs-sep' : 'cs-cell');
    s.textContent = ch;
    return s;
  });
  if (ampm) {
    const s = el('span', 'cs-ampm');
    s.textContent = ampm;
    cells.push(s);
  }
  figures.replaceChildren(...cells);
  figures.dataset.text = ampm ? `${text} ${ampm}` : text;
}

/** Figure size for a box: as big as `cells` fixed cells fit across and the height allows. */
function figureSize(w, h, cells) {
  return Math.max(8, Math.min(h, w / (cells * 0.62 + 0.3)));
}

function drawLiveFace(item, box, opts) {
  box.classList.add('cs-face');
  const color = item.color || CHURCH.charcoal;
  box.style.color = color;
  box.style.fontFamily = fontStack(item.font);
  const hasTitle = item.kind === 'countdown' && item.title;
  const titleSize = Math.min(Math.max(item.h * 0.09, 14), 80);
  if (hasTitle) {
    const t = el('p', 'cs-face-title');
    t.textContent = item.title;
    t.style.fontSize = px(titleSize);
    box.append(t);
  }
  const figures = el('p', 'cs-figures');
  figures.dataset.live = item.kind;
  const roomH = (item.h - (hasTitle ? titleSize * 1.9 : 0)) * 0.86;
  // The widest it will be: a countdown's full length, or "12:00 pm".
  const cells = item.kind === 'clock' ? 4 + 1.6 : minSec(item.seconds).length;
  figures.style.fontSize = px(figureSize(item.w * 0.96, roomH, cells));
  box.append(figures);
  updateFace(figures, item, opts);
}

function updateFace(figures, item, opts) {
  if (item.kind === 'clock') {
    const p = clockParts(new Date(nowOf(opts)));
    if (figures.dataset.text !== `${p.time} ${p.ampm}`) setFigures(figures, p.time, p.ampm);
  } else {
    const text = minSec(countdownLeft(item, opts));
    if (figures.dataset.text !== text) setFigures(figures, text);
  }
}

/* ── A sound (12.1): never seen on the TV; a small speaker in the editor ── */

function drawAudio(item, box, opts) {
  box.classList.add('cs-audio');
  if (opts.mode !== 'edit') {
    box.style.visibility = 'hidden';
    return;
  }
  const d = Math.max(24, Math.min(item.w, item.h));
  const svg = svgEl('svg', { width: d, height: d, viewBox: '0 0 48 48', class: 'cs-speaker', 'aria-hidden': 'true' });
  svg.style.width = px(d);
  svg.style.height = px(d);
  svg.append(
    svgEl('circle', { cx: 24, cy: 24, r: 23, fill: 'rgba(20, 17, 14, 0.62)', stroke: 'rgba(255, 255, 255, 0.9)', 'stroke-width': 1.5 }),
    svgEl('path', { d: 'M12 20h6l8-7v22l-8-7h-6z', fill: '#ffffff' }),
    svgEl('path', { d: 'M30 18.5a7.5 7.5 0 0 1 0 11M33.5 14.5a13 13 0 0 1 0 19', fill: 'none', stroke: '#ffffff', 'stroke-width': 2.4, 'stroke-linecap': 'round' }),
  );
  box.append(svg);
}

/* ── The slide ── */

const DRAW = {
  audio: drawAudio,
  text: drawText,
  image: drawImage,
  shape: drawShape,
  video: drawVideo,
  scripture: drawScripture,
  countdown: drawLiveFace,
  clock: drawLiveFace,
};

/**
 * Draw one slide. Returns the .cs-stage element (1920 x 1080 stage pixels); the caller
 * scales it (fitStage). Never throws on a slide the cleaner keeps.
 * @param {unknown} slide
 * @param {{ assetUrl?: (id: string) => string | Promise<string>, mode?: 'tv'|'edit'|'thumb',
 *   media?: { mount?: (el: HTMLElement, item: object) => void }, scripturePage?: number,
 *   now?: () => number, skew?: number, live?: Record<string, { endsAt?: number, page?: number }>,
 *   autoFit?: boolean, build?: number }} [opts]
 * `build` (12.1): draw the slide at that build state (steps showing); every built item gets
 * `data-build` (its step) and `data-effect`, and one not shown yet `.cs-unbuilt` (hidden).
 * Without it (the editor, thumbnails) the slide is drawn whole.
 * @returns {HTMLElement}
 */
export function renderSlide(slide, opts = {}) {
  const o = opts || {};
  const mode = o.mode === 'tv' || o.mode === 'edit' ? o.mode : 'thumb';
  const s = sanitizeSlide(slide);
  const stage = el('div', 'cs-stage');
  stage.dataset.mode = mode;
  stage.style.width = px(STAGE_W);
  stage.style.height = px(STAGE_H);
  stage.style.backgroundColor = s?.background.color || DEFAULT_BACKGROUND;
  if (!s) return stage;
  stage.dataset.slide = s.id;
  if (s.hidden) stage.dataset.hidden = 'true';

  if (s.background.asset) {
    const bg = picture('cs-bg');
    bg.style.objectFit = s.background.fit || 'cover';
    setAsset(o, s.background.asset, (url) => { bg.src = url; });
    stage.append(bg);
  }

  for (const item of s.items) {
    const box = el('div', 'cs-item');
    box.dataset.kind = item.kind;
    if (mode === 'edit') box.dataset.item = item.id;
    Object.assign(box.style, { left: px(item.x), top: px(item.y), width: px(item.w), height: px(item.h) });
    if (item.rotate) box.style.transform = `rotate(${item.rotate}deg)`;
    if (item.opacity !== undefined) box.style.opacity = String(item.opacity);
    const step = itemStep(s, item);
    if (step) {
      box.dataset.build = String(step);
      box.dataset.effect = item.build.effect;
      if (Number.isFinite(o.build) && step > /** @type {number} */ (o.build)) {
        box.classList.add('cs-unbuilt');
        box.style.visibility = 'hidden';
      }
    }
    try {
      DRAW[item.kind](item, box, { ...o, mode });
    } catch {
      box.replaceChildren(); // one bad item never takes the slide down
    }
    stage.append(box);
  }

  if (o.autoFit !== false && stage.querySelector('[data-fit]')) whenShown(stage, () => settleSlide(stage));
  return stage;
}

/** Run `fn` once the stage is in the document (a few seconds at most), then never again. */
function whenShown(stage, fn) {
  if (typeof requestAnimationFrame !== 'function') return;
  let tries = 0;
  const look = () => {
    if (stage.isConnected) fn();
    else if ((tries += 1) < 300) requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

/**
 * Fit what fits itself (Scripture without a set size) to its box, once the fonts are in.
 * renderSlide calls it when the stage is shown; a caller may await it before a screenshot.
 * Layout sizes ignore the stage's scale, so a thumbnail and the TV fit the same.
 * @param {HTMLElement} stage @returns {Promise<void>}
 */
export async function settleSlide(stage) {
  try { await document.fonts?.ready; } catch { /* fit with what is there */ }
  for (const words of stage.querySelectorAll('.cs-verse-words[data-fit]')) fitWords(/** @type {HTMLElement} */ (words));
}

function fitWords(words) {
  const box = words.parentElement;
  if (!box) return;
  // The room: the box less everything else in it (the reference, the rule, the foot, with
  // their margins). Layout sizes (offsetHeight), so the stage's scale never counts.
  const outer = (e) => {
    const cs = getComputedStyle(e);
    return e.offsetHeight + (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
  };
  const fits = () => {
    const room = box.clientHeight - [...box.children].filter((c) => c !== words).reduce((n, c) => n + outer(/** @type {HTMLElement} */ (c)), 0);
    return words.offsetHeight <= room + 1 && words.scrollWidth <= words.clientWidth + 1;
  };
  let lo = 18;
  let hi = 150;
  for (let i = 0; i < 16; i += 1) {
    const mid = (lo + hi) / 2;
    words.style.fontSize = px(mid);
    if (fits()) lo = mid; else hi = mid;
  }
  words.style.fontSize = px(lo);
}

/**
 * Bring a stage's live items up to the time (countdown m:ss, the clock). The caller ticks
 * it (each frame or each second); it changes only what changed. Returns ms until the next
 * change worth drawing (Infinity when nothing on the stage moves).
 * @param {HTMLElement} stage @param {object} slide the slide drawn @param {object} [opts] as renderSlide's
 */
export function updateLive(stage, slide, opts = {}) {
  const s = sanitizeSlide(slide);
  if (!s) return Infinity;
  let next = Infinity;
  // One .cs-item a slide item, in order (renderSlide draws every item it keeps).
  const boxes = stage.querySelectorAll(':scope > .cs-item');
  s.items.forEach((item, i) => {
    if (item.kind !== 'countdown' && item.kind !== 'clock') return;
    const figures = boxes[i]?.dataset.kind === item.kind ? boxes[i].querySelector('.cs-figures') : null;
    if (!figures) return;
    updateFace(figures, item, opts);
    if (item.kind === 'clock') next = Math.min(next, 60000 - (nowOf(opts) % 60000));
    else {
      const left = countdownLeft(item, opts);
      if (left > 0 && Number.isFinite(Number(opts.live?.[item.id]?.endsAt))) next = Math.min(next, (left % 1) * 1000 || 1000);
    }
  });
  return next;
}

/**
 * Scale a stage into a container, keeping 16:9, centred (letterboxed). `box` is an element
 * (its client size; give it position: relative) or { width, height }. Returns the scale.
 * @param {HTMLElement} stage @param {HTMLElement | { width: number, height: number }} box
 */
export function fitStage(stage, box) {
  // Out of the flow first, so a box sized by its content is measured without the stage.
  stage.style.position = 'absolute';
  const bw = 'clientWidth' in box ? box.clientWidth : Number(box.width) || 0;
  const bh = 'clientHeight' in box ? box.clientHeight : Number(box.height) || 0;
  const scale = Math.max(0, Math.min(bw / STAGE_W, bh / STAGE_H));
  Object.assign(stage.style, {
    position: 'absolute',
    left: px((bw - STAGE_W * scale) / 2),
    top: px((bh - STAGE_H * scale) / 2),
    transformOrigin: '0 0',
    transform: `scale(${scale})`,
  });
  return scale;
}
