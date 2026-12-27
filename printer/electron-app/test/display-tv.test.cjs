'use strict';
// What the TV does when something goes wrong or somebody far away asks for a screen: the real
// display.js against the stand-in Electron in display-world.cjs, on a clock the test moves.
const fs = require('node:fs');
const path = require('node:path');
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
async function pass(ms, step = S) {
  for (let left = ms; left > 0; left -= step) {
    mock.timers.tick(Math.min(step, left));
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
  }
}
/** The page in this window has arrived and drawn itself: its window goes up (stage.js). */
async function drawn(win) {
  win.webContents.emit('did-navigate', {}, win.webContents.url, 200);
  win.emit('ready-to-show');
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
  return win;
}
/** Ends this display inside a test, so that the next one starts on a clock of its own. */
async function over() {
  for (let i = 0; i < 10; i += 1) await Promise.resolve(); // what it was still waiting for comes in first
  w.display.stop();
  w = null;
  mock.timers.reset();
}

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

/** A phone's Send to a TV, as it reaches this computer: main.js's own onAction, on this display. */
function sentFromPhone(id) {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const from = main.indexOf('(action, data) => {', main.indexOf('    onAction: '));
  const body = main.slice(from, main.indexOf('\n    },\n', from) + '\n    }'.length);
  const onAction = new Function('roles', 'display', 'CHOOSABLE', 'refreshTray', 'console', `return ${body}`)(
    { display: true }, w.display, require('../src/display/screens').CHOOSABLE, () => {}, { log() {} });
  onAction('show-screen', { screen: id });
}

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
    const tv = await drawn(w.tv());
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
    const tv = await drawn(w.tv());
    await pass(9 * S);
    tv.webContents.frozen = true;
    await pass(50 * S);
    expect(tv.webContents.crashed).toBe(0);
    await pass(20 * S);
    expect(tv.webContents.crashed).toBe(1);
  });

  it('somebody clicks on the stuck page: it is ended 20 s after Windows says so, and the fresh page is not', async () => {
    start(CLUB_NIGHT, { state: { settings: { screen: 'lobby' } } });
    const tv = await drawn(w.tv());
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

  describe('one monitor: the Cast controls keep the front and the keyboard when the TV\'s page is loaded again (seam-tv-4)', () => {
    const { LAPTOP } = require('./display-world.cjs');
    async function castUp() {
      start('2026-11-12T17:00:00', { displays: [LAPTOP], state: { display: null, settings: { screen: 'cast' }, castReturn: 'lobby' } });
      const tv = await drawn(w.tv());
      const desk = w.window('Cast control');
      desk.emit('ready-to-show');
      expect([w.seen(LAPTOP) === desk, w.focused === desk, tv.visible, tv.full]).toEqual([true, true, true, true]);
      return { tv, desk };
    }

    it('after a page that froze, and after the third crash, when the card comes', async () => {
      const { tv, desk } = await castUp();
      for (const loads of [2, 3, 4]) {
        tv.webContents.frozen = true;
        await pass(90 * S);
        expect([tv.webContents.crashed, tv.webContents.loads.length]).toEqual([loads - 1, loads]);
        expect([w.seen(LAPTOP) === desk, w.focused === desk]).toEqual([true, true]);
      }
      expect(tv.webContents.url).toBe('file:///offline.html?card=church');
    });

    it('someone who then clicks on the TV\'s page has it', async () => {
      const { tv } = await castUp();
      tv.webContents.forcefullyCrashRenderer();
      await pass(4 * S);
      tv.takeFront(); // one second later
      expect([w.seen(LAPTOP) === tv, w.focused === tv]).toEqual([true, true]);
      tv.webContents.forcefullyCrashRenderer(); // and it is his own page that ends now
      await pass(20 * S);
      expect(w.focused).toBe(tv);
    });

    it('nobody at this app: no window of ours asks for the keyboard', async () => {
      const { tv, desk } = await castUp();
      w.focused = null; // somebody types in another program
      desk.calls.length = 0;
      tv.webContents.forcefullyCrashRenderer();
      await pass(20 * S);
      expect(desk.calls).toEqual([]);
    });
  });

  it('a page waiting on one of its own Windows boxes is left alone', async () => {
    start(CLUB_NIGHT, { state: { settings: { screen: 'lobby' } } });
    const tv = await drawn(w.tv());
    tv.enabled = false; // the box locks the window behind it
    tv.webContents.frozen = true;
    await pass(5 * MIN);
    expect(tv.webContents.crashed).toBe(0);
  });
});

