// @ts-check
// The Grand Prix sign-up's two sealed copies (docs/GRAND-PRIX-SIGNUP.md), made and opened
// ONLY in browsers, on shared/cloud-crypto.js. The Worker never seals or opens anything here.
//
//   leaders' copy  ECIES to the Grand Prix key's public half: a fresh ephemeral P-256 key per
//                  seal, ECDH x-coordinate, HKDF-SHA256(salt = epk || SHA-256(gpPub), info
//                  "kvbc-gp-leaders-v1"), AES-256-GCM, a random 96-bit IV, AAD "gpl1:" ||
//                  signupId || kid || epk. Padded to GP_PAD bytes.
//   parent's copy  AES-256-GCM with a random 32-byte key that lives ONLY in the private
//                  link's #fragment, AAD "gpp1:" || signupId. Padded to GP_PAD bytes.
//   the GP key     ECDH P-256. Its private JWK is sealed to the church's HISTORY key with
//                  sealDocument (kind "grandprix-key"), so only a browser that typed the
//                  passphrase (and unwrapped the history key) can open it, and a passphrase
//                  change (which re-wraps the history key) keeps it readable.

import {
  base64ToBytes, bytesToBase64, bytesToBase64Url, canonicalJwk, churchNight, concatBytes, fingerprint, generateKeyPair,
  importPrivateKey, keyMatches, keyRing, kidOf, newRowId, openDocument, pad, randomBytes, sealDocument, unpad, utf8,
} from './cloud-crypto.js';
import { GP_PAD, GP_PAD_LEGACY, GP_PAGE, isSecret, isSignupId } from './grandPrix.js';

/** A copy opens at GP_PAD (what is written now) or at the older GP_PAD_LEGACY (sign-ups made before it grew). */
const padOk = (/** @type {number} */ n) => n === GP_PAD || n === GP_PAD_LEGACY;

export const INFO_GP_LEADERS = 'kvbc-gp-leaders-v1';
export const AAD_GP_LEADERS = 'gpl1:';
export const AAD_GP_PARENT = 'gpp1:';
export const GP_KEY_KIND = 'grandprix-key';

/** A new sign-up's id, token and parent key (base64url; 16, 32 and 32 random bytes). */
export function newSignupSecrets() {
  return { id: bytesToBase64Url(randomBytes(16)), token: bytesToBase64Url(randomBytes(32)), key: bytesToBase64Url(randomBytes(32)) };
}

/** The private link. @param {{ id: string, token: string, key: string }} s @param {string} [page] */
export function editLink(s, page = GP_PAGE) {
  return `${page}#edit=${s.id}.${s.token}.${s.key}`;
}

/** The link's fragment read back: {id, token, key} or null. @param {unknown} hash */
export function parseEditHash(hash) {
  const m = /^#?edit=([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(String(hash || '').trim());
  if (!m || !isSignupId(m[1]) || !isSecret(m[2]) || !isSecret(m[3])) return null;
  return { id: m[1], token: m[2], key: m[3] };
}

/** SHA-256 of a token, hex (what the Worker keeps). @param {string} token */
export async function tokenHash(token) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(token)));
  let s = '';
  for (const b of d) s += b.toString(16).padStart(2, '0');
  return s;
}

/** @param {unknown} record */
function padded(record) {
  const json = utf8(JSON.stringify(record));
  if (json.length > GP_PAD - 4) return null;
  return pad(json, GP_PAD);
}

/** @param {Uint8Array} raw */
async function importPublic(raw) {
  return crypto.subtle.importKey('raw', /** @type {Uint8Array<ArrayBuffer>} */ (raw), { name: 'ECDH', namedCurve: 'P-256' }, true, []);
}

/** @param {string} id @param {string} kid @param {Uint8Array} epk */
const leadersAad = (id, kid, epk) => concatBytes(utf8(AAD_GP_LEADERS), utf8(id), utf8(kid), epk);

/** @param {ArrayBuffer} shared @param {Uint8Array} epk @param {Uint8Array} fp @param {KeyUsage} use */
async function leadersKey(shared, epk, fp, use) {
  const hk = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: concatBytes(epk, fp), info: utf8(INFO_GP_LEADERS) }, hk,
    { name: 'AES-GCM', length: 256 }, false, [use]);
}

/**
 * Seal a sign-up for the leaders. null when it cannot be sealed (bad id or key, too big).
 * @param {string} gpPub raw public key, base64 @param {string} id @param {unknown} record
 * @returns {Promise<{ v: 1, kid: string, epk: string, iv: string, ct: string } | null>}
 */
export async function sealForLeaders(gpPub, id, record) {
  try {
    const raw = base64ToBytes(gpPub);
    const body = padded(record);
    if (!raw || raw.length !== 65 || !isSignupId(id) || !body) return null;
    const kid = await kidOf(raw);
    const pair = /** @type {CryptoKeyPair} */ (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']));
    const epk = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
    const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: await importPublic(raw) }, pair.privateKey, 256);
    const key = await leadersKey(shared, epk, await fingerprint(raw), 'encrypt');
    const iv = randomBytes(12);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: leadersAad(id, kid, epk) }, key, body));
    return { v: 1, kid, epk: bytesToBase64(epk), iv: bytesToBase64(iv), ct: bytesToBase64(ct) };
  } catch {
    return null;
  }
}

