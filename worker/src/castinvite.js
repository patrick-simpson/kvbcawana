// @ts-check
// Cast: "Invite a presenter" (owner 2026-12-02, for the one-time VISITOR giving a talk on a
// Sunday night; routes.md 10.18 "Invite a presenter"). The church's tech helper makes an
// invite at the desk (the presenter's name, the date); the visitor opens the link at home
// (cast.kvbchurch.org/#invite=<token>), sends their slides, video files, photos or a YouTube
// link ahead and rehearses on their own device. On the night their things are already in the
// plan, a section named after them, and "Start my presentation" puts the first one up.
//
// Storage (this Durable Object), OUTLIVING the room like the slides (slides.js is the model):
// opening, closing or resetting the room never clears any of it.
//   castinv:<id>                {id, hash, name, date, createdAt, expiresAt, section, items:
//                               [{id, item, bytes}], bytes, sent: {day, bytes}} or, once
//                               revoked, a tombstone {id, hash, revokedAt, expiresAt} so the
//                               link says so calmly until it would have ended
//   castinvmeta:<fileId> / castinvpart:<fileId>:<n>   its files (a second copy of the
//                               engine's file store, classroom.js, under its own keys)
//   castnotes:<fileId>          a converted PowerPoint's sealed speaker notes (cast.js's key)
//
// The token: `i` + 32 random base36 characters (about 165 bits), shown ONCE to the helper and
// never stored: only its SHA-256. Never logged. It lasts to the end of the given date in
// America/New_York plus one day's grace (INVITE_GRACE_DAYS); the cron (and every invite read)
// deletes everything of an invite past that.
//
// The free plan (CLAUDE.md "Costs"): at most INVITES_LIVE_MAX live invites, each at most
// INVITE_FILES_MAX files / INVITE_ITEMS_MAX things and INVITE_BYTES_MAX bytes, all of them
// together INVITES_BYTES_MAX (shown to the helper; uploads started and not finished count
// too, `pendingBytes`). With the slides' 1 GiB and the room's
// 240 MB that stays under 2 GB of the account's 5 GB of Durable Object storage. Writes: an
// invite may send at most INVITE_SENT_PER_DAY bytes a day (about 6,400 stored parts, well
// inside the daily allowance), and start INVITE_UPLOADS_PER_HOUR uploads an hour.
//
// Who may do what: the desk (the lobby computer's own sign-in, 'session' routes) creates,
// lists and revokes; the invite holder (header X-Cast-Invite) reads their invite, sends and
// removes their own things and reads them back for rehearsal; nobody else. A presenter token
// can never make an invite. "Start my presentation" needs BOTH the invite and the night's
// presenter token (the code on the TV).

import { CLASSROOM_FILE_MAX_BYTES, CLASSROOM_FILE_TYPES, cleanPlanSections, fileLimits, isClipType, isFileId, kindOfType, oneLine, sanitizeLineupEntry, sanitizePlan } from '../../shared/classroomRemote.js';
import { Classroom, newId } from './classroom.js';
import { fail, json } from './http.js';

/** Live invites at once (each one a visiting presenter). */
export const INVITES_LIVE_MAX = 5;
/** Files an invite may hold (a PowerPoint, a couple of videos, a few photos). */
export const INVITE_FILES_MAX = 6;
/** Things in all (files, and YouTube or Facebook links). */
export const INVITE_ITEMS_MAX = 10;
/** Bytes an invite may hold: one 200 MB video and a PowerPoint's slides beside it. */
export const INVITE_BYTES_MAX = 250 * 1024 * 1024;
/** Bytes every invite together may hold (shown to the helper). */
export const INVITES_BYTES_MAX = 500 * 1024 * 1024;
/** Bytes an invite may send in a day (a video sent, removed and sent again still fits). */
export const INVITE_SENT_PER_DAY = 600 * 1024 * 1024;
/** Uploads an invite may start in an hour (memory only). */
export const INVITE_UPLOADS_PER_HOUR = 20;
/** Invites the desk may make in a day (memory only). */
export const INVITES_PER_DAY = 20;
/** An invite may be dated this far ahead at most. */
export const INVITE_AHEAD_DAYS = 60;
/** Its link still works this many days after its date (a late Sunday, a second service). */
export const INVITE_GRACE_DAYS = 1;
export const INVITE_NAME_MAX = 60;
export const INVITE_ZONE = 'America/New_York';
const PREFIX = 'castinv:';
const TOKEN_RE = /^i[a-z0-9]{32}$/;
const ID_RE = /^v[a-z0-9]{12}$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

