// The Cast desk (owner 2026-11-09): KVBC Awana's back-of-house "Cast control" window on
// the lobby computer's other monitor (cast.kvbchurch.org/desk/). It shows the code, its
// QR and the join address ALWAYS (the TV's "hidden until asked" does not apply here),
// and does everything the presenter page does (controls.js, the same code), plus
// "Disconnect the presenter", alongside the one phone presenter: the Worker's
// /v1/cast/desk/* routes take the computer's own sign-in, never a presenter token, so a
// phone joining, leaving or being let go never touches this window (routes.md 10.18).
// No screen share: it is the TV's own computer.
//
// The layout, SUPER SIMPLE (owner 2026-12-01: "All of this feels over complicated. Is there a
// way we can make it super simple, but if someone wanted to explore and go into the weeds they
// could"; the approved mock-ups cast-mockups/v12-simple/shots): ONE screen. The TV's live
// picture big, three big buttons under it (Back, Next, Black; Take it down small beside Black),
// one quiet line for a slide's speaker notes; "Coming up" (the plan, a plain numbered list) on
// the right with Edit and + Add. Add asks one question with seven tiles, each its own short
// form whose one button adds to the end of the list ("Show it now" ticked: straight on the TV).
// "Connect a phone" (the code and QR) and More (Slideshows, House slide, Monitors, Keyboard
// shortcuts) wait in the title bar. While a video is up, play / pause, a time bar and volume
// show under the picture; slides and Scripture step with Back / Next as the keys do (onKey).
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
import { addressWords, churchToday, clock, errorWords, formatCode, inviteForHelper, inviteFromHelper, inviteKeepsLink, inviteLink, inviteMail, inviteMailParts, inviteMailTo, inviteRowWords, invitesSpaceWords, minSec, monitorsView, nextSunday, presenterUrl } from '../logic.js';
import { drawQrCode } from '../qr.js';
import * as R from '../shared/classroomRemote.js';
import { sanitizeDeck } from '../shared/castSlides.js';
import { fitStage, renderSlide } from '../slides/render.js';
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

/* ── The plan's thumbnails (KVBC Awana 12, mock-up 6-plan.png): a slide drawn by the ONE
   renderer (slides/render.js, 'thumb' mode) from its deck, fetched with this computer's
   sign-in (GET /v1/cast/desk/slides/:id) and kept by rev; a YouTube video its own picture;
   a countdown its time; anything else its icon. Nothing is fetched more than once a minute
   a deck, and a deck the editor here just saved is redrawn at once (castDesk.deckSaved). ── */

const DECK_FRESH_MS = 60 * 1000;
/** Decks by id: { rev, deck, at, promise }. */
const decks = new Map();
/** Pictures of decks by asset id: an object URL (a promise while it loads). */
const assets = new Map();
/**
 * Pictures that did not load, by asset id: when (IP-20261202-15). Forgotten after
 * ASSET_AGAIN_MS so a later redraw asks again; never sooner, so a picture that is really gone
 * is asked for at most once a minute.
 */
const assetFailed = new Map();
const ASSET_AGAIN_MS = Number(window.castDeskTuning && window.castDeskTuning.assetAgainMs) || 60 * 1000;
/** Thumbnails drawn, by entry: { el, key, deck, slide }. Kept across redraws of the plan. */
const thumbs = new Map();
const THUMB_W = 112;
const THUMB_H = 63;
const SVG_NS = 'http://www.w3.org/2000/svg';
const THUMB_ICONS = {
  pdf: 'M3 5.5h14v9H3zM7.5 17h5M10 14.5V17', image: 'M3.5 4.5h13v11h-13zM3.5 13l4-4 3 3 2-2 4 4', text: 'M5 6h10M5 10h10M5 14h6',
  clip: 'M3.5 5h13v10h-13zM8.5 8v4l3.5-2z', facebook: 'M3.5 5h13v10h-13zM8.5 8v4l3.5-2z', video: 'M8.5 8v4l3.5-2z',
  scripture: 'M10 5.5c-1.6-1-3.7-1.4-6-1v10c2.3-.4 4.4 0 6 1 1.6-1 3.7-1.4 6-1v-10c-2.3-.4-4.4 0-6 1zM10 5.5v10',
  clock: 'M10 3.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM10 6.5V10l2.5 1.5', timer: 'M10 5.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM10 8v3M8.5 3.5h3',
  slide: 'M3 5.5h14v9H3z',
};

function thumbIcon(kind, cls = 'pl-ic') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', cls);
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', THUMB_ICONS[kind] || THUMB_ICONS.slide);
  svg.append(p);
  return svg;
}

/** A small corner mark on a picture (what it is: a video, a verse, a countdown). */
function badge(kind) {
  const b = document.createElement('span');
  b.className = 'pl-badge';
  b.append(thumbIcon(kind, ''));
  return b;
}

function deskFetch(path) {
  return fetch(base + path, { headers: session ? { Authorization: `Bearer ${session}` } : {}, cache: 'no-store' });
}

/** A deck (fresh within DECK_FRESH_MS, else asked again; a newer rev redraws its thumbnails). @param {string} id */
function deckFor(id) {
  const have = decks.get(id);
  if (have && (have.promise || Date.now() - have.at < DECK_FRESH_MS)) return have.promise || Promise.resolve(have.deck);
  const entry = { rev: have ? have.rev : -1, deck: have ? have.deck : null, at: Date.now(), promise: null };
  entry.promise = deskFetch(`/v1/cast/desk/slides/${encodeURIComponent(id)}`)
    .then((res) => (res.ok ? res.json() : null))
    .then((body) => {
      const deck = body && body.deck ? sanitizeDeck(body.deck) : null;
      const changed = deck && (!entry.deck || deck.rev !== entry.rev);
      if (deck) { entry.deck = deck; entry.rev = deck.rev; }
      entry.at = Date.now();
      entry.promise = null;
      if (changed && have) redrawDeck(id);
      return entry.deck;
    }, () => { entry.promise = null; entry.at = Date.now(); return entry.deck; });
  decks.set(id, entry);
  return entry.promise;
}

