// The Grand Prix print and sheet job (owner 2026-12-11; .github/workflows/grandprix-jobs.yml,
// started by the sync Worker: worker/src/gpjobs.js, routes.md 10.33). GP_JOB = `<id>.<key>` (a
// cancel: `<id>` alone). The job is read from the Worker with the machine token, opened with the
// key, and then, by kind:
//   print   the parent's stack (a cover and the race sheets, made in their browser) plus the
//           sheets of racers picked from the family on file (the Worker's sealed part), ONE PDF,
//           mailed to the downstairs Epson (never retried); each racer's sheet saved to Drive; one
//           row per racer in the leaders' spreadsheet. No sheet is mailed to a family: the church
//           prints them and hands them out (owner 2026-12-27). When a leader printed some of the sheets
//           from the card first, the Worker names the others (`printCars`): a stack of only those is drawn
//           here instead of the page's (none left: no paper), and every row and Drive copy is still written.
//   update  the rows follow a change ("Changed"; a removed racer "Removed", struck through), and a
//           new PDF when a racer's league, number or name changed; a racer added is "Signed up". When
//           the Worker names cars never printed (`printCars`), ONE stack: a cover and only their race
//           sheets. A name the job does not hold (a racer tapped from the family on file, kept by the change)
//           is read from their row; one with no name there either is left out and reported (`noSheet`).
//   cancel  the rows marked "Cancelled", struck through. Never deleted. No print, except a
//           "This wasn't me" cancel (`notMe`, worker/src/gpnotme.js): ONE page, CANCEL CAR #n in
//           big letters (car numbers and leagues only), mailed to the downstairs Epson.
//   leader  a leader's stack: print only.
//   missing one racer left out of a print before 2026-12-28 (worker/src/gpjobs.js repair): the
//           sign-up's one car with no row gets the name the Worker sealed; one race sheet printed,
//           saved to Drive, and its row written.
// Every print email is blind-copied to the Awana mailbox (GP_BCC, owner 2026-12-27).
// The sheets are drawn with the SAME module and files the browser uses (shared/raceSheet.js,
// shared/gpStack.js, site/grandprix/sheet/). Without the owner's Google secrets (GOOGLE_CLIENT_ID,
// GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN; google.mjs) the Drive and
// spreadsheet steps are skipped with one status line; without the Gmail secrets the print is.
// The outcome goes back to the Worker (`/done`), which deletes the job whatever happened.
//
// THE LOG: counts and statuses only, never a name, an email or the key (masked by the workflow).
//
// Env: GP_JOB, SITE_ORIGIN, PRINT_FETCH_TOKEN, DRY_RUN ('true': the stack mailed to GMAIL_USER,
// and no Drive, spreadsheet or family email), GMAIL_USER, GMAIL_APP_PASSWORD, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN.

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { ADDRESS_RE, EPSON_ADDRESS, buildMessage, recipientAllowed, sendMail } from '../handbook/smtp.mjs';
import { GP_LEADER_PAGES_MAX, GP_STACK_PAGES_MAX, appendPages, cancelSheetPdf, leaderSheets, stackPdf } from '../../shared/gpStack.js';
import { sheetFileName } from '../../shared/raceSheet.js';
import { ensureHome, googleClient, hideIdColumn, oauthCreds, purgeSeason, strikeRequest } from './google.mjs';
import { HEADERS, findRow, oldRow, planRows } from './rows.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CONFIG = JSON.parse(fs.readFileSync(path.join(HERE, 'config.json'), 'utf8'));
const SHEET_DIR = path.resolve(HERE, '../../site/grandprix/sheet');
const log = (/** @type {string} */ s) => console.log(s);
/** The Awana mailbox: a blind copy of every Grand Prix email (worker/src/gpbcc.js has the families'). */
export const GP_BCC = 'awana@kvbchurch.org';

class Fatal extends Error {}

