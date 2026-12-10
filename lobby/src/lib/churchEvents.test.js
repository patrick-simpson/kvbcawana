import { describe, it, expect } from 'vitest';
import {
  CHURCH_EVENTS_MAX, CHURCH_EVENTS_SEED, christmasLookOn, churchEventsHoldSec, churchEventsLayout, churchEventsLook, dateTile, eventSlideSec,
  sanitizeChurchEvents, upcomingChurchEvents, whenLine,
} from './churchEvents.js';
import { buildPromoSlot, previewPromo } from './promos.js';
import { READ_MAX_SEC, READ_MIN_SEC } from '../../../shared/churchEvents.js';

const FEED = [{ date: '2026-12-09', kind: 'club', title: 'Awana meeting', isCancelled: false, isSpecial: false }];
const SEED = CHURCH_EVENTS_SEED;

describe('church events (shared/churchEvents.js)', () => {
  it('the seed list is clean as it stands', () => {
    expect(sanitizeChurchEvents(SEED)).toEqual(SEED.map((e) => ({ ...e })));
  });

  it('lists the next events from today on, soonest first, at most six', () => {
    const list = upcomingChurchEvents(SEED, '2026-12-02');
    expect(list).toHaveLength(CHURCH_EVENTS_MAX);
    expect(list.map((e) => e.date)).toEqual(['2026-12-06', '2026-12-06', '2026-12-12', '2026-12-13', '2026-12-20', '2026-12-24']);
    expect(list[0].title).toBe('Children’s Performance');
    expect(list[1].title).toBe('Christmas Caroling');
  });

  it('keeps an event on its own day and drops it the day after', () => {
    expect(upcomingChurchEvents(SEED, '2026-12-31').map((e) => e.title)).toEqual(['Taco New Year’s']);
    expect(upcomingChurchEvents(SEED, '2027-01-01')).toEqual([]);
  });

  it('gives nothing for an unusable date or list', () => {
    expect(upcomingChurchEvents(SEED, '')).toEqual([]);
    expect(upcomingChurchEvents(null, '2026-12-02')).toEqual([]);
  });

  it('cleans a save: real dates, a title, one-line fields, fresh ids, sorted, old ones dropped', () => {
    const out = sanitizeChurchEvents([
      { id: 'a', date: '2027-01-10', title: ' Missions\nSunday ', time: '10 AM', where: '', blurb: 'x'.repeat(500) },
      { id: 'a', date: '2026-12-06', title: 'Caroling' },
      { date: '2026-02-30', title: 'Not a day' },
      { date: '2026-12-08', title: '   ' },
      { date: '2026-11-01', title: 'Long past' },
      'junk',
    ], '2026-12-02');
    expect(out.map((e) => e.title)).toEqual(['Caroling', 'Missions Sunday']);
    expect(out[0].id).not.toBe('a');
    expect(out[1].blurb).toHaveLength(120);
    expect('where' in out[1]).toBe(false);
  });

  it('draws the date tile and the when line', () => {
    expect(dateTile('2026-12-06')).toEqual({ month: 'DEC', day: '6', weekday: 'Sunday' });
    const party = SEED.find((e) => e.date === '2026-12-12');
    expect(whenLine(party, '2026-12-02')).toBe('Saturday · 11 AM · Best Western, Waterville');
    expect(whenLine(party, '2026-12-11')).toBe('Tomorrow · 11 AM · Best Western, Waterville');
    expect(whenLine(party, '2026-12-12')).toBe('Today · 11 AM · Best Western, Waterville');
  });

  it('one at a time: each event its own reading time, the hold their sum', () => {
    const six = upcomingChurchEvents(SEED, '2026-12-02');
    for (const e of six) {
      expect(eventSlideSec(e, '2026-12-02')).toBeGreaterThanOrEqual(6);
      expect(eventSlideSec(e, '2026-12-02')).toBeLessThanOrEqual(12);
    }
    expect(churchEventsHoldSec(six, '2026-12-02', 'one')).toBe(six.reduce((n, e) => n + eventSlideSec(e, '2026-12-02'), 0));
    // The spotlight's turns are shorter (owner 2026-12-03): 4 to 7 s each, the hold their sum.
    for (const e of six) {
      expect(eventSlideSec(e, '2026-12-02', 'spotlight')).toBeGreaterThanOrEqual(4);
      expect(eventSlideSec(e, '2026-12-02', 'spotlight')).toBeLessThanOrEqual(7);
      expect(eventSlideSec(e, '2026-12-02', 'spotlight')).toBeLessThan(eventSlideSec(e, '2026-12-02', 'one'));
    }
    expect(churchEventsHoldSec(six, '2026-12-02', 'spotlight')).toBe(six.reduce((n, e) => n + eventSlideSec(e, '2026-12-02', 'spotlight'), 0));
    expect(churchEventsHoldSec(six, '2026-12-02', 'spotlight')).toBeLessThanOrEqual(36);
    expect(churchEventsLayout('list')).toBe('list');
    expect(churchEventsLayout('one')).toBe('one');
    expect(churchEventsLayout('sideways')).toBe('spotlight');
    expect(churchEventsLayout(undefined)).toBe('spotlight');
  });

  it('the look: Automatic is Christmas through December only', () => {
    expect(churchEventsLook(undefined)).toBe('auto');
    expect(christmasLookOn('auto', '2026-12-01')).toBe(true);
    expect(christmasLookOn('auto', '2026-12-31')).toBe(true);
    expect(christmasLookOn('auto', '2027-01-01')).toBe(false);
    expect(christmasLookOn('auto', '2026-11-30')).toBe(false);
    expect(christmasLookOn('plain', '2026-12-20')).toBe(false);
    expect(christmasLookOn('christmas', '2027-06-01')).toBe(true);
    expect(christmasLookOn('nonsense', '2026-12-20')).toBe(true);
  });

  it('all on one screen: holds long enough to read, within its bounds', () => {
    const six = upcomingChurchEvents(SEED, '2026-12-02');
    const one = upcomingChurchEvents(SEED, '2026-12-31');
    expect(churchEventsHoldSec(six, '2026-12-02')).toBeGreaterThanOrEqual(35);
    expect(churchEventsHoldSec(six, '2026-12-02')).toBeLessThanOrEqual(READ_MAX_SEC);
    expect(churchEventsHoldSec(one, '2026-12-31')).toBe(READ_MIN_SEC);
  });

  it('rides the promo slot only with a list, and leaves once every event has passed', () => {
    expect(buildPromoSlot(FEED, '2026-12-02')).toBeNull();
    const slot = buildPromoSlot(FEED, '2026-12-02', { churchEvents: SEED });
    expect(slot?.promos.map((p) => p?.kind)).toEqual(['churchEvents']);
    expect(slot?.promos[0]?.events).toHaveLength(6);
    expect(slot?.promos[0]?.layout).toBe('spotlight');
    expect(slot?.promos[0]?.christmas).toBe(true);
    expect(slot?.promos[0]?.holdCheckIns).toBe(false);
    expect(slot?.promos[0]?.durationSec).toBe(churchEventsHoldSec(upcomingChurchEvents(SEED, '2026-12-02'), '2026-12-02', 'spotlight'));
    expect(buildPromoSlot(FEED, '2026-12-02', { churchEvents: SEED, churchLook: 'plain' })?.promos[0]?.christmas).toBe(false);
    const list = buildPromoSlot(FEED, '2026-12-02', { churchEvents: SEED, churchLayout: 'list' });
    expect(list?.promos[0]?.layout).toBe('list');
    expect(list?.promos[0]?.durationSec).toBe(churchEventsHoldSec(upcomingChurchEvents(SEED, '2026-12-02'), '2026-12-02', 'list'));
    expect(buildPromoSlot(FEED, '2027-01-01', { churchEvents: SEED })?.promos.map((p) => p?.kind)).not.toContain('churchEvents');
    expect(buildPromoSlot(FEED, '2026-12-02', { churchEvents: [] })).toBeNull();
  });

  it('shows with no calendar feed when the list came from the Worker, never the signed-out seed (IP-20261209-06)', () => {
    const live = SEED.map((e) => ({ ...e }));
    for (const feed of [[], null, undefined]) {
      const slot = buildPromoSlot(feed, '2026-12-02', { churchEvents: live });
      expect(slot?.promos.map((p) => p?.kind)).toEqual(['churchEvents']);
      expect(buildPromoSlot(feed, '2026-12-02', { churchEvents: SEED })).toBeNull();
      expect(buildPromoSlot(feed, '2026-12-02')).toBeNull();
      expect(buildPromoSlot(feed, '2026-12-02', { churchEvents: live, enabled: false })).toBeNull();
    }
    expect(buildPromoSlot([], '2027-01-01', { churchEvents: live })).toBeNull();
  });

  it('can always be previewed, from the saved list or the first events', () => {
    expect(previewPromo('churchEvents', FEED, '2026-12-02')?.events).toHaveLength(6);
    expect(previewPromo('churchEvents', FEED, '2027-06-01')?.events?.length).toBeGreaterThan(0);
    const mine = [{ id: 'm', date: '2027-02-01', title: 'Valentine Banquet' }];
    expect(previewPromo('churchEvents', FEED, '2027-01-20', null, mine)?.events?.map((e) => e.title)).toEqual(['Valentine Banquet']);
  });
});
