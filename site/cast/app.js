// Cast, the presenter's page (owner 2026-11-08: "set it up kind of like an air
// server ... present from their laptop but through a webpage that is controlling
// that computer"; "TV code only"). cast.kvbchurch.org (awana.kvbchurch.org/cast before 2026-11-09)
//
// This file is the presenter's way IN; what they can put up is controls.js (shared with
// the lobby computer's desk, desk/desk.js, owner 2026-11-09).
// - The code on the TV is the only way in (POST /v1/cast/join): the Worker answers a
//   TOKEN, carried as X-Cast-Token on every call and kept on this device (localStorage) for
//   at most 8 hours, so a closed page comes straight back (owner 2026-12-21;
//   tokenStore). A 401 means the room moved on (a new code, Cast off, the token's 8 hours up):
//   the token is dropped and the code asked again.
// - ONE presenter at a time (owner 2026-11-08): a join while someone else presents is
//   refused (the Worker's 409 `busy`, its own words); Disconnect frees the room
//   (POST /v1/cast/leave) and "Finish and show the code" (was "Display code") also puts the TV
//   back to its code. Both clear things a whole room is looking at, so (owner 2026-11-29, the
//   interface review) Finish always takes a second tap, and Disconnect does while something
//   is up (it ends a live screen share): the button says "Tap again to ..." for CONFIRM_MS.
// - The TV's QR code opens this page as cast.kvbchurch.org/#code=123456: the code is read from the
//   fragment, the address cleaned, and it connects.
// - Pass the remote (owner 2026-11-15: "Hand the presenter spot to a second person with one
//   tap"): the presenter asks for a one-time pass code (POST /v1/cast/pass, good 2 minutes)
//   and shows it big with a QR of cast.kvbchurch.org/#pass=<code>. The next person scans it
//   (or types the code on this join screen: one field takes either) and takes the spot; this
//   page's next read is 401 `passed`, and it says calmly "You passed the remote". The card's
//   time left is counted HERE (a one-second redraw while it is open, never a request).
// - Visitor first (owner 2026-12-01: "the casting function is not being used for Awana. It's
//   being used by a visitor on a Sunday night who is giving a presentation to the church"):
//   after joining, "What do you want to show?" as big tiles (a laptop: Share my screen first and
//   biggest); once something is up, its preview with big Back and Next in words, "Show something
//   else" and Done (= Finish: asked once, the TV back to the logo, this device let go); "Make the
//   TV dark", Take it off the TV, Pass the remote and Disconnect in a small menu (⋯). Tonight's
//   plan, when there is one, is a link under the tiles: shown and stepped only, never edited here.
// worker/src/routes.md 10.18.

import { TOKEN_KEY, TOKEN_RE, keptToken, tokenFromKept, cleanCode, codeReady, formatCode, joinWords, codeFromHash, errorWords, passFromHash, passUrl, passWords } from './logic.js';
import { $, createControls, replay, setText } from './controls.js';
import { drawQrCode } from './qr.js';
import { createPresenterView, createTalkTimer } from './present.js';
import { createInvite } from './invite.js';

// This device's connection (owner 2026-12-21: "letting the same phone straight back in, which
// means it would remember the connection until they tap Done, or for 8 hours at most"). `mine` is
// what THIS tab sends; the copy in localStorage is what a closed page, or a second tab, comes back
// with. The Worker alone says whether it is still good (ifOver, below); it goes from the device at
// Done, Disconnect, any 401 and its 8 hours. Never in an address, a log or on the TV.
const readKept = () => { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; } };
const dropKept = () => { try { localStorage.removeItem(TOKEN_KEY); } catch { /* nothing was kept */ } };
let mine = tokenFromKept(readKept(), Date.now());
if (!mine) dropKept();
const tokenStore = {
  get: () => mine,
  set(token, ttlMs) { mine = token; try { localStorage.setItem(TOKEN_KEY, keptToken(token, ttlMs, Date.now())); } catch { /* storage blocked: this tab only */ } },
  /** Off this device (never a newer connection another tab made since). */
  unkeep() { const t = tokenFromKept(readKept(), Date.now()); if (!t || t === mine) dropKept(); },
  drop() { this.unkeep(); mine = ''; },
};
/** Set while a kept connection waits for the Worker's first word: what the page does if it is over. @type {((passed: boolean) => void) | null} */
let ifOver = null;

