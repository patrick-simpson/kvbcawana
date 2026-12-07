// "Invite a presenter" on the presenter's page (owner 2026-12-02, for the one-time visitor:
// "clean and intuitive and not buggy"; worker/src/castinvite.js, routes.md 10.18 "Invite a
// presenter"). The church's tech helper sends a link, cast.kvbchurch.org/#invite=<token>. Here:
//   - the "Get ready" page (#invite): send slides (a PowerPoint is made into slides the usual
//     way, with the PowerPoint check, pptxcheck.js), video files, photos or a YouTube link;
//     remove any; see the space used;
//   - the rehearsal (#rehearse): their own things drawn as the TV draws them (the same pdf
//     preview, preview.js), the presenter view's layout on a wide window, My time, their notes,
//     the arrow keys; local only: nothing goes on the church's TV (it reads their own files);
//   - on the night: "Start my presentation" (#my-talk, among the tiles once connected with the
//     code on the TV) puts the first of their things up (POST /v1/cast/invite/start, the invite
//     AND the night's presenter token).
// The invite is kept on THIS device in localStorage (INVITE_KEY: the token, and the keys to
// their own speaker notes), the one thing this page keeps past a visit: the link must still
// work from the same browser days later. It goes when the invite ends, is cancelled, or
// "Forget this invite" is pressed. The token is never put in the address bar for long (taken
// out at once) and never logged.

import * as R from './shared/classroomRemote.js';
import {
  CONVERT_GIVE_UP_MS, CONVERT_POLL_MS, INVITE_KEY, SLIDES_ACCEPT, convertWords, errorWords, fileProblem, inviteFromHash, inviteHeadWords, inviteSaved,
  mbWords, notesView, openNotes, presenterKey, rehearsalSteps, slidesChoice, titleFromName, videoPress, dateWords,
} from './logic.js';
import { checkPptx, checkWords } from './pptxcheck.js';
import { createPreview } from './preview.js';

/**
 * @param {{
 *   $: (id: string) => any, base: string, setText: (el: any, w: string) => void,
 *   presenterToken: () => string, talk: any, onJoin: () => void, onEnded: () => void,
 *   knowNotes: (fileId: string, key: string) => void, poll: () => void,
 * }} o
 */
