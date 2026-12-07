// The opening-ceremony remote's Next and Back (owner 2026-10-19), handed from
// App.jsx (where /settings' actions arrive, through useScreenSync's
// sanitizer) to the deck on the wall. The deck listens while it is mounted;
// a step nobody hears is answered `false`, so App can decide what a Next
// means on another view (the countdown: start the ceremony).

/** @type {Set<(dir: 1 | -1) => void>} */
const listeners = new Set();

/** Listen for remote steps; returns the unsubscribe. @param {(dir: 1 | -1) => void} fn */
export function onRemoteStep(fn) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** @type {Set<(index: number) => void>} */
const goers = new Set();

/** How long a "go to slide N" nobody heard is kept for a deck that mounts a moment later. */
export const PENDING_GO_MS = 5000;
/** @type {{index: number, at: number} | null} */
let pendingGo = null;

/**
 * Listen for "go to slide N" (a mirror following the gym projector); returns
 * the unsubscribe. A go that arrived while nobody listened (the classic deck
 * is still mounting behind AnimatePresence's 'wait') is handed to the first
 * listener once, if it is still fresh.
 * @param {(index: number) => void} fn
 */
export function onRemoteGo(fn) {
  goers.add(fn);
  if (pendingGo) {
    const { index, at } = pendingGo;
    pendingGo = null;
    if (Date.now() - at <= PENDING_GO_MS) fn(index);
  }
  return () => { goers.delete(fn); };
}

/** Send the deck on the wall to slide `index` (past its end = hand off to games). @param {number} index @returns {boolean} heard */
export function remoteGo(index) {
  if (goers.size === 0) { pendingGo = { index, at: Date.now() }; return false; }
  pendingGo = null;
  for (const fn of goers) fn(index);
  return true;
}

/** Test hook: forget a buffered go. */
export function resetRemoteGoForTest() { pendingGo = null; }

/** Send one step to the deck on the wall. @param {1 | -1} dir @returns {boolean} heard */
export function remoteStep(dir) {
  for (const fn of listeners) fn(dir);
  return listeners.size > 0;
}
