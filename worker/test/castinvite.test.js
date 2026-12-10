import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { SyncCore } from '../src/sync.js';
import { bodyCapFor } from '../src/index.js';
import {
  INVITES_BYTES_MAX, INVITES_LIVE_MAX, INVITE_BYTES_MAX, INVITE_FILES_MAX, INVITE_ITEMS_MAX, churchDate, inviteDate, inviteEnds,
} from '../src/castinvite.js';
import { memoryStore, signInV2 } from './helpers.js';
import { CLASSROOM_CLIP_PART_BYTES, planEntries } from '../../shared/classroomRemote.js';

// Cast: "Invite a presenter" (owner 2026-12-02; src/routes.md 10.18 "Invite a presenter"):
// the helper makes an invite at the desk; the visitor sends their things ahead with the link
// and rehearses; on the night the things are in the plan as a section named after them.

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 1, 2, 3]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const KEY = `InviteKey_${'k'.repeat(33)}`;

/** Tuesday 2026-12-01, 2 pm in Maine. */
const TUESDAY = Date.parse('2026-12-01T19:00:00Z');

async function setup({ env = {} } = {}) {
  let t = TUESDAY;
  const store = memoryStore();
  const dispatched = [];
  const core = new SyncCore({
    storage: store,
    env: { INITIAL_PASSPHRASE: 'kennebec', PRINT_DISPATCH_TOKEN: 'gh-token', HANDBOOK_TOKEN: 'machine', ...env },
    now: () => t,
    fetchFn: async (url, init) => {
      if (String(url).startsWith('https://api.github.com/')) { dispatched.push(JSON.parse(init.body)); return new Response(null, { status: 204 }); }
      throw new Error(`unexpected fetch ${url}`);
    },
    broadcast: () => 1,
    liveScreens: () => new Set(),
  });
  const session = (await signInV2(core)).body.session;
  const raw = (method, path, body, { auth = session, cast = '', invite = '' } = {}) => core.handle(new Request(`https://sync.test${path}`, {
    method,
    headers: { 'Content-Type': body instanceof Uint8Array ? 'application/octet-stream' : 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}), ...(cast ? { 'X-Cast-Token': cast } : {}), ...(invite ? { 'X-Cast-Invite': invite } : {}) },
    body: body === undefined ? undefined : (body instanceof Uint8Array ? body : JSON.stringify(body)),
  }), '10.0.0.9');
  const call = async (...a) => { const res = await raw(...a); return { status: res.status, body: await res.json() }; };
  const make = async (name = 'Mark Jones', date = '2026-12-06') => (await call('POST', '/v1/cast/desk/invites', { name, date })).body;
  const as = (token) => ({ auth: '', invite: token });
  /** One file sent with the invite, finished. */
  const send = async (token, bytes = PDF, type = 'application/pdf', name = 'Mission trip to Peru.pdf') => {
    const start = await call('POST', '/v1/cast/invite/files', { type, bytes: bytes.length, name }, as(token));
    if (start.status !== 200) return start;
    const { id, parts, partBytes } = start.body;
    for (let n = 0; n < parts; n += 1) expect((await call('PUT', `/v1/cast/invite/files/${id}/${n}`, bytes.subarray(n * partBytes, (n + 1) * partBytes), as(token))).status).toBe(200);
    return call('POST', `/v1/cast/invite/files/${id}/done`, {}, as(token));
  };
  return { core, store, raw, call, make, as, send, dispatched, tick: (ms) => { t += ms; }, at: (ms) => { t = ms; }, now: () => t };
}

describe('Cast invites: the dates (America/New_York)', () => {
  it('ends at the end of its date plus a day of grace; only today to 60 days ahead', () => {
    expect(churchDate(TUESDAY)).toBe('2026-12-01');
    // Sunday 2026-12-06 ends Tuesday 2026-12-08 at midnight Eastern (05:00 UTC in December).
    expect(new Date(inviteEnds('2026-12-06')).toISOString()).toBe('2026-12-08T05:00:00.000Z');
    // Summer time: 04:00 UTC.
    expect(new Date(inviteEnds('2027-06-06')).toISOString()).toBe('2027-06-08T04:00:00.000Z');
    expect(inviteDate('2026-12-06', TUESDAY)).toBe('2026-12-06');
    expect(inviteDate('2026-12-01', TUESDAY)).toBe('2026-12-01');
    expect(inviteDate('2026-11-30', TUESDAY)).toBe('');
    expect(inviteDate('2027-02-15', TUESDAY)).toBe('');
    expect(inviteDate('2026-02-30', TUESDAY)).toBe('');
    expect(inviteDate('next sunday', TUESDAY)).toBe('');
  });
});

