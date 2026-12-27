'use strict';
// Made-up facts for the window's tests: a computer that prints and runs the lobby TV on a good club night,
// and one patch for every state of src/answer.js. Used by window-scene.test.cjs and window-page.test.cjs.
const { answer } = require('../src/answer');
const { scene } = require('../src/window-scene');
const { nothingKnown, NOT_KNOWN } = require('../src/window-facts');

const MIN = 60 * 1000;
const NOW = Date.UTC(2027, 0, 6, 23, 15); // Wednesday, January 6, 2027, 6:15 pm at the church

/** `patches`: { part: { fact: value } }, each over the one before. */
function facts(...patches) {
  const f = nothingKnown(NOW);
  const base = {
    computer: { setUp: 'yes', name: 'Check-in desk', tags: 'yes', screen: 'yes', version: '13.0.0' },
    server: { state: 'running', gaveUp: 'no' }, signIn: { tags: 'in', app: 'in' }, station: { state: 'taking' }, internet: { state: 'ok' },
    printer: { name: 'D450 BT', state: 'ok', lookedAt: NOW - 30000, ageMs: 30000, fixing: 'no' },
    labels: { printing: 'no', waiting: 0, check: 0, failing: 'no', today: 12, lastAt: NOW - MIN, practice: 'no' },
    children: { count: 84, readAt: NOW - 24 * 60 * MIN },
    screen: { id: 'lobby', cast: 'no', from: 16 * 60, until: 20 * 60, tvName: 'LG TV', up: 'yes', why: 'schedule', tv: 'there', page: 'ok' },
    update: { state: 'up to date' },
    night: { today: 'yes', phase: 'check-in', next: '2027-01-06', date: '2027-01-06', minutes: 18 * 60 + 15 },
  };
  for (const from of [base, ...patches]) for (const [k, v] of Object.entries(from)) Object.assign(f[k], v);
  return f;
}
const merge = (...patches) => patches.reduce((a, p) => { for (const [k, v] of Object.entries(p)) a[k] = { ...a[k], ...v }; return a; }, {});

const PRINT_ONLY = { computer: { screen: 'no' }, screen: { id: NOT_KNOWN, up: NOT_KNOWN } };
const TV_ONLY = {
  computer: { tags: 'no' }, server: { state: NOT_KNOWN }, signIn: { tags: NOT_KNOWN }, station: { state: NOT_KNOWN }, printer: { name: NOT_KNOWN, state: NOT_KNOWN, lookedAt: NOT_KNOWN, ageMs: NOT_KNOWN },
  labels: { printing: NOT_KNOWN, waiting: NOT_KNOWN, check: NOT_KNOWN, failing: NOT_KNOWN, today: NOT_KNOWN, lastAt: NOT_KNOWN, practice: NOT_KNOWN }, children: { count: NOT_KNOWN, readAt: NOT_KNOWN },
};
const QUIET = { night: { today: 'no', phase: 'another day', next: '2027-01-13', date: '2027-01-07', minutes: 600 } };
const out = (state) => ({ internet: { state, since: NOW - 3 * MIN, lastTry: NOW - 1000 } });
const GONE = out('gone');

