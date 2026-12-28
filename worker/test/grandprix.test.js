import { describe, expect, it, vi } from 'vitest';
import { SyncCore } from '../src/sync.js';
import { memoryStore, signInV2 } from './helpers.js';
import {
  GP_CAR_RANGES, GP_CAR_SKIP, GrandPrix, carAllowed,
  GP_BODY_MAX, GP_CREATES_PER_HOUR, GP_CREATES_PER_NET_DAY, GP_CREATES_PER_NET_HOUR, GP_EDITS_PER_SIGNUP_HOUR, GP_MAILS_PER_SIGNUP,
  GP_MAIL_WAIT_MS, GP_WRONG_TOKEN_MAX, inTime,
} from '../src/grandprix.js';
import { bodyCapFor } from '../src/index.js';
import { GP_CT_B64, GP_PURGE_DAYS, GP_RACERS_MAX, GP_RACERS_PER_SIGNUP, GP_SEASON_DEFAULT, checkSignup, plainOf } from '../../shared/grandPrix.js';
import { createHistoryKey, keyRing, unwrapPrivateKey } from '../../shared/cloud-crypto.js';
import {
  createGrandPrixKey, newSignupSecrets, openAsLeaders, openAsParent, openGrandPrixKey, parseEditHash, sealForLeaders, sealForParent,
} from '../../shared/grandPrixCrypto.js';

// The Grand Prix sign-up (docs/GRAND-PRIX-SIGNUP.md, routes.md 10.30): the Worker stores two
// copies sealed in the parent's browser, assigns car numbers, limits the public routes, and
// never keeps a name, an age, a phone, an email or the private link.

const PASS = 'kennebec';
const MS = { MS_TENANT_ID: 'tenant', MS_CLIENT_ID: 'client', MS_CLIENT_SECRET: 'secret' };
const NAMES = ['Zebulon', 'Quintessa', 'Marigold', 'Oswaldine'];
const EMAIL = 'pat.parent@example.org';
const PHONE = '207-555-0199';
let historyFixture = null;

async function history() {
  if (!historyFixture) {
    const h = await createHistoryKey(PASS);
    const ring = await keyRing(await unwrapPrivateKey(h.wrapped, PASS, h.pub), h.pub);
    historyFixture = { h, ring };
  }
  return historyFixture;
}

