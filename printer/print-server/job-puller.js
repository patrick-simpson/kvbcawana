// The print role's half of online check-in (ROADMAP.md#online-check-in, P2):
// this computer, a registered STATION, takes ALL its print jobs from the sync
// Worker instead of the Chrome extension or the phone relay's job route. The
// Worker's side is worker/src/routes.md section 6 (the one truth); the
// loop was modelled on the retired phone-relay.js.
//
//   next       GET  /v1/print/next?max=1   -> {jobs: [{jobId, kind, night, gen, bundle, leaseUntil, attempt}], leaseMs,
//                                              church?: {rev, switchesRev}}   (handed to onChurch, never awaited)
//   done       POST /v1/print/done {jobId, result: printed | already-spooled}
//   failed     POST /v1/print/failed {jobId, error?}   (frees the job for another lease)
//   heartbeat  POST /v1/print/heartbeat {printer: {state, detail?}, jobId?, version?, churchRev?}   every 30 s, and
//              every HEARTBEAT_MS while a job prints: with a jobId it EXTENDS the
//              90 s lease (a long print keeps it); {ok: false, reason} says stop
//
// A job's `bundle` is sealed to the stations' keys (cloud-crypto openAsStation);
// its record is {route, body, clubberId?, gen?, source?}: the route is one of
// JOB_PULL_ROUTES (the print routes this computer already has), the body is
// that route's own JSON. A check-in job's `jobId` is its bundle's id; a reprint's
// is `reprint:<uuid>` and its bundle keeps its own 22-character id. The Worker
// seals a TwoTimTwo-page check-in itself with source 'ttt'. `gen` comes from the
// LEASE (the Worker's own claim generation, plaintext); a record's own gen is
// only the fallback.
// The route runs on THIS print server, from loopback, so every existing rule
// (dedup, enrichment, history, attendance, the label itself) applies unchanged.
//
// AT MOST ONCE (owner). A label that came out twice is worse than one that did
// not come out. Every jobId is journalled locally (print-journal.json) as
// `spooling` BEFORE the route is called and `printed` once it answers:
//   * a job the journal already holds is never printed again: it is acked
//     (`printed` when the journal says it came out, `already-spooled` when it
//     was mid-print or its outcome is unknown) and, for the unknown ones, the
//     status raises CHECK THE PRINTER until someone clears it;
//   * a second jobId for the same night:child:generation is the same tag: not
//     printed either (and printedTonightFor() in server.js still backstops it);
//   * a print that gets NO answer (the server died, the request timed out) is
//     `unknown`: acked already-spooled at once, never retried; so is an answer
//     saying `outcomeUnknown` (the printer itself never answered: print-helper.js);
//   * only a DEFINITE refusal (an HTTP error answer from the route) frees the
//     job for another lease (`failed`).
// The ack comes AFTER the print returns; an ack that did not get through is
// retried every round (the journal remembers it), and a Worker that no longer
// has the job (404 / 409 / 410: an undo dropped it) ends it quietly.
//
// DRAW AHEAD (owner 2026-10-15: "during peak times printouts can go fast"). With
// the print turn (`turns`, print-turn.js) the jobs of a lease run DRAW_AHEAD at a
// time: while one job's label prints, the next job's route is already drawing its
// label. The paper still comes out in lease order: every job takes a ticket in
// lease order; a check-in route (/print) carries it in its body as `printTurn` and
// waits for its turn right before its first label (and lets go after its last:
// the connect card, drop-off and BARF tags stay right after their name tag); any
// other route is not even called until its turn. The ticket is released when the
// job ends, whatever became of it (a duplicate, a refusal, no answer), and a turn
// never waited for longer than print-turn.js's limit. Everything above holds per
// job: journalled before its route is called, acked after its route answers, its
// own heartbeat extending its own lease.
'use strict';

const fs = require('fs');
const path = require('path');
const cc = require('./cloud-crypto');
const { writeFileAtomicSync } = require('./atomic-file');
const { logError } = require('./server/log-safe');

// Every print route a job may run: check-in tags, a reprint, BARF bags and tags, custom
// and one-off labels, leader tags, award slips. Nothing that changes settings.
const JOB_PULL_ROUTES = Object.freeze([
  ['POST', /^\/print$/],
  ['POST', /^\/reprint$/],
  ['POST', /^\/print-barf-bags$/],
  ['POST', /^\/print-barf-tag$/],   // 9.3.1: a late BARF friend's tag (routes.md 5.1)
  ['POST', /^\/print-custom$/],
  ['POST', /^\/print-oneoff$/],
  ['POST', /^\/print-leader$/],
  ['POST', /^\/print-award$/],
  ['POST', /^\/print-welcome$/],   // 9.4.8: the youth page's check-in, the TV's welcome without a label
]);
/** A child's check-in job: the label, or (youth page) the welcome alone. */
const CHECKIN_ROUTES = new Set(['/print', '/print-welcome']);

const jobPullAllowed = (method, p) => typeof method === 'string' && typeof p === 'string'
  && JOB_PULL_ROUTES.some(([m, re]) => m === method && re.test(p));

