'use strict';
// Tests for the display modules (electron-app/src/display/), merged from the six
// display-*.test.cjs files that each moved from lobby/desktop/src. Each module keeps
// its own describe block and its own requires.
const { describe, it } = require('node:test');
const { expect } = require('./expect.cjs');

describe('display/clubNight', () => {
  // Moved from lobby/desktop/src/clubNight.test.js (KVBC Awana v9); vitest -> node:test.
  const { CLOSE_AT_MIN, OPEN_AT_MIN, clubNightToday, displayWindow, isClubNight, nextClubNight, zonedParts } = require('../src/display/clubNight');

  // Eastern wall-clock time -> the real instant (EDT in fall 2026 is UTC-4).
  const et = (iso) => new Date(`${iso}-04:00`);
  const SCHEDULE = { meeting: { day: 3, start: '18:00' }, timezone: 'America/New_York', specialDates: {} };
  const FEED = {
    generatedAt: '2026-09-24T13:34:40.993Z',
    events: [
      { date: '2026-09-30', kind: 'club', isCancelled: false },
      { date: '2026-10-07', kind: 'club', isCancelled: false },
      { date: '2026-10-14', kind: 'club', isCancelled: true },
      { date: '2026-10-21', kind: 'club', isCancelled: false },
      { date: '2026-10-24', kind: 'event', isCancelled: false },
    ],
  };

  describe('zonedParts', () => {
    it('reads the church clock, not the machine clock', () => {
      // 23:30 UTC on Sep 30 is 7:30 pm Eastern on Wednesday Sep 30.
      expect(zonedParts(new Date('2026-09-30T23:30:00Z'), 'America/New_York')).toEqual({ dateKey: '2026-09-30', weekday: 3, minutes: 19 * 60 + 30 });
      // 00:30 UTC Oct 1 is still Wednesday evening there.
      expect(zonedParts(new Date('2026-10-01T00:30:00Z'), 'America/New_York').dateKey).toBe('2026-09-30');
    });

    it('survives an unknown zone', () => {
      expect(zonedParts(new Date('2026-09-30T23:30:00Z'), 'Not/AZone').dateKey).toBe('2026-09-30');
    });
  });

  describe('isClubNight', () => {
    it('follows the feed where it covers the date', () => {
      expect(isClubNight('2026-09-30', 3, { schedule: SCHEDULE, feed: FEED })).toBe(true);
      expect(isClubNight('2026-10-14', 3, { schedule: SCHEDULE, feed: FEED })).toBe(false); // cancelled
      expect(isClubNight('2026-10-24', 6, { schedule: SCHEDULE, feed: FEED })).toBe(false); // an event, not club
    });

    it('a Wednesday the covering feed has no club on is not a club night', () => {
      const feed = { ...FEED, events: FEED.events.filter((e) => e.date !== '2026-10-07') };
      expect(isClubNight('2026-10-07', 3, { schedule: SCHEDULE, feed })).toBe(false);
    });

    it('the shared schedule\'s noClub beats everything', () => {
      const schedule = { ...SCHEDULE, specialDates: { '2026-09-30': { noClub: true, label: 'Fall break' } } };
      expect(isClubNight('2026-09-30', 3, { schedule, feed: FEED })).toBe(false);
      expect(isClubNight('2026-09-30', 3, { schedule })).toBe(false);
    });

    it('after the feed\'s last event the season is over: summer Wednesdays stay dark', () => {
      expect(isClubNight('2026-11-04', 3, { schedule: SCHEDULE, feed: FEED })).toBe(false);
      expect(isClubNight('2027-07-07', 3, { schedule: SCHEDULE, feed: FEED })).toBe(false);
    });

    it('a special meeting in the shared schedule is a club night, on any day', () => {
      const schedule = { ...SCHEDULE, specialDates: { '2026-10-01': { label: 'Special', windows: [{ kind: 'game', start: '18:00', end: '19:00' }] } } };
      expect(isClubNight('2026-10-01', 4, { schedule, feed: FEED })).toBe(true);
    });

    it('with no feed (or for a date before it was generated) falls back to the meeting day', () => {
      expect(isClubNight('2026-09-23', 3, { schedule: SCHEDULE, feed: FEED })).toBe(true); // before it was generated
      expect(isClubNight('2026-09-30', 3, {})).toBe(true);
      expect(isClubNight('2026-09-29', 2, {})).toBe(false);
      expect(isClubNight('2026-10-01', 4, { schedule: { meeting: { day: 4 } } })).toBe(true);
    });

    it('ignores junk in the files', () => {
      const feed = { generatedAt: 'nonsense', events: [null, { date: 'soon', kind: 'club' }, 7] };
      expect(isClubNight('2026-09-30', 3, { schedule: { specialDates: 'x' }, feed })).toBe(true);
    });
  });

  describe('displayWindow', () => {
    const sources = { schedule: SCHEDULE, feed: FEED };
    it('opens at 4:00 pm and closes at exactly 8:00 pm on a club night', () => {
      expect(displayWindow(et('2026-09-30T15:59'), sources).inWindow).toBe(false);
      expect(displayWindow(et('2026-09-30T16:00'), sources)).toMatchObject({ inWindow: true, windowKey: '2026-09-30' });
      expect(displayWindow(et('2026-09-30T19:59'), sources).inWindow).toBe(true);
      expect(displayWindow(et('2026-09-30T20:00'), sources)).toMatchObject({ inWindow: false, windowKey: null });
    });

    it('stays dark on a cancelled night and on other days', () => {
      expect(displayWindow(et('2026-10-14T18:00'), sources).inWindow).toBe(false);
      expect(displayWindow(et('2026-10-01T18:00'), sources).inWindow).toBe(false);
    });

    it('uses the schedule\'s time zone, whatever zone the PC is in', () => {
      // 21:30 UTC is 5:30 pm Eastern, but 2:30 pm Pacific.
      expect(displayWindow(new Date('2026-09-30T21:30:00Z'), sources).inWindow).toBe(true);
      const pacific = { ...sources, schedule: { ...SCHEDULE, timezone: 'America/Los_Angeles' } };
      expect(displayWindow(new Date('2026-09-30T21:30:00Z'), pacific).inWindow).toBe(false);
    });

    it('pins the hours', () => {
      expect(OPEN_AT_MIN).toBe(16 * 60);
      expect(CLOSE_AT_MIN).toBe(20 * 60);
    });
  });

  describe('nextClubNight', () => {
    const sources = { schedule: SCHEDULE, feed: FEED };
    it('is tonight until the window closes, then the next one', () => {
      expect(nextClubNight(et('2026-09-30T10:00'), sources)).toBe('2026-09-30');
      expect(nextClubNight(et('2026-09-30T19:00'), sources)).toBe('2026-09-30');
      expect(nextClubNight(et('2026-09-30T20:00'), sources)).toBe('2026-10-07');
    });

    it('skips a cancelled night', () => {
      expect(nextClubNight(et('2026-10-08T10:00'), sources)).toBe('2026-10-21');
    });
  });

  describe('clubNightToday', () => {
    it('still says yes after the 8:00 pm close, when nextClubNight has moved on', () => {
      const late = et('2026-10-07T20:15:00');
      expect(clubNightToday(late, { schedule: SCHEDULE, feed: FEED })).toBe(true);
      expect(nextClubNight(late, { schedule: SCHEDULE, feed: FEED })).not.toBe('2026-10-07');
    });

    it('says no on a cancelled night and on an ordinary Thursday', () => {
      expect(clubNightToday(et('2026-10-14T20:15:00'), { schedule: SCHEDULE, feed: FEED })).toBe(false);
      expect(clubNightToday(et('2026-10-08T20:15:00'), { schedule: SCHEDULE, feed: FEED })).toBe(false);
    });
  });

  describe('this computer\'s hours (v9)', () => {
    const sources = { schedule: SCHEDULE, feed: FEED };
    const early = { openMin: 16 * 60 + 30, closeMin: 19 * 60 };
    it('opens and closes on the hours given', () => {
      expect(displayWindow(et('2026-09-30T16:29'), sources, early).inWindow).toBe(false);
      expect(displayWindow(et('2026-09-30T16:30'), sources, early)).toMatchObject({ inWindow: true, windowKey: '2026-09-30' });
      expect(displayWindow(et('2026-09-30T18:59'), sources, early).inWindow).toBe(true);
      expect(displayWindow(et('2026-09-30T19:00'), sources, early).inWindow).toBe(false);
    });

    it('still only on club nights', () => {
      expect(displayWindow(et('2026-10-14T17:00'), sources, early).inWindow).toBe(false);
    });

    it('bad or missing hours are the default 4:00 to 8:00 pm', () => {
      for (const bad of [undefined, null, { openMin: 20 * 60, closeMin: 16 * 60 }, { openMin: 'x', closeMin: 3 }]) {
        expect(displayWindow(et('2026-09-30T15:59'), sources, bad).inWindow).toBe(false);
        expect(displayWindow(et('2026-09-30T16:00'), sources, bad).inWindow).toBe(true);
        expect(displayWindow(et('2026-09-30T20:00'), sources, bad).inWindow).toBe(false);
      }
    });

    it('nextClubNight moves on at this computer\'s close', () => {
      expect(nextClubNight(et('2026-09-30T19:30'), sources, 60, early)).toBe('2026-10-07');
      expect(nextClubNight(et('2026-09-30T19:30'), sources)).toBe('2026-09-30');
    });
  });
});

