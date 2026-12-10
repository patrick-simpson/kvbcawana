// @ts-check
// ─────────────────────────────────────────────────────────────
// Church events: the ONE copy of the rules for the lobby TV's "Church events"
// screen (owner 2026-12-02: "upcoming events that the Church hosts ... an easy
// place for new events to be added"). Pure, no imports: the Worker
// (worker/src/churchevents.js) cleans every save with it, the lobby's slide
// and the Settings card (Slides & look → Church events) read it.
//
// An event: { id, date 'YYYY-MM-DD', time?, title, where?, blurb? }.
// `where` only when it is NOT at the church. Every comparison is on a bare
// local YYYY-MM-DD key, never toISOString().
// ─────────────────────────────────────────────────────────────

/**
 * @typedef {Object} ChurchEvent
 * @property {string} id
 * @property {string} date   local 'YYYY-MM-DD'
 * @property {string} title
 * @property {string} [time]  '11 AM', '4 PM'
 * @property {string} [where] only when it is not at the church
 * @property {string} [blurb] one or two short sentences
 */

export const CHURCH_EVENTS_LIMITS = Object.freeze({
  events: 40,
  title: 50,
  time: 20,
  where: 50,
  blurb: 120,
});

/** At most this many events on the screen (or in the slider). */
export const CHURCH_EVENTS_MAX = 6;

/**
 * How the TV shows them. `spotlight` (the DEFAULT, owner 2026-12-02: "could
 * the default be some hybrid of them all showing up and one of them being
 * highlighted very large", then "I like A"): one event very large on the
 * left, every event listed on the right with that one lit, the spotlight
 * moving down the list; `one` = one event at a time, sliding to the next;
 * `list` = all of them on one screen.
 */
export const CHURCH_EVENTS_LAYOUTS = Object.freeze(['spotlight', 'one', 'list']);
export const CHURCH_EVENTS_LAYOUT = 'spotlight';

/** @typedef {'spotlight'|'one'|'list'} ChurchEventsLayout */

/** A known layout, else the default. @param {unknown} v @returns {ChurchEventsLayout} */
export function churchEventsLayout(v) {
  return typeof v === 'string' && CHURCH_EVENTS_LAYOUTS.includes(v) ? /** @type {ChurchEventsLayout} */ (v) : CHURCH_EVENTS_LAYOUT;
}

/**
 * How it looks (owner 2026-12-02: "The only thing that needs to be Christmas
 * themed is the upcoming events", "Christmas should be the default starting
 * in December"): `auto` (the DEFAULT) = Christmas through December, the
 * church's plain look the rest of the year; `plain`; `christmas`.
 */
export const CHURCH_EVENTS_LOOKS = Object.freeze(['auto', 'plain', 'christmas']);
export const CHURCH_EVENTS_LOOK = 'auto';

/** A known look, else the default. @param {unknown} v @returns {'auto'|'plain'|'christmas'} */
export function churchEventsLook(v) {
  return v === 'plain' || v === 'christmas' ? v : CHURCH_EVENTS_LOOK;
}

/**
 * Is the Christmas look on today? Automatic = every day of December.
 * @param {unknown} look @param {string} todayStr local 'YYYY-MM-DD'
 */
export function christmasLookOn(look, todayStr) {
  const l = churchEventsLook(look);
  if (l === 'christmas') return true;
  if (l === 'plain') return false;
  return /^\d{4}-12-\d{2}$/.test(String(todayStr ?? ''));
}

/**
 * How far ahead the TV looks (owner 2026-12-09: "it should only show events
 * happening in the next 31 days, with other events queued up. Add that as a
 * setting to modify"): only events dated today through today + this many days
 * show; later ones stay stored ("queued") and come on by themselves once they
 * are inside it. Whole days, 1 to 365, stored with the list (`windowDays`).
 */
export const CHURCH_EVENTS_WINDOW_DAYS = 31;
export const CHURCH_EVENTS_WINDOW_MIN = 1;
export const CHURCH_EVENTS_WINDOW_MAX = 365;

/** Is this a usable window (a whole number of days, 1 to 365)? @param {unknown} v */
export function isChurchEventsWindow(v) {
  return typeof v === 'number' && Number.isInteger(v) && v >= CHURCH_EVENTS_WINDOW_MIN && v <= CHURCH_EVENTS_WINDOW_MAX;
}

/** A usable window, else the default 31. @param {unknown} v @returns {number} */
export function churchEventsWindowDays(v) {
  return isChurchEventsWindow(v) ? /** @type {number} */ (v) : CHURCH_EVENTS_WINDOW_DAYS;
}

/**
 * The first day a queued event comes onto the TV (its date less the window),
 * or '' when it is already inside the window (or past).
 * @param {{ date: string }} e @param {string} todayStr @param {unknown} [windowDays]
 */
