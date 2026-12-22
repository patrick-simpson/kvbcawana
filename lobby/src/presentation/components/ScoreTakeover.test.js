import { describe, expect, it } from 'vitest';
import { takeoverWordU } from './ScoreTakeover.jsx';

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
