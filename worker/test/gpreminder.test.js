import { describe, expect, it } from 'vitest';
import { SyncCore } from '../src/sync.js';
import { memoryStore, signInV2 } from './helpers.js';
import {
  GP_REMINDER_RETRY_MS, GP_REMINDER_TRIES, GP_REMINDER_TESTS_PER_HOUR, buildStartsAt, raceReminderAt, raceReminderMail, raceReminderWhenWords,
  raceStartsAt, reminderAt, reminderMail, reminderWhenWords,
} from '../src/gpreminder.js';
import { GP_BUILD_SAFETY, GP_SEASON_DEFAULT, checkSignup, plainOf, sanitizeSeason } from '../../shared/grandPrix.js';
import { createHistoryKey, keyRing, unwrapPrivateKey } from '../../shared/cloud-crypto.js';
import { createGrandPrixKey, newSignupSecrets, sealForLeaders, sealForParent } from '../../shared/grandPrixCrypto.js';

// The reminders (gpreminder.js, routes.md 10.32): the build-day one a week before build day and the
// race-week one to every family a week before race day, at 10 AM Eastern, from the Worker's own
// alarm, to addresses kept SEALED only until the last of them goes.

const PASS = 'kennebec';
const MS = { MS_TENANT_ID: 'tenant', MS_CLIENT_ID: 'client', MS_CLIENT_SECRET: 'secret' };
const EMAIL = 'pat.parent@example.org';
const HOME = ['mom.home@example.net', 'dad.home@example.net'];
const KIDS = ['Zebulon Tester', 'Quintessa Tester'];
const SEND_AT = Date.parse('2027-02-20T15:00:00Z');   // Sat 2027-02-20 10:00 AM EST
const RACE_AT = Date.parse('2027-03-13T15:00:00Z');   // Sat 2027-03-13 10:00 AM EST (daylight time starts the next day)
const RACE_STARTS = Date.parse('2027-03-20T18:00:00Z');   // Sat 2027-03-20 2:00 PM EDT
let fixture = null;

