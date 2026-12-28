import { describe, expect, it } from 'vitest';
import { SyncCore } from '../src/sync.js';
import { memoryStore, signInV2 } from './helpers.js';
import { GrandPrix } from '../src/grandprix.js';
import { GP_NOT_ME_PAGE, familyLabel } from '../src/gpnotme.js';
import { GP_NOT_ME_WORDS, GP_SEASON_DEFAULT, closesAt, raceAt } from '../../shared/grandPrix.js';
import { createHistoryKey, keyRing, unwrapPrivateKey } from '../../shared/cloud-crypto.js';
import { createGrandPrixKey, newSignupSecrets, tokenHash } from '../../shared/grandPrixCrypto.js';
import { GP_MASK } from '../../shared/gpHousehold.js';

// "This wasn't me" (owner 2026-12-12; gpnotme.js, routes.md 10.35): the confirmation to the
// family's on-file address carries a link; its page cancels the WHOLE sign-up with one tap, mails
// the family and the owner, prints a CANCEL CAR sheet, and the family is no longer filled in.

const PASS = 'kennebec';
const ENV = { MS_TENANT_ID: 't', MS_CLIENT_ID: 'c', MS_CLIENT_SECRET: 's', PRINT_DISPATCH_TOKEN: 'gh', HANDBOOK_TOKEN: 'machine', GP_ALERT_TO: 'owner@example.org' };
const HEADER = ['Clubber ID', 'Inactive', 'First Name', 'Last Name', 'Birthdate', 'Club', 'Email', 'Alt Email'];
const ROSTER = { header: HEADER, rows: [
  ['101', '', 'Madison', 'Quillfeather', '4/2/2019', 'Sparks', 'madqf@gmail.com', 'dad.quill@example-work.org'],
  ['102', '', 'Oliver', 'Quillfeather', '6/30/2016', 'T&T', 'madqf@gmail.com', ''],
  ['201', '', 'Elizabeth', 'Thornbury', '9/9/2017', 'Sparks', 'thornfam@yahoo.com', ''],
] };
const START = Date.parse('2027-01-10T15:00:00Z');

