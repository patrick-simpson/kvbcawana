// @ts-check
// The sync service, as a tiny store every part of the page can read: where the
// Worker is, whether this screen is signed in, and when it last synced. App
// mounts useSyncDriver() once (it fetches and applies the state); Settings and
// the slide editor read useSync() and call its actions.

import { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  SYNC_CHANGE_EVENT,
  SYNC_POLL_MS,
  describeBarfBags,
  describeCloudTest,
  loadSyncSession,
  resolveSyncUrl,
  saveSyncSession,
  syncLogin,
  syncLogout,
  syncPublish,
  syncRequest,
  templatePatch,
  wirePayloads,
} from '../lib/syncService.js';
import { normalizeSyncPassphrase, sanitizeTemplate, PASSPHRASE_MIN } from '../lib/syncSpecs.js';
import { backupEveryMs } from '../lib/screenSync.js';
import { saveDisplayKey } from '../lib/displayKey.js';
import { AUTH_PARAMS_PATH, parseAuthParams } from '../../../shared/sync-protocol.js';
import { PBKDF2_ITER, authVerifier, bytesToBase64, deriveAuthKey, randomBytes } from '../../../shared/cloud-crypto.js';
import { historyWrapLanded, lockHistory, rewrapHistoryKey } from '../lib/historyCrypto.js';
import { barfBagsRecord, sendToolJob } from '../lib/toolJobs.js';

/**
 * @typedef {{
 *   url: string|null,
 *   signedIn: boolean,
 *   phase: 'idle'|'syncing'|'ok'|'offline'|'expired',
 *   lastSyncAt: number|null,
 *   template: {savedAt: string, config: Record<string, unknown>}|null,
 *   kid: string|null,
 * }} SyncSnapshot
 */

/** @type {SyncSnapshot} */
let snapshot = {
  url: null,
  signedIn: typeof window !== 'undefined' && Boolean(loadSyncSession()),
  phase: 'idle',
  lastSyncAt: null,
  template: null,
  kid: null,
};
/** @type {Set<() => void>} */
const listeners = new Set();
/** @type {Set<(what: string, payload?: any) => void>} */
const doorbellListeners = new Set();
/** @type {((state: any) => void) | null} */
let applier = null;
let inFlight = /** @type {Promise<void> | null} */ (null);

/** @param {Partial<SyncSnapshot>} patch */
function update(patch) {
  snapshot = { ...snapshot, ...patch };
  listeners.forEach((fn) => fn());
}

/** @param {() => void} fn */
function subscribe(fn) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
const getSnapshot = () => snapshot;

const URL_RETRY_MS = 60 * 1000;
let urlAskedAt = 0;

/** Where the Worker is; resolved once per page load (null until known). */
async function ensureUrl() {
  // An empty answer (sync.json unreachable at boot, nothing remembered) is
  // asked again after URL_RETRY_MS, not kept for the life of the page.
  if (snapshot.url !== null && (snapshot.url || Date.now() - urlAskedAt < URL_RETRY_MS)) return snapshot.url;
  const url = await resolveSyncUrl();
  urlAskedAt = Date.now();
  update({ url });
  return url;
}

/**
 * Fetch the Worker's state and hand it to App's applier. Coalesced: a burst
 * of doorbells is one request.
 */
export function syncNow() {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    const url = await ensureUrl();
    const session = loadSyncSession();
    if (!url || !session) return;
    update({ phase: 'syncing' });
    const res = await syncRequest(url, '/v1/state', { session });
    if (res.status === 401) {
      // The passphrase was changed somewhere: this sign-in no longer counts.
      saveSyncSession('');
      update({ signedIn: false, phase: 'expired' });
      return;
    }
    if (!res.ok || !res.body) { update({ phase: 'offline' }); return; }
    applier?.(res.body);
    update({
      phase: 'ok',
      lastSyncAt: Date.now(),
      template: res.body.template && typeof res.body.template === 'object'
        ? { savedAt: String(res.body.template.savedAt || ''), config: sanitizeTemplate(res.body.template.config) }
        : null,
      kid: typeof res.body.kid === 'string' ? res.body.kid : null,
    });
  })().finally(() => { inFlight = null; });
  return inFlight;
}

/**
 * The Worker's doorbell (useSocket hears it on `awana-sync`). The payload says
 * WHAT changed and nothing else; only known words are acted on.
 * @param {unknown} payload
 */
export function ringSyncDoorbell(payload) {
  const what = payload && typeof payload === 'object' ? /** @type {any} */ (payload).what : null;
  // 'screen' and 'screen-action' name one registered screen (useScreenSync
  // checks the id); they ride the live channel only. 'classroom' is the
  // Sparks remote's (routes.md 10.13), for the downstairs classroom host only.
  // 'scoreboard' carries the game time scoreboard (routes.md 10.17), for the
  // projector and the lobby's score bar (hooks/useScoreboard.js cleans it with shared/scoreboard.js).
  if (!['calendar', 'journey', 'template', 'screen', 'screen-action', 'classroom', 'scoreboard'].includes(what)) return;
  doorbellListeners.forEach((fn) => fn(what, payload));
  if (what === 'template') syncNow();
}