/** The race sheet files, the very ones the page serves to browsers. */
export function sheetKit() {
  const require = createRequire(import.meta.url);
  const font = (/** @type {string} */ f) => new Uint8Array(fs.readFileSync(path.join(SHEET_DIR, f)));
  return {
    PDFLib: require(path.join(SHEET_DIR, 'pdf-lib.min.js')),
    fontkit: require(path.join(SHEET_DIR, 'fontkit.umd.min.js')),
    qrcode: require(path.join(SHEET_DIR, 'qrcode.js')),
    fonts: { regular: font('Figtree-Regular.ttf'), bold: font('Figtree-Bold.ttf'), black: font('Figtree-Black.ttf'), brush: font('CaveatBrush.ttf') },
  };
}

/** `<id>.<key>` or a cancel's `<id>`. @param {string} v */
export function parseJob(v) {
  const m = /^([a-f0-9]{16})(?:\.([A-Za-z0-9_-]{43}))?$/.exec(String(v || '').trim());
  if (!m) throw new Fatal('GP_JOB is not a job id (and key).');
  return { id: m[1], key: m[2] || '' };
}

/** Open the browser's (or the Worker's) sealing: base64 of IV + AES-256-GCM. @param {string} wire @param {string} key */
export async function openSealed(wire, key) {
  const raw = Buffer.from(String(wire || ''), 'base64');
  if (raw.length < 29) throw new Fatal('The job is empty.');
  const k = await crypto.subtle.importKey('raw', Buffer.from(key, 'base64url'), 'AES-GCM', false, ['decrypt']);
  try {
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12) }, k, raw.subarray(12))));
  } catch {
    throw new Fatal('The job could not be opened with its key.');
  }
}

/** @param {NodeJS.ProcessEnv} env */
function base(env) {
  const origin = String(env.SITE_ORIGIN || 'https://awana.kvbchurch.org').replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/?#]+$/.test(origin)) throw new Fatal('SITE_ORIGIN is not an origin.');
  return `${origin}/api/v1/grandprix/jobs`;
}

/**
 * Talk to the Worker with the machine token. @param {NodeJS.ProcessEnv} env @param {typeof fetch} get
 */
