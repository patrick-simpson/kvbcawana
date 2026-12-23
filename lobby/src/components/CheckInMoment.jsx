import { useContext, useEffect, useRef, useState } from 'react';
import { AnimatePresence, useIsPresent } from 'framer-motion';
import { M } from '../lib/motion.jsx';
import { getClubPalette } from '../lib/clubs.js';
import { fireBirthday, fireBook, fireCoins, fireFirstTimer, fireStandard } from '../lib/confetti.js';
import { playBirthdayChime, playChime, playCoinClink, playFirstTimerChime } from '../lib/audio.js';
import { nameAccent } from '../lib/nameAccent.js';
import { DUR, EASE, inkEm, measureEm, shoutBaseline } from '../lib/brand.js';
import { holdThenLand, LETTER_FROM, letterEnter } from '../lib/lobbyMotion.js';
import { squishLand, withSquish } from '../lib/squish.js';
import {
  badgeScale, bookLineSize, bookWords, streakWords, FRONT_WAVE_DELAY, KICKER_TRACKING, KICKER_U, kickerFor, momentFor, NAME_ROOM_U, nameBox, nameRoomU, nameSizeU,
  nameUnderKicker, PER_LETTER_MAX, SHARES_SHOWER_AT, sharesWords, stickerFor, sublineFor, tossAt, WAVE_EXIT,
} from '../lib/checkInMoment.js';
import { nameMoment } from '../lib/lobbyJoy.js';
import { throwName } from '../lib/nameToss.js';
import { DEFAULT_HOLD_MS } from '../lib/constants.js';
import { hostClearancePx, isEmbedded } from '../lib/embed.js';
import { lobbyUnitPx } from '../hooks/useTallerThan.js';
import { celebrationProfile, useCelebration } from '../hooks/useCelebration.js';
import { useFontsReady } from '../hooks/useFontsReady.js';
import { BackwardsContext, useBw } from '../hooks/useBackwards.js';
import Wave from './brand/Wave.jsx';
import Sticker from './brand/Sticker.jsx';
import DoodleCluster from './brand/DoodleCluster.jsx';
import churchLogo from '../../../shared/brand/logos/kvbc-awana-two-line-white.svg';

/**
 * The check-in moment: the catalog's club opener page (p.63), played live.
 * The child's club wave rises from the bottom and carries their name, the
 * club's official mark rides the low side, three doodles land last, and a
 * hot sticker marks a birthday or a first-timer. The colour is always the
 * child's club; what changes between kinds of arrival is only the words
 * (src/lib/checkInMoment.js) and the sticker.
 *
 * One component per RUN (useCheckInQueue): the Overlay keys it on `run`, so
 * during a rush it stays mounted and each next child FLIPS in, scoreboard
 * style. The old name's letters leave upward, a new club's wave sweeps in
 * from the right over the old one, the mark crosses over, and the new name
 * lands. Each child still holds the stage for their full time; the queue
 * decides that, never this component.
 *
 * Choreography, on the brand's 100 ms beat (shared/brand/tokens.json):
 *   entrance  back wave 0 / front wave +70 ms (wipe 640), mark 300,
 *             kicker 400, name 500 + 40 ms a letter (settle 520),
 *             line 800, sticker 900 (pop), doodles 1000 + a beat each
 *   flip      old letters out (exit 220), new club's wave sweeps (560),
 *             new letters from 260 ms, or 560 ms after a club change
 *   leaving   everything lifts out (exit 280), waves drop at 120 / 190 ms
 *
 * Between the two, once the name has stood long enough to read, the wave
 * tosses it up and catches it (owner 2026-12-23, joyful move 1: tossPlan in
 * checkInMoment.js, played by nameToss.js on elements of its own, the
 * .checkin__toss, __heave and __ride ones below; the club's mark stands still
 * all through it). It begins 2200 ms after the
 * run's first child came on, 3000 after a flip, all evening (after six too,
 * when there is no confetti), only when the child's own time has room for it; about 1.9 s later everything
 * stands as it did. Nobody's moment is ever made longer for it.
 *
 * The soft squish (src/lib/squish.js): each letter squashes onto its baseline
 * as it lands, the squash rippling across the name at the letter stagger, the
 * kicker whispers one, and the sticker squashes at its pop's peak. Each is a
 * keyframe list fixed when that child's copy first appears; the layout cells,
 * the mark and the measured sticker slot never squish.
 *
 * Layers that persist for the whole run are wrappers whose own `exit` plays
 * when the run ends; everything that changes per child sits inside a small
 * AnimatePresence keyed on what it shows, so it crosses over on a flip.
 * Every element is M.*, and every entrance's last keyframe is its resting
 * state, so under ?lowPower=1 the whole thing appears finished at once.
 */

