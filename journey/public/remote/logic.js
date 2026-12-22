/* The phone remote's words and choices, with nothing to do with the page:
   which screen the readout follows, what it says, which sample answers fit
   the slide on the wall, and when a lesson pick needs a confirm tap. Pure
   (no DOM, no network), so test/remote-logic.test.mjs runs it as it is. */

/* The views in which a screen is showing a lesson (the readout prefers one). */
export const LESSON_VIEWS = ['video', 'slides', 'intro', 'splash'];
/* Views where a lesson is running: a pick there asks first. */
const RUNNING_VIEWS = ['video', 'slides', 'intro'];

const SLIDE_WORDS = {
  title: 'Title slide',
  verse: 'Verse',
  misconception: 'Misconception',
  illumination: 'Illumination',
  questions: 'Talk About It',
  template: '',
};

export const WAIT_WORDS = {
  captions: 'The screen is asking “Show captions?”. Someone at the screen has to answer it.',
  reader: 'A handout or Read Prep is open on the screen. Close it there first.',
  settings: 'Settings is open on the screen. Close it there first.',
  loading: 'The video is loading…',
};

export const REASON_WORDS = {
  'no-slides': 'No teaching slides are showing.',
  'first-slide': 'Already on the first slide.',
  'no-video': 'No video is showing.',
  already: 'It was already doing that.',
  starting: 'The lesson is still starting.',
  'not-splash': 'Begin works when the lesson’s start screen is showing.',
  'settings-open': WAIT_WORDS.settings,
  'reader-open': WAIT_WORDS.reader,
  'captions-question': WAIT_WORDS.captions,
  'lesson-running': 'A lesson is running, so nothing was replaced.',
  'unknown-week': 'That screen does not have that week.',
  'no-leader': 'That week has no Leader Video.',
  'lessons-loading': 'The screen was still loading its lesson list. Press again.',
  'sound-blocked': 'That screen’s browser blocks sound until someone taps the screen once.',
  configure: 'That window is a settings window, not a screen.',
  unknown: 'The screen could not do that.',
  'scripture-missing': 'The screen could not find that passage. Check the reference.',
  'no-scripture': 'No Scripture is showing.',
};

export const ACTION_WORDS = {
  'slide-next': 'Next',
  'slide-prev': 'Back',
  'slides-start': 'Start teaching slides',
  play: 'Play',
  pause: 'Pause',
  'toggle-pause': 'Play/Pause',
  seek: 'Skip',
  mute: 'Mute',
  unmute: 'Unmute',
  volume: 'Volume',
  begin: 'Begin lesson',
  pick: 'Lesson',
  'video-end': 'End video',
  'show-journey': 'Go to Journey',
  scripture: 'Scripture',
  'scripture-end': 'Take it down',
};

/* The six picker choices, as the kiosk's own picker names them. */
export const CHOICES = [
  { choice: 'student', label: 'Student video', leader: false },
  { choice: 'student-prep', label: 'Student Read Prep', leader: false },
  { choice: 'slides', label: 'Teaching slides', leader: false },
  { choice: 'leader', label: 'Leader video', leader: true },
  { choice: 'handout', label: 'Leader handout', leader: true },
  { choice: 'leader-prep', label: 'Leader Read Prep', leader: true },
];

/* The volume control's words and state for the report's video (or null: no
   video showing). `text` is what sits between the - and + buttons:
   "Volume 60%" (plus " · muted"); a kiosk too old to report a level just
   says "Volume". `down` / `up` say whether each button can do anything now
   (raising while muted still unmutes, so + stays on at 100% then). */
export function volumeView(video) {
  if (!video) return { text: 'Volume: no video', pct: null, down: false, up: false };
  const pct = Number.isFinite(video.volume) ? Math.max(0, Math.min(100, Math.round(video.volume))) : null;
  if (pct === null) return { text: video.muted ? 'Volume · muted' : 'Volume', pct, down: true, up: true };
  return {
    text: `Volume ${pct}%${video.muted ? ' · muted' : ''}`,
    pct,
    down: pct > 0,
    up: pct < 100 || video.muted === true,
  };
}

/* m:ss (or h:mm:ss) from seconds. */
export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/* Which screen the readout follows: the first online one showing a lesson,
   else the first online, else the first. null when there is none. */
