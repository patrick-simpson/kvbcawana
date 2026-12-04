// Cast slides, the editor's pure helpers (KVBC Awana 12, docs/CAST-SLIDES-V12.md): the undo
// history, the geometry of moving / resizing / turning an item, snapping to guides, the text
// box's words read back from the browser's editing box (never HTML: paragraphs of runs), bold /
// italic / underline over part of the words, and the plain words the Slides list shows.
//
// No imports and no DOM: the editor (editor.js) hands in what it needs (an id maker, nodes that
// look like DOM nodes), so every rule here is tested in node (site/test/castEditorLogic.test.mjs).

export const STAGE_W = 1920;
export const STAGE_H = 1080;
/** The smallest box the editor lets a resize make (stage px). */
export const MIN_BOX = 16;

/* ── The undo history: snapshots of the deck, typing coalesced ── */

/**
 * A history of snapshots. Each snapshot is `{ d, slide, sel }`: `d` the deck as JSON (what is
 * compared), `slide` and `sel` where the person was, so Undo also brings the view back.
 * Pushes with the same `key` (e.g. 'type:i…' while typing in one box, 'nudge' while arrows are
 * held) within `coalesceMs` of the last one replace the top entry instead of adding one.
 * @param {{ limit?: number, coalesceMs?: number, now?: () => number }} [o]
 */
export function createHistory({ limit = 200, coalesceMs = 1200, now = () => Date.now() } = {}) {
  /** @type {{ d: string, slide?: string, sel?: string[] }[]} */
  let stack = [];
  let at = -1;
  let lastKey = '';
  let lastAt = 0;
  return {
    /** Start again from one snapshot (a deck opened or reloaded). */
    reset(snap) { stack = [snap]; at = 0; lastKey = ''; lastAt = 0; },
    /** Record a change. False when the deck did not change (nothing recorded). */
    push(snap, key = '') {
      if (at >= 0 && snap.d === stack[at].d) return false;
      const t = now();
      if (key && key === lastKey && t - lastAt <= coalesceMs && at === stack.length - 1 && at > 0) {
        stack[at] = snap;
      } else {
        stack = stack.slice(0, at + 1);
        stack.push(snap);
        if (stack.length > limit) stack.shift();
        at = stack.length - 1;
      }
      lastKey = key;
      lastAt = t;
      return true;
    },
    /** Where the person is now changed without a deck change (keeps Undo landing there). */
    note(view) { if (at >= 0) stack[at] = { ...stack[at], ...view }; },
    /** End any coalescing (the next push is its own step). */
    seal() { lastKey = ''; },
    undo() { if (at <= 0) return null; at -= 1; lastKey = ''; return stack[at]; },
    redo() { if (at >= stack.length - 1) return null; at += 1; lastKey = ''; return stack[at]; },
    canUndo: () => at > 0,
    canRedo: () => at < stack.length - 1,
    current: () => stack[at] || null,
    size: () => stack.length,
  };
}

/* ── Geometry ── */

const rad = (deg) => (deg * Math.PI) / 180;
const round = (n) => Math.round(n);

/** The axis-aligned box a turned item covers. @param {{x:number,y:number,w:number,h:number,rotate?:number}} b */
export function aabb(b) {
  const a = rad(b.rotate || 0);
  if (!a) return { x: b.x, y: b.y, w: b.w, h: b.h };
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  const w = b.w * c + b.h * s;
  const h = b.w * s + b.h * c;
  return { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w, h };
}