async function setup({ env = MS, start = Date.parse('2027-01-10T15:00:00Z'), keyed = true } = {}) {
  let t = start;
  const storage = memoryStore();
  const sent = [];
  /** Microsoft's answer to a send (a test may refuse one with attachments). */
  let graphAnswer = (/** @type {any} */ _body) => 202;
  const fetchFn = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('https://login.microsoftonline.com/')) return Response.json({ access_token: 'app-token', expires_in: 3600 });
    if (u.startsWith('https://graph.microsoft.com/v1.0/users/')) { const body = JSON.parse(init.body); sent.push({ url: u, body }); return new Response(null, { status: graphAnswer(body) }); }
    throw new Error(`unexpected fetch ${u}`);
  };
  const core = new SyncCore({ storage, fetchFn, env: { INITIAL_PASSPHRASE: PASS, ...env }, now: () => t, broadcast: () => 1, liveScreens: () => new Set() });
  let session = '';
  const call = async (method, path, body, { token, gp, ip = '10.0.0.1' } = {}) => {
    const res = await core.handle(new Request(`https://sync.test${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(gp ? { 'X-GP-Token': gp } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), ip);
    return { status: res.status, body: await res.json() };
  };
  const { h, ring } = await history();
  await storage.put('history:pub', { pub: h.pub, kid: h.kid });
  session = (await signInV2(core)).body.session;
  let gpKey = null;
  let gpRing = null;
  if (keyed) {
    gpKey = await createGrandPrixKey(h.pub, ring, t);
    const r = await call('PUT', '/v1/grandprix/key', gpKey, { token: session });
    expect(r.status).toBe(201);
    gpRing = await openGrandPrixKey(ring, gpKey);
  }
  const season = GP_SEASON_DEFAULT;
  /** A sign-up as the page makes it. */
  const form = (n = 2, extra = {}) => ({
    racers: Array.from({ length: n }, (_, i) => ({ first: NAMES[i % NAMES.length], last: 'Tester', league: i % 2 ? 'senior' : 'junior' })),
    parent: { name: 'Pat Parent', phone: PHONE, email: EMAIL }, build: true, ...extra,
  });
  const sealed = async (secrets, f, cars = null) => {
    const c = checkSignup(f, season);
    expect(c.ok).toBe(true);
    const plain = plainOf(c.record);
    return {
      racers: plain.racers.map((r, i) => ({ ...r, ...(cars ? { car: cars[i] } : {}) })), build: plain.build,
      leaders: await sealForLeaders(gpKey.pub, secrets.id, c.record),
      parent: await sealForParent(secrets.key, secrets.id, c.record),
      mail: { email: c.record.parent.email, key: secrets.key },
    };
  };
  const signUp = async (n = 2, opts = {}) => {
    const s = newSignupSecrets();
    const body = { id: s.id, token: s.token, ...(await sealed(s, form(n, opts.form))), ...(opts.extra || {}) };
    const r = await call('POST', '/v1/grandprix/signups', body, { ip: opts.ip });
    return { s, r };
  };
  return { core, storage, sent, graph: (fn) => { graphAnswer = fn; }, call, session: () => session, gpKey: () => gpKey, gpRing: () => gpRing, form, sealed, signUp, tick: (ms) => { t += ms; }, at: (ms) => { t = ms; } };
}

/** Every stored value as one string: none may hold a test name, the email or the phone. */
function storedText(storage) {
  return JSON.stringify([...storage.map.entries()]);
}

describe('Grand Prix: the public page and the key', () => {
  it('says "not set up" until a leader makes the key, then open with the public key', async () => {
    const s = await setup({ keyed: false });
    let r = await s.call('GET', '/v1/grandprix');
    expect(r.body).toMatchObject({ open: false, why: 'not-set-up', pub: null });
    const { h, ring } = await history();
    const key = await createGrandPrixKey(h.pub, ring);
    expect((await s.call('PUT', '/v1/grandprix/key', key)).status).toBe(401);   // a session is needed
    expect((await s.call('PUT', '/v1/grandprix/key', key, { token: s.session() })).status).toBe(201);
    r = await s.call('GET', '/v1/grandprix');
    expect(r.body).toMatchObject({ open: true, why: '', pub: key.pub, kid: key.kid, mail: true });
    expect(r.body.season.race.date).toBe('2027-03-20');
    // First writer wins.
    const other = await createGrandPrixKey(h.pub, ring);
    expect((await s.call('PUT', '/v1/grandprix/key', other, { token: s.session() })).status).toBe(409);
    expect((await s.call('PUT', '/v1/grandprix/key', key, { token: s.session() })).status).toBe(200);
  });

  it('refuses a key whose kid is not its public key, or not sealed to the history key', async () => {
    const s = await setup({ keyed: false });
    const { h, ring } = await history();
    const key = await createGrandPrixKey(h.pub, ring);
    expect((await s.call('PUT', '/v1/grandprix/key', { ...key, kid: '0123456789abcdef' }, { token: s.session() })).body.reason).toBe('bad-key');
    expect((await s.call('PUT', '/v1/grandprix/key', { ...key, sealed: { ...key.sealed, kid: '0123456789abcdef' } }, { token: s.session() })).body.reason).toBe('bad-key');
  });
});

describe('Grand Prix: signing up', () => {
  it('assigns car numbers by league, mails the parent, and stores no name, phone, email or link', async () => {
    const s = await setup();
    const a = await s.signUp(2);
    expect(a.r.status).toBe(200);
    expect(a.r.body.cars).toEqual([{ n: 1, league: 'junior', fee: false }, { n: 50, league: 'senior', fee: false }]);
    expect(a.r.body.changedAt).toMatch(/^2\d{3}-.*Z$/);   // the page says it back with the race sheets (gpjobs.js)
    expect(a.r.body.mailed).toBe('sent');
    const b = await s.signUp(1, { ip: '10.0.0.2' });
    expect(b.r.body.cars.map((c) => c.n)).toEqual([2]);
    const text = storedText(s.storage);
    for (const secret of [...NAMES, 'Tester', 'Pat Parent', EMAIL, PHONE, '2075550199', a.s.token, a.s.key]) expect(text).not.toContain(secret);
    // The email: to the parent, the link and the .ics, no child's name.
    const mail = s.sent.at(-1).body;
    expect(s.sent.at(-1).url).toContain('/users/awana%40kvbchurch.org/sendMail');
    expect(mail.saveToSentItems).toBe(false);
    expect(mail.message.toRecipients[0].emailAddress.address).toBe(EMAIL);
    expect(mail.message.bccRecipients).toEqual([{ emailAddress: { address: 'awana@kvbchurch.org' } }]);   // owner 2026-12-27
    const first = s.sent[0].body.message;
    expect(first.body.content).toContain(`#edit=${a.s.id}.${a.s.token}.${a.s.key}`);
    expect(first.body.content).toContain('2 racers');
    for (const n of [...NAMES, 'Tester', 'Pat Parent']) expect(first.body.content).not.toContain(n);
    const ics = atob(first.attachments[0].contentBytes);
    expect(first.attachments[0].contentType).toBe('text/calendar');
    expect(ics).toContain('Awana Grand Prix family race day');
    expect(ics).toContain('Awana Grand Prix build day');
    for (const n of NAMES) expect(ics).not.toContain(n);
  });

  it('without the Microsoft app: the sign-up stands, mailed "off"', async () => {
    const s = await setup({ env: {} });
    const a = await s.signUp(1);
    expect(a.r.status).toBe(200);
    expect(a.r.body.mailed).toBe('off');
    expect((await s.call('GET', '/v1/grandprix')).body.mail).toBe(false);
  });

  it('the honeypot, a bad shape and an unsealed copy are refused and store nothing', async () => {
    const s = await setup();
    const before = s.storage.map.size;
    expect((await s.signUp(1, { extra: { website: 'http://spam' } })).r.body.reason).toBe('refused');
    expect((await s.signUp(1, { extra: { leaders: { v: 1, ct: 'x' } } })).r.body.reason).toBe('unsealed');
    expect((await s.signUp(1, { extra: { racers: [{ league: 'pro' }] } })).r.body.reason).toBe('racers');
    // Only an Adult League racer can pay the adult fee; the fee is a yes or no.
    expect((await s.signUp(1, { extra: { racers: [{ league: 'junior', fee: true }] } })).r.body.reason).toBe('racers');
    expect((await s.signUp(1, { extra: { racers: [{ league: 'adult' }] } })).r.body.reason).toBe('racers');
    const full = await s.sealed(newSignupSecrets(), s.form(GP_RACERS_PER_SIGNUP));
    const tooMany = await s.call('POST', '/v1/grandprix/signups', { ...newSignupSecrets(), ...full, racers: [...full.racers, { league: 'junior' }] });
    expect(tooMany.status).toBe(400);
    expect(tooMany.body).toMatchObject({ reason: 'racers', error: 'At most 40 racers on one sign-up.' });
    expect(s.storage.map.size).toBe(before);
  });

  it('a family of 40 racers signs up in one sign-up (the 41st is refused above)', async () => {
    const s = await setup();
    const r = await s.signUp(GP_RACERS_PER_SIGNUP);
    expect(r.r.status).toBe(200);
    expect(r.r.body.cars).toHaveLength(GP_RACERS_PER_SIGNUP);
    expect(new Set(r.r.body.cars.map((c) => c.n)).size).toBe(GP_RACERS_PER_SIGNUP);
    expect(r.r.body.mailed).toBe('sent');
  });

  it('caps the body at the edge below the default, with room for two 40-racer copies', () => {
    expect(bodyCapFor('POST', '/v1/grandprix/signups')).toBe(GP_BODY_MAX);
    expect(bodyCapFor('PUT', '/v1/grandprix/signups/abc')).toBe(GP_BODY_MAX);
    // Two sealed copies (base64 GP_CT_B64 each) plus the fields, with generous room.
    expect(GP_BODY_MAX).toBeGreaterThan(2 * GP_CT_B64 + 8 * 1024);
    expect(GP_BODY_MAX).toBeLessThan(256 * 1024);
  });

  it('limits new sign-ups per network per hour and per day, and from everywhere', async () => {
    const s = await setup();
    for (let i = 0; i < GP_CREATES_PER_NET_HOUR; i++) expect((await s.signUp(1)).r.status).toBe(200);
    expect((await s.signUp(1)).r.body.reason).toBe('busy');
    expect((await s.signUp(1, { ip: '10.0.0.9' })).r.status).toBe(200);   // another network
    // IPv6: one /64 is one network.
    for (let i = 0; i < GP_CREATES_PER_NET_HOUR; i++) expect((await s.signUp(1, { ip: `2001:db8:1:2::${i + 1}` })).r.status).toBe(200);
    expect((await s.signUp(1, { ip: '2001:db8:1:2::ff' })).r.body.reason).toBe('busy');
    // The day's cap: over several hours.
    let ok = GP_CREATES_PER_NET_HOUR;
    while (ok < GP_CREATES_PER_NET_DAY) { s.tick(60 * 60 * 1000); for (let i = 0; i < GP_CREATES_PER_NET_HOUR && ok < GP_CREATES_PER_NET_DAY; i++, ok++) expect((await s.signUp(1)).r.status).toBe(200); }
    s.tick(60 * 60 * 1000);
    expect((await s.signUp(1)).r.body.reason).toBe('busy');
    expect(GP_CREATES_PER_HOUR).toBeGreaterThan(GP_CREATES_PER_NET_HOUR);
  });

  it('the global hourly cap holds across networks', async () => {
    const s = await setup();
    s.core.grandPrix.allCreates = Array.from({ length: GP_CREATES_PER_HOUR }, () => Date.parse('2027-01-10T15:00:00Z'));
    expect((await s.signUp(1, { ip: '10.9.9.9' })).r.body.reason).toBe('busy');
    s.tick(60 * 60 * 1000);
    expect((await s.signUp(1, { ip: '10.9.9.9' })).r.status).toBe(200);
  });

  it('closes at the end of build day (4 PM Sat Feb 27, Eastern), and when leaders close it', async () => {
    const s = await setup({ start: Date.parse('2027-02-27T20:59:00Z') });   // 3:59 PM EST
    expect((await s.signUp(1)).r.status).toBe(200);
    s.tick(60 * 1000);   // 4 PM Eastern: build day is over
    const late = await s.signUp(1);
    expect(late.r.status).toBe(409);
    expect(late.r.body.reason).toBe('deadline');
    expect((await s.call('GET', '/v1/grandprix')).body).toMatchObject({ open: false, why: 'deadline' });

    const t = await setup();
    await t.call('PUT', '/v1/grandprix/season', { open: false }, { token: t.session() });
    expect((await t.signUp(1)).r.body.reason).toBe('closed');
    await t.call('PUT', '/v1/grandprix/season', { open: true }, { token: t.session() });
    expect((await t.signUp(1)).r.status).toBe(200);
  });

  it('is full at GP_RACERS_MAX racers', async () => {
    const s = await setup();
    const doc = await s.core.grandPrix.list('2027');
    doc.data.list.push({ id: 'x'.repeat(22), tokenHash: 'h', cars: Array.from({ length: GP_RACERS_MAX - 1 }, (_, i) => ({ n: 100 + i, league: 'adult' })), build: false });
    expect((await s.signUp(2)).r.body).toMatchObject({ reason: 'full', left: 1 });
    expect((await s.signUp(1)).r.status).toBe(200);
    expect((await s.call('GET', '/v1/grandprix')).body.why).toBe('full');
  });
});

