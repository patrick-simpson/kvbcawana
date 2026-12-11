// The merged about page: /lobby/about.html and /journey/about.html redirect
// (301) to the lobby and Journey parts of the home page (#lobby, #journey), and
// the desk check-in (/desk) to the one check-in page (/checkin/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGE_REDIRECTS, pageRedirects } from '../lib/redirects.js';

const SITE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test('the two old about pages go permanently to their sections of the home page', () => {
  const rules = new Map(pageRedirects().map((l) => { const [from, to, code] = l.split(' '); return [from, { to, code }]; }));
  for (const [from, to] of [['/lobby/about.html', '/#lobby'], ['/lobby/about', '/#lobby'], ['/journey/about.html', '/#journey'], ['/journey/about', '/#journey']]) {
    assert.deepEqual(rules.get(from), { to, code: '301' }, from);
  }
  assert.equal(PAGE_REDIRECTS.length, 12);   // + the desk's three, the print tool's three and the Grand Prix's two
});

test('the letterhead maker\'s old address goes permanently to the Print tool (owner 2026-11-05), whose page is built', () => {
  const rules = new Map(pageRedirects().map((l) => { const [from, to, code] = l.split(' '); return [from, { to, code }]; }));
  for (const from of ['/tools/letterhead', '/tools/letterhead/', '/tools/letterhead/index.html']) assert.deepEqual(rules.get(from), { to: '/tools/print/', code: '301' }, from);
  assert.equal(existsSync(path.join(SITE, 'tools', 'letterhead')), false);
  assert.match(readFileSync(path.join(SITE, 'tools', 'print', 'index.html'), 'utf8'), /<title>Print tool/);
  const built = path.join(SITE, 'dist');
  if (!existsSync(built)) return;
  assert.equal(existsSync(path.join(built, 'tools', 'letterhead')), false, 'nothing is built at the old address, so the redirect answers');
  assert.ok(existsSync(path.join(built, 'tools', 'print', 'index.html')));
});

test('the desk check-in goes permanently to the one check-in page, and its source is gone', () => {
  const rules = new Map(pageRedirects().map((l) => { const [from, to, code] = l.split(' '); return [from, { to, code }]; }));
  for (const from of ['/desk', '/desk/', '/desk/index.html']) assert.deepEqual(rules.get(from), { to: '/checkin/', code: '301' }, from);
  assert.equal(existsSync(path.join(SITE, 'desk')), false, 'site/desk/ is merged into /checkin');
  const built = path.join(SITE, 'dist');
  if (!existsSync(built)) return; // the CI site job builds first; a bare checkout has no dist
  assert.equal(existsSync(path.join(built, 'desk')), false, 'nothing is built at /desk, so the redirect answers');
  assert.ok(existsSync(path.join(built, 'checkin', 'index.html')));
});

test('the sections they land on exist on the home page, and the old files are gone', () => {
  const read = (rel) => readFileSync(path.join(SITE, '..', rel), 'utf8');
  // The home page's night (printer/components/home/Night.tsx, owner 2026-10-16): the
  // lobby TV at 6:00 and the Journey scene at 6:30 carry the ids.
  const night = read('printer/components/home/Night.tsx');
  assert.match(night, /<figure id="lobby" /);
  assert.match(night, /<section ref=\{ref\} id="journey" /);
  assert.equal(existsSync(path.join(SITE, '..', 'lobby/public/about.html')), false);
  assert.equal(existsSync(path.join(SITE, '..', 'journey/public/about.html')), false);
});

test('site/build.mjs writes them into _redirects, and a built site has them', () => {
  assert.match(readFileSync(path.join(SITE, 'build.mjs'), 'utf8'), /\.\.\.pageRedirects\(\)/);
  const built = path.join(SITE, 'dist', '_redirects');
  if (!existsSync(built)) return; // the CI site job builds first; a bare checkout has no dist
  const lines = readFileSync(built, 'utf8').split('\n');
  for (const l of pageRedirects()) assert.ok(lines.includes(l), l);
  assert.equal(existsSync(path.join(SITE, 'dist', 'lobby', 'about.html')), false);
  assert.equal(existsSync(path.join(SITE, 'dist', 'journey', 'about.html')), false);
});

test('every old /cast address goes permanently to Cast\'s own site with its path kept (owner 2026-11-09)', async () => {
  const { CAST_HOME, CAST_REDIRECTS, castRedirects } = await import('../lib/redirects.js');
  assert.equal(CAST_HOME, 'https://cast.kvbchurch.org');
  assert.deepEqual(castRedirects(), [
    '/cast https://cast.kvbchurch.org/ 301',
    '/cast/ https://cast.kvbchurch.org/ 301',
    '/cast/* https://cast.kvbchurch.org/:splat 301',
  ]);
  assert.equal(CAST_REDIRECTS.length, 3);
  const build = readFileSync(path.join(SITE, 'build.mjs'), 'utf8');
  assert.match(build, /\.\.\.castRedirects\(\),/);
  const built = path.join(SITE, 'dist');
  if (!existsSync(built)) return;
  assert.equal(existsSync(path.join(built, 'cast')), false, 'nothing is built at /cast, so the redirect answers');
  const rules = readFileSync(path.join(built, '_redirects'), 'utf8').split('\n');
  for (const line of castRedirects()) assert.ok(rules.includes(line), line);
  // Nothing earlier in the file catches a /cast path first.
  const first = rules.findIndex((l) => l.startsWith('/cast'));
  assert.ok(rules.slice(0, first).every((l) => !/^\/(cast|\*)/.test(l)));
});
