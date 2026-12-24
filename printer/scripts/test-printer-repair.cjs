'use strict';
// The label printer's Bluetooth repair (print-server/printer-repair.js; owner 2026-12-09):
// when it runs by itself, what it does step by step, and that it never switches Bluetooth
// for a printer that is not Bluetooth, never more than once every five minutes, and stops
// on its own after three tries that did not help. PowerShell is a stand-in that answers
// like Windows would.

require('./print-safety.cjs');   // FIRST: no test ever prints on a real printer (owner 2026-12-11)
const assert = require('assert');
const path = require('path');
const fs = require('fs');
const repairMod = require('../print-server/printer-repair');
const { createPrinterRepair, repairWanted, probeReady, levelForTry, LEVEL, COOLDOWN_MS, AUTO_TRIES_MAX, FULL_RESET_VERSION } = repairMod;

let failures = 0;
const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

// A stand-in Windows: `probes` answers each look in turn (the last one repeats), `radio`
// answers the switch. Records which script ran and the environment it was handed.
function fakeWindows({ probes, radio, wake = { port: 'COM5', opened: true, restarted: 1 }, full = { started: true, ok: true, steps: ['restarting the Windows Bluetooth service'] }, elevate = { ran: true, exit: 0 }, onElevate }) {
  const calls = [];
  let i = 0;
  const kinds = new Map([
    [repairMod.RADIO_SCRIPT, 'radio'], [repairMod.PROBE_SCRIPT, 'probe'], [repairMod.WAKE_SCRIPT, 'wake'],
    [repairMod.FULL_RUN_SCRIPT, 'full'], [repairMod.ELEVATE_SCRIPT, 'elevate'],
  ]);
  const runPowerShell = async (args, opts) => {
    assert.strictEqual(args[0], '-EncodedCommand');
    const script = Buffer.from(args[1], 'base64').toString('utf16le');
    const kind = kinds.get(script) || 'other';
    calls.push({ kind, env: opts.env });
    if (kind === 'radio') return JSON.stringify(radio);
    if (kind === 'wake') return JSON.stringify(wake);
    if (kind === 'full') return JSON.stringify(full);
    if (kind === 'elevate') { if (onElevate) onElevate(); return JSON.stringify(elevate); }
    assert.strictEqual(kind, 'probe');
    const p = probes[Math.min(i++, probes.length - 1)];
    return JSON.stringify(typeof p === 'function' ? p() : p);
  };
  return { runPowerShell, calls, kinds: () => calls.map((c) => c.kind) };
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
  assert.deepStrictEqual(win.kinds().filter((k) => k !== 'probe'), ['radio'], 'the first try is the quick one');
  assert.strictEqual(r.afterCheck(check), null, 'right after');
  advance(COOLDOWN_MS);
  assert.ok(r.afterCheck(check), 'after five minutes');
});

test('a printer that comes back by itself starts the count again, so the next drop is repaired and /health stops saying it gave up', async () => {
  const win = fakeWindows({ probes: [OFFLINE], radio: RADIO_OK });
  const { r, advance } = make(win);
  const down = { warnings: [{ type: 'printerOffline' }], spooler: { count: 1 }, clubEvening: true };
  for (let i = 0; i < AUTO_TRIES_MAX; i++) { await r.afterCheck(down); advance(COOLDOWN_MS); }
  assert.strictEqual(r.status().autoPaused, true);
  assert.strictEqual(r.warnings().length, 1, 'it gave up and says so');
  assert.strictEqual(r.afterCheck(down), null, 'and a printer that is still down is not tried again');
  assert.strictEqual(r.status().autoPaused, true, 'still down: the count stays');
  // The printer is switched on and Windows reconnects it: nobody pressed anything.
  const up = { warnings: [], spooler: { unknown: false, count: 0, stuck: false, errorStatuses: [] }, clubEvening: true };
  assert.strictEqual(r.afterCheck(up), null);
  assert.strictEqual(r.status().autoTries, 0);
  assert.deepStrictEqual(r.warnings(), [], 'the warning is gone');
  // It drops again an hour later: the repair runs.
  advance(60 * 60 * 1000);
  assert.ok(r.afterCheck(down), 'the second drop of the night is repaired again');
});

