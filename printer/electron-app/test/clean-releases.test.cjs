'use strict';
// The nightly cleanup must never delete 12.11.1, the release to go back to.
// It runs .github/scripts/pick-old-releases.sh on a fake list of releases.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..', '..', '..');
const script = path.join(root, '.github', 'scripts', 'pick-old-releases.sh');
const bash = spawnSync('bash', ['-c', 'echo ok'], { encoding: 'utf8' });
const haveBash = bash.status === 0;

function pick(tags, feedVersion, pinned, keep) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pick-'));
  try {
    const releases = tags.map((t, i) => `2026-12-${String(30 - i).padStart(2, '0')}T00:00:00Z ${t} 130000000`).join('\n') + '\n';
    fs.writeFileSync(path.join(dir, 'releases.txt'), releases);
    fs.writeFileSync(path.join(dir, 'feed.txt'),
      `version: ${feedVersion}\nfiles:\n  - url: https://example.org/releases/download/printer-v${feedVersion}/KVBC-Awana-Setup.exe\n`);
    const r = spawnSync('bash', [script, path.join(dir, 'releases.txt'), path.join(dir, 'feed.txt'), pinned, String(keep)], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim().split('\n').filter((l) => l.startsWith('delete ')).map((l) => l.slice(7));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

const tags = ['13.0.3', '13.0.2', '13.0.1', '13.0.0', '12.11.1', '12.11.0', '12.10.4', '12.10.3'].map((v) => `printer-v${v}`);

describe('the nightly installer cleanup', { skip: !haveBash && 'no bash here' }, () => {
  it('keeps the pinned last good release even when four newer ones exist', () => {
    const gone = pick(tags, '13.0.3', 'printer-v12.11.1', 3);
    assert.ok(!gone.includes('printer-v12.11.1'));
    assert.deepEqual(gone, ['printer-v13.0.0', 'printer-v12.11.0', 'printer-v12.10.4', 'printer-v12.10.3']);
  });

  it('without the pin, 12.11.1 would go (the bug this fixes)', () => {
    assert.ok(pick(tags, '13.0.3', '', 3).includes('printer-v12.11.1'));
  });

  it('keeps the newest five and the release the feed names', () => {
    const gone = pick(tags, '12.11.0', 'printer-v12.11.1', 5);
    assert.deepEqual(gone, ['printer-v12.10.4', 'printer-v12.10.3']);
    assert.ok(!gone.includes('printer-v12.11.0'));
  });

  it('is wired into the workflows', () => {
    const clean = fs.readFileSync(path.join(root, '.github', 'workflows', 'clean-artifacts.yml'), 'utf8');
    assert.match(clean, /KEEP: 5/);
    assert.match(clean, /last-good\.txt/);
    assert.match(clean, /pick-old-releases\.sh/);
    const del = fs.readFileSync(path.join(root, '.github', 'workflows', 'delete-release.yml'), 'utf8');
    assert.match(del, /last-good\.txt/);
    assert.match(fs.readFileSync(path.join(root, 'site', 'updates', 'printer', 'last-good.txt'), 'utf8').trim(), /^printer-v\d+\.\d+\.\d+$/);
  });
});
