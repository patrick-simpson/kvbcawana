import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { asWaapi, createCount, tip, tipPlate } from '../../../../shared/joy.js';
import { SHOUT_BOX, inkEm, measureEm } from '../lib/chip.js';
import { joy } from '../hooks/useJoy.js';
import { StepChip } from './StepChip.jsx';

/** How dark a side of the block gets as it comes up, and how light as it goes over the top. */
const SHADE = { dark: 0.3, light: 0.16 };
/** Too faint to see, but drawn: the graphics chip is ready before the shading starts. */
const FAINT = 0.004;
/** A digit's side of the block, in cap heights. */
const SIDE = 1.24;
/** The digits that stay only make room for the new one: 100 in, 500 long. */
const MAKE_ROOM = { delay: 100, duration: 500, fill: /** @type {FillMode} */ ('both'), easing: 'cubic-bezier(.45, 0, .55, 1)' };

const px = (/** @type {number} */ n) => `${Math.round(n * 100) / 100}px`;
const div = (/** @type {Element} */ parent, /** @type {Partial<CSSStyleDeclaration>} */ style, text = '') => {
  const el = document.createElement('div');
  Object.assign(el.style, { position: 'absolute', whiteSpace: 'pre', ...style });
  el.textContent = text;
  parent.append(el);
  return el;
};

/** Where the chip draws each digit of its number, in the chip's own pixels. */
function digitsOf(/** @type {SVGTextElement} */ text, /** @type {HTMLElement} */ chip) {
  const c = /** @type {DOMMatrix} */ (text.getScreenCTM());
  const at = chip.getBoundingClientRect();
  const k = at.width / parseFloat(getComputedStyle(chip).width) || 1; // the wall may still be settling in
  return [...(text.textContent ?? '')].map((ch, i) => {
    const e = text.getExtentOfChar(i);
    const w = (e.width * c.a) / k;
    const x = (e.x * c.a + c.e - at.left) / k;
    return { ch, x, w, middle: x + w / 2, y: (e.y * c.d + c.f - at.top) / k, h: (e.height * c.d) / k };
  });
}

/**
 * The turning copy over the chip's number (the new one is there already): flat
 * sides of a wooden block, drawn exactly where the chip draws its digits.
 * Everything is handed to `piece`, which takes it away at the end.
 * @param {HTMLElement} chip
 * @param {{ from: number, to: number, extraTurn: boolean, piece: import('../../../../shared/joy.js').Piece }} turn
 */
function turnOver(chip, { from, to, extraTurn, piece }) {
  const text = /** @type {SVGTextElement} */ (chip.querySelector('text:last-of-type'));
  const node = /** @type {Text} */ (text.firstChild);
  const is = digitsOf(text, chip);
  // Where the old number stood: asked of the chip itself, and put back before anybody sees it.
  const pinned = text.getAttribute('textLength') ?? '';
  /** @type {ReturnType<typeof digitsOf>} */
  let was;
  try {
    node.nodeValue = String(from);
    text.setAttribute('textLength', String(measureEm(String(from)) * Number(text.getAttribute('font-size'))));
    was = digitsOf(text, chip);
  } finally {
    node.nodeValue = String(to);
    text.setAttribute('textLength', pinned);
  }
  const d = is[0];
  const em = d.h / (SHOUT_BOX.ascent + SHOUT_BOX.descent);
  const cap = inkEm('H').ascent * em;
  const h = cap * SIDE;
  const middle = d.y + SHOUT_BOX.ascent * em - cap / 2;

  const copy = div(chip, { inset: '0', color: '#fff', textAlign: 'center', fontFamily: 'var(--font-display)', fontSize: px(em), lineHeight: px(d.h) });
  copy.setAttribute('aria-hidden', 'true');
  copy.dataset.tip = `${from}-${to}`;
  piece.keep(copy);
  const play = (/** @type {Element} */ el, /** @type {import('../../../../shared/joy.js').Track} */ track) => {
    const { keyframes, options } = asWaapi(track, px);
    piece.keep(el.animate(keyframes, options));
  };
  const plate = tipPlate(extraTurn);
  play(chip, plate);
  piece.keep(text.animate([{ opacity: 0 }, { opacity: 0 }], { duration: plate.dur, fill: 'both' }));

  const cells = tip({ from, to, extraTurn, h });
  for (let place = 0; place < Math.max(was.length, is.length); place += 1) {
    const old = was[was.length - 1 - place];
    const next = is[is.length - 1 - place];
    const cell = cells.find((c) => c.place === place);
    if (!cell) {
      const el = div(copy, { left: px(next.x - next.w / 2), width: px(next.w * 2), top: px(next.y), height: px(next.h) }, next.ch);
      piece.keep(el.animate([{ transform: `translateX(${px(old.middle - next.middle)})` }, { transform: 'translateX(0px)' }], MAKE_ROOM));
      continue;
    }
    cell.faces.forEach((face, i) => {
      if (!face.text) return; // 9 to 10: where no digit stood there is no side of a block either
      // Exactly as wide as its own digit, so it never touches the one next door.
      const home = i === 0 ? old ?? next : next ?? old;
      const side = div(copy, { left: px(home.x), width: px(home.w), top: px(middle - h / 2), height: px(h) });
      div(side, { left: '-50%', width: '200%', top: px(home.y - (middle - h / 2)), height: px(home.h) }, face.text);
      play(side, face.track);
      for (const which of /** @type {const} */ (['dark', 'light'])) {
        const shade = div(side, { inset: '0', background: which === 'dark' ? '#000' : '#fff' });
        const { dur, opacity = [] } = face[which];
        play(shade, { dur, opacity: opacity.map(([ms, v]) => [ms, Math.max(FAINT, v * SHADE[which])]) });
      }
    });
  }
}

/**
 * A stepped chip whose number tips over like a wooden block when it goes up
 * (joy.md, move 2). The rules are shared/joy.js createCount's: several children
 * at once are one turn, a number going down just changes, every tenth child
 * turns twice, and in a calm moment, or with the motion off, it just changes.
 * @param {{ id: string, label: string, value: number, size?: string, plate?: string }} props
 */
export const TipNumber = ({ id, value, ...chip }) => {
  const holder = useRef(/** @type {HTMLSpanElement | null} */ (null));
  const [shown, setShown] = useState(/** @type {number} */ (value));
  // The turn that waits for the new number to be on the page.
  const [next, setNext] = useState(/** @type {any} */ (null));
  const [count] = useState(() => createCount({
    joy,
    id,
    place: 'count',
    show: (n) => { if (n != null) setShown(n); },
    turn: setNext,
  }));
  useEffect(() => { count.set(value); }, [count, value]);
  useEffect(() => () => joy.done(id), [id]);
  useLayoutEffect(() => {
    const plate = holder.current?.querySelector('.pj-chip');
    if (!next || !plate) return;
    try {
      turnOver(/** @type {HTMLElement} */ (plate), next);
    } catch {
      joy.done(id); // the right number is there already
    }
  }, [next, id]);

  return (
    <span ref={holder} className="inline-block">
      <StepChip {...chip} value={shown} />
    </span>
  );
};
