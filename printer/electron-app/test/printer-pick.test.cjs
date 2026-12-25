'use strict';
// Which Windows printer looks like the label printer (src/printer-pick.js).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { kindOf, sortPrinters } = require('../src/printer-pick');

const named = (...names) => names.map((name) => ({ name, isDefault: false }));
const likely = (list) => list.filter((p) => p.likely).map((p) => p.name);

describe('what kind of printer it is', () => {
  it('the church\'s own label printer, however Windows named it', () => {
    for (const name of ['D450', 'D450 BT', 'D-450', 'Omezizy D450', 'Label Printer D450 (Copy 1)', '4x2 Labels', 'Label 4 x 2', '4"x2" Printer', 'Printer 4×2']) {
      assert.equal(kindOf(name), 'label', name);
      assert.deepEqual(likely(sortPrinters(named('Fax', name))), [name], name);
    }
  });

  it('another make of label printer is one too, and is never taken for ours', () => {
    for (const name of ['DYMO LabelWriter 450', 'Brother QL-820NWB', 'ZDesigner ZD410', 'Rollo Printer', 'MUNBYN ITPP941']) {
      assert.equal(kindOf(name), 'label', name);
      assert.deepEqual(likely(sortPrinters(named(name))), [], name);
    }
  });

  it('a paper printer, even one with our number in its name', () => {
    for (const name of ['HP LaserJet 400', 'Canon imageCLASS D450', 'EPSON WF-4530', 'Brother FAX-2840', 'Office upstairs', 'Printer 14x20', 'D4500']) {
      assert.equal(kindOf(name), 'sheet', name);
      assert.deepEqual(likely(sortPrinters(named(name))), [], name);
    }
  });

  it('what only makes a file or a fax is no printer', () => {
    for (const name of ['Fax', 'HP OfficeJet 3830 (FAX)', 'Microsoft Print to PDF', 'Microsoft XPS Document Writer', 'OneNote', 'OneNote for Windows 10', 'Send To OneNote 2016', 'Adobe PDF', 'D450 to PDF']) {
      assert.equal(kindOf(name), 'other', name);
    }
  });
});

describe('the list setup shows', () => {
  it('ours first, then label printers, paper printers, and last what is no printer', () => {
    const list = sortPrinters(named('Fax', 'Microsoft Print to PDF', 'HP LaserJet 400', 'DYMO LabelWriter 450', 'Office upstairs', 'D450'), 'HP LaserJet 400');
    assert.deepEqual(list, [
      { name: 'D450', kind: 'label', chosen: false, likely: true },
      { name: 'DYMO LabelWriter 450', kind: 'label', chosen: false, likely: false },
      { name: 'HP LaserJet 400', kind: 'sheet', chosen: true, likely: false },
      { name: 'Office upstairs', kind: 'sheet', chosen: false, likely: false },
      { name: 'Fax', kind: 'other', chosen: false, likely: false },
      { name: 'Microsoft Print to PDF', kind: 'other', chosen: false, likely: false },
    ]);
  });

  it('two that look right, or none, and nobody is chosen for the person', () => {
    assert.deepEqual(likely(sortPrinters(named('D450', 'D450 (Copy 1)'))), []);
    assert.deepEqual(likely(sortPrinters(named('Fax', 'Microsoft Print to PDF', 'HP LaserJet 400'))), []);
  });

  it('an odd list from Windows is an empty one', () => {
    for (const odd of [null, undefined, 'D450', [null, {}, { name: 7 }, { name: '' }]]) assert.deepEqual(sortPrinters(odd), []);
    assert.equal(sortPrinters(named('D450', 'D450')).length, 1);
  });
});
