/* ── The joyful moves (owner 2026-12-23: "I like all eight of the moves you
   suggested"; docs/rules/joy.md) ───────────────────────────────────────
   Small things that move for fun, one at a time, in an empty place, and then
   still: every move ends on the screen exactly as it is without it. The moves
   themselves (the numbers) and the director that lets one thing play at a
   time are the family's one copy, shared/joy.js (a byte copy beside this
   script, src/shared/joy.js, loaded with this script's own ?v=; a test hands
   it over: window.journeyJoyModule). This file knows Journey's side: which
   places are empty, when to be quiet, and how each move is drawn here.

   Until the module has loaded, or if it never does, the page works exactly as
   it did before the moves. The same under reduced motion and ?lowPower=1
   (Journey's own page takes that flag for these moves only). Configure mode:
   nothing here runs.

   The `var`s are `var` on purpose: 25-trek.js and 29-transition-gap.js
   call in here while the page is still starting, before these lines have run,
   and must then simply find nothing. */
const JOY_MODULE_URL = (() => {
  const own = document.currentScript && document.currentScript.src;
  const url = new URL('shared/joy.js', own || new URL('src/schedule.js', window.location.href).href);
  if (own) url.search = new URL(own).search;
  return url.href;
})();
const JOY_LOW_POWER = new URLSearchParams(window.location.search).get('lowPower') === '1';
var joyModule; // shared/joy.js, once it is in
var journeyJoy; // { director, counts }, once it is in

/* Quiet moments (docs/rules/joy.md, the Journey row): the lesson from Begin
   Video onward, the black between clubs, Scripture, a copied ceremony, the
   store's share banner, Settings and the reading overlays, and the view flip
   while its band runs. A notice and the pickup board are the framed lobby's,
   and while that is up this page's own moves are quiet altogether. A welcome
   on the black is the one thing that belongs there. */
function joyCalm({ place }) {
  if (
    document.hidden ||
    previewMode ||
    journeyLessonRunning() ||
    readerOverlayOpen() ||
    !settingsPanel.classList.contains('hidden') ||
    scriptureUp() ||
    ceremonyMirrorShowing() ||
    shareState.up
  ) return true;
  if (place === 'welcome') return !gapBlackUp();
  return !checkinView.classList.contains('hidden') || !gapView.classList.contains('hidden') || !!motionStinger;
}

/* Is the page still moving this element (its entrance), or with `subtree`
   anything in it? Only what the stylesheet plays counts (it has a name). The
   moves here are played with animate(): a turning number moves its own chip,
   and the next one, asked for meanwhile, must wait for it and not be refused. */
function joyMoving(el, options) {
  return typeof el.getAnimations === 'function' && el.getAnimations(options).some((a) => a.playState === 'running' && !!a.animationName);
}

/* Someone is at the screen: any mouse move, touch, key or press from the phone
   remote ends what is playing (the marble fades, the rest just stands). */
var joyTouchedAt = 0;
let joyPointerAt = '';
function joyTouched(event) {
  if (event.type === 'mousemove') {
    // The browser also reports a mouse that lies still when the page under it changes.
    const where = `${event.screenX},${event.screenY}`;
    if (where === joyPointerAt) return;
    joyPointerAt = where;
  }
  joyTouchedAt = Date.now();
  if (journeyJoy && journeyJoy.director.playing) journeyJoy.director.cancel();
}

function startJoy(module) {
  joyModule = module;
  const director = module.createDirector({
    still: () => JOY_LOW_POWER || !motionOn() || typeof Element.prototype.animate !== 'function',
    places: {
      'journey-chip': () => !journeyView.classList.contains('hidden') && !journeyChip.classList.contains('hidden') && !joyMoving(journeyChip),
      'trek-chip': () => !trekView.classList.contains('hidden') && !trekChip.classList.contains('hidden') && !joyMoving(trekChip),
      welcome: gapWelcoming,
      wave: () => !!marbleRoom() && !joyMoving(marbleRoom(), { subtree: true }),
    },
    calm: joyCalm,
  });
  const count = (club) => module.createCount({
    joy: director,
    id: `${club}-count`,
    place: `${club}-chip`,
    show: (n) => drawChipCount(club, n),
    turn: (o) => turnChipCount(club, o),
  });
  journeyJoy = { director, counts: { journey: count('journey'), trek: count('trek') } };
  for (const type of ['mousemove', 'pointerdown', 'touchstart', 'wheel', 'keydown']) {
    document.addEventListener(type, joyTouched, { passive: true, capture: true });
  }
  window.addEventListener('journey-remote-change', joyTouched); // 28-phone-remote.js: a press, or another view
  setInterval(marbleWatch, MARBLE.look);
  // The number each chip shows already is its first: it does not turn.
  renderJourneyChip();
  if (!trekView.classList.contains('hidden')) renderTrekCard();
  // Measure the digits' letters now, not in the first frame of the first turn.
  if (motionOn() && !JOY_LOW_POWER && document.fonts) document.fonts.ready.then(() => chipDigits(journeyChip, '0')).catch(() => {});
}

