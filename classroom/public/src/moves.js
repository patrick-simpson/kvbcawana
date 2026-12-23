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

/** The face is in. Before that nothing is measured or copied: the letters would lie wrong. */
export function faceReady() {
  try { return document.fonts.check("10px 'Paytone One'"); } catch { return true; }
}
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

/* ── 3. The name built letter by letter ──────────────────────────── */

/** A name as its letters, accents on their letter; "Ava & Ben!" without its spaces. @param {string} words */
export function lettersOf(words) {
  let parts;
  try { parts = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(words), (x) => x.segment); } catch { parts = Array.from(words); }
  return parts.filter((x) => x.trim());
}

/** From up behind the edge to landed on its line (joy.js TIME.pushUp). */
const LAND = 350;
/** The "!" lands and rocks on its dot until it stands. */
const ROCK = 880;
/** Long names share out the time: their letters never take more than this in all. */
const NAME_MS = 900;
const letterTimes = (/** @type {number} */ n, /** @type {number} */ first) => {
  const gap = Math.min(115, NAME_MS / Math.max(1, n));
  const bang = first + n * gap + 70;
  return { first, gap, bang, still: bang + ROCK, ms: bang + ROCK + 50 };
};
/**
 * When each thing happens, in ms after the plate starts to come in: the first
 * letter, the time between two, the "!", all still, and how long the piece takes.
 * @param {number} n letters, without the "!"
 * @param {number} [start] the plate is nearly there
 */
export const spellTimes = (n, start = 480) => letterTimes(n, start);
/** The "!" drops, the plate opens, and `n` letters ("& Ben") come up in the new room. @param {number} n */
export const joinTimes = (n) => ({ ...letterTimes(n, 640), open: 190, opened: 910 });

/** 1% of the largest 16:9 box in the window, in px (style.css --u). */
const oneU = () => Math.min(window.innerWidth / 100, (window.innerHeight * 1.7778) / 100);
const box = (/** @type {Element | Range} */ x) => { const r = x.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };

/**
 * The plate and every letter of its names, where they stand at rest: in the
 * window's px, but for the plate's own scale if it is still coming in.
 * @param {HTMLElement} plate
 */