/** A picture of a deck, as an object URL (fetched once with the sign-in). @param {string} id */
function assetUrl(id) {
  if (assetDue(id)) { assets.delete(id); assetFailed.delete(id); }
  if (!assets.has(id)) {
    assets.set(id, deskFetch(`/v1/cast/desk/slides/assets/${encodeURIComponent(id)}`)
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => (blob ? URL.createObjectURL(blob) : ''), () => '')
      .then((url) => { if (!url) assetFailed.set(id, Date.now()); return url; }));
  }
  return assets.get(id);
}

/** A picture that failed and may be asked for again now. @param {string} id */
function assetDue(id) {
  const at = assetFailed.get(id);
  return at !== undefined && Date.now() - at >= ASSET_AGAIN_MS;
}

/** Does a slide of a deck hold a picture that failed and may be asked for again? */
function slideAssetsDue(deck, slideId) {
  if (!assetFailed.size) return false;
  const slide = deck && deck.slides.find((x) => x.id === slideId);
  if (!slide) return false;
  return [slide.background && slide.background.asset, ...slide.items.map((i) => i.asset)].some((a) => a && assetDue(a));
}

/** Draw a slide into a thumbnail box (an empty box when its deck or slide is gone). */
function drawSlideThumb(box, deck, slideId) {
  const slide = deck && deck.slides.find((s) => s.id === slideId);
  if (!slide) { box.replaceChildren(thumbIcon('slide')); box.dataset.gone = 'true'; return; }
  delete box.dataset.gone;
  const stage = renderSlide(slide, { mode: 'thumb', assetUrl });
  fitStage(stage, { width: THUMB_W, height: THUMB_H });
  box.replaceChildren(stage);
}

function redrawDeck(id) {
  const entry = decks.get(id);
  for (const t of thumbs.values()) if (t.deck === id && entry && entry.deck) drawSlideThumb(t.el, entry.deck, t.slide);
}

/** A plan row's picture (controls.js conn.planThumb). @param {{ id: string, item: any }} entry */
function planThumb(entry) {
  const item = entry.item;
  const key = JSON.stringify([item.kind, item.deck, item.slide, item.youtube, item.seconds]);
  const had = thumbs.get(entry.id);
  if (had && had.key === key) {
    if (item.kind === 'slide') {
      deckFor(item.deck); // a stale deck is asked again (at most a minute)
      // A picture that did not load is asked again (at most a minute) as the plan redraws.
      const cached = decks.get(item.deck);
      if (cached && cached.deck && slideAssetsDue(cached.deck, item.slide)) drawSlideThumb(had.el, cached.deck, item.slide);
    }
    return had.el;
  }
  const box = document.createElement('span');
  box.className = 'pl-pic';
  box.style.cssText = `position:relative;display:grid;place-items:center;width:${THUMB_W}px;height:${THUMB_H}px;overflow:hidden`;
  if (item.kind === 'slide') {
    const cached = decks.get(item.deck);
    if (cached && cached.deck) drawSlideThumb(box, cached.deck, item.slide);
    else box.append(thumbIcon('slide'));
    deckFor(item.deck).then((deck) => { if (deck) drawSlideThumb(box, deck, item.slide); });
  } else if (item.kind === 'video') {
    const img = document.createElement('img');
    img.alt = '';
    img.src = `https://i.ytimg.com/vi/${item.youtube}/mqdefault.jpg`;
    img.addEventListener('error', () => { img.replaceWith(thumbIcon('video')); });
    box.append(img, badge('clip'));
  } else if (item.kind === 'timer') {
    const face = document.createElement('span');
    face.className = 'pl-face';
    face.textContent = minSec(item.seconds);
    box.append(face, badge('timer'));
  } else {
    box.append(thumbIcon(item.kind));
  }
  thumbs.set(entry.id, { el: box, key, deck: item.kind === 'slide' ? item.deck : '', slide: item.slide || '' });
  // Rows that are gone let their pictures go.
  if (thumbs.size > 400) for (const k of [...thumbs.keys()].slice(0, thumbs.size - 400)) thumbs.delete(k);
  return box;
}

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
  // The plan (KVBC Awana 12): dragged, with thumbnails and section menus here (in Edit).
  planRich: true,
  planThumb,
  // Add puts things on the END of the list, never asking which section (owner 2026-12-01).
  addToEnd: true,
  // A YouTube result is picked (a row), then Add or Show it now sends it.
  pickResults: true,
  // An edit of the plan went through: Add's box has done its job.
  onPlanEdit: () => { planEdited(); },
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
  void refreshShot();
  if (slides) slides.state(body);
  drawHouse(body);
  drawReady(body);
  const code = typeof body.code === 'string' && /^\d{6}$/.test(body.code) ? body.code : '';
  setText($('desk-code'), code ? formatCode(code) : '— — —');
  $('desk-code').setAttribute('aria-label', code ? `Code ${code.split('').join(' ')}` : 'No code yet');
  setText($('desk-code-small'), code ? formatCode(code) : '— — —');
  setText($('join-code'), code ? formatCode(code) : '— — —');
  const here = body.presenter === true;
  $('conn').dataset.presenter = String(here);
  // The title bar's button says so: "● Presenter connected" (its dialog then offers Disconnect).
  // While nobody is connected the join line above the TV shows the address and the code.
  $('join-line').hidden = here || !code;
  $('btn-connect').dataset.on = String(here);
  setText($('connect-words'), here ? 'Presenter connected' : 'Connect a phone or laptop');
  setText($('code-h'), here ? 'Presenter connected' : 'Connect a phone or laptop');
  setText($('desk-presenter'), here ? 'A presenter is connected' : 'None connected');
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
  // Something up (or not), and what: the picture makes room for the controls under it.
  $('tv').dataset.up = String(Boolean(online && shown));
  upKind = shown ? shown.kind : '';
  $('tv').dataset.ctx = PLAYING.includes(upKind) ? 'video' : upKind === 'pdf' ? 'slides' : upKind === 'scripture' ? 'pages' : '';
  // A new thing on the TV (sent from Add, the list or the phone): Add's box has done its
  // job, so it closes and the TV is in full view (Pictures stays open: one after another).
  const shownId = shown ? shown.id : '';
  if (seenShown !== null && shownId && shownId !== seenShown && !$('add-dlg').hidden && openPanel !== 'p-pics') closeDrawer();
  seenShown = shownId;
  drawDeskNotes(shown, black);
  // More's House slide "Show now": only while something is up (or the TV is black).
  $('house-show').disabled = !(online && (shown || black));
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
/** The stage button whose notes the quiet line is for ('' = none). */
let notesFor = '';

