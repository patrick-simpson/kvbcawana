'use strict';
// What the window may draw (src/window-scene.js): never more than the answer says.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { scene, MOODS, FRONTS, TONES, CHIP_WORDS } = require('../src/window-scene');
const { answer, STATES } = require('../src/answer');
const { nothingKnown, NOT_KNOWN } = require('../src/window-facts');

const MIN = 60 * 1000;
const NOW = Date.UTC(2027, 0, 6, 23, 15); // Wednesday, January 6, 2027, 6:15 pm at the church

/** A computer that prints and runs the lobby TV, on a good club night. `patches`: {part: {fact: value}}. */
function facts(...patches) {
  const f = nothingKnown(NOW);
  const base = {
    computer: { setUp: 'yes', name: 'Check-in desk', tags: 'yes', screen: 'yes', version: '13.0.0' },
    server: { state: 'running', gaveUp: 'no' }, signIn: { tags: 'in', app: 'in' }, station: { state: 'taking' }, internet: { state: 'ok' },
    printer: { name: 'D450 BT', state: 'ok', lookedAt: NOW - 30000, ageMs: 30000, fixing: 'no' },
    labels: { printing: 'no', waiting: 0, check: 0, failing: 'no', today: 12, lastAt: NOW - MIN, practice: 'no' },
    children: { count: 84, readAt: NOW - 24 * 60 * MIN },
    screen: { id: 'lobby', cast: 'no', from: 16 * 60, until: 20 * 60, tvName: 'LG TV', up: 'yes', why: 'schedule', tv: 'there', page: 'ok' },
    update: { state: 'up to date' },
    night: { today: 'yes', phase: 'check-in', next: '2027-01-06', date: '2027-01-06', minutes: 18 * 60 + 15 },
  };
  for (const from of [base, ...patches]) for (const [k, v] of Object.entries(from)) Object.assign(f[k], v);
  return f;
}
const PRINT_ONLY = { computer: { screen: 'no' }, screen: { id: NOT_KNOWN, up: NOT_KNOWN } };
const TV_ONLY = { computer: { tags: 'no' }, printer: { name: NOT_KNOWN, state: NOT_KNOWN }, labels: { printing: NOT_KNOWN, failing: NOT_KNOWN, check: NOT_KNOWN, practice: NOT_KNOWN }, server: { state: NOT_KNOWN }, signIn: { tags: NOT_KNOWN } };
const GONE = { internet: { state: 'gone', since: NOW - 3 * MIN, lastTry: NOW - 1000 } };
const look = (...patches) => { const f = facts(...patches); const a = answer(f); return { ...scene(f, a), id: a.id }; };

describe('all is well', () => {
  it('both things are in their colors and nothing is said to be wrong', () => {
    const { id, ...s } = look();
    assert.equal(id, 'ready');
    assert.deepEqual(s, {
      mood: 'calm', front: 'printer', solo: false,
      printer: { tone: 'good', kind: 'd450', tag: 'none' },
      tv: { tone: 'good', shows: 'lobby', name: 'Lobby screen' },
      chips: { printer: { word: 'Ready', tone: 'good' }, tv: { word: 'On', tone: 'good' } },
    });
  });

  it('while a tag prints only the tag and the small sign are different', () => {
    const calm = look();
    const busy = look({ labels: { printing: 'yes' } });
    assert.equal(busy.id, 'printingcount');
    assert.equal(busy.printer.tag, 'printing');
    assert.deepEqual(busy.chips.printer, { word: 'Printing', tone: 'work' });
    assert.deepEqual({ ...busy, id: '', printer: { ...busy.printer, tag: 'none' }, chips: calm.chips }, { ...calm, id: '' });
  });

  it('a computer with one job has one thing', () => {
    const p = look(PRINT_ONLY);
    assert.deepEqual([p.front, p.solo, p.tv, p.chips.tv], ['printer', true, null, null]);
    const t = look(TV_ONLY);
    assert.deepEqual([t.front, t.solo, t.printer, t.chips.printer, t.tv.shows], ['tv', true, null, null, 'lobby']);
  });

  it('only the D450 is drawn as the D450', () => {
    assert.equal(look({ printer: { name: 'Phomemo d450 (Copy 1)' } }).printer.kind, 'd450');
    for (const name of ['DYMO LabelWriter 450', 'Label printer', NOT_KNOWN]) assert.equal(look({ printer: { name } }).printer.kind, 'other', name);
  });
});

