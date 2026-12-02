// Cast slides: the full-window editor (KVBC Awana 12, docs/CAST-SLIDES-V12.md; the approved
// mock-ups cast-mockups/v12/shots/2-5 and 8). Left: the slides (numbered, the current one
// marked, hidden ones dimmed; drag to reorder; right-click Duplicate / Hide / Delete; New slide
// in the church's layouts). Middle: the slide drawn by THE renderer (render.js, mode 'edit'),
// scaled with fitStage, under an overlay for selection, handles, guides and the readout. Right:
// the inspector (inspector.js). Top: the title, Saved / Saving… / Not saved, Insert, Undo /
// Redo, the LIVE chip and Present.
//
// Owner's bar: "The interface needs to be clean and intuitive and not buggy." So every change
// goes through ONE path (change()): the deck is cleaned by shared castSlides.js, a snapshot goes
// on the undo history (typing coalesced), and the save is scheduled (PUT about 1.6 s after the
// last change, and on leaving). What is on the canvas is always the renderer's own drawing of
// the deck, except during a drag (boxes moved directly, committed on release) and while typing
// in a text box (the browser's editing box, read back as paragraphs of runs: never HTML).
//
// 12.1 (motion and sound): a text box grows downward as words are typed or pasted (and as its
// look changes in the inspector), so words never spill over what is below; Insert > Sound…
// puts a sound on the slide (an asset, drawn here as a small speaker, never on the TV); each
// built item wears its step number on the canvas, each slide's thumbnail a small note of its
// transition, builds and sound; and Preview plays the slide's transition and builds in the
// canvas with THE motion module the TV uses (slides/motion.js).

import { CHURCH, LAYOUTS, STAGE_H, STAGE_W, buildCount, deckTooBig, itemStep, layoutSlide, sanitizeDeck, sanitizeSlide, slideTransition, SLIDES_MAX } from '../../shared/castSlides.js';
import { fitStage, renderSlide, settleSlide, updateLive } from '../../slides/render.js';
import { applyBuild, playTransition, reducedMotion } from '../../slides/motion.js';
import { AUDIO_ACCEPT, AUDIO_MAX, IMAGE_MAX, IMAGE_TYPES, VIDEO_MAX, VIDEO_TYPES, uploadWords } from './api.js';
import { pickVideo, scriptureDialog, cropDialog } from './dialogs.js';
import { thumbBox, drawThumb } from './draw.js';
import { createInspector } from './inspector.js';
import * as L from './logic.js';
import { btn, closeMenus, dialog, h, icon, openMenu, place } from './ui.js';

// About 1.6 s after the last change (a test may shorten it: window.castSlidesTuning.saveMs).
const SAVE_AFTER_MS = Number(globalThis.castSlidesTuning && globalThis.castSlidesTuning.saveMs) || 1600;
const SNAP_PX = 6; // screen pixels within which an item snaps to a guide
const ZOOMS = [0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2];
const DARK = new Set(['#344f3d', '#3a332a', '#000000', '#14110e', '#8d7c69']);

/** A colour that reads on a slide's background (cream on the dark church colours, else charcoal). */
function inkFor(bg) {
  const c = String(bg || CHURCH.cream).toLowerCase();
  if (DARK.has(c)) return CHURCH.cream;
  const n = parseInt(c.slice(1), 16);
  const lum = 0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255);
  return lum < 128 ? CHURCH.cream : CHURCH.charcoal;
}

/**
 * Open a deck in the editor. Returns { state(body), flush(), close() }.
 * @param {{ api: any, deck: any, ids: { slide: () => string, item: () => string },
 *   fresh?: boolean, live: () => ({ deck: string, slide: string } | null),
 *   present: (deck: any, fromId?: string) => Promise<{ ok: boolean, words: string }>,
 *   touch?: () => void, onClose: (deck: any) => void }} o
 */
