// @ts-check
// The Grand Prix sign-up's sibling suggestions (owner 2026-12-11: "Once they type a child's name,
// or a name that looks like the nickname of their child it should suggest siblings", then the
// compromise "suggest the first three letters of sibling names, and the last name already
// provided, then send the confirmation in full to their email", then "first and last letters of
// their name", then the emails as "the first three letters and domain name"; design
// docs/GRAND-PRIX-HOUSEHOLD-LOOKUP.md, routes.md 10.31).
//
// A parent types a child's whole first name and the start of the last name (at least
// GP_LAST_PREFIX letters; owner 2026-12-11). If exactly one child (or a child whose first name
// is a nickname of it) is on the TwoTimTwo roster, the answer names the child's brothers and
// sisters only as masks ("M···n"), with their league, a sealed token per sibling (full name and
// age sealed to the LEADERS' key, so the browser never reads it) and a household token that lets
// this Worker mail the confirmation to the email(s) on file, shown only as masks
// ("mad···@gmail.com"). A miss answers the same shape, empty.
//
// Every roster read the stations already get (stationfeeds.js readRoster) hands its parsed rows
// here, so the index refreshes at that same moment and on that same clock (daily while stations
// are on, hourly on club nights). While there is an index to build, that read brings ONE read of
// TwoTimTwo's household export with it, on the read clock (owner 2026-12-11): brothers and
// sisters are TwoTimTwo's own household; without it, children sharing an email AND a last name
// (childrenFrom). The export is held in memory for that build only.
//
// WHAT IS STORED (and nothing else):
//   gplookup:secret       32 random bytes, made on first use (the owner sets up nothing)
//   gplookup:meta         {at, children, names, households, digest, buckets}  counts, a time, an HMAC
//   gplookup:hh:<n>       {entries: {tag: box}}, n = 0..127. tag = HMAC(K_tag, "n|<first or a
//                         nickname of it>|<first 3 letters of the last name>") hex; box = AES-GCM
//                         keyed by HKDF(ikm = that name key, salt = K_box) of who the name finds:
//                         each child's record id and record key, exact or nickname, last name
//                         normalized. Nothing opens without someone typing a real first name and
//                         the start of the real last name.
//   gplookup:rec:<n>      {entries: {pick: box}}, n = 0..31: each child's record (names, age,
//                         emails, siblings, parents), AES-GCM under a random key of its own that
//                         only its name boxes hold
//   gplookup:seal:<n>     {entries: {pick: wire}}, n = 0..15: each child's {first, last, age}
//                         sealed to the Grand Prix public key (leaders only); pick = an HMAC of
//                         the season and clubber id
// The whole index is replaced on each roster read (children gone from the roster go with it),
// deleted once sign-ups close, and treated as missing when older than GP_LOOKUP_STALE_MS
// (GP_LOOKUP_STALE_BATCH_MS in batch mode, where the roster comes with the Tuesday batch every 14 days).
// The typed names live in memory for one request; nothing personal is ever logged.

import { withBcc } from './gpbcc.js';
import { json, fail } from './http.js';
import { netOf } from './netof.js';
import { hmac, randomBytes, toBase64Url, toHex } from './crypto.js';
import { GP_MAILS_PER_SIGNUP, GP_SHEETS_BODY_MAX, sheetAttachments } from './grandprix.js';
import { base64ToBytes, bytesToBase64, pad, unpad } from '../../shared/cloud-crypto.js';
import { GP_PAGE, cleanSheets, closesAt, gpMail, icsFor, isSecret, leagueFor } from '../../shared/grandPrix.js';
import {
  GP_LAST_PREFIX, GP_LOOKUP_SIBLINGS_MAX, ageOn, lookupKey, maskEmail, maskFirst, maskLast, normalizeEmail, normalizeName, sealSibling,
  firstForms, surnamesMatch,
} from '../../shared/gpHousehold.js';
import { rosterFirstForms } from '../../shared/nicknames.js';
import { isInactive } from '../../shared/photoRelease.js';
import { GpNicknames, mountGpNicknames } from './gpnicknames.js';

/** Lookups from one network (`netOf`) in an hour (misses count too). */
export const GP_LOOKUPS_PER_NET_HOUR = 30;
/** Lookups from everywhere in a day. */
export const GP_LOOKUPS_PER_DAY = 300;
/** The least time between two lookups from one network. */
export const GP_LOOKUP_GAP_MS = 2000;
/** Every lookup is answered no sooner than this after it arrived, found or not. */
export const GP_LOOKUP_ANSWER_MS = 400;
/** An index older than this (stations off, a broken read) is treated as missing. */
export const GP_LOOKUP_STALE_MS = 8 * 24 * 60 * 60 * 1000;
/**
 * In batch mode (TWOTIMTWO_ACCESS = "batch", batch.js) the roster is read every 14 days
 * (ROSTER_EVERY_DAYS), so the index counts as fresh for this long instead (IP-20261216-03):
 * the next batch roster replaces it before it runs out.
 */
export const GP_LOOKUP_STALE_BATCH_MS = 15 * 24 * 60 * 60 * 1000;
/** How long a household token works (the parent finishes the form within it). */
export const GP_HOUSEHOLD_TTL_MS = 2 * 60 * 60 * 1000;
/** Confirmations one household's on-file address(es) may be sent in a day. */
export const GP_CONFIRMS_PER_HOUSEHOLD_DAY = 3;
/** The body the lookup routes take at the edge (index.js BODY_CAPS). */
export const GP_LOOKUP_BODY_MAX = 4 * 1024;
/** A child record's plain size step (one child with 8 siblings, their names and parents fits with room). */
export const GP_LOOKUP_BOX_PAD = 2048;
/** Buckets the boxes are spread over (each value stays well under 128 KiB). */
export const GP_LOOKUP_BUCKETS = 128;
/** The least time between two asks for a roster read when there is no index. */
export const GP_LOOKUP_WANT_MS = 10 * 60 * 1000;
const SEAL_BUCKETS = 16;
/** A name box's plain size step (who a name finds: an id, a key and a last name each). */
const NAME_BOX_PAD = 512;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const BOX_INFO = 'kvbc-gp-box-v1';
const PICK_RE = /^[A-Za-z0-9_-]{22}$/;
const enc = new TextEncoder();
/** The answer to a miss (and to the honeypot): the hit's shape, empty. */
const EMPTY = Object.freeze({ last: '', league: null, siblings: [], parents: [], emails: [], household: '' });
/** The index's format: an index of another (an older deploy's) is rebuilt, never read. */
const INDEX_VERSION = 4;   // 3 (2026-12-11): siblings by TwoTimTwo's household, else email AND last name; 4: grown-ups too
const INDEX_PREFIXES = ['gplookup:hh:', 'gplookup:rec:', 'gplookup:seal:'];
const REC_BUCKETS = 32;

