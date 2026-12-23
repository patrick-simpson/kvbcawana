// @ts-check
// Move 1 of the joyful moves (owner 2026-12-23; docs/rules/joy.md): plays the
// toss that tossPlan() in checkInMoment.js works out, on the check-in moment's
// own elements. Everything it moves is an inner element made for it
// (.checkin__toss, .checkin__heave, .checkin__ride and the badges' slots), so
// it never shares a transform with an entrance, an exit or a flip; the measured
// sticker slot, the mark's slot and the cells stay where they are.

import { asWaapi } from '../../../shared/joy.js';
import { inkEm, shoutBaseline } from './brand.js';
import { DROPS, DROPS_AT, KICKER_FOOT, NAME_LINE_HEIGHT, dropTrack, tossPlan } from './checkInMoment.js';

const px = (/** @type {number} */ n) => `${n.toFixed(2)}px`;

/**
 * Where an element stands in the moment by layout alone, in px: what the
 * squish, the drift of a wave or a turned stage (April Fools) does to it on
 * the way does not count.
 * @param {HTMLElement} el @param {HTMLElement} root
 */
function placeIn(el, root) {
  let x = 0;
  let y = 0;
  for (let at = /** @type {HTMLElement | null} */ (el); at && at !== root; at = /** @type {HTMLElement | null} */ (at.offsetParent)) {
    x += at.offsetLeft;
    y += at.offsetTop;
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}

/** Of the copy that is staying: a flip's outgoing name and kicker are still there for a moment. @param {HTMLElement} root @param {string} css */
const all = (root, css) => /** @type {HTMLElement[]} */ ([...root.querySelectorAll(css)].filter((el) => !el.closest('.is-leaving')));

/**
 * The badges' plates have a hard shadow and lean a little (app.css), so they
 * reach this much lower than their box, in u.
 */
const PLATE_FOOT_U = 0.8;

/**
 * Throws the name up. Answers how to catch it early (the piece is cut short:
 * everything settles where it stands in the 280 ms it is given), or null when
 * there is nothing laid out to throw.
 * @param {HTMLElement} root  the .checkin
 * @param {{ u: number, color: string, crest?: string | null, reverse?: boolean, piece: import('../../../shared/joy.js').Piece }} o
 *   `u` the lobby's unit in px; `color` the front wave's, so the drops are drops of it
 */
export function throwName(root, { u, color, crest = null, reverse = false, piece }) {
  const name = all(root, '.checkin__name')[0];
  if (!name || !(u > 0) || !(root.offsetWidth > 0)) return null;
  const width = root.offsetWidth / u;
  const height = root.offsetHeight / u;
  const spot = (/** @type {HTMLElement} */ el) => {
    const p = placeIn(el, root);
    return { x: p.x / u, w: p.w / u, top: height - p.y / u, foot: height - (p.y + p.h) / u };
  };

  // Whole words at most two of them: more would be a scramble.
  const letters = all(name, '.checkin__toss');
  const thrown = letters.some((el) => [...(el.textContent ?? '')].length > 1) ? letters.slice(0, 2) : letters;
  if (!thrown.length) return null;
  const size = parseFloat(getComputedStyle(name).fontSize) / u;
  const baseline = shoutBaseline(parseFloat(name.style.lineHeight) || NAME_LINE_HEIGHT) * size;
  const pieces = thrown.map((el) => {
    const text = el.textContent ?? '';
    const s = spot(el);
    const foot = s.top - baseline;
    return { ...s, text, top: foot + inkEm(text).ascent * size, foot };
  });
  const kick = all(root, '.checkin__kicker .checkin__toss')[0] ?? null;
  const badges = all(root, '.checkin__shares, .checkin__streak');
  const kicker = () => {
    if (!kick) return null;
    const s = spot(kick);
    const em = parseFloat(getComputedStyle(kick).fontSize) / u;
    const foot = s.foot + KICKER_FOOT * em;
    return { ...s, foot, top: foot + inkEm((kick.textContent ?? '').toUpperCase(), 'Londrina Solid').ascent * em };
  };
  const plan = tossPlan({
    pieces,
    kicker: kicker(),
    badges: badges.map((el) => { const s = spot(el); return { ...s, foot: s.foot - PLATE_FOOT_U }; }),
    line: all(root, '.checkin__line').length > 0,
    width,
    height,
    reverse,
  });

  /** @type {Array<{ el: HTMLElement, run: Animation }>} */
  const moving = [];
  const unit = (/** @type {number} */ n) => px(n * u);
  const play = (/** @type {HTMLElement | null} */ el, /** @type {import('../../../shared/joy.js').Track} */ track, at = 0) => {
    if (!el) return;
    const { keyframes, options } = asWaapi(track, unit, { at });
    moving.push({ el, run: piece.keep(el.animate(/** @type {Keyframe[]} */ (keyframes), options)) });
  };

  thrown.forEach((el, i) => play(el, plan.letters[i].track, plan.letters[i].at));
  if (plan.kicker) play(kick, plan.kicker.track, plan.kicker.at);
  play(root.querySelector('.checkin__layer--front .checkin__heave'), plan.front);
  play(root.querySelector('.checkin__layer--back .checkin__heave'), plan.back);
  for (const el of all(root, '.checkin__ride')) {
    const p = spot(el);
    // The doodles fill the moment; they stand around 17u up in it.
    play(el, plan.ride(el.closest('.checkin__doodles') ? height - 11.98 : (p.top + p.foot) / 2));
  }
  for (const el of badges) play(el.parentElement, plan.knock);

  const crestHost = root.querySelector('.checkin__drops');
  if (crestHost) {
    for (const d of DROPS) {
      const el = document.createElement('span');
      el.className = 'checkin__drop';
      // On a squarer screen the moment is taller and its wave's top higher up.
      const y = d.y + (height - 29.25) * 0.77;
      Object.assign(el.style, {
        position: 'absolute', left: unit(d.x + d.over - d.d / 2), bottom: unit(y - d.d / 2), width: unit(d.d), height: unit(d.d),
        borderRadius: '50%', background: color, ...(crest ? { boxShadow: `0 0 0 ${unit(0.14)} ${crest}` } : {}),
      });
      crestHost.append(piece.keep(el));
      play(el, dropTrack(d), DROPS_AT + d.at);
    }
  }

  return {
    ms: plan.ms,
    settle() {
      for (const { el, run } of moving) {
        const from = getComputedStyle(el).transform;
        run.cancel();
        if (from && from !== 'none') piece.keep(el.animate([{ transform: from }, { transform: 'none' }], { duration: 240, easing: 'ease-out', fill: 'both' }));
      }
    },
  };
}
