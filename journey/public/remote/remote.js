/* The Journey phone remote (owner 2026-10-13: "build a way to advance slides
   for Journey on a phone ... Doing it on the phone should advance the slide
   for all"). awana.kvbchurch.org/journey/remote/

   - Signs in with the church passphrase the way the Journey page does
     (passphrase v2: the key is derived HERE with the family's one
     sync-protocol.js + cloud-crypto.js, only that is sent; the session goes
     in the shared slot awanaSyncSession.v1; the passphrase is never kept).
   - Every press is ONE request, POST /v1/journey/remote {action, data?}: the
     sync Worker hands it to every Journey kiosk (worker/src/routes.md
     10.9), each runs it through its own buttons' functions.
   - Polls GET /v1/journey/remote/state every 1.5 s while this page is
     visible (never while hidden), which also tells the kiosks a phone is
     watching so they report what they show. Everything the Worker returns is
     cleaned with the same rules it applies (src/shared/journeyRemote.js).
   - Sample answers for the Talk About It questions come from
     ../slide-answers.json and are shown HERE ONLY: nothing of them is ever
     sent anywhere. Lesson titles only: nothing here names or links a file.
   - Keeps the phone awake (Screen Wake Lock) while open and visible. */

const V = new URL(import.meta.url).search; // the build stamp, carried to every module this loads
const SESSION_KEY = 'awanaSyncSession.v1';
const SESSION_RE = /^v1\.\d+\.\d+\.[A-Za-z0-9_-]{20,}$/;
const SYNC_INDEX = new URL('../../lobby/shared/sync.json', location.href).href;
const LESSONS_URL = new URL('../lessons.json', location.href).href;
const ANSWERS_URL = new URL('../slide-answers.json', location.href).href;
const VERSES_URL = new URL('../core-verses.json', location.href).href;
const ANSWERS_CACHE = 'journey-remote-v1';
const REQUEST_TIMEOUT_MS = 8000;
// A test may shorten these (read at each use).
const TUNING = { pollMs: 1500, afterPressMs: 450, renderMs: 500, failuresBeforeWarning: 2, pressAnswerMs: 5000 };
const tuning = () => Object.assign({}, TUNING, window.journeyRemoteTuning || {});

const $ = (id) => document.getElementById(id);
/* Writes only a change, so a screen reader is not told the same words again each poll. */
const setText = (el, text) => { if (el.textContent !== text) el.textContent = text; };
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private window: signed in for this visit only */ } },
};

let base = '';
let rules = null; // src/shared/journeyRemote.js
let logic = null; // ./logic.js
let state = null; // the last cleaned GET /v1/journey/remote/state
let stateAt = 0; // Date.now() when it arrived
let serverSkew = 0; // server clock minus this phone's
let failures = 0;
let pollTimer = null;
let renderTimer = null;
let lessons = [];
let answersFile = null;
let coreVerses = null; // core-verses.json: the reference on each week's Core Verse slide
let pendingPick = null;
let pendingPress = null; // this phone's latest press, until the screen names it: { action, id, at }
let slidesArmedAt = 0; // the first tap of a two-tap "Skip to teaching slides" (Date.now())
let slidesArmTimer = null;
let endArmedAt = 0; // the first tap of a two-tap "End video" (Date.now())
let endArmTimer = null;
let wakeLock = null;
let memorySession = '';

function session() {
  const s = (store.get(SESSION_KEY) || memorySession || '').trim();
  return SESSION_RE.test(s) ? s : '';
}