/** SHA-256 of a token, hex. @param {string} token */
async function hashOf(token) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`invite:${token}`)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** How far `tz` is ahead of UTC at `ms` (ms). @param {number} ms @param {string} tz */
function zoneOffset(ms, tz) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms));
  const g = (/** @type {string} */ type) => Number(p.find((x) => x.type === type)?.value);
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour') % 24, g('minute'), g('second')) - Math.floor(ms / 1000) * 1000;
}

/** The date (YYYY-MM-DD) at `ms` in the church's zone. @param {number} ms */
export function churchDate(ms) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: INVITE_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}

/** Midnight at the start of a date in the church's zone, as ms. @param {number} y @param {number} m 1-12 @param {number} d */
export function churchMidnight(y, m, d) {
  const guess = Date.UTC(y, m - 1, d);
  let t = guess - zoneOffset(guess, INVITE_ZONE);
  const again = zoneOffset(t, INVITE_ZONE);
  if (guess - again !== t) t = guess - again;
  return t;
}

/** When an invite for `date` ends: the end of that day, plus the grace. @param {string} date */
export function inviteEnds(date) {
  const m = DATE_RE.exec(date);
  if (!m) return 0;
  return churchMidnight(Number(m[1]), Number(m[2]), Number(m[3]) + 1 + INVITE_GRACE_DAYS);
}

/** A date the helper typed: a real YYYY-MM-DD from today to INVITE_AHEAD_DAYS ahead, else ''. @param {unknown} v @param {number} now */
export function inviteDate(v, now) {
  const m = DATE_RE.exec(String(v || ''));
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (d.getUTCFullYear() !== Number(m[1]) || d.getUTCMonth() !== Number(m[2]) - 1 || d.getUTCDate() !== Number(m[3])) return '';
  const today = churchDate(now);
  const last = churchDate(now + INVITE_AHEAD_DAYS * DAY_MS);
  return v >= today && v <= last ? /** @type {string} */ (v) : '';
}

/** What an invite holder (and the desk) sees of one thing. @param {{ id: string, item: any, bytes?: number }} x */
function itemView(x) {
  const i = x.item;
  return { id: x.id, kind: i.kind, title: i.title || '', ...(i.file ? { file: i.file, type: i.type } : {}), ...(i.youtube ? { youtube: i.youtube } : {}), ...(i.href ? { href: i.href } : {}), bytes: Number(x.bytes) || 0 };
}

export class Invites {
  /**
   * @param {{ storage: any, now: () => number, ring: (payload: Record<string, unknown>) => void, cast: any }} deps
   */
  constructor({ storage, now, ring, cast }) {
    this.storage = storage;
    this.now = now;
    this.cast = cast;
    /** The invites' files: the engine's file store under keys of their own (never the room's). */
    this.files = new Classroom({
      storage, now, ring, fetchFn: () => Promise.reject(new Error('no links here')),
      room: { what: 'cast-invite', buttonsKey: 'castinv:buttons', stageKey: 'castinv:stage', filePrefix: 'castinvmeta:', partPrefix: 'castinvpart:', cast: true },
    });
    // A converted PowerPoint's sealed notes go with its file.
    this.files.onFileDeleted = (/** @type {string} */ id) => storage.delete(`castnotes:${id}`);
    /** Rates, memory only. */
    this.made = { since: 0, n: 0 };
    /** @type {Map<string, { since: number, n: number }>} */
    this.uploads = new Map();
    /** Every change runs one at a time (an invite's caps are checked and written in order). @type {Promise<any>} */
    this.chain = Promise.resolve();

    // The room's hooks (cast.js): an invite's file counts as a file of the room for the plan,
    // the TV and the previews, and is never cleared with the room.
    cast.inviteFile = (/** @type {string} */ id) => this.liveFile(id);
    cast.inviteFiles = () => this.liveFiles();
    cast.readInviteFile = (/** @type {string} */ id) => this.files.readFile(id);
    cast.inviteResult = (/** @type {string} */ inviteId, /** @type {Uint8Array} */ bytes, /** @type {string} */ name) => this.convertedFile(inviteId, bytes, name);
    cast.engine.fileFound = (/** @type {string} */ id) => this.liveFile(id);
    cast.readyTonight = () => this.readyTonight();
  }

