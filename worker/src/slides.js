// @ts-check
// Cast slides (KVBC Awana 12; docs/CAST-SLIDES-FORMAT.md sections 3 and 4, routes.md 10.25):
// the slideshows (decks) the lobby computer edits in the Cast control window, and their
// pictures and video files. The church's own, kept until deleted: NOT the Cast room's, so
// nothing here is cleared when Cast turns off, a room opens, closes or is reset.
//
// Storage (this Durable Object):
//   slides:index               {rev, decks: [{id, title, slides, updatedAt, cover?, bytes, esv, builds}], bytes}
//                              `builds` {slideId: n} = each slide's build steps (only n > 0), so a
//                              Cast plan Next onto a slide reads the index, never the deck
//                              `bytes` = every deck's JSON plus every asset (reserved at its start)
//   slides:deck:<id>           {id, rev, parts: 0, deck} (the deck itself), or {id, rev, parts: n}
//                              when its JSON is over DECK_INLINE_CHARS: the JSON in n pieces,
//   slides:deckpart:<id>:<n>   written with the head in ONE multi-key put (all or nothing)
//   slides:refs:<id>           [assetId]: the assets the deck names (the reference check)
//   slides:asset:<id>          {id, type, bytes, parts, name, at, done, next, reqs, reqBytes, lastAt?}
//   slides:assetpart:<id>:<n>  96 KiB of the file (CLASSROOM_FILE_PART_BYTES, as the room's files)
//
// An asset is uploaded in requests of ten parts (CLASSROOM_CLIP_PART_BYTES, the clip's) in
// order, then `done` checks its first bytes are what it says. An asset no deck names any more
// is deleted when the last deck naming it is saved without it or deleted; an upload left
// unfinished (no part for ASSET_QUIET_MS) or finished but never named by a deck within
// ASSET_ORPHAN_MS is swept when the next upload starts or a deck is deleted.
//
// Editing is the lobby computer's own sign-in only ('session' routes under
// /v1/cast/desk/slides, owner: "Lobby computer only"); the TV reads with its session, a
// presenter's phone reads (never edits) with its token. A save rings
// `changed {what: 'cast', deck, rev}` so a TV with that deck's slide up redraws at once.
//
// The free plan (CLAUDE.md "Costs"): storage is capped at SLIDES_STORAGE_MAX (1 GiB of the
// account's 5 GB), and writes, which the account's daily allowance counts, are capped twice:
// SLIDES_SAVES_PER_MIN edits a minute (the editor saves about 2 s after typing stops, so 120
// is four times what a fast editor sends) and SLIDES_WRITES_PER_HOUR / _PER_DAY stored keys
// (a runaway page or a loop of uploads stops there, whatever the request rate). Memory only,
// like Cast's rates: a page hammering the object keeps it awake, so the counts stay.

import {
  CLASSROOM_CLIP_PART_BYTES, CLASSROOM_FILE_PART_BYTES, ESV_SLIDES_VERSES_MAX, esvVerses, oneLine,
} from '../../shared/classroomRemote.js';
import {
  SLIDES_DECK_MAX_BYTES, SLIDES_MAX, blankDeck, buildCount, isId, newAssetId, newDeckId, sanitizeDeck,
} from '../../shared/castSlides.js';
import { sniffType } from './classroom.js';
import { Doc } from './doc.js';
import { fail, json } from './http.js';

