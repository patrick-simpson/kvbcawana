// @ts-check
// The Grand Prix print and sheet jobs, from the browser (owner 2026-12-11; worker/src/gpjobs.js,
// routes.md 10.33). Three calls, each best effort: they never throw, and a Worker without the
// print token (503 `not-configured`) leaves the sign-up exactly as it was.
//
//   gpPrintJob   after a NEW sign-up (once; the Worker refuses a second): the copier stack (a
//                cover and the leaders' race sheets, shared/gpStack.js) made HERE, plus the typed
//                racers' names and the typed email for the leaders' spreadsheet, sealed with a
//                fresh AES-256-GCM key and uploaded. The key goes to the Worker only with "send",
//                in memory on its way to the print job (as the Print tool's does). Brothers and
//                sisters picked from the family on file are only masks here: the household token
//                lets the Worker add their names, sealed with the same key, for the same job.
//   gpUpdateJob  after a change: the names again (no PDF) so the spreadsheet's rows and the Drive
//                copies follow, and the picks of racers just tapped. The Worker alone decides
//                whether race sheets print (a car never printed). A cancel needs nothing from here: the Worker sends it.
//   gpLeaderPrint  a leader's own stack of chosen racers (the leaders' card), the same cover.
//
// `call(method, path, body)` sends JSON and answers {status, body}; the page's is `gpCall(api, token)`.

import { GP_LEADER_PAGES_MAX, GP_STACK_PAGES_MAX, stackPdf } from './gpStack.js';

/** The base64 characters per uploaded piece (the Worker's GP_JOB_PART_CHARS). */
export const GP_JOB_PART_CHARS = 96 * 1024;

/** @param {Uint8Array} bytes */
function b64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
/** @param {Uint8Array} bytes */
const b64url = (bytes) => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/**
 * Seal a job: JSON in, base64 of 12-byte IV + AES-256-GCM ciphertext out, and the key (base64url,
 * 43 characters). The print job (scripts/grandprix/gp-jobs.mjs openSealed) opens exactly this.
 * @param {any} payload
 */
export async function sealJob(payload) {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(payload))));
  const out = new Uint8Array(12 + ct.length);
  out.set(iv); out.set(ct, 12);
  return { wire: b64(out), key: b64url(raw) };
}

/**
 * The page's `call`: JSON to the Worker with the sign-up's X-GP-Token.
 * @param {string} api e.g. '/api' @param {string} [token] @param {typeof fetch} [fetchFn]
 */
