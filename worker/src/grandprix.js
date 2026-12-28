// @ts-check
// The Grand Prix sign-up (owner 2026-12-11; docs/GRAND-PRIX-SIGNUP.md, routes.md 10.30).
// A public page (awana.kvbchurch.org/grandprix/) where ANY family signs up racers; leaders
// read the list in /settings.
//
// WHAT THIS WORKER SEES. Every sign-up arrives as two copies sealed IN THE PARENT'S BROWSER:
// the leaders' copy (to the Grand Prix public key, whose private half is sealed to the
// history key) and the parent's copy (to a key that lives only in the private link's
// #fragment). In plain it sees only: each racer's league and whether that racer pays the adult
// fee (never a name or an age), the build-day tick, and the times. It
// assigns the car numbers (sequential per season, never reused). The parent's email address
// and the private link (to put in the confirmation email) arrive in the create and edit
// requests, are used once in memory and are NEVER stored here, logged or answered. The token is
// kept as SHA-256 only. A change's email also goes to the family's addresses on file, which
// gpreminder.js keeps sealed: opened for that send, and to show the link's holder their masks.
//
// Storage:
//   gp:key            {pub, kid, sealed, at, by}  the Grand Prix key (private half sealed to history:pub)
//   gp:season         {rev, season, open, at, by}  the dates, leagues, deadline; open = the leaders' switch
//   gp:list:<season>  {scheme: 2, next: {junior, senior, adult}, list: [{id, tokenHash, cars: [{n (null = given at check-in), league, fee}], build, at, changedAt, mails, mailed?, cancelled?}]}  (mailed: how its last email went, a word)
//   gp:s:<id>         {leaders, parent}  the two sealed copies (ciphertext only); deleted on cancel and purge
//
// Limits are named below (and in shared/grandPrix.js); per-network counts are memory only,
// like Send to a TV's (a restart forgets them).

import { Doc } from './doc.js';
import { deviceName } from './device.js';
import { withBcc } from './gpbcc.js';
import { fail, json } from './http.js';
import { netOf } from './netof.js';
import { safeEqual } from './crypto.js';
import { bytesToBase64, kidOf } from '../../shared/cloud-crypto.js';
import { maskEmail } from '../../shared/gpHousehold.js';
import {
  GP_RACERS_MAX, GP_RACERS_PER_SIGNUP, GP_SEASON_DEFAULT, cleanEmail, closesAt, gpMail, icsFor,
  isLeadersWire, isParentWire, isSecret, isSignupId, purgeAt, raceAt, sanitizeSeason, signupState,
} from '../../shared/grandPrix.js';

/** The most a sign-up request may send (bytes): two sealed copies of GP_PAD (24 KiB, base64 about 33 KB each) and a few fields. */
export const GP_BODY_MAX = 96 * 1024;
/**
 * The most the confirmation's own requests may send (/mail, /lookup/confirm). Today's page sends a few
 * fields; one opened before 2026-12-27 still sends the race sheets it made (up to 2.5 MB of PDF as
 * base64). They are read past: never attached, stored or logged, and its email still goes.
 */
export const GP_SHEETS_BODY_MAX = 4 * 1024 * 1024;
/** How long a sign-up waits for Microsoft to take its email: then the page shows the link instead. */
export const GP_MAIL_WAIT_MS = 10_000;
/** New sign-ups from one network in an hour, and in a day (a church Wi-Fi fits). */
export const GP_CREATES_PER_NET_HOUR = 6;
export const GP_CREATES_PER_NET_DAY = 20;
/** New sign-ups from everywhere in an hour. */
export const GP_CREATES_PER_HOUR = 120;
/** Wrong tokens from one network within GP_WRONG_WINDOW_MS that lock that network out of the link routes. */
export const GP_WRONG_TOKEN_MAX = 20;
export const GP_WRONG_WINDOW_MS = 10 * 60 * 1000;
/** Changes to one sign-up in an hour. */
export const GP_EDITS_PER_SIGNUP_HOUR = 30;
/** Confirmation emails one sign-up may cause (the first and three updates). */
export const GP_MAILS_PER_SIGNUP = 4;
/** The sealed Grand Prix key's ciphertext: sealDocument pads to 64 KiB. */
const KEY_CT_MAX = 90000;
// Car numbers (owner 2026-12-11): each league its own range, counted up from the bottom; never
// reused in a season, a cancel or a league change included; a full range gives no number (the
// racer is told it is given at check-in) and never spills into another league's range.
/** @type {Readonly<Record<'junior' | 'senior' | 'adult', readonly [number, number]>>} */
export const GP_CAR_RANGES = Object.freeze({ junior: Object.freeze([1, 49]), senior: Object.freeze([50, 99]), adult: Object.freeze([100, Infinity]) });
/**
 * Numbers never given (owner: "Do not assign anyone the number 66 or 69"). The owner's intent is
 * "no 66/69", so ANY number whose digits contain one of these is skipped too (166, 169, 266, 669...).
 */
