import React from 'react';
import { BackwardsContext } from '../../hooks/useBackwards.js';
import { motion } from 'framer-motion';
import { SCORE_TEAMS, SCORE_TEAM_COLORS, SCORE_TEAM_WORDS, streakWords } from '../../../../shared/scoreboard.js';
import { EASE } from '../lib/motion-tokens.js';
import { measureEm } from '../lib/chip.js';
import { useFontsReady } from '../hooks/useFontsReady.js';

/**
 * A point on the wall (owner 2026-11-05: "Big takeover"): the team's colour
 * wipes the whole wall out of its own corner, "RED +1!" slams in with the soft
 * squish, its new total rides a white pill under it, and white kit sparkles pop
 * round it. About 1.5 s (TAKEOVER_MS, the caller's timer), then it lifts away.
 *
 * Points within COMBINE_MS of each other share ONE takeover (owner: "Combine
 * them"): the wall splits into slanted bands, one per team, "RED +1" in each.
 *
 * `still` (low power / reduced motion): no wipe, no slam, no sparkles: the
 * finished card, held, then gone.
 *
 * A point that puts its team in front alone (owner 2026-11-06: "RED TAKES THE
 * LEAD!") adds a stamp over the word, TAKES THE LEAD!, slammed in after it, and
 * the takeover holds LEAD_HOLD_MS longer; only on a one-team takeover.
 *
 * A streak (owner 2026-11-15: "Escalate with streaks"): the same team's second point in a
 * row and on gets bigger each time: the word grows, BACK TO BACK! / HAT TRICK! / ON FIRE!
 * rides under it, and from the third the wall shakes and more sparkles pop.
 *
 * As epic as possible (owner 2026-11-15): a white flash as the colour lands; the shake
 * starts at BACK TO BACK and grows each point (`shakeFor`); the word grows twice as fast;
 * HAT TRICK! adds turning rays; ON FIRE! sets flames along the foot of the wall
 * (`data-fire`) with the extra sparkles; TAKES THE LEAD! is a bigger stamp with stronger
 * rays, held LEAD_HOLD_MS.
 * @param {{ hits: {team: string, gained: number}[], lead?: string|null, streak?: number, scores: Record<string, number>, teams?: readonly string[], still: boolean }} props
 */
export const ScoreTakeover = ({ hits, lead = null, streak = 0, scores, teams = SCORE_TEAMS, still }) => {
  const one = hits.length === 1;
  const run = one ? streak : 0;
  const hot = run >= 3 && !still;
  const shake = still ? null : shakeFor(run);
  const fire = run >= 4 && !still;
  const origin = one ? originOf(hits[0].team, teams) : '50% 50%';
  return (
    <motion.div
      className="pj-take"
      data-teams={hits.map((h) => h.team).join(' ')}
      role="status"
      data-lead={lead || undefined}
      aria-label={hits.map((h) => `${SCORE_TEAM_WORDS[h.team]} plus ${h.gained}${h.team === lead ? ', takes the lead' : ''}`).join(', ')}
      initial={still ? { opacity: 1 } : { clipPath: `circle(0% at ${origin})` }}
      data-streak={run >= 2 ? run : undefined}
      data-fire={fire ? '1' : undefined}
      animate={{ clipPath: `circle(150% at ${origin})`, opacity: 1, ...(shake || {}), transition: still ? { duration: 0 } : { duration: 0.42, ease: EASE.wipe, x: { duration: 0.6, delay: 0.3 }, y: { duration: 0.6, delay: 0.3 } } }}
      // Out: the colour sucks back into the corner it came from (owner 2026-11-15: "epic and smooth").
      exit={still ? { opacity: 0, transition: { duration: 0 } } : { clipPath: `circle(0% at ${origin})`, transition: { duration: 0.34, ease: EASE.wipe } }}
    >
      {hits.map((h, i) => (
        <Band key={h.team} hit={h} lead={one && h.team === lead} run={run} total={scores[h.team]} index={i} count={hits.length} still={still} fire={fire} />
      ))}
      {!still && one && <Sparkles color={SCORE_TEAM_COLORS[hits[0].team].ink === '#FFFFFF' ? '#FFFFFF' : '#231F20'} more={hot} corners={Boolean(lead)} />}
      {!still && (
        <motion.div
          className="pj-take__flash"
          aria-hidden="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 0.7, 0], transition: { duration: 0.45, times: [0, 0.25, 1], delay: 0.08 } }}
        />
      )}
    </motion.div>
  );
};

/** How much longer a takeover that calls the lead stays up. */
export const LEAD_HOLD_MS = 1600;

/**
 * The wall's shake for a run of points (in vw, so it reads the same on any wall): none for
 * one point, a jolt at BACK TO BACK, bigger at HAT TRICK with a bounce, biggest ON FIRE.
 * Every list ends on 0: at rest.
 */
