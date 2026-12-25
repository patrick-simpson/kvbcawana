'use strict';
// setup-wizard.js: the Identify timer and the one "closed" callback (PRT2-BUG-05).
const { describe, it, mock } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');

function load() {
  const made = [];
  const handlers = new Map();
  class FakeWin {
    constructor() { this.on_ = {}; this.destroyed = false; this.webContents = { setWindowOpenHandler() {}, on() {} }; made.push(this); }
    on(n, f) { (this.on_[n] ||= []).push(f); }
    once(n, f) { this.on(n, f); }
    emit(n) { for (const f of this.on_[n] || []) f(); }
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; }
    close() { this.destroyed = true; this.emit('closed'); }
    setMenu() {} loadFile() {} show() {} showInactive() {} setAlwaysOnTop() {} isMinimized() { return false; } focus() {}
  }
  const electron = {
    BrowserWindow: FakeWin,
    ipcMain: { handle: (n, f) => handlers.set(n, f), on() {} },
    screen: { getAllDisplays: () => [{ id: 1, workArea: { x: 0, y: 0, width: 800, height: 600 }, size: { width: 800, height: 600 } }], getPrimaryDisplay: () => ({ id: 1 }) },
  };
  const orig = Module._load;
  Module._load = function (req, ...rest) { return req === 'electron' ? electron : orig.call(this, req, ...rest); };
  const file = path.join(__dirname, '..', 'src', 'setup-wizard.js');
  delete require.cache[file];
  try {
    const mod = require(file);
    const wiz = mod.createSetupWizard({ staticDir: '/s', state: () => ({}), printers: async () => [], signIn: async () => ({}), finish: async () => ({}) });
    return { wiz, made, handlers };
  } finally { Module._load = orig; }
}

describe('setup wizard', () => {
  it('a second Identify within 4 s gets its own full 4 s', () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      const { wiz, made, handlers } = load();
      wiz.open();
      const wizard = made[0];
      const identify = handlers.get('setup:identify');
      identify({ sender: wizard.webContents });
      const first = made[1];
      mock.timers.tick(3000);
      identify({ sender: wizard.webContents });
      const second = made[2];
      assert.equal(first.destroyed, true);
      mock.timers.tick(3000); // 6 s in: the FIRST timer would have closed the second set at 4 s
      assert.equal(second.destroyed, false);
      mock.timers.tick(1500);
      assert.equal(second.destroyed, true);
    } finally { mock.timers.reset(); }
  });
  it('onClosed called twice while open runs the callback once, not twice', () => {
    const { wiz, made } = load();
    wiz.open();
    let n = 0;
    wiz.onClosed(() => { n += 1; });
    wiz.onClosed(() => { n += 1; });
    made[0].close();
    assert.equal(n, 1);
    made[0].emit('closed');
    assert.equal(n, 1);
  });
});

// This check used to sit in site/test/checkin-words.test.mjs. It reads a file that belongs to the app,
// so after a way-back release (the 12.11.1 setup.html) the site job went red. Here it goes back with the app.
describe('setup.html words', () => {
  it('uses the shared passphrase hint and does not send a person to the settings page for the passphrase', () => {
    const fs = require('node:fs');
    const setup = fs.readFileSync(path.join(__dirname, '..', 'static', 'setup.html'), 'utf8');
    assert.ok(setup.includes('Type the church passphrase. Ask a director if you don\'t know it.'));
    assert.ok(!/can be found and changed from/.test(setup));
  });
});
