// The Electron half of handover.js (KVBC Awana 13): it holds the window of the screen before
// while the next one loads under it, says when the next page has drawn itself, and fades the
// old window away. The same fade ends the evening (leave).
//
// display.js forgets the old window the moment it hands it over (`lobby` is the next one from
// then on), so nothing the old page still asks for is answered: not Cast's sign-in, not a
// link, not a reload.
//
// Two whole windows, not two pages in one window: a page behind another one in the same window
// never draws, and everything that knows the TV's window (Cast's checks, the monitors, the
// heartbeat) stays as it is. Opacity makes Windows work harder on a window for the rest of its
// life, so only a window about to close ever gets it.
'use strict';

const { CLOSE_MS, DRAWN_MS, FADE_MS, KEEP_MS, SETTLE_MS, STEP_MS, opacityAt } = require('./handover');

// Has the page drawn itself? Loaded, its lettering and its first pictures there. Every wait has
// its own limit: a picture that never comes must not hold the TV. It never waits for a frame,
// because a page in a window that is not up yet cannot count on any.
const DRAWN = `(async () => {
  const rest = (ms) => new Promise((r) => setTimeout(r, ms));
  const within = (p, ms) => Promise.race([p, rest(ms)]);
  if (document.readyState !== 'complete') await within(new Promise((r) => addEventListener('load', r, { once: true })), 8000);
  await within(document.fonts.ready, 2000);
  await rest(300);
  const pictures = [...document.images].filter((i) => i.loading !== 'lazy' && i.offsetParent !== null).slice(0, 40);
  await within(Promise.all(pictures.map((i) => i.decode().catch(() => 0))), 2000);
  return true;
})()`;

// Its window is up (under the old one): two real frames, then a moment for a page that starts
// its entrance only now.
const SETTLED = `new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 400))))`;

/**
 * @param {{ later: (fn: () => void, ms: number) => any, calm?: () => boolean }} deps
 *   later: display.js's timer (they all end with the display); calm: Windows is set to show no animations
 */
function createStage({ later, calm = () => false }) {
  /** @type {{ win: Electron.BrowserWindow, id: string, dark?: boolean } | null} */
  let before = null;
  let leaving = null; // the `before` that is fading at the end of the hours
  const wait = (ms) => new Promise((r) => { later(r, ms); });
  const covering = () => Boolean(before) && !before.win.isDestroyed();
  // The screen before still shows its page: a window that went dark has nothing worth keeping.
  const working = () => covering() && !before.dark;
  // Its window is in front on a TV of its own. (On a one-monitor computer the screen is an
  // ordinary window, and the next one simply comes up over it.)
  const inFront = () => covering() && before.win.isAlwaysOnTop();

  /** The old window goes, now. */
  function drop() {
    const old = before;
    before = null;
    if (!old || old.win.isDestroyed()) return;
    // Chromium writes localStorage lazily (as closeLobby in display.js).
    try { old.win.webContents.session.flushStorageData(); } catch { /* best effort */ }
    old.win.destroy();
  }

  /** The old window fades away and closes, unless somebody takes over meanwhile (hold, drop). */
  async function fade(length) {
    const mine = before;
    const still = () => before === mine && covering();
    try {
      const start = Date.now();
      for (let ms = 0; !calm() && ms < length && still(); ms = Date.now() - start) {
        mine.win.setOpacity(opacityAt(ms, length));
        await wait(STEP_MS);
      }
    } finally {
      if (still()) drop(); // whatever went wrong, it never stays in front
    }
  }

  return {
    covering,
    working,
    drop,
    /** The window of the screen before, and which screen that was; null when there is none. */
    held: () => (covering() ? { ...before } : null),
    /** @param {Electron.BrowserWindow} win @param {string} id */
    hold(win, id) { drop(); before = { win, id }; },
    /** Its page ends now; the window stays, in its plain color. */
    darken() {
      if (!covering()) return;
      before.dark = true;
      try { before.win.webContents.forcefullyCrashRenderer(); } catch { /* it ended already */ }
    },
    /** The next window was just placed or shown: the old one stays in front of it. */
    keepInFront() { if (inFront()) before.win.moveTop(); },

    /**
     * Resolves when the page in `win` has drawn itself: true, or false when it had DRAWN_MS
     * and did not. A page that cannot load never arrives: its card (offline.html) does, and
     * that counts only after KEEP_MS while the screen before is still there to look at.
     * display.js tries the page again meanwhile. Called before the page is loaded.
     * @param {Electron.BrowserWindow} win
     * @returns {Promise<boolean>}
     */
    drawn(win) {
      const wc = win.webContents;
      return new Promise((resolve) => {
        let page = 0; // counts the pages this window was given; only the newest one's answer counts
        let painted = false;
        let ready = false;
        const since = Date.now();
        const limit = later(() => end(false), DRAWN_MS);
        const end = (/** @type {boolean} */ inTime) => {
          clearTimeout(limit);
          wc.removeListener('did-navigate', ask);
          resolve(inTime);
        };
        const check = () => { if (painted && ready) end(true); };
        const ask = (/** @type {any} */ _event, /** @type {string} */ url, /** @type {number} */ code) => {
          const mine = ++page;
          ready = false;
          if (code >= 400) return; // the site's own error page: the card is on its way
          const answer = async () => {
            const card = url.startsWith('file:');
            while (card && page === mine && working() && Date.now() - since < KEEP_MS) await wait(250);
            if (page === mine) { ready = true; check(); }
          };
          try { wc.mainFrame.executeJavaScript(DRAWN).then(answer, () => {}); } catch { /* it is gone: the next one is asked */ }
        };
        wc.on('did-navigate', ask);
        win.once('ready-to-show', () => { painted = true; check(); });
      });
    },

    /**
     * The next page is up in `next`, under the old window: the old one fades away and closes.
     * Whoever changes the screen again meanwhile takes over (hold, drop).
     * @param {Electron.BrowserWindow} next
     */
    async giveWay(next) {
      const mine = before;
      const still = () => before === mine && covering();
      try {
        if (!inFront()) return;
        let settled = null;
        try { settled = next.webContents.mainFrame.executeJavaScript(SETTLED).catch(() => {}); } catch { /* the limit below */ }
        await Promise.race([settled || wait(SETTLE_MS), wait(SETTLE_MS)]);
        if (still()) await fade(FADE_MS);
      } finally {
        if (still()) drop(); // whatever went wrong, it never stays in front of the next one
      }
    },

    /** The end of the hours: nothing comes after it, so it fades to whatever is behind it. */
    leave() { leaving = before; return fade(CLOSE_MS); },
    /** That fade is running. */
    leaving: () => covering() && leaving === before,
  };
}

module.exports = { createStage };
