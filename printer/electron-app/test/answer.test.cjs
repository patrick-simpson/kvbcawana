'use strict';
// The one answer (src/answer.js): what it says, that it is true, and that its words are plain.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { answer, about, WORDS, STATES, LEVELS, PAPER_STEPS } = require('../src/answer');
const { createWindowFacts, nothingKnown, NOT_KNOWN } = require('../src/window-facts');
const { SCREENS } = require('../src/display/screens');
const { ACTIONS, HELP_CARDS, checkAction } = require('../src/window-actions');
const { createDeviceSync } = require('../src/device-sync');

const MIN = 60 * 1000;
// Wednesday, January 6, 2027, 5:40 pm at the church.
const NOW = Date.UTC(2027, 0, 6, 22, 40);

/** A computer that prints and runs the lobby TV, on a good club night. `patch`: {part: {fact: value}}. */
function facts(patch = {}) {
  const f = nothingKnown(NOW);
  const base = {
    computer: { setUp: 'yes', name: 'Check-in desk', tags: 'yes', screen: 'yes', version: '13.0.0' },
    server: { state: 'running', gaveUp: 'no' },
    signIn: { tags: 'in', app: 'in' },
    station: { state: 'taking' },
    internet: { state: 'ok' },
    printer: { name: 'D450', state: 'ok', lookedAt: NOW - 30000, ageMs: 30000, fixing: 'no' },
    labels: { printing: 'no', waiting: 0, check: 0, failing: 'no', today: 0, practice: 'no' },
    children: { count: 84, readAt: NOW - 24 * 60 * MIN },
    screen: { id: 'lobby', cast: 'no', from: 16 * 60, until: 20 * 60, tvName: 'LG TV', up: 'yes', why: 'schedule', tv: 'there', page: 'ok' },
    update: { state: 'up to date' },
    night: { today: 'yes', phase: 'check-in', next: '2027-01-06', date: '2027-01-06', minutes: 17 * 60 + 40 },
  };
  for (const from of [base, patch]) for (const [k, v] of Object.entries(from)) Object.assign(f[k], v);
  return f;
}
const TV = { computer: { tags: 'no', screen: 'yes' }, signIn: { tags: NOT_KNOWN }, server: { state: NOT_KNOWN }, station: { state: NOT_KNOWN }, printer: { state: NOT_KNOWN, lookedAt: NOT_KNOWN } };
const PRINT_ONLY = { computer: { screen: 'no' } };
const GONE = { internet: { state: 'gone', since: NOW - 2 * MIN, lastTry: NOW - 1000 } };
const merge = (...patches) => patches.reduce((a, p) => { for (const [k, v] of Object.entries(p)) a[k] = { ...a[k], ...v }; return a; }, {});
const ask = (...patches) => answer(facts(merge({}, ...patches)));
const row = (a, job) => a.rows.find((r) => r.job === job);

describe('all is well', () => {
  it('a check-in computer is ready, and its TV has a row', () => {
    const a = ask();
    assert.deepEqual([a.id, a.level, a.sentence], ['ready', 'ready', 'Ready to print name tags.']);
    assert.equal(a.small, '84 children on the list, read Tuesday, January 5.');
    assert.deepEqual(a.suffers, []);
    assert.deepEqual(a.until, []);
    assert.deepEqual(a.button, { action: 'open-checkin', value: null, label: 'Open check-in' });
    assert.equal(a.second.action, 'print-test-tag');
    assert.equal(a.looked, 'Looked at 5:39 pm.');
    assert.deepEqual(a.rows, [
      { job: 'Name tags', level: 'ready', text: 'None yet today.', action: null },
      { job: 'Label printer', level: 'ready', text: 'Windows sees nothing wrong with it.', action: null },
      { job: 'Lobby screen', level: 'ready', text: 'Up now on the LG TV, until 8:00 pm.', action: { action: 'hide-screen', value: null, label: 'Take it down' } },
    ]);
  });
  it('says how many were checked in here, and never that a tag came out', () => {
    const a = ask({ labels: { today: 12, lastAt: NOW - 2 * MIN } });
    assert.equal(row(a, 'Name tags').text, '12 checked in here today, the last at 5:38 pm.');
    assert.equal(ask({ labels: { today: 12, printing: 'yes' } }).small, '12 checked in here today.');
    assert.equal(row(ask({ labels: { today: 1, lastAt: NOW - 2 * MIN } }), 'Name tags').text, '1 checked in here today, the last at 5:38 pm.');
  });
  it('on another day it names the next club night, and before the list is in it says so', () => {
    assert.equal(ask({ night: { today: 'no', phase: 'another day', next: '2027-01-13' } }).small, 'The next club night is Wednesday, January 13.');
    assert.equal(ask({ children: { count: 0 } }).small, 'The list of children has not come in yet.');
    assert.equal(ask({ children: { count: NOT_KNOWN } }).small, '');
  });
});

