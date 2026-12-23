import { backwardsText } from '../../../../shared/backwards.js';
import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ScreenFrame } from '../components/small.jsx';
import { WeatherScene } from '../components/WeatherScene.jsx';
import { ParticleField } from '../components/ParticleField.jsx';
import { SparkleDoodles } from '../components/SparkleDoodles.jsx';
import { BigTimer } from '../components/BigTimer.jsx';
import { EventChips } from '../components/EventChips.jsx';
import { Kicker } from '../components/Kicker.jsx';
import { StepChip } from '../components/StepChip.jsx';
import { HOUSE } from '../lib/kit.js';
import { fitChipU } from '../lib/chip.js';
import { useFontsReady } from '../hooks/useFontsReady.js';
import { useLowPower } from '../hooks/useLowPower.js';
import { cutPaper, wallAround } from '../lib/bigPaper.js';
import { FILM, preloadFilm } from '../lib/grandWelcomeFilm.js';
import { welcomeStyle } from '../../../../shared/grandWelcomeWeek.js';
import { farMeetingDay, secondsUntil } from '../lib/schedule.js';
import { playStinger } from '../lib/stingers.js';
import { useEffectiveSchedule, useKeydown } from '../hooks/index.js';
import { useWeatherReading } from '../hooks/useWeather.js';
import { useCalendarEvents } from '../hooks/useCalendarEvents.js';
import { usePortrait, useTouch } from '../lib/touch.js';
import { DUR, EASE } from '../lib/motion-tokens.js';

// The five remaining-time marks that sound the optional chime. There is
// deliberately NO on-screen badge any more — the operator asked for the
// popup that read "5 MINUTES!" to be gone from the projector (2026-09).
// The chime is a SEPARATE opt-in feature (off by default, armed from
// QuickNav, which advertises it as "Chimes at 1hr/30/10/5/1min"), so
// these times and the 1-vs-0.5 intensity split must stay exactly as they
// were: removing the visual must not change whether or when audio fires.
const STINGER_TIMES = [3600, 1800, 600, 300, 60];

/**
 * The countdown's last seconds (owner 2026-11-01, video/grand-welcome/
 * BRIEF.md): everything but the clock steps away (the kicker, the meeting
 * line, the theme, the week's event lines, the weather and sparkles, and the
 * church's corner logo through `onBareChange`), leaving only the figures on
 * black, so the grand welcome film can start from "0:00" alone on black. The
 * same ten seconds the other screens turn over to copy this one
 * (src/lib/ceremonyMirror.js MIRROR_EARLY_MS). Opacity only: the clock never
 * moves. A countdown held at 0:00 (the remote's Back) stays stepped away.
 */
export const FINAL_SEC = 10;
/** The big paper is cut this long before the start (lib/bigPaper.js). */
export const PAPER_SOON_SEC = 90;
/** Backwards Night: the last seconds the wall shouts "!OG" instead of the clock. */
export const GO_SEC = 3;

/**
 * The week-long countdown to Wednesday 6:00 PM, flattened to type on the
 * bare black wall (the approved mockup): a Londrina kicker, Paytone One figures
 * with Awana-orange colons, and under them only what the week needs (the
 * next meeting's day while it is still a day or more out, the church's
 * theme for it as a stepped chip, special nights as plain lines). The
 * church's logo rides above every view (App.jsx). Time flows in via the
 * single app clock — this view owns no timers of its own.
 * `onSkip` is the operator skip (Space / click) — jumps to the opening
 * ceremony. `theme` is the church-authored meeting theme from a fresh
 * `schedule` broadcast (hooks/useRealtime.js, lib/scheduleAdvisory.js
 * `advisoryTitle`) — purely informational, shown only while present.
 */
