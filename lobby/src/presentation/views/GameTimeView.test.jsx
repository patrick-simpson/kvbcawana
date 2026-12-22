import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { GameTimeView, countForClub } from './GameTimeView.jsx';

// The wrap-up warning is the point of this suite: the badge appears at
// the right two moments, the chime fires ONCE per flip (never again on
// a re-render — the clock re-renders every second), and both go quiet
// once the window is actually over.
vi.mock('../lib/stingers.js', () => ({ playStinger: vi.fn() }));
const { roster } = vi.hoisted(() => ({ roster: { list: [] } }));
vi.mock('../hooks/useBirthdays.js', () => ({ useBirthdays: () => roster.list }));

import { playStinger } from '../lib/stingers.js';
import { HOUSE, WARNING_TONES } from '../lib/kit.js';

const GAME_WINDOW = { kind: 'game', clubs: ['tnt'], title: 'T&T Game Time', startMin: 18 * 60 + 5 };
const ENDS_AT = new Date('2026-09-16T18:30:00');
/** `now` that leaves exactly `seconds` on the game clock. */
const nowFor = (seconds) => new Date(ENDS_AT.getTime() - seconds * 1000);

const view = (seconds) => (
  <GameTimeView now={nowFor(seconds)} window={GAME_WINDOW} endsAt={ENDS_AT} tally={null} />
);

describe('the clock in the middle', () => {
  afterEach(cleanup);
  const timer = { id: 3, kind: 'timer', durationMs: 60000, startedAt: 1000, elapsedMs: 0 };
  const withClock = (clock) => (
    <GameTimeView now={nowFor(600)} window={GAME_WINDOW} endsAt={ENDS_AT} tally={null} clock={clock} serverNow={() => 2000} />
  );

  it('a timer takes the game clock\'s place, and the game clock comes back when it goes', async () => {
    const slow = { timeout: 8000 };   // a loaded machine plays the change-over slowly
    const { container, rerender } = render(withClock(null));
    expect(container.querySelector('[data-middle="game-clock"] [data-timer]')).not.toBeNull();
    rerender(withClock(timer));
    await waitFor(() => expect(container.querySelector('[data-middle="score-clock"] .pj-score-clock')).not.toBeNull(), slow);
    // Really on the wall, not only in the page: whatever arrives late has to land by itself.
    const seen = () => [...container.querySelectorAll('[data-middle] > div')].map((el) => Number(el.style.opacity || 1));
    await waitFor(() => expect(seen()).toEqual([1, 1]), slow);
    expect(container.querySelector('[data-timer]')).toBeNull();
    expect(container.textContent).toMatch(/10:00/);   // the game clock, in the chip meanwhile
    rerender(withClock(null));
    await waitFor(() => expect(container.querySelector('[data-middle="game-clock"] [data-timer]')).not.toBeNull(), slow);
    expect(container.querySelector('.pj-score-clock')).toBeNull();
    await waitFor(() => expect(seen()).toEqual([1, 1]), slow);
  }, 30000);
});

describe('GameTimeView wrap-up warning', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it('shows no warning badge with more than two minutes left', () => {
    const { container } = render(view(121));
    expect(container.textContent).not.toMatch(/wrap it up/i);
    expect(container.textContent).not.toMatch(/line up now/i);
    expect(container.querySelector('[data-warning]')).toBeNull();
  });

  it('calls WRAP IT UP at the two-minute mark', () => {
    const { container } = render(view(120));
    expect(container.textContent).toMatch(/WRAP IT UP/);
    expect(container.querySelector('[data-warning="two-minute"]')).not.toBeNull();
  });

  it('calls LINE UP NOW for the final thirty seconds', () => {
    const { container } = render(view(30));
    expect(container.textContent).toMatch(/LINE UP NOW/);
    expect(container.querySelector('[data-warning="final-thirty"]')).not.toBeNull();
  });

  it('drops the badge once the clock reaches zero — the window is over', () => {
    const { container } = render(view(0));
    expect(container.querySelector('[data-warning]')).toBeNull();
  });

  it('keeps the rest of the screen intact while warning, the end time included', () => {
    const { container } = render(view(60));
    expect(container.textContent).toMatch(/GAME TIME/);
    expect(container.textContent).not.toMatch(/GAME TIME!/);
    // The warning chip carries the end time on its label.
    expect(container.querySelector('[data-warning]').textContent).toMatch(/GAME ENDS 6:30 PM/);
  });

  it('says when the game ends on a stepped chip in the club\'s deep shade', () => {
    const { container } = render(view(600));
    const chip = container.querySelector('[role="img"][aria-label="GAME ENDS 6:30 PM"]');
    expect(chip).not.toBeNull();
    expect(chip.querySelector('path').getAttribute('fill')).toBe('#2F8A4E');
  });

  it('paints each warning in the kit\'s own tones', () => {
    const plate = (seconds) => render(view(seconds)).container
      .querySelector('[data-warning] path').getAttribute('fill');
    expect(plate(100)).toBe(WARNING_TONES['two-minute'].plate);
    cleanup();
    expect(plate(20)).toBe(WARNING_TONES['final-thirty'].plate);
  });
});