/* ── Drawing: small helpers ──────────────────────────────────────────── */

const joyPx = (n) => `${Math.round(n * 100) / 100}px`;

/** An extra element, gone when its piece ends: never read out, never clicked. */
function joyMake(piece, parent, className, style = {}) {
  const el = document.createElement('div');
  el.className = className;
  el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, style);
  parent.appendChild(el);
  return piece.keep(el);
}

/** One move from shared/joy.js on an element. `u` is how many px its unit is. */
function joyMove(piece, el, track, { at = 0, u = 1 } = {}) {
  const { keyframes, options } = joyModule.asWaapi(track, (n) => joyPx(n * u), { at });
  return piece.keep(el.animate(keyframes, options));
}

/** Frames written by hand, `[ms, frame]`, the last one held until the piece ends. */
function joyFrames(piece, el, frames, ms, at = 0) {
  return piece.keep(el.animate(
    frames.map(([t, frame]) => ({ ...frame, offset: Math.min(1, t / ms) })),
    { duration: ms, delay: at, fill: 'both', easing: 'linear' }
  ));
}

/** The real thing out of sight while its copy moves. */
function joyHide(piece, el) {
  return piece.keep(el.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 1, fill: 'both' }));
}

/** Where the baseline and the top of the capitals are, as shares of a letter's box and of its size. */
const joyFaces = new Map();
function joyFace(family, weight) {
  const id = `${family}|${weight}`;
  if (joyFaces.has(id)) return joyFaces.get(id);
  const ctx = document.createElement('canvas').getContext('2d');
  let cap = 0.72;
  if (ctx) {
    ctx.font = `${weight} 200px ${family}`;
    cap = ctx.measureText('H').actualBoundingBoxAscent / 200;
  }
  const line = document.createElement('span');
  line.setAttribute('aria-hidden', 'true');
  Object.assign(line.style, { position: 'fixed', left: '-9999px', top: '0', font: `${weight} 200px/normal ${family}`, whiteSpace: 'nowrap', visibility: 'hidden' });
  const foot = document.createElement('i');
  Object.assign(foot.style, { display: 'inline-block', width: '0', height: '0' });
  line.textContent = 'H';
  line.append(foot);
  document.body.append(line);
  const range = document.createRange();
  range.setStart(line.firstChild, 0);
  range.setEnd(line.firstChild, 1);
  const box = range.getBoundingClientRect();
  const face = { base: box.height ? (foot.getBoundingClientRect().bottom - box.top) / box.height : 0.8, cap };
  line.remove();
  // Not remembered while the kit's letters are still on their way.
  if (!document.fonts || document.fonts.check(`${weight} 20px ${family}`)) joyFaces.set(id, face);
  return face;
}

/* ── The number tips over: Journey's chip and Trek's ─────────────────── */

/** 25-trek.js says what a chip's number is now, as often as it likes (null = no number to show). */
function setChipCount(club, n) {
  if (journeyJoy) journeyJoy.counts[club].set(n);
  else drawChipCount(club, n);
}

/* Where each digit of `text` stands in a chip, from the chip's own corner. It
   is measured on a second chip out of sight, so the real number, which a
   screen reader and Backwards Night both watch, is never touched. */
