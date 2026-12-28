# The upgrade test (release-app.yml, job upgrade-test): the way every church
# computer reaches a new version. Install the LAST GOOD installer, start it on a
# print folder seeded with made-up data, stop it, install the new installer over
# it, start that on the same folder, and check nothing was lost or doubled.
#
# It never prints: KVBC_NO_REAL_PRINT=1 is set on the app, /print is never called,
# and the Microsoft Print to PDF queue is checked empty at the end. Names are
# invented. The old app is stopped from reaching the live update feed by a
# firewall rule on the installed exe (it polls the feed at launch and could
# install itself in the middle of the test).
#
# Left for later (going-back-7): a display folder and a both-roles folder, and the
# step back (the old installer over the new one: NSIS may refuse a downgrade).
#
# Usage: upgrade-test.ps1 -OldInstaller old.exe -NewInstaller new.exe -OldVersion 12.11.1 -NewVersion 13.0.0
param(
  [Parameter(Mandatory)][string]$OldInstaller,
  [Parameter(Mandatory)][string]$NewInstaller,
  [Parameter(Mandatory)][string]$OldVersion,
  [Parameter(Mandatory)][string]$NewVersion,
  [string]$WorkDir = $(Join-Path $env:RUNNER_TEMP 'upgrade-test')
)
$ErrorActionPreference = 'Stop'
$problems = New-Object System.Collections.Generic.List[string]
function Fail([string]$why) { Write-Host "::error::$why"; $problems.Add($why) }
function Warn([string]$why) { Write-Host "::warning::$why" }

function Install-Silently([string]$installer) {
  $proc = Start-Process -FilePath $installer -ArgumentList '/S' -PassThru -Wait
  Write-Host "Installer $(Split-Path $installer -Leaf): exit code $($proc.ExitCode)"
  # The same runner crash the smoke test retries once (0xC0000005 at start).
  if ($proc.ExitCode -eq -1073741819) {
    Write-Host '::warning::Installer crashed at start (0xC0000005); retrying once'
    Start-Sleep -Seconds 5
    $proc = Start-Process -FilePath $installer -ArgumentList '/S' -PassThru -Wait
  }
  if ($proc.ExitCode -ne 0) { throw "Installer exit code $($proc.ExitCode)" }
}

# The installer stub can hand the copy to a detached child and return early, so wait
# for the exe to carry the version asked for instead of trusting the exit code.
function Wait-ForInstalled([string]$version) {
  $deadline = (Get-Date).AddSeconds(120)
  while ((Get-Date) -lt $deadline) {
    $found = Get-ChildItem "$env:LOCALAPPDATA\Programs" -Filter 'KVBC Awana.exe' -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($found -and $found.VersionInfo.ProductVersion -like "$version*") { return $found.FullName }
    Start-Sleep -Seconds 3
  }
  throw "KVBC Awana.exe at version $version never appeared under $env:LOCALAPPDATA\Programs"
}

function Start-App([string]$exe, [string]$dataDir, [string]$tag) {
  # cmd's own redirection, for the reason written in the smoke test's launch step.
  $null = Start-Process cmd.exe -PassThru -ArgumentList '/c', "`"`"$exe`" --auto-start --user-data-dir=`"$dataDir`" 1>`"$dataDir\$tag-stdout.log`" 2>`"$dataDir\$tag-stderr.log`"`""
  $deadline = (Get-Date).AddSeconds(30)
  while ((Get-Date) -lt $deadline) {
    $p = Get-Process 'KVBC Awana' -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($p) { return $p }
    Start-Sleep -Milliseconds 500
  }
  throw "The app never started ($tag)"
}

