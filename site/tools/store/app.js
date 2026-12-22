// The Awana store (owner 2026-12-12: "design a store share redemption page. The
// Tuesday before it should pull share counts, then the store leaders can use
// that page to deduct shares from each clubber. That page can just show each kid
// at a minimum of 10. Then on Thursday, it can write the share balance changes").
// awana.kvbchurch.org/tools/store/. The numbers live in the Worker (batch.js,
// routes.md 10.36); this page only shows them and sends each tap.
//
// Sign-in: the church passphrase, kept as the shared sync session
// (awanaSyncSession.v1) like the other tools. Names are held in memory only;
// nothing about a child is stored on the device.

import { afterLost, amountOk, leftWords, matching, tapKey, tookWords } from './logic.js';

const SYNC_INDEX = new URL('/lobby/shared/sync.json', location.href).href;
const SESSION_KEY = 'awanaSyncSession.v1';
const SESSION_RE = /^v1\.\d+\.\d+\.[A-Za-z0-9_-]{20,}$/;
const TIMEOUT_MS = 30000;
/** Why the sign-in card is back (the same words as the scoreboard and the remotes). */
const SIGNED_OUT = 'The passphrase was changed, or this phone was signed out. Sign in again.';
/** A tap waits this long for its answer, then is sent again with the same one-time number. */
const TAP_TIMEOUT_MS = 8000;
const TAP_AGAIN_MS = [800, 2500];

const $ = (id) => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode: memory only */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* nothing kept */ } },
};