// The Worker is this site's own /api (cast.kvbchurch.org and the old /cast/ copy alike:
// each site answers /api through the sync service), so the page asks nothing first. A
// test may name another (window.castBase).
let base = '';
if (typeof window.castBase === 'string') base = window.castBase;
if (!base && location.protocol === 'https:') base = `${location.origin}/api`;

// The phone's screen stays on while it is connected: a phone that went to sleep in the middle of
// a talk had to be unlocked before the next slide.
const awake = createWakeLock();

const ui = createControls({
  base,
  tuning: window.castTuning,
  path: (p) => p,
  headers: () => {
    const headers = {};
    const token = tokenStore.get();
    if (token) headers['X-Cast-Token'] = token;
    return headers;
  },
  live: () => Boolean(tokenStore.get()),
  refused: (words, body, headers) => disconnected(words, body, headers['X-Cast-Token'] || ''),
  // A visitor's words (owner 2026-12-01): Black is "Make the TV dark", in the small menu.
  blackWords: ['Make the TV dark', 'Show the TV again'],
  downWords: 'Take it off the TV',
  askBeforeLeaving: true,
  onState: () => { ifOver = null; awake.hold(); drawView(); },
  onIdle: () => awake.release(),
});

// My time (owner 2026-12-02): a timer only this device sees, never on the TV (present.js).
const talk = createTalkTimer({ $, isUp: () => Boolean(upNow()) || invite.isRehearsing() });
// The presenter view (owner 2026-12-02): the same page laid out like PowerPoint's presenter view
// on a laptop or tablet while slides are up (present.js).
const pv = createPresenterView({
  $,
  root: $('tv'),
  slidesUp: () => { const up = upNow(); return Boolean(up && (up.kind === 'pdf' || up.kind === 'slide')); },
  step: (dir) => step(dir),
  black: () => $('btn-black').click(),
  blackOn: () => Boolean(ui.state() && ui.state().stage.black),
  label: () => {
    const up = upNow();
    const l = $('ctl-pdf').querySelector('[data-slide-label]');
    return up && up.kind === 'pdf' && l ? l.textContent : (up && up.title) || 'Your slide';
  },
  onLayout: () => ui.refreshPreview(),
  // The simple page takes a clicker's keys too, while its slides are the thing in front.
  simpleKeys: () => view === 'up' && !$('present').hidden,
});

/* ── Invite a presenter (owner 2026-12-02; invite.js): the link the church sent ahead ── */

const invite = createInvite({
  $, base, setText, talk,
  presenterToken: () => tokenStore.get(),
  knowNotes: (fileId, key) => ui.knowNotes(fileId, key),
  poll: () => ui.poll(),
  // At church: the code on the TV (then their things are one tap away).
  onJoin: () => { showJoin('Type the numbers shown on the TV. Your things are waiting there.'); $('code').focus(); },
  onEnded: (words) => { if (tokenStore.get()) $('my-talk').hidden = true; else showJoin(words); },
});

/** The "Get ready" page (an invite on this device, not connected to the TV). */
function showInvite() {
  ui.stopPolling();
  awake.release();
  $('join').hidden = true;
  $('present').hidden = true;
  $('leave').hidden = true;
  $('invite').hidden = false;
  replay($('invite'), 'm-enter');
  invite.load();
}

/* ── Step 1: the code ── */

const JOIN_TITLE = 'Present on the TV';
const JOIN_LEDE = 'Type the 6 numbers shown on the TV, or scan its QR code with your phone’s camera.';

function showJoin(note, bad, passed = false) {
  ui.stopPolling();
  awake.release();
  if ($('phone-menu')) { $('phone-menu').hidden = true; $('btn-menu').setAttribute('aria-expanded', 'false'); }
  closePass(false);
  // Passed on (Pass the remote): the same screen, said calmly; the code field is the way back in.
  $('join').dataset.passed = String(passed);
  setText($('join-title'), passed ? 'You passed the remote' : JOIN_TITLE);
  setText($('join-lede'), passed ? 'Someone else is presenting now. To present again, ask them to pass it back, or type the code on the TV once they disconnect.' : JOIN_LEDE);
  const was = $('join').hidden;
  $('present').hidden = true;
  $('invite').hidden = true;
  $('leave').hidden = true;
  $('join').hidden = false;
  $('join-invite').hidden = !invite.saved();
  if (was) replay($('join'), 'm-enter');
  setText($('join-note'), note || '');
  $('join-note').classList.toggle('bad', Boolean(bad));
}