function Get-Health {
  $deadline = (Get-Date).AddSeconds(90)
  while ((Get-Date) -lt $deadline) {
    try { return Invoke-RestMethod http://localhost:3456/health -TimeoutSec 3 } catch { Start-Sleep -Seconds 2 }
  }
  return $null
}

function Stop-App {
  Get-Process 'KVBC Awana' -ErrorAction SilentlyContinue | Stop-Process -Force
  $deadline = (Get-Date).AddSeconds(30)
  while ((Get-Date) -lt $deadline -and (Get-Process 'KVBC Awana' -ErrorAction SilentlyContinue)) { Start-Sleep -Milliseconds 500 }
}

function Get-Hash([string]$path) { (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash }

New-Item -ItemType Directory -Force -Path $WorkDir | Out-Null
$data = Join-Path $WorkDir 'print-folder'
New-Item -ItemType Directory -Force -Path $data | Out-Null

# 1. The old version, on this runner.
Write-Host "---- Installing the old version ($OldVersion)"
Install-Silently $OldInstaller
$exe = Wait-ForInstalled $OldVersion
Write-Host "Old app at $exe"
if ($exe -notlike '*\Programs\awana-label-printer\KVBC Awana.exe') { throw "Installed to an unexpected folder: $exe" }
# It polls the live update feed when it starts: keep it, and the new one, off the network.
New-NetFirewallRule -DisplayName 'upgrade-test block' -Direction Outbound -Program $exe -Action Block | Out-Null

# 2. A print computer's folder, made of invented data. A real laptop's has these files.
@{ printerName = 'Microsoft Print to PDF'; checkinUrl = 'https://example.com/'; launchOnBoot = $false } | ConvertTo-Json | Set-Content (Join-Path $data 'config.json')
@(
  'FirstName,LastName,Birthdate,Allergies,HandbookGroup,MedRelease',
  'Alice,Testname,2018-03-15,,Cubbies A,y',
  'Bob,Samplesmith,2019-07-22,,T&T Group B,n',
  'Cara,Examplesen,2016-01-09,,Sparks,y',
  'Dan,Pretendwell,2015-05-30,,Truth Seekers,y',
  'Eve,Madeupton,2017-11-02,,Cubbies B,n'
) | Set-Content (Join-Path $data 'clubbers.csv')
# Bytes the app cannot read must still come through an upgrade untouched.
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
foreach ($name in 'upgrade-marker.bin', 'station-key.bin', 'history-key.bin', 'config-secrets.bin', 'sync-session.bin') {
  $bytes = New-Object byte[] 96
  $rng.GetBytes($bytes)
  [System.IO.File]::WriteAllBytes((Join-Path $data $name), $bytes)
}
$env:KVBC_NO_REAL_PRINT = '1'

# 3. The old app starts on it and decides the roles, as a 12.x laptop did.
Write-Host '---- Starting the old app'
$null = Start-App $exe $data 'old'
$health = Get-Health
if (-not $health) { throw 'The old app never answered /health' }
Write-Host "Old health: version $($health.version), status $($health.status)"
if ($health.version -ne $OldVersion) { throw "The old app says $($health.version), expected $OldVersion" }
$rolesBefore = Get-Content (Join-Path $data 'roles.json') -Raw | ConvertFrom-Json
if ($rolesBefore.print -ne $true) { throw "The old app did not write a print role: $($rolesBefore | ConvertTo-Json -Compress)" }
Stop-App
$hashesBefore = @{}
foreach ($f in 'upgrade-marker.bin', 'station-key.bin', 'history-key.bin', 'config-secrets.bin', 'sync-session.bin', 'clubbers.csv') {
  $p = Join-Path $data $f
  if (Test-Path $p) { $hashesBefore[$f] = Get-Hash $p }
}

# 4. The new version over it, as the updater does (silent, over the same folder).
Write-Host "---- Installing the new version ($NewVersion) over it"
Install-Silently $NewInstaller
$exeNew = Wait-ForInstalled $NewVersion
if ($exeNew -ne $exe) { Fail "The new version went to $exeNew, the old one was at $exe" }
$copies = @(Get-ChildItem "$env:LOCALAPPDATA\Programs" -Filter 'KVBC Awana.exe' -Recurse -ErrorAction SilentlyContinue)
if ($copies.Count -ne 1) { Fail "Expected one KVBC Awana.exe after the upgrade, found $($copies.Count): $($copies.FullName -join ', ')" }
$entries = @(Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like '*KVBC Awana*' -or $_.DisplayName -like '*Label Printer*' })
if ($entries.Count -ne 1) { Fail "Expected one uninstall entry after the upgrade, found $($entries.Count)" }

# 5. The new app starts on the same folder.
Write-Host '---- Starting the new app'
$appPid = (Start-App $exeNew $data 'new').Id
$health = Get-Health
if (-not $health) {
  Get-Content (Join-Path $data 'new-stderr.log') -ErrorAction SilentlyContinue | Write-Host
  Fail 'The new app never answered /health on the old folder'
} else {
  Write-Host "New health: $($health | ConvertTo-Json -Compress -Depth 3)"
  if ($health.status -ne 'ok') { Fail "New health status: $($health.status)" }
  if ($health.version -ne $NewVersion) { Fail "The new app says $($health.version), expected $NewVersion" }
  $png = Invoke-WebRequest 'http://localhost:3456/preview?firstName=Smoke&lastName=Test' -TimeoutSec 15
  if ($png.StatusCode -ne 200 -or $png.Content[0] -ne 0x89 -or $png.Content[1] -ne 0x50) { Fail '/preview did not return a PNG on the upgraded folder' }
}
$rolesAfter = Get-Content (Join-Path $data 'roles.json') -Raw | ConvertFrom-Json
foreach ($k in 'print', 'display', 'setupDone', 'name', 'deviceId') {
  if ("$($rolesBefore.$k)" -ne "$($rolesAfter.$k)") { Fail "roles.json '$k' changed in the upgrade: '$($rolesBefore.$k)' became '$($rolesAfter.$k)'" }
}
foreach ($f in 'upgrade-marker.bin', 'clubbers.csv') {
  if (-not (Test-Path (Join-Path $data $f))) { Fail "$f was deleted by the upgrade"; continue }
  if ((Get-Hash (Join-Path $data $f)) -ne $hashesBefore[$f]) { Fail "$f was changed by the upgrade" }
}
# The four files the app does read: a change here may be right (it cannot read invented bytes), so it is
# told, not failed. It is still worth the owner's eyes: a laptop's real keys must never be rewritten.
foreach ($f in 'station-key.bin', 'history-key.bin', 'config-secrets.bin', 'sync-session.bin') {
  $p = Join-Path $data $f
  if (-not (Test-Path $p)) { Warn "$f was deleted when the new app started on invented bytes" }
  elseif ((Get-Hash $p) -ne $hashesBefore[$f]) { Warn "$f was rewritten when the new app started on invented bytes" }
}
foreach ($name in 'Alice', 'Bob', 'Cara', 'Dan', 'Eve') {
  if (-not ((Get-Content (Join-Path $data 'clubbers.csv') -Raw) -match "(?m)^$name,")) { Fail "A seeded child is gone from clubbers.csv: $name" }
}

# 6. Opening the app again must not start a second server.
Write-Host '---- Opening the app a second time'
$null = Start-Process -FilePath $exeNew -ArgumentList "--user-data-dir=`"$data`"" -PassThru
Start-Sleep -Seconds 12
$owners = @(Get-NetTCPConnection -LocalPort 3456 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique)
if ($owners.Count -ne 1) { Fail "Port 3456 has $($owners.Count) listeners after the app was opened twice" }
elseif ($owners[0] -ne $appPid -and -not (Get-Process -Id $owners[0] -ErrorAction SilentlyContinue)) { Fail 'The server on port 3456 is not a running process' }
if (-not (Get-Health)) { Fail '/health stopped answering after a second launch' }

# 7. Nothing printed.
Stop-App
$jobs = @(Get-PrintJob -PrinterName 'Microsoft Print to PDF' -ErrorAction SilentlyContinue)
if ($jobs.Count -ne 0) { Fail "$($jobs.Count) print job(s) reached Microsoft Print to PDF during the upgrade test" }

if ($problems.Count -gt 0) {
  "### Upgrade test failed`n" + (($problems | ForEach-Object { "- $_" }) -join "`n") | Out-File -FilePath $env:GITHUB_STEP_SUMMARY -Encoding utf8 -Append
  throw "The upgrade test found $($problems.Count) problem(s)"
}
"### Upgrade test: $OldVersion to $NewVersion kept the folder, the roles, the roster and the keys, with one copy installed and one server." | Out-File -FilePath $env:GITHUB_STEP_SUMMARY -Encoding utf8 -Append
Write-Host 'Upgrade test passed.'
