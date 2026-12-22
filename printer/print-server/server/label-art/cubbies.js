'use strict';
// Cubbies (ages 3 to 5): an apple orchard and gentle woodland. Solid black shapes, a few white
// cuts. No bear (that is Awana's own character), no bees, nothing that reads as an allergy.
const { fill, line, both, disc, ring, gouge, K, W } = require('./kit');

// Draws only down to y = h, so nothing white runs into the hill the picture stands on.
const above = (x, h, f) => { x.save(); x.beginPath(); x.rect(-600, -600, 1200, h + 596); x.clip(); f(); x.restore(); };
// A black shape with a white edge around it, so it reads against black behind it.
const halo = (x, d, w = 20, h = 600) => { above(x, h, () => line(x, d, w, W)); fill(x, d); };
// Every animal in the set looks out of the same eye: white, with the pupil to one side.
const eye = (x, cx, cy, r, look = 0) => { disc(x, cx, cy, r, W); disc(x, cx + look, cy + 1, r * .56); };
const at = (x, X, Y, turn, f) => { x.save(); x.translate(X, Y); x.rotate(turn); f(); x.restore(); };
// Draws the same thing twice, the second time mirrored about x = cx.
const twice = (x, cx, f) => { f(); x.save(); x.translate(2 * cx, 0); x.scale(-1, 1); f(); x.restore(); };
// White wool with a black edge, from a ring of puffs.
const wool = (x, puffs, edge) => { for (const [a, b, r] of puffs) disc(x, a, b, r + edge); for (const [a, b, r] of puffs) disc(x, a, b, r, W); };
const oval = (cx, cy, rx, ry) => `M${cx - rx} ${cy}A${rx} ${ry} 0 1 1 ${cx + rx} ${cy}A${rx} ${ry} 0 1 1 ${cx - rx} ${cy}Z`;
// A solid apple about (cx, cy), about 130 wide at s = 1.
const apple = (x, cx, cy, s, turn = 0) => at(x, cx, cy, turn, () => {
  x.scale(s, s);
  halo(x, 'M0 -44C-20 -66 -68 -58 -68 -4C-68 44 -32 72 -8 62Q0 58 8 62C32 72 68 44 68 -4C68 -58 20 -66 0 -44Z', 20 / s);
  line(x, 'M0 -44Q2 -66 12 -76', 11 / s);
  fill(x, 'M10 -62C22 -90 50 -92 62 -84C58 -60 34 -48 10 -62Z');
  line(x, 'M-46 4C-48 -14 -42 -28 -30 -34', 11 / s, W);
});

