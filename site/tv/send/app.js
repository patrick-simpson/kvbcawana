// The phone page (awana.kvbchurch.org/tv/send/?screen=<id>, owner 2026-12-09;
// docs/SEND-TO-TV.md; worker/src/routes.md 10.29): put one of the four screens on a
// TV and walk away. Three ways: a church TV with KVBC Awana (the screen action
// show-screen), a Chromecast (DashCast loads the TV page, then the code), or any TV
// with a web browser (the TV page's code).
//
// Sign-in: the church passphrase, kept as the shared sync session
// (awanaSyncSession.v1) like the other tools. The page never shows the session,
// the display key or the passphrase. Requests only on a tap or a sign-in: the
// screens list once (and on Refresh), nothing on a timer.

import { TV_SCREENS } from '../shared/sendToTv.js';
import {
  CAST_SENDER_URL, DASHCAST_APP_ID, DASHCAST_NAMESPACE, DIFFERENT_NETWORK_QUESTION, approveWords, churchTvs, dashcastMessage, pickedScreen,
  screenPhrase, sentWords, tvListWords, tvStateWords, typedCode,
} from './logic.js';

const SYNC_INDEX = '/lobby/shared/sync.json';
const SESSION_KEY = 'awanaSyncSession.v1';
const SESSION_RE = /^v1\.\d+\.\d+\.[A-Za-z0-9_-]{20,}$/;
const TIMEOUT_MS = 30000;

const $ = (id) => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode: memory only */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* nothing kept */ } },
};

let base = '';
let session = '';
let screen = pickedScreen(location.search, TV_SCREENS);
/** @type {{id: string, name: string, online: boolean}[] | null} */
let tvs = null;
let castContext = null;

