'use strict';
// Which tray picture Windows gets (src/tray-picture.js): one file by the main monitor's scale, loaded alone.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { sizeFor, troubleFile, trayImage } = require('../src/tray-picture');

describe('which tray picture Windows gets (cards-10)', () => {
  it('is the file for the main monitor\'s scale: 16, 20, 24 and 32 px at 100, 125, 150 and 200 percent', () => {
    assert.deepEqual([1, 1.25, 1.5, 2].map(sizeFor), [16, 20, 24, 32]);
    assert.deepEqual([1.1, 1.75, 2.5, 3, 4].map(sizeFor), [20, 32, 32, 32, 32]);
    for (const bad of [0, -1, NaN, undefined, null]) assert.equal(sizeFor(bad), 16);
    assert.match(troubleFile('b', 1.5).replace(/\\/g, '/'), /b\/icon-trouble-24\.png$/);
  });
  it('loads that one file alone (not several sizes added to one picture), and sizes the good picture to match', () => {
    const calls = [];
    const fake = { createFromPath: (p) => { calls.push(['path', p.replace(/\\/g, '/')]); return { resize: (o) => { calls.push(['resize', o.width]); return {}; } }; } };
    trayImage(fake, 'build', 1.5, true);
    trayImage(fake, 'build', 1.25, false);
    assert.deepEqual(calls, [['path', 'build/icon-trouble-24.png'], ['path', 'build/icon.png'], ['resize', 20]]);
    assert.equal(fs.readFileSync(path.join(__dirname, '..', 'src', 'tray-picture.js'), 'utf8').includes('addRepresentation('), false);
  });
});