/** The box around several boxes. @param {{x:number,y:number,w:number,h:number}[]} boxes */
export function unionBox(boxes) {
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/**
 * A box resized by one of its eight handles ('nw','n','ne','e','se','s','sw','w') dragged by
 * (dx, dy) stage px, in a turned item's own frame, the opposite side staying where it is.
 * `keep` keeps the shape (width : height): a corner scales both, a side handle grows the other
 * side about the middle. Never smaller than `min`.
 * @param {{x:number,y:number,w:number,h:number,rotate?:number}} box
 * @param {string} handle @param {number} dx @param {number} dy
 * @param {{ keep?: boolean, min?: number }} [o]
 */
export function resizeBox(box, handle, dx, dy, { keep = false, min = MIN_BOX } = {}) {
  const a = rad(box.rotate || 0);
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  // The pointer's move in the item's own (unturned) frame.
  const lx = dx * cos + dy * sin;
  const ly = -dx * sin + dy * cos;
  const E = handle.includes('e');
  const W = handle.includes('w');
  const S = handle.includes('s');
  const N = handle.includes('n');
  let w = box.w + (E ? lx : W ? -lx : 0);
  let h = box.h + (S ? ly : N ? -ly : 0);
  const ratio = box.w / box.h;
  if (keep) {
    if ((E || W) && (N || S)) {
      // A corner: the bigger change wins, the other follows.
      const s = Math.max(w / box.w, h / box.h);
      w = box.w * s;
      h = box.h * s;
    } else if (E || W) h = w / ratio;
    else w = h * ratio;
  }
  if (keep) {
    const s = Math.max(min / w, min / h, 1);
    w *= s;
    h *= s;
  } else {
    w = Math.max(min, w);
    h = Math.max(min, h);
  }
  // Where the middle moves (in the item's frame): toward the dragged side; a kept-shape side
  // handle grows the other direction about the middle.
  const cx = E ? (w - box.w) / 2 : W ? -(w - box.w) / 2 : 0;
  const cy = S ? (h - box.h) / 2 : N ? -(h - box.h) / 2 : 0;
  const mx = box.x + box.w / 2 + cx * cos - cy * sin;
  const my = box.y + box.h / 2 + cx * sin + cy * cos;
  return { x: mx - w / 2, y: my - h / 2, w, h };
}

/**
 * The turn (degrees) for the turning handle dragged to (px, py) around the item's middle:
 * straight up = 0. `fine` off: within 4° of a quarter turn it settles on it; `step` (Shift)
 * snaps to 15° steps. Kept within -180..180.
 */
export function turnFrom(cx, cy, px, py, { step = false } = {}) {
  let deg = (Math.atan2(py - cy, px - cx) * 180) / Math.PI + 90;
  if (step) deg = Math.round(deg / 15) * 15;
  else {
    const q = Math.round(deg / 90) * 90;
    if (Math.abs(deg - q) <= 4) deg = q;
  }
  deg = ((deg + 180) % 360 + 360) % 360 - 180;
  if (deg === -180) deg = 180;
  return Math.round(deg * 10) / 10 || 0;
}

/* ── Snapping: guides to the slide's edges and middle, and other items' edges and middles ── */

/**
 * The lines a moving item can snap to: the slide's edges and middle, then each other item's
 * edges and middle (its unturned-box cover). Each line `{ at, label, span: [from, to] }`,
 * `span` along the other axis (where the guide is drawn).
 * @param {{x:number,y:number,w:number,h:number,rotate?:number,label?:string}[]} others
 */
export function snapTargets(others) {
  const xs = [
    { at: 0, label: 'Left edge of the slide', span: [0, STAGE_H], stage: true },
    { at: STAGE_W / 2, label: 'Middle of the slide', span: [0, STAGE_H], stage: true },
    { at: STAGE_W, label: 'Right edge of the slide', span: [0, STAGE_H], stage: true },
  ];
  const ys = [
    { at: 0, label: 'Top of the slide', span: [0, STAGE_W], stage: true },
    { at: STAGE_H / 2, label: 'Middle of the slide', span: [0, STAGE_W], stage: true },
    { at: STAGE_H, label: 'Bottom of the slide', span: [0, STAGE_W], stage: true },
  ];
  for (const o of others) {
    const b = aabb(o);
    const name = o.label || 'the item';
    xs.push({ at: b.x, label: `Lines up with ${name}`, span: [b.y, b.y + b.h] });
    xs.push({ at: b.x + b.w / 2, label: `Middle of ${name}`, span: [b.y, b.y + b.h] });
    xs.push({ at: b.x + b.w, label: `Lines up with ${name}`, span: [b.y, b.y + b.h] });
    ys.push({ at: b.y, label: `Lines up with ${name}`, span: [b.x, b.x + b.w] });
    ys.push({ at: b.y + b.h / 2, label: `Middle of ${name}`, span: [b.x, b.x + b.w] });
    ys.push({ at: b.y + b.h, label: `Lines up with ${name}`, span: [b.x, b.x + b.w] });
  }
  return { xs, ys };
}

/** The best line within `limit` of any of `points` (smallest move first, the slide's lines on a tie). */
function nearest(points, lines, limit) {
  let best = null;
  for (const p of points) {
    for (const l of lines) {
      const d = l.at - p;
      if (Math.abs(d) > limit + 1e-9) continue;
      if (!best || Math.abs(d) < Math.abs(best.d) - 1e-9 || (Math.abs(Math.abs(d) - Math.abs(best.d)) < 1e-9 && l.stage && !best.line.stage)) best = { d, line: l };
    }
  }
  return best;
}

/** The guides for a box at rest: every line one of its points now sits on. */
function guidesFor(box, targets, points) {
  const out = [];
  const seen = new Set();
  const add = (axis, line, from, to) => {
    const k = `${axis}${Math.round(line.at * 10)}`;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ axis, at: line.at, label: line.label, from: Math.min(from, line.span[0]), to: Math.max(to, line.span[1]), stage: Boolean(line.stage) });
  };
  for (const p of points.x) for (const l of targets.xs) if (Math.abs(l.at - p) < 0.5) add('x', l, box.y, box.y + box.h);
  for (const p of points.y) for (const l of targets.ys) if (Math.abs(l.at - p) < 0.5) add('y', l, box.x, box.x + box.w);
  // The slide's own middle first: it is the line people look for.
  return out.sort((a, b) => Number(b.stage) - Number(a.stage));
}

