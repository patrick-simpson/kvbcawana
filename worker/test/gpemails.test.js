import { describe, expect, it } from 'vitest';
import { SyncCore } from '../src/sync.js';
import { memoryStore, signInV2 } from './helpers.js';
import {
  GP_EMAILS_MAX, GP_EMAILS_PER_SIGNUP, GP_EMAILS_TTL_MS, HOUSEHOLD_EDIT_PATH, addHouseholdEmail, findHousehold, formShape, householdForm, writesMode,
} from '../src/gpemails.js';
import { TwoTimTwoClient } from '../src/twotimtwo.js';
import { GrandPrix } from '../src/grandprix.js';
import { GP_SEASON_DEFAULT } from '../../shared/grandPrix.js';
import { createHistoryKey, keyRing, unwrapPrivateKey } from '../../shared/cloud-crypto.js';
import { createGrandPrixKey, newSignupSecrets, openGrandPrixKey, tokenHash } from '../../shared/grandPrixCrypto.js';
import { openSibling } from '../../shared/gpHousehold.js';

// New family emails (routes.md 10.34): a typed email not on the matched family's record waits,
// sealed, for a leader; the write to TwoTimTwo happens only behind TWOTIMTWO_WRITES and only
// against a stand-in TwoTimTwo here. NOTHING in this file reaches the real TwoTimTwo.

const PASS = 'kennebec';
const MS = { MS_TENANT_ID: 'tenant', MS_CLIENT_ID: 'client', MS_CLIENT_SECRET: 'secret' };
const HEADER = ['Clubber ID', 'Inactive', 'First Name', 'Last Name', 'Birthdate', 'Club', 'Email', 'Alt Email'];
const ROSTER = {
  header: HEADER,
  rows: [
    ['101', '', 'Madison', 'Quillfeather', '4/2/2019', 'Sparks', 'madqf@gmail.com', ''],
    ['102', '', 'Oliver', 'Quillfeather', '6/30/2016', 'T&T', 'madqf@gmail.com', ''],
    ['201', '', 'Elizabeth', 'Thornbury', '9/9/2017', 'Sparks', 'thornfam@yahoo.com', ''],
  ],
};
// A Saturday afternoon in January: no club night window.
const START = Date.parse('2027-01-09T18:00:00Z');
const SECRETS = ['newdad@example.org', 'Madison', 'Quillfeather', 'madqf@gmail.com'];

let historyFixture = null;
async function history() {
  if (!historyFixture) {
    const h = await createHistoryKey(PASS);
    historyFixture = { h, ring: await keyRing(await unwrapPrivateKey(h.wrapped, PASS, h.pub), h.pub) };
  }
  return historyFixture;
}

// ── a stand-in TwoTimTwo household page ─────────────────────────────────────

const HH_CSV = (emailA = 'madqf@gmail.com', alt = '') => [
  'Household ID,Parent/Guardian#1,Parent/Guardian#2,Address1,City,Email,Alt Email,Active Clubbers,Billing Notes',
  `555,Sarah Quillfeather,,"1 Main St, Apt 2",Augusta,${emailA},${alt},"Madison Quillfeather, Oliver Quillfeather",`,
  '777,Tom Thornbury,,2 Oak,Augusta,thornfam@yahoo.com,,Elizabeth Thornbury,',
  '888,Old Family,,3 Elm,Augusta,madqf@gmail.com,,,',
].join('\n');

/** The family's edit form as TwoTimTwo might draw it. */
function formHtml(h, { token = 'tok-1', errors = '' } = {}) {
  return `<html><body>${errors}<form id="household-form" action="/household/update/555" method="post">
${token ? `<input type="hidden" value="${token}" name="YII_CSRF_TOKEN" />` : ''}
<input name="Household[name1]" type="text" value="${h.name1}" />
<input name="Household[phn1]" type="text" value="207-555-0101" />
<input name="Household[email]" type="text" value="${h.email}" />
<input name="Household[email2]" type="text" value="${h.email2}" />
<input name="Household[email_opt_out]" type="checkbox" value="1" ${h.optOut ? 'checked' : ''} />
<select name="Household[state]"><option value="ME" selected>Maine</option><option value="NH">New Hampshire</option></select>
<textarea name="Household[notes]">${h.notes}</textarea>
<input name="Household[disabled_thing]" type="text" value="x" disabled />
<button type="submit" name="yt0" value="Save">Save</button>
</form></body></html>`;
}

