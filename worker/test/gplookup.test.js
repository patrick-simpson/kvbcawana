import { describe, expect, it } from 'vitest';
import { SyncCore } from '../src/sync.js';
import { everything, memoryStore, plainWords, signInV2 } from './helpers.js';
import {
  GP_CONFIRMS_PER_HOUSEHOLD_DAY, GP_HOUSEHOLD_TTL_MS, GP_LOOKUP_ANSWER_MS, GP_LOOKUP_BODY_MAX, GP_LOOKUP_GAP_MS,
  GP_LOOKUP_STALE_BATCH_MS, GP_LOOKUP_STALE_MS, GP_LOOKUPS_PER_DAY, GP_LOOKUPS_PER_NET_HOUR, GP_SHARED_EMAIL_SURNAMES, childrenFrom,
} from '../src/gplookup.js';
import { bodyCapFor } from '../src/index.js';
import { rosterCsv } from './fixtures.js';
import { parseRosterCsv } from '../src/twotimtwo.js';
import { GP_SHEETS_BODY_MAX, GrandPrix } from '../src/grandprix.js';
import { GP_SEASON_DEFAULT, closesAt } from '../../shared/grandPrix.js';
import { createHistoryKey, keyRing, unwrapPrivateKey } from '../../shared/cloud-crypto.js';
import { createGrandPrixKey, newSignupSecrets, openGrandPrixKey, tokenHash } from '../../shared/grandPrixCrypto.js';
import { GP_LOOKUP_SIBLINGS_MAX, GP_MASK, openSibling } from '../../shared/gpHousehold.js';

// The Grand Prix sibling suggestions (docs/GRAND-PRIX-HOUSEHOLD-LOOKUP.md, routes.md 10.31): an
// index built from the roster read, sealed by name; masks only in the answer; the confirmation
// to the email on file.

const PASS = 'kennebec';
const MS = { MS_TENANT_ID: 'tenant', MS_CLIENT_ID: 'client', MS_CLIENT_SECRET: 'secret' };
const HEADER = ['Clubber ID', 'Inactive', 'First Name', 'Last Name', 'Birthdate', 'Club', 'Email', 'Alt Email', 'Primary Phone'];
// Race day 2027-03-20.
const ROWS = [
  ['101', '', 'Madison', 'Quillfeather', '4/2/2019', 'Sparks', 'madqf@gmail.com', 'dad.quill@example-work.org', '207-555-0101'],
  ['102', '', 'Oliver', 'Quillfeather', '6/30/2016', 'T&T', 'madqf@gmail.com', '', '207-555-0101'],
  ['103', '', 'Jo', 'Quillfeather', '1/5/2022', 'Cubbies', '', 'Dad.Quill@example-work.org', '207-555-0101'],
  ['104', 'Yes', 'Zebediah', 'Quillfeather', '1/5/2015', 'Trek', 'madqf@gmail.com', '', ''],
  ['201', '', 'Elizabeth', 'Thornbury', '9/9/2017', 'Sparks', 'thornfam@yahoo.com', '', ''],
  ['301', '', 'Samuel', 'Jonesworth', '3/3/2018', 'Sparks', 'sj1@icloud.com', '', ''],
  ['302', '', 'Samantha', 'Jonesworth', '3/3/2016', 'T&T', 'other@aol.com', '', ''],
  ['303', '', 'Priya', 'Jonesworth', '3/3/2019', 'Sparks', 'sj1@icloud.com', '', ''],
];
const ROSTER = { header: HEADER, rows: ROWS };
const SECRETS = ['Madison', 'Oliver', 'Zebediah', 'Elizabeth', 'Samuel', 'Samantha', 'Priya', 'Quillfeather', 'Thornbury', 'Jonesworth',
  'madqf@gmail[.]com', 'dad[.]quill@example-work[.]org', 'thornfam@yahoo[.]com', 'sj1@icloud[.]com', 'other@aol[.]com', '207-555-0101', '4/2/2019'];
const START = Date.parse('2027-01-10T15:00:00Z');

let historyFixture = null;
async function history() {
  if (!historyFixture) {
    const h = await createHistoryKey(PASS);
    historyFixture = { h, ring: await keyRing(await unwrapPrivateKey(h.wrapped, PASS, h.pub), h.pub) };
  }
  return historyFixture;
}

async function setup({ env = MS, keyed = true, roster = ROSTER } = {}) {
  let t = START;
  const storage = memoryStore();
  const sent = [];
  const fetchFn = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('https://login.microsoftonline.com/')) return Response.json({ access_token: 'app-token', expires_in: 3600 });
    if (u.startsWith('https://graph.microsoft.com/v1.0/users/')) { sent.push({ url: u, body: JSON.parse(init.body) }); return new Response(null, { status: 202 }); }
    throw new Error(`unexpected fetch ${u}`);
  };
  const core = new SyncCore({ storage, fetchFn, env: { INITIAL_PASSPHRASE: PASS, ...env }, now: () => t, broadcast: () => 1, liveScreens: () => new Set() });
  const waits = [];
  core.gpLookup.sleep = async (ms) => { waits.push(ms); };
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
  const session = (await signInV2(core)).body.session;
  let gpRing = null;
  if (keyed) {
    const key = await createGrandPrixKey(h.pub, ring, t);
    expect((await call('PUT', '/v1/grandprix/key', key, { token: session })).status).toBe(201);
    gpRing = await openGrandPrixKey(ring, key);
  }
  if (roster) await core.gpLookup.takeRoster(roster, t);
  let n = 0;
  /** A lookup from a fresh network each time unless one is named (the 2 s gap is per network). */
  const look = (first, last, ip = `10.1.${Math.floor(n / 250)}.${(n++ % 250) + 1}`, extra = {}) => call('POST', '/v1/grandprix/lookup', { first, last, ...extra }, { ip });
  /** A sign-up as grandprix.js keeps it (its own tests cover making one through the route). */
  const signUp = async (racers = 1) => {
    const s = newSignupSecrets();
    const doc = await core.grandPrix.list(GP_SEASON_DEFAULT.season);
    const at = new Date(t).toISOString();
    doc.data.list.push({ id: s.id, tokenHash: await tokenHash(s.token), cars: Array.from({ length: racers }, () => ({ n: GrandPrix.takeCar(doc.data, 'junior'), league: 'junior', fee: false })), build: true, at, changedAt: at, mails: 0 });
    await doc.save();
    return s;
  };
  return { core, storage, sent, waits, call, look, signUp, session, gpRing: () => gpRing, tick: (ms) => { t += ms; }, at: (ms) => { t = ms; } };
}

