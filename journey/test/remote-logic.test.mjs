// The phone remote's words and choices (public/remote/logic.js), pure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import {
  answersFor, beginWords, cleanAnswersFile, describeNow, formatTime, lastWords, layoutMode, needsConfirm, pickKiosk, pressWords, slidesButton, videoPosition, volumeView,
  CHOICES, PRESS_ANSWER_MS, REASON_WORDS, SLIDES_CONFIRM_WORDS,
} from '../public/remote/logic.js';
import { JOURNEY_PICKER_CHOICES, JOURNEY_REMOTE_REASONS, sanitizeJourneyRemote } from '../../shared/journeyRemote.js';
import { createLookup } from '../../site/cast/bible/lookup.js';
import * as logic from '../public/remote/logic.js';

const VERSES = JSON.parse(readFileSync(new URL('../public/core-verses.json', import.meta.url), 'utf8'));
const slides = (n, of, kind = 'title', lines = []) => ({ view: 'slides', week: 5, title: 'Unit 2, Lesson 1: Worldview', preview: false, wait: null, slide: { n, of, kind, heading: null, lines }, last: null, at: null });

test('which screen the readout follows', () => {
  const off = { id: 'a', name: 'A', online: false, now: slides(1, 5) };
  const idle = { id: 'b', name: 'B', online: true, now: { view: 'checkin' } };
  const lesson = { id: 'c', name: 'C', online: true, now: slides(2, 5) };
  assert.equal(pickKiosk([off, idle, lesson]).id, 'c', 'the first online one showing a lesson');
  assert.equal(pickKiosk([off, idle]).id, 'b', 'else the first online');
  assert.equal(pickKiosk([off]).id, 'a', 'else the first');
  assert.equal(pickKiosk([]), null);
});

test('the readout in plain words', () => {
  const k = (now, online = true) => ({ id: 'x', name: 'Journey kiosk', online, now });
  assert.equal(describeNow(k(slides(3, 5, 'misconception'))).main, 'Slides 3 of 5');
  assert.equal(describeNow(k(slides(3, 5, 'misconception'))).sub, 'Week 5 · Unit 2, Lesson 1: Worldview');
  assert.equal(describeNow(k(slides(3, 5, 'misconception'))).detail, 'Misconception');
  const at = '2026-10-13T23:00:00.000Z';
  const video = { view: 'video', week: 5, title: 'T', video: { t: 765, d: 902, paused: false, muted: true }, at };
  const d = describeNow(k(video), { serverNowMs: Date.parse(at) + 5000 });
  assert.equal(d.main, 'Video 12:50 / 15:02', 'a playing video runs on from its report');
  assert.equal(d.detail, 'Playing · muted');
  assert.equal(describeNow(k({ ...video, video: { ...video.video, paused: true } }), { serverNowMs: Date.parse(at) + 5000 }).main, 'Video 12:45 / 15:02');
  assert.equal(describeNow(k({ view: 'checkin', week: 5, title: 'T' })).main, 'Check-in display');
  assert.equal(describeNow(k({ view: 'trek' })).main, 'Trek card');
  assert.equal(describeNow(k({ view: 'splash', week: 5, title: 'T', resume: 252 })).detail, 'It can resume at 4:12.');
  assert.equal(describeNow(k(null)).main, 'Asking the screen…');
  assert.equal(describeNow(k(null, false)).main, 'Screen offline');
  assert.equal(describeNow(null).main, 'No Journey screen yet');
  assert.equal(beginWords({ view: 'splash', resume: 252 }), 'Resume at 4:12');
  assert.equal(beginWords({ view: 'checkin' }), 'Begin lesson');
});

test('a report is never run on for long, nor past the end', () => {
  const at = '2026-10-13T23:00:00.000Z';
  const now = { video: { t: 890, d: 902, paused: false }, at };
  assert.equal(videoPosition(now, Date.parse(at) + 60000), 902);
  assert.equal(videoPosition({ video: { t: 10, d: 902, paused: false }, at }, Date.parse(at) + 600000), 40);
  assert.equal(formatTime(3725), '1:02:05');
});

test('every skip reason the kiosk can give has words', () => {
  for (const r of JOURNEY_REMOTE_REASONS) assert.equal(typeof REASON_WORDS[r], 'string', r);
  assert.equal(lastWords({ last: { action: 'slide-next', ok: true } }), 'Next: done ✓');
  assert.equal(lastWords({ last: { action: 'unmute', ok: false, reason: 'sound-blocked' } }), `Unmute skipped: ${REASON_WORDS['sound-blocked']}`);
  assert.deepEqual(CHOICES.map((c) => c.choice).sort(), [...JOURNEY_PICKER_CHOICES].sort());
});