describe('Grand Prix: change and cancel with the private link', () => {
  it('reads the parent copy with the token, re-seals on a change, adds and removes racers, never reuses a number', async () => {
    const s = await setup();
    const { s: sec, r } = await s.signUp(2);
    const link = parseEditHash(`#edit=${sec.id}.${sec.token}.${sec.key}`);
    expect(link).toEqual(sec);
    const got = await s.call('GET', `/v1/grandprix/signups/${sec.id}`, undefined, { gp: sec.token });
    expect(got.status).toBe(200);
    const opened = await openAsParent(sec.key, sec.id, got.body.parent);
    expect(opened.racers.map((x) => x.first)).toEqual(['Zebulon', 'Quintessa']);
    // Remove car 1, keep car 2, add one: the new racer gets 3.
    const f = s.form(2);
    f.racers = [f.racers[1], { first: 'Marigold', last: 'Tester', league: 'junior' }];
    const body = await s.sealed(sec, f, [r.body.cars[1].n, null]);
    const ch = await s.call('PUT', `/v1/grandprix/signups/${sec.id}`, body, { gp: sec.token });
    expect(ch.status).toBe(200);
    expect(ch.body.cars).toEqual([{ n: 50, league: 'senior', fee: false }, { n: 2, league: 'junior', fee: false }]);
    expect(s.sent.at(-1).body.message.subject).toBe('Your Grand Prix sign-up was changed');
    // The leaders' copy is the new one.
    const admin = (await s.call('GET', '/v1/grandprix/admin', undefined, { token: s.session() })).body;
    const lead = await openAsLeaders(s.gpRing(), sec.id, admin.signups[0].leaders);
    expect(lead.racers.map((x) => x.first)).toEqual(['Quintessa', 'Marigold']);
    // A number not on this sign-up cannot be claimed.
    const steal = await s.sealed(sec, s.form(1), [99]);
    expect((await s.call('PUT', `/v1/grandprix/signups/${sec.id}`, steal, { gp: sec.token })).body.reason).toBe('racers');
    // Cancel: both copies gone, the numbers retired.
    expect((await s.call('DELETE', `/v1/grandprix/signups/${sec.id}`, undefined, { gp: sec.token })).body).toEqual({ ok: true });
    expect(await s.storage.get(`gp:s:${sec.id}`)).toBeUndefined();
    expect((await s.call('GET', `/v1/grandprix/signups/${sec.id}`, undefined, { gp: sec.token })).status).toBe(404);
    expect((await s.signUp(1, { ip: '10.0.0.5' })).r.body.cars[0].n).toBe(3);   // 1 and 2 retired
    const text = storedText(s.storage);
    for (const secret of [...NAMES, EMAIL, PHONE, sec.token, sec.key]) expect(text).not.toContain(secret);
  });

  it('a wrong token is 404 like a wrong id, and GP_WRONG_TOKEN_MAX of them lock the network', async () => {
    const s = await setup();
    const { s: sec } = await s.signUp(1);
    const wrong = newSignupSecrets().token;
    expect((await s.call('GET', `/v1/grandprix/signups/${sec.id}`, undefined, { gp: wrong })).status).toBe(404);
    expect((await s.call('GET', `/v1/grandprix/signups/${newSignupSecrets().id}`, undefined, { gp: sec.token })).status).toBe(404);
    for (let i = 2; i < GP_WRONG_TOKEN_MAX; i++) await s.call('DELETE', `/v1/grandprix/signups/${sec.id}`, undefined, { gp: wrong });
    expect((await s.call('GET', `/v1/grandprix/signups/${sec.id}`, undefined, { gp: sec.token })).body.reason).toBe('locked');
    expect((await s.call('GET', `/v1/grandprix/signups/${sec.id}`, undefined, { gp: sec.token, ip: '10.1.1.1' })).status).toBe(200);
    s.tick(10 * 60 * 1000);
    expect((await s.call('GET', `/v1/grandprix/signups/${sec.id}`, undefined, { gp: sec.token })).status).toBe(200);
  });

  it('after the deadline a racer whose number is given at check-in can be renamed; adding is still refused (IP-20261216-15)', async () => {
    const s = await setup({ start: Date.parse('2027-02-26T15:00:00Z') });
    const doc = await s.core.grandPrix.list(GP_SEASON_DEFAULT.season);
    doc.data.next.junior = 1000;   // the Junior numbers used up: new Junior racers get theirs at check-in
    await doc.save();
    const { s: sec, r } = await s.signUp(1);
    expect(r.body.cars).toEqual([{ n: null, league: 'junior', fee: false }]);
    s.at(Date.parse('2027-02-28T15:00:00Z'));
    const rename = await s.sealed(sec, s.form(1, { racers: [{ first: 'Renamed', last: 'Tester', league: 'junior' }] }), [null]);
    const ok = await s.call('PUT', `/v1/grandprix/signups/${sec.id}`, rename, { gp: sec.token });
    expect(ok.status).toBe(200);
    expect(ok.body.cars).toEqual([{ n: null, league: 'junior', fee: false }]);
    const add = await s.sealed(sec, s.form(2), [null, null]);
    expect((await s.call('PUT', `/v1/grandprix/signups/${sec.id}`, add, { gp: sec.token })).body.reason).toBe('deadline');
  });

  it('after the deadline: names may change and a sign-up may be cancelled, no racer added', async () => {
    const s = await setup({ start: Date.parse('2027-02-26T15:00:00Z') });
    const { s: sec, r } = await s.signUp(1);
    s.at(Date.parse('2027-02-28T15:00:00Z'));
    const add = await s.sealed(sec, s.form(2), [r.body.cars[0].n, null]);
    expect((await s.call('PUT', `/v1/grandprix/signups/${sec.id}`, add, { gp: sec.token })).body.reason).toBe('deadline');
    const rename = await s.sealed(sec, s.form(1), [r.body.cars[0].n]);
    expect((await s.call('PUT', `/v1/grandprix/signups/${sec.id}`, rename, { gp: sec.token })).status).toBe(200);
    expect((await s.call('DELETE', `/v1/grandprix/signups/${sec.id}`, undefined, { gp: sec.token })).status).toBe(200);
  });

  it('limits changes per sign-up and confirmation emails per sign-up', async () => {
    const s = await setup();
    const { s: sec, r } = await s.signUp(1);
    const body = await s.sealed(sec, s.form(1), [r.body.cars[0].n]);
    const mailed = [];
    for (let i = 0; i < GP_EDITS_PER_SIGNUP_HOUR; i++) mailed.push((await s.call('PUT', `/v1/grandprix/signups/${sec.id}`, body, { gp: sec.token })).body.mailed);
    expect(mailed.filter((m) => m === 'sent').length).toBe(GP_MAILS_PER_SIGNUP - 1);
    expect(mailed.at(-1)).toBe('limit');
    expect((await s.call('PUT', `/v1/grandprix/signups/${sec.id}`, body, { gp: sec.token })).body.reason).toBe('busy');
  });
});