const storedText = (storage) => JSON.stringify([...storage.map.entries()]);

describe('the roster as children and siblings (pure)', () => {
  it('keeps active children, joins siblings by a shared email (either column, any case), and counts households', () => {
    const { kids, households } = childrenFrom(ROSTER, '2027-03-20');
    expect(kids.map((k) => k.first)).toEqual(['Madison', 'Oliver', 'Jo', 'Elizabeth', 'Samuel', 'Samantha', 'Priya']);
    const by = Object.fromEntries(kids.map((k, i) => [k.first, { ...k, i }]));
    expect(by.Madison.age).toBe(7);
    expect(by.Oliver.age).toBe(10);
    expect(by.Madison.sibs.map((j) => kids[j].first)).toEqual(['Jo', 'Oliver']);   // youngest first
    expect(by.Oliver.sibs.map((j) => kids[j].first)).toEqual(['Madison']);          // shares only madqf@
    expect(by.Jo.sibs.map((j) => kids[j].first)).toEqual(['Madison']);              // shares only dad's
    expect(by.Samantha.sibs).toEqual([]);
    expect(households).toBe(4);   // Quillfeather, Thornbury, Samuel+Priya, Samantha
  });
});

describe('the Inactive column (IP-20261223-04): only a yes leaves a child out', () => {
  it('an export that writes "N" for every active child still lists them', () => {
    const roster = parseRosterCsv(rosterCsv([
      { id: 1, first: 'Ava', last: 'Stone', club: 'Sparks' },
      { id: 2, first: 'Ben', last: 'Stone', club: 'T&T' },
      { id: 3, first: 'Dan', last: 'Gone', club: 'Sparks', inactive: true },
    ]));
    const { kids } = childrenFrom(/** @type {any} */ (roster), '2027-03-20');
    expect(kids.map((k) => k.first)).toEqual(['Ava', 'Ben']);
  });
});

describe('siblings: one family, never pooled by a shared contact (owner 2026-12-11)', () => {
  const H = ['Clubber ID', 'Inactive', 'First Name', 'Last Name', 'Birthdate', 'Email', 'Alt Email'];
  const row = (id, first, last, email = '', alt = '', born = '1/1/2018') => [String(id), '', first, last, born, email, alt];
  const sibsOf = (r, first, groups = null) => {
    const { kids } = childrenFrom(r, '2027-03-20', groups);
    const k = kids.find((x) => x.first === first);
    return k.sibs.map((j) => `${kids[j].first} ${kids[j].last}`).sort();
  };

  it('two families sharing a grandparent’s email stay two families', () => {
    const r = { header: H, rows: [
      row(1, 'Caleb', 'Simpkinsfake', 'simpkinsfam2@gmail.com', 'grandma@aol.com'), row(2, 'Ruth', 'Simpkinsfake', 'simpkinsfam2@gmail.com'),
      row(3, 'Abel', 'Davisfake', 'davisfam@gmail.com', 'grandma@aol.com'), row(4, 'Cora', 'Davisfake', 'davisfam@gmail.com', 'grandma@aol.com'),
    ] };
    expect(sibsOf(r, 'Caleb')).toEqual(['Ruth Simpkinsfake']);
    expect(sibsOf(r, 'Abel')).toEqual(['Cora Davisfake']);
    expect(childrenFrom(r, '2027-03-20').households).toBe(2);
  });

  it('an email on children of three or more families (a leader, a driver) joins nobody, not even two of one name', () => {
    const r = { header: H, rows: [
      row(1, 'Caleb', 'Simpkinsfake', 'leader@church.org'), row(2, 'Ruth', 'Simpkinsfake', 'leader@church.org'),
      row(3, 'Abel', 'Davisfake', 'leader@church.org'), row(4, 'Lena', 'Ortizfake', 'leader@church.org'),
    ] };
    for (const f of ['Caleb', 'Ruth', 'Abel', 'Lena']) expect(sibsOf(r, f)).toEqual([]);
    expect(GP_SHARED_EMAIL_SURNAMES).toBe(3);
  });

  it('never by email alone: two last names on one email are not siblings; the same name is', () => {
    const r = { header: H, rows: [row(1, 'Caleb', 'Simpkinsfake', 'x@gmail.com'), row(2, 'Abel', 'Davisfake', 'x@gmail.com'), row(3, 'Ruth', 'Simpkinsfake', 'x@gmail.com')] };
    expect(sibsOf(r, 'Caleb')).toEqual(['Ruth Simpkinsfake']);
    expect(sibsOf(r, 'Abel')).toEqual([]);
  });

  it('a hyphenated last name goes with either part, and not with a third name', () => {
    const r = { header: H, rows: [
      row(1, 'Ana', 'Smithe-Jonesy', 'fam@gmail.com'), row(2, 'Ben', 'Smithe', 'fam@gmail.com'), row(3, 'Cal', 'Jonesy', 'fam@gmail.com'),
    ] };
    expect(sibsOf(r, 'Ana')).toEqual(['Ben Smithe', 'Cal Jonesy']);
    expect(sibsOf(r, 'Ben')).toEqual(['Ana Smithe-Jonesy']);   // Ben and Cal share no part of a name
    // One family's three spellings count as ONE last name for the shared-contact rule.
    expect(sibsOf({ header: H, rows: [...r.rows, row(4, 'Dee', 'Davisfake', 'fam@gmail.com')] }, 'Ana')).toEqual(['Ben Smithe', 'Cal Jonesy']);
  });

  it('TwoTimTwo’s own household wins: a blended family with two last names is one, and a shared email outside it joins nothing', () => {
    const r = { header: H, rows: [
      row(1, 'Caleb', 'Simpkinsfake', 'mom@gmail.com', 'grandma@aol.com'), row(2, 'Tess', 'Brownfake', 'mom@gmail.com'),
      row(3, 'Ruth', 'Simpkinsfake', 'cousins@gmail.com', 'grandma@aol.com'),
      row(4, 'Lone', 'Kidfake', 'lone@gmail.com'), row(5, 'Lone', 'Kidfake', 'other@gmail.com'),
    ] };
    const groups = [
      { kids: ['Caleb Simpkinsfake', 'Tess Brownfake'], emails: ['mom@gmail.com'] },
      { kids: ['Ruth Simpkinsfake'], emails: ['cousins@gmail.com'] },
      { kids: ['Lone Kidfake'], emails: ['nobody@else.com'] },
    ];
    expect(sibsOf(r, 'Caleb', groups)).toEqual(['Tess Brownfake']);   // not Ruth, though same name and grandma's email
    expect(sibsOf(r, 'Ruth', groups)).toEqual([]);
    const { matched, households } = childrenFrom(r, '2027-03-20', groups);
    expect(matched).toBe(3);   // the two "Lone Kidfake": the emails do not fit, so neither is matched
    expect(households).toBe(4);
    // No household export: the fallback (same email AND last name) would join Caleb and Ruth by grandma's address.
    expect(sibsOf(r, 'Caleb')).toEqual(['Ruth Simpkinsfake']);
  });

  it('a name in two households (or none) is not matched, and falls back among the unmatched only', () => {
    const r = { header: H, rows: [row(1, 'Sam', 'Leefake', 'a@gmail.com'), row(2, 'Jo', 'Leefake', 'a@gmail.com')] };
    const groups = [{ kids: ['Sam Leefake'], emails: [] }, { kids: ['Sam Leefake'], emails: [] }];
    expect(childrenFrom(r, '2027-03-20', groups).matched).toBe(0);
    expect(sibsOf(r, 'Sam', groups)).toEqual(['Jo Leefake']);
  });

  it('a family larger than the cap answers the first eight, youngest first, and nothing about the rest', () => {
    const rows = Array.from({ length: 11 }, (_, i) => row(i + 1, `Kidname${String.fromCharCode(97 + i)}`, 'Bigfamfake', 'big@gmail.com', '', `1/1/${2010 + i}`));
    const { kids } = childrenFrom({ header: H, rows }, '2027-03-20', [{ kids: rows.map((x) => `${x[2]} ${x[3]}`), emails: ['big@gmail.com'] }]);
    expect(kids[0].sibs).toHaveLength(GP_LOOKUP_SIBLINGS_MAX);
    expect(kids[0].sibs[0]).toBe(10);   // the youngest
  });
});