describe('display/displays', () => {
  // Moved from lobby/desktop/src/displays.test.js (KVBC Awana v9); vitest -> node:test.
  const { findDisplay, rememberDisplay } = require('../src/display/displays');

  const laptop = { id: 1, label: 'Built-in Display', bounds: { x: 0, y: 0, width: 1920, height: 1080 } };
  const tv = { id: 2, label: 'SAMSUNG', bounds: { x: 1920, y: 0, width: 1920, height: 1080 } };
  const booth = { id: 3, label: 'DELL P2419H', bounds: { x: -1920, y: 0, width: 1920, height: 1080 } };

  describe('findDisplay', () => {
    it('finds the same monitor by id and name', () => {
      expect(findDisplay([laptop, tv, booth], rememberDisplay(tv))).toBe(tv);
    });

    it('follows the name when Windows renumbers the id', () => {
      const moved = { ...tv, id: 9, bounds: { ...tv.bounds, x: 3840 } };
      expect(findDisplay([laptop, moved, booth], rememberDisplay(tv))).toBe(moved);
    });

    it('never takes a different monitor that inherited the id', () => {
      const other = { ...booth, id: 2 };
      expect(findDisplay([laptop, other], rememberDisplay(tv))).toBeNull();
    });

    it('tells two same-named monitors apart by where they are', () => {
      const a = { id: 5, label: 'Generic PnP Monitor', bounds: { x: 0, y: 0, width: 1920, height: 1080 } };
      const b = { id: 6, label: 'Generic PnP Monitor', bounds: { x: 1920, y: 0, width: 1920, height: 1080 } };
      const saved = rememberDisplay(b);
      expect(findDisplay([a, { ...b, id: 7 }], saved)).toEqual({ ...b, id: 7 });
      expect(findDisplay([a, { ...b, id: 7, bounds: { ...b.bounds, x: 99 } }], saved)).toBeNull();
    });

    it('falls back to id, then to position and size, when there are no names', () => {
      const noName = (d) => ({ id: d.id, bounds: d.bounds });
      expect(findDisplay([noName(laptop), noName(tv)], rememberDisplay(noName(tv)))).toEqual(noName(tv));
      expect(findDisplay([noName(laptop), { ...noName(tv), id: 8 }], rememberDisplay(noName(tv)))).toEqual({ ...noName(tv), id: 8 });
    });

    it('is not found when unplugged, or with nothing saved', () => {
      expect(findDisplay([laptop, booth], rememberDisplay(tv))).toBeNull();
      expect(findDisplay([laptop], null)).toBeNull();
      expect(findDisplay([], rememberDisplay(tv))).toBeNull();
    });
  });
});

describe('display/screens', () => {
  // Moved from lobby/desktop/src/screens.test.js (KVBC Awana v9); vitest -> node:test.
  const { SCREENS, CHOOSABLE, CAST_ORIGIN, isScreenPage, screenFor, screenUrls, castHostAllowed } = require('../src/display/screens');

  const SITE = 'https://awana.kvbchurch.org/lobby/';

  describe('screens', () => {
    it('maps each screen to its page on the one site', () => {
      expect(screenUrls(SITE, 'lobby').page).toBe('https://awana.kvbchurch.org/lobby/index.html');
      expect(screenUrls(SITE, 'projector').page).toBe('https://awana.kvbchurch.org/lobby/countdown.html');
      expect(screenUrls(SITE, 'journey').page).toBe('https://awana.kvbchurch.org/journey/');
      expect(screenUrls(SITE, 'classroom').page).toBe('https://awana.kvbchurch.org/classroom/');
      expect(screenUrls(SITE, 'classroom').configure).toBe('https://awana.kvbchurch.org/classroom/?configure=1');
      // The presentation screen was removed in 10.13.0 (owner 2026-11-09): a computer
      // that had it chosen gets the lobby.
      expect(Object.keys(SCREENS)).toEqual(['lobby', 'projector', 'journey', 'classroom', 'cast']);
      expect(screenUrls(SITE, 'presentation').page).toBe('https://awana.kvbchurch.org/lobby/index.html');
    });

    it('Cast (owner 2026-11-08) is the tray switch, up whenever on, never one of the Screen menu\'s choices', () => {
      // Cast's own site since 11.0.0 (owner 2026-11-09), whatever the lobby's site is.
      expect(screenUrls(SITE, 'cast').page).toBe('https://cast.kvbchurch.org/screen/');
      expect(screenUrls(SITE, 'cast').configure).toBe('https://cast.kvbchurch.org/screen/?configure=1');
      expect(screenUrls('http://localhost:5173/lobby/', 'cast').page).toBe('https://cast.kvbchurch.org/screen/');
      expect(SCREENS.cast.always).toBe(true);
      expect(CHOOSABLE.map((x) => x.id)).toEqual(['lobby', 'projector', 'journey', 'classroom']);
    });

    it('the Cast window stays inside https://cast.kvbchurch.org/screen/ and no other screen may go there', () => {
      const cast = screenUrls(SITE, 'cast').base;
      expect(cast).toBe('https://cast.kvbchurch.org/screen/');
      expect(isScreenPage('https://cast.kvbchurch.org/screen/?configure=1', cast)).toBe(true);
      expect(isScreenPage('https://cast.kvbchurch.org/', cast)).toBe(false);
      expect(isScreenPage('https://awana.kvbchurch.org/cast/screen/', cast)).toBe(false);
      expect(isScreenPage('https://cast.kvbchurch.org.evil.example/screen/', cast)).toBe(false);
      expect(isScreenPage('http://cast.kvbchurch.org/screen/', cast)).toBe(false);
      for (const id of ['lobby', 'projector', 'journey', 'classroom']) {
        expect(isScreenPage('https://cast.kvbchurch.org/screen/', screenUrls(SITE, id).base)).toBe(false);
      }
    });

    it('the sign-in bridge answers only the Cast window\'s top frame on Cast\'s own TV page', () => {
      expect(CAST_ORIGIN).toBe('https://cast.kvbchurch.org');
      const ok = { fromCastWindow: true, isTopFrame: true, frameUrl: 'https://cast.kvbchurch.org/screen/' };
      expect(castHostAllowed(ok)).toBe(true);
      expect(castHostAllowed({ ...ok, frameUrl: 'https://cast.kvbchurch.org/screen/?x=1#y' })).toBe(true);
      expect(castHostAllowed({ ...ok, fromCastWindow: false })).toBe(false);
      expect(castHostAllowed({ ...ok, isTopFrame: false })).toBe(false);
      expect(castHostAllowed({ ...ok, frameUrl: 'https://cast.kvbchurch.org/' })).toBe(false);
      expect(castHostAllowed({ ...ok, frameUrl: 'https://kvbc-cast.pages.dev/screen/' })).toBe(false);
      expect(castHostAllowed({ ...ok, frameUrl: 'https://awana.kvbchurch.org/cast/screen/' })).toBe(false);
      expect(castHostAllowed({ ...ok, frameUrl: 'https://cast.kvbchurch.org.evil.example/screen/' })).toBe(false);
      expect(castHostAllowed({ ...ok, frameUrl: 'https://www.youtube-nocookie.com/embed/x' })).toBe(false);
      expect(castHostAllowed({ ...ok, frameUrl: 'not a url' })).toBe(false);
      expect(castHostAllowed({ ...ok, frameUrl: undefined })).toBe(false);
    });

    it('gives each a configure-mode page', () => {
      expect(screenUrls(SITE, 'lobby').configure).toBe('https://awana.kvbchurch.org/lobby/index.html?configure=1');
      expect(screenUrls(SITE, 'journey').configure).toBe('https://awana.kvbchurch.org/journey/?configure=1');
    });

    it('falls back to the lobby for anything unknown', () => {
      expect(screenFor('printer')).toBe(SCREENS.lobby);
      expect(screenFor(undefined)).toBe(SCREENS.lobby);
      expect(screenFor('__proto__')).toBe(SCREENS.lobby);
    });

    it('keeps a window inside its own folder on its own origin', () => {
      const lobby = screenUrls(SITE, 'lobby').base;
      const journey = screenUrls(SITE, 'journey').base;
      expect(isScreenPage('https://awana.kvbchurch.org/lobby/countdown.html', lobby)).toBe(true);
      expect(isScreenPage('https://awana.kvbchurch.org/journey/', lobby)).toBe(false);
      expect(isScreenPage('https://awana.kvbchurch.org/journey/index.html', journey)).toBe(true);
      expect(isScreenPage('https://awana.kvbchurch.org/', journey)).toBe(false);
      expect(isScreenPage('https://evil.example/journey/', journey)).toBe(false);
      expect(isScreenPage('not a url', journey)).toBe(false);
    });
  });
});

