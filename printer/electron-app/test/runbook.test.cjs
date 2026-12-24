'use strict';
// The way back from a bad release is written down with exact commands. These
// pins keep the runbook in docs/rules/printer.md honest: if the file layout it
// names moves, this fails and someone must update the commands.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..', '..');
const rules = fs.readFileSync(path.join(root, 'docs', 'rules', 'printer.md'), 'utf8');
const section = rules.slice(rules.indexOf('### Going back from a bad release'), rules.indexOf('### Privacy / realtime invariants'));

describe('the way back runbook', () => {
  it('exists, with the commands that put the 12.11.1 code on main as 13.0.1', () => {
    assert.ok(section.length > 500);
    assert.match(section, /git rm -rq printer\/electron-app /);
    assert.match(section, /git checkout printer-v12\.11\.1 -- printer\/electron-app /);
    assert.match(section, /node printer\/scripts\/bump-version\.cjs 13\.0\.1/);
    assert.match(section, /stagingPercentage: 0/);
  });

  it('keeps today\'s check-in page, because the site build refuses the old one', () => {
    assert.doesNotMatch(section, /git rm -rq printer\n/);
    assert.match(section, /git checkout main -- printer\/print-server\/public\n/);
    assert.match(section, /node scripts\/family-assets\.mjs/);
    assert.doesNotMatch(section, /Only `printer\/` goes back/);
    assert.match(section, /Rehearsal/);
  });

  it('puts back the size fix in the old package.json and in the old test line that demands dist/**', () => {
    assert.match(section, /test-dashboard-chrome\.cjs/);
    assert.match(section, /dist\/assets\/\*\*/);
  });

  it('restores the update-progress test from main and says to use Git Bash', () => {
    assert.match(section, /git checkout main -- printer\/electron-app\/test\/update-progress\.test\.cjs\n/);
    assert.match(section, /in Git Bash/);
  });

  it('the older texts point at the runbook and name the real number of kept releases', () => {
    const claude = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');
    const header = fs.readFileSync(path.join(root, '.github', 'workflows', 'printer-release.yml'), 'utf8');
    const keep = fs.readFileSync(path.join(root, '.github', 'workflows', 'clean-artifacts.yml'), 'utf8').match(/KEEP:\s*(\d+)/)[1];
    assert.match(claude, new RegExp(`newest ${keep} \`printer-v\\*\` RELEASES`));
    assert.match(claude, /last-good\.txt/);
    assert.doesNotMatch(header, /AND revert site\/updates\/printer\/latest\.yml/);
    assert.match(header, /Going back from a bad\s+# release/);
  });

  it('names files that exist, and a bump script that accepts the version', () => {
    for (const f of ['printer/scripts/bump-version.cjs', 'site/updates/printer/latest.yml', 'site/updates/printer/last-good.txt',
      '.github/workflows/printer-release.yml', '.github/workflows/delete-release.yml']) {
      assert.ok(fs.existsSync(path.join(root, f)), f);
    }
    assert.match(fs.readFileSync(path.join(root, 'printer', 'scripts', 'bump-version.cjs'), 'utf8'), /\\d\+\\\.\\d\+\\\.\\d\+/);
  });

  it('says why the size fix must be put back on the old package.json', () => {
    assert.match(section, /size gate/);
    assert.match(section, /dist\/assets/);
  });

  it('the app never allows a downgrade, which is why a higher number is the only way back', () => {
    const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.doesNotMatch(main, /allowDowngrade/);
  });
});
