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
