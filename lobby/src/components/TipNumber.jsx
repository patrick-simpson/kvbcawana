import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { tonight } from '../lib/lobbyJoy.js';
import { readDigits, turnNumber } from '../lib/tipNumber.js';
import StepChip from './brand/StepChip.jsx';

/**
 * TONIGHT on its stepped chip, the number that turns over (move 2 of the
 * joyful moves, owner 2026-12-23; docs/rules/joy.md). A new chip lands with
 * each slide. When more children have come in since the room last saw the
 * number, it lands with THAT number still on it and turns to the new one
 * `after` ms later, once it stands still. The first number, a lower one, a
 * calm moment, motion off: it lands with the new number and nothing turns.
 *
 * `plain` is for a number that comes with a note explaining it ("synced with
 * the check-in desk"): the note must stand under the number it is about.
 *
 * @param {{ label: string, value: string, size?: string, after: number, plain?: boolean }} props
 */
export default function TipNumber({ label, value, size, after, plain = false }) {
  const n = Number(value);
  const [shown, setShown] = useState(() => (plain ? n : tonight.landsOn(n)));
  const [turns] = useState(shown !== n);
  const root = useRef(/** @type {HTMLSpanElement | null} */ (null));

  useEffect(() => {
    const giveBack = tonight.carry({
      show: setShown,
      turn({ from, to, extraTurn, piece }) {
        const chip = /** @type {HTMLElement} */ (root.current);
        const was = readDigits(chip);
        // The real number changes first; the turning copy goes over it.
        flushSync(() => setShown(to));
        turnNumber({ chip, was, from, to, extraTurn, piece });
      },
    });
    if (!turns) {
      tonight.standsAt(n);
      return giveBack;
    }
    const timer = setTimeout(() => tonight.turnTo(n), after);
    return () => {
      clearTimeout(timer);
      giveBack();
    };
  }, [n, after, turns]);

  return <StepChip rootRef={root} label={label} value={String(shown)} size={size} />;
}
