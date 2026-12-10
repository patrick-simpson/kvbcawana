import { describe, expect, it } from 'vitest';
import { ChurchEvents } from '../src/churchevents.js';
import { CHURCH_EVENTS_SEED } from '../../shared/churchEvents.js';
import { rig } from './rig.js';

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

  it('stores how many days ahead the TV looks: 31 by default, 1 to 365, kept when left out', async () => {
    const c = new ChurchEvents({ storage: memory(), now: () => DEC2_NOON });
    expect((await c.view()).windowDays).toBe(31);
    const v = await c.save(undefined, 0, null, undefined, undefined, 60);
    expect(v?.windowDays).toBe(60);
    expect(v?.events).toHaveLength(CHURCH_EVENTS_SEED.length);
    for (const bad of [0, 366, 2.5, '45', null]) {
      expect((await c.save(undefined, undefined, null, undefined, undefined, bad))?.windowDays).toBe(60);
    }
    const w = await c.save([{ date: '2027-06-01', title: 'Picnic' }], undefined, null, 'list');
    expect(w?.windowDays).toBe(60);
    expect(w?.layout).toBe('list');
    expect(w?.events.map((e) => e.title)).toEqual(['Picnic']);
    expect((await c.save(undefined, undefined, null, undefined, undefined, 1))?.windowDays).toBe(1);
    expect((await c.save(undefined, undefined, null, undefined, undefined, 365))?.windowDays).toBe(365);
  });

  it('PUT takes windowDays alone, keeps it on other saves, and refuses one out of range', async () => {
    const r = await rig();
    const first = await r.call('GET', '/v1/church-events');
    expect(first.body.windowDays).toBe(31);
    const set = await r.call('PUT', '/v1/church-events', { windowDays: 14, baseRev: first.body.rev });
    expect(set.status).toBe(200);
    expect(set.body.windowDays).toBe(14);
    expect(set.body.events).toHaveLength(CHURCH_EVENTS_SEED.length);
    const look = await r.call('PUT', '/v1/church-events', { look: 'plain', baseRev: set.body.rev });
    expect(look.body.windowDays).toBe(14);
    for (const bad of [0, 366, 7.5, '20']) {
      const no = await r.call('PUT', '/v1/church-events', { windowDays: bad });
      expect(no.status).toBe(400);
      expect(no.body.reason).toBe('bad-window');
    }
    expect((await r.call('GET', '/v1/church-events')).body.windowDays).toBe(14);
  });
});
