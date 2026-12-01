// Cast slides in the Cast control window (KVBC Awana 12, docs/CAST-SLIDES-V12.md; the approved
// mock-up cast-mockups/v12/shots/1-slides-list.png): the pane's two places at the top, "On the
// TV" (the desk as it was) and "Slides" (the slideshows: cards with a cover drawn by THE
// renderer, New slideshow, Import a PowerPoint, search, the storage bar; Edit, Present,
// Duplicate, Delete). A deck opens in the full-window editor (editor.js).
//
// desk.js calls mountSlides() once signed in, hands every state answer to state(), and asks
// ownsKeys(e) first in its keyboard handler (the editor and these dialogs keep their keys).
// "Slides" left the "Put on the TV" list (one Slides place, not two): a PDF or Google Slides
// link still goes up as it is from the "PDF or Google Slides" button here.

import { blankDeck, newDeckId, newItemId, newSlideId, sanitizeDeck } from '../../shared/castSlides.js';
import { createSlidesApi } from './api.js';
import { drawThumb } from './draw.js';
import { importPowerPoint } from './import.js';
import { copyDeck, editedWords, sizeWords, slidesWords } from './logic.js';
import { btn, closeMenus, confirmBox, h, icon, openMenu, seg } from './ui.js';
import { openEditor } from './editor.js';

const rand = () => {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] / 2 ** 32;
};
export const ids = { deck: () => newDeckId(rand), slide: () => newSlideId(rand), item: () => newItemId(rand) };

/** What a stage answer says is on the TV: `{ deck, slide }` of a slide item, else null. */
export function slideOnTv(body) {
  const st = body && body.stage;
  const b = st && st.show && st.show.button;
  if (!b || b.kind !== 'slide' || st.black === true || body.screenOnline === false) return null;
  return { deck: String(b.deck || ''), slide: String(b.slide || '') };
}

/**
 * @param {{ base: string, headers: () => Record<string, string>, refused: () => void,
 *   touch?: () => void }} conn
 */
