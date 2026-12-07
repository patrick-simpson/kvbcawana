// Cast slides: "Import a PowerPoint" (docs/CAST-SLIDES-FORMAT.md section 6; the approved
// mock-ups 7a and 7b). KVBC Awana's bridge, awanaCastHost.importDeck(bytes, name), has this
// computer's own PowerPoint make the slides: every text box an editable text item, everything
// else each slide's background picture. Here: the progress card (the look of the desk's slides
// progress card), each background PNG sent as an asset, ids given (castSlides newSlideId /
// newItemId), the deck POSTed, then the summary, and "Open in the editor".
//
// Without the bridge (a plain browser, an older app): it says it needs the KVBC Awana app.

import { sanitizeDeck } from '../../shared/castSlides.js';
import { thumbBox } from './draw.js';
import { itemWords, sizeWords } from './logic.js';
import { btn, dialog, h, icon } from './ui.js';

const MAX_BYTES = 40 * 1024 * 1024;
const STEPS = [
  ['open', 'Opening the PowerPoint'],
  ['make', 'Reading the words and drawing each slide'],
  ['send', 'Sending each slide’s background'],
  ['save', 'Putting the slideshow together'],
];

/** Why an import failed, in plain words. */
export function importWords(reason) {
  const r = String(reason || '');
  if (/cancelled/.test(r)) return 'Not imported. That older PowerPoint file was not opened.';
  if (/no-?powerpoint|not-installed|missing/.test(r)) return 'PowerPoint is not on this computer, so it cannot make editable slides here.';
  if (/busy/.test(r)) return 'PowerPoint is busy with another file. Try again in a minute.';
  if (/time/.test(r)) return 'PowerPoint took too long with that file. Try again, or save it again from PowerPoint first.';
  if (/type|format|not-pptx/.test(r)) return 'That is not a PowerPoint (.pptx) file.';
  if (/too-?big|size/.test(r)) return 'That PowerPoint is too big: up to 40 MB.';
  if (/linked/.test(r)) return 'That PowerPoint links to pictures or files outside it, so it is not opened here. In PowerPoint, choose File, Info, Edit Links to Files, break the links, save it, then import it again.';
  if (/password|protected/.test(r)) return 'That PowerPoint has a password. Save a copy without one, then import it.';
  return 'PowerPoint could not make slides from that file. Try again, or open it in PowerPoint and save it again first.';
}

/**
 * @param {{ api: any, ids: { deck: () => string, slide: () => string, item: () => string },
 *   onOpen: (deck: any) => void, onDone?: () => void, file?: File }} o
 */
