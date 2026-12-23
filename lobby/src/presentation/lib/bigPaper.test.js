import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WIND_UP, cutPaper, isTonight, letterHop } from './bigPaper.js';
import { CLUB_ORDER, KIT_CLUBS } from './kit.js';
import markBacks from './markBacks.json';

// Move 4 of the joyful moves (docs/rules/joy.md): the numbers of the big paper.
// How the paper itself flies is shared/joy.js flutter's and tested there.

const WALL = { width: 1920, height: 1080, u: 19.2 };
/** Where each key of a sheet has its middle, in px. */
const path = (s) => s.move.keyframes.map(({ transform }) => {
  const [, x, y, turn] = /translate\((.+)px, (.+)px\) rotate\((.+)deg\)/.exec(transform).map(Number);
  const [left, top, w, h] = ['left', 'top', 'width', 'height'].map((k) => parseFloat(s.style[k]));
  return { x: left + w / 2 + x, y: top + h / 2 + y, turn, reach: Math.hypot(w, h) / 2 };
});

describe('the big paper', () => {
  it('is twenty-four sheets in the six club colours, the deep shade on the back', () => {
    const { sheets } = cutPaper(WALL);
    expect(sheets).toHaveLength(24);
    for (const id of CLUB_ORDER) expect(sheets.filter((s) => s.front === KIT_CLUBS[id].primary && s.back === KIT_CLUBS[id].deep)).toHaveLength(4);
  });

  it('waits for the wind-up and is off the wall by 10.4 s of the welcome', () => {
    const { sheets, ms } = cutPaper(WALL);
    for (const s of sheets) {
      expect(s.move.options.delay).toBe(WIND_UP);
      expect(s.face.options.delay).toBe(WIND_UP);
      expect(s.other.options.delay).toBe(WIND_UP);
      expect(WIND_UP + s.move.options.duration).toBeLessThanOrEqual(ms);
      const steps = path(s);
      for (const end of [steps[0], steps.at(-1)]) expect(end.y - end.reach).toBeGreaterThanOrEqual(1080 - 1);
    }
    expect(5520 + ms).toBeLessThanOrEqual(10_400);
  });

  it.each([
    ['16:9', WALL],
    ['wider than 16:9', { width: 2560, height: 1080, u: 19.2 }],
    ['4:3', { width: 1024, height: 768, u: 10.24 }],
  ])('keeps to the two sides and comes from the foot of a wall that is %s', (_, wall) => {
    const edge = (wall.width - 100 * wall.u) / 2;
    const { sheets } = cutPaper(wall);
    const sides = sheets.map((s) => {
      const steps = path(s);
      expect(steps[0].y).toBeGreaterThan(wall.height);
      const at = steps.map((p) => (p.x - edge) / wall.u);
      const left = at[0] < 50;
      // The words are between 25 and 75: only a corner of a sheet at the end of its swing comes near.
      for (const x of at) expect(left ? x : 100 - x).toBeLessThan(24.6);
      return left;
    });
    expect(sides.filter(Boolean)).toHaveLength(12);
  });

  it('falls up on Backwards Night, and hangs as it always does', () => {
    const down = cutPaper(WALL).sheets.map(path);
    const up = cutPaper({ ...WALL, up: true }).sheets.map(path);
    up.forEach((steps, i) => {
      expect(steps[0].y + steps[0].reach).toBeLessThanOrEqual(1);
      expect(steps.at(-1).y + steps.at(-1).reach).toBeLessThanOrEqual(1);
      expect(steps.map((p) => p.turn)).toEqual(down[i].map((p) => p.turn));
      steps.forEach((p, k) => {
        expect(p.x).toBeCloseTo(down[i][k].x, 1);
        expect(p.y).toBeCloseTo(1080 - down[i][k].y, 1);
      });
    });
  });

  it('is cut once for a wall, and again for another', () => {
    const first = cutPaper(WALL);
    expect(cutPaper({ ...WALL })).toBe(first);
    expect(cutPaper({ ...WALL, up: true })).not.toBe(first);
    expect(cutPaper({ width: 1280, height: 720, u: 12.8 })).not.toBe(first);
  });

  it('WELCOME hops one letter after another and is at rest again', () => {
    for (let i = 0; i < 7; i += 1) {
      const hop = letterHop(i);
      expect(hop.dur).toBe(230 + i * 62 + 820);
      for (const [k, rest] of [['y', 0], ['scaleX', 1], ['scaleY', 1]]) {
        expect(hop[k][0][1]).toBe(rest);
        expect(hop[k].at(-1)[1]).toBe(rest);
      }
      expect(Math.min(...hop.y.map(([, v]) => v))).toBe(-0.9);
    }
  });
});

describe('the black shape behind each club mark', () => {
  it.each(CLUB_ORDER)('%s: has the mark\'s own shape', (id) => {
    const svg = readFileSync(resolve(process.cwd(), `../shared/brand/logos/${id}-white.svg`), 'utf8');
    const [, , w, h] = /viewBox="([^"]+)"/.exec(svg)[1].split(/[ ,]+/).map(Number);
    // Another mark needs another trace: demo/src/tools/mark-backs.mjs made these.
    expect(markBacks[id].w / markBacks[id].h).toBeCloseTo(w / h, 1);
    expect(markBacks[id].d).toMatch(/^M/);
  });
});

describe('whether it is the night\'s own welcome', () => {
  const at = (iso) => isTonight(new Date(iso));
  it('is from a quarter of an hour before the ceremony on a club night', () => {
    expect(at('2027-01-06T17:45:00')).toBe(true); // a leader starts early
    expect(at('2027-01-06T18:00:00')).toBe(true);
    expect(at('2027-01-06T19:20:00')).toBe(true);
  });
  it('is not while somebody tries the slides out', () => {
    expect(at('2027-01-06T17:44:00')).toBe(false);
    expect(at('2027-01-05T18:00:00')).toBe(false); // a Tuesday
  });
});
