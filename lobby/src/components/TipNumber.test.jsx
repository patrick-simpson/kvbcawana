import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { TIME } from '../../../shared/joy.js';
import { lobbyJoy, tellJoy, tonight } from '../lib/lobbyJoy.js';
import CornerChip, { TIP_AT_MS } from './CornerChip.jsx';

// Move 2 of the joyful moves (docs/rules/joy.md): tonight's number turns over
// to the new count once its chip has landed. jsdom draws nothing, so the two
// things the turn asks a browser for are stood in for: where each character is
// (getExtentOfChar), and element.animate(), which only takes note here (on spans
// and SVG alone: framer-motion would find it on every element and use it too).

const ROOM = { still: false, calm: false, nameUp: false, fieldBusy: false };
const tally = (n, extra = {}) => ({
  id: 'tally', label: 'Tonight', value: String(n), spoken: `${n} checked in tonight`, corner: 'top', note: null, correction: null, ...extra,
});
const weather = { id: 'weather', label: 'Overcast', value: '58°', spoken: '58 degrees, Overcast', corner: 'top' };

/** Every animation begun, and whether it was taken away again. */
let played;
/** Each test an hour after the one before: the director is one for the whole page, and remembers when a number last turned. */
let clock = Date.parse('2027-01-06T17:30:00-05:00');
beforeEach(() => {
  clock += 3600_000;
  vi.useFakeTimers({ now: clock });
  played = [];
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })));
  SVGElement.prototype.getExtentOfChar = function extent(i) { return { x: 1 + i * 0.6, y: 1.1, width: 0.6, height: 1.4 }; };
  for (const proto of [HTMLSpanElement.prototype, SVGElement.prototype]) {
    proto.animate = function animate(frames, options) {
      const a = { el: this, frames, options, cancelled: false, cancel() { a.cancelled = true; } };
      played.push(a);
      return a;
    };
  }
  tonight.forget();
  tellJoy(ROOM);
});
afterEach(() => {
  cleanup();
  tellJoy(null);
  delete SVGElement.prototype.getExtentOfChar;
  delete HTMLSpanElement.prototype.animate;
  delete SVGElement.prototype.animate;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const shown = (c) => [...c.querySelectorAll('.corner-chip--tally .step-chip')].at(-1)?.getAttribute('aria-label');
const copy = (c) => c.querySelector('.tip-number');
const pass = (ms) => act(() => { vi.advanceTimersByTime(ms); });
/** The chips are keyed on the slide load: a new `loads` is a new slide. */
function screen(first) {
  let loads = 1;
  const ui = (item) => <CornerChip item={item} corner="top" loads={loads} />;
  const r = render(ui(first));
  return { ...r, slide: (item) => { loads += 1; r.rerender(ui(item)); }, same: (item) => r.rerender(ui(item)) };
}

describe('TONIGHT turns over', () => {
  it('lands with the number the room saw last, then turns to the new one', () => {
    const { container, slide } = screen(tally(28));
    expect(shown(container)).toBe('TONIGHT 28');   // the first number of the night is just there
    pass(3000);
    expect(played).toEqual([]);

    slide(tally(29));
    expect(shown(container)).toBe('TONIGHT 28');
    pass(TIP_AT_MS - 1);
    expect(copy(container)).toBeNull();
    pass(1);
    // The real number changes at once; the turning copy stands over it.
    expect(shown(container)).toBe('TONIGHT 29');
    expect(copy(container).getAttribute('aria-hidden')).toBe('true');
    // One digit changed, so one digit turns (its two faces); the other only stands there.
    expect(copy(container).children).toHaveLength(3);
    expect(copy(container).textContent).toBe('892'); // units first
    pass(TIME.tip + 1);
    expect(copy(container)).toBeNull();
    expect(played.length).toBeGreaterThan(4);
    expect(played.every((a) => a.cancelled)).toBe(true);
    expect(shown(container)).toBe('TONIGHT 29');
  });

  it('moves transform and opacity only, and every move ends at rest', () => {
    const { slide } = screen(tally(28));
    slide(tally(30));
    pass(TIP_AT_MS);
    for (const { frames } of played) {
      for (const f of frames) expect(Object.keys(f).filter((k) => !['offset', 'transform', 'opacity', 'easing'].includes(k))).toEqual([]);
    }
    const plate = played.find((a) => a.el.classList.contains('step-chip'));
    expect(plate.frames.at(-1).transform).toBe('translate(0px, 0px) rotate(0deg) scale(1, 1)');
  });

  it('several children at once are one turn, straight to the newest number', () => {
    const { container, slide } = screen(tally(7));
    slide(tally(12));
    pass(TIP_AT_MS);
    expect(shown(container)).toBe('TONIGHT 12');
    // Units: the 7 and the 2. Tens: nothing, then the 1.
    expect(copy(container).textContent).toBe('721'); // units first
  });

  it('every tenth child turns twice', () => {
    const { container, slide } = screen(tally(29));
    slide(tally(30));
    pass(TIP_AT_MS);
    pass(TIME.tenth + TIME.tip - 50);
    expect(copy(container)).not.toBeNull();
    pass(100);
    expect(copy(container)).toBeNull();
  });

  it('a lower number, the same number and a number that comes with a note just stand there', () => {
    const { container, slide } = screen(tally(30));
    for (const next of [tally(28), tally(28), tally(35, { note: 'synced with the check-in desk', correction: { from: 28, to: 35 } })]) {
      slide(next);
      expect(shown(container)).toBe(`TONIGHT ${next.value}`);
      pass(4000);
    }
    expect(played).toEqual([]);
    // ...and the next child turns it from there.
    slide(tally(36));
    expect(shown(container)).toBe('TONIGHT 35');
    pass(TIP_AT_MS);
    expect(shown(container)).toBe('TONIGHT 36');
    expect(played.length).toBeGreaterThan(0);
  });

  it('the pickup count never turns, nor the weather', () => {
    const { container, slide } = screen(tally(20));
    const pickup = (n) => tally(n, { label: 'Pickup', note: 'not checked out yet' });
    slide(pickup(12));
    slide(pickup(14));
    slide(weather);
    pass(5000);
    expect(played).toEqual([]);
    expect(container.querySelector('.corner-chip--weather')).not.toBeNull();
  });

  it('in a calm moment, or with motion off, the new number is there from the start', () => {
    const { container, slide } = screen(tally(20));
    tellJoy({ ...ROOM, calm: true });
    slide(tally(21));
    expect(shown(container)).toBe('TONIGHT 21');
    tellJoy({ ...ROOM, still: true });
    slide(tally(22));
    expect(shown(container)).toBe('TONIGHT 22');
    tellJoy(ROOM);
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
    slide(tally(23));
    expect(shown(container)).toBe('TONIGHT 23');
    pass(5000);
    expect(played).toEqual([]);
  });

  it('a serious notice in the middle of a turn: the copy is gone and the right number stands', () => {
    const { container, slide } = screen(tally(20));
    slide(tally(21));
    pass(TIP_AT_MS + 200);
    expect(copy(container)).not.toBeNull();
    act(() => tellJoy({ ...ROOM, calm: true }));
    expect(copy(container)).toBeNull();
    expect(shown(container)).toBe('TONIGHT 21');
    expect(played.every((a) => a.cancelled)).toBe(true);
  });

  it('waits for whatever is playing, then turns once', () => {
    const { container, slide } = screen(tally(20));
    slide(tally(21));
    lobbyJoy.offer({ id: 'somebody else', place: 'tonight', ms: 3000 });
    pass(TIP_AT_MS);
    expect(shown(container)).toBe('TONIGHT 20');
    pass(3000 - TIP_AT_MS + 99);
    expect(copy(container)).toBeNull();
    pass(20);
    expect(copy(container)).not.toBeNull();
    expect(shown(container)).toBe('TONIGHT 21');
  });

  it('a browser that cannot do it shows the right number and nothing is left over', () => {
    const { container, slide } = screen(tally(20));
    HTMLSpanElement.prototype.animate = () => { throw new TypeError('no'); };
    slide(tally(21));
    pass(TIP_AT_MS);
    expect(shown(container)).toBe('TONIGHT 21');
    expect(copy(container)).toBeNull();
  });

  it('two hundred turns leave nothing behind', () => {
    const { container, slide } = screen(tally(1));
    pass(5000);
    const before = document.querySelectorAll('.tip-number, .tip-number *').length;
    for (let n = 2; n <= 201; n += 1) {
      slide(tally(n));
      pass(TIP_AT_MS + TIME.tenth + TIME.tip + 100);
    }
    expect(shown(container)).toBe('TONIGHT 201');
    expect(document.querySelectorAll('.tip-number, .tip-number *')).toHaveLength(before);
    expect(played.length).toBeGreaterThan(200 * 4);
    expect(played.filter((a) => !a.cancelled)).toEqual([]);
    expect(lobbyJoy.playing).toBeNull();
  }, 60_000); // a count, not a race: 200 chips take a while to mount in jsdom

  it('a chip that leaves takes its turn with it', () => {
    const { container, slide, unmount } = screen(tally(20));
    slide(tally(21));
    pass(TIP_AT_MS + 100);
    expect(lobbyJoy.playing).toBe('tonight');
    unmount();
    expect(lobbyJoy.playing).toBeNull();
    expect(container.querySelector('.tip-number')).toBeNull();
  });
});