async function setup({ env = MS, graph = () => 202 } = {}) {
  let t = Date.parse('2027-01-10T15:00:00Z');
  const storage = memoryStore();
  const sent = [];
  const fetchFn = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('https://login.microsoftonline.com/')) return Response.json({ access_token: 'app-token', expires_in: 3600 });
    if (u.startsWith('https://graph.microsoft.com/v1.0/users/')) {
      const status = graph(sent.length);
      if (status === 0) throw new Error('no network');
      sent.push({ url: u, body: JSON.parse(init.body), status });
      return new Response(null, { status });
    }
    throw new Error(`unexpected fetch ${u}`);
  };
  const alarm = { at: null, set(ms) { this.at = ms; }, get() { return this.at; } };
  const core = new SyncCore({ storage, fetchFn, env: { INITIAL_PASSPHRASE: PASS, ...env }, now: () => t, broadcast: () => 1, liveScreens: () => new Set(), alarms: alarm });
  const call = async (method, path, body, { token, gp, ip = '10.0.0.1' } = {}) => {
    const res = await core.handle(new Request(`https://sync.test${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(gp ? { 'X-GP-Token': gp } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), ip);
    return { status: res.status, body: await res.json() };
  };
  if (!fixture) {
    const h = await createHistoryKey(PASS);
    fixture = { h, ring: await keyRing(await unwrapPrivateKey(h.wrapped, PASS, h.pub), h.pub) };
  }
  await storage.put('history:pub', { pub: fixture.h.pub, kid: fixture.h.kid });
  const session = (await signInV2(core)).body.session;
  const gpKey = await createGrandPrixKey(fixture.h.pub, fixture.ring, t);
  expect((await call('PUT', '/v1/grandprix/key', gpKey, { token: session })).status).toBe(201);
  const RACERS = [{ first: 'Zebulon', last: 'Tester', league: 'junior' }, { first: 'Quintessa', last: 'Tester', league: 'senior' }];
  const body = async (secrets, { build = true, email = EMAIL, cars = null, racers = RACERS } = {}) => {
    const c = checkSignup({ racers,
      parent: { name: 'Pat Parent', phone: '207-555-0199', email: email || '' }, build }, GP_SEASON_DEFAULT, { emailOptional: !email });
    const plain = plainOf(c.record);
    return {
      racers: plain.racers.map((r, i) => ({ ...r, ...(cars ? { car: cars[i] } : {}) })), build: plain.build,
      leaders: await sealForLeaders(gpKey.pub, secrets.id, c.record), parent: await sealForParent(secrets.key, secrets.id, c.record),
      ...(email ? { mail: { email, key: secrets.key } } : {}),
    };
  };
  const signUp = async (o = {}) => {
    const s = newSignupSecrets();
    const r = await call('POST', '/v1/grandprix/signups', { id: s.id, token: s.token, ...(await body(s, o)) });
    expect(r.status).toBe(200);
    return { s, cars: r.body.cars.map((c) => c.n) };
  };
  const edit = async (su, o) => call('PUT', `/v1/grandprix/signups/${su.s.id}`, await body(su.s, { cars: su.cars, ...o }), { gp: su.s.token });
  const entryOf = async (id) => (await core.grandPrix.list('2027')).data.list.find((e) => e.id === id);
  /** Run the Durable Object's alarm at an instant. */
  const alarmAt = async (ms) => { t = ms; await core.alarm(); };
  const reminders = () => sent.filter((m) => /^Build day is/.test(m.body.message.subject));
  const races = () => sent.filter((m) => /^Family race day is/.test(m.body.message.subject));
  return { core, storage, sent, call, session, signUp, edit, entryOf, alarm, alarmAt, reminders, races, at: (ms) => { t = ms; } };
}

const parts = (s) => [...s.storage.map.keys()].filter((k) => k.startsWith('gpreminder:p:'));

describe('Grand Prix reminder: the time', () => {
  it('goes Sat 2027-02-20 at 10:00 AM Eastern for the 2027-02-27 build day', () => {
    expect(new Date(reminderAt(GP_SEASON_DEFAULT)).toISOString()).toBe('2027-02-20T15:00:00.000Z');
    expect(reminderWhenWords(GP_SEASON_DEFAULT)).toBe('Sat, Feb 20 at 10 AM');
    expect(new Date(buildStartsAt(GP_SEASON_DEFAULT)).toISOString()).toBe('2027-02-27T19:00:00.000Z');
  });

  it('stays 10 AM Eastern across the change to daylight time (Mar 14, 2027) and the change back', () => {
    const on = (date, days = 7) => new Date(reminderAt(sanitizeSeason({ ...GP_SEASON_DEFAULT, build: { ...GP_SEASON_DEFAULT.build, date }, reminderDaysBefore: days }))).toISOString();
    expect(on('2027-03-20')).toBe('2027-03-13T15:00:00.000Z');   // the Saturday before: EST
    expect(on('2027-03-21')).toBe('2027-03-14T14:00:00.000Z');   // the day it changes: EDT
    expect(on('2027-03-27')).toBe('2027-03-20T14:00:00.000Z');   // EDT
    expect(on('2026-11-14', 10)).toBe('2026-11-04T15:00:00.000Z');   // back to EST (Nov 1)
  });

  it('takes the days from the season (1-21), else 7', () => {
    expect(sanitizeSeason({ ...GP_SEASON_DEFAULT, reminderDaysBefore: 3 }).reminderDaysBefore).toBe(3);
    expect(sanitizeSeason({ ...GP_SEASON_DEFAULT, reminderDaysBefore: 40 }).reminderDaysBefore).toBe(7);
    expect(sanitizeSeason({}).reminderDaysBefore).toBe(7);
    expect(new Date(reminderAt(sanitizeSeason({ ...GP_SEASON_DEFAULT, reminderDaysBefore: 3 }))).toISOString()).toBe('2027-02-24T15:00:00.000Z');
  });

  it('pulls the alarm to the reminder time, never later than one already set', async () => {
    const s = await setup();
    s.alarm.at = null;
    await s.signUp();
    expect(s.alarm.at).toBe(SEND_AT);
    s.alarm.at = Date.parse('2027-01-11T00:00:00Z');
    await s.core.gpReminder.arm();
    expect(s.alarm.at).toBe(Date.parse('2027-01-11T00:00:00Z'));
  });
});

describe('Grand Prix reminder: sending', () => {
  it('sends once, at its time, with the date, place, cars and the safety note; the address waits only for the race-week one', async () => {
    const s = await setup();
    const su = await s.signUp();
    const before = s.sent.length;
    await s.alarmAt(SEND_AT - 60_000);
    expect(s.sent.length).toBe(before);
    await s.alarmAt(SEND_AT);
    const r = s.reminders();
    expect(r.length).toBe(1);
    const m = r[0].body;
    expect(m.saveToSentItems).toBe(false);
    expect(m.message.toRecipients).toEqual([{ emailAddress: { address: EMAIL } }]);
    expect(m.message.bccRecipients).toEqual([{ emailAddress: { address: 'awana@kvbchurch.org' } }]);
    expect(m.message.subject).toBe('Build day is next Saturday');
    const html = m.message.body.content;
    expect(html).toContain('Saturday, February 27, 2 PM to 4 PM');
    expect(html).toContain('Fellowship hall');
    expect(html).toContain(`#${su.cars[0]}`);
    expect(html).toContain(`#${su.cars[1]}`);
    expect(html).toContain(GP_BUILD_SAFETY.replace(/’/g, '’'));
    expect(html).toContain('Open the link in your confirmation email to see or change your sign-up.');
    expect(html).toContain('Can’t make it? You can build at home and check your car in on Wed, Mar 17 or family race day by 1 PM.');
    expect(html).not.toMatch(/#edit=|paint/i);
    for (const k of KIDS) expect(html).not.toContain(k.split(' ')[0]);
    expect(parts(s).length).toBe(1);
    expect(Object.keys((await s.core.gpReminder.load()).parts[`${su.s.id}|typed`])).toEqual(['race']);
    await s.alarmAt(SEND_AT + 60_000);
    await s.alarmAt(SEND_AT + 2 * 60 * 60_000);
    expect(s.reminders().length).toBe(1);
    expect((await s.call('GET', '/v1/grandprix/reminders', undefined, { token: s.session })).body).toMatchObject({ waiting: 0, sent: 1, state: 'done' });
  });

  it('a send marked before Microsoft answers is never sent twice (no network = unknown)', async () => {
    let n = 0;
    const s = await setup({ graph: () => (n++ >= 1 ? 0 : 202) });   // the confirmation goes, then the network fails
    await s.signUp();
    await s.alarmAt(SEND_AT);
    await s.alarmAt(SEND_AT + GP_REMINDER_RETRY_MS);
    expect(s.reminders().length).toBe(0);
    expect(Object.values(s.core.gpReminder.index.parts).map((p) => Object.keys(p))).toEqual([['race']]);
    expect(s.core.gpReminder.index.count.build.failed).toBe(1);
  });

  it('a refusal is tried again within the hour, at most three tries', async () => {
    const s = await setup({ graph: (i) => (i === 0 ? 202 : 503) });
    await s.signUp();
    await s.alarmAt(SEND_AT);
    await s.alarmAt(SEND_AT + 60_000);   // too soon: waits
    expect(s.reminders().length).toBe(1);
    await s.alarmAt(SEND_AT + GP_REMINDER_RETRY_MS);
    await s.alarmAt(SEND_AT + 2 * GP_REMINDER_RETRY_MS);
    await s.alarmAt(SEND_AT + 3 * GP_REMINDER_RETRY_MS);
    expect(s.reminders().length).toBe(GP_REMINDER_TRIES);
    expect(Object.values(s.core.gpReminder.index.parts).map((p) => Object.keys(p))).toEqual([['race']]);
  });

  it('a restart in the middle of a send never sends it again', async () => {
    const s = await setup();
    await s.signUp();
    const ix = await s.core.gpReminder.load();
    for (const p of Object.values(ix.parts)) p.build.sending = true;
    await s.alarmAt(SEND_AT);
    expect(s.reminders().length).toBe(0);
    expect(Object.values(ix.parts).map((p) => Object.keys(p))).toEqual([['race']]);
  });

  it('a sign-up without build day gets no build-day reminder; its address waits for the race-week one only', async () => {
    const s = await setup();
    const su = await s.signUp({ build: false });
    expect(Object.keys((await s.core.gpReminder.load()).parts[`${su.s.id}|typed`])).toEqual(['race']);
    await s.alarmAt(SEND_AT);
    expect(s.reminders().length).toBe(0);
  });
});