  /** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
  serial(fn) {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => {});
    return run;
  }

  /** Every stored invite (tombstones too), past ones deleted first. */
  async all() {
    const t = this.now();
    const out = [];
    for (const [key, inv] of await this.storage.list({ prefix: PREFIX })) {
      if (!inv?.id || key !== PREFIX + inv.id) continue;
      if (t >= (Number(inv.expiresAt) || 0)) { await this.drop(inv); continue; }
      out.push(inv);
    }
    return out;
  }

  /** Live invites (not revoked), oldest first. */
  async live() {
    return (await this.all()).filter((i) => !i.revokedAt).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }

  /** Everything of an invite deleted (its files, its things in the plan, its record). @param {any} inv */
  async drop(inv) {
    await this.dropItems(inv, inv.items || []);
    await this.storage.delete(PREFIX + inv.id);
  }

  /** Things of an invite deleted: their files, and their entries in the plan. @param {any} inv @param {any[]} items */
  async dropItems(inv, items) {
    for (const x of items) {
      if (!x.item?.file) continue;
      const meta = await this.storage.get(`castinvmeta:${x.item.file}`);
      if (meta) await this.files.deleteFile(meta);
    }
    await this.planDrop(inv, new Set(items.map((x) => x.id)));
  }

  /** The cron's tidy-up (and every list): past invites deleted; unfinished uploads no thing names, too. */
  async sweep() {
    const all = await this.all();
    const named = new Set(all.flatMap((i) => (i.items || []).map((/** @type {any} */ x) => x.item?.file)).filter(Boolean));
    const t = this.now();
    for (const [, meta] of await this.storage.list({ prefix: 'castinvmeta:' })) {
      if (!meta?.id || named.has(meta.id)) continue;
      // An upload still going (a part within the hour) belongs to an invite; anything else is left over.
      if (!meta.done && t - (Number(meta.lastAt) || Number(meta.at) || 0) < HOUR_MS) continue;
      await this.files.deleteFile(meta);
    }
  }

  /** The invite a request's X-Cast-Invite names, or why not. @param {Request} request */
  async holder(request) {
    const token = request.headers.get('X-Cast-Invite') || '';
    if (!TOKEN_RE.test(token)) return { inv: null, reason: 'invite' };
    const hash = await hashOf(token);
    const inv = (await this.all()).find((i) => i.hash === hash);
    if (!inv) return { inv: null, reason: 'invite' };
    if (inv.revokedAt) return { inv: null, reason: 'revoked' };
    return { inv, reason: '' };
  }

  /** A file of a live invite (finished). @param {string} id */
  async liveFile(id) {
    if (!isFileId(id)) return false;
    const meta = await this.storage.get(`castinvmeta:${id}`);
    if (!meta?.done) return false;
    return (await this.live()).some((i) => (i.items || []).some((/** @type {any} */ x) => x.item?.file === id));
  }

  /** Every file of every live invite. */
  async liveFiles() {
    return new Set((await this.live()).flatMap((i) => (i.items || []).map((/** @type {any} */ x) => x.item?.file)).filter(Boolean));
  }

  /** Bytes every invite holds now. */
  async allBytes() {
    return (await this.live()).reduce((n, i) => n + (Number(i.bytes) || 0), 0);
  }

  /* ── The plan: the invite's things are a section named after the presenter ── */

  /** The invite's section, with these entries added or put back (missing ones only). @param {any} inv @param {any[]} items */
  async planAdd(inv, items) {
    const plan = this.cast.plan;
    await plan.load();
    // From here to the assignment: no await (cast.js's own rule for the plan).
    const doc = plan.data;
    const sections = doc.sections.map((/** @type {any} */ s) => ({ ...s, entries: [...s.entries] }));
    let sec = sections.find((/** @type {any} */ s) => s.id === inv.section);
    const have = new Set(sections.flatMap((/** @type {any} */ s) => s.entries.map((/** @type {any} */ e) => e.id)));
    const add = items.filter((x) => !have.has(x.id)).map((x) => ({ id: x.id, item: x.item }));
    if (!add.length) return true;
    if (!sec) { sec = { id: inv.section, title: inv.name, entries: [] }; sections.push(sec); }
    sec.entries.push(...add);
    const clean = cleanPlanSections(sections);
    if (clean.problem) return false;
    plan.data = this.cast.planWith(doc, clean.sections, this.now());
    await plan.save();
    return true;
  }

