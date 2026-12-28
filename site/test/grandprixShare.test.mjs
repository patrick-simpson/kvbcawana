// The Grand Prix share preview (owner 2026-12-12; site/grandprix/share.mjs): the Open Graph and
// Twitter tags on both pages, the pictures there, at the size the tags say and small, served for
// good, and the page's policy still allowing its own pictures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SHARE_DESCRIPTION, SHARE_IMAGES, SHARE_ORIGIN, SHARE_PATH, SHARE_TITLE, shareMeta, withShareMeta } from '../grandprix/share.mjs';
import { publicPagePolicy } from '../lib/securityHeaders.js';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(SITE, 'dist');

/** A JPEG's width and height from its first SOF marker. @param {Buffer} b */
function jpegSize(b) {
  assert.equal(b.readUInt16BE(0), 0xffd8, 'a JPEG');
  let i = 2;
  while (i < b.length) {
    assert.equal(b[i], 0xff);
    const m = b[i + 1];
    const len = b.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  throw new Error('no SOF');
}

/** Every <meta property|name content> of a page. @param {string} html */
function metas(html) {
  const out = [];
  for (const m of html.matchAll(/<meta (property|name)="([^"]+)" content="([^"]*)">/g)) out.push([m[2], m[3]]);
  return out;
}
const one = (list, key) => list.filter(([k]) => k === key).map(([, v]) => v);

test('the words the owner asked for, plain, with no " · "', () => {
  assert.equal(SHARE_TITLE, 'Awana Grand Prix 2027 sign-up');
  assert.equal(SHARE_DESCRIPTION, 'Family race day is Saturday, March 20th, at 2:00 p.m. at Kennebec Valley Baptist Church. Sign up by February 27th.');
  assert.ok(!shareMeta('/grandprix/').includes(' · '));
});

test('the tags: Open Graph and a large Twitter card, absolute https addresses', () => {
  for (const page of ['/grandprix/', '/grandprix/faq/']) {
    const list = metas(shareMeta(page));
    assert.deepEqual(one(list, 'og:type'), ['website']);
    assert.deepEqual(one(list, 'og:title'), [SHARE_TITLE]);
    assert.deepEqual(one(list, 'og:description'), [SHARE_DESCRIPTION]);
    assert.deepEqual(one(list, 'og:url'), [`https://awana.kvbchurch.org${page}`]);
    assert.deepEqual(one(list, 'twitter:card'), ['summary_large_image']);
    const images = one(list, 'og:image');
    assert.deepEqual(images, SHARE_IMAGES.map((im) => `https://awana.kvbchurch.org/grandprix/share/${im.file}`));
    assert.deepEqual(one(list, 'og:image:width'), ['1200', '1200']);
    assert.deepEqual(one(list, 'og:image:height'), ['630', '1200']);
    assert.deepEqual(one(list, 'twitter:image'), [images[0]]);
    for (const [, v] of list) if (/^https?:/.test(v)) assert.ok(v.startsWith(`${SHARE_ORIGIN}/`), v);
  }
  const html = withShareMeta('<html><head><title>x</title></head><body></body></html>', '/grandprix/');
  assert.ok(html.indexOf('og:title') < html.indexOf('</head>'));
});

test('the pictures: there, the size the tags say, under 300 KB', () => {
  for (const im of SHARE_IMAGES) {
    const f = path.join(SITE, 'grandprix', 'share', im.file);
    assert.ok(existsSync(f), im.file);
    assert.ok(statSync(f).size < 300 * 1024, `${im.file} is ${statSync(f).size} bytes`);
    assert.deepEqual(jpegSize(readFileSync(f)), { width: im.width, height: im.height });
  }
  assert.match(publicPagePolicy({ origin: 'https://awana.kvbchurch.org' }), /img-src 'self'/);
});

test('the build: both pages carry the tags, the pictures are copied and kept for good', { skip: !existsSync(path.join(DIST, 'grandprix', 'index.html')) && 'site/dist is not built' }, () => {
  for (const [file, page] of [['index.html', '/grandprix/'], ['faq/index.html', '/grandprix/faq/']]) {
    const html = readFileSync(path.join(DIST, 'grandprix', file), 'utf8');
    const head = html.slice(0, html.indexOf('</head>'));
    const list = metas(head);
    assert.deepEqual(one(list, 'og:url'), [`https://awana.kvbchurch.org${page}`], file);
    assert.deepEqual(one(list, 'twitter:card'), ['summary_large_image'], file);
    assert.equal(one(list, 'og:image').length, 2, file);
  }
  for (const im of SHARE_IMAGES) {
    const f = path.join(DIST, 'grandprix', 'share', im.file);
    assert.deepEqual(jpegSize(readFileSync(f)), { width: im.width, height: im.height });
  }
  const headers = readFileSync(path.join(DIST, '_headers'), 'utf8');
  const at = headers.indexOf(`\n${SHARE_PATH}*\n`);
  assert.ok(at > 0, 'a rule for the pictures');
  const rule = headers.slice(at + 1, headers.indexOf('\n/', at + 1));
  assert.match(rule, /Cache-Control: public, max-age=31536000, immutable/);
  // No other rule that matches the pictures says no-cache (Pages would join the two).
  const blocks = headers.split(/\n(?=\/)/);
  for (const b of blocks) {
    const [pat] = b.split('\n');
    if (!b.includes('Cache-Control: no-cache')) continue;
    const re = new RegExp(`^${pat.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
    assert.ok(!re.test(`${SHARE_PATH}${SHARE_IMAGES[0].file}`), `${pat} would add no-cache to the pictures`);
  }
  // The page itself and its scripts stay no-cache.
  assert.match(headers, /\n\/grandprix\/\n {2}Cache-Control: no-cache/);
  assert.match(headers, /\n\/grandprix\/\*\.js\n {2}Cache-Control: no-cache/);
});
