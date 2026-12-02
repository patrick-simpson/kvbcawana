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
const scriptureState = { lookup: null, up: null, box: null, resumeVideo: false, asked: 0, heldAdvance: false };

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

function drawScripture() {
  const up = scriptureState.up;
  if (!up) return;
  if (!scriptureState.box) {
    const box = document.createElement('div');
    box.id = 'scripture-view';
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', 'Scripture');
    const ref = document.createElement('p');
    ref.className = 'sc-ref';
    const words = document.createElement('p');
    words.className = 'sc-words';
    const count = document.createElement('p');
    count.className = 'sc-count';
    box.append(ref, words, count);
    document.body.append(box);
    scriptureState.box = box;
  }
  const box = scriptureState.box;
  box.hidden = false;
  box.querySelector('.sc-ref').textContent = up.label;
  const words = box.querySelector('.sc-words');
  words.replaceChildren(...scriptureRuns(up.pages[up.n - 1]).map((r) => {
    if (r.n) { const sup = document.createElement('sup'); sup.className = 'sc-vn'; sup.textContent = r.n; return sup; }
    return document.createTextNode(`${r.t} `);
  }));
  // The ESV names esv.org wherever its text shows (Crossway, https://api.esv.org/#copyright).
  box.querySelector('.sc-count').textContent = [up.pages.length > 1 ? `${up.n} of ${up.pages.length}` : '', up.version === 'ESV' ? 'esv.org' : ''].filter(Boolean).join(' · ');
  fitScripture(words);
  remoteChanged();
}

/* The words as big as their box holds (vw units: the box is the screen). */
function fitScripture(el) {
  let lo = 1.6;
  let hi = 6.2;
  for (let i = 0; i < 14; i += 1) {
    const mid = (lo + hi) / 2;
    el.style.setProperty('--sc-size', String(mid));
    if (el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1) lo = mid; else hi = mid;
  }
  el.style.setProperty('--sc-size', String(lo));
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
    drawScripture();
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
  drawScripture();
  return null;
}

function takeDownScripture() {
  scriptureState.asked += 1; // a lookup still running never comes up after this
  if (!scriptureState.up) return 'no-scripture';
  scriptureState.up = null;
  if (scriptureState.box) { scriptureState.box.hidden = true; scriptureState.box.querySelector('.sc-words').textContent = ''; }
  if (scriptureState.resumeVideo && journeyVideo.hasAttribute('src')) remotePlay();
  scriptureState.resumeVideo = false;
  // An auto-advance that came due under it: the slide's clock starts again.
  if (scriptureState.heldAdvance && slideshowActive()) armSlideAutoAdvance();
  scriptureState.heldAdvance = false;
  remoteChanged();
  return null;
}

/* For the report (28-phone-remote.js remoteNow). */
function scriptureNow() {
  const up = scriptureState.up;
  return up ? { label: up.label, n: up.n, of: up.pages.length } : null;
}

if (!CONFIGURE_MODE) {
  window.addEventListener('resize', () => { if (scriptureState.up && scriptureState.box) fitScripture(scriptureState.box.querySelector('.sc-words')); });
}
