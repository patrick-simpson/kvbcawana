import { M } from '../../lib/motion.jsx';
import { landsAt, EASE_OUT } from './kit.jsx';
import { dateTile, whenLine } from '../../lib/churchEvents.js';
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
// Beat sheet (seconds into the hold):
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