/* A Cast slide's speaker notes (the editor's "only on this computer, never on the TV"): one
   quiet line under the buttons, only while that slide is up and has notes. Read from the deck
   the list's thumbnails already keep (deckFor: at most once a minute; no request of its own). */
function drawDeskNotes(shown, black) {
  const line = $('desk-notes');
  const want = shown && shown.kind === 'slide' && !black ? shown : null;
  const put = (w) => { setText($('desk-notes-text'), w); line.hidden = !w; };
  notesFor = want ? want.id : '';
  if (!want) { put(''); return; }
  const words = (deck) => {
    const s = deck ? deck.slides.find((x) => x.id === want.slide) : null;
    return s && typeof s.notes === 'string' ? s.notes.trim() : '';
  };
  const cached = decks.get(want.deck);
  put(words(cached && cached.deck));
  deckFor(want.deck).then((deck) => { if (notesFor === want.id) put(words(deck)); });
}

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

/* ── Dialogs: Add, Connect a phone, More's settings, the shortcuts (one at a time, over a
   smoke; Esc or a click on the smoke closes them) ── */

const DIALOGS = ['add-dlg', 'conn-dlg', 'set-dlg', 'keys-tip'];
let openPanel = ''; // the source Add shows ('' = its tiles)
let lastFocus = null;

function openDialog(id) {
  closeMore();
  for (const d of DIALOGS) if (d !== id) $(d).hidden = true;
  if ($(id).hidden) lastFocus = document.activeElement;
  $(id).hidden = false;
  $('smoke').hidden = false;
  $('btn-keys').setAttribute('aria-expanded', String(id === 'keys-tip'));
}