describe('one thing wrong', () => {
  const cases = [
    ['the printer is off', { printer: { state: 'offline' } }, 'off', 'look', 'The label printer is not connected.', 'fix-printer', 'stopped'],
    ['the printer is off after a try', { printer: { state: 'offline', lastFix: 'failed', lastFixAt: NOW - MIN } }, 'stilloff', 'look', 'Still not connected.', 'fix-printer', 'stopped'],
    ['the printer is off, and the last try is ten minutes old', { printer: { state: 'offline', lastFix: 'failed', lastFixAt: NOW - 10 * MIN } }, 'off', 'look', 'The label printer is not connected.', 'fix-printer', 'stopped'],
    ['the printer is off, and a try found it connected before', { printer: { state: 'offline', lastFix: 'no help', lastFixAt: NOW - MIN } }, 'off', 'look', 'The label printer is not connected.', 'fix-printer', 'stopped'],
    ['being fixed', { printer: { state: 'offline', fixing: 'yes' } }, 'fixing', 'working', 'Fixing the printer.', 'show-paper-way', 'stopped'],
    ['out of labels', { printer: { state: 'out' } }, 'out', 'look', 'The label printer is out of labels.', 'look-again', 'hardware'],
    ['jammed', { printer: { state: 'jam' } }, 'jam', 'look', 'The label printer is jammed.', 'look-again', 'hardware'],
    ['a stuck tag', { printer: { state: 'stuck' } }, 'stuck', 'look', 'Look at the label printer.', 'fix-printer', 'stopped'],
    ['no internet', GONE, 'offline', 'stopped', 'No internet. Use the paper sheet.', 'show-help', 'internet'],
    ['the service is silent', { internet: { state: 'service', since: NOW - 2 * MIN, lastTry: NOW - 1000 } }, 'service', 'stopped', 'Tags from the check-in page cannot come in. Use the paper sheet.', 'show-help', 'internet'],
    ['signed out', { signIn: { tags: 'out' } }, 'signedout', 'stopped', 'This computer is signed out.', 'sign-in', 'signedout'],
    ['stopped', { server: { state: 'stopped' } }, 'stopped', 'stopped', 'Name tags are not printing.', 'start-printing', 'stopped'],
    ['in the way', { server: { state: 'port taken' } }, 'blocked', 'stopped', 'Name tags are not printing.', 'start-printing', 'stopped'],
    ['in the way for good', { server: { state: 'port taken', gaveUp: 'yes' } }, 'blockedforgood', 'stopped', 'Name tags are not printing.', 'start-printing', 'stopped'],
    ['did not load', { server: { state: 'broken' } }, 'broken', 'stopped', 'Name tags are not printing.', 'start-printing', 'stopped'],
    ['the key is refused', { station: { state: 'refused' } }, 'refused', 'stopped', 'This computer cannot print name tags.', 'show-paper-way', 'paper'],
    ['not let in', { station: { state: 'waiting', since: NOW - 2 * MIN } }, 'notready', 'stopped', 'Name tags are not coming in yet.', 'look-again', 'stopped'],
    ['refused for its date', { labels: { failing: 'date' } }, 'wrongdate', 'stopped', 'The date or time on this computer looks wrong.', 'show-paper-way', 'paper'],
    ['a key that opens nothing', { labels: { failing: 'key' } }, 'cannotopen', 'stopped', 'Name tags are not printing.', 'show-paper-way', 'paper'],
    ['the last tag failed', { labels: { failing: 'yes' } }, 'failing', 'stopped', 'Name tags are not printing.', 'fix-printer', 'stopped'],
    ['check the printer', { labels: { check: 1 } }, 'check', 'look', 'Check the printer.', 'looked-at-printer', 'check'],
    ['practice', { labels: { practice: 'yes' } }, 'practice', 'look', 'Practice is on.', 'open-settings-page', ''],
    ['the TV is gone', { screen: { tv: 'gone' } }, 'tvgone', 'look', 'The app cannot find the TV.', 'choose-tv', 'tv'],
    ['the page did not load', { screen: { page: 'failed' } }, 'page', 'look', 'The lobby screen could not load.', 'reload-screen', 'tv'],
    ['not set up', { computer: { setUp: 'no', tags: 'no', screen: 'no' } }, 'hello', 'look', 'This computer is not set up.', 'set-up', ''],
    ['updating', { update: { state: 'installing' } }, 'updating', 'working', 'Updating. Back in a minute.', null, 'closed'],
    ['turning off', { screen: { turnsOffAt: Date.UTC(2027, 0, 7, 1, 15) } }, 'shutdown', 'waiting', 'This computer turns off at 8:15 pm.', 'keep-computer-on', ''],
  ];
  for (const [name, patch, id, level, sentence, action, card] of cases) {
    it(name, () => {
      const a = ask(patch);
      assert.deepEqual([a.id, a.level, a.sentence, a.button && a.button.action, a.card], [id, level, sentence, action, card]);
    });
  }
  it('while tags cannot print on a club night, the paper way is there: the help cards\' own steps', () => {
    const help = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'static', 'help.json'), 'utf8'));
    assert.deepEqual(PAPER_STEPS.length, help.paper.steps.length);
    for (const patch of [GONE, { signIn: { tags: 'out' } }, { server: { state: 'stopped' } }, { printer: { state: 'offline' } }, { printer: { fixing: 'yes' } }, { labels: { failing: 'date' } }, { labels: { failing: 'key' } }, { labels: { failing: 'yes' } }]) {
      const a = ask(patch);
      assert.deepEqual(a.until, PAPER_STEPS);
      assert.ok(a.suffers.includes('tags'));
    }
    assert.deepEqual(ask({ labels: { check: 1 } }).until, [], 'tags still print');
  });
  it('a wrong date is shown as this computer has it, so a person can see what to put right', () => {
    const a = ask({ labels: { failing: 'date' } });
    assert.equal(a.small, 'It says Wednesday, January 6, 5:40 pm. Name tags cannot print until that is right.');
    assert.equal(row(a, 'Name tags').text, 'Refused. The date or time here looks wrong.');
    // Its own clock says there is no club today: the paper way is there all the same.
    assert.deepEqual(ask({ labels: { failing: 'date' }, night: { today: 'no', phase: 'another day' } }).until, PAPER_STEPS);
  });
  it('a jam is why the tag failed: the jam speaks', () => {
    assert.equal(ask({ labels: { failing: 'yes' }, printer: { state: 'jam' } }).id, 'jam');
    assert.equal(ask({ labels: { failing: 'date' }, printer: { state: 'jam' } }).id, 'wrongdate', 'refused before it reached the printer');
  });
  it('with no children tonight it sends nobody to the paper sheet', () => {
    const a = ask(GONE, { night: { today: 'no', phase: 'another day' } });
    assert.equal(a.sentence, 'No internet right now.');
    assert.deepEqual(a.until, []);
    assert.doesNotMatch(JSON.stringify(a), /paper sheet/);
    // Not known which night it is: the paper sheet, to be safe.
    assert.equal(ask(GONE, { night: { today: NOT_KNOWN, phase: NOT_KNOWN } }).sentence, 'No internet. Use the paper sheet.');
  });
});

describe('two things wrong at once', () => {
  it('no internet and the printer off: the internet is the sentence, the printer keeps its row and its button', () => {
    const a = ask(GONE, { printer: { state: 'offline' }, labels: { waiting: 3 } });
    assert.equal(a.sentence, 'No internet. Use the paper sheet.');
    assert.deepEqual(row(a, 'Label printer'), { job: 'Label printer', level: 'look', text: 'Not connected. 3 in line.', action: { action: 'fix-printer', value: null, label: 'Fix it' } });
    assert.deepEqual(row(a, 'Internet'), { job: 'Internet', level: 'stopped', text: 'Gone. The app keeps looking.', action: { action: 'look-again', value: null, label: 'Look again' } });
  });
  it('the printer off and the TV gone: the printer speaks, the TV has its button', () => {
    const a = ask({ printer: { state: 'offline' }, screen: { tv: 'gone' } });
    assert.equal(a.id, 'off');
    assert.deepEqual(a.suffers, ['tags', 'screen']);
    assert.equal(row(a, 'Lobby screen').action.action, 'choose-tv');
    assert.equal(row(a, 'Name tags').text, 'Waiting for the printer.');
  });
  it('the printer being fixed and the TV gone: somebody just pressed Fix it, so that speaks', () => {
    const a = ask({ printer: { state: 'offline', fixing: 'yes' }, screen: { tv: 'gone' } });
    assert.equal(a.sentence, 'Fixing the printer.');
    assert.equal(row(a, 'Lobby screen').action.action, 'choose-tv');
  });
  it('signed out with the printer off: signing in comes first, Fix it is in its row', () => {
    const a = ask({ signIn: { tags: 'out' }, printer: { state: 'offline' } });
    assert.equal(a.id, 'signedout');
    assert.equal(row(a, 'Label printer').action.action, 'fix-printer');
  });
  it('signed out with no internet: nobody can sign in now, so the row says it and offers nothing', () => {
    const a = ask(GONE, { signIn: { tags: 'out' } });
    assert.equal(a.id, 'offline');
    assert.deepEqual(row(a, 'Church sign-in'), { job: 'Church sign-in', level: 'stopped', text: 'Signed out.', action: null });
  });
  it('name tags stopped and the TV gone: stopped wins', () => {
    assert.equal(ask({ server: { state: 'stopped' }, screen: { tv: 'gone' } }).id, 'stopped');
  });
  it('the printer fine and the TV gone: the TV speaks, and check-in is still one press away', () => {
    const a = ask({ screen: { tv: 'gone' } });
    assert.equal(a.id, 'tvgone');
    assert.deepEqual(a.suffers, ['screen']);
    assert.equal(row(a, 'Name tags').action.action, 'open-checkin');
  });
});

