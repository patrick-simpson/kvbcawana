import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CLUBS } from '../config.js';
import { FinaleFilm } from '../components/FinaleFilm.jsx';
import { useLowPower } from '../hooks/useLowPower.js';
import { EASE } from '../lib/motion-tokens.js';
import { pointSound } from '../lib/scoreSounds.js';
import { BRACKET_FRAME, bracketLayout } from '../lib/bracketLayout.js';
import { useFrameUnit } from './ScoringView.jsx';
import {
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
 * Every beat of the bracket's motion, in one table (owner 2026-12-02: "live game brackets";
 * the next pass makes this epic by changing these numbers and the hooks below, not the
 * layout). Seconds unless the name ends in Ms.
 *  - enter*: the tree arriving (a round's matches stagger in).
 *  - lineS: a winner's line drawing toward its next match; travelS: its plate riding along
 *    the line into the next match (they start together).
 *  - championDelayMs: after the last line lands, before the champion film starts.
 *  - crownS: the CHAMPION stamp landing on the tree after the film.
 */
export const BRACKET_TIMING = Object.freeze({
  enterS: 0.45,
  enterRoundStaggerS: 0.12,
  enterMatchStaggerS: 0.05,
  lineS: 0.8,
  travelS: 0.7,
  championDelayMs: 1700,
  crownS: 0.5,
});

/**
 * The bracket's phases, as `data-phase` on the view and the argument of `onPhase`:
 *  - `tree`:     matches are being played; nothing decided at the final.
 *  - `champion`: the final was just decided; its line is racing up (BRACKET_TIMING.championDelayMs).
 *  - `film`:     the champion film is playing over the tree (FINALE_MS).
 *  - `crowned`:  the finished tree with the champion stamped, until the leader ends the bracket
 *                (also the first phase of a screen that loads long after the final was decided).
 */
export const BRACKET_PHASES = Object.freeze(['tree', 'champion', 'film', 'crowned']);

/** The film plays only for a final this fresh (a screen that loads later just shows the finished tree). */
const isFresh = (bracket, now) => Boolean(bracket && bracket.at && now - bracket.at <= FINALE_FRESH_MS);

/**
 * The game bracket on the wall (owner 2026-12-02: "the projector shows a tournament tree
 * ... a leader taps the winner of each match on their phone; the winner's line races up the
 * tree; the champion gets a trophy film"). While a bracket runs for the club that is up, this
 * REPLACES the scoring plates (App decides; points still add up underneath and the plates
 * come back when the bracket is ended). The catalog's flat look: team plates in the kit
 * colours with a hard offset, flat lines, round labels in Londrina caps, the match to play
 * lit, decided matches dimmed.
 *
 * What moves (all `motion` from framer-motion, honest zero-animation = the finished tree):
 *  - the tree arrives round by round;
 *  - a decided match's winning line DRAWS in the winner's colour toward the next match while
 *    the winner's plate rides along it into its new slot (only for a change seen live: a
 *    screen that just loaded draws the finished state);
 *  - a quiet chime for the winner when the projector's sounds are on;
 *  - the champion: after BRACKET_TIMING.championDelayMs the EXISTING winner film plays
 *    (FinaleFilm, tonight's film, coloured for the champion; "CHAMPIONS" instead of the
 *    scores), then the tree stays with the champion stamped.
 *
 * Hooks for the animation pass:
 *  - `BRACKET_TIMING`, `BRACKET_PHASES`; `data-phase`, `data-round`, `data-current` on the root.
 *  - `onAdvance({ match, team, round, label, line, from, to })` when a winner is newly seen
 *    (a live change: not on load, not an undo). `line` is the line's id (`data-line`), `from`
 *    and `to` the two match boxes in projector units (bracketLayout), so a flourish can fly
 *    from one to the other.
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

  // What changed since the last render, found while rendering (the plates' pattern): a slot
  // that got a team, a match that got a winner, a champion that appeared.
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
  const [seen, setSeen] = useState(() => ({ sig, slots: slotsNow, decided: decidedNow, id: bracket?.id ?? 0, fresh: new Set(), won: /** @type {{match: string, team: string}[]} */ ([]) }));
  if (seen.sig !== sig) {
    const same = seen.id === (bracket?.id ?? 0);
    const fresh = new Set();
    const won = [];
    if (same) {
      for (const k of Object.keys(slotsNow)) if (slotsNow[k] && seen.slots[k] !== slotsNow[k]) fresh.add(k);
      for (const m of Object.keys(decidedNow)) if (decidedNow[m] && !seen.decided[m]) won.push({ match: m, team: decidedNow[m] });
    }
    setSeen({ sig, slots: slotsNow, decided: decidedNow, id: bracket?.id ?? 0, fresh, won });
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

  // The advance hook and its chime, once per newly seen winner.
  const layout = view ? bracketLayout(view) : null;
  useEffect(() => {
    if (!view || !layout) return;
    for (const w of seen.won) {
      const line = layout.lines.find((l) => l.from === w.match);
      const round = layout.boxes[w.match]?.round ?? 0;
      onAdvance?.({
        match: w.match, team: w.team, round, label: view.rounds[round]?.label, line: line?.id, from: layout.boxes[w.match], to: line ? layout.boxes[line.to] : null,
      });
      if (!lowPower) pointSound(SCORE_TEAM_CHIMES[w.team], { force: sounds });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen.won]);

  if (!view || !layout) return null;
  const club = CLUBS[view.club];
  const inkOf = (t) => SCORE_TEAM_COLORS[t] || SCORE_TEAM_COLORS.blue;
  const colourOf = (t) => ({ '--team': inkOf(t).fill, '--team-deep': inkOf(t).deep, '--team-ink': inkOf(t).ink });
  const still = lowPower;
  const cur = view.current;
  const matches = [...view.rounds.flatMap((r) => r.matches), ...(view.thirdMatch ? [view.thirdMatch] : [])];

  /** One side of a match: the team's plate, a BYE, or a slot still waiting. */
  const row = (m, side, box) => {
    const t = side === 'a' ? m.a : m.b;
    const key = `${m.id}:${side}`;
    const state = !t ? (m.bye ? 'bye' : 'empty') : m.winner === t ? 'won' : m.winner ? 'lost' : 'open';
    // A plate that just arrived rides in along its line from the match it won.
    const from = m.round > 0 && !m.third ? layout.boxes[view.rounds[m.round - 1].matches[m.index * 2 + (side === 'a' ? 0 : 1)]?.id] : null;
    const rides = !still && t && from && seen.fresh.has(key);
    return (
      <motion.div
        key={`${key}:${t || ''}`}
        className="pj-br__row"
        data-team={t || undefined}
        data-state={state}
        data-side={side}
        style={t ? colourOf(t) : undefined}
        initial={rides ? { x: (from.x - box.x) * u, y: (from.cy - box.cy) * u, opacity: 0.2, scale: 0.9 } : false}
        animate={{ x: 0, y: 0, opacity: state === 'lost' ? 0.38 : 1, scale: 1, transition: { duration: BRACKET_TIMING.travelS, ease: EASE.settle } }}
      >
        <span className="pj-br__name">{t ? SCORE_TEAM_WORDS[t] : state === 'bye' ? 'BYE' : ''}</span>
      </motion.div>
    );
  };

  return (
    <motion.div
      className="w-full h-full relative overflow-hidden"
      style={{ background: '#000000' }}
      data-bracket={view.club}
      data-phase={phase}
      data-round={cur ? (cur.third ? 'third' : cur.round) : undefined}
      data-current={cur?.id}
      data-still={still ? '1' : '0'}
      initial={still ? false : { clipPath: 'inset(0 100% 0 0)' }}
      animate={{ clipPath: 'inset(0 0% 0 0)', transition: { duration: 0.32, ease: EASE.wipe } }}
    >
      <div className="pj-frame pj-br" data-big={view.roundCount <= 2 ? '1' : undefined} style={{ '--club': club?.color }}>
        <div className="pj-br__head">
          <span className="pj-br__title">{SCORE_CLUB_WORDS[view.club]} bracket</span>
          <span className="pj-br__now" data-champion={champion ? '1' : '0'}>
            {champion ? `${SCORE_TEAM_WORDS[champion]} wins the bracket` : cur ? cur.third ? 'Third place' : cur.round === view.roundCount - 1 ? 'The final' : `Now: ${view.rounds[cur.round].label.toLowerCase()}` : ''}
          </span>
        </div>

        {layout.heads.map((h) => (
          <span key={h.round} className="pj-br__round" style={{ left: `${h.x}%`, top: `${(h.y / BRACKET_FRAME.h) * 100}%` }} data-final={h.round === view.roundCount - 1 ? '1' : '0'}>{h.label}</span>
        ))}
        {layout.thirdHead && <span className="pj-br__round" style={{ left: `${layout.thirdHead.x}%`, top: `${(layout.thirdHead.y / BRACKET_FRAME.h) * 100}%` }}>THIRD PLACE</span>}

        <svg className="pj-br__lines" viewBox={`0 0 ${BRACKET_FRAME.w} ${BRACKET_FRAME.h}`} aria-hidden="true">
          {layout.lines.map((l) => {
            const m = matches.find((x) => x.id === l.from);
            const won = m?.winner;
            const fresh = !still && won && seen.won.some((w) => w.match === l.from);
            return (
              <g key={l.id}>
                <path className="pj-br__line" data-line={l.id} data-state="open" d={l.d} />
                {won && (
                  <motion.path
                    key={`${l.id}:${won}`}
                    className="pj-br__line"
                    data-line={l.id}
                    data-state="won"
                    d={l.d}
                    style={{ stroke: inkOf(won).fill }}
                    initial={fresh ? { pathLength: 0 } : false}
                    animate={{ pathLength: 1, transition: { duration: BRACKET_TIMING.lineS, ease: EASE.wipe } }}
                  />
                )}
              </g>
            );
          })}
        </svg>

        {matches.map((m) => {
          const b = layout.boxes[m.id];
          const state = m.winner && !m.bye ? 'done' : m.ready ? (cur?.id === m.id ? 'now' : 'ready') : 'wait';
          const delay = still ? 0 : m.round * BRACKET_TIMING.enterRoundStaggerS + m.index * BRACKET_TIMING.enterMatchStaggerS;
          return (
            <motion.div
              key={m.id}
              className="pj-br__match"
              data-match={m.id}
              data-state={state}
              data-current={cur?.id === m.id ? '1' : undefined}
              data-champion={champion && !m.third && m.round === view.roundCount - 1 ? '1' : undefined}
              style={{ left: `${b.x}%`, top: `${(b.y / BRACKET_FRAME.h) * 100}%`, width: `${b.w}%`, height: `${(b.h / BRACKET_FRAME.h) * 100}%` }}
              initial={still ? false : { opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1, transition: { duration: BRACKET_TIMING.enterS, delay, ease: EASE.settle } }}
            >
              {row(m, 'a', b)}
              {row(m, 'b', b)}
            </motion.div>
          );
        })}

        <AnimatePresence>
          {phase === 'crowned' && champion && (
            <motion.div
              key="crown"
              className="pj-br__crown"
              style={{ ...colourOf(champion), left: `${layout.boxes[view.rounds[view.roundCount - 1].matches[0].id].cx}%`, top: `${((layout.boxes[view.rounds[view.roundCount - 1].matches[0].id].y - 5.2) / BRACKET_FRAME.h) * 100}%` }}
              initial={still ? false : { opacity: 0, scale: 2.2, rotate: -6 }}
              animate={{ opacity: 1, scale: 1, rotate: 0, transition: { duration: BRACKET_TIMING.crownS, ease: EASE.pop } }}
            >
              Champion
            </motion.div>
          )}
        </AnimatePresence>
      </div>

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
              kicker={`${SCORE_CLUB_WORDS[film.club]} bracket · Champions`}
              hideScores
            />
          ))}
      </AnimatePresence>
    </motion.div>
  );
};