function readPlate(plate) {
  const cs = getComputedStyle(plate);
  const b = box(plate);
  const k = b.w / parseFloat(cs.width) || 1;
  const own = (/** @type {{ x: number, y: number, w: number, h: number }} */ r) => ({ x: b.x + (r.x - b.x) / k, y: b.y + (r.y - b.y) / k, w: r.w / k, h: r.h / k });
  const edge = parseFloat(cs.borderTopWidth) || 0;
  const el = /** @type {HTMLElement} */ (plate.querySelector('.cr-welcome-names'));
  const size = parseFloat(getComputedStyle(el).fontSize);
  const { cap, up, down } = shoutFace();
  const text = /** @type {Text} */ (el.firstChild);
  const letters = [];
  let at = 0;
  let word = 0;
  const range = document.createRange();
  for (const part of String(text.data).split(/(\s+)/)) {
    if (!part.trim()) { at += part.length; word += 1; continue; }
    for (const ch of lettersOf(part)) {
      range.setStart(text, at);
      range.setEnd(text, at += ch.length);
      const r = own(box(range));
      const base = (r.h * up) / (up + down); // the baseline, from the letter's own top
      // An accent stands higher than a capital: it too starts out of sight.
      letters.push({ ch, word, ...r, size, base, top: r.y + base - Math.max(cap, inkTop(ch)) * size });
    }
  }
  const whole = own(b);
  return { x: whole.x, y: whole.y, w: whole.w, h: whole.h, edge, floor: whole.y + whole.h - edge, letters, kicker: own(box(/** @type {Element} */ (plate.querySelector('.cr-welcome-kicker')))) };
}
/** How high a letter's ink goes, as a share of its size. */
let ink = null;
function inkTop(ch) {
  try {
    if (!ink) { ink = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d')); ink.font = "1000px 'Paytone One'"; }
    return ink.measureText(ch.toUpperCase()).actualBoundingBoxAscent / 1000 || 0;
  } catch { return 0; }
}

/** Where things drawn on the plate go: its own inside corner is their 0, 0. */
function layer(keep, plate, on, cls) {
  const el = keep(document.createElement('div'));
  el.className = cls;
  el.setAttribute('aria-hidden', 'true');
  plate.append(el);
  const at = (node, r) => Object.assign(node.style, { left: px(r.x - on.x - on.edge), top: px(r.y - on.y - on.edge), width: px(r.w), height: px(r.h) });
  return { el, at };
}
/** The inside of a plate: what comes from behind its bottom edge is cut off there. */
function room({ el, at }, plate) {
  const r = document.createElement('div');
  r.className = 'cr-letters-room';
  const inside = { x: plate.x + plate.edge, y: plate.y + plate.edge, w: plate.w - plate.edge * 2, h: plate.h - plate.edge * 2 };
  at(r, inside);
  el.append(r);
  return { el: r, inside };
}
function letter(where, l) {
  const el = document.createElement('span');
  el.textContent = l.ch;
  Object.assign(el.style, {
    left: px(l.x - where.inside.x), top: px(l.y - where.inside.y), height: px(l.h), lineHeight: px(l.h), fontSize: px(l.size), transformOrigin: `50% ${px(l.base)}`,
  });
  where.el.append(el);
  return el;
}

/** One letter after the other up from behind the plate's edge, and the "!" last. */
function comeUp(J, { keep, plate, where, letters, times, give }) {
  const u = oneU();
  const inU = (/** @type {number} */ n) => px(n * u);
  const low = (l) => (plate.floor - l.top) / u + 0.42;
  const s = letters[0].size / (6.4 * 1.057 * u); // smaller names, smaller hops
  const last = letters.length - 1;
  letters.forEach((l, i) => {
    const el = letter(where, l);
    const at = i < last ? times.first + i * times.gap : times.bang;
    if (i === last) {
      // It lands leaning away from the name and rocks on its round dot until it stands.
      const dot = l.size * 0.135;
      el.style.transformOrigin = `50% ${px(l.base - dot)}`;
      const { rise, fall, sway } = J.CURVE;
      const rock = [[0, 22], [230, 17, rise], [350, 14, fall], [500, -2.6, sway], [650, 6, sway], [780, -1.2, sway], [ROCK, 0, sway]];
      const t = J.track({
        opacity: [[0, 0], [1, 1], [ROCK, 1]],
        y: [[0, low(l)], [230, -1.1 * s, rise], [350, 0, fall]],
        x: rock.map(([ms, deg, c]) => [ms, ((deg * Math.PI) / 180) * (dot / u), c]),
        rotate: rock,
        scaleY: [[0, 1], [80, 1.08, rise], [230, 1, sway], [350, 1.04, fall], [400, 0.88, rise], [560, 1.02, sway], [740, 1, sway]],
        scaleX: [[0, 1], [80, 0.96, rise], [230, 1, sway], [350, 0.98, fall], [400, 1.06, rise], [560, 0.99, sway], [740, 1, sway]],
      });
      const { keyframes, options } = J.asWaapi(t, inU, { at });
      keep(el.animate(keyframes, options));
      return;
    }
    // Up and onto its line; and a small hop when the next one lands beside it.
    const list = [{ at, track: J.pushUp({ from: low(l), over: 0.75 * s, depth: 0.17 }) }];
    if (i + 1 === last) list.push({ at: times.bang + LAND + 20, track: J.nudge(0.28 * s, 80) });
    else if (letters[i + 1].word === l.word) list.push({ at: at + times.gap + LAND + 20, track: J.nudge(0.3 * s, 80) });
    const { at: from, track } = J.together(list);
    const { keyframes, options } = J.asWaapi(track, inU, { at: from });
    keep(el.animate(keyframes, options));
  });
  if (give) {
    // The whole plate gives a little under the "!". Only there while it moves: the plate has its own way in.
    const { rise, sway } = J.CURVE;
    const { keyframes, options } = J.asWaapi(J.track({ y: [[0, 0], [60, 0.22, rise], [230, -0.055, sway], [400, 0, sway]] }), inU, { at: times.bang + LAND });
    keep(give.animate(keyframes, { ...options, fill: 'none' }));
  }
}

/** The real names out of sight while their copy is built; back the moment the piece is over. */
function hideNames(keep, plate) {
  keep(() => plate.classList.remove('is-spelling', 'is-opening'));
  plate.classList.add('is-spelling');
}

/**
 * The names on a plate, built letter by letter. The plate already holds them;
 * call this before its own way in starts.
 * @param {any} J shared/joy.js
 * @param {{ piece: { keep: <T>(t: T) => T }, plate: HTMLElement, start?: number, gives?: boolean }} o
 *   `gives`: the whole plate gives a little under the "!"
 * @returns {() => void} takes the letters away again
 */
export function spellName(J, { piece, plate, start, gives = false }) {
  const keep = (thing) => piece.keep(thing);
  const on = readPlate(plate);
  hideNames(keep, plate);
  const over = layer(keep, plate, on, 'cr-letters');
  comeUp(J, { keep, plate: on, where: room(over, on), letters: on.letters, times: spellTimes(on.letters.length - 1, start), give: gives ? plate : null });
  return () => over.el.remove();
}

/**
 * A second child while the plate is up: the "!" drops back behind the edge, the
 * plate opens, the first name slides along with it, and "& Ben!" comes up.
 * @param {any} J shared/joy.js
 * @param {{ piece: { keep: <T>(t: T) => T }, plate: HTMLElement, change: () => void, gives?: boolean, opens?: boolean }} o
 *   `change` writes both names on the plate; `opens`: the plate is seen to open (Sparks). The Cubbies plate, with
 *   Cubbie on it, takes its new width at once, as it always has: nothing there moves but the letters.
 */
export function joinName(J, { piece, plate, change, gives = false, opens = false }) {
  const keep = (thing) => piece.keep(thing);
  for (const a of plate.getAnimations({ subtree: true })) a.finish(); // still coming in: it is there now
  const A = readPlate(plate);
  change();
  const B = readPlate(plate);
  const u = oneU();
  const inU = (/** @type {number} */ n) => px(n * u);
  const stay = A.letters.length - 1;
  const times = joinTimes(B.letters.length - 1 - stay);
  hideNames(keep, plate);
  if (opens) openPlate(J, { keep, plate, A, B, times, u });
  const over = layer(keep, plate, B, 'cr-letters');

  // The old "!" gets out of the way, back down where it came from.
  const old = A.letters[stay];
  const { rise, fall } = J.CURVE;
  const down = J.track({ y: [[0, 0], [110, -0.5 * (old.size / (6.4 * 1.057 * u)), rise], [330, (A.floor - old.top) / u + 0.42, fall]], opacity: [[0, 1], [334, 1], [335, 0]] });
  play(J, keep, letter(room(over, A), old), down, inU);

  // The first name keeps its place until the plate opens, and then goes with it.
  const slide = (el, a, b, grow, up) => {
    const dx = a.x + a.w / 2 - b.x - b.w / 2;
    const dy = a.y + up(a) - b.y - up(b);
    if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05 && Math.abs(grow - 1) < 0.001) return;
    keep(el.animate(opening(J, times, (x, y, k) => `translate(${px(x)}, ${px(y)}) scale(${k.toFixed(4)})`, [dx, dy, grow], [dx, dy, grow], [past(dx, u), past(dy, u), 1], [0, 0, 1]), { duration: times.opened, fill: 'both' }));
  };
  const free = { el: over.el, inside: { x: B.x + B.edge, y: B.y + B.edge } };
  B.letters.slice(0, stay).forEach((b, i) => slide(letter(free, b), A.letters[i], b, A.letters[i].size / b.size, (l) => l.base));
  slide(plate.querySelector('.cr-welcome-kicker'), A.kicker, B.kicker, 1, () => 0);

  comeUp(J, { keep, plate: B, where: room(over, B), letters: B.letters.slice(stay), times, give: gives ? plate : null });
}

