// Cast slides: the editor's small DOM kit (Windows 11 controls as in the mock-ups) and its
// icons (Fluent System Icons style, 20 px grid, 1.5 px rounded strokes). Everything is built
// with createElement / createElementNS and textContent: no markup from strings.

const SVG = 'http://www.w3.org/2000/svg';

/** Each icon: SVG primitives as [tag, attributes] (the mock-ups' own drawings). */
const ICONS = {
  tv: [['rect', { x: 2.5, y: 3.5, width: 15, height: 10, rx: 1.8 }], ['path', { d: 'M7 16.5h6' }]],
  deck: [['rect', { x: 2.5, y: 4.5, width: 11, height: 8, rx: 1.5 }], ['path', { d: 'M6.5 15.5h9a2 2 0 0 0 2-2v-6' }]],
  video: [['rect', { x: 2.5, y: 4, width: 15, height: 12, rx: 3 }], ['path', { d: 'M8.5 7.6v4.8l4-2.4z' }]],
  picture: [['rect', { x: 3, y: 3.5, width: 14, height: 13, rx: 2.5 }], ['circle', { cx: 7.5, cy: 8, r: 1.3 }], ['path', { d: 'M3.5 14l4-3.8 3 2.8 2.5-2.2 3.5 3.4' }]],
  timer: [['circle', { cx: 10, cy: 11, r: 6.25 }], ['path', { d: 'M10 7.8V11l2.1 1.4M8 2.6h4' }]],
  clock: [['circle', { cx: 10, cy: 10, r: 7 }], ['path', { d: 'M10 6v4l2.6 1.6' }]],
  x: [['path', { d: 'M5 5l10 10M15 5L5 15' }]],
  play: [['path', { d: 'M6.6 4.7v10.6c0 .5.5.8.9.5l8.4-5.3a.6.6 0 0 0 0-1L7.5 4.2c-.4-.3-.9 0-.9.5z', fill: 'currentColor', stroke: 'none' }]],
  plus: [['path', { d: 'M10 4v12M4 10h12' }]],
  minus: [['path', { d: 'M4 10h12' }]],
  chev: [['path', { d: 'M5.5 7.8l4.5 4.5 4.5-4.5' }]],
  chevr: [['path', { d: 'M7.8 5.5l4.5 4.5-4.5 4.5' }]],
  back: [['path', { d: 'M16 10H4.5M9 5l-5 5 5 5' }]],
  search: [['circle', { cx: 8.5, cy: 8.5, r: 5 }], ['path', { d: 'M12.3 12.3L16.5 16.5' }]],
  import: [['path', { d: 'M10 3.5v9M6.5 9L10 12.5 13.5 9M4.5 13.5v1.2a1.8 1.8 0 0 0 1.8 1.8h7.4a1.8 1.8 0 0 0 1.8-1.8v-1.2' }]],
  more: [['circle', { cx: 5, cy: 10, r: 1.1, fill: 'currentColor', stroke: 'none' }], ['circle', { cx: 10, cy: 10, r: 1.1, fill: 'currentColor', stroke: 'none' }], ['circle', { cx: 15, cy: 10, r: 1.1, fill: 'currentColor', stroke: 'none' }]],
  grid: [['rect', { x: 3.5, y: 3.5, width: 5.5, height: 5.5, rx: 1.2 }], ['rect', { x: 11, y: 3.5, width: 5.5, height: 5.5, rx: 1.2 }], ['rect', { x: 3.5, y: 11, width: 5.5, height: 5.5, rx: 1.2 }], ['rect', { x: 11, y: 11, width: 5.5, height: 5.5, rx: 1.2 }]],
  list: [['path', { d: 'M7.5 6h9M7.5 10h9M7.5 14h9M3.8 6h.4M3.8 10h.4M3.8 14h.4' }]],
  sort: [['path', { d: 'M6 4v12M3.5 13.5L6 16l2.5-2.5M11 6h6M11 10h4.5M11 14h3' }]],
  db: [['ellipse', { cx: 10, cy: 5.5, rx: 6, ry: 2.5 }], ['path', { d: 'M4 5.5v9c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-9M4 10c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5' }]],
  text: [['path', { d: 'M4.5 5.5V4h11v1.5M10 4v12M7.5 16h5' }]],
  shape: [['rect', { x: 3, y: 8.5, width: 8, height: 8, rx: 1.5 }], ['circle', { cx: 13, cy: 7, r: 4 }]],
  rect: [['rect', { x: 3, y: 5, width: 14, height: 10, rx: 1 }]],
  rrect: [['rect', { x: 3, y: 5, width: 14, height: 10, rx: 3.5 }]],
  ellipse: [['circle', { cx: 10, cy: 10, r: 6.5 }]],
  line: [['path', { d: 'M3.5 16.5l13-13' }]],
  arrow: [['path', { d: 'M3.5 16.5l13-13M9 3.5h7.5V11' }]],
  book: [['path', { d: 'M4 4.5A1.5 1.5 0 0 1 5.5 3H16v12H5.5A1.5 1.5 0 0 0 4 16.5zM4 16.5A1.5 1.5 0 0 0 5.5 18H16v-3' }], ['path', { d: 'M10 6v5M7.5 8h5' }]],
  layout: [['rect', { x: 3, y: 3.5, width: 14, height: 13, rx: 2 }], ['path', { d: 'M3 8h14M9 8v8.5' }]],
  undo: [['path', { d: 'M4.5 8.5h7.5a4 4 0 0 1 0 8H8' }], ['path', { d: 'M8 5L4.5 8.5 8 12' }]],
  redo: [['path', { d: 'M15.5 8.5H8a4 4 0 0 0 0 8h4' }], ['path', { d: 'M12 5l3.5 3.5L12 12' }]],
  cloudok: [['path', { d: 'M6 15.5a3.5 3.5 0 0 1-.4-7A4.6 4.6 0 0 1 14.5 7a3.7 3.7 0 0 1 .3 7.4' }], ['path', { d: 'M7.8 13.2l1.8 1.8 3.4-3.6' }]],
  cloud: [['path', { d: 'M6 15.5a3.5 3.5 0 0 1-.4-7A4.6 4.6 0 0 1 14.5 7a3.7 3.7 0 0 1 .3 7.4H6z' }]],
  cloudbad: [['path', { d: 'M6 15.5a3.5 3.5 0 0 1-.4-7A4.6 4.6 0 0 1 14.5 7a3.7 3.7 0 0 1 .3 7.4' }], ['path', { d: 'M10 10v2.6M10 15h.01' }]],
  pencil: [['path', { d: 'M12.8 4.2l3 3L7.5 15.5 4 16l.5-3.5z' }]],
  eyeoff: [['path', { d: 'M3 3l14 14' }], ['path', { d: 'M8.4 5.2A7.6 7.6 0 0 1 10 5c4 0 6.5 3.4 7.2 5-.3.8-1 1.9-2 2.9M12.6 12.7A3 3 0 0 1 7.3 8.6M5.5 6.6C4.2 7.6 3.3 9 2.8 10c.8 1.6 3.3 5 7.2 5 1.2 0 2.2-.3 3.1-.7' }]],
  eye: [['path', { d: 'M2.8 10C3.6 8.4 6.1 5 10 5s6.4 3.4 7.2 5c-.8 1.6-3.3 5-7.2 5S3.6 11.6 2.8 10z' }], ['circle', { cx: 10, cy: 10, r: 2.4 }]],
  bold: [['path', { d: 'M6.5 4h4.3a3 3 0 0 1 0 6H6.5zM6.5 10h5a3 3 0 0 1 0 6h-5z', 'stroke-width': 1.9 }]],
  ital: [['path', { d: 'M9 4h6M5 16h6M12 4l-4 12' }]],
  under: [['path', { d: 'M6 4v5a4 4 0 0 0 8 0V4M5 17h10' }]],
  aleft: [['path', { d: 'M3.5 5h13M3.5 8.5h8M3.5 12h13M3.5 15.5h8' }]],
  acen: [['path', { d: 'M3.5 5h13M6 8.5h8M3.5 12h13M6 15.5h8' }]],
  aright: [['path', { d: 'M3.5 5h13M8.5 8.5h8M3.5 12h13M8.5 15.5h8' }]],
  ajust: [['path', { d: 'M3.5 5h13M3.5 8.5h13M3.5 12h13M3.5 15.5h8' }]],
  vtop: [['path', { d: 'M3.5 3.5h13' }], ['rect', { x: 6, y: 6, width: 3, height: 9, rx: 1 }], ['rect', { x: 11, y: 6, width: 3, height: 6, rx: 1 }]],
  vmid: [['path', { d: 'M3.5 10h2.5M8.5 10h2.5M14 10h2.5' }], ['rect', { x: 6, y: 4, width: 3, height: 12, rx: 1 }], ['rect', { x: 11, y: 6, width: 3, height: 8, rx: 1 }]],
  vbot: [['path', { d: 'M3.5 16.5h13' }], ['rect', { x: 6, y: 5, width: 3, height: 9, rx: 1 }], ['rect', { x: 11, y: 8, width: 3, height: 6, rx: 1 }]],
  lock: [['rect', { x: 4.5, y: 9, width: 11, height: 8, rx: 2 }], ['path', { d: 'M7 9V6.5a3 3 0 0 1 6 0V9' }]],
  link: [['path', { d: 'M8.5 11.5l3-3M7 9.5l-1.6 1.6a2.6 2.6 0 0 0 3.7 3.7L10.5 13.4M13 10.5l1.6-1.6a2.6 2.6 0 0 0-3.7-3.7L9.5 6.6' }]],
  crop: [['path', { d: 'M5.5 2.5v11a1 1 0 0 0 1 1h11M2.5 5.5h11a1 1 0 0 1 1 1v11' }]],
  swap: [['path', { d: 'M4 7h11l-3-3M16 13H5l3 3' }]],
  front: [['rect', { x: 3, y: 3, width: 9, height: 9, rx: 1.5 }], ['path', { d: 'M8 15v.5A1.5 1.5 0 0 0 9.5 17h6a1.5 1.5 0 0 0 1.5-1.5v-6A1.5 1.5 0 0 0 15.5 8H15' }]],
  backw: [['rect', { x: 8, y: 8, width: 9, height: 9, rx: 1.5 }], ['path', { d: 'M12 5v-.5A1.5 1.5 0 0 0 10.5 3h-6A1.5 1.5 0 0 0 3 4.5v6A1.5 1.5 0 0 0 4.5 12H5' }]],
  trash: [['path', { d: 'M4 6h12M8 6V4.5h4V6M5.5 6l.8 9.5a1.5 1.5 0 0 0 1.5 1.4h4.4a1.5 1.5 0 0 0 1.5-1.4L14.5 6' }]],
  copy: [['rect', { x: 7, y: 7, width: 9, height: 9, rx: 1.8 }], ['path', { d: 'M13 7V5.8A1.8 1.8 0 0 0 11.2 4H5.8A1.8 1.8 0 0 0 4 5.8v5.4A1.8 1.8 0 0 0 5.8 13H7' }]],
  vol: [['path', { d: 'M3.5 8v4h2.9l3.6 3V5L6.4 8z' }], ['path', { d: 'M13 7.2a4 4 0 0 1 0 5.6' }], ['path', { d: 'M15.2 5.2a7 7 0 0 1 0 9.6' }]],
  fit: [['path', { d: 'M3.5 7V4.5a1 1 0 0 1 1-1H7M13 3.5h2.5a1 1 0 0 1 1 1V7M16.5 13v2.5a1 1 0 0 1-1 1H13M7 16.5H4.5a1 1 0 0 1-1-1V13' }]],
  magnet: [['path', { d: 'M5 4v6a5 5 0 0 0 10 0V4h-3.5v6a1.5 1.5 0 0 1-3 0V4z' }], ['path', { d: 'M5 7h3.5M11.5 7H15' }]],
  monitor: [['rect', { x: 2.5, y: 3.5, width: 15, height: 10, rx: 1.8 }], ['path', { d: 'M10 13.5v3M7 16.5h6' }]],
  ok: [['circle', { cx: 10, cy: 10, r: 7.25 }], ['path', { d: 'M6.8 10.2l2.2 2.2 4.2-4.6' }]],
  check: [['path', { d: 'M5 10.5l3.2 3.2L15 6.8' }]],
  warn: [['path', { d: 'M10 3.5l7 12.5H3z' }], ['path', { d: 'M10 8.5v3.2M10 14h.01' }]],
  err: [['circle', { cx: 10, cy: 10, r: 7.25 }], ['path', { d: 'M7.7 7.7l4.6 4.6M12.3 7.7l-4.6 4.6' }]],
  info: [['circle', { cx: 10, cy: 10, r: 7.25 }], ['path', { d: 'M10 9v4.6' }], ['circle', { cx: 10, cy: 6.6, r: 0.5, fill: 'currentColor' }]],
  centreh: [['path', { d: 'M10 3v14M5 7h10M7 13h6' }]],
  centrev: [['path', { d: 'M3 10h14M7 5v10M13 7v6' }]],
  aleftitem: [['path', { d: 'M3.5 3v14' }], ['rect', { x: 6, y: 5, width: 10, height: 3.5, rx: 1 }], ['rect', { x: 6, y: 11.5, width: 6, height: 3.5, rx: 1 }]],
  arightitem: [['path', { d: 'M16.5 3v14' }], ['rect', { x: 4, y: 5, width: 10, height: 3.5, rx: 1 }], ['rect', { x: 8, y: 11.5, width: 6, height: 3.5, rx: 1 }]],
  atopitem: [['path', { d: 'M3 3.5h14' }], ['rect', { x: 5, y: 6, width: 3.5, height: 10, rx: 1 }], ['rect', { x: 11.5, y: 6, width: 3.5, height: 6, rx: 1 }]],
  abotitem: [['path', { d: 'M3 16.5h14' }], ['rect', { x: 5, y: 4, width: 3.5, height: 10, rx: 1 }], ['rect', { x: 11.5, y: 8, width: 3.5, height: 6, rx: 1 }]],
  rotate: [['path', { d: 'M15.5 10a5.5 5.5 0 1 1-1.6-3.9' }], ['path', { d: 'M14.5 3v3.5H11' }]],
  settings: [['path', { d: 'M3.5 6h8M14.5 6h2M3.5 14h2M8.5 14h8' }], ['circle', { cx: 13, cy: 6, r: 1.6 }], ['circle', { cx: 7, cy: 14, r: 1.6 }]],
};