describe('every two things wrong at once', () => {
  // Each: the facts, the words of its row, and what its button does, if there is something to press.
  const TAG_FAULTS = {
    'the printing stopped': [{ server: { state: 'stopped' } }, /Name tags: Stopped\.$/, 'start-printing'],
    'another program in the way': [{ server: { state: 'port taken' } }, /Another program is in the way/, 'start-printing'],
    'in the way for good': [{ server: { state: 'port taken', gaveUp: 'yes' } }, /Another program is in the way/, 'start-printing'],
    'did not load': [{ server: { state: 'broken' } }, /Part of the app did not load/, 'start-printing'],
    'the key is refused': [{ station: { state: 'refused' } }, /This computer cannot print them/, 'show-paper-way'],
    'not let in': [{ station: { state: 'waiting', since: NOW - 2 * MIN } }, /Not coming in yet/, 'look-again'],
    'signed out': [{ signIn: { tags: 'out' } }, /Church sign-in: Signed out\.$/],
    'no internet': [GONE, /Internet: Gone\./],
    'the service is silent': [{ internet: { ...GONE.internet, state: 'service' } }, /The check-in website is not answering/],
    'a wrong date': [{ labels: { failing: 'date' } }, /The date or time here looks wrong/, 'show-paper-way'],
    'a key that opens nothing': [{ labels: { failing: 'key' } }, /cannot open them/, 'show-paper-way'],
    'the last tag failed': [{ labels: { failing: 'yes' } }, /The last one did not print/, 'fix-printer'],
    'the printer is off': [{ printer: { state: 'offline' } }, /Label printer: Not connected\./, 'fix-printer'],
    'the printer is missing': [{ printer: { state: 'missing' } }, /Windows cannot find it/, 'fix-printer'],
    'no printer chosen': [{ printer: { state: 'unset' } }, /None chosen/, 'set-up'],
    'out of labels': [{ printer: { state: 'out' } }, /Out of labels/, 'look-again'],
    'jammed': [{ printer: { state: 'jam' } }, /Jammed/, 'look-again'],
    'a stuck tag': [{ printer: { state: 'stuck' } }, /A tag is stuck in line/, 'fix-printer'],
    'being fixed': [{ printer: { fixing: 'yes' } }, /Being fixed right now/],
    'one tag to check': [{ labels: { check: 1 } }, /One tag may not have come out/, 'looked-at-printer'],
    'two tags to check': [{ labels: { check: 2 } }, /2 tags may not have come out/, 'looked-at-printer'],
    'practice': [{ labels: { practice: 'yes' } }, /Practice is on/, 'open-settings-page'],
  };
  const OTHER_FAULTS = {
    'the TV is gone': [{ screen: { tv: 'gone' } }, /The TV is not found/, 'choose-tv'],
    'no TV chosen': [{ screen: { tv: 'none chosen' } }, /No TV is chosen yet/, 'choose-tv'],
    'the page did not load': [{ screen: { page: 'failed' } }, /It could not load/, 'reload-screen'],
    'Cast signed out': [{ screen: { id: 'cast', cast: 'yes' }, signIn: { app: 'out' } }, /Cast: Waiting for someone to sign in/, 'sign-in'],
    'Cast with no internet': [merge({}, GONE, { screen: { id: 'cast', cast: 'yes' } }), /Cast: Waiting for the internet\.$/],
    'Cast with the service silent': [merge({}, GONE, { internet: { state: 'service' }, screen: { id: 'cast', cast: 'yes' } }), /Cast: Waiting for the check-in website\.$/],
    'the app signed out': [{ signIn: { app: 'out' } }, /Signed out of the settings page/, 'sign-in'],
    'the update failed': [{ update: { state: 'error' } }, /A new version did not come down/],
    'updating': [{ update: { state: 'installing' } }, /A new version is going in/],
    'turning off': [{ screen: { turnsOffAt: Date.UTC(2027, 0, 7, 1, 15) } }, /Turns off at 8:15 pm/, 'keep-computer-on'],
  };
  // The only ones left out, each because the other one is why.
  const STOPS = ['the printing stopped', 'another program in the way', 'in the way for good', 'did not load', 'the key is refused', 'signed out', 'no internet', 'the service is silent'];
  const PRINTER = ['the printer is off', 'the printer is missing', 'no printer chosen', 'out of labels', 'jammed', 'a stuck tag', 'being fixed'];
  const CAST_OUT = ['Cast with no internet', 'Cast with the service silent'];
  const BECAUSE_OF = {
    'not let in': [...STOPS, ...CAST_OUT], // it cannot be let in while one of these is so
    'the last tag failed': PRINTER,      // that is why it failed
    'the app signed out': ['signed out', 'Cast signed out', ...CAST_OUT], // one passphrase, and that row asks for it
    ...Object.fromEntries(PRINTER.filter((n) => n !== 'being fixed').map((n) => [n, ['being fixed']])),
  };
  const facetsOf = ([patch]) => Object.entries(patch).flatMap(([part, facts]) => Object.keys(facts).map((k) => `${part}.${k}`));

  function pairs(faults, base) {
    const names = Object.keys(faults);
    let count = 0;
    for (const one of names) {
      for (const two of names) {
        const both = one !== two && facetsOf(faults[one]).some((k) => facetsOf(faults[two]).includes(k)
          && JSON.stringify(faults[one][0][k.split('.')[0]][k.split('.')[1]]) !== JSON.stringify(faults[two][0][k.split('.')[0]][k.split('.')[1]]));
        if (both) continue;   // one fact cannot be two things at once
        count += 1;
        const a = ask(base, faults[one][0], faults[two][0]);
        for (const [me, other] of [[one, two], [two, one]]) {
          if ((BECAUSE_OF[me] || []).includes(other)) continue;
          const [, words, action] = faults[me];
          const mine = a.rows.filter((r) => words.test(`${r.job}: ${r.text}`));
          assert.equal(mine.length, 1, `"${me}" with "${other}": ${a.sentence} ${JSON.stringify(a.rows.map((r) => `${r.job}: ${r.text}`))}`);
          if (action) assert.ok([a.button, ...mine.map((r) => r.action)].some((b) => b && b.action === action), `"${me}" with "${other}" has no ${action}`);
        }
      }
    }
    return count;
  }
  it('on a computer that prints and runs a TV, both can be read, each with its button', () => {
    assert.ok(pairs({ ...TAG_FAULTS, ...OTHER_FAULTS }, {}) > 600);
  });
  it('on one that only runs a TV too', () => {
    assert.ok(pairs(OTHER_FAULTS, TV) > 40);
  });
  it('two tags to check while the roll is empty: the roll speaks, the tags keep their line', () => {
    const a = ask(PRINT_ONLY, { printer: { state: 'out' }, labels: { check: 2, practice: 'yes' } });
    assert.equal(a.sentence, 'The label printer is out of labels.');
    assert.deepEqual(a.rows.map((r) => [r.job, r.text, r.action && r.action.label]), [
      ['Name tags', 'Waiting for the printer.', null],
      ['Name tags', '2 tags may not have come out.', 'I looked at it'],
      ['Name tags', 'Practice is on. Every tag says TEST.', 'Open the settings page'],
      ['Label printer', 'Out of labels.', null],
    ]);
  });
});

describe('a computer that only runs a TV', () => {
  it('says what the TV is doing, and never a word about name tags', () => {
    const say = (p) => ask(TV, p);
    assert.deepEqual([say({}).sentence, say({}).small], ['The lobby screen is up.', 'On the LG TV until 8:00 pm.']);
    const soon = say({ screen: { up: 'no', why: 'off' }, night: { minutes: 15 * 60, phase: 'before' } });
    assert.deepEqual([soon.level, soon.sentence, soon.small, soon.button.action], ['waiting', 'The lobby screen comes on at 4:00 pm.', 'On the LG TV until 8:00 pm. Club nights only.', 'show-screen']);
    assert.equal(say({ screen: { up: 'no', why: 'off' }, night: { today: 'no', next: '2027-01-13', phase: 'another day' } }).small, 'It comes on by itself Wednesday, January 13 at 4:00 pm.');
    assert.equal(say({ screen: { up: 'no', why: 'hidden' } }).sentence, 'The lobby screen is put away.');
    assert.equal(say({ screen: { up: 'yes', why: 'manual', shownUntil: Date.UTC(2027, 0, 7, 2, 0) } }).small, 'On the LG TV until 9:00 pm.');
    assert.equal(say({ screen: { id: 'classroom', up: 'yes', why: 'black' } }).sentence, 'The downstairs screen is black for now.');
    assert.equal(say({ screen: { id: 'cast', cast: 'yes', why: 'always' } }).sentence, 'Cast is on.');
    assert.equal(say({ screen: { id: 'cast', cast: 'yes', why: 'always' }, signIn: { app: 'out' } }).id, 'castout');
    assert.equal(say(GONE).sentence, 'No internet right now.');
    for (const p of [{}, GONE, { screen: { tv: 'gone' } }, { screen: { up: NOT_KNOWN } }]) {
      const a = say(p);
      assert.doesNotMatch(JSON.stringify([a.sentence, a.small, a.rows, a.until]), /name tag|label printer|paper/i);
      assert.equal(a.looked, '', 'there is no printer to look at');
      assert.ok(!a.suffers.includes('tags'));
    }
  });
});