test('a look that is not healthy never starts the count again', async () => {
  const win = fakeWindows({ probes: [OFFLINE], radio: RADIO_OK });
  const { r, advance } = make(win);
  const down = { warnings: [{ type: 'printerOffline' }], spooler: { count: 1 }, clubEvening: true };
  for (let i = 0; i < AUTO_TRIES_MAX; i++) { await r.afterCheck(down); advance(COOLDOWN_MS); }
  const notFine = [
    { warnings: [{ type: 'printerNotFound' }], spooler: { unknown: true, count: null, stuck: false } },
    { warnings: [{ type: 'spoolerCheckFailed' }], spooler: { unknown: true, count: null, stuck: false } },
    { warnings: [], spooler: { unknown: false, count: 4, stuck: true, errorStatuses: [] } },
  ];
  for (const look of notFine) {
    r.afterCheck({ ...look, clubEvening: false });
    assert.strictEqual(r.status().autoTries, AUTO_TRIES_MAX, JSON.stringify(look));
  }
});

test('the ladder: tries 1-2 switch Bluetooth, 3 also wakes the link, 4 also runs the full reset (when set up)', () => {
  assert.deepStrictEqual([1, 2, 3, 4].map(levelForTry), [LEVEL.radio, LEVEL.radio, LEVEL.wake, LEVEL.full]);
  assert.strictEqual(AUTO_TRIES_MAX, 4);
});

test('four tries that do not help climb the ladder, then stop by itself, say so once, /health warns; the button still works', async () => {
  const set = { ...OFFLINE, fullReset: FULL_RESET_VERSION };
  const win = fakeWindows({ probes: [set], radio: RADIO_OK });
  let restarts = 0;
  const { r, alerts, advance } = make(win, { restartHelper: () => { restarts++; } });
  const check = { warnings: [{ type: 'printerOffline' }], spooler: { count: 1 }, clubEvening: true };
  const ran = [];
  for (let i = 0; i < AUTO_TRIES_MAX; i++) {
    const before = win.calls.length;
    const res = await r.afterCheck(check);
    assert.strictEqual(res.outcome, 'still-offline');
    ran.push(win.calls.slice(before).map((c) => c.kind).filter((k) => k !== 'probe'));
    advance(COOLDOWN_MS);
  }
  assert.deepStrictEqual(ran, [['radio'], ['radio'], ['radio', 'wake'], ['radio', 'wake', 'full']]);
  assert.strictEqual(restarts, 3, 'a fresh print helper after the wake and after the full reset');
  const fullCall = win.calls.find((c) => c.kind === 'full');
  assert.match(fullCall.env.AWANA_REPAIR_ID, /^[A-Za-z0-9-]{8,64}$/, 'an id the SYSTEM script accepts');
  assert.strictEqual(fullCall.env.AWANA_REPAIR_PRINTER, 'D450');
  assert.strictEqual(r.afterCheck(check), null, 'gave up');
  assert.strictEqual(r.status().autoPaused, true);
  assert.strictEqual(alerts.length, 1, 'one notification, at the last');
  assert.match(alerts[0].body, /Fix the label printer connection/);
  const w = r.warnings();
  assert.strictEqual(w.length, 1);
  assert.strictEqual(w[0].type, 'printerRepairFailed');
  const manual = await r.repair('manual');
  assert.strictEqual(manual.outcome, 'still-offline');
  assert.strictEqual(r.status().autoPaused, false, 'a press lets the automatic tries start again');
});

test('the wake step can be what fixes it', async () => {
  const win = fakeWindows({ probes: [OFFLINE, OFFLINE, OFFLINE, OFFLINE, READY], radio: RADIO_OK });
  const { r } = make(win, { tuning: { offMs: 10, waitMs: 6000, pollMs: 3000 } });
  const res = await r.repair('manual');
  assert.strictEqual(res.outcome, 'fixed');
  assert.ok(win.kinds().includes('wake'));
  assert.ok(!win.kinds().includes('full'));
  assert.ok(res.steps.some((m) => /opened COM5/.test(m)));
  assert.ok(res.steps.some((m) => /sent 1 stuck label again/.test(m)));
});

test('the full reset is skipped, and said, when it is not set up', async () => {
  const win = fakeWindows({ probes: [OFFLINE], radio: RADIO_OK });
  const { r } = make(win);
  const res = await r.repair('manual');
  assert.strictEqual(res.outcome, 'needs-setup');
  assert.ok(!win.kinds().includes('full'));
  assert.match(res.message, /Set up the full printer reset/);
  assert.strictEqual(r.status().fullReset, 'not-set-up');
});