function chipDigits(chip, text) {
  const probe = document.createElement('div');
  probe.className = 'jr-chip';
  probe.setAttribute('aria-hidden', 'true');
  Object.assign(probe.style, { position: 'fixed', left: '0', top: '0', visibility: 'hidden', fontSize: getComputedStyle(chip).fontSize });
  const block = document.createElement('span');
  block.className = 'jr-chip-block';
  const count = document.createElement('span');
  count.className = 'jr-chip-count';
  count.textContent = text;
  block.append(count);
  probe.append(block);
  document.body.append(probe);
  const home = probe.getBoundingClientRect();
  const css = getComputedStyle(count);
  const style = { size: parseFloat(css.fontSize), family: css.fontFamily, weight: css.fontWeight };
  const range = document.createRange();
  const list = [...text].map((ch, i) => {
    range.setStart(count.firstChild, i);
    range.setEnd(count.firstChild, i + 1);
    const box = range.getBoundingClientRect();
    return { ch, x: box.left - home.left, y: box.top - home.top, w: box.width, h: box.height, cx: box.left - home.left + box.width / 2 };
  });
  probe.remove();
  const face = joyFace(style.family, style.weight);
  const cap = face.cap * style.size;
  return { text, list, style, mid: list[0].y + list[0].h * face.base - cap / 2, h: cap * 1.24 };
}

/* The turn itself (shared/joy.js tip(), drawn as the owner saw it): each digit
   that changes goes over like a wooden block, in a cell exactly as wide as
   that digit; the plate is pressed and springs back; a digit that stays only
   makes room. The real number has just been written under it. The copy hangs
   in the chip, so the plate carries it, and its digits are drawn by the
   stylesheet (data-ch), so there is no second number in the page's text. On
   Backwards Night the digits are the ones on the screen: spelled backwards. */
function turnChipCount(club, { from, to, extraTurn, piece }) {
  const chip = club === 'trek' ? trekChip : journeyChip;
  const real = club === 'trek' ? trekChipCount : journeyChipCount;
  const shown = (n) => (backwardsState.on ? backwardsText(String(n)) : String(n));
  const was = chipDigits(chip, shown(from));
  const now = chipDigits(chip, shown(to));
  const cells = joyModule.tip({ from: was.text, to: now.text, extraTurn, h: was.h });

  joyHide(piece, real);
  const layer = joyMake(piece, chip, 'jm-turn');
  const digit = (parent, home, ch, style) => {
    const el = joyMake(piece, parent, 'jm-turn-digit', {
      height: joyPx(home.h), lineHeight: joyPx(home.h), fontFamily: now.style.family, fontWeight: now.style.weight, fontSize: joyPx(now.style.size), ...style,
    });
    el.dataset.ch = ch;
    return el;
  };
  for (let place = 0; place < Math.max(was.list.length, now.list.length); place += 1) {
    const old = was.list[was.list.length - 1 - place];
    const next = now.list[now.list.length - 1 - place];
    const cell = cells.find((c) => c.place === place);
    if (!cell) {
      const stays = digit(layer, next, next.ch, { left: joyPx(next.cx - next.w), width: joyPx(next.w * 2), top: joyPx(next.y) });
      piece.keep(stays.animate(
        [{ transform: `translate(${joyPx(old.cx - next.cx)}, 0px)` }, { transform: 'translate(0px, 0px)' }],
        { duration: 500, delay: 100, fill: 'both', easing: `cubic-bezier(${joyModule.CURVE.sway.join()})` }
      ));
      continue;
    }
    cell.faces.forEach((face, i) => {
      if (!face.text) return; // 9 becomes 10: nothing was standing where the 1 comes up
      const home = (i === 0 ? old : next) || old || next;
      const side = joyMake(piece, layer, 'jm-turn-side', { left: joyPx(home.x), top: joyPx(was.mid - was.h / 2), width: joyPx(home.w), height: joyPx(was.h) });
      digit(side, home, face.text, { left: '-50%', width: '200%', top: joyPx(home.y - (was.mid - was.h / 2)) });
      joyMove(piece, side, face.track);
      // The two shades of a turning block. Never quite clear: drawn from the
      // first frame, so the graphics chip is ready before anything moves.
      for (const [shade, colour, most] of [[face.dark, '#000000', 0.3], [face.light, '#ffffff', 0.16]]) {
        const el = joyMake(piece, side, 'jm-turn-shade', { background: colour });
        joyFrames(piece, el, shade.opacity.map(([ms, v]) => [ms, { opacity: Math.max(0.004, Math.round(v * most * 1000) / 1000) }]), shade.dur);
      }
    });
  }
  // The plate gives about its own middle, not about the corner it came in from.
  chip.style.transformOrigin = '50% 50%';
  piece.keep(() => chip.removeAttribute('style'));
  joyMove(piece, chip, joyModule.tipPlate(extraTurn));
  // On Trek's card the marble only ever answers a check-in.
  if (club === 'trek') piece.keep(() => setTimeout(marbleAfterCheckin, MARBLE.afterCheckin));
}

