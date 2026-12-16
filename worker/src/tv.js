// @ts-check
// Send to a TV (owner 2026-12-09: "a way to cast them easily to a TV and not
// have to leave the phone open"; docs/SEND-TO-TV.md, routes.md 10.29). A TV
// that is not signed in asks for a pairing (POST /v1/tv/pair, no session) and
// shows its six-digit code; a signed-in phone types that code with the screen
// it picked (POST /v1/tv/approve, session), which mints the TV a FRESH session
// and hands it the display key exactly as a passphrase sign-in does
// (SyncCore.mintSession, SyncCore.displayKey); the TV collects them ONCE
// (POST /v1/tv/collect {pairId}, no session) and opens the screen.
//
// Pairings live in MEMORY only (a Worker restart forgets them: the TV then
// gets 404 and asks for a new code). No storage write but the session's own
// last-used day and the change-log entry. Nothing here ever logs a code, a
// pairId or a session. The screens are shared/sendToTv.js TV_SCREENS.

import { randomBytes, toBase64Url } from './crypto.js';
import { fail, json } from './http.js';
import { netOf } from './netof.js';
import { TV_PAIR_TTL_MS, isTvCode, isTvPairId, isTvScreen, tvCodeFrom } from '../../shared/sendToTv.js';

/** Live pairings at once from one network. */
export const TV_PAIRS_PER_NET = 5;
/** Live pairings at once from everywhere. */
export const TV_PAIRS_MAX = 30;
/** New pairings an hour from one network. */
export const TV_PAIRS_PER_HOUR = 60;
const HOUR_MS = 60 * 60 * 1000;
/** Wrong codes within TV_WRONG_WINDOW_MS that lock approving (Cast's join rule). */
export const TV_WRONG_MAX = 20;
export const TV_WRONG_WINDOW_MS = 10 * 60 * 1000;
/** How long approving stays locked after TV_WRONG_MAX wrong codes. */
export const TV_LOCK_MS = 10 * 60 * 1000;

/**
 * @typedef {{ pairId: string, code: string, net: string, expiresAt: number, taken: boolean,
 *   approved: null | { session: string, displayKey: string, screen: string } }} Pairing
 */

/** A six-digit code from random bytes (no modulo bias worth a thought: 2^32 over 10^6). */
function sixDigits() {
  const b = randomBytes(4);
  const n = ((b[0] << 24) >>> 0) + (b[1] << 16) + (b[2] << 8) + b[3];
  return String(n % 1_000_000).padStart(6, '0');
}

export class TvPairing {
  /** @param {{ now: () => number }} deps */
  constructor({ now }) {
    this.now = now;
    /** pairId -> pairing. @type {Map<string, Pairing>} */
    this.pairs = new Map();
    /** net -> this hour's new pairings. @type {Map<string, { since: number, n: number }>} */
    this.hourly = new Map();
    /** Wrong codes in this window, and until when approving is locked. */
    this.wrong = { since: 0, n: 0, until: 0 };
  }

  /** Drop the pairings past their time, and hourly counts past their hour. */
  prune() {
    const t = this.now();
    for (const [id, p] of this.pairs) if (p.expiresAt <= t) this.pairs.delete(id);
    for (const [net, h] of this.hourly) if (t - h.since >= HOUR_MS) this.hourly.delete(net);
  }

  /** @param {string} code @returns {Pairing | null} */
  byCode(code) {
    for (const p of this.pairs.values()) if (p.code === code) return p;
    return null;
  }

  /**
   * A new pairing for a TV on this address, or the reason it is refused.
   * @param {string} ip
   * @returns {{ ok: true, pairId: string, code: string, expiresAt: string } | { ok: false, status: number, reason: string, message: string }}
   */
  pair(ip) {
    this.prune();
    const t = this.now();
    const net = netOf(ip);
    let mine = 0;
    for (const p of this.pairs.values()) if (p.net === net) mine += 1;
    if (mine >= TV_PAIRS_PER_NET || this.pairs.size >= TV_PAIRS_MAX) {
      return { ok: false, status: 429, reason: 'busy', message: 'Too many TVs are waiting for a code. Wait a few minutes, then refresh.' };
    }
    const h = this.hourly.get(net) || { since: t, n: 0 };
    if (h.n >= TV_PAIRS_PER_HOUR) {
      return { ok: false, status: 429, reason: 'hourly', message: 'This network asked for too many codes this hour. Try again later.' };
    }
    this.hourly.set(net, { since: h.since, n: h.n + 1 });
    let code = sixDigits();
    while (this.byCode(code)) code = sixDigits();
    const pairId = toBase64Url(randomBytes(16));
    const expiresAt = t + TV_PAIR_TTL_MS;
    this.pairs.set(pairId, { pairId, code, net, expiresAt, taken: false, approved: null });
    return { ok: true, pairId, code, expiresAt: new Date(expiresAt).toISOString() };
  }