/** Everything the slides may keep (decks + assets), bytes. */
export const SLIDES_STORAGE_MAX = 1024 * 1024 * 1024;
/** Decks at most (the index stays one small value). */
export const SLIDES_DECKS_MAX = 200;
/** A deck PUT/POST body at most: the deck cap plus room for the JSON around it. */
export const SLIDES_BODY_MAX = SLIDES_DECK_MAX_BYTES + 64 * 1024;
/** A deck's JSON kept in its head up to this many characters, else in pieces of this many (under the 128 KiB value limit even at two bytes a character). */
export const DECK_INLINE_CHARS = 60000;
/** Asset types and how big each may be. */
export const SLIDES_IMAGE_TYPES = Object.freeze(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
export const SLIDES_VIDEO_TYPES = Object.freeze(['video/mp4', 'video/webm', 'video/quicktime']);
export const SLIDES_IMAGE_MAX_BYTES = 15 * 1024 * 1024;
export const SLIDES_VIDEO_MAX_BYTES = 200 * 1024 * 1024;
/** Sound files (KVBC Awana 12.1): MP3, M4A, WAV, OGG, 50 MB at most. */
export const SLIDES_AUDIO_TYPES = Object.freeze(['audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/ogg']);
export const SLIDES_AUDIO_MAX_BYTES = 50 * 1024 * 1024;
/** One upload request (ten stored parts), and one stored part. */
export const SLIDES_ASSET_REQ_BYTES = CLASSROOM_CLIP_PART_BYTES;
export const SLIDES_ASSET_PART_BYTES = CLASSROOM_FILE_PART_BYTES;
/** Edits (create, save, delete) a minute. */
export const SLIDES_SAVES_PER_MIN = 120;
/** Uploads started an hour (a 200-slide PowerPoint import is 200 backgrounds). */
export const SLIDES_ASSETS_PER_HOUR = 400;
/**
 * Stored keys written (puts and deletes) an hour and a day. A 200-slide import is about
 * 2,500, a 200 MB video about 2,150, an hour of continuous editing about 3,600: 6,000 an
 * hour holds any of those; 24,000 a day is under a quarter of the account's 100,000.
 */
export const SLIDES_WRITES_PER_HOUR = 6000;
export const SLIDES_WRITES_PER_DAY = 24000;
/** An unfinished upload with no part this long is dropped; a finished asset no deck named this long, too. */
export const ASSET_QUIET_MS = 60 * 60 * 1000;
export const ASSET_ORPHAN_MS = 24 * 60 * 60 * 1000;

const MIN_MS = 60 * 1000;
const HOUR_MS = 60 * MIN_MS;
const DAY_MS = 24 * HOUR_MS;
const INDEX_KEY = 'slides:index';
const DECK_PREFIX = 'slides:deck:';
const DECKPART_PREFIX = 'slides:deckpart:';
const REFS_PREFIX = 'slides:refs:';
const ASSET_PREFIX = 'slides:asset:';
const ASSETPART_PREFIX = 'slides:assetpart:';
const isDeckId = (/** @type {unknown} */ v) => isId(v, 'deck');
const isAssetId = (/** @type {unknown} */ v) => isId(v, 'asset');
/** [0, 1) from the platform's strong random source, for the shared module's new ids. */
const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
const freshIndex = () => ({ rev: 0, decks: [], bytes: 0 });

/** @param {string} s */
const utf8Bytes = (s) => new TextEncoder().encode(s).length;
/** @param {string} type */
const isVideo = (type) => SLIDES_VIDEO_TYPES.includes(type);
/** @param {string} type */
const isAudio = (type) => SLIDES_AUDIO_TYPES.includes(type);
/** The most bytes a type may be. @param {string} type */
const maxBytesOf = (type) => (isVideo(type) ? SLIDES_VIDEO_MAX_BYTES : isAudio(type) ? SLIDES_AUDIO_MAX_BYTES : SLIDES_IMAGE_MAX_BYTES);

/**
 * A sound file's type from its first bytes, or '': MP3 (an ID3 tag, or an MPEG audio frame's
 * sync bits), M4A (an MP4 `ftyp` box), WAV (RIFF....WAVE), OGG (OggS).
 * @param {Uint8Array} b
 */
export function sniffAudio(b) {
  if (b.length >= 3 && b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return 'audio/mpeg';
  if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  if (b.length >= 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) return 'audio/mp4';
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x41 && b[10] === 0x56 && b[11] === 0x45) return 'audio/wav';
  if (b.length >= 4 && b[0] === 0x4f && b[1] === 0x67 && b[2] === 0x67 && b[3] === 0x53) return 'audio/ogg';
  return '';
}
/**
 * Every asset a CLEANED deck names (backgrounds, pictures, video and sound files), once each:
 * shared deckAssets without its second sanitize (the deck was just cleaned).
 * @param {any} deck
 */
function assetsOf(deck) {
  const out = new Set();
  for (const sl of deck.slides) {
    if (sl.background?.asset) out.add(sl.background.asset);
    for (const it of sl.items) if (it.asset) out.add(it.asset);
  }
  return out;
}

/** Each slide's build steps, only those with any ({slideId: n}). @param {any} deck */
function buildsOf(deck) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const sl of deck.slides) {
    const n = buildCount(sl);
    if (n) out[sl.id] = n;
  }
  return out;
}

/** @param {number} bytes */
const partsFor = (bytes) => Math.max(1, Math.ceil(bytes / SLIDES_ASSET_PART_BYTES));

/**
 * ESV verses a deck keeps (its Scripture items' verse numbers, hidden slides too: shared
 * esvVerses). Crossway's 500 (routes.md 10.24): all decks together keep ESV_SLIDES_VERSES_MAX.
 * @param {any} deck
 */
export function deckEsvVerses(deck) {
  let n = 0;
  for (const sl of deck?.slides || []) for (const it of sl?.items || []) n += esvVerses(it);
  return n;
}

