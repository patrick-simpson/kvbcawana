// @ts-check
// The Grand Prix print and sheet jobs (owner 2026-12-11; routes.md 10.33). After a NEW sign-up
// the parent's browser makes ONE PDF (a cover, then the leaders' race sheets: shared/gpStack.js),
// seals it with a fresh AES-256-GCM key together with the typed racers' names and the typed email
// (shared/gpPrintJob.js) and uploads it here; "send" makes this Worker start
// .github/workflows/grandprix-jobs.yml with `gp_job` = `<id>.<key>`. That job prints the stack on
// the downstairs Epson, saves each racer's sheet to the leaders' Google Drive folder and writes
// one row per racer in their spreadsheet (scripts/grandprix/gp-jobs.mjs), then reports back.
//
// Brothers, sisters and parents picked from the family on file (gplookup.js) are only masks in the
// parent's browser. At "send" the household token from the lookup lets this Worker read their full
// names and the family's on-file email(s); it seals them WITH THE JOB'S KEY into the same job
// (`extra`), so the print job adds their sheets to the stack, saves them, and asks this Worker to
// mail them ONLY to those on-file addresses (`/mail`, Microsoft Graph through clubmail.js): the
// addresses never leave this Worker, and the print job cannot choose them. The key is used in
// memory and never stored; `extra` is deleted with the job.
//
// A change sends a small "update" job (the names again, no PDF). When it added a car whose race
// sheet has never printed, this Worker (never the browser) says so on the job, `printCars`, and the
// job prints ONE stack: a cover and only those sheets (owner 2026-12-27: "kids who register after
// the fact should get their sheets auto printed"). A cancel sends a
// "cancel" job from here (the car numbers and the sign-up id only). Leaders may print chosen
// racers' sheets from the card ("leader": made in the leader's browser, print only).
//
// Limits: one stack for a new sign-up and one sheet per car, ever (marked BEFORE the dispatch; a
// failed dispatch is not tried again), GP_STACK_PAGES_MAX pages, per-network and daily caps, updates per sign-up per day.
// Without PRINT_DISPATCH_TOKEN every route answers 503 `not-configured` and the sign-up is untouched.
//
// Storage (no name, no address, no key, ever in plain):
//   gpjobs:state      {printed: {signup: at}, status: {signup: {print, drive, sheet, mail, at}},
//                      cars: {signup: {n: [car numbers printed], none: [the places in the sign-up of
//                      racers printed without a number], lost: sheets not known to have printed,
//                      out: {job id: {at, n: the sheets on their way}}}},
//                      updates: {signup: [times]}, day, prints, leader, leaderLast}
//   gpjob:j:<id>      {id, upload, kind, signup, parts, chars, next, pages, at, cars?, sent?, entry, printCars?, first?, extra?, mailed?}
//   gpjob:p:<id>:<n>  one piece of the browser's ciphertext (base64)

import { withBcc } from './gpbcc.js';
import { fail, json } from './http.js';
import { netOf } from './netof.js';
import { randomBytes, safeEqual, toBase64Url } from './crypto.js';
import { GP_PAGE, isSignupId, purgeAt } from '../../shared/grandPrix.js';
import { maskEmail } from '../../shared/gpHousehold.js';
import { sheetFileName, sheetLeagueWords } from '../../shared/raceSheet.js';
import { GP_LEADER_PAGES_MAX, GP_STACK_PAGES_MAX } from '../../shared/gpStack.js';

export const GP_JOBS_WORKFLOW = 'grandprix-jobs.yml';
export const GP_JOB_PART_CHARS = 96 * 1024;
/** The racers tapped from the family on file in one sign-up: 8 brothers and sisters and their parents. */
const GP_FAMILY_PICKS_MAX = 16;
/** The sealed upload's size in base64 characters: a stack (a family's or a leader's) / an update's names.
 * 41 one-racer sheets are about 2 MB of PDF (about 2.8 M base64 characters); 8 M leaves room. */
export const GP_JOB_MAX_CHARS = 8 * 1024 * 1024;
export const GP_UPDATE_MAX_CHARS = 16 * 1024;
/** An upload not sent (or a sent job never collected) is deleted after this. */
export const GP_JOB_TTL_MS = 60 * 60 * 1000;
/** A job sent this long ago that never reported back never will: it can no longer be fetched, and a run
 * ends after 10 minutes (grandprix-jobs.yml). Its sheets are missing (status()). */
export const GP_JOB_LOST_MS = GP_JOB_TTL_MS + 10 * 60 * 1000;
/** A sign-up this old with no print asked for (past a day's cap, or the page was closed): its sheets are missing. */
export const GP_FIRST_PRINT_MS = 10 * 60 * 1000;
/** Prints from one network in a day (as many as it may sign up, GP_CREATES_PER_NET_DAY: families at the
 * church share one network, and a volunteer signs up several), and from everywhere (paper and the free Actions minutes). */
export const GP_PRINTS_PER_NET_DAY = 20;
export const GP_PRINTS_PER_DAY = 40;
/** Leaders' prints in a day. */
export const GP_LEADER_PRINTS_PER_DAY = 10;
/** Update jobs (a change or a cancel) one sign-up may cause in a day. */
export const GP_UPDATES_PER_SIGNUP_DAY = 6;
/** Uploads waiting at once (each new one past this deletes the oldest). */
/**
 * The Drive purge (owner 2026-12-11): when the season's sign-ups are deleted (the cron
 * GP_PURGE_DAYS after race day, or "Clear this season"), the job moves the season's race sheet
 * PDFs, folder and spreadsheet to the Drive TRASH (30 days to recover). Started from the Worker's
 * own cron and alarm, marked before each dispatch; a failed start is tried again
 * GP_PURGE_RETRY_MS later, at most GP_PURGE_TRIES times, and at most GP_PURGES_PER_DAY starts a day.
 */
