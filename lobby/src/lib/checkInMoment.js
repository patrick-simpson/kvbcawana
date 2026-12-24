// @ts-check
// The words and sizes of one check-in moment, as pure functions, so the
// component (src/components/CheckInMoment.jsx) is only choreography.
//
// One moment for every kind of arrival, the catalog's club opener page
// played live: the child's club wave rises and carries the name. What
// changes between a birthday, a first-timer, a returning kid and a plain
// welcome is the kicker above the name, one line below it, and the hot
// sticker. The club colour never changes: the colour is the child's club.

import { BULGE, CURVE, toss, track } from '../../../shared/joy.js';
import { inkOverflow } from './brand.js';

/** @typedef {'birthday' | 'first' | 'back' | 'welcome' | 'book'} Moment */

/**
 * Priority: first-timer > finished book > birthday > welcome-back > welcome.
 * One clear moment per child (owner 2026-12-02): the kicker and the hot
 * sticker mark ONE thing. A first-timer's welcome is what the room needs to
 * give, so it keeps the moment (a brand-new child finishing a book is nearly
 * impossible anyway). A finished book beats a birthday week: it happens once
 * per book, on exactly one night, and this moment is the only place the
 * lobby ever celebrates it, while a birthday is still on the label (the
 * cake) and on the lobby's birthday slides. (A rostered birthday child is
 * never a first-timer, and the printer never sets both first-timer and
 * welcome-back, so the older order is unchanged where those meet.)
 * The streak and "+N SHARES!" are badges, not moments: they ride on any of them.
 * @param {{ isBirthday?: boolean, isFirstTimer?: boolean, welcomeBack?: boolean, bookDone?: string | null }} event
 * @returns {Moment}
 */
export function momentFor(event) {
  if (event.bookDone && !event.isFirstTimer) return 'book';
  if (event.isBirthday) return 'birthday';
  if (event.isFirstTimer) return 'first';
  if (event.welcomeBack) return 'back';
  return 'welcome';
}

const KICKERS = {
  birthday: 'Happy birthday',
  first: 'Welcome to Awana Clubs',
  back: 'Welcome back',
  welcome: 'Welcome',
  book: 'Congratulations',
};

/**
 * The small label-voice line above the name. A recap replayed after a
 * reconnect is not an arrival happening now, so it says so.
 * @param {{ presentation?: string }} event
 * @param {Moment} moment
 */
export function kickerFor(event, moment) {
  if (event.presentation === 'replay') return 'Also joined us tonight';
  return KICKERS[moment];
}

/**
 * The one line under the name, or null: the birthday-week ribbon from
 * src/lib/birthdayWeek.js ("Birthday this Friday!") and the club's own
 * phrase (Settings), joined, whichever are there.
 *
 * Every kind of arrival reads the same way (owner design review
 * 2026-10-13): the kicker and the sticker already say what is special, so
 * there is no stock tagline under the name. The old ones ("Hip hip hooray,
 * it's your special day!", "We're so glad you're here for the very first
 * time!", "Welcome back for a brand-new season!") repeated the kicker or the
 * sticker in filler words, and the birthday one was wrong on a Wednesday for
 * a Friday birthday (the printer's isBirthday flag covers the whole week).
 *
 * @param {Moment} _moment
 * @param {{ ribbon?: string | null, phrase?: string | null }} extras
 * @returns {string | null}
 */
export function sublineFor(_moment, { ribbon = null, phrase = null } = {}) {
  const parts = [ribbon, phrase].filter((p) => typeof p === 'string' && p.trim() !== '');
  return parts.length ? parts.join(' · ') : null;
}

/**
 * The hot sticker's lines, or null. Birthdays and first-timers only: the
 * catalog uses its one hot sticker for what is new or special, and a
 * sticker on every arrival would stop meaning anything. The birthday
 * sticker states the fact the printer sends (a birthday this week) instead
 * of repeating the kicker's "Happy birthday" a second time.
 * @param {Moment} moment
 * @returns {string[] | null}
 */
export function stickerFor(moment) {
  if (moment === 'birthday') return ['Birthday', 'week'];
  if (moment === 'first') return ['New!'];
  // A handbook book finished (owner 2026-12-02): the sticker carries a trophy over
  // these two words (CheckInMoment.jsx draws it); the book's name is the line under the name.
  if (moment === 'book') return ['Book', 'done!'];
  return null;
}