/** The index line of a deck (`esv` = its ESV verses, so no other deck is read to count them; `builds` = buildsOf). @param {any} deck @param {number} bytes @param {number} esv */
function indexLine(deck, bytes, esv) {
  const cover = deck.slides.find((/** @type {any} */ s) => !s.hidden)?.id;
  return { id: deck.id, title: deck.title, slides: deck.slides.length, updatedAt: deck.updatedAt, ...(cover ? { cover } : {}), bytes, esv, builds: buildsOf(deck) };
}

/** A deck with every slide's speaker notes taken off (the TV's and a presenter's copy). @param {any} deck */
export function withoutNotes(deck) {
  if (!Array.isArray(deck?.slides)) return deck;
  return {
    ...deck,
    slides: deck.slides.map((/** @type {any} */ sl) => {
      if (!sl || typeof sl !== 'object' || !('notes' in sl)) return sl;
      const rest = { ...sl };
      delete rest.notes;
      return rest;
    }),
  };
}

export class Slides {
  /**
   * @param {{ storage: any, now: () => number, ring: (payload: Record<string, unknown>) => void, onDeleted?: (id: string) => Promise<void>, onSaved?: (deck: any) => Promise<void> }} deps  onDeleted: a deck is gone (the Cast plan drops its slides); onSaved: a deck was saved (a slide of it on the TV follows its builds)
   */
  constructor({ storage, now, ring, onDeleted, onSaved }) {
    this.storage = storage;
    this.now = now;
    this.ring = ring;
    this.onDeleted = onDeleted || null;
    this.onSaved = onSaved || null;
    this.index = new Doc(storage, INDEX_KEY, freshIndex);
    /** Every change runs one at a time (a rev check and its write are never interleaved). @type {Promise<any>} */
    this.chain = Promise.resolve();
    /** Rates, memory only. */
    this.saves = { since: 0, n: 0 };
    this.starts = { since: 0, n: 0 };
    this.writesHour = { since: 0, n: 0 };
    this.writesDay = { since: 0, n: 0 };
  }

  /** Runs `fn` after every change before it. @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
  serial(fn) {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => {});
    return run;
  }

  /** A window's count, started again once it is over. @param {{ since: number, n: number }} w @param {number} ms */
  windowOf(w, ms) {
    const t = this.now();
    if (t - w.since >= ms) { w.since = t; w.n = 0; }
    return w;
  }

  /** Whether `n` more stored writes fit this hour and today. @param {number} n */
  writesFit(n) {
    return this.windowOf(this.writesHour, HOUR_MS).n + n <= SLIDES_WRITES_PER_HOUR
      && this.windowOf(this.writesDay, DAY_MS).n + n <= SLIDES_WRITES_PER_DAY;
  }

  /** Counts `n` stored writes (deletes too: never refused, they free room). @param {number} n */
  spend(n) {
    this.windowOf(this.writesHour, HOUR_MS).n += n;
    this.windowOf(this.writesDay, DAY_MS).n += n;
  }

  /** @param {string} key @param {any} value */
  async put(key, value) { this.spend(1); await this.storage.put(key, value); }

  /** @param {string} key */
  async del(key) { this.spend(1); await this.storage.delete(key); }

  writesRefused() {
    return fail('Slides have saved a lot this hour. Wait a little, then try again.', 429, { reason: 'busy' });
  }

  /** An edit's place in the minute's allowance: null when it may go, else the refusal. */
  takeSave() {
    const w = this.windowOf(this.saves, MIN_MS);
    if (w.n >= SLIDES_SAVES_PER_MIN) return fail('Slides are saving too often. Wait a moment.', 429, { reason: 'too-many' });
    w.n += 1;
    return null;
  }

  async indexNow() {
    await this.index.load();
    return this.index.data;
  }

  /** Writes the index with a new rev. */
  async saveIndex() {
    const ix = this.index.data;
    ix.rev = (Number(ix.rev) || 0) + 1;
    this.spend(1);
    await this.index.save();
  }

  /** GET /v1/cast/desk/slides: the index, the bytes used and the cap. */
  async list() {
    const ix = await this.indexNow();
    return json({ ok: true, rev: ix.rev, decks: ix.decks.map((/** @type {any} */ d) => ({ id: d.id, title: d.title, slides: d.slides, updatedAt: d.updatedAt, ...(d.cover ? { cover: d.cover } : {}) })), bytes: ix.bytes, max: SLIDES_STORAGE_MAX });
  }

  /** A stored deck, or null. @param {string} id */
  async readDeck(id) {
    if (!isDeckId(id)) return null;
    const head = await this.storage.get(DECK_PREFIX + id);
    if (!head) return null;
    if (!head.parts) return head.deck || null;
    let text = '';
    for (let n = 0; n < head.parts; n += 1) {
      const piece = await this.storage.get(`${DECKPART_PREFIX}${id}:${n}`);
      if (typeof piece !== 'string') return null;
      text += piece;
    }
    try { return JSON.parse(text); } catch { return null; }
  }

