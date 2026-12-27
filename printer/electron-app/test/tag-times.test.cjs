'use strict';
// What became of the last labels, whoever asked for them (print-server/tag-times.js), and printLabel() telling it.
// Nothing is printed and no print server is loaded: printing.js's own two functions run here as text, with stand-ins.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('node:vm');
const { createTagTimes } = require('../../print-server/tag-times.js');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', '..', 'print-server', rel), 'utf8').replace(/\r\n/g, '\n');
const printing = read('server/printing.js');
const fn = (head) => { const i = printing.indexOf(head); assert.ok(i >= 0, head); return printing.slice(i, printing.indexOf('\n}\n', i) + 3); };

const OURS = 'D450 BT';
/** printLabel() with these printers: { name: 'good' | 'bad' | 'maybe' }. */
function rig(printers, backup = '') {
  let now = 1000;
  const tagTimes = createTagTimes({ now: () => now, printerName: () => OURS });
  const ctx = {
    tagTimes, lastLabelBackup: null, Date, console: { warn() {} },
    printImage: async (_png, name) => {
      const how = printers[name || OURS];
      if (how === 'good') return 'warm';
      throw Object.assign(new Error('no'), how === 'maybe' ? { printOutcomeUnknown: true } : {});
    },
    backupPrinter: () => backup, fallbackPrinterReady: async () => true,
    $printerRepair: { printerRepair: { noteSuccess() {}, noteFailure() {} } }, $config: { PRINTER_NAME: OURS }, $customPdf: { isSafePrinterName: () => true },
  };
  const printLabel = vm.runInNewContext(`${fn('async function printLabel(')}${fn('async function printOnEither(')}printLabel`, ctx);
  return { tagTimes, print: async (name) => { now += 1000; try { return (await printLabel('x.png', name)).via; } catch { return 'failed'; } } };
}

describe('what became of the last labels', () => {
  it('one that went out, one that did not, and one that did again', async () => {
    const printers = { [OURS]: 'good' };
    const { tagTimes, print } = rig(printers);
    assert.deepEqual(tagTimes.get(), { sentAt: 0, failedAt: 0, unsure: 0 });
    assert.equal(await print(OURS), 'label');
    assert.deepEqual(tagTimes.get(), { sentAt: 2000, failedAt: 0, unsure: 0 });
    printers[OURS] = 'bad';
    assert.equal(await print(''), 'failed');
    assert.deepEqual(tagTimes.get(), { sentAt: 2000, failedAt: 3000, unsure: 0 });
    printers[OURS] = 'good';
    await print(OURS);
    assert.deepEqual(tagTimes.get(), { sentAt: 4000, failedAt: 0, unsure: 0 });
  });
  it('on the backup printer it went out; when that one fails too it did not', async () => {
    const good = rig({ [OURS]: 'bad', Spare: 'good' }, 'Spare');
    assert.equal(await good.print(OURS), 'fallback');
    assert.deepEqual(good.tagTimes.get(), { sentAt: 2000, failedAt: 0, unsure: 0 });
    const bad = rig({ [OURS]: 'bad', Spare: 'bad' }, 'Spare');
    assert.equal(await bad.print(OURS), 'failed');
    assert.deepEqual(bad.tagTimes.get(), { sentAt: 0, failedAt: 2000, unsure: 0 });
  });
  it('one that may be on the paper neither failed nor came out: counted until somebody looked', async () => {
    const { tagTimes, print } = rig({ [OURS]: 'maybe' });
    await print(OURS);
    await print(OURS);
    assert.deepEqual(tagTimes.get(), { sentAt: 0, failedAt: 0, unsure: 2 });
    tagTimes.inJournal();
    assert.equal(tagTimes.get().unsure, 1, 'the label puller keeps that one');
    tagTimes.looked();
    tagTimes.inJournal();
    assert.equal(tagTimes.get().unsure, 0);
  });
  it('a label for some other printer says nothing about the one for name tags', async () => {
    const { tagTimes, print } = rig({ [OURS]: 'bad', 'Office printer': 'good' });
    await print(OURS);
    assert.equal(await print('Office printer'), 'label');
    assert.deepEqual(tagTimes.get(), { sentAt: 0, failedAt: 2000, unsure: 0 });
    const other = rig({ 'Office printer': 'bad' });
    await other.print('Office printer');
    assert.equal(other.tagTimes.get().failedAt, 0);
  });
  it('is told by the test tag and the check-in tag that could not be drawn, handed out, and cleared by "I looked at it"', () => {
    assert.match(read('server/canary.js'), /catch \(err\) \{\n\s+if \(!pngPath\) \$printing\.tagTimes\.failed\(\);/);
    assert.match(read('server/checkin-print.js'), /if \(!pngPath && !welcomeOnly\) \$printing\.tagTimes\.failed\(effectivePrinter\);/);
    assert.match(read('server.js'), /tagTimes: \(\) => \$printing\.tagTimes\.get\(\),/);
    // Also on a computer that takes no tags from the service: before the function gives up there.
    assert.match(read('server/station.js'), /function clearCheckThePrinter\(\) \{\n\s+\$printing\.tagTimes\.looked\(\);\n\s+if \(!\$config\.cloudStation\) return;/);
    assert.match(read('server/station.js'), /unsureInJournal: \(\) => \$printing\.tagTimes\.inJournal\(\),/);
    const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.match(main, /checkThePrinter \|\| \[\]\)\.length \+ serverModule\.tagTimes\(\)\.unsure : 0;/, 'the notice and the tray count them too');
  });
});