describe('Grand Prix lookup: the answer', () => {
  it('a full name finds the siblings as masks, their leagues, sealed tokens and masked emails, and nothing more', async () => {
    const s = await setup();
    const r = await s.look('Madison', 'Quillfeather');
    expect(r.status).toBe(200);
    expect(Object.keys(r.body).sort()).toEqual(['emails', 'household', 'last', 'league', 'parents', 'siblings']);
    expect(r.body.league).toBe('junior');   // Madison is 7 on race day
    expect(r.body.parents).toEqual([]);   // this roster has no parent columns
    expect(r.body.last).toBe('Quillfeather');
    expect(r.body.siblings.map((x) => [x.name, x.league])).toEqual([[`J${GP_MASK}`, 'junior'], [`O${GP_MASK}r`, 'senior']]);
    expect(r.body.emails).toEqual([`dad${GP_MASK}@${GP_MASK}`, `mad${GP_MASK}@gmail.com`]);
    expect(r.body.household).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    // Never a sibling's full name, an age or a whole email in the answer.
    const text = JSON.stringify(r.body);
    for (const x of ['Oliver', 'oliver', 'madqf', 'dad.quill', 'example-work', '"age"', '207-555']) expect(text).not.toContain(x);
    // Only the leaders' key opens a sibling's token: full name and age.
    const sib = r.body.siblings[1];
    expect(await openSibling(s.gpRing(), sib.sealed)).toEqual({ first: 'Oliver', last: 'Quillfeather', age: 10 });
  });

  it('each chip carries the sibling’s OWN last name: in full when it is the family name typed, masked when it is another', async () => {
    const H = ['Clubber ID', 'Inactive', 'First Name', 'Last Name', 'Birthdate', 'Email', 'Alt Email'];
    const rows = [
      ['501', '', 'Caleb', 'Simpkinsfake', '5/5/2017', 'mom@gmail.com', ''],
      ['502', '', 'Tessa', 'Brownfake', '5/5/2019', 'mom@gmail.com', ''],
      ['503', '', 'Ruth', 'Simpkinsfake', '5/5/2020', 'mom@gmail.com', ''],
      ['504', '', 'Abel', 'Davisfake', '5/5/2018', 'grandpa@aol.com', ''],
    ];
    const s = await setup({ roster: null });
    await s.core.gpLookup.takeRoster({ header: H, rows }, START, [
      { kids: ['Caleb Simpkinsfake', 'Tessa Brownfake', 'Ruth Simpkinsfake'], emails: ['mom@gmail.com'] },
      { kids: ['Abel Davisfake'], emails: ['grandpa@aol.com'] },
    ]);
    const r = await s.look('Caleb', 'Simpkinsfake');
    expect(r.body.siblings.map((x) => [x.name, x.last])).toEqual([[`R${GP_MASK}h`, 'Simpkinsfake'], [`T${GP_MASK}a`, `B${GP_MASK}e`]]);   // youngest first
    expect(JSON.stringify(r.body)).not.toContain('Brownfake');
    expect(JSON.stringify(r.body)).not.toContain('Davisfake');
    expect((await s.call('GET', '/v1/grandprix/lookup/status', undefined, { token: s.session })).body.index).toMatchObject({ children: 4, households: 2, matched: 4 });
    expect(everything(s.storage)).not.toMatch(plainWords(['Caleb', 'Tessa', 'Brownfake', 'Simpkinsfake', 'Davisfake', 'mom@gmail[.]com', 'grandpa@aol[.]com']));
  });

  it('answers a nickname, any case and punctuation, but never a part of a first name', async () => {
    const s = await setup();
    expect((await s.look('maddie', 'QUILLFEATHER')).body.siblings).toHaveLength(2);
    expect((await s.look('Liz', 'Thorn-bury')).body.emails).toEqual([`tho${GP_MASK}@yahoo.com`]);
    expect((await s.look('Beth', 'Thornbury')).body.household).not.toBe('');
    for (const [f, l] of [['Mad', 'Quillfeather'], ['Madiso', 'Quillfeather'], ['Ollie', 'Thornbury'], ['Madison', 'Quilt'], ['Madison', 'Quillfeathers']]) {
      expect((await s.look(f, l)).body).toEqual({ last: '', league: null, siblings: [], parents: [], emails: [], household: '' });
    }
    expect((await s.look('M', 'Quillfeather')).body.reason).toBe('bad-name');
  });

  it('the start of the last name is enough (owner: "after I typed in Sophia sim"): the whole last name and the child’s league come back', async () => {
    const s = await setup();
    const r = await s.look('Oliver', 'Qui');
    expect(r.body.last).toBe('Quillfeather');
    expect(r.body.league).toBe('senior');
    expect(r.body.siblings.map((x) => x.name)).toEqual([`M${GP_MASK}n`]);
    expect((await s.look('Oliver', 'quillf')).body.last).toBe('Quillfeather');
    expect((await s.look('Oliver', 'Qu')).body.household).toBe('');   // under three letters: a different (two-letter) name
  });

  it('two children who fit the first name and the letters typed answer nothing; more letters that tell them apart answer', async () => {
    const rows = [
      ['401', '', 'Sophia', 'Simpkins', '5/5/2016', 'T&T', 'simpkinsfam@gmail.com', '', ''],
      ['402', '', 'Noah', 'Simpkins', '5/5/2020', 'Sparks', 'simpkinsfam@gmail.com', '', ''],
      ['403', '', 'Sophia', 'Simms', '5/5/2017', 'T&T', 'simms@gmail.com', '', ''],
    ];
    const s = await setup({ roster: { header: HEADER, rows } });
    expect((await s.look('Sophia', 'Sim')).body.household).toBe('');
    expect((await s.look('Sophie', 'Simm')).body.last).toBe('Simms');   // a nickname, and letters that pick one child
    const r = await s.look('Sophia', 'Simp');
    expect(r.body.last).toBe('Simpkins');
    expect(r.body.league).toBe('senior');
    expect(r.body.siblings.map((x) => [x.name, x.league])).toEqual([[`N${GP_MASK}h`, 'junior']]);
    expect((await s.look('Sophia', 'Simms')).body.last).toBe('Simms');
  });

  it('with no index yet (a fresh deploy, the key just made) a lookup asks the stations for a roster read, at most every 10 minutes', async () => {
    const s = await setup({ roster: null });
    let asked = 0;
    s.core.gpLookup.wantRoster = async () => { asked += 1; };
    s.core.gpLookup.askedAt = 0;   // making the key asked already (its own test below)
    await s.look('Madison', 'Quillfeather');
    await s.look('Madison', 'Quillfeather');
    expect(asked).toBe(1);
    s.tick(10 * 60 * 1000);
    await s.core.gpLookup.purge();
    expect(asked).toBe(2);
    // The leaders' "Refresh the family list" asks at once, whatever the time.
    expect((await s.call('POST', '/v1/grandprix/lookup/refresh', {}, { token: s.session })).body).toEqual({ asked: true });
    expect(asked).toBe(3);
    expect((await s.call('POST', '/v1/grandprix/lookup/refresh', {})).status).toBe(401);
    // Built: no more asking.
    await s.core.gpLookup.takeRoster(ROSTER, START + 10 * 60 * 1000);
    s.tick(60 * 60 * 1000);
    await s.core.gpLookup.purge();
    expect(asked).toBe(3);
  });

  it('a miss has the same shape and the same wait as a hit', async () => {
    const s = await setup();
    const hit = await s.look('Oliver', 'Quillfeather');
    const miss = await s.look('Nobody', 'Atall');
    expect(Object.keys(miss.body).sort()).toEqual(Object.keys(hit.body).sort());
    expect(miss.status).toBe(hit.status);
    expect(s.waits).toEqual([GP_LOOKUP_ANSWER_MS, GP_LOOKUP_ANSWER_MS]);   // the clock did not move: each waits the whole floor
  });

  it('a name that could be two children answers nothing, the exact name answers', async () => {
    const s = await setup();
    expect((await s.look('Sam', 'Jonesworth')).body.household).toBe('');   // Samuel or Samantha
    const r = await s.look('Samuel', 'Jonesworth');
    expect(r.body.siblings.map((x) => x.name)).toEqual([`P${GP_MASK}a`]);
    expect(r.body.emails).toEqual([`s${GP_MASK}@icloud.com`]);
  });

  it('the honeypot gets the empty answer; a closed sign-up refuses everyone alike', async () => {
    const s = await setup();
    expect((await s.look('Madison', 'Quillfeather', undefined, { website: 'x' })).body.household).toBe('');
    await s.call('PUT', '/v1/grandprix/season', { open: false }, { token: s.session });
    expect((await s.look('Madison', 'Quillfeather')).status).toBe(409);
    expect((await s.look('Nobody', 'Atall')).status).toBe(409);
  });

  it('before the Grand Prix key exists there is no index; making the key asks for a roster read at once', async () => {
    const s = await setup({ keyed: false });
    expect(s.storage.map.has('gplookup:meta')).toBe(false);
    let asked = 0;
    s.core.gpLookup.wantRoster = async () => { asked += 1; };
    const { h, ring } = await history();
    expect((await s.call('PUT', '/v1/grandprix/key', await createGrandPrixKey(h.pub, ring, START), { token: s.session })).status).toBe(201);
    expect(asked).toBe(1);
  });

  it('caps the request body at the edge', () => {
    expect(bodyCapFor('POST', '/v1/grandprix/lookup')).toBe(GP_LOOKUP_BODY_MAX);
    expect(bodyCapFor('POST', '/v1/grandprix/lookup/confirm')).toBe(GP_SHEETS_BODY_MAX);   // it may carry race sheets
  });
});

