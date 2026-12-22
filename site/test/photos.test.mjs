// No photos (site/tools/photos/, owner 2026-12-02): the page's pure parts and its fences.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { byClub, hereTonight, readWords, shown, summaryWords } from '../tools/photos/logic.js';

const KIDS = [
  { id: '11', first: 'Ava', last: 'Stone', club: 'Trek' },
  { id: '12', first: 'Ben', last: 'Adams', club: 'Trek' },
  { id: '15', first: 'Eli', last: 'Fox', club: 'Sparks' },
];

test('by club, youngest club first, by last name', () => {
  const g = byClub(KIDS);
  assert.deepEqual(g.map((x) => x.club), ['Sparks', 'Trek']);
  assert.deepEqual(g[1].kids.map((k) => k.first), ['Ben', 'Ava']);
  assert.equal(g[1].key, 'trek');
});

test('a club, and only here tonight', () => {
  assert.deepEqual(shown(KIDS, { club: 'trek', here: null }).map((k) => k.id), ['11', '12']);
  const here = hereTonight({ kids: [
    { clubberId: 11, checkedIn: true }, { clubberId: 12, checkedIn: true, checkedOut: true }, { clubberId: 15, checkedIn: false },
  ] });
  assert.deepEqual([...here], ['11']);
  assert.deepEqual(shown(KIDS, { club: '', here }).map((k) => k.id), ['11']);
  assert.equal(hereTonight({ testDay: { today: '2026-12-03' }, kids: [] }), null);
});

test('the words', () => {
  assert.match(summaryWords({ readAt: null, waiting: true, kids: [] }, 0, { tonight: false, club: '' }), /not been read yet/);
  assert.match(summaryWords({ readAt: 'x', columns: false, kids: [] }, 0, { tonight: false, club: '' }), /no photo release column/);
  assert.equal(summaryWords({ readAt: 'x', kids: [] }, 2, { tonight: false, club: 'trek' }), '2 children enrolled are marked no photos.');
  assert.equal(summaryWords({ readAt: 'x', kids: [] }, 1, { tonight: true, club: '' }), '1 child here tonight is marked no photos.');
  assert.equal(summaryWords({ readAt: 'x', kids: [] }, 0, { tonight: false, club: 'trek' }), 'No one in this club enrolled is marked no photos.');
  const now = new Date(2026, 11, 2, 18, 0);
  assert.equal(readWords(new Date(2026, 11, 2, 14, 15).toISOString(), now), 'Roster read 2:15 PM');
  assert.equal(readWords(new Date(2026, 11, 1, 14, 15).toISOString(), now), 'Roster read Tuesday, December 1 at 2:15 PM');
});

test('the note tells the rule as it is: only a clear yes, and visitors count as no photos', () => {
  const html = readFileSync(new URL('../tools/photos/index.html', import.meta.url), 'utf8');
  assert.match(html, /Only a clear yes on the form means photos are fine\. A no, a blank or an unknown answer is on this list/);
  assert.match(html, /they count as no photos too/);
  assert.doesNotMatch(html, /blank answer is not on this list|hourly/);
});

test('the page shows at once while the list is read, and a signed-out phone is told why', () => {
  const app = readFileSync(new URL('../tools/photos/app.js', import.meta.url), 'utf8');
  const load = app.slice(app.indexOf('async function load()'), app.indexOf('async function loadTonight()'));
  assert.ok(load.indexOf("$('app').hidden = false") < load.indexOf("request('/v1/photos/no-photo')"));
  for (const m of app.matchAll(/=== 401\) \{([^}]*)\}/g)) assert.match(m[1], /SIGNED_OUT|not the passphrase/, m[0]);
});

test('signed in with the church passphrase; nothing about a child is stored on the device', () => {
  const app = readFileSync(new URL('../tools/photos/app.js', import.meta.url), 'utf8');
  const sets = [...app.matchAll(/store\.set\(([^,]+),/g)].map((m) => m[1].trim());
  assert.deepEqual(sets, ['SESSION_KEY']);
  assert.match(app, /SESSION_KEY = 'awanaSyncSession\.v1'/);
  assert.doesNotMatch(app, /innerHTML/);
  const html = readFileSync(new URL('../tools/photos/index.html', import.meta.url), 'utf8');
  assert.match(html, /noindex/);
  assert.doesNotMatch(html.replace(/<script type="module" src="\.\/app\.js"><\/script>/, ''), /<script/);
});
