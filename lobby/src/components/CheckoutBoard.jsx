import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { M } from '../lib/motion.jsx';
import { DUR, EASE } from '../lib/brand.js';
import { FOOT_HOLD, holdThenLand } from '../lib/lobbyMotion.js';
import { getAllClubs, getClubPalette } from '../lib/clubs.js';
import {
  FOOT_BOX_U, FOOT_FLOOR_PX, OVERLAY, fitFoot, footGrows, footRange, footTop, moreLabel, nameChipSeat, waitingLabel,
} from '../lib/overlayFit.js';
import { measureInk } from '../lib/lobbyFrame.js';
import { useFontsReady } from '../hooks/useFontsReady.js';
import {
  BOARD_ANONYMOUS,
  BOARD_EMPTY,
  BOARD_NAMES,
  BOARD_STALE,
  groupByClub,
} from '../lib/checkoutBoard.js';

// Who is still waiting to be picked up.
//
// All of the "should this be visible at all" judgement lives in
// src/lib/checkoutBoard.js as a pure, heavily-tested function — this component
// only renders the decision it is handed. That split is deliberate: the
// visibility rules are the safety-relevant part of this feature, and they should
// not be tangled up with JSX.
//
// The wording here matters as much as the logic. The list comes from whether
// volunteers PERFORMED checkout in TwoTimTwo, not from whether children actually
// left, so it can be freshly and confidently wrong during a pickup rush. Every
// string below is chosen so a volunteer reads it as "who has not been checked
// out yet" and never as "the building is clear" — because acting on the second
// meaning when the first is what we know is how a child gets left behind.
//
// The look (rebrand stage 4b-2) is the kit's card, the printer dashboard's: a
// white card with a hard offset shadow and a solid house-blue block carrying its
// title at the left end, the count in Paytone One. WHERE it goes is always the foot (src/lib/overlayFit.js
// OVERLAY.foot, boardPlacement): the strip under the copy's lowest line, from
// the left gutter to the corner chip, the first-run card's seat. The slides above it
// carry on as normal (owner, 2026-10-07: "The still remaining kids list should
// just take the bottom of the screen. It shouldn't take over all of the
// announcements."; until then a live list at pickup time took the middle and
// the copy stepped aside behind it).
//
//  - A names board fills the strip: the tab at the left end with its title,
//    then every club's plate (its white mark, "N waiting") followed by its
//    names as chips in its colour, alphabetical, in one run that wraps across
//    the strip (fitFoot sizes the chips to the strip's measured box). Where
//    even the smallest chips cannot hold everyone, a club's last names stand
//    behind a "+N more" chip; its plate still says the whole number.
//    (Owner, 2026-10-08: the "not checked out yet · N labels printed tonight"
//    line under the title is gone; each plate's "N waiting" says the count.)
//  - A stale or empty board, or the anonymous line, is a one-line card on the
//    strip's floor, in the same words. The empty board has no title: "Still to
//    be picked up" beside "Everyone has been checked out" contradicts itself.
//
// It only ever shows at pickup time (from 7:30 pm by itself, since 2026-10-08:
// checkoutBoard.js decideBoard), so there is no longer a count-line-only
// version of a names board for the program hours.

/**
 * The fit's box when the strip has not been measured (no layout: jsdom, or a
 * frame before the ResizeObserver's first answer), in u: the run's room on a
 * 1920x1080 screen (the strip, 75u x 9.45u there, less the tab and the
 * card's padding; overlayFit.js FOOT_BOX_U), plus the grown strip's extra
 * height when the board is in its three-row mode.
 */
const FALLBACK = FOOT_BOX_U;

/** Every club's plate and names for the fit: the board's own grouping (the plate's mark where the club has one). */
function boardGroups(entries) {
  return groupByClub(entries || [], getAllClubs()).map((g) => ({ ...g, mark: Boolean(getClubPalette(g.club).logo) }));
}

/**
 * Whether the pickup board's strip is in its grown, three-row mode for these
 * entries (overlayFit.js footGrows): re-judged when the faces arrive, since
 * the names are measured in them. App asks it too, so the slide copy steps
 * up out of the strip's way on exactly the board's own answer.
 * @param {{firstName: string, club: string}[] | undefined} entries
 * @param {boolean} active  a names board is being shown
 */
export function useFootTall(entries, active) {
  const loads = useFontsReady();
  return useMemo(() => {
    void loads;
    return active && footGrows(boardGroups(entries));
  }, [entries, active, loads]);
}

/**
 * The run's own box, measured (px), while `active`: a ResizeObserver re-reads
 * it when the screen or the card changes and applies it before the frame is
 * painted (flushSync), as useTallerThan does. The box comes from the card's
 * grid, never from the chips in it, so a new fit never resizes it. Null
 * without layout.
 * @param {{ current: HTMLElement | null }} ref
 * @param {boolean} active
 * @returns {{ width: number, height: number } | null}
 */
