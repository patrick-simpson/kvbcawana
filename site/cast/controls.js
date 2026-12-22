// Cast's controls: everything that puts things on the TV, shared by the presenter's page
// (app.js, a guest with the TV's code) and the lobby computer's desk (desk/desk.js, KVBC
// Awana's "Cast control" window, owner 2026-11-09). ONE copy of the logic; each page
// hands it a CONNECTION that says how to reach the Worker:
//   conn.path(p)     the route for a presenter route p (/v1/cast/...): the presenter
//                    page uses it as it is, the desk its /v1/cast/desk/ twin
//   conn.headers()   the credential (X-Cast-Token, or the desk's sign-in)
//   conn.live()      whether there is one at all
//   conn.refused(w, body)  a 401: the page decides what that means (the presenter asks
//                    for the code again, or says calmly it passed the remote; the desk
//                    asks the app for a newer sign-in)
//   conn.onState(b)  every good state answer, for the page's own extras (the desk's code)
//   conn.verb        'Tap' (the phone, the default) or 'Click' (the desk)
//   conn.nav         true = the choices are a navigation pane (one always open) and the
//                    page already heads "On the TV now" (so the line says just what is up)
//   conn.pickResults true = a YouTube result is PICKED by a click (the desk's Add: its one
//                    button then sends it, sendPicked); else a tap plays it at once
//   conn.addToEnd    true = Add to the plan goes on the end, never asking which section
//   conn.onPlanEdit()  an edit of the plan went through (the desk closes Add's box)
//   conn.downWords   words for the button that takes a thing down (default Take it down)
//   conn.askBeforeLeaving  true = the browser asks before a reload that would lose a share
//                    or a PowerPoint being made (the phone / laptop page)
//   conn.onIdle()    the page stopped reading: nobody touched it for a while
//   conn.blackWords  [off, on] words for the Black button (default Black / Show again)
//   conn.localConvert(file)  the desk only, when KVBC Awana can: the lobby computer's own
//                    PowerPoint makes the PDF ({ ok: true, pdf: Uint8Array }); anything
//                    else and the cloud job is tried instead. The phone never has it.
// The pages keep their own markup and look; the element ids are the same.
//
// - Things to show: the laptop's screen, live (WebRTC laptop to TV, shared/screenShare.js;
//   the Worker only passes the offer and the answer; the presenter page only: the desk is
//   the TV's own computer), a YouTube video (search or a link), a public Facebook video,
//   text, pictures, a video file, slides (a PDF, a PowerPoint, or a Google Slides link
//   the Worker copies as its PDF export). Each goes up as ONE press (`item` / `screen`),
//   cleaned by the same rules the Worker applies (shared/classroomRemote.js).
// - A PowerPoint (owner 2026-11-08, the exact copy): scrambled HERE (AES-256-GCM, a fresh
//   key), sent in parts, then "start" hands the key on to the GitHub job that turns it
//   into a PDF with LibreOffice (about a minute); the status is asked every
//   CONVERT_POLL_MS and the PDF goes up when it is ready.
// - Black (owner 2026-11-11): one button, always there, beside Take it down. It sends
//   `black {on}`: the TV goes pure black over whatever is up, and "Show again" brings the
//   same thing back. The stage says which (`stage.black`), so every page agrees.
// - A countdown and the clock (owner 2026-11-11): two more choices. The countdown's time
//   left under "On the TV now" ticks HERE, from the `endsAt` the state already carries and
//   this device's clock corrected by the Worker's (`serverNow`, logic.js createSkew): a
//   local half-second redraw, never a request.
// - The plan (KVBC Awana 12, owner 2026-11-29: the line-up became the evening's plan, "a
//   plan with sections", every slide its own item; plan.js): every source but a shared
//   screen has "Add to the plan" beside its own send (into the last section, or the one
//   picked in a small menu). The plan is the room's (PUT /v1/cast/plan with the rev it was
//   read at); it rides the state already read every 2 s. "Next in the plan" puts the next
//   entry up, through every section (POST /v1/cast/plan/show). A file chosen for the plan is
//   uploaded and added, never put on the TV.
// - Scripture by reference: a reference ("John 3:16", "John 3:16, 18", "Romans 3:23; 6:23",
//   "John 3:16-4:2") in a version (owner 2026-11-29: KJV, the default, or the ESV) is looked
//   up by bible/lookup.js: the King James book files from this site only (bible/kjv/), the
//   ESV through the Worker (/v1/scripture/esv). Suggestions
//   while typing (bible/autocomplete.js), a live preview as the typing pauses, and one
//   `scripture` item already cut into pages (the TV steps them with the page press).
// - Slides on the TV: the phone's preview (preview.js): this slide, the next, every slide.
// - The pointer (owner 2026-11-15: "Drag on the phone's preview and a dot follows on the
//   TV"): press and drag on the big slide (the desk: also on its live miniature of the TV)
//   sends the place to POST /v1/cast/pointer, at most one every CAST_POINTER_GAP_MS and only
//   while dragging; the Worker rings it on to the TV and keeps nothing.
// - Speaker notes (owner 2026-11-15: "The converter would pull the notes out alongside the
//   slides, and they'd show only on the presenter's phone"): a PowerPoint this page sent comes
//   back with its notes sealed under the SAME key this page made to scramble it (kept here,
//   in memory only, by the slides' file id); the notes box under the phone's slide
//   (#slide-notes: the phone page only, never the desk or the TV) reads them once
//   (GET /v1/cast/files/:id/notes), opens them here and shows the slide's own.
// - "On the TV now": the state every 2 s while the page is visible (which is also what
//   makes the TV report), nothing while hidden, and it stops after 30 minutes with no
//   touch (the free plan's daily requests).
// worker/src/routes.md 10.18.

import * as R from './shared/classroomRemote.js';
import { CONNECT_WAIT_MS, canShareScreen, startSharing } from './shared/screenShare.js';
import {
  captureWords, errorWords, filePress, fileProblem, linkToCopy, shareWords, size, textPress, titleFromName, tvWords, videoFailed, videoPress,
  CONVERT_GIVE_UP_MS, CONVERT_POLL_MS, SLIDES_ACCEPT, convertWords, slidesChoice,
  clock, facebookPress, resultPress, volumeWords,
  clockPress, createSkew, timerPress,
  scripturePagesWords, scriptureItem,
  containRect, notesView, openNotes,
  LOCAL_FALLBACK_WORDS, localPdfBytes, localPdfName,
  slidesProgress,
} from './logic.js';
import { createLookup } from './bible/lookup.js';
import { attachAutocomplete } from './bible/autocomplete.js';
import { PENDING_MS, attachPointer, createPreview, fadeFrom } from './preview.js';
import { createPlan } from './plan.js';
import { checkPptx, checkWords } from './pptxcheck.js';