// Sizes and offsets are in u: 1u = 1% of a 16:9 stage's width
// (`--u: min(1vw, 1.7778vh)` on .checkin).
const u = (n) => `calc(${n} * var(--u))`;

const ENTRANCE = { mark: 0.3, kicker: 0.4, name: 0.5, letter: 0.04, nameDur: DUR.settle, line: 0.8, sticker: 0.9, doodles: 1.0 };
const FLIP = { mark: 0.3, kicker: 0.26, name: 0.26, letter: 0.028, nameDur: 0.36, line: 0.4, sticker: 0.46 };
// After a club change the new name waits for the sweep to land.
const SWEPT = 0.3;

const LEAVE = { duration: DUR.exit, ease: EASE.exit };

/**
 * The name column's room in u. Inside the Journey kiosk's frame, the host's
 * buttons float over the bottom-right corner, right where a long name ends,
 * so the column stops short of them (src/lib/embed.js; app.css moves
 * .checkin__copy's right edge to match). Read from the viewport at render:
 * each child's name is sized as it lands. Standalone it is NAME_ROOM_U.
 */
function nameRoom() {
  if (!isEmbedded()) return NAME_ROOM_U;
  const px = lobbyUnitPx();
  if (!(px > 0)) return NAME_ROOM_U;
  return nameRoomU(window.innerWidth / px, hostClearancePx(window.innerWidth) / px);
}

const DOODLES = [
  { kind: 'sparkle', x: u(74), y: u(10.6), size: u(2.6) },
  { kind: 'dot', x: u(78.6), y: u(9.4), size: u(1.1) },
  { kind: 'sparkleX', x: u(77.4), y: u(14.2), size: u(1.7), rotate: 12 },
];

function useFlipTracking(event, clubKey) {
  // Whether THIS child brought a different club than the one before them in
  // the run, captured once per child (derived state, not a ref, so a later
  // re-render for a font load cannot re-time an entrance already playing).
  const [seen, setSeen] = useState({ id: event.id, club: clubKey, changed: false });
  if (seen.id !== event.id) {
    const next = { id: event.id, club: clubKey, changed: seen.club !== clubKey };
    setSeen(next);
    return next.changed;
  }
  return seen.changed;
}

/**
 * A per-child copy's class, plus `is-leaving` from the moment its exit
 * starts: the leaving copy steps out of the flow at once (app.css), so only
 * the incoming child sizes its cell and nothing above it jumps twice.
 */
function useLeaving(base) {
  return useIsPresent() ? base : `${base} is-leaving`;
}

// The club colours ride on each per-child copy as well as the root, so a
// leaving name and kicker keep the colours they arrived in while the next
// club's wave sweeps in over them.
const clubInk = (club) => ({ '--club-deep': club.deep, '--club-tint': club.accent });

function Kicker({ text, delay, club }) {
  // Fixed at mount. The kicker is keyed on its words, so it stays mounted
  // through a flip whose next child reads the same (WELCOME, WELCOME) while
  // `delay` moves from the entrance's timing to the flip's; as keyframes, a
  // new `delay` would be a new target, and the kicker would land again.
  const [enter] = useState(() => withSquish(
    holdThenLand(delay, 0.32, { opacity: 0, y: '0.5em' }, { opacity: 1, y: '0em' }, EASE.settle),
    squishLand(delay, 'kicker', 0.32, 'settle'),
  ));
  return (
    <M.div
      className={useLeaving('checkin__kicker')}
      style={clubInk(club)}
      initial={enter.initial}
      animate={enter.animate}
      exit={{ opacity: 0, transition: { duration: 0.18, ease: EASE.exit } }}
      transition={enter.transition}
    >
      <span className="checkin__toss">{text}</span>
    </M.div>
  );
}

