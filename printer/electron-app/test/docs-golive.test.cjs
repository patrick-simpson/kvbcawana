'use strict';
// The papers for going live and going back (docs/rules/printer.md) and the release's upgrade test.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..', '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
const rules = read('docs', 'rules', 'printer.md');
const runbook = rules.slice(rules.indexOf('### Going back from a bad release'), rules.indexOf('### Privacy / realtime invariants'));
const step = (n) => {
  const i = runbook.indexOf(`\n${n}. `);
  const j = runbook.indexOf(`\n${n + 1}. `);
  return runbook.slice(i, j === -1 ? undefined : j);
};

describe('going back: the first step does not promise two minutes', () => {
  it('says a push starts CI by itself, no second dispatch, and who it helps', () => {
    const s = step(1);
    assert.doesNotMatch(s, /2 minutes/);
    assert.doesNotMatch(s, /dispatch `ci\.yml`\. 12/);
    assert.match(s, /Do NOT also dispatch `ci\.yml`/);
    assert.match(s, /Deploy job is green/);
    assert.match(s, /only computers that are switched off or have not updated yet/);
    assert.match(s, /start step 3 at once/);
  });
});

describe('going back: the last step does not revert the feed after 13.0.1', () => {
  it('after step 4 the old release is deleted with the feed left alone', () => {
    const s = step(5);
    assert.doesNotMatch(s, /revert the feed first \(`delete-release\.yml` refuses the release the feed names\), then run/);
    assert.match(s, /after step 4 the feed names 13\.0\.1/);
    assert.match(s, /do not touch the feed/);
    assert.match(s, /Only if 13\.0\.0 is deleted without a newer release/);
  });
});

describe('going back: the desk is warned about Chrome, and the upgrade test wait is written down', () => {
  it('step 4 names the Chrome restart and the 30 minute wait that a red mark does not stop', () => {
    const s = step(4);
    assert.match(s, /Chrome on the check-in laptop closes and opens again once/);
    assert.match(s, /Tell the desk first/);
    assert.match(s, /up to 30 minutes/);
    assert.match(s, /red mark on that test does not stop the release/);
  });
});

describe('the upgrade test starts from what the computers run', () => {
  const release = read('.github', 'workflows', 'release-app.yml');
  const job = release.slice(release.indexOf('\n  upgrade-test:\n'), release.indexOf('\n  release:\n'));
  it('reads the version the feed names, and falls back to the last good one', () => {
    assert.match(job, /site\/updates\/printer\/latest\.yml/);
    assert.match(job, /"\$feed" != "\$\{\{ inputs\.version \}\}"/);
    assert.match(job, /site\/updates\/printer\/last-good\.txt/);
    assert.match(job, /starting from the last good one/);
    assert.equal((job.match(/OLD_VERSION=/g) || []).length, 2);
  });
  it('the rules say so', () => {
    assert.match(rules, /version the feed on main names now \(so 13\.0\.1 is tried as 13\.0\.0 to 13\.0\.1\)/);
  });
});

describe('the old check-in page after the update (label-7)', () => {
  it('the release never writes the extension manifest, and the steps say to reload the page', () => {
    for (const f of ['release-app.yml', 'printer-release.yml', 'promote-feed.yml']) {
      const p = path.join(root, '.github', 'workflows', f);
      if (fs.existsSync(p)) assert.doesNotMatch(fs.readFileSync(p, 'utf8'), /extension\/manifest\.json/, f);
    }
    assert.doesNotMatch(read('printer', 'scripts', 'bump-version.cjs'), /manifest/);
    assert.match(rules, /reload the check-in page once on the laptop and on every tablet or phone used at the desk/);
  });
});