/**
 * The line under a finished book's name, in the kit's shout type (owner
 * 2026-12-02: "FINISHED THE HANGGLIDER BOOK!"), or null. `book` is the
 * station's cleaned title ("Hang Glider", "Sparks Wingrunner", "T&T Ultimate
 * Adventure Book 2"): a title that already says "book" is not told "book"
 * twice, and a leading "the" is not said twice either.
 * @param {unknown} book
 * @returns {string | null}
 */
export function bookWords(book) {
  if (typeof book !== 'string') return null;
  const name = book.replace(/\s+/g, ' ').trim().replace(/^the\s+/i, '').toUpperCase();
  if (!name) return null;
  return /\bBOOK\b/.test(name) ? `FINISHED ${name}!` : `FINISHED THE ${name} BOOK!`;
}

/**
 * The finished book's line size in u: the shout step (BOOK_LINE_U) shrunk just
 * enough to hold the words on ONE line in the name's column, never below
 * BOOK_LINE_MIN_U; only past that does it wrap between words.
 * @param {string} text  as displayed
 * @param {(text: string) => number} measure  advance width at 1em (shout face)
 * @param {number} [room]  the column's room in u
 * @returns {{ size: number, wraps: boolean }}
 */
export function bookLineSize(text, measure, room = NAME_ROOM_U) {
  const em = measure(String(text ?? ''));
  const fit = em > 0 ? room / em : BOOK_LINE_U;
  const size = Math.max(BOOK_LINE_MIN_U, Math.min(BOOK_LINE_U, fit));
  return { size: Math.round(size * 100) / 100, wraps: fit < BOOK_LINE_MIN_U };
}
export const BOOK_LINE_U = 3.4;
export const BOOK_LINE_MIN_U = 2.1;

/* ── The name's size ─────────────────────────────────────────────── */

// All in u, the moment's unit: 1u is 1% of a 16:9 stage's width (the CSS
// sets --u: min(1vw, 1.7778vh)). The name column runs from 24.6u to 3u shy
// of the right edge (.checkin__copy's left and right, which a test pins);
// NAME_ROOM leaves a little air for the hard shadow.
export const COPY_LEFT_U = 24.6;
export const COPY_RIGHT_U = 3;
export const NAME_ROOM_U = 71;
// The catalog's own steps: short names shout biggest. Sized to hold the
// approved mockup's cap heights (it was drawn in Galindo at 10u / 8.6u /
// 7.2u, whose caps stand 5.7% taller than Paytone One's at the same size),
// so each step is the mockup's times 1.057. BARTHOLOMEW (11 letters) takes
// the long step and runs 60u of the 71u column.
export const NAME_STEPS = [[6, 10.6], [9, 9.1], [Infinity, 7.6]];
export const NAME_MIN_U = 3.4;
// The name's line box: the mockup's line-height 1 at Galindo's size, held
// in u at the new sizes (1 / 1.057), so the kicker and the line under the
// name keep their places.
export const NAME_LINE_HEIGHT = 0.95;

/**
 * The name's room in u, for a stage `stageU` wide (100 on a 16:9 or squarer
 * screen) whose column must also end `clearU` in from the right edge: the
 * host's bottom-right control when this page is embedded (src/lib/embed.js;
 * app.css moves .checkin__copy's right edge by the same amount). The air
 * NAME_ROOM_U leaves for the shadow is kept. Standalone (`clearU` 0) it is
 * NAME_ROOM_U exactly, on any screen.
 * @param {number} stageU
 * @param {number} clearU
 */
export function nameRoomU(stageU, clearU) {
  const air = 100 - COPY_LEFT_U - COPY_RIGHT_U - NAME_ROOM_U;
  const column = stageU - COPY_LEFT_U - Math.max(COPY_RIGHT_U, clearU);
  return Math.min(NAME_ROOM_U, column - air);
}

/**
 * The name's font size in u: the catalog step for its length, shrunk just
 * enough to fit the column on one line, never below NAME_MIN_U. Measured, so
 * a wide name ("WILLIAM") shrinks where a narrow one of the same length
 * ("JILLIAN") does not, and a name never breaks between letters.
 *
 * `wraps` is true only when even the smallest size cannot hold the name on
 * one line AND it has a space to break at: then it may wrap between words
 * (never inside one).
 *
 * @param {string} name       as displayed (upper-cased)
 * @param {(text: string) => number} measure  advance width at 1em
 * @param {number} [room]     the column's room in u (nameRoomU); NAME_ROOM_U
 *                            unless the page is embedded
 * @returns {{ size: number, wraps: boolean }}
 */
