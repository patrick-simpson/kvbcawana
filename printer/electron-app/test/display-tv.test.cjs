'use strict';
// What the TV does when something goes wrong or somebody far away asks for a screen: the real
// display.js against the stand-in Electron in display-world.cjs, on a clock the test moves.
const { describe, it, afterEach, mock } = require('node:test');
const { expect } = require('./expect.cjs');
const { at, world } = require('./display-world.cjs');

const S = 1000;
const MIN = 60 * S;
let w = null;

/** Starts the display at `iso` (Eastern) with every timer in the test's hands. */
function start(iso, how = {}) {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: at(iso) });
  w = world(how);
  w.display.start();
  return w;
}
/** Moves the clock on, a second at a time, letting promises settle in between. */
async function pass(ms) {
  for (let left = ms; left > 0; left -= S) {
    mock.timers.tick(Math.min(S, left));
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  }
}
/** The TV's page has drawn itself: its window goes up. */
const drawn = (win) => { win.emit('ready-to-show'); return win; };

afterEach(() => { if (w) w.display.stop(); w = null; mock.timers.reset(); });

const CLUB_NIGHT = '2026-11-11T18:20:00'; // a Wednesday with club

describe('a page that stops answering (display-2)', () => {
  const { createHeartbeat, BEAT_MS, LATE_MS, MISSES, MISSES_CAST } = require('../src/display/heartbeat');

  it('three questions in a row without an answer is stuck, six on Cast; one answer starts over', () => {
    const h = createHeartbeat();
    expect([h.miss(), h.miss()]).toEqual([false, false]);
    h.answered();
    expect([h.miss(), h.miss(), h.miss()]).toEqual([false, false, true]);
    const cast = createHeartbeat();
    expect(Array.from({ length: MISSES_CAST }, () => cast.miss(true))).toEqual([false, false, false, false, false, true]);
    expect(MISSES).toBe(3);
  });

  it('a round that comes much too late (the computer slept) asks nothing and forgets the misses', () => {
    const h = createHeartbeat();
    let t = 1_000_000;
    expect(h.round(t)).toBe(true);
    h.miss();
    h.miss();
    t += BEAT_MS + LATE_MS;
    expect(h.round(t)).toBe(false);
    expect(h.round(t + BEAT_MS)).toBe(true);
    expect(h.miss()).toBe(false);
  });

  it('nobody touches the TV and its page freezes: within a minute it is ended and loaded again', async () => {
    start(CLUB_NIGHT, { state: { settings: { screen: 'lobby' } } });
    const tv = drawn(w.tv());
    await pass(2 * MIN);
    expect(tv.webContents.crashed).toBe(0); // a page that answers is left alone
    expect(tv.webContents.loads.length).toBe(1);
    tv.webContents.frozen = true;
    await pass(50 * S);
    expect(tv.webContents.crashed).toBe(1);
    expect(w.logText().includes('page stopped answering')).toBe(true);
    expect(tv.webContents.loads).toEqual(['https://awana.kvbchurch.org/lobby/index.html', 'https://awana.kvbchurch.org/lobby/index.html']);
    await pass(5 * MIN);
    expect(tv.webContents.crashed).toBe(1);
  });

  it('Cast is given a full minute before its page is ended', async () => {
    start('2026-11-12T17:00:00', { state: { settings: { screen: 'cast' }, castReturn: 'lobby' } });
    const tv = drawn(w.tv());
    await pass(9 * S);
    tv.webContents.frozen = true;
    await pass(50 * S);
    expect(tv.webContents.crashed).toBe(0);
    await pass(20 * S);
    expect(tv.webContents.crashed).toBe(1);
  });

  it('somebody clicks on the stuck page: it is ended 20 s after Windows says so, and the fresh page is not', async () => {
    start(CLUB_NIGHT, { state: { settings: { screen: 'lobby' } } });
    const tv = drawn(w.tv());
    await pass(1 * S);
    tv.webContents.frozen = true;
    tv.webContents.emit('unresponsive');
    await pass(21 * S);
    expect(tv.webContents.crashed).toBe(1); // loading over a stuck page does nothing: it has to go
    expect(tv.webContents.loads.length).toBe(1);
    await pass(3 * S);
    expect(tv.webContents.loads.length).toBe(2);
    // Stuck again, and this time the questions end it before the 20 seconds are over.
    tv.webContents.frozen = true;
    await pass(25 * S);
    tv.webContents.emit('unresponsive');
    await pass(60 * S);
    expect(tv.webContents.crashed).toBe(2);
  });

  it('a page that has not arrived yet (a slow line) is not taken for a stuck one', async () => {
    start(CLUB_NIGHT, { state: { settings: { screen: 'lobby' } } });
    w.tv().webContents.arrived = false;
    await pass(3 * MIN);
    expect(w.tv().webContents.crashed).toBe(0);
  });

  it('a page waiting on one of its own Windows boxes is left alone', async () => {
    start(CLUB_NIGHT, { state: { settings: { screen: 'lobby' } } });
    const tv = drawn(w.tv());
    tv.enabled = false; // the box locks the window behind it
    tv.webContents.frozen = true;
    await pass(5 * MIN);
    expect(tv.webContents.crashed).toBe(0);
  });
});

describe('the window before its page has drawn (display-4)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { SCREENS } = require('../src/display/screens');
  const read = (file) => fs.readFileSync(path.join(__dirname, '../../..', file), 'utf8');

  it('is the color the page starts with: the kit\'s sky for the lobby, black for Cast', () => {
    expect(SCREENS.lobby.background).toBe(/--brand-sky:\s*(#\w{6})/.exec(read('shared/brand/tokens.css'))[1]);
    expect(/\n {2}body \{ background: #000;/.test(read('site/cast/screen/index.html'))).toBe(true);
    expect(SCREENS.cast.background).toBe('#000000');
  });
});