describe('the downstairs screen, whose page is black by a clock of its own', () => {
  const DOWN = { screen: { id: 'classroom' } };
  const at = (h, m = 0) => ({ night: { minutes: h * 60 + m } });
  const say = (...p) => ask(TV, DOWN, ...p);

  it('keeps the hours the page itself keeps (classroom/public/src/logic.js)', () => {
    const logic = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'classroom', 'public', 'src', 'logic.js'), 'utf8');
    const minutes = (name) => { const [, h, m] = new RegExp(`^export const ${name} = (\\d+) \\* (\\d+);`, 'm').exec(logic); return h * m; };
    assert.deepEqual(SCREENS.classroom.lit, { from: minutes('CUBBIES_AT'), until: minutes('CLOSE_AT') });
  });

  it('is never called up while it is black, whoever put it there, and has no "Show it now", which would light nothing', () => {
    const DAYTIME = { night: { today: 'no', next: '2027-01-13', phase: 'another day', minutes: 11 * 60 } };
    const BLACK = [[{ screen: { why: 'black' } }, DAYTIME], [{ screen: { why: 'manual', shownUntil: NOW + 60 * MIN } }, DAYTIME],
      [at(16, 30)], [at(17, 59)], [{ screen: { until: 21 * 60 } }, at(20)]];
    for (const p of BLACK) {
      const a = say(...p);
      assert.deepEqual([a.id, a.level, a.sentence, a.small, a.button, a.second], ['black', 'waiting', 'The downstairs screen is black for now.', 'It lights up by itself at 6:00 pm on club nights.', null, null], JSON.stringify(p));
      assert.deepEqual(row(ask(DOWN, ...p), 'Downstairs screen'), { job: 'Downstairs screen', level: 'waiting', text: 'Black for now. It lights up at 6:00 pm on club nights.', action: null });
    }
  });

  it('is up from 6:00 to 8:00 pm on a club night, and for a look at it from the settings page', () => {
    for (const p of [at(18), at(19, 59)]) assert.deepEqual([say(p).sentence, say(p).small], ['The downstairs screen is up.', 'On the LG TV until 8:00 pm.']);
    assert.equal(say(at(18), { screen: { until: 21 * 60 } }).small, 'On the LG TV until 8:00 pm.', 'its page ends at 8, whatever the hours say');
    assert.equal(say({ screen: { why: 'preview' } }, { night: { today: 'no', phase: 'another day' } }).sentence, 'The downstairs screen is up.');
    assert.equal(say({ night: { today: NOT_KNOWN, minutes: NOT_KNOWN } }).sentence, 'The downstairs screen is up.', 'not known if it is a club night: as before');
  });

  it('put away by hand it can come back, and nobody is told that it lights up at 4', () => {
    const away = say({ screen: { up: 'no', why: 'off' } }, at(15));
    assert.deepEqual([away.sentence, away.button.action], ['The downstairs screen comes on at 6:00 pm.', 'show-screen']);
  });

  it('the other screens are as they were', () => {
    for (const id of ['lobby', 'projector', 'journey']) assert.equal(ask(TV, { screen: { id, why: 'manual', shownUntil: NOW + 60 * MIN } }, { night: { today: 'no', phase: 'another day' } }).id, 'upuntil');
  });
});

describe('Cast needs the church service and a sign-in', () => {
  const CAST = { screen: { id: 'cast', cast: 'yes', why: 'always' } };
  const SILENT = { internet: { ...GONE.internet, state: 'service' } };
  it('with neither the internet nor the service it never says that a visitor can use the TV', () => {
    for (const [base, sentence] of [[{}, 'No internet. Use the paper sheet.'], [TV, 'No internet right now.']]) {
      const a = ask(base, CAST, GONE);
      assert.equal(a.sentence, sentence);
      assert.ok(a.suffers.includes('screen'));
      assert.deepEqual(row(a, 'Cast'), { job: 'Cast', level: 'look', text: 'Waiting for the internet.', action: null });
      assert.equal(row(ask(base, CAST, SILENT), 'Cast').text, 'Waiting for the check-in website.');
      // Another screen stays up by itself.
      assert.equal(row(ask(base, GONE), 'Lobby screen').level, 'ready');
    }
    assert.equal(row(ask(TV, CAST, GONE, { screen: { up: 'no', why: 'off' } }), 'Cast').text, 'Put away.');
  });
  it('one lost ask, an internet or a sign-in nobody can tell: Checking', () => {
    for (const p of [{ internet: { state: 'gone', since: NOW - 1000, lastTry: NOW - 1000 } }, { internet: { state: NOT_KNOWN } }, { signIn: { app: NOT_KNOWN } }]) {
      const a = ask(TV, CAST, p);
      assert.deepEqual([a.level, a.sentence, row(a, 'Cast').level, row(a, 'Cast').text], ['working', 'One moment. Checking.', 'working', 'Checking.']);
      assert.equal(row(ask(CAST, p), 'Cast').text, 'Checking.');
    }
    assert.equal(ask(TV, CAST).sentence, 'Cast is on.');
  });
});