export function gpCall(api, token, fetchFn = fetch) {
  return async (/** @type {string} */ method, /** @type {string} */ path, /** @type {any} */ body) => {
    try {
      const res = await fetchFn(`${api}${path}`, {
        method, credentials: 'omit', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', ...(token ? { 'X-GP-Token': token } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      let parsed = null;
      try { parsed = await res.json(); } catch { /* no body */ }
      return { status: res.status, body: parsed };
    } catch {
      return { status: 0, body: null };
    }
  };
}

/** The words for an answer (the page shows none of them unless it wants to). @param {{ status: number, body: any }} r */
function outcome(r) {
  if (r.status === 503) return 'off';
  if (r.status === 409 && r.body?.reason === 'printed') return 'printed';
  if (r.status === 429) return 'busy';
  return 'failed';
}

/**
 * Upload a sealed job and send it. @param {(m: string, p: string, b?: any) => Promise<{ status: number, body: any }>} call
 * @param {string} startPath @param {any} start @param {any} payload @param {any} [sendExtra]
 * @returns {Promise<'sent' | 'off' | 'printed' | 'busy' | 'failed'>}
 */
async function upload(call, startPath, start, payload, sendExtra = {}) {
  try {
    const { wire, key } = await sealJob(payload);
    const s = await call('POST', startPath, { ...start, chars: wire.length });
    if (s.status !== 200 || !s.body?.id) return outcome(s);
    const { id, upload: up, parts } = s.body;
    for (let n = 0; n < parts; n += 1) {
      const p = await call('PUT', `/v1/grandprix/jobs/${id}/${n}`, { upload: up, d: wire.slice(n * GP_JOB_PART_CHARS, (n + 1) * GP_JOB_PART_CHARS) });
      if (p.status !== 200) return outcome(p);
    }
    const sent = await call('POST', `/v1/grandprix/jobs/${id}/send`, { upload: up, key, ...sendExtra });
    return sent.status === 200 ? 'sent' : outcome(sent);
  } catch {
    return 'failed';
  }
}

/**
 * The typed racers (with their car numbers) and the masked ones (a pick and their place).
 * A masked racer's `sib` in the record is their SEALED name, which says nothing here, so the picks come beside it.
 * @param {any[]} racers the record's racers, in the sign-up's order @param {any[]} cars the Worker's answer's cars, same order
 * @param {(string | undefined)[]} [picks] per racer: the pick of one tapped from the family on file
 */
export function splitRacers(racers, cars, picks = []) {
  /** @type {{ i: number, first: string, last: string, league: string, pays: boolean, car: number | null }[]} */
  const typed = [];
  /** @type {{ pick: string, i: number }[]} */
  const sibs = [];
  racers.forEach((r, i) => {
    const car = cars[i];
    if (!r || !car) return;
    if (r.sib) { if (picks[i]) sibs.push({ pick: String(picks[i]), i }); return; }
    typed.push({ i, first: String(r.first || ''), last: String(r.last || ''), league: car.league, pays: Boolean(car.fee), car: typeof car.n === 'number' ? car.n : null });
  });
  return { typed, sibs };
}

/**
 * After a NEW sign-up: the copier stack and the spreadsheet's rows. Never throws.
 * @param {{ call: (m: string, p: string, b?: any) => Promise<{ status: number, body: any }>, id: string, season: any,
 *   kit: { PDFLib: any, fontkit: any, qrcode: any, fonts: any }, racers: any[], cars: any[], at?: string, picks?: (string | undefined)[], email?: string, household?: string, now?: Date }} o
 */
export async function gpPrintJob({ call, id, season, kit, racers, cars, at, picks = [], email = '', household = '', now = new Date() }) {
  try {
    const { typed, sibs } = splitRacers(racers, cars, picks);
    const total = typed.length + sibs.length;
    if (!total) return 'failed';
    const pdf = await stackPdf({ ...kit, season, racers: typed, sheets: total, now });
    const pages = 1 + typed.length;
    if (pages + sibs.length > GP_STACK_PAGES_MAX) return 'failed';
    const payload = { v: 1, kind: 'print', racers: typed.map(({ i, first, last }) => ({ i, first, last })), email: String(email || ''), pdf: b64(pdf) };
    // `typed`: the places of the racers whose sheets are in this stack, so the leaders' card can say which are not.
    return upload(call, '/v1/grandprix/jobs', { signup: id, kind: 'print', pages: pages + sibs.length }, payload,
      { cars: cars.map((c) => c.n ?? null), at, ...(household && sibs.length ? { household, sibs } : {}) });
  } catch {
    return 'failed';
  }
}

/**
 * After a CHANGE: the names for the rows, and for the race sheets of racers the Worker finds were
 * never printed. `prev[i]`: the car number racer i had before the change (null for a racer just
 * added), so a racer whose league changed keeps their row's names; `kept[i]`: racer i was in the
 * sign-up before without a number ("given at check-in"). `picks` and `household`: racers
 * just tapped from the family on file, as gpPrintJob sends them. `at`: the answer's `changedAt`, the very
 * sign-up these racers are (racers without a number look alike).
 * @param {{ call: (m: string, p: string, b?: any) => Promise<{ status: number, body: any }>, id: string, racers: any[], cars: any[], at?: string, prev?: (number | null)[], kept?: boolean[], picks?: (string | undefined)[], email?: string, household?: string }} o
 */
export async function gpUpdateJob({ call, id, racers, cars, at, prev = [], kept = [], picks = [], email = '', household = '' }) {
  try {
    const { sibs } = splitRacers(racers, cars, picks);
    const list = racers.map((r, i) => (r && cars[i] ? {
      i, prev: typeof prev[i] === 'number' ? prev[i] : null, ...(kept[i] ? { kept: true } : {}),
      ...(r.sib ? { sib: true } : { first: String(r.first || ''), last: String(r.last || '') }),
    } : null)).filter(Boolean);
    return upload(call, '/v1/grandprix/jobs', { signup: id, kind: 'update', pages: 0 }, { v: 1, kind: 'update', racers: list, email: String(email || '') },
      { cars: cars.map((c) => c.n ?? null), at, ...(household && sibs.length ? { household, sibs } : {}) });
  } catch {
    return 'failed';
  }
}

/**
 * A leader's stack: the chosen racers ({first, last, league, pays, car, signup, i, at}), the same cover. The
 * Worker hears whose sheets they are (sign-up, car number, place, the sign-up's `changedAt`; no name). `call`
 * is the leaders' signed-in one (the settings page's syncAuthed).
 * @param {{ call: (m: string, p: string, b?: any) => Promise<{ status: number, body: any }>, season: any, kit: any, racers: any[], now?: Date }} o
 */
export async function gpLeaderPrint({ call, season, kit, racers, now = new Date() }) {
  try {
    if (!racers.length || racers.length + 1 > GP_LEADER_PAGES_MAX) return 'failed';
    const pdf = await stackPdf({ ...kit, season, racers, sheets: racers.length, now });
    return upload(call, '/v1/grandprix/jobs/leader', { kind: 'leader', pages: racers.length + 1, cars: racers.map(({ signup, car, i, at }) => ({ signup, n: car ?? null, i, at })) }, { v: 1, kind: 'leader', pdf: b64(pdf) });
  } catch {
    return 'failed';
  }
}