function showPresent() {
  view = 'choose';
  seenUp = null;
  $('present').dataset.view = view;
  $('join').hidden = true;
  $('invite').hidden = true;
  $('present').hidden = false;
  replay($('present'), 'm-enter');
  $('leave').hidden = false;
  ui.touch();
  ui.poll();
  // Sent ahead with an invite from this device: "Start my presentation".
  invite.drawNight();
}

/** A 401. `sent` = the token it was about: a late answer for an old one never ends a newer one. */
function disconnected(words, body, sent) {
  if (sent !== tokenStore.get()) return;
  if (!sent && $('present').hidden) return;
  tokenStore.drop();
  ui.forget();
  // A page opened again on a connection that is over: nothing went wrong here, so no red words.
  const over = ifOver;
  ifOver = null;
  if (over) over(Boolean(body && body.reason === 'passed'));
  else if (body && body.reason === 'passed') showJoin('', false, true);
  else showJoin(words, true);
}

/* ── Pass the remote ── */

let passTimer = 0;
let passUntil = 0;

/** The card's time left (this device's clock); once it runs out, the card says so. */
function tickPass() {
  const w = passWords(passUntil, Date.now());
  $('pass-card').dataset.live = String(w.live);
  setText($('pass-note'), w.words);
  $('pass-again').hidden = w.live;
  setText($('pass-cancel'), w.live ? 'Cancel' : 'Close');
  if (!w.live) { clearInterval(passTimer); passTimer = 0; }
}

async function makePass() {
  ui.touch();
  const btn = $('btn-pass');
  btn.disabled = true;
  $('pass-again').disabled = true;
  const r = await ui.request('/v1/cast/pass', { method: 'POST', body: {} });
  btn.disabled = false;
  $('pass-again').disabled = false;
  if (r.status === 401) return;
  if (!r.ok || !r.body || !codeReady(r.body.code)) { setText($('press-note'), errorWords(r.status, r.body)); return; }
  const card = $('pass-card');
  passUntil = Date.now() + (Number(r.body.ttlMs) || 0);
  $('pass-code').textContent = formatCode(r.body.code);
  card.hidden = false;
  btn.setAttribute('aria-expanded', 'true');
  card.dataset.qr = 'loading';
  // Charcoal on white: a phone's camera reads it off another phone's screen.
  drawQrCode($('pass-qr'), passUrl(location.origin, r.body.code), { dark: '#3A332A', light: '#FFFFFF', size: 264 })
    .then(() => { card.dataset.qr = 'ready'; }, () => { card.dataset.qr = 'none'; });
  clearInterval(passTimer);
  tickPass();
  passTimer = setInterval(tickPass, 1000);
}

/** The card away; `cancel` (the presenter changed their mind) takes the pass back too. */
function closePass(cancel) {
  const live = $('pass-card').dataset.live === 'true' && !$('pass-card').hidden;
  clearInterval(passTimer);
  passTimer = 0;
  $('pass-card').hidden = true;
  $('pass-card').dataset.live = 'false';
  $('btn-pass').setAttribute('aria-expanded', 'false');
  if (cancel && live && tokenStore.get()) ui.request('/v1/cast/pass', { method: 'POST', body: { cancel: true } });
}

async function join(event) {
  if (event) event.preventDefault();
  const code = cleanCode($('code').value);
  if (!codeReady(code)) { showJoin('The code is six numbers, shown on the TV.', true); $('code').focus(); return; }
  if (!base) { showJoin('Cast cannot reach the church’s service right now. Reload in a minute.', true); return; }
  $('join-btn').disabled = true;
  setText($('join-note'), 'Connecting…');
  $('join-note').classList.remove('bad');
  const r = await ui.request('/v1/cast/join', { method: 'POST', body: { code } });
  $('join-btn').disabled = false;
  if (!r.ok || !r.body || !TOKEN_RE.test(r.body.token || '')) { showJoin(joinWords(r.status, r.body), true); return; }
  tokenStore.set(r.body.token, r.body.ttlMs);
  $('code').value = '';
  showPresent();
  if (r.body.passed === true) setText($('press-note'), 'The remote is yours now.');
}