function Line({ text, delay, book = null }) {
  // The finished book's line (owner 2026-12-02) is the kit's shout type, sized by
  // measurement to hold the words on one line in the name's column (bookLineSize).
  return (
    <M.p
      className={useLeaving(book ? 'checkin__line checkin__line--book' : 'checkin__line')}
      style={book ? { fontSize: u(book.size), whiteSpace: book.wraps ? 'normal' : 'nowrap' } : undefined}
      initial={{ opacity: 0, y: '0.4em' }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, transition: { duration: 0.18, ease: EASE.exit } }}
      transition={{ duration: 0.36, delay, ease: EASE.settle }}
    >
      {text}
    </M.p>
  );
}

/**
 * The birthday / first-timer sticker, slapped on at its beat: it pops on the
 * kit's curve and squashes at the pop's peak, the loudest squish on the
 * lobby. Fixed at mount (keyed on the child). The squish rides the Sticker
 * itself, never `.checkin__sticker-slot`, which stickerOrigin() measures with
 * getBoundingClientRect (transforms included) just as the sticker lands.
 */
function MomentSticker({ moment, at, children }) {
  const [enter] = useState(() => withSquish(
    holdThenLand(at, DUR.pop, { opacity: 0, scale: 0.2, rotate: -40 }, { opacity: 1, scale: 1, rotate: 0 }, EASE.pop),
    squishLand(at, 'sticker', DUR.pop, 'pop'),
  ));
  return (
    <Sticker
      className={`checkin__sticker checkin__sticker--${moment}`}
      kind="starburst"
      tilt={-8}
      initial={enter.initial}
      animate={enter.animate}
      exit={{ opacity: 0, scale: 0.6, transition: { duration: 0.2, ease: EASE.exit } }}
      transition={enter.transition}
    >
      {children}
    </Sticker>
  );
}

/**
 * The trophy on a finished book's sticker (owner 2026-12-02): flat, the kit's
 * colours (a sun-gold cup on the hot starburst), drawn in this file because it
 * is used nowhere else.
 */
function TrophyMark() {
  return (
    <svg className="checkin__trophy" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <g fill="none" stroke="var(--brand-sun, #FCB614)" strokeWidth="5" strokeLinecap="round">
        <path d="M17 14H8v5c0 6 4 10 10 11" />
        <path d="M47 14h9v5c0 6-4 10-10 11" />
      </g>
      <g fill="var(--brand-sun, #FCB614)">
        <path d="M16 6h32v16a16 16 0 0 1-32 0z" />
        <rect x="28" y="36" width="8" height="12" />
        <rect x="18" y="48" width="28" height="8" rx="2" />
      </g>
    </svg>
  );
}

/**
 * "+N SHARES!" (owner 2026-11-21): the shares a child earned since last club
 * night, tonight's attendance share included. A flat sun-gold plate with an
 * ink hard offset, beside the kicker over the name, popped on just after the
 * kicker's beat; its last keyframe
 * is the plate at rest (the M rule). Fixed at mount, keyed on the child.
 */
function SharesBadge({ text, at }) {
  const [enter] = useState(() => withSquish(
    holdThenLand(at, DUR.pop, { opacity: 0, scale: 0.3, rotate: 8 }, { opacity: 1, scale: 1, rotate: -3 }, EASE.pop),
    squishLand(at, 'sticker', DUR.pop, 'pop'),
  ));
  return (
    <M.div
      className="checkin__shares"
      initial={enter.initial}
      animate={enter.animate}
      exit={{ opacity: 0, scale: 0.6, transition: { duration: 0.2, ease: EASE.exit } }}
      transition={enter.transition}
    >
      {text}
    </M.div>
  );
}

/**
 * "10 WEEKS IN A ROW!" (owner 2026-12-02): every week once a child is on a
 * streak of six or more, the tag's flame as a badge. A hot plate with an ink
 * hard offset (the shares plate's twin: flat, no shadow blur), a sun-gold flame
 * in front of the words, beside the shares badge on the kicker's line, popped
 * on just after it. Its last keyframe is the plate at rest (the M rule).
 * Fixed at mount, keyed on the child.
 */
