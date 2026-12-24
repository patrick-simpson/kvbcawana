// The joyful moves in the Journey room (src/schedule/35-joy.js; docs/rules/joy.md).
// The moves' numbers and the "one thing at a time" keeper are shared/joy.js and
// have their own tests (shared/joy.test.js). Here: that the page asks for a move
// at the right moment and never at a calm one, that the real words and numbers
// are right the whole time, and that nothing is left behind.
//
// jsdom cannot import() a module, move anything or measure a word: the module
// comes in through the page's test seam, animate() only takes notes, every
// letter is 20 by 40 and every font size 100.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bootKiosk, tick, pinClock } from './kiosk-dom.mjs';

const joyRule = await import('../../shared/joy.js');
const clubNight = await import('../../shared/clubNight.js');
const gapRule = await import('../../shared/transitionGap.js');

const COUNTS = 'awanaClubCounts.v1';
const at = (h, m, s = 0) => new Date(2026, 9, 7, h, m, s).getTime(); // Wednesday, a club night by FEED
const ticks = async (n = 6) => {
  for (let i = 0; i < n; i += 1) await tick();
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const LESSON = { week: 1, unit: 1, lesson: 1, title: 'Unit 1, Lesson 1: Apologetics', downloadUrl: 'https://clubs.awana.org/student-1.mp4', leaderDownloadUrl: 'https://clubs.awana.org/leader-1.mp4' };
const ROUTES = {
  'current-lesson.json': { json: { version: 2, week: 1, title: LESSON.title, sourceUrl: 'https://cdn.awana.example/1.mp4', downloadUrl: 'current-lesson-video.mp4', transcodedAt: '2026-09-15T04:00:00Z' } },
  'lessons.json': { json: { version: 1, lessons: [LESSON] } },
  'calendar-feed.json': { json: { version: 1, generatedAt: '2026-10-01T12:00:00Z', events: [{ date: '2026-10-07', kind: 'club', title: 'Awana meeting', isCancelled: false, isSpecial: false }] } },
  'shared/schedule.json': { json: { version: 1, timezone: 'America/New_York', meeting: { day: 3, start: '18:00' }, windows: [], specialDates: {} } },
};
const counts = (byClub, nowMs) => JSON.stringify({ v: 1, at: nowMs, byClub });

/** The page at `nowMs`, with the moves on unless told otherwise. `k.anims` is every animate() call. */
function boot(nowMs, { byClub = { journey: 7, trek: 5 }, motion = true, joy = joyRule, url = 'https://example.test/' } = {}) {
  const anims = [];
  const entrances = new Map();
  const k = bootKiosk(ROUTES, { 'journey.captions': 'off', [COUNTS]: counts(byClub, nowMs) }, undefined, (window) => {
    pinClock(window, nowMs);
    window.journeyClubNightModule = clubNight;
    window.journeyTransitionGapModule = gapRule;
    if (joy) window.journeyJoyModule = joy;
    window.matchMedia = (query) => ({ matches: !motion && /prefers-reduced-motion:\s*reduce/.test(query), media: query, addEventListener() {}, removeEventListener() {} });
    window.Element.prototype.animate = function animate(frames, options) {
      const anim = { el: this, frames, options, live: true, get playState() { return this.live ? 'running' : 'idle'; }, cancel() { this.live = false; } };
      anims.push(anim);
      return anim;
    };
    // As in a browser: the moves' own animations are in this list too, and what the stylesheet plays has a name.
    window.Element.prototype.getAnimations = function getAnimations({ subtree = false } = {}) {
      return [...anims.filter((a) => a.live && (a.el === this || (subtree && this.contains(a.el)))), ...(entrances.get(this) ?? [])];
    };
    const css = window.getComputedStyle.bind(window);
    window.getComputedStyle = (...a) => {
      const style = css(...a);
      return new Proxy(style, { get: (t, key) => (key === 'fontSize' ? '100px' : typeof t[key] === 'function' ? t[key].bind(t) : t[key]) });
    };
    window.HTMLCanvasElement.prototype.getContext = () => null;
    window.Range.prototype.getBoundingClientRect = function rect() {
      const x = this.startOffset * 20;
      const width = (this.endOffset - this.startOffset) * 20;
      return { left: x, right: x + width, top: 0, bottom: 40, width, height: 40, x, y: 0 };
    };
  }, url);
  k.hand = (id, firstName, club = 'Journey') => k.window.dispatchEvent(new k.window.MessageEvent('message', {
    data: { type: 'awana-display:checkin', id, firstName, club, oneOff: false },
    origin: 'https://example.test',
    source: k.$('checkin-frame').contentWindow,
  }));
  k.names = (club) => k.document.querySelector(`#gap-welcome-${club} .gap-welcome-names`).textContent;
  k.copy = () => [...k.document.querySelectorAll('.jm-friend-word')].map((w) => w.textContent);
  k.anims = anims;
  k.enters = (el, on = true) => (on ? entrances.set(el, [{ animationName: 'jm-pop-up', playState: 'running' }]) : entrances.delete(el));
  k.live = () => anims.filter((a) => a.live);
  k.$ = (id) => k.document.getElementById(id);
  k.up = (id) => !k.$(id).classList.contains('hidden');
  k.playing = () => (k.window.journeyJoy ? k.window.journeyJoy.director.playing : null);
  k.count = (byClub) => {
    k.window.localStorage.setItem(COUNTS, counts(byClub, k.window.Date.now()));
    k.window.dispatchEvent(new k.window.StorageEvent('storage', { key: COUNTS }));
  };
  return k;
}
const SPLASH = at(18, 40);
const TREK = at(19, 10);
const chipText = (k, club) => k.$(`${club}-chip-count`).textContent;

test('the Journey chip: a child more turns the number over, the real one is right at once, and nothing is left', async () => {
  const k = boot(SPLASH);
  try {
    await ticks();
    assert.equal(k.up('journey-chip'), true);
    assert.equal(chipText(k, 'journey'), '7');
    assert.equal(k.anims.length, 0, 'the first number does not turn');
    const before = k.document.querySelectorAll('*').length;
    const box = k.$('journey-chip').getAttribute('style');

    k.count({ journey: 8, trek: 5 });
    assert.equal(k.playing(), 'journey-count');
    assert.equal(chipText(k, 'journey'), '8', 'the real number changes at once');
    const copy = k.document.querySelector('#journey-chip > .jm-turn');
    assert.ok(copy, 'the turning copy hangs in the chip, so the plate carries it');
    assert.equal(copy.getAttribute('aria-hidden'), 'true');
    assert.equal(copy.textContent, '', 'no second number in the page’s text');
    assert.deepEqual([...copy.querySelectorAll('.jm-turn-digit')].map((d) => d.dataset.ch), ['7', '8']);
    assert.equal(k.document.querySelectorAll('body > .jr-chip').length, 1, 'the measuring chip is gone again (the Journey chip itself stands alone)');
    // The number under it is out of sight, and only transform and opacity move.
    assert.ok(k.live().some((a) => a.el === k.$('journey-chip-count') && a.frames.every((f) => f.opacity === 0)));
    for (const a of k.live()) {
      for (const f of a.frames) for (const key of Object.keys(f)) assert.ok(['transform', 'opacity', 'offset', 'easing'].includes(key), key);
      assert.doesNotMatch(JSON.stringify(a.frames), /NaN|null/);
    }
    // The plate is pressed, springs past and ends at rest.
    const plate = k.live().find((a) => a.el === k.$('journey-chip'));
    assert.match(plate.frames.at(-1).transform, /translate\(0px, 0px\) rotate\(0deg\) scale\(1, 1\)/);
    assert.equal(plate.options.duration, 850);

    await wait(1000);
    assert.equal(k.playing(), null);
    assert.equal(k.live().length, 0, 'every animation is cancelled');
    assert.equal(k.document.querySelector('.jm-turn'), null);
    assert.equal(k.document.querySelectorAll('*').length, before);
    assert.equal(k.$('journey-chip').getAttribute('style') || null, box, 'the chip stands as it did');
    assert.equal(chipText(k, 'journey'), '8');
  } finally {
    k.close();
  }
});

test('the number goes down or away without a move, and two turns are 2 s apart: the newest number once', async () => {
  const k = boot(SPLASH);
  try {
    await ticks();
    k.count({ journey: 6, trek: 5 });
    assert.equal(k.anims.length, 0, 'someone undid a check-in');
    assert.equal(chipText(k, 'journey'), '6');

    k.count({ journey: 8, trek: 5 });
    assert.equal(k.playing(), 'journey-count');
    assert.deepEqual([...k.document.querySelectorAll('.jm-turn-digit')].map((d) => d.dataset.ch), ['6', '8'], 'straight to the newest');
    k.count({ journey: 9, trek: 5 });
    k.count({ journey: 10, trek: 5 });
    assert.equal(chipText(k, 'journey'), '8', 'the next one waits its turn');
    await wait(1500);
    assert.equal(chipText(k, 'journey'), '8');
    assert.equal(k.playing(), null);
    await wait(700);
    assert.equal(chipText(k, 'journey'), '10');
    assert.equal(k.playing(), 'journey-count');
    // Ten: a tens digit that was not there, and every tenth child turns twice.
    assert.deepEqual([...new Set([...k.document.querySelectorAll('.jm-turn-digit')].map((d) => d.dataset.ch))].sort(), ['0', '1', '8']);
    assert.equal(k.live().find((a) => a.el === k.$('journey-chip')).options.duration, 1800);
    // The tally goes away in the middle of it: so does everything of the move.
    k.window.localStorage.removeItem(COUNTS);
    k.window.renderJourneyChip();
    assert.equal(k.up('journey-chip'), false);
    assert.equal(k.document.querySelector('.jm-turn'), null);
    assert.equal(k.live().length, 0);
  } finally {
    k.close();
  }
});

test('a second child while the number still turns: it is not refused, but turns over when its time comes (both chips)', async () => {
  for (const [club, when, from] of [['journey', SPLASH, 7], ['trek', TREK, 5]]) {
    const k = boot(when);
    try {
      await ticks();
      k.window.pollSchedule();
      k.count({ journey: 7, trek: 5, [club]: from + 1 });
      assert.equal(k.playing(), `${club}-count`, club);
      assert.ok(k.$(`${club}-chip`).getAnimations().length, 'the turn moves the chip itself');
      await wait(400);
      k.count({ journey: 7, trek: 5, [club]: from + 2 });
      assert.equal(chipText(k, club), String(from + 1), `${club}: the next one waits`);
      await wait(1750);
      assert.equal(k.playing(), `${club}-count`, `${club}: and then it turns`);
      assert.equal(chipText(k, club), String(from + 2));
      assert.deepEqual([...k.document.querySelectorAll('.jm-turn-digit')].map((d) => d.dataset.ch), [String(from + 1), String(from + 2)], club);
    } finally {
      k.close();
    }
  }
});

test('while the chip itself is still coming in, the number just changes', async () => {
  const k = boot(SPLASH);
  try {
    await ticks();
    k.enters(k.$('journey-chip'));
    k.count({ journey: 8, trek: 5 });
    assert.equal(k.playing(), null);
    assert.equal(chipText(k, 'journey'), '8');
    k.enters(k.$('journey-chip'), false);
    k.count({ journey: 9, trek: 5 });
    assert.equal(k.playing(), 'journey-count');
  } finally {
    k.close();
  }
});

test('Trek’s chip turns on Trek’s card; the hidden Journey chip does not', async () => {
  const k = boot(TREK);
  try {
    await ticks();
    k.window.pollSchedule();
    assert.equal(k.up('trek-view'), true);
    k.count({ journey: 9, trek: 6 });
    assert.equal(k.playing(), 'trek-count');
    assert.equal(chipText(k, 'trek'), '6');
    assert.ok(k.document.querySelector('#trek-chip > .jm-turn'));
    assert.equal(k.up('journey-chip'), false);
  } finally {
    k.close();
  }
});

test('calm moments: the number just changes', async () => {
  const calm = {
    'the lesson video': (k) => k.$('journey-splash-play-btn').click(),
    'Settings open': (k) => k.window.openSettingsPanel(),
    'the black between clubs': (k) => { k.$('gap-view').classList.remove('hidden'); },
    'the flip still running': () => {},
  };
  for (const [what, set] of Object.entries(calm)) {
    const k = boot(what === 'the flip still running' ? at(12, 0) : SPLASH);
    try {
      await ticks();
      if (what === 'the flip still running') {
        k.$('toggle-btn').click();
        await ticks(2);
        assert.ok(k.document.querySelector('.jm-stinger'), what);
      }
      set(k);
      const already = k.anims.length;
      k.count({ journey: 8, trek: 5 });
      assert.equal(k.playing(), null, what);
      assert.equal(k.document.querySelector('.jm-turn'), null, what);
      assert.equal(k.anims.length, already, what);
      if (k.up('journey-chip')) assert.equal(chipText(k, 'journey'), '8', what);
    } finally {
      k.close();
    }
  }
});

test('Settings opened in the middle of a turn: it stops within a moment and the number stands', async () => {
  const k = boot(SPLASH);
  try {
    await ticks();
    k.count({ journey: 8, trek: 5 });
    assert.equal(k.playing(), 'journey-count');
    k.window.openSettingsPanel();
    await wait(250);
    assert.equal(k.playing(), null);
    assert.equal(k.document.querySelector('.jm-turn'), null);
    assert.equal(k.live().length, 0);
    assert.equal(chipText(k, 'journey'), '8');
  } finally {
    k.close();
  }
});

test('?lowPower=1, reduced motion, configure mode and a module that never came: nothing moves, nothing is missing', async () => {
  for (const [what, options] of [
    ['lowPower', { url: 'https://example.test/?lowPower=1' }],
    ['reduced motion', { motion: false }],
    ['no module', { joy: null }],
  ]) {
    const k = boot(SPLASH, options);
    try {
      await ticks();
      k.count({ journey: 8, trek: 5 });
      assert.equal(chipText(k, 'journey'), '8', what);
      assert.equal(k.anims.length, 0, what);
      assert.equal(k.document.querySelector('.jm-turn'), null, what);
    } finally {
      k.close();
    }
  }
  const configure = boot(SPLASH, { url: 'https://example.test/?configure=1' });
  try {
    await ticks();
    assert.equal(configure.window.journeyJoy, undefined, 'configure mode never starts it');
  } finally {
    configure.close();
  }
});

test('Backwards Night: the turning digits are the ones on the screen', async () => {
  const k = boot(SPLASH, { byClub: { journey: 12, trek: 5 } });
  try {
    await ticks();
    k.window.setBackwardsNight(true);
    assert.equal(chipText(k, 'journey'), '21');
    k.count({ journey: 13, trek: 5 });
    await ticks(2);
    assert.equal(chipText(k, 'journey'), '31', 'the real number, backwards');
    assert.deepEqual([...k.document.querySelectorAll('.jm-turn-digit')].map((d) => d.dataset.ch), ['1', '2', '3'], 'the 1 stays, the 2 becomes a 3');
    assert.equal(k.document.querySelector('.jm-turn').textContent, '', 'nothing in it for the backwards code to turn round');
    k.window.setBackwardsNight(false);
    await wait(1000);
    assert.equal(chipText(k, 'journey'), '13');
  } finally {
    k.close();
  }
});

/* ── Make room for a friend ──────────────────────────────────────────── */
const BLACK = at(18, 29); // the black before Journey
const BOTH = at(18, 59); // the black between Journey and Trek: both clubs are welcomed
async function intoBlack(k) {
  await ticks();
  k.window.refreshGap(); // the page's own one-second look, now
  assert.equal(k.up('gap-view'), true, 'the black is up');
}

test('a second name joins a welcome: the words are right at once, a copy in three whole pieces plays over them', async () => {
  const k = boot(BLACK);
  try {
    await intoBlack(k);
    const before = k.document.querySelectorAll('*').length;
    k.hand('a', 'Mia');
    assert.equal(k.names('journey'), 'Mia!');
    assert.equal(k.anims.length, 0, 'the first name has only its entrance in the stylesheet');

    k.hand('b', 'Theo');
    assert.equal(k.playing(), 'friend');
    assert.equal(k.names('journey'), 'Mia & Theo!', 'the page’s one text');
    assert.deepEqual(k.copy(), ['Mia', '& Theo', '!']);
    const layer = k.document.querySelector('.jm-friend');
    assert.equal(layer.getAttribute('aria-hidden'), 'true', 'not read out twice');
    assert.equal(layer.parentElement, k.$('gap-view'), 'over the card and not in it: the card would cut the name off');
    for (const a of k.live()) {
      for (const f of a.frames) for (const key of Object.keys(f)) assert.ok(['transform', 'opacity', 'offset', 'easing'].includes(key), key);
      if (a.el !== k.document.querySelector('.gap-welcome-names')) assert.match(a.frames.at(-1).transform, /^(translateX\(0px\) scale\(1,1\)|translate\(0px, 0px\) rotate\(0deg\) scale\(1, 1\))$/, `every piece ends on the real word: ${a.frames.at(-1).transform}`);
    }
    // The card takes the knock when he arrives, once.
    const knock = k.live().find((a) => a.el === k.$('gap-welcome-journey'));
    assert.deepEqual([knock.options.delay, knock.options.duration], [330, 240]);

    await wait(1200);
    assert.equal(k.playing(), null);
    assert.equal(k.live().length, 0);
    assert.deepEqual(k.copy(), []);
    assert.equal(k.document.querySelectorAll('*').length, before);
    assert.equal(k.names('journey'), 'Mia & Theo!');
  } finally {
    k.close();
  }
});

test('after a short first name the "!" is past WELCOME before it is as high as that word; after a longer one it goes as the owner saw it', async () => {
  for (const [first, short] of [['J', true], ['Jo', true], ['Eli', true], ['Theodore', false]]) {
    const k = boot(BLACK);
    try {
      await intoBlack(k);
      // Every letter is 20 wide from 0 on; the names' line stands on 0, its capitals are 72 tall.
      const welcome = { left: 0, right: 110, top: -180, bottom: -130, width: 110, height: 50 };
      k.document.querySelector('#gap-welcome-journey .gap-welcome-kicker').getBoundingClientRect = () => welcome;
      k.hand('a', first);
      k.hand('b', 'Anne');
      assert.equal(k.playing(), 'friend', first);
      assert.deepEqual(k.copy(), short ? [first, '!', '& Anne'] : [first, '& Anne', '!'], `${first}: the newcomer’s name is never covered either`);
      const bang = k.live().find((a) => a.el.textContent === '!' && a.el.className === 'jm-friend-word');
      const home = (first.length + 7) * 20;
      let high = 0;
      for (const f of bang.frames) {
        const [x, y, sy] = /translate\((-?[\d.]+)px, (-?[\d.]+)px\).* scale\(-?[\d.]+, (-?[\d.]+)\)/.exec(f.transform).slice(1).map(Number);
        if (y - 72 * sy >= welcome.bottom) continue;
        high += 1;
        assert.ok(home + x >= welcome.right - 0.5, `${first}: at ${home + x} px when it is at ${y}`);
      }
      assert.ok(high > 3, 'it goes up beside the word');
      assert.match(bang.frames.at(-1).transform, /translate\(0px, 0px\) rotate\(0deg\) scale\(1, 1\)/);
    } finally {
      k.close();
    }
  }
});

test('three in a row, the card going, the black lifting: the words just stand, and no copy of a name stays', async () => {
  const k = boot(BLACK);
  try {
    await intoBlack(k);
    k.hand('a', 'Mia');
    k.hand('b', 'Theo');
    assert.equal(k.copy().length, 3);
    k.hand('c', 'Ruth');
    assert.deepEqual(k.copy(), [], 'the third name ends the move at once');
    assert.equal(k.names('journey'), 'Mia, Theo & Ruth!');
    assert.equal(k.playing(), null);
    assert.equal(k.live().length, 0);
  } finally {
    k.close();
  }
  const gone = boot(BLACK);
  try {
    await intoBlack(gone);
    gone.hand('a', 'Mia');
    gone.hand('b', 'Theo');
    assert.equal(gone.copy().length, 3);
    gone.window.dismissGap();
    assert.deepEqual(gone.copy(), [], 'the operator put the black away');
    assert.doesNotMatch(gone.$('gap-view').textContent, /Mia|Theo/);
    assert.equal(gone.live().length, 0);
  } finally {
    gone.close();
  }
});

test('two clubs at once: Trek’s newcomer has the open side; Journey’s would have to cross Trek’s card, so the words just change', async () => {
  const k = boot(BOTH);
  try {
    await intoBlack(k);
    k.hand('a', 'Mia');
    k.hand('b', 'Ruth', 'Trek');
    k.hand('c', 'Theo');
    assert.equal(k.names('journey'), 'Mia & Theo!');
    assert.deepEqual(k.copy(), []);
    k.hand('d', 'Eli', 'Trek');
    assert.equal(k.names('trek'), 'Ruth & Eli!');
    assert.deepEqual(k.copy(), ['Ruth', '& Eli', '!']);
  } finally {
    k.close();
  }
});

test('a long pair, Backwards Night, reduced motion, ?lowPower=1: the words change as they always did', async () => {
  const cases = {
    'the letters get smaller': [{}, () => {}, 'Maximiliana', 'Anne-Marie', 'Maximiliana & Anne-Marie!'],
    'Backwards Night': [{}, (k) => k.window.setBackwardsNight(true), 'Mia', 'Zoë', '!ëoZ & aiM'],
    'reduced motion': [{ motion: false }, () => {}, 'Mia', 'Theo', 'Mia & Theo!'],
    lowPower: [{ url: 'https://example.test/?lowPower=1' }, () => {}, 'Mia', 'Theo', 'Mia & Theo!'],
  };
  for (const [what, [options, set, one, two, words]] of Object.entries(cases)) {
    const k = boot(BLACK, options);
    try {
      await intoBlack(k);
      set(k);
      k.hand('a', one);
      await ticks(2);
      k.hand('b', two);
      await ticks(2);
      assert.equal(k.names('journey'), words, what);
      assert.deepEqual(k.copy(), [], what);
      assert.equal(k.anims.length, 0, what);
    } finally {
      k.close();
    }
  }
});

test('a welcome’s names are never kept, written to the console or put in an address', async () => {
  const said = [];
  const k = boot(BLACK);
  try {
    for (const how of ['log', 'info', 'warn', 'error', 'debug']) k.window.console[how] = (...a) => said.push(a.join(' '));
    await intoBlack(k);
    k.hand('a', 'Maximiliana');
    k.hand('b', 'Zoë');
    assert.equal(k.playing(), 'friend');
    await wait(1200);
    const kept = JSON.stringify([{ ...k.window.localStorage }, { ...k.window.sessionStorage }, said, k.window.location.href, k.fetchLog]);
    assert.doesNotMatch(kept, /Maximiliana|Zoë/);
  } finally {
    k.close();
  }
});

/* ── The marble ──────────────────────────────────────────────────────── */
const NIGHT = 'journey.marbles';

/** jsdom lays nothing out: the ring's place comes from the same sums as style.css (--u, 19.2 px at 1080p). */
function marbleBoot(nowMs, options = {}) {
  const { size: [w, h] = [1920, 1080] } = options;
  const k = boot(nowMs, options);
  const u = Math.min(w * 0.0125, h * 0.017778);
  const css = k.window.getComputedStyle;
  k.window.getComputedStyle = (el, pseudo) => {
    if (pseudo !== '::after') return css(el);
    return { display: options.noRing ? 'none' : 'block', left: `${9 * u}px`, top: `${h / 2 - (el.id === 'trek-card' ? 8 : 2.1) * u}px`, width: `${4.8 * u}px` };
  };
  for (const id of ['journey-splash', 'trek-card']) {
    k.$(id).getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: w, bottom: h, width: w, height: h });
    Object.defineProperty(k.$(id), 'clientWidth', { value: w });
    Object.defineProperty(k.$(id), 'clientHeight', { value: h });
  }
  /** The page's clock jumps; its two-second look comes round. */
  k.later = (ms) => { pinClock(k.window, k.window.Date.now() + ms); k.window.marbleWatch(); };
  k.marble = () => k.document.querySelectorAll('.jm-marble').length;
  k.press = (type, on = k.document, init = {}) => on.dispatchEvent(new k.window[init.kind ?? 'Event'](type, { bubbles: true, ...init }));
  return k;
}
/** The page has settled (its own start counts as a touch), and the waiting begins. */
const quietNow = async (k) => { await ticks(); k.window.eval('joyTouchedAt = 0'); k.later(0); };
const looks = (k, id) => k.$(id).hasAttribute('data-marble');

