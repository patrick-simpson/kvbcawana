// @ts-check
// Clicker mode (owner 2026-12-02, for the one-time visitor and the church's tech helper): the
// church's USB presenter clicker is plugged into the lobby computer and sends PageDown / PageUp
// (and B or "." for a dark screen). Without this it only works while the Cast control window
// has focus. While clicker mode is on, the app takes those keys for the WHOLE computer
// (Electron's globalShortcut) and hands each press to the Cast control window's page as an
// event (`cast:clicker-key`: 'next' | 'back' | 'black'); the page does exactly what its own
// Next / Back / Black buttons do, so every plan and slide-step rule stays in one place
// (site/cast/desk/desk.js).
//
// NEVER leaves a shortcut registered: stop() unregisters exactly the keys this took, and it is
// called when clicker mode is turned off, when Cast turns off, when the Cast control window
// closes or its page goes away (reload, crash, navigation), when the display role stops, and
// before the app quits (display.js). Only the desk window's own page may turn it on
// (display.js castClicker: fromDesk, the gate every desk bridge call uses).
// The keys are taken from every other program while it is on (typing a "b" or a "." elsewhere
// does nothing): the desk shows a full-window "Clicker mode is on" so nobody forgets.
'use strict';

/** The keys a presenter clicker sends, and what each one does. Arrow keys are never taken. */
const CLICKER_KEYS = Object.freeze([
  Object.freeze({ accelerator: 'PageDown', press: 'next' }),
  Object.freeze({ accelerator: 'PageUp', press: 'back' }),
  Object.freeze({ accelerator: 'B', press: 'black' }),
  Object.freeze({ accelerator: '.', press: 'black' }),
]);
const PRESSES = Object.freeze(['next', 'back', 'black']);

/**
 * @param {{ globalShortcut: any, log: (...a: any[]) => void }} deps
 */
function createCastClicker({ globalShortcut, log }) {
  /** The Cast control window's page the presses go to. @type {any} */
  let target = null;
  /** The accelerators this took (and only these are ever given back). @type {string[]} */
  let taken = [];
  /** Listeners on the target, removed when it stops. @type {[string, Function][]} */
  let watching = [];

  function fire(/** @type {string} */ press) {
    if (!target || (typeof target.isDestroyed === 'function' && target.isDestroyed())) { stop('the page is gone'); return; }
    try { target.send('cast:clicker-key', press); } catch { stop('the page is gone'); }
  }

  /**
   * Clicker mode on for this page (the desk window's webContents). Answers what the page
   * shows: { ok, on, keys } or { ok: false, reason } ('unavailable': no globalShortcut here;
   * 'taken': another program holds every key).
   * @param {any} webContents
   */
  function start(webContents) {
    stop('restart');
    if (!globalShortcut || typeof globalShortcut.register !== 'function') return { ok: false, on: false, reason: 'unavailable' };
    for (const k of CLICKER_KEYS) {
      let ok = false;
      try { ok = globalShortcut.register(k.accelerator, () => fire(k.press)) !== false; } catch { ok = false; }
      if (ok) taken.push(k.accelerator);
      else log('cast clicker: could not take', k.accelerator);
    }
    if (!taken.includes('PageDown') && !taken.includes('PageUp')) {
      stop('no keys');
      return { ok: false, on: false, reason: 'taken' };
    }
    target = webContents;
    // The page going away (closed, crashed, reloaded, sent elsewhere) ends it.
    const end = (/** @type {string} */ why) => () => stop(why);
    const onNav = (/** @type {any} */ details) => {
      const main = details && typeof details === 'object' ? details.isMainFrame !== false && !details.isSameDocument : true;
      if (main) stop('the page navigated');
    };
    watching = [['destroyed', end('the window closed')], ['render-process-gone', end('the page crashed')], ['did-start-navigation', onNav]];
    for (const [ev, fn] of watching) { try { target.on(ev, fn); } catch { /* fine */ } }
    log('cast clicker: on (', taken.join(', '), ')');
    return { ok: true, on: true, keys: [...taken] };
  }

  /** Every key this took is given back (safe to call any time, any number of times). @param {string} [why] */
  function stop(why = '') {
    const had = taken.length > 0;
    for (const a of taken) { try { globalShortcut.unregister(a); } catch { /* already gone */ } }
    taken = [];
    if (target) {
      for (const [ev, fn] of watching) { try { if (!target.isDestroyed || !target.isDestroyed()) target.removeListener(ev, fn); } catch { /* fine */ } }
    }
    watching = [];
    target = null;
    if (had) log('cast clicker: off', why ? `(${why})` : '');
  }

  return { start, stop, isOn: () => taken.length > 0, keys: () => [...taken] };
}

module.exports = { createCastClicker, CLICKER_KEYS, PRESSES };
