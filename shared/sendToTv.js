// @ts-check
// Send to a TV (owner 2026-12-09; docs/SEND-TO-TV.md): the four screens a
// phone can put on a TV, and the pairing code's rules. ONE table, read by the
// sync Worker (through lobby/src/lib/syncSpecs.js and worker/src/tv.js) and by
// the pages that send and show a screen. Pure, no imports: an app that needs
// it gets a byte copy (scripts/family-assets.mjs, site/build.mjs).

/**
 * @typedef {'lobby' | 'projector' | 'classroom' | 'journey'} TvScreenId
 * @typedef {{ id: TvScreenId, words: string, path: string }} TvScreen
 */

/** The screens, in the order a phone lists them. @type {readonly TvScreen[]} */
export const TV_SCREENS = Object.freeze(/** @type {TvScreen[]} */ ([
  { id: 'lobby', words: 'Lobby TV', path: '/lobby/' },
  { id: 'projector', words: 'Projector', path: '/lobby/countdown' },
  { id: 'classroom', words: 'Downstairs classroom', path: '/classroom/' },
  { id: 'journey', words: 'Journey', path: '/journey/' },
]).map((s) => Object.freeze(s)));

/** A pairing (its code) lives this long; the TV then asks for a fresh one. */
export const TV_PAIR_TTL_MS = 10 * 60 * 1000;
/** How often the TV asks whether a phone has approved it. */
export const TV_COLLECT_EVERY_MS = 3000;
/** The TV stops asking for codes after this long with nobody pairing. */
export const TV_PAIR_GIVE_UP_MS = 30 * 60 * 1000;

const CODE_RE = /^\d{6}$/;
const PAIR_ID_RE = /^[A-Za-z0-9_-]{22}$/;

/** @param {unknown} id @returns {id is TvScreenId} */
export function isTvScreen(id) {
  return typeof id === 'string' && TV_SCREENS.some((s) => s.id === id);
}

/** The screen with this id, or null. @param {unknown} id @returns {TvScreen | null} */
export function tvScreen(id) {
  return TV_SCREENS.find((s) => s.id === id) || null;
}

/** A pairing code exactly as the Worker makes it: six digits. @param {unknown} code @returns {code is string} */
export function isTvCode(code) {
  return typeof code === 'string' && CODE_RE.test(code);
}

/**
 * A code as a person types it ("123 456", "123-456", " 123456 ") made into
 * the six digits, or '' when it is not six digits.
 * @param {unknown} raw
 */
export function tvCodeFrom(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  const s = String(raw).replace(/[\s-]/g, '');
  return CODE_RE.test(s) ? s : '';
}

/** A pairing's id: 16 random bytes, url-safe base64 (22 characters). @param {unknown} id @returns {id is string} */
export function isTvPairId(id) {
  return typeof id === 'string' && PAIR_ID_RE.test(id);
}