let base = '';
let session = '';
let night = '';
/** @type {{ id: string, first: string, last: string, club: string, start: number, spent: number, left: number, here: boolean }[]} */
let kids = [];
/** The child the sheet is open for. @type {string|null} */
let open = null;
let busy = false;
/** Taps no answer came to, by child: the same amount again sends the same one-time number. @type {Map<string, { amount: number, key: string }>} */
const unsettled = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function call(path, body, wait = TIMEOUT_MS) {
  return fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(session ? { Authorization: `Bearer ${session}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout ? AbortSignal.timeout(wait) : undefined,
  }).then(
    (res) => res.json().then((b) => ({ ok: res.ok, status: res.status, body: b }), () => ({ ok: res.ok, status: res.status, body: null })),
    () => ({ ok: false, status: 0, body: null }),
  );
}

function showSignIn(note = '') {
  closeSheet();
  kids = [];
  $('list').replaceChildren();
  $('signin').hidden = false;
  $('app').hidden = true;
  $('search').hidden = true;
  $('note').textContent = note;
}

async function signIn(event) {
  event.preventDefault();
  const typed = $('passphrase').value;
  if (!typed.trim()) { $('note').textContent = 'Type the church passphrase.'; return; }
  if (!base) { $('note').textContent = 'The service is not reachable right now. Reload in a minute.'; return; }
  $('signin-btn').disabled = true;
  $('note').textContent = 'Signing in… (a second or two)';
  try {
    const plain = (p, o = {}) => fetch(base + p, { method: o.method || 'GET', headers: o.body === undefined ? {} : { 'Content-Type': 'application/json' }, body: o.body === undefined ? undefined : JSON.stringify(o.body), cache: 'no-store' })
      .then((r) => r.json().then((b) => ({ ok: r.ok, status: r.status, body: b }), () => ({ ok: r.ok, status: r.status, body: null })), () => ({ ok: false, status: 0, body: null }));
    const [sp, cc] = await Promise.all([import('./shared/sync-protocol.js'), import('./shared/cloud-crypto.js')]);
    const { res } = await sp.signInWithPassphrase({ request: plain, derive: cc.deriveAuthKey, passphrase: typed });
    const b = res.body || {};
    if (res.status === 401) { $('note').textContent = 'That is not the passphrase.'; return; }
    if (!res.ok || !SESSION_RE.test(b.session || '')) { $('note').textContent = res.status === 0 ? 'Could not reach the service. Check the internet.' : (b.error || 'Sign-in failed.'); return; }
    session = b.session;
    store.set(SESSION_KEY, session);
    $('passphrase').value = '';
    await load();
  } catch {
    $('note').textContent = 'This browser could not sign in (it may be too old).';
  } finally {
    $('signin-btn').disabled = false;
  }
}

/** Five plain rows while the first list is read. */
function waitRows() {
  return Array.from({ length: 5 }, () => { const li = Object.assign(document.createElement('li'), { className: 'wait' }); li.setAttribute('aria-hidden', 'true'); return li; });
}

async function load() {
  // The page is there at once, saying what it is doing, not an empty screen until the answer comes.
  $('signin').hidden = true;
  $('app').hidden = false;
  $('status').textContent = 'Reading the list…';
  if (!kids.length) $('list').replaceChildren(...waitRows());
  const res = await call('/v1/store/kids');
  if (res.status === 401) { session = ''; store.del(SESSION_KEY); showSignIn(SIGNED_OUT); return; }
  if (!kids.length) $('list').replaceChildren();
  if (!res.ok || !res.body || !Array.isArray(res.body.kids)) {
    const reason = res.body && res.body.reason;
    $('status').textContent = reason === 'no-batch' ? 'The list is not ready yet. It comes with Tuesday\'s update.'
      : reason === 'not-batch' ? 'The store page is not switched on yet.'
        : res.status === 0 ? 'Could not reach the service. Check the internet.' : 'The list could not be read. Try Refresh.';
    return;
  }
  night = res.body.night;
  kids = res.body.kids;
  $('search').hidden = false;
  draw();
}

function draw() {
  const shown = matching(kids, $('search').value);
  const here = kids.filter((k) => k.here).length;
  $('status').textContent = shown.length === kids.length
    ? `${kids.length} children${here ? `, ${here} here tonight` : ''}. Tap a child to take off shares.`
    : `${shown.length} of ${kids.length}`;
  const list = $('list');
  list.replaceChildren(...shown.slice(0, 200).map((k) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'kid';
    b.dataset.id = k.id;
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = `${k.first} ${k.last}`;
    const sub = document.createElement('span');
    sub.className = 'sub';
    sub.textContent = k.club;
    if (k.here) {
      const h = document.createElement('span');
      h.className = 'here';
      h.textContent = ' · Here';
      sub.append(h);
    }
    const left = document.createElement('span');
    left.className = `left${k.left ? '' : ' none'}`;
    left.textContent = leftWords(k.left);
    b.append(name, sub, left);
    b.addEventListener('click', () => openSheet(k.id));
    li.append(b);
    return li;
  }));
}

/** What a child has left just changed: the new number drops in (rises, when some went back). */
function roll(el, down) {
  if (!el || !el.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const a of el.getAnimations()) a.cancel();
  el.animate([{ transform: `translateY(${down ? -40 : 40}%)`, opacity: .2 }, { transform: 'none', opacity: 1 }], { duration: 240, easing: 'cubic-bezier(.2, .8, .2, 1)' });
}

function openSheet(id) {
  open = id;
  $('sheet-amount').value = '1';
  $('sheet-note').textContent = '';
  $('sheet-note').className = '';
  drawSheet();
  $('sheet').hidden = false;
  document.body.classList.add('sheet-open');
  $('sheet-take').focus();
}

function closeSheet() {
  $('sheet').hidden = true;
  document.body.classList.remove('sheet-open');
  open = null;
}

function drawSheet() {
  const k = kids.find((x) => x.id === open);
  if (!k) { closeSheet(); return; }
  $('sheet-name').textContent = `${k.first} ${k.last}`;
  $('sheet-club').textContent = k.club;
  $('sheet-left').textContent = leftWords(k.left);
  const n = amountOk($('sheet-amount').value, k.left);
  $('sheet-take').textContent = n ? `Take off ${n}` : 'Take off';
  $('sheet-take').disabled = busy || !n;
  $('sheet-back').disabled = busy || k.spent < 1;
  for (const b of document.querySelectorAll('[data-n]')) {
    b.disabled = busy || Number(b.dataset.n) > k.left;
    b.setAttribute('aria-pressed', String(Number(b.dataset.n) === n));
  }
}

/** No answer at all, or the service tripped: it may have counted, so ask again. */
const lost = (res) => res.status === 0 || res.status >= 500;

async function spend(amount) {
  const k = kids.find((x) => x.id === open);
  if (!k || busy) return;
  const before = k.left, spentBefore = k.spent;
  // The sheet may be closed, or open for another child, by the time an answer comes.
  const say = (words, tone) => { if (open === k.id) { $('sheet-note').className = tone; $('sheet-note').textContent = words; } };
  const waiting = unsettled.get(k.id);
  const key = waiting && waiting.amount === amount ? waiting.key : tapKey();
  busy = true;
  drawSheet();
  let res = await call('/v1/store/spend', { night, id: k.id, amount, key }, TAP_TIMEOUT_MS);
  const unsure = lost(res);
  for (const ms of TAP_AGAIN_MS) {
    if (!lost(res)) break;
    say('Checking whether that went through…', '');
    await sleep(ms);
    res = await call('/v1/store/spend', { night, id: k.id, amount, key }, TAP_TIMEOUT_MS);
  }
  if (lost(res)) {
    // Still nothing: read the child's number, and say what that shows.
    const list = await call('/v1/store/kids', undefined, TAP_TIMEOUT_MS);
    const now = list.ok && list.body && Array.isArray(list.body.kids) && list.body.night === night ? list.body.kids.find((x) => x.id === k.id) : null;
    const end = afterLost(amount, spentBefore, now || null);
    if (end.settled) unsettled.delete(k.id); else unsettled.set(k.id, { amount, key });
    if (now) { k.spent = now.spent; k.left = now.left; }
    busy = false;
    say(end.words, end.good ? 'good' : 'bad');
    finish(k, before);
    return;
  }
  busy = false;
  unsettled.delete(k.id);
  if (res.ok && res.body) {
    k.spent = res.body.spent;
    k.left = res.body.left;
    say(tookWords(amount, k.left), 'good');
    if (open === k.id) $('sheet-amount').value = String(Math.min(1, k.left) || 1);
  } else {
    const b = res.body || {};
    if (res.status === 401) { session = ''; store.del(SESSION_KEY); showSignIn(unsure ? SIGNED_OUT : `${SIGNED_OUT} The last tap was not saved.`); return; }
    if (b.reason === 'wrong-night') { closeSheet(); await load(); return; }
    if (typeof b.left === 'number') { k.left = b.left; k.spent = b.spent; }
    say(b.error || 'That did not go through.', 'bad');
  }
  finish(k, before);
}

/** The child's row and the open sheet show the number as it now is. */
function finish(k, before) {
  drawSheet();
  draw();
  if (k.left !== before) for (const el of [open === k.id && $('sheet-left'), $('list').querySelector(`[data-id="${CSS.escape(String(k.id))}"] .left`)]) roll(el, k.left < before);
}

async function boot() {
  $('signin').addEventListener('submit', signIn);
  $('reload').addEventListener('click', () => load());
  $('search').addEventListener('input', draw);
  for (const b of document.querySelectorAll('[data-n]')) b.addEventListener('click', () => { $('sheet-amount').value = b.dataset.n; drawSheet(); });
  $('sheet-amount').addEventListener('input', drawSheet);
  $('sheet-take').addEventListener('click', () => {
    const k = kids.find((x) => x.id === open);
    const n = k && amountOk($('sheet-amount').value, k.left);
    if (n) spend(n);
  });
  $('sheet-back').addEventListener('click', () => spend(-1));
  $('sheet-close').addEventListener('click', () => { closeSheet(); $('search').focus(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('sheet').hidden) $('sheet-close').click(); });
  try {
    const res = await fetch(SYNC_INDEX, { cache: 'no-store' });
    const d = res.ok ? await res.json() : null;
    const url = d && typeof d.url === 'string' ? d.url.trim().replace(/\/+$/, '') : '';
    if (/^https:\/\/[^\s?#]+$/.test(url)) base = url;
  } catch { /* no service: the sign-in says so */ }
  const saved = store.get(SESSION_KEY);
  if (saved && SESSION_RE.test(saved.trim())) { session = saved.trim(); await load(); } else showSignIn();
}

boot();
