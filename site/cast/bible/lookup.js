// Scripture by reference, the looking-up half every page shares (owner 2026-11-29): the
// Cast phone page and desk (site/cast/controls.js) and the Sparks remote
// (classroom/public/remote/remote.js). A typed reference and a version in; the verses,
// already cut into pages, out. The KJV is files this folder serves (one book file at a
// time, kept in memory); the ESV comes through the Worker (GET /v1/scripture/esv,
// worker/src/scripture.js) with the caller's own sign-in, read against the KJV's index.
// (Owner 2026-11-29: "let's only use King James and ESV".)
import { overHalfABook, parseReference, passagePages } from './reference.js';

export const PAGE_CHARS = 650;
const DIRS = { KJV: 'kjv' };

/**
 * @param {{
 *   base: URL | string,  this folder's address (where kjv/ lives)
 *   esv: (q: string) => Promise<{ ok: boolean, status: number, body: any }>,  the Worker's answer
 *   fetchFn?: typeof fetch,
 * }} o
 */
export function createLookup({ base, esv, fetchFn = (...a) => fetch(...a) }) {
  const indexes = new Map();
  const books = new Map();

  async function file(dir, name) {
    const res = await fetchFn(new URL(`${dir}/${name}`, base), { cache: 'force-cache' });
    if (!res.ok) throw new Error(String(res.status));
    return res.json();
  }

  /** The index a version is read against (the ESV uses the KJV's). @param {string} version */
  async function indexFor(version) {
    const dir = DIRS[version] || 'kjv';
    if (!indexes.has(dir)) indexes.set(dir, await file(dir, 'index.json'));
    return indexes.get(dir);
  }

  /** The index, if already loaded (for suggestions while typing; null until then). @param {string} version */
  function loadedIndex(version) {
    return indexes.get(DIRS[version] || 'kjv') || null;
  }

  /**
   * Look a reference up: { ok, ref, version, pages, words } or { ok: false, error }.
   * @param {string} text @param {string} version one of SCRIPTURE_VERSIONS' ids
   */
  async function look(text, version) {
    let index;
    try { index = await indexFor(version); } catch { return { ok: false, error: 'The Bible text did not load. Check the internet, then try again.' }; }
    const parsed = parseReference(text, index);
    if (!parsed.ok) return { ok: false, error: parsed.hint, reason: parsed.reason };
    // Mark which segments run to their chapter's end (an ellipsis is only for verses left out).
    for (const g of parsed.segments) g.chapterEnd = g.to === (index.find((b) => b.n === g.book.n) || { chapters: [] }).chapters[g.chapter - 1];
    let parts;
    if (version === 'ESV') {
      // Crossway: no more than half of any book at a time.
      const over = overHalfABook(parsed.segments, index);
      if (over) return { ok: false, error: `The ESV allows at most half of ${over.book} at a time (${over.most} verses). Send fewer, or use the KJV.` };
      const q = parsed.segments.map((g) => `${g.book.name} ${g.chapter}:${g.from}-${g.to}`).join('; ');
      let r;
      try { r = await esv(q); } catch { r = { ok: false, status: 0, body: null }; }
      if (!r || !r.ok || !r.body || !Array.isArray(r.body.passages)) {
        return { ok: false, error: (r && r.body && r.body.error) || 'The ESV did not answer. Check the internet, or pick another version.' };
      }
      parts = parsed.segments.map((g, i) => {
        const got = (r.body.passages[i] && Array.isArray(r.body.passages[i].verses)) ? r.body.passages[i].verses : [];
        const byN = new Map(got.map((v) => [Number(v.n), String(v.t || '')]));
        const verses = [];
        for (let n = g.from; n <= g.to; n++) verses.push(byN.get(n) || '');
        return { book: g.book, chapter: g.chapter, from: g.from, verses, chapterEnd: g.chapterEnd };
      });
    } else {
      const dir = DIRS[version] || 'kjv';
      parts = [];
      for (const g of parsed.segments) {
        const key = `${dir}/${g.book.file}`;
        if (!books.has(key)) {
          try { books.set(key, await file(dir, g.book.file)); } catch { return { ok: false, error: `${g.book.name} did not load. Check the internet, then try again.` }; }
        }
        const chapter = books.get(key).chapters[g.chapter - 1] || [];
        parts.push({ book: g.book, chapter: g.chapter, from: g.from, verses: chapter.slice(g.from - 1, g.to), chapterEnd: g.chapterEnd });
      }
    }
    const pages = passagePages(parts, { max: PAGE_CHARS });
    if (!pages.length) {
      return { ok: false, error: version === 'ESV' ? 'The ESV has no text for that. Try the KJV.' : 'That passage did not load. Try again.' };
    }
    const known = version === 'ESV' || Object.hasOwn(DIRS, version);
    return { ok: true, ref: parsed.label, version: known ? version : 'KJV', pages };
  }

  return { look, indexFor, loadedIndex };
}
