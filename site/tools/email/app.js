// Club email (owner 2026-11-13; awana.kvbchurch.org/tools/email/, unlisted): a
// director signs in with their own code, writes to the parents of their own
// club, adds pictures and files, sends a test to themselves, then sends. The
// Worker (worker/src/clubmail.js, routes.md 10.19) reads the parents' addresses
// from TwoTimTwo itself and sends from the Awana mailbox: this page never sees
// an address, only how many there are.
//
// The owner signs in with the church passphrase AND the owner's code, and gets
// the Directors card too. The owner's code is kept in memory only.
//
// Sending is a row of small steps the page asks for one at a time (`/step`),
// so a big file never rides one long request. A send whose answer never came
// is NOT tried again: the page says to look in the mailbox's Sent folder.

import {
  FILE_ACCEPT, INLINE_TYPES, PICTURE_KEEP_BYTES, PICTURE_LINE, PICTURE_MAX_PX, hasWords, missingPictures, missingWords, parseMessage, pictureLine, withoutPictures,
  previewHtml, problemWords, recipientWords, sizeWords, stepRetryable, totalWords,
  activityWords, blocksToText, bounceWords, cleanLink, codeFromHash, domToText, laterTime, lookChoices, lookStyle, richModel, secretWords, whenWords,
} from './logic.js';
import { linked } from './mailhtml.js';

const SYNC_INDEX = new URL('/lobby/shared/sync.json', location.href).href;
const SESSION_RE = /^v1\.\d+\.\d+\.[A-Za-z0-9_-]{20,}$/;
const TOKEN_KEY = 'awanaMailToken.v1';
const DRAFT_KEY = 'awanaClubMailDraft.v1';
const TIMEOUT_MS = 30000;
const CONFIRM_MS = 4000;
/** After the second tap on Send, this many seconds pass (with Cancel) before anything goes out (owner 2026-11-14). */
const UNDO_S = typeof window.clubMailUndoS === 'number' ? window.clubMailUndoS : 30;
const BOUNCE_LOOK_MS = 7 * 24 * 60 * 60 * 1000;
const STEP_TRIES = 5;
const STEP_WAIT_MS = 3000;

const $ = (id) => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private window */ } },
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let base = '';
let ownerCode = '';          // memory only
let ownerSession = '';       // used only together with ownerCode
/** @type {any} */
let me = null;
/** @type {{ name: string, type: string, size: number, inline: boolean, bytes: Uint8Array, url: string }[]} */
let files = [];
/** @type {any} */
let toCount = null;
let busy = false;
let armed = 0;
/** A message on its way: `/step` goes on from here after a problem. @type {{ id: string, test: boolean }|null} */
let running = null;
/** The message as last uploaded, until anything in it changes (a test, then the real send, upload once). */
let uploadedId = '';
let drawTimer = 0;
/** The countdown before a send: its timer and the seconds left. */
let undoTimer = 0;
let undoLeft = 0;
/** Anything in the message changed: what was uploaded or on its way no longer matches. */
const changed = () => { running = null; uploadedId = ''; if (undoTimer) stopUndo('Not sent: the message changed.'); };

const token = () => (store.get(TOKEN_KEY) || '').trim();

function request(path, opts = {}) {
  const headers = {};
  const raw = opts.raw !== undefined;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (raw) headers['Content-Type'] = typeof opts.raw === 'string' ? 'text/plain' : 'application/octet-stream';
  if (ownerCode && ownerSession) { headers.Authorization = `Bearer ${ownerSession}`; headers['X-Mail-Owner'] = ownerCode; }
  else if (opts.session) headers.Authorization = `Bearer ${opts.session}`;
  else if (token()) headers['X-Mail-Token'] = token();
  return fetch(base + path, {
    method: opts.method || 'GET',
    headers,
    body: raw ? opts.raw : (opts.body === undefined ? undefined : JSON.stringify(opts.body)),
    cache: 'no-store',
    signal: AbortSignal.timeout ? AbortSignal.timeout(opts.timeoutMs || TIMEOUT_MS) : undefined,
  }).then(
    (res) => res.json().then((b) => ({ ok: res.ok, status: res.status, body: b }), () => ({ ok: res.ok, status: res.status, body: null })),
    () => ({ ok: false, status: 0, body: null }),
  );
}

function setStatus(id, words, kind = '') {
  const el = $(id);
  el.textContent = words;
  el.className = `status${kind ? ` ${kind}` : ''}`;
  if (id === 'status') drawSay();
}

/** On a phone the words and the bar sit on the two buttons (index.html .say): there only while there is something to say, with OK once it is over. */
function drawSay() {
  const words = Boolean($('status').textContent);
  $('say').classList.toggle('on', words || !$('progress').hidden);
  $('status-ok').hidden = !words || busy || Boolean(undoTimer);
}

/** A phone's buttons share one row at the foot, so their words are shorter. */
const phone = matchMedia('(max-width: 900px)');
/** The Send button's words. */
function sendWords() {
  const n = toCount && toCount.addresses;
  if (running && !running.test) return phone.matches ? 'Carry on' : 'Carry on sending';
  if (!n) return phone.matches ? 'Send' : 'Send to parents';
  return phone.matches ? `Send to ${n}` : `Send to ${n} ${n === 1 ? 'address' : 'addresses'}`;
}

// ── signing in ────────────────────────────────────────────────────────────────

function showSignedOut(note = '', owner = false) {
  me = null;
  $('app').hidden = true;
  $('who').hidden = true;
  $('signin').hidden = owner;
  $('owner-signin').hidden = !owner;
  $('swap').hidden = false;
  $('swap-btn').textContent = owner ? 'Director sign-in' : 'Owner sign-in';
  $(owner ? 'owner-note' : 'signin-note').textContent = note;
  $(owner ? 'passphrase' : 'code').focus();
}

async function signIn(event) {
  event.preventDefault();
  const code = $('code').value.trim();
  if (!code) { $('signin-note').textContent = 'Type your code first.'; return; }
  if (!base) { $('signin-note').textContent = 'The service is not reachable right now. Reload in a minute.'; return; }
  $('signin-btn').disabled = true;
  $('signin-note').textContent = 'Signing in…';
  const res = await request('/v1/mail/login', { method: 'POST', body: { code } });
  $('signin-btn').disabled = false;
  if (!res.ok || !res.body || !res.body.token) {
    $('signin-note').textContent = res.status === 401 ? 'That code is not right. Check the email it came in.' : problemWords(res);
    return;
  }
  store.set(TOKEN_KEY, res.body.token);
  $('code').value = '';
  await enter();
}