describe('Grand Prix: a change is emailed to everyone on the family\'s record (owner 2026-12-27)', () => {
  const MOM = 'mom.tester@gmail.com';
  const DAD = 'dad.tester@example-work.org';
  const MASKS = ['mom···@gmail.com', 'dad···@···'];
  /** A sign-up; `home`: the addresses on file that /lookup/confirm keeps sealed (gpreminder.js). */
  async function family(home = [MOM, DAD], email = EMAIL) {
    const s = await setup();
    const { s: sec, r } = await s.signUp(1, { form: { parent: { name: 'Pat Parent', phone: PHONE, email } } });
    const doc = await s.core.grandPrix.list(GP_SEASON_DEFAULT.season);
    const entry = doc.data.list[0];
    if (home.length) await s.core.gpReminder.onFile(entry, { e: home, k: [{ p: 'p', n: 'Zebulon Tester' }] }, []);
    s.sent.length = 0;
    /** `typed`: the address in the form, '' = left empty (the page then sends the link's key alone). */
    const change = async (typed, extra = {}) => {
      const body = await s.sealed(sec, s.form(1), [r.body.cars[0].n]);
      return s.call('PUT', `/v1/grandprix/signups/${sec.id}`, { ...body, mail: typed ? { email: typed, key: sec.key } : { key: sec.key }, ...extra }, { gp: sec.token });
    };
    const read = async () => (await s.call('GET', `/v1/grandprix/signups/${sec.id}`, undefined, { gp: sec.token })).body;
    const to = () => s.sent.map((m) => m.body.message.toRecipients.map((x) => x.emailAddress.address));
    return { s, sec, entry, change, read, to };
  }

  it('the address typed and both parents on file get it, each once, and nobody reads an address they did not know', async () => {
    const f = await family();
    const r = await f.change('aunt@example.org');
    expect(r.body).toMatchObject({ mailed: 'sent', to: MASKS });
    expect(f.to()).toEqual([[MOM, DAD], ['aunt@example.org']]);
    for (const { body } of f.s.sent) {
      expect(body.saveToSentItems).toBe(false);
      expect(body.message.subject).toBe('Your Grand Prix sign-up was changed');
      expect(body.message.bccRecipients).toEqual([{ emailAddress: { address: 'awana@kvbchurch.org' } }]);
      expect(body.message.body.content).toContain(`#edit=${f.sec.id}.${f.sec.token}.${f.sec.key}`);
      expect(body.message.body.content).not.toMatch(/Zebulon|Tester/);
    }
    expect(JSON.stringify(r.body)).not.toMatch(/tester@/);
    expect(storedText(f.s.storage)).not.toMatch(/tester@|aunt@/);
  });

  it('one of the parents typed it: one message to both, each once', async () => {
    const f = await family();
    expect((await f.change('Mom.Tester@Gmail.com')).body).toMatchObject({ mailed: 'sent', to: [MASKS[1]] });
    expect(f.to()).toEqual([[MOM, DAD]]);
  });

  it('nothing typed: the ones on file get it, and the page can say who', async () => {
    const f = await family();
    expect((await f.read()).onFile).toEqual(MASKS);
    expect((await f.change('')).body).toMatchObject({ mailed: 'none', to: MASKS });
    expect(f.to()).toEqual([[MOM, DAD]]);
    // The address typed at first was taken out of the form: no reminder goes there either.
    expect(await f.s.core.gpReminder.open(`${f.sec.id}|typed`)).toBeNull();
  });

  it('nobody on file, or their addresses deleted since: the typed address alone, as before', async () => {
    const f = await family([]);
    expect((await f.read()).onFile).toEqual([]);
    expect((await f.change(EMAIL)).body).toMatchObject({ mailed: 'sent', to: [] });
    expect((await f.change('')).body).toMatchObject({ mailed: 'none', to: [] });
    expect(f.to()).toEqual([[EMAIL]]);
    const g = await family();
    await g.s.core.gpReminder.forgetAll();
    expect((await g.change(EMAIL)).body).toMatchObject({ mailed: 'sent', to: [] });
    expect(g.to()).toEqual([[EMAIL]]);
  });

  it('counts once a change against the cap; past it nobody is mailed, and the page does not say they will be', async () => {
    const f = await family();
    for (let i = 1; i < GP_MAILS_PER_SIGNUP; i++) expect((await f.change('aunt@example.org')).body.mailed).toBe('sent');
    const n = f.s.sent.length;
    expect((await f.read()).onFile).toEqual([]);
    expect((await f.change('aunt@example.org')).body).toMatchObject({ mailed: 'limit', to: [] });
    expect((await f.change('')).body).toMatchObject({ mailed: 'limit', to: [] });
    expect(f.s.sent).toHaveLength(n);
  });

  it('says truthfully who was not reached', async () => {
    const f = await family();
    const toHome = (b) => b.message.toRecipients.some((x) => x.emailAddress.address === MOM);
    f.s.graph((b) => (toHome(b) ? 500 : 202));
    expect((await f.change('aunt@example.org')).body).toMatchObject({ mailed: 'sent', to: [] });
    expect((await f.change('')).body).toMatchObject({ mailed: 'failed', to: [] });
    f.s.graph((b) => (toHome(b) ? 202 : 500));
    expect((await f.change('aunt@example.org')).body).toMatchObject({ mailed: 'failed', to: MASKS });
  });

  it('a page opened before 2026-12-27 asks for the email after: the ones on file get it too', async () => {
    const f = await family();
    expect((await f.change(EMAIL, { mailLater: true })).body).toMatchObject({ mailed: 'later', to: [] });
    expect(f.s.sent).toHaveLength(0);
    const r = await f.s.call('POST', `/v1/grandprix/signups/${f.sec.id}/mail`, { mail: { email: EMAIL, key: f.sec.key } }, { gp: f.sec.token });
    expect(r.body).toEqual({ mailed: 'sent' });
    expect(f.to()).toEqual([[MOM, DAD], [EMAIL]]);
  });

  it('a new sign-up still needs an address with its key, and a wrong one is refused either way', async () => {
    const f = await family();
    const n = newSignupSecrets();
    const body = await f.s.sealed(n, f.s.form(1));
    expect((await f.s.call('POST', '/v1/grandprix/signups', { id: n.id, token: n.token, ...body, mail: { key: n.key } })).body.reason).toBe('bad');
    expect((await f.change('', { mail: { email: 'nope', key: f.sec.key } })).body.reason).toBe('bad');
    expect((await f.change('', { mail: { email: '' } })).body.reason).toBe('bad');
  });
});