  /** The invite's entries out of the plan (and its section, when that leaves it empty). @param {any} inv @param {Set<string>} ids */
  async planDrop(inv, ids) {
    const plan = this.cast.plan;
    await plan.load();
    const doc = plan.data;
    let sections = doc.sections
      .map((/** @type {any} */ s) => ({ ...s, entries: s.entries.filter((/** @type {any} */ e) => !ids.has(e.id)) }))
      .filter((/** @type {any} */ s) => !(s.id === inv.section && !s.entries.length));
    if (!sections.length) sections = sanitizePlan(null).sections;
    const before = doc.sections.reduce((n, /** @type {any} */ s) => n + s.entries.length, 0);
    const after = sections.reduce((n, s) => n + s.entries.length, 0);
    if (before === after && sections.length === doc.sections.length) return;
    plan.data = this.cast.planWith(doc, sections, this.now());
    await plan.save();
  }

  /* ── The desk ── */

  /** GET /v1/cast/desk/invites: every live invite, and the space they use. */
  async list() {
    await this.sweep();
    const live = await this.live();
    return json({
      ok: true,
      invites: live.map((i) => ({ id: i.id, name: i.name, date: i.date, expiresAt: i.expiresAt, items: (i.items || []).length, files: (i.items || []).filter((/** @type {any} */ x) => x.item?.file).length, bytes: Number(i.bytes) || 0, titles: (i.items || []).map((/** @type {any} */ x) => x.item?.title || '').slice(0, INVITE_ITEMS_MAX) })),
      bytes: live.reduce((n, i) => n + (Number(i.bytes) || 0), 0),
      max: INVITES_BYTES_MAX,
      liveMax: INVITES_LIVE_MAX,
      limits: { files: INVITE_FILES_MAX, items: INVITE_ITEMS_MAX, bytes: INVITE_BYTES_MAX },
      today: churchDate(this.now()),
    });
  }

  /** POST /v1/cast/desk/invites {name, date}: a new invite; its token is in this answer ONLY. @param {any} body */
  async create(body) {
    return this.serial(async () => {
      const name = oneLine(body?.name, INVITE_NAME_MAX);
      if (!name) return fail('Type the presenter’s name.', 400, { reason: 'name' });
      const t = this.now();
      const date = inviteDate(body?.date, t);
      if (!date) return fail(`Pick a date from today to ${INVITE_AHEAD_DAYS} days ahead.`, 400, { reason: 'date' });
      if (t - this.made.since > DAY_MS) this.made = { since: t, n: 0 };
      if (this.made.n >= INVITES_PER_DAY) return fail('That is a lot of invites today. Try again tomorrow.', 429, { reason: 'too-many' });
      if ((await this.live()).length >= INVITES_LIVE_MAX) return fail(`${INVITES_LIVE_MAX} invites are open already. Cancel one you no longer need first.`, 409, { reason: 'full', max: INVITES_LIVE_MAX });
      const token = newId('i', 32);
      const inv = { id: newId('v', 12), hash: await hashOf(token), name, date, createdAt: t, expiresAt: inviteEnds(date), section: newId('b', 12), items: [], bytes: 0, sent: { day: churchDate(t), bytes: 0 } };
      await this.storage.put(PREFIX + inv.id, inv);
      this.made.n += 1;
      return json({ ok: true, token, invite: { id: inv.id, name, date, expiresAt: inv.expiresAt, items: 0, files: 0, bytes: 0 } });
    });
  }

  /** DELETE /v1/cast/desk/invites/:id: cancelled; its things go; its link says so until it would have ended. @param {string} id */
  async revoke(id) {
    return this.serial(async () => {
      const inv = ID_RE.test(id || '') ? await this.storage.get(PREFIX + id) : null;
      if (!inv || inv.revokedAt) return fail('There is no such invite.', 404, { reason: 'no-invite' });
      await this.dropItems(inv, inv.items || []);
      await this.storage.put(PREFIX + id, { id, hash: inv.hash, revokedAt: this.now(), expiresAt: inv.expiresAt });
      return json({ ok: true });
    });
  }

  /** The invites dated today with something in them (the desk's "Ready: Mark Jones"). */
  async readyTonight() {
    const today = churchDate(this.now());
    return (await this.live()).filter((i) => i.date === today && (i.items || []).length).map((i) => ({ name: i.name, items: i.items.length, section: i.section }));
  }

  /* ── The invite holder (X-Cast-Invite) ── */

  /** GET /v1/cast/invite: the invite as its holder sees it. @param {any} inv */
  view(inv) {
    return json({
      ok: true,
      invite: { name: inv.name, date: inv.date, expiresAt: inv.expiresAt, today: churchDate(this.now()), section: inv.section, items: (inv.items || []).map(itemView), bytes: Number(inv.bytes) || 0 },
      limits: { files: INVITE_FILES_MAX, items: INVITE_ITEMS_MAX, bytes: INVITE_BYTES_MAX },
    });
  }

