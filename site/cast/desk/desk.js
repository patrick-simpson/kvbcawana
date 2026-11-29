// The Cast desk (owner 2026-11-09): KVBC Awana's back-of-house "Cast control" window on
// the lobby computer's other monitor (cast.kvbchurch.org/desk/). It shows the code, its
// QR and the join address ALWAYS (the TV's "hidden until asked" does not apply here),
// and does everything the presenter page does (controls.js, the same code), plus
// "Disconnect the presenter", alongside the one phone presenter: the Worker's
// /v1/cast/desk/* routes take the computer's own sign-in, never a presenter token, so a
// phone joining, leaving or being let go never touches this window (routes.md 10.18).
// No screen share: it is the TV's own computer.
//
// The layout (owner 2026-11-29, "I want the new layout"): the TV's live picture is the wide
// centre, Black / Take it down / Next in line-up always above it; the line-up and the presenter
// on a rail; a source opens in a drawer (tabs inside for its kinds) that closes itself once the
// thing it sent is on the TV; Show on TV is a split button (Add to line-up in its menu); and
// the keyboard and a presentation clicker drive what is up (onKey). All of it is this page's
// own: controls.js and the phone page are unchanged.
//
// The house slide's line (owner 2026-11-11) is set HERE only: the "House slide" page's one
// field, saved with PUT /v1/cast/desk/house. The line the Worker holds comes with every
// state answer (`house`), so the field fills itself with no request of its own.
//
// Signed in ONLY through the app: KVBC Awana's bridge (static/display/cast-preload.cjs,
// window.awanaCastHost.session()) hands over the computer's sign-in, kept in memory only
// (this page is only ever the app's window). A 401 asks the app once more (a newer
// sign-in after a passphrase change). A plain browser has no bridge: a calm note.

import { $, createControls, setText } from '../controls.js';
import { addressWords, clock, formatCode, monitorsView, presenterUrl } from '../logic.js';
import { drawQrCode } from '../qr.js';
import * as R from '../shared/classroomRemote.js';
import { mountSlides } from './slides/library.js';

// Windows 11 Mica (owner 2026-11-10): KVBC Awana's window has the real material when its
// bridge says so; then the page margins and the pane go transparent over it. Otherwise
// (a plain browser, an older app, Windows 10) the page paints its own Mica-like base.
if (window.awanaCastHost && window.awanaCastHost.material === 'mica') document.documentElement.classList.add('mica');

const SESSION_RE = /^v1\.\d+\.\d+\.[A-Za-z0-9_-]{20,}$/;

let session = '';
/** Cast slides (KVBC Awana 12): the Slides place and its editor (slides/library.js). */
let slides = null;
let askedAfter401 = false;
let shownCode = '';

// The Worker is this site's own /api. A test may name another (window.castBase).
let base = '';
if (typeof window.castBase === 'string') base = window.castBase;
if (!base && location.protocol === 'https:') base = `${location.origin}/api`;

const localConvert = localConvertFromHost();

