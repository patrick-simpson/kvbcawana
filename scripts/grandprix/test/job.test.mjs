// The whole job against a stand-in Worker, a stand-in Gmail and a stand-in Google: the stack
// printed once with the family-on-file sheets added, the Drive copies and rows, the family email
// asked of the Worker (which alone knows the address), the paths without secrets, and a log that
// never names anyone. Plus: the browser and Node draw the very same bytes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GP_BCC, run, parseJob, sheetKit, racersOf } from '../gp-jobs.mjs';
import { sealJob } from '../../../shared/gpPrintJob.js';
import { stackPdf, leaderSheets, coverWords, cancelSheetPdf, cancelWords } from '../../../shared/gpStack.js';
import { GP_SEASON_DEFAULT as season } from '../../../shared/grandPrix.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const kit = sheetKit();
const NOW = new Date('2027-01-10T15:00:00Z');
const ID = 'A'.repeat(22);
const JOB = '0123456789abcdef';
const SECRETS = /Zebulon|Racewell|Oliver|Quillfeather|madqf|typed@/i;

/** Seal with an existing key (the Worker's own sealing of the family part). */
async function sealWith(key, obj) {
  const k = await crypto.subtle.importKey('raw', Buffer.from(key, 'base64url'), 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(JSON.stringify(obj))));
  return Buffer.concat([iv, ct]).toString('base64');
}

async function printJob({ family = true } = {}) {
  const pdf = await stackPdf({ ...kit, season, racers: [{ first: 'Zebulon', last: 'Racewell', league: 'junior', pays: false, car: 12 }], sheets: family ? 2 : 1, now: NOW });
  const { wire, key } = await sealJob({ v: 1, kind: 'print', racers: [{ i: 0, first: 'Zebulon', last: 'Racewell' }], email: 'typed@example.org', pdf: Buffer.from(pdf).toString('base64') });
  const extra = family ? await sealWith(key, { racers: [{ i: 1, first: 'Oliver', last: 'Quillfeather', league: 'senior', pays: false, car: 50 }], emails: ['madqf@gmail.com'] }) : null;
  const body = { kind: 'print', signup: ID, pages: family ? 3 : 2, season, entry: { at: NOW.toISOString(), build: true, cars: [{ n: 12, league: 'junior', fee: false }, ...(family ? [{ n: 50, league: 'senior', fee: false }] : [])] }, ct: wire, extra };
  return { body, key };
}

function stand({ job }) {
  const calls = [];
  const get = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, method: init.method || 'GET', auth: init.headers?.Authorization, body: init.body ? JSON.parse(init.body) : null });
    if (u.endsWith(`/api/v1/grandprix/jobs/${JOB}`)) return Response.json(job);
    if (u.endsWith('/mail')) return Response.json({ mailed: 'sent', to: ['mad···@gmail.com'] });
    if (u.endsWith('/done')) return Response.json({ ok: true });
    throw new Error(`unexpected ${u}`);
  };
  return { calls, get };
}

function fakeGoogle(rows = [['Car #']]) {
  const g = { saved: [], writes: [], appends: [], batches: [] };
  g.client = {
    findMine: async (v) => (v.startsWith('folder') ? 'FOLDER1' : 'SHEET1'),
    create: async () => { throw new Error('nothing to make'); },
    tabs: async () => [{ sheetId: 0, title: 'Racers' }],
    values: async () => rows,
    write: async (_s, data) => { g.writes.push(...data); },
    append: async (_s, _r, values) => { g.appends.push(...values); },
    batch: async (_s, requests) => { g.batches.push(...requests); },
    savePdf: async (folder, name, bytes) => { g.saved.push({ folder, name, pages: (await kit.PDFLib.PDFDocument.load(bytes)).getPageCount() }); return { id: 'x' }; },
  };
  return g;
}

/** Run with console.log captured. */
async function quiet(fn) {
  const lines = [];
  const was = console.log;
  console.log = (s) => lines.push(String(s));
  try { return { out: await fn(), lines }; } finally { console.log = was; }
}

const ENV = { GP_JOB: '', SITE_ORIGIN: 'https://awana.example', PRINT_FETCH_TOKEN: 'machine', GMAIL_USER: 'owner@gmail.com', GMAIL_APP_PASSWORD: 'app pass', GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'cs', GOOGLE_REFRESH_TOKEN: 'rt' };

