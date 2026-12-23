// @ts-check
// Move 2 of the joyful moves on the lobby: tonight's number turns over like a
// wooden block (owner 2026-12-23; docs/rules/joy.md). The turning copy is drawn
// over the chip's own number, which shows the new count already and is only
// hidden meanwhile; when the piece ends the copy is taken away. The numbers
// (angles, times, shades) are shared/joy.js's and the approved demo's.
//
// The digits are cut from the chip's own SVG text, in the chip's own em, so
// nothing here depends on where the chip stands or on a turn of the whole
// stage (April Fools).

import { asWaapi, tip, tipPlate } from '../../../shared/joy.js';
import { SHOUT_BOX, inkEm } from './brand.js';

/**
 * @typedef {{ ch: string, x: number, y: number, w: number, h: number, cx: number }} Digit in px, from the chip's top left
 * @typedef {{ list: Digit[], size: number, mid: number, h: number, textY: number }} Digits
 */

/** How dark a face in shade gets, and how light one going over the top. */
const SHADE = Object.freeze({ dark: 0.3, light: 0.16 });
/** Too faint to see, but drawn: the graphics card is ready for the shading before it starts. */
const FAINT = 0.004;
/** The digits that stay glide to their new place: when, and how long. */
const GLIDE = Object.freeze({ at: 100, ms: 500, easing: 'cubic-bezier(.45,0,.55,1)' });

/** The number's own text in a stepped chip (its label is the first). @param {Element} chip @returns {SVGTextElement} */
const valueOf = (chip) => /** @type {any} */ (chip.querySelectorAll('svg text')[1]);

/**
 * Where each digit of the number stands in the chip now.
 * @param {HTMLElement} chip the `.step-chip`
 * @returns {Digits}
 */
export function readDigits(chip) {
  const text = valueOf(chip);
  const em = parseFloat(getComputedStyle(chip).fontSize); // one unit of the chip's drawing is 1em
  const view = /** @type {SVGSVGElement} */ (text.ownerSVGElement).viewBox.baseVal;
  const list = [...(text.textContent ?? '')].map((ch, i) => {
    const b = text.getExtentOfChar(i);
    const x = (b.x - view.x) * em;
    return { ch, x, y: (b.y - view.y) * em, w: b.width * em, h: b.height * em, cx: x + (b.width * em) / 2 };
  });
  const size = Number(text.getAttribute('font-size')) * em;
  const cap = inkEm('H').ascent * size;
  const [first] = list;
  const base = first.y + (first.h * SHOUT_BOX.ascent) / (SHOUT_BOX.ascent + SHOUT_BOX.descent);
  return { list, size, mid: base - cap / 2, h: cap * 1.24, textY: (Number(text.getAttribute('y')) - view.y) * em };
}

const px = (/** @type {number} */ n) => `${Math.round(n * 100) / 100}px`;

/** @param {HTMLElement} parent @param {Record<string, string>} style */
function box(parent, style) {
  const el = document.createElement('span');
  Object.assign(el.style, { position: 'absolute', display: 'block', ...style });
  parent.append(el);
  return el;
}

/**
 * Plays the turn. The chip shows `to` already.
 * @param {{
 *   chip: HTMLElement, was: Digits, from: number, to: number, extraTurn: boolean,
 *   piece: import('../../../shared/joy.js').Piece,
 * }} o  `was` is readDigits() from before the number changed
 */
export function turnNumber({ chip, was, from, to, extraTurn, piece }) {
  const now = readDigits(chip);
  const text = valueOf(chip);
  const copy = box(chip, { inset: '0', pointerEvents: 'none' });
  copy.setAttribute('aria-hidden', 'true');
  copy.className = 'tip-number';
  piece.keep(copy);

  /** One digit, drawn as the chip draws it, in a box of its own that can move. @param {HTMLElement} cell @param {Digit} home @param {string} ch @param {number} top */
  const write = (cell, home, ch, top) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    Object.assign(svg.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', overflow: 'visible' });
    const t = /** @type {SVGTextElement} */ (text.cloneNode(false));
    t.removeAttribute('textLength');
    t.setAttribute('x', String(home.w / 2));
    t.setAttribute('y', String(now.textY - top));
    t.setAttribute('font-size', String(now.size));
    t.textContent = ch;
    svg.append(t);
    cell.append(svg);
  };
  /** @param {Element} el @param {Keyframe[]} frames @param {KeyframeAnimationOptions} options */
  const play = (el, frames, options) => piece.keep(el.animate(frames, { fill: 'both', ...options }));

  const cells = tip({ from, to, extraTurn, h: now.h });
  const top = now.mid - now.h / 2;
  for (let place = 0; place < Math.max(was.list.length, now.list.length); place += 1) {
    const old = was.list[was.list.length - 1 - place];
    const next = now.list[now.list.length - 1 - place];
    const cell = cells.find((c) => c.place === place);
    if (!cell) {
      // A digit that stays: it only makes room.
      const stay = box(copy, { left: px(next.x), top: px(top), width: px(next.w), height: px(now.h) });
      write(stay, next, next.ch, top);
      play(stay, [{ transform: `translate(${px(old.cx - next.cx)}, 0px)` }, { transform: 'translate(0px, 0px)' }], { delay: GLIDE.at, duration: GLIDE.ms, easing: GLIDE.easing });
      continue;
    }
    cell.faces.forEach((face, i) => {
      const home = (i === 0 ? old ?? next : next ?? old);
      // Exactly as wide as its own digit, so that it never touches the one next door.
      const side = box(copy, { left: px(home.x), top: px(top), width: px(home.w), height: px(now.h) });
      if (face.text) write(side, home, face.text, top);
      const move = asWaapi(face.track, px);
      play(side, /** @type {Keyframe[]} */ (move.keyframes), move.options);
      for (const [shade, color, most] of /** @type {const} */ ([[face.dark, '#000', SHADE.dark], [face.light, '#fff', SHADE.light]])) {
        const veil = box(side, { inset: '0', background: color });
        const frames = (shade.opacity ?? []).map(([ms, v]) => ({ opacity: Math.max(FAINT, Math.round(v * most * 1000) / 1000), offset: ms / shade.dur }));
        play(veil, frames, { duration: shade.dur });
      }
    });
  }
  // The chip's own number is out of sight for as long as the copy stands over it.
  play(text, [{ opacity: 0 }, { opacity: 0 }], { duration: 1 });
  // The plate is pressed and springs back, with the copy on it.
  const plate = asWaapi(tipPlate(extraTurn), px);
  play(chip, /** @type {Keyframe[]} */ (plate.keyframes), plate.options);
}
