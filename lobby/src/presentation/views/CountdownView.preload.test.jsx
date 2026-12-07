import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';

// The grand welcome film is 21 MB: CountdownView fetches it in the last two
// minutes of a film week, but never on a low-power screen (GrandWelcome skips
// the video there, so the download would be wasted).
const low = { on: false };
vi.mock('../hooks/useLowPower.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, useLowPower: () => low.on };
});
vi.mock('../hooks/useWeather.js', () => ({ useWeather: () => 'clear', useWeatherReading: () => null }));
vi.mock('../hooks/useCalendarEvents.js', () => ({ useCalendarEvents: () => [] }));
vi.mock('../lib/stingers.js', () => ({ playStinger: vi.fn() }));
vi.mock('../lib/grandWelcomeFilm.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, FILM: { ...real.FILM, preloadSec: 120 }, preloadFilm: vi.fn() };
});
vi.mock('../../../../shared/grandWelcomeWeek.js', async (importOriginal) => {
  const real = await importOriginal();
  return { ...real, welcomeStyle: () => 'film' };
});

import { preloadFilm } from '../lib/grandWelcomeFilm.js';
import { CountdownView } from './CountdownView.jsx';

const TARGET = new Date('2027-01-06T18:00:00');
const nowFor = (seconds) => new Date(TARGET.getTime() - seconds * 1000);

describe('CountdownView film preload', () => {
  beforeEach(() => { vi.clearAllMocks(); low.on = false; });
  afterEach(cleanup);

  it('preloads the grand welcome film in the last two minutes of a film week', () => {
    render(<CountdownView now={nowFor(60)} target={TARGET} theme={null} onSkip={() => {}} />);
    expect(preloadFilm).toHaveBeenCalled();
  });

  it('does not preload the film on a low-power screen', () => {
    low.on = true;
    render(<CountdownView now={nowFor(60)} target={TARGET} theme={null} onSkip={() => {}} />);
    expect(preloadFilm).not.toHaveBeenCalled();
  });
});