/** Every dialog closed. True when one was open. */
function closeDialogs() {
  const open = DIALOGS.some((d) => !$(d).hidden);
  if (!open) return false;
  for (const d of DIALOGS) $(d).hidden = true;
  $('smoke').hidden = true;
  $('btn-keys').setAttribute('aria-expanded', 'false');
  showTiles();
  if (lastFocus && lastFocus.isConnected && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  lastFocus = null;
  return true;
}
/** (Add's box was called the drawer until 12.2: the name the tests and the slides know.) */
const closeDrawer = closeDialogs;

/* ── Add: the tiles, then a source's own short form ── */

function openAdd(panelId = '') {
  openDialog('add-dlg');
  setText($('add-note'), '');
  if (panelId) document.querySelector(`.tiles .choice[aria-controls="${panelId}"]`).click();
  else { showTiles(); const first = document.querySelector('.tiles .tile'); if (first) first.focus({ preventScroll: true }); }
}

/** Back to the seven tiles (every source's form put away). */
function showTiles() {
  openPanel = '';
  const dlg = $('add-dlg');
  dlg.dataset.view = 'tiles';
  $('add-back').hidden = true;
  $('add-foot').hidden = true;
  setText($('page-title'), 'What do you want to show?');
  for (const b of document.querySelectorAll('.tiles .choice')) {
    b.setAttribute('aria-expanded', 'false');
    b.removeAttribute('aria-current');
    const panel = $(b.getAttribute('aria-controls'));
    if (panel) panel.hidden = true;
  }
}

/** A tile: its form (controls.js has shown the panel already), or Slides (the slideshows). */
function onTile(e) {
  const b = e.target.closest('.tile');
  if (!b) return;
  if (b.id === 'tile-slides') { closeDialogs(); if (slides) slides.show('slides'); return; }
  const id = b.getAttribute('aria-controls');
  openPanel = id;
  $('add-dlg').dataset.view = 'pane';
  $('add-back').hidden = false;
  $('add-foot').hidden = false;
  setText($('page-title'), b.dataset.title || '');
  setText($('add-note'), '');
  drawGo();
  const first = $(id).querySelector('[role="tabpanel"]:not([hidden]) input:not([type="file"]):not([type="radio"]), [role="tabpanel"]:not([hidden]) textarea, :scope > form input:not([type="radio"]), :scope > form textarea, :scope > form select');
  if (first) first.focus({ preventScroll: true });
  else $('add-go').focus({ preventScroll: true });
}

/** The tab open inside a source (YouTube / Facebook / Video file; Countdown / Clock). */
function tabOf(panelId) {
  const t = $(panelId) && $(panelId).querySelector('[role="tab"][aria-selected="true"]');
  return t ? t.getAttribute('aria-controls') : panelId;
}

/** "Show it now": straight on the TV; otherwise to the end of the list. */
const showNow = () => $('add-now').checked;

/** What the one button does in this form, and its words. */
function goFor() {
  const now = showNow();
  const tab = tabOf(openPanel);
  const linkTyped = $('pdf-link').value.trim() !== '';
  switch (tab) {
    case 'p-clip': return { words: now ? 'Choose a video to show…' : 'Choose a video…', run: () => $(now ? 'clip-input' : 'clip-input-plan').click() };
    case 'p-pics': return { words: now ? 'Choose pictures…' : 'Choose pictures to add…', run: () => $(now ? 'pic-input' : 'pic-input-plan').click() };
    case 'p-pdf': return linkTyped
      ? { words: now ? 'Show on the TV' : 'Add', run: () => $(now ? 'pdf-copy' : 'pdf-copy-plan').click() }
      : { words: now ? 'Choose a file to show…' : 'Choose a file…', run: () => $(now ? 'pdf-input' : 'pdf-input-plan').click() };
    case 'p-yt': return { words: now ? 'Show on the TV' : 'Add', run: () => sendYouTube(now) };
    case 'p-fb': return form('fb-form', 'fb', now);
    case 'p-sc': return form('sc-form', 'scripture', now);
    case 'p-text': return form('text-form', 'text', now);
    case 'p-timer': return form('timer-form', 'timer', now);
    case 'p-clock': return { words: now ? 'Show on the TV' : 'Add', run: () => (now ? $('clock-show') : planButton('clock')).click() };
    default: return { words: 'Add', run: () => {} };
  }
}

function planButton(kind) { return document.querySelector(`[data-plan="${kind}"]`); }

/** A form's own send (Show on TV) or its Add to the plan (the hidden pair controls.js knows). */
function form(id, kind, now) {
  return { words: now ? 'Show on the TV' : 'Add', run: () => { if (now) $(id).requestSubmit(); else planButton(kind).click(); } };
}

/** YouTube: the picked result, else a pasted link. */
function sendYouTube(now) {
  if (ui.sendPicked(now ? 'tv' : 'plan')) return;
  if ($('video-link').value.trim()) { if (now) $('video-form').requestSubmit(); else planButton('video').click(); return; }
  setText($('add-note'), 'Search, then click the video you want. Or paste a link.');
}

function drawGo() {
  const dlg = $('add-dlg');
  dlg.dataset.now = String(showNow());
  setText($('add-go'), goFor().words);
}

/** Enter in a form while "Show it now" is off: added to the list instead (never straight up). */
function onAddSubmit(e) {
  const f = e.target;
  const kind = { 'video-form': 'video', 'fb-form': 'fb', 'text-form': 'text', 'sc-form': 'scripture', 'timer-form': 'timer' }[f.id];
  if (!kind || showNow()) return;
  e.preventDefault();
  e.stopPropagation();
  planButton(kind).click();
}

/** The plan took an edit: an Add that went to the list is done (Pictures stays open for more). */
function planEdited() {
  if (!$('add-dlg').hidden && openPanel && !showNow() && openPanel !== 'p-pics') closeDialogs();
}

/* ── More: a menu by its button ── */

function openMore() {
  const m = $('more-menu');
  closeDialogs();
  m.hidden = false;
  $('btn-more').setAttribute('aria-expanded', 'true');
  const r = $('btn-more').getBoundingClientRect();
  m.style.top = `${Math.round(r.bottom + 4)}px`;
  m.style.right = `${Math.max(8, Math.round(innerWidth - r.right))}px`;
  m.querySelector('button').focus({ preventScroll: true });
}

function closeMore() {
  const m = $('more-menu');
  if (m.hidden) return false;
  m.hidden = true;
  $('btn-more').setAttribute('aria-expanded', 'false');
  return true;
}

/** Up and Down arrows move through the More menu, as in a Windows menu. */
function onMoreKey(e) {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  const all = [...$('more-menu').querySelectorAll('button:not(:disabled)')];
  const i = all.indexOf(document.activeElement);
  e.preventDefault();
  all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length].focus();
}

/** More's settings: the house slide's line, or the monitors. */
function openSetting(panelId, title) {
  openDialog('set-dlg');
  for (const id of ['p-house', 'p-monitors', 'p-invite']) $(id).hidden = id !== panelId;
  setText($('set-title'), title);
  if (panelId === 'p-monitors') loadMonitors();
  if (panelId === 'p-invite') openInvites();
  const first = $(panelId).querySelector('input, select, button');
  if (first) first.focus({ preventScroll: true });
}

/* ── Tabs inside a source (YouTube / Facebook / Video file; Countdown / Clock) ── */