describe('display/settings', () => {
  // Moved from lobby/desktop/src/settings.test.js (KVBC Awana v9); vitest -> node:test.
  // The hours are new in v9: per computer, default 5:00 to 8:00 pm.
  const { DEFAULT_SETTINGS, hoursMinutes, moveToFourPm, normalizeHours, normalizeSettings, offAfterHours, parseClock, parseTime, settingsForScreen } = require('../src/display/settings');

  const HOURS = { start: '16:00', end: '20:00' };

  describe('settings', () => {
    it('moves hours that open after 4:00 pm to 4:00 pm, once, keeping the rest', () => {
      const old = { screen: 'classroom', hours: { start: '18:30', end: '20:00' }, shutdown: { enabled: true, at: '20:00' } };
      expect(moveToFourPm(old)).toEqual({ ...old, hours: { start: '16:00', end: '20:00' } });
      expect(moveToFourPm({ hours: { start: '17:00', end: '20:30' } }).hours).toEqual({ start: '16:00', end: '20:30' });
      expect(moveToFourPm({ hours: { start: '15:00', end: '20:00' } }).hours).toEqual({ start: '15:00', end: '20:00' });
      expect(moveToFourPm(undefined)).toEqual(DEFAULT_SETTINGS);
    });
    it('reads an old state.json (no settings) as the lobby, 5 to 8 pm, with no shutdown', () => {
      expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
      expect(normalizeSettings({})).toEqual({ screen: 'lobby', hours: HOURS, shutdown: { enabled: false, at: '20:15' } });
      // The sound room app's own state.json (no hours) reads the same way.
      expect(normalizeSettings({ screen: 'projector', shutdown: { enabled: true, at: '20:30' } }))
        .toEqual({ screen: 'projector', hours: HOURS, shutdown: { enabled: true, at: '20:30' } });
    });

    it('choosing the downstairs classroom brings its 6:30-8:00 pm hours and the 8:00 pm shutdown (owner 2026-10-17)', () => {
      const lobby = normalizeSettings({});
      const classroom = settingsForScreen(lobby, 'classroom');
      expect(classroom).toEqual({ screen: 'classroom', hours: { start: '16:00', end: '20:00' }, shutdown: { enabled: true, at: '20:00' } });
      // The same screen again keeps what someone changed since.
      const changed = { ...classroom, hours: { start: '18:00', end: '20:00' }, shutdown: { enabled: false, at: '20:00' } };
      expect(settingsForScreen(changed, 'classroom')).toEqual(changed);
      // Any other screen changes the screen alone.
      expect(settingsForScreen(classroom, 'journey')).toEqual({ ...classroom, screen: 'journey' });
      expect(settingsForScreen(lobby, 'projector')).toEqual({ ...lobby, screen: 'projector' });
      expect(settingsForScreen(lobby, 'nope')).toEqual(lobby);
    });

    it('off after club is after the hours: 15 minutes when they end later, and somebody\'s own later time stays', () => {
      const off = (end, at, enabled = true) => offAfterHours({ hours: { start: '16:00', end }, shutdown: { enabled, at } }).shutdown.at;
      expect([off('21:00', '20:15'), off('20:30', '20:00'), off('20:16', '20:15'), off('23:50', '20:15'), off('23:59', '20:15')]).toEqual(['21:15', '20:45', '20:31', '23:59', '23:59']);
      expect([off('20:00', '20:15'), off('20:00', '20:00'), off('19:30', '20:30'), off('21:00', '22:00')]).toEqual(['20:15', '20:00', '20:30', '22:00']);
      expect(off('21:00', '20:15', false)).toBe('20:15'); // it does not go off at all
      expect(offAfterHours(undefined)).toEqual(DEFAULT_SETTINGS);
      for (const { id } of require('../src/display/screens').CHOOSABLE) { const s = settingsForScreen({}, id); expect(offAfterHours(s)).toEqual(s); }
    });

    it('keeps good values and replaces bad ones', () => {
      expect(normalizeSettings({ screen: 'journey', hours: { start: '16:30', end: '21:00' }, shutdown: { enabled: true, at: '21:05' } }))
        .toEqual({ screen: 'journey', hours: { start: '16:30', end: '21:00' }, shutdown: { enabled: true, at: '21:05' } });
      expect(normalizeSettings({ screen: 'nope', hours: 'all night', shutdown: { enabled: 'yes', at: '25:00' } }))
        .toEqual({ screen: 'lobby', hours: HOURS, shutdown: { enabled: false, at: '20:15' } });
    });

    it('accepts only an evening time for the shutdown', () => {
      expect(parseTime('20:15')).toBe(20 * 60 + 15);
      expect(parseTime('17:00')).toBe(17 * 60);
      expect(parseTime('23:59')).toBe(23 * 60 + 59);
      expect(parseTime('09:00')).toBeNull();
      expect(parseTime('8:15')).toBeNull();
      expect(parseTime(null)).toBeNull();
    });
  });

  describe('display hours', () => {
    it('takes any start before its end, on one day', () => {
      expect(normalizeHours({ start: '09:00', end: '12:30' })).toEqual({ start: '09:00', end: '12:30' });
      expect(hoursMinutes({ start: '16:45', end: '20:30' })).toEqual({ openMin: 16 * 60 + 45, closeMin: 20 * 60 + 30 });
    });

    it('falls back to 5:00 to 8:00 pm for anything else', () => {
      expect(normalizeHours(null)).toEqual(HOURS);
      expect(normalizeHours({ start: '20:00', end: '17:00' })).toEqual(HOURS); // backwards
      expect(normalizeHours({ start: '18:00', end: '18:00' })).toEqual(HOURS); // empty
      expect(normalizeHours({ start: '18:00', end: '24:00' })).toEqual(HOURS); // not a time
      expect(normalizeHours({ start: '6pm', end: '8pm' })).toEqual(HOURS);
      expect(hoursMinutes(undefined)).toEqual({ openMin: 16 * 60, closeMin: 20 * 60 });
    });

    it('reads a clock time of any hour', () => {
      expect(parseClock('00:00')).toBe(0);
      expect(parseClock('23:59')).toBe(23 * 60 + 59);
      expect(parseClock('7:00')).toBeNull();
    });
  });
});

