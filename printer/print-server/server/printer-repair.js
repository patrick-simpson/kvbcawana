'use strict';
// The label printer's Bluetooth repair (printer-repair.js), wired to this server: the
// printer check (spooler.js) asks it after every look, a label that did not print
// (printing.js) is noted, /health (updates.js) shows its last result, and the KVBC
// Awana tray's "Fix the label printer connection" runs it by hand (server.js export).
// One of the modules server.js loads. Another module's names are reached as $module.name.

const lazy = require('./lazy');
const { createPrinterRepair } = require('../printer-repair');
const $config = lazy('./config');
const $printing = lazy('./printing');
const $eventBuffer = lazy('./event-buffer');

Object.defineProperties(exports, {
  printerRepair: { enumerable: true, get: () => printerRepair },
});

const printerRepair = createPrinterRepair({
  runPowerShell: (args, opts) => $printing.runPowerShell(args, opts),
  printerName: () => $config.PRINTER_NAME || '',
  log: (m) => console.log(m),
  alert: (title, body) => $eventBuffer.fireOpsAlert(title, body),
  // Never switch Bluetooth under a label being printed: the repair waits its turn on the
  // printer, and the labels after it wait for it (the printer is down anyway).
  guard: (fn) => $printing.withPrinter(fn),
  // A fresh warm print helper after the deeper steps (it starts again on the next label).
  restartHelper: () => $printing.printHelper.stop(),
});
