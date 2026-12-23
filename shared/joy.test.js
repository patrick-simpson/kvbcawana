import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as joy from './joy.js';
import * as squish from '../lobby/src/lib/squish.js';
import tokens from './brand/tokens.json';

// The joyful moves (docs/rules/joy.md): every rule a track keeps, the timings
// the owner approved on December 23 2026, and the director's eight rules.

const SOURCE = readFileSync(path.resolve(import.meta.dirname, 'joy.js'), 'utf8');
const REST = { x: 0, y: 0, rotate: 0, scaleX: 1, scaleY: 1, opacity: 1 };
const VALUES = Object.keys(REST);
const near = (a, b, e = 1e-6) => expect(Math.abs(a - b), `${a} is not ${b}`).toBeLessThanOrEqual(e);

// Journey's real wave: how far its edge lies below the top of its picture at
// 1080p, every tenth of the way across, and the marble's way over it.
const EDGE = [[0, 21], [10, 36], [20, 39], [30, 36], [40, 34], [50, 37], [60, 58], [70, 69], [80, 71], [90, 67], [95, 62], [100, 52]];
const wave = (px) => {
  const p = Math.max(0, Math.min(100, px / 19.2));
  let i = 0;
  while (i < EDGE.length - 2 && p > EDGE[i + 1][0]) i += 1;
  const lean = (k) => { const a = EDGE[Math.max(0, k - 1)]; const b = EDGE[Math.min(EDGE.length - 1, k + 1)]; return (b[1] - a[1]) / (b[0] - a[0]); };
  const [x0, y0] = EDGE[i];
  const [x1, y1] = EDGE[i + 1];
  const t = (p - x0) / (x1 - x0);
  const m0 = lean(i) * (x1 - x0);
  const m1 = lean(i + 1) * (x1 - x0);
  return 929 + (2 * t ** 3 - 3 * t ** 2 + 1) * y0 + (t ** 3 - 2 * t ** 2 + t) * m0 + (3 * t ** 2 - 2 * t ** 3) * y1 + (t ** 3 - t ** 2) * m1;
};
const later = (from, to) => (x) => { const p = Math.max(0, Math.min(1, (x / 1920 - 0.55) / 0.27)); return from + (to - from) * p * p * (3 - 2 * p); };
const MARBLE = { surface: wave, r: 29.26, start: { x: 183, y: 583 }, vx: 620, gravity: 2500, bounce: 0.4, stopBefore: 0.9 * 1920, rest: 18, slope: later(5, 27), drag: later(0.22, 2.6) };
const PAPER = { seed: 11, count: 12, columns: [[0, 24.6], [75.4, 100]], colors: 6 };

const pushed = joy.shove({ from: 60, push: 6 });
const MOVES = {
  toss: joy.toss({ up: 5, dip: 0.9, tilt: 5 }),
  tossOver: joy.toss({ up: 9.4, over: 2.2, depth: 0, stretch: 0.12, hang: 0 }),
  tossTwice: joy.toss({ up: 5, dip: 0.9, tilt: -6, depth: 0.16, stretch: 0.08, rebound: 0.05 }),
  pushUp: joy.pushUp({ from: 8, over: 0.75, depth: 0.17 }),
  nudge: joy.nudge(0.3, 80),
  plate: joy.tipPlate(),
  plateTen: joy.tipPlate(true),
  mover: pushed.mover,
  neighbour: pushed.neighbour,
  held: joy.after(400, joy.pushUp({ from: 8 })),
  joined: joy.together([{ at: 0, track: joy.pushUp({ from: 8 }) }, { at: 370, track: joy.nudge(0.3) }]).track,
};

