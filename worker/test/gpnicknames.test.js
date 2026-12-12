import { describe, expect, it } from 'vitest';
import { GP_NICKKIDS_KEY, GP_NICKNAMES_KEY, GpNicknames } from '../src/gpnicknames.js';
import { SyncCore } from '../src/sync.js';
import { everything, memoryStore, plainWords, signInV2 } from './helpers.js';
import { createHistoryKey, keyRing, unwrapPrivateKey } from '../../shared/cloud-crypto.js';
import { createGrandPrixKey, openGrandPrixKey } from '../../shared/grandPrixCrypto.js';
import { openSibling } from '../../shared/gpHousehold.js';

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

// Through the real Worker: the index takes the rules, the guard and a family's own nickname.
describe('the lookup index with nicknames', () => {
  const PASS = 'kennebec';
  const HEADER = ['Clubber ID', 'Inactive', 'First Name', 'Last Name', 'Birthdate', 'Club', 'Email', 'Alt Email'];
  const ROWS = [
    ['501', '', 'Robertson', 'Quillfeather', '4/2/2018', 'Sparks', 'qf@example.org', ''],
    ['502', '', 'Sophia', 'Quillfeather', '6/30/2016', 'T&T', 'qf@example.org', ''],
    ['601', '', 'Madison', 'Thornbury', '1/5/2019', 'Sparks', 'tb@example.org', ''],
    ['602', '', 'Maddie', 'Thornwood', '1/5/2017', 'T&T', 'tw@example.org', ''],
  ];
  const START = Date.parse('2027-01-10T15:00:00Z');

  async function setup() {
    const storage = memoryStore();
    const core = new SyncCore({ storage, fetchFn: async () => { throw new Error('no fetch'); }, env: { INITIAL_PASSPHRASE: PASS }, now: () => START, broadcast: () => 1, liveScreens: () => new Set() });
    core.gpLookup.sleep = async () => {};
    let asked = 0;
    core.gpLookup.wantRoster = async () => { asked += 1; };
    const call = async (method, path, body, { token, ip = '10.0.0.1' } = {}) => {
      const res = await core.handle(new Request(`https://sync.test${path}`, {
        method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      }), ip);
      return { status: res.status, body: await res.json() };
    };
    const h = await createHistoryKey(PASS);
    const ring = await keyRing(await unwrapPrivateKey(h.wrapped, PASS, h.pub), h.pub);
    await storage.put('history:pub', { pub: h.pub, kid: h.kid });
    const session = (await signInV2(core)).body.session;
    const key = await createGrandPrixKey(h.pub, ring, START);
    expect((await call('PUT', '/v1/grandprix/key', key, { token: session })).status).toBe(201);
    const gpRing = await openGrandPrixKey(ring, key);
    const build = () => core.gpLookup.takeRoster({ header: HEADER, rows: ROWS }, START);
    await build();
    let n = 0;
    const look = (first, last) => call('POST', '/v1/grandprix/lookup', { first, last }, { ip: `10.9.0.${++n}` });
    return { core, storage, call, look, build, session, gpRing, asked: () => asked };
  }

  it('a rule variant finds the child; the guard keeps a real name to its own child', async () => {
    const s = await setup();
    expect((await s.look('Sophie', 'Quill')).body.last).toBe('Quillfeather');
    // "Maddie Thorn" could be Madison Thornbury by the rules, but Maddie Thornwood is real: only she is found.
    expect((await s.look('Maddie', 'Thorn')).body.last).toBe('Thornwood');
    expect((await s.look('Maddy', 'Thornb')).body.last).toBe('Thornbury');
  });

  it('a family\'s own nickname, saved on the leaders\' card, reaches the index at the next build', async () => {
    const s = await setup();
    expect((await s.look('Bubba', 'Quill')).body.household).toBe('');
    expect((await s.call('GET', '/v1/grandprix/nicknames')).status).toBe(401);
    const list = await s.call('GET', '/v1/grandprix/nicknames', undefined, { token: s.session });
    expect(list.status).toBe(200);
    const names = [];
    for (const c of list.body.children) names.push([(await openSibling(s.gpRing, c.sealed)).first, c.pick]);
    const pick = names.find(([f]) => f === 'Robertson')[1];
    expect(JSON.stringify(list.body)).not.toMatch(/Robertson|Quillfeather|Sophia|Madison/);
    const before = s.asked();
    const put = await s.call('PUT', '/v1/grandprix/nicknames', { pick, names: ['Bubba'] }, { token: s.session });
    expect(put).toEqual({ status: 200, body: { pick, names: ['bubba'] } });
    expect(s.asked()).toBe(before + 1);   // a roster read asked for, so the next build comes soon
    await s.build();
    const r = await s.look('Bubba', 'Quill');
    expect(r.body.last).toBe('Quillfeather');
    expect(r.body.siblings).toHaveLength(1);
    // Nothing plain at rest: no name, no nickname.
    expect(everything(s.storage)).not.toMatch(plainWords(['bubba', 'Robertson', 'Sophia', 'sophie', 'Quillfeather', 'Madison', 'Maddie', 'Thornbury', 'Thornwood']));
  });
});
