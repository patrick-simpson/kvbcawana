import { describe, expect, it } from 'vitest';
import { CLUB_ORDER, KIT_CLUBS } from './kit.js';
import { DUR } from './motion-tokens.js';
import { CLUB_SWEEP_SEC, SWEEP_TOTAL, clubSweepWaves, sweepWaves } from './sweep.js';

describe('the club-colour sweep', () => {
  it('is the six club colours, youngest first, from the kit', () => {
    const waves = sweepWaves();
    expect(waves.map((w) => w.club)).toEqual(CLUB_ORDER);
    expect(waves.map((w) => w.color)).toEqual(CLUB_ORDER.map((id) => KIT_CLUBS[id].primary));
  });

  it('stacks each wave a little shorter and a step later than the one behind it', () => {
    const waves = sweepWaves();
    for (let i = 1; i < waves.length; i++) {
      expect(waves[i].heightPct).toBeLessThan(waves[i - 1].heightPct);
      expect(waves[i].delay).toBeGreaterThan(waves[i - 1].delay);
      expect(waves[i].flip).toBe(!waves[i - 1].flip);
    }
  });

  it('crosses the wall once and rests OFF it (which is where ?vr=1 leaves it)', () => {
    for (const w of sweepWaves(1)) expect([w.from, w.to]).toEqual(['-110%', '110%']);
    for (const w of sweepWaves(-1)) expect([w.from, w.to]).toEqual(['110%', '-110%']);
  });

  it('is over inside a second and a half', () => {
    expect(SWEEP_TOTAL).toBeCloseTo(0.12 + 5 * 0.045 + DUR.sweep);
    expect(SWEEP_TOTAL).toBeLessThan(1.5);
  });
});

describe('the sweep from one club\'s game time to the next', () => {
  const waves = clubSweepWaves({ id: 'sparks', color: '#C8102E', tint: '#F6C6CC', deep: '#7A0A1C' });

  it('is the next club\'s own colours, and rests off the wall', () => {
    expect(waves.map((w) => w.color)).toEqual(['#7A0A1C', '#C8102E', '#F6C6CC']);
    for (const w of waves) expect([w.from, w.to]).toEqual(['-100%', '110%']);
  });

  it('is gone inside 0.8 seconds', () => {
    expect(Math.max(...waves.map((w) => w.delay)) + CLUB_SWEEP_SEC).toBeLessThan(0.8);
  });
});
