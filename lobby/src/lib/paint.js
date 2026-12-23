// @ts-check
// Move 8 of the joyful moves (owner 2026-12-23; docs/rules/joy.md): a drop of
// the next slide's colour falls from the corner and becomes the next slide.
// paintPlan() works it out (pure; every number is the approved demo's),
// spill() plays it on the lobby scene. The rest of the scene is React's: by the
// time spill() runs, the new slide is on the page, finished, and everything
// here only hides, covers or delays it until the paint has gone by. Whatever
// ends the piece, taking its animations away leaves the finished slide.

import { CURVE, asWaapi, curve, toss, track } from '../../../shared/joy.js';

/** @typedef {import('../../../shared/joy.js').Track} Track */

/** A drop, hanging and falling (100 x 135). */
const DROP = 'M50,0C54,26 92,50 92,88C92,113 73,131 50,131C27,131 8,113 8,88C8,50 46,26 50,0Z';
/** How wide the drop is, and where it hangs: the foot of the orange corner. All in u. */
const SIZE = 5.8;
const DROP_X = 268 / 19.2;
const LIP_Y = 236 / 19.2;
/** Where the house wave's edge is under it, as a share of the screen's height. */
const WAVE_AT = 1006 / 1080;
/** It hangs until here, and falls this long. */
const LET_GO = 560;
const FALL_MS = 430;
export const HIT = LET_GO + FALL_MS;
/** How long the paint takes to run over the screen, and its first burst. */
const RUN_MS = 1080;
const BURST_MS = 125;
/** The drops off the rim: from and to (u from the middle), how high (u), how wide (u). None goes as high as the words. */
const CROWN = [
  [-5.4, -5.5, 4.5, 28], [-3.6, -4, 11, 38], [-1, -1.6, 14, 26], [1.6, 3, 11.4, 46], [3.6, 8.5, 9.6, 30],
  [4.8, 13, 11.8, 24], [5.6, 14.5, 7, 40], [6.2, 22, 9.4, 22], [6.6, 21, 4, 28],
].map(([from, over, up, dia]) => ({ from, over, up, d: dia / 19.2 }));
/**
 * The paint's edge: three smooth uneven shapes over each other, each with two
 * wide swells (round lobes were foam, small bumps were sand). `waves` in its
 * edge: how many round the half circle, how deep, where they start.
 */
const SHAPES = [
  { waves: [[2.6, 0.055, 1.1], [4.3, 0.028, 2.4]], size: 1, ahead: 0, low: 1 },
  { waves: [[3.3, 0.06, 4.1], [1.7, 0.02, 0.2]], size: 0.985, ahead: 22, low: 0.98 },
  { waves: [[3.7, 0.06, -1.3], [1.6, 0.02, 0]], size: 1, ahead: 80, low: 0.46 },
];

/** One shape's outline in a 240 x 120 box, its middle at 120,120. @param {typeof SHAPES[number]} shape */
function outline({ waves, size }) {
  const n = 72;
  const at = (/** @type {number[]} */ p) => p.map((v) => v.toFixed(2)).join();
  const pts = Array.from({ length: n + 1 }, (_, i) => {
    const a = (Math.PI * i) / n;
    const r = 100 * size * (1 + waves.reduce((sum, [k, deep, from]) => sum + deep * Math.sin(k * a * 2 + from), 0));
    return [120 + Math.cos(a) * r, 120 - Math.sin(a) * r];
  });
  const mid = pts.slice(1).map((q, i) => [(q[0] + pts[i][0]) / 2, (q[1] + pts[i][1]) / 2]);
  return `M${at(pts[0])}L${at(mid[0])}${mid.slice(1).map((m, i) => `Q${at(pts[i + 1])} ${at(m)}`).join('')}L${at(pts[n])}Z`;
}