describe('Cast invites: made, listed and cancelled at the desk only', () => {
  it('create gives the token once; the list never has it; storage keeps only its hash', async () => {
    const s = await setup();
    const made = await s.make();
    expect(made.ok).toBe(true);
    expect(made.token).toMatch(/^i[a-z0-9]{32}$/);
    expect(made.invite).toMatchObject({ name: 'Mark Jones', date: '2026-12-06', items: 0 });
    const list = (await s.call('GET', '/v1/cast/desk/invites')).body;
    expect(list.invites).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain(made.token);
    expect(list).toMatchObject({ bytes: 0, max: INVITES_BYTES_MAX, liveMax: INVITES_LIVE_MAX, limits: { files: INVITE_FILES_MAX, items: INVITE_ITEMS_MAX, bytes: INVITE_BYTES_MAX } });
    // Nothing stored holds the token itself.
    const stored = JSON.stringify([...(await s.store.list({ prefix: 'castinv' })).values()]);
    expect(stored).not.toContain(made.token);
    expect(stored).toMatch(/"hash":"[0-9a-f]{64}"/);
  });

  it('only the computer\'s sign-in makes, lists or cancels: no presenter token, no invite token, nobody', async () => {
    const s = await setup();
    const { code } = (await s.call('POST', '/v1/cast/open', {})).body;
    const { token } = (await s.call('POST', '/v1/cast/join', { code }, { auth: '' })).body;
    const made = await s.make();
    for (const who of [{ auth: '' }, { auth: '', cast: token }, { auth: '', invite: made.token }]) {
      expect((await s.call('POST', '/v1/cast/desk/invites', { name: 'X', date: '2026-12-06' }, who)).status).toBe(401);
      expect((await s.call('GET', '/v1/cast/desk/invites', undefined, who)).status).toBe(401);
      expect((await s.call('DELETE', `/v1/cast/desk/invites/${made.invite.id}`, undefined, who)).status).toBe(401);
    }
    expect((await s.call('GET', '/v1/cast/desk/invites')).body.invites).toHaveLength(1);
  });

  it('a name and a real date; at most INVITES_LIVE_MAX open at once', async () => {
    const s = await setup();
    expect((await s.call('POST', '/v1/cast/desk/invites', { name: '  ', date: '2026-12-06' })).body.reason).toBe('name');
    expect((await s.call('POST', '/v1/cast/desk/invites', { name: 'A', date: '2026-11-29' })).body.reason).toBe('date');
    const long = (await s.call('POST', '/v1/cast/desk/invites', { name: `Pastor ${'x'.repeat(80)}`, date: '2026-12-06' })).body;
    expect(long.invite.name).toHaveLength(60);
    for (let i = 1; i < INVITES_LIVE_MAX; i += 1) expect((await s.make(`Guest ${i}`)).ok).toBe(true);
    const full = await s.call('POST', '/v1/cast/desk/invites', { name: 'One more', date: '2026-12-06' });
    expect([full.status, full.body.reason]).toEqual([409, 'full']);
  });

  it('a cancelled invite\'s link says so calmly; its things and its plan section are gone', async () => {
    const s = await setup();
    const made = await s.make();
    expect((await s.send(made.token)).status).toBe(200);
    const plan = () => s.call('GET', '/v1/cast/desk/state').then((r) => r.body.plan);
    expect((await plan()).sections.some((x) => x.title === 'Mark Jones')).toBe(true);
    expect((await s.call('DELETE', `/v1/cast/desk/invites/${made.invite.id}`)).status).toBe(200);
    const gone = await s.call('GET', '/v1/cast/invite', undefined, s.as(made.token));
    expect([gone.status, gone.body.reason]).toEqual([401, 'revoked']);
    expect(gone.body.error).toMatch(/cancelled by the church/);
    expect((await plan()).sections.some((x) => x.title === 'Mark Jones')).toBe(false);
    expect((await s.store.list({ prefix: 'castinvmeta:' })).size).toBe(0);
    expect((await s.store.list({ prefix: 'castinvpart:' })).size).toBe(0);
    expect((await s.call('GET', '/v1/cast/desk/invites')).body.invites).toHaveLength(0);
    // A wrong token: a plain "ended or not complete", never which.
    const wrong = await s.call('GET', '/v1/cast/invite', undefined, s.as(`i${'0'.repeat(32)}`));
    expect([wrong.status, wrong.body.reason]).toEqual([401, 'invite']);
  });
});