/**
 * Open a leaders' copy with the Grand Prix key ring. null when it will not open.
 * @param {{ privateKey: CryptoKey, publicKey: string, kid: string }} ring @param {string} id @param {any} wire
 */
export async function openAsLeaders(ring, id, wire) {
  try {
    if (!wire || wire.v !== 1 || wire.kid !== ring.kid || !isSignupId(id)) return null;
    const epk = base64ToBytes(wire.epk); const iv = base64ToBytes(wire.iv); const ct = base64ToBytes(wire.ct);
    if (!epk || epk.length !== 65 || !iv || iv.length !== 12 || !ct) return null;
    const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: await importPublic(epk) }, ring.privateKey, 256);
    const key = await leadersKey(shared, epk, await fingerprint(ring.publicKey), 'decrypt');
    const pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: leadersAad(id, ring.kid, epk) }, key, ct));
    if (!padOk(pt.length)) return null;
    const json = unpad(pt);
    return json ? JSON.parse(new TextDecoder().decode(json)) : null;
  } catch {
    return null;
  }
}

/** @param {string} keyB64u @param {KeyUsage} use */
async function parentKey(keyB64u, use) {
  const raw = isSecret(keyB64u) ? base64ToBytes(keyB64u) : null;
  if (!raw || raw.length !== 32) throw new TypeError('bad key');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [use]);
}

/**
 * Seal the parent's own copy with the link's key. null when it cannot be sealed.
 * @param {string} keyB64u @param {string} id @param {unknown} record
 * @returns {Promise<{ v: 1, iv: string, ct: string } | null>}
 */
export async function sealForParent(keyB64u, id, record) {
  try {
    const body = padded(record);
    if (!body || !isSignupId(id)) return null;
    const iv = randomBytes(12);
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(AAD_GP_PARENT + id) }, await parentKey(keyB64u, 'encrypt'), body));
    return { v: 1, iv: bytesToBase64(iv), ct: bytesToBase64(ct) };
  } catch {
    return null;
  }
}

/** Open the parent's copy. null when it will not open. @param {string} keyB64u @param {string} id @param {any} wire */
export async function openAsParent(keyB64u, id, wire) {
  try {
    if (!wire || wire.v !== 1 || !isSignupId(id)) return null;
    const iv = base64ToBytes(wire.iv); const ct = base64ToBytes(wire.ct);
    if (!iv || iv.length !== 12 || !ct) return null;
    const pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: utf8(AAD_GP_PARENT + id) }, await parentKey(keyB64u, 'decrypt'), ct));
    if (!padOk(pt.length)) return null;
    const json = unpad(pt);
    return json ? JSON.parse(new TextDecoder().decode(json)) : null;
  } catch {
    return null;
  }
}

/**
 * A new Grand Prix key, its private half sealed to the history key (a leader's browser, the
 * first time). Proved before it is returned: the history ring opens it and it matches.
 * @param {string} historyPub @param {{ privateKey: CryptoKey, publicKey: string, kid: string }} historyRing
 * @param {number} [now]
 * @returns {Promise<{ pub: string, kid: string, sealed: any }>}
 */
export async function createGrandPrixKey(historyPub, historyRing, now = Date.now()) {
  const pair = await generateKeyPair();
  const doc = { id: newRowId(), night: churchNight(now), kind: GP_KEY_KIND };
  const wire = await sealDocument(historyPub, { ...doc, record: { jwk: pair.privateJwk } });
  if (!wire) throw new Error('the Grand Prix key could not be sealed');
  const sealed = { ...doc, ...wire };
  const key = { pub: pair.publicKey, kid: pair.kid, sealed };
  if (!(await openGrandPrixKey(historyRing, key))) throw new Error('the new Grand Prix key did not open');
  return key;
}

/**
 * The Grand Prix key ring, opened with the history ring and checked against its public half.
 * null when it will not open or does not match.
 * @param {{ privateKey: CryptoKey, publicKey: string, kid: string }} historyRing
 * @param {{ pub: string, kid: string, sealed: any }} key
 */
export async function openGrandPrixKey(historyRing, key) {
  try {
    if (!key || !key.sealed || key.sealed.kind !== GP_KEY_KIND) return null;
    const rec = await openDocument(historyRing, key.sealed);
    const jwk = rec && canonicalJwk(rec.jwk);
    if (!jwk) return null;
    const privateKey = await importPrivateKey(jwk);
    if (!(await keyMatches(privateKey, key.pub))) return null;
    const ring = await keyRing(privateKey, key.pub);
    return ring.kid === key.kid ? ring : null;
  } catch {
    return null;
  }
}
