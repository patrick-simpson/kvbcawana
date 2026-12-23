// Inactivate children who have not come (owner 2026-12-17: "There should be a
// button that inactivates clubbers who didn't attend before a set date";
// "Settings for the inactivate things"; "show me the list first"; "Use our own
// check-in records"; "Only me"; "A few each day not Wednesday or Sunday").
//
// THIS FILE NEVER CONTACTS TwoTimTwo. It answers the owner's /settings card:
//   GET  /v1/inactivate/candidates?since=YYYY-MM-DD  every active child on the
//        kept roster with no club night in our records (recent.js, and the nights
//        the batch still keeps, tonight included) on or after that date, with
//        their last night, minus those already queued or done;
//   GET  /v1/inactivate                    the queue, with names;
//   POST /v1/inactivate {ids, since}       the owner's ticked children join it;
//   POST /v1/inactivate/cancel {ids}       waiting ones leave it.
// The queue is sealed under the state key (`inactivate:queue`, ids and states
// only; names come from the kept roster when the owner reads it). The step that
// presses TwoTimTwo's Inactivate button, a few a morning (the owner's days were
// Mon/Tue/Thu/Fri/Sat, but batches run only Tuesday and Thursday today: the others
// would be new batches), is built from Tuesday's one-time look (ttlook.js) behind its own off switch;
// until then the queue simply waits. A check-in takes the child off the queue
// (`dropWaiting`, called by batch.js recordCheckIn: "a check-in reactivates",
// owner 2026-12-17), and POST refuses a child who is not a candidate. Owner only: the church session AND the
// owner's code, or the owner's kept email sign-in (as givershares.js).

import { fail, json } from './http.js';

/** The most children one queue holds. */
export const INACTIVATE_MAX = 400;
const KEY = 'inactivate:queue';
const ID_RE = /^\d{1,20}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The children the owner may tick: on the roster, not queued, no night on or
 * after `since`. Pure. Sorted by last name, then first.
 * @param {Record<string, { first: string, last: string, club: string }>} kids
 * @param {Map<string, string>} lastSeen id -> last night
 * @param {Record<string, any>} queued id -> queue entry
 * @param {string} since YYYY-MM-DD
 */
export function candidatesFrom(kids, lastSeen, queued, since) {
  return Object.entries(kids)
    .filter(([id, k]) => !queued[id] && !(/** @type {any} */ (k)).inactive)
    .map(([id, k]) => ({ id, first: k.first, last: k.last, club: k.club, lastSeen: lastSeen.get(id) || null }))
    .filter((k) => !k.lastSeen || k.lastSeen < since)
    .sort((a, b) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first));
}

export class Inactivate {
  /** @param {{ batch: any, recent: () => any, now: () => number }} o */
  constructor({ batch, recent, now }) {
    this.batch = batch;
    this.recent = recent;
    this.now = now;
    /** One change to the queue at a time (a check-in and the owner's tick can arrive together). @type {Promise<unknown>} */
    this.chain = Promise.resolve();
  }

  /** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
  serial(fn) {
    const run = this.chain.then(fn);
    this.chain = run.catch(() => {});
    return run;
  }

  /**
   * A child checked in: if they are waiting on the queue, they leave it (owner 2026-12-17: a
   * check-in reactivates; IP-20261223-06). Done and problem entries stay as they are. Never throws.
   * @param {string} id @returns {Promise<boolean>} true when a waiting entry was removed
   */
  dropWaiting(id) {
    return this.serial(async () => {
      try {
        const items = await this.queue();
        if (!items[id] || items[id].s !== 'waiting') return false;
        delete items[id];
        return await this.save(items);
      } catch { return false; }
    });
  }

  /** @returns {Promise<Record<string, { s: string, at: number }>>} */
  async queue() {
    const q = await this.batch.getSealed(KEY);
    return q && q.items && typeof q.items === 'object' ? q.items : {};
  }

  /** @param {Record<string, any>} items */
  async save(items) {
    const ok = await this.batch.putSealed(KEY, { items });
    return ok !== false;
  }

  /**
   * Each child's last night: our long-term records plus the nights the batch still keeps, whichever
   * is newer. A check-in made earlier TONIGHT is only in the second until Thursday (IP-20261223-06).
   * @param {string[]} ids @returns {Promise<Map<string, string>|null>} null when either cannot be read
   */
  async lastSeen(ids) {
    const recent = this.recent();
    const last = recent ? await recent.lastSeenOf(ids) : null;
    const kept = last ? await this.batch.keptSeen() : null;
    if (!last || !kept) return null;
    const out = new Map(last);
    for (const id of ids) {
      const night = kept.get(id);
      if (night && night > (out.get(id) || '')) out.set(id, night);
    }
    return out;
  }

  async kids() {
    const r = await this.batch.roster();
    return r && r.kids ? r : null;
  }

