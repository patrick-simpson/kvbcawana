// @ts-check
// The joyful moves (owner 2026-12-23: "I like all eight of the moves you
// suggested"): toss, push up, tip, shove, follow, roll and the big paper, one
// copy for every Awana screen, and the director that lets one thing play at a
// time. What each move does on which screen, the owner's words and the calm
// lists: docs/rules/joy.md.
//
// Pure numbers and pure functions, and it imports NOTHING, on purpose: the
// lobby and the projector bundle it, while the classroom, Journey and the
// check-in desk load it as it is (scripts/family-assets.mjs copies it beside
// their other modules; motion.js needs a bundler for tokens.json, and squish.js
// is the lobby's own). So the kit's curves and times and the squish's spring
// are written out here, and joy.test.js pins them to shared/brand/tokens.json
// and lobby/src/lib/squish.js.
//
// A TRACK is plain numbers, no CSS:
//   { dur, x?, y?, rotate?, scaleX?, scaleY?, opacity? }
// and each of those is a list of keys [ms, value, curve]. The curve belongs to
// the part that ENDS at that key. Each value has its own keys, so a letter can
// still be ringing down (scaleY) after it has stopped falling (y). x and y are
// in the caller's own unit (usually u, 1% of the screen's width).
//
// The rules every track keeps (each has a test):
//   - its last keys are the thing at rest: 0, 0, 0, 1, 1, 1;
//   - waiting is a held first key (after()), never a delay;
//   - only transform and opacity come out of the two adapters;
//   - random numbers come from a seed, never Math.random();
//   - a thing that is squashed is on the ground for as long as it is squashed.

/** @typedef {number[] | 'linear'} Curve */
/** @typedef {Array<[number, number] | [number, number, Curve]>} Keys */
/** @typedef {{ dur: number, x?: Keys, y?: Keys, rotate?: Keys, scaleX?: Keys, scaleY?: Keys, opacity?: Keys }} Track */
/** @typedef {{ at: number, track: Track }} Placed a track and when it starts */

/* ── Numbers ─────────────────────────────────────────────────────── */

export const CURVE = Object.freeze({
  /** A true throw: exactly the first half of a parabola... */
  rise: [0.333, 0.667, 0.667, 1],
  /** ...and exactly the second half. */
  fall: [0.333, 0, 0.667, 0.333],
  /** The kit's own four (tokens.json). */
  settle: [0.16, 1, 0.3, 1],
  pop: [0.34, 1.56, 0.64, 1],
  wipe: [0.76, 0, 0.24, 1],
  exit: [0.7, 0, 0.84, 0],
  /** Quick in, hard stop: the shove only. */
  skid: [0.1, 0.8, 0.2, 1],
  /** Easing in and out between two poses. */
  sway: [0.45, 0, 0.55, 1],
  /** Leaving a pose slowly: a wind-up. */
  gather: [0.4, 0, 0.7, 0.6],
});
/** Milliseconds: the kit's own (tokens.json). */
export const MS = Object.freeze({ beat: 100, exit: 280, pop: 460, settle: 520, stinger: 560, wipe: 640 });
/** The moves' own times, as the owner approved them. */
export const TIME = Object.freeze({
  /** Falls a little faster than it rises. */
  toss: Object.freeze({ dip: 180, rise: 300, hang: 80, fall: 260 }),
  pushUp: Object.freeze({ rise: 230, fall: 120 }),
  /** Between two letters of a name being built: at 70 a four year old could not tell them apart. */
  letterGap: 115,
  /** A number turning over... */
  tip: 850,
  /** ...on every tenth child it turns again, this long after it began... */
  tenth: 950,
  /** ...and one screen never starts two turns closer together than this. */
  tipEvery: 2000,
  /** In from the edge of the screen, pressed together, and the last bit side by side. */
  shove: Object.freeze({ run: 330, press: 150, push: 180 }),
  /** The whole way, and its last stretch. */
  follow: Object.freeze({ ms: 640, last: 175 }),
});
/** How deep a landing squashes (the same as squish.js: name .07, chip .08, text .06). */
export const DEPTH = Object.freeze({ name: 0.07, chip: 0.08, text: 0.06 });
/** Jelly UI's scale spring, the one behind every squish on the lobby. */
export const SPRING = Object.freeze({ stiffness: 260, damping: 17, mass: 1 });
const OMEGA = Math.sqrt(SPRING.stiffness / SPRING.mass);
const ZETA = SPRING.damping / (2 * Math.sqrt(SPRING.stiffness * SPRING.mass));
/** Milliseconds between the spring's extremes (about 229). */
export const HALF_PERIOD = (Math.PI / (OMEGA * Math.sqrt(1 - ZETA * ZETA))) * 1000;
/** How much of each swing the next one keeps, the other way (about 14%). */
export const OVERSHOOT = Math.exp((-ZETA * OMEGA * HALF_PERIOD) / 1000);
/** A wobble smaller than this is rest. */
const REST = 0.004;
/** The share of a squash the width answers with (neighbouring letters never touch). */
export const BULGE = 0.5;

/* ── Reading and joining tracks ──────────────────────────────────── */

/** @type {Map<string, (p: number) => number>} */
const solved = new Map();
/** A cubic-bezier as a function of 0..1. @param {Curve | undefined} c @returns {(p: number) => number} */
export function curve(c) {
  if (!c || c === 'linear') return (p) => p;
  const id = c.join();
  const known = solved.get(id);
  if (known) return known;
  const [x1, y1, x2, y2] = c;
  const at = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ t) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
  const f = (/** @type {number} */ p) => {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    let lo = 0;
    let hi = 1;
    let t = p;
    for (let i = 0; i < 24; i += 1) {
      const x = at(x1, x2, t);
      if (Math.abs(x - p) < 1e-6) break;
      if (x < p) lo = t; else hi = t;
      t = (lo + hi) / 2;
    }
    return at(y1, y2, t);
  };
  solved.set(id, f);
  return f;
}

const REST_OF = Object.freeze({ x: 0, y: 0, rotate: 0, scaleX: 1, scaleY: 1, opacity: 1 });
const VALUES = /** @type {Array<keyof typeof REST_OF>} */ (Object.keys(REST_OF));

