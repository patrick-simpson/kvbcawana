// Cast slides (KVBC Awana 12): the ONE module that cleans a slide deck. The format is
// docs/CAST-SLIDES-FORMAT.md section 1 (the contract every part is built against: change
// it there first, then here). The Worker, the editor and the TV all clean with it.
//
// Pure ES module, no imports: the site build copies it beside the Cast pages
// (site/dist-cast/shared/castSlides.js, site/build.mjs) like classroomRemote.js.
//
// The rules, so every reader cleans alike:
//   - Unknown fields are dropped. Optional flags are literal `true` or absent.
//   - A number out of its range is clamped; a number that is not a finite number takes
//     the field's default, except an item's place and size: an item without a real box
//     is dropped.
//   - An id that is not the kind's prefix letter + 10-20 of [a-z0-9] drops what carries
//     it (a deck with a bad id is not a deck: null). A repeated slide id in a deck, or a
//     repeated item id in a slide, drops the later one.
//   - An item missing what makes it that kind (a picture without an asset, a video with
//     neither a YouTube id nor an asset, Scripture without pages, an unknown kind or
//     shape) is dropped. Lists over their limit keep their first entries.
//   - Colours are '#rrggbb' only (kept lowercase). A font is a family NAME (letters,
//     digits, spaces and . _ & + -), never CSS.
//   - Text is plain text, never HTML: renderers set textContent only. Control characters
//     go, except a line break inside a run (Shift+Enter).
//   - A `line` or `arrow` shape is drawn across the middle of its box, left to right (the
//     arrow's head at the right end); `rotate` turns it to any angle.
//   - A slide with no background colour is drawn on the church's cream (DEFAULT_BACKGROUND).

/** The stage every slide is drawn on, in stage pixels (16:9). */
export const STAGE_W = 1920;
export const STAGE_H = 1080;

/** Limits (docs/CAST-SLIDES-FORMAT.md section 1). */
export const SLIDES_DECK_MAX_BYTES = 2 * 1024 * 1024;
export const SLIDES_MAX = 200;
export const SLIDE_ITEMS_MAX = 60;
export const SLIDE_TITLE_MAX = 80;
export const SLIDE_NOTES_MAX = 4000;
export const SLIDE_ITEM_MIN_SIZE = 4;
/** How far off the stage an item may sit, and how big it may be (stage px). */
export const SLIDE_POS_MIN_X = -STAGE_W;
export const SLIDE_POS_MAX_X = 2 * STAGE_W;
export const SLIDE_POS_MIN_Y = -STAGE_H;
export const SLIDE_POS_MAX_Y = 2 * STAGE_H;
export const SLIDE_SIZE_MAX_W = 3 * STAGE_W;
export const SLIDE_SIZE_MAX_H = 3 * STAGE_H;
export const SLIDE_ROTATE_MAX = 360;
export const SLIDE_FONT_MAX = 60;
export const SLIDE_TEXT_SIZE_MIN = 8;
export const SLIDE_TEXT_SIZE_MAX = 600;
export const SLIDE_WEIGHT_MIN = 300;
export const SLIDE_WEIGHT_MAX = 900;
export const SLIDE_LINE_HEIGHT_MIN = 0.6;
export const SLIDE_LINE_HEIGHT_MAX = 3;
export const SLIDE_LETTER_SPACING_MIN = -0.2;
export const SLIDE_LETTER_SPACING_MAX = 1;
export const SLIDE_PARAGRAPHS_MAX = 60;
export const SLIDE_RUNS_MAX = 200;
export const SLIDE_RUN_TEXT_MAX = 2000;
export const SLIDE_RADIUS_MAX = 540;
export const SLIDE_BORDER_MAX = 40;
export const SLIDE_STROKE_MAX = 80;
/** A video's start/end, seconds (a day: far past any real video). */
export const SLIDE_VIDEO_TIME_MAX = 24 * 60 * 60;
export const SLIDE_VOLUME_MAX = 100;
export const SLIDE_SCRIPTURE_REF_MAX = 60;
export const SLIDE_SCRIPTURE_PAGES_MAX = 40;
export const SLIDE_SCRIPTURE_PAGE_MAX = 900;
export const SLIDE_COUNTDOWN_MIN_S = 15;
export const SLIDE_COUNTDOWN_MAX_S = 3600;
export const SLIDE_COUNTDOWN_STEP_S = 15;
export const SLIDE_COUNTDOWN_TITLE_MAX = 60;
/** Motion (12.1): a transition's length, ms, and a build's order. */
export const SLIDE_TRANSITION_MIN_MS = 200;
export const SLIDE_TRANSITION_MAX_MS = 1500;
export const SLIDE_TRANSITION_STEP_MS = 50;
export const SLIDE_BUILD_ORDER_MAX = 60;