async function ownerSignIn(event) {
  event.preventDefault();
  const note = $('owner-note');
  const typed = $('passphrase').value, code = $('owner-code').value.trim();
  if (!typed.trim() || !code) { note.textContent = 'Type the passphrase and the owner\'s code.'; return; }
  if (!base) { note.textContent = 'The service is not reachable right now. Reload in a minute.'; return; }
  $('owner-btn').disabled = true;
  note.textContent = 'Signing in… (this takes a second or two)';
  try {
    const plain = (p, o = {}) => fetch(base + p, { method: o.method || 'GET', headers: o.body === undefined ? {} : { 'Content-Type': 'application/json' }, body: o.body === undefined ? undefined : JSON.stringify(o.body), cache: 'no-store' })
      .then((r) => r.json().then((b) => ({ ok: r.ok, status: r.status, body: b }), () => ({ ok: r.ok, status: r.status, body: null })), () => ({ ok: false, status: 0, body: null }));
    const [sp, cc] = await Promise.all([import('./shared/sync-protocol.js'), import('./shared/cloud-crypto.js')]);
    const { res } = await sp.signInWithPassphrase({ request: plain, derive: cc.deriveAuthKey, passphrase: typed });
    const b = res.body || {};
    if (res.status === 401) { note.textContent = 'That is not the passphrase.'; return; }
    if (res.status === 429) { note.textContent = 'Too many wrong tries. Wait a little, then try again.'; return; }
    if (!res.ok || !SESSION_RE.test(b.session || '')) { note.textContent = res.status === 0 ? 'Could not reach the service. Check the internet.' : (b.error || 'Sign-in failed.'); return; }
    ownerSession = b.session; ownerCode = code;
    const check = await request('/v1/mail/directors');
    if (!check.ok) {
      ownerSession = ''; ownerCode = '';
      note.textContent = check.status === 403 ? 'That is not the owner\'s code.' : problemWords(check);
      return;
    }
    $('passphrase').value = ''; $('owner-code').value = '';
    if ($('owner-keep').checked) {
      // Stay signed in on this device: a token like a director's is kept, never the code or the passphrase.
      const kept = await request('/v1/mail/owner/keep', { method: 'POST', body: {} });
      if (kept.ok && kept.body && kept.body.token) { store.set(TOKEN_KEY, kept.body.token); ownerSession = ''; ownerCode = ''; }
    }
    await enter(check.body);
  } catch {
    note.textContent = 'This browser could not sign in (it may be too old).';
  } finally {
    $('owner-btn').disabled = false;
  }
}

async function signOut() {
  // A send counting down must not fire after signing out, even if someone signs back in
  // within the countdown (SITE-BUG-10): stop the timer and forget the message's state.
  stopUndo();
  running = null; uploadedId = '';
  for (const f of files) if (f.url) URL.revokeObjectURL(f.url);
  files = [];
  if (!ownerCode && token()) await request('/v1/mail/logout', { method: 'POST', body: {} });
  store.set(TOKEN_KEY, null);
  ownerCode = ''; ownerSession = '';
  showSignedOut('Signed out on this device.');
}

/** Signed in: who am I, then the page. @param {any} [directors] the owner's list, already read */
async function enter(directors) {
  const res = await request('/v1/mail/me');
  if (!res.ok || !res.body) {
    if (res.status === 401) { store.set(TOKEN_KEY, null); showSignedOut('Your sign-in ended. Sign in again.'); } else showSignedOut(problemWords(res));
    return;
  }
  me = res.body;
  $('signin').hidden = true; $('owner-signin').hidden = true; $('swap').hidden = true;
  $('app').hidden = false; $('who').hidden = false;
  $('who-name').textContent = me.name;
  $('club').replaceChildren(...clubChoices().map((c) => new Option(c.name, c.id)));
  $('club-field').hidden = me.clubs.length < 2;
  const saved = readDraft();
  if (saved.club && clubChoices().some((c) => c.id === saved.club)) $('club').value = saved.club;
  drawLooks(saved.look);
  $('subject').value = saved.subject; setText(saved.text);
  $('pick-file').accept = FILE_ACCEPT;
  const notice = me.ready ? secretWords(me.secretDaysLeft) : 'Sending is not set up yet: the Microsoft app for the Awana mailbox has not been added (worker/README.md, "Club email"). You can write, but not send.';
  $('setup').hidden = !notice;
  $('setup').textContent = notice;
  $('env-reply').textContent = `${me.name} <${me.replyTo}>`;
  $('directors-card').hidden = !me.office;
  if (me.office) drawDirectors(directors || (await request('/v1/mail/directors')).body);
  draw();
  loadCount();
  loadLog();
  loadLater();
  loadStarters();
}

// ── the message ───────────────────────────────────────────────────────────────

function readDraft() {
  try { const d = JSON.parse(store.get(DRAFT_KEY) || '{}'); return { club: String(d.club || ''), look: String(d.look || ''), subject: String(d.subject || ''), text: String(d.text || '') }; } catch { return { club: '', look: '', subject: '', text: '' }; }
}
/** The clubs to choose from: each of the sender's, then all of them at once when there is more than one. */
const clubChoices = () => (me ? [...me.clubs, ...(me.all ? [me.all] : [])] : []);
const clubNow = () => (me ? clubChoices().find((c) => c.id === $('club').value) || me.clubs[0] : null);
/** The design the director wants (the club's own until they pick another); "all clubs" has no club design, so it shows the next one without forgetting this. */
let lookWant = '';
/** The designs the chosen club's email may wear. @param {string} [want] a design to choose (a saved draft's, a sent email's) */
function drawLooks(want) {
  if (want) lookWant = want;
  const choices = lookChoices(me.looks, clubNow());
  $('look').replaceChildren(...choices.map((c) => new Option(c.name, c.id)));
  if (choices.some((c) => c.id === lookWant)) $('look').value = lookWant;
}

/** The mailbox the chosen club's email is sent from: its own when it has one (Puggles), else the Awana one. */
const fromNow = () => clubNow()?.from || me.from;