describe('Grand Prix: the leaders', () => {
  it('admin needs a session; counts each league, build day, and the adults who pay; the leaders open every copy', async () => {
    const s = await setup();
    expect((await s.call('GET', '/v1/grandprix/admin')).status).toBe(401);
    const r = (first, league) => ({ first, last: 'Tester', league });
    await s.signUp(2);   // junior and senior
    await s.signUp(1, { ip: '10.0.0.3', form: { build: false, racers: [r('Oswaldine', 'adult-pay')] } });
    await s.signUp(3, { ip: '10.0.0.4', form: { racers: [r('Zebulon', 'junior'), r('Marigold', 'adult'), r('Pat', 'adult-pay')] } });
    const a = (await s.call('GET', '/v1/grandprix/admin', undefined, { token: s.session() })).body;
    // A Journey student races in the Adult League for free; the two grown-ups pay.
    expect(a.counts).toMatchObject({ signups: 3, racers: 6, junior: 2, senior: 1, adult: 3, adults: 2, build: 2 });
    expect(a.mail).toEqual({ ready: true, from: 'awana@kvbchurch.org' });
    expect(a.key.pub).toBe(s.gpKey().pub);
    for (const one of a.signups) expect((await openAsLeaders(s.gpRing(), one.id, one.leaders)).parent.email).toBe(EMAIL);
  });

  it('a season edit is cleaned; dates move the deadline; bad ages fall back', async () => {
    const s = await setup();
    const r = await s.call('PUT', '/v1/grandprix/season', { season: { closes: { date: '2027-01-09', at: '12:00' }, leagues: [{ id: 'junior', min: 3, max: 9 }, { id: 'senior', min: 8, max: 12 }] } }, { token: s.session() });
    expect(r.status).toBe(200);
    expect(r.body.season.closes).toEqual({ date: '2027-01-09', at: '12:00' });
    expect(r.body.season.leagues).toEqual(GP_SEASON_DEFAULT.leagues);   // overlapping ages refused
    expect((await s.call('GET', '/v1/grandprix')).body.why).toBe('deadline');
    expect((await s.call('PUT', '/v1/grandprix/season', {}, { token: s.session() })).status).toBe(400);
  });

  it('the code’s dates count until a leader saves the dates or taps Pause or Open; from then on the saved ones do', async () => {
    const s = await setup();
    await s.signUp(1);
    await s.call('GET', '/v1/grandprix');
    await s.call('GET', '/v1/grandprix/admin', undefined, { token: s.session() });
    expect(await s.storage.get('gp:season')).toBeUndefined();   // a sign-up or a look never keeps the dates
    await s.call('PUT', '/v1/grandprix/season', { open: false }, { token: s.session() });
    const kept = await s.storage.get('gp:season');
    expect(kept.season).toMatchObject({ build: { date: GP_SEASON_DEFAULT.build.date }, closes: GP_SEASON_DEFAULT.closes });
    // A restart reads the saved dates, whatever the code says by then (owner 2026-12-27: build day moved in the code).
    await s.storage.put('gp:season', { ...kept, open: true, season: { ...kept.season, build: { ...kept.season.build, date: '2027-03-06' }, closes: { date: '2027-03-06', at: '16:00' } } });
    const again = new GrandPrix({ storage: s.storage, now: () => Date.parse('2027-01-10T15:00:00Z'), mail: () => null });
    expect((await again.publicView()).season).toMatchObject({ build: { date: '2027-03-06' }, closes: { date: '2027-03-06' } });
  });

  it('a race moved to another year is refused while the season has sign-ups, and allowed once cleared (IP-20261216-10)', async () => {
    const s = await setup();
    const race = { ...GP_SEASON_DEFAULT.race, date: '2028-03-18' };
    // No sign-ups yet: a year change is fine (and back again).
    expect((await s.call('PUT', '/v1/grandprix/season', { season: { race } }, { token: s.session() })).body.season.season).toBe('2028');
    expect((await s.call('PUT', '/v1/grandprix/season', { season: { race: GP_SEASON_DEFAULT.race } }, { token: s.session() })).body.season.season).toBe('2027');
    await s.signUp(1);
    const r = await s.call('PUT', '/v1/grandprix/season', { season: { race } }, { token: s.session() });
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ reason: 'season-year', error: 'Clear this season before moving the race to another year.' });
    expect((await s.call('GET', '/v1/grandprix/admin', undefined, { token: s.session() })).body.season.season).toBe('2027');
    // A change within the year still goes through.
    const same = await s.call('PUT', '/v1/grandprix/season', { season: { race: { ...GP_SEASON_DEFAULT.race, date: '2027-03-27' } } }, { token: s.session() });
    expect(same.status).toBe(200);
    expect((await s.call('POST', '/v1/grandprix/clear', { season: '2027' }, { token: s.session() })).body).toEqual({ cleared: 1 });
    expect((await s.call('PUT', '/v1/grandprix/season', { season: { race } }, { token: s.session() })).status).toBe(200);
  });

  it('"Clear this season" and the purge after race day delete every sealed copy; numbers still never reused', async () => {
    const s = await setup();
    const { s: sec } = await s.signUp(2);
    expect((await s.call('POST', '/v1/grandprix/clear', { season: '2026' }, { token: s.session() })).body.reason).toBe('confirm');
    expect((await s.call('POST', '/v1/grandprix/clear', { season: '2027' }, { token: s.session() })).body).toEqual({ cleared: 1 });
    expect(await s.storage.get(`gp:s:${sec.id}`)).toBeUndefined();
    expect((await s.signUp(1, { ip: '10.0.0.6' })).r.body.cars[0].n).toBe(2);   // 1 was given before the clear

    // The cron: nothing before race day + GP_PURGE_DAYS, everything after.
    s.at(Date.parse('2027-03-21T12:00:00Z'));
    expect(await s.core.grandPrix.purge()).toBe(0);
    s.at(Date.parse('2027-03-20T12:00:00Z') + (GP_PURGE_DAYS + 2) * 86400000);
    await s.core.cron().catch(() => {});
    expect([...s.storage.map.keys()].filter((k) => k.startsWith('gp:s:'))).toEqual([]);
    expect((await s.core.grandPrix.list('2027')).data.list).toEqual([]);
  });

  it('the routes are registered with the auth the design says', async () => {
    const s = await setup({ keyed: false });
    expect(s.core.registry.list()).toEqual(expect.arrayContaining([
      'GET /v1/grandprix public', 'POST /v1/grandprix/signups public', 'GET /v1/grandprix/signups/:id public',
      'PUT /v1/grandprix/signups/:id public', 'DELETE /v1/grandprix/signups/:id public',
      'GET /v1/grandprix/admin session', 'PUT /v1/grandprix/season session', 'PUT /v1/grandprix/key session', 'POST /v1/grandprix/clear session',
    ]));
  });
});