describe('Grand Prix reminder: the sealed addresses are deleted', () => {
  it('holds no plain email at rest', async () => {
    const s = await setup();
    const su = await s.signUp();
    await s.core.gpReminder.onFile(await s.entryOf(su.s.id), { e: HOME, k: [{ p: 'a', n: KIDS[0] }, { p: 'b', n: KIDS[1] }] }, ['b']);
    expect(parts(s).length).toBe(2);
    const text = JSON.stringify([...s.storage.map.entries()]);
    for (const x of [EMAIL, ...HOME, ...KIDS, 'pat.parent', 'mom.home', 'Zebulon']) expect(text).not.toContain(x);
  });

  it('build day unticked in an edit takes the build-day reminder off (the race-week one stays)', async () => {
    const s = await setup();
    const su = await s.signUp();
    expect(parts(s).length).toBe(1);
    expect((await s.edit(su, { build: false, email: '' })).status).toBe(200);
    expect(Object.keys((await s.core.gpReminder.load()).parts[`${su.s.id}|typed`])).toEqual(['race']);
    await s.alarmAt(SEND_AT);
    expect(s.reminders().length).toBe(0);
  });

  it('on cancel', async () => {
    const s = await setup();
    const su = await s.signUp();
    expect((await s.call('DELETE', `/v1/grandprix/signups/${su.s.id}`, undefined, { gp: su.s.token })).status).toBe(200);
    expect(parts(s)).toEqual([]);
  });

  it('the build-day reminder is off at the start of build day; every address is deleted at the start of race day, sent or not', async () => {
    const s = await setup({ env: {} });   // no email set up: nothing can go
    await s.signUp();
    expect(parts(s).length).toBe(1);
    await s.alarmAt(SEND_AT);
    expect(parts(s).length).toBe(1);
    await s.alarmAt(buildStartsAt(GP_SEASON_DEFAULT));
    expect(Object.values(s.core.gpReminder.index.parts).map((p) => Object.keys(p))).toEqual([['race']]);
    await s.alarmAt(RACE_AT);
    expect(parts(s).length).toBe(1);
    await s.alarmAt(RACE_STARTS);
    expect(parts(s)).toEqual([]);
  });

  it('the cron does the same', async () => {
    const s = await setup({ env: {} });
    await s.signUp();
    s.at(buildStartsAt(GP_SEASON_DEFAULT) + 1);
    await s.core.gpReminder.purge();
    expect(Object.values(s.core.gpReminder.index.parts).map((p) => Object.keys(p))).toEqual([['race']]);
    s.at(RACE_STARTS);
    await s.core.gpReminder.purge();
    expect(parts(s)).toEqual([]);
  });
});

