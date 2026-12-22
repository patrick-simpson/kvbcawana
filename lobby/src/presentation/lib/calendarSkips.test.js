import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppMode } from '../types.js';
import { NO_SKIPS, adoptSkips, calendarSkips } from './calendarSkips.js';
import { getNextMeeting, resolveState, signOffWords } from './schedule.js';

process.env.TZ = 'America/New_York';

const night = (date, more = {}) => ({ date, title: 'Awana Meeting', kind: 'club', isCancelled: false, ...more });
const off = (date, title = 'No Awana this week') => night(date, { title, isCancelled: true });
const FEED = {
  version: 1,
  generatedAt: '2026-12-11T06:00:00.000Z',
  events: [night('2026-12-16'), off('2026-12-23'), off('2026-12-30'), night('2027-01-06'), night('2027-05-19'), off('2027-05-26')],
};
const DEC_16 = new Date('2026-12-16T15:00:00');

describe('calendarSkips', () => {
  it('takes the cancelled club nights from today on, with their titles', () => {
    expect(calendarSkips(FEED, DEC_16)).toEqual({
      dates: {
        '2026-12-23': { noClub: true, label: 'No Awana this week' },
        '2026-12-30': { noClub: true, label: 'No Awana this week' },
        '2027-05-26': { noClub: true, label: 'No Awana this week' },
      },
      through: '2027-05-19',
    });
    expect(Object.keys(calendarSkips(FEED, new Date('2026-12-26T12:00:00')).dates)).not.toContain('2026-12-23');
  });

  it('says nothing for a missing, broken or old file', () => {
    for (const bad of [null, undefined, 'x', {}, { ...FEED, version: 2 }, { ...FEED, events: null }, { ...FEED, generatedAt: 'soon' }]) {
      expect(calendarSkips(bad, DEC_16)).toBe(NO_SKIPS);
    }
    expect(calendarSkips(FEED, new Date('2027-01-05T12:00:00'))).toBe(NO_SKIPS);
    expect(calendarSkips({ ...FEED, events: [null, 7, {}, { kind: 'club', date: 'soon', isCancelled: true }] }, DEC_16).dates).toEqual({});
  });

  it('leaves alone a night with a real club entry, another weekday, another kind of event, and a plain "true"', () => {
    const events = [off('2026-12-23'), night('2026-12-23', { title: 'Christmas party' }), off('2026-12-24'),
      { ...off('2026-12-30'), kind: 'leaders' }, { ...off('2027-01-13'), isCancelled: 'true' }];
    expect(calendarSkips({ ...FEED, events }, DEC_16).dates).toEqual({});
  });

  it('ignores a night marked only after it had begun', () => {
    const events = [off('2026-12-16'), night('2027-01-06')];
    const now = new Date('2026-12-16T18:40:00');
    expect(calendarSkips({ ...FEED, events, generatedAt: '2026-12-16T23:30:00.000Z' }, now).dates).toEqual({});
    expect(calendarSkips({ ...FEED, events, generatedAt: '2026-12-16T21:30:00.000Z' }, now).dates).toHaveProperty('2026-12-16');
  });
});

describe('adoptSkips', () => {
  const tonight = calendarSkips({ ...FEED, events: [off('2026-12-16'), off('2026-12-23')] }, DEC_16);
  const now = new Date('2026-12-16T18:40:00');
  it('never takes a running night off the wall, but keeps the rest', () => {
    const got = adoptSkips(NO_SKIPS, tonight, { now, underWay: true, upMs: 3600e3 });
    expect(Object.keys(got.dates)).toEqual(['2026-12-23']);
  });
  it('takes tonight before it starts, on a freshly opened page, or when it was known already', () => {
    expect(adoptSkips(NO_SKIPS, tonight, { now, underWay: false, upMs: 3600e3 })).toBe(tonight);
    expect(adoptSkips(NO_SKIPS, tonight, { now, underWay: true, upMs: 900 })).toBe(tonight);
    expect(adoptSkips(tonight, tonight, { now, underWay: true, upMs: 3600e3 })).toBe(tonight);
  });
});

