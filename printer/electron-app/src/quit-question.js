// "Quit KVBC Awana?" (owner 2026-11-29: quitting stops the name tags for the night, so ask first). Asked by
// every way a PERSON can quit a computer that prints: the tray's Quit, and Windows' own (Alt F4 on the last
// window, the taskbar). Never by an update, a repair, a changed job or Windows shutting down: main.js sets
// app.isQuitting before those. Electron-free (test/quit-question.test.cjs).
//
// The box is shown beside the work, never in front of it: tags keep printing while it waits for a click.
// One box at a time, and only a clear "Quit" quits.
'use strict';

const APP_NAME = 'KVBC Awana';
const QUESTION = Object.freeze({
  type: 'question',
  title: APP_NAME,
  message: `Quit ${APP_NAME}? Labels will stop printing until the app is opened again.`,
  buttons: ['Quit', 'Cancel'],
  defaultId: 1,
  cancelId: 1,
  noLink: true,
});

/**
 * @param {{ wanted: () => boolean, ask: (box: object) => Promise<{ response: number }>, quit: () => void }} o
 *   wanted  a computer that prints; ask  Electron's dialog.showMessageBox; quit  really quit now
 */
function createQuitQuestion({ wanted, ask, quit }) {
  let open = false;
  return {
    /** A person wants to quit. Quits at once where nothing would stop. */
    async asked() {
      if (!wanted()) { quit(); return; }
      if (open) return;
      open = true;
      let yes = false;
      try { yes = (await ask({ ...QUESTION, buttons: [...QUESTION.buttons] })).response === 0; } catch { yes = false; }
      open = false;
      if (yes) quit();
    },
    isOpen: () => open,
  };
}

module.exports = { createQuitQuestion, QUESTION };