  /**
   * A slide's build steps (a Cast plan Next onto it): from the deck's index line (`builds`,
   * written on save), else, for a line from before it was kept, counted from the stored deck as it is
   * (it was cleaned when saved). 0 when the deck or slide is gone.
   * @param {string} deckId @param {string} slideId
   */
  async slideBuilds(deckId, slideId) {
    const line = (await this.indexNow()).decks.find((/** @type {any} */ d) => d.id === deckId);
    if (!line) return 0;
    if (line.builds && typeof line.builds === 'object') return Number(line.builds[slideId]) || 0;
    const deck = await this.readDeck(deckId);
    const slide = Array.isArray(deck?.slides) ? deck.slides.find((/** @type {any} */ x) => x?.id === slideId) : null;
    return slide ? buildCount(slide) : 0;
  }

  /**
   * GET .../slides/:id (the desk, the TV, a presenter): the deck. Speaker notes go to the desk
   * alone (docs/CAST-SLIDES-FORMAT.md: "never on the TV"; the editor: "Only on this computer"):
   * the TV and a presenter's token get every slide without its `notes`.
   * @param {string} id @param {{ notes?: boolean }} [opts]
   */
  async get(id, { notes = true } = {}) {
    const deck = await this.readDeck(id);
    if (!deck) return fail('There is no slideshow by that name.', 404, { reason: 'no-deck' });
    return json({ ok: true, deck: notes ? deck : withoutNotes(deck) });
  }

  /**
   * A deck body read within SLIDES_BODY_MAX (the registry's body() stops at 128 KiB).
   * @param {Request} request @returns {Promise<Record<string, any> | Response>}
   */
  async deckBody(request) {
    const declared = Number(request.headers.get('content-length'));
    const tooBig = () => fail('That slideshow is too big to save (2 MB at most).', 413, { reason: 'deck-too-big' });
    if (Number.isFinite(declared) && declared > SLIDES_BODY_MAX) return tooBig();
    const text = await request.text();
    if (utf8Bytes(text) > SLIDES_BODY_MAX) return tooBig();
    try {
      const v = JSON.parse(text || '{}');
      if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    } catch { /* below */ }
    return fail('The request was not readable.', 400);
  }

  /**
   * Cleans a deck as sent (shared castSlides.js sanitizeDeck: unknown fields dropped, bad
 * slides and items left out), gives it its id, rev and time, and checks the caps and assets.
   * @param {unknown} raw @param {string} id @param {string} title @param {number} rev
   * @returns {Promise<{ deck: any, text: string, bytes: number, refs: Set<string>, esv: number } | Response>}
   */
  async cleanDeck(raw, id, title, rev) {
    const sent = /** @type {any} */ (raw && typeof raw === 'object' ? raw : {});
    if (Array.isArray(sent.slides) && sent.slides.length > SLIDES_MAX) return fail(`A slideshow holds ${SLIDES_MAX} slides at most.`, 400, { reason: 'too-many-slides' });
    let deck;
    try {
      deck = sanitizeDeck({ ...sent, id, title: title || sent.title, rev, updatedAt: new Date(this.now()).toISOString() });
    } catch { deck = null; }
    if (!deck) return fail('That is not a slideshow this service can keep.', 400, { reason: 'deck' });
    deck = { ...deck, id, rev, updatedAt: new Date(this.now()).toISOString() };
    // ONE stringify: the text stored, and its UTF-8 bytes (shared deckBytes' count) for the cap.
    const text = JSON.stringify(deck);
    const bytes = utf8Bytes(text);
    // The shared cleaner never refuses size: the Worker does (SLIDES_DECK_MAX_BYTES, as deckTooBig).
    if (bytes > SLIDES_DECK_MAX_BYTES) return fail('That slideshow is too big to save (2 MB at most).', 413, { reason: 'deck-too-big' });
    const refs = assetsOf(deck);
    const missing = [];
    for (const a of refs) {
      const meta = await this.storage.get(ASSET_PREFIX + a);
      if (!meta?.done) missing.push(a);
    }
    if (missing.length) return fail('A picture or video on these slides is missing. Add it again.', 400, { reason: 'asset-missing', missing });
    return { deck, text, bytes, refs, esv: deckEsvVerses(deck) };
  }

