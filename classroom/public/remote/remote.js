/* The Sparks remote (owner 2026-10-18: "Similar to the journey remote, we
   need a sparks remote. The Sparks remote needs to be more configurable").
   awana.kvbchurch.org/classroom/remote/

   - Signs in with the church passphrase the way the Journey remote does
     (passphrase v2: the key is derived HERE with the family's one
     sync-protocol.js + cloud-crypto.js, only that is sent; the session goes in
     the shared slot awanaSyncSession.v1; the passphrase is never kept).
   - The buttons are ONE shared list (GET/PUT /v1/classroom/buttons): up to 4
     YouTube videos and 8 pictures, PDFs or text. Anyone signed in edits it
     here; a picture or PDF is uploaded in parts or copied by the Worker from
     a link (worker/src/routes.md 10.13).
   - A press is ONE request, POST /v1/classroom/remote; the classroom TV
     sweeps it on and keeps it until someone presses Take it off the TV.
   - Polls GET /v1/classroom/remote/state every 1.5 s while visible (which
     also tells the TV to report what it shows). Everything the Worker returns
     is cleaned with the same rules it applies (src/shared/classroomRemote.js).
   - A long press on the Sparks mark sends Sparky across the TV (easter egg).
   - Share my screen (owner 2026-11-08: "Screen sharing would be super cool"):
     where the browser can (not iPhones or iPads) the laptop's screen goes on the
     TV. One press puts the share up, then the offer goes to the TV through the
     Worker (/v1/classroom/signal) and the picture goes straight to it over the
     church network (shared/screenShare.js). Stop, or the browser's own "Stop
     sharing", presses Back.
   - Keeps the phone awake (Screen Wake Lock) while open and visible.
   - Scripture (owner 2026-11-29: "add this feature to the sparks casting"; picked: both
     straight to the TV and saved as a button): the Scripture tile opens a card with the
     version list (KJV first and the default), the reference with suggestions, and a live
     preview; Show on the TV is one `item` press, Save as a button adds it to the shared
     list. The looking up is Cast's own (../bible/lookup.js, the Bible folder the build
     copies to /classroom/bible/); the ESV comes through the Worker with this sign-in. */

const V = new URL(import.meta.url).search; // the build stamp, carried to every module this loads
const SESSION_KEY = 'awanaSyncSession.v1';
const SESSION_RE = /^v1\.\d+\.\d+\.[A-Za-z0-9_-]{20,}$/;
const SYNC_INDEX = new URL('../../lobby/shared/sync.json', location.href).href;
const REQUEST_TIMEOUT_MS = 10000;
const TUNING = { pollMs: 1500, failuresBeforeWarning: 2, holdMs: 650 };
const tuning = () => Object.assign({}, TUNING, window.sparksRemoteTuning || {});

const $ = (id) => document.getElementById(id);
const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private window */ } },
};

let base = '';
let R = null; // src/shared/classroomRemote.js
let logic = null; // ./logic.js
let state = null; // the last cleaned state
let failures = 0;
let pollTimer = null;
let wakeLock = null;
let memorySession = '';
let editing = null; // { rev, rows } while the editor is open
let screenShare = null; // shared/screenShare.js
let sharing = null; // { id, stream, handle, seen, ended } while this page shares its screen

function session() {
  const s = (store.get(SESSION_KEY) || memorySession || '').trim();
  return SESSION_RE.test(s) ? s : '';
}

function request(path, opts = {}) {
  const headers = {};
  if (opts.body !== undefined && !(opts.body instanceof Uint8Array)) headers['Content-Type'] = 'application/json';
  if (opts.body instanceof Uint8Array) headers['Content-Type'] = 'application/octet-stream';
  const s = opts.session || session();
  if (s) headers.Authorization = `Bearer ${s}`;
  return fetch(base + path, {
    method: opts.method || 'GET',
    headers,
    body: opts.body === undefined ? undefined : (opts.body instanceof Uint8Array ? opts.body : JSON.stringify(opts.body)),
    cache: 'no-store',
    signal: AbortSignal.timeout ? AbortSignal.timeout(opts.timeoutMs || REQUEST_TIMEOUT_MS) : undefined,
  }).then(
    (res) => res.json().then((b) => ({ ok: res.ok, status: res.status, body: b }), () => ({ ok: res.ok, status: res.status, body: null })),
    () => ({ ok: false, status: 0, body: null }),
  );
}

/* ── Signed out / signed in ── */

function showSignedOut(note) {
  stopPolling();
  releaseWake();
  $('remote').hidden = true;
  $('signin').hidden = false;
  setConn('off', 'Signed out');
  $('signin-note').textContent = note || '';
}

function showSignedIn() {
  $('signin').hidden = true;
  $('remote').hidden = false;
  setConn('wait', 'Connecting…');
  startPolling();
  holdWake();
}

function setConn(kind, text) {
  const el = $('conn');
  if (el.dataset.state !== kind) el.dataset.state = kind;
  setText(el, text);
}

