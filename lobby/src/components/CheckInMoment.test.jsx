import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';

vi.mock('../lib/confetti.js', () => ({
  fireStandard: vi.fn(),
  fireBirthday: vi.fn(),
  fireFirstTimer: vi.fn(),
  fireBook: vi.fn(),
  fireCoins: vi.fn(),
}));
vi.mock('../lib/audio.js', () => ({
  playChime: vi.fn(),
  playBirthdayChime: vi.fn(),
  playFirstTimerChime: vi.fn(),
  playCoinClink: vi.fn(),
}));

import { fireBirthday, fireBook, fireCoins, fireFirstTimer, fireStandard } from '../lib/confetti.js';
import { playBirthdayChime, playChime, playCoinClink } from '../lib/audio.js';
import { BackwardsContext } from '../hooks/useBackwards.js';
import { ZeroAnimationContext } from '../lib/motion.jsx';
import { getClubPalette } from '../lib/clubs.js';
import CheckInMoment from './CheckInMoment.jsx';
import Overlay from './Overlay.jsx';

let nextId = 1;
const kid = (extra = {}) => ({
  id: nextId++, firstName: 'Maya', club: 'Sparks', isBirthday: false, isFirstTimer: false,
  welcomeBack: false, milestone: null, presentation: 'live', ...extra,
});