export async function importPowerPoint(o) {
  const host = window.awanaCastHost;
  if (!host || typeof host.importDeck !== 'function') {
    const d = dialog({ title: 'Importing needs the KVBC Awana app', width: 480 });
    d.body.append(
      h('p', { text: 'A PowerPoint is made into editable slides by PowerPoint itself, on the lobby computer, through the KVBC Awana app (version 12 or newer).' }),
      h('p.sl-small', { text: 'Open Cast control from the KVBC Awana app on the lobby computer to import. You can still make and edit slideshows here.' }));
    const ok = btn('Close', { cls: 'primary', onclick: () => d.close() });
    d.foot.append(ok);
    ok.focus();
    return;
  }
  const file = o.file || await choose();
  if (!file) return;
  if (!/\.pptx$/i.test(file.name)) { fail0('That is not a PowerPoint (.pptx) file. In PowerPoint, choose File, Save As, PowerPoint Presentation, then import that.'); return; }
  if (file.size > MAX_BYTES) { fail0('That PowerPoint is too big: up to 40 MB.'); return; }

  const started = Date.now();
  let cancelled = false;
  const ctl = new AbortController();
  const d = dialog({ title: 'Importing a PowerPoint', width: 600, sticky: true });
  const pct = h('span', { text: '0%' });
  const fill = h('i', { style: { width: '0%' } });
  const head = h('b', { text: 'Making editable slides' });
  const steps = STEPS.map(([id, words]) => {
    const sub = h('small');
    const li = h('li.sl-step', { dataset: { step: id, state: '' } }, h('span.m'), h('div', {}, h('b', { text: words }), sub));
    li.sub = sub;
    return li;
  });
  const prog = h('div.sl-prog', { role: 'group', 'aria-label': 'Progress' },
    h('div.top', {}, head, pct),
    h('div.sl-pbar', { role: 'progressbar', 'aria-label': 'Importing', 'aria-valuemin': '0', 'aria-valuemax': '100' }, fill),
    h('ol.sl-steps', {}, ...steps));
  const line = h('p', { role: 'status', text: 'Reading the file…' });
  d.body.append(fileLine(file), prog, line);
  const cancel = btn('Cancel', { onclick: () => { cancelled = true; ctl.abort(); d.close(); } });
  d.foot.append(cancel);
  cancel.focus();

  let shown = 0;
  const setPct = (n) => {
    shown = Math.max(shown, Math.min(100, n));
    pct.textContent = `${Math.round(shown)}%`;
    fill.style.width = `${shown}%`;
    prog.querySelector('.sl-pbar').setAttribute('aria-valuenow', String(Math.round(shown)));
  };
  const step = (id, state, sub) => {
    const li = steps.find((s) => s.dataset.step === id);
    li.dataset.state = state;
    li.querySelector('.m').replaceChildren(...(state === 'done' ? [icon('check', 12)] : state === 'failed' ? [icon('x', 12)] : []));
    if (sub !== undefined) li.sub.textContent = sub;
  };
  const failed = (id, words) => {
    if (cancelled) return;
    step(id, 'failed');
    prog.dataset.tone = 'bad';
    line.textContent = words;
    cancel.textContent = 'Close';
    const again = btn('Try another file', { onclick: () => { d.close(); importPowerPoint({ ...o, file: undefined }); } });
    d.foot.prepend(again);
    d.sticky = false;
  };

  // 1. The file's bytes.
  step('open', 'active');
  let bytes;
  try { bytes = new Uint8Array(await file.arrayBuffer()); } catch { failed('open', 'That file could not be read. Try again.'); return; }
  if (cancelled) return;
  step('open', 'done');
  setPct(5);

  // 2. PowerPoint on this computer makes the slides (one call; the bar creeps on an estimate).
  step('make', 'active', 'PowerPoint on this computer is working…');
  line.textContent = 'PowerPoint on this computer is turning each slide into an editable slide…';
  const estimate = 6000 + (file.size / (1024 * 1024)) * 2500;
  const creep = setInterval(() => {
    const t = Date.now() - started;
    setPct(5 + 50 * (1 - Math.exp(-t / estimate)));
    step('make', 'active', `PowerPoint on this computer is working… ${Math.round(t / 1000)} s`);
  }, 400);
  let res;
  try {
    res = await host.importDeck(bytes, file.name, (p) => {
      // A newer bridge may tell how far it is: { slide, slides }.
      if (p && p.slides > 0) step('make', 'active', `Slide ${Math.min(p.slide, p.slides)} of ${p.slides}`);
    });
  } catch {
    res = { ok: false, reason: 'error' };
  }
  clearInterval(creep);
  if (cancelled) return;
  if (!res || !res.ok || !res.deck || !Array.isArray(res.deck.slides)) { failed('make', importWords(res && res.reason)); return; }
  const raw = res.deck;
  const n = raw.slides.length;
  const texts = raw.slides.reduce((k, s) => k + (s.items || []).filter((i) => i.kind === 'text').length, 0);
  step('make', 'done', `${texts} text box${texts === 1 ? '' : 'es'} on ${n} slide${n === 1 ? '' : 's'}`);
  setPct(55);

  // 3. Each background picture, sent as an asset.
  const backs = Array.isArray(res.backgrounds) ? res.backgrounds : [];
  step('send', 'active', `Slide 1 of ${n}`);
  line.textContent = 'Sending each slide’s background to the slides storage…';
  const deck = { v: 1, id: o.ids.deck(), title: String(raw.title || file.name.replace(/\.pptx$/i, '')).slice(0, 80), rev: 0, updatedAt: '', slides: [] };
  for (let i = 0; i < n; i += 1) {
    const s = raw.slides[i] || {};
    const slide = { ...s, id: o.ids.slide(), background: { ...(s.background || {}) }, items: (s.items || []).map((it) => ({ ...it, id: o.ids.item() })) };
    const png = backs[i];
    if (png && png.byteLength) {
      const blob = new Blob([png], { type: 'image/png' });
      let up = null;
      for (let tries = 0; tries < 2 && !(up && up.ok); tries += 1) {
        if (cancelled) return;
        up = await o.api.upload(blob, { name: `${deck.title} ${i + 1}.png`.slice(0, 80), type: 'image/png', signal: ctl.signal, onProgress: (f) => setPct(55 + 40 * ((i + f) / n)) });
      }
      if (cancelled) return;
      if (!up || !up.ok) { failed('send', up && (up.status === 413 || up.reason === 'storage-full') ? 'Slides storage is full. Delete a slideshow you no longer need, then try again.' : 'The slides’ pictures could not be sent (the internet?). Try again.'); return; }
      slide.background.asset = up.id;
      slide.background.fit = slide.background.fit || 'cover';
    }
    deck.slides.push(slide);
    step('send', 'active', `Slide ${Math.min(i + 2, n)} of ${n}`);
    setPct(55 + 40 * ((i + 1) / n));
  }
  step('send', 'done', `${n} picture${n === 1 ? '' : 's'}`);

  // 4. The deck.
  step('save', 'active');
  cancel.disabled = true;
  line.textContent = 'Putting the slideshow together…';
  const clean = sanitizeDeck(deck);
  const r = clean ? await o.api.create(clean.title, clean) : { ok: false, status: 400 };
  cancel.disabled = false;
  if (cancelled) return;
  const stored = r.ok && r.body ? sanitizeDeck(r.body.deck) : null;
  if (!stored) { failed('save', r.status === 413 ? 'Slides storage is full, or the slideshow is too big. Delete one you no longer need, then try again.' : 'The slideshow could not be stored. Try again.'); return; }
  step('save', 'done');
  setPct(100);
  d.close();
  o.onDone && o.onDone();
  summary(stored, file, Date.now() - started, Array.isArray(res.report) ? res.report : [], o);

  function fail0(words) {
    const x = dialog({ title: 'That file cannot be imported', width: 460 });
    x.body.append(h('p', { text: words }));
    const ok = btn('Close', { cls: 'primary', onclick: () => x.close() });
    x.foot.append(ok);
    ok.focus();
  }
}

