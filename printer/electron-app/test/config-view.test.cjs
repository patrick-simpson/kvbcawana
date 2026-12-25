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

describe('the address of the check-in page', () => {
  it('one that is not there reads as the church\'s; one that somebody typed is left alone', () => {
    const { loadConfig, saveConfig, CHECKIN_URL } = require('../src/config-store');
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'awana-config-view-'));
    try {
      const file = path.join(dir, 'config.json');
      const onDisk = () => JSON.parse(fs.readFileSync(file, 'utf8')).checkinUrl;
      const reads = (cfg) => { fs.writeFileSync(file, JSON.stringify(cfg)); return loadConfig(file).checkinUrl; };
      assert.equal(loadConfig(file), null, 'no file is still no config');
      assert.equal(reads({ launchOnBoot: true, printerName: 'D450' }), CHECKIN_URL);
      assert.equal(onDisk(), undefined, 'reading writes nothing');
      assert.equal(saveConfig(file, { printerName: 'Other' }).checkinUrl, CHECKIN_URL);
      assert.equal(onDisk(), CHECKIN_URL, 'the next save does');
      assert.equal(reads({ checkinUrl: '' }), CHECKIN_URL);
      for (const typed of ['https://example.org/checkin', 'file:///c:/x']) assert.equal(reads({ checkinUrl: typed }), typed);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