/** One value at `ms`. @param {Keys | undefined} keys @param {number} ms @param {number} rest */
function valueAt(keys, ms, rest) {
  if (!keys || !keys.length) return rest;
  if (ms <= keys[0][0]) return keys[0][1];
  const end = keys[keys.length - 1];
  if (ms > end[0]) return end[1];
  // The first key at or after `ms`, found by halving: some tracks have hundreds of keys.
  let lo = 1;
  let hi = keys.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (keys[mid][0] >= ms) hi = mid; else lo = mid + 1;
  }
  const [t, v, c] = keys[lo];
  const [t0, v0] = keys[lo - 1];
  return t === t0 ? v : v0 + (v - v0) * curve(c)((ms - t0) / (t - t0));
}
/** Every value of a track at `ms`. @param {Track} t @param {number} ms */
export function sample(t, ms) {
  const out = /** @type {Record<keyof typeof REST_OF, number>} */ ({});
  for (const k of VALUES) out[k] = valueAt(t[k], ms, REST_OF[k]);
  return out;
}
const lastMs = (/** @type {Keys} */ keys) => keys[keys.length - 1][0];
/** Closes a set of keys into a track as long as its longest value. @param {Omit<Track, 'dur'>} keys @returns {Track} */
export function track(keys) {
  const ends = [];
  for (const k of VALUES) {
    const list = keys[k];
    if (list) ends.push(lastMs(list));
  }
  return { ...keys, dur: Math.max(...ends) };
}
/** Holds the first pose for `ms`, then plays. A held key, never a delay. @param {number} ms @param {Track} t @returns {Track} */
export function after(ms, t) {
  if (!(ms > 0)) return t;
  /** @type {any} */
  const out = { dur: t.dur + ms };
  for (const k of VALUES) {
    const keys = t[k];
    if (!keys) continue;
    const moved = keys.map(([at, v, c]) => [at + ms, v, c]);
    out[k] = [[0, moved[0][1]], ...moved];
  }
  return out;
}
/**
 * Several tracks on one thing at once: a letter that is still ringing from its
 * landing can be bumped by the next one without its ringing being cut off.
 * Places and turns add up, sizes multiply. Before its own start a track counts
 * for nothing, except the first one, whose first pose is where the thing waits.
 * @param {Placed[]} list @returns {Placed}
 */
export function together(list) {
  const sorted = [...list].sort((p, q) => p.at - q.at);
  const at = sorted[0].at;
  if (sorted.length === 1) return sorted[0];
  const end = Math.max(...sorted.map((p) => p.at + p.track.dur)) - at;
  /** @type {any} */
  const out = { dur: end };
  for (const k of VALUES) {
    if (!sorted.some((p) => p.track[k])) continue;
    const grows = REST_OF[k] === 1;
    const keys = [];
    for (let ms = 0; ; ms = Math.min(end, ms + 1000 / 60)) {
      /** @type {number} */
      let v = REST_OF[k];
      sorted.forEach((p, i) => {
        const own = at + ms - p.at;
        const w = own < 0 && i > 0 ? REST_OF[k] : valueAt(p.track[k], own, REST_OF[k]);
        v = grows ? v * w : v + w;
      });
      keys.push([ms, v, 'linear']);
      if (ms >= end) break;
    }
    out[k] = keys;
  }
  return { at, track: out };
}
/** Tracks one after another that say where the thing IS (not how far from rest). @param {Placed[]} list @returns {Placed} */
export function chain(list) {
  const at = list[0].at;
  /** @type {any} */
  const out = { dur: Math.max(...list.map((p) => p.at + p.track.dur)) - at };
  for (const { at: from, track: t } of list) {
    for (const k of VALUES) {
      const keys = t[k];
      if (keys) out[k] = [...(out[k] || []), ...keys.map(([ms, v, c]) => [ms + from - at, v, c])];
    }
  }
  return { at, track: out };
}

/* ── The landing every move shares ───────────────────────────────── */

/** The spring's extremes after an impact, as [ms, squash]. @param {number} depth */
export function springPeaks(depth) {
  /** @type {Array<[number, number]>} */
  const peaks = [];
  for (let n = 0; ; n += 1) {
    const v = depth * (-OVERSHOOT) ** n;
    if (Math.abs(v) < REST) {
      peaks.push([n * HALF_PERIOD, 0]);
      return peaks;
    }
    peaks.push([n * HALF_PERIOD, v]);
  }
}
/** scaleX and scaleY for a squash `depth` deep, deepest 50 ms after the touch at `hit`. */
function landing(/** @type {number} */ hit, /** @type {number} */ depth) {
  /** @type {Keys} */
  const sy = [];
  /** @type {Keys} */
  const sx = [];
  springPeaks(depth).forEach(([t, v], n) => {
    const c = n === 0 ? CURVE.rise : CURVE.sway;
    sy.push([hit + 50 + t, 1 - v, c]);
    sx.push([hit + 50 + t, 1 + v * BULGE, c]);
  });
  return { sy, sx };
}

/* ── Toss: wind up, up, hang, caught ─────────────────────────────── */

/**
 * @param {{ up: number, over?: number, dip?: number, tilt?: number, depth?: number, stretch?: number,
 *   rebound?: number, rise?: number, hang?: number, fall?: number }} o
 *   `up` how high; `over` how far along (0 = straight up and down; else the piece ENDS there: the caller draws it
 *   at its new place and gives `over` as the way it came); `dip` how far it sinks first; `tilt` its lean at the top;
 *   `rebound` a second small hop, as a share of `up`. No dip and no depth = no wind-up.
 * @returns {Track}
 */
export function toss({
  up, over = 0, dip = 0, tilt = 0, depth = DEPTH.name, stretch = 0.05, rebound = 0,
  rise = TIME.toss.rise, hang = TIME.toss.hang, fall = TIME.toss.fall,
}) {
  const go = dip || depth ? TIME.toss.dip : 0;
  const top = go + rise;
  const letGo = top + hang;
  const hit = letGo + fall;
  /** @type {Keys} */
  const y = [[0, 0]];
  /** @type {Keys} */
  const sy = [[0, 1]];
  /** @type {Keys} */
  const sx = [[0, 1]];
  if (go) {
    // The wind-up: down and squashed, held for a blink, then gone.
    y.push([go * 0.72, dip, CURVE.sway], [go, dip]);
    sy.push([go * 0.72, 1 - depth, CURVE.sway], [go, 1 - depth]);
    sx.push([go * 0.72, 1 + depth * BULGE, CURVE.sway], [go, 1 + depth * BULGE]);
  }
  y.push([top, -up, CURVE.rise]);
  if (hang) y.push([letGo, -up]);
  y.push([hit, 0, CURVE.fall]);
  // Long on the way up, itself again at the top, long on the way down.
  sy.push([go + rise * 0.22, 1 + stretch, CURVE.rise], [top, 1, CURVE.sway], [letGo + fall * 0.35, 1, 'linear'], [hit, 1 + stretch, CURVE.fall]);
  sx.push([go + rise * 0.22, 1 - stretch * BULGE, CURVE.rise], [top, 1, CURVE.sway], [letGo + fall * 0.35, 1, 'linear'], [hit, 1 - stretch * BULGE, CURVE.fall]);
  if (rebound > 0) {
    // Caught, a small hop, and caught again.
    const hop = Math.max(70, fall * Math.sqrt(rebound));
    const squeeze = 56;
    const again = hit + squeeze * 2;
    sy.push([hit + squeeze, 1 - depth, CURVE.rise], [again + hop * 0.4, 1 + depth * 0.25, CURVE.sway]);
    sx.push([hit + squeeze, 1 + depth * BULGE, CURVE.rise], [again + hop * 0.4, 1 - depth * 0.12, CURVE.sway]);
    y.push([again - squeeze * 0.4, 0], [again + hop, -up * rebound, CURVE.rise], [again + hop * 2, 0, CURVE.fall]);
    const end = again + hop * 2;
    const soft = landing(end, depth * 0.45);
    sy.push([end, 1, CURVE.sway], ...soft.sy);
    sx.push([end, 1, CURVE.sway], ...soft.sx);
  } else {
    const l = landing(hit, depth);
    sy.push(...l.sy);
    sx.push(...l.sx);
  }
  /** @type {Omit<Track, 'dur'>} */
  const keys = { y, scaleY: sy, scaleX: sx };
  if (over) keys.x = [[0, -over], [go, -over], [hit, 0, 'linear']];
  if (tilt) keys.rotate = [[0, 0], [go, 0], [top + hang * 0.5, tilt, CURVE.rise], [hit, 0, CURVE.sway]];
  return track(keys);
}

