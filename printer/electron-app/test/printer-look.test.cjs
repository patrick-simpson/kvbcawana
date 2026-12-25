'use strict';
// The looks at the label printer that are told to the check-in desk at once (print-server/server/spooler.js):
// the one about 20 s after a label, and the first one after the app starts. The module's neighbours are
// stand-ins put in Node's module cache BEFORE it loads: no settings file, no PowerShell, no printer.
const { afterEach, beforeEach, describe, it, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dir = path.join(__dirname, '..', '..', 'print-server', 'server');
const world = { rows: [], looks: 0, kicks: 0, repairs: 0, answer: null };
const standIn = (name, exported) => {
  const file = require.resolve(path.join(dir, name));
  require.cache[file] = { id: file, filename: file, loaded: true, exports: exported };
};
standIn('config.js', { CSV_FILE: path.join(os.tmpdir(), 'awana-no-such-file.csv'), CUPS_BACKEND: true, PRINTER_NAME: 'Fake' });
standIn('printing.js', {
  cupsPrinterRows: async () => { world.looks += 1; if (world.answer) await world.answer; return world.rows; },
  runPowerShell: async () => { throw new Error('no PowerShell in this test'); },
});
standIn('station.js', { inStationWindow: () => true, askNow: () => { world.kicks += 1; } });
standIn('printer-repair.js', { printerRepair: { afterCheck: () => { world.repairs += 1; return null; } } });
standIn('images.js', {}); standIn('clubbers.js', {}); standIn('eligibility.js', {}); standIn('custom-pdf.js', { isSafePrinterName: () => true });
const spooler = require(path.join(dir, 'spooler.js'));

const OFFLINE = { state: 'offline', detail: 'Windows says it is offline' };
const word = () => spooler.printerStateFromCheck(spooler.cachedPrinterCheck, Date.now());
const settle = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.parse('2026-12-22T15:00:00.000Z') });
  Object.assign(world, { rows: [{ Name: 'Fake', PrinterStatus: 0 }], looks: 0, kicks: 0, repairs: 0, answer: null });
  Object.assign(spooler.cachedPrinterCheck, { warnings: [], checkedAt: 0, lookedAt: 0, kept: null, printerStatus: null, spooler: null });
});
afterEach(() => mock.timers.reset());

describe('the look after a label', () => {
  it('asks for a round once it is in, so a printer that went off is told now and not in five minutes', async () => {
    world.rows = [{ Name: 'Fake', PrinterStatus: 8 }];
    spooler.lookAtPrinterSoon();
    spooler.lookAtPrinterSoon();   // a family: one look for all of them
    mock.timers.tick(19999);
    assert.equal(world.looks, 0);
    let answer;
    world.answer = new Promise((r) => { answer = r; });
    mock.timers.tick(40000);
    await settle();
    assert.equal(world.looks, 1);
    assert.equal(world.kicks, 0, 'not before the printer has answered');
    answer();
    await settle();
    assert.deepEqual(word(), OFFLINE);
    assert.equal(world.kicks, 1);
  });

  it('waits for a look that is already running instead of asking for nothing', async () => {
    let answer;
    world.answer = new Promise((r) => { answer = r; });
    spooler.lookAtPrinterSoon();
    mock.timers.tick(59000);
    spooler.checkPrinterWarnings();   // the once a minute look, still out
    await settle();
    world.kicks = 0;
    spooler.lookAtPrinterSoon();
    mock.timers.tick(60000);
    await settle();
    assert.equal(world.kicks, 0);
    answer();
    await settle();
    assert.ok(world.kicks >= 1);
  });
});

describe('the first look, right when the app starts', () => {
  it('is taken at once and told at once, so a restart never turns an offline printer into a ready one', async () => {
    world.rows = [{ Name: 'Fake', PrinterStatus: 8 }];
    spooler.startPrinterCheckTimer();
    await settle();
    assert.equal(world.looks, 1);
    assert.deepEqual(word(), OFFLINE);
    assert.equal(world.kicks, 1);
  });

  it('a look Windows did not answer is not a look: the desk keeps the word it had', async () => {
    assert.equal(spooler.printerLooked(), false);
    world.rows = null;
    spooler.startPrinterCheckTimer();
    await settle();
    assert.equal(world.looks, 1);
    assert.equal(spooler.printerLooked(), false);
    world.rows = [{ Name: 'Fake', PrinterStatus: 0 }];
    mock.timers.tick(60000);
    await settle();
    assert.equal(spooler.printerLooked(), true);
    const st = fs.readFileSync(path.join(dir, 'station.js'), 'utf8');
    assert.match(st, /printerLooked: \(\) => \$spooler\.printerLooked\(\),/);
  });

  it('counts for the desk only: the next one who asks, and the timer a minute later, look again', async () => {
    spooler.startPrinterCheckTimer();
    await settle();
    assert.ok(spooler.cachedPrinterCheck.lookedAt > 0);
    world.rows = [];
    const warnings = await spooler.checkPrinterWarnings();
    assert.equal(world.looks, 2);
    assert.ok(warnings.some((w) => w.type === 'printerNotFound'));
    mock.timers.tick(60000);
    await settle();
    assert.equal(world.looks, 3);
  });

  it('starts no repair: Windows may call the printer offline for a moment while the computer starts', () => {
    const src = fs.readFileSync(path.join(dir, 'spooler.js'), 'utf8');
    assert.match(src, /probePrinterWarnings\(Date\.now\(\), true\)/);
    assert.match(src, /if \(!first && process\.platform === 'win32' && !\$config\.CUPS_BACKEND\)/);
  });
});