/** A TwoTimTwo stand-in: sign-in, the household export, the edit form, the post. Every request recorded. */
function fakeTtt({ email = 'madqf@gmail.com', email2 = '', token = 'tok-1', onPost = 'save', csv } = {}) {
  const h = { name1: 'Sarah Quillfeather', email, email2, optOut: true, notes: 'Line one\nLine two', phn1: '207-555-0101' };
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    const u = new URL(String(url));
    const method = init.method || 'GET';
    calls.push({ method, path: u.pathname, body: init.body ? String(init.body) : '' });
    if (u.pathname === '/site/login' && method === 'GET') return new Response('<form><input name="YII_CSRF_TOKEN" value="lt"><input name="LoginForm[username]"></form>', { status: 200 });
    if (u.pathname === '/site/login') return new Response(null, { status: 302, headers: { location: '/clubber/index', 'set-cookie': 'PHPSESSID=abc; path=/' } });
    if (u.pathname === '/clubber/index') return new Response('<html>home</html>');
    if (u.pathname === '/household/csv') return new Response(csv ?? HH_CSV(email, email2));
    if (u.pathname === '/household/update/555' && method === 'GET') return new Response(formHtml(h, { token }));
    if (u.pathname === '/household/update/555' && method === 'POST') {
      const f = new URLSearchParams(String(init.body));
      if (onPost === 'error') return new Response(formHtml(h, { token, errors: '<div class="errorSummary">Bad</div>' }));
      if (onPost === 'timeout') throw Object.assign(new Error('t'), { name: 'TimeoutError' });
      if (f.get('YII_CSRF_TOKEN') !== token) return new Response('bad token', { status: 400 });
      h.email = f.get('Household[email]') ?? ''; h.email2 = f.get('Household[email2]') ?? '';
      h.name1 = f.get('Household[name1]') ?? ''; h.optOut = f.get('Household[email_opt_out]') === '1';
      h.notes = f.get('Household[notes]') ?? '';
      if (onPost === 'ignore') { h.email = email; h.email2 = email2; }
      return new Response(null, { status: 302, headers: { location: '/household/view/555' } });
    }
    if (u.pathname === '/household/view/555') return new Response('<html>saved</html>');
    return new Response('not found', { status: 404 });
  };
  return { h, calls, fetchFn, client: new TwoTimTwoClient({ host: 'kvbchurch.twotimtwo.com', username: 'u', password: 'p' }, { fetchFn }) };
}

// ── the core with a sign-up and a match ─────────────────────────────────────

async function setup({ env = {}, ttt = fakeTtt() } = {}) {
  let t = START;
  const storage = memoryStore();
  const fetchFn = async (url) => {
    const u = String(url);
    if (u.startsWith('https://login.microsoftonline.com/')) return Response.json({ access_token: 'app-token', expires_in: 3600 });
    if (u.startsWith('https://graph.microsoft.com/v1.0/users/')) return new Response(null, { status: 202 });
    throw new Error(`unexpected fetch ${u}`);
  };
  const core = new SyncCore({ storage, fetchFn, env: { INITIAL_PASSPHRASE: PASS, ...MS, ...env }, now: () => t, broadcast: () => 1, liveScreens: () => new Set() });
  core.gpLookup.sleep = async () => {};
  core.gpEmails.client = () => ttt.client;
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
  const key = await createGrandPrixKey(h.pub, ring, t);
  expect((await call('PUT', '/v1/grandprix/key', key, { token: session })).status).toBe(201);
  const gpRing = await openGrandPrixKey(ring, key);
  await core.gpLookup.takeRoster(ROSTER, t);
  let n = 0;
  const signUp = async () => {
    const s = newSignupSecrets();
    const doc = await core.grandPrix.list(GP_SEASON_DEFAULT.season);
    const at = new Date(t).toISOString();
    doc.data.list.push({ id: s.id, tokenHash: await tokenHash(s.token), cars: [{ n: GrandPrix.takeCar(doc.data, 'junior'), league: 'junior', fee: false }], build: true, at, changedAt: at, mails: 0 });
    await doc.save();
    return s;
  };
  /** A sign-up that used the match for `first last`, the parent having typed `typed`. */
  const signUpWith = async (first, last, typed) => {
    const r = await call('POST', '/v1/grandprix/lookup', { first, last }, { ip: `10.9.0.${++n}` });
    const su = await signUp();
    const c = await call('POST', '/v1/grandprix/lookup/confirm', { id: su.id, household: r.body.household, picks: [], key: su.key, ...(typed ? { skip: typed } : {}) }, { gp: su.token });
    return { lookup: r.body, confirm: c, su };
  };
  const list = async () => (await call('GET', '/v1/grandprix/new-emails', undefined, { token: session })).body;
  return { core, storage, call, session, signUpWith, list, gpRing, ttt, tick: (ms) => { t += ms; }, at: (ms) => { t = ms; } };
}