const burst = curve([0.2, 0.7, 0.6, 0.9]);
const run = curve([0.42, 0.07, 0.62, 0.9]);
const lift = curve([0.56, 0.07, 0.72, 0.88]);
const along = (/** @type {number} */ t) => Math.min(1, (t - BURST_MS) / (RUN_MS - BURST_MS));
/** How wide and how high the paint is `t` ms after it wells up, as shares of its full size. */
const wideAt = (/** @type {number} */ t) => (t <= 0 ? 0.002 : t < BURST_MS ? 0.066 * burst(t / BURST_MS) : 0.066 + 0.934 * run(along(t)));
const highAt = (/** @type {number} */ t) => (t <= 0 ? 0.002 : t < BURST_MS ? 0.034 * burst(t / BURST_MS) : 0.034 + 0.966 * lift(along(t)));

/**
 * The whole move for a screen `width` x `height` (in u). Times in ms from the
 * start, lengths in u from the screen's top left.
 * @param {{ width: number, height: number }} screen
 */
export function paintPlan({ width, height }) {
  const wave = WAVE_AT * height;
  const x = DROP_X;
  const mid = { x: x + 1.25, y: wave + 8 / 19.2 };
  // Big enough for the far corner, by the same margin on a screen of any shape.
  const reach = Math.hypot(Math.max(mid.x, width - mid.x), mid.y) / 0.8486;
  const well = HIT + 45;
  const covers = (/** @type {number} */ px, /** @type {number} */ py, /** @type {number} */ t) => ((px - mid.x) / (reach * wideAt(t))) ** 2 + ((mid.y - py) / (reach * highAt(t))) ** 2 < 0.79;
  /** When the paint has passed this place. @param {number} px @param {number} py */
  const when = (px, py) => {
    let t = 0;
    while (t < RUN_MS && !covers(px, py, t)) t += 5;
    return well + t;
  };
  const full = Math.max(when(width, 0), when(0, 0)) + 10;

  const far = wave - LIP_Y + SIZE * 0.08 - SIZE * 1.04 * 1.22; // its foot is on the wave
  const drop = {
    left: x - SIZE / 2,
    top: LIP_Y - SIZE * 0.35,
    track: track({
      y: [[0, -SIZE], [300, -SIZE * 0.42, CURVE.settle], [400, -SIZE * 0.34, CURVE.sway], [LET_GO, -SIZE * 0.2, CURVE.gather], [HIT, far, CURVE.fall]],
      scaleX: [[0, 0.5], [300, 1.06, CURVE.settle], [400, 1.02, CURVE.sway], [LET_GO, 0.86, CURVE.gather], [640, 0.94, CURVE.sway], [HIT, 0.84, CURVE.fall]],
      scaleY: [[0, 0.5], [300, 0.92, CURVE.settle], [400, 1, CURVE.sway], [LET_GO, 1.2, CURVE.gather], [640, 1, CURVE.sway], [HIT, 1.22, CURVE.fall]],
    }),
  };
  // Wide and low on the front of the wave for a few frames, before anything flies.
  const flat = {
    left: drop.left,
    top: wave - SIZE * 1.31,
    track: track({
      y: [[0, 0], [45, 0.4, CURVE.rise], [120, 0.4]],
      scaleX: [[0, 0.84], [45, 1.95, CURVE.rise], [85, 2.2, CURVE.rise], [120, 2.3, CURVE.sway]],
      scaleY: [[0, 1.22], [45, 0.36, CURVE.rise], [85, 0.26, CURVE.rise], [120, 0.02, CURVE.gather]],
    }),
  };
  const crown = CROWN.map(({ from, over, up, d }, i) => {
    const air = 640 * Math.sqrt((up + 2) / 14);
    return {
      d,
      left: x + from + over - d / 2,
      top: wave + 1.25 - d / 2,
      at: HIT + 26 + ((i * 4) % 9) * 5,
      track: toss({ up: up + 2, over, depth: 0, stretch: 0.16, rise: air * 0.5, hang: 0, fall: air * 0.5 }),
    };
  });
  const times = Array.from({ length: Math.ceil((full + 60 - well) / (1000 / 30)) + 1 }, (_, i) => (i * 1000) / 30);
  const shapes = SHAPES.map((shape) => {
    const lead = (/** @type {number} */ t) => t + shape.ahead * Math.min(1, t / 200);
    return {
      d: outline(shape),
      track: /** @type {Track} */ ({
        dur: times[times.length - 1],
        scaleX: times.map((t) => /** @type {any} */ ([t, wideAt(lead(t)), 'linear'])),
        scaleY: times.map((t) => /** @type {any} */ ([t, highAt(lead(t)) * shape.low, 'linear'])),
      }),
    };
  });
  return { drop, flat, crown, shapes, reach, mid, well, when, full };
}

