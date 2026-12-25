'use strict';
// Makes the tray's second picture, the one for trouble: build/icon.svg's printer with a yellow
// warning triangle in the corner where the good picture has a green round check. A triangle and a
// circle differ in SHAPE, so the two are told apart at 16 px with no color at all.
//
//   node scripts/make-trouble-icon.cjs          writes build/icon-trouble-16.png, -20, -24, -32
//   node scripts/make-trouble-icon.cjs --check  makes them in memory and says whether the files match
//
// No packages: shapes are drawn here with 8 x 8 samples to a pixel and written as PNG with zlib, so the
// same script gives the same bytes on every computer. Run it again only when the picture changes, and
// commit the output (package.json build.files lists build/icon-trouble-*.png).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIZES = [16, 20, 24, 32];
const OUT = path.join(__dirname, '..', 'build');

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const rrect = (x, y, w, h, r) => (px, py) => {
  if (px < x || px > x + w || py < y || py > y + h) return false;
  const cx = Math.min(Math.max(px, x + r), x + w - r);
  const cy = Math.min(Math.max(py, y + r), y + h - r);
  return (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
};
const circle = (cx, cy, r) => (px, py) => (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
const triangle = (a, b, c) => (px, py) => {
  const s = (p, q) => (px - q[0]) * (p[1] - q[1]) - (p[0] - q[0]) * (py - q[1]);
  const d1 = s(a, b), d2 = s(b, c), d3 = s(c, a);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
};
const scaled = (pts, k) => { const g = [0, 1].map((i) => pts.reduce((t, p) => t + p[i], 0) / 3); return pts.map((p) => [g[0] + (p[0] - g[0]) * k, g[1] + (p[1] - g[1]) * k]); };

// In build/icon.svg's 256 x 256 space.
const OUTER = [[190, 112], [250, 236], [130, 236]];
const INNER = scaled(OUTER, 0.7);
const BASE = [
  [rrect(8, 8, 240, 240, 52), '#F15A28'],
  [rrect(30, 64, 176, 128, 18), '#FFFFFF'],
  [rrect(30, 64, 40, 128, 18), '#FFE8C2'],
  [rrect(52, 64, 18, 128, 0), '#FFE8C2'],
  [rrect(86, 98, 98, 20, 10), '#231F20'],
  [rrect(86, 130, 64, 12, 6), '#4C72B8'],
];

// 24 and 32 px: the triangle with a thick ink edge and a mark inside, as drawn in the 256 space.
const BIG = [
  ...BASE,
  [triangle(...OUTER), '#231F20'],
  [triangle(...INNER), '#FCB614'],
  [rrect(179, 168, 22, 34, 9), '#231F20'],
  [circle(190, 216, 12), '#231F20'],
];

// 16 and 20 px: drawn on their own, because the big one turns into a brown smudge there. The triangle is
// 11 to 14 px wide, solid yellow inside a thin ink edge, and the mark is whole pixels: one column at 16 px,
// two at 20, three rows tall, then a gap, then a one pixel dot. Given in pixels of the picture.
const SMALL = {
  16: { cols: 1, col: 9, bar: [8, 3], dot: 12 },
  20: { cols: 2, col: 11, bar: [10, 4], dot: 15 },
};
function small(size) {
  const u = 256 / size;
  const { cols, col, bar, dot } = SMALL[size];
  const apexX = (col + cols / 2) * u;
  const outer = [[apexX, 80], [apexX + 94, 250], [apexX - 94, 250]];
  const inner = scaled(outer, 0.86);
  return [
    ...BASE,
    [triangle(...outer), '#231F20'],
    [triangle(...inner), '#FCB614'],
    [rrect(col * u, bar[0] * u, cols * u, bar[1] * u, 0), '#231F20'],
    [rrect(col * u, dot * u, cols * u, u, 0), '#231F20'],
  ];
}
const PICTURES = { 16: small(16), 20: small(20), 24: BIG, 32: BIG };
const layers = (size) => (PICTURES[size] || BIG).map(([inside, color]) => ({ inside, rgb: hex(color) }));

function render(size) {
  const PICTURE = layers(size);
  const N = 8;
  const px = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Premultiplied color of the pixel, painted layer by layer on every sample.
      const acc = [0, 0, 0]; let covered = 0;
      for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
          const sx = ((x + (i + 0.5) / N) / size) * 256;
          const sy = ((y + (j + 0.5) / N) / size) * 256;
          let hit = null;
          for (const layer of PICTURE) if (layer.inside(sx, sy)) hit = layer.rgb;
          if (hit) { covered++; acc[0] += hit[0]; acc[1] += hit[1]; acc[2] += hit[2]; }
        }
      }
      const o = (y * size + x) * 4;
      if (covered) { px[o] = Math.round(acc[0] / covered); px[o + 1] = Math.round(acc[1] / covered); px[o + 2] = Math.round(acc[2] / covered); }
      px[o + 3] = Math.round((covered / (N * N)) * 255);
    }
  }
  return png(size, px);
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xFFFFFFFF; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); out.write(type, 4, 'latin1'); data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function png(size, rgba) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 6;
  const rows = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) { rows[y * (size * 4 + 1)] = 0; rgba.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

function main() {
  const files = [...SIZES, ...(process.argv.includes('--preview') ? [256] : [])].map((s) => [path.join(OUT, `icon-trouble-${s}.png`), render(s)]);
  if (process.argv.includes('--check')) {
    const stale = files.filter(([f, data]) => !fs.existsSync(f) || !fs.readFileSync(f).equals(data));
    if (stale.length) { console.error('out of date:', stale.map(([f]) => path.basename(f)).join(', ')); process.exit(1); }
    console.log('the trouble pictures match the script');
  } else {
    for (const [f, data] of files) { fs.writeFileSync(f, data); console.log('wrote', path.relative(process.cwd(), f)); }
  }
}

if (require.main === module) main();
module.exports = { render, SIZES };
