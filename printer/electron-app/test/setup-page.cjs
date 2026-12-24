'use strict';
// A stand-in browser for the setup wizard's page (setup-page.test.cjs): the page's REAL script
// (static/setup.html) runs against a small copy of its own elements, only as much of a page as
// it uses. No window opens and nothing of the app runs: every answer comes from the test.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const NO_END = new Set(['meta', 'link', 'input', 'img', 'br']);

class El {
  constructor(tag) { Object.assign(this, { tag, attrs: {}, kids: [], text: '', on: {}, className: '', hidden: false, disabled: false, checked: false, typed: '', type: '', placeholder: '' }); }
  get dataset() { return { step: this.attrs['data-step'] }; }
  get options() { return this.all((x) => x.tag === 'option'); }
  // A list shows its first line until one of its own is chosen; anything else leaves it empty.
  get value() { return this.tag === 'select' ? this.typed ?? '' : this.typed; }
  set value(v) { this.typed = this.tag === 'select' && !this.options.some((o) => o.typed === String(v)) ? '' : String(v); }
  get textContent() { return this.text + this.kids.map((k) => k.textContent).join(''); }
  set textContent(t) { this.kids = []; this.text = String(t); }
  set innerHTML(html) { this.kids = parse(html).kids; }
  append(...more) {
    for (const k of more) this.kids.push(k);
    if (this.tag === 'select' && !this.typed) this.typed = this.options[0].typed;
  }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(name, f) { (this.on[name] ||= []).push(f); }
  focus() {}
  /** Everything inside that `is` likes, in the page's order. @param {(x: El) => boolean} is @returns {El[]} */
  all(is) { return this.kids.flatMap((k) => [...(is(k) ? [k] : []), ...k.all(is)]); }
  querySelectorAll(selector) {
    const [, tag, cls, key, , val, checked] = /^(\w+)?(?:\.([\w-]+))?(?:\[([\w-]+)(="([^"]*)")?\])?(:checked)?$/.exec(selector);
    return this.all((x) => (!tag || x.tag === tag) && (!cls || x.className.split(' ').includes(cls))
      && (!key || (key in x.attrs && (val === undefined || x.attrs[key] === val))) && (!checked || x.checked));
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

function parse(html) {
  const root = new El('root');
  const open = [root];
  for (const [, comment, end, tag, attrs, text] of html.matchAll(/(<!--[\s\S]*?-->|<!doctype[^>]*>)|<\/(\w+)>|<(\w+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*>|([^<]+)/gi)) {
    if (comment) continue;
    if (end) open.pop();
    else if (tag) {
      const el = new El(tag);
      for (const [, k, v = ''] of attrs.matchAll(/([\w-]+)(?:="([^"]*)")?/g)) el.attrs[k] = v;
      Object.assign(el, { className: el.attrs.class || '', hidden: 'hidden' in el.attrs, checked: 'checked' in el.attrs, type: el.attrs.type || '' });
      open.at(-1).kids.push(el);
      if (!NO_END.has(tag)) open.push(el);
    } else if (text.trim()) {
      const t = new El('#text');
      t.text = text;
      open.at(-1).kids.push(t);
    }
  }
  return root;
}

/**
 * Opens the wizard's page.
 * @param {{ state?: object, signIn?: (passphrase: string) => object }} how  `state`: what main.js tells it, over a plain computer with a screen
 */
async function openSetup(how = {}) {
  const html = fs.readFileSync(path.join(__dirname, '..', 'static', 'setup.html'), 'utf8');
  const [, script] = /<script>([\s\S]*)<\/script>/.exec(html);
  const page = parse(html.slice(html.indexOf('<body>'), html.indexOf('<script>')));
  const did = { signIns: [], finished: [] };
  const state = {
    version: '0.0.0', hostname: 'DESK-PC', roles: { print: false, display: true, name: 'Lobby' },
    config: { printerName: '', checkinUrl: '', launchOnBoot: true },
    display: { settings: { screen: 'lobby', hours: { start: '16:00', end: '20:00' } }, monitorId: 2, monitorGone: false },
    screens: [{ id: 'lobby', name: 'Lobby check-in signage' }, { id: 'projector', name: 'Projector' }],
    monitors: [{ id: 1, n: 1, label: 'Laptop', size: '1920 x 1080', primary: true }, { id: 2, n: 2, label: 'LobbyTV', size: '1920 x 1080' }],
    sync: { signedIn: true }, ...how.state,
  };
  const kvbcSetup = {
    state: async () => state, printers: async () => [], identify: async () => {}, close() {},
    signIn: async (passphrase) => { did.signIns.push(passphrase); return how.signIn ? how.signIn(passphrase) : { ok: true }; },
    finish: async (choices) => { did.finished.push(choices); return { ok: true }; },
  };
  const document = {
    getElementById: (id) => page.all((x) => x.attrs.id === id)[0] || null,
    createElement: (tag) => new El(tag),
    querySelector: (s) => page.querySelector(s), querySelectorAll: (s) => page.querySelectorAll(s),
  };
  vm.runInNewContext(script, { window: { kvbcSetup }, document, setTimeout: (f) => setImmediate(f), Number, String, Boolean, Math });
  const settle = () => new Promise((r) => setTimeout(r, 5));
  await settle();
  const $ = document.getElementById;
  const send = async (el, name, event = {}) => { for (const f of el.on[name] || []) f({ preventDefault() {}, ...event }); await settle(); };
  return {
    $, did,
    /** The step now on the page. */
    step: () => page.querySelectorAll('[data-step]').find((s) => !s.hidden).dataset.step,
    click: (id) => send($(id), 'click'),
    type: (id, words) => { $(id).value = words; return send($(id), 'input'); },
    enter: (id) => send($(id), 'keydown', { key: 'Enter' }),
    choose: (id, value) => { $(id).value = value; return send($(id), 'change'); },
    monitors: () => page.querySelectorAll('input[name="monitor"]'),
    summary: () => Object.fromEntries($('summary').kids.map((li) => li.kids.map((k) => k.textContent))),
  };
}

module.exports = { openSetup };
