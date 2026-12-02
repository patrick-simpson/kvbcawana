import { useContext, useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { M } from '../../lib/motion.jsx';
import { LobbyLiveContext } from '../../lib/lobbyLive.jsx';
import { landsAt, EASE_OUT } from './kit.jsx';
import { dateTile, eventSlideSec, whenLine } from '../../lib/churchEvents.js';
import { localDateStr } from '../../lib/calendarLogic.js';
import CHURCH_LOGO from '../../../../site/cast/church/kvbc-logo.png';

// ─────────────────────────────────────────────────────────────
// "Church events": the church's next events (owner 2026-12-02). WHICH events
// and how long it holds (long enough to read every card, counted from its
// words) are decided in shared/churchEvents.js; the list is the sync
// service's, edited on /settings → Slides & look → Church events. This is
// only the art.
//
// The CHURCH's look, never Awana's (owner 2026-12-02: "should follow the
// general Church design language, kvbchurch.org"): the kit Cast wears,
// site/cast/church/ (Jost headings, Almarai text, warm charcoal on cream, tan
// and deep green, the church's own logo). Every class is `.church-events*`,
// never `.promo-*`, and no Awana kit token (src/lib/promoFonts.test.js).
// Calm, like Cast: opacity and a little travel, eased, never bouncy; nothing
// loops.
//
// Two layouts (owner 2026-12-02: "an option in settings where it shows one
// event at a time in a slider. By default, it should be one event at a
// time"; the descriptor's `layout`, chosen on the Church events card):
//   one   each event fills the screen on its own for its `eventSlideSec`
//         (its words at reading speed, 6 to 12 s), then slides left to the
//         next; dots at the foot say where it is. The hold is their sum.
//   list  all of them on one screen, two columns (the beat sheet below).
// With zero animation the slider still steps from event to event, just
// without the slide.
//
// Beat sheet, list (seconds into the hold):
//   0.0  the church's logo fades in.
//   0.2  UPCOMING EVENTS rises in; 0.5 the tan rule under it.
//   0.6  the events rise one after another, 0.1 s apart (six by ~1.6 s).
//        Then everything is still, to the end of the hold.
//
// The LAST keyframe of every piece is the finished slide, the frame
// ?lowPower=1 / zero animation shows.
// ─────────────────────────────────────────────────────────────

export const DETAILS = Object.freeze({ default: Object.freeze([]) });

export const CHURCH_EVENTS_LABEL = 'Upcoming events';

const LOGO = landsAt(0, 0.6, { opacity: [0, 1] }, EASE_OUT);
const HEAD = landsAt(0.2, 0.6, { opacity: [0, 1], y: ['0.3em', '0em'] }, EASE_OUT);
const RULE = landsAt(0.5, 0.5, { opacity: [0, 1], scaleX: [0, 1] }, EASE_OUT);
const ROW = (i) => landsAt(0.6 + i * 0.1, 0.6, { opacity: [0, 1], y: ['18%', '0%'] }, EASE_OUT);

/**
 * @param {{ promo: { events?: Array<import('../../lib/churchEvents.js').ChurchEvent>, today?: string } }} props
 */
export default function ChurchEventsPromo({ promo }) {
  const events = Array.isArray(promo?.events) ? promo.events : [];
  if (!events.length) return null;
  const today = promo.today || localDateStr(new Date());
  const label = `${CHURCH_EVENTS_LABEL}: ${events.map((e) => {
    const t = dateTile(e.date);
    return `${e.title}, ${t.month} ${t.day}`;
  }).join('; ')}`;
  if (promo.layout !== 'list') return <ChurchEventsSlider events={events} today={today} label={label} />;
  return (
    <div className="promo-slide promo-slide--church-events church-events" role="img" aria-label={label}>
      <div className="church-events__stage" aria-hidden="true">
        <div className="church-events__head">
          <M.img className="church-events__logo" src={CHURCH_LOGO} alt="" draggable="false" {...LOGO} />
          <M.div className="church-events__title" {...HEAD}>Upcoming events</M.div>
          <M.div className="church-events__rule" {...RULE} />
        </div>
        <div className="church-events__grid" data-count={events.length}>
          {events.map((e, i) => {
            const t = dateTile(e.date);
            return (
              <M.div key={e.id || `${e.date}-${e.title}`} className="church-events__event" {...ROW(i)}>
                <div className="church-events__date">
                  <span className="church-events__month">{t.month}</span>
                  <span className="church-events__day">{t.day}</span>
                </div>
                <div className="church-events__copy">
                  <div className="church-events__name">{e.title}</div>
                  <div className="church-events__when">{whenLine(e, today)}</div>
                  {e.blurb && <div className="church-events__blurb">{e.blurb}</div>}
                </div>
              </M.div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// The slider's move: in from the right, out to the left, eased and calm.
const SLIDE = {
  initial: { opacity: 0, x: '6%' },
  animate: { opacity: 1, x: '0%', transition: { duration: 0.7, ease: EASE_OUT } },
  exit: { opacity: 0, x: '-6%', transition: { duration: 0.5, ease: EASE_OUT } },
};

/**
 * One event at a time. Each stays up for its own `eventSlideSec`, then the
 * next slides in; the last one stays until the hold ends. While a child's
 * name is on screen the clock stops (the slideshow's does too) and picks up
 * where it left off, so no event slides by under a name.
 *
 * @param {{ events: Array<import('../../lib/churchEvents.js').ChurchEvent>, today: string, label: string }} props
 */
export function ChurchEventsSlider({ events, today, label }) {
  const { nameUp } = useContext(LobbyLiveContext);
  const [at, setAt] = useState(0);
  // Milliseconds left on the event that is up; reset when a new one comes up.
  const left = useRef(-1);
  useEffect(() => { left.current = -1; }, [at]);
  useEffect(() => {
    if (at >= events.length - 1 || nameUp) return undefined;
    if (left.current < 0) left.current = eventSlideSec(events[at], today) * 1000;
    const start = Date.now();
    const t = window.setTimeout(() => setAt((i) => i + 1), left.current);
    return () => {
      window.clearTimeout(t);
      left.current = Math.max(0, left.current - (Date.now() - start));
    };
  }, [at, events, today, nameUp]);
  const e = events[Math.min(at, events.length - 1)];
  const tile = dateTile(e.date);
  return (
    <div className="promo-slide promo-slide--church-events church-events church-events--one" role="img" aria-label={label}>
      <div className="church-events__stage" aria-hidden="true">
        <div className="church-events__head church-events__head--small">
          <M.img className="church-events__logo" src={CHURCH_LOGO} alt="" draggable="false" {...LOGO} />
          <M.div className="church-events__title" {...HEAD}>Upcoming events</M.div>
          <M.div className="church-events__rule" {...RULE} />
        </div>
        <div className="church-events__slides">
          <AnimatePresence initial={false}>
            <M.div key={e.id || `${e.date}-${e.title}`} className="church-events__slide" data-at={at} {...SLIDE}>
              <div className="church-events__date church-events__date--big">
                <span className="church-events__month">{tile.month}</span>
                <span className="church-events__day">{tile.day}</span>
              </div>
              <div className="church-events__copy">
                <div className="church-events__name">{e.title}</div>
                <div className="church-events__when">{whenLine(e, today)}</div>
                {e.blurb && <div className="church-events__blurb">{e.blurb}</div>}
              </div>
            </M.div>
          </AnimatePresence>
        </div>
        {events.length > 1 && (
          <div className="church-events__dots">
            {events.map((x, i) => <span key={x.id || i} className={`church-events__dot${i === at ? ' is-on' : ''}`} />)}
          </div>
        )}
      </div>
    </div>
  );
}