describe('the module', () => {
  it('imports nothing and never asks for a random number', () => {
    const code = SOURCE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(code).not.toMatch(/^\s*import\s|\bimport\s*\(|\brequire\s*\(/m);
    expect(code).not.toMatch(/Math\.random|localStorage|sessionStorage|console\.|\bfetch\s*\(/);
  });

  it('has the kit\'s curves and times', () => {
    for (const [name, curve] of Object.entries(tokens.motion.curves)) expect(joy.CURVE[name], name).toEqual(curve);
    expect(joy.MS.beat).toBe(tokens.motion.beatMs);
    for (const name of Object.keys(joy.MS).filter((k) => k !== 'beat')) expect(joy.MS[name], name).toBe(tokens.motion.durationsMs[name]);
  });

  it('lands on the soft squish\'s own spring, as deep and as wide', () => {
    expect({ ...joy.SPRING }).toEqual({ ...squish.SPRING });
    near(joy.HALF_PERIOD, squish.HALF_PERIOD * 1000);
    near(joy.OVERSHOOT, squish.OVERSHOOT);
    for (const [kind, depth] of Object.entries(joy.DEPTH)) {
      expect(depth, kind).toBe(squish.DEPTH[kind]);
      expect(joy.BULGE, kind).toBe(squish.BULGE[kind]);
      const peaks = joy.springPeaks(depth);
      squish.springPeaks(depth).forEach(({ t, v }, i) => { near(peaks[i][0], t * 1000); near(peaks[i][1], v); });
    }
  });

  it('rises and falls like a real throw: the two halves of a parabola', () => {
    for (let p = 0; p <= 1; p += 0.1) {
      near(joy.curve(joy.CURVE.rise)(p), 1 - (1 - p) ** 2, 0.002);
      near(joy.curve(joy.CURVE.fall)(p), p * p, 0.002);
    }
  });
});

describe('what every track keeps', () => {
  it('ends at rest, exactly, and its keys never run backwards', () => {
    for (const [name, t] of Object.entries(MOVES)) {
      const end = joy.sample(t, t.dur);
      for (const [k, v] of Object.entries(REST)) near(end[k], v, name === 'joined' ? 1e-9 : 0);
      for (const k of VALUES) (t[k] || []).forEach((key, i, all) => { if (i) expect(key[0], `${name} ${k}`).toBeGreaterThanOrEqual(all[i - 1][0]); });
    }
  });

  it('never jumps between two frames', () => {
    for (const [name, t] of Object.entries(MOVES)) {
      let was = joy.sample(t, 0);
      for (let ms = 1000 / 60; ms <= t.dur; ms += 1000 / 60) {
        const s = joy.sample(t, ms);
        expect(Math.abs(s.rotate - was.rotate), `${name} at ${ms}`).toBeLessThan(10);
        for (const k of ['scaleX', 'scaleY']) expect(Math.abs(s[k] - was[k]), `${name} ${k} at ${ms}`).toBeLessThan(0.12);
        was = s;
      }
    }
  });

  it('waits with a held first pose, never a delay', () => {
    const plain = joy.pushUp({ from: 8 });
    const t = joy.after(400, plain);
    expect(t.dur).toBe(plain.dur + 400);
    expect(joy.sample(t, 0)).toEqual(joy.sample(t, 399));
    expect(joy.sample(t, 630).y).toBe(joy.sample(plain, 230).y);
    expect(joy.asFramer(t).transition.y).not.toHaveProperty('delay');
    expect(joy.after(0, plain)).toBe(plain);
  });

  it('adds two moves on one thing up, and cuts neither off', () => {
    const a = joy.pushUp({ from: 3 });
    const b = joy.nudge(0.3);
    const { at, track } = joy.together([{ at: 500, track: b }, { at: 100, track: a }]);
    expect(at).toBe(100);
    for (const ms of [0, 150, 299]) near(joy.sample(track, ms).y, joy.sample(a, ms).y, 0.05);
    near(joy.sample(track, 490).y, -0.3, 0.05);
    near(joy.sample(track, 450).scaleY, joy.sample(a, 450).scaleY, 0.01);
  });

  it('chains tracks that say where a thing is', () => {
    const { at, track } = joy.chain([{ at: 90, track: { dur: 100, x: [[0, 0], [100, 50]] } }, { at: 400, track: { dur: 200, x: [[0, 50], [200, 80]] } }]);
    expect([at, track.dur]).toEqual([90, 510]);
    expect([0, 50, 200, 410, 510].map((ms) => joy.sample(track, ms).x)).toEqual([0, 25, 50, 65, 80]);
  });
});

describe('the moves, as the owner approved them', () => {
  it('toss: winds up 180, rises 300, hangs 80, falls 260 (quicker than it rose), never above its height', () => {
    const t = joy.toss({ up: 5, dip: 0.9 });
    expect([joy.sample(t, 180).y, joy.sample(t, 480).y, joy.sample(t, 560).y, joy.sample(t, 820).y]).toEqual([0.9, -5, -5, 0]);
    expect(joy.TIME.toss.fall).toBeLessThan(joy.TIME.toss.rise);
    for (let ms = 0; ms < t.dur; ms += 5) expect(joy.sample(t, ms).y).toBeGreaterThanOrEqual(-5);
    // A name is never flatter than .93.
    for (let ms = 0; ms < t.dur; ms += 5) expect(joy.sample(t, ms).scaleY).toBeGreaterThanOrEqual(1 - squish.DEPTH.name - 1e-9);
  });

  it('push up: 230 up, a little past its line, 120 down onto it, out of sight before', () => {
    const t = joy.pushUp({ from: 8, over: 0.75 });
    expect([joy.sample(t, 0).y, joy.sample(t, 230).y, joy.sample(t, 350).y]).toEqual([8, -0.75, 0]);
    expect(joy.sample(t, 0).opacity).toBe(0);
    expect(joy.TIME.letterGap).toBe(115);
  });

  it('a thing is on the ground for as long as it is squashed', () => {
    for (const [name, t, hit] of [['toss', joy.toss({ up: 5 }), 820], ['toss again', joy.toss({ up: 5, depth: 0.16, rebound: 0.05 }), 820], ['push up', joy.pushUp({ from: 8, depth: 0.17 }), 350]]) {
      let squashed = 0;
      for (let ms = hit; ms < t.dur; ms += 4) {
        const at = joy.sample(t, ms);
        if (at.scaleY > 0.965) continue;
        squashed += 1;
        near(at.y, 0, 0.06); // u: about one pixel at 1080p, as it lets go again
      }
      expect(squashed, name).toBeGreaterThan(3);
    }
  });

  it('shove: 330 in, 150 pressed together, 180 the last bit side by side, then a hard stop', () => {
    const at = (t, ms) => { const { x, scaleX, scaleY } = joy.sample(t, ms); return [x, scaleX, scaleY].map((v) => Math.round(v * 1e4) / 1e4); };
    expect([pushed.hit, pushed.still, pushed.mover.dur, pushed.neighbour.dur]).toEqual([330, 660, 660, 660]);
    // The first name does not stir before it is hit.
    expect([at(pushed.neighbour, 0), at(pushed.neighbour, 330)]).toEqual([[6, 1, 1], [6, 1, 1]]);
    expect([at(pushed.mover, 0), at(pushed.mover, 330)]).toEqual([[60, 1, 1], [6, 1, 1]]);
    expect([at(pushed.mover, 380), at(pushed.mover, 480)]).toEqual([[5.8958, 0.93, 1.035], [5.6875, 0.95, 1.03]]);
    expect([at(pushed.neighbour, 380), at(pushed.neighbour, 480)]).toEqual([[5.8958, 0.9, 1.05], [5.6875, 0.92, 1.04]]);
    // From the hit on they move as one.
    for (let ms = 330; ms <= 660; ms += 10) near(joy.sample(pushed.mover, ms).x, joy.sample(pushed.neighbour, ms).x);
  });

  it('follow keeps to its line, never turns back, and ends where it was told to', () => {
    const points = [[100, 400], [60, 380], [60, 160], [700, 160], [700, 40]];
    const w = joy.follow({ points, round: 40 });
    const way = { dur: 640, x: w.x, y: w.y };
    const first = joy.sample(way, 0);
    const end = joy.sample(way, 640);
    near(first.x, -600, 0.5); near(first.y, 360, 0.5); near(end.x, 0, 0.5); near(end.y, 0, 0.5);
    let was = -Infinity;
    for (let ms = 0; ms <= 640; ms += 8) {
      const at = joy.sample(way, ms);
      const [x, y] = [700 + at.x, 40 + at.y];
      const off = Math.min(...points.slice(1).map(([bx, by], i) => {
        const [ax, ay] = points[i];
        const k = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
        return Math.hypot(x - ax - k * (bx - ax), y - ay - k * (by - ay));
      }));
      expect(off, `${Math.round(off)} px off the line at ${ms}`).toBeLessThan(20);
      if (ms > 200) { expect(x).toBeGreaterThanOrEqual(was - 0.5); was = x; }
    }
  });
});

describe('the whole of each move, as it was on the demo page', () => {
  // One number for every value of a move, 10 ms apart, worked out from the demo's own joy.js (the shove from
  // the numbers in its scene). Any change at all moves it: then the move is not what the owner approved.
  const all = (tracks) => {
    let sum = 0;
    let i = 0;
    for (const t of tracks) for (let ms = 0; ms <= t.dur; ms += 10) { const s = joy.sample(t, ms); for (const k of VALUES) { i += 1; sum += s[k] * ((i * 7919) % 101); } }
    return sum;
  };
  const faces = (o) => joy.tip(o).flatMap((d) => d.faces.flatMap((f) => [f.track, f.dark, f.light]));
  const line = () => { const w = joy.follow({ points: [[100, 400], [60, 380], [60, 160], [700, 160], [700, 40]], round: 46 }); return { dur: 640, x: w.x, y: w.y }; };
  it.each([
    ['a letter tossed', () => [joy.toss({ up: 6, dip: 0.9, tilt: 5, depth: 0.16, stretch: 0.08, rebound: 0.05, rise: 300, hang: 90, fall: 270 })], 20597.81],
    ['WELCOME tossed', () => [joy.toss({ up: 4.75, dip: 0.9, tilt: 4, depth: 0.12, stretch: 0.04, rebound: 0.06, rise: 285, hang: 190, fall: 270 })], 21560.46],
    ['a drop off the wave', () => [joy.toss({ up: 15.4, over: 3.4, depth: 0, stretch: 0.12, rise: 960 * 0.51, hang: 0, fall: 960 * 0.49 })], -41817.53],
    ['a letter pushed up, and the hop beside it', () => [joy.pushUp({ from: 8, over: 0.75, depth: 0.17 }), joy.nudge(0.3, 80)], 17840.11],
    ['a number', () => [joy.tipPlate(), ...faces({ from: 28, to: 29 })], 59506.39],
    ['the tenth child', () => [joy.tipPlate(true), ...faces({ from: 29, to: 30, extraTurn: true })], 335786.72],
    ['room for a friend', () => [pushed.mover, pushed.neighbour], 92116.06],
    ['the way across the desk', () => [line()], -290844.99],
    ['the marble', () => [joy.rollPath(MARBLE).track], 62430640.64],
    ['the big paper', () => joy.flutter(PAPER).flatMap((p) => [p.move, p.front, p.back]), -3120284.85],
  ])('%s', (_name, tracks, demo) => near(all(tracks()), demo, 0.02));
});

describe('the number that tips over', () => {
  it('turns only the digits that changed, the units first, and ends on the new number', () => {
    expect(joy.tip({ from: 28, to: 29 }).map((d) => [d.place, d.old, d.next])).toEqual([[0, '8', '9']]);
    expect(joy.tip({ from: 29, to: 30, extraTurn: true }).map((d) => [d.place, d.old, d.next])).toEqual([[0, '9', '0'], [1, '2', '3']]);
    expect(joy.tip({ from: 9, to: 10 }).map((d) => [d.place, d.old, d.next])).toEqual([[0, '9', '0'], [1, '', '1']]);
    for (const d of joy.tip({ from: 99, to: 100, extraTurn: true })) {
      const rest = d.faces.at(-1);
      expect(rest.text).toBe(d.next);
      const end = joy.sample(rest.track, rest.track.dur);
      near(end.y, 0); near(end.scaleY, 1);
      for (const shade of ['dark', 'light']) near(joy.sample(rest[shade], rest[shade].dur).opacity, 0);
      for (let ms = 0; ms < rest.track.dur; ms += 10) expect(d.faces.filter((f) => joy.sample(f.track, ms).scaleY > 0.75).length, `two faces at ${ms}`).toBeLessThanOrEqual(1);
    }
    const tens = joy.tip({ from: 29, to: 30 })[1].faces[0].track;
    expect(joy.sample(tens, 180)).toEqual(joy.sample(tens, 0));
  });

  it('is a solid block: each face as tall as its cosine, the two always edge to edge', () => {
    const [{ faces: [old, next] }] = joy.tip({ from: 1, to: 2, h: 40 });
    for (let ms = 150; ms < 420; ms += 10) {
      const a = joy.sample(old.track, ms);
      const b = joy.sample(next.track, ms);
      if (a.scaleY < 0.1 || b.scaleY < 0.1) continue;
      near(a.scaleY ** 2 + b.scaleY ** 2, 1, 1e-6);
      near(a.y + a.scaleY * 20, b.y - b.scaleY * 20, 1e-6);
    }
  });

  it('is over in 850, and the plate springs to 1.04 to 1.05 and back', () => {
    const [d] = joy.tip({ from: 28, to: 29 });
    expect(d.faces.at(-1).track.dur).toBeLessThanOrEqual(joy.TIME.tip);
    const plate = joy.tipPlate();
    expect([plate.dur, joy.sample(plate, 100).scaleX, joy.sample(plate, 500).scaleX]).toEqual([850, 0.94, 1.05]);
    expect([joy.tipMs(29), joy.tipMs(30)]).toEqual([850, 1800]);
    expect(joy.tipPlate(true).dur).toBe(joy.tipMs(30));
  });

  it('every tenth child: once like any other, long enough to be read, then round once more', () => {
    expect([9, 10, 20, 25, 0].map(joy.isTenth)).toEqual([false, true, true, false, false]);
    for (const d of joy.tip({ from: 29, to: 30, extraTurn: true })) {
      let stood = 0;
      for (let ms = 300; ms < 1100; ms += 10) {
        const full = d.faces.filter((f) => joy.sample(f.track, ms).scaleY > 0.95).map((f) => f.text);
        if (full[0] === d.next) stood += 10;
      }
      expect(stood, 'the new number stood too short before the second roll').toBeGreaterThanOrEqual(250);
      expect(Math.max(...d.faces.map((f) => f.track.dur))).toBeLessThanOrEqual(joy.tipMs(30));
    }
    expect(joy.sample(joy.tipPlate(true), 950 + 450).scaleX).toBe(1.09);
  });
});

describe('the marble', () => {
  const p = joy.rollPath(MARBLE);
  const at = (ms) => { const s = joy.sample(p.track, ms); return { ...s, x: 183 + s.x, y: 583 + s.y }; };

  it('rolls on Journey\'s own wave as approved: stops near 76%, turned back at 85%, never at the swap button', () => {
    near(p.end.x / 1920, 0.76, 0.015);
    near(Math.max(...p.track.x.map(([, x]) => 183 + x)) / 1920, 0.85, 0.015);
    near(p.lands, 530, 20);
    near(p.still, 4340, 120);
    expect(at(p.lands - 20).rotate).toBe(0);
  });

  it('turns as far as it rolls, and lies on the ground while it is squashed', () => {
    // Six or seven times round, and right to within the first frame's roll.
    near(at(p.still).rotate, ((p.end.x - 183) / MARBLE.r) * (180 / Math.PI), 6);
    let squashed = 0;
    for (let ms = p.lands; ms < p.still; ms += 5) {
      const s = at(ms);
      expect(s.y, `through the wave at ${ms}`).toBeLessThanOrEqual(wave(s.x) - MARBLE.r + 1.5);
      if (s.scaleY < 0.97) { squashed += 1; near(s.y, wave(s.x) - MARBLE.r, 3); }
    }
    expect(squashed, 'it never gave').toBeGreaterThan(3);
  });
});

describe('the big paper', () => {
  const pieces = joy.flutter(PAPER);

  it('is the same every time, and is all off the bottom 4700 after the throw', () => {
    expect(joy.flutter(PAPER)).toEqual(pieces);
    expect(pieces).toHaveLength(24);
    expect(Math.max(...pieces.map((p) => p.move.dur))).toBeLessThan(4700);
    for (const p of pieces) {
      expect(p.size).toBeGreaterThanOrEqual(3.8);
      expect(p.size).toBeLessThanOrEqual(5.6);
      near(joy.sample(p.move, p.move.dur).y, 0);
      expect([joy.sample(p.move, 700).x === 0, new Set(pieces.map((q) => q.color)).size]).toEqual([false, 6]);
    }
  });

  it('stays in the two side columns', () => {
    for (const p of pieces) {
      const [left, right] = PAPER.columns[p.column];
      for (let ms = 0; ms < p.move.dur; ms += 50) {
        const x = p.x + joy.sample(p.move, ms).x;
        expect(x).toBeGreaterThan(left - 1);
        expect(x).toBeLessThan(right + 1);
      }
    }
  });

  it('never hangs a half circle with its round side up: over a strip that is a mushroom', () => {
    const half = pieces.filter((p) => p.shape === 2);
    expect(half.length).toBeGreaterThan(4);
    for (const p of half) {
      for (let ms = p.top + 1400; ms < p.move.dur - 50; ms += 50) {
        const turn = ((joy.sample(p.move, ms).rotate % 360) + 540) % 360 - 180;
        expect(Math.abs(turn), `at ${ms}`).toBeGreaterThan(30);
      }
    }
  });
});

describe('the two adapters', () => {
  it('give transform and opacity only, and end at rest', () => {
    for (const [name, t] of Object.entries(MOVES)) {
      const { keyframes, options } = joy.asWaapi(t, (n) => `${n}em`);
      for (const k of keyframes) for (const p of Object.keys(k)) expect(['offset', 'transform', 'opacity']).toContain(p);
      expect([keyframes[0].offset, keyframes.at(-1).offset, options.fill, options.duration], name).toEqual([0, 1, 'both', t.dur]);
      if (name !== 'joined') expect(keyframes.at(-1).transform).toMatch(/^translate\(-?0em, -?0em\) rotate\(-?0deg\) scale\(1, 1\)$/);
      const f = joy.asFramer(t);
      for (const k of Object.keys(f.animate)) {
        expect(VALUES).toContain(k);
        expect(f.initial[k]).toBe(f.animate[k][0]);
        near(f.animate[k].at(-1), REST[k], 1e-9);
        expect(f.transition[k].times.at(-1)).toBe(1);
        expect(f.transition[k].times).toHaveLength(f.animate[k].length);
        expect(f.transition[k].ease).toHaveLength(f.animate[k].length - 1);
      }
    }
  });

  it('leave out frames only where nobody could tell', () => {
    const t = joy.toss({ up: 150, dip: 17, tilt: 5 });
    const { keyframes } = joy.asWaapi(t);
    expect(keyframes.length).toBeLessThan(t.dur / (1000 / 60));
    const read = (k) => k.transform.match(/-?[\d.]+/g).map(Number);
    for (let ms = 0; ms < t.dur; ms += 1000 / 60) {
      const p = ms / t.dur;
      const i = Math.max(1, keyframes.findIndex((k) => k.offset >= p));
      const [a, b] = [keyframes[i - 1], keyframes[i]];
      const share = (p - a.offset) / (b.offset - a.offset || 1);
      near(read(a)[1] + (read(b)[1] - read(a)[1]) * share, joy.sample(t, ms).y, 0.13);
    }
  });

  it('keep the same frames whatever the unit: a move in u is as smooth as one in px', () => {
    const inU = joy.toss({ up: 8, dip: 0.9, tilt: 5 });
    const inPx = { ...inU, y: inU.y.map(([ms, v, c]) => [ms, v * 19.2, c]) };
    const frames = (t, unit, o) => joy.asWaapi(t, unit, o).keyframes.map((k) => k.offset);
    expect(frames(inU, (n) => `${n * 19.2}px`)).toEqual(frames(inPx));
    // vw, em and the like do not say how big they are: rather a few frames too many.
    expect(frames(inU, (n) => `${n}vw`).length).toBeGreaterThanOrEqual(frames(inPx).length);
    expect(frames(joy.nudge(0.3), (n) => `${n}vw`).length).toBeGreaterThan(8);
    expect(frames(inU, (n) => `${n * 19.2}px`, { far: 0.5 }).length).toBeLessThan(frames(inPx).length);
  });

  it('take the caller\'s own unit, its place and its start', () => {
    const { keyframes, options } = joy.asWaapi(joy.nudge(2), (n) => `${n * 19.2}px`, { at: 300, before: 'translateX(4px) ' });
    expect(options.delay).toBe(300);
    expect(keyframes[0].transform).toBe('translateX(4px) translate(0px, 0px) rotate(0deg) scale(1, 1)');
    expect(joy.asFramer(joy.nudge(2), (n) => n * 10).animate).toEqual({ y: [0, -20, 0] });
    // Seconds there, and each value as long as its own keys.
    const { transition } = joy.asFramer(joy.toss({ up: 5, dip: 0.9 }));
    expect(transition.y).toEqual({ duration: 0.82, times: [0, 0.18 * 0.72, 0.18, 0.48, 0.56, 0.82].map((s) => s / 0.82), ease: [joy.CURVE.sway, 'linear', joy.CURVE.rise, 'linear', joy.CURVE.fall] });
    expect(transition.scaleY.duration).toBeGreaterThan(1);
  });
});

/* ── The director ─────────────────────────────────────────────────── */

const TONIGHT = new Date(2027, 0, 6, 18, 5, 0);
/** A screen for the director to look at: everything about it can change. */
function screen(more = {}) {
  const s = { still: false, calm: false, empty: { name: true, wave: true, count: true, sides: true }, kept: null, writes: [], broke: [], asked: [] };
  const joyful = joy.createDirector({
    still: () => s.still,
    calm: (asked) => { s.asked.push(asked); return typeof s.calm === 'function' ? s.calm(asked) : s.calm; },
    places: Object.fromEntries(Object.keys(s.empty).map((k) => [k, () => s.empty[k]])),
    store: { get: () => s.kept, set: (v) => { s.kept = v; s.writes.push(v); } },
    failed: (id) => s.broke.push(id),
    ...more,
  });
  return Object.assign(s, { joy: joyful });
}
/** A piece that writes down what happens to it. */
const piece = (log, o) => ({ ms: 1000, place: 'name', ...o, play: (p) => { log.push(`${o.id} plays`); o.play?.(p); }, end: (why) => { log.push(`${o.id} ${why}`); o.end?.(why); } });

describe('the director', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(TONIGHT); });
  afterEach(() => { expect(vi.getTimerCount(), 'a timer was left behind').toBe(0); vi.useRealTimers(); });
  const pass = (ms) => vi.advanceTimersByTime(ms);

  it('1: one thing at a time, and nothing waits', () => {
    const s = screen();
    const log = [];
    expect(s.joy.offer(piece(log, { id: 'name' }))).toBe(true);
    expect(s.joy.playing).toBe('name');
    expect(s.joy.offer(piece(log, { id: 'name-2' }))).toBe(false);
    expect(s.joy.offer(piece(log, { id: 'marble', kind: 'idle', place: 'wave' }))).toBe(false);
    pass(999);
    expect(s.joy.playing).toBe('name');
    pass(1);
    expect(s.joy.playing).toBe(null);
    pass(5000);
    expect(log).toEqual(['name plays', 'name done']);
    expect(s.joy.offer(piece(log, { id: 'name-2' }))).toBe(true);
    s.joy.done('name-2');
    s.joy.done('name-2');
    expect(log.slice(2)).toEqual(['name-2 plays', 'name-2 done']);
  });

  it('1: only a number waits: for the name, then a beat, then once, with the newest number', () => {
    const s = screen();
    const log = [];
    s.joy.offer(piece(log, { id: 'name' }));
    for (const n of [28, 29, 30]) expect(s.joy.offer(piece(log, { id: 'count', kind: 'number', place: 'count', ms: 850, play: () => log.push(n) }))).toBe(true);
    pass(1099);
    expect(log).toEqual(['name plays', 'name done']);
    pass(1);
    expect(log.slice(2)).toEqual(['count plays', 30]);
    pass(3000);
    expect(log.slice(4)).toEqual(['count done']);
  });

  it('1: at most one turn every 2 s, and two numbers never turn together', () => {
    const s = screen();
    const at = [];
    const turn = (id) => s.joy.offer({ id, kind: 'number', place: 'count', ms: 850, play: () => at.push([id, Date.now() - TONIGHT.getTime()]) });
    turn('cubbies');
    turn('sparks');
    pass(500);
    turn('cubbies');
    pass(8000);
    expect(at).toEqual([['cubbies', 0], ['sparks', 2000], ['cubbies', 4000]]);
  });

  it('1: a number may ask for its own pause after the piece before it, and lets an idle piece finish', () => {
    const s = screen();
    const log = [];
    s.joy.offer(piece(log, { id: 'marble', kind: 'idle', place: 'wave' }));
    s.joy.offer(piece(log, { id: 'count', kind: 'number', place: 'count', ms: 850, after: 34 }));
    expect(s.joy.offer(piece(log, { id: 'marble', kind: 'idle', place: 'wave' }))).toBe(false);
    pass(1033);
    expect(log).toEqual(['marble plays', 'marble done']);
    // Nor may an idle piece slip in before it.
    expect(s.joy.offer(piece(log, { id: 'marble', kind: 'idle', place: 'wave' }))).toBe(false);
    pass(1);
    expect(log.slice(2)).toEqual(['count plays']);
    pass(850);
  });

  it('2: a child cuts an idle piece short, which has 280 to fade, and the name comes in at once', () => {
    const s = screen();
    const log = [];
    const gone = vi.fn();
    s.joy.offer(piece(log, { id: 'paint', kind: 'idle', place: 'wave', ms: 3000, play: (p) => p.keep({ remove: gone }), leave: (why) => log.push(`paint leaves for ${why}`) }));
    pass(400);
    expect(s.joy.offer(piece(log, { id: 'name', ms: 200 }))).toBe(true);
    expect(log).toEqual(['paint plays', 'paint leaves for arrival', 'name plays']);
    pass(279);
    expect(gone).not.toHaveBeenCalled();
    // Still fading: no idle piece starts on top of it.
    expect([s.joy.playing, s.joy.offer(piece(log, { id: 'marble', kind: 'idle', place: 'wave' }))]).toEqual([null, false]);
    pass(1);
    expect(gone).toHaveBeenCalledTimes(1);
    expect(log.slice(3)).toEqual(['name done', 'paint arrival']);
  });

  it('2: a child cuts a number short too, even one whose own piece cannot play', () => {
    const s = screen();
    const log = [];
    s.joy.offer(piece(log, { id: 'count', kind: 'number', place: 'count', ms: 850 }));
    expect(s.joy.offer(piece(log, { id: 'name' }))).toBe(true);
    expect(log).toEqual(['count plays', 'count arrival', 'name plays']);
    s.joy.done('name');
    s.joy.offer(piece(log, { id: 'marble', kind: 'idle', place: 'wave' }));
    s.empty.name = false;
    expect(s.joy.offer(piece(log, { id: 'name' }))).toBe(false);
    expect([s.joy.playing, log.at(-1)]).toEqual([null, 'marble arrival']);
  });

  it('3: no empty place, no piece; and a place nobody knows is never empty', () => {
    const s = screen();
    s.empty.wave = false;
    expect(s.joy.offer(piece([], { id: 'marble', kind: 'idle', place: 'wave' }))).toBe(false);
    expect(s.joy.offer(piece([], { id: 'marble', kind: 'idle', place: 'nowhere' }))).toBe(false);
    s.empty.wave = true;
    expect(s.joy.offer(piece([], { id: 'marble', kind: 'idle', place: 'wave' }))).toBe(true);
    s.joy.cancel();
  });

  it('4: quiet in a calm moment: nothing starts, and what plays ends within a tenth of a second', () => {
    const s = screen();
    const log = [];
    s.calm = true;
    expect(s.joy.offer(piece(log, { id: 'name' }))).toBe(false);
    expect(log).toEqual([]);
    s.calm = false;
    s.joy.offer(piece(log, { id: 'name', ms: 5000 }));
    s.joy.offer(piece(log, { id: 'count', kind: 'number', place: 'count', ms: 850 }));
    pass(730);
    s.calm = true;
    pass(100);
    expect(log).toEqual(['name plays', 'name calm']);
    // The number that waited does not turn either: the page is told to show it.
    pass(100);
    expect(log.slice(2)).toEqual(['count calm']);
  });

  it('4: tick() asks at once, and calm() may let one piece through', () => {
    const s = screen();
    const log = [];
    s.joy.offer(piece(log, { id: 'name', ms: 5000 }));
    s.calm = true;
    s.joy.tick();
    expect(log).toEqual(['name plays', 'name calm']);
    s.calm = ({ place }) => place !== 'name'; // the black gap: only a welcome
    s.asked.length = 0;
    expect(s.joy.offer(piece(log, { id: 'marble', kind: 'idle', place: 'wave' }))).toBe(false);
    expect(s.joy.offer(piece(log, { id: 'name' }))).toBe(true);
    expect(s.asked).toEqual([{ id: 'marble', place: 'wave', kind: 'idle', size: 'small' }, { id: 'name', place: 'name', kind: 'arrival', size: 'small' }]);
    pass(1000);
    expect(log.at(-1)).toBe('name done');
  });

  it('5: a big piece once a night, kept as a date and piece names and nothing else', () => {
    const s = screen();
    const paper = { id: 'big-paper', place: 'sides', ms: 4700, size: 'big' };
    s.calm = true;
    expect(s.joy.offer(paper)).toBe(false);
    expect(s.writes).toEqual([]); // turned away, not used up
    s.calm = false;
    expect(s.joy.offer(paper)).toBe(true);
    pass(5000);
    expect(s.joy.offer(paper)).toBe(false);
    expect(s.writes).toEqual([{ date: '2027-01-06', done: ['big-paper'] }]);
    // A page opened again the same night remembers, and next week is another night.
    const again = screen({ store: { get: () => s.kept, set: (v) => { s.kept = v; } } });
    expect(again.joy.offer(paper)).toBe(false);
    vi.setSystemTime(new Date(2027, 0, 13, 18, 5, 0));
    expect(again.joy.offer(paper)).toBe(true);
    expect(s.kept).toEqual({ date: '2027-01-13', done: ['big-paper'] });
    pass(5000);
    // Small pieces are never written down.
    expect(s.joy.offer(piece([], { id: 'name' }))).toBe(true);
    pass(1000);
    expect(s.writes).toHaveLength(1);
  });

  it('5: a store that is blocked or full of nonsense: once a night all the same', () => {
    const paper = { id: 'big-paper', place: 'sides', ms: 100, size: 'big' };
    const blocked = () => { throw new Error('blocked'); };
    for (const store of [undefined, { get: blocked, set: blocked }, { get: () => ({ date: '2027-01-06', done: 'big-paper' }), set: () => {} }, { get: () => 7, set: () => {} }]) {
      const s = screen({ store });
      expect(s.joy.offer(paper)).toBe(true);
      pass(100);
      expect(s.joy.offer(paper)).toBe(false);
    }
  });

  it('5: a big piece taken back before anyone saw it may still play (React strict mode mounts twice)', () => {
    const paper = { id: 'big-paper', place: 'sides', ms: 4700, size: 'big' };
    for (const back of ['done', 'cancel']) {
      const s = screen();
      expect(s.joy.offer(paper)).toBe(true);
      s.joy[back]('big-paper');
      expect(s.kept).toEqual({ date: '2027-01-06', done: [] });
      expect(s.joy.offer(paper)).toBe(true);
      // Seen for a moment is seen.
      pass(150);
      s.joy[back]('big-paper');
      expect([s.joy.offer(paper), s.kept.done]).toEqual([false, ['big-paper']]);
    }
    // One that breaks is not tried again.
    const s = screen();
    s.joy.offer({ ...paper, play: () => { throw new Error('no'); } });
    expect(s.joy.offer(paper)).toBe(false);
  });

  it('6: off means finished: every answer is false, and a piece on the screen is gone at once', () => {
    const s = screen();
    const log = [];
    const leave = vi.fn();
    s.joy.offer(piece(log, { id: 'marble', kind: 'idle', place: 'wave', ms: 5000, leave }));
    s.still = true;
    pass(100);
    expect(log).toEqual(['marble plays', 'marble still']);
    expect(leave).not.toHaveBeenCalled(); // no fade: nothing moves
    for (const kind of ['arrival', 'idle', 'number']) for (const size of ['small', 'big']) expect(s.joy.offer(piece(log, { id: 'x', kind, size }))).toBe(false);
    expect([log.length, s.writes.length]).toEqual([2, 0]);
  });

  it('7: nothing leaks: what a piece kept is taken away however it ends, the last one first', () => {
    const s = screen();
    const gone = [];
    const kept = () => {
      gone.length = 0;
      return (p) => {
        const el = { remove: () => gone.push('element') };
        expect(p.keep(el)).toBe(el);
        p.keep({ cancel: () => gone.push('animation'), remove: () => gone.push('never') });
        p.keep(() => gone.push('function'));
      };
    };
    const ways = {
      done: () => pass(1000), 'done early': () => s.joy.done('name'), cancel: () => s.joy.cancel(), calm: () => { s.calm = true; pass(100); }, still: () => { s.still = true; pass(100); },
    };
    for (const [way, end] of Object.entries(ways)) {
      expect(s.joy.offer({ id: 'name', place: 'name', ms: 1000, play: kept() })).toBe(true);
      expect(vi.getTimerCount(), 'one timer for a piece').toBe(1);
      end();
      expect(gone, way).toEqual(['function', 'animation', 'element']);
      expect(vi.getTimerCount(), way).toBe(0);
      s.calm = false;
      s.still = false;
    }
    // Something handed over too late goes at once.
    let late;
    s.joy.offer({ id: 'name', place: 'name', ms: 100, play: (p) => { late = p; } });
    pass(100);
    const remove = vi.fn();
    late.keep({ remove });
    late.at(50, remove);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('7: 200 times over, and nothing is left', () => {
    const s = screen();
    let up = 0;
    let ends = 0;
    for (let i = 0; i < 200; i += 1) {
      s.joy.offer({ id: 'marble', kind: 'idle', place: 'wave', ms: 5900, play: (p) => { up += 1; p.keep(() => { up -= 1; }); p.at(4950, () => { up += 1; p.keep(() => { up -= 1; }); }); }, end: () => { ends += 1; } });
      s.joy.offer({ id: 'count', kind: 'number', place: 'count', ms: 850, end: () => { ends += 1; } });
      if (i % 3 === 0) { pass(2000); s.joy.offer({ id: 'name', place: 'name', ms: 1820, end: () => { ends += 1; } }); }
      if (i % 5 === 0) s.joy.cancel();
      pass(12000);
      expect([up, s.joy.playing, vi.getTimerCount()]).toEqual([0, null, 0]);
    }
    expect(ends).toBe(200 * 2 + 67);
  });

  it('7: the steps of a piece run on its one timer, in order, and none after it was cut short', () => {
    const s = screen();
    const log = [];
    s.joy.offer({ id: 'marble', kind: 'idle', place: 'wave', ms: 1000, play: (p) => { p.at(730, () => log.push('sinks')); p.at(250, () => log.push('rolls')); p.at(2000, () => log.push('never')); } });
    expect(vi.getTimerCount()).toBe(1);
    pass(249);
    expect(log).toEqual([]);
    pass(1);
    expect(log).toEqual(['rolls']);
    s.joy.cancel();
    pass(3000);
    expect(log).toEqual(['rolls']);
    s.joy.offer({ id: 'marble', kind: 'idle', place: 'wave', ms: 1000, play: (p) => { p.at(730, () => log.push('sinks')); p.at(2000, () => log.push('never')); } });
    pass(5000);
    expect(log).toEqual(['rolls', 'sinks']);
  });

  it('7: a piece that was slow to start still gets its whole time', () => {
    const s = screen();
    const log = [];
    s.joy.offer(piece(log, { id: 'big-paper', place: 'sides', ms: 1000, play: (p) => { p.at(500, () => log.push('half way')); vi.setSystemTime(Date.now() + 120); } }));
    pass(499);
    expect(log).toEqual(['big-paper plays']);
    pass(1);
    expect(log.slice(1)).toEqual(['half way']);
    pass(499);
    expect(s.joy.playing).toBe('big-paper');
    pass(1);
    expect(log.slice(2)).toEqual(['big-paper done']);
  });

  it('8: a piece that breaks never breaks the screen, at any point', () => {
    const boom = () => { throw new Error('Micah'); };
    const quiet = ['log', 'warn', 'error', 'info'].map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    const breaks = {
      play: { play: (p) => { p.keep(gone); boom(); } },
      step: { play: (p) => { p.keep(gone); p.at(50, boom); } },
      leave: { play: (p) => { p.keep(gone); }, leave: boom },
    };
    let left = 0;
    function gone() { left += 1; }
    for (const [where, o] of Object.entries(breaks)) {
      const s = screen();
      const ended = [];
      expect(s.joy.offer({ id: 'marble', kind: 'idle', place: 'wave', ms: 1000, end: (why) => ended.push(why), ...o })).toBe(true);
      pass(60);
      s.joy.cancel();
      expect([where, ended, s.joy.playing, s.broke]).toEqual([where, ['error'], null, ['marble']]);
      expect(s.joy.offer(piece([], { id: 'name', ms: 100 })), 'the screen goes on').toBe(true);
      pass(100);
    }
    expect(left).toBe(3);
    const s = screen();
    s.joy.offer({ id: 'marble', kind: 'idle', place: 'wave', ms: 100, play: (p) => { p.keep({ remove: boom }); p.keep(gone); }, end: boom });
    pass(100);
    expect([s.joy.playing, left]).toEqual([null, 4]);
    for (const spy of quiet) { expect(spy).not.toHaveBeenCalled(); spy.mockRestore(); }
  });

  it('8: a piece that ends itself, or clears the screen, and then breaks is still over only once', () => {
    for (const [how, why] of [['done', 'done'], ['cancel', 'cancel']]) {
      const s = screen();
      const ended = [];
      const gone = vi.fn();
      expect(s.joy.offer({ id: 'name', place: 'name', ms: 1000, play: (p) => { p.keep(gone); s.joy[how]('name'); p.at(10, gone); throw new Error('no'); }, end: (w) => { ended.push(w); s.joy.done('name'); } })).toBe(true);
      pass(2000);
      expect([how, ended, s.joy.playing]).toEqual([how, [why], null]);
      expect(gone).toHaveBeenCalledTimes(1);
    }
  });

  it('8: a page that cannot answer is quiet', () => {
    const boom = () => { throw new Error('no'); };
    for (const more of [{ still: boom }, { calm: boom }, { places: { name: boom } }]) expect(screen(more).joy.offer(piece([], { id: 'name' }))).toBe(false);
    const s = screen({ date: boom });
    expect([1, 2].map(() => { const said = s.joy.offer(piece([], { id: 'big-paper', size: 'big', ms: 100 })); pass(100); return said; })).toEqual([true, false]);
  });

  it('is told when more joins a piece (one square for each child of a family)', () => {
    const s = screen();
    const log = [];
    expect(s.joy.longer('squares', 500)).toBe(false);
    s.joy.offer(piece(log, { id: 'squares', ms: 740 }));
    pass(600);
    expect(s.joy.longer('squares', 860)).toBe(true);
    pass(859);
    expect(s.joy.playing).toBe('squares');
    pass(1);
    expect(log).toEqual(['squares plays', 'squares done']);
    // Never shorter than it was.
    s.joy.offer(piece(log, { id: 'squares', ms: 740 }));
    s.joy.longer('squares', 100);
    pass(739);
    expect(s.joy.playing).toBe('squares');
    pass(1);
  });

  it('cancel() clears the screen: what plays, and the numbers that waited', () => {
    const s = screen();
    const log = [];
    expect(s.joy.cancel()).toBe(null);
    s.joy.offer(piece(log, { id: 'name' }));
    s.joy.offer(piece(log, { id: 'count', kind: 'number', place: 'count' }));
    expect(s.joy.cancel()).toBe('name');
    pass(5000);
    expect(log).toEqual(['name plays', 'count cancel', 'name cancel']);
  });

  it('cancel() called again from the end of a number that waited: each is told once', () => {
    const s = screen();
    const log = [];
    s.joy.offer(piece(log, { id: 'name' }));
    for (const id of ['cubbies', 'sparks']) s.joy.offer(piece(log, { id, kind: 'number', place: 'count', end: () => s.joy.cancel() }));
    s.joy.cancel();
    pass(3000);
    expect(log.sort()).toEqual(['cubbies cancel', 'name cancel', 'name plays', 'sparks cancel']);
  });

  it('a piece without an end is never started, and a clock put back never holds the screen', () => {
    const s = screen();
    for (const ms of [0, -5, NaN, Infinity, undefined]) expect(s.joy.offer({ id: 'x', place: 'name', ms })).toBe(false);
    const log = [];
    s.joy.offer(piece(log, { id: 'count', kind: 'number', place: 'count', ms: 850 }));
    vi.setSystemTime(new Date(TONIGHT.getTime() - 3600e3));
    pass(100);
    expect(log).toEqual(['count plays', 'count done']);
    s.joy.offer(piece(log, { id: 'count', kind: 'number', place: 'count', ms: 850 }));
    pass(100);
    expect(log).toHaveLength(3);
    pass(850);
  });

  it('a page asleep (its timers late) still ends the piece, with its steps', () => {
    const s = screen();
    const log = [];
    s.joy.offer(piece(log, { id: 'marble', kind: 'idle', place: 'wave', ms: 5900, play: (p) => p.at(4950, () => log.push('sinks')) }));
    vi.setSystemTime(TONIGHT.getTime() + 60000);
    pass(100);
    expect(log).toEqual(['marble plays', 'sinks', 'marble done']);
  });
});

describe('a count on a screen', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(TONIGHT); });
  afterEach(() => { expect(vi.getTimerCount()).toBe(0); vi.useRealTimers(); });
  /** The page: what its number says, and each turn that was drawn over it. */
  const page = () => {
    const s = screen();
    const log = [];
    const count = joy.createCount({ joy: s.joy, id: 'count', place: 'count', show: (n) => log.push(n), turn: ({ from, to, extraTurn, piece: p }) => { log.push(`${from} to ${to}${extraTurn ? ', twice' : ''}`); p.keep(() => log.push('copy gone')); } });
    return { ...s, s, log, count };
  };

  it('shows the first number plainly, then turns it over, the real number already under the copy', () => {
    const { log, count } = page();
    count.set(null);
    count.set(28);
    count.set(28);
    expect(log).toEqual([28]);
    count.set(29);
    expect(log.slice(1)).toEqual([29, '28 to 29']);
    vi.advanceTimersByTime(850);
    expect(log.slice(3)).toEqual(['copy gone']);
  });

  it('several at once: one turn, from the number shown to the newest, and the tenth child turns twice', () => {
    const { log, count, joy: director } = page();
    count.set(27);
    director.offer({ id: 'name', place: 'name', ms: 1000 });
    count.set(28);
    count.set(29);
    count.set(30);
    expect([log, count.shown]).toEqual([[27], 27]); // the old one stands while the name is up
    vi.advanceTimersByTime(1100);
    expect(log.slice(1)).toEqual([30, '27 to 30, twice']);
    vi.advanceTimersByTime(1799);
    expect(log).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(log.at(-1)).toBe('copy gone');
  });

  it('one more while it is turning: this turn runs out, the next is from there, 2 s after it; the same number again is no news', () => {
    const { log, count } = page();
    count.set(28);
    count.set(29);
    vi.advanceTimersByTime(300);
    count.set(29);
    count.set(30);
    expect(log).toEqual([28, 29, '28 to 29']);
    vi.advanceTimersByTime(1699);
    expect([log.slice(3), count.shown]).toEqual([['copy gone'], 29]);
    vi.advanceTimersByTime(1);
    expect(log.slice(4)).toEqual([30, '29 to 30, twice']);
    vi.advanceTimersByTime(3000);
  });

  it('a number going down just changes, whatever was turning or waiting', () => {
    const { log, count, joy: director } = page();
    count.set(20);
    count.set(21);
    count.set(20);
    expect(log.slice(1)).toEqual([21, '20 to 21', 'copy gone', 20]);
    director.offer({ id: 'name', place: 'name', ms: 1000 });
    count.set(22);
    count.set(19);
    vi.advanceTimersByTime(3000);
    expect(log.slice(5)).toEqual([19]);
    // One more and one undone while a name is up: there is nothing to turn.
    director.offer({ id: 'name', place: 'name', ms: 1000 });
    count.set(20);
    count.set(19);
    vi.advanceTimersByTime(3000);
    expect(log.slice(6)).toEqual([]);
    count.set(null);
    expect(log.at(-1)).toBe(null);
  });

  it('calm, still or no place for it: the number just changes, and is never left behind', () => {
    const { s, log, count, joy: director } = page();
    count.set(5);
    s.calm = true;
    count.set(6);
    s.calm = false;
    s.still = true;
    count.set(7);
    s.still = false;
    s.empty.count = false;
    count.set(8);
    s.empty.count = true;
    expect(log).toEqual([5, 6, 7, 8]);
    director.offer({ id: 'name', place: 'name', ms: 1000 });
    count.set(9);
    s.calm = true;
    vi.advanceTimersByTime(300);
    expect(log.slice(4)).toEqual([9]);
    // One that waited and is then refused at the door shows the newest number too.
    s.calm = false;
    director.offer({ id: 'name', place: 'name', ms: 1000 });
    count.set(11);
    s.calm = true;
    count.set(12);
    expect(log.slice(5)).toEqual([12]);
    s.calm = false;
    vi.advanceTimersByTime(5000);
    expect([log.slice(5), count.shown]).toEqual([[12], 12]);
  });

  it('a turn that breaks leaves the right number', () => {
    const s = screen();
    const log = [];
    const count = joy.createCount({ joy: s.joy, id: 'count', place: 'count', show: (n) => log.push(n), turn: () => { throw new Error('no'); } });
    count.set(1);
    count.set(2);
    expect([log, count.shown, s.broke]).toEqual([[1, 2], 2, ['count']]);
    vi.advanceTimersByTime(3000);
  });
});
