'use strict';
// The label printer's Bluetooth repair (owner 2026-12-09, after a club night with no labels:
// "a diagnostic tool that would automatically repair the Bluetooth connection to the label
// printer"; asked: the usual fix is "Reconnect in Windows", and the printer is the only
// Bluetooth device on the laptop, so switching the laptop's Bluetooth off and on is safe).
//
// What it does, one step at a time, every step written to the log and kept for /health:
//   1. look: is the printer installed, does Windows say it is offline, is it a Bluetooth
//      printer (its COM port belongs to a Bluetooth device, or a paired Bluetooth device
//      carries its name), and is the Bluetooth radio on;
//   2. switch the Bluetooth radio off and on again (Windows.Devices.Radios: no admin rights
//      needed, the same switch as the Action Centre's Bluetooth tile); a radio that is off
//      is just switched on;
//   3. ask Windows to stop treating the printer as "Use printer offline" (best effort);
//   4. look again, every few seconds for up to WAIT_MS, until Windows says it is ready.
//
// Automatic only when there is a reason (repairWanted): Windows says the printer is
// offline, or labels are stuck in its queue, or a label failed, AND a label is actually
// waiting or it is club evening. At most once every COOLDOWN_MS; after AUTO_TRIES_MAX
// automatic tries that did not help it stops trying by itself (a printer that is switched
// off is not fixed by Bluetooth) until a repair works or someone presses the tray's button.
// A printer that is not Bluetooth is never switched automatically. Nothing here is on the
// print path: a label never waits for a repair it did not ask for.
//
// Electron-free and Windows-free: the PowerShell runner, the clock and the sleeps are
// handed in, so every case is tested anywhere (scripts/test-printer-repair.cjs).

const COOLDOWN_MS = 5 * 60 * 1000;
const AUTO_TRIES_MAX = 3;
const RADIO_OFF_MS = 3000;          // Bluetooth off this long before it goes on again
const WAIT_MS = 30 * 1000;          // then up to this long for the printer to come back
const POLL_MS = 3000;
const FAILURE_FRESH_MS = 10 * 60 * 1000;
const NOT_BLUETOOTH_HOLD_MS = 60 * 60 * 1000;

// Get-Printer's PrinterStatus values that mean "not printing" (spooler.js's table).
const NOT_READY = new Set([1, 2, 4, 5, 7, 8]);

// The printer name only ever rides in an environment variable (never script text).
const PROBE_SCRIPT = `
$ErrorActionPreference = 'Stop'
$name = $env:AWANA_REPAIR_PRINTER
$out = [ordered]@{ found = $false; status = $null; workOffline = $null; port = $null; bluetooth = $false; devices = @(); radio = $null }
try {
  $p = Get-Printer -Name $name
  $out.found = $true
  $out.status = [int]$p.PrinterStatus
  $out.port = [string]$p.PortName
  try { $w = Get-CimInstance Win32_Printer | Where-Object { $_.Name -eq $name } | Select-Object -First 1; if ($w) { $out.workOffline = [bool]$w.WorkOffline } } catch {}
} catch {}
try {
  if ($out.port -match '^(COM\\d+):?$') {
    $com = $Matches[1]
    $dev = Get-CimInstance Win32_PnPEntity | Where-Object { $_.Name -like "*($com)" } | Select-Object -First 1
    if ($dev -and $dev.PNPDeviceID -like 'BTHENUM*') { $out.bluetooth = $true }
  }
  if ($out.port -match 'BTH|Bluetooth') { $out.bluetooth = $true }
} catch {}
try {
  $words = @(($name -split '[^A-Za-z0-9]+') | Where-Object { $_.Length -ge 3 })
  $bt = @(Get-PnpDevice -Class Bluetooth -ErrorAction SilentlyContinue | Where-Object { $fn = [string]$_.FriendlyName; @($words | Where-Object { $fn -like "*$_*" }).Count -gt 0 })
  $out.devices = @($bt | Select-Object -First 5 | ForEach-Object { [ordered]@{ name = [string]$_.FriendlyName; status = [string]$_.Status } })
  if ($bt.Count -gt 0) { $out.bluetooth = $true }
} catch {}
try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
  function Await($op, $type) { $t = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(-1) | Out-Null; $t.Result }
  [Windows.Devices.Radios.Radio,Windows.System.Devices,ContentType=WindowsRuntime] | Out-Null
  $radios = Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
  $r = $radios | Where-Object { $_.Kind -eq 'Bluetooth' } | Select-Object -First 1
  if ($r) { $out.radio = [string]$r.State } else { $out.radio = 'none' }
} catch {}
$out | ConvertTo-Json -Compress -Depth 4
`.trim();