  /**
   * Whether a deck with `esv` ESV verses fits beside every OTHER deck's (their index lines'
   * `esv`; a line from before it was kept is counted once from its deck and remembered); a
   * save keeping no more than the deck's own stored count always fits.
   * @param {any} ix @param {string} id @param {number} esv
   */
  async esvFits(ix, id, esv) {
    if (!esv) return true;
    let total = esv;
    for (const line of ix.decks) {
      if (!Number.isInteger(line.esv)) line.esv = deckEsvVerses(await this.readDeck(line.id));
      // A save that keeps no more ESV than the deck already had is never refused (taking some out works).
      if (line.id === id) { if (esv <= line.esv) return true; continue; }
      total += line.esv;
    }
    return total <= ESV_SLIDES_VERSES_MAX;
  }

  esvRefused() {
    return fail(`Too many ESV verses are saved in slideshows (${ESV_SLIDES_VERSES_MAX} at most, Crossway's limit). Use the King James text, or take some out.`, 400, { reason: 'esv', max: ESV_SLIDES_VERSES_MAX });
  }

  /**
   * Writes a deck: head and pieces in one put, the old extra pieces deleted, its refs.
   * @param {{ deck: any, text: string, refs: Set<string> }} c @param {any} oldHead
   */
  async writeDeck(c, oldHead) {
    const id = c.deck.id;
    /** @type {Record<string, any>} */
    const batch = {};
    let parts = 0;
    if (c.text.length <= DECK_INLINE_CHARS) {
      batch[DECK_PREFIX + id] = { id, rev: c.deck.rev, parts: 0, deck: c.deck };
    } else {
      parts = Math.ceil(c.text.length / DECK_INLINE_CHARS);
      for (let n = 0; n < parts; n += 1) batch[`${DECKPART_PREFIX}${id}:${n}`] = c.text.slice(n * DECK_INLINE_CHARS, (n + 1) * DECK_INLINE_CHARS);
      batch[DECK_PREFIX + id] = { id, rev: c.deck.rev, parts };
    }
    this.spend(Object.keys(batch).length);
    await this.storage.put(batch);
    for (let n = parts; n < (oldHead?.parts || 0); n += 1) await this.del(`${DECKPART_PREFIX}${id}:${n}`);
    const oldRefs = new Set(/** @type {string[]} */ ((await this.storage.get(REFS_PREFIX + id)) || []));
    const same = oldRefs.size === c.refs.size && [...c.refs].every((a) => oldRefs.has(a));
    if (!same) await this.put(REFS_PREFIX + id, [...c.refs]);
    return [...oldRefs].filter((a) => !c.refs.has(a));
  }

  /** Writes a deck change will cost (an estimate for the budget). @param {string} text */
  static deckWrites(text) {
    return (text.length <= DECK_INLINE_CHARS ? 1 : Math.ceil(text.length / DECK_INLINE_CHARS) + 1) + 2;
  }

  /** Deletes the assets in `ids` that no deck names any more. @param {Iterable<string>} ids */
  async dropUnreferenced(ids) {
    const left = new Set(ids);
    if (!left.size) return 0;
    for (const [, refs] of await this.storage.list({ prefix: REFS_PREFIX })) {
      for (const a of refs || []) left.delete(a);
    }
    let freed = 0;
    for (const a of left) {
      const meta = await this.storage.get(ASSET_PREFIX + a);
      if (meta) freed += await this.deleteAsset(meta);
    }
    return freed;
  }

  /** Deletes one asset and its parts; the bytes it held. @param {any} meta */
  async deleteAsset(meta) {
    for (let n = 0; n < (meta.parts || 0); n += 1) await this.del(`${ASSETPART_PREFIX}${meta.id}:${n}`);
    await this.del(ASSET_PREFIX + meta.id);
    return Number(meta.bytes) || 0;
  }

  /** POST /v1/cast/desk/slides {title, deck?}: a new deck (an imported one, or one blank slide). @param {Request} request */
  async create(request) {
    const body = await this.deckBody(request);
    if (body instanceof Response) return body;
    return this.serial(async () => {
      const refused = this.takeSave();
      if (refused) return refused;
      const ix = await this.indexNow();
      if (ix.decks.length >= SLIDES_DECKS_MAX) return fail(`The Slides list holds ${SLIDES_DECKS_MAX} slideshows at most. Delete one first.`, 413, { reason: 'too-many-decks' });
      const id = newDeckId(random);
      const title = oneLine(body.title, 80);
      // An imported deck (ids already given), or the shared blank deck (one Title slide).
      const raw = body.deck && typeof body.deck === 'object' ? body.deck : blankDeck(title, random);
      const c = await this.cleanDeck(raw, id, title, 1);
      if (c instanceof Response) return c;
      if (!(await this.esvFits(ix, id, c.esv))) return this.esvRefused();
      if (ix.bytes + c.bytes > SLIDES_STORAGE_MAX) return this.full();
      if (!this.writesFit(Slides.deckWrites(c.text))) return this.writesRefused();
      await this.writeDeck(c, null);
      ix.decks.push(indexLine(c.deck, c.bytes, c.esv));
      ix.bytes += c.bytes;
      await this.saveIndex();
      return json({ ok: true, deck: c.deck });
    });
  }