async function setup() {
  let t = START;
  const storage = memoryStore();
  const mails = [];
  const dispatches = [];
  const fetchFn = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('https://api.github.com/')) { dispatches.push(JSON.parse(init.body)); return new Response(null, { status: 204 }); }
    if (u.startsWith('https://login.microsoftonline.com/')) return Response.json({ access_token: 'app', expires_in: 3600 });
    if (u.startsWith('https://graph.microsoft.com/v1.0/users/')) { mails.push(JSON.parse(init.body)); return new Response(null, { status: 202 }); }
    throw new Error(`unexpected fetch ${u}`);
  };
  const core = new SyncCore({ storage, fetchFn, env: { INITIAL_PASSPHRASE: PASS, ...ENV }, now: () => t, broadcast: () => 1, liveScreens: () => new Set() });
  core.gpLookup.sleep = async () => {};
  const call = async (method, path, body, { token, gp, ip = '10.0.0.1' } = {}) => {
    const res = await core.handle(new Request(`https://sync.test${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(gp ? { 'X-GP-Token': gp } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), ip);
    return { status: res.status, body: await res.json() };
  };
  const h = await createHistoryKey(PASS);
  const ring = await keyRing(await unwrapPrivateKey(h.wrapped, PASS, h.pub), h.pub);
  await storage.put('history:pub', { pub: h.pub, kid: h.kid });
  const session = (await signInV2(core)).body.session;
  expect((await call('PUT', '/v1/grandprix/key', await createGrandPrixKey(h.pub, ring, t), { token: session })).status).toBe(201);
  await core.gpLookup.takeRoster(ROSTER, t);
  let n = 0;
  const look = (first, last) => call('POST', '/v1/grandprix/lookup', { first, last }, { ip: `10.9.0.${++n}` });
  const signUp = async (cars = 2) => {
    const s = newSignupSecrets();
    const doc = await core.grandPrix.list(GP_SEASON_DEFAULT.season);
    const at = new Date(t).toISOString();
    const list = Array.from({ length: cars }, () => ({ n: GrandPrix.takeCar(doc.data, 'junior'), league: 'junior', fee: false }));
    doc.data.list.push({ id: s.id, tokenHash: await tokenHash(s.token), cars: list, build: false, at, changedAt: at, mails: 0 });
    await doc.save();
    return s;
  };
  /** Look up Madison, sign up, confirm with Oliver picked: the family's confirmation and its not-me link. */
  const confirmed = async (typed) => {
    const r = (await look('Madison', 'Quillfeather')).body;
    const su = await signUp();
    const oliver = r.siblings[0].pick;
    const c = await call('POST', '/v1/grandprix/lookup/confirm', { id: su.id, household: r.household, picks: [oliver], key: su.key, skip: typed }, { gp: su.token });
    expect(c.body.mailed).toBe('sent');
    const html = mails.at(-1).message.body.content;
    const link = html.match(/href="(https:\/\/awana\.kvbchurch\.org\/grandprix\/not-me\/#[^"]+)"/)?.[1];
    expect(link).toBeTruthy();
    const [id, tok, key] = link.split('#')[1].split('.');
    return { su, link, ask: { id, token: tok, key } };
  };
  return { core, storage, mails, dispatches, call, look, signUp, confirmed, session, at: (ms) => { t = ms; } };
}

describe('"This wasn\'t me": the link in the family\'s confirmation', () => {
  it('only the confirmation to the address on file carries it, with its words', async () => {
    const s = await setup();
    const { link } = await s.confirmed();
    expect(link.startsWith(GP_NOT_ME_PAGE)).toBe(true);
    const html = s.mails.at(-1).message.body.content;
    expect(html).toContain('This wasn&#39;t me');
    expect(html).toContain(GP_NOT_ME_WORDS.replace(/’/g, '’'));
    // The link's key is never stored: the box cannot be opened from storage alone.
    expect(JSON.stringify([...s.storage.map.entries()])).not.toContain(link.split('.').at(-1));
    expect(JSON.stringify([...s.storage.map.entries()])).not.toMatch(/madqf@gmail|dad\.quill/);
  });

  it('looking says what it would cancel (cars only); nothing is cancelled until the tap', async () => {
    const s = await setup();
    const { ask } = await s.confirmed();
    const look = await s.call('POST', '/v1/grandprix/not-me', ask);
    expect(look.body).toEqual({ state: 'open', cars: [{ n: 1, league: 'junior' }, { n: 2, league: 'junior' }] });
    expect(s.dispatches).toEqual([]);
    expect((await s.call('POST', '/v1/grandprix/not-me', ask)).body.state).toBe('open');   // a scanner opening it twice changes nothing
  });

  it('two taps at once send one set of emails and one CANCEL CAR sheet (IP-20261216-14)', async () => {
    const s = await setup();
    const { ask } = await s.confirmed();
    const before = s.mails.length;
    const [a, b] = await Promise.all([
      s.call('POST', '/v1/grandprix/not-me', { ...ask, cancel: true }),
      s.call('POST', '/v1/grandprix/not-me', { ...ask, cancel: true }),
    ]);
    expect([a.body.state, b.body.state].sort()).toEqual(['cancelled', 'done']);
    expect(s.mails.length).toBe(before + 2);
    expect(s.dispatches).toHaveLength(1);
  });

  it('the tap cancels the whole sign-up, mails the family and the owner, prints a CANCEL CAR sheet, once', async () => {
    const s = await setup();
    const { su, ask } = await s.confirmed();
    const before = s.mails.length;
    const r = await s.call('POST', '/v1/grandprix/not-me', { ...ask, cancel: true });
    expect(r.body.state).toBe('cancelled');
    expect(r.body.mailed).toBe('sent');
    // The sign-up is gone: its own link no longer opens it.
    expect((await s.call('DELETE', `/v1/grandprix/signups/${su.id}`, undefined, { gp: su.token })).status).toBe(404);
    const doc = await s.core.grandPrix.list(GP_SEASON_DEFAULT.season);
    expect(doc.data.list[0]).toMatchObject({ cancelled: true, notMe: true });
    // Two mails: the family's (every address on file, the names), the owner's alert (awana@ and GP_ALERT_TO).
    const [fam, alert] = s.mails.slice(before);
    expect(fam.message.toRecipients.map((x) => x.emailAddress.address).sort()).toEqual(['dad.quill@example-work.org', 'madqf@gmail.com']);
    expect(fam.message.bccRecipients).toEqual([{ emailAddress: { address: 'awana@kvbchurch.org' } }]);
    expect(fam.message.subject).toBe('Your Grand Prix sign-up was cancelled');
    expect(fam.message.body.content).toContain('Madison Quillfeather, Oliver Quillfeather');
    expect(alert.message.toRecipients.map((x) => x.emailAddress.address)).toEqual(['awana@kvbchurch.org', 'owner@example.org']);
    expect(alert.message.bccRecipients).toBeUndefined();   // it is on the To line already
    expect(alert.message.body.content).toContain('Car #1');
    // The print job: a cancel job marked notMe.
    expect(s.dispatches).toHaveLength(1);
    const jobId = s.dispatches[0].inputs.gp_job;
    const job = await s.call('GET', `/v1/grandprix/jobs/${jobId}`, undefined, { token: 'machine' });
    expect(job.body).toMatchObject({ kind: 'cancel', notMe: true, entry: { cars: [{ n: 1, league: 'junior' }, { n: 2, league: 'junior' }] } });
    // A second tap: done, nothing sent again.
    const again = await s.call('POST', '/v1/grandprix/not-me', { ...ask, cancel: true });
    expect(again.body).toEqual({ state: 'done' });
    expect(s.dispatches).toHaveLength(1);
    expect(s.mails.length).toBe(before + 2);
  });

  it('a stranger\'s typed address is no longer offered to the leaders for the family; nor is one from a sign-up its family cancelled', async () => {
    const s = await setup();
    const waiting = async () => (await s.call('GET', '/v1/grandprix/new-emails', undefined, { token: s.session })).body.items.map((i) => i.email);
    const boxes = () => [...s.storage.map.keys()].filter((k) => k.startsWith('gpemails:item:'));
    const { su } = await s.confirmed('parent.new@example.org');
    expect(await waiting()).toEqual(['parent.new@example.org']);
    expect((await s.call('DELETE', `/v1/grandprix/signups/${su.id}`, undefined, { gp: su.token })).status).toBe(200);
    expect(await waiting()).toEqual([]);
    const { ask } = await s.confirmed('stranger@example.org');
    expect(await waiting()).toEqual(['stranger@example.org']);
    expect((await s.call('POST', '/v1/grandprix/not-me', { ...ask, cancel: true })).body.state).toBe('cancelled');
    expect(await waiting()).toEqual([]);
    expect(boxes()).toEqual([]);
  });

  it('the family is asked to sign up only while they still can', async () => {
    const words = async (at) => {
      const s = await setup();
      const { ask } = await s.confirmed();
      s.at(at);
      expect((await s.call('POST', '/v1/grandprix/not-me', { ...ask, cancel: true })).body.mailed).toBe('sent');
      return s.mails.at(-2).message.body.content;
    };
    const close = closesAt(GP_SEASON_DEFAULT);
    expect(await words(close - 1)).toContain('If your family would like to race, you can sign up at');
    const after = await words(close);
    expect(after).toContain('so we cancelled it.');
    expect(after).not.toContain('sign up at');
  });

  it('a wrong token or key opens nothing and counts against the network', async () => {
    const s = await setup();
    const { ask } = await s.confirmed();
    expect((await s.call('POST', '/v1/grandprix/not-me', { ...ask, token: 'x'.repeat(43), cancel: true })).status).toBe(404);
    expect((await s.call('POST', '/v1/grandprix/not-me', { ...ask, key: 'A'.repeat(43), cancel: true })).status).toBe(404);
    for (let i = 0; i < 25; i++) await s.call('POST', '/v1/grandprix/not-me', { ...ask, token: 'y'.repeat(43) }, { ip: '10.7.7.7' });
    expect((await s.call('POST', '/v1/grandprix/not-me', ask, { ip: '10.7.7.7' })).status).toBe(429);
    expect((await s.call('POST', '/v1/grandprix/not-me', ask)).body.state).toBe('open');
  });

  it('a sign-up the family cancelled itself, or past race day\'s start, cancels nothing', async () => {
    const s = await setup();
    const { su, ask } = await s.confirmed();
    expect((await s.call('DELETE', `/v1/grandprix/signups/${su.id}`, undefined, { gp: su.token })).status).toBe(200);
    expect((await s.call('POST', '/v1/grandprix/not-me', { ...ask, cancel: true })).body).toEqual({ state: 'gone' });
    const t = await setup();
    const two = await t.confirmed();
    t.at(raceAt(GP_SEASON_DEFAULT) + 1);
    expect((await t.call('POST', '/v1/grandprix/not-me', { ...two.ask, cancel: true })).body).toEqual({ state: 'over' });
  });
});

describe('the fill-in: already signed up, and blocked', () => {
  it('a family that signed up with the fill-in is not filled in again: the answer says signedUp', async () => {
    const s = await setup();
    await s.confirmed();
    const r = await s.look('Oliver', 'Quillfeather');
    expect(r.body).toEqual({ last: '', league: null, siblings: [], parents: [], emails: [], household: '', signedUp: true });
    // Another family still fills in.
    expect((await s.look('Elizabeth', 'Thornbury')).body.last).toBe('Thornbury');
  });

  it('the family\'s own cancel lets the fill-in back; a not-me blocks it, saying nothing, until a leader unblocks', async () => {
    const s = await setup();
    const one = await s.confirmed();
    expect((await s.call('DELETE', `/v1/grandprix/signups/${one.su.id}`, undefined, { gp: one.su.token })).status).toBe(200);
    expect((await s.look('Madison', 'Quillfeather')).body.last).toBe('Quillfeather');
    const two = await s.confirmed();
    await s.call('POST', '/v1/grandprix/not-me', { ...two.ask, cancel: true });
    const blocked = await s.look('Madison', 'Quillfeather');
    expect(blocked.body).toEqual({ last: '', league: null, siblings: [], parents: [], emails: [], household: '' });
    const list = await s.call('GET', '/v1/grandprix/blocked', undefined, { token: s.session });
    expect(list.body.blocked).toHaveLength(1);
    expect(list.body.blocked[0]).toMatchObject({ label: `Q${GP_MASK}r family`, cars: [3, 4] });
    expect(JSON.stringify(list.body)).not.toMatch(/Quillfeather|Madison/);
    expect((await s.call('GET', '/v1/grandprix/blocked')).status).toBe(401);
    expect((await s.call('POST', `/v1/grandprix/blocked/${list.body.blocked[0].id}/unblock`, {}, { token: s.session })).body).toEqual({ ok: true });
    expect((await s.look('Madison', 'Quillfeather')).body.last).toBe('Quillfeather');
  });

  it('Clear this season takes every link and mark', async () => {
    const s = await setup();
    const { ask } = await s.confirmed();
    await s.core.grandPrix.clear();
    expect([...s.storage.map.keys()].filter((k) => k.startsWith('gpnotme:'))).toEqual([]);
    expect((await s.call('POST', '/v1/grandprix/not-me', ask)).status).toBe(404);
  });

  it('the family label is a mask, never a name', () => {
    expect(familyLabel('Madison Quillfeather')).toBe(`Q${GP_MASK}r family`);
    expect(familyLabel('Cher')).toBe(`C${GP_MASK}r's family`);
    expect(familyLabel('')).toBe('A family');
  });
});