describe('Grand Prix reminder: names', () => {
  it('names the children only to the on-file addresses, never to a typed one', async () => {
    const s = await setup();
    const su = await s.signUp({ email: 'typed.only@example.org' });
    await s.core.gpReminder.onFile(await s.entryOf(su.s.id), { e: HOME, k: [{ p: 'a', n: KIDS[0] }, { p: 'b', n: KIDS[1] }] }, ['b']);
    await s.alarmAt(SEND_AT);
    const r = s.reminders();
    expect(r.length).toBe(2);
    const home = r.find((m) => m.body.message.toRecipients.length === 2);
    const typed = r.find((m) => m.body.message.toRecipients[0].emailAddress.address === 'typed.only@example.org');
    expect(home.body.message.body.content).toContain(`Signed up: ${KIDS[0]}, ${KIDS[1]}.`);
    for (const k of KIDS) expect(typed.body.message.body.content).not.toContain(k.split(' ')[0]);
  });

  it('a typed address that is also on file gets the one mail with names', async () => {
    const s = await setup();
    const su = await s.signUp({ email: HOME[0] });
    await s.core.gpReminder.onFile(await s.entryOf(su.s.id), { e: HOME, k: [{ p: 'a', n: KIDS[0] }] }, []);
    expect(parts(s).length).toBe(1);
    await s.alarmAt(SEND_AT);
    expect(s.reminders().length).toBe(1);
  });

  it('names every racer or nobody: a child typed instead of tapped is not in the list kept', async () => {
    const s = await setup();
    const su = await s.signUp({ email: '' });
    await s.core.gpReminder.onFile(await s.entryOf(su.s.id), { e: HOME, k: [{ p: 'a', n: KIDS[0] }, { p: 'b', n: KIDS[1] }] }, []);
    await s.alarmAt(SEND_AT);
    await s.alarmAt(RACE_AT);
    for (const m of [s.reminders()[0], s.races()[0]]) expect(m.body.message.body.content).not.toMatch(new RegExp(`Signed up:|${KIDS[0]}`));
  });

  it('leaves the names out once the cars changed', async () => {
    const s = await setup();
    const su = await s.signUp({ email: '' });
    await s.core.gpReminder.onFile(await s.entryOf(su.s.id), { e: HOME, k: [{ p: 'a', n: KIDS[0] }, { p: 'b', n: KIDS[1] }] }, ['b']);
    const r = await s.call('PUT', `/v1/grandprix/signups/${su.s.id}`, await (async () => {
      const c = checkSignup({ racers: [{ first: 'Zebulon', last: 'Tester', league: 'junior' }], parent: { name: 'Pat', phone: '207-555-0199', email: '' }, build: true }, GP_SEASON_DEFAULT, { emailOptional: true });
      return { racers: [{ ...plainOf(c.record).racers[0], car: su.cars[0] }], build: true,
        leaders: await sealForLeaders((await s.core.grandPrix.key()).pub, su.s.id, c.record), parent: await sealForParent(su.s.key, su.s.id, c.record) };
    })(), { gp: su.s.token });
    expect(r.status).toBe(200);
    await s.alarmAt(SEND_AT);
    const html = s.reminders()[0].body.message.body.content;
    expect(html).not.toContain('Signed up:');
    expect(html).not.toContain('Quintessa');
  });

  it('the mail itself takes no names unless given', () => {
    const m = reminderMail({ season: GP_SEASON_DEFAULT, cars: [{ n: 3, league: 'junior' }, { n: null, league: 'adult' }] });
    expect(m.text).not.toContain('Signed up');
    expect(m.text).toContain('Car number given at check-in');
    expect(m.text).toContain(`Please note: ${GP_BUILD_SAFETY}`);
  });
});