export function shakeFor(run) {
  if (run < 2) return null;
  const a = run >= 4 ? 3 : run === 3 ? 2.2 : 1.2;
  const x = [0, -a, a * 0.8, -a * 0.6, a * 0.4, -a * 0.2, 0].map((v) => `${v.toFixed(2)}vw`);
  if (run < 3) return { x };
  const y = [0, a * 0.5, -a * 0.4, a * 0.3, -a * 0.2, a * 0.1, 0].map((v) => `${v.toFixed(2)}vw`);
  return { x, y };
}

/** Where the team's plate sits (the wipe starts there): a corner of the 2 x 2, or a side of the two halves. */
const CORNERS = ['0% 0%', '100% 0%', '0% 100%', '100% 100%'];
const SIDES = ['0% 50%', '100% 50%'];
function originOf(team, teams) {
  const i = Math.max(0, teams.indexOf(team));
  return (teams.length === 2 ? SIDES : CORNERS)[i] || '50% 50%';
}

/** The slant between bands, as a share of the wall's width. */
const SLANT = 0.08;

/** The word at its biggest, by how many teams share the wall, in projector units. */
const WORD_U = { 1: 19, 2: 10.5, 3: 7, 4: 5.2 };
/** How wide one team's word may stand (of the wall's 100u), by its run: room to grow with every point of a streak. */
const WORD_WIDTH_U = [84, 87, 90, 93];

/**
 * The size of a takeover's word, in projector units: as big as the design has it, never
 * wider than its band. `em` is the word's real width (measureEm): a guessed letter width
 * let YELLOW +1! and LEADERS +1! run off both sides of the wall (2026-12-22). A streak
 * grows it 14% a point, up to a little more of the wall each time, so even the longest
 * word still grows.
 * @param {number} em @param {number} count how many teams share the wall @param {number} [run]
 */
export function takeoverWordU(em, count, run = 0) {
  const step = count === 1 ? Math.min(Math.max(run - 1, 0), 3) : 0;
  const width = count === 1 ? WORD_WIDTH_U[step] : (100 / count) * 0.88;
  return Math.min((WORD_U[count] ?? WORD_U[4]) * (1 + 0.14 * step), width / em);
}

const Band = ({ hit, lead, run = 0, total, index, count, still, fire = false }) => {
  // Backwards Night (owner 2026-11-23): every score shows a minus sign.
  const minus = React.useContext(BackwardsContext);
  const c = SCORE_TEAM_COLORS[hit.team];
  const w = 1 / count;
  const x0 = index * w;
  const x1 = (index + 1) * w;
  const pct = (v) => `${(v * 100).toFixed(2)}%`;
  // A slanted band: its left edge leans one way, the right the same way, the
  // wall's own edges straight.
  const clip = count === 1
    ? undefined
    : `polygon(${pct(index === 0 ? 0 : x0 + SLANT / 2)} 0, ${pct(index === count - 1 ? 1 : x1 + SLANT / 2)} 0, ${pct(index === count - 1 ? 1 : x1 - SLANT / 2)} 100%, ${pct(index === 0 ? 0 : x0 - SLANT / 2)} 100%)`;
  const word = `${SCORE_TEAM_WORDS[hit.team]} +${hit.gained}${count === 1 ? '!' : ''}`;
  // Measured again if the face lands late.
  useFontsReady();
  const size = takeoverWordU(measureEm(word), count, run);
  const callout = streakWords(run);
  const centre = (x0 + x1) / 2;
  return (
    <div className="pj-take__band" style={{ background: c.fill, clipPath: clip, '--team-deep': c.deep, '--team-ink': c.ink }}>
      {fire && <div className="pj-take__fire" aria-hidden="true"><span /><span /><span /></div>}
      <div className="pj-take__copy" style={{ left: `${(centre * 100).toFixed(2)}%` }}>
        {(lead || run >= 3) && !still && (
          <motion.div
            className="pj-take__rays"
            data-strong={lead ? '1' : undefined}
            aria-hidden="true"
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: [0, 1.2, 1], opacity: [0, 1, 0.8], rotate: [0, 70], transition: { duration: 2.6, delay: lead ? 0.55 : 0.3, ease: 'easeOut' } }}
          />
        )}
        {lead && (
          <motion.div
            className="pj-take__lead"
            style={{ rotate: -3 }}
            initial={still ? false : { scale: 0, opacity: 0, rotate: -14 }}
            animate={still ? undefined : {
              scale: [0, 1.18, 0.96, 1],
              opacity: [0, 1, 1, 1],
              rotate: [-14, -3, -3, -3],
              transition: { duration: 0.5, times: [0, 0.5, 0.75, 1], ease: 'easeOut', delay: 0.62 },
            }}
          >
            Takes the lead!
          </motion.div>
        )}
        <motion.div
          className="pj-take__word"
          // Bands side by side: a shorter word keeps the tallest one's line, so the words and pills stand level.
          style={{ fontSize: `calc(${size.toFixed(3)} * var(--u))`, lineHeight: count === 1 ? undefined : `calc(${((WORD_U[count] ?? WORD_U[4]) * 0.93).toFixed(3)} * var(--u))` }}
          initial={still ? false : { scale: 2.4, opacity: 0, rotate: -4 }}
          animate={still ? undefined : {
            scale: [2.4, 0.9, 1.04, 1],
            scaleY: [1, 1, 0.9, 1],
            opacity: [0, 1, 1, 1],
            rotate: [-4, 0, 0, 0],
            transition: { duration: 0.6, times: [0, 0.45, 0.72, 1], ease: 'easeOut', delay: 0.12 },
          }}
        >
          {word}
        </motion.div>
        <motion.div
          className="pj-take__total"
          style={{ fontSize: `calc(${count === 1 ? 6 : 3.2} * var(--u))` }}
          initial={still ? false : { y: 30, opacity: 0 }}
          animate={still ? undefined : { y: 0, opacity: 1, transition: { delay: 0.38, type: 'spring', stiffness: 420, damping: 20 } }}
        >
          {minus ? `-${total}` : total} {total === 1 ? 'POINT' : 'POINTS'}
        </motion.div>
        {callout && (
          <motion.div
            className="pj-take__streak"
            data-run={run}
            initial={still ? false : { scale: 0, opacity: 0, rotate: 8 }}
            animate={still ? undefined : { scale: [0, 1.2, 1], opacity: [0, 1, 1], rotate: [8, 3, 3], transition: { duration: 0.45, delay: 0.5, ease: 'easeOut' } }}
          >
            {callout}
          </motion.div>
        )}
      </div>
    </div>
  );
};

