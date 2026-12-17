// Inactivate children who have not come (owner 2026-12-17: "There should be a
// button that inactivates clubbers who didn't attend before a set date";
// "Settings for the inactivate things"; "show me the list first"; "Use our own
// check-in records"; "Only me"; "A few each day not Wednesday or Sunday").
//
// THIS FILE NEVER CONTACTS TwoTimTwo. It answers the owner's /settings card:
//   GET  /v1/inactivate/candidates?since=YYYY-MM-DD  every active child on the
//        kept roster with no club night in our records (recent.js) on or after
//        that date, with their last night, minus those already queued or done;
//   GET  /v1/inactivate                    the queue, with names;
//   POST /v1/inactivate {ids}              the owner's ticked children join it;
//   POST /v1/inactivate/cancel {ids}       waiting ones leave it.
// The queue is sealed under the state key (`inactivate:queue`, ids and states
// only; names come from the kept roster when the owner reads it). The step that
// presses TwoTimTwo's Inactivate button, a few a morning on Mon/Tue/Thu/Fri/Sat,
// is built from Tuesday's one-time look (ttlook.js) behind its own off switch;
// until then the queue simply waits. Owner only: the church session AND the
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
    const ids = Object.keys(r.kids);
    const last = recent ? await recent.lastSeenOf(ids) : null;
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

  /** @param {any} b */
  async add(b) {
    const ids = Array.isArray(b && b.ids) ? [...new Set(b.ids.map(String))] : [];
    if (!ids.length || ids.some((id) => !ID_RE.test(id))) return fail('Tick at least one child.', 400, { reason: 'bad-ids' });
    const r = await this.kids();
    if (!r) return fail("No roster is kept yet: it comes with Tuesday's batch.", 409, { reason: 'no-roster' });
    const items = await this.queue();
    let added = 0;
    for (const id of ids) {
      if (!r.kids[id] || items[id]) continue;
      if (Object.keys(items).length >= INACTIVATE_MAX) return fail(`The list holds ${INACTIVATE_MAX} children at most.`, 409, { reason: 'full' });
      items[id] = { s: 'waiting', at: this.now() };
      added += 1;
    }
    if (!(await this.save(items))) return fail('Could not save the list. Try again.', 503, { reason: 'not-saved' });
    return json({ ok: true, added });
  }

  /** @param {any} b */
  async cancel(b) {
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
