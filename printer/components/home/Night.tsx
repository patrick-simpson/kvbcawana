import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Twin, TwinHandle } from './Twin';

/*
 * The club night (owner, 2026-10-16: "Club night, live"). The page is one
 * Wednesday evening at Kennebec Valley Baptist Church, played on the REAL
 * screens (Twin.tsx), with the time of night as its spine:
 *
 *   #welcome   5:45  the lobby TV's welcome: the church's logo and the intro
 *                    film (owner 2026-11-01: "the new welcome graphics"), then
 *                    every season poster (the lobby's own list: the Grand Prix
 *                    video too; 5:55 "Coming up" folded in here 2026-11-09)
 *   #doors     5:50  the check-in page on a phone (the reader taps names, or it
 *                    taps on its own), the label each tap prints, the lobby TV
 *   #opening   6:00  the projector wall: the countdown runs out, the grand welcome
 *   #projector 6:05  the projector wall: game time, T&T's game scored live (the scoreboard)
 *   #journey   6:30  the Journey room's PC: the lesson starts, run from the
 *                    leader's phone remote (#remote; the reader may press too)
 *   #pickup    7:30  the lobby's pickup board, and /settings on a laptop
 *
 * Every name is made up (site/showcase/stub.js has the club). The screens'
 * clocks are wall-clock time on the night of 2026-10-14, a Wednesday.
 */
const NIGHT = '2026-10-14';
const wall = (hms: string) => `${NIGHT}T${hms}`;

/** Wall-clock ISO for `hms` plus `ms` (no offset: the twins read it as local time). */
const isoAfter = (hms: string, ms: number) => {
  const [h, m, s] = hms.split(':').map(Number);
  const d = new Date(2026, 9, 14, h, m, s);
  return new Date(d.getTime() + ms).toISOString();
};

const reduced = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ── The clock on the page ────────────────────────────────────────────────────
interface ClockState { at: string; since: number }
interface ClockCtxValue {
  clock: ClockState;
  enter: (at: string, again?: boolean) => void;
  /** The last scene (8:00) is on screen: the clock stands at 8:00, whatever scene was playing. */
  over: boolean;
  setOver: (over: boolean) => void;
}
const ClockCtx = createContext<ClockCtxValue>({
  clock: { at: '17:44:30', since: 0 }, enter: () => {}, over: false, setOver: () => {},
});

export const NightClock: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [clock, setClock] = useState<ClockState>({ at: '17:44:30', since: Date.now() });
  // `again` winds the same scene's clock back to its start (the 6:00 countdown, when it runs).
  const enter = useCallback((at: string, again = false) => setClock((c) => (c.at === at && !again ? c : { at, since: Date.now() })), []);
  const [over, setOver] = useState(false);
  return <ClockCtx.Provider value={{ clock, enter, over, setOver }}>{children}</ClockCtx.Provider>;
};

/** For the 8:00 scene: the clock reads 8:00 as soon as a good part of it is up. */
export function useNightOver(): React.RefObject<HTMLElement> {
  const ref = useRef<HTMLElement>(null);
  const { setOver } = useContext(ClockCtx);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setOver(e.isIntersecting), { rootMargin: '0px 0px -15% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [setOver]);
  return ref;
}

/** "6:04" and "PM" for the scene in view, ticking in real seconds. */
export function useNightTime(): { hm: string; ampm: string; minutes: number } {
  const { clock, over } = useContext(ClockCtx);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
  if (over) return { hm: '8:00', ampm: 'PM', minutes: 20 * 60 };
  const [h, m, s] = clock.at.split(':').map(Number);
  const total = h * 3600 + m * 60 + s + Math.floor((Date.now() - clock.since) / 1000);
  const hh = Math.floor(total / 3600) % 24;
  const mm = Math.floor(total / 60) % 60;
  return { hm: `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')}`, ampm: hh < 12 ? 'AM' : 'PM', minutes: hh * 60 + mm };
}

/** Marks its scene as the one in view (the middle of the screen is inside it). */
function useScene(at: string): [React.RefObject<HTMLElement>, boolean] {
  const ref = useRef<HTMLElement>(null);
  const { enter } = useContext(ClockCtx);
  const [active, setActive] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setActive(true); return; }
    const io = new IntersectionObserver(([e]) => {
      setActive(e.isIntersecting);
      if (e.isIntersecting) enter(at);
    }, { rootMargin: '-50% 0px -50% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [at, enter]);
  return [ref, active];
}

/** setInterval that runs only while `on`. */
function useEvery(on: boolean, ms: number, fn: () => void) {
  const saved = useRef(fn);
  saved.current = fn;
  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => saved.current(), ms);
    return () => window.clearInterval(t);
  }, [on, ms]);
}

