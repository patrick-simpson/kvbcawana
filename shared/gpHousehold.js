// @ts-check
// The Grand Prix sign-up's sibling suggestions (owner 2026-12-11; docs/GRAND-PRIX-HOUSEHOLD-LOOKUP.md,
// routes.md 10.31): the pure rules the page and the Worker share, and the seal a sibling's
// full name travels in.
//
//   the page    asks once a whole first name and the first GP_LAST_PREFIX letters of the last
//               name are typed (lookupReady; owner 2026-12-11: "after I typed in Olivia sim it
//               should have done that"), and shows what the Worker sends: the child's own last
//               name and league (only when exactly one child matches), masked first names
//               ("M···n"), masked emails ("mad···@gmail.com"). It never sees more.
//   the Worker  builds every mask itself (maskFirst, maskEmail) and seals each sibling's full
//               name and age to the Grand Prix leaders' key (sealSibling) when it builds the
//               index, so only a leader's browser (openSibling, the GP key ring) reads them.
//
// The sibling seal: ECIES to the Grand Prix public key, a fresh P-256 key per seal, ECDH
// x-coordinate, HKDF-SHA256(salt = epk || SHA-256(gpPub), info GP_SIB_INFO), AES-256-GCM, a
// random 96-bit IV, AAD GP_SIB_AAD || kid || epk, the JSON padded to GP_SIB_PAD bytes.

import { base64ToBytes, bytesToBase64, concatBytes, fingerprint, kidOf, pad, randomBytes, unpad, utf8 } from './cloud-crypto.js';
import { nicknameVariants } from './nicknames.js';

export const GP_SIB_INFO = 'kvbc-gp-sibling-v1';
export const GP_SIB_AAD = 'gps1:';
/** Every sealed sibling is this many bytes before AES-GCM. */
export const GP_SIB_PAD = 256;
/** The most siblings one answer carries. */
export const GP_LOOKUP_SIBLINGS_MAX = 8;
/** The shortest first and last name (letters) the lookup takes. */
export const GP_NAME_MIN = 2;
/** The letters of the last name a lookup is keyed by: the page asks once this many are typed. */
export const GP_LAST_PREFIX = 3;
/** The longest email address taken (RFC 5321's path limit). */
export const GP_LOOKUP_EMAIL_MAX = 254;
/** The mask's fixed middle: always three dots, whatever the length hidden. */
export const GP_MASK = '···';
/** Mail providers whose domain is shown in a masked email; any other domain is hidden too. */
export const GP_EMAIL_MASK_DOMAINS = Object.freeze([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'hotmail.com', 'outlook.com', 'live.com', 'msn.com',
  'icloud.com', 'me.com', 'mac.com', 'aol.com', 'comcast.net', 'verizon.net', 'att.net', 'sbcglobal.net',
  'protonmail.com', 'proton.me', 'gmx.com', 'mail.com', 'myfairpoint.net', 'roadrunner.com', 'charter.net', 'spectrum.net',
]);