function onTab(e) {
  const t = e.target.closest('[role="tab"]');
  if (!t) return;
  for (const o of t.parentElement.querySelectorAll('[role="tab"]')) {
    const mine = o === t;
    o.setAttribute('aria-selected', String(mine));
    $(o.getAttribute('aria-controls')).hidden = !mine;
  }
  drawGo();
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

/* ── Keyboard shortcuts (owner 2026-11-29): the keys a presentation clicker sends too ── */

function toggleTip(open) {
  const show = typeof open === 'boolean' ? open : $('keys-tip').hidden;
  if (show) openDialog('keys-tip'); else if (!$('keys-tip').hidden) closeDialogs();
  return true;
}

/** Click a button if it is there, showing and enabled. True when it was. */
function hit(el) {
  if (!el || el.disabled || el.hidden || el.closest('[hidden]')) return false;
  el.click();
  return true;
}

/** Things with no steps of their own: a clicker's → and ← walk the plan (each slide of a deck is its own item, KVBC Awana 12). */
const PLAN_STEPPED = ['slide', 'image', 'text', 'timer', 'clock'];

/** The button that steps what is up (a slide of a PDF, a page of Scripture), or null. */
function stepButton(dir) {
  return upKind === 'pdf' ? $('ctl-pdf').querySelector(`.slide-buttons [data-step="${dir}"]`)
    : upKind === 'scripture' ? $(dir > 0 ? 'pages-next' : 'pages-back') : null;
}

function step(dir) {
  if (PLAN_STEPPED.includes(upKind) || !upKind || PLAYING.includes(upKind) || upKind === 'screen') {
    if (dir > 0) return hit($('plan-next'));
    ui.showPlan({ prev: true }, 'Back one in the plan');
    return true;
  }
  const btn = stepButton(dir);
  if (!btn) return false;
  if (hit(btn)) return true;
  // On the last slide (or page), forward carries on: the next thing in the plan goes up,
  // as a presentation clicker expects (owner 2026-11-29). Next is disabled only once the
  // preview knows it is the end, so an unknown page count never skips ahead.
  if (dir > 0 && btn.disabled && !btn.closest('[hidden]')) return hit($('plan-next'));
  if (dir < 0 && btn.disabled && !btn.closest('[hidden]')) { ui.showPlan({ prev: true }, 'Back one in the plan'); return true; }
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
  // Ctrl+K: Add (its seven tiles).
  if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) {
    e.preventDefault();
    if ($('add-dlg').hidden) openAdd();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  // A dialog is open: its own keys (Enter, Space, typing) are its own.
  if (DIALOGS.some((d) => !$(d).hidden)) return;
  // Typing in a box: the keys are its own.
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  // Arrows inside lists that move their own focus.
  const arrows = /^Arrow/.test(e.key);
  if (arrows && t && t.closest && t.closest('[role="tablist"], .menu, #more-menu')) return;
  // Space on a focused button is that button's own press.
  const space = e.key === ' ' || e.key === 'Spacebar';
  if (space && t && t.closest && t.closest('button, summary, a, label')) return;
  let done = false;
  if (e.key === 'ArrowRight' || e.key === 'PageDown' || space) {
    done = PLAYING.includes(upKind) ? (space ? hit($('btn-play')) : e.key === 'ArrowRight' ? seek(10) : step(1)) : step(1);
  } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
    done = PLAYING.includes(upKind) && e.key === 'ArrowLeft' ? seek(-10) : step(-1);
  } else if (!e.repeat && (e.key === 'n' || e.key === 'N')) {
    done = hit($('plan-next'));
  } else if (!e.repeat && (e.key === 'b' || e.key === 'B' || e.key === '.')) {
    done = hit($('btn-black'));
  } else if (!e.repeat && e.key === 'Delete') {
    done = hit($('btn-down'));
  } else if (!e.repeat && (e.key === 'm' || e.key === 'M') && PLAYING.includes(upKind)) {
    done = hit($('btn-mute'));
  }
  if (done) e.preventDefault();
}

/** The splits and menus a source may still have open (none since 12.2; kept for Esc's order). */
function closeMenus() { return closeMore(); }

/** The commands bar's Next: a slide or page of what is up first, then the plan's own Next
    (enabled and named from it). Back: a slide or page back, then the plan's thing before. */
function mirrorNext() {
  const src = $('plan-next');
  const sync = () => {
    const stepper = stepButton(1);
    const pages = stepper && !stepper.disabled && !stepper.closest('[hidden]');
    const off = !pages && src.disabled;
    if ($('cmd-next').disabled !== off) $('cmd-next').disabled = off;
    setText($('cmd-next-words'), 'Next');
    setText($('cmd-next-sub'), pages ? (upKind === 'pdf' ? 'The next slide' : 'The next page') : src.disabled ? 'Nothing coming up' : $('plan-next-words').textContent);
    $('cmd-next').title = pages ? 'Next (N or →): the next slide or page' : src.disabled ? 'Next (N): nothing coming up' : `Next (N or →): ${$('plan-next-words').textContent}`;
  };
  const watch = new MutationObserver(sync);
  watch.observe(src, { attributes: true, attributeFilter: ['disabled'], subtree: true, childList: true, characterData: true });
  for (const el of [$('ctl-pdf'), $('ctl-pages')]) watch.observe(el, { attributes: true, subtree: true, attributeFilter: ['disabled', 'hidden'] });
  // (Not the whole #tv: the big Next is in it, and its own changes must not ring this again.)
  watch.observe($('tv'), { attributes: true, attributeFilter: ['data-up', 'data-ctx'] });
  sync();
  $('cmd-next').addEventListener('click', () => { step(1); });
  $('cmd-back').addEventListener('click', () => { step(-1); });
}

/** Add's footer note says what the page said while the box covers it. */
function mirrorNotes() {
  const copy = new MutationObserver(() => {
    if ($('add-dlg').hidden) return;
    for (const id of ['plan-note', 'press-note']) {
      const n = $(id);
      if (n.textContent && n.textContent !== 'Sending…' && (n.classList.contains('bad') || id === 'press-note')) { setText($('add-note'), n.textContent); return; }
    }
  });
  for (const id of ['plan-note', 'press-note']) copy.observe($(id), { childList: true, characterData: true, subtree: true });
}

