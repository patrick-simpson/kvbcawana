import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CLUBS } from '../config.js';
import { FinaleFilm } from '../components/FinaleFilm.jsx';
import { Sparkles } from '../components/ScoreTakeover.jsx';
import { useLowPower } from '../hooks/useLowPower.js';
import { EASE } from '../lib/motion-tokens.js';
import { bracketIntroSound, bracketWinSound, roundRevealSound } from '../lib/scoreSounds.js';
import { BRACKET_FRAME, bracketLayout } from '../lib/bracketLayout.js';
import { useFrameUnit } from './ScoringView.jsx';
import {
  BRACKET_FILM,
  FINALE_FRESH_MS,
  FINALE_MS,
  SCORE_CLUB_WORDS,
  SCORE_TEAM_CHIMES,
  SCORE_TEAM_COLORS,
  SCORE_TEAM_WORDS,
  bracketFinale,
  bracketView,
} from '../../../../shared/scoreboard.js';

/**
 * Every beat of the bracket's motion, in one table (owner 2026-12-02: "live game brackets",
 * then "an epic bracket animation": the tree is drawn live, epic in the catalog's flat look).
 * Seconds unless the name ends in Ms.
 *  - introMs: BRACKET! over the wall before the tree lands (only a bracket started within
 *    introFreshMs with nothing decided: a screen that loads later draws the tree at once).
 *  - enter*: the tree arriving without an intro (a round's matches stagger in).
 *  - impactS: a win's hit (the winner's plate flashes, the loser's cracks) before the race;
 *    lineS: the winner's line racing toward its next match; travelS: its plate riding along
 *    the line (they run together); slamS: the plate's landing; crackS: the loser's crack and drop.
 *  - revealDelayMs: after a win, before the next round's name takes the wall (the race has
 *    landed); revealMs / revealFinalMs: how long SEMI-FINAL / THIRD PLACE, and FINAL, hold.
 *  - championDelayMs: after the final's hit, before the champion film starts.
 *  - crownS: the CHAMPION stamp landing on the tree after the film.
 */
export const BRACKET_TIMING = Object.freeze({
  introMs: 2100,
  introFreshMs: 8000,
  enterS: 0.45,
  enterRoundStaggerS: 0.12,
  enterMatchStaggerS: 0.05,
  impactS: 0.25,
  lineS: 0.8,
  travelS: 0.8,
  slamS: 0.3,
  crackS: 0.7,
  revealDelayMs: 1400,
  revealMs: 1700,
  revealFinalMs: 2400,
  championDelayMs: 2200,
  crownS: 0.5,
});

/**
 * The bracket's phases, as `data-phase` on the view and the argument of `onPhase`:
 *  - `tree`:     matches are being played; nothing decided at the final.
 *  - `champion`: the final was just decided; its hit is landing (BRACKET_TIMING.championDelayMs).
 *  - `film`:     the champion film is playing over the tree (FINALE_MS).
 *  - `crowned`:  the finished tree with the champion stamped, until the leader ends the bracket
 *                (also the first phase of a screen that loads long after the final was decided).
 * Inside `tree` the wall also has moments, as attributes: `data-intro="1"` while BRACKET! is
 * up, `data-reveal="round|third|final"` while a round's name is.
 */
export const BRACKET_PHASES = Object.freeze(['tree', 'champion', 'film', 'crowned']);

/** The film plays only for a final this fresh (a screen that loads later just shows the finished tree). */
const isFresh = (bracket, now) => Boolean(bracket && bracket.at && now - bracket.at <= FINALE_FRESH_MS);

/** The wall's jolt (vw, so it reads the same on any wall); every list ends on 0: at rest. */
export function joltFor(a) {
  return {
    x: [0, -a, a * 0.8, -a * 0.6, a * 0.4, -a * 0.2, 0].map((v) => `${v.toFixed(3)}vw`),
    y: [0, a * 0.5, -a * 0.4, a * 0.3, -a * 0.2, a * 0.1, 0].map((v) => `${v.toFixed(3)}vw`),
  };
}

/** How far along each corner of a line is (0 to 1 by length), for a light racing along it. */
export function lineTimes(pts) {
  const lens = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  const total = lens.reduce((a, b) => a + b, 0) || 1;
  let run = 0;
  return [0, ...lens.map((l) => { run += l; return Math.min(1, run / total); })];
}