function request(path, opts = {}) {
  const headers = {};
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.session) headers.Authorization = `Bearer ${opts.session}`;
  return fetch(base + path, {
    method: opts.method || 'GET',
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    cache: 'no-store',
    signal: AbortSignal.timeout ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : undefined,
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
    const { res } = await sp.signInWithPassphrase({ request, derive: cc.deriveAuthKey, passphrase: typed });
    const b = res.body || {};
    if (res.status === 401) {
      $('signin-note').textContent = `That is not the passphrase.${typeof b.triesLeft === 'number' ? ` ${b.triesLeft} tries left before a 15-minute wait.` : ''}`;
      return;
    }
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
  showSignedOut('Signed out. Type the passphrase to use the remote again.');
}

/* ── The state poll ── */

function startPolling() {
  stopPolling();
  poll();
}

function stopPolling() {
  clearTimeout(pollTimer);
  pollTimer = null;
}

function scheduleNextPoll(ms) {
  clearTimeout(pollTimer);
  if (document.hidden || !session()) return;
  pollTimer = setTimeout(poll, ms);
}

async function poll() {
  pollTimer = null;
  const s = session();
  if (!s || !base) return;
  const res = await request('/v1/journey/remote/state', { session: s });
  if (res.status === 401) {
    store.set(SESSION_KEY, null);
    memorySession = '';
    showSignedOut('This phone was signed out (the passphrase may have changed). Type the passphrase again.');
    return;
  }
  if (res.ok && res.body && Array.isArray(res.body.kiosks)) {
    failures = 0;
    state = cleanState(res.body);
    stateAt = Date.now();
    const server = Date.parse(res.body.serverNow || '');
    serverSkew = Number.isFinite(server) ? server - stateAt : 0;
    setConn('ok', 'Connected');
  } else {
    failures += 1;
  }
  render();
  scheduleNextPoll(tuning().pollMs);
}

/* Nothing the Worker returns is trusted: the same rules it applies. */
function cleanState(body) {
  const kiosks = body.kiosks.slice(0, 40).map((k) => ({
    id: typeof k.id === 'string' ? k.id.slice(0, 64) : '',
    name: typeof k.name === 'string' ? k.name.slice(0, 40) : 'Journey screen',
    online: k.online === true,
    now: rules.sanitizeJourneyNow(k.now),
  })).map((k) => (k.now && typeof k.now === 'object' ? k : { ...k, now: null }));
  // The report's `at` is the service's receipt time (sanitizeJourneyNow keeps it).
  const online = Number.isInteger(body.online) ? Math.max(0, Math.min(99, body.online)) : kiosks.filter((k) => k.online).length;
  return { kiosks, online };
}

/* ── Drawing ── */

function serverNowMs() {
  return Date.now() + serverSkew;
}

let scWasUp = false; // Scripture was over the screens at the last render
function render() {
  clearTimeout(renderTimer);
  renderTimer = null;
  if (!state || !logic) {
    if (failures >= tuning().failuresBeforeWarning) showProblem();
    return;
  }
  const kiosk = logic.pickKiosk(state.kiosks);
  const now = kiosk && kiosk.now;
  $('online').textContent = String(state.online);
  showProblem();

  const d = logic.describeNow(kiosk, { serverNowMs: serverNowMs(), verses: coreVerses });
  // No fresh answer: what is shown is the last thing heard, and it says so.
  const stale = failures >= tuning().failuresBeforeWarning || (typeof navigator.onLine === 'boolean' && !navigator.onLine);
  $('now').classList.toggle('is-stale', stale);
  setText($('now-kicker'), stale ? 'Last heard from the screen · not live' : d.kicker);
  setText($('now-main'), d.main);
  $('now-main').classList.toggle('is-long', Boolean(now && now.scripture) && d.main.length > 18);
  setText($('now-sub'), d.sub);
  setText($('now-detail'), d.detail);
  const mode = logic.layoutMode(now);
  if ($('remote').dataset.mode !== mode) $('remote').dataset.mode = mode;

  const wait = now && now.wait ? logic.WAIT_WORDS[now.wait] : '';
  $('now-wait').hidden = !wait;
  setText($('now-wait'), wait || '');
  renderPressStatus(now);

  // Scripture over the screen: Take it down in reach, and nothing that works what it covers.
  const down = logic.takeDownPlace(now);
  $('btn-down').hidden = down !== 'top';
  $('btn-down-pad').hidden = down !== 'pad';
  // On the Core Verse slide: its words one tap away, below the pad.
  const verse = logic.coreVerse(coreVerses, now);
  $('btn-verse').hidden = !verse;
  if (verse) setText($('btn-verse'), `Show ${verse} on the screen`);
  // Begin: only on the lesson's start screen, big and hot (anywhere else the screen skips it).
  $('btn-begin').hidden = Boolean(down) || !(now && now.view === 'splash');
  setText($('btn-begin'), logic.beginWords(now));
  // Go to the Journey screen: only over the Check-in Display or Trek's card.
  const journey = logic.journeyButton(now);
  $('btn-journey').hidden = Boolean(down) || journey.hidden;
  setText($('btn-journey'), journey.label);

  // Slide buttons: Next reads Finish on the last slide (the kiosk's own word).
  const onSlides = now && now.view === 'slides' && now.slide;
  // Scripture over the screen (2026-11-29): the pad turns its pages.
  const sc = now && now.scripture;
  // Not on the slides: the pad steps back (still pressable; the screen says why it skipped).
  // Under Scripture too: Take it down is the hot one then.
  $('slide-pad').classList.toggle('is-quiet', !onSlides || Boolean(sc));
  const turn = logic.pageButtons(now);
  $('btn-prev').disabled = !turn.back;
  $('btn-next').disabled = !turn.next;
  setText($('next-label'), sc ? 'Next page' : onSlides && now.slide.n === now.slide.of ? 'Finish' : 'Next');
  $('sc-down').hidden = !sc;
  // Scripture just went up (owner 2026-11-29): open its fold so Take it down is in sight.
  if (sc && !scWasUp) $('scripture').open = true;
  scWasUp = Boolean(sc);
  renderSlidesButton(now);
  renderEndButton(now);

  // Video buttons follow the video.
  const v = now && now.view === 'video' ? now.video : null;
  setText($('btn-play'), v ? (v.paused ? 'Play' : 'Pause') : 'Play / Pause');
  $('btn-play').dataset.action = v ? (v.paused ? 'play' : 'pause') : 'toggle-pause';
  setText($('btn-mute'), v && v.muted ? 'Unmute' : 'Mute');
  $('btn-mute').dataset.action = v && v.muted ? 'unmute' : 'mute';
  // Muted in the room is easy to miss: Unmute is then the hot button.
  $('btn-mute').classList.toggle('btn-hot', Boolean(v && v.muted));
  const vol = logic.volumeView(v);
  setText($('vol-level'), vol.text);
  $('btn-vol-down').disabled = !vol.down;
  $('btn-vol-up').disabled = !vol.up;

  renderLinesAndAnswers(now);
  renderScreens();
  // A closed picker follows the screens, so it opens on their lesson.
  if (!$('picker').open && lessons.length && now && String(now.week) !== $('week').value) preselectWeek();
  if (v && !v.paused && !document.hidden) renderTimer = setTimeout(render, tuning().renderMs);
}

/* The line under the buttons: this phone's own press while it is on its way
   (sending, sent, no answer), then how the screen says it went. */
function renderPressStatus(now) {
  if (pendingPress && pendingPress.id && now && now.last && now.last.id === pendingPress.id) pendingPress = null;
  if (pendingPress && pendingPress.failed && !logic.pressWords(pendingPress, now, Date.now())) pendingPress = null; // another press has been done since
  const mine = logic.pressWords(pendingPress, now, Date.now(), tuning().pressAnswerMs);
  const el = $('now-last');
  const text = mine ? mine.text : logic.lastWords(now);
  el.hidden = !text;
  setText(el, text);
  const ok = mine ? (mine.ok === null ? 'wait' : 'false') : String(Boolean(now && now.last && now.last.ok));
  if (el.dataset.ok !== ok) el.dataset.ok = ok;
}

/* "Start teaching slides": hidden on the slides; over a running lesson it
   reads "Skip to teaching slides" and its first tap only asks for a second. */
function renderSlidesButton(now) {
  const b = logic.slidesButton(now);
  const button = $('btn-slides');
  button.hidden = b.hidden;
  const armed = b.confirm && slidesArmedAt && Date.now() - slidesArmedAt < logic.SLIDES_CONFIRM_MS;
  if (!armed) slidesArmedAt = 0;
  button.classList.toggle('is-armed', Boolean(armed));
  setText(button, armed ? logic.SLIDES_CONFIRM_WORDS : b.label);
}

/* "End video": only while a video (or the lesson intro) is up; its first tap
   only asks for a second. */
function renderEndButton(now) {
  const b = logic.endVideoButton(now);
  const button = $('btn-end');
  button.hidden = b.hidden;
  const armed = !b.hidden && endArmedAt && Date.now() - endArmedAt < logic.SLIDES_CONFIRM_MS;
  if (!armed) endArmedAt = 0;
  button.classList.toggle('is-armed', Boolean(armed));
  setText(button, armed ? logic.END_CONFIRM_WORDS : b.label);
}

function showProblem() {
  const el = $('problem');
  let text = '';
  if (typeof navigator.onLine === 'boolean' && !navigator.onLine) text = 'This phone has no internet. Reconnecting…';
  else if (failures >= tuning().failuresBeforeWarning) text = 'Cannot reach the Journey screens’ service. Reconnecting…';
  else if (state && !state.kiosks.length) text = 'No Journey screen has signed in yet. Sign one in with the passphrase (its Settings → Sync).';
  else if (state && state.online === 0) text = 'No Journey screen is online right now. Presses wait 20 seconds for one.';
  el.hidden = !text;
  el.textContent = text;
  if (failures >= tuning().failuresBeforeWarning || (typeof navigator.onLine === 'boolean' && !navigator.onLine)) setConn('bad', 'Reconnecting…');
}

function renderLinesAndAnswers(now) {
  const found = logic.answersFor(answersFile, now);
  const lines = now && now.view === 'slides' && now.slide && now.slide.lines.length ? now.slide.lines : [];
  // The lines on the wall (below the buttons, so Back / Next never move): shown unless the answers list shows them already.
  const list = $('now-lines');
  const showLines = lines.length && !(found && found.items);
  $('lines').hidden = !showLines;
  const linesKey = showLines ? JSON.stringify(lines) : '';
  if (list.dataset.key !== linesKey) {
    list.dataset.key = linesKey;
    list.replaceChildren(...(showLines ? lines.map((l) => { const li = document.createElement('li'); li.textContent = l; return li; }) : []));
  }

  const box = $('answers');
  box.hidden = !found;
  if (!found) return;
  $('answers-edited').hidden = !found.edited;
  const ol = $('answers-list');
  const key = found.items ? JSON.stringify(found.items.map((a) => a.q)) : '';
  if (ol.dataset.key === key) return; // the same questions: keep what is open
  ol.dataset.key = key;
  ol.replaceChildren(...(found.items || []).map((a) => {
    const li = document.createElement('li');
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = a.q;
    const answer = document.createElement('p');
    answer.className = 'answer';
    answer.textContent = a.answer;
    details.append(summary, answer);
    if (a.scripture) {
      const look = document.createElement('p');
      look.className = 'look';
      const b = document.createElement('b');
      b.textContent = 'Look at: ';
      look.append(b, a.scripture);
      details.append(look);
    }
    if (Number.isInteger(a.at)) {
      // A hint for the leader only: it does nothing to the room.
      const when = document.createElement('p');
      when.className = 'when';
      when.textContent = `Video says this at ${logic.formatTime(a.at)}`;
      details.append(when);
    }
    li.append(details);
    return li;
  }));
}

function renderScreens() {
  const many = state.kiosks.length > 1;
  $('screens').hidden = !many;
  if (!many) return;
  $('screens-count').textContent = String(state.kiosks.length);
  const opts = { serverNowMs: serverNowMs() };
  $('screens-list').replaceChildren(...state.kiosks.map((k) => {
    const li = document.createElement('li');
    const b = document.createElement('b');
    b.textContent = k.name;
    const s = document.createElement('span');
    s.textContent = logic.kioskLine(k, opts);
    if (!k.online) s.className = 'off';
    li.append(b, s);
    return li;
  }));
}

/* ── Presses ── */

function flash(button) {
  if (!button) return;
  button.classList.add('is-pressed');
  setTimeout(() => button.classList.remove('is-pressed'), 120);
  try { if (navigator.vibrate) navigator.vibrate(10); } catch { /* no haptics here */ }
}

async function press(action, data, button) {
  flash(button);
  const s = session();
  if (!s) { showSignedOut('Type the passphrase to use the remote.'); return; }
  // Said at once under the buttons: on its way, then how the screen took it.
  const mine = { action, id: null, at: Date.now(), failed: '', lastId: null };
  pendingPress = mine;
  renderPressNow();
  const res = await request('/v1/journey/remote', { method: 'POST', body: data === undefined ? { action } : { action, data }, session: s });
  if (res.status === 401) { signOut(); return; }
  if (pendingPress === mine) {
    if (res.ok && res.body && typeof res.body.id === 'string') {
      mine.id = res.body.id;
      mine.at = Date.now();
    } else {
      // Kept as the press's own state, so the next redraw says it again and never
      // shows the tick of the press before it.
      const kiosk = state && logic.pickKiosk(state.kiosks);
      mine.failed = logic.failWords(res.status, res.body && res.body.error);
      mine.at = Date.now();
      mine.lastId = kiosk ? (kiosk.now && kiosk.now.last ? kiosk.now.last.id : null) : undefined;
    }
    renderPressNow();
  }
  // The screens act within about a second: look again sooner than usual.
  scheduleNextPoll(tuning().afterPressMs);
}

function renderPressNow() {
  const kiosk = state && logic && logic.pickKiosk(state.kiosks);
  renderPressStatus(kiosk ? kiosk.now : null);
}

function onPadClick(event) {
  const button = event.target.closest('button[data-action]');
  if (!button || !rules) return;
  const action = button.dataset.action;
  if (action === 'slides-start') {
    const kiosk = state && logic.pickKiosk(state.kiosks);
    const now = kiosk ? kiosk.now : null;
    // Over a running lesson this ends the video: the first tap only asks for a second.
    if (logic.slidesButton(now).confirm && !(slidesArmedAt && Date.now() - slidesArmedAt < logic.SLIDES_CONFIRM_MS)) {
      slidesArmedAt = Date.now();
      flash(button);
      renderSlidesButton(now);
      clearTimeout(slidesArmTimer);
      slidesArmTimer = setTimeout(() => { const k = state && logic.pickKiosk(state.kiosks); renderSlidesButton(k ? k.now : null); }, logic.SLIDES_CONFIRM_MS + 50);
      return;
    }
    slidesArmedAt = 0;
    clearTimeout(slidesArmTimer);
    press(action, undefined, button);
    renderSlidesButton(now);
    return;
  }
  if (action === 'video-end') {
    const kiosk = state && logic.pickKiosk(state.kiosks);
    const now = kiosk ? kiosk.now : null;
    // It stops the video for the room: the first tap only asks for a second.
    if (!(endArmedAt && Date.now() - endArmedAt < logic.SLIDES_CONFIRM_MS)) {
      endArmedAt = Date.now();
      flash(button);
      renderEndButton(now);
      clearTimeout(endArmTimer);
      endArmTimer = setTimeout(() => { const k = state && logic.pickKiosk(state.kiosks); renderEndButton(k ? k.now : null); }, logic.SLIDES_CONFIRM_MS + 50);
      return;
    }
    endArmedAt = 0;
    clearTimeout(endArmTimer);
    press(action, undefined, button);
    renderEndButton(now);
    return;
  }
  if (action === 'seek') { press('seek', { by: Number(button.dataset.by) }, button); return; }
  if (action === 'volume') { press('volume', { step: Number(button.dataset.step) }, button); return; }
  press(action, undefined, button);
}

/* ── Scripture (owner 2026-11-29: "this should work for the journey remote as well";
   picked: over everything, until closed) ── The phone looks the reference up only to
   preview it (Cast's lookup, ../bible/ beside this page; the ESV through the Worker with
   this sign-in) and sends `scripture {ref, version}`: every screen looks it up itself.
   Back / Next turn its pages while it is up; Take it down sends `scripture-end`. */

const SC_VERSION_NAMES = { KJV: 'King James Version', ESV: 'English Standard Version' };
let scLookup = null;
let scLooked = null; // { key, found }
let scTimer = null;

/* The version this phone last used for a Scripture (KJV to begin with). */
function savedVersion() {
  const saved = store.get('awanaScriptureVersion.v1');
  return rules.JOURNEY_SCRIPTURE_VERSIONS.includes(saved) ? saved : 'KJV';
}

/* "Show Isaiah 33:17 on the screen": the verse of the slide on the wall. */
function onVerse(event) {
  const kiosk = state && logic.pickKiosk(state.kiosks);
  const ref = logic.coreVerse(coreVerses, kiosk && kiosk.now);
  if (ref) press('scripture', { ref, version: savedVersion() }, event.currentTarget);
}

const scVersion = () => (rules && rules.JOURNEY_SCRIPTURE_VERSIONS.includes($('sc-ver').value) ? $('sc-ver').value : 'KJV');

async function openScripture() {
  if (!$('scripture').open || scLookup) return;
  try {
    const [{ createLookup }, { attachAutocomplete }] = await Promise.all([import(`../bible/lookup.js${V}`), import(`../bible/autocomplete.js${V}`)]);
    scLookup = createLookup({ base: new URL('../bible/', import.meta.url), esv: (q) => request(`/v1/scripture/esv?q=${encodeURIComponent(q)}`, { session: session() }) });
    for (const id of rules.JOURNEY_SCRIPTURE_VERSIONS) {
      const o = document.createElement('option');
      o.value = id;
      o.textContent = `${id} · ${SC_VERSION_NAMES[id] || id}`;
      $('sc-ver').append(o);
    }
    $('sc-ver').value = savedVersion();
    $('sc-ver').addEventListener('change', () => { store.set('awanaScriptureVersion.v1', scVersion()); scDrawVersion(); scLooked = null; $('sc-preview').hidden = true; if ($('sc-ref').value.trim()) scSoon(); });
    attachAutocomplete({ input: $('sc-ref'), list: $('sc-suggest'), hint: $('sc-hint'), index: () => scLookup.loadedIndex(scVersion()), onPick: scSoon });
    $('sc-ref').addEventListener('input', scSoon);
    scDrawVersion();
  } catch {
    $('sc-note').textContent = 'Scripture did not load. Check the internet, then try again.';
  }
}

function scDrawVersion() {
  $('sc-notice').hidden = scVersion() !== 'ESV';
  scLookup.indexFor(scVersion()).catch(() => {});
}

function scSoon() {
  clearTimeout(scTimer);
  if (scLooked && scLooked.key !== `${scVersion()}|${$('sc-ref').value.trim()}`) { scLooked = null; $('sc-preview').hidden = true; }
  scTimer = setTimeout(() => { scLook(true); }, scVersion() === 'ESV' ? 900 : 350);
}

/* The typed reference looked up and previewed: the lookup's answer, or null. */
async function scLook(quiet = false) {
  if (!scLookup) return null;
  const text = $('sc-ref').value.trim();
  const key = `${scVersion()}|${text}`;
  if (scLooked && scLooked.key === key) return scLooked.found;
  const note = $('sc-note');
  const fail = (words) => { $('sc-preview').hidden = true; scLooked = null; if (!quiet) note.textContent = words; return null; };
  if (!text) return fail('Type a verse, like John 3:16.');
  if (!quiet) note.textContent = 'Looking it up…';
  const found = await scLookup.look(text, scVersion());
  if (`${scVersion()}|${$('sc-ref').value.trim()}` !== key) return null;
  if (!found.ok) return fail(found.error);
  note.textContent = '';
  $('sc-label').textContent = `${found.ref} (${found.version})`;
  $('sc-text').replaceChildren(...found.pages.join(' ').split(/\[([^\]]{1,24})\]/).map((p, i) => {
    if (i % 2 === 1) { const sup = document.createElement('sup'); sup.className = 'vn'; sup.textContent = p; return sup; }
    return document.createTextNode(p.trim() ? `${p.trim()} ` : '');
  }));
  $('sc-preview').hidden = false;
  scLooked = { key, found };
  return found;
}