/** AES-GCM under a raw 32-byte key, padded. @param {Uint8Array} raw @param {string} aad @param {any} value @param {number} step */
async function sealWith(raw, aad, value, step) {
  const body = enc.encode(JSON.stringify(value));
  const key = await crypto.subtle.importKey('raw', /** @type {Uint8Array<ArrayBuffer>} */ (raw), 'AES-GCM', false, ['encrypt']);
  const iv = randomBytes(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, key, pad(body, Math.ceil((body.length + 4) / step) * step)));
  return `${bytesToBase64(iv)}.${bytesToBase64(ct)}`;
}

/** @param {Uint8Array} raw @param {string} aad @param {string} box */
async function openWith(raw, aad, box) {
  try {
    const [ivB, ctB] = String(box).split('.');
    const iv = base64ToBytes(ivB); const ct = base64ToBytes(ctB);
    if (!iv || !ct || raw.length !== 32) return null;
    const key = await crypto.subtle.importKey('raw', /** @type {Uint8Array<ArrayBuffer>} */ (raw), 'AES-GCM', false, ['decrypt']);
    const body = unpad(new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: /** @type {Uint8Array<ArrayBuffer>} */ (iv), additionalData: enc.encode(aad) }, key, /** @type {Uint8Array<ArrayBuffer>} */ (ct))));
    return body ? JSON.parse(new TextDecoder().decode(body)) : null;
  } catch {
    return null;
  }
}

/** @param {number[]} times @param {number} now @param {number} windowMs */
function prune(times, now, windowMs) {
  while (times.length && now - times[0] >= windowMs) times.shift();
  return times;
}

/** @param {string} tag hex */
const boxBucket = (tag) => `gplookup:hh:${parseInt(tag.slice(0, 2), 16) % GP_LOOKUP_BUCKETS}`;
/** @param {string} pick */
const recBucket = (pick) => `gplookup:rec:${pick.charCodeAt(1) % REC_BUCKETS}`;
/** @param {string} pick */
const sealBucket = (pick) => `gplookup:seal:${pick.charCodeAt(0) % SEAL_BUCKETS}`;

/** The roster's column for a header, by its loose name. @param {string[]} header @param {string[]} names */
function colOf(header, names) {
  const keys = header.map((h) => String(h || '').toLowerCase().replace(/[_\s]+/g, ' ').replace(/[?!.:]+$/, '').trim());
  for (const n of names) { const i = keys.indexOf(n); if (i >= 0) return i; }
  return -1;
}

/**
 * An email on children of this many different families' last names (or more) is a shared
 * contact (a leader, a grandparent, a driver), not a parent's: it joins nobody (owner
 * 2026-12-11, after one adult email pooled other families' children into one family of eight).
 */
export const GP_SHARED_EMAIL_SURNAMES = 3;
/** How long the household export read (one per index build) queues for a slot on the read clock. */
export const GP_HOUSEHOLDS_WAIT_MS = 15 * 1000;

/**
 * The roster's active children, in memory only: names, age on race day, the emails on their
 * record (Email and Alt Email), their parents, and each child's SIBLINGS (owner 2026-12-11):
 *
 * 1. TwoTimTwo's OWN household, when the household export was read with this build
 *    (`groups`, twotimtwo.js householdGroups: each household's "First Last" children and its
 *    emails). A roster child belongs to a household when its normalized first + last name is
 *    one of that household's children AND, where both sides have emails, they share one; a name
 *    that fits two households (or none) is not matched. A matched child's siblings are the other
 *    roster children matched to the same household, and nobody else.
 * 2. Without a household (no export, or the child not matched): the other unmatched children
 *    who share an email AND a last name (surnamesMatch: "Smith-Jones" goes with "Smith" or
 *    "Jones"). Never by email alone, and an email on children of GP_SHARED_EMAIL_SURNAMES or
 *    more families' last names is a shared contact that joins nobody.
 *
 * At most GP_LOOKUP_SIBLINGS_MAX siblings, youngest first. Pure.
 * @param {{ header: string[], rows: string[][] }} roster @param {string} raceDate YYYY-MM-DD
 * @param {{ kids: string[], emails?: string[] }[] | null} [groups] TwoTimTwo's households, or null
 * @returns {{ kids: { id: string, first: string, last: string, age: number|null, emails: string[], sibs: number[], parents: { first: string, last: string, email: string }[] }[], households: number, matched: number }}
 */