/** The code field: digits only, grouped as the TV shows them ("123 456"); a paste of six digits connects. */
function onCodeInput() {
  const el = $('code');
  const d = cleanCode(el.value);
  const shown = formatCode(d);
  if (el.value !== shown) el.value = shown;
  if (d.length === 6 && $('join-note').classList.contains('bad')) setText($('join-note'), '');
}

/** Free the room (the Worker drops this page's token); takeDown puts the TV back to its code. */
async function leave(takeDown) {
  // Off this device first: a page closed in the next second must not come back.
  tokenStore.unkeep();
  await ui.letGo(takeDown);
  // Done: the talk is over, so is its timer.
  if (takeDown) talk.set(0);
  if (tokenStore.get()) await ui.request('/v1/cast/leave', { method: 'POST', body: takeDown ? { takeDown: true } : {} });
  tokenStore.drop();
  showJoin(takeDown ? 'The code is back on the TV, ready for the next person. Thanks!' : 'Disconnected. Type the code again to present.');
}

/* ── A second tap for the buttons that clear the TV ── */

const CONFIRM_MS = 4000;

/**
 * The first tap arms the button (its words say what a second tap will do); a second tap
 * within CONFIRM_MS runs `go`; otherwise it goes back to its own words. `ask()` false = no
 * second tap needed this time.
 * @param {HTMLButtonElement} btn @param {string} again @param {() => void} go @param {() => boolean} [ask]
 */
function twoTaps(btn, again, go, ask = () => true) {
  const own = btn.textContent;
  let timer = 0;
  const reset = () => { clearTimeout(timer); timer = 0; btn.textContent = own; btn.classList.remove('armed'); };
  btn.addEventListener('click', () => {
    if (timer || !ask()) { reset(); go(); return; }
    btn.textContent = again;
    btn.classList.add('armed');
    timer = setTimeout(reset, CONFIRM_MS);
  });
}

/** Something is on the TV now (from the state the page already reads). */
function somethingUp() {
  const s = ui.state();
  return Boolean(s && s.stage && s.stage.show);
}

/* ── What the page shows (owner 2026-12-01, visitor first: "being used by a visitor on a Sunday
   night who is giving a presentation to the church"): the tiles to choose from (choose); once
   something is up, its preview with big Back and Next (up); or tonight's plan (plan). ── */

let view = 'choose';
let seenUp = null; // the stage button last seen ('' = nothing up; null before the first answer)

/** The thing up (the stage's button), or null. */
function upNow() {
  const s = ui.state();
  return s && s.stage && s.stage.show ? s.stage.show.button : null;
}

function setView(v) {
  view = v;
  drawView();
  if (v === 'choose') { const h = $('choose-h'); if (h) h.scrollIntoView({ block: 'nearest' }); }
}

function drawView() {
  const up = upNow();
  const id = up ? up.id : '';
  // Something new went up (from here, the plan or the lobby computer): its controls, at once.
  // (The first answer too: a page opened again mid-talk goes straight back to its controls.)
  if (id && id !== seenUp && view !== 'plan') {
    view = 'up';
    for (const b of document.querySelectorAll('#choose .choice[aria-expanded="true"]')) b.click();
  }
  if (!id && view === 'up') view = 'choose';
  seenUp = id;
  if (id) talk.seenUp();
  $('btn-light').hidden = !(ui.state() && ui.state().stage.black);
  $('present').dataset.view = view;
  $('btn-back-up').hidden = !(id && view === 'choose');
  const s = ui.state();
  const planned = Boolean(s && s.plan && s.plan.sections.some((x) => x.entries.length));
  $('btn-plan').hidden = !planned;
  drawSteer();
}

