'use strict';
// Christmas nights, every club. Black and white only; strokes and gaps stay at 7 units or more.
const { fill, line, both, disc, ring, sparkle, gouge, K, W, Path2D } = require('./kit');

// An eight-pointed star whose sides curve in toward the middle, like a woodcut star.
function burst(x, cx, cy, R, c = K) {
  const tips = [];
  for (let i = 0; i < 8; i++) { const a = -Math.PI / 2 + i * Math.PI / 4, L = i % 4 === 0 ? R : i % 2 === 0 ? R * .84 : R * .52; tips.push([cx + Math.cos(a) * L, cy + Math.sin(a) * L]); }
  let d = `M${tips[0][0]} ${tips[0][1]}`;
  for (let i = 1; i <= 8; i++) { const a = -Math.PI / 2 + (i - .5) * Math.PI / 4, t = tips[i % 8]; d += `Q${cx + Math.cos(a) * R * .07} ${cy + Math.sin(a) * R * .07} ${t[0]} ${t[1]}`; }
  fill(x, d + 'Z', c);
}

const CAMEL = 'M8 62C14 44 32 38 44 36C50 8 80 4 88 34C98 48 108 50 114 46C122 38 120 22 126 12C132 -2 154 0 164 10C176 14 184 22 180 31C176 40 162 40 154 36C146 42 144 58 142 72C148 90 146 102 140 110C112 118 62 118 30 110C12 104 4 82 8 62Z';
const LEGS = [['M126 100Q134 128 130 148', 'M108 104Q98 128 102 148', 'M26 98Q20 126 24 148', 'M50 104Q62 128 60 148'], ['M126 100Q118 128 124 148', 'M108 104Q112 128 108 148', 'M26 98Q36 126 30 148', 'M50 104Q48 128 56 148']];
function camel(x, ox, oy, s, gait, down) {
  x.save(); x.translate(ox, oy - 150 * s); x.scale(s, s);
  if (down) { x.translate(150, 0); x.rotate(.0); x.translate(-150, 0); }
  fill(x, CAMEL, W); x.strokeStyle = W; x.lineWidth = 16; x.stroke(new Path2D(CAMEL));
  for (const d of LEGS[gait]) line(x, d, 28, W);
  fill(x, CAMEL); line(x, 'M8 66Q-6 80 0 104', 9);
  for (const d of LEGS[gait]) line(x, d, 15);
  gouge(x, [[32, 50], [66, 70], [106, 52]], 9); disc(x, 158, 19, 5.5, W);
  x.restore();
}

// Leaf of holly along +x, 100 long.
const HOLLY = 'M0 0C10-14 14-10 24-20C28-8 38-12 46-22C48-10 60-12 68-22C72-8 90-6 100 0C90 6 72 8 68 22C60 12 48 10 46 22C38 12 28 8 24 20C14 10 10 14 0 0Z';
function holly(x, ox, oy, rot, s) { x.save(); x.translate(ox, oy); x.rotate(rot); x.scale(s, s); both(x, HOLLY, W, 8 / s); line(x, 'M8 0H78', 7 / s); x.restore(); }

// Wool: a scalloped ellipse.
function wool(cx, cy, rx, ry, n) {
  let d = ''; const pt = (i) => { const a = i / n * Math.PI * 2; return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; };
  const p0 = pt(0); d = `M${p0[0]} ${p0[1]}`;
  for (let i = 1; i <= n; i++) { const m = (i - .5) / n * Math.PI * 2, e = pt(i % n); d += `Q${cx + Math.cos(m) * rx * 1.25} ${cy + Math.sin(m) * ry * 1.32} ${e[0]} ${e[1]}`; }
  return d + 'Z';
}