async function signIn(event) {
  event.preventDefault();
  const input = $('passphrase');
  const typed = input.value;
  if (!typed.trim()) { $('signin-note').textContent = 'Type the passphrase first.'; return; }
  if (!base) { $('signin-note').textContent = 'The sync service is not set up yet, so the remote cannot work.'; return; }
  $('signin-btn').disabled = true;
  $('signin-note').textContent = 'Signing in… (this takes a second or two)';
  try {
    const [sp, cc] = await Promise.all([import(`../src/shared/sync-protocol.js${V}`), import(`../src/shared/cloud-crypto.js${V}`)]);
    const { res } = await sp.signInWithPassphrase({ request: (p, o) => request(p, o), derive: cc.deriveAuthKey, passphrase: typed });
    const b = res.body || {};
    if (res.status === 401) { $('signin-note').textContent = `That is not the passphrase.${typeof b.triesLeft === 'number' ? ` ${b.triesLeft} tries left before a 15-minute wait.` : ''}`; return; }
    if (res.status === 429) { $('signin-note').textContent = 'Too many wrong tries. Wait a little, then try again.'; return; }
    if (!res.ok || !SESSION_RE.test(b.session || '')) {
      $('signin-note').textContent = res.status === 0 ? 'Could not reach the sync service. Check this phone’s internet.' : (b.error || 'Sign-in failed.');
      return;
    }
    store.set(SESSION_KEY, b.session);
    memorySession = b.session;
    input.value = '';
    showSignedIn();
  } catch {
    $('signin-note').textContent = 'This phone could not sign in (its browser may be too old).';
  } finally {
    $('signin-btn').disabled = false;
  }
}

function signOut() {
  store.set(SESSION_KEY, null);
  memorySession = '';
  state = null;
  closeEditor();
  showSignedOut('Signed out on this phone.');
}

/* ── The state ── */

function startPolling() { stopPolling(); poll(); }
function stopPolling() { clearTimeout(pollTimer); pollTimer = null; }

async function poll() {
  clearTimeout(pollTimer);
  if (!session() || document.hidden) return;
  const r = await request('/v1/classroom/remote/state');
  if (r.status === 401) { store.set(SESSION_KEY, null); memorySession = ''; showSignedOut('The passphrase was changed, or this phone was signed out. Sign in again.'); return; }
  if (r.ok && r.body) {
    failures = 0;
    state = {
      buttons: R.sanitizeButtons(r.body.buttons),
      rev: Number.isInteger(r.body.rev) ? r.body.rev : 0,
      stage: R.sanitizeStage(r.body.stage),
      now: R.sanitizeClassroomNow(r.body.now),
      screenOnline: r.body.screenOnline === true,
    };
    setConn('ok', 'Connected');
  } else {
    failures += 1;
    if (failures >= tuning().failuresBeforeWarning) setConn('bad', navigator.onLine === false ? 'Offline' : 'Not reaching it');
  }
  render();
  pollTimer = setTimeout(poll, tuning().pollMs);
}

function render() {
  if (!state) return;
  const offline = failures >= tuning().failuresBeforeWarning;
  const w = logic.nowWords({ now: state.now, stage: state.stage, screenOnline: state.screenOnline, offline });
  const keep = tilesAt();
  reserveRoom();
  setText($('now-kicker'), w.kicker);
  setText($('now-main'), w.main);
  setText($('now-sub'), w.sub);
  $('now').dataset.live = String(w.live);
  const shown = state.stage.show ? state.stage.show.button : null;
  const held = Boolean(state.stage.preview && state.stage.preview.held);
  $('btn-back').hidden = !shown && !held;
  watchShare(shown);
  $('tile-sparks').setAttribute('aria-pressed', String(held && state.stage.preview.look === 'sparks'));
  $('video').hidden = !shown || !R.CLASSROOM_PLAYABLE_KINDS.includes(shown.kind);
  // A passage on one page has nowhere to turn to.
  $('pdf').hidden = !shown || !(shown.kind === 'pdf' || (shown.kind === 'scripture' && Array.isArray(shown.pages) && shown.pages.length > 1));
  const video = state.now && shown && state.now.button === shown.id ? state.now.video : null;
  setText($('btn-play'), video && video.paused ? 'Play' : 'Pause');
  setText($('btn-mute'), video && video.muted ? 'Unmute' : 'Mute');
  $('btn-mute').dataset.op = video && video.muted ? 'unmute' : 'mute';
  drawTiles($('video-tiles'), state.buttons.videos.map((v) => ({ ...v, kind: 'video' })), shown);
  drawTiles($('item-tiles'), state.buttons.items, shown);
  $('empty').hidden = state.buttons.videos.length + state.buttons.items.length > 0;
  drawSending();
  keepTiles(keep);
}

/* The controls above the buttons come and go with what is on the TV. On a phone that
   pushed every button down under a thumb already on its way to the next one, so the page
   scrolls by the same amount: the buttons stay where they were (2026-12-22). Not for a
   leader still at the top of the page who pressed nothing: theirs is the card at the top. */
