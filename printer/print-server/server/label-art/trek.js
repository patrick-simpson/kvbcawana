'use strict';
// Trek, middle school: the trail. Solid black shapes with a few white cuts.
const { fill, line, both, disc, ring, sparkle, gouge, W } = require('./kit');

// Draw one half, then the same half turned over about the middle of a picture w wide.
const twice = (x, w, half) => { half(); x.save(); x.translate(w, 0); x.scale(-1, 1); half(); x.restore(); };

const pine = (x, cx, top, bot, w) => {
  const n = 4, H = bot - top; let L = '', Rr = '';
  for (let i = 1; i <= n; i++) { const y = top + H * i / n, ww = w * (0.35 + 0.65 * i / n); L = `L${cx - ww * .5} ${y - H * .035}L${cx - ww} ${y}` + L; Rr += `L${cx + ww} ${y}L${cx + ww * .5} ${y - H * .035}`; }
  fill(x, `M${cx} ${top}${Rr.replace(/L[^L]+$/, '')}${L.replace(/^L[^L]+/, '')}Z`);
  for (let i = 2; i < n; i++) { const y = top + H * i / n - 12, ww = w * (0.35 + 0.65 * i / n); gouge(x, [[cx - ww * .1, y - H * .1], [cx + ww * .25, y - H * .06], [cx + ww * .62, y - 4]], 7); }
};

