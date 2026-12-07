'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { isSafeExternalUrl, openExternalIfSafe } = require('../src/safe-url');

describe('safe external links', () => {
  it('only plain http(s) addresses are opened', () => {
    const opened = [];
    const shell = { openExternal: (u) => { opened.push(u); return Promise.resolve(); } };
    assert.equal(openExternalIfSafe(shell, 'https://example.org/a'), true);
    for (const bad of ['file:///C:/x.exe', 'ms-msdt:/id', 'https://u:p@example.org/', 'https://x.org/\nA', 'javascript:1', '', `https://x.org/${'a'.repeat(3000)}`]) {
      assert.equal(openExternalIfSafe(shell, bad), false, bad);
    }
    assert.deepEqual(opened, ['https://example.org/a']);
    assert.equal(isSafeExternalUrl('http://example.org'), true);
  });
  it('a rejected or throwing openExternal never escapes', async () => {
    assert.equal(openExternalIfSafe({ openExternal: () => Promise.reject(new Error('no')) }, 'https://a.org'), true);
    assert.equal(openExternalIfSafe({ openExternal: () => { throw new Error('sync'); } }, 'https://a.org'), true);
    await new Promise((r) => setImmediate(r));
  });
  it('the display and the Cast desk use it, with no bare openExternal left', () => {
    const fs = require('node:fs'); const path = require('node:path');
    for (const f of ['display/display.js', 'display/cast-desk.js']) {
      const src = fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8');
      assert.equal(/shell\.openExternal\(/.test(src), false, f);
      assert.equal(src.includes('openExternalIfSafe(shell, url)'), true, f);
    }
  });
});