describe('Cast invites: a change re-reads the invite (CAST-SEC-02)', () => {
  // The holder check passed before the change waited its turn; the invite may be gone by then.
  const holderOf = (s, token) => s.core.invites.holder(new Request('https://sync.test/', { headers: { 'X-Cast-Invite': token } }));

  it('an invite cancelled after the holder check is refused by the change, and nothing is written', async () => {
    const s = await setup();
    const made = await s.make();
    const { inv } = await holderOf(s, made.token);
    expect((await s.call('DELETE', `/v1/cast/desk/invites/${made.invite.id}`)).status).toBe(200);
    const file = await s.core.invites.fileStart(inv, { type: 'application/pdf', bytes: PDF.length, name: 'late.pdf' });
    expect([file.status, (await file.json()).reason]).toEqual([401, 'revoked']);
    const item = await s.core.invites.removeItem(inv, 'anything');
    expect([item.status, (await item.json()).reason]).toEqual([401, 'revoked']);
    const link = await s.core.invites.addLink(inv, { item: { kind: 'video' } });
    expect([link.status, (await link.json()).reason]).toEqual([401, 'revoked']);
    expect((await s.store.list({ prefix: 'castinvmeta:' })).size).toBe(0);
  });

  it('an invite that ended and was deleted after the holder check gets the ended answer, not a crash', async () => {
    const s = await setup();
    const made = await s.make();
    const { inv } = await holderOf(s, made.token);
    s.tick(60 * 24 * 60 * 60 * 1000);   // well past its date and the day of grace
    await s.core.invites.sweep();
    const link = await s.core.invites.addLink(inv, { item: { kind: 'video' } });
    expect([link.status, (await link.json()).reason]).toEqual([401, 'invite']);
  });
});