function draw() {
  if (!me) return;
  const subject = $('subject').value.trim(), text = $('text').value;
  store.set(DRAFT_KEY, subject || text.trim() ? JSON.stringify({ club: $('club').value, look: $('look').value, subject, text }) : null);
  const lost = missingPictures(text, files);
  const blocks = parseMessage(withoutPictures(text, lost), files);
  sayLost(lost);
  $('env-from').textContent = `KVBC Awana <${fromNow()}>`;
  $('env-subject').textContent = subject || '(no subject yet)';
  const style = lookStyle($('look').value, clubNow(), me.awana);
  $('preview').className = style ? 'designed' : '';
  $('preview').innerHTML = hasWords(blocks)
    ? previewHtml(blocks, files, { sender: me.name, club: clubNow().label || clubNow().name, style, art: './art/' })
    : '<p class="empty">Your message shows here as you type.</p>';
  const t = totalWords(files, me.limits.totalBytes);
  $('total').textContent = t.words;
  $('total').className = `total${t.over ? ' bad' : ''}`;
  $('files').replaceChildren(...files.map((f, i) => {
    const li = document.createElement('li');
    const name = Object.assign(document.createElement('span'), { className: 'name', textContent: f.name });
    const kind = Object.assign(document.createElement('span'), { className: 'kind', textContent: `${f.inline ? 'picture in the message' : 'attached'} · ${sizeWords(f.size)}` });
    const rm = Object.assign(document.createElement('button'), { type: 'button', className: 'quiet', textContent: 'Remove' });
    rm.setAttribute('aria-label', `Remove ${f.name}`);
    rm.addEventListener('click', () => removeFile(i));
    li.append(name, kind, rm);
    return li;
  }));
  drawProofUndo();
  refreshButtons();
}

/** The status line asks for a lost picture while one is lost, unless it is saying something else. */
let lostSaid = '';
/** Those words, once OK was tapped on them: the message still shows the place, so they are not said again. */
let lostHushed = null;
function sayLost(lost) {
  const words = lost.length ? missingWords(lost) : '';
  const now = $('status').textContent;
  if (!words) lostHushed = null;
  if (words !== lostHushed && words !== now && (now === lostSaid || !now)) setStatus('status', words, words ? 'bad' : '');
  lostSaid = words;
}

function refreshButtons() {
  const blocks = parseMessage($('text').value, files);
  const ready = Boolean(me && me.ready && $('subject').value.trim() && hasWords(blocks) && !missingPictures($('text').value, files).length && !totalWords(files, me.limits.totalBytes).over);
  $('test').disabled = busy || !ready || Boolean(undoTimer);
  $('send').disabled = busy || !ready || !(toCount && toCount.addresses > 0);
  $('later-btn').disabled = $('send').disabled || Boolean(running) || Boolean(undoTimer);
  if (!armed && !undoTimer) $('send').textContent = sendWords();
  drawSay();
}

async function loadCount() {
  toCount = null;
  const line = $('to-line');
  line.className = '';
  line.textContent = 'Counting the parents on the registration system…';
  refreshButtons();
  const club = $('club').value;
  const res = await request(`/v1/mail/recipients?club=${encodeURIComponent(club)}`, { timeoutMs: 70000 });
  if (club !== $('club').value) return;
  if (res.status === 401) { store.set(TOKEN_KEY, null); showSignedOut('Your sign-in ended. Sign in again.'); return; }
  if (!res.ok || !res.body) { line.className = 'bad'; line.textContent = `${problemWords(res)} Reload to count again.`; return; }
  toCount = res.body;
  line.className = toCount.addresses ? '' : 'bad';
  line.textContent = recipientWords(toCount);
  refreshButtons();
}

async function loadLog() {
  const res = await request('/v1/mail/log');
  const sends = res.ok && res.body ? res.body.sends : [];
  $('log-card').hidden = !sends.length;
  $('log').replaceChildren(...sends.slice(0, 8).map((s, i) => {
    const li = document.createElement('li');
    const when = new Date(s.at).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const words = Object.assign(document.createElement('div'), { className: 'id' });
    const back = Object.assign(document.createElement('span'), { className: 'back' });
    words.append(Object.assign(document.createElement('b'), { textContent: s.subject }),
      Object.assign(document.createElement('span'), { textContent: `${when} · ${s.clubName} · ${s.recipients} addresses${me.office ? ` · ${s.name}` : ''}` }), back);
    li.append(words);
    if (s.id) {
      const again = Object.assign(document.createElement('button'), { type: 'button', className: 'quiet', textContent: 'Use again' });
      again.addEventListener('click', () => useAgain(s.id, again));
      li.append(again);
      // The newest few, for a week: did any come back? (One small question each; the Worker keeps the answer ten minutes.)
      if (i < 3 && Date.now() - Date.parse(s.at) < BOUNCE_LOOK_MS) {
        request(`/v1/mail/log/${s.id}/bounces`).then((res) => { if (res.ok && res.body) back.textContent = bounceWords(res.body.bounced, res.body.mailbox); });
      }
    }
    return li;
  }));
}

/** What is being written would be replaced: the first tap on `button` only asks, a second within four seconds goes on. */
function mayReplace(button) {
  if (!($('subject').value.trim() || $('text').value.trim()) || button.dataset.armed === '1') { button.dataset.armed = ''; return true; }
  const words = button.textContent;
  button.dataset.armed = '1'; button.classList.add('armed'); button.textContent = 'Tap again: replaces your draft';
  setTimeout(() => { button.dataset.armed = ''; button.classList.remove('armed'); button.textContent = words; }, CONFIRM_MS);
  return false;
}

/** Start a new message from a sent one: its club, subject and words (no pictures or files). */
async function useAgain(id, button) {
  if (busy) return;
  if (!mayReplace(button)) return;
  const res = await request(`/v1/mail/log/${id}`);
  if (!res.ok || !res.body) { setStatus('status', problemWords(res), 'bad'); return; }
  for (const f of files) if (f.url) URL.revokeObjectURL(f.url);
  files = [];
  if (clubChoices().some((c) => c.id === res.body.club)) $('club').value = res.body.club;
  drawLooks(res.body.look);
  $('subject').value = res.body.subject;
  setText(blocksToText(res.body.blocks));
  changed();
  draw();
  loadCount();
  setStatus('status', 'Copied into the message. Pictures and files are not copied.');
  $('subject').focus();
}

// ── the message box ───────────────────────────────────────────────────────────
// The box shows the message as it will look (bold, headings, lists, pictures) and is
// the browser's own editing. The hidden #text keeps the same plain text as ever, read
// back out of the box after every change (logic.js domToText): the preview, the saved
// draft and the upload all still read #text.

/** One picture as the box shows it: not editable inside, removable like a letter. */
function pictureNode(f) {
  const div = Object.assign(document.createElement('div'), { className: 'pic', contentEditable: 'false' });
  div.dataset.picture = f.name;
  div.append(Object.assign(document.createElement('img'), { src: f.url, alt: f.name }));
  return div;
}

