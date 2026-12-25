'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createQuitQuestion, QUESTION } = require('../src/quit-question');

const tick = () => new Promise((r) => setImmediate(r));
function world(prints = true) {
  const w = { boxes: [], quits: 0 };
  w.q = createQuitQuestion({ wanted: () => prints, ask: (box) => new Promise((resolve, reject) => w.boxes.push({ box, resolve, reject })), quit: () => { w.quits += 1; } });
  return w;
}

describe('the Quit question', () => {
  it('only "Quit" quits; Cancel, Esc and a box that failed do not', async () => {
    for (const [answer, quits] of [[{ response: 0 }, 1], [{ response: 1 }, 0], [null, 0]]) {
      const w = world();
      w.q.asked();
      assert.equal(w.quits, 0, 'nothing before the answer');
      if (answer) w.boxes[0].resolve(answer); else w.boxes[0].reject(new Error('gone'));
      await tick();
      assert.equal(w.quits, quits);
      assert.equal(w.q.isOpen(), false);
    }
    assert.deepEqual([QUESTION.buttons, QUESTION.defaultId, QUESTION.cancelId], [['Quit', 'Cancel'], 1, 1]);
  });

  it('one box at a time, and a new one after a Cancel', async () => {
    const w = world();
    w.q.asked(); w.q.asked(); w.q.asked();
    assert.equal(w.boxes.length, 1);
    w.boxes[0].resolve({ response: 1 });
    await tick();
    w.q.asked();
    assert.equal(w.boxes.length, 2);
  });

  it('a computer that prints nothing quits at once', () => {
    const w = world(false);
    w.q.asked();
    assert.deepEqual([w.boxes.length, w.quits], [0, 1]);
  });
});
