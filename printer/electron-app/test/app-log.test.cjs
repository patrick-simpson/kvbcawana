'use strict';
// The app's own log file (src/app-log.js): small, capped, never a name, never in the way of a label.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createAppLog, formatLine } = require('../src/app-log');

const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8').replace(/\r\n/g, '\n');
function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'awana-applog-')); }
const manual = () => { const t = { fn: null }; t.set = (fn) => { t.fn = fn; return 1; }; return t; };

describe('what a line may say', () => {
  it('an error that quotes a file is its kind and place only (a made-up child name inside it is gone)', () => {
    let err;
    try { JSON.parse('{"firstName":"Zelda Testington"'); } catch (e) { err = e; }
    const line = formatLine('ERROR', ['[history] could not read', err], new Date(0));
    assert.doesNotMatch(line, /Zelda|Testington|firstName/);
    assert.match(line, /SyntaxError/);
  });

  it('the Windows user folder, a session and a passphrase are scrubbed', () => {
    const line = formatLine('INFO', ['file C:\\Users\\Pat Example\\AppData\\x.json session=abc123 Bearer tok.en-1 {"syncSession":"secretvalue"}'], new Date(0));
    assert.doesNotMatch(line, /Pat Example|abc123|tok\.en-1|secretvalue/);
  });

  it('one line each: a stack folds, a long line is cut', () => {
    const line = formatLine('WARN', ['a\nb\r\nc', 'x'.repeat(5000)], new Date(0));
    assert.equal(line.trim().split('\n').length, 1);
    assert.ok(line.length < 700);
  });
});

describe('the file', () => {
  it('collects lines, writes them together, and install() copies the console', () => {
    const dir = tmp();
    const t = manual();
    const log = createAppLog({ file: path.join(dir, 'awana.log'), setTimer: t.set });
    const seen = [];
    const fake = { log: (...a) => seen.push(a), info() {}, warn() {}, error() {} };
    log.install(fake);
    fake.log('[station]', 'ready');
    assert.deepEqual(seen, [['[station]', 'ready']], 'the console still gets it');
    assert.equal(fs.existsSync(path.join(dir, 'awana.log')), false, 'nothing written until the flush');
    t.fn();
    assert.match(fs.readFileSync(path.join(dir, 'awana.log'), 'utf8'), /INFO \[station\] ready\n$/);
  });

  it('rolls over at the cap: one older copy, never more than about 2 x the cap on disk', () => {
    const dir = tmp();
    const file = path.join(dir, 'awana.log');
    const log = createAppLog({ file, maxBytes: 2000, setTimer: () => 1 });
    for (let i = 0; i < 100; i++) { log.write('INFO', [`line ${i} ${'y'.repeat(40)}`]); log.flush(); }
    assert.ok(fs.existsSync(`${file}.1`));
    assert.ok(fs.statSync(file).size <= 2000 + 200);
    assert.ok(!fs.existsSync(`${file}.2`));
    assert.match(fs.readFileSync(file, 'utf8'), /line 99 /);
  });

  it('a disk that refuses the write never throws and the next lines still try', () => {
    const calls = [];
    const fsImpl = { statSync: () => ({ size: 0 }), appendFileSync: () => { calls.push(1); throw new Error('ENOSPC'); }, rmSync() {}, renameSync() {} };
    const log = createAppLog({ file: 'X:\\nowhere\\awana.log', fsImpl, setTimer: () => 1 });
    assert.doesNotThrow(() => { log.write('INFO', ['a']); log.flush(); log.write('INFO', ['b']); log.flush(); });
    assert.equal(calls.length, 2);
  });
});

describe('main.js', () => {
  it('starts the log before anything else prints, flushes on exit and offers "Open the log"', () => {
    assert.ok(main.indexOf('appLog.install(console)') > 0 && main.indexOf('appLog.install(console)') < main.indexOf('const CONFIG_PATH'));
    assert.match(main, /process\.on\('exit', \(\) => appLog\.flush\(\)\);/);
    assert.match(main, /appMenu\.push\(\{ label: 'Open the log', click: \(\) => openTheLog\(\) \}\);/);
  });
  it('a print computer sends the app log to the settings page, a screen its own log', () => {
    assert.match(main, /const first = roles\.print \? own\(\) : screen\(\);/);
  });
});

describe('what is sent to the Worker', () => {
  it('a sent tail holds no clubber number, while the file on the laptop keeps it', () => {
    const { readLogTail } = require('../src/log-tail');
    const dir = tmp();
    const file = path.join(dir, 'awana.log');
    const log = createAppLog({ file, setTimer: () => 1 });
    for (const l of ['[print] Name tag (clubber 101) | Cubbies | printer: D450', '[print] BARFED tag printed (clubber 102)', '[print] Shares badge (clubber 101)', '[print] Already printed (clubber 7) within 60s']) log.write('INFO', [l]);
    log.flush();
    const tail = readLogTail(file);
    assert.equal(tail.length, 4);
    assert.doesNotMatch(tail.join('\n'), /clubber|\b10[12]\b/);
    assert.match(tail[0], /\[print\] Name tag \| Cubbies \| printer: D450$/);
    assert.match(fs.readFileSync(file, 'utf8'), /clubber 101/);
    assert.match(fs.readFileSync(file, 'utf8'), /clubber 7\)/);
  });

  it('the duplicate-tag line of the job puller holds no key (night:child:generation)', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'print-server', 'job-puller.js'), 'utf8');
    assert.match(src, /already has a tag tonight/);
    assert.doesNotMatch(src, /\$\{key\} already has a tag/);
  });
});

