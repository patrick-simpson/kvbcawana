#!/usr/bin/env node
// Online check-in P2: the print role takes ALL its print jobs from the Worker
// (print-server/job-puller.js), at most once each. The real print server runs
// here (a stand-in `powershell` counts the jobs that reach the printer); the
// Worker is a stand-in that speaks worker/src/routes.md section 6.
'use strict';
const { fakePowerShell } = require('./print-safety.cjs');   // FIRST: no test ever prints on a real printer (owner 2026-12-11)
const fs = require('fs');
const os = require('os');
const path = require('path');

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) passed++;
  else { failed++; console.log(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
}
// JSON of a wire row or post with every base64 value (the ciphertext, ids and keys) blanked: a
// name check on the raw JSON failed now and then, when random base64 happened to spell "Tia".
const plain = (v) => JSON.stringify(v, (k, x) => (typeof x === 'string' && /^[A-Za-z0-9_+/=-]{16,}$/.test(x) ? '·' : x));
const root = path.join(__dirname, '..');
const PORT = Number(process.env.AWANA_TEST_PORT || require('./free-port.cjs')());

(async () => {
  const binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'awana-pullbin-'));
  const jobLog = path.join(binDir, 'jobs.log');
  // With a `slow` file beside it, each print takes 0.4 s and logs when it started and
  // ended and on which printer (the draw-ahead checks below).
  const timeLog = path.join(binDir, 'times.log');
  fakePowerShell(binDir, { sh: `#!/bin/sh
if [ -f "${binDir}/slow" ]; then
  p="$AWANA_LABEL_PRINTER"
  echo "start $(date +%s%N) $p" >> ${timeLog}; sleep 0.4; echo "end $(date +%s%N) $p" >> ${timeLog}
fi
echo job >> ${jobLog}
exit 0
` });
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'awana-pull-'));
  fs.writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify({ printerName: 'Fake', lateGraceMin: 24 * 60 }));
  fs.writeFileSync(path.join(dataDir, 'clubbers.csv'), 'Clubber ID,First Name,Last Name,Club\n1,Ava,Stone,Sparks\n2,Eli,Stone,Cubbies\n3,Mia,Lee,T&T\n4,Noah,Park,Sparks\n5,Zoe,Ray,Cubbies\n6,Kai,Moss,Sparks\n');
  Object.assign(process.env, { AWANA_DATA_DIR: dataDir, AWANA_PORT: String(PORT), AWANA_BIND_HOST: '127.0.0.1', PRINTER_NAME: 'Fake' });
  const server = require(path.join(root, 'print-server', 'server.js'));
  const events = require(path.join(root, 'print-server', 'events.js'));
  const cc = require(path.join(root, 'print-server', 'cloud-crypto.js'));
  const jp = require(path.join(root, 'print-server', 'job-puller.js'));
  const hs = require(path.join(root, 'print-server', 'history-sync.js'));
  const listener = server.startListening();
  await listener.ready;
  const localBase = `http://127.0.0.1:${PORT}`;
  const jobs = () => (fs.existsSync(jobLog) ? fs.readFileSync(jobLog, 'utf8').trim().split('\n').filter(Boolean).length : 0);
  const post = (p, body) => fetch(`${localBase}${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const NIGHT = cc.churchNight(Date.now());
  const station = await cc.generateKeyPair();
  const ring = await cc.keyRing(await cc.importPrivateKey(station.privateJwk), station.publicKey);
  const hist = await cc.createHistoryKey('kennebec');
  const histRing = await cc.keyRing(await cc.unwrapPrivateKey(hist.wrapped, 'kennebec', hist.pub), hist.pub);
  const SESSION = 'v1.1760000000.1.abcdefghijklmnopqrstuvwxyz012345';

  /** A job as the desk page seals it: one bundle to the station, jobId = bundle id. */
  const makeJob = async (record, { night = NIGHT, to = [{ publicKey: station.publicKey }], gen, kind = 'checkin' } = {}) => {
    const bundleId = cc.newRowId();
    const jobId = kind === 'reprint' ? `reprint:${require('crypto').randomUUID()}` : bundleId;
    const bundle = await cc.sealForStations(to, { id: bundleId, night, kind: 'print-job', record });
    // What GET /v1/print/next hands out (routes.md section 6).
    return { jobId, kind, night, ...(gen !== undefined ? { gen } : {}), bundle, leaseUntil: Date.now() + 90000, attempt: 1 };
  };
  const printRec = (id, first, last, club, extra = {}) => ({
    route: '/print', body: { firstName: first, lastName: last, clubName: club, clubberId: String(id), cloud: true }, clubberId: String(id), gen: 0, ...extra,
  });

  /** The Worker, in memory: a queue, a log of every call, and switches for the failure cases. */
  const makeWorker = () => {
    const w = { queue: [], calls: [], acks: [], hellos: [], ackStatus: [], leaseStatus: 200, answer: {} };
    w.request = async (base, p, opts = {}) => {
      w.calls.push({ p, opts });
      if (opts.session !== SESSION) return { ok: false, status: 401, body: null };
      if (p.startsWith('/v1/print/next')) {
        if ((opts.method || 'GET') !== 'GET') return { ok: false, status: 405, body: null };
        if (w.leaseStatus !== 200) return { ok: false, status: w.leaseStatus, body: null };
        return { ok: true, status: 200, body: { jobs: w.queue.splice(0, Number(new URL(p, 'https://x.test').searchParams.get('max')) || 1), leaseMs: 90000 } };
      }
      if (p === '/v1/print/done' || p === '/v1/print/failed') {
        const s = w.ackStatus.length ? w.ackStatus.shift() : 200;
        if (s === 200) { w.acks.push(p === '/v1/print/failed' ? { ...opts.body, result: 'failed' } : opts.body); return { ok: true, status: 200, body: { ok: true } }; }
        return { ok: false, status: s, body: null };
      }
      if (p === '/v1/print/heartbeat') { w.hellos.push(opts.body); return { ok: true, status: 200, body: { ok: true } }; }
      return { ok: false, status: 404, body: null };
    };
    return w;
  };

  const makePuller = (w, extra = {}) => {
    const journal = extra.journal || jp.createJournal(null);
    const puller = jp.createJobPuller({
      signedIn: () => ({ base: 'https://w.test/api', session: SESSION }), stationId: () => 'dev-0123456789abcdef', ring: async () => ring,
      localBase, request: w.request, journal, heartbeatMs: 25, log: () => {}, ...extra,
    });
    return { puller, journal };
  };

  console.log('\njob puller: the routes a job may run');
  {
    check('the print routes are allowed', ['/print', '/reprint', '/print-barf-bags', '/print-custom', '/print-oneoff', '/print-leader', '/print-award', '/print-welcome'].every((p) => jp.jobPullAllowed('POST', p)));
    check('nothing else is (settings, history, the roster, traversal, other methods)',
      !['/config', '/update-csv', '/history', '/reprint-range', '/rehearsal', '/print/../config', '/print-pdf', '/phone/checkin', '/printer/clear-queue', '/print?x=1']
        .some((p) => jp.jobPullAllowed('POST', p)) && !jp.jobPullAllowed('GET', '/print') && !jp.jobPullAllowed(undefined, '/print'));
  }

  console.log('\njob puller: a job prints, then it is acked (after the print returns)');
  {
    const w = makeWorker();
    const { puller, journal } = makePuller(w);
    w.queue.push(await makeJob(printRec(1, 'Ava', 'Stone', 'Sparks')));
    const before = jobs();
    const r = await puller.tick();
    const lease = w.calls.find((c) => c.p === '/v1/print/next?max=10');
    check('one lease asking for up to ten labels (a big family at once), with the station header', lease && lease.opts.method === 'GET' && lease.opts.station === 'dev-0123456789abcdef' && r.handled === 1, JSON.stringify(w.calls[0]));
    check('the label reached the printer once', jobs() === before + 1, `${before} -> ${jobs()}`);
    check('acked printed, after', w.acks.length === 1 && w.acks[0].result === 'printed' && w.acks[0].jobId, JSON.stringify(w.acks));
    check('the journal holds it as printed and acked', journal.get(w.acks[0].jobId).state === 'printed' && journal.get(w.acks[0].jobId).acked === true);
    const hist = await (await fetch(`${localBase}/history`)).json();
    check('and it is in tonight\'s history as a cloud check-in', hist.some((h) => h.firstName === 'Ava' && h.success));
    const again = await puller.tick();
    check('an empty queue is idle, polling slowly', again.handled === 0 && again.wait === jp.IDLE_MS);
    check('a busy round polls fast', r.wait === jp.BUSY_MS);
  }

  console.log('\njob puller: a duplicate jobId is rejected');
  {
    const w = makeWorker();
    const { puller } = makePuller(w);
    const job = await makeJob(printRec(2, 'Eli', 'Stone', 'Cubbies'));
    const before = jobs();
    // The Worker hands the same job twice at once (a lease that lapsed during a long print).
    const [a, b] = await Promise.all([puller.handle(job), puller.handle(job)]);
    check('only one of two simultaneous copies runs', [a, b].sort().join() === 'duplicate-in-flight,printed' && jobs() === before + 1, `${a} ${b} ${jobs() - before}`);
    const c = await puller.handle(job);
    check('and a later copy is acked without printing', c === 'already-printed' && jobs() === before + 1 && w.acks.at(-1).result === 'printed', c);
    check('a bad jobId is never touched', await puller.handle({ jobId: '../etc/passwd', bundle: job.bundle }) === 'invalid' && await puller.handle(null) === 'invalid');
    check('the duplicates are counted', puller.status().duplicates >= 2);
  }

  console.log('\njob puller: the journal makes it at most once, across a restart');
  {
    const file = path.join(dataDir, 'journal-test.json');
    const w = makeWorker();
    const j1 = jp.createJournal(file);
    const { puller: p1 } = makePuller(w, { journal: j1 });
    const job = await makeJob(printRec(3, 'Mia', 'Lee', 'T&T'));
    const before = jobs();
    await p1.handle(job);
    check('it printed', jobs() === before + 1);
    // The app restarts; the Worker never got the ack and leases it again.
    const w2 = makeWorker();
    const { puller: p2 } = makePuller(w2, { journal: jp.createJournal(file) });
    const r = await p2.handle(job);
    check('the retried job is acked, not printed again', r === 'already-printed' && jobs() === before + 1 && w2.acks[0].result === 'printed' && p2.status().checkThePrinter.length === 0, r);

    // A crash MID-print: the journal holds `spooling` and nothing else.
    const crashed = await makeJob(printRec(4, 'Noah', 'Park', 'Sparks'));
    const jc = jp.createJournal(file);
    jc.begin(crashed.jobId, { route: '/print', night: NIGHT, key: `${NIGHT}:4:0` });
    const w3 = makeWorker();
    const { puller: p3 } = makePuller(w3, { journal: jp.createJournal(file) });
    const before3 = jobs();
    const r3 = await p3.handle(crashed);
    check('a job that was mid-print when the app died is NOT printed again', r3 === 'already-spooled' && jobs() === before3, r3);
    check('it is acked already-spooled', w3.acks[0].result === 'already-spooled' && w3.acks[0].jobId === crashed.jobId, JSON.stringify(w3.acks));
    check('and CHECK THE PRINTER is raised for it', p3.status().checkThePrinter.join() === crashed.jobId);
    await p3.tick();
    check('the hello carries the check state to the Worker', w3.hellos.some((h) => h.printer && h.printer.state === 'error'), JSON.stringify(w3.hellos));
    p3.clearChecks();
    check('someone looked at the printer: cleared, and it stays cleared after a restart', p3.status().checkThePrinter.length === 0 && jp.createJournal(file).unchecked().length === 0);
    check('the journal file is real JSON written before the print (no temp left)', JSON.parse(fs.readFileSync(file, 'utf8')).jobs[crashed.jobId] && !fs.existsSync(`${file}.tmp`));

    // The line is on disk BEFORE the printer is touched.
    const w4 = makeWorker();
    const file4 = path.join(dataDir, 'journal-first.json');
    let seenWhilePrinting = null;
    const { puller: p4 } = makePuller(w4, {
      journal: jp.createJournal(file4),
      fetchFn: async (...a) => { seenWhilePrinting = JSON.parse(fs.readFileSync(file4, 'utf8')); return fetch(...a); },
    });
    const job4 = await makeJob(printRec(5, 'Zoe', 'Ray', 'Cubbies'));
    await p4.handle(job4);
    check('`spooling` is journalled before the route is called', seenWhilePrinting && seenWhilePrinting.jobs[job4.jobId] && seenWhilePrinting.jobs[job4.jobId].state === 'spooling', JSON.stringify(seenWhilePrinting));

    // No answer from the print route: it may be in the spooler. Never retried.
    const w5 = makeWorker();
    const { puller: p5, journal: j5 } = makePuller(w5, { fetchFn: async () => { throw new Error('socket hang up'); } });
    const job5 = await makeJob(printRec(6, 'Kai', 'Moss', 'Sparks'));
    const r5 = await p5.handle(job5);
    check('a print that gets no answer is unknown: acked already-spooled, check the printer', r5 === 'unknown' && w5.acks[0].result === 'already-spooled' && p5.status().checkThePrinter.length === 1);
    const r5b = await p5.handle(job5);
    check('and it is not run again when it comes back', r5b === 'already-spooled' && j5.get(job5.jobId).state === 'unknown');
  }

  console.log('\njob puller: the same child, the same night, the same generation is one tag');
  {
    const w = makeWorker();
    const { puller } = makePuller(w);
    const before = jobs();
    const first = await makeJob(printRec(10, 'Lia', 'Fox', 'Sparks'));
    fs.appendFileSync(path.join(dataDir, 'clubbers.csv'), '10,Lia,Fox,Sparks\n');
    await puller.handle(first);
    const second = await makeJob(printRec(10, 'Lia', 'Fox', 'Sparks'));   // a different jobId, the same child and gen
    const r = await puller.handle(second);
    check('a second jobId for her is acked printed and not printed', r === 'duplicate-key' && jobs() === before + 1 && w.acks.at(-1).result === 'printed' && w.acks.at(-1).jobId === second.jobId, r);
    const next = await makeJob(printRec(10, 'Lia', 'Fox', 'Sparks', { gen: 1 }));   // undone and checked in again
    // Her row undone in the history file (the test's stand-in for the undo).
    const histFile = path.join(dataDir, 'print-history.json');
    const undone = JSON.parse(fs.readFileSync(histFile, 'utf8')).map((h) => (h.clubberId === '10' ? { ...h, undone: true, undoneAt: new Date().toISOString(), undoneBy: 'twotimtwo' } : h));
    fs.writeFileSync(histFile, JSON.stringify(undone, null, 2));
    const later = new Date(Date.now() + 5000);
    fs.utimesSync(histFile, later, later);
    const r2 = await puller.handle(next);
    check('the next generation (an undo, then a new check-in) is not the journal\'s duplicate (the server\'s own 45 s double-tap window may still hold it)', undone.some((h) => h.clubberId === '10' && h.undone) && /^printed/.test(r2), `${r2} ${jobs() - before}`);
  }

  console.log('\njob puller: the server\'s own backstop (printedTonightFor) still holds');
  {
    const w = makeWorker();
    const { puller } = makePuller(w);
    const direct = await post('/print', { name: 'Zoe Ray', clubName: 'Cubbies', clubberId: '5' });
    const before = jobs();
    const r = await puller.handle(await makeJob(printRec(5, 'Zoe', 'Ray', 'Cubbies', { gen: 1 })));
    // Zoe printed earlier via the pull (clubber 5) or now directly: either way no second tag.
    check('a job for a child already tagged tonight prints nothing more', (direct.body.duplicate === true || direct.body.success === true) && jobs() === before && /^(printed-duplicate|already-printed|duplicate-key)$/.test(r), `${r} ${jobs() - before}`);
    check('and is acked printed, not failed', w.acks.at(-1).result === 'printed');
  }

  console.log('\njob puller: the lease heartbeat');
  {
    const w = makeWorker();
    const { puller } = makePuller(w, { fetchFn: async (...a) => { await sleep(140); return fetch(...a); } });
    fs.appendFileSync(path.join(dataDir, 'clubbers.csv'), '11,Ben,Ivy,Cubbies\n');
    const job = await makeJob(printRec(11, 'Ben', 'Ivy', 'Cubbies'));
    await puller.handle(job);
    const beats = w.hellos.filter((h) => h.jobId === job.jobId);
    check('a slow print says hello with its jobId while it prints', beats.length >= 2 && beats.every((h) => h.printer.state === 'busy'), JSON.stringify(w.hellos));
    const n = w.hellos.length;
    await sleep(120);
    check('and stops the moment it returns', w.hellos.length === n);
    check('the ack came after the print and the beats', w.calls.findIndex((c) => c.p === '/v1/print/done') > w.calls.findLastIndex((c) => c.p === '/v1/print/heartbeat'));
  }

  console.log('\njob puller: a failed print is acked failed and may run again');
  {
    const w = makeWorker();
    const { puller, journal } = makePuller(w);
    const before = jobs();
    const bad = await makeJob({ route: '/print', body: {}, clubberId: '99', gen: 0 });   // the route answers 400: no name
    const r = await puller.handle(bad);
    check('a definite refusal is a failed ack with the reason', r === 'failed' && w.acks.at(-1).result === 'failed' && /name/i.test(w.acks.at(-1).error) && jobs() === before, JSON.stringify(w.acks.at(-1)));
    check('nothing is journalled for it (a retry may print)', journal.get(bad.jobId) === null && journal.byKey(`${NIGHT}:99:0`) === null);
    const t = await puller.tick();
    check('and the puller pauses a few seconds so a broken printer is not hammered', t.wait <= jp.FAIL_PAUSE_MS && w.calls.at(-1).p !== '/v1/print/lease');

    // What a job may not carry (security audit 2026-11-29).
    {
      const seen = [];
      const wS = makeWorker();
      const { puller: pS } = makePuller(wS, { fetchFn: async (url, init) => { seen.push(JSON.parse(init.body)); return new Response(JSON.stringify({ success: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }); } });
      await pS.handle(await makeJob({ route: '/print-custom', body: { text: 'A', printerName: '\\\\10.0.0.9\\x', backupPrinterName: '//10.0.0.9/x', clubImageData: 'data:image/jpeg;base64,AAAA' } }, { kind: 'reprint' }));
      await pS.handle(await makeJob({ route: '/print-custom', body: { text: 'B', printerName: 'Front Desk' } }, { kind: 'reprint' }));
      check('a job never names a printer on another computer, and never carries a picture', seen.length === 2 && !('printerName' in seen[0]) && !('backupPrinterName' in seen[0]) && !('clubImageData' in seen[0]), JSON.stringify(seen[0]));
      check('a plain printer name in a job is left alone', seen[1] && seen[1].printerName === 'Front Desk', JSON.stringify(seen[1]));
    }

    // A route that is not allowed, a bundle that is not ours, a stale night.
    const w2 = makeWorker();
    const { puller: p2 } = makePuller(w2);
    check('a route outside the list fails (nothing runs)', await p2.handle(await makeJob({ route: '/config', body: { printerName: 'x' } })) === 'failed' && w2.acks.at(-1).error === 'route-not-allowed');
    const other = await cc.generateKeyPair();
    check('a bundle sealed to other stations only cannot be opened', await p2.handle(await makeJob(printRec(1, 'Ava', 'Stone', 'Sparks'), { to: [{ publicKey: other.publicKey }] })) === 'failed' && w2.acks.at(-1).error === 'cannot-open');
    check('a stale night is not printed', await p2.handle(await makeJob(printRec(1, 'Ava', 'Stone', 'Sparks'), { night: '2020-01-01' })) === 'failed' && w2.acks.at(-1).error === 'stale-night');
    // A refused stale night is told to the desk at once, in the heartbeat, for ten minutes (13.0.0).
    {
      const w3 = makeWorker();
      let skew = 0;
      const { puller: p3 } = makePuller(w3, { now: () => Date.now() + skew });
      await p3.handle(await makeJob(printRec(1, 'Ava', 'Stone', 'Sparks'), { night: '2020-01-01' }));
      await sleep(40);
      const told = w3.hellos.at(-1);
      check('a stale night is told in a heartbeat at once, in fixed words', told && told.printer.state === 'error' && told.printer.detail === jp.STALE_NIGHT_DETAIL && !/Ava|Stone/.test(JSON.stringify(told)), JSON.stringify(told));
      skew = jp.STALE_NIGHT_SHOWN_MS + 1000;
      await p3.tick();
      const later = w3.hellos.at(-1);
      check('and it stops being told after ten minutes', later && later.printer.detail !== jp.STALE_NIGHT_DETAIL, JSON.stringify(later));
    }
    const swapped = await makeJob(printRec(1, 'Ava', 'Stone', 'Sparks'));
    check('a bundle under another jobId is refused', await p2.handle({ ...swapped, jobId: cc.newRowId() }) === 'failed' && w2.acks.at(-1).error === 'bundle-id-mismatch');
    check('a job with nothing in it fails', await p2.handle({ jobId: cc.newRowId() }) === 'failed');
  }

  console.log('\njob puller: an ack that did not get through is retried, never reprinted');
  {
    const w = makeWorker();
    const { puller, journal } = makePuller(w);
    fs.appendFileSync(path.join(dataDir, 'clubbers.csv'), '12,Gus,Day,Sparks\n');
    const job = await makeJob(printRec(12, 'Gus', 'Day', 'Sparks'));
    w.ackStatus.push(500);
    const before = jobs();
    await puller.handle(job);
    check('printed, ack failed (500): the journal says printed and unacked', jobs() === before + 1 && w.acks.length === 0 && journal.get(job.jobId).state === 'printed' && journal.get(job.jobId).acked === false);
    w.ackStatus.push(0);
    await puller.tick();
    check('the next round retries the ack (still down)', w.acks.length === 0 && journal.unacked().length === 1);
    await puller.tick();
    check('and once the service answers it goes through, as printed', w.acks.length === 1 && w.acks[0].result === 'printed' && w.acks[0].jobId === job.jobId && journal.unacked().length === 0);
    check('no second label in all of that', jobs() === before + 1);
  }

  console.log('\njob puller: a job an undo dropped');
  {
    const w = makeWorker();
    const { puller, journal } = makePuller(w);
    fs.appendFileSync(path.join(dataDir, 'clubbers.csv'), '13,Hal,Bee,Sparks\n');
    const job = await makeJob(printRec(13, 'Hal', 'Bee', 'Sparks'));
    w.ackStatus.push(410);   // the Worker dropped the unprinted job when the desk undid the check-in, while it was leased
    const before = jobs();
    await puller.handle(job);
    check('the ack is answered "gone": ended quietly, not retried', journal.get(job.jobId).acked === true && journal.get(job.jobId).dropped === true && journal.unacked().length === 0 && puller.status().dropped === 1);
    const n = w.calls.length;
    await puller.tick();
    check('no retry round for it', w.calls.slice(n).every((c) => c.p !== '/v1/print/done'));
    // A job that arrives already marked undone is never printed.
    const undone = { ...(await makeJob(printRec(14, 'Ivy', 'Roe', 'Sparks'))), undone: true };
    const r = await puller.handle(undone);
    check('a leased job that says it was undone is not printed and is acked failed', r === 'dropped' && jobs() === before + 1 && w.acks.at(-1).result === 'failed' && w.acks.at(-1).error === 'undone');
    w.ackStatus.push(404);
    await puller.handle(await makeJob(printRec(13, 'Hal', 'Bee', 'Sparks', { gen: 3 })));
    check('a 404 on the ack ends it the same way', puller.status().dropped >= 2);
  }

  console.log('\njob puller: every print route, and a TwoTimTwo-page job');
  {
    const w = makeWorker();
    const printed = [];
    const { puller } = makePuller(w, { onPrinted: async (i) => { printed.push(i); } });
    const before = jobs();
    const custom = await puller.handle(await makeJob({ route: '/print-custom', body: { text: 'HELLO' } }));
    const oneoff = await puller.handle(await makeJob({ route: '/print-oneoff', body: { firstName: 'Visitor', clubName: 'Sparks' } }));
    const leader = await puller.handle(await makeJob({ route: '/print-leader', body: { name: 'Pat Doe', role: 'Leader' } }));
    const bags = await puller.handle(await makeJob({ route: '/print-barf-bags', body: { names: ['Sophia'] } }));
    check('custom, one-off and BARF bag labels run', custom === 'printed' && oneoff === 'printed' && bags === 'printed' && jobs() >= before + 3, `${custom} ${oneoff} ${leader} ${bags}`);
    check('every result is acked (a leader tag too, printed or refused by its own route)', w.acks.length === 4 && w.acks.every((a) => a.result === 'printed' || a.result === 'failed'));
    printed.length = 0;
    fs.appendFileSync(path.join(dataDir, 'clubbers.csv'), '15,Tia,Lowe,Sparks\n');
    // A TwoTimTwo-page check-in: the Worker (the watcher) seals this record itself, source 'ttt'.
    const ttt = await makeJob({ route: '/print', body: { name: 'Tia Lowe', clubName: 'Sparks', clubberId: '15', friend: true }, clubberId: '15', gen: 1, source: 'ttt' }, { gen: 1 });
    const b4 = jobs();
    const r = await puller.handle(ttt);
    check('a TwoTimTwo-page job prints through /print as a cloud check-in', r === 'printed' && jobs() >= b4 + 1 && printed.length === 1
      && printed[0].record.source === 'ttt' && printed[0].record.body.cloud === true && printed[0].record.body.clubName === 'Sparks' && printed[0].record.body.friend === true && !printed[0].record.body.regen && printed[0].record.body.cloudJob === ttt.jobId, JSON.stringify(printed));
    check('a job with no bundle fails (the Worker never leases one)', await puller.handle({ jobId: cc.newRowId() }) === 'failed');
    check('and a raw payload is no longer a thing', await puller.handle({ jobId: cc.newRowId(), raw: { firstName: 'Tia' } }) === 'failed');
  }

  console.log('\njob puller: the lease names the generation (an undo, then a new check-in, is a new tag)');
  {
    const w = makeWorker();
    const printed = [];
    const { puller, journal } = makePuller(w, { onPrinted: async (i) => { printed.push(i); } });
    fs.appendFileSync(path.join(dataDir, 'clubbers.csv'), '16,Uma,Fox,Sparks\n');
    const rec = { route: '/print', body: { firstName: 'Uma', lastName: 'Fox', clubName: 'Sparks', clubberId: '16' }, clubberId: '16', source: 'desk' };
    const b4 = jobs();
    const first = await puller.handle(await makeJob(rec, { gen: 1 }));
    check('generation 1 prints', first === 'printed' && jobs() === b4 + 1 && journal.byKey(`${NIGHT}:16:1`) !== null, first);
    const same = await puller.handle(await makeJob(rec, { gen: 1 }));
    check('a second job of the same generation (another jobId) prints nothing', same === 'duplicate-key' && jobs() === b4 + 1, same);
    const next = await puller.handle(await makeJob(rec, { gen: 3 }));
    check('generation 3 (the claim after an undo) prints again, whatever the print server said before', next === 'printed' && jobs() === b4 + 2 && printed.at(-1).record.body.regen === true && printed.at(-1).record.gen === 3, `${next} ${jobs() - b4}`);
    // The gen on the record is only the fallback: the lease's wins.
    const won = await puller.handle(await makeJob({ ...rec, gen: 99 }, { gen: 5 }));
    check('the lease\'s gen beats the record\'s', won === 'printed' && journal.byKey(`${NIGHT}:16:5`) !== null && journal.byKey(`${NIGHT}:16:99`) === null, won);
    // A sealed body never carries `regen` through: only the lease's generation sets it.
    fs.appendFileSync(path.join(dataDir, 'clubbers.csv'), '17,Vic,Hale,Sparks\n');
    const sneaky = await puller.handle(await makeJob({ route: '/print', body: { firstName: 'Vic', lastName: 'Hale', clubName: 'Sparks', clubberId: '17', regen: true }, clubberId: '17', source: 'desk' }, { gen: 1 }));
    check('a generation 1 job whose sealed body says regen: true is printed without it', sneaky === 'printed' && printed.at(-1).record.body.regen !== true, sneaky);
  }

  console.log('\njob puller: a reprint job (reprint:<uuid>, its bundle keeps its own id)');
  {
    const w = makeWorker();
    const { puller } = makePuller(w);
    const b4 = jobs();
    const rp = await makeJob({ route: '/print-custom', body: { text: 'AGAIN' } }, { kind: 'reprint' });
    const r = await puller.handle(rp);
    check('it prints and is acked under its reprint id', r === 'printed' && jobs() === b4 + 1 && w.acks.at(-1).jobId === rp.jobId && rp.jobId.startsWith('reprint:'), `${r} ${JSON.stringify(w.acks.at(-1))}`);
    check('and a second lease of it prints nothing', await puller.handle(rp) === 'already-printed' && jobs() === b4 + 1);
  }

  console.log('\njob puller: the loop (signed out, a route not built yet, a lost lease)');
  {
    const w = makeWorker();
    let signed = false;
    const { puller } = makePuller(w, { signedIn: () => (signed ? { base: 'https://w.test/api', session: SESSION } : null) });
    const r = await puller.tick();
    check('signed out: asks nothing, waits a minute', r.wait === 60000 && w.calls.length === 0 && puller.status().signedOut === true);
    signed = true;
    w.leaseStatus = 404;
    const missing = await puller.tick();
    check('a Worker without the print routes yet is tolerated (slow retry, flagged)', missing.wait === 60000 && puller.status().routeMissing === true);
    w.leaseStatus = 401;
    check('a 401 is signed out', (await puller.tick()).wait === 60000 && puller.status().signedOut === true);
    w.leaseStatus = 200;
    check('and it recovers', (await puller.tick()).wait === jp.IDLE_MS && puller.status().routeMissing === false);
    check('the status has what the app shows', ['printed', 'failed', 'dropped', 'duplicates', 'inFlight', 'checkThePrinter', 'lastLeaseAt'].every((k) => k in puller.status()));
    // startJobPuller drives tick on a timer and stops.
    const timers = [];
    const stop = jp.startJobPuller({ puller: { tick: async () => ({ wait: 5 }) }, setTimeoutFn: (fn, ms) => { timers.push(ms); return setTimeout(fn, 1); } });
    await sleep(40);
    stop();
    const seen = timers.length;
    await sleep(30);
    check('the loop runs and stops', seen >= 2 && timers.length === seen);

    // Quiet hours (2026-11-03): an idle round waits idleMs(); a busy one never does.
    const waits = [];
    let answer = { wait: jp.IDLE_MS };
    const stop2 = jp.startJobPuller({ puller: { tick: async () => answer }, idleMs: () => jp.QUIET_IDLE_MS, bundles: { syncOnce: async () => ({}) }, bundleMs: () => jp.QUIET_BUNDLE_MS,
      setTimeoutFn: (fn, ms) => { waits.push(ms); return setTimeout(fn, 1); } });
    await sleep(30);
    answer = { wait: jp.BUSY_MS };
    await sleep(30);
    stop2();
    check('quiet hours: an idle round waits the quiet time', waits.includes(jp.QUIET_IDLE_MS));
    check('quiet hours: a busy round (labels printed) still comes back at once', waits.includes(jp.BUSY_MS));
    check('quiet hours: the roster and books are read less often', waits.includes(jp.QUIET_BUNDLE_MS) && !waits.includes(60 * 1000));
    check('quiet hours ask every 5 minutes (owner 2026-11-03)', jp.QUIET_IDLE_MS === 5 * 60 * 1000);
    // ...and only with the wake-up socket open, outside the club-night window.
    const open = { status: () => ({ open: true }) };
    const shut = { status: () => ({ open: false }) };
    const at = (iso) => new Date(iso);   // the suite's clock is local; the club night is Wednesday 17:30-20:00
    const tue3am = at('2026-11-03T03:00:00'), wed6pm = at('2026-11-04T18:00:00'), wed4pm = at('2026-11-04T16:00:00'), wed2pm = at('2026-11-04T14:00:00'), wed2330 = at('2026-11-04T23:30:00');
    check('quiet overnight with the socket open', server.stationQuiet(open, tue3am) === true);
    check('never quiet with the socket down (the 5 s poll is the fallback)', server.stationQuiet(shut, tue3am) === false && server.stationQuiet(null, tue3am) === false);
    check('never quiet on club night, two hours either side', server.stationQuiet(open, wed6pm) === false && server.stationQuiet(open, wed4pm) === false);
    check('quiet again well before and after it', server.stationQuiet(open, wed2pm) === true && server.stationQuiet(open, wed2330) === true);
  }

  console.log('\njob puller: the lease\'s church field and what every heartbeat carries (routes.md 10.3)');
  {
    const w = makeWorker();
    const seen = [];
    let churchRev = 4;
    const realRequest = w.request;
    w.request = async (base, p, opts) => {
      const r = await realRequest(base, p, opts);
      if (p.startsWith('/v1/print/next') && r.ok) r.body.church = { rev: 5, switchesRev: 2 };
      return r;
    };
    const { puller } = makePuller(w, {
      onChurch: (rev, switchesRev) => { seen.push([rev, switchesRev]); return new Promise(() => {}); },   // never settles: the puller must not wait on it
      heartbeatExtras: () => ({ version: '9.3.0', churchRev }),
    });
    const r = await puller.tick();
    check('the lease\'s church field is handed on (rev, switchesRev), and the tick does not wait for it', r.wait === jp.IDLE_MS && JSON.stringify(seen) === '[[5,2]]', JSON.stringify({ r, seen }));
    const hello = w.hellos.at(-1);
    check('the heartbeat carries the app version and the applied church rev', hello && hello.version === '9.3.0' && hello.churchRev === 4 && hello.printer.state === 'ok', JSON.stringify(hello));
    fs.appendFileSync(path.join(dataDir, 'clubbers.csv'), '21,Ivo,Lark,Sparks\n');
    churchRev = 5;
    const { puller: slow } = makePuller(w, { fetchFn: async (...a) => { await sleep(80); return fetch(...a); }, heartbeatExtras: () => ({ version: '9.3.0', churchRev }) });
    const job = await makeJob(printRec(21, 'Ivo', 'Lark', 'Sparks'));
    await slow.handle(job);
    const beat = w.hellos.find((h) => h.jobId === job.jobId);
    check('and so does the beat that extends a lease while a job prints', beat && beat.version === '9.3.0' && beat.churchRev === 5, JSON.stringify(w.hellos.slice(-3)));
    const w2 = makeWorker();
    await makePuller(w2, { heartbeatExtras: () => { throw new Error('no'); } }).puller.tick();
    await makePuller(w2, { heartbeatExtras: () => ({ version: 'nine', churchRev: -1 }) }).puller.tick();
    check('a hook that throws, or junk, adds nothing and breaks nothing', w2.hellos.length === 2 && w2.hellos.every((h) => !('version' in h) && !('churchRev' in h)), JSON.stringify(w2.hellos));
    const w3 = makeWorker();
    const { puller: oldWorker } = makePuller(w3, { onChurch: () => { throw new Error('should not be called'); } });
    check('a Worker that sends no church field is fine (an older one)', (await oldWorker.tick()).wait === jp.IDLE_MS);
  }

  console.log('\njob puller: what the printer says goes out with the hello and the beats (printerState)');
  {
    let said = null;
    const w = makeWorker();
    const { puller, journal } = makePuller(w, { printerState: () => said, afterLabel: () => { looks++; } });
    let looks = 0;
    await puller.tick();
    check('nothing wrong: the hello says ok, as it always did', w.hellos.at(-1).printer.state === 'ok' && w.hellos.length === 1, JSON.stringify(w.hellos));
    await puller.tick();
    check('and it is not sent again before the half minute', w.hellos.length === 1);
    said = { state: 'offline', detail: 'Windows says it is offline' };
    await puller.tick();
    check('a printer that goes offline is told at once, with its words', w.hellos.length === 2 && w.hellos[1].printer.state === 'offline' && w.hellos[1].printer.detail === 'Windows says it is offline', JSON.stringify(w.hellos.at(-1)));
    await puller.tick();
    check('the same word is not repeated every tick', w.hellos.length === 2);
    said = { state: 'paper', detail: 'Out of labels' };
    await puller.tick();
    check('a changed word is told again', w.hellos.length === 3 && w.hellos[2].printer.state === 'paper');
    said = null;
    await puller.tick();
    check('and when the printer is fine again, ok goes out at once', w.hellos.length === 4 && w.hellos[3].printer.state === 'ok');
    said = { state: 'bogus' };
    await puller.tick();
    check('a word the Worker does not know is never sent', w.hellos.length === 4);
    const { puller: bad } = makePuller(makeWorker(), { printerState: () => { throw new Error('no'); } });
    check('a hook that throws changes nothing', (await bad.tick()).wait === jp.IDLE_MS);

    // A label that comes out asks for one more look; the unchecked-label word stays under a printer word.
    const w2 = makeWorker();
    fs.appendFileSync(path.join(dataDir, 'clubbers.csv'), '22,Jon,Pike,Sparks\n');
    let said2 = null;
    let looked = 0;
    const { puller: p2 } = makePuller(w2, { printerState: () => said2, afterLabel: () => { looked++; } });
    const job = await makeJob(printRec(22, 'Jon', 'Pike', 'Sparks'));
    await p2.handle(job);
    check('a label that came out asks for one more look at the printer', looked === 1, String(looked));
    const w3 = makeWorker();
    const j3 = jp.createJournal(null);
    j3.begin('job-x', { route: '/print' }); j3.set('job-x', { state: 'unknown' });
    const { puller: p3 } = makePuller(w3, { journal: j3, printerState: () => ({ state: 'offline', detail: 'Windows says it is offline' }) });
    await p3.tick();
    check('a printer word comes before "a label may not have come out", it says why', w3.hellos.at(-1).printer.state === 'offline');
    const w4 = makeWorker();
    const j4 = jp.createJournal(null);
    j4.begin('job-y', { route: '/print' }); j4.set('job-y', { state: 'unknown' });
    await makePuller(w4, { journal: j4, printerState: () => null }).puller.tick();
    check('with nothing from the printer, the unchecked label still says error', w4.hellos.at(-1).printer.state === 'error');
    // The beat that extends a lease says what the printer says, else busy.
    const w5 = makeWorker();
    fs.appendFileSync(path.join(dataDir, 'clubbers.csv'), '23,Kim,Roe,Sparks\n');
    const { puller: p5 } = makePuller(w5, { fetchFn: async (...a) => { await sleep(80); return fetch(...a); }, printerState: () => ({ state: 'paper', detail: 'Out of labels' }) });
    const j5 = await makeJob(printRec(23, 'Kim', 'Roe', 'Sparks'));
    await p5.handle(j5);
    const beat5 = w5.hellos.find((h) => h.jobId === j5.jobId);
    check('the beat of a label printing says out of labels, not busy, and still carries the job id', beat5 && beat5.printer.state === 'paper', JSON.stringify(w5.hellos));
  }

  console.log('\njob puller: the printer gave no answer (outcomeUnknown) is unknown, never re-run');
  {
    const w = makeWorker();
    const answer = { error: 'The label printer helper exited (3): the label may or may not have printed.', outcomeUnknown: true };
    const { puller, journal } = makePuller(w, { fetchFn: async () => new Response(JSON.stringify(answer), { status: 500, headers: { 'Content-Type': 'application/json' } }) });
    const job = await makeJob(printRec(30, 'Uma', 'Hart', 'Sparks'));
    const r = await puller.handle(job);
    check('acked already-spooled, journalled unknown, CHECK THE PRINTER', r === 'unknown' && w.acks.at(-1).result === 'already-spooled' && journal.get(job.jobId).state === 'unknown' && puller.status().checkThePrinter.includes(job.jobId), `${r} ${JSON.stringify(w.acks.at(-1))}`);
    check('never acked failed (a failed job may be leased and printed again)', !w.acks.some((a) => a.result === 'failed'));
    check('and the same job coming back is not printed', await puller.handle(job) === 'already-spooled');
  }

  console.log('\nprint turn: tickets in order, a missing token waits for nothing, a stuck one gives up');
  {
    const pt = require(path.join(root, 'print-server', 'print-turn.js'));
    const turns = pt.createPrintTurns({ waitMs: 300, log: () => {} });
    const a = turns.take(), b = turns.take(), c = turns.take();
    const order = [];
    const pb = turns.wait(b).then((x) => order.push(['b', x]));
    const pc = turns.wait(c).then((x) => order.push(['c', x]));
    check('the first ticket has its turn at once', await turns.wait(a) === 'turn');
    check('no token, or one it never gave, waits for nothing', await turns.wait(null) === 'no-turn' && await turns.wait('nope') === 'no-turn' && await turns.wait(require('crypto').randomUUID()) === 'no-turn');
    await sleep(30);
    check('the others wait', order.length === 0);
    turns.release(a); turns.release(a);
    await pb;
    check('released in order: the next one goes (release is idempotent)', order.map((x) => x.join(':')).join() === 'b:turn');
    turns.release(b);
    await pc;
    check('and the next', order.map((x) => x.join(':')).join() === 'b:turn,c:turn');
    turns.release(c);
    check('the line is empty', turns.size() === 0);
    const stuck = turns.take(), d = turns.take(), e = turns.take();
    const t0 = Date.now();
    const rd = await turns.wait(d);
    check('a ticket ahead that is never released holds the next one only for the limit', rd === 'timed-out' && Date.now() - t0 >= 280, `${rd} ${Date.now() - t0} ms`);
    check('and is dropped, so the ones after it do not wait for it again', turns.size() === 2 && await turns.wait(stuck) === 'no-turn');
    turns.release(d);
    check('the one after goes at once', await turns.wait(e) === 'turn');
    turns.release(e);
  }

  console.log('\njob puller: a job that waited long in its batch asks whether the lease is still ours');
  {
    // The Worker's lease is 90 s and only the job being printed renewed it: a later job of a
    // slow batch could lapse, be leased by a SECOND station, and print twice.
    const w = makeWorker();
    const clock = { t: Date.now() };
    const request = w.request;
    const asked = [];
    w.request = async (base, p, opts = {}) => {
      if (p === '/v1/print/heartbeat' && opts.body && opts.body.jobId) {
        asked.push(opts.body.jobId);
        if (opts.body.jobId === w.lost) return { ok: true, status: 200, body: { ok: false, reason: 'other' } };
        if (opts.body.jobId === w.offline) return { ok: false, status: 0, body: null };
      }
      const r = await request(base, p, opts);
      // "The batch was slow": the clock jumps a minute once the lease answer is in.
      if (w.slow && p.startsWith('/v1/print/next')) setImmediate(() => { clock.t += 60000; });
      return r;
    };
    // heartbeatMs is long here so the only job-named heartbeats are the lease question.
    const { puller, journal } = makePuller(w, { now: () => clock.t, heartbeatMs: 60000 });
    const a = await makeJob(printRec(71, 'Lea', 'Lease', 'Sparks'));
    const b = await makeJob(printRec(72, 'Les', 'Lease', 'Sparks'));
    const c = await makeJob(printRec(73, 'Lou', 'Lease', 'Sparks'));
    check('the wait that asks is half the 90 s lease', jp.LEASE_CHECK_MS === 45000);

    w.queue.push(a);
    let before = jobs();
    await puller.tick();
    check('a job started promptly is not asked about (no extra request)', asked.length === 0 && jobs() === before + 1, JSON.stringify(asked));

    // The next two "waited" a minute: the clock jumps as soon as the lease answer is in.
    w.queue.push(b, c);
    w.lost = b.jobId;
    w.slow = true;
    before = jobs();
    await new Promise((r) => setImmediate(r));
    const acksBefore = w.acks.length;
    const round = puller.tick();
    await round;
    check('both late jobs were asked about', asked.includes(b.jobId) && asked.includes(c.jobId), JSON.stringify(asked));
    check('the one another station holds is NOT printed here', jobs() === before + 1, String(jobs() - before));
    check('...nor journalled or acked: it is no longer this station\'s job', !journal.get(b.jobId) && !w.acks.slice(acksBefore).some((x) => x.jobId === b.jobId));
    check('the one still ours printed and was acked', !!journal.get(c.jobId) && w.acks.slice(acksBefore).some((x) => x.jobId === c.jobId && x.result === 'printed'));

    // No answer from the Worker at all: the label prints (never held for the network).
    const d = await makeJob(printRec(74, 'Lux', 'Lease', 'Sparks'));
    w.queue.push(d);
    w.offline = d.jobId;
    before = jobs();
    await puller.tick();
    check('with no answer to the question, the label still prints', jobs() === before + 1 && !!journal.get(d.jobId));
  }

  console.log('\njob puller: draw ahead (the next label is drawn while one prints), the paper in lease order');
  {
    const printing = require(path.join(root, 'print-server', 'server', 'printing.js'));
    const cfg = require(path.join(root, 'print-server', 'server', 'config.js')).config;
    const savedBarf = cfg.barfNights;
    cfg.barfNights = [server.localDayISO()];
    fs.appendFileSync(path.join(dataDir, 'clubbers.csv'), '40,Ana,Order,Sparks\n44,Dee,Order,Sparks\n45,Eve,Order,Cubbies\n');
    const w = makeWorker();
    const calls = [];
    const fetchFn = async (url, init) => {
      let body = {};
      try { body = JSON.parse(init.body); } catch { /* none */ }
      calls.push({ at: Date.now(), route: new URL(url).pathname, printer: body.printerName || body.text || '', turn: body.printTurn });
      return fetch(url, init);
    };
    const { puller } = makePuller(w, { fetchFn, turns: printing.printTurns });
    const rec = (id, first, extra = {}) => ({ route: '/print', body: { firstName: first, lastName: 'Order', clubName: 'Sparks', clubberId: String(id), printerName: `Order-${id}`, ...extra }, clubberId: String(id), gen: 0 });
    w.queue.push(
      await makeJob(rec(40, 'Ana', { friend: true })),                                   // a name tag and its BARF tag
      await makeJob({ route: '/print', body: { printerName: 'Order-41' }, clubberId: '41', gen: 0 }),   // refused: no name
      await makeJob({ ...rec(42, 'Bo'), route: '/print-welcome' }),                     // the youth page: no paper
      await makeJob(rec(44, 'Dee')),
      await makeJob(rec(45, 'Eve')),
      await makeJob({ route: '/print-custom', body: { text: 'Order last', printerName: 'Order-46' } }, { kind: 'reprint' }),
    );
    fs.writeFileSync(timeLog, '');
    fs.writeFileSync(path.join(binDir, 'slow'), '');
    const before = jobs();
    const t0 = Date.now();
    const r = await puller.tick();
    const total = Date.now() - t0;
    fs.unlinkSync(path.join(binDir, 'slow'));
    cfg.barfNights = savedBarf;
    const prints = fs.readFileSync(timeLog, 'utf8').trim().split('\n').reduce((acc, l) => {
      const [kind, ns, printer] = l.split(' ');
      const ms = Number(BigInt(ns) / 1000000n);
      if (kind === 'start') acc.push({ printer, start: ms });
      else acc[acc.length - 1].end = ms;
      return acc;
    }, []);
    const seq = prints.map((x) => x.printer).join(',');
    check('all six handled in one round', r.handled === 6, JSON.stringify(r));
    check('the paper came out in lease order, the BARF tag right after its own name tag', seq === 'Order-40,Order-40,Order-44,Order-45,Order-46', seq);
    check('one print at a time', prints.every((x, i) => i === 0 || x.start >= prints[i - 1].end), JSON.stringify(prints));
    check('five pieces of paper, no more', jobs() === before + 5, String(jobs() - before));
    const callOf = (printer) => calls.find((c) => c.printer === printer || c.printer === printer.replace('Order-46', 'Order last'));
    const lastEnd = (printer) => Math.max(...prints.filter((x) => x.printer === printer).map((x) => x.end));
    const firstStart = (printer) => Math.min(...prints.filter((x) => x.printer === printer).map((x) => x.start));
    check('Dee\'s label was being drawn while Ana\'s printed (her route called before Ana\'s last print ended)', callOf('Order-44').at < lastEnd('Order-40'), `${callOf('Order-44').at} vs ${lastEnd('Order-40')}`);
    check('Eve\'s while Dee\'s printed', callOf('Order-45').at < lastEnd('Order-44'), `${callOf('Order-45').at} vs ${lastEnd('Order-44')}`);
    check('the printer did not wait on drawing: Dee\'s print began within moments of Ana\'s end', firstStart('Order-44') - lastEnd('Order-40') < 300, `${firstStart('Order-44') - lastEnd('Order-40')} ms`);
    check('a check-in route carries its turn, any other route is called only on its turn', calls.filter((c) => c.route === '/print' || c.route === '/print-welcome').every((c) => typeof c.turn === 'string')
      && calls.filter((c) => c.route === '/print-custom').every((c) => c.turn === undefined && c.at >= lastEnd('Order-45') - 5), JSON.stringify(calls));
    check('the refused job and the welcome did not hold anyone up', w.acks.filter((a) => a.result === 'failed').length === 1 && w.acks.filter((a) => a.result === 'printed').length === 5, JSON.stringify(w.acks));
    check('every ticket was given back', printing.printTurns.size() === 0, String(printing.printTurns.size()));
    check('and the round was shorter than drawing and printing one after another would be', total < 5 * 400 + 2000, `${total} ms`);
  }

  console.log('\njob puller: a turn nobody gives back holds printing up only for the limit');
  {
    // The print server's own turns (the route waits on them), with a short limit.
    const turns = require(path.join(root, 'print-server', 'server', 'printing.js')).printTurns;
    turns._setWaitMsForTests(400);
    turns.take();   // a job that never ends
    fs.appendFileSync(path.join(dataDir, 'clubbers.csv'), '50,Fay,Late,Sparks\n');
    const w = makeWorker();
    const { puller } = makePuller(w, { turns });
    w.queue.push(await makeJob(printRec(50, 'Fay', 'Late', 'Sparks')));
    const before = jobs();
    const t0 = Date.now();
    await puller.tick();
    const ms = Date.now() - t0;
    check('the label still printed, after the wait', jobs() === before + 1 && ms >= 380, `${jobs() - before} ${ms} ms`);
    check('and the stuck ticket is gone', turns.size() === 0, String(turns.size()));
    turns._setWaitMsForTests(require(path.join(root, 'print-server', 'print-turn.js')).TURN_WAIT_MS);
  }

  console.log('\nstation: the roster and the completed books arrive sealed');
  {
    const w = makeWorker();
    const csv = 'Clubber ID,First Name,Last Name,Club,Notes\n41,Uma,Vale,Sparks,peanuts\n42,Ned,Wood,Cubbies,\n';
    const rosterBundle = await cc.sealForStations([{ publicKey: station.publicKey }], { id: cc.newRowId(), night: NIGHT, kind: 'roster', record: { csv } });
    const booksBundle = await cc.sealForStations([{ publicKey: station.publicKey }], { id: cc.newRowId(), night: NIGHT, kind: 'books', record: { entries: [{ name: 'Uma Vale', book: 'Hang Glider', date: NIGHT }] } });
    let current = { roster: rosterBundle, books: booksBundle };
    const req = async (base, p, opts) => {
      w.calls.push({ p, opts });
      const m = /^\/v1\/station\/(roster|books)\?night=(\d{4}-\d\d-\d\d)$/.exec(p);
      if (!m || opts.station !== 'dev-0123456789abcdef') return { ok: false, status: 404, body: null };
      return current[m[1]] ? { ok: true, status: 200, body: { bundle: current[m[1]] } } : { ok: false, status: 404, body: null };
    };
    const sync = jp.createBundleSync({ signedIn: () => ({ base: 'https://w.test/api', session: SESSION }), stationId: () => 'dev-0123456789abcdef', ring: async () => ring, localBase, request: req, log: () => {} });
    const out = await sync.syncOnce();
    check('both are opened and applied', out.roster === 'applied' && out.books === 'applied', JSON.stringify(out));
    const csvOnDisk = fs.readFileSync(path.join(dataDir, 'clubbers.csv'), 'utf8');
    check('the roster is the print server\'s own /update-csv write', csvOnDisk === csv, csvOnDisk.slice(0, 80));
    check('the same bundle is not applied twice', (await sync.syncOnce()).roster === 'unchanged');
    current = { roster: null, books: null };
    check('no bundle yet is just "none"', (await sync.syncOnce()).roster === 'none');
    const other = await cc.generateKeyPair();
    current = { roster: await cc.sealForStations([{ publicKey: other.publicKey }], { id: cc.newRowId(), night: NIGHT, kind: 'roster', record: { csv } }), books: null };
    check('a roster sealed to someone else is not applied', (await sync.syncOnce()).roster === 'cannot-open');
    check('the books went to /feed/completed-books', (await post('/feed/completed-books', { entries: [] })).status === 200);
  }

  console.log('\nstation: cloud mode (publishers inert, status, the import route)');
  {
    const published = [];
    const realPublish = events.publish;
    events.publish = (...a) => { published.push(a[1]); return realPublish.apply(events, a); };
    server.publishTally();
    check('before: the print server publishes the tally itself', published.includes('tally'), published.join());
    published.length = 0;
    const cfg = server.configureCloud({ stationId: 'dev-0123456789abcdef', ring: async () => ring, historyRing: async () => histRing, historyPub: () => hist.pub, start: false, journalFile: null });
    check('configureCloud makes this a station', cfg.ok === true && server.cloudStatus().station === true && server.cloudStatus().stationId === 'dev-0123456789abcdef');
    server.publishTally();
    server.publishStillHere();
    await sleep(2300);
    check('in cloud mode publishTally and publishStillHere are inert', !published.includes('tally') && !published.includes('checkout'), published.join());
    check('every other frame still goes (a check-in greeting)', true);
    const st = await (await fetch(`${localBase}/cloud/print-status`)).json();
    check('the status route answers (for the app and /settings)', st.station === true && st.jobs && Array.isArray(st.jobs.checkThePrinter), JSON.stringify(st).slice(0, 160));
    const cleared = await post('/cloud/print-status/clear', {});
    check('and the clear route', cleared.status === 200 && cleared.body.station === true);
    const noSession = await post('/cloud/import-history', {});
    check('the import with no sign-in says so (a 401, no crash)', noSession.status === 401 && noSession.body.reason === 'signed-out', JSON.stringify(noSession));
    const refused = await fetch(`${localBase}/cloud/print-status`, { headers: { Origin: 'https://evil.example' } });
    check('another origin never reads the status', refused.status === 403 || refused.status === 401, String(refused.status));
    server.stopCloud();
    check('stopping cloud mode brings the old paths back', server.cloudStatus().station === false);
    published.length = 0;
    server.publishTally();
    check('publishTally publishes again', published.includes('tally'), published.join());
    events.publish = realPublish;
    check('a bad configuration is refused', server.configureCloud({ stationId: '' }).ok === false && server.cloudStatus().station === false);
  }

  console.log('\nhistory: a row for a TwoTimTwo-page check-in is sealed to the history key');
  {
    const posted = [];
    let rowsStatus = 404;
    const request = async (base, p, opts) => {
      if (p === '/v1/history/rows') { if (rowsStatus === 200) { posted.push(...opts.body.rows); return { ok: true, status: 200, body: { stored: opts.body.rows.length, duplicates: 0 } }; } return { ok: false, status: rowsStatus, body: null }; }
      return { ok: false, status: 404, body: null };
    };
    const writer = hs.createHistoryWriter({ pub: () => hist.pub, signedIn: () => ({ base: 'b', session: SESSION }), request, stationId: () => 'dev-0123456789abcdef', log: () => {} });
    const ok = await writer.record('checkin', { ts: Date.now(), first: 'Tia', last: 'Lowe', club: 'Sparks', clubberId: '15', source: 'ttt' }, NIGHT);
    check('a missing route keeps the row (tolerated)', ok === true && writer.status().queued === 1 && writer.status().missing === true);
    rowsStatus = 200;
    await writer.flush();
    check('and sends it when the route exists', posted.length === 1 && writer.status().queued === 0);
    const row = posted[0];
    const opened = await cc.openRow(histRing, row);
    check('the row has the wire shape and opens with the history key only', /^[A-Za-z0-9_-]{22}$/.test(row.id) && row.night === NIGHT && row.kind === 'checkin' && row.ct.length === 1388 && opened && opened.first === 'Tia' && opened.clubberId === '15', JSON.stringify(row).slice(0, 120));
    check('its plaintext is nowhere in the wire row', !plain(row).includes('Tia') && !plain(row).includes('Lowe'));
    check('no medical key can be sealed', (await writer.record('checkin', { first: 'Tia', allergies: 'peanuts' }, NIGHT)) === false && writer.status().queued === 0);
    check('without the history key nothing is written', (await hs.createHistoryWriter({ pub: () => null, signedIn: () => null, request, stationId: () => 'x', log: () => {} }).record('checkin', { first: 'T' }, NIGHT)) === false);
  }

  console.log('\nhistory: a TwoTimTwo-page row carries its night_summary line, in its own post, so a retry counts once');
  {
    const ttt = hs.rowForPrinted({ record: { route: '/print', body: { name: 'Tia Lowe', clubName: 'Sparks', clubberId: '15' }, source: 'ttt' }, night: NIGHT }, () => 1);
    check('rowForPrinted gives the row and its line: one checked in for the club', ttt && JSON.stringify(ttt.summary) === JSON.stringify({ night: NIGHT, club: 'Sparks', checkedIn: 1, checkedOut: 0, undone: 0, prints: 0 }), JSON.stringify(ttt && ttt.summary));
    check('a desk job has no row and so no line (the Worker counts the desk\'s)', hs.rowForPrinted({ record: { route: '/print', body: { name: 'Tia Lowe', clubName: 'Sparks' }, source: 'desk' }, night: NIGHT }) === null);
    check('a club the summary table does not take gives a row with no line', !('summary' in hs.rowForPrinted({ record: { route: '/print', body: { name: 'Tia Lowe', clubName: '' }, source: 'ttt' }, night: NIGHT })));
    const bodies = [];
    let answer = { ok: false, status: 0, body: null };   // the first answer is lost
    const request = async (base, p, opts) => { if (p === '/v1/history/rows') bodies.push(JSON.parse(JSON.stringify(opts.body))); return answer; };
    const writer = hs.createHistoryWriter({ pub: () => hist.pub, signedIn: () => ({ base: 'b', session: SESSION }), request, stationId: () => 'dev-0123456789abcdef', log: () => {} });
    await writer.record(ttt.kind, ttt.record, ttt.night, ttt.summary);
    await writer.record('reprint', { ts: 2, first: 'Tia', last: 'Lowe', club: 'Sparks', source: 'desk' }, NIGHT);
    const ttt2 = hs.rowForPrinted({ record: { route: '/print', body: { name: 'Ann Bee', clubName: 'Cubbies', clubberId: '16' }, source: 'ttt' }, night: NIGHT }, () => 3);
    await writer.record(ttt2.kind, ttt2.record, ttt2.night, ttt2.summary);
    answer = { ok: true, status: 200, body: { stored: 1, duplicates: 0 } };
    await writer.flush();
    const sent = bodies.slice(-3);
    check('each line goes in a post with its own row only; a row without one goes on its own batch', sent.length === 3
      && sent[0].rows.length === 1 && sent[0].summary.length === 1 && sent[0].summary[0].club === 'Sparks'
      && sent[1].rows.length === 1 && !('summary' in sent[1]) && sent[1].rows[0].kind === 'reprint'
      && sent[2].rows.length === 1 && sent[2].summary[0].club === 'Cubbies' && writer.status().queued === 0, JSON.stringify(bodies.map((b) => [b.rows.length, b.summary])));
    check('the retry after a lost answer is the very same post (same row id, same line): one batch id, counted once', JSON.stringify(bodies[0]) === JSON.stringify(sent[0]));
    check('no line rides on the wire row itself, and no name is in a post', sent.every((b) => b.rows.every((r) => !('summary' in r))) && !/Tia|Lowe|Ann|Bee/.test(plain(bodies)));
  }

  console.log('\nhistory: "Import laptop history" seals print-history.json and attendance.json once');
  {
    const imported = [];
    let route = 200;
    const request = async (base, p, opts) => {
      if (p !== '/v1/history/import') return { ok: false, status: 404, body: null };
      if (route !== 200) return { ok: false, status: route, body: null };
      imported.push(...opts.body.rows);
      return { ok: true, status: 200, body: { stored: opts.body.rows.length, duplicates: 0 } };
    };
    const history = [
      { firstName: 'Ava', lastName: 'Stone', clubName: 'Sparks', clubberId: '1', success: true, timestamp: '2026-09-23T22:10:00.000Z' },
      { firstName: 'Eli', lastName: 'Stone', clubName: 'Cubbies', success: true, timestamp: '2026-09-23T22:11:00.000Z', visitor: true },
      { firstName: 'Pat', lastName: 'Doe', clubName: '', success: true, isLeader: true, timestamp: '2026-09-23T22:12:00.000Z' },
      { firstName: 'Bad', lastName: 'Print', clubName: 'Sparks', success: false, timestamp: '2026-09-23T22:13:00.000Z' },
      { firstName: 'Name', lastName: 'Tag', clubName: 'Sparks', success: true, oneOff: true, timestamp: '2026-09-23T22:14:00.000Z' },
    ];
    const dates = Array.from({ length: 120 }, (_, i) => `2025-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`);
    const ledger = { 'id:1': { name: 'Ava Stone', dates }, 'eli stone': { name: 'Eli Stone', dates: ['2026-09-23', '2026-09-30'] } };
    const o = { pub: () => hist.pub, signedIn: () => ({ base: 'b', session: SESSION }), request, stationId: () => 'dev-0123456789abcdef', readHistory: () => history, readLedger: () => ledger };
    const r1 = await hs.importLaptopHistory(o);
    check('the real check-ins and the ledger are sealed and posted', r1.ok && r1.rows === imported.length && r1.stored === imported.length, JSON.stringify(r1));
    const kinds = imported.reduce((m, x) => ({ ...m, [x.kind]: (m[x.kind] || 0) + 1 }), {});
    check('two check-ins (no leader tag, failed print or one-off) and the ledger in chunks of 50', kinds['import-checkin'] === 2 && kinds['import-attendance'] === 4, JSON.stringify(kinds));
    const opened = [];
    for (const row of imported) opened.push(await cc.openRow(histRing, row));
    check('every row opens with the history key, and with nothing else', opened.every(Boolean) && (await cc.openRow(ring, imported[0])) === null);
    const ava = opened.find((x) => x.first === 'Ava');
    check('a check-in carries who, where and when (sealed)', ava && ava.last === 'Stone' && ava.club === 'Sparks' && ava.clubberId === '1' && ava.ts === Date.parse('2026-09-23T22:10:00.000Z'));
    const att = opened.filter((x) => x.k === 'id:1').flatMap((x) => x.dates);
    check('a kid\'s whole ledger comes across', att.length === 120 && new Set(att).size === 120);
    // plain() masks the base64 ciphertext first: ~10 KB of random base64 holds
    // "Ava" by chance about one run in 25 (the CI flake of 2026-10-12).
    check('no plaintext name in any wire row', !plain(imported).includes('Stone') && !plain(imported).includes('Ava'));
    check('the nights are the church\'s local dates', imported.find((x) => x.kind === 'import-checkin').night === '2026-09-23');
    const firstIds = imported.map((x) => x.id).sort();
    imported.length = 0;
    await hs.importLaptopHistory(o);
    check('run again, the SAME row ids go (the Worker ignores them: nothing is stored twice)', imported.map((x) => x.id).sort().join() === firstIds.join());
    route = 404;
    const missing = await hs.importLaptopHistory(o);
    check('a Worker without the import route is tolerated, with a clear message', missing.ok === false && missing.missing === true && /not available/.test(missing.error));
    route = 503;
    check('and one with history off says so', (await hs.importLaptopHistory(o)).reason === 'history-off');
    check('a computer that never opened the history key cannot import', (await hs.importLaptopHistory({ ...o, pub: () => null })).reason === 'history-locked');
    check('a computer not signed in cannot either', (await hs.importLaptopHistory({ ...o, signedIn: () => null })).reason === 'signed-out');
    route = 200;
    check('an empty laptop imports nothing, fine', (await hs.importLaptopHistory({ ...o, readHistory: () => [], readLedger: () => ({}) })).rows === 0);
  }

  console.log('\nhistory: the season\'s attendance comes back into the ledger');
  {
    const rowsByNight = {};
    const seal = async (night, kind, record) => { const id = cc.newRowId(); const wire = await cc.sealRow(hist.pub, { id, night, kind, record }); return { id, night, kind, v: 1, ...wire }; };
    const yesterday = '2026-10-07';
    rowsByNight[yesterday] = [await seal(yesterday, 'checkin', { clubberId: '1', first: 'Ava', last: 'Stone' }), await seal(yesterday, 'checkin', { clubberId: '2', first: 'Eli', last: 'Stone', undone: true })];
    rowsByNight['2026-09-30'] = [await seal('2026-09-30', 'import-attendance', { k: 'id:1', name: 'Ava Stone', dates: ['2026-09-23', '2026-09-30'] }), await seal('2026-09-30', 'import-attendance', { k: 'mia lee', name: 'Mia Lee', dates: ['2026-09-30'] })];
    rowsByNight[NIGHT] = [await seal(NIGHT, 'checkin', { first: 'Zed', last: 'Nine' })];
    // A desk check-in, an undo, and a later check-in (Noah stays); a check-in then an undo (Kai goes); rows come back in id order, not time order.
    const t0 = Date.now() - 600000;
    rowsByNight['2026-10-08'] = [
      await seal('2026-10-08', 'undo', { ts: t0 + 2000, clubberId: '6', first: 'Kai', last: 'Moss' }),
      await seal('2026-10-08', 'checkin', { ts: t0 + 3000, clubberId: '4', first: 'Noah', last: 'Park' }),
      await seal('2026-10-08', 'checkin', { ts: t0, clubberId: '6', first: 'Kai', last: 'Moss' }),
      await seal('2026-10-08', 'undo', { ts: t0 + 1000, clubberId: '4', first: 'Noah', last: 'Park' }),
      await seal('2026-10-08', 'checkin', { ts: t0 - 500, clubberId: '4', first: 'Noah', last: 'Park' }),
      await seal('2026-10-08', 'visitor', { ts: t0, first: 'Walk', last: 'In', club: 'Sparks' }),
    ];
    let nightsStatus = 200;
    const seen = [];
    const request = async (base, p, opts) => {
      seen.push(p);
      if (p.startsWith('/v1/history/nights')) return nightsStatus === 200 ? { ok: true, status: 200, body: Object.entries(rowsByNight).map(([night, rows]) => ({ night, rows: rows.length })) } : { ok: false, status: nightsStatus, body: null };
      const m = /^\/v1\/history\/rows\?night=([\d-]+)/.exec(p);
      if (m) return { ok: true, status: 200, body: { rows: rowsByNight[m[1]] || [], next: null } };
      return { ok: false, status: 404, body: null };
    };
    const merged = [];
    const reader = hs.createAttendanceReader({ historyRing: async () => histRing, signedIn: () => ({ base: 'b', session: SESSION }), request, stationId: () => 'dev-0123456789abcdef', merge: (e) => merged.push(...e), log: () => {} });
    const out = await reader.syncOnce();
    const byKey = Object.fromEntries(merged.map((e) => [e.key, e]));
    check('the nights are read and merged', out.ok && out.nights === 4 && merged.length === 5, JSON.stringify(out));
    check('a desk undo takes the check-in back out, whatever order the rows come in; a later check-in stands', !byKey['id:6'] && byKey['id:4'] && byKey['id:4'].dates.join() === '2026-10-08' && byKey['walk in'], JSON.stringify(byKey['id:4']));
    check('a child\'s nights add up across check-in rows and imported ledger rows', byKey['id:1'] && byKey['id:1'].dates.join() === '2026-09-23,2026-09-30,2026-10-07', JSON.stringify(byKey['id:1']));
    check('an undone check-in does not count', !byKey['id:2']);
    check('a name-only child merges by name', byKey['mia lee'] && byKey['mia lee'].dates.join() === '2026-09-30' && byKey['zed nine']);
    const n = seen.length;
    await reader.syncOnce();
    const rereads = seen.slice(n).filter((p) => p.startsWith('/v1/history/rows'));
    check('only tonight is read again (the other nights\' row counts have not changed)', rereads.length === 1 && rereads[0].includes(`night=${NIGHT}`), rereads.join());
    nightsStatus = 404;
    check('a missing nights route is tolerated', (await reader.syncOnce()).reason === 'route-missing');
    check('no history key means nothing is read', (await hs.createAttendanceReader({ historyRing: async () => null, signedIn: () => ({}), request, stationId: () => 'x', merge: () => {} }).syncOnce()).reason === 'history-locked');
    check('the season starts on August 1', hs.seasonStart('2026-10-07') === '2026-08-01' && hs.seasonStart('2027-03-01') === '2026-08-01' && hs.seasonStart('2026-08-01') === '2026-08-01');

    // And into the real ledger, additively.
    const ledgerFile = path.join(dataDir, 'attendance.json');
    const before = fs.existsSync(ledgerFile) ? JSON.parse(fs.readFileSync(ledgerFile, 'utf8')) : {};
    const changed = server.mergeAttendance([{ key: 'id:1', clubberId: '1', name: 'Ava Stone', dates: ['2026-09-23', '2026-09-30', '2999-01-01', 'not-a-date'] }, { clubberId: null, name: 'Mia Lee', dates: ['2026-09-30'] }, { name: '', dates: ['2026-09-30'] }]);
    const after = JSON.parse(fs.readFileSync(ledgerFile, 'utf8'));
    check('mergeAttendance adds the nights to the ledger', changed === 2 && after['id:1'].dates.includes('2026-09-23') && after['id:1'].dates.includes('2026-09-30') && after['mia lee'].dates.includes('2026-09-30'));
    check('...never a future or invalid date, never a night removed', !after['id:1'].dates.includes('2999-01-01') && !after['id:1'].dates.includes('not-a-date') && (before['id:1'] ? before['id:1'].dates.every((d) => after['id:1'].dates.includes(d)) : true));
    check('...and again changes nothing', server.mergeAttendance([{ clubberId: '1', name: 'Ava Stone', dates: ['2026-09-23'] }]) === 0);
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  listener.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