const RADIO_SCRIPT = `
$ErrorActionPreference = 'Stop'
$out = [ordered]@{ ok = $false; access = $null; before = $null; after = $null; resumed = $null }
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($op, $type) { $t = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(-1) | Out-Null; $t.Result }
[Windows.Devices.Radios.Radio,Windows.System.Devices,ContentType=WindowsRuntime] | Out-Null
[Windows.Devices.Radios.RadioAccessStatus,Windows.System.Devices,ContentType=WindowsRuntime] | Out-Null
$out.access = [string](Await ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus]))
$radios = Await ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])
$r = $radios | Where-Object { $_.Kind -eq 'Bluetooth' } | Select-Object -First 1
if (-not $r) { $out.before = 'none'; $out | ConvertTo-Json -Compress; exit 0 }
$out.before = [string]$r.State
if ($out.before -eq 'On') {
  $s = [string](Await ($r.SetStateAsync('Off')) ([Windows.Devices.Radios.RadioAccessStatus]))
  if ($s -ne 'Allowed') { $out.access = $s; $out | ConvertTo-Json -Compress; exit 0 }
  Start-Sleep -Milliseconds ([int]$env:AWANA_REPAIR_OFF_MS)
}
$s = [string](Await ($r.SetStateAsync('On')) ([Windows.Devices.Radios.RadioAccessStatus]))
$out.access = $s
$out.after = [string]$r.State
$out.ok = ($s -eq 'Allowed')
try {
  $name = $env:AWANA_REPAIR_PRINTER
  $w = Get-CimInstance Win32_Printer | Where-Object { $_.Name -eq $name } | Select-Object -First 1
  if ($w -and $w.WorkOffline) { Set-CimInstance -InputObject $w -Property @{ WorkOffline = $false }; $out.resumed = $true }
} catch { $out.resumed = $false }
$out | ConvertTo-Json -Compress
`.trim();

function parseJson(raw) {
  try {
    const v = JSON.parse(String(raw || '').trim());
    return v && typeof v === 'object' ? v : null;
  } catch { return null; }
}

/** Is the printer ready, from a probe? (found, not offline, not "Use printer offline") */
function probeReady(p) {
  return !!(p && p.found && !NOT_READY.has(Number(p.status)) && p.workOffline !== true);
}

/**
 * Should the app try a repair by itself now? Pure.
 * @param {{ offline?: boolean, backlog?: boolean, jobsWaiting?: boolean, recentFailure?: boolean,
 *           clubEvening?: boolean, now: number, lastAutoAt?: number|null, autoTries?: number,
 *           notBluetoothUntil?: number, running?: boolean }} s
 */
function repairWanted(s) {
  if (s.running) return false;
  if (!(s.offline || s.backlog || s.recentFailure)) return false;
  if (!(s.jobsWaiting || s.recentFailure || s.clubEvening)) return false;
  if ((s.autoTries || 0) >= AUTO_TRIES_MAX) return false;
  if (s.notBluetoothUntil && s.now < s.notBluetoothUntil) return false;
  if (s.lastAutoAt != null && s.now - s.lastAutoAt < COOLDOWN_MS) return false;
  return true;
}