export function pickKiosk(kiosks) {
  if (!Array.isArray(kiosks) || !kiosks.length) return null;
  const online = kiosks.filter((k) => k && k.online);
  return online.find((k) => k.now && LESSON_VIEWS.includes(k.now.view)) || online[0] || kiosks[0];
}

/* Where a playing video has got to: the report's position plus the time
   since the service received it (both on the SERVICE's clock). */
export function videoPosition(now, serverNowMs) {
  const v = now && now.video;
  if (!v) return 0;
  const at = Date.parse(now.at || '');
  const ran = !v.paused && Number.isFinite(at) && Number.isFinite(serverNowMs) ? Math.max(0, (serverNowMs - at) / 1000) : 0;
  const t = v.t + Math.min(ran, 30); // a report is never trusted to run on for long
  return v.d > 0 ? Math.min(t, v.d) : t;
}

function weekLine(now) {
  if (!now) return '';
  const week = Number.isInteger(now.week) ? `Week ${now.week}` : '';
  return [week, now.title || ''].filter(Boolean).join(' · ');
}

/* The readout: { kicker, main, sub, detail } in plain words. */
export function describeNow(kiosk, { serverNowMs, verses } = {}) {
  if (!kiosk) return { kicker: 'On the screen now', main: 'No Journey screen yet', sub: 'Sign a Journey screen in with the passphrase (its Settings → Sync).', detail: '' };
  const now = kiosk.now;
  const kicker = now && now.preview ? 'On the screen now · picked lesson' : 'On the screen now';
  if (!kiosk.online && !now) return { kicker, main: 'Screen offline', sub: `${kiosk.name || 'The Journey screen'} has not checked in lately.`, detail: '' };
  if (!now) return { kicker, main: 'Asking the screen…', sub: 'Its first report arrives in a second or two.', detail: '' };
  const sub = weekLine(now);
  // Scripture over the screen (owner 2026-11-29): it is what the room sees, whatever is under it.
  if (now.scripture) {
    const sc = now.scripture;
    return { kicker, main: sc.label, sub: sc.of > 1 ? `Scripture · page ${sc.n} of ${sc.of}` : 'Scripture', detail: sc.of > 1 ? 'Back and Next turn its pages.' : 'Take it down when you are done.' };
  }
  switch (now.view) {
    case 'slides': {
      const s = now.slide;
      if (!s) return { kicker, main: 'Teaching slides', sub, detail: '' };
      const verse = coreVerse(verses, now);
      const label = verse ? `${SLIDE_WORDS.verse} · ${verse}` : s.kind === 'template' ? (s.heading || '') : SLIDE_WORDS[s.kind] || '';
      return { kicker, main: `Slides ${s.n} of ${s.of}`, sub, detail: label };
    }
    case 'video': {
      const v = now.video;
      if (!v) return { kicker, main: 'Video', sub, detail: '' };
      const t = formatTime(videoPosition(now, serverNowMs));
      const main = v.d > 0 ? `Video ${t} / ${formatTime(v.d)}` : `Video ${t}`;
      return { kicker, main, sub, detail: `${v.paused ? 'Paused' : 'Playing'}${v.muted ? ' · muted' : ''}` };
    }
    case 'splash':
      return { kicker, main: 'Ready to begin', sub, detail: now.resume ? `It can resume at ${formatTime(now.resume)}.` : 'Press Begin lesson.' };
    case 'intro':
      return { kicker, main: 'Lesson starting…', sub, detail: '' };
    case 'checkin':
      return { kicker, main: 'Check-in display', sub: '', detail: sub ? `Tonight: ${sub}` : '' };
    case 'trek':
      return { kicker, main: 'Trek card', sub: '', detail: '' };
    default:
      return { kicker, main: 'Journey screen', sub, detail: 'Nothing is playing.' };
  }
}

/* What the screen says about the last press, or ''. A skip whose reason is
   the waiting line already showing (Settings open, ...) does not repeat it. */
export function lastWords(now) {
  const l = now && now.last;
  if (!l) return '';
  const what = ACTION_WORDS[l.action] || 'Press';
  if (l.ok) return `${what}: done ✓`;
  const why = REASON_WORDS[l.reason] || REASON_WORDS.unknown;
  return now.wait && WAIT_WORDS[now.wait] === why ? `${what} skipped.` : `${what} skipped: ${why}`;
}