  /** PUT /v1/cast/desk/slides/:id {baseRev, deck}: a save; 409 stale with the deck as it is. @param {string} id @param {Request} request */
  async save(id, request) {
    const body = await this.deckBody(request);
    if (body instanceof Response) return body;
    return this.serial(async () => {
      const refused = this.takeSave();
      if (refused) return refused;
      const head = isDeckId(id) ? await this.storage.get(DECK_PREFIX + id) : null;
      if (!head) return fail('There is no slideshow by that name.', 404, { reason: 'no-deck' });
      // The head holds the rev: the stored deck is read (and parsed) only to answer a 409.
      if (body.baseRev !== head.rev) {
        const current = await this.readDeck(id);
        if (!current) return fail('There is no slideshow by that name.', 404, { reason: 'no-deck' });
        return fail('These slides were changed somewhere else.', 409, { reason: 'stale', deck: current });
      }
      const c = await this.cleanDeck(body.deck, id, '', head.rev + 1);
      if (c instanceof Response) return c;
      const ix = await this.indexNow();
      const at = ix.decks.findIndex((/** @type {any} */ d) => d.id === id);
      const oldBytes = at >= 0 ? Number(ix.decks[at].bytes) || 0 : 0;
      if (!(await this.esvFits(ix, id, c.esv))) return this.esvRefused();
      if (ix.bytes - oldBytes + c.bytes > SLIDES_STORAGE_MAX) return this.full();
      if (!this.writesFit(Slides.deckWrites(c.text))) return this.writesRefused();
      const dropped = await this.writeDeck(c, head);
      const freed = await this.dropUnreferenced(dropped);
      const line = indexLine(c.deck, c.bytes, c.esv);
      if (at >= 0) ix.decks[at] = line; else ix.decks.push(line);
      ix.bytes = Math.max(0, ix.bytes - oldBytes + c.bytes - freed);
      await this.saveIndex();
      this.ring({ what: 'cast', deck: id, rev: c.deck.rev });
      // A slide of it on the TV: its build count follows the save (12.1, classroom.js deckSaved).
      if (this.onSaved) await this.onSaved(c.deck).catch(() => {});
      return json({ ok: true, deck: c.deck });
    });
  }

  /** DELETE /v1/cast/desk/slides/:id: the deck, and the assets no other deck names. @param {string} id */
  async remove(id) {
    return this.serial(async () => {
      const refused = this.takeSave();
      if (refused) return refused;
      const head = isDeckId(id) ? await this.storage.get(DECK_PREFIX + id) : null;
      if (!head) return fail('There is no slideshow by that name.', 404, { reason: 'no-deck' });
      const refs = /** @type {string[]} */ ((await this.storage.get(REFS_PREFIX + id)) || []);
      for (let n = 0; n < (head.parts || 0); n += 1) await this.del(`${DECKPART_PREFIX}${id}:${n}`);
      await this.del(DECK_PREFIX + id);
      await this.del(REFS_PREFIX + id);
      const freed = await this.dropUnreferenced(refs) + await this.sweep();
      const ix = await this.indexNow();
      const at = ix.decks.findIndex((/** @type {any} */ d) => d.id === id);
      const oldBytes = at >= 0 ? Number(ix.decks[at].bytes) || 0 : 0;
      if (at >= 0) ix.decks.splice(at, 1);
      ix.bytes = Math.max(0, ix.bytes - oldBytes - freed);
      await this.saveIndex();
      // Its slides leave the Cast plan (Next never walks through slides that are gone).
      if (this.onDeleted) {
        try { await this.onDeleted(id); } catch { /* the plan keeps them: a slide that is gone shows the house slide */ }
      }
      // A TV with one of its slides up shows the house slide.
      this.ring({ what: 'cast', deck: id, rev: 0, deleted: true });
      return json({ ok: true });
    });
  }

  full() {
    return fail('Slides storage is full. Delete a slideshow or a video to make room.', 413, { reason: 'storage-full', max: SLIDES_STORAGE_MAX });
  }

