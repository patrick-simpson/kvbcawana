'use strict';
// tests-1: the real-print guard refuses a command NAME at three call sites, so a new way to reach
// a printer that skips it would print for real in a test run (Dec 7, 9 and 11, hundreds of labels).
// This reads the sources, runs nothing, and fails when a new file starts PowerShell, pwsh or lp
// itself, by any call name. Add a file to ALLOWED only when it cannot reach a printer, and say why.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const printer = path.join(__dirname, '..', '..');
// Any call whose first argument is the quoted name, so a renamed runner (run = execFile, a function taken as an
// argument) is seen as well as a direct spawn('powershell').
const LITERAL = /\w+\(\s*(['"`])(powershell|pwsh|lp)(?:\.exe)?\1/i;
// The quoted name anywhere, for the print server, where a name held in a constant (const PS = 'powershell'; spawn(PS))
// must not slip past the call-shaped check above.
const QUOTED = /(['"`])(powershell|pwsh|lp)(?:\.exe)?\1/i;
// Comments say these names all the time; they start nothing. A URL's // has no space before it, so it stays.
const noComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
// The only two places cups.js may write the name lp: the one run call and the check of the name that sends it to the guard.
const cupsAllowed = (t) => t.replace(/run\('lp',/, '').replace(/cmd === 'lp'/, '');

function sources(dir, skip = () => false) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.name === 'node_modules' || skip(p)) continue;
    if (e.isDirectory()) out.push(...sources(p, skip));
    else if (/\.(c?js|mjs)$/.test(e.name)) out.push(p);
  }
  return out;
}
const rel = (p) => path.relative(printer, p).split(path.sep).join('/');

// Windows app files that start PowerShell for something that is not a print: the port owner, a PowerPoint
// import, the pen watch, the ink clear, and slides-local's own PowerPoint run. None sends a page to a printer.
const ALLOWED = new Set([
  'electron-app/main.js',
  'electron-app/src/display/deck-import.js',
  'electron-app/src/display/ink-clear.js',
  'electron-app/src/display/pen-watch.js',
  'electron-app/src/display/slides-local.js',
  // The print lane's file (a13-print) that only looks up which program holds the port; it names PowerShell through a renamed runner.
  'electron-app/src/server-watch.js',
]);

describe('every way to reach a printer goes through the real-print guard', () => {
  const server = sources(path.join(printer, 'print-server'), (p) => /[\\/]public$/.test(p));
  const app = [path.join(printer, 'electron-app', 'main.js'), ...sources(path.join(printer, 'electron-app', 'src'))];

  it('the print server never starts powershell, pwsh or lp by name (only real-print-guard.js names them; cups.js runs lp through lpCommand, checked below)', () => {
    const bad = server.filter((f) => {
      const base = path.basename(f);
      if (base === 'real-print-guard.js') return false;
      const text = noComments(fs.readFileSync(f, 'utf8'));
      // cups.js is searched too, apart from its one allowed text.
      return QUOTED.test(base === 'cups.js' ? cupsAllowed(text) : text);
    }).map(rel);
    assert.deepEqual(bad, [], 'use powerShellCommand() or lpCommand() from real-print-guard.js');
  });

  it('the app starts PowerShell by name only in the files listed here', () => {
    const found = app.filter((f) => LITERAL.test(fs.readFileSync(f, 'utf8'))).map(rel);
    const extra = found.filter((f) => !ALLOWED.has(f));
    assert.deepEqual(extra, [], 'a new PowerShell start in the app: if it can reach a printer it must use the guard; otherwise list it in ALLOWED');
  });

  it('the files that print take their command from the guard', () => {
    for (const f of ['server/printing.js', 'print-helper.js', 'cups.js']) {
      const text = fs.readFileSync(path.join(printer, 'print-server', f), 'utf8');
      assert.match(text, /powerShellCommand|lpCommand/, f);
      assert.match(text, /require\(['"`]\.{1,2}\/(?:server\/)?real-print-guard['"`]\)|require\(['"`]\.\/real-print-guard['"`]\)|require\(['"`]\.\.\/real-print-guard['"`]\)/, f);
    }
  });

  it('the app never prints through PowerShell: nothing in it names Out-Printer, PrintTo or a printer queue', () => {
    for (const f of app) {
      const text = fs.readFileSync(f, 'utf8');
      assert.doesNotMatch(text, /Out-Printer|Start-Process[^\n]*-Verb\s+Print|PrintTo|Add-PrinterPort|\bprint\.exe\b/i, rel(f));
    }
  });

  it('the matcher itself sees what it should', () => {
    assert.ok(LITERAL.test("execFileSync('powershell', ['-NoProfile'])"));
    assert.ok(LITERAL.test('spawn("powershell.exe", args)'));
    assert.ok(LITERAL.test("execFile('lp', ['-d', 'x'])"));
    assert.ok(LITERAL.test("function go(run = execFile) { run('powershell', ['-File', 'print-label.ps1']); }"));
    assert.ok(LITERAL.test("await run(\"lp\", args)"));
    assert.ok(!LITERAL.test('spawn(run.cmd, run.args)'));
    assert.ok(!LITERAL.test("execFile('tasklist', [])"));
  });

  it('the print server check sees a name held in a constant, and a lp call in cups.js, but not comments or the allowed text', () => {
    assert.ok(QUOTED.test("const PS = 'powershell.exe'; spawn(PS, a)"));
    assert.ok(!QUOTED.test(noComments("// run('powershell', x)\n/* 'lp' */ const a = 1;")));
    assert.ok(QUOTED.test(cupsAllowed(noComments("execFile('lp', ['x']);"))));
    assert.ok(!QUOTED.test(cupsAllowed(noComments("const c = cmd === 'lp' ? lpCommand(args) : x;\nawait run('lp', lpArgs(a), 1);"))));
    assert.ok(QUOTED.test(noComments("fetch('http://x'); const p = 'pwsh';")));
  });
});