const storedText = (storage) => JSON.stringify([...storage.map.entries()]);

describe('the hook at sign-up', () => {
  it('a match and an email not on file: one pending item, sealed (no plain email or name at rest)', async () => {
    const s = await setup();
    const r = await s.signUpWith('Madison', 'Quillfeather', 'NewDad@Example.org');
    expect(r.confirm.status).toBe(200);
    const l = await s.list();
    expect(l.writes).toBe('off');
    expect(l.items).toHaveLength(1);
    expect(l.items[0]).toMatchObject({ email: 'newdad@example.org', state: 'pending', signup: r.su.id, onFile: ['mad···@gmail.com'] });
    // The family through the leaders' key, opened in a leader's browser.
    expect(await openSibling(s.gpRing, l.items[0].family)).toMatchObject({ first: 'Madison', last: 'Quillfeather' });
    const text = storedText(s.storage);
    for (const secret of SECRETS) expect(text.toLowerCase()).not.toContain(secret.toLowerCase());
  });

  it('the box under the Worker\'s own key holds no name: an HMAC and a mask; the name only to the Grand Prix key (IP-20261216-17)', async () => {
    const s = await setup();
    await s.signUpWith('Madison', 'Quillfeather', 'newdad@example.org');
    const [item] = (await s.list()).items;
    const stored = await s.storage.get(`gpemails:item:${item.id}`);
    const box = await s.core.gpEmails.openBox(item.id, stored.box);
    expect(Object.keys(box).sort()).toEqual(['email', 'kid', 'mask', 'onFile']);
    expect(JSON.stringify(box)).not.toMatch(/madison|quillfeather/i);
    expect(box.mask).toBe(item.familyMask);
    expect(item.familyMask).toMatch(/^M.+n Q.+r$/);
    expect(item.familyMask).not.toMatch(/adiso|uillfeathe/);
    expect(await openSibling(s.gpRing, item.family)).toMatchObject({ first: 'Madison', last: 'Quillfeather' });
    // The household is still found from the HMAC alone.
    const a = await s.call('POST', `/v1/grandprix/new-emails/${item.id}/add`, {}, { token: s.session });
    expect(a.body).toMatchObject({ exact: true, link: 'https://kvbchurch.twotimtwo.com/household/update/555' });
  });

  it('an item kept before then (its box still names the child) still lists and finds its family', async () => {
    const s = await setup();
    await s.signUpWith('Madison', 'Quillfeather', 'newdad@example.org');
    const [item] = (await s.list()).items;
    const stored = await s.storage.get(`gpemails:item:${item.id}`);
    await s.storage.put(`gpemails:item:${item.id}`, { ...stored, box: await s.core.gpEmails.sealBox(item.id, { email: 'newdad@example.org', onFile: ['madqf@gmail.com'], child: 'Madison Quillfeather' }) });
    expect((await s.list()).items[0].familyMask).toBe(item.familyMask);
    const a = await s.call('POST', `/v1/grandprix/new-emails/${item.id}/add`, {}, { token: s.session });
    expect(a.body).toMatchObject({ exact: true, link: 'https://kvbchurch.twotimtwo.com/household/update/555' });
  });

  it('the item says the address was typed by the person signing up, never confirmed by the family (IP-20261216-02)', async () => {
    const s = await setup();
    await s.signUpWith('Madison', 'Quillfeather', 'newdad@example.org');
    expect((await s.list()).items[0].typedBy).toBe('signup');
  });

  it('an email already on file (any case): nothing kept', async () => {
    const s = await setup();
    await s.signUpWith('Madison', 'Quillfeather', 'MADQF@gmail.com');
    expect((await s.list()).items).toEqual([]);
  });

  it('no email typed, or no match: nothing kept', async () => {
    const s = await setup();
    await s.signUpWith('Madison', 'Quillfeather', '');
    const miss = await s.signUpWith('Nobody', 'Atall', 'stranger@example.org');
    expect(miss.lookup.household).toBe('');
    expect((await s.list()).items).toEqual([]);
  });

  it('dedupes, caps a sign-up, caps the list, and expires after 60 days', async () => {
    const s = await setup();
    await s.signUpWith('Madison', 'Quillfeather', 'newdad@example.org');
    await s.signUpWith('Oliver', 'Quillfeather', 'newdad@example.org');   // the same family's emails, the same new one
    expect((await s.list()).items).toHaveLength(1);
    // Straight through the hook: one sign-up makes at most GP_EMAILS_PER_SIGNUP.
    for (let i = 0; i < GP_EMAILS_PER_SIGNUP + 2; i++) await s.core.gpEmails.note({ signup: 'su-x', typed: `a${i}@example.org`, onFile: ['madqf@gmail.com'], child: 'Madison Quillfeather' });
    expect((await s.list()).items.filter((i) => i.signup === 'su-x')).toHaveLength(GP_EMAILS_PER_SIGNUP);
    const d = await s.core.gpEmails.load();
    while (d.items.length < GP_EMAILS_MAX) d.items.push({ id: `filler${String(d.items.length).padStart(10, '0')}`, at: START, signup: `f${d.items.length}`, hh: 'x', em: `y${d.items.length}`, state: 'pending', tries: 0 });
    expect(await s.core.gpEmails.note({ signup: 'su-y', typed: 'late@example.org', onFile: ['madqf@gmail.com'], child: 'Madison Quillfeather' })).toBe('full');
    s.tick(GP_EMAILS_TTL_MS + 1000);
    expect((await s.list()).items).toEqual([]);
    expect([...s.storage.map.keys()].filter((k) => k.startsWith('gpemails:item:'))).toEqual([]);
  });

  it('the routes need a leader\'s session', async () => {
    const s = await setup();
    expect((await s.call('GET', '/v1/grandprix/new-emails')).status).toBe(401);
    expect((await s.call('POST', '/v1/grandprix/new-emails/aaaaaaaaaaaaaaaa/add', {})).status).toBe(401);
  });
});

