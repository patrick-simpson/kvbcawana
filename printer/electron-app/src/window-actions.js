// Everything the one window may ask the app to do (docs/rules/printer-app.md, "facts, answer, actions").
// A button in the window sends a NAME from this list, and for a few a value from that action's own
// short list. main.js runs checkAction() on whatever arrives and does nothing for anything else: no
// address, file, command, printer name or text ever comes from the window. Electron-free
// (test/window-actions.test.cjs).
//
// `today`: the function that does it now, as [file, function]; or 'new' when no function does, with
// `note` saying where the piece is. `needs`: the job this computer must have ('print' or 'screen').
// What a button SAYS is in src/answer.js (WORDS), with every other word.
'use strict';

const help = require('../static/help.json');
const { CHOOSABLE } = require('./display/screens');

const MAIN = 'main.js';
const DISPLAY = 'src/display/display.js';

const HELP_CARDS = Object.freeze(['paper', ...help.problems.map((p) => p.id)]);

const ACTIONS = Object.freeze({
  // ── name tags ──
  'open-checkin': { today: [MAIN, 'openExternalSafely'], needs: 'print', note: 'with config.checkinUrl, never an address from the window' },
  'print-missing-tag': { today: [MAIN, 'openExternalSafely'], needs: 'print', note: 'opens the check-in page, where + has Reprint a name tag' },
  'print-test-tag': { today: 'new', needs: 'print', note: 'the old status window asks the print server itself (renderer/components/StatusPanel.jsx printTestLabel)' },
  'fix-printer': { today: [MAIN, 'fixPrinterConnection'], needs: 'print' },
  'looked-at-printer': { today: [MAIN, 'stationClick'], needs: 'print', note: "with 'clear-check'" },
  'start-printing': { today: [MAIN, 'startServer'], needs: 'print' },
  'allow-full-reset': { today: [MAIN, 'setUpFullPrinterReset'], needs: 'print' },
  // ── this computer ──
  'sign-in': { today: [MAIN, 'openWizard'] },
  'set-up': { today: [MAIN, 'openWizard'] },
  'look-again': { today: 'new', note: "the print server's afterWake() looks at the printer again and asks for tags; src/device-sync.js wake() asks the church service. main.js calls them only after sleep" },
  'install-update': { today: [MAIN, 'installUpdateNow'] },
  'look-for-update': { today: 'new', note: "written inside main.js statusHandle('check-for-updates')" },
  'open-log': { today: [MAIN, 'openTheLog'] },
  'open-settings-page': { today: [MAIN, 'openExternalSafely'], note: 'with SETTINGS_URL, never an address from the window' },
  'start-with-windows': { today: [MAIN, 'setAutostart'], values: Object.freeze(['on', 'off']) },
  // ── help, inside the window itself ──
  'show-paper-way': { today: 'new', note: 'static/help.json paper' },
  'show-help': { today: 'new', values: HELP_CARDS, note: 'static/help.json problems' },
  // ── the TV ──
  'show-screen': { today: [DISPLAY, 'requestShow'], needs: 'screen' },
  'hide-screen': { today: 'new', needs: 'screen', note: 'written inside display.js menuGroups(), "Hide until the next club night"' },
  'follow-hours': { today: 'new', needs: 'screen', note: 'written inside display.js menuGroups(), "Resume schedule"' },
  'choose-screen': { today: [DISPLAY, 'configure'], needs: 'screen', values: Object.freeze(CHOOSABLE.map((s) => s.id)), note: 'with {screen}' },
  'choose-tv': { today: [DISPLAY, 'openChooser'], needs: 'screen' },
  'reload-screen': { today: 'new', needs: 'screen', note: 'written inside display.js menuGroups(), "Reload the screen"' },
  'keep-computer-on': { today: 'new', needs: 'screen', note: 'display.js cancelShutdown() is not handed out' },
  'open-screen-settings': { today: [DISPLAY, 'openConfigurator'], needs: 'screen' },
  'start-cast': { today: [DISPLAY, 'castOn'], needs: 'screen' },
  'stop-cast': { today: [DISPLAY, 'castOff'], needs: 'screen' },
  'clear-cast': { today: [DISPLAY, 'askCastReset'], needs: 'screen' },
  'disconnect-visitor': { today: [DISPLAY, 'castKick'], needs: 'screen' },
});
for (const a of Object.values(ACTIONS)) Object.freeze(a);

const NO = Object.freeze({ ok: false });

/**
 * What arrived from the window, checked: {ok: true, name, value} to act on, or {ok: false} to drop.
 * main.js still checks WHO asked (the window's own top page), as its other handlers do.
 * @param {unknown} name
 * @param {unknown} value   only for an action with `values`; anything else beside a name is refused
 * @param {{ print?: boolean, display?: boolean }} [roles]  main.js `roles`; without them an action that needs a job is refused
 * @returns {{ ok: true, name: string, value: string | null } | { ok: false }}
 */
function checkAction(name, value, roles) {
  if (typeof name !== 'string' || !Object.hasOwn(ACTIONS, name)) return NO;
  const action = ACTIONS[/** @type {keyof typeof ACTIONS} */ (name)];
  if (action.needs === 'print' && !(roles && roles.print === true)) return NO;
  if (action.needs === 'screen' && !(roles && roles.display === true)) return NO;
  if (action.values) return typeof value === 'string' && action.values.includes(value) ? { ok: true, name, value } : NO;
  return value === undefined || value === null ? { ok: true, name, value: null } : NO;
}

module.exports = { ACTIONS, HELP_CARDS, checkAction };
