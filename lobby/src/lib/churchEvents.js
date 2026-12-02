// @ts-check
// The "Church events" slide's rules live in ONE copy, shared/churchEvents.js
// (the Worker cleans saves with it, the Settings card edits with it). The
// list itself is in the sync service (worker/src/churchevents.js), edited on
// /settings → Slides & look → Church events; this file only re-exports.
export {
  CHURCH_EVENTS_LAYOUT, CHURCH_EVENTS_LOOK, CHURCH_EVENTS_MAX, CHURCH_EVENTS_SEED, christmasLookOn, churchEventsHoldSec,
  churchEventsLayout, churchEventsLook, dateTile,
  eventSlideSec, sanitizeChurchEvents, upcomingChurchEvents, whenLine,
} from '../../../shared/churchEvents.js';