describe('approve and dismiss', () => {
  it('switch off: Add gives the email and a link to the family; nothing is posted; Done deletes it and logs without the email', async () => {
    const s = await setup();
    await s.signUpWith('Madison', 'Quillfeather', 'newdad@example.org');
    const [item] = (await s.list()).items;
    const a = await s.call('POST', `/v1/grandprix/new-emails/${item.id}/add`, {}, { token: s.session });
    expect(a.body).toMatchObject({ mode: 'manual', why: 'off', email: 'newdad@example.org', exact: true, link: 'https://kvbchurch.twotimtwo.com/household/update/555' });
    expect(s.ttt.calls.filter((c) => c.method === 'POST' && c.path !== '/site/login')).toEqual([]);
    expect((await s.list()).items[0].state).toBe('manual');
    expect((await s.call('POST', `/v1/grandprix/new-emails/${item.id}/done`, {}, { token: s.session })).body).toEqual({ ok: true });
    expect((await s.list()).items).toEqual([]);
    const log = (await s.call('GET', '/v1/changes', undefined, { token: s.session })).body;
    const entry = (log.entries || log.changes || []).find((e) => e.what === 'family-email');
    expect(entry).toMatchObject({ keys: ['done'] });
    expect(JSON.stringify(log)).not.toContain('newdad');
  });

  it('dismiss deletes it; an unknown id is 404', async () => {
    const s = await setup();
    await s.signUpWith('Madison', 'Quillfeather', 'newdad@example.org');
    const [item] = (await s.list()).items;
    expect((await s.call('POST', `/v1/grandprix/new-emails/${item.id}/dismiss`, {}, { token: s.session })).status).toBe(200);
    expect((await s.list()).items).toEqual([]);
    expect((await s.call('POST', `/v1/grandprix/new-emails/${item.id}/dismiss`, {}, { token: s.session })).status).toBe(404);
  });

  it('switch off, the family not found in the export: the households list instead', async () => {
    const s = await setup({ ttt: fakeTtt({ csv: 'Household ID,Email,Alt Email,Active Clubbers\n1,x@y.org,,Someone Else\n' }) });
    await s.signUpWith('Madison', 'Quillfeather', 'newdad@example.org');
    const [item] = (await s.list()).items;
    const a = await s.call('POST', `/v1/grandprix/new-emails/${item.id}/add`, {}, { token: s.session });
    expect(a.body).toMatchObject({ mode: 'manual', exact: false, link: 'https://kvbchurch.twotimtwo.com/household/admin' });
  });

  it('look: reads the form and answers its shape only, posting nothing', async () => {
    const s = await setup({ env: { TWOTIMTWO_WRITES: 'look' } });
    await s.signUpWith('Madison', 'Quillfeather', 'newdad@example.org');
    const [item] = (await s.list()).items;
    const a = await s.call('POST', `/v1/grandprix/new-emails/${item.id}/add`, {}, { token: s.session });
    expect(a.body.mode).toBe('look');
    expect(a.body.shape).toMatchObject({ found: true, token: true, emailFields: [{ name: 'Household[email]', empty: false }, { name: 'Household[email#]', empty: true }] });
    expect(JSON.stringify(a.body)).not.toMatch(/madqf|Sarah|207-555/);
    expect(s.ttt.calls.some((c) => c.method === 'POST' && c.path.startsWith('/household'))).toBe(false);
    expect((await s.list()).items).toHaveLength(1);
  });

  it('on: adds it in the empty field, keeps every other field, confirms, deletes the item', async () => {
    const s = await setup({ env: { TWOTIMTWO_WRITES: 'on' } });
    await s.signUpWith('Madison', 'Quillfeather', 'newdad@example.org');
    const [item] = (await s.list()).items;
    const a = await s.call('POST', `/v1/grandprix/new-emails/${item.id}/add`, {}, { token: s.session });
    expect(a.body).toMatchObject({ mode: 'on', outcome: 'added' });
    expect(a.body.warn).toBeUndefined();
    expect(s.ttt.h).toMatchObject({ email: 'madqf@gmail.com', email2: 'newdad@example.org', name1: 'Sarah Quillfeather', optOut: true, notes: 'Line one\nLine two' });
    expect((await s.list()).items).toEqual([]);
  });

  it('on, during a club night: the manual way, nothing read or posted', async () => {
    const s = await setup({ env: { TWOTIMTWO_WRITES: 'on' } });
    await s.signUpWith('Madison', 'Quillfeather', 'newdad@example.org');
    const [item] = (await s.list()).items;
    s.at(Date.parse('2027-01-13T23:30:00Z'));   // Wednesday 6:30 pm Eastern
    const before = s.ttt.calls.length;
    const a = await s.call('POST', `/v1/grandprix/new-emails/${item.id}/add`, {}, { token: s.session });
    expect(a.body).toMatchObject({ mode: 'manual', why: 'club-night', exact: false });
    expect(s.ttt.calls.length).toBe(before);
  });

  it('on, an answer that proves nothing: unsure, and never posted again', async () => {
    const s = await setup({ env: { TWOTIMTWO_WRITES: 'on' }, ttt: fakeTtt({ onPost: 'timeout' }) });
    await s.signUpWith('Madison', 'Quillfeather', 'newdad@example.org');
    const [item] = (await s.list()).items;
    const a = await s.call('POST', `/v1/grandprix/new-emails/${item.id}/add`, {}, { token: s.session });
    expect(a.body).toMatchObject({ mode: 'on', outcome: 'unknown', email: 'newdad@example.org' });
    expect((await s.list()).items[0].state).toBe('unsure');
    const posts = () => s.ttt.calls.filter((c) => c.method === 'POST' && c.path.startsWith('/household')).length;
    const was = posts();
    const again = await s.call('POST', `/v1/grandprix/new-emails/${item.id}/add`, {}, { token: s.session });
    expect(again.body).toMatchObject({ mode: 'manual', why: 'unsure' });
    expect(posts()).toBe(was);
  });

  it('a restart in the middle of a write leaves it unsure', async () => {
    const s = await setup();
    await s.signUpWith('Madison', 'Quillfeather', 'newdad@example.org');
    const d = await s.core.gpEmails.load();
    d.items[0].state = 'writing';
    await s.core.gpEmails.save();
    s.core.gpEmails.data = null; s.core.gpEmails.loading = null;
    expect((await s.list()).items[0]).toMatchObject({ state: 'unsure', error: 'interrupted' });
  });
});

