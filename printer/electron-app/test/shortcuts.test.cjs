'use strict';
// src/shortcuts.js finds and removes shortcuts left by the old product names. It reads
// USERPROFILE and APPDATA, so each test points them at a scratch folder.
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { findOldBrandShortcuts, removeShortcuts } = require('../src/shortcuts');

let dir; let saved;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvbc-lnk-'));
  saved = { USERPROFILE: process.env.USERPROFILE, APPDATA: process.env.APPDATA };
  process.env.USERPROFILE = path.join(dir, 'home');
  process.env.APPDATA = path.join(dir, 'appdata');
});
afterEach(() => {
  for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  fs.rmSync(dir, { recursive: true, force: true });
});

const put = (p) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, 'x'); return p; };

describe('old-name shortcuts', () => {
  it('finds the old names on the desktop and in the Start menu, and nothing else', () => {
    const a = put(path.join(dir, 'home', 'Desktop', 'Awana Label Printer.lnk'));
    const b = put(path.join(dir, 'appdata', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Club Label Printer.lnk'));
    put(path.join(dir, 'home', 'Desktop', 'KVBC Awana.lnk'));
    assert.deepEqual(findOldBrandShortcuts().sort(), [a, b].sort());
  });

  it('finds nothing when there are none', () => {
    assert.deepEqual(findOldBrandShortcuts(), []);
  });

  it('removes what it is given and says which it removed; a missing one is skipped quietly', () => {
    const a = put(path.join(dir, 'home', 'Desktop', 'Club Label Printer.lnk'));
    const gone = path.join(dir, 'home', 'Desktop', 'Nope.lnk');
    const warn = console.warn; console.warn = () => {};
    try { assert.deepEqual(removeShortcuts([a, gone]), [a]); } finally { console.warn = warn; }
    assert.equal(fs.existsSync(a), false);
  });
});