const EMAIL_RE = /^[^\s@<>,;:"()[\]\\]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/;

/** An email address trimmed and lower-cased, or '' when it is not one. @param {unknown} v */
export function normalizeEmail(v) {
  const s = String(v ?? '').trim().toLowerCase();
  return s.length <= GP_LOOKUP_EMAIL_MAX && EMAIL_RE.test(s) ? s : '';
}

/**
 * A name as the lookup keys it: accents dropped, lower case, letters only ("O'Brien" -> "obrien",
 * "Mary Ann" -> "maryann", "Zoë" -> "zoe"). @param {unknown} v
 */
export function normalizeName(v) {
  return String(v ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');
}

/**
 * Does this look like a whole first and last name (the page asks only then)? Both at least
 * GP_NAME_MIN letters, only letters, spaces, hyphens, apostrophes and periods, no trailing
 * hyphen or apostrophe (still typing). @param {unknown} first @param {unknown} last
 */
export function nameLooksComplete(first, last) {
  const ok = (/** @type {unknown} */ v) => {
    const s = String(v ?? '').trim();
    return s.length <= 40 && /^[\p{L}][\p{L} .'’-]*$/u.test(s) && !/[-'’]$/.test(s) && normalizeName(s).length >= GP_NAME_MIN;
  };
  return ok(first) && ok(last);
}

/**
 * Is there enough to ask (the page, after a pause in typing)? A whole-looking first name and at
 * least GP_LAST_PREFIX letters of the last name. @param {unknown} first @param {unknown} last
 */
export function lookupReady(first, last) {
  return nameLooksComplete(first, last) && normalizeName(last).length >= GP_LAST_PREFIX;
}

/**
 * The first names a roster child is found under (the Worker, at index time): the real name
 * (exact: true) and every common nickname of it, both ways (exact: false).
 * @param {unknown} first @returns {Map<string, boolean>} name -> exact
 */
export function firstForms(first) {
  const f = normalizeName(first);
  /** @type {Map<string, boolean>} */
  const out = new Map();
  if (f.length < GP_NAME_MIN) return out;
  out.set(f, true);
  for (const v of nicknameVariants(f)) if (!out.has(v)) out.set(v, false);
  return out;
}

/**
 * The index key for a first name (as typed, or one of firstForms) and a last name: the first
 * GP_LAST_PREFIX letters of the last name only, so "Olivia Sim" and "Olivia Simpkins" ask the
 * same box (the Worker then keeps only the children whose last name starts with what was
 * typed). null when either is too short.
 * @param {unknown} first @param {unknown} last
 */
export function lookupKey(first, last) {
  const f = normalizeName(first); const l = normalizeName(last);
  if (f.length < GP_NAME_MIN || l.length < GP_NAME_MIN) return null;
  return `n|${f}|${l.slice(0, GP_LAST_PREFIX)}`;
}

/**
 * A first name as the page may show it: the first and last letter with three dots between
 * ("Madison" -> "M···n"); one or two letters show the first only ("Jo" -> "J···").
 * @param {unknown} name
 */
export function maskFirst(name) {
  const letters = Array.from(String(name ?? '').trim());
  if (!letters.length) return '';
  return letters.length <= 2 ? `${letters[0].toUpperCase()}${GP_MASK}` : `${letters[0].toUpperCase()}${GP_MASK}${letters[letters.length - 1]}`;
}

/**
 * A brother's, sister's or parent's last name as the page may show it (owner 2026-12-11, after
 * "Caleb Simpkins" offered other families' children as "… Simpkins"): in full only when it is the
 * family name the parent typed (the matched child's own last name); any other last name is
 * masked like a first name ("Davis" -> "D···s"), so no other family's surname is shown.
 * @param {unknown} last @param {unknown} familyLast
 */
export function maskLast(last, familyLast) {
  const l = String(last ?? '').trim();
  return normalizeName(l) && normalizeName(l) === normalizeName(familyLast) ? l : maskFirst(l);
}

/**
 * A last name's parts, normalized: the whole name and each hyphen- or space-separated part of
 * at least GP_NAME_MIN letters ("Smith-Jones" -> smithjones, smith, jones). @param {unknown} last
 */
export function surnameParts(last) {
  const out = new Set();
  const whole = normalizeName(last);
  if (whole) out.add(whole);
  for (const p of String(last ?? '').split(/[-\s\u2010-\u2015]+/)) { const n = normalizeName(p); if (n.length >= GP_NAME_MIN) out.add(n); }
  return out;
}

/**
 * Could two last names be one family's (the fallback sibling rule, without TwoTimTwo's
 * household)? The same name, or one part in common, so "Smith-Jones" goes with "Smith" or
 * "Jones" and never with "Davis". @param {unknown} a @param {unknown} b
 */
export function surnamesMatch(a, b) {
  const pa = surnameParts(a);
  for (const p of surnameParts(b)) if (pa.has(p)) return true;
  return false;
}

/**
 * An email as the page may show it: the first three letters of the part before the @ (one
 * letter when that part is under four), three dots, then the domain for a common provider
 * ("mad···@gmail.com") or three dots for any other ("mad···@···"). '' when it is not an email.
 * @param {unknown} email
 */
export function maskEmail(email) {
  const e = normalizeEmail(email);
  if (!e) return '';
  const at = e.lastIndexOf('@');
  const local = e.slice(0, at); const domain = e.slice(at + 1);
  const head = local.length >= 4 ? local.slice(0, 3) : local.slice(0, 1);
  return `${head}${GP_MASK}@${GP_EMAIL_MASK_DOMAINS.includes(domain) ? domain : GP_MASK}`;
}

/**
 * Whole years old on a day, from a TwoTimTwo birthdate (M/D/YYYY, the export's form, or
 * YYYY-MM-DD). null when the birthdate does not read.
 * @param {unknown} birthdate @param {string} onDate YYYY-MM-DD
 */
export function ageOn(birthdate, onDate) {
  const t = String(birthdate ?? '').trim();
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t);
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  const on = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(onDate || ''));
  if ((!slash && !iso) || !on) return null;
  const [y, m, d] = slash ? [+slash[3], +slash[1], +slash[2]] : [+(iso?.[1] ?? 0), +(iso?.[2] ?? 0), +(iso?.[3] ?? 0)];
  const real = new Date(Date.UTC(y, m - 1, d));
  if (real.getUTCFullYear() !== y || real.getUTCMonth() !== m - 1 || real.getUTCDate() !== d) return null;
  const [oy, om, od] = [+on[1], +on[2], +on[3]];
  const age = oy - y - (om < m || (om === m && od < d) ? 1 : 0);
  return age >= 0 && age < 120 ? age : null;
}

