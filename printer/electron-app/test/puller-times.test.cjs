'use strict';
// The times the label puller hands out for the app's window (src/window-facts.js, WIRING 1): when the
// service answered, since when it does not or refuses, when a tag failed with no paper since, and when one was
// refused for its night. The puller (print-server/job-puller.js) runs here with stand-ins: no print server, no printer, no network.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const jp = require('../../print-server/job-puller.js');
const cc = require('../../print-server/cloud-crypto.js');

const START = Date.parse('2027-01-06T23:15:00.000Z');

async function rig() {
  const station = await cc.generateKeyPair();
  const other = await cc.generateKeyPair();
  const ring = await cc.keyRing(await cc.importPrivateKey(station.privateJwk), station.publicKey);
  const w = { now: START, next: null, print: { status: 200, body: { success: true } }, queue: [], full: false, kept: 0, looked: [], said: [], ids: [] };
  const memory = jp.createJournal(null, () => w.now);
  const puller = jp.createJobPuller({
    signedIn: () => ({ base: 'https://w.test/api', session: 'made-up' }), stationId: () => 'dev-0123456789abcdef', ring: async () => ring,
    localBase: 'http://127.0.0.1:1', heartbeatMs: 25, log: () => {}, now: () => w.now, unsureInJournal: () => { w.kept += 1; },
    journal: { ...memory, begin: (...a) => { if (w.full) throw new Error('ENOSPC'); return memory.begin(...a); } },
    request: async (base, p, o = {}) => {
      if (p === '/v1/print/heartbeat' && !o.body.jobId) { w.said.push(o.body.printer.state); return { ok: true, status: 200, body: { ok: true, ...(w.looked.length ? { looked: w.looked } : {}) } }; }
      if (!p.startsWith('/v1/print/next')) return { ok: true, status: 200, body: { ok: true } };
      return w.next || { ok: true, status: 200, body: { jobs: w.queue.splice(0, 10) } };
    },
    fetchFn: async () => { if (w.print === null) throw new Error('timed out'); return { status: w.print.status, json: async () => w.print.body }; },
  });
  /** One round a minute later, with this job (or none) in it; what the window gets, as seconds since the start. */
  w.round = async (route, { print, night, forOther } = {}) => {
    w.now += 60000;
    if (print !== undefined) w.print = print;
    if (route) {
      const id = cc.newRowId();
      w.ids.push(id);
      const n = night || cc.churchNight(w.now);
      const bundle = await cc.sealForStations([{ publicKey: (forOther ? other : station).publicKey }], { id, night: n, kind: 'print-job', record: { route, body: { firstName: 'Ava', lastName: 'Stone', clubName: 'Sparks' } } });
      w.queue.push({ jobId: id, kind: 'checkin', night: n, bundle, leaseUntil: w.now + 90000, attempt: 1 });
    }
    await puller.tick();
    const s = puller.status();
    const min = (k) => (s[k] ? (s[k] - START) / 60000 : 0);
    return { answered: min('answeredAt'), silent: min('silentSince'), refused: min('refusedSince'), notLetIn: s.notLetIn, failed: min('failedAt'), stale: min('staleNightAt') };
  };
  return { w, puller };
}
const BAD = { status: 500, body: { error: 'PowerShell exited 1' } };
const GOOD = { status: 200, body: { success: true } };

describe('when the service answered', () => {
  it('is nothing before the first ask, then the time of each good answer', async () => {
    const { w, puller } = await rig();
    const { answeredAt, silentSince, refusedSince, notLetIn, failedAt, staleNightAt } = puller.status();
    assert.deepEqual([answeredAt, silentSince, refusedSince, notLetIn, failedAt, staleNightAt], [0, 0, 0, false, 0, 0]);
    assert.equal((await w.round()).answered, 1);
    assert.equal((await w.round()).answered, 2);
  });
  it('no answer at all: the first ask that got none stays, until one is answered', async () => {
    const { w } = await rig();
    await w.round();
    w.next = { ok: false, status: 0, body: null };
    assert.deepEqual([(await w.round()).silent, (await w.round()).silent], [2, 2]);
    w.next = null;
    const back = await w.round();
    assert.deepEqual([back.answered, back.silent], [4, 0]);
  });
  it('a refusal or a fault is an answer, but not a good one', async () => {
    const { w } = await rig();
    await w.round();
    for (const status of [401, 404, 503, 429]) {
      w.next = { ok: false, status, body: null };
      const s = await w.round();
      assert.deepEqual([s.answered, s.silent], [1, 0], String(status));
    }
  });
});

