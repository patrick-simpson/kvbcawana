// The leaders' spreadsheet rows: upsert by car # + sign-up id, Changed / Removed / Cancelled,
// struck through and never deleted; the file names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HEADERS, STATUS, emailsJoined, findRow, planRows, signedUpWords } from '../rows.mjs';
import { sheetFileName } from '../../../shared/raceSheet.js';
import { GP_SEASON_DEFAULT as season } from '../../../shared/grandPrix.js';

const ID = 'A'.repeat(22);
const OTHER = 'B'.repeat(22);
const entry = { at: '2027-01-10T15:00:00.000Z', build: true };

test('the headers A-I and the hidden J', () => {
  assert.deepEqual(HEADERS, ['Car #', 'First name', 'Last name', 'League', 'Pays $5', 'Build day', 'Signed up', 'Status', 'Parent email', 'Sign-up id']);
  assert.equal(signedUpWords(entry.at), 'Jan 10, 2027, 10:00 AM');
});

test("a new sign-up: one row per racer, the typed and on-file emails, every sheet saved", () => {
  const p = planRows({
    kind: 'print', signup: ID, season, entry, emails: ['Typed@Example.org', 'madqf@gmail.com', 'typed@example.org'],
    racers: [
      { car: 12, first: 'Zebulon', last: 'Racewell', league: 'junior', pays: false },
      { car: 100, first: 'Pat', last: 'Racewell', league: 'adult', pays: true },
      { car: null, first: 'Jo', last: 'Racewell', league: 'senior', pays: false },
    ],
    rows: [[5, 'Someone', 'Else', 'Junior', 'No', 'No', '', STATUS.new, '', OTHER]],
  });
  assert.equal(p.updates.length, 0);
  assert.deepEqual(p.appends[0], [12, 'Zebulon', 'Racewell', 'Junior', 'No', 'Yes', 'Jan 10, 2027, 10:00 AM', 'Signed up', 'typed@example.org, madqf@gmail.com', ID]);
  assert.equal(p.appends[1][4], 'Yes');
  assert.equal(p.appends[2][0], 'TBD');
  assert.equal(p.pdfs.length, 3);
  assert.deepEqual(p.strike, []);
});

test("a change: Changed, a new PDF only for a new league or name, a removed racer struck through, a sibling keeps its row's names", () => {
  const rows = [
    [12, 'Zebulon', 'Racewell', 'Junior', 'No', 'Yes', 'x', STATUS.new, 'madqf@gmail.com', ID],
    [13, 'Oliver', 'Quillfeather', 'Junior', 'No', 'Yes', 'x', STATUS.new, 'madqf@gmail.com', ID],
    [14, 'Gone', 'Racewell', 'Junior', 'No', 'Yes', 'x', STATUS.new, '', ID],
    [15, 'Not', 'Mine', 'Junior', 'No', 'Yes', 'x', STATUS.new, '', OTHER],
  ];
  // Zebulon unchanged; Oliver (a sibling: no name sent) moved to Senior with a new number.
  const p = planRows({
    kind: 'update', signup: ID, season, entry, emails: ['typed@example.org'], rows,
    racers: [{ car: 12, prev: 12, first: 'Zebulon', last: 'Racewell', league: 'junior', pays: false }, { car: 50, prev: 13, league: 'senior', pays: false }],
  });
  assert.deepEqual(p.updates.find((u) => u.index === 0).values.slice(7, 9), [STATUS.new, 'typed@example.org, madqf@gmail.com']);
  assert.deepEqual(p.appends, [[50, 'Oliver', 'Quillfeather', 'Senior', 'No', 'Yes', 'Jan 10, 2027, 10:00 AM', STATUS.changed, 'typed@example.org, madqf@gmail.com', ID]]);
  assert.deepEqual(p.pdfs.map((r) => sheetFileName(r)), ['050 Quillfeather, Oliver.pdf']);
  // Oliver's old row and the racer taken off: Removed and struck, never deleted; the other family untouched.
  assert.deepEqual([...p.strike].sort(), [1, 2]);
  assert.equal(p.updates.find((u) => u.index === 2).values[7], STATUS.removed);
  assert.ok(!p.updates.some((u) => u.index === 3));
  // A rename is Changed, with a new PDF.
  const q = planRows({ kind: 'update', signup: ID, season, entry, rows, racers: [{ car: 12, prev: 12, first: 'Zeb', last: 'Racewell', league: 'junior', pays: false }] });
  assert.equal(q.updates.find((u) => u.index === 0).values[7], STATUS.changed);
  assert.equal(q.pdfs.length, 1);
  // A racer added by the change is "Signed up"; so is one whose row was never written.
  const a = planRows({ kind: 'update', signup: ID, season, entry, rows: rows.slice(0, 1), racers: [
    { car: 12, prev: 12, first: 'Zebulon', last: 'Racewell', league: 'junior', pays: false },
    { car: 16, prev: null, first: 'Jo', last: 'Racewell', league: 'junior', pays: false },
    { car: null, prev: null, first: 'Pat', last: 'Racewell', league: 'adult', pays: true },
    { car: 17, prev: 17, first: 'Ann', last: 'Racewell', league: 'junior', pays: false }] });
  assert.deepEqual(a.appends.map((r) => [r[0], r[7]]), [[16, STATUS.new], ['TBD', STATUS.new], [17, STATUS.new]]);
});

