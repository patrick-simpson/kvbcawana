import { M } from '../../lib/motion.jsx';
import { landsAt, EASE_SLAM, EASE_OUT } from './kit.jsx';
import { dateTile, whenLine } from '../../lib/churchEvents.js';
import { localDateStr } from '../../lib/calendarLogic.js';
import LOGO_WHITE from '../../../../shared/brand/logos/kvbc-awana-two-line-white.svg';

// ─────────────────────────────────────────────────────────────
// "Church events": the next few events the church hosts, as cards with a
// date tile (owner 2026-12-02, from the church's December "Special Events"
// sign). WHICH events and how long it holds are decided in the pure
// src/lib/churchEvents.js (the table lives there); this is only the art.
//
// The lobby's own kit (Paytone One shout, Figtree body), not a poster's
// faces, so every class is `.church-events*`, never `.promo-*`
// (src/lib/promoFonts.test.js). Flat: hard offsets only, no gradient, blur
// or glow. Calm: nothing loops.
//
// Beat sheet (seconds into the hold):
//   0.0  the navy corner tab with the church's logo drops in; down by 0.5.
//   0.2  COMING UP AT KVBC, then 0.3 CHURCH EVENTS land, in place by 0.7.
//   0.6  the cards rise one after another, 0.12 s apart (six by ~1.4 s).
//        Then everything is still, to the end of the hold.
//
// The LAST keyframe of every piece is the finished slide, the frame
// ?lowPower=1 / zero animation shows.
// ─────────────────────────────────────────────────────────────

export const DETAILS = Object.freeze({ default: Object.freeze([]) });

export const CHURCH_EVENTS_LABEL = 'Church events';

const TAB = landsAt(0, 0.5, { opacity: [0, 1], y: ['-100%', '0%'] }, EASE_OUT);
const KICKER = landsAt(0.2, 0.4, { opacity: [0, 1], y: ['0.5em', '0em'] }, EASE_SLAM);
const HEAD = landsAt(0.3, 0.4, { opacity: [0, 1], y: ['0.35em', '0em'] }, EASE_SLAM);
const CARD = (i) => landsAt(0.6 + i * 0.12, 0.45, { opacity: [0, 1], y: ['30%', '0%'] }, EASE_SLAM);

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
      <M.div className="church-events__tab" aria-hidden="true" {...TAB}>
        <img className="church-events__logo" src={LOGO_WHITE} alt="" draggable="false" />
      </M.div>

      <div className="church-events__stage" aria-hidden="true">
        <div className="church-events__head">
          <M.div className="church-events__kicker" {...KICKER}>Coming up at KVBC</M.div>
          <M.div className="church-events__title" {...HEAD}>Church events</M.div>
        </div>
        <div className="church-events__grid" data-count={events.length}>
          {events.map((e, i) => {
            const t = dateTile(e.date);
            return (
              <M.div key={`${e.date}-${e.title}`} className="church-events__card" {...CARD(i)}>
                <div className="church-events__date">
                  <span className="church-events__month">{t.month}</span>
                  <span className="church-events__day">{t.day}</span>
                </div>
                <div className="church-events__copy">
                  <div className="church-events__name">{e.title}</div>
                  <div className="church-events__when">{whenLine(e, today)}</div>
                  <div className="church-events__blurb">{e.blurb}</div>
                </div>
              </M.div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
