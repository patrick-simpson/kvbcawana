// Everything the one window may ask the app to do (docs/rules/printer-app.md, "facts, answer, actions").
// A button in the window sends a NAME from this list, and for a few a value from that action's own
// short list. main.js runs checkAction() on whatever arrives and does nothing for anything else: no
// address, file, command, printer name or text ever comes from the window. Electron-free
// (test/window-actions.test.cjs).
//
// `needs`: the job this computer must have ('print' or 'screen'). `values`: its own short list of values.
// src/window-do.js does each of them and says what came of it (its test keeps the two lists the same).
// What a button SAYS is in src/answer.js (WORDS), with every other word.
// PAGES: the pages the window has. It may only be turned to one of these.
'use strict';

const help = require('../static/help.json');
const { CHOOSABLE } = require('./display/screens');

const PAGES = Object.freeze(['home', 'help', 'owner', 'setup', 'does', 'sign', 'name', 'printer', 'screen', 'tv', 'hours', 'off', 'check']);
const HELP_CARDS = Object.freeze(['paper', ...help.problems.map((p) => p.id)]);

const ACTIONS = Object.freeze({
  // ── name tags ──
  'open-checkin': { needs: 'print' },
  'print-missing-tag': { needs: 'print' },     // opens the check-in page, where + has Reprint a name tag
  'print-test-tag': { needs: 'print' },
  'fix-printer': { needs: 'print' },
  'looked-at-printer': { needs: 'print' },
  'start-printing': { needs: 'print' },
  'restart-printing': { needs: 'print' },      // also when it runs: "For the owner"
  'allow-full-reset': { needs: 'print' },
  // ── this computer ──
  'sign-in': {},
  'set-up': {},
  'look-again': {},
  'install-update': {},
  'look-for-update': {},
  'open-log': {},
  'open-settings-page': {},
  'start-with-windows': { values: Object.freeze(['on', 'off']) },
  // ── help, inside the window itself (static/help.json) ──
  'show-paper-way': {},
  'show-help': { values: HELP_CARDS },
  // ── the TV ──
  'show-screen': { needs: 'screen' },
  'hide-screen': { needs: 'screen' },
  'follow-hours': { needs: 'screen' },
  'choose-screen': { needs: 'screen', values: Object.freeze(CHOOSABLE.map((s) => s.id)) },
  'choose-tv': { needs: 'screen' },
  'reload-screen': { needs: 'screen' },
  'keep-computer-on': { needs: 'screen' },
  'open-screen-settings': { needs: 'screen' },
  'start-cast': { needs: 'screen' },
  'stop-cast': { needs: 'screen' },
  'open-cast-controls': { needs: 'screen' },
  'clear-cast': { needs: 'screen' },
  'disconnect-visitor': { needs: 'screen' },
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

module.exports = { ACTIONS, HELP_CARDS, PAGES, checkAction };