describe('Grand Prix reminder: the leaders\' card', () => {
  it('counts the waiting reminders and says when they go', async () => {
    const s = await setup();
    await s.signUp();
    await s.signUp();
    await s.signUp({ build: false });
    const r = await s.call('GET', '/v1/grandprix/reminders', undefined, { token: s.session });
    expect(r.body).toMatchObject({ waiting: 2, state: 'waiting', words: 'Build-day reminders: 2 waiting, sends Sat, Feb 20 at 10 AM' });
    expect(r.body.race).toMatchObject({ waiting: 3, state: 'waiting', words: 'Race-week reminders: 3 waiting, sends Sat, March 13th at 10 a.m.', at: '2027-03-13T15:00:00.000Z', days: 7 });
    expect(JSON.stringify(r.body)).not.toContain(EMAIL);
    expect((await s.call('GET', '/v1/grandprix/reminders')).status).toBe(401);
  });

  it('sends a test to the Awana mailbox, with no names, a few an hour', async () => {
    const s = await setup();
    expect((await s.call('POST', '/v1/grandprix/reminders/test', {})).status).toBe(401);
    const r = await s.call('POST', '/v1/grandprix/reminders/test', {}, { token: s.session });
    expect(r.body).toMatchObject({ ok: true, to: 'awana@kvbchurch.org' });
    const m = s.sent.at(-1).body;
    expect(m.message.subject).toBe('Test: Build day is next Saturday');
    expect(m.message.toRecipients).toEqual([{ emailAddress: { address: 'awana@kvbchurch.org' } }]);
    for (let i = 1; i < GP_REMINDER_TESTS_PER_HOUR; i++) await s.call('POST', '/v1/grandprix/reminders/test', {}, { token: s.session });
    expect((await s.call('POST', '/v1/grandprix/reminders/test', {}, { token: s.session })).status).toBe(429);
  });

  it('says the email is not set up', async () => {
    const s = await setup({ env: {} });
    expect((await s.call('POST', '/v1/grandprix/reminders/test', {}, { token: s.session })).body.reason).toBe('not-configured');
  });
});

