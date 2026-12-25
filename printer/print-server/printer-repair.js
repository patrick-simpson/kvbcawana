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
// The ladder (owner 2026-12-09: "If that doesn't work after a couple of tries it should
// try something a bit more in depth"): automatic tries 1-2 switch Bluetooth, try 3 also
// wakes the printer's link and resends stuck labels, try 4 also runs the full reset
// (Bluetooth service, the printer's Bluetooth device, the print queue service) when its
// one-time setup is done. The tray's button climbs the whole ladder at once.
const AUTO_TRIES_MAX = 4;
const LEVEL = { radio: 1, wake: 2, full: 3 };
function levelForTry(n) { return n >= 4 ? LEVEL.full : (n === 3 ? LEVEL.wake : LEVEL.radio); }
// The full reset's one-time setup (owner's pick: "One-time setup"): an administrator
// says yes ONCE; a Windows scheduled task then runs FULL_RESET_SCRIPT as SYSTEM whenever
// the app asks. The script lives in Program Files (only administrators can write there;
// a user-made folder in ProgramData could be swapped for another script), the app's
// request (an id and the printer name, data only, checked by the script) in ProgramData.
// Bump FULL_RESET_VERSION when FULL_RESET_SCRIPT changes: the app asks to set it up again.
const FULL_RESET_VERSION = 2; // 2: refuses a linked request folder or file, fixed words only, no delete for users (IP-20261216-11)
const FULL_RESET_TASK = 'KVBC Awana printer reset';
const FULL_RESET_WAIT_S = 150;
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
$out = [ordered]@{ found = $false; status = $null; workOffline = $null; port = $null; bluetooth = $false; devices = @(); radio = $null; fullReset = $null }
try { $m = Get-Content -LiteralPath (Join-Path $env:ProgramFiles 'KVBC Awana Printer Reset\installed.json') -Raw | ConvertFrom-Json; $out.fullReset = [int]$m.version } catch {}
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

// Step 2 (no admin rights): open the printer's own Bluetooth serial port, which makes
// Windows dial the printer, and send labels stuck in its queue with an error again.
const WAKE_SCRIPT = `
$ErrorActionPreference = 'Stop'
$name = $env:AWANA_REPAIR_PRINTER
$out = [ordered]@{ port = $null; opened = $false; restarted = 0 }
try { $p = Get-Printer -Name $name; $out.port = [string]$p.PortName } catch {}
if ($out.port -match '^(COM\\d+):?$') {
  try { $sp = New-Object System.IO.Ports.SerialPort $Matches[1]; $sp.Open(); Start-Sleep -Seconds 3; $sp.Close(); $sp.Dispose(); $out.opened = $true } catch {}
}
try {
  foreach ($j in @(Get-PrintJob -PrinterName $name)) {
    if ([string]$j.JobStatus -match 'Error|Offline|Blocked') { try { Restart-PrintJob -InputObject $j; $out.restarted++ } catch {} }
  }
} catch {}
$out | ConvertTo-Json -Compress
`.trim();