describe('Grand Prix: car numbers by league (owner 2026-12-11)', () => {
  it('Junior 1-49, Senior 50-99, Adult League 100 and up; never 66 or 69, nor any number holding them', () => {
    expect(GP_CAR_RANGES).toEqual({ junior: [1, 49], senior: [50, 99], adult: [100, Infinity] });
    expect(GP_CAR_SKIP).toEqual(['66', '69']);
    for (const n of [66, 69, 166, 169, 266, 669, 696, 1066]) expect(carAllowed(n), String(n)).toBe(false);
    for (const n of [6, 9, 65, 67, 68, 70, 96, 100, 616]) expect(carAllowed(n), String(n)).toBe(true);
    const data = GrandPrix.freshList();
    const senior = Array.from({ length: 48 }, () => GrandPrix.takeCar(data, 'senior'));
    expect(senior[0]).toBe(50);
    expect(senior).not.toContain(66);
    expect(senior).not.toContain(69);
    expect(senior.at(-1)).toBe(99);
    // Senior is full (48 numbers): no number, never one from another range.
    expect(GrandPrix.takeCar(data, 'senior')).toBeNull();
    expect(GrandPrix.fullLeagues(data)).toEqual(['senior']);
    const junior = Array.from({ length: 49 }, () => GrandPrix.takeCar(data, 'junior'));
    expect(junior).toEqual(Array.from({ length: 49 }, (_, i) => i + 1));
    expect(GrandPrix.takeCar(data, 'junior')).toBeNull();
    const adult = Array.from({ length: 80 }, () => GrandPrix.takeCar(data, 'adult'));
    expect(adult[0]).toBe(100);
    expect(adult.some((n) => /66|69/.test(String(n)))).toBe(false);
    expect(adult).not.toContain(166);
    expect(new Set(adult).size).toBe(80);
  });

  it('a full league still signs up, with no number (given at check-in), and the leaders see it is full', async () => {
    const s = await setup();
    const doc = await s.core.grandPrix.list('2027');
    doc.data.next.junior = 50;
    const r = await s.signUp(1);
    expect(r.r.status).toBe(200);
    expect(r.r.body.cars).toEqual([{ n: null, league: 'junior', fee: false }]);
    expect(s.sent.at(-1).body.message.body.content).toContain('Given at check-in');
    const a = (await s.call('GET', '/v1/grandprix/admin', undefined, { token: s.session() })).body;
    expect(a.full).toEqual(['junior']);
  });

  it('a league change through the link moves the racer to the new range; the old number is retired', async () => {
    const s = await setup();
    const { s: sec, r } = await s.signUp(1);
    expect(r.body.cars[0].n).toBe(1);
    const f = s.form(1);
    f.racers[0].league = 'senior';
    const ch = await s.call('PUT', `/v1/grandprix/signups/${sec.id}`, await s.sealed(sec, f, [1]), { gp: sec.token });
    expect(ch.body.cars).toEqual([{ n: 50, league: 'senior', fee: false }]);
    expect((await s.signUp(1, { ip: '10.0.0.8' })).r.body.cars[0].n).toBe(2);   // 1 is never given again
  });
});