/** The plate draws in by this much, in u, before it opens, and opens a little too far. */
const PULL = 0.35;
const past = (/** @type {number} */ d, /** @type {number} */ u) => -Math.sign(d) * Math.min(Math.abs(d) * 0.2, PULL * 1.1 * u);
/** The way the plate and all that goes with it moves: a place held, drawn in, opened too far, and there. */
function opening(J, times, say, from, drawn, wide, rest) {
  const at = (/** @type {number} */ ms) => (times.open + ms) / times.opened;
  const sway = `cubic-bezier(${J.CURVE.sway.join()})`;
  const quick = 'cubic-bezier(0.5, 0, 0.25, 1)';
  return [
    { transform: say(...from), offset: 0 }, { transform: say(...from), offset: at(0), easing: sway }, { transform: say(...drawn), offset: at(130), easing: quick },
    { transform: say(...wide), offset: at(560), easing: sway }, { transform: say(...rest), offset: 1 },
  ];
}
/** Seen only between two times (ms), and gone or there in one frame. */
function seen(keep, el, from, to, all) {
  const f = [];
  if (from > 0) f.push({ opacity: 0, offset: 0 }, { opacity: 0, offset: from / all });
  f.push({ opacity: 1, offset: from / all }, { opacity: 1, offset: to / all });
  if (to < all) f.push({ opacity: 0, offset: to / all }, { opacity: 0, offset: 1 });
  keep(el.animate(f, { duration: all, fill: 'both' }));
}