describe('what a start says about the key to the names', () => {
  // The print server's config.js as text, on stand-ins: a start of the app, with what it writes to the console.
  const SERVER = path.join(__dirname, '..', '..', 'print-server');
  const KEY = Buffer.alloc(32, 7).toString('base64');
  function start({ inFile, inStore }) {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ printerName: 'Fake', ...(inFile ? { displayKey: inFile } : {}) }));
    const said = [];
    let key = '';
    const events = { setDisplayKey: (v) => { key = v === KEY ? v : ''; return key !== ''; }, getDisplayKeyState: () => ({ configured: key !== '', kid: 'abcd1234' }) };
    let kept = inStore ? { displayKey: inStore } : {};
    const secretStores = {
      pickSecrets: ({ displayKey }) => (displayKey ? { displayKey } : {}),
      omitSecrets: ({ displayKey: _, ...rest }) => rest,
      createSecretStore: () => ({ read: () => ({ ...kept }), write: (v) => { kept = secretStores.pickSecrets(v); return true; }, canEncrypt: () => true }),
    };
    const need = (name) => ({ '../events': events, '../security': { isSafePrinterName: () => true }, '../secret-store': secretStores, '../atomic-file': { renameWithRetrySync: fs.renameSync }, '../package.json': { version: '0.0.0' }, fs, path })[name];
    const heard = (...a) => said.push(a.join(' '));
    const config = {};
    new Function('require', 'exports', 'module', '__dirname', 'process', 'console', fs.readFileSync(path.join(SERVER, 'server', 'config.js'), 'utf8'))(
      need, config, { exports: config }, path.join(SERVER, 'server'), { env: { AWANA_DATA_DIR: dir }, platform: 'win32' }, { log: heard, warn: heard, error: heard });
    const loading = said.splice(0).filter((line) => !line.startsWith('[church]'));
    config.useSecretStorage({ safeStorage: {} });
    return { loading, after: said, sealed: key === KEY };
  }

  it('a healthy computer, whose key comes with the secret store: loaded, once, and never "UNENCRYPTED"', () => {
    const { loading, after, sealed } = start({ inStore: KEY });
    assert.deepEqual([loading, after.length, sealed], [[], 1, true]);
    assert.match(after[0], /^\[realtime\] Display key loaded \(kid abcd1234\)/);
  });

  it('no key at all is not said here (nothing is sent before the sign-in, and /health says it after); a key that is no key is', () => {
    const none = start({});
    assert.deepEqual([none.loading, none.after, none.sealed], [[], [], false]);
    const bad = start({ inFile: 'not a key' });
    assert.match(bad.loading.join(), /displayKey is INVALID/);
  });
});

describe('no log line of the app or the print server holds a name', () => {
  // The reader itself belongs to printer/scripts/test-server-helpers.cjs, which only the build runs. Here its text is cut out
  // and run on the same files: it starts nothing, and a name written into any of the folders is seen before the push.
  const PRINTER = path.join(__dirname, '..', '..');
  const suite = fs.readFileSync(path.join(PRINTER, 'scripts', 'test-server-helpers.cjs'), 'utf8').replace(/\r\n/g, '\n');
  const last = suite.indexOf("check('no log line of the print server or the app holds");
  const from = suite.lastIndexOf("  const root = path.join(__dirname, '..');\n", last);
  const to = suite.indexOf('\n', last);
  /** What its checks say with `line` added to `file`. */
  function read(file = '', line = '') {
    const wrong = [];
    const planted = { readdirSync: (d) => fs.readdirSync(d), readFileSync: (f, how) => fs.readFileSync(f, how) + (file && f === path.join(PRINTER, file) ? `\n${line}\n` : '') };
    new Function('fs', 'path', '__dirname', 'check', suite.slice(from, to))(planted, path, path.join(PRINTER, 'scripts'), (name, good, detail) => { if (!good) wrong.push(`${name}: ${detail}`); });
    return wrong;
  }

  it('today there is none', () => {
    assert.ok(from > 0 && to > from);
    assert.deepEqual(read(), []);
  });

  it('a name in any folder is seen, the app\'s own files too', () => {
    for (const file of ['electron-app/src/device-sync.js', 'electron-app/src/display/display.js', 'electron-app/main.js', 'print-server/job-puller.js', 'print-server/server/station.js']) {
      const wrong = read(file, 'log(`[x] planted ${rec.FirstName} ${rec.LastName}`);');
      assert.equal(wrong.length, 1, file);
      assert.match(wrong[0], new RegExp(`${path.basename(file)}: .*planted`));
    }
  });
});
