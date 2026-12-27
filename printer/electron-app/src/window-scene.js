// What the window may DRAW (docs/rules/printer-app.md, "facts, answer, actions"): the facts of
// src/window-facts.js and the answer of src/answer.js in, one small scene out. Pure, like answer.js
// (test/window-scene.test.cjs). static/window/ draws this and nothing else.
//
//   { mood,     calm | working | look | stopped | unknown: the whole picture, the sky too
//     front,    printer | tv | sheet | lock | laptop | star: the thing that comes forward
//     solo,     true when this computer has only one thing (a printer, or a TV)
//     printer,  null, or { tone, kind: d450 | other, tag: none | printing | asked }
//     tv,       null, or { tone, shows: lobby | projector | journey | classroom | cast | dark | unknown, name, shownow }
//               (shownow: false for a screen that lights up by its own clock, whatever anybody presses)
//     chips }   { printer, tv }: null, or { word, tone }, the small sign over a thing
//
// The rules of this file:
//   - Draw nothing the app does not know. A thing gets its colors only when it is KNOWN to be well
//     (tone 'good'). Windows cannot tell whether the printer is on, so nothing here says "on" or "off"
//     about it, and a TV shows a screen only while the answer itself says that screen is up.
//   - The picture is made from the answer's own rows, not from the facts a second time, so the words
//     and the picture can never say two different things.
//   - Printing looks like ready. Only the tag in the slot and the small sign change: a window that
//     jumps for every child is a window nobody wants to sit beside.
'use strict';

const { WORDS } = require('./answer');
const { NOT_KNOWN } = require('./window-facts');
const { SCREENS } = require('./display/screens');

const MOODS = Object.freeze(['calm', 'working', 'look', 'stopped', 'unknown']);
const FRONTS = Object.freeze(['printer', 'tv', 'sheet', 'lock', 'laptop', 'star']);
const TONES = Object.freeze(['good', 'bad', 'look', 'work', 'none']);
const CHIP_WORDS = Object.freeze(['Ready', 'Printing', 'Look', 'Off', 'Waiting', 'Checking', 'Stopped', 'On', 'Dark']);

// The thing each answer's sentence is about. Whatever is not here is about the printer on a computer
// that prints, and about the TV on one that does not.
const FRONT = Object.freeze({
  offline: 'sheet', service: 'sheet',
  signedout: 'lock', castout: 'lock',
  updating: 'star',
  hello: 'laptop', nojob: 'laptop', shutdown: 'laptop',
  offlineday: 'laptop', serviceday: 'laptop', tvoffline: 'laptop', tvservice: 'laptop',
  notready: 'laptop', refused: 'laptop', wrongdate: 'laptop', cannotopen: 'laptop',
  notv: 'tv', tvgone: 'tv', page: 'tv',
});
// The mood is the answer's level, but for these.
const MOOD = Object.freeze({
  printing: 'calm', printingcount: 'calm',                    // the same as ready
  hello: 'calm', nojob: 'calm',                               // nothing is wrong: nobody has set it up yet
  checking: 'unknown', tvchecking: 'unknown', starting: 'unknown',
});
const LEVEL_MOOD = Object.freeze({ ready: 'calm', waiting: 'calm', working: 'working', look: 'look', stopped: 'stopped' });
const BADNESS = Object.freeze(['ready', 'waiting', 'working', 'look', 'stopped']);

/** The worst level among these rows. */
const worst = (/** @type {any[]} */ rows) => rows.reduce((w, r) => (BADNESS.indexOf(r.level) > BADNESS.indexOf(w) ? r.level : w), 'ready');

/** The label printer: its tone, the tag in it, and the small sign's word. */
function printerScene(facts, answer, rowsOf) {
  const { server, labels, printer } = facts;
  const kind = printer.name !== NOT_KNOWN && /d450/i.test(printer.name) ? 'd450' : 'other';
  const own = worst(rowsOf([WORDS.jobs.printer]));
  const tags = worst(rowsOf([WORDS.jobs.tags]));
  const drawn = (tone, word, wordTone = tone, tag = 'none') => ({ thing: { tone, kind, tag }, chip: { word, tone: wordTone } });

  if (answer.id === 'updating') return drawn('none', 'Waiting');
  if (['stopped', 'broken', 'port taken'].includes(server.state)) return drawn('bad', 'Stopped'); // the part of the app that prints
  if (printer.fixing === 'yes') return drawn('work', 'Waiting');
  // A try to bring it back just failed: worse than "not connected", and it must look so.
  if (own === 'look') return drawn(answer.id === 'stilloff' ? 'bad' : 'look', 'Look');
  if (labels.failing === 'yes') return drawn('bad', 'Stopped'); // nothing wrong with it, and the last tag did not print
  if (tags === 'stopped') return drawn('none', 'Waiting');     // for the internet, for a sign-in: not its fault
  if (tags === 'look') return drawn('look', 'Look', 'look', labels.check !== NOT_KNOWN && labels.check > 0 ? 'asked' : 'none');
  // Its colors: only when the answer calls both the printer and the tags fine, or a tag is going out.
  const printing = rowsOf([WORDS.jobs.tags]).some((r) => r.text.startsWith(WORDS.say.printing.row));
  if (own === 'ready' && printing) return drawn('good', 'Printing', 'work', 'printing');
  if (own === 'ready' && tags === 'ready') return drawn('good', 'Ready');
  return drawn('none', 'Checking');
}

/** The TV: its tone, what is on it, and the small sign's word. */
function tvScene(facts, answer, rowsOf) {
  const { screen } = facts;
  const id = screen.id === NOT_KNOWN ? 'screen' : screen.id;
  const name = WORDS.jobs[id];
  const level = worst(rowsOf([name]));
  const shownow = !(Object.hasOwn(SCREENS, id) && SCREENS[id].lit);
  const drawn = (tone, shows, word) => ({ thing: { tone, shows, name, shownow }, chip: { word, tone } });

  if (answer.id === 'updating') return drawn('none', 'unknown', 'Waiting');
  if (level === 'look' || level === 'stopped') return drawn('look', 'unknown', 'Look');
  if (level === 'working') return drawn('none', 'unknown', 'Checking');
  if (level === 'waiting') return drawn('none', 'dark', 'Dark');
  return drawn('good', id === 'screen' ? 'unknown' : id, 'On');
}

/**
 * @param {any} facts   createWindowFacts().read()
 * @param {any} answer  answer(facts), with answer.js's own words
 */
function scene(facts, answer) {
  const prints = facts.computer.tags === 'yes';
  const shows = facts.computer.screen === 'yes';
  const rowsOf = (jobs) => answer.rows.filter((r) => jobs.includes(r.job));
  const printer = prints ? printerScene(facts, answer, rowsOf) : null;
  const tv = shows ? tvScene(facts, answer, rowsOf) : null;
  const usual = prints || !shows ? 'printer' : 'tv';
  // A computer with no printer and no TV of its own can only show itself.
  const front = FRONT[answer.id] || (prints || shows ? usual : 'laptop');
  return {
    mood: MOOD[answer.id] || LEVEL_MOOD[answer.level] || 'unknown',
    front,
    solo: prints !== shows,
    printer: printer && printer.thing,
    tv: tv && tv.thing,
    chips: { printer: printer && printer.chip, tv: tv && tv.chip },
  };
}

module.exports = { scene, MOODS, FRONTS, TONES, CHIP_WORDS };
