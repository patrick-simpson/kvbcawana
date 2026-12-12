// @ts-check
// The Grand Prix build-day reminder (owner 2026-12-11: "if they said they are going to build
// day, send them a reminder email the week before about build day. Also mention that build day
// is parent-led, for safety purposes. Please make sure that children are not running, and are
// highly supervised."; docs/GRAND-PRIX-SIGNUP.md "The build-day reminder", routes.md 10.32).
//
// One reminder per sign-up with build day ticked, sent `season.reminderDaysBefore` (default 7)
// days before build day at 10:00 AM Eastern (DST-correct: shared/grandPrix.js churchMs), started
// by the Durable Object's OWN alarm (never a GitHub schedule; the alarm() in sync.js calls
// tick() then arm(), which only ever pulls the alarm EARLIER, like clubmail.js send later; the
// cron arms it again as the safety net).
//
// THE ONE EXCEPTION to "the Worker never keeps a parent's email" (docs/GRAND-PRIX-SIGNUP.md):
// for a build-day sign-up only, the address(es) the reminder goes to are kept SEALED until it is
// sent. AES-256-GCM under a Worker-only key made on first use and kept in storage (like
// gplookup.js's secret), AAD = the part's name. Never logged, never answered. Deleted when the
// reminder is sent (or given up), when build day is unticked in an edit, on cancel, and at the
// start of build day, whichever comes first (and with the season's sign-ups: a sign-up no longer
// in the list is dropped at its turn).
//
// Two kinds of part per sign-up:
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
//   gpreminder:index       {season, parts: {<id>|<kind>: {n, next, sending?}}, day: {date, sent}, sent, failed, lastAt}
//   gpreminder:p:<id>|<kind>  'iv.ct' (the sealed {to: [...], names?: [...], cars?: [...]})
//
// Once only: a part is marked `sending` (and its try counted) BEFORE Microsoft is asked. An
// answer of no network (status 0) or a restart in the middle is UNKNOWN and never sent again; a
// definite refusal is tried again GP_REMINDER_RETRY_MS later, at most GP_REMINDER_TRIES times.

import { fail, json } from './http.js';
import { randomBytes } from './crypto.js';
import { base64ToBytes, bytesToBase64, pad, unpad } from '../../shared/cloud-crypto.js';
import {
  GP_BUILD_SAFETY, GP_PAGE, GP_TIME_ZONE, addDays, churchDate, churchMs, cleanEmail, dayWords, timeWords,
} from '../../shared/grandPrix.js';

/** Days before build day the reminder goes, when the season does not say. */
export const GP_REMINDER_DAYS_DEFAULT = 7;
/** The time of day it goes (Eastern). */
export const GP_REMINDER_AT = '10:00';
/** Tries per part (a definite refusal is tried again; an unknown answer never). */
export const GP_REMINDER_TRIES = 3;
/** Between tries: three tries within the hour. */
export const GP_REMINDER_RETRY_MS = 15 * 60 * 1000;
/** Messages a church day at most (the rest wait for the next day, until build day starts). */
export const GP_REMINDERS_PER_DAY = 300;
/** Messages one alarm tick sends (the rest on the next tick, a second later). */
export const GP_REMINDERS_PER_TICK = 5;
/** "Send a test to me": a few an hour. */
export const GP_REMINDER_TESTS_PER_HOUR = 5;
/** On-file addresses kept for one sign-up, and names. */
const TO_MAX = 4;
const NAMES_MAX = 12;
const SEAL_PAD = 1024;
const INDEX = 'gpreminder:index';
const enc = new TextEncoder();

/** @typedef {import('../../shared/grandPrix.js').Season} Season */

/** The season's days-before setting (1-21), else 7. @param {any} season */
export function reminderDays(season) {
  const d = season?.reminderDaysBefore;
  return Number.isInteger(d) && d >= 1 && d <= 21 ? d : GP_REMINDER_DAYS_DEFAULT;
}

/** When the reminder goes: build day less the days, 10:00 AM at the church. @param {Season} season */
export function reminderAt(season) {
  return churchMs(addDays(season.build.date, -reminderDays(season)), GP_REMINDER_AT);
}

/** When build day starts: every sealed address is gone by then. @param {Season} season */
export function buildStartsAt(season) {
  return churchMs(season.build.date, season.build.from);
}

/** "Sat, Feb 27 at 10 AM". @param {Season} season */
export function reminderWhenWords(season) {
  return `${dayWords(addDays(season.build.date, -reminderDays(season)), { short: true })} at ${timeWords(GP_REMINDER_AT)}`;
}

/** @param {unknown} s */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);

/**
 * The reminder: subject, plain text and HTML, in gpMail's look. `names` only for the family's
 * on-file addresses; a typed address gets none.
 * @param {{ season: Season, cars: { n: number | null, league: string }[], names?: string[] }} m
 */