export function nameSizeU(name, measure, room = NAME_ROOM_U) {
  const text = String(name ?? '');
  const len = [...text].length;
  const step = NAME_STEPS.find(([max]) => len <= max)?.[1] ?? 7.6;
  const em = measure(text);
  const fit = em > 0 ? room / em : step;
  const size = Math.max(NAME_MIN_U, Math.min(step, fit));
  return { size: Math.round(size * 100) / 100, wraps: fit < NAME_MIN_U && /\s/.test(text.trim()) };
}

// The kicker over the name (.checkin__kicker in app.css: Londrina Solid at
// 2.5u, tracked 0.07em, 0.9u above the name's box; a test pins the three).
// Londrina's caps sit 0.1465em above the bottom of its line box, so a mark on
// the name may rise that far past the margin, and no closer than
// NAME_MARK_CLEAR_U to the kicker's letters.
export const KICKER_U = 2.5;
export const KICKER_TRACKING = 0.07;
export const KICKER_MARGIN_U = 0.9;
export const KICKER_FOOT = 0.1465;
export const NAME_MARK_CLEAR_U = 0.3;
// The name's hard shadow (.checkin__name's text-shadow offset), which hangs
// below a mark as it does below the letters.
export const NAME_SHADOW_U = 0.45;

/**
 * The letters of `name` that sit under the kicker: those that start within
 * `kickerU` (the kicker's width, in u) plus the clear space, set at `sizeU`.
 * Only a mark on one of them can meet the kicker's letters.
 * @param {string} name   as displayed
 * @param {number} kickerU
 * @param {number} sizeU
 * @param {(text: string) => number} measure  advance width at 1em
 */
export function nameUnderKicker(name, kickerU, sizeU, measure) {
  const letters = [...String(name ?? '').normalize('NFC')];
  let under = '';
  for (const ch of letters) {
    if (measure(under) * sizeU > kickerU + NAME_MARK_CLEAR_U) break;
    under += ch;
  }
  return under;
}

/**
 * The name's line box, in em: its line height, and the padding a tall mark
 * needs to stay clear of its neighbours. Paytone One draws the marks over and
 * under its capitals tall (JOSÉ's accent reaches 1.045em, NGUYỄN's 1.161em,
 * ȘTEFAN's comma -0.351em, against a plain name's box from 0.737em to
 * -0.213em). Above the name is the kicker: a mark on a letter under it
 * (`under`, from nameUnderKicker) may rise into the kicker's margin and the
 * empty foot of its line, and the name drops the kicker just far enough
 * beyond that to keep NAME_MARK_CLEAR_U off its letters (a mark past the
 * kicker's end has open wave above it and needs nothing). Below is the line
 * under the name, when there is one (`line`): a hanging mark and its shadow
 * get room above it; with no line, the mark hangs into the margin over the
 * screen's edge, where nothing is. A name that wraps also opens its rows
 * until one row's marks clear the next.
 * @param {{ under: { ascent: number, descent: number }, whole: { ascent: number, descent: number } }} ink
 *   in em (inkEm): of the letters under the kicker, and of the whole name
 * @param {{ sizeU: number, line?: boolean, wraps?: boolean }} at
 * @returns {{ lineHeight: number, padTop: number, padBottom: number }}
 */
export function nameBox({ under, whole }, { sizeU, line = false, wraps = false }) {
  const lineHeight = wraps
    ? Math.max(NAME_LINE_HEIGHT, Math.ceil((whole.ascent + whole.descent + 0.1) * 100) / 100)
    : NAME_LINE_HEIGHT;
  const room = (KICKER_MARGIN_U + KICKER_FOOT * KICKER_U - NAME_MARK_CLEAR_U) / sizeU;
  const top = Math.max(0, inkOverflow(wraps ? whole : under, lineHeight).top - room);
  const shadow = NAME_SHADOW_U / sizeU;
  const bottom = line ? inkOverflow({ ascent: 0, descent: whole.descent + shadow }, lineHeight).bottom : 0;
  /** @param {number} n */
  const up = (n) => (n > 0 ? Math.ceil(n * 1000 - 1e-6) / 1000 : 0);
  return { lineHeight, padTop: up(top), padBottom: up(bottom) };
}

