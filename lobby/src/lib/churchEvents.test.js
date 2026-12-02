import { describe, it, expect } from 'vitest';
import { CHURCH_EVENTS, CHURCH_EVENTS_MAX, upcomingChurchEvents, dateTile, whenLine } from './churchEvents.js';
import { buildPromoSlot, previewPromo } from './promos.js';

const FEED = [{ date: '2026-12-09', kind: 'club', title: 'Awana meeting', isCancelled: false, isSpecial: false }];

describe('church events', () => {
  it('every event has a real date, a title and a blurb', () => {
    for (const e of CHURCH_EVENTS) {
      expect(e.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(e.title.length).toBeGreaterThan(0);
      expect(e.blurb.length).toBeGreaterThan(0);
    }
  });

  it('lists the next events from today on, soonest first, at most six', () => {
    const list = upcomingChurchEvents('2026-12-02');
    expect(list).toHaveLength(CHURCH_EVENTS_MAX);
    expect(list.map((e) => e.date)).toEqual(['2026-12-06', '2026-12-06', '2026-12-12', '2026-12-13', '2026-12-20', '2026-12-24']);
    expect(list[0].title).toBe('Children’s Performance');
    expect(list[1].title).toBe('Christmas Caroling');
  });

  it('keeps an event on its own day and drops it the day after', () => {
    expect(upcomingChurchEvents('2026-12-31').map((e) => e.title)).toEqual(['Taco New Year’s']);
    expect(upcomingChurchEvents('2027-01-01')).toEqual([]);
  });

  it('gives nothing for an unusable date', () => {
    expect(upcomingChurchEvents('')).toEqual([]);
    expect(upcomingChurchEvents(/** @type {any} */ (null))).toEqual([]);
  });

  it('draws the date tile and the when line', () => {
    expect(dateTile('2026-12-06')).toEqual({ month: 'DEC', day: '6', weekday: 'Sunday' });
    const party = CHURCH_EVENTS.find((e) => e.date === '2026-12-12');
    expect(whenLine(party, '2026-12-02')).toBe('Saturday · 11 AM · Best Western, Waterville');
    expect(whenLine(party, '2026-12-11')).toBe('Tomorrow · 11 AM · Best Western, Waterville');
    expect(whenLine(party, '2026-12-12')).toBe('Today · 11 AM · Best Western, Waterville');
  });

  it('rides the promo slot only when asked, and leaves once every event has passed', () => {
    expect(buildPromoSlot(FEED, '2026-12-02')).toBeNull();
    const slot = buildPromoSlot(FEED, '2026-12-02', { churchEvents: true });
    expect(slot?.promos.map((p) => p?.kind)).toEqual(['churchEvents']);
    expect(slot?.promos[0]?.events).toHaveLength(6);
    expect(buildPromoSlot(FEED, '2027-01-01', { churchEvents: true })?.promos.map((p) => p?.kind)).not.toContain('churchEvents');
  });

  it('can always be previewed', () => {
    expect(previewPromo('churchEvents', FEED, '2026-12-02')?.events).toHaveLength(6);
    expect(previewPromo('churchEvents', FEED, '2027-06-01')?.events?.length).toBeGreaterThan(0);
  });
});
