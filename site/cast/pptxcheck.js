// The PowerPoint check (owner 2026-12-02, for the one-time visitor: "clean and intuitive and not
// buggy"): after a visitor chooses a .pptx, it is read HERE, in the browser, while it uploads,
// and once the slides are ready a short plain report says only what matters: how many slides,
// a video or sound inside the PowerPoint (it will not play on the TV), animations (they show as
// finished slides), hidden slides left out, fonts the cloud does not have (replaced with similar
// ones; never said when the lobby computer's own PowerPoint made the slides, where the fonts are
// almost always there), a very large file.
//
// Pure: no DOM, no network, no package. A small zip reader (the central directory, then each
// part it needs inflated with the platform's own DecompressionStream('deflate-raw'); a video or
// picture inside is never inflated, only listed). A .ppt, .odp or PDF is not checked. NOTHING is
// uploaded for it: the check is local, and it never changes the file that is sent.
// Tests site/test/castVisitor.test.mjs (a .pptx built in the test).

/** An XML part read at most this big (a slide is a few KB; a huge one is skipped, not read). */
export const PART_MAX_BYTES = 8 * 1024 * 1024;
/** Every part read from one deck, inflated together: past this the deck is too large to check. */
export const INFLATE_TOTAL_MAX = 64 * 1024 * 1024;
/** A PowerPoint over this is "big" in the report (the limit is 40 MB). */
export const BIG_PPTX_BYTES = 25 * 1024 * 1024;

/**
 * The faces the cloud's LibreOffice has (cast-convert.yml: Carlito, Caladea, Liberation, DejaVu,
 * Noto) and the Microsoft faces it swaps for their metric twins (Calibri -> Carlito, Cambria ->
 * Caladea, Arial / Helvetica -> Liberation Sans, Times New Roman -> Liberation Serif, Courier
 * New -> Liberation Mono, Arial Narrow -> Liberation Sans Narrow): these come out looking right.
 * Lower case.
 */
export const CLOUD_FONTS = Object.freeze([
  'calibri', 'calibri light', 'carlito', 'cambria', 'cambria math', 'caladea',
  'arial', 'arial narrow', 'arial black', 'helvetica', 'helvetica neue', 'times new roman', 'times', 'courier new', 'courier',
  'symbol', 'wingdings',
]);
const CLOUD_PREFIXES = ['liberation ', 'dejavu ', 'noto '];

/** A face the cloud draws as it should. @param {string} name */
export function cloudHasFont(name) {
  const n = String(name || '').trim().toLowerCase();
  return !n || CLOUD_FONTS.includes(n) || CLOUD_PREFIXES.some((p) => n.startsWith(p));
}

const le16 = (b, i) => b[i] | (b[i + 1] << 8);
const le32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;

/**
 * A zip's entries from its central directory: name -> { method, size, csize, offset }, or null
 * when it is not a zip.
 * @param {Uint8Array} b
 */
export function zipIndex(b) {
  if (!(b instanceof Uint8Array) || b.length < 22) return null;
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i -= 1) {
    if (le32(b, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const count = le16(b, eocd + 10);
  let at = le32(b, eocd + 16);
  const dec = new TextDecoder();
  /** @type {Map<string, { method: number, size: number, csize: number, offset: number }>} */
  const out = new Map();
  for (let n = 0; n < count; n += 1) {
    if (at + 46 > b.length || le32(b, at) !== 0x02014b50) return null;
    const nameLen = le16(b, at + 28);
    const name = dec.decode(b.subarray(at + 46, at + 46 + nameLen));
    out.set(name, { method: le16(b, at + 10), csize: le32(b, at + 20), size: le32(b, at + 24), offset: le32(b, at + 42) });
    at += 46 + nameLen + le16(b, at + 30) + le16(b, at + 32);
  }
  return out;
}

/**
 * A deck whose parts inflate past the caps. Its check stops here, and checkPptx answers null
 * (no check), the same as for a file that is not a PowerPoint.
 */
class DeckTooLarge extends Error {}

/**
 * Bytes inflated with the platform's DecompressionStream (deflate-raw), at most `cap`: the
 * output is counted as it comes, so a zip bomb stops at the cap whatever the zip's own sizes say.
 * @param {Uint8Array} data @param {number} cap
 */
async function inflate(data, cap) {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > cap) { reader.cancel().catch(() => {}); throw new DeckTooLarge('inflated past the cap'); }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.byteLength; }
  return out;
}

/**
 * One part's text, or null (missing, too big to read, damaged). The `budget` is the deck's
 * remaining inflated bytes, shared by every part read: past it, or past a part's own cap, the
 * deck is DeckTooLarge. The central directory's size is only a hint and is never trusted.
 * @param {Uint8Array} b @param {ReturnType<typeof zipIndex>} index @param {string} name
 * @param {{ left: number }} [budget]
 */
