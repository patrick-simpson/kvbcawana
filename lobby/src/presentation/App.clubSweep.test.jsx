import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.TZ = 'America/New_York';

// One club's game time straight into the next (6:30): the next club's colours sweep across the wall
// (App.jsx gameChange, ColorSweep), and in low power it must not (CLAUDE.md "?lowPower=1 means zero
// animation"; IP-20261223-13). The clock, the sync hooks and the views are stood in for; what is
// under test is App's own rule: exactly one sweep with low power off, none with it on.

const clock = { now: new Date('2026-12-16T18:29:50') };   // a club night: T&T game time until 6:30
vi.mock('./hooks/useClock.js', () => ({ useClock: () => clock.now, currentTime: () => clock.now }));
vi.mock('./hooks/useRealtime.js', () => ({ useRealtime: () => ({ tally: null, schedule: null, socketStatus: 'connected' }) }));
vi.mock('./hooks/useCalendarSkips.js', () => ({ useCalendarSkips: () => {} }));
vi.mock('../hooks/useScoreboard.js', () => ({ useScoreboard: () => ({ board: null, finale: null, serverNow: () => Date.now() }) }));
vi.mock('../hooks/useBackwards.js', async (orig) => ({ ...(await orig()), useBackwards: () => null }));
vi.mock('../hooks/useWakeLock.js', () => ({ useWakeLock: () => {} }));
vi.mock('../hooks/useBuildReload.js', () => ({ useBuildReload: () => {} }));
vi.mock('../hooks/useScreenSync.js', async (orig) => ({
  ...(await orig()),
  useScreenSync: () => {},
  listenToProjectors: () => () => {},
}));
for (const name of ['CountdownView', 'GameTimeView', 'ScoringView', 'BracketView', 'SlideshowView', 'ShutdownView']) {
  vi.doMock(`./views/${name}.jsx`, () => ({ [name]: () => <div data-view={name} /> }));
}

const { setLowPowerPreference } = await import('./hooks/useLowPower.js');
const { App } = await import('./App.jsx');

const sweeps = (container) => container.querySelectorAll('[data-sweep]').length;

async function crossSixThirty(lowPower) {
  setLowPowerPreference(lowPower);
  clock.now = new Date('2026-12-16T18:29:50');
  const { container, rerender } = render(<App />);
  expect(container.querySelector('[data-view="GameTimeView"]')).toBeTruthy();
  expect(sweeps(container)).toBe(0);
  clock.now = new Date('2026-12-16T18:30:01');   // Sparks game time begins
  await act(async () => { rerender(<App />); });
  return container;
}

describe('the 6:30 and 7:00 club sweep', () => {
  beforeEach(() => { localStorage.clear(); });
  afterEach(() => { cleanup(); setLowPowerPreference(false); });

  it('with low power off, one game time into the next shows exactly one sweep', async () => {
    expect(sweeps(await crossSixThirty(false))).toBe(1);
  });

  it('with low power on, there is no sweep at all', async () => {
    expect(sweeps(await crossSixThirty(true))).toBe(0);
  });
});