/** One patch for each state id of src/answer.js that can speak, and a few that only show in a row. */
const ONE = {
  ready: {},
  printing: { labels: { printing: 'yes', today: NOT_KNOWN } },
  printingcount: { labels: { printing: 'yes' } },
  checking: { printer: { state: NOT_KNOWN, lookedAt: NOT_KNOWN, ageMs: NOT_KNOWN }, internet: { state: NOT_KNOWN } },
  starting: { server: { state: 'starting' }, printer: { state: NOT_KNOWN, lookedAt: NOT_KNOWN, ageMs: NOT_KNOWN } },
  stopped: { server: { state: 'stopped' } },
  blocked: { server: { state: 'port taken' } },
  blockedforgood: { server: { state: 'port taken', gaveUp: 'yes' } },
  broken: { server: { state: 'broken' } },
  refused: { station: { state: 'refused' } },
  offline: out('gone'),
  offlineday: merge(out('gone'), QUIET),
  service: out('service'),
  serviceday: merge(out('service'), QUIET),
  signedout: { signIn: { tags: 'out' } },
  notready: { station: { state: 'waiting', since: NOW - 3 * MIN } },
  wrongdate: { labels: { failing: 'date' } },
  cannotopen: { labels: { failing: 'key' } },
  failing: { labels: { failing: 'yes' } },
  testfirst: { labels: { failing: 'unsure' } },
  check: { labels: { check: 1 } },
  checkmany: { labels: { check: 3 } },
  practice: { labels: { practice: 'yes' } },
  fixing: { printer: { state: 'offline', fixing: 'yes' } },
  unset: { printer: { state: 'unset', name: NOT_KNOWN } },
  missing: { printer: { state: 'missing' } },
  off: { printer: { state: 'offline' }, labels: { waiting: 3 } },
  stilloff: { printer: { state: 'offline', lastFix: 'failed', lastFixAt: NOW - MIN }, labels: { waiting: 3 } },
  out: { printer: { state: 'out' }, labels: { waiting: 2 } },
  jam: { printer: { state: 'jam' }, labels: { waiting: 1 } },
  open: { printer: { state: 'open' } },
  paper: { printer: { state: 'paper' } },
  paused: { printer: { state: 'paused' }, labels: { waiting: 4 } },
  trouble: { printer: { state: 'error' } },
  stuck: { printer: { state: 'stuck' }, labels: { waiting: 1 } },
  notv: { screen: { tv: 'none chosen' } },
  tvgone: { screen: { tv: 'gone' } },
  page: { screen: { page: 'failed' } },
  castout: { screen: { id: 'cast', cast: 'yes', why: 'always' }, signIn: { app: 'out' } },
  tvchecking: { screen: { up: NOT_KNOWN } },
  loading: { screen: { page: 'loading' } },
  caston: { screen: { id: 'cast', cast: 'yes', why: 'always' } },
  castaway: { screen: { id: 'cast', cast: 'yes', up: 'no', why: 'hidden' } },
  up: { screen: { why: 'always' } },
  upuntil: {},
  black: { screen: { id: 'classroom', why: 'black' } },
  soon: { screen: { up: 'no', why: 'off', from: 18 * 60 + 30 } },
  darkuntil: merge(QUIET, { screen: { up: 'no', why: 'off' } }),
  dark: { screen: { up: 'no', why: 'off', from: NOT_KNOWN, until: NOT_KNOWN } },
  putaway: { screen: { up: 'no', why: 'hidden' } },
  tvoffline: out('gone'),
  tvservice: out('service'),
  hello: { computer: { setUp: 'no', tags: 'no', screen: 'no', name: NOT_KNOWN } },
  nojob: { computer: { tags: 'no', screen: 'no' } },
  updating: { update: { state: 'installing' } },
  downloading: { update: { state: 'downloading', percent: 40 } },
  updateready: { update: { state: 'ready', since: NOW - 60 * MIN } },
  updateerror: { update: { state: 'error' } },
  appout: { signIn: { app: 'out' } },
  shutdown: { screen: { turnsOffAt: NOW + 2 * MIN } },
};
/** The three kinds of computer. */
const KINDS = { both: {}, print: PRINT_ONLY, tv: TV_ONLY };


/** What the window is told: 'both:ready', 'tv:caston', 'print:offline+off'. The kind of computer, then what is so. */
function told(name) {
  const [kind, ids] = name.split(':');
  const f = facts(KINDS[kind], ...ids.split('+').map((id) => ONE[id]));
  const a = answer(f);
  return { answer: a, scene: scene(f, a), about: { name: 'Check-in desk', version: '13.0.0', updateLine: 'Version 13.0.0, up to date' } };
}

module.exports = { facts, told, ONE, KINDS, PRINT_ONLY, TV_ONLY, GONE, MIN, NOW };