/**
 * The kit's four-point sparkle, popped round the words (fixed places: never random on the
 * wall). They are the letters' own colour, so one that touches a letter melts into it and
 * the word looks broken (RED grew a horn, 2026-12-22): every place is a corner or the top
 * edge, clear of where any word stands. `s` is the size in projector units; places are
 * percentages from the edges named, so the sparkles keep to their corners on any wall. `mid`
 * ones stand where TAKES THE LEAD! does and step aside for it (`corners`).
 */
export const SPARKS = [
  { left: 2.5, top: 1.5, s: 5.2, r: 10, d: 0.18 },
  { right: 3.5, top: 1.5, s: 5, r: -15, d: 0.26 },
  { right: 3, bottom: 5, s: 12.6, r: 20, d: 0.22 },
  { left: 3.5, bottom: 6, s: 10.6, r: 0, d: 0.3 },
  { right: 18.5, bottom: 4, s: 5.4, r: 30, d: 0.34 },
  { left: 24, top: 2, s: 4.8, r: 12, d: 0.38, mid: true },
];
const SPARKLE_PATH = 'M8.25,4.75L11.26,5.74C11.82,5.91 11.82,6.70 11.26,6.88L8.25,7.86C8.06,7.92 7.92,8.06 7.86,8.25L6.88,11.26C6.70,11.82 5.92,11.82 5.73,11.26L4.75,8.25C4.69,8.06 4.55,7.92 4.37,7.86L1.36,6.88C0.80,6.70 0.80,5.91 1.36,5.74L4.37,4.75C4.55,4.69 4.69,4.55 4.75,4.37L5.73,1.35C5.92,0.80 6.70,0.80 6.88,1.35L7.86,4.37C7.92,4.55 8.06,4.69 8.25,4.75';

export const MORE_SPARKS = [
  { right: 26, top: 1.5, s: 5.4, r: -8, d: 0.42, mid: true },
  { left: 16, bottom: 4, s: 6.4, r: 18, d: 0.46 },
  { left: 10.5, top: 2.5, s: 3.3, r: -22, d: 0.5, mid: true },
  { right: 12, top: 2, s: 3.6, r: 6, d: 0.54, mid: true },
  { left: 1.5, bottom: 30, s: 4.4, r: 24, d: 0.58, mid: true },
  { right: 1.5, bottom: 30, s: 4.2, r: -14, d: 0.62, mid: true },
];

/** @param {{ color: string, more?: boolean, corners?: boolean, scale?: number }} props `scale`: smaller on a band that is not the whole wall. */
export const Sparkles = ({ color, more = false, corners = false, scale = 1 }) => (
  <>
    {(more ? [...SPARKS, ...MORE_SPARKS] : SPARKS).filter((p) => !(corners && p.mid)).map((p) => (
      <motion.svg
        key={p.d}
        className="pj-take__sparkle"
        viewBox="0 0 12.61 12.61"
        aria-hidden="true"
        style={{ ...sparkPlace(p), width: `calc(${(p.s * scale).toFixed(2)} * var(--u))`, color }}
        initial={{ scale: 0, rotate: p.r - 90, opacity: 1 }}
        animate={{ scale: [0, 1.3, 1], rotate: p.r, transition: { duration: 0.5, delay: p.d, ease: EASE.pop } }}
      >
        <path fill="currentColor" d={SPARKLE_PATH} />
      </motion.svg>
    ))}
  </>
);

/** @param {Record<string, any>} p */
const sparkPlace = (p) => Object.fromEntries(['left', 'right', 'top', 'bottom'].filter((k) => k in p).map((k) => [k, `${p[k]}%`]));