const TILE_USE_MS = 15000;
let tileTappedAt = -Infinity;
const buttonsBox = () => ($('editor').hidden ? $('buttons') : $('editor'));
const tilesAt = () => (window.scrollY > 0 || performance.now() - tileTappedAt < TILE_USE_MS ? buttonsBox().getBoundingClientRect().top : null);
function keepTiles(was) {
  if (was === null || window.matchMedia('(min-width: 760px)').matches) return; // side by side there: reserveRoom() keeps them
  const by = buttonsBox().getBoundingClientRect().top - was;
  if (Math.abs(by) >= 1) window.scrollBy({ top: by, behavior: 'instant' });
}

/* Side by side (from 760 px) the buttons sit beside the controls, so the controls opening or
   closing moves nothing, UNTIL the controls are the taller column and the page is scrolled:
   the page then gets shorter, the browser pulls the scroll back, and every button jumps with it
   (a video replaced by a text button; 2026-12-22, the old note here said nothing moves). The
   page keeps the tallest height it has had while it is scrolled down, so there is nothing to
   pull back. At the top of the page there is nothing to jump, and the room is given up. */
function reserveRoom() {
  const cols = document.querySelector('.cols');
  if (!cols) return;
  const sideBySide = window.matchMedia('(min-width: 760px)').matches;
  cols.style.minHeight = sideBySide && window.scrollY > 0 ? `${cols.offsetHeight}px` : '';
}

const KIND = { video: 'Video', clip: 'Video', image: 'Picture', pdf: 'PDF', text: 'Text', scripture: 'Scripture' };
// The handbook's round badges: one drawn mark per kind (24 grid, stroked; fixed markup, never data).
const VIDEO_ICON = '<svg viewBox="0 0 24 24"><path d="M9 7l8 5-8 5z" fill="currentColor"/></svg>';
const ICONS = {
  video: VIDEO_ICON,
  clip: VIDEO_ICON,
  image: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M5 17l5-5 4 4 2-2 3 3"/></svg>',
  pdf: '<svg viewBox="0 0 24 24"><path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 15h5M10 18h3"/></svg>',
  text: '<svg viewBox="0 0 24 24"><path d="M5 18L9.5 6h1L15 18M6.8 14h6.4"/><path d="M17 11.5c1.5-1 4-.6 4 1.5V18m0-3c-2-.5-4 0-4 1.6 0 1.4 2.2 1.8 4 .2"/></svg>',
  scripture: '<svg viewBox="0 0 24 24"><path d="M12 6.2C10.3 4.8 7.6 4.3 4.2 4.6v13.7c3.4-.3 6.1.2 7.8 1.7 1.7-1.5 4.4-2 7.8-1.7V4.6c-3.4-.3-6.1.2-7.8 1.6zM12 6.2v13.7"/></svg>',
};
function drawTiles(box, list, shown) {
  const key = JSON.stringify([list.map((b) => [b.id, b.title, b.kind]), shown && shown.id]);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.replaceChildren(...list.map((b) => {
    const t = document.createElement('button');
    t.type = 'button';
    t.className = 'tile';
    t.dataset.kind = b.kind;
    t.dataset.button = b.id;
    t.setAttribute('aria-pressed', String(Boolean(shown && shown.id === b.id)));
    const name = document.createElement('span');
    name.className = 'tile-name';
    name.textContent = b.title;
    const badge = document.createElement('span');
    badge.className = 'tile-badge';
    badge.setAttribute('aria-hidden', 'true');
    badge.innerHTML = ICONS[b.kind] || '';
    const kind = document.createElement('span');
    kind.className = 'tile-kind';
    kind.textContent = KIND[b.kind] || '';
    t.append(name, badge, kind);
    return t;
  }));
  box.hidden = list.length === 0;
}

/* ── Presses ── */

/* The tile tapped last says "Sending…" at once in its bottom line, until the TV's state
   comes back with it (or the press failed). Kept here, not in the tile: the list is
   redrawn under it. */
let sending = null; // { tile: the tile's key, or '' for a press with no tile of its own }
const tileKey = (t) => t.dataset.button || t.id;
function drawSending() {
  for (const t of document.querySelectorAll('.tile')) {
    const on = Boolean(sending && sending.tile === tileKey(t));
    if (on === (t.getAttribute('aria-busy') === 'true')) continue;
    const kind = t.querySelector('.tile-kind');
    if (on) { t.setAttribute('aria-busy', 'true'); t.dataset.words = kind.textContent; kind.textContent = 'Sending…'; }
    else { t.removeAttribute('aria-busy'); kind.textContent = t.dataset.words; }
  }
}

/* The press line: under the cards on a wide screen; on a phone a bar along the foot, where
   it is seen wherever the page is scrolled to, gone again after a few seconds. */
const NOTE_OK_MS = 4000;
const NOTE_BAD_MS = 9000;
let noteTimer = null;
function pressNote(words, ms = NOTE_OK_MS) {
  const el = $('press-note');
  reserveRoom(); // its words can run to two lines and shrink to one, in the left column
  setText(el, words);
  el.dataset.up = 'true';
  clearTimeout(noteTimer);
  if (ms) noteTimer = setTimeout(() => { el.dataset.up = 'false'; }, ms);
}