// Step 3, run as SYSTEM by the scheduled task. It reads the app's request (data only:
// an id and a printer name, both checked), never runs anything it names, and writes its
// result where only administrators can write.
const FULL_RESET_SCRIPT = `
$ErrorActionPreference = 'Stop'
$bin = Join-Path $env:ProgramFiles 'KVBC Awana Printer Reset'
$reqDir = Join-Path $env:ProgramData 'KVBC Awana Printer Reset'
$req = Join-Path $reqDir 'request.json'
$steps = New-Object System.Collections.Generic.List[string]
$id = ''
$ok = $false
$why = 'something went wrong'
function Test-Link($p) { $i = Get-Item -LiteralPath $p -Force -ErrorAction SilentlyContinue; return [bool]($i -and ($i.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) }
if ((Test-Link $reqDir) -or (Test-Link $req)) {
  $res = [ordered]@{ id = ''; ok = $false; reason = 'link'; steps = @('stopped: the request is a link, not a file'); at = (Get-Date).ToString('o') }
  [System.IO.File]::WriteAllText((Join-Path $bin 'result.json'), ($res | ConvertTo-Json -Compress))
  exit 0
}
try {
  $why = 'the request could not be read'
  $raw = [System.IO.File]::ReadAllText($req)
  if ($raw.Length -gt 2000) { $why = 'the request is too long'; throw $why }
  $r = $raw | ConvertFrom-Json
  $id = [string]$r.id
  if ($id -notmatch '^[A-Za-z0-9-]{8,64}$') { $id = ''; $why = 'the request has no good id'; throw $why }
  $name = [string]$r.printer
  if ($name.Length -lt 1 -or $name.Length -gt 128 -or $name -notmatch '^[\\p{L}\\p{M}\\p{N} \\-_.(),#:/\\\\]+$') { $why = 'the printer name is not one a printer has'; throw $why }
  $why = 'could not look for the printer'
  $devs = @()
  $port = ''
  try { $port = [string](Get-Printer -Name $name).PortName } catch {}
  if ($port -match '^(COM\\d+):?$') {
    $com = $Matches[1]
    $devs += @(Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue | Where-Object { [string]$_.FriendlyName -like "*($com)" -and [string]$_.InstanceId -like 'BTHENUM*' })
  }
  $words = @(($name -split '[^\\p{L}\\p{N}]+') | Where-Object { $_.Length -ge 3 })
  $devs += @(Get-PnpDevice -Class Bluetooth -PresentOnly -ErrorAction SilentlyContinue | Where-Object { $fn = [string]$_.FriendlyName; @($words | Where-Object { $fn -like "*$_*" }).Count -gt 0 })
  $steps.Add('restarting the Windows Bluetooth service')
  $why = 'could not restart the Windows Bluetooth service'
  Restart-Service -Name bthserv -Force
  Start-Sleep -Seconds 4
  $done = @{}
  foreach ($d in $devs) {
    if ($done.ContainsKey($d.InstanceId)) { continue }
    $done[$d.InstanceId] = $true
    $steps.Add('resetting a Bluetooth device of the printer')
    try {
      Disable-PnpDevice -InstanceId $d.InstanceId -Confirm:$false
      Start-Sleep -Seconds 2
      Enable-PnpDevice -InstanceId $d.InstanceId -Confirm:$false
    } catch { $steps.Add('could not reset it') }
  }
  if ($done.Count -eq 0) { $steps.Add('found no Bluetooth device of the printer to reset') }
  $steps.Add('restarting the Windows print queue service (waiting labels are kept)')
  $why = 'could not restart the Windows print queue service'
  Restart-Service -Name Spooler -Force
  Start-Sleep -Seconds 3
  try {
    $w = Get-CimInstance Win32_Printer | Where-Object { $_.Name -eq $name } | Select-Object -First 1
    if ($w -and $w.WorkOffline) { Set-CimInstance -InputObject $w -Property @{ WorkOffline = $false }; $steps.Add('turned off "use printer offline"') }
  } catch {}
  $ok = $true
} catch { $steps.Add('stopped: ' + $why) }
$res = [ordered]@{ id = $id; ok = $ok; steps = @($steps); at = (Get-Date).ToString('o') }
[System.IO.File]::WriteAllText((Join-Path $bin 'result.json'), ($res | ConvertTo-Json -Compress))
`.trim();

