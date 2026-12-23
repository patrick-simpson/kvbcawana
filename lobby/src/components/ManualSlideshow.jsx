import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AnimatePresence } from 'framer-motion';
import { M, ZeroAnimationContext } from '../lib/motion.jsx';
import { EASE } from '../lib/brand.js';
import {
  HANDOFF, PAINT_AFTER, PAINT_EXTRA_MS, PAINT_MS, STINGER_LAYERS, STINGER_SEC, STINGER_Y, SWAP_AT, firstTransition, holdThenLand,
  holdThenLeave, nextTransition, paintsBetween,
} from '../lib/lobbyMotion.js';
import { LOBBY_THEMES, lobbyTheme, slideFrame } from '../lib/lobbyFrame.js';
import { paintDrop } from '../lib/lobbyJoy.js';
import { spill } from '../lib/paint.js';
import CatalogScene, { AMBIENT_REST_MS } from './CatalogScene.jsx';
import SlideCopy from './SlideCopy.jsx';
import PromoSlide from './PromoSlide.jsx';
import FlagshipSlide from './FlagshipSlide.jsx';
import { flagshipIntroLap, introFits, isFlagshipSlide, showcaseIntro } from '../lib/flagship.js';
import { SEAMLESS_GRACE_SEC, isPromoSlide, promoForLap, promoHasOwnTab } from '../lib/promos.js';
import {
  holdsCheckIns,
  isVideoSlide,
  resolveTheme,
  resolveSizeClass,
  slideDurationMs,
  videoSlideTimerMs,
} from '../lib/slides.js';
import { getVideo } from '../lib/videoStore.js';

// If a video can't load (blob missing on this device, decode error,
// IndexedDB blocked) the show skips ahead after this long instead of
// wedging on a black screen.
export const MISSING_VIDEO_SKIP_MS = 4000;

// The stinger: when a transition involves a slide that holds check-ins (a
// promo poster or a marked slide), a full-screen house wave sweeps up over
// the lobby, the slides swap underneath it, and it sweeps on up and away
// (the mockup's "wipe"). Ordinary slide-to-slide changes hand off instead
// (see src/lib/lobbyMotion.js). The swap happens while the wave covers the
// screen, so the slides' own change waits for it.
// Its shape and its travel are STINGER_LAYERS and STINGER_Y in lobbyMotion.js:
// two solid colors, each one drawing with a wavy top edge and a wavy bottom
// edge, moved together by one transform.
function Stinger() {
  return (
    <M.div
      className="slide-stinger"
      aria-hidden="true"
      initial={{ y: STINGER_Y[0] }}
      // Ends off the top: the frame ?lowPower=1 jumps to shows nothing.
      animate={{ y: STINGER_Y }}
      transition={{ duration: STINGER_SEC, times: [0, 0.47, 0.53, 1], ease: [EASE.wipe, 'linear', EASE.wipe] }}
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" focusable="false">
        {STINGER_LAYERS.map(({ id, color, top, bottom }) => (
          <path key={id} className={`slide-stinger__${id}`} d={`${top} ${bottom} Z`} fill={color} />
        ))}
      </svg>
    </M.div>
  );
}

/**
 * Tracks which slide is up and how the lobby got there, captured once per
 * real change (derived state, the CheckInMoment flip-tracking pattern). The
 * rules are the pure nextTransition() in src/lib/lobbyMotion.js.
 */
function useSlideTransition(showing) {
  const [seen, setSeen] = useState(() => firstTransition(showing));
  const next = nextTransition(seen, showing);
  if (next !== seen) setSeen(next);
  return next;
}

/**
 * A video or a poster over the field. Under the stinger it swaps in (or out)
 * in one frame while the wave covers the screen; otherwise it fades.
 */
function mediaIn(wipe) {
  return wipe
    ? holdThenLand(SWAP_AT, 0.01, { opacity: 0 }, { opacity: 1 }, 'linear')
    : holdThenLand(0, HANDOFF.media, { opacity: 0 }, { opacity: 1 }, 'easeInOut');
}
const MEDIA_VARIANTS = {
  leave: (wipe) => (wipe
    ? holdThenLeave(SWAP_AT, 0.01, { opacity: 1 }, { opacity: 0 }, 'linear')
    : holdThenLeave(0, HANDOFF.media, { opacity: 1 }, { opacity: 0 }, 'easeInOut')),
};

