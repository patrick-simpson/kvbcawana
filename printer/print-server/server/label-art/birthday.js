'use strict';
// Birthdays, every club. The age is part of each picture; with no age the picture is drawn without it.
const { fill, line, disc, sparkle, gouge, K, W } = require('./kit');

// A black shape with a white edge, so it stands clear of whatever is behind it.
const lifted = (x, d, w = 18, c = K) => { line(x, d, w, W); fill(x, d, W); fill(x, d, c); };

// A candle flame on its wick. The bent tip and the white heart keep it from reading as a drop (food dye).
const flame = (x, cx, foot, k = 1) => {
  x.save(); x.translate(cx, foot); x.scale(k, k);
  fill(x, 'M-5 -12H5V12H-5Z');
  fill(x, 'M8 -72C2 -54 27 -46 25 -24C24 -9 13 -4 0 -4C-14 -4 -25 -10 -25 -26C-25 -44 -8 -52 8 -72Z');
  fill(x, 'M2 -44C2 -36 12 -32 11 -22C10 -15 6 -13 0 -13C-7 -13 -11 -16 -11 -23C-11 -32 -2 -34 2 -44Z', W);
  x.restore();
};

// The age, h high (less if it would pass maxW), standing on `base` or centered on `cy`. Every club has its
// own numerals: some hang below the line, some have hairlines. So each digit is measured by its own ink and
// brought to one height, and all but Paytone's are fattened. `lit` puts a flame where each digit is tallest.
const PEAK = { 1: .6, 4: .68 };
function number(x, font, age, { cx, cy, base, h, maxW, c = K, lit = 0 }) {
  const FAT = /px "?Paytone/.test(font(200)) ? 1 : 7, GAP = 9 + FAT;
  const size = (s) => { x.font = font(s); x.textAlign = 'left'; x.textBaseline = 'alphabetic'; };
  size(200);
  const ink = [...String(age)].map((t) => { const m = x.measureText(t), tall = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent; return { t, l: m.actualBoundingBoxLeft / tall, w: (m.actualBoundingBoxRight + m.actualBoundingBoxLeft) / tall, down: m.actualBoundingBoxDescent / tall, size: 200 / tall }; });
  const wide = ink.reduce((a, i) => a + i.w, 0), gaps = GAP * (ink.length - 1), H = Math.min(h - FAT, (maxW - FAT - gaps) / wide);
  const foot = (base == null ? cy + (H + FAT) / 2 : base) - FAT / 2; let X = cx - (wide * H + gaps) / 2;
  for (const i of ink) {
    size(i.size * H); x.fillStyle = x.strokeStyle = c; x.lineWidth = FAT; x.lineJoin = 'round';
    x.fillText(i.t, X + i.l * H, foot - i.down * H); x.strokeText(i.t, X + i.l * H, foot - i.down * H);
    if (lit) flame(x, X + i.w * H * (PEAK[i.t] || .5), foot - H - 2, ink.length > 1 ? lit * .92 : lit);
    X += i.w * H + GAP;
  }
}

