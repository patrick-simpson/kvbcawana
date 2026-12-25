// @ts-check
// Cast, the lobby computer's AirServer-like screen (owner 2026-11-08: "set it up kind
// of like an air server ... present from their laptop but through a webpage that is
// controlling that computer"; "TV code only"; src/routes.md 10.18). KVBC Awana's tray
// turns the Cast screen on (cast.kvbchurch.org/screen/, site/cast/screen/, signed in like
// every screen); it opens a room here and shows a six-digit CODE. A presenter on
// cast.kvbchurch.org (Cast's own site since 2026-11-09; awana.kvbchurch.org/cast 301s) types
// that code (no passphrase: a guest speaker has none) and gets a short-lived TOKEN;
// with it they put things on the TV: their shared screen, a YouTube video, text,
// pictures, a PDF (PowerPoint saved as PDF), a Google Slides link (copied as its PDF).
//
// The engine is the Sparks remote's (classroom.js, rules shared/classroomRemote.js),
// a second copy under its own keys and doorbell ('cast'):
//   cast:stage                  what the Cast screen shows (and `black`: the TV is
//                               black over it, owner 2026-11-11, the Black button)
//   castmeta:<id> / castpart:   the room's uploaded files
//   cast:room                   {code, at, tokens: [{hash, at}]}
//   cast:tv-seen                when the TV page last read the room (ms), at most once a minute
// Opening (a new code) or closing the room clears the stage, every file and every
// token: nothing a guest put up outlives their session.
//   cast:lineup                 {rev, savedAt, entries: [{id, item}], on, button}: the
//                               LINE-UP (owner 2026-11-11): things loaded ahead and put
//                               up in order with Next. The room's, so it is cleared with
//                               the files; its files are never evicted to make room.
//   cast:house                  {line, savedAt}: the HOUSE SLIDE's one optional line
//                               (owner 2026-11-11). With nothing up the TV shows the
//                               church's logo and this line. It is the church's own, set
//                               at the desk (GET/PUT /v1/cast/desk/house), so opening,
//                               closing and resetting the room never clear it.
//
// PowerPoint (owner 2026-11-08: "Support pptx upload and show a preview on the phone
// screen", the exact copy): the presenter's browser scrambles the .pptx (AES-256-GCM,
// a fresh key) and uploads the ciphertext here in parts (castconv:<id>,
// castconvpart:<id>:<n>); "start" hands the GitHub job cast-convert.yml the id and the
// key as ONE dispatch input (the print tool's way, prints.js: the key passes through
// in memory only). The job reads the ciphertext with the machine token (CAST_CONVERT_TOKEN when set, else HANDBOOK_TOKEN),
// turns it into a PDF with LibreOffice, and sends the PDF back: it becomes an ordinary
// file of the room, and the presenter's page (polling the status) puts it up. The
// ciphertext is deleted once the job answers, whatever happened; anything left over
// goes with the room (a new code, Cast off) or after CONVERT_TTL_MS.
//
// POWERPOINT ON THE LOBBY COMPUTER (owner 2026-11-29: "PowerPoint is installed locally"; "yes
// build it like that"): a TV page whose app can make slides itself opens the room with
// `{localSlides: true}` (kept on cast:room). Then a PHONE's PowerPoint goes to the lobby computer
// first: convertGo marks it `local`, keeps the key in MEMORY ONLY (convertKeys, never storage) and
// rings `changed {what: 'cast', convert: <id>}`; the app reads the ciphertext and the key from
// GET /v1/cast/screen/convert/:id/job (its own sign-in, header X-Convert-Key), makes the PDF with
// PowerPoint and sends notes and PDF back through the screen twins of the job's routes. The cloud
// job is the fallback (fallbackToCloud): the app says it failed, or the phone's own status poll
// finds it unclaimed after LOCAL_CLAIM_MS or unfinished after LOCAL_DEADLINE_MS (no alarm, no new
// timer). The desk never goes local here: it tried its own computer already.
//
// SPEAKER NOTES (owner 2026-11-15: "The converter would pull the notes out alongside the
// slides, and they'd show only on the presenter's phone"): the job pulls a .pptx's notes
// out itself, seals them with the SAME per-job key and sends that ciphertext first
// (PUT .../notes, at most CAST_NOTES_MAX_BYTES; castconvnotes:<id>); when the PDF comes
// back it moves beside the new file (castnotes:<fileId>) and the status says `notes: true`.
// Only a presenter reads it (GET /v1/cast/files/:id/notes, their token; never the desk or
// the TV), and only their page holds the key. It goes with the file (deleted with the
// room's files, evicted with it) and with a conversion that fails or runs out.
//
// ONE presenter at a time (owner 2026-11-08: "only one phone should connect at a
// time"; picked: refuse the second): a join while another presenter's token is live
// and was used within PRESENTER_IDLE_MS is refused 409 `busy`. The slot frees when
// the presenter leaves (POST /v1/cast/leave, the page's Disconnect and "Display
// code"), goes quiet for PRESENTER_IDLE_MS, or the lobby computer's tray "Show Cast
// code" resets the room (POST /v1/cast/reset: everything down, nobody connected, the
// SAME code), or its "Disconnect the presenter" lets them go and leaves the TV as it is
// (POST /v1/cast/kick). When a token was last used is memory only (a write every poll would
// spend the free plan's storage writes); after a restart it counts from the join.
//
// PASS THE REMOTE (owner 2026-11-15: "Hand the presenter spot to a second person with one
// tap, where today a second person is simply refused"): the presenter asks for a one-time
// PASS CODE (POST /v1/cast/pass): six digits, never the TV's code, good for
// CAST_PASS_TTL_MS (2 min), one at a time (a new one replaces it), stored hashed in
// `cast:room` as `pass {hash, at, by}`. Whoever types it on the join screen (or opens
// the QR of <origin>/#pass=<code>) takes the presenter's spot: their token replaces the
// passer's, whose hash goes on `passed` so that page is told calmly "You passed the
// remote" (401 `passed`) instead of an error. A wrong pass code counts as a wrong code;
// rotating the code, leave, kick, reset and a new room all drop the pass.
//
// THE POINTER (owner 2026-11-15: "Drag on the phone's preview and a dot follows on the
// TV"): while slides are up (and not black), a control page sends the finger's place as
// fractions of the slide (POST /v1/cast/pointer, the desk's twin too), at most one every
// CAST_POINTER_GAP_MS while dragging; the Worker rings it straight on as
// `changed {what: 'cast', pointer: {x, y, on, button}}` and stores NOTHING. The TV moves
// its dot from the ring alone (no read). At most CAST_POINTER_PER_MIN a minute per caller.
//
// YouTube search (owner 2026-11-08): GET /v1/cast/youtube?q= asks the YouTube Data
// API with the Worker secret YOUTUBE_API_KEY (free: 100 units a search, 10,000 a day),
// safe search strict, embeddable videos only; answers kept 10 minutes; at most
// YOUTUBE_PER_HOUR searches an hour. Without the secret: 503 `not-configured`.
//
// A wrong code is refused (security review 2026-11-09). Wrong codes are counted in
// storage (`cast:fails`, so a deploy does not reset them): JOIN_NET_FAILS_MAX from one
// network (sync.js netOf) within JOIN_WINDOW_MS refuse THAT network for the rest of
// the window; JOIN_FAILS_MAX from anywhere ROTATE the code (the TV reads the new one on
// the doorbell; whoever is presenting stays connected), so guessing has to start over
// and nobody can lock joining for everyone. A wrong code and a right code while someone
// else presents get the SAME answer (403 `refused`), so a busy room never confirms a
// guess. Tokens are stored hashed (SHA-256), at most TOKENS_MAX, each good for TOKEN_TTL_MS.
//
// The DESK (owner 2026-11-09): a back-of-house window on the lobby computer
// (cast.kvbchurch.org/desk/, KVBC Awana's "Cast control" window on a second monitor)
// that can do everything a presenter can, always alongside the one phone presenter.
// It is NOT a presenter: it holds no token and never takes the presenter's slot, so it
// never blocks a join, is never refused `busy`, and no join, leave, kick or reset
// touches it; last press wins between them. Its credential is the computer's own sync
// session (Authorization: Bearer, the same sign-in the app already uses for open, close,
// kick and reset): the /v1/cast/desk/* routes are `session` routes, the registry checks
// the session before anything runs. They run the presenter's own code with the caller
// named DESK, so the room caps (CAST_FILES_MAX, CAST_BYTES_MAX), the room's bytes an
// hour, and the per-caller rates (files, PowerPoints, presses) apply to it exactly as to
// a presenter, with an allowance of its own.

import { Classroom, linkCopyBusy, newId } from './classroom.js';
import { PLAN_BODY_MAX, PlanStore } from './castplan.js';
import { takeToken } from './journeyRemote.js';
import { netOf } from './netof.js';
import { fail, json } from './http.js';
import { safeEqual } from './crypto.js';
import {
  CAST_LINEUP_CHARS_MAX, CAST_LINEUP_MAX, ESV_SAVED_VERSES_MAX, CAST_NOTES_MAX_BYTES, CAST_PASS_TTL_MS, CAST_POINTER_PER_MIN, CLASSROOM_CLIP_MAX_BYTES, CLASSROOM_FILE_MAX_BYTES, CLASSROOM_FILE_TYPES,
  CAST_PLAN_CHARS_MAX, CAST_PLAN_ENTRIES_MAX, CAST_PLAN_SECTIONS_MAX,
  cleanLineupEntries, cleanPlanSections, fileLimits, filesOf, isClipType, lineupFromPlan, planEntries, sanitizeHouse, sanitizeLineup, sanitizePlan, sanitizePointer,
} from '../../shared/classroomRemote.js';

const ROOM_KEY = 'cast:room';
/** When the TV page last read the room. Its own key: writing it can never undo a join on `cast:room`. */
const TV_SEEN_KEY = 'cast:tv-seen';
/** The house slide's line: church-wide, kept across rooms. */
const HOUSE_KEY = 'cast:house';

