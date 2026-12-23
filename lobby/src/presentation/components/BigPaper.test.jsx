import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { BackwardsContext } from '../../hooks/useBackwards.js';
import { JOY_KEY, joy, useQuiet } from '../hooks/useJoy.js';
import { setLowPowerPreference } from '../hooks/useLowPower.js';
import { BEATS, GrandWelcomeClassic, LEAD } from '../views/GrandWelcomeClassic.jsx';
import { BigPaper } from './BigPaper.jsx';

// Move 4 of the joyful moves (docs/rules/joy.md) on the real welcome: when the
// big paper comes, when it does not, and that nothing of it stays. Its numbers:
// lib/bigPaper.test.js.

/** The paper's animations still on the page (jsdom has none of its own; framer-motion's name a list for each value). */
const running = new Set();
// One director for the page: every test is another club night.
let six = Date.parse('2027-01-06T18:00:00');
const START = (LEAD + BEATS.paper) * 1000;
const REST = (LEAD + 10.45) * 1000; // the last sheet is off the wall at 10.4, and then it is cleared

beforeEach(() => {
  vi.useFakeTimers({ now: six });
  localStorage.clear();
  running.clear();
  Element.prototype.animate = function animate(keyframes, options) {
    const it = { el: this, keyframes, options, cancel: () => running.delete(it) };
    if (Array.isArray(keyframes)) running.add(it);
    return /** @type {any} */ (it);
  };
  vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function offsetParent() { return this.parentElement; });
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1920);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(1080);
});
afterEach(() => {
  cleanup();
  vi.advanceTimersByTime(1000);
  vi.restoreAllMocks();
  setLowPowerPreference(false);
  vi.useRealTimers();
  delete Element.prototype.animate;
  six += 7 * 86_400_000;
});

const css = <style>{'.pj-frame { width: 1920px } .pj-grand__mark { width: 200px }'}</style>;
const Welcome = ({ quiet = false, backwards = false }) => {
  useQuiet(quiet);
  return <BackwardsContext.Provider value={backwards}>{css}<GrandWelcomeClassic /></BackwardsContext.Provider>;
};
const wait = (ms) => act(() => { vi.advanceTimersByTime(ms); });
const paper = (c) => c.querySelector('[data-big-paper]');
const layer = (c) => c.querySelector('.pj-grand__paper');

