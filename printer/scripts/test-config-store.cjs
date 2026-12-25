#!/usr/bin/env node
// Tests for the Electron app's config.json writer — plain Node, zero deps.
//
// WHAT THIS GUARDS
//
// config.json is written by more than one component with very different views of
// it. The print server owns the security and realtime keys; the Electron setup
// wizard owns exactly three (printerName, checkinUrl, launchOnBoot). The
// Electron writer used to replace the whole file with the renderer's three-key
// object, which deleted:
//
//   phonePin, lanAccess, allowedOrigins   — the v5.3.0 LAN auth gate
//   displayKey, syncUrl, syncSession      — the screens' sealed feed
//   schedule                              — late-arrival routing
//   historyRetentionDays, connectCard, worksheetPrinter, firstTimerInverted
//
// and the caller restarts the server straight afterwards, so the loss went live
// immediately. The realistic trigger is the worst possible moment: the printer
// jams mid-event, a volunteer opens Settings to switch to the backup printer,
// and clicks Save. Phone check-in then refuses every request (the gate fails
// closed with no PIN), the TV goes dark, and late arrivals stop being routed —
// three unrelated failures from one click, with no error shown.
//
// The regression this file exists to catch is a future edit that reintroduces a
// whole-file write. It uses the REAL module (electron-app/src/config-store.js),
// which is deliberately Electron-free precisely so it can be tested here.
//
// Run: npm run test:config-store  (or: node scripts/test-config-store.cjs)

'use strict';

// A crashed suite must FAIL, not pass: server.js's uncaughtException handler
// (a production never-crash feature) can swallow a test-time crash, letting
// the event loop drain and the process exit 0 without a summary ever printing.
// If we reach 'exit' with code 0 and the suite never declared itself finished,
// force red. (Found the hard way: a ReferenceError mid-suite passed CI.)
let __suiteFinished = false;
process.on('exit', (code) => {
  if (code === 0 && !__suiteFinished) {
    console.error('\u2717 Test suite terminated before completing (crash swallowed?) \u2014 failing.');
    process.exitCode = 1;
  }
});


const fs = require('fs');
const os = require('os');
const path = require('path');

const store = require('../electron-app/src/config-store.js');

let passed = 0;
let failed = 0;

function check(name, cond, detail) {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.error(`  ✗ ${name}${detail ? ' — ' + detail : ''}`);
  }
}

function tmpdir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'awana-config-store-'));
}

// A config.json shaped like a real one mid-season: every key the server owns,
// including the nested schedule array that a shallow serializer would flatten.
function serverOwnedConfig() {
  return {
    printerName: 'Old Printer',
    checkinUrl: 'https://kvbchurch.twotimtwo.com/clubber/checkin',
    launchOnBoot: true,
    phonePin: '4821',
    lanAccess: true,
    allowedOrigins: ['https://kvbchurch.twotimtwo.com'],
    displayKey: 'abcdef0123456789abcdef0123456789abcdef01234=',
    syncUrl: 'https://awana-sync.example.workers.dev',
    syncSession: 'v1.1.1790839331729.oWr6n92IJW5ldPGmtiyjPHAZpca-QGToNlKGXlKI6vc',
    historyRetentionDays: 45,
    firstTimerInverted: true,
    worksheetPrinter: 'Office Laser',
    connectCard: { enabled: true, greeting: 'Welcome!' },
    connectCardAutoFirstTimer: true,
    connectCardGreeting: "We're so glad you're here!",
    labelFooter: 'KVBC Awana · Wednesdays 6:15–8:00pm',
    seasonTheme: 'christmas',
    collectibleIcons: false,
    musicalPrinter: true,
    updateBeacon: true,
    labelTemplates: { default: { version: 1, showFooter: false }, spark: { version: 1, showIconPanel: false } },
    schedule: [
      { label: 'Large Group', startsAt: '18:05' },
      { label: 'Handbook', startsAt: '18:35' },
    ],
  };
}

// Every key the setup wizard does NOT send. If a whole-file write comes back,
// all of these vanish and the assertions below fail by name.
const SERVER_OWNED_KEYS = [
  'phonePin', 'lanAccess', 'allowedOrigins',
  'displayKey', 'syncUrl', 'syncSession',
  'historyRetentionDays', 'firstTimerInverted', 'worksheetPrinter',
  'connectCard', 'connectCardAutoFirstTimer', 'connectCardGreeting',
  'labelFooter', 'labelTemplates', 'seasonTheme', 'collectibleIcons', 'musicalPrinter', 'updateBeacon', 'schedule',
];

