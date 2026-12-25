// An open /checkin tab learns it is out of date (checkin-code-1): the build stamp, the
// version.json the site serves, and the rule for when the page may reload by itself.
// The rule is lifted out of phone.html and run in Node; nothing here starts a browser or a server.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import vm from 'node:vm';
import { buildCheckinPages, checkinBuildId, CHECKIN_MODULES, PHONE_PAGE } from '../checkin/checkin-page.mjs';

const src = readFileSync(PHONE_PAGE, 'utf8');
const lift = (name) => {
  const from = src.indexOf(`function ${name}(`);
  assert.ok(from > 0, name);
  return from;
};
const ctx = {};
vm.createContext(ctx);
vm.runInContext(`var RELOAD_IDLE_MS = 30 * 1000, RELOAD_BEFORE_HOUR = 17;\n${src.slice(lift('reloadMayHappen'), src.indexOf('function pageIsStill('))}`, ctx);
vm.runInContext(src.slice(lift('pageCarriesBuild'), src.indexOf('function pageIsStill(')), ctx);
const calm = { queueBusy: false, stateCount: 0, opsCount: 0, outCount: 0, sheetOpen: false, undoShowing: false, search: false, typing: false, idleMs: 60000, hour: 10 };

describe('an out-of-date check-in page', () => {
  it('both pages carry the same stamp, and it is the id the site serves', () => {
    const { index, ym, build } = buildCheckinPages();
    assert.match(build, /^[0-9a-f]{20}$/);
    for (const page of [index, ym]) assert.ok(page.includes(`<meta name="awana-build" content="${build}">`));
    assert.match(readFileSync(new URL('../build.mjs', import.meta.url), 'utf8'), /'version\.json'\), JSON\.stringify\(\{ build \}\)/);
  });

  it('both pages preload the four modules the page imports, and only those', () => {
    const { index, ym } = buildCheckinPages();
    for (const page of [index, ym]) {
      const head = page.slice(0, page.indexOf('</head>'));
      const preloaded = [...head.matchAll(/<link rel="modulepreload" href="\/checkin\/([^"]+)">/g)].map((m) => m[1]).sort();
      const imported = [...page.matchAll(/import\('\/checkin\/([^']+)'\)/g)].map((m) => m[1]).sort();
      assert.deepEqual(preloaded, Object.keys(CHECKIN_MODULES).sort());
      assert.deepEqual(preloaded, imported);
    }
  });

  it('the id moves when the page or one of its modules changes, and not otherwise', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'checkin-build-'));
    try {
      const file = path.join(dir, 'm.js');
      writeFileSync(file, 'one');
      const a = checkinBuildId('page', { 'm.js': file });
      assert.equal(checkinBuildId('page', { 'm.js': file }), a);
      assert.notEqual(checkinBuildId('page two', { 'm.js': file }), a);
      writeFileSync(file, 'two');
      assert.notEqual(checkinBuildId('page', { 'm.js': file }), a);
      // Windows line ends do not change it
      writeFileSync(file, 'one\r\nmore');
      const crlf = checkinBuildId('page', { 'm.js': file });
      writeFileSync(file, 'one\nmore');
      assert.equal(checkinBuildId('page', { 'm.js': file }), crlf);
    } finally { rmSync(dir, { recursive: true, force: true }); }
    assert.ok(Object.keys(CHECKIN_MODULES).length >= 4);
  });

  it('reloads by itself only when nothing is waiting, it is quiet, and it is before 5 pm', () => {
    assert.equal(ctx.reloadMayHappen(calm), true);
    for (const [field, value] of [['queueBusy', true], ['stateCount', 1], ['opsCount', 1], ['outCount', 2], ['sheetOpen', true], ['undoShowing', true],
      ['search', true], ['typing', true], ['idleMs', 29000], ['hour', 17], ['hour', 21]]) {
      assert.equal(ctx.reloadMayHappen({ ...calm, [field]: value }), false, `${field}=${value}`);
    }
    assert.equal(ctx.reloadMayHappen({ ...calm, hour: 16 }), true);
  });

  it('the page reloads by itself only once the page the edge serves carries the new stamp', () => {
    assert.equal(ctx.pageCarriesBuild('<head><meta name="awana-build" content="abc123"></head>', 'abc123'), true);
    assert.equal(ctx.pageCarriesBuild('<head><meta name="awana-build" content="old000"></head>', 'abc123'), false);
    assert.equal(ctx.pageCarriesBuild('', 'abc123'), false);
    assert.equal(ctx.pageCarriesBuild(null, 'abc123'), false);
    assert.equal(ctx.pageCarriesBuild('<meta name="awana-build" content="abc123">', ''), false);
    // every self-reload goes through the guard; only the Reload button reloads directly
    assert.equal((src.match(/reloadNow\(\)/g) || []).length, 2, 'its definition and the guarded call; the button passes it as a handler');
    assert.match(src, /fetch\('\/checkin\/\?awanaBuild=' \+ Date\.now\(\), \{ cache: 'no-store' \}\)/);
  });

  it('asks only when it has a stamp, never touches the print app\'s own copy, and offers a Reload button', () => {
    assert.match(src, /if \(!mine \|\| !window\.fetch\) return;/);
    assert.match(src, /id="reload-btn"/);
    assert.ok(!/awana-build/.test(src.split('<body')[0]), 'phone.html itself carries no stamp: only the site adds one');
  });
});
