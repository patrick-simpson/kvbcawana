'use strict';
// Sparks (K to 2nd grade): flight and light. Twelve solid pictures, no two with the same outline.
const { Path2D, fill, line, both, disc, ring, sparkle, star, gouge, K, W } = require('./kit');

module.exports = [
  // A hang glider seen from the side, nose left, flier lying flat under the wing.
  { id: 'glider', w: 440, h: 270, air: true, draw(x) {
    fill(x, 'M8 118C96 64 214 22 330 4C322 34 316 56 318 78C352 92 400 112 436 142C330 124 170 116 8 118Z');
    line(x, 'M44 112C130 88 220 78 326 82', 9, W);
    line(x, 'M196 116L150 214M196 116L262 196', 8); line(x, 'M128 214H176', 10);
    disc(x, 146, 176, 25);
    fill(x, 'M172 168C214 158 300 166 372 196C384 202 382 216 368 216C306 212 230 214 184 204C168 200 160 174 172 168Z');
    line(x, 'M190 192L160 212', 13);
    line(x, 'M196 116L226 168', 7);
  } },

  // A diamond kite in four panels with a tail of bows.
  { id: 'kite', w: 330, h: 440, air: true, draw(x) {
    x.save(); x.translate(32, 0); x.scale(0.8, 0.8);
    const d = 'M165 8C230 45 296 96 316 150C280 200 215 255 165 305C115 255 50 200 14 150C34 96 100 45 165 8Z';
    fill(x, d, W);
    x.save(); x.clip(new Path2D(d)); x.fillStyle = K; x.fillRect(0, 0, 165, 150); x.fillRect(165, 150, 170, 170); x.restore();
    line(x, d, 12); line(x, 'M165 8V305M14 150H316', 9);
    x.restore();
    line(x, 'M164 248C150 280 186 296 166 330C150 356 180 380 164 436', 9);
    for (const [bx, by, r] of [[168, 290, 0.5], [168, 350, -0.5], [168, 408, 0.5]]) {
      x.save(); x.translate(bx, by); x.rotate(r); line(x, 'M0 0', 1, W); fill(x, 'M0 0L-36 -22C-42 -8 -42 8 -36 22ZM0 0L36 -22C42 -8 42 8 36 22Z'); x.restore();
    }
  } },

  // A paper airplane with a dashed loop-the-loop behind it.
  { id: 'paperplane', w: 450, h: 290, air: true, draw(x) {
    x.save(); x.strokeStyle = K; x.lineWidth = 11; x.lineCap = 'round'; x.setLineDash([30, 22]);
    x.stroke(new Path2D('M186 96C120 118 50 104 34 164C22 220 104 246 128 196C150 150 96 116 66 160C50 190 76 228 120 252C160 270 200 262 236 240'));
    x.restore();
    fill(x, 'M186 62L440 124L246 152Z');
    fill(x, 'M266 168L440 124L206 246L222 190Z');
    gouge(x, [[210, 76], [300, 106], [380, 122]], 5);
  } },

  // A little two-wing plane, nose right, pilot in the open seat.
  { id: 'biplane', w: 470, h: 300, air: true, draw(x) {
    fill(x, 'M112 172L66 112L102 108L158 164Z');
    fill(x, 'M68 180C130 154 250 132 380 146C410 150 422 174 408 196C394 216 330 220 250 218C160 216 100 202 68 180Z');
    gouge(x, [[120, 186], [150, 180], [188, 178]], 6);
    line(x, 'M190 90L204 160M352 90L346 160M204 200L204 232M350 204L350 232', 11);
    both(x, 'M250 140C246 112 290 106 294 134C296 142 292 144 288 142Z', W, 9); line(x, 'M255 124H292', 8);
    fill(x, 'M150 58H398Q416 58 416 74Q416 90 398 90H150Q132 90 132 74Q132 58 150 58Z');
    fill(x, 'M176 228H378Q394 228 394 240Q394 252 378 252H176Q160 252 160 240Q160 228 176 228Z');
    gouge(x, [[184, 74], [270, 70], [364, 74]], 4);
    fill(x, 'M414 100C428 128 430 154 428 172C430 190 428 216 414 244C404 216 402 190 404 172C402 154 404 128 414 100Z'); disc(x, 414, 172, 15); disc(x, 414, 172, 6, W);
  } },

  // A soaring eagle, white head turned left, wings spread wide.
  { id: 'eagle', w: 470, h: 300, air: true, draw(x) {
    const wing = 'M262 96C310 60 390 30 466 40L440 70L462 84L426 100L446 120L404 128L418 150L368 150L372 172C330 168 290 150 268 130Z';
    for (const m of [1, -1]) { x.save(); x.translate(m < 0 ? 470 : 0, 0); x.scale(m, 1); fill(x, wing); gouge(x, [[286, 108], [350, 84], [420, 72]], 7); gouge(x, [[296, 132], [350, 116], [394, 112]], 6); x.restore(); }
    fill(x, 'M190 214L156 292C200 308 270 308 314 292L280 214Z');
    gouge(x, [[220, 228], [210, 262], [198, 288]], 6); gouge(x, [[248, 228], [248, 262], [250, 292]], 6); gouge(x, [[276, 228], [288, 262], [302, 288]], 6);
    fill(x, 'M196 88C196 66 274 66 274 88L292 210C292 238 262 256 235 268C208 256 178 238 178 210Z');
    both(x, 'M200 74C196 44 218 26 242 30C266 36 272 62 264 88L214 94Z', W, 9);
    { const bk = 'M212 46C186 34 152 46 138 76C136 94 148 108 166 104C166 92 174 84 188 82C198 84 208 78 212 70Z'; line(x, bk, 12, W); fill(x, bk); }
    gouge(x, [[198, 44], [226, 36], [256, 46]], 5, K); disc(x, 232, 56, 7);
  } },

  // A lighthouse on its rock, sending light out to sea.
  { id: 'lighthouse', w: 440, h: 400, draw(x) {
    fill(x, 'M205 123L440 40V210Z'); fill(x, 'M137 123L14 82V166Z');
    for (const [a, b] of [[[215, 123], [440, 100]], [[215, 123], [440, 150]]]) line(x, `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`, 10, W);
    line(x, 'M127 123L14 124', 9, W);
    fill(x, 'M120 400L143 150H197L220 400Z');
    fill(x, 'M135 236H205L208 276H132Z', W); fill(x, 'M127 322H213L216 362H124Z', W);
    fill(x, 'M108 148H232V170H108Z');
    both(x, 'M142 98H198V148H142Z', W, 8); disc(x, 170, 124, 14);
    fill(x, 'M132 100L170 54L208 100Z'); disc(x, 170, 48, 8);
    fill(x, 'M58 400C74 378 100 370 130 368H212C240 370 266 380 284 400Z');
    gouge(x, [[96, 396], [120, 384], [150, 380]], 5);
  } },

  // A camp lantern with its flame lit and rays of light.
  { id: 'lantern', w: 340, h: 380, draw(x) {
    line(x, 'M92 150C52 52 288 52 248 150', 11);
    fill(x, 'M86 152L106 112H234L254 152Z');
    fill(x, 'M104 114C104 76 236 76 236 114Z');
    both(x, 'M96 318C60 276 62 206 96 156H244C278 206 280 276 244 318Z', W, 10);
    fill(x, 'M170 196C190 222 206 240 204 266C202 286 188 294 170 294C152 294 138 286 136 266C134 240 152 224 170 196Z');
    fill(x, 'M170 252C180 262 186 270 184 280C182 286 176 288 170 288C164 288 158 286 156 280C154 270 162 262 170 252Z', W);
    fill(x, 'M74 316H266L252 380H88Z');
    for (const m of [1, -1]) { x.save(); x.translate(170, 0); x.scale(m, 1); x.translate(-170, 0);
      fill(x, 'M290 196L338 176L338 206Z'); fill(x, 'M290 252L338 244L338 278Z'); x.restore(); }
  } },

  // A Dutch windmill, sails turning.
  { id: 'windmill', w: 440, h: 420, draw(x) {
    fill(x, 'M142 420L168 188H272L298 420Z');
    fill(x, 'M158 188C158 130 282 130 282 188Z');
    fill(x, 'M192 420V368Q220 334 248 368V420Z', W); fill(x, 'M200 252Q220 226 240 252V290H200Z', W);
    gouge(x, [[156, 316], [172, 330], [176, 346]], 5); gouge(x, [[284, 316], [268, 330], [264, 346]], 5);
    x.save(); x.translate(220, 172); x.rotate(0.38);
    for (let i = 0; i < 4; i++) {
      x.save(); x.rotate(i * Math.PI / 2);
      line(x, 'M0 0V-168', 20, W); line(x, 'M0 0V-168', 10);
      both(x, 'M10 -62H64L58 -166H10Z', W, 8); line(x, 'M10 -114H61', 6);
      x.restore();
    }
    x.restore();
    disc(x, 220, 172, 22, W); disc(x, 220, 172, 15);
    fill(x, 'M110 420C128 404 168 400 220 400C272 400 312 404 330 420Z');
  } },

  // A parachute with the jumper swinging underneath.
  { id: 'parachute', w: 380, h: 440, air: true, draw(x) {
    const c = 'M16 156C16 70 96 10 190 10C284 10 364 70 364 156C340 126 308 128 288 156C268 126 236 126 190 156C144 126 112 126 92 156C72 128 40 126 16 156Z';
    fill(x, c);
    for (const d of ['M190 22C150 56 126 100 112 150', 'M190 22C230 56 254 100 268 150']) line(x, d, 9, W);
    line(x, 'M190 22V152', 9, W);
    gouge(x, [[74, 120], [70, 80], [104, 52]], 9); gouge(x, [[306, 120], [310, 80], [276, 52]], 9);
    for (const a of [26, 100, 190, 280, 354]) line(x, `M${a} 158L190 320`, 7);
    disc(x, 190, 350, 28);
    fill(x, 'M154 394C160 384 220 384 226 394L234 428H150Z');
    line(x, 'M162 402L180 330M218 402L200 330', 12);
    line(x, 'M172 428V440M208 428V440', 14);
  } },

  // A helicopter, nose right, rotor blurring.
  { id: 'helicopter', w: 470, h: 310, air: true, draw(x) {
    fill(x, 'M20 78C120 56 350 56 450 78C350 100 120 100 20 78Z'); fill(x, 'M214 84H252V112H214Z'); disc(x, 233, 78, 13);
    fill(x, 'M150 150C110 142 64 134 30 128L34 150C70 158 110 170 150 184Z');
    fill(x, 'M30 134L18 78L54 78L66 138Z');
    fill(x, 'M126 160C126 118 220 106 296 112C352 118 384 152 370 190C356 224 280 232 214 228C160 226 126 208 126 160Z');
    fill(x, 'M296 126C334 130 358 152 356 176H286Z', W);
    gouge(x, [[142, 196], [190, 208], [250, 206]], 6);
    line(x, 'M180 232L168 262M322 224L336 262M130 266H372', 10);
    fill(x, 'M48 58C58 84 58 112 48 138C38 112 38 84 48 58Z');
  } },

  // A rainbow in three solid bands, resting on two clouds.
  { id: 'rainbow', w: 440, h: 270, draw(x) {
    for (const [r, w2] of [[188, 40], [138, 34], [92, 28]]) { x.strokeStyle = K; x.lineWidth = w2; x.lineCap = 'butt'; x.beginPath(); x.arc(220, 240, r, Math.PI, 0); x.stroke(); }
    for (const d of ['M20 268C-4 268 -8 232 24 224C22 190 68 180 86 204C102 176 150 180 156 214C190 212 204 244 184 262C178 268 166 268 156 268Z', 'M420 268C444 268 448 232 416 224C418 190 372 180 354 204C338 176 290 180 284 214C250 212 236 244 256 262C262 268 274 268 284 268Z']) {
      fill(x, d, W); line(x, d, 20, W); fill(x, d);
    }
    gouge(x, [[50, 244], [90, 232], [126, 242]], 6); gouge(x, [[390, 244], [350, 232], [314, 242]], 6);
  } },

  // A shooting star racing off to the upper left.
  { id: 'shootingstar', w: 460, h: 300, air: true, draw(x) {
    fill(x, 'M24 40C150 30 270 70 330 112L312 160C240 110 130 78 24 40Z');
    fill(x, 'M10 142C130 124 232 142 296 172L286 204C210 168 110 156 10 142Z');
    fill(x, 'M60 252C150 214 236 212 290 232L278 262C224 246 150 252 60 252Z');
    x.save(); x.translate(350, 176); x.rotate(0.3);
    const pts = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? 48 : 118; pts.push([Math.cos(a) * q, Math.sin(a) * q]); }
    const d = 'M' + pts.map(p => p.join(' ')).join('L') + 'Z';
    fill(x, d, W); line(x, d, 14);
    for (let i = 0; i < 5; i++) { const t = pts[i * 2], n = pts[(i * 2 + 1) % 10]; fill(x, `M${t[0]} ${t[1]}L${n[0]} ${n[1]}L0 0Z`); }
    x.restore();
    sparkle(x, 410, 36, 24); sparkle(x, 188, 18, 15);
  } },

];
