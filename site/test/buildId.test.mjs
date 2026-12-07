// The kiosk build id (site/build.mjs hashTree): the same folder must give the same id on
// Windows and Linux, so paths are hashed with forward slashes (SITE-BUG-09).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Run build.mjs's own hashTree (it is not exported, and build.mjs runs the whole site).
const build = readFileSync(new URL('../build.mjs', import.meta.url), 'utf8');
const start = build.indexOf('function hashTree(dir) {');
const end = build.indexOf('const ORIGIN =');
assert.ok(start > 0 && end > start, 'hashTree is in build.mjs');
const hashTree = new Function('createHash', 'path', 'readFileSync', 'readdirSync', 'statSync',
  `${build.slice(start, end)}\nreturn hashTree;`)(createHash, path, readFileSync, readdirSync, statSync);

test('a folder\'s build id hashes paths with forward slashes, on every system', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'build-id-'));
  try {
    mkdirSync(path.join(dir, 'sub'));
    writeFileSync(path.join(dir, 'sub', 'a.txt'), 'A');
    writeFileSync(path.join(dir, 'top.txt'), 'T');
    // Sorted walk: sub/a.txt first, then top.txt; each as path NUL bytes NUL, '/' between folders.
    const expected = createHash('sha1')
      .update('sub/a.txt').update('\0').update('A').update('\0')
      .update('top.txt').update('\0').update('T').update('\0')
      .digest('hex');
    assert.equal(hashTree(dir), expected);
    assert.match(build, /path\.relative\(dir, p\)\.split\(path\.sep\)\.join\('\/'\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