describe('Cast invites: the holder sends things ahead', () => {
  it('a file becomes one of the invite\'s things and an entry of its plan section, named after the presenter', async () => {
    const s = await setup();
    const made = await s.make();
    const got = await s.send(made.token);
    expect(got.status).toBe(200);
    expect(got.body.invite.items).toEqual([expect.objectContaining({ kind: 'pdf', title: 'Mission trip to Peru', type: 'application/pdf', bytes: PDF.length })]);
    const plan = (await s.call('GET', '/v1/cast/desk/state')).body.plan;
    const sec = plan.sections.find((x) => x.title === 'Mark Jones');
    expect(sec.entries.map((e) => e.item.kind)).toEqual(['pdf']);
    expect(sec.id).toBe(got.body.invite.section);
    // A YouTube link too; then one removed.
    const yt = await s.call('POST', '/v1/cast/invite/items', { item: { id: 'bplaceholder', kind: 'video', youtube: 'dQw4w9WgXcQ', title: 'Our song' } }, s.as(made.token));
    expect(yt.body.invite.items.map((x) => x.kind)).toEqual(['pdf', 'video']);
    expect((await s.call('POST', '/v1/cast/invite/items', { item: { id: 'bplaceholder', kind: 'text', text: 'Hi' } }, s.as(made.token))).status).toBe(400);
    const left = await s.call('DELETE', `/v1/cast/invite/items/${got.body.invite.items[0].id}`, undefined, s.as(made.token));
    expect(left.body.invite.items.map((x) => x.kind)).toEqual(['video']);
    expect((await s.store.list({ prefix: 'castinvmeta:' })).size).toBe(0);
    const after = (await s.call('GET', '/v1/cast/desk/state')).body.plan.sections.find((x) => x.title === 'Mark Jones');
    expect(after.entries.map((e) => e.item.kind)).toEqual(['video']);
  });

  it('the holder reads back their own files (rehearsal), never another invite\'s; a presenter token is not an invite', async () => {
    const s = await setup();
    const a = await s.make('Mark Jones');
    const b = await s.make('Ruth Lee');
    const fileId = (await s.send(a.token)).body.invite.items[0].file;
    const mine = await s.raw('GET', `/v1/cast/invite/files/${fileId}`, undefined, s.as(a.token));
    expect(new Uint8Array(await mine.arrayBuffer())).toEqual(PDF);
    expect((await s.raw('GET', `/v1/cast/invite/files/${fileId}`, undefined, s.as(b.token))).status).toBe(404);
    expect((await s.raw('GET', `/v1/cast/invite/files/${fileId}`, undefined, { auth: '' })).status).toBe(401);
    // Ruth can neither send parts of Mark's upload nor finish it.
    const start = await s.call('POST', '/v1/cast/invite/files', { type: 'image/png', bytes: PNG.length, name: 'a.png' }, s.as(a.token));
    expect((await s.call('PUT', `/v1/cast/invite/files/${start.body.id}/0`, PNG, s.as(b.token))).status).toBe(404);
    expect((await s.call('POST', `/v1/cast/invite/files/${start.body.id}/done`, {}, s.as(b.token))).status).toBe(404);
    const { code } = (await s.call('POST', '/v1/cast/open', {})).body;
    const { token } = (await s.call('POST', '/v1/cast/join', { code }, { auth: '' })).body;
    expect((await s.call('GET', '/v1/cast/invite', undefined, { auth: '', cast: token })).status).toBe(401);
  });

  it('caps: files, things and bytes an invite holds, and all of them together', async () => {
    const s = await setup();
    const made = await s.make();
    for (let i = 0; i < INVITE_FILES_MAX; i += 1) expect((await s.send(made.token, PNG, 'image/png', `p${i}.png`)).status).toBe(200);
    const one = await s.call('POST', '/v1/cast/invite/files', { type: 'image/png', bytes: PNG.length, name: 'x.png' }, s.as(made.token));
    expect([one.status, one.body.reason]).toEqual([413, 'full']);
    const big = await s.make('Big talk');
    const huge = await s.call('POST', '/v1/cast/invite/files', { type: 'video/mp4', bytes: 200 * 1024 * 1024, name: 'a.mp4' }, s.as(big.token));
    expect(huge.status).toBe(200);
    const more = await s.call('POST', '/v1/cast/invite/files', { type: 'application/pdf', bytes: 20 * 1024 * 1024, name: 'b.pdf' }, s.as(big.token));
    expect(more.status).toBe(200);
    // A started upload does not count until it is finished; finished ones do (stored as `bytes`).
    const inv = [...(await s.store.list({ prefix: 'castinv:' })).values()].find((i) => i.name === 'Big talk');
    await s.store.put(`castinv:${inv.id}`, { ...inv, bytes: INVITE_BYTES_MAX - 10 });
    const over = await s.call('POST', '/v1/cast/invite/files', { type: 'image/png', bytes: 100, name: 'c.png' }, s.as(big.token));
    expect([over.status, over.body.reason]).toEqual([413, 'too-big']);
    const other = await s.make('Third');
    await s.store.put(`castinv:${inv.id}`, { ...inv, bytes: INVITES_BYTES_MAX - 10 });
    const space = await s.call('POST', '/v1/cast/invite/files', { type: 'image/png', bytes: 100, name: 'c.png' }, s.as(other.token));
    expect([space.status, space.body.reason]).toEqual([413, 'space']);
  });

  it('a PowerPoint is made into slides the usual way; the PDF and its notes are the invite\'s, not the room\'s', async () => {
    const s = await setup();
    const made = await s.make();
    const ct = new Uint8Array(4000).fill(7);
    const start = await s.call('POST', '/v1/cast/invite/convert', { bytes: ct.length, name: 'Mission trip.pptx' }, s.as(made.token));
    expect(start.status).toBe(200);
    const id = start.body.id;
    expect((await s.call('PUT', `/v1/cast/invite/convert/${id}/0`, ct, s.as(made.token))).status).toBe(200);
    expect((await s.call('POST', `/v1/cast/invite/convert/${id}/start`, { key: KEY }, s.as(made.token))).body.where).toBe('cloud');
    expect(s.dispatched).toHaveLength(1);
    // Another invite cannot read its status.
    const other = await s.make('Ruth Lee');
    expect((await s.call('GET', `/v1/cast/invite/convert/${id}`, undefined, s.as(other.token))).status).toBe(404);
    // The room opening meanwhile does not drop it.
    await s.call('POST', '/v1/cast/open', {});
    const sealed = crypto.getRandomValues(new Uint8Array(200));
    expect((await s.call('PUT', `/v1/cast/convert/${id}/notes`, sealed, { auth: 'machine' })).status).toBe(200);
    expect((await s.call('PUT', `/v1/cast/convert/${id}/result`, PDF, { auth: 'machine' })).status).toBe(200);
    const st = (await s.call('GET', `/v1/cast/invite/convert/${id}`, undefined, s.as(made.token))).body;
    expect(st).toMatchObject({ status: 'done', notes: true, file: { kind: 'pdf' } });
    expect((await s.store.list({ prefix: 'castmeta:' })).size).toBe(0);
    const inv = (await s.call('GET', '/v1/cast/invite', undefined, s.as(made.token))).body.invite;
    expect(inv.items).toEqual([expect.objectContaining({ kind: 'pdf', file: st.file.id, title: 'Mission trip' })]);
    const notes = await s.raw('GET', `/v1/cast/invite/files/${st.file.id}/notes`, undefined, s.as(made.token));
    expect(new Uint8Array(await notes.arrayBuffer())).toEqual(sealed);
  });
});