/**
 * Per-letter animation costs a spring per glyph; past this many letters the
 * name animates per word instead, which reads the same from across a lobby.
 */
export const PER_LETTER_MAX = 14;

/* ── How a run arrives ───────────────────────────────────────────── */

/**
 * The club-colour front wave rises this long (seconds) after the deep one at
 * the start of a run, over the brand's wipe. CheckInMoment.jsx reads it, and
 * so does the "UP NEXT" chip that rides that wave (UpNextChip.jsx), so the
 * chip can never land before the wave it sits on.
 */
export const FRONT_WAVE_DELAY = 0.07;

/* ── The name gets tossed and caught (joyful move 1) ─────────────── */

// Owner 2026-12-23, from the demo ("I like all eight of the moves you
// suggested"; docs/rules/joy.md): once the name has stood long enough to read,
// the club's wave throws its letters up and catches them again. Every number
// here is the approved demo's, for a five-letter name under WELCOME; what
// follows below only says what other names, kickers and badges do with them.

/** When the wave winds up, in ms after the moment began, or after this child flipped in. */
export const TOSS_AT = Object.freeze({ first: 2200, flip: 3000 });
/** The toss needs this much of the child's time left, or there is none. */
export const TOSS_ROOM_MS = 2200;

/**
 * When this child's name is tossed (ms after they came on), or null: their
 * time on screen is never made longer for it.
 * @param {{ step: number, holdMs: number }} at
 */
export function tossAt({ step, holdMs }) {
  const at = step === 0 ? TOSS_AT.first : TOSS_AT.flip;
  return holdMs - at >= TOSS_ROOM_MS ? at : null;
}

/** A letter leaves this long after the one before it; a long name's letters closer, so that all are up within the spread. */
const EACH_MS = 45;
const SPREAD_MS = 360;
/** How high, in u: the letters the kicker stands on, and the ones with open wave over them. */
const UPS_UNDER = [4.6, 5.1, 4.8, 5, 4.7];
const UPS_FREE = [7.2, 8, 6.9, 7.6, 7];
/** ...and all of them when a badge or a line under the name leaves less room. */
const UPS_LOW = [1.9, 2.1, 2.2, 2];
const LEANS = [6, 5, 4, 7];
/** Air between a letter and what is over it, in u. */
const AIR_U = 0.3;
const KICKER_UP = 4.75;
const KICKER_UP_LOW = 2.2;
const KICKER_LEAN = 4;
/** WELCOME, the kicker the demo tossed, is this wide: a longer one leans and squashes less, so that its ends travel no further. */
const KICKER_W = 9.6;
/** A piece leaves its wind-up this long after it began (the toss's own dip). */
const WIND_UP_MS = 180;
const LETTER = Object.freeze({ dip: 0.9, depth: 0.16, stretch: 0.08, rebound: 0.05, rise: 300, hang: 90, fall: 270 });
const KICKER = Object.freeze({ dip: 0.9, depth: 0.12, stretch: 0.04, rebound: 0.06, rise: 285, hang: 190, fall: 270 });
/**
 * A tossed whole word is squashed as deep as a letter but gets hardly any wider:
 * each end moves out this far at most, in u, and never over a quarter of the
 * space between two words. As wide as the squash makes a letter, ELIZABETH GRACE
 * ran together into one word.
 */
const WORD_OUT_U = 0.3;
/** Letters whose right shoulder is open, so the next one may lean toward them. */
const OPEN_RIGHT = /[AL]$/;

/**
 * The upper edge of the two waves together, every 5% of the way across, as a
 * share of the moment's height: no letter may go over it, or it stands white
 * on pale sky (checkInMoment.test.js holds it to the kit's own wave).
 */
export const WAVE_EDGE = Object.freeze([
  0.86, 0.8, 0.762, 0.744, 0.742, 0.749, 0.761, 0.772, 0.777, 0.773, 0.752, 0.773, 0.777, 0.77, 0.758, 0.746, 0.741, 0.749, 0.778, 0.829, 0.912,
]);
/** The lowest that edge gets between two places (shares of the width), as a share of the height. @param {number} from @param {number} to */
export function waveEdge(from, to) {
  const at = (/** @type {number} */ x) => {
    const i = Math.max(0, Math.min(1, x)) * (WAVE_EDGE.length - 1);
    const a = Math.floor(i);
    return WAVE_EDGE[a] + ((WAVE_EDGE[a + 1] ?? WAVE_EDGE[a]) - WAVE_EDGE[a]) * (i - a);
  };
  let low = Math.min(at(from), at(to));
  WAVE_EDGE.forEach((v, i) => { const x = i / (WAVE_EDGE.length - 1); if (x > from && x < to) low = Math.min(low, v); });
  return low;
}

