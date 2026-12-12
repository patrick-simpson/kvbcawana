// The Awana store page (owner 2026-12-12; worker/src/batch.js): its pure parts, and that
// it keeps nothing about a child on the device.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { amountOk, leftWords, matching } from '../tools/store/logic.js';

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

test('nothing about a child is kept on the device: only the shared sign-in', () => {
  const app = readFileSync(new URL('../tools/store/app.js', import.meta.url), 'utf8');
  const keys = [...app.matchAll(/store\.set\(([^,]+),/g)].map((m) => m[1].trim());
  assert.deepEqual(keys, ['SESSION_KEY']);
  assert.ok(!/sessionStorage|indexedDB/.test(app));
});
