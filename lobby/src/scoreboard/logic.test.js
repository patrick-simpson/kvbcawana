import { describe, expect, it } from 'vitest';
import {
  CLUB_FIELDS, RETRY_MAX_MS, UNDO_MS, bracketWithTaps, endBracketWords, endWords, firstClubWords, gameClockWords, liveWords, mmss, newTapId,
  dropBracketTaps, nextRetryMs, refusalWords, removeSent, retryable, sheetButtons, shownScores, startBracketWords, stepTimer, teamName, waitingWords, winnerWords,
} from './logic.js';
import { bracketView, emptyBoard, makeBracket } from '../../../shared/scoreboard.js';
import schedule from '../../../shared/schedule.json';

describe('the scoreboard phone page', () => {
  it('shows this phone\'s taps on top of the last board, never below 0', () => {
    const b = emptyBoard('2026-11-04');
    b.active = 'tnt';
    b.scores.tnt.red = 3;
    expect(shownScores(b, 'tnt', { red: 2, blue: -1 })).toMatchObject({ blue: 0, red: 5, yellow: 0, green: 0, boys: 0 });
    expect(shownScores(null, null, {})).toMatchObject({ blue: 0, red: 0, yellow: 0, green: 0, kids: 0 });
  });

  it('the game clock: ends time and time left, then TIME\'S UP', () => {
    const at = (h, m, s = 0) => new Date(2026, 10, 4, h, m, s);
    expect(gameClockWords(schedule, 'tnt', at(18, 17, 19))).toEqual({ label: 'Game ends 6:30', left: '12:41' });
    expect(gameClockWords(schedule, 'sparks', at(18, 59, 59))).toEqual({ label: 'Game ends 7:00', left: '0:01' });
    expect(gameClockWords(schedule, 'cubbies', at(19, 31))).toEqual({ label: "Time's up", left: '' });
    expect(gameClockWords(schedule, null, at(18, 10)).label).toBe('Pick a club');
    // Before the game: when it runs, never hours of countdown ("758:24", 2026-11-05).
    expect(gameClockWords(schedule, 'tnt', at(5, 41, 36))).toEqual({ label: 'Game time 6:05–6:30', left: '' });
    expect(gameClockWords(schedule, 'cubbies', at(18, 30))).toEqual({ label: 'Game time 7:00–7:30', left: '' });
  });

  it('the deep club fields stay dark enough for white text', () => {
    for (const hex of Object.values(CLUB_FIELDS)) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      expect(1.05 / (lum + 0.05)).toBeGreaterThan(7);
    }
  });

  it('the timer stepper: 15 s steps, 15 s to 60 min', () => {
    expect(stepTimer(60, 1)).toBe(75);
    expect(stepTimer(15, -1)).toBe(15);
    expect(stepTimer(3600, 1)).toBe(3600);
    expect(mmss(75)).toBe('1:15');
  });

  it('the sheet\'s buttons follow the clock', () => {
    expect(sheetButtons(null, 'stopwatch')).toMatchObject({ go: 'Start', goOp: 'start', resetShown: false });
    expect(sheetButtons(null, 'timer')).toMatchObject({ go: 'Start timer', setting: true });
    expect(sheetButtons({ kind: 'stopwatch', running: true, done: false }, 'stopwatch')).toMatchObject({ go: 'Pause', goOp: 'pause', reset: 'Reset', resetShown: true });
    expect(sheetButtons({ kind: 'timer', running: false, done: false }, 'timer')).toMatchObject({ go: 'Resume', reset: 'Cancel' });
    expect(sheetButtons({ kind: 'timer', running: false, done: true }, 'timer')).toMatchObject({ go: 'Start again', reset: 'Clear' });
    // A stopwatch running while the timer tab is open: starting the timer replaces it.
    expect(sheetButtons({ kind: 'stopwatch', running: true, done: false }, 'timer')).toMatchObject({ goOp: 'start' });
  });

  it('says plainly whether taps reach the projector', () => {
    expect(liveWords('ok')).toMatch(/Live/);
    // Taps are queued and resent since 4375caf2, so the words must not say they are lost.
    expect(liveWords('off')).toBe('Offline: taps are kept and sent when the signal is back');
    expect(liveWords('off')).not.toMatch(/will not reach/);
  });

  it('taps that do not get through wait and are sent again; a refusal is final (owner 2026-11-06)', () => {
    expect(retryable(0)).toBe(true);     // no signal, or the answer was lost
    expect(retryable(503)).toBe(true);
    expect(retryable(429)).toBe(true);
    expect(retryable(409)).toBe(false);  // another club is up: never retried
    expect(retryable(400)).toBe(false);
    expect(nextRetryMs(1000)).toBe(2000);
    expect(nextRetryMs(RETRY_MAX_MS)).toBe(RETRY_MAX_MS);
    expect(waitingWords(1)).toBe('1 tap waiting to send · still trying');
    expect(waitingWords(3)).toMatch(/^3 taps waiting/);
  });

  it('every tap has an id the Worker accepts', () => {
    const ok = /^[A-Za-z0-9_-]{8,40}$/;
    expect(newTapId()).toMatch(ok);
    expect(newTapId(() => '')).toMatch(ok);           // no crypto.randomUUID: a random one
    expect(newTapId(() => 'not ok!')).toMatch(ok);
    expect(newTapId()).not.toBe(newTapId());
  });

  it('asks a second tap before the first club goes on the projector (owner 2026-11-29)', () => {
    expect(firstClubWords('SPARKS')).toBe('Tap again to put SPARKS on the projector');
  });

  it('calls End game "Take scoreboard down" at 0-0-0-0 (owner 2026-11-29)', () => {
    expect(endWords(false, false)).toBe('Take scoreboard down');
    expect(endWords(false, true)).toBe('Tap again to take it down');
    expect(endWords(true, false)).toBe('End game');
    expect(endWords(true, true)).toBe('Tap again to end');
  });
});

