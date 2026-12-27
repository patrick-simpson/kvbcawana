'use strict';
// A stand-in browser for the one window's page (window-page.test.cjs): the page's REAL scripts, in the
// order index.html names them, over as much of a page as they use. Nothing has a size here, no window opens
// and nothing of the app runs: what the page is told and what each press answers come from the test.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { computer } = require('./window-computer.cjs');

const WINDOW = path.join(__dirname, '..', 'static', 'window');
const read = (file) => fs.readFileSync(path.join(WINDOW, file), 'utf8');

/** One selector: tag, .class, #id, [attr] or [attr="value"], together or alone. */
function matches(node, selector) {
  const parts = selector.match(/^[\w-]+|[.#][\w-]+|\[[\w-]+(?:="[^"]*")?\]/g) || [];
  return parts.every((part) => {
    if (part[0] === '.') return node.className.split(' ').includes(part.slice(1));
    if (part[0] === '#') return node.attrs.id === part.slice(1);
    if (part[0] === '[') { const [, name, , value] = /^\[([\w-]+)(="([^"]*)")?\]$/.exec(part); return name in node.attrs && (value === undefined || node.attrs[name] === value); }
    return node.tag === part;
  });
}

class Node_ {
  constructor(tag, doc) {
    Object.assign(this, { tag, doc, attrs: {}, kids: [], words: '', html: '', on: {}, parent: null, value: '', checked: false, offsetHeight: 0, offsetWidth: 0, offsetLeft: 0 });
    // Node prints a whole element when a test about it fails. Following these three from element to element it
    // never ends: one failed test took 70 GB of memory (Dec 25 2026). Hidden, it prints the one element.
    for (const key of ['doc', 'parent', 'kids']) Object.defineProperty(this, key, { value: this[key], writable: true, enumerable: false });
    this.style = { setProperty(name, value) { this[name] = value; } };
    this.dataset = new Proxy(this.attrs, {
      get: (attrs, key) => attrs[`data-${String(key)}`],
      set: (attrs, key, value) => { attrs[`data-${String(key)}`] = String(value); return true; },
    });
  }
  get className() { return this.attrs.class || ''; }
  get children() { return this.kids.filter((k) => k.tag !== '#text'); }
  get firstElementChild() { return this.children[0] || null; }
  get textContent() { return this.words + this.kids.map((k) => k.textContent).join(''); }
  set textContent(words) { this.replaceChildren(words); }
  /** Our own drawings: kept as text, and the one part of them a script looks for. */
  set innerHTML(html) {
    this.replaceChildren(this.doc.createElement('svg'));
    this.html = html;
    if (html.includes('data-name')) { this.kids[0].attrs['data-name'] = ''; }
  }
  insertAdjacentHTML(_where, html) { this.html += html; }
  setAttribute(name, value) { this.attrs[name] = String(value); if (name === 'value') this.value = String(value); }
  getAttribute(name) { return name in this.attrs ? this.attrs[name] : null; }
  addEventListener(name, fn) { (this.on[name] ||= []).push(fn); }
  take(more) {
    return more.map((k) => {
      const node = k instanceof Node_ ? k : Object.assign(new Node_('#text', this.doc), { words: String(k) });
      if (node.parent) node.parent.kids = node.parent.kids.filter((x) => x !== node);
      node.parent = this;
      return node;
    });
  }
  append(...more) { this.kids.push(...this.take(more)); }
  prepend(...more) { this.kids.unshift(...this.take(more)); }
  replaceChildren(...more) { for (const k of this.kids) k.parent = null; this.kids = []; this.words = ''; this.append(...more); }
  contains(node) { for (let n = node; n; n = n.parent) if (n === this) return true; return false; }
  closest(selector) { for (let n = this; n; n = n.parent) if (matches(n, selector)) return n; return null; }
  focus() { this.doc.activeElement = this; }
  scrollIntoView() { this.doc.scrolledTo = this; }
  get all() { return this.kids.flatMap((k) => [k, ...k.all]); }
  querySelectorAll(selector) {
    const [last, ...above] = selector.trim().split(/\s+/).reverse();
    return this.all.filter((n) => n.tag !== '#text' && matches(n, last) && above.every((one) => n.parent && n.parent.closest(one)));
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  async press(name = 'click', more = {}) { for (const fn of this.on[name] || []) await fn({ target: this, preventDefault() {}, ...more }); await settle(); }
  click() { return this.press(); }
}
const settle = () => new Promise((r) => { setImmediate(() => setImmediate(r)); });

/** The page's own elements, from index.html: nesting, classes and ids are all the scripts look at. */
function build(html, doc) {
  const NO_END = ['img', 'meta', 'link', 'path'];
  const open = [doc.body];
  for (const [, end, tag, attrs, closed] of html.slice(html.indexOf('<body'), html.indexOf('<script')).matchAll(/<\/([\w-]+)>|<([\w-]+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*(\/?)>/g)) {
    if (tag === 'body') continue;
    if (end) { open.pop(); continue; }
    const node = doc.createElement(tag);
    for (const [, name, value = ''] of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) node.setAttribute(name, value);
    open.at(-1).append(node);
    if (!closed && !NO_END.includes(tag)) open.push(node);
  }
}

/** The scripts of index.html, in its order. */
const scripts = () => [...read('index.html').matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);

/**
 * Open the page.
 * @param {{ act?: (name: string, value: any) => any, signIn?: (passphrase: string) => any, owner?: () => any, save?: (patch: any) => any, pc?: any, motion?: boolean }} [how]
 *   `pc`: the computer that the setup pages are about (window-computer.cjs)
 *   `motion`: this person has not asked for less motion. `did.moves` counts each small move that was started.
 */
async function openWindow(how = {}) {
  const doc = /** @type {any} */ ({ createElement: (tag) => { const node = new Node_(tag, doc); if (how.motion) node.animate = () => { did.moves += 1; }; return node; }, on: {}, addEventListener(name, fn) { (doc.on[name] ||= []).push(fn); }, fonts: { load: async () => [] }, activeElement: null, hidden: false });
  const did = { acts: [], signIns: [], saves: [], ready: 0, moves: 0 };
  doc.body = new Node_('body', doc);
  build(read('index.html'), doc);
  doc.querySelector = (selector) => doc.body.querySelector(selector);
  doc.getElementById = (id) => doc.body.querySelector(`#${id}`);
  const pc = how.pc || computer();
  const told = {};
  const kvbc = {
    ready: () => { did.ready += 1; }, onState: (fn) => { told.state = fn; }, onPage: (fn) => { told.page = fn; },
    act: async (...asked) => { did.acts.push(asked); return how.act ? how.act(...asked) : { ok: true, say: '', page: '', card: '' }; },
    owner: async () => (how.owner ? how.owner() : { rows: [], startWithWindows: 'off', fullReset: '', checkinUrl: '' }),
    setup: {
      state: () => pc.state(), printers: () => pc.printersNow(), finish: (choices) => pc.finish(choices), identify: async () => { pc.identified += 1; },
      signIn: async (passphrase) => { did.signIns.push(passphrase); return (how.signIn || pc.signIn)(passphrase); },
      save: async (patch) => { did.saves.push(patch); return (how.save || pc.save)(patch); },
    },
  };
  const onWindow = {};
  const window = { kvbc, innerWidth: 920, innerHeight: 640, addEventListener(name, fn) { (onWindow[name] ||= []).push(fn); } };
  const context = vm.createContext({
    window, document: doc, matchMedia: () => ({ matches: !how.motion }), console,
    fetch: async (url) => ({ json: async () => JSON.parse(fs.readFileSync(path.join(WINDOW, url), 'utf8')) }),
  });
  for (const file of scripts()) vm.runInContext(read(file), context, { filename: file });
  await settle();
  const page = () => doc.getElementById('pages');
  const button = (words) => page().querySelectorAll('button').concat(doc.querySelector('.top').querySelectorAll('button')).find((b) => b.textContent === words) || null;
  return {
    doc, did, page, button,
    state: async (state) => { told.state(state); await settle(); },
    turn: async (name, card = '') => { told.page({ page: name, card }); await settle(); },
    press: async (words) => { const b = button(words); if (!b) throw new Error(`no button "${words}" on the page: ${page().textContent}`); await b.click(); },
    resize: (width, height) => { Object.assign(window, { innerWidth: width, innerHeight: height }); for (const fn of onWindow.resize || []) fn(); },
    /** The window is minimized, or something stands in front of all of it; then it is back. */
    hide: async () => { for (const hidden of [true, false]) { doc.hidden = hidden; for (const fn of doc.on.visibilitychange || []) fn(); } await settle(); },
    key: async (key) => { for (const fn of doc.on.keydown || []) fn({ key }); await settle(); },
    /** Something the scripts made, by its name (const and let are not on the context itself). */
    get: (name) => vm.runInContext(name, context),
  };
}

module.exports = { openWindow, scripts, read, WINDOW };