// What a guest may keep in the room (a guest needs no passphrase, so this bounds
// what one code can cost the free plan's storage and writes). A talk needs a few
// pictures, a PDF or two and perhaps one video: at most CAST_FILES_MAX files and
// CAST_BYTES_MAX bytes (one 200 MB clip plus two 20 MB PDFs or pictures). A new
// upload that would pass either makes room by deleting the room's OLDEST finished
// files that are not on the TV; one that still cannot fit is refused 413 `room-full`.
export const CAST_FILES_MAX = 12;
// An unfinished upload with no part for this long was dropped (a phone off the Wi-Fi):
// it no longer holds its room (IP-20261111-06). A part arrives every few seconds
// while an upload runs, so an upload still going is never taken.
export const CAST_UPLOAD_QUIET_MS = 3 * 60 * 1000;
export const CAST_BYTES_MAX = CLASSROOM_CLIP_MAX_BYTES + 2 * CLASSROOM_FILE_MAX_BYTES;
// Rates (memory only; a restart forgets them, the room caps above stay): a presenter
// token may start CAST_FILES_PER_HOUR uploads or link copies and CAST_CONVERTS_PER_HOUR
// PowerPoints an hour; the room takes CAST_UPLOAD_BYTES_PER_HOUR an hour whoever
// sends them (leaving and joining again gets a new token, not a new allowance). 300 MB
// is about 3,200 stored parts an hour, well inside the free plan's daily writes for a
// normal evening, and more than a real talk sends.
export const CAST_FILES_PER_HOUR = 30;
export const CAST_CONVERTS_PER_HOUR = 6;
export const CAST_UPLOAD_BYTES_PER_HOUR = 300 * 1024 * 1024;
const HOUR_MS = 60 * 60 * 1000;
/** A presenter's token is good this long (a long service or class). */
export const TOKEN_TTL_MS = 8 * 60 * 60 * 1000;
export const TOKENS_MAX = 20;
export const JOIN_FAILS_MAX = 20;
export const JOIN_NET_FAILS_MAX = 10;
export const JOIN_WINDOW_MS = 10 * 60 * 1000;
const FAILS_KEY = 'cast:fails';
/** Networks remembered in one window's count (a scan from more is still counted overall). */
const FAILS_NETS_MAX = 200;
export const CODE_DIGITS = 6;
/** The TV page unloaded (a reload, an update, a crash): its room waits this long for it to come back. */
export const CAST_RESUME_MS = 3 * 60 * 1000;
/** A TV last read this recently (it reads every 2 minutes while idle) may be resumed after a crash that sent no goodbye. */
export const CAST_TV_SEEN_MS = 5 * 60 * 1000;
/** That time is stored at most this often: 1,440 writes a day with a TV on Cast all day, of the free plan's 100,000. */
export const CAST_TV_SAVE_MS = 60 * 1000;
/** A presenter quiet this long no longer holds the room (the next one may join). */
export const PRESENTER_IDLE_MS = 30 * 60 * 1000;
export const YOUTUBE_PER_HOUR = 60;
// The owner's family wall calendar asks through this Worker too (owner 2026-12-13: "just
// use the API key that the awana project uses ... figure out how to run it through the
// Awana project"): GET /v1/family/youtube with the Worker secret FAMILY_YOUTUBE_TOKEN as a
// bearer, the same search with its OWN hourly count, so the kitchen can never use up a
// Sunday night's searches. Without the secret: 503 `not-configured`.
export const FAMILY_YOUTUBE_PER_HOUR = 20;
export const YOUTUBE_RESULTS = 8;
const YOUTUBE_CACHE_MS = 10 * 60 * 1000;
const TOKEN_RE = /^t[a-z0-9]{24,40}$/;
/** Pass codes one presenter may make an hour (each one a storage write). */
export const PASSES_PER_HOUR = 20;
/** Passed-on tokens remembered, so their pages are told why (each at most TOKEN_TTL_MS). */
const PASSED_MAX = 4;
/** The desk's name in the rates and press buckets (a token's is its 64-hex hash: never equal). */
export const DESK = 'desk';

/** The largest PowerPoint (bytes) the presenter may send to be turned into slides. */
export const CONVERT_MAX_BYTES = 40 * 1024 * 1024;
export const CONVERT_PART_BYTES = 96 * 1024;
/** An unfinished or finished conversion's record is deleted after this. */
export const CONVERT_TTL_MS = 60 * 60 * 1000;
/** Conversions waiting at once, and started per room per hour (each one is a GitHub job). */
export const CONVERT_PENDING_MAX = 3;
export const CONVERT_PER_HOUR = 10;
export const CONVERT_WORKFLOW = 'cast-convert.yml';
/** Why a conversion failed: the job names one, the page words it. */
export const CONVERT_FAILS = Object.freeze(['type', 'too-big', 'convert', 'key']);
/** A phone's PowerPoint on the lobby computer: claimed within this, or the cloud takes it. */
export const LOCAL_CLAIM_MS = 15 * 1000;
/** ...and finished within this (from the start), or the cloud takes it. */
export const LOCAL_DEADLINE_MS = 150 * 1000;
const CONV_PREFIX = 'castconv:';
const CONV_PART_PREFIX = 'castconvpart:';
const CONV_ID_RE = /^c[a-z0-9]{16}$/;
/** The sealed speaker notes: a conversion's while it runs, then its slides file's. */
const CONV_NOTES_PREFIX = 'castconvnotes:';
const NOTES_PREFIX = 'castnotes:';
const KEY_RE = /^[A-Za-z0-9_-]{43}$/;
// Ciphertext = 12-byte IV + the file + 16-byte tag.
const CONVERT_MAX_CT = CONVERT_MAX_BYTES + 28;

/** SHA-256 of a token, hex. @param {string} token */
async function hashOf(token) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** ISO 8601 duration (PT1H2M3S) in seconds, 0 when not one. @param {unknown} v */
export function isoSeconds(v) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(v || ''));
  if (!m) return 0;
  return (Number(m[1] || 0) * 86400) + (Number(m[2] || 0) * 3600) + (Number(m[3] || 0) * 60) + Number(m[4] || 0);
}