/** A picture the draft lost, where it was in the message: add it again, or take it out. @param {string} name */
function lostNode(name) {
  const div = Object.assign(document.createElement('div'), { className: 'pic lost', contentEditable: 'false' });
  div.dataset.picture = name;
  const words = document.createElement('b');
  words.append('Add this picture again', Object.assign(document.createElement('span'), { textContent: name }));
  const add = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Add it' });
  add.addEventListener('click', () => { if (busy) return; replacing = div; $('pick-picture').click(); });
  const rm = Object.assign(document.createElement('button'), { type: 'button', className: 'quiet', textContent: 'Remove' });
  rm.setAttribute('aria-label', `Remove ${name}`);
  rm.addEventListener('click', () => { if (busy) return; div.remove(); syncRich(); });
  div.append(words, add, rm);
  return div;
}
/** The lost picture being added again: the picture picked goes in its place. @type {HTMLElement|null} */
let replacing = null;

/** Fill the box from the text (a saved draft, a sent email used again, a starter, a removed picture). */
function renderRich() {
  const nodes = richModel(parseMessage($('text').value, files)).map((m) => {
    if ('heading' in m) return Object.assign(document.createElement('h2'), { textContent: m.heading });
    if ('items' in m) {
      const ul = document.createElement('ul');
      for (const i of m.items) { const li = document.createElement('li'); li.innerHTML = linked(i); ul.append(li); }
      return ul;
    }
    if ('picture' in m) return pictureNode(files[m.picture]);
    const lost = PICTURE_LINE.exec(m.line.trim());
    if (lost) return lostNode(lost[1]);
    const div = document.createElement('div');
    if (m.line) div.innerHTML = linked(m.line); else div.append(document.createElement('br'));
    return div;
  });
  $('rich').replaceChildren(...nodes);
}

/** The message, set from outside the box. @param {string} text */
function setText(text) {
  $('text').value = text;
  renderRich();
}

/** The box changed: read it back into the text, and draw the preview shortly. */
function syncRich() {
  $('text').value = domToText($('rich'));
  // A picture deleted in the box is no longer a picture of the message.
  const kept = new Set(Array.from($('rich').querySelectorAll('[data-picture]'), (n) => n.dataset.picture));
  const gone = files.filter((f) => f.inline && !kept.has(f.name));
  if (gone.length) { for (const f of gone) if (f.url) URL.revokeObjectURL(f.url); files = files.filter((f) => !gone.includes(f)); }
  changed();
  clearTimeout(drawTimer);
  drawTimer = setTimeout(draw, 250);
}

/** One of the browser's own editing commands on the box, then read it back. */
function richCommand(name, value) {
  $('rich').focus();
  document.execCommand(name, false, value);
  syncRich();
}

/** The element of that kind the cursor is in, inside the box. @param {string} tag */
function cursorIn(tag) {
  const sel = window.getSelection();
  let n = sel && sel.rangeCount ? sel.anchorNode : null;
  while (n && n !== $('rich')) { if (n.nodeType === 1 && n.tagName === tag) return n; n = n.parentNode; }
  return null;
}

function addLink() {
  const sel = window.getSelection();
  const range = sel && sel.rangeCount && $('rich').contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
  const url = cleanLink(window.prompt('Web address for the link', 'https://'));
  if (!url) { setStatus('status', 'That is not a web address, so no link was added.', 'bad'); return; }
  setStatus('status', '');
  $('rich').focus();
  if (range) { sel.removeAllRanges(); sel.addRange(range); }
  // Selected words become the link; with nothing selected the address itself goes in (the email makes it a link).
  if (range && !range.collapsed) richCommand('createLink', url); else richCommand('insertText', url);
}

/**
 * The picture goes after the line the cursor is on (at the end when the cursor is elsewhere), or in the
 * place of the lost picture it stands for: the one being added again, else one by the same name.
 */
function insertPicture(f) {
  const rich = $('rich');
  const boxes = Array.from(rich.querySelectorAll('.pic.lost'));
  const lost = boxes.find((n) => n === replacing) || boxes.find((n) => n.dataset.picture.toLowerCase() === f.name.toLowerCase());
  replacing = null;
  if (lost) { lost.replaceWith(pictureNode(f)); $('text').value = domToText(rich); return; }
  const sel = window.getSelection();
  let at = sel && sel.rangeCount && rich.contains(sel.anchorNode) ? sel.anchorNode : null;
  while (at && at.parentNode !== rich) at = at.parentNode;
  rich.insertBefore(pictureNode(f), at ? at.nextSibling : null);
  $('text').value = domToText(rich);
}

// ── The writing helper (owner 2026-12-03; worker/src/routes.md 10.28) ─────────
// Subject ideas from the message, and a spelling and grammar check, from
// Cloudflare's free AI through the sync service. The Worker refuses a message
// that names a child (it never reaches the AI) and says so; the page shows it.

async function suggestSubjects() {
  const text = $('text').value.trim();
  const list = $('subject-list');
  list.replaceChildren();
  if (!text) { $('subject-note').textContent = 'Write the message first; the ideas come from it.'; return; }
  $('subject-ideas').disabled = true;
  $('subject-note').textContent = 'Thinking…';
  const res = await request('/v1/mail/helper/subjects', { method: 'POST', body: { text } });
  $('subject-ideas').disabled = false;
  if (!res.ok) { $('subject-note').textContent = helperWords(res); return; }
  const ideas = Array.isArray(res.body?.suggestions) ? res.body.suggestions : [];
  $('subject-note').textContent = ideas.length ? 'Tap one to use it.' : 'No ideas this time. Try again.';
  for (const s of ideas) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = s;
    b.addEventListener('click', () => { $('subject').value = s; list.replaceChildren(); $('subject-note').textContent = ''; changed(); draw(); });
    li.appendChild(b);
    list.appendChild(li);
  }
}