export const GP_CAR_SKIP = Object.freeze(['66', '69']);
/** Is this a number a car may carry? @param {number} n */
export const carAllowed = (n) => !GP_CAR_SKIP.some((bad) => String(n).includes(bad));
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const LEAGUES = ['junior', 'senior', 'adult'];
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/** @param {string} s */
async function sha256Hex(s) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Count one event in a sliding list of times; true while under `max` (and counted). @param {number[]} times @param {number} now @param {number} windowMs @param {number} max */
function take(times, now, windowMs, max) {
  while (times.length && now - times[0] >= windowMs) times.shift();
  if (times.length >= max) return false;
  times.push(now);
  return true;
}

export class GrandPrix {
  /**
   * @param {{ storage: any, now: () => number, mail: () => any, log?: (line: string) => void }} deps
   *   mail: the club email (clubmail.js): configured(), from(), graph()
   */
  constructor({ storage, now, mail, log }) {
    this.storage = storage;
    this.now = now;
    this.mail = mail;
    this.log = log || (() => {});
    this.seasonDoc = new Doc(storage, 'gp:season', () => ({ rev: 0, season: sanitizeSeason(GP_SEASON_DEFAULT), open: true, at: null, by: null }));
    /** @type {Map<string, Doc>} */
    this.lists = new Map();
    /** @type {Map<string, { hour: number[], day: number[] }>} */
    this.creates = new Map();
    /** @type {number[]} */
    this.allCreates = [];
    /** @type {Map<string, number[]>} */
    this.wrong = new Map();
    /** @type {Map<string, number[]>} */
    this.edits = new Map();
  }

  async season() {
    await this.seasonDoc.load();
    const d = this.seasonDoc.data;
    return { season: sanitizeSeason(d.season), open: d.open !== false, rev: d.rev, at: d.at, by: d.by };
  }

  /** @param {string} season */
  async list(season) {
    let doc = this.lists.get(season);
    if (!doc) { doc = new Doc(this.storage, `gp:list:${season}`, () => GrandPrix.freshList()); this.lists.set(season, doc); }
    await doc.load();
    // The numbers by league began 2026-12-11, before any real sign-up: an older list starts again.
    if (doc.data.scheme !== 2) { doc.data = GrandPrix.freshList(); await doc.save(); }
    return doc;
  }

  async key() { return (await this.storage.get('gp:key')) || null; }

  static freshList() {
    return { scheme: 2, next: { junior: GP_CAR_RANGES.junior[0], senior: GP_CAR_RANGES.senior[0], adult: GP_CAR_RANGES.adult[0] }, list: [] };
  }

  /**
   * The next number for a league (lowest never given), or null when its range is used up.
   * Synchronous, so two sign-ups never get one number. @param {any} data @param {string} league
   */
  static takeCar(data, league) {
    const range = GP_CAR_RANGES[/** @type {'junior' | 'senior' | 'adult'} */ (league)];
    if (!range) return null;
    let n = Math.max(data.next[league] ?? range[0], range[0]);
    while (n <= range[1] && !carAllowed(n)) n += 1;
    if (n > range[1]) { data.next[league] = n; return null; }
    data.next[league] = n + 1;
    return n;
  }

  /** The leagues whose range is used up. @param {any} data */
  static fullLeagues(data) {
    return /** @type {('junior' | 'senior' | 'adult')[]} */ (['junior', 'senior', 'adult']).filter((l) => {
      const range = GP_CAR_RANGES[l];
      let n = Math.max(data.next[l] ?? range[0], range[0]);
      while (n <= range[1] && !carAllowed(n)) n += 1;
      return n > range[1];
    });
  }

  /** @param {any[]} list */
  static counts(list) {
    const live = list.filter((e) => !e.cancelled);
    // `adults`: Adult League racers who pay the adult fee (the kit decision needs that number).
    const c = { signups: live.length, racers: 0, junior: 0, senior: 0, adult: 0, adults: 0, build: 0, cancelled: list.length - live.length };
    for (const e of live) {
      c.racers += e.cars.length;
      for (const car of e.cars) {
        if (car.league === 'junior' || car.league === 'senior' || car.league === 'adult') c[car.league] += 1;
        if (car.fee) c.adults += 1;
      }
      if (e.build) c.build += 1;
    }
    return c;
  }

