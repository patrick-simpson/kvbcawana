// What the picture near the clock says while the window is closed (docs/rules/printer-app.md, "Tray menu"):
// the window's own sentence, and whether the picture has the warning sign. Pure (test/tray-look.test.cjs).
//
//   - One truth: the answer of src/answer.js, never a rule of its own. "Printing to D450" said nothing about
//     whether a tag can print at all.
//   - A tag going out is not news here: the words stay "Ready to print name tags."
//   - While nobody is due here (a day with no club, or outside the club hours) what can wait is no warning sign:
//     a printer that is switched off, no internet on another day, a test tag to print. That is most of the week, and a sign that is
//     always there is not seen on a club evening. The words still say it. The small card goes by the same rule
//     (main.js cardFacts).
'use strict';

const { WORDS } = require('./answer');

const TROUBLE = ['look', 'stopped'];
const CAN_WAIT = new Set(['off', 'missing', 'stilloff', 'offlineday', 'serviceday', 'tvoffline', 'tvservice', 'tvgone', 'testfirst']);

/**
 * Nobody is due here now: a day with no club, or a time outside the usual club hours. A computer that only prints
 * has no calendar, so on a Wednesday its part of the evening is never known: those hours are all it can go by.
 * A special meeting has hours of its own: a day that is known to have club is quiet only before and after it.
 * @param {any} facts          src/window-facts.js
 * @param {boolean} clubHours  main.js inClubHours()
 */
function nobodyDue(facts, clubHours) {
  const { today, phase } = facts.night;
  if (phase === 'another day') return true;
  return !clubHours && (phase === 'before' || phase === 'after' || (phase === 'not known' && today !== 'yes'));
}

/**
 * @param {any} facts  src/window-facts.js
 * @param {any} says   answer(facts)
 * @param {boolean} [clubHours]
 * @returns {{ line: string, trouble: boolean }}
 */
function trayLook(facts, says, clubHours = true, words = WORDS) {
  const going = says.id === 'printing' || says.id === 'printingcount';
  const canWait = nobodyDue(facts, clubHours) && CAN_WAIT.has(says.id);
  return { line: going ? words.say.ready.sentence : says.sentence, trouble: TROUBLE.includes(says.level) && !canWait };
}

module.exports = { trayLook, nobodyDue, CAN_WAIT };