describe('the big paper on the welcome', () => {
  it('comes as WELCOME sinks, under the words and the marks, and is all gone after 10.4 s', () => {
    const { container } = render(<Welcome />);
    expect(layer(container).nextElementSibling.className).toBe('pj-frame'); // behind everything that can be read
    wait(START - 20);
    expect(paper(container)).toBeNull();
    wait(30);
    expect(paper(container).children).toHaveLength(24);
    expect(paper(container).dataset.bigPaper).toBe('down');
    // Behind each club mark its own solid shape, over the paper and under the mark.
    expect(paper(container).nextElementSibling.querySelectorAll('path')).toHaveLength(6);
    // Every letter hops, and only transform moves.
    expect([...running].filter((a) => a.el.classList.contains('pj-grand__letter'))).toHaveLength(7);
    for (const { keyframes } of running) for (const k of keyframes) expect(Object.keys(k).filter((p) => p !== 'offset')).toEqual(['transform']);
    wait(REST - START);
    expect(layer(container).childNodes).toHaveLength(0);
    expect(running.size).toBe(0);
    expect(joy.playing).toBeNull();
  });

  it('comes once a night: a leader who steps back to the welcome sees it finished', () => {
    const first = render(<Welcome />);
    wait(REST);
    first.unmount();
    const { container } = render(<Welcome />);
    wait(START + 100);
    expect(paper(container)).toBeNull();
    expect(running.size).toBe(0);
    // All that is written down is the date and the piece's own name.
    expect(Object.keys(localStorage)).toEqual([JOY_KEY]);
    expect(JSON.parse(localStorage.getItem(JOY_KEY))).toEqual({ date: new Date().toLocaleDateString('sv'), done: ['big-paper'] });
  });

  it('trying the slides out in the afternoon does not cost the evening its paper', () => {
    vi.setSystemTime(six - 3 * 3_600_000);
    for (let i = 0; i < 2; i += 1) {
      const { container, unmount } = render(<Welcome />);
      wait(START + 100);
      expect(paper(container)).not.toBeNull();
      unmount();
    }
    expect(localStorage.getItem(JOY_KEY)).toBeNull();
    vi.setSystemTime(six);
    const { container } = render(<Welcome />);
    wait(START + 100);
    expect(paper(container)).not.toBeNull();
  });

  it('is not there at all on the low-power switch', () => {
    setLowPowerPreference(true);
    const { container } = render(<Welcome />);
    wait(REST);
    expect(layer(container)).toBeNull();
    expect(running.size).toBe(0);
  });

  it('leaves in 280 ms when a leader puts a flag up, and does not come back', () => {
    const { container, rerender } = render(<Welcome />);
    wait(START + 900);
    rerender(<Welcome quiet />);
    const fade = [...running].find((a) => a.el === paper(container));
    expect(fade.keyframes).toEqual([{ opacity: 1 }, { opacity: 0 }]);
    expect(fade.options.duration).toBe(280);
    wait(290);
    expect(layer(container).childNodes).toHaveLength(0);
    expect(running.size).toBe(0);
    rerender(<Welcome />);
    wait(3000);
    expect(paper(container)).toBeNull();
  });

  it('goes with its slide when Next is pressed in the middle, and when the wall changes size', () => {
    const { unmount } = render(<Welcome />);
    wait(START + 900);
    unmount();
    expect(running.size).toBe(0);
    expect(joy.playing).toBeNull();

    vi.setSystemTime(six - 3 * 3_600_000);
    const { container } = render(<Welcome />);
    wait(START + 900);
    act(() => { window.dispatchEvent(new Event('resize')); });
    expect(layer(container).childNodes).toHaveLength(0);
    expect(running.size).toBe(0);
  });

  it('is kept for later while nobody can see the page', () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const { container } = render(<Welcome />);
    wait(REST);
    expect(paper(container)).toBeNull();
    expect(localStorage.getItem(JOY_KEY)).toBeNull();
  });

  it('falls up on Backwards Night', () => {
    const { container } = render(<Welcome backwards />);
    wait(START + 100);
    expect(paper(container).dataset.bigPaper).toBe('up');
  });

  it('two hundred of them leave nothing behind', () => {
    vi.setSystemTime(six - 3 * 3_600_000);
    const wall = (n) => <div className="pj-grand">{css}<BigPaper key={n} after={0.1} /><div className="pj-frame" /></div>;
    const { container, rerender } = render(wall(0));
    const empty = container.innerHTML;
    wait(6000);
    const timers = vi.getTimerCount();
    for (let n = 1; n <= 200; n += 1) {
      rerender(wall(n));
      wait(200);
      expect(paper(container).children).toHaveLength(24);
      vi.setSystemTime(Date.now() + 5000);
      wait(200);
      expect(running.size).toBe(0);
    }
    expect(container.innerHTML).toBe(empty);
    expect(vi.getTimerCount()).toBe(timers);
    expect(joy.playing).toBeNull();
  }, 30_000); // 200 real draws: a busy computer needs more than the usual 5 s
});

describe('where the page writes down that it was played', () => {
  afterEach(() => { window.history.replaceState(null, '', '/'); vi.resetModules(); sessionStorage.clear(); });
  const play = async (search) => {
    window.history.replaceState(null, '', `/${search}`);
    vi.resetModules();
    const page = await import('../hooks/useJoy.js');
    page.joy.offer({ id: 'big-paper', place: 'sides', size: 'big', ms: 100 });
    vi.advanceTimersByTime(200);
    return [localStorage, sessionStorage].map((s) => s.getItem(JOY_KEY) !== null);
  };
  it('the wall in its own browser, a copy in another room in its own tab', async () => {
    expect(await play('')).toEqual([true, false]);
    localStorage.clear();
    expect(await play('?mirror=1')).toEqual([false, true]);
  });
  it('a preview at a made-up time writes nothing', async () => {
    expect(await play('?now=2027-01-06T18:00:00')).toEqual([false, false]);
  });
});