/** @param {(what: string, payload?: any) => void} fn */
export function onSyncDoorbell(fn) {
  doorbellListeners.add(fn);
  return () => { doorbellListeners.delete(fn); };
}

/**
 * App's half: register how the state is applied (through the sanitizing
 * dispatch path and the config store), then keep it fresh.
 * @param {{ handlers: any, dispatch: (event: string, payload: unknown, handlers: any) => unknown,
 *   store?: { config: Record<string, unknown>, overrides: Record<string, unknown>, updateConfig: (patch: Record<string, unknown>) => void } }} deps
 */
export function useSyncDriver({ handlers, dispatch, store }) {
  // A feed that cannot be typed into (OBS, ProPresenter) carries the word in
  // its address: #passphrase=… (or an old link's ?passphrase=…) signs it in
  // once (owner's choice, 2026-10-01; the fragment since 2026-11-09).
  // The word is then taken out of the address bar, so it is not left on
  // screen or in this browser's history; the session is what stays.
  const storeRef = useRef(store);
  useEffect(() => { storeRef.current = store; }, [store]);
  useEffect(() => {
    const word = passphraseFromUrl();
    if (!word) return;
    stripPassphraseFromUrl();
    if (loadSyncSession() || !storeRef.current) return;
    signIn(word, storeRef.current).catch(() => {});
  }, []);

  useEffect(() => {
    applier = (state) => {
      const { settings, slides } = wirePayloads(state);
      if (settings) dispatch('settings', settings, handlers);
      if (slides) dispatch('slides', slides, handlers);
    };
    return () => { applier = null; };
  }, [handlers, dispatch]);

  useEffect(() => {
    let cancelled = false;
    ensureUrl().then(() => { if (!cancelled) syncNow(); });
    // Every SYNC_POLL_MS on the club evening, every 15 minutes otherwise (screenSync.js backupEveryMs).
    /** @type {ReturnType<typeof setTimeout>|undefined} */
    let timer;
    const again = () => { timer = setTimeout(() => { syncNow(); again(); }, backupEveryMs(SYNC_POLL_MS)); };
    again();
    const online = () => syncNow();
    const onChange = () => update({ signedIn: Boolean(loadSyncSession()) });
    window.addEventListener('online', online);
    window.addEventListener(SYNC_CHANGE_EVENT, onChange);
    window.addEventListener('storage', onChange);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener('online', online);
      window.removeEventListener(SYNC_CHANGE_EVENT, onChange);
      window.removeEventListener('storage', onChange);
    };
  }, []);
}

/**
 * Sign in with the passphrase. On success applies the template (only keys this screen
 * has not set itself) and the state.
 * @param {string} passphrase
 * @param {{ config: Record<string, unknown>, overrides: Record<string, unknown>, updateConfig: (patch: Record<string, unknown>) => void, template?: boolean }} store
 */
export async function signIn(passphrase, store) {
  const url = await ensureUrl();
  if (!url) return { ok: false, reason: 'no-service', message: 'There is no sync service yet.' };
  const res = await syncLogin(url, passphrase);
  if (!res.ok) return res;
  /** @type {Record<string, unknown>} */
  const patch = store.template === false ? {} : templatePatch(res.template, store.overrides);
  if (Object.keys(patch).length) store.updateConfig(patch);
  if (res.state) applier?.(res.state);
  update({ signedIn: true, phase: 'ok', lastSyncAt: Date.now(), kid: res.state?.kid ?? null });
  return { ok: true, applied: Object.keys(patch) };
}

export function signOut() {
  syncLogout();
  lockHistory();
  update({ signedIn: false, phase: 'idle' });
}

/**
 * @param {'settings'|'slides'} kind
 * @param {unknown} payload
 */
export async function publishViaSync(kind, payload) {
  const url = await ensureUrl();
  return syncPublish(url, loadSyncSession(), kind, payload);
}

/**
 * One signed-in request to the Worker (the screen registry's routes use it).
 * Never throws; status 0 is unreachable, -1 is not signed in here.
 * @param {string} path
 * @param {{method?: string, body?: unknown, headers?: Record<string, string>}} [opts]
 * @returns {Promise<{ok: boolean, status: number, body: any}>}
 */
export async function syncAuthed(path, opts = {}) {
  const url = await ensureUrl();
  const session = loadSyncSession();
  if (!url || !session) return { ok: false, status: -1, body: null };
  return syncRequest(url, path, { ...opts, session });
}

