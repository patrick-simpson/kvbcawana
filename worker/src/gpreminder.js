// @ts-check
// The Grand Prix reminders: the build-day reminder (owner 2026-12-11: "if they said they are going
// to build day, send them a reminder email the week before about build day. Also mention that build
// day is parent-led, for safety purposes. Please make sure that children are not running, and are
// highly supervised.") and the race-week reminder to EVERY family (owner 2026-12-12); docs/
// GRAND-PRIX-SIGNUP.md "The reminders", routes.md 10.32.
//
// Two kinds of reminder, one engine:
//   build  one per sign-up with build day ticked, `season.reminderDaysBefore` (default 7) days before
//          build day at 10:00 AM Eastern. Owed until build day starts.
//   race   one per sign-up, `season.raceReminderDaysBefore` (default 7) days before race day at
//          10:00 AM Eastern (Sat 2027-03-13 for the 2027-03-20 race). Owed until race day starts.
// DST-correct through shared/grandPrix.js churchMs. Started by the Durable Object's OWN alarm (never a
// GitHub schedule; the alarm() in sync.js calls tick() then arm(), which only ever pulls the alarm
// EARLIER, like clubmail.js send later; the cron arms it again as the safety net).
//
// THE ONE EXCEPTION to "the Worker never keeps a parent's email" (docs/GRAND-PRIX-SIGNUP.md): every
// sign-up's destination address(es) are kept SEALED until its last reminder is sent. AES-256-GCM
// under a Worker-only key made on first use and kept in storage (like gplookup.js's secret), AAD = the
// part's name. Never logged, never answered in full: grandprix.js opens the ones on file for a change's
// email and shows the link's holder their masks (owner 2026-12-27). A sealed box is deleted as soon as it owes no reminder
// (the race-week one sent or given up; a build-day family's box keeps until the later of the two), on
// cancel, at the start of race day, and with the season's sign-ups ("Clear this season" and the
// 60-day purge), whichever comes first. Build day unticked in an edit, or build day starting, only
// takes the build-day reminder off.
//
// Two kinds of part per sign-up (the addresses):
//   typed  the address the parent typed in the create/edit request. The mail names NO child.
//   home   the family's on-file emails from /lookup/confirm's household box, with the names that
//          confirmation listed (the same rule as the confirmation: names only to on-file
//          addresses). The names are left out if the car numbers changed since.
// A typed address that is also on file goes only with the home part.
//
// The private change link cannot be rebuilt (the Worker never keeps the token or the key), so
// the mail says "Open the link in your confirmation email to see or change your sign-up".
//
// STORAGE
//   gpreminder:secret      the sealing key (32 random bytes, base64), made on first use
//   gpreminder:index       {season, parts: {<id>|<who>: {build?: {n, next, sending?}, race?: {...}}},
//                           done: {<id>|<who>|<kind>: 1}, day: {date, sent}, count: {build: {sent, failed, lastAt}, race: {...}}}
//   gpreminder:p:<id>|<who>  'iv.ct' (the sealed {to: [...], names?: [...], cars?: [...]})
//
// Once only: a reminder is marked `sending` (and its try counted) BEFORE Microsoft is asked. An
// answer of no network (status 0) or a restart in the middle is UNKNOWN and never sent again; a
// definite refusal is tried again GP_REMINDER_RETRY_MS later, at most GP_REMINDER_TRIES times. A
// reminder sent or given up is `done` for that part and never owed again, whatever edits follow.

import { withBcc } from './gpbcc.js';
import { fail, json } from './http.js';
import { randomBytes } from './crypto.js';
import { base64ToBytes, bytesToBase64, pad, unpad } from '../../shared/cloud-crypto.js';
import {
  GP_ADULT_FEE, GP_BUILD_SAFETY, GP_PAGE, GP_TIME_ZONE, addDays, churchDate, churchMs, cleanEmail, dayWords, timeWords,
} from '../../shared/grandPrix.js';