describe('Grand Prix race-week reminder (owner 2026-12-12): the time', () => {
  it('goes Sat 2027-03-13 at 10:00 AM Eastern for the 2027-03-20 race', () => {
    expect(new Date(raceReminderAt(GP_SEASON_DEFAULT)).toISOString()).toBe('2027-03-13T15:00:00.000Z');
    expect(raceReminderWhenWords(GP_SEASON_DEFAULT)).toBe('Sat, March 13th at 10 a.m.');
    expect(new Date(raceStartsAt(GP_SEASON_DEFAULT)).toISOString()).toBe('2027-03-20T18:00:00.000Z');
  });

  it('stays 10 AM Eastern across both clock changes', () => {
    const on = (date, days = 7) => new Date(raceReminderAt(sanitizeSeason({ ...GP_SEASON_DEFAULT, race: { ...GP_SEASON_DEFAULT.race, date }, raceReminderDaysBefore: days }))).toISOString();
    expect(on('2027-03-20')).toBe('2027-03-13T15:00:00.000Z');   // EST, the day before the change
    expect(on('2027-03-21')).toBe('2027-03-14T14:00:00.000Z');   // the day it changes: EDT
    expect(on('2027-03-27', 3)).toBe('2027-03-24T14:00:00.000Z');
    expect(on('2026-11-07')).toBe('2026-10-31T14:00:00.000Z');   // EDT
    expect(on('2026-11-08')).toBe('2026-11-01T15:00:00.000Z');   // the day it changes back: EST
  });

  it('takes the days from the season (1-21), else 7, apart from the build-day setting', () => {
    expect(sanitizeSeason({ ...GP_SEASON_DEFAULT, raceReminderDaysBefore: 2 }).raceReminderDaysBefore).toBe(2);
    expect(sanitizeSeason({ ...GP_SEASON_DEFAULT, raceReminderDaysBefore: 0 }).raceReminderDaysBefore).toBe(7);
    expect(sanitizeSeason({}).raceReminderDaysBefore).toBe(7);
    expect(GP_SEASON_DEFAULT.raceReminderDaysBefore).toBe(7);
    const s = sanitizeSeason({ ...GP_SEASON_DEFAULT, reminderDaysBefore: 3, raceReminderDaysBefore: 5 });
    expect(new Date(raceReminderAt(s)).toISOString()).toBe('2027-03-15T14:00:00.000Z');
    expect(new Date(reminderAt(s)).toISOString()).toBe('2027-02-24T15:00:00.000Z');
  });
});

