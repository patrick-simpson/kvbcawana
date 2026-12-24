'use strict';
// safety-7: the shipped exe turns off the Electron switches the app does not use, so it cannot be run
// as a plain Node interpreter or have a debugger attached through the command line or NODE_OPTIONS.
// Checked on a real build on 2026-12-24 (`electron-builder --dir`, then @electron/fuses read the exe).
// Asar integrity and "only load from asar" stay OFF on purpose: the print server ships outside the asar.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

describe('electron fuses', () => {
  it('the three unused switches are off, and the two the print server needs are not turned on', () => {
    assert.deepEqual(pkg.build.electronFuses, {
      runAsNode: false,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
    });
  });

  it('the app never needs those switches itself', () => {
    const files = [read('main.js'), ...fs.readdirSync(path.join(__dirname, '..', 'src')).filter((f) => f.endsWith('.js')).map((f) => read(`src/${f}`))].join('\n');
    assert.doesNotMatch(files, /ELECTRON_RUN_AS_NODE|NODE_OPTIONS|--inspect|utilityProcess|\bfork\(/);
  });
});
