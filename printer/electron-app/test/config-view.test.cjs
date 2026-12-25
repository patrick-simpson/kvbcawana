'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

describe('what a page of the app may see of the config (PRT2-SEC-07)', () => {
  it('main.js hands no page the config (13.0.0), and the config store has no view or patch filter left', () => {
    const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.doesNotMatch(main, /get-config|save-config|rendererView|wizardPatch/);
    assert.deepEqual(Object.keys(require('../src/config-store')).sort(),
      ['CHECKIN_URL', 'isOldCheckinUrl', 'loadConfig', 'migrateConfig', 'migrateConfigFile', 'saveConfig']);
  });
  it('what the setup pages see of it is written out, name by name, in src/setup-wizard.js state()', () => {
    const setup = fs.readFileSync(path.join(__dirname, '..', 'src', 'setup-wizard.js'), 'utf8');
    assert.deepEqual([...new Set([...setup.matchAll(/\bcfg\.(\w+)/g)].map((m) => m[1]))].sort(), ['checkinUrl', 'launchOnBoot', 'printerName']);
  });
});