/* ── Clicker mode (owner 2026-12-02): the church's USB clicker drives Next / Back / Black even
   when another window has focus. KVBC Awana takes the clicker's keys for the whole computer
   while it is on (awanaCastHost.clicker, cast-clicker.js) and hands each press back here
   (onClicker), where it does exactly what this page's own keys do (step, Black): the plan and
   slide rules stay in one place. A calm full-window view says it is on; Esc or a click stops
   it. Shown only when the app's bridge has it. ── */

const clickerHost = window.awanaCastHost;
const canClick = Boolean(clickerHost && typeof clickerHost.clicker === 'function' && typeof clickerHost.onClicker === 'function');
let clickerOn = false;

/** Clicker mode on or off (the app says whether it took the keys). @param {boolean} on */
async function setClicker(on) {
  if (!canClick) return;
  closeMore();
  let r = null;
  try { r = await clickerHost.clicker(on === true); } catch { r = null; }
  clickerOn = Boolean(on && r && r.ok && r.on);
  drawClicker();
  if (clickerOn) { const held = clickerMissingWords(r.missing); if (held) say(held); }
  if (on && !clickerOn) say(r && r.reason === 'taken' ? 'Another program is using the clicker’s keys. Close it, then try Clicker mode again.' : 'Clicker mode could not start. The clicker still works while this window is in front.');
  else if (clickerOn) $('clicker-stop').focus({ preventScroll: true });
}

/**
 * The clicker keys another program was holding, in words for the helper (the app's `missing`:
 * 'PageDown' | 'PageUp' | 'B' | '.'). '' when nothing is missing, or Black still has a key.
 * @param {unknown} missing
 */
function clickerMissingWords(missing) {
  const m = Array.isArray(missing) ? missing : [];
  const lost = [];
  if (m.includes('PageDown')) lost.push('PageDown (Next)');
  if (m.includes('PageUp')) lost.push('PageUp (Back)');
  if (m.includes('B') && m.includes('.')) lost.push('B and the full stop (Black)');
  if (!lost.length) return '';
  return `${lost.join(' and ')} ${lost.length > 1 || lost[0].startsWith('B and') ? 'are' : 'is'} used by another program, so ${lost.length > 1 ? 'those buttons' : 'that button'} will not work from the clicker.`;
}

/** The full-window view: what the next press will put up, and how to stop. */
function drawClicker() {
  $('clicker-view').hidden = !clickerOn;
  document.documentElement.classList.toggle('clicker-on', clickerOn);
  $('more-clicker').hidden = !canClick;
  $('clicker-hint').hidden = !canClick || clickerOn;
  if (!clickerOn) return;
  const sub = $('cmd-next-sub').textContent;
  setText($('clicker-next'), $('cmd-next').disabled ? 'Nothing coming up' : `Next: ${sub}`);
  setText($('clicker-now'), $('tv-main').textContent);
  $('clicker-view').dataset.black = String($('btn-black').getAttribute('aria-pressed') === 'true');
}

/** A press of the clicker, from the app: this page's own Next, Back or Black. @param {string} press */
function onClickerPress(press) {
  if (!clickerOn) return;
  ui.touch();
  if (press === 'next') step(1);
  else if (press === 'back') step(-1);
  else if (press === 'black') hit($('btn-black'));
}

function wireClicker() {
  if (canClick) clickerHost.onClicker(onClickerPress);
  // The app turned it off (the tray's item, or 30 minutes with no press): the view comes down and says why.
  if (canClick && typeof clickerHost.onClickerOff === 'function') {
    clickerHost.onClickerOff((why) => {
      if (!clickerOn) return;
      clickerOn = false;
      drawClicker();
      say(why === 'idle' ? 'Clicker mode turned itself off after 30 minutes with no press. Turn it on again from More.' : 'Clicker mode is off.');
    });
  }
  $('more-clicker').addEventListener('click', () => setClicker(true));
  $('clicker-hint-on').addEventListener('click', () => setClicker(true));
  $('clicker-view').addEventListener('click', () => setClicker(false));
  document.addEventListener('keydown', (e) => { if (clickerOn && e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); setClicker(false); } }, true);
  // The view's words follow the page (the next thing, what is up, Black).
  const watch = new MutationObserver(() => { if (clickerOn) drawClicker(); });
  for (const id of ['cmd-next-sub', 'tv-main']) watch.observe($(id), { childList: true, characterData: true, subtree: true });
  watch.observe($('btn-black'), { attributes: true, attributeFilter: ['aria-pressed'] });
  watch.observe($('cmd-next'), { attributes: true, attributeFilter: ['disabled'] });
  // The page going away gives the keys back (the app does too, when the window closes).
  window.addEventListener('pagehide', () => { if (clickerOn && canClick) clickerHost.clicker(false); });
  drawClicker();
}

/* ── Invite a presenter (owner 2026-12-02; worker/src/castinvite.js, routes.md 10.18): the
   helper types the presenter's name and the date; the link (shown ONCE: the Worker keeps only
   its hash) is copied or put in an email in the helper's own mail app (mailto:; the Worker
   sends no mail). The list of open invites, each one cancelled with a second click, and the
   space they use. One read when the page opens, none on a timer. ── */

let invToday = churchToday();

async function openInvites() {
  if (!$('inv-date').value) $('inv-date').value = nextSunday(invToday);
  $('inv-date').min = invToday;
  $('inv-made').hidden = true;
  setText($('inv-note'), '');
  await loadInvites();
}