describe('"not known" is neither ready nor stopped', () => {
  const NEEDED = [['server', 'state'], ['station', 'state'], ['signIn', 'tags'], ['internet', 'state'], ['printer', 'state'], ['labels', 'failing'], ['labels', 'check'], ['labels', 'practice']];
  it('any one thing a tag needs that is not known: One moment. Checking.', () => {
    for (const [part, fact] of NEEDED) {
      const a = ask({ [part]: { [fact]: NOT_KNOWN } });
      assert.deepEqual([a.id, a.level, a.sentence], ['checking', 'working', 'One moment. Checking.'], `${part}.${fact}`);
    }
    assert.equal(answer(nothingKnown(NOW)).sentence, 'One moment. Checking.');
  });
  it('a tag had trouble and only the next one can tell: it asks for a test tag, once all the rest is known good', () => {
    const a = ask({ labels: { failing: 'unsure' } });
    assert.deepEqual([a.id, a.level, a.sentence, a.button.action, a.second.action, a.until], ['testfirst', 'look', 'Print a test tag.', 'print-test-tag', 'open-checkin', []]);
    assert.equal(row(a, 'Name tags').text, 'The last one had trouble. Print a test tag to see.');
    for (const [part, fact] of NEEDED.filter(([, name]) => name !== 'failing')) assert.equal(ask({ labels: { failing: 'unsure' } }, { [part]: { [fact]: NOT_KNOWN } }).id, 'checking', `${part}.${fact}`);
    assert.equal(ask({ labels: { failing: 'unsure', check: 1 } }).id, 'check', 'a tag that may be on the paper first');
    assert.equal(ask({ labels: { failing: 'unsure' }, printer: { state: 'offline' } }).id, 'off');
  });
  it('the same for the TV, when it speaks and in its row: up, the page and the TV itself', () => {
    const SCREENS = [{}, { why: 'manual', shownUntil: NOW + 60 * MIN }, { why: 'always' }, { id: 'classroom', why: 'black' }, { id: 'cast', cast: 'yes', why: 'always' }];
    for (const screen of SCREENS) {
      assert.notEqual(ask(TV, { screen }).id, 'tvchecking');
      for (const fact of ['up', 'page', 'tv']) {
        const a = ask(TV, { screen }, { screen: { [fact]: NOT_KNOWN } });
        assert.deepEqual([a.id, a.level, a.sentence, a.rows.map((r) => [r.level, r.text])], ['tvchecking', 'working', 'One moment. Checking.', [['working', 'Checking.']]], `${fact} ${JSON.stringify(screen)}`);
        assert.deepEqual(ask({ screen }, { screen: { [fact]: NOT_KNOWN } }).rows.slice(2).map((r) => r.text), ['Checking.'], fact);
      }
    }
  });
  it('a blip is a moment, not an outage', () => {
    assert.equal(ask({ internet: { state: 'gone', since: NOW - 20000, lastTry: NOW - 1000 } }).id, 'checking');
    // One lost ask, ten minutes ago: nobody has asked again, so nobody knows.
    assert.equal(ask({ internet: { state: 'gone', since: NOW - 10 * MIN, lastTry: NOW - 10 * MIN } }).id, 'checking');
    assert.equal(ask({ station: { state: 'waiting', since: NOW - 20000 } }).id, 'checking');
    assert.equal(ask({ server: { state: 'hung' } }).id, 'checking');
    assert.equal(ask({ server: { state: 'starting' } }).id, 'starting');
  });
  it('an update that did not go in stops saying "back in a minute"', () => {
    assert.equal(ask({ update: { state: 'ready', since: NOW - MIN } }).id, 'updating');
    const a = ask({ update: { state: 'ready', since: NOW - 5 * MIN } });
    assert.equal(a.id, 'ready');
    assert.equal(row(a, 'This computer').action.action, 'install-update');
  });

  it('while an update goes in no row is green or red: the tags and the TV come back, what is wrong keeps its words', () => {
    const rows = (...patches) => ask(...patches, { update: { state: 'installing' } }).rows.map((r) => [r.job, r.level, r.text]);
    const here = ['This computer', 'working', 'A new version is going in.'];
    const seen = 'Windows sees nothing wrong with it.';
    assert.deepEqual(rows(), [['Name tags', 'waiting', 'Back in a minute.'], ['Label printer', 'waiting', seen], ['Lobby screen', 'waiting', 'Back in a minute.'], here]);
    assert.deepEqual(rows({ labels: { printing: 'yes' }, screen: { page: 'loading' } }), rows());
    assert.deepEqual(rows(TV, { screen: { id: 'cast', cast: 'yes' } }), [['Cast', 'waiting', 'Back in a minute.'], here]);
    assert.deepEqual(rows({ server: { state: 'port taken' }, printer: { state: 'out' }, screen: { up: 'no', why: 'hidden' } }), [
      ['Name tags', 'waiting', 'Stopped. Another program is in the way.'], ['Label printer', 'waiting', 'Out of labels.'],
      ['Lobby screen', 'waiting', 'Put away until the next club night.'], here]);
    // Not before: a version that is only on its way changes no row.
    assert.equal(row(ask({ update: { state: 'downloading' } }), 'Lobby screen').level, 'ready');
  });

  it('an update that only waits to go in hides nothing that stopped; one that is going in speaks first', () => {
    const stopped = { server: { state: 'port taken' } };
    const waiting = ask(stopped, { update: { state: 'ready', since: NOW - MIN } });
    assert.equal(waiting.sentence, 'Name tags are not printing.');
    assert.equal(row(waiting, 'This computer').text, 'A new version is going in.');
    assert.equal(ask(stopped, { update: { state: 'installing' } }).id, 'updating');
    // Downloaded nobody knows when: a line of its own with its button, and no "Back in a minute."
    const old = ask({ update: { state: 'ready' } });
    assert.equal(old.id, 'ready');
    assert.deepEqual([row(old, 'This computer').text, row(old, 'This computer').action.action], ['A new version is ready to go in.', 'install-update']);
  });

  // Every mix of the facts that matter, at every value they can have.
  const VALUES = {
    'server.state': ['running', 'starting', 'hung', 'port taken', 'broken', 'stopped', NOT_KNOWN],
    'station.state': ['taking', 'waiting', 'refused', NOT_KNOWN],
    'signIn.tags': ['in', 'out', NOT_KNOWN],
    'internet.state': ['ok', 'gone', 'service', NOT_KNOWN],
    'printer.state': ['ok', 'offline', 'missing', 'unset', 'out', 'paper', 'jam', 'open', 'paused', 'error', 'stuck', NOT_KNOWN],
    'printer.fixing': ['no', 'yes', NOT_KNOWN],
    'screen.tv': ['there', 'gone', NOT_KNOWN],
  };
  // The same with what becomes of the tags, and fewer of the rest.
  const TAGS = {
    'server.state': ['running', 'stopped', NOT_KNOWN],
    'station.state': ['taking', 'waiting'],
    'signIn.tags': ['in', 'out'],
    'internet.state': ['ok', 'gone'],
    'printer.state': ['ok', 'jam', NOT_KNOWN],
    'printer.fixing': ['no', 'yes'],
    'labels.failing': ['no', 'yes', 'date', 'key', 'unsure', NOT_KNOWN],
    'labels.check': [0, 2, NOT_KNOWN],
    'labels.practice': ['no', 'yes', NOT_KNOWN],
  };
  const BAD = { 'server.state': ['port taken', 'broken', 'stopped'], 'station.state': ['waiting', 'refused'], 'signIn.tags': ['out'], 'internet.state': ['gone', 'service'], 'labels.failing': ['date', 'key'] };
  const FINE = { 'server.state': 'running', 'station.state': 'taking', 'signIn.tags': 'in', 'internet.state': 'ok', 'printer.state': 'ok', 'labels.failing': 'no', 'labels.check': 0, 'labels.practice': 'no' };
  /** Every mix of these values, on a computer where all the rest is well. How many there were. */
  function everyMix(values) {
    const keys = Object.keys(values);
    const pick = {};
    const f = facts({ internet: { since: NOW - 5 * MIN, lastTry: NOW - 1000 }, station: { since: NOW - 5 * MIN } });
    const now = (k) => { const [a, b] = k.split('.'); return f[a][b]; };
    let mixes = 0;
    const walk = (i) => {
      if (i < keys.length) { for (const v of values[keys[i]]) { pick[keys[i]] = v; walk(i + 1); } return; }
      mixes += 1;
      for (const k of keys) { const [a, b] = k.split('.'); f[a][b] = pick[k]; }
      const a = answer(f);
      const check = (ok, more = '') => { if (!ok) assert.fail(`${JSON.stringify(pick)} ${a.id} ${more}`); };
      if (a.id === 'ready') for (const [k, v] of Object.entries(FINE)) check(now(k) === v, k);
      // A failed tag is the printer's doing while Windows sees something wrong there, or it is being fixed.
      const printerFine = ['ok', NOT_KNOWN].includes(now('printer.state')) && now('printer.fixing') !== 'yes';
      const bad = Object.entries(BAD).some(([k, list]) => list.includes(now(k))) || (now('labels.failing') === 'yes' && printerFine);
      check((a.level === 'stopped') === bad);
      // Nothing worse than the sentence hides in a row, except while the printer is being fixed.
      if (a.id !== 'fixing') for (const r of a.rows) check(LEVELS.indexOf(r.level) <= Math.max(LEVELS.indexOf('working'), LEVELS.indexOf(a.level)), r.text);
      const seen = [a.sentence, a.small, a.looked, ...a.rows.map((r) => r.text)].join(' ');
      check(a.sentence && !/[{}]|not known|undefined|null|NaN/.test(seen), seen);
      check(a.rows.every((r) => r.job && r.text));
    };
    walk(0);
    return mixes;
  }
  it('over every mix: ready only when all is known good, stopped only when something is known bad, and the worst one speaks', () => {
    assert.equal(everyMix(VALUES), 7 * 4 * 3 * 4 * 12 * 3 * 3);
  });
  it('the TV is ready only when it is up, its page is there and the TV too, and Cast can be used', () => {
    const SCREEN = {
      up: ['yes', 'no', NOT_KNOWN], page: ['ok', 'loading', 'failed', NOT_KNOWN], tv: ['there', 'gone', 'none chosen', NOT_KNOWN],
      why: ['schedule', 'manual', 'always', 'black', 'hidden', 'off', NOT_KNOWN],
    };
    const REST = [{}, GONE, { internet: { ...GONE.internet, state: 'service' } }, { internet: { state: 'gone', since: NOW, lastTry: NOW } }, { internet: { state: NOT_KNOWN } }, { signIn: { app: 'out' } }, { signIn: { app: NOT_KNOWN } }];
    let ready = 0;
    for (const base of [{}, TV]) for (const cast of ['yes', 'no', NOT_KNOWN]) for (const rest of REST) {
      for (const up of SCREEN.up) for (const page of SCREEN.page) for (const tv of SCREEN.tv) for (const why of SCREEN.why) {
        const f = facts(merge({}, base, rest, { screen: { id: cast === 'yes' ? 'cast' : 'lobby', cast, up, page, tv, why } }));
        const a = answer(f);
        const mine = a.rows.filter((r) => r.job === (cast === 'yes' ? 'Cast' : 'Lobby screen'));
        const what = JSON.stringify([f.screen, rest, a]);
        assert.ok(mine.length > 0, what);
        if (![a.level === 'ready' && base === TV, ...mine.map((r) => r.level === 'ready')].some(Boolean)) continue;
        ready += 1;
        assert.deepEqual([up, page, tv], ['yes', 'ok', 'there'], what);
        if (cast === 'yes') assert.deepEqual([f.internet.state, f.signIn.app], ['ok', 'in'], what);
      }
    }
    assert.ok(ready > 50, String(ready));
  });
  it('and with every word for what becomes of the tags', () => {
    assert.equal(everyMix(TAGS), 3 * 2 * 2 * 2 * 3 * 2 * 6 * 3 * 3);
  });
});