function Media({ wipe, children }) {
  const [enter] = useState(() => mediaIn(wipe));
  return (
    <M.div
      className="manual-slide lobby-media"
      initial={enter.initial}
      animate={enter.animate}
      transition={enter.transition}
      variants={MEDIA_VARIANTS}
      exit="leave"
    >
      {children}
    </M.div>
  );
}

/** AnimatePresence, except under zero animation, where a change is a cut. */
function Presence({ zero, custom, children }) {
  if (zero) return children;
  return <AnimatePresence initial custom={custom}>{children}</AnimatePresence>;
}

/**
 * Plays the user's typed slides full-screen behind the check-in moment, on
 * the lobby scene (CatalogScene): one persistent studio (field and chrome)
 * with only the copy changing. Same layering as the setup placeholder
 * (z-index 0), so the check-in moment and confetti stack above.
 *
 * Video slides play muted (kiosk reloads have no user gesture, and
 * unmuted autoplay is blocked). durationSec 0 = play to the end, then
 * advance; >0 = hold that long with the video looping underneath.
 *
 * `paused`: names are on screen, so the slide on screen keeps its place and
 * its remaining time (the slideshow timer stops, it does not restart).
 * `onSlide({ key, special, poster, copy })`: told on every slide change;
 * `special` is whether that slide holds check-ins, `poster` whether it is the
 * promo poster (full-bleed art the band notice steps aside for), `copy`
 * whether it is ordinary fitted copy (SlideCopy: words that refit around the
 * pickup strip), not a poster, video, picture or the flagship. A deck that could never move on to an
 * ordinary slide (one slide, or only held ones) never holds, so a child's
 * moment can never wait forever. `still` skips the studio's ambient loops
 * (weak hardware; see BackgroundIframe).
 */