test('the marble’s ground is the edge of the wave on the screen, Journey’s and Trek’s', async () => {
  const css = readFileSync(new URL('../public/src/style.css', import.meta.url), 'utf8');
  const k = marbleBoot(SPLASH);
  try {
    await ticks();
    for (const [club, name] of [['journey', '--jr-art-wave'], ['trek', '--jr-art-wave-trek']]) {
      const edge = waveEdge(css, name);
      const table = k.window.eval(`MARBLE_GROUND.${club}`);
      let worst = 0;
      // From the ring to the furthest the ball goes; the wave is 151.2 px high at 1080p. The two waves
      // cross in a corner at 63%, and a ball this size does not get right down into it.
      for (let p = 9; p <= 86; p += 1) worst = Math.max(worst, Math.abs(k.window.marbleGround(table, p) - edge(p / 100) * 151.2));
      assert.ok(worst < 6.5, `${club}: the table is ${worst.toFixed(1)} px off the picture`);
    }
  } finally {
    k.close();
  }
});

/** The upper edge of a wave picture: 0 to 1 down its box, at 0 to 1 across. Its two shapes are lines and curves only. */
function waveEdge(css, name) {
  const uri = new RegExp(`${name}: url\\("([^"]+)"\\)`).exec(css)[1];
  const [, , width, height] = /viewBox='([^']+)'/.exec(uri)[1].split(' ').map(Number);
  const lines = [];
  for (const [, matrix, d] of uri.matchAll(/transform='matrix\(([^)]+)\)' d='([^']+)'/g)) {
    const m = matrix.split(' ').map(Number);
    const put = (x, y) => [(x * m[0] + y * m[2] + m[4]) / width, (x * m[1] + y * m[3] + m[5]) / height];
    const bits = d.match(/[A-Z]|-?[\d.]+/g);
    let cmd = '';
    let i = 0;
    let from = null;
    let [x, y] = [0, 0];
    const to = (a, b) => { const p = put(a, b); if (from) lines.push([from, p]); from = p; };
    while (i < bits.length) {
      if (/[A-Z]/.test(bits[i])) { cmd = bits[i]; i += 1; if (cmd === 'Z') continue; }
      const c = bits.slice(i, i + (cmd === 'C' ? 6 : 2)).map(Number);
      i += c.length;
      if (cmd === 'M') from = null;
      if (cmd === 'C') {
        for (let n = 1; n <= 100; n += 1) {
          const t = n / 100;
          const q = 1 - t;
          to(q ** 3 * x + 3 * q * q * t * c[0] + 3 * q * t * t * c[2] + t ** 3 * c[4], q ** 3 * y + 3 * q * q * t * c[1] + 3 * q * t * t * c[3] + t ** 3 * c[5]);
        }
      } else {
        assert.ok(cmd === 'M' || cmd === 'L', `a shape this test cannot read: ${cmd}`);
        to(...c);
      }
      [x, y] = c.slice(-2);
    }
  }
  assert.ok(lines.length > 100, name);
  return (p) => Math.min(...lines.filter(([a, b]) => Math.min(a[0], b[0]) <= p && Math.max(a[0], b[0]) >= p && a[0] !== b[0])
    .map(([a, b]) => a[1] + ((b[1] - a[1]) * (p - a[0])) / (b[0] - a[0])));
}