test('a new sign-up: one stack printed (cover, the typed racer, the family racer), Drive, rows; no sheet mailed to the family, the Awana mailbox blind-copied', async () => {
  const { body, key } = await printJob();
  const w = stand({ job: body });
  const google = fakeGoogle();
  const mails = [];
  const { out, lines } = await quiet(() => run({ ...ENV, GP_JOB: `${JOB}.${key}` }, { get: w.get, send: async (m) => { mails.push(m); }, google: async () => google.client, now: () => NOW }));
  assert.deepEqual(out, { print: 'sent', sheets: 2, drive: 'saved', sheet: 'saved', mail: 'none' });
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to, 'kvbcdownstairs@print.epsonconnect.com');
  assert.equal(mails[0].bcc, GP_BCC);
  assert.ok(!mails[0].message.includes(GP_BCC));
  const attached = /filename="([^"]+)"/.exec(mails[0].message)[1];
  assert.equal(attached, 'Grand Prix 2027 race sheets.pdf');
  assert.match(lines.join('\n'), /Stack: 3 pages \(the cover and 2 race sheets\)/);
  // Drive: each racer's own sheet, named by car number.
  assert.deepEqual(google.saved.map((s) => [s.folder, s.name, s.pages]), [['FOLDER1', '012 Racewell, Zebulon.pdf', 1], ['FOLDER1', '050 Quillfeather, Oliver.pdf', 1]]);
  // The headers were written (the tab was empty), the id column hidden, two rows added with both emails.
  assert.equal(google.writes[0].range, 'Racers!A1:J1');
  assert.ok(google.batches.some((r) => r.updateDimensionProperties));
  assert.deepEqual(google.appends.map((r) => [r[0], r[1], r[7], r[8], r[9]]), [[12, 'Zebulon', 'Signed up', 'typed@example.org, madqf@gmail.com', ID], [50, 'Oliver', 'Signed up', 'typed@example.org, madqf@gmail.com', ID]]);
  // The church hands the sheets out: none is mailed to the family.
  assert.ok(!w.calls.some((c) => c.url.endsWith('/mail')));
  const done = w.calls.find((c) => c.url.endsWith('/done'));
  assert.deepEqual(done.body, out);
  // The log names no one and never shows the key.
  const log = lines.join('\n');
  assert.doesNotMatch(log, SECRETS);
  assert.ok(!log.includes(key));
});

test('no secrets: the print skipped without Gmail, Drive and the sheet skipped without the service account; the job still reports and ends', async () => {
  const { body, key } = await printJob({ family: false });
  const w = stand({ job: body });
  const { out, lines } = await quiet(() => run({ GP_JOB: `${JOB}.${key}`, SITE_ORIGIN: 'https://awana.example', PRINT_FETCH_TOKEN: 'machine' }, { get: w.get, now: () => NOW }));
  assert.deepEqual(out, { print: 'skipped', sheets: 1, drive: 'none', sheet: 'none', mail: 'none' });
  assert.match(lines.join('\n'), /Drive and spreadsheet: skipped \(the Google secrets are not set\)/);
  assert.ok(w.calls.some((c) => c.url.endsWith('/done')));
});

test('a dry run: the stack to GMAIL_USER, nothing to Drive, the sheet or the family', async () => {
  const { body, key } = await printJob();
  const w = stand({ job: body });
  const google = fakeGoogle();
  const mails = [];
  const { out } = await quiet(() => run({ ...ENV, GP_JOB: `${JOB}.${key}`, DRY_RUN: 'true' }, { get: w.get, send: async (m) => { mails.push(m); }, google: async () => google.client, now: () => NOW }));
  assert.equal(mails[0].to, 'owner@gmail.com');
  assert.equal(mails[0].bcc, undefined);
  assert.equal(out.mail, 'none');
  assert.equal(google.saved.length + google.appends.length, 0);
  assert.ok(!w.calls.some((c) => c.url.endsWith('/mail')));
});

