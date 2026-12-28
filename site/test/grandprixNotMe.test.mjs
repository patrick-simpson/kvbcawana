// The "This wasn't me" page (owner 2026-12-12; /grandprix/not-me/, the confirmation email's link):
// its link parsing, its words for every answer, the build (files, CSP, no-cache) and the sign-up
// page's quiet "already signed up" line. The Worker side is worker/test/gpnotme.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { carWords, parseHash, viewFor } from '../grandprix/not-me/notme-logic.js';
import { SIGNED_UP_WORDS } from '../grandprix/logic.js';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(SITE, p), 'utf8');
const id = 'A'.repeat(22);
const tok = 'b'.repeat(43);
const key = 'c-_'.repeat(14) + 'c';

test('the link is read from the fragment, and only a whole one', () => {
  assert.deepEqual(parseHash(`#${id}.${tok}.${key}`), { id, token: tok, key });
  assert.equal(parseHash(''), null);
  assert.equal(parseHash(`#${id}.${tok}`), null);
  assert.equal(parseHash(`#${id}.${tok}.short`), null);
  assert.equal(parseHash(`#${id}.${tok}.${key.slice(0, 42)}!`), null);
});

test('cars read as chips', () => {
  assert.equal(carWords({ n: 12, league: 'junior' }), 'Car #12 · Junior league');
  assert.equal(carWords({ n: 70, league: 'adult' }), 'Car #70 · Adult league');
  assert.equal(carWords({ n: null, league: 'senior' }), 'Car number given at check-in');
});

test('each answer has its plain words', () => {
  const open = viewFor(200, { state: 'open', cars: [{ n: 12, league: 'junior' }, { n: null, league: 'senior' }] });
  assert.equal(open.kind, 'open');
  assert.deepEqual(open.cars, ['Car #12 · Junior league', 'Car number given at check-in']);
  const done = viewFor(200, { state: 'cancelled', cars: [], mailed: 'sent', to: ['mad···@gmail.com'] });
  assert.equal(done.text, 'Cancelled');
  assert.equal(done.sub, 'We emailed your family at mad···@gmail.com and told a leader. Thank you.');
  assert.equal(viewFor(200, { state: 'cancelled', cars: [], mailed: 'failed', to: ['mad···@gmail.com'] }).sub, 'We told a leader. Thank you.');
  assert.equal(viewFor(200, { state: 'done' }).text, 'This sign-up was already cancelled. Thank you for letting us know.');
  assert.equal(viewFor(200, { state: 'gone' }).text, 'This sign-up was already cancelled.');
  assert.equal(viewFor(200, { state: 'over' }).text, 'Family race day has started, so this link no longer works. Please talk to a leader.');
  assert.equal(viewFor(404, { reason: 'not-found' }).text, 'This link does not open a sign-up.');
  assert.equal(viewFor(429, { reason: 'locked' }).text, 'Too many tries. Wait ten minutes, then open the link again.');
  for (const v of [open, done, viewFor(0, null)]) assert.doesNotMatch(JSON.stringify(v), /!/);
});

test('the page: one Cancel button, no inline script, no confirm, the fragment leaves the address', () => {
  const html = read('grandprix/not-me/index.html');
  assert.match(html, /Cancel this Grand Prix sign-up\?/);
  assert.match(html, /Tap Cancel if you didn’t sign up for this\. Your family’s details may have been filled in by someone else\./);
  assert.match(html, />Cancel this sign-up</);
  assert.match(html, /noindex/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/i);
  assert.doesNotMatch(html, /\son\w+=|<style|style=/i);
  const js = read('grandprix/not-me/notme.js');
  assert.match(js, /history\.replaceState/);
  assert.doesNotMatch(js, /confirm\(|localStorage|sessionStorage/);
  assert.match(js, /\/v1\/grandprix\/not-me/);
});

test('the build copies it and gives it the sign-up pages\' policy and no-cache', () => {
  const b = read('build.mjs');
  assert.match(b, /'grandprix', 'not-me'\), path\.join\(out, 'not-me'\)/);
  assert.match(b, /'grandprix\/not-me\/index\.html'/);
  assert.match(b, /'\/grandprix\/not-me\/'/);
  assert.match(b, /'\/grandprix\/not-me\/\*\.js'/);
  // The '/grandprix/*' rule carries the CSP and no-referrer for it.
  assert.match(b, /'\/grandprix\/\*',\s*`  Content-Security-Policy: \$\{GRANDPRIX_CSP\}`/);
});

test('the sign-up page shows one quiet line for a family already signed up', () => {
  assert.equal(SIGNED_UP_WORDS, 'This family is already signed up. Use the link in your confirmation email to add or change racers.');
  const html = read('grandprix/index.html');
  assert.match(html, /id="signed-up"[^>]*hidden/);
  const app = read('grandprix/app.js');
  assert.match(app, /res\.body\.signedUp === true/);
  assert.match(app, /function typedName\(row, k, e\) \{\s*drawSignedUp\(false\);/);
});
