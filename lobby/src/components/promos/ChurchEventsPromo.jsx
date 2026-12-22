import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { M } from '../../lib/motion.jsx';
import { LobbyLiveContext } from '../../lib/lobbyLive.jsx';
import { landsAt, EASE_OUT } from './kit.jsx';
import { dateTile, eventSlideSec, whenLine } from '../../lib/churchEvents.js';
import { localDateStr } from '../../lib/calendarLogic.js';
import CHURCH_LOGO from '../../../../site/cast/church/kvbc-logo.png';
import CHURCH_LOGO_WHITE from '../../../../site/cast/church/kvbc-logo-white.png';
import MANTEL_OFF from '../../assets/church-events/mantel-off.webp';
import MANTEL_ON from '../../assets/church-events/mantel-on.webp';
import VILLAGE_OFF from '../../assets/church-events/village-off.webp';
import VILLAGE_ON from '../../assets/church-events/village-on.webp';
import TABLE_OFF from '../../assets/church-events/table-off.webp';
import TABLE_ON from '../../assets/church-events/table-on.webp';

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
// Three layouts (the descriptor's `layout`, chosen on the Church events card):
//   spotlight  the DEFAULT (owner 2026-12-02: "the default be some hybrid of
//         them all showing up and one of them being highlighted very large",
//         then "I like A"): one event very large on the left, every event
//         listed on the right with that one lit; the light moves down the
//         list, each event for its `eventSlideSec`, the big one sliding over.
// And two looks (`christmas`, from the card's Look: Automatic = December):
// the church's plain look, or Christmas (owner 2026-12-02: "The only thing
// that needs to be Christmas themed is the upcoming events"): deep red, gold,
// a string of lights across the top and pine sprigs, matched to the lobby's
// tree, garland and gold stockings. Flat (no glow, no gradient) on the drawn
// backgrounds; three more are real 3D scenes made in Blender (2026-12-21,
// video/christmas-scenes/): a lit garland over a mantel, a church in the snow,
// a table edged with fir. A scene comes up unlit and its lights come on once.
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

/**
 * The Christmas look's backgrounds (owner 2026-12-02: picked "Snowy pines",
 * then "can we rotate them", all five; 2026-12-05 the Krita watercolour with
 * its doodles joined as the sixth; 2026-12-21 the three 3D scenes, spread
 * between them): a different one each time the screen comes up, in this
 * order, round and round. Styles: church-events.css
 * `.church-events--tex-*`, files src/assets/church-events/.
 */
export const CHRISTMAS_TEXTURES = Object.freeze(['mantel', 'pines', 'linen', 'village', 'snow', 'plaid', 'table', 'giftwrap', 'watercolour']);
/** The 3D scenes: the same picture with its lights out and with them on. */
const SCENES = Object.freeze({
  mantel: { off: MANTEL_OFF, on: MANTEL_ON },
  village: { off: VILLAGE_OFF, on: VILLAGE_ON },
  table: { off: TABLE_OFF, on: TABLE_ON },
});
let showings = 0;

/** Fetch the next showing's scene ahead of time, so it never comes up half loaded. @param {string} tex */
function preloadScene(tex) {
  const scene = SCENES[tex];
  if (!scene || typeof Image === 'undefined') return;
  for (const src of [scene.off, scene.on]) new Image().src = src;
}

/** The next texture, once per showing (a new mount). @returns {string} */
function useNextTexture() {
  const [tex] = useState(() => {
    const t = CHRISTMAS_TEXTURES[showings % CHRISTMAS_TEXTURES.length];
    showings += 1;
    return t;
  });
  useEffect(() => {
    preloadScene(CHRISTMAS_TEXTURES[(CHRISTMAS_TEXTURES.indexOf(tex) + 1) % CHRISTMAS_TEXTURES.length]);
  }, [tex]);
  return tex;
}