/* ── Make room for a friend: the welcomes on the black ────────────────
   A second name joins a welcome that is already up: "& Theo" comes in from the
   edge of the screen, over the black and onto the card, and stops dead against
   "Mia". For a blink they press on each other with the "!" caught between them;
   then Mia gives way, the "!" pops out over the newcomer and stamps down behind
   him, and the card takes the knock. Under a second, whole words, no wobble:
   this is for teenagers. The timing is the owner's (demo, 2026-12-23).

   The real words change at once and stay the page's one text; what moves is an
   aria-hidden copy in three whole pieces, drawn exactly over them. Anything
   else about a card (a third name, the other club's card coming or going, the
   black lifting) is as it always was, and ends a move that is still going. */

// The names on a card alone are 6.72 of its own units tall (style.css: 6.4u, a
// fit of 1.05). The move is measured by them, so it stays in step with smaller
// names (two cards side by side) and with a 4K screen, where they stop growing.
const FRIEND_LETTERS = 6.72;

/** The cards are changing under it: whatever is still moving there is over, at once. */
function friendOver() {
  if (journeyJoy) journeyJoy.director.done('friend');
}

/** Where each part of a line stands ([{ text, left, top, w, h }]), or null when it is not one line. */
function wordBoxes(el, parts) {
  const node = el.firstChild;
  if (!node || node !== el.lastChild || node.nodeType !== 3) return null;
  const range = document.createRange();
  const out = [];
  let from = 0;
  for (const text of parts) {
    const start = node.data.indexOf(text, from);
    if (start < 0) return null;
    from = start + text.length;
    range.setStart(node, start);
    range.setEnd(node, from);
    const box = range.getBoundingClientRect();
    out.push({ text, left: box.left, top: box.top, w: box.width, h: box.height });
  }
  return out.every((b) => Math.abs(b.top - out[0].top) < 1 && Math.abs(b.h - out[0].h) < 1) ? out : null;
}

/* Asked by drawGapWelcomes() just before a card's words change, while the old
   ones still stand. Answers what to do once they have changed, or null when the
   words simply change: the first name, three or more, a card that is only now
   coming up, a size or a place that changes with the words, Backwards Night,
   and Journey's card while Trek's stands on its right (the newcomer would have
   to cross it). */
function friendJoins(el, names, slot, size) {
  if (!journeyJoy || names.length !== 2 || backwardsState.on) return null;
  if (slot === 'left' || el.classList.contains('hidden') || el.dataset.slot !== slot || (el.dataset.size || '') !== size || joyMoving(el)) return null;
  const line = el.querySelector('.gap-welcome-names');
  if (line.textContent !== `${names[0]}!`) return null;
  const was = wordBoxes(line, [names[0], '!']);
  return was && (() => {
    const now = wordBoxes(line, [names[0], `& ${names[1]}`, '!']);
    if (now) journeyJoy.director.offer({ id: 'friend', place: 'welcome', kind: 'arrival', ms: 1050, play: (piece) => makeRoom(piece, el, line, was, now) });
  });
}

