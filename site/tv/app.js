// The TV page (awana.kvbchurch.org/tv/, owner 2026-12-09; docs/SEND-TO-TV.md;
// worker/src/routes.md 10.29). A TV that is not signed in shows a six-digit code;
// a signed-in phone types it on /tv/send/ with the screen it picked; this page
// collects the session and the display key ONCE, saves them in the slots every
// screen reads, and opens that screen. The phone can then be closed.
//
// Light on purpose (a Chromecast is a weak browser): no framework, no motion, one
// timer. Requests: one pair per code (a fresh one every 10 min), one collect every
// 3 s while a code shows, and nothing after 30 min ("Refresh to get a new code").
// The address never carries a secret (DashCast, a third party, loads it).

import { TV_COLLECT_EVERY_MS, TV_PAIR_GIVE_UP_MS, TV_PAIR_TTL_MS, TV_SCREENS, isTvCode, isTvPairId, isTvScreen } from './shared/sendToTv.js';
import { isPlausibleDisplayKey, isValidSession } from './shared/sync-protocol.js';
import { DISPLAY_KEY, SESSION_KEY, collectResult, formatTvCode, nextStep, pairResult, screenFromHash, screenPath, sendAddress, sessionVerdict } from './logic.js';

const SYNC_INDEX = '/lobby/shared/sync.json';
const TIMEOUT_MS = 15000;
const WAIT_MS = 60 * 1000;

const $ = (id) => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); return localStorage.getItem(k) === v; } catch { return false; } },
};

let base = '';
const startedAt = Date.now();
/** @type {{pairId: string, code: string, expiresAt: number} | null} */
let pairing = null;
let timer = 0;

function call(path, { method = 'GET', body, session } = {}) {
  if (!base) return Promise.resolve({ ok: false, status: 0, body: null });
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (session) headers.Authorization = `Bearer ${session}`;
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const t = ctl ? setTimeout(() => ctl.abort(), TIMEOUT_MS) : 0;
  return fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store', signal: ctl ? ctl.signal : undefined })
    .then((r) => r.json().then((b) => ({ ok: r.ok, status: r.status, body: b }), () => ({ ok: r.ok, status: r.status, body: null })),
      () => ({ ok: false, status: 0, body: null }))
    .finally(() => clearTimeout(t));
}

function showCode(code) {
  $('code').textContent = formatTvCode(code);
  $('code').setAttribute('aria-label', code.split('').join(' '));
  $('pair').hidden = false;
  $('note').textContent = '';
}

function showNote(words, keepCode = false) {
  if (!keepCode) $('pair').hidden = true;
  $('note').textContent = words;
}

function later(ms) {
  clearTimeout(timer);
  timer = setTimeout(step, ms);
}

/** Paired: the session and the display key in the slots every screen reads, then the screen. */
function open(r) {
  const path = screenPath(r.screen, TV_SCREENS);
  if (!path) { showNote('That screen is not known here. Send it again from your phone.'); return; }
  const kept = store.set(SESSION_KEY, r.session) && (!r.displayKey || store.set(DISPLAY_KEY, r.displayKey));
  if (!kept) { showNote('This TV’s browser does not keep a sign-in, so it cannot show the screen. Try another TV or browser.'); return; }
  showNote('Paired. Opening…');
  location.replace(path);
}

async function step() {
  const s = nextStep({ startedAt, now: Date.now(), giveUpMs: TV_PAIR_GIVE_UP_MS, expiresAt: pairing ? pairing.expiresAt : 0 });
  if (s === 'stop') {
    pairing = null;
    showNote('This TV stopped asking for a code after 30 minutes. Refresh the page (or send it again from your phone) to get a new code.');
    return;
  }
  if (s === 'pair') {
    const r = pairResult(await call('/v1/tv/pair', { method: 'POST' }), { isTvCode, isTvPairId, now: Date.now(), ttlMs: TV_PAIR_TTL_MS });
    if (r.kind !== 'code') { pairing = null; showNote(r.words); later(WAIT_MS); return; }
    pairing = r;
    showCode(r.code);
    later(TV_COLLECT_EVERY_MS);
    return;
  }
  const r = collectResult(await call('/v1/tv/collect', { method: 'POST', body: { pairId: pairing.pairId } }), { isValidSession, isPlausibleDisplayKey, isTvScreen });
  if (r.kind === 'paired') { pairing = null; open(r); return; }
  if (r.kind === 'expired') pairing = null;   // the next step asks for a fresh code
  later(TV_COLLECT_EVERY_MS);
}

async function boot() {
  $('where').textContent = sendAddress(location.origin);
  try {
    const res = await fetch(SYNC_INDEX, { cache: 'no-store' });
    const d = res.ok ? await res.json() : null;
    const url = d && typeof d.url === 'string' ? d.url.trim().replace(/\/+$/, '') : '';
    if (/^https:\/\/[^\s?#]+$/.test(url)) base = url;
  } catch { /* no service: the first pairing says so */ }
  // Signed in already and sent here with a screen (a Chromecast that paired before): go straight there.
  const wanted = screenFromHash(location.hash, isTvScreen);
  const saved = String(store.get(SESSION_KEY) || '').trim();
  if (wanted && isValidSession(saved)) {
    showNote('Opening…');
    // The smallest signed-in read there is: only whether the session is still good.
    if (sessionVerdict(await call('/v1/prints', { session: saved })) === 'ok') { location.replace(screenPath(wanted, TV_SCREENS)); return; }
  }
  step();
}

boot();
