// "For the owner" in the one window: a few plain lines that help on the phone ("what does it say next to
// Label printer?"). The one page where a technical word may stand. Pure (test/owner-rows.test.cjs).
// No name of a child, no sign-in and no key can come in here: only what is listed below is asked for.
'use strict';

const { NOT_KNOWN } = require('./window-facts');
const { churchTime } = require('./answer');

const known = (v) => v !== undefined && v !== null && v !== NOT_KNOWN;
/** One line, no control characters, never long. */
// eslint-disable-next-line no-control-regex
const line = (v, max = 160) => String(v ?? '').split('\n')[0].replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
const at = (ms) => churchTime(ms).time;

const UPDATE = Object.freeze({ 'up to date': 'up to date', checking: 'looking for a new one', downloading: 'a new one is coming down', ready: 'a new one is ready to go in', installing: 'a new one is going in', error: 'a new one did not come down' });
const STATION = Object.freeze({ taking: 'Yes', waiting: 'Not yet', refused: 'No. Windows cannot keep its key' });
const HISTORY = Object.freeze({ ready: 'Open on this computer', locked: 'Not open here. Signing in again opens it', none: 'The church has none yet' });

/**
 * @param {any} f  the facts (src/window-facts.js)
 * @param {{ address?: string, serverError?: string, stationError?: string, history?: string, logFile?: string }} [more]
 * @returns {Array<[string, string]>}
 */
function ownerRows(f, more = {}) {
  const rows = [];
  const add = (label, ...parts) => rows.push([label, parts.map((p) => line(p)).filter(Boolean).join('. ') || 'Not known']);

  add('Version', known(f.computer.version) ? `${f.computer.version}${Object.hasOwn(UPDATE, f.update.state) ? `, ${UPDATE[f.update.state]}` : ''}` : '');
  add('This computer', known(f.computer.name) ? f.computer.name : '', f.computer.tags === 'yes' ? 'Prints name tags' : '', f.computer.screen === 'yes' ? 'Runs a TV' : '');
  if (f.computer.tags === 'yes') {
    add('The part that prints', known(f.server.state) ? f.server.state.charAt(0).toUpperCase() + f.server.state.slice(1) : '', f.server.state === 'running' ? more.address : more.serverError);
    add('Label printer', known(f.printer.name) ? f.printer.name : 'None chosen', known(f.printer.state) ? `Windows says: ${f.printer.state}` : '', known(f.printer.lookedAt) ? `Looked at ${at(f.printer.lookedAt)}` : '');
    add('Takes the church\'s tags', STATION[f.station.state] || '', f.station.state === 'taking' ? '' : more.stationError);
    add('Print history key', HISTORY[more.history] || '');
  }
  if (f.computer.screen === 'yes') add('The TV', known(f.screen.tvName) ? f.screen.tvName : 'None chosen', { yes: 'A screen is up', no: 'Nothing is up' }[f.screen.up] || '', known(f.screen.why) ? `Why: ${f.screen.why}` : '');
  add('Check-in website', { ok: 'It answers', gone: 'No internet', service: 'It does not answer' }[f.internet.state] || '', known(f.internet.lastTry) ? `Last asked ${at(f.internet.lastTry)}` : '');
  if (more.logFile) add('Log', more.logFile);
  return rows;
}

module.exports = { ownerRows };
