import React, { useContext, useEffect, useRef } from 'react';
import { MS, asWaapi } from '../../../../shared/joy.js';
import { BackwardsContext } from '../../hooks/useBackwards.js';
import { currentTime } from '../hooks/useClock.js';
import { joy } from '../hooks/useJoy.js';
import { isLowPower } from '../hooks/useLowPower.js';
import { cutPaper, isTonight, letterHop, wallAround } from '../lib/bigPaper.js';
import { CLUB_ORDER } from '../lib/kit.js';
import { EASE } from '../lib/motion-tokens.js';
import { effectiveScheduleConfig } from '../lib/scheduleOverlay.js';
import markBacks from '../lib/markBacks.json';

const ID = 'big-paper';
const SVG = 'http://www.w3.org/2000/svg';
const px = (/** @type {number} */ n) => `${n.toFixed(2)}px`;
const bezier = (/** @type {number[]} */ c) => `cubic-bezier(${c.join(', ')})`;

const add = (/** @type {Element} */ parent, /** @type {Partial<CSSStyleDeclaration>} */ style) => {
  const el = document.createElement('div');
  Object.assign(el.style, { position: 'absolute', ...style });
  parent.append(el);
  return el;
};

/**
 * The club marks are open line drawings, and paper going by would show through
 * them. So each stands on a solid black shape of its own outline, black on the
 * black wall (lib/markBacks.json, traced once from the marks; in the px of a
 * 1920 wide wall, but only the shape counts). The marks are never touched.
 */
function drawBacks(/** @type {Element} */ layer, /** @type {Element[]} */ marks) {
  const at = layer.getBoundingClientRect();
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('style', 'position: absolute; inset: 0; width: 100%; height: 100%');
  marks.forEach((mark, i) => {
    // The last ones are still popping in: their middle is right already, and the page knows their width.
    const box = mark.getBoundingClientRect();
    const own = markBacks[CLUB_ORDER[i]];
    const k = parseFloat(getComputedStyle(mark).width) / own.w;
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', own.d);
    path.setAttribute('transform', `translate(${box.left + box.width / 2 - at.left - (own.w * k) / 2} ${box.top + box.height / 2 - at.top - (own.h * k) / 2}) scale(${k})`);
    svg.append(path);
  });
  layer.append(svg);
  return svg;
}

/**
 * Big paper at six o'clock (joy.md, move 4): the numbers are lib/bigPaper.js.
 * It lies under the welcome's words and club marks (put it before their
 * `.pj-frame`), begins `after` seconds in with WELCOME sinking, plays once a
 * night, and everything it put on the wall is gone again when it is over.
 * Whenever it does not play, the welcome is simply finished as it stands.
 * @param {{ after: number }} props
 */
export const BigPaper = ({ after }) => {
  const layer = useRef(/** @type {HTMLDivElement | null} */ (null));
  const backwards = useContext(BackwardsContext);
  const up = useRef(backwards); // Backwards Night: the paper falls up
  useEffect(() => { up.current = backwards; }, [backwards]);

  useEffect(() => {
    const host = /** @type {HTMLDivElement} */ (layer.current);
    const welcome = /** @type {HTMLElement} */ (host.parentElement);
    const cut = () => {
      const wall = isLowPower() ? null : wallAround(welcome.querySelector('.pj-frame'));
      return wall && cutPaper({ ...wall, up: up.current });
    };
    const start = () => {
      const stack = document.hidden ? null : cut(); // nobody would see it
      if (!stack) return;
      const letters = [...welcome.querySelectorAll('.pj-grand__letter')];
      /** @type {HTMLDivElement} */
      let pile;
      /** @type {import('../../../../shared/joy.js').Piece} */
      let piece;
      joy.offer({
        id: ID,
        place: 'sides',
        size: isTonight(currentTime(), effectiveScheduleConfig()) ? 'big' : 'small',
        ms: stack.ms + 50,
        play: (own) => {
          piece = own;
          pile = piece.keep(add(host, { inset: '0' }));
          pile.dataset.bigPaper = up.current ? 'up' : 'down';
          const run = (/** @type {Element} */ el, /** @type {ReturnType<typeof asWaapi>} */ { keyframes, options }) => piece.keep(el.animate(keyframes, options));
          for (const s of stack.sheets) {
            const sheet = add(pile, s.style);
            run(sheet, s.move);
            run(add(sheet, { inset: '0', borderRadius: s.round, background: s.front }), s.face);
            run(add(sheet, { inset: '0', borderRadius: s.round, background: s.back }), s.other);
          }
          piece.keep(drawBacks(host, [...welcome.querySelectorAll('.pj-grand__mark')]));
          letters.forEach((l, i) => run(l, asWaapi(letterHop(i), (n) => px(n * stack.u))));
        },
        // Cut short (a leader's flag, say): the paper fades and the letters stand up again.
        leave: () => {
          const how = { duration: MS.exit, fill: /** @type {FillMode} */ ('both') };
          piece.keep(pile.animate([{ opacity: 1 }, { opacity: 0 }], { ...how, easing: bezier(EASE.exit) }));
          for (const l of letters) piece.keep(l.animate([{ transform: getComputedStyle(l).transform }, { transform: 'none' }], { ...how, easing: bezier(EASE.settle) }));
        },
      });
    };
    // Cut already, in the last minutes of the countdown (CountdownView)? If not, now, before anything moves.
    const early = setTimeout(cut, 0);
    const go = setTimeout(start, after * 1000);
    const stop = () => joy.done(ID);
    window.addEventListener('resize', stop); // the paper was cut for the wall as it was
    return () => {
      clearTimeout(early);
      clearTimeout(go);
      window.removeEventListener('resize', stop);
      stop();
    };
  }, [after]);

  return <div ref={layer} className="pj-grand__paper" aria-hidden="true" />;
};