module.exports = [
  { id: 'tent', w: 436, h: 320, draw(x) {
    pine(x, 74, 6, 326, 72); pine(x, 378, 78, 326, 56);
    fill(x, 'M286 18A44 44 0 1 0 322 86A36 36 0 1 1 286 18Z');
    fill(x, 'M224 118L338 326H110Z'); fill(x, 'M224 160L262 326H186Z', W); fill(x, 'M224 160L224 326H214C216 270 212 220 224 160Z');
    line(x, 'M224 122L212 100M224 122L236 100', 9);
    gouge(x, [[250, 184], [276, 236], [312, 306]], 8); gouge(x, [[198, 184], [172, 236], [136, 306]], 8);
    sparkle(x, 170, 62, 17);
  } },

  // Campfire: a tall flame, open at the heart, over two crossed logs.
  { id: 'campfire', w: 400, h: 330, draw(x) {
    fill(x, 'M208 4C214 62 266 88 286 140C294 124 296 108 292 88C324 122 338 160 326 200C314 244 268 266 200 266C132 266 84 244 74 198C68 160 88 128 110 100C112 122 118 134 130 144C134 92 200 66 208 4Z');
    fill(x, 'M206 116C212 150 254 164 254 206C254 236 230 254 200 254C168 254 146 234 146 208C146 190 154 174 168 162C170 176 176 184 186 188C190 160 208 146 206 116Z', W);
    const log = (a, b, c, d) => { line(x, `M${a} ${b}L${c} ${d}`, 68, W); line(x, `M${a} ${b}L${c} ${d}`, 48); };
    log(78, 236, 344, 300); log(322, 236, 56, 300);
    for (const c of [56, 344]) { disc(x, c, 300, 24); }
    ring(x, 56, 300, 12, 7, null, W); ring(x, 344, 300, 12, 7, null, W);
    
  } },

  // Compass on a cord: heavy case, one bold needle, black end north.
  { id: 'compass', w: 400, h: 388, air: true, draw(x) {
    line(x, 'M280 84C300 20 380 14 382 60C384 100 332 94 340 52C346 24 366 14 386 12', 13);
    x.save(); x.translate(180, 230); x.rotate(0.6);
    ring(x, 0, -180, 24, 15, null); fill(x, 'M-28 -166H28V-140H-28Z');
    disc(x, 0, 0, 154); disc(x, 0, 0, 122, W);
    for (let i = 0; i < 4; i++) { x.save(); x.rotate(i * Math.PI / 2); fill(x, 'M0 -114L17 -82H-17Z'); x.restore(); }
    x.rotate(-1.05);
    fill(x, 'M0 -104L32 0H-32Z'); both(x, 'M0 96L26 4H-26Z', W, 11); disc(x, 0, -14, 10, W);
    x.restore();
  } },

  // Canoe: high at both ends, with a paddler in a cap mid-stroke.
  { id: 'canoe', w: 460, h: 330, draw(x) {
    // the paddler: cap, back, far arm, near arm
    fill(x, 'M144 50C146 18 200 12 208 44L234 54C240 62 234 68 222 66L146 66C134 64 134 54 144 50Z'); disc(x, 180, 70, 26);
    fill(x, 'M136 114C152 102 192 102 206 118C222 142 232 176 236 214H116C110 176 116 134 136 114Z');
    line(x, 'M186 117L264 88', 21);
    line(x, 'M178 140L230 170L282 132', 38, W); fill(x, 'M204 124L262 102L276 118L230 154L202 138Z', W); line(x, 'M178 140L230 170L282 132', 23);
    const hull = 'M12 120C32 114 48 128 60 150C130 184 330 184 400 150C412 128 428 114 448 120C456 182 426 240 362 254C300 264 160 264 98 254C34 240 4 182 12 120Z';
    fill(x, hull); line(x, 'M62 180C140 210 320 210 398 180', 9, W);
    // the paddle, over the side
    line(x, 'M270 72L326 210', 28, W); line(x, 'M270 72L326 210', 13); line(x, 'M256 78L284 66', 14);
    const blade = 'M318 194C336 188 350 198 358 218C370 246 372 268 362 276C350 282 332 268 322 244C312 220 308 200 318 194Z';
    line(x, blade, 18, W); fill(x, blade);
    fill(x, 'M0 300C24 300 34 280 60 280C86 280 98 300 124 300C150 300 162 280 188 280C214 280 226 300 252 300C278 300 290 280 316 280C342 280 354 300 380 300C406 300 420 280 460 280V336H0Z');
  } },

  // Backpack: bedroll on top, buckled flap, front pocket, two side pockets.
  { id: 'backpack', w: 350, h: 400, draw(x) {
    fill(x, 'M44 258H26C14 258 8 268 8 282V350C8 366 18 374 44 374Z'); fill(x, 'M306 258H324C336 258 342 268 342 282V350C342 366 332 374 306 374Z');
    fill(x, 'M56 180H294V366C294 390 280 404 258 404H92C70 404 56 390 56 366Z'); line(x, 'M50 240V400M300 240V400', 9, W);
    // flap
    const flap = 'M76 126H274C298 126 308 144 308 166V206C308 222 298 228 284 232C220 250 130 250 66 232C52 228 42 222 42 206V166C42 144 52 126 76 126Z';
    line(x, flap, 18, W); fill(x, flap);
    for (const c of [118, 232]) { fill(x, `M${c - 20} 196H${c + 20}V282H${c - 20}Z`, W); fill(x, `M${c - 11} 126H${c + 11}V272H${c - 11}Z`); fill(x, `M${c - 11} 226H${c + 11}V246H${c - 11}Z`, W); }
    line(x, 'M96 306H254V358Q254 374 238 374H112Q96 374 96 358Z', 9, W);
    line(x, 'M175 306V330', 9, W);
    // bedroll
    fill(x, 'M56 14H294C322 14 338 36 338 62C338 88 322 110 294 110H56Z'); disc(x, 60, 62, 48);
    line(x, 'M60 62C60 52 74 54 74 66C74 82 48 84 44 64C40 40 68 30 84 42', 8, W);
    line(x, 'M126 14V110M242 14V110', 10, W);
  } },

  // Hiking boot: tongue up, laced, toe cap and heel, a deep-lugged sole.
  { id: 'hiking-boot', w: 420, h: 340, draw(x) {
    fill(x, 'M56 42C52 30 60 22 72 22C96 28 118 34 142 32L170 14C188 4 216 4 226 14C218 56 224 92 244 114C264 134 306 142 346 156C384 170 400 196 402 238V256H34C32 216 46 190 54 158C62 122 60 80 56 42Z');
    fill(x, 'M22 268H410C416 288 410 304 398 308L388 334H354L346 312H326L318 334H284L276 312H258L250 334H216L206 312H172L164 338H26C18 316 16 290 22 268Z');
    line(x, 'M72 60C104 68 134 68 158 60', 9, W);
    line(x, 'M172 60L216 48M174 88L218 78M182 116L230 106M200 142L252 132', 9, W);
    line(x, 'M328 162C306 186 300 220 304 252', 9, W);
    line(x, 'M54 190C88 188 110 212 112 252', 9, W);
  } },

  // Camp lantern: the wire handle, the round glass with its flame, the oil tank.
  { id: 'lantern', w: 290, h: 400, draw(x) {
    line(x, 'M40 158C-4 -22 294 -22 250 158', 13);
    fill(x, 'M114 58H176L184 82H106Z'); fill(x, 'M122 78H168V96H122Z'); fill(x, 'M74 122C80 100 108 90 145 90C182 90 210 100 216 122Z');
    line(x, 'M80 115H58Q40 115 40 134V316M210 115H232Q250 115 250 134V316', 15); disc(x, 40, 158, 14); disc(x, 250, 158, 14);
    both(x, 'M106 138H184C212 164 222 194 216 224C212 246 202 262 190 274H100C88 262 78 246 74 224C68 194 78 164 106 138Z', W, 12);
    fill(x, 'M152 156C156 184 184 198 184 230C184 252 168 262 145 262C122 262 106 252 106 230C106 212 116 202 124 190C128 196 130 202 134 206C146 192 154 176 152 156Z');
    fill(x, 'M146 206C150 220 162 224 160 238C158 248 152 252 145 252C136 252 130 246 130 237C130 224 142 220 146 206Z', W);
    fill(x, 'M80 272H210V306H80Z');
    fill(x, 'M62 304H228C248 310 264 330 264 356V404H26V356C26 330 42 310 62 304Z');
    line(x, 'M50 354H240', 9, W);
  } },

  // Trail signpost: two weathered boards pointing two ways, nothing written on them.
  { id: 'signpost', w: 410, h: 420, draw(x) {
    fill(x, 'M178 26L202 4L228 26L230 424H176Z');
    gouge(x, [[196, 292], [204, 340], [198, 396]], 8);
    const board = (cx, cy, a, m, d) => { x.save(); x.translate(cx, cy); x.rotate(a); x.scale(m, 1); line(x, d, 22, W); fill(x, d); line(x, 'M-124 -12C-96 -18 -78 -6 -50 -10M48 14C76 8 92 20 122 12', 8, W); x.restore(); };
    board(206, 88, -0.07, 1, 'M-168 -42L126 -40L186 0L124 42L-170 40L-156 20L-172 2L-158 -20Z');
    board(200, 216, 0.06, -1, 'M-158 -40L122 -40L180 0L124 40L-160 42L-148 22L-162 0L-146 -18Z');
    fill(x, 'M84 424C82 392 104 368 134 368C160 368 176 384 184 406C190 392 204 386 220 390C240 394 252 408 254 424Z');
    for (const d of ['M270 424C272 396 262 372 246 352C278 368 290 392 292 424Z', 'M288 424C292 384 304 358 326 338C318 366 316 394 314 424Z', 'M308 424C316 398 330 384 352 376C340 392 336 408 334 424Z']) fill(x, d);
  } },

  // Binoculars, seen from above so the lenses never look like eyes.
  { id: 'binoculars', w: 420, h: 350, air: true, draw(x) {
    twice(x, 420, () => {
      fill(x, 'M224 26Q224 12 238 12H282Q296 12 296 26V58H224Z');
      fill(x, 'M232 68H288V96C322 98 350 118 358 150L386 284H254L246 224H206V96H232Z');
      fill(x, 'M250 294H396V318C396 334 366 342 324 342C282 342 250 334 250 318Z');
      gouge(x, [[326, 142], [346, 190], [356, 256]], 11);
    });
    line(x, 'M210 104V210', 40, W); line(x, 'M210 104V210', 24);
    line(x, 'M200 130H220M200 157H220M200 184H220', 7, W);
  } },

  // Log cabin: a deep roof, log ends at the corners, smoke from the chimney.
  { id: 'cabin', w: 460, h: 358, draw(x) {
    fill(x, 'M328 96H378V200H328Z'); fill(x, 'M318 82H388V106H318Z');
    fill(x, 'M344 72C316 62 318 32 344 32C346 6 384 2 394 24C416 14 438 32 428 52C420 74 370 78 344 72Z');
    line(x, 'M30 216L230 64L430 216', 58, W); fill(x, 'M230 64L430 216H30Z', W);
    fill(x, 'M230 104L368 210H92Z'); disc(x, 230, 158, 18, W);
    for (let i = 0; i < 3; i++) { const y = 234 + i * 36, e = i % 2 ? 18 : 0; line(x, `M${74 + e} ${y}H${386 - e}`, 28); }
    fill(x, 'M78 364V342Q78 328 92 328H368Q382 328 382 342V364Z');
    fill(x, 'M230 46L446 210L426 236L230 88L34 236L14 210Z');
    fill(x, 'M188 364V252H272V364Z', W); fill(x, 'M199 364V262H261V364Z'); disc(x, 246, 318, 7, W);
    for (const c of [138, 322]) { fill(x, `M${c - 36} 254H${c + 36}V322H${c - 36}Z`, W); fill(x, `M${c - 27} 263H${c + 27}V313H${c - 27}Z`); fill(x, `M${c - 18} 272H${c - 4}V304H${c - 18}ZM${c + 4} 272H${c + 18}V304H${c + 4}Z`, W); }
  } },

  // Moose, face on: broad antlers with short tines, a long nose, the bell under the chin.
  { id: 'moose', w: 470, h: 420, air: true, draw(x) {
    twice(x, 470, () => {
      // one antler: a broad palm with short tines
      fill(x, 'M244 158C274 156 292 142 296 120C284 104 278 88 282 68C288 56 300 60 302 72C306 82 312 88 320 90C320 66 324 44 334 24C342 14 354 20 352 32C350 48 352 62 358 72C366 52 378 34 394 20C406 14 414 24 408 36C400 50 396 64 398 78C412 64 426 56 442 54C454 56 456 68 446 76C434 84 426 94 424 106C436 102 446 102 456 108C464 116 458 128 446 130C432 132 424 140 414 150C388 180 336 196 290 188C270 186 256 180 244 172Z');
      const ear = 'M286 210C318 198 352 210 370 238C342 254 308 254 280 240Z'; line(x, ear, 16, W); fill(x, ear);
    });
    const head = 'M235 128C262 128 288 146 292 178C296 210 288 238 296 264C304 288 322 308 320 340C316 376 280 392 235 392C190 392 154 376 150 340C148 308 166 288 174 264C182 238 174 210 178 178C182 146 208 128 235 128Z';
    line(x, head, 16, W); fill(x, head); fill(x, 'M235 126C262 126 288 136 306 152V184H164V152C182 136 208 126 235 126Z');
    fill(x, 'M214 384C208 404 220 420 235 420C250 420 262 404 256 384Z');
    twice(x, 470, () => { disc(x, 267, 216, 10, W); fill(x, 'M258 328C266 312 290 312 292 330C288 342 270 344 258 328Z', W); });
    line(x, 'M198 364C218 374 252 374 272 364', 8, W);
  } },

  // Axe in a stump: the bit sunk in the rings, the handle up and away.
  { id: 'axe', w: 410, h: 380, draw(x) {
    fill(x, 'M62 246C64 290 56 330 24 372C60 366 80 372 104 388H306C330 372 350 366 386 372C354 330 346 290 348 246Z');
    both(x, 'M62 246C62 216 120 200 205 200C290 200 348 216 348 246C348 276 290 292 205 292C120 292 62 276 62 246Z', W, 11);
    line(x, 'M112 246C112 230 150 224 205 224C260 224 298 230 298 246C298 262 260 268 205 268C150 268 112 262 112 246Z', 8);
    gouge(x, [[108, 304], [106, 334], [92, 362]], 9); gouge(x, [[300, 304], [302, 334], [318, 362]], 9); gouge(x, [[200, 312], [206, 340], [200, 374]], 9);
    x.save(); x.translate(150, 160); x.rotate(-0.62);
    const hnd = 'M-20 -12C40 -14 140 -6 214 -14C232 -18 246 -14 250 0C250 16 236 18 220 14C140 12 40 14 -20 12Z';
    const head = 'M-26 -38H30L34 18C40 44 54 62 74 80C40 104 -30 106 -70 84C-46 64 -34 44 -30 18Z';
    line(x, hnd, 18, W); fill(x, hnd); line(x, head, 18, W); fill(x, head);
    line(x, 'M-44 74C-16 82 20 82 48 72', 8, W);
    x.restore();
  } },
];
