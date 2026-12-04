// Cast slides: the editor's right-hand inspector (the approved mock-ups 2-5): the slide's
// settings when nothing is selected (background, layout, hide), else the selected item's
// (text: font, weight, size, B I U, caps, colour, alignment, spacing; a picture: replace, crop,
// fill, corners, see-through, border; a shape: fill, outline, corners; a video: YouTube or a
// file, part of it, sound, loop, when it ends; Scripture: reference and version; a countdown;
// the clock), with the position and size of anything, and Forward / Back / Delete.
// 12.1 (motion and sound): the slide's Transition (none / fade / push / wipe and its length,
// with Preview), an item's Build (appear / fade in / rise and its order), and a sound's own
// panel (volume, loop, keep playing into the next slides of the section). A text box whose
// words reach past the foot of the slide says so, quietly.
//
// It is drawn again only when what is selected changes (so a box being typed in keeps its
// focus); otherwise update() puts the current values into the controls already there.

import {
  CHURCH, DEFAULT_TRANSITION, LAYOUTS, STAGE_H, STAGE_W, SLIDE_BUILD_ORDER_MAX, SLIDE_COUNTDOWN_MAX_S, SLIDE_COUNTDOWN_MIN_S,
  SLIDE_TRANSITION_MAX_MS, SLIDE_TRANSITION_MIN_MS, buildCount, itemStep,
} from '../../shared/castSlides.js';
import { ESV_NOTICE, ESV_NOTICE_LIMIT } from '../../shared/classroomRemote.js';
import { lookupPassage, versesInto } from './dialogs.js';
import { clockWords, hasMark, itemWords, nextBuildOrder, offsetsText, parseClock, pastTheSlide, secondsWords, shortenedParagraphs, sizeWords } from './logic.js';
import { btn, colourWords, h, icon, numField, seg, select, slider, swatches, toggle } from './ui.js';

const FONTS = ['Jost', 'Almarai', 'Segoe UI', 'Arial', 'Calibri', 'Cambria', 'Georgia', 'Times New Roman', 'Verdana', 'Tahoma', 'Trebuchet MS', 'Bahnschrift', 'Impact', 'Comic Sans MS'];
const FONT_WORDS = { Jost: 'Jost (church headings)', Almarai: 'Almarai (church words)' };
const WEIGHTS = [[300, 'Light'], [400, 'Regular'], [500, 'Medium'], [600, 'Semibold'], [700, 'Bold'], [800, 'Extra bold'], [900, 'Black']];
const KIND = {
  text: ['text', 'Text'], image: ['picture', 'Picture'], shape: ['shape', 'Shape'], video: ['video', 'Video'],
  scripture: ['book', 'Scripture'], countdown: ['timer', 'Countdown'], clock: ['clock', 'Clock'], audio: ['vol', 'Sound'],
};
const TRANSITIONS = [
  { value: 'none', words: 'None' },
  { value: 'fade', words: 'Fade' },
  { value: 'push', words: 'Push' },
  { value: 'wipe', words: 'Wipe' },
];
const TRANSITION_HOW = { fade: 'fades in over the slide before', push: 'slides in from the right, pushing the slide before out', wipe: 'is uncovered from left to right' };
const BUILDS = [
  { value: '', words: 'None: on the slide from the start' },
  { value: 'appear', words: 'Appear: at once on Next' },
  { value: 'fade', words: 'Fade in on Next' },
  { value: 'rise', words: 'Rise: fades in rising a little' },
];
const SHAPES = { rect: 'Rectangle', ellipse: 'Circle', line: 'Line', arrow: 'Arrow' };

/**
 * @param {HTMLElement} root the .sl-insp element
 * @param {any} ctx the editor's handles (see editor.js createInspector call)
 */