test('a stack over 41 pages (the cover and 40 racers) is never printed, and the failure is reported', async () => {
  const racers = Array.from({ length: 41 }, (_, i) => ({ first: 'Zebulon', last: `Racewell${i}`, league: 'junior', pays: false, car: i + 1 }));
  const pdf = await stackPdf({ ...kit, season, racers, now: NOW });
  const { wire, key } = await sealJob({ v: 1, kind: 'print', racers: [], email: '', pdf: Buffer.from(pdf).toString('base64') });
  const w = stand({ job: { kind: 'print', signup: ID, pages: 42, season, entry: { at: NOW.toISOString(), build: false, cars: [] }, ct: wire, extra: null } });
  const mails = [];
  await assert.rejects(quiet(() => run({ ...ENV, GOOGLE_REFRESH_TOKEN: '', GP_JOB: `${JOB}.${key}` }, { get: w.get, send: async (m) => { mails.push(m); }, now: () => NOW })), /at most 41/);
  assert.equal(mails.length, 0);
  assert.equal(w.calls.find((c) => c.url.endsWith('/done')).body.print, 'failed');
});

test('a racer a print left out: the one car with no row gets the name; one sheet printed, saved and its row written, nothing else touched', async () => {
  const key = 'k'.repeat(43);
  const cars = [{ n: 50, league: 'senior', fee: false }, { n: 1, league: 'junior', fee: false }];
  const job = { kind: 'missing', signup: ID, pages: 2, season, entry: { at: NOW.toISOString(), build: true, cars }, ct: null, extra: await sealWith(key, { missing: { first: 'Oliver', last: 'Quillfeather' }, emails: ['madqf@gmail.com'] }) };
  const have = [50, 'Zebulon', 'Racewell', 'Senior', 'No', 'Yes', 'x', 'Signed up', '', ID];
  const go = async (rows) => {
    const w = stand({ job });
    const google = fakeGoogle(rows);
    const mails = [];
    const r = await quiet(() => run({ ...ENV, GP_JOB: `${JOB}.${key}` }, { get: w.get, send: async (m) => { mails.push(m); }, google: async () => google.client, now: () => NOW }));
    return { w, google, mails, ...r };
  };
  const a = await go([[], have]);
  assert.deepEqual(a.out, { print: 'sent', drive: 'saved', sheet: 'saved', mail: 'none' });
  assert.equal(a.mails.length, 1);
  assert.deepEqual(a.google.saved.map((s) => [s.name, s.pages]), [['001 Quillfeather, Oliver.pdf', 1]]);
  assert.deepEqual(a.google.appends.map((r) => [r[0], r[1], r[2], r[3], r[5], r[7], r[8], r[9]]), [[1, 'Oliver', 'Quillfeather', 'Junior', 'Yes', 'Signed up', 'madqf@gmail.com', ID]]);
  assert.ok(!a.google.writes.some((x) => /A2:J2/.test(x.range)));
  assert.deepEqual(a.w.calls.find((c) => c.url.endsWith('/done')).body, a.out);
  assert.doesNotMatch(a.lines.join('\n'), SECRETS);
  // Both cars with a row already, or neither: nothing prints.
  for (const rows of [[[], have, [1, 'Oliver', 'Quillfeather', 'Junior', 'No', 'Yes', 'x', 'Signed up', '', ID]], [[]]]) {
    const b = await go(rows);
    assert.equal(b.mails.length, 0);
    assert.equal(b.google.appends.length, 0);
    assert.equal(b.out.print, 'none');
  }
});

