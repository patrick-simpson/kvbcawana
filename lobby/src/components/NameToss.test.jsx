import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { lobbyJoy, tellJoy } from '../lib/lobbyJoy.js';
import { BackwardsContext } from '../hooks/useBackwards.js';
import { ZeroAnimationContext } from '../lib/motion.jsx';
import CheckInMoment from './CheckInMoment.jsx';

// Move 1 of the joyful moves (docs/rules/joy.md): the club's wave tosses the
// name up and catches it. The way each piece goes is tossPlan()'s
// (checkInMoment.test.js); here: when it plays, for whom, and that nothing of
// it stays. jsdom lays nothing out, so where things stand is made up below, and
// element.animate() only takes note (on divs and spans, not on Element: framer-
// motion would find it there and use it too).

// framer-motion keeps the requestAnimationFrame it finds when it is loaded:
// one on the test's own clock, so that what leaves really leaves.
vi.hoisted(() => { globalThis.requestAnimationFrame = (step) => setTimeout(() => step(performance.now()), 16); });

vi.mock('../lib/confetti.js', () => ({ fireStandard: vi.fn(), fireBirthday: vi.fn(), fireFirstTimer: vi.fn(), fireBook: vi.fn(), fireCoins: vi.fn() }));
vi.mock('../lib/audio.js', () => ({ playChime: vi.fn(), playBirthdayChime: vi.fn(), playFirstTimerChime: vi.fn(), playCoinClink: vi.fn() }));

const ROOM = { still: false, calm: false, nameUp: true, fieldBusy: true };
const U = 19.2;
let played;
let clock = Date.parse('2027-01-06T17:30:00-05:00');
let nextId = 1;
const kid = (extra = {}) => ({
  id: nextId++, firstName: 'Jonah', club: 'T&T', isBirthday: false, isFirstTimer: false, welcomeBack: false, milestone: null, presentation: 'live', ...extra,
});
/** Where a class stands in the moment, u: x, y from its top, w, h. */
const spots = [['checkin__toss', [0, 0, 8, 10.07]], ['checkin__shares', [12, 10, 14, 4]], ['checkin__streak', [28, 10, 22, 4]], ['checkin', [0, 0, 100, 29.25]]];
const layout = (el) => (el.closest('.checkin__kicker') ? [0, 0, 9.6, 2.5] : spots.find(([c]) => el.classList.contains(c))?.[1] ?? [0, 0, 10, 10]);

