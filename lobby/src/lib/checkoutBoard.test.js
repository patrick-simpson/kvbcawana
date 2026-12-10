import { describe, it, expect } from 'vitest';
import {
  BOARD_ANONYMOUS,
  BOARD_EMPTY,
  BOARD_HIDDEN,
  BOARD_NAMES,
  BOARD_STALE,
  EMPTY_HOLD_MS,
  decideBoard,
  demoCheckout,
  groupByClub,
  PICKUP_START,
  inPickupHours,
  parseHHMM,
  pickupNow,
  stillHereCount,
} from './checkoutBoard.js';

// These are safeguarding assertions, not UI polish.
//
// The board lists children who are not yet with a parent. Three of the tests
// below exist because a reviewer found a specific way this feature could be
// actively harmful, and each one is the guard against it:
//
//   - only at pickup time (from 7:30 pm, by itself since 2026-10-08), so it
//     never names a room full of children as they arrive
//   - names suppressed once the list is short, because two names at 8:15pm is a
//     statement about two specific unattended children rather than a roster
//   - a missing payload renders NOTHING, never an empty board, because "I have
//     no data" and "everyone has been picked up" are opposite facts

// Local wall-clock time, as the screen reads it: pickup time.
const NOW = new Date(2026, 8, 16, 19, 45).getTime();
const base = {
  namesAbove: 3,
  staleMin: 8,
  now: NOW,
};
const payload = (n, atOffsetMin = 0, printed = 43) => ({
  entries: Array.from({ length: n }, (_, i) => ({ firstName: `Kid${i}`, club: 'Sparks' })),
  at: NOW - atOffsetMin * 60000,
  printed,
});

describe('no data is never an empty board', () => {
  it('hides rather than claiming everyone has gone home', () => {
    for (const checkout of [null, undefined, {}, { entries: [] }, { entries: [], at: NaN }]) {
      const d = decideBoard({ ...base, checkout });
      expect(d.state, JSON.stringify(checkout)).toBe(BOARD_HIDDEN);
    }
  });

  it('but a REAL empty board is shown, because that is good news', () => {
    const d = decideBoard({ ...base, checkout: payload(0) });
    expect(d.state).toBe(BOARD_EMPTY);
  });
});

describe('names are suppressed once the list identifies individuals', () => {
  it('names a long list', () => {
    expect(decideBoard({ ...base, checkout: payload(12) }).state).toBe(BOARD_NAMES);
  });

  it('stops naming at or below the threshold', () => {
    for (const n of [1, 2, 3]) {
      const d = decideBoard({ ...base, namesAbove: 3, checkout: payload(n) });
      expect(d.state, `${n} children`).toBe(BOARD_ANONYMOUS);
    }
    expect(decideBoard({ ...base, namesAbove: 3, checkout: payload(4) }).state).toBe(BOARD_NAMES);
  });

  it('honours a raised threshold', () => {
    expect(decideBoard({ ...base, namesAbove: 10, checkout: payload(9) }).state).toBe(BOARD_ANONYMOUS);
    expect(decideBoard({ ...base, namesAbove: 10, checkout: payload(11) }).state).toBe(BOARD_NAMES);
  });

  it('allows the guard to be switched off entirely, explicitly', () => {
    // Not recommended, but it must be the operator's decision rather than
    // something the code quietly overrides.
    expect(decideBoard({ ...base, namesAbove: 0, checkout: payload(1) }).state).toBe(BOARD_NAMES);
  });

  it('says WHY it went anonymous, so the operator does not think it broke', () => {
    const d = decideBoard({ ...base, checkout: payload(2) });
    expect(d.reason).toMatch(/unattended/i);
  });
});

describe('going quiet shows as age, not as a frozen list', () => {
  it('is stale past the budget', () => {
    const d = decideBoard({ ...base, staleMin: 8, checkout: payload(10, 20) });
    expect(d.state).toBe(BOARD_STALE);
    expect(d.ageMin).toBe(20);
  });

  it('is fresh inside the budget', () => {
    expect(decideBoard({ ...base, staleMin: 8, checkout: payload(10, 5) }).state).toBe(BOARD_NAMES);
  });

  it('treats a FUTURE timestamp as age zero, not as fresh forever', () => {
    // Two unsynchronized clocks. A producer running fast must not be able to pin
    // the board open indefinitely — which is what a naive `now - at < budget`
    // comparison does with a negative age.
    const d = decideBoard({ ...base, checkout: payload(10, -600) });
    expect(d.state).toBe(BOARD_NAMES);
    expect(d.ageMin).toBe(0);
  });

  it('a list from an earlier night is hidden, not warned about', () => {
    const d = decideBoard({ ...base, checkout: payload(10, 7207) });
    expect(d.state).toBe(BOARD_HIDDEN);
    expect(d.reason).toMatch(/earlier night/);
  });

  it('staleness wins over name suppression', () => {
    // A stale short list must not render as the anonymous message, which would
    // imply live knowledge that almost everyone had gone.
    expect(decideBoard({ ...base, checkout: payload(2, 30) }).state).toBe(BOARD_STALE);
  });
});