/* ── Push up: up from behind an edge, and onto it ────────────────── */

/**
 * Pushed up from behind an edge below it, a little past its line, and down onto
 * it. For a place with words over it, where nothing may fall past them.
 * @param {{ from: number, over?: number, rise?: number, fall?: number, depth?: number, stretch?: number }} o
 *   `from` how far below it starts; `over` how far past its line it goes
 * @returns {Track}
 */
export function pushUp({ from, over = 0.7, rise = TIME.pushUp.rise, fall = TIME.pushUp.fall, depth = DEPTH.name, stretch = 0.08 }) {
  const hit = rise + fall;
  const l = landing(hit, depth);
  return track({
    y: [[0, from], [rise, -over, CURVE.rise], [hit, 0, CURVE.fall]],
    scaleY: [[0, 1], [rise * 0.35, 1 + stretch, CURVE.rise], [rise, 1, CURVE.sway], [hit, 1 + stretch * 0.4, CURVE.fall], ...l.sy],
    scaleX: [[0, 1], [rise * 0.35, 1 - stretch * BULGE, CURVE.rise], [rise, 1, CURVE.sway], [hit, 1 - stretch * 0.4 * BULGE, CURVE.fall], ...l.sx],
    opacity: [[0, 0], [1, 1], [hit, 1]],
  });
}
/** What a neighbour does when something lands beside it: one small hop. @param {number} up @param {number} [ms] @returns {Track} */
export function nudge(up, ms = 90) {
  return track({ y: [[0, 0], [ms, -up, CURVE.rise], [ms * 2, 0, CURVE.fall]] });
}

/* ── Tip: a number turns over like a wooden block ────────────────── */

/** Every tenth child. @param {number} n */
export const isTenth = (n) => n > 0 && n % 10 === 0;
/** How long the turn to `n` takes, plate and all. @param {number} n */
export const tipMs = (n) => (isTenth(n) ? TIME.tenth + TIME.tip : TIME.tip);

/**
 * The angle of the turn, ms by ms: a press, the turn, 6 degrees past, and back.
 * Every tenth child (`extraTurn`) the number tips once like any other and stands
 * long enough to be read. Then, TIME.tenth after it began, all its digits roll
 * round once more, together. `lag` is how much later than the first digit this
 * one started, so that the second roll finds them side by side.
 * @returns {Keys}
 */
function tipAngle(extraTurn = false, lag = 0) {
  const turn = [0.5, 0, 0.3, 1];
  /** @type {Keys} */
  const once = [[0, 0], [100, 0], [470, 96, turn], [590, 88, CURVE.sway], [690, 90, CURVE.sway]];
  if (!extraTurn) return once;
  const again = TIME.tenth - lag;
  return [...once, [again, 90], [again + 400, 188, turn], [again + 530, 177, CURVE.sway], [again + 640, 180, CURVE.sway]];
}
/**
 * One track for each face of each digit that changes. `h` is the height of a
 * digit's cell. A face at angle a stands cos(a) tall and rides up by half of
 * what it lost; the one coming up from below is the other way round. `dark` and
 * `light` shade the two faces (on a white plate shade only the digit itself, by
 * its opacity). Drawn flat, so it works on a part of an SVG too.
 * @param {{ from: string | number, to: string | number, extraTurn?: boolean, h?: number, stagger?: number }} o
 * @returns {Array<{ place: number, old: string, next: string, faces: Array<{ text: string, track: Track, dark: Track, light: Track }> }>}
 *   place 0 is the units; faces are in the order they come round, the last one is the number at rest.
 */
export function tip({ from, to, extraTurn = false, h = 1, stagger = 80 }) {
  const a = [...String(from)].reverse();
  const b = [...String(to)].reverse();
  const out = [];
  let turn = 0;
  for (let place = 0; place < Math.max(a.length, b.length); place += 1) {
    const old = a[place] ?? '';
    const next = b[place] ?? '';
    if (old === next) continue;
    const at = turn * stagger;
    turn += 1;
    const angle = tipAngle(extraTurn, at);
    const end = lastMs(angle);
    // Faces round the block: the old digit, (once more round: the new one's back) and the new digit.
    const texts = extraTurn ? [old, next, next] : [old, next];
    const faces = texts.map((text, i) => {
      const home = i * 90;
      /** @type {Keys} */
      const y = [];
      /** @type {Keys} */
      const sy = [];
      /** @type {Keys} */
      const dark = [];
      /** @type {Keys} */
      const light = [];
      for (let ms = 0; ms <= end; ms += 10) {
        const off = home - valueAt(angle, ms, 0); // where this face is: 0 facing us, 90 below, -90 above
        // Edge on, it would only be a hairline; the third face waits for the second roll.
        const seen = Math.abs(off) < 86.5 && (i < 2 || ms + at >= TIME.tenth);
        const rad = (off * Math.PI) / 180;
        y.push([ms + at, seen ? (h / 2) * Math.sin(rad) : Math.sign(off) * (h / 2), 'linear']);
        sy.push([ms + at, seen ? Math.max(0.0001, Math.cos(rad)) : 0.0001, 'linear']);
        // The light comes from above: a face still coming up is in shade, one going over the top catches it.
        dark.push([ms + at, seen && off > 0 ? Math.sin(rad) : 0, 'linear']);
        light.push([ms + at, seen && off < 0 ? -Math.sin(rad) : 0, 'linear']);
      }
      if (at) for (const list of [y, sy, dark, light]) list.unshift([0, list[0][1]]);
      const dur = end + at;
      return { text, track: { dur, y, scaleY: sy }, dark: { dur, opacity: dark }, light: { dur, opacity: light } };
    });
    out.push({ place, old, next, faces });
  }
  return out;
}
/**
 * The plate the number sits on: pressed, then springs back as the block lands.
 * For the tenth child it does it twice, the second time further.
 * @returns {Track}
 */