function makeRoom(piece, card, line, was, now) {
  const { CURVE, track } = joyModule;
  const ease = (c) => `cubic-bezier(${c.join()})`;
  const css = getComputedStyle(line);
  const size = parseFloat(css.fontSize);
  const u = size / FRIEND_LETTERS;
  const face = joyFace(css.fontFamily, css.fontWeight);
  const box = card.getBoundingClientRect();

  joyHide(piece, line);
  // Over the card and not in it: the card would cut his name off at its edge.
  const layer = joyMake(piece, gapView, 'jm-friend', { left: joyPx(box.left), top: joyPx(box.top), width: joyPx(box.width), height: joyPx(box.height) });
  const [mia, theo, bang] = now.map((b, i) => {
    const el = joyMake(piece, layer, 'jm-friend-word', {
      left: `${b.left - box.left}px`, top: `${b.top - box.top}px`, height: `${b.h}px`, lineHeight: `${b.h}px`,
      fontFamily: css.fontFamily, fontSize: css.fontSize, fontWeight: css.fontWeight, color: css.color, textShadow: css.textShadow,
      // They press on each other with the sides that touch, standing on the line.
      transformOrigin: `${['100%', '0%', '50%'][i]} ${b.h * face.base}px`,
    });
    el.textContent = b.text;
    return el;
  });

  const [run, hold, slide, all] = [330, 150, 180, 860];
  const push = was[0].left - now[0].left; // how far Mia has to move over
  const from = gapView.getBoundingClientRect().right - now[1].left + 10;
  const over = (x, sx = 1, sy = 1) => ({ transform: `translateX(${joyPx(x)}) scale(${sx},${sy})` });
  const words = (first, pressed, leaning) => [
    [0, { ...first, easing: 'cubic-bezier(.3,.3,.7,.85)' }],
    [run, { ...over(push), easing: ease(CURVE.rise) }],
    [run + 50, over(...pressed)],
    [run + hold, { ...over(...leaning), easing: ease(CURVE.skid) }],
    [run + hold + slide, over(0)],
    [all, over(0)],
  ];
  const k = u / 19.2; // the lean was drawn in px at 1080p
  joyFrames(piece, theo, words(over(from), [push - 2 * k, 0.93, 1.035], [push - 6 * k, 0.95, 1.03]), all);
  joyFrames(piece, mia, words(over(push), [push - 2 * k, 0.9, 1.05], [push - 6 * k, 0.92, 1.04]), all);

  // The "!" is squeezed between the two names, pops out over the newcomer and
  // stamps down behind him: its way across is done 70 ms before it lands.
  const start = (was[1].left - now[2].left) / u;
  const gap = ((now[0].left + now[0].w + now[1].left) / 2 + push - (now[2].left + now[2].w / 2)) / u;
  const pop = run + 35;
  const up = 5.8;
  const top = pop + 205;
  const land = top + 30 + 215;
  let across = [[pop + 70, gap], [land - 70, 0, [0.35, 0.15, 0.6, 1]]];
  // After a short first name (Jo, Eli; Mia is just long enough) it would come up
  // through WELCOME, which stands above. Then it is squeezed out sideways at
  // once, behind the newcomer's name, and is past WELCOME before it reaches it.
  const welcome = card.querySelector('.gap-welcome-kicker').getBoundingClientRect();
  const clear = Math.min(0, (welcome.right - now[2].left) / u);
  if (gap < clear - 0.25) {
    layer.insertBefore(bang, theo);
    // Its top at its tallest (1.14 times a capital), and when that is as high as WELCOME's foot.
    const room = (now[2].top + now[2].h * face.base - face.cap * size * 1.14 - welcome.bottom) / u;
    const past = pop + 205 * (1 - Math.sqrt(Math.max(0, 1 - (room + 0.25) / (up + 0.25)))) - 8;
    const left = land - 70 - past;
    // From there it keeps its speed and slows down on the way to its place.
    const speed = (clear - gap) / (past - pop);
    across = [[pop, gap], [past, clear, 'linear'], [land - 70, 0, [0.3, clear < 0 ? Math.min(1, (0.3 * speed * left) / -clear) : 1, 0.6, 1]]];
  }
  joyMove(piece, bang, track({
    x: [[0, start], [run - 25, start], [run, gap, CURVE.rise], ...across, [land, 0]],
    y: [[0, 0], [pop, 0.25, CURVE.sway], [top, -up, CURVE.rise], [top + 30, -up], [land, 0, CURVE.fall]],
    rotate: [[0, 0], [pop + 70, 0], [top + 10, 18, CURVE.sway], [land - 60, 0, CURVE.sway], [land, 0]],
    scaleX: [[0, 1], [run - 25, 1], [run, 0.72, CURVE.rise], [pop, 0.6, CURVE.sway], [pop + 100, 0.8, 'linear'], [pop + 190, 1.04, CURVE.sway], [pop + 280, 1, CURVE.sway], [land, 0.97, CURVE.fall], [land + 45, 1.13, CURVE.rise], [land + 180, 1, CURVE.sway]],
    scaleY: [[0, 1], [run, 1], [pop, 0.94, CURVE.sway], [pop + 50, 1.14, CURVE.rise], [top, 1, CURVE.sway], [land - 80, 1.03, 'linear'], [land, 1.08, CURVE.fall], [land + 45, 0.83, CURVE.rise], [land + 180, 1, CURVE.sway]],
  }), { u });
  // The card takes the knock: one short step back, once.
  for (const el of [card, layer]) joyMove(piece, el, track({ x: [[0, 0], [60, -0.32, CURVE.rise], [240, 0, CURVE.sway]] }), { at: run, u });
}

