'use strict';
// Puggles (ages 2 and 3): water, puddles, little animals and toys. Solid black shapes, a few
// white cuts. No drops of any kind: a single drop is the food dye icon.
const { fill, line, both, disc, ring, star, gouge, K, W } = require('./kit');

// A black shape with a white edge around it, so it reads against black behind it.
const halo = (x, d, w = 20) => { line(x, d, w, W); fill(x, d); };
// Every animal in the set looks out of the same eye: white, with the pupil to one side.
const eye = (x, cx, cy, r, look = 0) => { disc(x, cx, cy, r, W); disc(x, cx + look, cy + 1, r * .56); };
// Draws the same thing twice, the second time mirrored about x = cx.
const twice = (x, cx, f) => { f(); x.save(); x.translate(2 * cx, 0); x.scale(-1, 1); f(); x.restore(); };
// Cuts off at the ground, so nothing white runs down into the hill.
const clipped = (x, w, h, f) => { x.save(); x.beginPath(); x.rect(-20, -20, w + 20, h + 20); x.clip(); f(); x.restore(); };
const at = (x, X, Y, turn, f) => { x.save(); x.translate(X, Y); x.rotate(turn); f(); x.restore(); };

module.exports = [
  // Duck: the same duck as the old Puggles tag, now without the falling drops.
  { id: 'duck', w: 356, h: 316, draw(x) {
    fill(x, 'M142 22C94 22 66 56 72 98C75 118 84 132 96 142C64 164 48 194 52 230C58 284 104 316 172 316H232C304 316 350 268 352 168C352 150 340 144 328 154C300 178 262 182 232 170C206 160 194 146 198 122C206 108 208 90 204 74C196 42 172 22 142 22Z');
    fill(x, 'M66 78C44 72 18 76 4 90C2 94 3 98 8 101C28 114 54 114 70 106C72 96 70 86 66 78Z');
    fill(x, 'M58 78H90V108H62Z'); line(x, 'M22 95C42 99 62 98 80 92', 8, W);
    disc(x, 124, 76, 15, W); disc(x, 119, 77, 8);
    line(x, 'M160 214C194 200 244 200 286 212C280 250 240 272 204 264C182 258 166 240 160 214Z', 10, W);
  } },
  // A tilted umbrella and a pair of rain boots waiting under it.
  { id: 'umbrella', w: 396, h: 352, draw(x) {
    at(x, 204, 178, -.13, () => {
      line(x, 'M0 -150V-166', 16);
      line(x, 'M0 0V124C0 166 58 166 58 124', 16);
      fill(x, 'M-180 6C-180 -90 -102 -152 0 -152C102 -152 180 -90 180 6Q135 -36 90 2Q45 -36 0 2Q-45 -36 -90 2Q-135 -36 -180 6Z');
      line(x, 'M-16 -130C-58 -100 -86 -58 -90 -16M16 -130C58 -100 86 -58 90 -16', 10, W);
    });
    for (const bx of [8, 88]) at(x, bx, 230, 0, () => {
      x.scale(.92, .92);
      const top = 'M10 0H60Q68 0 67 8C62 40 62 54 74 62C100 70 116 84 112 106Q111 112 104 112H12Q4 112 4 104C4 72 10 40 4 8Q3 0 10 0Z', sole = 'M4 122H113V126Q113 134 105 134H12Q4 134 4 126Z';
      if (bx > 8) clipped(x, 130, 132, () => { line(x, top, 20, W); line(x, 'M4 128H40', 28, W); });
      fill(x, top); fill(x, sole); line(x, 'M10 26H60', 10, W);
    });
  } },
  // Frog on a white lily pad, with a water lily beside him.
  { id: 'frog', w: 420, h: 334, draw(x) {
    x.beginPath(); x.ellipse(210, 290, 203, 42, 0, 0, 7); x.fillStyle = W; x.fill(); x.strokeStyle = K; x.lineWidth = 13; x.stroke();
    line(x, 'M74 296L44 298M132 298L92 312M206 300V318M280 298L320 312M338 296L368 298', 10);
    twice(x, 206, () => {
      fill(x, 'M134 160C76 152 40 186 46 228C48 244 42 252 30 256C16 262 20 280 38 280H134C156 280 160 256 150 236Z');
      disc(x, 134, 54, 44);
    });
    fill(x, 'M206 62C130 62 88 88 88 128C88 154 106 172 130 182C122 210 126 240 144 262H268C286 240 290 210 282 182C306 172 324 154 324 128C324 88 282 62 206 62Z');
    line(x, 'M118 196C142 206 152 228 148 252M294 196C270 206 260 228 264 252', 10, W);
    fill(x, 'M206 192C182 192 174 220 180 252V290H232V252C238 220 230 192 206 192Z', W);
    twice(x, 206, () => fill(x, 'M148 240H186L196 276Q186 288 176 279Q166 290 156 279Q144 288 134 276Z'));
    eye(x, 138, 54, 24, 7); eye(x, 274, 54, 24, -7);
    line(x, 'M118 122C156 168 256 168 294 122', 11, W);
  } },
  // Snail: a big rolled shell and two feelers.
  { id: 'snail', w: 430, h: 282, draw(x) {
    fill(x, 'M10 282C4 282 4 274 12 272C60 264 78 244 96 218H300C318 210 318 186 316 160C314 124 340 102 372 104C406 106 424 134 420 170C414 238 392 282 336 282Z');
    line(x, 'M350 116L330 52M388 116L398 50', 13); disc(x, 328, 44, 17); disc(x, 400, 42, 17);
    disc(x, 186, 126, 130, W); disc(x, 186, 126, 118);
    line(x, 'M264 178C232 222 166 230 122 192C78 150 88 78 144 50C196 28 254 58 260 112C264 156 230 188 190 180C154 170 140 132 162 108C184 88 214 104 212 130C210 142 200 146 192 141', 13, W);
    eye(x, 370, 146, 15, 5); line(x, 'M362 188Q386 198 402 178', 9, W);
  } },
  // Turtle walking to the right.
  { id: 'turtle', w: 466, h: 280, draw(x) {
    fill(x, 'M2 240C10 214 26 202 46 200V224C32 238 18 242 2 240Z');
    fill(x, 'M72 226H160C166 246 156 258 160 270Q161 280 150 280H82Q70 280 72 268C76 252 80 240 72 226ZM256 226H348C346 246 362 256 362 268Q362 280 350 280H284Q272 280 270 270C268 252 258 244 256 226Z');
    fill(x, 'M340 236C392 240 426 214 430 178C452 172 466 150 464 124C460 92 436 74 408 78C376 80 360 104 364 134C368 158 364 172 340 178Z');
    halo(x, 'M46 200C46 86 118 18 206 18C294 18 366 86 366 200Z', 20);
    halo(x, 'M46 196H366Q382 196 382 212Q382 230 364 230H48Q30 230 30 212Q30 196 46 196Z', 20);
    line(x, 'M206 62L260 96V148L206 180L152 148V96ZM206 62V22M260 96L304 66M152 96L108 66M260 148L330 178M152 148L82 178', 11, W);
    eye(x, 420, 114, 15, 5); line(x, 'M408 150Q434 158 450 138', 9, W);
  } },
  // Whale with a fountain. The spray is two curling plumes, not drops.
  { id: 'whale', w: 460, h: 306, draw(x) {
    fill(x, 'M10 196C10 118 78 84 160 84C234 84 280 116 312 160C338 170 354 146 354 112C322 104 304 74 310 40C342 38 368 54 380 82C394 54 422 38 454 42C458 78 436 108 402 114C404 190 370 246 318 268C284 294 230 306 166 306C70 306 10 268 10 196Z');
    fill(x, 'M26 226C110 252 214 252 300 238C272 276 222 292 166 292C96 292 44 270 26 226Z', W);
    line(x, 'M80 244Q90 270 108 288M132 248Q138 274 150 294M268 244Q264 260 252 274', 10);
    fill(x, 'M172 234C174 262 192 282 224 284C234 264 230 246 220 234Z');
    eye(x, 84, 176, 17, -5);
    line(x, 'M138 72C138 44 124 24 98 22C78 22 72 40 84 50M138 72C138 44 152 24 178 22C198 22 204 40 192 50M138 74V46', 14);
  } },
  // Toy sailboat riding the waves.
  { id: 'sailboat', w: 390, h: 346, draw(x) {
    line(x, 'M186 60V250', 13);
    fill(x, 'M179.5 62V14Q180 5 189 8L266 34L192 58Z');
    fill(x, 'M206 66C276 104 322 164 332 232Q332 240 324 240H206Z'); fill(x, 'M166 88C126 128 88 176 66 230Q64 240 72 240H166Z');
    star(x, 254, 186, 34, W);
    fill(x, 'M22 254H368Q378 254 374 264C358 306 326 330 280 330H110C64 330 32 306 16 264Q12 254 22 254Z'); line(x, 'M44 282H346', 10, W);
    const sea = 'M0 370V346C16 340 26 302 52 302C80 302 84 324 108 324C132 324 138 302 164 302C192 302 196 324 220 324C244 324 250 302 276 302C304 302 308 324 332 324C348 324 350 308 364 308C380 308 384 336 390 346V370H0Z';
    clipped(x, 390, 346, () => halo(x, sea, 20));
  } },
  // Bunny sitting up, a round white tail behind.
  { id: 'bunny', w: 330, h: 352, draw(x) {
    fill(x, 'M190 122C150 92 134 32 152 10C168 -4 196 18 208 60C214 84 216 104 214 120Z');
    fill(x, 'M222 116C214 72 226 20 252 6C274 0 284 30 274 66C266 92 254 110 244 122Z');
    gouge(x, [[194, 100], [170, 62], [164, 28]], 11); gouge(x, [[238, 100], [240, 60], [258, 24]], 10);
    fill(x, 'M216 100C260 98 290 124 304 156C314 176 302 194 278 198C264 200 254 204 248 210C266 240 274 276 270 312C288 316 298 326 298 342Q298 352 288 352H96C46 352 26 316 30 272C36 212 82 186 126 188C150 188 164 182 168 164C172 126 188 102 216 100Z');
    line(x, 'M98 320C72 272 106 228 150 234C190 240 206 270 198 298C224 296 240 306 246 326', 11, W);
    line(x, 'M238 238C246 252 250 268 250 282', 10, W);
    eye(x, 244, 144, 15, 5); disc(x, 286, 170, 9, W);
    ring(x, 38, 288, 31, 12, W);
  } },
  // Butterfly, wings spread, flying.
  { id: 'butterfly', w: 400, h: 300, air: true, draw(x) {
    twice(x, 200, () => {
      fill(x, 'M216 136C240 48 326 4 374 30C406 60 380 134 306 154C264 164 232 158 216 148Z');
      fill(x, 'M216 176C264 166 326 180 346 226C354 266 312 298 268 282C236 266 218 226 216 176Z');
      ring(x, 320, 84, 30, 12, null, W); disc(x, 290, 230, 20, W);
      line(x, 'M206 58C212 30 230 16 254 18', 10); disc(x, 258, 18, 12);
    });
    halo(x, 'M200 84C218 84 222 116 222 156C222 206 214 246 200 252C186 246 178 206 178 156C178 116 182 84 200 84Z', 22);
    disc(x, 200, 70, 24);
  } },
  // Smiling sun coming up behind a white cloud. Nothing falls from the cloud.
  { id: 'sunny-cloud', w: 392, h: 312, air: true, draw(x) {
    x.save(); x.translate(0, 8);
    for (const a of [-176, -146, -116, -86, -56, -26, 4, 34]) { const r = a * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); line(x, `M${252 + c * 102} ${128 + s * 102}L${252 + c * 124} ${128 + s * 124}`, 18); }
    disc(x, 252, 128, 82);
    disc(x, 226, 98, 11, W); disc(x, 280, 98, 11, W); line(x, 'M216 128Q252 170 288 128', 11, W);
    const cloud = 'M76 294C2 294 -8 216 52 206C48 156 112 136 146 176C172 162 206 170 220 206C262 186 306 208 306 246C344 248 344 294 304 294Z';
    line(x, cloud, 34, W); both(x, cloud, W, 15);
    x.restore();
  } },
  // Sand pail, and a spade standing in a heap of sand.
  { id: 'sand-pail', w: 420, h: 330, draw(x) {
    line(x, 'M54 116C62 -8 240 -8 248 116', 16);
    fill(x, 'M40 104H262Q274 104 274 116V128Q274 140 262 140H40Q28 140 28 128V116Q28 104 40 104Z');
    fill(x, 'M48 152H254L228 322Q227 330 218 330H84Q75 330 74 322Z');
    star(x, 151, 234, 58, W);
    at(x, 340, 210, .1, () => {
      line(x, 'M0 -92V20', 18); ring(x, 0, -124, 32, 16, W);
      fill(x, 'M-34 0H34Q42 0 42 8V60C42 92 20 112 0 118C-20 112 -42 92 -42 60V8Q-42 0 -34 0Z'); line(x, 'M0 26V62', 10, W);
    });
    clipped(x, 420, 330, () => halo(x, 'M218 360C250 306 290 280 330 280C370 280 404 306 420 344V360Z', 20));
  } },
  // Little elephant with his trunk up.
  { id: 'elephant', w: 470, h: 338, draw(x) {
    line(x, 'M414 130C444 138 456 166 448 196', 13); disc(x, 446, 204, 14);
    fill(x, 'M240 236H284V328Q284 338 274 338H250Q240 338 240 328ZM304 236H348V328Q348 338 338 338H314Q304 338 304 328Z');
    fill(x, 'M328 250H348V338H328ZM222 250H242V338H222Z', W);
    fill(x, 'M180 60C250 34 340 42 388 88C428 128 434 188 416 232C414 262 420 296 420 326Q420 338 408 338H350Q338 338 338 326V262C304 274 266 274 232 264V326Q232 338 220 338H162Q150 338 150 326V264C146 242 128 236 106 232C60 224 34 210 20 176C6 142 8 96 14 56Q16 44 28 46L56 50Q68 52 65 64C58 96 58 122 66 130C74 136 80 126 82 112C90 74 130 52 180 60Z');
    halo(x, 'M182 84C228 60 282 90 284 146C284 198 252 236 214 232C178 228 160 196 158 156C156 122 162 96 182 84Z', 22);
    eye(x, 118, 116, 17, -5); line(x, 'M94 176Q122 192 138 172', 10, W);
    line(x, 'M22 82H50M22 114H52', 10, W);
    for (const cx of [176, 206, 364, 394]) disc(x, cx, 322, 9, W);
  } },
];