  /** The public page's facts. */
  async publicView() {
    const { season, open } = await this.season();
    const key = await this.key();
    const doc = await this.list(season.season);
    const racers = GrandPrix.counts(doc.data.list).racers;
    const st = signupState(season, { now: this.now(), open, keyed: Boolean(key), racers });
    return {
      season, open: st.open, why: st.why,
      closesAt: new Date(closesAt(season)).toISOString(), raceAt: new Date(raceAt(season)).toISOString(),
      pub: key ? key.pub : null, kid: key ? key.kid : null,
      mail: Boolean(this.mail()?.configured()),
    };
  }

  // ── the parent's routes ───────────────────────────────────────────────────

  /** Count a wrong token from this network. @param {string} net */
  wrongToken(net) {
    const t = this.now();
    const list = this.wrong.get(net) || [];
    take(list, t, GP_WRONG_WINDOW_MS, Infinity);
    this.wrong.set(net, list);
  }
  /** @param {string} net */
  locked(net) {
    const list = this.wrong.get(net) || [];
    const t = this.now();
    while (list.length && t - list[0] >= GP_WRONG_WINDOW_MS) list.shift();
    return list.length >= GP_WRONG_TOKEN_MAX;
  }

  /**
   * The sign-up a token opens (its entry and season), or a refusal. Wrong id and wrong token
   * answer alike (404), and both count against the network.
   * @param {string} id @param {string|null} token @param {string} ip
   */
  async byToken(id, token, ip) {
    const net = netOf(ip);
    if (this.locked(net)) return { refusal: fail('Too many tries. Wait ten minutes, then open your link again.', 429, { reason: 'locked' }) };
    const { season, open } = await this.season();
    const doc = await this.list(season.season);
    const entry = isSignupId(id) ? doc.data.list.find((/** @type {any} */ e) => e.id === id && !e.cancelled) : null;
    const ok = entry && isSecret(token) && safeEqual(await sha256Hex(String(token)), entry.tokenHash);
    if (!ok) { this.wrongToken(net); return { refusal: fail('That link does not open a sign-up. It may have been cancelled.', 404, { reason: 'not-found' }) }; }
    return { entry, doc, season, open };
  }

  /** `editing`: a change may leave the email out and send only the link's key, for the family's addresses on file. @param {any} b @param {any} key @param {boolean} [editing] */
  static shape(b, key, editing = false) {
    if (!b || typeof b !== 'object') return 'bad';
    if (!Array.isArray(b.racers) || !b.racers.length || b.racers.length > GP_RACERS_PER_SIGNUP) return 'racers';
    if (!b.racers.every((/** @type {any} */ r) => r && LEAGUES.includes(r.league) && typeof r.fee === 'boolean' && (!r.fee || r.league === 'adult'))) return 'racers';
    if (typeof b.build !== 'boolean') return 'bad';
    if (!isLeadersWire(b.leaders) || b.leaders.kid !== key.kid || !isParentWire(b.parent)) return 'unsealed';
    if (b.mail !== undefined && b.mail !== null) {
      if (typeof b.mail !== 'object' || !isSecret(b.mail.key)) return 'bad';
      if (!cleanEmail(b.mail.email) && !(editing && (b.mail.email === undefined || b.mail.email === ''))) return 'bad';
    }
    if (b.mailLater !== undefined && typeof b.mailLater !== 'boolean') return 'bad';
    return '';
  }

  /** May this sign-up's next email go? @param {any} entry @returns {'' | 'off' | 'limit'} */
  noMail(entry) {
    if (!this.mail()?.configured()) return 'off';
    return (entry.mails || 0) >= GP_MAILS_PER_SIGNUP ? 'limit' : '';
  }

  /**
   * Send the confirmation of a new sign-up to the address typed. The address and link live only in this call.
   * @param {any} season @param {any} entry @param {{ email?: string, key: string } | null | undefined} mail @param {string} token
   * @returns {Promise<'sent' | 'off' | 'failed' | 'none' | 'limit'>}
   */
  async sendMail(season, entry, mail, token) {
    if (!mail) return 'none';
    const no = this.noMail(entry);
    if (no) return no;
    entry.mails = (entry.mails || 0) + 1;
    return this.post(season, entry, [cleanEmail(mail.email)], mail.key, token, false);
  }

