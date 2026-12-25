// The printer line of the check-in page, run as it is in the page: its own block of phone.html with a
// pretend document and service, and the real printLabel. What "I looked at it" sends, and which names it forgets.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { PHONE_PAGE } from '../checkin/checkin-page.mjs';
import { printLabel } from '../checkin/desk-transport.js';

const src = readFileSync(PHONE_PAGE, 'utf8');
const block = src.slice(src.indexOf('// The print station, in one line:'), src.indexOf('// ── An out-of-date page says so'));

function page() {
  const els = {};
  const $ = (id) => {
    if (!els[id]) els[id] = { id, hidden: true, on: {}, attrs: {}, addEventListener(e, fn) { this.on[e] = fn; }, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; }, appendChild() {}, click() { this.on.click.call(this); } };
    return els[id];
  };
  const p = { $, sent: [], toasts: [], flagged: [], takes: true };
  const desk = {
    printStatus: async () => ({ stations: [{ stationId: 's', lastSeenAt: new Date().toISOString(), printer: { state: 'ok' } }], checkThePrinter: [...p.flagged], claims: { printed: 4 } }),
    looked: async (ids) => { p.sent.push(ids); if (p.takes) p.flagged = p.flagged.filter((id) => !ids.includes(id)); return p.takes; },
  };
  const run = new Function('$', 'desk', 'printLabel', 'el', 'toast', 'unlockedState', `${block}\nreturn { rememberJob, refreshStatus, names: function() { return JOB_NAMES; } };`);
  Object.assign(p, run($, desk, printLabel, () => ({}), (t) => p.toasts.push(t), true));
  p.look = async () => { p.refreshStatus(); await new Promise((r) => setTimeout(r, 5)); return $('print-led').textContent; };
  p.press = async () => { $('print-looked').click(); await new Promise((r) => setTimeout(r, 5)); return $('print-led').textContent; };
  return p;
}

describe('"I looked at it" on the check-in page', () => {
  it('clears the tags the line showed, keeps the others flagged, and still knows their names', async () => {
    const p = page();
    p.rememberJob('job-ava', 'Ava Stone');
    p.rememberJob('job-ben', 'Ben Stone');
    p.rememberJob('job-cam', 'Cam Lee');   // still waiting to print
    p.flagged = ['job-ava'];
    assert.equal(await p.look(), 'Check Ava’s tag');
    p.flagged.push('job-ben');             // went wrong since the line was drawn
    assert.equal(await p.press(), 'Check Ben’s tag');
    assert.deepEqual(p.sent, [['job-ava']]);
    assert.deepEqual(p.names(), { 'job-ben': 'Ben', 'job-cam': 'Cam' });
    assert.equal(await p.press(), 'Printed 4');
    p.flagged = ['job-cam'];
    assert.equal(await p.look(), 'Check Cam’s tag');
  });

  it('a press the service did not take forgets nothing and says so', async () => {
    const p = page();
    p.rememberJob('job-ava', 'Ava Stone');
    p.flagged = ['job-ava'];
    await p.look();
    p.takes = false;
    assert.equal(await p.press(), 'Check Ava’s tag');
    assert.deepEqual(p.names(), { 'job-ava': 'Ava' });
    assert.match(p.toasts.join(), /Could not clear it/);
  });
});