/** The wave takes the hit: 12% down from its foot, and rings out. `height` its own. @param {number} height */
export function waveHit(height) {
  const scaleY = /** @type {NonNullable<Track['scaleY']>} */ ([[0, 1], [70, 0.88, CURVE.rise], [270, 1.05, CURVE.sway], [470, 0.985, CURVE.sway], [660, 1, CURVE.sway]]);
  // About its foot, without touching the element's own transform-origin.
  return track({ scaleY, y: scaleY.map(([ms, v, c]) => /** @type {any} */ ([ms, ((1 - v) * height) / 2, c])) });
}

/** How each kind of words lands once the paint has gone by. */
const LANDS = {
  word: track({
    y: [[0, 2.6], [220, 0, CURVE.fall]],
    scaleX: [[0, 0.88], [220, 1, CURVE.sway], [270, 1.03, CURVE.rise], [500, 0.995, CURVE.sway], [730, 1, CURVE.sway]],
    scaleY: [[0, 0.88], [220, 1.02, CURVE.sway], [270, 0.94, CURVE.rise], [500, 1.009, CURVE.sway], [730, 1, CURVE.sway]],
  }),
  line: track({ y: [[0, 1], [320, 0, CURVE.settle]] }),
  chip: track({ scaleX: [[0, 0.4], [460, 1, CURVE.pop]], scaleY: [[0, 0.4], [460, 1, CURVE.pop]], rotate: [[0, -8], [460, 0, CURVE.pop]] }),
};

/**
 * When each piece of the new slide lands: as soon as the paint has passed its
 * right end, in reading order, never two closer than 60 ms. The words of one
 * row of the read layout come together, as they do on any other change.
 * @param {Array<{ kind: keyof typeof LANDS, x: number, y: number, w: number, h: number, row: boolean }>} pieces in u
 * @param {(x: number, y: number) => number} when
 */
export function landings(pieces, when) {
  let after = 0;
  return pieces.map((p, i) => {
    const before = pieces[i - 1];
    if (p.row && before?.row && Math.abs(before.y - p.y) < p.h / 2) return after;
    const last = p.row ? pieces.reduce((x, q) => (q.row && Math.abs(q.y - p.y) < p.h / 2 ? Math.max(x, q.x + q.w) : x), 0) : p.x + p.w;
    after = Math.max(when(last, p.y + p.h * 0.1), after + (i ? 60 : 0));
    return after;
  });
}

const SVG = 'http://www.w3.org/2000/svg';
const bez = (/** @type {readonly number[]} */ c) => `cubic-bezier(${c.join()})`;
const px = (/** @type {number} */ n) => `${n.toFixed(2)}px`;

/** The two clouds open out of the edge they hang over: that point, in % from the cloud's middle. */
const CLOUD_FROM = [[-50, -50], [50, 5]];

/**
 * Plays it. The new slide stands finished on the page already; `old` is a copy
 * of the words before it.
 * @param {HTMLElement} scene the .catalog-scene
 * @param {{ color: string, copy: HTMLElement, old: HTMLElement | null, piece: import('../../../shared/joy.js').Piece }} o
 *   `color` the new field's; `copy` the new slide's words
 * @returns {{ ms: number, full: number, settle: () => void } | null} null: nothing laid out to paint over
 */