test('a pick asks first only over a running lesson (a screen waiting for a person skips it anyway)', () => {
  assert.equal(needsConfirm({ view: 'video' }), true);
  assert.equal(needsConfirm({ view: 'slides' }), true);
  assert.equal(needsConfirm({ view: 'intro' }), true);
  assert.equal(needsConfirm({ view: 'checkin', wait: 'reader' }), false, 'the kiosk skips it as reader-open, confirmed or not');
  assert.equal(needsConfirm({ view: 'splash' }), false);
  assert.equal(needsConfirm({ view: 'checkin' }), false);
  assert.equal(needsConfirm(null), false);
});

test('sample answers match the wall by exact text; an edit hides them; no file, no section', () => {
  const file = cleanAnswersFile({
    version: 1,
    weeks: { 5: [{ q: 'One?', answer: 'A', scripture: 'John 1:1', at: 60 }, { q: 'Two?', answer: 'B', scripture: null, at: null }, { q: 'Three?', answer: 'C', scripture: null, at: 5 }] },
  });
  const q = (lines) => slides(5, 7, 'questions', lines);
  assert.deepEqual(answersFor(file, q(['Three?', 'One?'])).items.map((a) => a.answer), ['C', 'A'], 'in the wall\'s order');
  assert.deepEqual(answersFor(file, q(['One?', 'Two (edited)?', 'Three?'])), { edited: true });
  assert.deepEqual(answersFor(file, q(['one?'])), { edited: true }, 'exact text, case included');
  assert.equal(answersFor(null, q(['One?'])), null);
  assert.equal(answersFor(file, slides(3, 7, 'misconception')), null);
  assert.equal(answersFor(file, { ...q(['One?']), week: 6 }), null);
  assert.equal(cleanAnswersFile({ version: 2, weeks: {} }), null);
  assert.deepEqual(cleanAnswersFile({ version: 1, weeks: { 5: [{ q: 'x', answer: 1 }], abc: [] } }).weeks, {});
});

test('the volume control: the level in plain words, and which buttons can do something', () => {
  const v = (volume, muted = false) => ({ t: 1, d: 10, paused: false, muted, volume });
  assert.deepEqual(volumeView(v(60)), { text: 'Volume 60%', pct: 60, down: true, up: true });
  assert.deepEqual(volumeView(v(0)), { text: 'Volume 0%', pct: 0, down: false, up: true });
  assert.deepEqual(volumeView(v(100)), { text: 'Volume 100%', pct: 100, down: true, up: false });
  assert.equal(volumeView(v(100, true)).up, true, 'raising while muted unmutes, so + stays on');
  assert.equal(volumeView(v(30, true)).text, 'Volume 30% · muted');
  assert.equal(volumeView(v(140)).pct, 100, 'clamped');
  // No video showing: both off.
  assert.deepEqual(volumeView(null), { text: 'Volume: no video', pct: null, down: false, up: false });
  // A kiosk too old to report a level: the buttons still work, the words stay plain.
  assert.deepEqual(volumeView({ t: 1, d: 10, paused: false, muted: false }), { text: 'Volume', pct: null, down: true, up: true });
});

test('a skip whose reason is the waiting line already showing is not said twice', () => {
  const now = { view: 'slides', wait: 'settings', last: { action: 'slide-next', ok: false, reason: 'settings-open' } };
  assert.equal(lastWords(now), 'Next skipped.');
  assert.equal(lastWords({ ...now, wait: null }), `Next skipped: ${REASON_WORDS['settings-open']}`);
  assert.equal(lastWords({ ...now, wait: 'reader' }), `Next skipped: ${REASON_WORDS['settings-open']}`, 'a different wait: the reason in full');
});

test('this phone\'s press: sending, sent, no answer; the screen naming its id hands over to lastWords', () => {
  const at = 1000;
  assert.equal(pressWords(null, null, at), null);
  assert.deepEqual(pressWords({ action: 'slide-next', id: null, at }, null, at), { text: 'Next: sending…', ok: null });
  const sent = { action: 'slide-next', id: 'r9', at };
  assert.deepEqual(pressWords(sent, { last: { id: 'r8', action: 'slide-next', ok: true } }, at + 500), { text: 'Next: sent, waiting for the screen…', ok: null });
  assert.equal(pressWords(sent, { last: { id: 'r9', action: 'slide-next', ok: true } }, at + 500), null, 'answered');
  const late = pressWords(sent, null, at + PRESS_ANSWER_MS + 1);
  assert.equal(late.ok, false);
  assert.match(late.text, /^Next: sent, but no screen has answered yet/);
  assert.equal(pressWords(sent, null, at + 300, 200).ok, false, 'the wait is tunable');
  assert.equal(pressWords({ action: 'volume', id: null, at }, null, at).text, 'Volume: sending…');
});

