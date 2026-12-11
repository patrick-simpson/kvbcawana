'use strict';
// THE REAL-PRINT GUARD (owner, 2026-12-11: "The demo laptop just sent hundreds of labels
// to the label printer. It needs to not do that.").
//
// The suites fake PowerShell with a stand-in. On Windows the old stand-ins (an
// extension-less sh script, put on PATH with ':') were never found, so `npm test` on the
// laptop ran the REAL Windows PowerShell and queued 89+ real label jobs on its default
// printer. Every program this server runs that can reach a printer (PowerShell: labels,
// the warm print helper, the spooler, the printer repair's Bluetooth / Restart-Service /
// elevation scripts; CUPS `lp`) now asks this module for the command first.
//
//   KVBC_NO_REAL_PRINT=1   a test run (scripts/print-safety.cjs and scripts/run-tests.cjs
//                          set it). The real program is REFUSED: the call throws before
//                          anything is spawned. Only a stand-in may run:
//   KVBC_POWERSHELL=<abs>  the suites' stand-in for `powershell` (a .cjs/.js file runs
//                          under this Node; anything else is run as is). Read ONLY under
//                          KVBC_NO_REAL_PRINT=1; refused if it is not absolute or is named
//                          powershell / pwsh.
//   KVBC_LP=<abs>          the same for CUPS `lp` (refused if named lp).
//
// The packaged app sets neither, so it runs `powershell` / `lp` exactly as before.

const path = require('path');

const REAL_POWERSHELL = /^(powershell|pwsh)(\.exe)?$/i;
const REAL_LP = /^lp(\.exe)?$/i;

function guardOn() {
  return process.env.KVBC_NO_REAL_PRINT === '1';
}

function refusal(what) {
  const e = new Error(`Refused: KVBC_NO_REAL_PRINT=1 (a test run), and this would run ${what}. `
    + 'A test must use a stand-in (scripts/print-safety.cjs); nothing was started.');
  e.code = 'KVBC_NO_REAL_PRINT';
  e.realPrintRefused = true;
  return e;
}

function standIn(envName, realName, args) {
  const p = String(process.env[envName] || '').trim();
  if (!p) return null;
  if (!path.isAbsolute(p) || realName.test(path.basename(p))) throw refusal(`${envName}="${p}" (not a stand-in)`);
  if (/\.c?js$/i.test(p)) return { cmd: process.execPath, args: [p, ...args] };
  return { cmd: p, args };
}

/** The command for a PowerShell run: { cmd, args }. Throws under the guard unless a stand-in is set. */
function powerShellCommand(args) {
  if (!guardOn()) return { cmd: 'powershell', args };
  const s = standIn('KVBC_POWERSHELL', REAL_POWERSHELL, args);
  if (s) return s;
  throw refusal('the real Windows PowerShell (labels print on a real printer)');
}

/** The command for CUPS `lp` (a print). Throws under the guard unless KVBC_LP is set. */
function lpCommand(args) {
  if (!guardOn()) return { cmd: 'lp', args };
  const s = standIn('KVBC_LP', REAL_LP, args);
  if (s) return s;
  throw refusal('the real CUPS lp (labels print on a real printer)');
}

module.exports = { guardOn, powerShellCommand, lpCommand, refusal };