async function scShow(event) {
  event.preventDefault();
  clearTimeout(scTimer);
  const found = await scLook();
  if (!found) return;
  const data = { ref: found.ref, version: found.version };
  if (!rules.sanitizeJourneyRemote('scripture', data)) { $('sc-note').textContent = 'That reference cannot be sent. Try a shorter one.'; return; }
  press('scripture', data, $('sc-show'));
}

/* ── The lesson picker ── */

async function loadLessons() {
  try {
    const res = await fetch(LESSONS_URL, { signal: AbortSignal.timeout ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : undefined });
    const data = res.ok ? await res.json() : null;
    lessons = data && Array.isArray(data.lessons)
      ? data.lessons.filter((l) => l && Number.isInteger(l.week) && typeof l.title === 'string')
        .map((l) => ({ week: l.week, title: l.title.slice(0, 80), leader: Boolean(l.leaderDownloadUrl) }))
      : [];
  } catch {
    lessons = [];
  }
  const select = $('week');
  select.replaceChildren(...lessons.map((l) => {
    const o = document.createElement('option');
    o.value = String(l.week);
    o.textContent = `Week ${l.week}: ${l.title}`;
    return o;
  }));
  if (!lessons.length) $('picker-note').textContent = 'The lesson list could not load. Close this and open it again.';
  preselectWeek();
}