/** Sparks thrown from a hit: flat diamonds in the team's colour and white, gone at the end. */
const SPARK_DIRS = Array.from({ length: 12 }, (_, i) => {
  const a = (i / 12) * Math.PI * 2 + 0.3;
  const r = 4.5 + (i % 3) * 2.4;
  return { x: Math.cos(a) * r, y: Math.sin(a) * r * 0.8, s: 0.7 + (i % 3) * 0.4, r: i * 47 };
});
const Burst = ({ x, y, color, u, delay = 0, big = false }) => (
  <div className="pj-br__burst" style={{ left: `${x}%`, top: `${(y / BRACKET_FRAME.h) * 100}%` }} aria-hidden="true">
    {SPARK_DIRS.map((d, i) => (
      <motion.span
        key={i}
        className="pj-br__spark"
        style={{ background: i % 2 ? '#ffffff' : color, width: `calc(${(d.s * (big ? 1.6 : 1)).toFixed(2)} * var(--u))`, height: `calc(${(d.s * (big ? 1.6 : 1)).toFixed(2)} * var(--u))` }}
        initial={{ x: 0, y: 0, scale: 0, rotate: d.r, opacity: 1 }}
        animate={{
          x: d.x * u * (big ? 2.1 : 1), y: d.y * u * (big ? 2.1 : 1), rotate: d.r + 200, scale: [0, 1.3, 0.9, 0], opacity: [1, 1, 1, 0],
          transition: { duration: big ? 1 : 0.7, delay, ease: 'easeOut', times: [0, 0.2, 0.7, 1] },
        }}
      />
    ))}
  </div>
);

/** A crack across a beaten plate: a jagged dark line with a light edge. */
const CRACK = 'M 0 9 L 14 11 L 22 4 L 33 13 L 41 7 L 52 12 L 60 5 L 71 12 L 82 8 L 100 10';

/**
 * The game bracket on the wall (owner 2026-12-02: "the projector shows a tournament tree
 * ... a leader taps the winner of each match on their phone; the winner's line races up the
 * tree; the champion gets a trophy film"; then "Should we use blender to make an epic bracket
 * animation": the tree is drawn LIVE and epic in the flat catalog look, the champion is a 3D
 * film). While a bracket runs for the club that is up, this REPLACES the scoring plates (App
 * decides; points still add up underneath and the plates come back when the bracket is
 * ended). Team plates in the kit colours with a hard offset, flat lines, round labels in
 * Londrina caps.
 *
 * Beat by beat (all `motion` from framer-motion; BRACKET_TIMING has the numbers):
 *  - START: BRACKET! slams over the wall in the club's colour (rays, a jolt, a flash,
 *    sparkles, the first round's name stamped under it), wipes away, then every plate flies
 *    to its slot from the nearest corner and the lines draw in.
 *  - A WIN (seen live): the winner's plate flashes and kicks, the loser's cracks, drops and
 *    dims, sparks fly; the winner's line RACES to the next match in its colour behind a
 *    white light with a wide trail, the plate riding along it and slamming into its new slot
 *    with a flash and more sparks; the wall jolts.
 *  - A NEW ROUND: its name takes the wall on a slanted band (SEMI-FINAL, THIRD PLACE in the
 *    club's colour; FINAL in gold, bigger, with the two finalists' plates, turning rays, a
 *    white flash and a harder shake).
 *  - The match to play pulses (a ring, a ping, a VS chip).
 *  - THE CHAMPION: the final's hit (flash, shake, a big burst), then after
 *    BRACKET_TIMING.championDelayMs the bracket's own film (shared BRACKET_FILM, coloured for
 *    the champion: "<TEAM> CHAMPIONS!"), then the tree stays crowned: the stamp slams in,
 *    rays turn slowly behind the final.
 * Sounds (lib/scoreSounds.js) obey the projector's Countdown sounds OR the phone's sound
 * switch (`sounds`), as the scoreboard's. Low power / reduced motion: none of it moves; the
 * finished tree, the film's flat stand-in, the crowned tree.
 *
 * Hooks:
 *  - `BRACKET_TIMING`, `BRACKET_PHASES`; `data-phase`, `data-round`, `data-current`,
 *    `data-intro`, `data-reveal` on the root.
 *  - `onAdvance({ match, team, round, label, line, from, to })` when a winner is newly seen
 *    (a live change: not on load, not an undo). `line` is the line's id (`data-line`), `from`
 *    and `to` the two match boxes in projector units (bracketLayout).
 *  - `onChampion({ team, film })` when the champion film is about to play; `onPhase(phase)`.
 *  - `renderChampion({ champion, club, teams, scores, night, still, sounds })` replaces the film.
 *  - Every match box is `.pj-br__match[data-match][data-state][data-current]`, every plate
 *    `.pj-br__row[data-team][data-state]`, every line `.pj-br__line[data-line][data-state]`.
 *  - Layout is pure (lib/bracketLayout.js): boxes, lines and headings in projector units.
 *
 * @param {{
 *   bracket: any,
 *   serverNow: () => number,
 *   night: string,
 *   sounds?: boolean,
 *   onAdvance?: (info: any) => void,
 *   onChampion?: (info: any) => void,
 *   onPhase?: (phase: string) => void,
 *   renderChampion?: (props: any) => React.ReactNode,
 * }} props
 */
