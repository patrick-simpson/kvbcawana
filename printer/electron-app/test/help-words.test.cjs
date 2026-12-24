'use strict';
// The words volunteers and the owner read in the documents must match what the
// app does. These tests read the files as text (nothing starts, nothing prints).
// Each one is a mistake that was really made once; the finding is named beside it.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const PRINTER = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(PRINTER, rel), 'utf8');
const DOCS = ['docs/NIGHT-OF.md', 'docs/SETUP.md', 'TROUBLESHOOTING.md', 'README.md', 'SECURITY.md'];

describe('the documents agree the Chrome extension is back (written-help-2)', () => {
  it('no document says there is no extension, nothing to load, or that removing it is harmless', () => {
    for (const rel of DOCS) {
      const text = read(rel).replace(/\s+/g, ' ');
      assert.doesNotMatch(text, /no Chrome extension/i, `${rel} says there is no Chrome extension`);
      assert.doesNotMatch(text, /nothing to load in Chrome/i, `${rel} says there is nothing to load`);
      assert.doesNotMatch(text, /it is harmless, and you may remove it/i, `${rel} says to remove it`);
      assert.doesNotMatch(text, /remove it whenever you like/i, `${rel} says to remove it`);
      assert.doesNotMatch(text, /with it gone/i, `${rel} says the extension is gone`);
    }
  });

  it('the setup guide tells a new laptop to load the extension folder the app writes', () => {
    const setup = read('docs/SETUP.md').replace(/\s+/g, ' ');
    assert.match(setup, /load it in Chrome once/i);
    assert.match(setup, /Load unpacked/);
    assert.match(setup, /%APPDATA%\\awana-label-printer\\chrome-extension/);
    const guide = read('components/InstallGuide.tsx').replace(/\s+/g, ' ');
    assert.match(guide, /chrome-extension/);
  });

  it('the pages say Chrome restarts after every update, not once (the version is in the manifest)', () => {
    const guide = read('components/InstallGuide.tsx').replace(/\s+/g, ' ');
    assert.doesNotMatch(guide, /restarts Chrome once/);
    assert.match(guide, /restarts Chrome after every update/);
  });

  it('SECURITY.md names the one extension origin that may call POST /print', () => {
    const sec = read('SECURITY.md').replace(/\s+/g, ' ');
    assert.match(sec, /exactly one extension origin/);
    // the code really does that: the id and the route
    const security = read('print-server/security.js');
    assert.match(security, /EXTENSION_ORIGIN/);
    assert.match(security, /POST \/print|extensionRoute/);
  });
});