export function childrenFrom(roster, raceDate, groups = null) {
  const h = roster?.header || [];
  const id = colOf(h, ['clubber id', 'id']);
  const inactive = colOf(h, ['inactive']);
  const first = colOf(h, ['first name', 'first']);
  const last = colOf(h, ['last name', 'last']);
  const birth = colOf(h, ['birthdate', 'birth date', 'birthday', 'date of birth', 'dob']);
  const mailCol = colOf(h, ['email']);
  const altCol = colOf(h, ['alt email', 'alternate email']);
  const mails = [mailCol, altCol].filter((i) => i >= 0);
  // The parents (owner 2026-12-11: "add a parent to race"): Parent/Guardian#1 and #2 as the roster
  // lists them on the child's OWN row (its own household), each with the email on the same line
  // of the export (#1 Email, #2 Alt Email). Never another child's parents.
  const parentCols = [
    { name: colOf(h, ['parent/guardian#1', 'parent/guardian #1', 'parent 1']), mail: mailCol },
    { name: colOf(h, ['parent/guardian#2', 'parent/guardian #2', 'parent 2']), mail: altCol },
  ].filter((c) => c.name >= 0);
  /** @type {{ id: string, first: string, last: string, age: number|null, emails: string[], sibs: number[], parents: { first: string, last: string, email: string }[] }[]} */
  const kids = [];
  if (id < 0 || first < 0 || last < 0) return { kids, households: 0, matched: 0 };
  const seen = new Set();
  for (const row of roster.rows || []) {
    if (inactive >= 0 && isInactive(row[inactive])) continue;
    const cid = String(row[id] || '').trim();
    const f = String(row[first] || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    const l = String(row[last] || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    if (!cid || seen.has(cid) || normalizeName(f).length < 2 || normalizeName(l).length < 2) continue;
    seen.add(cid);
    const emails = new Set();
    for (const i of mails) for (const raw of String(row[i] || '').split(/[\s,;]+/)) { const e = normalizeEmail(raw); if (e) emails.add(e); }
    const parents = [];
    for (const c of parentCols) {
      const words = String(row[c.name] || '').trim().replace(/\s+/g, ' ').slice(0, 60).split(' ').filter(Boolean);
      if (!words.length || normalizeName(words[0]).length < 2) continue;
      const email = c.mail >= 0 ? normalizeEmail(String(row[c.mail] || '').split(/[\s,;]+/)[0]) : '';
      parents.push({ first: words[0], last: words.slice(1).join(' ') || l, email });
    }
    kids.push({ id: cid, first: f, last: l, age: birth >= 0 ? ageOn(row[birth], raceDate) : null, emails: [...emails].sort(), sibs: [], parents });
  }

  // 1. TwoTimTwo's own households: each child matched to at most one.
  const hhOf = kids.map(() => -1);
  if (Array.isArray(groups)) {
    /** @type {Map<string, Set<number>>} normalized "first last" -> the households listing it */
    const byName = new Map();
    const groupMails = groups.map((g) => new Set((Array.isArray(g?.emails) ? g.emails : []).map(normalizeEmail).filter(Boolean)));
    groups.forEach((g, gi) => {
      for (const n of Array.isArray(g?.kids) ? g.kids : []) {
        const k = normalizeName(n);
        if (k) byName.set(k, (byName.get(k) || new Set()).add(gi));
      }
    });
    kids.forEach((k, i) => {
      const fits = [...(byName.get(normalizeName(k.first) + normalizeName(k.last)) || [])]
        .filter((gi) => !k.emails.length || !groupMails[gi].size || k.emails.some((e) => groupMails[gi].has(e)));
      if (fits.length === 1) hhOf[i] = fits[0];
    });
  }

  // 2. The fallback's shared contacts: an email on children of GP_SHARED_EMAIL_SURNAMES or more
  // families' last names (last names sharing a part, "Smith-Jones" and "Smith", count as one).
  /** @type {Map<string, number[]>} */
  const byEmail = new Map();
  kids.forEach((k, i) => { for (const e of k.emails) byEmail.set(e, [...(byEmail.get(e) || []), i]); });
  const shared = new Set();
  for (const [e, list] of byEmail) {
    const names = [...new Set(list.map((i) => kids[i].last))];
    const up = names.map((_, n) => n);
    const top = (/** @type {number} */ x) => { while (up[x] !== x) x = up[x] = up[up[x]]; return x; };
    for (let a = 0; a < names.length; a++) for (let b = a + 1; b < names.length; b++) if (surnamesMatch(names[a], names[b])) up[top(b)] = top(a);
    if (new Set(names.map((_, n) => top(n))).size >= GP_SHARED_EMAIL_SURNAMES) shared.add(e);
  }

  const parent = kids.map((_, i) => i);
  const find = (/** @type {number} */ x) => { while (parent[x] !== x) x = parent[x] = parent[parent[x]]; return x; };
  kids.forEach((k, i) => {
    const sibs = new Set();
    if (hhOf[i] >= 0) {
      kids.forEach((_, j) => { if (j !== i && hhOf[j] === hhOf[i]) sibs.add(j); });
    } else {
      for (const e of k.emails) {
        if (shared.has(e)) continue;
        for (const j of byEmail.get(e) || []) if (j !== i && hhOf[j] < 0 && surnamesMatch(k.last, kids[j].last)) sibs.add(j);
      }
    }
    for (const j of sibs) parent[find(j)] = find(i);
    k.sibs = [...sibs].sort((a, b) => (kids[a].age ?? 99) - (kids[b].age ?? 99) || kids[a].first.localeCompare(kids[b].first)).slice(0, GP_LOOKUP_SIBLINGS_MAX);
  });
  const households = new Set(kids.map((_, i) => find(i))).size;
  return { kids, households, matched: hhOf.filter((x) => x >= 0).length };
}

export class GpLookup {
  /**
   * @param {{ storage: any, now: () => number, mail: () => any, grandPrix: () => any,
   *   sleep?: (ms: number) => Promise<void>, log?: (line: string) => void, wantRoster?: () => Promise<void>,
   *   batchOn?: () => boolean }} deps
   *   batchOn: batch mode (batch.js on()): the roster comes only with the Tuesday batch
   *   mail: the club email (clubmail.js): configured(), from(), graph()
   *   grandPrix: the sign-up (grandprix.js): season(), key(), publicView(), byToken()
   */
  constructor({ storage, now, mail, grandPrix, sleep, log, wantRoster, batchOn }) {
    this.storage = storage;
    this.now = now;
    this.mail = mail;
    this.grandPrix = grandPrix;
    this.sleep = sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.log = log || (() => {});
    /** Ask the stations' feed for a roster read (stationfeeds.js want). */
    this.wantRoster = wantRoster || (async () => {});
    /** Batch mode: no roster read can be asked for; the Tuesday batch brings it. */
    this.batchOn = batchOn || (() => false);
    /** When a roster read was last asked for (memory). */
    this.askedAt = 0;
    /** A family's own nicknames, sealed, applied at each build (gpnicknames.js). */
    this.nicknames = new GpNicknames({
      storage, secret: async () => (await this.keys()).tag, season: async () => (await this.grandPrix().season()).season.season,
      sealOf: async (p) => (await this.storage.get(sealBucket(p)))?.entries?.[p] ?? null, rebuild: () => this.askForRoster(true),
    });
    /** @type {Promise<{ tag: Uint8Array, box: Uint8Array, pick: Uint8Array, hh: CryptoKey }>|null} */
    this.keysP = null;
    /** @type {Map<string, number[]>} lookups per network (memory) */
    this.perNet = new Map();
    /** @type {number[]} */
    this.all = [];
    /** @type {Map<string, number[]>} confirmations per household (memory, by an HMAC) */
    this.confirms = new Map();
    /** @type {Set<string>} household tokens being confirmed right now (by their storage key) */
    this.confirming = new Set();
    /** Today's counts for the leaders' card (memory). */
    this.today = { day: '', lookups: 0, found: 0, confirms: 0, failed: 0 };
  }

  /** The Worker's own lookup secret, made once, and the keys derived from it. */
  keys() {
    if (!this.keysP) {
      this.keysP = (async () => {
        let s = await this.storage.get('gplookup:secret');
        if (typeof s !== 'string') { s = bytesToBase64(randomBytes(32)); await this.storage.put('gplookup:secret', s); }
        const raw = /** @type {Uint8Array} */ (base64ToBytes(s));
        const hhRaw = await hmac(raw, 'gp-household');
        return {
          tag: await hmac(raw, 'gp-tag'), box: await hmac(raw, 'gp-box'), pick: await hmac(raw, 'gp-pick'),
          hh: await crypto.subtle.importKey('raw', /** @type {Uint8Array<ArrayBuffer>} */ (hhRaw), 'AES-GCM', false, ['encrypt', 'decrypt']),
        };
      })().catch((err) => { this.keysP = null; throw err; });
    }
    return this.keysP;
  }

  /** @param {string} nameKey */
  async tagOf(nameKey) { return toHex(await hmac((await this.keys()).tag, nameKey)); }

  /** @param {string} season @param {string} clubberId */
  async pickOf(season, clubberId) { return toBase64Url((await hmac((await this.keys()).pick, `${season}|${clubberId}`)).slice(0, 16)); }

  /** @param {string} nameKey @param {KeyUsage} use */
  async boxKey(nameKey, use) {
    const ikm = await crypto.subtle.importKey('raw', enc.encode(nameKey), 'HKDF', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: (await this.keys()).box, info: enc.encode(BOX_INFO) }, ikm,
      { name: 'AES-GCM', length: 256 }, false, [use]);
  }

  /** @param {string} nameKey @param {string} tag @param {any} record */
  async seal(nameKey, tag, record) {
    const body = enc.encode(JSON.stringify(record));
    const size = Math.ceil((body.length + 4) / NAME_BOX_PAD) * NAME_BOX_PAD;
    const iv = randomBytes(12);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(tag) },
      await this.boxKey(nameKey, 'encrypt'), pad(body, size)));
    return `${bytesToBase64(iv)}.${bytesToBase64(ct)}`;
  }

  /** @param {string} nameKey @param {string} tag @param {string} box */
  async open(nameKey, tag, box) {
    try {
      const [ivB, ctB] = String(box).split('.');
      const iv = base64ToBytes(ivB); const ct = base64ToBytes(ctB);
      if (!iv || !ct) return null;
      const pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(tag) }, await this.boxKey(nameKey, 'decrypt'), ct));
      const body = unpad(pt);
      return body ? JSON.parse(new TextDecoder().decode(body)) : null;
    } catch {
      return null;
    }
  }

  /** The household token: the on-file emails and the children's names, readable only here. @param {any} payload */
  async wrapHousehold(payload) {
    const iv = randomBytes(12);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode('gph1') }, (await this.keys()).hh, enc.encode(JSON.stringify(payload))));
    const out = new Uint8Array(12 + ct.length); out.set(iv); out.set(ct, 12);
    return toBase64Url(out);
  }

  /** @param {unknown} token */
  async unwrapHousehold(token) {
    try {
      if (typeof token !== 'string' || token.length > 3000 || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
      const raw = /** @type {Uint8Array} */ (base64ToBytes(token));
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12), additionalData: enc.encode('gph1') }, (await this.keys()).hh, raw.slice(12));
      return JSON.parse(new TextDecoder().decode(pt));
    } catch {
      return null;
    }
  }

  // ── the index ─────────────────────────────────────────────────────────────

  /** Delete the whole index (sign-ups closed, a stale index). */
  async dropIndex() {
    for (const prefix of INDEX_PREFIXES) {
      for (const k of (await this.storage.list({ prefix })).keys()) await this.storage.delete(k);
    }
    await this.storage.delete('gplookup:meta');
  }

  /**
   * Ask the stations' feed for a roster read soon (stationfeeds.js want), so the index is built
   * now rather than at the next daily read: on a lookup with no index (a fresh deploy, the key
   * just made), the cron, and the leaders' "Refresh the family list". At most once in
   * GP_LOOKUP_WANT_MS unless `force`. @param {boolean} [force]
   */
  async askForRoster(force = false) {
    // In batch mode the stations' feed cannot read TwoTimTwo (batch-only): nothing to ask for.
    if (this.batchOn()) return false;
    const t = this.now();
    if (!force && t - this.askedAt < GP_LOOKUP_WANT_MS) return false;
    this.askedAt = t;
    try { await this.wantRoster(); return true; } catch (err) { console.error('[gplookup] could not ask for the roster', err); return false; }
  }

  /** Does the index need building (missing, stale, or an older format) while sign-ups are open? */
  async needsIndex() {
    const { season } = await this.grandPrix().season();
    if (this.now() >= closesAt(season) || !(await this.grandPrix().key())) return false;
    return !(await this.freshMeta());
  }

  /**
   * Should this roster read bring TwoTimTwo's household export with it (stationfeeds.js
   * readRoster: one read, on the read clock, per index build)? Only while there is an index to
   * build: sign-ups open and the Grand Prix key made. @param {number} now
   */
  async wantsHouseholds(now) {
    const { season } = await this.grandPrix().season();
    return now < closesAt(season) && Boolean(await this.grandPrix().key());
  }

  /**
   * A fresh roster read (stationfeeds.js): replace the whole index. Past the close, or before
   * the Grand Prix key exists, there is no index.
   *
   * Two layers, so a child is stored once however many names find them: each child's record
   * (names, ages, emails, siblings, parents) is sealed under a random key of its own
   * (`gplookup:rec:`); each name a child is found under (rosterFirstForms x the first GP_LAST_PREFIX
   * letters of the last name, lookupKey) holds a box, sealed under a key derived from that name,
   * listing who it finds: their record's id and key, whether it is their real first name, and
   * their last name (normalized) to check the rest of what was typed.
   *
   * Siblings: TwoTimTwo's own households when `groups` came with this read (the household
   * export, read once per build by stationfeeds.js), else the fallback rule (childrenFrom).
   * @param {{ header: string[], rows: string[][] }} roster @param {number} now
   * @param {{ kids: string[], emails?: string[] }[] | null} [groups] held in memory for this build only
   */
  async takeRoster(roster, now, groups = null) {
    const { season } = await this.grandPrix().season();
    const gpKey = await this.grandPrix().key();
    if (now >= closesAt(season) || !gpKey) { await this.dropIndex(); return; }
    const { kids, households, matched } = childrenFrom(roster, season.race.date, groups);
    const picks = [];
    for (const k of kids) picks.push(await this.pickOf(season.season, k.id));
    // Each parent once, by name: a pick, and the full name sealed to the leaders' key like a child's.
    /** @type {Map<string, { first: string, last: string }>} */
    const parentSeals = new Map();
    const parentPicks = [];
    for (const k of kids) {
      const list = [];
      for (const g of k.parents) {
        const pick = await this.pickOf(season.season, `parent|${normalizeName(g.first)}|${normalizeName(g.last)}`);
        parentSeals.set(pick, { first: g.first, last: g.last });
        list.push(pick);
      }
      parentPicks.push(list);
    }
    const records = kids.map((k, i) => ({
      p: picks[i], f: k.first, l: k.last, a: k.age, e: k.emails,
      s: k.sibs.map((j) => ({ p: picks[j], f: kids[j].first, l: kids[j].last, a: kids[j].age })),
      g: k.parents.map((g, n) => ({ p: parentPicks[i][n], f: g.first, l: g.last, e: g.email })),
    }));
    /** @type {Map<string, { i: number, x: boolean, g?: boolean }[]>} name key -> the children (and grown-ups, `g`) found under it */
    const byKey = new Map();
    // Each child under the real first name, the dataset's nicknames, the diminutive rules and the
    // family's own (shared/nicknames.js rosterFirstForms: never another child's real first name
    // with the same last-name prefix).
    const custom = await this.nicknames.custom();
    const forms = rosterFirstForms(kids.map((k, i) => ({ first: k.first, last: k.last, custom: custom[picks[i]] })), { prefix: GP_LAST_PREFIX });
    await this.nicknames.keepChildren(picks);
    kids.forEach((k, i) => {
      for (const [form, exact] of forms[i]) {
        const key = lookupKey(form, k.last);
        if (key) byKey.set(key, [...(byKey.get(key) || []), { i, x: exact }]);
      }
    });
    // The grown-ups (owner 2026-12-11: an adult racer whose name is a parent's on file gets the
    // confirmation at that parent's email, masked on the page): each parent with ONE email on file
    // (two people of one name with different emails are filed under neither), found under their
    // first name and its nicknames and their last name, in the same boxes, marked `g`. Their record
    // holds their own name and email only: never the children.
    /** @type {Map<string, { first: string, last: string, emails: Set<string> }>} */
    const grown = new Map();
    kids.forEach((k, i) => k.parents.forEach((g, n) => {
      const pick = parentPicks[i][n];
      const one = grown.get(pick) || { first: g.first, last: g.last, emails: new Set() };
      if (g.email) one.emails.add(g.email);
      grown.set(pick, one);
    }));
    const adults = [...grown].filter(([, g]) => g.emails.size === 1).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const all = [...kids.map((k, i) => ({ p: picks[i], last: k.last, rec: records[i] })),
      ...adults.map(([p, g]) => ({ p, last: g.last, rec: { t: 'g', p, f: g.first, l: g.last, e: [...g.emails], s: [], g: [] } }))];
    adults.forEach(([, g], n) => {
      for (const [form, exact] of firstForms(g.first)) {
        const key = lookupKey(form, g.last);
        if (key) byKey.set(key, [...(byKey.get(key) || []), { i: kids.length + n, x: exact, g: true }]);
      }
    });
    const plain = [...byKey].sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const digest = toHex(await hmac((await this.keys()).tag, `digest|${INDEX_VERSION}|${season.season}|${gpKey.kid}|${JSON.stringify([plain, all.map((a) => a.rec)])}`));
    // The digest skip comes BEFORE any sealing (IP-20261216-07): an unchanged roster (the usual
    // read) costs only the HMACs above, never the ECDH, HKDF and AES of the pass below, so the heavy
    // build runs only when a child, a name form, an email or the key changed. One build is still one
    // turn (no multi-turn cursor): the free plan's CPU limit is what that heavy turn must fit.
    const meta = (await this.storage.get('gplookup:meta')) || null;
    if (meta && meta.digest === digest) { await this.storage.put('gplookup:meta', { ...meta, at: now }); return; }
    /** @type {Record<string, { entries: Record<string, any> }>} */
    const out = {};
    const recKeys = [];
    for (const a of all) {
      const raw = randomBytes(32);
      recKeys.push(bytesToBase64(raw));
      (out[recBucket(a.p)] ||= { entries: {} }).entries[a.p] = await sealWith(raw, `rec|${a.p}`, a.rec, GP_LOOKUP_BOX_PAD);
    }
    for (const [key, found] of plain) {
      const tag = await this.tagOf(key);
      const list = found.map(({ i, x, g }) => ({ p: all[i].p, k: recKeys[i], x, l: normalizeName(all[i].last), ...(g ? { g: 1 } : {}) }));
      (out[boxBucket(tag)] ||= { entries: {} }).entries[tag] = await this.seal(key, tag, { v: INDEX_VERSION, r: list });
    }
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      const wire = await sealSibling(gpKey.pub, { first: k.first, last: k.last, age: k.age });
      if (wire) (out[sealBucket(picks[i])] ||= { entries: {} }).entries[picks[i]] = wire;
    }
    for (const [pick, g] of parentSeals) {
      const wire = await sealSibling(gpKey.pub, { first: g.first, last: g.last, age: null });
      if (wire) (out[sealBucket(pick)] ||= { entries: {} }).entries[pick] = wire;
    }
    for (const prefix of INDEX_PREFIXES) {
      for (const k of (await this.storage.list({ prefix })).keys()) if (!out[k]) await this.storage.delete(k);
    }
    const keys = Object.keys(out);
    for (let i = 0; i < keys.length; i += 100) await this.storage.put(Object.fromEntries(keys.slice(i, i + 100).map((k) => [k, out[k]])));
    await this.storage.put('gplookup:meta', { v: INDEX_VERSION, at: now, children: kids.length, names: plain.length, households, matched, digest });
  }

  /** The index's meta when it is fresh enough (and of this format) to answer from, else null. */
  async freshMeta() {
    const meta = await this.storage.get('gplookup:meta');
    return meta && meta.v === INDEX_VERSION && typeof meta.at === 'number' && this.now() - meta.at < this.staleMs() ? meta : null;
  }

  /** How old an index may be: longer in batch mode, where the roster comes every 14 days. */
  staleMs() { return this.batchOn() ? GP_LOOKUP_STALE_BATCH_MS : GP_LOOKUP_STALE_MS; }

  /** Who a name key finds: [{p, k, x, l}] ([] when none). @param {string} key */
  async entriesFor(key) {
    const tag = await this.tagOf(key);
    const b = await this.storage.get(boxBucket(tag));
    const box = b && b.entries ? b.entries[tag] : null;
    const opened = typeof box === 'string' ? await this.open(key, tag, box) : null;
    return opened?.v === INDEX_VERSION && Array.isArray(opened.r) ? opened.r : [];
  }

  /** One child's record, opened with the key its name box gave. @param {{ p: string, k: string }} entry */
  async recordOf(entry) {
    const b = await this.storage.get(recBucket(entry.p));
    const box = b?.entries?.[entry.p];
    const raw = base64ToBytes(entry.k);
    return typeof box === 'string' && raw ? openWith(raw, `rec|${entry.p}`, box) : null;
  }

  // ── counts ────────────────────────────────────────────────────────────────

  /** @param {'lookups'|'found'|'confirms'|'failed'|null} what */
  count(what) {
    const day = new Date(this.now()).toISOString().slice(0, 10);
    if (this.today.day !== day) this.today = { day, lookups: 0, found: 0, confirms: 0, failed: 0 };
    if (what) this.today[what] += 1;
  }

  /** The leaders' card (/settings): ready, when built, counts; never an address or a name. */
  async status() {
    const meta = await this.freshMeta();
    const cm = this.mail();
    const pub = await this.grandPrix().publicView();
    this.count(null);
    const { lookups, found, confirms, failed } = this.today;
    const today = { lookups, found, confirms, failed };
    return {
      ready: Boolean(meta) && pub.open,
      index: meta ? { builtAt: new Date(meta.at).toISOString(), children: meta.children, households: meta.households, matched: meta.matched ?? 0 } : null,
      asked: this.askedAt ? new Date(this.askedAt).toISOString() : null,
      mail: Boolean(cm?.configured()), open: pub.open, why: pub.why, today,
    };
  }

  // ── the routes ────────────────────────────────────────────────────────────

  /**
   * POST /v1/grandprix/lookup {first, last, website?}: `first` a whole first name (or a common
   * nickname of it), `last` at least the first GP_LAST_PREFIX letters of the last name (two for a
   * two-letter one). A match only when exactly ONE child fits all that was typed.
   * @param {any} b @param {string} ip
   */
  async lookup(b, ip) {
    const t0 = this.now();
    const answer = async (/** @type {any} */ body) => {
      const wait = GP_LOOKUP_ANSWER_MS - (this.now() - t0);
      if (wait > 0) await this.sleep(wait);
      return json(body);
    };
    const key = lookupKey(b?.first, b?.last);
    if (!key) return fail('Type the first and last name.', 400, { reason: 'bad-name' });
    if (typeof b.website === 'string' && b.website.trim()) return answer(EMPTY);   // the honeypot
    const pub = await this.grandPrix().publicView();
    if (!pub.open) return fail('Sign-ups are closed.', 409, { reason: pub.why || 'closed' });
    // Every limit checked, then every count taken, in one synchronous step. Misses count too.
    const net = netOf(ip);
    const t = this.now();
    const nets = prune(this.perNet.get(net) || [], t, HOUR_MS);
    prune(this.all, t, DAY_MS);
    if (nets.length && t - nets[nets.length - 1] < GP_LOOKUP_GAP_MS) return fail('One moment, then try again.', 429, { reason: 'slow', retryAfterMs: GP_LOOKUP_GAP_MS - (t - nets[nets.length - 1]) });
    if (nets.length >= GP_LOOKUPS_PER_NET_HOUR || this.all.length >= GP_LOOKUPS_PER_DAY) return fail('Type the other kids in yourself for now.', 429, { reason: 'busy' });
    nets.push(t); this.all.push(t); this.perNet.set(net, nets);
    for (const [k, v] of this.perNet) if (!prune(v, t, HOUR_MS).length) this.perNet.delete(k);
    this.count('lookups');
    if (!(await this.freshMeta())) {
      // No index yet (a fresh deploy, the key just made, the stations quiet): ask for a read now.
      if (await this.needsIndex()) await this.askForRoster();
      return answer(EMPTY);
    }
    // The children whose last name starts with all that was typed; the real first name wins
    // over a nickname. More than one child = no answer.
    // `adult: true` (an adult racer's name) looks among the grown-ups on file only, a child's name
    // among the children only.
    const adult = b.adult === true;
    const typed = normalizeName(b.last);
    let found = (await this.entriesFor(key)).filter((/** @type {any} */ e) => typeof e.l === 'string' && e.l.startsWith(typed) && Boolean(e.g) === adult);
    if (found.some((/** @type {any} */ e) => e.x)) found = found.filter((/** @type {any} */ e) => e.x);
    if (new Set(found.map((/** @type {any} */ e) => e.p)).size !== 1) return answer(EMPTY);
    const rec = await this.recordOf(found[0]);
    if (!rec || !Array.isArray(rec.s) || (rec.t === 'g') !== adult || !Array.isArray(rec.e)) return answer(EMPTY);
    // A family that said "This wasn't me" is never filled in; one that already signed up with the
    // fill-in is not filled in again, and the page says to use the confirmation's link (gpnotme.js).
    const family = await this.grandPrix().notMe?.familyState([rec.p, ...rec.s.map((/** @type {any} */ s) => s.p), ...(Array.isArray(rec.g) ? rec.g.map((/** @type {any} */ g) => g.p) : [])]);
    if (family === 'blocked') return answer(EMPTY);
    if (family === 'signed') return answer({ ...EMPTY, signedUp: true });
    const { season } = await this.grandPrix().season();
    if (adult) {
      // A grown-up on file: their own last name and their email, masked. Never their children.
      const household = await this.wrapHousehold({ s: season.season, x: this.now() + GP_HOUSEHOLD_TTL_MS, e: rec.e, k: [{ p: rec.p, n: `${rec.f} ${rec.l}`, e: rec.e[0] }] });
      this.count('found');
      return answer({ last: rec.l, league: null, siblings: [], parents: [], emails: rec.e.map(maskEmail), household });
    }
    const seals = new Map();
    const parents = Array.isArray(rec.g) ? rec.g : [];
    for (const s of [...rec.s, ...parents]) {
      const bucket = await this.storage.get(sealBucket(s.p));
      seals.set(s.p, bucket?.entries?.[s.p] || null);
    }
    const household = await this.wrapHousehold({
      s: season.season, x: this.now() + GP_HOUSEHOLD_TTL_MS, e: rec.e,
      // A parent carries their own on-file email: picked as the contact, it is sure to get the confirmation.
      k: [{ p: rec.p, n: `${rec.f} ${rec.l}` }, ...[...rec.s, ...parents].map((/** @type {any} */ s) => ({ p: s.p, n: `${s.f} ${s.l}`, ...(s.e ? { e: s.e } : {}) }))],
    });
    this.count('found');
    const leagueOf = (/** @type {any} */ a) => (Number.isInteger(a) ? leagueFor(a, season)?.id ?? null : null);
    return answer({
      last: rec.l,
      // The typed child's own league, from the roster's birthdate (the page picks it; still changeable).
      league: leagueOf(rec.a),
      siblings: rec.s.filter((/** @type {any} */ s) => seals.get(s.p)).map((/** @type {any} */ s) => ({
        name: maskFirst(s.f),
        // The sibling's OWN last name: in full only when it is the family name typed, else masked.
        last: maskLast(s.l, rec.l),
        league: leagueOf(s.a),
        pick: s.p,
        sealed: seals.get(s.p),
      })),
      // A parent's last name shows only when it is the family name the parent typed; else masked too.
      parents: parents.filter((/** @type {any} */ g) => seals.get(g.p)).map((/** @type {any} */ g) => ({
        name: `${maskFirst(g.f)} ${maskLast(g.l, rec.l)}`,
        pick: g.p,
        sealed: seals.get(g.p),
        email: g.e ? maskEmail(g.e) : '',
      })),
      emails: rec.e.map(maskEmail),
      household,
    });
  }

  /**
   * POST /v1/grandprix/lookup/confirm {id, household, picks, key, skip?, sheets?} + X-GP-Token: after a
   * sign-up that used a household token, the confirmation (with the private link) to the
   * email(s) on file, listing in full the children it names: the typed child and the siblings
   * in `picks`. `skip`: the address the parent typed (already mailed by the sign-up itself).
   * @param {any} b @param {string|null} token @param {string} ip
   */
  async confirm(b, token, ip) {
    const picks = Array.isArray(b?.picks) ? b.picks : [];
    if (picks.length > GP_LOOKUP_SIBLINGS_MAX || !picks.every((/** @type {any} */ p) => typeof p === 'string' && PICK_RE.test(p)) || !isSecret(b?.key)) {
      return fail('Send it again.', 400, { reason: 'bad' });
    }
    const r = await this.grandPrix().byToken(String(b.id || ''), token, ip);
    if (r.refusal) return r.refusal;
    const hh = await this.unwrapHousehold(b.household);
    const expired = () => fail('That match has run out. Your confirmation went to the email you typed.', 400, { reason: 'expired' });
    if (!hh || hh.s !== r.season.season || !(this.now() < hh.x) || !Array.isArray(hh.e) || !Array.isArray(hh.k)) return expired();
    // A household token is single-use and tied to ONE sign-up (IP-20261216-02): the first confirm
    // binds it to its sign-up (no other may use it), and the first ACCEPTED confirm uses it up.
    // Kept as a SHA-256 of the token until the token's own expiry. The claim below is one
    // synchronous step, so two confirms at once cannot both pass.
    const used = await this.usedKey(b.household);
    if (this.confirming.has(used)) return expired();
    this.confirming.add(used);
    try {
      const mark = await this.storage.get(used);
      if (mark && (mark.signup !== r.entry.id || mark.used)) return expired();
      if (!mark) await this.storage.put(used, { signup: r.entry.id, x: hh.x, used: false });
      const skip = normalizeEmail(b.skip);
      // Everyone on the family's record gets the confirmation (owner 2026-12-27: both parents, whoever
      // signed up). `contact`, the parent picked in the parent section, only adds their own on-file
      // email if the family's list lacks it; it never leaves the other parent out.
      const contact = typeof b.contact === 'string' ? hh.k.find((/** @type {any} */ k) => k.p === b.contact && typeof k.e === 'string' && k.e) : null;
      const to = [...new Set([...hh.e, ...(contact ? [contact.e] : [])])].filter((/** @type {string} */ e) => e !== skip);
      // Every check BEFORE anything changes: a refused call (mail off, a limit) marks nothing.
      const cm = this.mail();
      if (!cm || !cm.configured()) return json({ mailed: 'off', to: [] });
      const { entry, doc } = r;
      const t = this.now();
      const hhId = toHex(await hmac((await this.keys()).tag, `hh|${[...hh.e].sort().join(',')}`));
      const sent = prune(this.confirms.get(hhId) || [], t, DAY_MS);
      if ((entry.mails || 0) >= GP_MAILS_PER_SIGNUP || sent.length >= GP_CONFIRMS_PER_HOUSEHOLD_DAY) return json({ mailed: 'limit', to: [] });
      await this.storage.put(used, { signup: entry.id, x: hh.x, used: true });
      await this.grandPrix().notMe?.markSigned(entry.id, hh);   // not filled in again (gpnotme.js)
      await this.grandPrix().reminders?.onFile(entry, hh, picks);   // the on-file addresses kept sealed for the reminders (gpreminder.js)
      // A typed email not on the family's record waits for a leader (gpemails.js, routes.md 10.34).
      await /** @type {any} */ (this).onSignup?.({ signup: entry.id, typed: b.skip, onFile: hh.e, child: String(hh.k[0]?.n || '') });
      if (!to.length) return json({ mailed: 'none', to: [] });
      sent.push(t); this.confirms.set(hhId, sent);
      entry.mails = (entry.mails || 0) + 1;
      await doc.save();
      return await this.sendConfirm(b, token, r, hh, picks, to, skip, cm, t);
    } finally {
      this.confirming.delete(used);
    }
  }

  /**
   * May the print job (gpjobs.js family) read this household token for this sign-up? Not when
   * a confirm bound it to ANOTHER sign-up. @param {unknown} token @param {string} signup
   */
  async householdAllowedFor(token, signup) {
    if (typeof token !== 'string') return false;
    const mark = await this.storage.get(await this.usedKey(token));
    return !mark || mark.signup === signup;
  }

  /** The storage key a household token's use is kept under (a SHA-256 of it, never the token). @param {string} token */
  async usedKey(token) {
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(String(token))));
    return `gplookup:used:${toHex(d)}`;
  }

  /**
   * The confirmation itself, once confirm has checked and counted it.
   * @param {any} b @param {string|null} token @param {any} r @param {any} hh @param {string[]} picks
   * @param {string[]} to @param {string} skip @param {any} cm @param {number} t
   */
  async sendConfirm(b, token, r, hh, picks, to, skip, cm, t) {
    const { entry, season } = r;
    const names = [hh.k[0], ...hh.k.slice(1).filter((/** @type {any} */ k) => picks.includes(k.p))].map((/** @type {any} */ k) => String(k.n));
    const link = `${GP_PAGE}#edit=${entry.id}.${token}.${b.key}`;
    // "This wasn't me" (gpnotme.js): the family marked signed up, and a link only this email carries.
    const notMe = await this.grandPrix().notMe?.issue({ signup: entry.id, hh, names: [hh.k[0], ...hh.k.slice(1).filter((/** @type {any} */ k) => picks.includes(k.p))].map((/** @type {any} */ k) => String(k.n)) }) || '';
    // The typed racers' race sheets, made in the page, come here only when the parent typed no
    // email of their own (the family's address is the one their confirmation goes to). The
    // brothers' and sisters' sheets are made by the print job and mailed to this address too.
    const files = !skip && b.sheets !== undefined ? cleanSheets(b.sheets) : null;
    const asked = !skip && b.sheets !== undefined;
    const esc = (/** @type {string} */ s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const namesLine = `Signed up: ${names.join(', ')}.`;
    const row = `<tr><td style="padding:16px 20px 0;font-size:16px;font-family:Arial,Helvetica,sans-serif"><b>${esc(namesLine)}</b></td></tr>`;
    const marker = '<tr><td style="padding:16px">';
    const ics = icsFor(season, { build: entry.build, cars: entry.cars.map((/** @type {any} */ c) => c.n), now: t });
    const send = (/** @type {boolean} */ attach) => {
      const m = gpMail({ season, cars: entry.cars, build: entry.build, link, changed: false, sheets: asked ? (attach ? 'attached' : 'download') : null, notMe });
      const html = m.html.includes(marker) ? m.html.replace(marker, `${row}\n${marker}`) : m.html.replace('</body>', `<p>${esc(namesLine)}</p></body>`);
      return cm.graph('POST', `/users/${encodeURIComponent(cm.from())}/sendMail`, {
        saveToSentItems: false,   // the private link and the names are not left in the shared mailbox
        message: withBcc({
          subject: m.subject,
          body: { contentType: 'html', content: html },
          toRecipients: to.map((/** @type {string} */ address) => ({ emailAddress: { address } })),
          attachments: [
            { '@odata.type': '#microsoft.graph.fileAttachment', name: `grand-prix-${season.season}.ics`, contentType: 'text/calendar', contentBytes: btoa(ics) },
            ...(attach && files ? sheetAttachments(files) : []),
          ],
        }),
      });
    };
    let res = await send(Boolean(files));
    let sheetsHow = files ? 'attached' : asked ? 'download' : 'none';
    if (!res.ok && files) { res = await send(false); sheetsHow = 'download'; }
    if (!res.ok) { this.count('failed'); this.log(`[gplookup] a confirmation was not sent (${res.status})`); return json({ mailed: 'failed', to: [] }); }
    this.count('confirms');
    return json({ mailed: 'sent', to: to.map(maskEmail), sheets: sheetsHow });
  }

  /** The cron: the index deleted once sign-ups close or it goes stale. */
  async purge() {
    // A used (or bound) household token's mark goes once the token itself has run out.
    for (const [k, v] of await this.storage.list({ prefix: 'gplookup:used:' })) if (!(this.now() < (v?.x ?? 0))) await this.storage.delete(k);
    const { season } = await this.grandPrix().season();
    if (this.now() >= closesAt(season)) { await this.dropIndex(); await this.nicknames.drop(); return; }
    const meta = await this.storage.get('gplookup:meta');
    if (meta && !(this.now() - meta.at < this.staleMs())) await this.dropIndex();
    if (await this.needsIndex()) await this.askForRoster();
  }
}

/** @param {import('./registry.js').Registry} registry @param {any} core the SyncCore */
export function mountGpLookup(registry, core) {
  const g = () => core.gpLookup;
  registry.add('POST', '/v1/grandprix/lookup', 'public', async ({ body, ip }) => g().lookup(await body(GP_LOOKUP_BODY_MAX), ip));
  registry.add('POST', '/v1/grandprix/lookup/confirm', 'public', async ({ body, request, ip }) => g().confirm(await body(GP_SHEETS_BODY_MAX), request.headers.get('X-GP-Token'), ip));
  registry.add('GET', '/v1/grandprix/lookup/status', 'session', async () => json(await g().status()));
  // The leaders' "Refresh the family list": one roster read soon, through the stations' read clock.
  // In batch mode nothing can be read now: the list comes with Tuesday's roster (IP-20261216-03).
  registry.add('POST', '/v1/grandprix/lookup/refresh', 'session', async () => json(g().batchOn() ? { asked: false, reason: 'batch' } : { asked: await g().askForRoster(true) }));
  mountGpNicknames(registry, () => g().nicknames);   // GET/PUT /v1/grandprix/nicknames: a family's own, sealed
}
