// @ts-check
// Which stopwatch or timer the wall shows (2026-12-22). A timer that has run out holds TIME! for a
// moment and then gives the wall back: it used to stay until somebody cleared it on the phone, so the
// next club's game began under a big red 0:00.0 where its own clock belongs. The board keeps the timer
// (the phone still shows it); only the wall lets go. Judged by the Worker's clock, so a screen that
// reloads never brings it back.
import { clockReading } from '../../../../shared/scoreboard.js';

/** How long TIME! 0:00.0 stays on the wall once a timer has run out. */
export const TIME_HOLD_MS = 10000;

/**
 * The board's clock as the wall shows it: a stopwatch, a paused clock and a running timer as they are;
 * null once a timer has been at zero for TIME_HOLD_MS. The app draws every second, so asking on each
 * draw is enough.
 * @template {NonNullable<Parameters<typeof clockReading>[0]>} T
 * @param {T | null | undefined} clock @param {number} serverNow
 * @returns {T | null}
 */
export function wallClock(clock, serverNow) {
  if (!clock) return null;
  if (clock.kind !== 'timer' || !clockReading(clock, serverNow)?.done) return clock;
  // A timer paused on its very end has no start to count from: it is over.
  if (clock.startedAt === null) return null;
  const endedAt = clock.startedAt + ((clock.durationMs ?? 0) - clock.elapsedMs);
  return serverNow - endedAt < TIME_HOLD_MS ? clock : null;
}