async function press(action, data, label, tile) {
  const mine = { tile: tile ? tileKey(tile) : '' };
  if (tile) { sending = mine; tileTappedAt = performance.now(); drawSending(); }
  pressNote('Sending…', 0);
  const r = await request('/v1/classroom/remote', { method: 'POST', body: { action, ...(data ? { data } : {}) } });
  if (r.ok) pressNote(r.body && r.body.screenOnline === false ? `${label || 'Sent'}: the classroom TV is not on, so it will show when it comes on.` : `${label || 'Sent'} ✓`);
  else if (r.status === 429) pressNote('Too many presses at once. Wait a moment.', NOTE_BAD_MS);
  else pressNote((r.body && r.body.error) || 'That did not reach the service. Try again.', NOTE_BAD_MS);
  if (r.ok) await poll();
  else poll();
  if (sending === mine) { sending = null; drawSending(); }
}

function onTile(e) {
  const t = e.target.closest('.tile');
  if (!t) return;
  press('show', { button: t.dataset.button }, `“${t.firstChild.textContent}” is going up`, t);
}

/* ── Share my screen ── */

function shareNote(words) { setText($('sharing-note'), words); }

/** Ends this page's share: the tracks stop, the connection closes, Back goes up unless the TV already moved on. */
function endShare(words, { back = true } = {}) {
  const s = sharing;
  if (!s || s.ended) return;
  s.ended = true;
  sharing = null;
  try { s.handle && s.handle.stop(); } catch { /* closed */ }
  for (const t of s.stream.getTracks()) { try { t.stop(); } catch { /* stopped */ } }
  $('sharing').hidden = true;
  $('tile-share').disabled = false;
  if (back) press('back', null, words || 'Stopped sharing');
  else if (words) pressNote(words, NOTE_BAD_MS);
}

/** Someone pressed another button or Back (anywhere): the TV let go, so this page does too. */
function watchShare(shown) {
  if (!sharing) return;
  if (shown && shown.id === sharing.id) { sharing.seen = true; return; }
  if (sharing.seen) endShare('The TV moved on, so sharing stopped.', { back: false });
}

async function shareMyScreen() {
  if (sharing) return;
  let stream;
  try {
    // Straight from the tap: the browser asks which screen or window to share.
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
  } catch (err) {
    pressNote(err && err.name === 'NotAllowedError' ? 'Sharing was cancelled.' : 'This browser could not share its screen.');
    return;
  }
  const s = { id: '', stream, handle: null, seen: false, ended: false };
  sharing = s;
  $('tile-share').disabled = true;
  $('sharing').hidden = false;
  shareNote('Starting…');
  const video = stream.getVideoTracks()[0];
  if (video) video.addEventListener('ended', () => endShare('Stopped sharing')); // the browser's own Stop sharing
  const r = await request('/v1/classroom/remote', { method: 'POST', body: { action: 'screen', data: { title: 'Shared screen' } } });
  if (s.ended) return;
  if (!r.ok || !r.body || !r.body.button) {
    endShare(r.status === 429 ? 'Too many presses at once. Wait a moment.' : 'That did not reach the TV. Try again.', { back: false });
    return;
  }
  s.id = r.body.button;
  shareNote('Waiting for the TV…');
  // The relay (worker/src/turn.js): Cloudflare STUN always, TURN when set up, so the
  // picture reaches the TV from any Wi-Fi (owner 2026-11-08). None = the direct way only.
  const ice = await request(`/v1/classroom/ice?id=${encodeURIComponent(s.id)}`);
  const iceServers = ice.ok && ice.body && Array.isArray(ice.body.iceServers) ? ice.body.iceServers : [];
  if (s.ended) return;
  try {
    const handle = await screenShare.startSharing({
      stream,
      iceServers,
      sendOffer: async (sdp) => {
        const o = await request('/v1/classroom/signal', { method: 'POST', body: { signal: { type: 'offer', id: s.id, sdp } } });
        if (!o.ok) throw new Error('The TV did not take the share. Try again.');
      },
      readAnswer: async () => {
        if (s.ended) throw new Error('stopped');
        const a = await request(`/v1/classroom/signal?type=answer&id=${encodeURIComponent(s.id)}`);
        return a.ok && a.body && a.body.signal && typeof a.body.signal.sdp === 'string' ? a.body.signal.sdp : null;
      },
      onState: (st) => {
        if (s.ended) return;
        if (st === 'connected') shareNote('Sharing your screen. The room can see it.');
        else if (st === 'failed') endShare('The picture stopped reaching the TV. Is this computer on the church Wi-Fi?');
      },
    });
    if (s.ended) handle.stop(); else s.handle = handle;
  } catch (err) {
    if (s.ended) return;
    endShare(err && err.message && err.message !== 'stopped' ? err.message : 'The TV did not answer. Try again.');
  }
}

