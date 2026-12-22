'use strict';
// Cubbies (ages 3 to 5): an apple orchard and gentle woodland. Solid black shapes, a few white
// cuts. No bear (that is Awana's own character), no bees, nothing that reads as an allergy.
const { fill, line, both, disc, ring, sparkle, gouge, K, W } = require('./kit');

const halo = (x, d, w = 12) => { line(x, d, w, W); fill(x, d); };
// An apple about the origin, 44 wide each side, stem and leaf on top.
const APPLE = 'M0 -20C-12 -34 -44 -32 -46 0C-48 34 -22 54 0 44C22 54 48 34 46 0C44 -32 12 -34 0 -20Z';
const apple = (x, cx, cy, s, flip) => {
  x.save(); x.translate(cx, cy); x.scale(flip ? -s : s, s);
  fill(x, APPLE, W); line(x, APPLE, 9 / s);
  line(x, 'M0 -20Q2 -36 12 -44', 8 / s); fill(x, 'M8 -34C18 -52 36 -50 40 -46C36 -30 20 -28 8 -34Z');
  x.restore();
};
// Wool or cloud edge: a closed ellipse with n round bumps.
const scallop = (cx, cy, rx, ry, n, bump) => {
  const pt = (a, k = 1) => [cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k].map(v => v.toFixed(1));
  let d = 'M' + pt(0).join(' ');
  for (let i = 0; i < n; i++) { const a0 = i / n * Math.PI * 2, a1 = (i + 1) / n * Math.PI * 2, c = pt((a0 + a1) / 2, bump), p = pt(a1); d += `Q${c.join(' ')} ${p.join(' ')}`; }
  return d + 'Z';
};