  /**
   * The "changed" email (owner 2026-12-27: both parents on the family's record get the emails, whoever
   * fills in the form): to the address typed and to everyone on file, each address once. The ones on
   * file are kept sealed for the reminders (gpreminder.js) and opened only for this send; none kept (no
   * match, or race day has started) = the typed address alone. A typed address that is not on file
   * gets its own message, so nobody reads an address they did not know. Counted once against
   * GP_MAILS_PER_SIGNUP: no address gets more than that.
   * @param {any} season @param {any} entry @param {{ email?: string, key: string } | null | undefined} mail @param {string} token
   * @returns {Promise<{ mailed: 'sent' | 'off' | 'failed' | 'none' | 'limit', to: string[] }>} `mailed`: how it went to the
   *   typed address (none typed: "none" once the ones on file were sent it); `to`: the others it went to, masked
   */
  async mailChanged(season, entry, mail, token) {
    if (!mail) return { mailed: 'none', to: [] };
    const typed = cleanEmail(mail.email);
    const home = await this.onFile(entry);
    if (!typed && !home.length) return { mailed: 'none', to: [] };
    const no = this.noMail(entry);
    if (no) return { mailed: no, to: [] };
    entry.mails = (entry.mails || 0) + 1;
    const known = home.includes(typed);
    const [toHome, toTyped] = await Promise.all([
      home.length ? this.post(season, entry, home, mail.key, token, true) : 'none',
      typed && !known ? this.post(season, entry, [typed], mail.key, token, true) : 'none',
    ]);
    const to = toHome === 'sent' ? home.filter((e) => e !== typed).map(maskEmail) : [];
    return { mailed: known ? toHome : typed ? toTyped : toHome === 'sent' ? 'none' : toHome, to };
  }

  /** The family's addresses on file for a sign-up, opened (gpreminder.js keeps them sealed). @param {any} entry @returns {Promise<string[]>} */
  async onFile(entry) {
    const home = await this.reminders?.open(`${entry.id}|home`);
    return [...new Set((Array.isArray(home?.to) ? home.to : []).map(cleanEmail).filter(Boolean))];
  }

  /**
   * One message (best effort: never throws, the sign-up is saved already).
   * @param {any} season @param {any} entry @param {string[]} to @param {string} key the link's @param {string} token @param {boolean} changed
   * @returns {Promise<'sent' | 'failed'>}
   */
  async post(season, entry, to, key, token, changed) {
    const cm = this.mail();
    const now = this.now();
    try {
      const link = `https://awana.kvbchurch.org/grandprix/#edit=${entry.id}.${token}.${key}`;
      const m = gpMail({ season, cars: entry.cars, build: entry.build, link, changed, now });
      const r = await inTime(cm.graph('POST', `/users/${encodeURIComponent(cm.from())}/sendMail`, {
        saveToSentItems: false,   // nothing in Sent Items: the Awana mailbox gets its one copy as the bcc (gpbcc.js)
        message: withBcc({
          subject: m.subject,
          body: { contentType: 'html', content: m.html },
          toRecipients: to.map((address) => ({ emailAddress: { address } })),
          attachments: [icsAttachment(season, entry, now)],
        }),
      }));
      if (!r.ok) this.log(`[grandprix] the confirmation email was not sent (${r.status})`);
      return r.ok ? 'sent' : 'failed';
    } catch (err) {
      this.log(`[grandprix] the confirmation email was not sent (${/** @type {any} */ (err)?.name || 'error'})`);
      return 'failed';
    }
  }

  /**
   * POST /v1/grandprix/signups/:id/mail {mail: {email, key}} + X-GP-Token: the confirmation of a
   * sign-up made (or changed) with `mailLater`, asked for afterwards. Only a page opened before
   * 2026-12-27 does this (it made race sheets first; the ones it sends are ignored); today's page
   * has its email sent with the sign-up itself. Once per sign-up or change (`mailDue`, marked before
   * the send). @param {string} id @param {string|null} token @param {any} b @param {string} ip
   */
  async mailAfter(id, token, b, ip) {
    const r = await this.byToken(id, token, ip);
    if (r.refusal) return r.refusal;
    const { entry, doc, season } = r;
    if (!b || typeof b.mail !== 'object' || !b.mail || !cleanEmail(b.mail.email) || !isSecret(b.mail.key)) return fail('Send it again.', 400, { reason: 'bad' });
    if (!entry.mailDue) return fail('That email was sent already.', 409, { reason: 'not-due' });
    const changed = entry.mailDue === 'changed';
    delete entry.mailDue;
    await doc.save();
    const mailed = changed ? (await this.mailChanged(season, entry, b.mail, String(token))).mailed : await this.sendMail(season, entry, b.mail, String(token));
    entry.mailed = mailed;
    await doc.save();
    return json({ mailed });
  }