const ui = createControls({
  base,
  // The desk pauses after 10 untouched minutes (owner 2026-11-26, the request budget; the
  // phone keeps 30): a click or key wakes it at once.
  tuning: Object.assign({ idleMs: 10 * 60 * 1000 }, window.castDeskTuning),
  nav: true,
  verb: 'Click', // a mouse, not a finger
  // The presenter's routes, as the desk's twins (worker/src/routes.md 10.18 "The desk").
  path: (p) => p.replace(/^\/v1\/cast\//, '/v1/cast/desk/'),
  headers: () => (session ? { Authorization: `Bearer ${session}` } : {}),
  live: () => Boolean(session),
  refused: () => { refused(); },
  onState: (body) => drawRoom(body),
  // A PowerPoint is made into slides by this computer's own PowerPoint first (owner
  // 2026-11-29, KVBC Awana 11.10.0), only when the app's bridge can; else the cloud as ever.
  ...(localConvert ? { localConvert } : {}),
});

/** The app's convertSlides as controls.js's localConvert, or null when the bridge has none. */
function localConvertFromHost() {
  const host = window.awanaCastHost;
  if (!host || typeof host.convertSlides !== 'function') return null;
  return async (/** @type {File} */ file) => host.convertSlides(new Uint8Array(await file.arrayBuffer()), file.name);
}

/** The computer's sign-in from KVBC Awana's bridge, '' when there is none. */
async function sessionFromHost() {
  const host = window.awanaCastHost;
  if (!host || typeof host.session !== 'function') return '';
  try {
    const s = String((await host.session()) || '').trim();
    return SESSION_RE.test(s) ? s : '';
  } catch { return ''; }
}

/** A 401: ask the app once for a newer sign-in, else say so. */
async function refused() {
  const before = session;
  if (!askedAfter401) {
    askedAfter401 = true;
    const s = await sessionFromHost();
    if (s && s !== before) { session = s; ui.poll(); return; }
  }
  session = '';
  ui.forget();
  off('This computer is not signed in', 'Right-click the KVBC Awana icon by the clock, choose App, then “Set up this computer…”, and type the church passphrase. Then turn Cast off and on again.');
}

function off(title, words) {
  $('desk').hidden = true;
  $('desk-off').hidden = false;
  setText($('desk-off-title'), title);
  setText($('desk-off-words'), words);
}

/* ── The code, its QR, the join address, and the presenter ── */

function drawRoom(body) {
  drawTv(body);
  if (slides) slides.state(body);
  void refreshShot();
  drawHouse(body);
  const code = typeof body.code === 'string' && /^\d{6}$/.test(body.code) ? body.code : '';
  setText($('desk-code'), code ? formatCode(code) : '— — —');
  $('desk-code').setAttribute('aria-label', code ? `Code ${code.split('').join(' ')}` : 'No code yet');
  setText($('desk-code-small'), code ? formatCode(code) : '— — —');
  const here = body.presenter === true;
  $('conn').dataset.presenter = String(here);
  setText($('code-h'), here ? 'Presenter' : 'Connect a presenter');
  setText($('desk-presenter'), here ? 'A phone is connected' : 'None connected');
  $('desk-presenter').dataset.on = String(here);
  $('presence').dataset.on = String(here);
  $('presence').title = here ? 'Presenter: connected' : 'Presenter: none connected';
  $('btn-kick').disabled = body.presenter !== true;
  if (code !== shownCode) {
    shownCode = code;
    drawQr(code);
  }
}

async function drawQr(code) {
  const box = $('desk-qr-box');
  if (!code) { box.hidden = true; return; }
  try {
    // Black on white in both themes (a phone camera reads that best; the card frames it).
    await drawQrCode($('desk-qr'), `${presenterUrl(location.href)}#code=${code}`, { dark: '#000000', light: '#FFFFFF', size: 640 });
    if (shownCode !== code) return;
    box.hidden = false;
  } catch {
    box.hidden = true;
  }
}

/* ── The TV card: the miniature, what is up, the video's progress ── */

const KIND_GLYPH = { video: 'video', clip: 'video', facebook: 'video', pdf: 'slides', image: 'picture', text: 'text', screen: 'share', timer: 'timer', clock: 'clock', scripture: 'scripture', slide: 'slides' };
const GLYPH_WORDS = { timer: 'A countdown is up', clock: 'The clock is up', scripture: 'Scripture is up', black: 'The TV is black', code: 'Showing the house slide', video: 'A video is playing', slides: 'Slides are up', picture: 'A picture is up', text: 'Text is up', share: 'A shared screen is up', off: 'The TV is not answering' };

function drawTv(body) {
  const stage = R.sanitizeStage(body.stage);
  const now = R.sanitizeClassroomNow(body.now);
  const shown = stage.show ? stage.show.button : null;
  const online = body.screenOnline === true;
  // Black (the Black button): the miniature is black too, whatever is under it.
  const black = stage.black === true;
  const glyph = !online ? 'off' : black ? 'black' : (shown ? (KIND_GLYPH[shown.kind] || 'code') : 'code');
  $('tv').dataset.kind = glyph;
  $('tv-mini').dataset.kind = glyph;
  // A Cast slide (KVBC Awana 12) wears the slides glyph, in its own words.
  setText($('tv-ph-label'), glyph === 'slides' && shown && shown.kind === 'slide' ? 'A slide is up' : GLYPH_WORDS[glyph]);
  $('tv-live').hidden = !(online && shown) || black;
  // Something up (or not): the idle card under the TV steps away while something is.
  $('tv').dataset.up = String(Boolean(online && shown));
  upKind = shown ? shown.kind : '';
  setText($('key-hint'), KEY_HINTS[upKind] || '');
  // A new thing on the TV (sent from the drawer, the line-up or the phone): the drawer has
  // done its job, so it closes and the TV is in full view (Pictures stays open: one after another).
  const shownId = shown ? shown.id : '';
  if (seenShown !== null && shownId && shownId !== seenShown && !$('drawer').hidden && openPanel !== 'p-pics') closeDrawer();
  seenShown = shownId;
  // The video's progress (display only; the buttons below move it).
  const video = shown && now && now.button === shown.id ? now.video : null;
  const bar = $('pg-track');
  $('tv-progress').hidden = !(video && video.d > 0);
  if (video && video.d > 0) {
    const pct = Math.max(0, Math.min(100, Math.round((video.t / video.d) * 1000) / 10));
    bar.style.setProperty('--p', `${pct}%`);
    bar.setAttribute('aria-valuenow', String(Math.round(pct)));
    bar.setAttribute('aria-valuetext', `${clock(video.t)} of ${clock(video.d)}`);
    setText($('pg-t'), clock(video.t));
    setText($('pg-d'), clock(video.d));
  }
  $('btn-play').dataset.paused = String(Boolean(video && video.paused));
}

/** The kind of thing up (the stage's own, not the miniature's glyph: Black hides that). */
let upKind = '';
/** The stage button last seen (null before the first answer). */
let seenShown = null;
const KEY_HINTS = {
  pdf: 'Keys: → or Space next slide, ← back. A presentation clicker works too. On the last slide, → puts up the next thing in the line-up.',
  scripture: 'Keys: → or Space next page, ← back. On the last page, → puts up the next thing in the line-up.',
  video: 'Keys: Space pause or play, ← → 10 seconds, M mute. It goes back to the house slide when it ends.',
  clip: 'Keys: Space pause or play, ← → 10 seconds, M mute. It goes back to the house slide when it ends.',
  facebook: 'A Facebook video stays up until you take it down (Del).',
  slide: 'Keys: → or Space puts up the next thing in the line-up. A presentation clicker works too.',
};

/* The live miniature: KVBC Awana's bridge hands over a JPEG of the TV's own window
   (local only, no Worker call). It is asked with each good state answer, which only
   happens while this page is visible and not idle-paused; with no bridge, or no picture,
   a designed placeholder (the glyph for what is up) stands in. */
let shotBusy = false;
let shotMisses = 0;
const SHOT_RE = /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/;

function showShot(url) {
  const img = $('tv-shot');
  const on = Boolean(url);
  if (on && img.src !== url) img.src = url;
  img.hidden = !on;
  $('tv-mini').dataset.shot = String(on);
  $('tv').dataset.shot = String(on);
}

async function refreshShot() {
  if (document.hidden || shotBusy) return;
  const host = window.awanaCastHost;
  if (!host || typeof host.preview !== 'function') { showShot(null); return; }
  shotBusy = true;
  try {
    const url = await host.preview();
    if (typeof url === 'string' && url.length < 4_000_000 && SHOT_RE.test(url)) {
      // Decode first, so the swap never flickers.
      const probe = new Image();
      probe.src = url;
      try { await probe.decode(); } catch { throw new Error('bad picture'); }
      shotMisses = 0;
      showShot(url);
    } else if (++shotMisses >= 2) {
      showShot(null);
    }
  } catch {
    if (++shotMisses >= 2) showShot(null);
  } finally {
    shotBusy = false;
  }
}

/* ── The page header and the navigation pane's accent pill ── */

function selectedChoice() { return $('drawer').hidden ? null : document.querySelector('.choice[aria-current="page"]'); }

function placePill() {
  const b = selectedChoice();
  $('nav-pill').hidden = !b;
  if (b) $('nav-pill').style.setProperty('--y', `${b.offsetTop + Math.round((b.offsetHeight - 16) / 2)}px`);
}

/* ── The drawer: a source's form over the centre ── */

let openPanel = ''; // the panel the drawer shows ('' = closed)

function openDrawer(panelId) {
  openPanel = panelId;
  $('drawer').hidden = false;
  $('smoke').hidden = false;
  placePill();
}

/** Closed: every panel hidden, no choice current. True when it was open. */
function closeDrawer() {
  if ($('drawer').hidden) return false;
  closeMenus();
  $('drawer').hidden = true;
  $('smoke').hidden = true;
  openPanel = '';
  for (const b of document.querySelectorAll('.choice')) {
    b.setAttribute('aria-expanded', 'false');
    b.removeAttribute('aria-current');
    const panel = $(b.getAttribute('aria-controls'));
    if (panel) panel.hidden = true;
  }
  placePill();
  return true;
}

function onNav(e) {
  const b = e.target.closest('.choice');
  if (!b) return;
  // The open one clicked again: put the drawer away.
  const id = b.getAttribute('aria-controls');
  if (!$('drawer').hidden && openPanel === id) { closeDrawer(); return; }
  openDrawer(id);
  const first = $(id).querySelector('[role="tabpanel"]:not([hidden]) input:not([type="file"]):not([type="radio"]), [role="tabpanel"]:not([hidden]) textarea');
  if (first && id !== 'p-house') first.focus({ preventScroll: true });
  if ($('page-title').textContent !== b.dataset.title) {
    setText($('page-title'), b.dataset.title || '');
    setText($('page-cap'), b.dataset.cap || '');
    const head = $('pagehead');
    head.classList.remove('again');
    void head.offsetWidth;
    head.classList.add('again');
  }
}

/** Up and Down arrows move between the sources, as in a NavigationView. */
function onNavKey(e) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const all = [...document.querySelectorAll('.choice')];
  const i = all.indexOf(document.activeElement);
  if (i < 0) return;
  e.preventDefault();
  all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length].focus();
}