/**
 * Snap a moving box (its cover) to the nearest lines within `limit` stage px on each axis.
 * Returns the move to add `{ dx, dy }` and the guides to draw `[{ axis, at, label, from, to }]`.
 * @param {{x:number,y:number,w:number,h:number}} box @param {{xs: any[], ys: any[]}} targets @param {number} limit
 */
export function snapMove(box, targets, limit) {
  const bx = nearest([box.x, box.x + box.w / 2, box.x + box.w], targets.xs, limit);
  const by = nearest([box.y, box.y + box.h / 2, box.y + box.h], targets.ys, limit);
  const dx = bx ? bx.d : 0;
  const dy = by ? by.d : 0;
  const at = { x: box.x + dx, y: box.y + dy, w: box.w, h: box.h };
  const guides = guidesFor(at, { xs: bx ? targets.xs : [], ys: by ? targets.ys : [] }, {
    x: [at.x, at.x + at.w / 2, at.x + at.w],
    y: [at.y, at.y + at.h / 2, at.y + at.h],
  });
  return { dx, dy, guides };
}

/**
 * Snap the edges a resize moves (an unturned box): the dragged side(s) to the nearest line.
 * `keep` (the shape kept): only the side across snaps and the other side follows the shape.
 * Returns the snapped box and its guides.
 */
export function snapResize(box, handle, targets, limit, { keep = false, ratio = box.w / box.h } = {}) {
  let { x, y, w, h } = box;
  const E = handle.includes('e');
  const W = handle.includes('w');
  const S = handle.includes('s');
  const N = handle.includes('n');
  let gx = null;
  let gy = null;
  if (E || W) {
    const edge = E ? x + w : x;
    const b = nearest([edge], targets.xs, limit);
    if (b) {
      gx = b.line;
      if (E) w += b.d; else { x += b.d; w -= b.d; }
    }
  }
  if ((N || S) && !(keep && (E || W))) {
    const edge = S ? y + h : y;
    const b = nearest([edge], targets.ys, limit);
    if (b) {
      gy = b.line;
      if (S) h += b.d; else { y += b.d; h -= b.d; }
    }
  }
  if (keep) {
    if (E || W) {
      const nh = w / ratio;
      if (N && !S) y += h - nh;
      else if (!S && !N) y += (h - nh) / 2;
      h = nh;
    } else if (N || S) {
      const nw = h * ratio;
      x += (w - nw) / 2;
      w = nw;
    }
  }
  if (w < MIN_BOX || h < MIN_BOX) return { box, guides: [] };
  const out = { x, y, w, h };
  const guides = [];
  if (gx) guides.push({ axis: 'x', at: gx.at, label: gx.label, from: Math.min(out.y, gx.span[0]), to: Math.max(out.y + out.h, gx.span[1]), stage: Boolean(gx.stage) });
  if (gy) guides.push({ axis: 'y', at: gy.at, label: gy.label, from: Math.min(out.x, gy.span[0]), to: Math.max(out.x + out.w, gy.span[1]), stage: Boolean(gy.stage) });
  return { box: out, guides };
}

/** A box's numbers as the editor stores and shows them: whole stage pixels. */
export function roundBox(b) {
  return { x: round(b.x), y: round(b.y), w: Math.max(4, round(b.w)), h: Math.max(4, round(b.h)) };
}

/**
 * Line several boxes up: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom', against the
 * box around them all (or, for one box, the slide). Returns the new { x, y } for each, in order.
 */
export function lineUp(boxes, how) {
  const one = boxes.length === 1;
  const around = one ? { x: 0, y: 0, w: STAGE_W, h: STAGE_H } : unionBox(boxes.map(aabb));
  return boxes.map((b) => {
    const c = aabb(b);
    let { x, y } = b;
    if (how === 'left') x += around.x - c.x;
    if (how === 'center') x += around.x + around.w / 2 - (c.x + c.w / 2);
    if (how === 'right') x += around.x + around.w - (c.x + c.w);
    if (how === 'top') y += around.y - c.y;
    if (how === 'middle') y += around.y + around.h / 2 - (c.y + c.h / 2);
    if (how === 'bottom') y += around.y + around.h - (c.y + c.h);
    return { x: round(x), y: round(y) };
  });
}

/** A picture's box: its own shape, fitted inside (maxW x maxH), centred on (cx, cy). */
export function fitInside(natW, natH, maxW, maxH, cx = STAGE_W / 2, cy = STAGE_H / 2) {
  const w0 = natW > 0 ? natW : 16;
  const h0 = natH > 0 ? natH : 9;
  const s = Math.min(maxW / w0, maxH / h0);
  const w = round(w0 * s);
  const h = round(h0 * s);
  return { x: round(cx - w / 2), y: round(cy - h / 2), w, h };
}

/**
 * The order of items after Forward / Back (one step) or to the front / back (all the way).
 * @param {{id:string}[]} items @param {string[]} ids @param {'forward'|'back'|'front'|'bottom'} how
 */