module.exports = [
  // The apple tree and the honey pot from the old Cubbies tag, without the bee.
  { id: 'appletree', w: 380, h: 340, draw(x) {
    fill(x, 'M118 335C132 290 134 250 122 200L92 168L108 156L136 180L140 140L170 140L172 184L206 156L220 170L186 204C178 250 182 292 200 335Z');
    fill(x, 'M60 196C22 196 0 168 8 138C-4 104 22 74 52 76C62 38 104 22 132 40C158 8 214 14 226 50C264 48 290 82 276 116C298 146 276 190 238 188C222 212 186 214 168 198C146 218 112 216 96 196C86 202 72 202 60 196Z');
    for (const [a, b] of [[62, 128], [128, 88], [204, 92], [232, 146], [148, 158]]) {
      fill(x, `M${a} ${b - 12}C${a - 12} ${b - 22} ${a - 25} ${b - 10} ${a - 21} ${b + 6}C${a - 18} ${b + 20} ${a - 8} ${b + 24} ${a} ${b + 19}C${a + 8} ${b + 24} ${a + 18} ${b + 20} ${a + 21} ${b + 6}C${a + 25} ${b - 10} ${a + 12} ${b - 22} ${a} ${b - 12}Z`, W);
      line(x, `M${a} ${b - 12}Q${a + 1} ${b - 22} ${a + 8} ${b - 27}`, 6, W);
    }
    gouge(x, [[30, 112], [34, 90], [56, 88]], 8); gouge(x, [[168, 46], [186, 30], [206, 44]], 8); gouge(x, [[88, 184], [112, 196], [126, 186]], 7);
    gouge(x, [[152, 318], [156, 270], [150, 222]], 7);
    both(x, 'M268 262C246 284 250 326 270 338L350 338C370 326 374 284 352 262Z', W, 9);
    both(x, 'M260 244H360Q368 244 368 253Q368 263 360 263H260Q252 263 252 253Q252 244 260 244Z', K, 6);
    fill(x, 'M264 262H356C358 282 340 280 338 292C336 306 322 306 320 290C318 280 306 284 304 298C302 314 286 312 284 294C282 280 264 284 264 262Z');
  } },
  // Basket heaped with apples.
  { id: 'basket', w: 380, h: 300, draw(x) {
    line(x, 'M62 176C70 30 310 30 318 176', 14);
    apple(x, 104, 132, 1.2); apple(x, 276, 132, 1.2, true); apple(x, 190, 100, 1.4);
    halo(x, 'M40 164H340Q352 164 350 176L318 280Q314 296 296 296H84Q66 296 62 280L30 176Q28 164 40 164Z', 12);
    line(x, 'M40 208Q190 228 340 208', 10, W); line(x, 'M50 252Q190 272 330 252', 10, W);
    line(x, 'M120 212V250M250 212V250M190 258V294', 10, W);
  } },
  // Honey pot with a dipper standing in it.
  { id: 'honeypot', w: 340, h: 340, draw(x) {
    line(x, 'M190 128L262 42', 15);
    x.save(); x.translate(274, 30); x.rotate(-.85); fill(x, 'M-34 -24H34Q46 -24 46 -12V12Q46 24 34 24H-34Q-46 24 -46 12V-12Q-46 -24 -34 -24Z');
    line(x, 'M-18 -24V24M2 -24V24M22 -24V24', 8, W); x.restore();
    fill(x, 'M70 134C20 184 16 290 82 328Q92 336 106 336H234Q248 336 258 328C324 290 320 184 270 134Z');
    fill(x, 'M60 108H280Q294 108 294 122Q294 136 280 136H60Q46 136 46 122Q46 108 60 108Z');
    fill(x, 'M74 136H266C268 176 246 174 244 196C242 218 226 218 224 196C222 176 202 180 200 204C198 226 180 226 178 202C176 182 154 186 152 208C150 226 134 224 132 204C130 182 108 186 106 166C104 150 84 152 74 136Z', W);
    sparkle(x, 170, 276, 24, W);
  } },
  // Lamb with a woolly coat, looking left.
  { id: 'lamb', w: 410, h: 300, draw(x) {
    fill(x, 'M130 214H156V292Q156 300 148 300H138Q130 300 130 292ZM190 214H216V292Q216 300 208 300H198Q190 300 190 292ZM268 214H294V292Q294 300 286 300H276Q268 300 268 292ZM328 214H354V292Q354 300 346 300H336Q328 300 328 292Z');
    both(x, scallop(246, 144, 150, 82, 13, 1.22), W, 10);
    x.save(); x.beginPath(); x.rect(0, 0, 410, 300); x.clip();
    for (const [cx, cy] of [[190, 120], [290, 110], [250, 176], [336, 160]]) line(x, `M${cx - 22} ${cy}C${cx - 22} ${cy - 24} ${cx + 22} ${cy - 24} ${cx + 22} ${cy}C${cx + 22} ${cy + 12} ${cx + 2} ${cy + 14} ${cx + 2} ${cy + 2}`, 8);
    x.restore();
    fill(x, 'M24 150C20 112 62 92 100 112C124 126 138 160 130 196C124 222 96 236 70 226C42 216 28 186 24 150Z');
    halo(x, 'M104 110C132 78 168 92 164 122C146 140 122 134 104 110Z', 8);
    disc(x, 62, 144, 10, W);
    fill(x, 'M20 176Q40 196 66 190L58 212Q32 214 20 176Z', K);
  } },
  // Scarecrow on his post, in a floppy hat. Round mitten hands, no straw.
  { id: 'scarecrow', w: 360, h: 380, draw(x) {
    fill(x, 'M170 280H190V380H170Z');
    fill(x, 'M0 380V366Q40 348 90 366T190 366T290 364T360 362V380Z');
    fill(x, 'M62 168L124 140H236L298 168L318 206H260L254 300H106L100 206H42Z');
    disc(x, 32, 214, 24); disc(x, 328, 214, 24);
    both(x, 'M134 200H192V256H134Z', W, 7); line(x, 'M148 228H178', 7);
    line(x, 'M104 268H256', 7, W);
    halo(x, 'M180 56C226 56 238 100 226 128C216 150 144 150 134 128C122 100 134 56 180 56Z', 10);
    disc(x, 158, 106, 9, W); disc(x, 202, 106, 9, W); line(x, 'M154 128Q180 142 206 128', 7, W);
    halo(x, 'M66 76C110 54 250 54 294 76C300 88 288 92 274 88C230 98 130 98 86 88C72 92 60 88 66 76Z', 10);
    halo(x, 'M118 70C118 8 242 8 242 70Z', 10); line(x, 'M120 56H240', 9, W);
  } },
  // Hedgehog, nose to the right.
  { id: 'hedgehog', w: 420, h: 270, draw(x) {
    let d = 'M20 246'; const cx = 190, cy = 246, rx = 170, ry = 196, n = 18;
    for (let i = 0; i <= n; i++) {
      const a = Math.PI + (i / n) * (Math.PI * .92); const p = [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry];
      const am = a + (Math.PI * .92 / n) / 2; const t = [cx + Math.cos(am) * (rx + 34), cy + Math.sin(am) * (ry + 34)];
      if (i === 0) d += `L${p[0].toFixed(1)} ${p[1].toFixed(1)}`; else d += `L${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
      if (i < n) d += `L${t[0].toFixed(1)} ${t[1].toFixed(1)}`;
    }
    d += 'L336 246Z';
    fill(x, d);
    gouge(x, [[90, 170], [130, 120], [190, 96]], 7); gouge(x, [[150, 190], [196, 150], [260, 132]], 7); gouge(x, [[60, 220], [86, 200], [112, 196]], 6);
    both(x, 'M292 112C250 160 250 220 290 250C330 254 388 252 408 232C388 192 344 134 292 112Z', W, 10);
    disc(x, 402, 228, 15); disc(x, 338, 186, 12);
    fill(x, 'M112 244H180Q188 244 188 252V262Q188 270 180 270H120Q112 270 112 262ZM256 244H324Q332 244 332 252V262Q332 270 324 270H264Q256 270 256 262Z');
  } },
  // Birdhouse on a post, with a perch and a round door. Empty.
  { id: 'birdhouse', w: 290, h: 360, draw(x) {
    fill(x, 'M130 200H160V360H130Z');
    line(x, 'M132 300Q104 286 84 296M158 316Q184 296 206 304', 9);
    fill(x, 'M24 104L145 18L266 104Q268 116 256 116H34Q22 116 24 104Z');
    fill(x, 'M50 122H240V212Q240 220 232 220H58Q50 220 50 212Z');
    disc(x, 145, 160, 30, W);
    line(x, 'M108 206H182', 9, W);    line(x, 'M70 124V218M220 124V218', 7, W); gouge(x, [[110, 62], [146, 44], [186, 62]], 7);
    fill(x, 'M0 360V342Q40 322 86 342T178 340T290 336V360Z');
  } },
  // Wagon with a long handle.
  { id: 'wagon', w: 440, h: 310, draw(x) {
    line(x, 'M130 190L36 262', 15); ring(x, 24, 270, 18, 10, null);
    fill(x, 'M110 112H386Q396 112 394 122L378 214Q376 224 366 224H130Q120 224 118 214L102 122Q100 112 110 112Z');
    line(x, 'M116 150H382M122 188H376', 8, W);
    fill(x, 'M98 98H398Q408 98 408 108V116Q408 124 398 124H98Q88 124 88 116V108Q88 98 98 98Z');
    for (const wx of [176, 332]) { halo(x, `M${wx - 58} 252A58 58 0 1 1 ${wx + 58} 252A58 58 0 1 1 ${wx - 58} 252Z`, 8); ring(x, wx, 252, 38, 9, null, W); disc(x, wx, 252, 14, W); }
  } },
  // Sunflower on a long stem. No seeds drawn in the middle.
  { id: 'sunflower', w: 300, h: 390, draw(x) {
    fill(x, 'M144 190C150 260 142 340 146 390H160C156 340 166 260 158 190Z');
    fill(x, 'M148 340C96 348 56 320 44 274C96 274 138 302 148 340Z'); fill(x, 'M158 300C204 308 244 280 254 238C204 236 166 262 158 300Z');
    gouge(x, [[146, 334], [110, 312], [74, 288]], 5, W);
    for (let i = 0; i < 12; i++) { x.save(); x.translate(150, 130); x.rotate(i * Math.PI / 6); fill(x, 'M0 -56C24 -76 28 -108 0 -128C-28 -108 -24 -76 0 -56Z'); gouge(x, [[0, -72], [4, -92], [0, -114]], 5); x.restore(); }
    disc(x, 150, 130, 64, W); disc(x, 150, 130, 56); ring(x, 150, 130, 36, 9, null, W); sparkle(x, 150, 130, 24, W);
  } },
  // Owl on a branch.
  { id: 'owl', w: 340, h: 340, draw(x) {
    fill(x, 'M0 308C60 292 140 304 200 296C250 290 300 300 340 322L338 340C296 322 250 316 200 318C140 322 60 316 0 332Z');
    fill(x, 'M60 72L88 98C110 84 140 78 170 78C200 78 230 84 252 98L280 72L284 138C292 160 296 190 288 220C276 276 230 308 170 308C110 308 64 276 52 220C44 190 48 160 56 138Z');
    for (const ex of [118, 222]) { disc(x, ex, 144, 42, W); disc(x, ex, 144, 30); disc(x, ex + (ex < 170 ? 6 : -6), 138, 10, W); }
    fill(x, 'M170 156L184 182L170 198L156 182Z', W);
    for (const [cx, cy] of [[170, 236], [128, 250], [212, 250], [170, 270]]) line(x, `M${cx - 18} ${cy}Q${cx} ${cy + 16} ${cx + 18} ${cy}`, 8, W);
    gouge(x, [[66, 190], [74, 240], [106, 274]], 7); gouge(x, [[274, 190], [266, 240], [234, 274]], 7);
    fill(x, 'M110 296H134V312H110ZM206 296H230V312H206Z');
  } },
  // Toadstool cottage with a round door.
  { id: 'mushroom', w: 340, h: 330, draw(x) {
    both(x, 'M112 168C110 220 100 270 78 322H262C240 270 230 220 228 168Z', W, 11);
    fill(x, 'M140 322V274Q170 232 200 274V322Z');
    ring(x, 170, 222, 0.1, 0, null);
    fill(x, 'M18 184C18 86 90 14 170 14C250 14 322 86 322 184Q170 156 18 184Z');
    for (const [cx, cy, rx, ry] of [[170, 56, 30, 20], [84, 108, 24, 18], [256, 108, 24, 18], [128, 150, 20, 12], [212, 148, 20, 12]]) { x.beginPath(); x.ellipse(cx, cy, rx, ry, 0, 0, 7); x.fillStyle = W; x.fill(); }
    fill(x, 'M0 330V318Q40 304 80 318T170 318T260 318T340 316V330Z');
    
  } },
  // Pumpkin with its vine.
  { id: 'pumpkin', w: 380, h: 300, draw(x) {
    fill(x, 'M190 74C128 50 38 80 28 170C22 250 92 292 190 292C288 292 358 250 352 170C342 80 252 50 190 74Z');
    line(x, 'M190 78C150 122 150 244 190 290', 11, W); line(x, 'M118 76C70 124 74 232 124 284', 10, W); line(x, 'M262 76C310 124 306 232 256 284', 10, W);
    fill(x, 'M178 78C174 48 182 28 204 16L222 36C210 46 208 58 212 78Z');
    line(x, 'M214 36C256 24 286 44 274 72', 9);
    fill(x, 'M260 48C282 26 312 28 326 40C314 62 286 70 260 48Z'); gouge(x, [[268, 50], [292, 46], [316, 40]], 4);
  } },
];
