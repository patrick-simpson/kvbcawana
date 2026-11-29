// Cast slides: the editor's dialogs (Windows 11 ContentDialogs): a video (a YouTube link or a
// file from this computer), a Scripture passage (looked up the way the desk's Words page does,
// site/cast/bible/lookup.js: the King James from this site, the ESV through the Worker), and
// cropping a picture.

import { ESV_NOTICE, ESV_NOTICE_LIMIT, scriptureRuns, youtubeIdFrom, youtubeStartFrom } from '../../shared/classroomRemote.js';
import { createLookup } from '../../bible/lookup.js';
import { VIDEO_TYPES } from './api.js';
import { resizeBox } from './logic.js';
import { btn, dialog, h, icon, toggle } from './ui.js';

let lookup = null;

/**
 * Look a passage up: `{ ok, ref, version, label, pages }` or `{ ok: false, error }`.
 * @param {any} api the slides api (its call() carries the computer's sign-in)
 */
export async function lookupPassage(api, text, version) {
  if (!lookup) {
    lookup = createLookup({
      base: new URL('../../bible/', import.meta.url),
      esv: (q) => api.call(`/v1/scripture/esv?q=${encodeURIComponent(q)}`),
    });
  }
  const found = await lookup.look(text, version);
  if (!found || !found.ok) return { ok: false, error: (found && found.error) || 'That passage did not load. Try again.' };
  return { ok: true, ref: found.ref, version: found.version, label: `${found.ref} (${found.version})`, pages: found.pages };
}

/** A passage's verses into an element: each verse number small, the words after it. */
export function versesInto(el, text) {
  el.replaceChildren(...scriptureRuns(text).map((r) => {
    if (r.n) { const n = document.createElement('sup'); n.textContent = r.n; return n; }
    return document.createTextNode(`${r.t} `);
  }));
}

/**
 * Pick a video: `{ youtube, start }` or `{ file }`, or null (cancelled).
 * @param {{ item?: any }} [o]
 */
export function pickVideo({ item = null } = {}) {
  return new Promise((resolve) => {
    let answer = null;
    const d = dialog({ title: item ? 'Replace the video' : 'Add a video', width: 520, onclose: () => resolve(answer) });
    const link = h('input', { type: 'url', placeholder: 'https://www.youtube.com/watch?v=…', 'aria-label': 'YouTube link', autocomplete: 'off', value: item && item.youtube ? `https://youtu.be/${item.youtube}` : '' });
    const note = h('p.sl-note', { role: 'status' });
    const pv = h('div.sl-media', { hidden: true });
    const add = btn(item ? 'Use this video' : 'Add the video', { cls: 'primary', onclick: () => go() });
    add.disabled = true;
    const check = () => {
      const id = youtubeIdFrom(link.value);
      add.disabled = !id;
      note.textContent = link.value.trim() && !id ? 'That is not a YouTube link. Copy it from YouTube’s Share button.' : '';
      note.dataset.tone = link.value.trim() && !id ? 'bad' : '';
      pv.hidden = !id;
      if (id) {
        pv.replaceChildren(
          h('div.sl-thumb', {}, h('img', { alt: '', src: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, onerror: (e) => { e.target.style.visibility = 'hidden'; } })),
          h('div', {}, h('b', { text: 'YouTube video' }), h('span.sl-small', { text: youtubeStartFrom(link.value) ? `Starts at ${youtubeStartFrom(link.value)} s` : 'Plays from YouTube; nothing is stored' })));
      }
    };
    link.addEventListener('input', check);
    link.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !add.disabled) { e.preventDefault(); go(); } });
    function go() {
      const id = youtubeIdFrom(link.value);
      if (!id) return;
      answer = { youtube: id, start: youtubeStartFrom(link.value) || 0 };
      d.close();
    }
    const file = h('input', { type: 'file', accept: VIDEO_TYPES.join(','), 'aria-label': 'A video file from this computer' });
    file.addEventListener('change', () => {
      const f = file.files && file.files[0];
      if (!f) return;
      answer = { file: f };
      d.close();
    });
    d.body.append(
      h('div.sl-field', {}, h('label', { text: 'A YouTube link' }), link),
      note, pv,
      h('div.sl-or', { text: 'or' }),
      h('label.sl-b.file-pick', { style: { justifySelf: 'start' } }, icon('import'), 'Choose a video file…', file),
      h('p.sl-small', { text: 'MP4, WebM or MOV, up to 200 MB. A file is stored with the slides; YouTube videos use no storage.' }));
    d.foot.append(add, btn('Cancel', { onclick: () => d.close() }));
    check();
    link.focus();
  });
}

