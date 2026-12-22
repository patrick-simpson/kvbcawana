'use strict';
// No club, or one we do not know: guests and helpers of any age.
const { fill, line, disc, sparkle, gouge, K, W } = require('./kit');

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
// The same kind of outline made of round puffs, for leaves. The points run clockwise.
function puff(pts, k = .5) {
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  pts.forEach(([a, b], i) => { const [c, e] = pts[(i + 1) % pts.length], u = c - a, v = e - b; d += `C${(a + v * k + u * .08).toFixed(1)} ${(b - u * k + v * .08).toFixed(1)} ${(c + v * k - u * .08).toFixed(1)} ${(e - u * k - v * .08).toFixed(1)} ${c} ${e}`; });
  return d + 'Z';
}
// A black shape with a white edge, so it stands clear of whatever is behind it.
const lifted = (x, d, w = 18, c = K) => { line(x, d, w, W); fill(x, d, W); fill(x, d, c); };

module.exports = [
  // An open Bible, light rising from its pages.
  { id: 'bible', w: 420, h: 330, draw(x) {
    for (const [a, r0, r1] of [[-47, 124, 176], [-24, 106, 162], [0, 92, 160], [24, 106, 162], [47, 124, 176]]) {
      x.save(); x.translate(210, 172); x.rotate(a * Math.PI / 180); fill(x, `M-5 ${-r0}L-10 ${-r1}Q0 ${-r1 - 8} 10 ${-r1}L5 ${-r0}Z`); x.restore();
    }
    // cover
    fill(x, 'M4 124Q4 112 16 110C90 98 168 104 210 136C252 104 330 98 404 110Q416 112 416 124V318Q416 330 404 330H236Q226 338 210 338Q194 338 184 330H16Q4 330 4 318Z');
    // page edges, then the pages
    line(x, 'M24 308C96 294 168 298 210 318C252 298 324 294 396 308', 8, W);
    fill(x, 'M24 126C92 116 164 122 201 152V296C160 274 92 272 24 284ZM396 126C328 116 256 122 219 152V296C260 274 328 272 396 284Z', W);
    fill(x, 'M98 142H126V174H158V202H126V258H98V202H66V174H98Z');
    for (const y of [160, 190, 220, 250]) line(x, `M250 ${y + 4}Q304 ${y - 12} 366 ${y - 8}`, 10);
  } },

  // A country church with a tall steeple.
  { id: 'church', w: 360, h: 400, draw(x) {
    // the hall, its long roof showing on both sides of the tower
    fill(x, 'M180 186L348 280L337 301L324 294V404H36V294L23 301L12 280Z');
    for (const a of [66, 252]) fill(x, `M${a} 374V322Q${a} 300 ${a + 21} 296Q${a + 42} 300 ${a + 42} 322V374Z`, W);
    // tower and steeple
    lifted(x, 'M128 404V200H116V184H128L172 62H188L232 184H244V200H232V404Z', 20);
    fill(x, 'M170 4H190V24H212V43H190V72H170V43H148V24H170Z');
    fill(x, 'M116 200H244V208H116Z', W);
    fill(x, 'M154 272V244Q154 222 180 218Q206 222 206 244V272Z', W);
    fill(x, 'M180 226C192 226 194 236 195 246L202 260H158L165 246C166 236 168 226 180 226Z'); disc(x, 180, 263, 6);
    fill(x, 'M146 404V336Q146 304 180 298Q214 304 214 336V404Z', W); fill(x, 'M155 404V338Q155 314 175 308V404ZM205 404V338Q205 314 185 308V404Z');
  } },

  // The sun coming up over the hills.
  { id: 'sunny-hills', w: 440, h: 330, draw(x) {
    const cx = 214, cy = 160;
    for (let i = -3; i <= 3; i++) { x.save(); x.translate(cx, cy); x.rotate(i * .43); const r = i % 2 ? 134 : 152; fill(x, `M-17 -94Q0 -99 17 -94L4 ${-r}Q0 ${-r - 5} -4 ${-r}Z`); x.restore(); }
    disc(x, cx, cy, 80);
    lifted(x, 'M0 334C14 262 84 198 160 208C228 222 256 280 266 334Z', 22);
    lifted(x, 'M112 334C160 256 230 200 320 200C388 202 428 268 440 334Z', 22);
    fill(x, 'M280 197C288 220 326 234 312 262C298 288 218 296 200 336H280C290 306 354 290 352 258C350 230 314 220 304 197Z', W);
    // two round trees
    for (const [a, b, r, f] of [[56, 158, 30, 250], [396, 166, 28, 262]]) { disc(x, a, b, r); fill(x, `M${a - 6} ${b}H${a + 6}V${f}H${a - 6}Z`); }
  } },

  // A dove bringing an olive branch.
  { id: 'dove', w: 460, h: 300, air: true, draw(x) {
    // far wing
    fill(x, 'M180 182C138 132 126 66 156 20C170 0 202 18 196 50C222 48 232 76 218 92C240 98 244 124 234 146L226 180Z');
    // body, head and fanned tail
    lifted(x, 'M76 156C84 132 98 122 114 122C142 122 156 150 176 166C226 190 296 200 344 194C378 184 404 170 428 170C454 172 450 200 428 204C456 208 450 236 426 236C444 248 430 272 406 262C410 284 386 292 368 276C352 262 338 252 322 250C268 280 190 288 136 258C104 236 102 206 98 180Q90 164 76 156Z', 16);
    gouge(x, [[336, 214], [374, 208], [414, 188]], 9); gouge(x, [[340, 224], [376, 226], [416, 220]], 8); gouge(x, [[332, 234], [366, 242], [396, 258]], 8);
    disc(x, 113, 150, 7.5, W);
    // near wing
    lifted(x, 'M180 196C190 124 232 40 330 12C372 4 386 34 354 58C388 60 380 96 344 96C370 104 356 134 322 130C340 142 322 170 292 162C288 196 250 226 206 222C186 218 178 210 180 196Z', 17);
    gouge(x, [[222, 180], [250, 102], [330, 38]], 11); gouge(x, [[246, 188], [272, 132], [330, 80]], 9); gouge(x, [[264, 188], [286, 158], [314, 138]], 7);
    // branch
    line(x, 'M76 158C52 170 38 196 40 234', 8);
    const LEAF = 'M0 0C6 -18 24 -26 46 -22C40 -2 22 8 0 0Z';
    for (const [a, b, t, m] of [[60, 172, 2.1, 1], [44, 198, 2.5, 1], [46, 202, .9, -1], [40, 230, 1.9, 1]]) { x.save(); x.translate(a, b); x.rotate(t); x.scale(1, m); fill(x, LEAF); x.restore(); }
  } },

  // Noah's ark, two giraffes looking out.
  { id: 'noahs-ark', w: 450, h: 350, draw(x) {
    // giraffes
    for (const [ox, oy, s, spots] of [[344, 34, .96, 3], [272, 4, 1, 4]]) {
      x.save(); x.translate(ox, oy); x.scale(s, s);
      lifted(x, soft([[4, 220, 1], [22, 120], [28, 54], [18, 44, 1], [32, 30], [36, 22, 1], [52, 24], [74, 40], [96, 50], [94, 66], [72, 70], [60, 74], [58, 130], [62, 220, 1]]), 16);
      line(x, 'M36 28L32 10M50 26L50 8', 8); disc(x, 32, 9, 7); disc(x, 50, 7, 7); disc(x, 60, 44, 5.5, W);
      for (const [a, b, r] of [[43, 86, 8], [38, 114, 8.5], [46, 142, 8.5], [34, 166, 8.5]].slice(0, spots)) disc(x, a, b, r, W);
      x.restore();
    }
    // cabin
    lifted(x, 'M64 150H256V240H64Z', 16); lifted(x, 'M36 152L74 92H246L284 152Z', 16);
    for (const a of [84, 141, 198]) fill(x, `M${a} 206V184Q${a + 19} 164 ${a + 38} 184V206Z`, W);
    // hull
    const HULL = 'M4 178C30 204 70 220 130 224H310C370 220 418 200 446 166C446 246 414 316 372 336H84C38 310 8 252 4 178Z';
    lifted(x, HULL, 18);
    line(x, 'M36 246Q120 262 224 262Q330 262 418 240M60 290Q140 300 224 300Q312 300 396 286', 8, W);
    // waves
    line(x, 'M0 340Q26 306 52 332Q78 306 104 332Q130 306 156 332Q182 306 208 332Q234 306 260 332Q286 306 312 332Q338 306 364 332Q390 306 416 332Q434 312 450 326', 12, W);
    fill(x, 'M4 354V340Q28 312 52 340Q78 312 104 340Q130 312 156 340Q182 312 208 340Q234 312 260 340Q286 312 312 340Q338 312 364 340Q390 312 416 340Q432 320 446 334V354Z');
  } },

  // A big shade tree with a swing.
  { id: 'tree-swing', w: 390, h: 380, draw(x) {
    // trunk and roots
    fill(x, soft([[104, 384, 1], [130, 356], [140, 310], [136, 250], [96, 200, 1], [120, 186, 1], [152, 216], [156, 170, 1], [196, 170, 1], [196, 218], [238, 186, 1], [258, 202, 1], [208, 262], [204, 320], [216, 358], [248, 384, 1]]));
    gouge(x, [[166, 366], [172, 310], [166, 250]], 9);
    // leaves
    fill(x, 'M110 176H280V206H226L196 228H156L126 206H110Z');
    fill(x, puff([[60, 204], [26, 160], [36, 104], [82, 68], [136, 34], [206, 32], [262, 62], [318, 92], [346, 140], [328, 192], [268, 208], [204, 190], [130, 196]]));
    line(x, 'M70 128Q86 96 122 104M168 84Q194 58 226 80M232 146Q256 120 288 138', 10, W);
    // swing
    line(x, 'M272 200V312M334 180V312', 8); line(x, 'M258 316H348', 15);
  } },
];