export function churchEventOnTvFrom(e, todayStr, windowDays) {
  if (!isDateKey(e?.date) || !isDateKey(todayStr)) return '';
  const from = addDays(e.date, -churchEventsWindowDays(windowDays));
  return from > todayStr ? from : '';
}

/** A saved event more than this many days past is dropped on the next save. */
export const CHURCH_EVENTS_KEEP_PAST_DAYS = 14;

/**
 * The first events, the church's December 2026 "Special Events" sign (two
 * typos put right): what the Worker answers until the list is first saved.
 * @type {ReadonlyArray<ChurchEvent>}
 */
export const CHURCH_EVENTS_SEED = Object.freeze([
  { id: 'ev-2026-12-06-a', date: '2026-12-06', time: '11 AM', title: 'Children’s Performance', blurb: 'Join us for a performance by our children’s choir.' },
  { id: 'ev-2026-12-06-b', date: '2026-12-06', time: '4 PM', title: 'Christmas Caroling', blurb: 'Go out into the community and sing.' },
  { id: 'ev-2026-12-12', date: '2026-12-12', time: '11 AM', title: 'Ladies’ Christmas Party', where: 'Best Western, Waterville', blurb: 'Lunch is $20. Please bring a wrapped gift for the swap.' },
  { id: 'ev-2026-12-13', date: '2026-12-13', time: '6 PM', title: 'Caroling Service', blurb: 'Worship together with Christmas carols.' },
  { id: 'ev-2026-12-20', date: '2026-12-20', time: '11 AM', title: 'Christmas Concert', blurb: 'A Sunday-morning concert by The Hyssongs.' },
  { id: 'ev-2026-12-24', date: '2026-12-24', time: '6 PM', title: 'Christmas Eve', blurb: 'Our traditional Christmas Eve service.' },
  { id: 'ev-2026-12-31', date: '2026-12-31', title: 'Taco New Year’s', blurb: 'Bring some food and enjoy some fellowship.' },
].map((e) => Object.freeze(e)));

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Is this a real calendar date key? @param {unknown} s */
export function isDateKey(s) {
  const m = DATE_RE.exec(String(s ?? ''));
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d;
}

/** One line of plain text, cut to `max`. @param {unknown} v @param {number} max */
function line(v, max) {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
}

/** 'YYYY-MM-DD' shifted by whole days. @param {string} key @param {number} n */
export function addDays(key, n) {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d + n);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * Clean a list from anywhere (a save, a read, the wire): only real events,
 * each field one line within its limit, a missing or repeated id made new,
 * sorted by date (same-day events keep their order), at most
 * CHURCH_EVENTS_LIMITS.events. With `today`, events more than
 * CHURCH_EVENTS_KEEP_PAST_DAYS past are dropped.
 *
 * @param {unknown} list
 * @param {string} [today]
 * @returns {ChurchEvent[]}
 */
export function sanitizeChurchEvents(list, today) {
  if (!Array.isArray(list)) return [];
  const L = CHURCH_EVENTS_LIMITS;
  const oldest = today && isDateKey(today) ? addDays(today, -CHURCH_EVENTS_KEEP_PAST_DAYS) : '';
  const seen = new Set();
  /** @type {Array<{ e: ChurchEvent, i: number }>} */
  const out = [];
  list.forEach((raw, i) => {
    if (!raw || typeof raw !== 'object') return;
    const r = /** @type {Record<string, unknown>} */ (raw);
    const date = String(r.date ?? '');
    const title = line(r.title, L.title);
    if (!isDateKey(date) || !title) return;
    if (oldest && date < oldest) return;
    let id = typeof r.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(r.id) ? r.id : '';
    if (!id || seen.has(id)) {
      let n = 1;
      do { id = `ev-${date}-${n}`; n += 1; } while (seen.has(id));
    }
    seen.add(id);
    /** @type {ChurchEvent} */
    const e = { id, date, title };
    const time = line(r.time, L.time);
    const where = line(r.where, L.where);
    const blurb = line(r.blurb, L.blurb);
    if (time) e.time = time;
    if (where) e.where = where;
    if (blurb) e.blurb = blurb;
    out.push({ e, i });
  });
  return out
    .sort((a, b) => (a.e.date < b.e.date ? -1 : a.e.date > b.e.date ? 1 : a.i - b.i))
    .slice(0, L.events)
    .map(({ e }) => e);
}

/**
 * The next events from today on (today's still show; the day after they are
 * gone) up to `windowDays` ahead (today + windowDays included; a bad value =
 * the default 31; `Infinity` = no window, for a preview of old events),
 * soonest first, at most `max`.
 *
 * @param {unknown} list
 * @param {string} todayStr
 * @param {number} [max]
 * @param {unknown} [windowDays]
 * @returns {ChurchEvent[]}
 */
