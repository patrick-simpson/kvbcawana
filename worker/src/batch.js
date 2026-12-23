// @ts-check
// BATCH MODE (owner 2026-12-12, after TwoTimTwo asked the church to make far
// fewer requests): `TWOTIMTWO_ACCESS = "batch"` in wrangler.toml.
//
// TwoTimTwo is reached ONLY here, twice a week, through a client of this
// module's own (watcher.batchClient); every other client the Worker has is
// built with a gate that refuses every request before it is made
// (twotimtwo.js `batch-only`). The owner's plan:
//
//   TUESDAY 5 AM Eastern (catch-up until 11 PM that Tuesday, never later):
//     the church calendar; the roster export (names, allergies, share
//     balances, parents' addresses: ONE request) every other week, or before a
//     store night; the check-in page and the household export monthly; the
//     handbook sheets (the form and 3 clubs, only when the coming Wednesday is a
//     club night). About 5 to 10 requests. Owner 2026-12-12, after the
//     TwoTimTwo developer's emails: "only sniff what you need".
//   WEDNESDAY (and SUNDAY): no request, ever (NO_REQUEST_DAYS: the client's
//     gate refuses them whatever else asks). /checkin checks children in from
//     the kept copy (desk.js asks `deskPage`, `recordCheckIn`, `recordUndo`):
//     labels print as ever, the check-ins are kept here, sealed. A check-in made
//     on TwoTimTwo's own page reaches us through the Chrome extension (it
//     watches that page in the desk's browser and prints the label: no request
//     of ours) and is kept marked `ttt`, never put in a file. Check-out, Bible
//     and Brought a friend stay on our side only. A child registered since the
//     last roster is not on the list (owner's call).
//   WEDNESDAY 6:15 PM: the check-ins so far become ONE file in TwoTimTwo's
//     check-in import format (Meeting Date, First Name, Last Name, Club Name;
//     no header; /clubber/checkin_csv), MAILED to the owner, who uploads it by
//     hand (owner 2026-12-12: "Manual for a while"). No request.
//   THURSDAY 5 AM (catch-up that Thursday only): Wednesday's attendance into "not
//     here lately" (no request; a Thursday that never ran is made up by the first step
//     of the next run, `recordKeptNights`), the completed books (5 clubs), and on a store
//     night with spending the roster once more (the balances after the
//     import). Then the late file and the store's share changes are mailed to
//     the owner. The store's changes are WRITTEN to TwoTimTwo only when
//     STORE_WRITES = "on" (a deploy-only switch, off): one Special Share Awards
//     post per child who spent, never below zero (owner 2026-12-12: "We'll just
//     pop her down to zero instead of making it negative two").
//
// Every batch makes at most BATCH_REQUESTS_MAX requests (the client's gate
// counts them), ONE step per alarm turn (the free plan's CPU), on the one read
// clock (readbudget.js). A step that fails is tried again once, later; then it
// is skipped and the owner sees it in the status. Nothing is ever retried in a
// loop.
//
// WHAT RESTS (all sealed under the state key, sealState; big values in parts):
//   batch:roster    the children: id, first and last name as TwoTimTwo spells
//                   them, club, share balance (Tuesday's)
//   batch:page      the check-in page: meeting id and date, items, club ids
//   batch:families  the household export's families (names only)
//   batch:mail      each club's parents' addresses (club email; owner
//                   2026-12-12: "From Tuesday's download"), replaced weekly
//   batch:hb:<club> a handbook sheet's bytes, until Wednesday night
//   batch:night:<d> a club night's check-ins (ids, times, sent marks)
//   batch:store:<d> a store night's spending (ids and numbers)
//   batch:status    plain: times, counts and fixed error codes only
//   batch:run       plain: the run under way (its id, step, request count)
// Nothing here holds a password, a cookie or an address in the clear.

import { Doc } from './doc.js';
import { fail, json } from './http.js';
import { READ_INTERVAL_MS } from './readbudget.js';
import { rosterKey } from './twotimtwo.js';
import { localTime, openState, sealState } from './watcher.js';
import { STORE_MIN, balancesFromRoster, calendarSaysStore, storeTagNumber } from './shares.js';
import { recipientsByClub } from './clubmail.js';
import { HANDBOOK_CLUBS, HANDBOOK_PATH, calIdOf } from './handbook.js';
import { isLoginPage } from './twotimtwo.js';
import { clubDay } from './clubday.js';
import { parseSpecialSharePage } from './topup.js';
import { churchNight } from '../../shared/cloud-crypto.js';
import { isInactive } from '../../shared/photoRelease.js';
import { csvTabPath, describePage } from './ttlook.js';

/** The batches' hour, Eastern (5:00 AM). */
export const BATCH_MINUTE = 5 * 60;   // 5 AM Eastern (owner 2026-12-17; was 2 AM)
/** The 6:15 PM file. */
export const UPLOAD_MINUTE = 18 * 60 + 15;
/** A missed Tuesday batch still runs on Tuesday until this late, never on Wednesday (owner 2026-12-12, TwoTimTwo: nothing on club nights). */
export const TUE_CATCHUP_UNTIL = 23 * 60;
/** The most requests one batch may make (the client's gate refuses the rest). Owner 2026-12-12: trimmed, about 18 a week. */
export const BATCH_REQUESTS_MAX = 25;
/** The roster export is read every other Tuesday (owner 2026-12-12: "Roster every other week"), sooner before a store night or with none kept. */
export const ROSTER_EVERY_DAYS = 14;
/** The check-in page and the households change rarely: read the first Tuesday of a month, or with none kept, or one this old. */
export const MONTHLY_MAX_DAYS = 35;
/** Days no batch request is ever made, whatever else says (TwoTimTwo's busy nights: Sunday 0 and Wednesday 3). */
export const NO_REQUEST_DAYS = Object.freeze([0, 3]);
/** Between two steps of a batch (the one read clock's pace). */
export const STEP_GAP_MS = READ_INTERVAL_MS;
/** A failed step waits this long before its one more try. */
export const RETRY_GAP_MS = 5 * 60 * 1000;
/** Tries of one step. */
export const STEP_TRIES = 2;
/** Store changes posted to TwoTimTwo in one Thursday batch, at most. */
export const STORE_WRITES_MAX = 15;
/** The most shares one store write takes off (a bad number never empties an account). */
export const STORE_TAKE_MAX = 200;
/** One stored piece of a big sealed value (Durable Object values must stay under 128 KiB). */
const PART_CHARS = 96 * 1024;
/** A mail Microsoft would not take is tried again this often, by itself, for OWED_DAYS. */
export const OWED_GAP_MS = 60 * 60 * 1000;
export const OWED_DAYS = 8;   // under NIGHTS_KEPT_DAYS: the check-ins it is made from are still here
/** Kept nights of check-ins and store spending. */
export const NIGHTS_KEPT_DAYS = 9;
const ID_RE = /^\d{1,20}$/;
/** A store tap's one-time number, and how many the night's sealed doc remembers. */
const TAP_KEY_RE = /^[A-Za-z0-9_-]{8,40}$/;
export const STORE_TAPS_KEPT = 600;
// Owner 2026-12-12 ("only sniff what you need"): the calendar first (it says
// whether Wednesday is a store night, which brings the roster forward), the
// roster every other week, the check-in page and households monthly, the books
// on Thursday only (they are finished on Wednesday), and no check-in report
// (the Chrome extension tells us about check-ins made on TwoTimTwo's own page;
// one it misses is missed: owner's call).
// 'look': the ONE-TIME look at the CSV import and a child's edit page (owner
// 2026-12-17, ttlook.js): three reads, once ever, nothing changed. 'look-mail'
// (Thursday): its mail again if Microsoft has not taken it yet; no request.
export const TUESDAY_STEPS = Object.freeze(['calendar', 'roster', 'page', 'families', 'hb-form', 'hb-cubbies', 'hb-sparks', 'hb-tnt', 'look']);
export const THURSDAY_STEPS = Object.freeze(['attendance', 'books', 'books', 'books', 'books', 'books', 'store-roster', 'store-write', 'late-file', 'look-mail']);
export const UPLOAD_STEPS = Object.freeze(['early-file']);