describe('each trouble looks like itself', () => {
  const cases = [
    // name, patches, mood, front, printer's tone and word, TV's tone and word
    ['the printer is not connected', [{ printer: { state: 'offline' } }], 'look', 'printer', 'look Look', 'good On'],
    ['and a try to bring it back failed', [{ printer: { state: 'offline', lastFix: 'failed', lastFixAt: NOW - MIN } }], 'look', 'printer', 'bad Look', 'good On'],
    ['it is being fixed', [{ printer: { state: 'offline', fixing: 'yes' } }], 'working', 'printer', 'work Waiting', 'good On'],
    ['the part that prints stopped', [{ server: { state: 'stopped' } }], 'stopped', 'printer', 'bad Stopped', 'good On'],
    ['the last tag did not print', [{ labels: { failing: 'yes' } }], 'stopped', 'printer', 'bad Stopped', 'good On'],
    ['a jam, which is why it did not print', [{ labels: { failing: 'yes' }, printer: { state: 'jam' } }], 'look', 'printer', 'look Look', 'good On'],
    ['signed out', [{ signIn: { tags: 'out' } }], 'stopped', 'lock', 'none Waiting', 'good On'],
    ['no internet on a club night', [GONE], 'stopped', 'sheet', 'none Waiting', 'good On'],
    ['no internet on another day', [GONE, { night: { today: 'no', phase: 'another day' } }], 'stopped', 'laptop', 'none Waiting', 'good On'],
    ['the date is wrong', [{ labels: { failing: 'date' } }], 'stopped', 'laptop', 'none Waiting', 'good On'],
    ['one tag to check', [{ labels: { check: 1 } }], 'look', 'printer', 'look Look', 'good On'],
    ['the TV is gone', [{ screen: { tv: 'gone' } }], 'look', 'tv', 'good Ready', 'look Look'],
    ['the page did not load', [{ screen: { page: 'failed' } }], 'look', 'tv', 'good Ready', 'look Look'],
    ['Cast is signed out', [{ screen: { id: 'cast', cast: 'yes', why: 'always' }, signIn: { app: 'out' } }], 'look', 'lock', 'good Ready', 'look Look'],
    ['updating', [{ update: { state: 'installing' } }], 'working', 'star', 'none Waiting', 'none Waiting'],
    ['nothing is known yet', [{ printer: { state: NOT_KNOWN, lookedAt: NOT_KNOWN, ageMs: NOT_KNOWN }, screen: { up: NOT_KNOWN } }], 'unknown', 'printer', 'none Checking', 'none Checking'],
    ['the TV is dark until the next club night', [{ screen: { up: 'no', why: 'hidden' } }], 'calm', 'printer', 'good Ready', 'none Dark'],
  ];
  for (const [name, patches, mood, front, printer, tv] of cases) {
    it(name, () => {
      const s = look(...patches);
      assert.deepEqual([s.mood, s.front, `${s.printer.tone} ${s.chips.printer.word}`, `${s.tv.tone} ${s.chips.tv.word}`], [mood, front, printer, tv]);
    });
  }

  it('a tag nobody saw is asked about, and never drawn as come out', () => {
    assert.equal(look({ labels: { check: 2 } }).printer.tag, 'asked');
    assert.equal(look({ labels: { practice: 'yes' } }).printer.tag, 'none');
  });

  it('a computer that is not set up shows only itself, calmly', () => {
    const s = look({ computer: { setUp: 'no', tags: 'no', screen: 'no' } });
    assert.deepEqual([s.id, s.mood, s.front, s.printer, s.tv], ['hello', 'calm', 'laptop', null, null]);
  });
});

