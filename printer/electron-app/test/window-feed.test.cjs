'use strict';
// When the window is told something new (src/window-feed.js): at once, never too often, and nothing
// at all while nobody can see it.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createWindowFeed, MIN_GAP_MS, LOOK_MS } = require('../src/window-feed');
const { createWindowFacts, nothingKnown } = require('../src/window-facts');
const { answer } = require('../src/answer');

/** A feed on a clock the test turns by hand. */
function bench(o = {}) {
  const b = { t: 1000000, value: { sentence: 'one' }, reads: 0, sent: [], timers: new Map(), id: 0 };
  b.feed = createWindowFeed({
    read: () => { b.reads += 1; return b.value; },
    send: (a) => { b.sent.push({ at: b.t, a }); },
    now: () => b.t,
    setTimer: (fn, ms) => { b.id += 1; b.timers.set(b.id, { fn, at: b.t + ms }); return b.id; },
    clearTimer: (id) => { b.timers.delete(id); },
    ...o,
  });
  b.pass = (ms) => {
    const end = b.t + ms;
    for (;;) {
      const next = [...b.timers].filter(([, x]) => x.at <= end).sort((x, y) => x[1].at - y[1].at)[0];
      if (!next) break;
      b.timers.delete(next[0]);
      b.t = Math.max(b.t, next[1].at);
      next[1].fn();
    }
    b.t = end;
  };
  b.words = () => b.sent.map((s) => s.a.sentence);
  b.set = (sentence) => { b.value = { sentence }; b.feed.changed(); };
  return b;
}

describe('a window that is seen', () => {
  it('gets an answer the moment it opens, and a change at once', () => {
    const b = bench();
    b.feed.seen();
    assert.deepEqual(b.words(), ['one']);
    b.pass(5000);
    b.set('two');
    assert.deepEqual(b.words(), ['one', 'two']);
    assert.equal(b.sent[1].at, b.t, 'no waiting');
  });

  it('is told nothing when nothing changed', () => {
    const b = bench();
    b.feed.seen();
    for (let i = 0; i < 50; i++) { b.pass(700); b.feed.changed(); }
    assert.equal(b.sent.length, 1);
  });

  it('never hears more than twice a second, and always ends on the newest', () => {
    const b = bench();
    b.feed.seen();
    for (let i = 0; i < 400; i++) { b.pass(10); b.set(`n${i}`); }
    b.pass(MIN_GAP_MS);
    assert.equal(b.words().at(-1), 'n399');
    for (let i = 1; i < b.sent.length; i++) assert.ok(b.sent[i].at - b.sent[i - 1].at >= 500, `${b.sent[i].at - b.sent[i - 1].at} ms apart`);
    assert.ok(b.sent.length >= 8 && b.sent.length <= 10, `${b.sent.length} in 4 seconds`);
  });

  it('something that went away again within the half second is never shown', () => {
    const b = bench();
    b.feed.seen();
    b.pass(100); b.set('blink');
    b.pass(100); b.set('one');
    b.pass(3000);
    assert.deepEqual(b.words(), ['one']);
  });

  it('hears of what changed without telling anyone, within two seconds', () => {
    const b = bench();
    b.feed.seen();
    b.pass(10000);
    b.value = { sentence: 'the clock moved' };
    b.pass(LOOK_MS);
    assert.deepEqual(b.words(), ['one', 'the clock moved']);
    assert.equal(b.timers.size, 1, 'one timer, however long it is open');
  });

  it('a page that loads after the window opened gets the answer again', () => {
    const b = bench();
    b.feed.seen();          // the window is shown
    b.pass(120);
    b.feed.seen();          // and now its page has loaded
    b.pass(MIN_GAP_MS);
    assert.deepEqual(b.words(), ['one', 'one']);
  });
});

