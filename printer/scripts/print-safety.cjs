'use strict';
// Test safety (owner 2026-12-11: "The demo laptop just sent hundreds of labels to the
// label printer. It needs to not do that.").
//
// REQUIRE THIS FIRST in every suite that loads print-server code. On require it sets
// KVBC_NO_REAL_PRINT=1, so print-server/real-print-guard.js refuses the REAL PowerShell
// and the REAL `lp` (labels, the warm print helper, the spooler, the printer repair):
// they throw before anything is spawned. scripts/run-tests.cjs sets it for every child
// too. Only a stand-in made here runs:
//
//   fakePowerShell(binDir, {log, line, exitCode, stderr, sleepMs})
//       a Node stand-in (works on Windows, macOS and Linux): appends `line` (default
//       'job') to `log` if given, prints `stderr` to stderr, exits `exitCode` (0).
//   fakePowerShell(binDir, {sh})
//       a POSIX sh stand-in, for a suite whose stand-in needs a shell (it runs in CI on
//       Linux). On Windows the stand-in exits 1 saying so: the suite fails, nothing prints.
//   fakeLp(binDir, sh)   the same for CUPS `lp` (POSIX only, as CUPS is).
//
// Each sets KVBC_POWERSHELL / KVBC_LP to the stand-in's absolute path and returns it
// (unlink it to make every print fail). The stand-in is never named `powershell`:
// the guard refuses that name, so a stand-in can never be mistaken for the real one.

const fs = require('fs');
const path = require('path');

process.env.KVBC_NO_REAL_PRINT = '1';
delete process.env.KVBC_POWERSHELL;
delete process.env.KVBC_LP;

function nodeStandIn(file, { log, line = 'job', exitCode = 0, stderr = '', sleepMs = 0 } = {}) {
  const src = [
    "'use strict';",
    `const log = ${JSON.stringify(log || '')};`,
    `const done = () => {`,
    `  if (log) require('fs').appendFileSync(log, ${JSON.stringify(String(line) + '\n')});`,
    stderr ? `  process.stderr.write(${JSON.stringify(String(stderr) + '\n')});` : '',
    `  process.exitCode = ${Number(exitCode) || 0};`,
    `};`,
    sleepMs ? `setTimeout(done, ${Number(sleepMs)});` : 'done();',
    '',
  ].filter((l) => l !== '').join('\n');
  fs.writeFileSync(file, src + '\n');
  return file;
}

function shStandIn(file, sh, what) {
  if (process.platform === 'win32') {
    const js = file + '.cjs';
    fs.writeFileSync(js, `process.stderr.write(${JSON.stringify(`this suite's ${what} stand-in is a POSIX sh script: run it in CI (Linux)\n`)}); process.exitCode = 1;\n`);
    return js;
  }
  fs.writeFileSync(file, sh, { mode: 0o755 });
  return file;
}

function fakePowerShell(binDir, opts = {}) {
  const file = opts.sh
    ? shStandIn(path.join(binDir, 'powershell-standin'), opts.sh, 'PowerShell')
    : nodeStandIn(path.join(binDir, 'powershell-standin.cjs'), opts);
  process.env.KVBC_POWERSHELL = file;
  return file;
}

function fakeLp(binDir, sh) {
  const file = shStandIn(path.join(binDir, 'lp-standin'), sh, 'lp');
  process.env.KVBC_LP = file;
  return file;
}

module.exports = { fakePowerShell, fakeLp };
