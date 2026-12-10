// The scoreboard phone page's pure words and numbers (tested in logic.test.js).
// The rules themselves are shared/scoreboard.js, one copy with the Worker and
// the projector.

import {
  SCORE_ALL_TEAMS, SCORE_TEAM_WORDS, TIMER_MAX_MS, bracketAdvance, bracketUndo, gameClockWords,
} from '../../../shared/scoreboard.js';

/** The phone's field behind everything, per club (owner 2026-11-05: "Deep club shade"). */
export const CLUB_FIELDS = Object.freeze({
  tnt: '#1F5E35',
  sparks: '#7E1D23',
  cubbies: '#1A2A4F',
  none: '#1B1E26',
});

/** Two taps within this to End the game, or to switch away from a club with points. */
export const CONFIRM_MS = 4000;
/** The first club tap with no club up asks once more (owner 2026-11-29: one tap put the board over the projector). @param {string} word */
export function firstClubWords(word) {
  return `Tap again to put ${word} on the projector`;
}

/**
 * The End game button's words: at 0-0-0-0 there is no game to end, only a board to take down (owner 2026-11-29).
 * @param {boolean} hasPoints @param {boolean} armed
 */
export function endWords(hasPoints, armed) {
  if (hasPoints) return armed ? 'Tap again to end' : 'End game';
  return armed ? 'Tap again to take it down' : 'Take scoreboard down';
}

/** The timer stepper's step. */
export const TIMER_STEP_S = 15;
/** The shortest timer the stepper sets. */
export const TIMER_MIN_S = 15;

/**
 * The scores to draw: the board's, plus this phone's taps still on their way
 * (shown at once; the Worker's answer replaces them).
 * @param {any} board @param {string|null} club @param {Record<string, number>} pending
 */
export function shownScores(board, club, pending) {
  const base = board && club ? board.scores[club] : null;
  const out = {};
  for (const t of SCORE_ALL_TEAMS) out[t] = Math.max(0, (base ? base[t] : 0) + (pending[t] || 0));
  return out;
}

/** The game clock line (shared/scoreboard.js, one copy with the lobby's score bar). */
export { gameClockWords };

/** The timer stepper: seconds moved by one step, kept 15 s to 60 min. @param {number} secs @param {1|-1} dir */
export function stepTimer(secs, dir) {
  const next = secs + dir * TIMER_STEP_S;
  return Math.max(TIMER_MIN_S, Math.min(TIMER_MAX_MS / 1000, next));
}

