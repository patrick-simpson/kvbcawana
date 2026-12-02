// @ts-check
// The ESV for Scripture by reference (owner 2026-11-29: "Add ESV via its free API"): the
// pages look up the KJV in files they serve themselves (site/cast/bible/); the ESV is
// Crossway's, so its text comes from api.esv.org with the
// Worker secret ESV_API_KEY, which never reaches a page (Crossway: "You may not ... share,
// or publish your access key"). routes.md 10.24.
//
// GET /v1/scripture/esv?q=John 3:16-36; John 4:1-2  (one piece per chapter, as the page's
// parser makes them) -> {ok, passages: [{verses: [{n, t}]}]}, in the order asked, plain
// text: no headings, footnotes or passage references, each verse with its number.
// Who: a signed-in screen or page (the Cast desk, the Sparks remote) or a Cast presenter
// (X-Cast-Token). Crossway's limits (60 a minute, 1,000 an hour, 5,000 a day; 500 verses
// at a time, cached 500 at most) are kept under: ESV_PER_MINUTE, ESV_PER_HOUR, at most
// ESV_VERSES_MAX verses an answer, answers cached ESV_CACHE_MS in memory up to
// ESV_CACHE_VERSES verses; never more than half of a book (400 `half-book`). No key: 503
// `not-configured`, the page says so. Crossway's guidelines: https://api.esv.org/#copyright.

import { fail, json } from './http.js';
import { BOOKS } from '../../site/cast/bible/reference.js';
import KJV_INDEX from '../../site/cast/bible/kjv/index.json' with { type: 'json' };

export const ESV_API = 'https://api.esv.org/v3/passage/text/';
export const ESV_PER_MINUTE = 50;
export const ESV_PER_HOUR = 900;
export const ESV_VERSES_MAX = 60;
export const ESV_CACHE_MS = 60 * 60 * 1000;
// Crossway allows 500 verses stored in all; with the saved Sparks buttons and the Cast plan
// (shared ESV_SAVED_VERSES_MAX 120 each), the saved slideshows (ESV_SLIDES_VERSES_MAX 50) and
// what is up on the two TVs (40 each), this keeps the total under it (routes.md 10.24).
export const ESV_CACHE_VERSES = 100;
/** What a query may hold: book names, numbers, : - ; and spaces (the page's parser makes it). */
const Q_RE = /^[1-3]?\s?[A-Za-z][A-Za-z ]{1,24}\s\d{1,3}:\d{1,3}(-\d{1,3})?(;\s?[1-3]?\s?[A-Za-z][A-Za-z ]{1,24}\s\d{1,3}:\d{1,3}(-\d{1,3})?){0,9}$/;

/**
 * One passage's text from the API ("  [16] For God so loved ... [17] For God did not
 * send ...") as verses. Text before the first number is dropped (a heading the request
 * already turned off would be there).
 * @param {unknown} text @returns {{ n: number, t: string }[]}
 */
export function versesOf(text) {
  const out = [];
  const pieces = String(text || '').split(/\[(\d{1,3})\]/);
  for (let i = 1; i < pieces.length; i += 2) {
    const t = pieces[i + 1].replace(/\s+/g, ' ').trim();
    out.push({ n: Number(pieces[i]), t });
  }
  return out;
}

/**
 * Crossway: no more than half of any book at a time. The books and verse counts a query asks
 * for (the KJV's numbering stands in): `over` = the first book over half (or a piece that
 * cannot be read: `most` 0), else null; `total` = every verse asked for, so a passage over
 * ESV_VERSES_MAX is refused BEFORE api.esv.org is asked (a call counts against the hour).
 * @param {string} query "John 3:16-36; John 4:1-2"
 * @returns {{ over: { book: string, most: number } | null, total: number }}
 */
export function checkAsk(query) {
  const per = new Map();
  let total = 0;
  for (const piece of query.split(/;\s?/)) {
    const m = /^(.+?)\s(\d{1,3}):(\d{1,3})(?:-(\d{1,3}))?$/.exec(piece.trim());
    if (!m) return { over: { book: piece, most: 0 }, total };
    const book = BOOKS.find((b) => b.name.toLowerCase() === m[1].toLowerCase() || (b.name === 'Psalms' && m[1].toLowerCase() === 'psalm'));
    if (!book) return { over: { book: m[1], most: 0 }, total };
    const from = Number(m[3]);
    const to = m[4] ? Number(m[4]) : from;
    const n = Math.max(0, to - from + 1);
    total += n;
    per.set(book.n, (per.get(book.n) || 0) + n);
  }
  for (const [n, count] of per) {
    const entry = KJV_INDEX.find((/** @type {any} */ b) => b.n === n);
    const most = entry ? Math.floor(entry.chapters.reduce((/** @type {number} */ a, /** @type {number} */ b) => a + b, 0) / 2) : 0;
    if (count > most) return { over: { book: entry ? entry.name : String(n), most }, total };
  }
  return { over: null, total };
}

/** The first book a query asks over half of, or null (checkAsk's `over`). @param {string} query */
export function overHalf(query) {
  return checkAsk(query).over;
}

