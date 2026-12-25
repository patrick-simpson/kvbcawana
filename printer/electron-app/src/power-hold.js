// Keeps a print computer awake during its club window, and wakes the print side up after sleep.
// Pure and Electron-free (test/power-hold.test.cjs): main.js hands in Electron's powerSaveBlocker
// and the print server's own window rule.
//
// 'prevent-app-suspension' stops Windows' idle sleep. It does NOT stop a closed lid or a person
// choosing Sleep, and nothing here claims it does. Until 13.0.0 only a display screen held the
// computer awake, so a print-only laptop could fall asleep at 5:40 pm with no labels at the desk.
'use strict';

/**
 * @param {{ blocker: { start: (type: string) => number, stop: (id: number) => void },
 *   wanted: () => boolean, log?: (m: string) => void }} o
 */
function createPowerHold(o) {
  let id = null;
  const log = o.log || (() => {});
  return {
    /** Called about once a minute: hold while wanted, let go when not. Never throws. */
    update() {
      let want = false;
      try { want = !!o.wanted(); } catch { want = false; }
      try {
        if (want && id === null) { id = o.blocker.start('prevent-app-suspension'); log('[power] keeping this computer awake for the club night'); }
        else if (!want && id !== null) { o.blocker.stop(id); id = null; log('[power] no longer keeping this computer awake'); }
      } catch (e) { log(`[power] ${e && e.message}`); }
    },
    holding: () => id !== null,
    release() { if (id !== null) { try { o.blocker.stop(id); } catch { /* gone */ } id = null; } },
  };
}

/**
 * What to do when Windows says the computer woke up. Each step is independent: one that throws
 * never stops the others, and none of them prints.
 * @param {{ server?: any, bell?: any, station?: () => void, askAgain?: any, hold?: any, log?: (m: string) => void }} t
 */
function afterResume(t) {
  const log = t.log || (() => {});
  log('[power] the computer woke from sleep: looking at the printer, the sockets and the sign-in again');
  const steps = [
    () => t.server && typeof t.server.afterWake === 'function' && t.server.afterWake(),
    () => t.bell && typeof t.bell.reopen === 'function' && t.bell.reopen(),
    () => t.station && t.station(),
    () => t.askAgain && t.askAgain.woke(),   // the network needs a moment: 20 s (src/ask-again.js)
    () => t.hold && t.hold.update(),
  ];
  for (const s of steps) { try { s(); } catch (e) { log(`[power] ${e && e.message}`); } }
}

module.exports = { createPowerHold, afterResume };