export const CountdownView = ({ now, target, theme, onSkip, onBareChange, backwards = false }) => {
  const seconds = secondsUntil(target, now);
  // Backwards Night (owner 2026-11-23: "counts up to the start"): the clock
  // climbs from 0:00 to the wait it first saw (rounded up to a whole minute),
  // reaching it at the start, and the last GO_SEC shout "!OG"; the start time
  // stays readable under it, and the words above are spelled backwards.
  const [upTo] = useState(() => Math.max(60, Math.ceil(seconds / 60) * 60));
  const climbed = Math.max(0, Math.min(upTo, upTo - seconds));
  const go = backwards && seconds <= GO_SEC;
  const weather = useWeatherReading();
  const events = useCalendarEvents();
  // Past the week ahead (a break) the next meeting's line says the date as well.
  const farDay = farMeetingDay(target, now, useEffectiveSchedule());
  const still = useLowPower();

  // The last seconds: all but the clock steps away (FINAL_SEC). Not undone
  // on leaving: the view after it says for itself whether the wall is bare
  // (the grand welcome is; App.jsx brings the logo back for game time), so
  // the corner logo never flashes up between the clock and the film.
  const final = seconds <= FINAL_SEC;
  useEffect(() => {
    onBareChange?.(final);
  }, [final, onBareChange]);
  // On a film week (shared/grandWelcomeWeek.js) the grand welcome film comes
  // next: fetch it into memory in the last two minutes, so 6:00 is not a
  // download (lib/grandWelcomeFilm.js). Not in low power: the film is skipped
  // there, so the 21 MB would be fetched for nothing.
  const soon = !still && seconds <= FILM.preloadSec && welcomeStyle(target) === 'film';
  useEffect(() => {
    if (soon) preloadFilm();
  }, [soon]);
  // Any other week the big paper of the 2D welcome is cut here instead, once: a
  // tenth of a second's work on a slow computer, which 6:00 has no time for.
  const paperSoon = !still && seconds <= PAPER_SOON_SEC && welcomeStyle(target) === 'classic';
  const frame = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => {
    if (!paperSoon) return undefined;
    const cut = setTimeout(() => {
      const wall = wallAround(frame.current);
      if (wall) cutPaper({ ...wall, up: backwards });
    }, 0);
    return () => clearTimeout(cut);
  }, [paperSoon, backwards]);
  const away = {
    initial: false,
    animate: { opacity: final ? 0 : 1, transition: { duration: still ? 0 : DUR.settle, ease: EASE.exit } },
  };

  const soundedStingers = useRef(new Set());

  useEffect(() => {
    if (STINGER_TIMES.includes(seconds) && !soundedStingers.current.has(seconds)) {
      soundedStingers.current.add(seconds);
      // Optional synthesized chime (QuickNav toggle, off by default);
      // the final minute gets the big three-note version.
      playStinger(seconds <= 60 ? 1 : 0.5);
    }
  }, [seconds]);

  useKeydown((e) => {
    if (['Space', 'ArrowRight', 'PageDown'].includes(e.code)) {
      e.preventDefault();
      onSkip();
    }
  });

  // On a phone or tablet the clock is the biggest thing under a finger, and a
  // skip is a fifteen-minute override of the evening: the first tap only asks
  // (a toast, like the slideshow's Exit), a second within 3 s skips. On the
  // PC one click on it skips, as it always has.
  const touch = useTouch();
  const [skipArmed, setSkipArmed] = useState(false);
  useEffect(() => {
    if (!skipArmed) return undefined;
    const timer = setTimeout(() => setSkipArmed(false), 3000);
    return () => clearTimeout(timer);
  }, [skipArmed]);
  const tapSkip = () => {
    if (skipArmed) onSkip();
    else setSkipArmed(true);
  };

  const isShaking = seconds > 0 && seconds <= 10;

  const targetTimeStr = target.toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });

  const nextLine = `Next meeting · Wednesday${farDay ? `, ${farDay}` : ''} · ${targetTimeStr}`;

  return (
    <ScreenFrame
      shake={isShaking}
      layers={
        <motion.div className="absolute inset-0 pointer-events-none" data-countdown-away {...away}>
          <WeatherScene reading={weather} />
          <ParticleField />
          <SparkleDoodles seed={3} count={14} />
        </motion.div>
      }
    >
      <div ref={frame} className="pj-frame pj-countdown" data-countdown-final={final ? '1' : '0'}>
        {/* The wrappers centre their lines as .pj-countdown does: nothing moves. */}
        <motion.div className="flex flex-col items-center" data-countdown-away {...away}>
          <Kicker color="#FFFFFF" size="var(--pj-countdown-kicker, calc(3.2 * var(--u)))" style={{ letterSpacing: '0.12em', marginRight: '-0.12em' }}>
            {backwards ? backwardsText('Awana begins in') : 'Awana begins in'}
          </Kicker>
        </motion.div>

        <div style={{ marginTop: 'var(--pj-countdown-gap, calc(0.6 * var(--u)))' }}>
          {go ? (
            <p className="pj-timer" data-countdown-go style={{ fontSize: 'var(--text-timer)', color: HOUSE.orange, margin: 0 }}>!OG</p>
          ) : (
            <BigTimer seconds={backwards ? climbed : seconds} accent={HOUSE.orange} urgencyEnabled={!backwards} onClick={touch ? tapSkip : onSkip} touch={touch} />
          )}
        </div>
        {backwards && (
          <p className="pj-body" data-countdown-starts style={{ fontSize: 'var(--pj-countdown-next, calc(2.4 * var(--u)))', color: '#FFFFFF', fontWeight: 600, margin: 'calc(0.8 * var(--u)) 0 0' }}>
            Starts {targetTimeStr}
          </p>
        )}

        <motion.div className="flex flex-col items-center" data-countdown-away {...away}>
          {seconds >= 24 * 3600 && (
            <p className="pj-body" style={{ fontSize: 'var(--pj-countdown-next, calc(2.4 * var(--u)))', color: 'rgb(255 255 255 / 0.72)', fontWeight: 500 }}>
              {backwards ? backwardsText(nextLine) : nextLine}
            </p>
          )}

          {theme && (
            <div style={{ marginTop: 'calc(1.6 * var(--u))' }}>
              <ThemeChip theme={theme} />
            </div>
          )}

          <EventChips events={events} thisWeekShown={!!theme} now={now} />
        </motion.div>
      </div>

      {/* Touch: the skip's question. data-pj-bottom-overlay: it stands on the
          bottom band, so the first-run setup note gives way while it is up. */}
      <AnimatePresence>
        {touch && skipArmed && (
          <motion.div
            className="absolute left-1/2 z-50"
            data-pj-bottom-overlay
            data-skip-toast
            style={{ bottom: 'var(--pj-toast-bottom, calc(3 * var(--u)))', x: '-50%' }}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0, transition: { duration: DUR.pop, ease: EASE.pop } }}
            exit={{ opacity: 0, y: 12, transition: { duration: DUR.exit, ease: EASE.exit } }}
          >
            <StepChip label="Start the opening" value="Tap the clock again" size="var(--pj-toast-size, calc(2.2 * var(--u)))" plate={HOUSE.hot} />
          </motion.div>
        )}
      </AnimatePresence>
    </ScreenFrame>
  );
};

/**
 * The THIS WEEK chip's fit: its mockup size, shrinking only as far as a long
 * theme needs to stay inside `widthU` of the wall. The theme is the church's
 * own calendar title, up to 60 characters on the wire (TITLE_MAX in
 * src/lib/eventSanitizers.js), and a chip's plate grows with its value.
 */
export const THEME_CHIP = { label: 'This week', maxU: 2.6, widthU: 90 };
/** Upright on a phone or tablet (lib/touch.js): the same width, a bigger chip. */
export const THEME_CHIP_PORTRAIT = { ...THEME_CHIP, maxU: 4.6 };

const ThemeChip = ({ theme }) => {
  // The fit measures the theme: measure again once the faces land.
  useFontsReady();
  const fit = usePortrait() ? THEME_CHIP_PORTRAIT : THEME_CHIP;
  const sizeU = Math.floor(fitChipU(fit.label, theme, fit) * 1000) / 1000;
  return (
    <StepChip label={fit.label} value={theme} size={`calc(${sizeU} * var(--u))`} plate={HOUSE.blueDeep} />
  );
};