/** The kinds, shapes and choices the format knows. */
export const SLIDE_KINDS = ['text', 'image', 'shape', 'video', 'scripture', 'countdown', 'clock', 'audio'];
export const SLIDE_SHAPES = ['rect', 'ellipse', 'line', 'arrow'];
export const SLIDE_VALIGNS = ['top', 'middle', 'bottom'];
export const SLIDE_ALIGNS = ['left', 'center', 'right', 'justify'];
export const SLIDE_FITS = ['cover', 'contain'];
export const SLIDE_VIDEO_ON_END = ['stay', 'next'];
export const SLIDE_SCRIPTURE_VERSIONS = ['KJV', 'ESV'];
export const SLIDE_TRANSITIONS = ['none', 'fade', 'push', 'wipe'];
export const SLIDE_BUILD_EFFECTS = ['appear', 'fade', 'rise'];
/** A slide with no `transition` of its own comes up with this one (the TV's standard). */
export const DEFAULT_TRANSITION = Object.freeze({ kind: 'fade', ms: 400 });

/** The church's look (site/cast/church/church.css). */
export const CHURCH = Object.freeze({
  cream: '#f6f2ea',
  charcoal: '#3a332a',
  tan: '#b9a48e',
  green: '#344f3d',
  sand: '#eee3d7',
  heading: 'Jost',
  body: 'Almarai',
});
export const DEFAULT_FONT = CHURCH.heading;
export const DEFAULT_BACKGROUND = CHURCH.cream;
export const DEFAULT_TEXT_COLOR = CHURCH.charcoal;

/** Ids: a prefix letter + 10-20 of [a-z0-9]. */
export const ID_PREFIX = Object.freeze({ deck: 'd', slide: 's', item: 'i', asset: 'a' });
const ID_BODY = /^[a-z0-9]{10,20}$/;
const YOUTUBE_RE = /^[A-Za-z0-9_-]{11}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const FONT_RE = /^[\p{L}\p{N} ._&+-]+$/u;