export default function ManualSlideshow({ slides, slideshowDelaySec, clubTint = null, paused = false, onSlide, still = false }) {
  // A step counter that only ever goes UP, rather than an index that wraps:
  // the deck position is `step % length` and the LAP is `step / length`, and
  // the promo slot uses the lap to show a different promo each time round
  // (see src/lib/promos.js for why there is only one slot). Deriving both from
  // one number keeps `advance` a pure state updater — incrementing a second
  // piece of state from inside the updater would double-count under React's
  // strict-mode double invocation.
  const [step, setStep] = useState(0);

  // The deck can shrink mid-show (editor save); keep the position valid
  // without waiting for the next timer tick.
  const safe = slides.length ? step % slides.length : 0;
  const lap = slides.length ? Math.floor(step / slides.length) : 0;

  // A promo slot can have nothing to show on a lap (the snow-alerts slide's
  // cadence leaves empty laps, src/lib/promos.js): the step past it is skipped,
  // so the deck moves straight on to its next slide. Read through a ref so
  // `advance` stays one stable function for every timer that holds it.
  const deck = useRef(slides);
  useLayoutEffect(() => {
    deck.current = slides;
  }, [slides]);
  const advance = useCallback(() => {
    setStep((prev) => nextStep(prev, deck.current));
  }, []);

  const slide = slides[safe];
  // Which promo this lap is showing, resolved ONCE so the hold and the art
  // can never disagree about it.
  const promo = isPromoSlide(slide) ? promoForLap(slide, lap, slides.length) : null;
  // Landed on an empty lap of the slot without advancing into it (the first
  // step, or a deck that grew under the step): move on before it paints.
  const skipped = slides.length > 1 && isPromoSlide(slide) && promo == null;
  // A NUMBER, not the array: App re-renders on every event and can hand
  // down an equal-but-new deck; keying the timer on the array restarted the
  // hold each time, and the show stalled on one slide through a whole
  // check-in rush. Video slides with no explicit duration have no timer at
  // all — their <video> ended event drives the advance instead.
  //
  // The promo slot holds for THE POSTER IT IS SHOWING: each descriptor
  // carries its own hold (all four showreels run 15 seconds today, but the
  // number belongs to the poster, not the slot). slideDurationMs stays a
  // pure function of one slide; the
  // slideshow just hands it the promo rather than the slot when the promo
  // names its own hold.
  const held = promo?.durationSec != null ? promo : slide;

  // Which slide is up, as one key: the step (so the same slide coming round
  // again is a new showing) and its id (so an editor save that swaps what is
  // at this position is too).
  const slideKey = `${step}:${slide?.id ?? ''}`;
  const canHold = slides.length > 1 && slides.some((s) => !holdsCheckIns(s));
  // A promo may say it does NOT hold check-ins (`holdCheckIns: false`, the
  // Church events screen: up to a minute long, and names must never wait that
  // long; owner 2026-12-02): names play over it like an ordinary slide.
  const special = Boolean(slide) && canHold && holdsCheckIns(slide) && promo?.holdCheckIns !== false;
  const kind = kindOf(slide);
  // A promo that ENDS on the lobby itself (src/lib/promos.js `exit:
  // 'seamless'`, the Grand Prix video): the field behind it wears the theme it
  // ends in, and leaving it is an ordinary change, not the stinger
  // (lobbyMotion.js nextTransition). It brings the scene's ambient loops to
  // rest and its chrome home under it (`promoScene`), and ends its own
  // showing (`promoFinished`), the hold only a cap.
  const seamless = kind === 'promo' && promo?.exit === 'seamless';
  const zero = useContext(ZeroAnimationContext);
  // ...and one that also STARTS on it (`enter: 'seamless'`): with motion on,
  // coming in is an ordinary change too (the words lift away, the field turns
  // to its theme, the scene comes to rest), and it appears over the identical
  // picture, then takes the tab and waves over (`promoScene` `shown`). With no
  // motion it is the end card still: in under the stinger (a cut, then).
  const seamlessIn = seamless && promo?.enter === 'seamless' && !zero && !still;
  const theme = seamless && promo.theme ? promo.theme : resolveTheme(slide, safe);
  // The showing the drop of paint brings (joyful move 8), and whether the old
  // words still have the screen (`wet`): see paintChange below.
  const [paint, setPaint] = useState({ key: '', wet: false });
  const painted = paint.key === slideKey;
  const wet = painted && paint.wet;
  const transition = useSlideTransition(seamless
    ? { key: slideKey, special, kind, theme, exit: 'seamless', ...(seamlessIn ? { enter: 'seamless' } : null) }
    : { key: slideKey, special, kind, theme, ...(painted ? { paint: true } : null) });

  // Now and then the flagship carries on into the 3D intro video (src/lib/
  // flagship.js, FlagshipIntro.jsx): on the passes flagshipIntroLap picks, with
  // motion on, on a screen it fits. Decided once per showing (a resize
  // mid-showing changes nothing). The intro then owns the showing's end, the
  // way a video slide's `ended` does, and hands the scene's tab and waves
  // over to the video and back. The home page's welcome twin plays it every
  // pass (showcaseIntro), even with the flagship alone in its deck: its end
  // then starts the next showing, intro and all.
  const wantIntro = kind === 'flagship' && !zero && !still
    && (showcaseIntro() || (slides.length > 1 && flagshipIntroLap(lap)));
  const [introFor, setIntroFor] = useState({ key: '', on: false });
  let intro = introFor.on;
  if (introFor.key !== slideKey) {
    intro = wantIntro && introPlayable();
    setIntroFor({ key: slideKey, on: intro });
  }
  const [handOver, setHandOver] = useState({ key: '', away: false, rest: false });
  const handedOver = handOver.key === slideKey && handOver.away;
  // The seamless promo's word on the scene behind it, for its own showing.
  const [promoState, setPromoState] = useState({ key: '', rest: false, home: false, shown: false });
  const promoRest = seamless && promoState.key === slideKey && promoState.rest;
  const promoHome = seamless && promoState.key === slideKey && promoState.home;
  const promoShown = seamless && promoState.key === slideKey && promoState.shown;

  // The slide AFTER this one, as the deck will step to it (past an empty lap).
  // When it is a promo that comes in over the lobby itself (`enter:
  // 'seamless'`), the scene's ambient loops start coming to rest during this
  // slide's last AMBIENT_REST_MS (`preRest`, under its words: a slowing drift
  // is barely seen), so the promo finds the plate already at rest and appears
  // as soon as these words have gone, rather than ~3 s later. Only on a timed
  // showing that is not itself held (that one leaves under the stinger), never
  // while names are up (the loops are let go meanwhile, and taken again when
  // the slide's clock runs on), and only for that very next showing: an edited
  // deck, or a lap the promo is skipped on, lets them go
  // (CatalogScene: resumeFromRest).
  const nextAt = slides.length > 1 ? nextStep(step, slides) : step;
  const nextSlide = slides.length ? slides[nextAt % slides.length] : null;
  const nextPromo = isPromoSlide(nextSlide) ? promoForLap(nextSlide, Math.floor(nextAt / slides.length), slides.length) : null;
  const nextKey = `${nextAt}:${nextSlide?.id ?? ''}`;
  const nextEntersSeamless = !zero && !still && !special && slides.length > 1
    && nextPromo?.exit === 'seamless' && nextPromo?.enter === 'seamless';
  const [preRest, setPreRest] = useState({ from: '', to: '' });
  const preRestNow = nextEntersSeamless && !paused && preRest.from === slideKey && preRest.to === nextKey;
  // ...carried on into the promo's own showing (its `rest` takes over).
  const preRestCarried = seamlessIn && preRest.to === slideKey;
  const ambientRest = (handOver.key === slideKey && handOver.rest) || promoRest || preRestNow || preRestCarried;
  const fieldRest = promoRest || preRestNow || preRestCarried;
  // A seamless-in promo that did come in on an ordinary change (after a held
  // slide the stinger still brings it) never sends the chrome aside: it stays
  // home until the picture is fully over it, then steps away under it by
  // opacity (the same hand-over as the flagship intro's), and comes back at
  // `home`.
  const enteredSeamless = seamlessIn && !transition.wipe;
  const promoHandedOver = enteredSeamless && promoShown && !promoHome;

  // A seamless promo with motion on ends itself (its video's end); its own
  // hold plus SEAMLESS_GRACE_SEC is only the cap that keeps a late or stalled
  // video from holding the deck. With no motion it is a still: its plain hold.
  const capped = seamless && !zero && !still;
  const holdMs = slides.length <= 1 || !slide || intro
    ? null
    : isVideoSlide(slide) ? videoSlideTimerMs(slide)
      : capped ? slideDurationMs(held, slideshowDelaySec) + SEAMLESS_GRACE_SEC * 1000
        : slideDurationMs(held, slideshowDelaySec) + (painted ? PAINT_EXTRA_MS : 0);

  // The drop of paint (joyful move 8, src/lib/paint.js; docs/rules/joy.md): once
  // in each trip through the deck, the first change after its first three slides
  // that goes from words to words of another colour, when the director lets it.
  // The next slide is put on the page finished, and the paint runs over the old
  // one; the words the room was reading stay up until it has covered them.
  const root = useRef(/** @type {HTMLDivElement | null} */ (null));
  const paintedLap = useRef(-1);
  const nextTheme = resolveTheme(nextSlide, slides.length ? nextAt % slides.length : 0);
  const canPaint = !zero && !still && slides.length > 1 && safe >= PAINT_AFTER - 1 && Boolean(nextSlide)
    && paintsBetween({ kind, special, theme }, { kind: kindOf(nextSlide), special: canHold && holdsCheckIns(nextSlide), theme: nextTheme })
    && slideDurationMs(nextSlide, slideshowDelaySec) >= PAINT_MS;
  const paintChange = useRef(() => false);
  useLayoutEffect(() => {
    paintChange.current = () => {
      if (!canPaint || paintedLap.current === lap) return false;
      // Whatever goes wrong before the next slide is up, the deck still moves on.
      let moved = false;
      paintDrop.offer({ begin, covered: () => setPaint((was) => (was.key === nextKey && was.wet ? { ...was, wet: false } : was)) });
      return moved;
      function begin(piece) {
        const scene = /** @type {HTMLElement | null} */ (root.current?.querySelector('.catalog-scene') ?? null);
        const stage = scene?.querySelector('.manual-slide-copy');
        const before = [...(stage?.querySelectorAll('.lobby-copy') ?? [])];
        const old = before.length ? wordsOf(stage, before[before.length - 1]) : null;
        paintedLap.current = lap;
        flushSync(() => {
          setPaint({ key: nextKey, wet: true });
          setStep(nextAt);
        });
        moved = true;
        const copy = [...(stage?.querySelectorAll('.lobby-copy') ?? [])].find((el) => !before.includes(el));
        if (!scene || !copy) return null;
        // The old words themselves are leaving: only their copy is seen from here on.
        for (const el of before) piece.keep(el.animate([{ opacity: 0 }, { opacity: 0 }], { duration: PAINT_MS, fill: 'both' }));
        return spill(scene, { color: LOBBY_THEMES[lobbyTheme(nextTheme)].field, copy: /** @type {HTMLElement} */ (copy), old, piece });
      }
    };
  });
  // Another slide, or no slideshow: the paint is not for that.
  useEffect(() => (painted ? paintDrop.over : undefined), [painted]);

  // The hold timer, pausable: time already spent on this slide survives a
  // pause, so names on screen stop the clock instead of resetting it.
  // Timed on the monotonic clock: a wall-clock step (NTP) must not bend the hold.
  const timing = useRef({ key: '', spent: 0, startedAt: 0 });
  useEffect(() => {
    const t = timing.current;
    if (t.key !== slideKey) {
      t.key = slideKey;
      t.spent = 0;
    }
    if (holdMs == null || paused) return undefined;
    t.startedAt = performance.now();
    const timer = setTimeout(() => { if (!paintChange.current()) advance(); }, Math.max(0, holdMs - t.spent));
    return () => {
      clearTimeout(timer);
      t.spent += performance.now() - t.startedAt;
    };
  }, [holdMs, slideKey, paused, advance]);

  // The early rest before a seamless-in promo (`preRest` above): armed on the
  // same pausable clock, AMBIENT_REST_MS before this slide's hold ends.
  useEffect(() => {
    if (!nextEntersSeamless || holdMs == null || paused) return undefined;
    const t = timing.current;
    const spent = t.key === slideKey ? t.spent + (performance.now() - t.startedAt) : 0;
    const timer = setTimeout(
      () => setPreRest({ from: slideKey, to: nextKey }),
      Math.max(0, holdMs - AMBIENT_REST_MS - spent),
    );
    return () => clearTimeout(timer);
  }, [nextEntersSeamless, holdMs, paused, slideKey, nextKey]);

  // A video that ends while names are up waits for them before advancing.
  const pending = useRef(false);
  const pausedNow = useRef(paused);
  useEffect(() => {
    pausedNow.current = paused;
    if (!paused && pending.current) {
      pending.current = false;
      advance();
    }
  }, [paused, advance]);
  const finishVideo = useCallback(() => {
    if (pausedNow.current) pending.current = true;
    else advance();
  }, [advance]);

  // The intro's two callbacks belong to ITS showing: an intro still fading
  // out after the deck moved on (AnimatePresence keeps it a moment) must not
  // advance the deck again or touch the next slide's chrome.
  const keyNow = useRef(slideKey);
  useLayoutEffect(() => {
    keyNow.current = slideKey;
  }, [slideKey]);
  const introHandOver = (/** @type {{ away: boolean, rest: boolean }} */ state) => {
    if (keyNow.current === slideKey) setHandOver({ key: slideKey, ...state });
  };
  const introFinished = () => {
    if (keyNow.current === slideKey) finishVideo();
  };
  // The seamless promo's two callbacks, guarded the same way.
  const promoScene = (/** @type {{ rest: boolean, home: boolean, shown?: boolean }} */ state) => {
    if (keyNow.current === slideKey) {
      setPromoState({ key: slideKey, rest: state.rest, home: state.home, shown: state.shown !== false });
    }
  };
  const promoFinished = () => {
    if (keyNow.current === slideKey) finishVideo();
  };

  // Told before the frame is painted (a layout effect, not a passive one): App
  // turns what stands over the lobby (the first-run card) off the moment a
  // held slide mounts. Passive, the report landed a frame or more after the
  // slide, and under zero animation (?lowPower=1, where a poster is on screen
  // at once, and a weak Pi is slow to run the effect) the card was drawn over
  // the new poster's date chip for that long.
  useLayoutEffect(() => {
    if (skipped) {
      advance();
      return;
    }
    // Under the paint the slide before still has the screen: the new one, and
    // the corner's next chip with it, comes once it is covered.
    if (wet) return;
    onSlide?.({ key: slideKey, special, poster: kind === 'promo', copy: kind === 'copy' });
  }, [onSlide, slideKey, special, kind, skipped, wet, advance]);
  // Leaving the slideshow (the background switched away) must never leave
  // the lobby holding check-ins.
  useEffect(() => () => onSlide?.({ key: 'none', special: false, poster: false, copy: false }), [onSlide]);

  if (!slides.length || !slide || skipped) return null;
  // How the last slide goes: under the stinger, under the paint, or by itself.
  const leaving = transition.via === 'paint' ? 'paint' : transition.wipe;

  return (
    <div className="manual-slideshow" ref={root}>
      <CatalogScene
        theme={transition.theme}
        wipe={leaving}
        // The flagship keeps the scene's own chrome (the orange tab and house
        // waves every other slide has); only a video or a poster covers it,
        // until a seamless promo, ending on the lobby, brings it home over
        // itself, fading in over the identical picture.
        chromeAway={(kind === 'video' || kind === 'promo') && !promoHome && !enteredSeamless}
        // ...but its small logo steps aside while the flagship's big one is
        // up: the same mark twice on one screen reads as a doubling.
        logoAway={kind === 'flagship'}
        chromeHandedOver={handedOver || promoHandedOver}
        // A poster with its own corner tab: the lobby's steps aside for it.
        tabAway={kind === 'promo' && promoHasOwnTab(promo)}
        ambientRest={ambientRest}
        fieldRest={fieldRest}
        chromeVia={promoHome ? 'reveal' : transition.via}
        swell={transition.swells}
        clubTint={clubTint}
        still={still}
      >
        {/* The copy slot: the step-back target while a name is up. Keyed by
            slide id, the incoming copy mounts beside the outgoing one and
            waits for it to lift clear (mode "sync" with timed holds rather
            than "wait", so the hand-off's beats are one clock and a slide
            coming straight back revives instead of doubling). */}
        <div className="lobby-stage manual-slide-copy">
          <Presence zero={zero} custom={leaving}>
            {kind === 'copy' && (
              <SlideCopy
                key={slide.id}
                className="manual-slide"
                slide
                frame={slideFrame(slide)}
                theme={theme}
                via={transition.via}
                sizeClass={resolveSizeClass(slide)}
              />
            )}
          </Presence>
        </div>
        <Presence zero={zero} custom={transition.wipe}>
          {kind === 'video' && (
            <Media key={slide.id} wipe={transition.wipe}>
              <VideoSlide
                slide={slide}
                // A lone video loops forever (nothing to advance to);
                // a timed video loops so it never freezes mid-hold.
                loop={slides.length <= 1 || slide.durationSec > 0}
                onFinished={slides.length > 1 ? finishVideo : undefined}
              />
            </Media>
          )}
          {/* One slot, one promo per lap. The key stays `slide.id`, so the
              slot remounts on every visit and each promo's entrance
              animation plays from the top. */}
          {kind === 'promo' && (
            <Media key={slide.id} wipe={transition.wipe}>
              <PromoSlide
                promo={promo}
                still={still}
                lead={transition.wipe ? SWAP_AT : 0}
                enter={enteredSeamless}
                theme={theme}
                onScene={seamless ? promoScene : undefined}
                onFinished={seamless && slides.length > 1 ? promoFinished : undefined}
              />
            </Media>
          )}
          {/* The permanent welcome slide: a full-bleed title sequence that
              check-ins play over (it never holds them). Remounts on every
              visit so its entrance plays from the top. */}
          {kind === 'flagship' && (
            <Media key={`${slide.id}:${step}`} wipe={transition.wipe}>
              <FlagshipSlide
                intro={intro}
                wait={transition.via === 'handoff' ? HANDOFF.flagship : 0}
                paused={paused}
                onHandOver={intro ? introHandOver : undefined}
                onFinished={intro ? introFinished : undefined}
              />
            </Media>
          )}
        </Presence>
      </CatalogScene>
      {transition.wipes > 0 && <Stinger key={transition.wipes} />}
    </div>
  );
}

