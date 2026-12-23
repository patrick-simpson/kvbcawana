import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { lobbyJoy, tellJoy } from '../lib/lobbyJoy.js';
import { PAINT_EXTRA_MS } from '../lib/lobbyMotion.js';
import { ZeroAnimationContext } from '../lib/motion.jsx';
import ManualSlideshow from './ManualSlideshow.jsx';

// Move 8 of the joyful moves (docs/rules/joy.md): one change in each trip
// through the deck is a drop of paint. How the paint runs is paint.test.js's;
// here: which change it is, that no words lose time, and that nothing of it
// stays. jsdom lays nothing out, so the sizes are made up below, and
// element.animate() only takes note (never on Element itself: framer-motion
// would find it there and use it too).

vi.hoisted(() => { globalThis.requestAnimationFrame = (step) => setTimeout(() => step(performance.now()), 16); });

const ROOM = { still: false, calm: false, nameUp: false, fieldBusy: false };
const slide = (id, theme, extra = {}) => ({ id, eyebrow: 'Tonight', text: `Slide ${id}`, theme, durationSec: 5, ...extra });
const DECK = [slide('one', 'sky'), slide('two', 'sky'), slide('three', 'sky'), slide('four', 'sunset'), slide('five', 'meadow')];
const PROTOS = [HTMLSpanElement, HTMLDivElement, HTMLParagraphElement, SVGElement].map((c) => c.prototype);
let played;
let clock = Date.parse('2027-01-06T18:30:00-05:00');

beforeEach(() => {
  clock += 3600_000;
  vi.useFakeTimers({ now: clock });
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })));
  played = [];
  const define = (name, value) => Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => value });
  define('offsetWidth', 1920);
  define('offsetHeight', 1080);
  Range.prototype.getBoundingClientRect = () => ({ left: 400, top: 300, width: 600, height: 150 });
  for (const proto of PROTOS) {
    proto.animate = function animate(frames, options) {
      const a = { el: this, frames, options, cancelled: false, cancel() { a.cancelled = true; }, pause() {} };
      played.push(a);
      return a;
    };
  }
  tellJoy(ROOM);
});
afterEach(() => {
  cleanup();
  tellJoy(null);
  vi.advanceTimersByTime(200); // framer-motion's last frame: lost with the clock, it would never ask for another
  for (const name of ['offsetWidth', 'offsetHeight']) delete HTMLElement.prototype[name];
  delete Range.prototype.getBoundingClientRect;
  for (const proto of PROTOS) delete proto.animate;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
/** Half a second at a time: the next slide's own timer is set only once React has drawn it. */
const pass = async (ms) => { for (let left = ms; left > 0; left -= 500) await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(left, 500)); }); };
const layer = () => document.querySelector('.lobby-paint');
const drip = () => document.querySelector('.lobby-drip');
/** The words on the page, the copy under the paint left out. */
const up = () => [...document.querySelectorAll('.manual-slide-text')].filter((el) => !el.closest('.lobby-paint')).map((el) => el.textContent);
const show = (props = {}) => render(<ManualSlideshow slides={DECK} slideshowDelaySec={5} {...props} />);

