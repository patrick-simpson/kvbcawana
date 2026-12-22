// Hand out shares (site/tools/shares/, owner 2026-11-23): the page's pure parts and its fences.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GIVING_OFF, byClub, confirmWords, defaultWhy, refusedNote, resultWords, batchKey } from '../tools/shares/logic.js';

test('a refused owner code says so, even after sign-in has cleared the field', () => {
  assert.equal(refusedNote(403, '1234'), 'That is not the owner\'s code.');
  assert.equal(refusedNote(403, ''), '');
  assert.equal(refusedNote(401, '1234'), '');
});

test('children by club, youngest club first, by name', () => {
  const g = byClub([
    { id: '3', first: 'Zed', last: 'A', club: 'T&T' },
    { id: '1', first: 'Ava', last: 'B', club: 'Sparks' },
    { id: '2', first: 'Ben', last: 'C', club: 'Cubbies' },
    { id: '4', first: 'Amy', last: 'D', club: 'Sparks' },
  ]);
  assert.deepEqual(g.map((x) => x.club), ['Cubbies', 'Sparks', 'T&T']);
  assert.deepEqual(g[1].kids.map((k) => k.first), ['Amy', 'Ava']);
  assert.equal(g[2].key, 'tnt');
});

test('the words: tonight\'s theme as the reason, a plain confirm, each result', () => {
  assert.equal(defaultWhy({ backwards: true }), 'Backwards Night');
  assert.equal(defaultWhy({}), 'Awana club night');
  assert.equal(confirmWords(1, 1), 'Give 1 share to 1 child? The registration system has no undo.');
  assert.equal(confirmWords(5, 3), 'Give 3 shares to 5 children? The registration system has no undo.');
  assert.equal(resultWords({ outcome: 'given', shares: 3, balance: 12 }), '+3 given · now 12');
  assert.match(resultWords({ outcome: 'unknown' }), /never tried twice/);
  assert.equal(resultWords({ outcome: 'posting' }), 'Still going: look in the registration system before giving again');
  assert.match(batchKey(), /^[0-9a-f]{24}$/);
});

test('owner only, unlisted, nothing stored: the page keeps the owner\'s code in memory', () => {
  const html = readFileSync(new URL('../tools/shares/index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../tools/shares/app.js', import.meta.url), 'utf8');
  assert.match(html, /noindex/);
  assert.doesNotMatch(app, /localStorage\.setItem|sessionStorage/);
  assert.match(app, /X-Mail-Owner/);
  const links = readFileSync(new URL('../links/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(links, /tools\/shares/);
});

test('giving is off: the page says where to give them, hides Give and does not try again', () => {
  assert.match(GIVING_OFF, /can\u2019t be given from here right now\. Give them in the registration system\.$/);
  assert.doesNotMatch(resultWords({ reason: 'giving-off' }), /try again/);
  const app = readFileSync(new URL('../tools/shares/app.js', import.meta.url), 'utf8');
  assert.match(app, /\$\('bar'\)\.hidden = givingOff\(\);/);
  // Only a busy, lost or failed answer is asked again: 409 `giving-off` is not one of them.
  assert.match(app, /res\.status !== 429 && res\.status !== 0 && res\.status !== 502\) break;/);
});

test('a Give always ends: finally resets the busy state, and All/Clear/Refresh wait for it', () => {
  const app = readFileSync(new URL('../tools/shares/app.js', import.meta.url), 'utf8');
  const give = app.slice(app.indexOf('async function give()'), app.indexOf('async function start()'));
  assert.match(give, /try \{[\s\S]*\} finally \{[\s\S]*giving = false;[\s\S]*drawBar\(\);[\s\S]*\}/);
  assert.match(app, /all\.disabled = giving/);
  assert.match(app, /\$\('reload'\)\.disabled = giving/);
  assert.match(app, /#list \.club button'\)\) b\.disabled = giving/);
});