function worker(env, get) {
  const token = String(env.PRINT_FETCH_TOKEN || '');
  if (!token) throw new Fatal('PRINT_FETCH_TOKEN is needed (the HANDBOOK_TOKEN secret).');
  return async (/** @type {string} */ method, /** @type {string} */ p, /** @type {any} */ body) => {
    const res = await get(`${base(env)}${p}`, {
      method, cache: 'no-store',
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let j = null;
    try { j = await res.json(); } catch { /* none */ }
    return { status: res.status, body: j };
  };
}

/** Mail the stack to the Epson (or GMAIL_USER on a dry run). Never retried. @param {NodeJS.ProcessEnv} env @param {Uint8Array} pdf @param {string} season @param {any} send */
async function printStack(env, pdf, season, send, { name: what = 'race sheets', subject: about = 'Grand Prix race sheets' } = {}) {
  const dry = env.DRY_RUN === 'true';
  const user = String(env.GMAIL_USER || '');
  const pass = String(env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  if (!ADDRESS_RE.test(user) || !pass) { log('Print: skipped (the Gmail secrets are not set).'); return 'skipped'; }
  const to = dry ? user : EPSON_ADDRESS;
  if (!recipientAllowed(to, user)) throw new Fatal('The print address is not allowed.');
  const name = `Grand Prix ${season} ${what}.pdf`;
  const message = buildMessage({ from: user, to, subject: `${dry ? '[Dry run] ' : ''}${about}`, attachments: [{ name, bytes: pdf }] });
  try {
    await send({ user, pass, from: user, to, ...(dry ? {} : { bcc: GP_BCC }), message });
  } catch (e) {
    const why = String(/** @type {any} */ (e).message || 'smtp');
    log(/** @type {any} */ (e).afterData
      ? `::error::Gmail went quiet after the stack was sent (${why}). It may have printed; this job never tries again.`
      : `::error::Gmail did not take the stack (${why}). Nothing printed.`);
    return 'failed';
  }
  log(dry ? 'Print: dry run, the stack was emailed to GMAIL_USER.' : 'Print: sent to the downstairs Epson.');
  return 'sent';
}

/**
 * Drive and the spreadsheet for one job. @param {any} google @param {any} job @param {any} kit @param {Date} now
 * @param {{ racers: any[], emails: string[] }} who @returns {Promise<{ drive: string, sheet: string, files: Map<string, Uint8Array> }>}
 */
export async function saveToGoogle(google, job, kit, now, who, config = CONFIG) {
  const { tab } = config;
  const files = new Map();
  const home = await ensureHome(google, String(job.season?.season || ''), config);
  if (home.made.length) log(`Made the ${home.made.join(' and the ')} in Drive (first run of the season).`);
  const { folder, sheet } = home;
  const tabId = (await google.tabs(sheet)).find((/** @type {any} */ t) => t.title === tab)?.sheetId ?? null;
  if (tabId === null) throw new Fatal(`The spreadsheet has no "${tab}" tab.`);
  const all = await google.values(sheet, `${tab}!A1:J`);
  const header = all[0] || [];
  const requests = [];
  if (HEADERS.some((h, i) => String(header[i] || '') !== h)) {
    await google.write(sheet, [{ range: `${tab}!A1:J1`, values: [HEADERS] }]);
    requests.push(hideIdColumn(tabId));
  }
  const rows = all.slice(1);
  const plan = planRows({ kind: job.kind, signup: job.signup, season: job.season, entry: job.entry, racers: who.racers, emails: who.emails, rows });
  // Drive first: a row says the racer is on the list; the sheet's file is the leaders' copy.
  let drive = 'none';
  if (plan.pdfs.length) {
    drive = 'saved';
    for (const r of plan.pdfs) {
      const bytes = await leaderSheets({ ...kit, season: job.season, racers: [r], now });
      files.set(sheetFileName(r), bytes);
      try {
        await google.savePdf(folder, sheetFileName(r), bytes, String(job.season?.season || ''));
      } catch (e) {
        drive = 'failed';
        const reason = /** @type {any} */ (e).reason || '';
        log(`::warning::Drive did not take a sheet (${/** @type {any} */ (e).status || '?'}${reason ? ` ${reason}` : ''}).`);
      }
    }
  }
  await google.write(sheet, plan.updates.map((u) => ({ range: `${tab}!A${u.index + 2}:J${u.index + 2}`, values: [u.values] })));
  await google.append(sheet, `${tab}!A:J`, plan.appends);
  for (const i of plan.strike) requests.push(strikeRequest(tabId, i + 1));
  await google.batch(sheet, requests);
  log(`Spreadsheet: ${plan.appends.length} row(s) added, ${plan.updates.length} updated, ${plan.strike.length} struck through. Drive: ${plan.pdfs.length} sheet(s), ${drive}.`);
  return { drive, sheet: 'saved', files };
}

/**
 * The whole job. @param {NodeJS.ProcessEnv} env
 * @param {{ get?: typeof fetch, send?: typeof sendMail, google?: (creds: any) => Promise<any>, now?: () => Date, config?: any }} [deps]
 */
export async function run(env, deps = {}) {
  const get = deps.get || fetch;
  const now = (deps.now || (() => new Date()))();
  const { id, key } = parseJob(env.GP_JOB);
  const w = worker(env, get);
  const res = await w('GET', `/${id}`);
  if (res.status === 404) throw new Fatal('The job is gone (it ran already, or waited over an hour).');
  if (res.status !== 200 || !res.body) throw new Fatal(`Could not read the job (HTTP ${res.status}).`);
  const job = res.body;
  const out = { print: 'none', drive: 'none', sheet: 'none', mail: 'none' };
  const dry = env.DRY_RUN === 'true';
  const config = deps.config || CONFIG;
  const creds = oauthCreds(env);
  const openGoogle = () => (deps.google || ((/** @type {any} */ c) => googleClient(c, { fetchFn: get })))(creds);
  try {
    if (job.kind === 'purge') {
      out.drive = await purgeDrive(env, job, dry, deps, get);
      return out;
    }
    const kit = sheetKit();
    if (job.kind !== 'cancel' && !key) throw new Fatal('This job needs its key.');
    const mine = job.ct ? await openSealed(job.ct, key) : null;
    const fam = job.extra ? await openSealed(job.extra, key) : null;
    if (job.kind === 'missing') return await missingSheet(env, job, fam, kit, now, dry, deps, get, out);
    log(`Job: ${job.kind}${fam ? `, ${fam.racers.length} racer(s) from the family on file` : ''}.`);

    // The print.
    if (job.kind === 'leader' || (job.kind === 'print' && !job.printCars)) {
      if (!mine?.pdf) throw new Fatal('The job has no PDF.');
      const { PDFDocument } = kit.PDFLib;
      const doc = await PDFDocument.load(Buffer.from(mine.pdf, 'base64'));
      if (fam?.racers?.length) {
        for (const r of fam.racers) await appendPages(kit.PDFLib, doc, await leaderSheets({ ...kit, season: job.season, racers: [r], now }));
      }
      const pages = doc.getPageCount();
      const max = job.kind === 'leader' ? GP_LEADER_PAGES_MAX : GP_STACK_PAGES_MAX;
      if (pages < 2 || pages > max) throw new Fatal(`The stack has ${pages} pages; at most ${max} print.`);
      log(`Stack: ${pages} pages (the cover and ${pages - 1} race sheet${pages === 2 ? '' : 's'}).`);
      const cars = job.kind === 'print' && Array.isArray(job.entry?.cars) ? job.entry.cars.length : 0;
      if (pages - 1 < cars) log(`::warning::${cars - (pages - 1)} of the ${cars} racers have no race sheet in this stack. Print theirs from the Grand Prix card in /settings.`);
      if (job.kind === 'print') {
        out.sheets = pages - 1;
        const none = racersOf(job, mine, fam).map((/** @type {any} */ x, /** @type {number} */ i) => (x.first ? -1 : i)).filter((/** @type {number} */ i) => i >= 0);
        if (none.length && none.length === cars - out.sheets) out.noSheet = none;   // whose are missing
      }
      out.print = await printStack(env, await doc.save(), job.season?.season || '', deps.send || sendMail);
    }

    // A change that added cars never printed, or a first stack a leader printed part of (the Worker says which): their sheets only, once.
    if (job.kind === 'print' && job.printCars && !job.printCars.length) log('Stack: none. A leader printed every race sheet already.');
    if (['update', 'print'].includes(job.kind) && job.printCars?.length) {
      const all = racersOf(job, mine, fam);
      if (creds && !dry && job.printCars.some((/** @type {number} */ i) => !all[i]?.first)) {
        try {
          const rows = await rowsNow(await openGoogle(), job, config);
          const names = all.map((/** @type {any} */ x) => {
            const at = x.first ? -1 : findRow(rows, job.signup, x.car, x);
            const row = x.first ? undefined : rows[at >= 0 ? at : oldRow(rows, job.signup, x)];
            return row ? { first: String(row[1] || ''), last: String(row[2] || '') } : {};
          });
          names.forEach((/** @type {any} */ n, /** @type {number} */ i) => Object.assign(all[i], n));
        } catch (e) {
          log(`::warning::The names on the rows could not be read (${/** @type {any} */ (e).message || e}).`);
        }
      }
      const add = job.printCars.filter((/** @type {number} */ i) => all[i]?.first);
      out.noSheet = job.printCars.filter((/** @type {number} */ i) => !add.includes(i));
      if (out.noSheet.length) log(`::warning::${out.noSheet.length} of the ${job.printCars.length} racers ${job.kind === 'print' ? 'left to print' : 'added'} have no name here, so no race sheet. Print theirs from the Grand Prix card in /settings.`);
      if (add.length) {
        const pdf = await stackPdf({ ...kit, season: job.season, racers: add.map((/** @type {number} */ i) => all[i]), sheets: add.length, now });
        log(`Stack: the cover and ${add.length} race sheet${add.length === 1 ? '' : 's'} ${job.kind === 'print' ? 'no leader has printed' : 'added by a change'}.`);
        out.print = await printStack(env, pdf, job.season?.season || '', deps.send || sendMail);
      }
    }

    // "This wasn't me": the CANCEL CAR sheet (no names: the job holds car numbers only).
    if (job.kind === 'cancel' && job.notMe) {
      const cars = Array.isArray(job.entry?.cars) ? job.entry.cars : [];
      if (!cars.length) throw new Fatal('The cancel job has no cars.');
      const pdf = await cancelSheetPdf({ ...kit, season: job.season, cars, now });
      log(`Cancel sheet: ${cars.length} car${cars.length === 1 ? '' : 's'}.`);
      out.print = await printStack(env, pdf, job.season?.season || '', deps.send || sendMail, { name: 'cancel cars', subject: 'Grand Prix: cancel cars' });
    }

    // Drive and the spreadsheet.
    if (job.kind !== 'leader') {
      if (!creds) log('Drive and spreadsheet: skipped (the Google secrets are not set).');
      else if (dry) log('Drive and spreadsheet: skipped (dry run).');
      else {
        const racers = racersOf(job, mine, fam);
        const emails = [mine?.email, ...(fam?.emails || [])].filter(Boolean);
        try {
          const r = await saveToGoogle(await openGoogle(), job, kit, now, { racers, emails }, config);
          out.drive = r.drive;
          out.sheet = r.sheet;
        } catch (e) {
          out.sheet = 'failed';
          if (out.drive === 'none') out.drive = 'failed';
          const why = /** @type {any} */ (e).reason === 'invalid_grant' ? ' The refresh token was refused: run scripts/grandprix/google-auth.mjs again (worker/README.md).' : '';
          log(`::warning::Google did not take the rows (${/** @type {any} */ (e).message || e}).${why}`);
        }
      }
    }

    return out;
  } catch (e) {
    if (((['print', 'leader', 'missing'].includes(job.kind) && job.printCars?.length !== 0) || (job.kind === 'cancel' && job.notMe) || job.printCars?.length) && out.print === 'none') out.print = 'failed';
    throw e;
  } finally {
    const d = await w('POST', `/${id}/done`, out).catch(() => ({ status: 0 }));
    log(`Told the sync service (HTTP ${d.status}); the job is deleted there.`);
  }
}

/** The spreadsheet's rows as they are now. @param {any} google @param {any} job @param {any} config @returns {Promise<any[][]>} */
async function rowsNow(google, job, config) {
  const { sheet } = await ensureHome(google, String(job.season?.season || ''), config);
  return (await google.values(sheet, `${config.tab}!A1:J`)).slice(1);
}

/**
 * One racer a print left out (kind `missing`). Their car is the sign-up's only one with no row in
 * the spreadsheet; anything else (no row missing, or more than one) prints nothing.
 * @param {NodeJS.ProcessEnv} env @param {any} job @param {any} fam {missing: {first, last}, emails} @param {any} kit @param {Date} now
 * @param {boolean} dry @param {any} deps @param {typeof fetch} get @param {any} out
 */
async function missingSheet(env, job, fam, kit, now, dry, deps, get, out) {
  const config = deps.config || CONFIG;
  const creds = oauthCreds(env);
  const name = fam?.missing;
  if (!name?.first || !creds || dry) { log('Missing race sheet: nothing done (no name, no Google secrets, or a dry run).'); return out; }
  const google = await (deps.google || ((/** @type {any} */ c) => googleClient(c, { fetchFn: get })))(creds);
  const rows = await rowsNow(google, job, config);
  const free = (job.entry?.cars || []).filter((/** @type {any} */ c) => findRow(rows, job.signup, typeof c.n === 'number' ? c.n : null, name) < 0);
  if (free.length !== 1) { log(`::warning::Missing race sheet: ${free.length} cars of this sign-up have no row, so nothing was printed.`); return out; }
  const racer = { ...name, car: typeof free[0].n === 'number' ? free[0].n : null, league: free[0].league, pays: Boolean(free[0].fee) };
  const pdf = await stackPdf({ ...kit, season: job.season, racers: [racer], sheets: 1, now });
  log('Missing race sheet: found the car; the stack is the cover and 1 race sheet.');
  out.print = await printStack(env, pdf, job.season?.season || '', deps.send || sendMail);
  const r = await saveToGoogle(google, { ...job, kind: 'print' }, kit, now, { racers: [racer], emails: fam.emails || [] }, config);
  out.drive = r.drive;
  out.sheet = r.sheet;
  return out;
}

/**
 * The purge (kind `purge`, owner 2026-12-11): the season's Drive copies to the trash, as the owner.
 * @param {NodeJS.ProcessEnv} env @param {any} job @param {boolean} dry @param {any} deps @param {typeof fetch} get
 * @returns {Promise<'deleted' | 'skipped' | 'failed'>}
 */
async function purgeDrive(env, job, dry, deps, get) {
  const season = String(job.entry?.season || '');
  const creds = oauthCreds(env);
  if (!creds) { log('Drive purge: nothing done (the Google secrets are not set).'); return 'skipped'; }
  if (dry) { log('Drive purge: skipped (dry run).'); return 'skipped'; }
  try {
    const google = await (deps.google || ((/** @type {any} */ c) => googleClient(c, { fetchFn: get })))(creds);
    const r = await purgeSeason(google, season);
    log(`Drive purge for ${season}: ${r.pdfs} race sheet(s), ${r.folder ? 'the folder' : 'no folder'} and ${r.sheet ? 'the spreadsheet' : 'no spreadsheet'} moved to the trash.`);
    return 'deleted';
  } catch (e) {
    const why = /** @type {any} */ (e).reason === 'invalid_grant' ? ' The refresh token was refused: run scripts/grandprix/google-auth.mjs again (worker/README.md).' : '';
    log(`::warning::The Drive purge did not finish (${/** @type {any} */ (e).message || e}).${why} The sync service starts it again.`);
    return 'failed';
  }
}

/**
 * Every racer of the sign-up with what the rows need. The numbers each had before (`from`, newest first, null =
 * had none) are the Worker's when it knows them; the page's own `prev` and `kept` are the last change's only,
 * and a page of before 2026-12-28 gives them by place, not by racer. @param {any} job @param {any} mine @param {any} fam */
export function racersOf(job, mine, fam) {
  if (job.kind === 'cancel') return [];
  const cars = job.entry?.cars || [];
  const byI = new Map();
  for (const r of mine?.racers || []) byI.set(r.i, r);
  for (const r of fam?.racers || []) byI.set(r.i, { ...byI.get(r.i), ...r });
  return cars.map((/** @type {any} */ c, /** @type {number} */ i) => {
    const r = byI.get(i) || {};
    const from = Array.isArray(c.from) ? c.from : null;
    const prev = from ? from[0] : r.prev;
    return { car: typeof c.n === 'number' ? c.n : null, prev: typeof prev === 'number' ? prev : null, league: c.league, pays: Boolean(c.fee),
      ...(from ? { from } : {}), ...(c.only ? { only: true } : {}), ...((from ? from.includes(null) : r.kept) ? { kept: true } : {}), ...(typeof r.first === 'string' ? { first: r.first, last: String(r.last || '') } : {}) };
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const out = await run(process.env);
    if (out.print === 'failed') process.exitCode = 1;
  } catch (e) {
    console.log(`::error::${e instanceof Fatal ? e.message : `The job failed (${/** @type {any} */ (e).message || e}).`}`);
    process.exitCode = 1;
  }
}
