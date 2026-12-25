'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createNotices, NOTICES } = require('../src/notices');

function fake({ supported = true, throws = false } = {}) {
  const made = [];
  class Notification {
    constructor(o) { if (throws) throw new Error('no'); this.o = o; this.shown = false; this.on = (name, fn) => { this[name] = fn; }; made.push(this); }
    show() { this.shown = true; }
    static isSupported() { return supported; }
  }
  return { Notification, made };
}

describe('Windows\' notices', () => {
  it('a click opens the window, on every one of them', () => {
    const { Notification, made } = fake();
    let opened = 0;
    const notices = createNotices({ Notification, open: () => { opened += 1; } });
    for (const n of Object.values(NOTICES)) assert.equal(notices.tell(n), true);
    assert.ok(made.every((n) => n.shown));
    for (const n of made) n.click();
    assert.equal(opened, Object.keys(NOTICES).length);
    assert.deepEqual(made.map((n) => n.o), Object.values(NOTICES).map(({ title, body }) => ({ title, body })));
  });

  it('a computer without notices, or a fault in one, stops nothing', () => {
    assert.equal(createNotices({ ...fake({ supported: false }), open() {} }).tell(NOTICES.check), false);
    assert.equal(createNotices({ ...fake({ throws: true }), open() {} }).tell(NOTICES.check), false);
  });

  it('plain words: no dash, no server, no port, no fault', () => {
    for (const { title, body } of Object.values(NOTICES)) assert.doesNotMatch(`${title} ${body}`, /[–—;!]| - |server|port\b|error|spool|service/i);
  });
});