/** The big Back and Next: a slide of the slides, a page of a verse, a photo chosen here, else the plan's. */
function steerTarget(dir) {
  const up = upNow();
  const kind = up ? up.kind : '';
  if (kind === 'pdf') {
    const b = $('ctl-pdf').querySelector(`.slide-buttons [data-step="${dir}"]`);
    if (b && !b.disabled) return { el: b, words: dir > 0 ? 'Next slide' : 'Back' };
  } else if (kind === 'scripture') {
    const b = $(dir > 0 ? 'pages-next' : 'pages-back');
    if (b && !b.disabled) return { el: b, words: dir > 0 ? 'Next page' : 'Back' };
  } else if (kind === 'image' && ui.photos().beside(dir)) {
    return { go: () => ui.stepPhoto(dir), words: dir > 0 ? 'Next photo' : 'Back' };
  }
  const p = $(dir > 0 ? 'plan-next' : 'plan-prev');
  if (p && !p.disabled && !p.closest('[hidden]')) return { el: p, words: dir > 0 ? `Next: ${$('plan-next-words').textContent}` : 'Back' };
  return null;
}

function drawSteer() {
  pv.draw();
  const next = steerTarget(1);
  const back = steerTarget(-1);
  const kind = upNow() ? upNow().kind : '';
  const photos = kind === 'image' ? ui.photos() : null;
  const slides = kind === 'pdf' || kind === 'scripture' || Boolean(photos && photos.up && photos.many);
  $('steer').hidden = !next && !back && !slides;
  $('steer-next').disabled = !next;
  $('steer-back').disabled = !back;
  const words = next ? next.words : slides ? 'The end' : 'Next';
  if ($('steer-next-words').textContent !== words) $('steer-next-words').textContent = words;
}

function step(dir) {
  const t = steerTarget(dir);
  if (!t) return;
  if (t.go) { t.go(); drawSteer(); } else t.el.click();
}

/** The small menu (⋯): Make the TV dark, Take it off the TV, Pass the remote, Disconnect. */
function toggleMenu(open) {
  const show = typeof open === 'boolean' ? open : $('phone-menu').hidden;
  $('phone-menu').hidden = !show;
  $('btn-menu').setAttribute('aria-expanded', String(show));
}

/* ── Advanced controls (owner 2026-12-01: "it would be nice to have an advanced option on the phone
   though, it shouldn't be super front and center, but if someone is technically advanced I should
   give them the option"): one quiet way in (the small menu, and a link at the foot); the plan with
   its tools and Add to the plan beside each send. For this visit only (sessionStorage; the
   token is kept in localStorage since 2026-12-21); every new visitor starts simple. ── */

const ADVANCED_KEY = 'awanaCastAdvanced.v1';

function setAdvanced(on) {
  $('present').dataset.advanced = String(on);
  for (const id of ['btn-advanced', 'adv-link']) {
    $(id).setAttribute('aria-pressed', String(on));
    $(id).textContent = on ? 'Back to simple' : 'Advanced controls';
  }
  // Leaving: the plan's tools are put away (the plan itself is never changed by it).
  if (!on && $('plan-edit').getAttribute('aria-pressed') === 'true') $('plan-edit').click();
  if (!on && view === 'plan' && !$('plan-close').closest('[hidden]')) view = upNow() ? 'up' : 'choose';
  try { if (on) sessionStorage.setItem(ADVANCED_KEY, '1'); else sessionStorage.removeItem(ADVANCED_KEY); } catch { /* memory only */ }
  drawView();
}

function advancedSaved() {
  try { return sessionStorage.getItem(ADVANCED_KEY) === '1'; } catch { return false; }
}

function wireView() {
  setAdvanced(advancedSaved());
  $('btn-advanced').addEventListener('click', () => setAdvanced($('present').dataset.advanced !== 'true'));
  $('adv-link').addEventListener('click', () => { setAdvanced($('present').dataset.advanced !== 'true'); window.scrollTo(0, 0); });
  $('btn-menu').addEventListener('click', () => toggleMenu());
  // A choice in the menu does its thing, and the menu goes (Pass the remote's card shows under it).
  $('phone-menu').addEventListener('click', (e) => { if (e.target.closest('button') && e.target.id !== 'leave') setTimeout(() => toggleMenu(false), 0); });
  document.addEventListener('pointerdown', (e) => { if (!$('phone-menu').hidden && !e.target.closest('#phone-menu, #btn-menu')) toggleMenu(false); });
  $('btn-light').addEventListener('click', () => $('btn-black').click());
  $('steer-next').addEventListener('click', () => step(1));
  $('steer-back').addEventListener('click', () => step(-1));
  $('btn-else').addEventListener('click', () => setView('choose'));
  $('btn-back-up').addEventListener('click', () => setView('up'));
  $('btn-plan').addEventListener('click', () => setView('plan'));
  $('plan-close').addEventListener('click', () => setView(upNow() ? 'up' : 'choose'));
  // The preview and the plan change their buttons as they go: the big ones follow.
  const watch = new MutationObserver(drawSteer);
  for (const id of ['ctl-pdf', 'ctl-pages', 'plan-next-box', 'plan-prev']) watch.observe($(id), { attributes: true, subtree: true, childList: true, characterData: true, attributeFilter: ['disabled', 'hidden'] });
}

