'use strict';
// What the display tells the app's one window (display.js facts(), calendar()), and the four things the
// window can ask of it that lived inside the tray menu until 13.0.0. The real display.js against the
// stand-in Electron of display-world.cjs, on a clock the test moves.
const { describe, it, afterEach, mock } = require('node:test');
const { expect } = require('./expect.cjs');
const { at, world } = require('./display-world.cjs');
const { createWindowFacts, NOT_KNOWN } = require('../src/window-facts');

const S = 1000;
const MIN = 60 * S;
const LOBBY = 'https://awana.kvbchurch.org/lobby/index.html';
const CLUB_NIGHT = '2026-11-11T18:20:00'; // a Wednesday with club
const THURSDAY = '2026-11-12T17:00:00';
const settings = { screen: 'lobby', hours: { start: '16:00', end: '20:00' } };
let w = null;

function start(iso, how = {}) {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: at(iso) });
  w = world({ state: { settings }, ...how });
  w.display.start();
}
async function pass(ms, step = S) {
  for (let left = ms; left > 0; left -= step) {
    mock.timers.tick(Math.min(step, left));
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  }
}
async function drawn(win) {
  win.webContents.emit('did-navigate', {}, win.webContents.url, 200);
  win.emit('ready-to-show');
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
  return win;
}
const ERRORS = ['uncaughtException', 'unhandledRejection'];
const ours = ERRORS.map((e) => [e, new Set(process.listeners(e))]);
afterEach(() => {
  if (w) w.display.stop();
  w = null;
  mock.timers.reset();
  for (const [e, before] of ours) for (const f of process.listeners(e)) if (!before.has(f)) process.removeListener(e, f);
});
const facts = () => w.display.facts();
/** The same as the window's own facts have it. */
const screen = () => createWindowFacts({ displayFacts: facts, displayInfo: () => w.display.info() }).read().screen;

describe('what the TV does right now', () => {
  it('up for club night: loading first, then there', async () => {
    start(CLUB_NIGHT);
    expect(facts()).toEqual({ up: true, reason: 'schedule', manualUntil: 0, tv: 'there', page: 'loading', shutdownAt: null });
    await drawn(w.tv());
    expect(facts().page).toBe('ok');
    expect(screen().up).toBe('yes');
  });

  it('arrived but not drawn yet is still loading', async () => {
    start(CLUB_NIGHT);
    w.tv().webContents.emit('did-navigate', {}, LOBBY, 200);
    expect(facts().page).toBe('loading');
  });

  it('a page that cannot load, answers with an error, or crashed; the card in its place is not the page', async () => {
    start(CLUB_NIGHT);
    const page = (await drawn(w.tv())).webContents;
    page.emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', LOBBY, true);
    expect(facts().page).toBe('failed');
    page.emit('did-navigate', {}, page.url, 200); // the card has arrived
    expect(facts().page).toBe('failed');
    page.emit('did-navigate', {}, LOBBY, 200);
    expect(facts().page).toBe('ok');
    page.emit('did-navigate', {}, LOBBY, 503);
    expect(facts().page).toBe('failed');
    page.emit('did-navigate', {}, LOBBY, 200);
    page.emit('render-process-gone', {}, { reason: 'crashed' });
    expect(facts().page).toBe('loading');
  });

  it('nothing up on a Thursday: no page to speak of', () => {
    start(THURSDAY);
    expect(facts()).toEqual({ up: false, reason: 'off', manualUntil: 0, tv: 'there', page: null, shutdownAt: null });
    expect([screen().up, screen().why, screen().page]).toEqual(['no', 'off', NOT_KNOWN]);
  });

  it('the TV goes away: not known while it may only have blinked, then gone, then there again', async () => {
    start(CLUB_NIGHT);
    await drawn(w.tv());
    w.unplug();
    expect([facts().tv, screen().tv]).toEqual([null, NOT_KNOWN]);
    await pass(16 * S);
    expect(facts().tv).toBe('gone');
    expect(screen().up).toBe('yes'); // its page is a window on the other monitor now: main.js cardFacts counts on both
    w.plugIn();
    expect(facts().tv).toBe('there');
  });

  it('no TV chosen: said with two monitors, not with one', () => {
    start(THURSDAY, { state: { settings, display: null } });
    expect(facts().tv).toBe('none chosen');
    w.unplug();
    expect(facts().tv).toBe('there');
  });

  it('shown by hand: until when', () => {
    start(THURSDAY);
    w.display.requestShow();
    expect([facts().up, facts().reason, facts().manualUntil]).toEqual([true, 'manual', at(THURSDAY) + 180 * MIN]);
  });

  it('about to turn off: when', async () => {
    start('2026-11-11T20:12:50', { state: { settings: { ...settings, shutdown: { enabled: true, at: '20:15' } } } });
    expect(facts().shutdownAt).toBe(null);
    await pass(20 * S);
    expect(facts().shutdownAt).toBe(at('2026-11-11T20:15:00'));
    expect(w.display.cancelShutdown()).toBe(true);
    expect([facts().shutdownAt, w.display.cancelShutdown()]).toEqual([null, false]);
    await pass(5 * MIN);
    expect([facts().shutdownAt, w.started.length]).toEqual([null, 0]);
  });

  it('without the Display role there is nobody to ask, and no calendar', () => {
    start(CLUB_NIGHT);
    expect([w.display.calendar().schedule.meeting.day, w.display.calendar().feed.events.length]).toEqual([3, 2]);
    w.display.stop();
    expect([facts(), w.display.calendar()]).toEqual([undefined, { schedule: null, feed: null }]);
  });
});