export function createInvite({ $, base, setText, presenterToken, talk, onJoin, onEnded, knowNotes, poll }) {
  let inv = null; // the invite as the Worker last said
  let busy = false;
  let rehearsing = false;

  /* ── This device's copy ── */

  function saved() {
    try { return inviteSaved(localStorage.getItem(INVITE_KEY)); } catch { return null; }
  }
  function save(v) {
    try { if (v) localStorage.setItem(INVITE_KEY, JSON.stringify(v)); else localStorage.removeItem(INVITE_KEY); } catch { /* private window: this visit only */ }
  }
  function rememberNotes(fileId, key) {
    const v = saved();
    if (!v) return;
    v.notes[fileId] = key;
    save(v);
    knowNotes(fileId, key);
  }

  /** The link's fragment (#invite=...): kept here, the address cleaned at once. @param {string} hash */
  function takeFromHash(hash) {
    const token = inviteFromHash(hash);
    if (!token) return false;
    const old = saved();
    save({ token, notes: old && old.token === token ? old.notes : {} });
    try { history.replaceState(null, '', location.pathname + location.search); } catch { /* fine */ }
    return true;
  }

  /* ── Requests (the invite's header; the night's presenter token too when asked) ── */

  function request(path, opts = {}) {
    const v = saved();
    const headers = { ...(v ? { 'X-Cast-Invite': v.token } : {}), ...(opts.presenter ? { 'X-Cast-Token': presenterToken() } : {}) };
    const bytes = opts.body instanceof Uint8Array;
    if (opts.body !== undefined) headers['Content-Type'] = bytes ? 'application/octet-stream' : 'application/json';
    return fetch(base + path, {
      method: opts.method || 'GET',
      headers,
      body: opts.body === undefined ? undefined : (bytes ? opts.body : JSON.stringify(opts.body)),
      cache: 'no-store',
      signal: AbortSignal.timeout ? AbortSignal.timeout(opts.timeoutMs || 15000) : undefined,
    }).then(
      (res) => (opts.raw ? { ok: res.ok, status: res.status, res } : res.json().then((b) => ({ ok: res.ok, status: res.status, body: b }), () => ({ ok: res.ok, status: res.status, body: null }))),
      () => ({ ok: false, status: 0, body: null }),
    ).then((r) => {
      // The invite ended or was cancelled: said calmly, and forgotten on this device.
      if (r.status === 401 && r.body && (r.body.reason === 'revoked' || r.body.reason === 'invite') && !opts.presenter) { ended(r.body); }
      return r;
    });
  }

  function ended(body) {
    save(null);
    inv = null;
    onEnded(body && body.error ? body.error : 'This invite link has ended.');
  }

  /* ── The "Get ready" page ── */

  async function load() {
    const r = await request('/v1/cast/invite');
    if (!r.ok || !r.body || !r.body.invite) {
      if (r.status !== 401) setText($('iv-note'), r.status === 0 ? 'Not reaching the church’s service. Check the internet, then reload.' : errorWords(r.status, r.body));
      return null;
    }
    inv = { ...r.body.invite, limits: r.body.limits };
    draw();
    return inv;
  }

  function draw() {
    if (!inv) return;
    const head = inviteHeadWords(inv);
    setText($('iv-title'), head.title);
    setText($('iv-lede'), head.lede);
    setText($('iv-when'), dateWords(inv.date));
    $('invite').dataset.today = String(inv.date === inv.today);
    const list = $('iv-list');
    list.replaceChildren(...inv.items.map((it) => {
      const li = document.createElement('li');
      li.dataset.id = it.id;
      const b = document.createElement('b');
      b.textContent = it.title || 'Untitled';
      const sm = document.createElement('small');
      sm.textContent = `${kindWords(it.kind)}${it.bytes ? ` · ${mbWords(it.bytes)}` : ''}`;
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'quiet';
      rm.textContent = 'Remove';
      rm.setAttribute('aria-label', `Remove ${it.title || 'this'}`);
      rm.addEventListener('click', () => remove(it, rm));
      li.append(b, sm, rm);
      return li;
    }));
    $('iv-empty').hidden = inv.items.length > 0;
    const files = inv.items.filter((x) => x.file).length;
    setText($('iv-room'), inv.limits ? `${mbWords(inv.bytes)} of ${mbWords(inv.limits.bytes)} · ${files} of ${inv.limits.files} files` : '');
    $('iv-rehearse').disabled = !inv.items.length;
  }

  function kindWords(kind) {
    return { pdf: 'Slides', image: 'Photo', clip: 'Video file', video: 'YouTube', facebook: 'Facebook video' }[kind] || 'Thing';
  }

  async function remove(it, btn) {
    if (btn.dataset.armed !== 'true') {
      btn.dataset.armed = 'true';
      btn.textContent = 'Tap again';
      btn.classList.add('armed');
      setTimeout(() => { if (btn.isConnected) { btn.dataset.armed = 'false'; btn.textContent = 'Remove'; btn.classList.remove('armed'); } }, 4000);
      return;
    }
    btn.disabled = true;
    const r = await request(`/v1/cast/invite/items/${encodeURIComponent(it.id)}`, { method: 'DELETE' });
    if (r.ok && r.body && r.body.invite) { inv = { ...inv, ...r.body.invite }; draw(); setText($('iv-note'), `${it.title || 'It'} was removed.`); }
    else setText($('iv-note'), errorWords(r.status, r.body));
  }

  /* ── Sending things ── */

  function progress(fraction, line) {
    $('iv-progress').hidden = fraction === null;
    if (fraction !== null) {
      $('iv-bar').style.width = `${Math.round(Math.max(0, Math.min(1, fraction)) * 100)}%`;
      $('iv-progress').querySelector('.sp-bar').setAttribute('aria-valuenow', String(Math.round(fraction * 100)));
    }
    setText($('iv-progress-line'), line || '');
  }

  /** A file sent in parts to the invite; the invite as it is after. @param {File} file @param {string} label */
  async function upload(file, label) {
    const start = await request('/v1/cast/invite/files', { method: 'POST', body: { type: file.type, bytes: file.size, name: file.name } });
    if (!start.ok || !start.body) { setText($('iv-note'), errorWords(start.status, start.body)); return false; }
    const { id, parts, partBytes } = start.body;
    const bytes = new Uint8Array(await file.arrayBuffer());
    for (let n = 0; n < parts; n += 1) {
      let r = null;
      for (let tries = 0; tries < 3; tries += 1) {
        r = await request(`/v1/cast/invite/files/${id}/${n}`, { method: 'PUT', body: bytes.subarray(n * partBytes, (n + 1) * partBytes), timeoutMs: 60000 });
        if (r.ok || r.status === 401) break;
      }
      if (!r || !r.ok) { setText($('iv-note'), 'The upload stopped (the internet?). Try again.'); return false; }
      progress((n + 1) / parts, `Sending ${label}… ${Math.round(((n + 1) / parts) * 100)}%. Keep this page open.`);
    }
    const fin = await request(`/v1/cast/invite/files/${id}/done`, { method: 'POST', body: {} });
    if (!fin.ok || !fin.body || !fin.body.invite) { setText($('iv-note'), errorWords(fin.status, fin.body)); return false; }
    inv = { ...inv, ...fin.body.invite };
    draw();
    return true;
  }

  async function sendFiles(e, want) {
    const input = e.target;
    const files = [...(input.files || [])];
    input.value = '';
    if (!files.length || busy) return;
    busy = true;
    setText($('iv-note'), '');
    $('iv-check').hidden = true;
    try {
      for (const [i, file] of files.entries()) {
        const problem = fileProblem(file, want, R);
        if (problem) { setText($('iv-note'), `${file.name}: ${problem}`); continue; }
        progress(0, `Sending ${files.length > 1 ? `photo ${i + 1} of ${files.length}` : file.name}…`);
        if (!(await upload(file, files.length > 1 ? `photo ${i + 1} of ${files.length}` : 'it'))) break;
      }
    } finally {
      busy = false;
      progress(null, '');
    }
    if (!$('iv-note').textContent) setText($('iv-note'), 'Added. It will be waiting on the church’s screen.');
  }

  async function sendSlides(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file || busy) return;
    const choice = slidesChoice(file, R);
    if (!choice.ok) { setText($('iv-note'), choice.error); return; }
    busy = true;
    setText($('iv-note'), '');
    $('iv-check').hidden = true;
    // The PowerPoint check: read here while it goes (a .pptx only).
    const check = /\.pptx$/i.test(file.name || '') && typeof DecompressionStream === 'function'
      ? file.arrayBuffer().then((b) => checkPptx(new Uint8Array(b))).catch(() => null) : Promise.resolve(null);
    try {
      if (choice.kind !== 'pptx') {
        progress(0, 'Sending your slides…');
        await upload(file, 'your slides');
        return;
      }
      const made = await convert(file);
      const r = await check;
      if (made && r && r.slides) drawCheck(checkWords(r, { where: made.where }));
    } finally {
      busy = false;
      progress(null, '');
    }
  }

  /** A PowerPoint scrambled here and made into slides (the same job as on the night). @param {File} file */
  async function convert(file) {
    progress(0, 'Getting your PowerPoint ready…');
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, await file.arrayBuffer()));
    const bytes = new Uint8Array(12 + ct.length);
    bytes.set(iv);
    bytes.set(ct, 12);
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key));
    const k64 = btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const start = await request('/v1/cast/invite/convert', { method: 'POST', body: { bytes: bytes.length, name: file.name } });
    if (!start.ok || !start.body) { setText($('iv-note'), errorWords(start.status, start.body)); return null; }
    const { id, parts, partBytes } = start.body;
    for (let n = 0; n < parts; n += 1) {
      let r = null;
      for (let tries = 0; tries < 3; tries += 1) {
        r = await request(`/v1/cast/invite/convert/${id}/${n}`, { method: 'PUT', body: bytes.subarray(n * partBytes, (n + 1) * partBytes), timeoutMs: 30000 });
        if (r.ok || r.status === 401) break;
      }
      if (!r || !r.ok) { setText($('iv-note'), 'The upload stopped (the internet?). Try again.'); return null; }
      progress(((n + 1) / parts) * 0.4, `Sending your PowerPoint… ${Math.round(((n + 1) / parts) * 100)}%. Keep this page open.`);
    }
    const go = await request(`/v1/cast/invite/convert/${id}/start`, { method: 'POST', body: { key: k64 } });
    if (!go.ok) { setText($('iv-note'), errorWords(go.status, go.body)); return null; }
    let where = go.body && go.body.where === 'lobby' ? 'lobby' : 'cloud';
    const began = Date.now();
    for (;;) {
      const seconds = Math.round((Date.now() - began) / 1000);
      progress(0.4 + 0.58 * (1 - Math.exp(-seconds / 40)), `${convertWords('converting', '', seconds)} Keep this page open.`);
      await new Promise((res) => setTimeout(res, CONVERT_POLL_MS));
      if (Date.now() - began > CONVERT_GIVE_UP_MS) { setText($('iv-note'), convertWords('gave-up')); return null; }
      const st = await request(`/v1/cast/invite/convert/${id}`);
      if (st.status === 401) return null;
      if (!st.ok || !st.body) { if (st.status === 404) { setText($('iv-note'), convertWords('failed', 'convert')); return null; } continue; }
      if (st.body.where === 'lobby' || st.body.where === 'cloud') where = st.body.where;
      if (st.body.status === 'failed') { setText($('iv-note'), convertWords('failed', st.body.error)); return null; }
      if (st.body.status === 'done' && st.body.file) {
        if (st.body.notes === true) rememberNotes(st.body.file.id, k64);
        await load();
        setText($('iv-note'), 'Your slides are ready. They will be waiting on the church’s screen.');
        return { where };
      }
    }
  }

  function drawCheck(v) {
    $('iv-check').hidden = false;
    $('iv-check-head').textContent = v.head;
    const lines = v.lines.map((l) => { const li = document.createElement('li'); li.dataset.kind = l.kind; li.textContent = l.text; return li; });
    if (v.ok) { const li = document.createElement('li'); li.dataset.kind = 'ok'; li.textContent = 'Everything in it carried over.'; lines.push(li); }
    $('iv-check-list').replaceChildren(...lines);
  }

  async function addLink(e) {
    e.preventDefault();
    const out = videoPress({ link: $('iv-yt-link').value, title: '' }, R);
    if (!out.ok) { setText($('iv-note'), out.error); return; }
    const r = await request('/v1/cast/invite/items', { method: 'POST', body: { item: out.press.data.item } });
    if (!r.ok || !r.body || !r.body.invite) { setText($('iv-note'), errorWords(r.status, r.body)); return; }
    inv = { ...inv, ...r.body.invite };
    $('iv-yt-link').value = '';
    draw();
    setText($('iv-note'), 'Added. It plays from YouTube on the night.');
  }

  /* ── The rehearsal: their own things, here only ── */

  const pdfPages = {}; // file id -> pages
  const blobs = new Map(); // file id -> Blob (read once)
  const notes = new Map(); // file id -> opened notes | 'loading' | 'none' | 'failed'
  let at = 0; // the step
  let preview = null;
  // The object URL of the picture or clip on screen: revoked when its item is replaced and
  // when the rehearsal ends, so a rehearsal never keeps its files alive (CAST-BUG-05).
  let mediaUrl = '';
  function dropMediaUrl() {
    if (mediaUrl) URL.revokeObjectURL(mediaUrl);
    mediaUrl = '';
  }

  async function fileBlob(id) {
    if (blobs.has(id)) return blobs.get(id);
    const r = await request(`/v1/cast/invite/files/${encodeURIComponent(id)}`, { raw: true });
    const blob = r.ok ? await r.res.blob() : null;
    if (blob) blobs.set(id, blob);
    return blob;
  }

  function steps() { return rehearsalSteps(inv ? inv.items : [], pdfPages); }

  function rehearsalPreview() {
    if (preview) return preview;
    preview = createPreview({
      root: $('rh-slides'),
      fetchPdf: async (id) => { const b = await fileBlob(id); return b ? b.arrayBuffer() : null; },
      go: (to, dir) => {
        const s = steps();
        const cur = s[at];
        if (to && cur) { const i = s.findIndex((x) => x.item === cur.item && x.page === to); if (i >= 0) { at = i; show(); } return; }
        move(dir || 0);
      },
      onLoaded: (file, pages) => { if (pdfPages[file] !== pages) { pdfPages[file] = pages; show(); } },
      onPage: (file, page) => drawNotes(file, page),
    });
    return preview;
  }

  async function drawNotes(file, page) {
    const box = $('rh-notes');
    const key = (saved() || { notes: {} }).notes[file];
    if (!key) { box.hidden = true; return; }
    if (!notes.has(file)) {
      notes.set(file, 'loading');
      request(`/v1/cast/invite/files/${encodeURIComponent(file)}/notes`, { raw: true }).then(async (r) => {
        const list = r.ok ? await openNotes(new Uint8Array(await r.res.arrayBuffer()), key, R) : null;
        notes.set(file, list || 'failed');
        show();
      });
    }
    const v = notesView(notes.get(file), page);
    box.hidden = false;
    box.dataset.empty = String(v.empty);
    setText($('rh-notes-where'), v.where);
    setText($('rh-notes-text'), v.text);
  }

  function move(dir) {
    const s = steps();
    at = Math.max(0, Math.min(s.length - 1, at + dir));
    show();
  }

  async function show() {
    if (!rehearsing || !inv) return;
    const s = steps();
    if (!s.length) return;
    at = Math.min(at, s.length - 1);
    const st = s[at];
    const it = inv.items[st.item];
    const media = $('rh-media');
    const p = rehearsalPreview();
    $('rh-slides').hidden = false;
    if (it.kind === 'pdf') {
      media.hidden = true;
      media.replaceChildren();
      dropMediaUrl();
      delete media.dataset.item;
      if ($('rh-slides').dataset.preview === 'media') $('rh-slides').dataset.preview = pdfPages[it.file] ? 'ready' : 'loading';
      p.show(it.file, st.page, pdfPages[it.file] || 0, null);
      setText($('rh-label'), `${it.title || 'Slides'} · ${pdfPages[it.file] ? `slide ${st.page} of ${pdfPages[it.file]}` : `slide ${st.page}`}`);
    } else {
      p.hide();
      $('rh-slides').hidden = false;
      $('rh-slides').dataset.preview = 'media';
      $('rh-notes').hidden = true;
      media.hidden = false;
      setText($('rh-label'), `${it.title || kindWords(it.kind)} · ${at + 1} of ${s.length}`);
      if (media.dataset.item !== it.id) {
        media.dataset.item = it.id;
        if (it.kind === 'image' || it.kind === 'clip') {
          const blob = await fileBlob(it.file);
          if (media.dataset.item !== it.id) return;
          const url = blob ? URL.createObjectURL(blob) : '';
          const el = document.createElement(it.kind === 'image' ? 'img' : 'video');
          if (it.kind === 'clip') { el.controls = true; el.playsInline = true; }
          el.src = url;
          el.alt = '';
          dropMediaUrl();
          mediaUrl = url;
          media.replaceChildren(el);
        } else {
          const words = document.createElement('p');
          words.textContent = it.kind === 'video' ? `YouTube: ${it.title || 'your video'}. It plays from YouTube on the night.` : `${it.title || 'Your video'} plays from Facebook on the night.`;
          dropMediaUrl();
          media.replaceChildren(words);
        }
      }
    }
    const last = at >= s.length - 1;
    $('rh-back').disabled = at <= 0;
    $('rh-next').disabled = last;
    setText($('rh-next-words'), last ? 'The end' : s[at + 1].item !== st.item ? `Next: ${inv.items[s[at + 1].item].title || 'the next thing'}` : 'Next slide');
  }

  async function startRehearsal() {
    if (!inv || !inv.items.length) return;
    rehearsing = true;
    at = 0;
    $('rehearse').hidden = false;
    document.documentElement.classList.add('pv-page');
    // My time starts now (if one is set): practice the real length.
    const t = talk.current();
    if (t) talk.set(t.min);
    await show();
    $('rh-next').focus({ preventScroll: true });
  }

  function stopRehearsal() {
    rehearsing = false;
    $('rehearse').hidden = true;
    document.documentElement.classList.remove('pv-page');
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    const media = $('rh-media');
    for (const v of media.querySelectorAll('video')) v.pause();
    media.replaceChildren();
    delete media.dataset.item;
    dropMediaUrl();
    // The timer waits again for the night.
    const t = talk.current();
    if (t) talk.set(t.min);
  }

  function onKey(e) {
    if (!rehearsing) return;
    if (e.target && e.target.closest && e.target.closest('input, textarea, select, .talk-pick')) return;
    const k = presenterKey(e);
    if (!k || k === 'black') return;
    e.preventDefault();
    if (k === 'next') move(1);
    else if (k === 'back') move(-1);
    else if (k === 'leave' && !document.fullscreenElement) stopRehearsal();
  }

  /* ── On the night ── */

  /** "Start my presentation": their things put back in the plan if taken out, the first one up. */
  async function startNight() {
    $('my-talk-start').disabled = true;
    setText($('my-talk-note'), 'Putting it up…');
    const r = await request('/v1/cast/invite/start', { method: 'POST', body: {}, presenter: true });
    $('my-talk-start').disabled = false;
    if (r.ok) { setText($('my-talk-note'), ''); poll(); return; }
    setText($('my-talk-note'), r.body && r.body.error ? r.body.error : errorWords(r.status, r.body));
  }

  /** The card among the tiles once connected (the invite on this device, with things in it). */
  async function drawNight() {
    const card = $('my-talk');
    if (!saved()) { card.hidden = true; return; }
    const got = inv || (await load());
    if (!got || !got.items.length) { card.hidden = true; return; }
    card.hidden = false;
    setText($('my-talk-name'), `${got.name} · ${got.items.length} ${got.items.length === 1 ? 'thing' : 'things'} ready`);
    // Their own notes, on the night too (the keys are on this device).
    for (const [fileId, key] of Object.entries((saved() || { notes: {} }).notes)) knowNotes(fileId, key);
  }

  function wire() {
    $('iv-slides-input').setAttribute('accept', SLIDES_ACCEPT);
    $('iv-slides-input').addEventListener('change', sendSlides);
    $('iv-clip-input').addEventListener('change', (e) => sendFiles(e, 'clip'));
    $('iv-pic-input').addEventListener('change', (e) => sendFiles(e, 'image'));
    $('iv-yt-form').addEventListener('submit', addLink);
    $('iv-check-ok').addEventListener('click', () => { $('iv-check').hidden = true; });
    $('iv-rehearse').addEventListener('click', startRehearsal);
    $('rh-exit').addEventListener('click', stopRehearsal);
    $('rh-next').addEventListener('click', () => move(1));
    $('rh-back').addEventListener('click', () => move(-1));
    $('rh-full').addEventListener('click', () => {
      if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
      if ($('rehearse').requestFullscreen) $('rehearse').requestFullscreen().catch(() => {});
    });
    document.addEventListener('fullscreenchange', () => { setText($('rh-full'), document.fullscreenElement ? 'Leave full screen' : 'Full screen'); if (preview) requestAnimationFrame(() => preview.refresh()); });
    $('iv-join').addEventListener('click', onJoin);
    $('iv-forget').addEventListener('click', () => { save(null); inv = null; onEnded('This invite was forgotten on this device. The link still works if you open it again.'); });
    $('my-talk-start').addEventListener('click', startNight);
    document.addEventListener('keydown', onKey);
  }

  return { wire, takeFromHash, saved, load, draw, drawNight, isRehearsing: () => rehearsing };
}