  /** ms approving stays locked, 0 if it is not. */
  lockedFor() {
    const t = this.now();
    return this.wrong.until > t ? this.wrong.until - t : 0;
  }

  /** Count one wrong code (20 in 10 min lock approving for 10 min). */
  noteWrong() {
    const t = this.now();
    if (t - this.wrong.since > TV_WRONG_WINDOW_MS) this.wrong = { since: t, n: 0, until: this.wrong.until };
    this.wrong.n += 1;
    if (this.wrong.n >= TV_WRONG_MAX) this.wrong = { since: t, n: 0, until: t + TV_LOCK_MS };
  }

  /**
   * The waiting pairing with this code, ready to approve, or null (a wrong
   * code is counted). A pairing already approved is not found again. A TV
   * that paired from another network than the approving phone's is
   * 'different-network' (IP-20261216-05) unless the phone confirmed it: the
   * code is NOT taken and nothing is counted, so the phone may ask again.
   * @param {string} code
   * @param {string} net  the approving phone's network (netOf)
   * @param {boolean} [confirmed]  the phone said yes to a TV on another network
   * @returns {Pairing | null | 'different-network'}
   */
  find(code, net, confirmed = false) {
    this.prune();
    const p = isTvCode(code) ? this.byCode(code) : null;
    if (!p || p.taken) { this.noteWrong(); return null; }
    if (p.net !== net && !confirmed) return 'different-network';
    p.taken = true;   // before anything is awaited: two phones with one code approve once
    return p;
  }

  /**
   * The TV's answer: still waiting, the approval ONCE (then the pairing is
   * gone), or null when there is no such pairing (expired or never made).
   * @param {unknown} pairId
   */
  collect(pairId) {
    this.prune();
    const p = isTvPairId(pairId) ? this.pairs.get(pairId) : undefined;
    if (!p) return null;
    if (!p.approved) return { waiting: true };
    this.pairs.delete(p.pairId);
    return { ...p.approved };
  }
}

/** @param {import('./registry.js').Registry} registry @param {any} core the SyncCore */
export function mountTv(registry, core) {
  registry.add('POST', '/v1/tv/pair', 'public', async ({ ip }) => {
    const r = core.tv.pair(ip);
    if (!r.ok) return fail(r.message, r.status, { reason: r.reason });
    return json({ pairId: r.pairId, code: r.code, expiresAt: r.expiresAt });
  });

  registry.add('POST', '/v1/tv/approve', 'session', async ({ body, request, ip }) => {
    const b = await body();
    if (!isTvScreen(b?.screen)) return fail('Pick one of the screens.', 400, { reason: 'bad-screen' });
    const locked = core.tv.lockedFor();
    if (locked) return fail('Too many wrong codes. Wait a few minutes, then try again.', 429, { reason: 'locked', retryAfterSec: Math.ceil(locked / 1000) });
    const p = core.tv.find(tvCodeFrom(b?.code), netOf(ip), b?.confirmNetwork === true);
    if (p === 'different-network') {
      return fail('This TV is on a different network from your phone.', 409, { reason: 'different-network' });
    }
    if (!p) return fail('no-code', 404, { reason: 'no-code' });
    // The code was taken above; anything failing before the approval is in place gives
    // it back (IP-20261216-13), so the TV's code works again and is not counted wrong.
    try {
      const auth = await core.storage.get('auth');
      if (!auth) { p.taken = false; return fail('The sync service has no passphrase yet. Finish its setup first.', 503); }
      // The same session and display key a passphrase sign-in hands a screen (sync.js loginChecked).
      p.approved = { session: await core.mintSession(auth.epoch), displayKey: await core.displayKey(), screen: b.screen };
    } catch (e) {
      p.taken = false;
      throw e;
    }
    await core.logChange(request, {}, { what: 'tv', keys: ['paired'], after: { screen: b.screen }, undoable: false });
    return json({ ok: true });
  });

  registry.add('POST', '/v1/tv/collect', 'public', async ({ body }) => {
    const b = await body();
    const r = core.tv.collect(b?.pairId);
    if (!r) return fail('That code has run out. The TV will show a new one.', 404, { reason: 'expired' });
    return json(r);
  });
}