describe('Grand Prix lookup: what is stored', () => {
  it('holds no name, email, phone or birthdate in plain, and makes its own secret', async () => {
    const s = await setup();
    await s.look('Madison', 'Quillfeather');
    expect(everything(s.storage)).not.toMatch(plainWords(SECRETS));
    expect(typeof s.storage.map.get('gplookup:secret')).toBe('string');
    expect(s.storage.map.get('gplookup:meta')).toMatchObject({ children: 7, households: 4 });
    expect(Object.keys(s.storage.map.get('gplookup:meta')).sort()).toEqual(['at', 'children', 'digest', 'households', 'matched', 'names', 'v']);
    // Every stored value stays well under the storage's 128 KiB.
    for (const [k, v] of s.storage.map) if (k.startsWith('gplookup:')) expect(JSON.stringify(v).length).toBeLessThan(64 * 1024);
  });

  it('a second read that changed nothing writes only the time; a changed roster replaces the index and purges the gone', async () => {
    const s = await setup();
    const before = storedText(s.storage);
    s.tick(60_000);
    await s.core.gpLookup.takeRoster(ROSTER, START + 60_000);
    expect(s.storage.map.get('gplookup:meta').at).toBe(START + 60_000);
    expect(storedText(s.storage).replace(/"at":\d+/g, '')).toBe(before.replace(/"at":\d+/g, ''));
    // Thornbury leaves the roster.
    await s.core.gpLookup.takeRoster({ header: HEADER, rows: ROWS.filter((r) => r[3] !== 'Thornbury') }, START + 60_000);
    expect((await s.look('Elizabeth', 'Thornbury')).body.household).toBe('');
    expect((await s.look('Madison', 'Quillfeather')).body.household).not.toBe('');
  });

  it('an unchanged roster skips the whole sealing pass, not only the writes (IP-20261216-07)', async () => {
    const s = await setup();
    const lk = s.core.gpLookup;
    let seals = 0;
    const realSeal = lk.seal.bind(lk);
    lk.seal = async (...a) => { seals += 1; return realSeal(...a); };
    const realDerive = crypto.subtle.deriveKey.bind(crypto.subtle);
    let derives = 0;
    crypto.subtle.deriveKey = async (...a) => { derives += 1; return realDerive(...a); };
    try {
      await lk.takeRoster(ROSTER, START + 1000);
      expect(seals).toBe(0);
      expect(derives).toBe(0);
      // A changed roster seals again.
      await lk.takeRoster({ header: HEADER, rows: ROWS.filter((r) => r[3] !== 'Thornbury') }, START + 2000);
      expect(seals).toBeGreaterThan(0);
    } finally {
      crypto.subtle.deriveKey = realDerive;
    }
  });

  it('a stale index answers nothing and the cron deletes it; past the close it is deleted', async () => {
    const s = await setup();
    s.tick(GP_LOOKUP_STALE_MS + 1);
    expect((await s.look('Madison', 'Quillfeather')).body.household).toBe('');
    await s.core.gpLookup.purge();
    expect([...s.storage.map.keys()].filter((k) => k.startsWith('gplookup:') && k !== 'gplookup:secret')).toEqual([]);
    const t = await setup();
    t.at(closesAt(GP_SEASON_DEFAULT) + 1);
    await t.core.gpLookup.takeRoster(ROSTER, closesAt(GP_SEASON_DEFAULT) + 1);
    expect([...t.storage.map.keys()].filter((k) => k.startsWith('gplookup:hh') || k.startsWith('gplookup:rec') || k.startsWith('gplookup:seal') || k === 'gplookup:meta')).toEqual([]);
  });
});