/** A step in the owner's words (the mail about a batch that went wrong). @type {Record<string, string>} */
const STEP_WORDS = {
  calendar: 'the church calendar', roster: 'the list of children', page: 'the check-in page', families: 'the list of families',
  'hb-form': 'the handbook sheets', 'hb-cubbies': 'the Cubbies handbook sheet', 'hb-sparks': 'the Sparks handbook sheet', 'hb-tnt': 'the T&T handbook sheet',
  look: 'the one-time look', books: 'the finished books', 'store-roster': 'the share balances after store night', 'store-write': 'the store night share changes',
};
/** Steps that only send mail: a failed one is owed and sent later, or has its own retry (look-mail). */
const MAIL_STEPS = Object.freeze(['early-file', 'late-file', 'look-mail']);

/**
 * The steps of a finished run the owner should hear about, in words, each once.
 * @param {Record<string, string>} errors `<index>:<step>` -> code
 */
export function troubleOf(errors) {
  const out = new Set();
  for (const [key, code] of Object.entries(errors)) {
    const step = key.slice(key.indexOf(':') + 1);
    if (!MAIL_STEPS.includes(step) && !(step === 'look' && code === 'mail')) out.add(`${STEP_WORDS[step] || step} (${code})`);
  }
  return [...out];
}

/** Bytes as base64, in pieces (no stack overflow on a big sheet). @param {Uint8Array} bytes */
export function base64Of(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// ── dates (pure) ─────────────────────────────────────────────────────────────

/** YYYY-MM-DD plus `days` (calendar arithmetic, no time zone). @param {string} date @param {number} days */
export function addDays(date, days) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole days from `a` to `b` (YYYY-MM-DD). @param {string} a @param {string} b */
export function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);
}

/**
 * Is the roster export due on this Tuesday? None kept, a store night coming,
 * or the kept one read ROSTER_EVERY_DAYS ago or more (a day's slack: a batch
 * that ran at 5:05 one week and 5:01 two weeks later is still due).
 * @param {string} tuesday @param {string|null} lastDate the kept roster's read date @param {boolean} storeAhead
 */
export function rosterDue(tuesday, lastDate, storeAhead) {
  if (!lastDate || storeAhead) return true;
  return daysBetween(lastDate, tuesday) >= ROSTER_EVERY_DAYS - 1;
}

/**
 * A monthly read (the check-in page, the households): none kept, the first
 * Tuesday of a month, or the kept one MONTHLY_MAX_DAYS old.
 * @param {string} tuesday @param {string|null} lastDate
 */
export function monthlyDue(tuesday, lastDate) {
  if (!lastDate) return true;
  if (Number(tuesday.slice(8, 10)) <= 7) return true;
  return daysBetween(lastDate, tuesday) >= MONTHLY_MAX_DAYS;
}

/**
 * The batch runs due now, oldest first, given what has run (`done` holds run
 * ids). Pure: the caller hands it the local time.
 * Tuesday's: Tuesday from 5:00 AM until 11 PM (never Wednesday: missed is missed).
 * Thursday's: Thursday from 5:00 AM until 11 PM (missed is missed, as Tuesday's). The 6:15 file: a club
 * day from 6:15 PM to midnight (`clubToday`).
 * @param {{ date: string, dow: number, minutes: number }} t
 * @param {(id: string) => boolean} done @param {boolean} clubToday
 * @returns {string[]} run ids, e.g. 'tue:2026-12-15', 'upload:2026-12-16', 'thu:2026-12-17'
 */
export function dueRuns(t, done, clubToday) {
  /** @type {string[]} */
  const out = [];
  // Tuesday's batch is named by its Tuesday.
  if (t.dow === 2 && t.minutes >= BATCH_MINUTE && t.minutes < TUE_CATCHUP_UNTIL) out.push(`tue:${t.date}`);
  if (clubToday && t.minutes >= UPLOAD_MINUTE) out.push(`upload:${t.date}`);
  // Thursday's is named by its Thursday.
  if (t.dow === 4 && t.minutes >= BATCH_MINUTE && t.minutes < TUE_CATCHUP_UNTIL) out.push(`thu:${t.date}`);
  return out.filter((id) => !done(id));
}

/**
 * About how long until the next batch moment (ms): the next Tuesday or
 * Thursday 5:00 AM, or today's 6:15 PM. Counted in local minutes, so across a
 * clock change it can be an hour early: the alarm then just looks and arms again.
 * @param {{ dow: number, minutes: number }} t
 */
export function msUntilNext(t) {
  /** @type {number[]} */
  const waits = [];
  for (let ahead = 0; ahead <= 7; ahead++) {
    const dow = (t.dow + ahead) % 7;
    /** @type {number[]} */
    const marks = [UPLOAD_MINUTE];
    if (dow === 2 || dow === 4) marks.push(BATCH_MINUTE);
    for (const m of marks) {
      const mins = ahead * 1440 + m - t.minutes;
      if (mins > 0) waits.push(mins);
    }
  }
  return Math.max(60 * 1000, Math.min(...waits) * 60 * 1000);
}

// ── the import file (pure) ───────────────────────────────────────────────────