test('the full reset brings it back; a task Windows would not start is said', async () => {
  const set = { ...OFFLINE, fullReset: FULL_RESET_VERSION };
  let ready = false;
  let win = fakeWindows({ probes: [() => (ready ? { ...READY, fullReset: FULL_RESET_VERSION } : set)], radio: RADIO_OK,
    full: { started: true, ok: true, steps: ['restarting the Windows Bluetooth service', 'restarting the Windows print queue service (waiting labels are kept)'] } });
  const orig = win.runPowerShell;
  win.runPowerShell = async (args, opts) => { const out = await orig(args, opts); if (win.calls[win.calls.length - 1].kind === 'full') ready = true; return out; };
  let res = await make(win).r.repair('manual');
  assert.strictEqual(res.outcome, 'fixed');
  assert.ok(res.steps.some((m) => /print queue service/.test(m)), 'the SYSTEM script\'s steps are shown');
  win = fakeWindows({ probes: [set], radio: RADIO_OK, full: { started: false, ok: false } });
  res = await make(win).r.repair('manual');
  assert.strictEqual(res.outcome, 'still-offline');
  assert.ok(res.steps.some((m) => /did not start the full reset/.test(m)));
});

test('one-time setup: asks Windows (elevated), then looks; a "no" is "declined"', async () => {
  let installed = false;
  let win = fakeWindows({ probes: [() => ({ ...READY, fullReset: installed ? FULL_RESET_VERSION : null })], radio: RADIO_OK, onElevate: () => { installed = true; } });
  let { r } = make(win);
  assert.strictEqual(await r.checkFullReset(), 'not-set-up');
  const ok = await r.setupFullReset();
  assert.deepStrictEqual(ok, { ok: true, outcome: 'ready' });
  const el = win.calls.find((c) => c.kind === 'elevate');
  assert.strictEqual(Buffer.from(el.env.AWANA_SETUP_B64, 'base64').toString('utf16le'), repairMod.fullResetSetupScript());
  assert.strictEqual(r.status().fullReset, 'ready');
  win = fakeWindows({ probes: [{ ...READY, fullReset: null }], radio: RADIO_OK, elevate: { ran: false, error: 'The operation was canceled by the user.' } });
  ({ r } = make(win));
  assert.deepStrictEqual(await r.setupFullReset(), { ok: false, outcome: 'declined' });
  win = fakeWindows({ probes: [{ ...READY, fullReset: 0 + FULL_RESET_VERSION - 1 || null }], radio: RADIO_OK });
  ({ r } = make(win));
  assert.notStrictEqual(await r.checkFullReset(), 'ready');
  assert.deepStrictEqual(await make(win, { platform: 'linux' }).r.setupFullReset(), { ok: false, outcome: 'not-windows' });
});

test('the full reset is locked down: Program Files script, SYSTEM task any user may start, request is data only', () => {
  const setup = repairMod.fullResetSetupScript();
  assert.match(setup, /Join-Path \$env:ProgramFiles 'KVBC Awana Printer Reset'/, 'the script lives where only administrators write');
  assert.match(setup, /\$acl\.SetOwner\(\$admins\)/);
  assert.match(setup, /SetAccessRuleProtection\(\$true, \$false\)/);
  assert.match(setup, /'S-1-5-32-545'\), 'ReadAndExecute'/, 'users only read the script folder');
  assert.match(setup, /RegisterTaskDefinition\('KVBC Awana printer reset', \$def, 6, 'SYSTEM', \$null, 5, 'D:P\(A;;FA;;;SY\)\(A;;FA;;;BA\)\(A;;GRGX;;;AU\)'\)/);
  assert.match(setup, /ReparsePoint\)\) \{ throw 'the request folder is a link' \}/);
  // The SYSTEM script is embedded whole, not read from a file a user could change.
  const b64 = setup.match(/FromBase64String\('([A-Za-z0-9+/=]+)'\)/)[1];
  assert.strictEqual(Buffer.from(b64, 'base64').toString('utf8'), repairMod.FULL_RESET_SCRIPT);
  // The command Windows elevates fits on a command line.
  assert.ok(Buffer.from(setup, 'utf16le').toString('base64').length < 30000);
  const sys = repairMod.FULL_RESET_SCRIPT;
  assert.match(sys, /if \(\$raw\.Length -gt 2000\)/);
  assert.match(sys, /\$id -notmatch '\^\[A-Za-z0-9-\]\{8,64\}\$'/);
  assert.match(sys, /\$name -notmatch '\^\[\\p\{L\}/, 'the printer name is checked before any use');
  assert.match(sys, /Restart-Service -Name bthserv -Force/);
  assert.match(sys, /Disable-PnpDevice -InstanceId \$d\.InstanceId -Confirm:\$false/);
  assert.match(sys, /Restart-Service -Name Spooler -Force/);
  assert.match(sys, /WriteAllText\(\(Join-Path \$bin 'result\.json'\)/, 'its result goes where only administrators write');
  assert.ok(!/Invoke-Expression|iex |& \$/.test(sys), 'it never runs anything the request names');
  assert.match(repairMod.ELEVATE_SCRIPT, /-Verb RunAs/);
});

