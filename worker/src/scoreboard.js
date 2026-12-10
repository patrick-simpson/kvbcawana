// @ts-check
// The game time scoreboard (owner 2026-11-05; src/routes.md 10.17). A leader's
// phone (awana.kvbchurch.org/lobby/scoreboard.html) picks T&T, Sparks or
// Cubbies, scores four colour teams, ends the game, and runs a stopwatch or a
// countdown timer; the game time projector shows it all big.
//
// Rules (one copy, shared with the screens): ../../shared/scoreboard.js.
//
// Storage:
//   score:board   the board (shared/scoreboard.js header): numbers only, never a name
//
// Every press is ONE synchronous step on the cached copy, then written through
// (no await between the read and the change), so two phones tapping at once
// both count. A new night (the church's local date) starts every club at 0-0-0-0
// with no club up and no clock (owner: "Each club, each night").
//
// A change rings the live channel's doorbell `changed {what: 'scoreboard', rev,
// board, now}` CARRYING the cleaned board (numbers only), so the projector and
// the phones draw it without a second request (the free plan's daily requests;
// "Scores should update real time"). Every answer carries `serverNow`, the
// Worker's clock, which the screens time their stopwatch against.

import { fail, json } from './http.js';
import {
  SCORE_CLUBS,
  SCORE_MAX,
  SCORE_SETUPS,
  SCORE_SETUP_IDS,
  TIMER_MAX_MS,
  anyPoints,
  bracketAdvance,
  bracketUndo,
  makeBracket,
  shuffleTeams,
  teamsFor,
  cleanBoard,
  clockReading,
  emptyBoard,
  nightOf,
} from '../../shared/scoreboard.js';

export const SCORE_KEY = 'score:board';

/** @typedef {ReturnType<typeof emptyBoard>} Board */

/** A tap's id from the phone (its retries carry the same one). */
const TAP_ID = /^[A-Za-z0-9_-]{8,40}$/;
/** How many tap ids are remembered (a night's worth of retries, far more than needed). */
const TAP_IDS_KEPT = 500;

export class Scoreboard {
  /** @param {{ storage: any, now: () => number, ring?: (payload: Record<string, unknown>) => void }} deps */
  constructor({ storage, now, ring }) {
    this.storage = storage;
    this.now = now;
    this.ring = (/** @type {Record<string, unknown>} */ p) => { try { ring?.(p); } catch { /* the screens' own read catches up */ } };
    /** @type {Board|null} */
    this.cache = null;
    /**
     * Tap ids already counted (owner 2026-11-06, "don't lose taps"): a phone
     * that lost the answer to a tap sends it again with the same id, and it
     * counts once. Memory only, the last TAP_IDS_KEPT; a Worker restart between
     * a try and its retry could count that one tap twice (accepted).
     * @type {Set<string>}
     */
    this.taps = new Set();
  }

  /** Tonight's board (a stored one from another night starts over). */
  async doc() {
    if (!this.cache) this.cache = /** @type {Board|null} */ (cleanBoard(await this.storage.get(SCORE_KEY)));
    const tonight = nightOf(this.now());
    if (!this.cache || this.cache.night !== tonight) {
      const rev = this.cache ? this.cache.rev + 1 : 0;
      const sounds = this.cache ? this.cache.sounds : false;   // a switch, not a score: it stays
      this.cache = emptyBoard(tonight);
      this.cache.rev = rev;
      this.cache.sounds = sounds;
    }
    return this.cache;
  }

  /** @param {Board} d */
  answer(d) {
    return json({ ok: true, board: d, serverNow: this.now() });
  }

  /** Stamp, store, ring. @param {Board} d */
  async commit(d) {
    d.rev += 1;
    d.at = this.now();
    await this.storage.put(SCORE_KEY, d);
    this.ring({ what: 'scoreboard', rev: d.rev, board: d, now: d.at });
    return this.answer(d);
  }

  /** The finale for a club's game (only when someone scored). @param {Board} d @param {string|null} club */
  finale(d, club) {
    const teams = teamsFor(d, club);
    if (club && anyPoints(d.scores[club], teams)) {
      d.finale = { id: d.rev + 1, club, teams: teams.slice(), scores: { ...d.scores[club] }, at: this.now() };
    }
  }

  /** The finale for the club leaving the wall. @param {Board} d */
  closeActive(d) {
    this.finale(d, d.active);
    if (d.active) d.brackets[d.active] = null;   // a bracket lives only while its club is up
    d.active = null;
  }