export async function zipText(b, index, name, budget = { left: INFLATE_TOTAL_MAX }) {
  const e = index && index.get(name);
  if (!e || e.size > PART_MAX_BYTES || e.offset + 30 > b.length || le32(b, e.offset) !== 0x04034b50) return null;
  const start = e.offset + 30 + le16(b, e.offset + 26) + le16(b, e.offset + 28);
  const data = b.subarray(start, start + e.csize);
  const cap = Math.min(PART_MAX_BYTES, budget.left);
  let bytes;
  try {
    if (e.method === 0) {
      if (data.length > cap) throw new DeckTooLarge('stored part past the cap');
      bytes = data;
    } else if (e.method === 8) {
      bytes = await inflate(data, cap);
    } else {
      return null;
    }
  } catch (err) {
    if (err instanceof DeckTooLarge) throw err;
    return null; // damaged
  }
  budget.left -= bytes.length;
  return new TextDecoder().decode(bytes);
}

/** A path joined to a folder, `..` taken out ("ppt/slides" + "../media/a.mp4" = "ppt/media/a.mp4"). */
function resolve(dir, target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = dir ? dir.split('/') : [];
  for (const p of target.split('/')) {
    if (p === '..') parts.pop();
    else if (p && p !== '.') parts.push(p);
  }
  return parts.join('/');
}

/** A relationships part: [{ id, type, target }] (target resolved against `dir`, an external link left as it is). */
function rels(xml, dir) {
  const out = [];
  for (const m of String(xml || '').matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]*)"/.exec(m[0])?.[1] || '';
    const type = /\bType="([^"]*)"/.exec(m[0])?.[1] || '';
    const raw = /\bTarget="([^"]*)"/.exec(m[0])?.[1] || '';
    const external = /\bTargetMode="External"/.test(m[0]);
    out.push({ id, type, target: external ? raw : resolve(dir, raw), external });
  }
  return out;
}

const VIDEO_EXT = /\.(mp4|m4v|mov|wmv|avi|mpe?g|webm|mkv|asf)$/i;
const AUDIO_EXT = /\.(mp3|m4a|wav|wma|aac|ogg|mid|midi|aiff?)$/i;
const ANIM_CLASSES = /\bpresetClass="(entr|emph|exit|path)"/;
const FONT_RE = /<a:latin\b[^>]*\btypeface="([^"]*)"/g;

/** Faces named in an XML part (theme references like +mn-lt left out). @param {string} xml */
function fontsIn(xml) {
  const out = [];
  for (const m of String(xml || '').matchAll(FONT_RE)) {
    const f = m[1].replace(/&amp;/g, '&').trim();
    if (f && !f.startsWith('+')) out.push(f);
  }
  return out;
}

/**
 * Everything the report needs from a .pptx, or null when it is not one (not a zip, no
 * presentation). Slide numbers count the SHOWN slides only, as the TV's slides do (a hidden
 * slide is left out of the PDF).
 * @param {Uint8Array} bytes
 * @returns {Promise<null | { slides: number, hidden: number, videos: number[], audio: number[], animations: number[], fonts: string[], embedded: string[], bytes: number }>}
 */
export async function checkPptx(bytes) {
  try {
    return await readPptx(bytes, { left: INFLATE_TOTAL_MAX });
  } catch (err) {
    if (err instanceof DeckTooLarge) return null;
    throw err;
  }
}

/** @param {Uint8Array} bytes @param {{ left: number }} budget */
async function readPptx(bytes, budget) {
  const index = zipIndex(bytes);
  if (!index) return null;
  const pres = await zipText(bytes, index, 'ppt/presentation.xml', budget);
  if (!pres) return null;
  const presRels = rels(await zipText(bytes, index, 'ppt/_rels/presentation.xml.rels', budget), 'ppt');
  const byId = new Map(presRels.map((r) => [r.id, r]));
  const order = [...pres.matchAll(/<p:sldId\b[^>]*\br:id="([^"]*)"/g)].map((m) => byId.get(m[1])?.target).filter(Boolean);
  const report = { slides: 0, hidden: 0, videos: /** @type {number[]} */ ([]), audio: /** @type {number[]} */ ([]), animations: /** @type {number[]} */ ([]), fonts: /** @type {string[]} */ ([]), embedded: /** @type {string[]} */ ([]), bytes: bytes.length };
  const faces = new Map();
  const note = (f) => { const k = f.toLowerCase(); if (!faces.has(k)) faces.set(k, f); };
  for (const path of order) {
    const xml = await zipText(bytes, index, path, budget);
    if (xml === null) continue;
    if (/<p:sld\b[^>]*\bshow="(0|false)"/.test(xml)) { report.hidden += 1; continue; }
    report.slides += 1;
    const n = report.slides;
    const dir = path.slice(0, path.lastIndexOf('/'));
    const file = path.slice(path.lastIndexOf('/') + 1);
    const sr = rels(await zipText(bytes, index, `${dir}/_rels/${file}.rels`, budget), dir);
    let video = /<a:videoFile\b|<p14:media\b/.test(xml) && sr.some((r) => VIDEO_EXT.test(r.target));
    let audio = /<a:audioFile\b|<a:wavAudioFile\b/.test(xml);
    for (const r of sr) {
      if (/\/video$/.test(r.type) || (/\/media$/.test(r.type) && VIDEO_EXT.test(r.target))) video = true;
      if (/\/audio$/.test(r.type) || (/\/media$/.test(r.type) && AUDIO_EXT.test(r.target))) audio = true;
    }
    // A video the PowerPoint only links to (a file on the presenter's own computer) cannot play either.
    if (video) report.videos.push(n);
    if (audio && !video) report.audio.push(n);
    const timing = /<p:timing\b[\s\S]*<\/p:timing>/.exec(xml);
    if (timing && ANIM_CLASSES.test(timing[0])) report.animations.push(n);
    for (const f of fontsIn(xml)) note(f);
  }
  // The theme's two faces (headings and body), which most slides use without naming them.
  const theme = presRels.find((r) => /\/theme$/.test(r.type));
  if (theme) {
    const tx = await zipText(bytes, index, theme.target, budget);
    for (const which of ['majorFont', 'minorFont']) {
      const part = new RegExp(`<a:${which}\\b[\\s\\S]*?</a:${which}>`).exec(tx || '');
      const face = part && /<a:latin\b[^>]*\btypeface="([^"]*)"/.exec(part[0]);
      if (face && face[1]) note(face[1]);
    }
  }
  for (const m of pres.matchAll(/<p:embeddedFont\b[\s\S]*?<p:font\b[^>]*\btypeface="([^"]*)"/g)) if (m[1]) report.embedded.push(m[1]);
  report.fonts = [...faces.values()].filter((f) => !cloudHasFont(f)).sort((a, b) => a.localeCompare(b));
  return report;
}