// Families get no race sheet (owner 2026-12-27: the leaders print them and hand each family theirs),
// and the email goes with the sign-up itself. A page opened before that still says mailLater, makes
// its sheets and asks for the email with them: the sheets are ignored, the email still goes.
const pdfB64 = (text = 'race sheet') => Buffer.from(`%PDF-1.7\n${text}\n%%EOF`).toString('base64');
describe('Grand Prix: a page opened before the race sheets went', () => {
  it('mailLater then /mail with its sheets: the email once, no sheet attached, stored or named', async () => {
    const s = await setup();
    const { s: sec, r } = await s.signUp(2, { extra: { mailLater: true } });
    expect(r.status).toBe(200);
    expect(r.body.mailed).toBe('later');
    expect(s.sent).toHaveLength(0);
    const mail = { email: EMAIL, key: sec.key };
    const sheets = [{ name: `${String(r.body.cars[0].n).padStart(3, '0')} Tester, Zebulon.pdf`, pdf: pdfB64('Zebulon Tester') }, { name: 'TBD Tester, Quintessa.pdf', pdf: pdfB64() }];
    expect((await s.call('POST', `/v1/grandprix/signups/${sec.id}/mail`, { mail, sheets }, { gp: 'x'.repeat(43) })).status).toBe(404);
    const m = await s.call('POST', `/v1/grandprix/signups/${sec.id}/mail`, { mail, sheets }, { gp: sec.token });
    expect(m.body).toEqual({ mailed: 'sent' });
    const sent = s.sent.at(-1).body.message;
    expect(sent.toRecipients[0].emailAddress.address).toBe(EMAIL);
    expect(sent.attachments.map((a) => [a.name, a.contentType])).toEqual([['grand-prix-2027.ics', 'text/calendar']]);
    expect(sent.body.content).not.toMatch(/race sheet|print|download/i);
    expect(sent.body.content).not.toContain('Zebulon');
    // Once: a second ask is refused, and nothing of the sheets is kept.
    expect((await s.call('POST', `/v1/grandprix/signups/${sec.id}/mail`, { mail, sheets }, { gp: sec.token })).body.reason).toBe('not-due');
    const text = storedText(s.storage);
    for (const x of ['Zebulon', 'Quintessa', sheets[0].pdf, EMAIL]) expect(text).not.toContain(x);
  });

  it('a change with mailLater: the changed email after, once; without it the email goes with the sign-up', async () => {
    const s = await setup();
    const { s: sec, r } = await s.signUp(1);
    expect(r.body.mailed).toBe('sent');
    expect(s.sent).toHaveLength(1);
    const body = { ...(await s.sealed(sec, s.form(2), [r.body.cars[0].n, null])), mailLater: true };
    const c = await s.call('PUT', `/v1/grandprix/signups/${sec.id}`, body, { gp: sec.token });
    expect(c.body.mailed).toBe('later');
    expect(s.sent).toHaveLength(1);
    const m = await s.call('POST', `/v1/grandprix/signups/${sec.id}/mail`, { mail: { email: EMAIL, key: sec.key }, sheets: 'anything at all' }, { gp: sec.token });
    expect(m.body).toEqual({ mailed: 'sent' });
    expect(s.sent.at(-1).body.message.subject).toBe('Your Grand Prix sign-up was changed');
    expect((await s.call('POST', `/v1/grandprix/signups/${sec.id}/mail`, { mail: { email: EMAIL, key: sec.key } }, { gp: sec.token })).body.reason).toBe('not-due');
    expect((await s.call('POST', '/v1/grandprix/signups', { mailLater: 'yes' })).status).toBe(400);
  });
});

