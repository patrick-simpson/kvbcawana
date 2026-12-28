'use strict';
// For the tests of the setup pages (window-setup*.test.cjs): a made-up computer, and a person's hands on the
// window. The computer answers what window.kvbc.setup answers (src/setup-wizard.js), in its sentences. No
// Windows, no printer and no internet: what is "saved" is saved in here and nowhere else. Every name is made up.
const assert = require('node:assert/strict');
const { told } = require('./window-states.cjs');
const { offAfterHours, settingsForScreen } = require('../src/display/settings');

const PASS = 'blue-canoe';
const HOURS = { start: '16:00', end: '20:00' };
const D450 = { name: 'D450 BT', kind: 'label', likely: true };
const PRINTERS = [D450, { name: 'HP LaserJet 400', kind: 'sheet', likely: false }, { name: 'Fax', kind: 'other', likely: false }, { name: 'Microsoft Print to PDF', kind: 'other', likely: false }];
const DESK = { id: 1, n: 1, label: 'Desk', size: '1920 x 1080', primary: true };
const LOBBY_TV = { id: 7, n: 2, label: 'Lobby TV', size: '1920 x 1080', primary: false };

/**
 * @param {Record<string, any>} [is]   what is different: any key of kvbc.setup.state(), `printers`, or `refuse`
 *                                     (a sentence: save() and finish() say no with it)
 */
function computer({ printers = PRINTERS, refuse = '', ...is } = {}) {
  const pc = {
    PASS, printers, refuse, saved: /** @type {any[]} */ ([]), finished: /** @type {any} */ (null), identified: 0, half: '',
    is: {
      first: false, roles: { print: true, display: true }, name: 'Check-in desk', suggestedName: '', signedIn: 'in',
      printerName: 'D450 BT', checkinUrl: 'https://awana.example.org/checkin', screen: 'lobby', castOn: false,
      screens: ['lobby', 'projector', 'journey', 'classroom'].map((id) => ({ id, hours: id === 'classroom' ? { start: '17:00', end: '20:00' } : HOURS, offAfterClub: id === 'classroom', offAt: settingsForScreen({ screen: 'lobby' }, id).shutdown.at })),
      monitors: [DESK, LOBBY_TV], monitorId: 7, monitorGone: false, hours: HOURS, offAfterClub: false, offAt: '20:15', launchOnBoot: true, ...is,
    },
    state: async () => structuredClone(pc.is),
    printersNow: async () => pc.printers.map((p) => ({ ...p, chosen: p.name === pc.is.printerName })),
    async signIn(passphrase) {
      if (passphrase !== PASS) return { ok: false, say: 'That is not the passphrase. 2 tries left.' };
      if (pc.half) return { ok: false, say: pc.half };
      pc.is.signedIn = 'in';
      return { ok: true, say: pc.is.first ? 'That is the right passphrase.' : 'Signed in.' };
    },
    async save(patch) {
      pc.saved.push(patch);
      if (pc.refuse) return { ok: false, say: pc.refuse, restarts: false, state: await pc.state() };
      const stops = patch.print === false && pc.is.roles.print;
      if ('print' in patch) pc.is.roles = { ...patch }; else Object.assign(pc.is, patch);
      if ('monitorId' in patch) pc.is.monitorGone = false;
      if ('hours' in patch) pc.is.offAt = offAfterHours({ hours: pc.is.hours, shutdown: { enabled: true, at: pc.is.offAt } }).shutdown.at;
      return { ok: true, say: stops ? 'Saved. The app closes now and opens again by itself.' : 'Saved.', restarts: stops, state: await pc.state() };
    },
    async finish(choices) {
      pc.finished = choices;
      if (pc.refuse) return { ok: false, say: pc.refuse };
      const { print, display, ...rest } = choices;
      Object.assign(pc.is, rest, { first: false, roles: { print, display } });
      return { ok: true, say: 'This computer is set up.' };
    },
  };
  return pc;
}

/** A computer nobody has set up. */
const newComputer = (is = {}) => computer({ first: true, roles: { print: false, display: false }, name: '', signedIn: 'out', printerName: '', monitorId: null, ...is });

const words = (node) => node.textContent.replace(/\u2060/g, '').replace(/\u00a0/g, ' ');
/** A thing made in the page's own scripts, as one of ours: deepEqual tells them apart. */
const plain = (value) => JSON.parse(JSON.stringify(value));

/** The window of `pc` at one of its setup pages, with what a person can do on it. */
async function setUp(pc, page = 'setup', card = '', how = {}) {
  const w = await require('./window-world.cjs').openWindow({ pc, ...how });
  const { print, display } = pc.is.roles;
  await w.state(told(pc.is.first ? 'both:hello' : `${print && display ? 'both' : print ? 'print' : 'tv'}:${print ? 'ready' : 'up'}`));
  await w.turn(page, card);
  /** Anything on the page by its data-key. */
  const key_ = (key) => w.page().all.find((node) => node.attrs['data-key'] === key);
  return {
    ...w, key_,
    at: () => w.doc.body.getAttribute('data-page'),
    title: () => words(w.page().querySelector('h1')),
    all: () => words(w.page()),
    /** The line on the page, and the role of the place that says it to a screen reader (null: nothing says it). */
    told: () => {
      const line = w.page().querySelector('.told');
      const heard = line && ['alarm', 'news'].map((id) => w.doc.getElementById(id)).find((place) => words(place) === words(line));
      return line && { say: words(line), role: heard ? heard.getAttribute('role') : null };
    },
    chosen: () => w.page().querySelectorAll('input').filter((node) => node.checked && node.getAttribute('name') === 'pick').map((node) => node.getAttribute('value')),
    pick: async (value) => { const node = key_(`pick ${value}`); assert.ok(node, `no "${value}" on: ${words(w.page())}`); node.checked = node.getAttribute('type') === 'radio' || !node.checked; await node.press('change'); },
    type: async (key, text) => { key_(key).value = text; await key_(key).press('input'); },
    send: () => w.page().querySelector('form').press('submit'),
    enter: (more = {}) => w.page().querySelector('main').press('keydown', { key: 'Enter', target: w.page().querySelector('h1'), ...more }),
    row: (q) => w.page().querySelector('.rows').querySelectorAll('button').find((b) => b.getAttribute('data-key') === q),
  };
}

/** Answer the questions of a new computer, as far as the page `stop`. Gives the pages it went over. */
async function answers(w, { jobs = ['print', 'display'], stop = 'check', passphrase = PASS } = {}) {
  const how = {
    does: async () => { for (const job of jobs) await w.pick(job); },
    sign: () => (passphrase ? w.type('passphrase', passphrase) : w.press('Skip for now')),
    name: () => w.press('Lobby'),
    printer: () => w.pick('D450 BT'),
    screen: () => (w.key_('pick lobby') ? w.pick('lobby') : null),
    tv: () => w.pick('7'),
    hours: () => null,
    off: () => w.pick('yes'),
  };
  const seen = [];
  while (w.at() !== stop) {
    const page = w.at();
    assert.ok(how[page] && !seen.includes(page), `stuck at ${page}: ${JSON.stringify(w.told())}`);
    seen.push(page);
    await how[page]();
    if (w.at() === page) await w.send();
  }
  return seen;
}

module.exports = { computer, newComputer, setUp, answers, words, plain, PRINTERS, DESK, LOBBY_TV };
