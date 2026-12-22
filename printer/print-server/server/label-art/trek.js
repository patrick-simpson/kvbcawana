'use strict';
// Trek, middle school: the trail. Solid black shapes with a few white cuts.
const { fill, line, both, disc, ring, sparkle, star, gouge, K, W } = require('./kit');

const pine = (x, cx, top, bot, w) => {
  const n = 4, H = bot - top; let L = '', Rr = '';
  for (let i = 1; i <= n; i++) { const y = top + H * i / n, ww = w * (0.35 + 0.65 * i / n); L = `L${cx - ww * .5} ${y - H * .035}L${cx - ww} ${y}` + L; Rr += `L${cx + ww} ${y}L${cx + ww * .5} ${y - H * .035}`; }
  fill(x, `M${cx} ${top}${Rr.replace(/L[^L]+$/, '')}${L.replace(/^L[^L]+/, '')}Z`);
  for (let i = 2; i < n; i++) { const y = top + H * i / n - 12, ww = w * (0.35 + 0.65 * i / n); gouge(x, [[cx - ww * .1, y - H * .1], [cx + ww * .25, y - H * .06], [cx + ww * .62, y - 4]], 7); }
};

module.exports = [
  { id: 'tent', w: 430, h: 320, draw(x) {
    pine(x, 74, 6, 326, 72); pine(x, 378, 78, 326, 56);
    fill(x, 'M286 18A44 44 0 1 0 322 86A36 36 0 1 1 286 18Z');
    fill(x, 'M224 118L338 326H110Z'); fill(x, 'M224 160L262 326H186Z', W); fill(x, 'M224 160L224 326H214C216 270 212 220 224 160Z');
    line(x, 'M224 122L212 100M224 122L236 100', 9);
    gouge(x, [[250, 184], [276, 236], [312, 306]], 8); gouge(x, [[198, 184], [172, 236], [136, 306]], 8);
    sparkle(x, 170, 62, 17);
  } },

  // Campfire: a tall flame over two crossed logs, each log showing its rings.
  { id: 'campfire', w: 380, h: 300, draw(x) {
    fill(x, 'M196 6C202 64 276 92 276 152C276 202 240 230 190 230C140 230 104 202 104 152C104 120 126 102 134 70C156 86 166 104 170 122C188 92 202 54 196 6Z');
    fill(x, 'M192 104C198 142 234 150 230 182C228 204 212 214 190 214C166 214 148 204 148 182C148 150 184 142 192 104Z', W);
    fill(x, 'M190 150C196 170 210 176 208 192C206 202 198 206 190 206C180 206 172 202 172 192C172 176 186 170 190 150Z');
    sparkle(x, 308, 62, 20); sparkle(x, 66, 96, 15);
    const log = (a, b) => { line(x, `M${a}L${b}`, 62, W); line(x, `M${a}L${b}`, 46); };
    log('60 196', '320 276'); log('320 196', '60 276');
    for (const [a, b] of [[60, 196], [320, 196]]) { disc(x, a, b, 20, W); disc(x, a, b, 14); disc(x, a, b, 8, W); disc(x, a, b, 3); }
  } },

  // Compass: heavy rim, a ring to hang it by, one tilted needle.
  { id: 'compass', w: 340, h: 350, air: true, draw(x) {
    ring(x, 170, 34, 26, 14, null);
    disc(x, 170, 194, 156); disc(x, 170, 194, 122, W);
    for (const [a, b, c] of [[170, 86, 0], [278, 194, 90], [170, 302, 180], [62, 194, 270]]) { x.save(); x.translate(a, b); x.rotate(c * Math.PI / 180); fill(x, 'M0 -2L-17 30H17Z'); x.restore(); }
    x.save(); x.translate(170, 194); x.rotate(.62);
    fill(x, 'M0 -106L26 0L-26 0Z'); both(x, 'M0 106L26 0L-26 0Z', W, 9);
    x.restore(); ring(x, 170, 194, 15, 9);
  } },

  // Canoe: a long curved hull, one paddle leaning across, ripples under.
  { id: 'canoe', w: 450, h: 254, draw(x) {
    fill(x, 'M4 64C22 108 130 120 224 120C318 120 428 108 446 64C440 140 350 196 224 196C98 196 10 140 4 64Z');
    line(x, 'M58 128C150 150 300 150 392 128', 9, W);
    x.save(); x.translate(244, 156); x.rotate(0.78);
    line(x, 'M0 0V-100', 30, W); line(x, 'M0 0V-96', 13);
    line(x, 'M0 -100C-40 -110 -42 -170 -24 -196', 14, W);
    fill(x, 'M0 -96C-34 -102 -38 -156 -24 -192C-12 -206 12 -206 24 -192C38 -156 34 -102 0 -96Z');
    x.restore();
    fill(x, 'M10 232C40 214 70 214 100 232C130 250 160 250 190 232C220 214 250 214 280 232C310 250 340 250 370 232C398 216 420 216 442 232C420 242 400 248 376 250C342 256 312 254 282 246C250 256 220 256 190 246C160 256 130 256 100 246C70 256 40 250 10 232Z');
  } },

  // Backpack with the bedroll on top.
  { id: 'backpack', w: 340, h: 384, draw(x) {
    fill(x, 'M44 112C44 100 70 92 170 92C270 92 296 100 296 112L318 336C320 362 304 378 282 378H58C36 378 20 362 22 336Z');
    line(x, 'M34 66H306Q330 66 330 90V102Q330 126 306 126H34Q10 126 10 102V90Q10 66 34 66Z', 22, W);
    fill(x, 'M34 66H306Q330 66 330 90V102Q330 126 306 126H34Q10 126 10 102V90Q10 66 34 66Z');
    line(x, 'M96 66V126M244 66V126', 10, W);
    ring(x, 38, 96, 20, 8, W);
    line(x, 'M120 126C110 172 108 200 112 236M220 126C230 172 232 200 228 236', 10, W);
    line(x, 'M98 236H134M206 236H242', 12, W);
    line(x, 'M62 258H278V338C278 350 270 356 258 356H82C70 356 62 350 62 338Z', 9, W);
    line(x, 'M62 284C124 306 216 306 278 284', 9, W);
    disc(x, 170, 316, 10, W);
  } },

  // Hiking boot: laces up the shaft, lugged sole.
  { id: 'boot', w: 400, h: 320, draw(x) {
    fill(x, 'M72 8H200C204 62 208 104 236 124C272 142 334 150 366 196C382 218 388 240 388 262V278H18V236C18 196 36 154 54 118C66 90 68 50 72 8Z');
    fill(x, 'M10 288H394C396 304 388 316 376 316H338V302H314V316H278V302H254V316H218V302H194V316H158V302H134V316H98V302H74V316H30C16 316 8 304 10 288Z');
    for (const d of ['M104 44L186 40', 'M106 74L192 70', 'M114 104L200 100']) line(x, d, 9, W);
    line(x, 'M76 28H196', 9, W);
    gouge(x, [[198, 112], [226, 134], [258, 144]], 8);
    line(x, 'M300 164C336 190 346 224 344 262', 9, W);
  } },

  // Lantern: wire handle, glass with a flame inside.
  { id: 'lantern', w: 300, h: 364, draw(x) {
    line(x, 'M80 92C76 14 224 14 220 92', 15);
    fill(x, 'M60 124C66 96 106 76 150 70C194 76 234 96 240 124Z'); fill(x, 'M130 70V44H170V70Z');
    both(x, 'M80 124H220L238 300H62Z', W, 12);
    line(x, 'M104 128L96 296M196 128L204 296', 10);
    fill(x, 'M150 158C158 190 184 202 184 238C184 264 168 276 150 276C132 276 116 264 116 238C116 216 132 206 138 190C146 194 148 198 150 204C156 192 154 176 150 158Z');
    fill(x, 'M150 228C154 240 164 244 162 256C160 264 156 266 150 266C144 266 138 264 138 256C138 244 148 240 150 228Z', W);
    fill(x, 'M50 300H250Q258 300 258 310V340Q258 350 248 350H52Q42 350 42 340V310Q42 300 50 300Z');
    line(x, 'M62 324H238', 8, W);
  } },

  // Trail signpost: two blank arrow boards on a post.
  { id: 'signpost', w: 390, h: 400, draw(x) {
    fill(x, 'M166 28L192 6L218 28V400H166Z'); gouge(x, [[186, 310], [190, 350], [184, 392]], 7);
    const bd = (d, gx, gy) => { line(x, d, 24, W); fill(x, d); gouge(x, [[gx, gy], [gx + 60, gy - 8], [gx + 120, gy]], 7); };
    bd('M34 54H290L354 100L290 146H34Z', 70, 100); bd('M356 172H100L36 218L100 264H356Z', 160, 218);
    disc(x, 58, 100, 8, W); disc(x, 332, 218, 8, W);
    fill(x, 'M110 400C130 384 160 392 192 396C226 392 262 384 284 400Z');
  } },

  // Binoculars: two fat lenses, two eyepieces, a hinge between.
  { id: 'binoculars', w: 400, h: 300, air: true, draw(x) {
    fill(x, 'M62 30Q62 14 78 14H146Q162 14 162 30V120H62Z'); fill(x, 'M238 30Q238 14 254 14H322Q338 14 338 30V120H238Z');
    line(x, 'M62 58H162M238 58H338', 8, W);
    fill(x, 'M144 112H256V176H144Z');
    disc(x, 108, 196, 96); disc(x, 292, 196, 96);
    line(x, 'M200 110V300', 9, W);
    for (const c of [108, 292]) { disc(x, c, 196, 66, W); disc(x, c, 196, 40); disc(x, c - 12, 182, 13, W); }
    ring(x, 200, 150, 16, 8, W);
  } },

  // Log cabin: notched log ends, one chimney with a ribbon of smoke.
  { id: 'cabin', w: 440, h: 336, draw(x) {
    fill(x, 'M300 66H344V160H300Z');
    line(x, 'M328 58C296 36 356 20 322 2', 14); line(x, 'M356 56C380 40 350 28 366 10', 10);
    fill(x, 'M22 208L220 70L418 208Z');
    line(x, 'M68 190L220 92L372 190', 8, W);
    for (let i = 0; i < 4; i++) {
      const y = 202 + i * 36, a = i % 2 ? 76 : 54, b = i % 2 ? 364 : 386;
      fill(x, `M${a + 14} ${y}H${b - 14}Q${b} ${y} ${b} ${y + 14}Q${b} ${y + 28} ${b - 14} ${y + 28}H${a + 14}Q${a} ${y + 28} ${a} ${y + 14}Q${a} ${y} ${a + 14} ${y}Z`);
    }
    fill(x, 'M194 340V262Q194 238 220 238Q246 238 246 262V340Z', W); disc(x, 234, 298, 7);
    fill(x, 'M104 220H152V264H104Z', W);
    fill(x, 'M288 220H336V264H288Z', W);
  } },

  // Moose, face on: the long nose, the dangling bell, the wide flat antlers.
  { id: 'moose', w: 470, h: 410, air: true, draw(x) {
    const antler = () => {
      fill(x, 'M262 170C290 130 340 120 400 126C432 130 452 154 444 182C420 204 330 212 262 192Z');
      fill(x, 'M290 134L296 74L326 124ZM328 126L342 60L366 122ZM366 124L388 62L402 128ZM400 128L434 76L428 140ZM436 150L468 132L452 176ZM440 180L466 184L434 198Z');
      line(x, 'M286 176C320 166 370 164 420 168', 8, W);
    };
    antler(); x.save(); x.translate(470, 0); x.scale(-1, 1); antler(); x.restore();
    for (const m of [0, 1]) { x.save(); if (m) { x.translate(470, 0); x.scale(-1, 1); }
      const e = 'M184 204C150 206 108 224 92 262C136 258 176 240 194 222Z'; line(x, e, 18, W); fill(x, e); x.restore(); }
    fill(x, 'M235 112C262 112 280 130 284 160C288 196 296 236 306 268C316 284 324 296 322 316C320 346 290 364 235 364C180 364 150 346 148 316C146 296 154 284 164 268C174 236 182 196 186 160C190 130 208 112 235 112Z');
    fill(x, 'M222 360C214 390 224 410 235 412C246 410 256 390 248 360Z');
    disc(x, 204, 204, 9, W); disc(x, 266, 204, 9, W);
    line(x, 'M200 366C222 376 248 376 270 366', 8, W);
    line(x, 'M166 290C200 278 270 278 304 290', 9, W);
    for (const s of [-1, 1]) gouge(x, [[235 + s * 12, 330], [235 + s * 28, 318], [235 + s * 38, 336]], 8);
  } },

  // Axe in a stump: rings on top, the handle leaning out.
  { id: 'axe', w: 380, h: 340, draw(x) {
    fill(x, 'M56 196C50 240 66 284 56 332H324C314 284 330 240 324 196Z');
    both(x, 'M56 196C56 166 126 152 190 152C254 152 324 166 324 196C324 224 254 240 190 240C126 240 56 224 56 196Z', W, 9);
    line(x, 'M104 196C104 182 144 174 190 174C236 174 276 182 276 196C276 208 236 216 190 216C144 216 104 208 104 196Z', 7);
    gouge(x, [[96, 262], [92, 296], [100, 324]], 7); gouge(x, [[280, 258], [288, 292], [282, 324]], 7); gouge(x, [[190, 270], [186, 300], [192, 326]], 7);
    x.save(); x.translate(200, 226); x.rotate(0.3);
    line(x, 'M0 -196V-60', 28, W); fill(x, 'M-10 -200H10V-50H-10Z');
    line(x, 'M36 -100H-12C-34 -108 -56 -122 -72 -134C-82 -100 -82 -50 -72 -16C-56 -28 -34 -42 -12 -50H36Z', 12, W);
    fill(x, 'M36 -100H-12C-34 -108 -56 -122 -72 -134C-82 -100 -82 -50 -72 -16C-56 -28 -34 -42 -12 -50H36Z');
    gouge(x, [[-60, -108], [-56, -74], [-50, -40]], 6);
    x.restore();
  } },
];
