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

// Each display listens for the app's own errors, once and for good; here there are many of them.
const ERRORS = ['uncaughtException', 'unhandledRejection'];
const ours = ERRORS.map((e) => [e, new Set(process.listeners(e))]);
afterEach(() => {
  if (w) w.display.stop();
  w = null;
  mock.timers.reset();
  for (const [e, before] of ours) for (const f of process.listeners(e)) if (!before.has(f)) process.removeListener(e, f);
});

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

describe('the TV goes away for a moment (display-7)', () => {
  const { TV } = require('./display-world.cjs');
  const open = (state) => { start(CLUB_NIGHT, { state }); const tv = drawn(w.tv()); tv.calls.length = 0; return tv; };

  it('back within 15 seconds: its page waited out of sight, never moved and never loaded again', async () => {
    const tv = open({ settings: { screen: 'lobby' } });
    expect([tv.visible, tv.full, tv.bounds.x]).toEqual([true, true, 1920]);
    w.unplug();
    expect(tv.calls).toEqual(['hide']);
    await pass(10 * S);
    expect(tv.calls).toEqual(['hide']);
    w.plugIn();
    expect(tv.calls).toEqual(['hide', 'showInactive']);
    expect([tv.visible, tv.full, tv.bounds.x]).toEqual([true, true, 1920]);
    await pass(1 * MIN);
    expect(tv.calls).toEqual(['hide', 'showInactive']);
    expect(tv.webContents.loads.length).toBe(1);
  });

  it('the minute tick does not bring it up early on the volunteer\'s monitor', async () => {
    start('2026-11-11T18:20:50', { state: { settings: { screen: 'lobby' } } });
    const tv = drawn(w.tv());
    w.unplug();
    await pass(14 * S); // over the turn of the minute
    expect(tv.visible).toBe(false);
  });

  it('still gone after 15 seconds: a window on the main monitor, without the keyboard, so someone notices', async () => {
    const tv = open({ settings: { screen: 'lobby' } });
    w.unplug();
    await pass(16 * S);
    expect([tv.visible, tv.full, tv.onTop]).toEqual([true, false, false]);
    expect(tv.bounds.x < 1920).toBe(true);
    expect(tv.title).toBe('KVBC Awana: the lobby TV is not connected (it will move there when it is)');
    expect(tv.calls.includes('show') || tv.calls.includes('focus')).toBe(false);
    w.plugIn();
    expect([tv.visible, tv.full, tv.bounds.x]).toEqual([true, true, 1920]);
  });

  it('someone who asks for it does not wait', async () => {
    const tv = open({ settings: { screen: 'lobby' } });
    w.unplug();
    w.display.requestShow();
    expect([tv.visible, tv.full]).toEqual([true, false]);
  });

  it('the Cast controls stay open while the TV blinks', async () => {
    start('2026-11-12T17:00:00', { state: { settings: { screen: 'cast' }, castReturn: 'lobby' } });
    drawn(w.tv());
    const desk = w.window('Cast control');
    expect(Boolean(desk)).toBe(true);
    w.unplug();
    await pass(5 * S);
    w.plugIn();
    expect(w.window('Cast control')).toBe(desk);
    w.unplug();
    await pass(16 * S); // gone for good: one monitor left, no room for them (as before)
    expect(w.window('Cast control')).toBe(undefined);
  });

  it('Display settings left open does not jump in front every minute, only when a screen comes up', async () => {
    const tv = open({ settings: { screen: 'lobby' } });
    w.display.openConfigurator();
    const settings = w.window('Display settings');
    settings.visible = true;
    await pass(3 * MIN);
    expect(settings.calls.filter((c) => c === 'moveTop').length).toBe(0);
    w.display.showScreen('projector');
    expect(tv.dead).toBe(true);
    drawn(w.tv());
    expect(settings.calls.filter((c) => c === 'moveTop').length).toBe(1);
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

describe('a page that cannot load (display-5, windows-8)', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const { SCREENS } = require('../src/display/screens');
  const card = path.join(__dirname, '../static/display/offline.html');
  const html = fs.readFileSync(card, 'utf8');
  const part = (name) => new RegExp(`<section class="${name}">([\\s\\S]*?)</section>`).exec(html)[1];
  const answers = (status) => Promise.resolve({ ok: status < 400, status, text: () => Promise.resolve('') });
  /** The TV asked for its page and Windows says there is nobody there. */
  const cannotLoad = (tv) => tv.webContents.emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', tv.webContents.url, true);
  const LOBBY = 'https://awana.kvbchurch.org/lobby/index.html';
  const LOBBY_CARD = 'file:///offline.html?card=club';

  it('each screen has its own card, and every card is there', () => {
    expect(Object.fromEntries(Object.values(SCREENS).map((x) => [x.id, x.card])))
      .toEqual({ lobby: 'club', projector: 'dark', journey: 'dark', classroom: 'dark', cast: 'church' });
    for (const id of Object.keys(SCREENS)) {
      const day = id === 'cast' ? '2026-11-12T17:00:00' : CLUB_NIGHT; // Cast goes off by itself on a club night
      start(day, { state: { settings: { screen: id }, castReturn: 'lobby' } });
      cannotLoad(w.tv());
      expect(w.tv().webContents.loads.at(-1)).toBe(`file:///offline.html?card=${SCREENS[id].card}`);
      expect(part(SCREENS[id].card).includes('<p>')).toBe(true);
      w.display.stop(); w = null; mock.timers.reset();
    }
  });

  it('visitors at a Cast night read nothing about Awana, and no card blames the internet', () => {
    expect(/awana/i.test(part('church'))).toBe(false);
    const words = html.slice(html.indexOf('<body>')).replace(/<[^>]*>/g, ' ');
    expect(/internet|connect|welcome/i.test(words)).toBe(false);
  });

  it('a black screen stays black for its first 20 seconds, like the gap between two clubs', () => {
    expect(/html \{[^}]*background: #000000;/.test(html)).toBe(true);
    expect(/\.dark p \{[^}]*opacity: 0; animation: late 0s 20s forwards;/.test(html)).toBe(true);
  });

  it('everything on the cards is a file that is really there', () => {
    const files = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
    expect(files.length).toBe(3);
    // The kit's files are copied in from shared/brand when the app is built.
    const here = (f) => path.resolve(path.dirname(card), f.replace('../../../print-server/public/brand/', '../../../../shared/brand/'));
    for (const f of files) expect([f, fs.existsSync(here(f))]).toEqual([f, true]);
    expect(fs.readFileSync(here('church-logo-white.png')).equals(fs.readFileSync(path.join(__dirname, '../../../site/cast/church/kvbc-logo-white.png')))).toBe(true);
  });

  it('the card stays still while the address is dead; the page comes back once it answers', async () => {
    start(CLUB_NIGHT, { state: { settings: { screen: 'lobby' } } });
    const tv = drawn(w.tv());
    cannotLoad(tv);
    await pass(10 * MIN);
    expect(tv.webContents.loads).toEqual([LOBBY, LOBBY_CARD]);
    expect(w.fetched.length > 15).toBe(true);
    expect([...new Set(w.fetched)]).toEqual([LOBBY]);
    w.fetch = () => answers(503); // the site is there but not well
    await pass(2 * MIN);
    expect(tv.webContents.loads.length).toBe(2);
    w.fetch = () => answers(200);
    await pass(31 * S);
    expect(tv.webContents.loads).toEqual([LOBBY, LOBBY_CARD, LOBBY]);
    const asked = w.fetched.length;
    await pass(5 * MIN);
    expect([tv.webContents.loads.length, w.fetched.length]).toEqual([3, asked]);
  });

  it('the address answers but the page fails again (a poor line): the card is loaded once more, or its words are missing', async () => {
    start(CLUB_NIGHT, { state: { settings: { screen: 'lobby' } } });
    w.fetch = () => answers(200);
    const tv = drawn(w.tv());
    cannotLoad(tv);
    await pass(29 * S);
    expect(tv.webContents.loads).toEqual([LOBBY, LOBBY_CARD]); // the first time once is enough
    await pass(1 * S);
    cannotLoad(tv);
    await pass(3 * S);
    expect(tv.webContents.loads).toEqual([LOBBY, LOBBY_CARD, LOBBY, LOBBY_CARD, LOBBY_CARD]);
  });

  it('a site that answers with an error page gets the card too', async () => {
    start(CLUB_NIGHT, { state: { settings: { screen: 'lobby' } } });
    w.fetch = () => answers(404);
    const tv = drawn(w.tv());
    tv.webContents.emit('did-navigate', {}, LOBBY, 404);
    await pass(3 * MIN);
    expect(tv.webContents.loads).toEqual([LOBBY, LOBBY_CARD]);
  });

  it('after three crashes the page is loaded without asking: it may open from its saved copy', async () => {
    start(CLUB_NIGHT, { state: { settings: { screen: 'lobby' } } });
    const tv = drawn(w.tv());
    const crash = () => tv.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
    crash(); await pass(4 * S);
    crash(); await pass(7 * S);
    crash();
    expect(tv.webContents.loads.at(-1)).toBe(LOBBY_CARD);
    await pass(31 * S);
    expect(tv.webContents.loads.at(-1)).toBe(LOBBY);
    expect(w.fetched).toEqual([]);
  });

  it('"Reload the screen" that works is not loaded over half a minute later', async () => {
    start(CLUB_NIGHT, { state: { settings: { screen: 'lobby' } } });
    w.fetch = () => answers(200);
    const tv = drawn(w.tv());
    cannotLoad(tv);
    await pass(5 * S);
    w.display.menuGroups().screen.find((x) => x.label === 'Reload the screen').click();
    await pass(2 * MIN);
    expect(tv.webContents.loads).toEqual([LOBBY, LOBBY_CARD, LOBBY]);
  });

  it('a check still out when the TV goes to another screen brings nothing back', async () => {
    start(CLUB_NIGHT, { state: { settings: { screen: 'lobby' } } });
    let answer;
    w.fetch = () => new Promise((resolve) => { answer = resolve; });
    const old = drawn(w.tv());
    cannotLoad(old);
    await pass(31 * S);
    w.display.showScreen('journey');
    answer({ ok: true, status: 200, text: () => Promise.resolve('') });
    await pass(2 * MIN);
    expect(old.webContents.loads.length).toBe(2);
    expect(w.tv().webContents.loads).toEqual(['https://awana.kvbchurch.org/journey/']);
  });
});

describe('a screen sent from a phone outside club hours (display-3)', () => {
  const TUESDAY = '2026-11-10T15:00:00';
  const SUNDAY = '2026-11-08T17:00:00'; // no club in these tests' calendar
  const PROJECTOR = 'https://awana.kvbchurch.org/lobby/countdown.html';
  const fromPhone = (id) => w.display.showScreen(id, { keepSettings: true });
  const hours = { start: '17:00', end: '20:00' };
  const shutdown = { enabled: false, at: '20:15' };

  it('nothing up on a Tuesday: it comes up without the keyboard, and goes by itself after three hours', async () => {
    start(TUESDAY, { state: { settings: { screen: 'lobby', hours, shutdown } } });
    expect(w.tv()).toBe(undefined);
    expect(fromPhone('projector')).toBe('switched');
    const tv = drawn(w.tv());
    expect([tv.webContents.loads, tv.visible, tv.full]).toEqual([[PROJECTOR], true, true]);
    expect(tv.calls.includes('show') || tv.calls.includes('focus')).toBe(false);
    expect([w.saved().settings.hours, w.saved().settings.shutdown]).toEqual([hours, shutdown]);
    await pass(179 * MIN);
    expect(w.tv()).toBe(tv);
    await pass(2 * MIN);
    expect(w.tv()).toBe(undefined);
  });

  it('the screen somebody put up by hand is changed, not taken away', async () => {
    start(TUESDAY, { state: { settings: { screen: 'lobby' } } });
    w.display.requestShow();
    expect(fromPhone('projector')).toBe('switched');
    await pass(5 * MIN);
    expect(w.tv().webContents.loads).toEqual([PROJECTOR]);
    // The same one again: left alone, never loaded again, and still there a minute later.
    expect(fromPhone('projector')).toBe('already');
    await pass(5 * MIN);
    expect(w.tv().webContents.loads).toEqual([PROJECTOR]);
  });

  it('Cast was up on a Sunday: the lobby sent from the phone takes its place', async () => {
    start(SUNDAY, { state: { settings: { screen: 'cast' }, castReturn: 'lobby' } });
    w.display.castOff(); // main.js does this first
    expect(fromPhone('lobby')).toBe('shown');
    await pass(5 * MIN);
    expect(w.tv().webContents.loads).toEqual(['https://awana.kvbchurch.org/lobby/index.html']);
  });

  it('on a club night it still closes at the hour, and the classroom keeps its all-day black', async () => {
    start('2026-11-11T19:55:00', { state: { settings: { screen: 'lobby', hours, shutdown } } });
    fromPhone('projector');
    expect(w.saved().overrides.manualUntil).toBe(0);
    await pass(4 * MIN);
    expect(Boolean(w.tv())).toBe(true);
    await pass(2 * MIN);
    expect(w.tv()).toBe(undefined);
    fromPhone('classroom');
    expect([Boolean(w.tv()), w.saved().overrides.manualUntil]).toEqual([true, 0]);
  });

  it('a screen chosen at the computer outside the hours waits for them, as before', () => {
    start(TUESDAY, { state: { settings: { screen: 'lobby' } } });
    w.display.showScreen('projector');
    expect(w.tv()).toBe(undefined);
  });
});