/* ── The screen kept on ── */

/**
 * The screen kept on (Screen Wake Lock) while this device is connected to the TV. The browser drops
 * the lock whenever the page is hidden, so it is asked for again when the page comes back. A
 * browser without it, or a phone in low power mode, simply sleeps as it always did.
 * @param {{ nav?: any, doc?: any }} [o]
 */
function createWakeLock({ nav = navigator, doc = document } = {}) {
  let wanted = false;
  let lock = null;
  let asking = false;

  async function ask() {
    if (!wanted || lock || asking || doc.hidden || !nav.wakeLock) return;
    asking = true;
    try {
      const got = await nav.wakeLock.request('screen');
      if (!wanted) got.release().catch(() => {});
      else {
        lock = got;
        got.addEventListener('release', () => { if (lock === got) lock = null; });
      }
    } catch { /* refused: nothing to do */ } finally { asking = false; }
  }

  /** Keep the screen on (safe to call again and again). */
  function hold() { wanted = true; ask(); }
  /** Let the screen sleep again. */
  function release() {
    wanted = false;
    const was = lock;
    lock = null;
    if (was) was.release().catch(() => {});
  }

  doc.addEventListener('visibilitychange', ask);
  return { hold, release };
}

/* ── Start ── */

function start() {
  $('join-form').addEventListener('submit', join);
  $('code').addEventListener('input', onCodeInput);
  twoTaps($('leave'), 'Tap again to disconnect', () => leave(false), somethingUp);
  // Done (owner 2026-12-01): asks once, then the TV goes back to the church logo and this device lets go.
  twoTaps($('btn-code'), 'Tap again to finish', () => leave(true));
  $('btn-pass').addEventListener('click', () => { if ($('pass-card').hidden) makePass(); else closePass(true); });
  $('pass-again').addEventListener('click', makePass);
  $('pass-cancel').addEventListener('click', () => closePass(true));
  ui.wire();
  wireView();
  talk.wire();
  pv.wire();
  invite.wire();
  $('join-invite').addEventListener('click', showInvite);

  // The TV's QR code: cast.kvbchurch.org/#code=123456 (a pass: #pass=123456, the same
  // field takes it). The code leaves the address bar at once.
  const fromPass = passFromHash(location.hash);
  const fromQr = codeFromHash(location.hash) || fromPass;
  // The church's invite (#invite=...): kept on this device, the address cleaned at once.
  const fromInvite = invite.takeFromHash(location.hash);
  if (fromQr) { try { history.replaceState(null, '', location.pathname + location.search); } catch { /* fine */ } }
  // A pass is taken even by a tab that still holds a token (its own spot is moot).
  const enter = (passed = false) => {
    if (passed && !fromQr) showJoin('', false, true);
    else if (fromQr && base) { showJoin(''); $('code').value = formatCode(fromQr); join(null); }
    else if ((fromInvite || invite.saved()) && base) showInvite();
    else showJoin('');
    if (!tokenStore.get() && !fromQr && $('invite').hidden) $('code').focus();
  };
  // Still connected from before (this device, owner 2026-12-21): straight back to presenting. If
  // the Worker says that is over (a new code, someone else, Cast off), as if it were new here.
  if (tokenStore.get() && base && !fromPass) { ifOver = enter; showPresent(); }
  else enter();
  // Done, Disconnect or a refusal in another tab of this browser: this one lets go too.
  window.addEventListener('storage', (e) => {
    if (e.storageArea !== localStorage || (e.key !== TOKEN_KEY && e.key !== null) || e.newValue || !tokenStore.get()) return;
    tokenStore.drop();
    ui.forget();
    showJoin('Disconnected. Type the code again to present.');
  });
}

start();