/* ── Tabs inside a drawer panel (YouTube / Facebook / Video file, Text / Scripture, Countdown / Clock) ── */

function onTab(e) {
  const t = e.target.closest('[role="tab"]');
  if (!t) return;
  for (const o of t.parentElement.querySelectorAll('[role="tab"]')) {
    const mine = o === t;
    o.setAttribute('aria-selected', String(mine));
    $(o.getAttribute('aria-controls')).hidden = !mine;
  }
}

/** Left and Right arrows move between tabs, as in a Windows TabView. */
function onTabKey(e) {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const t = e.target.closest('[role="tab"]');
  if (!t) return;
  const all = [...t.parentElement.querySelectorAll('[role="tab"]')];
  const next = all[(all.indexOf(t) + (e.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length];
  e.preventDefault();
  next.focus();
  next.click();
}

/* ── Show on TV's menu (a SplitButton): placed by the button, inside the window ── */

function closeMenus() {
  let any = false;
  for (const m of document.querySelectorAll('.split .menu:not([hidden])')) {
    m.hidden = true;
    m.previousElementSibling.setAttribute('aria-expanded', 'false');
    any = true;
  }
  return any;
}

function onSplit(e) {
  const more = e.target.closest('.split > .more');
  if (more) {
    const menu = more.nextElementSibling;
    const open = menu.hidden;
    closeMenus();
    if (!open) return;
    menu.hidden = false;
    more.setAttribute('aria-expanded', 'true');
    // Fixed to the window, so a scrolling drawer never clips it; up when there is no room below.
    const r = more.parentElement.getBoundingClientRect();
    const h = menu.offsetHeight;
    menu.style.position = 'fixed';
    menu.style.right = 'auto';
    menu.style.left = `${Math.max(8, Math.min(r.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8))}px`;
    menu.style.top = `${r.bottom + 4 + h > innerHeight - 8 ? r.top - 4 - h : r.bottom + 4}px`;
    menu.style.bottom = 'auto';
    const item = menu.querySelector('button, .file-pick input');
    if (item && item.tagName === 'BUTTON') item.focus({ preventScroll: true });
    return;
  }
  // A choice in the menu (its own handler runs first, from controls.js): the menu goes away.
  // After this turn, so a file picker's own click still opens the file dialog.
  if (e.target.closest('.split .menu')) { setTimeout(closeMenus, 0); return; }
  if (!e.target.closest('.split')) closeMenus();
}

/* ── Keyboard shortcuts (owner 2026-11-29): the keys a presentation clicker sends too ── */

function toggleTip(open) {
  const tip = $('keys-tip');
  const show = typeof open === 'boolean' ? open : tip.hidden;
  tip.hidden = !show;
  $('btn-keys').setAttribute('aria-expanded', String(show));
  return true;
}

/** Click a button if it is there, showing and enabled. True when it was. */
function hit(el) {
  if (!el || el.disabled || el.hidden || el.closest('[hidden]')) return false;
  el.click();
  return true;
}

function step(dir) {
  const btn = upKind === 'pdf' ? $('ctl-pdf').querySelector(`.slide-buttons [data-step="${dir}"]`)
    : upKind === 'scripture' ? $(dir > 0 ? 'pages-next' : 'pages-back') : null;
  // A Cast slide is one slide: forward is the next thing in the line-up (owner 2026-11-29).
  if (upKind === 'slide') return dir > 0 && hit($('lineup-next'));
  if (!btn) return false;
  if (hit(btn)) return true;
  // On the last slide (or page), forward carries on: the next thing in the line-up goes up,
  // as a presentation clicker expects (owner 2026-11-29). Next is disabled only once the
  // preview knows it is the end, so an unknown page count never skips ahead.
  if (dir > 0 && btn.disabled && !btn.closest('[hidden]')) return hit($('lineup-next'));
  return false;
}

function seek(by) {
  return hit($('ctl-video').querySelector(`[data-op="seek"][data-by="${by}"]`));
}

const PLAYING = ['video', 'clip', 'facebook'];

function onKey(e) {
  if (e.defaultPrevented) return;
  // The slide editor (or a Slides dialog) is open: its keys are its own.
  if (slides && slides.ownsKeys()) return;
  const t = /** @type {any} */ (e.target);
  if (e.key === 'Escape') {
    if (closeMenus() || (!$('keys-tip').hidden && toggleTip(false)) || closeDrawer()) e.preventDefault();
    return;
  }
  // Ctrl+K: put something on the TV (the drawer opens on Video).
  if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) {
    e.preventDefault();
    if ($('drawer').hidden) document.querySelector('.choice[aria-controls="p-video"]').click();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  // Typing in a box: the keys are its own.
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  // Arrows inside lists that move their own focus.
  const arrows = /^Arrow/.test(e.key);
  if (arrows && t && t.closest && t.closest('.choices, [role="tablist"], .menu')) return;
  // Space on a focused button is that button's own press.
  const space = e.key === ' ' || e.key === 'Spacebar';
  if (space && t && t.closest && t.closest('button, summary, a, label')) return;
  let done = false;
  if (e.key === 'ArrowRight' || e.key === 'PageDown' || space) {
    done = step(1) || (PLAYING.includes(upKind) && (space ? hit($('btn-play')) : e.key === 'ArrowRight' && seek(10)));
  } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
    done = step(-1) || (PLAYING.includes(upKind) && e.key === 'ArrowLeft' && seek(-10));
  } else if (!e.repeat && (e.key === 'n' || e.key === 'N')) {
    done = hit($('lineup-next'));
  } else if (!e.repeat && (e.key === 'b' || e.key === 'B' || e.key === '.')) {
    done = hit($('btn-black'));
  } else if (!e.repeat && e.key === 'Delete') {
    done = hit($('btn-down'));
  } else if (!e.repeat && (e.key === 'm' || e.key === 'M') && PLAYING.includes(upKind)) {
    done = hit($('btn-mute'));
  }
  if (done) e.preventDefault();
}

/** The commands bar's Next is the line-up's own Next, mirrored (enabled and named the same). */
function mirrorNext() {
  const src = $('lineup-next');
  const sync = () => {
    $('cmd-next').disabled = src.disabled;
    $('cmd-next').title = src.disabled ? 'Next in line-up (N): the line-up has nothing next' : `${$('lineup-next-words').textContent} (N)`;
  };
  new MutationObserver(sync).observe(src, { attributes: true, attributeFilter: ['disabled'], subtree: true, childList: true, characterData: true });
  sync();
  $('cmd-next').addEventListener('click', () => hit(src));
}

function wireLayout() {
  document.querySelector('.drawer .main').addEventListener('click', onTab);
  document.querySelector('.drawer .main').addEventListener('keydown', onTabKey);
  document.addEventListener('click', onSplit);
  document.addEventListener('keydown', onKey);
  $('drawer-close').addEventListener('click', closeDrawer);
  $('smoke').addEventListener('click', closeDrawer);
  $('btn-keys').addEventListener('click', () => toggleTip());
  $('btn-add').addEventListener('click', () => document.querySelector('.choice[aria-controls="p-video"]').click());
  document.addEventListener('click', (e) => {
    if (!$('keys-tip').hidden && !e.target.closest('#keys-tip, #btn-keys')) toggleTip(false);
  });
  mirrorNext();
}

/* ── InfoBars: a ProgressRing while a note says it is working ("Searching…"), and a
   success bar for the desk's own confirmations ── */

let deskSaid = '';
function watchNotes() {
  const seen = new MutationObserver((list) => {
    for (const m of list) {
      const note = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      const el = note && note.closest ? note.closest('.note') : null;
      if (!el) continue;
      el.classList.toggle('working', /…$/.test(el.textContent || ''));
      if (el.id === 'press-note' && el.textContent !== deskSaid) delete el.dataset.sev;
    }
  });
  for (const n of document.querySelectorAll('.note')) seen.observe(n, { childList: true, characterData: true, subtree: true });
}

function say(words, ok) {
  const note = $('press-note');
  deskSaid = words;
  setText(note, words);
  if (ok) note.dataset.sev = 'ok'; else delete note.dataset.sev;
}

/* ── The house slide's line ── */

let houseSeen = null; // the line the Worker last said (null = not heard yet)

/** The Worker's line into the field, when it changed there and nobody is typing in it. */
function drawHouse(body) {
  const { line } = R.sanitizeHouse(body.house);
  if (line === houseSeen) return;
  houseSeen = line;
  const el = $('house-line');
  if (document.activeElement !== el) el.value = line;
}

async function saveHouse(e) {
  e.preventDefault();
  const note = $('house-note');
  note.classList.remove('bad');
  const { line } = R.sanitizeHouse({ line: $('house-line').value });
  setText(note, 'Saving…');
  const r = await ui.request('/v1/cast/house', { method: 'PUT', body: { line } });
  if (r.status === 401) return;
  if (!r.ok || !r.body) { setText(note, 'That was not saved. Try again.'); note.classList.add('bad'); return; }
  houseSeen = R.sanitizeHouse(r.body.house).line;
  $('house-line').value = houseSeen;
  setText(note, houseSeen ? 'Saved. The TV shows it under the logo when nothing is up.' : 'Saved. The house slide is the logo alone.');
}

async function copyAddress() {
  const note = $('copy-note');
  try {
    await navigator.clipboard.writeText(presenterUrl(location.href));
    setText(note, 'Copied');
  } catch {
    setText(note, 'Could not copy');
  }
  clearTimeout(copyAddress.t);
  copyAddress.t = setTimeout(() => setText(note, ''), 1800);
}

async function reveal() {
  const r = await ui.request('/v1/cast/reveal', { method: 'POST', body: {} });
  if (r.status === 401) return;
  say(r.ok ? 'The code is showing on the TV for 5 minutes.' : 'The TV could not be asked to show its code. Try again.', r.ok);
}

/** "Disconnect the presenter": the tray's own route (POST /v1/cast/kick); what is on the TV stays. */
async function kick() {
  let r = { ok: false, status: 0 };
  try {
    const res = await fetch(`${base}/v1/cast/kick`, { method: 'POST', headers: { Authorization: `Bearer ${session}`, 'Content-Type': 'application/json' }, body: '{}', cache: 'no-store' });
    r = { ok: res.ok, status: res.status };
  } catch { /* offline */ }
  if (r.status === 401) { refused(); return; }
  say(r.ok ? 'The presenter was disconnected. What is on the TV stays.' : 'That did not work. Try again.', r.ok);
  ui.poll();
}

/* ── Monitors (owner 2026-11-29, KVBC Awana 11.7.0): "the monitor that the controls live on
   and the monitor that the output lives on ... a settings menu that can help define each".
   Asked of the app (no Worker request) when the page opens and when the window comes back
   to the front; the TV picture's monitor is the lobby screen's too ("Same as the lobby"). ── */

function fillSelect(sel, options) {
  sel.textContent = '';
  for (const o of options) {
    const opt = document.createElement('option');
    opt.value = o.value;
    opt.textContent = o.label;
    opt.selected = Boolean(o.selected);
    if (o.value === '') opt.disabled = true;
    sel.append(opt);
  }
}

function drawMonitors(answer) {
  const v = monitorsView(answer);
  const note = $('mon-note');
  $('mon-identify').disabled = !v.ok;
  for (const id of ['mon-tv', 'mon-desk']) $(id).disabled = !v.ok || v.count < 2;
  if (!v.ok) { setText(note, v.note); note.classList.add('bad'); return; }
  note.classList.remove('bad');
  fillSelect($('mon-tv'), v.tvOptions);
  fillSelect($('mon-desk'), v.deskOptions);
  if (v.note) setText(note, v.note);
}

async function loadMonitors() {
  const host = window.awanaCastHost;
  if (!host || typeof host.monitors !== 'function') { drawMonitors(null); return; }
  try { drawMonitors(await host.monitors()); } catch { drawMonitors(null); }
}

async function setMonitor(patch, done) {
  const host = window.awanaCastHost;
  const note = $('mon-note');
  if (!host || typeof host.setMonitors !== 'function') { drawMonitors(null); return; }
  let r = null;
  try { r = await host.setMonitors(patch); } catch { r = null; }
  if (!r) { drawMonitors(null); return; }
  drawMonitors(r);
  if (r.ok) { note.classList.remove('bad'); setText(note, done); return; }
  note.classList.add('bad');
  setText(note, r.reason === 'same'
    ? 'The controls cannot go on the TV picture’s monitor. Pick another one.'
    : 'That monitor is not plugged in any more. Pick another one.');
}

function wireMonitors() {
  $('mon-tv').addEventListener('change', (e) => {
    const id = Number(e.target.value);
    if (Number.isInteger(id)) setMonitor({ tv: id }, 'The TV picture moved. The lobby screen uses that monitor too.');
  });
  $('mon-desk').addEventListener('change', (e) => {
    const v = e.target.value;
    const id = Number(v);
    if (v === 'auto') setMonitor({ desk: 'auto' }, 'The controls are on the automatic monitor.');
    else if (Number.isInteger(id)) setMonitor({ desk: id }, 'The controls moved to that monitor.');
  });
  $('mon-identify').addEventListener('click', async () => {
    const host = window.awanaCastHost;
    if (host && typeof host.identify === 'function') { try { await host.identify(); } catch { /* nothing to show */ } }
  });
  document.querySelector('.choice[aria-controls="p-monitors"]').addEventListener('click', loadMonitors);
  addEventListener('focus', () => { if (!$('p-monitors').hidden) loadMonitors(); });
}

/* ── Start ── */

async function start() {
  setText($('desk-addr'), addressWords(presenterUrl(location.href)));
  setText($('desk-addr-small'), addressWords(presenterUrl(location.href)));
  session = await sessionFromHost();
  if (!session) {
    off('Open this on the lobby computer', 'This page is the lobby computer’s Cast control. It opens by itself on its second screen while Cast is on. To present from this device, go to the address below and type the code on the TV.');
    setText($('desk-off-addr'), addressWords(presenterUrl(location.href)));
    return;
  }
  $('desk-off').hidden = true;
  $('desk').hidden = false;
  ui.wire();
  $('btn-reveal').addEventListener('click', reveal);
  $('btn-kick').addEventListener('click', kick);
  $('btn-copy').addEventListener('click', copyAddress);
  $('house-form').addEventListener('submit', saveHouse);
  wireMonitors();
  slides = mountSlides({ base, headers: () => (session ? { Authorization: `Bearer ${session}` } : {}), refused: () => { refused(); }, touch: () => ui.touch() });
  wireLayout();
  document.querySelector('.choices').addEventListener('click', onNav);
  document.querySelector('.choices').addEventListener('keydown', onNavKey);
  watchNotes();
  placePill();
  addEventListener('resize', placePill);
  document.fonts && document.fonts.ready.then(placePill);
  ui.touch();
  ui.poll();
}

start();