function StreakBadge({ text, at }) {
  const [enter] = useState(() => withSquish(
    holdThenLand(at, DUR.pop, { opacity: 0, scale: 0.3, rotate: -8 }, { opacity: 1, scale: 1, rotate: 2 }, EASE.pop),
    squishLand(at, 'sticker', DUR.pop, 'pop'),
  ));
  return (
    <M.div
      className="checkin__streak"
      initial={enter.initial}
      animate={enter.animate}
      exit={{ opacity: 0, scale: 0.6, transition: { duration: 0.2, ease: EASE.exit } }}
      transition={enter.transition}
    >
      <svg className="checkin__flame" viewBox="0 0 32 40" aria-hidden="true" focusable="false">
        <path d="M17 1c1 7-3 9-6 14-3 5-2 9 1 11 0-4 2-6 4-8 1 4 5 6 5 11 0 4-3 6-6 6-5 0-9-4-9-10 0-7 5-10 8-16 2-3 3-5 3-8z" fill="var(--brand-sun, #FCB614)" transform="translate(5 0)" />
        <path d="M19 24c2 3 4 4 4 8 0 3-2 5-5 5s-5-2-5-4c0-3 3-4 4-6 1-1 2-2 2-3z" fill="#fff" transform="translate(2 0)" />
      </svg>
      <span className="checkin__streak-words">{text}</span>
    </M.div>
  );
}

const NO_CONFETTI = () => {};

/**
 * The sticker's centre as a 0..1 fraction of the viewport, measured when a
 * burst fires: the sticker is laid out in u, so where it sits depends on the
 * screen's shape. Undefined (confetti.js then uses its 16:9 fallback) when
 * there is nothing laid out to measure.
 */
function stickerOrigin(root) {
  const r = root?.querySelector?.('.checkin__sticker-slot')?.getBoundingClientRect?.();
  if (!r || !r.width || !window.innerWidth || !window.innerHeight) return undefined;
  return { x: (r.left + r.width / 2) / window.innerWidth, y: (r.top + r.height / 2) / window.innerHeight };
}

// The cells above a changing line glide to their new place rather than
// snapping (framer-motion layout animation, instant under ?lowPower=1).
const GLIDE = { duration: DUR.settle, ease: EASE.settle };

function Name({ text, entrance, timing, size, wraps, box, club, reverse = false }) {
  const className = useLeaving(`checkin__name${wraps ? ' checkin__name--wraps' : ''}`);
  // The beat sheet is fixed when this child's name first appears (the name is
  // keyed on the child, and a font landing re-renders it): only sizes follow
  // a re-render, never a keyframe.
  const [sheet] = useState(() => ({
    from: LETTER_FROM[entrance] ?? LETTER_FROM.pop, name: timing.name, letter: timing.letter, dur: timing.nameDur,
  }));
  const perLetter = [...text].length <= PER_LETTER_MAX;
  const words = text.split(' ').filter(Boolean);
  let at = 0;
  // Backwards Night (owner 2026-11-23): the letters land last one first.
  const letters = [...text.replace(/\s/g, '')].length;
  const piece = (content, key, index) => {
    const turn = reverse ? Math.max(0, letters - 1 - index) : index;
    const enter = letterEnter({ at: sheet.name + turn * sheet.letter, dur: sheet.dur, from: sheet.from(turn) });
    return (
      <M.span
        key={key}
        className="checkin__letter"
        initial={enter.initial}
        animate={enter.animate}
        exit={{ opacity: 0, y: '-0.6em', scale: 1, transition: { duration: 0.22, delay: index * 0.014, ease: EASE.exit } }}
        transition={enter.transition}
      >
        <span className="checkin__toss">{content}</span>
      </M.span>
    );
  };
  return (
    <h1
      className={className}
      style={{
        fontSize: u(size),
        lineHeight: box.lineHeight,
        '--squish-baseline': `${shoutBaseline(box.lineHeight)}em`,
        paddingTop: `${box.padTop}em`,
        paddingBottom: `${box.padBottom}em`,
        ...clubInk(club),
      }}
      aria-label={text}
    >
      {words.map((word, w) => (
        // The space between words sits OUTSIDE each inline-block word, where
        // it is a real breakable space; inside one it would collapse away.
        <span key={w}>
          {w > 0 ? ' ' : null}
          <span className="checkin__word" aria-hidden="true">
            {perLetter
              ? [...word].map((ch, i) => piece(ch, i, at++))
              : piece(word, 0, w * 3)}
          </span>
        </span>
      ))}
    </h1>
  );
}