describe('it comes on by itself at pickup time, 7:30 pm until midnight (owner, 2026-10-08)', () => {
  // Local wall-clock times, as the screen reads them (a Wednesday).
  const at = (h, m) => new Date(2026, 9, 7, h, m).getTime();
  const pickupBase = (now, extra = {}) => ({ ...base, now, checkout: { ...payload(10), at: now }, ...extra });

  it('is hidden before 7:30: during arrival, the lesson and game time', () => {
    for (const [h, m] of [[0, 30], [9, 0], [18, 0], [18, 40], [19, 29]]) {
      expect(decideBoard(pickupBase(at(h, m))).state, `${h}:${m}`).toBe(BOARD_HIDDEN);
    }
    expect(decideBoard(pickupBase(at(19, 0))).reason).toMatch(/not pickup time/);
  });

  it('is up from 7:30 pm until midnight, with no switch to forget', () => {
    expect(PICKUP_START).toBe('19:30');
    for (const [h, m] of [[19, 30], [19, 50], [20, 15], [20, 45], [22, 0], [23, 59]]) {
      expect(decideBoard(pickupBase(at(h, m))).state, `${h}:${m}`).toBe(BOARD_NAMES);
      expect(inPickupHours(at(h, m))).toBe(true);
    }
    expect(inPickupHours(at(0, 0))).toBe(false);
  });

  it('old saved mode and window values change nothing', () => {
    const now = at(19, 45);
    for (const old of [{ mode: 'off' }, { mode: 'pickup', from: '19:00', until: '19:30' }, { mode: 'always' }]) {
      expect(decideBoard({ ...pickupBase(now), ...old }).state).toBe(BOARD_NAMES);
    }
    expect(decideBoard({ ...pickupBase(at(18, 0)), mode: 'always' }).state).toBe(BOARD_HIDDEN);
  });

  it('once the list empties it says so for a minute, then steps away', () => {
    const now = at(20, 5);
    const empty = { ...base, now, checkout: { ...payload(0), at: now } };
    expect(decideBoard({ ...empty, emptySince: null }).state).toBe(BOARD_EMPTY);
    expect(decideBoard({ ...empty, emptySince: now - EMPTY_HOLD_MS + 1000 }).state).toBe(BOARD_EMPTY);
    const gone = decideBoard({ ...empty, emptySince: now - EMPTY_HOLD_MS });
    expect(gone.state).toBe(BOARD_HIDDEN);
    expect(gone.reason).toMatch(/everyone has been checked out/);
  });

  it('a demo shows on any clock, and still withholds names when told to', () => {
    const now = at(14, 0);
    const demo = { ...base, now, demo: true };
    expect(decideBoard({ ...demo, checkout: { ...payload(10), at: now } }).state).toBe(BOARD_NAMES);
    expect(decideBoard({ ...demo, namesAbove: 20, checkout: { ...payload(10), at: now } }).state).toBe(BOARD_ANONYMOUS);
    expect(decideBoard({ ...demo, checkout: null }).state).toBe(BOARD_HIDDEN);
    // A demo's empty card never steps away on its own: the demo ends it.
    expect(decideBoard({ ...demo, checkout: { ...payload(0), at: now }, emptySince: now - 10 * EMPTY_HOLD_MS }).state).toBe(BOARD_EMPTY);
  });

  it('pickupNow: 7:30 pm until midnight, always for a demo', () => {
    expect(pickupNow({ now: at(19, 40) })).toBe(true);
    expect(pickupNow({ now: at(23, 59) })).toBe(true);
    expect(pickupNow({ now: at(19, 29) })).toBe(false);
    expect(pickupNow({ now: at(9, 0), demo: true })).toBe(true);
  });

  it('parseHHMM reads 24-hour times only', () => {
    expect(parseHHMM('19:35')).toBe(19 * 60 + 35);
    expect(parseHHMM('00:00')).toBe(0);
    for (const bad of ['7:35', '24:00', '19:60', '', null, 1935]) expect(parseHHMM(bad)).toBeNull();
  });
});

describe('the corner counts down only what the board itself would say', () => {
  const names = { state: BOARD_NAMES };
  it('counts the list while the board names children, in pickup time', () => {
    expect(stillHereCount(names, payload(12), true)).toBe(12);
  });
  it('never outside pickup time', () => {
    expect(stillHereCount(names, payload(12), false)).toBeNull();
  });
  it('never a small number the board withholds, and never from a stale or empty board', () => {
    for (const state of [BOARD_ANONYMOUS, BOARD_STALE, BOARD_EMPTY, BOARD_HIDDEN]) {
      expect(stillHereCount({ state }, payload(2), true), state).toBeNull();
    }
    expect(stillHereCount(names, null, true)).toBeNull();
  });
});

