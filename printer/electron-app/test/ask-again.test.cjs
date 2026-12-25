'use strict';
// The second ask that tells a blip from an outage (src/ask-again.js).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createAskAgain, WAITS_MS, AFTER_SLEEP_MS } = require('../src/ask-again');

function world(state = 'ok') {
  const w = { state, asks: 0, timers: [], next: null };
  w.again = createAskAgain({
    ask: () => { w.asks += 1; if (w.next) w.state = w.next; return Promise.resolve(); },
    state: () => w.state,
    setTimer: (fn, ms) => { const t = { fn, ms }; w.timers.push(t); return t; },
    clearTimer: (t) => { w.timers = w.timers.filter((x) => x !== t); },
  });
  w.waits = () => w.timers.map((t) => t.ms);
  w.fire = async () => { const t = w.timers.shift(); t.fn(); await new Promise((r) => setImmediate(r)); };
  return w;
}

describe('asking again', () => {
  it('after a bad answer: 20 seconds, then a minute, then no more', async () => {
    assert.deepEqual([...WAITS_MS], [20000, 60000]);
    const w = world('offline');
    w.again.heard();
    assert.deepEqual(w.waits(), [20000]);
    w.again.heard();
    assert.deepEqual(w.waits(), [20000], 'the same news twice is one ask');
    await w.fire();
    assert.equal(w.asks, 1);
    assert.deepEqual(w.waits(), [60000]);
    await w.fire();
    assert.equal(w.asks, 2);
    assert.deepEqual(w.waits(), []);
    w.again.heard();
    assert.deepEqual(w.waits(), [], 'the usual rounds go on by themselves');
  });

  it('a good answer ends it, and the next outage starts at 20 seconds again', async () => {
    const w = world('error');
    w.again.heard();
    w.next = 'ok';
    await w.fire();
    assert.deepEqual(w.waits(), []);
    w.state = 'offline';
    w.next = null;
    w.again.heard();
    assert.deepEqual(w.waits(), [20000]);
    w.state = 'ok';
    w.again.heard();
    assert.deepEqual(w.waits(), [], 'the answer came another way first');
  });

  it('nothing is asked on top of a good answer, or of a computer that is signed out', () => {
    for (const state of ['ok', 'signed-out', 'off', 'starting']) {
      const w = world(state);
      w.again.heard();
      w.again.windowOpened();
      assert.deepEqual([w.asks, w.waits()], [0, []], state);
    }
  });

  it('20 seconds after the computer woke, whatever it knew before', async () => {
    const w = world('ok');
    w.again.woke();
    assert.deepEqual(w.waits(), [AFTER_SLEEP_MS]);
    await w.fire();
    assert.equal(w.asks, 1);
  });

  it('at once when the window is opened with a bad answer still standing', async () => {
    const w = world('offline');
    w.again.heard(); await w.fire(); await w.fire();
    w.again.windowOpened();
    assert.equal(w.asks, 3);
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(w.waits(), [20000], 'and then again, so two asks a minute apart are there soon');
  });

  it('an ask that throws is an ask with no answer, not an end of it', async () => {
    const w = world('offline');
    const again = createAskAgain({ ask: () => { throw new Error('x'); }, state: () => 'offline', setTimer: (fn, ms) => { w.timers.push({ fn, ms }); return 1; }, clearTimer: () => {} });
    again.heard();
    await w.fire();
    assert.deepEqual(w.waits(), [60000]);
  });
});
