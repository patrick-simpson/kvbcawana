'use strict';
// The time of the last label that really came out rides the station's heartbeat (print-server/job-puller.js),
// as a time only. The job puller runs here with stand-ins: no print server, no printer, no network.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const jp = require('../../print-server/job-puller.js');
const cc = require('../../print-server/cloud-crypto.js');

const SESSION = 'v1.1760000000.1.abcdefghijklmnopqrstuvwxyz012345';

async function rig(localAnswer) {
  const station = await cc.generateKeyPair();
  const ring = await cc.keyRing(await cc.importPrivateKey(station.privateJwk), station.publicKey);
  const hellos = [];
  const queue = [];
  const request = async (base, p, opts = {}) => {
    if (p.startsWith('/v1/print/next')) return { ok: true, status: 200, body: { jobs: queue.splice(0, 10) } };
    if (p === '/v1/print/heartbeat') { hellos.push(opts.body); return { ok: true, status: 200, body: { ok: true } }; }
    return { ok: true, status: 200, body: { ok: true } };
  };
  let clock = Date.parse('2026-12-23T23:15:30.000Z', 'the time the label came out');
  const puller = jp.createJobPuller({
    signedIn: () => ({ base: 'https://w.test/api', session: SESSION }), stationId: () => 'dev-0123456789abcdef', ring: async () => ring,
    localBase: 'http://127.0.0.1:1', request, journal: jp.createJournal(null, () => clock), heartbeatMs: 25, log: () => {},
    now: () => clock,
    fetchFn: async () => ({ status: 200, json: async () => localAnswer }),
  });
  const job = async (n, route = '/print-oneoff') => {
    const id = cc.newRowId();
    const bundle = await cc.sealForStations([{ publicKey: station.publicKey }], { id, night: cc.churchNight(clock), kind: 'print-job', record: { route, body: { firstName: 'Ava', lastName: 'Stone', clubName: 'Sparks' } } });
    return { jobId: id, kind: 'reprint', night: cc.churchNight(clock), bundle, leaseUntil: clock + 90000, attempt: 1, n };
  };
  // A later round: the clock moves a minute on, so the puller sends its heartbeat again.
  const beat = async () => { clock += 60000; await puller.tick(); };
  return { puller, hellos, queue, job, beat };
}

describe('the heartbeat carries the time of the last label', () => {
  it('none before any label (and a 12.11.1 Worker never sees a new field then); then the time, with no name in it', async () => {
    const r = await rig({ success: true });
    await r.beat();
    assert.ok(r.hellos.length >= 1);
    assert.ok(!('lastLabelAt' in r.hellos[0]), 'nothing printed yet: nothing sent');
    r.queue.push(await r.job(1));
    assert.equal((await r.puller.tick()).handled, 1);
    await r.beat();
    const sent = r.hellos.at(-1);
    assert.match(sent.lastLabelAt, /^2026-12-23T23:1[56]:30\.000Z$/, 'the (stand-in) clock time the label came out, as an exact time');
    assert.doesNotMatch(JSON.stringify(sent), /Ava|Stone|Sparks/);
  });

  it('a label that did not come out does not count', async () => {
    const r = await rig({ success: false, error: 'printer offline' });
    r.queue.push(await r.job(1));
    await r.puller.tick();
    await r.beat();
    assert.ok(!('lastLabelAt' in r.hellos.at(-1)));
  });

  it('a duplicate the print server refused to print a second time does not move it', async () => {
    const r = await rig({ success: true, duplicate: true });
    r.queue.push(await r.job(1));
    await r.puller.tick();
    await r.beat();
    assert.ok(!('lastLabelAt' in r.hellos.at(-1)));
  });

  it('a check-in that prints nothing (the youth page: the TV welcome only) does not move it', async () => {
    const r = await rig({ success: true });
    r.queue.push(await r.job(1, '/print-welcome'));
    assert.equal((await r.puller.tick()).handled, 1);
    await r.beat();
    assert.ok(!('lastLabelAt' in r.hellos.at(-1)), 'no label came out, so no time');
  });

  it('it goes out in the heartbeat that is sent anyway: no extra request', async () => {
    const r = await rig({ success: true });
    r.queue.push(await r.job(1));
    await r.puller.tick();
    const calls = r.hellos.length;
    await r.beat();
    assert.equal(r.hellos.length, calls + 1, 'one heartbeat for the round, the same one as always');
    assert.ok(r.hellos.at(-1).lastLabelAt);
  });
});