const Time: React.FC<{ hm: string; ampm?: string }> = ({ hm, ampm = 'PM' }) => (
  <p className="kv-scene__time" aria-hidden="true"><span>{hm}</span><small>{ampm}</small></p>
);

const Tag: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className="kv-tag">{children}</p>;

// ── 5:50 Doors open ──────────────────────────────────────────────────────────
// The showcase's club, in the order the check-in page taps them by itself.
const ARRIVALS = [
  'Maya Brightwater', 'Noah Fairbanks', 'Ella Marchetti', 'Leo Castellan', 'Owen Pemberly', 'Lucy Ambrose',
  'Ruby Ashford', 'Ivy Calloway', 'Ezra Holloway', 'Mia Rourke', 'Eli Thornbury', 'Jude Winslow',
  'Nora Whitcombe', 'Ava Linden', 'Sophia Hartwell', 'Caleb Moreland',
];
const COUNTS: Record<string, number> = { Puggles: 6, Cubbies: 9, Sparks: 11, 'T&T': 12, Trek: 0, Journey: 0 };

interface Printed { key: number; first: string; club: string }

const Printer: React.FC<{ printed: Printed[] }> = ({ printed }) => {
  const last = printed[printed.length - 1];
  return (
    <figure className="kv-printer" aria-label={last ? `The label printer has printed ${last.first}'s name tag` : 'The label printer, waiting'}>
      <div className="kv-printer__out">
        {last && (
          <img key={last.key} className="kv-printer__label" src={`/showcase/labels/${last.first.toLowerCase()}.png`}
            alt={`${last.first}'s name tag (${last.club}), printed by the real label renderer`} width="600" height="300" />
        )}
      </div>
      <div className="kv-printer__body" aria-hidden="true"><span className="kv-printer__slot" /><span className="kv-printer__led" /></div>
      <figcaption><Tag>Label printer</Tag></figcaption>
    </figure>
  );
};