describe('the demo board', () => {
  it('fills every club with made-up names, deterministically', () => {
    const clubs = ['Puggles', 'Cubbies', 'Sparks', 'T&T', 'Trek', 'Journey'];
    const a = demoCheckout(clubs, ['A', 'B', 'C'], 5);
    expect(a.at).toBe(5);
    expect(new Set(a.entries.map((e) => e.club))).toEqual(new Set(clubs));
    expect(a.entries.length).toBe(17);
    expect(demoCheckout(clubs, ['A', 'B', 'C'], 5)).toEqual(a);
  });
});

describe('grouping is deterministic', () => {
  const entries = [
    { firstName: 'Zoe', club: 'Sparks' },
    { firstName: 'Amy', club: 'Sparks' },
    { firstName: 'Ben', club: 'T&T' },
    { firstName: 'Cal', club: '' },
  ];

  it('groups by club, largest first, names sorted', () => {
    expect(groupByClub(entries)).toEqual([
      { club: 'Sparks', names: ['Amy', 'Zoe'] },
      { club: 'Other', names: ['Cal'] },
      { club: 'T&T', names: ['Ben'] },
    ]);
  });

  it('with an order, clubs stand in it (youngest to oldest) and the rest come after', () => {
    expect(groupByClub(entries, ['Puggles', 't&t', 'Sparks']).map((g) => g.club)).toEqual(['T&T', 'Sparks', 'Other']);
  });

  it('produces the same order every time — the wall must not reshuffle', () => {
    const a = JSON.stringify(groupByClub(entries));
    const b = JSON.stringify(groupByClub([...entries].reverse()));
    expect(a).toBe(b);
  });

  it('survives junk', () => {
    expect(groupByClub([])).toEqual([]);
    expect(groupByClub(null)).toEqual([]);
    expect(groupByClub(undefined)).toEqual([]);
  });
});

describe('decideBoard ages the data by this screen\'s clock when App stamped it', () => {
  it('a payload stamped fresh here is live, however far off the printer\'s own at is', () => {
    const now = new Date(2026, 9, 7, 20, 0).getTime();
    const d = decideBoard({
      checkout: { entries: [{ firstName: 'Ava', club: 'Sparks' }], printed: 10, at: now - 90 * 60 * 1000, receivedAt: now - 1000 },
      namesAbove: 0, staleMin: 15, now,
    });
    expect(d.state).not.toBe(BOARD_STALE);
  });
  it('a payload the printer stamped hours ago is old whatever its arrival says (a replayed frame)', () => {
    const now = new Date(2026, 9, 7, 20, 0).getTime();
    const d = decideBoard({
      checkout: { entries: [{ firstName: 'Ava', club: 'Sparks' }], printed: 10, at: now - 26 * 60 * 60 * 1000, receivedAt: now - 1000 },
      namesAbove: 0, staleMin: 15, now,
    });
    // Never shown as fresh; 26 h is an earlier night, so the board stays away.
    expect(d.state).toBe(BOARD_HIDDEN);
  });
  it('an unstamped payload is aged by its own at, as before', () => {
    const now = new Date(2026, 9, 7, 20, 0).getTime();
    const d = decideBoard({
      checkout: { entries: [{ firstName: 'Ava', club: 'Sparks' }], printed: 10, at: now - 2 * 60 * 60 * 1000 },
      namesAbove: 0, staleMin: 15, now,
    });
    expect(d.state).toBe(BOARD_STALE);
  });
});

describe('the church-wide off switch (checkoutBoardOn, owner 2026-12-09) only ever hides', () => {
  const states = [payload(12), payload(2), payload(0), payload(12, 30)];
  it('off: nothing, whatever the list says, a demo included, and no corner count', () => {
    for (const checkout of states) {
      const d = decideBoard({ ...base, checkout, on: false });
      expect(d.state).toBe(BOARD_HIDDEN);
      expect(d.reason).toMatch(/switched off/);
      expect(stillHereCount(d, checkout, true)).toBeNull();
    }
    expect(decideBoard({ ...base, checkout: payload(12), demo: true, on: false }).state).toBe(BOARD_HIDDEN);
  });
  it('on (or not given) is exactly the board as before', () => {
    for (const checkout of [...states, null]) {
      for (const demo of [false, true]) {
        expect(decideBoard({ ...base, checkout, demo, on: true })).toEqual(decideBoard({ ...base, checkout, demo }));
      }
    }
  });
});