  /** GET /v1/scoreboard */
  async state() {
    return this.answer(await this.doc());
  }

  /** POST /v1/scoreboard/club {club}: put a club's scores on the wall (switching = the old club's winner first). @param {any} body */
  async club(body) {
    const club = body?.club;
    if (!SCORE_CLUBS.includes(club)) return fail('That is not a club that keeps score.', 400, { reason: 'bad-club' });
    const d = await this.doc();
    if (d.active === club) return this.answer(d);
    this.closeActive(d);
    d.active = club;
    return this.commit(d);
  }

  /** POST /v1/scoreboard/point {club, team, delta}: one tap on the club that is up. @param {any} body */
  async point(body) {
    const { club, team } = body || {};
    const delta = Number(body?.delta);
    if (!SCORE_CLUBS.includes(club) || typeof team !== 'string' || (delta !== 1 && delta !== -1)) {
      return fail('That is not a team or a point.', 400, { reason: 'bad-point' });
    }
    const d = await this.doc();
    // Only a team of the club's setup scores (a phone on an old setup is told so).
    if (!teamsFor(d, club).includes(team)) return fail('That team is not playing now.', 409, { reason: 'not-playing', board: d, serverNow: this.now() });
    // A phone still showing a club another phone has since changed is told so, never scores the wrong game.
    if (d.active !== club) return fail('Another club is on the projector now.', 409, { reason: 'not-active', board: d, serverNow: this.now() });
    if (!this.firstTime(body)) return this.answer(d);
    const next = Math.min(SCORE_MAX, Math.max(0, d.scores[club][team] + delta));
    if (next === d.scores[club][team]) return this.answer(d);
    d.scores[club][team] = next;
    return this.commit(d);
  }

  /**
   * POST /v1/scoreboard/sounds {on}: the projector's scoreboard sounds (owner
   * 2026-11-05: "add the sound switch"): the point chimes and the timer's buzzer
   * play when this is on OR the projector's own Countdown sounds switch is.
   * @param {any} body
   */
  async sounds(body) {
    if (typeof body?.on !== 'boolean') return fail('Say on or off.', 400, { reason: 'bad-sounds' });
    const d = await this.doc();
    if (d.sounds === body.on) return this.answer(d);
    d.sounds = body.on;
    return this.commit(d);
  }

  /**
   * POST /v1/scoreboard/setup {club, setup, keep}: how the club's teams are split
   * (owner 2026-11-05: the phone's Options; the phone asks each time). `keep`
   * false = a new game: the old setup's winner first (when it is up and anyone
   * scored), then the new teams at 0. `keep` true = the new teams keep tonight's
   * scores (red stays red).
   * @param {any} body
   */
  async setup(body) {
    const { club, setup } = body || {};
    if (!SCORE_CLUBS.includes(club) || !SCORE_SETUP_IDS.includes(setup)) return fail('That is not a team setup.', 400, { reason: 'bad-setup' });
    const d = await this.doc();
    if (d.setups[club] === setup) return this.answer(d);
    if (body?.keep !== true) {
      if (d.active === club) this.finale(d, club);
      for (const t of SCORE_SETUPS[setup].teams) d.scores[club][t] = 0;
    }
    d.setups[club] = setup;
    d.brackets[club] = null;   // the teams changed: a bracket of the old ones is over
    return this.commit(d);
  }

  /**
   * Counts a tap id once (a point, a bracket tap): false when it was already counted.
   * @param {any} body
   */
  firstTime(body) {
    const id = typeof body?.id === 'string' && TAP_ID.test(body.id) ? body.id : null;
    if (!id) return true;
    if (this.taps.has(id)) return false;
    this.taps.add(id);
    if (this.taps.size > TAP_IDS_KEPT) this.taps.delete(this.taps.values().next().value);
    return true;
  }

  /** A refusal that carries the board, so a stale phone catches up. @param {Board} d @param {string} reason @param {string} words */
  refuse(d, reason, words) {
    return fail(words, 409, { reason, board: d, serverNow: this.now() });
  }

