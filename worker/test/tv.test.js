import { describe, expect, it, vi } from 'vitest';
import { SyncCore } from '../src/sync.js';
import { memoryStore, signInV2 } from './helpers.js';
import { TV_LOCK_MS, TV_PAIRS_MAX, TV_PAIRS_PER_HOUR, TV_PAIRS_PER_NET, TV_WRONG_MAX } from '../src/tv.js';
import { TV_PAIR_TTL_MS } from '../../shared/sendToTv.js';

// Send to a TV (owner 2026-12-09; docs/SEND-TO-TV.md, routes.md 10.29): a TV
// that is not signed in shows a code, a signed-in phone approves it with a
// screen, and the TV collects a fresh session and the display key once.

function setup({ start = Date.parse('2026-12-09T18:00:00Z') } = {}) {
  let t = start;
  const frames = [];
  const storage = memoryStore();
  const core = new SyncCore({
    storage,
    env: { INITIAL_PASSPHRASE: 'kennebec' },
    now: () => t,
    broadcast: (text) => { frames.push(JSON.parse(text)); return 1; },
  });
  let session = '';
  const call = async (method, path, body, { token = session, ip = '10.0.0.1', name } = {}) => {
    const res = await core.handle(new Request(`https://sync.test${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(name ? { 'X-Device-Name': name } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), ip);
    return { status: res.status, body: await res.json() };
  };
  const signIn = async () => {
    const r = await signInV2(core);
    session = r.body.session;
    return r.body;
  };
  return { core, storage, frames, call, signIn, tick: (ms) => { t += ms; } };
}

describe('Send to a TV: pair, approve, collect', () => {
  it('a TV pairs with no session: a url-safe pairId and six digits, for 10 minutes', async () => {
    const s = setup();
    const r = await s.call('POST', '/v1/tv/pair', {}, { token: '' });
    expect(r.status).toBe(200);
    expect(r.body.pairId).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(r.body.code).toMatch(/^\d{6}$/);
    expect(Date.parse(r.body.expiresAt) - Date.parse('2026-12-09T18:00:00Z')).toBe(TV_PAIR_TTL_MS);
    expect(Object.keys(r.body).sort()).toEqual(['code', 'expiresAt', 'pairId']);
  });

  it('the TV waits, the phone approves, the TV collects the session, the display key and the screen ONCE', async () => {
    const s = setup();
    const login = await s.signIn();
    const tv = (await s.call('POST', '/v1/tv/pair', {}, { token: '' })).body;
    expect((await s.call('POST', '/v1/tv/collect', { pairId: tv.pairId }, { token: '' })).body).toEqual({ waiting: true });

    s.tick(5000);
    const ok = await s.call('POST', '/v1/tv/approve', { code: tv.code, screen: 'classroom' }, { name: 'Pat phone' });
    expect(ok).toEqual({ status: 200, body: { ok: true } });

    const got = await s.call('POST', '/v1/tv/collect', { pairId: tv.pairId }, { token: '' });
    expect(got.status).toBe(200);
    expect(Object.keys(got.body).sort()).toEqual(['displayKey', 'screen', 'session']);
    expect(got.body.screen).toBe('classroom');
    expect(got.body.displayKey).toBe(login.displayKey);
    // A session minted at approval (sync.js mintSession, as a sign-in makes one), not the phone's, and one the Worker takes.
    expect(got.body.session).not.toBe(login.session);
    expect((await s.call('GET', '/v1/state', undefined, { token: got.body.session })).status).toBe(200);
    // Once: the pairing is gone.
    expect((await s.call('POST', '/v1/tv/collect', { pairId: tv.pairId }, { token: '' })).status).toBe(404);
  });

  it('the TV\'s session is signed out by a passphrase change like any other', async () => {
    const s = setup();
    await s.signIn();
    const tv = (await s.call('POST', '/v1/tv/pair', {}, { token: '' })).body;
    await s.call('POST', '/v1/tv/approve', { code: tv.code, screen: 'lobby' });
    const { session } = (await s.call('POST', '/v1/tv/collect', { pairId: tv.pairId }, { token: '' })).body;
    const auth = await s.storage.get('auth');
    await s.storage.put('auth', { ...auth, epoch: auth.epoch + 1 });
    expect((await s.call('GET', '/v1/state', undefined, { token: session })).status).toBe(401);
  });

  it('approving needs a session and one of the four screens', async () => {
    const s = setup();
    const tv = (await s.call('POST', '/v1/tv/pair', {}, { token: '' })).body;
    expect((await s.call('POST', '/v1/tv/approve', { code: tv.code, screen: 'lobby' }, { token: '' })).status).toBe(401);
    await s.signIn();
    for (const screen of ['cast', 'presentation', '', null, undefined, 'Lobby']) {
      const r = await s.call('POST', '/v1/tv/approve', { code: tv.code, screen });
      expect(r.status).toBe(400);
      expect(r.body.reason).toBe('bad-screen');
    }
    // A bad screen spent nothing: the code still approves.
    expect((await s.call('POST', '/v1/tv/approve', { code: tv.code, screen: 'journey' })).status).toBe(200);
  });

  it('a wrong code is 404 no-code; a typed code with a space or dash still works', async () => {
    const s = setup();
    await s.signIn();
    const tv = (await s.call('POST', '/v1/tv/pair', {}, { token: '' })).body;
    const wrong = tv.code === '000000' ? '000001' : '000000';
    expect(await s.call('POST', '/v1/tv/approve', { code: wrong, screen: 'lobby' })).toEqual({ status: 404, body: { error: 'no-code', reason: 'no-code' } });
    expect((await s.call('POST', '/v1/tv/approve', { code: 'abc', screen: 'lobby' })).status).toBe(404);
    expect((await s.call('POST', '/v1/tv/approve', { code: `${tv.code.slice(0, 3)} ${tv.code.slice(3)}`, screen: 'lobby' })).status).toBe(200);
  });

  it('a code approves once: a second phone with the same code gets no-code', async () => {
    const s = setup();
    await s.signIn();
    const tv = (await s.call('POST', '/v1/tv/pair', {}, { token: '' })).body;
    const [a, b] = await Promise.all([
      s.call('POST', '/v1/tv/approve', { code: tv.code, screen: 'lobby' }),
      s.call('POST', '/v1/tv/approve', { code: tv.code, screen: 'projector' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 404]);
    const got = (await s.call('POST', '/v1/tv/collect', { pairId: tv.pairId }, { token: '' })).body;
    expect(got.screen).toBe(a.status === 200 ? 'lobby' : 'projector');
  });

  it('a pairing runs out after 10 minutes: collect 404, approve no-code', async () => {
    const s = setup();
    await s.signIn();
    const tv = (await s.call('POST', '/v1/tv/pair', {}, { token: '' })).body;
    s.tick(TV_PAIR_TTL_MS);
    expect((await s.call('POST', '/v1/tv/collect', { pairId: tv.pairId }, { token: '' })).status).toBe(404);
    expect((await s.call('POST', '/v1/tv/approve', { code: tv.code, screen: 'lobby' })).status).toBe(404);
  });

  it('collect with no pairing or a malformed id is 404', async () => {
    const s = setup();
    expect((await s.call('POST', '/v1/tv/collect', { pairId: 'AAAAAAAAAAAAAAAAAAAAAA' }, { token: '' })).status).toBe(404);
    expect((await s.call('POST', '/v1/tv/collect', { pairId: 42 }, { token: '' })).status).toBe(404);
    expect((await s.call('POST', '/v1/tv/collect', {}, { token: '' })).status).toBe(404);
  });

  it('20 wrong codes in 10 minutes lock approving for 10 minutes', async () => {
    const s = setup();
    await s.signIn();
    const tv = (await s.call('POST', '/v1/tv/pair', {}, { token: '' })).body;
    const wrong = tv.code === '999999' ? '999998' : '999999';
    for (let i = 0; i < TV_WRONG_MAX; i += 1) expect((await s.call('POST', '/v1/tv/approve', { code: wrong, screen: 'lobby' })).status).toBe(404);
    const locked = await s.call('POST', '/v1/tv/approve', { code: tv.code, screen: 'lobby' });
    expect(locked.status).toBe(429);
    expect(locked.body.reason).toBe('locked');
    s.tick(TV_LOCK_MS - 1000);
    expect((await s.call('POST', '/v1/tv/approve', { code: tv.code, screen: 'lobby' })).status).toBe(429);
    s.tick(1000);
    // The code itself ran out with the lock (both 10 minutes): a new TV pairs and approves.
    const tv2 = (await s.call('POST', '/v1/tv/pair', {}, { token: '' })).body;
    expect((await s.call('POST', '/v1/tv/approve', { code: tv2.code, screen: 'lobby' })).status).toBe(200);
  });

  it('19 wrong codes then a quiet window start the count again', async () => {
    const s = setup();
    await s.signIn();
    const tv = (await s.call('POST', '/v1/tv/pair', {}, { token: '' })).body;
    const wrong = tv.code === '999999' ? '999998' : '999999';
    for (let i = 0; i < TV_WRONG_MAX - 1; i += 1) await s.call('POST', '/v1/tv/approve', { code: wrong, screen: 'lobby' });
    s.tick(10 * 60 * 1000 + 1);
    const tv2 = (await s.call('POST', '/v1/tv/pair', {}, { token: '' })).body;
    await s.call('POST', '/v1/tv/approve', { code: wrong === tv2.code ? '123456' : wrong, screen: 'lobby' });
    expect((await s.call('POST', '/v1/tv/approve', { code: tv2.code, screen: 'lobby' })).status).toBe(200);
  });

  it('at most 5 live pairings a network, 30 in all, 60 an hour a network', async () => {
    const s = setup();
    for (let i = 0; i < TV_PAIRS_PER_NET; i += 1) expect((await s.call('POST', '/v1/tv/pair', {}, { token: '', ip: '10.0.0.9' })).status).toBe(200);
    const busy = await s.call('POST', '/v1/tv/pair', {}, { token: '', ip: '10.0.0.9' });
    expect(busy.status).toBe(429);
    expect(busy.body.reason).toBe('busy');
    // An IPv6 network counts as one (its /64).
    for (let i = 0; i < TV_PAIRS_PER_NET; i += 1) await s.call('POST', '/v1/tv/pair', {}, { token: '', ip: `2001:db8:1:2::${i + 1}` });
    expect((await s.call('POST', '/v1/tv/pair', {}, { token: '', ip: '2001:db8:1:2::99' })).status).toBe(429);
    // 30 in all.
    let n = 2 * TV_PAIRS_PER_NET;
    for (let net = 1; n < TV_PAIRS_MAX; net += 1) {
      for (let i = 0; i < TV_PAIRS_PER_NET && n < TV_PAIRS_MAX; i += 1, n += 1) {
        expect((await s.call('POST', '/v1/tv/pair', {}, { token: '', ip: `10.1.${net}.1` })).status).toBe(200);
      }
    }
    expect((await s.call('POST', '/v1/tv/pair', {}, { token: '', ip: '10.9.9.9' })).body.reason).toBe('busy');

    // 60 an hour from one network, even when each is approved and collected at once.
    const h = setup();
    await h.signIn();
    for (let made = 0; made < TV_PAIRS_PER_HOUR; made += 1) {
      const tv = await h.call('POST', '/v1/tv/pair', {}, { token: '', ip: '10.0.0.5' });
      expect(tv.status).toBe(200);
      await h.call('POST', '/v1/tv/approve', { code: tv.body.code, screen: 'lobby' }, { ip: '10.0.0.5' });
      await h.call('POST', '/v1/tv/collect', { pairId: tv.body.pairId }, { token: '', ip: '10.0.0.5' });
      h.tick(50 * 1000);
    }
    const hourly = await h.call('POST', '/v1/tv/pair', {}, { token: '', ip: '10.0.0.5' });
    expect(hourly.status).toBe(429);
    expect(hourly.body.reason).toBe('hourly');
    expect((await h.call('POST', '/v1/tv/pair', {}, { token: '', ip: '10.0.0.6' })).status).toBe(200);
    h.tick(60 * 60 * 1000);
    expect((await h.call('POST', '/v1/tv/pair', {}, { token: '', ip: '10.0.0.5' })).status).toBe(200);
  });

  it('the change log says a TV was paired, by whom and which screen; never the code, the pairId or the session', async () => {
    const s = setup();
    await s.signIn();
    const logs = [];
    const spies = ['log', 'warn', 'error', 'info'].map((m) => vi.spyOn(console, m).mockImplementation((...a) => { logs.push(a.join(' ')); }));
    try {
      const tv = (await s.call('POST', '/v1/tv/pair', {}, { token: '' })).body;
      await s.call('POST', '/v1/tv/approve', { code: tv.code, screen: 'projector' }, { name: 'Pat phone' });
      const got = (await s.call('POST', '/v1/tv/collect', { pairId: tv.pairId }, { token: '' })).body;
      const { entries } = (await s.call('GET', '/v1/changes')).body;
      const e = entries.find((x) => x.what === 'tv');
      expect(e).toMatchObject({ what: 'tv', keys: ['paired'], after: { screen: 'projector' }, undoable: false });
      expect(e.device.name).toBe('Pat phone');
      const text = JSON.stringify(entries) + logs.join('\n');
      for (const secret of [tv.code, tv.pairId, got.session, got.displayKey]) expect(text).not.toContain(secret);
      // Nothing about a pairing is written to storage.
      const stored = JSON.stringify([...s.storage.map ? s.storage.map.entries() : []]);
      for (const secret of [tv.code, tv.pairId]) expect(stored).not.toContain(secret);
    } finally {
      for (const sp of spies) sp.mockRestore();
    }
  });

  it('a TV on another network than the phone: 409 different-network, the code kept, then approved once confirmed (IP-20261216-05)', async () => {
    const s = setup();
    await s.signIn();
    const tv = (await s.call('POST', '/v1/tv/pair', {}, { token: '', ip: '203.0.113.7' })).body;
    const asked = await s.call('POST', '/v1/tv/approve', { code: tv.code, screen: 'lobby' }, { ip: '198.51.100.4' });
    expect(asked.status).toBe(409);
    expect(asked.body.reason).toBe('different-network');
    // Nothing handed over, the code not taken and not counted wrong.
    expect((await s.call('POST', '/v1/tv/collect', { pairId: tv.pairId }, { token: '' })).body).toEqual({ waiting: true });
    expect(s.core.tv.wrong.n).toBe(0);
    // A confirmation that is not exactly true asks again.
    expect((await s.call('POST', '/v1/tv/approve', { code: tv.code, screen: 'lobby', confirmNetwork: 'yes' }, { ip: '198.51.100.4' })).status).toBe(409);
    const ok = await s.call('POST', '/v1/tv/approve', { code: tv.code, screen: 'lobby', confirmNetwork: true }, { ip: '198.51.100.4' });
    expect(ok).toEqual({ status: 200, body: { ok: true } });
    const got = await s.call('POST', '/v1/tv/collect', { pairId: tv.pairId }, { token: '' });
    expect(got.body.screen).toBe('lobby');
  });

  it('the same network (an IPv6 /64 counts as one) approves with no question', async () => {
    const s = setup();
    await s.signIn();
    const tv = (await s.call('POST', '/v1/tv/pair', {}, { token: '', ip: '2001:db8:5:6::10' })).body;
    expect((await s.call('POST', '/v1/tv/approve', { code: tv.code, screen: 'journey' }, { ip: '2001:db8:5:6::99' })).status).toBe(200);
  });

  it('a failed approve gives the code back: it works again and is not counted wrong (IP-20261216-13)', async () => {
    const s = setup();
    await s.signIn();
    const tv = (await s.call('POST', '/v1/tv/pair', {}, { token: '' })).body;
    const errs = vi.spyOn(console, 'error').mockImplementation(() => {});
    const mint = vi.spyOn(s.core, 'mintSession').mockRejectedValueOnce(new Error('storage down'));
    try {
      const failed = await s.call('POST', '/v1/tv/approve', { code: tv.code, screen: 'lobby' });
      expect(failed.status).toBe(500);
      expect(s.core.tv.wrong.n).toBe(0);
      expect((await s.call('POST', '/v1/tv/collect', { pairId: tv.pairId }, { token: '' })).body).toEqual({ waiting: true });
      // The display key failing gives it back too.
      const key = vi.spyOn(s.core, 'displayKey').mockRejectedValueOnce(new Error('storage down'));
      expect((await s.call('POST', '/v1/tv/approve', { code: tv.code, screen: 'lobby' })).status).toBe(500);
      key.mockRestore();
      expect(s.core.tv.wrong.n).toBe(0);
      const ok = await s.call('POST', '/v1/tv/approve', { code: tv.code, screen: 'lobby' });
      expect(ok).toEqual({ status: 200, body: { ok: true } });
      expect((await s.call('POST', '/v1/tv/collect', { pairId: tv.pairId }, { token: '' })).body.screen).toBe('lobby');
    } finally {
      mint.mockRestore();
      errs.mockRestore();
    }
  });

  it('rings nothing on the live channel (the TV is not signed in; it collects)', async () => {
    const s = setup();
    await s.signIn();
    const tv = (await s.call('POST', '/v1/tv/pair', {}, { token: '' })).body;
    await s.call('POST', '/v1/tv/approve', { code: tv.code, screen: 'lobby' });
    expect(s.frames).toEqual([]);
  });
});
