'use strict';
// A child moving up to the next club: the way up. (What the label says is the words beside it.)
const { fill, line, disc, star, sparkle, W } = require('./kit');

module.exports = [
  // Solid steps, climbing to a big star.
  { id: 'steps-to-a-star', w: 440, h: 350, draw(x) {
    fill(x, 'M0 358V296H88V240H176V184H264V128H352V358Z');
    fill(x, 'M352 128H440V358H352Z');
    // the lip of each step
    for (const [a, b, w] of [[0, 313, 88], [88, 257, 88], [176, 201, 88], [264, 145, 176]]) fill(x, `M${a} ${b}H${a + w}V${b + 9}H${a}Z`, W);
    star(x, 384, 62, 60);
    sparkle(x, 276, 54, 22); sparkle(x, 176, 118, 16); sparkle(x, 78, 180, 12);
  } },
  // A path up a hill to an open gate, the sun coming up behind it.
  { id: 'open-gate', w: 430, h: 340, draw(x) {
    fill(x, 'M112 348V120C112 44 162 8 215 8C268 8 318 44 318 120V348Z');
    fill(x, 'M146 348V126C146 74 176 44 215 44C254 44 284 74 284 126V348Z', W);
    disc(x, 215, 190, 34);
    for (let i = 0; i < 7; i++) {
      const a = Math.PI + (i * Math.PI) / 6;
      line(x, `M${215 + Math.cos(a) * 46} ${190 + Math.sin(a) * 46}L${215 + Math.cos(a) * 62} ${190 + Math.sin(a) * 62}`, 9);
    }
    fill(x, 'M146 214C186 186 244 186 284 214V348H146Z');
    fill(x, 'M172 348C196 296 232 268 206 206H226C258 270 238 300 258 348Z', W);
    // the two leaves, swung wide
    fill(x, 'M104 132L22 98V326L104 348Z'); fill(x, 'M326 132L408 98V326L326 348Z');
    for (const d of ['M84 148V322M62 140V318M42 132V314', 'M346 148V322M368 140V318M388 132V314']) line(x, d, 8, W);
  } },
];