test('a change that added racers: one stack, the cover and only the new cars\' sheets; a racer with no name is left out and reported', async () => {
  const cars = [{ n: 12, league: 'junior', fee: false }, { n: 13, league: 'junior', fee: false }, { n: 50, league: 'senior', fee: false }, { n: 51, league: 'senior', fee: false }];
  const { wire, key } = await sealJob({ v: 1, kind: 'update', email: 'typed@example.org', racers: [{ i: 0, prev: 12, first: 'Zebulon', last: 'Racewell' }, { i: 1, prev: null, first: 'Jo', last: 'Racewell' }, { i: 2, prev: null, sib: true }, { i: 3, prev: null, sib: true }] });
  const extra = await sealWith(key, { racers: [{ i: 2, first: 'Oliver', last: 'Quillfeather', league: 'senior', pays: false, car: 50 }], emails: ['madqf@gmail.com'] });
  const go = async (printCars, send) => {
    const w = stand({ job: { kind: 'update', signup: ID, pages: 0, season, entry: { at: NOW.toISOString(), build: true, cars }, ct: wire, extra, ...(printCars ? { printCars } : {}) } });
    const google = fakeGoogle([[], [12, 'Zebulon', 'Racewell', 'Junior', 'No', 'Yes', 'x', 'Signed up', '', ID]]);
    const mails = [];
    const r = await quiet(() => run({ ...ENV, GP_JOB: `${JOB}.${key}` }, { get: w.get, send: send || (async (m) => { mails.push(m); }), google: async () => google.client, now: () => NOW }));
    return { w, google, mails, ...r };
  };
  const a = await go([1, 2, 3]);
  assert.deepEqual(a.out, { print: 'sent', noSheet: [3], drive: 'saved', sheet: 'saved', mail: 'none' });
  assert.deepEqual(a.w.calls.find((c) => c.url.endsWith('/done')).body, a.out);
  assert.equal(a.mails.length, 1);
  assert.equal(a.mails[0].to, 'kvbcdownstairs@print.epsonconnect.com');
  assert.equal(a.mails[0].bcc, GP_BCC);
  // The PDF as it was mailed: the cover, Jo's sheet and Oliver's; not Zebulon's, printed before.
  const pdf = Buffer.from(/JVBERi0[A-Za-z0-9+/=\r\n]+/.exec(a.mails[0].message)[0], 'base64');
  assert.equal((await kit.PDFLib.PDFDocument.load(pdf)).getPageCount(), 3);
  const want = await stackPdf({ ...kit, season, racers: [{ first: 'Jo', last: 'Racewell', league: 'junior', pays: false, car: 13 }, { first: 'Oliver', last: 'Quillfeather', league: 'senior', pays: false, car: 50 }], sheets: 2, now: NOW });
  assert.equal(Buffer.compare(pdf, Buffer.from(want)), 0);
  // Their Drive copies, and their rows as "Signed up".
  assert.deepEqual(a.google.saved.map((x) => x.name), ['013 Racewell, Jo.pdf', '050 Quillfeather, Oliver.pdf']);
  assert.deepEqual(a.google.appends.map((r) => [r[0], r[1], r[7]]), [[13, 'Jo', 'Signed up'], [50, 'Oliver', 'Signed up']]);
  assert.match(a.lines.join('\n'), /1 of the 3 racers added have no name/);
  assert.doesNotMatch(a.lines.join('\n'), SECRETS);
  // Nobody the Worker says to print, or nobody with a name: nothing is mailed.
  const b = await go(null);
  assert.equal(b.mails.length, 0);
  assert.deepEqual([b.out.print, b.out.noSheet], ['none', undefined]);
  const c = await go([3]);
  assert.equal(c.mails.length, 0);
  assert.deepEqual([c.out.print, c.out.noSheet], ['none', [3]]);
  // A print Gmail did not take is reported failed, never tried again; the rows still go in.
  let tries = 0;
  const d = await go([1], async () => { tries += 1; throw new Error('smtp'); });
  assert.equal(tries, 1);
  assert.deepEqual([d.out.print, d.out.noSheet, d.out.sheet], ['failed', [], 'saved']);
});

