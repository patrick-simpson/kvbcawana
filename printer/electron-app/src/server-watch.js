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
//    first time, by main.js), one when it is back.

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
  return {
    /** Should the watchdog start the server again now? */
    shouldRetry(status, kind) { return status === 'failed' && kind === 'listen' && tries < max; },
    /** The watchdog is starting it again. */
    begin() { tries += 1; return tries; },
    /** A start a person asked for (or the watchdog's own restart of a hung server): the count starts over. */
    reset() { tries = 0; },
    /** Say "labels cannot print" for this failure? Only the first one: a retry that fails again stays quiet. */
    failureNotice() { return tries === 0; },
    /** The server is listening: true when it took retries to get here (say it is back), and the count starts over. */
    running() { const was = tries > 0; tries = 0; return was; },
    tries: () => tries,
    gaveUp: () => tries >= max,
  };
}

module.exports = { isPortFree, findPortOwner, createStartRetry, RETRY_MAX };