export function tipPlate(extraTurn = false) {
  const T = TIME.tenth;
  /** @type {Keys} */
  const k = [[0, 1], [100, 0.94, CURVE.sway], [300, 0.97, CURVE.sway], [500, 1.05, CURVE.pop], [660, 0.99, CURVE.sway], [850, 1, CURVE.sway]];
  if (extraTurn) k.push([T - 70, 1], [T + 40, 0.93, CURVE.sway], [T + 230, 0.97, CURVE.sway], [T + 450, 1.09, CURVE.pop], [T + 640, 0.98, CURVE.sway], [T + 850, 1, CURVE.sway]);
  return track({ scaleX: k, scaleY: k });
}

/* ── Shove: slides in, stops dead, the neighbour makes room ──────── */

/**
 * The newcomer comes in fast along the line and stops dead against what is
 * there, `push` short of its place. For a blink they press on each other, then
 * the neighbour gives way and both slide the last bit together. Hard stop, no
 * wobble. Set each one's transform-origin at the side where they touch (the
 * newcomer from the right: its left side, and the neighbour's right one).
 * @param {{ from: number, push: number, run?: number, press?: number, pushMs?: number, give?: number, lean?: number }} o
 *   `from` how far off it starts (positive = from the right); `push` how far the neighbour has to move;
 *   `give` how much narrower the neighbour gets; `lean` how far the two creep while they press (u)
 * @returns {{ mover: Track, neighbour: Track, hit: number, still: number }}
 */
export function shove({
  from, push, run = TIME.shove.run, press = TIME.shove.press, pushMs = TIME.shove.push, give = 0.1, lean = 0.3125,
}) {
  const hit = run;
  const deep = hit + 50;
  const go = hit + press;
  const still = go + pushMs;
  /** @param {Keys} way @param {number[]} thin and @param {number[]} tall at the deepest, and as they start to slide */
  const pressed = (way, thin, tall) => track({
    x: [...way, [deep, push - lean / 3, CURVE.rise], [go, push - lean, 'linear'], [still, 0, CURVE.skid]],
    scaleX: [[0, 1], [hit, 1], [deep, 1 - give * thin[0], CURVE.rise], [go, 1 - give * thin[1], 'linear'], [still, 1, CURVE.skid]],
    scaleY: [[0, 1], [hit, 1], [deep, 1 + give * tall[0], CURVE.rise], [go, 1 + give * tall[1], 'linear'], [still, 1, CURVE.skid]],
  });
  return {
    mover: pressed([[0, from], [hit, push, [0.3, 0.3, 0.7, 0.85]]], [0.7, 0.5], [0.35, 0.3]),
    neighbour: pressed([[0, push], [hit, push]], [1, 0.8], [0.5, 0.4]),
    hit,
    still,
  };
}

/* ── Roll: a ball on a real slope ────────────────────────────────── */

/**
 * Rolls a ball along a surface and writes the whole way down once: nothing is
 * worked out while it plays. The ball turns exactly as far as it travels. It
 * falls straight down and does not turn: it is the first bounce on the hill that
 * sends it off, and starts it turning.
 * @param {{ surface: (x: number) => number, r: number, start: { x: number, y: number }, vx: number,
 *   gravity?: number, slope?: number | ((x: number) => number), drag?: number | ((x: number) => number),
 *   bounce?: number, stopBefore: number, rest?: number, max?: number }} o
 *   `surface(x)` the height of the ground (y grows downward); `vx` its speed along the ground after the first bounce;
 *   `slope` how much more than its share the slope pulls (a screen's hills are low); `drag` the share of its speed it
 *   loses in a second. Either can change along the way: a hill too low to see must not slow it, a hollow has to hold it.
 * @returns {{ track: Track, lands: number, still: number, end: { x: number, y: number } }} x and y from `start`
 */
export function rollPath({ surface, r, start, vx, gravity = 2600, slope = 1, drag = 0.5, bounce = 0.36, stopBefore, rest = 14, max = 9000 }) {
  const dt = 1 / 240;
  const by = (/** @type {number | ((x: number) => number)} */ q, /** @type {number} */ at) => (typeof q === 'function' ? q(at) : q);
  let { x, y } = start;
  let v = 0;
  let along = 0;
  let turn = 0;
  let air = true;
  let t = 0;
  let lands = 0;
  let still = 0;
  let quiet = 0;
  let pressed = 0;
  /** @type {Keys} */
  const X = [[0, 0]];
  /** @type {Keys} */
  const Y = [[0, 0]];
  /** @type {Keys} */
  const R = [[0, 0]];
  /** @type {Keys} */
  const SY = [[0, 1]];
  /** @type {Keys} */
  const SX = [[0, 1]];
  // The ball touches the ground at its own foot; on slopes this gentle the foot is straight below.
  const floor = (/** @type {number} */ at) => surface(at) - r;
  for (let i = 1; t * 1000 < max; i += 1) {
    t = i * dt;
    if (air && pressed > 0) { // on the ground while it is squashed, and only then up again
      pressed -= dt;
      x += along * dt;
      y = floor(x);
    } else if (air) {
      v += gravity * dt;
      y += v * dt;
      x += along * dt;
      if (y >= floor(x) && v > 0) {
        y = floor(x);
        if (!lands) {
          lands = t * 1000;
          along = vx;
        }
        const hard = Math.min(1, v / 1500);
        const at = t * 1000;
        SY.push([at, 1, 'linear'], [at + 30, 1 - 0.2 * hard, CURVE.rise], [at + 64, 1, CURVE.gather], [at + 110, 1 + 0.06 * hard, CURVE.rise], [at + 200, 1, CURVE.sway]);
        SX.push([at, 1, 'linear'], [at + 30, 1 + 0.14 * hard, CURVE.rise], [at + 64, 1, CURVE.gather], [at + 110, 1 - 0.04 * hard, CURVE.rise], [at + 200, 1, CURVE.sway]);
        v = -v * bounce;
        pressed = 0.055;
        if (-v < 130) {
          air = false;
          v = 0;
        }
      }
    } else {
      const s = (surface(x + 4) - surface(x - 4)) / 8; // the slope under it
      along += ((5 / 7) * gravity * by(slope, x) * (s / Math.sqrt(1 + s * s)) - along * by(drag, x)) * dt;
      x += along * dt;
      if (x > stopBefore) {
        x = stopBefore;
        along = -Math.abs(along) * 0.3;
      }
      y = floor(x);
      quiet = Math.abs(along) < rest && Math.abs(s) < 0.02 ? quiet + dt : 0;
      if (quiet > 0.12) still = t * 1000;
    }
    turn += ((along * dt) / r) * (180 / Math.PI);
    if (i % 4 === 0 || still) {
      X.push([t * 1000, x - start.x, 'linear']);
      Y.push([t * 1000, y - start.y, 'linear']);
      R.push([t * 1000, turn, 'linear']);
    }
    if (still) break;
  }
  // A squash that a quicker bounce overtook would run backwards: keep the keys in order.
  const inOrder = (/** @type {Keys} */ keys) => keys.filter((k, i) => i === 0 || keys.slice(0, i).every((p) => p[0] <= k[0]));
  return { track: track({ x: X, y: Y, rotate: R, scaleY: inOrder(SY), scaleX: inOrder(SX) }), lands, still: still || max, end: { x, y } };
}