export function restack(items, ids, how) {
  const pick = new Set(ids);
  const list = items.slice();
  if (how === 'front') return [...list.filter((i) => !pick.has(i.id)), ...list.filter((i) => pick.has(i.id))];
  if (how === 'bottom') return [...list.filter((i) => pick.has(i.id)), ...list.filter((i) => !pick.has(i.id))];
  if (how === 'forward') {
    for (let i = list.length - 2; i >= 0; i -= 1) {
      if (pick.has(list[i].id) && !pick.has(list[i + 1].id)) [list[i], list[i + 1]] = [list[i + 1], list[i]];
    }
  } else {
    for (let i = 1; i < list.length; i += 1) {
      if (pick.has(list[i].id) && !pick.has(list[i - 1].id)) [list[i], list[i - 1]] = [list[i - 1], list[i]];
    }
  }
  return list;
}

/** A list with one entry moved from `from` to `to` (the index it ends at). */
export function moveEntry(list, from, to) {
  const out = list.slice();
  if (from < 0 || from >= out.length) return out;
  const [x] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, x);
  return out;
}

/* ── Copies with fresh ids ── */

const clone = (v) => JSON.parse(JSON.stringify(v));

/** Items copied with new ids, moved by (dx, dy). @param {any[]} items @param {() => string} newItemId */
export function copyItems(items, newItemId, dx = 0, dy = 0) {
  return items.map((it) => ({ ...clone(it), id: newItemId(), x: Math.round(it.x + dx), y: Math.round(it.y + dy) }));
}

/** A slide copied with a new id and new item ids. */
export function copySlide(slide, newSlideId, newItemId) {
  return { ...clone(slide), id: newSlideId(), items: copyItems(slide.items || [], newItemId) };
}

/** A deck copied for "Duplicate": new slide and item ids (the pictures are shared). */
export function copyDeck(deck, ids, title) {
  return { ...clone(deck), id: ids.deck(), rev: 0, title, slides: (deck.slides || []).map((s) => copySlide(s, ids.slide, ids.item)) };
}

/** Every reference to an asset id swapped by `map` (a re-uploaded picture's new id). */
export function swapAssets(deck, map) {
  const d = clone(deck);
  for (const s of d.slides || []) {
    if (s.background && map[s.background.asset]) s.background.asset = map[s.background.asset];
    for (const it of s.items || []) if (it.asset && map[it.asset]) it.asset = map[it.asset];
  }
  return d;
}

/** The deck without any reference to the asset ids given (pictures that cannot come back). */
export function dropAssets(deck, ids) {
  const gone = new Set(ids);
  const d = clone(deck);
  for (const s of d.slides || []) {
    if (s.background && gone.has(s.background.asset)) { delete s.background.asset; delete s.background.fit; }
    s.items = (s.items || []).filter((it) => !(it.asset && gone.has(it.asset)));
  }
  return d;
}

/**
 * A new layout for a slide that keeps its words (owner design: "Changing the layout keeps your
 * words"): the new layout's text boxes take the old text boxes' paragraphs in order; old text
 * left over and everything else on the slide (pictures, videos, Scripture...) come along as they
 * were. The slide keeps its id, notes, hidden flag and background picture.
 * @param {any} old @param {any} fresh a slide from castSlides layoutSlide
 */
export function changeLayout(old, fresh) {
  const out = clone(fresh);
  out.id = old.id;
  if (old.notes) out.notes = old.notes;
  if (old.hidden) out.hidden = true;
  if (old.background && old.background.asset) out.background = { ...out.background, asset: old.background.asset, fit: old.background.fit || 'cover' };
  const oldTexts = (old.items || []).filter((i) => i.kind === 'text');
  const newTexts = out.items.filter((i) => i.kind === 'text');
  newTexts.forEach((t, n) => {
    const from = oldTexts[n];
    if (!from) return;
    const align = t.paragraphs[0] ? t.paragraphs[0].align : 'left';
    t.paragraphs = clone(from.paragraphs).map((p) => ({ ...p, align }));
  });
  const keep = [...oldTexts.slice(newTexts.length), ...(old.items || []).filter((i) => i.kind !== 'text')];
  // A layout that brings a Scripture box keeps the old one instead when there was one.
  const hadVerse = keep.some((i) => i.kind === 'scripture');
  out.items = [...out.items.filter((i) => !(hadVerse && i.kind === 'scripture')), ...clone(keep)];
  return out;
}

/* ── Words the editor shows ── */

/**
 * A text box's words replaced with shorter ones (the writing helper's): one
 * paragraph, its first paragraph's alignment and its first run's look kept.
 * @param {Array<{ runs?: Array<Record<string, any>>, [k: string]: any }>} paragraphs @param {string} words
 */
export function shortenedParagraphs(paragraphs, words) {
  const p0 = (paragraphs && paragraphs[0]) || { runs: [] };
  const r0 = (p0.runs && p0.runs[0]) || {};
  return [{ ...p0, runs: [{ ...r0, text: String(words) }] }];
}