/**
 * @typedef {{ x: number, w: number, top: number, foot: number }} Spot in u, from the moment's left and from its foot up
 * @typedef {import('../../../shared/joy.js').Track} Track
 */

/**
 * The whole toss, worked out in u from where the pieces stand. Pure: the
 * component's helper (nameToss.js) measures the pieces and plays the answer.
 *
 * WELCOME sits on the first letters: it goes up on top of them, never touched,
 * and comes down after them. A badge beside it stays where it is, so a letter
 * under one only goes up as far as the badge's foot. Neighbours never lean
 * toward each other unless one of them is open at the shoulder.
 *
 * @param {{
 *   pieces: Array<Spot & { text: string }>, kicker: Spot | null, badges: Spot[], line: boolean,
 *   width: number, height: number, reverse?: boolean,
 * }} o  `pieces` the letters (or whole words) in reading order; `line` a line stands under the name;
 *   `width` and `height` the moment's own; `reverse` Backwards Night: the last letter goes first
 */
export function tossPlan({ pieces, kicker, badges, line, width, height, reverse = false }) {
  const low = line || badges.length > 0;
  const soft = low ? 0.55 : 1;
  const n = pieces.length;
  const each = Math.min(EACH_MS, SPREAD_MS / Math.max(1, n - 1));
  const edge = (/** @type {Spot} */ s) => waveEdge(s.x / width, (s.x + s.w) / width) * height;
  /** How much higher a leaning piece's corner is. @param {number} w @param {number} lean */
  const corner = (w, lean) => (w / 2) * Math.sin((Math.abs(lean) * Math.PI) / 180);

  let kickerUp = 0;
  let kickerLean = 0;
  if (kicker) {
    kickerLean = KICKER_LEAN * soft * Math.min(1, KICKER_W / kicker.w);
    kickerUp = Math.max(0, Math.min(low ? KICKER_UP_LOW : KICKER_UP, edge(kicker) - AIR_U - kicker.top - corner(kicker.w, kickerLean)));
  }
  const over = (/** @type {Spot} */ s, /** @type {Spot} */ p) => s.x < p.x + p.w + AIR_U && s.x + s.w > p.x - AIR_U;
  // A tall mark under the kicker has hardly any air over it: then the kicker leaves first.
  const tight = kicker != null && pieces.some((p) => over(p, kicker) && kicker.foot - p.top < 1);
  const lead = tight ? 60 : 0;

  const words = pieces.some((p) => [...p.text].length > 1);
  const spaces = pieces.slice(1).map((p, i) => p.x - pieces[i].x - pieces[i].w).filter((space) => space > 0);
  const out = Math.min(WORD_OUT_U, ...spaces.map((space) => space / 4));
  /** The same toss, a word's ends no further out than that. @param {Track} t @param {number} w @param {number} depth */
  const narrow = (t, w, depth) => {
    const share = Math.min(1, out / ((w / 2) * depth * BULGE));
    return track({ ...t, scaleX: /** @type {any} */ (t.scaleX?.map(([ms, v, c]) => [ms, 1 + (v - 1) * share, c])) });
  };

  let free = 0;
  let lean = 1;
  const letters = pieces.map((p, i) => {
    const under = kicker != null && over(p, kicker);
    // The first leans away from the rest; from then on the same way, until a shoulder is open.
    if (i === 0) lean = -1;
    else if (lean < 0) lean = 1;
    else if (OPEN_RIGHT.test(pieces[i - 1].text)) lean = -1;
    // A whole word is wide: it leans only so far that its end goes up half a u.
    const leaning = lean * Math.min(LEANS[i % LEANS.length] * soft, (Math.asin(Math.min(1, 1 / p.w)) * 180) / Math.PI);
    const want = low ? UPS_LOW[i % UPS_LOW.length] : under ? UPS_UNDER[i % UPS_UNDER.length] : UPS_FREE[free++ % UPS_FREE.length];
    const roof = Math.min(
      edge(p),
      under ? kicker.foot + kickerUp : Infinity,
      ...badges.filter((b) => over(p, b)).map((b) => b.foot),
    );
    // With no air at all (a tall mark under a badge) it only squashes with the others.
    const air = Math.max(0, roof - AIR_U - p.top - corner(p.w, leaning));
    const up = Math.min(want, air);
    const tilt = up > 0 ? leaning : 0;
    const stretch = Math.min(LETTER.stretch, Math.max(0, air - up / 2) / (p.top - p.foot));
    const go = Math.sqrt(Math.max(0.4, up) / 6);
    const at = lead + (reverse ? n - 1 - i : i) * each;
    const o = { ...LETTER, dip: LETTER.dip * soft, depth: LETTER.depth * soft, up, tilt, stretch, rise: LETTER.rise * go, fall: LETTER.fall * go };
    return { at, up, tilt, under, hit: at + WIND_UP_MS + o.rise + o.hang + o.fall, track: words ? narrow(toss(o), p.w, o.depth) : toss(o) };
  });
  const hits = letters.map((l) => l.hit);
  const firstHit = Math.min(...hits);
  const lastHit = Math.max(...hits);

  /** @type {{ at: number, track: Track } | null} */
  let word = null;
  if (kicker && kickerUp > 0) {
    const go = Math.sqrt(kickerUp / KICKER_UP);
    const at = tight ? 0 : 20;
    const o = { ...KICKER, dip: KICKER.dip * soft, depth: KICKER.depth * soft * Math.min(1, (2 * KICKER_W) / kicker.w), up: kickerUp, tilt: kickerLean, rise: KICKER.rise * go, fall: KICKER.fall * go };
    // Down after the last letter under it, however many there are.
    const landed = Math.max(0, ...letters.filter((l) => l.under).map((l) => l.hit)) + 100;
    word = { at, track: toss({ ...o, hang: Math.max(o.hang, landed - (at + WIND_UP_MS + o.rise + o.fall)) }) };
  }

  // The wave does the throwing: it sinks with the letters, heaves, and gives when they land.
  const heave = (/** @type {number} */ share, /** @type {number} */ lag) => {
    const k = share * soft;
    const rest = Math.min(640, firstHit - 60);
    return track({ scaleY: [
      [0, 1], [lag, 1], [lag + 130, 1 - 0.05 * k, CURVE.sway], [lag + 180, 1 - 0.05 * k], [lag + 330, 1 + 0.06 * k, CURVE.rise],
      [lag + rest, 1 - 0.01 * k, CURVE.sway], [firstHit + lag, 1, CURVE.sway], [lastHit + 70 + lag, 1 - 0.022 * k, CURVE.sway],
      [lastHit + 300 + lag, 1 + 0.007 * k, CURVE.sway], [lastHit + 520 + lag, 1, CURVE.sway],
    ] });
  };
  const front = heave(1, 0);
  const back = heave(0.8, 70);
  /** The doodles over the front wave ride on it; the club's mark never does. @param {number} up how high over the moment's foot it stands, in u */
  const ride = (up) => track({ y: /** @type {NonNullable<Track['scaleY']>} */ (front.scaleY).map(([ms, v, c]) => /** @type {any} */ ([ms, (1 - v) * up, c])) });
  // The badges stay put and only feel the landing.
  const knock = track({ scaleY: [[0, 1], [firstHit, 1], [firstHit + 60, 0.98, CURVE.rise], [lastHit + 60, 0.985, CURVE.sway], [lastHit + 290, 1.003, CURVE.sway], [lastHit + 520, 1, CURVE.sway]] });

  const ends = [...letters, ...(word ? [word] : [])].map((l) => l.at + l.track.dur);
  return { letters, kicker: word, kickerUp, front, back, ride, knock, ms: Math.max(back.dur, knock.dur, ...ends) };
}