describe('display/shutdown', () => {
  // Moved from lobby/desktop/src/shutdown.test.js (KVBC Awana v9); vitest -> node:test.
  const { MIN_WARNING_MS, WARNING_MS, shutdownDeadline, shutdownStep } = require('../src/display/shutdown');

  const ON = { enabled: true, atMin: 20 * 60 + 15 }; // 8:15 pm
  const night = (minutes, extra = {}) => ({ dateKey: '2026-10-07', minutes, clubNight: true, armedFor: '2026-10-07', cancelledFor: null, ...extra });

  describe('shutdownStep', () => {
    it('does nothing while turned off, or on a night without club', () => {
      expect(shutdownStep({ ...ON, enabled: false }, night(20 * 60 + 13))).toBe('idle');
      expect(shutdownStep(ON, night(20 * 60 + 13, { clubNight: false }))).toBe('idle');
    });

    it('arms before the warning and warns two minutes before the time', () => {
      expect(shutdownStep(ON, night(17 * 60, { armedFor: null }))).toBe('arm');
      expect(shutdownStep(ON, night(20 * 60 + 12))).toBe('arm');
      expect(shutdownStep(ON, night(20 * 60 + 13))).toBe('warn');
      expect(shutdownStep(ON, night(20 * 60 + 15))).toBe('warn');
    });

    it('never shuts down a PC switched on, or woken, after the warning was due', () => {
      expect(shutdownStep(ON, night(20 * 60 + 14, { armedFor: null }))).toBe('idle');
      expect(shutdownStep(ON, night(20 * 60 + 14, { armedFor: '2026-09-30' }))).toBe('idle');
      expect(shutdownStep(ON, night(20 * 60 + 16))).toBe('idle');
      expect(shutdownStep(ON, night(22 * 60))).toBe('idle');
    });

    it('a Cancel holds for the rest of that night only', () => {
      expect(shutdownStep(ON, night(20 * 60 + 14, { cancelledFor: '2026-10-07' }))).toBe('idle');
      expect(shutdownStep(ON, { ...night(20 * 60 + 14), dateKey: '2026-10-14', armedFor: '2026-10-14', cancelledFor: '2026-10-07' })).toBe('warn');
    });
  });

  describe('shutdownDeadline', () => {
    const at = 20 * 60 + 15;
    it('lands on the start of the set minute', () => {
      const now = Date.UTC(2026, 9, 8, 0, 13, 0, 150); // a tick at 8:13:00.150 pm Eastern
      expect(shutdownDeadline(now, 20 * 60 + 13, at)).toBe(Date.UTC(2026, 9, 8, 0, 15, 0, 0));
      expect(shutdownDeadline(now, 20 * 60 + 13, at) - now).toBeLessThanOrEqual(WARNING_MS);
    });

    it('always leaves at least a minute to cancel', () => {
      const late = Date.UTC(2026, 9, 8, 0, 14, 50);
      expect(shutdownDeadline(late, 20 * 60 + 14, at)).toBe(late + MIN_WARNING_MS);
      const past = Date.UTC(2026, 9, 8, 0, 15, 20);
      expect(shutdownDeadline(past, 20 * 60 + 15, at)).toBe(past + MIN_WARNING_MS);
    });
  });
});

describe('display/visibility', () => {
  // Moved from lobby/desktop/src/visibility.test.js (KVBC Awana v9); vitest -> node:test.
  const { MANUAL_SHOW_MS, NO_OVERRIDES, decideVisibility, hide, showNow, tidy } = require('../src/display/visibility');

  const IN = { inWindow: true, windowKey: '2026-09-30' };
  const OUT = { inWindow: false, windowKey: null };
  const T = 1_790_000_000_000;

  describe('decideVisibility', () => {
    it('follows the schedule with no overrides', () => {
      expect(decideVisibility(IN, NO_OVERRIDES, T)).toEqual({ visible: true, reason: 'schedule' });
      expect(decideVisibility(OUT, NO_OVERRIDES, T)).toEqual({ visible: false, reason: 'off' });
    });

    it('Hide during a window lasts until that window ends, and only that one', () => {
      const o = hide(NO_OVERRIDES, IN);
      expect(decideVisibility(IN, o, T).visible).toBe(false);
      expect(decideVisibility({ inWindow: true, windowKey: '2026-10-07' }, o, T).visible).toBe(true);
    });

    it('Show now lasts three hours, through the 8 pm close, then hides itself', () => {
      const o = showNow(NO_OVERRIDES, T);
      expect(MANUAL_SHOW_MS).toBe(3 * 60 * 60 * 1000);
      expect(decideVisibility(OUT, o, T + MANUAL_SHOW_MS - 1)).toEqual({ visible: true, reason: 'manual' });
      expect(decideVisibility(OUT, o, T + MANUAL_SHOW_MS).visible).toBe(false);
      // Inside a window when it runs out: the schedule still wants it.
      expect(decideVisibility(IN, o, T + MANUAL_SHOW_MS).visible).toBe(true);
    });

    it('Show now undoes a Hide, and Hide ends a Show now', () => {
      const hidden = hide(NO_OVERRIDES, IN);
      expect(decideVisibility(IN, showNow(hidden, T), T).visible).toBe(true);
      expect(decideVisibility(OUT, hide(showNow(NO_OVERRIDES, T), OUT), T + 1).visible).toBe(false);
    });
  });

  describe('tidy', () => {
    it('drops a hide for a window that has ended and a show that has run out', () => {
      const o = { hiddenForWindow: '2026-09-30', manualUntil: T };
      expect(tidy(o, OUT, T + 1)).toEqual(NO_OVERRIDES);
      expect(tidy(o, IN, T - 1)).toBe(o);
    });
  });
});

describe('display/pen-watch (the classroom black board, owner 2026-10-18)', () => {
  const { EventEmitter } = require('node:events');
  const { createPenWatch, parseState, penLifted, READY_LINE, WATCH_PS } = require('../src/display/pen-watch');

  const fakeSpawn = () => {
    const calls = [];
    const spawn = (cmd, args) => {
      const child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stdout.setEncoding = () => {};
      child.stderr = new EventEmitter();
      child.killed = false;
      child.kill = () => { child.killed = true; };
      calls.push({ cmd, args, child });
      return child;
    };
    return { spawn, calls };
  };
  const state = (windows) => `STATE ${JSON.stringify({ procs: ['SMARTInk'], windows })}\n`;

  it('reads the helper\'s state lines, and nothing else', () => {
    expect(parseState(state(['Ink|Tb|200x40']))).toEqual({ procs: ['SMARTInk'], windows: ['Ink|Tb|200x40'] });
    expect(parseState('STATE {"procs":"SMARTInk","windows":"A|B|1x1"}')).toEqual({ procs: ['SMARTInk'], windows: ['A|B|1x1'] });
    expect(parseState('STATE {"procs":null}')).toEqual({ procs: [], windows: [] });
    expect(parseState('hello')).toBe(null);
    expect(parseState('STATE {')).toBe(null);
  });

  it('a pen is lifted when SMART Ink shows more windows than before', () => {
    const none = { procs: [], windows: [] };
    const one = { procs: ['SMARTInk'], windows: ['a'] };
    const two = { procs: ['SMARTInk'], windows: ['a', 'b'] };
    expect(penLifted(null, none)).toBe(false);
    expect(penLifted(none, one)).toBe(true);
    expect(penLifted(one, two)).toBe(true);
    expect(penLifted(two, one)).toBe(false);
    expect(penLifted(one, one)).toBe(false);
    expect(penLifted(one, null)).toBe(false);
  });

  it('runs one hidden PowerShell on Windows only, tells the page on a lift, and stops', () => {
    const { spawn, calls } = fakeSpawn();
    let lifts = 0;
    const logs = [];
    const w = createPenWatch({ spawn, platform: 'win32', onLift: () => { lifts += 1; }, log: (...p) => logs.push(p) });
    w.start();
    w.start();
    expect(calls.length).toBe(1);
    expect(calls[0].cmd).toBe('powershell.exe');
    expect(calls[0].args.includes('-EncodedCommand')).toBe(true);
    const out = calls[0].child.stdout;
    out.emit('data', `${READY_LINE}\n`);
    out.emit('data', state([]));
    expect(lifts).toBe(0);
    out.emit('data', state(['SMART Ink|Toolbar|300x60']).slice(0, 10));
    out.emit('data', state(['SMART Ink|Toolbar|300x60']).slice(10));
    expect(lifts).toBe(1);
    out.emit('data', state([]));
    out.emit('data', state(['SMART Ink|Toolbar|300x60']));
    expect(lifts).toBe(2);
    w.stop();
    expect(calls[0].child.killed).toBe(true);
    expect(w.isRunning()).toBe(false);
    expect(logs.some((p) => String(p[0]).includes('SMART Ink'))).toBe(true);

    const mac = fakeSpawn();
    createPenWatch({ spawn: mac.spawn, platform: 'darwin', onLift: () => {}, log: () => {} }).start();
    expect(mac.calls.length).toBe(0);
  });

  it('the script only looks at window lists (no keys, no screen, no files)', () => {
    expect(WATCH_PS.includes('GetAsyncKeyState')).toBe(false);
    expect(WATCH_PS.includes('CopyFromScreen')).toBe(false);
    expect(/Set-Content|Out-File|Invoke-WebRequest/.test(WATCH_PS)).toBe(false);
  });

  it('display.js starts it for the classroom screen only and stops it with the screen', () => {
    const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/display/display.js'), 'utf8');
    expect(src.includes("if (urls().screen.id === 'classroom' && !SMOKE) penWatch.start();")).toBe(true);
    expect((src.match(/penWatch\.stop\(\)/g) || []).length).toBe(2);
    expect(src.includes("window.dispatchEvent(new Event('awana:pen-lifted'))")).toBe(true);
  });
});