  /**
   * POST /v1/scoreboard/bracket {club, teams, shuffle?, third?, id?}: start a game bracket
   * for the club that is up (owner 2026-12-02: "live game brackets"). `teams` are 2 or more
   * of the club's setup (the leader unticks those not playing). Seeded in the setup's own
   * order, or shuffled by a seeded random (the board's night, the club and the night's
   * bracket counter: never Math.random). Replaces any bracket the club had.
   * @param {any} body
   */
  async bracketStart(body) {
    const club = body?.club;
    if (!SCORE_CLUBS.includes(club) || !Array.isArray(body?.teams)) return fail('That is not a bracket.', 400, { reason: 'bad-bracket' });
    const d = await this.doc();
    if (d.active !== club) return this.refuse(d, 'not-active', 'Another club is on the projector now.');
    const playing = teamsFor(d, club);
    if (body.teams.some((/** @type {any} */ t) => !playing.includes(t))) return this.refuse(d, 'not-playing', 'That team is not playing now.');
    // The setup's own order is the seed order, whatever order the phone listed them in.
    const teams = playing.filter((t) => body.teams.includes(t));
    if (teams.length < 2) return fail('A bracket needs at least two teams.', 400, { reason: 'bad-bracket' });
    if (!this.firstTime(body)) return this.answer(d);
    const seq = d.bracketSeq + 1;
    const order = body.shuffle === true ? shuffleTeams(teams, `${d.night}:${club}:${seq}`) : teams;
    const bracket = makeBracket({ id: seq, club, teams: order, third: body.third === true, at: this.now() });
    if (!bracket) return fail('That is not a bracket.', 400, { reason: 'bad-bracket' });
    d.bracketSeq = seq;
    d.brackets[club] = bracket;
    return this.commit(d);
  }

  /**
   * A win or undo made against an EARLIER bracket (IP-20261209-01): match ids are tree
   * positions and repeat in every bracket, so a tap the phone sent again after a lost
   * answer, or one still on its way when a new bracket started, must never decide the
   * new bracket's match. `bracket` is the id of the bracket the tap was made against; a
   * tap without one (an older phone) is taken as before.
   * @param {any} body @param {any} b the running bracket
   */
  staleTap(body, b) {
    return body?.bracket !== undefined && body.bracket !== b.id;
  }

  /**
   * POST /v1/scoreboard/bracket/win {club, match, team, id?, bracket?}: the leader tapped a
   * match's winner. A tap sent again (same id, or the same winner) counts once. A tap for
   * another bracket than the running one (`bracket`) is refused 409 `stale`.
   * @param {any} body
   */
  async bracketWin(body) {
    const { club, match, team } = body || {};
    if (!SCORE_CLUBS.includes(club) || typeof match !== 'string' || typeof team !== 'string') return fail('That is not a match or a team.', 400, { reason: 'bad-win' });
    const d = await this.doc();
    const b = d.brackets[club];
    if (!b) return this.refuse(d, 'no-bracket', 'No bracket is running.');
    if (this.staleTap(body, b)) return this.refuse(d, 'stale', 'That tap was for an earlier bracket.');
    if (!this.firstTime(body)) return this.answer(d);
    const r = bracketAdvance(b, match, team, this.now());
    // Only the refusal variant carries `reason`; checking for it narrows the union for tsc
    // (the same test as `!r.ok`, which tsc does not narrow here).
    if ('reason' in r) return this.refuse(d, r.reason, r.reason === 'decided' ? 'That match already has a winner.' : 'That match is not ready.');
    if (!r.changed) return this.answer(d);
    d.brackets[club] = r.bracket;
    return this.commit(d);
  }

  /**
   * POST /v1/scoreboard/bracket/undo {club, match?, id?, bracket?}: take back the last tap.
   * With `match`, only when that match is the last one decided, so an undo sent again after
   * a lost answer never takes back a second tap. An undo for another bracket than the
   * running one (`bracket`) is refused 409 `stale`.
   * @param {any} body
   */
  async bracketUndo(body) {
    const club = body?.club;
    if (!SCORE_CLUBS.includes(club) || (body?.match !== undefined && typeof body.match !== 'string')) return fail('That is not a bracket.', 400, { reason: 'bad-undo' });
    const d = await this.doc();
    const b = d.brackets[club];
    if (!b) return this.refuse(d, 'no-bracket', 'No bracket is running.');
    if (this.staleTap(body, b)) return this.refuse(d, 'stale', 'That tap was for an earlier bracket.');
    if (!this.firstTime(body)) return this.answer(d);
    const r = bracketUndo(b, body?.match ?? null, this.now());
    if (!r.ok || !r.changed) return this.answer(d);
    d.brackets[club] = r.bracket;
    return this.commit(d);
  }

