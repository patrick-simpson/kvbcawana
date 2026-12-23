// @ts-check
// The lobby's one director for the joyful moves (owner 2026-12-23;
// docs/rules/joy.md, shared/joy.js): the number that tips over, the name that
// is tossed and the drop of paint all ask it first, so only one of them ever
// plays. Made here, outside the components, because React may throw a part of
// the page away and make it again while a move is on.
//
// It knows nothing by itself. App tells it what the room is doing after every
// render (tellJoy); until it has heard that, nothing plays.

import { createCount, createDirector } from '../../../shared/joy.js';
import { PAINT_MS } from './lobbyMotion.js';

/**
 * @typedef {{
 *   still: boolean, calm: boolean, nameUp: boolean, fieldBusy: boolean,
 * }} LobbyRoom
 *   `still` motion is off (?lowPower=1) or this page is only Settings; `calm`
 *   one of the lobby's quiet moments (App's list); `nameUp` a child's name is
 *   on the screen; `fieldBusy` something stands over the slide's words
 */

/** Before App has said anything, and after it has gone: nothing moves. */
const NOBODY = Object.freeze({ still: true, calm: true, nameUp: false, fieldBusy: false });

/** @type {LobbyRoom} */
let room = NOBODY;

/** The computer's own "reduce motion" setting, read each time: it can change while the page is up. */
export function reducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
}

/** The chip on the screen that carries tonight's number (TipNumber.jsx), or null. @type {TonightChip | null} */
let chip = null;

export const lobbyJoy = createDirector({
  now: () => Date.now(), // looked up each time: a test that sets the clock sets this one too
  still: () => room.still || reducedMotion(),
  // The paint covers the slide: whatever comes to stand over it ends it.
  calm: ({ id }) => room.calm || (id === 'paint' && room.fieldBusy),
  places: {
    tonight: () => chip != null,
    name: () => room.nameUp,
    field: () => !room.fieldBusy,
  },
});

/** What the room is doing now. App calls it after every render. @param {LobbyRoom | null} now null = App has gone */
export function tellJoy(now) {
  room = now ?? NOBODY;
  if (!now) lobbyJoy.cancel();
  lobbyJoy.tick();
}

/* ── Move 1: the name gets tossed and caught ─────────────────────── */

/**
 * A child's moment has begun. The piece is theirs from its first second, so
 * whatever was playing gives way at once (a name never waits for a joke) and
 * nothing else starts beside them; the toss itself comes `at` ms in.
 */
export const nameMoment = {
  /**
   * @param {{ at: number, room: number, toss: (piece: import('../../../shared/joy.js').Piece) => { ms: number, settle: () => void } | null }} o
   *   `room` how long the toss may take at the most, ms; `toss` plays it and
   *   says how long it takes and how to bring it down early
   */
  begin({ at, room: most, toss }) {
    /** @type {{ ms: number, settle: () => void } | null} */
    let up = null;
    lobbyJoy.offer({
      id: 'name',
      place: 'name',
      ms: at + most,
      play: (piece) => piece.at(at, () => {
        up = toss(piece);
        // 50 ms more: the animations start a frame or two after this.
        piece.at(at + (up?.ms ?? 0) + 50, nameMoment.over);
      }),
      leave: () => up?.settle(),
    });
  },
  /** They are leaving, or it is caught. */
  over: () => lobbyJoy.done('name'),
};

/* ── Move 2: tonight's number ────────────────────────────────────── */

/**
 * @typedef {{ from: number, to: number, extraTurn: boolean, piece: import('../../../shared/joy.js').Piece }} Turn
 * @typedef {{ show: (n: number) => void, turn: (turn: Turn) => void }} TonightChip
 */

const count = createCount({
  joy: lobbyJoy,
  id: 'tonight',
  place: 'tonight',
  show: (n) => { if (n != null) chip?.show(n); },
  turn: (turn) => chip?.turn(turn),
});

/**
 * Tonight's number, whichever chip carries it: a fresh one lands with every
 * slide, so what the room saw last is remembered here (a number, in memory).
 */
export const tonight = {
  /**
   * What a chip that lands now shows first: the number the room saw last, when
   * it will turn over to `n` from there. Else `n` itself.
   * @param {number} n
   */
  landsOn(n) {
    const last = count.shown;
    return last != null && last < n && !room.calm && !room.still && !reducedMotion() ? last : n;
  },
  /** This chip carries the number now. Answers how to give it back. @param {TonightChip} next */
  carry(next) {
    chip = next;
    return () => {
      if (chip !== next) return; // the next slide's chip has it already
      chip = null;
      lobbyJoy.done('tonight');
    };
  },
  /** Turn over to `n`, now or after whatever is playing. @param {number} n */
  turnTo: (n) => count.set(n),
  /** The chip shows `n` already: nothing turns. @param {number} n */
  standsAt(n) {
    count.set(null);
    count.set(n);
  },
  /** A new night: the next number is the first one again. */
  forget: () => count.set(null),
};

/* ── Move 8: the drop of paint ───────────────────────────────────── */

/** The one slide change of a trip through the deck that comes as paint (ManualSlideshow.jsx). */
export const paintDrop = {
  /**
   * Asks to play it. True: `begin` has put the next slide on the page and
   * played the paint over it. False: change slides as always.
   * @param {{
   *   begin: (piece: import('../../../shared/joy.js').Piece) => { ms: number, full: number, settle: () => void } | null,
   *   covered: () => void,
   * }} o  `covered` is told once, when the new slide has the screen (or the paint was cut short)
   */
  offer({ begin, covered }) {
    /** @type {{ ms: number, full: number, settle: () => void } | null} */
    let wet = null;
    return lobbyJoy.offer({
      id: 'paint',
      place: 'field',
      kind: 'idle',
      ms: PAINT_MS,
      play(piece) {
        wet = begin(piece);
        if (!wet) { piece.at(0, paintDrop.over); return; }
        piece.at(wet.full, covered);
        // 50 ms more: the animations start a frame or two after this.
        piece.at(wet.ms + 50, paintDrop.over);
      },
      leave: () => wet?.settle(),
      end: covered,
    });
  },
  /** The slide it brought is going, or all is still. */
  over: () => lobbyJoy.done('paint'),
};