/** An icon as an SVG element. @param {keyof typeof ICONS} name @param {number} [size] */
export function icon(name, size = 20) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', `sl-i${size === 16 ? ' s16' : size === 12 ? ' s12' : ''}`);
  for (const [tag, attrs] of ICONS[name] || []) {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    svg.append(e);
  }
  return svg;
}

/**
 * An element: h('button.sl-b.primary', { type: 'button', onclick }, 'Words', child...).
 * Attributes starting "on" are listeners; `dataset`/`style` objects are merged; `text` sets
 * textContent. Children: strings (as text), nodes, arrays, false/null (skipped).
 */
export function h(spec, attrs = {}, ...kids) {
  const [tag, ...classes] = spec.split('.');
  const e = document.createElement(tag || 'div');
  if (classes.length) e.className = classes.join(' ');
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(e.dataset, v);
    else if (k === 'style') Object.assign(e.style, v);
    else if (k === 'text') e.textContent = String(v);
    else if (k in e && typeof v !== 'string' && k !== 'list') e[k] = v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  add(e, kids);
  return e;
}
function add(e, kids) {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) add(e, k);
    else e.append(typeof k === 'string' || typeof k === 'number' ? document.createTextNode(String(k)) : k);
  }
}

/** A Windows 11 button. */
export function btn(words, { icon: ic, cls = '', title, onclick, label, kbd } = {}) {
  const b = h(`button.sl-b${cls ? `.${cls.split(' ').join('.')}` : ''}`, { type: 'button', title, 'aria-label': label, onclick });
  if (ic) b.append(icon(ic));
  if (words) b.append(cls.includes('ql') ? h('b', { text: words }) : document.createTextNode(words));
  if (kbd) b.append(h('kbd', { text: kbd }));
  return b;
}