describe('GameTimeView in the kit', () => {
  afterEach(() => {
    cleanup();
    roster.list = [];
  });

  it('shows the live tally as a CHECKED IN chip, and hides a stale one', () => {
    const tally = { counts: { 'T&T': 23 }, total: 23, at: new Date(nowFor(600).getTime() - 60_000) };
    const fresh = render(<GameTimeView now={nowFor(600)} window={GAME_WINDOW} endsAt={ENDS_AT} tally={tally} />);
    expect(fresh.container.querySelector('[aria-label="CHECKED IN 23"]')).not.toBeNull();
    cleanup();
    const stale = { ...tally, at: new Date(nowFor(600).getTime() - 11 * 60_000) };
    const old = render(<GameTimeView now={nowFor(600)} window={GAME_WINDOW} endsAt={ENDS_AT} tally={stale} />);
    expect(old.container.querySelector('[aria-label^="CHECKED IN"]')).toBeNull();
  });

  it('greets this week\'s birthdays on the hot chip, with no age anywhere', () => {
    roster.list = [{ name: 'Ivy', month: 9, day: 17, club: 'tnt' }];
    const { container } = render(view(600));
    const chip = container.querySelector('[aria-label="HAPPY BIRTHDAY Ivy"]');
    expect(chip).not.toBeNull();
    expect(chip.querySelector('path').getAttribute('fill')).toBe(HOUSE.hot);
    expect(container.textContent).not.toMatch(/\bturns\b|\byears?\b/i);
  });

  it('shows the club\'s white knockout mark (the one that reads on black)', () => {
    const { container } = render(view(600));
    const mark = [...container.querySelectorAll('img')].find((i) => i.getAttribute('alt') === 'T&T');
    expect(mark.getAttribute('src')).toMatch(/tnt-white\.svg$/);
  });
});

describe('GameTimeView warning chime', () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(cleanup);

  it('fires once per flip and never again on a re-render', () => {
    const { rerender } = render(view(130));
    expect(playStinger).not.toHaveBeenCalled();

    rerender(view(120));
    expect(playStinger).toHaveBeenCalledTimes(1);
    expect(playStinger).toHaveBeenLastCalledWith(0.5);

    // Every second of the next minute and a half re-renders this view;
    // none of those ticks may re-announce.
    for (const seconds of [119, 90, 61, 45, 31]) rerender(view(seconds));
    expect(playStinger).toHaveBeenCalledTimes(1);

    rerender(view(30));
    expect(playStinger).toHaveBeenCalledTimes(2);
    expect(playStinger).toHaveBeenLastCalledWith(1);

    for (const seconds of [29, 10, 1]) rerender(view(seconds));
    expect(playStinger).toHaveBeenCalledTimes(2);
  });

  it('keeps the red call through the last second, without sounding it again', () => {
    const { container, rerender } = render(view(1));
    expect(playStinger).toHaveBeenCalledTimes(1);
    rerender(view(0.5));   // the clock reads 0:00
    expect(container.querySelector('[data-warning="final-thirty"]').textContent).toMatch(/LINE UP NOW/);
    rerender(view(0.1));
    expect(playStinger).toHaveBeenCalledTimes(1);
  });

  it('does not announce a state the screen opened in the middle of twice', () => {
    const { rerender } = render(view(45));
    expect(playStinger).toHaveBeenCalledTimes(1);
    rerender(view(44));
    rerender(view(40));
    expect(playStinger).toHaveBeenCalledTimes(1);
  });

  it('stays silent through a window with no warning left to give', () => {
    const { rerender } = render(view(600));
    rerender(view(500));
    rerender(view(300));
    expect(playStinger).not.toHaveBeenCalled();
  });
});

describe('countForClub', () => {
  const t = {
    counts: { 'Truth & Training': 12, 'T&T': 3, Sparks: 9, Mystery: 4 },
    total: 28,
    at: new Date('2026-09-02T18:20:00'),
  };

  it('normalizes club-name spellings and sums duplicates', () => {
    expect(countForClub(t, 'tnt')).toBe(15);
    expect(countForClub(t, 'sparks')).toBe(9);
  });

  it('returns null (not 0) for clubs the tally does not cover', () => {
    expect(countForClub(t, 'puggles')).toBeNull();
  });

  it('a present club with zero check-ins reports 0, not null', () => {
    expect(countForClub({ counts: { Sparks: 0 } }, 'sparks')).toBe(0);
  });

  it('handles messy real-world club-name spellings (case, punctuation, spacing)', () => {
    const messy = {
      counts: {
        '  SPARKS!! ': 4,
        'truth & training': 2,
        'T & T': 1,
        'Cubbies (3s & 4s)': 6,
        'puggle class': 5,
      },
    };
    expect(countForClub(messy, 'sparks')).toBe(4);
    expect(countForClub(messy, 'tnt')).toBe(3); // both spellings summed
    expect(countForClub(messy, 'cubbies')).toBe(6);
    expect(countForClub(messy, 'puggles')).toBe(5);
  });

  it('ignores count keys that are not clubs (leaders, garbage) instead of throwing', () => {
    const noisy = { counts: { Leaders: 7, '': 3, '1234!!': 9, Sparks: 2 } };
    expect(countForClub(noisy, 'sparks')).toBe(2);
    expect(countForClub(noisy, 'tnt')).toBeNull();
  });

  it('returns null on an empty tally', () => {
    expect(countForClub({ counts: {} }, 'sparks')).toBeNull();
    expect(countForClub({ counts: {}, total: 0 }, 'tnt')).toBeNull();
  });
});