describe('it never draws what the app does not know', () => {
  // Every state of each part, two parts at a time, on the three kinds of computer.
  const PARTS = [
    ...['starting', 'hung', 'port taken', 'broken', 'stopped', NOT_KNOWN].map((state) => ({ server: { state } })),
    ...['out', NOT_KNOWN].map((tags) => ({ signIn: { tags } })), { signIn: { app: 'out' } },
    { station: { state: 'refused' } }, { station: { state: 'waiting', since: NOW - 5 * MIN } }, { station: { state: NOT_KNOWN } },
    GONE, { internet: { state: 'service', since: NOW - 3 * MIN, lastTry: NOW - 1000 } }, { internet: { state: NOT_KNOWN } },
    ...['offline', 'missing', 'unset', 'out', 'paper', 'jam', 'open', 'paused', 'error', 'stuck', NOT_KNOWN].map((state) => ({ printer: { state } })),
    { printer: { fixing: 'yes' } }, { labels: { printing: 'yes' } }, { labels: { check: 1 } }, { labels: { practice: 'yes' } }, { labels: { practice: NOT_KNOWN } },
    ...['yes', 'date', 'key', NOT_KNOWN].map((failing) => ({ labels: { failing } })),
    ...['lobby', 'projector', 'journey', 'classroom', NOT_KNOWN].map((id) => ({ screen: { id } })), { screen: { id: 'cast', cast: 'yes', why: 'always' } },
    ...['gone', 'none chosen', NOT_KNOWN].map((tv) => ({ screen: { tv } })), ...['loading', 'failed', NOT_KNOWN].map((page) => ({ screen: { page } })),
    ...['hidden', 'off', NOT_KNOWN].map((why) => ({ screen: { up: 'no', why } })), { screen: { up: NOT_KNOWN } }, { screen: { why: 'black' } },
    { update: { state: 'installing' } }, { update: { state: 'ready', since: NOW - 60 * MIN } }, { screen: { turnsOffAt: NOW + MIN } },
    { night: { today: 'no', phase: 'another day', next: '2027-01-13' } }, { computer: { setUp: 'no', tags: 'no', screen: 'no' } }, { computer: { tags: 'no', screen: 'no' } },
  ];
  const all = [];
  for (const kind of [{}, PRINT_ONLY, TV_ONLY]) for (const a of PARTS) for (const b of PARTS) { const f = facts(kind, a, b); all.push([f, answer(f)]); }

  it('its words are all from its own short lists', () => {
    for (const [f, a] of all) {
      const s = scene(f, a);
      assert.ok(MOODS.includes(s.mood) && FRONTS.includes(s.front), a.id);
      for (const t of [s.printer, s.tv, s.chips.printer, s.chips.tv]) if (t) assert.ok(TONES.includes(t.tone), a.id);
      for (const c of [s.chips.printer, s.chips.tv]) if (c) assert.ok(CHIP_WORDS.includes(c.word), `${a.id} ${c.word}`);
      if (s.front === 'printer') assert.ok(s.printer, `${a.id}: a printer in front that this computer does not have`);
      if (s.front === 'tv') assert.ok(s.tv, `${a.id}: a TV in front that this computer does not have`);
    }
  });

  it('the printer has its colors only when the answer calls it and the tags fine', () => {
    for (const [f, a] of all) {
      const s = scene(f, a);
      if (!s.printer || s.printer.tone !== 'good') continue;
      const level = (job) => a.rows.filter((r) => r.job === job).map((r) => r.level);
      assert.deepEqual(level('Label printer'), ['ready'], a.id);
      assert.ok(level('Name tags').every((l) => l === 'ready' || f.labels.printing === 'yes'), a.id);
      assert.notEqual(a.id, 'updating');
    }
  });

  it('a TV shows a screen only when that page is known to be there, on a TV that is there', () => {
    for (const [f, a] of all) {
      const s = scene(f, a);
      if (!s.tv || ['unknown', 'dark'].includes(s.tv.shows)) continue;
      assert.deepEqual([f.screen.up, f.screen.page, f.screen.tv, s.tv.shows], ['yes', 'ok', 'there', f.screen.id], a.id);
      assert.equal(s.tv.tone, 'good');
      assert.notEqual(a.id, 'updating');
    }
  });

  it('calm is calm: nothing red or yellow in it, and a stopped or missing thing never hides behind it', () => {
    for (const [f, a] of all) {
      const s = scene(f, a);
      const tones = [s.printer, s.tv].filter(Boolean).map((t) => t.tone);
      if (s.mood === 'calm' && s.front !== 'laptop') assert.ok(!tones.some((t) => t === 'bad' || t === 'look'), `${a.id} ${tones}`);
      if (a.level === 'stopped') assert.equal(s.mood, 'stopped', a.id);
    }
  });

  it('it holds nothing private: no name a person gave, no number, no time', () => {
    const f = facts({ computer: { name: 'Pat\'s computer' }, printer: { name: 'D450 of Pat' }, screen: { tvName: 'Pat\'s TV' } });
    assert.doesNotMatch(JSON.stringify(scene(f, answer(f))).replace('d450', ''), /Pat|\d/);
  });
});

it('every answer that can speak has a mood and a thing in front', () => {
  const { WORDS } = require('../src/answer');
  for (const id of Object.keys(STATES)) {
    if (!WORDS.say[id].sentence) continue;
    const s = scene(facts(), { ...answer(facts()), id, level: STATES[id].level });
    assert.ok(MOODS.includes(s.mood) && FRONTS.includes(s.front), id);
  }
});