describe('Grand Prix: the email never holds the sign-up up', () => {
  it('a place typed with a phone’s curly apostrophe: signed up, and the calendar file says it in UTF-8', async () => {
    const s = await setup();
    const where = 'Children’s wing';
    await s.call('PUT', '/v1/grandprix/season', { season: { build: { where } } }, { token: s.session() });
    const { s: sec, r } = await s.signUp(1);
    expect(r).toMatchObject({ status: 200, body: { mailed: 'sent' } });
    const bytes = Uint8Array.from(atob(s.sent.at(-1).body.message.attachments[0].contentBytes), (c) => c.charCodeAt(0));
    expect(new TextDecoder().decode(bytes)).toContain(where);
    // A change says it too.
    const body = await s.sealed(sec, s.form(1), [r.body.cars[0].n]);
    expect((await s.call('PUT', `/v1/grandprix/signups/${sec.id}`, body, { gp: sec.token })).body.mailed).toBe('sent');
  });

  it('an email that cannot be made or sent never fails the sign-up: "failed", signed up once, the reminder address kept', async () => {
    const s = await setup();
    const kept = vi.spyOn(s.core.grandPrix.reminders, 'signedUp');
    const real = s.core.grandPrix.mail;
    let keptFirst = null;
    s.core.grandPrix.mail = () => ({ configured: () => true, from: () => 'awana@kvbchurch.org', graph: () => { keptFirst = kept.mock.calls.length; throw new Error(EMAIL); } });
    const lines = vi.spyOn(s.core.grandPrix, 'log');
    const { r } = await s.signUp(1);
    expect(r).toMatchObject({ status: 200, body: { mailed: 'failed', cars: [{ n: 1 }] } });
    expect(keptFirst).toBe(1);   // kept before the email, which a parent may not wait for
    expect((await s.core.grandPrix.list('2027')).data.list).toHaveLength(1);
    expect(JSON.stringify(lines.mock.calls)).not.toContain(EMAIL);
    s.core.grandPrix.mail = real;
  });

  it('the same sign-up sent again (its answer was lost) is "taken" before any other refusal, and its token reads it', async () => {
    const s = await setup();
    const sec = newSignupSecrets();
    const body = { id: sec.id, token: sec.token, ...(await s.sealed(sec, s.form(2))) };
    expect((await s.call('POST', '/v1/grandprix/signups', body)).status).toBe(200);
    for (let i = 1; i < GP_CREATES_PER_NET_HOUR; i++) await s.signUp(1);
    expect((await s.signUp(1)).r.body.reason).toBe('busy');
    const again = await s.call('POST', '/v1/grandprix/signups', body);
    expect(again).toMatchObject({ status: 409, body: { reason: 'taken' } });
    const got = await s.call('GET', `/v1/grandprix/signups/${sec.id}`, undefined, { gp: sec.token });
    expect(got.body).toMatchObject({ mailed: 'sent', cars: [{ n: 1 }, { n: 50 }] });
    s.at(Date.parse('2027-02-28T15:00:00Z'));   // closed since
    expect((await s.call('POST', '/v1/grandprix/signups', body)).body.reason).toBe('taken');
    expect((await s.core.grandPrix.list('2027')).data.list.filter((e) => e.id === sec.id)).toHaveLength(1);
  });

  it('a racer whose number is given at check-in is not in the calendar file as "Car #null"', async () => {
    const s = await setup();
    const doc = await s.core.grandPrix.list(GP_SEASON_DEFAULT.season);
    doc.data.next.junior = 1000;   // the Junior numbers used up
    await doc.save();
    const ics = () => Buffer.from(s.sent.at(-1).body.message.attachments[0].contentBytes, 'base64').toString('utf8').replace(/\r\n /g, '');
    expect((await s.signUp(2)).r.body.cars.map((c) => c.n)).toEqual([null, 50]);
    expect(ics()).toContain('DESCRIPTION:Car #50. Cars checked in by');
    await s.signUp(1);
    expect(ics()).toContain('DESCRIPTION:Cars checked in by');
    expect(ics()).not.toContain('null');
  });

  it('a change after sign-ups closed: the email says nothing about adding racers', async () => {
    const s = await setup({ start: Date.parse('2027-02-26T15:00:00Z') });
    const { s: sec, r } = await s.signUp(1);
    expect(s.sent.at(-1).body.message.body.content).toContain('You can add racers until');
    s.at(Date.parse('2027-03-05T15:00:00Z'));
    await s.call('PUT', `/v1/grandprix/signups/${sec.id}`, await s.sealed(sec, s.form(1), [r.body.cars[0].n]), { gp: sec.token });
    expect(s.sent.at(-1).body.message.subject).toBe('Your Grand Prix sign-up was changed');
    expect(s.sent.at(-1).body.message.body.content).not.toContain('You can add racers');
  });

  it('Microsoft that does not answer: the sign-up is saved with its numbers and says the email failed', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const wait = inTime(new Promise(() => {}));
      vi.advanceTimersByTime(GP_MAIL_WAIT_MS);
      expect((await wait).ok).toBe(false);
      expect(await inTime(Promise.resolve({ ok: true, status: 202 }))).toEqual({ ok: true, status: 202 });
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
    const s = await setup();
    s.graph(() => 503);
    const { r } = await s.signUp(1);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ mailed: 'failed', cars: [{ n: 1 }] });
  });
});