/** A Windows 11 toggle switch (role switch). `onchange(on)`. */
export function toggle(on, onchange, { label = '', words = true } = {}) {
  const words2 = h('span');
  const t = h('button.sl-tog', { type: 'button', role: 'switch', 'aria-label': label }, words ? words2 : null, h('i'));
  const set = (v) => { t.setAttribute('aria-checked', String(Boolean(v))); words2.textContent = v ? 'On' : 'Off'; };
  set(on);
  t.addEventListener('click', () => { const v = t.getAttribute('aria-checked') !== 'true'; set(v); onchange(v); });
  t.set = set;
  return t;
}

/** A segmented group: [{ value, words?, icon?, title? }]. `onpick(value)`. */
export function seg(options, value, onpick, { wide = false, label = '' } = {}) {
  const g = h(`div.sl-seg${wide ? '.wide' : ''}`, { role: 'group', 'aria-label': label });
  const buttons = options.map((o) => {
    const b = h(`button${o.icon && !o.words ? '.icon' : ''}`, { type: 'button', title: o.title, 'aria-label': o.title || o.words, dataset: { v: String(o.value) } });
    if (o.icon) b.append(icon(o.icon, 16));
    if (o.words) b.append(document.createTextNode(o.words));
    b.addEventListener('pointerdown', (e) => { if (o.keepFocus) e.preventDefault(); });
    b.addEventListener('click', () => { onpick(o.value); });
    g.append(b);
    return b;
  });
  g.set = (v) => { for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.v === String(v))); };
  g.set(value);
  return g;
}