/** Save these per-screen settings as the template new screens start from. @param {Record<string, unknown>} config */
export async function saveTemplate(config) {
  const url = await ensureUrl();
  const res = await syncRequest(url, '/v1/template', { method: 'PUT', body: { config: sanitizeTemplate(config) }, session: loadSyncSession() });
  if (res.ok && res.body) update({ template: { savedAt: String(res.body.savedAt || ''), config: sanitizeTemplate(res.body.config) } });
  return res.ok
    ? { ok: true }
    : { ok: false, message: res.status === 0 ? 'Could not reach the sync service.' : (res.body?.error || `HTTP ${res.status}`) };
}

/**
 * "Test TwoTimTwo sign-in": the Worker signs in as the church's check-in user
 * and reads the most recent club night's report once (cloud check-in, phase
 * 1), so the test means something on any day. Read-only.
 * @returns {Promise<{ok: boolean, text: string}>}
 */
export async function testCloudCheckin() {
  const url = await ensureUrl();
  if (!url || !loadSyncSession()) return { ok: false, text: 'Sign this screen in with the passphrase first.' };
  return describeCloudTest(await syncRequest(url, '/v1/cloud/read-now', { method: 'POST', body: { test: true }, session: loadSyncSession() }));
}

/**
 * "Print BARF Bag labels": tonight's names (each child who brought a friend,
 * and each named friend), printed as one job. Owner 2026-10-14: the job the
 * Worker queued for the laptop's relay never printed, so the page asks for the
 * list ({list: true}) and seals it to the print stations itself, the way every
 * name tag travels (toolJobs.js). That is the only path since KVBC Awana
 * 10.0.0, which has no relay: no list or no print station prints nothing and
 * says why.
 * @returns {Promise<{ok: boolean, text: string}>}
 */
export async function printBarfBags() {
  const url = await ensureUrl();
  if (!url || !loadSyncSession()) return { ok: false, text: 'Sign this screen in with the passphrase first.' };
  const listed = await syncRequest(url, '/v1/cloud/barf-bags', { method: 'POST', body: { list: true }, session: loadSyncSession() });
  const b = listed.body && typeof listed.body === 'object' ? listed.body : {};
  if (!listed.ok || b.ok !== true) return describeBarfBags(listed);
  // A service older than the list ignored `list` and queued a job for the
  // laptop's relay, which KVBC Awana 10.0.0 no longer runs.
  if (b.listed !== true) return { ok: false, text: 'The sync service is older than this page, so the labels went to a queue nothing reads any more. Nothing printed.' };
  const job = await sendToolJob(barfBagsRecord(b.names, b.bags));
  const summary = { ...b, names: undefined, bags: undefined, listed: undefined };
  if (job.ok) return describeBarfBags({ ok: true, status: 200, body: summary });
  if (job.reason === 'no-station') return { ok: false, text: 'No printing computer is signed in, so nothing printed. Turn the check-in laptop on (KVBC Awana, with the label printer), then press again.' };
  return { ok: false, text: job.message };
}

/**
 * Tonight's list of who brought a friend (BARF Night), grouped by club.
 * @returns {Promise<{ok: true, report: {date: string, total: number, clubs: {club: string, kids: {name: string, friend: string}[]}[]}} | {ok: false, text: string}>}
 */
export async function loadFriendsReport() {
  const url = await ensureUrl();
  if (!url || !loadSyncSession()) return { ok: false, text: 'Sign this screen in with the passphrase first.' };
  const res = await syncRequest(url, '/v1/cloud/friends', { session: loadSyncSession() });
  if (res.ok && res.body && Array.isArray(res.body.clubs)) return { ok: true, report: res.body };
  return { ok: false, text: res.status === 0 ? 'Could not reach the sync service.' : (res.body?.error || `The sync service answered HTTP ${res.status}.`) };
}

/**
 * Read the church calendar now (signed in), or just re-read the service's copy.
 * @returns {Promise<{ok: boolean, changed?: boolean, generatedAt?: string|null, checkedAt?: string|null, message?: string}>}
 */
export async function refreshCalendarViaSync() {
  const url = await ensureUrl();
  if (!url || !loadSyncSession()) return { ok: false, message: 'not-signed-in' };
  const res = await syncRequest(url, '/v1/calendar/refresh', { method: 'POST', body: {}, session: loadSyncSession() });
  if (res.status === 0) return { ok: false, message: 'Could not reach the sync service.' };
  if (!res.ok) return { ok: false, message: res.body?.error || `HTTP ${res.status}`, generatedAt: res.body?.generatedAt ?? null, checkedAt: res.body?.checkedAt ?? null };
  doorbellListeners.forEach((fn) => fn('calendar'));
  return { ok: true, changed: Boolean(res.body?.changed), generatedAt: res.body?.generatedAt ?? null, checkedAt: res.body?.checkedAt ?? null };
}

