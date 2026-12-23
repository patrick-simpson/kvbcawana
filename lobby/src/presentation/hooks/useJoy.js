import { useEffect } from 'react';
import { createDirector } from '../../../../shared/joy.js';
import { FLAGS } from '../lib/flags.js';
import { isLowPower } from './useLowPower.js';

// The joyful moves on the projector (owner 2026-12-23: "I like all eight of the
// moves you suggested"; rules docs/rules/joy.md, and the projector's own in
// docs/rules/projector.md). One director for the whole page: every piece asks
// it first, so only one thing ever plays, and never in a calm moment.

/** What must not be disturbed now (one entry for each part of the page that said so). */
const calm = new Set();

/** What this page has played tonight: `{ date, done: [piece names] }`, never anything about a child. */
export const JOY_KEY = 'awanaPresentationJoy.v1';
/**
 * Where it is written down. The copy of the ceremony in another room (?mirror=1)
 * keeps its own list, in its own tab: on a computer that shows both, one would
 * else use up the other's big paper. A preview at a made-up time (?now=) writes
 * nothing: 6:00 must still have its paper on the evening it was tried out.
 */
const shelf = () => (FLAGS.mirror ? sessionStorage : localStorage); // blocked: the director remembers by itself
const store = /[?&]now=/.test(window.location.search) ? undefined : {
  get: () => JSON.parse(shelf().getItem(JOY_KEY) ?? 'null'),
  set: (/** @type {{ date: string, done: string[] }} */ v) => shelf().setItem(JOY_KEY, JSON.stringify(v)),
};

export const joy = createDirector({
  now: () => Date.now(),
  still: isLowPower,
  places: {
    count: () => true, // the number has its chip to itself
    sides: () => true, // and the welcome's two sides are empty
  },
  store,
  calm: () => FLAGS.configure || calm.size > 0,
});

/** Nothing plays while `on`: a flag and its pledge, a winner film, the last two minutes of a game. */
export function useQuiet(on) {
  useEffect(() => {
    if (!on) return undefined;
    const why = {};
    calm.add(why);
    joy.tick(); // what is playing now stops now
    return () => { calm.delete(why); };
  }, [on]);
}
