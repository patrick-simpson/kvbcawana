// The classroom's joyful moves (owner 2026-12-23: "I like all eight of the
// moves you suggested"; docs/rules/joy.md, and classroom.md "The joyful moves"):
// how this page draws them. How things move, and that one thing moves at a time,
// is shared/joy.js, which app.js loads and hands in as `J`.
//
// Everything drawn here lies over the real words and numbers, which are already
// right underneath: it is aria-hidden, only its transform and opacity move, and
// the piece takes all of it away at the end.

const NS = 'http://www.w3.org/2000/svg';
/** Too faint to see, but drawn: the shading is ready before anything turns, not as it starts to. */
const FAINT = 0.004;

/* ── The kit's shout face: where its capitals and its line sit ───── */

let face = null;
/** As shares of the letter size: the capitals' height, and the line box above and below the baseline. */
export function shoutFace() {
  if (face) return face;
  let cap = 0.71;
  let up = 0.96;
  let down = 0.436;
  try {
    const c = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
    c.font = "1000px 'Paytone One'";
    const m = c.measureText('H');
    if (m.actualBoundingBoxAscent > 0 && m.fontBoundingBoxAscent > 0) {
      cap = m.actualBoundingBoxAscent / 1000;
      up = m.fontBoundingBoxAscent / 1000;
      down = m.fontBoundingBoxDescent / 1000;
    }
  } catch { /* the kit's own numbers */ }
  face = { cap, up, down };
  return face;
}

/** Plays a track on an element for as long as the piece lasts. */
function play(J, keep, el, track, unit) {
  const { keyframes, options } = J.asWaapi(track, unit);
  return keep(el.animate(keyframes, options));
}
const px = (/** @type {number} */ n) => `${n.toFixed(2)}px`;

/* ── 2. The number turns over ────────────────────────────────────── */

/**
 * Where each figure of a chip's number stands, in the chip's own unit (its em).
 * @param {string} text the figures
 * @param {(text: string) => number} em a word's width at size 1
 * @param {{ x: number, size: number }} value the number's middle and size (logic.js chipGeometry)
 */
export function digitPlaces(text, em, value) {
  const left = value.x - (em(text) * value.size) / 2;
  const list = [...text];
  return list.map((ch, i) => {
    const w = em(ch) * value.size;
    const x = left + em(list.slice(0, i + 1).join('')) * value.size - w;
    return { ch, x, w, cx: x + w / 2 };
  });
}

/**
 * The turning copy over a chip's number, and the plate it sits on. The chip
 * already holds the new number.
 * @param {any} J shared/joy.js
 * @param {{ chip: HTMLElement, from: string, to: string, extraTurn: boolean, piece: { keep: <T>(t: T) => T },
 *   em: (text: string) => number, value: { x: number, y: number, size: number } }} o
 *   `from` and `to` as they are read on the screen (on Backwards Night "17" reads "71")
 */
export function turnNumber(J, { chip, from, to, extraTurn, piece, em, value }) {
  const keep = (thing) => piece.keep(thing);
  const { cap, up, down } = shoutFace();
  const one = parseFloat(getComputedStyle(chip).fontSize);
  const inPx = (/** @type {number} */ n) => px(n * one);
  // The number is centred on `y` by its line, and its figures sit on the baseline under that.
  const h = cap * value.size * 1.24;
  const mid = value.y + ((up - down) / 2 - cap / 2) * value.size;
  const over = keep(document.createElement('div'));
  over.className = 'cr-tip';
  over.setAttribute('aria-hidden', 'true');
  const cell = (/** @type {{ ch: string, x: number, w: number }} */ d) => {
    const el = document.createElement('div');
    el.className = 'cr-tip-face';
    Object.assign(el.style, { left: `${d.x}em`, top: `${mid - h / 2}em`, width: `${d.w}em`, height: `${h}em` });
    // Drawn the way the chip draws it, at the same spot, so nothing shifts when the copy goes.
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `${d.x} ${mid - h / 2} ${d.w} ${h}`);
    svg.setAttribute('preserveAspectRatio', 'none');
    const text = document.createElementNS(NS, 'text');
    for (const [k, v] of Object.entries({ x: d.x, y: value.y, 'font-size': value.size, 'dominant-baseline': 'central' })) text.setAttribute(k, String(v));
    text.textContent = d.ch;
    svg.append(text);
    el.append(svg);
    over.append(el);
    return el;
  };
  const was = digitPlaces(from, em, value);
  const now = digitPlaces(to, em, value);
  const turns = J.tip({ from, to, extraTurn, h });
  chip.append(over);
  for (let place = 0; place < Math.max(was.length, now.length); place += 1) {
    const a = was[was.length - 1 - place];
    const b = now[now.length - 1 - place];
    const turn = turns.find((t) => t.place === place);
    if (!turn) { // the same figure as before: it only makes room
      play(J, keep, cell(b), { dur: 600, x: [[0, a.cx - b.cx], [100, a.cx - b.cx], [600, 0, J.CURVE.sway]] }, inPx);
      continue;
    }
    turn.faces.forEach((f, i) => {
      if (!f.text) return; // from 9 to 10: there was no figure here to turn away
      // Each side of the block is exactly as wide as its own figure, so it never touches the one beside it.
      const el = cell(i === 0 ? a : b);
      play(J, keep, el, f.track, inPx);
      for (const [shade, most] of [[f.dark, 0.3], [f.light, 0.16]]) {
        const i2 = document.createElement('i');
        el.append(i2);
        play(J, keep, i2, { dur: shade.dur, opacity: shade.opacity.map(([ms, v]) => [ms, Math.max(FAINT, v * most), 'linear']) }, inPx);
      }
    });
  }
  const text = /** @type {SVGTextElement} */ (chip.querySelector(':scope > svg > text:last-of-type'));
  keep(() => { text.style.opacity = ''; });
  text.style.opacity = '0';
  play(J, keep, chip, J.tipPlate(extraTurn), inPx);
}