export function upcomingChurchEvents(list, todayStr, max = CHURCH_EVENTS_MAX, windowDays = CHURCH_EVENTS_WINDOW_DAYS) {
  if (!isDateKey(todayStr)) return [];
  const last = windowDays === Infinity ? '' : addDays(todayStr, churchEventsWindowDays(windowDays));
  return sanitizeChurchEvents(list)
    .filter((e) => e.date >= todayStr && (!last || e.date <= last))
    .slice(0, Math.max(0, max));
}

/**
 * The date tile: 'DEC', '6', 'Sunday'.
 * @param {string} dateStr
 */
export function dateTile(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return {
    month: date.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(),
    day: String(d),
    weekday: date.toLocaleDateString('en-US', { weekday: 'long' }),
  };
}

/**
 * The small line under a card's title: "Sunday · 11 AM", "Today · 6 PM",
 * "Tomorrow", with the place when it is away from the church.
 *
 * @param {ChurchEvent} e
 * @param {string} todayStr
 */
export function whenLine(e, todayStr) {
  const day = e.date === todayStr ? 'Today' : e.date === addDays(todayStr, 1) ? 'Tomorrow' : dateTile(e.date).weekday;
  return [day, e.time, e.where].filter(Boolean).join(' · ');
}

/** Seconds to read the screen's title before the cards. */
export const READ_BASE_SEC = 6;
/** Words a person in the lobby reads in a second, glancing up at a TV. */
export const READ_WORDS_PER_SEC = 2.5;
export const READ_MIN_SEC = 15;
export const READ_MAX_SEC = 60;

/** The words a viewer reads on one event (the date counts as two). @param {ChurchEvent} e @param {string} todayStr */
function wordsOf(e, todayStr) {
  return [e.title, whenLine(e, todayStr), e.blurb || ''].join(' ').split(/\s+/).filter(Boolean).length + 2;
}

/** One event alone in the slider: its words plus a moment to look up. */
export const SLIDE_BASE_SEC = 3;
export const SLIDE_MIN_SEC = 6;
export const SLIDE_MAX_SEC = 12;

/**
 * The spotlight's turn per event is shorter (owner 2026-12-03: "each event is
 * on the screen a little too long though, especially since they can see the
 * whole batch on the right hand side"): the list beside it already says what
 * and when, so the big card is a glance, not a read. 2 s plus the words at 4 a
 * second, 4 to 7 s (about 30 s for six, from about 50).
 */
export const SPOT_BASE_SEC = 2;
export const SPOT_WORDS_PER_SEC = 4;
export const SPOT_MIN_SEC = 4;
export const SPOT_MAX_SEC = 7;

/**
 * How long ONE event stays up, in whole seconds: in the slider (one at a
 * time) a full read; in the spotlight a shorter glance.
 * @param {ChurchEvent} e @param {string} todayStr @param {ChurchEventsLayout} [layout]
 */
export function eventSlideSec(e, todayStr, layout = 'one') {
  if (layout === 'spotlight') {
    const spot = SPOT_BASE_SEC + wordsOf(e, todayStr) / SPOT_WORDS_PER_SEC;
    return Math.round(Math.min(SPOT_MAX_SEC, Math.max(SPOT_MIN_SEC, spot)));
  }
  const sec = SLIDE_BASE_SEC + wordsOf(e, todayStr) / READ_WORDS_PER_SEC;
  return Math.round(Math.min(SLIDE_MAX_SEC, Math.max(SLIDE_MIN_SEC, sec)));
}

/**
 * How long the screen holds: long enough to read it (owner 2026-12-02: "long
 * enough so that the events on it can be read"), counted from the words on it.
 * All on one screen: 6 s plus the words at 2.5 a second, 15 to 60 s. One at
 * a time and the spotlight: every event's own `eventSlideSec`, added up (the
 * spotlight lights each one in turn for that long).
 *
 * @param {ChurchEvent[]} events the events on the screen
 * @param {string} todayStr
 * @param {ChurchEventsLayout} [layout]
 */
export function churchEventsHoldSec(events, todayStr, layout = 'list') {
  if (layout === 'one' || layout === 'spotlight') return events.reduce((n, e) => n + eventSlideSec(e, todayStr, layout), 0);
  const words = events.reduce((n, e) => n + wordsOf(e, todayStr), 0);
  const sec = READ_BASE_SEC + words / READ_WORDS_PER_SEC;
  return Math.round(Math.min(READ_MAX_SEC, Math.max(READ_MIN_SEC, sec)));
}
