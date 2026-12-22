import { createContext } from 'react';

// What the lobby knows right now, for art that shows it (the snow slide's
// phone: the weather on its lock screen, tonight's check-ins as its battery).
// Provided once in App; anything rendered outside it (the slide editor's
// thumbnails, a test) gets nulls and draws its own fallback.
export const LobbyLiveContext = createContext({
  /** @type {{ temp: number, code: number, isDay: boolean, units: string }|null} */
  weather: null,
  /** @type {number|null} tonight's check-ins */
  checkedIn: null,
  /** A child's name is on screen (the slideshow's clock is paused): the
   * Church events slider waits too, so no event slides by under a name. */
  nameUp: false,
});

/**
 * How a slide asks for the bottom-right clock's corner for a moment: call it
 * when the corner is needed, and the function it returns when it is not (an
 * effect's own cleanup, so a slide that ends, errors or is skipped always
 * gives the corner back). The time is otherwise ALWAYS up (owner 2026-12-02);
 * the one slide that asks is the Grand Prix, for its end card alone, whose
 * church logo stands in that corner. Outside App it does nothing.
 */
export const ClockCornerContext = createContext(
  /** @type {() => () => void} */ (() => () => {}),
);