describe('Grand Prix lookup: limits', () => {
  it(`${GP_LOOKUP_GAP_MS} ms between lookups from one network, ${GP_LOOKUPS_PER_NET_HOUR} an hour, misses counted`, async () => {
    const s = await setup();
    const ip = '10.9.9.9';
    expect((await s.look('Nobody', 'Atall', ip)).status).toBe(200);
    const slow = await s.look('Nobody', 'Atall', ip);
    expect(slow.status).toBe(429);
    expect(slow.body.reason).toBe('slow');
    for (let i = 1; i < GP_LOOKUPS_PER_NET_HOUR; i++) { s.tick(GP_LOOKUP_GAP_MS); expect((await s.look('Nobody', 'Atall', ip)).status).toBe(200); }
    s.tick(GP_LOOKUP_GAP_MS);
    expect((await s.look('Madison', 'Quillfeather', ip)).body.reason).toBe('busy');
    expect((await s.look('Madison', 'Quillfeather', '10.9.9.10')).status).toBe(200);
    s.tick(60 * 60 * 1000);
    expect((await s.look('Madison', 'Quillfeather', ip)).status).toBe(200);
  });

  it(`${GP_LOOKUPS_PER_DAY} lookups a day from everywhere`, async () => {
    const s = await setup();
    for (let i = 0; i < GP_LOOKUPS_PER_DAY; i++) expect((await s.look('Nobody', 'Atall')).status).toBe(200);
    expect((await s.look('Madison', 'Quillfeather')).body.reason).toBe('busy');
    s.tick(24 * 60 * 60 * 1000);
    expect((await s.look('Madison', 'Quillfeather')).status).toBe(200);
  });
});

describe('Grand Prix lookup: a parent to race (owner 2026-12-11)', () => {
  const PH = [...HEADER, 'Parent/Guardian#1', 'Parent/Guardian#2'];
  const PROWS = ROWS.map((r) => (r[3] === 'Quillfeather' ? [...r, 'Sarah Quillfeather', 'Daniel Brightwater'] : [...r, '', '']));
  const PROSTER = { header: PH, rows: PROWS };

  it('the roster gives each child its parents, each with the email on the same line', () => {
    const { kids } = childrenFrom(PROSTER, '2027-03-20');
    expect(kids[0].parents).toEqual([
      { first: 'Sarah', last: 'Quillfeather', email: 'madqf@gmail.com' },
      { first: 'Daniel', last: 'Brightwater', email: 'dad.quill@example-work.org' },
    ]);
    expect(kids.find((k) => k.first === 'Elizabeth').parents).toEqual([]);
  });

  it('a match names the parents only as masks (a different last name masked too), with their emails masked, and seals the full names to the leaders', async () => {
    const s = await setup({ roster: PROSTER });
    const r = (await s.look('Madison', 'Quillfeather')).body;
    expect(r.parents.map((g) => [g.name, g.email])).toEqual([
      [`S${GP_MASK}h Quillfeather`, `mad${GP_MASK}@gmail.com`],
      [`D${GP_MASK}l B${GP_MASK}r`, `dad${GP_MASK}@${GP_MASK}`],
    ]);
    for (const g of r.parents) expect(Object.keys(g).sort()).toEqual(['email', 'name', 'pick', 'sealed']);
    expect(await openSibling(s.gpRing(), r.parents[1].sealed)).toEqual({ first: 'Daniel', last: 'Brightwater', age: null });
    const text = JSON.stringify(r);
    for (const secret of ['Sarah', 'Daniel', 'Brightwater', 'madqf@', 'dad.quill']) expect(text).not.toContain(secret);
    const stored = storedText(s.storage);
    for (const secret of ['Sarah', 'Daniel', 'Brightwater']) expect(stored).not.toContain(secret);
    // A picked parent is named in the family's own confirmation.
    const su = await s.signUp(2);
    const c = await s.call('POST', '/v1/grandprix/lookup/confirm', { id: su.id, household: r.household, picks: [r.parents[0].pick], key: su.key }, { gp: su.token });
    expect(c.body.mailed).toBe('sent');
    expect(s.sent.at(-1).body.message.body.content).toContain('Signed up: Madison Quillfeather, Sarah Quillfeather.');
    // A miss still answers the same empty shape.
    expect((await s.look('Nobody', 'Quillfeather')).body).toEqual({ last: '', league: null, siblings: [], parents: [], emails: [], household: '' });
  });
});

