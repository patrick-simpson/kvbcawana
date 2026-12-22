/* ── Scripture from the phone remote (owner 2026-11-29) ─────────────────
   "this should work for the journey remote as well"; picked: over everything,
   until closed. A leader's phone sends `scripture {ref, version}` (shared
   journeyRemote.js: a reference as the phone's parser wrote it, KJV or ESV;
   never other text). This kiosk looks it up itself with Cast's one lookup
   (../bible/lookup.js beside this page: the King James files; the ESV through
   the Worker with this kiosk's own sign-in) and shows it full screen over every
   view, in the Journey look: the reference above, the verses big, "2 of 5"
   below. A lesson video playing under it pauses and plays on when it comes
   down; nothing under it changes (the lesson intro holds before starting the
   video, 06; a teaching-slide auto-advance waits, 21). The phone's Back / Next step its pages; Take
   it down (`scripture-end`) puts the screen back exactly as it was. The
   report carries {label, n, of}. Configure mode: nothing. Test seam:
   window.journeyScriptureLookup ({ look(ref, version) } -> {ok, ref, version, pages}). */
const SCRIPTURE_LOOKUP_URL = (() => {
  const own = document.currentScript && document.currentScript.src;
  const url = new URL('../bible/lookup.js', own || new URL('src/schedule.js', window.location.href).href);
  if (own) url.search = new URL(own).search;
  return url.href;
})();
const scriptureState = { lookup: null, up: null, box: null, resumeVideo: false, asked: 0, heldAdvance: false, old: null, oldTimer: 0, outTimer: 0 };

function scriptureUp() {
  return Boolean(scriptureState.up);
}

/* The lookup, made once: the King James files beside this page, the ESV through the Worker. */
async function scriptureLookup() {
  if (window.journeyScriptureLookup) return window.journeyScriptureLookup;
  if (scriptureState.lookup) return scriptureState.lookup;
  const mod = await import(SCRIPTURE_LOOKUP_URL);
  const esv = async (q) => {
    let base = '';
    try {
      const res = await fetchWithTimeout(new URL('../lobby/shared/sync.json', window.location.href).href, { cache: 'no-store' }, 5000);
      const d = res.ok ? await res.json() : null;
      base = d && typeof d.url === 'string' ? d.url.trim().replace(/\/+$/, '') : '';
    } catch { base = ''; }
    let session = '';
    try { session = String(localStorage.getItem('awanaSyncSession.v1') || '').trim(); } catch { session = ''; }
    if (!/^https:\/\//.test(base) || !session) return { ok: false, status: 0, body: { error: 'This screen is not signed in, so it cannot fetch the ESV.' } };
    try {
      const res = await fetchWithTimeout(`${base}/v1/scripture/esv?q=${encodeURIComponent(q)}`, { headers: { Authorization: `Bearer ${session}` }, cache: 'no-store' }, 12000);
      let body = null;
      try { body = await res.json(); } catch { body = null; }
      return { ok: res.ok, status: res.status, body };
    } catch {
      return { ok: false, status: 0, body: null };
    }
  };
  scriptureState.lookup = mod.createLookup({ base: new URL('../bible/', SCRIPTURE_LOOKUP_URL), esv });
  return scriptureState.lookup;
}

/* A page as runs: "[16] For God ..." -> the number small, the words (the shared rule's shape). */
function scriptureRuns(text) {
  const s = String(text || '');
  const out = [];
  s.split(/\[([^\]]{1,24})\]/).forEach((p, i) => {
    if (i % 2 === 1) out.push({ n: p.trim() });
    else if (p.trim()) out.push({ t: p.trim() });
  });
  return out;
}

function scriptureBox() {
  if (scriptureState.box) return scriptureState.box;
  const box = document.createElement('div');
  box.id = 'scripture-view';
  box.hidden = true;
  box.setAttribute('role', 'region');
  box.setAttribute('aria-label', 'Scripture');
  const el = (tag, className) => { const n = document.createElement(tag); n.className = className; return n; };
  // The Journey name on the wave, small (decoration: the reference names the page).
  const mark = el('img', 'sc-mark');
  mark.src = 'brand/logos/journey-white.svg';
  mark.alt = '';
  // The way out at the kiosk when the phone is gone: there on a mouse move, away when idle (03).
  const close = el('button', 'sc-close');
  close.type = 'button';
  close.textContent = 'Close';
  close.addEventListener('click', takeDownScripture);
  box.append(el('p', 'sc-ref'), el('p', 'sc-words'), el('p', 'sc-count'), mark, close);
  document.body.append(box);
  scriptureState.box = box;
  return box;
}