function useRunBox(ref, active) {
  const [box, setBox] = useState(/** @type {{ width: number, height: number } | null} */ (null));
  useLayoutEffect(() => {
    const el = ref.current;
    if (!active || !el || typeof ResizeObserver === 'undefined') return undefined;
    const read = () => {
      const width = el.clientWidth;
      const height = el.clientHeight;
      setBox((old) => {
        if (!(width > 0 && height > 0)) return null;
        return old && old.width === width && old.height === height ? old : { width, height };
      });
    };
    // Read once now, before the first paint: waiting for the observer's first
    // answer left a slow machine (CI) a frame or more on the 1080p fallback,
    // whose chips overflow a 640x480 strip (2026-10-08).
    read();
    const ro = new ResizeObserver(() => flushSync(read));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, active]);
  return active ? box : null;
}

/**
 * @param {object} props
 * @param {{state: string, reason?: string, ageMin?: number}} props.decision
 * @param {{entries: {firstName: string, club: string}[], printed?: number}|null} props.checkout
 * @param {boolean} [props.calm] Panic/simplified mode — no entrance animation.
 *   OS-level reduced-motion is already handled globally by App's
 *   <MotionConfig reducedMotion="user">, so this only covers the operator's own
 *   "simplified mode" switch.
 * @param {boolean} [props.demo] a sample board (Settings' preview and demo):
 *   it says so on its card, so it can never pass for a real list
 * @param {boolean} [props.preview] drawn in Settings' miniature TV: no floor
 *   in px on the chips' size
 * @param {boolean} [props.grow] the strip may stand its third row (App's
 *   `room.footMayGrow`: only over ordinary slide copy that can refit)
 */
