'use strict';
// Birthdays, every club. The age is part of each picture; with no age the picture is drawn without it.
const { fill, line, both, disc, ring, sparkle, gouge, K, W, Path2D } = require('./kit');

// The age in the paper's own typeface, shrunk to fit maxW. cx is the middle, base the line it stands on.
function num(x, font, age, cx, base, size, maxW, c = K, halo = 0) {
  const t = String(age); let s = size;
  x.font = font(s); x.textAlign = 'center'; x.textBaseline = 'alphabetic';
  const m = x.measureText(t).width; if (m > maxW) { s = s * maxW / m; x.font = font(s); }
  if (halo) { x.strokeStyle = W; x.lineWidth = halo; x.lineJoin = 'round'; x.strokeText(t, cx, base); }
  x.fillStyle = c; x.fillText(t, cx, base);
  return s;
}
const flame = (x, cx, top, k = 1) => fill(x, `M${cx} ${top}C${cx + 17 * k} ${top + 22 * k} ${cx + 22 * k} ${top + 38 * k} ${cx + 10 * k} ${top + 50 * k}C${cx + 4 * k} ${top + 56 * k} ${cx - 4 * k} ${top + 56 * k} ${cx - 10 * k} ${top + 50 * k}C${cx - 22 * k} ${top + 38 * k} ${cx - 12 * k} ${top + 24 * k} ${cx} ${top}Z`);

module.exports = [
  // Cake: two tiers, the age standing on top as the candle.
  { id: 'cake', w: 400, h: 340, draw(x, { age, font }) {
    x.save(); x.translate(60, 10);
    both(x, 'M60 330V256Q60 236 80 236H260Q280 236 280 256V330Z', W, 10);
    both(x, 'M96 236V186Q96 168 114 168H226Q244 168 244 186V236Z', W, 10);
    fill(x, 'M96 186Q96 168 114 168H226Q244 168 244 186V196C236 212 222 210 218 196C212 216 192 216 188 198C182 214 160 214 156 196C150 212 130 214 126 198C120 210 102 212 96 196Z');
    fill(x, 'M60 256Q60 236 80 236H260Q280 236 280 256V266C272 284 254 282 248 266C240 288 216 286 210 268C204 286 178 288 172 268C166 286 140 286 134 266C126 286 104 286 98 268C90 284 66 284 60 266Z');
    for (const a of [92, 131, 170, 209, 248]) disc(x, a, 306, 9);
    if (age != null) { num(x, font, age, 170, 164, 180, 200, K, 16); flame(x, 170, -2, .8); }
    else for (const a of [126, 170, 214]) { fill(x, `M${a - 8} 104H${a + 8}V168H${a - 8}Z`); flame(x, a, 52, .8); }
    x.restore();
    sparkle(x, 34, 124, 20); sparkle(x, 372, 90, 16); sparkle(x, 358, 190, 11);
  } },

  // Cupcake with the age as the candle.
  { id: 'cupcake', w: 340, h: 360, draw(x, { age, font }) {
    // wrapper with pleats
    fill(x, 'M62 232H278L246 350H94Z');
    for (const [a, b, c] of [[112, 124, 130], [160, 166, 168], [208, 212, 212]]) gouge(x, [[a, 244], [b, 292], [c, 340]], 7);
    gouge(x, [[232, 244], [226, 292], [220, 340]], 7);
    // frosting, three soft layers
    both(x, 'M52 236C40 206 70 188 100 196C86 164 124 148 150 158C176 142 224 152 222 184C256 178 292 206 278 238C250 250 82 250 52 236Z', W, 10);
    line(x, 'M96 222C140 232 200 232 240 220', 8);
    if (age != null) { num(x, font, age, 170, 170, 150, 150, K, 16); flame(x, 170, 10, .8); }
    else { fill(x, 'M162 56H178V168H162Z'); flame(x, 170, 6, .8); }
    sparkle(x, 36, 90, 17); sparkle(x, 308, 120, 14);
  } },

  // A wrapped present with the age on a round tag.
  { id: 'present', w: 360, h: 340, draw(x, { age, font }) {
    // bow
    both(x, 'M180 108C146 40 76 40 84 90C90 122 146 120 180 108Z', W, 10);
    both(x, 'M180 108C214 40 284 40 276 90C270 122 214 120 180 108Z', W, 10);
    // box, lid and a ribbon cut down the middle
    fill(x, 'M30 108H330V176H30Z');
    fill(x, 'M46 190H314V330H46Z');
    fill(x, 'M154 100H206V338H154Z', W);
    line(x, 'M154 104V334M206 104V334', 8);
    disc(x, 180, 106, 20);
    // the tag
    ring(x, 180, 252, 72, 11, W);
    if (age != null) num(x, font, age, 180, 252 + 33, 96, 108);
    else sparkle(x, 180, 252, 44);
  } },

  // A bunch of balloons; the biggest holds the age.
  { id: 'balloons', w: 380, h: 400, air: true, draw(x, { age, font }) {
    const B = (cx, cy, r) => `M${cx} ${cy - r * 1.2}C${cx + r * 1.02} ${cy - r * 1.2} ${cx + r * 1.08} ${cy + r * .55} ${cx} ${cy + r * 1.08}C${cx - r * 1.08} ${cy + r * .55} ${cx - r * 1.02} ${cy - r * 1.2} ${cx} ${cy - r * 1.2}Z`;
    const knot = (cx, cy, r) => fill(x, `M${cx} ${cy + r * 1.04}L${cx - 13} ${cy + r * 1.04 + 20}H${cx + 13}Z`);
    // strings meet at a tie
    line(x, 'M84 268C100 310 150 334 190 350M300 284C282 318 230 336 190 350M190 252C186 290 188 322 190 350', 7);
    line(x, 'M190 352C172 366 162 366 154 380M190 352C208 366 218 366 226 380', 9); disc(x, 190, 350, 13);
    for (const [cx, cy, r] of [[84, 196, 62], [298, 212, 60]]) {
      const d = B(cx, cy, r); fill(x, d, W); x.strokeStyle = W; x.lineWidth = 20; x.stroke(new Path2D(d)); fill(x, d); knot(cx, cy, r);
      gouge(x, [[cx - r * .5, cy - r * .5], [cx - r * .6, cy - r * .1], [cx - r * .4, cy + r * .3]], 9);
    }
    const d = B(190, 134, 94);
    fill(x, d, W); x.strokeStyle = W; x.lineWidth = 22; x.stroke(new Path2D(d)); both(x, d, W, 11);
    fill(x, 'M190 252L176 274H204Z');
    if (age != null) num(x, font, age, 190, 134 + 40, 120, 124);
    else gouge(x, [[132, 76], [124, 120], [140, 164]], 11, K);
  } },

  // A party hat with the age on a badge.
  { id: 'hat', w: 340, h: 360, draw(x, { age, font }) {
    const C = 'M170 44C194 130 240 234 292 312C230 342 110 342 48 312C100 234 146 130 170 44Z';
    fill(x, C);
    x.save(); x.clip(new Path2D(C));
    for (let i = 0; i < 6; i++) line(x, `M0 ${150 + i * 56}L340 ${30 + i * 56}`, 13, W);
    x.restore();
    // pom-pom
    sparkle(x, 170, 36, 40);
    // badge
    ring(x, 170, 236, 66, 11, W);
    if (age != null) num(x, font, age, 170, 236 + 29, 84, 92);
    else sparkle(x, 170, 236, 42);
    sparkle(x, 36, 104, 16); sparkle(x, 308, 120, 14);
  } },
];