module.exports = [
  // The apple tree and the honey pot from the old Cubbies tag, without the bee.
  { id: 'apple-tree', w: 380, h: 335, draw(x) {
    fill(x, 'M118 335C132 290 134 250 122 200L92 168L108 156L136 180L140 140L170 140L172 184L206 156L220 170L186 204C178 250 182 292 200 335Z');
    fill(x, 'M60 196C22 196 0 168 8 138C-4 104 22 74 52 76C62 38 104 22 132 40C158 8 214 14 226 50C264 48 290 82 276 116C298 146 276 190 238 188C222 212 186 214 168 198C146 218 112 216 96 196C86 202 72 202 60 196Z');
    for (const [a, b] of [[62, 128], [128, 88], [204, 92], [232, 146], [148, 158]]) {
      fill(x, `M${a} ${b - 12}C${a - 12} ${b - 22} ${a - 25} ${b - 10} ${a - 21} ${b + 6}C${a - 18} ${b + 20} ${a - 8} ${b + 24} ${a} ${b + 19}C${a + 8} ${b + 24} ${a + 18} ${b + 20} ${a + 21} ${b + 6}C${a + 25} ${b - 10} ${a + 12} ${b - 22} ${a} ${b - 12}Z`, W);
      line(x, `M${a} ${b - 12}Q${a + 1} ${b - 22} ${a + 8} ${b - 27}`, 7, W);
    }
    gouge(x, [[30, 112], [34, 90], [56, 88]], 8); gouge(x, [[168, 46], [186, 30], [206, 44]], 8);
    gouge(x, [[152, 318], [156, 270], [150, 222]], 7);
    both(x, 'M268 262C246 284 250 326 270 338L350 338C370 326 374 284 352 262Z', W, 9);
    both(x, 'M260 244H360Q368 244 368 253Q368 263 360 263H260Q252 263 252 253Q252 244 260 244Z', K, 6);
    fill(x, 'M264 262H356C358 282 340 280 338 292C336 306 322 306 320 290C318 280 306 284 304 298C302 314 286 312 284 294C282 280 264 284 264 262Z');
  } },
  // Woven basket heaped with apples.
  { id: 'apple-basket', w: 400, h: 334, draw(x) {
    line(x, 'M48 196C40 -46 360 -46 352 196', 17);
    at(x, 196, 0, 0, () => { x.scale(-1, 1); apple(x, 98, 160, .9, .12); }); apple(x, 302, 160, .9, .12); apple(x, 200, 134, 1.12);
    halo(x, 'M42 218H358L326 318Q322 334 306 334H94Q78 334 74 318Z', 20, 334);
    for (let i = -2; i < 2; i++) line(x, `M${200 + i * 62} 246L${254 + i * 54} 312M${262 + i * 62} 246L${200 + i * 54} 312`, 10, W);
    halo(x, 'M34 186H366Q380 186 380 200V210Q380 224 366 224H34Q20 224 20 210V200Q20 186 34 186Z', 20);
  } },
  // Honey pot with the dipper standing in it.
  { id: 'honey-pot', w: 340, h: 356, draw(x) {
    at(x, 196, 160, .6, () => {
      line(x, 'M0 0V-80', 16);
      fill(x, oval(0, -112, 35, 48));
      line(x, 'M-44 -134Q0 -120 44 -134M-46 -112Q0 -98 46 -112M-44 -90Q0 -76 44 -90', 10, W);
      disc(x, 0, -162, 10);
    });
    fill(x, 'M84 178C22 210 8 302 74 350Q84 356 98 356H242Q256 356 266 350C332 302 318 210 256 178Z');
    fill(x, 'M66 144H274Q292 144 292 162Q292 180 274 180H66Q48 180 48 162Q48 144 66 144Z');
    fill(x, 'M80 190H260C276 206 272 232 250 230C236 228 236 246 234 264C232 284 206 284 204 264C202 248 196 238 184 240C172 242 172 264 170 288C168 310 140 310 138 288C136 264 134 244 122 242C110 240 110 254 100 256C82 258 80 240 74 226C70 212 70 202 80 190Z', W);
  } },
  // Lamb with a curly coat, looking at you.
  { id: 'lamb', w: 420, h: 316, draw(x) {
    fill(x, 'M142 220H176V304Q176 316 164 316H152Q140 316 140 304ZM196 230H230V304Q230 316 218 316H206Q194 316 194 304ZM286 230H320V304Q320 316 308 316H296Q284 316 284 304ZM338 214H372V304Q372 316 360 316H348Q336 316 336 304Z');
    wool(x, [[150, 118, 46], [204, 76, 48], [268, 70, 46], [328, 92, 46], [368, 142, 38], [350, 192, 44], [292, 212, 44], [230, 216, 44], [170, 200, 46], [138, 184, 46], [240, 140, 86], [300, 146, 74]], 12);
    line(x, 'M226 112C230 86 270 88 268 114C266 134 242 132 246 116M300 160C304 134 344 136 342 162C340 182 316 180 320 164M208 186C212 160 252 162 250 188C248 208 224 206 228 190', 10);
    twice(x, 94, () => halo(x, 'M52 126C32 100 8 110 2 130C12 152 36 158 56 148Z', 16));
    halo(x, 'M94 74C136 74 150 116 142 158C136 196 118 216 94 216C70 216 52 196 46 158C38 116 52 74 94 74Z', 20);
    wool(x, [[64, 74, 22], [94, 58, 26], [124, 74, 22], [94, 76, 22]], 11);
    eye(x, 74, 138, 13, 3); eye(x, 114, 138, 13, -3); line(x, 'M78 178Q94 194 110 178', 10, W);
  } },
  // Watering can with a daisy on its side. Nothing pours out of it.
  { id: 'watering-can', w: 452, h: 306, draw(x) {
    line(x, 'M120 118C44 92 2 146 28 204C44 240 84 260 120 264', 18);
    line(x, 'M138 110C140 6 270 6 272 110', 17);
    fill(x, 'M280 276V196C316 188 338 154 350 100L390 112C378 198 344 262 280 276Z');
    at(x, 376, 82, .29, () => { fill(x, 'M-20 26C-22 10 -36 4 -52 -8H52C36 4 22 10 20 26Z'); halo(x, 'M-54 -36H54Q65 -36 65 -24Q65 -12 54 -12H-54Q-65 -12 -65 -24Q-65 -36 -54 -36Z', 18); });
    fill(x, 'M112 98H298Q310 98 310 111Q310 124 298 124H296L308 290Q309 306 294 306H116Q101 306 102 290L114 124H112Q100 124 100 111Q100 98 112 98Z');
    line(x, 'M120 134H290', 10, W);
    for (let i = 0; i < 6; i++) at(x, 205, 220, i * Math.PI / 3, () => fill(x, oval(0, -36, 17, 24), W));
    disc(x, 205, 220, 19);
  } },
  // Hedgehog out for a walk, nose to the right.
  { id: 'hedgehog', w: 430, h: 288, draw(x) {
    const n = 15, pt = (a, r) => `${(204 + Math.cos(a) * (150 + r)).toFixed(1)} ${(236 + Math.sin(a) * (172 + r)).toFixed(1)}`;
    let d = 'M92 262Q58 264 54 250';
    for (let i = 0; i <= n; i++) { const a = Math.PI * (.97 + i * .8 / n); d += `L${pt(a, 0)}`; if (i < n) d += `L${pt(a + .055, 46)}`; }
    fill(x, 'M108 240H172V276Q172 288 160 288H112Q98 288 100 276ZM262 240H330V276Q330 288 318 288H268Q254 288 256 276Z');
    fill(x, d + 'L330 262Z');
    both(x, 'M284 126C326 120 350 150 372 182C390 200 410 206 416 222C412 246 384 260 336 262H286C250 232 244 160 284 126Z', W, 12);
    disc(x, 412, 218, 17); disc(x, 344, 188, 13); line(x, 'M352 236Q372 240 386 228', 9);
    ring(x, 282, 136, 21, 12, W);
    line(x, 'M96 212L120 190M112 156L136 142M156 206L182 188M168 124L194 118M170 164L196 152M214 194L236 180M216 98L238 100M222 142L242 134', 10, W);
  } },
  // Birdhouse on a post, with a little bird on the roof.
  { id: 'birdhouse', w: 320, h: 380, draw(x) {
    fill(x, 'M143 290H179V380H143Z');
    fill(x, 'M143 378C106 382 74 362 64 330C102 326 134 348 143 378ZM179 372C182 340 212 320 250 322C244 354 214 374 179 372Z');
    fill(x, 'M80 192L161 134L242 192V288Q242 300 230 300H92Q80 300 80 288Z');
    disc(x, 161, 220, 33, W); disc(x, 161, 276, 9, W);
    halo(x, 'M22 214L161 108L300 214L282 236Q276 242 268 236L161 154L54 236Q46 242 40 236Z', 18);
    line(x, 'M138 90V132M164 90V122', 11);
    fill(x, 'M220 44L190 32C178 6 142 4 130 30C122 48 104 56 64 40C64 82 106 102 144 100C176 98 196 76 194 54Z');
    disc(x, 166, 34, 8, W); line(x, 'M108 64C118 84 144 86 158 68', 10, W);
  } },
  // Little wagon with its handle up.
  { id: 'wagon', w: 450, h: 296, draw(x) {
    line(x, 'M140 196C74 196 60 150 44 52', 17); line(x, 'M14 50L74 40', 20);
    fill(x, 'M112 120H424L408 212Q406 224 394 224H140Q128 224 126 212Z');
    line(x, 'M150 150H386', 11, W);
    halo(x, 'M104 74H434Q446 74 446 88V98Q446 112 434 112H104Q92 112 92 98V88Q92 74 104 74Z', 20);
    for (const cx of [186, 352]) { above(x, 296, () => disc(x, cx, 236, 70, W)); disc(x, cx, 236, 60); ring(x, cx, 236, 34, 11, null, W); disc(x, cx, 236, 10, W); }
  } },
  // Sunflower with two big leaves.
  { id: 'sunflower', w: 320, h: 366, draw(x) {
    line(x, 'M162 220C168 270 156 320 160 360', 19);
    fill(x, 'M158 352C106 356 56 326 40 270C102 264 148 302 158 352Z'); fill(x, 'M162 322C166 276 210 244 272 252C262 304 214 336 162 322Z');
    line(x, 'M74 290Q112 306 136 334M242 270Q206 280 184 304', 9, W);
    for (let i = 0; i < 14; i++) at(x, 160, 126, i * Math.PI / 7, () => halo(x, 'M0 -50C34 -78 30 -104 0 -122C-30 -104 -34 -78 0 -50Z', 15));
    disc(x, 160, 126, 71, W); disc(x, 160, 126, 60);
    x.save(); x.beginPath(); x.arc(160, 126, 48, 0, 7); x.clip();
    for (const o of [-34, 0, 34]) line(x, `M${160 + o - 60} 66L${160 + o + 60} 186M${160 + o + 60} 66L${160 + o - 60} 186`, 8, W);
    x.restore();
  } },
  // Owl on a tree stump.
  { id: 'owl', w: 320, h: 366, draw(x) {
    fill(x, 'M62 306H258C258 332 270 350 290 366H30C50 350 62 332 62 306Z');
    fill(x, 'M62 6C84 30 116 38 160 38C204 38 236 30 258 6C274 44 276 78 276 116V212C276 282 232 314 188 314H132C88 314 44 282 44 212V116C44 78 46 44 62 6Z');
    twice(x, 160, () => { disc(x, 106, 112, 46, W); line(x, 'M74 188C68 218 74 246 92 268', 10, W); });
    disc(x, 113, 114, 28); disc(x, 207, 114, 28); disc(x, 121, 104, 9, W); disc(x, 215, 104, 9, W);
    fill(x, 'M160 138L183 164L160 194L137 164Z', W);
    fill(x, 'M160 206C124 198 98 218 100 244C102 270 132 282 160 282C188 282 218 270 220 244C222 218 196 198 160 206Z', W);
    line(x, 'M118 228Q132 244 146 228Q160 244 174 228Q188 244 202 228M132 254Q146 270 160 254Q174 270 188 254', 10);
    line(x, 'M106 304V320M123 304V325M140 304V320M180 304V320M197 304V325M214 304V320', 9, W);
  } },
  // Mushroom house with a door, a window and a chimney.
  { id: 'mushroom-house', w: 370, h: 350, draw(x) {
    fill(x, 'M112 180H258C256 240 270 300 292 350H78C100 300 114 240 112 180Z');
    halo(x, 'M8 182C4 92 84 12 185 12C286 12 366 92 362 182Q362 200 344 196C300 184 242 180 185 180C128 180 70 184 26 196Q8 200 8 182Z', 22);
    fill(x, 'M274 4H336Q342 4 342 10V26Q342 32 336 32H332V112H278V32H274Q268 32 268 26V10Q268 4 274 4Z');
    for (const [cx, cy, rx, ry] of [[162, 64, 36, 25], [80, 120, 28, 24], [276, 112, 32, 26], [178, 140, 26, 16]]) fill(x, oval(cx, cy, rx, ry), W);
    fill(x, 'M118 350V282C118 236 186 236 186 282V350Z', W); fill(x, 'M130 350V284C130 252 174 252 174 284V350Z'); disc(x, 162, 304, 7, W);
    disc(x, 226, 264, 24, W); line(x, 'M226 240V288M202 264H250', 9);
  } },
  // Round pumpkin with a curly stem.
  { id: 'pumpkin', w: 390, h: 314, draw(x) {
    twice(x, 195, () => { fill(x, oval(88, 202, 80, 98)); halo(x, oval(138, 200, 72, 110), 20, 314); });
    halo(x, oval(195, 200, 56, 114), 20, 314);
    halo(x, 'M150 104C174 82 170 50 148 28Q142 20 152 16L190 5Q198 3 201 11C208 44 214 80 240 104Q196 122 150 104Z', 18);
    line(x, 'M212 66C234 34 268 36 292 64', 12);
    fill(x, 'M280 76C284 36 324 16 382 26C380 68 334 98 280 76Z'); line(x, 'M314 66L350 46', 9, W);
  } },
];