describe('the phone\'s bracket (owner 2026-12-02)', () => {
  const four = () => makeBracket({ id: 1, club: 'tnt', teams: ['blue', 'red', 'yellow', 'green'] });

  it('shows this phone\'s taps on the board\'s bracket, in tap order, once', () => {
    const win = (match, team) => ({ kind: 'win', match, team });
    const b = bracketWithTaps(four(), [win('r0m0', 'blue'), win('r0m1', 'red')]);
    expect(bracketView(b).current).toMatchObject({ id: 'r1m0', a: 'blue', b: 'red' });
    // a tap the board already holds, or one the rules refuse, changes nothing more
    const again = bracketWithTaps(b, [win('r0m0', 'blue'), win('r1m0', 'green')]);
    expect(again.results).toHaveLength(2);
    // win then undo of the same match is back where it was, and an undo sent twice takes back one tap only
    const undone = bracketWithTaps(four(), [win('r0m0', 'blue'), { kind: 'undo', match: 'r0m0' }, { kind: 'undo', match: 'r0m0' }]);
    expect(undone.results).toHaveLength(0);
    expect(bracketWithTaps(null, [win('r0m0', 'blue')])).toBeNull();
  });

  it('never shows a tap made against an earlier bracket on the new one (IP-20261209-01)', () => {
    const newer = makeBracket({ id: 2, club: 'tnt', teams: ['blue', 'red', 'yellow', 'green'] });
    // the old bracket's tap of the same match id is left out; this bracket's tap and an old phone's (no id) go in
    const b = bracketWithTaps(newer, [
      { kind: 'win', match: 'r0m0', team: 'yellow', bracket: 1 },
      { kind: 'win', match: 'r0m0', team: 'blue', bracket: 2 },
      { kind: 'undo', match: 'r0m0', bracket: 1 },
      { kind: 'win', match: 'r0m1', team: 'red' },
    ]);
    expect(b.results).toEqual([{ match: 'r0m0', team: 'blue' }, { match: 'r0m1', team: 'red' }]);
  });

  it('writes the words', () => {
    expect(teamName('red')).toBe('Red');
    expect(winnerWords('red')).toBe('Red wins');
    expect(winnerWords('boys')).toBe('Boys win');
    expect(endBracketWords(false)).toBe('End bracket');
    expect(endBracketWords(true)).toBe('Tap again to end');
    expect(startBracketWords(false, false, 1)).toBe('Pick at least two teams');
    expect(startBracketWords(false, false, 4)).toBe('Start bracket');
    expect(startBracketWords(true, false, 4)).toBe('Start bracket');
    expect(startBracketWords(true, true, 4)).toBe('Tap again to replace it');
    expect(UNDO_MS).toBe(4000);
  });
});

describe('the outbox when a bracket start or end lands while a tap is on its way', () => {
  const point = (id) => ({ id, club: 'tnt', team: 'red', delta: 1 });
  const win = (id, club = 'tnt') => ({ id, club, path: '/v1/scoreboard/bracket/win', kind: 'win', match: 'm1', team: 'red', body: {} });

  it('removes the answered tap by identity, not the first one in line', () => {
    const a = win('a');
    const b = point('b');
    const c = point('c');
    const outbox = [a, b, c];
    // a is on its way; the bracket ends and drops it from the front...
    dropBracketTaps(outbox, 'tnt');
    expect(outbox).toEqual([b, c]);
    // ...then its answer arrives: removing "the first" would drop the unsent b.
    expect(removeSent(outbox, a)).toBe(false);
    expect(outbox).toEqual([b, c]);
    expect(removeSent(outbox, b)).toBe(true);
    expect(outbox).toEqual([c]);
  });

  it('drops a tap for an earlier bracket quietly: refused for good, never retried (IP-20261209-01)', () => {
    expect(retryable(409)).toBe(false);
    const tap = win('a');
    expect(refusalWords(tap, { reason: 'stale' })).toBe('');
    expect(refusalWords(tap, { reason: 'decided' })).toBe('That match changed. Check the bracket.');
    expect(refusalWords(tap, { reason: 'not-active' })).toBe('Another club is up now.');
    expect(refusalWords(point('b'), { reason: 'not-playing' })).toBe('That point did not go through. Tap again.');
    expect(refusalWords(point('b'), undefined)).toBe('That point did not go through. Tap again.');
  });

  it('never drops the tap that is on its way, and only that club bracket taps', () => {
    const inFlight = win('a');
    const later = win('b');
    const other = win('c', 'sparks');
    const p = point('d');
    const outbox = [inFlight, later, other, p];
    dropBracketTaps(outbox, 'tnt', inFlight);
    expect(outbox).toEqual([inFlight, other, p]);
  });
});