  /** POST /v1/grandprix/signups. @param {any} b @param {string} ip */
  async create(b, ip) {
    if (b && typeof b.website === 'string' && b.website.trim()) return fail('That sign-up was refused.', 400, { reason: 'refused' });
    const key = await this.key();
    const { season, open } = await this.season();
    const doc = await this.list(season.season);
    const t = this.now();
    // Saved already: the page lost the answer and sends the same sign-up again. Said before any other
    // refusal (closed, too many), so the page reads it with its token and never makes a second one.
    const taken = () => doc.data.list.some((/** @type {any} */ e) => e.id === b?.id);
    if (taken()) return fail('Send the sign-up again.', 409, { reason: 'taken' });
    const st = signupState(season, { now: t, open, keyed: Boolean(key), racers: GrandPrix.counts(doc.data.list).racers });
    if (!st.open) return fail(st.why === 'full' ? 'Every spot is taken.' : 'Sign-ups are closed.', 409, { reason: st.why });
    if (!isSignupId(b?.id) || !isSecret(b?.token)) return fail('Send the sign-up again.', 400, { reason: 'bad' });
    const bad = GrandPrix.shape(b, key);
    if (bad === 'racers' && Array.isArray(b.racers) && b.racers.length > GP_RACERS_PER_SIGNUP) return fail(`At most ${GP_RACERS_PER_SIGNUP} racers on one sign-up.`, 400, { reason: bad });
    if (bad) return fail('Send the sign-up again.', 400, { reason: bad });
    // Every check and the numbers taken in ONE synchronous step (the Durable Object runs one at a time).
    const net = netOf(ip);
    const mine = this.creates.get(net) || { hour: [], day: [] };
    this.creates.set(net, mine);
    while (mine.hour.length && t - mine.hour[0] >= HOUR_MS) mine.hour.shift();
    while (mine.day.length && t - mine.day[0] >= DAY_MS) mine.day.shift();
    while (this.allCreates.length && t - this.allCreates[0] >= HOUR_MS) this.allCreates.shift();
    if (mine.hour.length >= GP_CREATES_PER_NET_HOUR || mine.day.length >= GP_CREATES_PER_NET_DAY || this.allCreates.length >= GP_CREATES_PER_HOUR) {
      return fail('Too many sign-ups from here just now. Try again in an hour.', 429, { reason: 'busy' });
    }
    const racersNow = GrandPrix.counts(doc.data.list).racers;
    if (racersNow + b.racers.length > GP_RACERS_MAX) {
      return fail(`Only ${Math.max(0, GP_RACERS_MAX - racersNow)} spots are left.`, 409, { reason: 'full', left: Math.max(0, GP_RACERS_MAX - racersNow) });
    }
    if (taken()) return fail('Send the sign-up again.', 409, { reason: 'taken' });
    mine.hour.push(t); mine.day.push(t); this.allCreates.push(t);
    const cars = b.racers.map((/** @type {any} */ r) => ({ n: GrandPrix.takeCar(doc.data, r.league), league: r.league, fee: r.fee }));
    const at = new Date(t).toISOString();
    const entry = { id: b.id, tokenHash: '', cars, build: b.build, at, changedAt: at, mails: 0 };
    doc.data.list.push(entry);
    entry.tokenHash = await sha256Hex(b.token);
    await this.storage.put(`gp:s:${b.id}`, { leaders: b.leaders, parent: b.parent });
    await doc.save();
    // A page opened before 2026-12-27 asks for the email after (mailAfter).
    if (b.mailLater && b.mail) entry.mailDue = 'new';
    // Before the email, which may take a while: a parent who leaves meanwhile still gets the reminders.
    await this.reminders?.signedUp(entry, b.mail);   // the address kept sealed for the reminders (gpreminder.js)
    const mailed = entry.mailDue ? 'later' : await this.sendMail(season, entry, b.mail, b.token);
    entry.mailed = mailed;
    await doc.save();
    return json({ id: b.id, cars, mailed, changedAt: entry.changedAt });
  }

  /**
   * GET /v1/grandprix/signups/:id. `onFile`: the family's addresses on file that a change would be
   * emailed to, masked (only for the link's holder; none while no email can go).
   * @param {string} id @param {string|null} token @param {string} ip
   */
  async read(id, token, ip) {
    const r = await this.byToken(id, token, ip);
    if (r.refusal) return r.refusal;
    const sealed = await this.storage.get(`gp:s:${id}`);
    const st = signupState(r.season, { now: this.now(), open: r.open });
    const onFile = this.noMail(r.entry) ? [] : (await this.onFile(r.entry)).map(maskEmail);
    return json({ id, cars: r.entry.cars, build: r.entry.build, at: r.entry.at, changedAt: r.entry.changedAt, mailed: r.entry.mailed || null, parent: sealed?.parent || null, onFile, open: st.open, why: st.why, season: r.season });
  }

