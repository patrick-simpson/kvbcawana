// Device-local specialDates overlay — the QuickNav "Skip weeks" editor
// writes here. shared/schedule.json stays the canonical, validated
// source for the whole app family; this overlay only lets the operator
// at the projector cancel a night ("no club") without a deploy, the
// same trust model as the device-local Pusher key.
//
// Deliberately narrow: overlay entries are ONLY `{ noClub: true }` (+
// label) or `{ clubOn: true }` (club IS on, whatever the church calendar
// says). Reshaped window tables keep going through schedule.json,
// where the strict validator and CI can see them.
//
// The church calendar's cancelled nights (lib/calendarSkips.js) come in
// underneath: calendar, then shared/schedule.json, then this menu.

import { NO_SKIPS } from './calendarSkips.js';
import { SCHEDULE_CONFIG, localDateKey } from './shared-config.js';

const STORAGE_KEY = 'awanaScheduleOverlay.v1';
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const LABEL_MAX = 60;
const MAX_ENTRIES = 30;

const listeners = new Set();

function sanitizeOverlay(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean = {};
  for (const [key, val] of Object.entries(raw).slice(0, MAX_ENTRIES)) {
    if (!DATE_KEY_RE.test(key)) continue;
    if (!val || typeof val !== 'object') continue;
    if (val.clubOn === true) { clean[key] = { clubOn: true }; continue; }
    if (val.noClub !== true) continue;
    const entry = { noClub: true };
    if (typeof val.label === 'string' && val.label.trim()) {
      entry.label = val.label.trim().slice(0, LABEL_MAX);
    }
    clean[key] = entry;
  }
  return clean;
}

function load() {
  try {
    return sanitizeOverlay(JSON.parse(localStorage.getItem(STORAGE_KEY)));
  } catch {
    return {};
  }
}

let overlay = load();
/** @type {import('./calendarSkips.js').CalendarSkips} */
let calendar = NO_SKIPS;
let merged = mergeConfig();

// Another window of this profile (the configure page, ?configure=1) edits
// the same overlay: take its change live, as this window's own would be.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY && e.key !== null) return;
    overlay = load();
    merged = mergeConfig();
    for (const fn of listeners) fn();
  });
}

function mergeConfig() {
  if (Object.keys(overlay).length === 0 && Object.keys(calendar.dates).length === 0 && !calendar.through) return SCHEDULE_CONFIG;
  // "Club is on" only ever takes the calendar's word away; a night shared/schedule.json
  // cancels is still changed there.
  const says = (/** @type {'noClub'|'clubOn'} */ what) => Object.entries(overlay).filter(([, v]) => v[what] === true);
  const on = new Set(says('clubOn').map(([key]) => key));
  return {
    ...SCHEDULE_CONFIG,
    specialDates: {
      ...Object.fromEntries(Object.entries(calendar.dates).filter(([key]) => !on.has(key))),
      ...SCHEDULE_CONFIG.specialDates,
      // Overlay wins on conflict: the operator at the projector is
      // more current than the last deploy.
      ...Object.fromEntries(says('noClub')),
    },
    ...(calendar.through ? { knownThrough: calendar.through } : {}),
  };
}

/** The church calendar's cancelled nights, as last read (hooks/useCalendarSkips.js). */
export function setCalendarSkips(next) {
  if (JSON.stringify(next) === JSON.stringify(calendar)) return;
  calendar = next;
  merged = mergeConfig();
  for (const fn of listeners) fn();
}

/** Is this night off because the church calendar says so (and nothing else does)? */
export function calendarCancels(dateKey) {
  return dateKey in calendar.dates && !(dateKey in SCHEDULE_CONFIG.specialDates) && !(dateKey in overlay);
}

function persistAndNotify() {
  try {
    if (Object.keys(overlay).length === 0) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(overlay));
  } catch {
    /* storage blocked — in-memory overlay still applies this session */
  }
  merged = mergeConfig();
  for (const fn of listeners) fn();
}

/** The schedule config with this device's overlay applied. */
export function effectiveScheduleConfig() {
  return merged;
}

/** This device's own overlay entries (for the editor list). */
export function overlayEntries() {
  return overlay;
}

const FULL = 'Too many overrides — clean up old ones';

/**
 * Is there room for this date? A full menu first lets go of its past dates (they do nothing any
 * more), so thirty old entries can never cut off a new one (IP-20261223-12; sanitizeOverlay keeps
 * only the first MAX_ENTRIES). A date already in the menu is always replaceable.
 */
function makeRoom(dateKey) {
  if (dateKey in overlay || Object.keys(overlay).length < MAX_ENTRIES) return true;
  const today = localDateKey(new Date());
  overlay = Object.fromEntries(Object.entries(overlay).filter(([key]) => key >= today));
  return Object.keys(overlay).length < MAX_ENTRIES;
}

/** Mark a date (YYYY-MM-DD) as "no club". Returns an error string or null. */
export function addSkipDate(dateKey, label) {
  if (!DATE_KEY_RE.test(dateKey || '')) return 'Pick a date first';
  if (!makeRoom(dateKey)) return FULL;
  overlay = sanitizeOverlay({ ...overlay, [dateKey]: { noClub: true, label } });
  persistAndNotify();
  return null;
}

/** Hold club on a date the church calendar has cancelled. Undone with removeSkipDate. Returns an error string or null. */
export function holdClubOn(dateKey) {
  if (!DATE_KEY_RE.test(dateKey || '')) return 'Pick a date first';
  if (!makeRoom(dateKey)) return FULL;
  overlay = sanitizeOverlay({ ...overlay, [dateKey]: { clubOn: true } });
  persistAndNotify();
  return null;
}

export function removeSkipDate(dateKey) {
  if (!(dateKey in overlay)) return;
  const next = { ...overlay };
  delete next[dateKey];
  overlay = next;
  persistAndNotify();
}

export function subscribeOverlay(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