describe('Grand Prix race-week reminder: sending', () => {
  it('goes to every family once, at its time, with the cars, check-in, race time and who to ask; then the address is deleted', async () => {
    const s = await setup();
    const a = await s.signUp({ build: false });
    await s.signUp({ build: false, email: 'second.family@example.org' });
    await s.alarmAt(RACE_AT - 60_000);
    expect(s.races().length).toBe(0);
    await s.alarmAt(RACE_AT);
    const r = s.races();
    expect(r.length).toBe(2);
    const m = r.find((x) => x.body.message.toRecipients[0].emailAddress.address === EMAIL).body;
    expect(m.saveToSentItems).toBe(false);
    expect(m.message.subject).toBe('Family race day is next Saturday');
    const html = m.message.body.content;
    expect(html).toContain(`#${a.cars[0]}`);
    expect(html).toContain(`#${a.cars[1]}`);
    expect(html).toContain('Car check-in is Wednesday, March 17th during club, or family race day by 1 p.m.');
    expect(html).toContain('Family race day is Saturday, March 20th, at 2:00 p.m.');
    expect(html).toContain('Questions? Ask Brian Swift or Patrick Simpson.');
    expect(html).not.toContain('$5');
    expect(html).not.toContain(GP_BUILD_SAFETY.slice(0, 30));
    expect(html).not.toMatch(/ · |&middot;|#edit=/);
    for (const k of KIDS) expect(html).not.toContain(k.split(' ')[0]);
    expect(parts(s)).toEqual([]);
    await s.alarmAt(RACE_AT + GP_REMINDER_RETRY_MS);
    await s.alarmAt(RACE_AT + 3 * 60 * 60_000);
    expect(s.races().length).toBe(2);
    const st = (await s.call('GET', '/v1/grandprix/reminders', undefined, { token: s.session })).body.race;
    expect(st).toMatchObject({ waiting: 0, sent: 2, state: 'done', words: 'Race-week reminders: 2 sent Sat, March 13th' });
  });

  it('a build-day family gets both, and its address is kept until the later one', async () => {
    const s = await setup();
    const su = await s.signUp();
    await s.alarmAt(SEND_AT);
    expect(s.reminders().length).toBe(1);
    expect(parts(s).length).toBe(1);
    await s.alarmAt(RACE_AT);
    expect(s.races().length).toBe(1);
    expect(parts(s)).toEqual([]);
    expect(Object.keys((await s.core.gpReminder.load()).done).sort()).toEqual([`${su.s.id}|typed|build`, `${su.s.id}|typed|race`]);
  });

  it('says the adult fee once when a racer pays it', async () => {
    const s = await setup();
    await s.signUp({ build: false, racers: [{ first: 'Pat', last: 'Parent', league: 'adult-pay' }, { first: 'Sam', last: 'Parent', league: 'adult-pay' }, { first: 'Zebulon', last: 'Tester', league: 'junior' }] });
    await s.alarmAt(RACE_AT);
    const html = s.races()[0].body.message.body.content;
    expect(html.split('$5, paid at the check-in desk any Wednesday night before the race').length).toBe(2);
    expect(html).toContain('Racers 19 and up: $5, paid at the check-in desk any Wednesday night before the race.');
  });

  it('an edit after it went never sends it again', async () => {
    const s = await setup();
    const su = await s.signUp({ build: false });
    await s.alarmAt(RACE_AT);
    expect(s.races().length).toBe(1);
    expect((await s.edit(su, { build: false })).status).toBe(200);
    expect(parts(s)).toEqual([]);
    await s.alarmAt(RACE_AT + 60 * 60_000);
    expect(s.races().length).toBe(1);
  });

  it('a send cut off is never sent again; a refusal is tried three times', async () => {
    let n = 0;
    const s = await setup({ graph: () => (n++ >= 1 ? 0 : 202) });
    await s.signUp({ build: false });
    await s.alarmAt(RACE_AT);
    await s.alarmAt(RACE_AT + GP_REMINDER_RETRY_MS);
    expect(parts(s)).toEqual([]);
    expect(s.core.gpReminder.index.count.race.failed).toBe(1);
    const s2 = await setup({ graph: (i) => (i === 0 ? 202 : 503) });
    await s2.signUp({ build: false });
    for (let i = 0; i < 4; i++) await s2.alarmAt(RACE_AT + i * GP_REMINDER_RETRY_MS);
    expect(s2.races().length).toBe(GP_REMINDER_TRIES);
    expect(parts(s2)).toEqual([]);
  });

  it('pulls the alarm to its time when there is no build-day reminder', async () => {
    const s = await setup();
    s.alarm.at = null;
    await s.signUp({ build: false });
    expect(s.alarm.at).toBe(RACE_AT);
  });
});

describe('Grand Prix race-week reminder: names and addresses', () => {
  it('names the children only to the on-file addresses, never to a typed one', async () => {
    const s = await setup();
    const su = await s.signUp({ build: false, email: 'typed.only@example.org' });
    await s.core.gpReminder.onFile(await s.entryOf(su.s.id), { e: HOME, k: [{ p: 'a', n: KIDS[0] }, { p: 'b', n: KIDS[1] }] }, ['b']);
    await s.alarmAt(RACE_AT);
    const r = s.races();
    expect(r.length).toBe(2);
    const home = r.find((m) => m.body.message.toRecipients.length === 2);
    const typed = r.find((m) => m.body.message.toRecipients[0].emailAddress.address === 'typed.only@example.org');
    expect(home.body.message.body.content).toContain(`Signed up: ${KIDS[0]}, ${KIDS[1]}.`);
    for (const k of KIDS) expect(typed.body.message.body.content).not.toContain(k.split(' ')[0]);
    expect(parts(s)).toEqual([`gpreminder:p:${su.s.id}|home`]);   // the ones on file: the next test
  });

  it('the addresses on file stay after it, so a change is still emailed to both parents, and go when race day starts', async () => {
    const s = await setup();
    const su = await s.signUp();
    await s.core.gpReminder.onFile(await s.entryOf(su.s.id), { e: HOME, k: [{ p: 'a', n: KIDS[0] }, { p: 'b', n: KIDS[1] }] }, ['b']);
    const home = [`gpreminder:p:${su.s.id}|home`];
    await s.alarmAt(SEND_AT);
    await s.alarmAt(RACE_AT);
    expect(parts(s)).toEqual(home);   // the typed address: deleted, as before
    s.at(RACE_AT + 60 * 60_000);
    const sent = s.sent.length;
    expect((await s.edit(su, { build: false })).body.to).toHaveLength(HOME.length);
    expect(s.sent.slice(sent).map((m) => m.body.message.toRecipients.map((r) => r.emailAddress.address))).toEqual([HOME, [EMAIL]]);
    expect(parts(s)).toEqual(home);
    // No reminder is owed: nothing more goes, and the alarm is for the start of race day, when they are deleted.
    const [reminders, races] = [s.reminders().length, s.races().length];
    await s.alarmAt(RACE_AT + 3 * 60 * 60_000);
    expect([s.reminders().length, s.races().length]).toEqual([reminders, races]);
    expect(await s.core.gpReminder.wake()).toBe(RACE_STARTS);
    await s.alarmAt(RACE_STARTS);
    expect(parts(s)).toEqual([]);
  });

  it('holds no plain email or name at rest, for any sign-up', async () => {
    const s = await setup();
    const su = await s.signUp({ build: false });
    await s.core.gpReminder.onFile(await s.entryOf(su.s.id), { e: HOME, k: [{ p: 'a', n: KIDS[0] }, { p: 'b', n: KIDS[1] }] }, ['b']);
    expect(parts(s).length).toBe(2);
    const text = JSON.stringify([...s.storage.map.entries()]);
    for (const x of [EMAIL, ...HOME, ...KIDS, 'pat.parent', 'mom.home', 'Zebulon', 'example.org', 'example.net']) expect(text).not.toContain(x);
  });

  it('the mail itself takes no names unless given', () => {
    const m = raceReminderMail({ season: GP_SEASON_DEFAULT, cars: [{ n: 3, league: 'junior' }, { n: null, league: 'adult' }] });
    expect(m.text).not.toContain('Signed up');
    expect(m.text).toContain('Car number given at check-in');
    expect(m.text).toContain('Family race day is Saturday, March 20th, at 2:00 p.m.');
    expect(m.text + m.html).not.toContain('m..');      // it printed "p.m.." until 2026-12-27
  });
});

describe('Grand Prix race-week reminder: every deletion path', () => {
  it('on cancel', async () => {
    const s = await setup();
    const su = await s.signUp({ build: false });
    expect(parts(s).length).toBe(1);
    expect((await s.call('DELETE', `/v1/grandprix/signups/${su.s.id}`, undefined, { gp: su.s.token })).status).toBe(200);
    expect(parts(s)).toEqual([]);
    await s.alarmAt(RACE_AT);
    expect(s.races().length).toBe(0);
  });

  it('at the start of race day, by the alarm, sent or not', async () => {
    const s = await setup({ env: {} });
    await s.signUp({ build: false });
    await s.alarmAt(RACE_AT);
    expect(parts(s).length).toBe(1);
    await s.alarmAt(RACE_STARTS - 1);
    expect(parts(s).length).toBe(1);
    await s.alarmAt(RACE_STARTS);
    expect(parts(s)).toEqual([]);
  });

  it('an edit on race day keeps nothing', async () => {
    const s = await setup();
    const su = await s.signUp({ build: false });
    expect(parts(s).length).toBe(1);
    s.at(RACE_STARTS + 60_000);
    expect((await s.edit(su, { build: false })).status).toBe(200);
    expect(parts(s)).toEqual([]);
  });

  it('with "Clear this season"', async () => {
    const s = await setup();
    await s.signUp({ build: false });
    await s.signUp();
    expect(parts(s).length).toBe(2);
    expect((await s.call('POST', '/v1/grandprix/clear', { season: '2027' }, { token: s.session })).status).toBe(200);
    expect(parts(s)).toEqual([]);
  });

  it('with the 60-day purge, if nothing else got to them first', async () => {
    const s = await setup();
    await s.signUp({ build: false });
    expect(parts(s).length).toBe(1);
    s.at(Date.parse('2027-05-25T12:00:00Z'));
    await s.core.grandPrix.purge();
    expect(parts(s)).toEqual([]);
  });

  it('an index from before the race-week reminder carries on: its build-day sign-ups owe both', async () => {
    const s = await setup();
    const su = await s.signUp();
    const ix = await s.core.gpReminder.load();
    await s.storage.put('gpreminder:index', { season: '2027', parts: { [`${su.s.id}|typed`]: { n: 0, next: 0 } }, day: { date: '', sent: 0 }, sent: 4, failed: 1, lastAt: null });
    s.core.gpReminder.index = null;
    const old = await s.core.gpReminder.load();
    expect(old.parts[`${su.s.id}|typed`]).toEqual({ build: { n: 0, next: 0 }, race: { n: 0, next: 0 } });
    expect(old.count.build).toMatchObject({ sent: 4, failed: 1 });
    expect(ix).toBeTruthy();
    await s.alarmAt(SEND_AT);
    await s.alarmAt(RACE_AT);
    expect(s.reminders().length).toBe(1);
    expect(s.races().length).toBe(1);
    expect(parts(s)).toEqual([]);
  });
});

describe('Grand Prix race-week reminder: the test', () => {
  it('sends a made-up race-week mail to the Awana mailbox, with the fee line and no names', async () => {
    const s = await setup();
    const r = await s.call('POST', '/v1/grandprix/reminders/test', { kind: 'race' }, { token: s.session });
    expect(r.body).toMatchObject({ ok: true, to: 'awana@kvbchurch.org' });
    const m = s.sent.at(-1).body;
    expect(m.message.subject).toBe('Test: Family race day is next Saturday');
    expect(m.message.body.content).toContain('Racers 19 and up: $5');
    expect(m.message.body.content).not.toContain('Signed up');
  });
});