/** @returns {import('../lib/lobbyMotion.js').SlideKind} */
function kindOf(slide) {
  if (!slide) return null;
  return isVideoSlide(slide) ? 'video' : isPromoSlide(slide) ? 'promo' : isFlagshipSlide(slide) ? 'flagship' : 'copy';
}

/** A copy of the words on the screen, for under the paint: their box and themselves, out of a screen reader's way. */
function wordsOf(stage, copy) {
  const box = stage.cloneNode(false);
  box.setAttribute('aria-hidden', 'true');
  box.append(copy.cloneNode(true));
  return box;
}

const playMuted = (el) => { el?.play?.()?.catch?.(() => {}); };

/**
 * Can this screen play the flagship's 3D intro? Its shape (introFits), and
 * the OS's reduced motion (a 3D fly-through is all motion) says no.
 */
function introPlayable() {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return false;
  // A phone or tablet shows the 16:9 frame centred (app.css, pointer: coarse):
  // the intro plays in that frame, scaled down to the phone's width.
  const touch = window.matchMedia?.('(pointer: coarse)')?.matches
    && !document.documentElement.classList.contains('embedded');
  // A phone's browser (html.tv-frame, src/lib/tvFrame.js) shows the TV's own
  // 1920x1080 picture scaled down: the intro plays as on that TV.
  if (touch && document.documentElement.classList.contains('tv-frame')) return introFits(1920, 1080, true);
  if (touch) {
    const width = Math.min(window.innerWidth, window.innerHeight * 16 / 9);
    return introFits(width, (width * 9) / 16, true);
  }
  return introFits(window.innerWidth, window.innerHeight);
}