test('which controls lead, and the Start teaching slides button for each view', () => {
  assert.equal(layoutMode(null), '');
  assert.equal(layoutMode({ view: 'video' }), 'video');
  assert.equal(layoutMode({ view: 'intro' }), 'video');
  assert.equal(layoutMode({ view: 'slides' }), 'slides');
  assert.equal(layoutMode({ view: 'splash' }), 'splash');
  assert.equal(layoutMode({ view: 'checkin' }), 'other');
  assert.deepEqual(slidesButton({ view: 'slides' }), { hidden: true, label: 'Start teaching slides', confirm: false });
  assert.deepEqual(slidesButton({ view: 'video' }), { hidden: false, label: 'Skip to teaching slides', confirm: true });
  assert.equal(slidesButton({ view: 'intro' }).confirm, true, 'a lesson starting is a running lesson');
  assert.deepEqual(slidesButton({ view: 'splash' }), { hidden: false, label: 'Skip to teaching slides', confirm: false });
  assert.deepEqual(slidesButton({ view: 'checkin' }), { hidden: false, label: 'Start teaching slides', confirm: false });
  assert.deepEqual(slidesButton(null), { hidden: false, label: 'Start teaching slides', confirm: false });
  assert.equal(SLIDES_CONFIRM_WORDS, 'Tap again to end the video');
});

test('End video shows only over a video or the lesson intro, and always asks for a second tap (owner 2026-10-28)', () => {
  for (const view of ['video', 'intro']) {
    assert.deepEqual(logic.endVideoButton({ view }), { hidden: false, label: 'End video', confirm: true });
  }
  for (const view of ['splash', 'slides', 'checkin', 'trek', 'idle']) {
    assert.equal(logic.endVideoButton({ view }).hidden, true, view);
  }
  assert.equal(logic.endVideoButton(null).hidden, true);
  assert.equal(logic.END_CONFIRM_WORDS, 'Tap again to stop it');
  assert.equal(logic.ACTION_WORDS['video-end'], 'End video');
});

test('Go to the Journey screen shows only over the Check-in Display or Trek\'s card (owner 2026-10-28)', () => {
  for (const view of ['checkin', 'trek']) {
    assert.deepEqual(logic.journeyButton({ view }), { hidden: false, label: 'Go to the Journey screen' });
  }
  for (const view of ['splash', 'video', 'intro', 'slides', 'idle']) {
    assert.equal(logic.journeyButton({ view }).hidden, true, view);
  }
  assert.equal(logic.journeyButton(null).hidden, true);
  assert.equal(logic.ACTION_WORDS['show-journey'], 'Go to Journey');
  // The screen's answers read plainly on the phone.
  assert.equal(logic.lastWords({ last: { action: 'video-end', ok: true } }), 'End video: done ✓');
  assert.equal(logic.lastWords({ last: { action: 'show-journey', ok: false, reason: 'already' } }), 'Go to Journey skipped: It was already doing that.');
});

test('Scripture over the screen: Take it down in reach, only the pages there are, and a line that fits', () => {
  const sc = (n, of, view = 'splash') => ({ view, week: 5, title: 'T', scripture: { label: 'Psalm 23 (KJV)', n, of } });
  assert.equal(logic.takeDownPlace(null), '');
  assert.equal(logic.takeDownPlace({ view: 'splash' }), '');
  for (const view of ['splash', 'checkin', 'trek', 'video', 'intro', 'idle']) assert.equal(logic.takeDownPlace(sc(1, 1, view)), 'top', view);
  assert.equal(logic.takeDownPlace(sc(1, 1, 'slides')), 'pad', 'on the slides Back and Next stay where they are');
  assert.deepEqual(logic.pageButtons({ view: 'slides' }), { back: true, next: true });
  assert.deepEqual(logic.pageButtons(sc(1, 1)), { back: false, next: false });
  assert.deepEqual(logic.pageButtons(sc(1, 3)), { back: false, next: true });
  assert.deepEqual(logic.pageButtons(sc(2, 3)), { back: true, next: true });
  assert.deepEqual(logic.pageButtons(sc(3, 3)), { back: true, next: false });
  // The video's own buttons do not lead while a verse covers it.
  assert.equal(layoutMode(sc(1, 1, 'video')), 'other');
  assert.equal(layoutMode(sc(1, 1, 'slides')), 'slides');
  const words = (n, of) => logic.describeNow({ online: true, now: sc(n, of) }).detail;
  assert.equal(words(1, 1), 'Take it down when you are done.');
  assert.equal(words(1, 3), 'Back and Next turn its pages.');
});

