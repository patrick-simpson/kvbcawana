'use strict';
// Journey, high school: the long road. Grown-up subjects, same solid black shapes with a few white cuts.
const { fill, line, both, disc, ring, sparkle, star, gouge, K, W } = require('./kit');

// A ribbon that follows a smooth line through points and narrows with distance (a road in perspective).
function ribbon(x, pts, widths, c = W) {
  const at = (i) => pts[Math.max(0, Math.min(pts.length - 1, i))];
  const L = [], Rr = [], mid = [];
  for (let i = 0; i < pts.length - 1; i++) for (let s = 0; s < 12; s++) {
    const t = s / 12, p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    const f = (a, b, c2, d) => .5 * ((2 * b) + (-a + c2) * t + (2 * a - 5 * b + 4 * c2 - d) * t * t + (-a + 3 * b - 3 * c2 + d) * t * t * t);
    const px = f(p0[0], p1[0], p2[0], p3[0]), py = f(p0[1], p1[1], p2[1], p3[1]), w = (widths[i] + (widths[i + 1] - widths[i]) * t) / 2;
    L.push([px - w, py]); Rr.push([px + w, py]); mid.push([px, py, w * 2]);
  }
  const last = pts[pts.length - 1], wl = widths[widths.length - 1] / 2; L.push([last[0] - wl, last[1]]); Rr.push([last[0] + wl, last[1]]);
  x.fillStyle = c; x.beginPath(); L.forEach((p, i) => i ? x.lineTo(...p) : x.moveTo(...p)); Rr.reverse().forEach(p => x.lineTo(...p)); x.closePath(); x.fill();
  return mid;
}

