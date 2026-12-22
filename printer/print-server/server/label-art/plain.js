'use strict';
// No club, or one we do not know: guests and helpers of any age.
const { fill, line, both, disc, ring, sparkle, gouge, K, W, Path2D } = require('./kit');

const lifted = (x, d, c = K, w = 18) => { fill(x, d, W); x.strokeStyle = W; x.lineWidth = w; x.lineJoin = 'round'; x.stroke(new Path2D(d)); fill(x, d, c); };
function wool(cx, cy, rx, ry, n, k = 1.25) {
  const pt = (i) => { const a = i / n * Math.PI * 2; return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; };
  const p0 = pt(0); let d = `M${p0[0]} ${p0[1]}`;
  for (let i = 1; i <= n; i++) { const m = (i - .5) / n * Math.PI * 2, e = pt(i % n); d += `Q${cx + Math.cos(m) * rx * k} ${cy + Math.sin(m) * ry * k} ${e[0]} ${e[1]}`; }
  return d + 'Z';
}

module.exports = [
  // An open Bible with a cross on the left page.
  { id: 'bible', w: 400, h: 290, draw(x) {
    const P = 'M200 246C152 214 76 206 14 220V62C76 48 152 56 200 88C248 56 324 48 386 62V220C324 206 248 214 200 246Z';
    // cover: the page shape, fatter, with the page block's curved lower edge
    fill(x, 'M200 282C150 250 70 244 -4 262V44C70 32 150 38 200 70C250 38 330 32 404 44V262C330 244 250 250 200 282Z');
    fill(x, P, W);
    line(x, 'M200 92V244', 9);
    fill(x, 'M86 86H114V118H146V146H114V206H86V146H54V118H86Z');
    for (const d of ['M232 102Q270 92 344 102', 'M232 134Q270 124 344 134', 'M232 166Q270 156 344 166', 'M232 198Q270 188 344 198']) line(x, d, 9);
  } },

  // A church with a steeple and a cross.
  { id: 'church', w: 380, h: 340, draw(x) {
    fill(x, 'M178 6H202V30H224V54H202V76L240 126H140L178 76V54H156V30H178Z');
    fill(x, 'M150 126H230V330H150Z');
    fill(x, 'M26 330V214L150 168V330ZM354 330V214L230 168V330Z');
    disc(x, 190, 190, 28, W);
    fill(x, 'M164 330V270Q164 244 190 244Q216 244 216 270V330Z', W);
    for (const a of [62, 104]) fill(x, `M${a} 290V244Q${a + 14} 224 ${a + 28} 244V290Z`, W);
    for (const a of [250, 292]) fill(x, `M${a} 290V244Q${a + 14} 224 ${a + 28} 244V290Z`, W);
    fill(x, 'M-6 340V326H386V340Z');
    sparkle(x, 74, 100, 16); sparkle(x, 318, 110, 13);
  } },

  // The sun coming up over two hills.
  { id: 'sunrise', w: 420, h: 300, draw(x) {
    const cx = 220, cy = 188;
    x.fillStyle = K;
    for (let i = 0; i < 11; i++) { const a = Math.PI + (i + .5) / 11 * Math.PI, d = 0.066, r0 = 104, r1 = i % 2 ? 150 : 170; x.beginPath(); x.moveTo(cx + Math.cos(a - d * .7) * r0, cy + Math.sin(a - d * .7) * r0); x.lineTo(cx + Math.cos(a - d) * r1, cy + Math.sin(a - d) * r1); x.lineTo(cx + Math.cos(a + d) * r1, cy + Math.sin(a + d) * r1); x.lineTo(cx + Math.cos(a + d * .7) * r0, cy + Math.sin(a + d * .7) * r0); x.fill(); }
    disc(x, cx, cy, 82); ring(x, cx, cy, 56, 9, null, W);
    fill(x, 'M-10 310V232C40 196 110 200 170 236C220 262 270 270 310 300V310Z', W);
    const A = 'M-10 310V236C40 200 110 204 170 238C220 264 270 272 310 300V310Z';
    fill(x, A);
    const B = 'M150 310C200 262 290 226 360 232C392 236 412 252 430 270V310Z';
    lifted(x, B);
    gouge(x, [[20, 290], [54, 252], [104, 238]], 8); gouge(x, [[226, 296], [270, 270], [330, 258]], 8); gouge(x, [[320, 300], [350, 280], [392, 274]], 7);
  } },

  // A dove with an olive branch.
  { id: 'dove', w: 430, h: 300, air: true, draw(x) {
    fill(x, 'M330 130C352 172 322 232 250 254C200 268 160 258 128 242L22 278L46 240L6 228L48 206L124 208C190 182 250 142 300 112Z');
    disc(x, 326, 106, 31);
    gouge(x, [[60, 232], [96, 226], [136, 220]], 7, W); gouge(x, [[62, 256], [108, 250], [146, 240]], 7, W);
    disc(x, 336, 98, 8, W);
    // raised wing, outlined so it lifts off the body
    lifted(x, 'M264 182C260 110 206 54 114 22C130 54 114 72 142 90C136 108 128 114 156 126C152 146 150 150 178 160C178 178 182 184 206 194C228 202 252 196 264 182Z');
    gouge(x, [[250, 176], [226, 116], [176, 62]], 9); gouge(x, [[214, 184], [196, 144], [158, 100]], 8);
    // beak and branch
    fill(x, 'M350 96L384 110L350 124Z');
    line(x, 'M382 112C406 128 412 162 404 200', 8);
    for (const [lx, ly, r] of [[412, 138, 0.7], [396, 172, -0.7], [414, 196, 0.5]]) { x.save(); x.translate(lx, ly); x.rotate(r); fill(x, 'M0 -24C18 -12 18 10 0 26C-18 10 -18 -12 0 -24Z'); x.restore(); }
  } },

  // A lantern.
  { id: 'lantern', w: 300, h: 360, draw(x) {
    ring(x, 150, 38, 28, 12, null);
    fill(x, 'M56 120C70 74 112 58 150 58C188 58 230 74 244 120Z');
    fill(x, 'M72 130H228L240 290H60Z');
    fill(x, 'M88 144H212L222 276H78Z', W);
    // the flame
    fill(x, 'M150 168C166 198 190 214 190 244C190 262 172 272 150 272C128 272 110 262 110 244C110 214 134 198 150 168Z');
    fill(x, 'M150 224C158 238 168 242 166 254C164 260 158 262 150 262C142 262 136 260 134 254C132 242 144 238 150 224Z', W);
    fill(x, 'M44 290H256V316H44Z'); fill(x, 'M70 316H110V338H70ZM190 316H230V338H190Z');
    line(x, 'M22 190L8 182M24 230H6M278 190L292 182M276 230H294', 9);
  } },

  // A big leafy tree.
  { id: 'tree', w: 340, h: 360, draw(x) {
    fill(x, 'M126 352C142 312 146 280 140 238L132 200H208L200 238C196 280 202 314 218 352Z');
    fill(x, wool(170, 124, 150, 104, 9, 1.18));
    const leaf = 'M0-30C20-14 20 14 0 30C-20 14-20-14 0-30Z';
    for (const [lx, ly, r] of [[96, 100, -.6], [170, 62, .1], [244, 104, .7], [132, 158, .5], [208, 160, -.5], [172, 116, .0]]) { x.save(); x.translate(lx, ly); x.rotate(r); fill(x, leaf, W); x.restore(); }
    gouge(x, [[172, 342], [176, 300], [170, 262]], 7);
    fill(x, 'M-6 362V346Q170 332 346 346V362Z');
    sparkle(x, 36, 262, 15); sparkle(x, 306, 246, 13);
  } },
];