/* ── Follow: a small thing carried round corners ─────────────────── */

/**
 * Along a line with rounded corners: quick away, slowest where the last stretch
 * begins, then a short quick run in. For a screen full of words: the line can be
 * laid where there are none.
 * @param {{ points: Array<[number, number]>, round: number, ms?: number, last?: number }} o
 *   `last` how many of the `ms` are for the last stretch
 * @returns {{ x: Keys, y: Keys, line: Array<[number, number]> }} how far it still is from the last point; `line` is the way it goes
 */
export function follow({ points, round, ms = TIME.follow.ms, last = TIME.follow.last }) {
  /** @type {Array<[number, number]>} */
  const line = [points[0]];
  let bend = 0; // where on the line the last stretch begins
  for (let i = 1; i < points.length; i += 1) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    if (!c) {
      line.push(b);
      break;
    }
    const ab = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const bc = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const r = Math.min(round, ab / 2, bc / 2);
    const p = [b[0] + ((a[0] - b[0]) * r) / (ab || 1), b[1] + ((a[1] - b[1]) * r) / (ab || 1)];
    const q = [b[0] + ((c[0] - b[0]) * r) / (bc || 1), b[1] + ((c[1] - b[1]) * r) / (bc || 1)];
    for (let k = 0; k <= 12; k += 1) {
      const t = k / 12;
      if (k === 6) bend = line.length;
      line.push([(1 - t) ** 2 * p[0] + 2 * t * (1 - t) * b[0] + t * t * q[0], (1 - t) ** 2 * p[1] + 2 * t * (1 - t) * b[1] + t * t * q[1]]);
    }
  }
  const far = [0];
  for (let i = 1; i < line.length; i += 1) far.push(far[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = far[far.length - 1];
  const turnAt = far[bend];
  const first = ms - last;
  const away = curve([0.22, 0.6, 0.66, 0.9]);
  const home = curve([0.4, 0.22, 0.8, 0.76]);
  const end = points[points.length - 1];
  /** @type {Keys} */
  const x = [];
  /** @type {Keys} */
  const y = [];
  for (let t = 0; ; t = Math.min(ms, t + 1000 / 60)) {
    const d = t < first ? turnAt * away(t / first) : turnAt + (total - turnAt) * home((t - first) / last);
    let i = 1;
    while (i < far.length - 1 && far[i] < d) i += 1;
    const p = far[i] === far[i - 1] ? 1 : (d - far[i - 1]) / (far[i] - far[i - 1]);
    x.push([t, line[i - 1][0] + (line[i][0] - line[i - 1][0]) * p - end[0], 'linear']);
    y.push([t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * p - end[1], 'linear']);
    if (t >= ms) break;
  }
  return { x, y, line };
}

/* ── Flutter: big paper that goes up and comes down ──────────────── */

/** Numbers from a seed (mulberry32), the same every time. @param {number} seed */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/**
 * Pieces of paper thrown up a column and fluttering back down. In u (100 wide,
 * 56.25 high). They leave as a burst: from a patch and not from one point,
 * fanned out, a few well ahead of the rest. Nothing lines up at the top. Each
 * piece is still turning as it gets there, and some are on their way down while
 * others still climb. A sheet of paper does not fall straight: it swings, slows
 * at each end of the swing, leans into it, and turns over as it goes.
 *
 * Another seed, count or size makes another picture: look at the frames again.
 * @param {{ seed: number, count: number, columns: Array<[number, number]>, colors: number, height?: number, throwMs?: number, fall?: number }} o
 *   `count` pieces in each column; `fall` how long the whole height takes to fall
 * @returns {Array<{ column: number, x: number, color: number, shape: number, size: number, top: number, move: Track, front: Track, back: Track }>}
 *   `x` its middle at rest under the bottom edge; `shape` 0 a square, 1 a strip, 2 a half circle; `top` when it is highest;
 *   `move` carries it, `front` and `back` are its two sides
 */
export function flutter({ seed, count, columns, colors, height = 56.25, throwMs = 560, fall = 3700 }) {
  const rand = seeded(seed);
  const span = (/** @type {number} */ a, /** @type {number} */ b) => a + rand() * (b - a);
  const either = () => (rand() < 0.5 ? -1 : 1);
  const step = 1000 / 30;
  const climb = curve([0.16, 0.62, 0.52, 1]);
  const drift = curve([0.3, 0.3, 0.5, 1]);
  /** @type {ReturnType<typeof flutter>} */
  const pieces = [];
  columns.forEach(([left, right], column) => {
    const outer = column === 0 ? left : right;
    const inward = column === 0 ? 1 : -1;
    const wide = right - left;
    for (let i = 0; i < count; i += 1) {
      // Every number below is dealt from the seed in this order: moving a line makes another picture.
      const size = span(3.8, 5.6);
      const reach = size * 0.77; // half of the longest shape, from corner to corner
      const swing = span(1.4, 2.4);
      const deal = (i * 5 + column * 3) % count; // how high, dealt evenly...
      const lane = ((deal * 5 + column * 4) % count + span(0.1, 0.9)) / count; // ...and its own lane, so that high and low lie mixed across the column
      const room = wide - 2 * (reach + swing);
      const home = left + reach + swing + room * lane;
      const corner = outer + inward * (2 + 5 * ((i * 7) % count) / (count - 1) + span(-0.4, 0.4));
      const tier = deal / (count - 1);
      const top = height * (0.09 + 0.5 * tier) + span(-1, 1); // how far below the top edge it turns
      const up = height + size - top;
      const lead = i % 4 === column; // three of the twelve go ahead
      const go = Math.round(lead ? span(0, 30) : 60 + 150 * (((i * 7) % count) / count));
      const riseMs = throwMs + (1 - tier) * 190 + span(-110, 270) * (lead ? 0.3 : 1);
      const beat = span(1200, 1650);
      const phase = span(0, Math.PI * 2);
      const lean = span(15, 25) * either();
      const shape = (i + Math.floor(i / 3) + column) % 3;
      // The way each one hangs. A half circle never hangs with its round side up: over a strip that makes a mushroom.
      const hang = shape === 2 ? [105, 190, -80, 235][(i + column) % 4] : ((i * 5) % 7 - 3) * 9;
      const total = (up / height) * fall * span(0.88, 1.1);
      const spun = either() * span(150, 330);
      const settle = span(430, 620); // what is left of this turning at the top differs for each
      const flips = either() * span(1.2, 2.1) * Math.PI;
      const over = either() * span(1.5, 2.8);
      const end = riseMs + total;
      /** @type {Keys} */
      const x = [[0, corner - home]];
      /** @type {Keys} */
      const y = [[0, 0]];
      /** @type {Keys} */
      const rot = [[0, spun + hang]];
      /** @type {Keys} */
      const f = [[0, 1]];
      /** @type {Keys} */
      const b = [[0, 0]];
      if (go) {
        x.push([go, corner - home]);
        y.push([go, 0]);
        rot.push([go, spun + hang]);
        f.push([go, 1]);
        b.push([go, 0]);
      }
      for (let ms = step; ; ms += step) {
        const p = Math.min(1, ms / riseMs);
        const w = (ms / beat) * Math.PI * 2 + phase;
        const s = Math.min(1, Math.max(0, (ms - riseMs * 0.7) / 900));
        const soft = s * s * (3 - 2 * s); // the swing comes in as the climb ends
        x.push([go + ms, (corner - home) * (1 - drift(p)) + Math.sin(w) * swing * soft, 'linear']);
        const g = ms - riseMs; // gathers speed over the first 600, slower at the ends of each swing
        const gone = g <= 0 ? 0 : g < 600 ? (g * g) / 1200 : g - 300;
        const down = g <= 0 ? 0 : (up / (total - 300)) * (gone + Math.sin(2 * w) * beat * 0.045 * soft);
        y.push([go + ms, g <= 0 ? -up * climb(p) : -up + Math.max(0, down), 'linear']);
        rot.push([go + ms, hang + spun * Math.exp(-ms / settle) + lean * Math.cos(w) * soft, 'linear']);
        const c = Math.cos(flips * (1 - Math.exp(-ms / 330)) + (over * ms) / 1000);
        f.push([go + ms, Math.max(0, c), 'linear']); // only the side you can see
        b.push([go + ms, Math.max(0, -c), 'linear']);
        if (g > 0 && down >= up) break;
        if (ms > end + 1500) break;
      }
      const done = lastMs(y);
      x.push([done + 1, 0, 'linear']);
      y.push([done + 1, 0, 'linear']);
      rot.push([done + 1, 0, 'linear']);
      f.push([done + 1, 1, 'linear']);
      b.push([done + 1, 1, 'linear']);
      pieces.push({
        column,
        x: home,
        color: (i * 5 + column * 2 + (i >= colors ? 1 : 0)) % colors,
        shape,
        size,
        top: go + riseMs,
        move: track({ x, y, rotate: rot }),
        front: track({ scaleX: f }),
        back: track({ scaleX: b }),
      });
    }
  });
  return pieces;
}

/* ── The two adapters ────────────────────────────────────────────── */

/** Would a straight line from a to b pass through m? `far` is how many pixels x and y may miss by, `px` how many one unit is. */
function near(/** @type {number[]} */ a, /** @type {number[]} */ b, /** @type {number[]} */ m, /** @type {number} */ p, /** @type {number} */ far, /** @type {number} */ px) {
  const k = far / 0.12;
  for (let i = 0; i < 6; i += 1) {
    const miss = Math.abs(a[i] + (b[i] - a[i]) * p - m[i]);
    if (miss > (i < 2 ? far / px : k * (i === 2 ? 0.06 : i === 5 ? 0.004 : 0.0008))) return false;
  }
  return true;
}
/** How many pixels one unit is. A length that is not in px (1vw, 1em) counts as 40, more than it is on any of our screens. */
const pixels = (/** @type {(n: number) => string} */ unit) => Number(/^-?([\d.]+)px$/.exec(unit(1))?.[1]) || 40;
/**
 * For element.animate() in the plain pages: the whole track written out as
 * `transform` and `opacity` frames, one for each frame of a 60 Hz screen, less
 * the ones a straight line already gives. The browser plays it by itself, off
 * the main thread: `piece.keep(el.animate(keyframes, options))`.
 * @param {Track} t
 * @param {(n: number) => string} [unit] turns a number of units into a CSS length (default: px)
 * @param {{ at?: number, before?: string, far?: number }} [o] `at` when it starts (its first pose is held until then);
 *   `before` goes ahead of the transform (a place the piece already has);
 *   `far` how many pixels a place may be off by, whatever the unit is (turns and sizes in step with it); 0.5 for
 *   many big pieces at once, as the paper
 */
export function asWaapi(t, unit = (n) => `${n.toFixed(2)}px`, { at = 0, before = '', far = 0.12 } = {}) {
  const step = 1000 / 60;
  const px = pixels(unit);
  const pose = (/** @type {number} */ ms) => ({ ms, v: VALUES.map((k) => valueAt(t[k], ms, REST_OF[k])) });
  const all = [];
  for (let ms = 0; ms < t.dur; ms += step) all.push(pose(ms));
  all.push(pose(t.dur));
  // Keep a frame only where a straight line between its neighbours would miss it.
  const kept = [all[0]];
  let from = 0;
  for (let i = 2; i < all.length; i += 1) {
    let ok = i - from < 90;
    for (let j = from + 1; ok && j < i; j += 1) ok = near(all[from].v, all[i].v, all[j].v, (all[j].ms - all[from].ms) / (all[i].ms - all[from].ms), far, px);
    if (!ok) {
      kept.push(all[i - 1]);
      from = i - 1;
    }
  }
  kept.push(all[all.length - 1]);
  const moves = VALUES.slice(0, 5).some((k) => t[k]);
  const n = (/** @type {number} */ v, d = 4) => String(Number(v.toFixed(d)));
  const keyframes = kept.map(({ ms, v: [x, y, r, sx, sy, o] }) => ({
    offset: t.dur ? ms / t.dur : 1,
    ...(moves ? { transform: `${before}translate(${unit(x)}, ${unit(y)}) rotate(${n(r, 2)}deg) scale(${n(sx)}, ${n(sy)})` } : {}),
    ...(t.opacity ? { opacity: n(o, 3) } : {}),
  }));
  keyframes[0].offset = 0;
  keyframes[keyframes.length - 1].offset = 1;
  return { keyframes, options: { duration: Math.max(1, t.dur), delay: at, fill: /** @type {FillMode} */ ('both'), easing: 'linear' } };
}
/**
 * For the lobby's M and the projector's motion elements: spread it on one. A
 * keyframe list and its own timing for each value; `initial` is the first pose,
 * and a wait before a move is a key in the list (after()), never a delay. `x`
 * and `y` go through `unit`.
 * @param {Track} t
 * @param {(n: number) => string | number} [unit]
 */
export function asFramer(t, unit = (n) => n) {
  /** @type {Record<string, number | string>} */
  const initial = {};
  /** @type {Record<string, Array<number | string>>} */
  const animate = {};
  /** @type {Record<string, { duration: number, times: number[], ease: Curve[] }>} */
  const transition = {};
  for (const k of VALUES) {
    const keys = t[k];
    if (!keys) continue;
    const end = lastMs(keys);
    animate[k] = keys.map(([, v]) => (k === 'x' || k === 'y' ? unit(v) : v));
    initial[k] = animate[k][0];
    transition[k] = { duration: end / 1000, times: keys.map(([ms]) => (end ? ms / end : 1)), ease: keys.slice(1).map(([, , c]) => c ?? 'linear') };
  }
  return { initial, animate, transition };
}

/* ── The director: one thing at a time on each screen ────────────── */

/**
 * @typedef {'arrival' | 'idle' | 'number'} Kind
 *   arrival: answers a child, or is the evening's own moment; idle: only fills a quiet stretch; number: a count turning over
 * @typedef {'done' | 'arrival' | 'cancel' | 'calm' | 'still' | 'error'} Why how a piece ended
 * @typedef {{ id: string, keep: <T>(thing: T) => T, at: (ms: number, fn: () => void) => void }} Piece
 *   `keep` hands over something the piece put on the screen: an element (taken away when the piece ends), an animation
 *   (cancelled) or a function (called), the last one first. `at` runs something that many ms after the start.
 * @typedef {{ id: string, place: string, ms: number, kind?: Kind, size?: 'small' | 'big', after?: number,
 *   play?: (piece: Piece) => void, leave?: (why: Why) => void, end?: (why: Why) => void }} Offer
 *   `ms` how long it takes, the last wobble too, from the moment `play` is through (an animation starts a frame or two
 *   later than that: a little more never hurts); `play` starts it, and is over when it returns (never async); `leave` is
 *   told when it is cut short, and has the kit's 280 ms to fade what it kept (no `leave`, or still(): it goes at once);
 *   `end` is told when it is over; `after` (a number only): how long after the piece before it, 100 if not said
 */

/**
 * One of these on each screen. Every piece asks it first, and the answer is
 * final. True: it plays (a number may first wait for its turn), and `end` is
 * called exactly once, whatever happens (but a number that was still waiting
 * when a newer one took its place is not told). False: it never plays, nothing is
 * called, and the page simply shows the finished picture.
 *
 *  1. One thing at a time. Nothing is queued except a number turning over, which
 *     waits for whatever is playing, then plays once, its newest offer.
 *  2. A child beats an idle piece (and a number still turning): it is cut short
 *     and the child's piece starts at once. A name never waits for a joke.
 *  3. A piece names the place it needs. That place not empty = no piece.
 *  4. calm() is asked before a start, and ten times a second while a piece plays.
 *  5. A big piece plays once a night, remembered by date in `store`. One taken
 *     back within the first tenth of a second (React puts a new part on the page
 *     twice while we work on it) was never seen: it may still play.
 *  6. still() (?lowPower=1, reduced motion): every answer is false.
 *  7. One timer for each piece, cleared when it ends; what it kept is taken away.
 *  8. An error in a piece is caught, what it kept is taken away and the page
 *     stands as it is. Nothing is logged: a message could hold a child's name.
 *
 * @param {{ now?: () => number, still: () => boolean, places: Record<string, () => boolean>,
 *   calm: (asked: { id: string, place: string, kind: Kind, size: 'small' | 'big' }) => boolean,
 *   store?: { get: () => any, set: (v: { date: string, done: string[] }) => void },
 *   date?: () => string, failed?: (id: string) => void }} o
 *   `places` whether each place is empty of the screen's own things now; `calm` may let one piece through (a welcome in
 *   the black gap); `store` holds { date, done: [piece ids] } and nothing else, never a name; `failed` is told the id of
 *   a piece that broke (for a test)
 */
export function createDirector({ now = Date.now, still, places, calm, store, date = () => localDate(now()), failed }) {
  /** @typedef {{ o: Offer, kind: Kind, from: number, ms: number, kept: any[], steps: Array<{ ms: number, fn: () => void }>, over: boolean, timer: any }} Run */
  /** @type {Run | null} */
  let playing = null;
  /** Cut short, and fading. @type {Set<Run>} */
  const leaving = new Set();
  /** Numbers waiting for their turn. @type {Map<string, Offer>} */
  const waiting = new Map();
  /** @type {any} */
  let queue = 0;
  let turned = -Infinity; // when the last number began
  let freed = -Infinity; // when the last piece ended
  let memory = { date: '', done: /** @type {string[]} */ ([]) };

  /** What the page answers, or `other` when asking it breaks. @template T @param {() => T} ask @param {T} other */
  const safely = (ask, other) => { try { return ask(); } catch { return other; } };
  const broke = (/** @type {Offer} */ o) => { safely(() => failed?.(o.id), undefined); };
  const stopped = () => safely(() => !!still(), true);
  const quiet = (/** @type {Offer} */ o) => safely(() => !!calm({ id: o.id, place: o.place, kind: o.kind ?? 'arrival', size: o.size ?? 'small' }), true);
  const empty = (/** @type {Offer} */ o) => safely(() => !!places[o.place](), false);
  /** How long ago; a clock that was put back never holds anything up. */
  const since = (/** @type {number} */ at) => { const ms = now() - at; return ms < 0 ? Infinity : ms; };

  const night = () => safely(date, '');
  const tonight = () => {
    const today = night();
    /** @type {Set<string>} */
    const ids = new Set();
    for (const s of [memory, safely(() => store?.get(), null)]) {
      if (s && s.date === today && Array.isArray(s.done)) for (const id of s.done) if (typeof id === 'string') ids.add(id);
    }
    return [...ids];
  };
  const remember = (/** @type {string} */ id, played = true) => {
    const done = tonight().filter((other) => other !== id);
    if (played) done.push(id);
    memory = { date: night(), done };
    safely(() => store?.set({ date: memory.date, done: [...done] }), undefined);
  };
  /** A big piece ended before anyone could see it: it has not had its turn. */
  const unseen = (/** @type {Run} */ run) => { if (run.o.size === 'big' && since(run.from) < Math.min(MS.beat, run.ms)) remember(run.o.id, false); };

  /** Over: what it kept goes, and the page stands as it is. */
  const close = (/** @type {Run} */ run, /** @type {Why} */ why) => {
    if (run.over) return;
    run.over = true;
    clearTimeout(run.timer);
    run.steps = [];
    leaving.delete(run);
    if (playing === run) playing = null;
    while (run.kept.length) undo(run.kept.pop());
    freed = now();
    try { run.o.end?.(why); } catch { broke(run.o); }
    // Never at once: a child's piece that cut this one short is about to start.
    if (waiting.size) { clearTimeout(queue); queue = setTimeout(next, 0); }
  };
  /** Ended early: 280 ms for its own way out, if it has one. */
  const cut = (/** @type {Run} */ run, /** @type {Why} */ why) => {
    if (playing === run) playing = null;
    clearTimeout(run.timer);
    run.steps = [];
    unseen(run);
    if (!run.o.leave || why === 'still') { close(run, why); return; }
    leaving.add(run);
    run.timer = setTimeout(() => close(run, why), MS.exit);
    try { run.o.leave(why); } catch { broke(run.o); close(run, 'error'); }
  };
  /** The piece's one timer: its next step, its end, or the next look at calm(). */
  const wake = (/** @type {Run} */ run) => {
    clearTimeout(run.timer);
    const t = now() - run.from;
    const at = Math.min(run.ms, t + MS.beat, ...run.steps.map((s) => s.ms));
    run.timer = setTimeout(() => look(run), Math.max(0, at - t));
  };
  const look = (/** @type {Run} */ run) => {
    if (run.over || playing !== run) return;
    if (stopped()) { cut(run, 'still'); return; }
    if (quiet(run.o)) { cut(run, 'calm'); return; }
    const t = now() - run.from;
    if (t < -1000) { close(run, 'done'); return; } // the clock was put back: a piece never holds the screen for an hour
    while (run.steps.length && run.steps[0].ms <= Math.min(t, run.ms)) {
      const step = run.steps.shift();
      try { step?.fn(); } catch { broke(run.o); close(run, 'error'); }
      if (run.over || playing !== run) return;
    }
    if (t >= run.ms) close(run, 'done'); else wake(run);
  };
  const start = (/** @type {Offer} */ o) => {
    /** @type {Run} */
    const run = { o, kind: o.kind ?? 'arrival', from: now(), ms: o.ms, kept: [], steps: [], over: false, timer: 0 };
    playing = run;
    if (run.kind === 'number') turned = run.from;
    if (o.size === 'big') remember(o.id);
    try {
      o.play?.({
        id: o.id,
        keep: (thing) => { if (run.over) undo(thing); else run.kept.push(thing); return thing; },
        at: (ms, fn) => {
          if (run.over || playing !== run) return;
          run.steps.push({ ms, fn });
          run.steps.sort((a, b) => a.ms - b.ms);
          wake(run);
        },
      });
    } catch { broke(o); close(run, 'error'); }
    if (run.over || playing !== run) return;
    // Writing a big piece out can take a slow computer a tenth of a second, and its animations start only after that.
    run.from = now();
    wake(run);
  };
  /** A number that will not turn after all: the page shows it as it is. */
  const drop = (/** @type {Offer} */ o, /** @type {Why} */ why) => {
    if (waiting.get(o.id) !== o) return; // told already
    waiting.delete(o.id);
    try { o.end?.(why); } catch { broke(o); }
  };
  /** The next number's turn, if the screen is free and it is time. */
  const next = () => {
    clearTimeout(queue);
    if (playing || leaving.size || !waiting.size) return;
    const [o] = waiting.values();
    const wait = Math.max((o.after ?? MS.beat) - since(freed), TIME.tipEvery - since(turned));
    if (wait > 0) { queue = setTimeout(next, wait); return; }
    if (stopped()) drop(o, 'still');
    else if (quiet(o) || !empty(o)) drop(o, 'calm');
    else { waiting.delete(o.id); start(o); return; }
    next();
  };

  return {
    /** Ask to play. @param {Offer} o @returns {boolean} */
    offer(o) {
      const kind = o.kind ?? 'arrival';
      if (kind === 'number') waiting.delete(o.id); // the newest offer is the one that counts
      if (!(o.ms > 0 && o.ms < Infinity) || stopped()) return false;
      if (o.size === 'big' && tonight().includes(o.id)) return false;
      if (kind === 'arrival' && playing && playing.kind !== 'arrival') cut(playing, 'arrival');
      if (kind !== 'number' && playing) return false;
      if (kind === 'idle' && (leaving.size || waiting.size)) return false;
      if (quiet(o) || !empty(o)) return false;
      if (kind === 'number') { waiting.set(o.id, o); next(); } else start(o);
      return true;
    },
    /** This piece is over, or its number is not wanted any more. @param {string} id */
    done(id) {
      const o = waiting.get(id);
      if (o) drop(o, 'cancel');
      if (playing && playing.o.id === id) { unseen(playing); close(playing, 'done'); }
    },
    /** More has joined it: it now ends `ms` from now, if that is later. False = it is not playing. @param {string} id @param {number} ms */
    longer(id, ms) {
      if (!playing || playing.o.id !== id || !(ms > 0 && ms < Infinity)) return false;
      playing.ms = Math.max(playing.ms, now() - playing.from + ms);
      wake(playing);
      return true;
    },
    /** Clears the screen: what plays is cut short, and no number is left waiting. Answers what was playing. */
    cancel() {
      const run = playing;
      for (const o of [...waiting.values()]) drop(o, 'cancel');
      if (run && playing === run) cut(run, 'cancel');
      return run ? run.o.id : null;
    },
    /** Something on the screen changed: ask calm() now and not at the next look. */
    tick() { if (playing) look(playing); },
    /** The id of the piece on the screen, or null. */
    get playing() { return playing ? playing.o.id : null; },
  };
}
/** Takes one kept thing off the page. @param {any} thing */
function undo(thing) {
  try {
    if (typeof thing === 'function') thing();
    else if (typeof thing?.cancel === 'function') thing.cancel();
    else thing?.remove?.();
  } catch { /* already gone */ }
}
/** @param {number} ms */
function localDate(ms) {
  const d = new Date(ms);
  const two = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/* ── A count on a screen: when it turns, and when it just changes ── */

/**
 * The rules of move 2, the same on all five screens. The page says what the
 * number is now, as often as it likes, and draws it in two ways:
 *   - `show(n)` the page's own number, plainly (null = no number to show);
 *   - `turn({ from, to, extraTurn, piece })` the turning copy over it (tip(),
 *     tipPlate()), aria-hidden and handed to piece.keep(). show(to) has just
 *     been called, so when the copy goes the right number is already there.
 *
 * A higher number turns over when the director lets it; while it waits for a
 * name to finish, the page keeps the old one. Several at once: one turn, from
 * the number shown to the newest. The first number, a lower one (someone undid a
 * check-in), a calm moment, still(): the number just changes.
 * @param {{ joy: Pick<ReturnType<typeof createDirector>, 'offer' | 'done'>, id: string, place: string, after?: number,
 *   show: (n: number | null) => void, turn: (o: { from: number, to: number, extraTurn: boolean, piece: Piece }) => void }} o
 */
export function createCount({ joy, id, place, after: wait, show, turn }) {
  /** @type {number | null} */
  let shown = null;
  /** @type {number | null} */
  let newest = null;
  const plain = () => {
    if (shown === newest) return;
    shown = newest;
    show(shown);
  };
  return {
    /** The number is now `n` (null = none to show). @param {number | null} n */
    set(n) {
      if (n === newest) return;
      newest = n;
      if (shown == null || n == null || n <= shown) {
        joy.done(id);
        plain();
        return;
      }
      const from = shown;
      let begun = false;
      const taken = joy.offer({
        id,
        place,
        kind: 'number',
        ms: tipMs(n),
        after: wait,
        play: (piece) => {
          begun = true;
          shown = n;
          show(n);
          turn({ from, to: n, extraTurn: isTenth(n), piece });
        },
        end: () => { if (!begun) plain(); },
      });
      if (!taken) plain();
    },
    /** The number on the screen. */
    get shown() { return shown; },
  };
}