/** @param {Uint8Array} raw */
async function importPublic(raw) {
  return crypto.subtle.importKey('raw', /** @type {Uint8Array<ArrayBuffer>} */ (raw), { name: 'ECDH', namedCurve: 'P-256' }, true, []);
}

/** @param {string} kid @param {Uint8Array} epk */
const sibAad = (kid, epk) => concatBytes(utf8(GP_SIB_AAD), utf8(kid), epk);

/** @param {ArrayBuffer} shared @param {Uint8Array} epk @param {Uint8Array} fp @param {KeyUsage} use */
async function sibKey(shared, epk, fp, use) {
  const hk = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: concatBytes(epk, fp), info: utf8(GP_SIB_INFO) }, hk,
    { name: 'AES-GCM', length: 256 }, false, [use]);
}

/**
 * Seal a sibling ({first, last, age}) to the Grand Prix public key (the Worker, at index time).
 * null when it cannot be sealed.
 * @param {string} gpPub raw public key, base64 @param {{ first: string, last: string, age: number | null }} record
 * @returns {Promise<{ v: 1, kid: string, epk: string, iv: string, ct: string } | null>}
 */
export async function sealSibling(gpPub, record) {
  try {
    const raw = base64ToBytes(gpPub);
    const json = utf8(JSON.stringify(record));
    if (!raw || raw.length !== 65 || json.length > GP_SIB_PAD - 4) return null;
    const kid = await kidOf(raw);
    const pair = /** @type {CryptoKeyPair} */ (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']));
    const epk = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
    const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: await importPublic(raw) }, pair.privateKey, 256);
    const key = await sibKey(shared, epk, await fingerprint(raw), 'encrypt');
    const iv = randomBytes(12);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: sibAad(kid, epk) }, key, pad(json, GP_SIB_PAD)));
    return { v: 1, kid, epk: bytesToBase64(epk), iv: bytesToBase64(iv), ct: bytesToBase64(ct) };
  } catch {
    return null;
  }
}

/** Is this a sealed sibling on the wire? @param {any} w */
export function isSiblingWire(w) {
  return Boolean(w && w.v === 1 && typeof w.kid === 'string' && /^[0-9a-f]{16}$/.test(w.kid)
    && typeof w.epk === 'string' && w.epk.length === 88 && typeof w.iv === 'string' && w.iv.length === 16
    && typeof w.ct === 'string' && w.ct.length === Math.ceil((GP_SIB_PAD + 16) / 3) * 4);
}

/**
 * Open a sealed sibling with the Grand Prix key ring (a leader's browser). null when it will not open.
 * @param {{ privateKey: CryptoKey, publicKey: string, kid: string }} ring @param {any} wire
 * @returns {Promise<{ first: string, last: string, age: number | null } | null>}
 */
export async function openSibling(ring, wire) {
  try {
    if (!isSiblingWire(wire) || wire.kid !== ring.kid) return null;
    const epk = /** @type {Uint8Array} */ (base64ToBytes(wire.epk));
    const iv = /** @type {Uint8Array} */ (base64ToBytes(wire.iv));
    const ct = /** @type {Uint8Array} */ (base64ToBytes(wire.ct));
    const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: await importPublic(epk) }, ring.privateKey, 256);
    const key = await sibKey(shared, epk, await fingerprint(ring.publicKey), 'decrypt');
    const pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: /** @type {Uint8Array<ArrayBuffer>} */ (iv), additionalData: sibAad(ring.kid, epk) }, key, /** @type {Uint8Array<ArrayBuffer>} */ (ct)));
    if (pt.length !== GP_SIB_PAD) return null;
    const json = unpad(pt);
    const rec = json ? JSON.parse(new TextDecoder().decode(json)) : null;
    return rec && typeof rec.first === 'string' && typeof rec.last === 'string' ? rec : null;
  } catch {
    return null;
  }
}
