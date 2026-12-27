'use strict';
// What the station tells the desk about the printer (print-server/server/spooler.js printerStateFromCheck,
// lookAgain), read without starting the print server: the module only loads its neighbours when used.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const spooler = require('../../print-server/server/spooler.js');
const { createWindowFacts, NOT_KNOWN } = require('../src/window-facts.js');

const NOW = Date.parse('2026-12-23T19:05:00.000Z');
const OFFLINE = { state: 'offline', detail: 'Windows says it is offline' };

describe('the desk hears of the same troubles as the app\'s own window shows', () => {
  // The window's word, and what the desk is told then.
  const TOLD = { ok: null, [NOT_KNOWN]: null, paused: 'error', error: 'error', jam: 'error', open: 'error', stuck: 'error', out: 'paper', paper: 'paper', offline: 'offline', missing: 'offline' };
  const both = (look) => {
    const check = { warnings: [], checkedAt: NOW - 20000, lookedAt: NOW - 20000, printerStatus: 0, spooler: { count: 0, oldestAgeMs: null, errorStatuses: [], stuck: false, unknown: false }, ...look };
    const word = spooler.printerStateFromCheck(check, NOW);
    return { window: createWindowFacts({ printerLook: () => check }, { now: () => NOW }).read().printer.state, desk: word && word.state, detail: word ? word.detail : '' };
  };

  it('every status Windows has for a printer, one by one', () => {
    const seen = new Set();
    for (let printerStatus = 0; printerStatus <= 30; printerStatus += 1) {
      const got = both({ printerStatus });
      assert.ok(Object.hasOwn(TOLD, got.window), `${printerStatus}: ${got.window}`);
      assert.equal(got.desk, TOLD[got.window], `status ${printerStatus} is "${got.window}" in the window`);
      assert.ok(got.detail.length < 80);
      seen.add(got.window);
    }
    assert.deepEqual(['paused', 'error', 'jam', 'open', 'out', 'paper', 'offline', 'ok'].filter((w) => !seen.has(w)), []);
  });

  it('a printer that is not on this computer at all (a D450 whose Bluetooth is gone), and a stuck tag', () => {
    const gone = both({ printerStatus: null, spooler: { unknown: true }, warnings: [{ type: 'printerNotFound', message: 'The printer "Made-up D450" is not on this computer.' }] });
    assert.deepEqual(gone, { window: 'missing', desk: 'offline', detail: 'The printer is not connected' });
    assert.deepEqual([both({ spooler: { count: 1, oldestAgeMs: 95000, errorStatuses: [], stuck: true, unknown: false } })].map((x) => [x.window, x.desk]), [['stuck', 'error']]);
  });

  it('no printer chosen is the window\'s to say: the desk\'s steps are about a printer that has a fault', () => {
    const got = both({ printerStatus: null, warnings: [{ type: 'printerUnset', message: 'No label printer is chosen.' }] });
    assert.deepEqual([got.window, got.desk], ['unset', null]);
  });
});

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

  it('a look that Windows did not answer keeps the last word, for three minutes from when it was really seen', () => {
    const offline = { checkedAt: NOW, lookedAt: NOW, spooler: null, printerStatus: 8 };
    const kept = spooler.keptWord(offline, NOW + 60000);
    assert.deepEqual(kept, { ...OFFLINE, at: NOW });
    const noAnswer = { checkedAt: NOW + 60000, lookedAt: NOW + 60000, spooler: { unknown: true }, printerStatus: null, kept };
    assert.deepEqual(spooler.printerStateFromCheck(noAnswer, NOW + 90000), OFFLINE);
    // Three looks in a row without an answer do not stretch it: the time stays the real one.
    assert.equal(spooler.keptWord(noAnswer, NOW + 120000).at, NOW);
    assert.equal(spooler.printerStateFromCheck({ ...noAnswer, checkedAt: NOW + 170000, lookedAt: NOW + 170000 }, NOW + 181000), null);
    // A printer that was fine has no word to keep, and choosing another printer (lookedAt 0) forgets it.
    assert.equal(spooler.keptWord({ checkedAt: NOW, lookedAt: NOW, spooler: null, printerStatus: 0 }, NOW + 1000), null);
    assert.equal(spooler.printerStateFromCheck({ ...noAnswer, checkedAt: 0, lookedAt: 0 }, NOW + 61000), null);
  });

  it('the pieces that keep the word are in the code: a look stores lookedAt, a repair that ends only asks again', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const src = fs.readFileSync(path.join(__dirname, '../../print-server/server/spooler.js'), 'utf8');
    assert.match(src, /cachedPrinterCheck = \{ warnings, checkedAt: now, lookedAt: now,/);
    assert.match(src, /started\.then\(\(\) => lookAgain\(\)/);
    assert.match(src, /const noAnswer = warnings\.some\(\(w\) => w\.type === 'printerCheckFailed'\);/);
    assert.match(src, /kept: noAnswer \? keptWord\(cachedPrinterCheck, now\) : null/);
  });

  it('a look taken now is one that began now: one already under way is waited for, and another follows it', async () => {
    // The two functions by themselves, with a stand-in for the look: the real one starts PowerShell.
    const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../../print-server/server/spooler.js'), 'utf8').replace(/\r\n/g, '\n');
    const fn = (head) => { const i = src.indexOf(head); assert.ok(i >= 0, head); return src.slice(i, src.indexOf('\n}\n', i) + 3); };
    const world = () => {
      const w = { status: 8, looks: [], fail: false };
      w.probe = async (at) => {
        const saw = w.status;
        w.looks.push(saw);
        await new Promise((r) => { setImmediate(r); });
        if (w.fail) { w.fail = false; throw new Error('no answer'); }
        w.keep({ checkedAt: at, lookedAt: at, printerStatus: saw, warnings: [] });
      };
      const made = new Function('probePrinterWarnings', `let cachedPrinterCheck = { warnings: [], checkedAt: ${Date.now()}, lookedAt: 0, printerStatus: 8 }; let printerCheckInFlight = null; const PRINTER_CHECK_INTERVAL = 60000;
        ${fn('async function checkPrinterWarnings()')}${fn('function lookAgain(')}${fn('async function lookAtPrinterNow()')}
        return { now: lookAtPrinterNow, timer: checkPrinterWarnings, again: lookAgain, keep: (c) => { cachedPrinterCheck = c; }, last: () => cachedPrinterCheck };`)((at) => w.probe(at));
      return Object.assign(w, made);
    };
    const plain = world();
    plain.status = 0;   // the repair brought it back; the last look, seconds old, still says offline
    await plain.now();
    assert.deepEqual([plain.looks, plain.last().printerStatus], [[0], 0]);
    for (const fail of [false, true]) {
      const w = world();
      w.again();
      w.fail = fail;
      const old = w.timer().catch(() => {});   // the once a minute look, begun while it was still off
      w.status = 0;
      await w.now();
      await old;
      assert.deepEqual([w.looks, w.last().printerStatus], [[8, 0], 0], fail ? 'the old one got no answer' : 'the old one says offline');
    }
  });

  it('it does not stick: after three minutes with no new look it says nothing, and nothing known says nothing', () => {
    assert.equal(spooler.printerStateFromCheck({ checkedAt: 0, lookedAt: NOW - 181000, printerStatus: 8 }, NOW), null);
    assert.equal(spooler.printerStateFromCheck({ checkedAt: 0, printerStatus: 8 }, NOW), null);
    assert.equal(spooler.printerStateFromCheck(null, NOW), null);
  });
});