describe('since when the service refuses the ask for tags', () => {
  const answers = (w, status, body = null) => { w.next = status === 200 && body ? null : { ok: status === 200, status, body }; return w.round(); };
  it('a fault, "too many today" or a refusal: the first ask that got one stays, until a good answer', async () => {
    for (const status of [500, 503, 429, 403, 404]) {
      const { w } = await rig();
      await w.round();
      const three = [await answers(w, status), await answers(w, status), await answers(w, 500)];
      assert.deepEqual(three.map((s) => [s.answered, s.refused, s.silent]), Array(3).fill([1, 2, 0]), String(status));
      w.next = null;
      const back = await w.round();
      assert.deepEqual([back.answered, back.refused, back.notLetIn], [5, 0, false], String(status));
    }
  });
  it('an answer that is not the service\'s own (a web page) is no good answer', async () => {
    const { w } = await rig();
    await w.round();
    assert.deepEqual([(await answers(w, 200)).answered, (await answers(w, 200)).refused], [1, 2]);
  });
  it('403 is this computer, not the service: it is not on the list of stations', async () => {
    const { w } = await rig();
    assert.equal((await answers(w, 403)).notLetIn, true);
    assert.equal((await answers(w, 0)).notLetIn, true, 'no answer does not say that it was let in');
    assert.equal((await answers(w, 503)).notLetIn, false);
  });
  it('no answer between two refusals does not end them; an answer ends the silence, a good one or not', async () => {
    const { w } = await rig();
    await w.round();
    const seen = [];
    for (const status of [503, 0, 503]) { const s = await answers(w, status); seen.push([s.refused, s.silent]); }
    assert.deepEqual(seen, [[2, 0], [2, 3], [2, 0]]);
  });
  it('signed out is a word of its own, and what was before it says nothing about after', async () => {
    const { w, puller } = await rig();
    await answers(w, 503);
    assert.equal((await answers(w, 401)).refused, 0);
    assert.equal(puller.status().signedOut, true);
    assert.equal((await answers(w, 503)).refused, 3);
  });
});

describe('when a tag failed with no paper since', () => {
  it('the printing failed (5xx, or 2xx that says it did not work); a tag with paper ends it', async () => {
    for (const print of [BAD, { status: 200, body: { success: false, error: 'offline' } }]) {
      const { w } = await rig();
      assert.equal((await w.round('/print', { print })).failed, 1);
      assert.equal((await w.round()).failed, 1, 'time does not end it');
      assert.equal((await w.round('/print', { print: GOOD })).failed, 0);
    }
  });
  it('what sends no paper does not end it: the youth page, a duplicate, a batch that printed none', async () => {
    const { w } = await rig();
    await w.round('/print', { print: BAD });
    assert.equal((await w.round('/print-welcome', { print: GOOD })).failed, 1);
    assert.equal((await w.round('/print', { print: { status: 200, body: { success: true, duplicate: true } } })).failed, 1);
    assert.equal((await w.round('/print-barf-bags', { print: { status: 200, body: { ok: true, printed: 0 } } })).failed, 1);
    assert.equal((await w.round('/print-barf-bags', { print: { status: 200, body: { ok: true, printed: 2 } } })).failed, 0);
  });
  it('a job that is refused for its own sake is not the printer: a reprint nobody has a record of, a route that is not allowed', async () => {
    const { w } = await rig();
    assert.equal((await w.round('/reprint', { print: { status: 404, body: { error: 'No matching print history entry found' } } })).failed, 0);
    assert.equal((await w.round('/shutdown')).failed, 0);
    assert.equal(w.queue.length, 0);
  });
  it('a job this computer cannot open, and one it could not write down before printing (a full disk)', async () => {
    const { w, puller } = await rig();
    assert.equal((await w.round('/print', { forOther: true })).failed, 1);
    assert.equal(puller.status().lastError, 'cannot-open');
    assert.equal((await w.round('/print')).failed, 0);
    w.full = true;
    assert.equal((await w.round('/print')).failed, 3);
  });
  it('no answer from the print route is "check the printer", not a failure', async () => {
    const { w, puller } = await rig();
    assert.equal((await w.round('/print', { print: null })).failed, 0);
    assert.equal(puller.status().checkThePrinter.length, 1);
    assert.equal(w.kept, 0);
  });
  it('one the printer itself gave no word about is in the journal, and tag-times.js is told to let it go', async () => {
    const { w, puller } = await rig();
    assert.equal((await w.round('/print', { print: { status: 409, body: { error: 'no word', outcomeUnknown: true } } })).failed, 0);
    assert.deepEqual([puller.status().checkThePrinter.length, w.kept], [1, 1]);
  });
});