/* ── The marble: Journey's waiting screen, and Trek's card ────────────
   The small white ring beside the star swells into a marble, drops onto the
   wave, rolls down to the hollow, rocks to rest, sinks behind the wave, and the
   ring is back in its place. Nobody has to do anything; it is a ball on a hill,
   and people watch to see where it stops (well short of the corner button).

   On the waiting screen ("Large Group Time") once it has stood untouched for 40
   seconds, then about every three minutes; on Trek's card only after a check-in.
   Five a night at most, both screens together: the date and how many are kept in
   this browser, so a page that starts again does not start the count again. */
const MARBLE = { wait: 40000, every: 180000, aNight: 5, look: 2000, afterCheckin: 400, untouched: 10000 };
const MARBLE_NIGHT_KEY = 'journey.marbles'; // "2027-01-06 3"

/* The ground it rolls on: how far below the top of the wave's box (14% of the
   screen, 151.2 px at 1080p) the picture's upper edge lies, by % of the width.
   Journey's is the owner's demo; Trek's wave is another drawing with its own
   edge. The line is rounder than the picture only where the two waves cross in a
   corner (63%): the ball is too big to get into it. test/joy.test.mjs reads both
   waves out of style.css and compares. */
const MARBLE_GROUND = {
  journey: [[0, 21], [10, 36], [20, 39], [30, 36], [40, 34], [50, 37], [60, 58], [70, 69], [80, 71], [90, 67], [95, 62], [100, 52]],
  trek: [[0, 21], [10, 37], [20, 42], [30, 39], [40, 36], [50, 39], [60, 57], [70, 71], [80, 73], [90, 68], [95, 62], [100, 53]],
};
const MARBLE_WAVE = { height: 0.14, drawn: 151.2 };

/** A smooth line through a ground table: px below the top of the wave's box, at `p` % across. */
function marbleGround(table, p) {
  const at = Math.max(0, Math.min(100, p));
  let i = 0;
  while (i < table.length - 2 && at > table[i + 1][0]) i += 1;
  const [x0, y0] = table[i];
  const [x1, y1] = table[i + 1];
  const slope = (k) => {
    const a = table[Math.max(0, k - 1)];
    const b = table[Math.min(table.length - 1, k + 1)];
    return ((b[1] - a[1]) / (b[0] - a[0])) * (x1 - x0);
  };
  const t = (at - x0) / (x1 - x0);
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * slope(i) + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * slope(i + 1);
}

/** The screen with a wave that is up now: the waiting screen, Trek's card, or null. */
function marbleRoom() {
  if (!trekView.classList.contains('hidden')) return document.getElementById('trek-card');
  if (!journeyView.classList.contains('hidden') && !journeySplash.classList.contains('hidden')) return journeySplash;
  return null;
}

/* Works the whole way out before anything is asked for: where the ring stands
   now, and the roll from there. The numbers are the demo's, in px of a screen
   1920 wide (`s` real px each). Null when there is no ring (a phone held
   upright) or when, on a screen of another shape, the ball would not come to
   rest in the hollow or would roll too near the corner button. */