test('the request folder cannot be swapped for a link after setup (IP-20261216-11)', () => {
  assert.ok(FULL_RESET_VERSION >= 2, 'the version moved, so the app offers the setup again');
  const setup = repairMod.fullResetSetupScript();
  // Users create and write the request, never delete or replace it; the folder is protected.
  assert.ok(!/'Modify'/.test(setup), 'no Modify (it includes Delete) for anyone');
  assert.match(setup, /\$userWrite = \[System\.Security\.AccessControl\.FileSystemRights\]'CreateFiles, WriteData, AppendData, WriteAttributes, WriteExtendedAttributes, ReadPermissions, Synchronize'/);
  assert.ok(!/Delete/.test(setup.match(/\$userWrite = [^\n]+/)[0]));
  assert.match(setup, /foreach \(\$sid in 'S-1-5-32-545', 'S-1-3-4'\) \{ \$racl\.AddAccessRule\([^\n]+\$userWrite, \$inh/, 'users and OWNER RIGHTS get the write set only');
  assert.match(setup, /\$racl\.SetOwner\(\$admins\)\n\$racl\.SetAccessRuleProtection\(\$true, \$false\)/, 'the request folder is protected and owned by administrators');
  assert.ok(!/Get-Acl -LiteralPath \$reqDir/.test(setup), 'nothing inherited from ProgramData (its CREATOR OWNER full control)');
  // The SYSTEM script refuses a link before it reads anything, and writes fixed words only.
  const sys = repairMod.FULL_RESET_SCRIPT;
  assert.match(sys, /-band \[System\.IO\.FileAttributes\]::ReparsePoint/);
  const linkCheck = sys.indexOf('if ((Test-Link $reqDir) -or (Test-Link $req)) {');
  assert.ok(linkCheck > 0 && linkCheck < sys.indexOf('ReadAllText($req)'), 'the folder and the file are checked before the read');
  assert.match(sys, /reason = 'link'/);
  assert.ok(!/Exception/.test(sys), 'no error text is written');
  assert.ok(!/\$steps\.Add\([^)]*\$(?!why\))/.test(sys.replace(/\$steps\.Add\('stopped: ' \+ \$why\)/g, '')), 'every step is fixed words');
  assert.ok(!/FriendlyName\)/.test(sys.split('\n').filter((l) => l.includes('$steps.Add')).join('\n')));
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
  assert.strictEqual(manual.outcome, 'needs-setup');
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
  let res = await make(win).r.repair('automatic', LEVEL.radio);
  assert.strictEqual(res.outcome, 'denied');
  assert.match(res.message, /airplane mode/);
  win = fakeWindows({ probes: [{ ...OFFLINE, radio: 'none' }], radio: RADIO_OK });
  res = await make(win).r.repair('automatic', LEVEL.radio);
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
  for (const s of [repairMod.PROBE_SCRIPT, repairMod.RADIO_SCRIPT, repairMod.WAKE_SCRIPT, repairMod.FULL_RUN_SCRIPT]) {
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
  assert.match(read('print-server/server/printer-repair.js'), /restartHelper: \(\) => \$printing\.printHelper\.stop\(\)/);
  assert.match(read('print-server/server.js'), /setupFullPrinterReset: \(\) => \$printerRepair\.printerRepair\.setupFullReset\(\)/);
});

(async () => {
  for (const t of tests) {
    try { await t.fn(); console.log(`  ok  ${t.name}`); } catch (e) { failures++; console.error(`  FAIL ${t.name}\n${e && e.stack}`); }
  }
  console.log(failures ? `\n${failures} failed` : `\nAll ${tests.length} printer-repair tests passed`);
  process.exit(failures ? 1 : 0);
})();