export const $ = (id) => /** @type {any} */ (document.getElementById(id));
/** Play an element's ease-in again (the page's motion; nothing under "reduce motion"). */
export const replay = (el, cls = 'm-again') => { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
export const setText = (el, text) => {
  if (!el || el.textContent === text) return;
  el.textContent = text;
  // A note or the TV line that changed eases in (never an emptied one).
  if (text && (el.classList.contains('note') || el.id === 'tv-main' || el.id === 'share-state')) replay(el);
};

/**
 * @param {{
 *   base: string, tuning?: Record<string, number>,
 *   path: (p: string) => string, headers: () => Record<string, string>, live: () => boolean,
 *   refused: (words: string, body: any, headers: Record<string, string>) => void, onState?: (body: any) => void, nav?: boolean,
 *   localConvert?: (file: File) => Promise<any>, downWords?: string, onIdle?: () => void, askBeforeLeaving?: boolean,
 *   planRich?: boolean, planThumb?: (entry: { id: string, item: any }) => Element | null,
 * }} conn  planRich = the desk's plan (drag, thumbnails, section menus); planThumb = a row's picture
 */
export function createControls(conn) {
  const TUNING = Object.assign({ pollMs: 2000, idleMs: 30 * 60 * 1000, timeoutMs: 12000, failuresBeforeWarning: 2 }, conn.tuning || {});
  const base = conn.base;
  // "Tap" on a phone, "Click" at the desk's mouse.
  const VERB = conn.verb || 'Tap';
  // Black's words (the visitor's phone: "Make the TV dark" / "Show the TV again").
  const BLACK_WORDS = conn.blackWords || ['Black', 'Show again'];
  let state = null; // { stage, now, screenOnline, plan }
  let failures = 0;
  let missed = false; // the last press never reached the Worker (its note goes once we are back)
  let pollTimer = 0;
  let lastTouch = Date.now();
  let sharing = null; // { pc, stop } while this page shares its screen
  let shareId = ''; // the stage button id of this page's share
  let shareStream = null;
  let pdfFile = null; // { file, title } the last PDF sent
  /** The plan section a slides job for the plan goes into (chosen before it starts; undefined = the last). @type {string | undefined} */
  let pdfSection;
  let converting = ''; // the id of the PowerPoint being made into slides
  let clipFile = null; // { file, title } the last video sent
  let preview = null;
  const skew = createSkew(); // the Worker's clock against this device's
  let timerTick = 0; // the countdown line's local redraw
  const pictures = []; // { file, url, title }
  /** The photo just tapped, shown here before the TV confirms it. @type {{ file: string, until: number } | null} */
  let picPending = null;
  let picked = null; // the YouTube result picked (conn.pickResults)
  /** Slides this page made from a PowerPoint: file id -> its key ('' = it came with no notes). Memory only. */
  const notesKeys = new Map();
  /** Opened notes by file id: a list, or 'loading' / 'failed'. */
  const notesOpen = new Map();
  /** The notes of the Cast slide drawn in the preview ('' = none). */
  let slideNotesText = '';

  /* ── Requests ── */

  function request(path, opts = {}) {
    const headers = { ...conn.headers() };
    const bytes = opts.body instanceof Uint8Array;
    if (opts.body !== undefined) headers['Content-Type'] = bytes ? 'application/octet-stream' : 'application/json';
    return fetch(base + conn.path(path), {
      method: opts.method || 'GET',
      headers,
      body: opts.body === undefined ? undefined : (bytes ? opts.body : JSON.stringify(opts.body)),
      cache: 'no-store',
      ...(opts.keepalive ? { keepalive: true } : {}),
      signal: AbortSignal.timeout ? AbortSignal.timeout(opts.timeoutMs || TUNING.timeoutMs) : undefined,
    }).then(
      (res) => res.json().then((b) => ({ ok: res.ok, status: res.status, body: b }), () => ({ ok: res.ok, status: res.status, body: null })),
      () => ({ ok: false, status: 0, body: null }),
    ).then((r) => {
      // Any 401 on a presenter call: this page is no longer connected to the TV.
      // (`passed` = Pass the remote handed the spot on: the page says so calmly, not as an error.)
      if (r.status === 401 && path !== '/v1/cast/join') conn.refused((r.body && r.body.error) || 'This page is no longer connected to the TV. Type the code on the TV again.', r.body, headers);
      return r;
    });
  }

  /* ── What's on the TV ── */

  function touch() {
    const wasIdle = Date.now() - lastTouch > TUNING.idleMs;
    lastTouch = Date.now();
    if (wasIdle && conn.live() && !document.hidden) poll();
  }

  async function poll() {
    clearTimeout(pollTimer);
    if (!conn.live() || document.hidden) return;
    if (Date.now() - lastTouch > TUNING.idleMs) {
      setText($('tv-sub'), `Paused while you were away. ${VERB} anywhere to see the TV again.`);
      if (conn.onIdle) conn.onIdle();
      return;
    }
    const sentAt = Date.now();
    const r = await request('/v1/cast/state');
    if (!conn.live()) return;
    if (r.ok && r.body) {
      failures = 0;
      skew.add(sentAt, Date.now(), r.body.serverNow);
      state = { stage: R.sanitizeStage(r.body.stage), now: R.sanitizeClassroomNow(r.body.now), screenOnline: r.body.screenOnline === true, plan: planUi.fromRead(r.body.plan !== undefined ? r.body.plan : R.planFromLineup(r.body.lineup), state && state.plan) };
      if (missed) { missed = false; setText($('press-note'), 'Connected again.'); }
      if (conn.onState) conn.onState(r.body);
      // Someone else put something up over this page's share: stop sending the picture.
      if (shareId && !(state.stage.show && state.stage.show.button.id === shareId)) endShareHere('Your screen was replaced by something else on the TV.');
    } else if (r.status !== 401) {
      failures += 1;
    }
    render();
    pollTimer = setTimeout(poll, TUNING.pollMs);
  }

  function stopPolling() { clearTimeout(pollTimer); }

  function render() {
    if (!state) return;
    const offline = failures >= TUNING.failuresBeforeWarning;
    const w = offline
      ? { main: 'Not reaching the TV right now.', sub: navigator.onLine === false ? 'This device is offline.' : 'Trying again…', online: false }
      : tvWords(state, { short: conn.nav === true, at: Date.now() + skew.offset(), plan: state.plan });
    // A countdown up: its time left is redrawn here twice a second (no request), until it is down.
    const counting = Boolean(state.stage.show && state.stage.show.button.kind === 'timer');
    if (counting && !timerTick) timerTick = setInterval(render, 500);
    if (!counting && timerTick) { clearInterval(timerTick); timerTick = 0; }
    const black = state.stage.black === true;
    // Slides: the preview says which slide (no second "Page 2 of 9" line above it).
    if (!offline && w.online && !black && state.stage.show && (state.stage.show.button.kind === 'pdf' || state.stage.show.button.kind === 'scripture')) w.sub = '';
    setText($('tv-main'), w.main);
    setText($('tv-sub'), w.sub);
    $('tv').dataset.online = String(w.online);
    $('tv').dataset.black = String(black);
    setText($('btn-black'), black ? BLACK_WORDS[1] : BLACK_WORDS[0]);
    $('btn-black').setAttribute('aria-pressed', String(black));
    const shown = state.stage.show ? state.stage.show.button : null;
    const kind = shown ? shown.kind : '';
    $('ctl-video').hidden = !R.CLASSROOM_PLAYABLE_KINDS.includes(kind) || videoFailed(state.stage, state.now);
    // Scripture on the TV: the page that is up, and Back / Next through its pages.
    $('ctl-pages').hidden = kind !== 'scripture';
    if (kind === 'scripture') {
      const count = shown.pages.length;
      const at = Math.min(state.stage.show.page, count);
      const key = `${shown.id}@${at}`;
      if ($('ctl-pages').dataset.key !== key) { $('ctl-pages').dataset.key = key; drawVerses($('pages-text'), shown.pages[at - 1]); }
      setText($('pages-label'), `${shown.label} · page ${at} of ${count}`);
      $('pages-back').disabled = at <= 1;
      $('pages-next').disabled = at >= count;
    }
    if (preview) {
      if (kind === 'pdf') preview.show(shown.file, state.stage.show.page, state.now && state.now.button === shown.id ? state.now.pages || 0 : 0, shown);
      // A Cast slide (KVBC Awana 12): drawn by the renderer, read again when the TV reports a newer rev.
      else if (kind === 'slide') { preview.showSlide(shown, state.now && state.now.button === shown.id ? state.now.rev || 0 : 0, state.stage.show.build || 0); drawSlideNotes(); }
      else { preview.hide(); if ($('slide-notes')) $('slide-notes').hidden = true; }
    }
    drawPhotos();
    $('btn-down').hidden = !shown;
    setText($('btn-down'), shown && shown.id === shareId ? 'Stop sharing' : conn.downWords || 'Take it down');
    const video = state.now && shown && state.now.button === shown.id ? state.now.video : null;
    setText($('btn-play'), video && video.paused ? 'Play' : 'Pause');
    setText($('btn-mute'), video && video.muted ? 'Unmute' : 'Mute');
    if ($('vol-level')) setText($('vol-level'), volumeWords(video));
    $('btn-mute').dataset.op = video && video.muted ? 'unmute' : 'mute';
    for (const t of document.querySelectorAll('.thumb')) t.setAttribute('aria-pressed', String(Boolean(shown && shown.file && (picPending ? picPending.file : shown.file) === t.dataset.file)));
    planUi.render();
  }

  /* ── Presses ── */

  async function press(action, data, said) {
    touch();
    setText($('press-note'), 'Sending…');
    const r = await request('/v1/cast/press', { method: 'POST', body: { action, ...(data ? { data } : {}) } });
    if (r.status === 401) return null;
    missed = r.status === 0;
    if (r.ok) setText($('press-note'), r.body && r.body.screenOnline === false ? `${said}. The TV will show it when it answers.` : said);
    else setText($('press-note'), errorWords(r.status, r.body));
    poll();
    return r;
  }

  /* ── The slides' pointer ── */

  /** Slides on the TV and the TV not black: the pointer has something to point at. */
  function pointing() {
    const shown = state && state.stage.show ? state.stage.show.button : null;
    return Boolean(shown && (shown.kind === 'pdf' || shown.kind === 'slide') && !state.stage.black);
  }

  /** One place on its way to the TV (the preview's throttle sends the newest only). */
  async function point(p) {
    if (!pointing()) return;
    const r = await request('/v1/cast/pointer', { method: 'POST', body: p, timeoutMs: 4000 });
    if (r.status === 429) setText($('press-note'), errorWords(r.status, r.body));
  }

  /* ── The plan (plan.js; KVBC Awana 12: the line-up became "a plan with sections") ── */

  const planUi = createPlan({
    $, setText, conn, verb: VERB, request, touch, poll, errorWords, fetchPdf,
    getState: () => state,
    render: () => render(),
  });

  /** An item press (what Show would send) added to the plan instead. @param {any} out @param {string} [title] @param {Element | null} [anchor] @param {string | null} [sectionId] */
  function addToPlan(out, title, anchor = null, sectionId = undefined) {
    return planUi.add(out, title, anchor, sectionId);
  }

  /** The choices list: one open at a time (a navigation pane: one always open). */
  function onChoice(e) {
    const btn = e.target.closest('.choice');
    if (!btn) return;
    const open = conn.nav ? true : btn.getAttribute('aria-expanded') !== 'true';
    for (const b of document.querySelectorAll('.choice')) {
      const mine = b === btn && open;
      b.setAttribute('aria-expanded', String(mine));
      if (conn.nav) { if (mine) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
      const panel = $(b.getAttribute('aria-controls'));
      if (mine) { panel.classList.remove('is-closing'); panel.hidden = false; }
      else if (!panel.hidden) closePanel(panel);
    }
  }

  /** A choice closing: its fade-up plays, then it hides (at once with motion off, or in a navigation pane). */
  function closePanel(panel) {
    const reduce = conn.nav || matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { panel.hidden = true; return; }
    panel.classList.add('is-closing');
    setTimeout(() => { if (panel.classList.contains('is-closing')) { panel.hidden = true; panel.classList.remove('is-closing'); } }, 170);
  }

  /** What each form would send: the same press goes up now, or into the plan. */
  const FORMS = {
    video: () => videoPress({ link: $('video-link').value, title: $('video-title').value }, R),
    fb: () => facebookPress({ link: $('fb-link').value, title: $('fb-title').value }, R),
    text: () => {
      const look = document.querySelector('input[name="look"]:checked');
      return textPress({ heading: $('text-heading').value, text: $('text-body').value, look: look ? look.value : 'page' }, R);
    },
    timer: () => timerPress({ minutes: $('timer-min').value, seconds: $('timer-sec').value, title: $('timer-title').value }, R),
    clock: () => clockPress(R),
    scripture: () => lookUpScripture(),
  };
  const CLEARS = { video: ['video-link', 'video-title'], fb: ['fb-link', 'fb-title'] };

  /** "Add to the plan" beside a form's own send (data-plan names the form). */
  async function addForm(e) {
    const b = e.target.closest('[data-plan]');
    if (!b || !FORMS[b.dataset.plan]) return;
    const out = await FORMS[b.dataset.plan]();
    if (!out.ok) { setText($('plan-note'), out.error); $('plan-note').classList.add('bad'); setText($('press-note'), out.error); return; }
    // The section menu sits by the button (the desk's: by its split button, the menu closes).
    addToPlan(out, '', b.closest('.split') || b).then((ok) => { if (ok) for (const id of CLEARS[b.dataset.plan] || []) $(id).value = ''; });
  }

  function sendVideo(e) {
    e.preventDefault();
    const out = FORMS.video();
    if (!out.ok) { setText($('press-note'), out.error); return; }
    press(out.press.action, out.press.data, 'The video is going up').then((r) => { if (r && r.ok) { $('video-link').value = ''; $('video-title').value = ''; } });
  }

  /* ── YouTube search (the Worker asks YouTube with the church's key) ── */

  async function searchYouTube(e) {
    e.preventDefault();
    touch();
    const q = $('yt-q').value.trim();
    const note = $('yt-note');
    const list = $('yt-results');
    note.classList.remove('bad');
    if (!q) { setText(note, 'Type something to search for.'); return; }
    setText(note, 'Searching…');
    const r = await request(`/v1/cast/youtube?q=${encodeURIComponent(q)}`, { timeoutMs: 15000 });
    if (r.status === 401) return;
    if (!r.ok || !r.body) { setText(note, errorWords(r.status, r.body)); note.classList.add('bad'); return; }
    const results = Array.isArray(r.body.results) ? r.body.results : [];
    list.textContent = '';
    picked = null;
    setText(note, results.length ? (conn.pickResults ? `${VERB} the one you want.` : `${VERB} one to play it on the TV.`) : 'Nothing found. Try other words.');
    for (const [i, v] of results.entries()) {
      if (!R.youtubeIdFrom(v.youtube)) continue;
      const li = document.createElement('li');
      li.style.setProperty('--i', String(i));
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'result';
      const img = document.createElement('img');
      img.src = `https://i.ytimg.com/vi/${v.youtube}/mqdefault.jpg`;
      img.alt = '';
      img.loading = 'lazy';
      const words = document.createElement('div');
      const t = document.createElement('b');
      t.textContent = String(v.title || 'YouTube video');
      const sub = document.createElement('span');
      sub.textContent = [String(v.channel || ''), v.seconds ? clock(v.seconds) : ''].filter(Boolean).join(' · ');
      words.append(t, sub);
      b.append(img, words);
      const v1 = { youtube: v.youtube, title: String(v.title || '').slice(0, R.CLASSROOM_TITLE_MAX), seconds: Number(v.seconds) || 0 };
      if (conn.pickResults) {
        // Picked, not played: the page's own button then adds it or shows it (sendPicked).
        b.setAttribute('aria-pressed', 'false');
        b.addEventListener('click', () => {
          picked = v1;
          for (const o of list.querySelectorAll('.result')) o.setAttribute('aria-pressed', String(o === b));
        });
        li.append(b);
        list.append(li);
        continue;
      }
      b.addEventListener('click', () => {
        const out = resultPress({ youtube: v.youtube, title: String(v.title || '').slice(0, R.CLASSROOM_TITLE_MAX), seconds: Number(v.seconds) || 0 }, R);
        if (!out.ok) { setText($('press-note'), out.error); return; }
        press(out.press.action, out.press.data, 'The video is going up');
      });
      // Beside it: into the plan instead (nothing goes on the TV). Its length comes along (the plan's rough minutes).
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'quiet result-add';
      add.textContent = 'Add to the plan';
      add.setAttribute('aria-label', `Add ${String(v.title || 'this video')} to the plan`);
      add.addEventListener('click', () => addToPlan(resultPress({ youtube: v.youtube, title: String(v.title || '').slice(0, R.CLASSROOM_TITLE_MAX), seconds: Number(v.seconds) || 0 }, R), '', add));
      li.append(b, add);
      list.append(li);
    }
  }

  /** The picked result (conn.pickResults): on the TV now ('tv') or onto the plan ('plan'). False when none is picked. @param {'tv'|'plan'} dest */
  function sendPicked(dest) {
    if (!picked) return false;
    const out = resultPress(picked, R);
    if (!out.ok) { setText($('press-note'), out.error); return true; }
    if (dest === 'tv') press(out.press.action, out.press.data, 'The video is going up');
    else addToPlan(out, '', null);
    return true;
  }

  function sendFacebook(e) {
    e.preventDefault();
    const out = FORMS.fb();
    if (!out.ok) { setText($('press-note'), out.error); return; }
    press(out.press.action, out.press.data, 'The Facebook video is going up').then((r) => { if (r && r.ok) { $('fb-link').value = ''; $('fb-title').value = ''; } });
  }

  /* ── A video file: sent in ~1 MB parts, then played ── */

  async function sendClip(e) {
    touch();
    const forPlan = e.target.dataset.dest === 'plan';
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    // Which section first (a small menu when the plan has more than one), then the upload.
    const section = forPlan ? await planUi.chooseSection(e.target.closest('label, .split') || e.target) : undefined;
    if (section === null) return;
    const note = $('clip-note');
    note.classList.remove('bad');
    // A phone may report no type for a .mov: go by the name.
    const type = file.type || (/\.mov$/i.test(file.name) ? 'video/quicktime' : /\.webm$/i.test(file.name) ? 'video/webm' : /\.(mp4|m4v)$/i.test(file.name) ? 'video/mp4' : '');
    const typed = type === file.type ? file : new File([file], file.name, { type });
    const problem = fileProblem(typed, 'clip', R);
    if (problem) { setText(note, problem); note.classList.add('bad'); return; }
    const done = await upload(typed, (w) => setText(note, w));
    if (!done) { note.classList.add('bad'); return; }
    if (forPlan) {
      setText(note, '');
      await addToPlan(filePress(done, titleFromName(file.name), R), titleFromName(file.name) || 'The video', null, section);
      return;
    }
    clipFile = { file: done, title: titleFromName(file.name) };
    setText(note, '');
    setText($('clip-ready-words'), `${clipFile.title || 'Video'} · ${size(done.bytes || file.size)}`);
    $('clip-ready').hidden = false;
    showClip();
  }

  function showClip() {
    if (!clipFile) return;
    const out = filePress(clipFile.file, clipFile.title, R);
    if (!out.ok) { setText($('press-note'), out.error); return; }
    press(out.press.action, out.press.data, 'The video is going up');
  }

  function sendText(e) {
    e.preventDefault();
    const out = FORMS.text();
    if (!out.ok) { setText($('press-note'), out.error); return; }
    press(out.press.action, out.press.data, 'The text is going up');
  }

  /* ── Scripture by reference (owner 2026-11-29: a version list, KJV first; autocomplete;
     separate verses and across chapters; the ESV through the Worker) ── */

  // This visit's last pick (sessionStorage: gone with the tab).
  const VERSION_KEY = 'awanaScriptureVersion.v1';
  const lookup = createLookup({
    base: new URL('./bible/', import.meta.url),
    esv: (q) => request(`/v1/scripture/esv?q=${encodeURIComponent(q)}`),
  });
  let looked = null; // { key, out } the last reference looked up
  let lookTimer = null;

  const version = () => ($('sc-ver') && R.SCRIPTURE_VERSIONS.some((v) => v.id === $('sc-ver').value) ? $('sc-ver').value : R.CAST_SCRIPTURE_VERSION);

  /** A page of verses into an element: each verse number small, the words after it. */
  function drawVerses(el, text) {
    el.replaceChildren(...R.scriptureRuns(text).map((r) => {
      if (r.n) { const n = document.createElement('sup'); n.className = 'vn'; n.textContent = r.n; return n; }
      return document.createTextNode(`${r.t} `);
    }));
  }

  /** The ESV's notice and link show while the ESV is picked (Crossway's terms). */
  function drawVersion() {
    const esv = version() === 'ESV';
    if ($('sc-notice')) $('sc-notice').hidden = !esv;
    try { sessionStorage.setItem(VERSION_KEY, version()); } catch { /* fine */ }
    lookup.indexFor(version()).catch(() => {});
  }

  /**
   * The typed reference looked up in the picked version, previewed. The press to send, or
   * the problem in words. `quiet`: while typing (no "Looking it up…", a bad reference says nothing).
   */
  async function lookUpScripture(quiet = false) {
    touch();
    const text = $('sc-ref').value.trim();
    const key = `${version()}|${text}`;
    if (looked && looked.key === key) return looked.out;
    const note = $('sc-note');
    const fail = (error) => {
      $('sc-preview').hidden = true;
      looked = null;
      if (!quiet) { setText(note, error); note.classList.add('bad'); }
      return { ok: false, error };
    };
    if (!text) return fail('Type a verse, like John 3:16.');
    note.classList.remove('bad');
    if (!quiet) setText(note, 'Looking it up…');
    const found = await lookup.look(text, version());
    if (`${version()}|${$('sc-ref').value.trim()}` !== key) return { ok: false, error: '' }; // typed on meanwhile
    const out = scriptureItem(found, R);
    if (!out.ok) return fail(out.error);
    const item = out.press.data.item;
    setText(note, '');
    setText($('sc-label'), item.label);
    drawVerses($('sc-text'), item.pages.join(' '));
    setText($('sc-count'), scripturePagesWords(item.pages.length));
    $('sc-preview').hidden = false;
    looked = { key, out };
    return out;
  }

  /** The live preview: looked up as someone pauses typing (the ESV, a Worker request, waits longer). */
  function previewSoon() {
    clearTimeout(lookTimer);
    if (looked && looked.key !== `${version()}|${$('sc-ref').value.trim()}`) { looked = null; $('sc-preview').hidden = true; }
    lookTimer = setTimeout(() => { lookUpScripture(true); }, version() === 'ESV' ? 900 : 350);
  }

  function wireScripture() {
    const sel = $('sc-ver');
    if (sel && !sel.options.length) {
      for (const v of R.SCRIPTURE_VERSIONS) {
        const o = document.createElement('option');
        o.value = v.id;
        o.textContent = `${v.id} · ${v.name}`;
        sel.append(o);
      }
      let saved = null;
      try { saved = sessionStorage.getItem(VERSION_KEY); } catch { saved = null; }
      sel.value = R.SCRIPTURE_VERSIONS.some((v) => v.id === saved) ? saved : R.CAST_SCRIPTURE_VERSION;
      sel.addEventListener('change', () => { drawVersion(); looked = null; $('sc-preview').hidden = true; if ($('sc-ref').value.trim()) previewSoon(); });
    }
    drawVersion();
    attachAutocomplete({ input: $('sc-ref'), list: $('sc-suggest'), hint: $('sc-hint'), index: () => lookup.loadedIndex(version()), onPick: previewSoon });
    $('sc-ref').addEventListener('input', previewSoon);
  }

  async function sendScripture(e) {
    e.preventDefault();
    clearTimeout(lookTimer);
    const out = await lookUpScripture();
    if (!out.ok) return;
    press(out.press.action, out.press.data, `${out.press.data.item.label} is going up`);
  }

  /* ── A countdown and the clock ── */

  /** A quick pick (1, 2, 5, 10, 15 min) fills the fields; the picks show which one they hold. */
  function markPicks() {
    const exact = $('timer-sec').value === '0' ? $('timer-min').value.trim() : '';
    for (const b of $('timer-picks').querySelectorAll('[data-min]')) b.setAttribute('aria-pressed', String(b.dataset.min === exact));
  }

  function pickTimer(e) {
    const b = e.target.closest('[data-min]');
    if (!b) return;
    $('timer-min').value = b.dataset.min;
    $('timer-sec').value = '0';
    markPicks();
  }

  function sendTimer(e) {
    e.preventDefault();
    const out = FORMS.timer();
    if (!out.ok) { setText($('press-note'), out.error); return; }
    press(out.press.action, out.press.data, 'The countdown is going up');
  }

  function sendClock() {
    const out = clockPress(R);
    if (!out.ok) { setText($('press-note'), out.error); return; }
    press(out.press.action, out.press.data, 'The clock is going up');
  }

  /* ── Files: sent in parts, then put up with one press ── */

  async function upload(file, say, onSent = () => {}) {
    say(`Sending ${size(file.size)}…`);
    const start = await request('/v1/cast/files', { method: 'POST', body: { type: file.type, bytes: file.size, name: file.name } });
    if (!start.ok || !start.body) { say(errorWords(start.status, start.body)); return null; }
    const { id, parts, partBytes } = start.body;
    const bytes = new Uint8Array(await file.arrayBuffer());
    for (let n = 0; n < parts; n += 1) {
      let r = null;
      for (let tries = 0; tries < 3; tries += 1) {
        r = await request(`/v1/cast/files/${id}/${n}`, { method: 'PUT', body: bytes.subarray(n * partBytes, (n + 1) * partBytes), timeoutMs: 30000 });
        if (r.ok || r.status === 401) break;
      }
      if (!r || !r.ok) { if (r && r.status !== 401) say('The upload stopped (the internet?). Try again.'); return null; }
      if (parts > 1) say(`Sending… ${Math.round(((n + 1) / parts) * 100)}%`);
      onSent((n + 1) / parts);
    }
    const fin = await request(`/v1/cast/files/${id}/done`, { method: 'POST', body: {} });
    if (!fin.ok || !fin.body) { say(errorWords(fin.status, fin.body)); return null; }
    return fin.body;
  }

  async function addPictures(e) {
    touch();
    const forPlan = e.target.dataset.dest === 'plan';
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length) return;
    // One section for all of them (a small menu when the plan has more than one).
    const section = forPlan ? await planUi.chooseSection(e.target.closest('label, .split') || e.target) : undefined;
    if (section === null) return;
    const note = $('pic-note');
    const say = (w) => setText(note, w);
    note.classList.remove('bad');
    let added = 0;
    const left = []; // the ones that did not go, and why (said at the end: the next one's progress hid it)
    for (const [i, file] of files.entries()) {
      const problem = fileProblem(file, 'image', R);
      if (problem) { left.push(`${file.name}: ${problem}`); continue; }
      let last = '';
      const done = await upload(file, (w) => { last = w; say(files.length > 1 ? `Picture ${i + 1} of ${files.length}. ${w}` : w); });
      if (!done) { if (!conn.live()) return; left.push(`${file.name}: ${last}`); continue; }
      const pic = { file: done, url: URL.createObjectURL(file), title: titleFromName(file.name) };
      if (forPlan && !(await addToPlan(filePress(done, pic.title, R), pic.title || 'A picture', null, section))) { note.classList.add('bad'); continue; }
      pictures.push(pic);
      $('thumbs').append(thumb(pic));
      added += 1;
    }
    if (left.length) {
      say(`${added ? `${added} ready. ` : ''}${left.length === 1 ? left[0] : `${left.length} did not go up. ${left[0]}`}`);
      note.classList.add('bad');
    } else if (added && !note.classList.contains('bad')) {
      if (forPlan) say(added === 1 ? 'Added to the plan.' : `${added} added to the plan.`);
      else say(added === 1 ? `Ready. ${VERB} it to show it on the TV.` : `${added} ready. ${VERB} one to show it on the TV.`);
    }
    render();
  }

  /* ── Photos: the one on the TV, with Back and Next through the ones chosen here (2026-12-22) ── */

  /** Where the photo on the TV sits among this page's own, or -1 (none, or another device's). */
  function photoAt() {
    const shown = state && state.stage.show ? state.stage.show.button : null;
    if (!shown || shown.kind !== 'image') { picPending = null; return -1; }
    if (picPending && (Date.now() > picPending.until || shown.file === picPending.file)) picPending = null;
    const file = picPending ? picPending.file : shown.file;
    return pictures.findIndex((p) => p.file.id === file);
  }

  /** The photo `dir` from the one up, or null. One put up from the plan has none: there Next is the plan's. */
  function photoBeside(dir) {
    const at = photoAt();
    const plan = state && state.plan;
    if (at < 0 || (plan && plan.button && plan.button === state.stage.show.button.id && !picPending)) return null;
    return pictures[at + dir] || null;
  }

  function showPhoto(pic) {
    const out = filePress(pic.file, pic.title, R);
    if (!out.ok) { setText($('press-note'), out.error); return; }
    const mine = { file: pic.file.id, until: Date.now() + PENDING_MS };
    if (photoAt() >= 0) picPending = mine;
    press(out.press.action, out.press.data, 'The picture is going up').then((r) => {
      if (r && !r.ok && picPending === mine) { picPending = null; render(); }
    });
    render();
  }

  /** The presenter's page only (the desk has the TV's own picture): the photo up, and the row under it. */
  function drawPhotos() {
    // First, on the desk too: it lets go of a tapped photo once the TV has it, so the small
    // pictures mark what is really up.
    const at = photoAt();
    const box = $('ctl-pics');
    if (!box) return;
    const img = $('pic-now');
    box.hidden = at < 0;
    if (at < 0) { delete img.dataset.file; return; }
    const row = $('pic-row');
    row.hidden = pictures.length < 2;
    for (let i = row.childElementCount; i < pictures.length; i += 1) row.append(thumb(pictures[i]));
    $('pic-label').hidden = pictures.length < 2;
    setText($('pic-label'), `Photo ${at + 1} of ${pictures.length}`);
    const { url, file: { id } } = pictures[at];
    if (img.dataset.file === id) return;
    const first = !img.dataset.file;
    img.dataset.file = id;
    // Decoded first, so the old photo stays until the new one can be drawn.
    const next = new Image();
    next.src = url;
    next.decode().catch(() => {}).then(() => {
      if (img.dataset.file !== id) return;
      if (!first) fadeFrom(img);
      img.src = url;
    });
    const el = row.children[at];
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }

  function thumb(pic) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'thumb';
    b.style.setProperty('--i', String(pictures.length % 8));
    b.dataset.file = pic.file.id;
    b.setAttribute('aria-pressed', 'false');
    b.setAttribute('aria-label', `Show ${pic.title || 'this picture'} on the TV`);
    const img = document.createElement('img');
    img.src = pic.url;
    img.alt = '';
    b.append(img);
    b.addEventListener('click', () => showPhoto(pic));
    return b;
  }

  async function sendPdfFile(e) {
    touch();
    const dest = e.target.dataset.dest === 'plan' ? 'plan' : 'tv';
    let file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (dest === 'plan') {
      // Which section first (one slides job at a time: kept until the slides are in).
      const section = await planUi.chooseSection(e.target.closest('label, .split') || e.target);
      if (section === null) return;
      pdfSection = section;
    }
    const note = $('pdf-note');
    note.classList.remove('bad');
    const choice = slidesChoice(file, R);
    if (!choice.ok) { setText(note, choice.error); note.classList.add('bad'); return; }
    setText(note, '');
    // The PowerPoint check (owner 2026-12-02): a .pptx is read here while it goes; its report
    // shows once the slides are ready. Anything else is not checked (and an old report goes).
    startCheck(choice.kind === 'pptx' ? file : null);
    if (choice.kind === 'pptx') {
      // The desk: the lobby computer's own PowerPoint first (owner 2026-11-29); the phone has
      // no localConvert and goes to the cloud as ever.
      const made = typeof conn.localConvert === 'function' ? await convertHere(file, dest) : null;
      if (!made) { await convertPptx(file, dest); return; }
      file = made;
    } else {
      slidesStart('pdf', file, dest);
    }
    let said = '';
    const done = await upload(file, (w) => { said = w; }, (f) => slidesSet({ phase: 'send', sent: f }));
    if (!done) { slidesFail(said || 'The slides did not send. Try again.'); return; }
    if (preview) preview.remember(done.id, file);
    pdfReady(done, titleFromName(file.name), dest);
  }

  /**
   * The desk only: the lobby computer's PowerPoint makes the PDF (conn.localConvert, the
   * app's convertSlides). The PDF as a File, then sent exactly as a chosen PDF; null for
   * anything else (refused, threw, not a PDF, too big), and the cloud is tried instead.
   * @param {File} file
   */
  async function convertHere(file, dest = 'tv') {
    slidesStart('here', file, dest);
    slidesSet({ phase: 'make' });
    let result = null;
    try { result = await conn.localConvert(file); } catch { result = null; }
    const pdf = localPdfBytes(result);
    const made = pdf ? new File([pdf], localPdfName(file.name), { type: 'application/pdf' }) : null;
    if (made && !fileProblem(made, 'pdf', R)) { slidesSet({ phase: 'send', sent: 0 }); if (check) check.where = 'lobby'; return made; }
    // The cloud takes over: the card starts again on its steps, and says why.
    slidesStart('cloud', file, dest, LOCAL_FALLBACK_WORDS);
    return null;
  }

  /* ── Slides progress (owner 2026-11-29: "give good updates and progress bars when a
     PowerPoint file is uploaded. Users should not be questioning what is going on"): one card
     under the slides picker, its steps and bar from logic.js slidesProgress, redrawn locally
     each second while the slides are being made (never a request of its own). ── */

  let slides = null; // { flow, phase, sent, began, where, error, failedAt, name, bytes, dest, notice }
  let slidesTick = 0;
  let slidesHide = 0;

  function slidesStart(flow, file, dest, notice = '') {
    clearTimeout(slidesHide);
    slides = { flow, phase: flow === 'pdf' ? 'send' : 'prepare', sent: 0, began: 0, where: '', error: '', failedAt: '', name: file.name || 'Slides', bytes: file.size || 0, dest, notice };
    if (!notice) setText($('pdf-note'), '');
    drawSlides();
  }

  function slidesSet(patch) {
    if (!slides) return;
    if (patch.phase === 'make' && slides.phase !== 'make') slides.began = Date.now();
    Object.assign(slides, patch);
    drawSlides();
  }

  function slidesFail(words) {
    if (!slides) { setText($('pdf-note'), words); $('pdf-note').classList.add('bad'); return; }
    slidesSet({ failedAt: slides.phase === 'failed' ? slides.failedAt : slides.phase, phase: 'failed', error: words });
  }

  function drawSlides() {
    const box = $('pdf-progress');
    if (!box || !slides) return;
    const v = slidesProgress({ ...slides, seconds: slides.began ? (Date.now() - slides.began) / 1000 : 0 });
    box.hidden = false;
    box.dataset.tone = v.tone;
    const head = document.createElement('div');
    head.className = 'sp-head';
    const name = document.createElement('b');
    name.textContent = slides.name;
    const pct = document.createElement('span');
    pct.className = 'sp-pct';
    pct.textContent = v.tone === 'bad' ? 'Stopped' : `${v.percent}%`;
    head.append(name, pct);
    const bar = document.createElement('div');
    bar.className = 'sp-bar';
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', 'Slides progress');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    bar.setAttribute('aria-valuenow', String(v.percent));
    const fill = document.createElement('i');
    fill.style.width = `${v.percent}%`;
    bar.append(fill);
    const list = document.createElement('ol');
    list.className = 'sp-steps';
    for (const st of v.steps) {
      const li = document.createElement('li');
      li.dataset.state = st.state;
      const ic = document.createElement('span');
      ic.className = 'sp-ic';
      ic.setAttribute('aria-hidden', 'true');
      const t = document.createElement('span');
      t.className = 'sp-t';
      t.textContent = st.label;
      li.append(ic, t);
      if (st.detail) { const d = document.createElement('span'); d.className = 'sp-d'; d.textContent = st.detail; li.append(d); }
      list.append(li);
    }
    box.replaceChildren(head, bar, list);
    setText($('pdf-progress-line'), v.line);
    $('pdf-progress-line').dataset.tone = v.tone;
    const making = slides.phase === 'make';
    if (making && !slidesTick) slidesTick = setInterval(drawSlides, 1000);
    if (!making && slidesTick) { clearInterval(slidesTick); slidesTick = 0; }
    if (slides.phase === 'done') {
      clearTimeout(slidesHide);
      slidesHide = setTimeout(() => { box.hidden = true; setText($('pdf-progress-line'), ''); slides = null; }, 12000);
    }
  }

  /* ── The PowerPoint check (owner 2026-12-02; pptxcheck.js): read in this browser while the file
     goes, the report shown once the slides are ready. Nothing extra is ever uploaded for it. ── */

  /** @type {{ report: Promise<any>, where: string } | null} */
  let check = null;

  /** A .pptx starts its check (anything else: none, and the last report goes). @param {File | null} file */
  function startCheck(file) {
    const can = file && /\.pptx$/i.test(file.name || '') && typeof DecompressionStream === 'function';
    check = can ? { report: file.arrayBuffer().then((b) => checkPptx(new Uint8Array(b))).catch(() => null), where: '' } : null;
    drawCheck(null);
  }

  /** The slides are ready: the report, if the file was read. */
  async function finishCheck() {
    const c = check;
    check = null;
    if (!c) return;
    const r = await c.report;
    if (r && r.slides) drawCheck(checkWords(r, { where: c.where }));
  }

  /** The report card (#pdf-check): the head, then only what matters. @param {ReturnType<typeof checkWords> | null} v */
  function drawCheck(v) {
    const box = $('pdf-check');
    if (!box) return;
    box.hidden = !v;
    if (!v) return;
    box.dataset.ok = String(v.ok);
    $('pdf-check-head').textContent = v.head;
    const list = $('pdf-check-list');
    list.replaceChildren(...v.lines.map((l) => {
      const li = document.createElement('li');
      li.dataset.kind = l.kind;
      li.textContent = l.text;
      return li;
    }));
    if (v.ok) {
      const li = document.createElement('li');
      li.dataset.kind = 'ok';
      li.textContent = 'Everything in it carried over.';
      list.append(li);
    }
  }

  /* ── A PowerPoint: scrambled here, made into slides by the GitHub job ── */

  /** The file scrambled with a fresh key: 12-byte IV + AES-256-GCM ciphertext, and the key (base64url). @param {File} file */
  async function scramble(file) {
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, await file.arrayBuffer()));
    const out = new Uint8Array(12 + ct.length);
    out.set(iv);
    out.set(ct, 12);
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key));
    const b64 = btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return { bytes: out, key: b64 };
  }

  async function convertPptx(file, dest = 'tv') {
    const note = $('pdf-note');
    // Progress words go to the card; only a failure is said (in the card, or the note without one).
    const say = (w, bad) => { if (bad) slidesFail(w); else if (!$('pdf-progress')) { setText(note, w); note.classList.remove('bad'); } };
    if (converting) { setText(note, 'Slides are already being made from another file. Wait for them first.'); note.classList.add('bad'); return; }
    if (!slides || slides.flow !== 'cloud' || slides.phase !== 'prepare') slidesStart('cloud', file, dest);
    say(convertWords('uploading'));
    const { bytes, key } = await scramble(file);
    slidesSet({ phase: 'send', sent: 0 });
    const start = await request('/v1/cast/convert', { method: 'POST', body: { bytes: bytes.length, name: file.name } });
    if (!start.ok || !start.body) { if (start.status !== 401) say(errorWords(start.status, start.body), true); return; }
    const { id, parts, partBytes } = start.body;
    converting = id;
    try {
      for (let n = 0; n < parts; n += 1) {
        let r = null;
        for (let tries = 0; tries < 3; tries += 1) {
          r = await request(`/v1/cast/convert/${id}/${n}`, { method: 'PUT', body: bytes.subarray(n * partBytes, (n + 1) * partBytes), timeoutMs: 30000 });
          if (r.ok || r.status === 401) break;
        }
        if (!r || !r.ok) { if (r && r.status !== 401) say('The upload stopped (the internet?). Try again.', true); return; }
        if (parts > 1) say(`Sending the PowerPoint… ${Math.round(((n + 1) / parts) * 100)}%`);
        slidesSet({ sent: (n + 1) / parts });
      }
      const go = await request(`/v1/cast/convert/${id}/start`, { method: 'POST', body: { key } });
      if (!go.ok) { if (go.status !== 401) say(errorWords(go.status, go.body), true); return; }
      const began = Date.now();
      slidesSet({ phase: 'make', where: go.body && go.body.where ? go.body.where : '' });
      say(convertWords('converting', '', 0));
      for (;;) {
        await new Promise((r) => setTimeout(r, CONVERT_POLL_MS));
        if (!conn.live() || converting !== id) return;
        const seconds = Math.round((Date.now() - began) / 1000);
        // Asked first, then given up: a phone that slept through the wait finds its slides ready.
        const st = await request(`/v1/cast/convert/${id}`);
        const late = Date.now() - began > CONVERT_GIVE_UP_MS;
        if (st.status === 401) return;
        if (!st.ok || !st.body) { if (st.status === 404) { say(convertWords('failed', 'convert'), true); return; } if (late) { say(convertWords('gave-up'), true); return; } continue; }
        if (st.body.status === 'done' && st.body.file) {
          // The notes (if any) were sealed with this very key: kept for this file, memory only.
          if (st.body.file.id) notesKeys.set(st.body.file.id, st.body.notes === true ? key : '');
          if (check) check.where = st.body.where === 'lobby' || (slides && slides.where === 'lobby') ? 'lobby' : 'cloud';
          pdfReady(st.body.file, titleFromName(file.name), dest);
          return;
        }
        if (st.body.status === 'failed') { say(convertWords('failed', st.body.error), true); return; }
        if (late) { say(convertWords('gave-up'), true); return; }
        // Where the slides are being made (the Worker says: the lobby computer, or the cloud).
        if (st.body.where === 'lobby' || st.body.where === 'cloud') slidesSet({ where: st.body.where, notice: st.body.fallback === true ? 'The lobby computer could not, so the cloud is making them.' : slides && slides.notice });
        say(convertWords(st.body.status, '', seconds));
      }
    } finally {
      if (converting === id) converting = '';
    }
  }

  /* ── Speaker notes (the phone page only) ── */

  /** The notes box under the slide, for the slide the preview shows. @param {string} file @param {number} page */
  function drawNotes(file, page) {
    const box = $('slide-notes');
    if (!box) return;
    if (!notesKeys.has(file)) { box.hidden = true; return; }
    const key = notesKeys.get(file);
    if (key && !notesOpen.has(file)) {
      notesOpen.set(file, 'loading');
      loadNotes(file, key).then((list) => { notesOpen.set(file, list || 'failed'); render(); });
    }
    const v = notesView(key ? notesOpen.get(file) : 'none', page);
    box.hidden = false;
    box.dataset.empty = String(v.empty);
    if ($('notes-where').textContent !== v.where) $('notes-where').textContent = v.where;
    if ($('notes-text').textContent !== v.text) {
      $('notes-text').textContent = v.text;
      $('notes-text').scrollTop = 0;
    }
  }

  /**
   * A Cast slide's own notes (the deck's `notes`, owner 2026-12-02: the presenter view shows
   * them as it shows a PowerPoint's): the notes box under the slide, hidden when it has none.
   */
  function drawSlideNotes() {
    const box = $('slide-notes');
    if (!box) return;
    box.hidden = !slideNotesText;
    if (!slideNotesText) return;
    box.dataset.empty = 'false';
    if ($('notes-where').textContent !== '') $('notes-where').textContent = '';
    if ($('notes-text').textContent !== slideNotesText) { $('notes-text').textContent = slideNotesText; $('notes-text').scrollTop = 0; }
  }

  /** The slides' sealed notes from the Worker, opened here with the key. @param {string} id @param {string} key */
  async function loadNotes(id, key) {
    try {
      const res = await fetch(`${base}${conn.path(`/v1/cast/files/${encodeURIComponent(id)}/notes`)}`, { headers: conn.headers(), cache: 'no-store' });
      return res.ok ? await openNotes(new Uint8Array(await res.arrayBuffer()), key, R) : null;
    } catch {
      return null;
    }
  }

  /** The room's PDF for the preview (this page's credential). @param {string} id */
  async function fetchPdf(id) {
    try {
      const res = await fetch(`${base}${conn.path(`/v1/cast/files/${encodeURIComponent(id)}`)}`, { headers: conn.headers(), cache: 'no-store' });
      return res.ok ? await res.arrayBuffer() : null;
    } catch {
      return null;
    }
  }

  /** A Cast slide's deck for the preview (this page's credential; the desk's twin route through conn.path). @param {string} id */
  async function fetchDeck(id) {
    try {
      const res = await fetch(`${base}${conn.path(`/v1/cast/slides/${encodeURIComponent(id)}`)}`, { headers: conn.headers(), cache: 'no-store' });
      if (res.status === 404) return { gone: true };
      const body = res.ok ? await res.json() : null;
      return body && body.deck ? { deck: body.deck } : null;
    } catch {
      return null;
    }
  }

  /** One of a Cast slide's pictures for the preview. @param {string} id */
  async function fetchSlideAsset(id) {
    try {
      const res = await fetch(`${base}${conn.path(`/v1/cast/slides/assets/${encodeURIComponent(id)}`)}`, { headers: conn.headers() });
      return res.ok ? await res.blob() : null;
    } catch {
      return null;
    }
  }

  async function copyPdfLink(e) {
    touch();
    const asker = e && e.currentTarget;
    const dest = asker && asker.dataset && asker.dataset.dest === 'plan' ? 'plan' : 'tv';
    const note = $('pdf-note');
    note.classList.remove('bad');
    const link = linkToCopy($('pdf-link').value, R);
    if (!link.ok) { setText(note, link.error); note.classList.add('bad'); return; }
    if (dest === 'plan') {
      const section = await planUi.chooseSection(asker.closest('.split') || asker);
      if (section === null) return;
      pdfSection = section;
    }
    setText(note, link.google ? 'Getting the slides from Google…' : 'Getting it from that link…');
    const r = await request('/v1/cast/files', { method: 'POST', body: { url: link.url }, timeoutMs: 40000 });
    if (!r.ok || !r.body) {
      if (r.status === 401) return;
      setText(note, link.google && r.status >= 400 && r.status < 500 && r.status !== 429
        ? 'Google would not hand the slides over. In Slides, press Share and set it to “Anyone with the link”, then try again.'
        : errorWords(r.status, r.body));
      note.classList.add('bad');
      return;
    }
    if (r.body.kind !== 'pdf' && r.body.kind !== 'image') { setText(note, 'That link was not a PDF or a picture.'); note.classList.add('bad'); return; }
    $('pdf-link').value = '';
    pdfReady(r.body, titleFromName(r.body.name || '') || (link.google ? 'Google Slides' : ''), dest);
  }

  /** A PDF is stored in the room: put it up now (or into the plan), and keep a Show button for later. */
  function pdfReady(file, title, dest = 'tv') {
    finishCheck();
    if (dest === 'plan') {
      setText($('pdf-note'), '');
      slidesSet({ phase: 'tv' });
      const section = pdfSection;
      pdfSection = undefined;
      addToPlan(filePress(file, title, R), title || 'The slides', null, section).then((ok) => { if (ok) slidesSet({ phase: 'done' }); else slidesFail('The slides are made, but they did not go into the plan. Try again.'); });
      return;
    }
    pdfFile = { file, title };
    setText($('pdf-note'), '');
    slidesSet({ phase: 'tv' });
    setText($('pdf-ready-words'), `${title || 'Slides'} · ${size(file.bytes || 0)}`);
    $('pdf-ready').hidden = false;
    showPdf();
  }

  function showPdf() {
    if (!pdfFile) return;
    const out = filePress(pdfFile.file, pdfFile.title, R);
    if (!out.ok) { setText($('press-note'), out.error); return; }
    press(out.press.action, out.press.data, 'The slides are going up').then((r) => {
      if (!slides || slides.phase !== 'tv') return;
      if (r && r.ok) slidesSet({ phase: 'done' });
      else if (r) slidesFail(`The slides are made, but the TV did not take them: ${errorWords(r.status, r.body)} Press Show on TV to try again.`);
    });
  }

  /* ── Screen share (the presenter page only) ── */

  function setShare(kind, error) {
    const el = $('share-state');
    if (!el) return;
    el.hidden = !kind;
    setText(el, shareWords(kind, error));
    el.classList.toggle('bad', kind === 'failed');
  }

  async function shareScreen() {
    touch();
    if (shareId) return;
    setShare('choosing');
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
    } catch (err) { setShare('failed', captureWords(err)); return; }
    const r = await press('screen', { title: $('share-title').value }, 'Your screen is going up');
    if (!r || !r.ok || !r.body || !R.isButtonId(r.body.button)) {
      for (const t of stream.getTracks()) t.stop();
      setShare(r && r.status !== 401 ? 'failed' : '', r ? errorWords(r.status, r.body) : '');
      return;
    }
    const id = r.body.button;
    shareId = id;
    shareStream = stream;
    // The browser's own "Stop sharing" bar ends the track: take it off the TV too.
    for (const t of stream.getVideoTracks()) t.addEventListener('ended', () => { if (shareId === id) stopShare(); });
    setShare('connecting');
    // The relay (worker/src/turn.js): Cloudflare STUN always, TURN when set up, so the
    // picture reaches the TV from any Wi-Fi. Without an answer, try the direct way only.
    const ice = await request(`/v1/cast/ice?id=${encodeURIComponent(id)}`);
    const iceServers = ice.ok && ice.body && Array.isArray(ice.body.iceServers) ? ice.body.iceServers : [];
    let connected = false;
    try {
      const s = await startSharing({
        stream,
        iceServers,
        sendOffer: async (sdp) => {
          const o = await request('/v1/cast/signal', { method: 'POST', body: { signal: { type: 'offer', id, sdp } } });
          if (!o.ok) throw new Error(errorWords(o.status, o.body));
        },
        readAnswer: async () => {
          if (shareId !== id) throw new Error('Sharing stopped.');
          const a = await request(`/v1/cast/signal?id=${encodeURIComponent(id)}`);
          if (a.status === 401) throw new Error('This page is no longer connected to the TV.');
          const sig = a.ok && a.body ? R.sanitizeSignal(a.body.signal) : null;
          return sig && sig.type === 'answer' && sig.id === id ? sig.sdp : null;
        },
        onState: (st) => {
          if (shareId !== id) return;
          if (st === 'connected') connected = true;
          if (st === 'failed') { giveUp(id, 'The TV could not receive your screen. Check this laptop’s internet, then press Share my screen again.'); return; }
          setShare(st);
        },
      });
      if (shareId !== id) { s.stop(); return; }
      sharing = s;
      // Never leave the TV on black: no picture within CONNECT_WAIT_MS = take it down and say so.
      setTimeout(() => { if (shareId === id && !connected) giveUp(id, 'Your screen did not reach the TV. Press Share my screen to try again.'); }, CONNECT_WAIT_MS);
    } catch (err) {
      if (shareId !== id) return;
      shareId = '';
      shareStream = null;
      setShare('failed', err && err.message ? err.message : '');
      press('back', null, 'Taken down');
    }
  }

  /** A share that failed: stop sending, take it off the TV, say why. @param {string} id @param {string} words */
  function giveUp(id, words) {
    if (shareId !== id) return;
    endShareHere();
    setShare('failed', words);
    if (!state || (state.stage.show && state.stage.show.button.id === id)) press('back', null, 'Taken down');
  }

  /** Stop this page's share and take it off the TV. */
  function stopShare() {
    const id = shareId;
    endShareHere();
    setShare('stopped');
    // Only take the TV down when it still shows this share (never someone else's item).
    if (id && (!state || (state.stage.show && state.stage.show.button.id === id))) press('back', null, 'Your screen is off the TV');
  }

  /** Stop sending the picture (tracks and connection), without a press. */
  function endShareHere(words) {
    if (!shareId && !sharing) return;
    shareId = '';
    if (sharing) sharing.stop();
    sharing = null;
    if (shareStream) for (const t of shareStream.getTracks()) t.stop();
    shareStream = null;
    if (words) setShare('failed', words);
  }

  /**
   * The page is letting go (the presenter's Disconnect or Display code): its share
   * stops (off the TV too, unless the TV goes back to its code anyway), any PowerPoint
   * wait ends, and the state is forgotten.
   * @param {boolean} takeDown
   */
  async function letGo(takeDown) {
    if (shareId) { const id = shareId; endShareHere(); setShare('stopped'); if (!takeDown && state && state.stage.show && state.stage.show.button.id === id) await press('back', null, 'Your screen is off the TV'); }
    converting = '';
    clearInterval(timerTick);
    timerTick = 0;
    state = null;
    planUi.forget();
  }

  /** Refused (a 401): stop sending and forget the state. */
  function forget() {
    endShareHere();
    clearInterval(timerTick);
    timerTick = 0;
    state = null;
    planUi.forget();
  }

  /* ── Wiring ── */

  function wire() {
    $('yt-search-form').addEventListener('submit', searchYouTube);
    $('fb-form').addEventListener('submit', sendFacebook);
    $('clip-input').addEventListener('change', sendClip);
    $('clip-show').addEventListener('click', showClip);
    document.querySelector('.choices').addEventListener('click', onChoice);
    $('video-form').addEventListener('submit', sendVideo);
    $('text-form').addEventListener('submit', sendText);
    // The plan: "Add to the plan" beside each send, its sections, and Next.
    document.addEventListener('click', addForm);
    planUi.wire();
    $('clip-input-plan').addEventListener('change', sendClip);
    $('pic-input-plan').addEventListener('change', addPictures);
    $('pdf-input-plan').addEventListener('change', sendPdfFile);
    $('pdf-input-plan').setAttribute('accept', SLIDES_ACCEPT);
    $('pdf-copy-plan').addEventListener('click', copyPdfLink);
    $('timer-form').addEventListener('submit', sendTimer);
    $('sc-form').addEventListener('submit', sendScripture);
    $('sc-find').addEventListener('click', () => { clearTimeout(lookTimer); lookUpScripture(); });
    wireScripture();
    $('ctl-pages').addEventListener('click', (e) => {
      const b = e.target.closest('[data-page]');
      if (!b || b.disabled) return;
      const step = Number(b.dataset.page);
      press('page', { step }, step > 0 ? 'Next page' : 'Previous page');
    });
    $('timer-picks').addEventListener('click', pickTimer);
    $('timer-min').addEventListener('input', markPicks);
    $('timer-sec').addEventListener('change', markPicks);
    $('clock-show').addEventListener('click', sendClock);
    markPicks();
    $('pic-input').addEventListener('change', addPictures);
    $('pdf-input').addEventListener('change', sendPdfFile);
    $('pdf-copy').addEventListener('click', copyPdfLink);
    $('pdf-show').addEventListener('click', showPdf);
    if ($('pdf-check-ok')) $('pdf-check-ok').addEventListener('click', () => drawCheck(null));
    if ($('btn-share')) $('btn-share').addEventListener('click', shareScreen);
    $('btn-down').addEventListener('click', () => {
      const shown = state && state.stage.show ? state.stage.show.button : null;
      if (shown && shown.id === shareId) stopShare();
      else press('back', null, 'Taken down');
    });
    // Black: the TV goes black over what is up; the same button shows it again.
    $('btn-black').addEventListener('click', () => {
      const on = !(state && state.stage.black);
      press('black', { on }, on ? 'The TV is black' : 'Showing again');
    });
    $('ctl-video').addEventListener('click', (e) => {
      const b = e.target.closest('[data-op]');
      if (!b) return;
      const data = { op: b.dataset.op };
      if (b.dataset.by) data.by = Number(b.dataset.by);
      if (b.dataset.step) data.step = Number(b.dataset.step);
      const p = R.sanitizeClassroomPress('video', data);
      if (p) press('video', p.data, (b.getAttribute('aria-label') || b.textContent).trim());
    });
    $('pdf-input').setAttribute('accept', SLIDES_ACCEPT);
    // The slides on the TV: the preview's Back / Next and its strip are presses.
    preview = createPreview({
      root: $('ctl-pdf'),
      fetchPdf,
      go: (to, step) => {
        touch();
        if (to) press('page', { to }, `Slide ${to} is going up`);
        else press('page', { step }, step > 0 ? 'Next slide' : 'Previous slide');
      },
      point,
      gapMs: R.CAST_POINTER_GAP_MS,
      onPage: drawNotes,
      onSlide: (slide) => { slideNotesText = (slide && slide.notes) || ''; drawSlideNotes(); },
      fetchDeck,
      fetchAsset: fetchSlideAsset,
    });
    // The desk's live miniature of the TV takes a drag too (its big slide steps aside for
    // it): the TV's picture is fitted in the miniature, and the slide inside that picture.
    const mini = $('tv-mini');
    const shot = $('tv-shot');
    if (mini && shot) {
      attachPointer(mini, {
        gapMs: R.CAST_POINTER_GAP_MS,
        send: point,
        rect: () => {
          if (mini.dataset.shot !== 'true' || !pointing() || !shot.naturalHeight) return null;
          const tv = containRect(shot.getBoundingClientRect(), shot.naturalWidth / shot.naturalHeight);
          return tv && containRect(tv, preview.pageRatio());
        },
      });
    }
    // iPhones and iPads (and most phones) cannot share a screen from a web page: say so instead.
    if ($('li-screen') && !canShareScreen()) { $('li-screen').hidden = true; $('li-noshare').hidden = false; }
    for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, touch, { passive: true });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && conn.live()) { touch(); poll(); } });
    window.addEventListener('online', () => { if (conn.live()) poll(); });
    window.addEventListener('pagehide', () => {
      if (!shareId) return;
      const id = shareId;
      endShareHere();
      // A reload or a closed tab ends the share: take it off the TV now, or the last picture hangs there.
      if (state && state.stage.show && state.stage.show.button.id === id) {
        request('/v1/cast/press', { method: 'POST', body: { action: 'back' }, keepalive: true });
      }
    });
    // Leaving in the middle of a share or a PowerPoint loses it: the browser asks first.
    // Never the desk's: there a refused unload would silently keep its window from closing.
    if (conn.askBeforeLeaving) window.addEventListener('beforeunload', (e) => { if (shareId || converting) e.preventDefault(); });
  }

  return { request, poll, stopPolling, touch, press, render, wire, letGo, forget, state: () => state, refreshPreview: () => { if (preview) preview.refresh(); }, photos: () => ({ up: photoAt() >= 0, many: pictures.length > 1, beside: photoBeside }), stepPhoto: (dir) => { const p = photoBeside(dir); if (p) showPhoto(p); }, knowNotes: (fileId, key) => { if (!notesKeys.has(fileId)) notesKeys.set(fileId, key); }, presentDeck: (deck) => planUi.presentDeck(deck), showPlan: (body, said) => planUi.show(body, said), redrawPlan: () => planUi.redraw(), sendPicked };
}