/** A slider with its number box. `onchange(n, done)` (done: the drag/typing finished). */
export function slider(value, { min, max, step = 1, unit = '', scale = 1, label = '' }, onchange) {
  const range = h('input.sl-range', { type: 'range', min: String(min), max: String(max), step: String(step), 'aria-label': label });
  const num = h('input', { type: 'number', min: String(min), max: String(max), step: String(step), 'aria-label': unit ? `${label} (${unit})` : label });
  const paint = () => { range.style.setProperty('--p', `${((Number(range.value) - min) / (max - min)) * 100}%`); };
  const set = (v) => {
    const shown = Math.round(Number(v) * scale / step) * step;
    range.value = String(shown);
    if (document.activeElement !== num) num.value = String(Math.round(shown * 1000) / 1000);
    paint();
  };
  range.addEventListener('input', () => { num.value = range.value; paint(); onchange(Number(range.value) / scale, false); });
  range.addEventListener('change', () => onchange(Number(range.value) / scale, true));
  num.addEventListener('change', () => {
    const n = Math.min(max, Math.max(min, Number(num.value)));
    if (!Number.isFinite(n)) { set(value); return; }
    range.value = String(n);
    paint();
    onchange(n / scale, true);
  });
  set(value);
  const wrap = h('div.sl-sl', {}, range, unit ? h('div.sl-nf.unit', {}, num, h('em', { text: unit })) : num);
  wrap.set = set;
  return wrap;
}