// Zero-animation mode makes every entrance and exit instant, so the DOM
// reflects the resting state straight away (and a flip's old name leaves at
// once) without driving framer-motion's frame loop from a test.
const still = (ui) => <ZeroAnimationContext.Provider value>{ui}</ZeroAnimationContext.Provider>;

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe('CheckInMoment', () => {
  it('carries the name in the brand voice, upper-cased, as one readable heading', () => {
    const { container } = render(still(<CheckInMoment event={kid({ firstName: 'Maya' })} />));
    const name = container.querySelector('.checkin__name');
    expect(name.getAttribute('aria-label')).toBe('MAYA');
    expect(name.textContent).toBe('MAYA');
    expect(container.querySelectorAll('.checkin__letter')).toHaveLength(4);
  });

  // Paytone One's marks reach far past its caps (nameBox): the name's line
  // box opens for a mark that would meet the kicker above it or the line
  // under it, and for nothing else.
  it('gives a tall mark under the kicker room above the name, and only a tall mark', () => {
    const pad = (firstName, extra, props = {}) => {
      const { container, unmount } = render(still(<CheckInMoment event={kid({ firstName, ...extra })} {...props} />));
      const { paddingTop, paddingBottom } = container.querySelector('.checkin__name').style;
      unmount();
      return { top: parseFloat(paddingTop), bottom: parseFloat(paddingBottom), paddingTop, paddingBottom };
    };
    const plain = pad('Emile');
    expect(plain).toMatchObject({ paddingTop: '0em', paddingBottom: '0em' });
    const accent = pad('Émile');
    expect(accent.paddingTop).toMatch(/^[\d.]+em$/);
    expect(accent.top).toBeGreaterThan(0.1);
    expect(accent.bottom).toBe(0);
    // A comma under a capital needs room above the line under the name.
    const lined = { ribbon: 'Birthday this Friday!' };
    expect(pad('Stefan', {}, lined).paddingBottom).toBe('0em');
    const comma = pad('Ștefan', {}, lined);
    expect(comma.paddingBottom).toMatch(/^[\d.]+em$/);
    expect(comma.bottom).toBeGreaterThan(0.1);
    expect(comma.top).toBe(0);
  });

  it('keeps the space between words (and animates a long name per word)', () => {
    const { container } = render(still(<CheckInMoment event={kid({ firstName: 'Mary Elizabeth Anne' })} />));
    const name = container.querySelector('.checkin__name');
    expect(name.textContent).toBe('MARY ELIZABETH ANNE');
    // 19 characters is past PER_LETTER_MAX, so three word pieces, not 17 letters.
    expect(container.querySelectorAll('.checkin__letter')).toHaveLength(3);
  });

  // Inside the Journey kiosk's frame its view toggle floats over the
  // bottom-right corner, where a name that fills the column ends
  // (nameRoomU); a name that fits at its step is sized as it always was.
  it('framed by a host, sizes a long name to end short of the host\'s toggle', () => {
    const size = (firstName) => {
      const { container, unmount } = render(still(<CheckInMoment event={kid({ firstName })} />));
      const px = container.querySelector('.checkin__name').style.fontSize;
      unmount();
      return px;
    };
    const long = 'Maximiliana Wolfeschlegel';
    const alone = { long: size(long), short: size('Maya') };
    vi.stubGlobal('top', { name: 'the Journey kiosk' });
    try {
      const framed = { long: size(long), short: size('Maya') };
      const n = (v) => Number(String(v).match(/calc\(([\d.]+) \* var\(--u\)\)/)?.[1]);
      expect(n(framed.long)).toBeLessThan(n(alone.long));
      expect(framed.short).toBe(alone.short);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('wears the child\'s club: colours, official mark, and the mode class', () => {
    const { container } = render(still(<CheckInMoment event={kid({ club: 'T&T' })} />));
    const root = container.querySelector('.checkin');
    expect(root.classList.contains('banner')).toBe(true);
    expect(root.classList.contains('welcome')).toBe(true);
    expect(root.dataset.club).toBe('T&T');
    expect(root.style.getPropertyValue('--club-primary')).toMatch(/^#[0-9A-F]{6}$/i);
    expect(container.querySelector('.checkin__mark').getAttribute('alt')).toBe('T&T logo');
  });

  it('an unknown club gets the church\'s own logo (two-line, white) and the house colours, never a blank', () => {
    const { container } = render(still(<CheckInMoment event={kid({ club: 'Leaders Kids' })} />));
    const mark = container.querySelector('.checkin__mark');
    expect(mark.getAttribute('alt')).toBe('Kennebec Valley Baptist Church Awana Clubs');
    expect(mark.getAttribute('src')).toMatch(/kvbc-awana-two-line-white/);
    expect(container.querySelector('.checkin__mark-slot--church')).not.toBeNull();
    expect(container.querySelector('.checkin').style.getPropertyValue('--club-primary')).toBe('#FAA41D');
  });

  it.each([
    [{}, 'welcome', 'Welcome', null, null],
    [{ welcomeBack: true }, 'welcome-back', 'Welcome back', null, null],
    [{ isFirstTimer: true }, 'first-timer', 'Welcome to Awana Clubs', null, 'NEW!'],
    [{ isBirthday: true }, 'birthday', 'Happy birthday', null, 'BIRTHDAYWEEK'],
  ])('%o reads as a %s moment', (flags, mode, kicker, line, sticker) => {
    const { container } = render(still(<CheckInMoment event={kid(flags)} />));
    expect(container.querySelector('.checkin').classList.contains(mode)).toBe(true);
    expect(container.querySelector('.checkin__kicker').textContent).toBe(kicker);
    const lineEl = container.querySelector('.checkin__line');
    if (line) expect(lineEl.textContent).toMatch(line);
    else expect(lineEl).toBeNull();
    const st = container.querySelector('.checkin__sticker');
    if (sticker) expect(st.textContent.toUpperCase()).toBe(sticker);
    else expect(st).toBeNull();
  });

  it('a birthday-week ribbon is the birthday\'s line', () => {
    const { container } = render(still(<CheckInMoment event={kid({ isBirthday: true })} ribbon="Birthday this Friday!" />));
    const line = container.querySelector('.checkin__line').textContent;
    expect(line).toBe('Birthday this Friday!');
    expect(container.textContent).not.toMatch(/special day/i);
  });

  it('a plain welcome carries the ribbon and the club phrase', () => {
    const { container } = render(still(
      <CheckInMoment event={kid()} ribbon="Birthday this Friday!" clubPhrases={{ sparks: 'Ready, set, Sparks!' }} />
    ));
    expect(container.querySelector('.checkin__line').textContent).toBe('Birthday this Friday! · Ready, set, Sparks!');
  });

  it('a recap replay says so and is quiet', () => {
    vi.useFakeTimers();
    try {
      const { container } = render(still(<CheckInMoment event={kid({ presentation: 'replay' })} audioEnabled />));
      expect(container.querySelector('.checkin__kicker').textContent).toBe('Also joined us tonight');
      expect(container.querySelector('.checkin').classList.contains('calm')).toBe(true);
      act(() => vi.advanceTimersByTime(2000));
      expect(fireStandard).not.toHaveBeenCalled();
      expect(playChime).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('celebrates once per child, in club colours, landing with the name', () => {
    vi.useFakeTimers();
    try {
      const event = kid({ club: 'Sparks' });
      const { rerender } = render(still(<CheckInMoment event={event} audioEnabled />));
      expect(playChime).toHaveBeenCalledTimes(1);
      expect(fireStandard).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(499));
      expect(fireStandard).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(1));
      expect(fireStandard).toHaveBeenCalledTimes(1);
      const sparks = getClubPalette('Sparks');
      expect(fireStandard.mock.calls[0][0]).toEqual([sparks.primary, sparks.accent, '#FFFFFF', '#FCB614']);
      // A re-render for the same child (a font load, a sound toggle) never re-fires.
      rerender(still(<CheckInMoment event={event} audioEnabled={false} />));
      act(() => vi.advanceTimersByTime(2000));
      expect(fireStandard).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('birthdays and first-timers burst with the sticker', () => {
    vi.useFakeTimers();
    try {
      render(still(<CheckInMoment event={kid({ isBirthday: true })} />));
      render(still(<CheckInMoment event={kid({ isFirstTimer: true })} />));
      act(() => vi.advanceTimersByTime(899));
      expect(fireBirthday).not.toHaveBeenCalled();
      expect(fireFirstTimer).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(1));
      expect(fireBirthday).toHaveBeenCalledTimes(1);
      expect(fireFirstTimer).toHaveBeenCalledTimes(1);
      expect(fireStandard).not.toHaveBeenCalled();
      const sparks = getClubPalette('Sparks');
      expect(fireBirthday.mock.calls[0][0]).toEqual([sparks.primary, sparks.accent]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never claims an age: no number anywhere on a birthday moment', () => {
    const { container } = render(still(<CheckInMoment event={kid({ isBirthday: true })} />));
    expect(container.textContent).not.toMatch(/\d/);
  });
});

describe('Overlay (one moment per run)', () => {
  it('flips the next child in without remounting the moment, then lets the run go', async () => {
    const a = kid({ firstName: 'Maya', club: 'Sparks' });
    const b = kid({ firstName: 'Owen', club: 'Cubbies' });
    const { container, rerender } = render(still(<Overlay currentEvent={a} run={1} step={0} />));
    const moment = container.querySelector('.checkin');
    expect(container.querySelector('.checkin__name').getAttribute('aria-label')).toBe('MAYA');

    rerender(still(<Overlay currentEvent={b} run={1} step={1} />));
    // Same run: the same moment element, now carrying the next child.
    expect(container.querySelector('.checkin')).toBe(moment);
    expect(moment.dataset.club).toBe('Cubbies');
    await waitFor(() => {
      const names = [...container.querySelectorAll('.checkin__name')].map((n) => n.getAttribute('aria-label'));
      expect(names).toEqual(['OWEN']);
    });

    rerender(still(<Overlay currentEvent={null} run={1} step={1} />));
    await waitFor(() => expect(container.querySelector('.checkin')).toBeNull());
  });

  it('a new run is a new moment', async () => {
    const { container, rerender } = render(still(<Overlay currentEvent={kid()} run={1} />));
    const first = container.querySelector('.checkin');
    rerender(still(<Overlay currentEvent={null} run={1} />));
    await waitFor(() => expect(container.querySelector('.checkin')).toBeNull());
    rerender(still(<Overlay currentEvent={kid({ firstName: 'Noah' })} run={2} />));
    await waitFor(() => expect(container.querySelector('.checkin')).not.toBeNull());
    expect(container.querySelector('.checkin')).not.toBe(first);
  });
});

describe('CheckInMoment flips', () => {
  it('the outgoing copy steps out of the flow and keeps its own club colours', () => {
    // Real presence (no zero animation), so the old name is still exiting
    // when the assertion runs.
    const a = kid({ firstName: 'Maya', club: 'Sparks' });
    const b = kid({ firstName: 'Owen', club: 'Cubbies' });
    const { container, rerender } = render(<CheckInMoment event={a} step={0} />);
    rerender(<CheckInMoment event={b} step={1} />);
    const names = [...container.querySelectorAll('.checkin__name')];
    expect(names).toHaveLength(2);
    const [leaving, arriving] = names[0].classList.contains('is-leaving') ? names : names.reverse();
    expect(leaving.getAttribute('aria-label')).toBe('MAYA');
    expect(leaving.classList.contains('is-leaving')).toBe(true);
    expect(arriving.classList.contains('is-leaving')).toBe(false);
    expect(leaving.style.getPropertyValue('--club-deep')).toBe(getClubPalette('Sparks').deep);
    expect(arriving.style.getPropertyValue('--club-deep')).toBe(getClubPalette('Cubbies').deep);
  });

  it("each sticker carries its own moment's size, not the root's", () => {
    const { container } = render(still(<CheckInMoment event={kid({ isFirstTimer: true })} />));
    expect(container.querySelector('.checkin__sticker').classList.contains('checkin__sticker--first')).toBe(true);
  });

  it('aims the sticker bursts at the sticker as laid out on this screen', () => {
    vi.useFakeTimers();
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function rectOf() {
      return this.classList?.contains('checkin__sticker-slot')
        ? { left: 800, top: 300, width: 100, height: 100, right: 900, bottom: 400, x: 800, y: 300 }
        : { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0, x: 0, y: 0 };
    });
    try {
      render(still(<CheckInMoment event={kid({ isFirstTimer: true })} />));
      act(() => vi.advanceTimersByTime(900));
      expect(fireFirstTimer).toHaveBeenCalledTimes(1);
      expect(fireFirstTimer.mock.calls[0][0]).toEqual({ x: 850 / window.innerWidth, y: 350 / window.innerHeight });
    } finally {
      rect.mockRestore();
      vi.useRealTimers();
    }
  });

  it('a child who flips away before their burst never gets a stray one', () => {
    vi.useFakeTimers();
    try {
      const { rerender } = render(still(<CheckInMoment event={kid()} step={0} />));
      act(() => vi.advanceTimersByTime(300));
      rerender(still(<CheckInMoment event={kid({ firstName: 'Owen' })} step={1} />));
      act(() => vi.advanceTimersByTime(3000));
      // Only the second child's burst: the first one's timer was cleared.
      expect(fireStandard).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('CheckInMoment: a handbook book finished (owner 2026-12-02)', () => {
  const book = (extra = {}) => kid({ firstName: 'Emma', bookDone: 'Hang Glider', ...extra });

  it('names the child and the book: kicker, trophy sticker and a line in shout type', () => {
    const { container } = render(still(<CheckInMoment event={book()} />));
    expect(container.querySelector('.checkin').classList.contains('book-done')).toBe(true);
    expect(container.querySelector('.checkin__name').getAttribute('aria-label')).toBe('EMMA');
    expect(container.querySelector('.checkin__kicker').textContent).toBe('Congratulations');
    const line = container.querySelector('.checkin__line--book');
    expect(line.textContent).toBe('FINISHED THE HANG GLIDER BOOK!');
    expect(line.style.fontSize).toMatch(/calc\([\d.]+ \* var\(--u\)\)/);
    const sticker = container.querySelector('.checkin__sticker--book');
    expect(sticker.querySelector('svg.checkin__trophy')).not.toBe(null);
    expect(sticker.textContent.toUpperCase()).toBe('BOOKDONE!');
  });

  it('shows only the first name and the cleaned book: nothing else from the event', () => {
    const { container } = render(still(<CheckInMoment event={{ ...book(), lastName: 'Smith', report: 'secret' }} />));
    expect(container.textContent).not.toMatch(/Smith|secret/);
  });

  it('is one clear moment: a book beats a birthday (its ribbon and sticker give way); a first-timer keeps theirs', () => {
    const b = render(still(<CheckInMoment event={book({ isBirthday: true })} ribbon="Birthday this Friday!" />));
    expect(b.container.querySelector('.checkin').classList.contains('book-done')).toBe(true);
    expect(b.container.querySelector('.checkin__sticker--birthday')).toBe(null);
    expect(b.container.textContent).not.toMatch(/birthday/i);
    b.unmount();
    const f = render(still(<CheckInMoment event={book({ isFirstTimer: true })} />));
    expect(f.container.querySelector('.checkin__sticker--first')).not.toBe(null);
    expect(f.container.querySelector('.checkin__sticker--book')).toBe(null);
    expect(f.container.querySelector('.checkin__line--book')).toBe(null);
  });

  it('bursts the extra confetti out of the sticker for a LIVE arrival only, never a replay', () => {
    vi.useFakeTimers();
    try {
      render(still(<CheckInMoment event={book()} />));
      render(still(<CheckInMoment event={book({ presentation: 'replay' })} />));
      act(() => vi.advanceTimersByTime(899));
      expect(fireBook).not.toHaveBeenCalled();
      act(() => vi.advanceTimersByTime(1));
      expect(fireBook).toHaveBeenCalledTimes(1);
      const sparks = getClubPalette('Sparks');
      expect(fireBook.mock.calls[0][0]).toEqual([sparks.primary, sparks.accent]);
      expect(fireStandard).not.toHaveBeenCalled();
      expect(fireBirthday).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('plays its chime only when the lobby sound is on', () => {
    render(still(<CheckInMoment event={book()} />));
    expect(playBirthdayChime).not.toHaveBeenCalled();
    cleanup();
    render(still(<CheckInMoment event={book()} audioEnabled />));
    expect(playBirthdayChime).toHaveBeenCalledTimes(1);
  });

  it('spells the words backwards on Backwards Night, trophy kept', () => {
    const { container } = render(still(
      <BackwardsContext.Provider value><CheckInMoment event={book()} /></BackwardsContext.Provider>,
    ));
    expect(container.querySelector('.checkin__line--book').textContent).toBe('!KOOB REDILG GNAH EHT DEHSINIF');
    expect(container.querySelector('.checkin__sticker--book svg.checkin__trophy')).not.toBe(null);
  });
});

describe('CheckInMoment: "N WEEKS IN A ROW!" (owner 2026-12-02)', () => {
  it('shows the streak with its flame on the kicker\'s line, and nothing without one', () => {
    const { container, unmount } = render(still(<CheckInMoment event={kid({ streak: 10 })} />));
    const head = container.querySelector('.checkin__copy .checkin__head');
    expect(head.querySelector('.checkin__streak').textContent).toBe('10 WEEKS IN A ROW!');
    expect(head.querySelector('.checkin__streak svg.checkin__flame')).not.toBe(null);
    expect(head.querySelector('.checkin__cell--kicker')).not.toBe(null);
    expect(container.querySelector('.checkin__sticker-slot .checkin__streak')).toBe(null);
    unmount();
    const none = render(still(<CheckInMoment event={kid()} />));
    expect(none.container.querySelector('.checkin__streak')).toBe(null);
    none.unmount();
    const five = render(still(<CheckInMoment event={kid({ streak: 5 })} />));
    expect(five.container.querySelector('.checkin__streak')).toBe(null);   // the tag's flame starts at 6
  });

  it('sits beside the shares badge and any sticker without replacing either', () => {
    const { container } = render(still(<CheckInMoment event={kid({ isBirthday: true, sharesGained: 3, streak: 8 })} />));
    const head = container.querySelector('.checkin__head');
    expect(head.querySelector('.checkin__shares').textContent).toBe('+3 SHARES!');
    expect(head.querySelector('.checkin__streak').textContent).toBe('8 WEEKS IN A ROW!');
    expect(container.querySelector('.checkin__sticker--birthday')).not.toBe(null);
    // shares first, then the streak, in the row's order
    const order = [...head.children].map((c) => c.className);
    expect(order.findIndex((c) => c.includes('shares-slot'))).toBeLessThan(order.findIndex((c) => c.includes('streak-slot')));
  });

  it('fits by measurement: the badges carry one shared scale, held to 1 when there is room', () => {
    const { container } = render(still(<CheckInMoment event={kid({ streak: 10 })} />));
    const scale = parseFloat(container.querySelector('.checkin__head').style.getPropertyValue('--badge-scale'));
    expect(scale).toBeGreaterThan(0.7);
    expect(scale).toBeLessThanOrEqual(1);
  });

  it('is a badge on any moment: a finished book carries it too, one moment still', () => {
    const { container } = render(still(<CheckInMoment event={kid({ bookDone: 'Hang Glider', streak: 12 })} />));
    expect(container.querySelector('.checkin').classList.contains('book-done')).toBe(true);
    expect(container.querySelector('.checkin__streak').textContent).toBe('12 WEEKS IN A ROW!');
  });

  it('adds no extra confetti or sound of its own (a badge, not a moment)', () => {
    vi.useFakeTimers();
    try {
      render(still(<CheckInMoment event={kid({ streak: 30 })} audioEnabled />));
      act(() => vi.advanceTimersByTime(3000));
      expect(fireStandard).toHaveBeenCalledTimes(1);
      expect(fireCoins).not.toHaveBeenCalled();
      expect(playCoinClink).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('spells the words backwards on Backwards Night', () => {
    const { container } = render(still(
      <BackwardsContext.Provider value><CheckInMoment event={kid({ streak: 10 })} /></BackwardsContext.Provider>,
    ));
    expect(container.querySelector('.checkin__streak').textContent).toBe('!WOR A NI SKEEW 01');
  });
});

describe('CheckInMoment: "+N SHARES!" (owner 2026-11-21)', () => {
  it('shows the shares earned since last week, and nothing without them', () => {
    const { container, unmount } = render(still(<CheckInMoment event={kid({ sharesGained: 2 })} />));
    expect(container.querySelector('.checkin__shares').textContent).toBe('+2 SHARES!');
    unmount();
    const one = render(still(<CheckInMoment event={kid({ sharesGained: 1 })} />));
    expect(one.container.querySelector('.checkin__shares').textContent).toBe('+1 SHARE!');
    one.unmount();
    const none = render(still(<CheckInMoment event={kid()} />));
    expect(none.container.querySelector('.checkin__shares')).toBe(null);
  });

  it('sits on the kicker\'s line in the name\'s part of the screen (owner 2026-11-23), never by the sticker', () => {
    const { container } = render(still(<CheckInMoment event={kid({ isBirthday: true, sharesGained: 3 })} />));
    const head = container.querySelector('.checkin__copy .checkin__head');
    expect(head.querySelector('.checkin__cell--kicker')).not.toBe(null);
    expect(head.querySelector('.checkin__shares').textContent).toBe('+3 SHARES!');
    expect(container.querySelector('.checkin__sticker-slot .checkin__shares')).toBe(null);
  });

  it('a week of 5 or more gets the coin shower and a clink with the sound on; 4 gets neither', () => {
    vi.useFakeTimers();
    try {
      render(still(<CheckInMoment event={kid({ sharesGained: 5 })} audioEnabled />));
      act(() => { vi.advanceTimersByTime(3000); });
      expect(fireCoins).toHaveBeenCalledTimes(1);
      expect(playCoinClink).toHaveBeenCalledTimes(1);
      cleanup();
      vi.clearAllMocks();
      render(still(<CheckInMoment event={kid({ sharesGained: 4 })} audioEnabled />));
      act(() => { vi.advanceTimersByTime(3000); });
      expect(fireCoins).not.toHaveBeenCalled();
      cleanup();
      render(still(<CheckInMoment event={kid({ sharesGained: 9, presentation: 'recap' })} audioEnabled />));
      act(() => { vi.advanceTimersByTime(3000); });
      expect(fireCoins).not.toHaveBeenCalled();   // a replayed arrival never showers
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the Cubbies wave', () => {
  // Its blue nearly matches the lobby's night-blue field (2026-12-22).
  it('carries a cream line where it meets the field, never behind the words; no other club does', () => {
    const { container } = render(still(<CheckInMoment event={kid({ club: 'Cubbies' })} />));
    expect(container.querySelectorAll('.brand-wave__crest')).toHaveLength(2);
    const line = container.querySelector('.checkin__wave--back .brand-wave__crest');
    expect(line.getAttribute('stroke')).toBe('var(--brand-cream)');
    // The front wave's line starts past the words: it fades in from the middle.
    const front = container.querySelector('.checkin__wave--front');
    const fade = front.querySelector('linearGradient');
    expect(front.querySelector('.brand-wave__crest').getAttribute('stroke')).toBe(`url(#${fade.id})`);
    expect(Number(fade.querySelector('stop').getAttribute('offset'))).toBeGreaterThan(0.4);
    // The top edge only: never down the wave's sides or along its foot.
    expect(line.getAttribute('d')).not.toMatch(/[LZ]/i);
    for (const club of ['Puggles', 'Sparks', 'T&T', 'Trek', 'Journey']) {
      cleanup();
      const other = render(still(<CheckInMoment event={kid({ club })} />)).container;
      expect(other.querySelector('.brand-wave__crest'), club).toBeNull();
    }
  });
});
