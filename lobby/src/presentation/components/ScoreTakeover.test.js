import { describe, expect, it } from 'vitest';
import { MORE_SPARKS, SPARKS, takeoverWordU } from './ScoreTakeover.jsx';

// The big word on a point (2026-12-22: YELLOW +1! and LEADERS +1! ran off both sides of the
// wall). Widths are Paytone One's own, in em (its advance widths: jsdom has no canvas to measure with).
const EM = {
  'RED +1!': 3.533, 'BLUE +1!': 4.118, 'YELLOW +1!': 5.555, 'GREEN +1!': 4.778,
  'BOYS +1!': 4.19, 'GIRLS +1!': 4.303, 'LEADERS +1!': 5.921, 'KIDS +1!': 3.925, 'LEADERS +10!': 6.6,
};

describe('the takeover word', () => {
  it('every team fits the wall, at every step of a streak, with room for its shadow', () => {
    for (const em of Object.values(EM)) {
      for (const run of [0, 1, 2, 3, 4, 9]) expect(takeoverWordU(em, 1, run) * em).toBeLessThanOrEqual(93.001);
      expect(takeoverWordU(em, 1, 1) * em).toBeLessThanOrEqual(84.001);
    }
  });

  it('RED and BLUE keep the size they had', () => {
    expect(takeoverWordU(EM['RED +1!'], 1, 1)).toBe(19);
    expect(takeoverWordU(EM['BLUE +1!'], 1, 1)).toBe(19);
  });

  it('every word still grows with each point of a streak, up to four', () => {
    for (const em of Object.values(EM)) {
      const sizes = [1, 2, 3, 4].map((run) => takeoverWordU(em, 1, run));
      for (let i = 1; i < 4; i += 1) expect(sizes[i]).toBeGreaterThan(sizes[i - 1]);
      expect(takeoverWordU(em, 1, 7)).toBe(sizes[3]);
    }
  });

  it('teams sharing the wall stay inside their own bands', () => {
    for (const count of [2, 3, 4]) for (const em of Object.values(EM)) expect(takeoverWordU(em, count) * em).toBeLessThanOrEqual((100 / count) * 0.9);
  });
});

/** A sparkle's box in percent of a 16:9 wall, `scale` and the box's height (in units) as drawn. */
const boxOf = (p, scale = 1, h = 56.25) => {
  const w = p.s * scale;
  const t = (w / h) * 100;
  const x = 'left' in p ? p.left : 100 - p.right - w;
  const y = 'top' in p ? p.top : 100 - p.bottom - t;
  return { x0: x, x1: x + w, y0: y, y1: y + t };
};
const touches = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
/** The word's ink (caps, 0.70em tall in a 0.93em line) of a takeover: centred in a column with its total, a streak's call and the lead's stamp. */
const wordBox = (em, run, lead) => {
  const size = takeoverWordU(em, 1, run);
  const stamp = lead ? 14.1 : 0;
  const column = stamp + size * 0.93 + 2 + 8.4 + (run >= 2 ? 1.6 + (run >= 4 ? 7.5 : run === 3 ? 6.7 : 5.8) : 0);
  const top = (56.25 - column) / 2 + stamp;
  const pc = (u) => (u / 56.25) * 100;
  return { x0: 50 - (size * em) / 2, x1: 50 + (size * em) / 2 + 0.7, y0: pc(top + size * 0.03), y1: pc(top + size * 0.78) };
};

describe('the sparkles', () => {
  it('never touch the word, whatever the team, the streak or the lead', () => {
    for (const [word, em] of Object.entries(EM)) {
      for (const run of [1, 2, 3, 4]) {
        for (const lead of [false, true]) {
          const all = (run >= 3 ? [...SPARKS, ...MORE_SPARKS] : SPARKS).filter((p) => !(lead && p.mid));
          for (const p of all) expect(touches(boxOf(p), wordBox(em, run, lead)), `${word} run ${run} lead ${lead} spark ${p.d}`).toBe(false);
        }
      }
    }
  });

  it('never touch TAKES THE LEAD!', () => {
    for (const p of [...SPARKS, ...MORE_SPARKS].filter((x) => !x.mid)) expect(touches(boxOf(p), { x0: 12, x1: 88, y0: 2, y1: 38 }), `spark ${p.d}`).toBe(false);
  });

  it('keep off a bracket round\'s name on its band', () => {
    // THIRD PLACE is the widest (10.5u); FINAL the tallest (21u) on its taller, gold band.
    for (const p of SPARKS) expect(touches(boxOf(p, 0.7, 30.4), { x0: 16, x1: 84, y0: 28, y1: 63 }), `spark ${p.d}`).toBe(false);
    for (const p of [...SPARKS, ...MORE_SPARKS]) expect(touches(boxOf(p, 0.7, 38.2), { x0: 19, x1: 81, y0: 18, y1: 74 }), `final spark ${p.d}`).toBe(false);
  });
});
