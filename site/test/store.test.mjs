// The Awana store page (owner 2026-12-12; worker/src/batch.js): its pure parts, and that
// it keeps nothing about a child on the device.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterLost, amountOk, leftWords, matching, tapKey, tookWords } from '../tools/store/logic.js';

const KIDS = [
  { first: 'Ava', last: 'Simpson', club: 'Sparks' },
  { first: 'Zoë', last: "O'Neil", club: 'T&T' },
  { first: 'Ben', last: 'Avery', club: 'Cubbies' },
];

test('the search box: each word starts a word of the name or club, accents ignored', () => {
  assert.deepEqual(matching(KIDS, 'av').map((k) => k.first), ['Ava', 'Ben']);
  assert.deepEqual(matching(KIDS, 'zoe').map((k) => k.first), ['Zoë']);
  assert.deepEqual(matching(KIDS, 'neil').map((k) => k.first), ['Zoë']);
  assert.deepEqual(matching(KIDS, 'ava simp').map((k) => k.first), ['Ava']);
  assert.equal(matching(KIDS, '  ').length, 3);
});

test('what may be taken off: a whole number from 1 to what is left', () => {
  assert.equal(amountOk('3', 10), 3);
  assert.equal(amountOk('11', 10), null);
  assert.equal(amountOk('0', 10), null);
  assert.equal(amountOk('1.5', 10), null);
  assert.equal(amountOk('', 10), null);
  assert.equal(leftWords(0), 'None left');
  assert.equal(leftWords(4), '4 left');
});

test('each tap has its own one-time number, in the shape the Worker takes', () => {
  const keys = new Set(Array.from({ length: 200 }, tapKey));
  assert.equal(keys.size, 200);
  for (const k of keys) assert.match(k, /^[A-Za-z0-9_-]{8,40}$/);
});

test('no answer to a tap: the page says what the child\'s number shows, never "not sent"', () => {
  assert.deepEqual(afterLost(5, 0, { spent: 5, left: 9 }), { settled: true, good: true, words: 'Took off 5. 9 left.' });
  assert.deepEqual(afterLost(-1, 5, { spent: 4, left: 10 }), { settled: true, good: true, words: 'Gave 1 back. 10 left.' });
  const no = afterLost(5, 0, { spent: 0, left: 14 });
  assert.equal(no.settled, false);
  assert.match(no.words, /did not go through\. 14 left/);
  const quiet = afterLost(5, 0, null);
  assert.equal(quiet.settled, false);
  assert.match(quiet.words, /only counts once/);
  assert.equal(tookWords(3, 0), 'Took off 3. None left.');
});

test('a tap is sent again with the same one-time number, and "Not sent" is never said', () => {
  const app = readFileSync(new URL('../tools/store/app.js', import.meta.url), 'utf8');
  assert.equal([...app.matchAll(/'\/v1\/store\/spend', \{ night, id: k\.id, amount, key \}/g)].length, 2);
  assert.ok(!/Not sent/.test(app));
});

test('the page shows at once while the list is read, and a signed-out phone is told why', () => {
  const app = readFileSync(new URL('../tools/store/app.js', import.meta.url), 'utf8');
  const load = app.slice(app.indexOf('async function load()'), app.indexOf('function draw()'));
  assert.ok(load.indexOf("$('app').hidden = false") < load.indexOf("call('/v1/store/kids')"));
  for (const m of app.matchAll(/=== 401\) \{([^}]*)\}/g)) assert.match(m[1], /SIGNED_OUT|not the passphrase/, m[0]);
  assert.match(app, /The last tap was not saved\./);
  // Signing out leaves no name and no open sheet behind.
  assert.match(app, /function showSignIn\(note = ''\) \{\n  closeSheet\(\);\n  kids = \[\];\n  \$\('list'\)\.replaceChildren\(\);/);
});

test('nothing about a child is kept on the device: only the shared sign-in', () => {
  const app = readFileSync(new URL('../tools/store/app.js', import.meta.url), 'utf8');
  const keys = [...app.matchAll(/store\.set\(([^,]+),/g)].map((m) => m[1].trim());
  assert.deepEqual(keys, ['SESSION_KEY']);
  assert.ok(!/sessionStorage|indexedDB/.test(app));
});