function marbleWay(club, room) {
  const ring = getComputedStyle(room, '::after');
  const k = parseFloat(ring.width) / 4.8; // the star and the ring are one drawing, 4.8 wide
  if (ring.display === 'none' || !(k > 0)) return null;
  const box = room.getBoundingClientRect();
  const s = box.width / 1920;
  const home = { x: parseFloat(ring.left) + 0.6 * k, y: parseFloat(ring.top) + 4.59 * k };
  const across = 3.1 * k;
  const waveTop = box.height * (1 - MARBLE_WAVE.height);
  const waveScale = (box.height * MARBLE_WAVE.height) / MARBLE_WAVE.drawn;
  const later = (x, from, to, a, b) => {
    const p = Math.max(0, Math.min(1, (x / 1920 - from) / (to - from)));
    return a + (b - a) * p * p * (3 - 2 * p);
  };
  const roll = joyModule.rollPath({
    surface: (x) => (waveTop + marbleGround(MARBLE_GROUND[club], x / 19.2) * waveScale) / s,
    r: across / 2 / s - 0.5,
    start: { x: home.x / s, y: home.y / s },
    vx: 620,
    gravity: 2500,
    bounce: 0.4,
    stopBefore: 0.9 * 1920,
    rest: 18,
    max: 9000,
    // The low rise at 40% is too low to see, so it may not hold the ball up; the hollow near 80% has to catch it.
    slope: (x) => later(x, 0.55, 0.82, 5, 27),
    drag: (x) => later(x, 0.55, 0.82, 0.22, 2.6),
  });
  const furthest = home.x / s + Math.max(...roll.track.x.map(([, x]) => x));
  if (!(roll.still < 9000) || roll.end.x < 0.6 * 1920 || furthest > 0.9 * 1920) return null;
  // Swells, waits a blink and drops; rests a moment, sinks, and the ring is back.
  const go = 410;
  const sink = go + roll.still + 200;
  const back = sink + 660 - 110;
  return { roll, home, k, s, across, go, sink, back, ms: back + 400 + 50 };
}

/** Rolls one if the screen is free, it is not too soon and there is one left for tonight. */
function rollMarble() {
  const room = marbleRoom();
  if (!journeyJoy || !room || Date.now() - marbleState.at < MARBLE.every || marblesTonight() >= MARBLE.aNight) return false;
  // Worked out once for a screen of this size.
  const club = room === journeySplash ? 'journey' : 'trek';
  const shape = `${club} ${room.clientWidth} ${room.clientHeight}`;
  if (marbleState.shape !== shape) {
    marbleState.shape = shape;
    marbleState.way = marbleWay(club, room);
  }
  const { way } = marbleState;
  if (!way) return false;
  const out = {};
  const rolls = journeyJoy.director.offer({
    id: 'marble',
    place: 'wave',
    kind: 'idle',
    ms: way.ms,
    play: (piece) => playMarble(piece, room, way, out),
    leave: () => marbleLeaves(out),
  });
  if (rolls) {
    marbleState.at = Date.now();
    marblesTonight(marblesTonight() + 1);
  }
  return rolls;
}

const marbleState = { at: -Infinity, standing: 0, night: '', done: 0, shape: '', way: null };

/** How many have rolled tonight; with a number, writes it down. */
function marblesTonight(done) {
  const now = new Date();
  const two = (n) => String(n).padStart(2, '0');
  const today = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  if (marbleState.night !== today) {
    marbleState.night = today;
    marbleState.done = 0;
    try {
      const [date, n] = (localStorage.getItem(MARBLE_NIGHT_KEY) || '').split(' ');
      if (date === today && Number(n) > 0) marbleState.done = Number(n);
    } catch { /* no storage: this page's own count */ }
  }
  if (done !== undefined) {
    marbleState.done = done;
    try { localStorage.setItem(MARBLE_NIGHT_KEY, `${today} ${done}`); } catch { /* the same */ }
  }
  return marbleState.done;
}

/* Every two seconds: has the waiting screen stood untouched long enough? */
function marbleWatch() {
  const now = Date.now();
  if (marbleRoom() !== journeySplash || joyCalm({ place: 'wave' })) {
    marbleState.standing = 0;
    return;
  }
  if (!marbleState.standing) marbleState.standing = now;
  if (now - Math.max(marbleState.standing, joyTouchedAt) >= MARBLE.wait) rollMarble();
}

/* Trek's number has just turned over for a child. */
function marbleAfterCheckin() {
  if (marbleRoom() === document.getElementById('trek-card') && Date.now() - joyTouchedAt > MARBLE.untouched) rollMarble();
}