describe('"Looked at" is the time of the look', () => {
  it('never the time of the asking, and nothing when there was no look today', () => {
    assert.equal(ask({ printer: { lookedAt: NOW - 10 * MIN, state: NOT_KNOWN } }).looked, 'Looked at 5:30 pm.');
    assert.equal(row(ask({ printer: { lookedAt: NOW - 10 * MIN, ageMs: 10 * MIN, state: NOT_KNOWN } }), 'Label printer').text, 'Not looked at since 5:30 pm.');
    // Looked at half a minute ago, and Windows could not say: that is not "not looked at".
    assert.equal(row(ask({ printer: { state: NOT_KNOWN } }), 'Label printer').text, 'Windows gave no clear answer about it.');
    assert.equal(ask({ printer: { lookedAt: NOT_KNOWN, state: NOT_KNOWN } }).looked, '');
    assert.equal(ask({ printer: { lookedAt: NOW - 3 * 24 * 60 * MIN, state: NOT_KNOWN } }).looked, '');
  });
  it('midnight and noon read as a person says them', () => {
    const at = (h, m) => ask(TV, { screen: { up: 'yes', why: 'schedule', until: h * 60 + m } }).small;
    assert.equal(at(12, 5), 'On the LG TV until 12:05 pm.');
    assert.equal(at(0, 30), 'On the LG TV until 12:30 am.');
    assert.equal(at(24, 0), 'On the LG TV until 12:00 am.');
  });
});

