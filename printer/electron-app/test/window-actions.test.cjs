'use strict';
// The fixed list of what the window may ask for (src/window-actions.js), and the check at the door.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ACTIONS, HELP_CARDS, checkAction } = require('../src/window-actions');
const { CHOOSABLE } = require('../src/display/screens');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').replace(/\r\n/g, '\n');
const BOTH = { print: true, display: true };
const good = (name, value, roles = BOTH) => assert.deepEqual(checkAction(name, value, roles), { ok: true, name, value: value ?? null }, name);
const refused = (name, value, roles = BOTH) => assert.deepEqual(checkAction(name, value, roles), { ok: false }, `${String(name)} ${String(value)}`);

describe('the list', () => {
  it('has the things a volunteer needs on a bad night', () => {
    for (const name of ['fix-printer', 'start-printing', 'sign-in', 'open-checkin', 'show-paper-way', 'print-missing-tag', 'show-screen', 'hide-screen', 'open-log', 'install-update', 'look-again']) {
      assert.ok(Object.hasOwn(ACTIONS, name), name);
    }
  });

  it('every function it names is really there, and display.js hands its own out', () => {
    const files = { 'main.js': read('main.js'), 'src/display/display.js': read('src/display/display.js') };
    const handedOut = files['src/display/display.js'].slice(files['src/display/display.js'].lastIndexOf('return {'));
    for (const [name, a] of Object.entries(ACTIONS)) {
      if (a.today === 'new') { assert.ok(a.note, `${name}: say where the piece is`); continue; }
      const [file, fn] = a.today;
      assert.match(files[file], new RegExp(`function ${fn}\\(`), `${name}: ${file} ${fn}`);
      if (file !== 'main.js') assert.match(handedOut, new RegExp(`\\b${fn}\\b`), `${name}: ${fn} is not handed out`);
    }
  });

  it('cannot be changed while the app runs', () => {
    assert.ok(Object.isFrozen(ACTIONS));
    for (const a of Object.values(ACTIONS)) { assert.ok(Object.isFrozen(a)); if (a.values) assert.ok(Object.isFrozen(a.values)); }
  });
});

describe('the check at the door', () => {
  it('lets every name on the list through, with a value only where there is a list of values', () => {
    for (const [name, a] of Object.entries(ACTIONS)) {
      if (a.values) { for (const v of a.values) good(name, v); refused(name, undefined); refused(name, 'something else'); }
      else { good(name, undefined); good(name, null); refused(name, 'anything'); refused(name, { url: 'https://example.com' }); }
    }
  });

  it('refuses anything that is not a plain name from the list', () => {
    for (const name of ['', 'quit', 'FIX-PRINTER', ' fix-printer', '__proto__', 'constructor', 'toString', 'hasOwnProperty', null, undefined, 0, true, {}, [], ['fix-printer'], { toString: () => 'fix-printer' }]) refused(name);
  });

  it('refuses a value that only looks like one from the list', () => {
    refused('choose-screen', ['lobby']);
    refused('choose-screen', { toString: () => 'lobby' });
    refused('choose-screen', 'cast');           // Cast has its own two actions
    refused('choose-screen', '../lobby');
    refused('show-help', '__proto__');
    refused('start-with-windows', true);
  });

  it('a computer that has no such job refuses, and so does a caller that did not say', () => {
    refused('start-printing', undefined, { print: false, display: true });
    refused('show-screen', undefined, { print: true, display: false });
    assert.deepEqual(checkAction('fix-printer', undefined), { ok: false });
    good('sign-in', undefined, { print: false, display: false });
  });

  it('the values are the app\'s own lists, not copies', () => {
    const help = JSON.parse(read('static/help.json'));
    assert.deepEqual([...ACTIONS['show-help'].values], ['paper', ...help.problems.map((p) => p.id)]);
    assert.deepEqual(HELP_CARDS, ACTIONS['show-help'].values);
    assert.deepEqual([...ACTIONS['choose-screen'].values], CHOOSABLE.map((s) => s.id));
  });
});