test('a tapped racer who changed league: the name comes from their row, and the new sheet prints', async () => {
  const cars = [{ n: 12, league: 'junior', fee: false }, { n: 13, league: 'junior', fee: false }];
  const { wire, key } = await sealJob({ v: 1, kind: 'update', email: '', racers: [{ i: 0, prev: 12, first: 'Zebulon', last: 'Racewell' }, { i: 1, prev: 50, sib: true }] });
  const go = async (env = {}, broken = false) => {
    const w = stand({ job: { kind: 'update', signup: ID, pages: 0, season, entry: { at: NOW.toISOString(), build: true, cars }, ct: wire, extra: null, printCars: [1] } });
    const google = fakeGoogle([[], [50, 'Not', 'Mine', 'Senior', 'No', 'Yes', 'x', 'Signed up', '', 'B'.repeat(22)], [12, 'Zebulon', 'Racewell', 'Junior', 'No', 'Yes', 'x', 'Signed up', '', ID], [50, 'Oliver', 'Quillfeather', 'Senior', 'No', 'Yes', 'x', 'Signed up', '', ID]]);
    if (broken) google.client.values = async () => { throw new Error('Sheets read: 503'); };
    const mails = [];
    const r = await quiet(() => run({ ...ENV, ...env, GP_JOB: `${JOB}.${key}` }, { get: w.get, send: async (m) => { mails.push(m); }, google: async () => google.client, now: () => NOW }));
    return { google, mails, ...r };
  };
  const a = await go();
  assert.deepEqual(a.out, { print: 'sent', noSheet: [], drive: 'saved', sheet: 'saved', mail: 'none' });
  assert.equal(a.mails.length, 1);
  const pdf = Buffer.from(/JVBERi0[A-Za-z0-9+/=\r\n]+/.exec(a.mails[0].message)[0], 'base64');
  const want = await stackPdf({ ...kit, season, racers: [{ first: 'Oliver', last: 'Quillfeather', league: 'junior', pays: false, car: 13 }], sheets: 1, now: NOW });
  assert.equal(Buffer.compare(pdf, Buffer.from(want)), 0);
  assert.deepEqual(a.google.appends.map((r) => [r[0], r[1], r[7]]), [[13, 'Oliver', 'Changed']]);
  assert.doesNotMatch(a.lines.join('\n'), SECRETS);
  // The rows out of reach, or no Google secrets: no name, so nothing prints and the job says so.
  for (const x of [await go({}, true), await go({ GOOGLE_REFRESH_TOKEN: '' })]) {
    assert.equal(x.mails.length, 0);
    assert.deepEqual([x.out.print, x.out.noSheet], ['none', [1]]);
  }
});

test('a page of before gives the number before by place: the Worker knows better, and no sheet has another child\'s name', async () => {
  // Zebulon #1 taken off and Oliver (tapped) moved from #2 to #50 in one save: the page says #50 was #1.
  const { wire, key } = await sealJob({ v: 1, kind: 'update', email: '', racers: [{ i: 0, prev: 1, sib: true }] });
  const w = stand({ job: { kind: 'update', signup: ID, pages: 0, season, entry: { at: NOW.toISOString(), build: true, cars: [{ n: 50, league: 'senior', fee: false, from: [2] }] }, ct: wire, extra: null, printCars: [0] } });
  const google = fakeGoogle([[], [1, 'Zebulon', 'Racewell', 'Junior', 'No', 'Yes', 'x', 'Signed up', '', ID], [2, 'Oliver', 'Quillfeather', 'Junior', 'No', 'Yes', 'x', 'Signed up', '', ID]]);
  const mails = [];
  const a = await quiet(() => run({ ...ENV, GP_JOB: `${JOB}.${key}` }, { get: w.get, send: async (m) => { mails.push(m); }, google: async () => google.client, now: () => NOW }));
  assert.deepEqual([a.out.print, a.out.noSheet, mails.length], ['sent', [], 1]);
  const want = await stackPdf({ ...kit, season, racers: [{ first: 'Oliver', last: 'Quillfeather', league: 'senior', pays: false, car: 50 }], sheets: 1, now: NOW });
  assert.equal(Buffer.compare(Buffer.from(/JVBERi0[A-Za-z0-9+/=\r\n]+/.exec(mails[0].message)[0], 'base64'), Buffer.from(want)), 0);
  assert.deepEqual(google.saved.map((x) => x.name), ['050 Quillfeather, Oliver.pdf']);
  assert.deepEqual(google.appends.map((r) => [r[0], r[1], r[7]]), [[50, 'Oliver', 'Changed']]);
});

test('a first stack with a racer it has no name for: the job says whose sheet is missing', async () => {
  const { body, key } = await printJob({ family: false });
  body.entry.cars.push({ n: 50, league: 'senior', fee: false });
  const w = stand({ job: body });
  const r = await quiet(() => run({ ...ENV, GP_JOB: `${JOB}.${key}` }, { get: w.get, send: async () => {}, google: async () => fakeGoogle().client, now: () => NOW }));
  assert.deepEqual([r.out.print, r.out.sheets, r.out.noSheet], ['sent', 1, [1]]);
});