export function spill(scene, { color, copy, old, piece }) {
  const one = (/** @type {string} */ css) => /** @type {HTMLElement | null} */ (scene.querySelector(css));
  const field = one('.lobby-field:not(.is-leaving)');
  const layer = one('.lobby-paint');
  const front = one('.lobby-drip');
  const waves = one('.lobby-waves');
  // The lobby's unit, px: the copy's box is 100 of them wide.
  const u = (one('.lobby-stage')?.offsetWidth ?? 0) / 100;
  if (!field || !layer || !front || !waves || !(u > 0)) return null;
  const plan = paintPlan({ width: scene.offsetWidth / u, height: scene.offsetHeight / u });

  /** @type {Array<{ el: HTMLElement | SVGElement, run: Animation }>} */
  const moving = [];
  const unit = (/** @type {number} */ n) => px(n * u);
  const raw = (/** @type {HTMLElement | SVGElement} */ el, /** @type {Keyframe[]} */ frames, /** @type {KeyframeAnimationOptions} */ options) => {
    moving.push({ el, run: piece.keep(el.animate(frames, options)) });
  };
  const play = (/** @type {HTMLElement | SVGElement} */ el, /** @type {Track} */ t, at = 0, /** @type {FillMode} */ fill = 'both') => {
    const { keyframes, options } = asWaapi(t, unit, { at });
    raw(el, /** @type {Keyframe[]} */ (keyframes), { ...options, fill });
  };
  /** Out of sight until `at`, and again from `until`. */
  const only = (/** @type {HTMLElement | SVGElement} */ el, /** @type {number} */ at, /** @type {number} */ until) => raw(
    el,
    [{ opacity: 0 }, { opacity: 0, offset: at / until }, { opacity: 1, offset: at / until }, { opacity: 1, offset: 1 }, { opacity: 0, offset: 1 }],
    { duration: until, fill: 'both' },
  );
  const make = (/** @type {HTMLElement} */ host, /** @type {Record<string, string>} */ style) => {
    const el = document.createElement('span');
    Object.assign(el.style, { position: 'absolute', display: 'block', ...style });
    host.append(piece.keep(el));
    return el;
  };
  const draw = (/** @type {HTMLElement} */ host, /** @type {string} */ view, /** @type {string} */ d) => {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', view);
    Object.assign(svg.style, { display: 'block', width: '100%', height: '100%', overflow: 'visible' });
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    path.style.fill = color;
    svg.append(path);
    host.append(svg);
  };

  // Under the paint: the field before (React keeps it) and its words, until they are covered.
  if (old) layer.append(piece.keep(old));
  raw(field, [{ opacity: 0 }, { opacity: 0 }], { duration: plan.full, fill: 'backwards' });
  raw(layer, [{ opacity: 1 }, { opacity: 1, offset: 0.9999 }, { opacity: 0 }], { duration: plan.full + 10, fill: 'forwards' });

  const dropBox = { width: unit(SIZE), height: unit(SIZE * 1.35) };
  const drop = make(front, { ...dropBox, left: unit(plan.drop.left), top: unit(plan.drop.top), transformOrigin: '50% 20%' });
  draw(drop, '0 0 100 135', DROP);
  play(drop, plan.drop.track);
  only(drop, 0, HIT);
  const flat = make(front, { ...dropBox, left: unit(plan.flat.left), top: unit(plan.flat.top), transformOrigin: '50% 97%' });
  draw(flat, '0 0 100 135', DROP);
  play(flat, plan.flat.track, HIT);
  only(flat, HIT, HIT + 120);
  play(waves, waveHit(waves.offsetHeight / u), HIT);

  for (const c of plan.crown) {
    const el = make(layer, { left: unit(c.left), top: unit(c.top), width: unit(c.d), height: unit(c.d), borderRadius: '50%', background: color });
    play(el, c.track, c.at);
    only(el, c.at, c.at + c.track.dur);
  }
  for (const shape of plan.shapes) {
    const R = plan.reach;
    const el = make(layer, { left: unit(plan.mid.x - R * 1.2), top: unit(plan.mid.y - R * 1.2), width: unit(R * 2.4), height: unit(R * 1.2), transformOrigin: '50% 100%' });
    draw(el, '0 0 240 120', shape.d);
    play(el, shape.track, plan.well);
  }

  // The new sky's clouds open up out of the paint, then its little marks. Their
  // drawings move, not their boxes, which drift on by themselves.
  field.querySelectorAll('.lobby-cloud svg').forEach((el, i) => {
    const svg = /** @type {SVGElement} */ (el);
    const [cx, cy] = CLOUD_FROM[i] ?? [0, 0];
    const turn = svg.style.transform;
    const at = (/** @type {number} */ s) => ({ transform: `translate(${cx * (1 - s)}%, ${cy * (1 - s)}%) scale(${s}) ${turn}` });
    const from = plan.full + 10 + i * 110;
    raw(svg, [{ ...at(0.2), easing: 'cubic-bezier(.2,.9,.3,1)' }, at(1)], { delay: from, duration: 720, fill: 'backwards' });
    raw(svg, [{ opacity: 0 }, { opacity: 0 }], { duration: from, fill: 'backwards' });
  });
  field.querySelectorAll('.lobby-doodle svg').forEach((el, i) => {
    raw(/** @type {SVGElement} */ (el), [{ transform: 'scale(0)', easing: bez(CURVE.pop) }, { transform: 'scale(1)' }], { delay: plan.full + 360 + i * 50, duration: 460, fill: 'backwards' });
  });

  // The new words do not wait for the whole field.
  const box = scene.getBoundingClientRect();
  const scale = box.width / scene.offsetWidth || 1;
  const words = /** @type {HTMLElement[]} */ ([...copy.querySelectorAll('.lobby-kicker, .lobby-word, .lobby-punct, .lobby-sub, .lobby-chip')])
    .filter((el) => el.textContent !== '');
  const pieces = words.map((el) => {
    const inside = document.createRange();
    inside.selectNodeContents(el);
    const r = inside.getBoundingClientRect();
    const read = el.closest('.lobby-headline--read') != null;
    const kind = el.matches('.lobby-chip') ? 'chip' : read || el.matches('.lobby-kicker, .lobby-sub') ? 'line' : 'word';
    return { kind: /** @type {keyof typeof LANDS} */ (kind), row: read, x: (r.left - box.left) / scale / u, y: (r.top - box.top) / scale / u, w: r.width / scale / u, h: r.height / scale / u };
  });
  const lands = landings(pieces, plan.when);
  words.forEach((el, i) => {
    raw(el, [{ opacity: 0 }, { opacity: 1 }], { delay: lands[i], duration: 120, fill: 'backwards' });
    play(el, LANDS[pieces[i].kind], lands[i], 'backwards');
  });

  return {
    ms: Math.max(plan.full + 1100, (lands[lands.length - 1] ?? 0) + 760),
    full: plan.full,
    // Cut short: everything goes to where the finished slide has it, at once.
    settle() {
      const from = moving.map(({ el }) => { const s = getComputedStyle(el); return { transform: s.transform, opacity: s.opacity }; });
      const mine = new Set(moving.filter(({ el }) => layer.contains(el) || front.contains(el)).map(({ el }) => el));
      /** @type {Set<HTMLElement | SVGElement>} */
      const seen = new Set();
      moving.forEach(({ el, run }, i) => {
        // The paint stands where it is and fades off the new field.
        if (mine.has(el)) { run.pause(); return; }
        run.cancel();
        if (seen.has(el)) return;
        seen.add(el);
        // An empty last frame is the element as it stands on the page.
        // The new words wait for the old ones to go: both at once cannot be read.
        const at = copy.contains(el) ? { delay: 150, duration: 120 } : { duration: 60 };
        piece.keep(el.animate([from[i], {}], { ...at, easing: 'ease-out', fill: 'backwards' }));
      });
      for (const el of [layer, front]) piece.keep(el.animate([{ opacity: 1 }, { opacity: 0 }], { delay: 40, duration: 130, fill: 'both' }));
    },
  };
}
