'use strict';
// The names the documents use. Narrow on
// purpose: the wide banned-word test cannot cover the documents (they still say "this laptop"
// and "sync service" in many places, and "Reset this PC" is Windows' own name).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', '..', '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');

describe('the screen job is called Screen in the install words', () => {
  it('InstallGuide, SETUP, README and the role error', () => {
    const guide = read('printer', 'components', 'InstallGuide.tsx');
    // The setup's own three answers (13.0.0): not "Print server" and "Screen", which no page of it says any more.
    assert.match(guide.replace(/\s+/g, ' '), /asks what this computer is for: printing name tags, running a TV, or both\./);
    assert.doesNotMatch(guide, /<strong>(Screen|Display)<\/strong>/);
    assert.doesNotMatch(guide, /this PC also puts a screen/);
    const setup = read('printer', 'docs', 'SETUP.md');
    assert.doesNotMatch(setup, /print server, display, or both/);
    assert.doesNotMatch(setup, /the display's Settings/);
    assert.doesNotMatch(read('printer', 'README.md'), /lobby display, or both/);
    assert.match(read('printer', 'electron-app', 'src', 'roles.js'), /Choose at least one: print server or screen\./);
  });
});

describe('documents name what the screens name (P6, words only)', () => {
  const setup = read('printer', 'docs', 'SETUP.md');
  it('Settings page..., Walk-in name tag, Open the screen log, Printing and At the laptop', () => {
    assert.doesNotMatch(setup, /the tray's \*Settings\* opens/);
    assert.match(setup, /the tray's \*Settings page\.\.\.\* opens it/);
    assert.doesNotMatch(setup, /One-off name tag/);
    assert.match(setup, /Walk-in name tag/);
    assert.doesNotMatch(read('printer', 'TROUBLESHOOTING.md'), /settings page's Laptop/);
    assert.match(read('printer', 'electron-app', 'src', 'display', 'display.js'), /label: 'Open the screen log'/);
    assert.doesNotMatch(read('printer', 'electron-app', 'src', 'display', 'display.js'), /Open the display log/);
    assert.match(read('classroom', 'README.md'), /\*\*Open the screen log\*\*/);
    assert.match(read('lobby', 'src', 'components', 'settings', 'ChurchCards.jsx'), /Print a walk-in tag for/);
  });
  it('the documents that run ahead of the app say which version they mean', () => {
    assert.match(setup, /\*Display settings\.\.\.\* before version 13/);
    assert.match(read('printer', 'TROUBLESHOOTING.md'), /the app's own log, which has the print lines \(from version 13;/);
  });
});