/** "Slide 4" / "Slides 3, 7" / "Slides 2, 4 and 9" (at most 6 named, then "and N more"). @param {number[]} list */
export function slidesWords(list) {
  const n = list.length;
  if (n === 1) return `Slide ${list[0]}`;
  const shown = list.slice(0, 6);
  const more = n - shown.length;
  if (more > 0) return `Slides ${shown.join(', ')} and ${more} more`;
  return `Slides ${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
}

/** "Montserrat" / "Montserrat and Aptos" / "Aptos, Lato and Montserrat". @param {string[]} names */
function listWords(names) {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/**
 * The report card's words: the head ("12 slides ready") and only the things that matter.
 * `where` = who made the slides: 'lobby' (the lobby computer's own PowerPoint: fonts are not
 * mentioned) or 'cloud' (LibreOffice: fonts it lacks are). Each line names its slides.
 * @param {NonNullable<Awaited<ReturnType<typeof checkPptx>>>} r
 * @param {{ where?: string, pages?: number }} [o] pages = the slides the PDF really has, when known
 * @returns {{ head: string, lines: { kind: string, text: string, slides?: number[] }[], ok: boolean }}
 */
export function checkWords(r, o = {}) {
  const count = Number.isInteger(o.pages) && o.pages > 0 ? o.pages : r.slides;
  const head = `${count} ${count === 1 ? 'slide' : 'slides'} ready`;
  const lines = [];
  const isAre = (l) => (l.length === 1 ? 'has' : 'have');
  if (r.videos.length) {
    lines.push({ kind: 'video', slides: r.videos, text: `${slidesWords(r.videos)} ${isAre(r.videos)} a video inside the PowerPoint: it won’t play on the TV. Send the video on its own (A video → a file).` });
  }
  if (r.audio.length) {
    lines.push({ kind: 'audio', slides: r.audio, text: `${slidesWords(r.audio)} ${isAre(r.audio)} a sound inside the PowerPoint: it won’t play on the TV. To play it, send it as a video or share your screen.` });
  }
  if (r.animations.length) {
    lines.push({ kind: 'animation', slides: r.animations, text: `${slidesWords(r.animations)} ${isAre(r.animations)} animations: they show as finished slides.` });
  }
  if (r.hidden) {
    lines.push({ kind: 'hidden', text: r.hidden === 1 ? '1 hidden slide was left out.' : `${r.hidden} hidden slides were left out.` });
  }
  if (o.where !== 'lobby') {
    const embedded = r.embedded.filter((f) => !cloudHasFont(f));
    const missing = r.fonts.filter((f) => !embedded.some((e) => e.toLowerCase() === f.toLowerCase()));
    if (missing.length) lines.push({ kind: 'fonts', text: `Fonts we don’t have (${listWords(missing.slice(0, 4))}${missing.length > 4 ? ' and others' : ''}) were replaced with similar ones.` });
    if (embedded.length) lines.push({ kind: 'fonts', text: `Fonts saved inside the PowerPoint (${listWords(embedded.slice(0, 4))}) can’t be used here, so similar ones were used.` });
  }
  if (r.bytes > BIG_PPTX_BYTES) {
    lines.push({ kind: 'big', text: `This file is big (${Math.round(r.bytes / (1024 * 1024))} MB), so it took a while to send. Next time, Compress Pictures in PowerPoint makes it smaller.` });
  }
  return { head, lines, ok: lines.length === 0 };
}