function fillScripture(words, page) {
  words.replaceChildren(...scriptureRuns(page).map((r) => {
    if (r.n) { const sup = document.createElement('sup'); sup.className = 'sc-vn'; sup.textContent = r.n; return sup; }
    return document.createTextNode(`${r.t} `);
  }));
}

/* A new passage: every page measured, then page 1. The panel fades in (style.css, the
   motion block); a passage already up is replaced by the page turn's cross-fade. */
function openScripture() {
  const up = scriptureState.up;
  const box = scriptureBox();
  const turning = !box.hidden;
  clearTimeout(scriptureState.outTimer);
  dropOldWords();
  box.classList.remove('jm-sc-out');
  box.hidden = false;
  if (turning && motionOn()) keepOldWords(); // copied as it stood, before the measuring
  const words = box.querySelector('.sc-words');
  words.classList.toggle('jm-sc-turn', turning);
  box.querySelector('.sc-ref').textContent = up.label;
  drawScriptureCount();
  fitScripture(up.pages);
  fillScripture(words, up.pages[0]);
  remoteChanged();
}

/* Another page of the same passage: the old words fade out over the new ones fading
   in; the reference and the background stay still. A press during it starts from the
   page then shown, so fast presses end on the last page asked for. */
function turnScripture() {
  const up = scriptureState.up;
  if (motionOn()) keepOldWords();
  fillScripture(scriptureState.box.querySelector('.sc-words'), up.pages[up.n - 1]);
  drawScriptureCount();
  remoteChanged();
}

function drawScriptureCount() {
  const up = scriptureState.up;
  // The ESV names esv.org wherever its text shows (Crossway, https://api.esv.org/#copyright).
  scriptureState.box.querySelector('.sc-count').textContent = [up.pages.length > 1 ? `${up.n} of ${up.pages.length}` : '', up.version === 'ESV' ? 'esv.org' : ''].filter(Boolean).join(' · ');
}

/* The page being left stays where it is for the cross-fade; a fresh element takes its
   place in the column (so its own fade starts from the beginning each time). */
const SCRIPTURE_TURN_MS = 300;
const SCRIPTURE_OUT_MS = 220;
function keepOldWords() {
  dropOldWords();
  const old = scriptureState.box.querySelector('.sc-words');
  const next = old.cloneNode(false);
  next.classList.add('jm-sc-turn');
  // Its exact box, fractions and all, or a line could wrap differently as it fades.
  const { offsetTop } = old;
  const { width, height } = window.getComputedStyle(old);
  const left = window.getComputedStyle(scriptureState.box).paddingLeft;
  old.replaceWith(next);
  old.className = 'sc-words-old';
  old.setAttribute('aria-hidden', 'true');
  Object.assign(old.style, { top: `${offsetTop}px`, left, width, height });
  scriptureState.box.append(old);
  scriptureState.old = old;
  scriptureState.oldTimer = setTimeout(dropOldWords, SCRIPTURE_TURN_MS);
}
function dropOldWords() {
  clearTimeout(scriptureState.oldTimer);
  if (scriptureState.old) scriptureState.old.remove();
  scriptureState.old = null;
}

/* One letter size for the whole passage (2026-12-22): the biggest at which its fullest
   page fits (vw units: the box is the screen), and the words' box as tall as that page,
   so the reference never moves and a short last page starts where the others did. */
function fitScripture(pages) {
  const el = scriptureState.box.querySelector('.sc-words');
  el.style.minHeight = '';
  const fits = (size) => {
    el.style.setProperty('--sc-size', String(size));
    return el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1;
  };
  let best = 6.2;
  for (const page of pages) {
    fillScripture(el, page);
    if (fits(best)) continue;
    let lo = 1.6;
    let hi = best;
    for (let i = 0; i < 14; i += 1) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) lo = mid; else hi = mid;
    }
    best = lo;
  }
  el.style.setProperty('--sc-size', String(best));
  let tall = 0;
  for (const page of pages) {
    fillScripture(el, page);
    tall = Math.max(tall, el.getBoundingClientRect().height);
  }
  if (pages.length > 1 && tall) el.style.minHeight = `${tall}px`;
}

/* `scripture {ref, version}`: looked up, then up over everything. A failure is
   reported on the press (the phone words it); the screen is left as it was. */