const Doors: React.FC = () => {
  const [ref, active] = useScene('17:50:30');
  const phone = useRef<TwinHandle>(null);
  const tv = useRef<TwinHandle>(null);
  const [printed, setPrinted] = useState<Printed[]>([]);
  const done = useRef(new Set<string>());
  const lastAuto = useRef<{ name: string; t: number } | null>(null);
  const lastHuman = useRef(0);
  const n = useRef(0);
  const counts = useRef({ ...COUNTS });

  const onCheckin = useCallback((data: Record<string, unknown>) => {
    const first = String(data.firstName || '');
    const last = String(data.lastName || '');
    const club = String(data.club || '');
    const name = `${first} ${last}`;
    done.current.add(name);
    const auto = lastAuto.current && lastAuto.current.name === name && Date.now() - lastAuto.current.t < 4000;
    if (!auto) lastHuman.current = Date.now();
    const at = typeof data.at === 'string' ? data.at : new Date().toISOString();
    n.current += 1;
    tv.current?.send({ type: 'showcase:frame', e: 'checkin', d: { id: `showcase-${n.current}-${first}`, firstName: first, club, at } });
    counts.current[club] = (counts.current[club] || 0) + 1;
    tv.current?.send({ type: 'showcase:frame', e: 'tally', d: { counts: { ...counts.current }, at } });
    setPrinted((p) => [...p.slice(-3), { key: n.current, first, club }]);
  }, []);

  // While nobody is tapping, the phone checks the next child in by itself.
  useEvery(active, 4600, () => {
    if (!phone.current?.loaded() || !tv.current?.loaded()) return;
    const now = Date.now();
    if (now - lastHuman.current < 12000) return;
    const next = ARRIVALS.find((name) => !done.current.has(name));
    if (!next) return;
    lastAuto.current = { name: next, t: Date.now() };
    phone.current.send({ type: 'showcase:click', selector: `.fam[aria-label="${next}"]` });
  });

  return (
    <section ref={ref} id="doors" className="kv-scene kv-scene--doors" aria-labelledby="doors-title">
      <div className="kv-wrap kv-scene__grid">
        <div className="kv-scene__copy">
          <Time hm="5:50" />
          <h2 className="kv-scene__title" id="doors-title">Doors open.</h2>
          <p className="kv-scene__line">Tap a name on the phone. A label prints and the lobby says hello.</p>
        </div>
        <div className="kv-scene__stage kv-doors">
          <figure id="phone" className="kv-device kv-device--phone">
            <Twin ref={phone} kind="checkin" at={wall('17:50:30')} width={390} height={844} interactive
              title="The check-in page, awana.kvbchurch.org/checkin, with a made-up roster: tap a name to check that child in"
              onEvent={(what, data) => { if (what === 'checkin') onCheckin(data); }} />
            <figcaption><Tag>Check-in · any phone</Tag></figcaption>
          </figure>
          <div id="labels" className="kv-doors__printer"><Printer printed={printed} /></div>
          <figure id="lobby" className="kv-device kv-device--tv">
            <Twin ref={tv} kind="lobby" at={wall('17:50:30')} width={1600} height={900}
              title="The lobby TV, welcoming each child by first name" />
            <figcaption><Tag>Lobby TV</Tag></figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
};

// ── 5:45 Welcome in, and what's coming up ────────────────────────────────────
// ONE lobby TV (owner 2026-11-09: the home page was twice its length; 5:55
// "Coming up" folded in here). It opens on the lobby's welcome (owner,
// 2026-11-01: the new welcome graphics): the flagship slide, the church's logo
// landing big in the middle, carrying on into the intro film and back, on
// every pass of this twin (`intro`; lobby/src/lib/flagship.js showcaseIntro).
// After WELCOME_MS it plays every poster the lobby has (owner, 2026-10-16: "a
// section for the promos that plays all of them on loop. Then any new ones can
// get added"), each to its end card as the Settings window's Preview the
// promos plays it, then the welcome again. The list is the lobby's own
// (PREVIEW_PROMOS, handed up by the twin), so a new poster joins by itself.
interface PromoItem { key: string; label: string }
const WELCOME_MS = 14000; // the welcome's turn before (and between) the posters
const PROMO_GAP_MS = 900;
const PROMO_START_MS = 5000; // a poster that never comes up is skipped
const PROMO_MAX_MS = 40000; // and one that never ends is moved on from

const Welcome: React.FC = () => {
  const [ref, active] = useScene('17:45:00');
  const tv = useRef<TwinHandle>(null);
  const [list, setList] = useState<PromoItem[]>([]);
  const [now, setNow] = useState<PromoItem | null>(null);
  const fresh = () => ({ next: 0, sentAt: 0, playing: false, endedAt: 0, welcomeAt: Date.now() });
  const run = useRef(fresh());
  useEffect(() => {
    run.current = fresh();
    if (!active) setNow(null);
  }, [active]);

  useEvery(active, 300, () => {
    if (!tv.current?.loaded() || !list.length) return;
    const r = run.current;
    const t = Date.now();
    if (r.welcomeAt) {
      if (t - r.welcomeAt < WELCOME_MS) return;
      r.welcomeAt = 0;
    }
    const stuck = r.sentAt && ((!r.playing && t - r.sentAt > PROMO_START_MS) || t - r.sentAt > PROMO_MAX_MS);
    const ready = !r.sentAt || stuck || (!r.playing && r.endedAt && t - r.endedAt >= PROMO_GAP_MS);
    if (!ready) return;
    if (r.next > 0 && r.next % list.length === 0 && !r.welcomeAt && r.sentAt) {
      // Every poster has played: the welcome's turn again.
      r.sentAt = 0; r.playing = false; r.endedAt = 0; r.welcomeAt = t;
      r.next = 0;
      setNow(null);
      return;
    }
    const item = list[r.next % list.length];
    r.next += 1;
    r.sentAt = t;
    r.playing = false;
    r.endedAt = 0;
    setNow(item);
    tv.current.send({ type: 'showcase:relay', screen: 'lobby', action: 'preview-promo', data: { key: item.key } });
  });

  const onEvent = (what: string, data: Record<string, unknown>) => {
    if (what === 'promos' && Array.isArray(data.list)) {
      setList((data.list as unknown[]).filter((p): p is PromoItem => !!p && typeof (p as PromoItem).key === 'string' && typeof (p as PromoItem).label === 'string'));
    } else if (what === 'promo') {
      const r = run.current;
      if (data.playing === true) r.playing = true;
      else if (r.playing) { r.playing = false; r.endedAt = Date.now(); }
    }
  };

  return (
    <section ref={ref} id="welcome" className="kv-scene kv-scene--welcome" aria-labelledby="welcome-title">
      <div className="kv-wrap kv-scene__grid">
        <div className="kv-scene__copy">
          <Time hm="5:45" />
          <h2 className="kv-scene__title" id="welcome-title">Welcome in.</h2>
          <p className="kv-scene__line">Before the first family walks in, the lobby says hello, then shows what's coming up: every poster and promo video of the season.</p>
          {list.length > 0 && (
            <ol className="kv-promos__list" aria-label="The season's posters">
              {list.map((p) => <li key={p.key} className={now && now.key === p.key ? 'is-on' : undefined}>{p.label}</li>)}
            </ol>
          )}
        </div>
        <div className="kv-scene__stage">
          <figure className="kv-device kv-device--tv">
            <Twin ref={tv} kind="lobby" at={wall('17:45:00')} width={1600} height={900} intro onEvent={onEvent}
              title="The lobby TV: the church's logo and the intro film, then the season's posters, one after another" />
            <figcaption><Tag>{now ? `Lobby TV · ${now.label}` : 'Lobby TV · welcome'}</Tag></figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
};

// ── 6:00 The opening ─────────────────────────────────────────────────────────
// The projector's countdown reaches 0:00 and the grand welcome plays (owner,
// 2026-10-19: "an epic welcome to Awana opening animation"): the six club bands,
// WELCOME letter by letter, the church's logo, the club marks, confetti. Every
// screen in the building shows it at that moment.
//
// It waits for the visitor (2026-12-22: the screen loads while the scene is still
// well below, so its last eight seconds were usually over before anyone got there).
// The wall's clock stands at 0:10 until this scene is the one in view, then runs;
// once the wall is out of sight again it is wound back for the next look.
const ZERO_IN_TEN = '17:59:50';
const OpeningCeremony: React.FC = () => {
  const [ref, active] = useScene(ZERO_IN_TEN);
  const { enter } = useContext(ClockCtx);
  const twin = useRef<TwinHandle>(null);
  const screen = useRef<HTMLElement>(null);
  const shown = useRef(false);   // the wall has its first picture up
  const running = useRef(false);
  const run = () => {
    if (!active || running.current || !shown.current || !twin.current?.loaded()) return;
    running.current = true;
    twin.current.send({ type: 'showcase:clock', at: wall(ZERO_IN_TEN) });
    enter(ZERO_IN_TEN, true);
  };
  const start = useRef(run);
  start.current = run;
  useEffect(() => { if (active) start.current(); }, [active]);
  useEffect(() => {
    const el = screen.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting || !running.current) return;
      running.current = false;
      twin.current?.send({ type: 'showcase:clock', at: wall(ZERO_IN_TEN), hold: true });
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <section ref={ref} id="opening" className="kv-scene kv-scene--opening" aria-labelledby="opening-title">
      <div className="kv-wrap kv-scene__grid">
        <div className="kv-scene__copy">
          <Time hm="6:00" />
          <h2 className="kv-scene__title" id="opening-title">The opening.</h2>
          <p className="kv-scene__line">The countdown hits zero and the whole gym gets its welcome. Every screen in the building plays it at once.</p>
        </div>
        <div className="kv-scene__stage">
          <figure ref={screen} className="kv-device kv-device--wall">
            <Twin ref={twin} kind="projector" hold at={wall(ZERO_IN_TEN)} width={1600} height={900}
              onEvent={(what) => {
                if (what === 'ready') { shown.current = false; running.current = false; }
                if (what === 'shown') { shown.current = true; start.current(); }
              }}
              title="The projector wall: the countdown reaches zero and the grand welcome plays" />
            <figcaption><Tag>Projector wall · the opening</Tag></figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
};

// ── 6:05 Game time ───────────────────────────────────────────────────────────
// The game time scoreboard (owner 2026-11-05): T&T's game up on the wall, scored
// from a leader's phone; a point every few seconds while the scene is in view
// (the twin's stand-in Worker rings its doorbell: RED +1!, a lead, the plates).
const POINTS = ['red', 'green', 'red', 'blue', 'yellow', 'green', 'red', 'blue'];
const Games: React.FC = () => {
  const [ref, active] = useScene('18:04:56');
  const twin = useRef<TwinHandle>(null);
  const turn = useRef(0);
  useEvery(active, 4500, () => {
    twin.current?.send({ type: 'showcase:score', team: POINTS[turn.current % POINTS.length] });
    turn.current += 1;
  });
  return (
    <section ref={ref} id="projector" className="kv-scene kv-scene--projector" aria-labelledby="projector-title">
      <div className="kv-wrap kv-scene__grid">
        <div className="kv-scene__copy">
          <Time hm="6:05" />
          <h2 className="kv-scene__title" id="projector-title">Game time.</h2>
          <p className="kv-scene__line">A leader scores the game from a phone. Every point lands on the wall.</p>
        </div>
        <div className="kv-scene__stage">
          <figure className="kv-device kv-device--wall">
            <Twin ref={twin} kind="projector" score at={wall('18:04:56')} width={1600} height={900}
              title="The projector wall: game time, T&T's game scored live" />
            <figcaption><Tag>Projector wall · scoreboard</Tag></figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
};

// ── 6:30 Journey ─────────────────────────────────────────────────────────────
// The lesson's first 15 seconds, then the teaching slides, one every 3 s (owner,
// 2026-10-16: "only play the first fifteen seconds", then "pop through the slides"),
// pressed on the leader's phone remote beside it (owner, 2026-10-16: "show off the
// leader remote"). The remote twin's presses reach the PC twin as the Worker's
// doorbell carries them; the PC's report reaches the remote as its poll would.
// The reader may press too: the remote is the scene's one interactive screen,
// and a press of theirs holds the automatic leader off for a while.
const LESSON_MS = 15000;
const NO_VIDEO_MS = 25000; // the video never started (no network): on to the slides anyway
const SLIDE_MS = 3000;
const SPLASH_MS = 2500;
const HUMAN_HOLD_MS = 15000;

interface KioskNow { view?: string; slide?: { n?: number; of?: number } }

const Journey: React.FC = () => {
  const [ref, active] = useScene('18:30:02');
  const pc = useRef<TwinHandle>(null);
  const remote = useRef<TwinHandle>(null);
  // What the PC last reported, since when, and when the leader (us or the reader) last pressed.
  const kiosk = useRef<{ view: string; since: number; playing: number; slide: number; of: number }>({ view: '', since: 0, playing: 0, slide: 0, of: 0 });
  const autoAt = useRef(0);
  const humanAt = useRef(0);
  const lastPress = useRef(0);
  useEffect(() => {
    if (!active) { kiosk.current = { view: '', since: 0, playing: 0, slide: 0, of: 0 }; humanAt.current = 0; lastPress.current = 0; }
  }, [active]);

  /** Press a button on the remote, as a leader's thumb would (or straight to the PC if the remote is not up). */
  const tap = (selector: string, action: string) => {
    autoAt.current = Date.now();
    lastPress.current = Date.now();
    if (remote.current?.loaded()) remote.current.send({ type: 'showcase:click', selector });
    else pc.current?.send({ type: 'showcase:journey', action });
  };

  useEvery(active, 500, () => {
    if (!pc.current?.loaded()) return;
    const now = Date.now();
    if (now - humanAt.current < HUMAN_HOLD_MS) return;
    const k = kiosk.current;
    if (!k.view) return;
    if (k.view === 'splash') {
      if (now - k.since >= SPLASH_MS && now - lastPress.current > SPLASH_MS) tap('#btn-begin', 'begin');
    } else if (k.view === 'intro' || k.view === 'video') {
      const due = k.playing ? k.playing + LESSON_MS : k.since + NO_VIDEO_MS;
      // Over a video the remote's slides button takes a second tap (so a stray thumb never ends a lesson).
      if (now >= due && now - lastPress.current > 1500) {
        tap('#btn-slides', 'slides-start');
        window.setTimeout(() => { if (remote.current?.loaded()) remote.current.send({ type: 'showcase:click', selector: '#btn-slides' }); }, 700);
      }
    } else if (k.view === 'slides') {
      if (k.slide < k.of && now - lastPress.current >= SLIDE_MS) tap('#btn-next', 'slide-next');
    }
  });

  const onKiosk = (what: string, data: Record<string, unknown>) => {
    if (what === 'video-playing' && !kiosk.current.playing) kiosk.current.playing = Date.now();
    if (what !== 'now') return;
    remote.current?.send({ type: 'showcase:now', now: data });
    const n = data as KioskNow;
    const view = typeof n.view === 'string' ? n.view : '';
    const k = kiosk.current;
    // Intro then video is one stretch: the lesson's clock runs from the first of them.
    const lesson = (v: string) => v === 'intro' || v === 'video';
    if (view !== k.view && !(lesson(view) && lesson(k.view))) { k.since = Date.now(); if (!lesson(view)) k.playing = 0; }
    k.view = view;
    k.slide = n.slide && typeof n.slide.n === 'number' ? n.slide.n : 0;
    k.of = n.slide && typeof n.slide.of === 'number' ? n.slide.of : 0;
  };
  const onRemote = (what: string, data: Record<string, unknown>) => {
    if (what !== 'press' || typeof data.action !== 'string') return;
    if (Date.now() - autoAt.current > 1500) humanAt.current = Date.now();
    lastPress.current = Date.now();
    pc.current?.send({ type: 'showcase:journey', action: data.action, id: data.id, data: data.data });
  };

  return (
    <section ref={ref} id="journey" className="kv-scene kv-scene--journey" aria-labelledby="journey-title">
      <div className="kv-wrap kv-scene__grid">
        <div className="kv-scene__copy">
          <Time hm="6:30" />
          <h2 className="kv-scene__title" id="journey-title">Journey.</h2>
          <p className="kv-scene__line">Down the hall, the students' lesson starts on time, captions and all. The leader runs it from their own phone: press Next and the slide moves.</p>
          <p className="kv-scene__note">Curriculum the church already licenses through its own Awana Ministry Membership.</p>
        </div>
        <div className="kv-scene__stage kv-journey">
          <figure className="kv-device kv-device--monitor">
            <Twin ref={pc} kind="journey" at={wall('18:30:02')} width={1600} height={900} onEvent={onKiosk}
              title="The Journey room's PC: the lesson's title cards, its first seconds, then the teaching slides" />
            <span className="kv-device__stand" aria-hidden="true" />
            <figcaption><Tag>Journey room PC</Tag></figcaption>
          </figure>
          <figure id="remote" className="kv-device kv-device--phone kv-journey__remote">
            <Twin ref={remote} kind="remote" at={wall('18:30:02')} width={390} height={844} interactive onEvent={onRemote}
              title="The leader's phone remote: Begin, Back and Next for the Journey room's screen" />
            <figcaption><Tag>Leader's remote · any phone</Tag></figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
};

// ── 7:30 Pickup ──────────────────────────────────────────────────────────────
const STILL_HERE: [string, string][] = [
  ['Ava', 'Puggles'], ['Mia', 'Puggles'], ['Leo', 'Cubbies'], ['Ezra', 'Cubbies'], ['Ruby', 'Cubbies'],
  ['Maya', 'Sparks'], ['Owen', 'Sparks'], ['Ivy', 'Sparks'], ['Jude', 'Sparks'], ['Noah', 'T&T'],
  ['Lucy', 'T&T'], ['Eli', 'T&T'], ['Nora', 'T&T'], ['Finn', 'T&T'],
];

const FIRST_PICKUP_MS = 8000;
const PICKUP_EVERY_MS = 11500;
const LIST_EVERY_MS = 3800;

const Pickup: React.FC = () => {
  const [ref, active] = useScene('19:31:00');
  const tv = useRef<TwinHandle>(null);
  const list = useRef(STILL_HERE.slice());
  const since = useRef(0);
  const sent = useRef(0);
  const leaves = useRef(0);
  useEffect(() => {
    if (!active) return;
    list.current = STILL_HERE.slice();
    since.current = Date.now();
    sent.current = 0;
    leaves.current = since.current + FIRST_PICKUP_MS;
  }, [active]);
  const board = () => tv.current?.send({
    type: 'showcase:frame', e: 'checkout',
    d: { entries: list.current.map(([firstName, club]) => ({ firstName, club })), printed: 54, at: isoAfter('19:31:00', Date.now() - since.current) },
  });
  // The list goes out every few seconds, as the Worker keeps it fresh; a parent comes
  // now and then. The "has checked out" banner stands in the list's place for three
  // seconds, so the room between two pickups is what lets the list be read.
  useEvery(active, 1000, () => {
    if (!tv.current?.loaded()) return;
    const now = Date.now();
    const picked = sent.current > 0 && list.current.length > 3 && now >= leaves.current;
    if (picked) {
      list.current.splice(Math.floor((now / 1000) % list.current.length), 1);
      leaves.current = now + PICKUP_EVERY_MS;
    }
    if (picked || now - sent.current >= LIST_EVERY_MS) { sent.current = now; board(); }
  });
  return (
    <section ref={ref} id="pickup" className="kv-scene kv-scene--pickup" aria-labelledby="pickup-title">
      <div className="kv-wrap kv-scene__grid">
        <div className="kv-scene__copy">
          <Time hm="7:30" />
          <h2 className="kv-scene__title" id="pickup-title">Pickup.</h2>
          <p className="kv-scene__line">Who's still here, club by club, until the last one heads home.</p>
        </div>
        <div className="kv-scene__stage kv-pickup">
          <figure className="kv-device kv-device--tv">
            <Twin ref={tv} kind="lobby" at={wall('19:31:00')} width={1600} height={900}
              title="The lobby TV at pickup: who is not checked out yet, by club" />
            <figcaption><Tag>Lobby TV</Tag></figcaption>
          </figure>
          <figure id="app" className="kv-device kv-device--laptop">
            <Twin kind="settings" at={wall('19:31:00')} width={1400} height={900}
              title="awana.kvbchurch.org/settings: tonight's count, the printers and every screen, from any phone or laptop" />
            <span className="kv-device__stand" aria-hidden="true" />
            <figcaption><Tag>Settings · every screen, one page</Tag></figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
};

/** The night, scene by scene. */
export const Night: React.FC = () => (
  <div id="night" className="kv-night">
    <Welcome />
    <Doors />
    <OpeningCeremony />
    <Games />
    <Journey />
    <Pickup />
  </div>
);

export { reduced };