/* ── Sparky (a long press on the mark) ── */
function wireMark() {
  const mark = $('mark');
  let timer = null;
  const start = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    mark.classList.add('is-holding');
    timer = setTimeout(() => { timer = null; mark.classList.remove('is-holding'); press('sparky', null, 'Whoosh! Sparky is on his way'); }, tuning().holdMs);
  };
  const stop = () => { mark.classList.remove('is-holding'); clearTimeout(timer); timer = null; };
  mark.addEventListener('pointerdown', start);
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) mark.addEventListener(ev, stop);
  mark.addEventListener('contextmenu', (e) => e.preventDefault());
}

/* ── The editor ── */

async function openEditor() {
  const btn = $('btn-edit');
  if (btn.disabled) return;
  btn.disabled = true;
  setText(btn, 'Loading…');
  setText($('edit-fail'), '');
  const r = await request('/v1/classroom/buttons');
  btn.disabled = false;
  setText(btn, 'Edit buttons');
  // Said under the button itself: the editor, and its own line, are still hidden.
  if (!r.ok || !r.body) { setText($('edit-fail'), 'Could not load the buttons. Check the internet, then try again.'); return; }
  if (!session()) return; // signed out while it loaded
  editing = { rev: r.body.rev, rows: logic.rowsFromButtons(R.sanitizeButtons(r.body.buttons)) };
  $('buttons').hidden = true;
  $('editor').hidden = false;
  document.body.classList.add('is-editing');
  setText($('edit-note'), '');
  drawEditor();
}

function closeEditor() {
  editing = null;
  $('editor').hidden = true;
  $('buttons').hidden = false;
  document.body.classList.remove('is-editing');
}

function drawEditor() {
  const vbox = $('edit-videos');
  vbox.replaceChildren(...editing.rows.videos.map((row, i) => videoRow(row, i)));
  const ibox = $('edit-items');
  ibox.replaceChildren(...editing.rows.items.map((row, i) => (row.kind === 'scripture' ? scriptureRow(row, i) : row.kind === 'text' ? textRow(row, i) : fileRow(row, i))));
  $('add-video').hidden = editing.rows.videos.length >= R.CLASSROOM_VIDEOS_MAX;
  const full = editing.rows.items.length >= R.CLASSROOM_ITEMS_MAX;
  const clips = editing.rows.items.filter(isClipRow).length;
  $('add-file').disabled = full;
  $('add-text').disabled = full;
  $('add-clip').disabled = full || clips >= R.CLASSROOM_CLIPS_MAX;
}

const fromTemplate = (id) => /** @type {HTMLElement} */ ($(id).content.firstElementChild.cloneNode(true));
function bindInput(el, sel, row, key) {
  const input = el.querySelector(sel);
  input.value = row[key] || '';
  input.addEventListener('input', () => { row[key] = input.value; });
  return input;
}
function removable(el, list, row) {
  el.querySelector('.f-remove').addEventListener('click', () => { list.splice(list.indexOf(row), 1); drawEditor(); });
}

function videoRow(row, i) {
  const el = fromTemplate('video-row');
  el.dataset.at = `video-${i}`;
  bindInput(el, '.f-title', row, 'title');
  bindInput(el, '.f-link', row, 'link');
  removable(el, editing.rows.videos, row);
  return el;
}

function scriptureRow(row, i) {
  const el = fromTemplate('scripture-row');
  el.dataset.at = `item-${i}`;
  setText(el.querySelector('.f-label'), row.item.label);
  removable(el, editing.rows.items, row);
  return el;
}

function textRow(row, i) {
  const el = fromTemplate('text-row');
  el.dataset.at = `item-${i}`;
  bindInput(el, '.f-title', row, 'title');
  bindInput(el, '.f-heading', row, 'heading');
  bindInput(el, '.f-text', row, 'text');
  for (const r of el.querySelectorAll('.f-look input')) {
    r.name = `look-${row.id}`;
    r.checked = (row.look || 'page') === r.value;
    r.addEventListener('change', () => { if (r.checked) row.look = r.value; });
  }
  removable(el, editing.rows.items, row);
  return el;
}

const isClipRow = (row) => row.kind === 'file' && (row.want === 'clip' || row.fileKind === 'clip');

