import { useEffect, useRef } from 'react';
import { CHURCH } from '../church.config.js';
import { NO_SKIPS, adoptSkips, calendarSkips } from '../lib/calendarSkips.js';
import { findWindow } from '../lib/schedule.js';
import { effectiveScheduleConfig, setCalendarSkips } from '../lib/scheduleOverlay.js';
import { currentTime } from './useClock.js';

const REFRESH_MS = 30 * 60 * 1000;

/**
 * Keeps the schedule told which club nights the church calendar has cancelled (lib/calendarSkips.js):
 * read when the page opens, every half hour, and when the page is looked at again. A file that will
 * not load leaves the last answer standing; before the first answer the schedule is the plain one.
 */
export function useCalendarSkips() {
  const taken = useRef(NO_SKIPS);
  useEffect(() => {
    const controller = new AbortController();
    const openedAt = Date.now();
    const read = async () => {
      try {
        const res = await fetch(CHURCH.calendar.feedUrl, { signal: controller.signal });
        if (!res.ok) return;
        const feed = await res.json();
        if (controller.signal.aborted) return;
        const now = currentTime();
        taken.current = adoptSkips(taken.current, calendarSkips(feed, now), {
          now, underWay: findWindow(now, effectiveScheduleConfig()) !== null, upMs: Date.now() - openedAt,
        });
        setCalendarSkips(taken.current);
      } catch { /* offline: the last answer stands */ }
    };
    read();
    const timer = setInterval(read, REFRESH_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') read(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
}
