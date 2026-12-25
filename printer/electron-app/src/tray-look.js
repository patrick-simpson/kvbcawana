// What the picture near the clock says while the window is closed (docs/rules/printer-app.md, "Tray menu"):
// the window's own sentence, and whether the picture has the warning sign. Pure (test/tray-look.test.cjs).
//
//   - One truth: the answer of src/answer.js, never a rule of its own. "Printing to D450" said nothing about
//     whether a tag can print at all.
//   - A tag going out is not news here: the words stay "Ready to print name tags."
//   - On a day with no club a printer that is switched off, or no internet, is no warning sign: that is most of
//     the week, and a sign that is always there is not seen on Wednesday. The words still say it.
'use strict';

const { WORDS } = require('./answer');

const TROUBLE = ['look', 'stopped'];
const CAN_WAIT = new Set(['off', 'missing', 'stilloff', 'offlineday', 'serviceday', 'tvoffline', 'tvservice', 'tvgone']);

/**
 * @param {any} facts  src/window-facts.js
 * @param {any} says   answer(facts)
 * @returns {{ line: string, trouble: boolean }}
 */
function trayLook(facts, says, words = WORDS) {
  const going = says.id === 'printing' || says.id === 'printingcount';
  const canWait = facts.night.phase === 'another day' && CAN_WAIT.has(says.id);
  return { line: going ? words.say.ready.sentence : says.sentence, trouble: TROUBLE.includes(says.level) && !canWait };
}

module.exports = { trayLook, CAN_WAIT };