console.log('\nconfig-store: merge semantics');
{
  const dir = tmpdir();
  const p = path.join(dir, 'config.json');
  const before = serverOwnedConfig();
  fs.writeFileSync(p, JSON.stringify(before, null, 2));

  // The three keys the app's setup window saves (electron-app/src/setup-wizard.js).
  const patch = { printerName: 'Backup Printer', checkinUrl: before.checkinUrl, launchOnBoot: true };
  const merged = store.saveConfig(p, patch);
  const onDisk = JSON.parse(fs.readFileSync(p, 'utf8'));

  check('the patched key is applied', onDisk.printerName === 'Backup Printer');
  check('saveConfig returns the merged config, not the patch',
    merged.phonePin === '4821' && merged.printerName === 'Backup Printer');

  for (const k of SERVER_OWNED_KEYS) {
    check(`${k} survives a setup-wizard save`,
      JSON.stringify(onDisk[k]) === JSON.stringify(before[k]),
      `expected ${JSON.stringify(before[k])}, got ${JSON.stringify(onDisk[k])}`);
  }

  // The nested schedule must survive with its shape intact, not stringified.
  check('schedule stays an array of objects (not flattened to strings)',
    Array.isArray(onDisk.schedule)
    && onDisk.schedule.length === 2
    && typeof onDisk.schedule[0] === 'object'
    && onDisk.schedule[0].startsAt === '18:05');

  check('no key is lost overall',
    Object.keys(before).every((k) => k in onDisk),
    `missing: ${Object.keys(before).filter((k) => !(k in onDisk)).join(', ')}`);

  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('config-store: first run and malformed files');
{
  const dir = tmpdir();
  const p = path.join(dir, 'nested', 'config.json');

  // First run: no file, no parent directory.
  const merged = store.saveConfig(p, { printerName: 'New' });
  check('a missing config is created, parent dirs and all',
    fs.existsSync(p) && merged.printerName === 'New');
  check('loadConfig round-trips what saveConfig wrote',
    store.loadConfig(p).printerName === 'New');

  // Corrupt file: must not throw, must not merge into garbage.
  fs.writeFileSync(p, '{ this is not json');
  check('a corrupt config reads as null rather than throwing',
    store.loadConfig(p) === null);
  const recovered = store.saveConfig(p, { printerName: 'Recovered' });
  check('a corrupt config with no backup is replaced rather than crashing the app',
    recovered.printerName === 'Recovered');
  check('and the damaged file is kept beside it, moved aside, for what it still holds',
    fs.readdirSync(path.dirname(p)).some((n) => /^config\.json\.damaged-/.test(n)));

  // A JSON scalar/array is valid JSON but not a config — must not be merged
  // into, or Object.assign would produce index keys from an array.
  fs.writeFileSync(p, '[1,2,3]');
  check('a JSON array is not treated as a config', store.loadConfig(p) === null);
  const fromArray = store.saveConfig(p, { printerName: 'X' });
  check('merging over a JSON array does not produce index keys',
    Object.keys(fromArray).join(',') === 'printerName');
  fs.writeFileSync(p, '"a string"');
  check('a JSON string is not treated as a config', store.loadConfig(p) === null);

  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('config-store: a damaged file is recovered from the backup the last save kept');
{
  const dir = tmpdir();
  const p = path.join(dir, 'config.json');
  store.saveConfig(p, { phonePin: '4321', displayKey: 'k1', printerName: 'A' });
  store.saveConfig(p, { printerName: 'B' });
  check('every save keeps the file it replaced as config.json.bak',
    fs.existsSync(`${p}.bak`) && JSON.parse(fs.readFileSync(`${p}.bak`, 'utf8')).printerName === 'A');
  // A power cut mid-write (by this app or the print server): a truncated file.
  fs.writeFileSync(p, '{"phonePin": "4321", "disp');
  const back = store.loadConfig(p);
  check('a damaged config reads as the backup, not as null',
    back && back.phonePin === '4321' && back.displayKey === 'k1' && back.printerName === 'A', JSON.stringify(back));
  check('and the backup is copied back into place', JSON.parse(fs.readFileSync(p, 'utf8')).printerName === 'A');
  fs.writeFileSync(p, '{"phonePin": "4321", "disp');
  const saved = store.saveConfig(p, { printerName: 'C' });
  check('a save over a damaged config merges over the backup: the PIN and the display key survive',
    saved.phonePin === '4321' && saved.displayKey === 'k1' && saved.printerName === 'C', JSON.stringify(saved));
  check('nothing was moved aside, since the backup stood in',
    !fs.readdirSync(dir).some((n) => /damaged-/.test(n)));
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('config-store: durability');
{
  const dir = tmpdir();
  const p = path.join(dir, 'config.json');
  fs.writeFileSync(p, JSON.stringify({ phonePin: '1111' }, null, 2));
  store.saveConfig(p, { printerName: 'P' });

  check('no .tmp file is left behind', !fs.existsSync(`${p}.tmp`));
  check('the written file is valid, indented JSON',
    /\n {2}"/.test(fs.readFileSync(p, 'utf8')));

  // An undefined/null patch must be a no-op read-write, not a wipe. main.js
  // passes whatever a page sent, and IPC can deliver undefined.
  const untouched = store.saveConfig(p, undefined);
  check('an empty patch preserves the existing config',
    untouched.phonePin === '1111' && untouched.printerName === 'P');

  fs.rmSync(dir, { recursive: true, force: true });
}

// ── Source-level guards ──────────────────────────────────────────────────────
// The unit tests above prove config-store.js is correct. These prove nobody has
// gone around it — the actual regression risk, since the bug being fixed was a
// bare writeFileSync in main.js rather than a wrong merge.
console.log('config-store: nobody bypasses the store');
{
  const mainSrc = fs.readFileSync(
    path.join(__dirname, '..', 'electron-app', 'main.js'), 'utf8');

  check('main.js requires the config store',
    /require\(['"]\.\/src\/config-store['"]\)/.test(mainSrc));
  check('main.js never writes CONFIG_PATH directly',
    !/writeFileSync\(\s*CONFIG_PATH/.test(mainSrc),
    'a direct write to CONFIG_PATH is the exact bug this file guards');
  // 13.0.0: the page-facing 'save-config' handler and its filter (wizardPatch) are gone. The one window
  // names what it saves in src/setup-wizard.js (each value checked there, tested in
  // electron-app/test/setup-wizard.test.cjs) and main.js merges it through the store.
  check('main.js hands no page the config and has no save-config handler',
    !/get-config|save-config|rendererView|wizardPatch/.test(mainSrc));
  check('main.js merges every change through the store (applyConfig)',
    /function applyConfig\(patch\) \{\n  currentConfig = saveConfig\(patch\);/.test(mainSrc));

  const wizardSrc = fs.readFileSync(
    path.join(__dirname, '..', 'electron-app', 'src', 'setup-wizard.js'), 'utf8');
  const saved = new Set();
  for (const m of wizardSrc.matchAll(/deps\.saveConfig\(\{ (\w+)[ :,}]/g)) saved.add(m[1]);
  check('the setup window saves only its own three keys, one at a time',
    JSON.stringify([...saved].sort()) === JSON.stringify(['checkinUrl', 'launchOnBoot', 'printerName']), JSON.stringify([...saved]));
  check('...and the first-time save is the one object of those three',
    /deps\.saveConfig\(config\);/.test(wizardSrc) && /Object\.assign\(config, \{ printerName: c\.printerName, checkinUrl: url \}\)/.test(wizardSrc));
}

// ── The check-in page (owner 2026-11-29) ─────────────────────────────────────
// Since 10.0.0 check-in happens only at awana.kvbchurch.org/checkin, so a computer
// still set to TwoTimTwo's check-in page is moved over; any other address stays.
console.log('config-store: the check-in page moves to the church\'s');
{
  const NEW = 'https://awana.kvbchurch.org/checkin';
  check('the church\'s page is the address', store.CHECKIN_URL === NEW);
  for (const old of [
    'https://kvbchurch.twotimtwo.com/clubber/checkin',
    'https://kvbchurch.twotimtwo.com/clubber/checkin?#',
    'https://kvbchurch.twotimtwo.com/clubber/checkin?',
    'https://kvbchurch.twotimtwo.com/clubber/checkin#',
    'https://kvbchurch.twotimtwo.com/clubber/checkin/',
    'http://kvbchurch.twotimtwo.com/clubber/checkin',
    '  https://KVBChurch.TwoTimTwo.com/clubber/checkin?#  ',
  ]) {
    check(`TwoTimTwo's ${JSON.stringify(old)} is moved`, store.migrateConfig({ checkinUrl: old }).checkinUrl === NEW);
  }
  for (const keep of [
    NEW,
    'https://kvbchurch.twotimtwo.com/clubber/checkin_report',
    'https://kvbchurch.twotimtwo.com/clubber/checkout',
    'https://otherchurch.twotimtwo.com/clubber/checkin',
    'https://example.com/checkin',
    '',
  ]) {
    check(`another address ${JSON.stringify(keep)} is left alone`, store.migrateConfig({ checkinUrl: keep }).checkinUrl === keep);
  }
  const plain = { printerName: 'Zebra' };
  check('a config with no check-in page is the same object', store.migrateConfig(plain) === plain);
  check('null stays null', store.migrateConfig(null) === null);

  const dir = tmpdir();
  const p = path.join(dir, 'config.json');
  const before = serverOwnedConfig();   // TwoTimTwo's address, as an old laptop has it
  fs.writeFileSync(p, JSON.stringify(before, null, 2));
  check('loadConfig reads the church\'s page in place of TwoTimTwo\'s', store.loadConfig(p).checkinUrl === NEW);
  check('reading alone writes nothing', JSON.parse(fs.readFileSync(p, 'utf8')).checkinUrl === before.checkinUrl);
  check('migrateConfigFile writes the move', store.migrateConfigFile(p) === true);
  const onDisk = JSON.parse(fs.readFileSync(p, 'utf8'));
  check('...the church\'s page is on disk', onDisk.checkinUrl === NEW);
  for (const k of SERVER_OWNED_KEYS) {
    check(`...${k} survives the move`, JSON.stringify(onDisk[k]) === JSON.stringify(before[k]));
  }
  check('...and the file it replaced is the backup', JSON.parse(fs.readFileSync(`${p}.bak`, 'utf8')).checkinUrl === before.checkinUrl);
  check('a second start writes nothing', store.migrateConfigFile(p) === false);

  fs.writeFileSync(p, JSON.stringify({ ...before, checkinUrl: 'https://example.com/our-own' }, null, 2));
  check('a custom address is never written over', store.migrateConfigFile(p) === false
    && JSON.parse(fs.readFileSync(p, 'utf8')).checkinUrl === 'https://example.com/our-own');
  check('no config.json: nothing written', store.migrateConfigFile(path.join(dir, 'none.json')) === false
    && !fs.existsSync(path.join(dir, 'none.json')));

  const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'electron-app', 'main.js'), 'utf8');
  const moved = mainSrc.indexOf('configStore.migrateConfigFile(CONFIG_PATH)');
  check('main.js moves the address at start', moved > 0);
  check('...before it reads the config for the tray and the print server',
    moved > 0 && moved < mainSrc.indexOf('const config = loadConfig() || {};\n  currentConfig = config;\n  applyLoginItemSettings(config);'));
  const wiz = fs.readFileSync(path.join(__dirname, '..', 'electron-app', 'src', 'setup-wizard.js'), 'utf8');
  check('the setup window\'s default is the church\'s page (the store\'s CHECKIN_URL, checked above)',
    /const \{ CHECKIN_URL \} = require\('\.\/config-store'\);/.test(wiz) && /checkinUrl: cfg\.checkinUrl \|\| CHECKIN_URL,/.test(wiz));
  const winDir = path.join(__dirname, '..', 'electron-app', 'static', 'window');
  const winText = fs.readdirSync(winDir).filter((n) => /\.(js|html)$/.test(n)).map((n) => fs.readFileSync(path.join(winDir, n), 'utf8')).join('\n');
  check('...and the window\'s words no longer send people to TwoTimTwo', !/TwoTimTwo's check-in page/.test(winText));
}

console.log('');
console.log(`${passed} passed, ${failed} failed`);
__suiteFinished = true;
process.exit(failed > 0 ? 1 : 0);
