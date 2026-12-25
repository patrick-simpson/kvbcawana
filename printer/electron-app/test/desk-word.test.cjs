'use strict';
// When the print computer tells the check-in desk what its printer says (print-server/job-puller.js hello).
// The job puller runs here with stand-ins: no print server, no printer, no network, a clock moved by hand.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const jp = require('../../print-server/job-puller.js');

const LATCH = { state: 'error', detail: 'A label may not have come out' };
const OFFLINE = { state: 'offline', detail: 'Windows says it is offline' };

/** A puller in quiet hours (a beat every five minutes), as on any day but club night. */
function rig(extra = {}) {
  const r = { clock: Date.parse('2026-12-22T15:00:00.000Z'), said: null, hellos: [] };
  r.journal = jp.createJournal(null, () => r.clock);
  r.puller = jp.createJobPuller({
    signedIn: () => ({ base: 'https://w.test/api', session: 's' }), stationId: () => 'dev-0123456789abcdef', ring: async () => null,
    localBase: 'http://127.0.0.1:1', journal: r.journal, log: () => {}, now: () => r.clock,
    helloMs: () => jp.QUIET_HELLO_MS,
    printerState: () => r.said,
    request: async (base, p, opts = {}) => {
      if (p === '/v1/print/heartbeat') r.hellos.push(opts.body);
      return { ok: true, status: 200, body: p.startsWith('/v1/print/next') ? { jobs: [] } : { ok: true } };
    },
    ...extra,
  });
  /** A second later: the next round, and what it told the desk (nothing = no beat was sent). */
  r.round = async () => { r.clock += 1000; const n = r.hellos.length; await r.puller.tick(); return r.hellos.slice(n).map((h) => h.printer); };
  r.wentWrong = (id) => { r.journal.begin(id, { route: '/print' }); r.journal.set(id, { state: 'unknown' }); };
  return r;
}

describe('a label that may not have come out is told at the next round, not at the next beat', () => {
  it('goes out at once, once, and so does the click that clears it at the laptop', async () => {
    const r = rig();
    assert.deepEqual(await r.round(), [{ state: 'ok' }]);
    assert.deepEqual(await r.round(), [], 'nothing changed: nothing sent');
    r.wentWrong('job-a');
    assert.deepEqual(await r.round(), [LATCH]);
    assert.deepEqual(await r.round(), []);
    r.wentWrong('job-b');
    assert.deepEqual(await r.round(), [], 'the word is up already');
    r.puller.clearChecks();   // the tray
    assert.deepEqual(await r.round(), [{ state: 'ok' }]);
  });

  it('a printer problem is still said first, and a label behind it costs no beat of its own', async () => {
    const r = rig();
    r.said = OFFLINE;
    assert.deepEqual(await r.round(), [OFFLINE]);
    r.wentWrong('job-a');
    assert.deepEqual(await r.round(), []);
    r.said = null;
    assert.deepEqual(await r.round(), [LATCH]);
  });
});

describe('the desk is told on a quiet day too (the next round is five minutes away)', () => {
  it('a kick during the wait runs the round now, and its hello carries the changed word', async () => {
    const r = rig();
    const timers = [];
    const stop = jp.startJobPuller({ puller: r.puller, idleMs: () => jp.QUIET_IDLE_MS, setTimeoutFn: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeoutFn: () => {} });
    await timers.at(-1).fn();
    assert.equal(timers.at(-1).ms, jp.QUIET_IDLE_MS);
    assert.equal(r.hellos.length, 1);
    r.said = OFFLINE;
    r.clock += 25000;
    stop.kick();
    assert.equal(timers.at(-1).ms, 0);
    await timers.at(-1).fn();
    assert.deepEqual(r.hellos.map((h) => h.printer), [{ state: 'ok' }, OFFLINE]);
    stop();
  });

  it('the station wires it: a look that is in, and the click that clears a label at the laptop, ask for that round', () => {
    const st = fs.readFileSync(path.join(__dirname, '..', '..', 'print-server', 'server', 'station.js'), 'utf8');
    assert.match(st, /cloudAsk = \(\) => stopPull\.kick\(\);/);
    assert.match(st, /function askNow\(\) \{\s*try \{ if \(cloudAsk\) cloudAsk\(\); \} catch/);
    assert.match(st, /puller\.clearChecks\(\);\s*askNow\(\);/);
    assert.match(st, /cloudNudge = null;\s*cloudAsk = null;/);
  });
});

describe('the app has just started: nobody has looked at the printer yet', () => {
  const starting = (looked) => rig({ printerLooked: () => looked.now, heartbeatExtras: () => ({ version: '13.0.0' }) });
  it('the first beat says nothing of the printer, so the desk keeps what it knew; then the first look is told at once', async () => {
    for (const [said, told] of [[OFFLINE, OFFLINE], [null, { state: 'ok' }]]) {
      const looked = { now: false };
      const r = starting(looked);
      assert.deepEqual(await r.round(), [undefined]);
      assert.deepEqual(r.hellos[0], { version: '13.0.0' }, 'the rest of the beat goes out as ever');
      assert.deepEqual(await r.round(), [], 'still looking: nothing to say');
      Object.assign(looked, { now: true });
      r.said = said;
      assert.deepEqual(await r.round(), [told]);
      assert.deepEqual(await r.round(), []);
    }
  });

  it('a label that may not have come out before the restart is said all the same', async () => {
    const r = starting({ now: false });
    r.wentWrong('job-a');
    assert.deepEqual(await r.round(), [LATCH]);
  });

  it('a look that never comes holds the word back for a minute and a half at most', async () => {
    const r = starting({ now: false });
    assert.deepEqual(await r.round(), [undefined]);
    r.clock += 90000;
    assert.deepEqual(await r.round(), [{ state: 'ok' }]);
  });
});