const OUTCOME_WORDS = {
  fixed: 'The label printer is connected again.',
  'was-fine': 'Windows says the label printer is ready. Bluetooth was restarted anyway.',
  'still-offline': 'Bluetooth was restarted, but Windows still says the label printer is offline. Turn the printer off and on, make sure it is charged, then try again.',
  'no-radio': 'This computer has no Bluetooth that the app can switch. Reconnect the printer in Windows Settings → Bluetooth & devices.',
  denied: 'Windows would not let the app switch Bluetooth (is airplane mode on?). Reconnect the printer in Windows Settings → Bluetooth & devices.',
  'not-found': 'The label printer is not installed in Windows. Pair it again in Windows Settings → Bluetooth & devices.',
  'not-bluetooth': 'The label printer is not connected by Bluetooth, so the app left Bluetooth alone.',
  'no-printer': 'No label printer is chosen yet.',
  'not-windows': 'Bluetooth repair only runs on Windows.',
  error: 'The repair could not run. Reconnect the printer in Windows Settings → Bluetooth & devices.',
};

/**
 * @param {{ runPowerShell: (args: string[], opts: object) => Promise<string>,
 *           printerName: () => string, platform?: string, now?: () => number,
 *           sleep?: (ms: number) => Promise<void>, log?: (m: string) => void,
 *           alert?: (title: string, body: string) => void,
 *           guard?: <T>(fn: () => Promise<T>) => Promise<T>,
 *           tuning?: { offMs?: number, waitMs?: number, pollMs?: number } }} deps
 */
