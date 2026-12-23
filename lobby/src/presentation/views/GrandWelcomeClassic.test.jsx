import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { BEATS, GRAND_WELCOME_CLASSIC_SEC as GRAND_WELCOME_SEC, GrandWelcomeClassic as GrandWelcome, LEAD } from './GrandWelcomeClassic.jsx';
import { WIND_UP, cutPaper } from '../lib/bigPaper.js';
import { CLUB_ORDER, KIT_CLUBS } from '../lib/kit.js';
import { setLowPowerPreference } from '../hooks/useLowPower.js';

// The classic grand welcome (owner 2026-10-19): the opening's first slide on a
// classic week (shared/grandWelcomeWeek.js), 15 s, silent.

afterEach(() => { cleanup(); setLowPowerPreference(false); });

describe('the classic grand welcome', () => {
  it('is 15 seconds long', () => {
    expect(GRAND_WELCOME_SEC).toBe(15);
  });

  it('comes to rest well inside its 15 seconds', () => {
    // The big paper is the last beat: it leaves as the last mark lands (0.18 s of wind-up before it).
    expect(BEATS.marks + 5 * BEATS.markGap + 0.5).toBeCloseTo(BEATS.paper + WIND_UP / 1000, 9);
    const { ms } = cutPaper({ width: 1920, height: 1080, u: 19.2 });
    // At rest 10.4 s into it: more than three seconds stand still before the pledge.
    expect(BEATS.paper + ms / 1000).toBeLessThanOrEqual(10.4);
    expect(LEAD + 0.15 + 10.4 + 3).toBeLessThan(GRAND_WELCOME_SEC);
  });

  it('spells WELCOME with a club colour under each letter, then the church logo and all six club marks', () => {
    const { container } = render(<GrandWelcome now={new Date('2026-09-16T18:00:00')} />);
    const letters = [...container.querySelectorAll('.pj-grand__letter')];
    expect(letters.map((l) => l.textContent).join('')).toBe('WELCOME');
    letters.forEach((l, i) => {
      const hex = KIT_CLUBS[CLUB_ORDER[i % 6]].primary;
      expect(hex).toMatch(/^#[0-9A-F]{6}$/i);
      expect(l.firstElementChild.getAttribute('style')).toContain('text-shadow');
    });
    expect(container.querySelectorAll('.pj-grand__band')).toHaveLength(6);
    expect(container.querySelectorAll('.pj-grand__logo path')).toHaveLength(3); // church line, Awana Clubs, tagline
    expect(container.querySelectorAll('.pj-grand__mark')).toHaveLength(6);
    expect(container.textContent).toMatch(/Wednesday night/);
  });

  it('on the low-power switch shows the finished frame: no bands, no motion', () => {
    setLowPowerPreference(true);
    const { container } = render(<GrandWelcome />);
    expect(container.querySelector('[data-grand-welcome]').dataset.grandWelcome).toBe('still');
    expect(container.querySelector('.pj-grand__band')).toBeNull();
    expect(container.querySelectorAll('.pj-grand__logo path')).toHaveLength(3);
  });
});
