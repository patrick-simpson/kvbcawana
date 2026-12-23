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

export const joy = createDirector({
  now: () => Date.now(),
  still: isLowPower,
  places: { count: () => true }, // the number has its chip to itself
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