  /**
   * Bytes of invite files that are stored but no invite's thing yet (IP-20261209-07): uploads
   * started and not finished, and finished ones not yet added. They are in storage all the
   * same, so they count against the caps until finished or swept. A quiet unfinished upload
   * (no part within the hour) is deleted here, as the cron's sweep would. `except` is the file
   * being added now (its own bytes are the ones checked).
   * @param {string} [except] @returns {Promise<{ total: number, byInvite: Map<string, number> }>}
   */
  async pendingBytes(except = '') {
    const named = await this.liveFiles();
    const t = this.now();
    let total = 0;
    /** @type {Map<string, number>} */
    const byInvite = new Map();
    for (const [, meta] of await this.storage.list({ prefix: 'castinvmeta:' })) {
      if (!meta?.id || meta.id === except || named.has(meta.id)) continue;
      if (!meta.done && t - (Number(meta.lastAt) || Number(meta.at) || 0) >= HOUR_MS) { await this.files.deleteFile(meta); continue; }
      const n = Number(meta.bytes) || 0;
      total += n;
      if (meta.invite) byInvite.set(meta.invite, (byInvite.get(meta.invite) || 0) + n);
    }
    return { total, byInvite };
  }

  /** The size caps (things, files, this invite's bytes, all invites' bytes) for `bytes` more; an answer when one is hit. @param {any} inv @param {number} bytes @param {boolean} file @param {string} [except] */
  async capsFor(inv, bytes, file, except = '') {
    const items = inv.items || [];
    if (items.length >= INVITE_ITEMS_MAX) return fail(`An invite holds ${INVITE_ITEMS_MAX} things at most. Remove one first.`, 413, { reason: 'full' });
    if (file && items.filter((/** @type {any} */ x) => x.item?.file).length >= INVITE_FILES_MAX) return fail(`An invite holds ${INVITE_FILES_MAX} files at most. Remove one first.`, 413, { reason: 'full' });
    const pending = await this.pendingBytes(except);
    if ((Number(inv.bytes) || 0) + (pending.byInvite.get(inv.id) || 0) + bytes > INVITE_BYTES_MAX) return fail(`An invite holds ${Math.round(INVITE_BYTES_MAX / 1048576)} MB at most. Remove something first, or share your screen on the night.`, 413, { reason: 'too-big' });
    if ((await this.allBytes()) + pending.total + bytes > INVITES_BYTES_MAX) return fail('The church’s space for invites is full right now. Ask the church to make room, or bring it on the night.', 413, { reason: 'space' });
    return null;
  }

  /**
   * Room for `bytes` more in this invite (and all of them); an answer when there is none.
   * Says yes without charging when `charge` is false: the caller charges (`charge`) once
   * the work it guards has not been refused, so a refusal costs no quota.
   * @param {any} inv @param {number} bytes @param {boolean} file @param {boolean} [charge]
   */
  async roomFor(inv, bytes, file, charge = true) {
    const full = await this.capsFor(inv, bytes, file);
    if (full) return full;
    const t = this.now();
    const day = churchDate(t);
    const sent = inv.sent && inv.sent.day === day ? Number(inv.sent.bytes) || 0 : 0;
    if (sent + bytes > INVITE_SENT_PER_DAY) return fail('That is a lot sent today. Try again tomorrow.', 429, { reason: 'too-many' });
    const w = this.uploads.get(inv.id);
    if ((w && t - w.since <= HOUR_MS ? w.n : 0) >= INVITE_UPLOADS_PER_HOUR) return fail('That is a lot of uploads this hour. Wait a little.', 429, { reason: 'too-many' });
    if (charge) await this.charge(inv, bytes);
    return null;
  }

  /**
   * Count one upload of `bytes` against the invite's hour and day (after `roomFor(..., false)`
   * said yes). Run inside the invite's turn (`serial`): it changes only `sent` on the record
   * as stored now, read and written with no await between, so a thing added meanwhile is kept.
   * @param {any} inv @param {number} bytes
   */
  async charge(inv, bytes) {
    const t = this.now();
    const day = churchDate(t);
    const w = this.uploads.get(inv.id);
    const rate = w && t - w.since <= HOUR_MS ? w : { since: t, n: 0 };
    rate.n += 1;
    this.uploads.set(inv.id, rate);
    while (this.uploads.size > 32) this.uploads.delete(/** @type {string} */ (this.uploads.keys().next().value));
    const cur = await this.storage.get(PREFIX + inv.id);
    if (!cur || cur.revokedAt) return;
    const sent = cur.sent && cur.sent.day === day ? Number(cur.sent.bytes) || 0 : 0;
    await this.storage.put(PREFIX + inv.id, { ...cur, sent: { day, bytes: sent + bytes } });
  }

