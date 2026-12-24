'use strict';
// The release's upgrade test (.github/scripts/upgrade-test.ps1) runs only on a Windows runner,
// so what must never change is pinned at the source: it is wired into the release, it never
// prints, and it checks the things that went wrong in past upgrades.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..', '..');
const release = fs.readFileSync(path.join(root, '.github', 'workflows', 'release-app.yml'), 'utf8');
const script = fs.readFileSync(path.join(root, '.github', 'scripts', 'upgrade-test.ps1'), 'utf8');

describe('the upgrade test', () => {
  it('is a job of the release, the release waits for it, and it installs the last good installer', () => {
    assert.match(release, /\n  upgrade-test:\n/);
    assert.match(release, /needs: \[tag, smoke-test, upgrade-test\]/);
    assert.match(release, /last-good\.txt/);
    assert.match(release, /upgrade-test\.ps1/);
    const job = release.slice(release.indexOf('\n  upgrade-test:\n'), release.indexOf('\n  release:\n'));
    assert.match(job, /runs-on: windows-latest/);
    assert.match(job, /continue-on-error: true/, 'advisory until it has run clean');
    assert.match(job, /contents: read/);
  });

  it('a hang counts as a failure, and the release goes on whatever the upgrade test ended as', () => {
    const job = release.slice(release.indexOf('\n  upgrade-test:\n'), release.indexOf('\n  release:\n'));
    const steps = job.split('\n      - ').slice(1);
    for (const name of ['Download this release', 'Download the last good', 'Install the old one']) {
      const step = steps.find((x) => x.startsWith('name: ' + name));
      assert.ok(step, name);
      assert.match(step, /timeout-minutes: \d+/, name + ' needs its own time limit');
    }
    const rel = release.slice(release.indexOf('\n  release:\n'), release.indexOf('\n    runs-on', release.indexOf('\n  release:\n')));
    assert.match(rel, /if: \$\{\{ !cancelled\(\) && needs\.tag\.result == 'success' && needs\.smoke-test\.result == 'success' \}\}/);
  });

  it('never prints: no /print call, the print guard on, the PDF queue checked empty', () => {
    assert.doesNotMatch(script, /3456\/(print|reprint|canary|play-tune)/);
    assert.match(script, /\$env:KVBC_NO_REAL_PRINT = '1'/);
    assert.match(script, /Get-PrintJob -PrinterName 'Microsoft Print to PDF'/);
  });

  it('keeps the old app off the live update feed', () => {
    assert.match(script, /New-NetFirewallRule[^\n]*-Direction Outbound[^\n]*-Action Block/);
  });

  it('checks the folder, one copy, the roles, the keys, the roster, one server and the version', () => {
    for (const re of [
      /awana-label-printer\\KVBC Awana\.exe/,
      /one KVBC Awana\.exe/,
      /one uninstall entry/,
      /roles\.json '\$k' changed/,
      /upgrade-marker\.bin/,
      /A seeded child is gone/,
      /listeners after the app was opened twice/,
      /\$health\.version -ne \$NewVersion/,
    ]) assert.match(script, re, String(re));
  });

  it('uses only invented names and no real secrets', () => {
    assert.doesNotMatch(script, /Bearer|passphrase\s*=|password/i);
  });
});
