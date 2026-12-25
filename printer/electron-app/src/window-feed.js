// When the one window is told something new (docs/rules/printer-app.md, "facts, answer, actions").
// Electron-free (test/window-feed.test.cjs): main.js hands in how to read the answer and how to send it.
//
//   - A change is sent at once, and never more than twice a second: a burst becomes the first answer
//     and then the newest one, so what stays on the window is always the latest.
//   - Only a real change is sent. An answer equal to the last one is not.
//   - A window that is closed, hidden or minimized costs nothing: nothing is read, nothing is sent and
//     no timer runs. When it is seen again it gets a fresh answer at once.
//   - While it is seen, the answer is also read again every two seconds (`lookMs`). Several things
//     change without telling anyone: the clock, the print server's own once-a-minute look at the
//     printer, a tag going out. A read asks nothing of the printer or the internet (src/window-facts.js).
//   - No time is made up here. "Looked at 6:14 pm" comes with the answer and is when the printer was
//     really looked at, so it stays true however late it is sent, and a window that opens later gets
//     the look's own time, never the time it opened.
//
// How main.js uses it:
//   const feed = createWindowFeed({ read: () => answer(facts.read()), broken: () => answer(nothingKnown()),
//                                   send: (a) => win.webContents.send('answer', a) });
//   win 'show' and 'restore'            -> feed.seen()
//   its page's 'did-finish-load'        -> feed.seen(), but only when win.isVisible() and not win.isMinimized():
//                                          a page may load in a window nobody sees yet
//   win 'hide', 'minimize' and 'closed' -> feed.unseen()
//   refreshTray(), and wherever a fact changes -> feed.changed()
'use strict';

const MIN_GAP_MS = 500;   // never more than twice a second
const LOOK_MS = 2000;

/**
 * @param {{ read: () => any, send: (answer: any) => void, broken?: () => any, now?: () => number,
 *   setTimer?: (fn: () => void, ms: number) => any, clearTimer?: (t: any) => void,
 *   gapMs?: number, lookMs?: number, log?: (m: string) => void }} o
 *   broken  what to say when `read` throws ("One moment. Checking."): an old "Ready" must not stay up
 */
function createWindowFeed({ read, send, broken, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout, gapMs = MIN_GAP_MS, lookMs = LOOK_MS, log = () => {} }) {
  let seen = false;
  let timer = null;       // the one timer: the next look, or the end of the gap
  let due = Infinity;     // when it goes off
  let sentAt = -Infinity;
  let last = null;        // the last answer sent, as text

  function stop() {
    if (timer !== null) clearTimer(timer);
    timer = null;
    due = Infinity;
  }

  /** The next go in `ms`, unless an earlier one is already coming. */
  function plan(ms) {
    const at = now() + ms;
    if (timer !== null && due <= at) return;
    stop();
    due = at;
    timer = setTimer(() => { timer = null; due = Infinity; go(); }, ms);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  function go() {
    if (!seen) return;
    const t = now();
    // A clock set back (Windows corrects it after a long sleep) must not hold an answer up.
    const wait = t < sentAt ? 0 : sentAt + gapMs - t;
    if (wait > 0) { plan(wait); return; }
    let next;
    try { next = read(); } catch (e) {
      log(`[window] could not read the answer: ${e && e.name}`);
      try { next = broken ? broken() : null; } catch { next = null; }
    }
    const text = next ? JSON.stringify(next) : last;
    if (text !== last) {
      try { send(next); last = text; } catch (e) { log(`[window] could not send the answer: ${e && e.name}`); }
      sentAt = t;
    }
    plan(lookMs);
  }

  return {
    /** Something changed: tell the window now, or as soon as half a second has passed. */
    changed() { go(); },
    /** The window can be seen, or its page has just loaded: a fresh answer, whatever was sent before. */
    seen() { seen = true; last = null; go(); },
    /** Closed, hidden or minimized. */
    unseen() { seen = false; last = null; stop(); },
  };
}

module.exports = { createWindowFeed, MIN_GAP_MS, LOOK_MS };