describe('the write against a stand-in TwoTimTwo', () => {
  const w = { householdId: '555', email: 'NewDad@example.org', onFile: ['madqf@gmail.com'] };

  it('posts the form token and every other field back as read, then confirms by reading again', async () => {
    const t = fakeTtt();
    expect(await addHouseholdEmail(t.client, w)).toEqual({ outcome: 'added' });
    const post = t.calls.find((c) => c.method === 'POST' && c.path === '/household/update/555');
    const f = new URLSearchParams(post.body);
    expect(f.get('YII_CSRF_TOKEN')).toBe('tok-1');
    expect(f.get('Household[email]')).toBe('madqf@gmail.com');
    expect(f.get('Household[email2]')).toBe('newdad@example.org');
    expect(f.get('Household[phn1]')).toBe('207-555-0101');
    expect(f.get('Household[email_opt_out]')).toBe('1');
    expect(f.get('Household[state]')).toBe('ME');
    expect(f.get('Household[notes]')).toBe('Line one\nLine two');
    expect(f.get('Household[disabled_thing]')).toBeNull();
    expect(f.get('yt0')).toBe('Save');
    // Read, post, follow, read back.
    expect(t.calls.filter((c) => c.path.startsWith('/household/update/555')).map((c) => c.method)).toEqual(['GET', 'POST', 'GET']);
  });

  it('never overwrites: both email fields full is refused, nothing posted', async () => {
    const t = fakeTtt({ email2: 'mom@example.org' });
    expect(await addHouseholdEmail(t.client, { ...w, onFile: ['madqf@gmail.com', 'mom@example.org'] })).toEqual({ outcome: 'refused', error: 'no-room' });
    expect(t.calls.some((c) => c.method === 'POST' && c.path.startsWith('/household'))).toBe(false);
  });

  it('already there: nothing posted', async () => {
    const t = fakeTtt({ email2: 'newdad@example.org' });
    expect(await addHouseholdEmail(t.client, w)).toEqual({ outcome: 'already' });
    expect(t.calls.some((c) => c.method === 'POST' && c.path.startsWith('/household'))).toBe(false);
  });

  it('a form whose emails are not the family on file is refused (the wrong guardian)', async () => {
    const t = fakeTtt({ email: 'someone@else.org' });
    expect(await addHouseholdEmail(t.client, w)).toEqual({ outcome: 'refused', error: 'not-that-family' });
  });

  it('no CSRF token: refused, nothing posted', async () => {
    const t = fakeTtt({ token: '' });
    expect(await addHouseholdEmail(t.client, w)).toEqual({ outcome: 'refused', error: 'no-token' });
    expect(t.calls.some((c) => c.method === 'POST' && c.path.startsWith('/household'))).toBe(false);
  });

  it('the form\'s own error: refused; a post the read-back does not show: unknown', async () => {
    expect(await addHouseholdEmail(fakeTtt({ onPost: 'error' }).client, w)).toEqual({ outcome: 'refused', error: 'form-error' });
    expect(await addHouseholdEmail(fakeTtt({ onPost: 'ignore' }).client, w)).toEqual({ outcome: 'unknown', error: 'not-shown' });
  });
});