test('a first stack a leader printed part of: only the others print, drawn here; every row and Drive copy is written', async () => {
  const { body, key } = await printJob();
  const go = async (printCars, more = {}) => {
    const w = stand({ job: { ...body, ...more, printCars } });
    const google = fakeGoogle();
    const mails = [];
    const r = await quiet(() => run({ ...ENV, GP_JOB: `${JOB}.${key}` }, { get: w.get, send: async (m) => { mails.push(m); }, google: async () => google.client, now: () => NOW }));
    assert.deepEqual(w.calls.find((c) => c.url.endsWith('/done')).body, r.out);
    assert.doesNotMatch(r.lines.join('\n'), SECRETS);
    return { google, mails, ...r };
  };
  const zebulon = { first: 'Zebulon', last: 'Racewell', league: 'junior', pays: false, car: 12 };
  const oliver = { first: 'Oliver', last: 'Quillfeather', league: 'senior', pays: false, car: 50 };
  for (const [printCars, who] of [[[1], oliver], [[0], zebulon]]) {
    const a = await go(printCars);
    assert.deepEqual(a.out, { print: 'sent', noSheet: [], drive: 'saved', sheet: 'saved', mail: 'none' });
    assert.equal(a.mails.length, 1);
    const want = await stackPdf({ ...kit, season, racers: [who], sheets: 1, now: NOW });
    assert.equal(Buffer.compare(Buffer.from(/JVBERi0[A-Za-z0-9+/=\r\n]+/.exec(a.mails[0].message)[0], 'base64'), Buffer.from(want)), 0);
    assert.deepEqual(a.google.appends.map((r) => [r[0], r[1], r[7]]), [[12, 'Zebulon', 'Signed up'], [50, 'Oliver', 'Signed up']]);
    assert.equal(a.google.saved.length, 2);
  }
  // All of them printed already: no paper at all, the rows and copies the same.
  const b = await go([]);
  assert.deepEqual(b.out, { print: 'none', drive: 'saved', sheet: 'saved', mail: 'none' });
  assert.equal(b.mails.length, 0);
  assert.deepEqual([b.google.appends.length, b.google.saved.length], [2, 2]);
  // One left to print with no name here: no paper, and the job says whose is missing.
  const c = await go([1], { extra: null });
  assert.deepEqual([c.out.print, c.out.noSheet, c.mails.length, c.google.appends.length], ['none', [1], 0, 1]);
});

test('a tapped racer who never got a row, and the TBD row of a typed racer taken off: no sheet with the other child\'s name', async () => {
  const { wire, key } = await sealJob({ v: 1, kind: 'update', email: '', racers: [{ i: 0, prev: null, kept: true, sib: true }] });
  const go = async (car) => {
    const w = stand({ job: { kind: 'update', signup: ID, pages: 0, season, entry: { at: NOW.toISOString(), build: true, cars: [{ league: 'junior', fee: false, from: [null], ...car }] }, ct: wire, extra: null, printCars: [0] } });
    const google = fakeGoogle([[], ['TBD', 'Zebulon', 'Racewell', 'Senior', 'No', 'Yes', 'x', 'Signed up', '', ID]]);
    const mails = [];
    const r = await quiet(() => run({ ...ENV, GP_JOB: `${JOB}.${key}` }, { get: w.get, send: async (m) => { mails.push(m); }, google: async () => google.client, now: () => NOW }));
    return { google, mails, ...r };
  };
  for (const n of [null, 13]) {
    const a = await go({ n });
    assert.deepEqual([a.out.print, a.out.noSheet, a.mails.length], ['none', [0], 0]);
    assert.equal(a.google.appends.length + a.google.saved.length, 0);
    assert.ok(!a.google.writes.some((x) => /A2:J2/.test(x.range)));   // the row is left as it is
  }
  // The Worker knows nobody else ever was without a number: the row is theirs.
  const b = await go({ n: 13, only: true });
  assert.deepEqual([b.out.print, b.out.noSheet, b.google.saved.map((x) => x.name)], ['sent', [], ['013 Racewell, Zebulon.pdf']]);
});

test('the workflow keeps every waiting job, one running at a time: a waiting print is never cancelled by the next', () => {
  const yml = fs.readFileSync(path.resolve(HERE, '../../../.github/workflows/grandprix-jobs.yml'), 'utf8').replace(/\r\n/g, '\n');
  assert.match(yml, /\nconcurrency:\n  group: grandprix-jobs\n  queue: max\n/);
});