/* The picker opens on the lesson the screens show (whichever loads last: the list or the state). */
function preselectWeek() {
  const kiosk = state && logic.pickKiosk(state.kiosks);
  const week = kiosk && kiosk.now && Number.isInteger(kiosk.now.week) && lessons.some((l) => l.week === kiosk.now.week) ? String(kiosk.now.week) : null;
  if (week) $('week').value = week;
  renderChoices();
}

function selectedLesson() {
  const week = Number($('week').value);
  return lessons.find((l) => l.week === week) || null;
}

function renderChoices() {
  const lesson = selectedLesson();
  $('choices').replaceChildren(...logic.CHOICES.map((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = c.label;
    b.dataset.choice = c.choice;
    b.disabled = !lesson || (c.leader && !lesson.leader);
    if (c.leader && lesson && !lesson.leader) b.title = 'This week has no Leader Video';
    return b;
  }));
  $('confirm').hidden = true;
  pendingPick = null;
}

function onChoice(event) {
  const b = event.target.closest('button[data-choice]');
  if (!b || b.disabled) return;
  const lesson = selectedLesson();
  if (!lesson) return;
  const kiosk = state && logic.pickKiosk(state.kiosks);
  const label = logic.CHOICES.find((c) => c.choice === b.dataset.choice).label;
  pendingPick = { week: lesson.week, choice: b.dataset.choice };
  if (logic.needsConfirm(kiosk && kiosk.now)) {
    flash(b);
    $('confirm-text').textContent = `A lesson is on the screens now. Replace it with Week ${lesson.week}, ${label}, on every Journey screen?`;
    $('confirm').hidden = false;
    $('confirm-yes').focus();
    return;
  }
  sendPick(false, b, label);
}

