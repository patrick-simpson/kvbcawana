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

   The two `var`s are `var` on purpose: 25-trek.js and 29-transition-gap.js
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
   and while that is up this page's own moves are quiet altogether. */
function joyCalm() {
  return (
    document.hidden ||
    previewMode ||
    journeyLessonRunning() ||
    readerOverlayOpen() ||
    !settingsPanel.classList.contains('hidden') ||
    !checkinView.classList.contains('hidden') ||
    !gapView.classList.contains('hidden') ||
    scriptureUp() ||
    ceremonyMirrorShowing() ||
    shareState.up ||
    !!motionStinger
  );
}

/** Is something still moving this element (its entrance)? */
function joyMoving(el) {
  return typeof el.getAnimations === 'function' && el.getAnimations().length > 0;
}

function startJoy(module) {
  joyModule = module;
  const director = module.createDirector({
    still: () => JOY_LOW_POWER || !motionOn() || typeof Element.prototype.animate !== 'function',
    places: {
      'journey-chip': () => !journeyView.classList.contains('hidden') && !journeyChip.classList.contains('hidden') && !joyMoving(journeyChip),
      'trek-chip': () => !trekView.classList.contains('hidden') && !trekChip.classList.contains('hidden') && !joyMoving(trekChip),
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

/** One move from shared/joy.js on an element (x and y in px). */
function joyMove(piece, el, track, at = 0) {
  const { keyframes, options } = joyModule.asWaapi(track, joyPx, { at });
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