/** A number box with a short label inside ("X 160"). `onchange(n)` on Enter / leaving. */
export function numField(prefix, value, onchange, { min = -99999, max = 99999, step = 1, unit = '', label = prefix } = {}) {
  const input = h('input', { type: 'number', min: String(min), max: String(max), step: String(step), 'aria-label': label });
  input.value = String(value);
  input.addEventListener('change', () => {
    const n = Number(input.value);
    if (!Number.isFinite(n)) return;
    onchange(Math.min(max, Math.max(min, n)));
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  const wrap = h(`div.sl-nf${unit ? '.unit' : ''}`, {}, h('span', { text: prefix }), input, unit ? h('em', { text: unit }) : null);
  wrap.set = (v) => { if (document.activeElement !== input) input.value = String(v); };
  wrap.input = input;
  return wrap;
}

/** A select of [{ value, words }]. */
export function select(options, value, onchange, { label = '' } = {}) {
  const s = h('select', { 'aria-label': label });
  for (const o of options) s.append(h('option', { value: String(o.value), text: o.words }));
  s.value = String(value);
  s.addEventListener('change', () => onchange(s.value));
  s.set = (v) => { if (document.activeElement !== s) s.value = String(v); };
  return s;
}

/** The church's colours (site/cast/church/church.css), white and a picker for any other. */
export const PALETTE = [
  { value: '#f6f2ea', words: 'Cream' },
  { value: '#3a332a', words: 'Charcoal' },
  { value: '#b9a48e', words: 'Tan' },
  { value: '#344f3d', words: 'Green' },
  { value: '#eee3d7', words: 'Sand' },
  { value: '#8d7c69', words: 'Brown' },
  { value: '#ffffff', words: 'White' },
];

/** Colour swatches (+ any colour). `onpick(hex|null, done)`; `none` adds a "no colour" swatch. */
export function swatches(value, onpick, { none = false, label = 'Colour', keepFocus = false } = {}) {
  const g = h('div.sl-swatches', { role: 'group', 'aria-label': label });
  const all = [];
  const mk = (v, words, cls = '') => {
    const b = h(`button.sl-sw${cls}`, { type: 'button', title: words, 'aria-label': words, style: v ? { background: v } : {} });
    if (keepFocus) b.addEventListener('pointerdown', (e) => e.preventDefault());
    b.addEventListener('click', () => onpick(v, true));
    b.dataset.v = v || 'none';
    all.push(b);
    g.append(b);
  };
  if (none) mk(null, 'None', '.none');
  for (const c of PALETTE) mk(c.value, c.words);
  const pick = h('input', { type: 'color', 'aria-label': `Another ${label.toLowerCase()}` });
  pick.addEventListener('input', () => onpick(pick.value, false));
  pick.addEventListener('change', () => onpick(pick.value, true));
  const more = h('label.sl-sw.add', { title: 'Another colour' }, icon('plus', 16), pick);
  g.append(more);
  g.set = (v) => {
    const key = v || 'none';
    let hit = false;
    for (const b of all) { const on = b.dataset.v === key; b.setAttribute('aria-pressed', String(on)); hit = hit || on; }
    more.style.background = !hit && v ? v : '';
    more.style.borderStyle = !hit && v ? 'solid' : '';
    if (v && document.activeElement !== pick) pick.value = v;
  };
  g.set(value);
  return g;
}

/** The colour's name in words ("Cream · church colours"), or the code. */
export function colourWords(v) {
  const c = PALETTE.find((p) => p.value === v);
  if (!v) return 'None';
  return c ? `${c.words} · church colours` : v.toUpperCase();
}

/** A Windows flyout menu at a point or under an element; closes on a pick, Esc or a click away. */
export function openMenu(at, entries, { onclose, root = document.body } = {}) {
  closeMenus();
  const m = h('div.sl-menu', { role: 'menu' });
  const cleanup = [];
  for (const e of entries) {
    if (e === '-') { m.append(h('div.msep', { role: 'separator' })); continue; }
    if (e.label) { m.append(h('div.mlab', { text: e.label })); continue; }
    const b = h(`button${e.danger ? '.danger' : ''}`, { type: 'button', role: 'menuitem', disabled: e.disabled || undefined }, e.icon ? icon(e.icon) : null, e.words, e.kbd ? h('kbd', { text: e.kbd }) : null, e.end ? h('span.end', { text: e.end }) : null, e.sub ? icon('chevr', 16) : null);
    if (e.sub) b.setAttribute('aria-haspopup', 'true');
    b.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (e.sub) { e.sub(b); return; }
      close();
      e.run && e.run();
    });
    if (e.hover) b.addEventListener('pointerenter', () => e.hover(b));
    m.append(b);
  }
  root.append(m);
  place(m, at);
  const away = (ev) => { if (!m.contains(ev.target) && !(ev.target.closest && ev.target.closest('.sl-lp'))) close(); };
  const key = (ev) => {
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); }
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      const items = [...m.querySelectorAll('button:not([disabled])')];
      const i = items.indexOf(document.activeElement);
      items[(i + (ev.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
      ev.preventDefault();
      ev.stopPropagation();
    }
  };
  setTimeout(() => document.addEventListener('pointerdown', away, true), 0);
  document.addEventListener('keydown', key, true);
  cleanup.push(() => document.removeEventListener('pointerdown', away, true), () => document.removeEventListener('keydown', key, true));
  function close() {
    if (!m.isConnected) return;
    m.remove();
    for (const c of cleanup) c();
    for (const lp of document.querySelectorAll('.sl-lp')) lp.remove();
    onclose && onclose();
  }
  m.close = close;
  openMenus.add(m);
  m.querySelector('button:not([disabled])')?.focus({ preventScroll: true });
  return m;
}
const openMenus = new Set();
export function closeMenus() {
  for (const m of openMenus) m.close();
  openMenus.clear();
}