test('the marble: 40 s on the waiting screen, rolls to the hollow, stops well short of the corner button, and the screen is as it was', async () => {
  const k = marbleBoot(SPLASH);
  try {
    await ticks();
    const before = k.document.querySelectorAll('*').length;
    await quietNow(k);
    k.later(39000);
    assert.equal(k.playing(), null, 'not yet');
    k.later(1000);
    assert.equal(k.playing(), 'marble');
    assert.equal(looks(k, 'journey-splash'), true, 'its ring has left the drawing');
    assert.equal(k.$('journey-splash').className, '', 'by an attribute: a class would look like a press to the phone remote');
    const layer = k.document.querySelector('#journey-splash > .jm-marble');
    assert.equal(layer.getAttribute('aria-hidden'), 'true');
    for (const a of k.live()) {
      for (const f of a.frames) for (const key of Object.keys(f)) assert.ok(['transform', 'opacity', 'offset', 'easing'].includes(key), key);
      assert.doesNotMatch(JSON.stringify(a.frames), /NaN|null|Infinity/);
    }
    // Where it goes: ring at 9.6 u; stops in the hollow near 76%, turns back by 85%; the button begins at 94%.
    const ball = k.live().find((a) => a.el.className === 'jm-marble-ball');
    const xs = ball.frames.map((f) => (9.6 * 19.2 + Number(/translate\((-?[\d.]+)px/.exec(f.transform)[1])) / 19.2);
    assert.ok(Math.max(...xs) > 80 && Math.max(...xs) < 90, `furthest ${Math.max(...xs)}%`);
    assert.ok(xs.at(-1) > 70 && xs.at(-1) < 80, `stops at ${xs.at(-1)}%`);
    // Dropped, not thrown: the first time it is on the ground it has not moved along.
    const all = ball.options.delay + ball.options.duration;
    assert.ok(all > 5000 && all < 6500, `${all} ms`);
    // The ring starts to come back just before the ball is under.
    const ring = k.live().find((a) => a.el.className === 'jm-marble-ring');
    assert.equal(ring.options.delay, all - 110);
    assert.equal(ring.frames.at(-1).transform, 'scale(1)');
    // The end: nothing left of it.
    k.window.journeyJoy.director.done('marble');
    assert.equal(k.live().length, 0);
    assert.equal(looks(k, 'journey-splash'), false);
    assert.equal(k.document.querySelectorAll('*').length, before);
  } finally {
    k.close();
  }
});

test('about every three minutes, five a night at most, also over a page that starts again; the next night begins anew', async () => {
  const k = marbleBoot(SPLASH);
  try {
    await ticks();
    await quietNow(k);
    let rolled = 0;
    const step = (ms) => { k.later(ms); if (k.playing() === 'marble') { rolled += 1; k.window.journeyJoy.director.done('marble'); } };
    step(40000);
    assert.equal(rolled, 1);
    step(170000);
    assert.equal(rolled, 1, 'not again within three minutes');
    step(10000);
    assert.equal(rolled, 2);
    assert.equal(k.window.localStorage.getItem(NIGHT), '2026-10-07 2', 'a date and a number, nothing else');
    for (let i = 0; i < 6; i += 1) step(180000);
    assert.equal(rolled, 5, 'five a night');
  } finally {
    k.close();
  }
  for (const [kept, rolls] of [['2026-10-07 5', false], ['2026-10-06 5', true], ['nonsense', true]]) {
    const again = marbleBoot(SPLASH);
    try {
      again.window.localStorage.setItem(NIGHT, kept);
      await ticks();
      await quietNow(again);
      again.later(40000);
      assert.equal(again.playing() === 'marble', rolls, kept);
    } finally {
      again.close();
    }
  }
});

test('any mouse move, touch, key or remote press stops it: gone in 280 ms with the ring back, and 40 s of quiet before the next', async () => {
  const stops = {
    'the mouse': (k) => k.press('mousemove', k.document.body, { kind: 'MouseEvent', screenX: 300, screenY: 200 }),
    'a touch': (k) => k.press('touchstart', k.document.body),
    'a click': (k) => k.press('pointerdown', k.document.body),
    'the wheel': (k) => k.press('wheel', k.document.body),
    'a key': (k) => k.press('keydown', k.document.body, { kind: 'KeyboardEvent', key: 'a' }),
    'the phone remote': (k) => k.window.journeyRemote.command({ id: 'x', action: 'volume', data: 1 }),
  };
  for (const [what, stop] of Object.entries(stops)) {
    const k = marbleBoot(SPLASH);
    try {
      await ticks();
      await quietNow(k);
      k.later(40000);
      assert.equal(k.playing(), 'marble', what);
      stop(k);
      assert.equal(k.playing(), null, what);
      const fade = k.live().filter((a) => a.options.duration === 280);
      assert.deepEqual(fade.map((a) => a.el.className).sort(), ['jm-marble', 'jm-marble-ring'], `${what}: the ball fades, the ring grows back`);
      await wait(400);
      assert.equal(k.marble(), 0, what);
      assert.equal(looks(k, 'journey-splash'), false, what);
      assert.equal(k.live().length, 0, what);
      k.later(170000);
      assert.equal(k.playing(), null, what);
      k.later(10000);
      assert.equal(k.playing(), 'marble', `${what}: another one, three minutes after the last`);
    } finally {
      k.close();
    }
  }
  // Someone has been at it: the 40 s begin again. A mouse that lies still is nobody.
  const k = marbleBoot(SPLASH);
  try {
    await ticks();
    await quietNow(k);
    k.press('mousemove', k.document.body, { kind: 'MouseEvent', screenX: 300, screenY: 200 });
    k.later(30000);
    k.press('mousemove', k.document.body, { kind: 'MouseEvent', screenX: 310, screenY: 200 });
    k.later(39000);
    assert.equal(k.playing(), null);
    k.press('mousemove', k.document.body, { kind: 'MouseEvent', screenX: 310, screenY: 200 });
    k.later(1000);
    assert.equal(k.playing(), 'marble');
  } finally {
    k.close();
  }
});

test('Begin Video stops it and none rolls during the lesson, Settings, the black, or on the framed lobby', async () => {
  const k = marbleBoot(SPLASH);
  try {
    await ticks();
    await quietNow(k);
    k.later(40000);
    assert.equal(k.playing(), 'marble');
    k.$('journey-splash-play-btn').click();
    await wait(450);
    assert.equal(k.playing(), null);
    assert.equal(k.marble(), 0);
    assert.equal(looks(k, 'journey-splash'), false);
    for (let i = 0; i < 4; i += 1) k.later(180000);
    assert.equal(k.playing(), null, 'the lesson');
  } finally {
    k.close();
  }
  const quiet = {
    Settings: [SPLASH, (o) => o.window.openSettingsPanel()],
    'the black between clubs': [SPLASH, (o) => o.$('gap-view').classList.remove('hidden')],
    'the framed lobby by day': [at(12, 0), () => {}],
  };
  for (const [what, [when, set]] of Object.entries(quiet)) {
    const o = marbleBoot(when);
    try {
      await ticks();
      set(o);
      for (let i = 0; i < 3; i += 1) o.later(60000);
      assert.equal(o.playing(), null, what);
      assert.equal(o.marble(), 0, what);
    } finally {
      o.close();
    }
  }
});

test('Trek’s card: never by itself, only after a child has checked in, and not under someone’s hand', async () => {
  const k = marbleBoot(TREK);
  try {
    await ticks();
    k.window.pollSchedule();
    assert.equal(k.up('trek-view'), true);
    for (let i = 0; i < 5; i += 1) k.later(60000);
    assert.equal(k.playing(), null, 'not on a timer');
    k.window.marbleAfterCheckin();
    assert.equal(k.playing(), 'marble');
    assert.ok(k.document.querySelector('#trek-card > .jm-marble'));
    assert.equal(looks(k, 'trek-card'), true);
    assert.equal(looks(k, 'journey-splash'), false);
  } finally {
    k.close();
  }
  const real = marbleBoot(TREK);
  try {
    await ticks();
    real.window.pollSchedule();
    await quietNow(real);
    real.count({ journey: 7, trek: 6 });
    assert.equal(real.playing(), 'trek-count');
    await wait(1500);
    assert.equal(real.playing(), 'marble', 'the number turns over, and then the marble');
  } finally {
    real.close();
  }
  const touched = marbleBoot(TREK);
  try {
    await ticks();
    touched.window.pollSchedule();
    touched.press('pointerdown', touched.document.body);
    touched.window.marbleAfterCheckin();
    assert.equal(touched.playing(), null);
  } finally {
    touched.close();
  }
});

test('a check-in while the marble rolls: the number waits for it, then turns once to the newest', async () => {
  const k = marbleBoot(SPLASH);
  try {
    await ticks();
    await quietNow(k);
    k.later(40000);
    assert.equal(k.playing(), 'marble');
    k.count({ journey: 8, trek: 5 });
    k.count({ journey: 9, trek: 5 });
    assert.equal(k.playing(), 'marble');
    k.window.journeyJoy.director.done('marble');
    await wait(250);
    assert.equal(k.playing(), 'journey-count');
    assert.equal(chipText(k, 'journey'), '9');
  } finally {
    k.close();
  }
});

test('no marble: a phone held upright (no ring), a screen where it would not stop short of the button, reduced motion, ?lowPower=1; every wide screen has one', async () => {
  for (const [what, options, rolls] of [
    ['a phone held upright', { size: [390, 844], noRing: true }, false],
    ['reduced motion', { motion: false }, false],
    ['lowPower', { url: 'https://example.test/?lowPower=1' }, false],
    ['4K', { size: [3840, 2160] }, true],
    ['a small TV', { size: [1280, 720] }, true],
    ['a laptop', { size: [1366, 768] }, true],
  ]) {
    const k = marbleBoot(SPLASH, options);
    try {
      await ticks();
      await quietNow(k);
      k.later(40000);
      assert.equal(k.playing(), rolls ? 'marble' : null, what);
      assert.equal(k.anims.length > 0, rolls, what);
      assert.equal(looks(k, 'journey-splash'), rolls, what);
    } finally {
      k.close();
    }
  }
});

test('Backwards Night: the marble rolls as on any night', async () => {
  const k = marbleBoot(SPLASH);
  try {
    await ticks();
    k.window.setBackwardsNight(true);
    await quietNow(k);
    k.later(40000);
    assert.equal(k.playing(), 'marble');
    assert.equal(k.document.querySelector('.jm-marble').textContent, '', 'nothing in it to turn round');
  } finally {
    k.close();
  }
});