/* How long this phone waits for a screen to say how its press went before
   saying nobody has (a kiosk answers within about a second). */
export const PRESS_ANSWER_MS = 5000;

/* How long a press that was not sent says so. */
export const PRESS_FAILED_MS = 6000;

/* The words for a press the service did not take. */
export function failWords(status, error) {
  if (status === 429) return 'Too many presses at once. Wait a moment.';
  if (status === 0) return 'Not sent: this phone has no connection. Press again.';
  return error || 'Not sent. Press again.';
}

/* This phone's own press, from the tap until the screen's report names its
   id: { text, ok: null (on its way) | false (no answer yet) }, or null when
   there is none or the screen has answered (lastWords then says how it went).
   pending = { action, id (null until the service took it), at (ms) }; one that was
   NOT sent also has { failed: its words, lastId: what the screen's last press was
   then (undefined: not known) }. It says so for PRESS_FAILED_MS and is then blank ('') until the screen
   names another press, so the tick of an earlier one never stands in for it. */
export function pressWords(pending, now, nowMs, answerMs = PRESS_ANSWER_MS) {
  if (!pending) return null;
  const what = ACTION_WORDS[pending.action] || 'Press';
  if (pending.failed) {
    if (nowMs - pending.at <= PRESS_FAILED_MS) return { text: pending.failed, ok: false };
    const last = now && now.last ? now.last.id : null;
    return last && pending.lastId !== undefined && last !== pending.lastId ? null : { text: '', ok: false };
  }
  if (!pending.id) return { text: `${what}: sending…`, ok: null };
  if (now && now.last && now.last.id === pending.id) return null;
  if (Number.isFinite(nowMs) && nowMs - pending.at > answerMs) {
    return { text: `${what}: sent, but no screen has answered yet. Look at the screen.`, ok: false };
  }
  return { text: `${what}: sent, waiting for the screen…`, ok: null };
}

/* Which controls lead on the phone: 'video' (the video's own buttons go to
   the top), 'slides', 'splash' (the big Begin), else 'other'; '' with no report.
   Scripture over a video: the paused video's buttons wait below. */
export function layoutMode(now) {
  if (!now) return '';
  if (now.scripture && now.view !== 'slides') return 'other';
  if (now.view === 'video' || now.view === 'intro') return 'video';
  if (now.view === 'slides' || now.view === 'splash') return now.view;
  return 'other';
}

/* The "Start teaching slides" button: hidden on the slides (the screen would
   only say it already is); over a running lesson it ends the video, so it is
   worded so and takes a second tap (confirm). */
export function slidesButton(now) {
  const view = now && now.view;
  if (view === 'slides') return { hidden: true, label: 'Start teaching slides', confirm: false };
  if (view === 'video' || view === 'intro') return { hidden: false, label: 'Skip to teaching slides', confirm: true };
  if (view === 'splash') return { hidden: false, label: 'Skip to teaching slides', confirm: false };
  return { hidden: false, label: 'Start teaching slides', confirm: false };
}

/* "End video" (owner 2026-10-28): only while a video (or the lesson intro
   starting one) is up; it stops it and puts the lesson's start screen back,
   so it takes a second tap within SLIDES_CONFIRM_MS. */
export function endVideoButton(now) {
  const view = now && now.view;
  return { hidden: view !== 'video' && view !== 'intro', label: 'End video', confirm: true };
}
export const END_CONFIRM_WORDS = 'Tap again to stop it';

/* "Take it down" while Scripture is over the screen: 'top' = straight under the
   readout, where Begin and "Go to the Journey screen" stand (they wait until it is
   down); 'pad' = below Back and Next on the slides, so those two never move; '' = no
   Scripture up. */
export function takeDownPlace(now) {
  if (!now || !now.scripture) return '';
  return now.view === 'slides' ? 'pad' : 'top';
}

/* The reference on the Core Verse slide the wall is showing (core-verses.json), or ''.
   Nothing while a Scripture covers it: Take it down stands there then. */
export function coreVerse(verses, now) {
  if (!verses || !now || now.view !== 'slides' || now.scripture || !now.slide || now.slide.kind !== 'verse') return '';
  return verses[String(now.week)] || '';
}

