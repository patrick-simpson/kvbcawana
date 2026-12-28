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
  it('exists, with the commands that put the 12.11.1 code on main under the next free number', () => {
    assert.ok(section.length > 500);
    assert.match(section, /git rm -rq printer\/electron-app /);
    assert.match(section, /git checkout printer-v\d+\.\d+\.\d+ -- printer\/electron-app /);
    assert.match(section, /node printer\/scripts\/bump-version\.cjs \d+\.\d+\.\d+/);
    assert.match(section, /stagingPercentage: 0/);
    assert.match(section, /next number not used yet/);
    // The 12.11.1 copy of this test fails on December 28 to 31.
    assert.match(section, /git show 2cbd4719 -- printer\/scripts\/test-server-helpers\.cjs \| git apply\n/);
  });

  it('no suite of the site or the Worker needs a sentence only version 13 has; the comparison is made here, and goes back with the app', () => {
    const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');
    const quoted = (text, name) => { const m = new RegExp(`const ${name} = "([^"]+)";`).exec(text); assert.ok(m, name); return m[1]; };
    const sentence = quoted(read('printer', 'print-server', 'job-puller.js'), 'STALE_NIGHT_DETAIL');
    assert.equal(quoted(read('site', 'checkin', 'desk-transport.js'), 'WRONG_DATE_DETAIL'), sentence, 'the check-in page knows it by its exact words');
    for (const p of [['site', 'test', 'desk-transport.test.mjs'], ['worker', 'test', 'checkprinter.test.js']]) {
      assert.ok(read(...p).includes(sentence), p.join('/'));
      assert.doesNotMatch(read(...p), /STALE_NIGHT_DETAIL =/, `${p.join('/')} looks for it in job-puller.js, where 12.11.1 has none: the way back would be red on the night`);
    }
    assert.match(section, /CI jobs `printer`, `site`, `worker`, `copies` and `lobby` go green/);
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

  it('keeps step-chip.js, which the 12.11.1 renderer imports on the way back', () => {
    assert.ok(fs.existsSync(path.join(root, 'printer', 'print-server', 'public', 'step-chip.js')));
    assert.match(rules, /Keep `printer\/print-server\/public\/step-chip\.js`/);
  });

  it('restores the update-progress test from main and says to use Git Bash', () => {
    assert.match(section, /git checkout main -- printer\/electron-app\/test\/update-progress\.test\.cjs\n/);
    assert.match(section, /in Git Bash/);
  });

  it('the older texts still name last-good.txt and point at the runbook', () => {
    const claude = fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8');
    const header = fs.readFileSync(path.join(root, '.github', 'workflows', 'printer-release.yml'), 'utf8');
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
  it('the "What changed" list in ci.yml runs the printer tests for the lobby file they read', () => {
    const ci = fs.readFileSync(path.join(root, '.github', 'workflows', 'ci.yml'), 'utf8');
    const line = ci.split(/\r?\n/).find((l) => /lobby\/src\/components\/settings\/screens\.jsx\) printer=true/.test(l));
    assert.ok(line, 'screens.jsx (read by help-words.test.cjs) must set printer=true');
    // it must come before the catch-all that sets no flag for lobby/*
    assert.ok(ci.indexOf(line) < ci.indexOf('lobby/*|journey/*|classroom/*|site/updates/*'));
  });
});
