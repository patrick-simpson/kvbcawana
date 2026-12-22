// No photos (owner 2026-12-02: "What kids in trek can't have their photo
// taken?", then "build that"; awana.kvbchurch.org/tools/photos/): every child
// whose family said no to photos, by club, from the roster the name tags use
// (the crossed-out camera; worker/src/photos.js, routes.md 10.27), with an
// "Only here tonight" switch that reads the check-in page's own roster.
//
// Sign-in: the church passphrase, kept as the shared sync session
// (awanaSyncSession.v1) like the other tools, so a leader signs in once.
// Names are held in memory only; nothing about a child is stored on the device.

import { byClub, clubKey, hereTonight, readWords, shown, summaryWords } from './logic.js';

const SYNC_INDEX = new URL('/lobby/shared/sync.json', location.href).href;
const SESSION_KEY = 'awanaSyncSession.v1';
const SESSION_RE = /^v1\.\d+\.\d+\.[A-Za-z0-9_-]{20,}$/;
const TIMEOUT_MS = 30000;
/** Why the sign-in card is back (the same words as the scoreboard and the remotes). */
const SIGNED_OUT = 'The passphrase was changed, or this phone was signed out. Sign in again.';

const $ = (id) => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode: memory only */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* nothing kept */ } },
};

let base = '';
let session = '';
/** @type {{ readAt: string|null, total?: number, columns?: boolean, waiting?: boolean, kids: any[] }} */
let list = { readAt: null, kids: [] };
let reading = false;
let club = '';
let tonight = false;
/** @type {Set<string>|null} */
let here = null;

function request(path) {
  return fetch(base + path, {
    headers: session ? { Authorization: `Bearer ${session}` } : {},
    cache: 'no-store',
    signal: AbortSignal.timeout ? AbortSignal.timeout(TIMEOUT_MS) : undefined,
  }).then(
    (res) => res.json().then((b) => ({ ok: res.ok, status: res.status, body: b }), () => ({ ok: res.ok, status: res.status, body: null })),
    () => ({ ok: false, status: 0, body: null }),
  );
}

function showSignIn(note = '') {
  list = { readAt: null, kids: [] };
  $('list').textContent = '';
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
  const ul = document.createElement('ul');
  ul.className = 'kids-wait';
  ul.setAttribute('aria-hidden', 'true');
  ul.append(...Array.from({ length: 5 }, () => Object.assign(document.createElement('li'), { className: 'wait' })));
  return ul;
}

async function load() {
  // The page is there at once, saying what it is doing, not an empty screen until the answer comes.
  $('signin').hidden = true;
  $('app').hidden = false;
  $('summary').textContent = 'Reading the list…';
  if (!list.readAt) $('list').replaceChildren(waitRows());
  reading = true;
  const res = await request('/v1/photos/no-photo');
  reading = false;
  if (res.status === 401) { session = ''; store.del(SESSION_KEY); showSignIn(SIGNED_OUT); return; }
  if (!list.readAt) $('list').textContent = '';
  if (!res.ok || !res.body) { $('summary').textContent = res.status === 0 ? 'Could not reach the service. Check the internet.' : 'Could not read the list. Try again in a minute.'; return; }
  list = res.body;
  if (tonight && !(await loadTonight())) return;
  draw();
}

/** Who is here tonight; false when the sign-in card came back instead. */
async function loadTonight() {
  $('tonight-note').textContent = 'Reading tonight’s check-ins…';
  const res = await request('/v1/desk/roster');
  if (res.status === 401) { session = ''; store.del(SESSION_KEY); showSignIn(SIGNED_OUT); return false; }
  here = res.ok ? hereTonight(res.body) : null;
  $('tonight-note').textContent = !res.ok ? 'Could not read tonight’s check-ins.'
    : here === null ? 'No club tonight, so nobody is checked in.' : '';
  return true;
}

function draw() {
  if (reading && !list.readAt) return;   // a club picked while the first list is still on its way
  const view = { club, here: tonight ? (here || new Set()) : null };
  const kids = shown(list.kids, view);
  $('summary').textContent = summaryWords(list, kids.length, { tonight, club });
  $('read-at').textContent = readWords(list.readAt);
  const out = $('list');
  out.textContent = '';
  for (const g of byClub(kids)) {
    const sec = document.createElement('section');
    sec.className = 'club';
    if (g.key) sec.dataset.club = g.key;
    const h = document.createElement('h2');
    h.textContent = `${g.club} · ${g.kids.length}`;
    sec.appendChild(h);
    const ul = document.createElement('ul');
    for (const k of g.kids) {
      const li = document.createElement('li');
      li.className = 'kid';
      const icon = document.createElement('span');
      icon.className = 'nocam';
      icon.setAttribute('aria-hidden', 'true');
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = `${k.first} ${k.last}`.trim();
      li.append(icon, name);
      ul.appendChild(li);
    }
    sec.appendChild(ul);
    out.appendChild(sec);
  }
}

function pickClub(key) {
  club = key;
  for (const b of document.querySelectorAll('#clubs button')) b.setAttribute('aria-pressed', String(b.dataset.club === key));
  draw();
}

async function boot() {
  $('signin').addEventListener('submit', signIn);
  $('reload').addEventListener('click', () => load());
  for (const b of document.querySelectorAll('#clubs button')) b.addEventListener('click', () => pickClub(b.dataset.club || ''));
  $('tonight').addEventListener('change', async (e) => {
    tonight = /** @type {HTMLInputElement} */ (e.target).checked;
    if (!tonight) $('tonight-note').textContent = '';
    else if (!(await loadTonight())) return;
    draw();
  });
  // A club in the address (?club=trek) opens on it.
  const wanted = new URLSearchParams(location.search).get('club');
  if (wanted && clubKey(wanted)) pickClub(clubKey(wanted));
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