const JOB_ID_RE = /^(?:[A-Za-z0-9_-]{22}|reprint:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const IDLE_MS = 5 * 1000;
/** Labels asked for in one lease (9.5.0, owner 2026-10-15: a big family prints at once; the Worker's LEASE_MAX). */
const LEASE_BATCH = 10;
// A leased job that waited this long before its print could start (behind the
// rest of its batch) asks the Worker first whether the lease is still this
// station's. The Worker's lease is 90 s and only a job being printed renewed
// it, so a slow batch could let a later job's lease lapse, a SECOND station
// lease it, and both print the label (11.1.1, 2026-11-10). Half the lease.
const LEASE_CHECK_MS = 45 * 1000;
const BUSY_MS = 1000;
const SIGNED_OUT_MS = 60 * 1000;
const ROUTE_MISSING_MS = 60 * 1000;
const FAIL_PAUSE_MS = 10 * 1000;
/** Failure codes of a job that can never print, on any station: the Worker marks it dead at once. */
// How long a refused stale night stays in the heartbeat, and the fixed sentence (never a name).
const STALE_NIGHT_SHOWN_MS = 10 * 60 * 1000;
const STALE_NIGHT_DETAIL = "Labels refused: this laptop's date or time looks wrong";
const MALFORMED = new Set(['no-payload', 'bundle-id-mismatch', 'route-not-allowed', 'stale-night']);
const HELLO_MS = 30 * 1000;
/** How long after the start the beat may leave the printer out: the first look at it, and the one a minute later. */
const FIRST_LOOK_MS = 90 * 1000;
const HEARTBEAT_MS = 20 * 1000;
const LOCAL_TIMEOUT_MS = 60 * 1000;
const JOURNAL_KEEP_MS = 4 * 24 * 60 * 60 * 1000;
const ACK_TRIES_MAX = 30;
const BUNDLE_MS = 60 * 1000;
// Quiet hours (2026-11-03): outside the club-night window, while the wake-up
// socket is open (station-wake.js), the station asks far less often. Every 5 s
// around the clock was most of the Cloudflare account's free daily requests.
// A label still comes at once (the ring). Every 5 minutes (owner 2026-11-03: "Print
// laptop: every 5 min"): on a test day outside the club evening /checkin may say the
// station has not been seen (its 2-minute line); labels still print (accepted).
const QUIET_IDLE_MS = 5 * 60 * 1000;
const QUIET_HELLO_MS = 5 * 60 * 1000;
const QUIET_BUNDLE_MS = 10 * 60 * 1000;
/** Jobs of one lease running at once with the print turn: one printing, the next one drawing. */
const DRAW_AHEAD = 2;
/** How long a check-in route that waits for its turn may take: its own time plus the wait. */
const TURN_WAIT_MS = require('./print-turn').TURN_WAIT_MS;

/** The Worker keeps an error as a short code (a-z, 0-9, hyphen, 32 at most), else just 'failed'. */
const shortCode = (e) => String(e).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'failed';

// ── the journal ─────────────────────────────────────────────────────────────

/**
 * print-journal.json: { v, jobs: { [jobId]: entry }, keys: { [night:child:gen]: jobId } }.
 * Written synchronously (tmp + rename) on every change: the `spooling` line
 * must be on disk before the printer is touched.
 * @param {string|null} file null keeps it in memory (tests)
 * @param {() => number} [now]
 */
function createJournal(file, now = Date.now) {
  /** @type {{ v: number, jobs: Record<string, any>, keys: Record<string, string> }} */
  let data = { v: 1, jobs: {}, keys: {} };
  if (file) {
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (raw && raw.jobs && typeof raw.jobs === 'object') data = { v: 1, jobs: raw.jobs, keys: raw.keys && typeof raw.keys === 'object' ? raw.keys : {} };
    } catch { /* none yet, or damaged: start empty (a damaged journal cannot be trusted either way) */ }
  }
  // A job that was `spooling` when this process stopped may or may not have
  // come out: it is unknown now, whatever the old process meant to do next.
  for (const e of Object.values(data.jobs)) if (e && e.state === 'spooling') e.state = 'unknown';
  prune();

  function prune() {
    const cutoff = now() - JOURNAL_KEEP_MS;
    for (const [id, e] of Object.entries(data.jobs)) {
      if (!e || typeof e.at !== 'number' || e.at < cutoff) delete data.jobs[id];
    }
    for (const [k, id] of Object.entries(data.keys)) if (!data.jobs[id]) delete data.keys[k];
  }

  function save() {
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // Tmp + flush + rename, tried again when Windows holds the file (EPERM/EBUSY).
    writeFileAtomicSync(file, JSON.stringify(data));
  }

  return {
    get: (id) => data.jobs[id] || null,
    byKey: (key) => (data.keys[key] ? { jobId: data.keys[key], entry: data.jobs[data.keys[key]] || null } : null),
    /** Before the printer is touched. */
    begin(id, entry) {
      data.jobs[id] = { state: 'spooling', at: now(), acked: false, ackTries: 0, ...entry };
      if (entry && entry.key) data.keys[entry.key] = id;
      save();
    },
    set(id, patch) {
      const e = data.jobs[id];
      if (!e) return;
      Object.assign(e, patch);
      save();
    },
    /** A definite failure: nothing was spooled, so the job (and its key) may run again. */
    remove(id) {
      const e = data.jobs[id];
      if (e && e.key && data.keys[e.key] === id) delete data.keys[e.key];
      delete data.jobs[id];
      save();
    },
    /** Entries whose ack has not got through. */
    unacked: () => Object.entries(data.jobs).filter(([, e]) => e && !e.acked && (e.state === 'printed' || e.state === 'unknown')).map(([id, e]) => ({ id, ...e })),
    /** Spooled with an unknown outcome and not yet looked at: CHECK THE PRINTER. */
    unchecked: () => Object.entries(data.jobs).filter(([, e]) => e && e.state === 'unknown' && !e.checked).map(([id]) => id),
    clearChecks() {
      for (const e of Object.values(data.jobs)) if (e && e.state === 'unknown') e.checked = true;
      save();
    },
    /** Someone looked at these from somewhere else: these and no others. How many were still waiting for it. */
    lookedAt(ids) {
      let n = 0;
      for (const id of ids) {
        const e = typeof id === 'string' && Object.hasOwn(data.jobs, id) ? data.jobs[id] : null;
        if (e && e.state === 'unknown' && !e.checked) { e.checked = true; n += 1; }
      }
      if (n) save();
      return n;
    },
    size: () => Object.keys(data.jobs).length,
  };
}