describe('Grand Prix lookup: an adult racer whose name is a parent on file (owner 2026-12-11)', () => {
  const PH = [...HEADER, 'Parent/Guardian#1', 'Parent/Guardian#2'];
  const PROWS = ROWS.map((r) => (r[3] === 'Quillfeather' ? [...r, 'Sarah Quillfeather', 'Daniel Brightwater'] : [...r, '', '']));
  const PROSTER = { header: PH, rows: PROWS };
  const adult = (s, first, last) => s.look(first, last, undefined, { adult: true });

  it('answers the masked email on file and a household token, never the children, the whole email or another family', async () => {
    const s = await setup({ roster: PROSTER });
    const r = (await adult(s, 'Sarah', 'Quillfeather')).body;
    expect(r).toMatchObject({ last: 'Quillfeather', league: null, siblings: [], parents: [], emails: [`mad${GP_MASK}@gmail.com`] });
    expect(r.household).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    const text = JSON.stringify(r);
    for (const secret of ['madqf@', 'Madison', 'Oliver', 'Daniel', 'Brightwater']) expect(text).not.toContain(secret);
    // Nicknames as for the children; the other parent under their own last name.
    expect((await adult(s, 'Danny', 'Brightwater')).body.emails).toEqual([`dad${GP_MASK}@${GP_MASK}`]);
    // A miss, a child's name asked as an adult, and a parent's name asked as a child: the empty shape.
    const empty = { last: '', league: null, siblings: [], parents: [], emails: [], household: '' };
    expect((await adult(s, 'Nobody', 'Quillfeather')).body).toEqual(empty);
    expect((await adult(s, 'Madison', 'Quillfeather')).body).toEqual(empty);
    expect((await s.look('Sarah', 'Quillfeather')).body).toEqual(empty);
    // Nothing plain at rest.
    for (const secret of ['Sarah', 'Daniel', 'Brightwater']) expect(storedText(s.storage)).not.toContain(secret);
  });

  it('the confirmation goes to that parent’s address on file, naming only them', async () => {
    const s = await setup({ roster: PROSTER });
    const r = (await adult(s, 'Daniel', 'Brightwater')).body;
    const su = await s.signUp();
    const c = await s.call('POST', '/v1/grandprix/lookup/confirm', { id: su.id, household: r.household, picks: [], key: su.key }, { gp: su.token });
    expect(c.body).toMatchObject({ mailed: 'sent', to: [`dad${GP_MASK}@${GP_MASK}`] });
    const m = s.sent.at(-1).body.message;
    expect(m.toRecipients).toEqual([{ emailAddress: { address: 'dad.quill@example-work.org' } }]);
    expect(m.body.content).toContain('Signed up: Daniel Brightwater.');
  });

  it('a parent who signed up only themselves: the children are still filled in after; once they are signed up, nobody is', async () => {
    const s = await setup({ roster: PROSTER });
    const confirm = async (r) => {
      const su = await s.signUp();
      return (await s.call('POST', '/v1/grandprix/lookup/confirm', { id: su.id, household: r.household, picks: [], key: su.key }, { gp: su.token })).body;
    };
    expect((await confirm((await adult(s, 'Sarah', 'Quillfeather')).body)).mailed).toBe('sent');
    expect((await adult(s, 'Sarah', 'Quillfeather')).body).toMatchObject({ household: '', signedUp: true });
    const kid = (await s.look('Madison', 'Quillfeather')).body;
    expect(kid.signedUp).toBeUndefined();
    expect(kid.siblings.length).toBeGreaterThan(0);
    expect((await confirm(kid)).to).toHaveLength(2);   // both parents
    expect((await s.look('Oliver', 'Quillfeather')).body).toMatchObject({ household: '', signedUp: true });
    expect((await adult(s, 'Daniel', 'Brightwater')).body).toMatchObject({ household: '', signedUp: true });
  });

  it('two grown-ups of one name with different emails on file answer nothing', async () => {
    const rows = [
      ['601', '', 'Ava', 'Pennyworthy', '1/1/2018', 'Sparks', 'a@gmail.com', '', '', 'Chris Pennyworthy', ''],
      ['602', '', 'Ben', 'Pennyworthy', '1/1/2016', 'T&T', 'b@gmail.com', '', '', 'Chris Pennyworthy', ''],
    ];
    const s = await setup({ roster: { header: PH, rows } });
    expect((await adult(s, 'Chris', 'Pennyworthy')).body.household).toBe('');
  });

  it('a parent picked as the contact does not leave the other parent out: both get the confirmation (owner 2026-12-27)', async () => {
    const s = await setup({ roster: PROSTER });
    const r = (await s.look('Madison', 'Quillfeather')).body;
    const su = await s.signUp();
    const daniel = r.parents.find((g) => g.name.startsWith('D')).pick;
    const c = await s.call('POST', '/v1/grandprix/lookup/confirm', { id: su.id, household: r.household, picks: [], key: su.key, contact: daniel }, { gp: su.token });
    expect(c.body.to).toHaveLength(2);
    expect(s.sent.at(-1).body.message.toRecipients.map((r) => r.emailAddress.address).sort()).toEqual(['dad.quill@example-work.org', 'madqf@gmail.com']);
    // An unknown contact: the whole family's addresses too.
    const su2 = await s.signUp();
    // A household token is single-use (IP-20261216-02): the same family's match as a fresh token.
    const r2 = { household: await s.core.gpLookup.wrapHousehold(await s.core.gpLookup.unwrapHousehold(r.household)) };
    const c2 = await s.call('POST', '/v1/grandprix/lookup/confirm', { id: su2.id, household: r2.household, picks: [], key: su2.key, contact: 'x'.repeat(22) }, { gp: su2.token });
    expect(c2.body.to).toHaveLength(2);
  });
});