function fileRow(row, i) {
  const el = fromTemplate('file-row');
  const clip = isClipRow(row);
  if (clip) {
    el.querySelector('.f-input').accept = 'video/mp4,video/quicktime,video/webm,.mp4,.mov,.m4v,.webm';
    for (const sel of ['.f-linklabel', '.f-copy', '.f-help']) el.querySelector(sel).hidden = true;
    el.querySelector('.f-clipnote').hidden = false;
  }
  el.dataset.at = `item-${i}`;
  bindInput(el, '.f-title', row, 'title');
  const link = el.querySelector('.f-link');
  const fileWords = () => setText(el.querySelector('.f-file'), row.file ? (clip ? `Video ready${row.name ? `: ${row.name}` : ''} ✓` : `${row.fileKind === 'pdf' ? 'PDF' : 'Picture'} ready${row.name ? `: ${row.name}` : ''} ✓`) : (clip ? 'No video yet.' : 'No picture or PDF yet.'));
  fileWords();
  const progress = el.querySelector('.f-progress');
  const done = (b, name) => {
    row.file = b.id; row.type = b.type; row.fileKind = b.kind; row.name = name || b.name || '';
    if (!row.title) { row.title = (row.name || '').replace(/\.[a-z0-9]+$/i, '').slice(0, 60); el.querySelector('.f-title').value = row.title; }
    fileWords();
  };
  el.querySelector('.f-input').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const b = await upload(file, (words) => setText(progress, words), clip);
    if (b) { done(b, file.name); setText(progress, ''); }
  });
  el.querySelector('.f-copy').addEventListener('click', async () => {
    const url = link.value.trim();
    if (!url) { setText(progress, 'Paste a link first.'); return; }
    setText(progress, 'Copying it from that link…');
    const r = await request('/v1/classroom/files', { method: 'POST', body: { url, name: '' }, timeoutMs: 40000 });
    if (r.ok && r.body) { done(r.body, r.body.name); setText(progress, `Copied (${logic.size(r.body.bytes)}).`); link.value = ''; }
    else setText(progress, (r.body && r.body.error) || 'That link could not be copied. Try again, or upload the file.');
  });
  removable(el, editing.rows.items, row);
  return el;
}