describe('"I looked at it" pressed at the desk (the answer to the hello names the jobs)', () => {
  const MAYBE = { status: 409, body: { error: 'no word', outcomeUnknown: true } };
  it('clears exactly those here, and the next hello says ok; a tag that went wrong since is still asked about', async () => {
    const { w, puller } = await rig();
    await w.round('/print', { print: MAYBE });
    await w.round('/print', { print: MAYBE });
    const [ava, ben] = w.ids;
    assert.deepEqual(puller.status().checkThePrinter, [ava, ben]);
    w.looked = [ava];
    await w.round();
    assert.deepEqual(puller.status().checkThePrinter, [ben]);
    await w.round();
    assert.equal(w.said.at(-1), 'error', 'one is left');
    w.looked = [ava, ben];
    await w.round();
    assert.deepEqual(puller.status().checkThePrinter, []);
    await w.round();
    assert.equal(w.said.at(-1), 'ok');
  });
  it('anything odd in that list changes nothing', async () => {
    const { w, puller } = await rig();
    await w.round('/print', { print: GOOD });
    await w.round('/print', { print: MAYBE });
    for (const looked of [['nobody', '__proto__', 'constructor', null, 7, {}], [w.ids[0]]]) {
      w.looked = looked;
      await w.round();
      assert.equal(puller.status().checkThePrinter.length, 1, JSON.stringify(looked));
    }
  });
});

describe('what the settings page is told (/health warnings) when no tag of the check-in page can print here', () => {
  const { WORDS } = require('../src/answer.js');
  const told = (puller, w) => jp.tagWarnings(puller.status(), w.now);
  it('nothing while tags come out, nor for a printer that failed: the printer has warnings of its own', async () => {
    const { w, puller } = await rig();
    await w.round('/print', { print: GOOD });
    assert.deepEqual(told(puller, w), []);
    await w.round('/print', { print: BAD });
    assert.deepEqual([told(puller, w), jp.tagWarnings(undefined)], [[], []]);
  });
  it('a wrong date, until a tag of the right night came or the date changed', async () => {
    const { w, puller } = await rig();
    await w.round('/print', { night: '2027-01-05' });
    assert.deepEqual(told(puller, w).map((x) => x.type), ['wrongDate']);
    assert.deepEqual(jp.tagWarnings(puller.status(), w.now + 24 * 3600 * 1000), []);
    await w.round('/print', { print: GOOD });
    assert.deepEqual(told(puller, w), []);
  });
  it('not let in, and tags it cannot open, each until that is over', async () => {
    const { w, puller } = await rig();
    w.next = { ok: false, status: 403, body: null };
    await w.round();
    assert.deepEqual(told(puller, w).map((x) => x.type), ['notLetIn']);
    w.next = null;
    await w.round('/print', { forOther: true });
    assert.deepEqual(told(puller, w).map((x) => x.type), ['cannotOpen']);
    await w.round('/print', { print: GOOD });
    assert.deepEqual(told(puller, w), []);
  });
  it('/health adds them, as {type, message}, and never a word that came from outside', () => {
    const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', '..', 'print-server', 'server', 'updates.js'), 'utf8');
    assert.match(src, /warnings\.push\(\.\.\.tagWarnings\(\$station\.cloudStatus\(\)\.jobs\)\);/);
    const all = jp.tagWarnings({ staleNightAt: START, notLetIn: true, failedAt: START, lastError: 'cannot-open' }, START);
    assert.deepEqual(all.map((x) => [x.type, Object.keys(x).join()]), ['wrongDate', 'notLetIn', 'cannotOpen'].map((t) => [t, 'type,message']));
    // The app's window and the settings page say the same thing.
    const { wrongdate, notready, cannotopen } = WORDS.say;
    assert.deepEqual(all.map((x) => x.message.startsWith(`${[wrongdate, notready, cannotopen][all.indexOf(x)].sentence} `)), [true, true, true]);
    assert.ok(all[2].message.endsWith(cannotopen.small));
  });
});

describe('when one was refused for its night', () => {
  it('stays until a check-in of the right night comes, longer than the desk is told', async () => {
    const { w, puller } = await rig();
    const first = await w.round('/print', { night: '2027-01-05' });
    assert.deepEqual([first.stale, first.failed], [1, 0], 'the date is wrong, the printer is not');
    w.now += jp.STALE_NIGHT_SHOWN_MS;
    assert.equal((await w.round('/reprint')).stale, 1, 'a reprint has no night');
    assert.equal((await w.round('/print')).stale, 0);
    assert.equal(puller.status().failed, 1);
  });
  it('and none of them holds a name', async () => {
    const { w, puller } = await rig();
    await w.round('/print', { print: BAD });
    assert.doesNotMatch(JSON.stringify(puller.status()), /Ava|Stone|Sparks/);
  });
});