function sendPick(force, button, label) {
  if (!pendingPick) return;
  const data = force ? { ...pendingPick, force: true } : pendingPick;
  $('confirm').hidden = true;
  $('picker-note').textContent = `Sent: Week ${data.week}, ${label || 'lesson'}.`;
  pendingPick = null;
  press('pick', data, button);
}

/* ── Sample answers (this phone only) ── */

async function loadAnswers() {
  let cache = null;
  try { cache = 'caches' in window ? await caches.open(ANSWERS_CACHE) : null; } catch { cache = null; }
  if (cache) {
    try {
      const hit = await cache.match(ANSWERS_URL);
      if (hit) { answersFile = logic.cleanAnswersFile(await hit.json()); render(); }
    } catch { /* fall through to the network */ }
  }
  try {
    const res = await fetch(ANSWERS_URL, { cache: 'no-cache', signal: AbortSignal.timeout ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : undefined });
    if (res.status === 404) {
      // Not published (yet): no answers section at all.
      answersFile = null;
      if (cache) cache.delete(ANSWERS_URL).catch(() => {});
    } else if (res.ok) {
      const text = await res.text();
      const clean = logic.cleanAnswersFile(JSON.parse(text));
      if (clean) {
        answersFile = clean;
        if (cache) cache.put(ANSWERS_URL, new Response(text, { headers: { 'content-type': 'application/json' } })).catch(() => {});
      }
    }
  } catch { /* offline: the cached copy, if any, stays */ }
  render();
}