export class Scripture {
  /** @param {{ env: () => Record<string, any>, now: () => number, fetchFn: typeof fetch, note?: (ok: boolean, status: number) => void }} deps */
  constructor({ env, now, fetchFn, note }) {
    this.env = env;
    this.now = now;
    this.fetchFn = fetchFn;
    this.note = note || (() => {});
    /** @type {Map<string, { at: number, verses: number, body: any }>} */
    this.cache = new Map();
    /** @type {number[]} times of the API calls in the last hour */
    this.calls = [];
  }

  cachedVerses() {
    let n = 0;
    for (const v of this.cache.values()) n += v.verses;
    return n;
  }

  /** GET /v1/scripture/esv?q= @param {string | null} q */
  async esv(q) {
    const key = String(this.env()?.ESV_API_KEY || '');
    if (!key) return fail('The ESV is not set up yet. Pick another version for now.', 503, { reason: 'not-configured' });
    const query = String(q || '').replace(/\s+/g, ' ').trim();
    if (!query || query.length > 240 || !Q_RE.test(query)) return fail('That reference could not be read. Try John 3:16.', 400, { reason: 'bad-q' });
    const { over, total } = checkAsk(query);
    if (over) return fail(over.most ? `The ESV allows at most half of ${over.book} at a time (${over.most} verses).` : 'That reference could not be read. Try John 3:16.', 400, { reason: over.most ? 'half-book' : 'bad-q' });
    // More than one screen's verses: refused before Crossway is asked (the hour's calls stay).
    if (total > ESV_VERSES_MAX) return fail('That is more verses than one screen. Send fewer.', 400, { reason: 'too-long' });
    const t = this.now();
    for (const [k, v] of this.cache) if (t - v.at > ESV_CACHE_MS) this.cache.delete(k);
    const hit = this.cache.get(query.toLowerCase());
    if (hit) return json(hit.body);
    this.calls = this.calls.filter((c) => t - c < 60 * 60 * 1000);
    if (this.calls.filter((c) => t - c < 60 * 1000).length >= ESV_PER_MINUTE || this.calls.length >= ESV_PER_HOUR) {
      return fail('The ESV is busy for a moment. Try again shortly, or pick another version.', 429, { reason: 'busy' });
    }
    this.calls.push(t);
    const params = new URLSearchParams({
      q: query,
      'include-passage-references': 'false',
      'include-verse-numbers': 'true',
      'include-first-verse-numbers': 'true',
      'include-footnotes': 'false',
      'include-footnote-body': 'false',
      'include-headings': 'false',
      // The pages name "(ESV)" after every quotation themselves (the label), with Crossway's notice.
      'include-short-copyright': 'false',
      'include-passage-horizontal-lines': 'false',
      'include-heading-horizontal-lines': 'false',
      'indent-paragraphs': '0',
      'indent-poetry': 'false',
    });
    let res;
    try {
      res = await this.fetchFn(`${ESV_API}?${params}`, { headers: { Authorization: `Token ${key}`, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
    } catch {
      return fail('The ESV did not answer. Check the internet, or pick another version.', 502, { reason: 'esv' });
    }
    if (res.status === 401 || res.status === 403) { this.note(false, res.status); return fail('The ESV key was refused. Pick another version for now.', 502, { reason: 'key' }); }
    if (res.status === 429) return fail('The ESV is busy for a moment. Try again shortly, or pick another version.', 429, { reason: 'busy' });
    if (!res.ok) return fail('The ESV did not answer. Try again, or pick another version.', 502, { reason: 'esv', status: res.status });
    this.note(true, res.status);
    let data;
    try { data = await res.json(); } catch { return fail('The ESV answer could not be read. Try again.', 502, { reason: 'esv' }); }
    const passages = (Array.isArray(data?.passages) ? data.passages : []).slice(0, 10).map((p) => ({ verses: versesOf(p) }));
    const count = passages.reduce((n, p) => n + p.verses.length, 0);
    if (!count) return fail('The ESV had nothing for that reference.', 404, { reason: 'none' });
    if (count > ESV_VERSES_MAX) return fail('That is more verses than one screen. Send fewer.', 400, { reason: 'too-long' });
    const body = { ok: true, passages };
    // Crossway allows 500 verses kept; this keeps fewer, the oldest let go first.
    while (this.cache.size && this.cachedVerses() + count > ESV_CACHE_VERSES) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(query.toLowerCase(), { at: t, verses: count, body });
    return json(body);
  }
}

/** @param {import('./registry.js').Registry} registry @param {any} core the SyncCore */
export function mountScripture(registry, core) {
  registry.add('GET', '/v1/scripture/esv', 'public', async ({ request, url }) => {
    // A signed-in page (the desk, the Sparks remote, a screen) or a Cast presenter.
    const ok = (await core.authorized(request)) || (core.cast && (await core.cast.tokenOf(request)));
    if (!ok) return fail('Sign in first.', 401, { reason: 'signed-out' });
    return core.scripture.esv(url.searchParams.get('q'));
  });
}
