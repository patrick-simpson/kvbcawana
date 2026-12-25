// Asks the church service again soon after an ask that got no good answer, so the window can say what is so
// (src/window-facts.js WIRING 2). By itself src/device-sync.js asks again in 2 minutes on a club evening and
// in 15 on another day, and one lost ask proves nothing: "No internet" needs two, a minute apart, and
// "it is back" needs one good answer. Electron-free (test/ask-again.test.cjs).
//
//   - After a bad answer: again after 20 seconds, then a minute after that, then no more until something
//     changes. The rounds of device-sync.js go on as they are.
//   - After sleep: 20 seconds after the computer woke, when Windows has its network back.
//   - The window is opened while the last ask had no good answer: right away.
// One ask is a small one to the church service, and a computer that is signed out asks nothing.
'use strict';

const WAITS_MS = Object.freeze([20 * 1000, 60 * 1000]);
const AFTER_SLEEP_MS = 20 * 1000;
const BAD = ['offline', 'error'];

/**
 * @param {{ ask: () => Promise<unknown> | void, state: () => string,
 *   setTimer?: (fn: () => void, ms: number) => any, clearTimer?: (t: any) => void }} o
 *   ask    device-sync.js wake(); state   its status().state
 */
function createAskAgain({ ask, state, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let timer = null;
  let tries = 0;       // how many times it asked since the last good answer
  let asking = false;

  function stop() {
    if (timer !== null) clearTimer(timer);
    timer = null;
  }
  function plan(ms) {
    stop();
    timer = setTimer(() => { timer = null; now(); }, ms);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }
  async function now() {
    stop();
    if (asking) return;
    asking = true;
    try { await ask(); } catch { /* the state says how it went */ }
    asking = false;
    heard();
  }
  /** device-sync.js has heard something, or nothing: is another ask worth it? */
  function heard() {
    if (!BAD.includes(state())) { stop(); tries = 0; return; }
    if (asking || timer !== null || tries >= WAITS_MS.length) return;
    plan(WAITS_MS[tries++]);
  }

  return {
    heard,
    woke() { tries = 0; plan(AFTER_SLEEP_MS); },
    windowOpened() { if (BAD.includes(state())) { tries = 0; now(); } },
    stop,
  };
}

module.exports = { createAskAgain, WAITS_MS, AFTER_SLEEP_MS };
