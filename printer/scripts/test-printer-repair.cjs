'use strict';
// The label printer's Bluetooth repair (print-server/printer-repair.js; owner 2026-12-09):
// when it runs by itself, what it does step by step, and that it never switches Bluetooth
// for a printer that is not Bluetooth, never more than once every five minutes, and stops
// on its own after three tries that did not help. PowerShell is a stand-in that answers
// like Windows would.

const assert = require('assert');
const path = require('path');
const fs = require('fs');
const repairMod = require('../print-server/printer-repair');
const { createPrinterRepair, repairWanted, probeReady, COOLDOWN_MS, AUTO_TRIES_MAX } = repairMod;

let failures = 0;
const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

// A stand-in Windows: `probes` answers each look in turn (the last one repeats), `radio`
// answers the switch. Records which script ran and the environment it was handed.
function fakeWindows({ probes, radio }) {
  const calls = [];
  let i = 0;
  const runPowerShell = async (args, opts) => {
    assert.strictEqual(args[0], '-EncodedCommand');
    const script = Buffer.from(args[1], 'base64').toString('utf16le');
    const kind = script === repairMod.RADIO_SCRIPT ? 'radio' : (script === repairMod.PROBE_SCRIPT ? 'probe' : 'other');
    calls.push({ kind, env: opts.env });
    if (kind === 'radio') return JSON.stringify(radio);
    const p = probes[Math.min(i++, probes.length - 1)];
    return JSON.stringify(p);
  };
  return { runPowerShell, calls };
}

const OFFLINE = { found: true, status: 8, workOffline: true, port: 'COM5', bluetooth: true, devices: [{ name: 'D450', status: 'Error' }], radio: 'On' };
const READY = { found: true, status: 0, workOffline: false, port: 'COM5', bluetooth: true, devices: [{ name: 'D450', status: 'OK' }], radio: 'On' };
const RADIO_OK = { ok: true, access: 'Allowed', before: 'On', after: 'On', resumed: true };

function make(win, extra = {}) {
  let t = 1_000_000;
  const alerts = [];
  const r = createPrinterRepair(Object.assign({
    runPowerShell: win.runPowerShell,
    printerName: () => 'D450',
    platform: 'win32',
    now: () => t,
    sleep: async (ms) => { t += ms; },
    alert: (title, body) => alerts.push({ title, body }),
    tuning: { offMs: 10, waitMs: 9000, pollMs: 3000 },
  }, extra));
  return { r, alerts, advance: (ms) => { t += ms; }, now: () => t };
}

test('repairWanted: only with a reason and a label to print (or club evening)', () => {
  const base = { now: 10_000_000, lastAutoAt: null, autoTries: 0 };
  assert.strictEqual(repairWanted({ ...base }), false, 'nothing wrong');
  assert.strictEqual(repairWanted({ ...base, offline: true }), false, 'offline on a Tuesday with nothing to print');
  assert.strictEqual(repairWanted({ ...base, offline: true, jobsWaiting: true }), true);
  assert.strictEqual(repairWanted({ ...base, offline: true, clubEvening: true }), true);
  assert.strictEqual(repairWanted({ ...base, recentFailure: true }), true);
  assert.strictEqual(repairWanted({ ...base, backlog: true, jobsWaiting: true }), true);
  assert.strictEqual(repairWanted({ ...base, offline: true, clubEvening: true, lastAutoAt: base.now - COOLDOWN_MS + 1 }), false, 'cool-down');
  assert.strictEqual(repairWanted({ ...base, offline: true, clubEvening: true, lastAutoAt: base.now - COOLDOWN_MS }), true);
  assert.strictEqual(repairWanted({ ...base, offline: true, clubEvening: true, autoTries: AUTO_TRIES_MAX }), false, 'gave up');
  assert.strictEqual(repairWanted({ ...base, offline: true, clubEvening: true, notBluetoothUntil: base.now + 1 }), false, 'not Bluetooth');
  assert.strictEqual(repairWanted({ ...base, offline: true, clubEvening: true, running: true }), false);
});

test('probeReady', () => {
  assert.strictEqual(probeReady(READY), true);
  assert.strictEqual(probeReady(OFFLINE), false);
  assert.strictEqual(probeReady({ ...READY, workOffline: true }), false);
  assert.strictEqual(probeReady({ ...READY, found: false }), false);
  assert.strictEqual(probeReady(null), false);
});

