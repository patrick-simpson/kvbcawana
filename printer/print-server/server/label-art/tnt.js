'use strict';
// T&T (3rd to 6th grade): space and bold adventure. Twelve solid pictures, no two with the same outline.
const { fill, line, both, disc, ring, sparkle, gouge, K, W } = require('./kit');

// Draw something moved, turned and sized about its own middle.
const at = (x, cx, cy, turn, size, draw) => { x.save(); x.translate(cx, cy); x.rotate(turn); x.scale(size, size); draw(); x.restore(); };
// The same drawing again, flipped left to right about cx.
const twice = (x, cx, draw) => { draw(); x.save(); x.translate(2 * cx, 0); x.scale(-1, 1); draw(); x.restore(); };
const box = (l, t, r, b, c) => `M${l + c} ${t}H${r - c}Q${r} ${t} ${r} ${t + c}V${b - c}Q${r} ${b} ${r - c} ${b}H${l + c}Q${l} ${b} ${l} ${b - c}V${t + c}Q${l} ${t} ${l + c} ${t}Z`;

module.exports = [
  // A rocket on its way up, among the stars.
  { id: 'rocket', w: 320, h: 310, air: true, draw(x) {
    at(x, 144, 152, .5, 1.04, () => {
      fill(x, 'M0 -158C46 -118 58 -62 52 -6L46 60H-46L-52 -6C-58 -62 -46 -118 0 -158Z');
      twice(x, 0, () => fill(x, 'M60 -2C88 20 96 54 88 98L51 66Z'));
      line(x, 'M-46 -84Q0 -68 46 -84', 9, W);
      disc(x, 0, -24, 26, W); disc(x, 0, -24, 15);
      fill(x, 'M-34 72H34C38 104 20 124 0 164C-20 124 -38 104 -34 72Z'); fill(x, 'M-13 70H13C14 90 9 102 0 120C-9 102 -14 90 -13 70Z', W);
    });
    sparkle(x, 282, 174, 30); sparkle(x, 230, 280, 22); sparkle(x, 34, 58, 25);
  } },

  // A satellite, its dish turned toward home.
  { id: 'satellite', w: 470, h: 370, air: true, draw(x) {
    at(x, 226, 142, -.42, 1, () => {
      line(x, 'M-72 0H72', 16);
      twice(x, 0, () => { fill(x, 'M78 -50H206V50H78Z'); line(x, 'M120.5 -50V50M163.5 -50V50M78 0H206', 9, W); });
      fill(x, box(-46, -62, 46, 58, 14)); line(x, 'M-46 -26H46', 9, W); disc(x, 0, 16, 18, W);
      line(x, 'M0 -62V-92', 10); disc(x, 0, -96, 13);
      line(x, 'M0 58V76', 18);
      fill(x, 'M-66 132C-66 96 -36 70 0 70C36 70 66 96 66 132Q0 104 -66 132Z');
      line(x, 'M0 110V142', 10); disc(x, 0, 146, 12);
    });
    x.strokeStyle = K; x.lineWidth = 13; x.lineCap = 'round';
    for (const r of [44, 78]) { x.beginPath(); x.arc(286, 276, r, .25, 2.0); x.stroke(); }
    sparkle(x, 64, 70, 26); sparkle(x, 420, 214, 20);
  } },

  // A telescope on its tripod, out under the stars.
  { id: 'telescope', w: 420, h: 410, draw(x) {
    line(x, 'M172 268L84 402M172 268L262 402M172 268V402', 17); line(x, 'M124 344H220', 9); line(x, 'M172 226V268', 28);
    at(x, 172, 206, -.56, 1, () => {
      fill(x, 'M8 -72H92V-52H8Z'); line(x, 'M26 -52V-34M74 -52V-34', 9);
      fill(x, box(-140, -20, -116, 20, 6)); fill(x, 'M-122 -12H-84V12H-122Z'); fill(x, 'M-88 -24H-34V24H-88Z');
      fill(x, 'M-25 -32L148 -44V44L-25 32Z'); fill(x, 'M157 -56H214V56H157Z');
      line(x, 'M188 -56V56', 9, W);
      gouge(x, [[2, -12], [66, -20], [130, -24]], 13);
    });
    sparkle(x, 66, 92, 36); sparkle(x, 154, 38, 24); sparkle(x, 352, 262, 27);
  } },

  // A moon rover having a look round.
  { id: 'moon-rover', w: 460, h: 330, draw(x) {
    line(x, 'M104 112V62', 10); at(x, 100, 54, -.45, 1, () => { fill(x, 'M-48 -34Q0 -6 48 -34C46 2 24 18 0 18C-24 18 -46 2 -48 -34Z'); line(x, 'M0 -16V-40', 9); disc(x, 0, -42, 9); });
    fill(x, 'M56 100H252L238 138H42Z'); line(x, 'M112 100L100 138M162 100L150 138M212 100L200 138', 9, W); line(x, 'M96 138V160M206 138V160', 11);
    fill(x, 'M94 152H348Q370 152 372 176V200Q372 216 356 216H104Q86 216 86 200V166Q86 152 94 152Z');
    line(x, 'M316 160V84', 17); fill(x, box(256, 18, 376, 92, 18));
    for (const cx of [290, 342]) { disc(x, cx, 55, 20, W); disc(x, cx + 5, 55, 10); }
    line(x, 'M366 186L418 158L432 216', 13); line(x, 'M414 240V224Q432 206 450 224V240', 10);
    line(x, 'M112 184H236M264 184H288M316 184H340', 11, W);
    for (const cx of [68, 214, 360]) {
      disc(x, cx, 278, 60, W); line(x, `M${cx} 278L${cx < 200 ? cx + 60 : cx - 60} 210`, 13); disc(x, cx, 278, 44);
      for (let i = 0; i < 12; i++) at(x, cx, 278, i * Math.PI / 6, 1, () => fill(x, 'M-7 -52H7L9 -40H-9Z'));
      disc(x, cx, 278, 21, W); disc(x, cx, 278, 10);
    }
  } },

  // A planet with a great wide ring.
  { id: 'ringed-planet', w: 440, h: 330, air: true, draw(x) {
    at(x, 220, 162, -.32, 1, () => {
      const half = (a, b, w, c) => { x.strokeStyle = c; x.lineWidth = w; x.lineCap = 'butt'; x.beginPath(); x.ellipse(0, 0, 196, 48, 0, a, b); x.stroke(); };
      half(Math.PI, 0, 24, K); disc(x, 0, 0, 120, W); disc(x, 0, 0, 109);
      line(x, 'M-92 -56Q0 -26 92 -56', 11, W); line(x, 'M-70 -82Q0 -62 70 -82', 9, W); line(x, 'M-34 84Q0 90 34 84', 9, W);
      x.save(); x.beginPath(); x.arc(0, 0, 121, 0, 7); x.clip(); half(0, Math.PI, 46, W); x.restore();
      half(-.02, Math.PI + .02, 24, K);
    });
    disc(x, 372, 274, 27); gouge(x, [[358, 278], [356, 262], [370, 254]], 8);
    sparkle(x, 70, 72, 32); sparkle(x, 100, 294, 24); sparkle(x, 322, 34, 20);
  } },

  // An astronaut out on a space walk, waving.
  { id: 'astronaut', w: 390, h: 440, air: true, draw(x) {
    at(x, 190, 220, .12, 1, () => { x.translate(-190, -220);
      fill(x, box(90, 236, 290, 316, 22));
      const limb = (d, cuff) => { line(x, d, 62, W); line(x, d, 46); line(x, cuff, 9, W); };
      limb('M156 318L138 400', 'M112 366L170 378'); limb('M224 318L246 366L246 404', 'M216 374L276 370');
      limb('M130 222L76 262L58 316', 'M38 282L92 300'); limb('M250 222L316 200L334 128', 'M304 162L354 172');
      const body = 'M138 204Q190 184 242 204L252 326Q190 344 128 326Z'; line(x, body, 18, W); fill(x, body);
      line(x, 'M134 296Q190 310 246 296', 9, W); fill(x, box(156, 222, 224, 272, 8), W); disc(x, 176, 247, 10); line(x, 'M198 238H210M198 256H210', 9);
      disc(x, 190, 110, 100, W); disc(x, 190, 110, 90);
      both(x, 'M190 56C240 56 258 84 258 114C258 148 236 170 190 170C144 170 122 148 122 114C122 84 140 56 190 56Z', K, .1);
      line(x, 'M190 56C240 56 258 84 258 114C258 148 236 170 190 170C144 170 122 148 122 114C122 84 140 56 190 56Z', 11, W);
      gouge(x, [[142, 116], [142, 84], [178, 76]], 13);
    });
    sparkle(x, 48, 96, 30); sparkle(x, 348, 330, 26);
  } },

  // A friendly robot saying hello.
  { id: 'robot', w: 360, h: 410, draw(x) {
    line(x, 'M182 50V24', 11); disc(x, 182, 18, 16);
    fill(x, box(66, 84, 298, 136, 10)); fill(x, box(82, 46, 282, 186, 34));
    for (const cx of [140, 224]) { disc(x, cx, 102, 27, W); disc(x, cx + 5, 104, 13); }
    line(x, 'M136 146Q182 176 228 146', 12, W);
    fill(x, 'M156 180H208V212H156Z'); line(x, 'M148 196H216', 9, W);
    fill(x, box(86, 206, 278, 332, 20));
    disc(x, 146, 260, 32, W); line(x, 'M146 262L160 244', 9);
    for (const y of [240, 268]) line(x, `M206 ${y}H246`, 13, W); line(x, 'M108 312H256', 9, W);
    // one hand up, one down
    const hand = (cx, cy, up) => { x.strokeStyle = K; x.lineWidth = 17; x.lineCap = 'round'; const a = up ? -Math.PI / 2 : Math.PI / 2; x.beginPath(); x.arc(cx, cy, 22, a + .7, a - .7 + Math.PI * 2); x.stroke(); };
    line(x, 'M90 240C44 240 28 226 32 196', 25); line(x, 'M18 212L48 202', 9, W); hand(32, 158, true);
    line(x, 'M274 240C310 248 322 272 322 296', 25); line(x, 'M306 280L338 278', 9, W); hand(322, 334, false);
    fill(x, 'M110 326H164V384H110ZM200 326H254V384H200Z'); line(x, 'M108 352H166M198 352H256', 9, W);
    fill(x, 'M90 412Q90 378 122 378H172V412ZM274 412Q274 378 242 378H192V412Z');
  } },

  // Nothing but net: the ball dropping through the hoop.
  { id: 'basketball-hoop', w: 400, h: 380, air: true, draw(x) {
    fill(x, box(16, 12, 384, 238, 18)); line(x, 'M102 214V66H298V214', 11, W);
    const row = [[236, 74, 5], [276, 58, 4], [316, 50, 5], [354, 44, 4]], pt = (r, i) => `${(200 + (row[r][2] > 1 ? (i / (row[r][2] - 1) * 2 - 1) : 0) * row[r][1] * (row[r][2] === 4 ? .86 : 1)).toFixed(1)} ${row[r][0]}`;
    let net = ''; for (let r = 0; r < 3; r++) for (let i = 0; i < row[r][2]; i++) for (const j of row[r][2] === 5 ? [i - 1, i] : [i, i + 1]) if (j >= 0 && j < row[r + 1][2]) net += `M${pt(r, i)}L${pt(r + 1, j)}`;
    line(x, 'M104 226H296', 40, W); line(x, net, 9); 
    x.save(); x.beginPath(); x.rect(0, 0, 400, 216); x.clip(); disc(x, 200, 142, 80, W); disc(x, 200, 142, 69);
    at(x, 200, 142, .35, 1, () => { line(x, 'M0 -69V69M-69 0H69', 9, W); line(x, 'M-46 -54Q-10 0 -46 54M46 -54Q10 0 46 54', 9, W); }); x.restore();
    line(x, 'M102 216H298', 8, W); line(x, 'M106 229H294', 19);
  } },

  // A skateboard, caught in mid-air.
  { id: 'skateboard', w: 470, h: 290, air: true, draw(x) {
    at(x, 240, 140, -.2, 1, () => { x.translate(-235, -130);
      fill(x, 'M14 52C10 40 26 32 36 42C58 80 76 92 112 92H358C394 92 412 80 434 42C444 32 460 40 456 52C434 106 404 126 360 126H110C66 126 36 106 14 52Z');
      line(x, 'M112 109H358', 8, W);
      for (const m of [0, 1]) { x.save(); if (m) { x.translate(470, 0); x.scale(-1, 1); }
        fill(x, 'M96 126H172L150 168H112Z'); disc(x, 126, 186, 51, W); fill(x, 'M98 120H170L150 164H116Z'); disc(x, 126, 186, 42); disc(x, 126, 186, 19, W); disc(x, 126, 186, 9); x.restore(); }
    });
    sparkle(x, 96, 58, 30); sparkle(x, 300, 262, 26);
  } },

  // A mountain bike with big knobbly tires.
  { id: 'mountain-bike', w: 470, h: 310, draw(x) {
    for (const cx of [94, 376]) { ring(x, cx, 222, 70, 19, null); for (let i = 0; i < 18; i++) at(x, cx, 222, i * Math.PI / 9, 1, () => fill(x, 'M-7 -88H7L9 -76H-9Z')); disc(x, cx, 222, 15); }
    line(x, 'M94 222L222 230L184 118M94 222L192 142L318 122M222 230L326 140', 16);
    line(x, 'M312 98L336 152', 19); line(x, 'M336 152L376 222', 15); line(x, 'M330 138L352 176', 23);
    line(x, 'M184 118L176 92', 13); fill(x, 'M128 78Q128 68 140 70L220 74Q234 78 226 90Q216 98 190 96L148 100Q130 98 128 78Z');
    line(x, 'M314 104L304 82L352 70', 15); line(x, 'M330 76L356 69', 21);
    disc(x, 222, 230, 27); line(x, 'M240 188L204 272', 13); disc(x, 222, 230, 9, W); line(x, 'M224 188H258M186 272H220', 14);
  } },

  // A jet climbing hard, trails streaming behind.
  { id: 'jet-plane', w: 440, h: 400, air: true, draw(x) {
    at(x, 186, 176, -.9, 1, () => {
      twice(x, 0, () => {
        fill(x, 'M36 -44L168 78V114L36 96Z'); fill(x, 'M20 104L88 158V186L18 176Z');
        fill(x, 'M8 184H24Q26 240 18 292Q8 240 8 184Z');
      });
      fill(x, 'M0 -212C18 -170 25 -120 26 -60L30 120L22 176H-22L-30 120L-26 -60C-25 -120 -18 -170 0 -212Z');
      twice(x, 0, () => line(x, 'M36 -50V100', 9, W));
      fill(x, 'M0 -150C13 -132 14 -100 9 -72H-9C-14 -100 -13 -132 0 -150Z', W); line(x, 'M0 -30V140', 9, W);
    });
    sparkle(x, 60, 326, 30); sparkle(x, 290, 40, 32);
  } },

  // A little submarine, periscope up.
  { id: 'submarine', w: 470, h: 262, air: true, draw(x) {
    line(x, 'M270 76V20H318', 14); fill(x, box(308, 6, 334, 36, 5));
    fill(x, box(184, 66, 306, 130, 20));
    fill(x, 'M108 126L84 74Q82 68 90 68H122L156 116Z'); fill(x, 'M108 226L84 256H126L160 236Z');
    fill(x, 'M76 174C76 126 122 108 170 108H348C416 108 456 138 456 174C456 210 416 240 348 240H170C122 240 76 222 76 174Z');
    fill(x, 'M50 172C34 158 34 124 50 108Q58 118 62 140Q64 160 50 172ZM50 176C34 190 34 224 50 240Q58 230 62 208Q64 188 50 176Z'); line(x, 'M50 174H84', 18);
    for (const cx of [180, 256, 332]) { disc(x, cx, 162, 26, W); disc(x, cx, 162, 14); }
    line(x, 'M116 212H412', 9, W);
    ring(x, 396, 66, 18, 9); ring(x, 434, 28, 13, 9);
  } },
];