export default function CheckInMoment({ event, step = 0, holdMs = DEFAULT_HOLD_MS, audioEnabled, clubPhrases, ribbon }) {
  useFontsReady();
  const club = getClubPalette(event.club);
  const clubKey = club.name || 'awana';
  // An unknown club gets the church's own logo (owner 2026-10-13: two-line,
  // white on the house colours), which never moves: the name is the moment.
  const mark = club.logo || churchLogo;
  const markAlt = club.name ? `${club.name} logo` : 'Kennebec Valley Baptist Church Awana Clubs';
  const churchMark = !club.logo;
  const moment = momentFor(event);
  const first = step === 0;
  const changed = useFlipTracking(event, clubKey);
  const t = first ? ENTRANCE : changed
    ? { ...FLIP, kicker: FLIP.kicker + SWEPT, name: FLIP.name + SWEPT, line: FLIP.line + SWEPT, sticker: FLIP.sticker + SWEPT }
    : FLIP;

  // Backwards Night (owner 2026-11-23): every word of the moment spelled backwards.
  const bw = useBw();
  const reverse = useContext(BackwardsContext);
  const kicker = bw(kickerFor(event, moment));
  const phrase = clubPhrases?.[String(event.club ?? '').trim().toLowerCase()];
  // A finished book (owner 2026-12-02): its words are the line under the name (and the
  // only line: one clear moment), in shout type, sized by measurement to the column.
  const bookText = moment === 'book' ? bw(bookWords(event.bookDone)) : null;
  const bookLine = bookText ? bookLineSize(bookText, (s) => measureEm(s), nameRoom()) : null;
  const line = bookText || bw(sublineFor(moment, { ribbon, phrase }));
  const stickerWords = stickerFor(moment);
  const sticker = stickerWords && reverse ? stickerWords.map(bw).reverse() : stickerWords;
  const shares = bw(sharesWords(event.sharesGained));
  const streak = bw(streakWords(event.streak));
  const showerAt = shares && event.sharesGained >= SHARES_SHOWER_AT ? (t.sticker + 0.25) * 1000 : null;
  const display = bw(String(event.firstName).toUpperCase());
  const { size, wraps } = nameSizeU(display, (s) => measureEm(s), nameRoom());
  // Room for a tall mark (JOSÉ, NGUYỄN, ȘTEFAN) clear of the kicker above and
  // the line below: measured, so only a mark that would meet one gets any.
  const kickerU = (measureEm(kicker.toUpperCase(), 'Londrina Solid') + KICKER_TRACKING * [...kicker].length) * KICKER_U;
  // The badges beside the kicker shrink together, measured, so the kicker, "+N SHARES!"
  // and "N WEEKS IN A ROW!" share one line where they can (badgeScale); else the row wraps.
  const badgeFit = badgeScale({
    kickerU,
    badges: [shares && { text: shares }, streak && { text: streak, flame: true }].filter(Boolean),
    room: nameRoom(),
  }, (s) => measureEm(s));
  const under = nameUnderKicker(display, kickerU, size, (s) => measureEm(s));
  const box = nameBox(
    { under: under ? inkEm(under) : { ascent: 0, descent: 0 }, whole: inkEm(display) },
    { sizeU: size, line: Boolean(line), wraps },
  );
  const accent = nameAccent(event.firstName);

  // Confetti lands with the name (or out of the sticker, for the two kinds
  // that have one). Only a live arrival bursts: celebrationProfile keeps a
  // late arrival's chime ducked and a replayed recap silent, and neither
  // throws confetti. Fired from this component's own effect so it can time
  // the burst to the choreography and aim it at the measured sticker; once
  // per child, and cleared if the child flips away or the run ends first.
  const rootRef = useRef(null);
  const live = event.presentation === 'live';
  const burstAt = (sticker ? t.sticker : t.name) * 1000;
  const { primary, accent: tint } = club;
  useEffect(() => {
    if (!live) return undefined;
    const timer = setTimeout(() => {
      const origin = stickerOrigin(rootRef.current);
      if (moment === 'birthday') fireBirthday([primary, tint], origin);
      else if (moment === 'first') fireFirstTimer(origin);
      else if (moment === 'book') fireBook([primary, tint], origin);
      else fireStandard([primary, tint, '#FFFFFF', '#FCB614']);
    }, burstAt);
    return () => clearTimeout(timer);
  }, [event.id, live, burstAt, moment, primary, tint]);
  // The coin shower (owner 2026-11-21): a big week of shares, a live arrival only,
  // with a soft clink when the lobby's sound is on. Never longer than the moment.
  useEffect(() => {
    if (!live || showerAt === null) return undefined;
    const timer = setTimeout(() => {
      fireCoins();
      if (audioEnabled) playCoinClink(0.9);
    }, showerAt);
    return () => clearTimeout(timer);
  }, [event.id, live, showerAt, audioEnabled]);
  useCelebration(event.id, audioEnabled, celebrationProfile(event.presentation, {
    confetti: NO_CONFETTI,
    chime: moment === 'birthday' || moment === 'book' ? playBirthdayChime : moment === 'first' ? playFirstTimerChime : playChime,
  }));

  // The toss (above). A child who comes after six has it too; the children of a recap, already
  // in their rooms, have the calm moment they always had.
  const throwAt = live || event.presentation === 'late' ? tossAt({ step, holdMs }) : null;
  const crest = clubKey === 'Cubbies' ? 'var(--brand-cream)' : null;
  useEffect(() => {
    if (throwAt === null) return undefined;
    nameMoment.begin({
      at: throwAt,
      room: holdMs - throwAt,
      toss: (piece) => throwName(rootRef.current, { u: lobbyUnitPx(), color: primary, crest, reverse, piece }),
    });
    return nameMoment.over;
  }, [event.id, throwAt, holdMs, primary, crest, reverse]);

  const modeClass = { birthday: 'birthday', first: 'first-timer', back: 'welcome-back', welcome: 'welcome', book: 'book-done' }[moment];

  return (
    <div
      ref={rootRef}
      className={`checkin banner ${modeClass}${event.presentation !== 'live' ? ' calm' : ''}`}
      style={{ '--club-primary': club.primary, '--club-deep': club.deep, '--club-tint': club.accent }}
      data-club={clubKey}
    >
      {/* Cubbies' blue is close to the lobby's night-blue field, so its two
          waves alone carry a cream line along the edge that meets the field:
          the back wave's crest, then the front one's from where it comes over
          the back one. Never where the words stand.
          The two waves: deep behind, club colour in front, each rising on
          its own wrapper at the start of the run and dropping away at its
          end. A new club mid-run sweeps its wave in over the old one. */}
      <M.div
        className="checkin__layer checkin__layer--back"
        initial={{ y: '106%' }}
        animate={{ y: 0 }}
        exit={{ y: '106%', transition: { ...WAVE_EXIT.back, ease: EASE.exit } }}
        transition={{ duration: DUR.wipe, ease: EASE.wipe }}
      >
        <div className="checkin__heave">
          <AnimatePresence initial={false}>
            <Wave
              key={clubKey}
              className="checkin__wave checkin__wave--back"
              color={club.deep}
              crest={crest}
              flip
              style={{ zIndex: step + 1 }}
              initial={{ x: '102%' }}
              animate={{ x: 0 }}
              exit={{ opacity: 0, transition: { delay: DUR.stinger + 0.06, duration: 0 } }}
              transition={{ duration: DUR.stinger, delay: 0.06, ease: EASE.wipe }}
            />
          </AnimatePresence>
        </div>
      </M.div>
      {/* Where the toss's three drops jump: behind the front wave. */}
      <div className="checkin__drops" aria-hidden="true" />
      <M.div
        className="checkin__layer checkin__layer--front"
        initial={{ y: '106%' }}
        animate={{ y: 0 }}
        exit={{ y: '106%', transition: { ...WAVE_EXIT.front, ease: EASE.exit } }}
        transition={{ duration: DUR.wipe, delay: FRONT_WAVE_DELAY, ease: EASE.wipe }}
      >
        <div className="checkin__heave">
          <AnimatePresence initial={false}>
            <Wave
              key={clubKey}
              className="checkin__wave checkin__wave--front"
              color={club.primary}
              crest={crest}
              crestFrom={0.51}
              style={{ zIndex: step + 1 }}
              initial={{ x: '102%' }}
              animate={{ x: 0 }}
              exit={{ opacity: 0, transition: { delay: DUR.stinger, duration: 0 } }}
              transition={{ duration: DUR.stinger, ease: EASE.wipe }}
            />
          </AnimatePresence>
        </div>
      </M.div>

      {/* Doodles sit under the mark and the copy, so a long name paints over
          them rather than the other way round. */}
      <M.div className="checkin__doodles" exit={{ opacity: 0, transition: LEAVE }}>
        <div className="checkin__ride">
          <DoodleCluster items={DOODLES} color="var(--club-tint)" delay={ENTRANCE.doodles} twinkle={event.presentation === 'live'} />
        </div>
      </M.div>

      <M.div
        className={`checkin__mark-slot${churchMark ? ' checkin__mark-slot--church' : ''}`}
        initial={{ opacity: 0, x: churchMark ? 0 : '-24%' }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, y: churchMark ? 0 : '-30%', transition: LEAVE }}
        transition={{ duration: 0.42, delay: ENTRANCE.mark, ease: EASE.settle }}
      >
        {/* The toss never moves the mark: Cubbie and Sparky are in it. */}
        <AnimatePresence initial={false}>
          <M.img
            key={clubKey}
            className="checkin__mark"
            src={mark}
            alt={markAlt}
            initial={{ opacity: 0, x: churchMark ? 0 : '-18%' }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, transition: { duration: 0.18, ease: EASE.exit } }}
            transition={{ duration: 0.38, delay: t.mark, ease: EASE.settle }}
          />
        </AnimatePresence>
      </M.div>

      <M.div className="checkin__copy" exit={{ opacity: 0, y: u(-1.6), transition: LEAVE }}>
        {/* The kicker's line also holds "+N SHARES!" (owner 2026-11-23: in the
            name's part of the screen, never up in the announcements). */}
        <div className="checkin__head" style={{ '--badge-scale': badgeFit }}>
          <M.div className="checkin__cell checkin__cell--kicker" layout="position" transition={GLIDE}>
            <AnimatePresence>
              <Kicker key={kicker} text={kicker} delay={t.kicker} club={club} />
            </AnimatePresence>
          </M.div>
          <div className="checkin__shares-slot">
            <AnimatePresence>
              {shares && <SharesBadge key={event.id} text={shares} at={t.kicker + 0.12} />}
            </AnimatePresence>
          </div>
          <div className="checkin__streak-slot">
            <AnimatePresence>
              {streak && <StreakBadge key={event.id} text={streak} at={t.kicker + 0.24} />}
            </AnimatePresence>
          </div>
        </div>
        <M.div className="checkin__cell checkin__cell--name" layout="position" transition={GLIDE}>
          <AnimatePresence>
            <Name key={event.id} text={display} entrance={accent.entrance} timing={t} size={size} wraps={wraps} box={box} club={club} reverse={reverse} />
          </AnimatePresence>
        </M.div>
        <div className="checkin__cell checkin__cell--line">
          <AnimatePresence>
            {line && <Line key={line} text={line} delay={t.line} book={bookLine} />}
          </AnimatePresence>
        </div>
      </M.div>

      <M.div className="checkin__sticker-slot" exit={{ opacity: 0, scale: 0.8, transition: LEAVE }}>
        <AnimatePresence>
          {sticker && (
            <MomentSticker key={event.id} moment={moment} at={t.sticker}>
              {moment === 'book' && <TrophyMark />}
              {sticker.map((l) => <span key={l}>{l}</span>)}
            </MomentSticker>
          )}
        </AnimatePresence>
      </M.div>

    </div>
  );
}