describe('the drop of paint in the lobby deck', () => {
  it('not for the first three slides of a trip: the fourth comes with it, finished, over the third\'s words', async () => {
    show();
    await pass(10000);
    expect(up()).toContain('Slide three');
    expect(played).toEqual([]);
    await pass(5000);
    expect(lobbyJoy.playing).toBe('paint');
    expect(up()).toContain('Slide four');
    expect(layer().querySelector('.lobby-copy').textContent).toContain('Slide three');
    expect(layer().querySelector('.manual-slide-copy').getAttribute('aria-hidden')).toBe('true');
    expect(drip().children).toHaveLength(2); // the drop, and the drop as it lands
    // Under the paint the words stand where they belong, and only this move hides them.
    for (const el of document.querySelectorAll('.lobby-copy:not(.lobby-paint *) .lobby-word')) if (el.closest('.lobby-copy').textContent.includes('four')) expect(el.style.opacity).not.toBe('0');
    for (const a of played) for (const f of a.frames) expect(Object.keys(f).filter((k) => !['transform', 'opacity', 'offset', 'easing'].includes(k))).toEqual([]);
  });

  it('is still well before the slide\'s own time, which starts a second later, and leaves nothing', async () => {
    show();
    await pass(15000);
    expect(layer().childElementCount).toBeGreaterThan(5);
    await pass(3400);
    expect(lobbyJoy.playing).toBeNull();
    expect(layer().childElementCount + drip().childElementCount).toBe(0);
    expect(played.every((a) => a.cancelled)).toBe(true);
    const count = played.length;
    await pass(5000 + PAINT_EXTRA_MS - 3400 - 20);
    expect(up().at(-1)).toBe('Slide four');
    await pass(40);
    expect(up().at(-1)).toBe('Slide five'); // sunset to meadow, but once in a trip is all
    expect(played).toHaveLength(count);
  });

  it('comes back on the next trip, at the same place', async () => {
    show();
    await pass(15000 + 6000 + 5000);
    expect(up()).toContain('Slide one');
    played.length = 0;
    await pass(14980);
    expect(played).toEqual([]);
    await pass(40);
    expect(lobbyJoy.playing).toBe('paint');
  });

  it('App hears of the new slide only when the paint has covered the old one', async () => {
    const onSlide = vi.fn();
    show({ onSlide });
    await pass(15000);
    const before = onSlide.mock.calls.length;
    await pass(1900);
    expect(onSlide).toHaveBeenCalledTimes(before);
    await pass(300);
    expect(onSlide).toHaveBeenCalledTimes(before + 1);
    expect(onSlide.mock.lastCall[0]).toMatchObject({ special: false, copy: true });
  });

  it('the change is the one it always was when the screen is not free, and the paint waits for the next that fits', async () => {
    for (const room of [{ calm: true }, { fieldBusy: true }, { still: true }]) {
      tellJoy({ ...ROOM, ...room });
      const { unmount } = show();
      await pass(15000);
      expect(up()).toContain('Slide four');
      expect(played).toEqual([]);
      unmount();
    }
    tellJoy({ ...ROOM, calm: true });
    show();
    await pass(15000);
    act(() => tellJoy(ROOM));
    await pass(5000);
    expect(up()).toContain('Slide five');
    expect(lobbyJoy.playing).toBe('paint');
  });

  it('never with motion off, on a small still preview, or with the computer\'s own reduced motion', async () => {
    const calm = render(<ZeroAnimationContext.Provider value><ManualSlideshow slides={DECK} slideshowDelaySec={5} /></ZeroAnimationContext.Provider>);
    await pass(27000);
    expect(layer()).toBeNull();
    calm.unmount();
    const still = show({ still: true });
    await pass(27000);
    still.unmount();
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })));
    show();
    await pass(27000);
    expect(played).toEqual([]);
  });

  it('never into or out of a slide that holds check-ins, and never into one too short for it', async () => {
    for (const four of [{ holdCheckIns: true }, { durationSec: 3 }]) {
      const deck = [...DECK.slice(0, 3), slide('four', 'sunset', four), slide('five', 'sunset')];
      const { unmount } = show({ slides: deck });
      await pass(22000); // past the fourth and the fifth, not on to the next trip
      expect(played).toEqual([]);
      unmount();
    }
  });

  it('a name in the middle: the new slide is there at once, and in 280 ms nothing of the paint is left', async () => {
    const onSlide = vi.fn();
    show({ onSlide });
    await pass(16400);
    onSlide.mockClear();
    act(() => tellJoy({ ...ROOM, fieldBusy: true, nameUp: true }));
    expect(lobbyJoy.playing).toBeNull();
    const words = played.filter((a) => a.el.matches('.lobby-word') && !a.el.closest('.lobby-paint') && a.el.closest('.lobby-copy').textContent.includes('four'));
    expect(words.length).toBeGreaterThan(0);
    await pass(300);
    expect(played.every((a) => a.cancelled)).toBe(true);
    expect(layer().childElementCount + drip().childElementCount).toBe(0);
    expect(onSlide).toHaveBeenCalled();
    expect(up().at(-1)).toBe('Slide four');
  });

  it('the slideshow taken away in the middle ends it', async () => {
    const { unmount } = show();
    await pass(16000);
    unmount();
    expect(lobbyJoy.playing).toBeNull();
    expect(played.every((a) => a.cancelled)).toBe(true);
  });

  it('a drawing that breaks never stops the deck', async () => {
    Range.prototype.getBoundingClientRect = () => { throw new Error('no'); };
    show();
    await pass(15000);
    expect(up()).toContain('Slide four');
    await pass(6100);
    expect(up().at(-1)).toBe('Slide five');
    expect(layer().childElementCount + drip().childElementCount).toBe(0);
  });

  it('two hundred trips leave nothing behind', async () => {
    const { container } = show();
    await pass(26000 + 14000); // the third slide of the second trip, at rest
    const before = container.querySelectorAll('*').length;
    const timers = vi.getTimerCount();
    played.length = 0;
    for (let i = 0; i < 200; i += 1) await pass(26000);
    expect(up()).toEqual(['Slide three']);
    expect(played.length).toBeGreaterThan(200 * 20);
    expect(played.filter((a) => !a.cancelled)).toEqual([]);
    expect(layer().childElementCount + drip().childElementCount).toBe(0);
    expect(container.querySelectorAll('*').length).toBe(before);
    expect(vi.getTimerCount()).toBeLessThanOrEqual(timers + 1);
  }, 120_000);
});