function request(path, { method = 'GET', body } = {}) {
  if (!base) return Promise.resolve({ ok: false, status: 0, body: null });
  const headers = {};
  if (session) headers.Authorization = `Bearer ${session}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(base + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store',
    signal: AbortSignal.timeout ? AbortSignal.timeout(TIMEOUT_MS) : undefined,
  }).then(
    (res) => res.json().then((b) => ({ ok: res.ok, status: res.status, body: b }), () => ({ ok: res.ok, status: res.status, body: null })),
    () => ({ ok: false, status: 0, body: null }),
  );
}

/** A 401 anywhere: this phone is signed out. */
function signedOut(res) {
  if (res.status !== 401) return false;
  session = '';
  store.del(SESSION_KEY);
  showSignIn('You were signed out, maybe because the passphrase changed. Sign in again.');
  return true;
}

function showSignIn(note = '') {
  $('signin').hidden = false;
  $('app').hidden = true;
  $('note').textContent = note;
}

async function signIn(event) {
  event.preventDefault();
  const typed = $('passphrase').value;
  if (!typed.trim()) { $('note').textContent = 'Type the church passphrase.'; return; }
  if (!base) { $('note').textContent = 'The service is not reachable right now. Reload in a minute.'; return; }
  $('signin-btn').disabled = true;
  $('note').textContent = 'Signing in…';
  try {
    const plain = (p, o = {}) => fetch(base + p, { method: o.method || 'GET', headers: o.body === undefined ? {} : { 'Content-Type': 'application/json' }, body: o.body === undefined ? undefined : JSON.stringify(o.body), cache: 'no-store' })
      .then((r) => r.json().then((b) => ({ ok: r.ok, status: r.status, body: b }), () => ({ ok: r.ok, status: r.status, body: null })), () => ({ ok: false, status: 0, body: null }));
    const [sp, cc] = await Promise.all([import('../shared/sync-protocol.js'), import('../shared/cloud-crypto.js')]);
    const { res } = await sp.signInWithPassphrase({ request: plain, derive: cc.deriveAuthKey, passphrase: typed });
    const b = res.body || {};
    if (res.status === 401) { $('note').textContent = 'That is not the passphrase.'; return; }
    if (!res.ok || !SESSION_RE.test(b.session || '')) { $('note').textContent = res.status === 0 ? 'Could not reach the service. Check the internet.' : (b.error || 'Sign-in failed.'); return; }
    session = b.session;
    store.set(SESSION_KEY, session);
    $('passphrase').value = '';
    showApp();
  } catch {
    $('note').textContent = 'This browser could not sign in. It may be too old, so try another one.';
  } finally {
    $('signin-btn').disabled = false;
  }
}

function showApp() {
  $('signin').hidden = true;
  $('app').hidden = false;
  loadTvs();
}

/* ── The screen at the top ── */
function drawScreens() {
  for (const b of $('screens').querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.screen === screen));
  for (const el of document.querySelectorAll('[data-words]')) el.textContent = screenPhrase(screen, TV_SCREENS);
}

function pick(id) {
  screen = id;
  try { history.replaceState(null, '', `?screen=${encodeURIComponent(id)}`); } catch { /* the address stays */ }
  drawScreens();
}

/* ── A church TV ── */
async function loadTvs() {
  tvs = null;
  drawTvs();
  const res = await request('/v1/screens');
  if (signedOut(res)) return;
  if (!res.ok) { drawTvs(res.status === 0 ? 'Could not reach the service. Check the internet.' : 'Could not read the TVs. Try Refresh in a minute.'); return; }
  // Each computer's own settings say whether it shows a screen (its display role).
  const computers = (Array.isArray(res.body?.screens) ? res.body.screens : []).filter((s) => s && s.kind === 'computer' && typeof s.id === 'string');
  const answers = await Promise.all(computers.map((c) => request(`/v1/screens/${encodeURIComponent(c.id)}/settings`)));
  if (answers.some((a) => signedOut(a))) return;
  const byId = {};
  computers.forEach((c, i) => { if (answers[i].ok) byId[c.id] = answers[i].body; });
  tvs = churchTvs(res.body, byId);
  drawTvs();
}

function drawTvs(error = '') {
  const list = $('tvs');
  list.textContent = '';
  $('tvs-note').textContent = tvListWords(error ? [] : tvs, error);
  for (const tv of error ? [] : tvs || []) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tv';
    const name = document.createElement('b');
    name.textContent = tv.name;
    const state = document.createElement('span');
    state.className = tv.online ? 'state on' : 'state';
    state.textContent = tvStateWords(tv);
    b.append(name, state);
    b.addEventListener('click', () => sendToComputer(tv, b));
    li.append(b);
    list.append(li);
  }
}

async function sendToComputer(tv, button) {
  button.disabled = true;
  $('tv-sent').textContent = 'Sending…';
  const res = await request(`/v1/screens/${encodeURIComponent(tv.id)}/action`, { method: 'POST', body: { action: 'show-screen', data: { screen } } });
  button.disabled = false;
  if (signedOut(res)) return;
  $('tv-sent').textContent = sentWords(res, tv);
}

/* ── A Chromecast (only where Google's Cast sender works: Chrome on Android or a computer) ── */
function loadCastSender() {
  window.__onGCastApiAvailable = (ok) => {
    const fw = window.cast && window.cast.framework;
    if (!ok || !fw || !window.chrome || !window.chrome.cast) return;
    try {
      castContext = fw.CastContext.getInstance();
      castContext.setOptions({ receiverApplicationId: DASHCAST_APP_ID, autoJoinPolicy: window.chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED });
      $('cast-sec').hidden = false;
    } catch { castContext = null; }
  };
  const s = document.createElement('script');
  s.src = CAST_SENDER_URL;
  s.async = true;
  s.onerror = () => { /* no Cast here: the section stays hidden */ };
  document.head.append(s);
}

async function castToChromecast() {
  if (!castContext) return;
  $('cast-note').textContent = 'Pick the Chromecast in the list…';
  try {
    const err = await castContext.requestSession();
    if (err) throw err;
    const s = castContext.getCurrentSession();
    if (!s) throw new Error('no session');
    await s.sendMessage(DASHCAST_NAMESPACE, dashcastMessage(location.origin, screen));
    $('cast-note').textContent = 'The TV is opening the page. When it shows a code, type it below.';
    $('code').focus();
  } catch (e) {
    $('cast-note').textContent = e === 'cancel' || e?.code === 'cancel' ? '' : 'Could not cast. Make sure the phone and the Chromecast are on the same Wi-Fi, then try again.';
  }
}

/* ── The code box (a Chromecast, or any TV with a web browser) ── */
function drawCode() {
  const input = $('code');
  const c = typedCode(input.value);
  if (input.value !== c.shown) input.value = c.shown;
  $('code-go').disabled = !c.ready;
}

async function approve(event) {
  event.preventDefault();
  const c = typedCode($('code').value);
  if (!c.ready) { $('code-note').textContent = 'The code is six digits.'; return; }
  $('code-go').disabled = true;
  $('code-note').className = 'note';
  $('code-note').textContent = 'Sending…';
  let res = await request('/v1/tv/approve', { method: 'POST', body: { code: c.digits, screen } });
  if (signedOut(res)) return;
  let w = approveWords(res, screenPhrase(screen, TV_SCREENS));
  // The TV paired from another network (a code someone else sent you?): ask once, plainly.
  if (w.ask && window.confirm(DIFFERENT_NETWORK_QUESTION)) {
    $('code-note').textContent = 'Sending…';
    res = await request('/v1/tv/approve', { method: 'POST', body: { code: c.digits, screen, confirmNetwork: true } });
    if (signedOut(res)) return;
    w = approveWords(res, screenPhrase(screen, TV_SCREENS));
  }
  $('code-note').className = w.ok ? 'note good' : 'note bad';
  $('code-note').textContent = w.words;
  if (w.ok) $('code').value = '';
  drawCode();
}

async function boot() {
  const pick0 = $('screens');
  for (const s of TV_SCREENS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.screen = s.id;
    b.textContent = s.words;
    b.addEventListener('click', () => pick(s.id));
    pick0.append(b);
  }
  drawScreens();
  $('signin').addEventListener('submit', signIn);
  $('refresh').addEventListener('click', () => loadTvs());
  $('cast-btn').addEventListener('click', castToChromecast);
  $('code').addEventListener('input', drawCode);
  $('code-form').addEventListener('submit', approve);
  drawCode();
  loadCastSender();
  try {
    const res = await fetch(SYNC_INDEX, { cache: 'no-store' });
    const d = res.ok ? await res.json() : null;
    const url = d && typeof d.url === 'string' ? d.url.trim().replace(/\/+$/, '') : '';
    if (/^https:\/\/[^\s?#]+$/.test(url)) base = url;
  } catch { /* no service: the sign-in says so */ }
  const saved = String(store.get(SESSION_KEY) || '').trim();
  if (SESSION_RE.test(saved)) { session = saved; showApp(); } else showSignIn();
}

boot();