// The app's side of step 3 (no admin rights): write the request, start the task, wait
// for its result with the same id.
const FULL_RUN_SCRIPT = `
$ErrorActionPreference = 'Stop'
$reqDir = Join-Path $env:ProgramData 'KVBC Awana Printer Reset'
$res = Join-Path $env:ProgramFiles 'KVBC Awana Printer Reset\\result.json'
$id = $env:AWANA_REPAIR_ID
$body = [ordered]@{ id = $id; printer = $env:AWANA_REPAIR_PRINTER } | ConvertTo-Json -Compress
[System.IO.File]::WriteAllText((Join-Path $reqDir 'request.json'), $body)
& schtasks.exe /Run /TN '${FULL_RESET_TASK}' | Out-Null
if ($LASTEXITCODE -ne 0) { [ordered]@{ started = $false; ok = $false } | ConvertTo-Json -Compress; exit 0 }
$deadline = (Get-Date).AddSeconds(${FULL_RESET_WAIT_S})
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Seconds 2
  try {
    $r = [System.IO.File]::ReadAllText($res) | ConvertFrom-Json
    if ([string]$r.id -eq $id) { [ordered]@{ started = $true; ok = [bool]$r.ok; steps = @($r.steps) } | ConvertTo-Json -Compress; exit 0 }
  } catch {}
}
[ordered]@{ started = $true; ok = $false; timeout = $true } | ConvertTo-Json -Compress
`.trim();

// The one-time setup, run ELEVATED (Windows asks an administrator once). Everything it
// writes is fixed text: the SYSTEM script is embedded here, never read from a file a user
// could change. The task may be started by any signed-in user (it takes no arguments).
function fullResetSetupScript() {
  const reset64 = Buffer.from(FULL_RESET_SCRIPT, 'utf8').toString('base64');
  return `
$ErrorActionPreference = 'Stop'
$bin = Join-Path $env:ProgramFiles 'KVBC Awana Printer Reset'
$reqDir = Join-Path $env:ProgramData 'KVBC Awana Printer Reset'
New-Item -ItemType Directory -Force -Path $bin | Out-Null
$admins = New-Object System.Security.Principal.SecurityIdentifier 'S-1-5-32-544'
$inh = [System.Security.AccessControl.InheritanceFlags]'ContainerInherit,ObjectInherit'
$none = [System.Security.AccessControl.PropagationFlags]'None'
$acl = New-Object System.Security.AccessControl.DirectorySecurity
$acl.SetOwner($admins)
$acl.SetAccessRuleProtection($true, $false)
foreach ($sid in 'S-1-5-18', 'S-1-5-32-544') { $acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule((New-Object System.Security.Principal.SecurityIdentifier $sid), 'FullControl', $inh, $none, 'Allow'))) }
$acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule((New-Object System.Security.Principal.SecurityIdentifier 'S-1-5-32-545'), 'ReadAndExecute', $inh, $none, 'Allow')))
Set-Acl -LiteralPath $bin -AclObject $acl
$script = Join-Path $bin 'reset.ps1'
[System.IO.File]::WriteAllText($script, [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${reset64}')), (New-Object System.Text.UTF8Encoding $true))
if ((Get-Item -LiteralPath $reqDir -Force -ErrorAction SilentlyContinue) -and ((Get-Item -LiteralPath $reqDir -Force).Attributes -band [System.IO.FileAttributes]::ReparsePoint)) { throw 'the request folder is a link' }
New-Item -ItemType Directory -Force -Path $reqDir | Out-Null
# The request folder (IP-20261216-11): protected, owned by administrators; users may
# create and write the request but never delete or replace the folder or the file
# (no Delete, no Modify). OWNER RIGHTS gets the same, so whoever wrote the file gets
# no implicit right to change its permissions.
$userWrite = [System.Security.AccessControl.FileSystemRights]'CreateFiles, WriteData, AppendData, WriteAttributes, WriteExtendedAttributes, ReadPermissions, Synchronize'
$racl = New-Object System.Security.AccessControl.DirectorySecurity
$racl.SetOwner($admins)
$racl.SetAccessRuleProtection($true, $false)
foreach ($sid in 'S-1-5-18', 'S-1-5-32-544') { $racl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule((New-Object System.Security.Principal.SecurityIdentifier $sid), 'FullControl', $inh, $none, 'Allow'))) }
foreach ($sid in 'S-1-5-32-545', 'S-1-3-4') { $racl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule((New-Object System.Security.Principal.SecurityIdentifier $sid), $userWrite, $inh, $none, 'Allow'))) }
Set-Acl -LiteralPath $reqDir -AclObject $racl
Remove-Item -LiteralPath (Join-Path $reqDir 'request.json') -Force -ErrorAction SilentlyContinue
$svc = New-Object -ComObject Schedule.Service
$svc.Connect()
$def = $svc.NewTask(0)
$def.RegistrationInfo.Description = 'KVBC Awana: resets the label printer connection when the app asks.'
$def.Principal.RunLevel = 1
$def.Settings.ExecutionTimeLimit = 'PT4M'
$def.Settings.AllowDemandStart = $true
$def.Settings.DisallowStartIfOnBatteries = $false
$def.Settings.StopIfGoingOnBatteries = $false
$def.Settings.MultipleInstances = 2
$a = $def.Actions.Create(0)
$a.Path = Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'
$a.Arguments = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + $script + '"'
$svc.GetFolder('\\').RegisterTaskDefinition('${FULL_RESET_TASK}', $def, 6, 'SYSTEM', $null, 5, 'D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;AU)') | Out-Null
[System.IO.File]::WriteAllText((Join-Path $bin 'installed.json'), '{"version":${FULL_RESET_VERSION}}')
`.trim();
}

