'use strict';
// The print server's port and its start-up retries, kept out of main.js so they can be tested.
//
//  * isPortFree: the print server listens on 127.0.0.1 only (print-server/server/lifecycle.js), so that
//    is the address to try. main.js used 0.0.0.0, which said "free" while another program held
//    127.0.0.1, and the box that offers to stop the other program never appeared.
//  * findPortOwner: who holds the port, WITHOUT stopping the app. It ran PowerShell with execFileSync on
//    the main thread (4 to 10 s: the tray, the TV and the settings window all waited).
//  * createStartRetry: a server that could not listen (the port stayed busy through its own tries) is
//    started again by the once-a-minute watchdog, quietly, up to a cap: one notice when it failed (the
//    first time, by main.js), one when it is back. While one runs (about 20 s), what the app says stays
//    "failed": a try is not a start.

const net = require('net');
const { execFile } = require('child_process');

/** Is the port free on the address the print server uses? @param {number} port @param {string} [host] */
function isPortFree(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen(port, host);
  });
}

const OWNER_SCRIPT = (port) => `
      $c = Get-NetTCPConnection -LocalPort ${Number(port)} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($c) {
        $p = Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue
        @{ pid = $c.OwningProcess; name = $p.ProcessName } | ConvertTo-Json -Compress
      }
    `;

/**
 * Who is listening on the port: {pid, name}, or null (nobody found, or it could not be read).
 * Asks off the main thread, so nothing in the app waits for it.
 * @param {number} port @param {typeof execFile} [run]
 * @returns {Promise<{pid: number, name: string}|null>}
 */
function findPortOwner(port, run = execFile) {
  return new Promise((resolve) => {
    try {
      run('powershell', ['-NoProfile', '-Command', OWNER_SCRIPT(port)], { timeout: 10000, windowsHide: true }, (err, stdout) => {
        if (err) return resolve(null);
        try {
          const text = String(stdout || '').trim();
          const owner = text ? JSON.parse(text) : null;
          resolve(owner && Number.isFinite(Number(owner.pid)) ? { pid: Number(owner.pid), name: String(owner.name || '') } : null);
        } catch { resolve(null); }
      });
    } catch { resolve(null); }
  });
}

/** One minute apart, so this is a little under half an hour of trying when the port stays held. */
const RETRY_MAX = 20;

/**
 * The retry of a print server that could not start. `kind` is how it failed: 'listen' (the port was
 * busy through the server's own tries: worth trying again) or 'start' (the code could not load, which
 * has its own box and the repair installer: never repeated here).
 * @param {number} [max]
 */
function createStartRetry(max = RETRY_MAX) {
  let tries = 0;
  // A retry is going on. The word stays 'failed' meanwhile, so the word cannot say it.
  let inFlight = false;
  return {
    /** Should the watchdog start the server again now? Never while a retry is still going on. */
    shouldRetry(status, kind) { return !inFlight && status === 'failed' && kind === 'listen' && tries < max; },
    /** The watchdog is starting it again. */
    begin() { tries += 1; inFlight = true; return tries; },
    /** That retry did not come up. */
    ended() { inFlight = false; },
    /** A start a person asked for (or the watchdog's own restart of a hung server): the count starts over. */
    reset() { tries = 0; inFlight = false; },
    /** Say "labels cannot print" for this failure? Only the first one: a retry that fails again stays quiet. */
    failureNotice() { return tries === 0; },
    /** The server is listening: true when it took retries to get here (say it is back), and the count starts over. */
    running() { const was = tries > 0; tries = 0; inFlight = false; return was; },
    tries: () => tries,
    /** The last try has failed too: nothing starts it by itself any more. */
    gaveUp: () => !inFlight && tries >= max,
  };
}

// ─── "Stop it and continue" ───────────────────────────────────────────────────────────────────
// The box in main.js resolvePortConflict. A click must always end in one of: the other program
// stopped and the server started; the port already free and the server started; or a box that says
// what is in the way. (It used to do nothing, in silence, when the second look timed out, when the
// port had freed up, or when another program held it by then.)

/**
 * The listener's process number from `netstat -ano -p TCP` text, or null. The print server uses 127.0.0.1,
 * so whoever listens there is the one in the way; another address counts only when nobody does.
 * @param {string} text @param {number} port
 */
function parseNetstatOwner(text, port) {
  const want = `:${Number(port)}`;
  let elsewhere = null;
  for (const line of String(text || '').split(/\r?\n/)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 5 || !/^TCP$/i.test(cols[0]) || !/^LISTENING$/i.test(cols[3])) continue;
    if (!cols[1].endsWith(want)) continue;
    const pid = Number(cols[4]);
    if (!Number.isInteger(pid) || pid <= 0) continue;
    if (cols[1] === `127.0.0.1${want}`) return pid;
    if (elsewhere === null) elsewhere = pid;
  }
  return elsewhere;
}

