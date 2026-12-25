// The small parts every page of the window is made of: an element, a button, a mark, a row, numbered
// steps. Loaded before the pages. Words are always set as text, never as HTML, so nothing that comes from
// outside (the TV's name, this computer's name) can ever be anything but words.
'use strict';

/**
 * Make one element. Attributes: `class`, `click` (what a press does) and plain HTML ones; `null` and
 * `false` are left out.
 * @param {string} tag
 * @param {Record<string, any>} [attrs]
 * @param {...any} kids   elements or words; null, false and '' are left out
 */
function el(tag, attrs = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (name === 'click') node.addEventListener('click', value);
    else if (value !== null && value !== undefined && value !== false) node.setAttribute(name, value === true ? '' : String(value));
  }
  node.append(...kids.flat().filter((kid) => kid !== null && kid !== undefined && kid !== false && kid !== ''));
  return node;
}

/** An element whose inside is one of our own drawings (art.js, never anything from outside). */
function drawing(tag, attrs, svg) {
  const node = el(tag, { 'aria-hidden': 'true', ...attrs });
  node.innerHTML = svg;
  return node;
}

// The mark beside a line: a shape and a color, never color alone.
const RING = (color, inside) => `<svg viewBox="0 0 30 30"><circle cx="15" cy="15" r="15" fill="${color}"/>${inside}</svg>`;
const LINE = 'fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"';
const MARKS = Object.freeze({
  ready: RING('#277A43', `<path d="M8.6 15.6 13 20l8.6-10" ${LINE}/>`),
  working: RING('#34569A', '<g fill="#fff"><circle cx="7.6" cy="15" r="2.6"/><circle cx="15" cy="15" r="2.6"/><circle cx="22.4" cy="15" r="2.6"/></g>'),
  waiting: RING('#5A6478', `<path d="M9 15h12" ${LINE}/>`),
  look: '<svg viewBox="0 0 30 30"><path d="M15 1.5 29.5 27a1.5 1.5 0 0 1-1.3 2.2H1.8A1.5 1.5 0 0 1 .5 27Z" fill="#FCB614"/><path d="M15 10.5v8" stroke="#231F20" stroke-width="3.6" stroke-linecap="round"/><circle cx="15" cy="24" r="2.2" fill="#231F20"/></svg>',
  stopped: '<svg viewBox="0 0 30 30"><path d="M9.2 0h11.6L30 9.2v11.6L20.8 30H9.2L0 20.8V9.2Z" fill="#B82B32"/><path d="M15 7v9.5" stroke="#fff" stroke-width="4.2" stroke-linecap="round"/><circle cx="15" cy="22.6" r="2.5" fill="#fff"/></svg>',
  unknown: RING('#5A6478', '<g fill="#fff"><circle cx="7.6" cy="15" r="2.6"/><circle cx="15" cy="15" r="2.6"/><circle cx="22.4" cy="15" r="2.6"/></g>'),
  ask: RING('#34569A', '<path d="M10.6 11.2a4.5 4.5 0 1 1 6.6 4c-1.5.9-2.2 1.6-2.2 3.1" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/><circle cx="15" cy="23.2" r="2.1" fill="#fff"/>'),
});
/** @param {string} name   one of MARKS */
const mark = (name) => drawing('span', { class: 'mark' }, MARKS[name] || MARKS.unknown);

/**
 * A button. `look`: '' white, 'main' yellow, 'pill' edged in navy (on the sky), 'small', 'big'; more than one with a space.
 * `key` tells one button from another, so the keyboard stays on it when its page is drawn again.
 */
const button = (label, press, { look = '', key = label, ...more } = {}) =>
  el('button', { type: 'button', class: `btn ${look}`.trim(), 'data-key': key, click: press, ...more }, el('span', {}, label));

/** Words in which "sign-in" and "tap +" are never broken over two lines. */
const whole = (text) => (typeof text === 'string' ? text.replace(/(\w)-(\w)/g, '$1-\u2060$2').replace(/ \+/g, '\u00a0+') : text);

/** The quietest button: underlined words. */
const link = (label, press, { key = label, ...more } = {}) => el('button', { type: 'button', class: 'link', 'data-key': key, click: press, ...more }, label);

/** One line about one job: its mark, its name, what is so, and its button if it has one. */
const jobRow = (level, job, text, press) => el('li', { class: 'job', 'data-level': level },
  mark(level), el('p', {}, el('b', {}, `${job}:`), ' ', el('span', {}, text)), press);

/** Numbered steps. Each is words, or a list of words and buttons. */
const steps = (list, look = '') => el('ol', { class: `steps ${look}`.trim() },
  list.map((step, i) => el('li', {}, el('span', { class: 'n', 'aria-hidden': 'true' }, String(i + 1)), el('div', {}, el('p', {}, (Array.isArray(step) ? step : [step]).map(whole))))));

/** What came of a press: quiet when it worked, red with its own mark when it did not. Null when there is nothing to say. */
function told(answer) {
  if (!answer || !answer.say) return null;
  return el('p', { class: 'told', 'data-ok': answer.ok ? 'yes' : 'no', role: answer.ok ? 'status' : 'alert' }, mark(answer.ok ? 'ready' : 'stopped'), el('span', {}, answer.say));
}

/**
 * The window's pages, by name. Each page-*.js file adds one or more: Pages.name = { layout, open }.
 *   layout   'home', 'side' or 'strip' (stage.js), or a function of the card that gives one
 *   open(app, card)  makes the page and gives { root, show, changed(state), tell(answered), left() }:
 *              root      its element
 *              show      for 'side': the thing that stands beside it ('printer', 'tv', 'sheet', 'lock', 'laptop')
 *              changed   called with every new state, and once at the start. May be left out.
 *              tell      called when a press somewhere else turned the window here and has something to say,
 *                        { ok, say }: show it with told(). May be left out.
 *              left      called when the person goes to another page. May be left out.
 *              away      called when the window is hidden or minimized. May be left out.
 * `app` is window.js's: { state, kvbc, go(page, card), act(name, value), signIn(passphrase), fit() }.
 * @type {Record<string, { layout: string | ((card: string) => string), open: (app: any, card: string) => any }>}
 */
const Pages = {};
