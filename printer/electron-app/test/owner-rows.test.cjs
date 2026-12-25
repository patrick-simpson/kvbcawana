'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { ownerRows } = require('../src/owner-rows');
const { nothingKnown } = require('../src/window-facts');

const AT = Date.parse('2027-01-06T23:14:00Z'); // 6:14 pm on a Wednesday in January
function facts(over = {}) {
  const f = nothingKnown(AT);
  f.computer = { setUp: 'yes', name: 'Check-in desk', tags: 'yes', screen: 'yes', version: '13.0.0' };
  for (const [k, v] of Object.entries(over)) f[k] = { ...f[k], ...v };
  return f;
}
const row = (rows, label) => (rows.find((r) => r[0] === label) || [])[1];

describe('For the owner', () => {
  it('nothing known says "Not known", never a guess', () => {
    const rows = ownerRows(facts({ computer: { name: 'not known', version: 'not known', tags: 'yes', screen: 'no' } }));
    assert.deepEqual(rows.map((r) => r[0]), ['Version', 'This computer', 'The part that prints', 'Label printer', 'Takes the church\'s tags', 'Print history key', 'Check-in website']);
    for (const label of ['Version', 'The part that prints', 'Takes the church\'s tags', 'Print history key', 'Check-in website']) assert.equal(row(rows, label), 'Not known', label);
  });

  it('says what helps on the phone', () => {
    const rows = ownerRows(facts({
      update: { state: 'up to date' }, server: { state: 'running' }, station: { state: 'taking' }, internet: { state: 'ok' },
      printer: { name: 'D450 4x2', state: 'offline', lookedAt: AT }, screen: { tvName: 'HDMI 2', up: 'yes', why: 'schedule' },
    }), { address: 'http://localhost:3456', serverError: 'old', stationError: 'old', history: 'ready', logFile: 'C:\\x\\awana.log' });
    assert.deepEqual(rows, [
      ['Version', '13.0.0, up to date'],
      ['This computer', 'Check-in desk. Prints name tags. Runs a TV'],
      ['The part that prints', 'Running. http://localhost:3456'],
      ['Label printer', 'D450 4x2. Windows says: offline. Looked at 6:14 pm'],
      ['Takes the church\'s tags', 'Yes'],
      ['Print history key', 'Open on this computer'],
      ['The TV', 'HDMI 2. A screen is up. Why: schedule'],
      ['Check-in website', 'It answers'],
      ['Log', 'C:\\x\\awana.log'],
    ]);
  });

  it('a fault is one line, with no stack', () => {
    const rows = ownerRows(facts({ server: { state: 'port taken' } }), { serverError: `listen EADDRINUSE 127.0.0.1:3456\n    at Server.x (C:\\y.js:1:2)` });
    assert.equal(row(rows, 'The part that prints'), 'Port taken. listen EADDRINUSE 127.0.0.1:3456');
  });

  it('a computer with one job has only its own rows', () => {
    assert.ok(!ownerRows(facts({ computer: { tags: 'no' } })).some((r) => /prints|printer|tags|history/i.test(r[0])));
    assert.ok(!ownerRows(facts({ computer: { screen: 'no' } })).some((r) => r[0] === 'The TV'));
  });
});
