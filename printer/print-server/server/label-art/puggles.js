'use strict';
// Puggles (ages 2 and 3): water, puddles, little animals and toys. Solid black shapes, a few
// white cuts. No drops of any kind: a single drop is the food dye icon.
const { fill, line, both, disc, ring, sparkle, gouge, K, W } = require('./kit');

// A black shape with a white edge around it, so it reads against black behind it.
const halo = (x, d, w = 12) => { line(x, d, w, W); fill(x, d); };
// A spiral, drawn as a polyline: r runs from r0 to r1 over `turns` turns.
const spiral = (cx, cy, r0, r1, turns, a0 = 0) => {
  let d = ''; const n = Math.round(turns * 40);
  for (let i = 0; i <= n; i++) { const t = i / n, a = a0 + t * turns * 2 * Math.PI, r = r0 + (r1 - r0) * t; d += (i ? 'L' : 'M') + (cx + Math.cos(a) * r).toFixed(1) + ' ' + (cy + Math.sin(a) * r).toFixed(1); }
  return d;
};
const boot = (x, ox, oy, flip) => {
  x.save(); x.translate(ox, oy); x.scale(1.15, 1.15); if (flip) { x.translate(106, 0); x.scale(-1, 1); }
  fill(x, 'M6 0H46Q52 0 52 6V82C52 96 76 98 90 108C106 118 108 132 106 142Q104 152 94 152H8Q0 152 0 144V6Q0 0 6 0Z');
  line(x, 'M4 30H48', 9, W); line(x, 'M4 136H100', 8, W);
  x.restore();
};

