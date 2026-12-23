import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

process.env.TZ = 'America/New_York';

// The gym wall's Skip Weeks menu keeps at most 30 entries (IP-20261223-12): a full menu of old dates
// must not cut off a new one without a word. Every date here is made up.
const weekly = (from, n) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(from, 0, 7 + 7 * i, 12)).toISOString().slice(0, 10));
const KEY = 'awanaScheduleOverlay.v1';

/** The module, loaded fresh with `stored` already in this browser's storage. */
async function load(stored) {
  localStorage.clear();
  if (stored) localStorage.setItem(KEY, JSON.stringify(stored));
  vi.resetModules();
  return import('./scheduleOverlay.js');
}

describe('the Skip Weeks menu when it is full', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-23T12:00:00')); });
  afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

  it('lets go of past dates to make room for "Turn club on"', async () => {
    // 30 entries, all before today: Jan 7 to Jul 29 2026.
    const thirty = Object.fromEntries(weekly(2026, 30).map((d) => [d, { noClub: true }]));
    expect(Object.keys(thirty)).toHaveLength(30);
    expect(Object.keys(thirty).every((d) => d < '2026-12-23')).toBe(true);
    const store = await load(thirty);
    expect(Object.keys(store.overlayEntries())).toHaveLength(30);
    expect(store.holdClubOn('2027-01-06')).toBe(null);
    expect(store.overlayEntries()).toEqual({ '2027-01-06': { clubOn: true } });
    expect(JSON.parse(localStorage.getItem(KEY))).toEqual({ '2027-01-06': { clubOn: true } });
  });

  it('keeps the dates still to come, and says so when there is no room', async () => {
    const future = Object.fromEntries(weekly(2027, 30).map((d) => [d, { noClub: true }]));
    expect(Object.keys(future).every((d) => d > '2026-12-23')).toBe(true);
    const store = await load(future);
    expect(store.holdClubOn('2026-12-30')).toMatch(/Too many overrides/);
    expect(store.addSkipDate('2026-12-30', 'No club')).toMatch(/Too many overrides/);
    expect(store.overlayEntries()).toEqual(future);
    expect(JSON.parse(localStorage.getItem(KEY))).toEqual(future);
    // A date already in the menu can still be changed.
    expect(store.holdClubOn('2027-01-07')).toBe(null);
    expect(store.overlayEntries()['2027-01-07']).toEqual({ clubOn: true });
  });

  it('with room, nothing is let go: a past date stays until the menu is full', async () => {
    const store = await load({ '2026-11-04': { noClub: true } });
    expect(store.holdClubOn('2026-12-30')).toBe(null);
    expect(Object.keys(store.overlayEntries()).sort()).toEqual(['2026-11-04', '2026-12-30']);
  });
});