export function openEditor(o) {
  const { api, ids } = o;
  let deck = sanitizeDeck(o.deck);
  if (!deck.slides.length) deck.slides.push(layoutSlide('title-text', Math.random));
  let rev = deck.rev;
  let cur = 0;
  /** @type {string[]} the selected item ids (in the order picked) */
  let sel = [];
  /** @type {{ id: string, body: HTMLElement } | null} the text box being typed in */
  let editing = null;
  let zoom = 'fit';
  let scale = 0.5;
  let snapOn = true;
  const keepShape = { image: true, video: true };
  let clip = null;
  let pastes = 0;
  let gesture = null; // { guides, readout, band, ghost } while dragging
  let liveNow = null;
  let hover = '';
  let closed = false;
  /** The Preview playing in the canvas (12.1). @type {{ layer: HTMLElement, cancelled: boolean } | null} */
  let previewing = null;
  const history = L.createHistory();

  const slide = () => deck.slides[cur];
  const itemById = (id) => slide().items.find((i) => i.id === id);
  const selected = () => sel.map(itemById).filter(Boolean);
  const plain = () => ({ ...deck, rev: 0, updatedAt: '' });
  const snap = () => ({ d: JSON.stringify(plain()), slide: slide() ? slide().id : '', sel: [...sel] });

  /* ── The window ── */

  const root = h('div.sl-ed.sl-root', { id: 'slides-editor', role: 'application', 'aria-label': `Editing ${deck.title}` });
  const top = h('header.sl-top');
  const body = h('div.sl-body');
  root.append(top, body);

  // Top bar.
  const titleIn = h('input', { type: 'text', maxlength: '80', 'aria-label': 'Slideshow title', spellcheck: 'false' });
  const saved = h('div.sl-saved', { role: 'status', 'aria-live': 'polite' });
  const undoB = btn('Undo', { icon: 'undo', cls: 'bare undo', label: 'Undo (Ctrl+Z)', title: 'Undo (Ctrl+Z)', onclick: () => undo() });
  const redoB = btn('', { icon: 'redo', cls: 'bare icon', label: 'Redo (Ctrl+Y)', title: 'Redo (Ctrl+Y)', onclick: () => redo() });
  // The slim toolbar (owner 2026-12-01, super simple): Text, Picture, Video, Layout (its menu also
  // puts a shape, a sound, Scripture, a countdown or the clock on the slide), Undo; More (…) for
  // Redo, Preview, Present and the full side panel; Done.
  const insertB = btn('Layout', { icon: 'layout', cls: 'bare ql', title: 'Layout, and more to put on the slide', onclick: () => insertMenu() });
  insertB.append(icon('chev', 16));
  insertB.setAttribute('aria-haspopup', 'menu');
  const moreB = btn('', { icon: 'more', cls: 'bare icon', label: 'More', title: 'More: Redo, Preview, Present, all the options', onclick: () => moreMenu() });
  moreB.setAttribute('aria-haspopup', 'menu');
  const tvchip = h('div.sl-tvchip', { hidden: true });
  const previewB = btn('Preview', { icon: 'eye', cls: 'bare', title: 'Preview: play this slide’s transition and builds here (Esc stops it)', onclick: () => previewSlide() });
  // (Present, Preview and Redo live in More now; the buttons stay as the menu's own handles.)
  const presentB = btn('Present', { icon: 'play', title: 'Present: the slideshow goes into the plan and up on the TV', onclick: () => doPresent() });
  const presentMore = moreB;
  const doneB = btn('Done', { cls: 'primary done', title: 'Done: back to the slideshows (everything is saved as you go)', onclick: () => leave() });
  top.append(
    btn('', { icon: 'back', cls: 'bare back', label: 'Back to the slideshows', title: 'Back to the slideshows', onclick: () => leave() }),
    h('div.sl-title', {}, titleIn, icon('pencil', 16)),
    saved,
    h('span.sl-vsep'),
    btn('Text', { icon: 'text', cls: 'bare ql', title: 'A text box (T)', onclick: () => insertText() }),
    btn('Picture', { icon: 'picture', cls: 'bare ql', title: 'A picture from this computer (P)', onclick: () => insertPicture() }),
    btn('Video', { icon: 'video', cls: 'bare ql', title: 'A YouTube video or a video file', onclick: () => insertVideo() }),
    insertB,
    h('span.sl-vsep'),
    undoB,
    h('span.grow'),
    tvchip,
    moreB,
    doneB);

  // Left rail.
  const railCount = h('small');
  const tl = h('div.sl-tl', { role: 'listbox', 'aria-label': 'Slides', tabindex: '-1' });
  const tlist = h('ol');
  tl.append(tlist);
  const newB = btn('New slide', { icon: 'plus', onclick: () => addSlide('title-text') });
  const newMore = btn('', { icon: 'chev', label: 'New slide with a layout', title: 'New slide with a layout', onclick: () => layoutPicker(newMore) });
  const rail = h('aside.sl-rail', {}, h('div.h', {}, h('b', { text: 'Slides' }), railCount), h('div.newslide.sl-split', {}, newB, newMore), tl);

  // Centre.
  const vp = h('div.sl-vp', { tabindex: '-1', 'aria-label': 'The slide' });
  const sheet = h('div.sl-sheet');
  const stagebox = h('div.sl-stagebox');
  const ov = h('div.sl-ov');
  let stage = h('div');
  stagebox.append(stage, ov);
  sheet.append(stagebox);
  vp.append(sheet);
  const notesIn = h('textarea', { id: 'sl-notes-in', rows: '2', placeholder: 'Notes for whoever presents (click to type)', 'aria-label': 'Speaker notes', spellcheck: 'true' });
  const notes = h('div.sl-notes', {}, h('label', { for: 'sl-notes-in', text: 'Speaker notes' }), h('span.why', { text: 'Only on this computer, never on the TV' }), notesIn);
  const where = h('span');
  const snapB = btn('', { cls: 'bare', title: 'Snap to the slide’s edges and middle, and to other items (hold Alt to place freely)', onclick: () => { snapOn = !snapOn; drawBar(); } });
  const zoomV = h('span.zoomv');
  const bar = h('div.sl-bar', {},
    where, snapB, h('span.grow'),
    btn('', { icon: 'minus', cls: 'bare icon', label: 'Zoom out', title: 'Zoom out (Ctrl+-)', onclick: () => zoomBy(-1) }),
    zoomV,
    btn('', { icon: 'plus', cls: 'bare icon', label: 'Zoom in', title: 'Zoom in (Ctrl+=)', onclick: () => zoomBy(1) }),
    btn('Fit', { icon: 'fit', cls: 'bare', title: 'Fit the slide in the window (Ctrl+0)', onclick: () => { zoom = 'fit'; layout(); } }));
  const centre = h('main.sl-centre', {}, vp, notes, bar);

  // Right.
  const inspEl = h('div.sl-insp', { 'aria-label': 'Settings for what is selected' });
  // More options (owner 2026-12-01): the full side panel, out of the way until asked for.
  const side = h('aside.sl-side', { 'aria-label': 'More options' },
    h('div.sl-sidehead', {}, h('h2', { text: 'More options' }), btn('Close', { icon: 'x', cls: 'bare', title: 'Close More options', onclick: () => setMore(false) })),
    inspEl);
  // The small panel by what is selected: size, colour, bold, italic, More options.
  const floaty = h('div.sl-floaty', { role: 'group', 'aria-label': 'Quick settings', hidden: true });
  stagebox.append(floaty);
  let floatyKey = '';
  const slideOpts = btn('Slide options', { icon: 'settings', cls: 'sl-slideopts', title: 'The slide: background, transition, layout, hide', onclick: () => setMore(true) });
  centre.append(slideOpts);
  body.append(rail, centre, side);
  root.dataset.more = 'false';
  document.body.append(root);

  const inspector = createInspector(inspEl, {
    deck: () => deck, slide, selected, editing: () => editing, api, ids,
    change, setItems, textMark, textLook, lineUp, restack, removeSelected,
    changeLayout, keepShape, liveSlide: () => (liveNow && liveNow.deck === deck.id ? liveNow.slide : ''),
    pictureForBackground, replacePicture, crop: (it) => cropItem(it), replaceVideo: (it) => insertVideo(it),
    replaceSound: (it) => insertSound(it), preview: () => previewSlide(),
    refreshScripture: (it, out) => setItems((x) => { if (x.id === it.id) Object.assign(x, out); }, ''),
    toast,
  });

  /* ── Every change goes through here ── */

  /**
   * Change the deck: `fn(slide, deck)` edits it in place; the slide (or the whole deck, `whole`)
   * is cleaned; the history records it (`key` coalesces); the save is scheduled; and what shows
   * is redrawn (`render`: 'all' | 'stage' | 'rail' | 'top' | 'none').
   */
  function change(fn, { key = '', render = 'stage', whole = false } = {}) {
    stopPreview();
    fn(slide(), deck);
    if (whole) {
      const r = rev;
      deck = sanitizeDeck(deck) || deck;
      deck.rev = r;
      cur = Math.max(0, Math.min(cur, deck.slides.length - 1));
    } else {
      const s = sanitizeSlide(slide());
      if (s) deck.slides[cur] = s;
    }
    sel = sel.filter((id) => itemById(id));
    if (history.push(snap(), key)) dirty();
    redraw(render);
  }

  /** Apply `fn(item)` to each selected item (a text box whose words now need more room grows). */
  function setItems(fn, key = 'insp') {
    const want = new Set(sel);
    change((s) => {
      for (const it of s.items) {
        if (!want.has(it.id)) continue;
        const before = it.kind === 'text' ? textShape(it) : '';
        fn(it);
        if (it.kind === 'text' && textShape(it) !== before) it.h = L.grownHeight(it, neededHeight(it));
      }
    }, { key: key ? `${key}:${sel.join()}` : '', render: 'stage' });
  }

  /* ── A text box grows as its words need (12.1, like PowerPoint) ── */

  /** What decides a text box's height: its words, their look and its width. */
  const textShape = (it) => JSON.stringify([it.paragraphs, it.size, it.font, it.weight, it.lineHeight, it.letterSpacing, it.caps, it.w]);
  let measurer = null;
  /** The height (stage px) a text item's words take at its width, drawn out of sight by THE renderer. */
  function neededHeight(it) {
    if (!measurer) {
      measurer = h('div.sl-measure', { 'aria-hidden': 'true' });
      Object.assign(measurer.style, { position: 'fixed', left: '-30000px', top: '0', width: `${STAGE_W}px`, height: `${STAGE_H}px`, visibility: 'hidden', pointerEvents: 'none' });
      root.append(measurer);
    }
    const st = renderSlide({ id: slide().id, background: {}, items: [{ ...it, x: 0, y: 0, rotate: 0 }] }, { mode: 'thumb', autoFit: false });
    measurer.replaceChildren(st);
    const words = st.querySelector('.cs-text-body');
    const n = words ? words.offsetHeight : 0;
    measurer.replaceChildren();
    return n;
  }
  /** The box being typed in, grown to its words (the words box as drawn is the measure). */
  function growEditing() {
    if (!editing) return;
    const id = editing.id;
    const it = itemById(id);
    if (!it) return;
    const want = L.grownHeight(it, editing.body.offsetHeight);
    if (want === it.h) return;
    change((s) => { const x = s.items.find((y) => y.id === id); if (x) x.h = want; }, { key: `type:${id}`, render: 'none' });
    const box = boxEl(id);
    if (box) box.style.height = `${want}px`;
    drawOverlay();
    inspector.update();
  }

  function redraw(what) {
    if (what === 'none') { thumbSoon(); drawTop(); return; }
    if (what === 'top') { drawTop(); return; }
    if (what === 'rail' || what === 'all') drawRail();
    else thumbSoon();
    drawStage();
    inspector.render();
    drawTop();
    drawBar();
    drawNotes();
  }

  function undo() {
    if (editing) finishEditing();
    const s = history.undo();
    if (s) restore(s);
  }
  function redo() {
    if (editing) finishEditing();
    const s = history.redo();
    if (s) restore(s);
  }
  function restore(s) {
    const was = deck;
    deck = { ...JSON.parse(s.d), rev, updatedAt: was.updatedAt };
    const i = deck.slides.findIndex((x) => x.id === s.slide);
    cur = i >= 0 ? i : Math.min(cur, deck.slides.length - 1);
    sel = (s.sel || []).filter((id) => itemById(id));
    dirty();
    redraw('all');
  }

  /* ── Saving: debounced, and on leaving ── */

  let saveTimer = 0;
  let saving = null;
  let sentD = JSON.stringify(plain()); // what the Worker holds (as far as this editor knows)
  let backoff = 0;
  let saveWhy = '';
  let state = 'saved'; // 'saved' | 'unsaved' | 'saving' | 'bad' | 'wait'

  function dirty() {
    clearTimeout(saveTimer);
    if (state !== 'saving') setState('unsaved');
    saveTimer = setTimeout(() => save(), SAVE_AFTER_MS);
  }

  function setState(s, why = '') {
    state = s;
    saveWhy = why;
    drawSaved();
  }

  /** Save now (one at a time; a change made meanwhile is saved after). Resolves true when saved. */
  async function save() {
    clearTimeout(saveTimer);
    if (saving) { await saving; return save(); }
    const d = JSON.stringify(plain());
    if (d === sentD) { setState('saved'); return true; }
    if (deckTooBig(deck)) { setState('bad', 'Too big to save. Take out some slides or words, or split it in two.'); return false; }
    setState('saving');
    const out = { ...deck };
    saving = api.save(deck.id, rev, out);
    const r = await saving;
    saving = null;
    if (closed && !r.ok) return false;
    if (r.ok && r.body && r.body.deck) {
      rev = Number(r.body.deck.rev) || rev + 1;
      deck.rev = rev;
      if (r.body.deck.updatedAt) deck.updatedAt = r.body.deck.updatedAt;
      sentD = d;
      backoff = 0;
      // The plan's thumbnails of this deck redraw at once (docs/CAST-SLIDES-FORMAT.md section 5).
      const desk = window.castDesk;
      if (desk && typeof desk.deckSaved === 'function') { try { desk.deckSaved(JSON.parse(JSON.stringify(deck))); } catch { /* the plan redraws by itself later */ } }
      if (JSON.stringify(plain()) !== sentD) { setState('unsaved'); saveTimer = setTimeout(() => save(), SAVE_AFTER_MS); return true; }
      setState('saved');
      return true;
    }
    if (r.status === 409 && r.body && r.body.deck) {
      // Changed somewhere else (it should not happen with one editor): the newest copy wins.
      const fresh = sanitizeDeck(r.body.deck);
      if (fresh) {
        if (editing) stopEditing(false);
        deck = fresh;
        rev = fresh.rev;
        sentD = JSON.stringify(plain());
        cur = Math.min(cur, deck.slides.length - 1);
        sel = sel.filter((id) => itemById(id));
        history.reset(snap());
        redraw('all');
        setState('saved');
        toast('This slideshow was changed somewhere else, so its newest copy is open now. Your last change may need doing again.', { tone: 'bad', ms: 9000 });
        return false;
      }
    }
    if (r.status === 400 && r.body && r.body.reason === 'asset-missing') {
      const ok = await bringBack(Array.isArray(r.body.missing) ? r.body.missing : []);
      if (ok) return save();
      setState('bad', 'A picture could not be sent again.');
      saveTimer = setTimeout(() => save(), 10000);
      return false;
    }
    if (r.status === 400 && r.body && r.body.reason === 'esv') { setState('bad', 'Too many ESV verses are saved in slideshows. Use the King James text, or take some out.'); return false; }
    if (r.status === 429) {
      backoff = Math.min(30000, backoff ? backoff * 2 : 2000);
      setState(backoff >= 8000 ? 'wait' : 'saving', backoff >= 8000 ? 'Saving paused for a moment' : '');
      saveTimer = setTimeout(() => save(), backoff);
      return false;
    }
    if (r.status === 413) { setState('bad', r.body && r.body.reason === 'deck-too-big' ? 'Too big to save. Take out some slides or words, or split it in two.' : 'Slides storage is full, so this was not saved. Delete a slideshow you no longer need.'); return false; }
    if (r.status === 404) { setState('bad', 'This slideshow was deleted on another screen.'); return false; }
    setState('bad', r.status === 0 ? 'Not saved (the internet?). It tries again by itself.' : r.status === 401 ? 'Not saved: this computer is not signed in.' : 'Not saved. It tries again by itself.');
    if (r.status !== 401) saveTimer = setTimeout(() => save(), 10000);
    return false;
  }

  /** Save whatever is waiting, now (leaving, presenting). */
  async function flush() {
    clearTimeout(saveTimer);
    if (saving) await saving;
    if (JSON.stringify(plain()) === sentD) { setState('saved'); return true; }
    return save();
  }

  /**
   * Pictures the Worker no longer has (deleted when a save stopped using them, then Undo brought
   * them back): sent again from the bytes this session kept, under new ids, silently. Only a
   * picture whose bytes are not here is taken out, and the person told plainly.
   */
  async function bringBack(missing) {
    const map = {};
    const lost = [];
    for (const id of missing) {
      const blob = api.blobOf(id);
      if (!blob) { lost.push(id); continue; }
      const meta = api.infoOf(id) || {};
      const up = await api.upload(blob, { type: meta.type || blob.type, name: meta.name || '' });
      if (!up.ok) return false;
      map[id] = up.id;
    }
    let d = L.swapAssets(deck, map);
    if (lost.length) {
      d = L.dropAssets(d, lost);
      toast(lost.length === 1 ? 'A picture had been taken out of storage and could not be brought back. Add it again.' : `${lost.length} pictures had been taken out of storage and could not be brought back. Add them again.`, { tone: 'bad', ms: 9000 });
    }
    deck = { ...d, rev, updatedAt: deck.updatedAt };
    sel = sel.filter((id) => itemById(id));
    history.note({ d: JSON.stringify(plain()) });
    redraw('all');
    return true;
  }

  function drawSaved() {
    saved.dataset.state = state === 'saving' ? 'saving' : state === 'bad' ? 'bad' : state === 'wait' ? 'wait' : '';
    const ic = state === 'bad' ? 'cloudbad' : state === 'saved' ? 'cloudok' : 'cloud';
    const words = state === 'saved' ? 'Saved' : state === 'saving' ? 'Saving…' : state === 'unsaved' ? 'Saving…' : state === 'wait' ? saveWhy : 'Not saved';
    saved.replaceChildren(icon(ic, 16), h('span', { text: words, title: saveWhy || words }));
    saved.title = saveWhy || words;
    if (state === 'bad') saved.append(btn('Try again', { cls: 'bare', title: saveWhy, onclick: () => save() }));
  }

  /* ── Drawing ── */

  function drawTop() {
    if (document.activeElement !== titleIn) titleIn.value = deck.title;
    undoB.disabled = !history.canUndo();
    redoB.disabled = !history.canRedo();
    drawFloaty();
    const n = liveNow && liveNow.deck === deck.id ? deck.slides.findIndex((s) => s.id === liveNow.slide) : -1;
    tvchip.hidden = n < 0;
    if (n >= 0) tvchip.replaceChildren(h('span.sl-live.big', { text: 'LIVE' }), h('span', { text: `Slide ${n + 1} is on the TV` }));
  }

  function drawBar() {
    where.textContent = `Slide ${cur + 1} of ${deck.slides.length}`;
    snapB.replaceChildren(icon('magnet', 16), document.createTextNode(`Snap to guides: ${snapOn ? 'on' : 'off'}`));
    snapB.setAttribute('aria-pressed', String(snapOn));
    zoomV.textContent = `${Math.round(scale * 100)}%`;
  }

  function drawNotes() {
    if (document.activeElement !== notesIn) notesIn.value = slide().notes || '';
  }

  /** The kind badge a thumbnail wears (a video, Scripture, a countdown or the clock on it). */
  function kindOf(s) {
    const k = s.items.map((i) => i.kind);
    return k.includes('video') ? 'video' : k.includes('scripture') ? 'book' : k.includes('countdown') ? 'timer' : k.includes('clock') ? 'clock' : k.includes('audio') ? 'vol' : '';
  }

  const thumbs = new Map(); // slide id -> its .sl-thumb box
  function drawRail() {
    const hidden = deck.slides.filter((s) => s.hidden).length;
    railCount.textContent = hidden ? `${deck.slides.length} · ${hidden} hidden` : String(deck.slides.length);
    thumbs.clear();
    const items = deck.slides.map((s, i) => {
      const box = thumbBox(s, api.assetUrl);
      thumbs.set(s.id, box);
      thumbMarks(box, s);
      if (liveNow && liveNow.deck === deck.id && liveNow.slide === s.id) box.append(h('span.dot', { title: 'On the TV now' }));
      const pick = h('button.pick', { type: 'button', role: 'option', 'aria-selected': String(i === cur), 'aria-label': `Slide ${i + 1}${s.hidden ? ', hidden' : ''}`, tabindex: i === cur ? '0' : '-1' });
      const li = h('li.sl-ti', { dataset: { i: String(i), hidden: String(Boolean(s.hidden)) }, 'aria-current': String(i === cur) },
        h('div.n', {}, String(i + 1), s.hidden ? icon('eyeoff', 16) : null),
        h('div', { style: { position: 'relative' } }, box, pick));
      pick.addEventListener('pointerdown', (e) => railDown(e, i));
      pick.addEventListener('contextmenu', (e) => { e.preventDefault(); go(i); slideMenu(i, { x: e.clientX, y: e.clientY }); });
      pick.addEventListener('focus', () => { if (cur !== i) go(i); });
      return li;
    });
    tlist.replaceChildren(...items);
    const curEl = tlist.children[cur];
    if (curEl) curEl.scrollIntoView({ block: 'nearest' });
  }

  /** A thumbnail's marks: the kind badge, and its transition, builds and sound plainly (12.1). */
  function thumbMarks(box, s) {
    for (const old of box.querySelectorAll(':scope > .kind, :scope > .motion')) old.remove();
    const k = kindOf(s);
    if (k) box.append(h('span.kind', {}, icon(k, 12)));
    const motion = L.motionWords(s, buildCount);
    if (motion) box.append(h('span.motion', { text: motion }));
  }

  let thumbTimer = 0;
  function thumbSoon() {
    clearTimeout(thumbTimer);
    thumbTimer = setTimeout(() => {
      const s = slide();
      const box = s && thumbs.get(s.id);
      if (box) { drawThumb(box, s, api.assetUrl); thumbMarks(box, s); } else drawRail();
    }, 120);
  }

  function drawStage() {
    const s = slide();
    const next = renderSlide(s, { mode: 'edit', assetUrl: api.assetUrl });
    for (const it of s.items) if (it.locked) next.querySelector(`.cs-item[data-item="${it.id}"]`)?.setAttribute('data-locked', 'true');
    stage.replaceWith(next);
    stage = next;
    fitStage(stage, { width: STAGE_W * scale, height: STAGE_H * scale });
    tickLive();
    drawOverlay();
  }

  let liveTimer = 0;
  function tickLive() {
    clearTimeout(liveTimer);
    if (!slide().items.some((i) => i.kind === 'clock')) return;
    const wait = updateLive(stage, slide(), {});
    if (Number.isFinite(wait)) liveTimer = setTimeout(tickLive, Math.max(500, wait));
  }

  /**
   * Put the stage, the notes and the bar where they go for the window and the zoom. Fitted:
   * the slide, its notes and the bar sit together in the middle of the column (no scrolling);
   * zoomed: the slide scrolls in the space above the notes.
   */
  function layout() {
    const cw = centre.clientWidth;
    const ch = centre.clientHeight;
    if (!cw || !ch) return;
    const below = notes.offsetHeight + bar.offsetHeight + 20;
    // Simple (no side panel): room on the right for the small panel by the selection.
    const aside = root.dataset.more === 'true' ? 0 : 288;
    const fit = Math.max(0.05, Math.min((cw - 64 - aside) / STAGE_W, (ch - below - 48) / STAGE_H));
    scale = zoom === 'fit' ? fit : zoom;
    const sw = STAGE_W * scale;
    const sh = STAGE_H * scale;
    let W;
    let H;
    if (zoom === 'fit') {
      Object.assign(vp.style, { flex: 'none', height: `${Math.round(sh + 48)}px`, overflow: 'hidden' });
      W = cw;
      H = Math.round(sh + 48);
    } else {
      Object.assign(vp.style, { flex: '1 1 0', height: '', overflow: 'auto' });
      W = Math.max(vp.clientWidth, sw + 64);
      H = Math.max(vp.clientHeight, sh + 48);
    }
    Object.assign(sheet.style, { width: `${W}px`, height: `${H}px` });
    Object.assign(stagebox.style, { left: `${Math.max(32, (W - sw - (zoom === 'fit' ? aside : 0)) / 2)}px`, top: `${zoom === 'fit' ? 24 : (H - sh) / 2}px`, width: `${sw}px`, height: `${sh}px` });
    const colW = `${Math.min(sw, cw - 64)}px`;
    notes.style.width = colW;
    bar.style.width = colW;
    fitStage(stage, { width: sw, height: sh });
    drawOverlay();
    drawBar();
  }
  function zoomBy(dir) {
    const now = scale;
    const list = dir > 0 ? ZOOMS.filter((z) => z > now + 0.001) : ZOOMS.filter((z) => z < now - 0.001).reverse();
    if (list.length) zoom = list[0];
    layout();
  }

  /** A stage box (stage px) in the overlay's pixels. */
  const px = (n) => `${n * scale}px`;

  function drawOverlay() {
    const parts = [];
    const s = slide();
    const one = sel.length === 1 ? itemById(sel[0]) : null;
    const ghost = gesture && gesture.ghost;
    const boxOf = (it) => (ghost && ghost[it.id]) || it;
    if (hover && !sel.includes(hover) && !gesture) {
      const it = itemById(hover);
      if (it) parts.push(selBox(it, 'ghost'));
    }
    for (const it of selected()) {
      const b = boxOf(it);
      const el = selBox(b, editing && editing.id === it.id ? 'editing' : '');
      if (one && !(gesture && gesture.band) && !it.locked && it.kind !== 'audio' && !(editing && editing.id === it.id)) {
        for (const hd of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
          const pos = { nw: [0, 0], n: [50, 0], ne: [100, 0], e: [100, 50], se: [100, 100], s: [50, 100], sw: [0, 100], w: [0, 50] }[hd];
          el.append(h('span.sl-hd', { dataset: { h: hd }, title: 'Drag to resize (Shift keeps the shape)', style: { left: `${pos[0]}%`, top: `${pos[1]}%` } }));
        }
        el.append(h('span.sl-rotline'), h('span.sl-rot', { title: 'Drag to turn (Shift: 15° steps)' }));
      }
      parts.push(el);
    }
    if (sel.length > 1) {
      const u = L.unionBox(selected().map((it) => L.aabb(boxOf(it))));
      if (u) parts.push(h('div.sl-selb.group', { style: { left: px(u.x), top: px(u.y), width: px(u.w), height: px(u.h) } }));
    }
    if (gesture) {
      for (const g of gesture.guides || []) {
        const line = g.axis === 'x'
          ? h(`div.sl-gl.x${g.stage ? '' : '.item'}`, { style: { left: px(g.at), top: px(g.from), height: px(g.to - g.from) } })
          : h(`div.sl-gl.y${g.stage ? '' : '.item'}`, { style: { top: px(g.at), left: px(g.from), width: px(g.to - g.from) } });
        parts.push(line);
      }
      // One label per axis, by its line.
      const labels = new Set();
      for (const g of gesture.guides || []) {
        if (labels.has(g.axis)) continue;
        labels.add(g.axis);
        const lab = h('span.sl-glab', { text: g.label });
        if (g.axis === 'x') Object.assign(lab.style, { left: `${g.at * scale + 6}px`, top: `${Math.max(0, g.from * scale) + 6}px` });
        else Object.assign(lab.style, { top: `${g.at * scale - 22}px`, left: `${Math.max(0, g.from * scale) + 6}px` });
        parts.push(lab);
      }
      if (gesture.readout) {
        const r = gesture.readout;
        parts.push(h('div.sl-readout', { style: { left: `${r.x * scale}px`, top: `${Math.min(STAGE_H * scale - 28, r.y * scale + 12)}px` } }, ...r.words));
      }
      if (gesture.band) {
        const b = gesture.band;
        parts.push(h('div.sl-band', { style: { left: px(b.x), top: px(b.y), width: px(b.w), height: px(b.h) } }));
      }
    }
    // Each built item wears its step (12.1): the Next that brings it in on the TV.
    if (!gesture) {
      for (const it of s.items) {
        const step = itemStep(s, it);
        if (!step) continue;
        const a = L.aabb(boxOf(it));
        parts.push(h('span.sl-buildno', { text: String(step), title: `Build ${step}: comes in on Next (${it.build.effect === 'appear' ? 'appears' : it.build.effect === 'rise' ? 'rises' : 'fades in'})`, style: { left: `${Math.max(0, a.x * scale) - 4}px`, top: `${Math.max(0, a.y * scale) - 4}px` } }));
      }
    }
    if (liveNow && liveNow.deck === deck.id && liveNow.slide === (s && s.id)) parts.push(h('div.sl-livechip', { text: 'On the TV now · changes show there once saved' }));
    ov.replaceChildren(...parts);
    drawFloaty();
  }

  function selBox(b, cls) {
    return h(`div.sl-selb${cls ? `.${cls}` : ''}`, { style: { left: px(b.x), top: px(b.y), width: px(b.w), height: px(b.h), transform: b.rotate ? `rotate(${b.rotate}deg)` : '' } });
  }

  function readoutFor(b) {
    const a = L.aabb(b);
    return { x: a.x + a.w / 2, y: a.y + a.h, words: [h('b', { text: `X ${Math.round(b.x)}  Y ${Math.round(b.y)}` }), ` · ${Math.round(b.w)} × ${Math.round(b.h)}`] };
  }

  /* ── The slides rail ── */

  function go(i, { keepSel = false } = {}) {
    stopPreview();
    if (editing) finishEditing();
    if (i < 0 || i >= deck.slides.length) return;
    if (i !== cur) { cur = i; if (!keepSel) sel = []; }
    history.note({ slide: slide().id, sel: [...sel] });
    for (const li of tlist.children) {
      const on = Number(li.dataset.i) === cur;
      li.setAttribute('aria-current', String(on));
      const b = li.querySelector('.pick');
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    }
    tlist.children[cur]?.scrollIntoView({ block: 'nearest' });
    drawStage();
    inspector.render();
    drawBar();
    drawNotes();
    drawTop();
  }

  function railDown(e, i) {
    if (e.button !== 0) return;
    const li = e.currentTarget.closest('.sl-ti');
    const sy = e.clientY;
    let dragging = false;
    let to = i;
    const line = h('div.sl-drop');
    const target = e.currentTarget;
    try { target.setPointerCapture(e.pointerId); } catch { /* a pointer the page did not see go down */ }
    const move = (ev) => {
      if (!dragging && Math.abs(ev.clientY - sy) < 5) return;
      if (!dragging) { dragging = true; li.classList.add('dragging'); tl.append(line); }
      // The gap nearest the pointer.
      const rows = [...tlist.children];
      to = rows.length;
      for (let k = 0; k < rows.length; k += 1) {
        const r = rows[k].getBoundingClientRect();
        if (ev.clientY < r.top + r.height / 2) { to = k; break; }
      }
      const tr = tl.getBoundingClientRect();
      const ref = rows[to] ? rows[to].getBoundingClientRect().top : rows[rows.length - 1].getBoundingClientRect().bottom + 12;
      line.style.top = `${ref - tr.top + tl.scrollTop - 6 + 7}px`;
      // Near the ends: scroll.
      if (ev.clientY < tr.top + 30) tl.scrollTop -= 12;
      if (ev.clientY > tr.bottom - 30) tl.scrollTop += 12;
    };
    const up = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      line.remove();
      li.classList.remove('dragging');
      if (!dragging) { go(i); target.focus({ preventScroll: true }); return; }
      const dest = to > i ? to - 1 : to;
      if (dest !== i) moveSlide(i, dest);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  }

  function moveSlide(from, to) {
    const id = deck.slides[from].id;
    change((s, d) => { d.slides = L.moveEntry(d.slides, from, to); }, { whole: true, render: 'none' });
    cur = deck.slides.findIndex((s) => s.id === id);
    history.note({ slide: id });
    redraw('all');
  }

  function addSlide(layoutId, after = cur) {
    if (deck.slides.length >= SLIDES_MAX) { toast(`A slideshow holds at most ${SLIDES_MAX} slides.`, { tone: 'bad' }); return; }
    const s = layoutSlide(layoutId, Math.random);
    s.id = ids.slide();
    for (const it of s.items) it.id = ids.item();
    change((_, d) => { d.slides.splice(after + 1, 0, s); }, { whole: true, render: 'none' });
    cur = deck.slides.findIndex((x) => x.id === s.id);
    sel = [];
    history.note({ slide: s.id, sel: [] });
    redraw('all');
  }

  function duplicateSlide(i) {
    if (deck.slides.length >= SLIDES_MAX) { toast(`A slideshow holds at most ${SLIDES_MAX} slides.`, { tone: 'bad' }); return; }
    const copy = L.copySlide(deck.slides[i], ids.slide, ids.item);
    change((_, d) => { d.slides.splice(i + 1, 0, copy); }, { whole: true, render: 'none' });
    cur = i + 1;
    sel = [];
    history.note({ slide: copy.id, sel: [] });
    redraw('all');
  }

  function deleteSlide(i) {
    if (deck.slides.length <= 1) { toast('A slideshow keeps at least one slide. Add another first, or delete the slideshow from the list.', { tone: 'bad' }); return; }
    change((_, d) => { d.slides.splice(i, 1); }, { whole: true, render: 'none' });
    cur = Math.min(i, deck.slides.length - 1);
    sel = [];
    history.note({ slide: slide().id, sel: [] });
    redraw('all');
    toast(`Slide ${i + 1} was deleted.`, { action: { words: 'Undo', run: () => undo() } });
  }

  function hideSlide(i, on) {
    const keepCur = cur;
    cur = i;
    change((s) => { if (on) s.hidden = true; else delete s.hidden; }, { render: 'none' });
    cur = keepCur;
    redraw('all');
  }

  function slideMenu(i, at) {
    const s = deck.slides[i];
    openMenu(at, [
      { words: 'New slide after this', icon: 'plus', run: () => addSlide('title-text', i) },
      { words: 'Duplicate', icon: 'copy', kbd: 'Ctrl+D', run: () => duplicateSlide(i) },
      { words: s.hidden ? 'Show this slide' : 'Hide this slide', icon: s.hidden ? 'eye' : 'eyeoff', run: () => hideSlide(i, !s.hidden) },
      { words: 'Put this slide on the TV now', icon: 'monitor', run: () => doPresent(s.id) },
      '-',
      { words: 'Delete', icon: 'trash', danger: true, kbd: 'Del', run: () => deleteSlide(i) },
    ], { root });
  }

  function layoutPicker(anchor, after = cur) {
    const fromMenu = anchor instanceof Element && Boolean(anchor.closest('.sl-menu'));
    if (fromMenu) for (const x of document.querySelectorAll('.sl-lp')) x.remove();
    else closeMenus();
    const lp = h('div.sl-lp.sl-root', { role: 'dialog', 'aria-label': 'New slide with a layout' },
      h('h3', { text: 'New slide with a layout' }),
      h('p.sl-small', { text: 'In the church’s look. Everything on it can be changed.' }));
    const g = h('div.sl-lpg');
    for (const l of LAYOUTS) {
      const b = h('button.sl-lpi', { type: 'button', 'aria-label': `New ${l.name} slide` }, thumbBox(layoutSlide(l.id, () => 0.5), api.assetUrl), h('span', { text: l.name }));
      b.addEventListener('click', () => { done(); addSlide(l.id, after); });
      g.append(b);
    }
    lp.append(g, h('p.sl-small.sl-lpfoot', { text: `Adds a slide after slide ${after + 1}. To change slide ${after + 1} itself, use Layout on the right.` }));
    document.body.append(lp);
    if (anchor instanceof Element && anchor.closest('.sl-menu')) lp.classList.add('side');
    place(lp, anchor);
    lp.querySelector('button').focus({ preventScroll: true });
    const away = (e) => { if (!lp.contains(e.target) && e.target !== anchor && !anchor.contains?.(e.target) && !(fromMenu && e.target.closest && e.target.closest('.sl-menu'))) done(); };
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(); } };
    setTimeout(() => document.addEventListener('pointerdown', away, true), 0);
    document.addEventListener('keydown', key, true);
    function done() {
      lp.remove();
      document.removeEventListener('pointerdown', away, true);
      document.removeEventListener('keydown', key, true);
      closeMenus();
    }
  }

  /* ── Pointer: select, move, resize, turn, a selection band ── */

  /** Follow a drag; `move(dx, dy, ev)` in stage px (after a small threshold), `up(ev, moved)`. */
  function follow(e, { move, up, threshold = 3 }) {
    const sx = e.clientX;
    const sy = e.clientY;
    let moved = false;
    let last = e;
    const el = vp;
    try { el.setPointerCapture(e.pointerId); } catch { /* fine */ }
    const mm = (ev) => {
      last = ev;
      const dx = ev.clientX - sx;
      const dy = ev.clientY - sy;
      if (!moved && Math.hypot(dx, dy) < threshold) return;
      moved = true;
      move(dx / scale, dy / scale, ev);
    };
    // Shift or Alt pressed or let go mid-drag: the same place again with the new keys.
    const key = (ev) => { if (moved && (ev.key === 'Shift' || ev.key === 'Alt')) { ev.preventDefault(); mm({ clientX: last.clientX, clientY: last.clientY, shiftKey: ev.shiftKey, altKey: ev.altKey }); } };
    const uu = (ev) => {
      el.removeEventListener('pointermove', mm);
      el.removeEventListener('pointerup', uu);
      el.removeEventListener('pointercancel', uu);
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('keyup', key, true);
      up(ev, moved);
    };
    el.addEventListener('pointermove', mm);
    el.addEventListener('pointerup', uu);
    el.addEventListener('pointercancel', uu);
    document.addEventListener('keydown', key, true);
    document.addEventListener('keyup', key, true);
  }

  function boxEl(id) { return stage.querySelector(`.cs-item[data-item="${id}"]`); }

  /** The slide's item under a mouse event: its target, else whatever is at its point (a captured pointer's events go to the viewport). */
  function itemAt(e) {
    const own = e.target && e.target.closest ? e.target.closest('.cs-item[data-item]') : null;
    if (own && stage.contains(own)) return own;
    for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
      const it = el.closest('.cs-item[data-item]');
      if (it && stage.contains(it)) return it;
    }
    return null;
  }

  /** Where the pointer is on the stage (stage px). */
  function stagePoint(ev) {
    const r = stagebox.getBoundingClientRect();
    return { x: (ev.clientX - r.left) / scale, y: (ev.clientY - r.top) / scale };
  }

  vp.addEventListener('pointerdown', (e) => {
    o.touch && o.touch();
    if (e.button !== 0) return;
    // The small panel by the selection is its own (its buttons keep the selection and the caret).
    if (e.target.closest('.sl-floaty')) return;
    closeMenus();
    if (editing && editing.body.contains(e.target)) return;
    const hd = e.target.closest('.sl-hd');
    const rot = e.target.closest('.sl-rot');
    const hit = e.target.closest('.cs-item[data-item]');
    const hitId = hit && hit.closest('.cs-stage') ? hit.dataset.item : '';
    if (editing) finishEditing();
    // The slide has the keys now (arrows nudge, Delete deletes), not a box in the inspector.
    if (document.activeElement !== vp) vp.focus({ preventScroll: true });
    if (hd && sel.length === 1) { e.preventDefault(); startResize(e, hd.dataset.h); return; }
    if (rot && sel.length === 1) { e.preventDefault(); startTurn(e); return; }
    if (hitId) {
      e.preventDefault();
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        if (sel.includes(hitId)) { sel = sel.filter((x) => x !== hitId); drawOverlay(); inspector.render(); return; }
        sel = [...sel, hitId];
      } else if (!sel.includes(hitId)) sel = [hitId];
      history.note({ sel: [...sel] });
      drawOverlay();
      inspector.render();
      startMove(e);
      return;
    }
    if (!e.shiftKey) sel = [];
    history.note({ sel: [...sel] });
    drawOverlay();
    inspector.render();
    startBand(e);
  });

  vp.addEventListener('pointermove', (e) => {
    if (gesture || e.buttons) return;
    const hit = e.target.closest && e.target.closest('.cs-item[data-item]');
    const id = hit ? hit.dataset.item : '';
    if (id !== hover) { hover = id; drawOverlay(); }
  });
  vp.addEventListener('pointerleave', () => { if (hover) { hover = ''; drawOverlay(); } });

  function startMove(e) {
    const items = selected().filter((i) => !i.locked);
    if (!items.length) return;
    const orig = items.map((i) => ({ id: i.id, x: i.x, y: i.y, w: i.w, h: i.h, rotate: i.rotate }));
    const others = slide().items.filter((i) => !sel.includes(i.id)).map((i) => ({ ...i, label: L.itemName(i) }));
    const targets = L.snapTargets(others);
    const box0 = L.unionBox(orig.map(L.aabb));
    let place2 = null;
    follow(e, {
      move: (dx, dy, ev) => {
        if (ev.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        let guides = [];
        if (snapOn && !ev.altKey) {
          const s = L.snapMove({ ...box0, x: box0.x + dx, y: box0.y + dy }, targets, SNAP_PX / scale);
          dx += s.dx;
          dy += s.dy;
          guides = s.guides;
        }
        dx = Math.round(dx);
        dy = Math.round(dy);
        const ghost = {};
        for (const b of orig) {
          ghost[b.id] = { ...b, x: b.x + dx, y: b.y + dy };
          const el = boxEl(b.id);
          if (el) { el.style.left = `${b.x + dx}px`; el.style.top = `${b.y + dy}px`; }
        }
        place2 = { dx, dy };
        const u = { ...box0, x: Math.round(box0.x + dx), y: Math.round(box0.y + dy) };
        gesture = { guides, ghost, readout: items.length === 1 ? readoutFor(ghost[orig[0].id]) : readoutFor(u) };
        drawOverlay();
      },
      up: (ev, moved) => {
        gesture = null;
        if (moved && place2 && (place2.dx || place2.dy)) {
          const { dx, dy } = place2;
          const pick = new Set(orig.map((b) => b.id));
          change((s) => { for (const it of s.items) if (pick.has(it.id)) { it.x = Math.round(it.x + dx); it.y = Math.round(it.y + dy); } });
        } else drawOverlay();
      },
    });
  }

  function startResize(e, handle) {
    const it = itemById(sel[0]);
    if (!it || it.locked) return;
    const b0 = { x: it.x, y: it.y, w: it.w, h: it.h, rotate: it.rotate || 0 };
    const corner = handle.length === 2;
    const others = slide().items.filter((i) => i.id !== it.id).map((i) => ({ ...i, label: L.itemName(i) }));
    const targets = L.snapTargets(others);
    let last = null;
    follow(e, {
      threshold: 1,
      move: (dx, dy, ev) => {
        const keep = ev.shiftKey || (corner && Boolean(keepShape[it.kind]));
        let b = L.resizeBox(b0, handle, dx, dy, { keep });
        let guides = [];
        if (snapOn && !ev.altKey && !b0.rotate) {
          const s = L.snapResize(b, handle, targets, SNAP_PX / scale, { keep, ratio: b0.w / b0.h });
          b = s.box;
          guides = s.guides;
        }
        b = { ...L.roundBox(b), rotate: b0.rotate };
        last = b;
        const ghostItem = { ...it, ...b };
        if (it.kind === 'image' || it.kind === 'video') {
          const el = boxEl(it.id);
          if (el) Object.assign(el.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
        } else drawItem(ghostItem);
        gesture = { guides, ghost: { [it.id]: ghostItem }, readout: { ...readoutFor(b), words: [h('b', { text: `${b.w} × ${b.h}` }), keep ? ' · shape kept' : ''] } };
        drawOverlay();
      },
      up: () => {
        gesture = null;
        if (last && (last.x !== it.x || last.y !== it.y || last.w !== it.w || last.h !== it.h)) {
          const b = last;
          change((s) => { const x = s.items.find((i) => i.id === it.id); if (x) Object.assign(x, { x: b.x, y: b.y, w: b.w, h: b.h }); });
        } else drawOverlay();
      },
    });
  }

  function startTurn(e) {
    const it = itemById(sel[0]);
    if (!it || it.locked) return;
    const r = stagebox.getBoundingClientRect();
    const cx = r.left + (it.x + it.w / 2) * scale;
    const cy = r.top + (it.y + it.h / 2) * scale;
    let deg = it.rotate || 0;
    follow(e, {
      threshold: 1,
      move: (_dx, _dy, ev) => {
        deg = L.turnFrom(cx, cy, ev.clientX, ev.clientY, { step: ev.shiftKey });
        const el = boxEl(it.id);
        if (el) el.style.transform = deg ? `rotate(${deg}deg)` : '';
        const g = { ...it, rotate: deg };
        gesture = { guides: [], ghost: { [it.id]: g }, readout: { ...readoutFor(g), words: [h('b', { text: `${Math.round(deg)}°` }), deg ? ' · Shift for 15° steps' : ' · straight'] } };
        drawOverlay();
      },
      up: () => {
        gesture = null;
        if (deg !== (it.rotate || 0)) change((s) => { const x = s.items.find((i) => i.id === it.id); if (x) { if (deg) x.rotate = deg; else delete x.rotate; } });
        else drawOverlay();
      },
    });
  }

  function startBand(e) {
    const p0 = stagePoint(e);
    const before = [...sel];
    follow(e, {
      move: (_dx, _dy, ev) => {
        const p = stagePoint(ev);
        const band = { x: Math.min(p0.x, p.x), y: Math.min(p0.y, p.y), w: Math.abs(p.x - p0.x), h: Math.abs(p.y - p0.y) };
        const inside = slide().items.filter((i) => {
          const a = L.aabb(i);
          return a.x < band.x + band.w && a.x + a.w > band.x && a.y < band.y + band.h && a.y + a.h > band.y;
        }).map((i) => i.id);
        sel = e.shiftKey ? [...new Set([...before, ...inside])] : inside;
        gesture = { band, guides: [] };
        drawOverlay();
      },
      up: (_ev, moved) => {
        gesture = null;
        drawOverlay();
        if (moved) { history.note({ sel: [...sel] }); inspector.render(); }
      },
    });
  }

  /** Draw one item again in place (a resize in progress, or its text box after a mark). */
  function drawItem(item) {
    const one = renderSlide({ id: slide().id, background: {}, items: [item] }, { mode: 'edit', assetUrl: api.assetUrl, autoFit: false });
    const nb = one.querySelector('.cs-item');
    const old = boxEl(item.id);
    if (!nb || !old) return null;
    old.replaceWith(nb);
    if (nb.querySelector('[data-fit]')) settleSlide(stage);
    return nb;
  }

  vp.addEventListener('dblclick', (e) => {
    if (e.target.closest('.sl-floaty')) return;
    // The press before captured the pointer on the slide's viewport (follow), so a real
    // double-click arrives at the viewport itself, not the item under it: look under the point.
    const hit = itemAt(e);
    if (!hit) return;
    const it = itemById(hit.dataset.item);
    if (!it || it.locked) return;
    if (it.kind === 'text') startEditing(it.id, { x: e.clientX, y: e.clientY });
    else if (it.kind === 'image') cropItem(it);
    else if (it.kind === 'video') insertVideo(it);
    else if (it.kind === 'scripture') inspector.focus('ref');
    else if (it.kind === 'audio') insertSound(it);
  });

  vp.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (editing) return;
    const hit = e.target.closest('.cs-item[data-item]');
    if (hit && !sel.includes(hit.dataset.item)) { sel = [hit.dataset.item]; drawOverlay(); inspector.render(); }
    const any = hit && sel.length;
    openMenu({ x: e.clientX, y: e.clientY }, any ? [
      { words: 'Cut', kbd: 'Ctrl+X', run: () => { copy(); removeSelected(); } },
      { words: 'Copy', icon: 'copy', kbd: 'Ctrl+C', run: () => copy() },
      { words: 'Paste', kbd: 'Ctrl+V', disabled: !clip, run: () => paste() },
      { words: 'Duplicate', kbd: 'Ctrl+D', run: () => duplicateItems() },
      '-',
      { words: 'Forward', icon: 'front', run: () => restack('forward') },
      { words: 'Back', icon: 'backw', run: () => restack('back') },
      { words: 'To the front', run: () => restack('front') },
      { words: 'To the back', run: () => restack('bottom') },
      '-',
      { words: 'Delete', icon: 'trash', danger: true, kbd: 'Del', run: () => removeSelected() },
    ] : [
      { words: 'Paste', kbd: 'Ctrl+V', disabled: !clip, run: () => paste() },
      { words: 'Select everything', kbd: 'Ctrl+A', run: () => selectAll() },
      '-',
      { words: 'New slide after this', icon: 'plus', run: () => addSlide('title-text') },
    ], { root });
  });

  /* ── Typing in a text box ── */

  /**
   * Make a text box editable in place: the renderer's own words box becomes the browser's
   * editing box. Plain text with bold / italic / underline only: a paste comes in as plain
   * text, nothing can be dropped in, and what is kept is read back as paragraphs of runs.
   * `at`: a point (the caret there), 'all' (every word selected) or 'end'.
   */
  function startEditing(id, at = 'end') {
    if (editing) finishEditing();
    const it = itemById(id);
    if (!it || it.kind !== 'text') return;
    sel = [id];
    const box = boxEl(id);
    const words = box && box.querySelector('.cs-text-body');
    if (!words) return;
    editing = { id, body: words };
    arm(words);
    words.focus({ preventScroll: true });
    const s = getSelection();
    if (at && typeof at === 'object' && document.caretRangeFromPoint) {
      const r = document.caretRangeFromPoint(at.x, at.y);
      if (r && words.contains(r.startContainer)) { s.removeAllRanges(); s.addRange(r); } else caretEnd(words);
    } else if (at === 'all') {
      const r = document.createRange();
      r.selectNodeContents(words);
      s.removeAllRanges();
      s.addRange(r);
    } else caretEnd(words);
    history.seal();
    drawOverlay();
    inspector.render();
  }

  function caretEnd(el) {
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(r);
  }

  function arm(words) {
    words.contentEditable = 'true';
    words.spellcheck = true;
    words.setAttribute('role', 'textbox');
    words.setAttribute('aria-multiline', 'true');
    words.setAttribute('aria-label', 'Text');
    words.addEventListener('input', typed);
    words.addEventListener('keydown', editKey);
    words.addEventListener('paste', pastePlain);
    words.addEventListener('drop', (e) => e.preventDefault());
    words.addEventListener('dragover', (e) => e.preventDefault());
    words.addEventListener('blur', blurred);
    // The browser's own Bold etc. would write markup: the editor does those (editKey).
    words.addEventListener('beforeinput', (e) => {
      if (/^format/.test(e.inputType) || e.inputType === 'insertFromDrop' || e.inputType === 'historyUndo' || e.inputType === 'historyRedo') e.preventDefault();
    });
  }

  function blurred() {
    // A click on the inspector's B / I / U or a colour keeps the caret (they use pointerdown
    // preventDefault); anything else that takes the focus finishes the typing.
    setTimeout(() => { if (editing && document.activeElement !== editing.body && !editing.body.contains(document.activeElement)) finishEditing(); }, 0);
  }

  function readBack(points = []) {
    const it = itemById(editing.id);
    const first = it.paragraphs[0];
    return L.readEditable(editing.body, { font: it.font, size: it.size, color: it.color, align: first ? first.align : 'left' }, points);
  }

  function typed() {
    if (!editing) return;
    const { paragraphs } = readBack();
    const id = editing.id;
    change((s) => { const it = s.items.find((x) => x.id === id); if (it) it.paragraphs = paragraphs; }, { key: `type:${id}`, render: 'none' });
    growEditing();
    inspector.update();
  }

  function pastePlain(e) {
    e.preventDefault();
    const text = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
    if (text) document.execCommand('insertText', false, text.replace(/\r\n?/g, '\n'));
  }

  function editKey(e) {
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finishEditing(); vp.focus({ preventScroll: true }); return; }
    if (mod && (k === 'b' || k === 'i' || k === 'u')) { e.preventDefault(); e.stopPropagation(); textMark({ b: 'bold', i: 'italic', u: 'underline' }[k]); return; }
    if (mod && (k === 'z' || k === 'y')) { e.preventDefault(); e.stopPropagation(); if (k === 'y' || e.shiftKey) redo(); else undo(); return; }
    if (mod && k === 's') { e.preventDefault(); e.stopPropagation(); typed(); save(); return; }
    if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); return; }
    e.stopPropagation();
  }

  /** The selection inside the box being typed in, as word offsets (null when none). */
  function selectedRange() {
    if (!editing) return null;
    const s = getSelection();
    if (!s || !s.rangeCount || !editing.body.contains(s.anchorNode)) return null;
    const { offsets, paragraphs } = readBack([{ node: s.anchorNode, offset: s.anchorOffset }, { node: s.focusNode, offset: s.focusOffset }]);
    return { a: offsets[0], f: offsets[1], paragraphs };
  }

  /** Draw the box being typed in again from the deck, the selection kept (after a mark). */
  function redrawEditing(a, f) {
    const it = itemById(editing.id);
    const nb = drawItem(it);
    if (!nb) { editing = null; return; }
    const words = nb.querySelector('.cs-text-body');
    editing.body = words;
    arm(words);
    words.focus({ preventScroll: true });
    const pa = L.locateOffset(words, a);
    const pf = L.locateOffset(words, f);
    const s = getSelection();
    s.removeAllRanges();
    try { s.setBaseAndExtent(pa.node, pa.offset, pf.node, pf.offset); } catch { caretEnd(words); }
  }

  /** Bold / italic / underline: over the selected words while typing, else the whole box(es). */
  function textMark(mark) {
    const range = selectedRange();
    if (range) {
      const id = editing.id;
      const next = L.toggleMark(range.paragraphs, range.a, range.f, mark);
      const { a, f } = range;
      change((s) => { const it = s.items.find((x) => x.id === id); if (it) it.paragraphs = next; }, { key: '', render: 'none' });
      redrawEditing(a, f);
      growEditing();
      inspector.update();
      return;
    }
    const texts = selected().filter((i) => i.kind === 'text');
    if (!texts.length) return;
    const on = !texts.every((t) => L.hasMark(t.paragraphs, 0, L.offsetsText(t.paragraphs).length, mark));
    setItems((it) => { if (it.kind === 'text') it.paragraphs = L.setLookAll(it.paragraphs, mark, on ? true : undefined); }, '');
  }

  /** A colour or size: over the selected words while typing (when some are selected), else the item's own (runs' own of it cleared). */
  function textLook(key, value, itemKey, done = true) {
    const range = selectedRange();
    if (range && range.a !== range.f && (key === 'color' || key === 'size')) {
      const id = editing.id;
      const next = L.setLook(range.paragraphs, Math.min(range.a, range.f), Math.max(range.a, range.f), key, value);
      change((s) => { const it = s.items.find((x) => x.id === id); if (it) it.paragraphs = next; }, { key: `look:${id}:${key}`, render: 'none' });
      redrawEditing(range.a, range.f);
      growEditing();
      return;
    }
    if (editing) stopEditing(true);
    setItems((it) => {
      if (it.kind !== 'text') return;
      it[itemKey || key] = value;
      if (key === 'color' || key === 'size' || key === 'font') it.paragraphs = L.setLookAll(it.paragraphs, key, undefined);
    }, done ? '' : `look:${key}`);
  }

  /** Finish typing: the words read back, an emptied box taken away, the box drawn clean. */
  function finishEditing() { stopEditing(true); }
  function stopEditing(keep) {
    if (!editing) return;
    const { id } = editing;
    let empty = false;
    if (keep) {
      const { paragraphs } = readBack();
      empty = !L.offsetsText(paragraphs).replace(/[\u2029\s]/g, '');
      editing = null;
      if (empty) change((s) => { s.items = s.items.filter((x) => x.id !== id); }, { render: 'stage' });
      else change((s) => { const it = s.items.find((x) => x.id === id); if (it) it.paragraphs = paragraphs; }, { key: `type:${id}`, render: 'stage' });
    } else editing = null;
    history.seal();
    if (!empty) drawStage();
    inspector.render();
  }

  /* ── Items: add, copy, paste, delete, line up ── */

  function centreBox(w, h2) {
    return { x: Math.round((STAGE_W - w) / 2), y: Math.round((STAGE_H - h2) / 2), w, h: h2 };
  }

  function addItems(items, { edit = '' } = {}) {
    const room = 60 - slide().items.length;
    if (room <= 0) { toast('A slide holds at most 60 things. Take one out first.', { tone: 'bad' }); return; }
    const list = items.slice(0, room);
    change((s) => { s.items.push(...list); });
    sel = list.map((i) => i.id).filter((id) => itemById(id));
    history.note({ sel: [...sel] });
    drawOverlay();
    inspector.render();
    if (edit) startEditing(edit, 'all');
  }

  function insertText() {
    const ink = inkFor(slide().background.color);
    const it = {
      id: ids.item(), kind: 'text', ...centreBox(1200, 200), valign: 'middle', font: CHURCH.heading, size: 96, weight: 500,
      color: ink, lineHeight: 1.15, letterSpacing: 0, paragraphs: [{ align: 'center', runs: [{ text: 'Text' }] }],
    };
    addItems([it], { edit: it.id });
  }

  function insertShape(shape) {
    const base = { id: ids.item(), kind: 'shape', shape };
    let it;
    if (shape === 'line' || shape === 'arrow') it = { ...base, ...centreBox(600, 24), stroke: inkFor(slide().background.color), strokeWidth: 8 };
    else if (shape === 'ellipse') it = { ...base, ...centreBox(400, 400), fill: CHURCH.tan };
    else it = { ...base, ...centreBox(640, 400), fill: CHURCH.sand, radius: shape === 'rrect' ? 32 : 0 };
    if (shape === 'rrect') it.shape = 'rect';
    addItems([it]);
  }

  function insertCountdown() {
    addItems([{ id: ids.item(), kind: 'countdown', ...centreBox(1200, 560), seconds: 300, title: 'Starting in', color: inkFor(slide().background.color) }]);
  }
  function insertClock() {
    addItems([{ id: ids.item(), kind: 'clock', ...centreBox(1100, 420), color: inkFor(slide().background.color) }]);
  }

  /** The layout's placeholder box for a picture (sand) or a video (charcoal), if the slide has one. */
  function placeholder(kind) {
    const one = sel.length === 1 ? itemById(sel[0]) : null;
    if (one && one.kind === 'shape' && one.shape === 'rect') return one;
    const fill = kind === 'video' ? CHURCH.charcoal : CHURCH.sand;
    const r = kind === 'video' ? 16 : 24;
    return slide().items.find((i) => i.kind === 'shape' && i.shape === 'rect' && i.fill === fill && i.radius === r) || null;
  }

  /** Choose a file from this computer. */
  function chooseFile(accept) {
    return new Promise((resolve) => {
      const input = h('input', { type: 'file', accept, style: { display: 'none' } });
      input.addEventListener('change', () => { resolve(input.files && input.files[0] ? input.files[0] : null); input.remove(); });
      input.addEventListener('cancel', () => { resolve(null); input.remove(); });
      root.append(input);
      input.click();
    });
  }

  /** Send a picture, video or sound as an asset with a progress toast. The asset id, or '' (said why). */
  async function send(file, what) {
    if (what === 'sound') {
      const type = L.audioTypeOf(file);
      if (!type) { toast('That is not a sound this can play (MP3, M4A, WAV or OGG).', { tone: 'bad' }); return ''; }
      if (file.size > AUDIO_MAX) { toast('That sound is too big: up to 50 MB.', { tone: 'bad' }); return ''; }
      return upload(file, what, type);
    }
    const types = what === 'video' ? VIDEO_TYPES : IMAGE_TYPES;
    const max = what === 'video' ? VIDEO_MAX : IMAGE_MAX;
    if (!types.includes(file.type)) { toast(what === 'video' ? 'That is not a video this can play (MP4, WebM or MOV).' : 'That is not a picture this can show (JPEG, PNG, WebP or GIF).', { tone: 'bad' }); return ''; }
    if (file.size > max) { toast(what === 'video' ? 'That video is too big: up to 200 MB.' : 'That picture is too big: up to 15 MB.', { tone: 'bad' }); return ''; }
    return upload(file, what, file.type);
  }

  async function upload(file, what, type) {
    const ctl = new AbortController();
    const t = toast(`Adding the ${what}…`, { progress: 0, action: { words: 'Cancel', run: () => ctl.abort() }, ms: 0 });
    const r = await api.upload(file, { name: file.name, type, signal: ctl.signal, onProgress: (f) => t.set(f, `Adding the ${what}… ${Math.round(f * 100)}%`) });
    t.close();
    if (!r.ok) { const w = uploadWords(r, what); if (w) toast(w, { tone: 'bad' }); return ''; }
    return r.id;
  }

  async function naturalSize(file) {
    try {
      const b = await createImageBitmap(file);
      const s = { w: b.width, h: b.height };
      b.close && b.close();
      return s;
    } catch { return { w: 1600, h: 900 }; }
  }

  async function insertPicture(file) {
    const f = file || await chooseFile(IMAGE_TYPES.join(','));
    if (!f) return;
    const ph = placeholder('image');
    const [id, nat] = await Promise.all([send(f, 'picture'), naturalSize(f)]);
    if (!id || closed) return;
    if (ph) {
      const item = { id: ids.item(), kind: 'image', x: ph.x, y: ph.y, w: ph.w, h: ph.h, asset: id, fit: 'cover', ...(ph.radius ? { radius: ph.radius } : {}) };
      change((s) => { const i = s.items.findIndex((x) => x.id === ph.id); if (i >= 0) s.items.splice(i, 1, item); });
      sel = [item.id];
      history.note({ sel: [...sel] });
      redraw('stage');
      return;
    }
    addItems([{ id: ids.item(), kind: 'image', ...L.fitInside(nat.w, nat.h, 1280, 760), asset: id, fit: 'cover' }]);
  }

  async function pictureForBackground() {
    const f = await chooseFile(IMAGE_TYPES.join(','));
    if (!f) return;
    const id = await send(f, 'picture');
    if (!id || closed) return;
    change((s) => { s.background.asset = id; s.background.fit = s.background.fit || 'cover'; });
  }

  async function replacePicture(it) {
    const f = await chooseFile(IMAGE_TYPES.join(','));
    if (!f) return;
    const id = await send(f, 'picture');
    if (!id || closed) return;
    change((s) => { const x = s.items.find((i) => i.id === it.id); if (x) { x.asset = id; delete x.crop; } });
  }

  async function cropItem(it) {
    const url = await api.assetUrl(it.asset);
    if (!url) { toast('That picture did not load, so it cannot be cropped just now.', { tone: 'bad' }); return; }
    const crop = await cropDialog({ url, item: it });
    if (crop === undefined || closed) return;
    change((s) => { const x = s.items.find((i) => i.id === it.id); if (x) { if (crop) x.crop = crop; else delete x.crop; } });
  }

  /** Insert a video (or replace one): a YouTube link or a file. */
  async function insertVideo(existing) {
    const out = await pickVideo({ item: existing || null });
    if (!out || closed) return;
    let patch = null;
    if (out.youtube) patch = { youtube: out.youtube, ...(out.start ? { start: out.start } : {}) };
    else if (out.file) {
      const id = await send(out.file, 'video');
      if (!id || closed) return;
      patch = { asset: id };
    }
    if (!patch) return;
    if (existing) {
      change((s) => {
        const x = s.items.find((i) => i.id === existing.id);
        if (!x) return;
        delete x.youtube; delete x.asset; delete x.start; delete x.end;
        Object.assign(x, patch);
      });
      return;
    }
    const ph = placeholder('video');
    const box = ph ? { x: ph.x, y: ph.y, w: ph.w, h: ph.h } : centreBox(1120, 630);
    const item = { id: ids.item(), kind: 'video', ...box, onEnd: 'stay', ...patch };
    if (ph) {
      change((s) => { const i = s.items.findIndex((x) => x.id === ph.id); if (i >= 0) s.items.splice(i, 1, item); });
      sel = [item.id];
      history.note({ sel: [...sel] });
      redraw('stage');
    } else addItems([item]);
  }

  async function insertScripture() {
    const out = await scriptureDialog({ api });
    if (!out || closed) return;
    addItems([{ id: ids.item(), kind: 'scripture', ...centreBox(1600, 860), ref: out.ref, version: out.version, label: out.label, pages: out.pages }]);
  }

  /** A sound on the slide (12.1), or a new file for one: a small speaker at the top right, here only. */
  async function insertSound(existing) {
    const f = await chooseFile(AUDIO_ACCEPT);
    if (!f) return;
    const id = await send(f, 'sound');
    if (!id || closed) return;
    if (existing) {
      change((s) => { const x = s.items.find((i) => i.id === existing.id); if (x) x.asset = id; });
      return;
    }
    const taken = slide().items.filter((i) => i.kind === 'audio').length;
    addItems([{ id: ids.item(), kind: 'audio', x: STAGE_W - 180 - taken * 140, y: 60, w: 120, h: 120, asset: id }]);
  }

  /* ── Preview (12.1): the slide's transition and builds, played in the canvas ── */

  const BUILD_GAP_MS = 1100;

  function stopPreview() {
    if (!previewing) return;
    previewing.cancelled = true;
    previewing.layer.remove();
    previewing = null;
    previewB.setAttribute('aria-pressed', 'false');
  }

  /**
   * Play the slide as the TV will: from the slide before it (whole; black when it is the first)
   * its transition, then each build step about a second apart, then it stays a moment. Click,
   * Esc or Preview again stops it. With "reduce motion" on it steps without moving, as the TV.
   */
  async function previewSlide() {
    if (previewing) { stopPreview(); return; }
    if (editing) finishEditing();
    const s = slide();
    const before = deck.slides.slice(0, cur).reverse().find((x) => !x.hidden) || null;
    const sw = STAGE_W * scale;
    const sh = STAGE_H * scale;
    const layer = h('div.sl-preview', { role: 'status', 'aria-live': 'polite', title: 'Click to stop the preview' });
    const cap = h('div.sl-pvcap');
    const run = { layer, cancelled: false };
    previewing = run;
    previewB.setAttribute('aria-pressed', 'true');
    const host = (sl, build) => {
      const box = h('div.sl-pvhost');
      if (sl) {
        const st = renderSlide(sl, { mode: 'thumb', assetUrl: api.assetUrl, ...(build === undefined ? {} : { build }) });
        box.append(st);
        fitStage(st, { width: sw, height: sh });
      }
      return box;
    };
    const oldHost = host(before);
    const newHost = host(s, 0);
    newHost.style.visibility = 'hidden';
    layer.append(oldHost, newHost, cap);
    layer.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); stopPreview(); });
    stagebox.append(layer);
    const say = (words) => { cap.textContent = words; };
    const t = slideTransition(s);
    const reduced = reducedMotion();
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const stage0 = newHost.querySelector('.cs-stage');
    if (stage0) await settleSlide(stage0);
    if (run.cancelled) return;
    say(t.kind === 'none' ? 'No transition' : `${{ fade: 'Fade', push: 'Push', wipe: 'Wipe' }[t.kind]} · ${L.secondsWords(t.ms)}${before ? '' : ' (from black: this is the first slide)'}${reduced ? ' · reduce motion is on: no movement' : ''}`);
    await pause(250);
    if (run.cancelled) return;
    newHost.style.visibility = '';
    await playTransition(oldHost, newHost, t, { reduced });
    oldHost.remove();
    const steps = buildCount(s);
    for (let n = 1; n <= steps; n += 1) {
      await pause(BUILD_GAP_MS);
      if (run.cancelled || !stage0) return;
      say(`Build ${n} of ${steps}`);
      applyBuild(stage0, n, { animate: true, reduced });
    }
    await pause(steps ? 1400 : 900);
    if (run.cancelled) return;
    say(steps ? 'Done: every build is in' : 'Done');
    await pause(700);
    if (!run.cancelled) stopPreview();
  }

  function selectAll() {
    if (editing) return;
    sel = slide().items.map((i) => i.id);
    history.note({ sel: [...sel] });
    drawOverlay();
    inspector.render();
  }

  function removeSelected() {
    if (!sel.length) return;
    const gone = new Set(sel);
    sel = [];
    change((s) => { s.items = s.items.filter((i) => !gone.has(i.id)); });
  }

  function copy() {
    const items = selected();
    if (!items.length) return false;
    clip = { slide: slide().id, items: JSON.parse(JSON.stringify(items)) };
    pastes = 0;
    return true;
  }

  function paste() {
    if (!clip) return;
    pastes += 1;
    const off = clip.slide === slide().id ? 24 * pastes : 0;
    addItems(L.copyItems(clip.items, ids.item, off, off));
  }

  function duplicateItems() {
    const items = selected();
    if (!items.length) return;
    addItems(L.copyItems(items, ids.item, 24, 24));
  }

  function nudge(dx, dy) {
    const items = selected().filter((i) => !i.locked);
    if (!items.length) return;
    const pick = new Set(items.map((i) => i.id));
    change((s) => { for (const it of s.items) if (pick.has(it.id)) { it.x += dx; it.y += dy; } }, { key: `nudge:${sel.join()}` });
    const one = items.length === 1 ? itemById(items[0].id) : null;
    if (one) { gesture = { guides: [], readout: readoutFor(one) }; drawOverlay(); clearTimeout(nudge.t); nudge.t = setTimeout(() => { gesture = null; drawOverlay(); }, 900); }
  }

  function lineUp(how) {
    const items = selected();
    if (!items.length) return;
    const to = L.lineUp(items, how);
    const byId = new Map(items.map((it, i) => [it.id, to[i]]));
    change((s) => { for (const it of s.items) { const p = byId.get(it.id); if (p) { it.x = p.x; it.y = p.y; } } });
  }

  function restack(how) {
    if (!sel.length) return;
    const ids2 = [...sel];
    change((s) => { s.items = L.restack(s.items, ids2, how); });
  }

  function changeLayout(id) {
    const fresh = layoutSlide(id, Math.random);
    for (const it of fresh.items) it.id = ids.item();
    sel = [];
    change((s, d) => { d.slides[cur] = L.changeLayout(s, fresh); }, { render: 'all' });
  }

  /* ── Menus ── */

  function insertMenu() {
    const m = openMenu(insertB, [
      { words: 'Change the layout', icon: 'layout', sub: (b) => { b.setAttribute('aria-expanded', 'true'); layoutPicker(b); }, hover: (b) => { if (!document.querySelector('.sl-lp')) { b.setAttribute('aria-expanded', 'true'); layoutPicker(b); } } },
      { label: 'Put on the slide' },
      { words: 'Text', icon: 'text', kbd: 'T', run: () => insertText() },
      { words: 'Picture…', icon: 'picture', kbd: 'P', run: () => insertPicture() },
      { words: 'Shape', icon: 'shape', sub: (b) => shapeMenu(b), hover: (b) => shapeMenu(b) },
      { words: 'Video…', icon: 'video', end: 'YouTube or a file', run: () => insertVideo() },
      { words: 'Sound…', icon: 'vol', end: 'MP3, M4A, WAV, OGG', run: () => insertSound() },
      { label: 'Live on the TV' },
      { words: 'Scripture…', icon: 'book', run: () => insertScripture() },
      { words: 'Countdown', icon: 'timer', run: () => insertCountdown() },
      { words: 'Clock', icon: 'clock', run: () => insertClock() },
    ], { root });
    void m;
  }

  function shapeMenu(anchor) {
    for (const lp of document.querySelectorAll('.sl-lp')) lp.remove();
    const sub = h('div.sl-lp.sl-root.side', { style: { width: '220px', padding: '4px' }, role: 'menu' });
    for (const [s, words, ic] of [['rect', 'Rectangle', 'rect'], ['rrect', 'Rounded rectangle', 'rrect'], ['ellipse', 'Circle', 'ellipse'], ['line', 'Line', 'line'], ['arrow', 'Arrow', 'arrow']]) {
      const b = h('button.sl-b.bare', { type: 'button', role: 'menuitem', style: { width: '100%', justifyContent: 'flex-start' } }, icon(ic), words);
      b.addEventListener('click', () => { closeMenus(); sub.remove(); insertShape(s); });
      sub.append(b);
    }
    document.body.append(sub);
    place(sub, anchor);
  }

  /** More (…): Redo, Preview, Present, and the full side panel. */
  function moreMenu() {
    openMenu(moreB, [
      { words: 'Redo', icon: 'redo', kbd: 'Ctrl+Y', disabled: !history.canRedo(), run: () => redo() },
      { words: 'Preview this slide', icon: 'eye', run: () => previewSlide() },
      '-',
      { words: 'Present from the start', icon: 'play', run: () => doPresent() },
      { words: `Put slide ${cur + 1} on the TV now`, icon: 'monitor', run: () => doPresent(slide().id) },
      '-',
      { words: root.dataset.more === 'true' ? 'Hide More options' : 'More options', icon: 'settings', run: () => setMore(root.dataset.more !== 'true') },
    ], { root });
  }

  /** The full side panel (More options) in or out; the notes and the zoom come with it. @param {boolean} on */
  function setMore(on) {
    root.dataset.more = String(on);
    if (on) inspector.render();
    drawFloaty();
    requestAnimationFrame(() => { if (!closed) layout(); });
  }

  /** The small panel beside the selection (a text box: size, colour, B, I; anything: More options). */
  function drawFloaty() {
    const one = sel.length === 1 ? itemById(sel[0]) : null;
    const show = Boolean(one) && root.dataset.more !== 'true' && !gesture && one.kind !== 'audio';
    slideOpts.hidden = root.dataset.more === 'true' || sel.length > 0;
    if (!show) { floaty.hidden = true; floatyKey = ''; return; }
    const key = `${one.id}|${one.kind}|${one.size}|${one.color}|${JSON.stringify(one.paragraphs || '')}`;
    if (key !== floatyKey) {
      floatyKey = key;
      const parts = [];
      // The buttons never take the focus (a box being typed in keeps its caret).
      const keep = (b) => { b.addEventListener('pointerdown', (e) => e.preventDefault()); return b; };
      if (one.kind === 'text') {
        const size = Math.round(one.size || 0);
        const step = (d) => textLook('size', Math.max(8, Math.min(600, size + d)), 'size');
        parts.push(h('div.fl', {}, h('span.flab', { text: 'Size' }), h('div.stepr', {},
          keep(btn('', { icon: 'minus', cls: 'icon', label: 'Smaller', title: 'Smaller', onclick: () => step(-10) })),
          h('span.v', { text: String(size) }),
          keep(btn('', { icon: 'plus', cls: 'icon', label: 'Bigger', title: 'Bigger', onclick: () => step(10) })))));
        const sw = h('div.sws');
        for (const [c, w] of [[CHURCH.cream, 'Cream'], [CHURCH.charcoal, 'Charcoal'], [CHURCH.tan, 'Tan'], [CHURCH.green, 'Green'], ['#ffffff', 'White']]) {
          if (!c) continue;
          const b = keep(h('button.sw', { type: 'button', title: w, 'aria-label': `Colour: ${w}`, 'aria-pressed': String(String(one.color || '').toLowerCase() === c.toLowerCase()), style: { background: c } }));
          b.addEventListener('click', () => textLook('color', c, 'color', true));
          sw.append(b);
        }
        parts.push(h('div.fl', {}, h('span.flab', { text: 'Colour' }), sw));
        parts.push(h('div.bi', {},
          keep(btn('', { icon: 'bold', cls: 'icon', label: 'Bold (Ctrl+B)', title: 'Bold (Ctrl+B)', onclick: () => textMark('bold') })),
          keep(btn('', { icon: 'ital', cls: 'icon', label: 'Italic (Ctrl+I)', title: 'Italic (Ctrl+I)', onclick: () => textMark('italic') }))));
      }
      const more = keep(btn('More options', { cls: 'bare moreo', title: 'Font, spacing, exact position and size, turn, forward and back; this slide’s transition, builds and sound', onclick: () => setMore(true) }));
      more.append(icon('chevr', 16));
      parts.push(more);
      floaty.replaceChildren(...parts);
    }
    floaty.hidden = false;
    // Beside the box, on the side with room (in the slide's own pixels on screen).
    const a = L.aabb(one);
    const fw = floaty.offsetWidth || 240;
    // Off the slide when there is room beside it (the mock-up's place), else beside the box.
    const outside = STAGE_W * scale + 20;
    const right = (a.x + a.w) * scale + 20;
    const fits = (x) => stagebox.offsetLeft + x + fw < sheet.offsetWidth - 8;
    floaty.style.left = `${fits(outside) ? outside : fits(right) ? right : Math.max(8 - stagebox.offsetLeft, a.x * scale - fw - 20)}px`;
    floaty.style.top = `${Math.max(0, Math.min(STAGE_H * scale - floaty.offsetHeight, a.y * scale + (a.h * scale) / 2 - 48))}px`;
  }

  function presentMenu() {
    openMenu(presentMore, [
      { words: 'Present from the start', icon: 'play', run: () => doPresent() },
      { words: `Put slide ${cur + 1} on the TV now`, icon: 'monitor', run: () => doPresent(slide().id) },
    ], { root });
  }

  async function doPresent(fromId = '') {
    if (editing) finishEditing();
    presentB.disabled = true;
    const ok = await flush();
    if (!ok && state === 'bad') toast('Not saved yet, so the TV shows the last saved copy.', { tone: 'bad' });
    const r = await o.present(deck, fromId);
    presentB.disabled = false;
    if (r.words) toast(r.words, { tone: r.ok ? 'ok' : 'bad' });
  }

  /* ── Keys ── */

  function onKey(e) {
    if (closed || e.defaultPrevented) return;
    if (document.querySelector('.sl-dlg')) return;
    o.touch && o.touch();
    const t = /** @type {any} */ (e.target);
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (editing && t && editing.body.contains(t)) return; // the box's own keys (editKey)
    const typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if (typing) {
      if (e.key === 'Escape') { e.preventDefault(); t.blur(); }
      return;
    }
    const inRail = t && t.closest && t.closest('.sl-tl');
    const done = () => { e.preventDefault(); e.stopPropagation(); };
    // A preview playing: Esc (or any key) stops it first.
    if (previewing) { done(); stopPreview(); return; }
    if (mod && k === 'z') { done(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && k === 'y') { done(); redo(); return; }
    if (mod && k === 's') { done(); save(); return; }
    if (mod && (k === '=' || k === '+')) { done(); zoomBy(1); return; }
    if (mod && k === '-') { done(); zoomBy(-1); return; }
    if (mod && k === '0') { done(); zoom = 'fit'; layout(); return; }
    if (inRail) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { done(); go(cur + (e.key === 'ArrowDown' ? 1 : -1)); tlist.children[cur]?.querySelector('.pick')?.focus({ preventScroll: true }); return; }
      if (e.key === 'Delete' || e.key === 'Backspace') { done(); deleteSlide(cur); return; }
      if (mod && k === 'd') { done(); duplicateSlide(cur); return; }
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { done(); const r = tlist.children[cur].getBoundingClientRect(); slideMenu(cur, { x: r.right - 20, y: r.top + 20 }); return; }
    }
    if (mod && k === 'a') { done(); selectAll(); return; }
    if (mod && k === 'c') { if (copy()) done(); return; }
    if (mod && k === 'x') { if (copy()) { done(); removeSelected(); } return; }
    if (mod && k === 'v') { pendingPaste = Boolean(clip); setTimeout(() => { if (pendingPaste) paste(); pendingPaste = false; }, 0); return; }
    if (mod && k === 'd') { done(); if (sel.length) duplicateItems(); else duplicateSlide(cur); return; }
    if (mod || e.altKey) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { if (sel.length) { done(); removeSelected(); } return; }
    if (e.key === 'Escape') {
      if (sel.length) { done(); sel = []; history.note({ sel: [] }); drawOverlay(); inspector.render(); }
      return;
    }
    if (/^Arrow/.test(e.key) && sel.length) {
      done();
      const n = e.shiftKey ? 10 : 1;
      nudge(e.key === 'ArrowLeft' ? -n : e.key === 'ArrowRight' ? n : 0, e.key === 'ArrowUp' ? -n : e.key === 'ArrowDown' ? n : 0);
      return;
    }
    if (e.key === 'PageDown') { done(); go(cur + 1); return; }
    if (e.key === 'PageUp') { done(); go(cur - 1); return; }
    if ((e.key === 'Enter' || e.key === 'F2') && sel.length === 1) {
      const it = itemById(sel[0]);
      if (it && it.kind === 'text') { done(); startEditing(it.id, 'all'); }
      return;
    }
    if (e.key === 'Tab' && !inRail && (t === vp || t === document.body || !t)) {
      const items = slide().items;
      if (!items.length) return;
      done();
      const i = sel.length ? items.findIndex((x) => x.id === sel[sel.length - 1]) : -1;
      const next = items[(i + (e.shiftKey ? items.length - 1 : 1) + items.length) % items.length];
      sel = [next.id];
      drawOverlay();
      inspector.render();
      return;
    }
    if (e.repeat) return;
    if (k === 't') { done(); insertText(); return; }
    if (k === 'p') { done(); insertPicture(); }
  }
  let pendingPaste = false;
  document.addEventListener('keydown', onKey);

  // A picture pasted from another program, or dropped on the slide.
  function onPaste(e) {
    if (closed || document.querySelector('.sl-dlg')) return;
    const t = /** @type {any} */ (e.target);
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA)$/.test(t.tagName))) return;
    const f = [...(e.clipboardData ? e.clipboardData.files : [])].find((x) => IMAGE_TYPES.includes(x.type));
    if (f) { e.preventDefault(); pendingPaste = false; insertPicture(f); }
  }
  document.addEventListener('paste', onPaste);
  let dropHint = null;
  vp.addEventListener('dragover', (e) => {
    if (![...(e.dataTransfer ? e.dataTransfer.items : [])].some((i) => i.kind === 'file')) return;
    e.preventDefault();
    if (!dropHint) { dropHint = h('div.sl-dropzone', { text: 'Drop a picture or a video to add it to this slide' }); centre.append(dropHint); }
  });
  vp.addEventListener('dragleave', (e) => { if (!vp.contains(e.relatedTarget) && dropHint) { dropHint.remove(); dropHint = null; } });
  vp.addEventListener('drop', (e) => {
    e.preventDefault();
    if (dropHint) { dropHint.remove(); dropHint = null; }
    const f = e.dataTransfer && e.dataTransfer.files[0];
    if (!f) return;
    if (IMAGE_TYPES.includes(f.type)) insertPicture(f);
    else if (VIDEO_TYPES.includes(f.type)) {
      send(f, 'video').then((id) => { if (id && !closed) addItems([{ id: ids.item(), kind: 'video', ...centreBox(1120, 630), asset: id, onEnd: 'stay' }]); });
    } else toast('Only pictures and videos can be dropped on a slide.', { tone: 'bad' });
  });
  vp.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    zoomBy(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });

  /* ── The title and the notes ── */

  titleIn.addEventListener('input', () => {
    const v = titleIn.value.replace(/\s+/g, ' ').slice(0, 80);
    change((_, d) => { d.title = v.trim() || 'Untitled'; }, { key: 'title', render: 'top' });
    root.setAttribute('aria-label', `Editing ${deck.title}`);
  });
  titleIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); titleIn.blur(); } });
  titleIn.addEventListener('blur', () => { titleIn.value = deck.title; history.seal(); });
  notesIn.addEventListener('input', () => {
    const v = notesIn.value;
    change((s) => { if (v.trim()) s.notes = v; else delete s.notes; }, { key: `notes:${slide().id}`, render: 'none' });
  });
  notesIn.addEventListener('blur', () => history.seal());

  /* ── A small note over the slide ── */

  let toastEl = null;
  /**
   * @param {string} words @param {{ tone?: string, ms?: number, progress?: number,
   *   action?: { words: string, run: () => void } }} [opt]
   */
  function toast(words, { tone = '', ms = 5000, progress, action } = {}) {
    if (toastEl) toastEl.remove();
    const text = h('span', { text: words });
    const pg = progress !== undefined ? h('div.pg', {}, h('i', { style: { width: `${progress * 100}%` } })) : null;
    const el = h('div.sl-toast.sl-root', { role: 'status', dataset: tone ? { tone } : {} },
      icon(tone === 'bad' ? 'err' : tone === 'ok' ? 'ok' : 'info'), text, pg,
      action ? btn(action.words, { cls: 'bare', onclick: () => { action.run(); close(); } }) : null,
      btn('', { icon: 'x', cls: 'bare icon', label: 'Close', onclick: () => close() }));
    centre.append(el);
    toastEl = el;
    let timer = ms ? setTimeout(close, ms) : 0;
    function close() { clearTimeout(timer); el.remove(); if (toastEl === el) toastEl = null; }
    return {
      close,
      set(f, w) { if (pg) pg.firstChild.style.width = `${Math.round(f * 100)}%`; if (w) text.textContent = w; },
    };
  }

  /* ── Leaving ── */

  async function leave() {
    if (editing) finishEditing();
    const ok = await flush();
    // Anything but saved asks first: after a 429 the state is 'saving' or 'wait' (a retry is
    // scheduled), and closing would clear that retry and lose the last change with no word.
    if (!ok && state !== 'saved') {
      const d = dialog({ title: 'Not saved yet', width: 460 });
      const why = state === 'bad' ? (saveWhy || 'The last changes were not saved.') : 'Saving is paused for a moment, so the last changes are not saved yet.';
      d.body.append(h('p', { text: `${why} Leave anyway, and they are lost?` }));
      let go2 = false;
      const stay = btn('Stay and try again', { cls: 'primary', onclick: () => { d.close(); save(); } });
      d.foot.append(stay, btn('Leave', { onclick: () => { go2 = true; d.close(); } }));
      stay.focus();
      await new Promise((r) => { const iv = setInterval(() => { if (!d.el.isConnected) { clearInterval(iv); r(); } }, 50); });
      if (!go2) return;
    }
    close();
  }

  function close() {
    if (closed) return;
    closed = true;
    stopPreview();
    clearTimeout(saveTimer);
    clearTimeout(liveTimer);
    clearTimeout(thumbTimer);
    closeMenus();
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('paste', onPaste);
    removeEventListener('pagehide', onHide);
    watcher.disconnect();
    root.remove();
    if (toastEl) toastEl.remove();
    // The library keeps only what the Worker has: the last saved copy, never unsaved edits.
    o.onClose({ ...JSON.parse(sentD), rev, updatedAt: deck.updatedAt });
  }

  // The window closing with a change waiting: one last try, small enough to go with it.
  function onHide() {
    if (JSON.stringify(plain()) === sentD) return;
    try {
      const b = JSON.stringify({ baseRev: rev, deck });
      if (b.length < 60000) api.call(`/v1/cast/desk/slides/${deck.id}`, { method: 'PUT', body: { baseRev: rev, deck }, keepalive: true });
    } catch { /* gone */ }
  }
  addEventListener('pagehide', onHide);

  /* ── What the TV shows ── */

  function stateFrom(body) {
    const st = body && body.stage;
    const b = st && st.show && st.show.button;
    const next = b && b.kind === 'slide' && st.black !== true && body.screenOnline !== false ? { deck: String(b.deck), slide: String(b.slide) } : null;
    const was = liveNow ? `${liveNow.deck}/${liveNow.slide}` : '';
    liveNow = next;
    if (was !== (next ? `${next.deck}/${next.slide}` : '')) { drawTop(); drawRail(); drawOverlay(); inspector.render(); }
  }

  /* ── Start ── */

  const watcher = new ResizeObserver(() => requestAnimationFrame(() => { if (!closed) layout(); }));
  watcher.observe(centre);
  history.reset(snap());
  drawSaved();
  drawRail();
  drawStage();
  layout();
  inspector.render();
  drawTop();
  drawBar();
  drawNotes();
  document.fonts && document.fonts.ready.then(() => { if (!closed) { drawStage(); } });
  if (o.fresh) { titleIn.focus(); titleIn.select(); } else vp.focus({ preventScroll: true });

  return {
    state: stateFrom,
    flush,
    close: () => leave(),
    /** For tests and the desk: the deck as it stands. */
    get deck() { return deck; },
  };
}
