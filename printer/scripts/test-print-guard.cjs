// The real-print guard (owner 2026-12-11: "The demo laptop just sent hundreds of labels
// to the label printer. It needs to not do that."). print-server/real-print-guard.js.
//
// This suite CANNOT PRINT, whatever the code under test does: before anything else is
// loaded, every child_process function is replaced by one that records the call and
// THROWS (nothing is ever started), and no stand-in is set. Then, with
// KVBC_NO_REAL_PRINT=1, every print path (runPowerShell, printImage, printImages,
// printLabel, the warm print helper, the printer repair's Bluetooth / Restart-Service /
// elevation steps, CUPS lp) must reject or fall back WITHOUT touching child_process.
// A static check makes sure no other print-server file can spawn a program.
//
// Run: node scripts/test-print-guard.cjs   (safe on the Windows laptop: it starts no program)
'use strict';

process.env.KVBC_NO_REAL_PRINT = '1';
delete process.env.KVBC_POWERSHELL;
delete process.env.KVBC_LP;

// ── Nothing may start a program: every child_process entry point records and throws ──
const cp = require('child_process');
const calls = [];
for (const name of ['exec', 'execFile', 'execFileSync', 'execSync', 'fork', 'spawn', 'spawnSync']) {
  cp[name] = function blocked(cmd) {
    calls.push(`${name}(${String(cmd)})`);
    throw new Error(`test-print-guard: child_process.${name}(${String(cmd)}) was called; nothing was started`);
  };
}

const fs = require('fs');
const os = require('os');
const path = require('path');

