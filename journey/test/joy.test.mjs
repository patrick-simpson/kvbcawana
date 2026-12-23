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
  const k = bootKiosk(ROUTES, { 'journey.captions': 'off', [COUNTS]: counts(byClub, nowMs) }, undefined, (window) => {
    pinClock(window, nowMs);
    window.journeyClubNightModule = clubNight;
    window.journeyTransitionGapModule = gapRule;
    if (joy) window.journeyJoyModule = joy;
    window.matchMedia = (query) => ({ matches: !motion && /prefers-reduced-motion:\s*reduce/.test(query), media: query, addEventListener() {}, removeEventListener() {} });
    window.Element.prototype.animate = function animate(frames, options) {
      const anim = { el: this, frames, options, live: true, cancel() { this.live = false; } };
      anims.push(anim);
      return anim;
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