describe('Cast invites: a refused conversion costs no quota (WRK2-BUG-03)', () => {
  it('converts the cast side refuses (empty file) do not use up the hour or the day; the next real one starts', async () => {
    const s = await setup();
    const made = await s.make();
    for (let i = 0; i < 25; i++) {
      const bad = await s.call('POST', '/v1/cast/invite/convert', { bytes: 5, name: 'x.pptx' }, s.as(made.token));
      expect([bad.status, bad.body.reason]).toEqual([400, 'empty']);
    }
    const inv = [...(await s.store.list({ prefix: 'castinv:' })).values()][0];
    expect(inv.sent?.bytes || 0).toBe(0);
    const ok = await s.call('POST', '/v1/cast/invite/convert', { bytes: 4000, name: 'Real.pptx' }, s.as(made.token));
    expect(ok.status).toBe(200);
  });
});

describe('Cast invites: a PowerPoint starts in the invite\'s turn (IP-20261209-03)', () => {
  const holderOf = (s, token) => s.core.invites.holder(new Request('https://sync.test/', { headers: { 'X-Cast-Invite': token } }));

  it('a convert start beside an upload finishing keeps both: the new thing and the day\'s count', async () => {
    const s = await setup();
    const made = await s.make();
    const st = (await s.call('POST', '/v1/cast/invite/files', { type: 'image/png', bytes: PNG.length, name: 'p.png' }, s.as(made.token))).body;
    for (let n = 0; n < st.parts; n += 1) await s.call('PUT', `/v1/cast/invite/files/${st.id}/${n}`, PNG.subarray(n * st.partBytes, (n + 1) * st.partBytes), s.as(made.token));
    // The upload finishes the moment the conversion has started, while the invite's record is
    // being read for the day's count (a slow read: the record as it was when asked).
    const get = s.store.get.bind(s.store);
    let slow = false;
    s.store.get = async (key) => {
      const value = await get(key);
      if (slow && key === `castinv:${made.invite.id}`) { slow = false; await new Promise((r) => setTimeout(r, 100)); }
      return value;
    };
    const convertStart = s.core.cast.convertStart.bind(s.core.cast);
    let finishing;
    s.core.cast.convertStart = async (...a) => {
      const res = await convertStart(...a);
      finishing = s.call('POST', `/v1/cast/invite/files/${st.id}/done`, {}, s.as(made.token));
      slow = true;
      return res;
    };
    const conv = await s.call('POST', '/v1/cast/invite/convert', { bytes: 4000, name: 'Talk.pptx' }, s.as(made.token));
    const done = await finishing;
    expect([conv.status, done.status]).toEqual([200, 200]);
    const inv = [...(await s.store.list({ prefix: 'castinv:' })).values()].find((i) => i.id === made.invite.id);
    expect(inv.items.map((x) => x.item.file)).toEqual([st.id]);
    expect(inv.bytes).toBe(PNG.length);
    expect(inv.sent.bytes).toBe(PNG.length + 20 * 1024 * 1024);
  });

  it('a convert after the invite was cancelled gets the calm cancelled answer, not a 500', async () => {
    const s = await setup();
    const made = await s.make();
    const { inv } = await holderOf(s, made.token);
    expect((await s.call('DELETE', `/v1/cast/desk/invites/${made.invite.id}`)).status).toBe(200);
    const res = await s.core.invites.convertStart(inv, { bytes: 4000, name: 'Late.pptx' });
    expect([res.status, (await res.json()).reason]).toEqual([401, 'revoked']);
    expect((await s.store.list({ prefix: 'castconv:' })).size).toBe(0);
  });
});

