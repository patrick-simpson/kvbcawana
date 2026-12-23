// @ts-check
// Big paper at six o'clock (owner 2026-12-23, move 4 of docs/rules/joy.md): as
// the last club mark lands on the grand welcome, twelve big pieces of paper in
// the six club colours leave each bottom corner, turn over at the top and
// flutter down the two side columns, and WELCOME hops as they go by. Everything
// on this page is a number the owner saw in the demo and liked: another seed,
// count or size makes another picture, so look at real frames again first
// (a half circle over a strip is a mushroom).
//
// Pure numbers and strings; components/BigPaper.jsx puts them on the wall.

import { CURVE, asWaapi, flutter, track } from '../../../../shared/joy.js';
import { CLUB_ORDER, KIT_CLUBS } from './kit.js';
import { windowsForDate } from './schedule.js';

/** WELCOME sinks this long before the paper leaves (ms). */
export const WIND_UP = 180;

const PAPER = { seed: 11, count: 12, columns: /** @type {Array<[number, number]>} */ ([[0, 24.6], [75.4, 100]]), colors: CLUB_ORDER.length };

/** @type {Array<(n: number) => { w: number, h: number, round: string }>} a square, a strip, a half circle; n is its size in px */
const SHAPES = [
  (n) => ({ w: n, h: n, round: '0' }),
  (n) => ({ w: n * 0.52, h: n * 1.45, round: '0' }),
  (n) => ({ w: n * 1.25, h: n * 0.625, round: `${n}px ${n}px 0 0` }),
];

const round2 = (/** @type {number} */ n) => Math.round(n * 100) / 100;
const px = (/** @type {number} */ n) => `${round2(n)}px`;

/**
 * @typedef {{ style: Record<string, string>, round: string, front: string, back: string,
 *   move: ReturnType<typeof asWaapi>, face: ReturnType<typeof asWaapi>, other: ReturnType<typeof asWaapi> }} Sheet
 * @typedef {{ size: string, u: number, ms: number, sheets: Sheet[] }} Stack
 */

/** @type {Stack | null} the last stack cut, ready for its evening */
let ready = null;

/**
 * The 24 sheets for a wall `width` x `height` px whose unit is `u` px, every
 * path written out. That takes a slow computer a tenth of a second, so the
 * countdown cuts them ahead (CountdownView) and the welcome finds them ready.
 * @param {{ width: number, height: number, u: number, up?: boolean }} wall `up`: Backwards Night, the paper falls up
 * @returns {Stack}
 */
export function cutPaper({ width, height, u, up = false }) {
  const size = `${round2(width)}x${round2(height)} ${round2(u)} ${up}`;
  if (ready?.size === size) return ready;
  const edge = (width - 100 * u) / 2; // a wall wider than 16:9: the columns keep to the frame
  const unit = (/** @type {number} */ n) => px(n * u);
  let ms = 0;
  const sheets = flutter({ ...PAPER, height: height / u }).map((p) => {
    const { w, h, round } = SHAPES[p.shape](p.size * u);
    const club = KIT_CLUBS[CLUB_ORDER[p.color]];
    // Only the way it goes is turned over on Backwards Night, never the paper: a half circle still hangs as it should.
    const move = up ? { ...p.move, y: p.move.y?.map(([at, v, c]) => /** @type {[number, number, any]} */ ([at, -v, c])) } : p.move;
    const under = up ? -p.size * u : height + p.size * u;
    ms = Math.max(ms, p.move.dur);
    return {
      style: { left: px(edge + p.x * u - w / 2), top: px(under - h / 2), width: px(w), height: px(h) },
      round,
      front: club.primary,
      back: club.deep,
      move: asWaapi(move, unit, { at: WIND_UP, far: 0.5 }),
      face: asWaapi(p.front, unit, { at: WIND_UP, far: 0.5 }),
      other: asWaapi(p.back, unit, { at: WIND_UP, far: 0.5 }),
    };
  });
  ready = { size, u, ms: WIND_UP + ms, sheets };
  return ready;
}

/**
 * The wall round a view's `.pj-frame`, as cutPaper asks for it. Null where it
 * cannot be measured: then there is no paper, and the welcome is finished as it is.
 * @param {HTMLElement | null | undefined} frame
 */
export function wallAround(frame) {
  const wall = frame?.offsetParent;
  if (!frame || !wall) return null;
  const { clientWidth: width, clientHeight: height } = wall;
  const u = parseFloat(getComputedStyle(frame).width) / 100; // the frame is 100u wide, and this is exact
  return u > 0 && width > 0 && height > 0 ? { width, height, u } : null;
}

/**
 * Letter `i` of WELCOME: sinks and squashes for the wind-up, and hops as the
 * paper goes by, one letter after another. Lengths in u.
 * @param {number} i
 */
export function letterHop(i) {
  const at = 230 + i * 62;
  return track({
    y: [[0, 0], [150, 0.4, CURVE.sway], [at, 0.4], [at + 190, -0.9, CURVE.rise], [at + 400, 0, CURVE.fall]],
    scaleY: [[0, 1], [150, 0.93, CURVE.sway], [at, 0.93], [at + 70, 1.05, CURVE.rise], [at + 200, 1, CURVE.sway], [at + 400, 1.03, CURVE.fall], [at + 455, 0.9, CURVE.rise], [at + 640, 1.015, CURVE.sway], [at + 820, 1, CURVE.sway]],
    scaleX: [[0, 1], [150, 1.03, CURVE.sway], [at, 1.03], [at + 70, 0.98, CURVE.rise], [at + 200, 1, CURVE.sway], [at + 400, 0.99, CURVE.fall], [at + 455, 1.04, CURVE.rise], [at + 640, 0.995, CURVE.sway], [at + 820, 1, CURVE.sway]],
  });
}

/** Up to this long before the ceremony it is somebody trying the slides out (minutes). */
const TRYING_OUT = 15;
/**
 * Whether `now` is the night's own welcome. Any other time somebody is trying
 * the slides out: the paper comes every time they do, and the night still has
 * its own.
 * @param {Date} now @param {import('../types.js').ScheduleConfig} [cfg]
 */
export function isTonight(now, cfg) {
  const opening = windowsForDate(now, cfg)?.find((w) => w.kind === 'slideshow' && w.deck === 'opening');
  return opening !== undefined && now.getHours() * 60 + now.getMinutes() >= opening.startMin - TRYING_OUT;
}
