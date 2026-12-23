import { describe, it, expect } from 'vitest';
import { sample } from '../../../shared/joy.js';
import { HIT, landings, paintPlan, waveHit } from './paint.js';
import { PAINT_MS } from './lobbyMotion.js';

// Move 8 of the joyful moves (docs/rules/joy.md): the drop of paint, as
// numbers. When it plays: ManualSlideshow.paint.test.jsx.

/** Screens, u: the TV, a 4:3 projector, a squarer window, a wide one. */
const SCREENS = [[100, 56.25], [133.33 * 0.75, 75], [100, 80], [140, 56.25]].map(([width, height]) => ({ width, height }));

/** The outline as a polygon (the points the curve goes through), in the shape's own 240 x 120 box. */
const polygon = (d) => [...d.matchAll(/(?:[ML]|Q[-\d.,]+ )([-\d.]+),([-\d.]+)/g)].map(([, x, y]) => [Number(x), Number(y)]);
const inside = (pts, x, y) => {
  let is = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const [[xi, yi], [xj, yj]] = [pts[i], pts[j]];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) is = !is;
  }
  return is;
};
/** Is this place under the paint `ms` after the move began? */
const painted = (plan, polys, x, y, ms) => plan.shapes.some(({ track }, i) => {
  const s = sample(track, ms - plan.well);
  if (!(s.scaleX > 0.01)) return false;
  // The box is 2.4 reaches wide, stretched about the middle of its foot.
  return inside(polys[i], 120 + ((x - plan.mid.x) / plan.reach) * (100 / s.scaleX), 120 + ((y - plan.mid.y) / plan.reach) * (100 / s.scaleY));
});

describe('the drop of paint', () => {
  it('keeps the approved demo\'s times on a TV', () => {
    const plan = paintPlan(SCREENS[0]);
    expect(HIT).toBe(990);
    expect(plan.well).toBe(1035);
    expect(plan.full).toBeGreaterThan(1950);
    expect(plan.full).toBeLessThan(2100);
    expect(plan.full + 1100).toBeLessThan(PAINT_MS);
    expect(plan.crown).toHaveLength(9);
  });

  it('hangs from the corner, then falls onto the wave, and never moves up again', () => {
    const { drop } = paintPlan(SCREENS[0]);
    const y = (ms) => sample(drop.track, ms).y;
    for (let ms = 20; ms <= HIT; ms += 20) expect(y(ms)).toBeGreaterThanOrEqual(y(ms - 20));
    expect(y(560) - y(300)).toBeLessThan(2); // it hangs
    expect(y(HIT) - y(560)).toBeGreaterThan(30); // it falls
  });

  it('has filled the whole screen when the old slide goes, on a screen of any shape', () => {
    for (const screen of SCREENS) {
      const plan = paintPlan(screen);
      const polys = plan.shapes.map((s) => polygon(s.d));
      for (let x = 0; x <= 10; x += 1) {
        for (let y = 0; y <= 9; y += 1) expect([x, y, painted(plan, polys, (screen.width * x) / 10, (plan.mid.y - 1) * (y / 9), plan.full)]).toEqual([x, y, true]);
      }
    }
  });

  it('when() never says a place is covered before the paint is there, nor long after', () => {
    for (const screen of SCREENS) {
      const plan = paintPlan(screen);
      const polys = plan.shapes.map((s) => polygon(s.d));
      for (const [x, y] of [[0.2, 0.3], [0.5, 0.3], [0.8, 0.3], [0.3, 0.6], [0.5, 0.6], [0.8, 0.6]].map(([a, b]) => [a * screen.width, b * screen.height])) {
        const at = plan.when(x, y);
        expect(painted(plan, polys, x, y, at + 17)).toBe(true);
        expect(painted(plan, polys, x, y, at - 200)).toBe(false);
      }
    }
  });

  it('the wave it hits is at rest again, its foot never off the bottom of the screen', () => {
    const t = waveHit(9);
    expect(sample(t, t.dur)).toMatchObject({ y: 0, scaleX: 1, scaleY: 1 });
    for (let ms = 0; ms <= t.dur; ms += 10) {
      const s = sample(t, ms);
      expect(s.y + (s.scaleY * 9) / 2).toBeCloseTo(4.5, 1);
    }
  });
});

describe('when the new words land', () => {
  const when = (x) => 1000 + x * 10;
  const piece = (x, y, extra = {}) => ({ kind: 'word', x, y, w: 10, h: 8, row: false, ...extra });

  it('each once the paint has passed its right end, in reading order, 60 ms apart at the least', () => {
    expect(landings([piece(20, 10), piece(32, 10), piece(10, 20), piece(22, 20)], when)).toEqual([1300, 1420, 1480, 1540]);
  });

  it('a row of the read layout comes together, once its last word is clear', () => {
    const row = { row: true, kind: 'line' };
    expect(landings([piece(10, 10, row), piece(25, 10, row), piece(40, 10, row), piece(10, 20, row), piece(25, 20, row)], when)).toEqual([1500, 1500, 1500, 1560, 1560]);
  });

  it('no words, nothing to land', () => { expect(landings([], when)).toEqual([]); });
});
