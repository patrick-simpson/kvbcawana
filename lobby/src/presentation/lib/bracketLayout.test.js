import { describe, expect, it } from 'vitest';
import { bracketView, makeBracket } from '../../../../shared/scoreboard.js';
import { BRACKET_AREA, BRACKET_FRAME, bracketLayout } from './bracketLayout.js';

const ALL = ['blue', 'red', 'yellow', 'green', 'boys', 'girls', 'leaders', 'kids'];
const lay = (n, third = false) => {
  const view = bracketView(makeBracket({ id: 1, club: 'tnt', teams: ALL.slice(0, n), third }));
  return { view, l: bracketLayout(view) };
};

describe('the bracket on the projector frame', () => {
  it('gives every match a box inside the frame and never overlaps two boxes', () => {
    for (let n = 2; n <= 8; n++) {
      for (const third of [false, true]) {
        const { l } = lay(n, third);
        const boxes = Object.values(l.boxes);
        for (const b of boxes) {
          expect(b.x).toBeGreaterThanOrEqual(0);
          expect(b.x + b.w).toBeLessThanOrEqual(BRACKET_FRAME.w);
          expect(b.y).toBeGreaterThanOrEqual(BRACKET_AREA.y - 1);
          expect(b.y + b.h).toBeLessThanOrEqual(BRACKET_FRAME.h);
        }
        for (const a of boxes) {
          for (const c of boxes) {
            if (a === c) continue;
            const apart = a.x + a.w <= c.x || c.x + c.w <= a.x || a.y + a.h <= c.y || c.y + c.h <= a.y;
            expect(apart, `${n} teams: ${a.id} and ${c.id}`).toBe(true);
          }
        }
      }
    }
  });

  it('puts a match between its two feeders, first round on the left and the final on the right', () => {
    const { l } = lay(8);
    expect(l.boxes.r1m0.cy).toBeCloseTo((l.boxes.r0m0.cy + l.boxes.r0m1.cy) / 2);
    expect(l.boxes.r2m0.cy).toBeCloseTo((l.boxes.r1m0.cy + l.boxes.r1m1.cy) / 2);
    expect(l.boxes.r0m0.x).toBeLessThan(l.boxes.r1m0.x);
    expect(l.boxes.r1m0.x).toBeLessThan(l.boxes.r2m0.x);
    expect(l.boxes.r0m0.cy).toBeLessThan(l.boxes.r0m1.cy);
  });

  it('draws one line from every match but the final to its next match', () => {
    const { view, l } = lay(8, true);
    expect(l.lines).toHaveLength(6);
    expect(l.lines.map((x) => x.from).sort()).toEqual(['r0m0', 'r0m1', 'r0m2', 'r0m3', 'r1m0', 'r1m1']);
    expect(l.lines.find((x) => x.from === 'r0m3').to).toBe('r1m1');
    expect(l.lines[0].d).toMatch(/^M [\d.]+ [\d.]+ H [\d.]+ V [\d.]+ H [\d.]+$/);
    expect(l.heads.map((h) => h.label)).toEqual(['QUARTER-FINAL', 'SEMI-FINAL', 'FINAL']);
    expect(view.thirdMatch).not.toBeNull();
    expect(l.boxes.third.third).toBe(true);
    expect(l.thirdHead).not.toBeNull();
  });

  it('THIRD PLACE stands clear between the final and its own match, ring and all', () => {
    const LINE = 2.4;
    const RING = 1;
    for (let n = 4; n <= 8; n++) {
      const { view, l } = lay(n, true);
      const fin = l.boxes[view.rounds.at(-1).matches[0].id];
      expect(l.thirdHead.y, `${n} teams`).toBeGreaterThan(fin.y + fin.h + RING + 0.5);
      expect(l.thirdHead.y + LINE, `${n} teams`).toBeLessThan(l.boxes.third.y - RING);
    }
  });

  it('two teams are one big final', () => {
    const { l } = lay(2);
    expect(Object.keys(l.boxes)).toEqual(['r0m0']);
    expect(l.lines).toHaveLength(0);
    expect(l.boxes.r0m0.w).toBe(40);
  });
});