/** The corrected text, the text it was made from, and (once used) the text to go back to. */
let proofText = '';
let proofFrom = '';
let undoText = '';
/** "Undo the fixes" is there only while the message is exactly the corrected one. */
function drawProofUndo() {
  if ($('text').value !== proofText) undoText = '';
  $('proof-undo').hidden = !undoText;
}
async function proofread() {
  const text = $('text').value;
  undoText = ''; drawProofUndo();
  $('proof').hidden = true;
  if (!text.trim()) { $('proof-status').textContent = 'Write the message first.'; return; }
  $('proofread').disabled = true;
  $('proof-status').textContent = 'Checking… (up to half a minute for a long message)';
  const res = await request('/v1/mail/helper/proofread', { method: 'POST', body: { text }, timeoutMs: 90000 });
  $('proofread').disabled = false;
  if (!res.ok) { $('proof-status').textContent = helperWords(res); return; }
  if (res.body?.turnedDown) { $('proof-status').textContent = 'Nothing was changed: the check tried to change a date, a number or a link. Read it over yourself, or check again.'; return; }
  if (res.body?.unchanged || !Array.isArray(res.body?.changes) || !res.body.changes.length) { $('proof-status').textContent = 'No mistakes found.'; return; }
  proofText = String(res.body.text || ''); proofFrom = text;
  $('proof-status').textContent = '';
  $('proof-note').textContent = `${res.body.changes.length} ${res.body.changes.length === 1 ? 'fix' : 'fixes'}:`;
  $('proof-changes').replaceChildren(...res.body.changes.map((c) => { const li = document.createElement('li'); li.textContent = c; return li; }));
  $('proof').hidden = false;
}

/** A refusal from the helper, in plain words. @param {{ status: number, body: any }} res */
function helperWords(res) {
  if (res.status === 0) return 'Could not reach the service. Check the internet.';
  if (res.status === 401) return 'Signed out: sign in again.';
  return (res.body && typeof res.body.error === 'string') ? res.body.error : 'That did not work. Try again in a minute.';
}

function wireHelper() {
  $('subject-ideas').addEventListener('click', suggestSubjects);
  $('proofread').addEventListener('click', proofread);
  $('proof-use').addEventListener('click', () => {
    $('proof').hidden = true;
    if ($('text').value !== proofFrom) { $('proof-status').textContent = 'You have changed the message since this check. Check again.'; return; }
    if (!proofText) return;
    setText(proofText); changed(); undoText = proofFrom; draw();
    $('proof-status').textContent = 'Fixed. Look it over before you send.';
  });
  $('proof-undo').addEventListener('click', () => {
    if (!undoText || busy) return;
    setText(undoText); changed(); draw();
    $('proof-status').textContent = 'The fixes were taken back out.';
  });
  $('proof-keep').addEventListener('click', () => { $('proof').hidden = true; $('proof-status').textContent = ''; });
}

function wireRich() {
  const rich = $('rich');
  try { document.execCommand('defaultParagraphSeparator', false, 'div'); } catch { /* an old browser keeps its own */ }
  rich.addEventListener('input', syncRich);
  // The buttons must not take the cursor out of the box.
  for (const b of document.querySelectorAll('.fmt button')) b.addEventListener('mousedown', (e) => e.preventDefault());
  $('fmt-bold').addEventListener('click', () => richCommand('bold'));
  $('fmt-heading').addEventListener('click', () => richCommand('formatBlock', cursorIn('H2') ? 'div' : 'h2'));
  $('fmt-list').addEventListener('click', () => richCommand('insertUnorderedList'));
  $('fmt-link').addEventListener('click', addLink);
  // Only bold is kept: the other shortcuts would show a style the email does not carry.
  rich.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && ['i', 'u'].includes(e.key.toLowerCase())) e.preventDefault(); });
  // Pasted words come in as plain words; a pasted or dropped picture becomes a picture of the message.
  rich.addEventListener('paste', (e) => {
    e.preventDefault();
    const dropped = Array.from((e.clipboardData && e.clipboardData.files) || []);
    if (dropped.length) { takeFiles(dropped); return; }
    const text = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
    if (text) document.execCommand('insertText', false, text);
  });
  const card = rich.closest('.card');
  card.addEventListener('dragover', (e) => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault(); });
  card.addEventListener('drop', (e) => {
    const dropped = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
    if (!dropped.length) return;
    e.preventDefault();
    takeFiles(dropped);
  });
}

/** Pasted or dropped files: pictures go into the message, anything else is attached. @param {File[]} list */
async function takeFiles(list) {
  if (!me || busy) return;
  changed();
  const pictures = list.filter((f) => INLINE_TYPES.includes(f.type)), others = list.filter((f) => !INLINE_TYPES.includes(f.type));
  if (pictures.length) await addFiles(pictures, true);
  if (others.length) await addFiles(others, false);
}

// ── starter emails ────────────────────────────────────────────────────────────

/** @type {{ canChange: boolean, list: any[] }} */
let starters = { canChange: false, list: [] };

async function loadStarters() {
  const res = await request('/v1/mail/starters');
  starters = res.ok && res.body ? { canChange: Boolean(res.body.canChange), list: res.body.starters || [] } : { canChange: false, list: [] };
  $('starter-field').hidden = !starters.list.length && !starters.canChange;
  $('starter').replaceChildren(...starters.list.map((s) => new Option(s.name, s.id)));
  $('starter').hidden = !starters.list.length; $('starter-use').hidden = !starters.list.length;
  $('starter-save').hidden = !starters.canChange;
  $('starter-remove').hidden = !starters.canChange || !starters.list.length;
}

function useStarter(button) {
  const s = starters.list.find((x) => x.id === $('starter').value);
  if (!s || busy || !mayReplace(button)) return;
  $('subject').value = s.subject;
  setText(blocksToText(s.blocks));
  changed();
  draw();
  setStatus('status', 'Starter copied in. Change what you need.');
  $('rich').focus();
}

async function saveStarter() {
  const blocks = parseMessage(withoutPictures($('text').value), []).filter((b) => b.t !== 'img');
  if (!hasWords(blocks)) { setStatus('status', 'Write the starter first, then save it.', 'bad'); return; }
  const name = (window.prompt('Name for this starter', $('subject').value.trim()) || '').trim();
  if (!name) return;
  const res = await request('/v1/mail/starters', { method: 'POST', body: { name, subject: $('subject').value, blocks } });
  setStatus('status', res.ok ? `Saved as the starter "${name}". Every director can start from it.` : problemWords(res), res.ok ? 'good' : 'bad');
  if (res.ok) loadStarters();
}

async function removeStarter() {
  const s = starters.list.find((x) => x.id === $('starter').value);
  if (!s) return;
  const res = await request(`/v1/mail/starters/${encodeURIComponent(s.id)}`, { method: 'DELETE' });
  setStatus('status', res.ok ? `The starter "${s.name}" was removed.` : problemWords(res), res.ok ? 'good' : 'bad');
  if (res.ok) loadStarters();
}

// ── a phone: write and preview as two tabs ────────────────────────────────────