async function loadInvites() {
  const r = await ui.request('/v1/cast/invites');
  if (r.status === 401) return;
  if (!r.ok || !r.body) { setText($('inv-space'), 'The invites could not be read. Try again in a moment.'); return; }
  const list = r.body;
  if (typeof list.today === 'string') invToday = list.today;
  const box = $('inv-list');
  const rows = (list.invites || []).map((inv) => {
    const w = inviteRowWords(inv, invToday);
    const row = document.createElement('div');
    row.className = 'inv-row';
    row.dataset.id = inv.id;
    const t = document.createElement('div');
    t.className = 't';
    const b = document.createElement('b');
    b.textContent = w.title;
    const sm = document.createElement('small');
    sm.textContent = w.sub;
    t.append(b, sm);
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'quiet';
    cancel.textContent = 'Cancel invite';
    cancel.addEventListener('click', () => revokeInvite(inv, cancel));
    row.append(t, cancel);
    return row;
  });
  if (!rows.length) {
    const p = document.createElement('p');
    p.className = 'inv-empty';
    p.textContent = 'No open invites.';
    rows.push(p);
  }
  box.replaceChildren(...rows);
  setText($('inv-space'), invitesSpaceWords(list));
}

/** Cancel asks a second click (its things are deleted, the link stops). */
async function revokeInvite(inv, btn) {
  if (btn.dataset.armed !== 'true') {
    btn.dataset.armed = 'true';
    btn.textContent = 'Click again to cancel';
    setTimeout(() => { if (btn.isConnected) { btn.dataset.armed = 'false'; btn.textContent = 'Cancel invite'; } }, 4000);
    return;
  }
  btn.disabled = true;
  const r = await ui.request(`/v1/cast/invites/${encodeURIComponent(inv.id)}`, { method: 'DELETE' });
  if (r.status === 401) return;
  setText($('inv-note'), r.ok ? `${inv.name}’s invite was cancelled. Their link now says so.` : errorWords(r.status, r.body));
  await loadInvites();
  ui.poll();
}

async function makeInvite(e) {
  e.preventDefault();
  const note = $('inv-note');
  note.classList.remove('bad');
  const name = $('inv-name').value.trim();
  const date = $('inv-date').value;
  if (!name) { setText(note, 'Type the presenter’s name.'); note.classList.add('bad'); $('inv-name').focus(); return; }
  $('inv-make').disabled = true;
  setText(note, 'Making the link…');
  const r = await ui.request('/v1/cast/invites', { method: 'POST', body: { name, date } });
  $('inv-make').disabled = false;
  if (r.status === 401) return;
  if (!r.ok || !r.body || !r.body.token) { setText(note, errorWords(r.status, r.body)); note.classList.add('bad'); return; }
  const link = inviteLink(r.body.token);
  $('inv-link').value = link;
  $('inv-mail').href = inviteMail({ name: r.body.invite.name, date: r.body.invite.date, link });
  invitePlain = inviteMailParts({ name: r.body.invite.name, date: r.body.invite.date, link });
  invitePlain.link = link;
  $('inv-ideas').replaceChildren(); setText($('inv-ideas-note'), '');
  setText($('inv-made-h'), `The link for ${r.body.invite.name}`);
  $('inv-made').hidden = false;
  setText(note, '');
  $('inv-name').value = '';
  await loadInvites();
  $('inv-copy').focus({ preventScroll: true });
}

async function copyInvite() {
  const link = $('inv-link').value;
  try {
    await navigator.clipboard.writeText(link);
    setText($('inv-note'), 'Copied. Paste it into a text or an email to the presenter.');
  } catch {
    $('inv-link').select();
    setText($('inv-note'), 'Press Ctrl+C to copy the selected link.');
  }
}

/** "Ready: Mark Jones" in Coming up, while an invited presenter's things are waiting tonight (the state read already has it). */
function drawReady(body) {
  const ready = Array.isArray(body && body.ready) ? body.ready : [];
  const el = $('plan-ready');
  el.hidden = !ready.length;
  if (ready.length) setText(el, `Ready: ${ready.map((x) => x.name).join(', ')}`);
}

function wireInvites() {
  $('more-invite').addEventListener('click', () => openSetting('p-invite', 'Invite a presenter'));
  $('inv-form').addEventListener('submit', makeInvite);
  $('inv-copy').addEventListener('click', copyInvite);
}

/** The house slide now: whatever is up comes down (and Black lets go). */
function houseNow() {
  closeMore();
  if (!hit($('btn-down')) && $('btn-black').getAttribute('aria-pressed') === 'true') hit($('btn-black'));
}