// ── jobs ────────────────────────────────────────────────────────────────────

/**
 * @param {{
 *   signedIn: () => ({ base: string, session: string } | null),
 *   stationId: () => string,
 *   ring: () => Promise<any>,
 *   localBase: string,
 *   request: (base: string, path: string, opts?: any) => Promise<{ ok: boolean, status: number, body: any }>,
 *   journal: ReturnType<typeof createJournal>,
 *   fetchFn?: typeof fetch,
 *   log?: Function,
 *   now?: () => number,
 *   heartbeatMs?: number,
 *   setIntervalFn?: typeof setInterval,
 *   onPrinted?: (info: { jobId: string, record: any, night: string, result: any }) => any,
 *   onChurch?: (rev: number, switchesRev: number) => any,
 *   heartbeatExtras?: () => ({ version?: string, churchRev?: number }),
 *   printerState?: () => ({ state: 'offline'|'paper'|'error', detail?: string } | null),
 *   printerLooked?: () => boolean,
 *   afterLabel?: () => any,
 *   unsureInJournal?: () => any,
 *   turns?: { take: () => string, wait: (token: string) => Promise<any>, release: (token: string) => void },
 * }} o
 */
function createJobPuller(o) {
  const log = o.log || (() => {});
  const now = o.now || Date.now;
  const fetchFn = o.fetchFn || globalThis.fetch;
  const setIntervalFn = o.setIntervalFn || setInterval;
  const heartbeatMs = o.heartbeatMs || HEARTBEAT_MS;
  const leaseCheckMs = Number.isFinite(o.leaseCheckMs) ? o.leaseCheckMs : LEASE_CHECK_MS;
  const journal = o.journal;
  const inFlight = new Set();
  let pausedUntil = 0;
  let lastHelloAt = 0;
  const stats = { lastLeaseAt: 0, lastLabelAt: 0, printed: 0, failed: 0, dropped: 0, duplicates: 0, signedOut: false, routeMissing: false, notLetIn: false, lastError: '' };

  // What the printer itself is saying (Windows' own status, a stuck queue), or null: nothing wrong, or
  // not known, and then the heartbeat says what it always said. The station's cached look at the
  // printer, never a new one, and never a reason to hold a label (the child still gets one).
  // A check-in job refused because its night is not this computer's night (a dead clock battery, a wrong
  // date or time zone) is told to the desk AT ONCE, in the heartbeat, for a while: until now it was one
  // log line and the desk only said the computer was slow. Cleared when a job's night matches again.
  let staleNightAt = 0;
  // For the app's window (electron-app/src/window-facts.js, WIRING 1), times only. The counts above count
  // JOBS, not paper, so they cannot say whether tags come out or whether the service answers.
  let answeredAt = 0;    // when the service last answered the ask for tags
  let silentSince = 0;   // the first ask since then that got no answer at all, 0 when none or when one was answered since
  let refusedSince = 0;  // the first ask since then that was answered with a fault or a refusal, 0 when none (signed out is `signedOut`)
  let failedAt = 0;      // when a tag last failed here with no paper since, 0 when none
  const printerProblem = () => {
    if (staleNightAt && now() - staleNightAt < STALE_NIGHT_SHOWN_MS) return { state: 'error', detail: STALE_NIGHT_DETAIL };
    if (typeof o.printerState !== 'function') return null;
    try {
      const p = o.printerState();
      if (!p || !['offline', 'paper', 'error'].includes(p.state)) return null;
      return typeof p.detail === 'string' && p.detail ? { state: p.state, detail: p.detail.slice(0, 80) } : { state: p.state };
    } catch { return null; }
  };
  // Just started and nobody has looked at the printer yet: "ok" would be a guess, and it would wipe the
  // "offline" the desk knew before the restart.
  const madeAt = now();
  const notLookedYet = () => typeof o.printerLooked === 'function' && now() - madeAt < FIRST_LOOK_MS && !o.printerLooked();
  const busyReport = () => printerProblem() || { state: 'busy', detail: 'printing' };
  let lastHelloSig = '';

  // What every heartbeat adds (routes.md 10.3): this app's version and the church
  // settings rev it has applied, so /settings can tell a station that cannot follow
  // a runtime switch, or one that has not applied the newest church settings.
  // It also carries the time the last label really came out (a time only, never a name: the check-in
  // page's printer line says "Last label 6:14 pm"). Inside the heartbeat that is sent anyway.
  const extras = () => {
    const out = {};
    if (stats.lastLabelAt) out.lastLabelAt = new Date(stats.lastLabelAt).toISOString();
    if (typeof o.heartbeatExtras !== 'function') return out;
    try {
      const x = o.heartbeatExtras() || {};
      if (typeof x.version === 'string' && /^\d{1,4}\.\d{1,5}\.\d{1,6}$/.test(x.version)) out.version = x.version;
      if (Number.isInteger(x.churchRev) && x.churchRev >= 0) out.churchRev = x.churchRev;
      return out;
    } catch { return out; }
  };

  const call = (p, opts = {}) => {
    const s = o.signedIn();
    if (!s) return Promise.resolve({ ok: false, status: 0, body: null });
    return o.request(s.base, p, { ...opts, session: s.session, station: o.stationId() });
  };

  async function ack(jobId, result, error) {
    const failed = result === 'failed';
    const r = failed
      ? await call('/v1/print/failed', { method: 'POST', body: { jobId, ...(error ? { error: shortCode(error) } : {}) } })
      : await call('/v1/print/done', { method: 'POST', body: { jobId, result } });
    if (r.ok) { journal.set(jobId, { acked: true }); return true; }
    if (r.status === 404 || r.status === 409 || r.status === 410) {
      // The Worker no longer has the job (an undo dropped it, or another
      // station finished it): there is nothing to retry.
      journal.set(jobId, { acked: true, dropped: true });
      stats.dropped++;
      log(`[jobs] ${jobId}: the service no longer has it (${r.status}); not retrying the ack`);
      return true;
    }
    return false;
  }

  /** Acks that did not get through, oldest first. A journalled job is never printed again, whatever happens here. */
  async function flushAcks() {
    for (const e of journal.unacked()) {
      const tries = (e.ackTries || 0) + 1;
      if (tries > ACK_TRIES_MAX) { journal.set(e.id, { acked: true, gaveUp: true }); continue; }
      journal.set(e.id, { ackTries: tries });
      await ack(e.id, e.state === 'printed' ? 'printed' : 'already-spooled');
    }
  }

  async function openJob(job) {
    if (!job.bundle) return { ok: false, error: 'no-payload' };
    // A check-in job's id IS its bundle's id; a reprint's bundle keeps its own.
    if (!job.jobId.startsWith('reprint:') && job.bundle.id !== job.jobId) return { ok: false, error: 'bundle-id-mismatch' };
    const ring = await o.ring();
    if (!ring) return { ok: false, error: 'no-station-key' };
    const rec = await cc.openAsStation(ring, job.bundle);
    if (!rec || typeof rec !== 'object') return { ok: false, error: 'cannot-open' };
    // The Worker's own claim generation wins over anything the sealing client wrote.
    const gen = Number.isInteger(job.gen) ? job.gen : rec.gen;
    return { ok: true, record: { ...rec, gen, night: job.bundle.night, source: rec.source || 'desk' } };
  }

  async function localPost(route, body, timeoutMs = LOCAL_TIMEOUT_MS) {
    try {
      const res = await fetchFn(`${o.localBase}${route}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}), signal: AbortSignal.timeout(timeoutMs),
      });
      let parsed = null;
      try { parsed = await res.json(); } catch { /* not JSON */ }
      return { answered: true, status: res.status, body: parsed };
    } catch (e) {
      return { answered: false, error: e && e.message };
    }
  }

  /** `thisComputer`: what failed is the printing or the key here, not the job itself (a reprint nobody has a record of). */
  async function failJob(id, error, thisComputer) {
    stats.failed++;
    stats.lastError = String(error);
    if (error === 'stale-night') {
      staleNightAt = now();
      hello(true).catch(() => {});   // the desk hears it now, not at the next half minute
    }
    // A job no station could ever run (malformed) is not the printer's fault: no pause,
    // so the queue behind it moves on at once (and the Worker calls it dead at once).
    if (!MALFORMED.has(error)) pausedUntil = now() + FAIL_PAUSE_MS;
    if (thisComputer && !MALFORMED.has(error)) failedAt = now();
    await ack(id, 'failed', error);
    return 'failed';
  }

  /** A job this journal already holds: never printed again. */
  async function priorJob(id, prior) {
    stats.duplicates++;
    if (prior.state === 'printed') {
      await ack(id, 'printed');
      return 'already-printed';
    }
    if (prior.state === 'spooling') journal.set(id, { state: 'unknown' });
    log(`[jobs] ${id} was already sent to the printer: not printing it again (check the printer)`);
    await ack(id, 'already-spooled');
    return 'already-spooled';
  }

  async function handleOne(job, turn, leasedAt, at) {
    const id = job.jobId;
    const prior = journal.get(id);
    if (prior) return priorJob(id, prior);
    if (job.undone === true || job.dropped === true) {
      stats.dropped++;
      await ack(id, 'failed', 'undone');
      return 'dropped';
    }
    at.trying = true;
    const opened = await openJob(job);
    at.trying = false;
    if (!opened.ok) return failJob(id, opened.error, true);
    const rec = opened.record;
    if (!rec.body || typeof rec.body !== 'object' || Array.isArray(rec.body) || !jobPullAllowed('POST', rec.route)) {
      return failJob(id, 'route-not-allowed');
    }
    // `regen` is the puller's own mark (below, from the lease's generation), never a sealed
    // job's: the page and the Worker never send it, so one in a body is dropped, or a first
    // check-in could skip the print server's duplicate rules.
    delete rec.body.regen;
    const night = typeof rec.night === 'string' ? rec.night : cc.churchNight(now());
    if (CHECKIN_ROUTES.has(rec.route) && night !== cc.churchNight(now())) return failJob(id, 'stale-night');
    if (CHECKIN_ROUTES.has(rec.route)) staleNightAt = 0;
    // Every /print this station pulls is a cloud check-in (the print server's own
    // duplicate rule), and a second generation (an undo, then a new check-in)
    // is a NEW tag: the Worker's gen and the journal below are what stop a
    // second label of one generation, so the server's own rule steps aside.
    if (CHECKIN_ROUTES.has(rec.route)) {
      // `cloudJob` names this job to the print route, so the greeting it makes goes to the
      // Worker with the job (the one greeting per check-in the single publisher lets through).
      rec.body = { ...rec.body, cloud: true, cloudJob: id };
      if (Number.isInteger(rec.gen) && rec.gen > 1) rec.body.regen = true;
    }

    // The backstop: the same child, the same night, the same generation (an
    // undo and a new check-in is the next one) is one tag, whatever the jobId.
    const childId = rec.clubberId != null ? rec.clubberId : rec.body.clubberId;
    const key = CHECKIN_ROUTES.has(rec.route) && childId != null && String(childId).trim()
      ? `${night}:${String(childId).trim()}:${Number.isInteger(rec.gen) ? rec.gen : 0}` : '';
    if (key) {
      const same = journal.byKey(key);
      if (same && same.jobId !== id && same.entry) {
        stats.duplicates++;
        journal.begin(id, { state: same.entry.state === 'printed' ? 'printed' : 'unknown', route: rec.route, night, dupOf: same.jobId });
        log(`[jobs] ${id}: this child already has a tag tonight (job ${same.jobId}); not printing a second`);
        await ack(id, same.entry.state === 'printed' ? 'printed' : 'already-spooled');
        return 'duplicate-key';
      }
    }

    // The print turn: a check-in route waits for it itself (after drawing its label);
    // any other route is called only once it is this job's turn. A turn the sealed
    // record names is never trusted: the token is this puller's own, or none.
    delete rec.body.printTurn;
    // What a job may NOT carry (security audit 2026-11-29; anyone with the church passphrase can
    // seal a job). A printer named as a network path (\\host\queue) would make Windows connect
    // to that host and hand it this computer's login: a station prints to its own printers. A
    // club picture is never part of a job (the Worker sends none; the clubs print the kit's
    // marks), and a crafted one could use up the app's memory.
    for (const k of ['printerName', 'backupPrinterName']) {
      if (typeof rec.body[k] === 'string' && /^\s*[\\/]{2}/.test(rec.body[k])) delete rec.body[k];
    }
    delete rec.body.clubImageData;
    const turnInRoute = !!turn && CHECKIN_ROUTES.has(rec.route);
    if (turnInRoute) rec.body.printTurn = turn;
    else if (turn) await o.turns.wait(turn);

    // Still this station's? Asked only for a job that waited a long time in its
    // batch (LEASE_CHECK_MS). The Worker's answer is the truth: ok renews the
    // lease; anything else (another station has it, it is done, it was undone)
    // means it is NOT printed here, and nothing is journalled or acked: it is no
    // longer this station's job. No answer at all (the internet is down) prints:
    // nobody else can lease it either, and a label is never held for the network.
    if (leasedAt != null && now() - leasedAt >= leaseCheckMs) {
      let still = null;
      try { still = await call('/v1/print/heartbeat', { method: 'POST', body: { printer: busyReport(), jobId: id, ...extras() } }); } catch { still = null; }
      if (still && still.body && still.body.ok === false) {
        stats.dropped++;
        log(`[jobs] ${id}: waited too long in its batch and the lease is no longer ours (${still.body.reason}); not printing it here`);
        return 'lease-lost';
      }
    }

    at.trying = true;
    journal.begin(id, { route: rec.route, night, key });   // on disk BEFORE the printer is touched
    at.trying = false;
    const beat = setIntervalFn(() => {
      // Extends the lease (90 s) while the printer works; {ok: false} cannot stop a print already sent.
      call('/v1/print/heartbeat', { method: 'POST', body: { printer: busyReport(), jobId: id, ...extras() } })
        .then((r) => { if (r && r.body && r.body.ok === false) log(`[jobs] ${id}: the lease is gone (${r.body.reason}); the print carries on`); })
        .catch(() => {});
    }, heartbeatMs);
    if (beat && beat.unref) beat.unref();
    let res;
    try { res = await localPost(rec.route, rec.body, turnInRoute ? LOCAL_TIMEOUT_MS + TURN_WAIT_MS : LOCAL_TIMEOUT_MS); } finally { clearInterval(beat); }

    if (!res.answered) {
      // No answer: it may be in the spooler. Never retried.
      journal.set(id, { state: 'unknown' });
      log(`[jobs] ${id}: no answer from the print route (${res.error}); it may have printed: check the printer`);
      await ack(id, 'already-spooled');
      return 'unknown';
    }
    const body = res.body;
    if (body && body.outcomeUnknown === true) {
      // The route answered, but the printer's own answer never came (the warm print
      // helper took the label and then went quiet, print-helper.js): it may be on the
      // paper. The same as no answer at all: never retried, CHECK THE PRINTER.
      journal.set(id, { state: 'unknown' });
      if (typeof o.unsureInJournal === 'function') { try { o.unsureInJournal(); } catch { /* never blocks the ack */ } }
      log(`[jobs] ${id}: the printer gave no answer (${body.error || 'unknown'}); it may have printed: check the printer`);
      await ack(id, 'already-spooled');
      return 'unknown';
    }
    if (res.status >= 200 && res.status < 300 && !(body && body.success === false)) {
      journal.set(id, { state: 'printed' });
      stats.printed++;
      // A label that really came out: not a duplicate, and not /print-welcome (the youth page's check-in
      // is the TV's welcome only, nothing goes to the printer).
      if (rec.route !== '/print-welcome' && !(body && body.duplicate)) {
        stats.lastLabelAt = now();
        if (!(body && body.printed === 0)) failedAt = 0;
      }
      // One more look at the printer soon: a printer that went off or ran out of labels with this
      // one is told to the desk within about half a minute, on a quiet day too (spooler.lookAtPrinterSoon
      // asks for a round when that look is in).
      if (typeof o.afterLabel === 'function') { try { o.afterLabel(); } catch { /* never blocks the ack */ } }
      if (typeof o.onPrinted === 'function') {
        try { await o.onPrinted({ jobId: id, record: rec, night, result: body }); } catch (e) { log(`[jobs] after-print hook: ${logError(e)}`); }
      }
      await ack(id, 'printed');
      return body && body.duplicate ? 'printed-duplicate' : 'printed';
    }
    // A definite refusal: nothing went to the printer, so the job may run again.
    journal.remove(id);
    return failJob(id, (body && body.error) || `HTTP ${res.status}`, !(res.status >= 400 && res.status < 500));
  }

  /**
   * One job. Never throws. `turn` is its print-turn ticket (released by the caller).
   * @returns {Promise<string>} what became of it
   */
  async function handle(job, turn, leasedAt) {
    const id = job && job.jobId;
    if (typeof id !== 'string' || !JOB_ID_RE.test(id)) return 'invalid';
    if (inFlight.has(id)) { stats.duplicates++; return 'duplicate-in-flight'; }
    inFlight.add(id);
    const at = { trying: false };   // in a step before the print route: a throw there (a full disk) is a tag that did not print
    try { return await handleOne(job, turn, leasedAt, at); } catch (e) {
      stats.lastError = logError(e);
      if (at.trying) failedAt = now();
      log(`[jobs] ${id}: ${logError(e)}`);
      return 'error';
    } finally { inFlight.delete(id); }
  }

  async function hello(force) {
    const every = typeof o.helloMs === 'function' ? o.helloMs() : HELLO_MS;
    // What Windows says about the printer comes first (it says why); then a label that may not have
    // come out; else ok. A printer that is not known stays ok, as it always was, but not before the first
    // look after a start is in: till then the beat has no `printer`, and the Worker keeps its last word.
    const printer = printerProblem()
      || (journal.unchecked().length ? { state: 'error', detail: 'A label may not have come out' } : null)
      || (notLookedYet() ? null : { state: 'ok' });
    // A change of word goes out at once, not at the next half minute (or, in quiet hours, five minutes).
    const sig = printer ? `${printer.state}|${printer.detail || ''}` : '';
    if (!force && now() - lastHelloAt < every && sig === lastHelloSig) return;
    lastHelloAt = now();
    lastHelloSig = sig;
    const r = await call('/v1/print/heartbeat', { method: 'POST', body: { ...(printer ? { printer } : {}), ...extras() } });
    // "I looked at it" was pressed at the desk or on the settings page: not asked again here. The next hello
    // then says ok by itself, unless another label is still to be looked at.
    const looked = r && r.body && Array.isArray(r.body.looked) ? r.body.looked : [];
    const n = looked.length ? journal.lookedAt(looked) : 0;
    if (n) log(`[jobs] ${n} label(s) were looked at from the check-in page or the settings page`);
  }

  /** What the ask for tags heard, for the window. Only this ask says whether tags can come in: the service's other answers may be fine. */
  function heard(r) {
    if (r.status === 0) { silentSince = silentSince || now(); return; }
    silentSince = 0;
    stats.notLetIn = r.status === 403;   // it does not know this station: main.js registers it again
    const good = r.ok && r.body;         // a web page is not the service
    if (good) answeredAt = now();
    refusedSince = good || r.status === 401 ? 0 : refusedSince || now();
  }

  /** One round: acks owed, hello, lease, run. Never throws. */
  async function tick() {
    try {
      if (!o.signedIn()) { stats.signedOut = true; return { wait: SIGNED_OUT_MS, handled: 0 }; }
      stats.signedOut = false;
      await flushAcks();
      await hello(false);
      if (now() < pausedUntil) return { wait: Math.min(IDLE_MS, pausedUntil - now()) || BUSY_MS, handled: 0 };
      const r = await call(`/v1/print/next?max=${LEASE_BATCH}`, { method: 'GET' });
      stats.lastLeaseAt = now();
      heard(r);
      if (r.status === 401) { stats.signedOut = true; return { wait: SIGNED_OUT_MS, handled: 0 }; }
      if (r.status === 404 || r.status === 405 || r.status === 501) { stats.routeMissing = true; return { wait: ROUTE_MISSING_MS, handled: 0 }; }
      stats.routeMissing = false;
      if (!r.ok || !r.body) return { wait: IDLE_MS, handled: 0 };
      // routes.md 10.3: the lease also says which church settings and switches are current.
      // Handed on, never awaited: printing never waits on the church settings.
      const ch = r.body.church;
      if (ch && typeof ch === 'object' && typeof o.onChurch === 'function') {
        try { Promise.resolve(o.onChurch(Number(ch.rev) || 0, Number(ch.switchesRev) || 0)).catch(() => {}); } catch (e) { log(`[jobs] church hook: ${e && e.message}`); }
      }
      const jobs = Array.isArray(r.body.jobs) ? r.body.jobs : [];
      const leasedAt = now();   // this station's own clock: how long each job then waits (LEASE_CHECK_MS)
      let handled = 0;
      if (!o.turns) {
        for (const job of jobs) { await handle(job, undefined, leasedAt); handled++; }
      } else {
        // Draw ahead: the next job's label is drawn while this one prints; the turn
        // (a ticket per job, taken in lease order) keeps the paper in that order.
        const running = new Set();
        for (const job of jobs) {
          while (running.size >= DRAW_AHEAD) await Promise.race(running);
          const turn = o.turns.take();
          const run = handle(job, turn, leasedAt).finally(() => { o.turns.release(turn); running.delete(run); });
          running.add(run);
          handled++;
        }
        await Promise.all(running);
      }
      return { wait: handled ? BUSY_MS : IDLE_MS, handled };
    } catch (e) {
      log(`[jobs] ${logError(e)}`);
      return { wait: IDLE_MS, handled: 0 };
    }
  }

  function status() {
    return {
      lastLeaseAt: stats.lastLeaseAt || null,
      printed: stats.printed, failed: stats.failed, dropped: stats.dropped, duplicates: stats.duplicates,
      inFlight: inFlight.size,
      signedOut: stats.signedOut, routeMissing: stats.routeMissing, lastError: stats.lastError || null,
      // Jobs that went to the printer and may not have come out.
      checkThePrinter: journal.unchecked(),
      answeredAt, silentSince, refusedSince, notLetIn: stats.notLetIn, failedAt, staleNightAt,
    };
  }

  return { tick, handle, flushAcks, status, clearChecks: () => journal.clearChecks() };
}

// ── the roster and the completed books (sealed to stations) ────────────────

/**
 * Pull `roster` and `books` bundles (GET /v1/station/roster?night=, .../books?night=),
 * open them with this station's key and feed THIS print server's own loopback
 * paths: /update-csv {csv} and /feed/completed-books {entries}. A bundle is
 * applied once (its id is remembered); a missing one (404) is simply not there yet.
 *
 * Record shapes (the Worker reads both from TwoTimTwo and seals them to every
 * registered station; it serves them only to a station whose heartbeat reports
 * 10.0.0 or later, and answers 404 `old-app` / `none` / `resealing` until then):
 *   roster {csv: "<the roster CSV>"}      books {entries: [{name, book, date}]}
 */
function createBundleSync(o) {
  const log = o.log || (() => {});
  const fetchFn = o.fetchFn || globalThis.fetch;
  const now = o.now || Date.now;
  const applied = { roster: '', books: '' };
  const state = { roster: null, books: null };

  const local = async (route, body) => {
    try {
      const res = await fetchFn(`${o.localBase}${route}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(LOCAL_TIMEOUT_MS),
      });
      return res.status;
    } catch { return 0; }
  };

  async function one(kind, route, feed) {
    const s = o.signedIn();
    if (!s) return 'signed-out';
    const night = cc.churchNight(now());
    const r = await o.request(s.base, `/v1/station/${route}?night=${night}`, { session: s.session, station: o.stationId() });
    if (r.status === 404 || r.status === 405 || r.status === 501) return 'none';
    if (!r.ok || !r.body || !r.body.bundle) return r.ok ? 'none' : 'error';
    const bundle = r.body.bundle;
    const marker = `${night}:${bundle.id}`;
    if (applied[kind] === marker) return 'unchanged';
    const ring = await o.ring();
    if (!ring) return 'no-key';
    const rec = await cc.openAsStation(ring, bundle);
    if (!rec || typeof rec !== 'object') { log(`[station] the ${kind} bundle does not open for this station`); return 'cannot-open'; }
    const status = await feed(rec);
    if (status >= 200 && status < 300) { applied[kind] = marker; state[kind] = { at: now(), night }; return 'applied'; }
    return 'refused';
  }

  async function syncOnce() {
    const out = {};
    out.roster = await one('roster', 'roster', (rec) => (typeof rec.csv === 'string' && rec.csv.trim() ? local('/update-csv', { csv: rec.csv }) : 0));
    out.books = await one('books', 'books', (rec) => (Array.isArray(rec.entries) ? local('/feed/completed-books', { entries: rec.entries }) : 0));
    return out;
  }

  return { syncOnce, status: () => ({ roster: state.roster, books: state.books }) };
}