/** Seconds as m:ss. @param {number} secs */
export function mmss(secs) {
  const s = Math.max(0, Math.round(secs));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * The sheet's buttons for the clock as it is, for the kind on show.
 * @param {null | {kind: string, running: boolean, done: boolean}} reading  null = no clock
 * @param {'stopwatch'|'timer'} kind
 * @returns {{go: string, goOp: 'start'|'pause'|'resume', reset: string, resetShown: boolean, setting: boolean}}
 */
export function sheetButtons(reading, kind) {
  if (!reading || reading.kind !== kind) {
    return { go: kind === 'timer' ? 'Start timer' : 'Start', goOp: 'start', reset: 'Reset', resetShown: false, setting: kind === 'timer' };
  }
  if (reading.done) return { go: 'Start again', goOp: 'start', reset: 'Clear', resetShown: true, setting: true };
  if (reading.running) return { go: 'Pause', goOp: 'pause', reset: kind === 'timer' ? 'Cancel' : 'Reset', resetShown: true, setting: false };
  return { go: 'Resume', goOp: 'resume', reset: kind === 'timer' ? 'Cancel' : 'Reset', resetShown: true, setting: false };
}

/** The status line's words for the live link. @param {'ok'|'poll'|'off'|'wait'} state */
export function liveWords(state) {
  return {
    ok: '● Live on the projector',
    poll: 'Connected · updating',
    // Taps made offline are kept and sent again (see waitingWords below).
    off: 'Offline: taps are kept and sent when the signal is back',
    wait: 'Connecting…',
  }[state] || 'Connecting…';
}

// ── Taps that could not be sent (owner 2026-11-06: "don't lose taps") ─────

/** The first wait before a tap that did not get through is sent again; it doubles to RETRY_MAX_MS. */
export const RETRY_MIN_MS = 1000;
export const RETRY_MAX_MS = 8000;
/** At most this many taps wait on the phone (a whole game's worth). */
export const OUTBOX_MAX = 200;

/**
 * A tap that should be sent again: it never got there or the answer was lost
 * (status 0), or the service was busy or down (429, 5xx). Its id makes a
 * second arrival count once (worker/src/scoreboard.js). A 4xx refusal is final.
 * @param {number} status
 */
export function retryable(status) {
  return status === 0 || status === 429 || status >= 500;
}

/** The wait after one more failure. @param {number} ms */
export function nextRetryMs(ms) {
  return Math.min(RETRY_MAX_MS, Math.max(RETRY_MIN_MS, ms * 2));
}

/**
 * Take a sent tap out of the outbox BY IDENTITY. The outbox can change while a
 * tap is on its way (dropBracketTaps, a sign-out), so removing "the first one"
 * could drop a different, unsent tap. Does nothing if it is already gone.
 * @param {any[]} outbox @param {any} tap @returns {boolean} true when it was there
 */
export function removeSent(outbox, tap) {
  const at = outbox.indexOf(tap);
  if (at < 0) return false;
  outbox.splice(at, 1);
  return true;
}

/**
 * Bracket taps for a bracket that is being replaced or ended are no use any
 * more, but the one already on its way (`inFlight`) stays: it is being sent and
 * is removed by `removeSent` when it is answered.
 * @param {{path?: string, club: string}[]} outbox @param {string} club @param {any} [inFlight]
 */
export function dropBracketTaps(outbox, club, inFlight) {
  for (let i = outbox.length - 1; i >= 0; i--) {
    if (outbox[i] !== inFlight && outbox[i].path && outbox[i].club === club) outbox.splice(i, 1);
  }
}

/**
 * What the phone says when the Worker refuses a tap for good (a 4xx: never sent
 * again). A bracket tap made against an EARLIER bracket (409 `stale`,
 * IP-20261209-01) is simply dropped: the leader already moved on to the new
 * bracket, and the board that rides the refusal shows it as it is. '' = say nothing.
 * @param {{path?: string}} tap @param {any} body the refusal's answer
 */
export function refusalWords(tap, body) {
  const reason = body?.reason;
  if (reason === 'stale' && tap.path) return '';
  if (reason === 'not-active') return 'Another club is up now.';
  return tap.path ? 'That match changed. Check the bracket.' : 'That point did not go through. Tap again.';
}

/** The status line while taps wait. @param {number} n */
export function waitingWords(n) {
  return n === 1 ? '1 tap waiting to send · still trying' : `${n} taps waiting to send · still trying`;
}

/**
 * A tap's id (8-40 of A-Za-z0-9_-; worker/src/scoreboard.js TAP_ID).
 * @param {() => string} [uuid]
 */
export function newTapId(uuid = () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : '')) {
  const id = uuid();
  if (/^[A-Za-z0-9_-]{8,40}$/.test(id)) return id;
  let out = '';
  while (out.length < 20) out += Math.random().toString(36).slice(2);
  return `t${out.slice(0, 20)}`;
}

// ── Brackets (owner 2026-12-02: "live game brackets") ────────────────────

/** How long the "Red wins · Undo" bar stays after a winner is tapped. */
export const UNDO_MS = 4000;

/**
 * The club's bracket as it will be once this phone's taps still on their way are
 * in: each is applied in tap order by the shared rules (a tap the rules refuse,
 * or one the board already holds, changes nothing). `taps` are the outbox entries
 * for this club: `{kind: 'win', match, team, bracket?}` / `{kind: 'undo', match, bracket?}`
 * (`bracket` = the id of the bracket the tap was made against).
 * @param {any} bracket @param {{kind: string, match: string, team?: string, bracket?: number}[]} taps
 */
export function bracketWithTaps(bracket, taps) {
  let b = bracket;
  for (const t of taps) {
    if (!b) break;
    // A tap made against another bracket never shows on this one (IP-20261209-01).
    if (t.bracket !== undefined && t.bracket !== b.id) continue;
    const r = t.kind === 'win' ? bracketAdvance(b, t.match, t.team || '') : bracketUndo(b, t.match);
    if (r.ok) b = r.bracket;
  }
  return b;
}

/** A team's name as the phone writes it: "Red". @param {string} team */
export function teamName(team) {
  const w = SCORE_TEAM_WORDS[team] || team;
  return `${w[0]}${w.slice(1).toLowerCase()}`;
}

/** The undo bar's words, "Red wins" ("Boys win": the halves are plural). @param {string} team */
export function winnerWords(team) {
  return `${teamName(team)} ${['boys', 'girls', 'leaders', 'kids'].includes(team) ? 'win' : 'wins'}`;
}

/** The End bracket button's words. @param {boolean} armed */
export function endBracketWords(armed) {
  return armed ? 'Tap again to end' : 'End bracket';
}

/** Start bracket's words: a second tap when one is running. @param {boolean} running @param {boolean} armed @param {number} ticked */
export function startBracketWords(running, armed, ticked) {
  if (ticked < 2) return 'Pick at least two teams';
  if (running && armed) return 'Tap again to replace it';
  return 'Start bracket';
}
