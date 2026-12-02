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
import { CHURCH_EVENTS_LAYOUT, CHURCH_EVENTS_SEED, churchEventsLayout, sanitizeChurchEvents } from '../../../shared/churchEvents.js';

export const CHURCH_EVENTS_READ_MS = 30 * 60 * 1000;

/**
 * The list (null = not heard yet) and how the TV shows it (`one` at a time,
 * the default, or the whole `list`).
 * @param {{ enabled?: boolean }} [opts]
 * @returns {{ events: Array<import('../../../shared/churchEvents.js').ChurchEvent>|null, layout: 'one'|'list' }}
 */
export function useChurchEvents({ enabled = true } = {}) {
  const { signedIn } = useSync();
  const [events, setEvents] = useState(/** @type {Array<any>|null} */ (null));
  const [layout, setLayout] = useState(/** @type {'one'|'list'} */ (CHURCH_EVENTS_LAYOUT));
  const live = enabled && signedIn;

  useEffect(() => {
    if (!live) return undefined;
    let gone = false;
    const read = async () => {
      const res = await syncAuthed('/v1/church-events');
      if (!gone && res.ok && res.body && Array.isArray(res.body.events)) {
        setEvents(sanitizeChurchEvents(res.body.events));
        setLayout(churchEventsLayout(res.body.layout));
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

  if (!enabled) return { events: null, layout: CHURCH_EVENTS_LAYOUT };
  if (!signedIn) return { events: /** @type {Array<any>} */ (CHURCH_EVENTS_SEED), layout: CHURCH_EVENTS_LAYOUT };
  return { events, layout };
}