describe('the schedule with the calendar underneath', () => {
  /** @type {typeof import('./scheduleOverlay.js')} */
  let store;
  beforeEach(async () => {
    localStorage.clear();
    vi.resetModules();
    store = await import('./scheduleOverlay.js');
    store.setCalendarSkips(calendarSkips(FEED, DEC_16));
  });
  const at = (iso) => new Date(iso);
  const cfg = () => store.effectiveScheduleConfig();

  it('time travel: December 23 and 30 are a plain countdown to January 6, at every boundary', () => {
    for (const day of ['2026-12-23', '2026-12-30']) {
      for (const time of ['17:59:59', '18:00:00', '18:05:00', '19:30:00', '19:35:00', '23:59:59']) {
        const now = at(`${day}T${time}`);
        expect(resolveState(now, cfg()).mode, `${day} ${time}`).toBe(AppMode.COUNTDOWN);
        expect(getNextMeeting(now, cfg())).toEqual(at('2027-01-06T18:00:00'));
      }
    }
    // From the first second after a real night to the last before the next one.
    expect(getNextMeeting(at('2026-12-17T00:00:00'), cfg())).toEqual(at('2027-01-06T18:00:00'));
  });

  it('the real nights on either side still run whole', () => {
    for (const day of ['2026-12-16', '2027-01-06']) {
      const modes = ['17:59:59', '18:00:00', '18:05:00', '19:30:00', '19:35:00'].map((t) => resolveState(at(`${day}T${t}`), cfg()).mode);
      expect(modes, day).toEqual([AppMode.COUNTDOWN, AppMode.SLIDESHOW, AppMode.GAME_TIME, AppMode.SLIDESHOW, AppMode.SHUTDOWN]);
    }
  });

  it('the PC menu wins both ways, and Undo hands the night back to the calendar', () => {
    expect(store.calendarCancels('2026-12-23')).toBe(true);
    store.holdClubOn('2026-12-23');
    expect(resolveState(at('2026-12-23T18:10:00'), cfg()).mode).toBe(AppMode.GAME_TIME);
    expect(getNextMeeting(at('2026-12-17T12:00:00'), cfg())).toEqual(at('2026-12-23T18:00:00'));
    expect(store.calendarCancels('2026-12-23')).toBe(false);
    // A calendar read again later does not talk over the menu.
    store.setCalendarSkips(calendarSkips(FEED, at('2026-12-20T12:00:00')));
    expect(resolveState(at('2026-12-23T18:10:00'), cfg()).mode).toBe(AppMode.GAME_TIME);
    store.removeSkipDate('2026-12-23');
    expect(resolveState(at('2026-12-23T18:10:00'), cfg()).mode).toBe(AppMode.COUNTDOWN);
    store.addSkipDate('2027-01-06');
    expect(getNextMeeting(at('2026-12-17T12:00:00'), cfg())).toEqual(at('2027-01-13T18:00:00'));
  });

  it('"club is on" is kept over a restart, and only takes back the calendar\'s own word', async () => {
    store.holdClubOn('2026-12-23');
    vi.resetModules();
    const again = await import('./scheduleOverlay.js');
    expect(again.overlayEntries()).toEqual({ '2026-12-23': { clubOn: true } });
    expect(again.effectiveScheduleConfig().specialDates).not.toHaveProperty('2026-12-23');
    again.setCalendarSkips(calendarSkips(FEED, DEC_16));
    expect(again.effectiveScheduleConfig().specialDates).not.toHaveProperty('2026-12-23');
  });

  it('the goodbye names the day before a break, and stays "next week" otherwise', () => {
    const bye = (iso) => signOffWords('SEE YOU NEXT WEEK!', at(iso), cfg());
    expect(bye('2026-12-16T19:35:00')).toBe('SEE YOU JANUARY 6!');
    expect(bye('2026-12-09T19:35:00')).toBe('SEE YOU NEXT WEEK!');
    expect(bye('2027-01-06T19:35:00')).toBe('SEE YOU NEXT WEEK!');
    // Looked at early (a rehearsal), tonight is still not "the next one".
    expect(bye('2026-12-16T12:00:00')).toBe('SEE YOU JANUARY 6!');
    expect(signOffWords('See you next week!', at('2026-12-16T19:31:00'), cfg())).toBe('See you January 6!');
    expect(signOffWords('Good night, everyone', at('2026-12-16T19:31:00'), cfg())).toBe('Good night, everyone');
    // The last night of the year: nobody has said when club starts again.
    expect(bye('2027-05-19T19:35:00')).toBe('SEE YOU SOON!');
  });

  it('with no calendar at all, everything is as it was', () => {
    store.setCalendarSkips(NO_SKIPS);
    expect(getNextMeeting(at('2026-12-17T12:00:00'), cfg())).toEqual(at('2026-12-23T18:00:00'));
    expect(signOffWords('SEE YOU NEXT WEEK!', at('2026-12-16T19:35:00'), cfg())).toBe('SEE YOU NEXT WEEK!');
  });
});
