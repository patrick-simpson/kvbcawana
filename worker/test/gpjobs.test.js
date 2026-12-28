import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SyncCore } from '../src/sync.js';
import { everything, memoryStore, plainWords, signInV2 } from './helpers.js';
import { bodyCapFor } from '../src/index.js';
import { GrandPrix } from '../src/grandprix.js';
import {
  GP_FIRST_PRINT_MS, GP_JOB_LOST_MS, GP_JOBS_WORKFLOW, GP_PRINTS_PER_DAY, GP_MAIL_BODY_MAX, GP_PURGE_RETRY_MS, GP_PURGE_TRIES, GP_MAIL_SUBJECT, GP_PRINTS_PER_NET_DAY, GP_UPDATES_PER_SIGNUP_DAY, openWithKey, sealWithKey, splitName,
} from '../src/gpjobs.js';
import { GP_SEASON_DEFAULT, purgeAt } from '../../shared/grandPrix.js';
import { newSignupSecrets, tokenHash } from '../../shared/grandPrixCrypto.js';
import { gpLeaderPrint, gpPrintJob, gpUpdateJob, sealJob } from '../../shared/gpPrintJob.js';

// The Grand Prix print and sheet jobs (routes.md 10.33): the browser's sealed stack, one print per
// sign-up ever, the family-on-file racers added from the household token and sealed with the
// job's key, their email to the on-file address only, the cancel job, the leaders' status.

const PASS = 'kennebec';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHEET = path.join(ROOT, 'site', 'grandprix', 'sheet');
const require = createRequire(import.meta.url);
const kit = {
  PDFLib: require(path.join(SHEET, 'pdf-lib.min.js')),
  fontkit: require(path.join(SHEET, 'fontkit.umd.min.js')),
  qrcode: require(path.join(SHEET, 'qrcode.js')),
  fonts: Object.fromEntries([['regular', 'Figtree-Regular.ttf'], ['bold', 'Figtree-Bold.ttf'], ['black', 'Figtree-Black.ttf'], ['brush', 'CaveatBrush.ttf']].map(([k, f]) => [k, readFileSync(path.join(SHEET, f))])),
};
const MACHINE = 'machine-token-123';
const READY = { PRINT_DISPATCH_TOKEN: 'gh-token', HANDBOOK_TOKEN: MACHINE, MS_TENANT_ID: 't', MS_CLIENT_ID: 'c', MS_CLIENT_SECRET: 's' };
const START = Date.parse('2027-01-10T15:00:00Z');
const NAMES = ['Zebulon', 'Racewell', 'Oliver', 'Quillfeather', 'madqf@gmail[.]com', 'typed@example[.]org'];

async function setup({ env = READY, dispatchStatus = 204 } = {}) {
  let t = START;
  let dstatus = dispatchStatus;
  const storage = memoryStore();
  const dispatches = [];
  const mails = [];
  const fetchFn = async (url, init = {}) => {
    const u = String(url);
    if (u.startsWith('https://api.github.com/')) { dispatches.push({ url: u, body: JSON.parse(init.body) }); return new Response(null, { status: dstatus }); }
    if (u.startsWith('https://login.microsoftonline.com/')) return Response.json({ access_token: 'app-token', expires_in: 3600 });
    if (u.startsWith('https://graph.microsoft.com/v1.0/users/')) { mails.push({ url: u, body: JSON.parse(init.body) }); return new Response(null, { status: 202 }); }
    throw new Error(`unexpected fetch ${u}`);
  };
  const core = new SyncCore({ storage, fetchFn, env: { INITIAL_PASSPHRASE: PASS, ...env }, now: () => t, broadcast: () => 1, liveScreens: () => new Set() });
  const raw = async (method, p, body, headers = {}, ip = '10.0.0.1') => {
    const res = await core.handle(new Request(`https://sync.test${p}`, {
      method, headers: { 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body),
    }), ip);
    let parsed = null;
    try { parsed = await res.json(); } catch { /* none */ }
    return { status: res.status, body: parsed };
  };
  /** The page's `call` (shared/gpPrintJob.js gpCall) against this Worker. */
  const callAs = (token, ip = '10.0.0.1') => (method, p, body) => raw(method, p, body, token ? { 'X-GP-Token': token } : {}, ip);
  const machine = (method, p, body, token = MACHINE) => raw(method, p, body, { Authorization: `Bearer ${token}` });
  const session = (await signInV2(core)).body.session;
  const signUp = async (cars = [['junior', false], ['senior', false]]) => {
    const s = newSignupSecrets();
    const doc = await core.grandPrix.list(GP_SEASON_DEFAULT.season);
    const at = new Date(t).toISOString();
    doc.data.list.push({ id: s.id, tokenHash: await tokenHash(s.token), cars: cars.map(([l, fee]) => ({ n: GrandPrix.takeCar(doc.data, l), league: l, fee })), build: true, at, changedAt: at, mails: 0 });
    await doc.save();
    return s;
  };
  return { core, storage, dispatches, mails, raw, callAs, machine, session, signUp, tick: (ms) => { t += ms; }, now: () => t, setDispatch: (n) => { dstatus = n; } };
}

const record = () => [{ first: 'Zebulon', last: 'Racewell', league: 'junior', pays: false }, { sib: { v: 1, epk: 'E', iv: 'I', ct: 'C' }, mask: 'O···r', league: 'senior' }];   // as the page makes it: the sealed name, no pick
const PICKS = [undefined, 'P'.repeat(22)];
const carsOf = async (s, id) => (await s.core.grandPrix.list(GP_SEASON_DEFAULT.season)).data.list.find((e) => e.id === id).cars;
const jobOf = (d) => { const [id, key] = d.body.inputs.gp_job.split('.'); return { id, key }; };


/** Hold each send until `n` have arrived, so they run at the same time (a race test). */
function sendTogether(s, n) {
  const real = s.core.gpJobs.send.bind(s.core.gpJobs);
  let waiting = 0;
  let open;
  const gate = new Promise((r) => { open = r; });
  s.core.gpJobs.send = async (id, b) => { waiting += 1; if (waiting >= n) open(); await gate; return real(id, b); };
}

