// The Cast screen (owner 2026-11-08: "set it up kind of like an air server";
// worker/src/routes.md 10.18): what KVBC Awana shows on the lobby TV while Cast is on.
//
// - Signed in like every screen: the session in the shared slot awanaSyncSession.v1
//   (same origin), sent as Authorization: Bearer. No session = a calm card.
// - On load it OPENS a room (POST /v1/cast/open {resume: true}): a fresh six-digit code,
//   whatever a last presenter left gone, unless the same room was only away a moment (a
//   reload, an update, a crash): then it comes back as it was, code and presenter too.
//   On pagehide it SOFT-closes it (keepalive): the room waits 3 minutes for this page to
//   come back. Turning Cast off (KVBC Awana, POST /v1/cast/close) clears the room at once.
// - What to show comes from GET /v1/cast/screen: read when the live channel rings
//   `changed {what: 'cast'}` (/v1/live, the presentation page's socket: ping, 2 s
//   doubling to 60 s back-off) and a backup read as the safety net: every 30 s while a
//   presenter is connected or something is up (what keeps the presenter's "the TV is
//   on" true: the Worker's 45 s online window), every 2 minutes otherwise (owner
//   2026-11-26, the request budget; a join rings the TV, so it hears a presenter at once).
// - An hour unused (nothing up, nobody connected, the code not shown, no click or key on
//   the TV): window.awanaCastHost.idle(), once, and KVBC Awana turns Cast off as the
//   tray's checkbox does. A plain browser, or an app without idle(), does nothing.
// - PowerPoint on the lobby computer (owner 2026-11-29, KVBC Awana 11.10.0): when the app
//   says its PowerPoint can make slides (awanaCastHost.slides() `local`), the room opens
//   with `localSlides: true`; a ring `changed {what: 'cast', convert: <id>}` is handed to
//   awanaCastHost.convertRemote(id) (the app fetches, makes and sends the slides with its
//   own sign-in; a failure sends it to the cloud). The TV shows nothing new for it.
// - A shared screen: the presenter's OFFER (GET /v1/cast/screen/signal), our ANSWER
//   (POST), then the picture comes laptop to TV over the church network
//   (shared/screenShare.js; no ICE servers: KVBC Awana turns Chromium's mDNS hiding
//   off, so the answer carries this computer's real local address).
// - YouTube through YouTube's IFrame API on youtube-nocookie.com, sound on; pictures
//   and PDFs read with the session into blob URLs; PDFs drawn by pdf.js (cdnjs, on the
//   first PDF). Video commands run once by id, never ones from before this page loaded.
// - Reports what it shows (POST /v1/cast/screen/now) only while a presenter watches
//   (the Worker's `watch`): on a change, and every 10 s in a video.
// - The code screen carries a QR code of cast.kvbchurch.org/#code=<code> (the
//   presenter page reads the code from it and connects) and says a laptop must join the
//   KVBC_Guest Wi-Fi to share its screen (owner 2026-11-08). The QR is drawn by
//   qrcode-generator (cdnjs), white on the black code screen; no QR when it cannot load.
// - The HOUSE SLIDE (owner 2026-11-11): with nothing up and the code not asked for, the
//   TV shows the church's logo on cream, ONE optional line (set at the desk; it comes with
//   GET /v1/cast/screen as `house {line}`, no request of its own) and a quiet hint "Click
//   for the Cast code". Asking for the code shows the code screen; it goes back by itself.
// - The code and its QR are HIDDEN until asked for (owner 2026-11-08: "the pin should
//   not show up by default until it's clicked on, same with the QR code"): a click or a
//   key on this screen, the tray's "Show Cast code" or a presenter's "Display code" (the
//   Worker's `revealAt`) shows them for REVEAL_MS; anything put up hides them again.
// - Videos (owner 2026-11-08): an uploaded video (`clip`) read with the session into a
//   blob and played in a <video>; a public Facebook video in Facebook's plain iframe
//   player (never its SDK on this page). One set of controls for YouTube and clips
//   (`media`), each takes itself down when it ends; a Facebook video stays until Back.
// - A countdown and the clock (owner 2026-11-11): the countdown is drawn every animation
//   frame from this computer's clock corrected by the Worker's (`serverNow` on each read;
//   the offset from the tightest round trip, logic.js createSkew) down to 0:00, where it
//   holds, silent, until Back or the next thing. The clock is this computer's own local
//   time, 12-hour, redrawn at each minute. Neither asks the Worker for anything.
// - Slides may be a range of a deck (`from`/`to`, owner 2026-11-29: a deck split in the
//   line-up): the TV draws only that range's slides, opening at its first.
// - Scripture by reference: the King James text a presenter looked up, already in pages
//   (`scripture {ref, label, pages}`): one page at a time on the cream page, the reference
//   above, verse numbers small, the words as big as fit; the page press steps it.
// - Black (owner 2026-11-11): the stage's `black` puts pure black over whatever is up
//   and pauses a playing video; off shows the same thing again, the video still paused.
// - The slides' pointer (owner 2026-11-15: "Drag on the phone's preview and a dot follows
//   on the TV"): the doorbell itself carries the place, `changed {what: 'cast', pointer:
//   {x, y, on, button}}` (fractions of the slide), so the dot moves from the ring ALONE (no
//   read); it shows only over the slides that button put up, and goes POINTER_LINGER_MS
//   after the finger lifts (POINTER_QUIET_MS after the last place if the lift never comes).
// - Cast slides (KVBC Awana 12, docs/CAST-SLIDES-FORMAT.md section 5): a stage item
//   `slide {deck, slide, title}` is drawn natively by the ONE renderer (../slides/render.js,
//   'tv' mode) scaled to the screen: real text, never a picture of the slide. The deck is
//   read through GET /v1/cast/screen/slides/:id and kept by id + rev (slide.js); a save's
//   ring `changed {what: 'cast', deck, rev}` reads the deck that is up again and redraws its
//   slide IN PLACE (built out of sight, then swapped: no fade, no flash, a playing video in
//   it untouched); a ring for a deck not up only forgets it (no request). A deleted deck or
//   slide gives way to the house slide. Pictures come through .../slides/assets/:id as blob:
//   URLs. Videos in a slide play through the same YouTube / <video> players as an item's,
//   per the slide's start, end, muted, volume and loop. A video's onEnd 'next' STAYS: the TV
//   has no route to move the plan on (the desk's and the phone's Next do), so it holds its
//   last picture like 'stay'. Countdowns count from the moment the slide went up (the
//   stage's `at`, the Worker's clock) and clocks tick, both with this TV's Worker clock
//   offset (updateLive); Scripture shows its page.
// - Motion and sound (KVBC Awana 12.1, docs/CAST-SLIDES-FORMAT.md "Motion and sound"): from
//   one slide to the next the NEXT slide's transition plays (slides/motion.js: drawn on top
//   of the one up, its pictures loaded first, then faded, pushed or wiped in; no transition
//   of its own = the standard 400 ms cross-fade; never through black or the logo). Anything
//   else still fades through black. The stage's `show.build` (steps showing) hides a slide's
//   built items until a press reveals them, each with its effect (applyBuild); a step back
//   hides at once. With "reduce motion" on (or under Black) every change is instant. A
//   slide's sounds (`audio` items) play from the slide's asset through <audio> players kept
//   in #sounds (outside the layer, so a slide turning never cuts them): one marked `keep`
//   plays on while the next slides up are of the same plan section (`show.section`; none:
//   the same deck) and hold no sound of their own; the same file on the next slide carries
//   on without a restart. Anything else going up, Take it down and Black stop them.
// - ?configure=1 (KVBC Awana's display Settings window, coordinator 2026-11-08): a
//   short note only. No room is opened, no socket, nothing closed on pagehide.
//
// The Sparks remote's classroom TV (classroom/public/src/stage.js) is the model.

import * as R from '../shared/classroomRemote.js';
import { CONNECT_WAIT_MS, answerShare } from '../shared/screenShare.js';
import { addressWords, presenterUrl } from '../logic.js';
import { clockWords, createSkew, minSec, timerLeft } from '../logic.js';
import { CAST_IDLE_OFF_MS, TV_POLL_IDLE_MS, castInUse, tvPollMs } from '../logic.js';
import { CONV_ID_RE, VIDEO_FAILED_WORDS, convertRingId } from '../logic.js';
import { drawQrCode } from '../qr.js';
import { fitStage, renderSlide, settleSlide, updateLive } from '../slides/render.js';
import { deckAssets, sanitizeDeck, slideTransition } from '../shared/castSlides.js';
import { applyBuild, playTransition, reducedMotion } from '../slides/motion.js';
import { createDeckCache, deckRing, findSlide, patchStage, picturesReady, slidePictures, videoKey } from './slide.js';

const SESSION_KEY = 'awanaSyncSession.v1';
const SESSION_RE = /^v1\.\d+\.\d+\.[A-Za-z0-9_-]{20,}$/;
const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
const YT_API = 'https://www.youtube.com/iframe_api';
// Fingerprints of the exact files (subresource integrity, owner 2026-11-09: refuse an
// altered copy if the CDN were ever tampered with). Checked against cdnjs's own
// published sha512s; change them together with the version above.
const PDFJS_SRI = 'sha512-q+4liFwdPC/bNdhUpZx6aXDx/h77yEQtn4I1slHydcbZK34nLaR3cAeYSJshoxIOq3mjEf7xJE8YWIUHMn+oCQ==';
const PDFJS_WORKER_SRI = 'sha512-BbrZ76UNZq5BhH7LL7pn9A4TKQpQeNCHOo65/akfelcIBbcVvYWOFQKPXIrykE3qZxYjmDX573oa4Ywsc7rpTw==';
/** pdf.js's worker, fetched with its fingerprint and handed over as a blob (a Worker cannot check one). */
async function pdfWorkerUrl() {
  const res = await fetch(`${PDFJS}pdf.worker.min.js`, { integrity: PDFJS_WORKER_SRI, mode: 'cors', credentials: 'omit' });
  if (!res.ok) throw new Error('pdf.js worker');
  return URL.createObjectURL(new Blob([await res.text()], { type: 'text/javascript' }));
}
const T = Object.assign({
  pollMs: 30000, idlePollMs: TV_POLL_IDLE_MS, idleOffMs: CAST_IDLE_OFF_MS, reportVideoMs: 10000, timeoutMs: 10000, fadeMs: 450,
  pingMs: 25000, silentMs: 70000, retryMinMs: 2000, retryMaxMs: 60000,
  openRetryMinMs: 5000, signalPollMs: 1500, signalWaitMs: 45000, videoWaitMs: 15000, videoCoverMs: 3000,
}, window.castScreenTuning || {});
const CONFIGURE = new URLSearchParams(location.search).get('configure') === '1';
/** The code shows this long once asked for. */
const REVEAL_MS = 5 * 60 * 1000;

