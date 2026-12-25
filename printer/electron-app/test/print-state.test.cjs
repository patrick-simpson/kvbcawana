'use strict';
// What the station tells the desk about the printer (print-server/server/spooler.js printerStateFromCheck,
// lookAgain), read without starting the print server: the module only loads its neighbours when used.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const spooler = require('../../print-server/server/spooler.js');

const NOW = Date.parse('2026-12-23T19:05:00.000Z');
const OFFLINE = { state: 'offline', detail: 'Windows says it is offline' };

describe('the last known printer state is kept until a new look is in', () => {
  it('a look that says offline still says offline when the next look is asked for (after a repair, after waking)', () => {
    const check = { warnings: [], checkedAt: NOW - 20000, lookedAt: NOW - 20000, spooler: null, printerStatus: 8 };
    assert.deepEqual(spooler.printerStateFromCheck(check, NOW), OFFLINE);
    // What lookAgain does to the cache: checkedAt 0, the rest stays.
    check.checkedAt = 0;
    assert.deepEqual(spooler.printerStateFromCheck(check, NOW), OFFLINE, 'asking for a new look must not turn it into ok');
  });

  it('lookAgain (used when a repair ends and when the computer wakes) keeps the word, and a new look replaces it', () => {
    const before = spooler.cachedPrinterCheck;
    try {
      Object.assign(spooler.cachedPrinterCheck, { checkedAt: NOW - 5000, lookedAt: NOW - 5000, printerStatus: 8, spooler: null });
      spooler.lookAgain();
      assert.equal(spooler.cachedPrinterCheck.checkedAt, 0);
      assert.deepEqual(spooler.printerStateFromCheck(spooler.cachedPrinterCheck, NOW), OFFLINE);
    } finally { Object.assign(spooler.cachedPrinterCheck, before); }
  });

  it('after waking from a long sleep the last word still counts, from the moment of waking', () => {
    const before = spooler.cachedPrinterCheck;
    const snap = { ...before };
    try {
      // The last look was two hours ago and said offline.
      const twoHours = Date.now() - 2 * 3600 * 1000;
      Object.assign(spooler.cachedPrinterCheck, { checkedAt: twoHours, lookedAt: twoHours, printerStatus: 8, spooler: null });
      spooler.lookAgain(true);
      assert.deepEqual(spooler.printerStateFromCheck(spooler.cachedPrinterCheck, Date.now()), OFFLINE);
      // and it still ends: no new look for three minutes says nothing
      assert.equal(spooler.printerStateFromCheck(spooler.cachedPrinterCheck, Date.now() + 181000), null);
      // a plain lookAgain (a repair ended) does not move the time
      Object.assign(spooler.cachedPrinterCheck, { checkedAt: twoHours, lookedAt: twoHours });
      spooler.lookAgain();
      assert.equal(spooler.printerStateFromCheck(spooler.cachedPrinterCheck, Date.now()), null);
    } finally { Object.assign(spooler.cachedPrinterCheck, snap); }
  });

  it('the pieces that keep the word are in the code: a look stores lookedAt, a repair that ends only asks again', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const src = fs.readFileSync(path.join(__dirname, '../../print-server/server/spooler.js'), 'utf8');
    assert.match(src, /cachedPrinterCheck = \{ warnings, checkedAt: now, lookedAt: now,/);
    assert.match(src, /started\.then\(\(\) => lookAgain\(\)/);
  });

  it('it does not stick: after three minutes with no new look it says nothing, and nothing known says nothing', () => {
    assert.equal(spooler.printerStateFromCheck({ checkedAt: 0, lookedAt: NOW - 181000, printerStatus: 8 }, NOW), null);
    assert.equal(spooler.printerStateFromCheck({ checkedAt: 0, printerStatus: 8 }, NOW), null);
    assert.equal(spooler.printerStateFromCheck(null, NOW), null);
  });
});