describe('a window nobody can see costs nothing', () => {
  it('before it opens and after it closes: no read, no send, no timer', () => {
    const b = bench();
    for (let i = 0; i < 20; i++) { b.set(`x${i}`); b.pass(1000); }
    assert.deepEqual([b.reads, b.sent.length, b.timers.size], [0, 0, 0]);
    b.feed.seen();
    b.pass(100); b.set('late');           // one is waiting out its half second
    b.feed.unseen();
    assert.equal(b.timers.size, 0, 'the timer is gone at once, not after its next go');
    const reads = b.reads;
    for (let i = 0; i < 20; i++) { b.set(`y${i}`); b.pass(1000); }
    assert.deepEqual([b.reads, b.sent.length, b.timers.size], [reads, 1, 0]);
  });

  it('opened again it says what is true now, even if that is what it said last', () => {
    const b = bench();
    b.feed.seen(); b.pass(1000); b.feed.unseen(); b.pass(60000);
    b.feed.seen();
    assert.deepEqual(b.words(), ['one', 'one']);
    b.feed.unseen(); b.pass(60000); b.value = { sentence: 'other' };
    b.feed.seen();
    assert.equal(b.words().at(-1), 'other');
  });
});

describe('when something goes wrong', () => {
  it('an answer that cannot be read never leaves an old "Ready" up', () => {
    let bad = false; const lines = [];
    const c = bench({ read: () => { if (bad) throw new Error('Zebulon Testchild'); return { sentence: 'Ready' }; }, broken: () => ({ sentence: 'One moment. Checking.' }), log: (m) => lines.push(m) });
    c.feed.seen(); c.pass(1000); bad = true; c.feed.changed();
    assert.deepEqual(c.words(), ['Ready', 'One moment. Checking.']);
    assert.ok(lines.length && !lines.join().includes('Zebulon'), 'the error\'s own words are not written down');
    bad = false; c.pass(LOOK_MS);
    assert.equal(c.words().at(-1), 'Ready');
  });
  it('a window that is just closing does not stop the feed, and the answer is tried again', () => {
    let closing = true; const got = [];
    const b = bench({ send: (a) => { if (closing) throw new Error('Object has been destroyed'); got.push(a.sentence); } });
    assert.doesNotThrow(() => b.feed.seen());
    closing = false; b.pass(LOOK_MS);
    assert.deepEqual(got, ['one']);
  });
  it('a clock set back an hour holds nothing up', () => {
    const b = bench();
    b.feed.seen(); b.pass(1000);
    b.t -= 60 * 60 * 1000;
    b.set('after');
    assert.deepEqual(b.words(), ['one', 'after']);
  });
});

describe('"Looked at" stays true', () => {
  const clock = Date.UTC(2027, 0, 6, 23, 14, 20); // 6:14 pm at the church
  it('it is the time of the look, whenever the window opens, and moves only when somebody looked', () => {
    const b = bench();
    let looked = clock;
    b.t = clock + 40000;
    const facts = createWindowFacts({
      roles: () => ({ print: true, display: false, setupDone: true }),
      printerLook: () => ({ checkedAt: looked, printerStatus: 0, warnings: [], spooler: null }),
    }, { now: () => b.t });
    const c = bench({ read: () => answer(facts.read()), broken: () => answer(nothingKnown()), now: () => b.t });
    c.pass = (ms) => { b.t += ms; };
    c.feed.seen();
    assert.equal(c.sent[0].a.looked, 'Looked at 6:14 pm.');
    b.t += 90000; c.feed.changed();            // a minute and a half later, no new look: 6:16 on the wall
    assert.equal(c.sent.at(-1).a.looked, 'Looked at 6:14 pm.');
    c.feed.unseen(); b.t += 5 * 60000; c.feed.seen(); // opened again at 6:21, still no new look
    assert.equal(c.sent.at(-1).a.looked, 'Looked at 6:14 pm.');
    assert.equal(c.sent.at(-1).a.rows[1].text, 'Not looked at since 6:14 pm.', 'and an old look is not called fine');
    looked = b.t; b.t += 1000; c.feed.changed();
    assert.equal(c.sent.at(-1).a.looked, 'Looked at 6:21 pm.');
  });
});