const $ = (id) => /** @type {any} */ (document.getElementById(id));
const layer = $('show');
const loadedAt = Date.now();

let base = '';
let code = null;
let stage = R.sanitizeStage(null);
let skew = 0; // the Worker's clock minus this computer's (ms)
const clockSync = createSkew();
let timerFrame = 0; // the countdown's animation frame
let clockTimer = 0; // the clock's wait for the next minute
let watch = false;
let showKey = '';
let busy = Promise.resolve();
const ran = new Set();
/** The video up now, whatever plays it: { play, pause, paused, seekBy, mute, unmute, muted, volume, setVolume, t, d, destroy }. */
let media = null;
let blobUrl = '';
/** Counts the YouTube videos put up: a late word from an earlier one is not this one's. */
let videoSeq = 0;
let videoFailed = false; // the TV says "This video could not be played."
let pdf = null; // { doc, pages }
let shownPage = 0;
let rtc = null; // { id, pc } the share being answered
let shareTries = 0;
let signalTimer = 0;
let lastReport = '';
let openRetryMs = 0;
let closed = false;
let revealTimer = 0;
let revealSeen = 0; // the Worker's last revealAt this screen has acted on
let black = false; // the presenter's Black button: the TV is black over what is up
/** The pointer's dot goes this long after the finger lifts, or this long after its last place. */
const POINTER_LINGER_MS = 1000;
const POINTER_QUIET_MS = 2500;
let pointerTimer = 0;
/**
 * The slide up now (a `slide` stage item), or null: { key, item, at, page, host, stage,
 * slide, json, players: Map<itemId, player>, gone, failed, liveTimer, retryTimer, retryMs }.
 */
let slideUp = null;
let slideQueued = false;
/** How long a slide waits for its pictures before it goes up anyway. */
const SLIDE_PICTURES_MS = 8000;
// Cast in use (owner 2026-11-26, the request budget; memory only): the last moment
// something was up, a presenter connected, the code shown, or the TV clicked. The backup
// read is every T.pollMs (30 s) while in use, T.idlePollMs (2 min) otherwise, and an hour
// unused asks KVBC Awana to turn Cast off (once).
let lastInUse = Date.now();
let inUse = false;
let backupTimer = 0;
let backupAt = 0;
let idleAsked = false;

const session = () => {
  let s = '';
  try { s = (localStorage.getItem(SESSION_KEY) || '').trim(); } catch { /* none */ }
  return SESSION_RE.test(s) ? s : '';
};

