import { describe, expect, it } from 'vitest';
import { TIME_HOLD_MS, wallClock } from './wallClock.js';

const T0 = 1_800_000_000_000;
const timer = (extra = {}) => ({ id: 7, kind: 'timer', durationMs: 60000, startedAt: T0, elapsedMs: 0, ...extra });

describe('the clock on the wall', () => {
  it('nothing when no clock is up', () => {
    expect(wallClock(null, T0)).toBeNull();
    expect(wallClock(undefined, T0)).toBeNull();
  });

  it('a running timer and its TIME! stay, then the wall is given back', () => {
    const c = timer();
    expect(wallClock(c, T0 + 30000)).toBe(c);
    expect(wallClock(c, T0 + 60000)).toBe(c);
    expect(wallClock(c, T0 + 60000 + TIME_HOLD_MS - 1)).toBe(c);
    expect(wallClock(c, T0 + 60000 + TIME_HOLD_MS)).toBeNull();
    expect(wallClock(c, T0 + 40 * 60000)).toBeNull();
  });

  it('counts from the real end of a timer that was paused and started again', () => {
    const c = timer({ elapsedMs: 45000 });
    expect(wallClock(c, T0 + 15000 + 5000)).toBe(c);
    expect(wallClock(c, T0 + 15000 + TIME_HOLD_MS)).toBeNull();
  });

  it('a paused timer and a stopwatch stay as long as they are up', () => {
    const paused = timer({ startedAt: null, elapsedMs: 20000 });
    expect(wallClock(paused, T0 + 3600000)).toBe(paused);
    const watch = { id: 8, kind: 'stopwatch', durationMs: null, startedAt: T0, elapsedMs: 0 };
    expect(wallClock(watch, T0 + 3600000)).toBe(watch);
  });
});