test('a cancel: no key, no print, the rows struck through', async () => {
  const w = stand({ job: { kind: 'cancel', signup: ID, pages: 0, season, entry: { cars: [{ n: 12, league: 'junior' }] }, ct: null, extra: null } });
  const google = fakeGoogle([[], [12, 'Zebulon', 'Racewell', 'Junior', 'No', 'Yes', 'x', 'Signed up', 'a@b.co', ID]]);
  const mails = [];
  const { out } = await quiet(() => run({ ...ENV, GP_JOB: JOB }, { get: w.get, send: async (m) => { mails.push(m); }, google: async () => google.client, now: () => NOW }));
  assert.equal(mails.length, 0);
  assert.equal(out.print, 'none');
  assert.deepEqual(google.writes.find((x) => x.range === 'Racers!A2:J2').values[0].slice(7, 8), ['Cancelled']);
  assert.ok(google.batches.some((r) => r.repeatCell?.cell.userEnteredFormat.textFormat.strikethrough === true && r.repeatCell.range.startRowIndex === 1));
});

test('a "This wasn\'t me" cancel: ONE page, CANCEL CAR in big letters, to the Epson, no name; the rows struck through too', async () => {
  const cars = [{ n: 12, league: 'junior' }, { n: 57, league: 'senior' }];
  const w = stand({ job: { kind: 'cancel', notMe: true, signup: ID, pages: 0, season, entry: { cars }, ct: null, extra: null } });
  const google = fakeGoogle([[], [12, 'Zebulon', 'Racewell', 'Junior', 'No', 'Yes', 'x', 'Signed up', 'a@b.co', ID]]);
  const mails = [];
  const { out } = await quiet(() => run({ ...ENV, GP_JOB: JOB }, { get: w.get, send: async (m) => { mails.push(m); }, google: async () => google.client, now: () => NOW }));
  assert.equal(out.print, 'sent');
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to, 'kvbcdownstairs@print.epsonconnect.com');
  const done = w.calls.find((c) => c.url.endsWith('/done'));
  assert.equal(done.body.print, 'sent');
  assert.deepEqual(google.writes.find((x) => x.range === 'Racers!A2:J2').values[0].slice(7, 8), ['Cancelled']);
  // The page itself: one page, the car lines big, no name anywhere.
  const trace = [];
  const pdf = await cancelSheetPdf({ ...kit, season, cars, now: NOW, trace });
  const doc = await kit.PDFLib.PDFDocument.load(pdf);
  assert.equal(doc.getPageCount(), 1);
  assert.ok(trace.some((t) => t.text === 'CANCEL CAR #12' && t.size >= 60));
  assert.ok(trace.some((t) => t.text === 'CANCEL CAR #57'));
  assert.ok(!SECRETS.test(trace.map((t) => t.text || '').join(' ')));
  // Forty cars still fit on the page, inside its frame.
  const many = Array.from({ length: 40 }, (_, i) => ({ n: i + 100, league: 'adult' }));
  const t40 = [];
  await cancelSheetPdf({ ...kit, season, cars: many, now: NOW, trace: t40 });
  for (const t of t40.filter((x) => x.text)) assert.ok(t.x >= 24 && t.x + t.width <= 612 - 24, `${t.text} inside the page`);
  assert.deepEqual(cancelWords({ cars: [{ n: null, league: 'adult' }], season, now: NOW }).cars, [{ big: 'CANCEL A CAR', small: 'Adult league, number not given yet' }]);
});

test('the job input: an id and a key, or a cancel id alone', () => {
  assert.deepEqual(parseJob(`${JOB}.${'k'.repeat(43)}`), { id: JOB, key: 'k'.repeat(43) });
  assert.deepEqual(parseJob(JOB), { id: JOB, key: '' });
  assert.throws(() => parseJob('nope'));
  assert.deepEqual(racersOf({ kind: 'update', entry: { cars: [{ n: 5, league: 'junior', fee: false }] } }, { racers: [{ i: 0, sib: true, prev: 4 }] }, null), [{ car: 5, prev: 4, league: 'junior', pays: false }]);
});

