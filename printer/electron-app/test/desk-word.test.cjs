'use strict';
// When the print computer tells the check-in desk what its printer says (print-server/job-puller.js hello).
// The job puller runs here with stand-ins: no print server, no printer, no network, a clock moved by hand.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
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