function playMarble(piece, room, { roll, home, k, s, across, go, sink, back }, out) {
  const { CURVE, chain, together, track } = joyModule;
  const r = across / 2;
  // The ring leaves its place; its star stays (style.css cuts the one drawing in two).
  room.dataset.marble = 'out';
  piece.keep(() => { delete room.dataset.marble; });
  const layer = joyMake(piece, room, 'jm-marble');
  const ball = joyMake(piece, layer, 'jm-marble-ball', { left: joyPx(home.x - r), top: joyPx(home.y - r), width: joyPx(across), height: joyPx(across) });
  const size = joyMake(piece, ball, 'jm-marble-fit');
  const spin = joyMake(piece, size, 'jm-marble-fit');
  // Three stripes, so that it can be seen to turn.
  spin.innerHTML = '<svg viewBox="0 0 100 100"><g><circle class="jm-marble-fill" cx="50" cy="50" r="44.6"/><path class="jm-marble-stripes" d="M18,20H30V80H18ZM43,4H57V96H43ZM70,20H82V80H70Z"/></g><circle class="jm-marble-rim" cx="50" cy="50" r="44.6"/></svg>';
  joyFrames(piece, spin.querySelector('g'), [[0, { opacity: 0 }], [160, { opacity: 1 }]], 160, 110);

  // It swells where it is and drops. Squashed against the ground, not about its middle.
  const small = (((5.72 - 0.81) / 6.52) * 1.2 * k) / across; // the ring's own size
  const grow = [[0, small], [100, small * 0.8, CURVE.sway], [240, 1.08, CURVE.settle], [320, 1, CURVE.sway]];
  const { dur, x, y, rotate, scaleX, scaleY } = roll.track;
  const squash = { dur, scaleX, scaleY, y: scaleY.map(([ms, v, c]) => [ms, (1 - v) * r, c]) };
  const both = together([{ at: 0, track: track({ scaleX: grow, scaleY: grow }) }, { at: go, track: squash }]);
  joyMove(piece, size, both.track, { at: both.at });
  joyMove(piece, spin, { dur, rotate }, { at: go });
  // Down, along, to rest in the hollow; then it settles into the wave, slowly and then quicker.
  const [endX, endY] = [x[x.length - 1][1], y[y.length - 1][1]];
  const under = track({ x: [[0, endX], [660, endX]], y: [[0, endY], [660, endY + across / s + 14, [0.5, 0, 0.8, 0.6]]] });
  const whole = chain([{ at: go, track: { dur, x, y } }, { at: sink, track: under }]);
  joyMove(piece, ball, whole.track, { at: whole.at, u: s });
  // A copy of the waves stands in front of it, only while it sinks.
  piece.at(sink - 100, () => joyMake(piece, room, 'jm-marble-wave'));
  // And the ring is back beside its star: the same drawing, the other half of it.
  const ring = joyMake(piece, room, 'jm-marble-ring');
  const pops = piece.keep(ring.animate([{ transform: 'scale(0)', easing: `cubic-bezier(${CURVE.pop.join()})` }, { transform: 'scale(1)' }], { duration: 400, delay: back, fill: 'both' }));
  Object.assign(out, { piece, layer, ring, pops });
}

/** Cut short: gone in 280 ms, and the ring is back. */
function marbleLeaves({ piece, layer, ring, pops }) {
  if (!piece) return;
  const { MS, CURVE } = joyModule;
  const now = /^matrix\(([\d.]+)/.exec(getComputedStyle(ring).transform);
  const from = Math.max(0.02, now ? Number(now[1]) : 0);
  pops.cancel();
  piece.keep(ring.animate([{ transform: `scale(${from})` }, { transform: 'scale(1)' }], { duration: MS.exit, easing: `cubic-bezier(${CURVE.settle.join()})`, fill: 'both' }));
  piece.keep(layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: MS.exit, easing: `cubic-bezier(${CURVE.exit.join()})`, fill: 'both' }));
}

async function loadJoy() {
  if (window.journeyJoyModule) return window.journeyJoyModule;
  try {
    return await import(JOY_MODULE_URL);
  } catch {
    return null;
  }
}

if (!CONFIGURE_MODE) {
  loadJoy().then((module) => {
    if (module && typeof module.createDirector === 'function') startJoy(module);
  });
}
