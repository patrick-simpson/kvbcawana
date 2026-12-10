// The church's upcoming events for the lobby's "Church events" screen (owner
// 2026-12-02; rules shared/churchEvents.js, the Worker's list
// worker/src/churchevents.js, routes.md 10.26).
//
// Signed in, it reads GET /v1/church-events once, then again on the doorbell
// `changed {what: 'church-events'}` (a save on /settings), with a slow safety-
// net read every 30 minutes while visible and on becoming visible again.
// Which events show today is worked out locally from the date, so a missed
// ring costs at most that half hour. Null = not heard yet (no slide yet); a
// screen that is not signed in shows the first events (the seed list).

import { useEffect, useState } from 'react';
import { onSyncDoorbell, syncAuthed, useSync } from './useSync.js';
import {
  CHURCH_EVENTS_LAYOUT, CHURCH_EVENTS_LOOK, CHURCH_EVENTS_SEED, CHURCH_EVENTS_WINDOW_DAYS, churchEventsLayout, churchEventsLook, churchEventsWindowDays,
  sanitizeChurchEvents,
} from '../../../shared/churchEvents.js';

export const CHURCH_EVENTS_READ_MS = 30 * 60 * 1000;

/**
 * The list (null = not heard yet), how the TV lays it out, its look and how
 * many days ahead it shows (`windowDays`, default 31).
 * @param {{ enabled?: boolean }} [opts]
 * @returns {{ events: Array<import('../../../shared/churchEvents.js').ChurchEvent>|null, layout: 'spotlight'|'one'|'list', look: 'auto'|'plain'|'christmas', windowDays: number }}
 */
export function useChurchEvents({ enabled = true } = {}) {
  const { signedIn } = useSync();
  const [events, setEvents] = useState(/** @type {Array<any>|null} */ (null));
  const [layout, setLayout] = useState(/** @type {'spotlight'|'one'|'list'} */ (CHURCH_EVENTS_LAYOUT));
  const [look, setLook] = useState(/** @type {'auto'|'plain'|'christmas'} */ (CHURCH_EVENTS_LOOK));
  const [windowDays, setWindowDays] = useState(CHURCH_EVENTS_WINDOW_DAYS);
  const live = enabled && signedIn;

  useEffect(() => {
    if (!live) return undefined;
    let gone = false;
    const read = async () => {
      const res = await syncAuthed('/v1/church-events');
      if (!gone && res.ok && res.body && Array.isArray(res.body.events)) {
        setEvents(sanitizeChurchEvents(res.body.events));
        setLayout(churchEventsLayout(res.body.layout));
        setLook(churchEventsLook(res.body.look));
        setWindowDays(churchEventsWindowDays(res.body.windowDays));
      }
    };
    const first = window.setTimeout(read, 0);
    const off = onSyncDoorbell((what) => { if (what === 'church-events') read(); });
    const tick = window.setInterval(() => { if (!document.hidden) read(); }, CHURCH_EVENTS_READ_MS);
    const onVisible = () => { if (!document.hidden) read(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      gone = true;
      off();
      window.clearTimeout(first);
      window.clearInterval(tick);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [live]);

  if (!enabled) return { events: null, layout: CHURCH_EVENTS_LAYOUT, look: CHURCH_EVENTS_LOOK, windowDays: CHURCH_EVENTS_WINDOW_DAYS };
  if (!signedIn) return { events: /** @type {Array<any>} */ (CHURCH_EVENTS_SEED), layout: CHURCH_EVENTS_LAYOUT, look: CHURCH_EVENTS_LOOK, windowDays: CHURCH_EVENTS_WINDOW_DAYS };
  return { events, layout, look, windowDays };
}