  /**
   * POST /v1/cast/invite/convert {bytes, name}: a PowerPoint, made into slides the usual way
   * (cast.js's conversion, kept as the invite's file). In the invite's turn like every other
   * change of it (IP-20261209-03): the record is read again here, and charged on that read.
   * @param {any} inv @param {any} body
   */
  async convertStart(inv, body) {
    return this.serial(async () => {
      const fresh = await this.storage.get(PREFIX + inv.id);
      const gone = goneAnswer(fresh);
      if (gone) return gone;
      // Room for the slides that come back (a PDF of 20 MB at most), reserved now.
      const full = await this.roomFor(fresh, CLASSROOM_FILE_MAX_BYTES, true, false);
      if (full) return full;
      // Charge the hour and day only once the conversion has started: a refusal costs nothing.
      const res = await this.cast.convertStart(body, `inv:${inv.id}`, { invite: inv.id });
      if (res.ok) await this.charge(fresh, CLASSROOM_FILE_MAX_BYTES);
      return res;
    });
  }

  /** POST /v1/cast/invite/files {type, bytes, name}: an upload starts (a picture, a PDF or a video). @param {any} inv @param {any} body */
  async fileStart(inv, body) {
    return this.serial(async () => {
      const type = body?.type;
      const bytes = Number(body?.bytes);
      if (!CLASSROOM_FILE_TYPES.includes(type) && !isClipType(type)) return this.files.startFile(body);
      if (!Number.isInteger(bytes) || bytes < 1 || bytes > fileLimits(type).max) return this.files.startFile(body);
      const fresh = await this.storage.get(PREFIX + inv.id);
      const gone = goneAnswer(fresh);
      if (gone) return gone;
      const full = await this.roomFor(fresh, bytes, true);
      if (full) return full;
      const res = await this.files.startFile({ type, bytes, name: body?.name });
      if (!res.ok) return res;
      const started = await res.clone().json();
      // Whose upload this is: only this invite may send its parts and finish it.
      const meta = await this.storage.get(`castinvmeta:${started.id}`);
      if (meta) await this.storage.put(`castinvmeta:${started.id}`, { ...meta, invite: inv.id });
      return res;
    });
  }

  /** An upload of this invite's (its parts and its finish). @param {any} inv @param {string} id */
  async uploadOf(inv, id) {
    if (!isFileId(id)) return false;
    const meta = await this.storage.get(`castinvmeta:${id}`);
    return Boolean(meta && meta.invite === inv.id);
  }

  /** POST /v1/cast/invite/files/:id/done: the file is finished, and becomes one of the invite's things (and the plan's). @param {any} inv @param {string} id */
  async fileDone(inv, id) {
    if (!(await this.uploadOf(inv, id))) return fail('There is no upload by that name.', 404);
    const res = await this.files.finishFile(id);
    if (!res.ok) return res;
    const f = await res.json();
    const meta = await this.storage.get(`castinvmeta:${id}`);
    return this.addFileItem(inv.id, { id, type: f.type, bytes: f.bytes, name: meta?.name || '' });
  }

