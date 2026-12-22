'use strict';
// T&T (3rd to 6th grade): space and bold adventure. Twelve solid pictures, none with the same outline.
const { Path2D, fill, line, both, disc, ring, sparkle, star, gouge, K, W } = require('./kit');

module.exports = [
  // A rocket lifting off at a slant, with stars.
  { id: 'rocket', w: 360, h: 330, air: true, draw(x) {
    x.save(); x.translate(168, 160); x.rotate(.5);
    fill(x, 'M0 -158C46 -118 58 -62 52 -6L46 60H-46L-52 -6C-58 -62 -46 -118 0 -158Z');
    fill(x, 'M-50 -4C-84 18 -92 52 -86 92L-40 62ZM50 -4C84 18 92 52 86 92L40 62Z');
    line(x, 'M-52 -4L-44 62M52 -4L44 62', 8, W);
    line(x, 'M-41 -86Q0 -70 41 -86', 9, W);
    disc(x, 0, -28, 25, W); disc(x, 0, -28, 14);
    fill(x, 'M-34 74H34C36 104 18 118 0 160C-18 118 -36 104 -34 74Z'); fill(x, 'M-13 74H13C14 90 8 98 0 114C-8 98 -14 90 -13 74Z', W);
    x.restore();
    sparkle(x, 318, 170, 28); sparkle(x, 262, 272, 19); sparkle(x, 72, 60, 20);
  } },

  // A satellite: body, two solar wings, a dish, and radio waves.
  { id: 'satellite', w: 450, h: 330, air: true, draw(x) {
    x.save(); x.translate(200, 205); x.rotate(-0.4);
    line(x, 'M-60 0H-100M60 0H100', 14);
    for (const m of [1, -1]) { x.save(); x.scale(m, 1);
      fill(x, 'M96 -52H196V52H96Z'); line(x, 'M146 -52V52M96 0H196', 8, W); x.restore(); }
    fill(x, 'M-52 -48H52Q64 -48 64 -36V36Q64 48 52 48H-52Q-64 48 -64 36V-36Q-64 -48 -52 -48Z');
    disc(x, 0, 0, 22, W); disc(x, 0, 0, 11);
    line(x, 'M0 -48V-72', 12);
    fill(x, 'M-56 -112C-40 -64 40 -64 56 -112C34 -92 -34 -92 -56 -112Z'); disc(x, 0, -98, 9);
    x.restore();
    for (const r of [64, 104]) { x.strokeStyle = K; x.lineWidth = 11; x.lineCap = 'round'; x.beginPath(); x.arc(238, 120, r, -1.25, -0.15); x.stroke(); }
    sparkle(x, 50, 80, 20);
  } },

  // A telescope on its tripod, pointed at the sky.
  { id: 'telescope', w: 400, h: 400, draw(x) {
    line(x, 'M160 222L62 394M160 222L262 394M160 222L172 394', 17);
    x.save(); x.translate(150, 200); x.rotate(-0.62);
    fill(x, 'M-46 -14H0V14H-46Z'); fill(x, 'M0 -32H190L200 -26V26L190 32H0Z');
    fill(x, 'M190 -44L252 -58V58L190 44Z');
    line(x, 'M60 -32V32M120 -32V32', 8, W); line(x, 'M228 -50V50', 8, W);
    x.restore();
    disc(x, 150, 200, 24); disc(x, 150, 200, 10, W);
    sparkle(x, 60, 70, 28); sparkle(x, 340, 330, 20); sparkle(x, 90, 200, 14);
  } },

  // A moon rover with a camera mast, a dish, an arm, and a solar panel.
  { id: 'rover', w: 460, h: 310, draw(x) {
    line(x, 'M136 160L124 78', 10); fill(x, 'M92 26C104 66 148 66 160 26C140 42 112 42 92 26Z');
    line(x, 'M290 160V92', 11); fill(x, 'M260 40H334Q346 40 346 52V80Q346 92 334 92H260Z'); disc(x, 320, 66, 13, W);
    fill(x, 'M166 156L232 104H312L296 158Z'); line(x, 'M236 150L262 112', 7, W);
    fill(x, 'M80 160H372Q392 160 392 180V212H60V180Q60 160 80 160Z');
    line(x, 'M388 184L430 196L446 238', 11); fill(x, 'M432 232L452 232L452 252L442 258L432 250Z');
    gouge(x, [[96, 192], [200, 186], [330, 192]], 6);
    for (const cx of [104, 346]) {
      disc(x, cx, 250, 58, W); disc(x, cx, 250, 50); disc(x, cx, 250, 22, W); disc(x, cx, 250, 10);
      for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + 0.3; gouge(x, [[cx + Math.cos(a) * 31, 250 + Math.sin(a) * 31], [cx + Math.cos(a) * 39, 250 + Math.sin(a) * 39], [cx + Math.cos(a) * 47, 250 + Math.sin(a) * 47]], 6); }
    }
  } },

  // A ringed planet with a small moon.
  { id: 'planet', w: 420, h: 330, air: true, draw(x) {
    const ell = (a, b) => { x.beginPath(); x.ellipse(0, 0, 188, 50, 0, a, b); };
    x.save(); x.translate(210, 165); x.rotate(-0.32);
    x.strokeStyle = K; x.lineWidth = 24; ell(0, 7); x.stroke();
    disc(x, 0, 0, 114, W); disc(x, 0, 0, 102);
    x.save(); x.beginPath(); x.arc(0, 0, 102, 0, 7); x.clip();
    gouge(x, [[-110, -44], [0, -70], [110, -44]], 11); gouge(x, [[-110, 58], [0, 36], [110, 58]], 11);
    x.restore();
    x.save(); x.beginPath(); x.arc(0, 0, 118, 0, 7); x.clip();
    x.strokeStyle = W; x.lineWidth = 44; ell(0, Math.PI); x.stroke(); x.restore();
    x.strokeStyle = K; x.lineWidth = 24; ell(0, Math.PI); x.stroke();
    x.restore();
    disc(x, 352, 290, 22); sparkle(x, 62, 62, 24); sparkle(x, 66, 280, 20); sparkle(x, 360, 50, 14);
  } },

  // An astronaut helmet with the stars in the visor.
  { id: 'helmet', w: 340, h: 360, draw(x) {
    fill(x, 'M60 312C46 296 44 270 52 250H288C296 270 294 296 280 312C250 340 90 340 60 312Z');
    disc(x, 170, 160, 150);
    both(x, 'M64 134C64 96 100 76 170 76C240 76 276 96 276 134V176C276 222 240 246 170 246C100 246 64 222 64 176Z', W, 0.1);
    x.save(); x.clip(new Path2D('M64 134C64 96 100 76 170 76C240 76 276 96 276 134V176C276 222 240 246 170 246C100 246 64 222 64 176Z'));
    sparkle(x, 222, 130, 34); sparkle(x, 128, 190, 20); disc(x, 108, 118, 9);
    fill(x, 'M40 250C100 210 200 214 300 244V260H40Z');
    x.restore();
    line(x, 'M60 252H280', 11, W);
    line(x, 'M242 52C270 74 286 100 288 122', 11, W);
    line(x, 'M250 14V-2', 1, W);
    disc(x, 36, 160, 22, W); disc(x, 36, 160, 10);
  } },

  // A friendly robot waving.
  { id: 'robot', w: 330, h: 400, draw(x) {
    line(x, 'M165 44V12', 10); disc(x, 165, 12, 13);
    fill(x, 'M64 82Q64 44 102 44H228Q266 44 266 82V150Q266 186 228 186H102Q64 186 64 150Z');
    disc(x, 124, 108, 24, W); disc(x, 128, 110, 11); disc(x, 206, 108, 24, W); disc(x, 202, 110, 11);
    line(x, 'M118 156H212', 12, W); line(x, 'M148 150V162M165 150V162M182 150V162', 6);
    fill(x, 'M142 186H188V204H142Z');
    fill(x, 'M84 204H246Q262 204 262 220V318Q262 334 246 334H84Q68 334 68 318V220Q68 204 84 204Z');
    disc(x, 165, 262, 30, W); disc(x, 165, 262, 14); gouge(x, [[92, 306], [165, 296], [238, 306]], 6);
    line(x, 'M72 232C34 236 18 214 22 176', 24); disc(x, 22, 164, 20);
    line(x, 'M258 232C292 250 298 290 292 324', 24); disc(x, 292, 330, 20);
    fill(x, 'M96 334H146V384H84Z'); fill(x, 'M184 334H234L246 384H184Z');
    fill(x, 'M62 384H152Q160 384 160 392V400H62Q54 400 54 392Q54 384 62 384Z'); fill(x, 'M178 384H268Q276 384 276 392Q276 400 268 400H178Z');
  } },

  // A basketball hoop on its pole, ball on the floor.
  { id: 'hoop', w: 450, h: 400, draw(x) {
    line(x, 'M410 150V380', 20);
    fill(x, 'M370 380H450V400H370Z');
    both(x, 'M240 20H400Q410 20 410 30V160Q410 170 400 170H240Q230 170 230 160V30Q230 20 240 20Z', W, 11);
    line(x, 'M296 76H354V128H296Z', 9);
    both(x, 'M214 190L238 292H320L344 190Z', W, 8);
    line(x, 'M232 190L266 292M268 190L284 292M304 190L302 292M340 190L322 292M222 226H336M228 258H330', 6);
    line(x, 'M200 186H358', 13);
    disc(x, 108, 332, 68);
    line(x, 'M108 264V400M40 332H176', 8, W);
    line(x, 'M62 284C92 316 92 348 62 380M154 284C124 316 124 348 154 380', 8, W);
    sparkle(x, 90, 80, 24);
  } },

  // A skateboard popping a trick, with stars.
  { id: 'skateboard', w: 470, h: 290, air: true, draw(x) {
    x.save(); x.translate(235, 140); x.rotate(-0.1); x.translate(-235, -140);
    fill(x, 'M20 62C28 106 62 144 110 144H360C408 144 442 106 450 62C440 54 428 58 420 74C406 104 384 112 352 112H118C86 112 64 104 50 74C42 58 30 54 20 62Z');
    gouge(x, [[110, 128], [235, 132], [360, 128]], 5);
    fill(x, 'M110 144L176 144L170 182H116Z'); fill(x, 'M300 144H366L356 182H310Z');
    for (const cx of [132, 346]) { disc(x, cx, 216, 40); disc(x, cx, 216, 17, W); disc(x, cx, 216, 7); }
    x.restore();
    sparkle(x, 48, 50, 22); sparkle(x, 420, 250, 18);
  } },

  // A mountain bike: fat tyres, strong frame.
  { id: 'bike', w: 470, h: 300, draw(x) {
    for (const cx of [96, 376]) { ring(x, cx, 214, 72, 20, null); disc(x, cx, 214, 12); }
    line(x, 'M96 214L220 226L196 106L96 214M196 106L326 112L220 226M326 112L304 98', 13);
    line(x, 'M326 112L376 214', 13);
    line(x, 'M326 112L350 84H382', 12);
    fill(x, 'M154 84H240Q248 84 246 96Q244 104 232 104H160Q150 102 154 84Z');
    disc(x, 220, 226, 30, W); ring(x, 220, 226, 24, 12, null);
    line(x, 'M196 276L244 176', 11); fill(x, 'M178 270H214V284H178Z'); fill(x, 'M230 168H262V182H230Z');
  } },

  // A jet from above, banking, with a trail of speed.
  { id: 'jet', w: 470, h: 280, air: true, draw(x) {
    gouge(x, [[6, 96], [90, 96], [170, 100]], 16, K); gouge(x, [[26, 138], [90, 138], [150, 138]], 16, K); gouge(x, [[6, 180], [90, 180], [170, 176]], 16, K);
    x.save(); x.translate(300, 130); x.rotate(-0.3);
    fill(x, 'M-130 0C-60 -26 80 -24 150 0C80 24 -60 26 -130 0Z');
    fill(x, 'M10 -14L-70 -112L-104 -110L-64 -10Z'); fill(x, 'M10 14L-70 112L-104 110L-64 10Z');
    fill(x, 'M-96 -8L-136 -48L-156 -46L-132 -6Z'); fill(x, 'M-96 8L-136 48L-156 46L-132 6Z');
    fill(x, 'M60 -10C86 -14 104 -8 112 0C104 8 86 14 60 10Z', W);
    x.restore();
  } },

  // A submarine with its periscope up.
  { id: 'submarine', w: 470, h: 280, air: true, draw(x) {
    line(x, 'M276 70V22H326', 12); fill(x, 'M318 10H336V36H318Z');
    fill(x, 'M194 110V84Q194 66 212 66H292Q310 66 310 84V110Z');
    fill(x, 'M74 168C74 120 120 108 168 108H350C416 108 452 138 452 172C452 206 416 232 350 232H168C118 232 74 218 74 168Z');
    fill(x, 'M110 126L80 80H116L144 112Z');
    fill(x, 'M50 116C64 128 66 150 52 164C38 152 38 128 50 116ZM50 168C64 182 66 204 52 218C38 206 38 182 50 168Z'); disc(x, 66, 166, 12);
    for (const cx of [196, 262, 328]) { disc(x, cx, 170, 21, W); disc(x, cx, 170, 11); }
    gouge(x, [[110, 200], [150, 208], [196, 204]], 5);
    ring(x, 410, 70, 14, 7); ring(x, 436, 36, 10, 7);
  } },

];
