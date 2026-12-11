// The TV page (awana.kvbchurch.org/tv/, owner 2026-12-09; docs/SEND-TO-TV.md): its
// pure parts. No imports: the page hands in shared/sendToTv.js and the session
// rules (shared/sync-protocol.js), so this file is tested as it is
// (site/test/tv.test.mjs).

/** The slots every screen reads (lobby/src/lib/syncService.js, displayKey.js). */
export const SESSION_KEY = 'awanaSyncSession.v1';
export const DISPLAY_KEY = 'awanaDisplayKey.v1';

/** "123456" -> "123 456" (read aloud in two halves). @param {unknown} code */
export function formatTvCode(code) {
  const s = String(code ?? '');
  return /^\d{6}$/.test(s) ? `${s.slice(0, 3)} ${s.slice(3)}` : '';
}

/**
 * The screen the address names (`#screen=lobby`), or ''.
 * @param {string} hash  location.hash
 * @param {(id: unknown) => boolean} isTvScreen
 */
export function screenFromHash(hash, isTvScreen) {
  const m = /^#?(?:.*&)?screen=([a-z]+)(?:&|$)/.exec(String(hash || ''));
  return m && isTvScreen(m[1]) ? m[1] : '';
}

/**
 * Is a saved session still good? From the answer to a small signed-in read.
 * @param {{ok: boolean, status: number}} res
 * @returns {'ok' | 'signed-out' | 'unreachable'}
 */
export function sessionVerdict(res) {
  if (res.status === 401) return 'signed-out';
  return res.ok ? 'ok' : 'unreachable';
}

/**
 * What a pairing answer means. The code lasts `ttlMs` by THIS TV's clock (a TV's
 * clock may be off; the Worker's 404 on collect is the last word anyway).
 * @param {{ok: boolean, status: number, body: any}} res  POST /v1/tv/pair
 * @param {{ isTvCode: (code: unknown) => boolean, isTvPairId: (id: unknown) => boolean, now: number, ttlMs: number }} o
 * @returns {{kind: 'code', pairId: string, code: string, expiresAt: number} | {kind: 'wait', words: string}}
 */
export function pairResult(res, { isTvCode, isTvPairId, now, ttlMs }) {
  const b = res.body || {};
  if (res.ok && isTvCode(b.code) && isTvPairId(b.pairId)) return { kind: 'code', pairId: b.pairId, code: b.code, expiresAt: now + ttlMs };
  if (res.status === 429 && b.reason === 'hourly') return { kind: 'wait', words: 'This network asked for too many codes this hour. Try again later.' };
  if (res.status === 429) return { kind: 'wait', words: 'Too many TVs are waiting for a code. This TV tries again in a minute.' };
  if (res.status === 0) return { kind: 'wait', words: 'Could not reach the church’s service. Check this TV’s internet; it keeps trying.' };
  return { kind: 'wait', words: 'The church’s service could not make a code just now. This TV keeps trying.' };
}

/**
 * What a collect answer means.
 * @param {{ok: boolean, status: number, body: any}} res  POST /v1/tv/collect
 * @param {{ isValidSession: (s: unknown) => boolean, isPlausibleDisplayKey: (k: unknown) => boolean, isTvScreen: (id: unknown) => boolean }} rules
 * @returns {{kind: 'waiting'} | {kind: 'expired'} | {kind: 'retry'} | {kind: 'paired', session: string, displayKey: string, screen: string}}
 */
export function collectResult(res, rules) {
  const b = res.body || {};
  if (res.status === 404) return { kind: 'expired' };
  if (!res.ok) return { kind: 'retry' };
  if (b.waiting === true) return { kind: 'waiting' };
  if (rules.isValidSession(b.session) && rules.isTvScreen(b.screen)) {
    return { kind: 'paired', session: b.session, displayKey: rules.isPlausibleDisplayKey(b.displayKey) ? b.displayKey : '', screen: b.screen };
  }
  return { kind: 'retry' };
}

/**
 * What the TV does next, from the time alone.
 * @param {{ startedAt: number, now: number, giveUpMs: number, expiresAt: number }} t  expiresAt 0 = no code yet
 * @returns {'stop' | 'pair' | 'collect'}
 */
export function nextStep({ startedAt, now, giveUpMs, expiresAt }) {
  if (now - startedAt >= giveUpMs) return 'stop';
  if (!expiresAt || now >= expiresAt) return 'pair';
  return 'collect';
}

/**
 * Where to go: the screen's own path on this site, or ''.
 * @param {string} id
 * @param {readonly {id: string, path: string}[]} screens  shared/sendToTv.js TV_SCREENS
 */
export function screenPath(id, screens) {
  const s = screens.find((x) => x.id === id);
  return s ? s.path : '';
}

/** The line under the code, the phone page's address without its scheme. @param {string} origin */
export function sendAddress(origin) {
  return `${String(origin || '').replace(/^https?:\/\//, '')}/tv/send`;
}