export function reminderMail({ season, cars, names = [] }) {
  const league = (/** @type {string} */ id) => season.leagues.find((l) => l.id === id)?.name || '';
  const days = reminderDays(season);
  const subject = days === 7 ? 'Build day is next Saturday' : `Build day is ${dayWords(season.build.date)}`;
  const when = `${dayWords(season.build.date)}, ${timeWords(season.build.from)} to ${timeWords(season.build.to)}`;
  const where = `${season.build.where}, Kennebec Valley Baptist Church`;
  const carLines = cars.map((c) => `${typeof c.n === 'number' ? `Car #${c.n}` : 'Car number given at check-in'}: ${league(c.league)} league`);
  const namesLine = names.length ? `Signed up: ${names.join(', ')}.` : '';
  const linkLine = 'Open the link in your confirmation email to see or change your sign-up.';
  const awayLine = `Can’t make it? You can build at home and check your car in on ${dayWords(season.checkin.date, { short: true })} or race day by ${timeWords(season.checkin.raceDayBy)}.`;
  const text = [
    'Build day for the Awana Grand Prix is coming up.', '',
    `When: ${when}`, `Where: ${where}`, '',
    ...(namesLine ? [namesLine, ''] : []),
    ...carLines, '',
    `Please note: ${GP_BUILD_SAFETY}`, '',
    linkLine, '', awayLine, '',
    'Kennebec Valley Baptist Church Awana', GP_PAGE, '',
  ].join('\n');
  const RED = '#EF494A'; const INK = '#1E1E22'; const SUN = '#FFF4CC';
  const chips = cars.map((c) => `<td style="padding:4px"><div style="background:${INK};color:#fff;border-radius:12px;padding:10px 14px;text-align:center;font-family:Arial,Helvetica,sans-serif"><div style="font-size:12px;letter-spacing:1px">CAR</div><div style="font-size:${typeof c.n === 'number' ? '32px' : '13px'};font-weight:bold;line-height:1">${typeof c.n === 'number' ? `#${esc(c.n)}` : 'Given at check-in'}</div><div style="font-size:12px">${esc(league(c.league))}</div></div></td>`).join('');
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f4">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4"><tr><td align="center" style="padding:16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fff;border-radius:16px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:${INK}">
<tr><td style="background:${INK};color:#fff;padding:14px 20px;font-weight:bold;font-style:italic;letter-spacing:2px;font-size:14px">AWANA GRAND PRIX ${esc(season.season)}</td></tr>
<tr><td style="background:${RED};color:#fff;padding:22px 20px"><div style="font-size:30px;font-weight:bold;line-height:1.1">${esc(subject)}</div><div style="font-size:16px;margin-top:6px">${esc(when)}</div><div style="font-size:16px">${esc(where)}</div></td></tr>
<tr><td style="padding:16px 20px 0"><div style="background:${SUN};border:2px solid ${INK};border-radius:12px;padding:14px 16px;font-size:16px;line-height:1.45"><b>Please note:</b> ${esc(GP_BUILD_SAFETY)}</div></td></tr>
${namesLine ? `<tr><td style="padding:16px 20px 0;font-size:16px"><b>${esc(namesLine)}</b></td></tr>` : ''}
<tr><td style="padding:16px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>${chips}</tr></table></td></tr>
<tr><td style="padding:0 20px 8px;font-size:15px;line-height:1.5"><p style="margin:0 0 8px">${esc(linkLine)}</p><p style="margin:0 0 8px">${esc(awayLine)}</p></td></tr>
<tr><td style="padding:8px 20px 20px;font-size:13px;color:#555">Kennebec Valley Baptist Church Awana &middot; <a href="${GP_PAGE}" style="color:#555">${GP_PAGE}</a></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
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

  async load() {
    if (!this.index) {
      const stored = await this.storage.get(INDEX);
      this.index = stored && typeof stored === 'object' && stored.parts ? stored : { season: '', parts: {}, day: { date: '', sent: 0 }, sent: 0, failed: 0, lastAt: null };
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
      this.index = { season: season.season, parts: {}, day: { date: '', sent: 0 }, sent: 0, failed: 0, lastAt: null };
      await this.saveIndex();
    }
    return season;
  }

  /** @param {string} part */
  async drop(part) {
    const ix = await this.load();
    delete ix.parts[part];
    await this.storage.delete(`gpreminder:p:${part}`);
  }

  /** @param {string} part @param {any} record */
  async put(part, record) {
    const ix = await this.load();
    await this.storage.put(`gpreminder:p:${part}`, await this.seal(part, record));
    ix.parts[part] = { n: 0, next: 0 };
  }

  // ── the hooks (one line each in grandprix.js and gplookup.js) ────────────

  /**
   * After a create or an edit: build day unticked = every address of this sign-up deleted; ticked
   * with a typed address = that address kept sealed (no names). Never throws.
   * @param {{ id: string, build: boolean }} entry @param {{ email?: string } | null | undefined} mail
   */
  async signedUp(entry, mail) {
    try {
      const season = await this.season();
      if (!entry.build || this.now() >= buildStartsAt(season)) { await this.forget(entry.id); return; }
      const email = cleanEmail(mail?.email);
      if (!email) return;
      const home = await this.open(`${entry.id}|home`);
      if (home && home.to.includes(email.toLowerCase())) { await this.drop(`${entry.id}|typed`); await this.saveIndex(); return; }
      await this.put(`${entry.id}|typed`, { to: [email] });
      await this.saveIndex();
      await this.arm();
    } catch (err) { console.error('[gpreminder] could not keep the reminder', err); }
  }

  /**
   * After /lookup/confirm: the family's on-file addresses (the household box) and the names that
   * confirmation lists, kept sealed for a build-day sign-up. Never throws.
   * @param {{ id: string, build: boolean, cars: { n: number | null }[] }} entry @param {{ e: string[], k: { p: string, n: string }[] }} hh @param {string[]} picks
   */
  async onFile(entry, hh, picks) {
    try {
      const season = await this.season();
      if (!entry.build || this.now() >= buildStartsAt(season)) return;
      const to = [...new Set(hh.e.map((e) => cleanEmail(e).toLowerCase()).filter(Boolean))].slice(0, TO_MAX);
      if (!to.length) return;
      const names = [hh.k[0], ...hh.k.slice(1).filter((k) => picks.includes(k.p))].filter(Boolean).map((k) => String(k.n).slice(0, 80)).slice(0, NAMES_MAX);
      await this.put(`${entry.id}|home`, { to, names, cars: entry.cars.map((c) => c.n) });
      const typed = await this.open(`${entry.id}|typed`);
      if (typed && to.includes(String(typed.to[0]).toLowerCase())) await this.drop(`${entry.id}|typed`);
      await this.saveIndex();
      await this.arm();
    } catch (err) { console.error('[gpreminder] could not keep the reminder', err); }
  }

  /** Cancel, build day unticked: every sealed address of this sign-up deleted. @param {string} id */
  async forget(id) {
    const ix = await this.load();
    if (!ix.parts[`${id}|typed`] && !ix.parts[`${id}|home`]) return;
    await this.drop(`${id}|typed`);
    await this.drop(`${id}|home`);
    await this.saveIndex();
  }

  /** Every sealed address deleted (build day has started). */
  async forgetAll() {
    const ix = await this.load();
    const parts = Object.keys(ix.parts);
    for (const part of parts) await this.drop(part);
    if (parts.length) await this.saveIndex();
    return parts.length;
  }

  // ── the alarm ─────────────────────────────────────────────────────────────

  /** When the alarm should next run for us, or null. */
  async wake() {
    const ix = await this.load();
    const parts = Object.values(ix.parts);
    if (!parts.length) return null;
    const { season } = await this.grandPrix().season();
    const t = this.now();
    if (t >= buildStartsAt(season)) return t;
    if (ix.day.date === churchDate(t) && ix.day.sent >= GP_REMINDERS_PER_DAY) return churchMs(addDays(ix.day.date, 1), '00:01');
    const at = reminderAt(season);
    return Math.min(...parts.map((p) => Math.max(at, p.next || 0)));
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
   * The alarm's part: past build day's start every address is deleted; from the reminder's time,
   * up to GP_REMINDERS_PER_TICK messages. Never throws. @returns {Promise<number>} messages sent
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
      if (t >= buildStartsAt(season)) { await this.forgetAll(); return 0; }
      if (t < reminderAt(season)) return 0;
      const cm = this.mail();
      if (!cm || !cm.configured()) return 0;
      const doc = await this.grandPrix().list(season.season);
      for (const [part, meta] of Object.entries(ix.parts)) {
        if (sent >= GP_REMINDERS_PER_TICK) break;
        const today = churchDate(this.now());
        if (ix.day.date !== today) ix.day = { date: today, sent: 0 };
        if (ix.day.sent >= GP_REMINDERS_PER_DAY) break;
        if (meta.sending) { await this.drop(part); ix.failed += 1; await this.saveIndex(); continue; }   // a send cut off: unknown, never again
        if (meta.next && this.now() < meta.next) continue;
        const id = part.split('|')[0];
        const entry = doc.data.list.find((/** @type {any} */ e) => e.id === id && !e.cancelled);
        const rec = entry && entry.build ? await this.open(part) : null;
        if (!rec || !Array.isArray(rec.to) || !rec.to.length) { await this.drop(part); await this.saveIndex(); continue; }
        // Marked before Microsoft is asked.
        meta.n = (meta.n || 0) + 1; meta.sending = true; ix.day.sent += 1;
        await this.saveIndex();
        const sameCars = Array.isArray(rec.cars) && rec.cars.length === entry.cars.length && rec.cars.every((/** @type {any} */ n, /** @type {number} */ i) => n === entry.cars[i].n);
        const names = part.endsWith('|home') && sameCars && Array.isArray(rec.names) ? rec.names : [];
        const r = await this.send(cm, rec.to, reminderMail({ season, cars: entry.cars, names }));
        if (r.ok) { await this.drop(part); ix.sent += 1; ix.lastAt = new Date(this.now()).toISOString(); sent += 1; }
        else if (r.status === 0 || meta.n >= GP_REMINDER_TRIES) { await this.drop(part); ix.failed += 1; this.log(`[gpreminder] a reminder was not sent (${r.status})`); }
        else { meta.sending = false; meta.next = this.now() + GP_REMINDER_RETRY_MS; this.log(`[gpreminder] Microsoft refused a reminder (${r.status}); trying again`); }
        await this.saveIndex();
      }
    } catch (err) { console.error('[gpreminder] the reminders failed', err); } finally { this.ticking = false; }
    return sent;
  }

  /** @param {any} cm @param {string[]} to @param {{ subject: string, html: string }} m */
  async send(cm, to, m) {
    try {
      return await cm.graph('POST', `/users/${encodeURIComponent(cm.from())}/sendMail`, {
        saveToSentItems: false,   // no parent's address or child's name is left in the shared mailbox
        message: { subject: m.subject, body: { contentType: 'html', content: m.html }, toRecipients: to.map((address) => ({ emailAddress: { address } })) },
      });
    } catch { return { ok: false, status: 0 }; }
  }

  /** The cron: past build day's start nothing is kept; then the alarm armed. */
  async purge() {
    const ix = await this.load();
    if (Object.keys(ix.parts).length) {
      const { season } = await this.grandPrix().season();
      if (this.now() >= buildStartsAt(season)) await this.forgetAll();
    }
    await this.arm();
  }

  // ── the leaders' card ─────────────────────────────────────────────────────

  /** GET /v1/grandprix/reminders: counts and the time only, never an address. */
  async status() {
    const season = await this.season();
    const ix = await this.load();
    const waiting = new Set(Object.keys(ix.parts).map((p) => p.split('|')[0])).size;
    const at = reminderAt(season);
    const t = this.now();
    const when = reminderWhenWords(season);
    const state = t >= buildStartsAt(season) ? 'past' : t >= at ? (waiting ? 'sending' : 'done') : 'waiting';
    const words = state === 'waiting' ? `Build-day reminders: ${waiting} waiting · sends ${when}`
      : state === 'sending' ? `Build-day reminders: ${ix.sent} sent, ${waiting} still to go`
        : `Build-day reminders: ${ix.sent} sent ${dayWords(addDays(season.build.date, -reminderDays(season)), { short: true })}`;
    return {
      waiting, sent: ix.sent, failed: ix.failed, state, words,
      at: new Date(at).toISOString(), when, days: reminderDays(season), zone: GP_TIME_ZONE,
      mail: Boolean(this.mail()?.configured()), to: this.mail()?.from() || '',
    };
  }

  /** POST /v1/grandprix/reminders/test: the reminder, made up, to the Awana mailbox. */
  async test() {
    const cm = this.mail();
    if (!cm || !cm.configured()) return fail('The email is not set up.', 503, { reason: 'not-configured' });
    const t = this.now();
    while (this.tests.length && t - this.tests[0] >= 60 * 60 * 1000) this.tests.shift();
    if (this.tests.length >= GP_REMINDER_TESTS_PER_HOUR) return fail('That’s enough tests for an hour.', 429, { reason: 'busy' });
    this.tests.push(t);
    const { season } = await this.grandPrix().season();
    const m = reminderMail({ season, cars: [{ n: 12, league: 'junior' }, { n: 57, league: 'senior' }] });
    const r = await this.send(cm, [cm.from()], { ...m, subject: `Test: ${m.subject}` });
    if (!r.ok) return fail('Microsoft did not take it. Try again in a minute.', 502, { reason: 'graph', status: r.status });
    return json({ ok: true, to: cm.from() });
  }
}

/** @param {import('./registry.js').Registry} registry @param {any} core the SyncCore */
export function mountGpReminder(registry, core) {
  registry.add('GET', '/v1/grandprix/reminders', 'session', async () => json(await core.gpReminder.status()));
  registry.add('POST', '/v1/grandprix/reminders/test', 'session', async () => core.gpReminder.test());
}

