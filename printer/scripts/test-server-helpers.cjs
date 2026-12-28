#!/usr/bin/env node
// Tests for the print server's CSV / roster helpers — plain Node, zero deps.
// The fixture header is the VERBATIM header line of TwoTimTwo's real
// /clubber/csv export (captured 2026-07-26 from kvbchurch.twotimtwo.com,
// documented in docs/TWOTIMTWO.md). If TwoTimTwo renames a column, update the
// fixture here AND the HEADER_MAP in print-server/server.js together.
//
// Run: npm run test:server   (or: node scripts/test-server-helpers.cjs)

'use strict';

// A crashed suite must FAIL, not pass: server.js's uncaughtException handler
// (a production never-crash feature) can swallow a test-time crash, letting
// the event loop drain and the process exit 0 without a summary ever printing.
// If we reach 'exit' with code 0 and the suite never declared itself finished,
// force red. (Found the hard way: a ReferenceError mid-suite passed CI.)
require('./print-safety.cjs');   // FIRST: no test ever prints on a real printer (owner 2026-12-11)
let __suiteFinished = false;
process.on('exit', (code) => {
  if (code === 0 && !__suiteFinished) {
    console.error('\u2717 Test suite terminated before completing (crash swallowed?) \u2014 failing.');
    process.exitCode = 1;
  }
});


const fs = require('fs');
const path = require('path');

const {
  parseCSV, normalizeHeader, findClubberIn, parseNoPhoto, noPhotoFor,
  parseYesRelease, rosterConsentSummary, consentWarningFor,
  parseAllergies, isSafePrinterName,
  effectiveHandbookGroup, reportEntryIdentityKey,
  tonightCheckins, computeTonightStats, isNonCheckinRow, splitFullName,
  trophyBandFor, TROPHY_BAND_MAX,
  lateGoToLine, scheduleRowFor, DEFAULT_SCHEDULE, applySavedConfig,
  recapEntriesForTonight, calendarDaysBetween, isNewerVersion,
} = require(path.join(__dirname, '..', 'print-server', 'server.js'));

const feeds = require(path.join(__dirname, '..', 'print-server', 'feeds.js'));

let passed = 0;
let failed = 0;

function check(name, cond, detail) {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.error(`  ✗ ${name}${detail ? ' — ' + detail : ''}`);
  }
}