/**
 * @param {string} current
 * @param {string} next
 */
export async function changePassphrase(current, next) {
  if (normalizeSyncPassphrase(next).length < PASSPHRASE_MIN) {
    return { ok: false, message: `The new passphrase needs at least ${PASSPHRASE_MIN} characters.` };
  }
  const url = await ensureUrl();
  // The saved history is wrapped under the passphrase: re-wrap it under the new
  // word first (proved before anything is sent), then send it in the SAME
  // request, so the Worker changes both at once. If it cannot be moved, the
  // passphrase is not changed (historyCrypto.js).
  const wrap = await rewrapHistoryKey(url, loadSyncSession(), current, next);
  if (!wrap.ok) return { ok: false, message: wrap.message };
  // Passphrase v2: derive everything HERE (the current authKey, a fresh salt and
  // the new verifier) so the service never sees either word. There is no other
  // request (the old {current, next} change is gone, owner 2026-10-16).
  const pres = await syncRequest(url, AUTH_PARAMS_PATH);
  const params = parseAuthParams(pres);
  if (!params) {
    if (pres.status === 0) return { ok: false, message: 'Could not reach the sync service.' };
    return { ok: false, message: 'The sync service did not send its sign-in values, so nothing was changed. Try again in a moment.' };
  }
  /** @type {Record<string, unknown>} */
  let body;
  try {
    const salt = bytesToBase64(randomBytes(16));
    const nextKey = await deriveAuthKey(normalizeSyncPassphrase(next), salt, PBKDF2_ITER);
    body = {
      // while no verifier is stored the service checks the passphrase itself, once
      ...(params.upgrade ? { current: normalizeSyncPassphrase(current) } : { currentAuthKey: await deriveAuthKey(normalizeSyncPassphrase(current), params.salt, params.iter) }),
      next: { salt, iter: PBKDF2_ITER, verifier: await authVerifier(nextKey) },
      ...(wrap.wrapped ? { wrapped: wrap.wrapped } : {}),
    };
  } catch {
    return { ok: false, message: 'This device could not work out the new sign-in key.' };
  }
  const res = await syncRequest(url, '/v1/passphrase', { method: 'POST', body, session: loadSyncSession() });
  if (res.status === 0) return { ok: false, message: 'Could not reach the sync service.' };
  if (!res.ok) {
    if (res.status === 429) return { ok: false, message: 'Too many wrong tries. Wait a little, then try again.' };
    return { ok: false, message: res.body?.error || `HTTP ${res.status}` };
  }
  saveDisplayKey(res.body.displayKey);
  saveSyncSession(res.body.session);
  update({ signedIn: true });
  const landed = !wrap.wrapped || await historyWrapLanded(url, res.body.session, wrap.wrapped);
  return { ok: true, rotatedKey: Boolean(res.body.rotatedKey), ...(landed ? {} : { historyNote: 'The passphrase changed, but the sync service did not keep the saved history under the new word yet. Ask for the service to be updated before the next club night.' }) };
}

/**
 * The passphrase a feed's link carries, or ''. The fragment form
 * (#passphrase=… or #p=…) is the one to hand out (security, 2026-11-09): a
 * browser never sends the fragment to a server, so the word stays out of every
 * request and server log. An existing saved link's ?passphrase= / ?p= still
 * works; the fragment wins when a link has both.
 */
export function passphraseFromUrl(
  search = typeof window !== 'undefined' ? window.location.search : '',
  hash = typeof window !== 'undefined' ? window.location.hash : '',
) {
  const f = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  const q = new URLSearchParams(search);
  return normalizeSyncPassphrase(f.get('passphrase') || f.get('p') || q.get('passphrase') || q.get('p') || '');
}

function stripPassphraseFromUrl() {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('passphrase');
    url.searchParams.delete('p');
    const f = new URLSearchParams(url.hash.replace(/^#/, ''));
    if (f.has('passphrase') || f.has('p')) {
      f.delete('passphrase');
      f.delete('p');
      const rest = f.toString();
      url.hash = rest ? `#${rest}` : '';
    }
    window.history.replaceState(window.history.state, '', url);
  } catch { /* an embed that cannot rewrite its URL keeps it; harmless */ }
}

/** @returns {SyncSnapshot} */
export function useSync() {
  // Whoever asks first finds out where the service is (the projector page has
  // no driver of its own).
  useEffect(() => { ensureUrl(); }, []);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Test seam. */
export function _resetSyncForTest() {
  snapshot = { url: null, signedIn: Boolean(loadSyncSession()), phase: 'idle', lastSyncAt: null, template: null, kid: null };
  applier = null;
  inFlight = null;
  urlAskedAt = 0;
  doorbellListeners.clear();
  listeners.forEach((fn) => fn());
}