function showTab(tab) {
  $('app').dataset.tab = tab;
  for (const b of $('tabs').querySelectorAll('button')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  if (tab === 'preview') draw();
}

// ── pictures and files ────────────────────────────────────────────────────────

/** A big picture made smaller (a JPEG at most PICTURE_MAX_PX wide); a small one as it is. @param {File} file */
async function shrink(file) {
  const asIs = async () => ({ type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) });
  if (file.type === 'image/gif') return asIs();
  try {
    const bmp = await createImageBitmap(file);
    if (file.size <= PICTURE_KEEP_BYTES && bmp.width <= PICTURE_MAX_PX) { bmp.close(); return asIs(); }
    const scale = Math.min(1, PICTURE_MAX_PX / bmp.width);
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * scale), height: Math.round(bmp.height * scale) });
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
    if (!blob || blob.size >= file.size) return asIs();
    return { type: 'image/jpeg', bytes: new Uint8Array(await blob.arrayBuffer()) };
  } catch { return asIs(); }
}

/** @param {FileList|null} list @param {boolean} inline */
async function addFiles(list, inline) {
  for (const file of Array.from(list || [])) {
    if (files.length >= me.limits.files) { setStatus('status', `An email takes at most ${me.limits.files} pictures and files.`, 'bad'); break; }
    const picture = inline && INLINE_TYPES.includes(file.type);
    const made = picture ? await shrink(file) : { type: file.type || 'application/octet-stream', bytes: new Uint8Array(await file.arrayBuffer()) };
    let name = file.name || 'file';
    if (picture && made.type === 'image/jpeg' && !/\.jpe?g$/i.test(name)) name = `${name.replace(/\.[^.]+$/, '')}.jpg`;
    while (files.some((f) => f.name.toLowerCase() === name.toLowerCase())) name = name.replace(/(\.[^.]+)?$/, (ext) => ` (2)${ext || ''}`);
    if (!made.bytes.length) continue;
    files.push({ name, type: made.type, size: made.bytes.length, inline: picture, bytes: made.bytes, url: picture ? URL.createObjectURL(new Blob([made.bytes], { type: made.type })) : '' });
    if (picture) insertPicture(files[files.length - 1]);   // where the cursor is, on a line of its own
  }
  setStatus('status', '');
  draw();
}

function removeFile(i) {
  const f = files[i];
  if (!f || busy) return;
  if (f.url) URL.revokeObjectURL(f.url);
  files.splice(i, 1);
  if (f.inline) setText($('text').value.split('\n').filter((l) => l.trim().toLowerCase() !== pictureLine(f.name).toLowerCase()).join('\n').replace(/\n{3,}/g, '\n\n'));
  changed();
  draw();
}

/** Bytes as base64, in pieces (a small file goes to Microsoft as base64). @param {Uint8Array} bytes */
function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// ── sending ───────────────────────────────────────────────────────────────────

/** Upload the message and its files; answers the draft's id or null (the status says why). */
async function upload() {
  const blocks = parseMessage($('text').value, files);
  const start = await request('/v1/mail/drafts', { method: 'POST', body: { club: $('club').value, look: $('look').value, subject: $('subject').value, blocks, files: files.map((f) => ({ name: f.name, type: f.type, size: f.size, inline: f.inline })) } });
  if (!start.ok || !start.body) { setStatus('status', problemWords(start), 'bad'); return null; }
  const { id, part } = start.body;
  const pieces = start.body.files.reduce((a, f) => a + f.parts, 0);
  let done = 0;
  for (let fi = 0; fi < files.length; fi += 1) {
    const plan = start.body.files[fi];
    const data = plan.enc === 'b64' ? toBase64(files[fi].bytes) : files[fi].bytes;
    for (let n = 0; n < plan.parts; n += 1) {
      const raw = data.slice(n * part, (n + 1) * part);
      let res = null;
      for (let tries = 0; tries < 3; tries += 1) {
        res = await request(`/v1/mail/drafts/${id}/files/${fi}/${n}`, { method: 'PUT', raw });
        if (res.ok || !stepRetryable(res)) break;
        await sleep(1500);
      }
      if (!res.ok) { setStatus('status', `${files[fi].name} did not upload. ${problemWords(res)}`, 'bad'); return null; }
      done += 1;
      $('progress').value = Math.round((60 * done) / pieces);
    }
  }
  return id;
}

/** Ask for steps until the message is sent, unknown, or stuck. */
async function steps() {
  const { id, test } = running;
  let tries = 0;
  for (;;) {
    const res = await request(`/v1/mail/drafts/${id}/step`, { method: 'POST', body: {}, timeoutMs: 90000 });
    if (res.ok && res.body) {
      tries = 0;
      $('progress').value = 60 + Math.round(res.body.percent * 0.4);
      if (res.body.stage === 'unknown') {
        running = null;
        setStatus('status', `Microsoft did not answer when the email was sent, so it may or may not have gone out. Do NOT send it again yet: look in the Sent folder of ${fromNow()} first.`, 'bad');
        return;
      }
      if (res.body.done) {
        running = null;
        if (test) setStatus('status', `Test sent to ${me.replyTo}.`, 'good');
        else finished(res.body.recipients);
        return;
      }
      setStatus('status', res.body.stage === 'files' ? 'Adding the pictures and files…' : (test ? 'Sending the test…' : 'Sending…'));
      continue;
    }
    if (res.status === 404 || res.status === 401) { running = null; setStatus('status', problemWords(res), 'bad'); return; }
    tries += 1;
    if (!stepRetryable(res) || tries >= STEP_TRIES) {
      setStatus('status', `${problemWords(res)} Nothing has been sent${test ? '' : ' to parents'} yet. Press the button to carry on.`, 'bad');
      return;
    }
    setStatus('status', 'Waiting a moment, then trying again…');
    await sleep(STEP_WAIT_MS);
  }
}

function finished(count) {
  const when = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  setStatus('status', `Sent to ${count} ${count === 1 ? 'address' : 'addresses'} at ${when}. A copy came to you.`, 'good');
  for (const f of files) if (f.url) URL.revokeObjectURL(f.url);
  files = [];
  uploadedId = '';
  $('subject').value = ''; setText('');
  draw();
  loadLog();
}

/** @param {boolean} test */
async function go(test) {
  if (busy || !me) return;
  busy = true; armed = 0;
  $('progress').hidden = false;
  refreshButtons();
  try {
    if (!(running && running.test === test)) {
      $('progress').value = 0;
      setStatus('status', files.length ? 'Uploading the pictures and files…' : 'Getting it ready…');
      const id = uploadedId || await upload();
      if (!id) return;
      uploadedId = id;
      const begin = await request(`/v1/mail/drafts/${id}/send`, { method: 'POST', body: { test } });
      if (!begin.ok) {
        if (begin.status === 404) uploadedId = '';
        setStatus('status', begin.status === 404 ? 'That took too long and the upload was cleared. Press the button again.' : problemWords(begin), 'bad');
        return;
      }
      running = { id, test };
    }
    await steps();
  } finally {
    busy = false;
    $('progress').hidden = true;
    refreshButtons();
  }
}