/** The plain words of a text item (paragraphs on their own lines). */
export function itemWords(item) {
  if (!item) return '';
  if (item.kind === 'text') return (item.paragraphs || []).map((p) => (p.runs || []).map((r) => r.text).join('')).join('\n');
  if (item.kind === 'scripture') return item.label || item.ref || '';
  return '';
}

/** What an item is called in a guide's label ("Lines up with “Store opens…”"). */
export function itemName(item) {
  if (!item) return 'the item';
  if (item.kind === 'text') {
    const w = itemWords(item).replace(/\s+/g, ' ').trim();
    if (!w) return 'the text';
    return `“${w.length > 18 ? `${w.slice(0, 17).trimEnd()}…` : w}”`;
  }
  return { image: 'the picture', shape: item.shape === 'line' || item.shape === 'arrow' ? `the ${item.shape}` : 'the shape', video: 'the video', scripture: 'the verse', countdown: 'the countdown', clock: 'the clock', audio: 'the sound' }[item.kind] || 'the item';
}

/** "14 slides · 1 hidden", "1 slide". */
export function slidesWords(n, hidden = 0) {
  const s = `${n} slide${n === 1 ? '' : 's'}`;
  return hidden ? `${s} · ${hidden} hidden` : s;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "6:12 pm". @param {Date} d */
export function timeWords(d) {
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
}

/**
 * When a deck was last changed, in plain words (this computer's own time): "Edited today, 6:12
 * pm", "Edited yesterday", "Edited Wednesday" (this past week), "Edited Nov 25", "Edited Nov 25,
 * 2025" (another year). '' with no date.
 */
export function editedWords(iso, now = Date.now()) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  const n = new Date(now);
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ago = Math.round((day(n) - day(d)) / 86400000);
  if (ago <= 0) return `Edited today, ${timeWords(d)}`;
  if (ago === 1) return 'Edited yesterday';
  if (ago < 7) return `Edited ${DAYS[d.getDay()]}`;
  return `Edited ${MONTHS[d.getMonth()]} ${d.getDate()}${d.getFullYear() === n.getFullYear() ? '' : `, ${d.getFullYear()}`}`;
}

/** A size in plain words: "340 KB", "1.8 MB", "418 MB", "1 GB" (never "1024 MB" or "1024 KB"). */
export function sizeWords(bytes) {
  const b = Math.max(0, Number(bytes) || 0);
  const mb = b >= 100 * 1024 ** 2 ? Math.round(b / 1024 ** 2) : Math.round((b / 1024 ** 2) * 10) / 10;
  if (b >= 1024 ** 3 || mb >= 1024) return `${Math.round((b / 1024 ** 3) * 10) / 10} GB`;
  if (b >= 1024 ** 2 || Math.round(b / 1024) >= 1024) return `${mb} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${b} bytes`;
}

/**
 * The Slides list's storage bar in words, in the cap's own unit so the two sides read
 * together: "0.5 MB of 1 GB used · 1 GB free" (12.1; it said "503 KB of 1 GB used · 1024 MB
 * free"). Used is in MB (one decimal under 100 MB, "0 MB" when none, at least "0.1 MB" when
 * any); the cap and what is free as sizeWords.
 * @param {number} used @param {number} max
 */
export function storageWords(used, max) {
  const u = Math.max(0, Number(used) || 0);
  const m = Math.max(0, Number(max) || 0);
  let usedWords;
  if (u >= 1024 ** 3 || u >= 100 * 1024 ** 2) usedWords = sizeWords(u);
  else if (u === 0) usedWords = '0 MB';
  else usedWords = `${Math.max(0.1, Math.round((u / 1024 ** 2) * 10) / 10)} MB`;
  return { used: usedWords, max: sizeWords(m), free: sizeWords(Math.max(0, m - u)) };
}

/* ── Motion and sound (12.1) ── */