  /**
   * Drops uploads left unfinished (no part for ASSET_QUIET_MS) and finished assets no deck
   * has named within ASSET_ORPHAN_MS; the bytes freed (the caller takes them off the index).
   */
  async sweep() {
    const t = this.now();
    const named = new Set();
    for (const [, refs] of await this.storage.list({ prefix: REFS_PREFIX })) for (const a of refs || []) named.add(a);
    let freed = 0;
    for (const [key, meta] of await this.storage.list({ prefix: ASSET_PREFIX })) {
      if (!meta?.id || key !== ASSET_PREFIX + meta.id || named.has(meta.id)) continue;
      const quiet = t - (Number(meta.lastAt) || Number(meta.at) || 0);
      if ((!meta.done && quiet >= ASSET_QUIET_MS) || (meta.done && quiet >= ASSET_ORPHAN_MS)) freed += await this.deleteAsset(meta);
    }
    return freed;
  }

  /** POST /v1/cast/desk/slides/assets {type, bytes, name}: an upload starts. @param {any} body */
  async assetStart(body) {
    return this.serial(async () => {
      const type = body?.type;
      const bytes = body?.bytes;
      if (!SLIDES_IMAGE_TYPES.includes(type) && !isVideo(type) && !isAudio(type)) return fail('Only a picture (JPEG, PNG, WebP, GIF), a video (MP4, WebM, MOV) or a sound (MP3, M4A, WAV, OGG) can go on a slide.', 400, { reason: 'type' });
      if (!Number.isInteger(bytes) || bytes < 1) return fail('That file is empty.', 400, { reason: 'empty' });
      if (bytes > maxBytesOf(type)) {
        return fail(isVideo(type) ? 'That video is too big (200 MB at most).' : isAudio(type) ? 'That sound is too big (50 MB at most).' : 'That picture is too big (15 MB at most).', 413, { reason: 'too-big' });
      }
      const w = this.windowOf(this.starts, HOUR_MS);
      if (w.n >= SLIDES_ASSETS_PER_HOUR) return fail('That is a lot of uploads this hour. Wait a little.', 429, { reason: 'too-many' });
      const parts = partsFor(bytes);
      if (!this.writesFit(parts + 2)) return this.writesRefused();
      const ix = await this.indexNow();
      const freed = await this.sweep();
      if (freed) ix.bytes = Math.max(0, ix.bytes - freed);
      if (ix.bytes + bytes > SLIDES_STORAGE_MAX) {
        if (freed) await this.saveIndex();
        return this.full();
      }
      w.n += 1;
      const reqs = Math.max(1, Math.ceil(bytes / SLIDES_ASSET_REQ_BYTES));
      const meta = { id: newAssetId(random), type, bytes, parts, name: oneLine(body?.name, 80), at: this.now(), done: false, next: 0, reqs, reqBytes: SLIDES_ASSET_REQ_BYTES };
      await this.put(ASSET_PREFIX + meta.id, meta);
      ix.bytes += bytes;
      await this.saveIndex();
      return json({ ok: true, id: meta.id, parts: reqs, partBytes: SLIDES_ASSET_REQ_BYTES });
    });
  }

  /** PUT /v1/cast/desk/slides/assets/:id/:n: one request's bytes, in order. @param {string} id @param {string} n @param {Request} request */
  async assetPart(id, n, request) {
    const meta = isAssetId(id) ? await this.storage.get(ASSET_PREFIX + id) : null;
    const i = Number(n);
    if (!meta || meta.done) return fail('There is no upload by that name.', 404, { reason: 'no-upload' });
    if (!Number.isInteger(i) || i < 0 || i >= meta.reqs || i > meta.next || i < meta.next - 1) return fail('That part is out of order.', 409, { reason: 'order', next: meta.next });
    const buf = new Uint8Array(await request.arrayBuffer());
    const want = i === meta.reqs - 1 ? meta.bytes - i * meta.reqBytes : meta.reqBytes;
    if (buf.length !== want) return fail('That part is the wrong size.', 400, { reason: 'size' });
    const per = meta.reqBytes / SLIDES_ASSET_PART_BYTES;
    const pieces = Math.ceil(buf.length / SLIDES_ASSET_PART_BYTES);
    if (!this.writesFit(pieces + 1)) return this.writesRefused();
    for (let j = 0; j < pieces; j += 1) {
      await this.put(`${ASSETPART_PREFIX}${id}:${i * per + j}`, buf.slice(j * SLIDES_ASSET_PART_BYTES, (j + 1) * SLIDES_ASSET_PART_BYTES));
    }
    if (i === meta.next) await this.put(ASSET_PREFIX + id, { ...meta, next: i + 1, lastAt: this.now() });
    return json({ ok: true, next: Math.max(meta.next, i + 1) });
  }