/* The core verses' references. Without them the button is simply not there;
   asked for again when the phone is back online. */
async function loadVerses() {
  try {
    const res = await fetch(VERSES_URL, { cache: 'no-cache', signal: AbortSignal.timeout ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : undefined });
    if (res.ok) coreVerses = logic.cleanVersesFile(await res.json());
  } catch { /* offline: tried again on 'online' */ }
  render();
}

/* ── Stay awake ── */

async function holdWake() {
  if (wakeLock || document.hidden || !session()) return;
  try {
    if (navigator.wakeLock && navigator.wakeLock.request) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch { wakeLock = null; /* low battery or not allowed: the phone may dim */ }
}

function releaseWake() {
  if (wakeLock) wakeLock.release().catch(() => {});
  wakeLock = null;
}

/* ── Start ── */

async function start() {
  [rules, logic] = await Promise.all([import(`../src/shared/journeyRemote.js${V}`), import(`./logic.js${V}`)]);
  $('signin-form').addEventListener('submit', signIn);
  $('signout').addEventListener('click', signOut);
  for (const id of ['btn-begin', 'btn-journey', 'btn-down', 'btn-down-pad', 'btn-prev', 'btn-next', 'btn-slides']) $(id).addEventListener('click', onPadClick);
  $('btn-verse').addEventListener('click', onVerse);
  document.querySelector('.video').addEventListener('click', onPadClick);
  $('scripture').addEventListener('toggle', openScripture);
  $('sc-form').addEventListener('submit', scShow);
  $('sc-down').addEventListener('click', onPadClick);
  $('week').addEventListener('change', renderChoices);
  $('choices').addEventListener('click', onChoice);
  $('confirm-yes').addEventListener('click', (e) => sendPick(true, e.currentTarget, logic.CHOICES.find((c) => pendingPick && c.choice === pendingPick.choice)?.label));
  $('confirm-no').addEventListener('click', () => { $('confirm').hidden = true; pendingPick = null; $('picker-note').textContent = 'Kept what is on the screens.'; });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { stopPolling(); clearTimeout(renderTimer); return; }
    if (session()) { startPolling(); holdWake(); }
  });
  window.addEventListener('online', () => { if (session()) startPolling(); if (!coreVerses) loadVerses(); });
  window.addEventListener('offline', render);
  window.addEventListener('storage', (e) => {
    if (e.key !== SESSION_KEY && e.key !== null) return;
    if (session()) showSignedIn(); else showSignedOut('Signed out on this phone.');
  });

  try {
    const res = await fetch(SYNC_INDEX, { cache: 'no-store', signal: AbortSignal.timeout ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : undefined });
    const d = res.ok ? await res.json() : null;
    const url = d && typeof d.url === 'string' ? d.url.trim().replace(/\/+$/, '') : '';
    if (/^https:\/\/[^\s?#]+$/.test(url)) base = url;
  } catch { /* no service named: the sign-in says so */ }

  loadLessons();
  loadAnswers();
  loadVerses();
  if (session() && base) showSignedIn();
  else showSignedOut(base ? '' : 'The sync service is not reachable right now. Reload in a minute.');
}

start();