test('the cover names no child, says where the stack goes, when, and how many sheets', async () => {
  const w = coverWords({ now: NOW, sheets: 3 });
  assert.equal(w.headline, 'PLEASE PUT THIS STACK ON THE DESK IN THE CHILDREN’S MINISTRY OFFICE');
  assert.equal(w.thanks, 'Grand Prix race sheets for the leaders. Thank you!');
  assert.equal(w.printed, 'Printed Sun, Jan 10, 2027 at 10:00 AM');
  assert.equal(w.count, '3 race sheets after this cover');
  const trace = [];
  const pdf = await stackPdf({ ...kit, season, racers: [{ first: 'Zebulon', last: 'Racewell', league: 'junior', pays: false, car: 12 }], sheets: 3, now: NOW, trace });
  const cover = trace.filter((t) => t.text).map((t) => t.text);
  assert.ok(!cover.some((s) => /Zebulon|Racewell/.test(s)));
  assert.ok(cover.includes(w.printed) && cover.includes(w.count));
  assert.ok(trace.find((t) => t.headlineSize).headlineSize >= 48);   // HUGE
  assert.equal((await kit.PDFLib.PDFDocument.load(pdf)).getPageCount(), 2);
});

test('Node and the browser draw the same bytes: the page\'s files loaded as a <script> would, and as the job loads them', async () => {
  const dir = path.resolve(HERE, '../../../site/grandprix/sheet');
  // As a <script> tag runs them: no module, no exports, `this` the window (the UMD's browser branch).
  const win = { console };
  win.window = win; win.self = win;
  // A script's top-level `var` (qrcode.js's `qrcode`) becomes a property of the window.
  for (const f of ['pdf-lib.min.js', 'fontkit.umd.min.js', 'qrcode.js']) {
    new Function('window', 'self', 'globalThis', `${fs.readFileSync(path.join(dir, f), 'utf8')}
;if (typeof qrcode !== 'undefined') window.qrcode = qrcode;`).call(win, win, win, win);
  }
  const browser = { PDFLib: win.PDFLib, fontkit: win.fontkit, qrcode: win.qrcode, fonts: kit.fonts };
  assert.ok(browser.PDFLib && browser.fontkit && browser.qrcode);
  const racers = [{ first: 'Zebulon', last: 'Racewell', league: 'junior', pays: false, car: 12 }, { first: 'Pat', last: 'Racewell', league: 'adult', pays: true, car: null }];
  const now = NOW;
  const a = await stackPdf({ ...browser, season, racers, sheets: 2, now });
  const b = await stackPdf({ ...kit, season, racers, sheets: 2, now: NOW });
  assert.equal(Buffer.compare(Buffer.from(a), Buffer.from(b)), 0);
  const c = await leaderSheets({ ...browser, season, racers: [racers[0]], now });
  const d = await leaderSheets({ ...kit, season, racers: [racers[0]], now: NOW });
  assert.equal(Buffer.compare(Buffer.from(c), Buffer.from(d)), 0);
});

test('a purge job: no key, no print; the season\'s Drive copies trashed as the owner; without the secrets nothing, said once', async () => {
  const job = { kind: 'purge', signup: null, pages: 0, season, entry: { season: '2027' }, ct: null, extra: null };
  const trashed = [];
  const google = {
    allMine: async (v) => (v === 'pdf-2027' ? ['p1', 'p2'] : []),
    findMine: async (v) => ({ 'folder-2027': 'fo', 'sheet-2027': 'sh' })[v] || null,
    trash: async (id) => { trashed.push(id); },
  };
  const w = stand({ job });
  const mails = [];
  const { out, lines } = await quiet(() => run({ ...ENV, GP_JOB: JOB }, { get: w.get, send: async (m) => { mails.push(m); }, google: async () => google, now: () => NOW }));
  assert.deepEqual(out, { print: 'none', drive: 'deleted', sheet: 'none', mail: 'none' });
  assert.deepEqual(trashed, ['p1', 'p2', 'fo', 'sh']);
  assert.equal(mails.length, 0);
  assert.equal(w.calls.find((c) => c.url.endsWith('/done')).body.drive, 'deleted');
  assert.match(lines.join('\n'), /Drive purge for 2027: 2 race sheet\(s\), the folder and the spreadsheet moved to the trash/);
  const bare = stand({ job });
  const r = await quiet(() => run({ GP_JOB: JOB, SITE_ORIGIN: 'https://awana.example', PRINT_FETCH_TOKEN: 'machine' }, { get: bare.get, now: () => NOW }));
  assert.equal(r.out.drive, 'skipped');
  assert.match(r.lines.join('\n'), /Drive purge: nothing done \(the Google secrets are not set\)/);
  assert.equal(bare.calls.find((c) => c.url.endsWith('/done')).body.drive, 'skipped');
});
