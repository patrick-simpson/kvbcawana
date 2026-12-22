'use strict';
// Sparks (kindergarten to 2nd grade): flight and light. Twelve solid pictures, no two with the same outline.
const { Path2D, fill, line, both, disc, sparkle, star, gouge, K, W } = require('./kit');

// Draw something moved, turned and sized about its own middle.
const at = (x, cx, cy, turn, size, draw) => { x.save(); x.translate(cx, cy); x.rotate(turn); x.scale(size, size); draw(); x.restore(); };
// The same drawing again, flipped left to right about cx.
const twice = (x, cx, draw) => { draw(); x.save(); x.translate(2 * cx, 0); x.scale(-1, 1); draw(); x.restore(); };

module.exports = [
  // A hang glider going left, its flier lying flat with both hands on the bar.
  { id: 'hang-glider', w: 440, h: 270, air: true, draw(x) {
    fill(x, 'M4 128C92 70 210 24 330 4C320 36 316 58 320 82C358 96 402 118 436 150C330 132 170 124 4 128Z');
    fill(x, 'M56 114C130 92 226 82 330 80L330 92C226 92 136 104 62 122Z', W);
    line(x, 'M222 122L252 186M222 122L202 258', 10);
    line(x, 'M192 190L268 202', 48); line(x, 'M268 196L336 200L378 186', 23); line(x, 'M264 208L330 226L386 226', 23); line(x, 'M378 186L382 172M386 226L392 212', 18);
    line(x, 'M264 172L254 230', 9, W);
    line(x, 'M178 200L148 252', 19); line(x, 'M122 258H228', 13);
    disc(x, 132, 182, 37, W); disc(x, 132, 182, 30); line(x, 'M118 180L160 172', 8, W); disc(x, 118, 181, 11, W);
  } },

  // A diamond kite pulling up and away, bows on its tail.
  { id: 'kite', w: 400, h: 380, air: true, draw(x) {
    x.save(); x.translate(-32, -12);
    line(x, 'M230 292C224 340 262 374 302 354C344 332 328 288 370 278C396 272 414 288 420 310', 10);
    for (const [bx, by, r] of [[254, 350, 2.2], [332, 316, 0.35], [394, 280, 1.8]]) at(x, bx, by, r, 1, () => {
      const d = 'M0 0L-30 -20Q-37 0 -30 20ZM0 0L30 -20Q37 0 30 20Z'; fill(x, d); line(x, d, 6);
    });
    at(x, 158, 152, -0.5, 1, () => {
      const d = 'M0 -148L108 -42L0 156L-108 -42Z';
      fill(x, d); line(x, d, 10);
      fill(x, 'M8 -122L88 -46H8Z', W); fill(x, 'M-8 120L-88 -34H-8Z', W);
    });
    x.restore();
  } },

  // A folded paper plane, with the loop it has just flown.
  { id: 'paper-plane', w: 460, h: 300, air: true, draw(x) {
    x.save(); x.strokeStyle = K; x.lineWidth = 12; x.lineCap = 'round'; x.setLineDash([24, 25]);
    x.stroke(new Path2D('M156 262C110 300 18 282 30 224C40 184 104 192 98 238C94 272 60 286 14 288')); x.restore();
    fill(x, 'M452 8L26 122L152 184L184 292L238 228L330 276Z');
    fill(x, 'M384 45L388 53L154 192L146 176Z', W); fill(x, 'M368 72L374 79L216 224L204 212Z', W);
  } },

  // A two-wing plane, the pilot's scarf flying out behind.
  { id: 'biplane', w: 460, h: 320, air: true, draw(x) {
    fill(x, 'M60 176C34 150 26 104 48 90C82 82 110 116 126 158Z');
    fill(x, 'M44 176C120 160 210 142 266 138L386 130C404 148 404 208 386 226C320 240 180 234 84 206C44 192 36 182 44 176Z');
    fill(x, 'M16 178C40 162 92 162 118 176Q126 186 114 194C80 200 44 200 20 192Q8 186 16 178Z'); line(x, 'M22 204C70 212 100 208 126 194', 9, W);
    line(x, 'M350 128V236', 9, W);
    fill(x, 'M166 116C140 130 124 98 88 112C98 98 96 90 82 80C116 66 140 96 172 96Z');
    disc(x, 196, 102, 36, W); disc(x, 196, 102, 28); fill(x, 'M176 120H220L228 150H168Z'); line(x, 'M206 100L168 96', 8, W); disc(x, 209, 101, 10, W);
    line(x, 'M272 50L284 150M362 50L356 150', 11);
    fill(x, 'M246 26C300 18 360 20 402 32Q418 40 404 52C360 60 290 62 244 56Q226 50 230 38Q234 28 246 26Z');
    line(x, 'M240 226C300 218 350 220 392 230', 44, W); fill(x, 'M236 212C290 204 350 206 398 218Q414 226 400 238C350 246 290 248 234 242Q216 236 220 224Q224 214 236 212Z');
    line(x, 'M300 246L320 284', 11); disc(x, 324, 286, 28); disc(x, 324, 286, 10, W);
    fill(x, 'M424 174C412 152 410 104 422 88Q428 82 434 88C446 104 442 152 432 174C442 198 446 246 434 262Q428 268 422 262C410 246 412 198 424 174Z');
    disc(x, 408, 176, 18);
  } },

  // A bald eagle coming in with its wings wide and its talons out.
  { id: 'eagle', w: 470, h: 350, air: true, draw(x) {
    const feather = (bx, by, tx, ty, w) => { const L = Math.hypot(tx - bx, ty - by), nx = -(ty - by) / L * w, ny = (tx - bx) / L * w, p = t => [bx + (tx - bx) * t, by + (ty - by) * t], [ax, ay] = p(.1), [cx, cy] = p(.86);
      const d = `M${bx} ${by}Q${ax + nx} ${ay + ny} ${cx + nx * .9} ${cy + ny * .9}Q${tx + nx * .3} ${ty + ny * .3} ${tx} ${ty}Q${cx - nx} ${cy - ny} ${ax - nx} ${ay - ny}Z`; line(x, d, 14, W); fill(x, d); };
    twice(x, 235, () => {
      for (const f of [[184, 140, 180, 232, 15], [164, 128, 150, 236, 15], [144, 112, 118, 234, 15], [124, 98, 86, 222, 15], [106, 86, 54, 196, 15], [92, 76, 28, 162, 15], [80, 68, 12, 120, 15], [72, 62, 8, 74, 15]]) feather(...f);
      fill(x, 'M216 196C196 178 168 166 146 146C120 118 94 96 60 74C60 44 92 34 112 56C134 82 156 118 226 146Z');
      line(x, 'M200 252L174 276', 20); line(x, 'M172 276L148 292M172 278L168 306M176 276L192 298', 10);
    });
    both(x, 'M212 256L192 332Q235 354 278 332L258 256Z', W, 9); line(x, 'M225 278L219 336M245 278L251 336', 8);
    fill(x, 'M235 112C272 112 290 148 284 192C278 238 256 262 235 272C214 262 192 238 186 192C180 148 198 112 235 112Z');
    fill(x, 'M206 28C160 20 134 46 134 84Q138 116 166 106L206 96Z', W);
    both(x, 'M190 144C200 114 196 88 200 58C208 14 264 14 274 58C278 84 270 114 284 144L264 134L250 154L236 136L222 154L210 134Z', W, 9);
    { const beak = 'M208 40C178 30 150 46 146 82Q148 100 160 90C170 76 188 74 208 78Z'; fill(x, beak); }
    line(x, 'M204 38L238 48', 9); disc(x, 230, 60, 9);
    gouge(x, [[214, 184], [235, 204], [256, 184]], 10); gouge(x, [[214, 216], [235, 236], [256, 216]], 10);
  } },

  // A lighthouse on a starry night, its light reaching both ways.
  { id: 'lighthouse', w: 400, h: 400, draw(x) {
    const sky = 'M14 402V200C14 98 98 14 200 14S386 98 386 200V402Z';
    fill(x, sky);
    x.save(); x.clip(new Path2D(sky)); twice(x, 200, () => fill(x, 'M180 118L0 66V186L180 138Z', W)); x.restore();
    line(x, 'M20 230V200C20 100 100 20 200 20S380 100 380 200V230', 12);
    fill(x, 'M146 104L200 34L254 104V168H146Z'); fill(x, 'M160 96L200 46L240 96Z', W);
    fill(x, 'M172 106H228V150H172Z', W); disc(x, 200, 128, 14);
    fill(x, 'M148 160H252V178H148Z', W);
    fill(x, 'M164 187H236L262 376H138Z', W);
    fill(x, 'M170 214L230 236L233 260L167 236ZM160 280L240 308L243 334L157 304Z');
    twice(x, 200, () => { line(x, 'M36 340Q52 326 70 340T106 340', 9, W); line(x, 'M58 372Q74 358 92 372T122 372', 9, W); });
    sparkle(x, 84, 256, 28, W); sparkle(x, 318, 238, 22, W); sparkle(x, 308, 292, 17, W);
  } },

  // A light bulb, switched on.
  { id: 'light-bulb', w: 380, h: 420, air: true, draw(x) {
    for (let i = 0; i < 7; i++) at(x, 190, 178, -Math.PI / 2 + (i - 3) * .62, 1, () => fill(x, 'M126 -7L172 -15V15L126 7Z'));
    fill(x, 'M190 76C250 76 292 122 292 176C292 222 262 246 248 276C244 286 242 298 242 308H138C138 298 136 286 132 276C118 246 88 222 88 176C88 122 130 76 190 76Z');
    line(x, 'M166 312L160 222C150 194 178 188 180 214C182 188 198 188 200 214C202 188 230 194 220 222L214 312', 9, W);
    gouge(x, [[108, 176], [108, 126], [152, 98]], 13);
    for (const [y, r] of [[326, 52], [352, 50], [378, 42]]) line(x, `M${190 - r + 9} ${y}H${190 + r - 9}`, 18);
    fill(x, 'M162 396H218Q208 418 190 418Q172 418 162 396Z');
  } },

  // A Dutch windmill, its sails going round.
  { id: 'windmill', w: 420, h: 430, draw(x) {
    fill(x, 'M156 190C150 98 270 98 264 190L298 432H122Z');
    fill(x, 'M184 432V384Q210 348 236 384V432Z', W); fill(x, 'M168 330V302Q183 284 198 302V330Z', W);
    for (let i = 0; i < 4; i++) at(x, 210, 180, Math.PI / 4 + .12 + i * Math.PI / 2, 1, () => {
      const p = 'M-5 -62H46L52 -180H-5Z'; line(x, p, 20, W); line(x, 'M0 0V-60', 28, W);
      fill(x, p); line(x, p, 4); line(x, 'M0 0V-176', 14);
      for (const y of [-84, -115, -146]) fill(x, `M12 ${y + 9}H38V${y - 9}H12Z`, W);
    });
    disc(x, 210, 180, 27, W); disc(x, 210, 180, 19);
  } },

  // A parachute and its jumper, arms up, legs swinging.
  { id: 'parachute', w: 390, h: 450, air: true, draw(x) {
    const foot = [12, 86, 160, 230, 304, 378], bow = [12, 70, 150, 240, 320, 378];
    line(x, `M${foot[0]} 172L152 298M${foot[1]} 172L152 298M${foot[2]} 172L156 298M${foot[3]} 172L234 298M${foot[4]} 172L238 298M${foot[5]} 172L238 298`, 8);
    for (let i = 0; i < 5; i++) {
      const d = `M195 10Q${bow[i]} ${i === 0 || i === 5 ? 20 : 60} ${foot[i]} 176Q${(foot[i] + foot[i + 1]) / 2} 140 ${foot[i + 1]} 176Q${bow[i + 1]} ${i === 4 ? 20 : 60} 195 10Z`;
      both(x, d, i % 2 ? W : K, 9);
    }
    disc(x, 195, 302, 27);  line(x, 'M184 300H206', 13, W);
    line(x, 'M176 350L152 300M214 350L238 300', 17);
    fill(x, 'M170 340Q195 326 220 340L216 394H174Z');
    line(x, 'M184 390L172 418L146 432', 20); line(x, 'M206 390L220 420L206 440', 20);
  } },

  // A helicopter with room for friends.
  { id: 'helicopter', w: 470, h: 290, air: true, draw(x) {
    fill(x, 'M26 176C28 118 92 90 164 90H226C262 90 276 114 300 122L432 108L440 138L316 180C296 214 268 232 214 232H100C54 232 26 212 26 176Z');
    fill(x, 'M404 128L424 56Q428 48 438 48H466L452 150L424 156Z');
    fill(x, 'M48 172C54 134 92 112 138 112V172Z', W); fill(x, 'M156 112H214V172H156Z', W);
    line(x, 'M52 197H224', 10, W);
    line(x, 'M108 230L94 264M214 230L228 264', 12); line(x, 'M30 246Q38 268 60 268H284', 13);
    fill(x, 'M174 54H202V94H174Z');
    fill(x, 'M188 34L16 26Q2 34 16 46L188 58L360 46Q374 34 360 26Z'); disc(x, 188, 44, 20);
  } },

  // A blimp out for a slow float.
  { id: 'blimp', w: 470, h: 280, air: true, draw(x) {
    fill(x, 'M176 200H300L286 256Q282 268 270 268H206Q194 268 190 256Z');
    fill(x, 'M330 70L392 8H456L440 112Z'); fill(x, 'M330 158L392 222H456L440 116Z');
    fill(x, 'M8 114C8 56 104 18 226 18C334 18 408 66 448 114C408 162 334 210 226 210C104 210 8 172 8 114Z', W);
    line(x, 'M8 114C8 56 104 18 226 18C334 18 408 66 448 114C408 162 334 210 226 210C104 210 8 172 8 114Z', 18, W);
    fill(x, 'M8 114C8 56 104 18 226 18C334 18 408 66 448 114C408 162 334 210 226 210C104 210 8 172 8 114Z');
    line(x, 'M44 86C120 50 300 44 392 86M44 142C120 178 300 184 392 142', 9, W);
    fill(x, 'M352 100H466V128H352Q338 114 352 100Z', W); fill(x, 'M362 107H468V121H362Q354 114 362 107Z');
    star(x, 206, 116, 42, W);
    fill(x, 'M196 226H230V246H196ZM246 226H280L276 246H246Z', W);
  } },

  // A shooting star, just gone over.
  { id: 'shooting-star', w: 460, h: 320, air: true, draw(x) {
    fill(x, 'M24 206C130 200 210 156 268 76L304 130C240 188 140 216 24 206Z');
    fill(x, 'M6 296C140 280 236 220 300 140L340 176C262 246 150 298 6 296Z');
    fill(x, 'M150 314C236 288 300 240 350 180L384 200C330 262 250 308 150 314Z');
    at(x, 342, 118, .22, 1, () => {
      let d = ''; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? 52 : 106; d += (i ? 'L' : 'M') + (Math.cos(a) * q).toFixed(1) + ' ' + (Math.sin(a) * q).toFixed(1); } d += 'Z';
      line(x, d, 32, W); fill(x, d); line(x, d, 10);
      gouge(x, [[-66, -22], [-26, -22], [-6, -72]], 9);
    });
    sparkle(x, 86, 118, 30); sparkle(x, 172, 48, 24);
  } },
];