/** @param {unknown} v @param {'deck'|'slide'|'item'|'asset'} kind */
export function isId(v, kind) {
  return typeof v === 'string' && v[0] === ID_PREFIX[kind] && ID_BODY.test(v.slice(1));
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
/** A number clamped into [lo, hi]; `dflt` when it is not a finite number. */
function num(v, lo, hi, dflt) {
  if (!finite(v)) return dflt;
  return Math.min(hi, Math.max(lo, v));
}
/** A colour '#rrggbb' (lowercase), or undefined. @param {unknown} v */
export function cleanColor(v) {
  return typeof v === 'string' && COLOR_RE.test(v) ? v.toLowerCase() : undefined;
}
/** A font family name, or undefined. @param {unknown} v */
export function cleanFont(v) {
  if (typeof v !== 'string') return undefined;
  const s = v.replace(/\s+/g, ' ').trim();
  if (!s || s.length > SLIDE_FONT_MAX || !FONT_RE.test(s)) return undefined;
  return s;
}
/** One line of plain text (titles, references). @param {unknown} v @param {number} max */
// The Unicode line and paragraph separators, spelled by code (a literal one ends a regex).
const SEPS = `[${String.fromCharCode(0x2028, 0x2029)}]`;
const ODD_ONE_LINE = new RegExp(`(?:[\\u0000-\\u001f\\u007f-\\u009f]|${SEPS})+`, 'g');
const BREAKS = new RegExp(`\\r\\n?|${SEPS}`, 'g');
function oneLine(v, max) {
  if (typeof v !== 'string') return '';
  return v.replace(ODD_ONE_LINE, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
/** Plain text that may hold line breaks (a run, the notes). @param {unknown} v @param {number} max */
function plain(v, max) {
  if (typeof v !== 'string') return '';
  return v
    .replace(BREAKS, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, '')
    .slice(0, max);
}

/** A slide item's own fields shared by every kind; null without a real id and box. */
function itemBase(v) {
  if (!isId(v.id, 'item') || !SLIDE_KINDS.includes(v.kind)) return null;
  if (![v.x, v.y, v.w, v.h].every(finite)) return null;
  const out = {
    id: v.id,
    kind: v.kind,
    x: num(v.x, SLIDE_POS_MIN_X, SLIDE_POS_MAX_X, 0),
    y: num(v.y, SLIDE_POS_MIN_Y, SLIDE_POS_MAX_Y, 0),
    w: num(v.w, SLIDE_ITEM_MIN_SIZE, SLIDE_SIZE_MAX_W, SLIDE_ITEM_MIN_SIZE),
    h: num(v.h, SLIDE_ITEM_MIN_SIZE, SLIDE_SIZE_MAX_H, SLIDE_ITEM_MIN_SIZE),
  };
  const rotate = num(v.rotate, -SLIDE_ROTATE_MAX, SLIDE_ROTATE_MAX, 0);
  if (rotate !== 0) out.rotate = rotate;
  const opacity = num(v.opacity, 0, 1, 1);
  if (opacity !== 1) out.opacity = opacity;
  if (v.locked === true) out.locked = true;
  // A build (12.1): hidden until Next reveals it. Never on a sound (it starts with its slide).
  const build = cleanBuild(v.build);
  if (build && out.kind !== 'audio') out.build = build;
  return out;
}

/** A build `{order, effect}`, or undefined. @param {unknown} v */
function cleanBuild(v) {
  if (!isObj(v) || !finite(v.order)) return undefined;
  const order = Math.round(num(v.order, 1, SLIDE_BUILD_ORDER_MAX, 1));
  const effect = SLIDE_BUILD_EFFECTS.includes(v.effect) ? v.effect : 'appear';
  return { order, effect };
}

/** A transition `{kind, ms}`, or undefined. @param {unknown} v */
function cleanTransition(v) {
  if (!isObj(v) || !SLIDE_TRANSITIONS.includes(v.kind)) return undefined;
  const raw = num(v.ms, SLIDE_TRANSITION_MIN_MS, SLIDE_TRANSITION_MAX_MS, DEFAULT_TRANSITION.ms);
  const ms = Math.min(SLIDE_TRANSITION_MAX_MS, Math.max(SLIDE_TRANSITION_MIN_MS, Math.round(raw / SLIDE_TRANSITION_STEP_MS) * SLIDE_TRANSITION_STEP_MS));
  return { kind: v.kind, ms };
}

/** An optional font/size/colour trio (runs, Scripture, the live items). */
function optStyle(v, out, { size = false } = {}) {
  const font = cleanFont(v.font);
  if (font) out.font = font;
  if (size && finite(v.size)) out.size = num(v.size, SLIDE_TEXT_SIZE_MIN, SLIDE_TEXT_SIZE_MAX, 0);
  const color = cleanColor(v.color);
  if (color) out.color = color;
  return out;
}

function cleanRun(v) {
  if (!isObj(v)) return null;
  const out = { text: plain(v.text, SLIDE_RUN_TEXT_MAX) };
  if (v.bold === true) out.bold = true;
  if (v.italic === true) out.italic = true;
  if (v.underline === true) out.underline = true;
  return optStyle(v, out, { size: true });
}

function cleanParagraph(v) {
  if (!isObj(v)) return null;
  const align = SLIDE_ALIGNS.includes(v.align) ? v.align : 'left';
  const runs = Array.isArray(v.runs) ? v.runs.slice(0, SLIDE_RUNS_MAX).map(cleanRun).filter(Boolean) : [];
  return { align, runs };
}

function cleanText(v, out) {
  out.valign = SLIDE_VALIGNS.includes(v.valign) ? v.valign : 'top';
  out.font = cleanFont(v.font) || DEFAULT_FONT;
  out.size = num(v.size, SLIDE_TEXT_SIZE_MIN, SLIDE_TEXT_SIZE_MAX, 64);
  out.weight = Math.round(num(v.weight, SLIDE_WEIGHT_MIN, SLIDE_WEIGHT_MAX, 400) / 100) * 100;
  out.color = cleanColor(v.color) || DEFAULT_TEXT_COLOR;
  out.lineHeight = num(v.lineHeight, SLIDE_LINE_HEIGHT_MIN, SLIDE_LINE_HEIGHT_MAX, 1.2);
  out.letterSpacing = num(v.letterSpacing, SLIDE_LETTER_SPACING_MIN, SLIDE_LETTER_SPACING_MAX, 0);
  if (v.caps === true) out.caps = true;
  out.paragraphs = Array.isArray(v.paragraphs)
    ? v.paragraphs.slice(0, SLIDE_PARAGRAPHS_MAX).map(cleanParagraph).filter(Boolean)
    : [];
  return out;
}

function cleanCrop(v) {
  if (!isObj(v) || ![v.x, v.y, v.w, v.h].every(finite)) return undefined;
  const x = num(v.x, 0, 1, 0);
  const y = num(v.y, 0, 1, 0);
  const w = Math.min(num(v.w, 0, 1, 1), 1 - x);
  const h = Math.min(num(v.h, 0, 1, 1), 1 - y);
  if (w < 0.001 || h < 0.001) return undefined;
  if (x === 0 && y === 0 && w === 1 && h === 1) return undefined;
  return { x, y, w, h };
}

function cleanImage(v, out) {
  if (!isId(v.asset, 'asset')) return null;
  out.asset = v.asset;
  out.fit = SLIDE_FITS.includes(v.fit) ? v.fit : 'cover';
  const crop = cleanCrop(v.crop);
  if (crop) out.crop = crop;
  const radius = num(v.radius, 0, SLIDE_RADIUS_MAX, 0);
  if (radius > 0) out.radius = radius;
  if (isObj(v.border)) {
    const color = cleanColor(v.border.color);
    const width = num(v.border.width, 0, SLIDE_BORDER_MAX, 0);
    if (color && width > 0) out.border = { color, width };
  }
  return out;
}

function cleanShape(v, out) {
  if (!SLIDE_SHAPES.includes(v.shape)) return null;
  out.shape = v.shape;
  if (v.fill === null) out.fill = null;
  else {
    const fill = cleanColor(v.fill);
    if (fill) out.fill = fill;
  }
  const stroke = cleanColor(v.stroke);
  if (stroke) out.stroke = stroke;
  if (finite(v.strokeWidth)) out.strokeWidth = num(v.strokeWidth, 0, SLIDE_STROKE_MAX, 0);
  if (v.shape === 'rect') {
    const radius = num(v.radius, 0, SLIDE_RADIUS_MAX, 0);
    if (radius > 0) out.radius = radius;
  }
  return out;
}

function cleanVideo(v, out) {
  if (typeof v.youtube === 'string' && YOUTUBE_RE.test(v.youtube)) out.youtube = v.youtube;
  else if (isId(v.asset, 'asset')) out.asset = v.asset;
  else return null;
  const start = num(v.start, 0, SLIDE_VIDEO_TIME_MAX, 0);
  if (start > 0) out.start = start;
  if (finite(v.end)) {
    const end = num(v.end, 0, SLIDE_VIDEO_TIME_MAX, 0);
    if (end > start) out.end = end;
  }
  if (v.muted === true) out.muted = true;
  if (finite(v.volume)) out.volume = Math.round(num(v.volume, 0, SLIDE_VOLUME_MAX, SLIDE_VOLUME_MAX));
  if (v.loop === true) out.loop = true;
  out.onEnd = SLIDE_VIDEO_ON_END.includes(v.onEnd) ? v.onEnd : 'stay';
  return out;
}

function cleanScripture(v, out) {
  const ref = oneLine(v.ref, SLIDE_SCRIPTURE_REF_MAX);
  if (!ref || !Array.isArray(v.pages)) return null;
  const pages = v.pages.slice(0, SLIDE_SCRIPTURE_PAGES_MAX).map((p) => oneLine(p, SLIDE_SCRIPTURE_PAGE_MAX)).filter(Boolean);
  if (!pages.length) return null;
  const version = SLIDE_SCRIPTURE_VERSIONS.includes(v.version) ? v.version : 'KJV';
  // The label is made here, never taken as sent (as classroomRemote's Scripture item).
  Object.assign(out, { ref, version, label: `${ref} (${version})`, pages });
  return optStyle(v, out, { size: true });
}

function cleanCountdown(v, out) {
  const raw = num(v.seconds, SLIDE_COUNTDOWN_MIN_S, SLIDE_COUNTDOWN_MAX_S, 300);
  out.seconds = Math.min(SLIDE_COUNTDOWN_MAX_S, Math.max(SLIDE_COUNTDOWN_MIN_S, Math.round(raw / SLIDE_COUNTDOWN_STEP_S) * SLIDE_COUNTDOWN_STEP_S));
  const title = oneLine(v.title, SLIDE_COUNTDOWN_TITLE_MAX);
  if (title) out.title = title;
  return optStyle(v, out);
}

function cleanAudio(v, out) {
  if (!isId(v.asset, 'asset')) return null;
  out.asset = v.asset;
  if (finite(v.volume)) {
    const volume = Math.round(num(v.volume, 0, SLIDE_VOLUME_MAX, SLIDE_VOLUME_MAX));
    if (volume !== SLIDE_VOLUME_MAX) out.volume = volume;
  }
  if (v.loop === true) out.loop = true;
  if (v.keep === true) out.keep = true;
  return out;
}

/**
 * A slide item, cleaned; null when it cannot be one. (Named sanitizeItem in the contract;
 * not classroomRemote's sanitizeItem, which is a Cast/Sparks stage item.)
 * @param {unknown} v
 */
export function sanitizeSlideItem(v) {
  if (!isObj(v)) return null;
  const out = itemBase(v);
  if (!out) return null;
  switch (out.kind) {
    case 'text': return cleanText(v, out);
    case 'image': return cleanImage(v, out);
    case 'shape': return cleanShape(v, out);
    case 'video': return cleanVideo(v, out);
    case 'scripture': return cleanScripture(v, out);
    case 'countdown': return cleanCountdown(v, out);
    case 'clock': return optStyle(v, out);
    case 'audio': return cleanAudio(v, out);
    default: return null;
  }
}
export { sanitizeSlideItem as sanitizeItem };

/** A slide, cleaned; null without a real id. @param {unknown} v */
export function sanitizeSlide(v) {
  if (!isObj(v) || !isId(v.id, 'slide')) return null;
  const out = { id: v.id };
  if (v.hidden === true) out.hidden = true;
  const notes = plain(v.notes, SLIDE_NOTES_MAX).trim();
  if (notes) out.notes = notes;
  const bg = {};
  const b = isObj(v.background) ? v.background : {};
  const color = cleanColor(b.color);
  if (color) bg.color = color;
  if (isId(b.asset, 'asset')) {
    bg.asset = b.asset;
    bg.fit = SLIDE_FITS.includes(b.fit) ? b.fit : 'cover';
  }
  out.background = bg;
  const transition = cleanTransition(v.transition);
  if (transition) out.transition = transition;
  const seen = new Set();
  out.items = [];
  if (Array.isArray(v.items)) {
    for (const raw of v.items) {
      if (out.items.length >= SLIDE_ITEMS_MAX) break;
      const item = sanitizeSlideItem(raw);
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      out.items.push(item);
    }
  }
  return out;
}

/** A deck, cleaned; null when it is not a deck (no real id, or another format version). @param {unknown} v */
export function sanitizeDeck(v) {
  if (!isObj(v) || !isId(v.id, 'deck')) return null;
  if (v.v !== undefined && v.v !== 1) return null;
  const at = typeof v.updatedAt === 'string' ? Date.parse(v.updatedAt) : NaN;
  const out = {
    v: 1,
    id: v.id,
    title: oneLine(v.title, SLIDE_TITLE_MAX) || 'Untitled',
    rev: Number.isSafeInteger(v.rev) && v.rev > 0 ? v.rev : 0,
    updatedAt: Number.isFinite(at) ? new Date(at).toISOString() : '',
    slides: [],
  };
  const seen = new Set();
  if (Array.isArray(v.slides)) {
    for (const raw of v.slides) {
      if (out.slides.length >= SLIDES_MAX) break;
      const slide = sanitizeSlide(raw);
      if (!slide || seen.has(slide.id)) continue;
      seen.add(slide.id);
      out.slides.push(slide);
    }
  }
  return out;
}

/* ── Motion (12.1): transitions and builds, read the same by the TV, the Worker and the editor ── */

/** The transition a slide comes up with: its own, else DEFAULT_TRANSITION. @param {any} slide */
export function slideTransition(slide) {
  const t = isObj(slide) ? cleanTransition(slide.transition) : undefined;
  return t || { ...DEFAULT_TRANSITION };
}

/** The slide's build steps: its built items' distinct orders, lowest first. @param {any} slide */
export function buildSteps(slide) {
  if (!isObj(slide) || !Array.isArray(slide.items)) return [];
  const orders = new Set();
  for (const it of slide.items) {
    if (!isObj(it) || it.kind === 'audio') continue;
    const b = cleanBuild(it.build);
    if (b) orders.add(b.order);
  }
  return [...orders].sort((a, b) => a - b);
}

/** How many build steps a slide has (0 = none). @param {any} slide */
export function buildCount(slide) {
  return buildSteps(slide).length;
}

/** The step (1-based) that reveals an item; 0 when it is not built. @param {any} slide @param {any} item */
export function itemStep(slide, item) {
  if (!isObj(item) || item.kind === 'audio') return 0;
  const b = cleanBuild(item.build);
  return b ? buildSteps(slide).indexOf(b.order) + 1 : 0;
}

/** Whether an item shows at build state `build` (steps showing). @param {any} slide @param {any} item @param {number} build */
export function isBuilt(slide, item, build) {
  const step = itemStep(slide, item);
  return step === 0 || step <= (Number.isFinite(build) ? build : Infinity);
}

/** The deck's size as stored: the bytes of its JSON (UTF-8). @param {unknown} deck */
export function deckBytes(deck) {
  const s = JSON.stringify(deck) ?? '';
  let n = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) { n += 4; i += 1; }
    else n += 3;
  }
  return n;
}

/** Over the stored limit (the Worker refuses it; the editor warns before). @param {unknown} deck */
export function deckTooBig(deck) {
  return deckBytes(deck) > SLIDES_DECK_MAX_BYTES;
}

/** Every asset a deck refers to (backgrounds, pictures, video files), once each. @param {unknown} deck */
export function deckAssets(deck) {
  const d = sanitizeDeck(deck);
  const out = new Set();
  for (const s of d?.slides ?? []) {
    if (s.background.asset) out.add(s.background.asset);
    for (const it of s.items) if (it.asset) out.add(it.asset);
  }
  return [...out];
}

/* ── Ids and new decks (pure: the random source is passed in) ── */

const ID_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
export const ID_LENGTH = 16;

/**
 * A fresh id: the kind's prefix + 16 of [a-z0-9]. `random` returns [0, 1) like Math.random
 * (tests pass a seeded one; the pages may pass one built on crypto.getRandomValues).
 * @param {'deck'|'slide'|'item'|'asset'} kind @param {() => number} [random]
 */
export function newId(kind, random = Math.random) {
  let s = ID_PREFIX[kind];
  for (let i = 0; i < ID_LENGTH; i += 1) {
    const r = random();
    const k = Math.floor((Number.isFinite(r) ? Math.min(Math.max(r, 0), 0.999999) : 0) * ID_CHARS.length);
    s += ID_CHARS[k];
  }
  return s;
}
/** @param {() => number} [random] */
export const newDeckId = (random) => newId('deck', random);
/** @param {() => number} [random] */
export const newSlideId = (random) => newId('slide', random);
/** @param {() => number} [random] */
export const newItemId = (random) => newId('item', random);
/** @param {() => number} [random] */
export const newAssetId = (random) => newId('asset', random);

/** A text item of one paragraph of one run (the layouts' building block). */
function textItem(random, box, words, style) {
  const { align = 'center', ...rest } = style;
  return {
    id: newItemId(random), kind: 'text', ...box,
    valign: 'middle', font: CHURCH.heading, size: 64, weight: 400, color: CHURCH.charcoal,
    lineHeight: 1.15, letterSpacing: 0, ...rest,
    paragraphs: String(words).split('\n').map((line) => ({ align, runs: [{ text: line }] })),
  };
}
/** The short tan rule under a kicker (the TV's verse and face look). */
function rule(random, cx, y, color = CHURCH.tan) {
  return { id: newItemId(random), kind: 'shape', shape: 'line', x: cx - 64, y: y - 6, w: 128, h: 12, stroke: color, strokeWidth: 6 };
}
const kicker = (random, box, words, color = CHURCH.tan) =>
  textItem(random, box, words, { size: 44, weight: 500, color, letterSpacing: 0.2, caps: true, lineHeight: 1 });

/** The ready layouts (the design: Title, Title + text, Picture, Verse, Video, Blank), in the church's look. */
export const LAYOUTS = Object.freeze([
  { id: 'title', name: 'Title' },
  { id: 'title-text', name: 'Title + text' },
  { id: 'picture', name: 'Picture' },
  { id: 'verse', name: 'Verse' },
  { id: 'video', name: 'Video' },
  { id: 'blank', name: 'Blank' },
]);

/**
 * A new slide in one of LAYOUTS (an unknown id = Blank). The Picture and Video layouts hold
 * a sand placeholder box where the editor puts the chosen picture or video.
 * @param {string} layout @param {() => number} [random]
 */
export function layoutSlide(layout, random = Math.random) {
  const slide = { id: newSlideId(random), background: { color: CHURCH.cream }, items: [] };
  const C = STAGE_W / 2;
  if (layout === 'title') {
    slide.background.color = CHURCH.green;
    slide.items.push(
      kicker(random, { x: 160, y: 330, w: 1600, h: 64 }, 'Kicker'),
      rule(random, C, 424),
      textItem(random, { x: 160, y: 450, w: 1600, h: 190 }, 'Title', { size: 150, weight: 600, color: CHURCH.cream, letterSpacing: -0.01 }),
      textItem(random, { x: 160, y: 650, w: 1600, h: 90 }, 'A line under the title', { font: CHURCH.body, size: 56, color: CHURCH.sand }),
    );
  } else if (layout === 'title-text') {
    slide.items.push(
      kicker(random, { x: 160, y: 140, w: 1600, h: 60 }, 'Kicker'),
      textItem(random, { x: 160, y: 210, w: 1600, h: 150 }, 'Title', { align: 'left', valign: 'top', size: 110, weight: 600 }),
      textItem(random, { x: 160, y: 400, w: 1600, h: 540 }, 'Text', { align: 'left', valign: 'top', font: CHURCH.body, size: 56, lineHeight: 1.4 }),
    );
    slide.items[0].paragraphs[0].align = 'left';
  } else if (layout === 'picture') {
    slide.items.push(
      kicker(random, { x: 140, y: 380, w: 700, h: 60 }, 'Kicker'),
      textItem(random, { x: 140, y: 450, w: 700, h: 260 }, 'Title', { align: 'left', valign: 'top', size: 104, weight: 600 }),
      { id: newItemId(random), kind: 'shape', shape: 'rect', x: 920, y: 140, w: 860, h: 800, fill: CHURCH.sand, radius: 24 },
    );
    slide.items[0].paragraphs[0].align = 'left';
  } else if (layout === 'verse') {
    slide.items.push({
      id: newItemId(random), kind: 'scripture', x: 160, y: 110, w: 1600, h: 860,
      ref: 'Psalm 119:105', version: 'KJV', label: 'Psalm 119:105 (KJV)',
      pages: ['[105] Thy word is a lamp unto my feet, and a light unto my path.'],
    });
  } else if (layout === 'video') {
    slide.items.push(
      kicker(random, { x: 160, y: 120, w: 1600, h: 70 }, 'Video', CHURCH.charcoal),
      { id: newItemId(random), kind: 'shape', shape: 'rect', x: 400, y: 230, w: 1120, h: 630, fill: CHURCH.charcoal, radius: 16 },
    );
  }
  return slide;
}

/**
 * A new deck: one Title slide. The Worker gives a POSTed deck its own id; the id here makes
 * the deck valid as it stands (an offline draft, a test).
 * @param {string} [title] @param {() => number} [random]
 */
export function blankDeck(title = '', random = Math.random) {
  return {
    v: 1,
    id: newDeckId(random),
    title: oneLine(title, SLIDE_TITLE_MAX) || 'Untitled',
    rev: 0,
    updatedAt: '',
    slides: [layoutSlide('title', random)],
  };
}
