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

describe('the count and the failed label (a printer Windows calls ready while labels fail)', () => {
  const READY = { found: true, status: 3, workOffline: false, port: 'COM5', bluetooth: true, devices: [], radio: 'On' };
  function rig() {
    let t = 1_000_000;
    const ran = [];
    const state = { probe: READY };
    const kinds2 = new Map([[repairMod.RADIO_SCRIPT, 'radio'], [repairMod.PROBE_SCRIPT, 'probe'], [repairMod.WAKE_SCRIPT, 'wake']]);
    const r = repairMod.createPrinterRepair({
      runPowerShell: async (args) => {
        const kind = kinds2.get(Buffer.from(args[1], 'base64').toString('utf16le'));
        if (kind !== 'probe') ran.push(kind);
        if (kind === 'radio') return JSON.stringify({ ok: true, access: 'Allowed', before: 'On', after: 'On', resumed: false });
        if (kind === 'wake') return JSON.stringify({ port: 'COM5', opened: true, restarted: 0 });
        return JSON.stringify(state.probe);
      },
      printerName: () => 'D450', platform: 'win32', now: () => t,
      sleep: async (ms) => { t += ms; }, tuning: { offMs: 10, waitMs: 9000, pollMs: 3000 },
    });
    return { r, ran, state, advance: (ms) => { t += ms; } };
  }
  it('a repair that finds the printer ready while a label failed keeps the count, and the next try is the stronger one', async () => {
    const { r, ran, advance } = rig();
    r.noteFailure();
    await r.afterCheck(HEALTHY);
    assert.equal(r.status().last.outcome, 'ready-labels-fail');
    assert.equal(r.status().autoTries, 1, 'ready is not the end while a label failed');
    advance(5 * 60 * 1000 + 1); r.noteFailure();
    await r.afterCheck(HEALTHY);
    assert.equal(r.status().autoTries, 2);
    advance(5 * 60 * 1000 + 1); r.noteFailure();
    await r.afterCheck(HEALTHY);
    assert.equal(r.status().autoTries, 3);
    assert.ok(ran.includes('wake'), 'the third try goes on past ready to the wake step');
  });
  it('four tries, the full reset set up and the printer ready: its own sentence, one notification, no contradiction', async () => {
    let t = 1_000_000;
    const alerts = [];
    const steps = [];
    const kinds3 = new Map([[repairMod.RADIO_SCRIPT, 'radio'], [repairMod.PROBE_SCRIPT, 'probe'], [repairMod.WAKE_SCRIPT, 'wake'], [repairMod.FULL_RUN_SCRIPT, 'full']]);
    const r = repairMod.createPrinterRepair({
      runPowerShell: async (args) => {
        const kind = kinds3.get(Buffer.from(args[1], 'base64').toString('utf16le'));
        steps.push(kind);
        if (kind === 'radio') return JSON.stringify({ ok: true, access: 'Allowed', before: 'On', after: 'On', resumed: false });
        if (kind === 'wake') return JSON.stringify({ port: 'COM5', opened: true, restarted: 0 });
        if (kind === 'full') return JSON.stringify({ started: true, steps: [] });
        return JSON.stringify({ ...READY, fullReset: repairMod.FULL_RESET_VERSION });
      },
      printerName: () => 'D450', platform: 'win32', now: () => t, alert: (title, body) => alerts.push([title, body]),
      sleep: async (ms) => { t += ms; }, tuning: { offMs: 10, waitMs: 9000, pollMs: 3000 },
    });
    for (let i = 0; i < repairMod.AUTO_TRIES_MAX; i++) { r.noteFailure(); await r.afterCheck(HEALTHY); t += 5 * 60 * 1000 + 1; }
    assert.equal(r.status().autoTries, repairMod.AUTO_TRIES_MAX);
    assert.equal(r.status().last.outcome, 'ready-labels-fail');
    assert.ok(steps.includes('full'), 'the last try goes on to the full reset although Windows says ready');
    assert.equal(alerts.length, 1, 'one notification comes');
    assert.equal(alerts[0][0], 'Labels are not coming out', 'its title says what is wrong: Windows calls the printer connected');
    assert.match(alerts[0][1], /labels are not coming out/);
    const w = r.warnings();
    assert.equal(w.length, 1);
    assert.doesNotMatch(w[0].message, /still not ready/);
    assert.match(w[0].message, /labels are still not coming out/);
  });
  it('a printer that comes back and prints again gets its count back, so the next drop is repaired again', async () => {
    const { r, state, advance, ran } = rig();
    state.probe = OFFLINE;
    for (let i = 0; i < 4; i++) { await r.afterCheck(DOWN); advance(5 * 60 * 1000 + 1); }
    assert.equal(r.status().autoTries, 4);
    r.noteFailure();
    state.probe = READY;
    r.noteSuccess();                     // a label printed
    r.afterCheck(HEALTHY);
    assert.equal(r.status().autoTries, 0);
    ran.length = 0;
    state.probe = OFFLINE;
    await r.afterCheck(DOWN);            // the second drop
    assert.equal(r.status().autoTries, 1);
    assert.ok(ran.includes('radio'));
  });
});