module.exports = [
  // Duck: the same duck as the old Puggles tag, now without the falling drops.
  { id: 'duck', w: 356, h: 316, draw(x) {
    fill(x, 'M142 22C94 22 66 56 72 98C75 118 84 132 96 142C64 164 48 194 52 230C58 284 104 316 172 316H232C304 316 350 268 352 168C352 150 340 144 328 154C300 178 262 182 232 170C206 160 194 146 198 122C206 108 208 90 204 74C196 42 172 22 142 22Z');
    fill(x, 'M66 78C44 72 18 76 4 90C2 94 3 98 8 101C28 114 54 114 70 106C72 96 70 86 66 78Z');
    fill(x, 'M58 78H90V108H62Z'); line(x, 'M22 95C42 99 62 98 80 92', 8, W);
    disc(x, 124, 76, 15, W); disc(x, 119, 77, 8);
    line(x, 'M160 214C194 200 244 200 286 212C280 250 240 272 204 264C182 258 166 240 160 214Z', 10, W);
  } },
  // Umbrella standing over a pair of rain boots.
  { id: 'umbrella', w: 380, h: 362, draw(x) {
    fill(x, 'M24 176C24 84 104 22 190 22C276 22 356 84 356 176Q314 144 273 176Q231 144 190 176Q148 144 107 176Q65 144 24 176Z');
    line(x, 'M190 22V6', 11);
    gouge(x, [[190, 40], [150, 90], [107, 160]], 7); gouge(x, [[190, 40], [230, 90], [273, 160]], 7);
    gouge(x, [[190, 40], [112, 70], [44, 150]], 6); gouge(x, [[190, 40], [268, 70], [336, 150]], 6);
    line(x, 'M190 176V328C190 356 150 356 150 330', 13);
    boot(x, 8, 186, false); boot(x, 250, 186, true);
  } },
  // Frog on a lily pad. The pad has a notch; the frog has a white halo so it stands out of it.
  { id: 'frog', w: 380, h: 308, draw(x) {
    x.save(); x.translate(190, 274); x.beginPath(); x.ellipse(0, 0, 188, 34, 0, 0, 7); x.fillStyle = K; x.fill(); x.restore();
    fill(x, 'M230 270L384 262L384 292Z', W); gouge(x, [[30, 272], [64, 286], [104, 290]], 6);
    x.save(); x.translate(0, -16);
    const legs = ['M112 196C62 178 22 206 34 252C44 262 52 262 62 258C78 264 96 262 128 256L132 236C116 232 112 216 124 204Z',
      'M268 196C318 178 358 206 346 252C336 262 328 262 318 258C302 264 284 262 252 256L248 236C264 232 268 216 256 204Z'];
    for (const d of legs) halo(x, d, 10);
    halo(x, 'M190 100C130 100 98 148 98 198C98 244 140 262 190 262C240 262 282 244 282 198C282 148 250 100 190 100Z', 10);
    fill(x, 'M190 170C160 170 144 196 144 220C144 244 166 254 190 254C214 254 236 244 236 220C236 196 220 170 190 170Z', W);
    halo(x, 'M92 122C92 86 140 68 190 68C240 68 288 86 288 122C288 152 250 162 190 162C130 162 92 152 92 122Z', 10);
    for (const ex of [134, 246]) { halo(x, `M${ex - 36} 78A36 36 0 1 1 ${ex + 36} 78A36 36 0 1 1 ${ex - 36} 78Z`, 10); disc(x, ex, 76, 22, W); disc(x, ex + (ex < 190 ? 5 : -5), 78, 11); }
    line(x, 'M118 132Q190 170 262 132', 9, W);
    fill(x, 'M130 236L118 262H168L162 236Z'); fill(x, 'M250 236L262 262H212L218 236Z');
    x.restore();
  } },
  // Snail: spiral shell, two feelers.
  { id: 'snail', w: 410, h: 270, draw(x) {
    fill(x, 'M4 270C52 270 92 252 122 224L300 224C340 224 362 192 366 162C368 150 380 146 388 154C398 192 396 270 344 270Z');
    line(x, 'M366 156L350 96M388 156L398 100', 11); disc(x, 349, 90, 15); disc(x, 399, 94, 15);
    disc(x, 206, 128, 118, W); disc(x, 206, 128, 108);
    line(x, spiral(206, 132, 8, 84, 2.4, 3.4), 12, W);
    gouge(x, [[320, 244], [344, 252], [364, 246]], 6);
  } },
  // Turtle, side on, head to the right.
  { id: 'turtle', w: 450, h: 272, draw(x) {
    fill(x, 'M300 238H358V262Q358 272 348 272H310Q300 272 300 262ZM88 238H146V262Q146 272 136 272H98Q88 272 88 262Z');
    fill(x, 'M64 214C64 104 130 46 216 46C302 46 368 104 368 214Z');
    fill(x, 'M62 228H370Q372 248 346 250H86Q60 248 62 228Z');
    line(x, 'M156 212C150 150 168 92 200 54M276 212C282 150 264 92 232 54', 11, W); line(x, 'M96 156Q216 128 336 156', 11, W);
    line(x, 'M352 214C380 200 392 186 402 168', 46); disc(x, 404, 150, 38);
    disc(x, 414, 140, 9, W); line(x, 'M398 168Q418 174 436 160', 7, W);
    fill(x, 'M66 212L20 238L68 242Z');
  } },
  // Whale with a fountain of spray. The spray is two plumes, not drops.
  { id: 'whale', w: 450, h: 290, draw(x) {
    fill(x, 'M14 198C14 130 84 92 176 92C240 92 296 114 330 156C352 150 366 132 366 100L400 100C404 160 366 214 322 224C288 262 232 278 160 276C70 274 14 252 14 198Z');
    fill(x, 'M386 112C346 112 322 82 312 50C344 46 372 62 386 84C400 62 428 46 460 50C450 82 426 112 386 112Z');
    line(x, 'M30 212C90 246 200 256 290 226', 9, W); line(x, 'M120 250Q150 232 176 246', 7, W);
    disc(x, 70, 168, 12, W); line(x, 'M22 206Q60 232 104 212', 8, W);
    line(x, 'M108 90C108 52 92 30 62 24M108 90C108 52 124 30 154 24M108 90V22', 13);
    sparkle(x, 36, 62, 15); sparkle(x, 180, 56, 13);
  } },
  // Toy sailboat riding the waves.
  { id: 'sailboat', w: 360, h: 330, draw(x) {
    fill(x, 'M0 330V306Q22 284 44 306T88 306T132 306T176 306T220 306T264 306T308 306T352 306V330Z');
    line(x, 'M178 42V244', 11);
    fill(x, 'M194 52C252 92 292 160 298 232H194Z'); gouge(x, [[204, 100], [250, 150], [270, 216]], 8);
    fill(x, 'M164 86C130 124 100 176 80 232H164Z'); gouge(x, [[150, 130], [124, 170], [108, 214]], 7);
    fill(x, 'M182 12L232 28L182 44Z');
    halo(x, 'M24 244H336C324 286 292 306 250 306H110C68 306 36 286 24 244Z', 10);
    line(x, 'M40 266H322', 8, W);
  } },
  // Bunny sitting, nose to the right, round white tail.
  { id: 'bunny', w: 340, h: 340, draw(x) {
    fill(x, 'M170 340H88C28 340 8 276 34 226C58 180 120 168 168 172C212 176 246 210 254 260C260 300 250 340 214 340Z');
    line(x, 'M44 306C52 254 108 242 142 278', 9, W);
    fill(x, 'M196 116C176 70 172 30 192 10C208 2 220 20 226 56C230 80 236 98 240 112Z');
    fill(x, 'M238 108C240 70 256 28 282 14C300 10 306 34 296 64C288 90 276 108 262 122Z');
    gouge(x, [[198, 100], [190, 56], [200, 26]], 7, W); gouge(x, [[258, 100], [274, 60], [286, 32]], 7, W);
    disc(x, 226, 160, 56);
    fill(x, 'M246 126C300 128 318 160 312 184C302 204 270 214 240 206Z');
    disc(x, 238, 152, 10, W); disc(x, 298, 170, 8, W);
    line(x, 'M176 236C196 250 220 252 236 244', 24);
    ring(x, 24, 262, 28, 9, W);
  } },
  // Butterfly, wings spread, flying.
  { id: 'butterfly', w: 400, h: 300, air: true, draw(x) {
    const wings = () => {
      fill(x, 'M204 128C240 44 330 6 376 36C402 76 368 136 298 158C256 170 224 160 204 150Z');
      fill(x, 'M204 158C250 164 312 174 336 218C344 258 302 292 262 272C232 256 212 212 204 172Z');
      ring(x, 316, 82, 28, 10, null, W); disc(x, 316, 82, 12, W);
      disc(x, 286, 226, 18, W);
      gouge(x, [[230, 140], [270, 120], [300, 120]], 6);
    };
    wings();
    x.save(); x.translate(400, 0); x.scale(-1, 1); wings(); x.restore();
    halo(x, 'M200 76C218 76 222 112 222 152C222 204 214 240 200 244C186 240 178 204 178 152C178 112 182 76 200 76Z', 10);
    disc(x, 200, 68, 20); line(x, 'M192 54C184 30 168 20 146 22M208 54C216 30 232 20 254 22', 9); disc(x, 144, 22, 9); disc(x, 256, 22, 9);
  } },
  // Sun peeking over a cloud. Nothing falls from the cloud.
  { id: 'sun', w: 400, h: 290, air: true, draw(x) {
    x.fillStyle = K;
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2, d = .13; x.beginPath(); x.moveTo(200 + Math.cos(a - d) * 76, 130 + Math.sin(a - d) * 76); x.lineTo(200 + Math.cos(a) * 116, 130 + Math.sin(a) * 116); x.lineTo(200 + Math.cos(a + d) * 76, 130 + Math.sin(a + d) * 76); x.fill(); }
    disc(x, 200, 130, 62); gouge(x, [[166, 112], [170, 88], [192, 78]], 8);
    halo(x, 'M72 282C20 282 10 222 58 212C56 172 112 152 142 182C158 142 232 132 258 178C302 152 352 182 338 222C388 226 386 282 332 282Z', 16);
    line(x, 'M70 254Q110 244 150 252', 9, W); line(x, 'M262 252Q300 244 340 252', 9, W); gouge(x, [[118, 212], [138, 200], [160, 206]], 7);
  } },
  // Sand pail with a spade stuck in the sand.
  { id: 'pail', w: 390, h: 320, draw(x) {
    fill(x, 'M0 320V304Q60 286 120 300T250 300T390 296V320Z');
    line(x, 'M72 112C84 14 236 14 248 112', 14);
    fill(x, 'M64 108H256Q264 108 264 116V126Q264 134 256 134H64Q56 134 56 126V116Q56 108 64 108Z');
    fill(x, 'M68 140H252L226 300H94Z');
    line(x, 'M76 184Q160 200 244 184', 10, W); line(x, 'M90 252Q160 266 230 252', 10, W);
    sparkle(x, 160, 222, 15, W);
    x.save(); x.translate(330, 214); x.rotate(.16);
    line(x, 'M0 -150V0', 15); line(x, 'M-30 -156H30', 18);
    fill(x, 'M-36 0H36V66Q0 112 -36 66Z'); disc(x, 0, 40, 11, W);
    x.restore();
  } },
  // Elephant, trunk curling down, one big ear.
  { id: 'elephant', w: 440, h: 330, draw(x) {
    fill(x, 'M148 240H206V316Q206 326 196 326H158Q148 326 148 316ZM216 240H274V316Q274 326 264 326H226Q216 326 216 316ZM296 240H354V316Q354 326 344 326H306Q296 326 296 316Z');
    line(x, 'M232 250V322', 9, W);
    fill(x, 'M130 74C170 48 330 40 380 90C422 132 410 222 360 250C300 268 200 268 150 250C90 230 62 190 62 150C64 110 90 84 130 74Z');
    fill(x, 'M352 236H410V316Q410 326 400 326H362Q352 326 352 316Z'); line(x, 'M345 250V322', 9, W);
    line(x, 'M424 120C446 140 440 178 420 200', 12);
    line(x, 'M86 150C60 190 42 232 44 278C46 306 80 308 84 284', 46); line(x, 'M44 190Q62 196 76 188M44 232Q60 238 72 230', 8, W);
    halo(x, 'M160 78C220 66 252 116 240 168C230 212 184 236 152 208C122 184 118 98 160 78Z', 12);
    gouge(x, [[170, 120], [186, 170], [170, 206]], 8);
    disc(x, 104, 112, 10, W);
  } },
];