describe('Grand Prix lookup: the confirmation to the email on file', () => {
  it('mails the on-file addresses (not the one the parent typed), the children it names in full, and the link', async () => {
    const s = await setup();
    const r = (await s.look('Madison', 'Quillfeather')).body;
    const su = await s.signUp(2);
    const oliver = r.siblings.find((x) => x.name === `O${GP_MASK}r`).pick;
    const c = await s.call('POST', '/v1/grandprix/lookup/confirm', { id: su.id, household: r.household, picks: [oliver], key: su.key, skip: 'MADQF@gmail.com' }, { gp: su.token });
    expect(c.body).toEqual({ mailed: 'sent', to: [`dad${GP_MASK}@${GP_MASK}`] });
    const mail = s.sent.at(-1).body;
    expect(mail.saveToSentItems).toBe(false);
    expect(mail.message.toRecipients.map((x) => x.emailAddress.address)).toEqual(['dad.quill@example-work.org']);
    expect(mail.message.bccRecipients).toEqual([{ emailAddress: { address: 'awana@kvbchurch.org' } }]);
    const html = mail.message.body.content;
    expect(html).toContain('Signed up: Madison Quillfeather, Oliver Quillfeather.');
    expect(html).not.toContain('Jo Quillfeather');
    expect(html).toContain(`#edit=${su.id}.${su.token}.${su.key}`);
    expect(everything(s.storage)).not.toMatch(plainWords(['Oliver', 'Madison']));
  });

  it('a brother typed instead of tapped: no names at all, never a short list', async () => {
    const s = await setup();
    const r = (await s.look('Madison', 'Quillfeather')).body;
    const su = await s.signUp(2);
    expect((await s.call('POST', '/v1/grandprix/lookup/confirm', { id: su.id, household: r.household, picks: [], key: su.key }, { gp: su.token })).body.mailed).toBe('sent');
    const html = s.sent.at(-1).body.message.body.content;
    expect(html).toContain('You signed up 2 racers.');
    expect(html).not.toMatch(/Signed up:|Madison/);
  });

  it('race sheets from a page opened before 2026-12-27 are ignored: the email goes without them and keeps none', async () => {
    const s = await setup();
    const r = (await s.look('Madison', 'Quillfeather')).body;
    const su = await s.signUp();
    const sheets = [{ name: '001 Quillfeather, Madison.pdf', pdf: Buffer.from('%PDF-1.7 sheet').toString('base64') }];
    const c = await s.call('POST', '/v1/grandprix/lookup/confirm', { id: su.id, household: r.household, picks: [], key: su.key, sheets }, { gp: su.token });
    expect(c.body.mailed).toBe('sent');
    const mail = s.sent.at(-1).body.message;
    expect(mail.attachments.map((x) => x.name)).toEqual(['grand-prix-2027.ics']);
    expect(mail.body.content).not.toMatch(/race sheet|print|download/i);
    expect(everything(s.storage)).not.toContain(sheets[0].pdf);
  });

  it('refuses a wrong sign-up token, an expired or forged household, and keeps to the limits', async () => {
    const s = await setup();
    const r = (await s.look('Madison', 'Quillfeather')).body;
    const su = await s.signUp();
    const body = { id: su.id, household: r.household, picks: [], key: su.key };
    expect((await s.call('POST', '/v1/grandprix/lookup/confirm', body, { gp: 'x'.repeat(43) })).status).toBe(404);
    expect((await s.call('POST', '/v1/grandprix/lookup/confirm', { ...body, household: `${r.household.slice(0, -2)}AA` }, { gp: su.token })).body.reason).toBe('expired');
    for (let i = 0; i < GP_CONFIRMS_PER_HOUSEHOLD_DAY; i++) {
      const other = await s.signUp();
      // The same family's match as a fresh token each time: a household token is single-use (IP-20261216-02).
      const fresh = await s.core.gpLookup.wrapHousehold(await s.core.gpLookup.unwrapHousehold(r.household));
      expect((await s.call('POST', '/v1/grandprix/lookup/confirm', { ...body, household: fresh, id: other.id, key: other.key }, { gp: other.token })).body.mailed).toBe('sent');
    }
    expect((await s.call('POST', '/v1/grandprix/lookup/confirm', body, { gp: su.token })).body.mailed).toBe('limit');
    s.tick(GP_HOUSEHOLD_TTL_MS);
    expect((await s.call('POST', '/v1/grandprix/lookup/confirm', body, { gp: su.token })).body.reason).toBe('expired');
  });

  it('a place typed with a curly apostrophe goes in the calendar file; an email that cannot be made answers "failed"', async () => {
    const go = async (broken) => {
      const s = await setup();
      await s.core.grandPrix.saveSeason({ season: { race: { where: 'Children’s wing' } } }, null);
      if (broken) s.core.gpLookup.mail = () => ({ configured: () => true, from: () => 'awana@kvbchurch.org', graph: () => { throw new Error('no'); } });
      const r = (await s.look('Madison', 'Quillfeather')).body;
      const su = await s.signUp();
      return { s, c: await s.call('POST', '/v1/grandprix/lookup/confirm', { id: su.id, household: r.household, picks: [], key: su.key }, { gp: su.token }) };
    };
    const { s, c } = await go(false);
    expect(c.body.mailed).toBe('sent');
    const bytes = Uint8Array.from(atob(s.sent.at(-1).body.message.attachments[0].contentBytes), (ch) => ch.charCodeAt(0));
    expect(new TextDecoder().decode(bytes)).toContain('Children’s wing');
    expect((await go(true)).c).toMatchObject({ status: 200, body: { mailed: 'failed', to: [] } });
  });

  it('without the club email: lookups answer the same, the confirmation says off, the leaders\' card says so', async () => {
    const s = await setup({ env: {} });
    const r = await s.look('Madison', 'Quillfeather');
    expect(r.body.siblings).toHaveLength(2);
    const su = await s.signUp();
    expect((await s.call('POST', '/v1/grandprix/lookup/confirm', { id: su.id, household: r.body.household, picks: [], key: su.key }, { gp: su.token })).body.mailed).toBe('off');
    const st = await s.call('GET', '/v1/grandprix/lookup/status', undefined, { token: s.session });
    expect(st.body).toMatchObject({ ready: true, mail: false, open: true, index: { children: 7, households: 4 }, today: { lookups: 1, found: 1 } });
    expect((await s.call('GET', '/v1/grandprix/lookup/status')).status).toBe(401);
    expect(JSON.stringify(st.body)).not.toMatch(/Madison|madqf/);
  });
});