export const GP_PURGE_TRIES = 3;
export const GP_PURGE_RETRY_MS = 15 * 60 * 1000;
export const GP_PURGES_PER_DAY = 4;
export const GP_JOBS_OPEN_MAX = 20;
/** The family's email: at most this many bytes of PDFs (Graph takes 4 MB in one sendMail). */
export const GP_MAIL_MAX_BYTES = 3 * 1024 * 1024;
/** The /mail route's body cap (index.js BODY_CAPS): the PDFs as base64 plus a little. */
export const GP_MAIL_BODY_MAX = Math.ceil(GP_MAIL_MAX_BYTES / 3) * 4 + 8 * 1024;
export const GP_MAIL_SUBJECT = 'Race sheets for the rest of your family';

const DAY_MS = 24 * 60 * 60 * 1000;
const ID_RE = /^[a-f0-9]{16}$/;
const KEY_RE = /^[A-Za-z0-9_-]{43}$/;
const UPLOAD_RE = /^[A-Za-z0-9_-]{22}$/;
const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
const PICK_RE = /^[A-Za-z0-9_-]{22}$/;
const STATES = ['sent', 'saved', 'skipped', 'failed', 'none', 'deleted'];
const jobKey = (/** @type {string} */ id) => `gpjob:j:${id}`;
const partKey = (/** @type {string} */ id, /** @type {number} */ n) => `gpjob:p:${id}:${n}`;
const enc = new TextEncoder();

/** @param {Uint8Array} bytes */
function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
/** @param {string} s */
const unb64 = (s) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));
/** @param {string} key base64url */
const aesKey = (key, use) => crypto.subtle.importKey('raw', unb64(key.replace(/-/g, '+').replace(/_/g, '/') + '='), 'AES-GCM', false, [use]);

/** Seal JSON with a job's key, as the browser does (base64 of IV + ciphertext). @param {string} key @param {any} obj */
export async function sealWithKey(key, obj) {
  const iv = randomBytes(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(key, 'encrypt'), enc.encode(JSON.stringify(obj))));
  const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
  return b64(out);
}

/** Open a sealed part with a job's key; null when it does not open. @param {string} key @param {string} wire */
export async function openWithKey(key, wire) {
  try {
    const raw = unb64(wire);
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.subarray(0, 12) }, await aesKey(key, 'decrypt'), raw.subarray(12));
    return JSON.parse(new TextDecoder().decode(pt));
  } catch {
    return null;
  }
}

/** "Mary Ann Quill" → first "Mary Ann", last "Quill" (the household token keeps one full name). @param {string} n */
export function splitName(n) {
  const words = String(n || '').trim().split(/\s+/).filter(Boolean);
  if (words.length < 2) return { first: words[0] || '', last: '' };
  return { first: words.slice(0, -1).join(' '), last: words[words.length - 1] };
}

