// @ts-check
// ─────────────────────────────────────────────────────────────
// The "Church events" slide, the pure half: WHICH events it lists today and
// HOW LONG it holds. No React, no network.
//
// Owner 2026-12-02: "on the lobby screen a Church Events ... screen that has
// upcoming events that the Church hosts". The first events are the church's
// December 2026 "Special Events" sign, typed in word for word (two typos put
// right: "worship", "New Year's").
//
// A new event = one more line in CHURCH_EVENTS below, nothing else. The slide
// lists the next CHURCH_EVENTS_MAX events from today on (today's own events
// still show; the day after they are gone), soonest first, and leaves the
// rotation by itself once the last one has passed.
//
// Same house rule as the promos: every comparison is on a bare local
// YYYY-MM-DD key, never toISOString() (a US-Eastern evening is already
// tomorrow in UTC, which is exactly club hours).
// ─────────────────────────────────────────────────────────────

/**
 * @typedef {Object} ChurchEvent
 * @property {string} date   local 'YYYY-MM-DD'
 * @property {string} title  short, as on the sign
 * @property {string} [time] '11 AM', '4 PM'; leave out when there is none
 * @property {string} [where] only when it is NOT at the church
 * @property {string} blurb  one or two short sentences
 */

/** @type {ReadonlyArray<ChurchEvent>} */
export const CHURCH_EVENTS = Object.freeze([
  { date: '2026-12-06', time: '11 AM', title: 'Children’s Performance', blurb: 'Join us for a performance by our children’s choir.' },
  { date: '2026-12-06', time: '4 PM', title: 'Christmas Caroling', blurb: 'Go out into the community and sing.' },
  { date: '2026-12-12', time: '11 AM', title: 'Ladies’ Christmas Party', where: 'Best Western, Waterville', blurb: 'Lunch is $20. Please bring a wrapped gift for the swap.' },
  { date: '2026-12-13', time: '6 PM', title: 'Caroling Service', blurb: 'Worship together with Christmas carols.' },
  { date: '2026-12-20', time: '11 AM', title: 'Christmas Concert', blurb: 'A Sunday-morning concert by The Hyssongs.' },
  { date: '2026-12-24', time: '6 PM', title: 'Christmas Eve', blurb: 'Our traditional Christmas Eve service.' },
  { date: '2026-12-31', title: 'Taco New Year’s', blurb: 'Bring some food and enjoy some fellowship.' },
].map((e) => Object.freeze(e)));

/** At most this many cards on the screen (three across, two down). */
export const CHURCH_EVENTS_MAX = 6;

/** The slide's hold: long enough to read six short cards from the lobby. */
export const CHURCH_EVENTS_SEC = 18;

/**
 * The next events, soonest first (same-day events keep the table's order),
 * from today on. Empty when there is nothing ahead or the date is unusable.
 *
 * @param {string} todayStr local 'YYYY-MM-DD'
 * @param {ReadonlyArray<ChurchEvent>} [table]
 * @param {number} [max]
 * @returns {ChurchEvent[]}
 */
export function upcomingChurchEvents(todayStr, table = CHURCH_EVENTS, max = CHURCH_EVENTS_MAX) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(todayStr ?? ''))) return [];
  return table
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => typeof e.date === 'string' && e.date >= todayStr)
    .sort((a, b) => (a.e.date < b.e.date ? -1 : a.e.date > b.e.date ? 1 : a.i - b.i))
    .slice(0, Math.max(0, max))
    .map(({ e }) => e);
}

/**
 * The date tile's two lines: 'DEC' and '6'.
 * @param {string} dateStr
 * @returns {{ month: string, day: string, weekday: string }}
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
  const [y, m, d] = todayStr.split('-').map(Number);
  const tomorrow = new Date(y, m - 1, d + 1);
  const tomorrowStr = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
  const day = e.date === todayStr ? 'Today' : e.date === tomorrowStr ? 'Tomorrow' : dateTile(e.date).weekday;
  return [day, e.time, e.where].filter(Boolean).join(' · ');
}