test('an offline Bluetooth printer: Bluetooth switched, printer back, "fixed", one notification', async () => {
  const win = fakeWindows({ probes: [OFFLINE, OFFLINE, READY], radio: RADIO_OK });
  const { r, alerts } = make(win);
  const res = await r.afterCheck({ warnings: [{ type: 'printerOffline' }], spooler: { count: 2 }, clubEvening: true });
  assert.strictEqual(res.outcome, 'fixed');
  assert.deepStrictEqual(win.calls.map((c) => c.kind), ['probe', 'radio', 'probe', 'probe']);
  assert.strictEqual(win.calls[1].env.AWANA_REPAIR_PRINTER, 'D450', 'the name rides in the environment');
  assert.strictEqual(win.calls[1].env.AWANA_REPAIR_OFF_MS, '10');
  assert.ok(res.steps.some((s) => /switching Bluetooth off and on/.test(s)));
  assert.ok(res.steps.some((s) => /use printer offline/.test(s)));
  assert.strictEqual(alerts.length, 1);
  assert.match(alerts[0].title, /reconnected/);
  assert.strictEqual(r.status().autoTries, 0, 'a repair that worked resets the count');
  assert.deepStrictEqual(r.warnings(), []);
});

test('never more than once in the cool-down', async () => {
  const win = fakeWindows({ probes: [OFFLINE], radio: RADIO_OK });
  const { r, advance } = make(win);
  const check = { warnings: [{ type: 'printerOffline' }], spooler: { count: 1 }, clubEvening: true };
  const first = await r.afterCheck(check);
  assert.strictEqual(first.outcome, 'still-offline');
  assert.strictEqual(r.afterCheck(check), null, 'right after');
  advance(COOLDOWN_MS);
  assert.ok(r.afterCheck(check), 'after five minutes');
});

test('three tries that do not help: stops by itself, says so once, /health warns; the button still works', async () => {
  const win = fakeWindows({ probes: [OFFLINE], radio: RADIO_OK });
  const { r, alerts, advance } = make(win);
  const check = { warnings: [{ type: 'printerOffline' }], spooler: { count: 1 }, clubEvening: true };
  for (let i = 0; i < AUTO_TRIES_MAX; i++) {
    const res = await r.afterCheck(check);
    assert.strictEqual(res.outcome, 'still-offline');
    advance(COOLDOWN_MS);
  }
  assert.strictEqual(r.afterCheck(check), null, 'gave up');
  assert.strictEqual(r.status().autoPaused, true);
  assert.strictEqual(alerts.length, 1, 'one notification, at the third');
  assert.match(alerts[0].body, /Fix the label printer connection/);
  const w = r.warnings();
  assert.strictEqual(w.length, 1);
  assert.strictEqual(w[0].type, 'printerRepairFailed');
  assert.strictEqual(typeof w[0].message, 'string');
  const manual = await r.repair('manual');
  assert.strictEqual(manual.outcome, 'still-offline');
  assert.strictEqual(r.status().autoPaused, false, 'a press lets the automatic tries start again');
});

test('a printer that is not Bluetooth is never switched by itself (and not asked about again for an hour)', async () => {
  const notBt = { ...OFFLINE, port: 'USB001', bluetooth: false, devices: [] };
  const win = fakeWindows({ probes: [notBt], radio: RADIO_OK });
  const { r, advance } = make(win);
  const check = { warnings: [{ type: 'printerOffline' }], spooler: { count: 1 }, clubEvening: true };
  const res = await r.afterCheck(check);
  assert.strictEqual(res.outcome, 'not-bluetooth');
  assert.ok(!win.calls.some((c) => c.kind === 'radio'));
  advance(COOLDOWN_MS);
  assert.strictEqual(r.afterCheck(check), null);
  // The tray's button switches anyway: the owner asked for it.
  const manual = await r.repair('manual');
  assert.ok(win.calls.some((c) => c.kind === 'radio'));
  assert.strictEqual(manual.outcome, 'still-offline');
});

test('a label that did not print starts one even with no offline warning', async () => {
  const win = fakeWindows({ probes: [OFFLINE, READY], radio: RADIO_OK });
  const { r } = make(win);
  assert.strictEqual(r.afterCheck({ warnings: [], spooler: { count: 0 }, clubEvening: false }), null);
  r.noteFailure();
  const res = await r.afterCheck({ warnings: [], spooler: { count: 0 }, clubEvening: false });
  assert.strictEqual(res.outcome, 'fixed');
});