  /** A finished file of an invite becomes one of its things (in the plan too). @param {string} inviteId @param {{ id: string, type: string, bytes: number, name: string }} f */
  async addFileItem(inviteId, f) {
    return this.serial(async () => {
      const inv = await this.storage.get(PREFIX + inviteId);
      if (!inv || inv.revokedAt) {
        const meta = await this.storage.get(`castinvmeta:${f.id}`);
        if (meta) await this.files.deleteFile(meta);
        return fail('This invite was cancelled.', 410, { reason: 'revoked' });
      }
      if ((inv.items || []).some((/** @type {any} */ x) => x.item?.file === f.id)) return this.view(inv);
      // Uploads started before any finished were each given room alone: the caps are checked again, now, against the invite as it is.
      const full = await this.capsFor(inv, f.bytes, true, f.id);
      if (full) {
        const meta = await this.storage.get(`castinvmeta:${f.id}`);
        if (meta) await this.files.deleteFile(meta);
        return full;
      }
      const eid = newId('b', 12);
      const title = oneLine(String(f.name || '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' '), 60) || (kindOfType(f.type) === 'clip' ? 'A video' : kindOfType(f.type) === 'pdf' ? 'Slides' : 'A picture');
      const entry = sanitizeLineupEntry({ id: eid, item: { id: eid, kind: kindOfType(f.type), file: f.id, type: f.type, title } });
      if (!entry) return fail('That file could not be added.', 400, { reason: 'type' });
      const next = { ...inv, items: [...(inv.items || []), { id: eid, item: entry.item, bytes: f.bytes }], bytes: (Number(inv.bytes) || 0) + f.bytes };
      await this.storage.put(PREFIX + inv.id, next);
      await this.planAdd(next, [{ id: eid, item: entry.item }]);
      return this.view(next);
    });
  }

  /** A PowerPoint made into slides for an invite (cast.js convertResult): stored as the invite's file. @param {string} inviteId @param {Uint8Array} bytes @param {string} name */
  async convertedFile(inviteId, bytes, name) {
    const inv = await this.storage.get(PREFIX + inviteId);
    if (!inv || inv.revokedAt) return null;
    const file = await this.files.storeBytes(bytes, name);
    if (!file || file.kind !== 'pdf') {
      if (file) { const meta = await this.storage.get(`castinvmeta:${file.id}`); if (meta) await this.files.deleteFile(meta); }
      return null;
    }
    const res = await this.addFileItem(inviteId, { id: file.id, type: file.type, bytes: file.bytes, name: `${name}.pdf` });
    if (!res.ok) return null;
    return file;
  }

  /** POST /v1/cast/invite/items {item}: a YouTube or Facebook video, by its link. @param {any} inv @param {any} body */
  async addLink(inv, body) {
    return this.serial(async () => {
      const fresh = await this.storage.get(PREFIX + inv.id);
      const gone = goneAnswer(fresh);
      if (gone) return gone;
      const eid = newId('b', 12);
      const entry = sanitizeLineupEntry({ id: eid, item: { ...(body?.item || {}), id: eid } });
      if (!entry || (entry.item.kind !== 'video' && entry.item.kind !== 'facebook')) return fail('Only a YouTube or Facebook video can be added by its link.', 400, { reason: 'item' });
      if ((fresh.items || []).length >= INVITE_ITEMS_MAX) return fail(`An invite holds ${INVITE_ITEMS_MAX} things at most. Remove one first.`, 413, { reason: 'full' });
      const next = { ...fresh, items: [...(fresh.items || []), { id: eid, item: entry.item, bytes: 0 }] };
      await this.storage.put(PREFIX + inv.id, next);
      await this.planAdd(next, [{ id: eid, item: entry.item }]);
      return this.view(next);
    });
  }

  /** DELETE /v1/cast/invite/items/:id: one thing out (its file deleted, out of the plan). @param {any} inv @param {string} id */
  async removeItem(inv, id) {
    return this.serial(async () => {
      const fresh = await this.storage.get(PREFIX + inv.id);
      const gone = goneAnswer(fresh);
      if (gone) return gone;
      const x = (fresh.items || []).find((/** @type {any} */ y) => y.id === id);
      if (!x) return this.view(fresh);
      await this.dropItems(fresh, [x]);
      const next = { ...fresh, items: fresh.items.filter((/** @type {any} */ y) => y.id !== id), bytes: Math.max(0, (Number(fresh.bytes) || 0) - (Number(x.bytes) || 0)) };
      await this.storage.put(PREFIX + inv.id, next);
      return this.view(next);
    });
  }

  /** GET /v1/cast/invite/files/:id (and its notes): the holder's own file, for the rehearsal. @param {any} inv @param {string} id */
  owns(inv, id) {
    return (inv.items || []).some((/** @type {any} */ x) => x.item?.file === id);
  }

  /**
   * POST /v1/cast/invite/start (the invite AND the night's presenter token): their things are
   * put back in the plan if someone took them out, and the first one goes up, as the plan's
   * own Show does. @param {any} inv @param {string} who
   */
  async start(inv, who) {
    const items = inv.items || [];
    if (!items.length) return fail('Nothing was sent ahead with this invite. Choose what to show instead.', 409, { reason: 'empty' });
    await this.planAdd(inv, items.map((/** @type {any} */ x) => ({ id: x.id, item: x.item })));
    return this.cast.planShow(who, { id: items[0].id });
  }
}

/** A holder's words for why their link does not open. @param {string} reason */
function holderRefused(reason) {
  if (reason === 'revoked') return fail('This invite was cancelled by the church. If you still plan to present, ask them for a new link.', 401, { reason: 'revoked' });
  return fail('This invite link has ended or is not complete. Ask the church for a new one.', 401, { reason: 'invite' });
}

/**
 * The refusal for an invite re-read inside a change (CAST-SEC-02): the holder's check ran
 * before the change waited its turn, so the invite may have been cancelled or ended since.
 * @param {any} fresh the stored invite, or null when it is gone
 */
function goneAnswer(fresh) {
  if (!fresh) return holderRefused('invite');
  if (fresh.revokedAt) return holderRefused('revoked');
  return null;
}

/**
 * The routes (routes.md 10.18 "Invite a presenter").
 * @param {import('./registry.js').Registry} registry
 * @param {any} core
 * @param {(fn: (ctx: any, who: string) => Promise<Response>) => (ctx: any) => Promise<Response>} presenter
 */
export function mountInvites(registry, core, presenter) {
  const v = () => /** @type {Invites} */ (core.invites);
  const c = () => core.cast;
  /** An invite holder's route: refused (calmly) without a live invite. */
  const holder = (/** @type {(ctx: any, inv: any) => Promise<Response>} */ fn) => async (/** @type {any} */ ctx) => {
    const { inv, reason } = await v().holder(ctx.request);
    if (!inv) return holderRefused(reason);
    return fn(ctx, inv);
  };
  // The desk (the lobby computer's own sign-in): make, list, cancel.
  registry.add('GET', '/v1/cast/desk/invites', 'session', async () => v().list());
  registry.add('POST', '/v1/cast/desk/invites', 'session', async ({ body }) => v().create(await body()));
  registry.add('DELETE', '/v1/cast/desk/invites/:id', 'session', async ({ params }) => v().revoke(params.id));
  // The invite holder.
  registry.add('GET', '/v1/cast/invite', 'public', holder(async (_ctx, inv) => v().view(inv)));
  registry.add('POST', '/v1/cast/invite/files', 'public', holder(async ({ body }, inv) => v().fileStart(inv, await body())));
  registry.add('PUT', '/v1/cast/invite/files/:id/:n', 'public', holder(async ({ params, request }, inv) => ((await v().uploadOf(inv, params.id)) ? v().files.putPart(params.id, params.n, request) : fail('There is no upload by that name.', 404))));
  registry.add('POST', '/v1/cast/invite/files/:id/done', 'public', holder(async ({ params }, inv) => v().fileDone(inv, params.id)));
  registry.add('GET', '/v1/cast/invite/files/:id', 'public', holder(async ({ params }, inv) => (v().owns(inv, params.id) ? v().files.readFile(params.id) : fail('There is no such file.', 404))));
  registry.add('GET', '/v1/cast/invite/files/:id/notes', 'public', holder(async ({ params }, inv) => (v().owns(inv, params.id) ? c().fileNotes(params.id) : fail('No notes came with these slides.', 404, { reason: 'no-notes' }))));
  registry.add('POST', '/v1/cast/invite/items', 'public', holder(async ({ body }, inv) => v().addLink(inv, await body())));
  registry.add('DELETE', '/v1/cast/invite/items/:id', 'public', holder(async ({ params }, inv) => v().removeItem(inv, params.id)));
  // A PowerPoint, made into slides the usual way (cast.js's conversion, kept as the invite's file).
  registry.add('POST', '/v1/cast/invite/convert', 'public', holder(async ({ body }, inv) => v().convertStart(inv, await body())));
  const ownConv = (/** @type {(ctx: any, inv: any) => Promise<Response>} */ fn) => holder(async (ctx, inv) => {
    const conv = await c().convertDoc(ctx.params.id);
    if (!conv || conv.invite !== inv.id) return fail('There is no upload by that name.', 404, { reason: 'no-upload' });
    return fn(ctx, inv);
  });
  registry.add('PUT', '/v1/cast/invite/convert/:id/:n', 'public', ownConv(async ({ params, request }) => c().convertPart(params.id, params.n, request)));
  registry.add('POST', '/v1/cast/invite/convert/:id/start', 'public', ownConv(async ({ params, body }, inv) => c().convertGo(params.id, await body(), `inv:${inv.id}`)));
  registry.add('GET', '/v1/cast/invite/convert/:id', 'public', ownConv(async ({ params }) => c().convertStatus(params.id)));
  // On the night: the invite and the code's token together.
  registry.add('POST', '/v1/cast/invite/start', 'public', presenter(async (ctx, who) => {
    const { inv, reason } = await v().holder(ctx.request);
    if (!inv) return holderRefused(reason);
    return v().start(inv, who);
  }));
}