/** The family's email (HTML), listing the racers and car numbers. @param {any} season @param {any[]} racers */
export function familyMail(season, racers) {
  const esc = (/** @type {string} */ s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const items = racers.map((r) => `<li>${esc(`${r.first} ${r.last}`.trim())}: ${typeof r.car === 'number' ? `car #${r.car}` : 'car number given at check-in'} (${esc(sheetLeagueWords(season, r.league, r.pays))})</li>`).join('');
  return `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;font-size:16px;color:#1e1e22">
<p>Here are the race sheets for the rest of your family, signed up for the ${esc(season.season)} Awana Grand Prix:</p>
<ul>${items}</ul>
<p>Each sheet has the rules and the dates. Questions? Ask Brian Swift or Patrick Simpson.</p>
<p><a href="${GP_PAGE}">${GP_PAGE}</a></p>
</body></html>`;
}

/** The same cars in the same order (their numbers, and their leagues where both say)? @param {any[]} a @param {any[]} b */
const sameCars = (a, b) => a.length === b.length && a.every((c, i) => (c?.n ?? null) === (b[i]?.n ?? null) && (!c?.league || !b[i]?.league || c.league === b[i].league));

/**
 * Take the race sheets of these cars (all of them, or the places in `at`) as printed. A racer without a
 * number ("given at check-in") is kept by their place in the sign-up (carsChanged() follows it).
 * @param {any} st @param {string} signup @param {{ n: number|null, league: string }[]} cars @param {number[]} [at]
 */
function markPrinted(st, signup, cars, at = cars.map((_, i) => i)) {
  const rec = (st.cars[signup] ||= { n: [], none: [], lost: 0, out: {} });
  for (const i of at) {
    const n = cars[i].n;
    if (typeof n !== 'number') { if (!rec.none.includes(i)) rec.none.push(i); } else if (!rec.n.includes(n)) rec.n.push(n);
  }
  return rec;
}

/** The places of the cars whose sheet has never printed. @param {any} rec @param {{ n: number|null, league: string }[]} cars */
const unprinted = (rec, cars) => cars.map((_, i) => i).filter((i) => (typeof cars[i].n === 'number' ? !rec.n.includes(cars[i].n) : !rec.none.includes(i)));

export class GpJobs {
  /**
   * @param {{ storage: any, now: () => number, prints: () => any, grandPrix: () => any, lookup: () => any, mail: () => any, log?: (line: string) => void }} deps
   *   prints: prints.js (configured, dispatch, machineOk); grandPrix: grandprix.js (byToken, season);
   *   lookup: gplookup.js (unwrapHousehold); mail: clubmail.js (configured, from, graph)
   */
  constructor({ storage, now, prints, grandPrix, lookup, mail, log }) {
    this.storage = storage;
    this.now = now;
    this.prints = prints;
    this.grandPrix = grandPrix;
    this.lookup = lookup;
    this.mail = mail;
    this.log = log || (() => {});
    /** @type {Map<string, number[]>} prints per network (memory) */
    this.perNet = new Map();
    /** @type {any} the state, once read (state()) */
    this.st = null;
    /** @type {Set<string>} sign-ups whose print is being sent right now (memory) */
    this.sending = new Set();
    /** repair() has looked at every sign-up since this Worker started (memory) */
    this.repaired = false;
  }

  configured() { return Boolean(this.prints()?.configured()); }

  /**
   * The state, read from storage ONCE and then held in memory as one object (the doc.js rule,
   * IP-20261216-04): every caller gets the same object, so a check and its mark are one
   * synchronous step and two sends never write a stale copy over each other's marks.
   */
  async state() {
    if (!this.st) {
      const s = (await this.storage.get('gpjobs:state')) || {};
      const day0 = new Date(this.now()).toISOString().slice(0, 10);
      this.st ||= { printed: s.printed || {}, status: s.status || {}, cars: s.cars || {}, updates: s.updates || {}, day: s.day || day0, prints: s.prints || 0, leader: s.leader || 0, leaderLast: s.leaderLast || null, purge: s.purge || {}, purges: s.purges || 0, checked: s.checked || {} };
    }
    const st = this.st;
    const day = new Date(this.now()).toISOString().slice(0, 10);
    if (st.day !== day) { st.day = day; st.prints = 0; st.leader = 0; st.purges = 0; }
    return st;
  }
  /** @param {any} st */
  saveState(st) { this.st = st; return this.storage.put('gpjobs:state', st); }

  /** Is there a print left today, for this network and in all? @param {any} st @param {string|null} net */
  printsLeft(st, net) {
    const times = (this.perNet.get(net || '') || []).filter((x) => this.now() - x < DAY_MS);
    if (net) this.perNet.set(net, times);
    return times.length < GP_PRINTS_PER_NET_DAY && st.prints < GP_PRINTS_PER_DAY;
  }

  /** Count one print, at the job's `sent` time (uncountPrint finds it by that). @param {any} st @param {string|null} net @param {number} t */
  countPrint(st, net, t) {
    st.prints += 1;
    if (net) this.perNet.set(net, [...(this.perNet.get(net) || []), t]);
  }

  /** Give a print back: its job had no name for any of its racers, so no paper came out. @param {any} st @param {any} job */
  uncountPrint(st, job) {
    if (new Date(job.sent).toISOString().slice(0, 10) === st.day) st.prints = Math.max(0, st.prints - 1);
    const times = this.perNet.get(job.net || '') || [];
    if (times.includes(job.sent)) times.splice(times.indexOf(job.sent), 1);
  }

  /**
   * The change hook (grandprix.js change), just BEFORE the entry's cars change. A sign-up printed before
   * the printed cars were kept (2026-12-27) has no record: those cars are taken as printed. Never throws.
   * @param {{ id: string, cars: { n: number|null, league: string }[] }} entry
   */
  async keepPrinted(entry) {
    try {
      const st = await this.state();
      if (st.cars[entry.id] || !st.printed[entry.id]) return;
      markPrinted(st, entry.id, entry.cars);
      await this.saveState(st);
    } catch {
      this.log('[gpjobs] the printed cars could not be kept');
    }
  }

  /**
   * The change hook, just AFTER the entry's cars changed and in the same synchronous step: where the
   * printed racers without a number are now. The page says each one's place before the change, `was`
   * (null for a racer just added); a page of before says nothing, so the first ones of the league are
   * taken as the printed ones. A new league is a new sheet. Never throws.
   * @param {string} signup @param {{ n: number|null, league: string }[]} before @param {{ n: number|null, league: string }[]} cars @param {any[]} racers as the page sent them
   */
  async carsChanged(signup, before, cars, racers) {
    const rec = this.st?.cars[signup];
    if (!rec) return;
    const told = racers.some((x) => x.was !== undefined);
    const left = rec.none.filter((/** @type {number} */ w) => before[w]);
    rec.none = cars.map((_, i) => i).filter((i) => {
      if (typeof cars[i].n === 'number') return false;
      const k = left.findIndex((/** @type {number} */ w) => before[w].league === cars[i].league && (!told || w === racers[i].was));
      if (k >= 0) left.splice(k, 1);
      return k >= 0;
    });
    try { await this.saveState(this.st); } catch { this.log('[gpjobs] the printed cars could not be kept'); }
  }

  /** Delete a job, its pieces and its sealed part. @param {any} job */
  async drop(job) {
    if (!job) return;
    for (let n = 0; n < (job.parts || 0); n += 1) await this.storage.delete(partKey(job.id, n));
    await this.storage.delete(jobKey(job.id));
  }

  /** A job by id; one past its time is deleted. @param {string} id */
  async job(id) {
    if (!ID_RE.test(id || '')) return null;
    const job = await this.storage.get(jobKey(id));
    if (job && this.now() - (job.at || 0) > GP_JOB_TTL_MS) { await this.drop(job); return null; }
    return job || null;
  }

  /** Delete the old jobs; keep at most GP_JOBS_OPEN_MAX - 1 so a new one fits. */
  async sweep() {
    const all = [...(await this.storage.list({ prefix: 'gpjob:j:' })).values()].sort((a, b) => (a.at || 0) - (b.at || 0));
    let left = all.length;
    for (const j of all) {
      if (this.now() - (j.at || 0) > GP_JOB_TTL_MS || left >= GP_JOBS_OPEN_MAX) { await this.drop(j); left -= 1; }
    }
  }

  /** A new job record (the upload's secret answered once). @param {any} fields */
  async open(fields) {
    await this.sweep();
    const id = Array.from(randomBytes(8), (b) => b.toString(16).padStart(2, '0')).join('');
    const upload = toBase64Url(randomBytes(16));
    const parts = Math.ceil((fields.chars || 0) / GP_JOB_PART_CHARS);
    const job = { id, upload, parts, next: 0, at: this.now(), ...fields };
    await this.storage.put(jobKey(id), job);
    return json({ ok: true, id, upload, parts, partChars: GP_JOB_PART_CHARS });
  }

  /** The sign-up's plain facts for the job (no names): cars, build, signed up. @param {any} entry */
  static entryOf(entry) {
    return { at: entry.at, build: Boolean(entry.build), cars: entry.cars.map((/** @type {any} */ c) => ({ n: c.n, league: c.league, fee: Boolean(c.fee) })) };
  }

  /** POST /v1/grandprix/jobs {signup, kind: print|update, chars, pages} + X-GP-Token. @param {any} b @param {string|null} token @param {string} ip */
  async start(b, token, ip) {
    const kind = b?.kind;
    if (kind !== 'print' && kind !== 'update') return fail('Send it again.', 400, { reason: 'bad' });
    const r = await this.grandPrix().byToken(String(b?.signup || ''), token, ip);
    if (r.refusal) return r.refusal;
    const chars = Number(b?.chars);
    const max = kind === 'print' ? GP_JOB_MAX_CHARS : GP_UPDATE_MAX_CHARS;
    if (!Number.isInteger(chars) || chars < 40 || chars > max || chars % 4 !== 0) return fail('That is too large.', 400, { reason: 'size' });
    const st = await this.state();
    const signup = r.entry.id;
    const t = this.now();
    let pages = 0;
    if (kind === 'print') {
      pages = Number(b?.pages);
      if (!Number.isInteger(pages) || pages < 2 || pages > GP_STACK_PAGES_MAX) return fail(`At most ${GP_STACK_PAGES_MAX} pages.`, 400, { reason: 'pages' });
      if (st.printed[signup]) return fail('This sign-up was printed already.', 409, { reason: 'printed' });
      if (!this.printsLeft(st, netOf(ip))) return fail('Too many prints today.', 429, { reason: 'busy' });
    } else {
      const ups = (st.updates[signup] || []).filter((/** @type {number} */ x) => t - x < DAY_MS);
      if (ups.length >= GP_UPDATES_PER_SIGNUP_DAY) return fail('Too many changes today.', 429, { reason: 'busy' });
    }
    // `cars`: the sign-up's cars as the upload begins. One added after this is not in it.
    return this.open({ kind, signup, chars, pages, net: netOf(ip), cars: r.entry.cars.map((/** @type {any} */ c) => ({ n: c.n, league: c.league })) });
  }

  /** POST /v1/grandprix/jobs/leader {chars, pages} (a signed-in leader). @param {any} b */
  async startLeader(b) {
    const chars = Number(b?.chars);
    const pages = Number(b?.pages);
    if (!Number.isInteger(chars) || chars < 40 || chars > GP_JOB_MAX_CHARS || chars % 4 !== 0) return fail('That is too large.', 400, { reason: 'size' });
    if (!Number.isInteger(pages) || pages < 2 || pages > GP_LEADER_PAGES_MAX) return fail(`At most ${GP_LEADER_PAGES_MAX - 1} race sheets at once.`, 400, { reason: 'pages' });
    const st = await this.state();
    if (st.leader >= GP_LEADER_PRINTS_PER_DAY) return fail('Too many prints today.', 429, { reason: 'busy' });
    return this.open({ kind: 'leader', signup: null, chars, pages });
  }

  /** The job an upload secret opens, or a refusal. @param {string} id @param {any} b */
  async byUpload(id, b) {
    const job = await this.job(id);
    if (!job || typeof b?.upload !== 'string' || !UPLOAD_RE.test(b.upload) || !safeEqual(b.upload, job.upload) || job.sent) {
      return { refusal: fail('There is no upload by that name.', 404, { reason: 'no-upload' }) };
    }
    return { job };
  }

  /** PUT /v1/grandprix/jobs/:id/:n {upload, d}. @param {string} id @param {string} n @param {any} b */
  async part(id, n, b) {
    const r = await this.byUpload(id, b);
    if (r.refusal) return r.refusal;
    const job = r.job;
    const i = Number(n);
    if (!Number.isInteger(i) || i < 0 || i >= job.parts || i > job.next || i < job.next - 1) return fail('That part is out of order.', 409, { reason: 'order', next: job.next });
    const d = typeof b.d === 'string' ? b.d : '';
    const want = i === job.parts - 1 ? job.chars - i * GP_JOB_PART_CHARS : GP_JOB_PART_CHARS;
    if (d.length !== want || !B64_RE.test(d) || (i < job.parts - 1 && d.includes('='))) return fail('That part is the wrong size.', 400, { reason: 'size' });
    await this.storage.put(partKey(job.id, i), d);
    if (i === job.next) await this.storage.put(jobKey(job.id), { ...job, next: i + 1 });
    return json({ ok: true, next: Math.max(job.next, i + 1) });
  }

  /**
   * The brothers and sisters picked from the family on file, with their full names, and the
   * on-file emails: read from the household token here, for this job only. Each pick must be in
   * the token and point at one of this sign-up's racers. @param {any} b @param {any} entry @param {any} season @param {string} [signup]
   */
  async family(b, entry, season, signup = '') {
    const sibs = Array.isArray(b?.sibs) ? b.sibs.slice(0, GP_FAMILY_PICKS_MAX) : [];
    if (!sibs.length || typeof b?.household !== 'string') return null;
    // A household token a confirm bound to another sign-up is not read (IP-20261216-02).
    if (this.lookup()?.householdAllowedFor && !(await this.lookup().householdAllowedFor(b.household, signup))) return null;
    const hh = await this.lookup()?.unwrapHousehold(b.household);
    if (!hh || hh.s !== season.season || !(this.now() < hh.x) || !Array.isArray(hh.e) || !Array.isArray(hh.k)) return null;
    const racers = [];
    const seen = new Set();
    for (const s of sibs) {
      if (!s || typeof s.pick !== 'string' || !PICK_RE.test(s.pick) || !Number.isInteger(s.i) || seen.has(s.i)) continue;
      const k = hh.k.find((/** @type {any} */ x) => x.p === s.pick);
      const car = entry.cars[s.i];
      if (!k || !car) continue;
      seen.add(s.i);
      racers.push({ i: s.i, ...splitName(k.n), league: car.league, pays: Boolean(car.fee), car: typeof car.n === 'number' ? car.n : null });
    }
    if (!racers.length) return null;
    return { racers, emails: hh.e.filter((/** @type {any} */ e) => typeof e === 'string').slice(0, 4) };
  }

  /** POST /v1/grandprix/jobs/:id/send {upload, key, household?, sibs?, cars?}: start the job. @param {string} id @param {any} b */
  async send(id, b) {
    if (!this.configured()) return json({ ok: false, reason: 'not-configured' }, 503);
    const r = await this.byUpload(id, b);
    if (r.refusal) return r.refusal;
    const job = r.job;
    if (job.next !== job.parts) return fail('Part of it did not arrive. Try again.', 400, { reason: 'parts', next: job.next });
    const key = String(b?.key || '');
    if (!KEY_RE.test(key)) return fail('That is not a key.', 400, { reason: 'bad-key' });
    // One send per sign-up at a time (IP-20261216-04): claimed in memory before the first await,
    // so two sends of one sign-up's print cannot both pass the "printed" check. An update is claimed
    // by its own id: the same one sent twice at once must not start two jobs that read one stack.
    const claim = job.kind === 'print' && job.signup ? job.signup : job.id;
    if (this.sending.has(claim)) return fail('This sign-up is being sent already.', 409, { reason: 'busy' });
    this.sending.add(claim);
    try {
      return await this.sendClaimed(job, key, b);
    } finally {
      this.sending.delete(claim);
    }
  }

  /** send(), once the sign-up is claimed. @param {any} job @param {string} key @param {any} b */
  async sendClaimed(job, key, b) {
    let entry = null;
    let extra = null;
    let changedAgain = () => false;
    if (job.signup) {
      const { season } = await this.grandPrix().season();
      const doc = await this.grandPrix().list(season.season);
      const e = doc.data.list.find((/** @type {any} */ x) => x.id === job.signup && !x.cancelled);
      if (!e) { await this.drop(job); return fail('That sign-up is gone.', 404, { reason: 'not-found' }); }
      entry = GpJobs.entryOf(e);
      if (job.kind === 'print' && (await this.state()).printed[job.signup]) { await this.drop(job); return fail('This sign-up was printed already.', 409, { reason: 'printed' }); }
      // The names go by place in the sign-up: `cars`, the numbers they (and a first stack's sheets) were made
      // for, and the cars read above must still be the sign-up's, or a name could print on another racer's
      // sheet. Racers only added after a first stack was drawn are left to their change's own update.
      const made = Array.isArray(b?.cars) ? b.cars.map((/** @type {any} */ n) => ({ n })) : job.cars || entry.cars;
      const drawn = (/** @type {any[]} */ all) => (job.kind === 'print' ? all.slice(0, made.length) : all);
      const cars = entry.cars = drawn(entry.cars);
      const fam = await this.family(b, entry, season, job.signup);
      if (fam) extra = await sealWithKey(key, fam);
      changedAgain = () => !made.length || !doc.data.list.includes(e) || !sameCars(drawn(e.cars), cars) || !sameCars(made, cars);
    }
    // The state (held in memory, state()) read again right here, then checked and marked with no
    // await in between: another send's marks and counters are never written over with a stale copy.
    // Marked BEFORE the dispatch: one print per sign-up, ever (a failed start is not tried again).
    const st = await this.state();
    if (job.kind === 'print' && st.printed[job.signup]) { await this.drop(job); return fail('This sign-up was printed already.', 409, { reason: 'printed' }); }
    if (changedAgain()) { await this.drop(job); return fail('This sign-up was changed again. That change has its own update.', 409, { reason: 'changed-again' }); }
    const t = this.now();
    /** @type {any} */
    let prints = {};   // an update: the cars to print now, and whether they are the sign-up's first stack
    if (job.kind === 'print') {
      st.printed[job.signup] = t;
      st.checked[job.signup] = t;   // printed by a page that sends its picks: repair() leaves it alone
      const cars = entry?.cars || [];
      markPrinted(st, job.signup, cars).out[job.id] = { at: t, n: cars.length };
      this.countPrint(st, job.net, t);
      st.status[job.signup] = { ...(st.status[job.signup] || {}), print: 'sending', at: t };
    } else if (job.kind === 'update') {
      st.updates[job.signup] = [...(st.updates[job.signup] || []).filter((/** @type {number} */ x) => t - x < DAY_MS), t];
      // Printed, with no record of its cars (keepPrinted did not run): nothing is printed again.
      const cars = entry?.cars || [];
      const rec = markPrinted(st, job.signup, st.printed[job.signup] && !st.cars[job.signup] ? cars : []);
      const add = unprinted(rec, cars);
      // Past a day's cap the rows still follow; the sheets stay unprinted and status() says so.
      if (add.length && this.printsLeft(st, job.net)) {
        const first = !st.printed[job.signup];
        markPrinted(st, job.signup, cars, add);
        rec.out[job.id] = { at: t, n: add.length };   // until the job reports (done)
        this.countPrint(st, job.net, t);
        if (first) { st.printed[job.signup] = t; st.checked[job.signup] = t; }
        st.status[job.signup] = { ...(st.status[job.signup] || {}), ...(first ? { print: 'sending' } : {}), at: t };
        prints = { printCars: add, ...(first ? { first } : {}) };
      }
    } else {
      st.leader += 1;
      st.leaderLast = { print: 'sending', at: t };
    }
    await this.saveState(st);
    await this.storage.put(jobKey(job.id), { ...job, sent: t, entry, ...prints, ...(extra ? { extra } : {}) });
    const d = await this.prints().dispatch(GP_JOBS_WORKFLOW, { gp_job: `${job.id}.${key}` });
    if (!d.ok) {
      const after = await this.state();
      if (job.kind === 'print' || prints.first) after.status[job.signup] = { ...(after.status[job.signup] || {}), print: 'failed', at: t };
      const rec = after.cars[job.signup];
      if (rec) { delete rec.out[job.id]; rec.lost += prints.printCars?.length || 0; }   // still marked, and `lost`: never tried again
      if (job.kind === 'leader') after.leaderLast = { print: 'failed', at: t };
      await this.saveState(after);
      await this.drop(job);
      return this.prints().dispatchFailed(d);
    }
    return json({ ok: true, family: extra ? 'added' : 'none' });
  }

  /**
   * The cancel hook (grandprix.js cancel): the rows are marked Cancelled and struck through. The
   * car numbers and the sign-up id only; best effort, never holds the cancel up for long.
   * `notMe` (gpnotme.js, owner 2026-12-12): the job also prints a one-page CANCEL CAR sheet
   * downstairs (car numbers and leagues only), so the race sheets come out of the stack.
   * @param {string} signup @param {{ n: number|null, league: string }[]} cars @param {{ notMe?: boolean }} [o]
   */
  async cancelled(signup, cars, { notMe = false } = {}) {
    try {
      if (!this.configured() || !isSignupId(signup)) return;
      const st = await this.state();
      const t = this.now();
      const ups = (st.updates[signup] || []).filter((/** @type {number} */ x) => t - x < DAY_MS);
      if (ups.length >= GP_UPDATES_PER_SIGNUP_DAY && !notMe) return;
      st.updates[signup] = [...ups, t];
      await this.saveState(st);
      await this.sweep();
      const id = Array.from(randomBytes(8), (b) => b.toString(16).padStart(2, '0')).join('');
      const job = { id, upload: '', kind: 'cancel', signup, parts: 0, chars: 0, next: 0, pages: 0, at: t, sent: t, entry: { cars: cars.map((c) => ({ n: c.n, league: c.league })) }, ...(notMe ? { notMe: true } : {}) };
      await this.storage.put(jobKey(id), job);
      const d = await this.prints().dispatch(GP_JOBS_WORKFLOW, { gp_job: id }, { timeoutMs: 8000 });
      if (!d.ok) { await this.drop(job); this.log(`[gpjobs] the cancel job did not start (${d.status})`); }
    } catch {
      this.log('[gpjobs] the cancel job did not start');
    }
  }

  /**
   * Until 2026-12-28 the page left the brothers and sisters tapped from the family on file out of
   * the print, the Drive copies and the spreadsheet (it never sent their picks). Each sign-up
   * printed before then is looked at ONCE: the names its confirmation to the family listed are
   * still kept sealed for the reminders (gpreminder.js `home`: the matched child, then the tapped
   * ones), so with exactly one tapped child a `missing` job is sent: the job gives them the car
   * with no row yet, prints that one race sheet, and saves the copy and the row. More than one
   * cannot be told apart by car, so the leaders' card says they are missing. Marked before the
   * dispatch, never sent twice. Never throws.
   */
  async repair() {
    if (this.repaired || !this.configured()) return;
    this.repaired = true;
    try {
      const { season } = await this.grandPrix().season();
      const { data } = await this.grandPrix().list(season.season);
      const st = await this.state();
      for (const e of data.list) {
        if (e.cancelled || !st.printed[e.id] || st.checked[e.id]) continue;
        const t = this.now();
        st.checked[e.id] = t;
        await this.saveState(st);
        const home = await this.grandPrix().reminders?.open(`${e.id}|home`);
        const tapped = Array.isArray(home?.names) ? home.names.slice(1) : [];
        if (!tapped.length) continue;
        const entry = GpJobs.entryOf(e);
        const sameCars = Array.isArray(home.cars) && home.cars.length === entry.cars.length && home.cars.every((/** @type {any} */ n, /** @type {number} */ i) => n === entry.cars[i].n);
        st.status[e.id] = { ...(st.status[e.id] || {}), short: tapped.length };
        await this.saveState(st);
        if (tapped.length !== 1 || !sameCars) { this.log('[gpjobs] race sheets were left out of a print; the leaders\u2019 card says so'); continue; }
        const key = toBase64Url(randomBytes(32));
        const extra = await sealWithKey(key, { missing: splitName(tapped[0]), emails: Array.isArray(home.to) ? home.to : [] });
        await this.sweep();
        const id = Array.from(randomBytes(8), (b) => b.toString(16).padStart(2, '0')).join('');
        const job = { id, upload: '', kind: 'missing', signup: e.id, parts: 0, chars: 0, next: 0, pages: 2, at: t, sent: t, entry, extra };
        await this.storage.put(jobKey(id), job);
        const d = await this.prints().dispatch(GP_JOBS_WORKFLOW, { gp_job: `${id}.${key}` }, { timeoutMs: 8000 });
        if (!d.ok) { await this.drop(job); this.log(`[gpjobs] the missing race sheet's job did not start (${d.status})`); }
      }
    } catch {
      this.log('[gpjobs] the check for missing race sheets failed');
    }
  }

  // ── the print job's routes (the machine token) ──────────────────────────────

  /** GET /v1/grandprix/jobs/:id: the job as the print job needs it. @param {string} id */
  async fetchJob(id) {
    const job = await this.job(id);
    if (!job || !job.sent || job.next !== job.parts) return fail('There is no job by that name.', 404, { reason: 'no-job' });
    let ct = '';
    for (let n = 0; n < job.parts; n += 1) {
      const p = await this.storage.get(partKey(job.id, n));
      if (typeof p !== 'string') return fail('Part of the job is missing.', 410, { reason: 'gone' });
      ct += p;
    }
    const { season } = await this.grandPrix().season();
    return json({ kind: job.kind, signup: job.signup, pages: job.pages, season, entry: job.entry || null, ct: ct || null, extra: job.extra || null, ...(job.printCars ? { printCars: job.printCars } : {}), ...(job.notMe ? { notMe: true } : {}) });
  }

  /**
   * POST /v1/grandprix/jobs/:id/mail {key, files}: the family-on-file racers' sheets, mailed ONLY
   * to the on-file address(es) sealed in the job (never an address from the request). Once.
   * @param {string} id @param {any} b
   */
  async mailFamily(id, b) {
    const job = await this.job(id);
    if (!job || !job.extra) return fail('There is no family email in that job.', 404, { reason: 'no-job' });
    if (job.mailed) return fail('That email was sent already.', 409, { reason: 'mailed' });
    const key = String(b?.key || '');
    const fam = KEY_RE.test(key) ? await openWithKey(key, job.extra) : null;
    if (!fam || !Array.isArray(fam.racers) || !Array.isArray(fam.emails)) return fail('That key does not open the job.', 400, { reason: 'bad-key' });
    const files = Array.isArray(b?.files) ? b.files : [];
    if (files.length !== fam.racers.length || !files.every((/** @type {any} */ f) => typeof f === 'string' && B64_RE.test(f))) return fail('Send one PDF per racer.', 400, { reason: 'files' });
    const bytes = files.map((/** @type {string} */ f) => unb64(f));
    if (bytes.reduce((s, x) => s + x.length, 0) > GP_MAIL_MAX_BYTES || !bytes.every((x) => String.fromCharCode(...x.subarray(0, 5)) === '%PDF-')) {
      return fail('Those are not race sheets.', 400, { reason: 'files' });
    }
    const to = fam.emails.filter((/** @type {string} */ e) => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(e));
    const cm = this.mail();
    if (!to.length) return json({ mailed: 'none' });
    if (!cm || !cm.configured()) return json({ mailed: 'off' });
    // Marked before Microsoft is asked: never mailed twice.
    await this.storage.put(jobKey(job.id), { ...job, mailed: this.now() });
    const { season } = await this.grandPrix().season();
    const res = await cm.graph('POST', `/users/${encodeURIComponent(cm.from())}/sendMail`, {
      saveToSentItems: false,   // children's names and sheets are not left in the shared mailbox
      message: withBcc({
        subject: GP_MAIL_SUBJECT,
        body: { contentType: 'html', content: familyMail(season, fam.racers) },
        toRecipients: to.map((/** @type {string} */ address) => ({ emailAddress: { address } })),
        attachments: fam.racers.map((/** @type {any} */ r, /** @type {number} */ i) => ({
          '@odata.type': '#microsoft.graph.fileAttachment', name: sheetFileName(r), contentType: 'application/pdf', contentBytes: files[i],
        })),
      }),
    });
    if (!res.ok) { this.log(`[gpjobs] the family's race sheets were not mailed (${res.status})`); return json({ mailed: 'failed' }); }
    return json({ mailed: 'sent', to: to.map(maskEmail) });
  }

  /** POST /v1/grandprix/jobs/:id/done {print, drive, sheet, mail, sheets?, noSheet?}: the outcome; the job is deleted. @param {string} id @param {any} b */
  async done(id, b) {
    const job = await this.storage.get(jobKey(id));
    if (!job) return json({ ok: true });
    const pick = (/** @type {any} */ v) => (STATES.includes(v) ? v : null);
    const st = await this.state();
    const t = this.now();
    if (job.kind === 'leader') st.leaderLast = { print: pick(b?.print) || 'failed', at: t };
    else if (job.kind === 'purge') {
      const season = String(job.entry?.season || '');
      const was = st.purge[season] || {};
      const v = pick(b?.drive);
      if (v === 'deleted') st.purge[season] = { ...was, state: 'done', doneAt: t, next: null };
      else if (v === 'skipped') st.purge[season] = { ...was, state: 'skipped', doneAt: t, next: null };
      else st.purge[season] = { ...was, state: (was.tries || 0) >= GP_PURGE_TRIES ? 'failed' : 'due', next: t + GP_PURGE_RETRY_MS };
    } else if (job.signup) {
      const was = st.status[job.signup] || {};
      const next = { ...was, at: t };
      if (job.kind === 'missing' && pick(b?.print) === 'sent') delete next.short;   // repair(): the sheet left out has printed
      if (job.kind === 'print') {
        next.print = pick(b?.print) || 'failed';
        // Fewer race sheets than cars (a racer whose name could not be read): the leaders' card says so.
        const cars = (job.entry?.cars || []).length;
        const short = Number.isInteger(b?.sheets) ? cars - b.sheets : 0;
        if (next.print === 'sent' && short > 0) next.short = short; else delete next.short;
      }
      const rec = st.cars[job.signup];
      if (rec) delete rec.out[job.id];
      if (job.printCars) {
        if (job.first) next.print = pick(b?.print) || 'failed';
        // `noSheet`: racers the job had no name for. They never printed, so their number is unmarked
        // and a later change can print them. One without a number stays marked and `lost`: their place may
        // be another's by now, whose sheet would print twice. A failed or unclear print stays marked too.
        const no = job.printCars.filter((/** @type {number} */ i) => Array.isArray(b?.noSheet) && b.noSheet.includes(i));
        const free = no.map((/** @type {number} */ i) => job.entry.cars[i].n).filter((/** @type {any} */ n) => typeof n === 'number');
        const printed = pick(b?.print) === 'sent' ? job.printCars.length - no.length : 0;
        if (rec) { rec.n = rec.n.filter((/** @type {number} */ n) => !free.includes(n)); rec.lost += job.printCars.length - free.length - printed; }
        if (no.length === job.printCars.length) this.uncountPrint(st, job);
      }
      if (job.kind === 'cancel' && job.notMe) next.cancelSheet = pick(b?.print) || 'failed';   // the CANCEL CAR sheet (gpnotme.js)
      for (const k of ['drive', 'sheet', 'mail']) { const v = pick(b?.[k]); if (v && v !== 'none') next[k] = v; }
      st.status[job.signup] = next;
    }
    await this.saveState(st);
    await this.drop(job);
    return json({ ok: true });
  }

  /** GET /v1/grandprix/jobs/status (leaders): per sign-up, no names; the season's Drive copies and when they go. */
  async status() {
    const st = await this.state();
    const { season } = await this.grandPrix().season();
    const t = this.now();
    // `short`, the sheets missing: left out of the first stack, lost, on a job that never reported back, or
    // not printed at all. `adding`: a job with sheets is on its way.
    const signups = { ...st.status };
    for (const e of (await this.grandPrix().list(season.season)).data.list) {
      if (e.cancelled) continue;
      const rec = st.cars[e.id];
      const s = { ...signups[e.id] };
      const out = /** @type {any[]} */ (Object.values(rec?.out || {}));
      const late = out.filter((o) => t - o.at > GP_JOB_LOST_MS);
      let short = (s.short || 0) + (rec ? rec.lost + late.reduce((n, o) => n + o.n, 0) + unprinted(rec, e.cars).length : 0);
      if (s.print === 'sending' && t - (st.printed[e.id] || 0) > GP_JOB_LOST_MS) {
        s.print = 'none';
        if (!late.length) short += e.cars.length;   // sent before the jobs on their way were kept (2026-12-27)
      }
      if (!rec && !st.printed[e.id] && this.configured() && t - Date.parse(e.at) > GP_FIRST_PRINT_MS) short = e.cars.length;
      if (short) s.short = short;
      if (out.length > late.length) s.adding = Math.max(...out.map((o) => o.at));
      if (Object.keys(s).length) signups[e.id] = s;
    }
    const p = st.purge[season.season] || {};
    const drive = { season: season.season, deleteOn: new Date(purgeAt(season)).toISOString(), state: p.state || 'kept', deletedAt: p.state === 'done' && p.doneAt ? new Date(p.doneAt).toISOString() : null };
    return { ready: this.configured(), signups, leader: st.leaderLast, drive, today: { prints: st.prints, leader: st.leader }, limits: { prints: GP_PRINTS_PER_DAY, leader: GP_LEADER_PRINTS_PER_DAY, pages: GP_LEADER_PAGES_MAX - 1 } };
  }

  /**
   * The hook (grandprix.js clear(): the cron's purge and "Clear this season"): the season's
   * Drive copies are to be trashed. Marked due, then started at once (tick). A purge already on
   * its way is left alone; one done before is done again (sign-ups since may have made files).
   * @param {string} season
   */
  async purged(season) {
    try {
      const st = await this.state();
      const was = st.purge[season];
      if (!was || !['due', 'sending'].includes(was.state)) st.purge[season] = { state: 'due', tries: 0, next: this.now(), at: this.now() };
      // The per-sign-up statuses go with the sign-ups (no names, but nothing left to show).
      st.status = {};
      st.cars = {};
      await this.saveState(st);
      await this.tick();
    } catch {
      this.log('[gpjobs] the Drive purge could not be marked');
    }
  }

  /**
   * Start every Drive purge that is due (the cron and the Durable Object's alarm; never throws).
   * Marked `sending` with the try counted BEFORE the dispatch; a refused or lost start is due
   * again after GP_PURGE_RETRY_MS, until GP_PURGE_TRIES; at most GP_PURGES_PER_DAY a day.
   */
  async tick() {
    try {
      if (!this.configured()) return;
      const st = await this.state();
      const t = this.now();
      for (const [season, p] of Object.entries(st.purge)) {
        const stale = p.state === 'sending' && t - (p.sentAt || 0) > GP_JOB_TTL_MS;   // a job that never reported back
        if (!(p.state === 'due' || stale) || (p.next && t < p.next)) continue;
        if ((p.tries || 0) >= GP_PURGE_TRIES) { st.purge[season] = { ...p, state: 'failed' }; await this.saveState(st); continue; }
        if (st.purges >= GP_PURGES_PER_DAY) break;
        st.purges += 1;
        const tries = (p.tries || 0) + 1;
        st.purge[season] = { ...p, state: 'sending', tries, sentAt: t, next: t + GP_PURGE_RETRY_MS };
        await this.saveState(st);
        const id = Array.from(randomBytes(8), (b) => b.toString(16).padStart(2, '0')).join('');
        const job = { id, upload: '', kind: 'purge', signup: null, parts: 0, chars: 0, next: 0, pages: 0, at: t, sent: t, entry: { season } };
        await this.storage.put(jobKey(id), job);
        const d = await this.prints().dispatch(GP_JOBS_WORKFLOW, { gp_job: id }, { timeoutMs: 8000 });
        if (!d.ok) {
          await this.drop(job);
          const after = await this.state();
          after.purge[season] = { ...after.purge[season], state: tries >= GP_PURGE_TRIES ? 'failed' : 'due', next: t + GP_PURGE_RETRY_MS };
          await this.saveState(after);
          this.log(`[gpjobs] the Drive purge did not start (${d.status})`);
          return;
        }
      }
    } catch {
      this.log('[gpjobs] the Drive purge tick failed');
    }
  }
}

/** @param {import('./registry.js').Registry} registry @param {any} core the SyncCore */
export function mountGpJobs(registry, core) {
  const g = () => /** @type {GpJobs} */ (core.gpJobs);
  const ready = (/** @type {(ctx: import('./registry.js').RouteContext) => Promise<Response>} */ fn) => async (/** @type {import('./registry.js').RouteContext} */ ctx) => {
    if (!g().configured()) return json({ ok: false, reason: 'not-configured' }, 503);
    return fn(ctx);
  };
  const machine = (/** @type {(ctx: import('./registry.js').RouteContext) => Promise<Response>} */ fn) => async (/** @type {import('./registry.js').RouteContext} */ ctx) => {
    if (!core.prints.machineOk(ctx.request)) return fail('Not signed in.', 401, { reason: 'signed-out' });
    if (!ID_RE.test(ctx.params.id || '')) return fail('There is no job by that name.', 404, { reason: 'no-job' });
    return fn(ctx);
  };
  registry.add('POST', '/v1/grandprix/jobs', 'public', ready(async ({ body, request, ip }) => g().start(await body(), request.headers.get('X-GP-Token'), ip)));
  registry.add('POST', '/v1/grandprix/jobs/leader', 'session', ready(async ({ body }) => g().startLeader(await body())));
  registry.add('GET', '/v1/grandprix/jobs/status', 'session', async () => json(await g().status()));
  registry.add('PUT', '/v1/grandprix/jobs/:id/:n', 'public', ready(async ({ params, body }) => g().part(params.id, params.n, await body())));
  registry.add('POST', '/v1/grandprix/jobs/:id/send', 'public', async ({ params, body }) => g().send(params.id, await body()));
  registry.add('GET', '/v1/grandprix/jobs/:id', 'public', machine(async ({ params }) => g().fetchJob(params.id)));
  registry.add('POST', '/v1/grandprix/jobs/:id/mail', 'public', machine(async ({ params, body }) => g().mailFamily(params.id, await body(GP_MAIL_BODY_MAX))));
  registry.add('POST', '/v1/grandprix/jobs/:id/done', 'public', machine(async ({ params, body }) => g().done(params.id, await body())));
}