async function request(path, opts = {}) {
  const s = session();
  if (!base || !s) return { ok: false, status: s ? 0 : 401, body: null };
  try {
    const res = await fetch(base + path, {
      method: opts.method || 'GET',
      headers: { Authorization: `Bearer ${s}`, ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      cache: 'no-store',
      signal: AbortSignal.timeout ? AbortSignal.timeout(opts.timeoutMs || T.timeoutMs) : undefined,
    });
    if (opts.raw) return { ok: res.ok, status: res.status, res };
    return { ok: res.ok, status: res.status, body: await res.json().catch(() => null) };
  } catch { return { ok: false, status: 0, body: null }; }
}

/** The decks this TV has drawn and their pictures (slide.js), read with this TV's session. */
const decks = createDeckCache({
  getDeck: (id) => request(`/v1/cast/screen/slides/${encodeURIComponent(id)}`, { timeoutMs: 20000 }),
  getAsset: async (id) => {
    const r = await request(`/v1/cast/screen/slides/assets/${encodeURIComponent(id)}`, { raw: true, timeoutMs: 60000 });
    if (!r.ok) return null;
    try { return await r.res.blob(); } catch { return null; }
  },
  sanitizeDeck,
  deckAssets,
});

/* ── The waiting card ── */

function calm(title, words) {
  calmNote = true;
  drawHouse();
  $('card').classList.add('calm');
  $('card-title').textContent = title;
  $('card-go').textContent = words;
  $('code').hidden = true;
  $('card-foot').hidden = true;
  $('qr').hidden = true;
}

function drawCode() {
  const addr = $('card-addr'); // gone once a calm note took the line
  if (addr) addr.textContent = addressWords(presenterUrl(location.href));
  const c = $('code');
  const d = typeof code === 'string' && /^\d{6}$/.test(code) ? code : '';
  c.classList.toggle('is-empty', !d);
  $('code-a').textContent = d ? d.slice(0, 3) : '···';
  $('code-b').textContent = d ? d.slice(3) : '···';
  c.setAttribute('aria-label', d ? `Code ${d.split('').join(' ')}` : 'Getting a code');
  drawQr(d);
}

/* ── The QR code: the presenter page with the code in it ── */

/** Where the QR sends a phone (the code in the fragment: never sent to a server). @param {string} d */
export function qrUrl(d) {
  return `${presenterUrl(location.href)}#code=${d}`;
}

async function drawQr(d) {
  const box = $('qr');
  if (!d) { box.hidden = true; return; }
  try {
    // White on black, like the screen around it (phone cameras read light-on-dark codes).
    await drawQrCode($('qr-canvas'), qrUrl(d), { dark: '#FFFFFF', light: '#000000' });
    if (code !== d) return;
    box.hidden = false;
  } catch {
    box.hidden = true;
  }
}

/* ── The house slide: what the TV shows while nothing is up and the code is hidden ── */

let calmNote = false; // a calm note (signed out, configure mode) has the screen: no house slide

/**
 * The house slide is up exactly while the code is hidden, nothing is up (the show layer is
 * hidden) and no calm note took the screen. While something is up it stays away, so the fade
 * from one thing to the next goes through black, never through the church's logo.
 */
function drawHouse() {
  const on = !CONFIGURE && !calmNote && $('card').classList.contains('code-hidden') && layer.hidden;
  $('house').classList.toggle('is-away', !on);
}

/** The one optional line under the logo (the desk's "House slide line"); '' = the logo alone. @param {unknown} house */
function drawHouseLine(house) {
  const { line } = R.sanitizeHouse(house);
  const el = $('house-line');
  if (el.textContent !== line) el.textContent = line;
  el.hidden = !line;
}

/* ── Showing the code (hidden until asked for) ── */

function reveal() {
  if (CONFIGURE) return;
  $('card').classList.remove('code-hidden');
  drawHouse();
  clearTimeout(revealTimer);
  revealTimer = setTimeout(hideCode, REVEAL_MS);
}

function hideCode() {
  clearTimeout(revealTimer);
  $('card').classList.add('code-hidden');
  drawHouse();
}

/* ── The room ── */

/**
 * Whether KVBC Awana says this computer's own PowerPoint can make slides (owner 2026-11-29,
 * KVBC Awana 11.10.0): then the room is opened with `localSlides: true` and a phone's
 * PowerPoint is made here first (the Worker rings `convert`, below). Any doubt: no.
 */
async function canMakeSlidesHere() {
  const host = window.awanaCastHost;
  if (!host || typeof host.slides !== 'function') return false;
  try {
    // An app that never answers must not keep the room shut: 3 s, then no.
    const said = await Promise.race([host.slides(), new Promise((r) => setTimeout(() => r(null), 3000))]);
    return said?.local === true;
  } catch { return false; }
}

async function openRoom() {
  // An app before 13 does not close the room when another screen is chosen for the TV, so with it every open
  // is a fresh room, as before: the next visitor must never get the last one's slides or code.
  const host = window.awanaCastHost;
  const mayResume = !host || typeof host.onClickerOff === 'function';
  const local = await canMakeSlidesHere();
  const r = await request('/v1/cast/open', { method: 'POST', body: { ...(mayResume ? { resume: true } : {}), ...(local ? { localSlides: true } : {}) } });
  if (r.status === 401) { refused(); return; }
  if (!r.ok || !r.body || !/^\d{6}$/.test(r.body.code || '')) {
    openRetryMs = Math.min(T.retryMaxMs, openRetryMs ? openRetryMs * 2 : T.openRetryMinMs);
    setTimeout(openRoom, openRetryMs);
    return;
  }
  openRetryMs = 0;
  code = r.body.code;
  drawCode();
  read();
}

/* ── Signed in by KVBC Awana (owner 2026-11-09) ──
   This page lives on cast.kvbchurch.org, and the lobby's sign-in (awanaSyncSession.v1 on
   awana.kvbchurch.org) does not cross origins. In KVBC Awana's Cast window a tiny bridge
   (printer/electron-app/static/display/cast-preload.cjs) hands over the computer's own
   sign-in: asked when this site's slot is empty, and once more after a 401 (the app may
   hold a newer one, after a passphrase change). It is kept in this site's own slot and
   read from there like any screen's. A plain browser has no bridge: the calm card. */

let hostAskedAfter401 = false;

/** The computer's sign-in from KVBC Awana, kept in this site's slot. @returns {Promise<boolean>} */
async function sessionFromHost() {
  const host = window.awanaCastHost;
  if (!host || typeof host.session !== 'function') return false;
  let s = '';
  try { s = String((await host.session()) || '').trim(); } catch { return false; }
  if (!SESSION_RE.test(s)) return false;
  try { localStorage.setItem(SESSION_KEY, s); } catch { return false; }
  return session() === s;
}

/** A 401: ask the app once for a newer sign-in (then start again with it), else the calm card. */
async function refused() {
  if (!hostAskedAfter401) {
    hostAskedAfter401 = true;
    const before = session();
    if (await sessionFromHost() && session() !== before) { location.reload(); return; }
  }
  signedOut();
}

function signedOut() {
  // Say exactly where: the app's sign-in is in its setup window, reached from the tray icon
  // (owner 2026-11-11: "there's no option to sign it in"). A plain browser has no app to sign in.
  if (window.awanaCastHost) calm('This computer needs to be signed in', 'Right-click the KVBC Awana icon by the clock, choose App, then “Set up this computer…”, and type the church passphrase. Then turn Cast off and on again.');
  else calm('Cast’s TV screen runs in the KVBC Awana app', 'Turn Cast on from the KVBC Awana icon on the lobby computer. This page does nothing in a plain browser.');
  closeLive();
}

async function read() {
  if (closed) return;
  const sentAt = Date.now();
  const r = await request('/v1/cast/screen');
  if (r.status === 401) { refused(); return; }
  if (!r.ok || !r.body) return;
  // The Worker's time: the offset from the tightest round trip of the last few reads.
  clockSync.add(sentAt, Date.now(), r.body.serverNow);
  skew = clockSync.offset();
  watch = r.body.watch === true;
  // The room was closed from elsewhere while this screen is up: open a new one.
  if (r.body.code === null && code) { code = null; drawCode(); openRoom(); return; }
  if (typeof r.body.code === 'string' && r.body.code !== code) { code = r.body.code; drawCode(); }
  drawHouseLine(r.body.house);
  // Nobody connected: the house slide's foot says to ask for the code (owner 2026-12-02).
  $('house-hint').hidden = r.body.presenter === true;
  // "Show Cast code" (tray) or "Display code" (a presenter): show it, once per ask, if recent.
  const asked = Number(r.body.revealAt) || 0;
  if (asked > revealSeen) {
    const fresh = revealSeen !== 0 || Date.now() + skew - asked < REVEAL_MS;
    revealSeen = asked;
    if (fresh) reveal();
  }
  apply(R.sanitizeStage(r.body.stage));
  let playing = false;
  try { playing = Boolean(media) && !media.paused(); } catch { /* not ready: not playing */ }
  noteUse(castInUse({ stage, presenter: r.body.presenter === true, revealAt: asked, now: Date.now() + skew, revealMs: REVEAL_MS, touchedAt: Number(r.body.touchedAt) || 0, playing }));
}

/* ── The pace of the backup read, and an hour unused (owner 2026-11-26) ── */

/** What the last read said (or a touch on the TV): in use or not. @param {boolean} now */
function noteUse(now) {
  inUse = now;
  if (now) { lastInUse = Date.now(); idleAsked = false; }
  scheduleBackup();
  checkIdle();
}

/** The next backup read, sooner if in use now (a later one already set is brought forward, never pushed back). */
function scheduleBackup() {
  if (closed || CONFIGURE) return;
  const ms = tvPollMs({ inUse, inUseMs: T.pollMs, idleMs: T.idlePollMs });
  const at = Date.now() + ms;
  if (backupTimer && backupAt <= at) return;
  clearTimeout(backupTimer);
  backupAt = at;
  backupTimer = setTimeout(backupTick, ms);
}

async function backupTick() {
  backupTimer = 0;
  if (session() && code) await read();
  checkIdle();
  scheduleBackup();
}

/** An hour unused: KVBC Awana turns Cast off (the tray's checkbox's way). A plain browser has no bridge: nothing. */
function checkIdle() {
  if (CONFIGURE || closed || idleAsked || inUse || Date.now() - lastInUse < T.idleOffMs) return;
  const host = window.awanaCastHost;
  if (!host || typeof host.idle !== 'function') return;
  idleAsked = true;
  try { Promise.resolve(host.idle()).catch(() => {}); } catch { /* an older app: nothing */ }
}

/* ── Black: pure black over whatever is up ── */

/**
 * The presenter's Black button (owner 2026-11-11). What is up stays under the black: a
 * playing video is paused (and stays paused after Show again, until Play), slides keep
 * their page, a shared screen stays connected. Facebook's plain player cannot be paused
 * from here, so its frame is parked (no sound under the black) and starts over when shown.
 * @param {boolean} on
 */
function setBlack(on) {
  if (on === black) return;
  black = on;
  if (on) hidePointer();
  fadeBlack(on);
  if (on && media) { try { media.pause(); } catch { /* the player is not ready */ } }
  blackSlideVideos(on);
  // A slide's sounds stop under Black (12.1); Show again starts the slide's own again.
  if (on) stopSounds();
  else if (slideUp && slideUp.stage && !slideUp.gone) playSlideSounds(slideUp);
  for (const f of layer.querySelectorAll('.fb-video')) {
    if (on && f.src) { f.dataset.src = f.src; f.removeAttribute('src'); }
    if (!on && f.dataset.src) { f.src = f.dataset.src; delete f.dataset.src; }
  }
}

/** The black itself, up or away in this long: soft, yet dark as good as at once. */
const BLACK_FADE_MS = 200;
/** @type {Animation | null} */
let blackFade = null;

/**
 * The black comes and goes with a short fade, from wherever a fade it interrupts had got to (a
 * quick double tap). At rest it is fully there or not at all: the element's own opacity is 1, and
 * the fade only plays over it. Instant with "reduce motion" on.
 * @param {boolean} on
 */
function fadeBlack(on) {
  const el = $('black');
  const from = el.hidden ? 0 : Number(getComputedStyle(el).opacity);
  if (blackFade) { const was = blackFade; blackFade = null; was.cancel(); }
  if (reducedMotion() || typeof el.animate !== 'function') { el.hidden = !on; return; }
  el.hidden = false;
  const run = el.animate([{ opacity: from }, { opacity: on ? 1 : 0 }], { duration: BLACK_FADE_MS, easing: 'linear', fill: on ? 'none' : 'forwards' });
  blackFade = run;
  const rest = () => {
    if (blackFade !== run) return;
    blackFade = null;
    el.hidden = !on;
    run.cancel();
  };
  run.finished.then(rest, () => {});
  setTimeout(rest, BLACK_FADE_MS + 150); // a window that draws nothing never finishes a fade
}

function apply(next) {
  stage = next;
  setBlack(next.black === true);
  const key = next.show ? `${next.show.button.id}@${next.show.at}` : '';
  if (key !== showKey) {
    showKey = key;
    busy = busy.then(() => change(next.show)).catch(() => {});
  } else if (next.show && next.show.button.kind === 'pdf' && next.show.page !== shownPage) {
    hidePointer();
    busy = busy.then(() => drawPdfPage(next.show.page)).catch(() => {});
  } else if (next.show && next.show.button.kind === 'scripture' && next.show.page !== shownPage) {
    drawScripturePage(next.show.button, next.show.page);
  } else if (next.show && next.show.button.kind === 'slide') {
    stepBuild(next.show.build || 0);
  } else if (next.show && next.show.button.kind === 'screen' && !rtc) {
    trySignal();
  }
  for (const c of next.cmds) {
    if (ran.has(c.id)) continue;
    ran.add(c.id);
    // A command from before this page loaded (a reload) is not run again.
    if (c.at - skew < loadedAt - 1000) continue;
    if (c.action === 'video') videoCmd(c.data);
  }
  report();
}

/* ── Changing what is up: a short fade through black ── */

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function change(show) {
  let prepared = null;
  if (show && (show.button.kind === 'image' || show.button.kind === 'pdf')) prepared = await fetchFile(show.button.file);
  if (show && show.button.kind === 'slide') prepared = await prepareSlide(show.button);
  if (show && showKey !== `${show.button.id}@${show.at}`) return; // replaced while fetching
  // A slide after a slide (12.1): the next one's transition, never through black.
  if (show && show.button.kind === 'slide' && prepared && prepared.slide && slideUp && slideUp.stage && slideUp.host && !slideUp.gone && !slideUp.failed && !layer.hidden && layer.classList.contains('is-in')) {
    await turnSlide(show, prepared);
    return;
  }
  // A picture after a picture (2026-12-22): straight from one to the next, never through black.
  if (show && show.button.kind === 'image' && prepared && !layer.hidden && layer.classList.contains('is-in') && layer.querySelector('.pic')) {
    await turnPicture(prepared);
    return;
  }
  if (!layer.hidden) { layer.classList.remove('is-in'); await wait(T.fadeMs); }
  clear();
  if (!show) {
    layer.hidden = true;
    drawHouse();
    $('card').classList.remove('is-away');
    report(true);
    return;
  }
  $('card').classList.add('is-away');
  hideCode();
  layer.hidden = false;
  drawHouse();
  const b = show.button;
  if (b.kind === 'video') playVideo(b);
  else if (b.kind === 'clip') playClip(b, show);
  else if (b.kind === 'facebook') playFacebook(b);
  else if (b.kind === 'text') drawText(b);
  else if (b.kind === 'timer') drawTimer(b);
  else if (b.kind === 'clock') drawClock();
  else if (b.kind === 'scripture') drawScripture(b, show.page);
  else if (b.kind === 'image') drawImage(prepared);
  else if (b.kind === 'pdf') await openPdf(prepared, show.page);
  else if (b.kind === 'slide' && !(await showSlide(show, prepared))) return; // gone: the house slide, already reported
  else if (b.kind === 'screen') { status('Connecting to the presenter’s screen…', b.title !== 'Shared screen' ? b.title : '', true); trySignal(); }
  void layer.offsetWidth;
  layer.classList.add('is-in');
  report(true);
}

/* ── The slides' pointer ── */

function hidePointer() {
  clearTimeout(pointerTimer);
  pointerTimer = 0;
  $('pointer').classList.remove('is-on');
}

/** A place from the doorbell: the dot over the slide that is up, or nothing. @param {any} raw */
function drawPointer(raw) {
  const p = R.sanitizePointer(raw);
  const shown = stage.show ? stage.show.button : null;
  // The area pointed at: a PDF's page, or a slide's stage as drawn (fitted, letterboxed).
  const area = layer.hidden ? null
    : shown && shown.kind === 'slide' ? (slideUp && slideUp.stage && !slideUp.gone ? slideUp.stage : null)
      : (pdf ? layer.querySelector('canvas:last-of-type') : null);
  if (!p || black || !shown || (shown.kind !== 'pdf' && shown.kind !== 'slide') || !R.isButtonId(raw.button) || raw.button !== shown.id || !area) { hidePointer(); return; }
  const r = area.getBoundingClientRect();
  const dot = $('pointer');
  // From hidden, it appears where it is (no glide across the slide from the last place).
  const jump = !dot.classList.contains('is-on');
  dot.classList.toggle('is-jump', jump);
  dot.style.transform = `translate(${r.left + p.x * r.width}px, ${r.top + p.y * r.height}px) translate(-50%, -50%)`;
  if (jump) void dot.offsetWidth;
  dot.classList.add('is-on');
  clearTimeout(pointerTimer);
  pointerTimer = setTimeout(hidePointer, p.on ? POINTER_QUIET_MS : POINTER_LINGER_MS);
}

function clear() {
  hidePointer();
  if (media) { try { media.destroy(); } catch { /* gone */ } }
  media = null;
  videoSeq += 1;
  videoFailed = false;
  if (rtc) { try { rtc.pc.close(); } catch { /* closed */ } }
  rtc = null;
  shareTries = 0;
  clearTimeout(signalTimer);
  cancelAnimationFrame(timerFrame);
  timerFrame = 0;
  clearTimeout(clockTimer);
  endSlide();
  stopSounds();
  for (const v of layer.querySelectorAll('video')) { v.srcObject = null; }
  for (const p of layer.querySelectorAll('.pic')) dropPicture(p);
  layer.replaceChildren();
  if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = ''; }
  pdf = null;
  shownPage = 0;
}

/** Words over the black; `working` = something is on its way (the breathing bar). */
function status(words, small, working) {
  layer.querySelector('.status')?.remove();
  const p = document.createElement('p');
  p.className = working ? 'status working' : 'status';
  p.textContent = words;
  if (small) { const s = document.createElement('small'); s.textContent = small; p.append(s); }
  layer.append(p);
}

async function fetchFile(file) {
  const r = await request(`/v1/cast/screen/files/${encodeURIComponent(file)}`, { raw: true, timeoutMs: 60000 });
  if (!r.ok) return null;
  try { return await r.res.blob(); } catch { return null; }
}

/* ── Text: a light page or white on dark, as big as fits ── */

