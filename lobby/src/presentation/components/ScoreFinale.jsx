import React from 'react';
import { BackwardsContext } from '../../hooks/useBackwards.js';
import { backwardsText } from '../../../../shared/backwards.js';
import { motion } from 'framer-motion';
import { SCORE_CLUB_WORDS, SCORE_TEAMS, SCORE_TEAM_COLORS, SCORE_TEAM_WORDS, winnerOf } from '../../../../shared/scoreboard.js';
import { EASE } from '../lib/motion-tokens.js';

/** Off the wall: a slanted edge sweeping to the right (as the winner film leaves). */
const WIPE_ON = 'polygon(-8% 0%, 112% 0%, 112% 100%, -16% 100%)';
const WIPE_OFF = 'polygon(120% 0%, 140% 0%, 140% 100%, 112% 100%)';

/**
 * The winner (owner 2026-11-05: "Winner, then schedule"; ties "Share the win"):
 * after End, or a switch to another club, the winning team's colour floods the
 * wall with "<TEAM> WINS!" over the four final scores, the winner's plate
 * lifted and keylined; a tie splits the wall into the tied teams' colours with
 * "IT'S A TIE!". Held FINALE_MS (the caller's timer) over whatever comes next.
 *
 * In: the colour bursts out of the middle; `covered` = the wall is already that colour
 * (the winner film's cover, when the film could not play), so it starts full, no seam.
 * Out: it sweeps off to the right on a slant onto whatever is next (owner 2026-11-15: transitions "epic and smooth").
 *
 * @param {{ club: string, scores: Record<string, number>, teams?: readonly string[], still: boolean, covered?: boolean, kicker?: string, hideScores?: boolean, headline?: string }} props
 */
export const ScoreFinale = ({ club, scores, teams: playing = SCORE_TEAMS, still, covered = false, kicker, hideScores = false, headline }) => {
  // Backwards Night (owner 2026-11-23): every score shows a minus sign.
  const minus = React.useContext(BackwardsContext);
  const w = winnerOf(scores, playing);
  const teams = w.teams.length ? w.teams : playing.slice(0, 1);
  const ink = !w.tie && SCORE_TEAM_COLORS[teams[0]].ink !== '#FFFFFF' ? 'ink' : 'white';
  // A bracket's champion brings its own words ("RED" over "CHAMPIONS!").
  // On Backwards Night the words are spelled backwards, as FinaleFilm does.
  const headText = headline ?? (w.tie ? "IT'S A TIE!" : `${SCORE_TEAM_WORDS[teams[0]]} WINS!`);
  const lines = (minus ? backwardsText(headText) : headText).split('\n');
  const head = lines.join(' ');
  return (
    <motion.div
      className="pj-finale"
      data-ink={ink}
      data-winners={w.teams.join(' ')}
      role="status"
      aria-label={`${SCORE_CLUB_WORDS[club]} final: ${head}`}
      initial={still ? { opacity: 1 } : { clipPath: covered ? 'circle(150% at 50% 50%)' : 'circle(0% at 50% 50%)' }}
      animate={{ clipPath: 'circle(150% at 50% 50%)', opacity: 1, transition: still ? { duration: 0 } : { duration: 0.64, ease: EASE.wipe } }}
      exit={still ? { opacity: 0, transition: { duration: 0 } } : { clipPath: [WIPE_ON, WIPE_OFF], transition: { duration: 0.55, ease: EASE.wipe } }}
    >
      <div className="pj-finale__field" aria-hidden="true">
        {teams.map((t) => (
          <span key={t} style={{ background: SCORE_TEAM_COLORS[t].fill }} />
        ))}
      </div>
      <div className="pj-frame pj-finale__frame">
        <motion.p
          className="pj-finale__kick"
          initial={still ? false : { opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0, transition: { delay: 0.35, duration: 0.4, ease: EASE.settle } }}
        >
          {kicker ?? `${SCORE_CLUB_WORDS[club]} · Final`}
        </motion.p>
        <motion.p
          className="pj-finale__head"
          data-lines={lines.length > 1 ? lines.length : undefined}
          style={{ '--offset': w.tie ? '#231F20' : ink === 'ink' ? '#FFFFFF' : SCORE_TEAM_COLORS[teams[0]].deep }}
          initial={still ? false : { scale: 2.2, opacity: 0 }}
          animate={still ? undefined : { scale: [2.2, 0.92, 1.03, 1], scaleY: [1, 1, 0.92, 1], opacity: [0, 1, 1, 1], transition: { duration: 0.75, times: [0, 0.5, 0.75, 1], delay: 0.45 } }}
        >
          {lines.map((l, i) => <React.Fragment key={i}>{i > 0 && <br />}{l}</React.Fragment>)}
        </motion.p>
        {!hideScores && <div className="pj-finale__row">
          {playing.map((t, i) => {
            const c = SCORE_TEAM_COLORS[t];
            const won = w.teams.includes(t);
            return (
              <motion.div
                key={t}
                className="pj-finale__chip"
                data-won={won ? '1' : '0'}
                style={{ '--team': c.fill, '--team-deep': c.deep, '--team-ink': c.ink }}
                initial={still ? false : { opacity: 0, y: 40 }}
                animate={{ opacity: 1, y: won ? -12 : 0, transition: { delay: 0.9 + i * 0.08, type: 'spring', stiffness: 320, damping: 20 } }}
              >
                <span className="pj-finale__name">{SCORE_TEAM_WORDS[t]}</span>
                <span className="pj-finale__num">{minus ? `-${scores[t]}` : scores[t]}</span>
              </motion.div>
            );
          })}
        </div>}
      </div>
    </motion.div>
  );
};
