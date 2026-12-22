// @ts-check
// The church calendar's cancelled club nights, as skipped weeks for the wall (2026-12-22: the
// calendar said "No Awana this week" for December 23 and 30, and the projector still counted down to
// both and would have run the whole evening to an empty gym).
//
// The same file the countdown's coming-up lines read (calendar-feed.json), judged by the family's one
// club-night rule (shared/clubNight.js). It sits UNDER shared/schedule.json and this PC's own Skip Weeks
// menu (lib/scheduleOverlay.js merges the three), and it is careful in one direction only: a file that is
// missing, broken or old says nothing, and a night already under way is never taken off the wall.
import { isClubNight } from '../../../../shared/clubNight.js';
import { SCHEDULE_CONFIG, localDateKey } from './shared-config.js';

/** An older file than this says nothing: the bot writes one a week, so three missed means it is broken (the lobby's own rule). */
export const CALENDAR_MAX_AGE_MS = 21 * 24 * 60 * 60 * 1000;
/** A screen this fresh has shown the room nothing yet, so it takes the calendar's word even mid-evening. */
export const FIRST_LOOK_MS = 60 * 1000;

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
const LABEL_MAX = 60;

/**
 * @typedef {{ dates: Record<string, { noClub: true, label: string }>, through: string }} CalendarSkips
 * `dates`: the cancelled nights from today on. `through`: the last night the calendar says there IS a
 * club, '' when it does not say; past it nobody knows when club is.
 */
/** @type {Readonly<CalendarSkips>} */
export const NO_SKIPS = Object.freeze({ dates: Object.freeze({}), through: '' });

/** A YYYY-MM-DD key at a local time of day. @param {string} key @param {number} [hour] @param {number} [minute] */
const localDate = (key, hour = 12, minute = 0) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, hour, minute);
};

/**
 * @param {any} feed calendar-feed.json, parsed
 * @param {Date} now
 * @param {import('../types.js').ScheduleConfig} [cfg]
 * @returns {CalendarSkips}
 */
export function calendarSkips(feed, now, cfg = SCHEDULE_CONFIG) {
  if (!feed || typeof feed !== 'object' || feed.version !== 1 || !Array.isArray(feed.events)) return NO_SKIPS;
  const written = Date.parse(feed.generatedAt);
  if (!Number.isFinite(written) || now.getTime() - written > CALENDAR_MAX_AGE_MS) return NO_SKIPS;
  const today = localDateKey(now);
  /** @type {CalendarSkips['dates']} */
  const dates = {};
  let through = '';
  for (const e of feed.events) {
    if (!e || typeof e !== 'object' || e.kind !== 'club' || typeof e.date !== 'string' || !DATE_KEY.test(e.date)) continue;
    if (e.isCancelled !== true) { if (e.date > through) through = e.date; continue; }
    const day = localDate(e.date).getDay();
    if (e.date < today || day !== cfg.meetingDay) continue;
    // The one club-night rule has the last word: a date with another, real club entry is a club night.
    if (isClubNight(e.date, day, { feed })) continue;
    // Marked only once that evening had begun: too late to call it off.
    if (written >= localDate(e.date, cfg.meetingStart.hour, cfg.meetingStart.minute).getTime()) continue;
    dates[e.date] = { noClub: true, label: typeof e.title === 'string' ? e.title.trim().slice(0, LABEL_MAX) : '' };
  }
  return { dates, through };
}

/**
 * What a screen takes from a newly read calendar. Tonight's cancellation is left out when the evening is
 * already running on this wall and the calendar had not said so before.
 * @param {CalendarSkips} before @param {CalendarSkips} next
 * @param {{ now: Date, underWay: boolean, upMs: number }} screen `upMs`: how long this page has been up
 * @returns {CalendarSkips}
 */
export function adoptSkips(before, next, { now, underWay, upMs }) {
  const today = localDateKey(now);
  if (!underWay || upMs < FIRST_LOOK_MS || !next.dates[today] || before.dates[today]) return next;
  const { [today]: _tonight, ...rest } = next.dates;
  return { ...next, dates: rest };
}