  /** PUT /v1/grandprix/signups/:id. @param {string} id @param {string|null} token @param {any} b @param {string} ip */
  async change(id, token, b, ip) {
    const r = await this.byToken(id, token, ip);
    if (r.refusal) return r.refusal;
    const key = await this.key();
    if (!key) return fail('Sign-ups are not set up.', 409, { reason: 'not-set-up' });
    const bad = GrandPrix.shape(b, key, true);
    if (bad) return fail('Send the change again.', 400, { reason: bad });
    await this.jobs?.keepPrinted(r.entry);   // before the cars change: the record of its race sheets (gpjobs.js)
    const t = this.now();
    const times = this.edits.get(id) || [];
    this.edits.set(id, times);
    if (!take(times, t, HOUR_MS, GP_EDITS_PER_SIGNUP_HOUR)) return fail('Too many changes. Try again in an hour.', 429, { reason: 'busy' });
    const { entry, doc, season } = r;
    const had = new Map(entry.cars.map((/** @type {any} */ c) => [c.n, c]));
    const kept = new Set();
    for (const x of b.racers) {
      if (x.car === null || x.car === undefined) continue;
      if (!had.has(x.car) || kept.has(x.car)) return fail('Send the change again.', 400, { reason: 'racers' });
      kept.add(x.car);
    }
    // A racer with no car number ("given at check-in") can only be sent as `car: null`, like a new
    // racer (IP-20261216-15): so racers without a number count as KEPT up to how many this
    // sign-up already had, and only the rest are added. After the close those kept racers stay
    // without a number (a rename, never a new racer).
    const noNumber = (/** @type {any} */ x) => x.car === null || x.car === undefined;
    const hadNoNumber = entry.cars.filter((/** @type {any} */ c) => typeof c.n !== 'number').length;
    const added = Math.max(0, b.racers.filter(noNumber).length - hadNoNumber);
    const st = signupState(season, { now: t, open: r.open });
    if (added) {
      if (!st.open) return fail('Sign-ups are closed, so no racer can be added. You can still change names or cancel.', 409, { reason: st.why });
      const racersNow = GrandPrix.counts(doc.data.list).racers;
      if (racersNow - entry.cars.length + b.racers.length > GP_RACERS_MAX) return fail('Every spot is taken.', 409, { reason: 'full' });
    }
    // A kept racer keeps their number unless their league changed: then a number in the new range
    // (the old one is retired, never given again).
    const before = entry.cars;
    entry.cars = b.racers.map((/** @type {any} */ x) => {
      const old = x.car === null || x.car === undefined ? null : had.get(x.car);
      if (!old && !st.open) return { n: null, league: x.league, fee: x.fee };   // a kept no-number racer after the close
      const n = old && old.league === x.league ? old.n : GrandPrix.takeCar(doc.data, x.league);
      return { n, league: x.league, fee: x.fee };
    });
    const changedAt = new Date(t).toISOString();
    await this.jobs?.carsChanged(id, before, entry.cars, b.racers, changedAt);   // each racer's sheet follows them (gpjobs.js)
    entry.build = b.build;
    entry.changedAt = changedAt;
    await this.storage.put(`gp:s:${id}`, { leaders: b.leaders, parent: b.parent });
    await doc.save();
    if (b.mailLater && b.mail) entry.mailDue = 'changed';
    else delete entry.mailDue;
    await this.reminders?.signedUp(entry, b.mail);   // build day unticked: no build-day reminder (gpreminder.js)
    const { mailed, to } = entry.mailDue ? { mailed: 'later', to: [] } : await this.mailChanged(season, entry, b.mail, String(token));
    entry.mailed = mailed;
    await doc.save();
    return json({ id, cars: entry.cars, mailed, to, changedAt: entry.changedAt });
  }

  /** DELETE /v1/grandprix/signups/:id: both copies deleted, the numbers retired. @param {string} id @param {string|null} token @param {string} ip */
  async cancel(id, token, ip) {
    const r = await this.byToken(id, token, ip);
    if (r.refusal) return r.refusal;
    await this.cancelEntry(r.entry, r.doc);
    return json({ ok: true });
  }

  /**
   * Cancel one sign-up: the family's own link, or "This wasn't me" (gpnotme.js, `notMe`: the
   * downstairs printer also gets a CANCEL CAR sheet). @param {any} entry @param {any} doc @param {{ notMe?: boolean }} [o]
   */
  async cancelEntry(entry, doc, { notMe = false } = {}) {
    const id = entry.id;
    const i = doc.data.list.indexOf(entry);
    if (i < 0) return;
    doc.data.list[i] = { id, cars: entry.cars.map((/** @type {any} */ c) => ({ n: c.n, league: c.league })), cancelled: true, at: entry.at, changedAt: new Date(this.now()).toISOString(), ...(notMe ? { notMe: true } : {}) };
    await this.storage.delete(`gp:s:${id}`);
    await doc.save();
    await this.jobs?.cancelled(id, entry.cars, { notMe });   // the spreadsheet's rows marked Cancelled, struck through (gpjobs.js)
    await this.reminders?.forget(id);   // the reminders' sealed addresses deleted (gpreminder.js)
    await this.emails?.forget(id);   // the address typed in it, waiting for a leader to add it to the family (gpemails.js)
    await this.notMe?.forget(id);   // its "signed up" marks off, its not-me links closed (gpnotme.js)
  }