describe('the TV goes away for a moment (display-7)', () => {
  const { TV } = require('./display-world.cjs');
  const open = async (state) => { start(CLUB_NIGHT, { state }); const tv = await drawn(w.tv()); tv.calls.length = 0; return tv; };

  it('back within 15 seconds: its page waited out of sight, never moved and never loaded again', async () => {
    const tv = await open({ settings: { screen: 'lobby' } });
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
    const tv = await drawn(w.tv());
    w.unplug();
    await pass(14 * S); // over the turn of the minute
    expect(tv.visible).toBe(false);
  });

  it('still gone after 15 seconds: a window on the main monitor, without the keyboard, so someone notices', async () => {
    const tv = await open({ settings: { screen: 'lobby' } });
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
    const tv = await open({ settings: { screen: 'lobby' } });
    w.unplug();
    w.display.requestShow();
    expect([tv.visible, tv.full]).toEqual([true, false]);
  });

  it('the Cast controls stay open while the TV blinks', async () => {
    start('2026-11-12T17:00:00', { state: { settings: { screen: 'cast' }, castReturn: 'lobby' } });
    await drawn(w.tv());
    const desk = w.window('Cast control');
    expect(Boolean(desk)).toBe(true);
    w.unplug();
    await pass(5 * S);
    w.plugIn();
    expect(w.window('Cast control')).toBe(desk);
    w.unplug();
    await pass(16 * S); // gone for good: the one made for the second monitor closes
    expect(w.window('Cast control')).not.toBe(desk);
  });

  it('it blinks while Cast is still coming up: the controls stay open, and nothing lands on them (seam-tv-6)', async () => {
    for (const drawnWhile of ['gone', 'back']) {
      start('2026-11-12T17:00:00', { state: { settings: { screen: 'lobby' } } });
      w.display.castOn();
      const desk = w.window('Cast control');
      expect(Boolean(desk)).toBe(true);
      const tv = w.tv();
      await pass(1 * S);
      w.unplug();
      if (drawnWhile === 'gone') await drawn(tv);
      await pass(5 * S);
      expect([w.window('Cast control') === desk, tv.visible]).toEqual([true, false]);
      w.plugIn();
      if (drawnWhile === 'back') await drawn(tv);
      expect([w.window('Cast control') === desk, w.seen(TV) === tv, tv.full, tv.bounds.x, tv.webContents.loads.length]).toEqual([true, true, true, 1920, 1]);
      await over();
    }
  });

  it('gone for good while Cast is still coming up: a window on the main monitor, and controls made for one monitor', async () => {
    start('2026-11-12T17:00:00', { state: { settings: { screen: 'lobby' } } });
    w.display.castOn();
    const desk = w.window('Cast control');
    const tv = w.tv();
    await pass(1 * S);
    w.unplug();
    await pass(2 * S);
    await drawn(tv);
    await pass(14 * S);
    expect([tv.visible, w.window('Cast control') === desk]).toEqual([false, true]);
    await pass(2 * S);
    expect([tv.visible, tv.full, tv.bounds.x < 1920]).toEqual([true, false, true]);
    const now = w.window('Cast control');
    expect([Boolean(now), now === desk, desk.dead]).toEqual([true, false, true]);
  });

  it('Screen settings left open does not jump in front every minute, only when a screen comes up', async () => {
    const tv = await open({ settings: { screen: 'lobby' } });
    w.display.openConfigurator();
    const settings = w.window('Screen settings');
    settings.visible = true;
    await pass(3 * MIN);
    expect(settings.calls.filter((c) => c === 'moveTop').length).toBe(0);
    w.display.showScreen('projector');
    await drawn(w.tv());
    await pass(2 * S);
    expect(tv.dead).toBe(true);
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

describe('the monitor has a name on every screen, Cast too: titles and the tray', () => {
  const { SCREENS } = require('../src/display/screens');
  /** Everything that names it right now. The tray asks for these at every change, so none of them may ever throw. */
  const words = () => {
    const g = w.display.menuGroups();
    w.display.openChooser();
    const titles = w.windows.filter((win) => !win.dead).map((win) => win.title || win.options.title);
    return [...g.warnings, ...g.screen].map((x) => x.label).concat(titles).filter(Boolean);
  };

  for (const id of Object.keys(SCREENS)) {
    it(`${id}: on its TV, with the TV gone, with none chosen, and set up in a window`, async () => {
      const day = id === 'cast' ? '2026-11-12T17:00:00' : CLUB_NIGHT; // Cast goes off by itself on a club night
      const state = { settings: { screen: id }, castReturn: 'lobby' };
      const seen = [];
      let trayFaults = 0;
      const how = { state, opts: { onChange: () => { try { w.display.menuGroups(); } catch { trayFaults += 1; } } } };
      start(day, how);
      await drawn(w.tv());
      seen.push(...words());
      w.unplug();
      await pass(20 * S);
      expect(/ is not connected \(it will move there when it is\)$/.test(w.tv().title)).toBe(true);
      const gone = words();
      expect(gone.filter((x) => / not found: showing in a window$/.test(x)).length).toBe(1);
      seen.push(...gone);
      w.display.menuGroups().screen.find((x) => /^Set up on this screen/.test(x.label)).click();
      expect(/setting up/.test(w.tv().title)).toBe(true);
      seen.push(...words());
      await over();
      start(day, { ...how, state: { ...state, display: null } });
      await drawn(w.tv());
      const none = words();
      expect(none.filter((x) => /^No monitor chosen for .+ yet$/.test(x)).length).toBe(1);
      seen.push(...none);
      expect([trayFaults, seen.filter((x) => /undefined|null/.test(x))]).toEqual([0, []]);
    });
  }

  it('Cast\'s says that it is Cast\'s', async () => {
    start('2026-11-12T17:00:00', { state: { settings: { screen: 'cast' }, castReturn: 'lobby' } });
    await drawn(w.tv());
    expect(w.display.menuGroups().screen.some((x) => x.label === 'Choose the TV for Cast...')).toBe(true);
    w.unplug();
    await pass(20 * S);
    expect(w.display.menuGroups().warnings.map((x) => x.label)).toEqual(['The TV for Cast not found: showing in a window']);
    expect(w.tv().title).toBe('KVBC Awana: the TV for Cast is not connected (it will move there when it is)');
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
    const tv = await drawn(w.tv());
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
    const tv = await drawn(w.tv());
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
    const tv = await drawn(w.tv());
    tv.webContents.emit('did-navigate', {}, LOBBY, 404);
    await pass(3 * MIN);
    expect(tv.webContents.loads).toEqual([LOBBY, LOBBY_CARD]);
  });

  it('after three crashes the page is loaded without asking: it may open from its saved copy', async () => {
    start(CLUB_NIGHT, { state: { settings: { screen: 'lobby' } } });
    const tv = await drawn(w.tv());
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
    const tv = await drawn(w.tv());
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
    const old = await drawn(w.tv());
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
    const tv = await drawn(w.tv());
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
    expect(fromPhone('lobby')).toBe('switched');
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

describe('from one screen to the next without the Windows desktop (display-1)', () => {
  const { LAPTOP } = require('./display-world.cjs');
  const { DRAWN_MS, FADE_MS, KEEP_MS, leaveAs, opacityAt } = require('../src/display/handover');
  const TV_RECT = { x: 1920, y: 0, width: 1920, height: 1080 };
  const PROJECTOR = 'https://awana.kvbchurch.org/lobby/countdown.html';
  const LOBBY = 'https://awana.kvbchurch.org/lobby/index.html';
  const SUNDAY = '2026-11-08T17:00:00'; // no club in these tests' calendar
  const address = () => { const win = w.seen(); return win ? win.webContents.url : 'the desktop'; };
  /** The lobby is up on its TV. */
  async function up(iso = CLUB_NIGHT, how = { state: { settings: { screen: 'lobby' } } }) {
    start(iso, how);
    const win = await drawn(w.tv());
    await pass(3 * S);
    return win;
  }

  it('what becomes of the old screen: it stays, it goes dark (Cast, or the same screen again), or it closes first', () => {
    const base = { on: true, up: TV_RECT, target: { ...TV_RECT }, from: 'lobby', to: 'projector' };
    expect(leaveAs(base)).toBe('stay');
    expect(leaveAs({ ...base, to: 'cast' })).toBe('stay');
    expect(leaveAs({ ...base, from: 'cast', to: 'lobby' })).toBe('dark');
    expect(leaveAs({ ...base, from: 'journey', to: 'journey' })).toBe('dark');
    expect(leaveAs({ ...base, on: false })).toBe('cut');
    expect(leaveAs({ ...base, up: null })).toBe('cut'); // in a window, or the TV waits
    expect(leaveAs({ ...base, target: null })).toBe('cut');
    expect(leaveAs({ ...base, target: { ...TV_RECT, x: 3840 } })).toBe('cut'); // another monitor
    // Windows at 150 percent: a point off is still the same monitor.
    expect(leaveAs({ ...base, up: { ...TV_RECT, width: TV_RECT.width - 1, height: TV_RECT.height + 1 } })).toBe('stay');
  });

  it('the fade goes from solid to gone and never back', () => {
    const steps = Array.from({ length: 51 }, (_x, i) => opacityAt((i * FADE_MS) / 50));
    expect([steps[0], steps[50], opacityAt(FADE_MS * 2), opacityAt(-5)]).toEqual([1, 0, 0, 1]);
    expect(steps.every((o, i) => i === 0 || o < steps[i - 1])).toBe(true);
  });

  it('a phone sends another screen: the TV shows the old one until the new one is drawn, then only the new one', async () => {
    const old = await up();
    expect(w.display.showScreen('projector', { keepSettings: true })).toBe('switched');
    const next = w.tv();
    expect([next === old, next.webContents.url, next.visible]).toEqual([false, PROJECTOR, false]);
    await pass(5 * S); // a slow line, over nothing
    expect([w.seen() === old, old.opacity, address()]).toEqual([true, 1, LOBBY]);
    old.calls.length = 0;
    await drawn(next);
    expect([next.visible, next.full, next.bounds.x, w.seen() === old]).toEqual([true, true, 1920, true]);
    // In front before the next one is shown as well as after, or it would flash by.
    expect(old.calls).toEqual(['moveTop', 'moveTop']);
    await pass(3 * S, 20);
    expect([old.dead, address(), next.onTop, next.opacities.length]).toEqual([true, PROJECTOR, true, 0]);
    // It really faded, step by step, and never came back.
    expect(old.opacities.length > 20).toBe(true);
    expect(old.opacities.every((o, i) => i === 0 || o <= old.opacities[i - 1])).toBe(true);
    // Nobody lost the keyboard over it.
    for (const win of [old, next]) expect(win.calls.includes('show') || win.calls.includes('focus')).toBe(false);
    expect(w.windows.filter((win) => !win.dead).length).toBe(1);
  });

  it('over the turn of a minute the next one is not brought up half drawn', async () => {
    const old = await up('2026-11-11T18:20:40');
    w.display.showScreen('projector');
    await pass(11 * S); // from 18:20:43 to 18:20:54
    expect(w.seen()).toBe(old);
    await drawn(w.tv());
    await pass(3 * S);
    w.display.showScreen('lobby');
    await pass(8 * S); // over 18:21:00
    expect([w.tv().visible, address()]).toEqual([false, PROJECTOR]);
  });

  it('a page that never finishes drawing itself goes up after its time all the same', async () => {
    const old = await up();
    w.display.showScreen('projector');
    await pass(DRAWN_MS - S);
    expect(w.seen()).toBe(old);
    await pass(4 * S);
    expect([address(), old.dead]).toEqual([PROJECTOR, true]);
    expect(w.logText().includes('has not drawn itself yet')).toBe(true);
  });

  /** Windows says there is nobody there; the app loads the card, and the card arrives (Electron 44 gives a file a 200). */
  async function cannotLoad(win) {
    win.emit('ready-to-show'); // the empty error page has painted
    win.webContents.emit('did-fail-load', {}, -106, 'ERR_INTERNET_DISCONNECTED', win.webContents.url, true);
    win.webContents.emit('did-navigate', {}, win.webContents.url, 200);
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  }

  it('a page that cannot load: the old screen keeps the TV for 10 seconds while the new one is tried again, then its card comes', async () => {
    expect(KEEP_MS < DRAWN_MS).toBe(true); // or the card would go up unasked
    const old = await up();
    w.display.showScreen('projector');
    await cannotLoad(w.tv());
    await pass(KEEP_MS - S);
    expect([w.seen() === old, old.opacity, old.webContents.crashed, address()]).toEqual([true, 1, 0, LOBBY]);
    expect(w.fetched).toEqual([PROJECTOR, PROJECTOR, PROJECTOR]);
    await pass(4 * S);
    expect([address(), old.dead]).toEqual(['file:///offline.html?card=dark', true]);
    expect(w.logText().includes('has not drawn itself yet')).toBe(false);
    // From now on it is asked twice a minute, as whenever the card is up.
    const asked = w.fetched.length;
    await pass(5 * MIN);
    expect(w.fetched.length - asked <= 10).toBe(true);
  });

  it('the page answers within those 10 seconds: nobody ever sees the card', async () => {
    const old = await up();
    w.display.showScreen('projector');
    const next = w.tv();
    await cannotLoad(next);
    await pass(2 * S);
    w.fetch = () => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve('') });
    await pass(2 * S);
    expect([next.webContents.url, w.seen() === old]).toEqual([PROJECTOR, true]);
    await drawn(next);
    await pass(3 * S);
    expect([address(), old.dead]).toEqual([PROJECTOR, true]);
    await pass(MIN);
    expect(next.webContents.loads).toEqual([PROJECTOR, 'file:///offline.html?card=dark', PROJECTOR]);
  });

  it('a site that answers with an error page: that page is never what the TV goes to', async () => {
    const old = await up();
    w.display.showScreen('projector');
    const next = w.tv();
    next.emit('ready-to-show');
    next.webContents.emit('did-navigate', {}, PROJECTOR, 503); // and a slow computer is still at the card
    await pass(2 * S);
    expect(w.seen()).toBe(old);
    next.webContents.emit('did-navigate', {}, next.webContents.url, 200);
    await pass(5 * S);
    expect(w.seen()).toBe(old);
    await pass(6 * S);
    expect([address(), old.dead]).toEqual(['file:///offline.html?card=dark', true]);
  });

  it('with nothing worth keeping on the TV the card comes at once', async () => {
    // A screen that opens over the Windows desktop.
    start(CLUB_NIGHT, { state: { settings: { screen: 'lobby' } } });
    await cannotLoad(w.tv());
    expect(address()).toBe('file:///offline.html?card=club');
    w.display.stop(); w = null; mock.timers.reset();
    // Cast is off: its window is only black.
    await up();
    w.display.castOn();
    await drawn(w.tv());
    await pass(3 * S);
    w.display.castOff();
    await cannotLoad(w.tv());
    await pass(3 * S);
    expect(address()).toBe('file:///offline.html?card=club');
  });

  it('changed twice before the first was up: the TV goes from the old one straight to the last one', async () => {
    const old = await up();
    w.display.showScreen('projector');
    const skipped = w.tv();
    await pass(2 * S);
    w.display.showScreen('journey');
    expect([skipped.dead, w.seen() === old]).toEqual([true, true]);
    await drawn(w.tv());
    await pass(3 * S);
    expect([address(), old.dead]).toEqual(['https://awana.kvbchurch.org/journey/', true]);
  });

  it('and back to the first one: never two of the same page alive', async () => {
    const old = await up();
    w.display.showScreen('projector');
    w.display.showScreen('lobby');
    expect([old.webContents.crashed, w.seen() === old, w.tv() === old]).toEqual([1, true, false]);
    await drawn(w.tv());
    await pass(3 * S);
    expect([address(), old.dead, w.tv().webContents.loads.length]).toEqual([LOBBY, true, 1]);
  });

  it('Cast off: what the visitor had up is gone at once, its window stays black until the lobby is drawn', async () => {
    const cast = await up(CLUB_NIGHT, { state: { settings: { screen: 'lobby' } } }).then(async () => {
      w.display.castOn();
      const win = await drawn(w.tv());
      await pass(3 * S);
      return win;
    });
    w.display.castOff();
    expect([cast.webContents.crashed, w.seen() === cast, cast.options.backgroundColor]).toEqual([1, true, '#000000']);
    await pass(8 * S); // its page is not "crashed", and nothing brings it back
    expect([cast.webContents.loads.length, w.logText().includes('page crashed')]).toEqual([1, false]);
    await drawn(w.tv());
    await pass(3 * S);
    expect([cast.dead, address()]).toEqual([true, LOBBY]);
  });

  it('the sign-in goes only to the Cast page that has the TV or is about to: not to the page before it, not to one that is leaving', async () => {
    const CAST = 'https://cast.kvbchurch.org/screen/';
    const asks = (win) => w.answers.get('cast:session')({ sender: win.webContents, senderFrame: { url: CAST, parent: null } });
    const old = await up(CLUB_NIGHT, { state: { settings: { screen: 'lobby' } }, opts: { castSession: () => 'made-up-session' } });
    w.display.castOn();
    const cast = w.tv();
    expect([cast.webContents.url, cast.visible, asks(old), asks(cast)]).toEqual([CAST, false, null, 'made-up-session']);
    await drawn(cast);
    await pass(3 * S);
    expect([asks(old), asks(cast)]).toEqual([null, 'made-up-session']);
    w.display.castOff();
    expect([w.seen() === cast, asks(cast), asks(w.tv())]).toEqual([true, null, null]);
    // Only the Cast window ever had the bridge.
    expect([old, cast, w.tv()].map((win) => Boolean(win.options.webPreferences.preload))).toEqual([false, true, false]);
  });

  it('nothing the old page still does counts: no link in the browser, no card, no crash, no Hide', async () => {
    // The projector lives in the lobby's folder, Journey in its own: a link that is the
    // screen's own page for the one is somebody else's for the other.
    for (const [next, page] of [['journey', 'https://awana.kvbchurch.org/journey/'], ['projector', PROJECTOR]]) {
      const old = await up();
      w.display.showScreen(next);
      const event = { prevented: 0, preventDefault() { this.prevented += 1; } };
      old.webContents.emit('will-navigate', event, LOBBY); // its own reload for a new version
      old.webContents.emit('did-fail-load', {}, -106, 'x', LOBBY, true);
      old.webContents.emit('did-navigate', {}, LOBBY, 503);
      old.emit('close', event);
      old.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
      await pass(6 * S);
      expect([event.prevented, w.opened, old.webContents.loads.length]).toEqual([1, [], 1]);
      expect(w.saved().overrides).toEqual({ hiddenForWindow: null, manualUntil: 0 });
      await drawn(w.tv());
      await pass(3 * S);
      expect(address()).toBe(page);
      w.display.stop(); w = null; mock.timers.reset();
    }
  });

  it('Hide, the end of the hours and the app closing take both away', async () => {
    const old = await up('2026-11-11T19:59:30');
    w.display.showScreen('projector');
    const next = w.tv();
    await pass(30 * S); // 8:00 pm
    expect([old.dead, next.dead, w.seen()]).toEqual([true, true, undefined]);
    w.display.stop(); w = null; mock.timers.reset();
    const a = await up();
    w.display.showScreen('projector');
    const b = w.tv();
    w.display.stop();
    expect([a.dead, b.dead]).toEqual([true, true]);
  });

  it('the TV goes away in the middle: the old screen does not land on the main monitor, and the new one waits its 15 seconds', async () => {
    const old = await up();
    w.display.showScreen('projector');
    w.unplug();
    expect([old.dead, w.seen(LAPTOP)]).toEqual([true, undefined]);
    await drawn(w.tv());
    await pass(5 * S);
    expect(w.seen(LAPTOP)).toBe(undefined);
    w.plugIn();
    expect([address(), w.tv().full]).toEqual([PROJECTOR, true]);
  });

  it('someone at the computer asks for it: up at once, drawn or not', async () => {
    const old = await up();
    w.display.showScreen('projector');
    w.display.requestShow();
    expect([address(), old.dead]).toEqual([PROJECTOR, true]);
  });

  it('a screen opening on its own waits until it is drawn', async () => {
    start('2026-11-11T15:59:58', { state: { settings: { screen: 'lobby' } } });
    expect(w.tv()).toBe(undefined);
    await pass(5 * S);
    expect([w.tv().webContents.url, w.tv().visible]).toEqual([LOBBY, false]);
    await drawn(w.tv());
    expect(address()).toBe(LOBBY);
    expect(w.tv().opacities).toEqual([]);
  });

  it('one monitor: the next screen comes up over the old one, no fade, never locked in front of other windows', async () => {
    const old = await up(CLUB_NIGHT, { displays: [LAPTOP], state: { display: null, settings: { screen: 'lobby' } } });
    w.display.showScreen('projector');
    expect(w.seen(LAPTOP)).toBe(old);
    const next = await drawn(w.tv());
    expect([w.seen(LAPTOP) === next, old.dead, old.opacities.length, old.onTop, next.onTop]).toEqual([true, true, 0, false, false]);
  });

  it('Windows set to show no animations: a plain change, still without the desktop', async () => {
    const old = await up();
    w.calm = true;
    w.display.showScreen('projector');
    await drawn(w.tv());
    await pass(2 * S);
    expect([address(), old.dead, old.opacities.length]).toEqual([PROJECTOR, true, 0]);
  });

  it('turned off in state.json it is as before 13: the old one closes first. The app never writes that word itself', async () => {
    const old = await up(CLUB_NIGHT, { state: { handover: false, settings: { screen: 'lobby' } } });
    w.display.showScreen('projector');
    expect([old.dead, w.seen(), w.saved().handover]).toEqual([true, undefined, false]);
    w.tv().emit('ready-to-show');
    expect(address()).toBe(PROJECTOR);
    w.display.stop(); w = null; mock.timers.reset();
    await up();
    w.display.showScreen('projector');
    expect(Object.hasOwn(w.saved(), 'handover')).toBe(false);
  });

  it('a phone in the middle of a Cast, in the hours and outside them: straight to its screen, the desktop never in between', async () => {
    const hours = { start: '16:30', end: '20:30' };
    const shutdown = { enabled: false, at: '20:45' };
    for (const iso of [CLUB_NIGHT, SUNDAY]) {
      // The lobby is what Cast was turned on over; the classroom is black outside its hours.
      for (const [id, page] of [['projector', PROJECTOR], ['lobby', LOBBY], ['classroom', 'https://awana.kvbchurch.org/classroom/']]) {
        const said = [];
        start(iso, { state: { settings: { screen: 'lobby', hours, shutdown } }, opts: { onCast: (on) => said.push(on) } });
        if (w.tv()) { await drawn(w.tv()); await pass(3 * S); }
        w.display.castOn();
        const cast = await drawn(w.tv());
        await pass(3 * S);
        expect(w.seen()).toBe(cast);
        sentFromPhone(id);
        // What the visitor had up is gone at once; the black window keeps the TV while the page loads.
        expect([cast.webContents.crashed, said]).toEqual([1, [true, false]]);
        for (let i = 0; i < 8; i += 1) { expect(w.seen()).toBe(cast); await pass(500, 100); }
        await drawn(w.tv());
        for (let i = 0; i < 30; i += 1) { expect(Boolean(w.seen())).toBe(true); await pass(100, 20); }
        // (The one window beside it is the Screen's: Cast's and its controls are gone.)
        expect([address(), cast.dead, w.windows.filter((win) => !win.dead).length, said]).toEqual([page, true, 1, [true, false]]);
        expect([w.saved().settings.hours, w.saved().settings.shutdown]).toEqual([hours, shutdown]);
        await pass(5 * MIN, 5 * S);
        expect(address()).toBe(page);
        await over();
      }
    }
  });

  it('the setup window chooses another screen: no desktop either', async () => {
    const old = await up(SUNDAY.replace('08T17', '11T18'), { state: { settings: { screen: 'lobby' } } });
    w.display.configure({ screen: 'projector' });
    expect(w.seen()).toBe(old);
    await drawn(w.tv());
    await pass(3 * S);
    expect([address(), old.dead]).toEqual([PROJECTOR, true]);
  });
});

describe('"Set up this computer" on a computer whose TV is up (code-shape-4, windows-6)', () => {
  const { LAPTOP, TV } = require('./display-world.cjs');
  const THURSDAY = '2026-11-12T17:00:00'; // no club
  const LOBBY = 'https://awana.kvbchurch.org/lobby/index.html';
  const hours = { start: '16:00', end: '20:00' };
  async function up(iso, how) {
    start(iso, how);
    const tv = await drawn(w.tv());
    await pass(3 * S);
    tv.calls.length = 0;
    return tv;
  }

  it('Cast is on: Finish leaves it on, with its controls and its room', async () => {
    const said = [];
    start(THURSDAY, { state: { settings: { screen: 'lobby' } }, opts: { onCast: (on) => said.push(on) } });
    w.display.castOn();
    const tv = await drawn(w.tv());
    await pass(3 * S);
    const desk = w.window('Cast control');
    // What an older page sent (nothing to choose, so an empty word), what this one sends, and
    // a page that was open before Cast was turned on.
    for (const screen of ['', undefined, 'projector']) {
      expect(w.display.configure({ screen, hours, monitorId: TV.id }).screen).toBe('cast');
      await pass(2 * S);
      expect([w.tv() === tv, w.seen() === tv, tv.webContents.crashed, tv.webContents.loads.length]).toEqual([true, true, 0, 1]);
      expect([Boolean(desk), w.window('Cast control') === desk]).toEqual([true, true]);
    }
    expect(said).toEqual([true]);
    w.display.castOff(); // and then back to the screen from before it
    expect([w.display.info().settings.screen, said]).toEqual(['lobby', [true, false]]);
  });

  it('a new name or a new sign-in: the TV does not blink, its page is not loaded again', async () => {
    const tv = await up(CLUB_NIGHT, { state: { settings: { screen: 'lobby' } } });
    w.display.configure({ screen: 'lobby', hours, monitorId: TV.id });
    await pass(3 * S);
    expect([w.tv() === tv, tv.dead, tv.calls, tv.webContents.loads, tv.webContents.crashed]).toEqual([true, false, [], [LOBBY], 0]);
  });

  it('another monitor: the page moves there as it is, and the Cast controls make room', async () => {
    start(THURSDAY, { state: { settings: { screen: 'cast' }, castReturn: 'lobby' } });
    const tv = await drawn(w.tv());
    const desk = w.window('Cast control');
    desk.isMaximized = () => false;
    desk.maximize = () => {};
    expect([tv.bounds.x, desk.bounds.x]).toEqual([1920, 0]);
    w.display.configure({ hours, monitorId: LAPTOP.id });
    expect([w.tv() === tv, tv.full, tv.bounds.x, tv.webContents.loads.length]).toEqual([true, true, 0, 1]);
    expect([w.window('Cast control') === desk, desk.bounds.x >= 1920, w.saved().display.id]).toEqual([true, true, LAPTOP.id]);
  });

  it('new hours still close it and open it', async () => {
    const tv = await up(CLUB_NIGHT, { state: { settings: { screen: 'lobby' } } });
    w.display.configure({ screen: 'lobby', hours: { start: '16:00', end: '18:00' } });
    expect([tv.dead, w.tv()]).toEqual([true, undefined]);
    w.display.configure({ hours });
    expect(w.tv().webContents.loads).toEqual([LOBBY]);
  });

  it('another screen comes up, also after somebody had put the last one away', async () => {
    await up(THURSDAY, { state: { settings: { screen: 'cast' }, castReturn: 'lobby' } });
    w.display.castOff();
    w.display.menuGroups().screen.find((x) => /^Hide/.test(x.label)).click();
    expect(w.tv()).toBe(undefined);
    w.display.configure({ screen: 'classroom', hours });
    expect(w.tv().webContents.loads).toEqual(['https://awana.kvbchurch.org/classroom/']);
  });

  it('with the Display role off nothing is up: a computer that last had Cast takes the screen chosen', () => {
    start(THURSDAY, { state: { settings: { screen: 'cast' }, castReturn: 'lobby' } });
    w.display.stop();
    expect(w.display.configure({ screen: 'projector', hours, monitorId: TV.id }).screen).toBe('projector');
    expect(w.display.configure({ screen: '', hours }).screen).toBe('projector'); // an empty word is no choice
  });
});

describe('leaving Cast closes the visitor\'s room, once, whichever way (seam-tv-1)', () => {
  const { LAPTOP, TV } = require('./display-world.cjs');
  const { CHOOSABLE } = require('../src/display/screens');
  const SUNDAY = '2026-11-08T17:00:00'; // no club in these tests' calendar
  let said = [];
  let sweeps = 0;
  /** Cast was turned on over the lobby and is on the TV. */
  async function castUp(iso = SUNDAY) {
    said = [];
    sweeps = 0;
    start(iso, { state: { settings: { screen: 'lobby' } }, opts: { onCast: (on) => said.push(on), slidesLocal: { sweepOld: () => { sweeps += 1; } } } });
    if (w.tv()) { await drawn(w.tv()); await pass(3 * S); }
    w.display.castOn();
    const tv = await drawn(w.tv());
    await pass(3 * S);
    sweeps = 0; // the one at the start is over
    return tv;
  }
  const menu = (id) => w.display.menuGroups().screen.find((x) => x.label === CHOOSABLE.find((s) => s.id === id).name).click();
  const settingsWindow = (patch) => {
    w.display.openConfigurator();
    const win = w.window('Screen settings');
    w.answers.get('configure:set')({ sender: win.webContents, senderFrame: { parent: null } }, patch);
  };

  it('the Cast switch, the Screen menu, the Screen settings window: in the hours and outside them', async () => {
    for (const iso of [SUNDAY, CLUB_NIGHT]) {
      for (const [leave, screen] of [
        [() => w.display.castOff(), 'lobby'],
        [() => menu('projector'), 'projector'],
        [() => menu('lobby'), 'lobby'],
        [() => settingsWindow({ screen: 'projector' }), 'projector'],
      ]) {
        await castUp(iso);
        expect(said).toEqual([true]);
        leave();
        expect([w.display.info().settings.screen, said, sweeps]).toEqual([screen, [true, false], 1]);
        await pass(2 * MIN, 5 * S);
        expect(said).toEqual([true, false]);
        // And on again for the next visitor.
        w.display.castOn();
        expect(said).toEqual([true, false, true]);
        await over();
      }
    }
  });

  it('what a visitor had up is gone before the room is closed, and the same choice again closes nothing', async () => {
    const order = [];
    const tv = await castUp();
    const crash = tv.webContents.forcefullyCrashRenderer.bind(tv.webContents);
    tv.webContents.forcefullyCrashRenderer = () => { order.push('page ended'); crash(); };
    tv.on('closed', () => order.push('page ended'));
    said.push = (on) => { order.push(`onCast ${on}`); return Array.prototype.push.call(said, on); };
    settingsWindow({ screen: 'cast' });
    expect(order).toEqual([]);
    menu('projector');
    expect([order[0], order.at(-1), said]).toEqual(['page ended', 'onCast false', [true, false]]);
    menu('projector');
    expect(said).toEqual([true, false]);
  });

  it('the display job turned off for this computer closes it too, once', async () => {
    await castUp();
    w.display.stop();
    expect([said, sweeps]).toEqual([[true, false], 1]);
    w.display.stop(); // it is off already
    expect(said).toEqual([true, false]);
    // Setup then chooses the projector: there is no room left to close.
    expect(w.display.configure({ screen: 'projector', monitorId: TV.id }).screen).toBe('projector');
    expect(said).toEqual([true, false]);
  });

  it('a computer that shows another screen says nothing when its display job is turned off', async () => {
    const heard = [];
    start(CLUB_NIGHT, { state: { settings: { screen: 'lobby' } }, opts: { onCast: (on) => heard.push(on) } });
    w.display.stop();
    expect(heard).toEqual([]);
  });

  it('a quit, an update, a crashed page and a TV that goes away keep the room for the same visitor', async () => {
    const tv = await castUp();
    tv.webContents.emit('render-process-gone', {}, { reason: 'crashed' });
    await pass(5 * S);
    w.unplug();
    await pass(20 * S);
    w.plugIn();
    await pass(2 * S);
    expect([w.tv() === tv, w.seen(LAPTOP) === tv]).toEqual([true, false]);
    w.display.prepareInstall();
    w.display.beforeQuit();
    expect([said, sweeps]).toEqual([[true], 0]);
  });
});

describe('"Hide until the next club night" works whenever something is up (code-shape-4), Cast excepted (seam-tv-3)', () => {
  const item = (label) => w.display.menuGroups().screen.find((x) => String(x.label).startsWith(label));
  const HOURS = 60 * MIN;

  it('the classroom\'s black screen, on a day with no club; asked for again, it stays', async () => {
    start('2026-11-12T09:00:00', { state: { settings: { screen: 'classroom' } } });
    const tv = await drawn(w.tv());
    expect(item('Hide').enabled).toBe(true);
    item('Hide').click();
    expect([tv.dead, w.tv(), item('Hide').enabled]).toEqual([true, undefined, false]);
    await pass(5 * MIN, 10 * S);
    expect(w.tv()).toBe(undefined);
    item('Show now').click();
    expect([Boolean(w.tv()), item('Hide').enabled]).toEqual([true, true]);
    expect(item('Show now')).toBe(undefined); // up and black by its page's clock: the item would light nothing
  });

  it('not while Cast is on, any day: a visitor keeps their slides and their place. Cast off, and it is back', async () => {
    for (const iso of ['2026-11-12T09:00:00', CLUB_NIGHT]) {
      start(iso, { state: { settings: { screen: 'classroom' } } });
      await drawn(w.tv());
      expect(item('Hide').enabled).toBe(true);
      w.display.castOn();
      expect(item('Hide').enabled).toBe(false); // from the first moment, its page still loading
      await drawn(w.tv());
      await pass(3 * S);
      expect(item('Hide').enabled).toBe(false);
      w.display.castOff();
      expect(item('Hide').enabled).toBe(true);
      await over();
    }
  });

  it('a Cast window closed by hand (Alt+F4) stays away and says so; asked for again, it stays', async () => {
    start('2026-11-12T09:00:00', { state: { settings: { screen: 'cast' }, castReturn: 'lobby' } });
    const tv = await drawn(w.tv());
    tv.emit('close', { preventDefault() {} });
    tv.destroy();
    await pass(5 * MIN, 10 * S);
    expect([w.tv(), item('Hide').enabled, w.display.statusLine()]).toEqual([undefined, false, 'Cast: put away until it is switched on again']);
    item('Show now').click();
    const back = await drawn(w.tv());
    back.enabled = false; // the heartbeat asks nothing, so the clock can run fast
    await pass(3 * HOURS + 5 * MIN, MIN); // past the three hours
    expect(w.tv()).toBe(back);
  });

  it('asking for Cast (the tray, the window, opening the app again) leaves nothing on the TV once Cast is off', async () => {
    for (const before of [undefined, { hiddenForWindow: null, manualUntil: Date.parse('2026-11-15T11:00:00') }]) {
      start('2026-11-15T09:00:00', { state: { settings: { screen: 'cast' }, castReturn: 'lobby', ...(before ? { overrides: before } : {}) } }); // a Sunday
      const tv = await drawn(w.tv());
      tv.emit('close', { preventDefault() {} });
      tv.destroy();
      await pass(MIN, 10 * S);
      expect(w.tv()).toBe(undefined);
      w.display.requestShow();
      expect(Boolean(await drawn(w.tv()))).toBe(true); // put away by hand, it comes back
      w.display.requestShow();                         // and asked for while it is up, it stays
      expect([Boolean(w.tv()), w.saved().overrides.manualUntil]).toEqual([true, 0]);
      w.display.castOff();
      await pass(5 * MIN, 10 * S);
      expect([w.tv(), w.saved().settings.screen]).toEqual([undefined, 'lobby']);
      await over();
    }
  });

  it('nothing up, nothing to hide; on a club night as before', async () => {
    start('2026-11-10T15:00:00', { state: { settings: { screen: 'lobby' } } });
    expect(item('Hide').enabled).toBe(false);
    await over();
    start(CLUB_NIGHT, { state: { settings: { screen: 'lobby' } } });
    expect(item('Hide').enabled).toBe(true);
    item('Hide').click();
    expect([w.tv(), item('Hide').enabled, item('Resume').enabled]).toEqual([undefined, false, true]);
  });
});

describe('the screen fades away when the clock closes it (item 4 of the TV work)', () => {
  const { CLOSE_MS, opacityAt } = require('../src/display/handover');
  const LOBBY = 'https://awana.kvbchurch.org/lobby/index.html';
  const hours = { start: '16:00', end: '20:00' };
  const settings = { screen: 'lobby', hours };
  /** The lobby is up, a few seconds before 8:00 pm. */
  async function lastSeconds(how = {}) {
    start('2026-11-11T19:59:50', { ...how, state: { settings, ...how.state } });
    const tv = await drawn(w.tv());
    await pass(3 * S);
    return tv;
  }

  it('at 8:00 as before, not a moment sooner: a fade of 0.6 seconds, and the TV is free', async () => {
    const tv = await lastSeconds();
    await pass(6900, 20); // 7:59:59.9
    expect([w.seen() === tv, tv.opacities]).toEqual([true, []]);
    await pass(400, 20); // 8:00:00.3, half way
    expect([w.seen() === tv, tv.opacity > 0.2 && tv.opacity < 0.95]).toEqual([true, true]);
    // For everything else it is closed already: the tray, a phone, the page's own doings.
    expect([w.display.menuGroups().status.startsWith('Showing: Next club night'), w.display.menuGroups().screen.find((x) => x.label === 'Reload the screen').enabled]).toEqual([true, false]);
    await pass(CLOSE_MS, 20);
    expect([tv.dead, w.seen(), w.windows.filter((win) => !win.dead).length]).toEqual([true, undefined, 0]);
    expect(tv.opacities.length > 20 && tv.opacities.every((o, i) => i === 0 || o <= tv.opacities[i - 1])).toBe(true);
    expect([tv.webContents.loads, tv.webContents.crashed]).toEqual([[LOBBY], 0]);
    await pass(3 * MIN);
    expect(w.windows.length).toBe(1);
  });

  it('its last step is as good as gone, however long the fade is', () => {
    expect([opacityAt(0, CLOSE_MS), opacityAt(CLOSE_MS / 2, CLOSE_MS), opacityAt(CLOSE_MS, CLOSE_MS)]).toEqual([1, 0.5, 0]);
  });

  it('a "Show now" that runs out fades too', async () => {
    start('2026-11-10T15:00:00', { state: { settings } });
    w.display.requestShow();
    const tv = await drawn(w.tv());
    tv.enabled = false; // the heartbeat asks nothing, so the clock can run fast
    await pass(3 * 60 * MIN - 10 * S, MIN);
    expect([w.seen() === tv, tv.opacities]).toEqual([true, []]);
    await pass(70 * S, 20);
    expect([tv.dead, tv.opacities.length > 20]).toEqual([true, true]);
  });

  it('a person\'s Hide is at once, and so are new hours that say closed', async () => {
    for (const act of [
      () => w.display.menuGroups().screen.find((x) => /^Hide/.test(x.label)).click(),
      () => w.display.configure({ hours: { start: '16:00', end: '18:00' } }),
      () => w.display.stop(),
    ]) {
      const tv = await lastSeconds();
      act();
      expect([tv.dead, tv.opacities]).toEqual([true, []]);
      await over();
    }
  });

  it('somebody asks for it while it fades: a solid one comes up, and the thin one is gone', async () => {
    const tv = await lastSeconds();
    await pass(7300, 20); // 8:00:00.3
    expect(tv.opacities.length > 5).toBe(true);
    w.display.requestShow();
    expect([tv.dead, w.seen() === w.tv(), w.tv().opacities, w.tv().visible]).toEqual([true, true, [], true]);
    const next = await drawn(w.tv());
    await pass(3 * S, 20);
    expect([w.seen() === next, next.opacities]).toEqual([true, []]);
  });

  it('a screen changed just before eight: the last one still goes, and nothing is left behind', async () => {
    const old = await lastSeconds();
    w.display.showScreen('projector');
    await pass(5500, 20);
    const next = await drawn(w.tv());
    await pass(3 * S, 20); // the old one is still fading over it when the clock says eight
    expect([old.dead, next.dead, w.seen()]).toEqual([true, true, undefined]);
  });

  it('at once when it does not fill the TV, with no animations in Windows, and with the change turned off', async () => {
    const seen = [];
    let tv = await lastSeconds();
    w.unplug(); // out of sight, waiting for its TV
    await pass(8 * S, 20);
    seen.push([tv.dead, tv.opacities]);
    await over();
    tv = await lastSeconds();
    w.calm = true;
    await pass(8 * S, 20);
    seen.push([tv.dead, tv.opacities]);
    await over();
    start('2026-11-11T19:59:50', { state: { settings, handover: false } });
    tv = w.tv();
    tv.emit('ready-to-show');
    await pass(11 * S, 20);
    seen.push([tv.dead, tv.opacities]);
    expect(seen).toEqual([[true, []], [true, []], [true, []]]);
  });
});
