'use strict';
// Journey, high school: the long road. Grown-up subjects, same solid black shapes with a few white cuts.
const { fill, line, both, disc, ring, gouge, K, W } = require('./kit');

// Draw one half, then the same half turned over about the middle of a picture w wide.
const twice = (x, w, half) => { half(); x.save(); x.translate(w, 0); x.scale(-1, 1); half(); x.restore(); };

// A road on flat ground, seen from standing height. `mid(z)` is how far left or right its middle lies at
// distance z; each edge is set square to the road, so the bends flatten with distance as real ones do.
function road(x, mid, half, z0, z1, c, eye) {
  const L = [], R = [];
  for (let i = 0; i <= 80; i++) {
    const z = z0 * Math.pow(z1 / z0, i / 80), s = (mid(z * 1.01) - mid(z * 0.99)) / (z * 0.02), n = Math.hypot(1, s);
    for (const [side, out] of [[-1, L], [1, R]]) { const X = mid(z) + side * half(z) / n, Z = z - side * half(z) * s / n; out.push([eye.x + eye.f * X / Z, eye.y + eye.h * eye.f / Z]); }
  }
  x.fillStyle = c; x.beginPath(); for (const p of L.concat(R.reverse())) x.lineTo(...p); x.fill();
}

module.exports = [
  { id: 'sunrise', w: 470, h: 318, draw(x) {
    x.save(); x.translate(6, 0); x.scale(0.987, 0.987);
    const cx = 250, cy = 168;
    x.fillStyle = K;
    for (let i = 0; i < 11; i++) { const a = Math.PI + (i + .5) / 11 * Math.PI, d = 0.062, r0 = 106, r1 = i % 2 ? 150 : 164; x.beginPath(); x.moveTo(cx + Math.cos(a - d * .7) * r0, cy + Math.sin(a - d * .7) * r0); x.lineTo(cx + Math.cos(a - d) * r1, cy + Math.sin(a - d) * r1); x.lineTo(cx + Math.cos(a + d) * r1, cy + Math.sin(a + d) * r1); x.lineTo(cx + Math.cos(a + d * .7) * r0, cy + Math.sin(a + d * .7) * r0); x.fill(); }
    ring(x, cx, cy, 82, 11);
    fill(x, 'M-6 326L104 206L142 236L250 108L330 206L362 178L470 326Z', W);
    fill(x, 'M-6 326L104 206L142 236L250 108L330 206L362 178L470 326Z');
    fill(x, 'M250 126L292 178L276 194L260 176L248 200L228 178L206 190L214 168Z', W);
    gouge(x, [[270, 214], [300, 262], [352, 316]], 10); gouge(x, [[322, 214], [346, 240], [372, 292]], 9);
    gouge(x, [[104, 224], [128, 262], [168, 312]], 9); gouge(x, [[362, 196], [396, 244], [438, 312]], 9);
    x.restore();
  } },

  // Lighthouse: a striped tower on rocks, the lamp throwing its light both ways.
  { id: 'lighthouse', w: 400, h: 440, draw(x) {
    twice(x, 400, () => { for (const a of [-0.38, 0, 0.38]) { x.save(); x.translate(200, 92); x.rotate(a); fill(x, `M76 -5L${a ? 164 : 186} -13V13L76 5Z`); x.restore(); } });
    disc(x, 200, 14, 11); fill(x, 'M194 14H206V36H194Z'); fill(x, 'M152 72C158 24 242 24 248 72Z');
    fill(x, 'M162 66H238V134H162Z'); fill(x, 'M174 82H194V124H174ZM206 82H226V124H206Z', W);
    fill(x, 'M136 130H264V148H136Z'); fill(x, 'M146 144H254L240 170H160Z');
    fill(x, 'M160 164H240L268 372H132Z');
    fill(x, 'M112 224L288 187V221L112 258Z', W); fill(x, 'M112 298L288 261V295L112 332Z', W);
    fill(x, 'M184 360V344Q184 328 200 328Q216 328 216 344V360Z', W);
    fill(x, 'M22 444L40 408L84 396L104 368L140 360H256L300 374L316 398L356 404L380 444Z');
    gouge(x, [[64, 420], [92, 412], [118, 384]], 9); gouge(x, [[246, 384], [286, 392], [304, 420]], 9);
  } },

  // Sailboat: two full sails, leaning a little, on a running sea.
  { id: 'sailboat', w: 430, h: 400, draw(x) {
    x.save(); x.translate(214, 330); x.rotate(0.07); x.translate(-214, -330);
    fill(x, 'M204 10H216V318H204Z');
    fill(x, 'M224 22C286 96 336 196 344 290C306 298 264 298 224 292Z');
    line(x, 'M224 110L270 118M224 172L300 182M224 234L322 244', 8, W);
    fill(x, 'M194 40C194 150 194 230 194 288C146 300 98 300 52 290C116 222 166 130 194 40Z');
    gouge(x, [[176, 140], [168, 210], [138, 270]], 10);
    fill(x, 'M22 308H388C384 342 366 366 344 380H96C58 366 34 342 22 308Z'); line(x, 'M58 327H306', 9, W);
    x.restore();
    const sea = 'M-10 384C20 384 34 358 62 358C90 358 104 380 134 380C164 380 178 358 206 358C234 358 248 380 278 380C308 380 322 358 350 358C378 358 398 384 440 384V420H-10Z';
    line(x, sea, 22, W); x.save(); x.beginPath(); x.rect(0, 0, 430, 406); x.clip(); fill(x, sea); x.restore();
  } },

  // The road: winding away through black ground to the hills.
  { id: 'road', w: 460, h: 350, draw(x) {
    // hills behind, one tree on the skyline
    fill(x, 'M360 62H372V96H360Z'); disc(x, 366, 40, 27); disc(x, 348, 52, 17); disc(x, 385, 52, 17);
    fill(x, 'M190 150C240 104 310 74 372 82C410 88 440 102 460 116V170H190Z');
    const hill = 'M0 96C44 52 104 34 150 50C206 70 250 110 288 160H0Z'; line(x, hill, 20, W); fill(x, hill);
    gouge(x, [[136, 66], [178, 88], [212, 126]], 11); gouge(x, [[372, 100], [404, 106], [430, 124]], 9);
    // the near ground, and the road through it
    const ground = 'M-10 152C120 134 340 134 470 152V356H-10Z'; x.save(); x.beginPath(); x.rect(0, 0, 460, 356); x.clip(); line(x, ground, 18, W); fill(x, ground);
    const eye = { x: 226, y: 118, f: 300, h: 1.26 }, mid = z => z / 300 * 130 * Math.pow(1.6 / z, 0.5) * Math.sin(2.35 * Math.log(z / 1.6) - 0.5);
    road(x, mid, () => 0.5, 1, 17, W, eye);
    for (const [a, b] of [[1.7, 2.1], [2.55, 3.2], [4, 5.2]]) road(x, mid, z => (5 + z * 0.6) * z / 300, a, b, K, eye);
    x.restore();
  } },

  // Suspension bridge: two towers, one swooping cable, water underneath.
  { id: 'bridge', w: 470, h: 320, draw(x) {
    const cable = X => X < 116 ? 178 - Math.pow(X / 116, 1.6) * 140 : X > 354 ? cable(470 - X) : 38 + 136 * (1 - Math.pow((X - 235) / 119, 2));
    let d = ''; for (let X = 0; X <= 470; X += 5) d += `${X ? 'L' : 'M'}${X} ${cable(X)}`;
    x.save(); x.beginPath(); x.rect(0, 0, 470, 328); x.clip(); line(x, d, 13);
    for (const X of [27, 58, 173, 204, 235, 266, 297, 412, 443]) line(x, `M${X} ${cable(X)}V206`, 9);
    twice(x, 470, () => { fill(x, 'M96 22H136L144 300H88Z'); fill(x, 'M108 50H124V92H108ZM107 106H125V150H107ZM106 164H126V194H106Z', W); fill(x, 'M88 12H144V28H88Z'); });
    fill(x, 'M0 200H470V226H0Z');
    // a wave under each tower
    let sea = 'M-62 288'; for (const c of [-3, 116, 235, 354, 473]) sea += `C${c - 34} 288 ${c - 28} 260 ${c} 260C${c + 28} 260 ${c + 34} 288 ${c + 59.5} 288`;
    sea += 'V328H-62Z'; line(x, sea, 20, W); fill(x, sea); x.restore();
  } },

  // Folded map with a pin standing on it: a trail one side, mountains the other.
  { id: 'map', w: 430, h: 400, draw(x) {
    both(x, 'M14 214L146 172V364L14 398Z', W, 12); both(x, 'M284 214L416 172V364L284 398Z', W, 12);
    fill(x, 'M146 168L284 210V404L146 366Z');
    for (const d of ['M42 358L54 347', 'M74 328L86 316', 'M106 294L114 280']) line(x, d, 13);
    fill(x, 'M304 356L334 296L350 318L370 274L398 332Z');
    line(x, 'M310 256C326 240 338 252 352 240C366 228 376 234 390 222', 11);
    const pin = 'M214 6C262 6 294 40 294 84C294 140 246 190 214 280C182 190 134 140 134 84C134 40 166 6 214 6Z';
    line(x, pin, 26, W); fill(x, pin); disc(x, 214, 84, 32, W);
    fill(x, 'M182 312C190 300 238 300 246 312C250 326 236 334 214 334C192 334 178 326 182 312Z', W);
  } },

  // Acoustic guitar, leaning.
  { id: 'guitar', w: 380, h: 450, air: true, draw(x) {
    x.save(); x.translate(144, 298); x.rotate(0.55);
    fill(x, 'M-15 -240H15V-60H-15Z');
    fill(x, 'M-17 -249L-26 -316C-10 -326 10 -326 26 -316L17 -249Z');
    for (const [a, b] of [[-34, -304], [-31, -276], [34, -304], [31, -276]]) { disc(x, a, b, 10); }
    for (const y of [-214, -182, -150, -118]) line(x, `M-20 ${y}H20`, 8, W);
    fill(x, 'M0 -92C20 -92 28 -100 46 -98C82 -92 92 -56 80 -26C72 -6 72 8 84 22C120 52 106 110 70 130C42 148 -42 148 -70 130C-106 110 -120 52 -84 22C-72 8 -72 -6 -80 -26C-92 -56 -82 -92 -46 -98C-28 -100 -20 -92 0 -92Z');
    ring(x, 0, 4, 31, 9, K, W);
    line(x, 'M-44 88H44', 13, W);
    line(x, 'M-11 40V86M11 40V86', 7, W);
    gouge(x, [[86, 58], [90, 98], [54, 122]], 11);
    x.restore();
  } },

  // Anchor with a rope round the shank.
  { id: 'anchor', w: 360, h: 420, air: true, draw(x) {
    ring(x, 180, 44, 30, 17, null);
    fill(x, 'M164 76H196L200 372H160Z');
    fill(x, 'M88 104H272V130H88Z'); disc(x, 86, 117, 20); disc(x, 274, 117, 20);
    twice(x, 360, () => {
      fill(x, 'M184 412H180C98 410 40 356 34 268L70 262C82 322 124 360 180 364H184Z');
      fill(x, 'M10 300L44 210L104 286C74 276 42 280 10 300Z');
    });
    // the rope, round the shank once
    const bends = [[[250, 146], [226, 214], [128, 194], [126, 244]], [[126, 244], [124, 290], [214, 286], [238, 316]]];
    const rope = `M250 146C226 214 128 194 126 244C124 290 214 286 238 316`; line(x, rope, 40, W); line(x, rope, 22);
    for (const p of bends) for (const t of [0.16, 0.38, 0.6, 0.82]) {
      const u = 1 - t, at = i => u * u * u * p[0][i] + 3 * u * u * t * p[1][i] + 3 * u * t * t * p[2][i] + t * t * t * p[3][i];
      const to = i => u * u * (p[1][i] - p[0][i]) + 2 * u * t * (p[2][i] - p[1][i]) + t * t * (p[3][i] - p[2][i]), n = Math.hypot(to(0), to(1)), a = to(0) / n, b = to(1) / n;
      line(x, `M${at(0) - b * 13 + a * 5} ${at(1) + a * 13 + b * 5}L${at(0) + b * 13 - a * 5} ${at(1) - a * 13 - b * 5}`, 7, W);
    }
  } },

  // A closed Bible with its ribbon. Closed, so it never looks like the open book that means "finished a book".
  { id: 'bible', w: 350, h: 450, air: true, draw(x) {
    x.save(); x.translate(175, 225); x.rotate(-0.07); x.translate(-190, -219);
    fill(x, 'M40 48C40 24 58 10 84 10H318C330 10 338 18 338 30V344C338 354 330 362 318 362H90C76 362 70 372 70 382C70 394 78 402 90 402H330C340 402 340 420 330 420H84C56 420 40 402 40 376Z');
    line(x, 'M76 28V340', 9, W);
    fill(x, 'M190 78H226V142H284V178H226V292H190V178H132V142H190Z', W);
    fill(x, 'M258 372H312V426H258Z', W); fill(x, 'M268 372H302V440L285 424L268 440Z');
    x.restore();
  } },

  // Globe on a stand, tilted in its half ring.
  { id: 'globe', w: 340, h: 420, draw(x) {
    x.save(); x.translate(166, 160); x.rotate(0.4);
    x.beginPath(); x.arc(0, 0, 146, -Math.PI / 2, Math.PI / 2); x.lineWidth = 17; x.lineCap = 'round'; x.strokeStyle = K; x.stroke();
    disc(x, 0, -146, 14); disc(x, 0, 146, 14); fill(x, 'M-7 -146H7V-110H-7ZM-7 110H7V146H-7Z');
    disc(x, 0, 0, 122);
    x.save(); x.beginPath(); x.arc(0, 0, 113, 0, 7); x.clip();
    fill(x, 'M-108 -44C-96 -82 -58 -106 -20 -104C-6 -98 -16 -86 -26 -80C-12 -78 2 -72 -4 -58C-20 -50 -30 -40 -34 -26C-38 -18 -48 -20 -50 -10C-46 -2 -36 -2 -28 6C-40 10 -54 2 -60 -8C-68 -20 -84 -24 -108 -44Z', W);
    fill(x, 'M-28 14C-8 8 14 18 24 32C28 46 14 54 8 66C2 82 -4 94 -14 108C-26 102 -28 84 -28 68C-28 52 -42 42 -40 28C-38 20 -36 16 -28 14Z', W);
    fill(x, 'M46 -20C62 -30 86 -26 100 -14L122 10C108 34 104 48 94 60C84 74 74 74 70 60C66 46 68 32 58 24C44 22 36 10 38 -4C38 -10 40 -16 46 -20Z', W);
    fill(x, 'M48 -64C60 -82 82 -84 96 -72L118 -40C98 -34 78 -36 58 -40C46 -44 42 -54 48 -64Z', W);
    x.restore(); x.restore();
    fill(x, 'M152 306H180L186 372H146Z'); fill(x, 'M70 424C70 384 110 364 166 364C222 364 262 384 262 424Z'); line(x, 'M96 400H236', 8, W);
  } },

  // Camper van, side on, a surfboard on the roof.
  { id: 'camper-van', w: 450, h: 288, draw(x) {
    fill(x, 'M64 32C124 -2 330 -2 392 32C330 60 124 60 64 32Z'); line(x, 'M112 30H344', 8, W);
    fill(x, 'M138 44H152V64H138ZM300 44H314V64H300Z');
    fill(x, 'M20 230V122C20 82 48 62 98 60H318C380 60 414 78 424 128L436 226Q436 240 422 240H34Q20 240 20 230Z');
    fill(x, 'M46 90H132V140H46ZM146 90H226V140H146ZM240 90H314V140H240Z', W);
    fill(x, 'M328 90H342C384 90 400 106 404 140H328Z', W);
    line(x, 'M14 167H366C394 167 396 186 440 186', 10, W);
    fill(x, 'M14 236H440V260H14Z'); 
    for (const c of [116, 334]) { disc(x, c, 240, 57, W); disc(x, c, 240, 48); disc(x, c, 240, 19, W); }
    disc(x, 412, 214, 10, W);
  } },

  // Coffee mug, two curls of steam.
  { id: 'coffee-mug', w: 380, h: 380, draw(x) {
    line(x, 'M266 194H296C354 194 352 306 256 312', 42);
    fill(x, 'M36 152H276C276 252 268 316 240 366C234 380 220 386 204 386H108C92 386 78 380 72 366C44 316 36 252 36 152Z');
    both(x, 'M36 152C36 132 90 122 156 122C222 122 276 132 276 152C276 172 222 182 156 182C90 182 36 172 36 152Z', W, 11);
    fill(x, 'M66 152C84 143 118 139 156 139C194 139 228 143 246 152C228 162 194 166 156 166C118 166 84 162 66 152Z');
    gouge(x, [[66, 214], [72, 286], [100, 344]], 11);
    fill(x, 'M118 106C92 80 132 62 112 22C158 50 118 78 140 106Z'); fill(x, 'M176 106C144 70 196 50 172 2C226 40 176 70 200 106Z');
  } },
];