// ── the loop ────────────────────────────────────────────────────────────────

/**
 * Both loops, like startPhoneRelay. Returns a stop function.
 * @param {{ puller: ReturnType<typeof createJobPuller>, bundles?: ReturnType<typeof createBundleSync>, log?: Function, setTimeoutFn?: typeof setTimeout, clearTimeoutFn?: typeof clearTimeout }} o
 */
function startJobPuller({ puller, bundles, log, setTimeoutFn = setTimeout, clearTimeoutFn = clearTimeout, idleMs, bundleMs }) {
  let stopped = false;
  let timer = null;
  let bundleTimer = null;
  let running = false;
  let again = false;
  const tick = async () => {
    if (stopped) return;
    timer = null;
    running = true;
    let wait = IDLE_MS;
    try { wait = (await puller.tick()).wait; } catch (e) { if (log) log(`[jobs] ${logError(e)}`); }
    running = false;
    // Nothing to do: in quiet hours (idleMs, from station.js) the next ask waits longer.
    if (wait === IDLE_MS && typeof idleMs === 'function') { try { wait = idleMs(); } catch { wait = IDLE_MS; } }
    // A wake-up call that came while this round ran: ask again at once.
    if (again) { again = false; wait = 0; }
    if (!stopped) timer = setTimeoutFn(tick, wait);
  };
  const bundleTick = async () => {
    if (stopped) return;
    try { await bundles.syncOnce(); } catch (e) { if (log) log(`[station] ${logError(e)}`); }
    let next = BUNDLE_MS;
    if (typeof bundleMs === 'function') { try { next = bundleMs(); } catch { next = BUNDLE_MS; } }
    if (!stopped) bundleTimer = setTimeoutFn(bundleTick, next);
  };
  timer = setTimeoutFn(tick, 3000);
  if (bundles) bundleTimer = setTimeoutFn(bundleTick, 5000);
  const stop = () => { stopped = true; if (timer) clearTimeoutFn(timer); if (bundleTimer) clearTimeoutFn(bundleTimer); };
  // The wake-up call (station-wake.js): ask for the label now instead of at the next poll.
  stop.kick = () => {
    if (stopped) return;
    if (running) { again = true; return; }
    if (timer) clearTimeoutFn(timer);
    timer = setTimeoutFn(tick, 0);
  };
  return stop;
}