  /** POST /v1/scoreboard/bracket/end {club}: the bracket is over; the wall goes back to the plates. @param {any} body */
  async bracketEnd(body) {
    const club = body?.club;
    if (!SCORE_CLUBS.includes(club)) return fail('That is not a club.', 400, { reason: 'bad-bracket' });
    const d = await this.doc();
    if (!d.brackets[club]) return this.answer(d);
    d.brackets[club] = null;
    return this.commit(d);
  }

  /** POST /v1/scoreboard/end: the winner screen, then the projector follows its schedule again. */
  async end() {
    const d = await this.doc();
    if (!d.active) return this.answer(d);
    this.closeActive(d);
    return this.commit(d);
  }

  /**
   * POST /v1/scoreboard/clock {op, kind?, durationMs?}
   *   start  {kind: 'stopwatch'} or {kind: 'timer', durationMs}: a new run from 0 (or the full time)
   *   pause / resume: the run stops / goes on where it was
   *   clear: the clock leaves the wall
   * Anchored to THIS clock (`startedAt` = the Worker's time of the press).
   * @param {any} body
   */
  async clock(body) {
    const op = body?.op;
    const d = await this.doc();
    const now = this.now();
    if (op === 'start') {
      const kind = body?.kind;
      const durationMs = Number(body?.durationMs);
      if (kind !== 'stopwatch' && kind !== 'timer') return fail('Pick the stopwatch or the timer.', 400, { reason: 'bad-clock' });
      if (kind === 'timer' && !(Number.isInteger(durationMs) && durationMs >= 1000 && durationMs <= TIMER_MAX_MS)) {
        return fail('A timer runs from 1 second to 60 minutes.', 400, { reason: 'bad-clock' });
      }
      d.clock = { id: (d.clock?.id || 0) + 1, kind, startedAt: now, elapsedMs: 0, durationMs: kind === 'timer' ? durationMs : null };
      return this.commit(d);
    }
    if (op === 'pause' || op === 'resume') {
      const c = d.clock;
      if (!c) return fail('No stopwatch or timer is running.', 409, { reason: 'no-clock', board: d, serverNow: now });
      const reading = clockReading(c, now);
      if (op === 'pause') {
        if (c.startedAt === null) return this.answer(d);
        c.elapsedMs = c.elapsedMs + Math.max(0, now - c.startedAt);
        if (c.kind === 'timer' && c.durationMs !== null) c.elapsedMs = Math.min(c.elapsedMs, c.durationMs);
        c.startedAt = null;
      } else {
        if (c.startedAt !== null || reading?.done) return this.answer(d);
        c.startedAt = now;
      }
      return this.commit(d);
    }
    if (op === 'clear') {
      if (!d.clock) return this.answer(d);
      d.clock = null;
      return this.commit(d);
    }
    return fail('That is not a clock button.', 400, { reason: 'bad-clock' });
  }
}

/**
 * The routes (src/routes.md 10.17), a session each (the church passphrase).
 * @param {import('./registry.js').Registry} registry
 * @param {any} core
 */
export function mountScoreboard(registry, core) {
  const s = () => /** @type {Scoreboard} */ (core.scoreboard);
  registry.add('GET', '/v1/scoreboard', 'session', async () => s().state());
  registry.add('POST', '/v1/scoreboard/club', 'session', async ({ body }) => s().club(await body()));
  registry.add('POST', '/v1/scoreboard/point', 'session', async ({ body }) => s().point(await body()));
  registry.add('POST', '/v1/scoreboard/bracket', 'session', async ({ body }) => s().bracketStart(await body()));
  registry.add('POST', '/v1/scoreboard/bracket/win', 'session', async ({ body }) => s().bracketWin(await body()));
  registry.add('POST', '/v1/scoreboard/bracket/undo', 'session', async ({ body }) => s().bracketUndo(await body()));
  registry.add('POST', '/v1/scoreboard/bracket/end', 'session', async ({ body }) => s().bracketEnd(await body()));
  registry.add('POST', '/v1/scoreboard/end', 'session', async () => s().end());
  registry.add('POST', '/v1/scoreboard/setup', 'session', async ({ body }) => s().setup(await body()));
  registry.add('POST', '/v1/scoreboard/sounds', 'session', async ({ body }) => s().sounds(await body()));
  registry.add('POST', '/v1/scoreboard/clock', 'session', async ({ body }) => s().clock(await body()));
}