/** Place a floating element by an anchor element (below, or above when there is no room) or at a point. */
export function place(el, at) {
  const W = innerWidth;
  const H = innerHeight;
  const w = el.offsetWidth;
  const ht = el.offsetHeight;
  let x;
  let y;
  if (at instanceof Element) {
    const r = at.getBoundingClientRect();
    if (el.classList.contains('side')) { x = r.right + 4; y = r.top - 4; if (x + w > W - 8) x = r.left - w - 4; }
    else { x = r.left; y = r.bottom + 4; if (y + ht > H - 8) y = r.top - 4 - ht; }
  } else { x = at.x; y = at.y; }
  el.style.left = `${Math.max(8, Math.min(x, W - w - 8))}px`;
  el.style.top = `${Math.max(8, Math.min(y, H - ht - 8))}px`;
}

/**
 * A modal dialog (ContentDialog). Returns { el, body, foot, close }. Esc and the smoke close it
 * unless `sticky`. Focus is kept inside while it is open.
 */
export function dialog({ title, width = 560, sticky = false, onclose, label } = {}) {
  closeMenus();
  const smoke = h('div.sl-smoke.sl-root');
  const body = h('div.dbody');
  const foot = h('div.dfoot');
  const el = h('div.sl-dlg.sl-root', { role: 'dialog', 'aria-modal': 'true', 'aria-label': label || title, style: { '--w': `${width}px` } }, body, foot);
  el.style.setProperty('--w', `${width}px`);
  if (title) body.append(h('h2', { text: title }));
  const before = document.activeElement;
  document.body.append(smoke, el);
  const key = (e) => {
    if (e.key === 'Escape' && !sticky) { e.preventDefault(); e.stopPropagation(); close(); }
    if (e.key === 'Tab') {
      const f = [...el.querySelectorAll('button:not([disabled]), input:not([disabled]), select, textarea, a[href], [tabindex="0"]')].filter((x) => x.offsetParent !== null);
      if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
    e.stopPropagation();
  };
  el.addEventListener('keydown', key);
  const esc = (e) => { if (e.key === 'Escape' && !sticky && el.isConnected) { e.preventDefault(); e.stopPropagation(); close(); } };
  document.addEventListener('keydown', esc, true);
  if (!sticky) smoke.addEventListener('click', () => close());
  let closed = false;
  function close(result) {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', esc, true);
    smoke.remove();
    el.remove();
    if (before && before.isConnected && before.focus) before.focus({ preventScroll: true });
    onclose && onclose(result);
  }
  return { el, body, foot, close, set sticky(v) { sticky = v; } };
}

/** "Are you sure?" as a dialog. Resolves true for the first (confirming) choice. */
export function confirmBox({ title, words, yes = 'Delete', no = 'Cancel', danger = true }) {
  return new Promise((resolve) => {
    let answer = false;
    const d = dialog({ title, width: 460, onclose: () => resolve(answer) });
    if (words) d.body.append(h('p', { text: words }));
    const y = btn(yes, { cls: danger ? 'primary' : 'primary', onclick: () => { answer = true; d.close(); } });
    const n = btn(no, { onclick: () => d.close() });
    d.foot.append(y, n);
    n.focus();
  });
}
