import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { TipNumber } from './TipNumber.jsx';
import { joy, useQuiet } from '../hooks/useJoy.js';
import { setLowPowerPreference } from '../hooks/useLowPower.js';

// Move 2 of the joyful moves on the projector (docs/rules/joy.md): CHECKED IN
// tips over like a wooden block when a child walks in. When it turns and when it
// just changes is shared/joy.js createCount's and has its tests there; here:
// that the wall draws it, and that nothing is left of it afterwards.

/** The animations still on the page (jsdom has none of its own). */
const running = new Set();
const svg = window.SVGElement.prototype;
// One director for the page: every test is another evening, or the last one's turn would still hold up its number.
let evening = Date.parse('2027-01-06T18:10:00');

beforeEach(() => {
  vi.useFakeTimers({ now: (evening += 86_400_000) });
  running.clear();
  Element.prototype.animate = function animate(keyframes, options) {
    const it = { el: this, keyframes, options, cancel: () => running.delete(it) };
    running.add(it);
    return /** @type {any} */ (it);
  };
  svg.getScreenCTM = () => ({ a: 40, d: 40, e: 0, f: 0 });
  svg.getExtentOfChar = (i) => ({ x: 3 + i * 0.7, y: 1, width: 0.7, height: 1.4 });
});
afterEach(() => {
  cleanup();
  vi.advanceTimersByTime(5000);
  setLowPowerPreference(false);
  vi.useRealTimers();
  delete Element.prototype.animate;
  delete svg.getScreenCTM;
  delete svg.getExtentOfChar;
});

const chip = (value) => <TipNumber id="count-tnt" label="Checked in" value={value} plate="#2F8A4E" />;
const wait = (ms) => act(() => { vi.advanceTimersByTime(ms); });
const copy = (c) => c.querySelector('[data-tip]');
const reads = (c) => c.querySelector('.pj-chip').getAttribute('aria-label');

describe('the number tips over', () => {
  it('the first number is just there; the next child turns it, and the copy goes after 850', () => {
    const { container, rerender } = render(chip(12));
    expect(reads(container)).toBe('CHECKED IN 12');
    expect(copy(container)).toBeNull();

    rerender(chip(13));
    // The chip says the new number at once; the copy that turns is not for a screen reader.
    expect(reads(container)).toBe('CHECKED IN 13');
    expect(copy(container).dataset.tip).toBe('12-13');
    expect(copy(container).getAttribute('aria-hidden')).toBe('true');
    expect([...copy(container).textContent].sort().join('')).toBe('123'); // the 1 stays, the 2 turns to a 3
    // Only transform and opacity move, and the chip itself is what springs.
    for (const { keyframes } of running) for (const k of keyframes) expect(Object.keys(k).filter((p) => !['offset', 'transform', 'opacity'].includes(p))).toEqual([]);
    expect([...running].some((a) => a.el.classList.contains('pj-chip'))).toBe(true);

    wait(840);
    expect(copy(container)).not.toBeNull();
    wait(20);
    expect(copy(container)).toBeNull();
    expect(running.size).toBe(0);
    // At rest it is the plain chip, to the last attribute.
    expect(container.innerHTML).toBe(render(chip(13)).container.innerHTML);
  });

  it('three children at once are one turn, straight to the newest number', () => {
    const { container, rerender } = render(chip(4));
    rerender(chip(5));
    wait(300);
    rerender(chip(6));
    rerender(chip(7));
    expect(copy(container).dataset.tip).toBe('4-5');
    expect(reads(container)).toBe('CHECKED IN 5');
    wait(1650); // one screen never starts two turns within two seconds
    expect(copy(container)).toBeNull();
    wait(100);
    expect(copy(container).dataset.tip).toBe('5-7');
    expect(reads(container)).toBe('CHECKED IN 7');
  });

  it('every tenth child turns it twice: 1800', () => {
    const { container, rerender } = render(chip(9));
    rerender(chip(10));
    // Three sides for the 9 that becomes a 0, two for the new 1: nothing stood in its place, not even an empty block.
    expect([...copy(container).children].map((el) => el.textContent)).toEqual(['9', '0', '0', '1', '1']);
    wait(1780);
    expect(copy(container)).not.toBeNull();
    wait(40);
    expect(copy(container)).toBeNull();
    expect(reads(container)).toBe('CHECKED IN 10');
  });

  it('a check-in that was undone just changes the number', () => {
    const { container, rerender } = render(chip(13));
    rerender(chip(12));
    expect(reads(container)).toBe('CHECKED IN 12');
    expect(copy(container)).toBeNull();
    expect(running.size).toBe(0);
  });

  it('just changes on the low-power switch', () => {
    setLowPowerPreference(true);
    const { container, rerender } = render(chip(12));
    rerender(chip(13));
    expect(reads(container)).toBe('CHECKED IN 13');
    expect(copy(container)).toBeNull();
    expect(running.size).toBe(0);
  });

  it('keeps still in a calm moment, and stops at once when one begins', () => {
    const Wall = ({ quiet, value }) => { useQuiet(quiet); return chip(value); };
    const { container, rerender } = render(<Wall quiet value={12} />);
    rerender(<Wall quiet value={13} />);
    expect(reads(container)).toBe('CHECKED IN 13');
    expect(copy(container)).toBeNull();
    rerender(<Wall quiet={false} value={13} />);
    rerender(<Wall quiet={false} value={14} />);
    expect(copy(container)).not.toBeNull();
    rerender(<Wall quiet value={14} />);
    expect(copy(container)).toBeNull();
    expect(running.size).toBe(0);
    expect(reads(container)).toBe('CHECKED IN 14');
  });

  it('a screen that cannot measure its digits still shows the right number', () => {
    delete svg.getExtentOfChar;
    const { container, rerender } = render(chip(12));
    rerender(chip(13));
    expect(reads(container)).toBe('CHECKED IN 13');
    expect(copy(container)).toBeNull();
    expect(joy.playing).toBeNull();
  });

  it('two hundred turns leave nothing behind', () => {
    const { container, rerender } = render(chip(1));
    const elements = container.querySelectorAll('*').length;
    const timers = vi.getTimerCount();
    for (let n = 2; n <= 201; n += 1) {
      rerender(chip(n));
      expect(copy(container).dataset.tip).toBe(`${n - 1}-${n}`);
      wait(2100);
    }
    expect(container.querySelectorAll('*').length).toBe(elements);
    expect(vi.getTimerCount()).toBe(timers);
    expect(running.size).toBe(0);
    expect(joy.playing).toBeNull();
  });

  it('a chip that leaves the wall in the middle takes its turn with it', () => {
    const { container, rerender, unmount } = render(chip(12));
    rerender(chip(13));
    expect(copy(container)).not.toBeNull();
    unmount();
    expect(running.size).toBe(0);
    expect(joy.playing).toBeNull();
  });
});