/** Sends a file in parts; answers the finished file, or null (words said). */
async function upload(file, say, wantClip) {
  // A phone may report no type for a video: take it from the name then.
  const byName = { mov: 'video/quicktime', mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm' }[(file.name.split('.').pop() || '').toLowerCase()];
  const type = file.type || byName || '';
  const isClip = R.isClipType(type);
  if (wantClip && !isClip) { say('Choose a video (MP4, MOV or WebM).'); return null; }
  if (!R.CLASSROOM_FILE_TYPES.includes(type) && !isClip) { say('Only a picture (JPEG, PNG, GIF, WebP), a PDF or a video (MP4, MOV, WebM) can go on the screen.'); return null; }
  if (file.size > R.fileLimits(type).max) { say(isClip ? `That video is ${logic.size(file.size)}; 200 MB at most.` : `That file is ${logic.size(file.size)}; 20 MB at most.`); return null; }
  say(`Sending ${logic.size(file.size)}…`);
  const start = await request('/v1/classroom/files', { method: 'POST', body: { type, bytes: file.size, name: file.name } });
  if (!start.ok || !start.body) { say((start.body && start.body.error) || 'Could not start the upload.'); return null; }
  const { id, parts, partBytes } = start.body;
  const bytes = new Uint8Array(await file.arrayBuffer());
  for (let n = 0; n < parts; n += 1) {
    let r = null;
    for (let tries = 0; tries < 3; tries += 1) {
      r = await request(`/v1/classroom/files/${id}/${n}`, { method: 'PUT', body: bytes.subarray(n * partBytes, (n + 1) * partBytes), timeoutMs: 30000 });
      if (r.ok) break;
    }
    if (!r || !r.ok) { say('The upload stopped (the internet?). Try again.'); return null; }
    say(`Sending… ${Math.round(((n + 1) / parts) * 100)}%`);
  }
  const fin = await request(`/v1/classroom/files/${id}/done`, { method: 'POST', body: {} });
  if (!fin.ok || !fin.body) { say((fin.body && fin.body.error) || 'The upload did not finish. Try again.'); return null; }
  return fin.body;
}

function addRow(kind) {
  if (!editing) return;
  if (kind === 'video') editing.rows.videos.push({ id: logic.newButtonId(), title: '', link: '' });
  else if (kind === 'text') editing.rows.items.push({ id: logic.newButtonId(), kind: 'text', title: '', heading: '', text: '', look: 'page' });
  else if (kind === 'clip') editing.rows.items.push({ id: logic.newButtonId(), kind: 'file', want: 'clip', title: '' });
  else editing.rows.items.push({ id: logic.newButtonId(), kind: 'file', title: '' });
  drawEditor();
}

async function saveEditor() {
  if (!editing) return;
  for (const el of document.querySelectorAll('.edit-row.is-bad')) el.classList.remove('is-bad');
  const out = logic.buttonsFromRows(editing.rows, R);
  if (!out.ok) {
    setText($('edit-note'), out.error);
    const bad = out.at && document.querySelector(`.edit-row[data-at="${out.at}"]`);
    if (bad) { bad.classList.add('is-bad'); bad.scrollIntoView({ block: 'center' }); }
    return;
  }
  $('edit-save').disabled = true;
  setText($('edit-note'), 'Saving…');
  const r = await request('/v1/classroom/buttons', { method: 'PUT', body: { baseRev: editing.rev, buttons: out.buttons } });
  $('edit-save').disabled = false;
  if (r.status === 409 && r.body && r.body.reason === 'stale') {
    editing = { rev: r.body.rev, rows: logic.rowsFromButtons(R.sanitizeButtons(r.body.buttons)) };
    drawEditor();
    setText($('edit-note'), 'Someone else changed the buttons just now. Here is their list; make your change again.');
    return;
  }
  if (!r.ok) { setText($('edit-note'), (r.body && r.body.error) || 'Could not save. Try again.'); return; }
  closeEditor();
  pressNote('Buttons saved for every leader ✓');
  poll();
}

/* ── Scripture (owner 2026-11-29) ── */

const VERSION_KEY = 'awanaScriptureVersion.v1'; // this phone's last pick (a convenience)
let scripture = null; // { lookup } once the card has opened
let scLooked = null; // { key, item }
let scTimer = null;

const scVersion = () => (R && R.SCRIPTURE_VERSIONS.some((v) => v.id === $('sc-ver').value) ? $('sc-ver').value : 'KJV');

async function openScripture() {
  const card = $('scripture');
  const open = card.hidden;
  card.hidden = !open;
  $('tile-scripture').setAttribute('aria-expanded', String(open));
  if (!open) return;
  if (!scripture) {
    try {
      const [{ createLookup }, { attachAutocomplete }] = await Promise.all([import(`../bible/lookup.js${V}`), import(`../bible/autocomplete.js${V}`)]);
      const lookup = createLookup({ base: new URL('../bible/', import.meta.url), esv: (q) => request(`/v1/scripture/esv?q=${encodeURIComponent(q)}`) });
      scripture = { lookup };
      for (const v of R.SCRIPTURE_VERSIONS) {
        const o = document.createElement('option');
        o.value = v.id;
        o.textContent = `${v.id} · ${v.name}`;
        $('sc-ver').append(o);
      }
      const saved = store.get(VERSION_KEY);
      $('sc-ver').value = R.SCRIPTURE_VERSIONS.some((v) => v.id === saved) ? saved : R.CAST_SCRIPTURE_VERSION;
      $('sc-ver').addEventListener('change', () => { store.set(VERSION_KEY, scVersion()); scDrawVersion(); scLooked = null; $('sc-preview').hidden = true; if ($('sc-ref').value.trim()) scSoon(); });
      attachAutocomplete({ input: $('sc-ref'), list: $('sc-suggest'), hint: $('sc-hint'), index: () => lookup.loadedIndex(scVersion()), onPick: scSoon });
      $('sc-ref').addEventListener('input', scSoon);
      scDrawVersion();
    } catch {
      setText($('sc-note'), 'Scripture did not load. Check the internet, then try again.');
      return;
    }
  }
  $('sc-ref').focus();
}

function scDrawVersion() {
  $('sc-notice').hidden = scVersion() !== 'ESV';
  scripture.lookup.indexFor(scVersion()).catch(() => {});
}

function scSoon() {
  clearTimeout(scTimer);
  if (scLooked && scLooked.key !== `${scVersion()}|${$('sc-ref').value.trim()}`) { scLooked = null; $('sc-preview').hidden = true; }
  scTimer = setTimeout(() => { scLook(true); }, scVersion() === 'ESV' ? 900 : 350);
}

/** The typed reference looked up and previewed: the item, or null (the note says why unless quiet). */
async function scLook(quiet = false) {
  if (!scripture) return null;
  const text = $('sc-ref').value.trim();
  const key = `${scVersion()}|${text}`;
  if (scLooked && scLooked.key === key) return scLooked.item;
  const note = $('sc-note');
  const fail = (words) => { $('sc-preview').hidden = true; scLooked = null; if (!quiet) setText(note, words); return null; };
  if (!text) return fail('Type a verse, like John 3:16.');
  if (!quiet) setText(note, 'Looking it up…');
  const found = await scripture.lookup.look(text, scVersion());
  if (`${scVersion()}|${$('sc-ref').value.trim()}` !== key) return null;
  if (!found.ok) return fail(found.error);
  const item = R.sanitizeItem({ id: logic.newButtonId(), kind: 'scripture', ref: found.ref, version: found.version, pages: found.pages });
  if (!item) return fail('That passage is too long for one send. Send fewer verses.');
  setText(note, '');
  setText($('sc-label'), item.label);
  $('sc-text').replaceChildren(...R.scriptureRuns(item.pages.join(' ')).map((r) => {
    if (r.n) { const sup = document.createElement('sup'); sup.className = 'vn'; sup.textContent = r.n; return sup; }
    return document.createTextNode(`${r.t} `);
  }));
  $('sc-preview').hidden = false;
  scLooked = { key, item };
  return item;
}

async function scShow(e) {
  e.preventDefault();
  clearTimeout(scTimer);
  const item = await scLook();
  if (item) press('item', { item }, `${item.label} is going up`);
}

/** Save as a button: the newest list, this one added (the shared list's own limit), saved with its rev. */
async function scSave() {
  clearTimeout(scTimer);
  const item = await scLook();
  if (!item) return;
  const note = $('sc-note');
  setText(note, 'Saving…');
  for (let tries = 0; tries < 2; tries += 1) {
    const r = await request('/v1/classroom/buttons');
    if (!r.ok || !r.body) break;
    const buttons = R.sanitizeButtons(r.body.buttons);
    if (buttons.items.length >= R.CLASSROOM_ITEMS_MAX) { setText(note, `The list is full (${R.CLASSROOM_ITEMS_MAX} buttons). Remove one under Edit buttons first.`); return; }
    // Crossway keeps stored ESV text short (https://api.esv.org/#copyright).
    const esvKept = buttons.items.reduce((n, b) => n + R.esvVerses(b), 0);
    if (esvKept + R.esvVerses(item) > R.ESV_SAVED_VERSES_MAX) { setText(note, `The buttons can keep ${R.ESV_SAVED_VERSES_MAX} ESV verses at most (Crossway's limit). Remove an ESV button, or save it in the KJV.`); return; }
    const w = await request('/v1/classroom/buttons', { method: 'PUT', body: { baseRev: r.body.rev, buttons: { ...buttons, items: [...buttons.items, { ...item, id: logic.newButtonId() }] } } });
    if (w.ok) { setText(note, `Saved: ${item.label} is a button now ✓`); poll(); return; }
    if (!(w.status === 409 && w.body && w.body.reason === 'stale')) { setText(note, (w.body && w.body.error) || 'Could not save. Try again.'); return; }
  }
  setText(note, 'Could not save. Try again.');
}

/* ── Wake lock ── */
async function holdWake() {
  try { if ('wakeLock' in navigator && !wakeLock && !document.hidden) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); } } catch { wakeLock = null; }
}
function releaseWake() { if (wakeLock) wakeLock.release().catch(() => {}); wakeLock = null; }

