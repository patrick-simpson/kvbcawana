import { describe, expect, it } from 'vitest';
import { SyncCore } from '../src/sync.js';
import {
  ASSET_ORPHAN_MS, DECK_INLINE_CHARS, SLIDES_ASSET_PART_BYTES, SLIDES_ASSET_REQ_BYTES, SLIDES_SAVES_PER_MIN,
  SLIDES_BODY_MAX, SLIDES_STORAGE_MAX, SLIDES_WRITES_PER_HOUR,
} from '../src/slides.js';
import { SLIDES_DECK_MAX_BYTES, SLIDES_MAX, deckAssets } from '../../shared/castSlides.js';
import { ESV_SAVED_VERSES_MAX, ESV_SLIDES_VERSES_MAX } from '../../shared/classroomRemote.js';
import { ESV_CACHE_VERSES } from '../src/scripture.js';
import { memoryStore, signInV2 } from './helpers.js';

// Cast slides (KVBC Awana 12; docs/CAST-SLIDES-FORMAT.md sections 3 and 4, routes.md 10.25):
// the lobby computer's decks and their pictures and videos, kept under their own keys.

const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** A "picture" of n bytes that sniffs as a PNG. */
const png = (n) => { const b = new Uint8Array(n); b.set(PNG_HEAD); for (let i = 8; i < n; i += 1) b[i] = i % 251; return b; };
/** A "video" of n bytes that sniffs as an MP4. */
const mp4 = (n) => { const b = new Uint8Array(n); b.set([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]); return b; };

const text = (id, words = 'Welcome') => ({
  id, kind: 'text', x: 100, y: 100, w: 800, h: 200, valign: 'middle', font: 'Jost', size: 96, weight: 700, color: '#3a332a', lineHeight: 1.1, letterSpacing: 0,
  paragraphs: [{ align: 'center', runs: [{ text: words }] }],
});
const slide = (id, items = [], background = { color: '#f6f2ea' }) => ({ id, background, items });
const sid = (n) => `s${String(n).padStart(11, '0')}`;
const iid = (n) => `i${String(n).padStart(11, '0')}`;