  /** POST /v1/cast/desk/slides/assets/:id/done: every part here and the file what it says. @param {string} id */
  async assetDone(id) {
    return this.serial(async () => {
      const meta = isAssetId(id) ? await this.storage.get(ASSET_PREFIX + id) : null;
      if (!meta) return fail('There is no upload by that name.', 404, { reason: 'no-upload' });
      const asset = { id, type: meta.type, bytes: meta.bytes };
      if (meta.done) return json({ ok: true, asset });
      if (meta.next !== meta.reqs) return fail('Part of the file did not arrive. Try again.', 400, { reason: 'parts', next: meta.next });
      const first = await this.storage.get(`${ASSETPART_PREFIX}${id}:0`);
      const head = new Uint8Array(first || []);
      // A video's box says MP4 or QuickTime loosely: any video type for any video. A sound
      // is checked by its own first bytes (sniffAudio: an M4A is an MP4 box too).
      const ok = isAudio(meta.type) ? sniffAudio(head) === meta.type : (() => {
        const sniffed = sniffType(head);
        return sniffed === meta.type || (isVideo(sniffed) && isVideo(meta.type));
      })();
      if (!ok) {
        const freed = await this.deleteAsset(meta);
        const ix = await this.indexNow();
        ix.bytes = Math.max(0, ix.bytes - freed);
        await this.saveIndex();
        return fail('That file is not the picture, video or sound it says it is.', 400, { reason: 'type' });
      }
      await this.put(ASSET_PREFIX + id, { ...meta, done: true, lastAt: this.now() });
      return json({ ok: true, asset });
    });
  }

  /** GET .../slides/assets/:id (the desk, the TV, a presenter): the file, part by part. @param {string} id */
  async readAsset(id) {
    const meta = isAssetId(id) ? await this.storage.get(ASSET_PREFIX + id) : null;
    if (!meta?.done) return fail('There is no such picture or video.', 404, { reason: 'no-asset' });
    const storage = this.storage;
    let n = 0;
    const body = new ReadableStream({
      async pull(controller) {
        if (n >= meta.parts) { controller.close(); return; }
        const part = await storage.get(`${ASSETPART_PREFIX}${id}:${n}`);
        n += 1;
        if (!part) { controller.error(new Error('missing part')); return; }
        controller.enqueue(new Uint8Array(part));
      },
    });
    return new Response(body, { headers: { 'Content-Type': meta.type, 'Content-Length': String(meta.bytes), 'Cache-Control': 'private, max-age=86400, immutable' } });
  }
}

/**
 * The routes (routes.md 10.25). Editing: the lobby computer's own sign-in (session) under
 * /v1/cast/desk/slides, never a presenter token. Reading: the desk and the TV (session),
 * a presenter (cast.js's token check, `presenter`).
 * @param {import('./registry.js').Registry} registry
 * @param {any} core
 * @param {(fn: (ctx: any, who: string) => Promise<Response>) => (ctx: any) => Promise<Response>} presenter
 */
export function mountSlides(registry, core, presenter) {
  const s = () => /** @type {Slides} */ (core.slides);
  // The desk (editing). `assets` routes first in reading order; none can match a deck id.
  registry.add('GET', '/v1/cast/desk/slides', 'session', async () => s().list());
  registry.add('POST', '/v1/cast/desk/slides', 'session', async ({ request }) => s().create(request));
  registry.add('POST', '/v1/cast/desk/slides/assets', 'session', async ({ body }) => s().assetStart(await body()));
  registry.add('PUT', '/v1/cast/desk/slides/assets/:id/:n', 'session', async ({ params, request }) => s().assetPart(params.id, params.n, request));
  registry.add('POST', '/v1/cast/desk/slides/assets/:id/done', 'session', async ({ params }) => s().assetDone(params.id));
  registry.add('GET', '/v1/cast/desk/slides/assets/:id', 'session', async ({ params }) => s().readAsset(params.id));
  registry.add('GET', '/v1/cast/desk/slides/:id', 'session', async ({ params }) => s().get(params.id));
  registry.add('PUT', '/v1/cast/desk/slides/:id', 'session', async ({ params, request }) => s().save(params.id, request));
  registry.add('DELETE', '/v1/cast/desk/slides/:id', 'session', async ({ params }) => s().remove(params.id));
  // The TV (its session): to draw a slide that is up.
  registry.add('GET', '/v1/cast/screen/slides/assets/:id', 'session', async ({ params }) => s().readAsset(params.id));
  registry.add('GET', '/v1/cast/screen/slides/:id', 'session', async ({ params }) => s().get(params.id, { notes: false }));
  // A presenter (the code's token): the phone's preview, read only.
  registry.add('GET', '/v1/cast/slides/assets/:id', 'public', presenter(async ({ params }) => s().readAsset(params.id)));
  registry.add('GET', '/v1/cast/slides/:id', 'public', presenter(async ({ params }) => s().get(params.id, { notes: false })));
}