/**
 * Why no tag of the check-in page can print here, for the settings page (/health `warnings`), or an empty
 * list. The words are the app window's own (electron-app/src/answer.js), so both say the same.
 */
function tagWarnings(status, now = Date.now()) {
  const s = status || {};
  const out = [];
  if (s.staleNightAt > 0 && s.staleNightAt <= now && cc.churchNight(s.staleNightAt) === cc.churchNight(now)) {
    out.push({ type: 'wrongDate', message: 'The date or time on this computer looks wrong. Name tags cannot print until that is right.' });
  }
  if (s.notLetIn === true) {
    out.push({ type: 'notLetIn', message: 'Name tags are not coming in yet. The check-in website has not let this computer in.' });
  }
  if (s.failedAt > 0 && ['cannot-open', 'no-station-key'].includes(s.lastError)) {
    out.push({ type: 'cannotOpen', message: 'Name tags are not printing. This computer cannot open the ones sent to it. Tell a director.' });
  }
  return out;
}

module.exports = {
  tagWarnings,
  JOB_PULL_ROUTES, jobPullAllowed, JOB_ID_RE,
  createJournal, createJobPuller, createBundleSync, startJobPuller,
  STALE_NIGHT_SHOWN_MS, STALE_NIGHT_DETAIL,
  IDLE_MS, BUSY_MS, HELLO_MS, HEARTBEAT_MS, FAIL_PAUSE_MS, MALFORMED, LEASE_BATCH, LEASE_CHECK_MS, DRAW_AHEAD,
  BUNDLE_MS, QUIET_IDLE_MS, QUIET_HELLO_MS, QUIET_BUNDLE_MS,
};