describe('from the app\'s own facts to the sentence', () => {
  it('a label printer Windows calls offline', () => {
    const f = createWindowFacts({
      roles: () => ({ print: true, display: false, setupDone: true, name: 'Desk' }),
      serverState: () => ({ status: 'running' }), healthMisses: () => 0, tagSignIn: () => true, appSignIn: () => ({ signedIn: true }),
      device: () => ({ state: 'ok', at: new Date(NOW - MIN).toISOString() }), cloud: () => ({ station: true, jobs: { signedOut: false, checkThePrinter: [] } }),
      printerLook: () => ({ checkedAt: NOW - 10000, printerStatus: 8, warnings: [], spooler: { unknown: false, count: 2, oldestAgeMs: 5000, errorStatuses: [] } }),
      repair: () => ({ running: false, last: null }), repairAsked: () => false, busy: () => false,
    }, { now: () => NOW }).read();
    const a = answer(f);
    assert.equal(a.sentence, 'The label printer is not connected.');
    assert.equal(row(a, 'Label printer').text, 'Not connected. 2 in line.');
    assert.equal(a.looked, 'Looked at 5:39 pm.');
  });
  it('tags that are all refused are never "Ready", with everything else as it should be', () => {
    const say = (jobs, ms = 0, more = {}) => {
      let now = NOW;
      const iso = (at) => new Date(at).toISOString();
      const f = createWindowFacts({
        roles: () => ({ print: true, display: false, setupDone: true, name: 'Desk' }), serverState: () => ({ status: 'running' }), healthMisses: () => 0, tagSignIn: () => true,
        health: () => ({ at: now - 1000, body: { rehearsal: false, warnings: [], sync: { state: 'ok', checkedAt: iso(now - MIN) } } }), device: () => ({ state: 'ok', at: iso(now - 1000) }),
        cloud: () => ({ station: true, jobs: { lastLeaseAt: now, printed: 0, failed: 0, signedOut: false, routeMissing: false, lastError: null, checkThePrinter: [], ...jobs } }),
        printerLook: () => ({ checkedAt: now - 1000, printerStatus: 0, warnings: [], spooler: { unknown: false, count: 0, oldestAgeMs: null, errorStatuses: [] } }),
        repair: () => ({ running: false, last: null }), repairAsked: () => false, busy: () => false, tagsToday: () => ({ count: 0 }), tagTimes: () => ({ sentAt: 0, failedAt: 0, unsure: 0 }), clubNights: () => null, ...more,
      }, { now: () => now });
      let a = answer(f.read());
      for (; now < NOW + ms;) { now += 2000; a = answer(f.read()); }
      return a;
    };
    assert.equal(say({}).sentence, 'Ready to print name tags.');
    // Counted as failed, and nobody says why: it may be a reprint this computer has no record of. Not "Ready", and not "Name tags are not printing."
    assert.deepEqual([say({ failed: 5, lastError: 'No matching print history entry found' })].map((a) => [a.level, a.sentence, a.until]), [['working', 'One moment. Checking.', []]]);
    // The first minute after a start, before the once a minute call to the print server has an answer.
    assert.equal(say({}, 0, { health: undefined }).sentence, 'One moment. Checking.');
    for (const [jobs, sentence] of [
      [{ failed: 14, lastError: 'stale-night' }, 'The date or time on this computer looks wrong.'],
      [{ failed: 14, failedAt: NOW - MIN, lastError: 'PowerShell exited 1' }, 'Name tags are not printing.'],
      [{ failed: 14, lastError: 'cannot-open' }, 'Name tags are not printing.'],
    ]) {
      const a = say(jobs);
      assert.deepEqual([a.level, a.sentence, a.until], ['stopped', sentence, PAPER_STEPS]);
      assert.notEqual(row(a, 'Name tags').level, 'ready');
    }
    // The clock was put right since (a week behind, a day ahead): it does not show the right date and call it wrong,
    // and it does not say "Checking." for good either. Only a tag can tell.
    for (const staleNightAt of [NOW - 7 * 24 * 60 * MIN, NOW + 24 * 60 * MIN]) {
      const a = say({ failed: 1, failedAt: 0, staleNightAt, lastError: 'stale-night' });
      assert.deepEqual([a.level, a.sentence, a.until], ['look', 'Print a test tag.', []]);
      assert.equal(say({ failed: 1, failedAt: 0, staleNightAt, lastError: 'stale-night' }, 10 * MIN, { testTagAt: () => NOW + MIN }).sentence, READY, 'and it came out');
    }
    assert.equal(say({ failed: 1, failedAt: 0, staleNightAt: NOW - MIN, lastError: 'stale-night' }).small, 'It says Wednesday, January 6, 5:40 pm. Name tags cannot print until that is right.');
    assert.equal(say({ routeMissing: true }).sentence, 'One moment. Checking.');
    assert.equal(say({ routeMissing: true }, 2 * MIN).sentence, 'Tags from the check-in page cannot come in. Use the paper sheet.');
  });
  it('a test tag or a tag of the check-in extension that did not print is never "Ready", though the church service knows nothing of it', () => {
    const say = (tagTimes, last = null) => answer(createWindowFacts({
      roles: () => ({ print: true, display: false, setupDone: true, name: 'Desk' }), serverState: () => ({ status: 'running' }), healthMisses: () => 0, tagSignIn: () => true,
      health: () => ({ at: NOW - 1000, body: { rehearsal: false, warnings: [], sync: { state: 'ok', checkedAt: new Date(NOW - MIN).toISOString() } } }), device: () => ({ state: 'ok', at: NOW - 1000 }),
      cloud: () => ({ station: true, jobs: { lastLeaseAt: NOW, printed: 9, failed: 0, signedOut: false, routeMissing: false, lastError: null, failedAt: 0, staleNightAt: 0, checkThePrinter: [] } }),
      printerLook: () => ({ checkedAt: NOW - 1000, printerStatus: 0, warnings: [], spooler: { unknown: false, count: 0, oldestAgeMs: null, errorStatuses: [] } }),
      repair: () => ({ running: false, last }), repairAsked: () => false, busy: () => false, tagsToday: () => ({ count: 9 }), tagTimes: () => tagTimes,
    }, { now: () => NOW }).read());
    const at = NOW - 5 * MIN;
    assert.equal(say({ sentAt: at, failedAt: 0, unsure: 0 }).sentence, READY);
    const a = say({ sentAt: at - MIN, failedAt: at, unsure: 0 });
    assert.deepEqual([a.id, a.level, a.until], ['failing', 'stopped', PAPER_STEPS]);
    assert.equal(say({ sentAt: at, failedAt: 0, unsure: 1 }).id, 'check', 'nobody knows if it came out');
    // Two hours later, or after a "Fix it" that found nothing wrong: only the next tag can tell, and the window says so.
    assert.equal(say({ sentAt: 0, failedAt: NOW - 3 * 60 * MIN, unsure: 0 }).id, 'testfirst');
    assert.equal(say({ sentAt: 0, failedAt: at, unsure: 0 }, { at: new Date(at + MIN).toISOString(), outcome: 'was-fine', trigger: 'manual' }).id, 'testfirst');
    assert.equal(say({ sentAt: at + 2 * MIN, failedAt: 0, unsure: 0 }, { at: new Date(at + MIN).toISOString(), outcome: 'was-fine', trigger: 'manual' }).sentence, READY);
  });
  it('a church service that refuses every ask for tags, or leaves it without an answer, is never "Ready", with all its other answers fine', async () => {
    // The real label puller, asking every 5 seconds; the service answers well for a minute, then this, then well again.
    for (const [status, sentence, small] of [
      [500, SERVICE, 'The check-in website is not answering. The app keeps trying.'], [503, SERVICE], [429, SERVICE], [404, SERVICE], [0, SERVICE],
      [403, 'Name tags are not coming in yet.', 'The check-in website has not let this computer in. The app keeps trying.'],
    ]) {
      let now = NOW;
      let next = 200;
      const jp = require('../../print-server/job-puller.js');
      const puller = jp.createJobPuller({
        signedIn: () => ({ base: 'https://w.test/api', session: 'made-up' }), stationId: () => 'dev-0123456789abcdef', ring: async () => null, localBase: 'http://127.0.0.1:1', log: () => {},
        now: () => now, journal: jp.createJournal(null, () => now), fetchFn: async () => { throw new Error('nothing is printed here'); },
        request: async (base, p) => (p.startsWith('/v1/print/next') && next !== 200 ? { ok: false, status: next, body: null } : { ok: true, status: 200, body: { ok: true, jobs: [] } }),
      });
      const iso = (at) => new Date(at).toISOString();
      const f = createWindowFacts({
        roles: () => ({ print: true, display: false, setupDone: true, name: 'Desk' }), serverState: () => ({ status: 'running' }), healthMisses: () => 0, tagSignIn: () => true, busy: () => false,
        health: () => ({ at: now - 1000, body: { rehearsal: false, warnings: [], sync: { state: 'ok', checkedAt: iso(now - 1000) } } }), device: () => ({ state: 'ok', at: iso(now - 1000) }),
        cloud: () => ({ station: true, jobs: puller.status() }), printerLook: () => ({ checkedAt: now - 1000, printerStatus: 0, warnings: [], spooler: { unknown: false, count: 0, errorStatuses: [] } }),
        repair: () => ({ running: false, last: null }), repairAsked: () => false, tagsToday: () => ({ count: 0 }), tagTimes: () => ({ sentAt: 0, failedAt: 0, unsure: 0 }),
      }, { now: () => now });
      const said = [];
      for (let s = 0; s <= 31 * 60; s += 1, now += 1000) {
        next = s >= 60 && s < 30 * 60 ? status : 200;
        if (s % 5 === 0) await puller.tick();
        if (s % 2) continue;
        const a = answer(f.read());
        if (!said.length || said.at(-1).sentence !== a.sentence) said.push({ s, sentence: a.sentence, small: a.small, until: a.until });
      }
      assert.deepEqual(said.map((x) => x.sentence), [READY, MOMENT, sentence, READY], `${status}: ${JSON.stringify(said)}`);
      assert.ok(said[1].s <= 62 && said[2].s <= 125 && said[3].s <= 30 * 60 + 62, `${status}: ${JSON.stringify(said.map((x) => x.s))}`);
      assert.deepEqual(said[2].until, PAPER_STEPS);
      if (small) assert.equal(said[2].small, small);
    }
  });
  it('right after the passphrase was typed it does not say "signed out"', () => {
    let now = NOW; let signedIn = false;
    const f = createWindowFacts({
      roles: () => ({ print: true, display: false, setupDone: true, name: 'Desk' }), serverState: () => ({ status: 'running' }), healthMisses: () => 0, tagSignIn: () => signedIn,
      cloud: () => ({ station: true, jobs: { lastLeaseAt: NOW - 30 * MIN, printed: 0, failed: 0, signedOut: true, routeMissing: false, lastError: null, checkThePrinter: [] } }),
    }, { now: () => now });
    assert.equal(answer(f.read()).sentence, 'This computer is signed out.');
    signedIn = true; now += 2000;
    const a = answer(f.read());
    assert.equal(a.sentence, 'One moment. Checking.');
    assert.equal(row(a, 'Church sign-in').text, 'Checking.');
  });
  // The real src/device-sync.js on a clock turned by hand, asked for `minutes`; `lost(n)`: its nth hello
  // gets no answer, or the one in `fault`. The window is open the whole time and reads every two seconds. `tags`: one is sent
  // to the printer every 5 seconds. `extension`: the check-in extension prints one every 40 seconds. Every sentence it said, in order.
  async function evening(t, { minutes, club = true, lost, tags = false, extension = false, fault = { ok: false, status: 0, body: null } }) {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: NOW });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvbc-window-'));
    const settled = async () => { for (let i = 0; i < 3; i++) await new Promise((done) => { setImmediate(done); }); };
    let hellos = 0;
    let down = false;
    const device = await createDeviceSync({
      userData: dir, deviceId: () => 'desk-1', session: () => ({ url: 'https://awana.kvbchurch.org/api', session: 'made-up' }), protocol: require('../../print-server/sync-protocol.js'),
      request: async (base, p, o = {}) => {
        if (p.endsWith('/hello')) { hellos += 1; down = lost(hellos); }
        if (down) return fault;
        const settings = { savedAt: '2027-01-01T00:00:00Z', settings: { printRole: true, displayRole: false } };
        return { ok: true, status: 200, body: o.method === 'POST' ? { screen: { name: 'Desk' } } : { settings } };
      },
      name: () => 'Desk', setName: () => {}, local: () => ({ printRole: true, displayRole: false }), apply: async () => ({ ok: true }), busy: () => false, clubEvening: () => club, now: () => Date.now(),
    });
    const f = createWindowFacts({
      roles: () => ({ print: true, display: false, setupDone: true, name: 'Desk' }), serverState: () => ({ status: 'running' }), healthMisses: () => 0, tagSignIn: () => true,
      health: () => ({ at: Date.now() - 1000, body: { rehearsal: false, warnings: [], sync: { state: 'ok', checkedAt: new Date(NOW - 5 * MIN).toISOString() } } }), device: () => device.status(),
      cloud: () => ({ station: true, jobs: { lastLeaseAt: Date.now(), printed: 0, failed: 0, signedOut: false, routeMissing: false, lastError: null, checkThePrinter: [] } }),
      printerLook: () => ({ checkedAt: Date.now() - 1000, printerStatus: 0, warnings: [], spooler: { unknown: false, count: 0, oldestAgeMs: null, errorStatuses: [] } }),
      repair: () => ({ running: false, last: null }), repairAsked: () => false, busy: () => false, clubNights: () => null, tagTimes: () => ({ sentAt: 0, failedAt: 0, unsure: 0 }),
      tagsToday: () => {
        if (!extension) return { count: 9, lastAt: tags ? new Date(Date.now() - (Date.now() % 5000)).toISOString() : null };
        const at = new Date(Date.now() - (Date.now() % 40000)).toISOString();
        return { count: 9, lastAt: at, otherAt: at };
      },
    });
    const said = [];
    device.start();
    for (let s = 0; s <= minutes * 60; s += 2) {
      await settled();
      const a = answer(f.read());
      if (!said.length || said.at(-1).sentence !== a.sentence) said.push({ s, sentence: a.sentence });
      t.mock.timers.tick(2000);
    }
    device.stop();
    fs.rmSync(dir, { recursive: true, force: true });
    return said;
  }
  const READY = 'Ready to print name tags.';
  const MOMENT = 'One moment. Checking.';
  const SERVICE = 'Tags from the check-in page cannot come in. Use the paper sheet.';
  it('one lost hello is a moment, on a club evening and on another day, and nobody is sent to paper', async (t) => {
    const said = await evening(t, { minutes: 6, lost: (n) => n === 2 });
    assert.deepEqual(said.map((x) => x.sentence), [READY, MOMENT, READY]);
  });
  it('the same on another day, when it asks again only after 15 minutes', async (t) => {
    const said = await evening(t, { minutes: 32, club: false, lost: (n) => n === 2 });
    assert.ok(said.every((x) => [READY, MOMENT].includes(x.sentence)), JSON.stringify(said));
  });
  it('while tags go to the printer a lost hello changes nothing', async (t) => {
    const said = await evening(t, { minutes: 6, lost: (n) => n === 2, tags: true });
    // A moment at most, until the next tag has gone.
    assert.ok(said.every((x, i) => x.sentence === READY || (x.sentence === MOMENT && said[i + 1].s - x.s <= 6)), JSON.stringify(said));
  });
  it('an internet that is really gone is said at the second ask, and it ends when it is back', async (t) => {
    const said = await evening(t, { minutes: 9, lost: (n) => n >= 2 && n <= 4 });
    assert.deepEqual(said.map((x) => x.sentence), [READY, MOMENT, 'No internet. Use the paper sheet.', READY]);
    assert.ok(Math.abs(said[2].s - 240) <= 4, JSON.stringify(said));
  });
  it('a church service that answers with faults is said too: a moment first, then what is wrong', async (t) => {
    const said = await evening(t, { minutes: 9, lost: (n) => n >= 2 && n <= 4, fault: { ok: false, status: 429, body: null } });
    assert.deepEqual(said.map((x) => x.sentence), [READY, MOMENT, SERVICE, READY]);
  });
  it('tags from the check-in extension do not make it "Ready" while the church service is down', async (t) => {
    const said = await evening(t, { minutes: 15, lost: (n) => n >= 2, fault: { ok: false, status: 503, body: null }, extension: true });
    assert.deepEqual(said.map((x) => x.sentence), [READY, MOMENT, SERVICE]);
  });
  it('nothing handed in at all is a moment, not a fault', () => {
    assert.equal(answer(createWindowFacts({}).read()).level, 'working');
  });
});