/**
 * The plate opening. Standing still it is one whole piece: the small one, then
 * the wide one. Only while it opens it is whole narrow plates sliding apart over
 * each other, drawn colour by colour (all the dark green, all the green, all the
 * white), so that where they lie over each other nothing shows.
 */
function openPlate(J, { keep, plate, A, B, times, u }) {
  const under = layer(keep, plate, B, 'cr-slabs');
  plate.classList.add('is-opening');
  for (const [p, from, to] of [[A, 0, times.open], [B, times.opened, times.ms]]) {
    const el = document.createElement('div');
    el.className = 'cr-slab-whole';
    under.at(el, p);
    under.el.append(el);
    seen(keep, el, from, to, times.ms);
  }
  const pull = PULL * u;
  const round = 2.6 * u;
  const states = [A, { ...A, x: A.x + pull, w: A.w - pull * 2 }, { ...B, x: B.x - pull * 1.1, w: B.w + pull * 2.2 }, B];
  const w = Math.min(A.w, B.w);
  const h = Math.min(A.h, B.h);
  // Enough of them that two neighbours always lie over each other by more than their round corners.
  const many = (/** @type {number} */ most, /** @type {number} */ one) => Math.max(2, 1 + Math.ceil((most - one) / (one - round * 2)));
  const cols = many(Math.max(A.w, B.w + pull * 2.2), w);
  const rows = Math.abs(A.h - B.h) < 0.5 ? 1 : many(Math.max(A.h, B.h), h);
  const slabs = document.createElement('div');
  under.el.append(slabs);
  seen(keep, slabs, times.open, times.opened, times.ms);
  for (const [colour, inset, off] of [['dark', 0, 0.9 * u], ['green', 0, 0], ['white', B.edge, 0]]) {
    for (let c = 0; c < cols; c += 1) {
      for (let r = 0; r < rows; r += 1) {
        const x = (p) => p.x + (c / (cols - 1)) * (p.w - w);
        const y = (p) => p.y + (rows > 1 ? (r / (rows - 1)) * (p.h - h) : 0);
        const el = document.createElement('div');
        el.className = `cr-slab-${colour}`;
        under.at(el, { x: x(B) + inset + off, y: y(B) + inset + off, w: w - inset * 2, h: h - inset * 2 });
        slabs.append(el);
        const steps = states.map((p) => [x(p) - x(B), y(p) - y(B)]);
        keep(el.animate(opening(J, times, (tx, ty) => `translate(${px(tx)}, ${px(ty)})`, ...steps), { duration: times.opened, fill: 'both' }));
      }
    }
  }
}