export function createInspector(root, ctx) {
  let key = '';
  let binds = [];
  let focusers = {};

  const bind = (fn) => { binds.push(fn); };

  function sec(title, ...kids) {
    return h('section.sl-sec', {}, title ? h('h3', { text: title }) : null, ...kids);
  }
  const lab = (words) => h('div.lab', { text: words });

  function keyOf() {
    const s = ctx.slide();
    const items = ctx.selected();
    const ed = ctx.editing();
    const flags = items.map((i) => [i.id, i.kind, i.shape, i.youtube ? 'y' : i.asset ? 'a' : '', i.border ? 'b' : '', i.muted ? 'm' : '', i.size && i.kind === 'scripture' ? 's' : '', i.version || '', i.build ? 'B' : ''].join(':')).join('|');
    return `${s.id}|${flags}|${ed ? ed.id : ''}|${s.background.asset ? 'bg' : ''}|${ctx.liveSlide() === s.id ? 'live' : ''}|${s.transition ? s.transition.kind : ''}`;
  }

  function render() {
    const k = keyOf();
    if (k === key) { update(); return; }
    key = k;
    binds = [];
    focusers = {};
    const scroll = h('div.scroll');
    const items = ctx.selected();
    const kids = items.length === 0 ? slidePanel() : items.length > 1 ? manyPanel(items) : itemPanel(items[0]);
    scroll.append(...kids);
    const parts = [scroll];
    if (items.length) parts.push(foot());
    const keepScroll = root.querySelector('.scroll') ? root.querySelector('.scroll').scrollTop : 0;
    root.replaceChildren(...parts);
    if (items.length === 1 && root.dataset.item === items[0].id) scroll.scrollTop = keepScroll;
    root.dataset.item = items.length === 1 ? items[0].id : '';
    update();
  }

  function update() {
    for (const b of binds) { try { b(); } catch { /* a control for something just gone */ } }
  }

  function head(glyph, title, sub) {
    return h('div.sl-ih', {}, h('div.glyph', {}, icon(glyph)), h('div', {}, h('h2', { text: title }), h('small', { text: sub })));
  }

  function foot() {
    return h('div.sl-inspfoot', {},
      btn('Forward', { icon: 'front', title: 'Forward: over the next thing', onclick: () => ctx.restack('forward') }),
      btn('Back', { icon: 'backw', title: 'Back: under the next thing', onclick: () => ctx.restack('back') }),
      btn('Delete', { icon: 'trash', cls: 'danger', title: 'Delete (Del)', onclick: () => ctx.removeSelected() }));
  }

  /* ── Nothing selected: the slide ── */

  function slidePanel() {
    const s = ctx.slide();
    const n = ctx.deck().slides.indexOf(s) + 1;
    const out = [head('monitor', `Slide ${n}`, ctx.liveSlide() === s.id ? 'On the TV now · nothing selected' : 'Nothing selected: the slide’s settings')];
    const bg = swatches(s.background.color || CHURCH.cream, (v, done) => ctx.change((sl) => { sl.background.color = v; }, { key: done ? '' : 'bg', render: 'stage' }), { label: 'Background colour' });
    bind(() => bg.set(ctx.slide().background.color || CHURCH.cream));
    const bgSec = sec('Background', bg);
    if (s.background.asset) {
      const fit = seg([{ value: 'cover', words: 'Fill (crop edges)' }, { value: 'contain', words: 'Show all' }], s.background.fit || 'cover', (v) => ctx.change((sl) => { sl.background.fit = v; }), { wide: true, label: 'Background picture' });
      bind(() => fit.set(ctx.slide().background.fit || 'cover'));
      bgSec.append(lab('Background picture'), fit, h('div.sl-r4', {},
        btn('Replace…', { icon: 'swap', onclick: () => ctx.pictureForBackground() }),
        btn('Remove', { icon: 'trash', onclick: () => ctx.change((sl) => { delete sl.background.asset; delete sl.background.fit; }) })));
    } else bgSec.append(btn('Use a picture…', { icon: 'picture', onclick: () => ctx.pictureForBackground() }));
    out.push(bgSec);
    out.push(transitionPanel());
    const lay = select([{ value: '', words: 'Choose a layout…' }, ...LAYOUTS.map((l) => ({ value: l.id, words: l.name }))], '', (v) => { if (v) ctx.changeLayout(v); }, { label: 'Layout' });
    out.push(sec('Layout', lay, h('p.sl-small', { text: 'Changing the layout keeps your words.' })));
    const hide = toggle(Boolean(s.hidden), (on) => ctx.change((sl) => { if (on) sl.hidden = true; else delete sl.hidden; }, { render: 'all' }), { label: 'Hide this slide' });
    bind(() => hide.set(Boolean(ctx.slide().hidden)));
    out.push(sec('', h('div.sl-setrow', {}, h('span', { text: 'Hide this slide' }), hide, h('small', { text: 'Skipped when presenting' }))));
    out.push(sec('', h('p.sl-small', { text: 'Click something on the slide to change it. Double-click words to type. Drag to move; the handles resize; arrows nudge (Shift: 10).' })));
    return out;
  }

  /** The slide's transition (12.1): how it comes up on the TV after another slide. */
  function transitionPanel() {
    const now0 = () => ctx.slide().transition || null;
    const kind = seg(TRANSITIONS, (now0() || DEFAULT_TRANSITION).kind, (v) => ctx.change((sl) => {
      sl.transition = { kind: v, ms: (sl.transition && sl.transition.ms) || DEFAULT_TRANSITION.ms };
    }, { render: 'all' }), { wide: true, label: 'Transition' });
    const length = slider((now0() || DEFAULT_TRANSITION).ms / 1000, { min: SLIDE_TRANSITION_MIN_MS / 1000, max: SLIDE_TRANSITION_MAX_MS / 1000, step: 0.05, unit: 's', label: 'Length' }, (n, done) => ctx.change((sl) => {
      sl.transition = { kind: (sl.transition && sl.transition.kind) || DEFAULT_TRANSITION.kind, ms: Math.round(n * 1000) };
    }, { key: done ? '' : 'trms', render: done ? 'all' : 'stage' }));
    const words = h('p.sl-small');
    const lengthRow = h('div', {}, lab('Length'), length);
    bind(() => {
      const t = now0();
      kind.set((t || DEFAULT_TRANSITION).kind);
      length.set((t || DEFAULT_TRANSITION).ms / 1000);
      lengthRow.hidden = Boolean(t && t.kind === 'none');
      words.textContent = !t ? `The standard: a ${secondsWords(DEFAULT_TRANSITION.ms)} fade from the slide before.`
        : t.kind === 'none' ? 'No transition: the slide is simply there.' : `After another slide, this one ${TRANSITION_HOW[t.kind]} on the TV (${secondsWords(t.ms)}). Never with “reduce motion” on.`;
    });
    const standard = btn('Standard', { title: 'Back to the standard fade', onclick: () => ctx.change((sl) => { delete sl.transition; }, { render: 'all' }) });
    bind(() => { standard.hidden = !now0(); });
    return sec('Transition', kind, lengthRow, words, h('div.sl-r4', {}, btn('Preview', { icon: 'eye', title: 'Play this slide’s transition and builds here (P to stop: Esc)', onclick: () => ctx.preview() }), standard));
  }

  /** An item's build (12.1): hidden until Next on the TV reveals it, in its order. */
  function buildPanel(it) {
    const effect = select(BUILDS, it.build ? it.build.effect : '', (v) => ctx.setItems((x) => {
      if (!v) delete x.build;
      else x.build = { order: x.build ? x.build.order : nextBuildOrder(ctx.slide()), effect: v };
    }, ''), { label: 'Build' });
    bind(() => { const b = now(it).build; effect.set(b ? b.effect : ''); });
    const parts = [effect];
    if (it.build) {
      const order = numField('', it.build.order, (n) => ctx.setItems((x) => { if (x.build) x.build = { ...x.build, order: Math.max(1, Math.min(SLIDE_BUILD_ORDER_MAX, Math.round(n))) }; }, ''), { min: 1, max: SLIDE_BUILD_ORDER_MAX, label: 'Order' });
      bind(() => { const b = now(it).build; if (b) order.set(b.order); });
      parts.push(h('div.sl-r2', { style: { gridTemplateColumns: 'auto minmax(0,1fr)', alignItems: 'center' } }, h('span.sl-small', { text: 'Order' }), order));
    }
    const words = h('p.sl-small');
    bind(() => {
      const x = now(it);
      const n = buildCount(ctx.slide());
      const step = itemStep(ctx.slide(), x);
      words.textContent = step ? `Comes in on Next: step ${step} of ${n}. Things with the same order come in together.` : 'On the slide as soon as it comes up.';
    });
    parts.push(words);
    return sec('Build', ...parts);
  }

  /* ── Several selected ── */

  function manyPanel(items) {
    return [
      head('grid', `${items.length} things`, 'Selected together'),
      sec('Line up',
        h('div.sl-r4', {},
          btn('Left edges', { icon: 'aleftitem', onclick: () => ctx.lineUp('left') }),
          btn('Right edges', { icon: 'arightitem', onclick: () => ctx.lineUp('right') }),
          btn('Centres across', { icon: 'centreh', onclick: () => ctx.lineUp('center') }),
          btn('Middles', { icon: 'centrev', onclick: () => ctx.lineUp('middle') }),
          btn('Tops', { icon: 'atopitem', onclick: () => ctx.lineUp('top') }),
          btn('Bottoms', { icon: 'abotitem', onclick: () => ctx.lineUp('bottom') }))),
      sec('', h('p.sl-small', { text: 'Drag any of them to move them together. Shift-click adds or takes one away.' })),
    ];
  }

  /* ── One item ── */

  function itemPanel(it) {
    const [glyph, name] = KIND[it.kind] || ['shape', 'Item'];
    const out = [head(glyph, name, subtitle(it))];
    if (it.kind === 'text') out.push(...textPanel(it));
    if (it.kind === 'image') out.push(...picturePanel(it));
    if (it.kind === 'shape') out.push(...shapePanel(it));
    if (it.kind === 'video') out.push(...videoPanel(it));
    if (it.kind === 'scripture') out.push(...scripturePanel(it));
    if (it.kind === 'countdown') out.push(...countdownPanel(it));
    if (it.kind === 'clock') out.push(...facePanel(it));
    if (it.kind === 'audio') { out.push(...soundPanel(it)); return out; }
    out.push(buildPanel(it));
    out.push(positionPanel(it));
    return out;
  }

  function subtitle(it) {
    const ed = ctx.editing();
    if (it.kind === 'text') return `${it.size >= 80 ? 'Heading' : 'Words'}${ed && ed.id === it.id ? ' · typing' : ''}`;
    if (it.kind === 'image') { const i = ctx.api.infoOf(it.asset); return i ? [i.name || 'From this computer', sizeWords(i.bytes)].join(' · ') : 'From this computer'; }
    if (it.kind === 'shape') return SHAPES[it.shape] || 'Shape';
    if (it.kind === 'video') { if (it.youtube) return 'YouTube'; const i = ctx.api.infoOf(it.asset); return i && i.name ? i.name : 'A video file'; }
    if (it.kind === 'scripture') return `${it.label} · live on the TV`;
    if (it.kind === 'countdown') return `${clockWords(it.seconds)} · counts down on the TV`;
    if (it.kind === 'audio') { const i = ctx.api.infoOf(it.asset); return i && i.name ? i.name : 'A sound file'; }
    return 'The time of day on the TV';
  }

  /** The current item (by id) in the deck as it stands. */
  const now = (it) => ctx.selected().find((x) => x.id === it.id) || it;

  function textPanel(it) {
    const fonts = FONTS.includes(it.font) ? FONTS : [it.font, ...FONTS];
    const font = select(fonts.map((f) => ({ value: f, words: FONT_WORDS[f] || f })), it.font, (v) => ctx.textLook('font', v, 'font'), { label: 'Font' });
    bind(() => font.set(now(it).font));
    const weight = select(WEIGHTS.map(([v, w]) => ({ value: v, words: w })), it.weight, (v) => ctx.setItems((x) => { x.weight = Number(v); }, ''), { label: 'Weight' });
    bind(() => weight.set(now(it).weight));
    const size = numField('', it.size, (n) => ctx.textLook('size', n, 'size'), { min: 8, max: 600, unit: 'px', label: 'Size' });
    bind(() => size.set(Math.round(now(it).size)));
    const marks = seg([
      { value: 'bold', icon: 'bold', title: 'Bold (Ctrl+B)', keepFocus: true },
      { value: 'italic', icon: 'ital', title: 'Italic (Ctrl+I)', keepFocus: true },
      { value: 'underline', icon: 'under', title: 'Underline (Ctrl+U)', keepFocus: true },
    ], '', (m) => ctx.textMark(m), { label: 'Bold, italic, underline' });
    bind(() => {
      const x = now(it);
      const len = offsetsText(x.paragraphs).length;
      for (const b of marks.querySelectorAll('button')) b.setAttribute('aria-pressed', String(len > 0 && hasMark(x.paragraphs, 0, len, b.dataset.v)));
    });
    const caps = seg([{ value: 'no', words: 'Aa', title: 'As typed' }, { value: 'yes', words: 'AA', title: 'All capitals' }], it.caps ? 'yes' : 'no', (v) => ctx.setItems((x) => { if (v === 'yes') x.caps = true; else delete x.caps; }, ''), { label: 'Capitals' });
    bind(() => caps.set(now(it).caps ? 'yes' : 'no'));
    const sizeRow = h('div.sl-r2', {}, weight, size);
    const colour = swatches(it.color, (v, done) => ctx.textLook('color', v, 'color', done), { label: 'Text colour', keepFocus: true });
    const cwords = h('p.sl-small');
    bind(() => { colour.set(now(it).color); cwords.textContent = colourWords(now(it).color); });
    const al = seg([
      { value: 'left', icon: 'aleft', title: 'Left' }, { value: 'center', icon: 'acen', title: 'Centre' },
      { value: 'right', icon: 'aright', title: 'Right' }, { value: 'justify', icon: 'ajust', title: 'Justified' },
    ], '', (v) => ctx.setItems((x) => { x.paragraphs = x.paragraphs.map((p) => ({ ...p, align: v })); }, ''), { label: 'Alignment' });
    bind(() => { const p = now(it).paragraphs; al.set(p.length && p.every((q) => q.align === p[0].align) ? p[0].align : ''); });
    const va = seg([{ value: 'top', icon: 'vtop', title: 'Top' }, { value: 'middle', icon: 'vmid', title: 'Middle' }, { value: 'bottom', icon: 'vbot', title: 'Bottom' }], it.valign, (v) => ctx.setItems((x) => { x.valign = v; }, ''), { label: 'Up and down' });
    bind(() => va.set(now(it).valign));
    const lh = slider(it.lineHeight, { min: 0.6, max: 3, step: 0.05, label: 'Line spacing' }, (n, done) => ctx.setItems((x) => { x.lineHeight = n; }, done ? '' : 'lh'));
    bind(() => lh.set(now(it).lineHeight));
    const ls = slider(it.letterSpacing, { min: -20, max: 100, step: 1, unit: '%', scale: 100, label: 'Letter spacing' }, (n, done) => ctx.setItems((x) => { x.letterSpacing = Math.round(n * 1000) / 1000; }, done ? '' : 'ls'));
    bind(() => ls.set(now(it).letterSpacing));
    // 12.1: words that reach past the foot of the slide say so, quietly (the box grows as words are typed).
    const past = h('p.sl-note.sl-past', { role: 'status', text: 'These words go past the slide.' });
    // Owner 2026-12-03: and offer shorter words (the writing helper, worker routes.md 10.28).
    const ideas = h('ul.sl-ideas', { 'aria-label': 'Shorter words: click one to use it' });
    const ideasNote = h('p.sl-small');
    const shorten = btn('Suggest shorter words', {
      onclick: async () => {
        const words = itemWords(now(it)).replace(/\s+/g, ' ').trim();
        if (!words) return;
        shorten.disabled = true;
        ideas.replaceChildren();
        ideasNote.textContent = 'Thinking…';
        const r = await ctx.api.suggest({ kind: 'cast-words', text: words, max: Math.max(10, Math.floor(words.length * 0.7)) });
        shorten.disabled = false;
        const list = r.ok && Array.isArray(r.body?.suggestions) ? r.body.suggestions : [];
        ideasNote.textContent = r.ok ? (list.length ? 'Click one to use it.' : 'No shorter way this time. Try again.') : (r.body?.error || 'That did not work. Try again in a minute.');
        for (const s of list) {
          ideas.appendChild(h('li', {}, h('button.sl-idea', {
            type: 'button', text: s,
            onclick: () => { ctx.setItems((x) => { x.paragraphs = shortenedParagraphs(x.paragraphs, s); }, ''); ideas.replaceChildren(); ideasNote.textContent = ''; },
          })));
        }
      },
    });
    bind(() => {
      const over = pastTheSlide(now(it));
      past.hidden = !over;
      shorten.hidden = !over;
      if (!over) { ideas.replaceChildren(); ideasNote.textContent = ''; }
    });
    return [
      sec('Font', past, shorten, ideas, ideasNote, font, sizeRow, h('div.sl-rowsb', {}, marks, caps)),
      sec('Colour', colour, cwords),
      sec('Alignment', h('div.sl-rowsb', {}, al, va)),
      sec('Spacing', lab('Line spacing'), lh, lab('Letter spacing'), ls),
    ];
  }

  /** A sound (12.1): never seen on the TV; plays as the slide comes up. */
  function soundPanel(it) {
    const info = ctx.api.infoOf(it.asset);
    const card = h('div.sl-media', {}, h('div.sl-thumb', {}, icon('vol')), h('div', {},
      h('b', { text: (info && info.name) || 'Sound file' }),
      h('span.sl-small', { text: info ? `${sizeWords(info.bytes)} · stored with the slides` : 'stored with the slides' })));
    const vol = slider(it.volume ?? 100, { min: 0, max: 100, step: 1, unit: '%', label: 'Volume' }, (n, done) => ctx.setItems((x) => { const v = Math.round(n); if (v >= 100) delete x.volume; else x.volume = v; }, done ? '' : 'vol'));
    const loop = toggle(Boolean(it.loop), (on) => ctx.setItems((x) => { if (on) x.loop = true; else delete x.loop; }, ''), { label: 'Loop' });
    const keep = toggle(Boolean(it.keep), (on) => ctx.setItems((x) => { if (on) x.keep = true; else delete x.keep; }, ''), { label: 'Keep playing into the next slides of this section' });
    bind(() => { const x = now(it); vol.set(x.volume ?? 100); loop.set(Boolean(x.loop)); keep.set(Boolean(x.keep)); });
    return [
      sec('', card, btn('Replace sound…', { icon: 'swap', onclick: () => ctx.replaceSound(now(it)) })),
      sec('When it plays',
        h('div.sl-sl', {}, icon('vol', 16), vol),
        h('div.sl-setrow', {}, h('span', { text: 'Loop' }), loop, h('small', { text: 'Start again at the end' })),
        h('div.sl-setrow', {}, h('span', { text: 'Keep playing' }), keep, h('small', { text: 'Into the next slides of this section (background music)' })),
        h('p.sl-small', { text: 'Starts when the slide comes up on the TV. Black, Take it down or another section stops it. Never seen on the TV: the speaker shows only here.' })),
    ];
  }

  function seeThrough(it) {
    const st = slider(Math.round((1 - (it.opacity ?? 1)) * 100), { min: 0, max: 100, step: 1, unit: '%', label: 'See-through' }, (n, done) => ctx.setItems((x) => { const o = Math.round((1 - n / 100) * 100) / 100; if (o >= 1) delete x.opacity; else x.opacity = o; }, done ? '' : 'op'));
    bind(() => st.set(Math.round((1 - (now(it).opacity ?? 1)) * 100)));
    return [lab('See-through'), st];
  }

  function picturePanel(it) {
    const fit = seg([{ value: 'cover', words: 'Fill (crop edges)' }, { value: 'contain', words: 'Show all' }], it.fit, (v) => ctx.setItems((x) => { x.fit = v; }, ''), { wide: true, label: 'Fill the box' });
    bind(() => fit.set(now(it).fit));
    const radius = slider(it.radius || 0, { min: 0, max: 270, step: 1, unit: 'px', label: 'Rounded corners' }, (n, done) => ctx.setItems((x) => { if (n > 0) x.radius = n; else delete x.radius; }, done ? '' : 'rad'));
    bind(() => radius.set(now(it).radius || 0));
    const border = select([{ value: '0', words: 'None' }, { value: '4', words: 'Thin' }, { value: '10', words: 'Medium' }, { value: '20', words: 'Thick' }], String(it.border ? it.border.width : 0), (v) => ctx.setItems((x) => {
      const w = Number(v);
      if (!w) delete x.border; else x.border = { color: (x.border && x.border.color) || CHURCH.cream, width: w };
    }, ''), { label: 'Border' });
    bind(() => { const b = now(it).border; border.set(b ? String([4, 10, 20].reduce((a, c) => (Math.abs(c - b.width) < Math.abs(a - b.width) ? c : a), 4)) : '0'); });
    const look = sec('Look', lab('Rounded corners'), radius, ...seeThrough(it), lab('Border'), border);
    if (it.border) {
      const bc = swatches(it.border.color, (v) => ctx.setItems((x) => { if (x.border) x.border = { ...x.border, color: v }; }, ''), { label: 'Border colour' });
      bind(() => { const b = now(it).border; if (b) bc.set(b.color); });
      look.append(bc);
    }
    return [
      sec('Picture', h('div.sl-r4', {}, btn('Replace…', { icon: 'swap', onclick: () => ctx.replacePicture(now(it)) }), btn('Crop…', { icon: 'crop', onclick: () => ctx.crop(now(it)) })), lab('Fill the box'), fit),
      look,
    ];
  }

  function shapePanel(it) {
    const kind = seg(Object.entries(SHAPES).map(([v, w]) => ({ value: v, icon: v, title: w })), it.shape, (v) => ctx.setItems((x) => {
      x.shape = v;
      if ((v === 'line' || v === 'arrow') && !x.stroke) { x.stroke = x.fill || CHURCH.charcoal; x.strokeWidth = x.strokeWidth || 8; }
    }, ''), { label: 'Shape' });
    bind(() => kind.set(now(it).shape));
    const out = [sec('Shape', kind)];
    const lineish = it.shape === 'line' || it.shape === 'arrow';
    if (!lineish) {
      const fill = swatches(it.fill === null ? null : it.fill || CHURCH.sand, (v, done) => ctx.setItems((x) => { x.fill = v; }, done ? '' : 'fill'), { none: true, label: 'Fill' });
      bind(() => { const x = now(it); fill.set(x.fill === null ? null : x.fill || (x.stroke ? null : CHURCH.sand)); });
      out.push(sec('Fill', fill));
    }
    const stroke = swatches(it.stroke || null, (v, done) => ctx.setItems((x) => { if (v) { x.stroke = v; if (!x.strokeWidth) x.strokeWidth = lineish ? 8 : 4; } else { delete x.stroke; delete x.strokeWidth; } }, done ? '' : 'stroke'), { none: !lineish, label: lineish ? 'Colour' : 'Outline' });
    bind(() => stroke.set(now(it).stroke || null));
    const width = slider(it.strokeWidth ?? (lineish ? 8 : 4), { min: 0, max: 80, step: 1, unit: 'px', label: 'Thickness' }, (n, done) => ctx.setItems((x) => { x.strokeWidth = n; if (!x.stroke) x.stroke = CHURCH.charcoal; }, done ? '' : 'sw'));
    bind(() => width.set(now(it).strokeWidth ?? (lineish ? 8 : 4)));
    out.push(sec(lineish ? 'Line' : 'Outline', stroke, lab('Thickness'), width));
    const look = sec('Look', ...seeThrough(it));
    if (it.shape === 'rect') {
      const r = slider(it.radius || 0, { min: 0, max: 270, step: 1, unit: 'px', label: 'Rounded corners' }, (n, done) => ctx.setItems((x) => { if (n > 0) x.radius = n; else delete x.radius; }, done ? '' : 'rad'));
      bind(() => r.set(now(it).radius || 0));
      look.prepend(lab('Rounded corners'), r);
    }
    out.push(look);
    return out;
  }

  function videoPanel(it) {
    const thumb = h('div.sl-thumb');
    if (it.youtube) thumb.append(h('img', { alt: '', src: `https://i.ytimg.com/vi/${it.youtube}/hqdefault.jpg`, draggable: false, onerror: (e) => { e.target.style.visibility = 'hidden'; } }));
    else thumb.append(icon('video'));
    const info = it.youtube ? null : ctx.api.infoOf(it.asset);
    const card = h('div.sl-media', {}, thumb, h('div', {},
      h('b', { text: it.youtube ? 'YouTube video' : (info && info.name) || 'Video file' }),
      h('span.sl-small', { text: it.youtube ? `plays from YouTube · ${it.youtube}` : info ? `${sizeWords(info.bytes)} · stored with the slides` : 'stored with the slides' })));
    const start = h('input', { type: 'text', inputmode: 'numeric', placeholder: '0:00', 'aria-label': 'Start at' });
    const end = h('input', { type: 'text', inputmode: 'numeric', placeholder: 'The end', 'aria-label': 'End at' });
    const partNote = h('p.sl-small');
    const setPart = () => {
      const a = parseClock(start.value);
      const b = end.value.trim() ? parseClock(end.value) : null;
      if (start.value.trim() && a === null) { partNote.textContent = 'Type the start like 0:12.'; return; }
      if (end.value.trim() && b === null) { partNote.textContent = 'Type the end like 3:30.'; return; }
      if (b !== null && b <= (a || 0)) { partNote.textContent = 'The end comes after the start.'; return; }
      ctx.setItems((x) => { if (a) x.start = a; else delete x.start; if (b) x.end = b; else delete x.end; }, '');
    };
    start.addEventListener('change', setPart);
    end.addEventListener('change', setPart);
    bind(() => {
      const x = now(it);
      if (document.activeElement !== start) start.value = x.start ? clockWords(x.start) : '';
      if (document.activeElement !== end) end.value = x.end ? clockWords(x.end) : '';
      partNote.textContent = x.end ? `Plays ${clockWords(x.end - (x.start || 0))}, from ${clockWords(x.start || 0)} to ${clockWords(x.end)}.` : x.start ? `Plays from ${clockWords(x.start)} to the end.` : 'Plays the whole video.';
    });
    const sound = toggle(!it.muted, (on) => ctx.setItems((x) => { if (on) delete x.muted; else x.muted = true; }, ''), { label: 'Sound' });
    const vol = slider(it.volume ?? 100, { min: 0, max: 100, step: 1, unit: '%', label: 'Volume' }, (n, done) => ctx.setItems((x) => { x.volume = Math.round(n); }, done ? '' : 'vol'));
    const loop = toggle(Boolean(it.loop), (on) => ctx.setItems((x) => { if (on) x.loop = true; else delete x.loop; }, ''), { label: 'Loop' });
    const onEnd = select([{ value: 'stay', words: 'Stay on this slide' }, { value: 'next', words: 'Go to the next item in the plan' }], it.onEnd, (v) => ctx.setItems((x) => { x.onEnd = v; }, ''), { label: 'When it ends' });
    bind(() => { const x = now(it); sound.set(!x.muted); vol.set(x.volume ?? 100); loop.set(Boolean(x.loop)); onEnd.set(x.onEnd); });
    const full = (x) => x.x === 0 && x.y === 0 && x.w === STAGE_W && x.h === STAGE_H;
    const size = seg([{ value: 'frame', words: 'In a frame' }, { value: 'full', words: 'Fill the slide' }], full(it) ? 'full' : 'frame', (v) => ctx.setItems((x) => {
      Object.assign(x, v === 'full' ? { x: 0, y: 0, w: STAGE_W, h: STAGE_H } : { x: 400, y: 225, w: 1120, h: 630 });
    }, ''), { wide: true, label: 'Size' });
    bind(() => size.set(full(now(it)) ? 'full' : 'frame'));
    return [
      sec('', card, btn('Replace video…', { icon: 'swap', onclick: () => ctx.replaceVideo(now(it)) })),
      sec('Play part of it', h('div.sl-r4', {}, h('div.sl-field', {}, h('label', { text: 'Start' }), start), h('div.sl-field', {}, h('label', { text: 'End' }), end)), partNote),
      sec('When it plays',
        h('div.sl-setrow', {}, h('span', { text: 'Sound' }), sound, h('small', { text: 'Through the TV’s speakers' })),
        h('div.sl-sl', {}, icon('vol', 16), vol),
        h('div.sl-setrow', {}, h('span', { text: 'Loop' }), loop, h('small', { text: 'Start again at the end' })),
        lab('When it ends'), onEnd),
      sec('Size', size),
    ];
  }

  function scripturePanel(it) {
    const ver = select([{ value: 'KJV', words: 'King James Version (KJV)' }, { value: 'ESV', words: 'English Standard Version (ESV)' }], it.version, () => look(), { label: 'Version' });
    const ref = h('input', { type: 'text', value: it.ref, 'aria-label': 'Reference', placeholder: 'John 3:16', autocomplete: 'off' });
    focusers.ref = () => { ref.focus(); ref.select(); };
    const note = h('p.sl-note', { role: 'status' });
    const pv = h('div.sl-verse-pv');
    async function look() {
      const text = ref.value.trim();
      if (!text) { note.textContent = 'Type a verse, like John 3:16.'; return; }
      note.dataset.tone = '';
      note.textContent = 'Looking it up…';
      const out = await lookupPassage(ctx.api, text, ver.value);
      if (!out.ok) { note.textContent = out.error; note.dataset.tone = 'bad'; return; }
      note.textContent = '';
      ctx.refreshScripture(now(it), { ref: out.ref, version: out.version, label: out.label, pages: out.pages });
    }
    ref.addEventListener('change', look);
    ref.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); look(); } });
    bind(() => {
      const x = now(it);
      if (document.activeElement !== ref) ref.value = x.ref;
      ver.set(x.version);
      versesInto(pv, x.pages.join(' '));
    });
    const pages = h('p.sl-small');
    bind(() => { const n = now(it).pages.length; pages.textContent = n === 1 ? 'Fits on one page on the TV.' : `${n} pages on the TV: Next steps through them.`; });
    const parts = [sec('Passage', lab('Version'), ver, lab('Reference'), h('div.sl-r2', { style: { gridTemplateColumns: 'minmax(0,1fr) auto' } }, ref, btn('Look up', { onclick: () => look() })), note, pv, pages)];
    if (it.version === 'ESV') {
      parts.push(sec('', h('p.sl-esv', {}, `${ESV_NOTICE} ${ESV_NOTICE_LIMIT} `,
        h('a', { href: 'https://www.esv.org', target: '_blank', rel: 'noopener', text: 'esv.org' }), ' · ', h('a', { href: '/copyright/', target: '_blank', rel: 'noopener', text: 'Copyright' }))));
    }
    const colour = swatches(it.color || CHURCH.charcoal, (v) => ctx.setItems((x) => { x.color = v; }, ''), { label: 'Words colour' });
    bind(() => colour.set(now(it).color || CHURCH.charcoal));
    const fit = toggle(!it.size, (on) => ctx.setItems((x) => { if (on) delete x.size; else x.size = 64; }, ''), { label: 'Fit the words to the box' });
    bind(() => fit.set(!now(it).size));
    const look2 = sec('Look', lab('Words colour'), colour, h('div.sl-setrow', {}, h('span', { text: 'Fit the words to the box' }), fit, h('small', { text: 'The size that fills the box' })));
    if (it.size) {
      const sz = slider(it.size, { min: 16, max: 200, step: 1, unit: 'px', label: 'Size' }, (n, done) => ctx.setItems((x) => { x.size = n; }, done ? '' : 'vsize'));
      bind(() => { if (now(it).size) sz.set(now(it).size); });
      look2.append(lab('Size'), sz);
    }
    parts.push(look2);
    return parts;
  }

  function countdownPanel(it) {
    const mins = numField('', Math.floor(it.seconds / 60), () => setLen(), { min: 0, max: 60, label: 'Minutes', unit: 'min' });
    const secs = select(['0', '15', '30', '45'].map((v) => ({ value: v, words: `${v} s` })), String(it.seconds % 60), () => setLen(), { label: 'Seconds' });
    function setLen() {
      const m = Number(mins.input.value) || 0;
      const total = Math.min(SLIDE_COUNTDOWN_MAX_S, Math.max(SLIDE_COUNTDOWN_MIN_S, m * 60 + Number(secs.value)));
      ctx.setItems((x) => { x.seconds = total; }, '');
    }
    bind(() => { const x = now(it); mins.set(Math.floor(x.seconds / 60)); secs.set(String(x.seconds % 60)); });
    const picks = h('div.sl-r4', { style: { gridTemplateColumns: 'repeat(5, 1fr)' } }, ...[1, 2, 5, 10, 15].map((m) => btn(`${m} min`, { onclick: () => ctx.setItems((x) => { x.seconds = m * 60; }, '') })));
    const title = h('input', { type: 'text', maxlength: '60', placeholder: 'Starting in', 'aria-label': 'Title over the time' });
    title.addEventListener('input', () => ctx.setItems((x) => { const v = title.value.trim(); if (v) x.title = v; else delete x.title; }, 'title'));
    bind(() => { if (document.activeElement !== title) title.value = now(it).title || ''; });
    return [
      sec('Length', picks, h('div.sl-r4', {}, mins, secs), h('p.sl-small', { text: 'It starts when the slide goes up and holds at 0:00.' })),
      sec('Title', title),
      ...facePanel(it),
    ];
  }

  function facePanel(it) {
    const colour = swatches(it.color || CHURCH.charcoal, (v) => ctx.setItems((x) => { x.color = v; }, ''), { label: 'Colour' });
    bind(() => colour.set(now(it).color || CHURCH.charcoal));
    const fonts = !it.font || FONTS.includes(it.font) ? FONTS : [it.font, ...FONTS];
    const font = select(fonts.map((f) => ({ value: f, words: FONT_WORDS[f] || f })), it.font || 'Jost', (v) => ctx.setItems((x) => { if (v === 'Jost') delete x.font; else x.font = v; }, ''), { label: 'Font' });
    bind(() => font.set(now(it).font || 'Jost'));
    return [sec('Look', lab('Colour'), colour, lab('Font'), font)];
  }

  function positionPanel(it) {
    const f = (k, p) => {
      const nf = numField(p, Math.round(it[k]), (n) => ctx.setItems((x) => { x[k] = Math.round(n); }, ''), { min: k === 'w' || k === 'h' ? 4 : -5760, max: 5760, label: { x: 'Across (X)', y: 'Down (Y)', w: 'Width', h: 'Height' }[k] });
      bind(() => nf.set(Math.round(now(it)[k])));
      return nf;
    };
    const turn = numField('Turn', it.rotate || 0, (n) => ctx.setItems((x) => { const r = Math.max(-360, Math.min(360, n)); if (r) x.rotate = r; else delete x.rotate; }, ''), { min: -360, max: 360, unit: '°', label: 'Turn (degrees)' });
    turn.querySelector('span').style.left = '10px';
    turn.input.style.paddingLeft = '46px';
    bind(() => turn.set(now(it).rotate || 0));
    const keep = toggle(Boolean(ctx.keepShape[it.kind]), (on) => { ctx.keepShape[it.kind] = on; }, { label: 'Keep the shape when resizing', words: false });
    const s = sec('Position and size',
      h('div.sl-r4', {}, f('x', 'X'), f('y', 'Y'), f('w', 'W'), f('h', 'H')),
      turn,
      h('div.sl-rowsb', {}, h('span.sl-small', {}, icon('lock', 16), ' Keep the shape when resizing'), keep));
    s.querySelector('.sl-rowsb .sl-small').style.display = 'flex';
    s.querySelector('.sl-rowsb .sl-small').style.alignItems = 'center';
    s.querySelector('.sl-rowsb .sl-small').style.gap = '6px';
    const lineUp = sec('Line up', h('div.sl-r4', {},
      btn('Centre across', { icon: 'centreh', onclick: () => ctx.lineUp('center') }),
      btn('Centre up/down', { icon: 'centrev', onclick: () => ctx.lineUp('middle') })));
    const wrap = h('div', {}, s, lineUp);
    return wrap;
  }

  return {
    render,
    update,
    /** Put the focus in a field ('ref': Scripture's reference). */
    focus(which) { render(); if (focusers[which]) focusers[which](); },
    words: itemWords,
  };
}