describe('Cast invites: unfinished uploads count against the space (IP-20261209-07)', () => {
  it('started uploads count toward the invite\'s and all invites\' bytes until finished or quiet an hour', async () => {
    const s = await setup();
    const MB = 1024 * 1024;
    const start = (token, type, bytes, name) => s.call('POST', '/v1/cast/invite/files', { type, bytes, name }, s.as(token));
    const a = await s.make('Mark Jones');
    expect((await start(a.token, 'video/mp4', 200 * MB, 'a.mp4')).status).toBe(200);
    expect((await start(a.token, 'application/pdf', 20 * MB, 'b.pdf')).status).toBe(200);
    expect((await start(a.token, 'application/pdf', 20 * MB, 'c.pdf')).status).toBe(200);
    // 240 MB started, none finished: 20 MB more would pass the invite's 250 MB.
    const over = await start(a.token, 'application/pdf', 20 * MB, 'd.pdf');
    expect([over.status, over.body.reason]).toEqual([413, 'too-big']);
    const b = await s.make('Ruth Lee');
    expect((await start(b.token, 'video/mp4', 200 * MB, 'e.mp4')).status).toBe(200);
    expect((await start(b.token, 'application/pdf', 20 * MB, 'f.pdf')).status).toBe(200);
    expect((await start(b.token, 'application/pdf', 20 * MB, 'g.pdf')).status).toBe(200);
    // 480 MB started across two invites: a third's video would pass the 500 MB for all of them.
    const c = await s.make('Third');
    const space = await start(c.token, 'video/mp4', 200 * MB, 'h.mp4');
    expect([space.status, space.body.reason]).toEqual([413, 'space']);
    // Quiet an hour, they are left over: deleted, and the space is free again.
    s.tick(61 * 60 * 1000);
    expect((await start(c.token, 'video/mp4', 200 * MB, 'h.mp4')).status).toBe(200);
    expect((await s.store.list({ prefix: 'castinvmeta:' })).size).toBe(1);
  });
});

describe('Cast invites: caps hold at the finish (CAST-SEC-01)', () => {
  it('uploads all started before any finished cannot go past the file cap; the extra is refused and its file deleted', async () => {
    const s = await setup();
    const made = await s.make();
    const starts = [];
    for (let i = 0; i < INVITE_FILES_MAX + 1; i += 1) {
      const st = await s.call('POST', '/v1/cast/invite/files', { type: 'image/png', bytes: PNG.length, name: `p${i}.png` }, s.as(made.token));
      expect(st.status).toBe(200);
      starts.push(st.body);
    }
    const ends = [];
    for (const st of starts) {
      for (let n = 0; n < st.parts; n += 1) await s.call('PUT', `/v1/cast/invite/files/${st.id}/${n}`, PNG.subarray(n * st.partBytes, (n + 1) * st.partBytes), s.as(made.token));
      ends.push(await s.call('POST', `/v1/cast/invite/files/${st.id}/done`, {}, s.as(made.token)));
    }
    expect(ends.slice(0, INVITE_FILES_MAX).map((r) => r.status)).toEqual(Array(INVITE_FILES_MAX).fill(200));
    const last = ends[INVITE_FILES_MAX];
    expect([last.status, last.body.reason]).toEqual([413, 'full']);
    const inv = [...(await s.store.list({ prefix: 'castinv:' })).values()][0];
    expect(inv.items).toHaveLength(INVITE_FILES_MAX);
    expect((await s.store.list({ prefix: 'castinvmeta:' })).size).toBe(INVITE_FILES_MAX);
  });
});