// ── send later ────────────────────────────────────────────────────────────────

/** The messages waiting for their time, each with Cancel (a failed one: Clear). */
async function loadLater() {
  const res = await request('/v1/mail/later');
  const later = res.ok && res.body ? res.body.later : [];
  $('later-card').hidden = !later.length;
  $('later-list').replaceChildren(...later.map((x) => {
    const li = document.createElement('li');
    const words = Object.assign(document.createElement('div'), { className: 'id' });
    const state = x.state === 'failed' ? 'Not sent' : (x.state === 'sending' ? 'Going out now' : `Sends ${whenWords(x.at)}`);
    words.append(Object.assign(document.createElement('b'), { textContent: x.subject }),
      Object.assign(document.createElement('span'), { textContent: `${state} · ${x.clubName}${me.office ? ` · ${x.name}` : ''}` }),
      Object.assign(document.createElement('span'), { className: 'back', textContent: x.state === 'failed' ? x.problem : '' }));
    li.append(words);
    if (x.state !== 'sending') {
      const failed = x.state === 'failed';
      const rm = Object.assign(document.createElement('button'), { type: 'button', className: 'quiet', textContent: failed ? 'Clear' : 'Cancel' });
      const cancel = async () => {
        const out = await request(`/v1/mail/later/${x.id}`, { method: 'DELETE' });
        setStatus('later-status', out.ok || out.status === 404 ? '' : problemWords(out), 'bad');
        loadLater();
      };
      if (failed) rm.addEventListener('click', cancel); else twoTaps(rm, 'Tap again: it will not be sent', cancel);
      li.append(rm);
    }
    return li;
  }));
}

let laterArmed = 0;
async function laterPressed() {
  if (busy || !me) return;
  const t = laterTime($('later-at').value, Date.now());
  if (t.problem) { setStatus('status', t.problem, 'bad'); return; }
  const button = $('later-btn');
  if (Date.now() - laterArmed > CONFIRM_MS) {
    // The first tap only asks: a second within four seconds sets it.
    laterArmed = Date.now();
    button.classList.add('armed');
    button.textContent = `Tap again: sends ${whenWords(t.at)}`;
    setTimeout(() => { if (Date.now() - laterArmed >= CONFIRM_MS) { laterArmed = 0; button.classList.remove('armed'); button.textContent = 'Send later'; } }, CONFIRM_MS + 50);
    return;
  }
  laterArmed = 0; button.classList.remove('armed'); button.textContent = 'Send later';
  busy = true;
  $('progress').hidden = false; $('progress').value = 0;
  refreshButtons();
  try {
    setStatus('status', files.length ? 'Uploading the pictures and files…' : 'Getting it ready…');
    const id = uploadedId || await upload();
    if (!id) return;
    const res = await request(`/v1/mail/drafts/${id}/later`, { method: 'POST', body: { at: new Date(t.at).toISOString() } });
    if (!res.ok) { if (res.status === 404) uploadedId = ''; setStatus('status', res.status === 404 ? 'That took too long and the upload was cleared. Press the button again.' : problemWords(res), 'bad'); return; }
    for (const f of files) if (f.url) URL.revokeObjectURL(f.url);
    files = []; uploadedId = '';
    $('subject').value = ''; setText(''); $('later-at').value = '';
    draw();
    setStatus('status', `Scheduled for ${whenWords(t.at)}. You can cancel it under Waiting to send.`, 'good');
    loadLater();
  } finally {
    busy = false;
    $('progress').hidden = true;
    refreshButtons();
  }
}

/** The countdown ends without a send (Cancel, or the message changed). @param {string} [words] */
function stopUndo(words) {
  clearInterval(undoTimer);
  undoTimer = 0; undoLeft = 0;
  if (words !== undefined) setStatus('status', words);
  refreshButtons();
}

/** After the second tap: a short wait with Cancel, then it goes. Closing the page in the wait sends nothing. */
function startUndo() {
  if (UNDO_S <= 0) { go(false); return; }
  undoLeft = UNDO_S;
  const tick = () => {
    if (undoLeft <= 0) { stopUndo(); go(false); return; }
    $('send').textContent = `Cancel (${undoLeft})`;
    setStatus('status', `Sending in ${undoLeft} ${undoLeft === 1 ? 'second' : 'seconds'}. Press Cancel to stop it.`);
    undoLeft -= 1;
  };
  undoTimer = setInterval(tick, 1000);
  tick();
  refreshButtons();
}

function sendPressed() {
  if (busy) return;
  if (undoTimer) { stopUndo('Not sent. Nothing went out.'); return; }
  if (running && !running.test) { go(false); return; }
  const now = Date.now();
  if (now - armed > CONFIRM_MS) {
    // The first tap only asks: a second within four seconds sends.
    armed = now;
    $('send').classList.add('armed');
    const ask = `Tap again to send to ${toCount.addresses} ${toCount.addresses === 1 ? 'address' : 'addresses'}`;
    $('send').textContent = phone.matches ? 'Tap again' : ask;
    if (phone.matches) setStatus('status', `${ask}.`);
    setTimeout(() => {
      if (Date.now() - armed < CONFIRM_MS) return;
      armed = 0; $('send').classList.remove('armed');
      if ($('status').textContent === `${ask}.`) setStatus('status', '');
      refreshButtons();
    }, CONFIRM_MS + 50);
    return;
  }
  $('send').classList.remove('armed');
  armed = 0;
  startUndo();
}

// ── the owner's directors ─────────────────────────────────────────────────────