/* ── Start ── */
async function start() {
  [R, logic] = await Promise.all([import(`../src/shared/classroomRemote.js${V}`), import(`./logic.js${V}`)]);
  // Loaded up front so the Share tap goes straight to the browser's picker (it wants a fresh tap).
  try { screenShare = await import(`../src/shared/screenShare.js${V}`); } catch { /* no sharing here */ }
  $('tile-share').hidden = !(screenShare && screenShare.canShareScreen());
  $('tile-share').addEventListener('click', shareMyScreen);
  $('btn-stop-share').addEventListener('click', () => endShare('Stopped sharing'));
  $('signin-form').addEventListener('submit', signIn);
  $('signout').addEventListener('click', signOut);
  $('video-tiles').addEventListener('click', onTile);
  $('item-tiles').addEventListener('click', onTile);
  $('btn-back').addEventListener('click', () => press('back', null, 'Back to the schedule'));
  $('tile-sparks').addEventListener('click', () => press('preview', { look: 'sparks', hold: true }, 'The Sparks screen is going up', $('tile-sparks')));
  $('video').addEventListener('click', (e) => {
    const b = e.target.closest('[data-op]');
    if (!b) return;
    const data = { op: b.dataset.op };
    if (b.dataset.by) data.by = Number(b.dataset.by);
    if (b.dataset.step) data.step = Number(b.dataset.step);
    press('video', data, b.textContent.trim());
  });
  $('pdf').addEventListener('click', (e) => {
    const b = e.target.closest('[data-step]');
    if (b) press('page', { step: Number(b.dataset.step) }, Number(b.dataset.step) > 0 ? 'Next page' : 'Page back');
  });
  $('btn-edit').addEventListener('click', openEditor);
  $('tile-scripture').addEventListener('click', openScripture);
  $('sc-form').addEventListener('submit', scShow);
  $('sc-save').addEventListener('click', scSave);
  $('add-video').addEventListener('click', () => addRow('video'));
  $('add-file').addEventListener('click', () => addRow('file'));
  $('add-text').addEventListener('click', () => addRow('text'));
  $('add-clip').addEventListener('click', () => addRow('clip'));
  $('edit-cancel').addEventListener('click', closeEditor);
  $('edit-save').addEventListener('click', saveEditor);
  wireMark();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { stopPolling(); return; }
    if (session()) { startPolling(); holdWake(); }
  });
  window.addEventListener('online', () => { if (session()) startPolling(); });
  window.addEventListener('storage', (e) => {
    if (e.key !== SESSION_KEY && e.key !== null) return;
    if (session()) showSignedIn(); else showSignedOut('Signed out on this phone.');
  });
  try {
    if (typeof window.sparksRemoteBase === 'string') base = window.sparksRemoteBase;
    else {
      const res = await fetch(SYNC_INDEX, { cache: 'no-store', signal: AbortSignal.timeout ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : undefined });
      const d = res.ok ? await res.json() : null;
      const url = d && typeof d.url === 'string' ? d.url.trim().replace(/\/+$/, '') : '';
      if (/^https:\/\/[^\s?#]+$/.test(url)) base = url;
    }
  } catch { /* no service named: the sign-in says so */ }
  if (session() && base) showSignedIn();
  else showSignedOut(base ? '' : 'The sync service is not reachable right now. Reload in a minute.');
}

start();