let __suiteFinished = false;
process.on('exit', (code) => {
  if (code === 0 && !__suiteFinished) {
    console.error('✗ Test suite terminated before completing (crash swallowed?) — failing.');
    process.exitCode = 1;
  }
});

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name}${detail ? ' — ' + detail : ''}`); }
}
const refused = (e) => !!(e && e.realPrintRefused === true && e.code === 'KVBC_NO_REAL_PRINT');
async function rejection(p) { try { await p; return null; } catch (e) { return e; } }

const root = path.join(__dirname, '..');
const ps = path.join(root, 'print-server');

(async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'awana-guard-'));
  fs.writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify({ printerName: 'Fake', backupPrinterName: '' }));
  Object.assign(process.env, { AWANA_DATA_DIR: dataDir, PRINTER_NAME: 'Fake', AWANA_PRINT_HELPER: '1' });
  delete process.env.AWANA_PRINT_BACKEND;
  const png = path.join(dataDir, 'label.png');
  fs.writeFileSync(png, Buffer.from('89504e470d0a1a0a', 'hex'));

  const guard = require(path.join(ps, 'real-print-guard.js'));

  console.log('\nthe guard itself (pure)');
  {
    const threw = (fn) => { try { fn(); return null; } catch (e) { return e; } };
    check('no stand-in: the real PowerShell is refused', refused(threw(() => guard.powerShellCommand(['-Command', 'x']))));
    check('no stand-in: the real lp is refused', refused(threw(() => guard.lpCommand(['x.png']))));
    const realOnes = ['powershell', 'powershell.exe', 'pwsh', 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
      path.join(dataDir, 'powershell'), path.join(dataDir, 'PowerShell.EXE'), path.join(dataDir, 'pwsh.exe'), 'standin.cjs'];
    for (const p of realOnes) {
      process.env.KVBC_POWERSHELL = p;
      check(`KVBC_POWERSHELL="${p}" is not a stand-in: refused`, refused(threw(() => guard.powerShellCommand([]))));
    }
    process.env.KVBC_LP = path.join(dataDir, 'lp');
    check('KVBC_LP named lp is refused', refused(threw(() => guard.lpCommand([]))));
    const js = path.join(dataDir, 'powershell-standin.cjs');
    process.env.KVBC_POWERSHELL = js;
    const c = guard.powerShellCommand(['-File', 'a.ps1']);
    check('an absolute .cjs stand-in runs under this Node', c.cmd === process.execPath && c.args.join(' ') === `${js} -File a.ps1`, JSON.stringify(c));
    const sh = path.join(dataDir, 'powershell-standin');
    process.env.KVBC_POWERSHELL = sh;
    check('an absolute stand-in program runs as is', guard.powerShellCommand(['x']).cmd === sh);
    delete process.env.KVBC_POWERSHELL;
    delete process.env.KVBC_LP;

    // The packaged app: no guard, so the real programs (the stand-in variables ignored).
    delete process.env.KVBC_NO_REAL_PRINT;
    process.env.KVBC_POWERSHELL = js;
    const app = guard.powerShellCommand(['x']);
    check('without the guard (the app) it is the real powershell, KVBC_POWERSHELL ignored', app.cmd === 'powershell' && app.args[0] === 'x');
    check('without the guard (the app) it is the real lp', guard.lpCommand(['x']).cmd === 'lp');
    delete process.env.KVBC_POWERSHELL;
    process.env.KVBC_NO_REAL_PRINT = '1';
    check('only the exact value 1 turns it on', guard.guardOn());
  }

  console.log('\nevery print path refuses without starting a program');
  const printing = require(path.join(ps, 'server', 'printing.js'));
  {
    const e = await rejection(printing.runPowerShell(['-Command', 'Get-Printer']));
    check('runPowerShell rejects (the refusal)', refused(e), e && e.message);
    const e2 = await rejection(printing.printImage(png, 'Fake'));
    check('printImage rejects (helper unavailable, then the one-shot script refused, retry refused)', refused(e2), e2 && e2.message);
    const e3 = await rejection(printing.printImages([png, png], 'Fake'));
    check('printImages (one job of several labels) rejects', refused(e3), e3 && e3.message);
    const e4 = await rejection(printing.printLabel(png, 'Fake'));
    check('printLabel rejects (and the printer repair is only noted)', refused(e4), e4 && e4.message);
    const e5 = await rejection(printing.printImage(png, ''));
    check('the default printer (no name) is refused too', refused(e5), e5 && e5.message);
    check('the warm print helper never started', printing.printHelper.status().started === 0, JSON.stringify(printing.printHelper.status()));
  }

  console.log('\nthe warm print helper on its own (default spawn)');
  {
    const { createPrintHelper } = require(path.join(ps, 'print-helper.js'));
    const logs = [];
    const h = createPrintHelper({ enabled: () => true, log: (m) => logs.push(m), waitReadyMs: 500 });
    const r = await h.print(png, 'Fake');
    check('answers unavailable (nothing was sent anywhere)', r === 'unavailable', String(r));
    check('it never started', h.status().started === 0);
    check('it says why', logs.some((m) => /KVBC_NO_REAL_PRINT/.test(m)), logs.join(' | '));
    h.stop();
  }

  console.log('\nthe printer repair (Bluetooth toggling, Restart-Service, the elevated setup)');
  {
    const pr = require(path.join(ps, 'printer-repair.js'));
    const enc = (script) => Buffer.from(script, 'utf16le').toString('base64');
    const NAMES = new Map([[enc(pr.PROBE_SCRIPT), 'probe'], [enc(pr.RADIO_SCRIPT), 'bluetooth'], [enc(pr.WAKE_SCRIPT), 'wake'],
      [enc(pr.FULL_RUN_SCRIPT), 'full reset (Restart-Service, the Bluetooth device)'], [enc(pr.ELEVATE_SCRIPT), 'elevated setup']]);
    const seen = [];   // [step, refused?]
    // Every ask goes to the REAL (guarded) runPowerShell first and must be refused. Only
    // then is the probe given a made-up "installed, Bluetooth, offline" answer, so the
    // repair goes on to every deeper step and each of those is asked (and refused) too.
    const rp = async (args, opts) => {
      const step = NAMES.get(args[1]) || 'other';
      try { await printing.runPowerShell(args, opts); seen.push([step, false]); } catch (e) { seen.push([step, refused(e)]); }
      if (step === 'probe') return JSON.stringify({ found: true, bluetooth: true, status: 7, radio: 'On', fullReset: pr.FULL_RESET_VERSION });
      throw new Error('refused');
    };
    const repair = pr.createPrinterRepair({
      runPowerShell: rp, printerName: () => 'Fake', platform: 'win32', log: () => {}, alert: () => {},
      sleep: async () => {}, tuning: { offMs: 0, waitMs: 0, pollMs: 0 },
    });
    const out = await repair.repair('manual');
    try { await repair.setupFullReset(); } catch { /* refused is fine */ }
    const steps = [...new Set(seen.map(([s]) => s))];
    for (const s of NAMES.values()) check(`repair step "${s}" reached runPowerShell and was refused`, seen.some(([x, r]) => x === s && r), `${steps.join(', ')}; ${out && out.outcome}`);
    check('every ask the repair made was refused', seen.length > 0 && seen.every(([, r]) => r), JSON.stringify(seen));
    const wired = require(path.join(ps, 'server', 'printer-repair.js')).printerRepair;
    try { await wired.repair('manual'); } catch { /* refused is fine */ }
    check('the server\'s own repair (tray "Fix the label printer connection") starts nothing', calls.length === 0, calls.join(', '));
  }

  console.log('\nCUPS lp');
  {
    const cups = require(path.join(ps, 'cups.js'));
    const e = await rejection(cups.cupsPrint(png, 'DYMO_LabelWriter_450', {}));
    check('cupsPrint rejects (the refusal)', refused(e), e && e.message);
  }

  console.log('\nno other way to start a program in the print server');
  {
    const files = [];
    const walk = (d) => {
      for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
        if (ent.name === 'node_modules' || ent.name === 'public') continue;
        const p = path.join(d, ent.name);
        if (ent.isDirectory()) walk(p); else if (/\.(c?js)$/.test(ent.name)) files.push(p);
      }
    };
    walk(ps);
    const spawners = files.filter((f) => /child_process/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(ps, f).replace(/\\/g, '/')).sort();
    check('only printing.js, print-helper.js and cups.js load child_process', spawners.join(',') === 'cups.js,print-helper.js,server/printing.js', spawners.join(','));
    const src = (f) => fs.readFileSync(path.join(ps, f), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    const p = src('server/printing.js');
    check('printing.js: its one execFile runs the guard\'s command', (p.match(/execFile\(/g) || []).length === 1 && /const run = powerShellCommand\([\s\S]{0,120}\);\s*execFile\(run\.cmd, run\.args,/.test(p));
    const h = src('print-helper.js');
    check('print-helper.js: its one spawn runs the guard\'s command', (h.match(/spawnFn\(/g) || []).length === 1 && /const run = powerShellCommand\([\s\S]{0,160}\);\s*child = spawnFn\(run\.cmd, run\.args,/.test(h));
    const c = src('cups.js');
    check('cups.js: lp goes through the guard', (c.match(/execFile\(/g) || []).length === 1 && /cmd === 'lp' \? lpCommand\(args\)/.test(c) && /execFile\(c\.cmd, c\.args,/.test(c));
    check('printer-repair.js runs PowerShell only through the runPowerShell it is given', !/child_process|execFile|spawn\(/.test(src('printer-repair.js')));
  }

  console.log('\nthe packaged app never turns the guard on');
  {
    const appFiles = [];
    const walk = (d) => {
      for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
        if (['node_modules', 'test', 'dist', 'out'].includes(ent.name)) continue;
        const p = path.join(d, ent.name);
        if (ent.isDirectory()) walk(p); else if (/\.(c?js|json)$/.test(ent.name)) appFiles.push(p);
      }
    };
    walk(path.join(root, 'electron-app'));
    walk(ps);
    const setters = appFiles.filter((f) => !/real-print-guard\.js$/.test(f) && /KVBC_NO_REAL_PRINT|KVBC_POWERSHELL|KVBC_LP/.test(fs.readFileSync(f, 'utf8').replace(/\/\/[^\n]*/g, '')));
    check('no app or print-server file names KVBC_NO_REAL_PRINT, KVBC_POWERSHELL or KVBC_LP outside a comment (only the guard reads them)', setters.length === 0, setters.join(', '));
  }

  check('child_process was never called, by anything', calls.length === 0, calls.join(', '));
  try { printing.printHelper.stop(); } catch { /* nothing running */ }
  __suiteFinished = true;
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
