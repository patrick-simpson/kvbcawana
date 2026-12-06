import { describe, expect, it } from 'vitest';
import { Theme } from '../src/theme.js';

const JAN13_5PM = Date.parse('2027-01-13T22:00:00Z');
function memory(seed = {}) {
  const m = new Map(Object.entries(seed));
  return { m, get: async (k) => m.get(k), put: async (k, v) => { m.set(k, v); }, delete: async (k) => m.delete(k) };
}

describe('Backwards Night switch', () => {
  it('Automatic follows the church calendar; On and Off override it', async () => {
    const storage = memory({ calendar: { events: [{ date: '2027-01-13', title: 'Backwards Night' }] } });
    const t = new Theme({ storage, now: () => JAN13_5PM });
    await t.prepare();
    expect(t.view()).toMatchObject({ backwards: true, mode: 'auto', calendarSaysBackwards: true });
    expect((await t.setMode('off', { name: 'Phone' })).backwards).toBe(false);
    const quiet = new Theme({ storage: memory(), now: () => JAN13_5PM });
    await quiet.prepare();
    expect(quiet.backwards()).toBe(false);
    expect((await quiet.setMode('on', null)).backwards).toBe(true);
    expect(await quiet.setMode('sideways', null)).toBe(null);
  });
});

describe('Christmas tags follow the church events\' Christmas look (owner 2026-12-05)', () => {
  const DEC9_6PM = Date.parse('2026-12-09T23:00:00Z');
  const events = (look) => ({ view: async () => ({ look }) });

  it('Automatic is every day of December; Christmas is always; Plain is never', async () => {
    const dec = new Theme({ storage: memory(), now: () => DEC9_6PM, churchEvents: events('auto') });
    await dec.prepare();
    expect(dec.christmasTags()).toBe(true);
    const jan = new Theme({ storage: memory(), now: () => JAN13_5PM, churchEvents: events('auto') });
    await jan.prepare();
    expect(jan.christmasTags()).toBe(false);
    const forced = new Theme({ storage: memory(), now: () => JAN13_5PM, churchEvents: events('christmas') });
    await forced.prepare();
    expect(forced.christmasTags()).toBe(true);
    const plain = new Theme({ storage: memory(), now: () => DEC9_6PM, churchEvents: events('plain') });
    await plain.prepare();
    expect(plain.christmasTags()).toBe(false);
  });

  it('Backwards Night wins, and a look it cannot read (or no events at all) means no Christmas tags', async () => {
    const both = new Theme({ storage: memory(), now: () => DEC9_6PM, churchEvents: events('christmas') });
    await both.prepare();
    await both.setMode('on', null);
    expect(both.backwards()).toBe(true);
    expect(both.christmasTags()).toBe(false);
    const broken = new Theme({ storage: memory(), now: () => DEC9_6PM, churchEvents: { view: async () => { throw new Error('storage down'); } } });
    await broken.prepare();
    expect(broken.christmasTags()).toBe(false);
    const none = new Theme({ storage: memory(), now: () => DEC9_6PM });
    await none.prepare();
    expect(none.christmasTags()).toBe(false);
  });
});

describe('Backwards On and Off last for tonight only (IP-20261125-05; Off owner 2026-11-29)', () => {
  it('On from one day is Automatic the next; an old On with no date too', async () => {
    const clock = { t: JAN13_5PM };
    const storage = memory();
    const t = new Theme({ storage, now: () => clock.t });
    await t.prepare();
    await t.setMode('on', null);
    expect(t.backwards()).toBe(true);
    clock.t = JAN13_5PM + 24 * 3600 * 1000;
    expect(t.mode).toBe('auto');
    expect(t.backwards()).toBe(false);
    const old = new Theme({ storage: memory({ 'theme:backwards': { mode: 'on', at: null, by: null } }), now: () => JAN13_5PM });
    await old.prepare();
    expect(old.mode).toBe('auto');
  });
  it('Off from one day is Automatic the next, so a later backwards night on the calendar still turns screens', async () => {
    const JAN20_5PM = JAN13_5PM + 7 * 24 * 3600 * 1000;
    const clock = { t: JAN13_5PM };
    const storage = memory({ calendar: { events: [
      { date: '2027-01-13', title: 'Backwards Night' },
      { date: '2027-01-20', title: 'Backwards Night' },
    ] } });
    const t = new Theme({ storage, now: () => clock.t });
    await t.prepare();
    await t.setMode('off', null);
    expect(t.mode).toBe('off');
    expect(t.backwards()).toBe(false);
    expect(storage.m.get('theme:backwards').date).toBe('2027-01-13');
    clock.t = JAN20_5PM;
    await t.prepare();
    expect(t.mode).toBe('auto');
    expect(t.backwards()).toBe(true);
    await t.setMode('auto', null);
    expect(storage.m.get('theme:backwards').date).toBe(null);
    const oldOff = new Theme({ storage: memory({ 'theme:backwards': { mode: 'off', at: null, by: null } }), now: () => JAN13_5PM });
    await oldOff.prepare();
    expect(oldOff.mode).toBe('auto');
  });
});