function drawText(b) {
  const box = document.createElement('div');
  box.className = `text text--${b.look === 'board' ? 'board' : 'page'}`;
  if (b.heading) {
    const h = document.createElement('p');
    h.className = 'heading';
    h.textContent = b.heading;
    box.append(h);
  }
  const words = document.createElement('p');
  words.className = 'words';
  words.textContent = b.text;
  box.append(words);
  layer.append(box);
  fitText();
}

function fitText() {
  const el = layer.querySelector('.text .words');
  if (!el) return;
  // Judged on the page box (the words never shrink): a line's ink may reach a pixel
  // or two past its own box, so the words' own scrollHeight always says "too big".
  const box = el.parentElement;
  let lo = 2;
  let hi = 8; // restraint: a short line never shouts
  for (let i = 0; i < 14; i += 1) {
    const mid = (lo + hi) / 2;
    el.style.setProperty('--words-size', String(mid));
    if (box.scrollHeight <= box.clientHeight + 2 && el.scrollWidth <= el.clientWidth + 1) lo = mid; else hi = mid;
  }
  el.style.setProperty('--words-size', String(lo));
}

/* ── Scripture: one page at a time, the reference above ── */

function drawScripture(b, page) {
  const box = document.createElement('div');
  box.className = 'verse';
  const ref = document.createElement('p');
  ref.className = 'verse-ref';
  ref.textContent = b.label;
  const foot = document.createElement('div');
  foot.className = 'verse-foot';
  const logo = document.createElement('img');
  logo.className = 'verse-logo';
  logo.src = '../church/kvbc-logo.png';
  logo.alt = '';
  const count = document.createElement('p');
  count.className = 'verse-page';
  foot.append(logo, count);
  box.append(ref, foot);
  layer.append(box);
  fitVerses(b);
  // Measured in a stand-in font (the first use of Almarai): once more in the real one.
  if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => { if (layer.contains(box)) fitVerses(b); });
  drawScripturePage(b, page);
}

/** One page's words, numbers small. @param {{ n?: string, t?: string }[]} runs */
function verseWords(runs) {
  const words = document.createElement('p');
  words.className = 'verse-words';
  // One inline run inside the words' box: the box is the room (its track), the run what fills it.
  const run = document.createElement('span');
  run.append(...runs.map((r) => {
    if (r.n) { const s = document.createElement('sup'); s.className = 'vn'; s.textContent = r.n; return s; }
    return document.createTextNode(`${r.t} `);
  }));
  words.append(run);
  return words;
}

const VERSE_TURN_MS = 280;

/** The page asked for. A step cross-fades the words alone: the reference, the logo and the page stay still. */
function drawScripturePage(b, page) {
  const box = layer.querySelector('.verse');
  if (!box) return;
  const n = Math.min(Math.max(1, page || 1), b.pages.length);
  shownPage = n;
  // A quick second step: the words already on their way out go, the ones coming in are whole.
  for (const gone of box.querySelectorAll('.verse-words.is-old')) gone.remove();
  const old = box.querySelector('.verse-words');
  const words = verseWords(R.scriptureRuns(b.pages[n - 1]));
  if (old) old.before(words); else box.querySelector('.verse-ref').after(words);
  // The ESV names esv.org wherever its text shows (Crossway, https://api.esv.org/#copyright).
  box.querySelector('.verse-page').textContent = [b.pages.length > 1 ? `${n} of ${b.pages.length}` : '', b.version === 'ESV' ? 'esv.org' : ''].filter(Boolean).join(' · ');
  if (old) {
    old.classList.add('is-old');
    old.setAttribute('aria-hidden', 'true');
    if (reducedMotion() || typeof old.animate !== 'function') old.remove();
    else {
      for (const a of old.getAnimations()) a.cancel();
      const o = { duration: VERSE_TURN_MS, easing: 'ease-in-out' };
      words.animate([{ opacity: 0 }, { opacity: 1 }], o);
      const gone = () => old.remove();
      old.animate([{ opacity: 1 }, { opacity: 0 }], { ...o, fill: 'forwards' }).finished.then(gone, gone);
    }
  }
  report();
}

/**
 * One size for the whole passage (2026-12-22): the largest at which its fullest page fits the
 * words' box (the page's middle track), so the letters never change size as the pages turn.
 */
function fitVerses(b) {
  const box = layer.querySelector('.verse');
  if (!box) return;
  let size = 6.6; // a single short verse reads big, never shouts
  for (const page of b.pages) {
    const el = verseWords(R.scriptureRuns(page));
    el.classList.add('is-probe');
    box.append(el);
    const fits = (s) => {
      el.style.setProperty('--verse-size', String(s));
      return el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1;
    };
    if (!fits(size)) {
      let lo = 1.9; // fuller screens (2026-11-29): a long page reads smaller rather than splitting sooner
      let hi = size;
      for (let i = 0; i < 14; i += 1) {
        const mid = (lo + hi) / 2;
        if (fits(mid)) lo = mid; else hi = mid;
      }
      size = lo;
    }
    el.remove();
  }
  box.style.setProperty('--verse-size', String(size));
}

/* ── A countdown and the clock ── */

/** The cream face both share: an optional title, the big figures, a small line, the logo at the foot. */
function face(kind, title) {
  const box = document.createElement('div');
  box.className = `face face--${kind}`;
  const mid = document.createElement('div');
  mid.className = 'face-mid';
  if (title) {
    const t = document.createElement('p');
    t.className = 'face-title';
    t.textContent = title;
    mid.append(t);
  }
  const figures = document.createElement('p');
  figures.className = 'face-figures';
  mid.append(figures);
  const logo = document.createElement('img');
  logo.className = 'face-logo';
  logo.src = '../church/kvbc-logo.png';
  logo.alt = '';
  box.append(mid, logo);
  layer.append(box);
  return { mid, figures };
}

/** The figures, one fixed cell a character (the colon a narrow one), so nothing shifts as they change. */
function setFigures(el, text, ampm) {
  const cells = [...text].map((ch) => {
    const s = document.createElement('span');
    if (ch === ':') s.className = 'sep';
    s.textContent = ch;
    return s;
  });
  if (ampm) {
    const s = document.createElement('span');
    s.className = 'ampm';
    s.textContent = ampm;
    cells.push(s);
  }
  el.replaceChildren(...cells);
  el.setAttribute('aria-label', ampm ? `${text} ${ampm}` : text);
}

/**
 * A countdown to the Worker's `endsAt`: m:ss, counted each frame on this computer's clock
 * plus the offset to the Worker's, redrawn only when the second changes. At 0:00 it
 * holds (no sound, no flashing) and the frames stop.
 */
function drawTimer(b) {
  const { figures } = face('timer', b.title);
  let shown = '';
  const tick = () => {
    const left = timerLeft(b.endsAt, Date.now() + skew);
    const text = minSec(left);
    if (text !== shown) { shown = text; setFigures(figures, text); }
    timerFrame = left > 0 ? requestAnimationFrame(tick) : 0;
  };
  tick();
}

/** The time of day: this computer's own local time, redrawn as each minute turns. */
function drawClock() {
  const { mid, figures } = face('clock', '');
  const date = document.createElement('p');
  date.className = 'face-date';
  mid.append(date);
  const tick = () => {
    const now = new Date();
    const w = clockWords(now);
    setFigures(figures, w.time, w.ampm);
    if (date.textContent !== w.date) date.textContent = w.date;
    clockTimer = setTimeout(tick, 60000 - (now.getTime() % 60000) + 40);
  };
  tick();
}

/* ── A picture ── */

function drawImage(blob) {
  if (!blob) { status('The picture could not be loaded.'); return; }
  layer.append(pictureBox(blob));
}

/** One picture, fitted on black: the black is its own, so a tall one covers a wide one's sides. */
function pictureBox(blob) {
  const box = document.createElement('div');
  box.className = 'pic';
  const img = document.createElement('img');
  img.alt = '';
  img.src = URL.createObjectURL(blob);
  box.append(img);
  return box;
}

function dropPicture(box) {
  const img = box.querySelector('img');
  if (img) URL.revokeObjectURL(img.src);
  box.remove();
}

const PICTURE_TURN = { kind: 'fade', ms: 400 }; // the slides' own standard change

/** From the picture up to the next: decoded out of sight, faded in on top, then the old one goes. */
async function turnPicture(blob) {
  const key = showKey;
  const olds = [...layer.querySelectorAll('.pic')];
  const box = pictureBox(blob);
  box.classList.add('is-next');
  try { await box.querySelector('img').decode(); } catch { /* it shows what it can */ }
  if (showKey !== key) { dropPicture(box); return; }
  layer.append(box);
  report(true);
  // Not waited for: a quick Next goes up over this one instead of queueing behind it.
  playTransition(olds[olds.length - 1], box, PICTURE_TURN, { reduced: black || reducedMotion() }).then(() => olds.forEach(dropPicture));
}

/* ── A PDF, one page at a time, fitted to the screen ── */

async function pdfLib() {
  if (window.castPdfLib) return window.castPdfLib;
  if (window.pdfjsLib) return window.pdfjsLib;
  await new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = `${PDFJS}pdf.min.js`;
    s.integrity = PDFJS_SRI;
    s.crossOrigin = 'anonymous';
    s.onload = ok;
    s.onerror = no;
    document.head.append(s);
  });
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = await pdfWorkerUrl();
  return window.pdfjsLib;
}

async function openPdf(blob, page) {
  if (!blob) { status('The slides could not be loaded.'); return; }
  try {
    const lib = await pdfLib();
    const doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
    pdf = { doc, pages: doc.numPages };
    await drawPdfPage(page);
  } catch { status('The slides could not be opened.'); }
}

async function drawPdfPage(page) {
  if (!pdf) return;
  // A range of a deck (owner 2026-11-29: a deck split in the line-up) shows only its own
  // slides; the Worker already opens it at its first. The report below still says the
  // deck's own page and count, which the Worker holds the page press to.
  const { first, last } = R.slideBounds(stage && stage.show ? stage.show.button : null, pdf.pages);
  const n = Math.min(Math.max(first, page), last);
  const p = await pdf.doc.getPage(n);
  const ratio = window.devicePixelRatio || 1;
  const v1 = p.getViewport({ scale: 1 });
  const fit = Math.min(window.innerWidth / v1.width, window.innerHeight / v1.height);
  const viewport = p.getViewport({ scale: fit * ratio });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  canvas.style.width = `${Math.floor(v1.width * fit)}px`;
  canvas.style.height = `${Math.floor(v1.height * fit)}px`;
  await p.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
  if (!pdf) return;
  // The next page fades in OVER the last one, which goes once it is covered.
  const olds = [...layer.querySelectorAll('canvas')];
  if (olds.length) {
    canvas.classList.add('is-next');
    layer.append(canvas);
    const covered = () => { for (const o of olds) o.remove(); };
    const fades = typeof canvas.getAnimations === 'function' ? canvas.getAnimations() : [];
    // Gone when the fade really ends (at once with none, "reduce motion"), never on a guess.
    if (fades.length) Promise.allSettled(fades.map((a) => a.finished)).then(covered);
    else covered();
  } else layer.append(canvas);
  shownPage = n;
  report();
}

