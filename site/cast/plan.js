// Cast's plan (KVBC Awana 12, owner 2026-11-29: the line-up becomes the evening's plan, "a
// plan with sections", every slide its own item; "clean and intuitive and not buggy"). ONE
// copy for the phone page and the lobby computer's desk, made by controls.js:
//
// - The plan is the room's (the Worker keeps it: PUT /v1/cast/plan with the rev it was read
//   at; a 409 hands back the plan as it is and the change is made again on it, once). It
//   rides the state already read every 2 s, so the phone and the desk see each other's edits
//   with no request of their own. An edit shows AT ONCE (the page draws its own new plan
//   while the request is on its way; the 2 s read never draws an older plan over it), and a
//   refused edit puts the Worker's plan back.
// - Super simple (owner 2026-12-01, "make it super simple, but if someone wanted to explore and
//   go into the weeds they could"): "Coming up" is a plain numbered list (the desk: each row's
//   picture too), the one on the TV highlighted, a quiet "Next" on the one after, the ones
//   already shown dimmed; a click (a tap) on a row puts it up. Sections show only once there
//   are two, as quiet headers. Next (the big button, N, a clicker's → at a deck's end) goes
//   through EVERY section in order, folded ones too (POST /v1/cast/plan/show {next: true}).
// - Edit (#plan-edit, then Done) shows the rest: × on each row; the desk (rich): drag a row
//   by its handle within and across sections, drag a section by its handle, Alt+↑/↓ moves a
//   focused row, a section's title renames on a double-click, its menu has Rename, Add section
//   below, Fold / Open and Delete section (its entries move to the section before it, asked
//   first), "Add a section" and the list's menu (fold all, open all); the phone: move up /
//   move down (across a section's edge) instead of dragging, the fold chevron.
// - Slides (a PDF) keep the line-up's range tools (owner 2026-11-29): Split these slides (a
//   small number field, never a browser prompt) and Show slides (a strip of the entry's own
//   slides drawn by the preview's pdf.js; a click puts the entry up AT that slide).
// - "Add to the plan" goes into the LAST section, or (the phone) the one picked in a small menu
//   when the plan has more than one (chooseSection); the desk's Add always the end (addToEnd).
// - presentDeck (the slide editor's Present, through window.castDesk on the desk): a section
//   titled with the deck's title, one `slide` entry per visible slide, at the end of the plan
//   (or in place of the section that already holds that deck: asked first), then its first
//   slide goes up.
// No timer of its own and no request but an edit or a show (worker/src/routes.md 10.18).

import * as R from './shared/classroomRemote.js';
import {
  deckSection, deleteSectionWords, lineupEntryFrom, planAdd, planAddSection, planDeleteSection, planFind, planFold, planMove,
  planMoveSection, planMoveTo, planPresentDeck, planRemove, planRename, planSplit, planView, rangeWords, splitPoint, entryWords,
  planReadIsOlder,
} from './logic.js';
import { fillSlideStrip, openPdfData } from './preview.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS = {
  up: 'M5 12.5l5-5 5 5', down: 'M5 7.5l5 5 5-5', remove: 'M5.5 5.5l9 9M14.5 5.5l-9 9',
  slides: 'M2.5 6h15v8h-15zM7.5 6v8M12.5 6v8', split: 'M10 3v14M6.5 7.5L4 10l2.5 2.5M13.5 7.5L16 10l-2.5 2.5',
  chevron: 'M7.5 5l5 5-5 5', more: 'M4.5 10h.01M10 10h.01M15.5 10h.01', plus: 'M10 4.5v11M4.5 10h11',
  play: 'M7 5.5v9l7-4.5z',
};
const TAGS = { on: 'On the TV', last: 'Shown last', next: 'Next' };

function icon(name, cls = 'pl-ic') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', cls);
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