test('a press that was not sent says so for a few seconds, and never turns into the tick of the press before it', () => {
  const failed = { action: 'slide-next', id: null, at: 1000, failed: logic.failWords(0), lastId: 'r1' };
  const before = { last: { id: 'r1', action: 'slide-next', ok: true } };
  assert.match(failed.failed, /^Not sent: this phone has no connection\. Press again\.$/);
  assert.match(logic.failWords(429), /^Too many presses at once/);
  assert.equal(logic.failWords(503), 'Not sent. Press again.');
  assert.equal(logic.failWords(400, 'The service said this.'), 'The service said this.');
  assert.deepEqual(pressWords(failed, before, 1500), { text: failed.failed, ok: false });
  assert.deepEqual(pressWords(failed, before, 1000 + logic.PRESS_FAILED_MS), { text: failed.failed, ok: false });
  assert.deepEqual(pressWords(failed, before, 1001 + logic.PRESS_FAILED_MS), { text: '', ok: false }, 'then nothing, not "Next: done"');
  assert.deepEqual(pressWords(failed, null, 9000), { text: '', ok: false });
  assert.equal(pressWords(failed, { last: { id: 'r2', action: 'slide-prev', ok: true } }, 9000), null, 'a newer press is told as usual');
});

test('the core verse: named and offered on that slide only, and never while a Scripture is up', () => {
  const verses = logic.cleanVersesFile(VERSES);
  const now = { ...slides(2, 7, 'verse'), week: 14 };
  assert.equal(logic.coreVerse(verses, now), 'Isaiah 33:17');
  assert.equal(describeNow({ online: true, now }, { verses }).detail, 'Verse · Isaiah 33:17');
  for (const kind of ['title', 'misconception', 'illumination', 'questions', 'template']) assert.equal(logic.coreVerse(verses, { ...now, slide: { ...now.slide, kind } }), '', kind);
  assert.equal(logic.coreVerse(verses, { ...now, scripture: { label: 'Isaiah 33:17 (KJV)', n: 1, of: 1 } }), '');
  assert.equal(logic.coreVerse(verses, { ...now, week: null }), '');
  // No list, or a bad one: no button, and the readout says what it did before.
  assert.equal(logic.coreVerse(null, now), '');
  assert.equal(describeNow({ online: true, now }).detail, 'Verse');
  assert.equal(logic.cleanVersesFile({ weeks: {} }), null);
  assert.deepEqual(logic.cleanVersesFile({ version: 1, weeks: { 1: 'John 3:16', 2: '<b>hello</b>', x: 'John 3:16' } }), { 1: 'John 3:16' });
});

test('all 32 core verses: a press the service takes, and words the King James lookup finds', async () => {
  const bible = new URL('../../site/cast/bible/', import.meta.url);
  const lookup = createLookup({
    base: bible,
    esv: async () => ({ ok: false, status: 0, body: null }),
    fetchFn: async (url) => ({ ok: true, json: async () => JSON.parse(await readFile(new URL(url), 'utf8')) }),
  });
  const verses = logic.cleanVersesFile(VERSES);
  assert.deepEqual(Object.keys(verses), Array.from({ length: 32 }, (_, i) => String(i + 1)));
  for (const [week, ref] of Object.entries(verses)) {
    for (const version of ['KJV', 'ESV']) assert.ok(sanitizeJourneyRemote('scripture', { ref, version }), `week ${week}: ${ref}`);
    const found = await lookup.look(ref, 'KJV');
    assert.ok(found.ok, `week ${week}: ${ref}: ${found.error}`);
    assert.equal(found.ref.replace('Psalms', 'Psalm'), ref);
    const [, from, to] = /:(\d+)(?:-(\d+))?$/.exec(ref).map(Number);
    const words = found.pages.join(' ');
    // Every verse of it is there, with words after its number.
    for (let n = from; n <= (to || from); n += 1) assert.match(words, to ? new RegExp(`\\[${n}\\] *\\w`) : /\w{3}/, `${ref}, verse ${n}`);
  }
});
