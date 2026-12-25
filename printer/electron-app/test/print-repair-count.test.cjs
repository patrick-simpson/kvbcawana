'use strict';
// The Bluetooth repair's count of automatic tries (print-server/printer-repair.js), run with a stand-in Windows.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const repairMod = require('../../print-server/printer-repair.js');

const OFFLINE = { found: true, status: 8, workOffline: true, port: 'COM5', bluetooth: true, devices: [{ name: 'D450', status: 'Error' }], radio: 'On' };
const kinds = new Map([[repairMod.RADIO_SCRIPT, 'radio'], [repairMod.PROBE_SCRIPT, 'probe']]);
async function runPowerShell(args) {
  const kind = kinds.get(Buffer.from(args[1], 'base64').toString('utf16le'));
  if (kind === 'radio') return JSON.stringify({ ok: true, access: 'Allowed', before: 'On', after: 'On', resumed: false });
  return JSON.stringify(OFFLINE);
}
function make() {
  let t = 1_000_000;
  const r = repairMod.createPrinterRepair({
    runPowerShell, printerName: () => 'D450', platform: 'win32', now: () => t,
    sleep: async (ms) => { t += ms; }, tuning: { offMs: 10, waitMs: 9000, pollMs: 3000 },
  });
  return { r, advance: (ms) => { t += ms; } };
}
const DOWN = { warnings: [{ type: 'printerOffline' }], spooler: { count: 1 }, clubEvening: true };
const HEALTHY = { warnings: [], spooler: { count: 0, stuck: false }, clubEvening: true };

describe('the repair count goes back to 0 only when no label failed lately', () => {
  it('a healthy look during the wait resets the count when nothing failed', async () => {
    const { r } = make();
    await r.afterCheck(DOWN);
    assert.equal(r.status().autoTries, 1);
    r.afterCheck(HEALTHY);
    assert.equal(r.status().autoTries, 0);
  });
  it('a healthy look with a label that failed a moment ago leaves the count alone', async () => {
    const { r, advance } = make();
    await r.afterCheck(DOWN);
    r.noteFailure();
    r.afterCheck(HEALTHY);
    assert.equal(r.status().autoTries, 1, 'Windows said ready but a label failed: the stronger steps must still come');
    // Ten minutes on with no new failure, the same look does reset it.
    advance(10 * 60 * 1000 + 1);
    r.afterCheck(HEALTHY);
    assert.equal(r.status().autoTries, 0);
  });
});