function arrEq(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// ── Fixture: the real export format ──────────────────────────────────────────
// Verbatim header (66 columns, trailing comma = empty last column, and one
// column name TwoTimTwo itself truncates to "Alt Primary Phone SMS (Te...").
const REAL_HEADER = '"Clubber ID","Inactive","First Name","Last Name","Gender","Grade","Club","Group","Color","Handbook Group","Birthdate","Shirt Size","New to Awana?","Has an Awana vest?","Invited by","Completed Handbooks","Notes","Clubber Created","Clubber Last Updated","# payments","Med Release?","Share Balance","Book","Doctor Name","Doctor Phone","Payments total","Rate","Parent/Guardian#1","Parent/Guardian#2","Address1","Address2","City","State","Zip","Alt Address1","Alt Address2","Alt City","Alt State","Alt Zip","Primary Phone","Primary Phone Type","Primary Phone SMS (Text)?","Alt Phone","Alt Phone Type","Alt Phone SMS (Text)?","3rd Phone","3rd Phone Type","3rd Phone SMS (Text)?","Alt Primary Phone","Alt Primary Phone Type","Alt Primary Phone SMS (Te...","Alt Phone#2","Alt Phone#2 Type","Alt Phone#2 SMS (Text)?","Alt Phone#3","Alt Phone#3 Type","Alt Phone#3 SMS (Text)?","Emergency Contact","Others Pickup","Church","Email","Alt Email","GrandPrix Type","Photo Release?","Leader Notes",';

const HEADER_COLS = REAL_HEADER.match(/"[^"]*"/g).map(s => s.slice(1, -1)).concat(['']);

function realRow(values) {
  return HEADER_COLS.map(col => {
    const v = values[col] !== undefined ? values[col] : '';
    return '"' + String(v).replace(/"/g, '""') + '"';
  }).join(',');
}

// Three fake kids exercising the family/consent edge cases:
//  - Amy Zephyr + Ben Orchard: same primary phone, different last names
//    (blended family) — MUST group together.
//  - Cal Zephyr: same last name as Amy but a different phone/household —
//    MUST NOT group with her.
//  - Amy: "Med Release?"=n, "Photo Release?"=y → no-photo flag. An explicit
//    "no" in EITHER column must flag: KVB's real export records the media
//    release under "Med Release?" and never fills "Photo Release?", so a
//    photo-column-wins rule dropped the flag for every no-photo child.
//  - Ben: "Photo Release?"=n → no-photo flag.
const FIXTURE = [
  REAL_HEADER,
  realRow({
    'Clubber ID': '101', 'First Name': 'Amy', 'Last Name': 'Zephyr',
    'Gender': 'F', 'Grade': 'Grade 2 (Sparks)', 'Club': 'Sparks ',
    'Handbook Group': 'Flight 3:16', 'Birthdate': '2018-05-15',
    'Notes': 'Peanut allergy\nline two of notes, with "quotes"',
    'Med Release?': 'n', 'Photo Release?': 'y', 'Share Balance': '12',
    'Parent/Guardian#1': 'Pat Zephyr', 'Address1': '1 Elm St',
    'Primary Phone': '(207) 555-0101',
  }),
  realRow({
    'Clubber ID': '102', 'First Name': 'Ben', 'Last Name': 'Orchard',
    'Gender': 'M', 'Grade': 'Grade 5 (T&T)', 'Club': 'T&T ',
    'Med Release?': 'y', 'Photo Release?': 'n',
    'Parent/Guardian#1': 'Pat Zephyr', 'Address1': '1 Elm St',
    'Primary Phone': '207-555-0101',
  }),
  realRow({
    'Clubber ID': '103', 'First Name': 'Cal', 'Last Name': 'Zephyr',
    'Gender': 'M', 'Grade': 'Grade 3 (T&T)', 'Club': 'T&T ',
    'Parent/Guardian#1': 'Robin Zephyr', 'Address1': '9 Oak Ave',
    'Primary Phone': '(207) 555-0999',
  }),
  'Clubber Count=3',
  '',
  'FILTER,VALUE',
  '',
].join('\n');

console.log('normalizeHeader — real TwoTimTwo column names');
{
  check('"Med Release?" → MedRelease', normalizeHeader('Med Release?') === 'MedRelease');
  check('"Photo Release?" → PhotoRelease', normalizeHeader('Photo Release?') === 'PhotoRelease');
  check('"Share Balance" → ShareBalance', normalizeHeader('Share Balance') === 'ShareBalance');
  check('"Clubber ID" → ClubberID', normalizeHeader('Clubber ID') === 'ClubberID');
  check('"Leader Notes" → LeaderNotes', normalizeHeader('Leader Notes') === 'LeaderNotes');
  check('"First Name" → FirstName', normalizeHeader('First Name') === 'FirstName');
  check('unknown headers pass through', normalizeHeader('GrandPrix Type') === 'GrandPrix Type');
}

console.log('parseCSV — real export shape');
{
  const rows = parseCSV(FIXTURE);
  check('parses exactly 3 clubbers (footer lines ignored)', rows.length === 3,
    `got ${rows.length}`);
  const amy = rows[0];
  check('FirstName parsed', amy.FirstName === 'Amy');
  check('multi-line quoted Notes preserved',
    /Peanut allergy\nline two of notes, with "quotes"/.test(amy.Notes || ''),
    JSON.stringify(amy.Notes));
  check('MedRelease captured from "Med Release?"', amy.MedRelease === 'n');
  check('PhotoRelease captured from "Photo Release?"', amy.PhotoRelease === 'y');
  check('ShareBalance captured', amy.ShareBalance === '12');

  const bom = parseCSV('﻿' + FIXTURE);
  check('UTF-8 BOM stripped', bom.length === 3 && bom[0].FirstName === 'Amy');
}

console.log('noPhotoFor — only a clear yes allows photos; a no in either column flags');
{
  const rows = parseCSV(FIXTURE);
  const amy = rows[0], ben = rows[1], cal = rows[2];
  // Tests the REAL noPhotoFor: OR of both columns, never a precedence
  // chain — a blank-but-present "Photo Release?" column must not eat an
  // explicit "no" recorded under "Med Release?" (KVB's real export shape).
  check('Amy (med=n, photo=y) → no-photo flag', noPhotoFor(amy) === true);
  check('Ben (med=y, photo=n) → no-photo flag', noPhotoFor(ben) === true);
  // Owner 2026-12-16: "If a child has unknown for their media release, that
  // should be assumed no" (blank counts as unknown).
  check('Cal (both blank) → no-photo flag', noPhotoFor(cal) === true);
  const with2 = (med, photo) => Object.assign({}, cal, { MedRelease: med, PhotoRelease: photo });
  check('med=y, photo blank → photos allowed (KVB\'s real export shape)', noPhotoFor(with2('y', '')) === false);
  check('med blank, photo=yes → photos allowed', noPhotoFor(with2('', 'Yes')) === false);
  ['?', 'unknown', 'Unknown', 'pending', 'N/A', 'TBD', 'maybe', 'Form B', 'see notes']
    .forEach(v => check(`med=${JSON.stringify(v)} → no-photo flag`, noPhotoFor(with2(v, '')) === true));
  // A yes word with anything but a date, a mark or another yes word beside it is not a clear yes (IP-20261223-02).
  ['on file - declined', 'received - refused', 'Yes/No', 'yes?', 'Yes, no', 'Y/N', 'Yes, not online', 'on file - see mom']
    .forEach(v => check(`med=${JSON.stringify(v)} → no-photo flag`, noPhotoFor(with2(v, '')) === true));
  ['Yes.', 'Yes - signed', 'Yes, on file', 'Signed 9/1/2026', 'Yes (2026-09-01)', 'received Sept 3, 2026']
    .forEach(v => check(`med=${JSON.stringify(v)} → photos allowed`, noPhotoFor(with2(v, '')) === false));
  // Words that take nothing back may stand beside the yes; one that narrows it, a name or "1/0" may not.
  ['Yes 2026/2027', 'Yes 8/2026', 'Signed by mom 9/1', 'Approved 9/1/2026 by mom', 'Yes, form on file', 'Yes - all media', 'Yes, photos ok', 'Yes please', 'Signed 9/1/2026 6:30 PM', '1.0']
    .forEach(v => check(`med=${JSON.stringify(v)} → photos allowed`, noPhotoFor(with2(v, '')) === false));
  ['yes 1/0', 'yes 00/00/0000', 'Yes, photos by mom', 'Yes only group photos', 'Yes - all but website', 'Yes to photos, no names', 'Yes until 2025', 'Yes - ask dad',
    '1/2026', '1-2026', '1 Sept', '1-Sep-2026', 'Received by mom']
    .forEach(v => check(`med=${JSON.stringify(v)} → no-photo flag`, noPhotoFor(with2(v, '')) === true));
  check('a yes and a no → the no wins', noPhotoFor(with2('Yes', 'No photos')) === true);
  check('a yes and an "on file - declined" → the no wins', noPhotoFor(with2('y', 'on file - declined')) === true);
  // Anything but a clear yes or no answer takes the other column's yes away, in words nobody listed too (IP-20261223-02).
  ['mom said no', 'yes (dad says no)', 'Yes for med, no for photo', 'never', 'Absolutely not', 'Mom says never', 'Yes but no Facebook', 'yes to med. Photo: n',
    'Dad objects', 'permission revoked 9/1', 'Mom doesn\u2019t want photos', 'she cannot be photographed', 'please dont', 'Yes w/o photos', 'Yes, no restrictions but never online', 'Definitely no',
    'keep her off the website', 'leave him out of photos', 'please skip photos', 'medical only', 'yes medical only', 'private', 'stop', 'nooo', 'aint allowed', 'Y/N', 'X', '\u274C', 'see mom', 'Signed by Noah', 'Form B']
    .forEach(v => check(`photo=Yes, med=${JSON.stringify(v)} → the no wins`, noPhotoFor(with2(v, 'Yes')) === true && noPhotoFor(with2('y', v)) === true));
  ['Yes, no restrictions', 'Yes without restrictions', 'Yes, no problem', 'Yes no meds', 'No meds', 'no known allergies', 'no changes', 'n/a', '-', 'unknown']
    .forEach(v => check(`photo=Yes, med=${JSON.stringify(v)} → photos allowed`, noPhotoFor(with2(v, 'Yes')) === false));
  check('no release columns at all → no-photo flag', noPhotoFor({ FirstName: 'Cal' }) === true);
  check('no roster record → flagged (a walk-in has no yes on file, owner 2026-12-16)', noPhotoFor(null) === true);
  check('legacy single-column fallback still works', parseNoPhoto('No') === true);
}

console.log('parseNoPhoto — every spelling of "the family said no" flags; unknowns never do');
{
  // TwoTimTwo has changed this column's shape once already without notice
  // (v5.8.2). A consent flag fails toward protection, so a word, a word with a
  // note, or a volunteer's phrase all flag; blank / "?" / "N/A" never do.
  ['n', 'N', 'no', 'No', 'NO ', 'false', '0', 'Declined', 'declined - see mom',
   'Not signed', 'Unsigned', 'Opt out', 'opted-out', 'No photos please', 'no pics',
   'N (9/1/26)', 'Do not photograph', 'Denied', 'Refused', 'Not on file', 'None']
    .forEach(v => check(`flags ${JSON.stringify(v)}`, parseNoPhoto(v) === true));
  ['on file - declined', 'received - refused', 'Yes, withheld']
    .forEach(v => check(`flags ${JSON.stringify(v)}`, parseNoPhoto(v) === true));
  ['y', 'Y', 'yes', 'Yes', 'true', '1', '', '?', 'N/A', 'na', 'NA', 'unknown', 'pending',
   'Signed', 'Signed 9/1/2026', 'Yes - all media', 'Nora', 'Nathan', 'Not sure', 'Needs form', 'new', null, undefined]
    .forEach(v => check(`does not flag ${JSON.stringify(v)}`, parseNoPhoto(v) === false));
  check('parseYesRelease reads a clear yes', parseYesRelease('Yes') && parseYesRelease('y') && parseYesRelease('Signed 9/1/2026'));
  check('parseYesRelease is not fooled by a no or a blank', !parseYesRelease('No') && !parseYesRelease('') && !parseYesRelease('?'));
}

console.log('normalizeHeader — a renamed consent column still lands on its key');
{
  check('"Photo/Video Release?" → PhotoRelease', normalizeHeader('Photo/Video Release?') === 'PhotoRelease');
  check('"Photo Release (Y/N)" → PhotoRelease', normalizeHeader('Photo Release (Y/N)') === 'PhotoRelease');
  check('"Media Consent" → PhotoRelease', normalizeHeader('Media Consent') === 'PhotoRelease');
  check('"Medical Release Signed?" → MedRelease', normalizeHeader('Medical Release Signed?') === 'MedRelease');
  check('"Release Notes" is left alone', normalizeHeader('Release Notes') === 'Release Notes');
}

console.log('rosterConsentSummary — the dashboard readout for "no camera icons"');
{
  const rows = parseCSV(FIXTURE);
  const sum = rosterConsentSummary(rows);
  check('sees both columns', sum.hasMedColumn && sum.hasPhotoColumn);
  check('counts every row', sum.total === 3);
  check('flags Amy, Ben and Cal (blank counts as no)', sum.flagged === 3, `got ${sum.flagged}`);
  check('tallies Med values', sum.medValues.n === 1 && sum.medValues.y === 1 && sum.medValues[''] === 1, JSON.stringify(sum.medValues));
  check('no unrecognized values in a y/n roster', sum.unrecognized.length === 0);
  const healthy = rows.map((r, i) => i === 2 ? Object.assign({}, r, { MedRelease: 'y' }) : r);
  check('healthy roster → no warning', consentWarningFor(rosterConsentSummary(healthy)) === null);

  // The failure this exists for: an export whose values this app cannot read.
  const odd = rows.map(r => Object.assign({}, r, { MedRelease: 'Form B', PhotoRelease: 'Form B' }));
  const oddSum = rosterConsentSummary(odd);
  check('odd spelling flags everyone (unknown counts as no)', oddSum.flagged === 3);
  check('odd spelling is listed', oddSum.unrecognized.length === 1 && oddSum.unrecognized[0] === 'Form B', JSON.stringify(oddSum.unrecognized));
  const msg = consentWarningFor(oddSum);
  check('odd spelling → warning quoting the value', /"Form B"/.test(msg || ''), msg);
  check('odd spelling → says every child prints with the camera', /Every child prints with the no-photo camera/.test(msg || ''), msg);
  check('warning carries no names', !/Amy|Ben|Cal|Zephyr/.test(msg || ''));

  // Columns missing altogether.
  const bare = rows.map(r => { const c = Object.assign({}, r); delete c.MedRelease; delete c.PhotoRelease; return c; });
  check('missing columns → warning', /no "Med Release\?" or "Photo Release\?" column, so every name tag carries the no-photo camera/.test(consentWarningFor(rosterConsentSummary(bare)) || ''));
  // Mixed: some children flag, but most cells are unreadable → still warn.
  const mixed = rows.map((r, i) => Object.assign({}, r, { MedRelease: ['No', 'Yes', 'Form B'][i], PhotoRelease: ['Form B', '', 'Form B'][i] }));
  const mixedMsg = consentWarningFor(rosterConsentSummary(mixed));
  check('mostly-unreadable roster warns even with a flag', /not recognized as yes or no/.test(mixedMsg || ''), mixedMsg);
  check('…and says those children print WITH the camera', /print WITH the no-photo camera/.test(mixedMsg || ''), mixedMsg);
  // One stray note on an otherwise clean roster stays quiet.
  const stray = rows.map((r, i) => Object.assign({}, r, { MedRelease: i === 0 ? 'No' : 'Yes', PhotoRelease: i === 2 ? 'see notes' : 'Yes' }));
  check('one stray value on a readable roster → no warning', consentWarningFor(rosterConsentSummary(stray)) === null);
  // Blank everywhere (owner 2026-12-16: unknown counts as no) puts the camera on
  // every tag, and that is worth saying out loud.
  const blank = rows.map(r => Object.assign({}, r, { MedRelease: '', PhotoRelease: '' }));
  const blankSum = rosterConsentSummary(blank);
  check('all blank → everyone flagged', blankSum.flagged === 3);
  check('all blank → warning', /Every child prints with the no-photo camera/.test(consentWarningFor(blankSum) || ''));
  const allYes = rows.map(r => Object.assign({}, r, { MedRelease: 'y', PhotoRelease: '' }));
  check('every child a yes → nobody flagged, no warning', rosterConsentSummary(allYes).flagged === 0 && consentWarningFor(rosterConsentSummary(allYes)) === null);
  check('empty roster → no warning', consentWarningFor(rosterConsentSummary([])) === null);
}

console.log('findClubberIn — id-first lookup');
{
  const rows = parseCSV(FIXTURE);
  check('exact ClubberID match wins over name',
    findClubberIn(rows, 'Wrong', 'Name', '102').FirstName === 'Ben');
  check('numeric clubberId accepted', findClubberIn(rows, '', '', 101).FirstName === 'Amy');
  check('unknown id falls back to name match',
    findClubberIn(rows, 'amy ', ' ZEPHYR', '999').ClubberID === '101');
  check('no id, name matches case-insensitively',
    findClubberIn(rows, 'cal', 'zephyr', null).ClubberID === '103');
  check('nothing matches → null', findClubberIn(rows, 'Zoe', 'Nobody', '') === null);
  check('empty everything → null', findClubberIn(rows, '', '', '') === null);
}

console.log('parseAllergies — negation-aware, biased toward flagging a real allergy');
{
  // Bias under test: only a clear "no" suppresses. Anything hedged/ambiguous
  // still flags — a missed real allergy is far worse than an extra icon on the
  // label. The full table is test-allergies.cjs.
  check('"no allergies" → none', arrEq(parseAllergies('no allergies'), []));
  check('"no known food allergies" → none', arrEq(parseAllergies('no known food allergies'), []));
  check('"loves coloring" → none (bare "color" no longer triggers DYE)',
    arrEq(parseAllergies('loves coloring'), []));
  check('"peanut allergy" → nuts', arrEq(parseAllergies('peanut allergy'), ['NUTS']));
  check('"allergic to milk, not eggs" → dairy only (negated clause dropped, other clause unaffected)',
    arrEq(parseAllergies('allergic to milk, not eggs'), ['DAIRY']));
  check('"red 40 sensitivity" → dye', arrEq(parseAllergies('red 40 sensitivity'), ['DYE']));

  // REGRESSION GUARD: a negation is very often followed by the real allergy as
  // an exception. Suppressing the whole clause silently DROPPED these, which is
  // the one direction this parser must never fail in.
  check('"no known allergies except peanuts" → nuts (exception after negation)',
    arrEq(parseAllergies('no known allergies except peanuts'), ['NUTS']));
  check('"no allergies but severe peanut reaction" → nuts',
    arrEq(parseAllergies('no allergies but severe peanut reaction'), ['NUTS']));
  check('"none other than dairy" → dairy',
    arrEq(parseAllergies('none other than dairy'), ['DAIRY']));
  check('"not allergic to nuts but is allergic to eggs" → egg only',
    arrEq(parseAllergies('not allergic to nuts but is allergic to eggs'), ['EGG']));
  // A plain "no nuts" is a parent asking us to keep them away (owner 2026-12-22),
  // not one saying there is no allergy; "dairy is fine" is.
  check('"no nuts but dairy is fine" → nuts only',
    arrEq(parseAllergies('no nuts but dairy is fine'), ['NUTS']));
  check('"food colouring intolerance" → dye (food-dye sense, not bare "color")',
    arrEq(parseAllergies('food colouring intolerance'), ['DYE']));
  check('ambiguous/hedged still flags (never lose a real allergy)',
    arrEq(parseAllergies('possible peanut allergy, unconfirmed by parent'), ['NUTS']));
  check('"denies nut allergy" → none (explicit negation cue at clause start)',
    arrEq(parseAllergies('denies nut allergy'), []));
  check('"n/a" alone → none', arrEq(parseAllergies('n/a'), []));
  check('blank/null/whitespace → none', arrEq(parseAllergies(''), []) && arrEq(parseAllergies(null), []) && arrEq(parseAllergies('   '), []));
  check('multiple real allergies in one note all flagged, in stable order',
    arrEq(parseAllergies('Peanut allergy, dairy intolerance, gluten sensitivity, egg allergy too'),
      ['NUTS', 'DAIRY', 'GLUTEN', 'EGG']));
  check('"eggnog" alone does not falsely flag EGG (word-boundary discipline)',
    arrEq(parseAllergies('loves eggnog at Christmas'), []));
  // The wider reader (server/allergies.js, own table in test-allergies.cjs): the
  // old import path still hands it out, and a new allergy is no longer dropped.
  check('eligibility still re-exports the reader', require(path.join(__dirname, '..', 'print-server', 'server', 'eligibility.js')).parseAllergies === parseAllergies);
  check('"allergic to shellfish" → SHELLFISH (was: nothing)', arrEq(parseAllergies('allergic to shellfish'), ['SHELLFISH']));
  check('an allergy it cannot name → ALLERGY, never the note\u2019s words', arrEq(parseAllergies('allergic to xylitol'), ['ALLERGY']));
}

console.log('parseLatestChangeEntry (#6) — the what\'s-new panel reads changes.md');
{
  const { parseLatestChangeEntry: parse } = require(path.join(__dirname, '..', 'print-server', 'server.js'));
  const md = '\uFEFF## [5.28.0] - 2026-08-22\nTop entry line one.\n\nMore detail.\n\n## [5.27.0] - 2026-08-22\nOlder entry.\n';
  const e = parse(md);
  check('parses the top entry version and date', e && e.version === '5.28.0' && e.date === '2026-08-22', JSON.stringify(e));
  check('body stops before the next entry', e && e.body === 'Top entry line one.\n\nMore detail.', JSON.stringify(e && e.body));
  check('BOM tolerated (changes.md ships with one)', parse('## [1.0.0] - 2020-01-01\nx\n') !== null && e !== null);
  check('no heading → null, never a throw', parse('just prose') === null && parse('') === null && parse(null) === null);
  const single = parse('## [2.0.0] - 2021-01-01\nOnly entry.');
  check('a single-entry file parses to the end', single && single.body === 'Only entry.');
}

console.log('shouldSendUpdateBeacon (#5) — fires once per version change, opt-in only');
{
  const { shouldSendUpdateBeacon: f } = require(path.join(__dirname, '..', 'print-server', 'server.js'));
  check('fires when enabled and the version changed', f('5.26.0', '5.27.0', true) === true);
  check('silent when the operator has not opted in', f('5.26.0', '5.27.0', false) === false);
  check('silent when nothing changed (every later boot of the same build)', f('5.27.0', '5.27.0', true) === false);
  check('silent on the first-ever boot — an install is not an update', f(null, '5.27.0', true) === false);
  check('silent on junk previous-version state', f(undefined, '5.27.0', true) === false && f(42, '5.27.0', true) === false);
}

console.log('reportEntryIdentityKey — matches historyIdentityKey\'s own key format');
{
  check('an id-bearing entry keys on the id',
    reportEntryIdentityKey({ clubberId: '55', name: 'Whoever' }) === 'id:55');
  check('a report id and a numeric history id agree',
    reportEntryIdentityKey({ clubberId: 55, name: 'X' }) === 'id:55');
  check('a name-only entry keys on the lowercased, whitespace-collapsed name',
    reportEntryIdentityKey({ name: '  Amy   Zephyr ' }) === 'name:amy zephyr');
}

console.log('recapEntriesForTonight — the recap is tonight, never last week');
{
  const at = (iso) => new Date(iso + 'T19:00:00').toISOString();   // 7 pm local on that day
  const buffer = [
    { id: 'a', at: at('2026-10-07'), firstName: 'Ava' },
    { id: 'b', at: at('2026-09-30'), firstName: 'Ben' },     // last club night
    { id: 'c', at: at('2026-10-07'), firstName: 'Cal' },
    { id: 'd', at: 'not a date', firstName: 'Dee' },
    null,
  ];
  const tonight = recapEntriesForTonight(buffer, '2026-10-07');
  check('only tonight\'s entries are replayed', tonight.map((e) => e.id).join(',') === 'a,c', JSON.stringify(tonight.map((e) => e.id)));
  check('an entry with no readable time is dropped, not replayed forever', !tonight.some((e) => e.id === 'd'));
  check('a buffer that is all tonight is untouched', recapEntriesForTonight(buffer.slice(0, 1), '2026-10-07').length === 1);
  check('the day defaults to today', Array.isArray(recapEntriesForTonight([])));
  const src = require('./server-source.cjs')();
  check('publishRecap prunes before it publishes, and so does every push', /function publishRecap\(\) \{\s*try \{[\s\S]*?pruneEventBuffer\(\);[\s\S]*?buildRecap\(eventBuffer\)/.test(src) && /function pushEventToBuffer\(checkinEvent\) \{\s*pruneEventBuffer\(\);/.test(src));
}

console.log('calendarDaysBetween — the new-kid window counts calendar days, not 24-hour spans');
{
  check('fourteen days apart is 14', calendarDaysBetween('2026-03-01', '2026-03-15') === 14);
  check('the same day is 0', calendarDaysBetween('2026-10-07', '2026-10-07') === 0);
  check('across a month end', calendarDaysBetween('2026-09-30', '2026-10-01') === 1);
  check('across a year end', calendarDaysBetween('2025-12-31', '2026-01-01') === 1);
  check('garbage is NaN, not a number that looks right', Number.isNaN(calendarDaysBetween('nope', '2026-01-01')));
  // The old arithmetic in an Eastern Time zone: fourteen calendar days across
  // spring-forward are 13.96 twenty-four-hour spans, so a child whose first
  // night was two weeks before was still "new" on the night the sparkle should
  // have ended. The helper does not care what zone the laptop is in.
  const { execFileSync } = require('child_process');
  const out = execFileSync(process.argv[0], ['-e', `
    const first = new Date('2026-03-01T00:00:00'), now = new Date('2026-03-15T00:00:00');
    process.stdout.write(String((now - first) / 86400000));
  `], { env: { ...process.env, TZ: 'America/New_York' }, encoding: 'utf8' });
  check('(the old formula really did come up short across spring-forward)', Number(out) < 14, out);
  const src = require('./server-source.cjs')();
  check('recordAttendance judges the window with it', /isNewKid = calendarDaysBetween\(firstNight, today\) < 14;/.test(src));
}

console.log('isNewerVersion — an update is newer, never merely different');
{
  check('a higher patch is newer', isNewerVersion('7.11.1', '7.11.0'));
  check('a higher minor is newer', isNewerVersion('7.12.0', '7.11.9'));
  check('a higher major is newer', isNewerVersion('8.0.0', '7.99.99'));
  check('numeric, not string: 7.10.0 is newer than 7.9.0', isNewerVersion('7.10.0', '7.9.0') && !isNewerVersion('7.9.0', '7.10.0'));
  check('the same version is not', !isNewerVersion('7.11.0', '7.11.0'));
  check('an older version in the feed is not an update (a pulled release, a stale mirror)', !isNewerVersion('7.10.9', '7.11.0'));
  check('garbage is never newer', !isNewerVersion('latest', '7.11.0') && !isNewerVersion(null, '7.11.0') && !isNewerVersion('7.11.0', ''));
  const src = require('./server-source.cjs')();
  check('the VERSION poll and the shell\'s report both judge by it',
    /if \(isNewerVersion\(ver, SERVER_VERSION\)\) \{\s*latestVersion = ver;/.test(src)
    && /function setLatestVersion\(ver\) \{\s*if \(isNewerVersion\(ver, SERVER_VERSION\)\)/.test(src));
}

console.log('isNonCheckinRow — one predicate for every non-check-in print');
{
  check('award slips', isNonCheckinRow({ isAward: true }) === true);
  check('connect cards', isNonCheckinRow({ isConnectCard: true }) === true);
  check('leader name tags', isNonCheckinRow({ isLeader: true }) === true);
  check('a plain check-in row is a check-in', isNonCheckinRow({ firstName: 'A', success: true }) === false);
}

console.log('splitFullName — everything after the first token is the last name');
{
  check('two tokens', JSON.stringify(splitFullName('Amy Zephyr')) === JSON.stringify({ firstName: 'Amy', lastName: 'Zephyr' }));
  check('middle names stay in the last name', JSON.stringify(splitFullName('  Mary  Ann   van Dyke ')) === JSON.stringify({ firstName: 'Mary', lastName: 'Ann van Dyke' }));
  check('a single token has no last name', JSON.stringify(splitFullName('Cher')) === JSON.stringify({ firstName: 'Cher', lastName: '' }));
  check('null-safe', JSON.stringify(splitFullName(null)) === JSON.stringify({ firstName: '', lastName: '' }));
}

console.log('tonightCheckins — THE definition of who is checked in tonight');
{
  const today = '2026-08-02';
  const iso = (h, m = '00') => `${today}T${h}:${m}:00.000Z`;
  const row = (over) => Object.assign({ firstName: 'Amy', lastName: 'Zephyr', clubName: 'Sparks', success: true, timestamp: iso('18') }, over);
  // newest-first, as history is stored
  const history = [
    row({ clubberId: '1', timestamp: iso('19', '30') }),                                  // Amy re-check-in (active)
    row({ clubberId: '1', timestamp: iso('19'), undone: true, undoneAt: iso('19') }),    // Amy's earlier undone row
    row({ clubberId: '2', firstName: 'Ben', timestamp: iso('19'), undone: true, undoneBy: 'phone' }), // Ben removed on a phone
    row({ clubberId: '3', firstName: 'Cal', timestamp: iso('18', '45'), visitor: true }),
    row({ clubberId: '3', firstName: 'Cal', timestamp: iso('18', '40'), visitor: true }), // Cal's reprint
    row({ firstName: 'Pat', lastName: 'Leader', isLeader: true, timestamp: iso('18', '30') }),
    row({ clubberId: '4', firstName: 'Dee', timestamp: iso('18', '20'), success: false }),
    row({ clubberId: '5', firstName: 'Eve', timestamp: iso('18', '10'), isAward: true, award: 'Book 1' }),
    row({ clubberId: '6', firstName: 'Fay', timestamp: '2026-08-01T19:00:00.000Z' }),  // last night
  ];
  const t = tonightCheckins(history, today);
  const names = t.active.map((e) => e.firstName);
  check('active = one row per identity, newest wins, undone dropped', JSON.stringify(names) === JSON.stringify(['Amy', 'Cal']), JSON.stringify(names));
  check('Amy\'s ACTIVE row is her newest one', t.active[0].timestamp === iso('19', '30'));
  check('a phone-removed kid is not active', !names.includes('Ben'));
  check('leader tags, award slips, failed prints and other nights are out of entries too',
    t.entries.every((e) => !e.isLeader && !e.isAward && e.success !== false && e.firstName !== 'Fay'), JSON.stringify(t.entries.map((e) => e.firstName)));
  check('entries keeps reprints (it is the labels-printed population)', t.entries.filter((e) => e.firstName === 'Cal').length === 2);
  const st = computeTonightStats(t);
  check('computeTonightStats counts exactly the active set', st.checkedIn === 2 && st.visitors === 1 && st.byClub.Sparks === 2 && st.prints === t.entries.length, JSON.stringify(st));
}

console.log('isSafePrinterName — a printer name reaches PowerShell, so it is validated not escaped');
{
  // REGRESSION GUARD: printPdf() once escaped only single quotes and then
  // embedded the name inside a DOUBLE-quoted PowerShell filter string, so a
  // name containing a double quote could terminate the string and run commands.
  // Because this server intentionally accepts requests from any local page,
  // that was reachable from any site the volunteer had open. Values are now
  // passed via the environment AND validated; these cases pin the validator.
  check('rejects the double-quote breakout payload',
    isSafePrinterName('x" ; Start-Process calc.exe ; "y') === false);
  check('rejects a semicolon', isSafePrinterName('printer; calc') === false);
  check('rejects a backtick', isSafePrinterName('p`whoami`') === false);
  check('rejects a $() subexpression', isSafePrinterName('$(calc)') === false);
  check('rejects a pipe', isSafePrinterName('p | calc') === false);
  check('rejects a newline', isSafePrinterName('printer\ncalc') === false);
  check('rejects a NUL/control character', isSafePrinterName('printer\u0000x') === false);
  check('rejects a single quote as well', isSafePrinterName("Bob's printer") === false);
  check('rejects an absurdly long value', isSafePrinterName('x'.repeat(500)) === false);
  check('ACCEPTS a real printer name', isSafePrinterName('Brother QL-820NWB') === true);
  check('ACCEPTS the Star driver\'s own name, parentheses and all',
    isSafePrinterName('Star TSP100 Cutter (TSP143)') === true);
  check('ACCEPTS a copied printer', isSafePrinterName('Brother QL-820NWB (Copy 1)') === true);
  check('ACCEPTS a name with spaces and a dash', isSafePrinterName('HP LaserJet 400 - Office') === true);
  check('ACCEPTS empty, meaning use the default printer', isSafePrinterName('') === true);
  check('ACCEPTS null/undefined as empty', isSafePrinterName(null) === true && isSafePrinterName(undefined) === true);
  // 10.14.0: an ALLOWLIST. Windows PowerShell also ends a single-quoted string at the
  // curly quotes U+2018-U+201B, so escaping ASCII ' was never enough.
  for (const [cp, q] of [['U+2018', '‘'], ['U+2019', '’'], ['U+201A', '‚'], ['U+201B', '‛'], ['U+201C', '“'], ['U+201D', '”']]) {
    check(`rejects the curly quote ${cp} breakout payload`, isSafePrinterName(`x${q}; Start-Process calc.exe; ${q}y`) === false);
    check(`rejects a lone ${cp}`, isSafePrinterName(`Bob${q}s printer`) === false);
  }
  check('rejects an ampersand', isSafePrinterName('P & L') === false);
  check('rejects angle brackets', isSafePrinterName('a<b>c') === false);
  check('rejects a tab', isSafePrinterName('a\tb') === false);
  check('rejects a dollar sign alone', isSafePrinterName('Cost$aver') === false);
  check('rejects a line separator', isSafePrinterName('a b') === false);
  check('ACCEPTS accented letters (ő, é, ñ)', isSafePrinterName('Nyomtató Kőbánya é ñ') === true);
  check('ACCEPTS a network printer path', isSafePrinterName('\\\\CHURCH-PC\\Label Printer') === true);
  check('ACCEPTS # , / : _ .', isSafePrinterName('Room #4, Floor 1/2: QL_820.v2') === true);
  check('ACCEPTS 128 characters, refuses 129', isSafePrinterName('x'.repeat(128)) === true && isSafePrinterName('x'.repeat(129)) === false);
}

console.log('printer names never go INTO PowerShell script text (10.14.0)');
{
  // Every script and -Command the label path runs is fixed text; the printer name and the
  // image path ride in environment variables. Pinned on the source: no template slot in
  // a PowerShell string may name a printer or a path.
  const fsx = require('fs');
  const pathx = require('path');
  const srcOf = (f) => fsx.readFileSync(pathx.join(__dirname, '..', 'print-server', 'server', f), 'utf8');
  const printingSrc = srcOf('printing.js');
  for (const k of ['LABEL_SCRIPT', 'LABELS_SCRIPT']) {
    const m = printingSrc.match(new RegExp(`const ${k} = \`([^\`]*(?:\\\\\`[^\`]*)*)\``));
    // The one slot allowed is PRINT_PAGE_PS (print-helper.js), itself fixed text (test-print-helper.cjs).
    check(`printing.js ${k} is fixed text (no \${...} slot but the page's own)`, m && !m[1].replace('${PRINT_PAGE_PS}', '').includes('${'), m ? '' : 'script not found');
    check(`printing.js ${k} reads the printer from $env:AWANA_LABEL_PRINTER`, m && m[1].includes('$env:AWANA_LABEL_PRINTER'));
  }
  check('printing.js backup check reads the name from the environment',
    /Where-Object \{ \$_\.Name -eq \$env:AWANA_BACKUP_PRINTER \}/.test(printingSrc));
  const tunesSrc = srcOf('tunes.js');
  const tune = tunesSrc.match(/const ps = `([\s\S]*?)`\.trim\(\);/);
  check('tunes.js raw-print script is fixed text (no ${...} slot)', tune && !tune[1].includes('${'));
  for (const [f, src] of [['printing.js', printingSrc], ['tunes.js', tunesSrc]]) {
    check(`${f}: no ASCII-quote escaping left (the name is never in script text)`, !/replace\(\/'\/g, "''"\)/.test(src));
  }
}

console.log('packaging — every print-server module must ship inside the Windows app');
{
  // REGRESSION GUARD: electron-builder copies print-server via an
  // `extraResources` filter. That filter used to ENUMERATE files, so adding
  // print-server/feeds.js worked in dev and in every local test but was silently
  // omitted from the packaged app — the installed server then died on startup
  // with "Cannot find module './feeds'". The Windows install smoke test caught
  // it, but only 15 minutes into a release. This asserts it much earlier.
  const fs = require('fs');
  const root = path.join(__dirname, '..');
  const electronPkg = JSON.parse(fs.readFileSync(path.join(root, 'electron-app', 'package.json'), 'utf8'));
  const resources = ((electronPkg.build || {}).extraResources || [])
    .filter(r => r && r.from === '../print-server');
  check('electron-builder still copies ../print-server', resources.length === 1);
  const filter = (resources[0] || {}).filter || [];

  // Collect every local module required by any top-level print-server module.
  const serverDir = path.join(root, 'print-server');
  const jsFiles = fs.readdirSync(serverDir).filter(f => f.endsWith('.js'));
  const required = new Set();
  for (const f of jsFiles) {
    const src = fs.readFileSync(path.join(serverDir, f), 'utf8');
    for (const m of src.matchAll(/require\('\.\/([^']+)'\)/g)) if (!m[1].startsWith('server/')) required.add(m[1]);
  }
  // server.js is split into print-server/server/*.js: they require each other as
  // './x' (inside server/) and the top-level modules as '../x'.
  const subDir = path.join(serverDir, 'server');
  const subFiles = fs.readdirSync(subDir).filter(f => f.endsWith('.js'));
  check('server.js is split into modules under print-server/server/', subFiles.length > 10);
  const coversSubDir = filter.includes('server/**') || filter.includes('server/*.js') || filter.includes('server/**/*.js');
  check('the packaged app ships print-server/server/ (the split server modules)', coversSubDir,
    'add "server/**" to electron-app package.json build.extraResources filter');
  for (const f of subFiles) {
    const src = fs.readFileSync(path.join(subDir, f), 'utf8');
    for (const m of src.matchAll(/require\('\.\.\/([^']+)'\)/g)) required.add(m[1]);
    for (const m of src.matchAll(/(?:require|lazy)\('\.\/([^']+)'\)/g)) {
      check(`server/${f} requires './${m[1]}', which exists in server/`, fs.existsSync(path.join(subDir, m[1] + '.js')));
    }
  }
  check('found the local requires to verify', required.size > 0);

  const coversAllTopLevelJs = filter.includes('*.js') || filter.includes('**/*.js');
  for (const mod of required) {
    // Resolve './feeds' -> feeds.js, './package.json' -> package.json
    const file = mod.endsWith('.json') || mod.endsWith('.js') ? mod : mod + '.js';
    const isTopLevelJs = file.endsWith('.js') && !file.includes('/');
    const shipped = filter.includes(file) || (isTopLevelJs && coversAllTopLevelJs);
    check(`packaged app includes '${file}' (required as './${mod}')`, shipped,
      shipped ? '' : `add it to electron-app package.json build.extraResources filter`);
    check(`'${file}' actually exists in print-server/`, fs.existsSync(path.join(serverDir, file)));
  }
}

// ── security.js — the trust-model primitives ──────────────────────────────────
// Unit-level rules only; the wiring (middleware order, bind host, which routes
// are gated) is covered end-to-end by scripts/test-server-security.cjs.
{
  const sec = require(path.join(__dirname, '..', 'print-server', 'security.js'));

  // Loopback detection. Anything wrong here either locks out the extension or
  // hands the LAN a free pass.
  for (const addr of ['127.0.0.1', '127.0.1.1', '::1', '::ffff:127.0.0.1', '::1%lo0']) {
    check(`isLoopbackAddress accepts ${addr}`, sec.isLoopbackAddress(addr) === true);
  }
  for (const addr of ['192.168.1.5', '10.0.0.9', '0.0.0.0', '', null, undefined,
    '1.2.3.4', '127.0.0.1.evil.com', '::ffff:192.168.1.5']) {
    check(`isLoopbackAddress rejects ${String(addr)}`, sec.isLoopbackAddress(addr) === false);
  }

  // Origin allowlist.
  const allow = (o) => sec.isAllowedOrigin(o, { port: 3456 });
  // 10.0.0: the Chrome extension is gone, and so are its two origins.
  check('refuses an extension page', allow('chrome-extension://abcdefghijklmnop') === false && allow('moz-extension://abcdefghijklmnop') === false);
  check('refuses the check-in site (it was the extension\'s content script)', allow('https://kvbchurch.twotimtwo.com') === false && allow('https://other.twotimtwo.com') === false && allow('https://twotimtwo.com') === false);
  check('allows our own page over loopback', allow('http://localhost:3456') === true && allow('http://127.0.0.1:3456') === true && allow('http://[::1]:3456') === true);
  check('rejects a private LAN IP on our port (the Wi-Fi phone page is gone: that is somebody else\'s server)',
    allow('http://192.168.1.20:3456') === false && allow('http://10.0.0.5:3456') === false && allow('http://laptop.local:3456') === false);
  check('rejects an unrelated site', allow('https://evil.example') === false);
  check('rejects the old port-suffix bypass', allow('http://evil.example:3456') === false);
  check('rejects a lookalike host', allow('https://twotimtwo.com.evil.example') === false);
  check('rejects plain http on the check-in domain', allow('http://kvbchurch.twotimtwo.com') === false);
  check('rejects a public IP on our port', allow('http://8.8.8.8:3456') === false);
  check('rejects the null origin', allow('null') === false);
  check('rejects a missing origin', allow('') === false && allow(undefined) === false);

  // allowedOrigins sanitisation — an operator must not be able to paste '*'.
  const sanitized = sec.sanitizeAllowedOrigins(['*', 'https://ok.example', 'nope', 'ftp://x.example',
    'http://also-ok.example:8080']);
  check('sanitizeAllowedOrigins drops the wildcard', !sanitized.includes('*'));
  check('sanitizeAllowedOrigins drops non-URLs', !sanitized.includes('nope'));
  check('sanitizeAllowedOrigins drops non-http schemes', !sanitized.some(o => o.startsWith('ftp')));
  check('sanitizeOrigins keeps valid entries', sanitized.length === 2, JSON.stringify(sanitized));
  check('sanitizeAllowedOrigins tolerates junk input',
    arrEq(sec.sanitizeAllowedOrigins(null), []) && arrEq(sec.sanitizeAllowedOrigins('x'), []));

  // The PIN, its rate limiter and the LAN bind are gone (Online only): nothing
  // here may quietly come back.
  for (const gone of ['isAcceptablePin', 'createPinLimiter', 'resolveBindHost', 'PIN_MIN_LENGTH', 'PIN_MAX_LENGTH', 'isPrivateHostname']) {
    check(`security.${gone} is retired`, !(gone in sec));
  }
  check('timingSafeStringEqual matches equal strings', sec.timingSafeStringEqual('abcd', 'abcd') === true);
  check('timingSafeStringEqual rejects different strings', sec.timingSafeStringEqual('abcd', 'abce') === false);
  check('timingSafeStringEqual rejects a prefix', sec.timingSafeStringEqual('abc', 'abcd') === false);
  check('timingSafeStringEqual handles null', sec.timingSafeStringEqual(null, '') === true);

  // The shell.openExternal / Start-Process sink.
  for (const bad of ['file:///C:/Windows/System32/calc.exe', 'javascript:alert(1)',
    'ms-msdt:/id PCWDiagnostic', 'data:text/html,<script>', '\\\\evil-host\\share',
    'https://user:pass@example.com/', '', null, 'not a url']) {
    check(`isSafeExternalUrl rejects ${String(bad).slice(0, 30)}`, sec.isSafeExternalUrl(bad) === false);
  }
  for (const good of ['https://awana.kvbchurch.org/checkin', 'https://kvbchurch.twotimtwo.com/clubber/checkin?#',
    'http://localhost:3456/', 'https://example.org/path?a=b']) {
    check(`isSafeExternalUrl accepts ${good.slice(0, 30)}`, sec.isSafeExternalUrl(good) === true);
  }

  // Stored-field hygiene.
  check('sanitizeStoredText strips control characters',
    sec.sanitizeStoredText('Ab\u0000c\u001bd') === 'Ab c d',
    JSON.stringify(sec.sanitizeStoredText('Ab\u0000c\u001bd')));
  check('sanitizeStoredText caps length',
    sec.sanitizeStoredText('x'.repeat(500)).length === sec.STORED_NAME_MAX);
  check('sanitizeStoredText leaves an ordinary name alone',
    sec.sanitizeStoredText('  Mary-Jane O\u2019Brien  ') === 'Mary-Jane O\u2019Brien');
  check('sanitizeStoredText does NOT mangle angle brackets (output escaping owns that)',
    sec.sanitizeStoredText('a<b>c') === 'a<b>c');
  check('sanitizeStoredText handles null', sec.sanitizeStoredText(null) === '');

  // History retention.
  {
    const now = Date.parse('2026-07-27T12:00:00Z');
    const mk = (iso) => ({ firstName: 'A', timestamp: iso });
    const hist = [
      mk('2026-07-27T11:00:00Z'),   // today
      mk('2026-06-01T11:00:00Z'),   // ~8 weeks ago
      mk('2025-01-01T11:00:00Z'),   // long past
      { firstName: 'B' },           // no timestamp at all
    ];
    const kept = sec.pruneHistoryByAge(hist, 60, now);
    check('pruneHistoryByAge keeps recent rows', kept.length === 2, `kept ${kept.length}`);
    check('pruneHistoryByAge drops undateable rows', !kept.some(e => !e.timestamp));
    check('pruneHistoryByAge honours a short retention',
      sec.pruneHistoryByAge(hist, 1, now).length === 1);
    check('pruneHistoryByAge tolerates junk', arrEq(sec.pruneHistoryByAge(null, 60, now), []));
    check('normalizeRetentionDays defaults sanely',
      sec.normalizeRetentionDays(undefined) === sec.DEFAULT_HISTORY_RETENTION_DAYS);
    check('normalizeRetentionDays clamps', sec.normalizeRetentionDays(0) === 1
      && sec.normalizeRetentionDays(99999) === 730);
  }

  // The server must actually be wired to this module, not a private copy.
  const serverExports = require(path.join(__dirname, '..', 'print-server', 'server.js'));
  check('server.js exposes the same security module', serverExports.security === sec);
}


// ── Child identity on history rows ────────────────────────────────────────────
// Print history was keyed on a lowercased "first last" string, so two children
// who share a name merged into one row — under-reporting attendance in the CSV
// export that gets imported BACK INTO TwoTimTwo, and letting a reprint fetch the
// wrong child's label. Rows now carry TwoTimTwo's clubber id, with a name
// fallback so rows written before the field existed still resolve.
{
  const { historyRowMatches, historyIdentityKey } = require(
    path.join(__dirname, '..', 'print-server', 'server.js'));

  const withId = (id, first, last) => ({ clubberId: id, firstName: first, lastName: last });
  const noId = (first, last) => ({ firstName: first, lastName: last });

  // Id-first: same name, different ids = different children. The whole point.
  check('identity: same name + different ids do NOT match',
    historyRowMatches(withId('101', 'Amy', 'Zephyr'), 'Amy', 'Zephyr', '202') === false);
  check('identity: same id matches even if the name was edited',
    historyRowMatches(withId('101', 'Amy', 'Zephyr'), 'Amie', 'Zephyr', '101') === true);
  check('identity: same id and name matches',
    historyRowMatches(withId('101', 'Amy', 'Zephyr'), 'Amy', 'Zephyr', '101') === true);

  // Backward compatibility: a row from before the id existed must still resolve
  // by name, or a mid-season upgrade would orphan every earlier check-in.
  check('identity: legacy row (no id) falls back to the name',
    historyRowMatches(noId('Amy', 'Zephyr'), 'Amy', 'Zephyr', '101') === true);
  check('identity: caller without an id falls back to the name',
    historyRowMatches(withId('101', 'Amy', 'Zephyr'), 'Amy', 'Zephyr', null) === true);
  check('identity: legacy row with a different name does not match',
    historyRowMatches(noId('Cal', 'Zephyr'), 'Amy', 'Zephyr', null) === false);

  // Case and whitespace behave as before.
  check('identity: name match is case-insensitive',
    historyRowMatches(noId('AMY', 'zephyr'), 'amy', 'ZEPHYR', null) === true);
  check('identity: blank names never match',
    historyRowMatches(noId('', ''), '', '', null) === false);
  check('identity: null row never matches', historyRowMatches(null, 'Amy', 'Zephyr', '1') === false);

  // The dedup key drives "one row per child" in tonight's stats and the CSV
  // export. Two same-named children must produce two keys.
  check('dedup key: same name + different ids give DIFFERENT keys',
    historyIdentityKey(withId('101', 'Amy', 'Zephyr')) !== historyIdentityKey(withId('202', 'Amy', 'Zephyr')));
  check('dedup key: same id gives the same key',
    historyIdentityKey(withId('101', 'Amy', 'Zephyr')) === historyIdentityKey(withId('101', 'Amy', 'Zephyr')));
  check('dedup key: legacy rows still collapse by name',
    historyIdentityKey(noId('Amy', 'Zephyr')) === historyIdentityKey(noId('amy', 'ZEPHYR')));
  check('dedup key: an id key can never collide with a name key',
    historyIdentityKey(withId('101', 'Amy', 'Z')).startsWith('id:')
      && historyIdentityKey(noId('Amy', 'Z')).startsWith('name:'));
  check('dedup key: blank/None id is treated as absent',
    historyIdentityKey({ clubberId: '  ', firstName: 'Amy', lastName: 'Z' }).startsWith('name:'));
}

// ── effectiveHandbookGroup — the group line's routing test ───────────────────
// The line exists to send a child to the right handbook table. Values that
// route nowhere print as nothing. "Puggles group" is verbatim what TwoTimTwo
// assigns to Puggles kids (seen live on kvbchurch's check-in page 2026-08-01);
// it printed as a redundant italic line under every Puggles name.
console.log('effectiveHandbookGroup — no line unless it routes somewhere');
{
  // The rules, one by one
  check('Puggles never get a group line — the toddler program has no handbooks',
    effectiveHandbookGroup('Puggles group', 'Puggles') === '');
  check('...whatever the group value says',
    effectiveHandbookGroup('Red Team', 'Puggles') === '');
  check('...and however the club is spelled',
    effectiveHandbookGroup('Puggles group', ' puggles ') === '');
  check("TwoTimTwo's 'all' placeholder is dropped (pre-existing rule, now centralized)",
    effectiveHandbookGroup('all', 'Sparks') === ''
    && effectiveHandbookGroup(' ALL ', 'Sparks') === '');
  check('a group named after its own club routes nowhere — dropped',
    effectiveHandbookGroup('Sparks group', 'Sparks') === ''
    && effectiveHandbookGroup('sparks', 'Sparks') === '');
  check('...including class/room variants and punctuation drift',
    effectiveHandbookGroup('Cubbies class', 'Cubbies ') === ''
    && effectiveHandbookGroup('T&T group', 'T&T ') === '');
  check("...and ampersand spacing, which clubKey already treats as one club",
    effectiveHandbookGroup('T & T group', 'T&T') === ''
    && effectiveHandbookGroup('T&T group', 'T & T') === '');

  // What must SURVIVE — these carry real routing information
  check('a lettered group survives', effectiveHandbookGroup('Sparks A', 'Sparks') === 'Sparks A');
  check('a named group survives', effectiveHandbookGroup('Flight 3:16', 'Sparks') === 'Flight 3:16');
  check('a group survives even when the club is unknown to clubKey',
    effectiveHandbookGroup('Eagles', 'Youth Group') === 'Eagles');
  check('club-name matching never fires on an empty club',
    effectiveHandbookGroup('group', '') === 'group');

  // Shape
  check('empty and null inputs come back as the empty string',
    effectiveHandbookGroup('', 'Sparks') === ''
    && effectiveHandbookGroup(null, 'Sparks') === ''
    && effectiveHandbookGroup(undefined, 'Sparks') === '');
  check('surviving values are trimmed',
    effectiveHandbookGroup('  Flight 3:16  ', 'Sparks') === 'Flight 3:16');

  // Wiring: all three enrichment sites must go through the helper (four until
  // 10.0.0 removed POST /label, the extension's Print Dialog). The old pattern
  // was the same two lines pasted at each, and another paste is exactly how a
  // future call site would miss the policy.
  const fs = require('fs');
  const serverSrc = require('./server-source.cjs')();
  const calls = (serverSrc.match(/handbookGroup = effectiveHandbookGroup\(/g) || []).length;
  check('all three enrichment sites route through the helper', calls === 3, `found ${calls}`);
  check("the old inline 'all' check is gone from every call site",
    !/rawGroup\.trim\(\)\.toLowerCase\(\) === 'all'/.test(serverSrc));
}

console.log('half-birthday cake (#8) — June–August birthdays, label only');
{
  const { parseBirthdate, isBirthdayWeek, isHalfBirthdayWeek, isCakeWeek } =
    require(path.join(__dirname, '..', 'print-server', 'server.js'));

  // Garbage in, false out — same contract as isBirthdayWeek.
  check('blank/N-A/garbage never half-cake',
    isHalfBirthdayWeek('') === false && isHalfBirthdayWeek('N/A') === false
    && isHalfBirthdayWeek('not a date') === false && isHalfBirthdayWeek(null) === false);

  // The June–August gate is absolute: a spring birthday never half-cakes, on
  // any day of any year this test runs.
  check('a March birthday never half-cakes', isHalfBirthdayWeek('2018-03-10') === false);
  check('a December birthday never half-cakes', isHalfBirthdayWeek('2017-12-25') === false);

  // Dynamic, valid whichever day the suite runs:
  // a kid born on today's month/day is always in their birthday week…
  const today = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const bornToday = `2018-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  check('born-today is a birthday week', isBirthdayWeek(bornToday) === true);
  check('born-today is a cake week', isCakeWeek(bornToday) === true);

  // …and a kid born six months from today half-cakes THIS week if and only if
  // that birth month is June–August (the gate), since their half-birthday
  // lands on today.
  const srcMonth = (today.getMonth() + 6) % 12;   // 0-indexed birth month
  const lastDay = new Date(2018, srcMonth + 1, 0).getDate();
  const bornOpposite = `2018-${pad(srcMonth + 1)}-${pad(Math.min(today.getDate(), lastDay))}`;
  const expected = srcMonth >= 5 && srcMonth <= 7;
  check(`born six months out (${bornOpposite}) half-cakes today iff summer-born (${expected})`,
    isHalfBirthdayWeek(bornOpposite) === expected,
    `got ${isHalfBirthdayWeek(bornOpposite)}`);

  // Day clamping: Aug 29–31 birthdays target the END of February, never
  // roll into March. parseBirthdate must read the slash form too.
  check('parseBirthdate reads MM/DD/YYYY', (() => {
    const d = parseBirthdate('8/31/2018');
    return d && d.getMonth() === 7 && d.getDate() === 31;
  })());
  check('an Aug-31 half-birthday never throws and stays boolean',
    typeof isHalfBirthdayWeek('2018-08-31') === 'boolean');

  // isCakeWeek is exactly the OR of the two parts.
  for (const bd of ['2018-06-15', '2018-01-05', bornToday, bornOpposite]) {
    check(`isCakeWeek(${bd}) is the OR of its parts`,
      isCakeWeek(bd) === (isBirthdayWeek(bd) || isHalfBirthdayWeek(bd)));
  }

  // Wiring: the display-facing sites must stay REAL birthdays. The checkin
  // event and publishBirthdays/birthday-roster sites keep isBirthdayWeek;
  // the four label-render sites use isCakeWeek (five until 10.0.0 removed POST /label).
  const fs2 = require('fs');
  const src = require('./server-source.cjs')();
  const cakeCalls = (src.match(/= isCakeWeek\(record\.Birthdate\)/g) || []).length;
  const realCalls = (src.match(/isBirthdayWeek\(record\.Birthdate\)/g) || []).length;
  check('four label sites key the cake on isCakeWeek', cakeCalls === 4, `found ${cakeCalls}`);
  check('the /print event split and the stats roster key on real birthdays',
    realCalls === 2, `found ${realCalls}`);
  check('publishBirthdays (the weekly display list) keys on real birthdays',
    /isBirthdayWeek\(r\.Birthdate\)/.test(src));
}

console.log('birthday age line (#291) — real birthday weeks only');
{
  const { parseBirthdate, isBirthdayWeek, isCakeWeek, birthdayAgeThisWeek } =
    require(path.join(__dirname, '..', 'print-server', 'server.js'));

  const today = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const mmdd = `${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const thisYear = today.getFullYear();

  // Happy path, valid whichever day the suite runs: a kid born on today's
  // month/day in 2018 turns (thisYear - 2018) this week.
  check('born-today gives the age they turn this week',
    birthdayAgeThisWeek(`2018-${mmdd}`) === thisYear - 2018,
    `got ${birthdayAgeThisWeek(`2018-${mmdd}`)}, expected ${thisYear - 2018}`);

  // The null contract. A caller passes this straight to generateLabel, so
  // every unusable input has to come back as "no line", never as NaN.
  for (const bad of ['', 'N/A', null, undefined, 'not a date', '18', '13/40/2018', '2/29/2019']) {
    check(`birthdayAgeThisWeek(${JSON.stringify(bad)}) is null`,
      birthdayAgeThisWeek(bad) === null, `got ${birthdayAgeThisWeek(bad)}`);
  }

  // Implausible for a club, both directions.
  check('an 1899 birth year is too old to print (age > 21)',
    birthdayAgeThisWeek(`1899-${mmdd}`) === null);
  check('a future birth year never prints a negative age',
    birthdayAgeThisWeek(`${thisYear + 2}-${mmdd}`) === null);

  // The 1..21 boundary. Today's own month and day is always matched in THIS
  // year, also in the week that holds January 1st (until 2026-12-28 this
  // counted from next year then, and failed on December 28th to 31st).
  {
    check('exactly 21 still prints', birthdayAgeThisWeek(`${thisYear - 21}-${mmdd}`) === 21,
      `got ${birthdayAgeThisWeek(`${thisYear - 21}-${mmdd}`)}`);
    check('22 does not', birthdayAgeThisWeek(`${thisYear - 22}-${mmdd}`) === null);
    // The Dec→Jan wrap week: a January 1st birthday is matched in the NEXT year.
    if (today.getMonth() === 11 && isBirthdayWeek(`${thisYear}-01-01`)) {
      check('January 1st in this week: 21 next year still prints', birthdayAgeThisWeek(`${thisYear + 1 - 21}-01-01`) === 21);
      check('January 1st in this week: 22 next year does not', birthdayAgeThisWeek(`${thisYear + 1 - 22}-01-01`) === null);
    }
  }

  // A two-digit slash year is NOT nulled — parseBirthdate's Date() fallback
  // reads '3/15/18' as 2018-03-15. Documented as an equality, not as null,
  // so nobody "fixes" it into a rejection later.
  check("a 2-digit slash year resolves the same as its 4-digit form",
    birthdayAgeThisWeek('3/15/18') === birthdayAgeThisWeek('2018-03-15'));
  check('parseBirthdate maps 2-digit years to 20xx (why the above holds)', (() => {
    const d = parseBirthdate('3/15/18');
    return d && d.getFullYear() === 2018;
  })());

  // Not this week → no line, whatever the year.
  {
    const other = new Date(thisYear, today.getMonth() + 3, 15);
    const shifted = `2018-${pad(other.getMonth() + 1)}-${pad(other.getDate())}`;
    check(`a birthday ~3 months out (${shifted}) prints no age`,
      birthdayAgeThisWeek(shifted) === null || isBirthdayWeek(shifted) === true);
  }

  // The half-birthday rule: a summer kid gets the cake and NO age. Same
  // bornOpposite construction as the half-birthday block above.
  {
    const srcMonth = (today.getMonth() + 6) % 12;
    const lastDay = new Date(2018, srcMonth + 1, 0).getDate();
    const bornOpposite = `2018-${pad(srcMonth + 1)}-${pad(Math.min(today.getDate(), lastDay))}`;
    check(`a half-birthday (${bornOpposite}) gets no age line`,
      birthdayAgeThisWeek(bornOpposite) === null,
      `got ${birthdayAgeThisWeek(bornOpposite)}`);
    if (srcMonth >= 5 && srcMonth <= 7) {
      check('...and it really is a cake week, so the cake prints alone',
        isCakeWeek(bornOpposite) === true);
    }
  }

  // Date-independent invariant: an age can only ever accompany a REAL
  // birthday week, so the words and the cake cannot disagree.
  for (const bd of ['2018-01-05', '2018-06-15', '2017-12-30', '2019-02-28', `2018-${mmdd}`]) {
    check(`an age for ${bd} implies a real birthday week`,
      birthdayAgeThisWeek(bd) === null || isBirthdayWeek(bd) === true);
  }

  // Wiring, mirroring the isCakeWeek scan above: the same four label-render
  // sites derive the age, so a reprint/preview/award label can't silently
  // differ from the label that first printed.
  const ageSrc = require('./server-source.cjs')();
  const ageCalls = (ageSrc.match(/birthdayAgeThisWeek\(record\.Birthdate\)/g) || []).length;
  // Re-assert the isCakeWeek/isBirthdayWeek counts the block above pins, so
  // the birthdayWeekYear refactor is PROVEN not to have disturbed them.
  check('the four cake sites are still exactly four',
    (ageSrc.match(/= isCakeWeek\(record\.Birthdate\)/g) || []).length === 4);
  check('the two real-birthday sites are still exactly two',
    (ageSrc.match(/isBirthdayWeek\(record\.Birthdate\)/g) || []).length === 2);
  check('all four label sites derive the age from the roster', ageCalls === 4, `found ${ageCalls}`);
  check('the birth YEAR never reaches the sealed checkin contract',
    !/birthYear|birthdayAge/.test(
      require('fs').readFileSync(path.join(__dirname, '..', 'print-server', 'events.js'), 'utf8')));
}

console.log('twin-safe labels (#13) — disambiguate same-name kids');
{
  const { twinDisambiguation } = require(path.join(__dirname, '..', 'print-server', 'server.js'));
  const kid = (over) => Object.assign(
    { FirstName: 'Emma', LastName: 'Stone', Birthdate: '2018-03-10', Inactive: '' }, over);

  // Unique name: both fields empty, so the common label is byte-identical.
  check('a unique name gets no hint', (() => {
    const t = twinDisambiguation(kid({}), [kid({}), kid({ FirstName: 'Liam' })]);
    return t.middleInitial === '' && t.nameHint === '';
  })());

  // Two active same-name kids, no middle column: birth-month hint.
  check('a collision falls back to the birth month', (() => {
    const rows = [kid({}), kid({ Birthdate: '2019-07-04' })];
    const t = twinDisambiguation(rows[0], rows);
    return t.middleInitial === '' && t.nameHint === 'b. Mar';
  })());

  // A middle name (should TwoTimTwo ever export one) wins over the month.
  check('a middle initial is preferred when a middle column exists', (() => {
    const rows = [kid({ 'Middle Name': 'grace' }), kid({ Birthdate: '2019-07-04' })];
    const t = twinDisambiguation(rows[0], rows);
    return t.middleInitial === 'G' && t.nameHint === '';
  })());

  // An INACTIVE same-name kid must not force a hint onto an active one —
  // they aren't both in the building.
  check('inactive rows never count as twins', (() => {
    const rows = [kid({}), kid({ Inactive: 'y', Birthdate: '2019-07-04' })];
    const t = twinDisambiguation(rows[0], rows);
    return t.middleInitial === '' && t.nameHint === '';
  })());

  // Name matching is case/whitespace-normalized — the same rule findClubber
  // uses, so the twins the hint splits are the twins lookup confuses.
  check('collision matching normalizes case and whitespace', (() => {
    const rows = [kid({}), kid({ FirstName: '  emma ', LastName: 'STONE', Birthdate: '2019-07-04' })];
    return twinDisambiguation(rows[0], rows).nameHint === 'b. Mar';
  })());

  // A birthday that throws while it is read gives no hint, and the tag goes on (IP-20261223-08).
  check('a birthday that will not read → empty hint, no throw', (() => {
    const row = Object.defineProperty(kid({}), 'Birthdate', { get() { throw new Error('odd'); } });
    const t = twinDisambiguation(row, [row, kid({ Birthdate: '2019-07-04' })]);
    return t.middleInitial === '' && t.nameHint === '';
  })());

  // No birthdate and no middle name: nothing to print, no crash.
  check('no birthdate and no middle → empty hint, no throw', (() => {
    const rows = [kid({ Birthdate: '' }), kid({ Birthdate: 'N/A' })];
    const t = twinDisambiguation(rows[0], rows);
    return t.middleInitial === '' && t.nameHint === '';
  })());
}

console.log('screen season (#16/#18) — the calendar tiling and the computus');
{
  const { easterSunday, seasonForDate, SEASON_KEYS } =
    require(path.join(__dirname, '..', 'print-server', 'server.js'));

  // The movable feast, pinned against published Easter dates.
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  check('Easter 2024 is March 31', iso(easterSunday(2024)) === '2024-03-31');
  check('Easter 2025 is April 20', iso(easterSunday(2025)) === '2025-04-20');
  check('Easter 2026 is April 5',  iso(easterSunday(2026)) === '2026-04-05');

  const at = (y, m, d) => seasonForDate(new Date(y, m - 1, d));
  check('Sep 1 is back-to-school', at(2026, 9, 1) === 'back-to-school');
  check('Oct 10 is fall',          at(2026, 10, 10) === 'fall');
  check('Nov 20 is thanksgiving',  at(2026, 11, 20) === 'thanksgiving');
  check('Dec 25 is christmas',     at(2026, 12, 25) === 'christmas');
  check('Jan 15 is winter',        at(2026, 1, 15) === 'winter');
  check('Feb 29 (leap) is winter', at(2024, 2, 29) === 'winter');
  check('May 10 is spring',        at(2026, 5, 10) === 'spring');
  check('Jul 4 is vbs-summer',     at(2026, 7, 4) === 'vbs-summer');
  // Easter 2026 is Apr 5: the window (Mar 22 – Apr 12) outranks spring…
  check('Mar 25 2026 is easter',   at(2026, 3, 25) === 'easter');
  check('Apr 11 2026 is easter',   at(2026, 4, 11) === 'easter');
  // …and hands back to spring outside it.
  check('Mar 20 2026 is spring',   at(2026, 3, 20) === 'spring');
  check('Apr 14 2026 is spring',   at(2026, 4, 14) === 'spring');

  // Every day of a full year maps to exactly one season — no gaps, no throws.
  let holes = 0;
  for (let d = new Date(2026, 0, 1); d.getFullYear() === 2026; d.setDate(d.getDate() + 1)) {
    if (!SEASON_KEYS.includes(seasonForDate(new Date(d)))) holes++;
  }
  check('the calendar tiling has no holes across 2026', holes === 0, `${holes} uncovered days`);
}


console.log('musical printer (#11/#12) — the TSPL compiler');
{
  const { buildTuneTspl, nextTuneName, TUNE_NAMES, TUNE_ROTATION } =
    require(path.join(__dirname, '..', 'print-server', 'server.js'));

  check('four tunes exist (three in rotation + Happy Birthday)',
    TUNE_NAMES.length === 4 && TUNE_NAMES.includes('birthday'));
  check('the rotation excludes birthday — hearing it MEANS a birthday kid',
    TUNE_ROTATION.length === 3 && !TUNE_ROTATION.includes('birthday'));
  // Per-LABEL cycling (operator request — was per day): consecutive prints
  // get consecutive tunes, wrapping after three.
  const a = nextTuneName(), b = nextTuneName(), c = nextTuneName(), d = nextTuneName();
  check('consecutive labels play different tunes', a !== b && b !== c && a !== c);
  check('the rotation wraps after three', d === a);
  check('rotation only serves rotation tunes', [a, b, c].every((n) => TUNE_ROTATION.includes(n)));

  for (const name of TUNE_NAMES) {
    const prog = buildTuneTspl(name);
    const feeds = [...prog.matchAll(/^FEED (\d+)$/gm)].map(m => Number(m[1]));
    const backs = [...prog.matchAll(/^BACKFEED (\d+)$/gm)].map(m => Number(m[1]));
    const speeds = [...prog.matchAll(/^SPEED (\d+(?:\.\d+)?)$/gm)].map(m => Number(m[1]));
    check(`${name}: alternates SPEED/FEED and ends in one BACKFEED`,
      feeds.length >= 3 && backs.length === 1 && speeds.length === feeds.length + 1);
    check(`${name}: net media movement is zero (backfeed returns every dot fed)`,
      feeds.reduce((a, b) => a + b, 0) === backs[0], prog);
    check(`${name}: total forward feed stays under the 2in cap`,
      feeds.reduce((a, b) => a + b, 0) <= 400);
    check(`${name}: every speed is in the D450-safe 1-6 range`,
      speeds.every(v => v >= 1 && v <= 6));
    check(`${name}: CRLF line endings (TSPL is picky)`,
      prog.includes('\r\n') && !/[^\r]\n/.test(prog));
  }
  // Every program must actually differ — otherwise the rotation is fake.
  const progs = TUNE_NAMES.map(buildTuneTspl);
  check('all four tunes compile to distinct programs',
    new Set(progs).size === TUNE_NAMES.length);
  check('an unknown tune falls back to the arpeggio, never throws',
    buildTuneTspl('freebird') === buildTuneTspl('arpeggio'));
}

console.log('spooler backlog (#256) — a jam must not look healthy');
{
  const {
    summarizeSpoolerJobs, spoolerBacklogMessage, parseClearQueueResult,
    SPOOLER_BACKLOG_JOBS, SPOOLER_STUCK_MS, printerStateFromCheck,
  } = require(path.join(__dirname, '..', 'print-server', 'server.js'));

  // Fixed clock: nothing below is wall-clock dependent.
  const NOW = Date.parse('2026-09-09T19:05:00.000Z');
  const job = (agoMs, status = 'Printing', id = '1') => ({
    id: String(id),
    status,
    submitted: agoMs === null ? '' : new Date(NOW - agoMs).toISOString(),
  });

  // THE case this whole item exists to prevent: a readable, empty queue is a
  // real count of ZERO, and must be distinguishable from "I could not read it".
  {
    const s = summarizeSpoolerJobs([], NOW);
    check('an empty queue is a real zero, not unknown',
      s.unknown === false && s.count === 0 && s.oldestAgeMs === null && s.stuck === false,
      JSON.stringify(s));
  }

  {
    const s = summarizeSpoolerJobs([job(5000)], NOW);
    check('one fresh job is not a backlog',
      s.count === 1 && s.oldestAgeMs === 5000 && s.stuck === false, JSON.stringify(s));
  }

  {
    const s = summarizeSpoolerJobs([job(1000, 'Printing', 1), job(2000, 'Printing', 2), job(3000, 'Printing', 3)], NOW);
    check('three fresh jobs are stuck by the COUNT rule alone',
      s.count === 3 && s.stuck === true && s.oldestAgeMs === 3000, JSON.stringify(s));
  }
  check('the count threshold is the documented three', SPOOLER_BACKLOG_JOBS === 3);

  {
    const s = summarizeSpoolerJobs([job(120000, 'Printing', 1), job(1000, 'Printing', 2)], NOW);
    check('two jobs with an old one are stuck by the AGE rule',
      s.count === 2 && s.oldestAgeMs === 120000 && s.stuck === true, JSON.stringify(s));
  }
  // The boundary, both sides.
  check(`exactly ${SPOOLER_STUCK_MS}ms old is stuck`,
    summarizeSpoolerJobs([job(SPOOLER_STUCK_MS)], NOW).stuck === true);
  check('one millisecond younger is not',
    summarizeSpoolerJobs([job(SPOOLER_STUCK_MS - 1)], NOW).stuck === false);

  // Status tokens: a paper-out can sit on a single fresh job, which is exactly
  // the "looks perfectly healthy" case.
  {
    const s = summarizeSpoolerJobs([job(2000, 'PaperOut', 1), job(1000, 'Printing, Retained', 2)], NOW);
    check('a PaperOut job is stuck even when fresh and alone in its status',
      s.stuck === true && s.errorStatuses.length === 1 && s.errorStatuses[0] === 'PaperOut',
      JSON.stringify(s));
  }
  check('a plain Printing job reports no error status',
    summarizeSpoolerJobs([job(1000, 'Printing')], NOW).errorStatuses.length === 0);
  check('a comma-separated flags string is split, and spacing/case tolerated',
    summarizeSpoolerJobs([job(1000, 'Printing, User Intervention')], NOW).errorStatuses.length === 1);

  // UNKNOWN must never collapse into zero — in either field.
  for (const bad of [null, undefined, {}, 'not json', 42]) {
    const s = summarizeSpoolerJobs(bad, NOW);
    check(`${JSON.stringify(bad) === undefined ? 'undefined' : JSON.stringify(bad)} reports unknown, never a zero count`,
      s.unknown === true && s.count === null && s.oldestAgeMs === null && s.stuck === false,
      JSON.stringify(s));
  }

  // Unparseable times must not disarm the count rule.
  {
    const s = summarizeSpoolerJobs(
      [{ id: '1', status: 'Printing', submitted: '' },
       { id: '2', status: 'Printing', submitted: 'garbage' },
       { id: '3', status: 'Printing' }], NOW);
    check('three jobs with unreadable timestamps are still a backlog',
      s.count === 3 && s.oldestAgeMs === null && s.stuck === true, JSON.stringify(s));
  }

  // Clock skew: a future-dated job must never fake a stuck queue.
  {
    const s = summarizeSpoolerJobs([job(-30000)], NOW);
    check('a job submitted 30s in the future clamps to age 0, never negative',
      s.oldestAgeMs === 0 && s.stuck === false, JSON.stringify(s));
  }

  // What the desk is told (job-puller hello and heartbeats): only Windows' own status, an error
  // status on a job, or a job older than 90 s. Three jobs waiting is a family, not a fault.
  {
    const at = NOW - 20000;
    const look = (printerStatus, jobs) => ({ checkedAt: at, printerStatus, spooler: summarizeSpoolerJobs(jobs, NOW) });
    const st = (c, now = NOW) => printerStateFromCheck(c, now);
    check('a healthy printer says nothing (the desk keeps ready)', st(look(3, [])) === null && st(look(null, null)) === null);
    check('status 8 is offline', JSON.stringify(st(look(8, []))) === JSON.stringify({ state: 'offline', detail: 'Windows says it is offline' }), JSON.stringify(st(look(8, []))));
    check('status 5 is out of labels (paper)', st(look(5, [])).state === 'paper' && /labels/.test(st(look(5, [])).detail));
    check('status 7 is a paper problem; 1, 2 and 4 are errors', st(look(7, [])).state === 'paper' && [1, 2, 4].every((n) => st(look(n, [])).state === 'error'));
    check('three young jobs are not a fault', st(look(3, [job(1000, 'Printing', 1), job(2000, 'Printing', 2), job(3000, 'Printing', 3)])) === null);
    check('a job older than 90 s is an error', st(look(3, [job(SPOOLER_STUCK_MS, 'Printing')])).state === 'error');
    check('an error status on one job is an error', st(look(3, [job(1000, 'PaperOut')])).state === 'error');
    check('an unreadable queue is unknown, not an error', st(look(3, null)) === null);
    check('a look older than three minutes says nothing (a stale fault never sticks)', st({ checkedAt: NOW - 181000, printerStatus: 8, spooler: null }) === null);
    check('no look yet says nothing', st({ checkedAt: 0, printerStatus: 8 }) === null && st(null) === null);
    check('every detail is a fixed sentence under 80 characters', [1, 2, 4, 5, 7, 8].every((n) => st(look(n, [])).detail.length < 80));
  }

  // The message has to carry what the static WARNING_DESCRIPTIONS table can't.
  {
    const s = summarizeSpoolerJobs([job(192000, 'PaperOut', 1), job(5000, 'Printing', 2),
      job(6000, 'Printing', 3), job(7000, 'Printing', 4)], NOW);
    const msg = spoolerBacklogMessage('Brother QL-820NWB', s);
    check('the backlog message names the count', /\b4 print jobs\b/.test(msg), msg);
    check('...the printer', msg.includes('Brother QL-820NWB'), msg);
    check('...the oldest job’s age', /oldest 3m 12s/.test(msg), msg);
    check('...the spooler status', /status: PaperOut/.test(msg), msg);
    check('...and points at the button, by the name it has on the settings page', /"Clear waiting labels"/.test(msg) && /At the laptop/.test(msg) && !/Diagnostics/.test(msg), msg);
  }
  {
    const s = summarizeSpoolerJobs([job(1000, 'Printing', 1), job(2000, 'Printing', 2), job(3000, 'Printing', 3)], NOW);
    const msg = spoolerBacklogMessage('Test', s);
    check('with no error status the message omits the status clause',
      !/status:/.test(msg), msg);
  }
  {
    const s = summarizeSpoolerJobs([{ id: '1', status: 'Printing', submitted: '' },
      { id: '2', status: 'Printing', submitted: '' }, { id: '3', status: 'Printing', submitted: '' }], NOW);
    check('with no readable time the message omits the age clause',
      !/oldest/.test(spoolerBacklogMessage('Test', s)), spoolerBacklogMessage('Test', s));
  }

  // The clear-queue parser: a garbled result must not read as "removed 0".
  check('a well-formed clear result parses', (() => {
    const r = parseClearQueueResult('{"ok":true,"removed":4,"failed":0}');
    return r && r.removed === 4 && r.failed === 0;
  })());
  for (const bad of ['', 'null', 'not json', '{"ok":false}', '{"ok":true,"removed":-1,"failed":0}',
    '{"ok":true,"removed":"4","failed":0}', '{"ok":true,"removed":4}']) {
    check(`clear result ${JSON.stringify(bad)} is rejected, not read as zero`,
      parseClearQueueResult(bad) === null);
  }

  // Wiring: the probe must never be reachable from the print path, and the
  // dashboard must not swallow the dynamic backlog message.
  const spoolSrc = require('./server-source.cjs')();
  check('checkPrinterWarnings still has exactly one caller (GET /health)',
    (spoolSrc.match(/await checkPrinterWarnings\(\)/g) || []).length === 1,
    'a second caller would put a PowerShell probe on the print path (lookAtPrinterSoon runs the probe on a timer after a label, never awaited by one)');
  check('nothing on the print path reads the queue',
    (spoolSrc.match(/readSpoolerQueue\(/g) || []).length === 2,
    'the definition plus its single call inside checkPrinterWarnings');
  check('clearPrintQueue is only ever reachable from its own route',
    (spoolSrc.match(/clearPrintQueue\(/g) || []).length === 2,
    'the definition plus the POST /printer/clear-queue handler');
  check('neither queue script interpolates anything',
    !/PS_(READ|CLEAR)_QUEUE = `[^`]*\$\{/.test(spoolSrc));
  check('both queue scripts read the printer from the environment',
    (spoolSrc.match(/\$env:AWANA_QUEUE_PRINTER/g) || []).length === 2);
  check('the queue projection carries only id, status and submitted time',
    /\$jobs \+= @\{ id = \[string\]\$j\.Id; status = \[string\]\$j\.JobStatus; submitted = \$sub \}/.test(spoolSrc),
    'a spool job title or a Windows username must never reach CORS-readable /health');
  check('neither queue script names DocumentName or UserName',
    !/\$j\.(DocumentName|UserName)/.test(spoolSrc));
  // The settings page draws the warnings the server sends (laptop.jsx: healthSummary
  // lists every `message`), so a backlog's numbers reach the screen in the server's own words.
  const lobbyHealth = require('fs').readFileSync(
    path.join(__dirname, '..', '..', 'lobby', 'src', 'lib', 'printServer.js'), 'utf8');
  check('the settings page lists each warning by its message (never a bare string)',
    /\(health\.warnings \|\| \[\]\)\.map\(\(w\) => w\.message\)/.test(lobbyHealth));
}

console.log('range reprint (#257) — which of tonight’s rows come back out');
{
  const { selectReprintRange, REPRINT_RANGE_MAX, localDayISO } =
    require(path.join(__dirname, '..', 'print-server', 'server.js'));

  // Today's local day, so isOnLocalDay agrees whatever timezone CI runs in.
  const base = new Date();
  base.setHours(18, 0, 0, 0);
  const TODAY = localDayISO(base);
  const at = (mins) => new Date(base.getTime() + mins * 60000).toISOString();
  // History is newest-first, so a test array is built oldest-first and reversed.
  const row = (over) => Object.assign(
    { firstName: 'Kid', lastName: 'One', clubName: 'Sparks', timestamp: at(0), success: true }, over);
  const sel = (rows, over) => selectReprintRange(Object.assign(
    { history: rows, today: TODAY, fromISO: at(0), toISO: at(60) }, over));
  const names = (r) => (r.rows || []).map((x) => `${x.firstName} ${x.lastName}`);

  // Inclusive at both ends — an operator typing "6:00 to 6:30" means both.
  {
    const r = sel([
      row({ firstName: 'Late', timestamp: at(61) }),
      row({ firstName: 'End', timestamp: at(60) }),
      row({ firstName: 'Mid', timestamp: at(30) }),
      row({ firstName: 'Start', timestamp: at(0) }),
      row({ firstName: 'Early', timestamp: at(-1) }),
    ]);
    check('the window is inclusive at both ends and excludes either side',
      r.count === 3 && names(r).join(',') === 'End One,Mid One,Start One', JSON.stringify(names(r)));
  }

  // Another local day never rides along, even inside the clock window.
  {
    const yday = new Date(base.getTime() - 24 * 3600000).toISOString();
    const r = sel([row({ firstName: 'Yesterday', timestamp: yday }), row({ firstName: 'Today' })],
      { fromISO: new Date(base.getTime() - 48 * 3600000).toISOString() });
    check('a row from another local day is excluded', r.count === 1 && names(r)[0] === 'Today One',
      JSON.stringify(names(r)));
  }

  // The four unconditional exclusions.
  {
    const r = sel([
      row({ firstName: 'Failed', success: false }),
      row({ firstName: 'Award', isAward: true }),
      row({ firstName: 'Card', isConnectCard: true }),
      row({ firstName: 'Leader', isLeader: true }),
      row({ firstName: 'Undone', undone: true }),
      row({ firstName: 'Real' }),
    ]);
    check('only the real check-in row is selected', r.count === 1 && names(r)[0] === 'Real One',
      JSON.stringify(names(r)));
    check('the skip breakdown counts each reason',
      r.skipped.failed === 1 && r.skipped.nonCheckin === 3 && r.skipped.undone === 1,
      JSON.stringify(r.skipped));
  }
  // There is deliberately NO flag that can re-admit an award: routing one
  // through the kid path would record a row without isAward, and tonight's
  // tally would then count a recognition slip as a child.
  {
    const r = sel([row({ firstName: 'Award', isAward: true })], { includeAwards: true });
    check('no option can re-admit an award slip', r.count === 0, JSON.stringify(r));
  }

  // Dedupe: newest row per identity wins, and two same-named children with
  // distinct ids stay two children.
  {
    const r = sel([
      row({ firstName: 'Kid', clubberId: '1', timestamp: at(40) }),   // newest
      row({ firstName: 'Kid', clubberId: '1', timestamp: at(10) }),
    ]);
    check('a child already reprinted in the window prints once', r.count === 1, JSON.stringify(r));
    check('...and it is the NEWEST row that is kept',
      r.rows[0].timestamp === at(40), r.rows[0].timestamp);
    check('the duplicate is reported, not silently dropped', r.skipped.duplicate === 1);
  }
  {
    const r = sel([
      row({ firstName: 'Mia', lastName: 'Castor', clubberId: '9001' }),
      row({ firstName: 'Mia', lastName: 'Delphinus', clubberId: '9002' }),
    ]);
    check('twins with distinct ids stay two labels', r.count === 2, JSON.stringify(names(r)));
  }

  // The club filter folds spellings through clubKey, like the labels do.
  {
    const rows = [
      row({ firstName: 'A', clubName: 'T&T' }),
      row({ firstName: 'B', clubName: 'TnT' }),
      row({ firstName: 'C', clubName: 't & t ' }),
      row({ firstName: 'D', clubName: 'Sparks' }),
    ];
    const r = sel(rows, { club: 'T&T' });
    check('the club filter folds T&T / TnT / "t & t" together',
      r.count === 3 && !names(r).some((n) => n.startsWith('D')), JSON.stringify(names(r)));
    check('the other club is reported as skipped', r.skipped.otherClub === 1, JSON.stringify(r.skipped));
    check('an empty club means every club', sel(rows, { club: '' }).count === 4);
    check('an unrecognised club is an ERROR, not a silent match-everything',
      sel(rows, { club: 'Nonsense' }).error === 'bad-club');
  }

  // Bad windows.
  check('from after to is refused', sel([row({})], { fromISO: at(60), toISO: at(0) }).error === 'bad-range');
  check('a malformed start is refused', sel([row({})], { fromISO: 'not a time' }).error === 'bad-range');
  check('a missing end is refused', sel([row({})], { toISO: undefined }).error === 'bad-range');

  // The cap exists because printImage blocks the event loop per label.
  {
    const many = [];
    for (let i = 0; i < 25; i++) many.push(row({ firstName: 'K' + i, clubberId: String(i), timestamp: at(i) }));
    const r = sel(many.reverse());
    check(`${REPRINT_RANGE_MAX} eligible rows is the cap`, r.rows.length === REPRINT_RANGE_MAX
      && r.count === REPRINT_RANGE_MAX, JSON.stringify({ rows: r.rows.length, count: r.count }));
    check('...and the operator is told it was capped', r.capped === true);
  }
  check('the cap is 20, not 40 (printImage blocks the loop up to ~31s per label)',
    REPRINT_RANGE_MAX === 20);

  // A nameless row can't be printed and must not occupy a slot.
  check('a row with no name is skipped',
    sel([row({ firstName: '', lastName: '' }), row({ firstName: 'Real' })]).count === 1);

  // An empty result still reports the breakdown, so the UI can explain itself.
  {
    const r = sel([row({ firstName: 'Leader', isLeader: true })]);
    check('an empty selection still carries a skip breakdown',
      r.count === 0 && r.rows.length === 0 && r.skipped.nonCheckin === 1, JSON.stringify(r));
  }

  // Wiring: the range must reuse the single-row path, not grow a second one.
  const rangeSrc = require('./server-source.cjs')();
  check('/reprint and /reprint-range both go through reprintRow()',
    (rangeSrc.match(/await reprintRow\(/g) || []).length === 2, 'a second render path would drift');
  check('the receipt-printer trial is gone (no receipt module, no jam reprint)',
    !/require\('\.\/receipt'\)|printJamCopies|\/jam-reprint|\/touch\/jam|\/receipt\//.test(rangeSrc));
  check('the range never records attendance', !/reprint-range[\s\S]{0,2600}recordAttendance\(/.test(rangeSrc));
  check('the range never publishes a tally or a checkin',
    !/reprint-range[\s\S]{0,2600}(publishTally\(|events\.publish\()/.test(rangeSrc));
  check('the inter-label gap is an awaited setTimeout, never Atomics.wait',
    /reprint-range[\s\S]{0,2600}await new Promise\(done => setTimeout\(done, REPRINT_RANGE_GAP_MS\)\)/.test(rangeSrc));
  check('the range suppresses the musical printer (20 tunes in a burst)',
    /reprintRow\(sel\.rows\[i\], printerName, \{ silent: true \}\)/.test(rangeSrc));
}

// ── Trophy band (#293): the band text and the completed-books feed ──────────
// The band is a decoration derived from a scraped CSV, so everything here is
// about refusing to print a wrong or stale celebration — never about making
// one print harder.
console.log('\ntrophy band (#293): band text + completed-books window');
{
  feeds._resetForTests();

  check('the band names the book', trophyBandFor('Wingrunner') === 'Finished Wingrunner',
    trophyBandFor('Wingrunner'));
  const long = trophyBandFor('W'.repeat(200));
  check('an over-long book title is clipped to the renderer\'s 48-char extras cap',
    long.length === TROPHY_BAND_MAX && long.indexOf('Finished ') === 0, `${long.length}: ${long}`);
  check('the cap really is 48 (the same slice generateLabel applies)', TROPHY_BAND_MAX === 48);
  for (const bad of ['', '   ', null, undefined, 42, {}, []]) {
    check(`a malformed title (${JSON.stringify(bad)}) prints no band at all`, trophyBandFor(bad) === '');
  }
  check('control characters never reach the label',
    !/[\u0000-\u001f]/.test(trophyBandFor('Wing\nrun\tner')), JSON.stringify(trophyBandFor('Wing\nrun\tner')));

  // Validation: truncate rather than reject, and drop the rows that cannot be
  // trusted instead of failing the whole batch.
  const NOW = Date.parse('2026-09-09T18:30:00Z');
  check('a non-object body is refused', feeds.validateCompletedBooksBody(null, NOW).ok === false);
  const noArr = feeds.validateCompletedBooksBody({}, NOW);
  check('a missing entries array is refused, and says so',
    noArr.ok === false && /array/.test(noArr.reason), JSON.stringify(noArr));
  {
    const many = [];
    for (let i = 0; i < 600; i++) many.push({ name: `Kid${i} Sample`, book: 'Wingrunner', date: '2026-09-02' });
    const r = feeds.validateCompletedBooksBody({ entries: many }, NOW);
    check('an over-cap batch is truncated, never rejected',
      r.ok === true && r.payload.entries.length === feeds.COMPLETED_BOOKS_MAX,
      JSON.stringify({ ok: r.ok, n: r.payload && r.payload.entries.length }));
  }
  {
    const r = feeds.validateCompletedBooksBody({ entries: [
      { name: '', book: 'Wingrunner', date: '2026-09-02' },
      { name: 'Nameless Book', book: '', date: '2026-09-02' },
      { name: 'Bad Date', book: 'Wingrunner', date: 'sometime last spring' },
      { name: 'Future Kid', book: 'Wingrunner', date: '2027-01-01' },
      { name: 'Good Kid', book: 'Wingrunner', date: '2026-09-02' },
    ] }, NOW);
    check('rows with no name, no book, an unreadable date or a future date are dropped — the batch still lands',
      r.ok === true && r.payload.entries.length === 1 && r.payload.entries[0].key === 'good kid',
      JSON.stringify(r.payload.entries));
  }

  // The report's Name-column ordering is undocumented, so both must key alike.
  check('"Last, First" and "First Last" key the same child',
    feeds.normalizeChildName('Sample, Testkid') === 'testkid sample'
    && feeds.normalizeChildName('  Testkid   Sample ') === 'testkid sample',
    `${feeds.normalizeChildName('Sample, Testkid')} vs ${feeds.normalizeChildName('  Testkid   Sample ')}`);

  check('a readable ISO and US date both parse', feeds.parseBookDate('2026-09-02', NOW) === '2026-09-02'
    && feeds.parseBookDate('9/2/2026', NOW) === '2026-09-02' && feeds.parseBookDate('9/2/26', NOW) === '2026-09-02');
  check('an unreadable date is null, never today', feeds.parseBookDate('last Wednesday', NOW) === null
    && feeds.parseBookDate('', NOW) === null && feeds.parseBookDate('13/40/2026', NOW) === null);

  // The lookup the print path uses.
  feeds._resetForTests();
  check('no feed at all means no band (the stock label, instantly)',
    feeds.getCompletedBook('Testkid Sample', NOW) === null);
  const sub = feeds.submitCompletedBooks({ entries: [
    { name: 'Sample, Testkid', book: 'Sparks Wingrunner', date: '2026-09-07' },
    { name: 'Olddie Sample', book: 'Sparks Hangglider', date: '2026-08-01' },
  ] }, NOW);
  check('a well-formed post is accepted', sub.valid === true && sub.throttled === false, JSON.stringify(sub));
  check('a two-day-old completion matches by either name ordering',
    (feeds.getCompletedBook('Testkid Sample', NOW) || {}).book === 'Sparks Wingrunner'
    && (feeds.getCompletedBook('Sample, Testkid', NOW) || {}).book === 'Sparks Wingrunner');
  check('a completion older than the 14-day window is not carried', feeds.getCompletedBook('Olddie Sample', NOW) === null);
  check('the second post inside the throttle window is reported, not applied',
    feeds.submitCompletedBooks({ entries: [{ name: 'Throttled Kid', book: 'Wingrunner', date: '2026-09-07' }] }, NOW).throttled === true
    && feeds.getCompletedBook('Throttled Kid', NOW) === null);
  // One POST per club: a second club's payload must MERGE, not replace.
  const later = NOW + 10000;
  feeds.submitCompletedBooks({ entries: [{ name: 'Second Club', book: 'Grand Prix', date: '2026-09-07' }] }, later);
  check('a second club\'s post merges rather than replacing the first',
    (feeds.getCompletedBook('Testkid Sample', later) || {}).book === 'Sparks Wingrunner'
    && (feeds.getCompletedBook('Second Club', later) || {}).book === 'Grand Prix');
  feeds.submitCompletedBooks({ entries: [{ name: 'Testkid Sample', book: 'Sparks Skystormer', date: '2026-09-09' }] }, later + 10000);
  check('a newer completion for the same child wins',
    (feeds.getCompletedBook('Testkid Sample', later + 10000) || {}).book === 'Sparks Skystormer');
  // Read-time window check: a server left running for a month must not still
  // be banding September.
  check('the window is re-checked on READ, not only on write',
    feeds.getCompletedBook('Testkid Sample', NOW + 30 * 24 * 60 * 60 * 1000) === null);
  feeds._resetForTests();
  check('_resetForTests clears the feed', feeds.getCompletedBook('Testkid Sample', NOW) === null);

  // Wiring: this feed must never reach the public channel, and the band must
  // never sit in front of a print.
  const trophySrc = require('./server-source.cjs')();
  check('/feed/completed-books is not registered as a publishing feed',
    /app\.post\('\/feed\/completed-books', \(req, res\) => \{/.test(trophySrc)
    && !/app\.post\('\/feed\/completed-books',\s*makeFeedRoute/.test(trophySrc)
    && !/FEED_NAMES = \[[^\]]*completed/.test(
      require('fs').readFileSync(path.join(__dirname, '..', 'print-server', 'feeds.js'), 'utf8')));
  check('the band lookup is synchronous — no await between a child and a label',
    !/await feeds\.getCompletedBook/.test(trophySrc));
  check('the band lookup is wrapped so a feed error cannot stop the print',
    /feeds\.getCompletedBook[\s\S]{0,900}catch \{ \/\* a decoration must never stop a label/.test(trophySrc));
  const feedsSrc = require('fs').readFileSync(
    path.join(__dirname, '..', 'print-server', 'feeds.js'), 'utf8');
  check('the completed-books state is never published from feeds.js',
    !/completedBooksState[\s\S]{0,400}events\.publish/.test(feedsSrc) && !/require\('\.\/events'\)/.test(feedsSrc));
  check('the station feeds the Worker\'s books bundle to it, over loopback',
    /local\('\/feed\/completed-books', \{ entries: rec\.entries \}\)/.test(require('fs').readFileSync(path.join(__dirname, '..', 'print-server', 'job-puller.js'), 'utf8')));
}

// ── Late "Go to:" routing: the club schedule's time slots ──────────────────
// A late child is sent where their club is NOW: the club's slot that started
// last. With no rows of its own, this computer routes by the church's printed
// 2026-27 schedule.
{
  const at = (hm) => { const [h, m] = hm.split(':').map(Number); return new Date(2026, 9, 7, h, m); };
  applySavedConfig({ schedule: [] });
  check('the default schedule has every club', ['Puggles', 'Cubbies', 'Sparks', 'T&T', 'Trek', 'Journey']
    .every(c => DEFAULT_SCHEDULE.some(r => r.club === c)));
  check('no Go to line within the grace after the club starts', lateGoToLine('Cubbies', at('17:55')) === '');
  check('just past the grace: the first slot', lateGoToLine('Cubbies', at('17:56')) === 'Go to: Free Time, Fellowship Hall');
  check('Cubbies at 6:10: small group', lateGoToLine('Cubbies', at('18:10')) === 'Go to: Small Group, Large Classroom');
  check('Cubbies at 7:10: games', lateGoToLine('Cubbies', at('19:10')) === 'Go to: Games, Fellowship Hall');
  check('Sparks at 6:40: games', lateGoToLine('Sparks', at('18:40')) === 'Go to: Games, Fellowship Hall');
  check('T&T at 6:45: large group', lateGoToLine('T&T', at('18:45')) === 'Go to: Large Group, Child Discipleship Wing');
  check('Trek and Journey part at 7:00',
    lateGoToLine('Trek', at('19:05')) === 'Go to: Small Group, Child Discipleship Wing'
    && lateGoToLine('Journey', at('19:05')) === 'Go to: Small Group, Youth Building');
  check('a slot starts exactly on its minute', lateGoToLine('Puggles', at('19:00')) === 'Go to: Games, Fellowship Hall');
  check('an unknown club gets no line', lateGoToLine('Choir', at('19:00')) === '');
  check('before the night, a club\'s row is its first slot', scheduleRowFor('Sparks', at('16:00')).location === 'Small Group');
  check('every default line fits the label\'s 48 characters', DEFAULT_SCHEDULE.every(r => `Go to: ${r.location}, ${r.room}`.length <= 48));

  // This computer's own rows replace the default entirely, in any order.
  applySavedConfig({ schedule: [
    { club: 'Sparks', startTime: '19:00', location: 'Music', room: 'Rm 4' },
    { club: 'Sparks', startTime: '18:00', location: 'Crafts', room: 'Rm 2' },
  ] });
  check('own rows: the slot under way, whatever order they are saved in', lateGoToLine('Sparks', at('18:20')) === 'Go to: Crafts, Rm 2'
    && lateGoToLine('Sparks', at('19:30')) === 'Go to: Music, Rm 4');
  check('own rows: grace counts from the earliest slot', lateGoToLine('Sparks', at('18:10')) === '');
  check('own rows: a club they do not list gets no line', lateGoToLine('Cubbies', at('19:10')) === '');
  applySavedConfig({ schedule: [] });
}

console.log('what a log line may say (IP-20261223-05)');
{
  const { logId, logErrorPlace, logError, logUncaught, consentForLog } = require('../print-server/server/log-safe');
  check('a child is their TwoTimTwo number', logId('101') === ' (clubber 101)' && logId(101) === ' (clubber 101)');
  check('or nobody, when what came is not a number', logId(null) === '' && logId('') === '' && logId('Ella Sample') === '' && logId('101 Ella') === '');
  let e = null;
  try { JSON.parse('Ella Sample, peanuts'); } catch (x) { e = x; }
  check('a file that is not JSON is named by the kind of error, not by its words',
    [logError(e), logErrorPlace(e), logUncaught(e)].every((s) => /SyntaxError/.test(s) && !/Ella|peanuts/.test(s)), `${logError(e)} | ${logUncaught(e)}`);
  const other = new Error('the printer is offline');
  check('any other error keeps its message', logError(other) === 'the printer is offline' && logUncaught(other) === other && logError('odd') === 'odd');
  check('while a child\'s row is read, only the kind and the place', /^Error in test-server-helpers\.cjs:\d+$/.test(logErrorPlace(other)) || logErrorPlace(other) === 'Error', logErrorPlace(other));

  const consent = consentForLog(rosterConsentSummary(['Yes', 'No', 'See mom', 'See mom', 'See mom', 'ask Zebedee first'].map((MedRelease) => ({ MedRelease }))));
  check('a photo answer typed as a note is counted, not quoted; plain answers are shown',
    JSON.stringify(consent.medValues) === JSON.stringify({ Yes: 1, No: 1, 'See mom': 3, '(a note)': 1 })
    && consent.unrecognized.join() === 'See mom,(a note)' && !/Zebedee/.test(consentWarningFor(consent) || ''), JSON.stringify(consent));

  // One word can be a name, and so can a note on the rows of three children of one family.
  const typed = ['Zebedee', 'peanuts', 'Zebedee-says-no', 'EllaSample', 'No - ask Zebedee', 'Z\u00e9bed\u00e9e', 'call 555-0100', 'ask Zebedee first', 'ask Zebedee first', 'ask Zebedee first', 'not signed', 'Signed 9/1/2026', '?'];
  const quiet = consentForLog(rosterConsentSummary(typed.map((MedRelease) => ({ MedRelease }))));
  check('no one-word name, food, number or family note is quoted',
    JSON.stringify(quiet.medValues) === JSON.stringify({ '(a note)': 10, 'not signed': 1, 'Signed 9/1/2026': 1, '?': 1 })
    && quiet.unrecognized.join() === '(a note)', JSON.stringify(quiet));

  // No line of the server's or the app's own code puts a name, an allergy or a photo answer in the
  // log. Each call is read whole, also over several lines; counting rows that have a name is fine.
  const root = path.join(__dirname, '..');
  // Every folder whose code can write a log line, with the least number of files it has to give: until 13.0.0 the app's own
  // files were in none of them, and one total for all of them was met by the print server alone.
  const FOLDERS = { 'print-server': 25, 'print-server/server': 30, 'electron-app': 1, 'electron-app/src': 30, 'electron-app/src/display': 15 };
  const inFolder = (d) => fs.readdirSync(path.join(root, d)).filter((f) => /\.c?js$/.test(f)).map((f) => path.join(root, d, f));
  const short = Object.entries(FOLDERS).filter(([d, least]) => inFolder(d).length < least).map(([d]) => d);
  const files = Object.keys(FOLDERS).flatMap(inFolder);
  const CHILD = /\b(?:(?:first|last|full|child|friend|kid|clubber|leader)_?names?|displayName|family|awardText|allerg\w*|noPhoto|MedRelease|PhotoRelease)\b(?![\w ]*\?)|\.(?:name|first|last|notes|text)\b(?![\w ]*\?)/i;
  const logCalls = (text) => [...text.matchAll(/^(?!\s*(?:\/\/|\*)).*?\b(?:console\.(?:log|warn|error|info)|(?<!function )log)\(/gm)].map((m) => {
    const from = m.index + m[0].length;
    let end = from;
    for (let open = 1; end < text.length && end - from < 600; end += 1) {
      if (text[end] === '(') open += 1;
      else if (text[end] === ')') open -= 1;
      if (open === 0) break;
    }
    return text.slice(from, end);
  });
  // `e.name` and `err.name` are the kind of an error, not a person; but in a list (`rows.map((e) => e.name)`) they may be one.
  const kindOfError = (c) => (/\b(?:e|err)\)?\s*=>/.test(c) ? c : c.replace(/(?<![\w.])(?:e|err)\.name\b/g, ''));
  const tells = (text) => logCalls(text).filter((c) => CHILD.test(kindOfError(c.replace(/\.filter\(r => [^()]*\)\.length/g, ''))));
  check('the reader of log lines sees a name, also on a second line', ['console.log(`x ${rec.FirstName}`)', 'console.warn("x",\n  entry.name)', 'log(allergies.join())', 'log(rows.map((e) => e.name))', 'log(`${child.e.name}`)', 'log(e.name, child.name)'].every((t) => tells(t).length === 1)
    && ['console.log(`${rows.filter(r => r.FirstName && r.LastName).length} rows`)', 'log(`failed: ${(e && (e.code || e.name)) || "fault"}`)', 'log("failed", err.name)'].every((t) => tells(t).length === 0));
  const told = files.flatMap((f) => tells(fs.readFileSync(f, 'utf8')).map((c) => `${path.basename(f)}: ${c.trim().slice(0, 120)}`));
  check('no log line of the print server or the app holds a name, an allergy or a photo answer', short.length === 0 && told.length === 0, [...short.map((d) => `too few files read in ${d}`), ...told].join(' / '));

  // The words a volunteer reads in the app's own warnings (13.0.0): the places that exist now, no dash as
  // punctuation, never the old app's name or the old dashboard's tabs.
  {
    const shown = ['server/spooler.js', 'server/updates.js', 'brand.js', 'server/lifecycle.js'].flatMap((f) => {
      const text = fs.readFileSync(path.join(root, 'print-server', f), 'utf8');
      return [...text.matchAll(/(?:message:|fireOpsAlert\()\s*([`'"][^\n]*)/g)].map((m) => `${f}: ${m[1]}`);
    });
    const bad = shown.filter((l) => /\u2014|\u2192|Diagnostics|[Dd]ashboard|Club Label Printer|live frames|sync service is not/.test(l));
    check('warnings and notices say the places that exist, with no dashes and no old names', shown.length >= 12 && bad.length === 0, bad.join(' / '));
    const html = fs.readFileSync(path.join(root, 'print-server', 'server', 'http.js'), 'utf8');
    check('the page on port 3456 no longer says check-in prints with no internet', /use the paper sheet at the desk/.test(html) && !/check-in still prints at the desk/.test(html));
  }
}

console.log('');
console.log(`${passed} passed, ${failed} failed`);
__suiteFinished = true;
process.exit(failed > 0 ? 1 : 0);