describe('the words', () => {
  const strings = (o) => (typeof o === 'string' ? [o] : Object.values(o).flatMap(strings));
  const all = strings(WORDS);
  it('are plain: no technical words, no old names, no dashes, no long sentences', () => {
    const TECH = /\b(port|server|log|logs|IPC|cache|queue|sync|worker|cloud|URL|localhost|API|HTTP|spooler|process|error|failed|offline|relay|station)\b/i;
    const OLD = /this pc\b|this laptop|print station|name tag printer|sync service|desk laptop/i;
    assert.ok(all.length > 150, 'reads the whole table');
    for (const line of all) {
      assert.doesNotMatch(line, TECH, line);
      assert.doesNotMatch(line, OLD, line);
      assert.doesNotMatch(line, /[\u2013\u2014]| - |!|\u2026|\.\.\./, line);
      for (const s of line.split(/[.?]\s/)) assert.ok(s.split(/\s+/).filter(Boolean).length <= 18, line);
    }
  });
  it('never promise what nobody has seen happen', () => {
    // help.json `untried`: tags that waited coming out by themselves. So nothing here says they will, or that none are lost.
    for (const line of all) assert.doesNotMatch(line, /\blost\b|come out by themselves|will print|came out at/i, line);
    // The app cannot see the paper, and a check-in on the youth page has none.
    for (const line of all) assert.doesNotMatch(line, /\{count\} (printed|sent)/i, line);
  });
  it('are all in the one table: the code below it holds none', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'answer.js'), 'utf8').replace(/\r\n/g, '\n');
    const code = src.slice(src.indexOf('const STATES = {')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const texts = [...code.matchAll(/'([^'\n]*)'/g)].map((m) => m[1]).filter((t) => /[a-z] [a-z]|[A-Z][a-z]+ /.test(t));
    assert.deepEqual([...new Set(texts)].sort(), ['another day', 'none chosen', 'port taken'], 'only the names of facts');
  });
  it('another look may hand in its own', () => {
    const own = structuredClone(WORDS);
    own.say.ready.sentence = 'All set.';
    own.buttons['open-checkin'] = 'Check in';
    const a = answer(facts(), own);
    assert.deepEqual([a.sentence, a.button.label], ['All set.', 'Check in']);
  });
});

describe('the foot of the window', () => {
  it('"up to date" only when the app looked and found nothing newer', () => {
    const line = (patch) => about(facts(patch)).updateLine;
    assert.equal(line(), 'Version 13.0.0, up to date');
    for (const state of [NOT_KNOWN, 'checking', 'error', 'constructor']) assert.equal(line({ update: { state } }), 'Version 13.0.0', state);
    assert.equal(line({ update: { state: 'downloading' } }), 'Version 13.0.0. A new version is on its way.');
    assert.deepEqual(about(nothingKnown(NOW)), { name: '', version: '', updateLine: '' });
    assert.equal(about(facts()).name, 'Check-in desk');
  });
});

describe('the table behind it', () => {
  it('every state has its words, a level, a help card that exists and buttons the app will take', () => {
    assert.deepEqual(Object.keys(STATES).sort(), Object.keys(WORDS.say).sort());
    const roles = { print: true, display: true };
    for (const [id, s] of Object.entries(STATES)) {
      assert.ok(LEVELS.includes(s.level), id);
      assert.ok(WORDS.say[id].row, `${id} has no words for its row`);
      if (s.card) assert.ok(HELP_CARDS.includes(s.card), `${id}: ${s.card}`);
      for (const b of [s.button, s.second]) {
        if (!b) continue;
        assert.ok(checkAction(b[0], b[1], roles).ok, `${id}: ${b}`);
        assert.ok(WORDS.buttons[b[2] || b[0]], `${id}: ${b} has no words`);
      }
      // Something wrong always offers something to do, in the big button or in another job's.
      if (s.level === 'look' || s.level === 'stopped') assert.ok(s.button || ['waitprinter', 'castoffline', 'castservice'].includes(id), id);
    }
    for (const name of Object.keys(WORDS.buttons)) assert.ok(Object.hasOwn(ACTIONS, name) || Object.values(STATES).some((s) => [s.button, s.second].some((b) => b && b[2] === name)), name);
  });
  it('a computer never gets a button for a job it does not have', () => {
    const check = (a, roles) => { for (const b of [a.button, a.second, ...a.rows.map((r) => r.action)]) if (b) assert.ok(checkAction(b.action, b.value, roles).ok, `${a.id}: ${b.action}`); };
    for (const p of [{}, GONE, { screen: { tv: 'gone' } }, { screen: { page: 'failed' } }, { screen: { up: 'no', why: 'off' } }, { update: { state: 'ready', since: 1 } }, { screen: { up: NOT_KNOWN } }]) check(ask(TV, p), { print: false, display: true });
    for (const p of [{}, GONE, { signIn: { tags: 'out' } }, { printer: { state: 'offline' } }, { labels: { check: 2 } }, { server: { state: 'stopped' } }, { printer: { state: NOT_KNOWN } }]) check(ask(PRINT_ONLY, p), { print: true, display: false });
  });
});