/* core-verses.json, checked before any of it is used: { "14": "Isaiah 33:17", ... }, or null. */
export function cleanVersesFile(raw) {
  if (!raw || typeof raw !== 'object' || raw.version !== 1 || !raw.weeks || typeof raw.weeks !== 'object') return null;
  return Object.fromEntries(Object.entries(raw.weeks).filter(([week, ref]) => /^\d{1,2}$/.test(week)
    && typeof ref === 'string' && /^[1-3]?[A-Za-z ]{2,24} \d{1,3}:\d{1,3}(-\d{1,3})?$/.test(ref)));
}

/* Which of Back and Next can turn a page of the Scripture on the screen. Both
   stay on when there is none (the pad steps the slides then). */
export function pageButtons(now) {
  const sc = now && now.scripture;
  if (!sc) return { back: true, next: true };
  return { back: sc.n > 1, next: sc.n < sc.of };
}

/* "Go to the Journey screen" (owner 2026-10-28): only while the screen shows
   the Check-in Display or Trek's card; it brings up the Journey screen (the
   lesson's start screen), as the ⇄ button on the screen does. */
export function journeyButton(now) {
  const view = now && now.view;
  return { hidden: view !== 'checkin' && view !== 'trek', label: 'Go to the Journey screen' };
}

/* The second tap's words, shown for SLIDES_CONFIRM_MS after the first. */
export const SLIDES_CONFIRM_WORDS = 'Tap again to end the video';
export const SLIDES_CONFIRM_MS = 4000;

/* Does a pick need the confirm tap (a lesson is up)? A screen waiting for a
   person (Settings, a handout / Read Prep, the caption question) skips every
   press, a confirmed pick too, so asking first there would only mislead. */
export function needsConfirm(now) {
  return Boolean(now && RUNNING_VIEWS.includes(now.view));
}

/* The Begin button shows only on the lesson's start screen (anywhere else
   the screen skips it); its words: what the splash's primary button would do. */
export function beginWords(now) {
  return now && now.view === 'splash' && now.resume ? `Resume at ${formatTime(now.resume)}` : 'Begin lesson';
}

/* The sample answers that fit the questions slide on the wall, matched by
   EXACT question text for that week:
     null                     no answers to show (not the questions slide, no file, no week)
     { edited: true }         the screen's questions differ (edited there): hide them all
     { items: [{q, answer, scripture, at}] }  one per line on the wall, in its order */
export function answersFor(file, now) {
  if (!file || typeof file !== 'object' || !file.weeks || !now || now.view !== 'slides') return null;
  const s = now.slide;
  if (!s || s.kind !== 'questions' || !Array.isArray(s.lines) || !s.lines.length) return null;
  const list = file.weeks[String(now.week)];
  if (!Array.isArray(list) || !list.length) return null;
  const items = [];
  for (const line of s.lines) {
    const hit = list.find((a) => a && a.q === line);
    if (!hit) return { edited: true };
    items.push(hit);
  }
  return { items };
}

/* One sample-answers file, checked before anything of it is drawn: version 1,
   weeks of {q, answer, scripture|null, at|null}. null for anything else. */
export function cleanAnswersFile(raw) {
  if (!raw || typeof raw !== 'object' || raw.version !== 1 || !raw.weeks || typeof raw.weeks !== 'object') return null;
  const weeks = {};
  for (const [week, list] of Object.entries(raw.weeks)) {
    if (!/^\d{1,2}$/.test(week) || !Array.isArray(list)) continue;
    const ok = list.filter((a) => a && typeof a.q === 'string' && typeof a.answer === 'string'
      && (a.scripture === null || typeof a.scripture === 'string')
      && (a.at === null || (Number.isInteger(a.at) && a.at >= 0)))
      .map((a) => ({ q: a.q, answer: a.answer.slice(0, 400), scripture: a.scripture ? a.scripture.slice(0, 120) : null, at: a.at }));
    if (ok.length) weeks[week] = ok;
  }
  return { version: 1, weeks };
}

/* One short line per screen for the Screens strip. */
export function kioskLine(kiosk, opts) {
  if (!kiosk.online) return 'Offline';
  const d = describeNow(kiosk, opts);
  return [d.main, d.sub].filter(Boolean).join(' · ');
}
