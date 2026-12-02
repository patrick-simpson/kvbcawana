import { describe, expect, it } from 'vitest';
import { ChurchEvents } from '../src/churchevents.js';
import { CHURCH_EVENTS_SEED } from '../../shared/churchEvents.js';

const DEC2_NOON = Date.parse('2026-12-02T17:00:00Z');
function memory() {
  const m = new Map();
  return { m, get: async (k) => m.get(k), put: async (k, v) => { m.set(k, v); }, delete: async (k) => m.delete(k) };
}

describe('church events', () => {
  it('answers the seed list until the first save', async () => {
    const c = new ChurchEvents({ storage: memory(), now: () => DEC2_NOON });
    const v = await c.view();
    expect(v.rev).toBe(0);
    expect(v.events).toHaveLength(CHURCH_EVENTS_SEED.length);
    expect(v.layout).toBe('spotlight');
    expect(v.look).toBe('auto');
  });

  it('changes the layout alone, keeping the list', async () => {
    const c = new ChurchEvents({ storage: memory(), now: () => DEC2_NOON });
    const v = await c.save(undefined, 0, null, 'list');
    expect(v?.layout).toBe('list');
    expect(v?.events).toHaveLength(CHURCH_EVENTS_SEED.length);
    expect((await c.save(undefined, 1, null, 'sideways'))?.layout).toBe('list');
    const w = await c.save(undefined, 2, null, undefined, 'plain');
    expect(w?.look).toBe('plain');
    expect(w?.layout).toBe('list');
  });

  it('saves a cleaned list, moves the rev on, and refuses a stale save', async () => {
    const storage = memory();
    const c = new ChurchEvents({ storage, now: () => DEC2_NOON });
    const v = await c.save([
      { date: '2027-01-10', title: '  Missions   Sunday ', time: '10 AM', blurb: '<b>Hi</b>' },
      { date: '2026-02-30', title: 'Not a day' },
      { date: '2026-11-01', title: 'Long past' },
      { date: '2026-12-06', title: 'Caroling' },
    ], 0, { name: 'Phone' });
    expect(v?.rev).toBe(1);
    expect(v?.events.map((e) => e.title)).toEqual(['Caroling', 'Missions Sunday']);
    expect(v?.events[1].blurb).toBe('b Hi /b');
    expect(storage.m.get('church:events').rev).toBe(1);
    expect(await c.save([], 0, null)).toBeNull();
    expect((await c.save([], 1, null))?.events).toEqual([]);
  });
});