/** The program name from `tasklist /FO CSV /NH` text (first column), or ''. */
function parseTasklistName(text) {
  const m = /^\s*"([^"]+)"/.exec(String(text || '').split(/\r?\n/).find((l) => l.trim().startsWith('"')) || '');
  return m ? m[1] : '';
}

/** "Node.EXE" and "node" are the same program. */
const programKey = (name) => String(name || '').toLowerCase().replace(/\.exe$/, '');

function runQuick(run, cmd, args, timeout) {
  return new Promise((resolve) => {
    try { run(cmd, args, { timeout, windowsHide: true }, (err, stdout) => resolve(err ? null : String(stdout || ''))); } catch { resolve(null); }
  });
}

/**
 * The second, quick look at who holds the port: netstat, then tasklist (about 0.1 s and 0.5 s here; the
 * PowerShell look took 4 to 10 s and sometimes timed out). {pid, name}, or null when it cannot be told.
 */
async function findPortOwnerQuick(port, run = execFile) {
  const net = await runQuick(run, 'netstat', ['-ano', '-p', 'TCP'], 5000);
  const pid = net == null ? null : parseNetstatOwner(net, port);
  if (!pid) return null;
  const tl = await runQuick(run, 'tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], 5000);
  const name = tl == null ? '' : parseTasklistName(tl);
  return name ? { pid, name } : null;
}

/**
 * The first look, the one that names the program in the box: the quick one, and the slow PowerShell one
 * only when the quick one finds nobody (that one took 5 to 10 s under load and sometimes timed out).
 */
async function findPortOwnerFirst(port, run = execFile) {
  return (await findPortOwnerQuick(port, run)) || (await findPortOwner(port, run));
}

/**
 * What a click on "Stop it and continue" should do, and the program found now (or null).
 * `owner` is who the box named.
 */
async function decide(owner, deps) {
  if (deps.serverRunning()) return { what: 'already-running', now: null };
  if (await deps.isPortFree()) return { what: 'port-free', now: null };
  const now = await deps.lookNow();
  // Our own server may have taken the port while the look ran: what it found can be the app itself.
  if (deps.serverRunning() || (now && now.pid === process.pid)) return { what: 'already-running', now: null };
  if (!now) return { what: 'cannot-tell', now: null };
  // The box did not know the program but this look does: ask again, with its name.
  if (!owner) return { what: 'ask-again', now };
  // Stop it only when the number AND the name are the ones the box named: numbers get reused.
  if (now.pid === owner.pid && programKey(now.name) === programKey(owner.name)) return { what: 'same-program', now };
  return { what: 'other-program', now };
}

/**
 * @param {{pid:number,name:string}|null} owner
 * @param {{ serverRunning: () => boolean, isPortFree: () => Promise<boolean>, lookNow: () => Promise<{pid:number,name:string}|null> }} deps
 * @returns {Promise<'already-running'|'port-free'|'same-program'|'other-program'|'ask-again'|'cannot-tell'>}
 */
async function decideStopIt(owner, deps) {
  return (await decide(owner, deps)).what;
}

/**
 * Stop the program, then look at the port instead of trusting the answer of taskkill (with /T it can
 * answer with an error when a helper had already closed itself, though everything is gone).
 */
async function stopThenStart(program, deps) {
  deps.stop(program);
  await deps.wait(1500);
  if (deps.serverRunning()) return; // the server got the port during the wait: leave it alone
  if (await deps.isPortFree()) { deps.start(); return; }
  deps.say(`${program.name} (PID ${program.pid}) could not be stopped. Close it by hand, then start this app again.`);
}

/**
 * Do it. deps adds: stop(owner), start(), wait(ms), say(message) (a box), ask(program) -> Promise<boolean>
 * (the question again, with the program named). Returns the decision. Every path but 'already-running'
 * either starts the server or says why not.
 */
async function stopItAndContinue(owner, deps) {
  const { what, now } = await decide(owner, deps);
  if (what === 'port-free') { deps.start(); return what; }
  if (what === 'same-program') { await stopThenStart(owner, deps); return what; }
  if (what === 'ask-again') {
    // A yes goes through the whole decision again with the program the box named: the box may have
    // sat on screen while the program closed, changed or our own server started.
    if (typeof deps.ask === 'function' && await deps.ask(now)) await stopItAndContinue(now, deps);
    return what;
  }
  if (what === 'other-program') deps.say(`${now.name} (PID ${now.pid}) is using the print server's port now. Nothing was stopped. Close it, then start this app again.`);
  else if (what === 'cannot-tell') deps.say('The app could not tell which program is using the print server\'s port, so it stopped nothing. Restart the computer, or ask the person who looks after the check-in laptop.');
  return what;
}

module.exports = { isPortFree, findPortOwner, findPortOwnerQuick, findPortOwnerFirst, parseNetstatOwner, parseTasklistName, decideStopIt, stopItAndContinue, createStartRetry, RETRY_MAX };
