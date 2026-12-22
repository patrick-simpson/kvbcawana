// The Awana store page (owner 2026-12-12; worker/src/batch.js): its pure parts, and that
// it keeps nothing about a child on the device.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { alreadyWords, amountOk, leftWords, lost, matching, noAnswerWords, openTaps, sendTap, tapKey, tookWords } from '../tools/store/logic.js';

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

/** A stand-in for the Worker's rule (batch.js storeSpend): a number counts once. */
function service(start) {
  const seen = new Set();
  const s = {
    spent: 0, sends: 0,
    take(amount, key) {
      if (seen.has(key)) return { status: 200, repeat: true, left: start - s.spent };
      seen.add(key); s.spent += amount;
      return { status: 200, left: start - s.spent };
    },
  };
  return s;
}
const NO_ANSWER = { status: 0 };
const noWait = async () => {};
/** One press, as app.js spend() does it. @param {(key: string) => any} answer */
async function press(taps, amount, answer) {
  const { key, again } = taps.next('1', amount);
  const { res } = await sendTap(async () => answer(key), noWait, () => {});
  if (lost(res)) { taps.unanswered('1', amount, key); return noAnswerWords(amount); }
  taps.answered('1');
  return again && res.repeat ? alreadyWords(amount, res.left) : tookWords(amount, res.left);
}

test('an answer lost once: sent again with the same number, taken once', async () => {
  const s = service(14), taps = openTaps();
  const words = await press(taps, 5, (key) => { s.sends += 1; const r = s.take(5, key); return s.sends === 1 ? NO_ANSWER : r; });
  assert.equal(words, 'Took off 5. 9 left.');
  assert.deepEqual([s.sends, s.spent], [2, 5]);
});

test('no answer at all, then the list is read again: the next purchase is a new one and counts', async () => {
  const s = service(14), taps = openTaps();
  const words = await press(taps, 5, (key) => { s.take(5, key); return NO_ANSWER; });
  assert.match(words, /^No answer yet\..*Take off 5 again\. It only counts once\.$/);
  taps.reading()();
  assert.equal(await press(taps, 5, (key) => s.take(5, key)), 'Took off 5. 4 left.');
  assert.equal(s.spent, 10);
});

test('no answer at all, and the same tap again without a new list: once only, and the page says so', async () => {
  const s = service(14), taps = openTaps();
  await press(taps, 5, (key) => { s.take(5, key); return NO_ANSWER; });
  assert.equal(await press(taps, 5, (key) => s.take(5, key)), 'The last tap did count, so nothing more came off. 9 left.');
  assert.equal(s.spent, 5);
  assert.equal(await press(taps, 5, (key) => s.take(5, key)), 'Took off 5. 4 left.');
  assert.equal(alreadyWords(-1, 10), 'The last tap did count, so nothing more went back. 10 left.');
});

test('a list asked for before the tap does not end it', () => {
  const taps = openTaps();
  const read = taps.reading();
  const { key } = taps.next('1', 5);
  taps.unanswered('1', 5, key);
  read();
  assert.deepEqual(taps.next('1', 5), { key, again: true });
  assert.equal(taps.next('1', 3).again, false);
});

test('another helper took the same amount meanwhile: a tap that never arrived is not called done', async () => {
  const s = service(20), taps = openTaps();
  s.take(5, 'the-other-helper');
  assert.match(await press(taps, 5, () => NO_ANSWER), /^No answer yet\./);
  assert.equal(await press(taps, 5, (key) => s.take(5, key)), 'Took off 5. 10 left.');
  assert.equal(s.spent, 10);
});

test('the page sends every tap this way, believes only its answer, and never says "Not sent"', () => {
  const app = readFileSync(new URL('../tools/store/app.js', import.meta.url), 'utf8');
  assert.match(app, /sendTap\(\(\) => call\('\/v1\/store\/spend', \{ night, id, amount, key \}, TAP_TIMEOUT_MS\)/);
  assert.equal(app.split("'/v1/store/spend'").length, 2);
  assert.equal(app.split("'/v1/store/kids'").length, 2);   // read by load() only: a total is never taken as proof
  const load = app.slice(app.indexOf('async function load()'), app.indexOf('function draw()'));
  assert.ok(load.indexOf('taps.reading()') < load.indexOf("call('/v1/store/kids')"));
  assert.ok(load.indexOf('listRead();') > load.indexOf('kids = res.body.kids'));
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