function createPrinterRepair(deps) {
  const now = deps.now || Date.now;
  const sleep = deps.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const log = deps.log || (() => {});
  const alert = deps.alert || (() => {});
  const guard = deps.guard || ((fn) => fn());
  const platform = deps.platform || process.platform;
  const tuning = Object.assign({ offMs: RADIO_OFF_MS, waitMs: WAIT_MS, pollMs: POLL_MS }, deps.tuning || {});

  let running = null;
  let last = null;              // { at, trigger, outcome, message, steps }
  let lastAutoAt = null;
  let autoTries = 0;
  let lastFailureAt = null;
  let notBluetoothUntil = 0;

  // -EncodedCommand (UTF-16LE base64): the scripts have quotes and newlines that a
  // -Command argument would hand to PowerShell mangled.
  const encoded = (script) => ['-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
  function env(name, extra) {
    return Object.assign({}, process.env, { AWANA_REPAIR_PRINTER: String(name || '') }, extra || {});
  }
  async function probe(name) {
    try {
      return parseJson(await deps.runPowerShell(encoded(PROBE_SCRIPT), { timeout: 20000, env: env(name) }));
    } catch (e) {
      return parseJson(e && e.stdout);
    }
  }
  async function switchRadio(name) {
    try {
      return parseJson(await deps.runPowerShell(encoded(RADIO_SCRIPT), {
        timeout: 30000 + tuning.offMs, env: env(name, { AWANA_REPAIR_OFF_MS: String(tuning.offMs) }),
      }));
    } catch (e) {
      return parseJson(e && e.stdout);
    }
  }

  async function run(trigger) {
    const steps = [];
    const step = (m) => { steps.push(m); log(`[printer-repair] ${m}`); };
    const name = String(deps.printerName() || '').trim();
    const manual = trigger === 'manual';
    const finish = (outcome) => {
      last = { at: new Date(now()).toISOString(), trigger, outcome, message: OUTCOME_WORDS[outcome], steps };
      log(`[printer-repair] ${trigger}: ${outcome}`);
      return last;
    };
    if (platform !== 'win32') return finish('not-windows');
    if (!name) return finish('no-printer');
    step(`looking at "${name}"`);
    const before = await probe(name);
    if (!before) { step('Windows did not answer the look'); return finish('error'); }
    step(`installed: ${before.found ? 'yes' : 'no'}, status ${before.status}, port ${before.port || '?'}, Bluetooth printer: ${before.bluetooth ? 'yes' : 'no'}, Bluetooth radio: ${before.radio || '?'}${before.workOffline ? ', set to "use printer offline"' : ''}`);
    if (!before.found) return finish('not-found');
    if (!before.bluetooth && !manual) {
      notBluetoothUntil = now() + NOT_BLUETOOTH_HOLD_MS;
      return finish('not-bluetooth');
    }
    if (before.radio === 'none') return finish('no-radio');
    const wasReady = probeReady(before);
    step(before.radio === 'On' ? 'switching Bluetooth off and on' : 'switching Bluetooth on');
    const radio = await switchRadio(name);
    if (!radio) { step('Windows did not answer the switch'); return finish('error'); }
    if (radio.before === 'none') return finish('no-radio');
    if (!radio.ok) { step(`Windows said: ${radio.access}`); return finish('denied'); }
    if (radio.resumed) step('turned off "use printer offline"');
    step('waiting for the printer to come back');
    const until = now() + tuning.waitMs;
    let after = null;
    for (;;) {
      await sleep(tuning.pollMs);
      after = await probe(name);
      if (probeReady(after) || now() >= until) break;
    }
    if (probeReady(after)) {
      step('Windows says the printer is ready');
      return finish(wasReady ? 'was-fine' : 'fixed');
    }
    step(`still not ready (status ${after ? after.status : '?'})`);
    return finish('still-offline');
  }

  /** Run a repair (one at a time; a second call shares the one running). */
  function repair(trigger = 'manual') {
    if (running) return running;
    running = guard(() => run(trigger)).catch((e) => {
      last = { at: new Date(now()).toISOString(), trigger, outcome: 'error', message: OUTCOME_WORDS.error, steps: [String((e && e.message) || e)] };
      return last;
    }).then((r) => {
      running = null;
      const good = r.outcome === 'fixed' || r.outcome === 'was-fine';
      if (good) { autoTries = 0; lastFailureAt = null; }
      if (trigger === 'manual') autoTries = 0;
      else if (r.outcome === 'fixed') alert('Label printer reconnected', 'Bluetooth was restarted and the label printer is back. Labels waiting will print now.');
      else if (!good && r.outcome !== 'not-bluetooth' && autoTries >= AUTO_TRIES_MAX) {
        alert('Label printer still not connected', `${r.message} (tray icon → Printing → Fix the label printer connection)`);
      }
      return r;
    });
    return running;
  }

  /** A label did not print (a definite failure): remember it for the next look. */
  function noteFailure() { lastFailureAt = now(); }

  /**
   * After each printer check: start a repair by itself when there is a reason.
   * @param {{ warnings?: {type: string}[], spooler?: { count?: number|null, stuck?: boolean, errorStatuses?: string[] }|null, clubEvening?: boolean }} s
   */
  function afterCheck(s) {
    const t = now();
    const warnings = s.warnings || [];
    const sp = s.spooler || {};
    const errs = (sp.errorStatuses || []).join(',').toLowerCase();
    const wanted = repairWanted({
      offline: warnings.some((w) => w && w.type === 'printerOffline'),
      backlog: !!sp.stuck && /offline|error|blocked/.test(errs),
      jobsWaiting: Number(sp.count) > 0,
      recentFailure: lastFailureAt != null && t - lastFailureAt < FAILURE_FRESH_MS,
      clubEvening: !!s.clubEvening,
      now: t, lastAutoAt, autoTries, notBluetoothUntil, running: !!running,
    });
    if (!wanted) return null;
    lastAutoAt = t;
    autoTries += 1;
    return repair('automatic');
  }

  function status() {
    return { running: !!running, last, autoTries, autoPaused: autoTries >= AUTO_TRIES_MAX };
  }

  /** /health: one {type, message} warning while automatic repairs have given up. */
  function warnings() {
    if (autoTries < AUTO_TRIES_MAX || !last) return [];
    return [{ type: 'printerRepairFailed', message: `The app tried ${AUTO_TRIES_MAX} times to reconnect the label printer over Bluetooth and it is still not ready. ${last.message}` }];
  }

  return { repair, afterCheck, noteFailure, status, warnings };
}

module.exports = {
  createPrinterRepair, repairWanted, probeReady, OUTCOME_WORDS,
  COOLDOWN_MS, AUTO_TRIES_MAX, PROBE_SCRIPT, RADIO_SCRIPT,
};