describe('the app\'s own window beside a screen', () => {
  it('is told when a screen comes up or moves, and not every minute', async () => {
    let shown = 0;
    start(CLUB_NIGHT, { opts: { onShown: () => { shown += 1; } } });
    await drawn(w.tv());
    await pass(2 * S);
    const first = shown;
    expect(first > 0).toBe(true);
    await pass(3 * MIN);
    expect(shown).toBe(first);
    w.display.showScreen('projector');
    await drawn(w.tv());
    await pass(2 * S);
    expect(shown > first).toBe(true);
  });

  it('the Cast controls come to the front when asked, and there are none without Cast', async () => {
    start(THURSDAY, { state: { settings: { screen: 'cast' }, castReturn: 'lobby' } });
    const desk = w.window('Cast control');
    desk.calls.length = 0;
    expect(w.display.openCastControls()).toBe(true);
    expect(desk.calls).toEqual(['show', 'focus']);
    w.display.castOff();
    expect(w.display.openCastControls()).toBe(false);
  });
});

describe('what the window can ask', () => {
  it('put away, follow its hours, load again: the same as the tray menu', async () => {
    start(CLUB_NIGHT);
    await drawn(w.tv());
    expect(w.display.reloadScreen()).toBe(true);
    expect(w.tv().webContents.loads).toEqual([LOBBY, LOBBY]);
    w.display.hideScreen();
    expect([facts().up, facts().reason, w.display.reloadScreen()]).toEqual([false, 'hidden', false]);
    w.display.followHours();
    expect([facts().up, facts().reason]).toEqual([true, 'schedule']);
  });

  it('turning the computer off after club: only that changes', () => {
    start(THURSDAY, { state: { settings: { screen: 'lobby', hours: { start: '17:00', end: '19:30' }, shutdown: { enabled: false, at: '20:30' } } } });
    expect(w.display.configure({ offAfterClub: true })).toEqual({ screen: 'lobby', hours: { start: '17:00', end: '19:30' }, shutdown: { enabled: true, at: '20:30' } });
    expect(w.display.configure({ offAfterClub: 'yes' }).shutdown.enabled).toBe(true);
    expect(w.display.configure({ offAfterClub: false }).shutdown).toEqual({ enabled: false, at: '20:30' });
  });

  const late = { start: '16:00', end: '21:00' };
  const saved = () => w.saved().settings.shutdown;
  it('after club is after its hours: from Finish, and from the Hours page or /settings', () => {
    start(THURSDAY);
    w.display.configure({ screen: 'lobby', hours: late, offAfterClub: true });
    expect(saved()).toEqual({ enabled: true, at: '21:15' });
    w.display.configure({ hours: { start: '16:00', end: '21:30' } });
    expect(saved()).toEqual({ enabled: true, at: '21:45' });
    w.display.configure({ hours: settings.hours });
    expect(saved()).toEqual({ enabled: true, at: '21:45' }); // hours that end earlier move nothing
  });

  it('after club is after its hours: from the yes', () => {
    start(THURSDAY, { state: { settings: { ...settings, hours: late } } });
    w.display.configure({ offAfterClub: true });
    expect(saved()).toEqual({ enabled: true, at: '21:15' });
  });

  it('after club is after its hours: from the Screen settings window', () => {
    start(THURSDAY, { state: { settings: { ...settings, shutdown: { enabled: true, at: '20:15' } } } });
    w.display.openConfigurator();
    const win = w.window('Screen settings');
    w.answers.get('configure:set')({ sender: win.webContents, senderFrame: { parent: null } }, { hours: late });
    expect(saved()).toEqual({ enabled: true, at: '21:15' });
  });

  it('choosing only a TV or a screen moves no time that somebody set', () => {
    start(THURSDAY, { state: { settings: { ...settings, hours: late, shutdown: { enabled: true, at: '20:30' } } } });
    expect(w.display.configure({ screen: 'projector' }).shutdown).toEqual({ enabled: true, at: '20:30' });
    expect(w.display.configure({ monitorId: 1 }).shutdown).toEqual({ enabled: true, at: '20:30' });
  });

  it('with hours to 9:00 pm the card comes up after them, not at a quarter past eight', async () => {
    start('2026-11-11T20:10:00');
    w.display.configure({ hours: late, offAfterClub: true });
    await pass(10 * MIN);
    expect([facts().shutdownAt, w.started.length]).toEqual([null, 0]);
    await pass(54 * MIN);
    expect(facts().shutdownAt).toBe(at('2026-11-11T21:15:00'));
  });
});