  /** @param {string} since */
  async candidates(since) {
    if (!DATE_RE.test(since) || Number.isNaN(Date.parse(`${since}T12:00:00Z`))) return fail('Pick a date.', 400, { reason: 'bad-date' });
    const r = await this.kids();
    if (!r) return fail("No roster is kept yet: it comes with Tuesday's batch.", 409, { reason: 'no-roster' });
    const recent = this.recent();
    const last = await this.lastSeen(Object.keys(r.kids));
    if (!last) return fail('Our check-in records could not be read just now. Try again in a minute.', 503, { reason: 'no-records' });
    const kids = candidatesFrom(r.kids, last, await this.queue(), since);
    return json({ ok: true, since, kids, rosterAt: new Date(r.at).toISOString(), recordsFrom: recent ? await recent.firstNight() : null });
  }

  async status() {
    const items = await this.queue();
    const r = await this.kids();
    const list = Object.entries(items).map(([id, e]) => {
      const k = r && r.kids[id];
      return { id, s: e.s, at: new Date(e.at).toISOString(), first: k ? k.first : '', last: k ? k.last : '', club: k ? k.club : '' };
    }).sort((a, b) => a.last.localeCompare(b.last) || a.first.localeCompare(b.first));
    const count = (/** @type {string} */ s) => list.filter((e) => e.s === s).length;
    return json({ ok: true, waiting: count('waiting'), done: count('done'), problems: count('unsure') + count('failed'), kids: list, writes: 'off' });
  }

  /**
   * Only a candidate joins: on the roster, active, not queued already and still with no night on or
   * after the date the list was made for (`since`, sent by the settings card). With no date (a page
   * opened before the card sent it), a child on any night the batch still keeps is refused.
   * @param {any} b
   */
  add(b) { return this.serial(() => this.addNow(b)); }

  /** @param {any} b */
  async addNow(b) {
    const ids = Array.isArray(b && b.ids) ? [...new Set(b.ids.map(String))] : [];
    if (!ids.length || ids.some((id) => !ID_RE.test(id))) return fail('Tick at least one child.', 400, { reason: 'bad-ids' });
    const r = await this.kids();
    if (!r) return fail("No roster is kept yet: it comes with Tuesday's batch.", 409, { reason: 'no-roster' });
    const items = await this.queue();
    const since = typeof (b && b.since) === 'string' && DATE_RE.test(b.since) && !Number.isNaN(Date.parse(`${b.since}T12:00:00Z`)) ? b.since : '';
    const last = since ? await this.lastSeen(ids) : await this.batch.keptSeen();
    if (!last) return fail('Our check-in records could not be read just now. Try again in a minute.', 503, { reason: 'no-records' });
    // With no date, '0000-00-00': any night at all in `last` (the kept ones) is "since".
    const candidate = new Set(candidatesFrom(r.kids, last, items, since || '0000-00-00').map((k) => k.id));
    let added = 0;
    let skipped = 0;
    for (const id of ids) {
      if (items[id]) continue;
      if (!candidate.has(id)) { skipped += 1; continue; }
      if (Object.keys(items).length >= INACTIVATE_MAX) return fail(`The list holds ${INACTIVATE_MAX} children at most.`, 409, { reason: 'full' });
      items[id] = { s: 'waiting', at: this.now() };
      added += 1;
    }
    if (!(await this.save(items))) return fail('Could not save the list. Try again.', 503, { reason: 'not-saved' });
    return json({ ok: true, added, skipped });
  }

  /** @param {any} b */
  cancel(b) { return this.serial(() => this.cancelNow(b)); }

  /** @param {any} b */
  async cancelNow(b) {
    const ids = Array.isArray(b && b.ids) ? b.ids.map(String) : [];
    const items = await this.queue();
    let removed = 0;
    for (const id of ids) if (items[id] && items[id].s === 'waiting') { delete items[id]; removed += 1; }
    if (removed && !(await this.save(items))) return fail('Could not save the list. Try again.', 503, { reason: 'not-saved' });
    return json({ ok: true, removed });
  }
}

/** The owner only, as givershares.js. @param {any} core @param {Request} request @param {string} ip */
async function ownerOnly(core, request, ip) {
  const who = await core.clubMail.who(request, () => core.authorized(request), ip);
  return !!(who && who.office);
}

/** @param {import('./registry.js').Registry} registry @param {any} core */
export function mountInactivate(registry, core) {
  const owner = (/** @type {(ctx: any) => Promise<Response>} */ fn) => async (/** @type {any} */ ctx) => {
    if (!(await ownerOnly(core, ctx.request, ctx.ip))) return fail('Only the owner can do this.', 403, { reason: 'owner-only' });
    return fn(ctx);
  };
  registry.add('GET', '/v1/inactivate/candidates', 'public', owner(async ({ request }) => core.inactivate.candidates(new URL(request.url).searchParams.get('since') || '')));
  registry.add('GET', '/v1/inactivate', 'public', owner(async () => core.inactivate.status()));
  registry.add('POST', '/v1/inactivate', 'public', owner(async ({ body }) => core.inactivate.add(await body())));
  registry.add('POST', '/v1/inactivate/cancel', 'public', owner(async ({ body }) => core.inactivate.cancel(await body())));
}