describe('the Grand Prix print job', () => {
  it('a new sign-up: the stack sealed in the browser, sent once, the key never stored, no names in plain', async () => {
    const s = await setup();
    const su = await s.signUp([['junior', false]]);
    const cars = await carsOf(s, su.id);
    const out = await gpPrintJob({ call: s.callAs(su.token), id: su.id, season: GP_SEASON_DEFAULT, kit, racers: [record()[0]], cars, email: 'typed@example.org', now: new Date(START) });
    expect(out).toBe('sent');
    expect(s.dispatches).toHaveLength(1);
    expect(s.dispatches[0].url).toContain(`/actions/workflows/${GP_JOBS_WORKFLOW}/dispatches`);
    const { id, key } = jobOf(s.dispatches[0]);
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const stored = everything(s.storage);
    expect(stored).not.toContain(key);
    expect(stored).not.toMatch(plainWords(NAMES));
    // The job reads it with the machine token only, and opens it with the key.
    expect((await s.machine('GET', `/v1/grandprix/jobs/${id}`, undefined, 'wrong')).status).toBe(401);
    const got = await s.machine('GET', `/v1/grandprix/jobs/${id}`);
    expect(got.status).toBe(200);
    expect(got.body).toMatchObject({ kind: 'print', signup: su.id, pages: 2, extra: null, entry: { build: true, cars: [{ n: 1, league: 'junior', fee: false }] } });
    const opened = await openWithKey(key, got.body.ct);
    expect(opened).toMatchObject({ v: 1, kind: 'print', email: 'typed@example.org', racers: [{ i: 0, first: 'Zebulon', last: 'Racewell' }] });
    const pdf = await kit.PDFLib.PDFDocument.load(Uint8Array.from(Buffer.from(opened.pdf, 'base64')));
    expect(pdf.getPageCount()).toBe(2);   // the cover and one race sheet
    // ONE print per sign-up, ever: a second try is refused before anything is uploaded.
    expect(await gpPrintJob({ call: s.callAs(su.token), id: su.id, season: GP_SEASON_DEFAULT, kit, racers: [record()[0]], cars })).toBe('printed');
    expect(s.dispatches).toHaveLength(1);
    // The outcome: the leaders' status (no names), the job deleted.
    expect((await s.machine('POST', `/v1/grandprix/jobs/${id}/done`, { print: 'sent', drive: 'saved', sheet: 'saved', mail: 'none' })).status).toBe(200);
    expect([...s.storage.map.keys()].some((k) => k.startsWith('gpjob:'))).toBe(false);
    const st = await s.raw('GET', '/v1/grandprix/jobs/status', undefined, { Authorization: `Bearer ${s.session}` });
    expect(st.body.ready).toBe(true);
    expect(st.body.signups[su.id]).toMatchObject({ print: 'sent', drive: 'saved', sheet: 'saved' });
    expect(JSON.stringify(st.body)).not.toMatch(plainWords(NAMES));
    expect((await s.raw('GET', '/v1/grandprix/jobs/status')).status).toBe(401);
  });

  it('two sends at once for one sign-up: one dispatch, one print mark (IP-20261216-04)', async () => {
    const s = await setup();
    const su = await s.signUp([['junior', false]]);
    const cars = await carsOf(s, su.id);
    const go = () => gpPrintJob({ call: s.callAs(su.token), id: su.id, season: GP_SEASON_DEFAULT, kit, racers: [record()[0]], cars, now: new Date(START) });
    sendTogether(s, 2);
    const outs = await Promise.all([go(), go()]);
    expect(outs).toContain('sent');
    expect(s.dispatches).toHaveLength(1);
    expect((await s.core.gpJobs.state()).prints).toBe(1);
  });

  it('two sign-ups sent at once both keep their print marks (no stale copy written over the other) (IP-20261216-04)', async () => {
    const s = await setup();
    const a = await s.signUp([['junior', false]]);
    const b = await s.signUp([['junior', false]]);
    const go = async (su) => gpPrintJob({ call: s.callAs(su.token), id: su.id, season: GP_SEASON_DEFAULT, kit, racers: [record()[0]], cars: await carsOf(s, su.id), now: new Date(START) });
    sendTogether(s, 2);
    expect(await Promise.all([go(a), go(b)])).toEqual(['sent', 'sent']);
    const st = await s.core.gpJobs.state();
    expect(Object.keys(st.printed).sort()).toEqual([a.id, b.id].sort());
    expect(st.prints).toBe(2);
  });

  it('without PRINT_DISPATCH_TOKEN nothing is sent and the browser hears "off"', async () => {
    const s = await setup({ env: { HANDBOOK_TOKEN: MACHINE } });
    const su = await s.signUp([['junior', false]]);
    const cars = await carsOf(s, su.id);
    expect(await gpPrintJob({ call: s.callAs(su.token), id: su.id, season: GP_SEASON_DEFAULT, kit, racers: [record()[0]], cars })).toBe('off');
    expect(await gpUpdateJob({ call: s.callAs(su.token), id: su.id, racers: [record()[0]], cars })).toBe('off');
    await s.core.gpJobs.cancelled(su.id, cars);
    expect(s.dispatches).toHaveLength(0);
    expect((await s.raw('GET', '/v1/grandprix/jobs/status', undefined, { Authorization: `Bearer ${s.session}` })).body.ready).toBe(false);
  });

  it('a wrong token, too many pages, too large, and the per-network day cap are refused', async () => {
    const s = await setup();
    const su = await s.signUp([['junior', false]]);
    const start = (b, token = su.token, ip) => s.callAs(token, ip)('POST', '/v1/grandprix/jobs', { signup: su.id, kind: 'print', ...b });
    expect((await start({ chars: 400, pages: 2 }, 'x'.repeat(43))).status).toBe(404);
    expect((await start({ chars: 400, pages: 42 })).body.reason).toBe('pages');   // the cover and 40 racers' sheets: 41 at most
    expect((await start({ chars: 400, pages: 1 })).body.reason).toBe('pages');
    expect((await start({ chars: 9 * 1024 * 1024, pages: 2 })).body.reason).toBe('size');
    // As many prints from one network in a day as it may sign up; the next is refused.
    for (let i = 0; i < GP_PRINTS_PER_NET_DAY; i += 1) {
      const x = await s.signUp([['junior', false]]);
      expect(await gpPrintJob({ call: s.callAs(x.token, '10.9.9.9'), id: x.id, season: GP_SEASON_DEFAULT, kit, racers: [record()[0]], cars: await carsOf(s, x.id) })).toBe('sent');
    }
    const late = await s.signUp([['junior', false]]);
    expect(await gpPrintJob({ call: s.callAs(late.token, '10.9.9.9'), id: late.id, season: GP_SEASON_DEFAULT, kit, racers: [record()[0]], cars: await carsOf(s, late.id) })).toBe('busy');
  }, 30_000);   // twenty real stacks are drawn

  it('a dispatch GitHub refuses: marked failed, and still never printed twice', async () => {
    const s = await setup({ dispatchStatus: 401 });
    const su = await s.signUp([['junior', false]]);
    const cars = await carsOf(s, su.id);
    expect(await gpPrintJob({ call: s.callAs(su.token), id: su.id, season: GP_SEASON_DEFAULT, kit, racers: [record()[0]], cars })).toBe('failed');
    const st = (await s.raw('GET', '/v1/grandprix/jobs/status', undefined, { Authorization: `Bearer ${s.session}` })).body;
    expect(st.signups[su.id].print).toBe('failed');
    expect(await gpPrintJob({ call: s.callAs(su.token), id: su.id, season: GP_SEASON_DEFAULT, kit, racers: [record()[0]], cars })).toBe('printed');
  });

  it('racers from the family on file: named from the household token, sealed with the job key, mailed to the on-file address only', async () => {
    const s = await setup();
    const su = await s.signUp([['junior', false], ['senior', false]]);
    const cars = await carsOf(s, su.id);
    const household = await s.core.gpLookup.wrapHousehold({
      s: GP_SEASON_DEFAULT.season, x: s.now() + 3600_000, e: ['madqf@gmail.com'],
      k: [{ p: 'A'.repeat(22), n: 'Zebulon Racewell' }, { p: 'P'.repeat(22), n: 'Oliver Quillfeather' }],
    });
    expect(await gpPrintJob({ call: s.callAs(su.token), id: su.id, season: GP_SEASON_DEFAULT, kit, racers: record(), cars, picks: PICKS, household, now: new Date(START) })).toBe('sent');
    const { id, key } = jobOf(s.dispatches[0]);
    expect(everything(s.storage)).not.toMatch(plainWords(NAMES));
    const got = (await s.machine('GET', `/v1/grandprix/jobs/${id}`)).body;
    expect(got.pages).toBe(3);   // the cover, Zebulon's sheet here, Oliver's added by the job
    const fam = await openWithKey(key, got.extra);
    expect(fam).toEqual({ racers: [{ i: 1, first: 'Oliver', last: 'Quillfeather', league: 'senior', pays: false, car: 50 }], emails: ['madqf@gmail.com'] });
    // The email: only to the address on file, whatever the request says; once.
    const pdf = Buffer.from(await kit.PDFLib.PDFDocument.create().then((d) => { d.addPage(); return d.save(); })).toString('base64');
    expect((await s.machine('POST', `/v1/grandprix/jobs/${id}/mail`, { key, files: [] })).body.reason).toBe('files');
    expect((await s.machine('POST', `/v1/grandprix/jobs/${id}/mail`, { key: 'k'.repeat(43), files: [pdf] })).body.reason).toBe('bad-key');
    expect((await s.machine('POST', `/v1/grandprix/jobs/${id}/mail`, { key, files: [pdf] }, 'wrong')).status).toBe(401);
    const m = await s.machine('POST', `/v1/grandprix/jobs/${id}/mail`, { key, files: [pdf], to: ['attacker@example.com'] });
    expect(m.body).toMatchObject({ mailed: 'sent' });
    expect(s.mails).toHaveLength(1);
    const msg = s.mails[0].body;
    expect(msg.saveToSentItems).toBe(false);
    expect(msg.message.subject).toBe(GP_MAIL_SUBJECT);
    expect(msg.message.toRecipients).toEqual([{ emailAddress: { address: 'madqf@gmail.com' } }]);
    expect(msg.message.bccRecipients).toEqual([{ emailAddress: { address: 'awana@kvbchurch.org' } }]);
    expect(msg.message.attachments.map((a) => a.name)).toEqual(['050 Quillfeather, Oliver.pdf']);
    expect(msg.message.body.content).toContain('Oliver Quillfeather: car #50');
    expect((await s.machine('POST', `/v1/grandprix/jobs/${id}/mail`, { key, files: [pdf] })).body.reason).toBe('mailed');
    expect(s.mails).toHaveLength(1);
    await s.machine('POST', `/v1/grandprix/jobs/${id}/done`, { print: 'sent', sheets: 2, drive: 'saved', mail: 'sent' });
    expect((await s.core.gpJobs.state()).status[su.id].short).toBeUndefined();
    expect(s.storage.map.has(`gpjob:j:${id}`)).toBe(false);   // the sealed family part goes with the job
  });

  it('a large family: every brother and sister picked gets a sheet, not only the first six', async () => {
    const s = await setup();
    const kids = Array.from({ length: 8 }, (_, i) => ({ p: String(i).repeat(22), n: `Kid${i} Quillfeather` }));
    const su = await s.signUp([['junior', false], ...kids.map(() => ['junior', false])]);
    const cars = await carsOf(s, su.id);
    const household = await s.core.gpLookup.wrapHousehold({ s: GP_SEASON_DEFAULT.season, x: s.now() + 3600_000, e: ['madqf@gmail.com'], k: kids });
    const racers = [record()[0], ...kids.map(() => record()[1])];
    expect(await gpPrintJob({ call: s.callAs(su.token), id: su.id, season: GP_SEASON_DEFAULT, kit, racers, cars, picks: [undefined, ...kids.map((k) => k.p)], household })).toBe('sent');
    const { id, key } = jobOf(s.dispatches[0]);
    const got = (await s.machine('GET', `/v1/grandprix/jobs/${id}`)).body;
    expect(got.pages).toBe(10);
    expect((await openWithKey(key, got.extra)).racers.map((r) => r.i)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('fewer race sheets than cars: the leaders\u2019 status says how many are missing', async () => {
    const s = await setup();
    const su = await s.signUp([['junior', false], ['senior', false], ['junior', false]]);
    const cars = await carsOf(s, su.id);
    expect(await gpPrintJob({ call: s.callAs(su.token), id: su.id, season: GP_SEASON_DEFAULT, kit, racers: [record()[0], record()[1], record()[1]], cars })).toBe('sent');
    const { id } = jobOf(s.dispatches[0]);
    await s.machine('POST', `/v1/grandprix/jobs/${id}/done`, { print: 'sent', sheets: 1, drive: 'saved', sheet: 'saved', mail: 'none' });
    expect((await s.core.gpJobs.state()).status[su.id]).toMatchObject({ print: 'sent', short: 2 });
  });

  it('a print from before the picks were sent: the one tapped child is sent as a `missing` job, once', async () => {
    const s = await setup();
    const su = await s.signUp([['senior', false], ['junior', false]]);
    const doc = await s.core.grandPrix.list(GP_SEASON_DEFAULT.season);
    const entry = doc.data.list[0];
    const hh = { e: ['madqf@gmail.com'], k: [{ p: 'A'.repeat(22), n: 'Zebulon Racewell' }, { p: 'P'.repeat(22), n: 'Oliver Quillfeather' }, { p: 'Q'.repeat(22), n: 'Not Tapped' }] };
    await s.core.grandPrix.reminders.onFile(entry, hh, ['P'.repeat(22)]);
    const st = await s.core.gpJobs.state();
    st.printed[su.id] = s.now(); st.status[su.id] = { print: 'sent', drive: 'saved', sheet: 'saved' };
    // Anyone opening the page starts it; twice at once is still one job.
    await Promise.all([s.raw('GET', '/v1/grandprix'), s.raw('GET', '/v1/grandprix')]);
    expect(s.dispatches).toHaveLength(1);
    const { id, key } = jobOf(s.dispatches[0]);
    const got = (await s.machine('GET', `/v1/grandprix/jobs/${id}`)).body;
    expect(got).toMatchObject({ kind: 'missing', signup: su.id, ct: null, entry: { cars: [{ n: 50 }, { n: 1 }] } });
    expect(await openWithKey(key, got.extra)).toEqual({ missing: { first: 'Oliver', last: 'Quillfeather' }, emails: ['madqf@gmail.com'] });
    expect(everything(s.storage)).not.toMatch(plainWords(NAMES));
    expect((await s.core.gpJobs.state()).status[su.id].short).toBe(1);
    await s.machine('POST', `/v1/grandprix/jobs/${id}/done`, { print: 'sent', drive: 'saved', sheet: 'saved', mail: 'none' });
    expect((await s.core.gpJobs.state()).status[su.id]).toMatchObject({ print: 'sent' });
    expect((await s.core.gpJobs.state()).status[su.id].short).toBeUndefined();
    s.core.gpJobs.repaired = false;   // the Worker started again
    await s.raw('GET', '/v1/grandprix');
    expect(s.dispatches).toHaveLength(1);
  });

  it('repair leaves alone a sign-up with nobody tapped, and one printed by the page of today', async () => {
    const s = await setup();
    const a = await s.signUp([['junior', false]]);
    (await s.core.gpJobs.state()).printed[a.id] = s.now();
    const b = await s.signUp([['junior', false], ['senior', false]]);
    await s.core.grandPrix.reminders.onFile((await s.core.grandPrix.list(GP_SEASON_DEFAULT.season)).data.list[1], { e: ['madqf@gmail.com'], k: [{ p: 'A'.repeat(22), n: 'Zebulon Racewell' }, { p: 'P'.repeat(22), n: 'Oliver Quillfeather' }] }, ['P'.repeat(22)]);
    expect(await gpPrintJob({ call: s.callAs(b.token), id: b.id, season: GP_SEASON_DEFAULT, kit, racers: record(), cars: await carsOf(s, b.id), picks: PICKS })).toBe('sent');
    await s.raw('GET', '/v1/grandprix');
    expect(s.dispatches).toHaveLength(1);
  });

  it('an expired or foreign household adds nobody', async () => {
    const s = await setup();
    const su = await s.signUp([['junior', false], ['senior', false]]);
    const cars = await carsOf(s, su.id);
    const household = await s.core.gpLookup.wrapHousehold({ s: GP_SEASON_DEFAULT.season, x: s.now() - 1, e: ['madqf@gmail.com'], k: [{ p: 'P'.repeat(22), n: 'Oliver Quillfeather' }] });
    expect(await gpPrintJob({ call: s.callAs(su.token), id: su.id, season: GP_SEASON_DEFAULT, kit, racers: record(), cars, picks: PICKS, household })).toBe('sent');
    const { id } = jobOf(s.dispatches[0]);
    expect((await s.machine('GET', `/v1/grandprix/jobs/${id}`)).body.extra).toBe(null);
    expect((await s.machine('POST', `/v1/grandprix/jobs/${id}/mail`, { key: 'k'.repeat(43), files: [] })).status).toBe(404);
  });

  it('a change sends an update job (no PDF), capped per day; a cancel sends the car numbers only', async () => {
    const s = await setup();
    const su = await s.signUp([['junior', false]]);
    const cars = await carsOf(s, su.id);
    expect(await gpUpdateJob({ call: s.callAs(su.token), id: su.id, racers: [record()[0]], cars, prev: [1], email: 'typed@example.org' })).toBe('sent');
    const { id, key } = jobOf(s.dispatches[0]);
    const got = (await s.machine('GET', `/v1/grandprix/jobs/${id}`)).body;
    expect(got.kind).toBe('update');
    expect(await openWithKey(key, got.ct)).toEqual({ v: 1, kind: 'update', racers: [{ i: 0, prev: 1, first: 'Zebulon', last: 'Racewell' }], email: 'typed@example.org' });
    for (let i = 1; i < GP_UPDATES_PER_SIGNUP_DAY; i += 1) expect(await gpUpdateJob({ call: s.callAs(su.token), id: su.id, racers: [record()[0]], cars })).toBe('sent');
    expect(await gpUpdateJob({ call: s.callAs(su.token), id: su.id, racers: [record()[0]], cars })).toBe('busy');
    s.tick(24 * 3600_000 + 1);
    // Cancel (through the sign-up's own route): the cancel job, no key, no names.
    const before = s.dispatches.length;
    expect((await s.raw('DELETE', `/v1/grandprix/signups/${su.id}`, undefined, { 'X-GP-Token': su.token })).status).toBe(200);
    expect(s.dispatches).toHaveLength(before + 1);
    const c = s.dispatches[before].body.inputs.gp_job;
    expect(c).toMatch(/^[a-f0-9]{16}$/);
    const cj = (await s.machine('GET', `/v1/grandprix/jobs/${c}`)).body;
    expect(cj).toMatchObject({ kind: 'cancel', signup: su.id, ct: null, entry: { cars: [{ n: 1, league: 'junior' }] } });
  });

  // ── a racer added later (owner 2026-12-27: "kids who register after the fact should get their sheets auto printed") ──

  const typed = (first) => ({ first, last: 'Racewell', league: 'junior', pays: false });
  /** The page's change: the PUT's own path in the Worker (grandprix.js change), then its answer's cars. */
  const change = async (s, su, racers) => {
    s.core.grandPrix.key = async () => ({ kid: 'k' });
    const shape = GrandPrix.shape;
    GrandPrix.shape = () => '';   // the sealed copies are another test's
    try {
      const r = await s.raw('PUT', `/v1/grandprix/signups/${su.id}`, { racers, build: true }, { 'X-GP-Token': su.token });
      expect(r.status).toBe(200);
      return r.body.cars;
    } finally { GrandPrix.shape = shape; }
  };
  const kept = (n, league = 'junior') => ({ car: n, league, fee: false });
  const added = (league = 'junior') => ({ car: null, league, fee: false });
  const first = async (s, su, names = ['Zebulon']) => gpPrintJob({ call: s.callAs(su.token), id: su.id, season: GP_SEASON_DEFAULT, kit, racers: names.map(typed), cars: await carsOf(s, su.id) });
  const update = async (s, su, names, extra = {}) => gpUpdateJob({ call: s.callAs(su.token), id: su.id, racers: names.map((x) => (typeof x === 'string' ? typed(x) : x)), cars: await carsOf(s, su.id), ...extra });
  const lastJob = async (s) => { const j = jobOf(s.dispatches.at(-1)); return { ...j, body: (await s.machine('GET', `/v1/grandprix/jobs/${j.id}`)).body }; };
  const done = (s, id, b) => s.machine('POST', `/v1/grandprix/jobs/${id}/done`, b);
  const card = async (s, su) => (await s.core.gpJobs.status()).signups[su.id];

  it('a racer added by a change: their car alone is printed, once; a change that adds nobody prints nothing', async () => {
    const s = await setup();
    const su = await s.signUp([['junior', false]]);
    expect(await first(s, su)).toBe('sent');
    await done(s, (await lastJob(s)).id, { print: 'sent', sheets: 1 });
    await change(s, su, [kept(1), added()]);
    // Until the update comes (the page may be closed), the leaders' card says a sheet is missing.
    expect((await card(s, su)).short).toBe(1);
    expect(await update(s, su, ['Zebulon', 'Oliver'], { prev: [1, null] })).toBe('sent');
    const j = await lastJob(s);
    expect(j.body).toMatchObject({ kind: 'update', printCars: [1], entry: { cars: [{ n: 1 }, { n: 2 }] } });
    expect(everything(s.storage)).not.toMatch(plainWords(NAMES));
    expect(await card(s, su)).toMatchObject({ print: 'sent', adding: s.now() });
    expect((await s.core.gpJobs.state()).prints).toBe(2);
    await done(s, j.id, { print: 'sent', noSheet: [], drive: 'saved', sheet: 'saved' });
    expect(await card(s, su)).toMatchObject({ print: 'sent' });
    expect((await card(s, su)).short).toBeUndefined();
    expect((await card(s, su)).adding).toBeUndefined();
    // A rename, and one racer taken off: nothing prints.
    await change(s, su, [kept(2)]);
    expect(await update(s, su, ['Oliver'], { prev: [2] })).toBe('sent');
    expect((await lastJob(s)).body.printCars).toBeUndefined();
    expect((await s.core.gpJobs.state()).prints).toBe(2);
    // A new league is a new car number, so a new sheet.
    await change(s, su, [kept(2, 'senior')]);
    expect(await update(s, su, ['Oliver'], { prev: [2] })).toBe('sent');
    expect((await lastJob(s)).body).toMatchObject({ printCars: [0], entry: { cars: [{ n: 50 }] } });
  });

  it('two updates at once, one update sent twice, and an update after its own: one print', async () => {
    const s = await setup();
    const su = await s.signUp([['junior', false]]);
    await first(s, su);
    await change(s, su, [kept(1), added()]);
    sendTogether(s, 2);
    expect(await Promise.all([update(s, su, ['Zebulon', 'Oliver']), update(s, su, ['Zebulon', 'Oliver'])])).toEqual(['sent', 'sent']);
    await update(s, su, ['Zebulon', 'Oliver']);
    const jobs = [...s.storage.map.entries()].filter(([k]) => k.startsWith('gpjob:j:')).map(([, v]) => v);
    expect(jobs.filter((x) => x.printCars)).toHaveLength(1);
    expect((await s.core.gpJobs.state()).prints).toBe(2);
    // The very same upload sent twice at once: one job started, and it still holds its print.
    await change(s, su, [kept(1), kept(2), added()]);
    const before = s.dispatches.length;
    const call = s.callAs(su.token);
    const twice = async (m, p, b) => { if (!p.endsWith('/send')) return call(m, p, b); const [a, z] = await Promise.all([call(m, p, b), call(m, p, b)]); expect([a.status, z.status].sort()).toEqual([200, 409]); return a.status === 200 ? a : z; };
    expect(await gpUpdateJob({ call: twice, id: su.id, racers: ['Zebulon', 'Oliver', 'Jo'].map(typed), cars: await carsOf(s, su.id) })).toBe('sent');
    expect(s.dispatches).toHaveLength(before + 1);
    expect((await lastJob(s)).body.printCars).toEqual([2]);
  });

  it('a print and an update racing each other: every car prints in one of them, never in both', async () => {
    // The update first: the sign-up was never printed, so it takes every car; the late stack is refused.
    const s = await setup();
    const a = await s.signUp([['junior', false]]);
    await change(s, a, [kept(1), added()]);
    expect(await update(s, a, ['Zebulon', 'Oliver'])).toBe('sent');
    expect((await lastJob(s)).body.printCars).toEqual([0, 1]);
    expect((await card(s, a)).print).toBe('sending');
    expect(await first(s, a, ['Zebulon', 'Oliver'])).toBe('printed');
    await done(s, (await lastJob(s)).id, { print: 'sent', noSheet: [] });
    expect(await card(s, a)).toMatchObject({ print: 'sent' });
    // The racer added while the first stack was on its way up: not in it, so the update prints them.
    const b = await s.signUp([['junior', false]]);
    const call = s.callAs(b.token);
    const cars = await carsOf(s, b.id);
    const slow = async (m, p, body) => { if (p.endsWith('/send')) await change(s, b, [kept(cars[0].n), added()]); return call(m, p, body); };
    expect(await gpPrintJob({ call: slow, id: b.id, season: GP_SEASON_DEFAULT, kit, racers: [typed('Zebulon')], cars })).toBe('sent');
    expect(await update(s, b, ['Zebulon', 'Oliver'])).toBe('sent');
    expect((await lastJob(s)).body.printCars).toEqual([1]);
    // Both sent at the same moment.
    const c = await s.signUp([['junior', false]]);
    sendTogether(s, 2);
    const outs = await Promise.all([first(s, c), update(s, c, ['Zebulon'])]);
    expect(outs).toContain('sent');
    const mine = [...s.storage.map.values()].filter((x) => x?.signup === c.id && x.sent);
    expect(mine.filter((x) => x.kind === 'print' || x.printCars)).toHaveLength(1);
  });

  it('names made for an older change never print: that update is refused and the newer one prints', async () => {
    const s = await setup();
    const su = await s.signUp([['junior', false], ['junior', false]]);
    await first(s, su, ['Zebulon', 'Oliver']);
    const old = await change(s, su, [kept(1), kept(2), added()]);
    await change(s, su, [kept(2), kept(3), added()]);
    const n = s.dispatches.length;
    expect(await gpUpdateJob({ call: s.callAs(su.token), id: su.id, racers: ['Zebulon', 'Oliver', 'Jo'].map(typed), cars: old })).toBe('failed');
    expect(s.dispatches).toHaveLength(n);
    expect(await update(s, su, ['Oliver', 'Jo', 'Ann'])).toBe('sent');
    expect((await lastJob(s)).body.printCars).toEqual([1, 2]);
  });

  it('a sign-up printed before the cars were kept: the cars before its first change are taken as printed', async () => {
    const s = await setup();
    const su = await s.signUp([['junior', false], ['senior', false]]);
    const st = await s.core.gpJobs.state();
    st.printed[su.id] = s.now(); st.checked[su.id] = s.now(); st.status[su.id] = { print: 'sent' };
    await change(s, su, [kept(1), kept(50, 'senior'), added()]);
    expect(await update(s, su, ['Zebulon', 'Oliver', 'Jo'])).toBe('sent');
    expect((await lastJob(s)).body.printCars).toEqual([2]);
    // Changed by the Worker of before, sent to this one: nothing is known, so nothing prints.
    const b = await s.signUp([['junior', false]]);
    st.printed[b.id] = s.now();
    expect(await update(s, b, ['Zebulon'])).toBe('sent');
    expect((await lastJob(s)).body.printCars).toBeUndefined();
  });

  it('racers with no number yet are counted by league: only the added one prints, and never twice', async () => {
    const s = await setup();
    const su = await s.signUp([['junior', false]]);
    const doc = await s.core.grandPrix.list(GP_SEASON_DEFAULT.season);
    doc.data.next.junior = 50;   // the league's numbers are used up
    doc.data.list[0].cars = [{ n: null, league: 'junior', fee: false }];
    await first(s, su);
    await change(s, su, [added(), added()]);
    expect(await update(s, su, ['Zebulon', 'Oliver'])).toBe('sent');
    const j = await lastJob(s);
    expect(j.body.printCars).toEqual([1]);
    // No name for it: it cannot be told from the printed one, so it is never printed later; the card says so.
    await done(s, j.id, { print: 'none', noSheet: [1] });
    expect((await card(s, su)).short).toBe(1);
    await update(s, su, ['Zebulon', 'Oliver']);
    expect((await lastJob(s)).body.printCars).toBeUndefined();
    // One leaves, then another comes: the new one prints.
    await change(s, su, [added()]);
    await change(s, su, [added(), added()]);
    await update(s, su, ['Zebulon', 'Jo']);
    expect((await lastJob(s)).body.printCars).toEqual([1]);
  });

  it('a racer tapped from the family on file in a change: named from the household, sealed with the job key', async () => {
    const s = await setup();
    const su = await s.signUp([['junior', false]]);
    await first(s, su);
    await change(s, su, [kept(1), added('senior')]);
    const household = await s.core.gpLookup.wrapHousehold({ s: GP_SEASON_DEFAULT.season, x: s.now() + 3600_000, e: ['madqf@gmail.com'], k: [{ p: 'A'.repeat(22), n: 'Zebulon Racewell' }, { p: 'P'.repeat(22), n: 'Oliver Quillfeather' }] });
    expect(await update(s, su, record(), { prev: [1, null], picks: PICKS, household })).toBe('sent');
    const j = await lastJob(s);
    expect(j.body.printCars).toEqual([1]);
    expect((await openWithKey(j.key, j.body.extra)).racers).toEqual([{ i: 1, first: 'Oliver', last: 'Quillfeather', league: 'senior', pays: false, car: 50 }]);
    expect(everything(s.storage)).not.toMatch(plainWords(NAMES));
  });

  it('a racer with no name is unmarked and said on the card; a failed print stays marked', async () => {
    const s = await setup();
    const su = await s.signUp([['junior', false]]);
    await first(s, su);
    await done(s, (await lastJob(s)).id, { print: 'sent', sheets: 1 });
    await change(s, su, [kept(1), added(), added('senior')]);
    await update(s, su, ['Zebulon', 'Oliver', record()[1]]);   // a page that sends no pick
    let j = await lastJob(s);
    expect(j.body.printCars).toEqual([1, 2]);
    await done(s, j.id, { print: 'sent', noSheet: [2, 0, 9] });   // only cars of this print count
    expect((await card(s, su)).short).toBe(1);
    await update(s, su, ['Zebulon', 'Oliver', 'Jo']);
    j = await lastJob(s);
    expect(j.body.printCars).toEqual([2]);
    await done(s, j.id, { print: 'failed', noSheet: [] });
    expect(await card(s, su)).toMatchObject({ print: 'sent', short: 1 });
    await update(s, su, ['Zebulon', 'Oliver', 'Jo']);
    expect((await lastJob(s)).body.printCars).toBeUndefined();
    // A start GitHub refuses is not tried again either.
    await change(s, su, [kept(1), kept(2), kept(50, 'senior'), added()]);
    s.setDispatch(502);
    expect(await update(s, su, ['Zebulon', 'Oliver', 'Jo', 'Ann'])).toBe('failed');
    s.setDispatch(204);
    expect(await card(s, su)).toMatchObject({ print: 'sent', short: 2 });
    expect((await card(s, su)).adding).toBeUndefined();
    await update(s, su, ['Zebulon', 'Oliver', 'Jo', 'Ann']);
    expect((await lastJob(s)).body.printCars).toBeUndefined();
  });

  it('past the day\u2019s prints the update still goes, without a print, and the card says how many are missing', async () => {
    const s = await setup();
    const su = await s.signUp([['junior', false]]);
    await first(s, su);
    await done(s, (await lastJob(s)).id, { print: 'sent', sheets: 1 });
    await change(s, su, [kept(1), added(), added()]);
    const st = await s.core.gpJobs.state();
    st.prints = GP_PRINTS_PER_DAY;
    expect(await update(s, su, ['Zebulon', 'Oliver', 'Jo'])).toBe('sent');
    expect((await lastJob(s)).body.printCars).toBeUndefined();
    expect(await card(s, su)).toMatchObject({ print: 'sent', short: 2 });
    // The network's own cap; then a day later the next change prints them.
    st.prints = 0;
    s.core.gpJobs.perNet = new Map([...s.core.gpJobs.perNet.keys()].map((k) => [k, Array(GP_PRINTS_PER_NET_DAY).fill(s.now())]));
    expect(await update(s, su, ['Zebulon', 'Oliver', 'Jo'])).toBe('sent');
    expect((await lastJob(s)).body.printCars).toBeUndefined();
    s.tick(24 * 3600_000 + 1);
    expect(await update(s, su, ['Zebulon', 'Oliver', 'Jo'])).toBe('sent');
    expect((await lastJob(s)).body.printCars).toEqual([1, 2]);
  });

  it('a job that never reports back: "Printing" ends, and its sheets are missing on the card, never sent again', async () => {
    const s = await setup();
    const su = await s.signUp([['junior', false], ['junior', false]]);
    await first(s, su, ['Zebulon', 'Oliver']);
    s.tick(GP_JOB_LOST_MS);
    expect(await card(s, su)).toMatchObject({ print: 'sending', adding: START });
    s.tick(1);
    expect(await card(s, su)).toMatchObject({ print: 'none', short: 2 });
    expect((await card(s, su)).adding).toBeUndefined();
    // The same for a racer added later.
    const b = await s.signUp([['junior', false]]);
    await first(s, b);
    await done(s, (await lastJob(s)).id, { print: 'sent', sheets: 1 });
    await change(s, b, [kept(3), added()]);
    await update(s, b, ['Zebulon', 'Oliver']);
    const late = await lastJob(s);
    expect(late.body.printCars).toEqual([1]);
    expect(await card(s, b)).toMatchObject({ print: 'sent', adding: s.now() });
    s.tick(GP_JOB_LOST_MS + 1);
    expect(await card(s, b)).toMatchObject({ print: 'sent', short: 1 });
    expect((await card(s, b)).adding).toBeUndefined();
    await update(s, b, ['Zebulon', 'Oliver']);
    expect((await lastJob(s)).body.printCars).toBeUndefined();
  });

  it('two updates with sheets on their way: the first to finish does not call the other one missing', async () => {
    const s = await setup();
    const su = await s.signUp([['junior', false]]);
    await first(s, su);
    await done(s, (await lastJob(s)).id, { print: 'sent', sheets: 1 });
    await change(s, su, [kept(1), added()]);
    await update(s, su, ['Zebulon', 'Oliver']);
    const a = await lastJob(s);
    s.tick(1000);
    await change(s, su, [kept(1), kept(2), added()]);
    await update(s, su, ['Zebulon', 'Oliver', 'Jo']);
    const b = await lastJob(s);
    expect([a.body.printCars, b.body.printCars]).toEqual([[1], [2]]);
    await done(s, a.id, { print: 'sent', noSheet: [] });
    expect(await card(s, su)).toMatchObject({ print: 'sent', adding: s.now() });
    expect((await card(s, su)).short).toBeUndefined();
    await done(s, b.id, { print: 'sent', noSheet: [] });
    expect((await card(s, su)).adding).toBeUndefined();
    expect((await card(s, su)).short).toBeUndefined();
  });

  it('a first stack drawn before a change took a racer off or gave a new number is refused; the change prints every car', async () => {
    const s = await setup();
    // A new league while the stack was made: the sheet says #1, the car is #50 now.
    const a = await s.signUp([['junior', false]]);
    const old = await carsOf(s, a.id);
    await change(s, a, [kept(1, 'senior')]);
    expect(await gpPrintJob({ call: s.callAs(a.token), id: a.id, season: GP_SEASON_DEFAULT, kit, racers: [typed('Zebulon')], cars: old })).toBe('failed');
    expect(s.dispatches).toHaveLength(0);
    expect(await update(s, a, ['Zebulon'], { prev: [1] })).toBe('sent');
    expect((await lastJob(s)).body).toMatchObject({ printCars: [0], entry: { cars: [{ n: 50 }] } });
    // A racer taken off while it went up: the names are one place out, for a page that sends no cars too.
    const household = await s.core.gpLookup.wrapHousehold({ s: GP_SEASON_DEFAULT.season, x: s.now() + 3600_000, e: ['madqf@gmail.com'], k: [{ p: 'P'.repeat(22), n: 'Oliver Quillfeather' }, { p: 'Q'.repeat(22), n: 'Ann Quillfeather' }] });
    for (const says of [true, false]) {
      const b = await s.signUp([['junior', false], ['senior', false], ['senior', false]]);
      const cars = await carsOf(s, b.id);
      const call = s.callAs(b.token);
      const slow = async (m, p, body) => {
        if (!p.endsWith('/send')) return call(m, p, body);
        await change(s, b, [kept(cars[0].n), kept(cars[2].n, 'senior')]);
        expect(body.cars).toEqual(cars.map((c) => c.n));
        return call(m, p, says ? body : { ...body, cars: undefined });
      };
      const n = s.dispatches.length;
      expect(await gpPrintJob({ call: slow, id: b.id, season: GP_SEASON_DEFAULT, kit, racers: [typed('Zebulon'), record()[1], record()[1]], cars, picks: [undefined, 'P'.repeat(22), 'Q'.repeat(22)], household })).toBe('failed');
      expect(s.dispatches).toHaveLength(n);
      expect(await update(s, b, ['Zebulon', record()[1]])).toBe('sent');
      expect((await lastJob(s)).body.printCars).toEqual([0, 1]);
    }
  });

  it('one racer without a number leaves and another comes in the same save: the page says who is new, and only they print', async () => {
    const s = await setup();
    const su = await s.signUp([['junior', false]]);
    const doc = await s.core.grandPrix.list(GP_SEASON_DEFAULT.season);
    doc.data.next.junior = 50; doc.data.next.senior = 100;   // both leagues' numbers are used up
    doc.data.list[0].cars = [{ n: null, league: 'junior', fee: false }];
    await first(s, su);
    await change(s, su, [{ ...added(), was: null }]);
    await update(s, su, ['Oliver']);
    expect((await lastJob(s)).body.printCars).toEqual([0]);
    // Kept, and one added: only the added one. Kept in another league: a new sheet, and the place is followed.
    await change(s, su, [{ ...added(), was: 0 }, { ...added('senior'), was: null }]);
    await update(s, su, ['Oliver', 'Jo']);
    expect((await lastJob(s)).body.printCars).toEqual([1]);
    await change(s, su, [{ ...added('senior'), was: 0 }, { ...added('senior'), was: 1 }]);
    await update(s, su, ['Oliver', 'Jo']);
    expect((await lastJob(s)).body.printCars).toEqual([0]);
    await change(s, su, [{ ...added('senior'), was: 1 }, { ...added('senior'), was: 1 }]);   // one place said twice counts once
    await update(s, su, ['Jo', 'Ann']);
    expect((await lastJob(s)).body.printCars).toEqual([1]);
  });

  it('a first stack never asked for (past the day\u2019s cap, or the page closed): after a few minutes the card says its sheets are missing', async () => {
    const s = await setup();
    const su = await s.signUp([['junior', false], ['senior', false]]);
    (await s.core.gpJobs.state()).prints = GP_PRINTS_PER_DAY;
    expect(await first(s, su, ['Zebulon', 'Oliver'])).toBe('busy');
    s.tick(GP_FIRST_PRINT_MS);
    expect(await card(s, su)).toBeUndefined();
    s.tick(1);
    expect(await card(s, su)).toEqual({ short: 2 });
    // Printing not set up: the card says that, not that sheets are missing.
    const off = await setup({ env: { HANDBOOK_TOKEN: MACHINE } });
    const x = await off.signUp([['junior', false]]);
    off.tick(GP_FIRST_PRINT_MS + 1);
    expect(await card(off, x)).toBeUndefined();
  });

  it('a job with no name for any of its racers printed nothing: the print goes back to the day', async () => {
    const s = await setup();
    const su = await s.signUp([['junior', false]]);
    await first(s, su);
    await change(s, su, [kept(1), added('senior'), added()]);
    const st = await s.core.gpJobs.state();
    const net = () => [...s.core.gpJobs.perNet.values()].flat().length;
    for (let i = 0; i < 3; i += 1) {
      await update(s, su, ['Zebulon', record()[1], record()[1]]);
      const j = await lastJob(s);
      expect(j.body.printCars).toEqual([1, 2]);
      expect([st.prints, net()]).toEqual([2, 2]);
      await done(s, j.id, { print: 'none', noSheet: [1, 2] });
      expect([st.prints, net()]).toEqual([1, 1]);
    }
    // One of them printed: that is a print.
    await update(s, su, ['Zebulon', record()[1], 'Jo']);
    await done(s, (await lastJob(s)).id, { print: 'sent', noSheet: [1] });
    expect(st.prints).toBe(2);
  });

  it("a leader's stack: signed in only, the same cover, capped per day", async () => {
    const s = await setup();
    const call = (method, p, body) => s.raw(method, p, body, { Authorization: `Bearer ${s.session}` });
    expect((await s.raw('POST', '/v1/grandprix/jobs/leader', { kind: 'leader', chars: 400, pages: 2 })).status).toBe(401);
    const racers = [{ first: 'Zebulon', last: 'Racewell', league: 'junior', pays: false, car: 12 }];
    expect(await gpLeaderPrint({ call, season: GP_SEASON_DEFAULT, kit, racers, now: new Date(START) })).toBe('sent');
    const { id, key } = jobOf(s.dispatches[0]);
    const got = (await s.machine('GET', `/v1/grandprix/jobs/${id}`)).body;
    expect(got).toMatchObject({ kind: 'leader', signup: null, pages: 2 });
    expect((await openWithKey(key, got.ct)).kind).toBe('leader');
  });

  it('the sealing round-trips between the browser and the Worker; names split; the mail cap', async () => {
    const { wire, key } = await sealJob({ a: 1 });
    expect(await openWithKey(key, wire)).toEqual({ a: 1 });
    expect(await openWithKey(key, await sealWithKey(key, { b: 2 }))).toEqual({ b: 2 });
    expect(await openWithKey('A'.repeat(43), wire)).toBe(null);
    expect(splitName('Mary Ann Quill')).toEqual({ first: 'Mary Ann', last: 'Quill' });
    expect(bodyCapFor('POST', '/v1/grandprix/jobs/0123456789abcdef/mail')).toBe(GP_MAIL_BODY_MAX);
  });

  it('"Clear this season" sends the Drive purge (the season only), once; the card hears when and that it is done', async () => {
    const s = await setup();
    await s.signUp([['junior', false]]);
    const auth = { Authorization: `Bearer ${s.session}` };
    const before = (await s.raw('GET', '/v1/grandprix/jobs/status', undefined, auth)).body.drive;
    expect(before).toEqual({ season: '2027', deleteOn: new Date(purgeAt(GP_SEASON_DEFAULT)).toISOString(), state: 'kept', deletedAt: null });
    expect((await s.raw('POST', '/v1/grandprix/clear', { season: '2027' }, auth)).status).toBe(200);
    expect(s.dispatches).toHaveLength(1);
    const id = s.dispatches[0].body.inputs.gp_job;
    expect(id).toMatch(/^[a-f0-9]{16}$/);   // no key, no names: the season is in the job
    const job = (await s.machine('GET', `/v1/grandprix/jobs/${id}`)).body;
    expect(job).toMatchObject({ kind: 'purge', signup: null, entry: { season: '2027' }, ct: null, extra: null });
    // Marked before the dispatch: the cron and the alarm do not send it again while it runs.
    await s.core.gpJobs.tick();
    expect(s.dispatches).toHaveLength(1);
    s.tick(60_000);
    await s.machine('POST', `/v1/grandprix/jobs/${id}/done`, { drive: 'deleted' });
    const after = (await s.raw('GET', '/v1/grandprix/jobs/status', undefined, auth)).body.drive;
    expect(after.state).toBe('done');
    expect(after.deletedAt).toBe(new Date(s.now()).toISOString());
    s.tick(GP_PURGE_RETRY_MS * 4);
    await s.core.gpJobs.tick();
    expect(s.dispatches).toHaveLength(1);
  });

  it('the cron purge 60 days after race day sends it too', async () => {
    const s = await setup();
    await s.signUp([['junior', false]]);
    s.tick(purgeAt(GP_SEASON_DEFAULT) - s.now() + 1000);
    await s.core.grandPrix.purge();
    expect(s.dispatches).toHaveLength(1);
    const job = (await s.machine('GET', `/v1/grandprix/jobs/${s.dispatches[0].body.inputs.gp_job}`)).body;
    expect(job.kind).toBe('purge');
    await s.core.grandPrix.purge();   // nothing left: no second purge
    expect(s.dispatches).toHaveLength(1);
  });

  it('a purge GitHub refuses is tried again later, a few times, then marked failed; no secrets = nothing sent', async () => {
    const s = await setup({ dispatchStatus: 502 });
    await s.signUp([['junior', false]]);
    await s.core.grandPrix.clear();
    expect(s.dispatches).toHaveLength(1);
    await s.core.gpJobs.tick();
    expect(s.dispatches).toHaveLength(1);   // not before its time
    for (let i = 1; i < GP_PURGE_TRIES; i += 1) { s.tick(GP_PURGE_RETRY_MS + 1); await s.core.gpJobs.tick(); }
    expect(s.dispatches).toHaveLength(GP_PURGE_TRIES);
    s.tick(GP_PURGE_RETRY_MS + 1);
    await s.core.gpJobs.tick();
    expect(s.dispatches).toHaveLength(GP_PURGE_TRIES);
    expect((await s.core.gpJobs.status()).drive.state).toBe('failed');
    const bare = await setup({ env: { HANDBOOK_TOKEN: MACHINE } });
    await bare.signUp([['junior', false]]);
    await bare.core.grandPrix.clear();
    expect(bare.dispatches).toHaveLength(0);
  });

  it('a purge job that failed in Drive is due again; one with no Google secrets is left as skipped', async () => {
    const s = await setup();
    await s.core.grandPrix.clear();
    const id = s.dispatches[0].body.inputs.gp_job;
    await s.machine('POST', `/v1/grandprix/jobs/${id}/done`, { drive: 'failed' });
    expect((await s.core.gpJobs.status()).drive.state).toBe('due');
    s.tick(GP_PURGE_RETRY_MS + 1);
    await s.core.gpJobs.tick();
    expect(s.dispatches).toHaveLength(2);
    await s.machine('POST', `/v1/grandprix/jobs/${s.dispatches[1].body.inputs.gp_job}/done`, { drive: 'skipped' });
    expect((await s.core.gpJobs.status()).drive.state).toBe('skipped');
  });
});