function choose() {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept: '.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation', style: { display: 'none' } });
    input.addEventListener('change', () => { resolve(input.files && input.files[0] ? input.files[0] : null); input.remove(); });
    input.addEventListener('cancel', () => { resolve(null); input.remove(); });
    document.body.append(input);
    input.click();
  });
}

function fileLine(file) {
  return h('div.sl-fileline', {}, h('span.sl-ppt', { text: 'P' }), h('div', {}, h('b', { text: file.name }), h('span.sl-small', { text: `${sizeWords(file.size)} · from this computer` })));
}

/** The result (mock-up 7b): every slide, its editable words, notes and warnings. */
function summary(deck, file, ms, report, o) {
  const d = dialog({ title: '', width: 1040, label: `${deck.title} is ready` });
  const n = deck.slides.length;
  const texts = deck.slides.reduce((k, s) => k + s.items.filter((i) => i.kind === 'text').length, 0);
  const notes = deck.slides.some((s) => s.notes);
  const secs = Math.max(1, Math.round(ms / 1000));
  d.body.prepend(h('div.sl-fileline', {}, h('span.sl-ppt', { text: 'P' }), h('div', {},
    h('h2', { text: `${deck.title} is ready`, style: { fontSize: '20px', lineHeight: '28px' } }),
    h('span.sl-small', { text: `${n} slide${n === 1 ? '' : 's'} from ${file.name} · took ${secs < 90 ? `${secs} seconds` : `${Math.round(secs / 60)} minutes`}` }))));
  d.body.querySelector('h2:empty')?.remove();
  const words = texts
    ? [h('b', { text: 'Every text box can be edited.' }), ` Pictures, shapes and charts stay as each slide’s background, drawn by PowerPoint, so the slides look like the original.${notes ? ' Speaker notes came along.' : ''}`]
    : [h('b', { text: 'The slides look like the original.' }), ` They had no text boxes to make editable: each is a picture drawn by PowerPoint, and words can be added on top.${notes ? ' Speaker notes came along.' : ''}`];
  d.body.append(h('div.sl-infobar', {}, icon('ok'), h('div', {}, ...words)));
  const list = h('ol.sl-ilist', { 'aria-label': 'The imported slides' });
  deck.slides.forEach((s, i) => {
    const t = s.items.filter((x) => x.kind === 'text');
    const lines = t.map(itemWords).map((w) => w.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const rep = report.find((r) => Number(r.slide) === i + 1) || { warnings: [] };
    const badges = [];
    if (t.length) badges.push(h('span.sl-badge.ok', {}, icon('check', 12), `${t.length} text box${t.length === 1 ? '' : 'es'}, editable`));
    if (s.notes) badges.push(h('span.sl-badge', { text: 'Notes' }));
    for (const w of rep.warnings || []) badges.push(h('span.sl-badge.warn', { text: String(w).slice(0, 80), title: String(w) }));
    list.append(h('li.sl-irow', {},
      h('span.n', { text: String(i + 1) }),
      thumbBox(s, o.api.assetUrl),
      h('div.w', {}, h('b', { text: lines[0] || `Slide ${i + 1}` }), h('small', { text: lines.slice(1).join(' · ') || (t.length ? '' : 'A picture of the slide') })),
      h('div.bs', {}, ...badges)));
  });
  d.body.append(list);
  const openB = btn('Open in the editor', { icon: 'pencil', cls: 'primary', onclick: () => { d.close(); o.onOpen(deck); } });
  d.foot.append(
    btn('Import another', { icon: 'import', onclick: () => { d.close(); importPowerPoint({ ...o, file: undefined }); } }),
    h('span.grow'),
    btn('Close', { onclick: () => d.close() }),
    openB);
  openB.focus();
}