/** Days before build day the reminder goes, when the season does not say. */
export const GP_REMINDER_DAYS_DEFAULT = 7;
/** Days before race day the race-week reminder goes, when the season does not say. */
export const GP_RACE_REMINDER_DAYS_DEFAULT = 7;
/** The time of day they go (Eastern). */
export const GP_REMINDER_AT = '10:00';
/** Tries per reminder (a definite refusal is tried again; an unknown answer never). */
export const GP_REMINDER_TRIES = 3;
/** Between tries: three tries within the hour. */
export const GP_REMINDER_RETRY_MS = 15 * 60 * 1000;
/** Messages a church day at most (the rest wait for the next day, until their day starts). */
export const GP_REMINDERS_PER_DAY = 300;
/** Messages one alarm tick sends (the rest on the next tick, a second later). */
export const GP_REMINDERS_PER_TICK = 5;
/** "Send a test to me": a few an hour. */
export const GP_REMINDER_TESTS_PER_HOUR = 5;
/** Who to ask (owner 2026-12-12). */
export const GP_QUESTIONS = 'Questions? Ask Brian Swift or Patrick Simpson.';
/** The two reminders, in the order they go. */
export const GP_REMINDER_KINDS = /** @type {const} */ (['build', 'race']);
/** On-file addresses kept for one sign-up, and names. */
const TO_MAX = 4;
const NAMES_MAX = 12;
const SEAL_PAD = 1024;
const INDEX = 'gpreminder:index';
const enc = new TextEncoder();