/** The few HTML entities YouTube's titles carry, as text. @param {string} s */
function decodeEntities(s) {
  return s.replace(/&(amp|lt|gt|quot|#39|#x27|apos);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'", apos: "'" })[e]);
}

/** A fresh six-digit code (never starting with 0, so it reads as six digits). */
export function newCode() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 900000;
  return String(100000 + n);
}

/** The id of the plan section holding an entry, or ''. @param {any} doc @param {string} entryId */
function planSectionOf(doc, entryId) {
  for (const s of doc?.sections || []) if ((s.entries || []).some((/** @type {any} */ e) => e.id === entryId)) return s.id;
  return '';
}

export class Cast {
  /**
   * @param {{ storage: any, now: () => number, ring: (payload: Record<string, unknown>) => void, fetchFn?: typeof fetch, prints?: () => any, env?: () => Record<string, any> }} deps
   */
  constructor({ storage, now, ring, fetchFn, prints, env }) {
    this.storage = storage;
    this.now = now;
    this.ring = ring;
    this.env = env || (() => ({}));
    this.fetchFn = fetchFn || ((u, i) => fetch(u, i));
    /** When each presenter token was last used (hash -> ms), memory only. @type {Map<string, number>} */
    this.seen = new Map();
    /** When a presenter or the desk last pressed anything (ms), memory only: the TV page's "was anyone here lately". */
    this.pressAt = 0;
    /** When the TV page last read the room (ms). In storage too (sawTv): this memory is gone whenever the service sleeps. */
    this.tvSeenAt = 0;
    /** YouTube searches this hour, and answers kept a while. */
    this.searches = { n: 0, since: 0 };
    /** The family calendar's own count (FAMILY_YOUTUBE_PER_HOUR). */
    this.familySearches = { n: 0, since: 0 };
    /** @type {Map<string, { at: number, body: any }>} */
    this.searchCache = new Map();
    /** The print tool's GitHub dispatch and machine token (prints.js). */
    this.prints = prints || (() => null);
    /** Conversions started this hour: { n, since }. */
    this.converts = { n: 0, since: 0 };
    /** The keys of conversions on the lobby computer (id -> key), MEMORY ONLY: never stored. @type {Map<string, string>} */
    this.convertKeys = new Map();
    /** Conversions being handed to the cloud right now (two status polls never hand one twice). @type {Set<string>} */
    this.fallingBack = new Set();
    this.engine = new Classroom({
      storage, now, ring, fetchFn,
      room: { what: 'cast', buttonsKey: 'cast:buttons', stageKey: 'cast:stage', filePrefix: 'castmeta:', partPrefix: 'castpart:', cast: true },
    });
    this.engine.onPress = (/** @type {string} */ who) => { if (who === DESK || /^[0-9a-f]{64}$/.test(who)) this.pressAt = this.now(); };
    // A file's speaker notes go with it, however it goes (the room cleared, an eviction).
    this.engine.onFileDeleted = (/** @type {string} */ id) => storage.delete(NOTES_PREFIX + id);
    /** Per presenter token this hour (hash -> counts), memory only. @type {Map<string, { since: number, files: number, converts: number }>} */
    this.rates = new Map();
    /** Bytes the room took this hour, whoever sent them. */
    this.roomBytes = { n: 0, since: 0 };
    /** Conversions whose result is being stored right now (the first result wins). @type {Set<string>} */
    this.resulting = new Set();
    /** The plan (KVBC Awana 12; was the line-up): one document in parts, an edit's rev check one synchronous step (castplan.js). */
    this.plan = new PlanStore(storage);
    /** Plan edits per caller (the press bucket's pace), memory only. @type {Map<string, any>} */
    this.lineupBuckets = new Map();
    /** Pointer moves per caller this minute, memory only. @type {Map<string, { since: number, n: number }>} */
    this.pointers = new Map();
    // Invite a presenter (castinvite.js sets these): files an invited presenter sent ahead count as
    // the room's for the plan, the TV and the previews, and are never cleared with the room.
    /** @type {((id: string) => Promise<boolean>) | null} */
    this.inviteFile = null;
    /** @type {(() => Promise<Set<string>>) | null} */
    this.inviteFiles = null;
    /** @type {((id: string) => Promise<Response>) | null} */
    this.readInviteFile = null;
    /** @type {((inviteId: string, bytes: Uint8Array, name: string) => Promise<any>) | null} */
    this.inviteResult = null;
    /** @type {(() => Promise<any[]>) | null} */
    this.readyTonight = null;
  }

  /**
   * GET .../files/:id (the TV, a presenter, the desk): a file of the room, or one an invited
   * presenter sent ahead (castinvite.js).
   * @param {string} id
   */
  async readFile(id) {
    const meta = await this.storage.get(`castmeta:${id}`);
    if (!meta?.done && this.inviteFile && this.readInviteFile && await this.inviteFile(id)) return this.readInviteFile(id);
    return this.engine.readFile(id);
  }

  /** This token's counts for the hour. @param {string} who */
  rateOf(who) {
    const t = this.now();
    let r = this.rates.get(who);
    if (!r || t - r.since > HOUR_MS) {
      r = { since: t, files: 0, converts: 0, passes: 0 };
      this.rates.set(who, r);
      while (this.rates.size > 64) this.rates.delete(/** @type {string} */ (this.rates.keys().next().value));
    }
    return r;
  }

  /** Bytes the room may still take this hour. */
  roomBytesLeft() {
    const t = this.now();
    if (t - this.roomBytes.since > HOUR_MS) this.roomBytes = { n: 0, since: t };
    return CAST_UPLOAD_BYTES_PER_HOUR - this.roomBytes.n;
  }

  /**
   * Uploads that were dropped (no part for CAST_UPLOAD_QUIET_MS; never what is on
   * the TV) are cleared, and their bytes go back to this hour's allowance: they
   * never reached the TV, so the retry must not be refused as too much
   * (IP-20261111-24). Run before the allowance is looked at.
   */
  async dropQuietUploads() {
    const t = this.now();
    const shown = (await this.engine.stage()).show?.button?.file || null;
    for (const [, m] of await this.storage.list({ prefix: 'castmeta:' })) {
      if (!m?.id || m.done || m.id === shown) continue;
      if (t - (Number(m.lastAt) || Number(m.at) || 0) < CAST_UPLOAD_QUIET_MS) continue;
      await this.engine.deleteFile(m);
      if ((m.at || 0) >= this.roomBytes.since) this.roomBytes.n = Math.max(0, this.roomBytes.n - (Number(m.bytes) || 0));
    }
  }

  /**
   * Room for `bytes` more in the room: dropped uploads (no part for
   * CAST_UPLOAD_QUIET_MS) go first, then the oldest finished files not on the TV,
   * until it fits. False when it cannot (what is up, or still uploading, fills it).
   * @param {number} bytes
   */
  async makeRoom(bytes) {
    const metas = [...(await this.storage.list({ prefix: 'castmeta:' })).values()].filter((m) => m?.id);
    const shown = (await this.engine.stage()).show?.button?.file || null;
    // The plan's files were loaded to be shown later: never taken to make room.
    const queued = await this.planFiles();
    const t = this.now();
    let count = metas.length;
    let used = metas.reduce((n, m) => n + (Number(m.bytes) || 0), 0);
    const fits = () => count + 1 <= CAST_FILES_MAX && used + bytes <= CAST_BYTES_MAX;
    if (fits()) return true;
    const dropped = (/** @type {any} */ m) => !m.done && t - (Number(m.lastAt) || Number(m.at) || 0) >= CAST_UPLOAD_QUIET_MS;
    const old = metas.filter((m) => (m.done || dropped(m)) && m.id !== shown && !queued.has(m.id))
      .sort((a, b) => (Number(dropped(b)) - Number(dropped(a))) || ((a.at || 0) - (b.at || 0)));
    for (const m of old) {
      if (fits()) break;
      await this.engine.deleteFile(m);
      count -= 1;
      used -= Number(m.bytes) || 0;
    }
    return fits();
  }

  /** POST /v1/cast/files (the presenter): an upload or a link copy, within the room's caps and rates. @param {string} who @param {any} body */
  async fileStart(who, body) {
    const r = this.rateOf(who);
    if (r.files >= CAST_FILES_PER_HOUR) return fail('That is a lot of files this hour. Wait a while, or share your screen instead.', 429, { reason: 'too-many' });
    const isLink = typeof body?.url === 'string';
    // One link copy at a time (the engine refuses a second too); said before anything is counted.
    if (isLink && this.engine.importing) return linkCopyBusy();
    const bytes = isLink ? CLASSROOM_FILE_MAX_BYTES : Number(body?.bytes);
    // Anything the engine would refuse anyway (type, empty, too big) gets its own answer.
    const typeOk = CLASSROOM_FILE_TYPES.includes(body?.type) || isClipType(body?.type);
    if (!isLink && (!typeOk || !Number.isInteger(bytes) || bytes < 1 || bytes > fileLimits(body.type).max)) return this.engine.startFile(body);
    await this.dropQuietUploads();
    const left = this.roomBytesLeft();
    if ((isLink ? 1 : bytes) > left) return fail('That is a lot sent to the TV this hour. Wait a while, or share your screen instead.', 429, { reason: 'too-many' });
    if (!(await this.makeRoom(Math.min(bytes, left)))) return fail('The TV is holding as much as it can. Take down what is up, then try again.', 413, { reason: 'room-full' });
    r.files += 1;
    const res = isLink
      ? await this.engine.importFile(body.url, body.name, { maxBytes: Math.min(CLASSROOM_FILE_MAX_BYTES, left) })
      : await this.engine.startFile(body);
    if (res.ok) {
      const got = isLink ? Number((await res.clone().json())?.bytes) || 0 : bytes;
      this.roomBytes.n += got;
    }
    return res;
  }

  /**
   * @returns {Promise<{ code: string | null, at: number, tokens: { hash: string, at: number }[], revealAt: number,
   *   pass: { hash: string, at: number, by: string } | null, passed: { hash: string, at: number }[], localSlides: boolean, closing: number }>}
   */
  async roomDoc() {
    const d = await this.storage.get(ROOM_KEY);
    const pass = d?.pass && typeof d.pass.hash === 'string' && typeof d.pass.by === 'string' ? { hash: d.pass.hash, at: Number(d.pass.at) || 0, by: d.pass.by } : null;
    return {
      code: typeof d?.code === 'string' ? d.code : null,
      at: Number(d?.at) || 0,
      tokens: Array.isArray(d?.tokens) ? d.tokens : [],
      revealAt: Number(d?.revealAt) || 0,
      pass,
      passed: Array.isArray(d?.passed) ? d.passed.filter((/** @type {any} */ x) => typeof x?.hash === 'string') : [],
      // The lobby computer can make slides itself (POST /v1/cast/open {localSlides}): kept with the room.
      localSlides: d?.localSlides === true,
      // Set by a soft close (the TV page unloaded): when. 0 = not closing.
      closing: Number(d?.closing) || 0,
    };
  }

  /** The stage back to nothing, every file of the room gone (and the plan's entries of them). */
  async clear() {
    this.engine.rtc = null;
    const metas = await this.storage.list({ prefix: 'castmeta:' });
    for (const [, meta] of metas) if (meta?.id) await this.engine.deleteFile(meta);
    const convs = await this.storage.list({ prefix: CONV_PREFIX });
    // An invited presenter's PowerPoint (castinvite.js) is not the room's: it carries on.
    for (const [, conv] of convs) if (conv?.id && !conv.invite) await this.dropConvert(conv, true);
    this.converts = { n: 0, since: 0 };
    this.roomBytes = { n: 0, since: 0 };
    // The plan stays (the evening is prepared ahead; Cast turns itself off after an hour
    // unused): only its entries of the room's files go with them.
    await this.planWithoutRoomFiles();
    const stage = await this.engine.stage();
    if (stage.show || stage.preview || stage.black) await this.engine.saveStage({ ...stage, show: null, preview: null, cmds: [], black: false });
  }

  /**
   * POST /v1/cast/open {localSlides?, resume?} (the Cast screen): a fresh code; whatever was up and
   * every token goes. `localSlides: true` = this computer can make slides from a PowerPoint itself
   * (owner 2026-11-29); a room opened without it has none.
   * `resume: true` (the page reloading, the app updating or restarting, a crash): the SAME room
   * comes back (code, tokens, files, what is up) when it was never closed for real and the TV was
   * seen lately (or only softly closed, within CAST_RESUME_MS). Anything else opens fresh, as ever.
   * @param {any} [body]
   */
  async open(body) {
    const t = this.now();
    if (body?.resume === true) {
      const seenAt = Math.max(this.tvSeenAt, Number(await this.storage.get(TV_SEEN_KEY)) || 0);
      const room = await this.roomDoc();
      const away = room.closing ? t - room.closing <= CAST_RESUME_MS : seenAt > 0 && t - seenAt <= CAST_TV_SEEN_MS;
      if (room.code && away) {
        const localSlides = body?.localSlides === true;
        if (room.closing || room.localSlides !== localSlides) await this.storage.put(ROOM_KEY, { ...room, closing: 0, localSlides });
        await this.sawTv();
        return json({ ok: true, code: room.code, resumed: true });
      }
    }
    await this.clear();
    const room = { code: newCode(), at: t, tokens: [], ...(body?.localSlides === true ? { localSlides: true } : {}) };
    await this.storage.put(ROOM_KEY, room);
    await this.sawTv();
    return json({ ok: true, code: room.code });
  }

  /**
   * The TV page is there. Whether a minute has passed is judged from the STORED time: judged from
   * memory, an object that sleeps between two reads would write on every one of them.
   */
  async sawTv() {
    const t = this.now();
    this.tvSeenAt = t;
    if (t - (Number(await this.storage.get(TV_SEEN_KEY)) || 0) >= CAST_TV_SAVE_MS) await this.storage.put(TV_SEEN_KEY, t);
  }

  /**
   * POST /v1/cast/close {soft?} (the Cast screen, KVBC Awana turning Cast off): no code, nothing kept.
   * `soft: true` (the TV page unloading: it cannot tell a reload from a quit) only marks the room
   * closing for CAST_RESUME_MS; a page that comes back resumes it, else the next read clears it
   * (`settle`). A soft close never beats a hard one: with no room open it does nothing.
   * @param {any} [body]
   */
  async close(body) {
    if (body?.soft === true) {
      const room = await this.roomDoc();
      if (!room.code) return json({ ok: true });
      if (!room.closing) await this.storage.put(ROOM_KEY, { ...room, closing: this.now() });
      return json({ ok: true, soft: true });
    }
    await this.clear();
    await this.storage.put(ROOM_KEY, { code: null, at: this.now(), tokens: [] });
    return json({ ok: true });
  }

  /** A soft-closed room whose time is up is closed for real now (lazy: no alarm). Called before the reads that matter. */
  async settle() {
    const room = await this.roomDoc();
    if (room.code && room.closing && this.now() - room.closing > CAST_RESUME_MS) await this.close();
  }

  /** This window's wrong codes (stored). @returns {Promise<{ since: number, n: number, nets: Record<string, number> }>} */
  async failsDoc() {
    const d = await this.storage.get(FAILS_KEY);
    const t = this.now();
    if (!d || t - (Number(d.since) || 0) > JOIN_WINDOW_MS) return { since: t, n: 0, nets: {} };
    return { since: Number(d.since), n: Number(d.n) || 0, nets: d.nets && typeof d.nets === 'object' ? d.nets : {} };
  }

  /**
   * POST /v1/cast/join {code} (a presenter, no sign-in): a token, or refused.
   * @param {any} body @param {string} [ip]
   */
  async join(body, ip = 'unknown') {
    const t = this.now();
    const net = netOf(ip);
    const code = typeof body?.code === 'string' ? body.code.replace(/\D/g, '') : '';
    // Every hash first: from reading the room to writing it there is no await but storage's,
    // so two joins at once can never both take the room (or one pass twice).
    const passHash = code.length === CODE_DIGITS ? await hashOf(`pass:${code}`) : '';
    const token = newId('t', 28);
    const hash = await hashOf(token);
    const fails = await this.failsDoc();
    if ((fails.nets[net] || 0) >= JOIN_NET_FAILS_MAX) return fail('Too many wrong codes. Wait a few minutes, then try again.', 429, { reason: 'locked', retryAfterMs: JOIN_WINDOW_MS - (t - fails.since) });
    await this.settle();
    const room = await this.roomDoc();
    if (!room.code) return fail('Cast is not turned on. Turn it on from the lobby computer, then use the code it shows.', 403, { reason: 'off' });
    if (room.closing) return fail('The TV is starting again. Wait a moment, then try again.', 503, { reason: 'closing', retryAfterMs: Math.max(1000, CAST_RESUME_MS - (t - room.closing)) });
    const refused = () => fail('That code did not connect. Check the numbers on the TV and try again. If they are right, someone is still connected. They can tap Pass the remote, or Disconnect. If that was you on another page or device, go back to it, or ask the church\u2019s tech helper to disconnect it.', 403, { reason: 'refused' });
    // A live pass code: the presenter's spot changes hands (whoever presents now is let go).
    const pass = room.pass && t - room.pass.at <= CAST_PASS_TTL_MS && room.tokens.some((x) => x.hash === room.pass?.by) ? room.pass : null;
    if (pass && code !== room.code && passHash === pass.hash) {
      const passed = [...room.passed.filter((x) => t - (Number(x.at) || 0) <= TOKEN_TTL_MS), ...room.tokens.map((x) => ({ hash: x.hash, at: t }))].slice(-PASSED_MAX);
      await this.storage.put(ROOM_KEY, { ...room, tokens: [{ hash, at: t }], pass: null, passed });
      // The passer's screen share's relay goes with them (as when they leave); the TV keeps what is up.
      const rtc = this.engine.rtc;
      if (rtc && room.tokens.some((x) => x.hash === rtc.by)) this.engine.onShareEnd(rtc.id);
      this.seen.clear();
      this.seen.set(hash, t);
      return json({ ok: true, token, ttlMs: TOKEN_TTL_MS, passed: true });
    }
    if (code.length !== CODE_DIGITS || code !== room.code) {
      const nets = { ...fails.nets };
      if (net in nets || Object.keys(nets).length < FAILS_NETS_MAX) nets[net] = (nets[net] || 0) + 1;
      const n = fails.n + 1;
      if (n >= JOIN_FAILS_MAX) {
        // Enough guesses at this code: a new one (the TV reads it on the doorbell).
        await this.storage.put(ROOM_KEY, { ...room, code: newCode(), at: t, pass: null });
        await this.storage.put(FAILS_KEY, { since: fails.since, n: 0, nets });
        this.ring({ what: 'cast', code: true });
      } else {
        await this.storage.put(FAILS_KEY, { since: fails.since, n, nets });
      }
      return refused();
    }
    // One presenter at a time: someone live and not idle holds the room (the same answer as a wrong code).
    const busy = room.tokens.some((x) => t - x.at <= TOKEN_TTL_MS && t - (this.seen.get(x.hash) ?? x.at) <= PRESENTER_IDLE_MS);
    if (busy) return refused();
    this.seen.clear();
    this.seen.set(hash, t);
    await this.storage.put(ROOM_KEY, { ...room, tokens: [{ hash, at: t }], pass: null });
    // The TV reads every 2 minutes while nobody is connected (owner 2026-11-26): ring it, so
    // it reads now, hears `presenter`, goes back to every 30 s and is "online" for the phone.
    this.ring({ what: 'cast', presenter: true });
    return json({ ok: true, token, ttlMs: TOKEN_TTL_MS });
  }

  /** The presenter's token from the request, when it is a live one of this room. @param {Request} request */
  async tokenOf(request) {
    const raw = (request.headers.get('X-Cast-Token') || '').trim();
    if (!TOKEN_RE.test(raw)) return null;
    await this.settle();
    const room = await this.roomDoc();
    if (!room.code) return null;
    const hash = await hashOf(raw);
    const hit = room.tokens.find((x) => x.hash === hash && this.now() - x.at <= TOKEN_TTL_MS);
    if (hit) this.seen.set(hash, this.now());
    return hit ? hash : null;
  }

  /** Whether the request's token was passed to someone else (its page is told why, calmly). @param {Request} request */
  async wasPassed(request) {
    const raw = (request.headers.get('X-Cast-Token') || '').trim();
    if (!TOKEN_RE.test(raw)) return false;
    const room = await this.roomDoc();
    if (!room.code) return false;
    const hash = await hashOf(raw);
    return room.passed.some((x) => x.hash === hash && this.now() - (Number(x.at) || 0) <= TOKEN_TTL_MS);
  }

  /**
   * POST /v1/cast/pass {cancel?} (the presenter's "Pass the remote"): a one-time pass code,
   * good for CAST_PASS_TTL_MS; a new one replaces the last. `cancel` takes it back.
   * @param {string} who @param {any} body
   */
  async makePass(who, body) {
    if (body?.cancel === true) {
      const room = await this.roomDoc();
      if (room.pass?.by === who) await this.storage.put(ROOM_KEY, { ...room, pass: null });
      return json({ ok: true });
    }
    const r = this.rateOf(who);
    if (r.passes >= PASSES_PER_HOUR) return fail('That is a lot of passes this hour. Wait a while, then try again.', 429, { reason: 'too-many' });
    const first = await this.roomDoc();
    let code = newCode();
    while (code === first.code) code = newCode();
    const hash = await hashOf(`pass:${code}`);
    const t = this.now();
    // Read again after the hash: from here to the write, storage only.
    const room = await this.roomDoc();
    if (code === room.code || !room.tokens.some((x) => x.hash === who)) return fail('This page is no longer connected to the TV. Type the code on the TV again.', 401, { reason: 'token' });
    await this.storage.put(ROOM_KEY, { ...room, pass: { hash, at: t, by: who } });
    r.passes += 1;
    return json({ ok: true, code, ttlMs: CAST_PASS_TTL_MS, expiresAt: t + CAST_PASS_TTL_MS });
  }

  /** POST /v1/cast/leave {takeDown?} (the presenter): free the room; with takeDown, the TV back to its code. @param {string} who @param {any} body */
  async leave(who, body) {
    if (body?.takeDown === true) await this.engine.press('cast-presenter', { action: 'back' });
    // Their screen share's relay goes with them (turn.js revokes it); the TV keeps what is up.
    if (this.engine.rtc?.by === who) this.engine.onShareEnd(this.engine.rtc.id);
    const room = await this.roomDoc();
    // "Display code": the TV shows its code (hidden until asked, owner 2026-11-08).
    await this.storage.put(ROOM_KEY, { ...room, tokens: room.tokens.filter((x) => x.hash !== who), ...(room.pass?.by === who ? { pass: null } : {}), ...(body?.takeDown === true ? { revealAt: this.now() } : {}) });
    this.seen.delete(who);
    return json({ ok: true });
  }

  /** POST /v1/cast/reset (the lobby computer's tray "Show Cast code"): everything down, nobody connected, the same code. */
  async reset() {
    await this.clear();
    const room = await this.roomDoc();
    await this.storage.put(ROOM_KEY, { ...room, tokens: [], pass: null, passed: [], revealAt: this.now() });
    this.seen.clear();
    // The TV shows its code now, as the desk's reveal does (IP-20261111-07): on an idle
    // room clear() changed nothing on the stage, so nothing else rings.
    this.ring({ what: 'cast', rev: (await this.engine.stage()).rev });
    return json({ ok: true, code: room.code });
  }

  /**
   * POST /v1/cast/kick (the lobby computer's tray "Disconnect the presenter", owner
   * 2026-11-08: "an option that you can click on the desktop that lets you disconnect a
   * device"): whoever is connected is let go; what is on the TV stays.
   */
  async kick() {
    const room = await this.roomDoc();
    const had = room.tokens.length;
    await this.storage.put(ROOM_KEY, { ...room, tokens: [], pass: null, passed: [] });
    if (this.engine.rtc) this.engine.onShareEnd(this.engine.rtc.id);
    this.seen.clear();
    return json({ ok: true, disconnected: had > 0 });
  }

  /* ── The plan (KVBC Awana 12, owner 2026-11-29: "a plan with sections", every slide its own
     item; it was the line-up, owner 2026-11-11: "Load several things before the event (a
     video, the slides, a picture) and tap through them in order") ── */

  /**
   * The plan as the pages read it: PlanStore's data as is. It is already clean: load() runs
   * shared sanitizePlan (or planFromLineup), and every write puts a plan made from clean
   * sections (cleanPlanSections, cleanLineupEntries, or a filter of the stored ones), so the
   * 2 s state reads do not clean the whole plan again. Read only: never changed in place.
   */
  async planNow() {
    await this.plan.load();
    return this.plan.data;
  }

  /**
   * The plan as an older page's line-up (one release, KVBC Awana 12; CLAUDE.md "The plan": a
   * page from before 12.0 still reads it flat, Show now and Next work whatever the sections):
   * shared lineupFromPlan without cleaning the whole plan again first (planNow's is clean);
   * sanitizeLineup stops at the old list's CAST_LINEUP_MAX, so a big plan costs no more.
   * @param {any} plan
   */
  static oldLineup(plan) {
    return sanitizeLineup({ rev: plan.rev, savedAt: plan.savedAt, entries: planEntries(plan), on: plan.on, button: plan.button });
  }

  /** Every file the plan names (kept by makeRoom). */
  async planFiles() {
    return filesOf({ items: planEntries(await this.planNow()).map((e) => e.item) });
  }

  /**
   * The room's files were cleared (open, close, reset): the plan KEEPS everything that does not
   * name one (slides, YouTube, Facebook, text, Scripture, countdowns, the clock) and its
   * sections; entries of a room file (slides from a PDF, a picture, a video file) go with
   * them. `on` stays only when its entry does (`button` with it); nothing changed = no save.
   */
  async planWithoutRoomFiles() {
    await this.plan.load();
    // An invited presenter's things (castinvite.js) are not the room's: they stay.
    const kept = this.inviteFiles ? await this.inviteFiles() : new Set();
    // From here to the assignment: no await.
    const doc = this.plan.data;
    const sections = doc.sections.map((/** @type {any} */ s) => ({ ...s, entries: s.entries.filter((/** @type {any} */ e) => !e.item.file || kept.has(e.item.file)) }));
    if (planEntries({ sections }).length === planEntries(doc).length) return;
    const left = new Set(planEntries({ sections }).map((e) => e.id));
    const on = doc.on && left.has(doc.on) ? doc.on : null;
    this.plan.data = { rev: doc.rev + 1, savedAt: new Date(this.now()).toISOString(), sections, on, button: on ? doc.button : null };
    await this.plan.save();
  }

  /**
   * A deck was deleted (slides.js remove): its slides leave the plan, and a section that held
   * only them goes too (an empty plan keeps its one empty section), so Next never walks
   * through slides that are gone. `on` stays only when its entry does; nothing changed = no save.
   * @param {string} deckId
   */
  async planWithoutDeck(deckId) {
    await this.plan.load();
    // From here to the assignment: no await.
    const doc = this.plan.data;
    const ofDeck = (/** @type {any} */ e) => e.item.kind === 'slide' && e.item.deck === deckId;
    let sections = doc.sections
      .filter((/** @type {any} */ s) => !(s.entries.length && s.entries.every(ofDeck)))
      .map((/** @type {any} */ s) => ({ ...s, entries: s.entries.filter((/** @type {any} */ e) => !ofDeck(e)) }));
    if (!sections.length) sections = sanitizePlan(null).sections; // an empty plan's one section
    if (planEntries({ sections }).length === planEntries(doc).length && sections.length === doc.sections.length) return;
    const kept = new Set(planEntries({ sections }).map((e) => e.id));
    const on = doc.on && kept.has(doc.on) ? doc.on : null;
    this.plan.data = { rev: doc.rev + 1, savedAt: new Date(this.now()).toISOString(), sections, on, button: on ? doc.button : null };
    await this.plan.save();
  }

  /**
   * GET /v1/cast/state (the presenter): the engine's state plus the plan, so the page's 2 s
   * read carries it (no request of its own). `lineup` = the plan as one flat list, for a
   * phone page from before 12.0 (one release; Cast.oldLineup).
   */
  async state() {
    const body = await (await this.engine.remoteState()).json();
    const plan = await this.planNow();
    return json({ ...body, plan, lineup: Cast.oldLineup(plan) });
  }

  /** One more plan edit for this caller, or the 429 that says to wait. @param {string} who */
  planPace(who) {
    const taken = takeToken(this.lineupBuckets.get(who), this.now());
    this.lineupBuckets.delete(who);
    this.lineupBuckets.set(who, taken.bucket);
    while (this.lineupBuckets.size > 64) this.lineupBuckets.delete(/** @type {string} */ (this.lineupBuckets.keys().next().value));
    return taken.ok ? null : fail('Too many changes at once. Wait a moment.', 429, { retryAfterMs: taken.retryMs });
  }

  /** A refusal when a file an entry names is not a finished file of the room. @param {{ item: any }[]} entries */
  async planFilesMissing(entries) {
    for (const f of filesOf({ items: entries.map((e) => e.item) })) {
      const meta = await this.storage.get(`castmeta:${f}`);
      if (!meta?.done && !(this.inviteFile && await this.inviteFile(f))) return fail('A picture, video or PDF in it is still uploading, or was removed. Add it again.', 400, { reason: 'file-missing' });
    }
    return null;
  }

  /**
   * The plan with new sections, in the one synchronous step after the rev check: `on` (where
   * Next goes on from) follows its entry wherever it moved; when that entry was removed, the
   * nearest one before it (in the old order, across sections) that is still there takes its
   * place.
   * @param {any} doc the plan now @param {any[]} sections @param {number} t
   */
  planWith(doc, sections, t) {
    const ids = new Set(planEntries({ sections }).map((e) => e.id));
    let on = null;
    if (doc.on && ids.has(doc.on)) on = doc.on;
    else if (doc.on) {
      const old = planEntries(doc).map((/** @type {any} */ e) => e.id);
      for (let i = old.indexOf(doc.on) - 1; i >= 0 && !on; i -= 1) if (ids.has(old[i])) on = old[i];
    }
    return { rev: doc.rev + 1, savedAt: new Date(t).toISOString(), sections, on, button: on && on === doc.on ? doc.button : null };
  }

  /**
   * PUT /v1/cast/plan {baseRev, sections} (a presenter or the desk): the whole plan, in order
   * (an add, a move across sections, a fold, a rename or a new section is the page's new
   * plan). Every file an entry names must be a finished file of the room. The rev check and
   * the write are one synchronous step (an edit from an older copy is 409 `stale`, with the
   * plan as it is now). Nothing is rung: only the control pages read the plan, on their own
   * 2 s read.
   * @param {string} who @param {any} body
   */
  async putPlan(who, body) {
    const t = this.now();
    const slow = this.planPace(who);
    if (slow) return slow;
    const { sections, problem } = cleanPlanSections(body?.sections);
    if (problem === 'full') return fail(`The plan holds ${CAST_PLAN_ENTRIES_MAX} things in ${CAST_PLAN_SECTIONS_MAX} sections at most. Remove some first.`, 400, { reason: 'full', sections: CAST_PLAN_SECTIONS_MAX, entries: CAST_PLAN_ENTRIES_MAX, chars: CAST_PLAN_CHARS_MAX });
    // Crossway keeps ESV text short (https://api.esv.org/#copyright): ESV_SAVED_VERSES_MAX in the plan.
    if (problem === 'esv') return fail(`The plan can keep ${ESV_SAVED_VERSES_MAX} ESV verses at most (Crossway's limit). Remove an ESV passage, or use the KJV.`, 400, { reason: 'esv' });
    if (problem || !Number.isInteger(body?.baseRev)) return fail('That plan could not be read. Reload the page and try again.', 400, { reason: 'entry' });
    const missing = await this.planFilesMissing(planEntries({ sections }));
    if (missing) return missing;
    await this.plan.load();
    // From here to the assignment: no await (the check and the write are one step).
    const doc = this.plan.data;
    if (body.baseRev !== doc.rev) return fail('The plan was just changed somewhere else. It has been reloaded.', 409, { reason: 'stale', plan: sanitizePlan(doc) });
    this.plan.data = this.planWith(doc, sections, t);
    await this.plan.save();
    return json({ ok: true, plan: sanitizePlan(this.plan.data) });
  }

  /**
   * PUT /v1/cast/lineup {baseRev, entries} (a page from before 12.0, for one release): the
   * old whole-list edit, mapped onto the plan's FIRST section, taken only while the plan is
   * one section the old list could show whole (CAST_LINEUP_MAX); otherwise 409 `plan` (with
   * no list, so the old page says why and does not try again). The rev is the plan's.
   * @param {string} who @param {any} body
   */
  async putLineup(who, body) {
    const t = this.now();
    const slow = this.planPace(who);
    if (slow) return slow;
    const { entries, problem } = cleanLineupEntries(body?.entries);
    if (problem === 'full') return fail(`The line-up holds ${CAST_LINEUP_MAX} things at most. Remove one first.`, 400, { reason: 'full', max: CAST_LINEUP_MAX, chars: CAST_LINEUP_CHARS_MAX });
    if (problem === 'esv') return fail(`The line-up can keep ${ESV_SAVED_VERSES_MAX} ESV verses at most (Crossway's limit). Remove an ESV passage, or use the KJV.`, 400, { reason: 'esv' });
    if (problem || !Number.isInteger(body?.baseRev)) return fail('That line-up could not be read. Reload the page and try again.', 400, { reason: 'entry' });
    const missing = await this.planFilesMissing(entries);
    if (missing) return missing;
    await this.plan.load();
    // From here to the assignment: no await.
    const doc = this.plan.data;
    if (doc.sections.length > 1 || doc.sections[0].entries.length > CAST_LINEUP_MAX) return fail('The line-up is now the plan, with sections. Reload this page to change it.', 409, { reason: 'plan' });
    if (body.baseRev !== doc.rev) return fail('The line-up was just changed somewhere else. It has been reloaded.', 409, { reason: 'stale', lineup: lineupFromPlan(doc) });
    this.plan.data = this.planWith(doc, [{ ...doc.sections[0], entries }], t);
    await this.plan.save();
    return json({ ok: true, lineup: lineupFromPlan(this.plan.data) });
  }

  /**
   * One plan entry up as an ORDINARY item press (the press bucket, Black and Back exactly as
   * for any item; a countdown counts from now). `{next: true}` = the entry after the one shown
   * last (the first when none), walking EVERY section in order, folded ones too; past the last:
   * 409 `end`. `{prev: true}` = the one before it; before the first: 409 `start`. `{id}` = that
   * entry, with `page` (slides only, owner 2026-11-29) putting a deck up at that slide, held
   * inside the entry's range. Which entry is claimed in one synchronous step, so two quick
   * Nexts put up two entries, never one twice; a press that is refused hands the mark back.
   * @param {string} who @param {any} body @param {(plan: any) => Record<string, any>} view what the answer carries
   */
  async showEntry(who, body, view) {
    await this.plan.load();
    const doc = this.plan.data;
    // The TV's Next (`after`): only while the entry that ended is still the plan's one up,
    // checked in the same synchronous step as the claim, so a late or repeated end never skips twice.
    if (body?.after !== undefined && (!doc.button || doc.button !== body.after)) return fail('That is no longer up.', 409, { reason: 'moved' });
    // A Cast slide's builds first (KVBC Awana 12.1): Next reveals the slide's next step and
    // Back hides its last, before the plan moves at all (the plan stays as it is).
    if (body?.next === true || body?.prev === true) {
      const up = (await this.engine.stage()).show;
      const builds = up?.button?.kind === 'slide' ? up.builds || 0 : 0;
      const build = up?.build || 0;
      if ((body.next === true && build < builds) || (body.prev === true && build > 0)) {
        const res = await this.engine.press(who, { action: 'build', data: { step: body.next === true ? 1 : -1 } });
        if (!res.ok) return res;
        const out = await res.json();
        return json({ ...out, ...view(sanitizePlan(this.plan.data)) });
      }
    }
    const entries = planEntries(doc);
    const onAt = doc.on ? entries.findIndex((/** @type {any} */ e) => e.id === doc.on) : -1;
    let at;
    if (body?.next === true) {
      at = onAt + 1;
      if (at >= entries.length) return fail(entries.length ? 'That was the last thing in the plan.' : 'The plan is empty.', 409, { reason: entries.length ? 'end' : 'empty' });
    } else if (body?.prev === true) {
      at = onAt - 1;
      if (onAt < 0 || at < 0) return fail(entries.length ? 'That was the first thing in the plan.' : 'The plan is empty.', 409, { reason: entries.length ? 'start' : 'empty' });
    } else {
      at = typeof body?.id === 'string' ? entries.findIndex((/** @type {any} */ e) => e.id === body.id) : -1;
      if (at < 0) return fail('That is no longer in the plan. It has been reloaded.', 404, { reason: 'no-entry', ...view(sanitizePlan(doc)) });
    }
    const entry = entries[at];
    const before = { on: doc.on || null, button: doc.button || null };
    this.plan.data = { ...doc, on: entry.id, button: null };
    // `page` with `id` (owner 2026-11-29): a deck goes up at the slide its strip was clicked
    // on; the engine holds it to the entry's range.
    const page = typeof body?.id === 'string' && Number.isInteger(body?.page) ? { page: body.page } : {};
    // 12.1: the entry's section rides along (background music keeps playing inside it), and
    // Back into a slide shows it whole (as PowerPoint does).
    const section = planSectionOf(doc, entry.id);
    const more = { ...(section ? { section } : {}), ...(body?.prev === true && entry.item.kind === 'slide' ? { builtAll: true } : {}) };
    const res = await this.engine.press(who, { action: 'item', data: { item: { ...entry.item, id: entry.id }, ...page, ...more } });
    const out = await res.clone().json();
    const cur = this.plan.data;
    if (!res.ok) {
      if (cur.on === entry.id && !cur.button) this.plan.data = { ...cur, ...before };
      return res;
    }
    if (cur.on === entry.id) this.plan.data = { ...cur, button: out.button || null };
    await this.plan.save();
    return json({ ...out, ...view(sanitizePlan(this.plan.data)) });
  }

  /** POST /v1/cast/plan/show {id, page?} | {next: true} | {prev: true} (a presenter or the desk): answers `plan`. @param {string} who @param {any} body */
  planShow(who, body) {
    return this.showEntry(who, body, (plan) => ({ plan }));
  }

  /**
   * POST /v1/cast/screen/next {button} (the TV, its session; KVBC Awana 12): a slide's video
   * set to `onEnd: 'next'` ended, so the next plan entry goes up exactly as plan/show
   * {next: true} does, but ONLY while `button` (the stage button of the slide whose video
   * ended) is still what is up and is the plan's own: 409 `moved` otherwise (someone moved
   * on, took it down, or put something else up), so a late or repeated end never skips twice.
   * @param {any} body
   */
  async screenNext(body) {
    const button = typeof body?.button === 'string' && /^b[a-z0-9]{6,20}$/.test(body.button) ? body.button : '';
    if (!button) return fail('That is not a button.', 400, { reason: 'button' });
    const stage = await this.engine.stage();
    if (stage.show?.button?.id !== button) return fail('That is no longer up.', 409, { reason: 'moved' });
    return this.showEntry('cast-screen', { next: true, after: button }, () => ({}));
  }

  /** POST /v1/cast/lineup/show {id, page?} | {next: true} (a page from before 12.0): answers `lineup`, the flat list. @param {string} who @param {any} body */
  lineupShow(who, body) {
    return this.showEntry(who, body?.next === true ? { next: true } : { id: body?.id, page: body?.page }, (plan) => ({ lineup: lineupFromPlan(plan) }));
  }

  /**
   * POST /v1/cast/pointer {x, y, on} (a presenter or the desk): the slides' pointer, rung
   * straight on to the TV (never stored). Only while slides are up and the TV is not black.
   * @param {string} who @param {any} body
   */
  async pointer(who, body) {
    const p = sanitizePointer(body);
    if (!p) return fail('That is not a place on the slide.', 400, { reason: 'pointer' });
    const t = this.now();
    let r = this.pointers.get(who);
    if (!r || t - r.since >= 60 * 1000) {
      r = { since: t, n: 0 };
      this.pointers.delete(who);
      this.pointers.set(who, r);
      while (this.pointers.size > 64) this.pointers.delete(/** @type {string} */ (this.pointers.keys().next().value));
    }
    if (r.n >= CAST_POINTER_PER_MIN) return fail('The pointer rests for a moment. Lift your finger and try again shortly.', 429, { reason: 'too-many', retryAfterMs: 60 * 1000 - (t - r.since) });
    const stage = await this.engine.stage();
    const shown = stage.show?.button;
    // Slides: a PDF's pages, or a Cast slide (KVBC Awana 12, drawn by the TV itself).
    if (!shown || (shown.kind !== 'pdf' && shown.kind !== 'slide') || stage.black) return fail('The pointer works while slides are on the TV.', 409, { reason: 'not-slides' });
    r.n += 1;
    this.ring({ what: 'cast', pointer: { ...p, button: shown.id } });
    return json({ ok: true });
  }

  /**
   * GET /v1/cast/youtube?q= (the presenter): YouTube's videos for the words. `family` = the
   * family calendar's route, counted on its own (the answers are shared: same words, same videos).
   * @param {string | null} q @param {'cast' | 'family'} [who]
   */
  async youtube(q, who = 'cast') {
    const key = String(this.env()?.YOUTUBE_API_KEY || '');
    if (!key) return fail('YouTube search is not set up yet. Paste a link instead.', 503, { reason: 'not-configured' });
    const words = String(q || '').replace(/\s+/g, ' ').trim().slice(0, 100);
    if (!words) return fail('Type something to search for.', 400, { reason: 'empty' });
    const t = this.now();
    const cacheKey = words.toLowerCase();
    const hit = this.searchCache.get(cacheKey);
    if (hit && t - hit.at <= YOUTUBE_CACHE_MS) return json(hit.body);
    const family = who === 'family';
    const count = family ? this.familySearches : this.searches;
    if (t - count.since > 60 * 60 * 1000) { count.n = 0; count.since = t; }
    if (count.n >= (family ? FAMILY_YOUTUBE_PER_HOUR : YOUTUBE_PER_HOUR)) return fail('That is a lot of searches this hour. Paste a link instead.', 429, { reason: 'too-many' });
    count.n += 1;
    const api = 'https://www.googleapis.com/youtube/v3';
    const get = async (/** @type {string} */ url) => {
      const res = await this.fetchFn(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
      return res.ok ? res.json() : Promise.reject(res.status);
    };
    let found;
    try {
      found = await get(`${api}/search?part=snippet&type=video&videoEmbeddable=true&safeSearch=strict&maxResults=${YOUTUBE_RESULTS}&q=${encodeURIComponent(words)}&key=${encodeURIComponent(key)}`);
    } catch (status) {
      return fail(status === 403 ? 'YouTube search is resting for today (its free daily limit). Paste a link instead.' : 'YouTube did not answer. Try again, or paste a link.', 502, { reason: 'youtube', status: Number(status) || 0 });
    }
    const items = (Array.isArray(found?.items) ? found.items : [])
      .map((/** @type {any} */ i) => ({ id: String(i?.id?.videoId || ''), title: String(i?.snippet?.title || ''), channel: String(i?.snippet?.channelTitle || '') }))
      .filter((v) => /^[A-Za-z0-9_-]{11}$/.test(v.id));
    // Lengths (1 unit for all of them); a failure here just leaves them out.
    let lengths = new Map();
    if (items.length) {
      try {
        const d = await get(`${api}/videos?part=contentDetails&id=${items.map((v) => v.id).join(',')}&key=${encodeURIComponent(key)}`);
        lengths = new Map((d?.items || []).map((/** @type {any} */ v) => [v.id, isoSeconds(v?.contentDetails?.duration)]));
      } catch { /* no lengths */ }
    }
    const results = items.map((v) => ({
      youtube: v.id,
      title: decodeEntities(v.title).slice(0, 120),
      channel: decodeEntities(v.channel).slice(0, 80),
      seconds: lengths.get(v.id) || 0,
    }));
    const body = { ok: true, results };
    this.searchCache.set(cacheKey, { at: t, body });
    if (this.searchCache.size > 100) this.searchCache.delete(this.searchCache.keys().next().value);
    return json(body);
  }

  /**
   * GET /v1/cast/desk/state (the desk, signed in): what a presenter's state says, plus the
   * code (always: the TV's "hidden until asked" does not apply to the desk) and whether a
   * presenter is connected now.
   */
  async deskState() {
    const room = await this.roomDoc();
    const body = await (await this.engine.remoteState()).json();
    const presenter = this.presenterLive(room, this.now());
    const plan = await this.planNow();
    // Invited presenters whose things are ready tonight (castinvite.js): "Ready: Mark Jones".
    const ready = this.readyTonight ? await this.readyTonight() : [];
    return json({ ...body, code: room.code, presenter, house: sanitizeHouse(await this.houseDoc()), plan, lineup: Cast.oldLineup(plan), ...(ready.length ? { ready } : {}) });
  }

  /**
   * Whether a presenter holds the room now: a token still good and used within
   * PRESENTER_IDLE_MS. ONE rule for the desk's state and the TV's read.
   * @param {{ tokens: { hash: string, at: number }[] }} room @param {number} t
   */
  presenterLive(room, t) {
    return room.tokens.some((x) => t - x.at <= TOKEN_TTL_MS && t - (this.seen.get(x.hash) ?? x.at) <= PRESENTER_IDLE_MS);
  }

  /** The house slide: its line, and when it was saved. @returns {Promise<{ line: string, savedAt: string | null }>} */
  async houseDoc() {
    const d = await this.storage.get(HOUSE_KEY);
    return { ...sanitizeHouse(d), savedAt: typeof d?.savedAt === 'string' ? d.savedAt : null };
  }

  /** GET /v1/cast/desk/house (the desk): the house slide's line. */
  async house() {
    return json({ ok: true, house: await this.houseDoc() });
  }

  /**
   * PUT /v1/cast/desk/house {line} (the desk's "House slide line"): one line, cleaned and
   * cut to CAST_HOUSE_LINE_MAX; '' = the logo alone. One write, the last one wins; the TV
   * is rung so it shows the new line at once.
   * @param {any} body
   */
  async putHouse(body) {
    if (typeof body?.line !== 'string') return fail('Send the line to show (empty for the logo alone).', 400, { reason: 'line' });
    const house = { ...sanitizeHouse(body), savedAt: new Date(this.now()).toISOString() };
    await this.storage.put(HOUSE_KEY, house);
    this.ring({ what: 'cast', rev: (await this.engine.stage()).rev, house: true });
    return json({ ok: true, house });
  }

  /** POST /v1/cast/desk/reveal (the desk's "Show the code on the TV"): the TV shows its code; nobody is let go. */
  async deskReveal() {
    const room = await this.roomDoc();
    await this.storage.put(ROOM_KEY, { ...room, revealAt: this.now() });
    // A TV that is black with nothing up would hide the code that was just asked for: the
    // black goes (saveStage rings). Black over something stays, as that thing does.
    const stage = await this.engine.stage();
    if (stage.black && !stage.show) { await this.engine.saveStage({ ...stage, black: false }); return json({ ok: true }); }
    this.ring({ what: 'cast', rev: stage.rev });
    return json({ ok: true });
  }

  /**
   * GET /v1/cast/screen (the Cast screen): its code, the stage and the house slide's line (no
   * second request), and whether a presenter is connected (owner 2026-11-26, the request
   * budget: the TV reads every 30 s only while someone presents or something is up, every
   * 2 minutes otherwise; a join rings it so it reads at once).
   */
  async screen() {
    await this.settle();
    await this.sawTv();
    const room = await this.roomDoc();
    const res = await this.engine.readStage(true);
    const body = await res.json();
    return json({ ...body, code: room.code, revealAt: room.revealAt, touchedAt: this.pressAt, presenter: this.presenterLive(room, this.now()), house: sanitizeHouse(await this.houseDoc()) });
  }

  /* ── PowerPoint into slides ── */

  /** Ready to convert: the print tool's dispatch token and the job's machine token are set. */
  convertReady() {
    const p = this.prints();
    return Boolean(p && p.configured() && p.machineToken('cast'));
  }

  /** A conversion's record (deleted when past its time). @param {string} id */
  async convertDoc(id) {
    if (!CONV_ID_RE.test(id || '')) return null;
    const conv = await this.storage.get(CONV_PREFIX + id);
    if (conv && this.now() - (conv.at || 0) > CONVERT_TTL_MS) { await this.dropConvert(conv, true); return null; }
    return conv || null;
  }

  /** Delete a conversion's ciphertext (and, with all, its record). @param {any} conv @param {boolean} [all] */
  async dropConvert(conv, all) {
    for (let n = 0; n < (conv.parts || 0); n += 1) await this.storage.delete(`${CONV_PART_PREFIX}${conv.id}:${n}`);
    // Notes not yet moved beside a file: kept only while the job may still send its PDF.
    if (all || conv.status !== 'converting') {
      // A lobby computer's key goes with it too (done, failed, gone).
      this.convertKeys.delete(conv.id);
      await this.storage.delete(CONV_NOTES_PREFIX + conv.id);
    }
    if (all) await this.storage.delete(CONV_PREFIX + conv.id);
    else await this.storage.put(CONV_PREFIX + conv.id, { ...conv, parts: 0 });
  }

  /**
   * POST /v1/cast/convert {bytes, name}: start sending a scrambled PowerPoint. `opts.invite` =
   * an invited presenter's (castinvite.js, which checked its own caps): kept on the record, its
   * PDF becomes the invite's file, never the room's, and the room's allowance is not touched.
   * @param {any} body @param {string} [who] @param {{ invite?: string }} [opts]
   */
  async convertStart(body, who = '', opts = {}) {
    if (!this.convertReady()) return fail('PowerPoint is not set up here yet. Save it as a PDF and send that instead.', 503, { reason: 'not-configured' });
    const bytes = Number(body?.bytes);
    if (!Number.isInteger(bytes) || bytes < 29) return fail('That file is empty.', 400, { reason: 'empty' });
    if (bytes > CONVERT_MAX_CT) return fail('That PowerPoint is too big (40 MB at most). Save it as a PDF, or share your screen.', 413, { reason: 'too-big' });
    const rate = this.rateOf(who);
    if (rate.converts >= CAST_CONVERTS_PER_HOUR) return fail('That is a lot of PowerPoints this hour. Save it as a PDF and send that instead.', 429, { reason: 'too-many' });
    if (!opts.invite && bytes > this.roomBytesLeft()) return fail('That is a lot sent to the TV this hour. Wait a while, or share your screen instead.', 429, { reason: 'too-many' });
    // The slides come back as a file of the room (20 MB at most): room for it first.
    if (!opts.invite && !(await this.makeRoom(CLASSROOM_FILE_MAX_BYTES))) return fail('The TV is holding as much as it can. Take down what is up, then try again.', 413, { reason: 'room-full' });
    const t = this.now();
    let pending = 0;
    for (const [, c] of await this.storage.list({ prefix: CONV_PREFIX })) {
      if (!c?.id) continue;
      if (t - (c.at || 0) > CONVERT_TTL_MS) { await this.dropConvert(c, true); continue; }
      if (c.status === 'uploading' || c.status === 'converting') pending += 1;
    }
    if (pending >= CONVERT_PENDING_MAX) return fail('Other slides are being made right now. Try again in a minute.', 429, { reason: 'busy' });
    const id = newId('c', 16);
    const parts = Math.ceil(bytes / CONVERT_PART_BYTES);
    const name = String(body?.name || '').replace(/\.(pptx?|odp)$/i, '').replace(/\s+/g, ' ').trim().slice(0, 80);
    await this.storage.put(CONV_PREFIX + id, { id, parts, bytes, next: 0, name, status: 'uploading', at: t, ...(opts.invite ? { invite: opts.invite } : {}) });
    rate.converts += 1;
    if (!opts.invite) this.roomBytes.n += bytes;
    return json({ ok: true, id, parts, partBytes: CONVERT_PART_BYTES });
  }

  /** PUT /v1/cast/convert/:id/:n, one part of the ciphertext. @param {string} id @param {string} n @param {Request} request */
  async convertPart(id, n, request) {
    const conv = await this.convertDoc(id);
    const i = Number(n);
    if (!conv || conv.status !== 'uploading') return fail('There is no upload by that name.', 404, { reason: 'no-upload' });
    if (!Number.isInteger(i) || i < 0 || i >= conv.parts || i > conv.next || i < conv.next - 1) return fail('That part is out of order.', 409, { reason: 'order', next: conv.next });
    const buf = new Uint8Array(await request.arrayBuffer());
    const want = i === conv.parts - 1 ? conv.bytes - i * CONVERT_PART_BYTES : CONVERT_PART_BYTES;
    if (buf.length !== want) return fail('That part is the wrong size.', 400, { reason: 'size' });
    await this.storage.put(`${CONV_PART_PREFIX}${id}:${i}`, buf);
    if (i === conv.next) await this.storage.put(CONV_PREFIX + id, { ...conv, next: i + 1 });
    return json({ ok: true, next: Math.max(conv.next, i + 1) });
  }

  /**
   * POST /v1/cast/convert/:id/start {key}: every part is here; start making the slides. A
   * phone's PowerPoint (not the desk's), in a room whose lobby computer can make slides
   * (localSlides) and whose TV is online, goes to the lobby computer first: marked `local`,
   * the key kept in memory only, the TV rung `changed {what: 'cast', convert: id}`, no GitHub
   * job. Anything else starts the GitHub job, as before.
   * @param {string} id @param {any} body @param {string} [who]
   */
  async convertGo(id, body, who = '') {
    const conv = await this.convertDoc(id);
    if (!conv) return fail('There is no upload by that name.', 404, { reason: 'no-upload' });
    if (conv.status !== 'uploading') return json({ ok: true, status: conv.status });
    if (conv.next !== conv.parts) return fail('Part of the file did not arrive. Try again.', 400, { reason: 'parts', next: conv.next });
    const key = String(body?.key || '');
    if (!KEY_RE.test(key)) return fail('That is not a key.', 400, { reason: 'bad-key' });
    const t = this.now();
    if (t - this.converts.since > 60 * 60 * 1000) this.converts = { n: 0, since: t };
    if (this.converts.n >= CONVERT_PER_HOUR) return fail('That is a lot of PowerPoints this hour. Save it as a PDF and send that instead.', 429, { reason: 'too-many' });
    // On the lobby computer (owner 2026-11-29). The desk never: it already tried its own computer.
    if (who !== DESK && (await this.roomDoc()).localSlides && this.engine.screenOnline()) {
      await this.storage.put(CONV_PREFIX + id, { ...conv, status: 'converting', startedAt: t, local: true });
      this.convertKeys.set(id, key);
      this.converts.n += 1;
      this.ring({ what: 'cast', convert: id });
      // Where it is being made, at once, for the presenter's progress card (owner 2026-11-29).
      return json({ ok: true, status: 'converting', where: 'lobby' });
    }
    const p = this.prints();
    if (!this.convertReady()) return fail('PowerPoint is not set up here yet. Save it as a PDF and send that instead.', 503, { reason: 'not-configured' });
    // Marked BEFORE the dispatch: a second tap never starts a second job.
    await this.storage.put(CONV_PREFIX + id, { ...conv, status: 'converting', startedAt: t });
    const r = await p.dispatch(CONVERT_WORKFLOW, { job: `${id}.${key}` });
    if (!r.ok) {
      await this.storage.put(CONV_PREFIX + id, { ...conv });
      return fail('GitHub did not start making the slides. Try again in a minute, or save it as a PDF.', 502, { reason: 'dispatch', status: r.status });
    }
    this.converts.n += 1;
    return json({ ok: true, status: 'converting', where: 'cloud' });
  }

  /**
   * A conversion the lobby computer did not make goes to the cloud job instead: needs the
   * dispatch set up and the key still in memory. Marked (local false, fallback) BEFORE the
   * dispatch, so the lobby's job read is refused from then on; a PDF from either side is
   * taken, the first one wins. No key (the Durable Object restarted), not set up, or the
   * dispatch refused: failed `convert` (the phone already words that).
   * @param {any} conv
   */
  async fallbackToCloud(conv) {
    const id = conv.id;
    if (this.fallingBack.has(id)) return;
    this.fallingBack.add(id);
    try {
      const key = this.convertKeys.get(id);
      this.convertKeys.delete(id);
      const p = this.prints();
      let ok = false;
      if (key && this.convertReady()) {
        await this.storage.put(CONV_PREFIX + id, { ...conv, local: false, fallback: true, startedAt: this.now() });
        ok = Boolean((await p.dispatch(CONVERT_WORKFLOW, { job: `${id}.${key}` }))?.ok);
      }
      if (!ok) {
        // Read again: a PDF that came in while GitHub was asked is kept.
        const now = await this.storage.get(CONV_PREFIX + id);
        if (now?.status === 'converting') await this.dropConvert({ ...now, status: 'failed', error: 'convert' });
      }
    } finally {
      this.fallingBack.delete(id);
    }
  }

  /** GET /v1/cast/convert/:id (the presenter): where it is. @param {string} id */
  async convertStatus(id) {
    let conv = await this.convertDoc(id);
    if (!conv) return fail('There is no upload by that name.', 404, { reason: 'no-upload' });
    // On the lobby computer: the phone's own 3 s poll is the clock (no alarm, no new timer).
    if (conv.local && conv.status === 'converting') {
      const since = this.now() - (Number(conv.startedAt) || 0);
      if ((!conv.claimedAt && since > LOCAL_CLAIM_MS) || since > LOCAL_DEADLINE_MS) {
        await this.fallbackToCloud(conv);
        conv = (await this.convertDoc(id)) || conv;
      }
    }
    // Where the slides are being made, so the phone can say so (owner 2026-11-29: clear progress).
    const where = conv.status !== 'converting' ? {} : conv.local ? { where: 'lobby' } : { where: 'cloud', ...(conv.fallback ? { fallback: true } : {}) };
    return json({ ok: true, status: conv.status, ...where, ...(conv.file ? { file: conv.file } : {}), ...(conv.file ? { notes: conv.notes === true } : {}), ...(conv.error ? { error: conv.error } : {}) });
  }

  /** GET /v1/cast/convert/:id/job (the job, machine token): the ciphertext's bytes. @param {string} id */
  async convertJob(id) {
    const conv = await this.convertDoc(id);
    if (!conv || conv.status !== 'converting' || !conv.parts) return fail('There is no upload by that name.', 404, { reason: 'no-upload' });
    return this.ciphertext(conv);
  }

  /**
   * GET /v1/cast/screen/convert/:id/job (the lobby computer, its own sign-in): a phone's
   * PowerPoint to make into slides here. Only while it is the lobby's (local, converting) and
   * the key is still in memory: claimed (claimedAt, stored), then the ciphertext's bytes as the
   * job gets them, with the key in the header X-Convert-Key. Handed to the cloud: 404.
   * @param {string} id
   */
  async screenConvertJob(id) {
    const conv = await this.convertDoc(id);
    const key = conv ? this.convertKeys.get(conv.id) : undefined;
    if (!conv || !conv.local || conv.status !== 'converting' || !conv.parts || !key) return fail('There is no upload by that name.', 404, { reason: 'no-upload' });
    await this.storage.put(CONV_PREFIX + id, { ...conv, claimedAt: this.now() });
    return this.ciphertext(conv, { 'X-Convert-Key': key });
  }

  /**
   * Whether the lobby computer may send this conversion's notes and PDF: its own while it
   * converts, or one it lost to the cloud (whichever PDF arrives first wins).
   * @param {string} id
   */
  async lobbyMay(id) {
    const conv = await this.convertDoc(id);
    return Boolean(conv && conv.status === 'converting' && (conv.local || conv.fallback));
  }

  /** POST /v1/cast/screen/convert/:id/failed {reason} (the lobby computer): the cloud job takes it, never a failure. @param {string} id */
  async screenConvertFailed(id) {
    const conv = await this.convertDoc(id);
    if (conv && conv.local && conv.status === 'converting') await this.fallbackToCloud(conv);
    return json({ ok: true });
  }

  /** The ciphertext's bytes, streamed part by part. @param {any} conv @param {Record<string, string>} [headers] */
  ciphertext(conv, headers = {}) {
    const storage = this.storage;
    let n = 0;
    const body = new ReadableStream({
      async pull(controller) {
        if (n >= conv.parts) { controller.close(); return; }
        const part = await storage.get(`${CONV_PART_PREFIX}${conv.id}:${n}`);
        n += 1;
        if (!part) { controller.error(new Error('missing part')); return; }
        controller.enqueue(new Uint8Array(part));
      },
    });
    return new Response(body, { headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(conv.bytes), 'Cache-Control': 'no-store', ...headers } });
  }

  /** PUT /v1/cast/convert/:id/result (the job): the PDF, kept as a file of the room. @param {string} id @param {Request} request */
  async convertResult(id, request) {
    const conv = await this.convertDoc(id);
    if (!conv || conv.status !== 'converting') return fail('There is no upload by that name.', 404, { reason: 'no-upload' });
    const bytes = new Uint8Array(await request.arrayBuffer());
    // The body took a while: a result from the other side (the lobby's, the cloud's) may have
    // landed meanwhile. Look again, and claim the conversion (no await between the look and
    // the claim), so only the first result is stored.
    const now = await this.convertDoc(id);
    if (!now || now.status !== 'converting' || this.resulting.has(id)) return fail('There is no upload by that name.', 404, { reason: 'no-upload' });
    this.resulting.add(id);
    try {
      return await this.convertResultOf(id, now, bytes);
    } finally {
      this.resulting.delete(id);
    }
  }

  /** The first result of a conversion, claimed by `convertResult`. @param {string} id @param {any} conv @param {Uint8Array} bytes */
  async convertResultOf(id, conv, bytes) {
    // An invited presenter's PowerPoint: the PDF is the invite's file (castinvite.js), not the room's.
    const file = conv.invite
      ? (this.inviteResult ? await this.inviteResult(conv.invite, bytes, conv.name || 'Slides') : null)
      : await this.engine.storeBytes(bytes, conv.name || 'Slides');
    if (!file || file.kind !== 'pdf') {
      await this.dropConvert({ ...conv, status: 'failed', error: bytes.length > 20 * 1024 * 1024 ? 'too-big' : 'convert' });
      return fail('That is not a PDF of 20 MB at most.', 400, { reason: 'type' });
    }
    // The speaker notes (sent first, sealed) move beside the slides' file.
    const notes = await this.storage.get(CONV_NOTES_PREFIX + id);
    if (notes) {
      await this.storage.put(NOTES_PREFIX + file.id, notes);
      await this.storage.delete(CONV_NOTES_PREFIX + id);
    }
    await this.dropConvert({ ...conv, status: 'done', file, notes: Boolean(notes) });
    return json({ ok: true, id: file.id });
  }

  /**
   * PUT /v1/cast/convert/:id/notes (the job): the speaker notes, sealed with the job's key
   * (12-byte IV + AES-256-GCM; the Worker cannot open them). Before the PDF only.
   * @param {string} id @param {Request} request
   */
  async convertNotes(id, request) {
    const conv = await this.convertDoc(id);
    if (!conv || conv.status !== 'converting') return fail('There is no upload by that name.', 404, { reason: 'no-upload' });
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.length < 29) return fail('Those notes are empty.', 400, { reason: 'empty' });
    if (bytes.length > CAST_NOTES_MAX_BYTES) return fail('Those notes are too long.', 413, { reason: 'too-big' });
    await this.storage.put(CONV_NOTES_PREFIX + id, bytes);
    return json({ ok: true });
  }

  /** GET /v1/cast/files/:id/notes (a presenter): the slides' sealed speaker notes. @param {string} id */
  async fileNotes(id) {
    if (!/^f[a-z0-9]{12,24}$/.test(id || '')) return fail('No notes came with these slides.', 404, { reason: 'no-notes' });
    const notes = await this.storage.get(NOTES_PREFIX + id);
    if (!notes) return fail('No notes came with these slides.', 404, { reason: 'no-notes' });
    return new Response(new Uint8Array(notes), { headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' } });
  }

  /** POST /v1/cast/convert/:id/failed {reason} (the job). @param {string} id @param {any} body */
  async convertFailed(id, body) {
    const conv = await this.convertDoc(id);
    if (!conv) return json({ ok: true });
    const error = CONVERT_FAILS.includes(body?.reason) ? body.reason : 'convert';
    if (conv.status !== 'done') await this.dropConvert({ ...conv, status: 'failed', error });
    return json({ ok: true });
  }
}

/**
 * A presenter route's guard: refused without a live token of the room, else `fn(ctx, who)`
 * (who = the token's hash). Used by mountCast and by Cast slides' read routes (slides.js).
 * @param {any} core @returns {(fn: (ctx: any, who: string) => Promise<Response>) => (ctx: any) => Promise<Response>}
 */
export function presenterGuard(core) {
  const c = () => /** @type {Cast} */ (core.cast);
  return (fn) => async (ctx) => {
    const who = await c().tokenOf(ctx.request);
    // Passed to someone else (Pass the remote): said calmly, never as an error.
    if (!who && await c().wasPassed(ctx.request)) return fail('You passed the remote. To present again, ask for it back, or type the code on the TV once they disconnect.', 401, { reason: 'passed' });
    if (!who) return fail('This page is no longer connected to the TV. Type the code on the TV again.', 401, { reason: 'token' });
    return fn(ctx, who);
  };
}

/**
 * The routes (src/routes.md 10.18). The Cast screen signs in like every screen
 * (session); a presenter carries the token from /v1/cast/join (X-Cast-Token) on
 * public routes, checked here before anything runs.
 * @param {import('./registry.js').Registry} registry
 * @param {any} core
 */
export function mountCast(registry, core) {
  const c = () => /** @type {Cast} */ (core.cast);
  /** A presenter route: refused without a live token. */
  const presenter = presenterGuard(core);
  // The Cast screen (signed in).
  registry.add('POST', '/v1/cast/open', 'session', async ({ body }) => c().open(await body()));
  registry.add('POST', '/v1/cast/close', 'session', async ({ body }) => c().close(await body()));
  registry.add('GET', '/v1/cast/screen', 'session', async () => c().screen());
  registry.add('GET', '/v1/cast/screen/files/:id', 'session', async ({ params }) => c().readFile(params.id));
  registry.add('POST', '/v1/cast/screen/now', 'session', async ({ body }) => c().engine.putNow(await body()));
  registry.add('GET', '/v1/cast/screen/signal', 'session', async () => c().engine.readSignal('offer', null));
  registry.add('POST', '/v1/cast/screen/signal', 'session', async ({ body }) => c().engine.putSignal(await body()));
  // A video that ended: the screen takes it down itself (only Back: never another press).
  registry.add('POST', '/v1/cast/screen/back', 'session', async () => c().engine.press('cast-screen', { action: 'back' }));
  // A slide's video set to go on when it ends (KVBC Awana 12): the plan's next entry, only while that slide is still up.
  registry.add('POST', '/v1/cast/screen/next', 'session', async ({ body }) => c().screenNext(await body()));
  // A phone's PowerPoint made into slides on the lobby computer (owner 2026-11-29): the job's
  // routes with the computer's own sign-in. Its failure hands the PowerPoint to the cloud job.
  const lobby = (/** @type {(ctx: any) => Promise<Response>} */ fn) => async (/** @type {any} */ ctx) => {
    if (!(await c().lobbyMay(ctx.params.id))) return fail('There is no upload by that name.', 404, { reason: 'no-upload' });
    return fn(ctx);
  };
  registry.add('GET', '/v1/cast/screen/convert/:id/job', 'session', async ({ params }) => c().screenConvertJob(params.id));
  registry.add('PUT', '/v1/cast/screen/convert/:id/notes', 'session', lobby(async ({ params, request }) => c().convertNotes(params.id, request)));
  registry.add('PUT', '/v1/cast/screen/convert/:id/result', 'session', lobby(async ({ params, request }) => c().convertResult(params.id, request)));
  registry.add('POST', '/v1/cast/screen/convert/:id/failed', 'session', async ({ params }) => c().screenConvertFailed(params.id));
  // A presenter (the code's token).
  registry.add('POST', '/v1/cast/reset', 'session', async () => c().reset());
  registry.add('POST', '/v1/cast/kick', 'session', async () => c().kick());
  registry.add('POST', '/v1/cast/join', 'public', async ({ body, ip }) => c().join(await body(), ip));
  registry.add('POST', '/v1/cast/leave', 'public', presenter(async ({ body }, who) => c().leave(who, await body())));
  // Pass the remote (owner 2026-11-15): a one-time pass code the next presenter types or scans.
  registry.add('POST', '/v1/cast/pass', 'public', presenter(async ({ body }, who) => c().makePass(who, await body())));
  registry.add('GET', '/v1/cast/youtube', 'public', presenter(async ({ url }) => c().youtube(url.searchParams.get('q'))));
  // The family wall calendar (FAMILY_YOUTUBE_TOKEN; routes.md 10.18 "The family calendar's search").
  registry.add('GET', '/v1/family/youtube', 'public', async ({ url, request }) => {
    const want = String(c().env()?.FAMILY_YOUTUBE_TOKEN || '');
    if (!want) return fail('Not set up.', 503, { reason: 'not-configured' });
    const m = /^Bearer\s+(.+)$/i.exec(request.headers.get('Authorization') || '');
    if (!m || !safeEqual(m[1].trim(), want)) return fail('Refused.', 403, { reason: 'refused' });
    return c().youtube(url.searchParams.get('q'), 'family');
  });
  registry.add('GET', '/v1/cast/state', 'public', presenter(async () => c().state()));
  // The plan (KVBC Awana 12): the whole plan as one edit, and one entry up (or Next, Back).
  registry.add('PUT', '/v1/cast/plan', 'public', presenter(async ({ body }, who) => c().putPlan(who, await body(PLAN_BODY_MAX))));
  registry.add('POST', '/v1/cast/plan/show', 'public', presenter(async ({ body }, who) => c().planShow(who, await body())));
  // The line-up's routes (owner 2026-11-11), kept for one release so a page from before 12.0
  // still works: mapped onto the plan (castplan.js; putLineup, lineupShow).
  registry.add('PUT', '/v1/cast/lineup', 'public', presenter(async ({ body }, who) => c().putLineup(who, await body())));
  registry.add('POST', '/v1/cast/lineup/show', 'public', presenter(async ({ body }, who) => c().lineupShow(who, await body())));
  registry.add('POST', '/v1/cast/press', 'public', presenter(async ({ body }, who) => c().engine.press(who, await body())));
  // The slides' pointer (owner 2026-11-15): rung on to the TV, never stored.
  registry.add('POST', '/v1/cast/pointer', 'public', presenter(async ({ body }, who) => c().pointer(who, await body())));
  registry.add('POST', '/v1/cast/files', 'public', presenter(async ({ body }, who) => c().fileStart(who, await body())));
  registry.add('PUT', '/v1/cast/files/:id/:n', 'public', presenter(async ({ params, request }) => c().engine.putPart(params.id, params.n, request)));
  registry.add('POST', '/v1/cast/files/:id/done', 'public', presenter(async ({ params }) => c().engine.finishFile(params.id)));
  registry.add('POST', '/v1/cast/signal', 'public', presenter(async ({ body }) => c().engine.putSignal(await body())));
  registry.add('GET', '/v1/cast/signal', 'public', presenter(async ({ url }) => c().engine.readSignal('answer', url.searchParams.get('id'))));
  // The phone's preview of the slides on the TV: the room's own file.
  registry.add('GET', '/v1/cast/files/:id', 'public', presenter(async ({ params }) => c().readFile(params.id)));
  // The slides' speaker notes, sealed: the presenter's page alone holds the key (no desk twin).
  registry.add('GET', '/v1/cast/files/:id/notes', 'public', presenter(async ({ params }) => c().fileNotes(params.id)));
  // PowerPoint into slides: the GitHub job's routes (the machine token: CAST_CONVERT_TOKEN
  // when set, else HANDBOOK_TOKEN),
  // registered first so `/:id/result` is never taken for a part number...
  const machine = (/** @type {(ctx: any) => Promise<Response>} */ fn) => async (/** @type {any} */ ctx) => {
    const p = core.prints;
    if (!p || !p.machineOk(ctx.request, 'cast')) return fail('Not signed in.', 401, { reason: 'signed-out' });
    return fn(ctx);
  };
  registry.add('GET', '/v1/cast/convert/:id/job', 'public', machine(async ({ params }) => c().convertJob(params.id)));
  registry.add('PUT', '/v1/cast/convert/:id/result', 'public', machine(async ({ params, request }) => c().convertResult(params.id, request)));
  registry.add('POST', '/v1/cast/convert/:id/failed', 'public', machine(async ({ params, body }) => c().convertFailed(params.id, await body())));
  registry.add('PUT', '/v1/cast/convert/:id/notes', 'public', machine(async ({ params, request }) => c().convertNotes(params.id, request)));
  // ...then the presenter's upload and status.
  registry.add('POST', '/v1/cast/convert', 'public', presenter(async ({ body }, who) => c().convertStart(await body(), who)));
  registry.add('PUT', '/v1/cast/convert/:id/:n', 'public', presenter(async ({ params, request }) => c().convertPart(params.id, params.n, request)));
  registry.add('POST', '/v1/cast/convert/:id/start', 'public', presenter(async ({ params, body }, who) => c().convertGo(params.id, await body(), who)));
  registry.add('GET', '/v1/cast/convert/:id', 'public', presenter(async ({ params }) => c().convertStatus(params.id)));
  // The desk (the lobby computer's own sign-in, owner 2026-11-09): the presenter's routes
  // under /v1/cast/desk/, as the caller DESK. Never a token: join, leave, kick and reset
  // never touch it, and it never holds the presenter's slot. No screen-share signal
  // routes (it is the same computer as the TV).
  registry.add('GET', '/v1/cast/desk/state', 'session', async () => c().deskState());
  registry.add('POST', '/v1/cast/desk/reveal', 'session', async () => c().deskReveal());
  registry.add('GET', '/v1/cast/desk/house', 'session', async () => c().house());
  registry.add('PUT', '/v1/cast/desk/house', 'session', async ({ body }) => c().putHouse(await body()));
  registry.add('GET', '/v1/cast/desk/youtube', 'session', async ({ url }) => c().youtube(url.searchParams.get('q')));
  registry.add('POST', '/v1/cast/desk/press', 'session', async ({ body }) => c().engine.press(DESK, await body()));
  registry.add('POST', '/v1/cast/desk/pointer', 'session', async ({ body }) => c().pointer(DESK, await body()));
  registry.add('PUT', '/v1/cast/desk/plan', 'session', async ({ body }) => c().putPlan(DESK, await body(PLAN_BODY_MAX)));
  registry.add('POST', '/v1/cast/desk/plan/show', 'session', async ({ body }) => c().planShow(DESK, await body()));
  registry.add('PUT', '/v1/cast/desk/lineup', 'session', async ({ body }) => c().putLineup(DESK, await body()));
  registry.add('POST', '/v1/cast/desk/lineup/show', 'session', async ({ body }) => c().lineupShow(DESK, await body()));
  registry.add('POST', '/v1/cast/desk/files', 'session', async ({ body }) => c().fileStart(DESK, await body()));
  registry.add('PUT', '/v1/cast/desk/files/:id/:n', 'session', async ({ params, request }) => c().engine.putPart(params.id, params.n, request));
  registry.add('POST', '/v1/cast/desk/files/:id/done', 'session', async ({ params }) => c().engine.finishFile(params.id));
  registry.add('GET', '/v1/cast/desk/files/:id', 'session', async ({ params }) => c().readFile(params.id));
  registry.add('POST', '/v1/cast/desk/convert', 'session', async ({ body }) => c().convertStart(await body(), DESK));
  registry.add('PUT', '/v1/cast/desk/convert/:id/:n', 'session', async ({ params, request }) => c().convertPart(params.id, params.n, request));
  registry.add('POST', '/v1/cast/desk/convert/:id/start', 'session', async ({ params, body }) => c().convertGo(params.id, await body(), DESK));
  registry.add('GET', '/v1/cast/desk/convert/:id', 'session', async ({ params }) => c().convertStatus(params.id));
}
