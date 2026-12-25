// @ts-check
// From one screen to the next without the Windows desktop in between (KVBC Awana 13, review
// finding display-1).
//
// The app used to close the screen that was up and only then begin the next one, so the TV
// showed the desktop until the new page first painted, and then a page still putting itself
// together. Now the old screen's window keeps the TV until the next page has drawn itself in
// a window of its own underneath, and then it fades away. stage.js does that with Electron's
// windows; this file holds the choices, so they can be tested without one.
'use strict';

const DRAWN_MS = 12 * 1000; // the longest the TV waits for the next page to draw itself
const KEEP_MS = 10 * 1000; // how long the old screen stays when the next page cannot load, before its card gets the TV
const AGAIN_MS = 3 * 1000; // how often the next page is tried again meanwhile
const SETTLE_MS = 1000; // the longest wait for its first pictures once it is really up
const FADE_MS = 700;
const CLOSE_MS = 600; // at the end of the hours, when nothing comes after it
const STEP_MS = 16;
// With Windows set to 125 or 150 percent, a window filling a monitor is a point or two off the
// size of the monitor.
const ROUNDING = 4;

/** @typedef {{ x: number, y: number, width: number, height: number }} Rect */

/**
 * What becomes of the screen that is up:
 *
 * - 'stay': it keeps the TV, still running, until the next one is drawn.
 * - 'dark': its page ends now and its window keeps the TV in its plain color (black for Cast).
 *   Cast, because what a visitor had up must be gone the moment Cast is turned off; and the
 *   same screen again, because two of one page would both count, sync and answer at once.
 * - 'cut': it closes first, as until 13. Turned off (`on`), or it is not on the monitor the
 *   next one goes to (a window on the main monitor, the TV unplugged, another monitor chosen).
 *
 * @param {{ on: boolean, up: Rect | null, target: Rect | null, from: string, to: string }} o
 *   `up` = where the screen now is, `target` = where the next one goes; null = not full screen
 * @returns {'stay' | 'dark' | 'cut'}
 */
function leaveAs({ on, up, target, from, to }) {
  if (!on || !up || !target) return 'cut';
  if (['x', 'y', 'width', 'height'].some((k) => Math.abs(up[k] - target[k]) > ROUNDING)) return 'cut';
  return from === 'cast' || from === to ? 'dark' : 'stay';
}

/** How solid the old screen is, `ms` into its fade: 1 to 0, slow at both ends. @param {number} ms @param {number} [length] */
function opacityAt(ms, length = FADE_MS) {
  const k = Math.min(1, Math.max(0, ms / length));
  return 1 - k * k * (3 - 2 * k);
}

module.exports = { DRAWN_MS, KEEP_MS, AGAIN_MS, SETTLE_MS, FADE_MS, CLOSE_MS, STEP_MS, leaveAs, opacityAt };
