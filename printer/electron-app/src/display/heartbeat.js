// @ts-check
// Is the page on the TV still alive? (KVBC Awana 13, review finding display-2.)
//
// Electron says a page is stuck ('unresponsive') only after somebody uses the mouse or the
// keyboard on it. Nobody touches the lobby TV, so a stuck page stayed on the wall for good.
// Every BEAT_MS display.js asks the page one tiny question and gives it ANSWER_MS to answer.
// This file only counts, so it can be tested without a window:
//
// - MISSES questions in a row without an answer = stuck. Cast gets twice as many: a visitor's
//   heavy slides may keep its page busy, and a reload would take their picture off the TV.
// - A round that comes LATE_MS or more after its time means the computer slept (or was held up
//   itself), so nothing the page did or did not answer around it counts.
'use strict';

const BEAT_MS = 10 * 1000;
const ANSWER_MS = 5 * 1000;
const LATE_MS = 30 * 1000;
const MISSES = 3;
const MISSES_CAST = 6;

function createHeartbeat() {
  let missed = 0;
  let lastRound = 0;
  return {
    /**
     * A round begins. False = do not ask this time.
     * @param {number} nowMs
     */
    round(nowMs) {
      const late = lastRound > 0 && nowMs - lastRound >= BEAT_MS + LATE_MS;
      lastRound = nowMs;
      if (late) missed = 0;
      return !late;
    },
    answered() { missed = 0; },
    /**
     * No answer in time. True = the page is stuck (and the count starts over).
     * @param {boolean} [cast]  the Cast page is up
     */
    miss(cast = false) {
      missed += 1;
      if (missed < (cast ? MISSES_CAST : MISSES)) return false;
      missed = 0;
      return true;
    },
  };
}

module.exports = { BEAT_MS, ANSWER_MS, LATE_MS, MISSES, MISSES_CAST, createHeartbeat };
