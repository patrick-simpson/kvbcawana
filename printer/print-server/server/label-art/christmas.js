'use strict';
// Christmas nights, every club. Black and white only; strokes and gaps stay at 7 units or more.
const { fill, line, disc, ring, sparkle, gouge, K, W, Path2D } = require('./kit');

// A smooth closed outline through the points; a third value of 1 makes that point a corner.
function soft(pts) {
  const n = pts.length, at = (i) => pts[(i + n) % n]; let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 0; i < n; i++) {
    const a = at(i - 1), b = at(i), c = at(i + 1), e = at(i + 2);
    const p = b[2] ? [b[0] + (c[0] - b[0]) / 3, b[1] + (c[1] - b[1]) / 3] : [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6];
    const q = c[2] ? [c[0] - (c[0] - b[0]) / 3, c[1] - (c[1] - b[1]) / 3] : [c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6];
    d += `C${p[0].toFixed(1)} ${p[1].toFixed(1)} ${q[0].toFixed(1)} ${q[1].toFixed(1)} ${c[0]} ${c[1]}`;
  }
  return d + 'Z';
}
// The same kind of outline made of round puffs, for wool. The points run clockwise.
function puff(pts, k = .62) {
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  pts.forEach(([a, b], i) => { const [c, e] = pts[(i + 1) % pts.length], u = c - a, v = e - b; d += `C${(a + v * k + u * .08).toFixed(1)} ${(b - u * k + v * .08).toFixed(1)} ${(c + v * k - u * .08).toFixed(1)} ${(e - u * k - v * .08).toFixed(1)} ${c} ${e}`; });
  return d + 'Z';
}
// A black shape with a white edge, so it stands clear of whatever is behind it.
const lifted = (x, d, w = 18, c = K) => { line(x, d, w, W); fill(x, d, W); fill(x, d, c); };

// The star the wise men followed: four long points, four short ones.
function guide(x, cx, cy, up, side, down, short, core, c = K) {
  const len = [up, short, side, short, down, short, side, short]; let d = '';
  for (let i = 0; i < 8; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 4, b = a + Math.PI / 8;
    d += `${i ? 'L' : 'M'}${cx + Math.cos(a) * len[i]} ${cy + Math.sin(a) * len[i]}L${cx + Math.cos(b) * core} ${cy + Math.sin(b) * core}`;
  }
  fill(x, d + 'Z', c);
}

const CAMEL = soft([[194, 27], [205, 38], [198, 51], [180, 54], [171, 66], [168, 92], [160, 118], [146, 138], [116, 148], [80, 142], [48, 142], [27, 130], [19, 106], [29, 86], [50, 77], [66, 58], [84, 40], [102, 56], [117, 80], [133, 86], [143, 70], [146, 44], [154, 25], [168, 16], [182, 19]]);
const GAIT = [
  [['M56 122L62 166L68 206', 'M122 130L116 170L106 206'], ['M36 118L32 164L42 206', 'M138 122L146 168L142 206']],
  [['M56 122L60 166L72 206', 'M122 130L113 170L110 206'], ['M36 118L35 164L42 206', 'M138 122L143 168L139 206']],
];
function camel(x, ox, foot, s, gait) {
  x.save(); x.translate(ox, foot - 214 * s); x.scale(s, s);
  line(x, CAMEL, 20, W); for (const pair of GAIT[gait]) for (const d of pair) line(x, d, 32, W);
  for (const pair of GAIT[gait]) for (const d of pair) { line(x, d, 14); const [, hx, hy] = d.match(/L(\d+) (\d+)$/).map(Number); fill(x, `M${hx - 10} ${hy + 8}L${hx - 6} ${hy - 6}H${hx + 8}L${hx + 14} ${hy + 8}Z`); }
  fill(x, 'M22 98C10 108 4 124 6 142C2 152 4 162 9 168C16 162 18 152 15 143C14 130 20 118 30 112Z');
  fill(x, CAMEL); fill(x, 'M158 32C148 27 142 18 141 8C153 8 164 13 169 21Z');
  // saddle cloth
  line(x, 'M58 76Q84 90 110 78L114 116Q86 126 54 116Z', 9, W);
  disc(x, 180, 33, 6, W);
  x.restore();
}