/**
 * Look up a passage and add it: `{ ref, version, label, pages }`, or null.
 * @param {{ api: any }} o
 */
export function scriptureDialog({ api }) {
  return new Promise((resolve) => {
    let answer = null;
    let found = null;
    const d = dialog({ title: 'Add Scripture', width: 560, onclose: () => resolve(answer) });
    const ver = h('select', { 'aria-label': 'Version' }, h('option', { value: 'KJV', text: 'King James Version (KJV)' }), h('option', { value: 'ESV', text: 'English Standard Version (ESV)' }));
    const ref = h('input', { type: 'text', placeholder: 'John 3:16', 'aria-label': 'Reference', autocomplete: 'off' });
    const note = h('p.sl-note', { role: 'status' });
    const pv = h('div.sl-verse-pv', { hidden: true });
    const esv = h('p.sl-esv', { hidden: true }, `${ESV_NOTICE} ${ESV_NOTICE_LIMIT} `,
      h('a', { href: 'https://www.esv.org', target: '_blank', rel: 'noopener', text: 'esv.org' }), ' · ', h('a', { href: '/copyright/', target: '_blank', rel: 'noopener', text: 'Copyright' }));
    const add = btn('Add to the slide', { cls: 'primary', onclick: () => go() });
    add.disabled = true;
    let timer = 0;
    let asked = '';
    async function look() {
      const text = ref.value.trim();
      const key = `${ver.value}|${text}`;
      esv.hidden = ver.value !== 'ESV';
      if (!text) { found = null; add.disabled = true; pv.hidden = true; note.textContent = ''; return; }
      asked = key;
      note.dataset.tone = '';
      note.textContent = 'Looking it up…';
      const out = await lookupPassage(api, text, ver.value);
      if (asked !== key) return;
      if (!out.ok) { found = null; add.disabled = true; pv.hidden = true; note.textContent = out.error; note.dataset.tone = 'bad'; return; }
      found = out;
      add.disabled = false;
      note.textContent = out.pages.length === 1 ? `${out.label} · fits on one page on the TV` : `${out.label} · ${out.pages.length} pages on the TV`;
      versesInto(pv, out.pages.join(' '));
      pv.hidden = false;
    }
    const soon = () => { clearTimeout(timer); timer = setTimeout(look, ver.value === 'ESV' ? 900 : 350); };
    ref.addEventListener('input', soon);
    ver.addEventListener('change', look);
    ref.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (found) go(); else look(); } });
    function go() {
      if (!found) return;
      answer = { ref: found.ref, version: found.version, label: found.label, pages: found.pages };
      d.close();
    }
    d.body.append(
      h('div.sl-r2', { style: { gridTemplateColumns: 'minmax(0, 1fr) 200px' } }, h('div.sl-field', {}, h('label', { text: 'Reference' }), ref), h('div.sl-field', {}, h('label', { text: 'Version' }), ver)),
      h('p.sl-small', { text: 'Separate verses (John 3:16, 18), across chapters (John 3:16-4:2) or books (John 3:16; Romans 6:23).' }),
      note, pv, esv);
    d.foot.append(add, btn('Cancel', { onclick: () => d.close() }));
    ref.focus();
  });
}

/**
 * Crop a picture: drag the window, or its handles. Resolves the crop (fractions of the picture),
 * null for the whole picture, or undefined when cancelled.
 * @param {{ url: string, item: any }} o
 */