beforeEach(() => {
  clock += 3600_000;
  vi.useFakeTimers({ now: clock });
  vi.stubGlobal('innerWidth', 1920);
  vi.stubGlobal('innerHeight', 1080);
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })));
  played = [];
  const sizes = document.createElement('style'); // app.css's, in px (it is not loaded here)
  sizes.textContent = '.checkin__name { font-size: 211px !important } .checkin__kicker { font-size: 48px }';
  document.head.replaceChildren(sizes);
  const define = (name, get) => Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get });
  define('offsetWidth', function w() { return layout(this)[2] * U; });
  define('offsetHeight', function h() { return layout(this)[3] * U; });
  define('offsetLeft', function x() {
    if (this.classList.contains('checkin__toss') && this.closest('.checkin__name')) return (24.6 + 8 * [...document.querySelectorAll('.checkin__name .checkin__toss')].indexOf(this)) * U;
    return layout(this)[0] * U;
  });
  define('offsetTop', function y() { return (this.closest('.checkin__name') ? 16.08 : 12.7) * U; });
  define('offsetParent', function p() { return this.closest('.checkin') === this ? null : this.closest('.checkin'); });
  for (const proto of [HTMLSpanElement.prototype, HTMLDivElement.prototype]) {
    proto.animate = function animate(frames, options) {
      const a = { el: this, frames, options, cancelled: false, cancel() { a.cancelled = true; } };
      played.push(a);
      return a;
    };
  }
  tellJoy(ROOM);
});
afterEach(() => {
  cleanup();
  tellJoy(null);
  for (const name of ['offsetWidth', 'offsetHeight', 'offsetLeft', 'offsetTop', 'offsetParent']) delete HTMLElement.prototype[name];
  for (const proto of [HTMLSpanElement.prototype, HTMLDivElement.prototype]) delete proto.animate;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const pass = (ms) => act(() => { vi.advanceTimersByTime(ms); });
/** The same with every promise kept on the way: framer-motion's exits need that. */
const passAll = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
/** The letters thrown so far, in the order they were handed over, as [letter, when it leaves]. */
const thrown = () => played.filter((a) => a.el.classList.contains('checkin__toss') && a.el.closest('.checkin__name')).map((a) => [a.el.textContent, a.options.delay]);

describe('the name gets tossed and caught', () => {
  it('2200 ms after the child came on: every letter, WELCOME, both waves, the doodles, and three drops', () => {
    const { container } = render(<CheckInMoment event={kid()} />);
    expect(lobbyJoy.playing).toBe('name'); // theirs from the first second
    pass(2190);
    expect(played).toEqual([]);
    pass(20);
    expect(thrown()).toEqual([['J', 0], ['O', 45], ['N', 90], ['A', 135], ['H', 180]]);
    const moved = played.map((a) => a.el.className).filter((c) => c !== 'checkin__toss');
    expect(moved.sort()).toEqual(['checkin__drop', 'checkin__drop', 'checkin__drop', 'checkin__heave', 'checkin__heave', 'checkin__ride']);
    expect(played.some((a) => a.el.textContent === 'Welcome')).toBe(true);
    expect(container.querySelectorAll('.checkin__drop')).toHaveLength(3);
    // Only transform moves, never the measured slot, a cell or an element that has an entrance of its own.
    for (const a of played) {
      expect(a.frames.every((f) => Object.keys(f).every((k) => k === 'offset' || k === 'transform'))).toBe(true);
      expect(a.el.getAttribute('style') ?? '').not.toMatch(/transform/);
    }
  });

  it('never moves a club\'s mark: Cubbie and Sparky are in theirs, badges or not', () => {
    for (const club of ['Puggles', 'Cubbies', 'Sparks', 'T&T', 'Trek', 'Journey', 'Nobody knows']) {
      for (const extra of [{}, { sharesGained: 3, streak: 10 }]) {
        played.length = 0;
        const { container, unmount } = render(<CheckInMoment event={kid({ club, ...extra })} />);
        pass(2210);
        const mark = container.querySelector('.checkin__mark');
        expect(mark).toBeTruthy();
        expect(thrown()).toHaveLength(5);
        expect(played.filter((a) => a.el.contains(mark) || mark.contains(a.el))).toEqual([]);
        pass(4000);
        unmount();
      }
    }
  });

  it('leaves the moment exactly as it stood, and is over before the child\'s time is', () => {
    const { container } = render(<CheckInMoment event={kid()} holdMs={6000} />);
    pass(2100);
    const before = container.innerHTML;
    pass(100 + 2500);
    expect(played.length).toBeGreaterThan(10);
    expect(played.every((a) => a.cancelled)).toBe(true);
    expect(container.innerHTML).toBe(before);
    expect(lobbyJoy.playing).toBeNull();
  });

  it('a child who flips in is tossed 3000 ms after that', () => {
    const { rerender } = render(<CheckInMoment event={kid()} step={0} />);
    pass(6000);
    played.length = 0;
    rerender(<CheckInMoment event={kid({ firstName: 'Mia' })} step={1} />);
    pass(2980);
    expect(played).toEqual([]);
    pass(40);
    expect(thrown().map(([ch]) => ch).join('')).toContain('MIA');
  });

  it('after six o\'clock too, when there is no confetti', () => {
    render(<CheckInMoment event={kid({ presentation: 'late' })} holdMs={6000} />);
    pass(2210);
    expect(thrown()).toHaveLength(5);
  });

  it('not when their time is too short for it, and not for a recap', () => {
    for (const [event, holdMs] of [[kid(), 4000], [kid({ presentation: 'replay' }), 6000]]) {
      const { unmount } = render(<CheckInMoment event={event} holdMs={holdMs} />);
      pass(4000);
      expect(played).toEqual([]);
      expect(lobbyJoy.playing).toBeNull();
      unmount();
    }
  });

  it('nothing moves with motion off, with the computer\'s own reduced motion, or in a calm moment', () => {
    tellJoy({ ...ROOM, still: true });
    const one = render(<CheckInMoment event={kid()} />);
    pass(5000);
    one.unmount();
    tellJoy(ROOM);
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })));
    const two = render(<CheckInMoment event={kid()} />);
    pass(5000);
    two.unmount();
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })));
    tellJoy({ ...ROOM, calm: true });
    render(<CheckInMoment event={kid()} />);
    pass(5000);
    expect(played).toEqual([]);
  });

  it('a serious notice in the middle: the letters come down where they are in 280 ms, and it is over', () => {
    const { container } = render(<CheckInMoment event={kid()} />);
    pass(2600);
    const flying = played.length;
    act(() => tellJoy({ ...ROOM, calm: true }));
    expect(played.slice(0, flying).filter((a) => !a.el.classList.contains('checkin__drop')).every((a) => a.cancelled)).toBe(true);
    pass(300);
    expect(played.every((a) => a.cancelled)).toBe(true);
    expect(container.querySelector('.checkin__drop')).toBeNull();
    expect(lobbyJoy.playing).toBeNull();
  });

  it('a name that comes on ends whatever was playing', () => {
    let why = null;
    tellJoy({ ...ROOM });
    lobbyJoy.offer({ id: 'something idle', place: 'name', kind: 'idle', ms: 5000, end: (w) => { why = w; } });
    expect(lobbyJoy.playing).toBe('something idle');
    render(<CheckInMoment event={kid()} />);
    expect(why).toBe('arrival');
    expect(lobbyJoy.playing).toBe('name');
  });

  it('Backwards Night: the last letter goes first', () => {
    render(<BackwardsContext.Provider value><CheckInMoment event={kid()} /></BackwardsContext.Provider>);
    pass(2210);
    expect(thrown()).toEqual([['H', 180], ['A', 135], ['N', 90], ['O', 45], ['J', 0]]);
  });

  it('a long name goes up in whole words, two at most', () => {
    render(<CheckInMoment event={kid({ firstName: 'Mary Elizabeth Anne' })} />);
    pass(2210);
    expect(thrown().map(([word]) => word)).toEqual(['MARY', 'ELIZABETH']);
  });

  it('two hundred names leave nothing behind, and no name is written anywhere', async () => {
    const say = ['log', 'info', 'warn', 'error', 'debug'].map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    // The entrances and exits are instant here, so that a flip's old name really leaves; the toss is the director's to say.
    const moment = (step) => <ZeroAnimationContext.Provider value><CheckInMoment event={kid({ firstName: 'Ruthie' })} step={step} /></ZeroAnimationContext.Provider>;
    const { container, rerender } = render(moment(0));
    await passAll(6000);
    const before = container.querySelectorAll('*').length;
    const timers = vi.getTimerCount();
    for (let i = 1; i <= 200; i += 1) {
      rerender(moment(i));
      await passAll(6000);
    }
    expect(played.filter((a) => a.el.className === 'checkin__drop')).toHaveLength(201 * 3);
    expect(played.filter((a) => !a.cancelled)).toEqual([]);
    expect(container.querySelectorAll('.checkin__drop')).toHaveLength(0);
    expect(container.querySelectorAll('*').length).toBeLessThanOrEqual(before);
    expect(vi.getTimerCount()).toBeLessThanOrEqual(timers + 1);
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }, window.location.href]).toLowerCase()).not.toContain('ruthie');
    for (const s of say) { expect(JSON.stringify(s.mock.calls).toLowerCase()).not.toContain('ruthie'); s.mockRestore(); }
  }, 60_000);
});