describe('Grand Prix lookup: a household token is used once, by one sign-up (IP-20261216-02)', () => {
  const confirm = (s, r, su, extra = {}) => s.call('POST', '/v1/grandprix/lookup/confirm', { id: su.id, household: r.household, picks: [], key: su.key, ...extra }, { gp: su.token });

  it('a second confirm with the same token answers expired and sends nothing', async () => {
    const s = await setup();
    const r = (await s.look('Madison', 'Quillfeather')).body;
    const su = await s.signUp();
    expect((await confirm(s, r, su)).body.mailed).toBe('sent');
    const mails = s.sent.length;
    expect((await confirm(s, r, su)).body.reason).toBe('expired');
    expect(s.sent.length).toBe(mails);
    // Another sign-up with the used token: expired too.
    expect((await confirm(s, r, await s.signUp())).body.reason).toBe('expired');
    // Nothing of the token at rest; its mark goes once the token has run out.
    expect(storedText(s.storage)).not.toContain(r.household);
    s.tick(GP_HOUSEHOLD_TTL_MS);
    await s.core.gpLookup.purge();
    expect([...s.storage.map.keys()].filter((k) => k.startsWith('gplookup:used:'))).toEqual([]);
  });

  it('the first confirm binds the token to its sign-up: another sign-up is refused even when the first was refused', async () => {
    const s = await setup();
    const r = (await s.look('Madison', 'Quillfeather')).body;
    const su = await s.signUp();
    const doc = await s.core.grandPrix.list(GP_SEASON_DEFAULT.season);
    doc.data.list.find((e) => e.id === su.id).mails = 99;
    await doc.save();
    expect((await confirm(s, r, su)).body.mailed).toBe('limit');
    expect((await confirm(s, r, await s.signUp())).body.reason).toBe('expired');
    expect(await s.core.gpLookup.householdAllowedFor(r.household, su.id)).toBe(true);
    expect(await s.core.gpLookup.householdAllowedFor(r.household, 'someone-else')).toBe(false);
  });

  it('a refused confirm (a limit, mail off) changes nothing: the family is not marked, no address kept, no email queued', async () => {
    for (const env of [MS, {}]) {
      const s = await setup({ env });
      const r = (await s.look('Madison', 'Quillfeather')).body;
      const su = await s.signUp();
      if (env === MS) {
        const doc = await s.core.grandPrix.list(GP_SEASON_DEFAULT.season);
        doc.data.list.find((e) => e.id === su.id).mails = 99;
        await doc.save();
      }
      const before = [...s.storage.map.keys()].filter((k) => !k.startsWith('gplookup:used:') && !k.startsWith('gp:list')).sort();
      const c = await confirm(s, r, su, { skip: 'stranger@example.org' });
      expect(c.body.mailed).toBe(env === MS ? 'limit' : 'off');
      expect([...s.storage.map.keys()].filter((k) => !k.startsWith('gplookup:used:') && !k.startsWith('gp:list')).sort()).toEqual(before);
      expect((await s.core.gpEmails.load()).items).toEqual([]);
      const again = (await s.look('Madison', 'Quillfeather')).body;
      expect(again.signedUp).toBeUndefined();
      expect(again.siblings).toHaveLength(2);
    }
  });

  it('two confirms at once with one token send one email', async () => {
    const s = await setup();
    const r = (await s.look('Madison', 'Quillfeather')).body;
    const su = await s.signUp();
    const [a, b] = await Promise.all([confirm(s, r, su), confirm(s, r, su)]);
    expect([a, b].map((x) => x.body.mailed || x.body.reason).sort()).toEqual(['expired', 'sent']);
    expect(s.sent.length).toBe(1);
  });
});

describe('Grand Prix lookup in batch mode (IP-20261216-03)', () => {
  const BATCH = { ...MS, TWOTIMTWO_ACCESS: 'batch' };

  it('the index stays fresh for 15 days (the batch reads the roster every 14) and the cron keeps it', async () => {
    const s = await setup({ env: BATCH });
    s.tick(GP_LOOKUP_STALE_MS + 1);
    expect((await s.look('Madison', 'Quillfeather')).body.household).not.toBe('');
    await s.core.gpLookup.purge();
    expect(s.storage.map.get('gplookup:meta')).toBeTruthy();
    s.tick(GP_LOOKUP_STALE_BATCH_MS - GP_LOOKUP_STALE_MS);
    expect((await s.look('Madison', 'Quillfeather')).body.household).toBe('');
    await s.core.gpLookup.purge();
    expect(s.storage.map.get('gplookup:meta')).toBeUndefined();
  });

  it('"Refresh the family list" answers asked: false, reason batch, and asks the feed for nothing', async () => {
    const s = await setup({ env: BATCH });
    let asked = 0;
    s.core.gpLookup.wantRoster = async () => { asked += 1; };
    const r = await s.call('POST', '/v1/grandprix/lookup/refresh', {}, { token: s.session });
    expect(r.body).toEqual({ asked: false, reason: 'batch' });
    expect(asked).toBe(0);
    // Outside batch mode it still asks.
    const t = await setup();
    t.core.gpLookup.wantRoster = async () => { asked += 1; };
    expect((await t.call('POST', '/v1/grandprix/lookup/refresh', {}, { token: t.session })).body).toEqual({ asked: true });
    expect(asked).toBe(1);
  });
});