test('a change with a tapped racer who has no number yet: their TBD row is kept and followed, never struck off', () => {
  const tbd = (first, league = 'Senior') => ['TBD', first, 'Quillfeather', league, 'No', 'Yes', 'x', STATUS.new, '', ID];
  const zeb = [12, 'Zebulon', 'Racewell', 'Junior', 'No', 'Yes', 'x', STATUS.new, '', ID];
  const z = { car: 12, prev: 12, first: 'Zeb', last: 'Racewell', league: 'junior', pays: false };
  const o = { car: null, prev: null, kept: true, only: true, league: 'senior', pays: false };   // `only`: the Worker knows nobody else ever had no number
  const plan = (rows, racers) => planRows({ kind: 'update', signup: ID, season, entry, rows, racers });
  const a = plan([zeb, tbd('Oliver')], [z, o]);
  assert.deepEqual(a.updates.map((u) => [u.values[0], u.values[1], u.values[7]]), [[12, 'Zeb', STATUS.changed], ['TBD', 'Oliver', STATUS.new]]);
  assert.deepEqual([a.strike, a.appends], [[], []]);
  // A page of before does not say they were kept: the row is left as it is.
  assert.deepEqual(plan([zeb, tbd('Oliver')], [z, { ...o, kept: undefined, only: undefined }]).strike, []);
  // Two TBD rows and one of them left: nobody can tell which, so neither is struck off.
  assert.deepEqual(plan([zeb, tbd('Oliver'), tbd('Ann')], [z, o]).strike, []);
  // Others had no number too: the one row left may be a renamed or removed racer's, so it is left as it is, with no name taken from it.
  const jo = { car: null, prev: null, kept: true, first: 'Jo', last: 'Quillfeather', league: 'senior', pays: false };
  for (const x of [{ ...o, only: undefined }, { ...o, only: undefined, car: 13, league: 'junior' }]) {
    const b = plan([tbd('Jo'), tbd('Oliver')], [jo, x]);
    assert.deepEqual([b.updates.map((u) => [u.index, u.values[1]]), b.appends, b.strike, b.pdfs], [[[0, 'Jo']], [], [], []]);
  }
  // Moved to a league with numbers left: the new row has their name and says Changed, the TBD row is struck.
  const c = plan([zeb, tbd('Oliver')], [z, { ...o, car: 13, league: 'junior' }]);
  assert.deepEqual(c.appends.map((r) => [r[0], r[1], r[7]]), [[13, 'Oliver', STATUS.changed]]);
  assert.deepEqual(c.strike, [1]);
  // Everyone without a number has left: their row is struck as before.
  assert.deepEqual(plan([zeb, tbd('Oliver')], [z]).strike, [1]);
});

test('a league change that never reached the spreadsheet: their row is found by the number before it, never struck off as removed', () => {
  const row = (n, first) => [n, first, 'Quillfeather', 'Junior', 'No', 'Yes', 'x', STATUS.new, '', ID];
  const rows = [row(1, 'Zebulon'), row(2, 'Oliver')];
  const z = { car: 1, prev: 1, first: 'Zebulon', last: 'Quillfeather', league: 'junior', pays: false };
  const plan = (racers) => planRows({ kind: 'update', signup: ID, season, entry, rows, racers });
  // The Worker knows #51 was #50 and #2 before.
  const a = plan([z, { car: 51, prev: 50, from: [50, 2], league: 'senior', pays: false }]);
  assert.deepEqual(a.appends.map((r) => [r[0], r[1], r[7]]), [[51, 'Oliver', STATUS.changed]]);
  assert.deepEqual(a.strike, [1]);
  // It does not (changed by the Worker of before): the row cannot be told, so none is struck off.
  assert.deepEqual(plan([z, { car: 50, prev: 50, league: 'senior', pays: false }]).strike, []);
  // Known never to have had another number, and no row: the row left over is somebody else's, and is struck.
  const c = plan([z, { car: 50, prev: null, from: [], league: 'senior', pays: false }]);
  assert.deepEqual([c.strike, c.appends], [[1], []]);
});

test('a cancel: every row of the sign-up Cancelled and struck through, none deleted, none added', () => {
  const rows = [
    [12, 'Zebulon', 'Racewell', 'Junior', 'No', 'Yes', 'x', STATUS.new, 'a@b.co', ID],
    [15, 'Not', 'Mine', 'Junior', 'No', 'Yes', 'x', STATUS.new, '', OTHER],
    [16, 'Pat', 'R', 'Adult', 'Yes', 'Yes', 'x', STATUS.changed, '', ID],
  ];
  const p = planRows({ kind: 'cancel', signup: ID, season, entry: null, racers: [], rows });
  assert.deepEqual(p.updates.map((u) => [u.index, u.values[7]]), [[0, 'Cancelled'], [2, 'Cancelled']]);
  assert.deepEqual(p.strike, [0, 2]);
  assert.equal(p.appends.length, 0);
  assert.equal(p.updates[0].values[1], 'Zebulon');
});

test('finding a row, the emails, the file names', () => {
  const rows = [[12, 'A', 'B', '', '', '', '', '', '', ID], ['TBD', 'Jo', 'R', '', '', '', '', '', '', ID]];
  assert.equal(findRow(rows, ID, 12), 0);
  assert.equal(findRow(rows, OTHER, 12), -1);
  assert.equal(findRow(rows, ID, null, { first: 'Jo', last: 'R' }), 1);
  assert.equal(emailsJoined('a@b.co, C@D.org', ['c@d.org', 'not an email']), 'a@b.co, c@d.org');
  assert.equal(sheetFileName({ first: 'Zebulon', last: 'Racewell', car: 7 }), '007 Racewell, Zebulon.pdf');
  assert.equal(sheetFileName({ first: 'Ann', last: 'Lee', car: 100 }), '100 Lee, Ann.pdf');
});