function wireLayout() {
  const panes = $('add-panes');
  panes.addEventListener('click', onTab);
  panes.addEventListener('keydown', onTabKey);
  panes.addEventListener('submit', onAddSubmit, true);
  panes.addEventListener('input', () => drawGo());
  $('add-dlg').querySelector('.tiles').addEventListener('click', onTile);
  $('add-now').addEventListener('change', drawGo);
  $('add-go').addEventListener('click', () => { setText($('add-note'), ''); goFor().run(); });
  // A double-click on a YouTube result picks it and presses the one button.
  $('yt-results').addEventListener('dblclick', (e) => { if (e.target.closest('.result')) $('add-go').click(); });
  $('add-back').addEventListener('click', () => { showTiles(); const t = document.querySelector('.tiles .tile'); if (t) t.focus(); });
  $('btn-add').addEventListener('click', () => openAdd());
  $('drawer-close').addEventListener('click', closeDialogs);
  $('smoke').addEventListener('click', closeDialogs);
  $('btn-connect').addEventListener('click', () => { openDialog('conn-dlg'); $('conn-close').focus({ preventScroll: true }); });
  $('join-line').addEventListener('click', () => { openDialog('conn-dlg'); $('conn-close').focus({ preventScroll: true }); });
  $('conn-close').addEventListener('click', closeDialogs);
  $('btn-more').addEventListener('click', () => { if (!closeMore()) openMore(); });
  $('more-menu').addEventListener('keydown', onMoreKey);
  $('more-slides').addEventListener('click', () => { closeMore(); if (slides) slides.show('slides'); });
  $('more-house').addEventListener('click', () => openSetting('p-house', 'House slide'));
  $('more-monitors').addEventListener('click', () => openSetting('p-monitors', 'Monitors'));
  $('house-show').addEventListener('click', houseNow);
  $('btn-keys').addEventListener('click', () => toggleTip(true));
  $('keys-close').addEventListener('click', closeDialogs);
  $('set-close').addEventListener('click', closeDialogs);
  $('pdf-import').addEventListener('click', () => { closeDialogs(); if (slides) { slides.show('slides'); slides.importDeck(); } });
  document.addEventListener('keydown', onKey);
  document.addEventListener('pointerdown', (e) => {
    if (!$('more-menu').hidden && !e.target.closest('#more-menu, #btn-more')) closeMore();
  }, true);
  mirrorNext();
  mirrorNotes();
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

// ── The writing helper (owner 2026-12-03; worker routes.md 10.28) ──────────
// Ideas from Cloudflare's free AI through the sync service: a welcome line for
// the house slide, and a friendlier invite email (used only if it keeps the
// presenter's link exactly).

/** The invite just made: its subject, body and link (memory only). @type {{ subject: string, body: string, link: string }|null} */
let invitePlain = null;

/**
 * Ask the helper and draw the ideas as buttons. @param {string} listId @param {string} noteId
 * @param {{ kind: string, text: string, max?: number }} q @param {(s: string) => void} use
 * @param {(s: string) => boolean} [keep] only ideas that pass
 */
async function helperIdeas(listId, noteId, q, use, keep = () => true) {
  const list = $(listId), note = $(noteId);
  list.replaceChildren();
  setText(note, 'Thinking…');
  const r = await ui.request('/v1/helper/suggest', { method: 'POST', body: q });
  if (r.status === 401) { setText(note, ''); return; }
  if (!r.ok || !r.body) { setText(note, (r.body && r.body.error) || 'That did not work. Try again in a minute.'); return; }
  const ideas = (Array.isArray(r.body.suggestions) ? r.body.suggestions : []).filter(keep);
  setText(note, ideas.length ? 'Click one to use it.' : 'No idea fit this time. Try again.');
  for (const s of ideas) {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = s;
    b.addEventListener('click', () => { use(s); list.replaceChildren(); });
    li.append(b);
    list.append(li);
  }
}

function suggestHouse() {
  const text = $('house-line').value.trim() || 'Welcome';
  helperIdeas('house-ideas', 'house-ideas-note', { kind: 'cast-house', text }, (s) => {
    $('house-line').value = s;
    setText($('house-ideas-note'), 'Press Save to put it on the house slide.');
  });
}

function suggestInvite() {
  if (!invitePlain) return;
  const { subject, body, link } = invitePlain;
  // The link is a secret: the helper sees INVITE_LINK_MARK in its place, put back on use.
  helperIdeas('inv-ideas', 'inv-ideas-note', { kind: 'invite', text: inviteForHelper(body, link) }, (s) => {
    $('inv-mail').href = inviteMailTo(subject, inviteFromHelper(s, link));
    setText($('inv-ideas-note'), 'Email it now uses this wording.');
  }, (s) => inviteKeepsLink(s, link));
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
  addEventListener('focus', () => { if (!$('p-monitors').hidden) loadMonitors(); });
}

/* ── Start ── */

async function start() {
  setText($('desk-addr'), addressWords(presenterUrl(location.href)));
  setText($('desk-addr-small'), addressWords(presenterUrl(location.href)));
  setText($('join-addr'), addressWords(presenterUrl(location.href)));
  session = await sessionFromHost();
  if (!session) {
    off('Open this on the lobby computer', 'This page is the lobby computer’s Cast control. It opens by itself on its second screen while Cast is on. To present from this device, go to the address below and type the code on the TV.');
    setText($('desk-off-addr'), addressWords(presenterUrl(location.href)));
    return;
  }
  $('desk-off').hidden = true;
  $('desk').hidden = false;
  ui.wire();
  // The slide editor's way into the plan (docs/CAST-SLIDES-FORMAT.md section 5): Present puts
  // the deck in the plan as a section and its first slide on the TV; a save redraws the
  // plan's thumbnails of that deck at once.
  const deckSaved = (deck) => {
    const d = sanitizeDeck(deck);
    if (!d) return null;
    decks.set(d.id, { rev: d.rev, deck: d, at: Date.now(), promise: null });
    redrawDeck(d.id);
    return d;
  };
  window.castDesk = Object.freeze({
    presentDeck: async (deck) => {
      const d = deckSaved(deck);
      return d ? ui.presentDeck(d) : { ok: false, error: 'That slideshow could not be read.' };
    },
    deckSaved: (deck) => { deckSaved(deck); },
  });
  $('btn-reveal').addEventListener('click', reveal);
  $('btn-kick').addEventListener('click', kick);
  $('btn-copy').addEventListener('click', copyAddress);
  $('house-form').addEventListener('submit', saveHouse);
  $('house-suggest').addEventListener('click', suggestHouse);
  $('inv-friendlier').addEventListener('click', suggestInvite);
  wireMonitors();
  wireClicker();
  wireInvites();
  slides = mountSlides({ base, headers: () => (session ? { Authorization: `Bearer ${session}` } : {}), refused: () => { refused(); }, touch: () => ui.touch(), openSource: (id) => openAdd(id) });
  wireLayout();
  watchNotes();
  ui.touch();
  ui.poll();
}

start();