function showScripture(data, pressId = null) {
  const ref = data && typeof data.ref === 'string' ? data.ref : '';
  const version = data && (data.version === 'ESV' || data.version === 'KJV') ? data.version : 'KJV';
  if (!ref) return 'scripture-missing';
  // The failure is reported under THIS press's id (remoteCommand passes it; remoteLast still
  // names the press before at this point).
  const ask = ++scriptureState.asked;
  scriptureLookup().then((lookup) => lookup.look(ref, version)).then((found) => {
    if (ask !== scriptureState.asked) return; // a newer one was asked for
    if (!found || !found.ok || !Array.isArray(found.pages) || !found.pages.length) {
      remoteLast = { id: pressId, action: 'scripture', ok: false, reason: 'scripture-missing' };
      remoteChanged();
      return;
    }
    if (!scriptureState.up) {
      // A lesson video playing under it pauses, and plays on when it comes down.
      scriptureState.resumeVideo = journeyVideo.hasAttribute('src') && !journeyVideo.paused && !journeyVideo.ended;
      if (scriptureState.resumeVideo) journeyVideo.pause();
    }
    scriptureState.up = { label: `${String(found.ref).slice(0, 60)} (${found.version})`, version: found.version, pages: found.pages.slice(0, 40), n: 1 };
    openScripture();
  }).catch(() => {
    if (ask !== scriptureState.asked) return;
    remoteLast = { id: pressId, action: 'scripture', ok: false, reason: 'scripture-missing' };
    remoteChanged();
  });
  return null;
}

/* Back / Next while it is up: its pages. null = done, else a reason. */
function stepScripture(by) {
  const up = scriptureState.up;
  if (!up) return 'no-scripture';
  const next = up.n + by;
  if (next < 1) return 'first-slide';
  if (next > up.pages.length) return 'already';
  up.n = next;
  turnScripture();
  return null;
}

function takeDownScripture() {
  scriptureState.asked += 1; // a lookup still running never comes up after this
  if (!scriptureState.up) return 'no-scripture';
  scriptureState.up = null;
  hideScripture();
  if (scriptureState.resumeVideo && journeyVideo.hasAttribute('src')) remotePlay();
  scriptureState.resumeVideo = false;
  // An auto-advance that came due under it: the slide's clock starts again.
  if (scriptureState.heldAdvance && slideshowActive()) armSlideAutoAdvance();
  scriptureState.heldAdvance = false;
  remoteChanged();
  return null;
}

/* Off at once for every check in the code (`hidden`); with motion the panel fades off
   what was under it, which is already there and playing (.jm-sc-out shows it for that). */
function hideScripture() {
  const box = scriptureState.box;
  box.hidden = true;
  const empty = () => {
    dropOldWords();
    box.classList.remove('jm-sc-out');
    box.querySelector('.sc-words').textContent = '';
  };
  clearTimeout(scriptureState.outTimer);
  if (!motionOn()) { empty(); return; }
  box.classList.add('jm-sc-out');
  scriptureState.outTimer = setTimeout(empty, SCRIPTURE_OUT_MS);
}

/* The keyboard while it is up (2026-12-22): Escape takes it down, Space, Enter or → the
   next page, ← back, as on the slides; no other key of the page's reaches the lesson
   hidden behind it. The browser's own (F5, F11, anything with Ctrl) are left alone.
   Called first by the page's one key handler (12). */
function scriptureKey(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const onClose = e.target instanceof Element && e.target.closest('.sc-close');
  if (e.code === 'Escape') {
    e.preventDefault();
    takeDownScripture();
  } else if ((e.code === 'Space' || e.code === 'Enter') && onClose) {
    // The Close button's own press.
  } else if (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowRight' || e.code === 'PageDown') {
    e.preventDefault(); // (also stops Space from clicking a focused button underneath)
    if (!e.repeat) stepScripture(1);
  } else if (e.code === 'ArrowLeft' || e.code === 'PageUp' || e.code === 'Backspace') {
    e.preventDefault();
    if (!e.repeat) stepScripture(-1);
  }
}

/* For the report (28-phone-remote.js remoteNow). */
function scriptureNow() {
  const up = scriptureState.up;
  return up ? { label: up.label, n: up.n, of: up.pages.length } : null;
}

if (!CONFIGURE_MODE) {
  window.addEventListener('resize', () => {
    const up = scriptureState.up;
    if (!up || !scriptureState.box) return;
    dropOldWords();
    fitScripture(up.pages);
    fillScripture(scriptureState.box.querySelector('.sc-words'), up.pages[up.n - 1]);
  });
}