test('Windows refuses the switch, no Bluetooth radio, printer not installed: plain words, nothing switched', async () => {
  let win = fakeWindows({ probes: [OFFLINE], radio: { ok: false, access: 'DeniedByUser', before: 'On' } });
  let res = await make(win).r.repair('manual');
  assert.strictEqual(res.outcome, 'denied');
  assert.match(res.message, /airplane mode/);
  win = fakeWindows({ probes: [{ ...OFFLINE, radio: 'none' }], radio: RADIO_OK });
  res = await make(win).r.repair('manual');
  assert.strictEqual(res.outcome, 'no-radio');
  assert.ok(!win.calls.some((c) => c.kind === 'radio'));
  win = fakeWindows({ probes: [{ found: false }], radio: RADIO_OK });
  res = await make(win).r.repair('manual');
  assert.strictEqual(res.outcome, 'not-found');
  assert.ok(!win.calls.some((c) => c.kind === 'radio'));
});

test('a printer that was fine says so ("was-fine"), and a broken answer is "error"', async () => {
  let win = fakeWindows({ probes: [READY], radio: RADIO_OK });
  assert.strictEqual((await make(win).r.repair('manual')).outcome, 'was-fine');
  const bad = { runPowerShell: async () => 'not json', calls: [] };
  assert.strictEqual((await make(bad).r.repair('manual')).outcome, 'error');
  const thrown = { runPowerShell: async () => { throw new Error('powershell missing'); } };
  assert.strictEqual((await make(thrown).r.repair('manual')).outcome, 'error');
});

test('off Windows or with no printer chosen nothing runs', async () => {
  const win = fakeWindows({ probes: [OFFLINE], radio: RADIO_OK });
  assert.strictEqual((await make(win, { platform: 'linux' }).r.repair('manual')).outcome, 'not-windows');
  assert.strictEqual((await make(win, { printerName: () => '' }).r.repair('manual')).outcome, 'no-printer');
  assert.strictEqual(win.calls.length, 0);
});

test('one repair at a time; it runs inside the guard (the printer chain)', async () => {
  const win = fakeWindows({ probes: [OFFLINE, READY], radio: RADIO_OK });
  let guarded = 0;
  const { r } = make(win, { guard: (fn) => { guarded++; return fn(); } });
  const a = r.repair('manual');
  const b = r.repair('manual');
  assert.strictEqual(a, b);
  await a;
  assert.strictEqual(guarded, 1);
});

test('the scripts take the printer name only from the environment', () => {
  for (const s of [repairMod.PROBE_SCRIPT, repairMod.RADIO_SCRIPT]) {
    assert.match(s, /\$env:AWANA_REPAIR_PRINTER/);
    assert.ok(!/D450/.test(s));
  }
  assert.match(repairMod.RADIO_SCRIPT, /SetStateAsync\('Off'\)/);
  assert.match(repairMod.RADIO_SCRIPT, /SetStateAsync\('On'\)/);
  assert.match(repairMod.PROBE_SCRIPT, /BTHENUM/);
});

test('wired: the printer check asks it, a failed label is noted, /health shows it, the tray runs it', () => {
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  assert.match(read('print-server/server/spooler.js'), /\$printerRepair\.printerRepair\.afterCheck\(\{ warnings, spooler, clubEvening: \$station\.inStationWindow\(\) \}\)/);
  assert.match(read('print-server/server/printing.js'), /\$printerRepair\.printerRepair\.noteFailure\(\)/);
  const updates = read('print-server/server/updates.js');
  assert.match(updates, /warnings\.push\(\.\.\.\$printerRepair\.printerRepair\.warnings\(\)\);/);
  assert.match(updates, /printerRepair: \$printerRepair\.printerRepair\.status\(\),/);
  assert.match(read('print-server/server.js'), /repairPrinter: \(\) => \$printerRepair\.printerRepair\.repair\('manual'\)/);
  assert.match(read('print-server/server/printer-repair.js'), /guard: \(fn\) => \$printing\.withPrinter\(fn\)/);
});

(async () => {
  for (const t of tests) {
    try { await t.fn(); console.log(`  ok  ${t.name}`); } catch (e) { failures++; console.error(`  FAIL ${t.name}\n${e && e.stack}`); }
  }
  console.log(failures ? `\n${failures} failed` : `\nAll ${tests.length} printer-repair tests passed`);
  process.exit(failures ? 1 : 0);
})();