// Asks Windows for the administrator's yes (UAC) and runs the setup. Not elevated itself.
const ELEVATE_SCRIPT = `
$ErrorActionPreference = 'Stop'
try {
  $ps = Join-Path $env:SystemRoot 'System32\\WindowsPowerShell\\v1.0\\powershell.exe'
  $p = Start-Process -FilePath $ps -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', $env:AWANA_SETUP_B64)
  [ordered]@{ ran = $true; exit = $p.ExitCode } | ConvertTo-Json -Compress
} catch { [ordered]@{ ran = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress }
`.trim();

function parseJson(raw) {
  try {
    const v = JSON.parse(String(raw || '').trim());
    return v && typeof v === 'object' ? v : null;
  } catch { return null; }
}

// A look at the printer that carries any of these is not a healthy one (printer-repair resets its count of tries only on a healthy look).
const NOT_HEALTHY_WARNINGS = new Set(['printerOffline', 'printerNotFound', 'printerCheckFailed', 'printerUnset', 'spoolerBacklog', 'spoolerCheckFailed']);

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
  'ready-labels-fail': 'Windows says the label printer is ready, but labels are not coming out. Turn the printer off and on, and check the roll of labels.',
  'still-offline': 'The app reset the connection, but Windows still says the label printer is offline. Turn the printer off and on, make sure it is charged, then try again.',
  'no-radio': 'This computer has no Bluetooth that the app can switch. Reconnect the printer in Windows Settings → Bluetooth & devices.',
  denied: 'Windows would not let the app switch Bluetooth (is airplane mode on?). Reconnect the printer in Windows Settings → Bluetooth & devices.',
  'not-found': 'The label printer is not installed in Windows. Pair it again in Windows Settings → Bluetooth & devices.',
  'not-bluetooth': 'The label printer is not connected by Bluetooth, so the app left Bluetooth alone.',
  'no-printer': 'No label printer is chosen yet.',
  'not-windows': 'Bluetooth repair only runs on Windows.',
  'needs-setup': 'The quick fixes did not bring the label printer back, and the full reset is not set up on this computer yet. Tray icon → Printing → Set up the full printer reset (Windows asks for permission once), or turn the printer off and on.',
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
  let fullResetVersion = null;   // the set-up full reset's version from the last look (0 = none)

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

  async function wake(name) {
    try {
      return parseJson(await deps.runPowerShell(encoded(WAKE_SCRIPT), { timeout: 30000, env: env(name) }));
    } catch (e) {
      return parseJson(e && e.stdout);
    }
  }
  async function runFullReset(name) {
    const id = `r${now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    try {
      return parseJson(await deps.runPowerShell(encoded(FULL_RUN_SCRIPT), {
        timeout: (FULL_RESET_WAIT_S + 30) * 1000, env: env(name, { AWANA_REPAIR_ID: id }),
      }));
    } catch (e) {
      return parseJson(e && e.stdout);
    }
  }
  // Look again every few seconds until Windows says ready (or the wait is over).
  async function waitReady(name, step) {
    step('waiting for the printer to come back');
    const until = now() + tuning.waitMs;
    let after = null;
    for (;;) {
      await sleep(tuning.pollMs);
      after = await probe(name);
      if (after) fullResetVersion = after.fullReset == null ? 0 : Number(after.fullReset) || 0;
      if (probeReady(after) || now() >= until) break;
    }
    if (probeReady(after)) { step('Windows says the printer is ready'); return true; }
    step(`still not ready (status ${after ? after.status : '?'})`);
    return false;
  }

  async function run(trigger, level) {
    const steps = [];
    const step = (m) => { steps.push(m); log(`[printer-repair] ${m}`); };
    const name = String(deps.printerName() || '').trim();
    const manual = trigger === 'manual';
    const finish = (outcome) => {
      last = { at: new Date(now()).toISOString(), trigger, outcome, message: OUTCOME_WORDS[outcome], steps, level };
      log(`[printer-repair] ${trigger}: ${outcome}`);
      return last;
    };
    if (platform !== 'win32') return finish('not-windows');
    if (!name) return finish('no-printer');
    step(`looking at "${name}"`);
    const before = await probe(name);
    if (!before) { step('Windows did not answer the look'); return finish('error'); }
    fullResetVersion = before.fullReset == null ? 0 : Number(before.fullReset) || 0;
    step(`installed: ${before.found ? 'yes' : 'no'}, status ${before.status}, port ${before.port || '?'}, Bluetooth printer: ${before.bluetooth ? 'yes' : 'no'}, Bluetooth radio: ${before.radio || '?'}${before.workOffline ? ', set to "use printer offline"' : ''}`);
    if (!before.found) return finish('not-found');
    if (!before.bluetooth && !manual) {
      notBluetoothUntil = now() + NOT_BLUETOOTH_HOLD_MS;
      return finish('not-bluetooth');
    }
    const wasReady = probeReady(before);
    // Windows calls the printer ready but a label failed lately: "ready" is not the end of an automatic
    // repair, the stronger steps still come. A manual one (the tray's button) stops once Windows says ready.
    const failing = !manual && recentFailureNow();
    // An automatic repair that ends with the printer ready while a label failed lately is not a good
    // end: it has its own outcome and sentence, so the count stays and the notification still comes.
    const done = () => finish(wasReady ? (failing ? 'ready-labels-fail' : 'was-fine') : 'fixed');
    const goOn = (next) => wasReady && failing && level >= next;
    let stopReason = null;   // the first step Windows refused, if nothing deeper ran

    // Step 1: Bluetooth off and on.
    if (before.radio === 'none') { step('this computer has no Bluetooth the app can switch'); stopReason = 'no-radio'; } else {
      step(before.radio === 'On' ? 'switching Bluetooth off and on' : 'switching Bluetooth on');
      const radio = await switchRadio(name);
      if (!radio) { step('Windows did not answer the switch'); stopReason = 'error'; } else if (radio.before === 'none') {
        step('this computer has no Bluetooth the app can switch'); stopReason = 'no-radio';
      } else if (!radio.ok) { step(`Windows said: ${radio.access}`); stopReason = 'denied'; } else {
        if (radio.resumed) step('turned off "use printer offline"');
        if (await waitReady(name, step)) { if (!goOn(LEVEL.wake)) return done(); step('Windows says the printer is ready, but a label failed lately: going on to the next step'); }
      }
    }
    if (level < LEVEL.wake) return finish(stopReason || 'still-offline');

    // Step 2: wake the printer's link, send stuck labels again, a fresh print helper.
    step('opening the printer\'s Bluetooth connection directly and sending stuck labels again');
    const w = await wake(name);
    if (w) {
      if (w.opened) step(`opened ${w.port}`);
      if (w.restarted) step(`sent ${w.restarted} stuck label${w.restarted === 1 ? '' : 's'} again`);
    }
    try { if (deps.restartHelper) { deps.restartHelper(); step('restarted the app\'s print helper'); } } catch { /* never in the way */ }
    if (await waitReady(name, step)) { if (!goOn(LEVEL.full)) return done(); step('Windows says the printer is ready, but a label failed lately: going on to the next step'); }
    if (level < LEVEL.full) return finish('still-offline');

    // Step 3: the full reset, once its one-time setup is done.
    if (fullResetVersion !== FULL_RESET_VERSION) {
      step('the full reset is not set up on this computer (tray icon → Printing → Set up the full printer reset)');
      return finish('needs-setup');
    }
    step('running the full reset (Bluetooth service, the printer\'s Bluetooth device, the print queue service)');
    const f = await runFullReset(name);
    if (!f || f.started === false) { step('Windows did not start the full reset'); return finish('still-offline'); }
    for (const m of (Array.isArray(f.steps) ? f.steps : [])) step(String(m).slice(0, 200));
    if (f.timeout) step('the full reset did not answer in time');
    try { if (deps.restartHelper) deps.restartHelper(); } catch { /* never in the way */ }
    if (await waitReady(name, step)) return done();
    return finish('still-offline');
  }

  /** Run a repair (one at a time; a second call shares the one running). */
  function repair(trigger = 'manual', level = LEVEL.full) {
    if (running) return running;
    running = guard(() => run(trigger, level)).catch((e) => {
      last = { at: new Date(now()).toISOString(), trigger, outcome: 'error', message: OUTCOME_WORDS.error, steps: [String((e && e.message) || e)] };
      return last;
    }).then((r) => {
      running = null;
      const good = r.outcome === 'fixed' || r.outcome === 'was-fine';
      // An automatic repair that found the printer ready while a label failed lately ('ready-labels-fail')
      // did not fix those labels: not good, so the count and the failed label stay and the next try is a stronger one.
      if (good) { autoTries = 0; lastFailureAt = null; }
      if (trigger === 'manual') autoTries = 0;
      else if (r.outcome === 'fixed') alert('Label printer reconnected', 'The app reset the connection and the label printer is back. Labels waiting will print now.');
      else if (!good && r.outcome !== 'not-bluetooth' && autoTries >= AUTO_TRIES_MAX) {
        alert(r.outcome === 'ready-labels-fail' ? 'Labels are not coming out' : 'Label printer still not connected', `${r.message} (tray icon → Printing → Fix the label printer connection)`);
      }
      return r;
    });
    return running;
  }

  /** A label did not print (a definite failure): remember it for the next look. */
  function noteFailure() { lastFailureAt = now(); }
  /** A label went to the printer without error: the failed label is no longer "lately". */
  function noteSuccess() { lastFailureAt = null; }
  function recentFailureNow() { return lastFailureAt != null && now() - lastFailureAt < FAILURE_FRESH_MS; }

  /**
   * After each printer check: start a repair by itself when there is a reason.
   * @param {{ warnings?: {type: string}[], spooler?: { count?: number|null, stuck?: boolean, errorStatuses?: string[] }|null, clubEvening?: boolean }} s
   */
  function afterCheck(s) {
    const t = now();
    const warnings = s.warnings || [];
    const sp = s.spooler || {};
    const errs = (sp.errorStatuses || []).join(',').toLowerCase();
    const recentFailure = recentFailureNow();
    const wanted = repairWanted({
      offline: warnings.some((w) => w && w.type === 'printerOffline'),
      backlog: !!sp.stuck && /offline|error|blocked/.test(errs),
      jobsWaiting: Number(sp.count) > 0,
      recentFailure,
      clubEvening: !!s.clubEvening,
      now: t, lastAutoAt, autoTries, notBluetoothUntil, running: !!running,
    });
    if (!wanted) {
      // The printer came back by itself (switched on, Windows reconnected it): the count of tries
      // starts over, so the next real drop gets its repairs again and /health stops saying it gave
      // up. Only a look that shows the printer found and ready, the queue readable and not stuck,
      // and no repair running, and no label that failed lately (Windows can call the printer ready
      // while labels still fail: then the repairs go on to their stronger steps).
      if (autoTries > 0 && !running && !recentFailure && !sp.stuck && !warnings.some((w) => w && NOT_HEALTHY_WARNINGS.has(w.type))) {
        autoTries = 0;
      }
      return null;
    }
    lastAutoAt = t;
    autoTries += 1;
    return repair('automatic', levelForTry(autoTries));
  }

  function status() {
    return {
      running: !!running, last, autoTries, autoPaused: autoTries >= AUTO_TRIES_MAX,
      // 'ready', 'not-set-up', 'old' (set up by an older app: set it up again), or null (not looked yet).
      fullReset: fullResetVersion == null ? null : (fullResetVersion === FULL_RESET_VERSION ? 'ready' : (fullResetVersion ? 'old' : 'not-set-up')),
    };
  }

  /** Is the full reset set up? Looks once (the probe reads its marker). */
  async function checkFullReset() {
    if (platform !== 'win32') return status().fullReset;
    const p = await probe(String(deps.printerName() || '').trim());
    if (p) fullResetVersion = p.fullReset == null ? 0 : Number(p.fullReset) || 0;
    return status().fullReset;
  }

  /** The one-time setup: Windows asks an administrator once. {ok, outcome: 'ready'|'declined'|'failed'|'not-windows'} */
  async function setupFullReset() {
    if (platform !== 'win32') return { ok: false, outcome: 'not-windows' };
    let r = null;
    try {
      r = parseJson(await deps.runPowerShell(encoded(ELEVATE_SCRIPT), {
        timeout: 10 * 60 * 1000,
        env: Object.assign({}, process.env, { AWANA_SETUP_B64: Buffer.from(fullResetSetupScript(), 'utf16le').toString('base64') }),
      }));
    } catch (e) { r = parseJson(e && e.stdout); }
    const state = await checkFullReset();
    if (state === 'ready') { log('[printer-repair] full reset set up'); return { ok: true, outcome: 'ready' }; }
    if (r && r.ran === false) { log('[printer-repair] full reset setup: Windows permission not given'); return { ok: false, outcome: 'declined' }; }
    log(`[printer-repair] full reset setup failed (${r ? JSON.stringify(r) : 'no answer'})`);
    return { ok: false, outcome: 'failed' };
  }

  /** /health: one {type, message} warning while automatic repairs have given up. */
  function warnings() {
    if (autoTries < AUTO_TRIES_MAX || !last) return [];
    return [{ type: 'printerRepairFailed', message: `The app tried ${AUTO_TRIES_MAX} times to reconnect the label printer (Bluetooth, then deeper resets) and ${last.outcome === 'ready-labels-fail' ? 'labels are still not coming out.' : 'it is still not ready.'} ${last.message}` }];
  }

  return { repair, afterCheck, noteFailure, noteSuccess, status, warnings, checkFullReset, setupFullReset };
}

module.exports = {
  createPrinterRepair, repairWanted, probeReady, levelForTry, OUTCOME_WORDS, LEVEL,
  COOLDOWN_MS, AUTO_TRIES_MAX, PROBE_SCRIPT, RADIO_SCRIPT, WAKE_SCRIPT, FULL_RESET_SCRIPT, FULL_RUN_SCRIPT,
  ELEVATE_SCRIPT, fullResetSetupScript, FULL_RESET_VERSION, FULL_RESET_TASK,
};