  // ── the leaders' routes ───────────────────────────────────────────────────

  /** GET /v1/grandprix/admin: counts, the key, the sealed leaders' copies. */
  async admin() {
    const { season, open, rev, at, by } = await this.season();
    const key = await this.key();
    const doc = await this.list(season.season);
    const live = doc.data.list.filter((/** @type {any} */ e) => !e.cancelled);
    const signups = [];
    for (const e of live) {
      const s = await this.storage.get(`gp:s:${e.id}`);
      signups.push({ id: e.id, cars: e.cars, build: e.build, at: e.at, changedAt: e.changedAt, leaders: s?.leaders || null });
    }
    const st = signupState(season, { now: this.now(), open, keyed: Boolean(key), racers: GrandPrix.counts(doc.data.list).racers });
    return {
      season, open, rev, changedAt: at, changedBy: by, state: st,
      key: key ? { pub: key.pub, kid: key.kid, sealed: key.sealed, at: key.at } : null,
      mail: { ready: Boolean(this.mail()?.configured()), from: this.mail()?.from() || '' },
      counts: GrandPrix.counts(doc.data.list), next: doc.data.next, full: GrandPrix.fullLeagues(doc.data),
      cars: { ranges: { junior: GP_CAR_RANGES.junior, senior: GP_CAR_RANGES.senior, adult: [GP_CAR_RANGES.adult[0], null] }, skip: GP_CAR_SKIP },
      purgeAt: new Date(purgeAt(season)).toISOString(), signups,
    };
  }

  /** PUT /v1/grandprix/season {season?, open?}. @param {any} b @param {string|null} name */
  async saveSeason(b, name) {
    await this.seasonDoc.load();
    const d = this.seasonDoc.data;
    if (b.season !== undefined) {
      const cur = sanitizeSeason(d.season);
      const next = sanitizeSeason(b.season, cur);
      // A race moved into another year would leave this season's sealed copies behind for good
      // (purge, clear and the not-me links work on the current season only) and close every
      // family's link (IP-20261216-10): refused while this season has any sign-ups.
      if (next.season !== cur.season && (await this.list(cur.season)).data.list.length) {
        return fail('Clear this season before moving the race to another year.', 409, { reason: 'season-year' });
      }
      d.season = next;
    }
    if (typeof b.open === 'boolean') d.open = b.open;
    d.rev = (d.rev || 0) + 1;
    d.at = new Date(this.now()).toISOString();
    d.by = name ? { name: String(name).slice(0, 60) } : null;
    await this.seasonDoc.save();
    return this.admin();
  }

  /** PUT /v1/grandprix/key {pub, kid, sealed}: the first writer wins. @param {any} b @param {string|null} name */
  async saveKey(b, name) {
    const pubOk = typeof b?.pub === 'string' && b.pub.length === 88 && B64_RE.test(b.pub);
    const s = b?.sealed;
    const sealedOk = s && s.kind === 'grandprix-key' && typeof s.id === 'string' && /^[A-Za-z0-9_-]{22}$/.test(s.id)
      && typeof s.night === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.night) && s.v === 1 && typeof s.kid === 'string'
      && typeof s.epk === 'string' && s.epk.length === 88 && typeof s.iv === 'string' && s.iv.length === 16
      && typeof s.ct === 'string' && s.ct.length <= KEY_CT_MAX && B64_RE.test(s.ct);
    if (!pubOk || !sealedOk) return fail('Send the key again.', 400, { reason: 'bad-key' });
    let kid;
    try { kid = await kidOf(b.pub); } catch { return fail('Send the key again.', 400, { reason: 'bad-key' }); }
    if (kid !== b.kid) return fail('Send the key again.', 400, { reason: 'bad-key' });
    const history = await this.storage.get('history:pub');
    if (history && history.kid && s.kid !== history.kid) return fail('The key must be sealed to the church history key.', 400, { reason: 'bad-key' });
    const have = await this.key();
    if (have) return json({ pub: have.pub, kid: have.kid }, have.pub === b.pub ? 200 : 409);
    await this.storage.put('gp:key', { pub: b.pub, kid, sealed: s, at: new Date(this.now()).toISOString(), by: name ? { name: String(name).slice(0, 60) } : null });
    return json({ pub: b.pub, kid }, 201);
  }

  /**
   * Delete this season's sign-ups (both sealed copies of every one). The bookkeeping keeps only
   * the next car number, so a number is never handed out twice. "Clear this season" and the
   * cron GP_PURGE_DAYS after race day.
   */
  async clear() {
    const { season } = await this.season();
    const doc = await this.list(season.season);
    for (const e of doc.data.list) await this.storage.delete(`gp:s:${e.id}`);
    const n = doc.data.list.length;
    doc.data.list = [];
    doc.data.cleared = new Date(this.now()).toISOString();
    await doc.save();
    await this.jobs?.purged(season.season);   // the season's Drive copies moved to the trash too (gpjobs.js)
    await this.reminders?.forgetAll();   // the reminders' sealed addresses deleted with them (gpreminder.js)
    await this.notMe?.clear();   // the not-me links and the family marks (gpnotme.js)
    return n;
  }

  /** The cron: past the purge day, the season's sign-ups are deleted (once). */
  async purge() {
    const { season } = await this.season();
    if (this.now() < purgeAt(season)) return 0;
    const doc = await this.list(season.season);
    if (!doc.data.list.length) return 0;
    const n = await this.clear();
    this.log(`[grandprix] ${n} sign-ups of ${season.season} deleted (${season.race.date} + purge days)`);
    return n;
  }
}