module.exports = [
  { id: 'sunrise', w: 460, h: 320, draw(x) {
    const cx = 250, cy = 168;
    x.fillStyle = K;
    for (let i = 0; i < 11; i++) { const a = Math.PI + (i + .5) / 11 * Math.PI, d = 0.062, r0 = 106, r1 = i % 2 ? 150 : 164; x.beginPath(); x.moveTo(cx + Math.cos(a - d * .7) * r0, cy + Math.sin(a - d * .7) * r0); x.lineTo(cx + Math.cos(a - d) * r1, cy + Math.sin(a - d) * r1); x.lineTo(cx + Math.cos(a + d) * r1, cy + Math.sin(a + d) * r1); x.lineTo(cx + Math.cos(a + d * .7) * r0, cy + Math.sin(a + d * .7) * r0); x.fill(); }
    ring(x, cx, cy, 82, 11);
    fill(x, 'M-6 326L104 206L142 236L250 108L330 206L362 178L470 326Z', W);
    fill(x, 'M-6 326L104 206L142 236L250 108L330 206L362 178L470 326Z');
    fill(x, 'M250 126L292 178L276 194L260 176L248 200L228 178L206 190L214 168Z', W);
    gouge(x, [[270, 214], [300, 262], [352, 316]], 10); gouge(x, [[322, 214], [346, 240], [372, 292]], 9);
    gouge(x, [[104, 224], [128, 262], [168, 312]], 9); gouge(x, [[362, 196], [396, 244], [438, 312]], 9);
  } },

  // Lighthouse: banded tower on rocks, a lamp throwing short beams.
  { id: 'lighthouse', w: 380, h: 424, draw(x) {
    for (const s of [-1, 1]) for (const [dy, l] of [[-34, 120], [0, 150], [34, 120]]) fill(x, `M${190 + s * 48} ${92}L${190 + s * (48 + l)} ${92 + dy - 12}L${190 + s * (48 + l)} ${92 + dy + 12}Z`);
    fill(x, 'M148 62C150 30 230 30 232 62Z'); line(x, 'M190 38V12', 9); disc(x, 190, 12, 9);
    fill(x, 'M152 62H228V118H152Z'); fill(x, 'M168 74H212V108H168Z', W);
    fill(x, 'M116 118H264V134H116Z'); line(x, 'M126 134V150M158 134V150M190 134V150M222 134V150M254 134V150', 8);
    fill(x, 'M148 150H232L260 344H120Z');
    for (const [a, b] of [[190, 214], [262, 288]]) { const w = y => 40 + (y - 150) / 194 * 30; fill(x, `M${190 - w(a)} ${a}H${190 + w(a)}L${190 + w(b)} ${b}H${190 - w(b)}Z`, W); }
    fill(x, 'M178 308H202V344H178Z', W);
    fill(x, 'M20 424C30 380 70 344 120 338L260 338C318 344 354 380 364 424Z');
    gouge(x, [[60, 398], [100, 372], [150, 366]], 8, W); gouge(x, [[250, 404], [290, 384], [324, 392]], 8, W);
  } },

  // Sailboat: a big dark mainsail, a white jib, a pennant, ripples.
  { id: 'sailboat', w: 400, h: 350, draw(x) {
    line(x, 'M194 30V296', 10);
    fill(x, 'M194 24L246 40L194 56Z');
    fill(x, 'M204 62C262 130 290 210 284 280H204Z');
    gouge(x, [[222, 120], [248, 182], [256, 250]], 8);
    fill(x, 'M184 78C140 152 96 214 54 280H184Z', W); line(x, 'M184 78C140 152 96 214 54 280H184Z', 9);
    fill(x, 'M24 292H376C360 328 322 344 280 344H120C78 344 40 328 24 292Z');
    line(x, 'M50 312H350', 8, W);
  } },

  // The road: a black hill, a white road winding to the top, a low sun.
  { id: 'road', w: 460, h: 340, draw(x) {
    fill(x, 'M0 166C70 110 130 92 180 86C210 56 250 56 280 86C340 90 410 120 460 160V340H0Z', K);
    x.save(); x.beginPath(); x.rect(0, 0, 460, 340); x.clip();
    fill(x, 'M-10 210C20 170 66 160 100 172L100 200Z');
    x.restore();
    ribbon(x, [[240, 346], [330, 290], [160, 238], [290, 188], [214, 146], [236, 106]], [180, 130, 90, 60, 34, 14]);
    disc(x, 96, 62, 36); 
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; line(x, `M${96 + Math.cos(a) * 52} ${62 + Math.sin(a) * 52}L${96 + Math.cos(a) * 66} ${62 + Math.sin(a) * 66}`, 9); }
    gouge(x, [[40, 236], [60, 270], [84, 322]], 9); gouge(x, [[400, 236], [388, 270], [370, 322]], 9);
  } },

  // Suspension bridge: two towers, a swooping cable, hangers, water under.
  { id: 'bridge', w: 460, h: 300, draw(x) {
    const cy = X => { const t = (X - 110) / 240; return (1 - t) * (1 - t) * 40 + 2 * t * (1 - t) * 266 + t * t * 40; };
    line(x, 'M0 196Q56 112 110 40Q230 270 350 40Q404 112 460 196', 9);
    for (let X = 134; X < 340; X += 26) line(x, `M${X} ${cy(X) + 3}V212`, 7);
    for (const tx of [110, 350]) { fill(x, `M${tx - 22} 26H${tx + 22}V250H${tx - 22}Z`); fill(x, `M${tx - 6} 52H${tx + 6}V108H${tx - 6}ZM${tx - 6} 128H${tx + 6}V184H${tx - 6}Z`, W); }
    fill(x, 'M0 208H460V232H0Z');
    for (const y of [260, 280]) line(x, `M8 ${y}C60 ${y - 14} 100 ${y + 14} 150 ${y}S250 ${y - 14} 300 ${y}S410 ${y + 14} 452 ${y}`, 8);
  } },

  // Folded map with a pin standing out of it.
  { id: 'map', w: 400, h: 350, draw(x) {
    both(x, 'M20 130L140 100V300L20 330Z', W, 9);
    fill(x, 'M140 100L260 130V330L140 300Z');
    both(x, 'M260 130L380 100V300L260 330Z', W, 9);
    line(x, 'M46 270C60 230 98 252 112 200C118 176 92 170 88 150', 9);
    gouge(x, [[160, 140], [196, 200], [190, 290]], 9, W); gouge(x, [[222, 160], [236, 220], [246, 292]], 7, W);
    line(x, 'M286 280C310 258 344 276 356 232', 9);
    line(x, 'M300 20C346 20 368 56 358 92C348 124 320 150 300 176C280 150 252 124 242 92C232 56 254 20 300 20Z', 20, W);
    fill(x, 'M300 20C346 20 368 56 358 92C348 124 320 150 300 176C280 150 252 124 242 92C232 56 254 20 300 20Z');
    disc(x, 300, 84, 24, W);
  } },

  // Acoustic guitar, leaning.
  { id: 'guitar', w: 380, h: 440, air: true, draw(x) {
    x.save(); x.translate(190, 222); x.rotate(0.62); x.scale(0.8, 0.8); x.translate(0, -49);
    fill(x, 'M-17 -150H17V40H-17Z');
    fill(x, 'M-26 -154L-20 -222C-18 -240 18 -240 20 -222L26 -154Z');
    for (const [a, b] of [[-34, -214], [-34, -184], [34, -214], [34, -184]]) disc(x, a, b, 12);
    for (const y of [-120, -80, -40]) line(x, `M-17 ${y}H17`, 9, W);
    const body = 'M0 20C52 20 86 54 78 98C74 120 56 130 60 152C64 180 104 204 100 256C96 312 54 338 0 338C-54 338 -96 312 -100 256C-104 204 -64 180 -60 152C-56 130 -74 120 -78 98C-86 54 -52 20 0 20Z';
    fill(x, body);
    x.save(); x.translate(0, 180); x.scale(0.86, 0.86); x.translate(0, -180); line(x, body, 8, W); x.restore();
    disc(x, 0, 196, 38, W); disc(x, 0, 196, 26);
    line(x, 'M-46 280H46', 18, W); line(x, 'M-40 280H40', 9);
    x.restore();
  } },

  // Anchor: ring, shank, stock, and the big curved arms with flukes.
  { id: 'anchor', w: 340, h: 400, air: true, draw(x) {
    ring(x, 170, 44, 28, 16, null);
    line(x, 'M170 74V350', 26);
    line(x, 'M98 112H242', 24);
    disc(x, 98, 112, 17); disc(x, 242, 112, 17);
    line(x, 'M46 262C56 330 118 368 170 368C222 368 284 330 294 262', 26);
    fill(x, 'M14 246L72 214L84 292Z'); fill(x, 'M326 246L268 214L256 292Z');
    gouge(x, [[170, 150], [170, 220], [170, 280]], 5);
  } },

  // Open Bible with a cross and rays of light rising from the pages.
  { id: 'bible', w: 420, h: 430, draw(x) {
    for (let i = 0; i < 7; i++) { if (i === 3) continue; const a = -Math.PI / 2 + (i - 3) * 0.4, r0 = 128, r1 = i % 2 ? 176 : 202, d = 0.085, cx = 210, cy = 268; x.fillStyle = K; x.beginPath(); x.moveTo(cx + Math.cos(a - d) * r0, cy + Math.sin(a - d) * r0); x.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); x.lineTo(cx + Math.cos(a + d) * r0, cy + Math.sin(a + d) * r0); x.fill(); }
    fill(x, 'M198 150H222V186H256V208H222V262H198V208H164V186H198Z');
    x.save(); x.translate(0, 62);
    both(x, 'M210 336C170 310 100 302 20 318V196C100 180 170 188 210 212C250 188 320 180 400 196V318C320 302 250 310 210 336Z', W, 11);
    line(x, 'M210 212V336', 10);
    fill(x, 'M10 328C100 312 170 320 210 346C250 320 320 312 410 328V350C320 336 256 344 210 364C164 344 100 336 10 350Z');
    for (const d of ['M50 230Q100 224 150 240', 'M50 262Q100 256 150 272', 'M270 240Q320 224 370 230', 'M270 272Q320 256 370 262']) line(x, d, 8);
    x.restore();
  } },

  // Globe on a stand: tilted, a ring around it, continents cut out.
  { id: 'globe', w: 340, h: 400, air: true, draw(x) {
    line(x, 'M170 300V372', 26);
    fill(x, 'M76 398Q76 364 170 364Q264 364 264 398Z');
    x.save(); x.translate(170, 164); x.rotate(0.38);
    ring(x, 0, 0, 112, 10, W);
    x.save(); x.beginPath(); x.arc(0, 0, 108, 0, 7); x.clip();
    fill(x, 'M-100 -48C-86 -82 -44 -98 -22 -80C-12 -66 -26 -52 -36 -42C-28 -28 -16 -24 -10 -10C-2 4 -14 16 -22 28C-32 44 -28 74 -42 98C-56 84 -58 54 -56 32C-54 12 -64 -2 -74 -12C-92 -20 -104 -32 -100 -48Z');
    fill(x, 'M26 -80C50 -100 90 -92 104 -66C98 -48 72 -50 64 -36C76 -20 92 -14 90 8C80 26 60 20 52 42C48 66 34 80 20 68C14 42 28 24 22 6C16 -12 0 -20 6 -38C10 -52 16 -66 26 -80Z');
    x.restore();
    ring(x, 0, 0, 138, 12, null);
    disc(x, 0, -138, 13); disc(x, 0, 138, 13);
    x.restore();
  } },

  // Camper van, side on: a surfboard on the roof, window row, stripe, round wheels.
  { id: 'van', w: 450, h: 300, draw(x) {
    fill(x, 'M70 44C130 6 330 6 392 44C330 70 130 70 70 44Z'); line(x, 'M110 40H352', 8, W);
    line(x, 'M150 54V70M300 54V70', 10);
    fill(x, 'M24 236V128C24 88 52 70 100 68H316C376 68 416 84 424 130L432 232Q432 244 420 244H36Q24 244 24 236Z');
    fill(x, 'M50 98H162V148H50ZM178 98H286V148H178Z', W);
    fill(x, 'M302 98H340C384 98 402 112 406 148H302Z', W);
    line(x, 'M24 192H430', 9, W);
    for (const c of [120, 346]) { disc(x, c, 244, 56, W); disc(x, c, 244, 44); disc(x, c, 244, 17, W); disc(x, c, 244, 6); }
    disc(x, 414, 170, 12, W);
  } },

  // Coffee mug on a saucer, with steam.
  { id: 'mug', w: 330, h: 336, draw(x) {
    line(x, 'M104 112C84 84 124 66 104 34M160 116C138 88 182 66 160 34M216 112C196 84 236 66 216 34', 14);
    fill(x, 'M50 134H262V256C262 288 240 300 206 300H106C72 300 50 288 50 256Z');
    line(x, 'M262 156H282C320 156 320 248 258 252', 28);
    gouge(x, [[78, 160], [78, 220], [96, 264]], 9);
    line(x, 'M16 312C16 304 60 300 156 300C252 300 296 304 296 312C296 324 240 330 156 330C72 330 16 324 16 312Z', 12, W);
    fill(x, 'M16 312C16 304 60 300 156 300C252 300 296 304 296 312C296 324 240 330 156 330C72 330 16 324 16 312Z');
  } },
];