export default function CheckoutBoard({ decision, checkout, calm, demo = false, preview = false, grow = true }) {
  useFontsReady();
  const state = decision?.state;
  const shown = state === BOARD_NAMES || state === BOARD_ANONYMOUS
    || state === BOARD_EMPTY || state === BOARD_STALE;
  const listed = state === BOARD_NAMES;
  const runRef = useRef(/** @type {HTMLUListElement | null} */ (null));
  const box = useRunBox(runRef, listed);
  // The strip's third row (owner 2026-11-09), never in Settings' miniature TV.
  const long = useFootTall(checkout?.entries, listed && !preview);
  const tall = long && grow;
  // The browser's word, after the fit's: fitFoot predicts the wrap from
  // measured text, and a real screen can still wrap one chip more (CI's
  // 640x480 put five chips under the strip, 2026-10-08). While the run's
  // content stands taller than the run, one more name goes behind "+N more",
  // before the frame is painted. Starts again whenever the list or the box
  // changes.
  const [extra, setExtra] = useState({ key: '', n: 0 });
  const fitKey = listed
    ? `${box ? `${box.width}x${box.height}` : '-'}|${(checkout?.entries || []).map((e) => `${e.club}/${e.firstName}`).join(',')}`
    : '';
  const extraN = extra.key === fitKey ? extra.n : 0;
  // A club's mark that arrives after the render widens its plate, and the
  // browser may then wrap one chip more with no render to notice it (Chrome
  // 149 draws each chip a pixel or so wider than the fit measures: CI,
  // 2026-11-10). Each mark's load draws again, so the check below runs.
  const [, setMarks] = useState(0);
  const markLoaded = () => setMarks((n) => n + 1);
  // No dependency list on purpose: the check has to run after EVERY render,
  // including the one useFontsReady makes when the faces arrive, and it stops
  // by itself (it only acts while the run overflows).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = runRef.current;
    if (!listed || !el) return;
    const over = el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;
    if (over && extraN < (checkout?.entries?.length || 0)) {
      setExtra({ key: fitKey, n: extraN + 1 });
    }
  });
  if (!shown) return null;

  const entries = checkout?.entries || [];
  const clubs = listed
    ? boardGroups(entries).map((g) => ({ ...g, palette: getClubPalette(g.club) }))
    : [];
  let fit = null;
  let nameSize;
  if (listed && box) {
    // Measured, in px: the chips' range from the run's height (footRange),
    // with a floor a lobby can read, except in Settings' miniature TV.
    const range = footRange(box.height, preview ? 0 : FOOT_FLOOR_PX, tall ? 3 : 2, tall ? box.height * FOOT_BOX_U.height / (FOOT_BOX_U.height + OVERLAY.footTall.extra) : box.height);
    fit = fitFoot(clubs, { ...box, ...range, step: 0.25 });
    // The browser's correction (above): each extra name comes off the club
    // with the most still showing, as fitFoot's own overflow does.
    if (extraN) {
      const hidden = [...fit.hidden];
      for (let k = 0; k < extraN; k++) {
        let pick = -1;
        clubs.forEach((g, i) => {
          const left = g.names.length - (hidden[i] || 0);
          if (left > 0 && (pick === -1 || left >= clubs[pick].names.length - (hidden[pick] || 0))) pick = i;
        });
        if (pick === -1) break;
        hidden[pick] = (hidden[pick] || 0) + 1;
      }
      fit = { ...fit, hidden };
    }
    nameSize = `${fit.size}px`;
  } else if (listed) {
    const height = FALLBACK.height + (tall ? OVERLAY.footTall.extra : 0);
    fit = fitFoot(clubs, { width: FALLBACK.width, height, ...footRange(height, 0, tall ? 3 : 2, FALLBACK.height), step: 0.01 });
    nameSize = `calc(${fit.size} * var(--u))`;
  }

  const anim = calm
    ? {}
    : {
        // A beat after a "has checked out" banner starts to sink, the card
        // rises; handing the foot TO a banner, it sinks and fades under it
        // (App keeps it for that only while names may still be shown).
        ...holdThenLand(FOOT_HOLD, DUR.settle, { opacity: 0, y: '6%', scale: 0.96 }, { opacity: 1, y: '0%', scale: 1 }, EASE.settle),
        exit: { opacity: 0, y: '8%', transition: { duration: DUR.exit, ease: EASE.exit } },
      };

  const tab = (/** @type {import('react').ReactNode} */ more = null) => (
    <div className="checkout-tab">
      <h2 className="checkout-title">Still to be picked up</h2>
      {more}
    </div>
  );
  const demoTag = demo && <span className="checkout-demo">Demo · sample names</span>;
  return (
    // Keyed on what it shows, so moving between the one line and the list
    // lands the card afresh rather than stretching it across the strip.
    <div
      key={listed ? 'list' : 'line'}
      className={`checkout-region${tall ? ' checkout-region--tall' : ''}`}
      // The grown strip starts footTop(true) u down the 16:9 box (the one
      // table, OVERLAY); app.css reads it, the ordinary strip keeps its own.
      style={tall ? { '--foot-top': `calc(50% + ${footTop(true) - 28.125} * var(--u))` } : undefined}
    >
      <M.section
        className={`checkout-board ${state} checkout-board--${listed ? 'list' : 'line'}${demo ? ' checkout-board--demo' : ''}`}
        aria-live="polite"
        style={listed ? { '--name-size': nameSize } : undefined}
        {...anim}
      >
        {listed ? (
          <>
            {/* The tab is its title alone (and the demo's tag), so the run
                has the strip's whole height. */}
            {tab(demo ? <div className="checkout-meta">{demoTag}</div> : null)}
            <ul className="checkout-run" ref={runRef}>
              {/* Every club in one run, youngest to oldest, each led by its
                  own plate (its white mark and how many are waiting) so a
                  parent finds their child's club at a glance, then each name
                  a chip in the club's colour, alphabetical. Quiet, no
                  springs: this is a reference list a volunteer scans. */}
              {clubs.map((g, i) => {
                const hidden = fit.hidden[i] || 0;
                const names = hidden ? g.names.slice(0, g.names.length - hidden) : g.names;
                return (
                  <li
                    key={g.club}
                    className="checkout-club"
                    style={{ '--club': g.palette.plate || g.palette.primary, '--club-deep': g.palette.deep || g.palette.primary }}
                  >
                    <span className="checkout-plate">
                      {g.mark
                        ? <img className="checkout-plate__mark" src={g.palette.logo} alt={g.palette.name || g.club} draggable="false" onLoad={markLoaded} />
                        : <span className="checkout-plate__name">{g.club}</span>}
                      <span className="checkout-plate__count">{waitingLabel(g.names.length)}</span>
                    </span>
                    <span className="checkout-names">
                      {names.map((name, j) => (
                        // A real separator between chips, so the list still
                        // reads (and copies) as "Demo Kid · Sample Star".
                        <span key={`${name}-${j}`} className="checkout-name">
                          {j ? <span className="checkout-sep"> · </span> : null}
                          <NameChip name={name} />
                        </span>
                      ))}
                      {hidden > 0 && (
                        <span className="checkout-name">
                          {names.length ? <span className="checkout-sep"> · </span> : null}
                          <span className="checkout-more">{moreLabel(hidden)}</span>
                        </span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        ) : (
          <>
            {state !== BOARD_EMPTY && tab()}
            {demoTag}

            {state === BOARD_EMPTY && (
              <p className="checkout-line good">
                Everyone has been checked out. Thanks for a great night!
              </p>
            )}

            {state === BOARD_ANONYMOUS && (
              // Deliberately no names and no exact number. At this point in the
              // evening a count of one or two, on a public wall, is a statement about
              // specific unattended children — and their first names were already on
              // this same screen earlier tonight.
              <p className="checkout-line">
                Almost everyone has been picked up. Please see the check-in desk.
              </p>
            )}

            {state === BOARD_STALE && (
              <p className="checkout-line warn">
                This list stopped updating about {decision.ageMin} min ago
                {' '}— please check with the check-in desk rather than relying on it.
              </p>
            )}
          </>
        )}
      </M.section>
    </div>
  );
}

/**
 * One name on the board, in its club's colour. A capital that carries a tall
 * mark ("Élodie", "Ấn") sits just low enough in its pill that the mark stays
 * on it (overlayFit.js nameChipSeat, from the name's measured ink); a plain
 * name sits where it always did.
 * @param {{ name: string }} props
 */
function NameChip({ name }) {
  const seat = nameChipSeat(measureInk(name, 'shout'));
  return (
    <span className="checkout-name__chip" style={seat ? { '--seat': `${seat}em` } : undefined}>{name}</span>
  );
}