module.exports = [
  // Cake: two tiers, the age standing on top as the candle.
  { id: 'cake', w: 360, h: 360, draw(x, { age, font }) {
    if (age != null) number(x, font, age, { cx: 180, base: 190, h: 126, maxW: 190, lit: .86 });
    else for (const a of [126, 180, 234]) { fill(x, `M${a - 9} 112H${a + 9}V200H${a - 9}Z`); line(x, `M${a - 6} 150L${a + 6} 136M${a - 6} 178L${a + 6} 164`, 7, W); flame(x, a, 104, .95); }
    // top tier
    fill(x, 'M88 226Q88 199 114 199H246Q272 199 272 226V276H88Z'); fill(x, 'M100 236H260V268H100Z', W);
    for (const a of [116, 148, 180, 212, 244]) disc(x, a, 236, 15);
    // bottom tier
    fill(x, 'M46 290Q46 262 74 262H286Q314 262 314 290V352H46Z'); fill(x, 'M58 302H302V342H58Z', W);
    for (const a of [76, 111, 146, 180, 214, 249, 284]) disc(x, a, 302, 16.5);
    for (const a of [94, 137, 180, 223, 266]) disc(x, a, 331, 7);
    line(x, 'M20 355H340', 12);
    sparkle(x, 40, 176, 20); sparkle(x, 324, 150, 17); sparkle(x, 318, 226, 11);
  } },

  // Cupcake with the age as the candle.
  { id: 'cupcake', w: 340, h: 390, draw(x, { age, font }) {
    if (age != null) number(x, font, age, { cx: 170, base: 187, h: 122, maxW: 190, lit: .86 });
    else { fill(x, 'M158 96H182V216H158Z'); line(x, 'M160 138L180 120M160 174L180 156', 8, W); flame(x, 170, 94, 1.15); }
    // paper case
    fill(x, 'M62 296H278L250 390H90Z');
    for (const [a, b] of [[88, 108], [121, 133], [154, 158], [186, 182], [219, 207], [252, 232]]) fill(x, `M${a - 7} 308H${a + 7}L${b + 4} 380H${b - 4}Z`, W);
    // icing piped round in three turns
    lifted(x, 'M36 282C22 250 48 230 88 234C160 242 220 236 262 222C304 214 324 248 308 276C298 306 56 312 36 282Z', 16);
    lifted(x, 'M74 246C60 220 84 204 114 208C160 212 200 208 232 196C264 192 280 216 266 238C250 262 92 268 74 246Z', 15);
    lifted(x, 'M120 224C104 208 130 200 170 199C214 197 236 204 226 218C212 234 134 238 120 224Z', 14);
    for (const d of ['M66 262L80 272', 'M122 282L138 276', 'M184 274L200 280', 'M246 276L260 266', 'M282 246L294 254']) line(x, d, 8, W);
    sparkle(x, 36, 156, 19); sparkle(x, 306, 130, 16);
  } },

  // A wrapped present with the age across the front.
  { id: 'present', w: 380, h: 350, draw(x, { age, font }) {
    // box and lid
    fill(x, 'M38 164H342V350H38Z'); fill(x, 'M24 108H356V154H24Z');
    fill(x, 'M106 108H115V350H106ZM149 108H158V350H149Z', W);
    // bow
    for (const m of [1, -1]) {
      x.save(); x.translate(132, 0); x.scale(m, 1);
      lifted(x, 'M0 92C14 46 58 14 92 22C124 32 122 80 88 92C58 102 24 102 0 92Z', 14); fill(x, 'M32 78C46 56 68 42 84 46C98 52 94 68 76 74C60 79 46 80 32 78Z', W);
      x.restore();
    }
    lifted(x, 'M112 70Q132 61 152 70Q161 90 152 112Q132 121 112 112Q103 90 112 70Z', 14);
    if (age != null) number(x, font, age, { cx: 251, cy: 258, h: 124, maxW: 152, c: W });
    else { sparkle(x, 216, 224, 34, W); sparkle(x, 290, 284, 40, W); disc(x, 292, 212, 9, W); disc(x, 212, 306, 9, W); }
    sparkle(x, 298, 48, 24); sparkle(x, 348, 78, 14);
  } },

  // A bunch of balloons; the biggest holds the age.
  { id: 'balloons', w: 400, h: 400, air: true, draw(x, { age, font }) {
    const SKIN = 'M0 -128C64 -128 110 -82 110 -18C110 48 58 104 0 126C-58 104 -110 48 -110 -18C-110 -82 -64 -128 0 -128Z';
    const knot = (k) => { x.save(); x.translate(0, 124); x.scale(k, k); fill(x, 'M-6 -8H6V12H-6Z'); line(x, 'M-11 11H11', 9); x.restore(); };
    for (const m of [-1, 1]) {
      x.save(); x.translate(200 + m * 122, 204); x.rotate(m * .22); x.scale(.62, .62);
      lifted(x, SKIN, 28); knot(1.45);
      if (m < 0) for (const [a, b] of [[-58, -48], [-6, -86], [44, -40], [-12, -4], [-52, 40], [28, 48]]) disc(x, a, b, 15, W);
      else line(x, 'M-130 -56Q0 -16 130 -56M-130 0Q0 40 130 0M-130 56Q0 96 130 56', 17, W);
      x.restore();
    }
    line(x, 'M98 292C112 330 154 354 200 366M302 292C288 330 246 354 200 366M200 274V366', 9);
    x.save(); x.translate(200, 138); lifted(x, SKIN, 20); knot(1); gouge(x, [[-91, -36], [-84, -82], [-44, -106]], 13); x.restore();
    if (age != null) number(x, font, age, { cx: 204, cy: 142, h: 124, maxW: 146, c: W });
    else sparkle(x, 206, 142, 58, W);
    lifted(x, 'M200 364C178 344 150 346 150 363C150 382 180 380 200 368C220 380 250 382 250 363C250 346 222 344 200 364Z', 10);
    line(x, 'M196 370L178 392M204 370L222 392', 9);
  } },

  // A party hat with the age on a badge.
  { id: 'party-hat', w: 360, h: 380, draw(x, { age, font }) {
    fill(x, 'M180 60L328 340Q334 352 322 358Q180 402 38 358Q26 352 32 340Z');
    line(x, 'M100 124Q180 164 260 124M0 318Q180 382 360 318', 11, W);
    for (const a of [78, 282]) disc(x, a, 300, 10, W);
    // pom-pom
    const POM = [...Array(11)].map((_, i) => [180 + Math.sin(i * Math.PI / 5.5) * 38, 54 - Math.cos(i * Math.PI / 5.5) * 38]);
    disc(x, 180, 54, 56, W); disc(x, 180, 54, 40); for (const [a, b] of POM) disc(x, a, b, 12);
    line(x, 'M160 52Q162 36 178 34', 9, W);
    // the badge
    disc(x, 180, 246, 74, W);
    if (age != null) number(x, font, age, { cx: 180, cy: 246, h: 92, maxW: 112 });
    else sparkle(x, 180, 246, 58);
    // confetti
    for (const [a, b, t] of [[64, 104, .6], [298, 92, -.5], [30, 226, -.4], [334, 220, .5]]) { x.save(); x.translate(a, b); x.rotate(t); fill(x, 'M-8 -13H8V13H-8Z'); x.restore(); }
    sparkle(x, 56, 172, 17); sparkle(x, 314, 160, 17); disc(x, 98, 52, 9); disc(x, 262, 42, 9);
  } },

  // A paper crown with the age on the front. No food and nothing rubber: every child can have this one.
  { id: 'paper-crown', w: 400, h: 330, draw(x, { age, font }) {
    fill(x, 'M44 322L20 128L112 196L200 66L288 196L380 128L356 322Q200 344 44 322Z');
    for (const [a, b, r] of [[20, 116, 18], [200, 48, 23], [380, 116, 18]]) { disc(x, a, b, r + 8, W); disc(x, a, b, r); }
    line(x, 'M64 300Q200 320 336 300', 10, W);
    for (const m of [-1, 1]) for (const [a, b, r] of [[128, 234, 13], [150, 190, 8]]) disc(x, 200 + m * a, b, r, W);
    disc(x, 200, 214, 72, W);
    if (age != null) number(x, font, age, { cx: 200, cy: 214, h: 92, maxW: 112 });
    else sparkle(x, 200, 214, 58);
    sparkle(x, 96, 70, 24); sparkle(x, 306, 62, 20); sparkle(x, 58, 30, 13); disc(x, 344, 26, 9); disc(x, 136, 24, 8);
  } },
];