const LOGO = landsAt(0, 0.6, { opacity: [0, 1] }, EASE_OUT);
const HEAD = landsAt(0.2, 0.6, { opacity: [0, 1], y: ['0.3em', '0em'] }, EASE_OUT);
const RULE = landsAt(0.5, 0.5, { opacity: [0, 1], scaleX: [0, 1] }, EASE_OUT);
const ROW = (i) => landsAt(0.6 + i * 0.1, 0.6, { opacity: [0, 1], y: ['18%', '0%'] }, EASE_OUT);

/**
 * @param {{ promo: { events?: Array<import('../../lib/churchEvents.js').ChurchEvent>, today?: string } }} props
 */
export default function ChurchEventsPromo({ promo }) {
  const tex = useNextTexture();
  const events = Array.isArray(promo?.events) ? promo.events : [];
  if (!events.length) return null;
  const today = promo.today || localDateStr(new Date());
  const label = `${CHURCH_EVENTS_LABEL}: ${events.map((e) => {
    const t = dateTile(e.date);
    return `${e.title}, ${t.month} ${t.day}`;
  }).join('; ')}`;
  if (promo.layout === 'one') return <ChurchEventsSlider events={events} today={today} label={label} christmas={!!promo.christmas} tex={tex} />;
  if (promo.layout !== 'list') return <ChurchEventsSpotlight events={events} today={today} label={label} christmas={!!promo.christmas} tex={tex} />;
  return (
    <div className={`promo-slide promo-slide--church-events church-events${promo.christmas ? ` church-events--christmas church-events--tex-${tex}` : ''}`} role="img" aria-label={label}>
      {promo.christmas && <Dressing tex={tex} />}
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
 * Which event is up: each for its own `eventSlideSec`, then the next; the
 * last stays until the hold ends. While a child's name is on screen the clock
 * stops (the slideshow's does too) and picks up where it left off, so no
 * event goes by under a name.
 *
 * @param {Array<import('../../lib/churchEvents.js').ChurchEvent>} events
 * @param {string} today
 */
function useEventStep(events, today, layout = 'one') {
  const { nameUp } = useContext(LobbyLiveContext);
  const [at, setAt] = useState(0);
  // Milliseconds left on the event that is up; reset when a new one comes up.
  const left = useRef(-1);
  useEffect(() => { left.current = -1; }, [at]);
  useEffect(() => {
    if (at >= events.length - 1 || nameUp) return undefined;
    if (left.current < 0) left.current = eventSlideSec(events[at], today, layout) * 1000;
    const start = Date.now();
    const t = window.setTimeout(() => setAt((i) => i + 1), left.current);
    return () => {
      window.clearTimeout(t);
      left.current = Math.max(0, left.current - (Date.now() - start));
    };
  }, [at, events, today, nameUp, layout]);
  return Math.min(at, events.length - 1);
}

/**
 * One event at a time, sliding to the next.
 *
 * @param {{ events: Array<import('../../lib/churchEvents.js').ChurchEvent>, today: string, label: string, christmas?: boolean, tex?: string }} props
 */
export function ChurchEventsSlider({ events, today, label, christmas = false, tex = 'pines' }) {
  const at = useEventStep(events, today);
  const e = events[at];
  const tile = dateTile(e.date);
  return (
    <div className={`promo-slide promo-slide--church-events church-events church-events--one${christmas ? ` church-events--christmas church-events--tex-${tex}` : ''}`} role="img" aria-label={label}>
      {christmas && <Dressing tex={tex} />}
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

// The spotlight's change: the old event lifts away, then the new one comes up
// from below piece by piece, the way the light on the list is moving.
const SPOT_OUT = { opacity: 0, y: '-3%', transition: { duration: 0.28, ease: [0.4, 0, 1, 1] } };
const PIECE = (i) => landsAt(0.2 + i * 0.07, 0.55, { opacity: [0, 1], y: ['0.35em', '0em'] }, EASE_OUT);
const PIECES = [0, 1, 2, 3].map(PIECE);

/**
 * Where the lit row is in the panel, so ONE gold plate can glide from row to
 * row (transform only). Null until there is a layout to measure: the row then
 * wears the colour itself.
 * @param {number} at @param {number} count
 */
function useLitRow(at, count) {
  const panel = useRef(/** @type {HTMLDivElement|null} */ (null));
  const [row, setRow] = useState(/** @type {{ top: number, height: number }|null} */ (null));
  useLayoutEffect(() => {
    const box = panel.current;
    if (!box) return undefined;
    const measure = () => {
      const el = /** @type {HTMLElement|undefined} */ (box.querySelectorAll('.church-events__row')[at]);
      if (!el || !el.offsetHeight) return;
      setRow((was) => (was && was.top === el.offsetTop && was.height === el.offsetHeight ? was : { top: el.offsetTop, height: el.offsetHeight }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return () => watch.disconnect();
  }, [at, count]);
  return { panel, row };
}

const PANEL = landsAt(0.3, 0.7, { opacity: [0, 1], x: ['8%', '0%'] }, EASE_OUT);

/**
 * The spotlight (the default layout): the event in the light very large on
 * the left, every event listed on the right with that one lit. The light
 * moves down the list on the same clock as the slider (useEventStep).
 *
 * @param {{ events: Array<import('../../lib/churchEvents.js').ChurchEvent>, today: string, label: string, christmas?: boolean, tex?: string }} props
 */
export function ChurchEventsSpotlight({ events, today, label, christmas = false, tex = 'pines' }) {
  const at = useEventStep(events, today, 'spotlight');
  const e = events[at];
  const tile = dateTile(e.date);
  const { panel, row } = useLitRow(at, events.length);
  return (
    <div className={`promo-slide promo-slide--church-events church-events church-events--spotlight${christmas ? ` church-events--christmas church-events--tex-${tex}` : ''}`} role="img" aria-label={label}>
      {christmas && <Dressing tex={tex} />}
      <div className="church-events__stage" aria-hidden="true">
        <div className="church-events__spot-head">
          <M.img className="church-events__logo" src={christmas ? CHURCH_LOGO_WHITE : CHURCH_LOGO} alt="" draggable="false" {...LOGO} />
          <M.div className="church-events__title" {...HEAD}>Upcoming events</M.div>
          <M.div className="church-events__rule" {...RULE} />
        </div>
        <div className="church-events__spot">
          <AnimatePresence initial={false}>
            <M.div key={e.id || `${e.date}-${e.title}`} className="church-events__slide" data-at={at} exit={SPOT_OUT}>
              <M.div className="church-events__date church-events__date--big" {...PIECES[0]}>
                <span className="church-events__month">{tile.month}</span>
                <span className="church-events__day">{tile.day}</span>
              </M.div>
              <div className="church-events__copy">
                <M.div className="church-events__name" {...PIECES[1]}>{e.title}</M.div>
                <M.div className="church-events__when" {...PIECES[2]}>{whenLine(e, today)}</M.div>
                {e.blurb && <M.div className="church-events__blurb" {...PIECES[3]}>{e.blurb}</M.div>}
              </div>
            </M.div>
          </AnimatePresence>
        </div>
        {events.length > 1 && (
          <div className="church-events__dots church-events__dots--left">
            {events.map((x, i) => <span key={x.id || i} className={`church-events__dot${i === at ? ' is-on' : ''}`} />)}
          </div>
        )}
        <M.div ref={panel} className={`church-events__panel${row ? ' has-glide' : ''}`} {...PANEL}>
          {row && <div className="church-events__lit" style={{ height: row.height, transform: `translateY(${row.top}px)` }} />}
          {events.map((x, i) => {
            const t = dateTile(x.date);
            return (
              <div key={x.id || i} className={`church-events__row${i === at ? ' is-on' : ''}`}>
                <div className="church-events__row-date">
                  <span className="church-events__month">{t.month}</span>
                  <span className="church-events__day">{t.day}</span>
                </div>
                <div className="church-events__row-copy">
                  <div className="church-events__row-name">{x.title}</div>
                  <div className="church-events__row-when">{whenLine(x, today).split(' · ').slice(0, 2).join(' · ')}</div>
                </div>
              </div>
            );
          })}
        </M.div>
        {christmas && !SCENES[tex] && <Sprigs />}
      </div>
    </div>
  );
}

// ── The Christmas dressing: flat, drawn once, seeded by nothing (no random). ──

const BULBS = Object.freeze(['#C7323A', '#E9B949', '#F6EBD3', '#2F7A4A', '#C7323A', '#E9B949', '#F6EBD3']);

/** The swags of the string of lights, on a 1920 x 150 grid. */
function lightsArt() {
  const W = 1920, swags = 4, per = W / swags, y0 = 18, sag = 46, n = 7;
  let wire = '';
  const bulbs = [];
  for (let s = 0; s < swags; s += 1) {
    const x0 = s * per, x1 = x0 + per, cx = x0 + per / 2, cy = y0 + sag * 2;
    wire += `M${x0},${y0} Q${cx},${cy} ${x1},${y0} `;
    for (let k = 1; k < n; k += 1) {
      const t = k / n;
      const x = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * cx + t * t * x1;
      const y = (1 - t) * (1 - t) * y0 + 2 * (1 - t) * t * cy + t * t * y0;
      bulbs.push({ x, y, tilt: (k - n / 2) * 6, color: BULBS[(s * n + k) % BULBS.length] });
    }
  }
  return { wire, bulbs };
}
const LIGHTS = lightsArt();
// The scene's lights come on: a flicker, then up and steady for the rest of the hold.
const LIGHTS_ON = landsAt(1.3, 1.5, { opacity: [0, 0.45, 0.25, 1] }, 'easeInOut');

/** What a Christmas background wears: a 3D scene, or the drawn string of lights. @param {{ tex: string }} props */
function Dressing({ tex }) {
  const scene = SCENES[tex];
  if (!scene) return <ChristmasLights />;
  return (
    <div className="church-events__scene" aria-hidden="true">
      <img src={scene.off} alt="" draggable="false" />
      <M.img src={scene.on} alt="" draggable="false" {...LIGHTS_ON} />
    </div>
  );
}

/** A string of lights across the top of the screen. */
function ChristmasLights() {
  return (
    <M.svg className="church-events__lights" viewBox="0 0 1920 150" preserveAspectRatio="xMidYMin slice" aria-hidden="true" {...LOGO}>
      <path d={LIGHTS.wire} />
      {LIGHTS.bulbs.map((b) => (
        <g key={`${b.x}`} transform={`translate(${b.x},${b.y}) rotate(${b.tilt})`}>
          <rect x="-6" y="0" width="12" height="11" rx="2" className="church-events__cap" />
          <ellipse cx="0" cy="25" rx="11" ry="16" fill={b.color} />
          <ellipse cx="-4" cy="19" rx="3" ry="5" className="church-events__shine" />
        </g>
      ))}
    </M.svg>
  );
}

/** One flat pine sprig with berries. @param {{ x: number, y: number, r: number }} p */
function Sprig({ x, y, r }) {
  return (
    <g transform={`translate(${x},${y}) rotate(${r})`}>
      <path d="M0,0 L120,0" className="church-events__twig" />
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <g key={i}>
          <path d={`M${10 + i * 16},0 l14,-22 l6,4 z`} className="church-events__needle" />
          <path d={`M${10 + i * 16},0 l14,22 l6,-4 z`} className="church-events__needle church-events__needle--dark" />
        </g>
      ))}
      <circle cx="18" cy="-6" r="8" className="church-events__berry" />
      <circle cx="30" cy="4" r="8" className="church-events__berry church-events__berry--light" />
      <circle cx="22" cy="12" r="7" className="church-events__berry church-events__berry--dark" />
    </g>
  );
}

/** Pine sprigs on the panel's corners, on the stage's 1920 x 1080 grid. */
function Sprigs() {
  return (
    <svg className="church-events__sprigs" viewBox="0 0 1920 1080" aria-hidden="true">
      <Sprig x={1210} y={300} r={-30} />
      <Sprig x={1830} y={850} r={160} />
    </svg>
  );
}
