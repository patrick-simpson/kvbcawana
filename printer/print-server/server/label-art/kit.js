'use strict';
// The pen the label pictures are drawn with. Two inks only, black (K) and white (W): the label
// printer has no gray, and anything between comes out as speckle.
const { Path2D } = require('@napi-rs/canvas');
const K = '#000', W = '#fff';

const fill = (x, d, c = K) => { x.fillStyle = c; x.fill(new Path2D(d)); };
const line = (x, d, w = 8, c = K) => { x.strokeStyle = c; x.lineWidth = w; x.lineCap = 'round'; x.lineJoin = 'round'; x.stroke(new Path2D(d)); };
const both = (x, d, f = W, w = 8) => { fill(x, d, f); line(x, d, w); };
const disc = (x, cx, cy, r, c = K) => { x.fillStyle = c; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill(); };
const ring = (x, cx, cy, r, w, f = W, c = K) => { x.beginPath(); x.arc(cx, cy, r, 0, 7); if (f) { x.fillStyle = f; x.fill(); } x.strokeStyle = c; x.lineWidth = w; x.stroke(); };
const sparkle = (x, cx, cy, r, c = K) => { const q = r * 0.2; x.fillStyle = c; x.beginPath(); x.moveTo(cx, cy - r); for (const [a, b, e, f] of [[q, -q, r, 0], [q, q, 0, r], [-q, q, -r, 0], [-q, -q, 0, -r]]) x.quadraticCurveTo(cx + a, cy + b, cx + e, cy + f); x.fill(); };
// A knife cut: a line that swells in the middle and tapers at both ends.
const gouge = (x, pts, w, c = W) => {
  const [a, b, d] = pts; const dx = d[0] - a[0], dy = d[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L * w, ny = dx / L * w;
  x.fillStyle = c; x.beginPath(); x.moveTo(...a); x.quadraticCurveTo(b[0] + nx, b[1] + ny, ...d); x.quadraticCurveTo(b[0] - nx, b[1] - ny, ...a); x.fill();
};
function star(x, cx, cy, r, c = K) { x.fillStyle = c; x.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * .46 : r; x.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); } x.fill(); }

module.exports = { K, W, Path2D, fill, line, both, disc, ring, sparkle, star, gouge };