/* ── YouTube ── */

/** YouTube's script on its way, or null (not asked for yet, or it failed: the next video asks again). */
let ytLoading = null;

/** YouTube's player code. Rejects when the script cannot be fetched. */
function ytApi() {
  if (window.castYouTube) return Promise.resolve(window.castYouTube);
  if (window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if (!ytLoading) {
    ytLoading = new Promise((ok, no) => {
      window.onYouTubeIframeAPIReady = () => ok(window.YT);
      const s = document.createElement('script');
      s.src = YT_API;
      s.onerror = () => { ytForget(); no(new Error('YouTube')); };
      document.head.append(s);
    });
  }
  return ytLoading;
}

/** A script that failed or never answered: put away, so the next video loads it afresh. */
function ytForget() {
  if (window.YT && window.YT.Player) return;
  ytLoading = null;
  document.querySelector(`script[src="${YT_API}"]`)?.remove();
  window.YT = undefined; // half loaded, it would tell a second script there is nothing to do
}

/**
 * A YouTube video. "Loading the video…" until it plays; a script that will not load, a video
 * YouTube refuses (taken down, or not allowed on other sites) or nothing at all within
 * T.videoWaitMs says "This video could not be played." (the report carries it to the phone).
 * The wait does not run under Black. Once YouTube's player is there, our words cover it for
 * T.videoCoverMs at most: after that an advert or a slow start is YouTube's own to show, and
 * is never taken for a failure.
 */
async function playVideo(b) {
  const mine = videoSeq;
  const host = document.createElement('div');
  layer.append(host);
  status('Loading the video…', b.title && b.title !== 'YouTube video' ? b.title : '', true);
  layer.querySelector('.status').classList.add('is-cover');
  let player = null;
  let ready = false;
  let settled = false;
  let waited = 0;
  const step = 250;
  const timer = setInterval(() => {
    if (mine !== videoSeq) { clearInterval(timer); return; }
    if (black) return;
    waited += step;
    if (!ready && waited >= T.videoWaitMs) failed();
    else if (ready && waited >= T.videoCoverMs) begun();
  }, step);
  /** It plays (or YouTube has something of its own to show): our words go. */
  function begun() {
    clearInterval(timer);
    if (settled || mine !== videoSeq) return;
    settled = true;
    layer.querySelector('.status')?.remove();
  }
  function failed() {
    clearInterval(timer);
    if (mine !== videoSeq || videoFailed) return;
    settled = true;
    videoFailed = true;
    media = null;
    ytForget();
    if (player) { try { player.destroy(); } catch { /* gone */ } }
    layer.replaceChildren();
    status(VIDEO_FAILED_WORDS);
    report(true);
  }
  let YT;
  try { YT = await ytApi(); } catch { failed(); return; }
  if (!layer.contains(host)) return;
  player = new YT.Player(host, {
    host: 'https://www.youtube-nocookie.com',
    videoId: b.youtube,
    width: '100%',
    height: '100%',
    playerVars: { autoplay: 1, controls: 0, rel: 0, modestbranding: 1, playsinline: 1, iv_load_policy: 3, fs: 0, disablekb: 1, start: b.start || 0, origin: location.origin },
    events: {
      onReady: (e) => {
        if (!layer.contains(e.target.getIframe())) return;
        media = {
          play: () => player.playVideo(), pause: () => player.pauseVideo(), paused: () => player.getPlayerState() !== 1,
          seekBy: (by) => player.seekTo(Math.max(0, player.getCurrentTime() + by), true),
          mute: () => player.mute(), unmute: () => player.unMute(), muted: () => player.isMuted(),
          volume: () => player.getVolume(), setVolume: (v) => player.setVolume(v),
          t: () => player.getCurrentTime(), d: () => player.getDuration(), destroy: () => player.destroy(),
        };
        // Under the black a video waits, paused, until it is shown again and Play is pressed.
        try { e.target.unMute(); if (black) e.target.pauseVideo(); else e.target.playVideo(); } catch { /* blocked */ }
        ready = true;
        waited = 0;
        if (black) begun();
        report();
      },
      onError: failed,
      // Ended: black at once (never YouTube's end screen), then the TV takes it down itself
      // (POST /v1/cast/screen/back) and the code comes back, like the classroom's video.
      onStateChange: (e) => {
        if (e.data === 1) begun();
        if (e.data === 0) ended();
        report();
      },
    },
  });
}

/** A video ended: black at once (never an end screen), then the TV takes it down and the code comes back. */
function ended() {
  for (const el of layer.querySelectorAll('iframe, video, .fb-video')) el.style.visibility = 'hidden';
  request('/v1/cast/screen/back', { method: 'POST', body: {} }).catch(() => {});
}

/* ── An uploaded video (a clip) ── */

async function playClip(b, show) {
  status('Loading the video…', b.title && b.title !== 'Video' ? b.title : '', true);
  const blob = await fetchFile(b.file);
  if (showKey !== `${show.button.id}@${show.at}`) return;
  if (!blob) { status('The video could not be loaded.', 'Try putting it up again.'); return; }
  layer.querySelector('.status')?.remove();
  blobUrl = URL.createObjectURL(blob);
  const v = document.createElement('video');
  v.src = blobUrl;
  v.playsInline = true;
  v.autoplay = !black;
  v.addEventListener('ended', ended);
  for (const ev of ['play', 'pause', 'volumechange']) v.addEventListener(ev, () => report());
  layer.append(v);
  media = {
    play: () => v.play().catch(() => {}), pause: () => v.pause(), paused: () => v.paused,
    seekBy: (by) => { v.currentTime = Math.min(Math.max(0, v.currentTime + by), v.duration || 0); },
    mute: () => { v.muted = true; }, unmute: () => { v.muted = false; }, muted: () => v.muted,
    volume: () => Math.round(v.volume * 100), setVolume: (x) => { v.volume = x / 100; },
    t: () => v.currentTime, d: () => (Number.isFinite(v.duration) ? v.duration : 0),
    destroy: () => { v.pause(); v.removeAttribute('src'); v.load(); },
  };
  // Sound on when the browser allows it (KVBC Awana does); else the picture, muted.
  v.muted = false;
  if (!black) v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
  report(true);
}

/* ── A public Facebook video, in Facebook's own plain player frame ── */
// Security (2026-11-09): never Facebook's JavaScript SDK on this page. Any script here can
// read the session in localStorage, so the video plays in Facebook's iframe player
// (facebook.com/plugins/video.php), a cross-origin frame that cannot reach this page.
// The plain player cannot tell us when the video ends and an item carries no length, so a
// Facebook video stays up until the presenter presses Back (or puts something else up);
// the video presses (pause, seek, sound) do nothing on it.

/** Facebook's iframe player for an already validated video link, or ''. @param {string} href */
export function facebookPlayerUrl(href, width, height) {
  const clean = R.facebookVideoFrom(href);
  if (!clean) return '';
  const q = new URLSearchParams({
    href: clean, show_text: 'false', autoplay: 'true', mute: '0', allowfullscreen: 'false',
    width: String(Math.max(1, Math.round(width))), height: String(Math.max(1, Math.round(height))),
  });
  return `https://www.facebook.com/plugins/video.php?${q}`;
}

function playFacebook(b) {
  // The biggest 16:9 box the screen holds.
  const w = Math.min(window.innerWidth, window.innerHeight * (16 / 9));
  const h = w * (9 / 16);
  const src = facebookPlayerUrl(b.href, w, h);
  if (!src) { status('Facebook would not play that video.', 'Only public videos can be shown.'); return; }
  const box = document.createElement('div');
  box.className = 'fb-box';
  const frame = document.createElement('iframe');
  frame.className = 'fb-video';
  frame.title = b.title || 'Facebook video';
  // Its own (facebook.com) origin for its scripts and cookies, nothing more: no top
  // navigation, no popups, no forms.
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
  frame.allow = 'autoplay; encrypted-media; picture-in-picture';
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  frame.width = String(Math.round(w));
  frame.height = String(Math.round(h));
  frame.style.width = `${Math.round(w)}px`;
  frame.style.height = `${Math.round(h)}px`;
  if (black) frame.dataset.src = src; else frame.src = src;
  box.append(frame);
  layer.append(box);
  report(true);
}

/* ── A Cast slide (KVBC Awana 12): drawn natively by the one renderer ── */

/** The deck read (from memory unless it changed) and the slide's pictures on their way, before the fade. */
async function prepareSlide(b) {
  const got = await decks.load(b.deck, false);
  const slide = got.deck ? findSlide(got.deck, b.slide) : null;
  if (slide) await Promise.race([Promise.allSettled(slidePictures(slide).map((id) => decks.assetUrl(id))), wait(SLIDE_PICTURES_MS)]);
  return { got, slide };
}

/**
 * The slide item that just went up: drawn, or a note while its deck will not load (tried
 * again), or the house slide when it is gone. False = gone (the house slide is up).
 */
async function showSlide(show, prepared) {
  const up = newSlideUp(show);
  slideUp = up;
  const { got, slide } = prepared || { got: { failed: true }, slide: null };
  if (got.failed) { slideFailed(up); return true; }
  if (!slide) { slideGone(up); return false; }
  await drawSlideFresh(up, slide);
  return true;
}

/** The record of a slide going up (slideUp). @param {any} show */
function newSlideUp(show) {
  return {
    key: `${show.button.id}@${show.at}`, item: show.button, at: show.at, page: show.page,
    build: show.build || 0, section: show.section || '',
    host: null, stage: null, slide: null, json: '', rev: 0, players: new Map(),
    gone: false, failed: false, liveTimer: 0, retryTimer: 0, retryMs: 0,
  };
}

/**
 * From the slide up to the next one (12.1): the next is drawn ON TOP of the one up, out of
 * sight until its pictures are in, then its transition plays and the old drawing goes. The
 * old slide's videos and timers stop just before; its sounds follow the sound rule
 * (playSlideSounds). Under Black, or with "reduce motion" on, the change is instant.
 * @param {any} show @param {{ slide: any }} prepared
 */
async function turnSlide(show, prepared) {
  const old = slideUp;
  const oldHost = old.host;
  hidePointer();
  const up = newSlideUp(show);
  slideUp = up;
  const slide = prepared.slide;
  const built = buildSlideStage(up, slide, false);
  const host = document.createElement('div');
  host.className = 'slide-host no-settle';
  host.style.visibility = 'hidden';
  host.append(built.stage);
  layer.append(host);
  fitStage(built.stage, host);
  await picturesReady(built.stage, built.reads, 2500);
  await settleSlide(built.stage);
  stopSlideParts(old);
  if (slideUp !== up) { host.remove(); return; }
  applyBuild(built.stage, up.build);
  host.style.visibility = '';
  up.host = host;
  up.stage = built.stage;
  up.slide = slide;
  up.json = JSON.stringify(slide);
  up.rev = deckRev(up);
  decks.pin(slidePictures(slide));
  for (const p of built.pending) startSlideVideo(up, p.box, p.item);
  slideTick(up);
  playSlideSounds(up);
  report(true);
  await playTransition(oldHost, host, slideTransition(slide), { reduced: black || reducedMotion() });
  for (const h of [...layer.querySelectorAll('.slide-host')]) if (h !== host && h !== (slideUp && slideUp.host)) h.remove();
}

/** A build press (12.1): the slide up shows `n` steps; a step forward plays its effect. @param {number} n */
function stepBuild(n) {
  const up = slideUp;
  if (!up || up.key !== showKey || up.build === n) return;
  up.build = n;
  if (up.stage) applyBuild(up.stage, n, { animate: !black, reduced: reducedMotion() });
}

/* ── A slide's sounds (12.1): <audio> players outside the layer ── */

let soundSeq = 0;
/** @type {Map<string, { item: any, section: string, deck: string, from: string, el: HTMLAudioElement | null, url: string, dead: boolean }>} */
const sounds = new Map();

function soundHost() {
  let box = document.getElementById('sounds');
  if (!box) {
    box = document.createElement('div');
    box.id = 'sounds';
    box.hidden = true;
    document.body.append(box);
  }
  return box;
}

/**
 * The slide that just went up decides what plays: a sound already playing carries on when
 * this slide holds the same file (its settings now this slide's), or when it is marked `keep`
 * and this slide is of the same plan section (none: the same deck) with no sound of its own;
 * every other one stops. This slide's own sounds not carried on start. Under Black: none.
 * @param {any} up
 */
function playSlideSounds(up) {
  if (!up.slide) return;
  if (black) { stopSounds(); return; }
  const items = up.slide.items.filter((/** @type {any} */ i) => i.kind === 'audio');
  const deck = up.item.deck;
  const adopted = new Set();
  for (const [key, snd] of [...sounds]) {
    const same = items.find((/** @type {any} */ i) => i.asset === snd.item.asset && !adopted.has(i.id));
    const inside = up.section ? snd.section === up.section : !snd.section && snd.deck === deck;
    if (same) {
      adopted.add(same.id);
      Object.assign(snd, { item: same, section: up.section, deck, from: up.slide.id });
      tuneSound(snd);
    } else if (snd.item.keep && !items.length && inside && snd.from !== up.slide.id) {
      Object.assign(snd, { section: up.section, deck });
    } else stopSound(key);
  }
  for (const it of items) if (!adopted.has(it.id)) startSound(it, up);
}

/**
 * The slide up was edited (a save rang): its own sounds follow the slide (a removed one
 * stops, a new one starts, a changed volume or loop applies); music carried in from an
 * earlier slide plays on. @param {any} up
 */
function editSlideSounds(up) {
  if (!up.slide || black) return;
  const items = up.slide.items.filter((/** @type {any} */ i) => i.kind === 'audio');
  const adopted = new Set();
  for (const [key, snd] of [...sounds]) {
    if (snd.from !== up.slide.id) continue;
    const same = items.find((/** @type {any} */ i) => i.asset === snd.item.asset && !adopted.has(i.id));
    if (same) { adopted.add(same.id); snd.item = same; tuneSound(snd); } else stopSound(key);
  }
  for (const it of items) if (!adopted.has(it.id)) startSound(it, up);
}

/** @param {{ item: any, el: HTMLAudioElement | null }} snd */
function tuneSound(snd) {
  if (!snd.el) return;
  snd.el.loop = snd.item.loop === true;
  snd.el.volume = (snd.item.volume ?? 100) / 100;
}

/** @param {any} item @param {any} up */
async function startSound(item, up) {
  soundSeq += 1;
  const key = `snd${soundSeq}`;
  const snd = { item, section: up.section, deck: up.item.deck, from: up.slide.id, el: /** @type {HTMLAudioElement | null} */ (null), url: '', dead: false };
  sounds.set(key, snd);
  const r = await request(`/v1/cast/screen/slides/assets/${encodeURIComponent(item.asset)}`, { raw: true, timeoutMs: 120000 });
  let blob = null;
  if (r.ok) { try { blob = await r.res.blob(); } catch { blob = null; } }
  if (snd.dead || !blob) { sounds.delete(key); return; }
  snd.url = URL.createObjectURL(blob);
  const a = document.createElement('audio');
  a.preload = 'auto';
  a.dataset.item = item.id;
  a.dataset.asset = item.asset;
  snd.el = a;
  tuneSound(snd);
  a.src = snd.url;
  soundHost().append(a);
  a.play().catch(() => {});
}

/** @param {string} key */
function stopSound(key) {
  const snd = sounds.get(key);
  sounds.delete(key);
  if (!snd) return;
  snd.dead = true;
  if (snd.el) {
    try { snd.el.pause(); snd.el.removeAttribute('src'); snd.el.load(); } catch { /* gone */ }
    snd.el.remove();
  }
  if (snd.url) URL.revokeObjectURL(snd.url);
}

function stopSounds() {
  for (const key of [...sounds.keys()]) stopSound(key);
}

/** Countdowns run from the moment the slide went up (the Worker's clock); each tick asks for now. */
function slideLive(up) {
  const live = {};
  for (const it of up.slide ? up.slide.items : []) if (it.kind === 'countdown') live[it.id] = { endsAt: up.at + it.seconds * 1000 };
  return { now: () => Date.now(), skew, live };
}

/**
 * One stage of the slide, the TV's way: 'tv' mode, pictures through the cache (each read
 * remembered so the swap can wait for it), videos noted to be started once the stage is in
 * its place (a YouTube frame moved after it starts would load again). With `keep`, a video
 * whose settings are those of a player already up is only marked: patchStage keeps its box.
 */
function buildSlideStage(up, slide, keep) {
  const reads = [];
  const pending = [];
  const opts = {
    ...slideLive({ ...up, slide }),
    mode: 'tv',
    scripturePage: up.page,
    build: up.build,
    autoFit: false,
    assetUrl: (id) => { const p = decks.assetUrl(id); reads.push(p); return p; },
    media: {
      mount: (box, item) => {
        const player = keep ? up.players.get(item.id) : null;
        if (player && player.key === videoKey(item)) { box.dataset.keep = item.id; return; }
        // The video's own picture under its player (YouTube's still): what shows while it
        // starts, and after it ends on 'stay'.
        if (item.youtube) {
          const img = document.createElement('img');
          img.className = 'cs-img';
          img.alt = '';
          img.style.objectFit = 'cover';
          img.addEventListener('error', () => { img.style.visibility = 'hidden'; });
          img.src = `https://i.ytimg.com/vi/${item.youtube}/hqdefault.jpg`;
          box.append(img);
        }
        pending.push({ box, item });
      },
    },
  };
  return { stage: renderSlide(slide, opts), reads, pending };
}

/** The slide drawn afresh into the layer (first time, or back from gone / a failed read), then faded in. */
async function drawSlideFresh(up, slide) {
  const built = buildSlideStage(up, slide, false);
  const host = document.createElement('div');
  host.className = 'slide-host';
  host.append(built.stage);
  if (up.gone || up.failed) {
    layer.classList.remove('is-in');
    layer.querySelector('.status')?.remove();
    $('card').classList.add('is-away');
    hideCode();
  }
  layer.hidden = false;
  drawHouse();
  layer.append(host);
  fitStage(built.stage, host);
  await picturesReady(built.stage, built.reads, 2500);
  await settleSlide(built.stage);
  if (slideUp !== up) { host.remove(); return; }
  applyBuild(built.stage, up.build);
  for (const old of [...layer.querySelectorAll('.slide-host')]) if (old !== host) old.remove();
  up.gone = false;
  up.failed = false;
  up.host = host;
  up.stage = built.stage;
  up.slide = slide;
  up.json = JSON.stringify(slide);
  up.rev = deckRev(up);
  decks.pin(slidePictures(slide));
  for (const p of built.pending) startSlideVideo(up, p.box, p.item);
  slideTick(up);
  playSlideSounds(up);
  if (!layer.classList.contains('is-in')) { void layer.offsetWidth; layer.classList.add('is-in'); }
}

/**
 * The slide changed at the desk (a save rang): the new drawing built out of sight with its
 * pictures loaded and its words fitted, then swapped into the stage on the screen in one
 * step. Nothing fades and nothing goes blank; an unchanged video plays on.
 */
async function redrawSlide(up, slide) {
  const json = JSON.stringify(slide);
  if (json === up.json) { up.rev = deckRev(up); report(); return; }
  let built = buildSlideStage(up, slide, true);
  const holder = document.createElement('div');
  holder.className = 'slide-holder';
  holder.append(built.stage);
  layer.append(holder);
  await picturesReady(built.stage, built.reads, 2500);
  await settleSlide(built.stage);
  if (slideUp !== up || !up.stage) { holder.remove(); return; }
  const keep = new Map();
  for (const box of built.stage.querySelectorAll(':scope > [data-keep]')) {
    const id = /** @type {HTMLElement} */ (box).dataset.keep;
    keep.set(id, up.players.get(id).box);
  }
  if (patchStage(up.stage, built.stage, keep)) {
    // The videos that went (or changed) stop; the ones kept play on.
    for (const [id, player] of [...up.players]) if (!keep.has(id)) { stopSlideVideo(player); up.players.delete(id); }
    for (const box of up.stage.querySelectorAll('[data-keep]')) delete /** @type {HTMLElement} */ (box).dataset.keep;
  } else {
    // The kept videos changed order (a rare edit): a fresh stage, swapped in whole.
    built = buildSlideStage(up, slide, false);
    holder.replaceChildren(built.stage);
    await picturesReady(built.stage, built.reads, 2500);
    await settleSlide(built.stage);
    if (slideUp !== up || !up.host || !up.stage) { holder.remove(); return; }
    for (const player of up.players.values()) stopSlideVideo(player);
    up.players.clear();
    up.host.append(built.stage);
    fitStage(built.stage, up.host);
    up.stage.remove();
    up.stage = built.stage;
  }
  holder.remove();
  applyBuild(up.stage, up.build);
  up.slide = slide;
  up.json = json;
  up.rev = deckRev(up);
  decks.pin(slidePictures(slide));
  for (const p of built.pending) startSlideVideo(up, p.box, p.item);
  slideTick(up);
  editSlideSounds(up);
  report();
}

/** The rev of the deck the slide up was drawn from (what the report names). */
function deckRev(up) {
  const kept = decks.peek(up.item.deck);
  return kept ? kept.rev : 0;
}

/** The deck or the slide is gone (deleted): the house slide, as with nothing up. */
function slideGone(up) {
  stopSlideParts(up);
  stopSounds();
  up.gone = true;
  up.failed = false;
  layer.classList.remove('is-in');
  layer.replaceChildren();
  layer.hidden = true;
  drawHouse();
  $('card').classList.remove('is-away');
  hideCode();
  hidePointer();
  report(true);
}

/** The deck would not load (no answer): say so, and try again (3 s, doubling to a minute). */
function slideFailed(up) {
  up.failed = true;
  status('The slide could not be loaded.', 'Trying again…', true);
  scheduleSlideRetry(up);
}

function scheduleSlideRetry(up) {
  clearTimeout(up.retryTimer);
  up.retryMs = Math.min(60000, up.retryMs ? up.retryMs * 2 : 3000);
  up.retryTimer = setTimeout(() => { if (slideUp === up) queueSlideRefresh(); }, up.retryMs);
}

/** Read the deck that is up again and bring the screen to it (one at a time: a burst of rings makes one more read at most). */
function queueSlideRefresh() {
  if (slideQueued) return;
  slideQueued = true;
  busy = busy.then(async () => {
    slideQueued = false;
    await refreshSlide();
  }).catch(() => {});
}

async function refreshSlide() {
  const up = slideUp;
  if (!up) return;
  clearTimeout(up.retryTimer);
  const got = await decks.load(up.item.deck, true);
  if (slideUp !== up) return;
  // No answer: what is drawn stays (a slide not drawn yet tries again).
  if (got.failed) { if (up.failed) scheduleSlideRetry(up); return; }
  const slide = got.deck ? findSlide(got.deck, up.item.slide) : null;
  if (!slide) { if (!up.gone) slideGone(up); return; }
  if (up.gone || up.failed || !up.stage) { await drawSlideFresh(up, slide); report(true); return; }
  await redrawSlide(up, slide);
}

/** A deck ring (worker/src/slides.js): the deck up is read again; any other is forgotten until it is next shown. */
function onDeckRing({ deck, rev, deleted }) {
  // Up = drawn, or on the stage and still being drawn (its refresh waits its turn behind it).
  const shown = stage.show ? stage.show.button : null;
  const upHere = (slideUp && slideUp.item.deck === deck) || (shown && shown.kind === 'slide' && shown.deck === deck);
  if (deleted) {
    decks.forget(deck);
    if (upHere) busy = busy.then(() => { if (slideUp && slideUp.item.deck === deck && !slideUp.gone) slideGone(slideUp); }).catch(() => {});
    return;
  }
  const kept = decks.peek(deck);
  // upHere can be true while slideUp is still null (a slide on the stage, not yet drawn):
  // then there is no drawn slide to be gone or failed (CAST-BUG-01).
  if (kept && kept.rev >= rev && !(upHere && (slideUp?.gone || slideUp?.failed))) return;
  if (upHere) queueSlideRefresh();
  else decks.forget(deck);
}

/** Countdowns and clocks: brought up to the time, again just after the next change. */
function slideTick(up) {
  clearTimeout(up.liveTimer);
  up.liveTimer = 0;
  if (slideUp !== up || !up.stage || !up.slide) return;
  const next = updateLive(up.stage, up.slide, slideLive(up));
  if (Number.isFinite(next)) up.liveTimer = setTimeout(() => slideTick(up), Math.min(Math.max(next + 20, 50), 60000));
}

/** Everything the slide runs (players, timers) stopped; its drawing stays for the caller to remove. */
function stopSlideParts(up) {
  clearTimeout(up.liveTimer);
  clearTimeout(up.retryTimer);
  up.liveTimer = 0;
  up.retryTimer = 0;
  for (const player of up.players.values()) stopSlideVideo(player);
  up.players.clear();
  up.stage = null;
  up.host = null;
}

/** The slide taken down (clear(): something else goes up, or nothing). */
function endSlide() {
  if (!slideUp) return;
  stopSlideParts(slideUp);
  slideUp = null;
  decks.pin([]);
}

/* ── Videos in a slide: YouTube or a file, per the slide's settings ── */

function startSlideVideo(up, box, item) {
  const player = { key: videoKey(item), box, ctl: null, dead: false, wasPlaying: false, url: '', stop: () => {} };
  up.players.set(item.id, player);
  // (No YouTube: the video's own still, already in its box, stays.)
  if (item.youtube) slideYouTube(player, item).catch(() => {});
  else if (item.asset) slideFile(player, item);
}

function stopSlideVideo(player) {
  player.dead = true;
  try { player.stop(); } catch { /* gone */ }
  if (player.url) { URL.revokeObjectURL(player.url); player.url = ''; }
}

/**
 * A slide's video ended (and does not loop). 'stay' holds it: a file on its last frame,
 * YouTube's frame hidden over its still (never YouTube's end screen). 'next' holds it the same
 * way and asks the Worker for the plan's next entry (POST /v1/cast/screen/next with the slide's
 * stage button): taken only while that slide is still up, so a late or second end never skips
 * twice; once per player. A slide not put up from the plan just stays.
 */
function slideVideoEnded(player, item) {
  if (item.youtube) for (const f of player.box.querySelectorAll('iframe')) f.style.visibility = 'hidden';
  if (item.onEnd !== 'next' || player.dead || player.ended || !slideUp) return;
  player.ended = true;
  request('/v1/cast/screen/next', { method: 'POST', body: { button: slideUp.item.id } }).catch(() => {});
}

/** Black over the slide: its videos pause; Show again plays the ones that were playing. @param {boolean} on */
function blackSlideVideos(on) {
  if (!slideUp) return;
  for (const p of slideUp.players.values()) {
    if (!p.ctl) continue;
    try {
      if (on) { p.wasPlaying = !p.ctl.paused(); p.ctl.pause(); } else if (p.wasPlaying) { p.wasPlaying = false; p.ctl.play(); }
    } catch { /* the player is not ready */ }
  }
}

async function slideYouTube(player, item) {
  const host = document.createElement('div');
  player.box.append(host);
  const YT = await ytApi();
  if (player.dead || !player.box.contains(host)) return;
  const start = Math.floor(item.start || 0);
  const vars = { autoplay: black ? 0 : 1, controls: 0, rel: 0, modestbranding: 1, playsinline: 1, iv_load_policy: 3, fs: 0, disablekb: 1, start, origin: location.origin };
  if (item.end) vars.end = Math.ceil(item.end);
  const yt = new YT.Player(host, {
    host: 'https://www.youtube-nocookie.com',
    videoId: item.youtube,
    width: '100%',
    height: '100%',
    playerVars: vars,
    events: {
      onReady: (e) => {
        if (player.dead) return;
        player.ctl = { play: () => yt.playVideo(), pause: () => yt.pauseVideo(), paused: () => yt.getPlayerState() !== 1 };
        try {
          if (item.muted) e.target.mute(); else { e.target.unMute(); e.target.setVolume(item.volume ?? 100); }
          if (black) { player.wasPlaying = true; e.target.pauseVideo(); } else e.target.playVideo();
        } catch { /* blocked */ }
      },
      onStateChange: (e) => {
        if (player.dead) return;
        if (e.data === 1) for (const f of player.box.querySelectorAll('iframe')) f.style.visibility = '';
        if (e.data !== 0) return;
        if (item.loop) { try { yt.seekTo(start, true); yt.playVideo(); } catch { /* gone */ } } else slideVideoEnded(player, item);
      },
    },
  });
  player.stop = () => yt.destroy();
}

async function slideFile(player, item) {
  const r = await request(`/v1/cast/screen/slides/assets/${encodeURIComponent(item.asset)}`, { raw: true, timeoutMs: 120000 });
  let blob = null;
  if (r.ok) { try { blob = await r.res.blob(); } catch { blob = null; } }
  if (player.dead || !blob) return;
  player.url = URL.createObjectURL(blob);
  const v = document.createElement('video');
  v.className = 'cs-img';
  v.style.objectFit = 'cover';
  v.playsInline = true;
  v.preload = 'auto';
  v.muted = item.muted === true;
  v.volume = (item.volume ?? 100) / 100;
  const start = item.start || 0;
  const atEnd = () => {
    if (item.loop) { v.currentTime = start; v.play().catch(() => {}); return; }
    v.pause();
    slideVideoEnded(player, item);
  };
  v.addEventListener('loadedmetadata', () => { if (start) v.currentTime = start; });
  v.addEventListener('timeupdate', () => { if (item.end && v.currentTime >= item.end && !v.paused) atEnd(); });
  v.addEventListener('ended', atEnd);
  v.src = player.url;
  player.box.append(v);
  player.ctl = { play: () => v.play().catch(() => {}), pause: () => v.pause(), paused: () => v.paused };
  player.stop = () => { v.pause(); v.removeAttribute('src'); v.load(); };
  if (black) { player.wasPlaying = true; return; }
  // Sound per the slide when the browser allows it (KVBC Awana does); else the picture, muted.
  v.play().catch(() => { if (!v.muted) { v.muted = true; v.play().catch(() => {}); } });
}

/* ── The video presses (YouTube, a clip, Facebook) ── */

function videoCmd(d) {
  if (!media || !d) return;
  try {
    if (d.op === 'toggle') { if (media.paused()) media.play(); else media.pause(); }
    if (d.op === 'play') media.play();
    if (d.op === 'pause') media.pause();
    if (d.op === 'mute') media.mute();
    if (d.op === 'unmute') media.unmute();
    if (d.op === 'seek') media.seekBy(d.by);
    if (d.op === 'volume') {
      const v = Math.min(100, Math.max(0, Math.round((media.volume() + d.step * R.CLASSROOM_VOLUME_STEP_PCT) / 10) * 10));
      media.setVolume(v);
      if (v > 0 && media.muted()) media.unmute();
    }
    if (d.op === 'play' || d.op === 'toggle' || d.op === 'seek') for (const el of layer.querySelectorAll('iframe, video, .fb-video')) el.style.visibility = '';
  } catch { /* the player is not ready */ }
  setTimeout(() => report(), 250);
}

/* ── A shared screen: answer the presenter's offer ── */

async function trySignal() {
  clearTimeout(signalTimer);
  const show = stage.show;
  if (!show || show.button.kind !== 'screen' || rtc) return;
  const id = show.button.id;
  const r = await request('/v1/cast/screen/signal');
  const sig = r.ok && r.body ? R.sanitizeSignal(r.body.signal) : null;
  if (!stage.show || stage.show.button.id !== id || rtc) return;
  if (!sig || sig.type !== 'offer' || sig.id !== id) {
    // The doorbell brings the offer; this is its safety net while we wait.
    shareTries += 1;
    if (shareTries * T.signalPollMs < T.signalWaitMs) signalTimer = setTimeout(trySignal, T.signalPollMs);
    else status('The presenter’s screen did not arrive.', 'They can press Share my screen again.');
    return;
  }
  const entry = { id, pc: null, shown: false };
  rtc = entry;
  // The relay's servers for this share (worker/src/turn.js); none = direct only.
  const ice = await request(`/v1/cast/screen/ice?id=${encodeURIComponent(id)}`);
  const iceServers = ice.ok && ice.body && Array.isArray(ice.body.iceServers) ? ice.body.iceServers : [];
  if (rtc !== entry) return;
  // Never sit on black (owner 2026-11-08: "We got a black screen. That can't happen."):
  // no picture within CONNECT_WAIT_MS = say so, then back to the code.
  setTimeout(() => { if (rtc === entry && !entry.shown) shareFailed(entry, 'The presenter\u2019s screen did not arrive.'); }, CONNECT_WAIT_MS + 5000);
  try {
    entry.pc = await answerShare({
      iceServers,
      offerSdp: sig.sdp,
      sendAnswer: async (sdp) => {
        const a = await request('/v1/cast/screen/signal', { method: 'POST', body: { signal: { type: 'answer', id, sdp } } });
        if (!a.ok) throw new Error('answer refused');
      },
      onStream: (stream) => { if (rtc === entry) showStream(stream, entry); },
      onState: (st) => {
        if (rtc !== entry) return;
        if (st === 'failed') shareFailed(entry, 'The presenter\u2019s screen could not reach this TV.');
        if (st === 'disconnected') status('The presenter\u2019s screen paused…', 'Waiting for it to come back.', true);
      },
    });
    if (rtc !== entry) { try { entry.pc.close(); } catch { /* closed */ } }
  } catch {
    if (rtc === entry) { rtc = null; status('The presenter’s screen could not be connected.', 'They can press Share my screen again.'); }
  }
}

/** A share that will not show: words on the TV, then back to the code (never black). */
function shareFailed(entry, words) {
  if (rtc !== entry) return;
  status(words, 'Back to the code in a moment. They can press Share my screen to try again.');
  const id = entry.id;
  setTimeout(() => {
    if (stage.show && stage.show.button.id === id) request('/v1/cast/screen/back', { method: 'POST', body: {} }).catch(() => {});
  }, 6000);
}

function showStream(stream, entry) {
  let v = layer.querySelector('video');
  if (!v) {
    v = document.createElement('video');
    v.autoplay = true;
    v.playsInline = true;
    // Hidden until real picture arrives: the "Connecting…" words stay up until then.
    v.style.visibility = 'hidden';
    const shown = () => {
      if (!v.videoWidth) return;
      v.style.visibility = '';
      layer.querySelector('.status')?.remove();
      if (entry) entry.shown = true;
      report(true);
    };
    v.addEventListener('loadeddata', shown);
    v.addEventListener('resize', shown);
    v.addEventListener('playing', shown);
    layer.prepend(v);
  }
  v.srcObject = stream;
  // Sound on when the browser allows it (KVBC Awana does); else the picture, muted.
  v.muted = false;
  v.play().catch(() => { v.muted = true; v.play().catch(() => {}); });
  report(true);
}

/* ── The report (only while a presenter watches) ── */

function nowReport() {
  const b = stage.show && stage.show.button;
  const out = { view: b ? b.kind : 'waiting' };
  // (A video that would not play: its title is the words on the TV, which the phone knows.)
  if (b) { out.button = b.id; out.title = videoFailed ? VIDEO_FAILED_WORDS : b.title; }
  if (b && b.kind === 'pdf' && pdf) { out.page = shownPage || 1; out.pages = pdf.pages; }
  if (b && b.kind === 'scripture') { out.page = Math.min(shownPage || 1, b.pages.length); out.pages = b.pages.length; }
  // A slide: which deck and slide, and whether it could be found (else the house slide is up).
  if (b && b.kind === 'slide') {
    out.deck = b.deck;
    out.slide = b.slide;
    if (slideUp && slideUp.gone) out.gone = true;
    else if (slideUp && slideUp.stage && slideUp.rev) out.rev = slideUp.rev;
  }
  if (b && R.CLASSROOM_PLAYABLE_KINDS.includes(b.kind) && media) {
    try { out.video = { t: media.t(), d: media.d(), paused: media.paused(), muted: media.muted(), volume: media.volume() }; } catch { /* not yet */ }
  }
  return R.sanitizeClassroomNow(out);
}

function report(force) {
  if (!watch) return;
  const now = nowReport();
  if (!now) return;
  const text = JSON.stringify(now);
  if (!force && text === lastReport) return;
  lastReport = text;
  request('/v1/cast/screen/now', { method: 'POST', body: { now } }).then((r) => { if (r.ok && r.body) watch = r.body.watch === true; });
}

/* ── The doorbell (the live channel) ── */

let sock = null;
let retryMs = 0;
let retryTimer = 0;
let pingTimer = 0;
let heardAt = 0;
let liveOpens = 0;

const isRing = (data) => {
  if (typeof data !== 'string' || data === 'pong') return false;
  try { const f = JSON.parse(data); return f?.e === 'changed' && f?.d?.what === 'cast'; } catch { return false; }
};

/** The pointer a ring carries, or null. @param {string} data */
function pointerOf(data) {
  try { const p = JSON.parse(data).d.pointer; return p && typeof p === 'object' ? p : null; } catch { return null; }
}

/**
 * A phone's PowerPoint for this computer's PowerPoint (the Worker rang `convert`): the app
 * fetches, opens and makes it with its own sign-in (awanaCastHost.convertRemote); fire and
 * forget, the TV shows nothing new. A failure there sends it to the cloud.
 * @param {string} id
 */
function convertHere(id) {
  const host = window.awanaCastHost;
  if (!CONV_ID_RE.test(id) || !host || typeof host.convertRemote !== 'function') return;
  try { Promise.resolve(host.convertRemote(id)).catch(() => {}); } catch { /* the app said no */ }
}

function closeLive() {
  clearTimeout(retryTimer);
  retryTimer = 0;
  clearInterval(pingTimer);
  const s = sock;
  sock = null;
  if (s) { s.onopen = s.onmessage = s.onclose = s.onerror = null; try { s.close(); } catch { /* closed */ } }
}

function openLive() {
  clearTimeout(retryTimer);
  retryTimer = 0;
  if (sock || closed || !session() || !/^https:\/\//.test(base) || typeof WebSocket !== 'function') return;
  let s;
  try { s = new WebSocket(`${base.replace(/^https:/, 'wss:')}/v1/live?session=${encodeURIComponent(session())}`); } catch { return; }
  sock = s;
  s.onopen = () => {
    retryMs = 0;
    // Back after a drop: a deck may have been saved unheard. Read the one up again.
    liveOpens += 1;
    if (liveOpens > 1) { decks.forgetAll(); if (slideUp) queueSlideRefresh(); }
    heardAt = Date.now();
    clearInterval(pingTimer);
    pingTimer = setInterval(() => {
      if (Date.now() - heardAt > T.silentMs) { dropLive(); return; }
      try { s.send('ping'); } catch { dropLive(); }
    }, T.pingMs);
    read(); // whatever moved while it was down
  };
  s.onmessage = (e) => {
    heardAt = Date.now();
    if (!isRing(e.data)) return;
    // The slides' pointer rides the ring itself: move the dot, read nothing.
    const pointer = pointerOf(e.data);
    if (pointer) { drawPointer(pointer); return; }
    // A phone's PowerPoint to be made on this computer: hand it to the app, read nothing.
    const convert = convertRingId(e.data);
    if (convert) { convertHere(convert); return; }
    // A slideshow saved or deleted at the desk: about that deck only, never the stage.
    const deck = deckRing(e.data);
    if (deck) { onDeckRing(deck); return; }
    read().then(() => {
      try { if (JSON.parse(e.data).d.rtc === 'offer') trySignal(); } catch { /* fine */ }
    });
  };
  s.onclose = s.onerror = () => dropLive();
}

function dropLive() {
  closeLive();
  if (!session() || closed) return;
  retryMs = Math.min(T.retryMaxMs, retryMs ? retryMs * 2 : T.retryMinMs);
  retryTimer = setTimeout(openLive, retryMs);
}

/* ── Start ── */

async function start() {
  if (CONFIGURE) {
    // KVBC Awana's display Settings window: a note only. Never a room, socket or close.
    document.body.classList.add('configure');
    calm('Cast is on.', `The TV shows a code; presenters go to ${addressWords(presenterUrl(location.href))} and type it. Turn Cast off from the KVBC Awana icon in the taskbar.`);
    return;
  }
  drawCode();
  // The Worker is this site's own /api (cast.kvbchurch.org and the old /cast/ copy on
  // awana.kvbchurch.org alike: each site answers /api through the sync service), so
  // the page asks nothing first. A test may name another (window.castBase).
  if (typeof window.castBase === 'string') base = window.castBase;
  if (!base && location.protocol === 'https:') base = `${location.origin}/api`;
  if (!session()) await sessionFromHost();
  if (!session()) { signedOut(); }
  else { drawHouse(); await openRoom(); openLive(); }

  // A click or a key on the TV shows the code.
  document.addEventListener('pointerdown', () => { if (layer.hidden) reveal(); });
  document.addEventListener('keydown', () => { if (layer.hidden) reveal(); });
  // Either one is a use of Cast too: the hour unused starts again (owner 2026-11-26).
  const touched = () => { lastInUse = Date.now(); idleAsked = false; };
  document.addEventListener('pointerdown', touched);
  document.addEventListener('keydown', touched);
  window.addEventListener('storage', (e) => {
    if (e.key !== SESSION_KEY) return;
    if (session() && !code) { location.reload(); }
  });
  // This window going away: the room is closed softly (a page that comes back within 3
  // minutes resumes it). KVBC Awana turning Cast off closes it for real, at once.
  window.addEventListener('pagehide', () => {
    if (closed || !session() || !base) return;
    closed = true;
    closeLive();
    try { fetch(`${base}/v1/cast/close`, { method: 'POST', keepalive: true, headers: { Authorization: `Bearer ${session()}`, 'Content-Type': 'application/json' }, body: '{"soft":true}' }); } catch { /* best effort */ }
  });
  window.addEventListener('resize', () => {
    fitText();
    if (stage.show && stage.show.button.kind === 'scripture') fitVerses(stage.show.button);
    if (slideUp && slideUp.stage && slideUp.host) fitStage(slideUp.stage, slideUp.host);
    if (pdf && shownPage) busy = busy.then(() => drawPdfPage(shownPage)).catch(() => {});
  });
  // The backup read under the doorbell: 30 s while in use, 2 minutes otherwise (scheduleBackup).
  lastInUse = Date.now();
  scheduleBackup();
  setInterval(() => { if (stage.show && R.CLASSROOM_PLAYABLE_KINDS.includes(stage.show.button.kind)) report(true); }, T.reportVideoMs);
}

start();