/** Six dots: the handle a row or a section is dragged by. */
function grip(kind, label) {
  const g = document.createElement('span');
  g.className = `pl-grip pl-grip--${kind}`;
  g.dataset.drag = kind;
  g.title = label;
  g.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 10 16');
  svg.setAttribute('focusable', 'false');
  for (const [x, y] of [[3, 3], [7, 3], [3, 8], [7, 8], [3, 13], [7, 13]]) {
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('cx', String(x));
    c.setAttribute('cy', String(y));
    c.setAttribute('r', '1.2');
    svg.append(c);
  }
  g.append(svg);
  return g;
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/**
 * @param {{
 *   $: (id: string) => any, setText: (el: any, text: string) => void, conn: any, verb: string,
 *   request: (path: string, opts?: any) => Promise<{ ok: boolean, status: number, body: any }>,
 *   getState: () => any, touch: () => void, poll: () => void, render: () => void,
 *   fetchPdf: (id: string) => Promise<ArrayBuffer | null>, errorWords: (status: number, body: any) => string,
 * }} ctx
 */
export function createPlan(ctx) {
  const { $, setText, conn, request, getState, touch, poll, errorWords } = ctx;
  const VERB = ctx.verb;
  const rich = conn.planRich === true;
  let key = ''; // what the drawn plan shows
  let busy = 0; // edits on their way: the 2 s read never draws an older plan over them
  /** The row whose Split field is open: { id, el } (the field is kept across redraws). */
  let luSplit = null;
  /** The slides row that is open: { id, key, el, fill } (one at a time). */
  let luOpen = null;
  /** The deck the open row's strip is drawn from: { file, promise, pages } (one kept). */
  let luDoc = null;
  /** The section whose title is being renamed: { id, el, picked: its words were selected once }. */
  let renaming = null;
  /** A drag in progress (the desk). */
  let drag = null;
  /** The open popover (a menu or a question): { el, done }. */
  let pop = null;
  /** Edit (owner 2026-12-01): the list's tools show only while it is on. */
  let editing = false;

  const note = () => $('plan-note');
  /** How long a plan note that went well stays (12.1: never left to contradict what is up). */
  const NOTE_MS = Number(globalThis.castPlanTuning && globalThis.castPlanTuning.noteMs) || 6000;
  let noteTimer = 0;
  /** Next reveals the next part of the slide up (12.1), not the plan's next entry. */
  let stepping = false;
  function say(words, bad = false) {
    const n = note();
    if (!n) return;
    clearTimeout(noteTimer);
    n.classList.toggle('bad', bad);
    setText(n, words);
    // A note that went well goes after a few seconds; any note goes with the next show (show()).
    if (words && !bad) noteTimer = setTimeout(() => { if (n.textContent === words) setText(n, ''); }, NOTE_MS);
  }

  function plan() {
    const s = getState();
    return s ? s.plan : R.sanitizePlan(null);
  }

  /**
   * The plan from a state read: the Worker's, unless an edit of this page is on its way, or the
   * read is older than what is drawn (sent before an edit, answered after it).
   * @param {any} answer @param {any} before
   */
  function fromRead(answer, before) {
    if (planReadIsOlder(answer, before)) return before;
    return busy && before ? before : R.sanitizePlan(answer);
  }

  /* ── Drawing ── */

  function render() {
    const s = getState();
    if (!s || !$('plan-list') || drag) return;
    const view = planView(s.plan, s.stage);
    if (luSplit && planFind(s.plan.sections, luSplit.id)[0] < 0) luSplit = null;
    if (luOpen && planFind(s.plan.sections, luOpen.id)[0] < 0) closeSlides();
    if (renaming && !s.plan.sections.some((x) => x.id === renaming.id)) renaming = null;
    const k = JSON.stringify([view, editing, luSplit && luSplit.id, luOpen && luOpen.id, renaming && renaming.id]);
    if (k === key) return;
    key = k;
    // Keep the focus where it was (a redraw replaces the rows).
    const active = /** @type {any} */ (document.activeElement);
    const keep = active && $('plan-list').contains(active) ? { act: active.dataset && active.dataset.act, id: active.dataset && (active.dataset.id || active.dataset.sec), row: active.classList && active.classList.contains('pl-row') ? active.dataset.id : '' } : null;
    // Sections show only once there are two or more (owner 2026-12-01: the list shows flat;
    // sections are quiet headers once they exist; Edit has their tools).
    const heads = view.sections.length > 1;
    $('plan-list').replaceChildren(...view.sections.map((sec) => sectionEl(sec, heads)));
    if (keep) {
      const back = keep.row ? $('plan-list').querySelector(`.pl-row[data-id="${keep.row}"]`)
        : keep.act ? $('plan-list').querySelector(`[data-act="${keep.act}"][data-id="${keep.id}"], [data-act="${keep.act}"][data-sec="${keep.id}"]`) : null;
      if (back) back.focus({ preventScroll: true });
    }
    if (renaming && renaming.el) {
      renaming.el.focus();
      // The old name is selected once, in the same step as the focus. Until 2026-12-23 it was
      // selected a frame later: on a busy computer that caught letters already typed, and the
      // next key wiped them, so a name was saved without its first letters.
      if (!renaming.picked) { renaming.picked = true; renaming.el.select(); }
    }
    // An empty plan of one section says so in a line (sections of their own show themselves).
    const bare = view.count === 0 && view.sections.length === 1;
    $('plan-empty').hidden = !bare;
    $('plan-list').hidden = bare;
    if ($('plan-count')) setText($('plan-count'), view.count ? (rich ? `${view.countWords} · drag to move` : view.countWords) : '');
    setText($('plan-next-words'), view.nextWords);
    setText($('plan-next-sub'), view.nextSub);
    stepping = Boolean(view.step);
    $('plan-next').disabled = !view.next && !view.step;
    $('plan-next').title = view.next || view.step ? `${view.nextTitle}${rich ? ' (N)' : ''}` : view.nextTitle;
    if ($('plan-next-box')) $('plan-next-box').hidden = view.count === 0;
    if ($('plan-prev')) { const rows = view.sections.flatMap((x) => x.rows); $('plan-prev').disabled = rows.findIndex((r) => r.state === 'on' || r.state === 'last') <= 0; }
  }

  /** Draw again now (something opened or closed here; nothing changed at the Worker). */
  function redraw() {
    key = '';
    render();
  }

  /** Edit (owner 2026-12-01): drag, ×, sections, and the slides' own tools; Done puts them away. @param {boolean} [on] */
  function setEditing(on = !editing) {
    editing = on;
    if (!on) { luSplit = null; closeSlides(); renaming = null; }
    if ($('plan')) $('plan').dataset.edit = String(on);
    const b = $('plan-edit');
    if (b) {
      b.setAttribute('aria-pressed', String(on));
      b.textContent = on ? 'Done' : 'Edit';
      b.classList.toggle('primary', on);
    }
    redraw();
  }

  /** A section: its rows, under a quiet header once there are sections (`heads`); in Edit its tools. */
  function sectionEl(sec, heads) {
    const box = el('section', 'pl-sec');
    box.dataset.id = sec.id;
    box.dataset.folded = String(sec.folded);
    box.setAttribute('aria-label', `${sec.title}, ${sec.countWords}`);
    if (heads) {
      const head = el('div', 'pl-head');
      if (editing && rich) head.append(grip('section', `Drag to move the section ${sec.title}`));
      if (editing) {
        const fold = el('button', 'pl-fold');
        fold.type = 'button';
        fold.dataset.act = 'fold';
        fold.dataset.sec = sec.id;
        fold.setAttribute('aria-expanded', String(!sec.folded));
        fold.setAttribute('aria-label', `${sec.folded ? 'Open' : 'Fold'} ${sec.title}`);
        fold.title = sec.folded ? 'Open this section' : 'Fold this section (Next still goes through it)';
        fold.append(icon('chevron', 'pl-ic pl-chev'));
        head.append(fold);
      }
      if (renaming && renaming.id === sec.id) head.append(renameField(sec));
      else {
        const t = el('span', 'pl-sec-title', sec.title);
        t.dataset.sec = sec.id;
        if (rich && editing) t.title = 'Double-click to rename';
        head.append(t);
      }
      if (editing || sec.folded) head.append(el('span', 'pl-sec-count', sec.folded && !editing ? `${sec.countWords}, folded` : sec.countWords));
      if (sec.folded && sec.holds) {
        const tag = el('span', 'pl-tag pl-sec-tag', TAGS[sec.holds]);
        tag.dataset.state = sec.holds;
        head.append(tag);
      }
      if (editing) head.append(el('span', 'pl-sec-min', sec.minutes));
      if (editing && rich) {
        const more = el('button', 'pl-icon pl-sec-more');
        more.type = 'button';
        more.dataset.act = 'sec-menu';
        more.dataset.sec = sec.id;
        more.setAttribute('aria-haspopup', 'menu');
        more.setAttribute('aria-label', `More for the section ${sec.title}`);
        more.title = 'Rename, add a section, fold, delete';
        more.append(icon('more'));
        head.append(more);
      }
      box.append(head);
    }
    if (!sec.folded || !heads) {
      const list = el('ol', 'pl-rows');
      list.setAttribute('aria-label', sec.title);
      if (!sec.rows.length && editing && heads) {
        const empty = el('li', 'pl-empty-sec', rich ? 'Nothing here yet. Drag things in.' : 'Nothing in this section yet.');
        empty.dataset.sec = sec.id;
        list.append(empty);
      }
      for (const row of sec.rows) list.append(rowEl(row));
      box.append(list);
    }
    return box;
  }

  function button(act, row, label, iconName, cls = '') {
    const b = el('button', `${iconName ? 'quiet pl-icon' : 'quiet pl-show'} ${cls}`.trim());
    b.type = 'button';
    b.dataset.act = act;
    b.dataset.id = row.id;
    b.setAttribute('aria-label', `${label}: ${row.title}`);
    if (iconName) { b.append(icon(iconName)); b.title = label; } else b.textContent = label;
    return b;
  }

  /** A row: its number, its picture (the desk), its title, "On the TV" / "Next". A click puts
      it up (the whole row is one button); in Edit: drag (the desk) or up / down (the phone), ×. */
  function rowEl(row) {
    const li = el('li', 'pl-row');
    li.dataset.id = row.id;
    li.dataset.state = row.state;
    li.dataset.kind = row.itemKind;
    if (editing && rich) {
      li.tabIndex = 0;
      li.setAttribute('aria-label', `${row.n}. ${row.kind}: ${row.title}${row.state && TAGS[row.state] ? `, ${TAGS[row.state]}` : ''}. Alt+arrows move it.`);
      li.append(grip('row', 'Drag to move'));
    }
    li.append(el('span', 'pl-n', String(row.n)));
    if (rich) {
      const thumb = el('span', 'pl-thumb');
      thumb.dataset.kind = row.itemKind;
      const entry = entryOf(row.id);
      const drawn = entry && typeof conn.planThumb === 'function' ? conn.planThumb(entry) : null;
      if (drawn) thumb.append(drawn);
      li.append(thumb);
    }
    const words = el('div', 'pl-words');
    words.append(el('span', 'pl-kind', row.kind), el('b', 'pl-title', row.title));
    li.append(words);
    if (TAGS[row.state] && !editing) li.append(el('span', 'pl-tag', TAGS[row.state]));
    if (!editing) {
      // The whole row is the one button: Show now.
      const go = el('button', 'pl-go');
      go.type = 'button';
      go.dataset.act = 'show';
      go.dataset.id = row.id;
      go.setAttribute('aria-label', `Show now: ${row.title}${TAGS[row.state] ? ` (${TAGS[row.state]})` : ''}`);
      go.title = `${VERB} to show it now`;
      li.append(go);
      li.classList.add('is-go');
      return li;
    }
    const acts = el('div', 'pl-acts');
    if (row.slides) {
      acts.classList.add('pl-acts--slides');
      const open = Boolean(luOpen && luOpen.id === row.id);
      const toggle = button('slides', row, open ? 'Hide slides' : 'Show slides', 'slides');
      toggle.setAttribute('aria-expanded', String(open));
      const split = button('split', row, 'Split these slides', 'split');
      split.setAttribute('aria-expanded', String(Boolean(luSplit && luSplit.id === row.id)));
      acts.append(toggle, split);
    }
    if (!rich) {
      const up = button('up', row, 'Move up', 'up');
      up.disabled = row.first;
      const down = button('down', row, 'Move down', 'down');
      down.disabled = row.last;
      acts.append(up, down);
    }
    acts.append(button('remove', row, 'Remove', 'remove'));
    li.append(acts);
    const entry = entryOf(row.id);
    if (entry && luSplit && luSplit.id === row.id) li.append(splitField(entry));
    if (entry && luOpen && luOpen.id === row.id) li.append(slideStrip(entry));
    li.classList.toggle('has-extra', Boolean(li.querySelector('.pl-extra')));
    return li;
  }

  function renameField(sec) {
    if (renaming.el && renaming.el.dataset.sec === sec.id) return renaming.el;
    const input = el('input', 'pl-rename');
    input.type = 'text';
    input.maxLength = R.CAST_PLAN_TITLE_MAX;
    input.value = sec.title;
    input.dataset.sec = sec.id;
    input.setAttribute('aria-label', 'Section name');
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      const title = input.value;
      renaming = null;
      if (save && title.trim() && title.trim() !== sec.title) edit((sections) => planRename(sections, sec.id, title, R), `Renamed to ${R.oneLine(title, R.CAST_PLAN_TITLE_MAX)}.`);
      else redraw();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    });
    // Clicking away saves; a redraw that only moved the field (it is put back and focused in
    // the same task) does not.
    input.addEventListener('blur', () => setTimeout(() => { if (input.isConnected && document.activeElement !== input) finish(true); }, 0));
    renaming.el = input;
    return input;
  }

  /** The entry with this id, as last read. @param {string} id */
  function entryOf(id) {
    const [si, ei] = planFind(plan().sections, id);
    return si >= 0 ? plan().sections[si].entries[ei] : null;
  }

  /* ── Slides rows: Split, and the strip (owner 2026-11-29) ── */

  function deckDoc(file) {
    if (luDoc && luDoc.file === file) return luDoc.promise;
    if (luDoc) luDoc.promise.then((d) => { if (d) d.destroy(); });
    const doc = { file, pages: 0, promise: ctx.fetchPdf(file).then((data) => (data ? openPdfData(data) : null)).catch(() => null) };
    doc.promise.then((d) => { if (d) doc.pages = d.numPages; });
    luDoc = doc;
    return doc.promise;
  }

  /** The deck's slide count when this page has opened it, else 0 (unknown). @param {string} file */
  function deckPages(file) {
    return luDoc && luDoc.file === file ? luDoc.pages : 0;
  }

  function closeSlides() {
    if (luOpen && luOpen.fill) luOpen.fill.stop();
    luOpen = null;
  }

  /** A slides entry's range as a key: a field or strip made for another range is made again. */
  function rangeKey(entry) {
    return `${entry.id}:${entry.item.file}:${entry.item.from || ''}-${entry.item.to || ''}`;
  }

  function splitField(entry) {
    // (data-range, not data-key: the desk draws a key hint for anything with data-key.)
    if (luSplit.el && luSplit.el.dataset.range === rangeKey(entry)) return luSplit.el;
    const item = entry.item;
    const pages = deckPages(item.file);
    const lo = item.from || 1;
    const end = item.to || pages;
    const form = el('form', 'pl-extra pl-split');
    form.dataset.range = rangeKey(entry);
    form.noValidate = true;
    const label = el('label', 'pl-split-label', 'Split after slide');
    label.htmlFor = `pl-split-n-${entry.id}`;
    const input = el('input', 'pl-split-n');
    input.id = `pl-split-n-${entry.id}`;
    input.type = 'number';
    input.inputMode = 'numeric';
    input.min = String(lo);
    if (end) input.max = String(end - 1);
    input.value = String(end && end - lo >= 2 ? Math.floor((lo + end - 1) / 2) : lo);
    input.setAttribute('aria-describedby', `pl-split-help-${entry.id}`);
    const ok = el('button', 'primary pl-split-ok', 'OK');
    ok.type = 'submit';
    const cancel = el('button', 'quiet pl-split-cancel', 'Cancel');
    cancel.type = 'button';
    cancel.dataset.act = 'split-cancel';
    cancel.dataset.id = entry.id;
    const help = el('p', 'pl-split-help');
    help.id = `pl-split-help-${entry.id}`;
    const range = end || item.from ? rangeWords({ from: lo, to: end || undefined }) : '';
    help.textContent = range ? `${range.charAt(0).toUpperCase()}${range.slice(1)} become two parts in the plan, side by side.` : 'The deck becomes two parts in the plan, side by side.';
    form.append(label, input, ok, cancel, help);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const now = entryOf(entry.id);
      if (!now) return;
      const point = splitPoint(now.item, input.value, deckPages(now.item.file));
      if (!point.ok) { say(point.error, true); input.focus(); return; }
      luSplit = null;
      edit((sections) => planSplit(sections, entry.id, point.n, R, deckPages(now.item.file)), `Split after slide ${point.n}.`).then(redraw);
    });
    luSplit.el = form;
    return form;
  }

  function slideStrip(entry) {
    const k = rangeKey(entry);
    if (luOpen.el && luOpen.key === k) return luOpen.el;
    if (luOpen.fill) luOpen.fill.stop();
    const box = el('div', 'pl-extra pl-slides');
    const strip = el('div', 'strip pl-strip');
    strip.setAttribute('role', 'group');
    strip.setAttribute('aria-label', `The slides of ${entryWords(entry.item).title}`);
    const words = el('p', 'pl-slides-note', 'Drawing the slides…');
    box.append(strip, words);
    const open = { id: entry.id, key: k, el: box, fill: null };
    luOpen = open;
    deckDoc(entry.item.file).then((doc) => {
      if (luOpen !== open) return;
      if (!doc) { words.textContent = 'The slides could not be drawn here. Show now still works.'; return; }
      const { first, last } = R.slideBounds(entry.item, doc.numPages);
      words.textContent = `${VERB} a slide to put it on the TV.`;
      open.fill = fillSlideStrip(strip, {
        doc, first, last, thumbPx: 96,
        label: (n) => `Put slide ${n} on the TV`,
        onPick: (n) => show({ id: entry.id, page: n }, `Slide ${n} is going up`),
      });
    });
    return box;
  }

  /* ── Edits and shows ── */

  /**
   * One change to the plan: `change(sections)` makes the new sections from the ones the
   * Worker holds ({ ok, sections } or { ok: false, error }). Drawn at once, then sent with the
   * rev it was read at; a 409 (someone else changed it) makes the same change again, once, on
   * the plan the Worker sent back.
   * @param {(sections: any[]) => any} change @param {string} said
   */
  async function edit(change, said) {
    touch();
    const s = getState();
    let current = s ? s.plan : R.sanitizePlan(null);
    busy += 1;
    try {
      for (let tries = 0; tries < 2; tries += 1) {
        const out = change(current.sections);
        if (!out || !out.ok) { say((out && out.error) || 'That cannot be done.', true); redraw(); return false; }
        if (getState()) { getState().plan = { ...current, sections: out.sections }; render(); }
        const r = await request('/v1/cast/plan', { method: 'PUT', body: { baseRev: current.rev, sections: out.sections } });
        if (r.status === 401) return false;
        if (r.ok && r.body) {
          if (getState()) getState().plan = R.sanitizePlan(r.body.plan);
          say(said);
          ctx.render();
          if (typeof conn.onPlanEdit === 'function') conn.onPlanEdit();
          return true;
        }
        if (r.status === 409 && r.body && r.body.plan) { current = R.sanitizePlan(r.body.plan); if (getState()) getState().plan = current; continue; }
        if (getState()) getState().plan = current;
        say(errorWords(r.status, r.body), true);
        redraw();
        return false;
      }
      say('The plan keeps changing somewhere else. Try again.', true);
      redraw();
      return false;
    } finally {
      busy -= 1;
    }
  }

  /**
   * @param {any} body @param {string} said
   * @param {{ keepNote?: boolean }} [o] keepNote: the plan's note is about THIS show (Present)
   */
  async function show(body, said, o = {}) {
    touch();
    // What the plan's note said ("<deck> is in the plan. The first slide is going up.") is
    // over once something else goes up: it never stays to contradict the TV (12.1).
    if (!o.keepNote) say('');
    setText($('press-note'), 'Sending…');
    const r = await request('/v1/cast/plan/show', { method: 'POST', body });
    if (r.status === 401) return r;
    if (getState() && r.body && r.body.plan && !busy) getState().plan = R.sanitizePlan(r.body.plan);
    if (r.ok && r.body) setText($('press-note'), r.body.screenOnline === false ? `${said}. The TV will show it when it answers.` : said);
    else setText($('press-note'), errorWords(r.status, r.body));
    poll();
    return r;
  }

  /**
   * Which section an add goes into: the plan's only one at once; otherwise a small menu by
   * the button that asked (the LAST section first, so Enter takes it). null = cancelled.
   * @param {Element | null} anchor
   * @returns {Promise<string | null>}
   */
  function chooseSection(anchor) {
    const sections = plan().sections;
    // The desk's Add: always the end of the list (owner 2026-12-01); Edit moves it from there.
    if (sections.length <= 1 || conn.addToEnd) return Promise.resolve(sections.length ? sections[sections.length - 1].id : null);
    const items = [...sections].reverse().map((s, i) => ({ label: s.title, hint: i === 0 ? 'last' : '', value: s.id }));
    return openPop(anchor, { title: 'Add to which section?', items });
  }

  /** An item press (what Show would send) added to the plan instead. @param {any} out @param {string} [title] @param {Element | null} [anchor] @param {string | null} [sectionId] */
  async function add(out, title, anchor = null, sectionId = undefined) {
    const made = lineupEntryFrom(out, R);
    if (!made.ok) { say(made.error, true); return false; }
    const target = sectionId !== undefined ? sectionId : await chooseSection(anchor);
    if (target === null) return false;
    const words = title || made.entry.item.title || 'It';
    const sec = plan().sections.find((s) => s.id === target);
    const where = sec && plan().sections.length > 1 ? ` (${sec.title})` : '';
    return edit((sections) => planAdd(sections, made.entry, R, target || undefined), `Added to the plan${where}: ${words}. Nothing went on the TV.`);
  }

  /* ── Clicks and keys ── */

  function onClick(e) {
    const t = /** @type {any} */ (e.target);
    const b = t.closest('[data-act]');
    if (!b || b.disabled) return;
    const id = b.dataset.id;
    const sec = b.dataset.sec;
    const sections = plan().sections;
    switch (b.dataset.act) {
      case 'show': show({ id }, 'Going up from the plan'); break;
      case 'up': edit((s) => ({ ok: true, sections: planMove(s, id, -1) }), 'Moved up.'); break;
      case 'down': edit((s) => ({ ok: true, sections: planMove(s, id, 1) }), 'Moved down.'); break;
      case 'remove': edit((s) => ({ ok: true, sections: planRemove(s, id) }), 'Removed from the plan.'); break;
      case 'fold': {
        const folded = !(sections.find((x) => x.id === sec) || {}).folded;
        edit((s) => ({ ok: true, sections: planFold(s, sec, folded) }), folded ? 'Folded. Next still goes through it.' : 'Opened.');
        break;
      }
      case 'sec-menu': sectionMenu(b, sec); break;
      case 'add-section': addSection(null, b); break;
      case 'slides': touch(); if (luOpen && luOpen.id === id) closeSlides(); else { closeSlides(); luOpen = { id, key: '', el: null, fill: null }; } redraw(); break;
      case 'split':
        touch();
        luSplit = luSplit && luSplit.id === id ? null : { id, el: null };
        redraw();
        if (luSplit && luSplit.el) luSplit.el.querySelector('input').focus();
        break;
      case 'split-cancel': luSplit = null; redraw(); break;
      default:
    }
  }

  function onDblClick(e) {
    const t = /** @type {any} */ (e.target).closest('.pl-sec-title');
    if (!t || !rich || !editing) return;
    startRename(t.dataset.sec);
  }

  function startRename(id) {
    touch();
    renaming = { id, el: null };
    redraw();
  }

  function addSection(afterId, anchor) {
    edit((s) => planAddSection(s, afterId, 'New section', R), 'Section added. Double-click its name to rename it.').then((ok) => {
      if (!ok) return;
      // The new section's name, ready to type over.
      const sections = plan().sections;
      const at = afterId ? sections.findIndex((x) => x.id === afterId) + 1 : sections.length - 1;
      if (sections[at] && rich) startRename(sections[at].id);
      else if (anchor && anchor.focus) anchor.focus();
    });
  }

  async function sectionMenu(anchor, id) {
    const sections = plan().sections;
    const s = sections.find((x) => x.id === id);
    if (!s) return;
    const choice = await openPop(anchor, {
      items: [
        { label: 'Rename', value: 'rename' },
        { label: 'Add section below', value: 'add' },
        { label: s.folded ? 'Open this section' : 'Fold this section', value: 'fold' },
        { label: 'Delete section', value: 'delete', danger: true, disabled: sections.length <= 1 },
      ],
      menu: true,
    });
    if (choice === 'rename') startRename(id);
    else if (choice === 'add') addSection(id, anchor);
    else if (choice === 'fold') edit((x) => ({ ok: true, sections: planFold(x, id, !s.folded) }), s.folded ? 'Opened.' : 'Folded. Next still goes through it.');
    else if (choice === 'delete') {
      const sure = s.entries.length ? await openPop(anchor, { title: deleteSectionWords(sections, id), items: [{ label: 'Delete section', value: 'yes', danger: true }, { label: 'Cancel', value: null }], focus: 1 }) : 'yes';
      if (sure === 'yes') edit((x) => planDeleteSection(x, id), `Deleted the section ${s.title}.`);
    }
  }

  async function planMenu(anchor) {
    const choice = await openPop(anchor, {
      items: [{ label: 'Add section', value: 'add' }, { label: 'Fold every section', value: 'fold' }, { label: 'Open every section', value: 'open' }],
      menu: true,
    });
    if (choice === 'add') addSection(null, anchor);
    else if (choice === 'fold' || choice === 'open') {
      const folded = choice === 'fold';
      edit((s) => ({ ok: true, sections: s.reduce((acc, x) => planFold(acc, x.id, folded), s) }), folded ? 'Every section folded. Next still goes through them.' : 'Every section open.');
    }
  }

  function onKey(e) {
    if (!rich || !editing || !e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    const row = /** @type {any} */ (e.target).closest && /** @type {any} */ (e.target).closest('.pl-row');
    if (!row) return;
    e.preventDefault();
    const dir = e.key === 'ArrowUp' ? -1 : 1;
    edit((s) => ({ ok: true, sections: planMove(s, row.dataset.id, dir) }), dir < 0 ? 'Moved up.' : 'Moved down.');
  }

  /* ── The popover: a small menu, a section picker, or a question ── */

  /**
   * @param {Element | null} anchor
   * @param {{ title?: string, items: { label: string, value: any, hint?: string, danger?: boolean, disabled?: boolean }[], menu?: boolean, focus?: number }} o
   * @returns {Promise<any>} the item's value, or null when it was closed
   */
  function openPop(anchor, o) {
    closePop(null);
    return new Promise((resolve) => {
      const box = el('div', 'pl-pop');
      box.setAttribute('role', o.menu ? 'menu' : 'dialog');
      if (o.title) {
        const h = el('p', 'pl-pop-title', o.title);
        h.id = 'pl-pop-title';
        box.append(h);
        box.setAttribute('aria-labelledby', h.id);
      }
      const buttons = o.items.map((it) => {
        const b = el('button', `pl-pop-item${it.danger ? ' is-danger' : ''}`);
        b.type = 'button';
        if (o.menu) b.setAttribute('role', 'menuitem');
        b.disabled = it.disabled === true;
        b.append(el('span', '', it.label));
        if (it.hint) b.append(el('small', '', it.hint));
        b.addEventListener('click', () => closePop(it.value));
        return b;
      });
      box.append(...buttons);
      box.addEventListener('keydown', (e) => {
        const list = buttons.filter((x) => !x.disabled);
        const at = list.indexOf(/** @type {any} */ (document.activeElement));
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePop(null); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); list[(at + 1) % list.length].focus(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); list[(at - 1 + list.length) % list.length].focus(); }
        else if (e.key === 'Tab') { e.preventDefault(); list[(at + (e.shiftKey ? -1 : 1) + list.length) % list.length].focus(); }
      });
      document.body.append(box);
      place(box, anchor);
      pop = { el: box, done: resolve, anchor };
      const first = buttons.filter((x) => !x.disabled)[o.focus || 0];
      if (first) first.focus();
    });
  }

  /** Put the popover beside its anchor, inside the window. */
  function place(box, anchor) {
    const r = anchor && anchor.isConnected ? anchor.getBoundingClientRect() : { left: innerWidth / 2 - 120, right: innerWidth / 2 + 120, top: innerHeight / 3, bottom: innerHeight / 3 };
    const w = box.offsetWidth;
    const h = box.offsetHeight;
    let left = Math.min(Math.max(8, r.right - w), innerWidth - w - 8);
    let top = r.bottom + 6;
    if (top + h > innerHeight - 8) top = Math.max(8, r.top - h - 6);
    if (left < 8) left = 8;
    box.style.left = `${Math.round(left)}px`;
    box.style.top = `${Math.round(top)}px`;
  }

  function closePop(value) {
    if (!pop) return false;
    const { el: box, done, anchor } = pop;
    pop = null;
    box.remove();
    done(value);
    if (anchor && anchor.isConnected && anchor.focus && (value === null || value === undefined)) anchor.focus({ preventScroll: true });
    return true;
  }

  /* ── Dragging (the desk): pointer events, a ghost and a drop line ── */

  function onPointerDown(e) {
    if (!rich || e.button !== 0) return;
    const g = /** @type {any} */ (e.target).closest('[data-drag]');
    if (!g) return;
    const kind = g.dataset.drag;
    const item = kind === 'row' ? g.closest('.pl-row') : g.closest('.pl-sec');
    if (!item) return;
    e.preventDefault();
    drag = { kind, id: item.dataset.id, el: item, x: e.clientX, y: e.clientY, started: false, ghost: null, line: null, drop: null, pointer: e.pointerId };
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', cancelDrag);
  }

  function startDrag() {
    drag.started = true;
    const r = drag.el.getBoundingClientRect();
    drag.dx = drag.x - r.left;
    drag.dy = drag.y - r.top;
    const ghost = drag.el.cloneNode(true);
    ghost.classList.add('pl-ghost');
    ghost.removeAttribute('tabindex');
    ghost.style.width = `${r.width}px`;
    if (drag.kind === 'section') ghost.style.maxHeight = '64px';
    document.body.append(ghost);
    drag.ghost = ghost;
    drag.line = el('div', 'pl-drop');
    drag.el.classList.add('is-dragging');
    $('plan-list').classList.add('is-dragging');
    document.body.classList.add('pl-dragging');
  }

  function onPointerMove(e) {
    if (!drag) return;
    if (!drag.started) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
      startDrag();
    }
    drag.ghost.style.transform = `translate(${Math.round(e.clientX - drag.dx)}px, ${Math.round(e.clientY - drag.dy)}px)`;
    drag.drop = drag.kind === 'row' ? rowDrop(e.clientX, e.clientY) : sectionDrop(e.clientY);
    autoScroll(e.clientY);
  }

  /** Where a row would land: { section, index, line: [element, 'before'|'after'|'inside'] }. */
  function rowDrop(x, y) {
    const list = $('plan-list');
    const under = document.elementFromPoint(Math.min(Math.max(x, list.getBoundingClientRect().left + 8), list.getBoundingClientRect().right - 8), y);
    const target = under && under.closest ? under.closest('.pl-row, .pl-empty-sec, .pl-head') : null;
    if (!target || !list.contains(target)) return drag.drop;
    const sections = plan().sections;
    let drop = null;
    if (target.classList.contains('pl-row')) {
      if (target.dataset.id === drag.id) { showLine(null); return null; }
      const r = target.getBoundingClientRect();
      const after = y > r.top + r.height / 2;
      const secId = target.closest('.pl-sec').dataset.id;
      const ids = sections.find((s) => s.id === secId).entries.map((en) => en.id).filter((i) => i !== drag.id);
      const at = ids.indexOf(target.dataset.id);
      drop = { section: secId, index: after ? at + 1 : at };
      showLine(target, after ? 'after' : 'before');
    } else if (target.classList.contains('pl-empty-sec')) {
      drop = { section: target.dataset.sec, index: 0 };
      showLine(target, 'inside');
    } else {
      // A section's header: the end of a folded one, the start of an open one.
      const secEl = target.closest('.pl-sec');
      const s = sections.find((x) => x.id === secEl.dataset.id);
      const folded = s && s.folded;
      drop = { section: secEl.dataset.id, index: folded ? s.entries.filter((en) => en.id !== drag.id).length : 0 };
      showLine(target, folded ? 'inside' : 'after');
    }
    return drop;
  }

  /** Where a section would land: { index, line }. */
  function sectionDrop(y) {
    const secs = [...$('plan-list').querySelectorAll(':scope > .pl-sec')].filter((s) => s.dataset.id !== drag.id);
    let index = secs.length;
    for (let i = 0; i < secs.length; i += 1) {
      const r = secs[i].getBoundingClientRect();
      if (y < r.top + Math.min(r.height, 80) / 2) { index = i; break; }
    }
    if (index < secs.length) showLine(secs[index], 'before');
    else if (secs.length) showLine(secs[secs.length - 1], 'after');
    return { index };
  }

  function showLine(target, where) {
    const line = drag.line;
    if (!target) { line.remove(); for (const x of document.querySelectorAll('.pl-drop-in')) x.classList.remove('pl-drop-in'); return; }
    for (const x of document.querySelectorAll('.pl-drop-in')) x.classList.remove('pl-drop-in');
    if (where === 'inside') { line.remove(); target.classList.add('pl-drop-in'); return; }
    const list = $('plan-list');
    const lr = list.getBoundingClientRect();
    const r = target.getBoundingClientRect();
    if (line.parentNode !== list) list.append(line);
    line.style.top = `${Math.round((where === 'before' ? r.top : r.bottom) - lr.top + list.scrollTop - 1)}px`;
    line.style.left = `${Math.round(r.left - lr.left)}px`;
    line.style.width = `${Math.round(r.width)}px`;
  }

  function autoScroll(y) {
    const box = $('plan-scroll') || $('plan-list');
    const r = box.getBoundingClientRect();
    if (y < r.top + 32) box.scrollTop -= 12;
    else if (y > r.bottom - 32) box.scrollTop += 12;
  }

  function endDrag() {
    document.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerup', onPointerUp);
    document.removeEventListener('pointercancel', cancelDrag);
    if (!drag) return null;
    const d = drag;
    if (d.ghost) d.ghost.remove();
    if (d.line) d.line.remove();
    for (const x of document.querySelectorAll('.pl-drop-in')) x.classList.remove('pl-drop-in');
    d.el.classList.remove('is-dragging');
    $('plan-list').classList.remove('is-dragging');
    document.body.classList.remove('pl-dragging');
    drag = null;
    return d;
  }

  function onPointerUp() {
    const d = endDrag();
    if (!d || !d.started || !d.drop) { redraw(); return; }
    if (d.kind === 'row') {
      const { section, index } = d.drop;
      const [si, ei] = planFind(plan().sections, d.id);
      const same = si >= 0 && plan().sections[si].id === section && ei === index;
      if (same) { redraw(); return; }
      const to = plan().sections.find((s) => s.id === section);
      edit((s) => ({ ok: true, sections: planMoveTo(s, d.id, section, index) }), `Moved${to && to.id !== plan().sections[si].id ? ` to ${to.title}` : ''}.`);
    } else {
      const from = plan().sections.findIndex((s) => s.id === d.id);
      if (from === d.drop.index) { redraw(); return; }
      edit((s) => ({ ok: true, sections: planMoveSection(s, d.id, d.drop.index) }), 'Section moved.');
    }
  }

  function cancelDrag() {
    endDrag();
    redraw();
  }

  /* ── Present a deck (the slide editor, through window.castDesk on the desk) ── */

  /**
   * @param {any} deck a Cast slides deck ({id, title, slides})
   * @returns {Promise<{ ok: boolean, error?: string, sectionId?: string, first?: string }>}
   */
  async function presentDeck(deck) {
    touch();
    const clean = deck && typeof deck === 'object' ? deck : null;
    if (!clean) return { ok: false, error: 'That slideshow could not be read.' };
    const old = deckSection(plan().sections, clean.id);
    let replace = false;
    if (old) {
      const answer = await openPop($('plan-head') || $('plan-list'), {
        title: `The plan already has "${old.title}". Replace that section with these slides?`,
        items: [{ label: 'Replace it', value: 'replace' }, { label: 'Add a new section', value: 'add' }, { label: 'Cancel', value: null }],
      });
      if (answer === null || answer === undefined) return { ok: false, error: 'cancelled' };
      replace = answer === 'replace';
    }
    let made = null;
    const ok = await edit((sections) => { made = planPresentDeck(sections, clean, R, { replace }); return made; }, `${R.oneLine(clean.title, 60) || 'The slides'} ${replace ? 'replaced its section' : 'is in the plan'}. The first slide is going up.`);
    if (!ok || !made || !made.ok) return { ok: false, error: (made && made.error) || 'The slides did not go into the plan.' };
    const r = await show({ id: made.first }, 'The first slide is going up', { keepNote: true });
    return r && r.ok ? { ok: true, sectionId: made.sectionId, first: made.first } : { ok: false, error: errorWords(r ? r.status : 0, r ? r.body : null) };
  }

  /* ── Wiring ── */

  function wire() {
    const list = $('plan-list');
    list.addEventListener('click', onClick);
    list.addEventListener('dblclick', onDblClick);
    list.addEventListener('keydown', onKey);
    list.addEventListener('pointerdown', onPointerDown);
    $('plan-next').addEventListener('click', () => show({ next: true }, stepping ? 'The next part of the slide is coming in' : 'The next one is going up'));
    if ($('plan-add-section')) $('plan-add-section').addEventListener('click', (e) => addSection(null, e.currentTarget));
    if ($('plan-more')) $('plan-more').addEventListener('click', (e) => planMenu(e.currentTarget));
    if ($('plan-edit')) $('plan-edit').addEventListener('click', () => { touch(); setEditing(); });
    if ($('plan-prev')) $('plan-prev').addEventListener('click', () => show({ prev: true }, 'Back one'));
    document.addEventListener('pointerdown', (e) => { if (pop && !pop.el.contains(/** @type {any} */ (e.target))) closePop(null); }, true);
    document.addEventListener('keydown', (e) => { if (pop && e.key === 'Escape') { e.preventDefault(); closePop(null); } }, true);
    addEventListener('resize', () => { if (pop) closePop(null); });
  }

  function forget() {
    key = '';
    luSplit = null;
    renaming = null;
    closeSlides();
    if (drag) endDrag();
    closePop(null);
  }

  return { render, redraw, setEditing, editing: () => editing, wire, forget, fromRead, add, chooseSection, edit, show, presentDeck, closePop, isOpen: () => Boolean(pop) };
}