/** @param {any} d the Worker's list answer */
function drawDirectors(d) {
  if (!d || !Array.isArray(d.clubs) || !Array.isArray(d.directors)) return;   // the list could not be read: the rest of the page still works
  $('d-clubs').replaceChildren(Object.assign(document.createElement('legend'), { textContent: 'Clubs' }), ...d.clubs.map((c) => {
    const label = document.createElement('label');
    label.append(Object.assign(document.createElement('input'), { type: 'checkbox', value: c.id }), c.name);
    return label;
  }));
  const names = Object.fromEntries(d.clubs.map((c) => [c.id, c.name]));
  $('directors').replaceChildren(...d.directors.map((p) => {
    const li = document.createElement('li');
    const id = Object.assign(document.createElement('div'), { className: 'id' });
    id.append(Object.assign(document.createElement('b'), { textContent: p.name }), Object.assign(document.createElement('span'), { textContent: `${p.clubs.map((c) => names[c] || c).join(', ')} · ${p.replyTo}` }),
      Object.assign(document.createElement('span'), { className: 'use', textContent: activityWords(p, Date.now()) }));
    const edit = Object.assign(document.createElement('button'), { type: 'button', className: 'quiet', textContent: 'Change email' });
    edit.addEventListener('click', async () => {
      const typed = window.prompt(`New email address for ${p.name}`, p.replyTo);
      if (typed === null || typed.trim().toLowerCase() === p.replyTo) return;
      edit.disabled = true;
      const res = await request(`/v1/mail/directors/${p.id}`, { method: 'PUT', body: { replyTo: typed.trim() } });
      edit.disabled = false;
      setStatus('d-status', res.ok ? `${p.name}'s email is now ${res.body.director.replyTo}. Their code still works.` : problemWords(res), res.ok ? 'good' : 'bad');
      if (res.ok) drawDirectors((await request('/v1/mail/directors')).body);
    });
    const code = Object.assign(document.createElement('button'), { type: 'button', className: 'quiet', textContent: 'Email a new code' });
    const rm = Object.assign(document.createElement('button'), { type: 'button', className: 'quiet', textContent: 'Remove' });
    twoTaps(code, 'Tap again: the old code stops', async () => {
      const res = await request(`/v1/mail/directors/${p.id}/code`, { method: 'POST', body: {} });
      setStatus('d-status', res.ok ? `A new code was emailed to ${p.name}. The old one no longer works.` : problemWords(res), res.ok ? 'good' : 'bad');
    });
    twoTaps(rm, 'Tap again to remove', async () => {
      const res = await request(`/v1/mail/directors/${p.id}`, { method: 'DELETE' });
      setStatus('d-status', res.ok ? `${p.name} was removed and can no longer sign in.` : problemWords(res), res.ok ? 'good' : 'bad');
      if (res.ok) drawDirectors((await request('/v1/mail/directors')).body);
    });
    li.append(id, edit, code, rm);
    return li;
  }));
}

/** A button that needs a second tap within four seconds. */
function twoTaps(button, askWords, run) {
  const words = button.textContent;
  let at = 0;
  button.addEventListener('click', async () => {
    if (Date.now() - at > CONFIRM_MS) {
      at = Date.now();
      button.classList.add('armed'); button.textContent = askWords;
      setTimeout(() => { if (Date.now() - at >= CONFIRM_MS) { button.classList.remove('armed'); button.textContent = words; } }, CONFIRM_MS + 50);
      return;
    }
    at = 0;
    button.classList.remove('armed'); button.textContent = words;
    button.disabled = true;
    await run();
    button.disabled = false;
  });
}

async function addDirector(event) {
  event.preventDefault();
  const clubs = Array.from($('d-clubs').querySelectorAll('input:checked'), (i) => i.value);
  const name = $('d-name').value.trim(), replyTo = $('d-email').value.trim();
  if (!name || !replyTo || !clubs.length) { setStatus('d-status', 'A director needs a name, an email address and at least one club.', 'bad'); return; }
  $('d-add').disabled = true;
  setStatus('d-status', 'Emailing their code…');
  const res = await request('/v1/mail/directors', { method: 'POST', body: { name, replyTo, clubs } });
  $('d-add').disabled = false;
  if (!res.ok) { setStatus('d-status', problemWords(res), 'bad'); return; }
  setStatus('d-status', `${name} added. Their code has been emailed.`, 'good');
  $('d-name').value = ''; $('d-email').value = '';
  drawDirectors((await request('/v1/mail/directors')).body);
}

// ── start ─────────────────────────────────────────────────────────────────────

async function start() {
  $('signin').addEventListener('submit', signIn);
  $('owner-signin').addEventListener('submit', ownerSignIn);
  $('swap-btn').addEventListener('click', () => showSignedOut('', $('owner-signin').hidden));
  $('signout').addEventListener('click', signOut);
  $('add-director').addEventListener('submit', addDirector);
  $('club').addEventListener('change', () => { changed(); drawLooks(); draw(); loadCount(); });
  $('look').addEventListener('change', () => { lookWant = $('look').value; changed(); draw(); });
  $('subject').addEventListener('input', () => { changed(); clearTimeout(drawTimer); drawTimer = setTimeout(draw, 250); });
  wireRich();
  wireHelper();
  $('starter-use').addEventListener('click', () => useStarter($('starter-use')));
  $('starter-save').addEventListener('click', saveStarter);
  twoTaps($('starter-remove'), 'Tap again to remove', removeStarter);
  for (const b of $('tabs').querySelectorAll('button')) b.addEventListener('click', () => showTab(b.dataset.tab));
  $('add-picture').addEventListener('click', () => { replacing = null; $('pick-picture').click(); });
  $('add-file').addEventListener('click', () => $('pick-file').click());
  $('pick-picture').addEventListener('change', (e) => { changed(); addFiles(e.target.files, true).then(() => { e.target.value = ''; }); });
  $('pick-file').addEventListener('change', (e) => { changed(); addFiles(e.target.files, false).then(() => { e.target.value = ''; }); });
  $('test').addEventListener('click', () => go(true));
  $('send').addEventListener('click', sendPressed);
  $('status-ok').addEventListener('click', () => { if ($('status').textContent === lostSaid) lostHushed = lostSaid; setStatus('status', ''); });
  phone.addEventListener('change', refreshButtons);
  $('later-btn').addEventListener('click', laterPressed);
  try {
    if (typeof window.clubMailBase === 'string') base = window.clubMailBase;
    else {
      const res = await fetch(SYNC_INDEX, { cache: 'no-store' });
      const d = res.ok ? await res.json() : null;
      const url = d && typeof d.url === 'string' ? d.url.trim().replace(/\/+$/, '') : '';
      if (/^https:\/\/[^\s?#]+$/.test(url)) base = url;
    }
  } catch { /* no service named: the sign-in says so */ }
  // The emailed sign-in link carries the code in the address's fragment: take it out of
  // the address at once (so it is not left in the bar or the history), then sign in with it.
  const linked = codeFromHash(location.hash);
  if (linked) history.replaceState(null, '', location.pathname + location.search);
  if (linked && base && !ownerCode) {
    showSignedOut('');
    $('code').value = linked;
    await signIn(new Event('submit'));
    return;
  }
  if (!token()) { showSignedOut(base ? '' : 'The service is not reachable right now. Reload in a minute.'); return; }
  await enter();
}

start();