describe('the pure parts', () => {
  it('the switch is off unless the deploy says look or on', () => {
    expect(writesMode({})).toBe('off');
    expect(writesMode({ TWOTIMTWO_WRITES: 'ON ' })).toBe('on');
    expect(writesMode({ TWOTIMTWO_WRITES: 'look' })).toBe('look');
    expect(writesMode({ TWOTIMTWO_WRITES: 'yes' })).toBe('off');
    expect(HOUSEHOLD_EDIT_PATH).toContain('{id}');
  });

  it('finds the ONE household by an on-file email and the child, else none', () => {
    expect(findHousehold(HH_CSV(), ['madqf@gmail.com'], 'Madison Quillfeather')).toBe('555');
    expect(findHousehold(HH_CSV(), ['madqf@gmail.com'], 'Nobody Here')).toBeNull();
    expect(findHousehold('<html>login</html>', ['madqf@gmail.com'], 'Madison Quillfeather')).toBeNull();
  });

  it('the shape answers names only, never a value', () => {
    const shape = formShape(householdForm(formHtml({ name1: 'Sarah Q', email: 'madqf@gmail.com', email2: '', optOut: false, notes: 'n' })));
    expect(JSON.stringify(shape)).not.toMatch(/Sarah|madqf|tok-1|207/);
    expect(shape.names).toContain('Household[notes]');
  });
});