export function mountSlides(conn) {
  const api = createSlidesApi(conn);
  const $ = (id) => document.getElementById(id);
  const layer = document.querySelector('#desk .layer');
  const cols = layer.querySelector('.cols');
  let place = 'tv';
  let index = null; // { decks, bytes, max }
  let loading = null;
  let live = null; // { deck, slide }
  let lastBody = null;
  let editor = null;
  let query = '';
  let sort = 'edited';
  let view = 'grid';
  /** id -> { at: updatedAt, deck } (covers and Present, read once per change) */
  const decks = new Map();

  /* ── The two places ── */

  const lib = h('section.sl-lib.sl-root', { id: 'slides-lib', 'aria-labelledby': 'sl-lib-h', hidden: true });
  layer.append(lib);
  // "Slides" leaves the Put on the TV list (the place above is the one Slides).
  const pdfChoice = document.querySelector('.choice[aria-controls="p-pdf"]');
  if (pdfChoice && pdfChoice.closest('li')) pdfChoice.closest('li').hidden = true;

  function show(which) {
    place = which;
    if (which === 'tv') { $('place-tv').setAttribute('aria-current', 'page'); $('place-slides').removeAttribute('aria-current'); }
    else { $('place-slides').setAttribute('aria-current', 'page'); $('place-tv').removeAttribute('aria-current'); }
    cols.hidden = which !== 'tv';
    lib.hidden = which !== 'slides';
    if (which === 'slides') {
      const close = $('drawer-close');
      if (close && !$('drawer').hidden) close.click();
      layer.scrollTop = 0;
      refresh();
    }
  }
  $('place-tv').addEventListener('click', () => show('tv'));
  $('place-slides').addEventListener('click', () => show('slides'));
  // A source under Put on the TV, picked while the Slides place is up: back to the TV first.
  const choices = document.querySelector('.choices');
  if (choices) choices.addEventListener('click', (e) => { if (place !== 'tv' && e.target.closest('.choice')) show('tv'); }, true);

  /* ── The list ── */

  const note = h('p.sl-note', { role: 'status' });
  const search = h('input', { type: 'search', placeholder: 'Search slideshows', 'aria-label': 'Search slideshows', oninput: (e) => { query = e.target.value; drawList(); } });
  const sortSel = h('select', { 'aria-label': 'Sort', onchange: (e) => { sort = e.target.value; drawList(); } },
    h('option', { value: 'edited', text: 'Last edited' }), h('option', { value: 'name', text: 'Name' }), h('option', { value: 'size', text: 'Most slides' }));
  const viewSeg = seg([{ value: 'grid', icon: 'grid', title: 'Cards' }, { value: 'list', icon: 'list', title: 'List' }], view, (v) => { view = v; viewSeg.set(v); drawList(); }, { label: 'View' });
  const grid = h('div.sl-decks', { role: 'list' });
  const storage = h('section.sl-storage', { 'aria-label': 'Storage', hidden: true });
  const importBtn = btn('Import a PowerPoint', { icon: 'import', cls: 'big', onclick: () => startImport() });
  const newBtn = btn('New slideshow', { icon: 'plus', cls: 'primary big', onclick: () => createDeck() });
  lib.append(
    h('header.sl-libhead', {},
      h('div.t', {}, h('h1', { id: 'sl-lib-h', text: 'Slides' }), h('p', { text: 'Your slideshows. Open one to edit it, or present it on the TV.' })),
      importBtn, newBtn),
    h('div.sl-libtools', {},
      h('div.sl-search', {}, icon('search', 16), search),
      btn('PDF or Google Slides…', { cls: 'bare', title: 'Put a PDF or a Google Slides link on the TV as it is', onclick: () => { show('tv'); pdfChoice && pdfChoice.click(); } }),
      h('span.grow'),
      h('label.sl-sort', {}, icon('sort', 16), sortSel),
      viewSeg),
    note, grid, storage);

  function say(words, tone = '') {
    note.textContent = words || '';
    if (tone) note.dataset.tone = tone; else delete note.dataset.tone;
  }

  async function refresh() {
    if (loading) return loading;
    loading = (async () => {
      if (!index) grid.replaceChildren(h('p.sl-small', { text: 'Loading your slideshows…' }));
      const r = await api.list();
      loading = null;
      if (!r.ok || !r.body) {
        if (r.status === 401) return;
        say(r.status === 0 ? 'The slideshows did not load (the internet?). They will show when it is back.' : 'The slideshows did not load. Try again in a moment.', 'bad');
        if (!index) grid.replaceChildren();
        return;
      }
      say('');
      const b = r.body;
      const ix = b.index || b;
      index = { decks: Array.isArray(ix.decks) ? ix.decks : [], bytes: Number(b.bytes ?? ix.bytes) || 0, max: Number(b.max ?? ix.max) || 0 };
      $('place-count').textContent = index.decks.length ? String(index.decks.length) : '';
      drawList();
      drawStorage();
    })();
    return loading;
  }

  function sorted() {
    const q = query.trim().toLowerCase();
    const list = index ? index.decks.filter((d) => !q || String(d.title || '').toLowerCase().includes(q)) : [];
    if (sort === 'name') list.sort((a, b) => String(a.title).localeCompare(String(b.title), undefined, { sensitivity: 'base' }));
    else if (sort === 'size') list.sort((a, b) => (b.slides || 0) - (a.slides || 0));
    else list.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    return list;
  }

  const seen = typeof IntersectionObserver === 'function' ? new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { seen.unobserve(e.target); cover(e.target); }
  }, { root: layer, rootMargin: '200px' }) : null;

  function drawList() {
    if (!index) return;
    grid.classList.toggle('list', view === 'list');
    const list = sorted();
    if (!index.decks.length) {
      grid.replaceChildren(h('div.sl-empty', {},
        icon('deck'),
        h('h2', { text: 'No slideshows yet' }),
        h('p', { text: 'Make one in the church’s look, or bring in a PowerPoint: every text box stays editable.' }),
        h('div.row2', {}, btn('Import a PowerPoint', { icon: 'import', onclick: () => startImport() }), btn('New slideshow', { icon: 'plus', cls: 'primary', onclick: () => createDeck() }))));
      return;
    }
    if (!list.length) { grid.replaceChildren(h('p.sl-small', { text: `No slideshow is called “${query.trim()}”.` })); return; }
    grid.replaceChildren(...list.map(card));
  }

  function card(d) {
    const box = h('div.sl-thumb', { dataset: { deck: d.id } });
    const onTv = live && live.deck === d.id;
    const meta = [slidesWords(Number(d.slides) || 0), editedWords(d.updatedAt)].filter(Boolean).join(' · ');
    const more = btn('', { icon: 'more', cls: 'bare icon', label: `More for ${d.title}`, title: 'More' });
    more.addEventListener('click', (e) => { e.stopPropagation(); deckMenu(d, more); });
    const el = h('article.sl-deck', { role: 'listitem', dataset: { deck: d.id }, 'aria-label': d.title },
      h('div', { style: { position: 'relative' } },
        box,
        onTv ? h('span.tag.sl-live.big', { text: 'LIVE' }) : null,
        h('button.open', { type: 'button', 'aria-label': `Edit ${d.title}`, onclick: () => edit(d.id) }),
        h('div.over', {}, btn('Edit', { icon: 'pencil', onclick: () => edit(d.id) }), btn('Present', { icon: 'play', cls: 'primary', onclick: () => presentFromList(d.id) }))),
      h('div.meta', {}, h('div', {}, h('b', { text: d.title || 'Untitled' }), h('small', { text: meta })), more));
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); deckMenu(d, { x: e.clientX, y: e.clientY }); });
    if (seen) seen.observe(box); else cover(box);
    const have = decks.get(d.id);
    if (have && have.at === d.updatedAt) drawCover(box, have.deck, d);
    return el;
  }

  function coverSlide(deck, d) {
    return deck.slides.find((s) => s.id === d.cover) || deck.slides.find((s) => !s.hidden) || deck.slides[0];
  }
  function drawCover(box, deck, d) {
    const s = coverSlide(deck, d);
    if (s) drawThumb(box, s, api.assetUrl);
  }

  let reading = 0;
  const waiting = [];
  async function cover(box) {
    const id = box.dataset.deck;
    const d = index && index.decks.find((x) => x.id === id);
    if (!d) return;
    const have = decks.get(id);
    if (have && have.at === d.updatedAt) { drawCover(box, have.deck, d); return; }
    // Two at a time: a long list never floods the Worker.
    if (reading >= 2) { waiting.push(box); return; }
    reading += 1;
    const deck = await getDeck(id);
    reading -= 1;
    if (deck && box.isConnected) drawCover(box, deck, d);
    const next = waiting.shift();
    if (next) cover(next);
  }

  async function getDeck(id) {
    const d = index && index.decks.find((x) => x.id === id);
    const have = decks.get(id);
    if (have && d && have.at === d.updatedAt) return have.deck;
    const r = await api.get(id);
    const deck = r.ok && r.body ? sanitizeDeck(r.body.deck) : null;
    if (deck) decks.set(id, { at: deck.updatedAt || (d && d.updatedAt), deck });
    return deck;
  }

  function drawStorage() {
    if (!index || !index.max) { storage.hidden = true; return; }
    const pct = Math.min(100, (index.bytes / index.max) * 100);
    storage.hidden = false;
    storage.dataset.tone = pct >= 95 ? 'bad' : pct >= 80 ? 'warn' : '';
    const bar = h('div.bar', { role: 'progressbar', 'aria-label': 'Slides storage used', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(pct)) }, h('i', { style: { width: `${pct}%` } }));
    storage.replaceChildren(
      h('div.ic', {}, icon('db')),
      h('div', {},
        h('div.top', {}, h('b', { text: 'Storage' }), h('span.sl-small', {}, h('b', { text: sizeWords(index.bytes), style: { color: 'var(--text)' } }), ` of ${sizeWords(index.max)} used`)),
        bar,
        h('div.key', {}, h('span', { text: `Pictures and video files · ${sizeWords(Math.max(0, index.max - index.bytes))} free` }), h('span', { text: 'YouTube videos don’t use storage.' }))));
  }

  function deckMenu(d, at) {
    openMenu(at, [
      { words: 'Edit', icon: 'pencil', run: () => edit(d.id) },
      { words: 'Present', icon: 'play', run: () => presentFromList(d.id) },
      { words: 'Duplicate', icon: 'copy', run: () => duplicate(d) },
      '-',
      { words: 'Delete…', icon: 'trash', danger: true, run: () => removeDeck(d) },
    ], { root: lib });
  }

  /* ── Actions ── */

  async function createDeck() {
    newBtn.disabled = true;
    say('Making a new slideshow…');
    const r = await api.create('New slideshow');
    newBtn.disabled = false;
    const deck = r.ok && r.body ? sanitizeDeck(r.body.deck) : null;
    if (!deck) {
      if (r.status === 401) return;
      // Offline or refused: say so (a deck that is not stored would be lost).
      say(r.status === 0 ? 'A new slideshow could not be made (the internet?). Try again.' : 'A new slideshow could not be made. Try again.', 'bad');
      return;
    }
    say('');
    decks.set(deck.id, { at: deck.updatedAt, deck });
    open(deck, { fresh: true });
  }

  async function edit(id) {
    say('Opening…');
    const r = await api.get(id);
    const deck = r.ok && r.body ? sanitizeDeck(r.body.deck) : null;
    if (!deck) {
      if (r.status === 401) return;
      say(r.status === 404 ? 'That slideshow is gone (deleted on another screen).' : 'That slideshow did not open. Try again.', 'bad');
      if (r.status === 404) refresh();
      return;
    }
    say('');
    decks.set(deck.id, { at: deck.updatedAt, deck });
    open(deck);
  }

  function open(deck, { fresh = false } = {}) {
    closeMenus();
    editor = openEditor({
      api, deck, ids, fresh,
      live: () => live,
      lastBody: () => lastBody,
      present: (dk, fromId) => present(dk, fromId),
      touch: () => conn.touch && conn.touch(),
      onClose: (saved) => {
        editor = null;
        if (saved) decks.set(saved.id, { at: saved.updatedAt, deck: saved });
        refresh().then(() => {
          const c = grid.querySelector(`.sl-deck[data-deck="${saved ? saved.id : ''}"] .open`);
          if (c) c.focus({ preventScroll: false });
        });
      },
    });
    if (lastBody) editor.state(lastBody);
  }

  async function presentFromList(id) {
    const deck = await getDeck(id);
    if (!deck) { say('That slideshow did not open. Try again.', 'bad'); return; }
    const r = await present(deck);
    say(r.words, r.ok ? '' : 'bad');
  }

  /**
   * Present a deck: the plan's own way when the desk has it (castDesk.presentDeck: the deck's
   * visible slides become a section of the plan and the first goes up); else the first visible
   * slide (or `fromId`) goes up as a slide item through the ordinary press.
   */
  async function present(deck, fromId = '') {
    const visible = deck.slides.filter((s) => !s.hidden);
    if (!visible.length) return { ok: false, words: 'Every slide is hidden. Show one (right-click it in the editor) to present.' };
    const desk = window.castDesk;
    if (!fromId && desk && typeof desk.presentDeck === 'function') {
      try {
        const out = await desk.presentDeck(deck);
        if (out && out.ok === false) return out.error === 'cancelled' ? { ok: true, words: '' } : { ok: false, words: out.error || 'That did not go up. Try again.' };
        return { ok: true, words: `${deck.title} is in the plan, and its first slide is on the TV.` };
      } catch {
        return { ok: false, words: 'That did not go up. Try again.' };
      }
    }
    const slide = (fromId && deck.slides.find((s) => s.id === fromId)) || visible[0];
    const n = deck.slides.indexOf(slide) + 1;
    const item = { kind: 'slide', deck: deck.id, slide: slide.id, title: `${deck.title}`.slice(0, 44) + ` · slide ${n}` };
    const r = await api.call('/v1/cast/desk/press', { method: 'POST', body: { action: 'item', data: { item } } });
    if (r.ok) return { ok: true, words: r.body && r.body.screenOnline === false ? `Slide ${n} goes up when the TV answers.` : `Slide ${n} is on the TV.` };
    if (r.status === 401) return { ok: false, words: '' };
    return { ok: false, words: r.status === 0 ? 'That did not go up (the internet?). Try again.' : 'That did not go up. Try again.' };
  }

  async function duplicate(d) {
    say(`Copying ${d.title}…`);
    const deck = await getDeck(d.id);
    if (!deck) { say('That slideshow did not copy. Try again.', 'bad'); return; }
    const title = `${deck.title} (copy)`.slice(0, 80);
    const r = await api.create(title, copyDeck(deck, ids, title));
    if (!r.ok) { if (r.status !== 401) say(r.status === 413 ? 'Slides storage is full, so it was not copied.' : 'That slideshow did not copy. Try again.', 'bad'); return; }
    say(`Copied. “${title}” is first in the list.`);
    await refresh();
  }

  async function removeDeck(d) {
    const onTv = live && live.deck === d.id;
    const yes = await confirmBox({
      title: `Delete “${d.title}”?`,
      words: `Its ${slidesWords(Number(d.slides) || 0)} and their pictures are deleted for good.${onTv ? ' One of its slides is on the TV now: the TV goes back to the house slide.' : ''}`,
      yes: 'Delete',
    });
    if (!yes) return;
    const r = await api.remove(d.id);
    if (!r.ok && r.status !== 404) { if (r.status !== 401) say('That slideshow was not deleted. Try again.', 'bad'); return; }
    decks.delete(d.id);
    say(`“${d.title}” was deleted.`);
    await refresh();
  }

  function startImport() {
    importPowerPoint({
      api, ids,
      onOpen: (deck) => { decks.set(deck.id, { at: deck.updatedAt, deck }); open(deck); },
      onDone: () => refresh(),
    });
  }

  /* ── What the TV shows (every state answer) ── */

  function state(body) {
    lastBody = body;
    const was = live ? `${live.deck}/${live.slide}` : '';
    live = slideOnTv(body);
    const any = body && body.screenOnline === true && body.stage && body.stage.show && body.stage.black !== true;
    $('place-live').hidden = !any;
    if (editor) editor.state(body);
    if (place === 'slides' && was !== (live ? `${live.deck}/${live.slide}` : '')) drawList();
  }

  return {
    api,
    state,
    /** The editor (or a Slides dialog) has the keys: the desk's shortcuts wait. */
    ownsKeys: () => Boolean(editor) || Boolean(document.querySelector('.sl-dlg, .sl-menu')),
    show,
    get editor() { return editor; },
    blank: (title) => blankDeck(title, rand),
  };
}