/** A sound file's type from its type or its name (Windows names an M4A audio/x-m4a), or ''. @param {{ type?: string, name?: string }} file */
export function audioTypeOf(file) {
  const type = String((file && file.type) || '').toLowerCase();
  const byType = { 'audio/mpeg': 'audio/mpeg', 'audio/mp3': 'audio/mpeg', 'audio/mp4': 'audio/mp4', 'audio/x-m4a': 'audio/mp4', 'audio/m4a': 'audio/mp4', 'audio/aac': '', 'audio/wav': 'audio/wav', 'audio/x-wav': 'audio/wav', 'audio/wave': 'audio/wav', 'audio/vnd.wave': 'audio/wav', 'audio/ogg': 'audio/ogg', 'application/ogg': 'audio/ogg' }[type];
  if (byType) return byType;
  const ext = (/\.([a-z0-9]+)$/i.exec(String((file && file.name) || '')) || [])[1];
  return { mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg' }[String(ext || '').toLowerCase()] || '';
}

const TRANSITION_WORDS = { none: 'No transition', fade: 'Fade', push: 'Push', wipe: 'Wipe' };

/**
 * The small note a slide's thumbnail wears about its motion and sound: its own transition
 * (none stored = the standard fade, not named), how many build steps, and a sound. '' when
 * none. "Push · 3 builds · Sound".
 * @param {any} slide a cleaned slide @param {(slide: any) => number} buildCount shared castSlides.js's
 */
export function motionWords(slide, buildCount) {
  if (!slide) return '';
  const parts = [];
  if (slide.transition && TRANSITION_WORDS[slide.transition.kind]) parts.push(TRANSITION_WORDS[slide.transition.kind]);
  const n = buildCount(slide);
  if (n) parts.push(`${n} build${n === 1 ? '' : 's'}`);
  if ((slide.items || []).some((i) => i.kind === 'audio')) parts.push('Sound');
  return parts.join(' · ');
}

/** The build order a newly built item takes: one after the slide's highest (1 when none; at most 60). @param {any} slide */
export function nextBuildOrder(slide) {
  const orders = (slide && slide.items ? slide.items : []).map((i) => (i.build ? Number(i.build.order) || 0 : 0));
  return Math.min(60, Math.max(0, ...orders) + 1);
}

/** "0.4 s", "1.25 s": a transition's length. @param {number} ms */
export function secondsWords(ms) {
  return `${Math.round((Number(ms) || 0) / 10) / 100} s`;
}

/* ── A text box that grows as it is typed in (12.1, like PowerPoint) ── */

/**
 * The height a text box needs for its words: its own when they fit, else the words' height
 * (it only ever grows; the top stays put). `needed` = the words' height as drawn, stage px.
 * @param {{ h: number }} item @param {number} needed
 */
export function grownHeight(item, needed) {
  const want = Math.ceil(Number(needed) || 0);
  return want > item.h + 0.5 ? want : item.h;
}

/** Whether an item's box goes past the foot of the slide (the inspector's quiet note). @param {{ y: number, h: number }} item */
export function pastTheSlide(item) {
  return item.y + item.h > STAGE_H + 0.5;
}

/** "3:30" from 210 seconds (whole seconds; hours as minutes past 59 are fine for a video). */
export function clockWords(s) {
  const t = Math.max(0, Math.round(Number(s) || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Seconds from what a person types: "3:30", "1:02:03", "45", "2.5"; null when it is not a time. */
export function parseClock(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const m = /^(\d+):([0-5]?\d)(?::([0-5]?\d))?$/.exec(s);
  if (!m) return null;
  return m[3] !== undefined ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : Number(m[1]) * 60 + Number(m[2]);
}

/* ── Text: the editing box read back as paragraphs of runs ── */

// What the editor reads from the browser's editing box (contenteditable) is ONLY words and
// bold / italic / underline (plus a run's own colour, size or font where it had one): the
// box's markup is never stored. Nodes need only nodeType, nodeName, childNodes, nodeValue and
// style, so node tests hand in plain objects.

const ZW = /​/g;
const BLOCKS = new Set(['P', 'DIV', 'LI', 'UL', 'OL', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'SECTION', 'ARTICLE']);
const MARKS = ['bold', 'italic', 'underline'];
const STYLE_KEYS = ['bold', 'italic', 'underline', 'color', 'size', 'font'];

/** '#rrggbb' from 'rgb(r, g, b)' / '#rgb' / '#rrggbb', else ''. */
export function hexColor(v) {
  const s = String(v || '').trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  const m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(s);
  if (!m) return '';
  if (m[4] !== undefined && parseFloat(m[4]) === 0) return '';
  return `#${[m[1], m[2], m[3]].map((n) => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('')}`;
}

/** The first family name of a CSS font-family list. */
function firstFamily(v) {
  const s = String(v || '').split(',')[0].trim().replace(/^['"]|['"]$/g, '');
  return s;
}

/** The marks an element adds to (or takes from) what it sits in. */
function marksOf(el, outer) {
  const m = { ...outer };
  const tag = el.nodeName;
  if (tag === 'B' || tag === 'STRONG') m.bold = true;
  if (tag === 'I' || tag === 'EM') m.italic = true;
  if (tag === 'U' || tag === 'INS') m.underline = true;
  const st = el.style || {};
  const fw = String(st.fontWeight || '');
  if (fw) m.bold = fw === 'bold' || fw === 'bolder' || Number(fw) >= 700;
  const fs = String(st.fontStyle || '');
  if (fs) m.italic = fs === 'italic' || fs === 'oblique';
  const td = `${st.textDecoration || ''} ${st.textDecorationLine || ''}`.trim();
  if (td) m.underline = /underline/.test(td);
  const color = hexColor(st.color);
  if (color) m.color = color;
  const size = parseFloat(st.fontSize || '');
  if (Number.isFinite(size) && /px$/.test(String(st.fontSize))) m.size = Math.round(size * 100) / 100;
  const font = firstFamily(st.fontFamily);
  if (font) m.font = font;
  return m;
}

/** Runs with the same look merged; empty runs dropped. */
export function mergeRuns(runs) {
  const out = [];
  for (const r of runs) {
    if (!r.text) continue;
    const last = out[out.length - 1];
    if (last && STYLE_KEYS.every((k) => (last[k] || undefined) === (r[k] || undefined))) last.text += r.text;
    else out.push({ ...r });
  }
  return out;
}

/** A run as the format keeps it: only true flags, only the overrides that differ from the item's. */
function cleanRun(text, m, item) {
  const r = { text };
  for (const k of MARKS) if (m[k]) r[k] = true;
  if (m.color && m.color !== item.color) r.color = m.color;
  if (m.size && Math.abs(m.size - item.size) > 0.01) r.size = m.size;
  if (m.font && m.font !== item.font && !(item.font === 'Jost' && m.font === 'Jost')) r.font = m.font;
  return r;
}

/**
 * Read the editing box back. `item` gives the box's own font, size and colour (a run that only
 * repeats them gets no override) and the first paragraph's alignment. Optional `points`
 * (`[{ node, offset }]`, e.g. the selection's anchor and focus) come back as offsets into the
 * words, paragraphs counted as one character each (see `offsetsText`).
 * @param {any} body @param {{ font?: string, size?: number, color?: string, align?: string }} [item]
 * @param {{ node: any, offset: number }[]} [points]
 * @returns {{ paragraphs: { align: string, runs: any[] }[], offsets: number[] }}
 */
export function readEditable(body, item = {}, points = []) {
  const style = { font: item.font || 'Jost', size: item.size || 64, color: item.color || '' };
  const paras = [];
  let cur = null;
  let base = 0; // characters before the current paragraph (paragraph breaks count one)
  let lastAlign = item.align || 'left';
  const offsets = points.map(() => -1);
  const pos = () => (cur ? base + cur.len : base);
  const open = (align) => {
    if (cur) close();
    cur = { align: align || lastAlign, runs: [], len: 0, endsBr: false };
  };
  const close = () => {
    if (!cur) return;
    // A paragraph ending in a line break: the last one is the browser's placeholder.
    if (cur.endsBr) {
      const last = cur.runs[cur.runs.length - 1];
      if (last && last.text.endsWith('\n')) { last.text = last.text.slice(0, -1); cur.len -= 1; }
    }
    paras.push(cur);
    lastAlign = cur.align;
    base += cur.len + 1;
    cur = null;
  };
  const mark = (node, offset) => {
    points.forEach((p, i) => {
      if (offsets[i] < 0 && p.node === node && p.offset === offset) offsets[i] = pos();
    });
  };
  const walk = (node, m) => {
    if (node.nodeType === 3) {
      const raw = String(node.nodeValue || '');
      points.forEach((p, i) => {
        if (offsets[i] < 0 && p.node === node) offsets[i] = pos() + raw.slice(0, p.offset).replace(ZW, '').length;
      });
      const text = raw.replace(ZW, '').replace(/ /g, ' ').replace(/\r\n?/g, '\n');
      if (!text) return;
      if (!cur) open();
      cur.runs.push(cleanRun(text, m, style));
      cur.len += text.length;
      cur.endsBr = false;
      return;
    }
    if (node.nodeType !== 1 || node.nodeName === 'SCRIPT' || node.nodeName === 'STYLE') return;
    if (node.nodeName === 'BR') {
      if (!cur) open();
      cur.runs.push(cleanRun('\n', m, style));
      cur.len += 1;
      cur.endsBr = true;
      return;
    }
    const block = BLOCKS.has(node.nodeName) && node !== body;
    const inner = node === body ? m : marksOf(node, m);
    if (block) {
      const ta = node.style && node.style.textAlign;
      open(['left', 'center', 'right', 'justify'].includes(ta) ? ta : (ta === 'start' ? 'left' : ta === 'end' ? 'right' : undefined));
    }
    const kids = node.childNodes || [];
    for (let i = 0; i < kids.length; i += 1) {
      mark(node, i);
      walk(kids[i], inner);
    }
    mark(node, kids.length);
    if (block) close();
  };
  walk(body, {});
  if (cur) close();
  if (!paras.length) paras.push({ align: lastAlign, runs: [], len: 0 });
  const total = paras.reduce((n, p) => n + p.len, 0) + paras.length - 1;
  return {
    paragraphs: paras.map((p) => ({ align: p.align, runs: mergeRuns(p.runs) })),
    offsets: offsets.map((o) => Math.max(0, Math.min(total, o < 0 ? total : o))),
  };
}

/**
 * Where an offset into the words is in the box (`{ node, offset }`, for putting the caret or a
 * selection back after the box is drawn again): the same counting as readEditable.
 */
export function locateOffset(body, want) {
  let base = 0;
  let inPara = false;
  let len = 0;
  let found = null;
  let lastText = null;
  const walk = (node) => {
    if (found) return;
    if (node.nodeType === 3) {
      const raw = String(node.nodeValue || '');
      const plainLen = raw.replace(ZW, '').length;
      if (!inPara) { inPara = true; len = 0; }
      if (base + len + plainLen >= want) {
        // The raw index whose plain count reaches the wanted one.
        let need = want - base - len;
        let i = 0;
        while (i < raw.length && (need > 0 || raw[i] === '​')) {
          if (raw[i] !== '​') need -= 1;
          i += 1;
        }
        found = { node, offset: i };
        return;
      }
      len += plainLen;
      lastText = node;
      return;
    }
    if (node.nodeType !== 1) return;
    if (node.nodeName === 'BR') {
      if (!inPara) { inPara = true; len = 0; }
      if (base + len >= want) { found = { node: node.parentNode || body, offset: indexIn(node) }; return; }
      len += 1;
      return;
    }
    const block = BLOCKS.has(node.nodeName) && node !== body;
    if (block) {
      if (inPara) { base += len + 1; len = 0; }
      inPara = true;
      len = 0;
      if (base >= want && !(node.childNodes || []).length) { found = { node, offset: 0 }; return; }
    }
    for (const k of node.childNodes || []) walk(k);
    if (found) return;
    if (block) {
      if (base + len >= want) { found = lastText && lastText.parentNode && within(lastText, node) ? { node: lastText, offset: String(lastText.nodeValue || '').length } : { node, offset: (node.childNodes || []).length }; return; }
      base += len + 1;
      len = 0;
      inPara = false;
    }
  };
  walk(body);
  return found || { node: body, offset: (body.childNodes || []).length };
}

function indexIn(node) {
  const kids = node.parentNode ? node.parentNode.childNodes || [] : [];
  for (let i = 0; i < kids.length; i += 1) if (kids[i] === node) return i;
  return 0;
}
function within(node, root) {
  for (let n = node; n; n = n.parentNode) if (n === root) return true;
  return false;
}

/** The words with each paragraph break as one character (the offsets' counting). */
export function offsetsText(paragraphs) {
  return paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\u2029');
}

/** Every character with its look, a paragraph break as `{ br: true }`. */
function explode(paragraphs) {
  const chars = [];
  paragraphs.forEach((p, i) => {
    if (i) chars.push({ br: true, align: p.align });
    for (const r of p.runs) {
      const { text, ...look } = r;
      for (const ch of text.split('')) chars.push({ ch, look });
    }
  });
  return { chars, firstAlign: paragraphs[0] ? paragraphs[0].align : 'left' };
}

function implode({ chars, firstAlign }) {
  const out = [{ align: firstAlign, runs: [] }];
  for (const c of chars) {
    if (c.br) { out.push({ align: c.align, runs: [] }); continue; }
    out[out.length - 1].runs.push({ text: c.ch, ...c.look });
  }
  return out.map((p) => ({ align: p.align, runs: mergeRuns(p.runs) }));
}

/** The word around a caret: [start, end) in offsets (the same both ends when not in a word). */
export function wordAt(paragraphs, at) {
  const text = offsetsText(paragraphs);
  const isWord = (c) => /[\p{L}\p{N}'’_-]/u.test(c || '');
  let s = at;
  let e = at;
  while (s > 0 && isWord(text[s - 1])) s -= 1;
  while (e < text.length && isWord(text[e])) e += 1;
  return [s, e];
}

/** Whether every character in [start, end) has the mark (or a look value). */
export function hasMark(paragraphs, start, end, mark, value = true) {
  const { chars } = explode(paragraphs);
  let any = false;
  for (let i = start; i < end && i < chars.length; i += 1) {
    const c = chars[i];
    if (c.br) continue;
    any = true;
    if ((c.look[mark] || undefined) !== (value === true ? true : value)) return false;
  }
  return any;
}

/**
 * Bold, italic or underline over [start, end): set where any character lacks it, else taken
 * off (the way Word and PowerPoint toggle). A caret (start = end) inside a word means that word.
 * Returns new paragraphs.
 */
export function toggleMark(paragraphs, start, end, mark) {
  let [s, e] = [Math.min(start, end), Math.max(start, end)];
  if (s === e) [s, e] = wordAt(paragraphs, s);
  if (s === e) return paragraphs;
  const on = !hasMark(paragraphs, s, e, mark);
  return setLook(paragraphs, s, e, mark, on ? true : undefined);
}

/** One look over [start, end): a mark true/undefined, or a colour / size / font (undefined = the item's). */
export function setLook(paragraphs, start, end, key, value) {
  const ex = explode(paragraphs);
  for (let i = Math.max(0, start); i < end && i < ex.chars.length; i += 1) {
    const c = ex.chars[i];
    if (c.br) continue;
    const look = { ...c.look };
    if (value === undefined || value === null || value === false) delete look[key];
    else look[key] = value;
    c.look = look;
  }
  return implode(ex);
}

/** A look over every character (an item's B / I / U with no words selected). */
export function setLookAll(paragraphs, key, value) {
  return setLook(paragraphs, 0, offsetsText(paragraphs).length, key, value);
}

/** The words of a new text box, one run a line. */
export function paragraphsOf(text, align = 'left') {
  return String(text).split('\n').map((line) => ({ align, runs: line ? [{ text: line }] : [] }));
}
