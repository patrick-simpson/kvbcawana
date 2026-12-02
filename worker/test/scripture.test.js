// The ESV for Scripture by reference (owner 2026-11-29; src/scripture.js, routes.md 10.24).
import { describe, expect, it } from 'vitest';
import { ESV_CACHE_VERSES, ESV_PER_MINUTE, ESV_VERSES_MAX, Scripture, checkAsk, overHalf, versesOf } from '../src/scripture.js';

const PASSAGE = '\n  [16] For God so loved the world, that he gave his only Son, that whoever believes in him should not perish but have eternal life. [17] For God did not send his Son into the world to condemn the world, but in order that the world might be saved through him.\n\n';

function rig({ key = 'k-123', status = 200, passages = [PASSAGE] } = {}) {
  const calls = [];
  const notes = [];
  const clock = { t: Date.parse('2026-12-02T23:00:00Z') };
  const s = new Scripture({
    env: () => ({ ESV_API_KEY: key }),
    now: () => clock.t,
    fetchFn: async (url, init) => { calls.push({ url: String(url), auth: init.headers.Authorization }); return new Response(JSON.stringify({ passages }), { status }); },
    note: (ok, st) => notes.push([ok, st]),
  });
  const ask = async (q) => { const r = await s.esv(q); return { status: r.status, body: await r.json() }; };
  return { s, calls, notes, clock, ask };
}

describe('the ESV through the Worker', () => {
  it('reads the verses with their numbers, plain text, the key only in the header', async () => {
    const r = rig();
    const a = await r.ask('John 3:16-17');
    expect(a.status).toBe(200);
    expect(a.body.passages[0].verses.map((v) => v.n)).toEqual([16, 17]);
    expect(a.body.passages[0].verses[0].t).toMatch(/^For God so loved the world, .* eternal life\.$/);
    const u = new URL(r.calls[0].url);
    expect(u.origin + u.pathname).toBe('https://api.esv.org/v3/passage/text/');
    expect(u.searchParams.get('q')).toBe('John 3:16-17');
    for (const [k, v] of [['include-headings', 'false'], ['include-footnotes', 'false'], ['include-verse-numbers', 'true'], ['include-first-verse-numbers', 'true'], ['include-passage-references', 'false']]) expect(u.searchParams.get(k)).toBe(v);
    expect(r.calls[0].url).not.toContain('k-123');
    expect(r.calls[0].auth).toBe('Token k-123');
    expect(JSON.stringify(a.body)).not.toContain('k-123');
    expect(r.notes).toEqual([[true, 200]]);
  });

  it('several pieces in the order asked; an answer is kept an hour (no second call)', async () => {
    const r = rig({ passages: [PASSAGE, '  [1] Now when Jesus learned that the Pharisees had heard...'] });
    const a = await r.ask('John 3:16-17; John 4:1-1');
    expect(a.body.passages.map((p) => p.verses.map((v) => v.n))).toEqual([[16, 17], [1]]);
    await r.ask('John 3:16-17; John 4:1-1');
    expect(r.calls).toHaveLength(1);
    r.clock.t += 61 * 60 * 1000;
    await r.ask('John 3:16-17; John 4:1-1');
    expect(r.calls).toHaveLength(2);
  });

  it('refuses what is not a reference, no key, a refused key, and too many calls', async () => {
    let r = rig();
    for (const bad of ['', 'John', 'https://evil.example', 'John 3:16&include-headings=true', 'x'.repeat(300)]) expect((await r.ask(bad)).body.reason).toBe('bad-q');
    expect(r.calls).toHaveLength(0);
    expect((await rig({ key: '' }).ask('John 3:16')).body.reason).toBe('not-configured');
    r = rig({ status: 401 });
    expect((await r.ask('John 3:16')).body.reason).toBe('key');
    expect(r.notes).toEqual([[false, 401]]);
    r = rig();
    for (let i = 0; i < ESV_PER_MINUTE; i += 1) await r.ask(`John 3:${i + 1}`);
    expect((await r.ask('John 4:1')).status).toBe(429);
    expect(r.calls).toHaveLength(ESV_PER_MINUTE);
  });

  it('never more than half of a book at a time (Crossway), asked of nobody', async () => {
    expect(overHalf('Jude 1:1-12')).toBeNull();
    expect(overHalf('Jude 1:1-13')).toEqual({ book: 'Jude', most: 12 });
    expect(overHalf('Jude 1:1-6; Jude 1:7-13')).toEqual({ book: 'Jude', most: 12 });
    expect(overHalf('Psalm 23:1-6')).toBeNull();
    expect(overHalf('1 John 4:7-21; John 3:16-16')).toBeNull();
    const r = rig();
    const a = await r.ask('Jude 1:1-20');
    expect([a.status, a.body.reason]).toEqual([400, 'half-book']);
    expect(r.calls).toHaveLength(0);
  });

  it('more than ESV_VERSES_MAX verses is refused before api.esv.org is asked (the hour\'s calls stay)', async () => {
    expect(checkAsk('Psalm 119:1-176')).toEqual({ over: null, total: 176 });
    expect(checkAsk('John 3:16-36; John 4:1-2')).toEqual({ over: null, total: 23 });
    const r = rig();
    const long = await r.ask('Psalm 119:1-176');
    expect([long.status, long.body.reason]).toEqual([400, 'too-long']);
    const split = await r.ask(`John 3:1-36; John 4:1-${ESV_VERSES_MAX - 35}`);
    expect([split.status, split.body.reason]).toEqual([400, 'too-long']);
    expect(r.calls).toHaveLength(0);
    // Exactly ESV_VERSES_MAX asked is still asked.
    expect((await r.ask(`John 3:1-36; John 4:1-${ESV_VERSES_MAX - 36}`)).status).toBe(200);
    expect(r.calls).toHaveLength(1);
  });

  it('keeps fewer verses than Crossway allows (500)', () => {
    expect(ESV_CACHE_VERSES).toBeLessThan(500);
    expect(versesOf('[1] In the beginning [2] The earth')).toEqual([{ n: 1, t: 'In the beginning' }, { n: 2, t: 'The earth' }]);
    expect(versesOf('nothing')).toEqual([]);
  });
});

describe('the route: a signed-in page or a Cast presenter, never a stranger', async () => {
  const { SyncCore } = await import('../src/sync.js');
  const { memoryStore, signInV2 } = await import('./helpers.js');
  it('refuses no sign-in; answers a session', async () => {
    const asked = [];
    const core = new SyncCore({
      storage: memoryStore(),
      env: { INITIAL_PASSPHRASE: 'kennebec', ESV_API_KEY: 'k-9' },
      now: () => Date.parse('2026-12-02T23:00:00Z'),
      fetchFn: async (url) => { asked.push(String(url)); return new Response(JSON.stringify({ passages: [PASSAGE] }), { status: 200 }); },
      broadcast: () => 1,
      liveScreens: () => new Set(),
    });
    const session = (await signInV2(core)).body.session;
    const get = async (auth, extra = {}) => {
      const res = await core.handle(new Request('https://sync.test/v1/scripture/esv?q=John%203%3A16-17', { headers: { ...(auth ? { Authorization: `Bearer ${auth}` } : {}), ...extra } }), '10.0.0.1');
      return res.status;
    };
    expect(await get(null)).toBe(401);
    expect(await get(null, { 'X-Cast-Token': 'not-a-token' })).toBe(401);
    expect(asked.filter((u) => u.includes('esv.org'))).toHaveLength(0);
    expect(await get(session)).toBe(200);
    expect(asked.filter((u) => u.includes('esv.org'))).toHaveLength(1);
  });
});