/**
 * Three drops jump off the top of the wave and fall back in behind it, never
 * two in step: where each starts (u from the left, u over the moment's foot),
 * how wide it is, how high and how far it goes, when, and how long it is up.
 */
export const DROPS = Object.freeze([
  { x: 63.8, y: 16.67, d: 2.6, up: 4.4, over: 2.2, at: 30, ms: 640 },
  { x: 69.27, y: 16.67, d: 1.77, up: 10.4, over: 3.4, at: 60, ms: 960 },
  { x: 74.48, y: 16.15, d: 1.25, up: 7.4, over: 5, at: 100, ms: 820 },
]);
/** The wave starts them this long into the toss, as it heaves. */
export const DROPS_AT = 125;
/** One drop's way: it starts 5u down behind the wave, so it is out of sight before and after. @param {typeof DROPS[number]} drop */
export const dropTrack = ({ up, over, ms }) => toss({ up: up + 5, over, depth: 0, stretch: 0.12, rise: ms * 0.51, hang: 0, fall: ms * 0.49 });

/* ── How long a run takes to leave ───────────────────────────────── */

// The waves drop last when a run ends (seconds): the front wave, then the
// deep one behind it. CheckInMoment.jsx reads these, so the two can't drift.
export const WAVE_EXIT = {
  front: { delay: 0.12, duration: 0.48 },
  back: { delay: 0.19, duration: 0.48 },
};