describe('display/classroom-preview (a /settings preview opens a closed classroom screen, owner 2026-10-18)', () => {
  const { previewOpenUntil, PREVIEW_GRACE_MS, PREVIEW_MAX_MS } = require('../src/display/classroom-preview');
  const at = (preview, serverNow = 1000) => ({ stage: { preview }, serverNow });

  it('opens until the preview ends, on this computer\'s clock, with a little grace', () => {
    expect(previewOpenUntil(at({ look: 'cubbies', until: 61000 }), 500000)).toBe(500000 + 60000 + PREVIEW_GRACE_MS);
  });
  it('nothing for no preview, an ended one, a look it does not know, or junk', () => {
    expect(previewOpenUntil(at(null), 5)).toBe(0);
    expect(previewOpenUntil(at({ look: 'cubbies', until: 900 }), 5)).toBe(0);
    expect(previewOpenUntil(at({ look: 'journey', until: 61000 }), 5)).toBe(0);
    expect(previewOpenUntil(null, 5)).toBe(0);
    expect(previewOpenUntil({ stage: { preview: { look: 'sparks', until: 'x' } }, serverNow: 1 }, 5)).toBe(0);
  });
  it('never longer than two minutes, whatever the answer says', () => {
    expect(previewOpenUntil(at({ look: 'lobby', until: 1000 + 86400000 }), 0)).toBe(PREVIEW_MAX_MS + PREVIEW_GRACE_MS);
  });
  it('display.js asks only for the classroom screen, only while it is closed (or open for a preview), and main.js asks with its own sign-in', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const src = fs.readFileSync(path.join(__dirname, '../src/display/display.js'), 'utf8');
    expect(src.includes("urls().screen.id !== 'classroom' || typeof opts.classroomStage !== 'function'")).toBe(true);
    expect(src.includes('if (lobby && previewUntil <= Date.now()) return;')).toBe(true);
    expect(src.includes("if (!visible && previewUntil > Date.now() && urls().screen.id === 'classroom') { visible = true; reason = 'preview'; }")).toBe(true);
    const main = fs.readFileSync(path.join(__dirname, '../main.js'), 'utf8');
    expect(main.includes("syncClient.syncRequest(s.url, '/v1/classroom/stage?from=app', { session: s.session })")).toBe(true);
  });
});

describe('display: downloads and navigation are locked down (10.14.0)', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/display/display.js'), 'utf8');
  it('no screen or settings view may navigate itself to a file: page', () => {
    expect(src.includes("url.startsWith('file:')")).toBe(false);
    expect((src.match(/if \(isSitePage\(url\)\) return;/g) || []).length).toBe(2);
  });
  it('a closed window clears its own hung and retry timers, and ending a hung page only touches its own window', () => {
    expect(src.includes("if (lobby === thisWindow && !lobby.isDestroyed()) endPage('page hung for 20 s');")).toBe(true);
    const closed = src.slice(src.indexOf("lobby.on('closed', () => {"));
    const body = closed.slice(0, closed.indexOf('lobby.once('));
    expect(body.includes('clearTimeout(hungTimer);')).toBe(true);
    expect(body.indexOf('clearTimeout(hungTimer);') < body.indexOf('if (lobby !== thisWindow) return;')).toBe(true);
    expect(body.indexOf('clearTimeout(retryTimer);') > body.indexOf('if (lobby !== thisWindow) return;')).toBe(true);
  });
  it('a download is cancelled unless the Display settings window made it in the browser (.json or .csv)', () => {
    expect(src.includes("lobbySession.on('will-download', (_e, item, wc) => {")).toBe(true);
    expect(src.includes('if (!downloadAllowed(item, wc)) {')).toBe(true);
    expect(src.includes('item.cancel();')).toBe(true);
    expect(src.includes('if (!configView || !wc || wc !== configView.webContents) return false;')).toBe(true);
    expect(src.includes("if (!url.startsWith('blob:')) return false;")).toBe(true);
    expect(src.includes('return /\\.(json|csv)$/i.test(safeDownloadName(item));')).toBe(true);
    // The saved name is a bare file name, never a path.
    expect(src.includes("path.join(app.getPath('downloads'), safeDownloadName(item))")).toBe(true);
    expect(src.includes('path.basename(String(item.getFilename() ||')).toBe(true);
  });
});

describe('display: the classroom\'s all-day black screen (owner 2026-10-19)', () => {
  it('keeps the classroom screen up outside its window, without keeping the PC awake, until put away by hand', () => {
    const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../src/display/display.js'), 'utf8');
    expect(src.includes("if (!visible && reason === 'off' && urls().screen.id === 'classroom' && !blackDismissed && !SMOKE) { visible = true; reason = 'black'; }")).toBe(true);
    expect(src.includes("holdAwake((visible && reason !== 'black') || clubNightAhead || shutdownAhead);")).toBe(true);
    expect((src.match(/blackDismissed = true;/g) || []).length).toBe(2);
    expect(src.includes('if (win.inWindow) blackDismissed = false;')).toBe(true);
  });
});

describe('display/ink-clear (SMART Ink cleared on the clock, owner 2026-10-19)', () => {
  const { EventEmitter } = require('node:events');
  const { createInkClear, inkClearMarks, markPassed, openingMinute, CLEAR_PS, EARLY_S } = require('../src/display/ink-clear');
  const { createPenWatch, READY_LINE } = require('../src/display/pen-watch');
  const SCHEDULE = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '../../../shared/schedule.json'), 'utf8'));
  const hms = (h, m, s = 0) => h * 3600 + m * 60 + s;
  const et = (iso) => new Date(`${iso}-04:00`);
  const fakeSpawn = () => {
    const calls = [];
    const spawn = (cmd, args) => {
      const child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stdout.setEncoding = () => {};
      child.stderr = new EventEmitter();
      child.kill = () => {};
      calls.push({ cmd, args, child });
      return child;
    };
    return { spawn, calls };
  };

  it('10 seconds before the opening, then each half hour of the classroom\'s hours', () => {
    expect(EARLY_S).toBe(10);
    expect(openingMinute(SCHEDULE, '2026-10-21')).toBe(18 * 60);
    expect(inkClearMarks(SCHEDULE, '2026-10-21', 20 * 60)).toEqual([hms(17, 59, 50), hms(18, 30), hms(19, 0), hms(19, 30)]);
    // A special date with its own windows opens when they say.
    const special = { ...SCHEDULE, specialDates: { '2026-10-28': { windows: [{ kind: 'slideshow', deck: 'opening', start: '18:15', end: '18:20' }] } } };
    expect(inkClearMarks(special, '2026-10-28', 20 * 60)).toEqual([hms(18, 14, 50), hms(18, 30), hms(19, 0), hms(19, 30)]);
    expect(inkClearMarks({}, '2026-10-21', 20 * 60)).toEqual([]);
  });

  it('a mark counts once, as the clock passes it; never across days or a long jump (a PC waking)', () => {
    const marks = [hms(17, 59, 50), hms(18, 30)];
    const at = (sec, dateKey = 'd') => ({ dateKey, sec });
    expect(markPassed(marks, at(hms(17, 59, 49)), at(hms(17, 59, 50)))).toBe(hms(17, 59, 50));
    expect(markPassed(marks, at(hms(17, 59, 50)), at(hms(17, 59, 51)))).toBe(null);
    expect(markPassed(marks, null, at(hms(17, 59, 50)))).toBe(null);
    expect(markPassed(marks, at(hms(17, 59, 49), 'a'), at(hms(17, 59, 50), 'b'))).toBe(null);
    expect(markPassed(marks, at(hms(18, 0)), at(hms(18, 40)))).toBe(null);
  });

  it('restarts SMART Ink on a club night at 5:59:50 and 7:00, hushing the pen watch; never on another night or another OS', () => {
    const { spawn, calls } = fakeSpawn();
    let hushed = 0;
    const logs = [];
    const ink = createInkClear({ spawn, platform: 'win32', log: (...p) => logs.push(p), onClear: () => { hushed += 1; } });
    const night = { schedule: SCHEDULE, timeZone: 'America/New_York', clubNight: true, closeMin: 20 * 60 };
    expect(ink.tick(et('2026-10-21T17:59:49'), night)).toBe(null);
    expect(ink.tick(et('2026-10-21T17:59:50'), night)).toBe(hms(17, 59, 50));
    expect(calls.length).toBe(1);
    expect(calls[0].cmd).toBe('powershell.exe');
    expect(hushed).toBe(1);
    calls[0].child.stdout.emit('data', 'AWANA-INK CLEARED {"stopped":["SMARTInk"]}\n');
    calls[0].child.emit('exit', 0);
    expect(logs.some((p) => String(p[0]).includes('SMART Ink clear:'))).toBe(true);
    ink.tick(et('2026-10-21T18:59:59'), night);
    expect(ink.tick(et('2026-10-21T19:00:00'), night)).toBe(hms(19, 0));
    expect(calls.length).toBe(2);
    calls[1].child.emit('exit', 0);
    // Not a club night: nothing.
    const off = { ...night, clubNight: false };
    ink.tick(et('2026-10-22T19:29:59'), off);
    expect(ink.tick(et('2026-10-22T19:30:00'), off)).toBe(null);
    expect(calls.length).toBe(2);
    // Not Windows: nothing runs.
    const mac = fakeSpawn();
    const macInk = createInkClear({ spawn: mac.spawn, platform: 'darwin', log: () => {} });
    macInk.tick(et('2026-10-21T18:29:59'), night);
    macInk.tick(et('2026-10-21T18:30:00'), night);
    expect(mac.calls.length).toBe(0);
  });

  it('the script stops SMART Ink and starts it again, and says what it did', () => {
    expect(CLEAR_PS.includes("'^SMART ?Ink'")).toBe(true);
    expect(CLEAR_PS.includes('Stop-Process -Force')).toBe(true);
    expect(CLEAR_PS.includes('Start-Process -FilePath $p')).toBe(true);
    expect(CLEAR_PS.includes('${env:ProgramFiles(x86)}')).toBe(true);
    expect(CLEAR_PS.includes('SMART Technologies\\SMART Ink\\SMARTInk.exe')).toBe(true);
  });

  it('a hushed pen watch does not take SMART Ink coming back for a lifted pen', () => {
    const { spawn, calls } = fakeSpawn();
    let lifts = 0;
    const w = createPenWatch({ spawn, platform: 'win32', onLift: () => { lifts += 1; }, log: () => {} });
    w.start();
    const out = calls[0].child.stdout;
    const state = (windows) => `STATE ${JSON.stringify({ procs: ['SMARTInk'], windows })}\n`;
    out.emit('data', `${READY_LINE}\n`);
    out.emit('data', state([]));
    w.hush(60 * 1000);
    out.emit('data', state(['SMART Ink|Toolbar|300x60']));
    expect(lifts).toBe(0);
    w.stop();
  });
});