/** @typedef {import('../../shared/grandPrix.js').Season} Season */
/** @typedef {'build' | 'race'} Kind */

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** 1st, 2nd, 3rd, 4th, 11th, 21st. @param {number} n */
const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' })[n % 10] || 'th'}`;
/** "Saturday, March 20th" ("Sat, March 13th" short). @param {string} date @param {{ short?: boolean }} [o] */
export function dateWords(date, { short = false } = {}) {
  const [y, m, d] = date.split('-').map(Number);
  const dow = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${short ? dow.slice(0, 3) : dow}, ${MONTHS[m - 1]} ${ordinal(d)}`;
}
/** "2:00 p.m." (full), "1 p.m." (on the hour, not full), "1:50 p.m.". @param {string} time @param {{ full?: boolean }} [o] */
export function clockWords(time, { full = false } = {}) {
  const [h, m] = time.split(':').map(Number);
  const hh = h % 12 || 12;
  return `${hh}${m || full ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'a.m.' : 'p.m.'}`;
}
const isSaturday = (/** @type {string} */ date) => new Date(`${date}T12:00:00Z`).getUTCDay() === 6;

/** The season's build-day days-before setting (1-21), else 7. @param {any} season */
export function reminderDays(season) {
  const d = season?.reminderDaysBefore;
  return Number.isInteger(d) && d >= 1 && d <= 21 ? d : GP_REMINDER_DAYS_DEFAULT;
}
/** The season's race-week days-before setting (1-21), else 7. @param {any} season */
export function raceReminderDays(season) {
  const d = season?.raceReminderDaysBefore;
  return Number.isInteger(d) && d >= 1 && d <= 21 ? d : GP_RACE_REMINDER_DAYS_DEFAULT;
}

/** When the build-day reminder goes: build day less the days, 10:00 AM at the church. @param {Season} season */
export function reminderAt(season) {
  return churchMs(addDays(season.build.date, -reminderDays(season)), GP_REMINDER_AT);
}
/** When the race-week reminder goes: race day less the days, 10:00 AM at the church. @param {Season} season */
export function raceReminderAt(season) {
  return churchMs(addDays(season.race.date, -raceReminderDays(season)), GP_REMINDER_AT);
}
/** When build day starts: the build-day reminder is no longer owed. @param {Season} season */
export function buildStartsAt(season) {
  return churchMs(season.build.date, season.build.from);
}
/** When race day starts (the race's time): every sealed address is gone by then. @param {Season} season */
export function raceStartsAt(season) {
  return churchMs(season.race.date, season.race.at);
}
/** @param {Kind} kind @param {Season} season */
const sendsAt = (kind, season) => (kind === 'build' ? reminderAt(season) : raceReminderAt(season));
/** @param {Kind} kind @param {Season} season */
const owedUntil = (kind, season) => (kind === 'build' ? buildStartsAt(season) : raceStartsAt(season));

/** "Sat, Feb 20 at 10 AM". @param {Season} season */
export function reminderWhenWords(season) {
  return `${dayWords(addDays(season.build.date, -reminderDays(season)), { short: true })} at ${timeWords(GP_REMINDER_AT)}`;
}
/** "Sat, March 13th at 10 a.m.". @param {Season} season */
export function raceReminderWhenWords(season) {
  return `${dateWords(addDays(season.race.date, -raceReminderDays(season)), { short: true })} at ${clockWords(GP_REMINDER_AT)}`;
}

/** @param {unknown} s */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);

const RED = '#EF494A'; const INK = '#1E1E22'; const SUN = '#FFF4CC';
/** The car chips, in gpMail's look. @param {Season} season @param {{ n: number | null, league: string }[]} cars */
function chipsHtml(season, cars) {
  const league = (/** @type {string} */ id) => season.leagues.find((l) => l.id === id)?.name || '';
  return cars.map((c) => `<td style="padding:4px"><div style="background:${INK};color:#fff;border-radius:12px;padding:10px 14px;text-align:center;font-family:Arial,Helvetica,sans-serif"><div style="font-size:12px;letter-spacing:1px">CAR</div><div style="font-size:${typeof c.n === 'number' ? '32px' : '13px'};font-weight:bold;line-height:1">${typeof c.n === 'number' ? `#${esc(c.n)}` : 'Given at check-in'}</div><div style="font-size:12px">${esc(league(c.league))}</div></div></td>`).join('');
}
/** @param {Season} season @param {{ n: number | null, league: string }[]} cars */
function carLines(season, cars) {
  const league = (/** @type {string} */ id) => season.leagues.find((l) => l.id === id)?.name || '';
  return cars.map((c) => `${typeof c.n === 'number' ? `Car #${c.n}` : 'Car number given at check-in'}: ${league(c.league)} league`);
}
/** The mail's frame: the season band, the red title block, the body rows, the foot. */
function frameHtml(/** @type {Season} */ season, /** @type {string} */ subject, /** @type {string[]} */ head, /** @type {string} */ rows) {
  return `<!doctype html><html><body style="margin:0;background:#f4f4f4">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4"><tr><td align="center" style="padding:16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fff;border-radius:16px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:${INK}">
<tr><td style="background:${INK};color:#fff;padding:14px 20px;font-weight:bold;font-style:italic;letter-spacing:2px;font-size:14px">AWANA GRAND PRIX ${esc(season.season)}</td></tr>
<tr><td style="background:${RED};color:#fff;padding:22px 20px"><div style="font-size:30px;font-weight:bold;line-height:1.1">${esc(subject)}</div>${head.map((h) => `<div style="font-size:16px;margin-top:6px">${esc(h)}</div>`).join('')}</td></tr>
${rows}
<tr><td style="padding:8px 20px 20px;font-size:13px;color:#555">Kennebec Valley Baptist Church Awana<br><a href="${GP_PAGE}" style="color:#555">${GP_PAGE}</a></td></tr>
</table></td></tr></table></body></html>`;
}

/**
 * The build-day reminder: subject, plain text and HTML, in gpMail's look. `names` only for the
 * family's on-file addresses; a typed address gets none.
 * @param {{ season: Season, cars: { n: number | null, league: string }[], names?: string[] }} m
 */
export function reminderMail({ season, cars, names = [] }) {
  const days = reminderDays(season);
  const subject = days === 7 ? 'Build day is next Saturday' : `Build day is ${dayWords(season.build.date)}`;
  const when = `${dayWords(season.build.date)}, ${timeWords(season.build.from)} to ${timeWords(season.build.to)}`;
  const where = `${season.build.where}, Kennebec Valley Baptist Church`;
  const namesLine = names.length ? `Signed up: ${names.join(', ')}.` : '';
  const linkLine = 'Open the link in your confirmation email to see or change your sign-up.';
  const awayLine = `Can’t make it? You can build at home and check your car in on ${dayWords(season.checkin.date, { short: true })} or family race day by ${timeWords(season.checkin.raceDayBy)}.`;
  const text = [
    'Build day for the Awana Grand Prix is coming up.', '',
    `When: ${when}`, `Where: ${where}`, '',
    ...(namesLine ? [namesLine, ''] : []),
    ...carLines(season, cars), '',
    `Please note: ${GP_BUILD_SAFETY}`, '',
    linkLine, '', awayLine, '',
    'Kennebec Valley Baptist Church Awana', GP_PAGE, '',
  ].join('\n');
  const html = frameHtml(season, subject, [when, where], `<tr><td style="padding:16px 20px 0"><div style="background:${SUN};border:2px solid ${INK};border-radius:12px;padding:14px 16px;font-size:16px;line-height:1.45"><b>Please note:</b> ${esc(GP_BUILD_SAFETY)}</div></td></tr>
${namesLine ? `<tr><td style="padding:16px 20px 0;font-size:16px"><b>${esc(namesLine)}</b></td></tr>` : ''}
<tr><td style="padding:16px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>${chipsHtml(season, cars)}</tr></table></td></tr>
<tr><td style="padding:0 20px 8px;font-size:15px;line-height:1.5"><p style="margin:0 0 8px">${esc(linkLine)}</p><p style="margin:0 0 8px">${esc(awayLine)}</p></td></tr>`);
  return { subject, text, html };
}

/**
 * The race-week reminder (owner 2026-12-12): the car numbers, car check-in, race day, the adult
 * fee once when a racer pays it, who to ask. `names` only for the family's on-file addresses.
 * @param {{ season: Season, cars: { n: number | null, league: string, fee?: boolean }[], names?: string[] }} m
 */
export function raceReminderMail({ season, cars, names = [] }) {
  const days = raceReminderDays(season);
  const subject = days === 7 && isSaturday(season.race.date) ? 'Family race day is next Saturday' : `Family race day is ${dateWords(season.race.date)}`;
  // clockWords ends in "p.m.", so these two lines have their full stop already.
  const raceLine = `Family race day is ${dateWords(season.race.date)}, at ${clockWords(season.race.at, { full: true })}`;
  const where = `${season.race.where}, Kennebec Valley Baptist Church`;
  const checkLine = `Car check-in is ${dateWords(season.checkin.date)} during club, or family race day by ${clockWords(season.checkin.raceDayBy)}`;
  const feeLine = cars.some((c) => c.fee) ? `Racers ${season.feeAge} and up: ${GP_ADULT_FEE}, paid at the check-in desk any Wednesday night before the race.` : '';
  const namesLine = names.length ? `Signed up: ${names.join(', ')}.` : '';
  const linkLine = 'Open the link in your confirmation email to see or change your sign-up.';
  const text = [
    raceLine, `Where: ${where}`, '',
    ...(namesLine ? [namesLine, ''] : []),
    ...carLines(season, cars), '',
    checkLine, ...(feeLine ? [feeLine] : []), '',
    linkLine, '', GP_QUESTIONS, '',
    'Kennebec Valley Baptist Church Awana', GP_PAGE, '',
  ].join('\n');
  const html = frameHtml(season, subject, [raceLine, where], `${namesLine ? `<tr><td style="padding:16px 20px 0;font-size:16px"><b>${esc(namesLine)}</b></td></tr>` : ''}
<tr><td style="padding:16px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>${chipsHtml(season, cars)}</tr></table></td></tr>
<tr><td style="padding:0 20px 8px;font-size:15px;line-height:1.5"><p style="margin:0 0 8px"><b>${esc(checkLine)}</b></p>${feeLine ? `<p style="margin:0 0 8px">${esc(feeLine)}</p>` : ''}<p style="margin:0 0 8px">${esc(linkLine)}</p><p style="margin:0 0 8px">${esc(GP_QUESTIONS)}</p></td></tr>`);
  return { subject, text, html };
}

/** @param {any} ix */
function blankCounts(ix) {
  const c = { sent: 0, failed: 0, lastAt: null };
  return { build: { ...c, ...(ix?.count?.build || {}) }, race: { ...c, ...(ix?.count?.race || {}) } };
}

export class GpReminder {
  /**
   * @param {{ storage: any, now: () => number, mail: () => any, grandPrix: () => any,
   *   alarms?: () => ({ set(at: number): any, get(): any } | null | undefined), log?: (line: string) => void }} deps
   *   mail: the club email (clubmail.js): configured(), from(), graph(); grandPrix: grandprix.js (season(), list())
   */
  constructor({ storage, now, mail, grandPrix, alarms, log }) {
    this.storage = storage;
    this.now = now;
    this.mail = mail;
    this.grandPrix = grandPrix;
    this.alarms = alarms || (() => null);
    this.log = log || (() => {});
    /** @type {Promise<CryptoKey>|null} */
    this.keyP = null;
    /** @type {any} */
    this.index = null;
    /** @type {number[]} */
    this.tests = [];
    this.ticking = false;
  }

  // ── sealing ───────────────────────────────────────────────────────────────

  key() {
    if (!this.keyP) {
      this.keyP = (async () => {
        let s = await this.storage.get('gpreminder:secret');
        if (typeof s !== 'string') { s = bytesToBase64(randomBytes(32)); await this.storage.put('gpreminder:secret', s); }
        return crypto.subtle.importKey('raw', /** @type {Uint8Array<ArrayBuffer>} */ (base64ToBytes(s)), 'AES-GCM', false, ['encrypt', 'decrypt']);
      })().catch((err) => { this.keyP = null; throw err; });
    }
    return this.keyP;
  }

  /** @param {string} part @param {any} record */
  async seal(part, record) {
    const body = enc.encode(JSON.stringify(record));
    const iv = randomBytes(12);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(`gpr1|${part}`) },
      await this.key(), pad(body, Math.ceil((body.length + 4) / SEAL_PAD) * SEAL_PAD)));
    return `${bytesToBase64(iv)}.${bytesToBase64(ct)}`;
  }

  /** @param {string} part */
  async open(part) {
    try {
      const box = await this.storage.get(`gpreminder:p:${part}`);
      if (typeof box !== 'string') return null;
      const [ivB, ctB] = box.split('.');
      const iv = base64ToBytes(ivB); const ct = base64ToBytes(ctB);
      if (!iv || !ct) return null;
      const pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(`gpr1|${part}`) }, await this.key(), ct));
      const body = unpad(pt);
      return body ? JSON.parse(new TextDecoder().decode(body)) : null;
    } catch {
      return null;
    }
  }

  // ── the index ─────────────────────────────────────────────────────────────

  /** A fresh index for a season. @param {string} season */
  static blank(season) {
    return { season, parts: {}, done: {}, day: { date: '', sent: 0 }, count: blankCounts(null) };
  }

  async load() {
    if (!this.index) {
      const stored = await this.storage.get(INDEX);
      if (stored && typeof stored === 'object' && stored.parts) {
        // An index from before the race-week reminder: a part {n, next, sending} owed the build-day
        // reminder only; it now owes both (it is a build-day sign-up's address).
        for (const [part, meta] of Object.entries(stored.parts)) {
          if (meta && typeof meta === 'object' && 'n' in meta) stored.parts[part] = { build: { n: meta.n || 0, next: meta.next || 0, ...(meta.sending ? { sending: true } : {}) }, race: { n: 0, next: 0 } };
        }
        if (!stored.count) stored.count = { build: { sent: stored.sent || 0, failed: stored.failed || 0, lastAt: stored.lastAt || null }, race: { sent: 0, failed: 0, lastAt: null } };
        stored.count = blankCounts(stored);
        delete stored.sent; delete stored.failed; delete stored.lastAt;
        stored.done = stored.done && typeof stored.done === 'object' ? stored.done : {};
        this.index = stored;
      } else {
        this.index = GpReminder.blank('');
      }
    }
    return this.index;
  }

  async saveIndex() { await this.storage.put(INDEX, this.index); }

  /** The season now, and whether the index is for it (a new season starts a fresh index). */
  async season() {
    const { season } = await this.grandPrix().season();
    const ix = await this.load();
    if (ix.season !== season.season) {
      for (const part of Object.keys(ix.parts)) await this.storage.delete(`gpreminder:p:${part}`);
      this.index = GpReminder.blank(season.season);
      await this.saveIndex();
    }
    return season;
  }

  /** The address box and its reminders deleted. @param {string} part */
  async drop(part) {
    const ix = await this.load();
    delete ix.parts[part];
    await this.storage.delete(`gpreminder:p:${part}`);
  }

  /**
   * Which reminders a sign-up is owed now: build (ticked, build day not started), race (race day
   * not started). @param {{ build: boolean }} entry @param {Season} season
   * @returns {Kind[]}
   */
  owed(entry, season) {
    const t = this.now();
    /** @type {Kind[]} */
    const kinds = [];
    if (entry.build && t < buildStartsAt(season)) kinds.push('build');
    if (t < raceStartsAt(season)) kinds.push('race');
    return kinds;
  }

  /**
   * A part owes exactly these reminders (less any already done; a reminder in its tries keeps its
   * state). None left = its box is deleted. @param {string} part @param {Kind[]} kinds
   */
  async owe(part, kinds) {
    const ix = await this.load();
    const meta = ix.parts[part] || {};
    /** @type {any} */
    const next = {};
    for (const k of kinds) if (!ix.done[`${part}|${k}`]) next[k] = meta[k] || { n: 0, next: 0 };
    if (Object.keys(next).length) ix.parts[part] = next;
    else await this.drop(part);
  }

  /** The box sealed and its reminders owed. @param {string} part @param {any} record @param {Kind[]} kinds */
  async put(part, record, kinds) {
    const ix = await this.load();
    if (!kinds.some((k) => !ix.done[`${part}|${k}`])) { await this.drop(part); return; }
    await this.storage.put(`gpreminder:p:${part}`, await this.seal(part, record));
    await this.owe(part, kinds);
  }

  /** A reminder sent or given up: never owed again; the box goes once it owes nothing. @param {string} part @param {Kind} kind */
  async finish(part, kind) {
    const ix = await this.load();
    ix.done[`${part}|${kind}`] = 1;
    const meta = ix.parts[part];
    if (!meta) return;
    delete meta[kind];
    if (!Object.keys(meta).length) await this.drop(part);
  }

  // ── the hooks (one line each in grandprix.js and gplookup.js) ────────────

  /**
   * After a create or an edit: the address typed kept sealed (no names) for the reminders the
   * sign-up is owed; build day unticked = no build-day reminder for any of its addresses. Never throws.
   * @param {{ id: string, build: boolean }} entry @param {{ email?: string, key?: string } | null | undefined} mail
   */
  async signedUp(entry, mail) {
    try {
      const season = await this.season();
      const kinds = this.owed(entry, season);
      if (!kinds.length) { await this.forget(entry.id); return; }
      const ix = await this.load();
      for (const who of ['typed', 'home']) if (ix.parts[`${entry.id}|${who}`]) await this.owe(`${entry.id}|${who}`, kinds);
      const email = cleanEmail(mail?.email);
      if (email) {
        const home = await this.open(`${entry.id}|home`);
        if (home && home.to.includes(email.toLowerCase())) await this.drop(`${entry.id}|typed`);
        else await this.put(`${entry.id}|typed`, { to: [email] }, kinds);
      } else if (mail && ix.parts[`${entry.id}|home`]) await this.drop(`${entry.id}|typed`);   // taken out of the form: the ones on file get it
      await this.saveIndex();
      await this.arm();
    } catch (err) { console.error('[gpreminder] could not keep the reminder', err); }
  }

  /**
   * After /lookup/confirm: the family's on-file addresses (the household box) and the names that
   * confirmation lists, kept sealed for the sign-up's reminders. Never throws.
   * @param {{ id: string, build: boolean, cars: { n: number | null }[] }} entry @param {{ e: string[], k: { p: string, n: string }[] }} hh @param {string[]} picks
   */
  async onFile(entry, hh, picks) {
    try {
      const season = await this.season();
      const kinds = this.owed(entry, season);
      if (!kinds.length) return;
      const to = [...new Set(hh.e.map((e) => cleanEmail(e).toLowerCase()).filter(Boolean))].slice(0, TO_MAX);
      if (!to.length) return;
      const names = [hh.k[0], ...hh.k.slice(1).filter((k) => picks.includes(k.p))].filter(Boolean).map((k) => String(k.n).slice(0, 80)).slice(0, NAMES_MAX);
      await this.put(`${entry.id}|home`, { to, names, cars: entry.cars.map((c) => c.n) }, kinds);
      const typed = await this.open(`${entry.id}|typed`);
      if (typed && to.includes(String(typed.to[0]).toLowerCase())) await this.drop(`${entry.id}|typed`);
      await this.saveIndex();
      await this.arm();
    } catch (err) { console.error('[gpreminder] could not keep the reminder', err); }
  }

  /** Cancel: every sealed address of this sign-up deleted. @param {string} id */
  async forget(id) {
    const ix = await this.load();
    if (!ix.parts[`${id}|typed`] && !ix.parts[`${id}|home`]) return;
    await this.drop(`${id}|typed`);
    await this.drop(`${id}|home`);
    await this.saveIndex();
  }

  /** Every sealed address deleted (race day has started; the season's sign-ups cleared or purged). */
  async forgetAll() {
    const ix = await this.load();
    const parts = Object.keys(ix.parts);
    for (const part of parts) await this.drop(part);
    if (parts.length) await this.saveIndex();
    return parts.length;
  }

  /** Build day has started: no part owes the build-day reminder any more (one that owes nothing else goes). */
  async buildDayStarted() {
    const ix = await this.load();
    let changed = false;
    for (const [part, meta] of Object.entries(ix.parts)) {
      if (!meta.build) continue;
      delete meta.build; changed = true;
      if (!Object.keys(meta).length) await this.drop(part);
    }
    if (changed) await this.saveIndex();
  }

  // ── the alarm ─────────────────────────────────────────────────────────────

  /** When the alarm should next run for us, or null. */
  async wake() {
    const ix = await this.load();
    const parts = Object.values(ix.parts);
    if (!parts.length) return null;
    const { season } = await this.grandPrix().season();
    const t = this.now();
    if (t >= raceStartsAt(season)) return t;
    if (t >= buildStartsAt(season) && parts.some((p) => p.build)) return t;
    if (ix.day.date === churchDate(t) && ix.day.sent >= GP_REMINDERS_PER_DAY) return churchMs(addDays(ix.day.date, 1), '00:01');
    /** @type {number[]} */
    const times = [];
    for (const p of parts) for (const k of GP_REMINDER_KINDS) if (p[k]) times.push(Math.max(sendsAt(k, season), p[k].next || 0));
    return times.length ? Math.min(...times) : null;
  }

  /** Pull the Durable Object's alarm EARLIER to our time (never later). Never throws. */
  async arm() {
    try {
      const alarms = this.alarms();
      const wake = await this.wake();
      if (!alarms || wake === null) return false;
      const t = this.now(); const want = Math.max(wake, t + 1000);
      const at = await alarms.get();
      if (typeof at === 'number' && at > t && at <= want) return false;
      await alarms.set(want);
      return true;
    } catch (err) { console.error('[gpreminder] could not set the alarm', err); return false; }
  }

  /**
   * The alarm's part: past race day's start every address is deleted, past build day's start the
   * build-day reminder is off; from each reminder's time, up to GP_REMINDERS_PER_TICK messages.
   * Never throws. @returns {Promise<number>} messages sent
   */
  async tick() {
    if (this.ticking) return 0;
    this.ticking = true;
    let sent = 0;
    try {
      const ix = await this.load();
      if (!Object.keys(ix.parts).length) return 0;
      const season = await this.season();
      const t = this.now();
      if (t >= raceStartsAt(season)) { await this.forgetAll(); return 0; }
      if (t >= buildStartsAt(season)) await this.buildDayStarted();
      if (!GP_REMINDER_KINDS.some((k) => t >= sendsAt(k, season))) return 0;
      const cm = this.mail();
      if (!cm || !cm.configured()) return 0;
      const doc = await this.grandPrix().list(season.season);
      outer: for (const part of Object.keys(this.index.parts)) {
        for (const kind of GP_REMINDER_KINDS) {
          const meta = this.index.parts[part]?.[kind];
          if (!meta) continue;
          if (sent >= GP_REMINDERS_PER_TICK) break outer;
          if (this.now() < sendsAt(kind, season)) continue;
          const today = churchDate(this.now());
          if (this.index.day.date !== today) this.index.day = { date: today, sent: 0 };
          if (this.index.day.sent >= GP_REMINDERS_PER_DAY) break outer;
          const count = this.index.count[kind];
          if (meta.sending) { await this.finish(part, kind); count.failed += 1; await this.saveIndex(); continue; }   // a send cut off: unknown, never again
          if (meta.next && this.now() < meta.next) continue;
          const id = part.split('|')[0];
          const entry = doc.data.list.find((/** @type {any} */ e) => e.id === id && !e.cancelled);
          const rec = entry && (kind === 'race' || entry.build) ? await this.open(part) : null;
          if (!rec || !Array.isArray(rec.to) || !rec.to.length) {
            if (!entry || !rec) await this.drop(part);   // gone, cancelled, or no box: nothing to keep
            else await this.owe(part, GP_REMINDER_KINDS.filter((k) => k !== kind && this.index.parts[part]?.[k]));
            await this.saveIndex();
            if (!entry || !rec) continue outer;
            continue;
          }
          // Marked before Microsoft is asked.
          meta.n = (meta.n || 0) + 1; meta.sending = true; this.index.day.sent += 1;
          await this.saveIndex();
          const sameCars = Array.isArray(rec.cars) && rec.cars.length === entry.cars.length && rec.cars.every((/** @type {any} */ n, /** @type {number} */ i) => n === entry.cars[i].n);
          const names = part.endsWith('|home') && sameCars && Array.isArray(rec.names) ? rec.names : [];
          const m = kind === 'build' ? reminderMail({ season, cars: entry.cars, names }) : raceReminderMail({ season, cars: entry.cars, names });
          const r = await this.send(cm, rec.to, m);
          if (r.ok) { await this.finish(part, kind); count.sent += 1; count.lastAt = new Date(this.now()).toISOString(); sent += 1; }
          else if (r.status === 0 || meta.n >= GP_REMINDER_TRIES) { await this.finish(part, kind); count.failed += 1; this.log(`[gpreminder] a ${kind} reminder was not sent (${r.status})`); }
          else { meta.sending = false; meta.next = this.now() + GP_REMINDER_RETRY_MS; this.log(`[gpreminder] Microsoft refused a ${kind} reminder (${r.status}); trying again`); }
          await this.saveIndex();
        }
      }
    } catch (err) { console.error('[gpreminder] the reminders failed', err); } finally { this.ticking = false; }
    return sent;
  }

  /** @param {any} cm @param {string[]} to @param {{ subject: string, html: string }} m */
  async send(cm, to, m) {
    try {
      return await cm.graph('POST', `/users/${encodeURIComponent(cm.from())}/sendMail`, {
        saveToSentItems: false,   // nothing in Sent Items: the Awana mailbox gets its one copy as the bcc (gpbcc.js)
        message: withBcc({ subject: m.subject, body: { contentType: 'html', content: m.html }, toRecipients: to.map((address) => ({ emailAddress: { address } })) }),
      });
    } catch { return { ok: false, status: 0 }; }
  }

  /** The cron: past race day's start nothing is kept, past build day's start no build-day reminder; then the alarm armed. */
  async purge() {
    const ix = await this.load();
    if (Object.keys(ix.parts).length) {
      const { season } = await this.grandPrix().season();
      if (this.now() >= raceStartsAt(season)) await this.forgetAll();
      else if (this.now() >= buildStartsAt(season)) await this.buildDayStarted();
    }
    await this.arm();
  }

  // ── the leaders' card ─────────────────────────────────────────────────────

  /** One reminder's line. @param {Kind} kind @param {Season} season */
  line(kind, season) {
    const ix = this.index;
    const waiting = new Set(Object.entries(ix.parts).filter(([, m]) => m[kind]).map(([p]) => p.split('|')[0])).size;
    const at = sendsAt(kind, season);
    const t = this.now();
    const { sent, failed } = ix.count[kind];
    const state = t >= owedUntil(kind, season) ? 'past' : t >= at ? (waiting ? 'sending' : 'done') : 'waiting';
    const name = kind === 'build' ? 'Build-day reminders' : 'Race-week reminders';
    const when = kind === 'build' ? reminderWhenWords(season) : raceReminderWhenWords(season);
    const day = kind === 'build' ? dayWords(addDays(season.build.date, -reminderDays(season)), { short: true })
      : dateWords(addDays(season.race.date, -raceReminderDays(season)), { short: true });
    const words = state === 'waiting' ? `${name}: ${waiting} waiting, sends ${when}`
      : state === 'sending' ? `${name}: ${sent} sent, ${waiting} still to go`
        : `${name}: ${sent} sent ${day}`;
    return { waiting, sent, failed, state, words, at: new Date(at).toISOString(), when, days: kind === 'build' ? reminderDays(season) : raceReminderDays(season) };
  }

  /** GET /v1/grandprix/reminders: counts and the times only, never an address. */
  async status() {
    const season = await this.season();
    await this.load();
    return {
      ...this.line('build', season),
      race: this.line('race', season),
      zone: GP_TIME_ZONE,
      mail: Boolean(this.mail()?.configured()), to: this.mail()?.from() || '',
    };
  }

  /** POST /v1/grandprix/reminders/test {kind?}: the reminder, made up, to the Awana mailbox. @param {any} [body] */
  async test(body) {
    const cm = this.mail();
    if (!cm || !cm.configured()) return fail('The email is not set up.', 503, { reason: 'not-configured' });
    const t = this.now();
    while (this.tests.length && t - this.tests[0] >= 60 * 60 * 1000) this.tests.shift();
    if (this.tests.length >= GP_REMINDER_TESTS_PER_HOUR) return fail('That’s enough tests for an hour.', 429, { reason: 'busy' });
    this.tests.push(t);
    const { season } = await this.grandPrix().season();
    const race = body?.kind === 'race';
    const cars = [{ n: 12, league: 'junior' }, { n: 57, league: 'senior' }, ...(race ? [{ n: 104, league: 'adult', fee: true }] : [])];
    const m = race ? raceReminderMail({ season, cars }) : reminderMail({ season, cars });
    const r = await this.send(cm, [cm.from()], { ...m, subject: `Test: ${m.subject}` });
    if (!r.ok) return fail('Microsoft did not take it. Try again in a minute.', 502, { reason: 'graph', status: r.status });
    return json({ ok: true, to: cm.from() });
  }
}

/** @param {import('./registry.js').Registry} registry @param {any} core the SyncCore */
export function mountGpReminder(registry, core) {
  registry.add('GET', '/v1/grandprix/reminders', 'session', async () => json(await core.gpReminder.status()));
  registry.add('POST', '/v1/grandprix/reminders/test', 'session', async ({ body }) => core.gpReminder.test(await body().catch(() => ({}))));
}