module.exports = [
  // Bethlehem under the star.
  { id: 'bethlehem', w: 470, h: 336, draw(x) {
    x.save(); x.translate(8, 5);
    const sx = 300, sy = 92;
    fill(x, `M${sx} -4L${sx + 13} ${sy - 19}L${sx + 40} ${sy - 40}L${sx + 21} ${sy - 12}L${sx + 92} ${sy}L${sx + 21} ${sy + 12}L${sx + 40} ${sy + 40}L${sx + 13} ${sy + 21}L${sx} 214L${sx - 13} ${sy + 21}L${sx - 40} ${sy + 40}L${sx - 21} ${sy + 12}L${sx - 92} ${sy}L${sx - 21} ${sy - 12}L${sx - 40} ${sy - 40}L${sx - 13} ${sy - 19}Z`);
    fill(x, 'M96 334V262H128V236H190V262H214V228C214 206 262 206 262 228V252H282V270H336V240H392V222H436V262H462V334Z');
    for (const [a, b] of [[146, 254], [228, 238], [410, 242], [354, 262], [110, 282]]) fill(x, `M${a} ${b + 26}V${b + 8}Q${a + 9} ${b - 6} ${a + 18} ${b + 8}V${b + 26}Z`, W);
    fill(x, 'M288 334V304Q306 278 324 304V334Z', W);
    fill(x, 'M46 334C56 296 56 256 46 224H60C70 256 72 296 63 334Z');
    for (const d of ['M52 226C34 194 8 194 -8 228C12 214 32 214 52 226Z', 'M52 222C28 214 6 232 6 266C18 242 32 230 52 230Z', 'M52 226C70 194 96 194 112 228C92 214 72 214 52 226Z', 'M52 222C76 214 98 232 98 262C86 242 72 230 52 230Z', 'M48 224C44 196 56 176 84 170C72 186 64 204 58 226Z', 'M56 224C50 196 32 180 8 182C26 190 38 206 46 226Z']) fill(x, d);
    sparkle(x, 150, 150, 18); sparkle(x, 424, 150, 14); sparkle(x, 186, 60, 12);
    x.restore();
  } },

  // The stable: the baby asleep in the manger, and the star in the gable.
  { id: 'stable', w: 420, h: 340, draw(x) {
    // rafters crossed at the peak, and two posts
    line(x, 'M18 146L230 18M402 146L190 18', 28);
    fill(x, 'M52 132L80 116V346H52ZM368 132L340 116V346H368Z');
    guide(x, 210, 100, 44, 36, 46, 20, 11);
    // the manger on its crossed legs
    line(x, 'M136 338L168 294M284 338L252 294', 17);
    fill(x, 'M110 246H310L290 312H130Z');
    // the child: head on the left, wrapped to the toes
    fill(x, soft([[156, 244], [170, 192], [214, 176], [268, 188], [306, 222], [300, 250]]));
    fill(x, soft([[180, 236], [186, 202], [218, 188], [262, 198], [292, 224], [290, 238]]), W);
    line(x, 'M222 182C238 200 240 222 232 242M258 190C272 206 274 224 268 242', 9);
    disc(x, 160, 206, 45, W); disc(x, 160, 206, 38); disc(x, 160, 206, 28, W);
    line(x, 'M140 205Q147 214 154 205M166 205Q173 214 180 205', 7);
    // straw over the edge
    const STRAW = 'M92 232L118 236L96 214L130 228L152 246L176 238L204 246L232 238L260 246L290 230L324 214L304 236L330 234L314 256L306 252L300 276L284 256L270 284L254 258L236 278L222 258L204 288L190 258L170 276L158 258L140 282L130 256L112 270L112 254Z';
    line(x, STRAW, 14, W); fill(x, STRAW);
  } },

  // A shepherd with his staff, and one sheep.
  { id: 'shepherd', w: 430, h: 340, draw(x) {
    // staff
    line(x, 'M198 338V72C198 28 254 28 252 70C251 84 240 90 232 86', 14);
    // robe
    fill(x, soft([[88, 120], [68, 154], [52, 222], [30, 328, 1], [36, 342, 1], [172, 342, 1], [176, 328, 1], [158, 232], [152, 164], [138, 124], [112, 112]]));
    // face, looking out over the field
    fill(x, soft([[112, 40], [138, 44], [146, 62], [160, 80, 1], [150, 88, 1], [156, 104], [158, 134, 1], [124, 138], [92, 110], [88, 66]]));
    // headcloth with its band
    lifted(x, soft([[144, 48, 1], [134, 24], [106, 14], [76, 26], [62, 60], [58, 104], [40, 146, 1], [72, 156], [102, 146, 1], [100, 112], [106, 78], [122, 58]]), 15);
    line(x, 'M66 66Q92 42 140 38', 8, W);
    // sleeve and hand
    lifted(x, soft([[106, 156, 1], [140, 146], [190, 168, 1], [188, 192], [174, 216, 1], [134, 206], [104, 184]]), 16);
    disc(x, 198, 180, 14);
    gouge(x, [[90, 214], [82, 264], [64, 328]], 9); gouge(x, [[130, 232], [138, 280], [138, 330]], 9);
    // sheep: a white fleece, black face and legs
    line(x, 'M292 290V334M318 296V334M362 296V334M388 290V334', 16);
    const FLEECE = puff([[276, 214], [300, 190], [336, 184], [370, 190], [396, 212], [402, 244], [390, 274], [360, 290], [324, 292], [290, 280], [272, 250]]);
    fill(x, FLEECE, W); line(x, FLEECE, 10);
    line(x, 'M318 222Q330 206 344 220M350 252Q362 236 376 250', 8);
    lifted(x, soft([[276, 194], [252, 200], [236, 226], [234, 250], [248, 260], [270, 250], [290, 222]]), 16);
    lifted(x, soft([[272, 194], [292, 186], [312, 200], [298, 216], [278, 212]]), 12);
    disc(x, 260, 220, 6, W);
  } },

  // Three camels following the star.
  { id: 'camels', w: 470, h: 330, draw(x) {
    guide(x, 366, 60, 58, 46, 66, 26, 14);
    camel(x, 266, 330, .96, 0); camel(x, 133, 330, .96, 1); camel(x, 0, 330, .96, 0);
    sparkle(x, 196, 52, 17); sparkle(x, 56, 84, 13);
  } },

  // One great star over the hills.
  { id: 'star-hill', w: 400, h: 380, draw(x) {
    guide(x, 200, 122, 120, 116, 146, 70, 34);
    sparkle(x, 200, 122, 34, W);
    fill(x, 'M0 380C24 320 100 286 200 286C300 286 376 320 400 380Z');
    fill(x, 'M190 284C200 304 240 312 234 330C226 350 158 346 140 382H226C232 358 292 354 286 324C280 304 226 304 214 284Z', W);
    for (const [cx, top, foot, r] of [[62, 206, 322, 24], [340, 206, 324, 24]]) { fill(x, `M${cx} ${top}C${cx + 10} ${top + 26} ${cx + r} ${foot - 62} ${cx + r} ${foot - 38}C${cx + r} ${foot - 12} ${cx - r} ${foot - 12} ${cx - r} ${foot - 38}C${cx - r} ${foot - 62} ${cx - 10} ${top + 26} ${cx} ${top}Z`); fill(x, `M${cx - 6} ${foot - 24}H${cx + 6}V${foot + 30}H${cx - 6}Z`); }
    sparkle(x, 50, 60, 18); sparkle(x, 352, 52, 15);
  } },

  // Two bells under a big ribbon bow.
  { id: 'bells', w: 400, h: 310, air: true, draw(x) {
    const BELL = 'M0 0C32 0 50 22 54 60C58 106 66 134 92 156Q100 166 92 176Q0 202 -92 176Q-100 166 -92 156C-66 134 -58 106 -54 60C-50 22 -32 0 0 0Z';
    const bell = (cx, rot, out) => {
      x.save(); x.translate(cx, 92); x.rotate(rot); x.scale(1.06, 1.06);
      disc(x, 0, 196, 30, W); line(x, BELL, 17, W); disc(x, 0, 196, 21); line(x, 'M-92 178Q0 204 92 178', 8, W); fill(x, BELL);
      line(x, 'M-74 146Q0 168 74 146', 9, W); gouge(x, [[out * 12, 52], [out * 20, 92], [out * 42, 128]], 11);
      x.restore();
    };
    bell(222, -.5, 1); bell(178, .5, -1);
    // bow
    const LOOP = [[200, 66, 1], [160, 22], [104, 6], [72, 34], [82, 78], [130, 92]], TAIL = [[196, 70, 1], [140, 92], [92, 128], [70, 152, 1], [66, 120, 1], [34, 118, 1], [70, 86], [130, 66]];
    const flip = (p) => p.map(([a, b, c]) => [400 - a, b, c]);
    for (const f of [(p) => p, flip]) { lifted(x, soft(f(TAIL)), 15); }
    for (const f of [(p) => p, flip]) { lifted(x, soft(f(LOOP)), 15); fill(x, soft(f([[172, 62, 1], [138, 34], [104, 28], [94, 50], [106, 70], [140, 72]])), W); }
    lifted(x, 'M184 44Q200 38 216 44Q224 66 216 92Q200 98 184 92Q176 66 184 44Z', 14);
  } },

  // A candle in a ring of holly.
  { id: 'candle', w: 360, h: 374, draw(x) {
    // flame
    fill(x, soft([[186, 2, 1], [200, 36], [220, 68], [218, 100], [198, 122], [168, 122], [146, 102], [146, 72], [166, 42]]));
    fill(x, soft([[184, 58, 1], [198, 86], [194, 106], [180, 112], [167, 104], [168, 84]]), W);
    line(x, 'M181 112V148', 10);
    // candle with the wax running down
    fill(x, 'M126 160Q126 144 142 144H220Q236 144 236 160V350H126Z');
    line(x, 'M126 186C140 200 150 196 152 184C156 172 168 176 168 192V218C168 232 184 232 184 218V194C184 176 198 176 202 190C206 204 222 202 236 188', 9, W);
    // holly
    const LEAF = 'M0 0C6 -16 14 -24 24 -30C32 -20 44 -20 54 -36C64 -22 78 -22 92 -34C100 -20 122 -8 150 0C122 8 100 20 92 34C78 22 64 22 54 36C44 20 32 20 24 30C14 24 6 16 0 0Z';
    for (const [rot, sx] of [[-.34, 1], [-.34, -1], [.12, 1], [.12, -1]]) { x.save(); x.translate(181 + sx * 14, 334); x.scale(sx, 1); x.rotate(rot); lifted(x, LEAF, 15); if (rot > 0) line(x, 'M22 0H112', 8, W); x.restore(); }
    for (const [bx, by] of [[181, 306], [160, 340], [202, 340]]) { disc(x, bx, by, 29, W); disc(x, bx, by, 21); disc(x, bx - 6, by - 7, 5.5, W); }
    sparkle(x, 74, 92, 20); sparkle(x, 298, 118, 16);
  } },

  // An angel sounding a long trumpet.
  { id: 'angel', w: 460, h: 350, air: true, draw(x) {
    // wing
    fill(x, soft([[214, 158, 1], [196, 96], [150, 44], [84, 16], [16, 14, 1], [26, 48], [52, 70, 1], [40, 78], [66, 106, 1], [58, 116], [92, 140, 1], [88, 152], [130, 170, 1], [134, 184], [196, 190, 1]]));
    gouge(x, [[60, 44], [120, 66], [176, 126]], 9); gouge(x, [[82, 88], [130, 100], [172, 142]], 9); gouge(x, [[110, 132], [142, 136], [174, 158]], 8);
    // gown, sweeping back
    lifted(x, soft([[222, 126], [204, 152], [196, 200], [160, 262], [96, 318, 1], [140, 322], [152, 344, 1], [190, 330], [216, 348, 1], [250, 330], [284, 340, 1], [286, 268], [272, 210], [266, 150], [248, 128]]), 17);
    gouge(x, [[226, 200], [214, 264], [172, 312]], 10); gouge(x, [[250, 206], [258, 262], [246, 318]], 9);
    // trumpet
    const T = 'M262 101L374 60Q402 48 412 20L424 16L448 80L438 86Q410 72 382 82L266 113Z';
    lifted(x, T, 16); line(x, 'M396 50L406 78', 8, W);
    // sleeve
    lifted(x, soft([[226, 134], [262, 136], [306, 100, 1], [322, 112], [318, 136, 1], [290, 172], [256, 182], [228, 168]]), 16);
    // head and halo
    disc(x, 240, 92, 38, W); disc(x, 240, 92, 30); fill(x, soft([[214, 84], [206, 104], [214, 124], [236, 116]]));
    x.beginPath(); x.ellipse(232, 42, 36, 13, -.16, 0, 7); x.strokeStyle = K; x.lineWidth = 9; x.stroke();
    sparkle(x, 372, 170, 20); sparkle(x, 336, 250, 15);
  } },
];