/** One CSV field: quoted only when it must be. @param {unknown} v */
const csvCell = (v) => {
  const s = String(v ?? '').replace(/[\r\n]+/g, ' ').trim();
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * The meeting date as the import wants it: `mdy` 12/16/2026 or `ymd`
 * 2026-12-16 (IMPORT_DATE_FORMAT; the page shows the meeting as 2026-12-16,
 * the church's date setting is M/D/Y: the owner sees which works by hand).
 * @param {string} date YYYY-MM-DD @param {string} [format]
 */
export function importDate(date, format = 'ymd') {
  const [y, m, d] = date.split('-');
  return String(format).toLowerCase() === 'mdy' ? `${m}/${d}/${y}` : date;
}

/**
 * TwoTimTwo's check-in import file: one row per child, Meeting Date, First
 * Name, Last Name, Club Name, NO header row (the import page's own rule). Names
 * exactly as Tuesday's roster spells them, so TwoTimTwo matches them.
 * @param {string[]} ids in check-in order @param {Record<string, { first: string, last: string, club: string }>} kids
 * @param {string} date @param {string} [format]
 * @returns {{ csv: string, rows: number, missing: number }}
 */
export function importFile(ids, kids, date, format) {
  const seen = new Set();
  const lines = [];
  let missing = 0;
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    const k = kids[id];
    if (!k || !k.first) { missing += 1; continue; }
    lines.push([importDate(date, format), k.first, k.last, k.club].map(csvCell).join(','));
  }
  return { csv: lines.length ? `${lines.join('\r\n')}\r\n` : '', rows: lines.length, missing };
}

// ── the store (pure) ─────────────────────────────────────────────────────────

/** What the store page starts a child at: the name tag's number (never under 10). @param {number|undefined} balance */
export function storeStart(balance) {
  return storeTagNumber(balance);
}

/**
 * What to take off in TwoTimTwo for a child who spent `spent` at the store:
 * the ending balance is what they really had minus what they spent, never
 * below zero (owner 2026-12-12: Ava had 4, shown 10, spent 6: she ends at 0).
 * @param {number} current TwoTimTwo's balance now @param {number} spent
 * @returns {{ take: number, ending: number }}
 */
export function storeEnding(current, spent) {
  const have = Math.max(0, Math.floor(Number(current) || 0));
  const s = Math.max(0, Math.floor(Number(spent) || 0));
  const take = Math.min(have, s, STORE_TAKE_MAX);
  return { take, ending: have - take };
}

// ── the roster, as kept (pure) ───────────────────────────────────────────────

/**
 * The children from a parsed roster export: id -> first, last, club (as
 * TwoTimTwo spells them) and share balance. Inactive children are KEPT, marked
 * `inactive: true` (owner 2026-12-17: they show at check-in, and a check-in
 * reactivates them).
 * @param {{ header: string[], rows: string[][] }} roster
 * @returns {Record<string, { first: string, last: string, club: string, balance?: number, inactive?: true }>}
 */
export function kidsFromRoster(roster) {
  const keys = roster.header.map(rosterKey);
  const col = (/** @type {string} */ k) => keys.indexOf(k);
  const idI = col('clubber id'), fI = col('first name'), lI = col('last name'), cI = col('club'), inI = col('inactive');
  const balances = balancesFromRoster(roster) || {};
  /** @type {Record<string, { first: string, last: string, club: string, balance?: number }>} */
  const out = {};
  for (const row of roster.rows) {
    const id = String(row[idI] ?? '').trim();
    if (!ID_RE.test(id)) continue;
    const inactive = inI >= 0 && isInactive(row[inI]);
    const kid = {
      first: String(row[fI] ?? '').replace(/\s+/g, ' ').trim().slice(0, 60),
      last: String(row[lI] ?? '').replace(/\s+/g, ' ').trim().slice(0, 60),
      club: cI >= 0 ? String(row[cI] ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) : '',
    };
    /** @type {{ first: string, last: string, club: string, balance?: number, inactive?: true }} */
    const one = id in balances ? { ...kid, balance: balances[id] } : { ...kid };
    if (inactive) one.inactive = true;
    out[id] = one;
  }
  return out;
}

// ── the module ───────────────────────────────────────────────────────────────

export class Batch {
  /**
   * @param {{ storage: any, now: () => number, env: () => Record<string, any>, watcher: any, core: any, log?: (line: string) => void }} deps
   */
  constructor({ storage, now, env, watcher, core, log }) {
    this.storage = storage;
    this.now = now;
    this.env = env;
    this.watcher = watcher;
    this.core = core;
    this.log = log || ((line) => console.warn(line));
    this.statusDoc = new Doc(storage, 'batch:status', () => ({ done: [], runs: [], lastError: null }));
    this.runDoc = new Doc(storage, 'batch:run', () => ({ run: null }));
    /** The run's client (memory only: a fresh sign-in each batch). @type {any} */
    this.client = null;
    this.clientRun = '';
    /** Requests made by the run under way (memory; also kept on the run). */
    this.requests = 0;
    /** Opened sealed values (memory). @type {Map<string, any>} */
    this.cache = new Map();
    /** Tonight's check-ins, opened (memory). @type {{ date: string, data: any }|null} */
    this.night = null;
    /** One check-in change at a time (they rewrite one sealed value). @type {Promise<any>} */
    this.chain = Promise.resolve();
    /** The Wednesday the roster under way is for (set by the roster step). @type {string|null} */
    this.forNightOf = null;
  }

  /** Is the Worker in batch mode? */
  on() { return !!this.watcher.batchMode; }

  secret() { return this.watcher.creds()?.password || null; }

  /** STORE_WRITES = "on": the Thursday batch writes the store's changes to TwoTimTwo. Off: mailed only. */
  storeWrites() { return String(this.env().STORE_WRITES || '').trim().toLowerCase() === 'on'; }

  // ── sealed storage, in parts ───────────────────────────────────────────────

  /** @param {string} key @param {any} value */
  async putSealed(key, value) {
    const secret = this.secret();
    if (!secret) return false;
    const text = JSON.stringify(await sealState(secret, value));
    const parts = Math.ceil(text.length / PART_CHARS);
    const old = await this.storage.get(key);
    /** @type {Record<string, any>} */
    const writes = { [key]: { v: 1, parts, at: this.now() } };
    for (let i = 0; i < parts; i++) writes[`${key}:${i}`] = text.slice(i * PART_CHARS, (i + 1) * PART_CHARS);
    await this.storage.put(writes);
    if (old && Number.isInteger(old.parts)) for (let i = parts; i < old.parts; i++) await this.storage.delete(`${key}:${i}`);
    this.cache.set(key, value);
    return true;
  }

  /** @param {string} key */
  async getSealed(key) {
    if (this.cache.has(key)) return this.cache.get(key);
    const secret = this.secret();
    const head = await this.storage.get(key);
    if (!secret || !head || !Number.isInteger(head.parts) || head.parts < 1 || head.parts > 200) return null;
    let text = '';
    for (let i = 0; i < head.parts; i++) {
      const p = await this.storage.get(`${key}:${i}`);
      if (typeof p !== 'string') return null;
      text += p;
    }
    let sealed;
    try { sealed = JSON.parse(text); } catch { return null; }
    const value = await openState(secret, sealed);
    if (value !== null) this.cache.set(key, value);
    return value;
  }

  /** @param {string} key */
  async dropSealed(key) {
    const head = await this.storage.get(key);
    if (head && Number.isInteger(head.parts)) for (let i = 0; i < head.parts; i++) await this.storage.delete(`${key}:${i}`);
    await this.storage.delete(key);
    this.cache.delete(key);
  }

  // ── what Tuesday's batch left ──────────────────────────────────────────────

  /** The children (id -> first, last, club, balance), or null before the first batch. */
  async roster() {
    const r = await this.getSealed('batch:roster');
    return r && r.kids ? r : null;
  }

  /** The Wednesday Tuesday's batch was for. */
  async forNight() {
    const r = await this.roster();
    return r ? r.night : null;
  }

  // ── the alarm ──────────────────────────────────────────────────────────────

  /** Pull the Durable Object's alarm earlier for the next batch moment (never later). */
  async arm() {
    if (!this.on()) return false;
    try {
      await this.runDoc.load();
      const run = this.runDoc.data.run;
      const t = this.now();
      await this.statusDoc.load();
      const owedAt = (this.statusDoc.data.owed || []).length ? Math.max(1000, (this.statusDoc.data.owedAt || 0) - t) : Infinity;
      const wait = run ? Math.max(1000, (run.nextAt || 0) - t) : Math.min(owedAt, msUntilNext(localTime(t)));
      const want = t + wait;
      const at = await this.watcher.alarms.get();
      if (!(typeof at === 'number' && at > t && at <= want)) await this.watcher.alarms.set(want);
      return true;
    } catch (err) {
      console.error('[batch] could not set the alarm', err);
      return false;
    }
  }

  /** One turn of the alarm: a seal for the stations, else one step of a due batch. Never throws. */
  async tick() {
    if (!this.on()) return { did: false };
    try {
      // The stations' sealed roster and books: one seal a turn (stationfeeds.js), CPU only.
      const feeds = this.core.feeds;
      if (feeds) {
        await feeds.load();
        if (feeds.sealDue()) {
          await feeds.sealOne();
          await this.watcher.alarms.set(this.now() + 1000);
          return { did: true, seal: true };
        }
      }
      await Promise.all([this.statusDoc.load(), this.runDoc.load()]);
      let run = this.runDoc.data.run;
      if (!run) {
        const t = localTime(this.now());
        const day = await this.watcher.clubToday();
        const done = new Set(this.statusDoc.data.done || []);
        const due = dueRuns(t, (id) => done.has(id), !!day.club && !day.rehearsal);
        if (!due.length) {
          const sent = await this.sendOwed();
          await this.arm();
          return { did: sent };
        }
        run = this.newRun(due[0]);
        this.runDoc.data.run = run;
        await this.runDoc.save();
      }
      if ((run.nextAt || 0) > this.now()) { await this.arm(); return { did: false, waiting: true }; }
      const result = await this.step(run);
      await this.arm();
      return { did: true, ...result };
    } catch (err) {
      console.error('[batch] a step failed', err);
      return { did: false };
    }
  }

  /** @param {string} id */
  newRun(id) {
    const [kind, date] = id.split(':');
    const steps = kind === 'tue' ? TUESDAY_STEPS : kind === 'thu' ? THURSDAY_STEPS : UPLOAD_STEPS;
    return { id, kind, date, steps: [...steps], i: 0, tries: 0, requests: 0, startedAt: this.now(), nextAt: 0, errors: /** @type {Record<string, string>} */ ({}) };
  }

  /**
   * The batch's one gate: true (and counted) when one more request may go,
   * false past BATCH_REQUESTS_MAX or on a NO_REQUEST_DAYS day. The run's client
   * asks it for every request; the calendar step asks it too (IP-20261216-17).
   */
  takeRequest() {
    if (this.requests >= BATCH_REQUESTS_MAX) return false;
    if (NO_REQUEST_DAYS.includes(localTime(this.now()).dow)) return false;
    this.requests += 1;
    return true;
  }

  /** The run's client: one per run, counting its requests against BATCH_REQUESTS_MAX. @param {any} run */
  clientFor(run) {
    if (this.client && this.clientRun === run.id) return this.client;
    this.requests = run.requests || 0;
    this.client = typeof this.watcher.batchClient === 'function'
      ? this.watcher.batchClient(() => this.takeRequest())
      : null;
    this.clientRun = run.id;
    return this.client;
  }

  /**
   * One step of the run. A step answers ok (move on), retry (try once more
   * later) or skip (move on, noted). The last step ends the run.
   * @param {any} run
   */
  async step(run) {
    const name = run.steps[run.i];
    /** @type {{ ok: boolean, error?: string, skip?: boolean }} */
    let r;
    // The first step of every run also records any kept night Thursday's run missed (no request).
    if (run.i === 0 && run.tries === 0) await this.recordKeptNights(run.kind === 'thu' ? addDays(run.date, -1) : '');
    try {
      r = await this.runStep(run, name);
    } catch (err) {
      console.error(`[batch] step ${name} threw`, err);
      r = { ok: false, error: 'threw' };
    }
    run.requests = this.requests;
    if (r.ok || r.skip || run.tries + 1 >= STEP_TRIES) {
      if (!r.ok && !r.skip) {
        run.errors[`${run.i}:${name}`] = r.error || 'failed';
        this.log(`[batch] ${run.id}: ${name} did not work (${r.error || 'failed'}); going on`);
        // A file Microsoft would not take is owed, not lost.
        if (name === 'early-file') this.owe({ what: 'early', night: run.date });
        if (name === 'late-file') this.owe({ what: 'late', night: addDays(run.date, -1) });
      }
      run.i += 1;
      run.tries = 0;
      run.nextAt = this.now() + STEP_GAP_MS;
    } else {
      run.tries += 1;
      run.nextAt = this.now() + RETRY_GAP_MS;
    }
    if (run.i >= run.steps.length) return this.finish(run);
    this.runDoc.data.run = run;
    await this.runDoc.save();
    return { step: name, ok: r.ok };
  }

  /** @param {any} run */
  async finish(run) {
    const st = this.statusDoc.data;
    st.done = [...(st.done || []).filter((/** @type {string} */ d) => d !== run.id), run.id].slice(-30);
    st.runs = [...(st.runs || []), {
      id: run.id, startedAt: new Date(run.startedAt).toISOString(), endedAt: new Date(this.now()).toISOString(),
      requests: run.requests, errors: Object.values(run.errors), ...(run.note ? { note: run.note } : {}),
    }].slice(-20);
    st.lastError = Object.keys(run.errors).length ? Object.values(run.errors)[0] : null;
    const trouble = troubleOf(run.errors);
    if (trouble.length) this.owe({ what: 'note', night: run.date, id: run.id, trouble });
    await this.statusDoc.save();
    this.runDoc.data.run = null;
    await this.runDoc.save();
    this.client = null;
    this.clientRun = '';
    this.log(`[batch] ${run.id} finished: ${run.requests} requests${Object.keys(run.errors).length ? `, ${Object.keys(run.errors).length} steps did not work` : ''}`);
    await this.purge();
    return { finished: run.id };
  }

  /**
   * A mail still to be sent (saved with the run's own record). One of a kind per night.
   * @param {{ what: 'early'|'late'|'note', night: string, id?: string, trouble?: string[] }} mail
   */
  owe(mail) {
    const st = this.statusDoc.data;
    st.owed = [...(st.owed || []).filter((/** @type {any} */ o) => !(o.what === mail.what && o.night === mail.night)), mail].slice(-10);
    // A file was refused a moment ago: wait. A note about the run itself goes at once.
    st.owedAt = mail.what === 'note' ? this.now() : this.now() + OWED_GAP_MS;
  }

  /**
   * Send what is owed, when its hour comes: no TwoTimTwo request. The 6:15 file
   * is let go after its own evening (Thursday's file has everyone it had).
   * @returns {Promise<boolean>} something was sent
   */
  async sendOwed() {
    const st = this.statusDoc.data;
    const today = localTime(this.now()).date;
    if (!(st.owed || []).length || (st.owedAt || 0) > this.now()) return false;
    let sent = false;
    const left = [];
    for (const o of st.owed) {
      if (daysBetween(o.night, today) > (o.what === 'early' ? 0 : OWED_DAYS)) continue;
      let r;
      try { r = o.what === 'note' ? await this.mailTrouble(o) : await this.mailFile(o.night, o.what); } catch (err) { console.error('[batch] an owed mail threw', err); r = { ok: false }; }
      if (r.ok) sent = true; else left.push(o);
    }
    st.owed = left;
    st.owedAt = this.now() + OWED_GAP_MS;
    await this.statusDoc.save();
    return sent;
  }

  /** Tell the owner which parts of a batch did not work: counts and codes, no child's name. @param {any} o */
  async mailTrouble(o) {
    const to = this.mailTo();
    const mail = this.core.clubMail;
    if (!to || !mail) return { ok: false, error: 'no-mail' };
    const tuesday = String(o.id).startsWith('tue');
    const lines = [
      `${tuesday ? 'Tuesday' : 'Thursday'} morning's visit to TwoTimTwo could not get everything. Each part was tried twice:`,
      '', ...o.trouble.map((/** @type {string} */ t) => `  ${t}`), '',
      ...(o.trouble.some((/** @type {string} */ t) => t.startsWith(STEP_WORDS.roster))
        ? ['Wednesday check-in uses the last list that came through. Anyone new since then is not on it, so check them in on TwoTimTwo itself.'] : []),
      ...(tuesday ? [] : ['The check-ins themselves are safe. The file of late check-ins comes in its own email.']),
      'The next visit tries again by itself.',
    ];
    const r = await mail.graph('POST', `/users/${encodeURIComponent(mail.from())}/sendMail`, {
      message: {
        subject: `Awana: part of ${tuesday ? 'Tuesday' : 'Thursday'}'s TwoTimTwo visit did not work`,
        body: { contentType: 'text', content: lines.join('\n') },
        toRecipients: [{ emailAddress: { address: to } }],
      },
      saveToSentItems: false,
    });
    return r && r.ok ? { ok: true } : { ok: false, error: 'mail' };
  }

  /**
   * @param {any} run @param {string} name
   * @returns {Promise<{ ok: boolean, error?: string, skip?: boolean }>}
   */
  async runStep(run, name) {
    if (name === 'early-file') return this.mailFile(run.date, 'early');
    if (name === 'late-file') return this.mailFile(addDays(run.date, -1), 'late');
    if (name === 'attendance') return this.recordAttendance(addDays(run.date, -1));
    // Steps that may make no request decide first, so a skipped one never signs in.
    if (name === 'roster' && !(await this.rosterWanted(run))) return { ok: true, skip: true };
    // Read once ever: with the mark there, only a mail Microsoft has not taken is sent again.
    if (name === 'look-mail' || (name === 'look' && (await this.getSealed('batch:look')))) return this.mailLook();
    if ((name === 'page' || name === 'families') && !(await this.monthlyWanted(run, name === 'page' ? 'batch:page' : 'batch:families'))) return { ok: true, skip: true };
    const needsRequests = name !== 'store-write' || this.storeWrites();
    const client = needsRequests ? this.clientFor(run) : null;
    if (needsRequests && !client) return { ok: false, skip: true, error: 'not-configured' };
    switch (name) {
      case 'roster': return this.readRoster(client, run);
      case 'page': return this.readPage(client);
      case 'families': return this.readFamilies(client);
      case 'books': return this.readBooks(client);
      case 'hb-form': return this.readHandbookForm(client, run);
      case 'hb-cubbies': case 'hb-sparks': case 'hb-tnt': return this.readHandbook(client, run, name.slice(3));
      case 'calendar': return this.readCalendar();
      case 'look': return this.lookOnce(client);
      case 'attendance': return this.recordAttendance(addDays(run.date, -1));
      case 'store-roster': return this.readStoreBalances(client, addDays(run.date, -1), run);
      case 'store-write': return this.writeStore(client, addDays(run.date, -1), run);
      default: return { ok: false, skip: true, error: 'unknown-step' };
    }
  }

  // ── Tuesday's steps ────────────────────────────────────────────────────────

  /** Is the roster due this Tuesday (every other week, or before a store night)? @param {any} run */
  async rosterWanted(run) {
    const r = await this.roster();
    const last = r ? localTime(r.at).date : null;
    return rosterDue(run.date, last, await this.storeNightAhead(run));
  }

  /** Does the church calendar say the coming Wednesday is a store night? @param {any} run */
  async storeNightAhead(run) {
    try { return calendarSaysStore(await this.storage.get('calendar'), addDays(run.date, 1)); } catch { return false; }
  }

  /** A monthly read due? @param {any} run @param {string} key */
  async monthlyWanted(run, key) {
    const head = await this.storage.get(key);
    const last = head && typeof head.at === 'number' ? localTime(head.at).date : null;
    return monthlyDue(run.date, last);
  }

  /** The roster export, through the stations' own reader (it seals their copy). @param {any} client @param {any} run */
  async readRoster(client, run) {
    const feeds = this.core.feeds;
    if (!feeds) return { ok: false, skip: true, error: 'no-feeds' };
    await feeds.load();
    // The Wednesday this copy is for: the shares' "before" balances are that night's.
    this.forNightOf = addDays(run.date, 1);
    const before = feeds.st.roster.readAt;
    await feeds.readRoster(client, { night: this.forNightOf });
    if (feeds.st.roster.readAt === before) return { ok: false, error: feeds.st.roster.error || 'roster' };
    return { ok: true };
  }

  /**
   * Called by the stations' reader with every roster it read in batch mode:
   * the children and each club's parents' addresses, sealed for the week.
   * @param {{ header: string[], rows: string[][] }} roster @param {number} at
   */
  async takeRoster(roster, at) {
    const night = this.forNightOf || addDays(localTime(at).date, 1);
    const kids = kidsFromRoster(roster);
    await this.putSealed('batch:roster', { at, night, kids });
    await this.putSealed('batch:mail', { at, by: recipientsByClub(roster) });
    this.log(`[batch] the roster was kept for ${night}: ${Object.keys(kids).length} children`);
  }

  /** The check-in page (monthly): its items (Bible, Brought a friend) and each child's club id. @param {any} client */
  async readPage(client) {
    const r = await client.checkinPage({ waitMs: STEP_GAP_MS * 4, kind: 'batch-checkin-page' });
    if (!r.ok) return { ok: false, error: r.error };
    const p = r.page;
    const page = {
      calendarId: p.calendarId, meetingDate: p.meetingDate || null, storeNight: p.storeNight === true,
      events: p.events,
      clubs: Object.fromEntries(p.roster.map((/** @type {any} */ k) => [k.clubberId, { clubId: k.clubId, club: k.club, name: k.name }])),
    };
    await this.putSealed('batch:page', { at: this.now(), page });
    return { ok: true };
  }

  /** The household export (monthly): families of two or more (names only). @param {any} client */
  async readFamilies(client) {
    const r = await client.households({ waitMs: STEP_GAP_MS * 4, kind: 'batch-households' });
    if (!r.ok) return { ok: false, error: r.error };
    await this.putSealed('batch:families', { at: this.now(), households: r.households });
    return { ok: true };
  }

  /**
   * The one-time look (owner 2026-12-17): the check-in page, its CSV tab and
   * one child's edit page, read once and never written to; their SHAPE
   * (ttlook.js, no child's details) is mailed to the owner and the Awana
   * mailbox. Marked before the first read: never a second time, even after a
   * failure (the mail says what could not be read), but never marked on a day no
   * request may be made (it is skipped, and the next Tuesday looks). What was read is kept
   * sealed after each page, so a mail that fails loses nothing (mailLook).
   * @param {any} client
   */
  async lookOnce(client) {
    // A late Tuesday run can reach this step after midnight: every read would be refused (a no-request
    // day, or the budget spent) and the one look used up with nothing read (IP-20261223-10). Skip, unmarked.
    if (NO_REQUEST_DAYS.includes(localTime(this.now()).dow) || this.requests >= BATCH_REQUESTS_MAX) return { ok: true, skip: true };
    const at = this.now();
    await this.putSealed('batch:look', { at });
    const opts = { waitMs: STEP_GAP_MS * 4, kind: 'batch-look' };
    /** @type {string[]} */
    const lines = ['The one-time look at TwoTimTwo (owner 2026-12-17). Nothing was changed; only the shape of each page is below.', ''];
    const keep = (/** @type {boolean} */ whole) => this.putSealed('batch:look', { at, text: lines.join('\n'), whole });
    const r = await this.roster();
    // Every name on the roster: hidden in each line, and a script piece that holds one is left out (ttlook.js).
    const names = r ? Object.values(r.kids).flatMap((/** @type {any} */ k) => [k.first, k.last]).filter(Boolean) : [];
    const checkin = await client.page('/clubber/checkin', opts);
    const csvPath = checkin.ok ? csvTabPath(checkin.html) : null;
    lines.push(`== The check-in page (${checkin.ok ? 'read' : `not read: ${checkin.error}`})`);
    if (checkin.ok) lines.push(`CSV tab: ${csvPath || 'no link named CSV found'}`);
    await keep(false);
    if (csvPath) {
      const csv = await client.page(csvPath, opts);
      lines.push('', `== The CSV tab ${csvPath} (${csv.ok ? 'read' : `not read: ${csv.error}`})`);
      if (csv.ok) lines.push(`Ended at: ${csv.path}`, ...describePage(csv.html, { optionWords: true, hide: { names } }));
      await keep(false);
    }
    const id = r ? (Object.keys(r.kids).find((x) => !r.kids[x].inactive) || null) : null;
    if (id) {
      const kid = r.kids[id];
      const hide = { id, first: kid.first, last: kid.last, names };
      const child = await client.page(`/clubber/update/${id}`, opts);
      lines.push('', `== One child's edit page /clubber/update/{id} (${child.ok ? 'read' : `not read: ${child.error}`})`);
      if (child.ok) lines.push(...describePage(child.html, { hide }));
    } else lines.push('', "== No child's page: no roster kept yet.");
    await keep(true);
    return this.mailLook();
  }

  /**
   * Mail what the one-time look kept, until Microsoft takes it: no TwoTimTwo
   * request. A failure is tried again by the batch's own retry, then by the
   * next batch. Nothing kept, or already taken: nothing to do.
   * @returns {Promise<{ ok: boolean, error?: string, skip?: boolean }>}
   */
  async mailLook() {
    const kept = await this.getSealed('batch:look');
    if (!kept || !kept.text || kept.mailedAt) return { ok: true, skip: true };
    const mail = this.core.clubMail;
    const to = [...new Set([this.mailTo(), (() => { try { return mail?.from() || null; } catch { return null; } })()].filter(Boolean))];
    if (!mail || !to.length) return { ok: false, error: 'no-mail' };
    let r;
    try {
      r = await mail.graph('POST', `/users/${encodeURIComponent(mail.from())}/sendMail`, {
        message: {
          subject: 'Awana: the one-time look at TwoTimTwo',
          body: { contentType: 'text', content: kept.whole ? kept.text : `${kept.text}\n\n== Stopped part way: the rest was not read.` },
          toRecipients: to.map((address) => ({ emailAddress: { address } })),
        },
        saveToSentItems: false,
      });
    } catch { r = { ok: false }; }
    if (!r || !r.ok) return { ok: false, error: 'mail' };
    await this.putSealed('batch:look', { ...kept, mailedAt: this.now() });
    return { ok: true };
  }

  /** One club's completed books (the stations' own reader keeps its pass across the five steps). @param {any} client */
  async readBooks(client) {
    const feeds = this.core.feeds;
    if (!feeds) return { ok: false, skip: true, error: 'no-feeds' };
    await feeds.load();
    const did = await feeds.readBooksClub(client);
    return did ? { ok: true } : { ok: false, error: 'books' };
  }

  /** Is the coming Wednesday (Tuesday's run date + 1) a club night? @param {any} run */
  async clubNightAhead(run) {
    try {
      const feed = await this.storage.get('calendar');
      const wed = Date.parse(`${addDays(run.date, 1)}T17:00:00Z`);
      return clubDay(wed, feed).club;
    } catch { return true; }
  }

  /** The handbook form: tonight's cal_id. @param {any} client @param {any} run */
  async readHandbookForm(client, run) {
    if (!(await this.clubNightAhead(run))) { run.hbSkip = true; return { ok: true, skip: true }; }
    const f = await client.page(HANDBOOK_PATH, { waitMs: STEP_GAP_MS * 4, kind: 'batch-handbook-form' });
    if (!f.ok) return { ok: false, error: f.error };
    if (isLoginPage(f.html)) return { ok: false, error: 'signed-out' };
    const id = calIdOf(f.html);
    if (!id) return { ok: false, error: 'no-meeting' };
    run.hbCal = id;
    return { ok: true };
  }

  /** One club's handbook sheet, kept sealed until it prints Wednesday afternoon. @param {any} client @param {any} run @param {string} club */
  async readHandbook(client, run, club) {
    if (run.hbSkip || !run.hbCal) return { ok: true, skip: true };
    const spec = /** @type {any} */ (HANDBOOK_CLUBS)[club];
    if (!spec) return { ok: true, skip: true };
    const q = new URLSearchParams({ cal_id: run.hbCal, club_id: spec.id });
    if (spec.balances) q.set('print_balances', '1');
    q.set('yt0', '1');
    const r = await client.page(`${HANDBOOK_PATH}?${q}`, { waitMs: STEP_GAP_MS * 4, kind: 'batch-handbook', raw: true });
    if (!r.ok) return { ok: false, error: r.error };
    if (isLoginPage(r.html)) return { ok: false, error: 'signed-out' };
    const bytes = r.bytes || new TextEncoder().encode(r.html);
    await this.putSealed(`batch:hb:${club}`, { night: addDays(run.date, 1), cal: run.hbCal, contentType: r.contentType || 'application/octet-stream', b64: base64Of(bytes) });
    return { ok: true };
  }

  /** A handbook sheet kept for tonight, or null. @param {string} club */
  async handbookFor(club) {
    const h = await this.getSealed(`batch:hb:${club}`);
    if (!h || h.night !== churchNight(this.now())) return null;
    const bin = atob(h.b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { bytes, contentType: h.contentType, cal: h.cal };
  }

  async readCalendar() {
    if (typeof this.core.refreshCalendar !== 'function') return { ok: true, skip: true };
    // The calendar is read by the core's own fetch, not the batch client: it takes
    // its one request from the same gate (the cap and the no-request days) first.
    if (!this.takeRequest()) return { ok: false, error: 'batch-only' };
    const res = await this.core.refreshCalendar({ batch: true });
    return res.status < 400 ? { ok: true } : { ok: false, error: `calendar-${res.status}` };
  }

  // ── Wednesday: check-in from Tuesday's copy (desk.js) ──────────────────────

  /**
   * The desk's check-in page, made from Tuesday's batch: the meeting, its items,
   * and every child with the name the roster gives and tonight's mark. No read.
   * @returns {Promise<{ ok: true, page: any, readAt: number } | { ok: false, error: string }>}
   */
  async deskPage() {
    const [r, p] = await Promise.all([this.roster(), this.getSealed('batch:page')]);
    if (!r) return { ok: false, error: 'no-batch' };
    const night = churchNight(this.now());
    const tonight = await this.openNight(night);
    const here = new Set(this.hereIds(tonight));
    const pageInfo = p && p.page ? p.page : { calendarId: '', events: [], clubs: {} };
    const roster = Object.entries(/** @type {Record<string, any>} */ (r.kids)).map(([id, k]) => {
      const c = pageInfo.clubs[id] || {};
      return { clubberId: id, clubId: c.clubId || '', name: `${k.first} ${k.last}`.trim(), club: c.club || k.club, checkedIn: here.has(id), ...(k.inactive ? { inactive: true } : {}) };
    });
    return {
      ok: true,
      page: { calendarId: pageInfo.calendarId || '', meetingDate: pageInfo.meetingDate || null, events: pageInfo.events || [], roster, storeNight: pageInfo.storeNight === true, batch: true },
      readAt: r.at,
    };
  }

  /** Does Tuesday's check-in page say store night? (sync; after deskPage or a store call opened it) */
  storeNightOnPage() {
    const p = this.cache.get('batch:page');
    return !!(p && p.page && p.page.storeNight && p.page.meetingDate === churchNight(this.now()));
  }

  /** @param {string} night */
  async openNight(night) {
    if (this.night && this.night.date === night) return this.night.data;
    const data = (await this.getSealed(`batch:night:${night}`)) || { list: [], sent: { early: [], late: [] } };
    this.night = { date: night, data };
    return data;
  }

  /**
   * Every child on a kept night (about 9 days, tonight's check-ins so far included), with the newest
   * such night. Tonight reaches our long-term records (recent.js) only on Thursday, so whoever asks
   * "who has come?" before then must ask here too (the inactivate list, IP-20261223-06). No request.
   * @returns {Promise<Map<string, string>|null>} id -> YYYY-MM-DD; null when a kept night cannot be read
   */
  async keptSeen() {
    try {
      const listed = await this.storage.list?.({ prefix: 'batch:night:' });
      if (!listed) return null;
      /** @type {Map<string, string>} */
      const out = new Map();
      for (const key of [...listed.keys()].sort()) {
        const m = /^batch:night:(\d{4}-\d{2}-\d{2})$/.exec(key);
        if (!m) continue;
        const data = await this.getSealed(key);
        if (!data) return null;
        for (const id of this.hereIds(data)) out.set(id, m[1]);
      }
      return out;
    } catch (err) { console.error('[batch] kept nights not read', err); return null; }
  }

  /** Ids checked in and not undone, in order. @param {any} data */
  hereIds(data) {
    return data.list.filter((/** @type {any} */ e) => !e.undoneAt).map((/** @type {any} */ e) => e.id);
  }

  /**
   * A child checked in at the desk (no TwoTimTwo post). Bible and Brought a
   * friend are noted for our own use only (owner 2026-12-12). A test day's
   * check-in is never put in a file.
   * `ttt`: checked in on TwoTimTwo's own page (the Chrome extension saw it):
   * TwoTimTwo has it already, so it is never put in a file.
   * @param {string} clubberId @param {{ bible?: boolean, friend?: boolean, testDay?: boolean, ttt?: boolean }} [opts]
   */
  recordCheckIn(clubberId, opts = {}) {
    const id = String(clubberId);
    if (!ID_RE.test(id) || opts.testDay) return Promise.resolve(true);
    const recorded = this.change(async (data) => {
      const had = data.list.find((/** @type {any} */ e) => e.id === id && !e.undoneAt);
      if (had) { if (opts.ttt && !had.ttt) { had.ttt = true; return true; } return false; }
      data.list.push({ id, at: this.now(), ...(opts.bible ? { bible: true } : {}), ...(opts.friend ? { friend: true } : {}), ...(opts.ttt ? { ttt: true } : {}) });
      return true;
    });
    // A child who comes back leaves the inactivate queue (owner 2026-12-17: a check-in reactivates; IP-20261223-06).
    return recorded.then(async (r) => { await this.core?.inactivate?.dropWaiting(id); return r; });
  }

  /** A desk undo: the child leaves tonight's list (and any file not yet mailed). @param {string} clubberId */
  recordUndo(clubberId) {
    const id = String(clubberId);
    return this.change(async (data) => {
      let moved = false;
      for (const e of data.list) if (e.id === id && !e.undoneAt) { e.undoneAt = this.now(); moved = true; }
      return moved;
    });
  }

  /** One change to a night's list (tonight's, unless named), one at a time, sealed at once. @param {(data: any) => Promise<boolean>} fn @param {string} [of] */
  change(fn, of) {
    const run = this.chain.then(async () => {
      const night = of || churchNight(this.now());
      const data = await this.openNight(night);
      const moved = await fn(data);
      if (moved) await this.putSealed(`batch:night:${night}`, data);
      return true;
    });
    this.chain = run.catch(() => {});
    return run;
  }

  /** The households Tuesday's batch kept (families.js shape). */
  async families() {
    const f = await this.getSealed('batch:families');
    return f ? { households: f.households || [], at: f.at } : { households: [], at: null };
  }

  /** Each club's parents' addresses from Tuesday's roster (club email), or null. */
  async mailRoster() {
    const m = await this.getSealed('batch:mail');
    return m && m.by ? m : null;
  }

  // ── the files (6:15 PM, Thursday) ──────────────────────────────────────────

  /** Where the files go: IMPORT_MAIL_TO, else GP_ALERT_TO (the owner), else the Awana mailbox. */
  mailTo() {
    const env = this.env();
    const pick = String(env.IMPORT_MAIL_TO || env.GP_ALERT_TO || '').split(',')[0].trim();
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(pick)) return pick;
    try { return this.core.clubMail?.from() || null; } catch { return null; }
  }

  /**
   * The check-ins not yet in a file: `early` (the 6:15 file) everyone so far;
   * `late` (Thursday) everyone since. Undone children are left out, and a child
   * in the 6:15 file who was undone after it, or one checked in on TwoTimTwo's
   * own page and undone at our desk, is listed so the owner can take them out by hand.
   * @param {string} night @param {'early'|'late'|'all'} part
   */
  async fileFor(night, part) {
    const r = await this.roster();
    const data = await this.openNight(night);
    const earlySent = new Set(data.sent?.early || []);
    const here = this.hereIds(data);
    // A child TwoTimTwo already has (checked in on its own page) is never in a file.
    const ttt = new Set(data.list.filter((/** @type {any} */ e) => e.ttt && !e.undoneAt).map((/** @type {any} */ e) => e.id));
    const mine = here.filter((id) => !ttt.has(id));
    const ids = part === 'late' ? mine.filter((id) => !earlySent.has(id)) : mine;
    const onTwoTimTwo = new Set([...earlySent, ...data.list.filter((/** @type {any} */ e) => e.ttt).map((/** @type {any} */ e) => e.id)]);
    const undoneAfter = part === 'late' ? [...onTwoTimTwo].filter((id) => !here.includes(id)) : [];
    const fmt = String(this.env().IMPORT_DATE_FORMAT || 'ymd');
    const file = importFile(ids, r ? r.kids : {}, night, fmt);
    return { ...file, ids, undoneAfter, kids: r ? r.kids : {} };
  }

  /**
   * Mail one file to the owner (no TwoTimTwo request). The ids are marked sent
   * only after Microsoft took the message.
   * @param {string} night @param {'early'|'late'} part
   */
  async mailFile(night, part) {
    const f = await this.fileFor(night, part);
    const store = part === 'late' ? await this.storeSummary(night) : null;
    if (!f.rows && !f.undoneAfter.length && !(store && store.lines.length)) return { ok: true };
    const to = this.mailTo();
    const mail = this.core.clubMail;
    if (!to || !mail) return { ok: false, error: 'no-mail' };
    const label = part === 'early' ? 'check-ins by 6:15' : 'late check-ins';
    const lines = [
      `${f.rows} ${label} for ${night}, ready to upload to TwoTimTwo (Check-In, Import CSV).`,
      'The file has no header row: Meeting Date, First Name, Last Name, Club Name.',
    ];
    if (f.missing) lines.push(`${f.missing} children could not be put in the file (not on Tuesday's roster). Check them in on TwoTimTwo by hand.`);
    if (f.undoneAfter.length) {
      lines.push('', 'Undone at the desk, but TwoTimTwo still has them (take these out on TwoTimTwo):');
      for (const id of f.undoneAfter) { const k = f.kids[id]; if (k) lines.push(`  ${k.first} ${k.last} (${k.club})`); }
    }
    if (store && store.lines.length) {
      lines.push('', store.written ? 'Store night: these share changes were made on TwoTimTwo.' : 'Store night: take these shares off on TwoTimTwo (never below zero).');
      lines.push(...store.lines);
    }
    /** @type {any[]} */
    const attachments = f.rows ? [{
      '@odata.type': '#microsoft.graph.fileAttachment', name: `checkins-${night}-${part}.csv`, contentType: 'text/csv', contentBytes: base64Of(new TextEncoder().encode(f.csv)),
    }] : [];
    let r;
    try {
      r = await mail.graph('POST', `/users/${encodeURIComponent(mail.from())}/sendMail`, {
        message: {
          subject: `Awana ${label}: ${night}`,
          body: { contentType: 'text', content: lines.join('\n') },
          toRecipients: [{ emailAddress: { address: to } }],
          ...(attachments.length ? { attachments } : {}),
        },
        saveToSentItems: false,
      });
    } catch { r = { ok: false }; }
    if (!r || !r.ok) return { ok: false, error: 'mail' };
    await this.change(async (data) => {
      data.sent = data.sent || { early: [], late: [] };
      data.sent[part] = [...new Set([...(data.sent[part] || []), ...f.ids])];
      if (part === 'late') data.sent.undoneTold = f.undoneAfter;
      return true;
    }, night);
    return { ok: true };
  }

  // ── Thursday's steps ───────────────────────────────────────────────────────

  /**
   * Wednesday's attendance into "not here lately" (recent.js): everyone kept
   * here (the desk's and the extension's). No request: TwoTimTwo's report is
   * not read (owner 2026-12-12).
   * @param {string} night
   */
  async recordAttendance(night) {
    this.statusDoc.data.lastReport = { night, ours: await this.seenFromNight(night) };
    return { ok: true };
  }

  /**
   * One kept night's check-ins into "not here lately" (no request). Marked `attended` in the night's
   * own sealed doc once they are known to be written, so a later run does not do it again. Never throws.
   * @param {string} night @returns {Promise<number>} how many check-ins the night holds
   */
  async seenFromNight(night) {
    let ours = 0;
    try {
      await this.change(async (data) => {
        const entries = this.hereIds(data).map((/** @type {string} */ id) => ({ clubberId: id }));
        ours = entries.length;
        if (data.attended) return false;
        let written = 0;
        if (this.core.recent && entries.length) written = await this.core.recent.record(night, entries);
        // Nothing written for a night that had children: not known to have worked (no database, a failed
        // write, or all of them already there). Left unmarked, the next run tries again; recording twice is harmless.
        if (entries.length && !written) return false;
        data.attended = true;
        return true;
      }, night);
    } catch (err) { console.error('[batch] attendance not recorded', err); }
    return ours;
  }

  /**
   * Every kept night before tonight whose check-ins never reached "not here lately" (IP-20261223-09:
   * Thursday's run missed its 5 AM to 11 PM window, so the one chance was gone). The first step of
   * any run does it; no request. `skip` is the night the run's own attendance step will record.
   * @param {string} skip
   */
  async recordKeptNights(skip) {
    try {
      const listed = await this.storage.list?.({ prefix: 'batch:night:' });
      if (!listed) return;
      const today = churchNight(this.now());
      for (const key of [...listed.keys()].sort()) {
        const m = /^batch:night:(\d{4}-\d{2}-\d{2})$/.exec(key);
        if (m && m[1] < today && m[1] !== skip) await this.seenFromNight(m[1]);
      }
    } catch (err) { console.error('[batch] kept nights not recorded', err); }
  }

  /** On a store night with spending: the roster once more, for the balances after the import. @param {any} client @param {string} night @param {any} run */
  async readStoreBalances(client, night, run) {
    const s = await this.getSealed(`batch:store:${night}`);
    if (!s || !Object.values(s.spent || {}).some((n) => Number(n) > 0)) return { ok: true, skip: true };
    const r = await client.rosterCsv({ waitMs: STEP_GAP_MS * 4, kind: 'batch-store-roster' });
    if (!r.ok) return { ok: false, error: r.error };
    const balances = balancesFromRoster(r.roster) || {};
    /** @type {Record<string, number>} */
    const now = {};
    for (const id of Object.keys(s.spent)) if (id in balances) now[id] = balances[id];
    s.current = now;
    s.currentAt = this.now();
    await this.putSealed(`batch:store:${night}`, s);
    run.storeRead = true;
    return { ok: true };
  }

  /**
   * The store's changes on TwoTimTwo (STORE_WRITES = "on" only): one Special
   * Share Awards post per child who spent, taking off min(spent, balance).
   * Marked BEFORE each post; an unclear answer is never posted again.
   * @param {any} client @param {string} night @param {any} run
   */
  async writeStore(client, night, run) {
    if (!this.storeWrites() || !client) return { ok: true, skip: true };
    const s = await this.getSealed(`batch:store:${night}`);
    if (!s || !s.current) return { ok: true, skip: true };
    s.written = s.written || {};
    let posts = 0;
    for (const [id, spentRaw] of Object.entries(s.spent || {})) {
      if (posts >= STORE_WRITES_MAX) break;
      if (s.written[id]) continue;
      const current = s.current[id];
      if (current === undefined) continue;
      const { take } = storeEnding(current, Number(spentRaw));
      if (take < 1) { s.written[id] = { s: 'none' }; continue; }
      // A child's write costs two requests (the form, the post): with fewer left
      // under BATCH_REQUESTS_MAX, stop here and leave this child and the rest
      // unmarked for a later batch (IP-20261216-16), never marked read-failed.
      if (BATCH_REQUESTS_MAX - this.requests < 2) break;
      const page = await client.page(`/clubber/special_shekel/${id}`, { waitMs: STEP_GAP_MS * 4, kind: 'batch-store' });
      const f = page.ok ? parseSpecialSharePage(page.html) : null;
      const meeting = f && f.meetings.find((m) => m.date === night);
      if (!f || f.clubberId !== id || !f.token || !f.profileId || !meeting || f.balance === null) { s.written[id] = { s: 'read-failed' }; continue; }
      const t = Math.min(take, Math.max(0, f.balance));
      if (t < 1) { s.written[id] = { s: 'none' }; continue; }
      s.written[id] = { s: 'posting', n: t };
      await this.putSealed(`batch:store:${night}`, s);
      posts += 1;
      const r = await client.giveSpecialShares({ clubberId: id, calendarId: meeting.id, profileId: f.profileId, token: f.token, shares: -t, why: 'Spent at the Awana store', expect: f.balance - t });
      s.written[id] = { s: r.outcome, n: t };
      await this.putSealed(`batch:store:${night}`, s);
    }
    run.storeWritten = true;
    return { ok: true };
  }

  /** The store's lines for the owner's Thursday mail. @param {string} night */
  async storeSummary(night) {
    const s = await this.getSealed(`batch:store:${night}`);
    const r = await this.roster();
    /** @type {string[]} */
    const lines = [];
    if (!s) return { lines, written: false };
    const written = this.storeWrites();
    for (const [id, spentRaw] of Object.entries(s.spent || {})) {
      const spent = Number(spentRaw);
      if (!(spent > 0)) continue;
      const k = r && r.kids[id];
      const who = k ? `${k.first} ${k.last} (${k.club})` : `Clubber ${id}`;
      const cur = s.current && id in s.current ? s.current[id] : (k && k.balance !== undefined ? k.balance : undefined);
      const end = cur === undefined ? null : storeEnding(cur, spent);
      const w = s.written && s.written[id];
      const state = written && w ? ` [${w.s}]` : '';
      lines.push(end
        ? `  ${who}: spent ${spent}, take off ${end.take}, ends at ${end.ending}${state}`
        : `  ${who}: spent ${spent} (balance unknown: never below zero)${state}`);
    }
    return { lines, written };
  }

  // ── the store page (routes) ────────────────────────────────────────────────

  /** GET /v1/store/kids: every child with the store's starting number and tonight's spending. */
  async storeKids() {
    const r = await this.roster();
    if (!r) return fail('There is no roster yet. It comes with Tuesday\'s batch.', 409, { reason: 'no-batch' });
    const night = churchNight(this.now());
    const s = (await this.getSealed(`batch:store:${night}`)) || { spent: {} };
    const here = new Set(this.hereIds(await this.openNight(night)));
    await this.getSealed('batch:page');
    // An inactive child shows on the store page only once checked in tonight.
    const kids = Object.entries(/** @type {Record<string, any>} */ (r.kids)).filter(([id, k]) => !k.inactive || here.has(id)).map(([id, k]) => {
      const start = storeStart(k.balance);
      const spent = Math.max(0, Number(s.spent[id]) || 0);
      return { id, first: k.first, last: k.last, club: k.club, start, spent, left: Math.max(0, start - spent), here: here.has(id) };
    });
    kids.sort((a, b) => Number(b.here) - Number(a.here) || a.last.localeCompare(b.last) || a.first.localeCompare(b.first));
    return json({ ok: true, night, rosterAt: new Date(r.at).toISOString(), storeNight: this.storeNightOnPage(), kids });
  }

  /**
   * POST /v1/store/spend {night, id, amount}: take `amount` shares off (a
   * negative amount gives them back). Never below zero left, never more back
   * than was spent. One change at a time. `key` (optional: a page left open from
   * before has none) is the tap's own one-time number: the same key again takes
   * nothing more and answers what is left, so a lost answer never costs a child twice.
   * @param {any} body
   */
  async storeSpend(body) {
    const night = churchNight(this.now());
    if (body.night !== night) return fail('That was for another night. Reload the page.', 400, { reason: 'wrong-night', night });
    const id = String(body.id ?? '');
    const amount = Math.trunc(Number(body.amount));
    if (!ID_RE.test(id)) return fail('No child named.', 400, { reason: 'no-child' });
    if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 500) return fail('That amount is not right.', 400, { reason: 'bad-amount' });
    const key = body.key === undefined ? '' : String(body.key);
    if (key && !TAP_KEY_RE.test(key)) return fail('Reload the page.', 400, { reason: 'bad-key' });
    const r = await this.roster();
    const k = r && r.kids[id];
    if (!k) return fail('That child is not on this week\'s roster.', 404, { reason: 'not-found' });
    const start = storeStart(k.balance);
    /** @type {any} */
    let out = null;
    const run = this.chain.then(async () => {
      const s = (await this.getSealed(`batch:store:${night}`)) || { spent: {} };
      const had = Math.max(0, Number(s.spent[id]) || 0);
      const taps = Array.isArray(s.taps) ? s.taps : [];
      if (key && taps.includes(key)) { out = { spent: had, repeat: true }; return; }
      const next = had + amount;
      if (next < 0 || next > start) { out = { refused: true, spent: had }; return; }
      s.spent[id] = next;
      if (key) s.taps = [...taps, key].slice(-STORE_TAPS_KEPT);
      await this.putSealed(`batch:store:${night}`, s);
      out = { spent: next };
    });
    this.chain = run.catch(() => {});
    await run;
    if (out.refused) return fail(amount > 0 ? 'Not enough shares left.' : 'That gives back more than was spent.', 409, { reason: amount > 0 ? 'not-enough' : 'too-much-back', spent: out.spent, left: start - out.spent });
    return json({ ok: true, id, spent: out.spent, left: start - out.spent, ...(out.repeat ? { repeat: true } : {}) });
  }

  /** GET /v1/batch/import?night=&part=early|late|all: a file to download (signed in); `as=json` for the settings page's button. @param {URL} url */
  async importDownload(url) {
    const night = String(url.searchParams.get('night') || churchNight(this.now()));
    const part = String(url.searchParams.get('part') || 'all');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(night) || !['early', 'late', 'all'].includes(part)) return fail('Not a night or part.', 400, { reason: 'bad-query' });
    const f = await this.fileFor(night, /** @type {any} */ (part));
    const name = `checkins-${night}-${part}.csv`;
    if (url.searchParams.get('as') === 'json') return json({ ok: true, name, rows: f.rows, csv: f.csv });
    return new Response(f.csv, {
      status: 200,
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' },
    });
  }

  /** GET /v1/batch/status: times, counts and fixed codes only. */
  async status() {
    await Promise.all([this.statusDoc.load(), this.runDoc.load()]);
    const r = await this.roster();
    const night = churchNight(this.now());
    const here = r ? this.hereIds(await this.openNight(night)).length : 0;
    const run = this.runDoc.data.run;
    return json({
      ok: true, on: this.on(), storeWrites: this.storeWrites(),
      roster: r ? { at: new Date(r.at).toISOString(), night: r.night, children: Object.keys(r.kids).length } : null,
      tonight: { night, checkedIn: here },
      running: run ? { id: run.id, step: run.steps[run.i] || null, requests: run.requests } : null,
      runs: this.statusDoc.data.runs || [], owed: (this.statusDoc.data.owed || []).map((/** @type {any} */ o) => ({ what: o.what, night: o.night })), lastReport: this.statusDoc.data.lastReport || null, lastError: this.statusDoc.data.lastError,
      mailTo: !!this.mailTo(),
    });
  }

  /** Nights older than NIGHTS_KEPT_DAYS go (check-ins, store, handbook sheets past their night). */
  async purge() {
    try {
      const cutoff = addDays(churchNight(this.now()), -NIGHTS_KEPT_DAYS);
      const listed = await this.storage.list?.({ prefix: 'batch:' });
      if (!listed) return;
      for (const key of listed.keys()) {
        const m = /^batch:(?:night|store):(\d{4}-\d{2}-\d{2})$/.exec(key);
        if (m && m[1] < cutoff) await this.dropSealed(key);
      }
      for (const club of Object.keys(HANDBOOK_CLUBS)) {
        const h = await this.getSealed(`batch:hb:${club}`);
        if (h && h.night < churchNight(this.now())) await this.dropSealed(`batch:hb:${club}`);
      }
    } catch (err) { console.error('[batch] purge failed', err); }
  }
}

/** @param {import('./registry.js').Registry} registry @param {any} core */
export function mountBatch(registry, core) {
  registry.add('GET', '/v1/batch/status', 'session', async () => core.batch.status());
  registry.add('GET', '/v1/batch/import', 'session', async (ctx) => core.batch.importDownload(ctx.url));
  registry.add('GET', '/v1/store/kids', 'session', async () => (core.batch.on() ? core.batch.storeKids() : fail('The store page works in batch mode only.', 409, { reason: 'not-batch' })));
  registry.add('POST', '/v1/store/spend', 'session', async (ctx) => (core.batch.on() ? core.batch.storeSpend(await ctx.body()) : fail('The store page works in batch mode only.', 409, { reason: 'not-batch' })));
}