/**
 * The whole run's exit, in ms, rounded up with a frame to spare. The queue
 * never starts the next run's hold before this has passed: the Overlay only
 * mounts a new run once the old one has fully left (AnimatePresence
 * mode="wait"), so a shorter gap would spend the next child's time on screen
 * on the previous child's exit.
 */
export const RUN_EXIT_MS = Math.ceil(
  Math.max(...Object.values(WAVE_EXIT).map((w) => (w.delay + w.duration) * 1000)) + 30,
);

/** "+N SHARES!" (owner 2026-11-21): the badge's words, or null when there is nothing to celebrate. @param {unknown} n */
export function sharesWords(n) {
  return typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 500 ? `+${n} ${n === 1 ? 'SHARE' : 'SHARES'}!` : null;
}

/** A week this big gets the coin shower (owner 2026-11-21: "coin shower at 5+"). */
export const SHARES_SHOWER_AT = 5;

/**
 * "10 WEEKS IN A ROW!" (owner 2026-12-02): the badge's words, every week once a
 * child's streak is 6 or more (the same rule as the tag's flame), else null.
 * @param {unknown} n
 */
export function streakWords(n) {
  return typeof n === 'number' && Number.isInteger(n) && n >= STREAK_MIN && n <= STREAK_MAX ? `${n} WEEKS IN A ROW!` : null;
}
export const STREAK_MIN = 6;
export const STREAK_MAX = 520;

/* ── The badges on the kicker's line ─────────────────────────────── */

// The kicker and its badges ("+N SHARES!" sun plate, "N WEEKS IN A ROW!" hot
// plate with a flame) share one line over the name, shares first. Each badge is
// a shout plate at BADGE_U; with both the line can be wider than the name's
// column, so the badges shrink together, measured, down to BADGE_MIN_SCALE;
// past that the row wraps (the badges go on the line above the kicker, CSS
// wrap-reverse), never into the name.
export const BADGE_U = 2.75;
export const BADGE_MIN_SCALE = 0.72;
// One plate's side padding (1.2u each) and the flame mark with its gap, in u at BADGE_U.
export const BADGE_PAD_U = 2.4;
export const BADGE_FLAME_U = 3.6;
export const HEAD_GAP_U = 1.4;

/**
 * The scale (BADGE_MIN_SCALE..1) that lets the kicker and every badge share one
 * line in `room` u, or the minimum when even that is not enough.
 * @param {{ kickerU: number, badges: { text: string, flame?: boolean }[], room?: number }} at
 * @param {(text: string) => number} measure  advance width at 1em (shout face)
 */
export function badgeScale({ kickerU, badges, room = NAME_ROOM_U }, measure) {
  if (!badges.length) return 1;
  // The words and the flame scale; each plate's padding and the gap between do not (CSS keeps them in u).
  const scaling = badges.reduce((sum, b) => sum + measure(b.text) * BADGE_U + (b.flame ? BADGE_FLAME_U : 0), 0);
  const fixed = badges.length * (BADGE_PAD_U + HEAD_GAP_U);
  const fit = (room - kickerU - fixed) / scaling;
  if (!(fit > 0)) return BADGE_MIN_SCALE;
  // Rounded DOWN, so the rounding can never push the row past the column.
  return Math.floor(Math.max(BADGE_MIN_SCALE, Math.min(1, fit)) * 100 + 1e-9) / 100;
}