function VideoSlide({ slide, loop, onFinished }) {
  const [src, setSrc] = useState(null);
  const [failed, setFailed] = useState(false);

  // Pull the blob out of IndexedDB and hand the <video> an object URL.
  // Created once per mount, revoked on cleanup — AnimatePresence keeps
  // the exiting slide mounted until its fade ends, so the URL stays
  // valid for the whole crossfade.
  useEffect(() => {
    let cancelled = false;
    let url = null;
    getVideo(slide.videoId).then((blob) => {
      if (cancelled) return;
      if (!blob) {
        setFailed(true);
        return;
      }
      url = URL.createObjectURL(blob);
      setSrc(url);
    });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [slide.videoId]);

  // Never wedge the rotation on a broken video — skip ahead shortly.
  useEffect(() => {
    if (!failed || !onFinished) return undefined;
    const timer = setTimeout(onFinished, MISSING_VIDEO_SKIP_MS);
    return () => clearTimeout(timer);
  }, [failed, onFinished]);

  return (
    <div className="manual-slide-video-wrap">
      {src && !failed ? (
        <video
          className="manual-slide-video"
          src={src}
          muted
          autoPlay
          playsInline
          loop={loop}
          onEnded={onFinished}
          onError={() => setFailed(true)}
          // Autoplay is allowed because the video is muted, but a
          // rejected play() promise must never surface as an error.
          // The callback is stable: a fresh one each render makes React call
          // it again, and play() on an ended video restarts it.
          ref={playMuted}
        />
      ) : (
        <span className="manual-slide-video-missing">
          {failed ? 'Video not available on this device' : ''}
        </span>
      )}
    </div>
  );
}

/**
 * The step after `prev`, past any lap on which a promo slot has nothing to
 * show. Gives up after one full turn of every slot's cycle, so a deck that is
 * nothing but empty laps (which buildPromoSlot never makes) still advances.
 *
 * @param {number} prev
 * @param {Array<any>} slides
 */
export function nextStep(prev, slides) {
  const n = slides.length;
  if (n <= 1) return prev + 1;
  const longest = Math.max(1, ...slides.map((s) => (isPromoSlide(s) ? s.promos?.length || 1 : 1)));
  for (let step = prev + 1; step <= prev + n * longest; step += 1) {
    const s = slides[step % n];
    if (!isPromoSlide(s) || promoForLap(s, Math.floor(step / n), n) != null) return step;
  }
  return prev + 1;
}