describe('Cast invites: on the night', () => {
  it('the room opening, closing and resetting keep the invite\'s things; the TV reads them; the desk says Ready', async () => {
    const s = await setup();
    const made = await s.make();
    const fileId = (await s.send(made.token)).body.invite.items[0].file;
    // Sunday evening.
    s.at(Date.parse('2026-12-06T23:00:00Z'));
    const { code } = (await s.call('POST', '/v1/cast/open', {})).body;
    await s.call('POST', '/v1/cast/reset', {});
    await s.call('POST', '/v1/cast/close', {});
    await s.call('POST', '/v1/cast/open', {});
    const state = (await s.call('GET', '/v1/cast/desk/state')).body;
    expect(state.ready).toEqual([{ name: 'Mark Jones', items: 1, section: made.invite && expect.any(String) }]);
    expect(planEntries(state.plan).map((e) => e.item.file)).toContain(fileId);
    const tv = await s.raw('GET', `/v1/cast/screen/files/${fileId}`);
    expect(new Uint8Array(await tv.arrayBuffer())).toEqual(PDF);
    expect(code).toMatch(/^\d{6}$/);
  });

  it('Start my presentation: the invite AND the code\'s token; the things put back if taken out; the first goes up', async () => {
    const s = await setup();
    const made = await s.make();
    await s.send(made.token);
    s.at(Date.parse('2026-12-06T23:00:00Z'));
    const { code } = (await s.call('POST', '/v1/cast/open', {})).body;
    const { token } = (await s.call('POST', '/v1/cast/join', { code }, { auth: '' })).body;
    // The helper emptied the plan by mistake.
    const doc = (await s.call('GET', '/v1/cast/desk/state')).body.plan;
    await s.call('PUT', '/v1/cast/desk/plan', { baseRev: doc.rev, sections: [{ id: 'bplansection1', title: 'Plan', entries: [] }] });
    expect((await s.call('POST', '/v1/cast/invite/start', {}, { auth: '', cast: token })).status).toBe(401);
    expect((await s.call('POST', '/v1/cast/invite/start', {}, { auth: '', invite: made.token })).status).toBe(401);
    const go = await s.call('POST', '/v1/cast/invite/start', {}, { auth: '', cast: token, invite: made.token });
    expect(go.status).toBe(200);
    const stage = (await s.call('GET', '/v1/cast/screen')).body.stage;
    expect(stage.show.button).toMatchObject({ kind: 'pdf', title: 'Mission trip to Peru' });
    expect(go.body.plan.sections.find((x) => x.title === 'Mark Jones').entries).toHaveLength(1);
  });

  it('past its date and a day of grace, everything of an invite is deleted (the cron, or any read)', async () => {
    const s = await setup();
    const made = await s.make();
    await s.send(made.token);
    s.at(inviteEnds('2026-12-06') - 1000);
    expect((await s.call('GET', '/v1/cast/invite', undefined, s.as(made.token))).status).toBe(200);
    s.at(inviteEnds('2026-12-06') + 1000);
    await s.core.invites.sweep();
    expect((await s.store.list({ prefix: 'castinv' })).size).toBe(0);
    const plan = (await s.call('GET', '/v1/cast/desk/state')).body.plan;
    expect(plan.sections.some((x) => x.title === 'Mark Jones')).toBe(false);
    expect((await s.call('GET', '/v1/cast/invite', undefined, s.as(made.token))).body.reason).toBe('invite');
  });
});

describe('Cast invites: the edge and the source', () => {
  it('an invite file\'s parts get the clip\'s cap at the edge; the token is never logged', () => {
    expect(bodyCapFor('PUT', '/v1/cast/invite/files/fabc/3')).toBe(CLASSROOM_CLIP_PART_BYTES);
    const src = readFileSync(new URL('../src/castinvite.js', import.meta.url), 'utf8');
    expect(src).not.toMatch(/console\./);
  });
});
