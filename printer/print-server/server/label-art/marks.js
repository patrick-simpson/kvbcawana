'use strict';
// The clubs' official marks, printed white on the black hill of a name tag. Their shapes and
// proportions are Awana's own and are never touched; only which side is ink changes.
//
// A plain negative works for T&T, Trek and Journey. Puggles, Cubbies and Sparks have a face, and
// a negative face is a black one with white eyes, so for those three only the letters and the
// faces are left white, as in the mark in color.
const { createCanvas, loadImage } = require('@napi-rs/canvas');
const brand = require('../../brand');

const WITH_FACE = new Set(['puggle', 'cubbie', 'spark']);
const SOURCE_SIDE = 1400;        // drawn once this big, then cut down to the printer's dots
// Letters under this share of the picture are the small words ("Awana Clubs", the trademark sign).
const SMALL_PART = 0.004;

const LIT = 95;                  // of 255: a dot a third covered prints, so the small words stay whole

// ── Which parts are white in a mark with a face ─────────────────────────────

/** Every see-through pixel you can reach from the outside. */
function outsideOf(ink, w, h) {
  const n = w * h, out = new Uint8Array(n), todo = new Int32Array(n);
  let top = 0;
  const visit = (i) => { if (!out[i] && !ink[i]) { out[i] = 1; todo[top++] = i; } };
  visit(0);
  while (top) {
    const i = todo[--top], x = i % w;
    if (x) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i < n - w) visit(i + w);
  }
  return out;
}

/** The separate pieces of ink: which piece each pixel is in, and each piece's size and box. */
function piecesOf(ink, outside, w, h) {
  const n = w * h, piece = new Int32Array(n).fill(-1), todo = new Int32Array(n), list = [];
  for (let start = 0; start < n; start++) {
    if (!ink[start] || piece[start] >= 0) continue;
    const p = { size: 0, onEdge: false, x0: w, x1: 0, y0: h, y1: 0 };
    let top = 0;
    piece[start] = list.length; todo[top++] = start;
    while (top) {
      const i = todo[--top], x = i % w, y = (i / w) | 0;
      p.size++;
      if (x < p.x0) p.x0 = x; if (x > p.x1) p.x1 = x;
      if (y < p.y0) p.y0 = y; if (y > p.y1) p.y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const j = i + dy * w + dx;
        if (j < 0 || j >= n) continue;
        if (outside[j]) p.onEdge = true;
        if (ink[j] && piece[j] < 0) { piece[j] = list.length; todo[top++] = j; }
      }
    }
    list.push(p);
  }
  return { piece, list };
}

/** The drawing's black outline goes, and what it held (letters, faces) is what stays white. */
function whiteParts(ink, w, h) {
  const n = w * h, outside = outsideOf(ink, w, h), { piece, list } = piecesOf(ink, outside, w, h);
  const isSmall = (p) => p.size < n * SMALL_PART;
  const words = list.filter((p) => p.onEdge && isSmall(p));
  const inWords = (i) => {
    const x = i % w, y = (i / w) | 0;
    return words.some((p) => x >= p.x0 && x <= p.x1 && y >= p.y0 && y <= p.y1);
  };
  const white = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (ink[i]) white[i] = isSmall(list[piece[i]]) && inWords(i) ? 1 : 0;
    else if (!outside[i]) white[i] = inWords(i) ? 0 : 1;
  }
  return white;
}

async function drawSource(key) {
  const svg = brand.clubMarkSvg(key);
  if (!svg) throw new Error('no club mark');
  const img = await loadImage(Buffer.from(brand.svgAtSize(svg.toString('utf8'), SOURCE_SIDE)));
  const c = createCanvas(img.width + 4, img.height + 4), x = c.getContext('2d'), w = c.width, h = c.height;
  x.drawImage(img, 2, 2);
  const d = x.getImageData(0, 0, w, h), px = d.data, ink = new Uint8Array(w * h);
  for (let i = 0; i < ink.length; i++) ink[i] = px[i * 4 + 3] > 127 ? 1 : 0;
  const white = WITH_FACE.has(key) ? whiteParts(ink, w, h) : ink;
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let i = 0; i < white.length; i++) {
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = 255;
    px[i * 4 + 3] = white[i] ? 255 : 0;
    if (!white[i]) continue;
    const X = i % w, Y = (i / w) | 0;
    if (X < x0) x0 = X; if (X > x1) x1 = X;
    if (Y < y0) y0 = Y; if (Y > y1) y1 = Y;
  }
  if (x1 < 0) throw new Error('an empty club mark');
  x.putImageData(d, 0, 0);
  const out = createCanvas(x1 - x0 + 1, y1 - y0 + 1);
  out.getContext('2d').drawImage(c, -x0, -y0);
  return { canvas: out, ratio: out.height / out.width, cuts: new Map() };
}

// Each mark is drawn from its SVG once (about a tenth of a second), and once more if the brand
// kit is ever loaded again. The promise is kept, so two labels at once share the work.
const sources = new Map();
let generation = -1;
function clubMark(key) {
  if (generation !== brand.kitGeneration()) { sources.clear(); generation = brand.kitGeneration(); }
  if (!sources.has(key)) {
    const p = drawSource(key);
    sources.set(key, p);
    p.catch(() => { if (sources.get(key) === p) sources.delete(key); });
  }
  return sources.get(key);
}

/** The mark `w` dots wide, every dot fully white or fully clear, so nothing speckles. */
function cutMark(mark, w) {
  if (mark.cuts.has(w)) return mark.cuts.get(w);
  const h = Math.max(1, Math.round(w * mark.ratio));
  let from = mark.canvas;
  while (from.width > w * 2) {                 // by halves: one big step would skip the thin strokes
    const half = createCanvas(Math.ceil(from.width / 2), Math.ceil(from.height / 2)), hx = half.getContext('2d');
    hx.imageSmoothingQuality = 'high';
    hx.drawImage(from, 0, 0, half.width, half.height);
    from = half;
  }
  const c = createCanvas(w, h), x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(from, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h), px = d.data;
  for (let i = 0; i < px.length; i += 4) { px[i] = px[i + 1] = px[i + 2] = 255; px[i + 3] = px[i + 3] > LIT ? 255 : 0; }
  x.putImageData(d, 0, 0);
  mark.cuts.set(w, c);
  return c;
}

module.exports = { clubMark, cutMark };
