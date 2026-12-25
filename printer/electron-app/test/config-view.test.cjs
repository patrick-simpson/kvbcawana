'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { rendererView } = require('../src/config-store');

describe('what the status window may see of the config (PRT2-SEC-07)', () => {
  it('secrets are left out, the page\'s own keys stay', () => {
    const cfg = { checkinUrl: 'https://x.org', printerName: 'P', launchOnBoot: false, syncSession: 's', displayKey: 'k', pusherSecret: 'p', pin: '1234', extraToken: 't' };
    assert.deepEqual(rendererView(cfg), { checkinUrl: 'https://x.org', printerName: 'P', launchOnBoot: false });
    assert.equal(cfg.syncSession, 's'); // the original is untouched
    assert.equal(rendererView(null), null);
  });
  it('main.js hands no page the config any more (13.0.0), and fromOwnPage wants the top frame', () => {
    const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.doesNotMatch(main, /get-config|save-config|rendererView/);
    // What the setup pages see of it is written out, name by name, in src/setup-wizard.js state().
    const setup = fs.readFileSync(path.join(__dirname, '..', 'src', 'setup-wizard.js'), 'utf8');
    assert.deepEqual([...new Set([...setup.matchAll(/\bcfg\.(\w+)/g)].map((m) => m[1]))].sort(), ['checkinUrl', 'launchOnBoot', 'printerName']);
    assert.match(main, /const fromOwnPage = \(event\) => \{\n  const frame = event\.senderFrame;\n  if \(frame && frame\.parent\) return false;/);
  });
});
