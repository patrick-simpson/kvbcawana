import { describe, expect, it } from 'vitest';
import { GP_NICKKIDS_KEY, GP_NICKNAMES_KEY, GpNicknames } from '../src/gpnicknames.js';
import { everything, memoryStore, plainWords } from './helpers.js';

// A family's own nicknames (worker/src/gpnicknames.js, routes.md 10.31): one sealed value keyed
// by picks, never a name; only rostered picks; another season reads empty.

const PICK_A = 'AAAAAAAAAAAAAAAAAAAAAA';
const PICK_B = 'BBBBBBBBBBBBBBBBBBBBBB';

function store({ season = '2027', storage = memoryStore() } = {}) {
  let rebuilt = 0;
  const s = { season };
  const nick = new GpNicknames({
    storage,
    secret: async () => new Uint8Array(32).fill(7),
    season: async () => s.season,
    sealOf: async (p) => ({ v: 1, ct: `sealed-${p.slice(0, 3)}` }),
    rebuild: async () => { rebuilt += 1; },
  });
  return { nick, storage, s, rebuilt: () => rebuilt };
}

const read = async (res) => ({ status: res.status, body: await res.json() });

describe('GpNicknames', () => {
  it('saves a rostered child\'s own nicknames, sealed, and asks for a rebuild', async () => {
    const { nick, storage, rebuilt } = store();
    await nick.keepChildren([PICK_B, PICK_A]);
    const r = await read(await nick.save({ pick: PICK_A, names: ['Bubba', ' bubba', 'Peanut!', 'x'] }));
    expect(r).toEqual({ status: 200, body: { pick: PICK_A, names: ['bubba', 'peanut'] } });
    expect(rebuilt()).toBe(1);
    expect(await nick.custom()).toEqual({ [PICK_A]: ['bubba', 'peanut'] });
    expect(everything(storage)).not.toMatch(plainWords(['bubba', 'peanut']));
    expect(Object.keys((await storage.get(GP_NICKNAMES_KEY)))).toEqual(['v', 'box']);
    const list = await nick.list();
    expect(list.children).toEqual([
      { pick: PICK_A, sealed: { v: 1, ct: 'sealed-AAA' }, custom: ['bubba', 'peanut'] },
      { pick: PICK_B, sealed: { v: 1, ct: 'sealed-BBB' }, custom: [] },
    ]);
    await nick.save({ pick: PICK_A, names: [] });
    expect(await nick.custom()).toEqual({});
  });

  it('refuses a child who is not on the roster, and junk', async () => {
    const { nick } = store();
    await nick.keepChildren([PICK_A]);
    expect((await read(await nick.save({ pick: PICK_B, names: ['bob'] }))).status).toBe(404);
    expect((await read(await nick.save({ pick: 'short', names: ['bob'] }))).status).toBe(400);
    expect((await read(await nick.save({ pick: PICK_A, names: 'bob' }))).status).toBe(400);
  });

  it('another season reads empty; drop forgets it all', async () => {
    const { nick, storage, s } = store();
    await nick.keepChildren([PICK_A]);
    await nick.save({ pick: PICK_A, names: ['bubba'] });
    s.season = '2028';
    expect(await nick.custom()).toEqual({});
    expect(await nick.children()).toEqual([]);
    await nick.drop();
    expect(await storage.get(GP_NICKNAMES_KEY)).toBeUndefined();
    expect(await storage.get(GP_NICKKIDS_KEY)).toBeUndefined();
  });

  it('a store sealed under another secret reads empty', async () => {
    const storage = memoryStore();
    const a = store({ storage });
    await a.nick.keepChildren([PICK_A]);
    await a.nick.save({ pick: PICK_A, names: ['bubba'] });
    const b = new GpNicknames({ storage, secret: async () => new Uint8Array(32).fill(9), season: async () => '2027', sealOf: async () => null });
    expect(await b.custom()).toEqual({});
  });
});
