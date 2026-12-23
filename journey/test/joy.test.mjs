// The joyful moves in the Journey room (src/schedule/35-joy.js; docs/rules/joy.md).
// The moves' numbers and the "one thing at a time" keeper are shared/joy.js and
// have their own tests (shared/joy.test.js). Here: that the page asks for a move
// at the right moment and never at a calm one, that the real words and numbers
// are right the whole time, and that nothing is left behind.
//
// jsdom cannot import() a module, move anything or measure a word: the module
// comes in through the page's test seam, animate() only takes notes, and every
// letter is 20 by 40.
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
    window.HTMLCanvasElement.prototype.getContext = () => null;
    window.Range.prototype.getBoundingClientRect = function rect() {
      const x = this.startOffset * 20;
      return { left: x, right: x + 20, top: 0, bottom: 40, width: 20, height: 40, x, y: 0 };
    };
  }, url);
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