/**
 * The calendar file as an email attachment. In UTF-8: the leaders type the places in /settings, and
 * a phone's own curly apostrophe is past what btoa() takes. A racer whose number is given at
 * check-in is left out of its car numbers. @param {any} season @param {any} entry @param {number} now
 */
export function icsAttachment(season, entry, now) {
  const ics = icsFor(season, { build: entry.build, cars: entry.cars.map((/** @type {any} */ c) => c.n).filter((/** @type {any} */ n) => typeof n === 'number'), now });
  return { '@odata.type': '#microsoft.graph.fileAttachment', name: `grand-prix-${season.season}.ics`, contentType: 'text/calendar', contentBytes: bytesToBase64(new TextEncoder().encode(ics)) };
}

/**
 * What Microsoft answered, or a failure once GP_MAIL_WAIT_MS has passed (the email may still go).
 * @param {Promise<any>} sending
 */
export async function inTime(sending) {
  /** @type {any} */ let timer;
  const late = new Promise((done) => { timer = setTimeout(() => done({ ok: false, status: 'no answer yet' }), GP_MAIL_WAIT_MS); });
  try { return await Promise.race([sending, late]); } finally { clearTimeout(timer); }
}

/** @param {import('./registry.js').Registry} registry @param {any} core the SyncCore */
export function mountGrandPrix(registry, core) {
  const gp = () => core.grandPrix;
  const tokenOf = (/** @type {Request} */ request) => request.headers.get('X-GP-Token');
  registry.add('GET', '/v1/grandprix', 'public', async () => {
    await core.gpJobs?.repair();   // sheets left out of a print before the 2026-12-27 fix (gpjobs.js; once, never throws)
    return json(await gp().publicView());
  });
  registry.add('POST', '/v1/grandprix/signups', 'public', async ({ body, ip }) => gp().create(await body(GP_BODY_MAX), ip));
  registry.add('GET', '/v1/grandprix/signups/:id', 'public', async ({ params, request, ip }) => gp().read(params.id, tokenOf(request), ip));
  registry.add('PUT', '/v1/grandprix/signups/:id', 'public', async ({ params, request, body, ip }) => gp().change(params.id, tokenOf(request), await body(GP_BODY_MAX), ip));
  registry.add('POST', '/v1/grandprix/signups/:id/mail', 'public', async ({ params, request, body, ip }) => gp().mailAfter(params.id, tokenOf(request), await body(GP_SHEETS_BODY_MAX), ip));
  registry.add('DELETE', '/v1/grandprix/signups/:id', 'public', async ({ params, request, ip }) => gp().cancel(params.id, tokenOf(request), ip));
  registry.add('GET', '/v1/grandprix/admin', 'session', async () => json(await gp().admin()));
  registry.add('PUT', '/v1/grandprix/season', 'session', async ({ body, request }) => {
    const b = await body();
    if (b.season === undefined && typeof b.open !== 'boolean') return fail('Send the season or open.', 400, { reason: 'bad-season' });
    const out = await gp().saveSeason(b, deviceName(request.headers.get('X-Device-Name')));
    return out instanceof Response ? out : json(out);   // a refusal (season-year) is already an answer
  });
  registry.add('PUT', '/v1/grandprix/key', 'session', async ({ body, request }) => {
    const res = await gp().saveKey(await body(), deviceName(request.headers.get('X-Device-Name')));
    // The key just made: the sibling index can be built now, not at the next daily roster read.
    if (res.status === 201) await core.gpLookup?.askForRoster(true);
    return res;
  });
  registry.add('POST', '/v1/grandprix/clear', 'session', async ({ body }) => {
    const b = await body();
    const { season } = await gp().season();
    if (b.season !== season.season) return fail(`Type ${season.season} to clear this season.`, 400, { reason: 'confirm' });
    return json({ cleared: await gp().clear() });
  });
}