export const BracketView = ({ bracket, serverNow, night, sounds = false, onAdvance, onChampion, onPhase, renderChampion }) => {
  const lowPower = useLowPower();
  const u = useFrameUnit();
  const view = bracketView(bracket);
  const champion = view?.champion ?? null;
  const cur = view?.current ?? null;
  const roundKey = cur ? (cur.third ? 'third' : `r${cur.round}`) : null;

  // What changed since the last render, found while rendering (the plates' pattern): a slot
  // that got a team, a match that got a winner, a new round to play.
  const slotsNow = {};
  const decidedNow = {};
  if (view) {
    for (const r of view.rounds) {
      for (const m of r.matches) { slotsNow[`${m.id}:a`] = m.a; slotsNow[`${m.id}:b`] = m.b; decidedNow[m.id] = m.winner; }
    }
    if (view.thirdMatch) {
      slotsNow['third:a'] = view.thirdMatch.a; slotsNow['third:b'] = view.thirdMatch.b; decidedNow.third = view.thirdMatch.winner;
    }
  }
  const sig = JSON.stringify([bracket?.id ?? 0, slotsNow, decidedNow]);
  // The wall's jolt and its white flash (a win, a round's name, the final's hit).
  const [jolt, setJolt] = useState({ n: 0, a: 0, flash: 0 });
  const hit = (a, flash = false) => setJolt((j) => ({ n: j.n + 1, a, flash: flash ? j.flash + 1 : j.flash }));
  const [seen, setSeen] = useState(() => ({
    sig, slots: slotsNow, decided: decidedNow, id: bracket?.id ?? 0, roundKey, fresh: new Set(),
    won: /** @type {{match: string, team: string}[]} */ ([]),
    reveal: /** @type {null | {key: string, kind: 'round'|'third'|'final', label: string, a: string|null, b: string|null}} */ (null),
  }));
  if (seen.sig !== sig) {
    const same = seen.id === (bracket?.id ?? 0);
    const fresh = new Set();
    const won = [];
    if (same) {
      for (const k of Object.keys(slotsNow)) if (slotsNow[k] && seen.slots[k] !== slotsNow[k]) fresh.add(k);
      for (const m of Object.keys(decidedNow)) if (decidedNow[m] && !seen.decided[m]) won.push({ match: m, team: decidedNow[m] });
    }
    // A win that moves play on to another round: that round's name takes the wall.
    const reveal = same && won.length && cur && roundKey !== seen.roundKey
      ? {
        key: `${view.id}:${roundKey}:${view.count}`,
        kind: /** @type {'round'|'third'|'final'} */ (cur.third ? 'third' : cur.round === view.roundCount - 1 ? 'final' : 'round'),
        label: cur.third ? 'THIRD PLACE' : view.rounds[cur.round].label,
        a: cur.a, b: cur.b,
      }
      : null;
    setSeen({ sig, slots: slotsNow, decided: decidedNow, id: bracket?.id ?? 0, roundKey, fresh, won, reveal });
    // The hit: a jolt for a win, harder with a flash for the final's.
    if (won.length && !lowPower) {
      const final = won.some((w) => w.team === champion && w.match !== 'third');
      hit(final ? 2.2 : 0.6, final);
    }
  }

  // The phase: a champion decided just now plays the film; one found on load (stale) is just crowned.
  const [phase, setPhase] = useState(() => (champion ? (isFresh(bracket, serverNow()) ? 'champion' : 'crowned') : 'tree'));
  const [champSeen, setChampSeen] = useState(champion);
  if (champSeen !== champion) {
    setChampSeen(champion);
    setPhase(champion ? 'champion' : 'tree');
  }
  useEffect(() => { onPhase?.(phase); }, [phase, onPhase]);
  useEffect(() => {
    if (phase === 'champion') {
      const t = window.setTimeout(() => setPhase('film'), lowPower ? 600 : BRACKET_TIMING.championDelayMs);
      return () => window.clearTimeout(t);
    }
    if (phase === 'film') {
      const t = window.setTimeout(() => setPhase('crowned'), FINALE_MS);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [phase, lowPower]);
  const film = champion && phase === 'film' ? bracketFinale(bracket) : null;
  useEffect(() => {
    if (film) onChampion?.({ team: film.champion, film });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(film)]);

  // The bracket starting: BRACKET! for a moment, then the tree lands. Only for a bracket
  // seen as it starts (nothing decided, started a moment ago); once per bracket (App keys
  // this view by the bracket's id).
  const [introFly] = useState(() => !lowPower && Boolean(view) && view.count === 0
    && Boolean(bracket?.at) && Math.abs(serverNow() - bracket.at) <= BRACKET_TIMING.introFreshMs);
  const [intro, setIntro] = useState(introFly);
  const introStarted = useRef(false);
  useEffect(() => {
    if (!introFly || introStarted.current) return undefined;
    introStarted.current = true;
    bracketIntroSound(sounds);
    const t = window.setTimeout(() => setIntro(false), BRACKET_TIMING.introMs);
    return () => { window.clearTimeout(t); introStarted.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Everything on the tree waits for BRACKET! to leave, then lands.
  const waiting = intro && !lowPower;

  // The advance hook and the win's sound, once per newly seen winner.
  const layout = view ? bracketLayout(view) : null;
  useEffect(() => {
    if (!view || !layout) return;
    for (const w of seen.won) {
      const line = layout.lines.find((l) => l.from === w.match);
      const round = layout.boxes[w.match]?.round ?? 0;
      onAdvance?.({
        match: w.match, team: w.team, round, label: view.rounds[round]?.label, line: line?.id, from: layout.boxes[w.match], to: line ? layout.boxes[line.to] : null,
      });
      if (lowPower) continue;
      const final = w.team === champion && w.match !== 'third';
      bracketWinSound(SCORE_TEAM_CHIMES[w.team], { race: Boolean(line), big: final, raceAt: BRACKET_TIMING.impactS, raceS: BRACKET_TIMING.lineS, force: sounds });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen.won]);

  // A new round's name: after the race has landed it takes the wall, holds, and wipes away.
  // A change in between (another tap, an undo) drops it.
  const [revealUp, setRevealUp] = useState(/** @type {string|null} */ (null));
  useEffect(() => {
    const r = seen.reveal;
    if (!r || lowPower) return undefined;
    const hold = r.kind === 'final' ? BRACKET_TIMING.revealFinalMs : BRACKET_TIMING.revealMs;
    const t1 = window.setTimeout(() => {
      setRevealUp(r.key);
      roundRevealSound(r.kind === 'final', sounds);
      hit(r.kind === 'final' ? 2.6 : 1.3, true);
    }, BRACKET_TIMING.revealDelayMs);
    const t2 = window.setTimeout(() => setRevealUp(null), BRACKET_TIMING.revealDelayMs + hold);
    return () => { window.clearTimeout(t1); window.clearTimeout(t2); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen.reveal, lowPower]);
  const reveal = seen.reveal && revealUp === seen.reveal.key && !lowPower ? seen.reveal : null;

  if (!view || !layout) return null;
  const club = CLUBS[view.club];
  const inkOf = (t) => SCORE_TEAM_COLORS[t] || SCORE_TEAM_COLORS.blue;
  const colourOf = (t) => ({ '--team': inkOf(t).fill, '--team-deep': inkOf(t).deep, '--team-ink': inkOf(t).ink });
  const still = lowPower;
  const matches = [...view.rounds.flatMap((r) => r.matches), ...(view.thirdMatch ? [view.thirdMatch] : [])];
  const T = BRACKET_TIMING;
  const justWon = (id) => !still && seen.won.some((w) => w.match === id);
  const finalBox = layout.boxes[view.rounds[view.roundCount - 1].matches[0].id];
  /** The middle of one side of a match box, in projector units. */
  const rowAt = (box, side) => ({ x: box.x + box.w / 2, y: box.y + box.h * (side === 'a' ? 0.25 : 0.75) });

  /** One side of a match: the team's plate, a BYE, or a slot still waiting. */
  const row = (m, side, box, order) => {
    const t = side === 'a' ? m.a : m.b;
    const key = `${m.id}:${side}`;
    const state = !t ? (m.bye ? 'bye' : 'empty') : m.winner === t ? 'won' : m.winner ? 'lost' : 'open';
    // A plate that just arrived rides in along its line from the match it won.
    const feeder = m.round > 0 && !m.third ? view.rounds[m.round - 1].matches[m.index * 2 + (side === 'a' ? 0 : 1)] : null;
    const from = feeder ? layout.boxes[feeder.id] : null;
    const arrived = !still && Boolean(t) && seen.fresh.has(key);
    const decided = justWon(m.id);
    const here = rowAt(box, side);
    const rest = { x: 0, y: 0, opacity: 1, scale: 1, rotate: 0 };
    const dropped = { x: 0, y: 0.5 * u, opacity: 0.38, scale: 1, rotate: side === 'a' ? -1.5 : 1.5 };
    /** @type {any} */
    let initial = false;
    /** @type {any} */
    let animate = { ...rest, transition: { duration: 0.3 } };
    let lands = 0;
    if (introFly) {
      // Off in the nearest corner: where it flies in from once BRACKET! has gone.
      const sx = here.x < 50 ? -1 : 1;
      const sy = here.y < BRACKET_FRAME.h / 2 ? -1 : 1;
      const away = { x: sx * 70 * u, y: sy * 42 * u, opacity: 0, scale: 0.6, rotate: sx * sy * 16 };
      initial = away;
      // (the plates wait for BRACKET! to wipe off, then land one after another)
      animate = waiting ? away : { ...rest, transition: { type: 'spring', stiffness: 250, damping: 19, delay: 0.26 + 0.07 * order } };
    }
    if (still) {
      animate = state === 'lost' ? { ...dropped, transition: { duration: 0 } } : { ...rest, transition: { duration: 0 } };
    } else if (state === 'lost') {
      // The loser's plate: a jolt as it cracks, then it drops and dims.
      animate = decided
        ? {
          x: [0, -0.5 * u, 0.4 * u, -0.2 * u, 0], y: [0, 0, 0, 0, dropped.y], rotate: [0, -2, 2, 0, dropped.rotate], opacity: [1, 1, 1, 1, dropped.opacity], scale: 1,
          transition: { duration: T.crackS, times: [0, 0.14, 0.28, 0.42, 1], ease: 'easeIn' },
        }
        : { ...dropped, transition: { duration: 0.3 } };
    } else if (arrived && from) {
      // Riding the line: lift off the match it won, along, across, and slam into the slot.
      const src = rowAt(from, feeder.a === t ? 'a' : 'b');
      const dx = (src.x - here.x) * u;
      const dy = (src.y - here.y) * u;
      const total = T.impactS + T.travelS + T.slamS;
      const at = (s) => Math.min(1, s / total);
      lands = T.impactS + T.travelS;
      initial = { x: dx, y: dy, opacity: 0, scale: 1, rotate: 0 };
      animate = {
        x: [dx, dx, dx, dx / 2, dx / 2, 0, 0, 0],
        y: [dy, dy, dy, dy, 0, 0, 0, 0],
        opacity: [0, 1, 1, 1, 1, 1, 1, 1],
        scale: [1, 1.12, 1.12, 1.12, 1.12, 1.26, 0.94, 1],
        rotate: 0,
        transition: { duration: total, ease: 'linear', times: [0, at(T.impactS * 0.6), at(T.impactS), at(T.impactS + T.travelS * 0.4), at(T.impactS + T.travelS * 0.65), at(lands), at(lands + T.slamS * 0.45), 1] },
      };
    } else if (arrived) {
      // The third-place match's teams (the semi-finals' losers) drop into their slots.
      initial = { x: 0, y: -4 * u, opacity: 0, scale: 1.2, rotate: 0 };
      animate = { ...rest, transition: { duration: 0.45, delay: T.crackS, ease: EASE.pop } };
    } else if (state === 'won' && decided) {
      animate = { ...rest, scale: [1, 1.16, 0.96, 1], transition: { duration: 0.45, times: [0, 0.3, 0.7, 1] } };
    }
    return (
      <motion.div
        key={`${key}:${t || ''}`}
        className="pj-br__row"
        data-team={t || undefined}
        data-state={state}
        data-side={side}
        data-riding={lands ? '1' : undefined}
        style={t ? colourOf(t) : undefined}
        initial={initial}
        animate={animate}
      >
        <span className="pj-br__name">{t ? SCORE_TEAM_WORDS[t] : state === 'bye' ? 'BYE' : ''}</span>
        {state === 'lost' && (
          <svg className="pj-br__crack" viewBox="0 0 100 18" preserveAspectRatio="none" aria-hidden="true">
            <motion.path d={CRACK} initial={decided ? { pathLength: 0 } : false} animate={{ pathLength: 1, transition: { duration: 0.22, ease: 'easeOut' } }} />
          </svg>
        )}
        {/* The white flash on a plate: the winner as its match is decided, a plate as it lands. */}
        {((state === 'won' && decided) || lands > 0) && (
          <motion.span
            className="pj-br__flash"
            aria-hidden="true"
            initial={{ opacity: lands ? 0 : 0.95 }}
            animate={lands
              // (linear, as the ride is: the default eases the whole fade, and the flash went off in mid-air)
              ? { opacity: [0, 0, 0.95, 0], transition: { duration: lands + 0.5, ease: 'linear', times: [0, lands / (lands + 0.5) - 0.01, lands / (lands + 0.5), 1] } }
              : { opacity: 0, transition: { duration: 0.45, ease: 'easeOut' } }}
          />
        )}
      </motion.div>
    );
  };

  let order = 0;
  return (
    <motion.div
      className="w-full h-full relative overflow-hidden"
      style={{ background: '#000000' }}
      data-bracket={view.club}
      data-phase={phase}
      data-round={cur ? (cur.third ? 'third' : cur.round) : undefined}
      data-current={cur?.id}
      data-still={still ? '1' : '0'}
      data-intro={waiting ? '1' : undefined}
      data-reveal={reveal?.kind}
      initial={still ? false : { clipPath: 'inset(0 100% 0 0)' }}
      animate={{ clipPath: 'inset(0 0% 0 0)', transition: { duration: 0.32, ease: EASE.wipe } }}
    >
      <motion.div
        className="pj-frame pj-br"
        data-big={view.roundCount <= 2 ? '1' : undefined}
        style={{ '--club': club?.color }}
        animate={jolt.n && !still ? { ...joltFor(jolt.a + (jolt.n % 2) * 0.001), transition: { duration: 0.55 } } : { x: '0vw', y: '0vw' }}
      >
        {/* The crowned tree: rays in the champion's colour turn slowly behind the final. */}
        {phase === 'crowned' && champion && !still && (
          <motion.div
            className="pj-br__glory"
            aria-hidden="true"
            style={{ ...colourOf(champion), left: `${finalBox.cx}%`, top: `${(finalBox.cy / BRACKET_FRAME.h) * 100}%` }}
            initial={{ opacity: 0, scale: 0.2, rotate: 0 }}
            animate={{ opacity: 1, scale: 1, rotate: 360, transition: { opacity: { duration: 0.6 }, scale: { duration: 0.7, ease: EASE.pop }, rotate: { duration: 48, ease: 'linear', repeat: Infinity } } }}
          />
        )}

        <motion.div
          className="pj-br__head"
          initial={introFly ? { opacity: 0, y: -3 * u } : false}
          animate={waiting ? { opacity: 0, y: -3 * u } : { opacity: 1, y: 0, transition: { duration: 0.4, ease: EASE.settle } }}
        >
          <span className="pj-br__title">{SCORE_CLUB_WORDS[view.club]} bracket</span>
          <span className="pj-br__now" data-champion={champion ? '1' : '0'}>
            {champion ? `${SCORE_TEAM_WORDS[champion]} wins the bracket` : cur ? cur.third ? 'Third place' : cur.round === view.roundCount - 1 ? 'The final' : `Now: ${view.rounds[cur.round].label.toLowerCase()}` : ''}
          </span>
        </motion.div>

        {layout.heads.map((h) => (
          <motion.span
            key={h.round}
            className="pj-br__round"
            style={{ left: `${h.x}%`, top: `${(h.y / BRACKET_FRAME.h) * 100}%` }}
            data-final={h.round === view.roundCount - 1 ? '1' : '0'}
            data-now={cur && !cur.third && cur.round === h.round ? '1' : undefined}
            initial={introFly ? { opacity: 0 } : false}
            animate={waiting ? { opacity: 0 } : { opacity: 1, transition: { duration: 0.3, delay: introFly ? 0.7 + 0.12 * h.round : 0 } }}
          >
            {h.label}
          </motion.span>
        ))}
        {layout.thirdHead && <span className="pj-br__round" data-now={cur?.third ? '1' : undefined} style={{ left: `${layout.thirdHead.x}%`, top: `${(layout.thirdHead.y / BRACKET_FRAME.h) * 100}%` }}>THIRD PLACE</span>}

        <svg className="pj-br__lines" viewBox={`0 0 ${BRACKET_FRAME.w} ${BRACKET_FRAME.h}`} aria-hidden="true">
          {layout.lines.map((l) => {
            const m = matches.find((x) => x.id === l.from);
            const won = m?.winner;
            const fresh = Boolean(won) && justWon(l.from);
            const times = lineTimes(l.pts);
            const race = { duration: T.lineS, delay: T.impactS, ease: 'linear' };
            return (
              <g key={l.id}>
                <motion.path
                  className="pj-br__line"
                  data-line={l.id}
                  data-state="open"
                  d={l.d}
                  initial={introFly ? { pathLength: 0 } : false}
                  animate={waiting ? { pathLength: 0 } : { pathLength: 1, transition: { duration: 0.5, delay: introFly ? 0.8 + 0.12 * (m?.round ?? 0) : 0, ease: EASE.wipe } }}
                />
                {won && fresh && (
                  // The trail: a wide band of the winner's colour behind the racing light, gone once it has landed.
                  <motion.path
                    key={`trail:${l.id}:${won}`}
                    className="pj-br__trail"
                    d={l.d}
                    style={{ stroke: inkOf(won).fill }}
                    initial={{ pathLength: 0, opacity: 0.55 }}
                    animate={{ pathLength: 1, opacity: [0.55, 0.55, 0], transition: { pathLength: race, opacity: { duration: T.impactS + T.lineS + 0.7, ease: 'linear', times: [0, 0.7, 1] } } }}
                  />
                )}
                {won && (
                  <motion.path
                    key={`${l.id}:${won}`}
                    className="pj-br__line"
                    data-line={l.id}
                    data-state="won"
                    d={l.d}
                    style={{ stroke: inkOf(won).fill }}
                    initial={fresh ? { pathLength: 0 } : false}
                    animate={{ pathLength: 1, transition: race }}
                  />
                )}
                {won && fresh && (
                  <motion.circle
                    key={`light:${l.id}:${won}`}
                    className="pj-br__light"
                    r="0.85"
                    style={{ stroke: inkOf(won).fill }}
                    initial={{ cx: l.pts[0][0], cy: l.pts[0][1], opacity: 0 }}
                    animate={{
                      cx: l.pts.map((p) => p[0]), cy: l.pts.map((p) => p[1]), opacity: [0, 1, 1, 0],
                      transition: { cx: { ...race, times }, cy: { ...race, times }, opacity: { duration: T.impactS + T.lineS + 0.15, ease: 'linear', times: [0, T.impactS / (T.impactS + T.lineS + 0.15), (T.impactS + T.lineS) / (T.impactS + T.lineS + 0.15), 1] } },
                    }}
                  />
                )}
              </g>
            );
          })}
        </svg>

        {matches.map((m) => {
          const b = layout.boxes[m.id];
          const state = m.winner && !m.bye ? 'done' : m.ready ? (cur?.id === m.id ? 'now' : 'ready') : 'wait';
          const delay = still ? 0 : m.round * T.enterRoundStaggerS + m.index * T.enterMatchStaggerS;
          const now = cur?.id === m.id;
          return (
            <motion.div
              key={m.id}
              className="pj-br__match"
              data-match={m.id}
              data-state={state}
              data-current={now ? '1' : undefined}
              data-champion={champion && !m.third && m.round === view.roundCount - 1 ? '1' : undefined}
              style={{ left: `${b.x}%`, top: `${(b.y / BRACKET_FRAME.h) * 100}%`, width: `${b.w}%`, height: `${(b.h / BRACKET_FRAME.h) * 100}%` }}
              initial={still || introFly ? false : { opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1, transition: { duration: T.enterS, delay, ease: EASE.settle } }}
            >
              {row(m, 'a', b, order++)}
              {row(m, 'b', b, order++)}
              {now && !waiting && <span className="pj-br__vs" aria-hidden="true">VS</span>}
            </motion.div>
          );
        })}

        {/* Sparks: off a match as it is decided, and off the slot its winner slams into. */}
        {!still && seen.won.map((w) => {
          const from = layout.boxes[w.match];
          const line = layout.lines.find((l) => l.from === w.match);
          const to = line ? layout.boxes[line.to] : null;
          const next = to ? matches.find((x) => x.id === line.to) : null;
          const big = w.team === champion && w.match !== 'third';
          return (
            <React.Fragment key={`${w.match}:${w.team}`}>
              <Burst x={from.cx} y={from.cy} color={inkOf(w.team).fill} u={u} big={big} />
              {to && next && <Burst {...rowAt(to, next.a === w.team ? 'a' : 'b')} color={inkOf(w.team).fill} u={u} delay={T.impactS + T.travelS} />}
            </React.Fragment>
          );
        })}

        <AnimatePresence>
          {phase === 'crowned' && champion && (
            <motion.div
              key="crown"
              className="pj-br__crown"
              style={{ ...colourOf(champion), left: `${finalBox.cx}%`, top: `${((finalBox.y - 5.2) / BRACKET_FRAME.h) * 100}%` }}
              initial={still ? false : { opacity: 0, scale: 3, rotate: -8 }}
              animate={{ opacity: 1, scale: still ? 1 : [3, 0.88, 1.08, 1], rotate: 0, transition: { duration: T.crownS, ease: EASE.pop } }}
            >
              Champion
            </motion.div>
          )}
        </AnimatePresence>
        {phase === 'crowned' && champion && !still && <Burst x={finalBox.cx} y={finalBox.y - 3.6} color={inkOf(champion).fill} u={u} delay={T.crownS * 0.5} big />}
      </motion.div>

      {/* The wall's white flash: a round's name landing, the final's hit. */}
      {!still && jolt.flash > 0 && (
        <motion.div key={`flash-${jolt.flash}`} className="pj-take__flash pj-br__wallflash" aria-hidden="true" initial={{ opacity: 0.75 }} animate={{ opacity: 0, transition: { duration: 0.5, ease: 'easeOut' } }} />
      )}

      <AnimatePresence>
        {reveal && (
          <motion.div
            key={reveal.key}
            className="pj-br__reveal"
            data-kind={reveal.kind}
            style={{ '--club': club?.color, '--club-deep': club?.deep }}
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.12 } }}
            exit={{ opacity: 0, transition: { duration: 0.3, delay: 0.2 } }}
          >
            <motion.div
              className="pj-br__band"
              initial={{ clipPath: 'polygon(0% 50%, 100% 50%, 100% 50%, 0% 50%)' }}
              animate={{ clipPath: 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)', transition: { duration: 0.26, ease: EASE.wipe } }}
              exit={{ clipPath: 'polygon(100% 0%, 100% 0%, 100% 100%, 100% 100%)', transition: { duration: 0.32, ease: EASE.wipe } }}
            >
              <motion.div
                className="pj-take__rays pj-br__rays"
                data-strong="1"
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: [0, 1.25, 1.1], opacity: [0, 1, 0.8], rotate: [0, reveal.kind === 'final' ? 80 : 45], transition: { duration: (reveal.kind === 'final' ? T.revealFinalMs : T.revealMs) / 1000, ease: 'easeOut' } }}
              />
              <motion.span className="pj-br__kick" initial={{ opacity: 0, y: -1.5 * u }} animate={{ opacity: 1, y: 0, transition: { delay: 0.12, duration: 0.25 } }}>
                {SCORE_CLUB_WORDS[view.club]} bracket
              </motion.span>
              <motion.span
                className="pj-br__word"
                data-long={reveal.label.length > 8 ? '1' : undefined}
                initial={{ scale: 3.2, opacity: 0, rotate: -5 }}
                animate={{ scale: [3.2, 0.88, 1.06, 1], opacity: [0, 1, 1, 1], rotate: [-5, 0, 0, 0], transition: { duration: 0.6, times: [0, 0.45, 0.72, 1] } }}
              >
                {reveal.label}
              </motion.span>
              {reveal.kind !== 'round' && reveal.a && reveal.b && (
                <div className="pj-br__versus">
                  <motion.span className="pj-br__side" style={colourOf(reveal.a)} initial={{ x: -60 * u, opacity: 0 }} animate={{ x: 0, opacity: 1, transition: { delay: 0.45, type: 'spring', stiffness: 300, damping: 22 } }}>{SCORE_TEAM_WORDS[reveal.a]}</motion.span>
                  <motion.span className="pj-br__versus-vs" initial={{ scale: 0 }} animate={{ scale: 1, transition: { delay: 0.7, duration: 0.3, ease: EASE.pop } }}>VS</motion.span>
                  <motion.span className="pj-br__side" style={colourOf(reveal.b)} initial={{ x: 60 * u, opacity: 0 }} animate={{ x: 0, opacity: 1, transition: { delay: 0.45, type: 'spring', stiffness: 300, damping: 22 } }}>{SCORE_TEAM_WORDS[reveal.b]}</motion.span>
                </div>
              )}
              <Sparkles color="#FFFFFF" more={reveal.kind === 'final'} scale={0.7} />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {intro && !lowPower && (
          <motion.div
            key="intro"
            className="pj-gameon pj-br__intro"
            style={{ '--club': club?.color, '--club-deep': club?.deep }}
            // Carried in by the view's own wipe (the root); it wipes itself away.
            initial={false}
            animate={{ clipPath: 'inset(0 0% 0 0)' }}
            exit={{ clipPath: 'inset(0 0 0 100%)', transition: { duration: 0.32, ease: EASE.wipe } }}
            aria-hidden="true"
          >
            <motion.div
              className="pj-take__rays pj-gameon__rays"
              data-strong="1"
              initial={{ scale: 0, opacity: 0 }}
              animate={{ scale: [0, 1.25, 1.1], opacity: [0, 1, 0.75], rotate: [0, 60], transition: { duration: T.introMs / 1000, delay: 0.3, ease: 'easeOut' } }}
            />
            <motion.div
              className="pj-gameon__inner"
              animate={{ x: ['0vw', '0vw', '-1.6vw', '1.3vw', '-0.9vw', '0.5vw', '0vw'], y: ['0vw', '0vw', '0.8vw', '-0.6vw', '0.4vw', '-0.2vw', '0vw'], transition: { duration: 0.75, times: [0, 0.38, 0.5, 0.62, 0.74, 0.86, 1] } }}
            >
              <motion.span className="pj-gameon__club" initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0, transition: { delay: 0.18, duration: 0.3 } }}>{club?.name ?? SCORE_CLUB_WORDS[view.club]}</motion.span>
              <motion.span
                className="pj-gameon__word"
                initial={{ scale: 2.8, opacity: 0 }}
                animate={{ scale: [2.8, 0.9, 1.05, 1], opacity: [0, 1, 1, 1], transition: { delay: 0.22, duration: 0.6, times: [0, 0.45, 0.72, 1] } }}
              >
                Bracket!
              </motion.span>
              <motion.span
                className="pj-br__stamp"
                initial={{ scale: 2.4, opacity: 0, rotate: -9 }}
                animate={{ scale: [2.4, 0.9, 1.06, 1], opacity: [0, 1, 1, 1], rotate: [-9, -3, -3, -3], transition: { delay: 0.95, duration: 0.4, times: [0, 0.5, 0.78, 1] } }}
              >
                {view.rounds[cur && !cur.third ? cur.round : 0].label}
              </motion.span>
            </motion.div>
            <Sparkles color="#FFFFFF" more />
            <motion.div className="pj-take__flash" initial={{ opacity: 0 }} animate={{ opacity: [0, 0, 0.65, 0], transition: { duration: 0.75, times: [0, 0.38, 0.45, 1] } }} />
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {film && (renderChampion
          ? renderChampion({ champion: film.champion, club: film.club, teams: film.teams, scores: film.scores, night, still, sounds })
          : (
            <FinaleFilm
              key={`champion-${view.id}`}
              club={film.club}
              teams={film.teams}
              scores={film.scores}
              night={night}
              still={still}
              sounds={sounds}
              film={BRACKET_FILM}
              headline={`${SCORE_TEAM_WORDS[film.champion]}\nCHAMPIONS!`}
              kicker={`${SCORE_CLUB_WORDS[film.club]} bracket · Champions`}
              hideScores
            />
          ))}
      </AnimatePresence>
    </motion.div>
  );
};