module.exports = [
  // Bethlehem under the star.
  { id: 'bethlehem', w: 470, h: 330, draw(x) {
    const sx = 300, sy = 92;
    fill(x, `M${sx} -4L${sx + 13} ${sy - 19}L${sx + 40} ${sy - 40}L${sx + 21} ${sy - 12}L${sx + 92} ${sy}L${sx + 21} ${sy + 12}L${sx + 40} ${sy + 40}L${sx + 13} ${sy + 21}L${sx} 214L${sx - 13} ${sy + 21}L${sx - 40} ${sy + 40}L${sx - 21} ${sy + 12}L${sx - 92} ${sy}L${sx - 21} ${sy - 12}L${sx - 40} ${sy - 40}L${sx - 13} ${sy - 19}Z`);
    fill(x, 'M96 336V262H128V236H190V262H214V228C214 206 262 206 262 228V252H282V270H336V240H392V222H436V262H462V336Z');
    for (const [a, b] of [[146, 254], [228, 238], [410, 242], [354, 262], [110, 282]]) fill(x, `M${a} ${b + 26}V${b + 8}Q${a + 9} ${b - 6} ${a + 18} ${b + 8}V${b + 26}Z`, W);
    fill(x, 'M288 336V304Q306 278 324 304V336Z', W);
    line(x, 'M54 336Q66 280 52 220', 14);
    for (const d of ['M52 226C34 194 8 194 -8 228C12 214 32 214 52 226Z', 'M52 222C28 214 6 232 6 266C18 242 32 230 52 230Z', 'M52 226C70 194 96 194 112 228C92 214 72 214 52 226Z', 'M52 222C76 214 98 232 98 262C86 242 72 230 52 230Z', 'M48 224C44 196 56 176 84 170C72 186 64 204 58 226Z', 'M56 224C50 196 32 180 8 182C26 190 38 206 46 226Z']) fill(x, d);
    sparkle(x, 150, 150, 18); sparkle(x, 424, 150, 14); sparkle(x, 186, 60, 12);
  } },

  // The stable: thatched roof, two posts, a manger with hay and a swaddled baby.
  { id: 'stable', w: 400, h: 310, draw(x) {
    fill(x, 'M4 132L196 18Q200 16 204 18L396 132Q400 146 384 146H16Q0 146 4 132Z');
    burst(x, 200, 90, 40, W);
    gouge(x, [[56, 132], [84, 116], [118, 100]], 7); gouge(x, [[344, 132], [316, 116], [282, 100]], 7);
    fill(x, 'M44 140H76V294H44ZM324 140H356V294H324Z');
    fill(x, 'M-4 310V286Q200 262 404 286V310Z');
    // manger
    line(x, 'M142 262L120 300M258 262L280 300', 14);
    fill(x, 'M104 214H296L274 268H126Z');
    gouge(x, [[134, 236], [200, 246], [266, 236]], 7);
    // hay, and the baby lying swaddled with a halo
    both(x, 'M118 216C130 196 170 192 200 200C236 192 270 198 282 216Z', K, 8);
    gouge(x, [[134, 212], [150, 204], [172, 206]], 6); gouge(x, [[236, 206], [256, 204], [270, 212]], 6);
    both(x, 'M150 200C150 176 176 168 206 172C240 176 262 190 258 204C240 214 168 214 150 200Z', W, 9);
    line(x, 'M194 174C202 184 202 196 196 208M226 178C234 188 234 200 228 208', 8);
    ring(x, 160, 176, 26, 9, W);
  } },

  // A shepherd with a staff, and one sheep.
  { id: 'shepherd', w: 440, h: 320, draw(x) {
    sparkle(x, 372, 52, 26); sparkle(x, 276, 34, 14);
    // staff, crook curling toward the sheep
    line(x, 'M156 316V74C156 32 206 24 208 64', 14);
    // robe, arm, head
    fill(x, 'M66 124C52 156 48 250 36 318H148C140 250 136 156 122 124C110 114 78 114 66 124Z');
    line(x, 'M112 150L154 184', 20);
    gouge(x, [[96, 200], [98, 250], [92, 306]], 8);
    ring(x, 96, 82, 27, 8, W);
    fill(x, 'M68 86C60 44 96 24 124 44C138 54 134 74 128 82C116 62 92 58 76 66C74 80 76 110 82 126L60 126C64 110 68 98 68 86Z');
    gouge(x, [[70, 62], [96, 50], [128, 60]], 7);
    // sheep
    const sh = 'M-6 0';
    fill(x, wool(318, 212, 78, 54, 7));
    gouge(x, [[270, 184], [292, 164], [322, 176]], 8); gouge(x, [[322, 226], [346, 206], [372, 218]], 8); gouge(x, [[276, 236], [296, 224], [316, 236]], 7);
    line(x, 'M280 256V312M304 262V312M344 262V312M368 256V312', 15);
    const hd = 'M268 214C258 194 224 194 210 214C202 232 214 252 238 250C256 248 270 236 268 214Z';
    fill(x, hd, W); x.strokeStyle = W; x.lineWidth = 18; x.stroke(new Path2D(hd)); fill(x, hd);
    const ear = 'M222 204C204 196 190 208 194 222C206 222 220 216 226 210Z';
    fill(x, ear, W); x.strokeStyle = W; x.lineWidth = 14; x.stroke(new Path2D(ear)); fill(x, ear);
    disc(x, 238, 218, 7, W);
  } },

  // Three camels walking up the dunes toward the star.
  { id: 'camels', w: 470, h: 300, draw(x) {
    burst(x, 408, 66, 62);
    camel(x, 250, 196, .62, 1); camel(x, 132, 246, .74, 0); camel(x, 0, 292, .88, 1);
    for (const [gx, gy, gw] of [[240, 200, 134], [122, 250, 160], [-10, 296, 190]]) line(x, `M${gx} ${gy}H${gx + gw}`, 10);
  } },

  // A big star over a hill, with a path up to the top.
  { id: 'starhill', w: 400, h: 330, draw(x) {
    burst(x, 170, 100, 98);
    fill(x, 'M-10 340C14 260 84 206 170 206C250 206 306 262 332 340Z');
    const F = 'M110 340C176 272 258 244 330 252C372 258 404 290 410 340Z';
    fill(x, F, W); x.strokeStyle = W; x.lineWidth = 22; x.stroke(new Path2D(F)); fill(x, F);
    gouge(x, [[20, 318], [60, 260], [120, 232]], 9); gouge(x, [[78, 322], [110, 272], [166, 246]], 8);
    gouge(x, [[198, 326], [250, 292], [318, 280]], 9); gouge(x, [[290, 330], [330, 308], [378, 304]], 8);
    sparkle(x, 330, 80, 20); sparkle(x, 56, 74, 16); sparkle(x, 372, 160, 13);
  } },

  // Two bells hanging from a ribbon bow.
  { id: 'bells', w: 400, h: 340, air: true, draw(x) {
    const BELL = 'M0 0C30 0 48 28 50 64C52 104 66 134 92 158V176H-92V158C-66 134-52 104-50 64C-48 28-30 0 0 0Z';
    const bell = (rot) => {
      x.save(); x.translate(200, 84); x.rotate(rot); x.scale(.92, .92);
      disc(x, 0, 200, 25, W); disc(x, 0, 198, 18);
      fill(x, BELL, W); x.strokeStyle = W; x.lineWidth = 18; x.stroke(new Path2D(BELL)); fill(x, BELL);
      line(x, 'M-74 144H74', 8, W); gouge(x, [[-30, 34], [-34, 82], [-46, 118]], 9);
      x.restore();
    };
    bell(.62); bell(-.62);
    // bow with two tails, white with a black edge so it stands off the bells
    both(x, 'M200 70C170 14 100 8 94 50C90 84 140 98 200 70C260 98 310 84 306 50C300 8 230 14 200 70Z', W, 10);
    fill(x, 'M178 54H222V94H178Z'); fill(x, 'M184 60H216V88H184Z', W); fill(x, 'M190 64H210V84H190Z');
  } },

  // A candle with holly at its foot.
  { id: 'candle', w: 360, h: 340, draw(x) {
    sparkle(x, 70, 70, 20); sparkle(x, 300, 104, 16);
    fill(x, 'M180 6C196 40 224 58 224 96C224 122 204 136 180 136C156 136 136 122 136 96C136 74 150 62 156 44C166 52 168 58 170 66C176 50 180 30 180 6Z');
    fill(x, 'M180 88C188 104 202 106 198 120C196 128 188 130 180 130C170 130 162 126 162 118C162 104 176 102 180 88Z', W);
    line(x, 'M180 136V158', 10);
    fill(x, 'M146 158H214V272H146Z');
    gouge(x, [[190, 168], [192, 200], [186, 232]], 8);
    fill(x, 'M92 262H268C268 296 236 316 180 316C124 316 92 296 92 262Z');
    holly(x, 178, 286, Math.PI + .22, 1.18); holly(x, 182, 286, -.22, 1.18);
    for (const [bx, by] of [[180, 284], [162, 300], [200, 300]]) { disc(x, bx, by, 24, W); disc(x, bx, by, 16); }
  } },

  // An angel blowing a trumpet.
  { id: 'angel', w: 400, h: 340, air: true, draw(x) {
    fill(x, 'M150 146C112 96 56 92 6 36C10 98 34 164 98 202C116 212 138 208 156 196Z');
    fill(x, 'M246 146C284 96 340 92 390 36C386 98 362 164 298 202C280 212 258 208 240 196Z');
    gouge(x, [[132, 140], [88, 118], [50, 82]], 8); gouge(x, [[134, 170], [92, 158], [58, 132]], 8); gouge(x, [[142, 192], [110, 188], [84, 172]], 7);
    gouge(x, [[264, 140], [308, 118], [346, 82]], 8); gouge(x, [[262, 170], [304, 158], [338, 132]], 8); gouge(x, [[254, 192], [286, 188], [312, 172]], 7);
    const G = 'M170 132C150 180 134 260 100 326Q198 340 296 326C262 260 244 180 224 132C206 122 188 122 170 132Z';
    fill(x, G, W); x.strokeStyle = W; x.lineWidth = 18; x.stroke(new Path2D(G)); fill(x, G);
    gouge(x, [[196, 190], [190, 256], [168, 318]], 9); gouge(x, [[226, 196], [236, 252], [250, 316]], 8);
    ring(x, 184, 32, 26, 9, null);
    disc(x, 184, 88, 36);
    // trumpet: a long tube that flares, with a white edge round it
    x.save(); x.translate(224, 124); x.rotate(-.8);
    const T = 'M0-8H84Q112-10 130-30L136-30V30L130 30Q112 10 84 8H0Z';
    fill(x, T, W); x.strokeStyle = W; x.lineWidth = 20; x.stroke(new Path2D(T)); fill(x, T);
    line(x, 'M84 -12V12', 7, W);
    x.restore();
    line(x, 'M212 144L244 126', 24, W); line(x, 'M212 144L244 126', 16);
    sparkle(x, 346, 290, 19); sparkle(x, 56, 262, 15);
  } },
];
