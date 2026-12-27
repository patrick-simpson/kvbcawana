// Windows' own notices (docs/rules/printer-app.md, "The window"): plain words, and a click opens the one
// window. Electron-free (test/notices.test.cjs): main.js hands in Electron's Notification.
//
//   - Never a fault's own text. That is in the log, and under "For the owner".
//   - A click still works from Windows' notice list an hour later: Electron forgets a notice nobody holds
//     on to, and its click with it, so the newest few are kept.
'use strict';

const KEEP = 8;

const NOTICES = Object.freeze({
  stopped: { title: 'Name tags cannot print', body: 'The part of the app that prints did not start. Click here to see what to do.' },
  hung: { title: 'Name tags stopped for a moment', body: 'The app is starting them again by itself.' },
  back: { title: 'The part that prints is running again', body: 'Click here to see if name tags can print.' },
  busy: { title: 'Nothing was restarted', body: 'A name tag is still printing. Try again in a minute.' },
  check: { title: 'Check the printer', body: 'A name tag may not have come out.' },
});

/**
 * @param {{ Notification: any, open: () => void, log?: (m: string) => void }} o  open: a click on any notice
 */
function createNotices({ Notification, open, log = () => {} }) {
  const held = [];
  return {
    /** @param {{ title: string, body: string }} notice */
    tell({ title, body }) {
      try {
        if (!Notification.isSupported()) return false;
        const n = new Notification({ title, body });
        n.on('click', () => open());
        held.push(n);
        if (held.length > KEEP) held.shift();
        n.show();
        return true;
      } catch (e) { log(`[alert] a notice failed: ${e && e.message}`); return false; }
    },
  };
}

module.exports = { createNotices, NOTICES };
