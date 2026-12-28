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
  it('main.js hands the page only that view, and fromOwnPage wants the top frame', () => {
    const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.match(main, /statusHandle\('get-config', \(\) => configStore\.rendererView\(loadConfig\(\)\)\);/);
    assert.match(main, /config: configStore\.rendererView\(config\)/);
    assert.match(main, /const fromOwnPage = \(event\) => \{\n  const frame = event\.senderFrame;\n  if \(frame && frame\.parent\) return false;/);
  });
});
