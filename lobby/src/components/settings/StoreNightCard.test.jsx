import { describe, expect, it } from 'vitest';
import { STORE_MODES, storeNightWords, topUpWords } from './StoreNightCard.jsx';

describe('store night words', () => {
  it('says why it is off', () => {
    expect(storeNightWords({ mode: 'auto', active: false })).toMatch(/^Tonight is not store night\./);
    expect(storeNightWords({ mode: 'off', active: false })).toMatch(/^Off/);
  });
  it('says On is for tonight only', () => {
    expect(STORE_MODES.find((m) => m.mode === 'on').hint).toMatch(/^On for tonight only/);
    expect(storeNightWords({ mode: 'on', active: true, readAt: null })).toMatch(/^Switched on for tonight/);
  });
  it('says Off is for tonight only too, and Automatic follows the calendar (owner 2026-11-29)', () => {
    expect(STORE_MODES.find((m) => m.mode === 'off').hint).toMatch(/^Off for tonight only/);
    expect(STORE_MODES.find((m) => m.mode === 'off').hint).toMatch(/goes back to Automatic/);
    expect(STORE_MODES.find((m) => m.mode === 'auto').hint).toMatch(/^Follows the calendar/);
    expect(storeNightWords({ mode: 'off', active: false })).toMatch(/^Off for tonight/);
  });
  it('says the balances come at club opening before they are read', () => {
    expect(storeNightWords({ mode: 'on', active: true, readAt: null })).toMatch(/when club opens/);
  });
  it('names which calendar turned it on, counts balances, never names one', () => {
    const w = storeNightWords({ mode: 'auto', active: true, twotimtwoSaysStore: true, readAt: new Date().toISOString(), balances: 84, minimum: 10 });
    expect(w).toMatch(/^The registration system says store night\. 84 balances read from the registration system just now\./);
    expect(w).toMatch(/never under 10/);
  });
});

describe('top-up words', () => {
  it('counts children and shares, never a name', () => {
    expect(topUpWords({ given: 3, shares: 12, full: 40, waiting: 2, unknown: 0, refused: 0 }))
      .toBe('The registration system top-up: 3 children topped up to 10 (12 shares) · 40 already at 10 · 2 still to check.');
    expect(topUpWords({ given: 0, unknown: 1 })).toMatch(/never tried twice/);
    expect(topUpWords({ error: 'no-permission' })).toMatch(/permission/);
    expect(topUpWords({})).toMatch(/after they check in/);
  });
});
