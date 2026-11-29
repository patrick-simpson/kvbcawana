import { describe, expect, it } from 'vitest';
import { BACKWARDS_MODES, backwardsWords } from './BackwardsNightCard.jsx';

describe('Backwards Night words', () => {
  it('says On is for tonight only', () => {
    expect(BACKWARDS_MODES.find((m) => m.mode === 'on').hint).toMatch(/^On for tonight only/);
    expect(backwardsWords({ backwards: true, mode: 'on' })).toMatch(/^Switched on for tonight/);
  });
  it('says Off is for tonight only too, and Automatic follows the calendar (owner 2026-11-29)', () => {
    expect(BACKWARDS_MODES.find((m) => m.mode === 'off').hint).toMatch(/^Off for tonight only/);
    expect(BACKWARDS_MODES.find((m) => m.mode === 'off').hint).toMatch(/goes back to Automatic/);
    expect(BACKWARDS_MODES.find((m) => m.mode === 'auto').hint).toMatch(/^Follows the calendar/);
    expect(backwardsWords({ backwards: false, mode: 'off' })).toMatch(/^Off for tonight/);
  });
  it('says it is off or not tonight', () => {
    expect(backwardsWords({ backwards: false, mode: 'off' })).toMatch(/^Off/);
    expect(backwardsWords({ backwards: false, mode: 'auto' })).toBe('Tonight is not Backwards Night.');
  });
});