export function cropDialog({ url, item }) {
  return new Promise((resolve) => {
    let answer;
    const d = dialog({ title: 'Crop the picture', width: 820, onclose: () => resolve(answer) });
    const img = h('img', { alt: '', src: url, draggable: false });
    const area = h('div.sl-crop', {}, img);
    const dims = [0, 1, 2, 3].map(() => h('div.dim'));
    const win = h('div.win');
    for (const hd of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
      const pos = { nw: [0, 0], n: [50, 0], ne: [100, 0], e: [100, 50], se: [100, 100], s: [50, 100], sw: [0, 100], w: [0, 50] }[hd];
      win.append(h('span.sl-hd', { dataset: { h: hd }, style: { left: `${pos[0]}%`, top: `${pos[1]}%` } }));
    }
    area.append(...dims, win);
    let keep = true;
    const keepT = toggle(true, (on) => { keep = on; if (on) matchBox(); draw(); }, { label: 'Keep the box’s shape', words: false });
    d.body.append(area, h('div.sl-rowsb', {}, h('span', { text: 'Keep the box’s shape' }), keepT));
    let W = 0;
    let H = 0;
    let c = item.crop ? { ...item.crop } : { x: 0, y: 0, w: 1, h: 1 };
    const ratio = () => (item.w / item.h) * (H / W); // the box's shape, in fractions of this picture
    function matchBox() {
      // The biggest window of the box's shape inside the current one, centred on it.
      const r = ratio();
      let w = c.w;
      let hh = w / r;
      if (hh > c.h) { hh = c.h; w = hh * r; }
      if (hh > 1) { hh = 1; w = r; }
      if (w > 1) { w = 1; hh = 1 / r; }
      c = clampC({ x: c.x + (c.w - w) / 2, y: c.y + (c.h - hh) / 2, w, h: hh });
    }
    const clampC = (q) => {
      const w = Math.min(1, Math.max(0.02, q.w));
      const hh = Math.min(1, Math.max(0.02, q.h));
      return { x: Math.min(1 - w, Math.max(0, q.x)), y: Math.min(1 - hh, Math.max(0, q.y)), w, h: hh };
    };
    function draw() {
      const L = c.x * W;
      const T = c.y * H;
      const R = (c.x + c.w) * W;
      const B = (c.y + c.h) * H;
      Object.assign(win.style, { left: `${L}px`, top: `${T}px`, width: `${R - L}px`, height: `${B - T}px` });
      Object.assign(dims[0].style, { left: '0', top: '0', width: `${W}px`, height: `${T}px` });
      Object.assign(dims[1].style, { left: '0', top: `${B}px`, width: `${W}px`, height: `${H - B}px` });
      Object.assign(dims[2].style, { left: '0', top: `${T}px`, width: `${L}px`, height: `${B - T}px` });
      Object.assign(dims[3].style, { left: `${R}px`, top: `${T}px`, width: `${W - R}px`, height: `${B - T}px` });
    }
    img.addEventListener('load', () => {
      const maxW = Math.min(760, innerWidth - 100);
      const maxH = Math.min(460, innerHeight - 300);
      const s = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
      W = Math.round(img.naturalWidth * s);
      H = Math.round(img.naturalHeight * s);
      Object.assign(area.style, { width: `${W}px`, height: `${H}px` });
      if (!item.crop) matchBox();
      draw();
    });
    area.addEventListener('pointerdown', (e) => {
      if (!W) return;
      e.preventDefault();
      const hd = e.target.closest('.sl-hd');
      const onWin = e.target === win || hd;
      if (!onWin) return;
      const c0 = { ...c };
      const sx = e.clientX;
      const sy = e.clientY;
      area.setPointerCapture(e.pointerId);
      const move = (ev) => {
        const dx = ev.clientX - sx;
        const dy = ev.clientY - sy;
        if (!hd) { c = clampC({ ...c0, x: c0.x + dx / W, y: c0.y + dy / H }); draw(); return; }
        const b = resizeBox({ x: c0.x * W, y: c0.y * H, w: c0.w * W, h: c0.h * H }, hd.dataset.h, dx, dy, { keep, min: 12 });
        const x = Math.max(0, b.x);
        const y = Math.max(0, b.y);
        const r = Math.min(W, b.x + b.w);
        const btm = Math.min(H, b.y + b.h);
        if (keep && (x !== b.x || y !== b.y || r !== b.x + b.w || btm !== b.y + b.h)) return; // the shape would break at an edge
        c = clampC({ x: x / W, y: y / H, w: (r - x) / W, h: (btm - y) / H });
        draw();
      };
      const up = () => { area.removeEventListener('pointermove', move); area.removeEventListener('pointerup', up); };
      area.addEventListener('pointermove', move);
      area.addEventListener('pointerup', up);
    });
    const done = btn('Done', { cls: 'primary', onclick: () => {
      const r = (n) => Math.round(n * 10000) / 10000;
      const whole = c.x < 0.001 && c.y < 0.001 && c.w > 0.999 && c.h > 0.999;
      answer = whole ? null : { x: r(c.x), y: r(c.y), w: r(c.w), h: r(c.h) };
      d.close();
    } });
    d.foot.append(btn('The whole picture', { onclick: () => { c = { x: 0, y: 0, w: 1, h: 1 }; if (keep) { keepT.set(false); keep = false; } draw(); } }), h('span.grow'), done, btn('Cancel', { onclick: () => d.close() }));
    done.focus();
  });
}