async function setup() {
  let t = Date.parse('2026-11-29T20:00:00Z');
  const store = memoryStore();
  const rings = [];
  const core = new SyncCore({
    storage: store,
    env: { INITIAL_PASSPHRASE: 'kennebec' },
    now: () => t,
    broadcast: (text) => { rings.push(JSON.parse(text)); return 1; },
    liveScreens: () => new Set(),
  });
  const session = (await signInV2(core)).body.session;
  const raw = (method, path, body, { auth = session, cast = '' } = {}) => core.handle(new Request(`https://sync.test${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}), ...(cast ? { 'X-Cast-Token': cast } : {}) },
    body: body === undefined ? undefined : (body instanceof Uint8Array ? body : JSON.stringify(body)),
  }), '10.0.0.9');
  const call = async (...a) => { const res = await raw(...a); return { status: res.status, body: await res.json() }; };
  const join = async () => {
    const { code } = (await call('POST', '/v1/cast/open', {})).body;
    return (await call('POST', '/v1/cast/join', { code }, { auth: '' })).body.token;
  };
  /** Uploads bytes as an asset in its requests; the asset id. */
  const upload = async (type, bytes, name = 'pic') => {
    const start = await call('POST', '/v1/cast/desk/slides/assets', { type, bytes: bytes.length, name });
    expect(start.status).toBe(200);
    for (let n = 0; n < start.body.parts; n += 1) {
      const part = await call('PUT', `/v1/cast/desk/slides/assets/${start.body.id}/${n}`, bytes.slice(n * start.body.partBytes, (n + 1) * start.body.partBytes));
      expect(part.status).toBe(200);
    }
    const done = await call('POST', `/v1/cast/desk/slides/assets/${start.body.id}/done`, {});
    expect(done.status).toBe(200);
    expect(done.body.asset).toEqual({ id: start.body.id, type, bytes: bytes.length });
    return start.body.id;
  };
  const doorbells = () => rings.filter((r) => r.e === 'changed' && r.d?.what === 'cast' && r.d?.deck).map((r) => r.d);
  return { core, store, raw, call, join, upload, rings, doorbells, session, tick: (ms) => { t += ms; } };
}

describe('Cast slides: decks', () => {
  it('create, list, get, save (rev + 1), stale (409 with the deck as it is), delete', async () => {
    const s = await setup();
    const empty = await s.call('GET', '/v1/cast/desk/slides');
    expect(empty.body).toMatchObject({ ok: true, decks: [], bytes: 0, max: SLIDES_STORAGE_MAX });

    const made = await s.call('POST', '/v1/cast/desk/slides', { title: 'Store Night' });
    expect(made.status).toBe(200);
    const deck = made.body.deck;
    expect(deck).toMatchObject({ v: 1, title: 'Store Night', rev: 1 });
    expect(deck.id).toMatch(/^d[a-z0-9]{10,20}$/);
    expect(deck.slides).toHaveLength(1);

    const list = await s.call('GET', '/v1/cast/desk/slides');
    expect(list.body.decks).toEqual([{ id: deck.id, title: 'Store Night', slides: 1, updatedAt: deck.updatedAt, cover: deck.slides[0].id }]);
    expect(list.body.bytes).toBeGreaterThan(0);
    expect(list.body.rev).toBe(1);

    expect((await s.call('GET', `/v1/cast/desk/slides/${deck.id}`)).body.deck).toEqual(deck);

    s.tick(2000);
    const edited = { ...deck, title: 'Store Night!', slides: [slide(sid(1), [text(iid(1))]), slide(sid(2))] };
    const saved = await s.call('PUT', `/v1/cast/desk/slides/${deck.id}`, { baseRev: 1, deck: edited });
    expect(saved.status).toBe(200);
    expect(saved.body.deck).toMatchObject({ id: deck.id, rev: 2, title: 'Store Night!' });
    expect(saved.body.deck.slides.map((x) => x.id)).toEqual([sid(1), sid(2)]);
    expect(saved.body.deck.updatedAt).not.toBe(deck.updatedAt);
    expect((await s.call('GET', '/v1/cast/desk/slides')).body.decks[0]).toMatchObject({ title: 'Store Night!', slides: 2 });

    // The same base again: someone saved in between.
    const stale = await s.call('PUT', `/v1/cast/desk/slides/${deck.id}`, { baseRev: 1, deck: { ...edited, title: 'Old' } });
    expect(stale.status).toBe(409);
    expect(stale.body.reason).toBe('stale');
    expect(stale.body.deck).toEqual(saved.body.deck);

    // An id in the body cannot move a deck: the route's id wins.
    const moved = await s.call('PUT', `/v1/cast/desk/slides/${deck.id}`, { baseRev: 2, deck: { ...edited, id: 'dzzzzzzzzzzzz' } });
    expect(moved.body.deck.id).toBe(deck.id);

    expect((await s.call('PUT', '/v1/cast/desk/slides/dnothere00000', { baseRev: 1, deck: edited })).status).toBe(404);
    expect((await s.call('DELETE', `/v1/cast/desk/slides/${deck.id}`)).status).toBe(200);
    expect((await s.call('GET', `/v1/cast/desk/slides/${deck.id}`)).status).toBe(404);
    expect((await s.call('DELETE', `/v1/cast/desk/slides/${deck.id}`)).status).toBe(404);
    const after = await s.call('GET', '/v1/cast/desk/slides');
    expect(after.body).toMatchObject({ decks: [], bytes: 0 });
    expect([...s.store.map.keys()].filter((k) => k.startsWith('slides:') && k !== 'slides:index')).toEqual([]);
  });

  it('an imported deck keeps its slides; a bad one is refused', async () => {
    const s = await setup();
    const imported = { title: 'From PowerPoint', slides: [slide(sid(1), [text(iid(1), 'One')]), { ...slide(sid(2)), hidden: true, notes: 'Say hi' }] };
    const made = await s.call('POST', '/v1/cast/desk/slides', { title: 'Sunday', deck: imported });
    expect(made.body.deck).toMatchObject({ title: 'Sunday', rev: 1 });
    expect(made.body.deck.slides[1]).toMatchObject({ hidden: true, notes: 'Say hi' });
    // The shared cleaner leaves a bad slide out; a deck of another format version is refused.
    const odd = await s.call('POST', '/v1/cast/desk/slides', { title: 'x', deck: { slides: [{ id: 'nope', items: [] }, slide(sid(9))] } });
    expect(odd.body.deck.slides.map((x) => x.id)).toEqual([sid(9)]);
    const bad = await s.call('POST', '/v1/cast/desk/slides', { title: 'x', deck: { v: 2, slides: [] } });
    expect(bad.status).toBe(400);
    expect(bad.body.reason).toBe('deck');
  });

  it('a large deck is kept in pieces (and read back whole); a smaller save drops the extra pieces', async () => {
    const s = await setup();
    const { deck } = (await s.call('POST', '/v1/cast/desk/slides', { title: 'Big' })).body;
    const words = 'x'.repeat(1900);
    // 150 slides of 2 text items: about 700 KB of JSON, so a dozen pieces.
    const slides = Array.from({ length: 150 }, (_, n) => slide(sid(n), [text(iid(2 * n), words), text(iid(2 * n + 1), words)]));
    const saved = await s.call('PUT', `/v1/cast/desk/slides/${deck.id}`, { baseRev: 1, deck: { ...deck, slides } });
    expect(saved.status).toBe(200);
    const head = s.store.map.get(`slides:deck:${deck.id}`);
    const pieces = Math.ceil(JSON.stringify(saved.body.deck).length / DECK_INLINE_CHARS);
    expect(head).toEqual({ id: deck.id, rev: 2, parts: pieces });
    expect(pieces).toBeGreaterThan(5);
    for (let n = 0; n < pieces; n += 1) expect(s.store.map.get(`slides:deckpart:${deck.id}:${n}`).length).toBeLessThanOrEqual(DECK_INLINE_CHARS);
    const read = await s.call('GET', `/v1/cast/desk/slides/${deck.id}`);
    expect(read.body.deck).toEqual(saved.body.deck);
    expect(read.body.deck.slides).toHaveLength(150);

    const small = await s.call('PUT', `/v1/cast/desk/slides/${deck.id}`, { baseRev: 2, deck: { ...deck, slides: [slide(sid(1))] } });
    expect(small.status).toBe(200);
    expect(s.store.map.get(`slides:deck:${deck.id}`)).toMatchObject({ parts: 0, deck: small.body.deck });
    expect([...s.store.map.keys()].some((k) => k.startsWith('slides:deckpart:'))).toBe(false);
  });

  it('caps: too many slides, a deck over 2 MB, the Slides storage full', async () => {
    const s = await setup();
    const { deck } = (await s.call('POST', '/v1/cast/desk/slides', { title: 'Caps' })).body;
    const many = Array.from({ length: SLIDES_MAX + 1 }, (_, n) => slide(sid(n)));
    const tooMany = await s.call('PUT', `/v1/cast/desk/slides/${deck.id}`, { baseRev: 1, deck: { ...deck, slides: many } });
    expect(tooMany.status).toBe(400);
    expect(tooMany.body.reason).toBe('too-many-slides');
    expect((await s.call('PUT', `/v1/cast/desk/slides/${deck.id}`, { baseRev: 1, deck: { ...deck, slides: many.slice(0, SLIDES_MAX) } })).status).toBe(200);

    // Over 2 MiB of deck JSON but under the body cap (so the cleaned deck's own size is what
    // refuses it): 1,000 text items sized so the deck is about 16 KB past 2 MiB.
    const build = (len) => Array.from({ length: 200 }, (_, n) => slide(sid(n), Array.from({ length: 5 }, (_, k) => text(iid(n * 5 + k), 'y'.repeat(len)))));
    const target = SLIDES_DECK_MAX_BYTES + 16 * 1024;
    const len = 1000 + Math.ceil((target - JSON.stringify(build(1000)).length) / 1000);
    const huge = build(len);
    expect(JSON.stringify({ baseRev: 2, deck: { ...deck, slides: huge } }).length).toBeLessThan(SLIDES_BODY_MAX);
    expect(JSON.stringify(huge).length).toBeGreaterThan(SLIDES_DECK_MAX_BYTES);
    const big = await s.raw('PUT', `/v1/cast/desk/slides/${deck.id}`, { baseRev: 2, deck: { ...deck, slides: huge } });
    expect(big.status).toBe(413);
    expect((await big.json()).reason).toBe('deck-too-big');
    expect((await s.call('GET', `/v1/cast/desk/slides/${deck.id}`)).body.deck.rev).toBe(2);
    // A body past the deck body cap is refused before it is read.
    const body = new Uint8Array(3 * 1024 * 1024).fill(32);
    expect((await s.raw('PUT', `/v1/cast/desk/slides/${deck.id}`, body)).status).toBe(413);

    // The storage cap: an index nearly full refuses a new deck and a new upload.
    s.core.slides.index.data.bytes = SLIDES_STORAGE_MAX - 10;
    const full = await s.call('POST', '/v1/cast/desk/slides', { title: 'One more' });
    expect(full.status).toBe(413);
    expect(full.body.reason).toBe('storage-full');
    const up = await s.call('POST', '/v1/cast/desk/slides/assets', { type: 'image/png', bytes: 1000 });
    expect(up.status).toBe(413);
    expect(up.body.reason).toBe('storage-full');
  });

  it('ESV verses: all slideshows together keep ESV_SLIDES_VERSES_MAX (Crossway\'s 500, routes.md 10.24)', async () => {
    // The split: the Worker's cache, the Sparks buttons, the Cast plan, slideshows, two TVs (40 each).
    expect(ESV_CACHE_VERSES + 2 * ESV_SAVED_VERSES_MAX + ESV_SLIDES_VERSES_MAX + 2 * 40).toBeLessThan(500);
    const verses = (version, from, n) => ({
      id: iid(from), kind: 'scripture', x: 100, y: 100, w: 1600, h: 800, ref: `Psalm 119:${from}-${from + n - 1}`, version,
      pages: [Array.from({ length: n }, (_, k) => `[${from + k}] words`).join(' ')],
    });
    const s = await setup();
    const a = (await s.call('POST', '/v1/cast/desk/slides', { title: 'A' })).body.deck;
    const b = (await s.call('POST', '/v1/cast/desk/slides', { title: 'B' })).body.deck;
    // 30 ESV verses in A.
    const a2 = (await s.call('PUT', `/v1/cast/desk/slides/${a.id}`, { baseRev: 1, deck: { ...a, slides: [slide(sid(1), [verses('ESV', 1, 30)])] } })).body.deck;
    expect(a2.rev).toBe(2);
    // B may take the 20 left, not 21; the King James text is never counted.
    const over = await s.call('PUT', `/v1/cast/desk/slides/${b.id}`, { baseRev: 1, deck: { ...b, slides: [slide(sid(2), [verses('ESV', 40, ESV_SLIDES_VERSES_MAX - 29)])] } });
    expect([over.status, over.body.reason]).toEqual([400, 'esv']);
    expect((await s.call('GET', `/v1/cast/desk/slides/${b.id}`)).body.deck.rev).toBe(1);
    const kjv = await s.call('PUT', `/v1/cast/desk/slides/${b.id}`, { baseRev: 1, deck: { ...b, slides: [slide(sid(2), [verses('KJV', 40, 100)])] } });
    expect(kjv.status).toBe(200);
    const fits = await s.call('PUT', `/v1/cast/desk/slides/${b.id}`, { baseRev: 2, deck: { ...b, slides: [slide(sid(2), [verses('ESV', 40, ESV_SLIDES_VERSES_MAX - 30)])] } });
    expect(fits.status).toBe(200);
    // A new deck (an import too) over the share is refused; the counts live in the index.
    const imported = await s.call('POST', '/v1/cast/desk/slides', { title: 'C', deck: { v: 1, title: 'C', slides: [slide(sid(3), [verses('ESV', 1, 1)])] } });
    expect([imported.status, imported.body.reason]).toEqual([400, 'esv']);
    expect(s.core.slides.index.data.decks.map((d) => d.esv)).toEqual([30, ESV_SLIDES_VERSES_MAX - 30]);
    // Taking verses out always works, and frees room.
    expect((await s.call('PUT', `/v1/cast/desk/slides/${a.id}`, { baseRev: 2, deck: { ...a2, slides: [slide(sid(1), [verses('ESV', 1, 10)])] } })).status).toBe(200);
    expect((await s.call('POST', '/v1/cast/desk/slides', { title: 'C', deck: { v: 1, title: 'C', slides: [slide(sid(3), [verses('ESV', 1, 20)])] } })).status).toBe(200);
    // A deleted deck's verses are free again.
    expect((await s.call('DELETE', `/v1/cast/desk/slides/${b.id}`)).status).toBe(200);
    expect(s.core.slides.index.data.decks.map((d) => d.esv)).toEqual([10, 20]);
  });

  it('an index line from before the ESV count is counted once from its deck', async () => {
    const s = await setup();
    const a = (await s.call('POST', '/v1/cast/desk/slides', { title: 'A' })).body.deck;
    const esv = { id: iid(1), kind: 'scripture', x: 0, y: 0, w: 800, h: 400, ref: 'John 3:16-45', version: 'ESV', pages: [Array.from({ length: 30 }, (_, k) => `[${k + 1}] w`).join(' ')] };
    expect((await s.call('PUT', `/v1/cast/desk/slides/${a.id}`, { baseRev: 1, deck: { ...a, slides: [slide(sid(1), [esv])] } })).status).toBe(200);
    delete s.core.slides.index.data.decks[0].esv;
    const more = { ...esv, id: iid(2), pages: [Array.from({ length: ESV_SLIDES_VERSES_MAX - 29 }, (_, k) => `[${k + 1}] w`).join(' ')] };
    const b = await s.call('POST', '/v1/cast/desk/slides', { title: 'B', deck: { v: 1, title: 'B', slides: [slide(sid(2), [more])] } });
    expect([b.status, b.body.reason]).toEqual([400, 'esv']);
    expect(s.core.slides.index.data.decks[0].esv).toBe(30);
  });

  it('a save rings the doorbell with the deck and its rev (a delete too); reading rings nothing', async () => {
    const s = await setup();
    const { deck } = (await s.call('POST', '/v1/cast/desk/slides', { title: 'Bell' })).body;
    expect(s.doorbells()).toEqual([]);
    await s.call('PUT', `/v1/cast/desk/slides/${deck.id}`, { baseRev: 1, deck });
    expect(s.doorbells()).toEqual([{ what: 'cast', deck: deck.id, rev: 2 }]);
    await s.call('GET', `/v1/cast/screen/slides/${deck.id}`);
    expect(s.doorbells()).toHaveLength(1);
    await s.call('DELETE', `/v1/cast/desk/slides/${deck.id}`);
    expect(s.doorbells()[1]).toEqual({ what: 'cast', deck: deck.id, rev: 0, deleted: true });
  });

  it('saves past SLIDES_SAVES_PER_MIN a minute wait; the stored-writes budget stops a runaway page', async () => {
    const s = await setup();
    const { deck } = (await s.call('POST', '/v1/cast/desk/slides', { title: 'Fast' })).body;
    let rev = 1;
    for (let n = 1; n < SLIDES_SAVES_PER_MIN; n += 1) {
      const r = await s.call('PUT', `/v1/cast/desk/slides/${deck.id}`, { baseRev: rev, deck });
      expect(r.status).toBe(200);
      rev = r.body.deck.rev;
    }
    const over = await s.call('PUT', `/v1/cast/desk/slides/${deck.id}`, { baseRev: rev, deck });
    expect(over.status).toBe(429);
    expect(over.body.reason).toBe('too-many');
    s.tick(60 * 1000);
    expect((await s.call('PUT', `/v1/cast/desk/slides/${deck.id}`, { baseRev: rev, deck })).status).toBe(200);
    // The hour's stored writes spent: refused 429 busy whatever the minute says.
    s.core.slides.writesHour.n = SLIDES_WRITES_PER_HOUR;
    const busy = await s.call('PUT', `/v1/cast/desk/slides/${deck.id}`, { baseRev: rev + 1, deck });
    expect(busy.status).toBe(429);
    expect(busy.body.reason).toBe('busy');
    expect((await s.call('POST', '/v1/cast/desk/slides/assets', { type: 'image/png', bytes: 10 })).body.reason).toBe('busy');
    s.tick(60 * 60 * 1000);
    expect((await s.call('PUT', `/v1/cast/desk/slides/${deck.id}`, { baseRev: rev + 1, deck })).status).toBe(200);
  });
});

describe('Cast slides: assets', () => {
  it('upload in parts + done, then read through the desk, the TV and a presenter', async () => {
    const s = await setup();
    const bytes = png(SLIDES_ASSET_REQ_BYTES + 5000);
    const start = await s.call('POST', '/v1/cast/desk/slides/assets', { type: 'image/png', bytes: bytes.length, name: 'Welcome.png' });
    expect(start.body).toEqual({ ok: true, id: start.body.id, parts: 2, partBytes: SLIDES_ASSET_REQ_BYTES });
    expect(start.body.id).toMatch(/^a[a-z0-9]{10,20}$/);
    const id = start.body.id;
    // In order only, the right sizes only; done waits for every part.
    expect((await s.call('PUT', `/v1/cast/desk/slides/assets/${id}/1`, bytes.slice(SLIDES_ASSET_REQ_BYTES))).status).toBe(409);
    expect((await s.call('PUT', `/v1/cast/desk/slides/assets/${id}/0`, bytes.slice(0, 10))).status).toBe(400);
    expect((await s.call('PUT', `/v1/cast/desk/slides/assets/${id}/0`, bytes.slice(0, SLIDES_ASSET_REQ_BYTES))).status).toBe(200);
    expect((await s.call('POST', `/v1/cast/desk/slides/assets/${id}/done`, {})).body.reason).toBe('parts');
    expect((await s.call('PUT', `/v1/cast/desk/slides/assets/${id}/1`, bytes.slice(SLIDES_ASSET_REQ_BYTES))).status).toBe(200);
    expect((await s.call('POST', `/v1/cast/desk/slides/assets/${id}/done`, {})).body.asset).toEqual({ id, type: 'image/png', bytes: bytes.length });
    // Stored in 96 KiB parts, like the room's files.
    expect(s.store.map.get(`slides:asset:${id}`)).toMatchObject({ id, type: 'image/png', bytes: bytes.length, parts: Math.ceil(bytes.length / SLIDES_ASSET_PART_BYTES), name: 'Welcome.png', done: true });
    expect(s.store.map.get(`slides:assetpart:${id}:0`).byteLength).toBe(SLIDES_ASSET_PART_BYTES);

    const token = await s.join();
    for (const [path, opts] of [
      [`/v1/cast/desk/slides/assets/${id}`, {}],
      [`/v1/cast/screen/slides/assets/${id}`, {}],
      [`/v1/cast/slides/assets/${id}`, { auth: '', cast: token }],
    ]) {
      const res = await s.raw('GET', path, undefined, opts);
      expect(res.status).toBe(200);
      expect(res.headers.get('Content-Type')).toBe('image/png');
      expect(Buffer.from(await res.arrayBuffer()).equals(Buffer.from(bytes))).toBe(true);
    }
    expect((await s.raw('GET', `/v1/cast/slides/assets/${id}`, undefined, { auth: '' })).status).toBe(401);
    expect((await s.raw('GET', `/v1/cast/screen/slides/assets/${id}`, undefined, { auth: '' })).status).toBe(401);
    expect((await s.call('GET', '/v1/cast/desk/slides')).body.bytes).toBe(bytes.length);
  });

  it('types and sizes: pictures 15 MB, videos 200 MB; a file that is not what it says is deleted', async () => {
    const s = await setup();
    expect((await s.call('POST', '/v1/cast/desk/slides/assets', { type: 'application/pdf', bytes: 10 })).body.reason).toBe('type');
    expect((await s.call('POST', '/v1/cast/desk/slides/assets', { type: 'image/png', bytes: 0 })).body.reason).toBe('empty');
    expect((await s.call('POST', '/v1/cast/desk/slides/assets', { type: 'image/png', bytes: 15 * 1024 * 1024 + 1 })).body.reason).toBe('too-big');
    expect((await s.call('POST', '/v1/cast/desk/slides/assets', { type: 'video/mp4', bytes: 200 * 1024 * 1024 + 1 })).body.reason).toBe('too-big');
    expect((await s.call('POST', '/v1/cast/desk/slides/assets', { type: 'video/mp4', bytes: 150 * 1024 * 1024 })).status).toBe(200);
    await s.upload('video/quicktime', mp4(4000), 'clip');
    const start = await s.call('POST', '/v1/cast/desk/slides/assets', { type: 'image/jpeg', bytes: 100 });
    await s.call('PUT', `/v1/cast/desk/slides/assets/${start.body.id}/0`, png(100));
    const lie = await s.call('POST', `/v1/cast/desk/slides/assets/${start.body.id}/done`, {});
    expect(lie.status).toBe(400);
    expect(lie.body.reason).toBe('type');
    expect(s.store.map.has(`slides:asset:${start.body.id}`)).toBe(false);
  });

  it('a deck may name only finished assets; an asset is deleted when the last deck naming it drops it', async () => {
    const s = await setup();
    const a1 = await s.upload('image/png', png(3000));
    const a2 = await s.upload('image/png', png(4000));
    const shared = await s.upload('image/png', png(5000));
    const { deck: d1 } = (await s.call('POST', '/v1/cast/desk/slides', { title: 'One' })).body;
    const { deck: d2 } = (await s.call('POST', '/v1/cast/desk/slides', { title: 'Two' })).body;
    const pic = (id, asset) => ({ id, kind: 'image', x: 0, y: 0, w: 400, h: 300, asset, fit: 'cover' });

    const missing = await s.call('PUT', `/v1/cast/desk/slides/${d1.id}`, { baseRev: 1, deck: { ...d1, slides: [slide(sid(1), [pic(iid(1), 'anotuploaded0')])] } });
    expect(missing.status).toBe(400);
    expect(missing.body).toMatchObject({ reason: 'asset-missing', missing: ['anotuploaded0'] });

    const one = { ...d1, slides: [slide(sid(1), [pic(iid(1), a1)], { asset: a2, fit: 'cover' }), slide(sid(2), [pic(iid(2), shared)])] };
    expect((await s.call('PUT', `/v1/cast/desk/slides/${d1.id}`, { baseRev: 1, deck: one })).status).toBe(200);
    expect(deckAssets({ ...one, v: 1 }).sort()).toEqual([a1, a2, shared].sort());
    const two = { ...d2, slides: [slide(sid(3), [pic(iid(3), shared)])] };
    expect((await s.call('PUT', `/v1/cast/desk/slides/${d2.id}`, { baseRev: 1, deck: two })).status).toBe(200);
    const before = (await s.call('GET', '/v1/cast/desk/slides')).body.bytes;

    // Deck one drops a1 and the shared picture: a1 goes, the shared one stays (deck two names it).
    const less = { ...one, slides: [slide(sid(1), [], { asset: a2, fit: 'cover' })] };
    expect((await s.call('PUT', `/v1/cast/desk/slides/${d1.id}`, { baseRev: 2, deck: less })).status).toBe(200);
    expect(s.store.map.has(`slides:asset:${a1}`)).toBe(false);
    expect(s.store.map.has(`slides:assetpart:${a1}:0`)).toBe(false);
    expect(s.store.map.has(`slides:asset:${shared}`)).toBe(true);
    expect((await s.call('GET', '/v1/cast/desk/slides')).body.bytes).toBeLessThan(before - 2900);

    // Deck two deleted: the shared picture goes now; a2 stays with deck one.
    await s.call('DELETE', `/v1/cast/desk/slides/${d2.id}`);
    expect(s.store.map.has(`slides:asset:${shared}`)).toBe(false);
    expect(s.store.map.has(`slides:asset:${a2}`)).toBe(true);
    await s.call('DELETE', `/v1/cast/desk/slides/${d1.id}`);
    expect(s.store.map.has(`slides:asset:${a2}`)).toBe(false);
    expect((await s.call('GET', '/v1/cast/desk/slides')).body.bytes).toBe(0);
  });

  it('an upload left unfinished, or never put on a slide, is swept later', async () => {
    const s = await setup();
    const left = await s.call('POST', '/v1/cast/desk/slides/assets', { type: 'image/png', bytes: 500 });
    const unused = await s.upload('image/png', png(700));
    s.tick(ASSET_ORPHAN_MS + 1000);
    await s.upload('image/png', png(900));
    expect(s.store.map.has(`slides:asset:${left.body.id}`)).toBe(false);
    expect(s.store.map.has(`slides:asset:${unused}`)).toBe(false);
    expect((await s.call('GET', '/v1/cast/desk/slides')).body.bytes).toBe(900);
  });
});

describe('Cast slides: who may do what', () => {
  it('only the lobby computer\'s sign-in edits; a presenter token cannot; the TV and a presenter read', async () => {
    const s = await setup();
    const { deck } = (await s.call('POST', '/v1/cast/desk/slides', { title: 'Mine' })).body;
    const token = await s.join();
    const asPresenter = { auth: '', cast: token };
    for (const [method, path, body] of [
      ['GET', '/v1/cast/desk/slides', undefined],
      ['POST', '/v1/cast/desk/slides', { title: 'x' }],
      ['GET', `/v1/cast/desk/slides/${deck.id}`, undefined],
      ['PUT', `/v1/cast/desk/slides/${deck.id}`, { baseRev: 1, deck }],
      ['DELETE', `/v1/cast/desk/slides/${deck.id}`, undefined],
      ['POST', '/v1/cast/desk/slides/assets', { type: 'image/png', bytes: 10 }],
      ['GET', `/v1/cast/screen/slides/${deck.id}`, undefined],
    ]) {
      expect((await s.call(method, path, body, asPresenter)).status).toBe(401);
      expect((await s.call(method, path, body, { auth: '' })).status).toBe(401);
    }
    // No edit route exists for a presenter at all.
    expect((await s.call('PUT', `/v1/cast/slides/${deck.id}`, { baseRev: 1, deck }, asPresenter)).status).toBe(404);
    expect((await s.call('POST', '/v1/cast/slides', { title: 'x' }, asPresenter)).status).toBe(404);
    // Reading: the TV with its session, a presenter with the token (not without).
    expect((await s.call('GET', `/v1/cast/screen/slides/${deck.id}`)).body.deck.id).toBe(deck.id);
    expect((await s.call('GET', `/v1/cast/slides/${deck.id}`, undefined, asPresenter)).body.deck).toEqual(deck);
    expect((await s.call('GET', `/v1/cast/slides/${deck.id}`, undefined, { auth: '' })).status).toBe(401);
    expect((await s.call('GET', `/v1/cast/slides/${deck.id}`)).status).toBe(401);
    expect((await s.call('GET', '/v1/cast/slides/dnothere00000', undefined, asPresenter)).status).toBe(404);
  });

  it('speaker notes go to the desk alone: the TV and a presenter read the deck without them', async () => {
    const s = await setup();
    const { deck } = (await s.call('POST', '/v1/cast/desk/slides', { title: 'Notes' })).body;
    const edited = { ...deck, slides: [{ ...slide(sid(1), [text(iid(1))]), notes: 'Ask who brought a friend.' }, slide(sid(2))] };
    const saved = (await s.call('PUT', `/v1/cast/desk/slides/${deck.id}`, { baseRev: 1, deck: edited })).body.deck;
    expect(saved.slides[0].notes).toBe('Ask who brought a friend.');
    expect((await s.call('GET', `/v1/cast/desk/slides/${deck.id}`)).body.deck.slides[0].notes).toBe('Ask who brought a friend.');
    const token = await s.join();
    const tv = (await s.call('GET', `/v1/cast/screen/slides/${deck.id}`)).body.deck;
    const phone = (await s.call('GET', `/v1/cast/slides/${deck.id}`, undefined, { auth: '', cast: token })).body.deck;
    for (const d of [tv, phone]) {
      expect(d.slides.some((x) => 'notes' in x)).toBe(false);
      expect(JSON.stringify(d)).not.toContain('brought a friend');
      // Everything else of the deck is there as saved.
      expect(d).toEqual({ ...saved, slides: [{ ...saved.slides[0], notes: undefined }, saved.slides[1]].map((x) => JSON.parse(JSON.stringify(x))) });
    }
  });

  it('decks outlive the Cast room: open, close and reset clear none of them', async () => {
    const s = await setup();
    const { deck } = (await s.call('POST', '/v1/cast/desk/slides', { title: 'Kept' })).body;
    const asset = await s.upload('image/png', png(2000));
    await s.call('POST', '/v1/cast/open', {});
    await s.call('POST', '/v1/cast/reset', {});
    await s.call('POST', '/v1/cast/close', {});
    expect((await s.call('GET', `/v1/cast/desk/slides/${deck.id}`)).status).toBe(200);
    expect((await s.raw('GET', `/v1/cast/desk/slides/assets/${asset}`)).status).toBe(200);
  });

  it('a deleted deck\'s slides leave the plan (its own section goes; a mixed section keeps the rest)', async () => {
    const s = await setup();
    const a = (await s.call('POST', '/v1/cast/desk/slides', { title: 'Gone' })).body.deck;
    const b = (await s.call('POST', '/v1/cast/desk/slides', { title: 'Kept' })).body.deck;
    const e = (n, deck, sl) => ({ id: `bplanent${String(n).padStart(4, '0')}`, item: { id: `bplanent${String(n).padStart(4, '0')}`, kind: 'slide', deck: deck.id, slide: sl, title: `Slide ${n}` } });
    const sections = [
      { id: 'bsectiongone1', title: 'Gone', entries: [e(1, a, a.slides[0].id), e(2, a, a.slides[0].id)] },
      { id: 'bsectionmix01', title: 'Mixed', entries: [e(3, b, b.slides[0].id), e(4, a, a.slides[0].id), { id: 'bplanent0005', item: { id: 'bplanent0005', kind: 'text', text: 'Hello' } }] },
    ];
    const put = await s.call('PUT', '/v1/cast/desk/plan', { baseRev: 0, sections });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    expect((await s.call('POST', '/v1/cast/desk/plan/show', { id: 'bplanent0004' })).status).toBe(200);
    expect((await s.call('DELETE', `/v1/cast/desk/slides/${a.id}`)).status).toBe(200);
    const { plan } = (await s.call('GET', '/v1/cast/desk/state')).body;
    expect(plan.sections.map((x) => [x.id, x.entries.map((y) => y.id)])).toEqual([['bsectionmix01', ['bplanent0003', 'bplanent0005']]]);
    expect(plan.on).toBe(null);
    // The last deck's own (only) section: the plan keeps one empty section.
    expect((await s.call('DELETE', `/v1/cast/desk/slides/${b.id}`)).status).toBe(200);
    const after = (await s.call('GET', '/v1/cast/desk/state')).body.plan;
    expect(after.sections.length).toBe(1);
    expect(after.sections[0].entries.map((y) => y.id)).toEqual(['bplanent0005']);
  });

  it('a slide item goes up on Cast and is refused by the Sparks remote', async () => {
    const s = await setup();
    const item = { id: 'bslide00001', kind: 'slide', deck: 'dabcdefghij12', slide: 'sabcdefghij34', title: 'Welcome' };
    const up = await s.call('POST', '/v1/cast/desk/press', { action: 'item', data: { item } });
    expect(up.status).toBe(200);
    expect((await s.call('GET', '/v1/cast/desk/state')).body.stage.show.button).toMatchObject({ kind: 'slide', deck: 'dabcdefghij12', slide: 'sabcdefghij34' });
    const sparks = await s.call('POST', '/v1/classroom/remote', { action: 'item', data: { item } });
    expect(sparks.status).toBe(400);
  });
});

describe('Cast slides: motion and sound (KVBC Awana 12.1)', () => {
  const shape = (id, build) => ({ id, kind: 'shape', shape: 'rect', x: 100, y: 100, w: 200, h: 200, fill: '#344f3d', ...(build ? { build } : {}) });
  /** A deck of three slides: the first with builds at orders 1, 1 and 2 (two steps), the second with none, the third with one. */
  async function deckWithBuilds(s) {
    const made = (await s.call('POST', '/v1/cast/desk/slides', { title: 'Builds' })).body.deck;
    const deck = {
      ...made,
      slides: [
        slide(sid(1), [text(iid(1), 'Store Night'), shape(iid(2), { order: 1, effect: 'fade' }), shape(iid(3), { order: 1, effect: 'rise' }), shape(iid(4), { order: 2, effect: 'appear' })], { color: '#f6f2ea' }),
        { ...slide(sid(2), [text(iid(5), 'Game time')]), transition: { kind: 'push', ms: 600 } },
        slide(sid(3), [shape(iid(6), { order: 3, effect: 'fade' })]),
      ],
    };
    const saved = await s.call('PUT', `/v1/cast/desk/slides/${made.id}`, { baseRev: made.rev, deck });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.deck.slides[1].transition).toEqual({ kind: 'push', ms: 600 });
    expect(saved.body.deck.slides[0].items[1].build).toEqual({ order: 1, effect: 'fade' });
    return saved.body.deck;
  }
  const entry = (n, deck, sl) => ({ id: `bplanent${String(n).padStart(4, '0')}`, item: { id: `bplanent${String(n).padStart(4, '0')}`, kind: 'slide', deck: deck.id, slide: sl, title: `Slide ${n}` } });
  const show = async (s) => (await s.call('GET', '/v1/cast/screen')).body.stage.show;

  it('build counts are kept in the deck\'s index line (a plan Next reads no deck); a line from before them is counted from the deck', async () => {
    const s = await setup();
    const deck = await deckWithBuilds(s);
    const line = s.core.slides.index.data.decks.find((d) => d.id === deck.id);
    expect(line.builds).toEqual({ [sid(1)]: 2, [sid(3)]: 1 });
    expect(await s.core.slides.slideBuilds(deck.id, sid(1))).toBe(2);
    expect(await s.core.slides.slideBuilds(deck.id, sid(2))).toBe(0);
    expect(await s.core.slides.slideBuilds('dnothere00000', sid(1))).toBe(0);
    delete line.builds;
    expect(await s.core.slides.slideBuilds(deck.id, sid(1))).toBe(2);
    expect(await s.core.slides.slideBuilds(deck.id, sid(3))).toBe(1);
  });

  it('Next reveals a slide\'s build steps one at a time before the plan moves on; Back steps back, and back INTO a slide shows it whole', async () => {
    const s = await setup();
    await s.call('POST', '/v1/cast/open', {});
    const deck = await deckWithBuilds(s);
    const sections = [
      { id: 'bsectionone1', title: 'Store Night', entries: [entry(1, deck, sid(1)), entry(2, deck, sid(2)), entry(3, deck, sid(3))] },
      { id: 'bsectiontwo1', title: 'After', entries: [{ id: 'bplanent0009', item: { id: 'bplanent0009', kind: 'text', text: 'Thanks' } }] },
    ];
    expect((await s.call('PUT', '/v1/cast/desk/plan', { baseRev: 0, sections })).status).toBe(200);
    const next = () => s.call('POST', '/v1/cast/desk/plan/show', { next: true });
    const prev = () => s.call('POST', '/v1/cast/desk/plan/show', { prev: true });
    const where = async () => { const sh = await show(s); return [sh?.button?.slide || sh?.button?.kind, sh?.build || 0, sh?.builds || 0]; };

    let r = await next();
    expect(r.status).toBe(200);
    expect(await where()).toEqual([sid(1), 0, 2]);
    // The plan press names its section (background music keeps playing inside it).
    expect((await show(s)).section).toBe('bsectionone1');
    const button = (await show(s)).button.id;
    s.tick(2000);
    r = await next();
    expect(r.body).toMatchObject({ ok: true, build: 1, builds: 2 });
    expect(r.body.plan.on).toBe('bplanent0001');
    expect(await where()).toEqual([sid(1), 1, 2]);
    // The same slide stays up (the same button): only the build moved.
    expect((await show(s)).button.id).toBe(button);
    s.tick(2000);
    await next();
    expect(await where()).toEqual([sid(1), 2, 2]);
    s.tick(2000);
    await next();
    expect(await where()).toEqual([sid(2), 0, 0]);
    // Back from a slide without builds goes into the one before, shown WHOLE.
    s.tick(2000);
    await prev();
    expect(await where()).toEqual([sid(1), 2, 2]);
    s.tick(2000);
    await prev();
    expect(await where()).toEqual([sid(1), 1, 2]);
    s.tick(2000);
    await prev();
    expect(await where()).toEqual([sid(1), 0, 2]);
    // At the first entry with nothing to hide, Back says so.
    s.tick(2000);
    expect((await prev()).body.reason).toBe('start');
    // Straight to an entry (Show now): its builds start hidden.
    s.tick(2000);
    await s.call('POST', '/v1/cast/desk/plan/show', { id: 'bplanent0003' });
    expect(await where()).toEqual([sid(3), 0, 1]);
    s.tick(2000);
    await next();
    s.tick(2000);
    await next();
    expect(await where()).toEqual(['text', 0, 0]);
    expect((await show(s)).section).toBe('bsectiontwo1');
  });

  it('the build press is Cast\'s alone, needs a slide, and stays inside the slide\'s steps', async () => {
    const s = await setup();
    await s.call('POST', '/v1/cast/open', {});
    const deck = await deckWithBuilds(s);
    expect((await s.call('POST', '/v1/cast/desk/press', { action: 'build', data: { step: 1 } })).body.reason).toBe('no-slide');
    const item = { id: 'bslide00001', kind: 'slide', deck: deck.id, slide: sid(1), title: 'Store Night' };
    await s.call('POST', '/v1/cast/desk/press', { action: 'item', data: { item } });
    expect(await show(s)).toMatchObject({ builds: 2 });
    expect((await show(s)).build).toBeUndefined();
    expect((await s.call('POST', '/v1/cast/desk/press', { action: 'build', data: { to: 9 } })).body).toMatchObject({ build: 2, builds: 2 });
    expect((await s.call('POST', '/v1/cast/desk/press', { action: 'build', data: { step: 1 } })).body).toMatchObject({ already: true, build: 2 });
    expect((await s.call('POST', '/v1/cast/desk/press', { action: 'build', data: { step: 2 } })).status).toBe(400);
    expect((await s.call('POST', '/v1/classroom/remote', { action: 'build', data: { step: 1 } })).status).toBe(400);
    // Put up "whole" (the plan's Back into a slide).
    await s.call('POST', '/v1/cast/desk/press', { action: 'item', data: { item, builtAll: true } });
    expect(await show(s)).toMatchObject({ builds: 2, build: 2 });
  });

  it('a save of the deck that is up: its build count follows; a slide fully built stays fully built', async () => {
    const s = await setup();
    await s.call('POST', '/v1/cast/open', {});
    let deck = await deckWithBuilds(s);
    const item = { id: 'bslide00001', kind: 'slide', deck: deck.id, slide: sid(2), title: 'Game time' };
    await s.call('POST', '/v1/cast/desk/press', { action: 'item', data: { item } });
    expect((await show(s)).builds).toBeUndefined();
    // A build added to the slide on the TV: it does not vanish from the TV.
    deck.slides[1].items[0].build = { order: 1, effect: 'fade' };
    deck = (await s.call('PUT', `/v1/cast/desk/slides/${deck.id}`, { baseRev: deck.rev, deck })).body.deck;
    expect(await show(s)).toMatchObject({ builds: 1, build: 1 });
    // Builds taken away again: nothing left to step.
    delete deck.slides[1].items[0].build;
    deck = (await s.call('PUT', `/v1/cast/desk/slides/${deck.id}`, { baseRev: deck.rev, deck })).body.deck;
    const after = await show(s);
    expect([after.builds, after.build]).toEqual([undefined, undefined]);
    // Part way through: a step past the new count is clamped.
    await s.call('POST', '/v1/cast/desk/press', { action: 'item', data: { item: { ...item, slide: sid(1) } } });
    await s.call('POST', '/v1/cast/desk/press', { action: 'build', data: { to: 1 } });
    deck.slides[0].items = deck.slides[0].items.filter((x) => x.id !== iid(4));
    deck.slides[0].items[1].build = { order: 2, effect: 'fade' };
    expect((await s.call('PUT', `/v1/cast/desk/slides/${deck.id}`, { baseRev: deck.rev, deck })).status).toBe(200);
    expect(await show(s)).toMatchObject({ builds: 2, build: 1 });
  });

  it('sound files: MP3, M4A, WAV and OGG up to 50 MB, checked by their first bytes', async () => {
    const s = await setup();
    const bytes = (head, n = 4096) => { const b = new Uint8Array(n); b.set(head); return b; };
    const mp3 = await s.upload('audio/mpeg', bytes([0x49, 0x44, 0x33, 4, 0]), 'tone.mp3');
    await s.upload('audio/mpeg', bytes([0xff, 0xfb, 0x90, 0x64]), 'frames.mp3');
    await s.upload('audio/mp4', bytes([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20]), 'tone.m4a');
    await s.upload('audio/wav', bytes([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x41, 0x56, 0x45]), 'tone.wav');
    await s.upload('audio/ogg', bytes([0x4f, 0x67, 0x67, 0x53, 0, 2]), 'tone.ogg');
    const big = await s.call('POST', '/v1/cast/desk/slides/assets', { type: 'audio/mpeg', bytes: 50 * 1024 * 1024 + 1, name: 'long.mp3' });
    expect([big.status, big.body.reason]).toEqual([413, 'too-big']);
    expect(big.body.error).toMatch(/50 MB/);
    expect((await s.call('POST', '/v1/cast/desk/slides/assets', { type: 'audio/flac', bytes: 10, name: 'x.flac' })).body.reason).toBe('type');
    // A "sound" that is a picture is refused (and deleted).
    const start = await s.call('POST', '/v1/cast/desk/slides/assets', { type: 'audio/mpeg', bytes: 64, name: 'fake.mp3' });
    await s.call('PUT', `/v1/cast/desk/slides/assets/${start.body.id}/0`, png(64));
    expect((await s.call('POST', `/v1/cast/desk/slides/assets/${start.body.id}/done`, {})).body.reason).toBe('type');
    // On a slide, kept, and read by the TV like any asset.
    const made = (await s.call('POST', '/v1/cast/desk/slides', { title: 'Music' })).body.deck;
    const audio = { id: iid(7), kind: 'audio', asset: mp3, x: 1740, y: 60, w: 120, h: 120, volume: 60, loop: true, keep: true };
    const saved = await s.call('PUT', `/v1/cast/desk/slides/${made.id}`, { baseRev: made.rev, deck: { ...made, slides: [slide(sid(1), [audio])] } });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.deck.slides[0].items[0]).toEqual(audio);
    const read = await s.raw('GET', `/v1/cast/screen/slides/assets/${mp3}`);
    expect([read.status, read.headers.get('content-type')]).toEqual([200, 'audio/mpeg']);
  });
});