describe('display: Cast on and off (real createDisplay with a stand-in Electron)', () => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const Module = require('node:module');
  const { mock } = require('node:test');

  // A stand-in for the parts of Electron the display touches: every call is a harmless
  // no-op, every property is another stand-in. A few answers must be real shapes.
  function fake() {
    const f = new Proxy(function () {}, {
      get: (_t, k) => (k === 'then' ? undefined : k === Symbol.toPrimitive ? () => 0 : f),
      apply: () => f,
      construct: () => f,
    });
    return f;
  }
  // The windows the display made and the IPC handlers it wired, for the bridge's tests.
  const windows = [];
  const handles = new Map();
  const events = new Map();
  // Windows' message box: each call is kept, and answers the next queued button (Cancel when none).
  const boxes = [];
  const answers = [];
  function electronStandIn() {
    const bounds = { x: 0, y: 0, width: 1920, height: 1080 };
    const display = { id: 1, bounds, workArea: bounds, scaleFactor: 1 };
    const screen = { getAllDisplays: () => [display], getPrimaryDisplay: () => display, on() {}, removeListener() {} };
    class BrowserWindow {
      constructor() { this.webContents = fake(); this.destroyed = false; windows.push(this); }
      on() {} once() {} isDestroyed() { return this.destroyed; } destroy() { this.destroyed = true; }
      isVisible() { return false; } isFullScreen() { return false; } getBounds() { return bounds; }
      setBounds() {} setFullScreen() {} setAlwaysOnTop() {} setTitle() {} show() {} showInactive() {} focus() {}
      moveTop() {} loadURL() { return Promise.resolve(); } loadFile() { return Promise.resolve(); } close() {}
    }
    const powerSaveBlocker = { start: () => 1, stop() {}, isStarted: () => true };
    return { BrowserWindow, WebContentsView: fake(), ipcMain: { handle(ch, fn) { handles.set(ch, fn); }, on(ch, fn) { events.set(ch, fn); }, removeHandler(ch) { handles.delete(ch); }, removeListener() {}, removeAllListeners() {} },
      net: { fetch: () => Promise.reject(new Error('offline in tests')) }, powerMonitor: { on() {}, removeListener() {} },
      powerSaveBlocker, screen, session: fake(), shell: fake(),
      dialog: { showMessageBox: (o) => { boxes.push(o); return Promise.resolve({ response: answers.length ? answers.shift() : 1 }); } } };
  }
  function loadDisplayModule() {
    const real = Module._load;
    Module._load = function (request, ...rest) { return request === 'electron' ? electronStandIn() : real.call(this, request, ...rest); };
    const file = require.resolve('../src/display/display.js');
    delete require.cache[file];
    try { return require(file); } finally { Module._load = real; }
  }

  // Sunday and Wednesday of one week (EST in November 2026 is UTC-5).
  const SCHEDULE = { meeting: { day: 3, start: '18:00' }, timezone: 'America/New_York', specialDates: {} };
  const FEED = { generatedAt: '2026-11-01T12:00:00Z', events: [{ date: '2026-11-11', kind: 'club', isCancelled: false }, { date: '2026-11-18', kind: 'club', isCancelled: false }] };
  const at = (iso) => Date.parse(`${iso}-05:00`);

  function setup(state, more = {}) {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'awana-display-'));
    const dir = path.join(userData, 'display');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify({ hoursFrom4pm: true, ...state }));
    fs.writeFileSync(path.join(dir, 'sources.json'), JSON.stringify({ schedule: SCHEDULE, feed: FEED, fetchedAt: Date.now() }));
    const casts = [];
    const { createDisplay } = loadDisplayModule();
    const display = createDisplay({
      userData, staticDir: userData, iconPath: '', isPackaged: false, version: () => '0.0.0', quietStart: true,
      getAutostart: () => false, setAutostart() {}, onChange() {}, onCast: (on) => casts.push(on), ...more,
    });
    const saved = () => JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
    const logText = () => { try { return fs.readFileSync(path.join(dir, 'display.log'), 'utf8'); } catch { return ''; } };
    return { display, casts, saved, logText, userData };
  }

  it('Cast on then off leaves the classroom computer\'s changed hours and shutdown exactly as they were', () => {
    const clock = mock.method(Date, 'now', () => at('2026-11-08T12:00:00')); // a Sunday: no club
    const { display, casts, saved } = setup({
      settings: { screen: 'classroom', hours: { start: '15:30', end: '21:00' }, shutdown: { enabled: false, at: '21:30' } },
    });
    try {
      display.start();
      display.castOn();
      expect(saved().settings.screen).toBe('cast');
      expect(saved().settings.hours).toEqual({ start: '15:30', end: '21:00' });
      expect(saved().settings.shutdown).toEqual({ enabled: false, at: '21:30' });
      display.castOff();
      expect(saved().settings.screen).toBe('classroom');
      expect(saved().settings.hours).toEqual({ start: '15:30', end: '21:00' });
      expect(saved().settings.shutdown).toEqual({ enabled: false, at: '21:30' });
      expect(casts).toEqual([true, false]);
    } finally { display.stop(); clock.mock.restore(); }
  });

  it('a screen sent from a phone (Send to a TV) never applies its defaults: hours and shutdown stay (IP-20261216-01)', () => {
    const clock = mock.method(Date, 'now', () => at('2026-11-08T12:00:00')); // a Sunday: no club
    const { display, saved } = setup({
      settings: { screen: 'lobby', hours: { start: '17:00', end: '20:00' }, shutdown: { enabled: false, at: '20:15' } },
    });
    try {
      display.start();
      expect(display.showScreen('classroom', { keepSettings: true })).toBe('switched');
      expect(saved().settings.screen).toBe('classroom');
      expect(saved().settings.hours).toEqual({ start: '17:00', end: '20:00' });
      expect(saved().settings.shutdown).toEqual({ enabled: false, at: '20:15' });
      expect(display.showScreen('lobby', { keepSettings: true })).toBe('switched');
      expect(saved().settings.screen).toBe('lobby');
      expect(saved().settings.hours).toEqual({ start: '17:00', end: '20:00' });
      expect(saved().settings.shutdown).toEqual({ enabled: false, at: '20:15' });
      // Chosen by hand (no keepSettings) the classroom still brings its defaults.
      display.showScreen('classroom');
      expect(saved().settings.hours).toEqual({ start: '16:00', end: '20:00' });
      expect(saved().settings.shutdown).toEqual({ enabled: true, at: '20:00' });
    } finally { display.stop(); clock.mock.restore(); }
  });

  it('Cast left on from earlier in the week is off when the club night window opens, and the lobby comes back', () => {
    let nowMs = at('2026-11-11T15:30:00'); // Wednesday, before the 4:00 pm opening
    const clock = mock.method(Date, 'now', () => nowMs);
    const { display, casts, saved, logText } = setup({ settings: { screen: 'cast' }, castReturn: 'lobby' });
    try {
      display.start();
      expect(saved().settings.screen).toBe('cast'); // not in the window yet: nothing changes
      nowMs = at('2026-11-11T16:01:00');
      display.requestShow();
      expect(saved().settings.screen).toBe('lobby');
      expect(display.info().settings.screen).toBe('lobby');
      expect(casts).toEqual([false]);
      expect(logText().includes('cast off: club night')).toBe(true);
      display.requestShow(); // asked again later in the window: once only
      expect(casts).toEqual([false]);
    } finally { display.stop(); clock.mock.restore(); }
  });

  it('Cast turned on by hand during the club night stays on for that night', () => {
    const clock = mock.method(Date, 'now', () => at('2026-11-11T16:30:00'));
    const { display, casts, saved } = setup({ settings: { screen: 'lobby' } });
    try {
      display.start();
      display.castOn();
      display.requestShow();
      expect(saved().settings.screen).toBe('cast');
      expect(casts).toEqual([true]);
    } finally { display.stop(); clock.mock.restore(); }
  });

  it('Cast that already ended tonight, or was turned on by hand tonight, is not ended again by a restart inside the window (KVBC Awana 13)', () => {
    const clock = mock.method(Date, 'now', () => at('2026-11-11T16:30:00'));
    const first = setup({ settings: { screen: 'lobby' } });
    let second;
    try {
      first.display.start();
      first.display.castOn(); // by hand, in the window: stays on for the night
      first.display.stop(); // an update, a crash, a restart
      expect(fs.existsSync(path.join(first.userData, 'display', 'cast-ended.json'))).toBe(true);
      const casts = [];
      const { createDisplay } = loadDisplayModule();
      second = createDisplay({
        userData: first.userData, staticDir: first.userData, iconPath: '', isPackaged: false, version: () => '0.0.0', quietStart: true,
        getAutostart: () => false, setAutostart() {}, onChange() {}, onCast: (on) => casts.push(on),
      });
      second.start();
      second.requestShow();
      expect(second.info().settings.screen).toBe('cast');
      expect(casts).toEqual([]);
      // Nothing new went into state.json.
      second.stop();
      const state = JSON.parse(fs.readFileSync(path.join(first.userData, 'display', 'state.json'), 'utf8'));
      expect(state.castEndedFor).toBe(undefined); // nothing new in state.json
    } finally { first.display.stop(); if (second) second.stop(); clock.mock.restore(); }
  });

  it('a Cast left on past an earlier night is still ended when a new club night opens', () => {
    let nowMs = at('2026-11-11T16:30:00');
    const clock = mock.method(Date, 'now', () => nowMs);
    const a = setup({ settings: { screen: 'lobby' } });
    let b;
    try {
      a.display.start();
      a.display.castOn();
      a.display.stop();
      nowMs = at('2026-11-18T16:05:00'); // the next Wednesday
      const casts = [];
      const { createDisplay } = loadDisplayModule();
      b = createDisplay({
        userData: a.userData, staticDir: a.userData, iconPath: '', isPackaged: false, version: () => '0.0.0', quietStart: true,
        getAutostart: () => false, setAutostart() {}, onChange() {}, onCast: (on) => casts.push(on),
      });
      b.start();
      expect(casts).toEqual([false]);
    } finally { a.display.stop(); if (b) b.stop(); clock.mock.restore(); }
  });

  it('Cast turned on again by hand after the window ended it stays on', () => {
    const clock = mock.method(Date, 'now', () => at('2026-11-11T16:05:00'));
    const { display, casts, saved } = setup({ settings: { screen: 'cast' }, castReturn: 'lobby' });
    try {
      display.start();
      expect(saved().settings.screen).toBe('lobby');
      display.castOn();
      display.requestShow();
      expect(saved().settings.screen).toBe('cast');
      expect(casts).toEqual([false, true]);
    } finally { display.stop(); clock.mock.restore(); }
  });

  it('on a day with no club, Cast stays on', () => {
    const clock = mock.method(Date, 'now', () => at('2026-11-12T17:00:00')); // Thursday
    const { display, casts, saved } = setup({ settings: { screen: 'cast' }, castReturn: 'lobby' });
    try {
      display.start();
      display.requestShow();
      expect(saved().settings.screen).toBe('cast');
      expect(casts).toEqual([]);
    } finally { display.stop(); clock.mock.restore(); }
  });

  it('the tray status line names Cast, never the removed Presentation screen', () => {
    const clock = mock.method(Date, 'now', () => at('2026-11-12T17:00:00')); // Thursday: no club
    const { display } = setup({ settings: { screen: 'cast' }, castReturn: 'lobby' });
    try {
      display.start();
      expect(display.statusLine()).toBe('Cast: on screen now');
    } finally { display.stop(); clock.mock.restore(); }
  });

  // Owner 2026-11-26 (the request budget): the TV page asks through its bridge after an
  // hour unused, and Cast goes off exactly as the tray's checkbox does.
  it('Cast unused an hour: the TV page\'s idle() turns Cast off, only from the Cast window\'s top frame on /screen/', async () => {
    const clock = mock.method(Date, 'now', () => at('2026-11-12T17:00:00')); // Thursday: no club
    windows.length = 0;
    const { display, casts, saved, logText } = setup({
      settings: { screen: 'classroom', hours: { start: '15:30', end: '21:00' }, shutdown: { enabled: false, at: '21:30' } },
    });
    try {
      display.start();
      display.castOn();
      const idle = handles.get('cast:idle');
      expect(typeof idle).toBe('function');
      const tv = windows.filter((w) => !w.isDestroyed()).at(-1);
      const top = (url) => ({ url, parent: null });
      // Refused: another window, a child frame, the desk's page, another site.
      expect(idle({ sender: {}, senderFrame: top('https://cast.kvbchurch.org/screen/') })).toBe(false);
      expect(idle({ sender: tv.webContents, senderFrame: { url: 'https://cast.kvbchurch.org/screen/', parent: {} } })).toBe(false);
      expect(idle({ sender: tv.webContents, senderFrame: top('https://cast.kvbchurch.org/desk/') })).toBe(false);
      expect(idle({ sender: tv.webContents, senderFrame: top('https://example.com/screen/') })).toBe(false);
      expect(saved().settings.screen).toBe('cast');
      // The Cast TV page itself: off, back to the classroom with its own hours and shutdown.
      expect(idle({ sender: tv.webContents, senderFrame: top('https://cast.kvbchurch.org/screen/') })).toBe(true);
      expect(saved().settings.screen).toBe('classroom');
      expect(saved().settings.hours).toEqual({ start: '15:30', end: '21:00' });
      expect(saved().settings.shutdown).toEqual({ enabled: false, at: '21:30' });
      expect(casts).toEqual([true, false]);
      expect(logText().includes('cast off: unused an hour')).toBe(true);
    } finally { display.stop(); clock.mock.restore(); }
  });

  // Owner 2026-11-29 ("PowerPoint is installed locally"): the TV page asks whether this
  // computer makes slides, and hands it a phone's upload the Worker rang about.
  it('PowerPoint made here: slides() and convertRemote(id) answer only the Cast TV page; convertSlides is the desk\'s alone', async () => {
    const clock = mock.method(Date, 'now', () => at('2026-11-12T17:00:00')); // Thursday: no club
    windows.length = 0;
    const remote = [];
    const desk = [];
    const slidesLocal = {
      powerPointAvailable: async () => true,
      convertSlides: async (...a) => { desk.push(a); return { ok: true, pdf: new Uint8Array(5) }; },
      convertRemote: async (id, where) => { remote.push({ id, ...where }); return { ok: true }; },
    };
    const { display } = setup({ settings: { screen: 'lobby' } }, { slidesLocal, castSession: () => 'sess-token' });
    try {
      display.start();
      display.castOn();
      const tv = windows.filter((w) => !w.isDestroyed()).at(-1);
      const top = (url) => ({ url, parent: null });
      const page = { sender: tv.webContents, senderFrame: top('https://cast.kvbchurch.org/screen/') };
      const slides = handles.get('cast:slides');
      const convertRemote = handles.get('cast:convert-remote');
      const convertSlides = handles.get('cast:convert-slides');
      expect(await slides(page)).toEqual({ local: true });
      expect(await slides({ sender: {}, senderFrame: top('https://cast.kvbchurch.org/screen/') })).toEqual({ local: false });
      expect(await slides({ sender: tv.webContents, senderFrame: { url: 'https://cast.kvbchurch.org/screen/', parent: {} } })).toEqual({ local: false });
      // A phone's upload: the id checked, this computer's sign-in, Cast's own /api.
      expect(await convertRemote(page, 'not-an-id')).toEqual({ ok: false });
      expect(await convertRemote({ sender: tv.webContents, senderFrame: top('https://cast.kvbchurch.org/desk/') }, 'cabcdefgh01234567')).toEqual({ ok: false });
      expect(remote).toEqual([]);
      expect(await convertRemote(page, 'cabcdefgh01234567')).toEqual({ ok: true });
      expect(remote).toEqual([{ id: 'cabcdefgh01234567', base: 'https://cast.kvbchurch.org/api', session: 'sess-token' }]);
      // The TV page may not hand over a file of its own: that is the desk's (trusted) path.
      expect(await convertSlides(page, new Uint8Array(4), 'a.pptx')).toEqual({ ok: false, reason: 'refused' });
      expect(desk).toEqual([]);
      // Cast off: the TV page's ring is refused.
      display.castOff();
      expect(await convertRemote(page, 'cabcdefgh01234567')).toEqual({ ok: false });
      expect(remote.length).toBe(1);
    } finally { display.stop(); clock.mock.restore(); }
  });

  // KVBC Awana 12 (owner 2026-11-29: "Import as editable slides"): the desk alone may import
  // (one monitor here, so no desk window: every caller is refused; deck-import.test.cjs has the rest).
  it('importDeck is refused to the TV page, any other window and a child frame: nothing imported', async () => {
    const clock = mock.method(Date, 'now', () => at('2026-11-12T17:00:00')); // Thursday: no club
    windows.length = 0;
    const asked = [];
    const deckImport = { importDeck: async (bytes, name) => { asked.push(name); return { ok: true, deck: {}, backgrounds: [], report: [] }; } };
    const { display } = setup({ settings: { screen: 'lobby' } }, { deckImport });
    try {
      display.start();
      display.castOn();
      const importDeck = handles.get('cast:import-deck');
      const tv = windows.filter((w) => !w.isDestroyed()).at(-1);
      const top = (url) => ({ url, parent: null });
      expect(await importDeck({ sender: tv.webContents, senderFrame: top('https://cast.kvbchurch.org/screen/') }, new Uint8Array(4), 'a.pptx')).toEqual({ ok: false, reason: 'refused' });
      expect(await importDeck({ sender: tv.webContents, senderFrame: top('https://cast.kvbchurch.org/desk/') }, new Uint8Array(4), 'a.pptx')).toEqual({ ok: false, reason: 'refused' });
      expect(await importDeck({ sender: {}, senderFrame: top('https://cast.kvbchurch.org/desk/') }, new Uint8Array(4), 'a.pptx')).toEqual({ ok: false, reason: 'refused' });
      expect(await importDeck({ sender: {}, senderFrame: { url: 'https://cast.kvbchurch.org/desk/', parent: {} } }, new Uint8Array(4), 'a.pptx')).toEqual({ ok: false, reason: 'refused' });
      expect(asked).toEqual([]);
    } finally { display.stop(); clock.mock.restore(); }
  });

  // PRT2-SEC-04: the settings, shutdown-card and monitor-chooser calls answer only their own windows.
  it('configure:*, card:cancel and chooser:cancel ignore any other sender', async () => {
    const clock = mock.method(Date, 'now', () => at('2026-11-12T17:00:00')); // Thursday: no club
    windows.length = 0;
    const { display } = setup({ settings: { screen: 'lobby' } });
    try {
      display.start();
      const stranger = { sender: { id: 99 }, senderFrame: { url: 'https://evil.example/', parent: null } };
      expect(await handles.get('configure:get')(stranger)).toBe(null);
      expect(await handles.get('configure:set')(stranger, { screen: 'cast' })).toBe(null);
      const before = windows.length;
      events.get('configure:choose-monitor')(stranger);
      events.get('configure:open-log')(stranger);
      events.get('configure:cancel-shutdown')(stranger);
      events.get('card:cancel')(stranger);
      events.get('chooser:cancel')(stranger);
      expect(windows.length).toBe(before);
      const src = fs.readFileSync(path.join(__dirname, '../src/display/display.js'), 'utf8');
      expect(src.includes("config.webContents.on('will-navigate', (event) => event.preventDefault());")).toBe(true);
    } finally { display.stop(); clock.mock.restore(); }
  });

  // Owner 2026-12-02 (cast-clicker.js): clicker mode is the desk window's alone; anything else
  // (the TV page, another window, a child frame) is refused and no key is taken.
  it('clicker mode is refused to the TV page, any other window and a child frame', async () => {
    const clock = mock.method(Date, 'now', () => at('2026-11-12T17:00:00')); // Thursday: no club
    windows.length = 0;
    const { display, logText } = setup({ settings: { screen: 'lobby' } });
    try {
      display.start();
      display.castOn();
      const clicker = handles.get('cast:clicker');
      const tv = windows.filter((w) => !w.isDestroyed()).at(-1);
      const top = (url) => ({ url, parent: null });
      const refused = { ok: false, on: false, reason: 'refused' };
      expect(await clicker({ sender: tv.webContents, senderFrame: top('https://cast.kvbchurch.org/screen/') }, true)).toEqual(refused);
      expect(await clicker({ sender: tv.webContents, senderFrame: top('https://cast.kvbchurch.org/desk/') }, true)).toEqual(refused);
      expect(await clicker({ sender: {}, senderFrame: top('https://cast.kvbchurch.org/desk/') }, true)).toEqual(refused);
      expect(await clicker({ sender: {}, senderFrame: { url: 'https://cast.kvbchurch.org/desk/', parent: {} } }, true)).toEqual(refused);
      expect(/cast clicker: refused/.test(logText())).toBe(true);
      expect(/cast clicker: on/.test(logText())).toBe(false);
    } finally { display.stop(); clock.mock.restore(); }
  });

  // Owner 2026-11-29: the tray's "Clear the TV and show the code" takes everything off the
  // TV and lets the presenter go, so it asks first; Cancel (the default) changes nothing.
  it('Clear the TV and show the code asks first, and only "Clear the TV" resets the room', async () => {
    const clock = mock.method(Date, 'now', () => at('2026-11-12T17:00:00')); // Thursday: no club
    let resets = 0;
    const { display, logText } = setup({ settings: { screen: 'lobby' } }, { onCastReset: () => { resets += 1; } });
    boxes.length = 0;
    answers.length = 0;
    try {
      display.start();
      const item = display.menuGroups().cast.find((i) => /show the code/.test(i.label));
      expect(item.label).toBe('Clear the TV and show the code');
      expect(item.enabled).toBe(false);
      expect(await display.askCastReset()).toBe(false); // Cast off: nothing to clear, nothing asked
      expect(boxes.length).toBe(0);
      display.castOn();
      answers.push(1); // Cancel
      expect(await display.askCastReset()).toBe(false);
      expect(resets).toBe(0);
      expect(boxes.length).toBe(1);
      expect(boxes[0].message).toBe('Take everything off the TV and disconnect the presenter?');
      expect(boxes[0].buttons).toEqual(['Clear the TV', 'Cancel']);
      expect(boxes[0].defaultId).toBe(1);
      expect(boxes[0].cancelId).toBe(1);
      expect(logText().includes('cast: clear the TV cancelled')).toBe(true);
      answers.push(0); // Clear the TV
      expect(await display.askCastReset()).toBe(true);
      expect(resets).toBe(1);
      expect(display.info().settings.screen).toBe('cast'); // Cast stays on, the same as before
    } finally { display.stop(); clock.mock.restore(); }
  });

});
