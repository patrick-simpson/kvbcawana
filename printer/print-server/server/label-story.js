'use strict';
// The "Storybook" name tag (owner's pick, 2026-12-22): 4 x 2 inches, pure black and white.
// Rules and reasons: docs/rules/labels.md.
//
// One plan for every tag, so a leader always looks in the same places:
//   top left      the first name, as big as the paper allows
//   under it      the last name, then where to go, then tonight's good news
//   bottom right  the club's own mark, white on a black hill
//   bottom left   allergies and "No photos", each a picture with its word (three or more of
//                 them get the whole foot of the tag)
//   what is left  the club's picture (label-art/), a different one every week
//
// How it works: readTag() turns the caller's fields into what the tag says, arrange() tries many
// layouts on paper that does not exist yet and keeps the best one, paint() draws that layout, once
// at 1200 x 600 and once at 812 x 406, the exact dots of the church's label printer. The two are
// the same drawing, not one a shrunk copy of the other, so nothing is resized on its way to paper.
//
// It never reads the config or the clock: the same input always gives the same bytes. And it
// THROWS rather than guess: a letter our fonts do not have, a safety sign without a place, a
// picture that will not draw. label-render.js then draws the old label, so a child always gets one.
const { createCanvas } = require('@napi-rs/canvas');
const zlib = require('zlib');
const brand = require('../brand');
const lazy = require('./lazy');
const { allergyWord, isAllergyToken } = require('./allergies');
const { fill, sparkle, K, W, Path2D } = require('./label-art/kit');
const icons = require('./label-art/icons');
const { clubMark, cutMark } = require('./label-art/marks');
const { makeGround } = require('./label-art/ground');
const { pickPicture, setFor } = require('./label-art/index');
const $eligibility = lazy('./eligibility');
const $labelRender = lazy('./label-render');

// Every measure below is in units of the 1200 x 600 drawing: 300 to the inch.
const PAPER_W = 1200;
const PAPER_H = 600;
const DOTS_203 = 812;                    // 4 inches at 203 dots to the inch
const EDGE = 20;                         // white all round: labels drift a little in the printer
const FOOT = PAPER_H - EDGE;             // where the ground ends
const BAR = 37;                          // the no-photo bar along the top (owner 2026-12-22: "a black bar on top")
const BURST_R = 90;                      // the round-number-night burst
const PICTURE_MIN = 130;                 // a smaller picture than this is a smudge: leave it out
const PICTURE_MAX = 350;
const CROWDED = 'there is not enough room';

// Our own reasons for not drawing a tag. They never hold a name, so they may be logged (canSay).
class CannotDraw extends Error { get canSay() { return true; } }

// ── The lettering ────────────────────────────────────────────────────────────
// The owner's typefaces. `fat` thickens a face's thin strokes a hair, so a thermal head prints
// them whole; Playfair never goes under weight 800 for the same reason. `apart` opens Londrina up:
// its letters stand so close that on 203 dots to the inch "T&T!" ran together and read "T&TI".
// `book` is the small white words on a ribbon, where Londrina's W filled in and its "!" read "l".
const LONDRINA = { family: 'Londrina Solid Black', apart: 0.045 };
const STOCK = {
  name: { family: 'Paytone One' }, last: { family: 'Figtree', wght: 700 }, info: { family: 'Figtree', wght: 800 },
  sign: LONDRINA, num: { family: 'Paytone One' }, tag: LONDRINA, book: { family: 'Figtree', wght: 800 },
};
const COMIC = {
  name: { family: 'Comic Neue Bold', fat: 0.008, apart: 0.015 }, last: { family: 'Comic Neue Bold' }, info: { family: 'Comic Neue Bold', fat: 0.014 },
  sign: { family: 'Comic Neue Bold', fat: 0.03 }, num: { family: 'Comic Neue Bold', fat: 0.04 }, tag: { family: 'Comic Neue Bold', fat: 0.03 },
  book: { family: 'Comic Neue Bold', fat: 0.012 },
};
const PLAYFAIR = {
  name: { family: 'Playfair Display', wght: 900, fat: 0.006 }, last: { family: 'Playfair Display', wght: 800, fat: 0.012 },
  info: { family: 'Playfair Display', wght: 800, fat: 0.03 }, sign: { family: 'Playfair Display', wght: 900, fat: 0.012 },
  num: { family: 'Playfair Display', wght: 900, fat: 0.012 }, tag: LONDRINA,   // Playfair's figures dance up and down
  book: { family: 'Playfair Display', wght: 900, fat: 0.012 },
};
const CLUB_VOICES = { puggle: COMIC, cubbie: COMIC, trek: PLAYFAIR, journey: PLAYFAIR };
// A word the club's face cannot write is set whole in the first of these that can.
const BACKUPS = [{ family: 'Paytone One' }, PLAYFAIR.info];

const UNIT = 400;                        // measured once this big, then scaled by arithmetic
const pen = createCanvas(8, 8).getContext('2d');   // it only measures

function lettering(clubKey) {
  const voices = CLUB_VOICES[clubKey] || STOCK;
  const chosen = new Map(), units = new Map();

  function voiceFor(role, text) {
    const id = `${role}\n${text}`;
    if (!chosen.has(id)) {
      const can = [voices[role], STOCK[role], ...BACKUPS].filter((f) => brand.fontCovers(f.family, text));
      // Playfair's noughts are as low as an o: "8:00pm" on a Trek tag read "8:oopm".
      const v = (/:00/.test(text) && can.find((f) => f.family !== 'Playfair Display')) || can[0];
      if (!v) throw new CannotDraw('our fonts do not have every letter');
      chosen.set(id, v);
    }
    return chosen.get(id);
  }
  function setPen(x, voice, size) {
    x.font = `${size}px "${voice.family}"`;
    x.fontVariationSettings = voice.wght ? `"wght" ${voice.wght}` : 'normal';
    x.letterSpacing = `${(voice.apart || 0) * size}px`;
    x.textAlign = 'left';
    x.textBaseline = 'alphabetic';
  }
  // Width, and how far the ink reaches left of the start (less than 0: it starts to the right of
  // it, as an E does), above and below the line.
  function measure(role, size, text) {
    const id = `${role}\n${text}`;
    if (!units.has(id)) {
      const voice = voiceFor(role, text);
      setPen(pen, voice, UNIT);
      const m = pen.measureText(text), fat = (voice.fat || 0) / 2;
      units.set(id, {
        w: m.width / UNIT, left: m.actualBoundingBoxLeft / UNIT + fat,
        up: m.actualBoundingBoxAscent / UNIT + fat, down: Math.max(0, m.actualBoundingBoxDescent / UNIT) + fat,
      });
    }
    const u = units.get(id);
    return { w: u.w * size, left: u.left * size, up: u.up * size, down: u.down * size };
  }
  const capitals = (role, size) => measure(role, size, 'H').up;
  const widest = (role, size, words) => Math.max(...words.map((t) => measure(role, size, t).w));
  /** The biggest size from max down to min at which the words are no wider than `room`, or 0. */
  function fit(role, words, room, max, min) {
    const list = Array.isArray(words) ? words : [words];
    const size = Math.min(max, Math.floor(room / Math.max(widest(role, 1, list), 0.001)));
    return size >= min ? size : 0;
  }
  function write(x, role, size, text, left, line, ink = K) {
    const voice = voiceFor(role, text);
    setPen(x, voice, size);
    x.fillStyle = ink;
    x.fillText(text, left, line);
    if (voice.fat) {
      x.strokeStyle = ink; x.lineWidth = voice.fat * size; x.lineJoin = 'round';
      x.strokeText(text, left, line);
    }
  }
  /** Each letter's own box, from the top of the capitals, so a picture can tuck in beside the tail
   *  of a y but never sits on top of a full stop. */
  function letters(role, size, text, left, line) {
    const boxes = [], tall = capitals(role, size);
    let done = '';
    for (const ch of text) {
      const at = done ? measure(role, size, done).w : 0;
      done += ch;
      if (ch === ' ') continue;
      const m = measure(role, size, ch);
      boxes.push({ x0: left + at, y0: line - Math.max(m.up, tall), x1: left + measure(role, size, done).w, y1: line + m.down });
    }
    return boxes;
  }
  const numberFont = (x) => (size) => { setPen(x, voiceFor('num', '0123456789'), size); return x.font; };
  return { measure, capitals, widest, fit, write, letters, numberFont };
}

// ── What the tag says ────────────────────────────────────────────────────────

// Spelling as a person writes it: curly apostrophes, single spaces, and no emoji (the label
// fonts have none; the icons say it instead).
function tidy(value) {
  return String(value == null ? '' : value).normalize('NFC')
    .replace(/[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D]/gu, ' ')
    .replace(/"([^"]*)"/g, '“$1”').replace(/['`]/g, '’')
    .replace(/\s+/g, ' ').trim();
}
/** No longer than `max` letters, and never cut in the middle of a word when there is a choice. */
function shorten(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max + 1), at = cut.lastIndexOf(' ');
  return (at > max / 2 ? cut.slice(0, at) : text.slice(0, max)).replace(/[\s,;:·–—-]+$/, '');
}
const wholeNumber = (v, min, max) => {
  const n = v === null || v === undefined || v === '' ? NaN : Math.floor(Number(v));
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
};

// The allergies with a picture of their own: [the word under the picture, the words beside it].
const PICTURED = {
  NUTS: ['Nuts', 'Nut', 'allergy'], DAIRY: ['Dairy', 'Dairy', 'allergy'], GLUTEN: ['Gluten', 'Gluten', 'allergy'],
  EGG: ['Eggs', 'Egg', 'allergy'], DYE: ['Food dye', 'Food dye', 'allergy'], PHOTO: ['No photos', 'No', 'photos'],
};
// "Bee stings" under a sign, but "Bee sting allergy" beside one.
const BESIDE = {
  BEES: 'Bee sting', WASP: 'Wasp', BITES: 'Insect bite', CATS: 'Cat', DOGS: 'Dog', HORSES: 'Horse', PETS: 'Pet',
  BERRIES: 'Berry', ADHESIVE: 'Bandage', ANTIBIOTICS: 'Antibiotic',
};
/** One safety sign. An allergy we have no picture for gets the warning sign with its word, and a word
 *  that is not on our own list (allergies.js) never prints: it could be anything a parent wrote. */
function safetySign(token) {
  const code = String(token == null ? '' : token).trim().toUpperCase();
  if (Object.prototype.hasOwnProperty.call(PICTURED, code)) {
    const [word, ...beside] = PICTURED[code];
    return { picture: code, word, beside };
  }
  const word = isAllergyToken(code) ? allergyWord(code) : 'Allergy';
  const beside = word === 'Allergy' ? ['Allergy'] : [BESIDE[code] || word, code === 'SEASONAL' ? 'allergies' : 'allergy'];
  return { picture: 'OTHER', word, beside };
}

/** The caller's fields (generateLabel, label-render.js) as the words, signs and switches of a tag. */
function readTag(input) {
  const tpl = input.template && typeof input.template === 'object' && !Array.isArray(input.template) ? input.template : {};
  const on = (name) => tpl[name] !== false;       // every switch is on unless it was turned off
  const extras = input.extras || {};
  const backwards = input.backwards === true;
  const turn = (s) => (backwards ? $labelRender.backwardsWords(s) : s);
  const clubName = shorten(tidy(input.clubName), 40);
  const clubKey = $eligibility.clubKey(clubName) || '';
  const stepUp = !!input.stepUp;

  let first = tidy(turn(tidy(input.firstName))), last = on('showLastName') ? tidy(turn(tidy(input.lastName))) : '';
  if (!first) { first = last; last = ''; }
  if (!first) throw new CannotDraw('there is no name on it');
  const initial = tidy(input.middleInitial).slice(0, 1).toUpperCase();

  // The six clubs have an official mark. Any other club has the picture that came with it, or its name.
  const official = !stepUp && on('showIconPanel') && !!clubKey;
  const logo = !stepUp && on('showIconPanel') && !clubKey ? input.clubImageBuffer || null : null;
  const clubWords = !stepUp && !official && on('showClubLine') ? clubName : '';

  const leader = !!input.isLeader;
  let greeting = shorten(tidy(input.greeting), 60);
  // The signpost and the mark already say "Sparks Leader"; a club with no mark still needs its name.
  if (leader) greeting = greeting === 'Leader' || (official && / Leader$/.test(greeting)) ? '' : greeting.replace(/ Leader$/, '');

  const age = wholeNumber(input.birthdayAge, 1, 21);
  const birthday = !input.isBirthday ? null
    // With no age this may be a summer child's half birthday, so it does not say "this week".
    : { long: age === null ? 'Happy birthday!' : `Turning ${age} this week!`, short: age === null ? 'Happy birthday!' : `Turning ${age}!` };

  const shares = wholeNumber(input.awanaShares, 0, 9999999);
  // Store night (owner 2026-11-21): SHARES is the one number on the tag; the weeks in a row were
  // read as a balance on 11-18.
  const weeks = shares === null ? wholeNumber(input.streakCount, 2, 999) : null;

  const nightText = shorten(tidy(extras.milestoneLine), 48);
  const nth = /(\d+(?:st|nd|rd|th)) club night/i.exec(nightText);
  const milestone = !nightText ? null : nth ? { count: nth[1], text: `${nth[1]} night!` } : { count: '', text: nightText };
  let trophy = shorten(tidy(extras.trophyBand), 48);
  if (/[\p{L}\p{N}]$/u.test(trophy)) trophy += '!';

  const tokens = Array.isArray(input.allergyTokens) ? input.allergyTokens : [];
  const codes = [...new Set(tokens.map((t) => String(t == null ? '' : t).trim().toUpperCase() || 'ALLERGY'))];
  if (input.noPhoto) codes.push('PHOTO');

  const points = Math.round(Number(tpl.nameMaxPt));
  const group = stepUp || !on('showGroupLine') ? '' : shorten(tidy(turn(tidy(input.handbookGroup))), 44);
  return {
    clubKey, clubName, clubWords, official, logo,
    first: initial ? `${first} ${initial}.` : first, last,
    hint: shorten(tidy(input.nameHint), 16),
    sign: leader ? 'LEADER' : input.isVisitor && on('showVisitorPill') ? 'VISITOR' : '',
    isNew: !!input.isNewKid, backwards, greeting, birthday, age, shares, weeks, milestone, trophy, group,
    award: /\u{1F3C5}|\u{1F3C6}/u.test(String(input.handbookGroup || '')),
    goTo: shorten(tidy(extras.goToLine), 48),
    stepUp: stepUp ? `Stepping up to ${tidy(input.stepUpNextClub) || 'the next club'}!` : '',
    safety: codes.map(safetySign), noPhoto: !!input.noPhoto,
    // 48 points is the setting's top, and means "as big as fits".
    nameMax: points >= 18 && points < 48 ? Math.round((points * 300) / 72) : 470,
    // A child moving up tonight is white on black from edge to edge (owner 2026-12-22).
    inverted: stepUp || !!extras.inverted, test: !!input.testBanner,
    picture: pickPicture(setFor({ clubKey, stepUp, birthday: !!birthday, christmas: input.season === 'christmas', allergy: tokens.length > 0 }),
      { key: input.pictureKey, night: input.pictureNight }),
  };
}

// ── The layout ───────────────────────────────────────────────────────────────

// How crowded a tag may look. The first is the picture-book page; each one after it is tighter,
// and `price` is what its score loses, so a tighter one only wins when it buys a bigger name.
const LEVELS = [
  { markMax: 470, tntMark: 262, tileH: 148, lastMax: 112, rowMax: 54, rowMin: 38, gap: 18, nameGap: 24, wordsInGround: true, burst: true, ribbon: true, price: 0 },
  { markMax: 410, tntMark: 228, tileH: 140, lastMax: 74, rowMax: 46, rowMin: 30, gap: 12, nameGap: 18, sharesUp: true, price: 40 },
  { markMax: 340, tntMark: 200, tileH: 128, lastMax: 56, rowMax: 38, rowMin: 27, gap: 9, nameGap: 14, sharesUp: true, price: 140 },
];
const MARK_WIDTH = { puggle: 400, cubbie: 440, spark: 440, 't&t': 262, trek: 460, journey: 470 };
const LAST_MIN = 38;
const LAST_PLENTY = 88;                  // a last name this big reads across the room
const NAME_MIN = 64;

const overlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const grow = (b, n) => ({ x0: b.x0 - n, y0: b.y0 - n, x1: b.x1 + n, y1: b.y1 + n });

/** What stands on the hill: the club's mark, its own logo, or its name in white; null for none. */
async function hillPiece(tag, type) {
  if (tag.official) {
    const mark = await clubMark(tag.clubKey);
    return { kind: 'mark', mark, size: (level) => { const w = tag.clubKey === 't&t' && tag.safety.length > 2 ? 228 : Math.min(MARK_WIDTH[tag.clubKey], tag.clubKey === 't&t' ? level.tntMark : level.markMax); return { w, h: Math.round(w * mark.ratio) }; } };
  }
  if (tag.logo) {
    const logo = await $labelRender.prepareLogoForThermal(tag.logo, { ink: [255, 255, 255] });
    if (logo) {
      const k = Math.min(360 / logo.width, 200 / logo.height), w = Math.round(logo.width * k), h = Math.round(logo.height * k);
      // Under half the dots it needs, a logo is a blur: its name says more.
      if (Math.max(logo.sourceWidth, logo.sourceHeight) * 2 >= Math.max(w, h)) return { kind: 'logo', logo, size: () => ({ w, h }) };
    }
  }
  if (!tag.clubWords) return null;
  // One line, or two when that prints it bigger.
  const words = tag.clubWords.split(' ');
  let best = { letters: type.fit('sign', tag.clubWords, 380, 104, 1), lines: [tag.clubWords] };
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')], letters = type.fit('sign', lines, 380, 84, 1);
    if (letters > best.letters * 1.15) best = { letters, lines };
  }
  const { letters, lines } = best;
  if (letters < 30) throw new CannotDraw('the club’s name is too long');
  const up = type.capitals('sign', letters), w = Math.ceil(type.widest('sign', letters, lines));
  return { kind: 'words', letters, lines, up, size: () => ({ w, h: Math.round(up + (lines.length - 1) * letters * 1.05 + letters * 0.12) }) };
}

/** One or two signs stand at the left like signboards, their words in full; null when they do not fit. */
function signboards(tag, type, level, left, room, foot) {
  if (!tag.safety.length || tag.safety.length > 2) return null;
  const h = level.tileH;
  for (let size = 54; size >= 40; size--) {
    let x = left;
    const tiles = tag.safety.map((s) => {
      const w = Math.round(134 + type.widest('info', size, s.beside) + 24);
      const t = { ...s, style: 'beside', size, x, y: foot - 13 - h, w, h };
      x += w + 12;
      return t;
    });
    if (x - 12 <= room) return tiles;
  }
  return null;
}

const STRIP_ROWS = [0, 94, 76, 62, 54];   // how high each row is when there are 1 (the level's own), 2, 3...
/** Three or more signs share the whole foot of the tag, in as many rows as keep the words big. */
function safetyStrip(tag, type, level, x0, x1) {
  const n = tag.safety.length, gap = 10, room = x1 - x0;
  let best = null;
  for (let rows = 1; rows <= STRIP_ROWS.length && rows <= n; rows++) {
    const h = STRIP_ROWS[rows - 1] || level.tileH;
    const icon = rows === 1 ? 96 : h - 16;
    const groups = [];
    for (let i = 0, at = 0; i < rows; i++) { const many = Math.ceil((n - at) / (rows - i)); groups.push(tag.safety.slice(at, at + many)); at += many; }
    // Beside the picture when the tiles come out wide, else under it (one row) or on one line (more rows).
    const beside = rows === 1 && (room - gap * (n - 1)) / n >= 280;
    const style = beside ? 'beside' : rows === 1 ? 'under' : 'line';
    const wants = (s, z) => (style === 'beside' ? 150 + type.widest('info', z, s.beside)
      : style === 'under' ? Math.max(icon, type.measure('info', z, s.word).w) + 22 : icon + 30 + type.measure('info', z, s.word).w);
    let size = beside ? 54 : 38;
    const wide = (g) => g.reduce((a, s) => a + wants(s, size), 0) + gap * (g.length - 1);
    while (size > 16 && groups.some((g) => wide(g) > room)) size--;
    if (!best || size > best.size) best = { rows, h, icon, style, size, groups, wants };
    if (size >= 28) break;
  }
  if (best.size < 20) throw new CannotDraw('there are more safety signs than fit');
  const height = best.groups.length * best.h + (best.groups.length - 1) * 8;
  const tiles = [];
  best.groups.forEach((g, row) => {
    // What is left over is shared out evenly, so a row of signs always runs edge to edge.
    const want = g.map((s) => best.wants(s, best.size));
    const more = (room - gap * (g.length - 1) - want.reduce((a, b) => a + b, 0)) / g.length;
    let x = x0;
    g.forEach((s, i) => {
      const w = Math.floor(want[i] + more);
      tiles.push({ ...s, style: best.style, size: best.size, icon: best.icon, x: Math.round(x), y: FOOT - 13 - height + row * (best.h + 8), w, h: best.h });
      x += w + gap;
    });
  });
  return { tiles, height };
}

/**
 * Everything that does not depend on how big the name is: the hill and its mark, the safety
 * signs, the ground and the words in it.
 */
function stage(tag, type, level, piece) {
  const right = PAPER_W - EDGE;
  const pad = tag.inverted ? 16 : 0;             // white on black needs a black edge round the words
  const s = { level, right, left: 28 + pad, top: (tag.noPhoto ? BAR + 20 : 24) + pad, textRight: right - 6 - pad, tiles: [], strip: false, groundWords: [] };

  let mark = piece ? piece.size(level) : null;
  let markX = mark ? right - 24 - mark.w : 0, hillLeft = mark ? markX - 34 : right;

  const tiles = signboards(tag, type, level, 28, mark ? markX - 26 : right - 14, FOOT);
  let low, stripTop = FOOT;
  // The tag's one warm line is written in the ground when nothing else stands there.
  let words = 0;
  const line = tag.greeting || (level.wordsInGround && tag.birthday ? tag.birthday.long : '');
  if (tiles) {
    s.tiles = tiles;
    low = FOOT - 48;
  } else if (tag.safety.length) {
    const strip = safetyStrip(tag, type, level, EDGE + 14, right - 14);
    s.tiles = strip.tiles; s.strip = true;
    stripTop = FOOT - 13 - strip.height;
    low = stripTop - 23;
    // Rows and rows of signs: the mark is smaller, or its hill would run up into the No photos bar.
    const most = low - 26 - (tag.noPhoto ? BAR + 14 : EDGE);
    if (mark && piece.kind !== 'words' && mark.h > most) {
      mark = { w: Math.round((mark.w * most) / mark.h), h: most };
      markX = right - 24 - mark.w; hillLeft = markX - 34;
    }
  } else {
    words = line ? type.fit('info', line, hillLeft - s.left - (mark ? 60 : 40), 58, 34) : 0;
    low = FOOT - (words ? 86 : 48);
  }
  s.lineInGround = words ? line : '';

  const markY = mark ? (s.strip ? low - 4 - mark.h : FOOT - 16 - mark.h) : 0;
  const high = mark ? markY - 22 : low;
  s.ground = makeGround(tag.official || !piece ? tag.clubKey : 'plain', {
    x0: EDGE, x1: right, low, high, from: mark ? hillLeft - 90 : right, to: mark ? hillLeft + 14 : right, dips: !words,
  });
  if (words) {
    const middle = low + 8 + (FOOT - low - 8) / 2;
    s.groundWords.push({ text: line, size: words, x: s.left + 8, y: middle + type.capitals('info', words) / 2 });
  }
  if (mark) s.mark = { x: markX, y: markY, ...mark };
  s.hillLeft = hillLeft;

  // A round-number night is a burst above the mark, when a low mark leaves it the sky.
  if (tag.milestone && tag.milestone.count && level.burst && mark && markY > 380) {
    const cx = s.textRight - BURST_R - 6, cy = markY - 16 - BURST_R;
    s.burst = { cx, cy, x0: cx - BURST_R - 10, y0: cy - BURST_R - 10, x1: cx + BURST_R + 10, y1: cy + BURST_R + 10 };
  }

  // May ink stand in this box? Clear of the paper's edge, the land, the signs and the burst.
  const { base, pad: air } = s.ground;
  s.free = (b) => {
    if (b.x1 > s.textRight || b.y1 > base(Math.min(b.x1 + 14, right)) - air) return false;
    if (s.burst && overlap(b, grow(s.burst, 12))) return false;
    return s.strip || s.tiles.every((t) => b.x1 < t.x - 24 || b.x0 > t.x + t.w + 24 || b.y1 < t.y - 20);
  };
  return s;
}

// ── The lines of words ───────────────────────────────────────────────────────

/** What goes under the names, as lists that keep together: where to go, then the news. */
function wordLists(tag, s) {
  const lead = [], route = [], news = [], { level } = s;
  if (tag.stepUp) lead.push({ board: tag.stepUp });
  if (tag.greeting && !s.lineInGround) lead.push({ text: tag.greeting });
  if (tag.group) route.push(tag.award ? { icon: 'CUP', text: tag.group } : { text: tag.group });
  if (tag.goTo) route.push({ icon: 'ARROW', text: tag.goTo });
  if (tag.shares !== null && !level.sharesUp) news.push({ solid: `SHARES: ${tag.shares}` });
  if (tag.birthday && s.lineInGround !== tag.birthday.long) news.push({ icon: 'CAKE', text: tag.birthday.short });
  if (tag.milestone && !s.burst) news.push({ icon: 'STAR', text: tag.milestone.text });
  if (tag.weeks !== null) news.push({ icon: 'FLAME', text: `${tag.weeks} weeks in a row` });
  if (tag.trophy && !level.ribbon) news.push({ icon: 'CUP', text: tag.trophy });
  const lists = lead.map((item) => [item]);
  const ribbon = tag.trophy && level.ribbon ? [[{ ribbon: [tag.trophy] }]] : [];
  const apart = [...lists, ...[route, news].filter((l) => l.length), ...ribbon];
  if (!route.length || !news.length || (level.wordsInGround && route.length + news.length > 3)) return [apart];
  return [apart, [...lists, [...route, ...news], ...ribbon]];       // or all of it as one
}

const BETWEEN = 0.52;                    // the space between two things on a line, times the size
function itemWidth(type, item, z) {
  if (item.solid) return type.measure('tag', z * 1.06, item.solid).w + z * 0.8;
  if (item.board) return type.measure('sign', z, item.board).w + z * 1.1;
  if (item.ribbon) return type.widest('book', z, item.ribbon) + z * 3.1;
  return (item.icon ? z * 1.22 : 0) + type.measure('info', z, item.text).w;
}
const rowWidth = (type, row, z) => row.reduce((a, item) => a + itemWidth(type, item, z), 0) + (row.length - 1) * z * BETWEEN;
const rowHeight = (row, z) => z * (row[0].ribbon ? 0.62 + row[0].ribbon.length : row[0].board ? 1.42 : row.some((i) => i.solid) ? 1.36 : 1.04);

/** The ways to break a list over n lines without changing its order. */
function breaks(list, n) {
  if (n === 1) return [[list]];
  const ways = [];
  for (let i = 1; i <= list.length - n + 1; i++) for (const rest of breaks(list.slice(i), n - 1)) ways.push([list.slice(0, i), ...rest]);
  return ways;
}
/** A ribbon with a long book title on it, as two lines on one ribbon. */
function twoLineRibbon([{ ribbon: [words] }]) {
  const spaces = [...words.matchAll(/ /g)].map((m) => m.index).sort((a, b) => Math.abs(a - words.length / 2) - Math.abs(b - words.length / 2));
  return spaces.length ? [{ ribbon: [words.slice(0, spaces[0]), words.slice(spaces[0] + 1)] }] : null;
}
// For 1 line, 2 lines and so on: the two most even ways to break this list, with how wide each
// line is at size 1 (every width grows with the size). Worked out once a list.
const lineBreaks = new WeakMap();
function waysToBreak(type, list) {
  if (!lineBreaks.has(list)) {
    const split = list[0].ribbon && twoLineRibbon(list);
    const all = split ? [breaks(list, 1), breaks(split, 1)] : list.map((_, n) => breaks(list, n + 1));
    lineBreaks.set(list, all.map((some) => some
      .map((way) => { const lines = way.map((row) => ({ row, wide: rowWidth(type, row, 1), high: rowHeight(row, 1) })); return { lines, widest: Math.max(...lines.map((l) => l.wide)) }; })
      .sort((p, q) => p.widest - q.widest).slice(0, 2)));
  }
  return lineBreaks.get(list);
}

/**
 * Place one list from y down: one size for all of it, on as few lines as keep that size near
 * `cap`. Null when it does not fit.
 */
function placeList(type, s, list, y, gap, cap) {
  const [first] = list, { rowMin } = s.level;
  const max = first.board ? Math.round(cap * 1.6) : first.ribbon ? Math.round(cap * 1.1) : cap;
  const min = Math.min(max, first.board ? rowMin * 1.45 : rowMin);
  let best = null;
  for (const ways of waysToBreak(type, list)) {
    for (const { lines } of ways) {
      for (let z = max; z >= min && !(best && z <= best.size); z--) {
        const rows = [];
        let at = y;
        for (const { row, wide, high } of lines) {
          const box = { x0: s.left, y0: at, x1: s.left + wide * z, y1: at + high * z };
          if (!s.free(box)) break;
          rows.push({ row, size: z, box });
          at = box.y1 + gap;
        }
        if (rows.length === lines.length) { best = { rows, size: z, end: at - gap }; break; }
      }
    }
    if (best && best.size >= max * 0.8) break;            // big enough: no need for another line
  }
  return best;
}

/** The second line: the last name, and the small things that belong beside a name. */
function placeLast(type, tag, s, size, y, signInLine) {
  const pieces = [], left = s.left, cap = type.capitals('last', size), room = (n) => { x += pieces.length ? n : 0; };
  let x = left, up = cap, down = size * 0.16;
  if (tag.last) {
    const m = type.measure('last', size, tag.last);
    x += m.left;                                   // its ink starts right under the first name's
    pieces.push({ text: tag.last, role: 'last', size, x });
    x += m.w; up = Math.max(up, m.up); down = Math.max(down, m.down);
  }
  if (tag.hint) {
    const z = Math.max(34, size * 0.62);
    room(22); pieces.push({ text: tag.hint, role: 'last', size: z, x });
    x += type.measure('last', z, tag.hint).w;
  }
  if (tag.isNew) { room(16); pieces.push({ sparkle: true, x: x + 24, size }); x += 56; }
  const board = (words, z, h, look) => {
    const role = look === 'board' ? 'sign' : 'tag', w = Math.round(type.measure(role, z, words).w + z * 0.8);
    room(look === 'board' ? 34 : 30); pieces.push({ [look]: words, size: z, x, w, h });
    x += w; up = Math.max(up, cap / 2 + h / 2 - 6); down = Math.max(down, h / 2 - cap / 2);
  };
  if (signInLine) { const z = Math.max(46, Math.round(size * 0.84)); board(tag.sign, z, Math.round(z * 1.26), 'board'); }
  if (tag.backwards) {                             // Backwards Night: the rewind sign
    const h = Math.round(Math.max(48, size * 0.9)), w = Math.round(h * 1.5);
    room(28); pieces.push({ rewind: true, x, w, h });
    x += w; up = Math.max(up, cap / 2 + h / 2 - 6); down = Math.max(down, h / 2 - cap / 2);
  }
  if (tag.shares !== null && s.level.sharesUp) { const z = Math.max(38, Math.round(size * 0.8)); board(`SHARES: ${tag.shares}`, z, Math.round(z * 1.24), 'solid'); }
  if (!pieces.length) return { pieces, end: y, none: true };
  const line = y + up, box = { x0: left, y0: y, x1: x, y1: line + down };
  return s.free(box) ? { pieces, line, cap, end: line + down, box } : null;
}

/** LEADER and VISITOR stand in the ground on two posts when nothing else is down there. */
function plantSign(type, tag, s, y) {
  const size = 76, h = 98, w = Math.round(type.measure('sign', size, tag.sign).w + 64), x = s.left + 6;
  const land = s.ground.base(x + w);
  const top = Math.max(y + 18, Math.min(y + 40, land - h - 34));
  if (land - top - h < s.ground.rise + 12 || x + w > s.hillLeft - 60) return null;
  return { words: tag.sign, size, x, y: top, w, h, box: { x0: x, y0: top - 4, x1: x + w, y1: land } };
}

/** One whole layout at this name size, or null when something would not fit. */
function layOut(type, tag, s, lists, planted, cap, nameSize, lastSize, air) {
  const { level } = s, m = type.measure('name', nameSize, tag.first);
  const x = s.left + m.left, line = s.top + m.up;
  const box = { x0: s.left, y0: s.top, x1: x + m.w, y1: line + m.down };
  if (!s.free(box)) return null;
  const out = { stage: s, name: { x, y: line, size: nameSize, box }, rows: [], planted: null };
  let y = box.y1 + air;
  const signInLine = !!tag.sign && !planted;
  const last = placeLast(type, tag, s, lastSize, y + level.nameGap, signInLine);
  if (!last) return null;
  out.last = last;
  y = last.end;
  for (const list of lists) {
    const got = placeList(type, s, list, y + level.gap + air * 0.8, level.gap + air * 0.4, cap);
    if (!got) return null;
    out.rows.push(...got.rows);
    y = got.end;
  }
  if (planted && !(out.planted = plantSign(type, tag, s, y))) return null;
  const sizes = out.rows.map((r) => r.size);
  // What makes a tag good: a big name first, then a big last name (a small one is worth giving
  // up some of the first name for; a very big one is not worth the picture), then words you can read.
  out.score = Math.min(nameSize, 300) + Math.max(0, nameSize - 300) * 0.4 + (last.none ? 0 : Math.min(lastSize, LAST_PLENTY) * 0.9 + Math.max(0, lastSize - LAST_PLENTY) * 0.5 - Math.max(0, 66 - lastSize) * 2)
    + (sizes.length ? (sizes.reduce((a, b) => a + b, 0) / sizes.length) * 1.2 : 0) + (planted ? 24 : 0) - level.price;
  return out;
}

/**
 * What a picture this high is worth, in points of the first name's size. Every tag should have one
 * (owner 2026-12-22: "a variety of club images so that things don't get boring"), and one under
 * 160 is hard to make out. With a safety sign on the tag the name comes first: there a bigger
 * picture is worth very little of it.
 */
const pictureWorth = (tag, h) => 40 + (tag.safety.length ? Math.min(h, 180) * 0.2 + Math.max(0, h - 180) * 0.05 : h * 0.2) - Math.max(0, 160 - h) * 0.4;

/** Where the picture can stand, as big as it can be there, or null. */
function roomForPicture(tag, plan) {
  const p = tag.picture;
  if (!p) return null;
  const s = plan.stage, { base, pad } = s.ground, sink = tag.clubKey === 'spark' ? 0 : 12;
  const taken = [...plan.letters, ...(plan.last.box ? [plan.last.box] : []), ...plan.rows.map((r) => r.box), ...(plan.planted ? [plan.planted.box] : []), ...(s.burst ? [grow(s.burst, 6)] : [])]
    .map((b) => ({ x0: b.x0 - 14, y0: b.y0 - 6, x1: b.x1 + 24, y1: b.y1 + 14 }));
  // Never against the safety signs: a picture beside them could be read as one of them.
  for (const t of s.tiles) taken.push(s.strip ? { x0: 0, y0: t.y - 20, x1: PAPER_W, y1: PAPER_H } : { x0: t.x - 60, y0: t.y - 40, x1: t.x + t.w + 64, y1: PAPER_H });
  const limit = s.textRight - 4;
  const apart = (b, t) => Math.max(t.x0 - b.x1, b.x0 - t.x1, t.y0 - b.y1, b.y0 - t.y1);
  for (let h = PICTURE_MAX; h >= PICTURE_MIN; h -= 6) {
    const w = (p.w * h) / p.h;
    let best = null;
    for (let x = limit - w; x > s.left + 12; x -= 10) {
      const high = Math.min(base(x), base(x + w)), deep = Math.max(base(x), base(x + w));
      if (!p.air && deep - high > 16) continue;          // it would stand on a slope
      // A picture that floats may also float higher up.
      for (let y = p.air ? high - h - pad : high - h + sink; y >= s.top - 6; y -= p.air ? 24 : PAPER_H) {
        const b = { x0: x, y0: y, x1: x + w, y1: p.air ? y + h : high - 2 };
        if (taken.some((t) => overlap(b, t))) continue;
        // Of the places it fits this big, the one with the most air round it, nearest the mark.
        const air = Math.min(60, limit - b.x1 + 24, ...taken.map((t) => apart(b, t)));
        if (!best || air > best.air + 3) best = { x, y, w, h, air };
      }
    }
    if (best) return best;
  }
  return null;
}

// How high a picture's own strip of land or water stands at its left and right side (the canoe's
// lake, the bridge's river), in its own units. Nothing for one that brings none, or a tall block.
const shores = new WeakMap();
function shoreOf(p) {
  if (!shores.has(p)) {
    const S = 0.25, w = Math.floor(p.w * S), h = Math.floor(p.h * S), c = createCanvas(w, h), x = c.getContext('2d');
    x.fillStyle = W; x.fillRect(0, 0, w, h); x.scale(S, S);
    try { p.draw(x, { font: (size) => `${size}px sans-serif` }); } catch { return { left: 0, right: 0 }; }   // drawStory leaves it out
    const data = c.data();
    const rise = (X) => { let n = 0; while (n < h - 2 && data[((h - 2 - n) * w + X) * 4] < 128) n++; return n ? p.h - (h - 1 - n) / S : 0; };
    const left = rise(1), right = rise(w - 2);
    shores.set(p, Math.max(left, right) > 75 ? { left: 0, right: 0 } : { left, right });
  }
  return shores.get(p);
}

// How far above a standing picture's feet the land comes, and how far beside it the land needs to
// get back to its own shape.
const SHELF = 6, EASE = 44;
/** A standing picture gets a flat piece of land: none of it hangs over a hollow, and no treetop or
 *  cloud covers its feet. One that brings its own lake or lawn gets banks up to that instead. The
 *  land eases off on both sides, never into the words. */
function fillUnder(tag, plan) {
  const { picture: at, stage: s } = plan;
  if (!at || tag.picture.air) return;
  // The banks reach a hair under the picture, so no white line is left between the two.
  const { points, base } = s.ground, foot = at.y + at.h, from = at.x + 3, end = at.x + at.w - 3, shore = shoreOf(tag.picture), S = at.h / tag.picture.h;
  const words = [...plan.letters, ...(plan.last.box ? [plan.last.box] : []), ...plan.rows.map((r) => r.box), ...(plan.planted ? [plan.planted.box] : [])];
  const bank = (x) => {
    const [high, beside] = x < from ? [shore.left, from - x] : [shore.right, x - end];
    if (high * S < 6) return PAPER_H;
    return Math.max(foot - high * S + beside * 0.15 + (beside * beside) / 70, ...words.filter((b) => x > b.x0 - 8 && x < b.x1 + 8).map((b) => b.y1 + 10));
  };
  const corner = (x, y) => {                                 // a point exactly there
    const i = points.findIndex((q) => q[0] > x);
    if (i > 0) points.splice(i, 0, [x, y(points[i - 1], points[i], x)]);
  };
  if (!shore.left && !shore.right) {
    const between = (a, b, x) => a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0] || 1);
    for (const side of [from - EASE, from, end, end + EASE]) corner(side, between);
    for (const q of points) {
      const t = Math.max(from - q[0], q[0] - end, 0) / EASE;
      if (t < 1) q[1] += (foot - SHELF - q[1]) * (1 - t * t * (3 - 2 * t));
    }
    return;
  }
  for (const side of [from - 0.5, end + 0.5]) corner(side, (a, b) => Math.min(a[1], b[1]));
  for (const q of points) {
    const beside = Math.max(from - q[0], q[0] - end, 0);
    q[1] = Math.min(q[1], base(q[0]) + 2 + beside / 4, beside ? bank(q[0]) : foot - SHELF);
  }
}

/** The best layout for this tag. */
async function arrange(tag, type) {
  const piece = await hillPiece(tag, type);
  const found = [];
  let best = -Infinity;
  for (const level of LEVELS) {
    if (best > 330 - level.price) break;                  // already good: a tighter tag cannot win
    const s = stage(tag, type, level, piece);
    const widest = type.fit('name', tag.first, s.textRight - s.left, tag.nameMax, 1);
    for (const lists of wordLists(tag, s)) {
      // The lines at full size, or smaller to leave the name more room.
      const caps = lists.length ? [1, 0.84, 0.7].map((k) => Math.round(level.rowMax * k)).filter((c) => c >= level.rowMin) : [0];
      for (const planted of tag.sign && !lists.length && !s.tiles.length ? [true, false] : [false]) {
        for (const cap of caps) {
          for (let size = widest; size >= Math.min(NAME_MIN, widest); size -= size > 200 ? 6 : 4) {
            if (size + 200 - level.price < best - 40) break;  // smaller than this cannot catch up
            for (let last = level.lastMax; last >= LAST_MIN; last -= 6) {
              if (last > size * 0.7 && last > LAST_MIN + 6) continue;   // never bigger than the first name looks
              const plan = layOut(type, tag, s, lists, planted, cap, size, last, 0);
              if (!plan) continue;
              found.push({ plan, again: (air) => layOut(type, tag, s, lists, planted, cap, size, last, air) });
              best = Math.max(best, plan.score);
              if (last <= 82) break;                      // the biggest last name that fits this name,
              last = Math.max(last - 10, 82);             // and smaller big ones, which may leave a picture room
            }
          }
        }
      }
    }
  }
  if (!found.length) throw new CannotDraw(CROWDED);
  // Of the best, the one that also leaves its picture a good place.
  found.sort((a, b) => b.plan.score - a.plan.score);
  let winner = null;
  for (const f of found.slice(0, 60)) {
    if (winner && f.plan.score + pictureWorth(tag, PICTURE_MAX) <= winner.score) break;
    // Air between the lines, if there is height to spare.
    let plan = f.plan;
    for (let air = 24; air > 0; air -= 4) { const p = f.again(air); if (p && p.score > f.plan.score - 1) { plan = p; break; } }
    plan.letters = type.letters('name', plan.name.size, tag.first, plan.name.x, plan.name.y);
    plan.picture = roomForPicture(tag, plan);
    const score = f.plan.score + (plan.picture ? pictureWorth(tag, plan.picture.h) : 0);
    if (!winner || score > winner.score) winner = { plan, score };
  }
  winner.plan.piece = piece;
  fillUnder(tag, winner.plan);
  return winner.plan;
}

// ── The checks ───────────────────────────────────────────────────────────────

/** Every safety sign that was asked for is on the paper and clear of the names, or no tag at all. */
function checkLayout(tag, plan) {
  const { tiles, mark, ground } = plan.stage, boxes = tiles.map((t) => ({ x0: t.x, y0: t.y, x1: t.x + t.w, y1: t.y + t.h }));
  if (tiles.length !== tag.safety.length || tag.safety.some((sign, i) => tiles[i].word !== sign.word)) throw new CannotDraw('a safety sign is missing');
  const words = [plan.name.box, ...(plan.last.box ? [plan.last.box] : []), ...plan.rows.map((r) => r.box), ...(plan.planted ? [plan.planted.box] : [])];
  const inPaper = (b) => b.x0 >= 0 && b.y0 >= (tag.noPhoto ? BAR : 0) && b.x1 <= plan.stage.right && b.y1 <= PAPER_H;
  if (!boxes.every(inPaper)) throw new CannotDraw('a safety sign is off the paper');
  if (!words.every(inPaper)) throw new CannotDraw('some words are off the paper');
  boxes.forEach((b, i) => {
    if (words.some((o) => overlap(b, o))) throw new CannotDraw('a safety sign touches the words');
    if (boxes.some((o, j) => j > i && overlap(b, o))) throw new CannotDraw('two safety signs touch');
    if (mark && overlap(b, { x0: mark.x, y0: mark.y, x1: mark.x + mark.w, y1: mark.y + mark.h })) throw new CannotDraw('a safety sign touches the club mark');
  });
  if (words.some((b) => b.y1 > ground.base(b.x1))) throw new CannotDraw('some words are under the hill');
  if (plan.name.size < 30) throw new CannotDraw('the name is too long to read');
}

/** The paper itself: is there really ink, and paper, in this box? (A font can load and draw nothing.) */
function printed({ data, width, height }, S, b) {
  const x0 = Math.max(0, Math.round(b.x0 * S)), x1 = Math.min(width, Math.round(b.x1 * S));
  const y0 = Math.max(0, Math.round(b.y0 * S)), y1 = Math.min(height, Math.round(b.y1 * S));
  let ink = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (data[(y * width + x) * 4] < 128) ink++;
  const all = Math.max(1, (x1 - x0) * (y1 - y0));
  return ink > all * 0.04 && ink < all * 0.96;
}

// ── The drawing ──────────────────────────────────────────────────────────────

const slab = (x, X, Y, w, h, r, ink) => { x.fillStyle = ink; x.beginPath(); x.roundRect(X, Y, w, h, r); x.fill(); };
// A hand-cut board, a touch out of square.
const board = (x, X, Y, w, h) => fill(x, `M${X} ${Y + 4}L${X + w} ${Y - 3}L${X + w - 5} ${Y + h - 3}L${X + 5} ${Y + h + 4}Z`);
function icon(x, name, X, Y, size) {
  x.save(); x.translate(X, Y); x.scale(size / 120, size / 120);
  icons[name](x);
  x.restore();
}
const whiteIcons = new Map();
function whiteIcon(x, name, X, Y, size) {
  if (!whiteIcons.has(name)) {
    const c = createCanvas(240, 240), z = c.getContext('2d');
    z.scale(2, 2); icons[name](z); z.setTransform(1, 0, 0, 1, 0, 0);
    z.globalCompositeOperation = 'source-in'; z.fillStyle = W; z.fillRect(0, 0, 240, 240);
    whiteIcons.set(name, c);
  }
  x.drawImage(whiteIcons.get(name), X, Y, size, size);
}

function paintWords(x, type, tag, plan) {
  const { name, last, planted } = plan;
  type.write(x, 'name', name.size, tag.first, name.x, name.y);
  for (const p of last.pieces) {
    const middle = last.line - last.cap / 2;
    if (p.text) type.write(x, p.role, p.size, p.text, p.x, last.line);
    if (p.sparkle) { sparkle(x, p.x, last.line - p.size * 0.34, 24); sparkle(x, p.x + 24, last.line - p.size * 0.66, 13); }
    if (p.rewind) { slab(x, p.x, middle - p.h / 2, p.w, p.h, p.h * 0.24, K); whiteIcon(x, 'REWIND', p.x + p.w / 2 - p.h * 0.42, middle - p.h * 0.42, p.h * 0.84); }
    if (p.board) { board(x, p.x, middle - p.h / 2, p.w, p.h); type.write(x, 'sign', p.size, p.board, p.x + p.size * 0.4, middle + type.capitals('sign', p.size) / 2, W); }
    if (p.solid) { slab(x, p.x, middle - p.h / 2, p.w, p.h, 12, K); type.write(x, 'tag', p.size, p.solid, p.x + p.size * 0.4, middle + type.capitals('tag', p.size) / 2, W); }
  }
  for (const { row, size: z, box } of plan.rows) {
    const h = box.y1 - box.y0, middle = (box.y0 + box.y1) / 2;
    let X = box.x0;
    for (const item of row) {
      const w = itemWidth(type, item, z), cap = (role, size) => middle + type.capitals(role, size) / 2;
      if (item.solid) {
        slab(x, X, box.y0, w, h, 12, K);
        type.write(x, 'tag', z * 1.06, item.solid, X + z * 0.4, cap('tag', z * 1.06), W);
      } else if (item.board) {
        board(x, X, box.y0, w, h);
        type.write(x, 'sign', z, item.board, X + z * 0.55, cap('sign', z), W);
      } else if (item.ribbon) {
        fill(x, `M${X} ${box.y0}H${X + w}L${X + w - z * 0.4} ${middle}L${X + w} ${box.y1}H${X}Z`);
        whiteIcon(x, 'CUP', X + z * 0.3, middle - z * 0.55, z * 1.1);
        item.ribbon.forEach((t, i) => type.write(x, 'book', z, t, X + z * 1.7, cap('book', z) + (i - (item.ribbon.length - 1) / 2) * z, W));
      } else {
        if (item.icon) icon(x, item.icon, X, middle - z * (item.icon === 'ARROW' ? 0.5 : 0.58), z * (item.icon === 'ARROW' ? 1 : 1.1));
        type.write(x, 'info', z, item.text, X + (item.icon ? z * 1.22 : 0), cap('info', z));
      }
      X += w + z * BETWEEN;
    }
  }
  if (planted) {
    const { x: X, y: Y, w, h, size } = planted;
    x.fillStyle = K;
    for (const at of [0.24, 0.76]) x.fillRect(X + w * at - 9, Y + h - 6, 18, plan.stage.ground.base(X + w * at) + 24 - Y - h);
    board(x, X, Y, w, h);
    type.write(x, 'sign', size, planted.words, X + 32, Y + h / 2 + type.capitals('sign', size) / 2, W);
  }
}

/** Everything above the ground's own line, `more` lower. */
function skyPath(ground, more) {
  const p = new Path2D();
  p.moveTo(0, 0); p.lineTo(0, ground.points[0][1] + more);
  for (const [X, Y] of ground.points) p.lineTo(X, Y + more);
  p.lineTo(PAPER_W, ground.points[ground.points.length - 1][1] + more); p.lineTo(PAPER_W, 0);
  p.closePath();
  return p;
}

function paintPicture(x, type, tag, plan) {
  const { picture: spot } = plan, p = tag.picture;
  x.save();
  x.clip(skyPath(plan.stage.ground, 2));                 // nothing white may fall on the land
  x.translate(spot.x, spot.y); x.scale(spot.h / p.h, spot.h / p.h);
  p.draw(x, { age: tag.age, font: type.numberFont(x) });
  x.restore();
}

function paintGround(x, S, type, tag, plan) {
  const { ground, right, mark } = plan.stage, { piece } = plan;
  x.save();
  x.beginPath(); x.roundRect(EDGE, 0, right - EDGE, FOOT, [0, 0, 24, 24]); x.clip();
  const land = new Path2D();
  land.moveTo(EDGE, FOOT);
  for (const [X, Y] of ground.points) land.lineTo(X, Y);
  land.lineTo(right, FOOT); land.closePath();
  x.fillStyle = K; x.fill(land);
  if (tag.inverted) {                                    // black sky on black land: a white line between
    const edge = new Path2D();
    ground.points.forEach(([X, Y], i) => (i ? edge.lineTo(X, Y) : edge.moveTo(X, Y)));
    x.strokeStyle = W; x.lineWidth = 7; x.lineJoin = 'round'; x.stroke(edge);
  }
  x.restore();
  if (mark) {
    x.save(); x.setTransform(1, 0, 0, 1, 0, 0);          // straight onto the printer's dots
    const X = Math.round(mark.x * S), Y = Math.round(mark.y * S);
    if (piece.kind === 'mark') x.drawImage(cutMark(piece.mark, Math.round(mark.w * S)), X, Y);
    if (piece.kind === 'logo') { x.imageSmoothingQuality = 'high'; x.drawImage(piece.logo.canvas, X, Y, Math.round(mark.w * S), Math.round(mark.h * S)); }
    x.restore();
    if (piece.kind === 'words') {
      piece.lines.forEach((t, i) => type.write(x, 'sign', piece.letters, t,
        mark.x + (mark.w - type.measure('sign', piece.letters, t).w) / 2, mark.y + piece.up + i * piece.letters * 1.05, W));
    }
  }
}

/** One safety sign; returns the boxes its picture and its words are in, for printed(). */
function paintTile(x, type, t, strip) {
  if (!strip) slab(x, t.x - 8, t.y - 10, t.w + 16, FOOT - t.y + 10 - (FOOT - t.y - t.h > 20 ? 20 : 0), 24, K);
  slab(x, t.x, t.y, t.w, t.h, 16, W);
  const cap = type.capitals('info', t.size), size = t.size, middle = t.y + t.h / 2;
  if (t.style === 'beside') {
    const wide = type.widest('info', size, t.beside), art = Math.min(116, t.h - 16), X = t.x + Math.max(12, (t.w - art - 18 - wide) / 2 - 2);
    icon(x, t.picture, X, middle - art / 2, art);
    t.beside.forEach((word, i) => type.write(x, 'info', size, word, X + art + 12, middle + cap / 2 + (i - (t.beside.length - 1) / 2) * size * 1.06));
    const h = (t.beside.length - 1) * size * 1.06 + cap;
    return [{ x0: X, y0: middle - art / 2, x1: X + art, y1: middle + art / 2 }, { x0: X + art + 12, y0: middle - h / 2, x1: X + art + 12 + wide, y1: middle + h / 2 }];
  }
  const w = type.measure('info', size, t.word).w;
  if (t.style === 'under') {
    const X = t.x + (t.w - w) / 2, art = Math.min(t.icon, t.h - 22 - size), Y = t.y + 6;
    icon(x, t.picture, t.x + (t.w - art) / 2, Y, art);
    type.write(x, 'info', size, t.word, X, t.y + t.h - 12);
    return [{ x0: t.x + (t.w - art) / 2, y0: Y, x1: t.x + (t.w + art) / 2, y1: Y + art }, { x0: X, y0: t.y + t.h - 12 - cap, x1: X + w, y1: t.y + t.h - 12 }];
  }
  const X = t.x + Math.max(8, (t.w - t.icon - 10 - w) / 2);
  icon(x, t.picture, X, middle - t.icon / 2, t.icon);
  type.write(x, 'info', size, t.word, X + t.icon + 10, middle + cap / 2);
  return [{ x0: X, y0: middle - t.icon / 2, x1: X + t.icon, y1: middle + t.icon / 2 }, { x0: X + t.icon + 10, y0: middle - cap / 2, x1: X + t.icon + 10 + w, y1: middle + cap / 2 }];
}

function paintBurst(x, type, tag, { cx, cy }) {
  const points = (r, ink) => {
    x.fillStyle = ink; x.beginPath();
    for (let i = 0; i < 36; i++) { const a = (i * Math.PI) / 18, q = i % 2 ? r * 0.87 : r; x.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); }
    x.fill();
  };
  points(BURST_R + 10, W); points(BURST_R, K);
  const { count } = tag.milestone, size = type.fit('num', count, BURST_R * 1.22, 56, 20) || 20;
  type.write(x, 'num', size, count, cx - type.measure('num', size, count).w / 2, cy + 8, W);
  type.write(x, 'info', 36, 'night', cx - type.measure('info', 36, 'night').w / 2, cy + 42, W);
}

// A rehearsal's tag can never be taken for a real one: a band right across everything.
function paintTestBand(x, type) {
  const words = 'TEST — NOT A CHECK-IN', size = 83;
  x.save();
  x.translate(PAPER_W / 2, PAPER_H / 2); x.rotate(-0.18);
  x.fillStyle = W; x.fillRect(-PAPER_W * 0.6, -71, PAPER_W * 1.2, 142);
  x.fillStyle = K; x.fillRect(-PAPER_W * 0.6, -62, PAPER_W * 1.2, 124);
  type.write(x, 'sign', size, words, -type.measure('sign', size, words).w / 2, type.capitals('sign', size) / 2, W);
  x.restore();
}

// Every dot fully black or fully white (anything between comes out of the printer as speckle),
// so the file is a PNG of one bit a dot. The canvas can only write 32 bits a dot, which takes it
// about 50 ms a picture; this takes about 3, and a child is waiting at the door.
const CRC = Int32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
function chunk(name, body) {
  const out = Buffer.alloc(body.length + 12);
  out.writeUInt32BE(body.length, 0); out.write(name, 4, 'latin1'); body.copy(out, 8);
  let c = -1;
  for (let i = 4; i < body.length + 8; i++) c = CRC[(c ^ out[i]) & 255] ^ (c >>> 8);
  out.writeInt32BE(~c, body.length + 8);
  return out;
}
function blackAndWhitePng({ data, width, height }) {
  const row = Math.ceil(width / 8) + 1, raw = Buffer.alloc(row * height);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      if (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11 >= 128) raw[y * row + 1 + (x >> 3)] |= 128 >> (x & 7);
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4);
  head[8] = 1;                                           // one bit a dot; the rest 0: gray, plain
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// One sheet of paper for each size, used again for every tag, and read without copying it
// (canvas.data()). A new canvas and a getImageData for each took about 9 MB outside the JavaScript
// heap that Node was in no hurry to give back: 1.8 GB after 200 tags (measured 2026-12-22). A tag is
// painted in one go, with no `await`, so two labels at once never share a sheet.
const papers = new Map();
function paint(type, tag, plan, dots) {
  const S = dots / PAPER_W;
  const c = papers.get(dots) || createCanvas(dots, Math.round(PAPER_H * S)), x = c.getContext('2d');
  papers.delete(dots);                                   // a tag that throws half way leaves its sheet behind
  x.save();
  const png = paintOn(c, x, S, type, tag, plan);
  x.restore();
  papers.set(dots, c);
  return png;
}
function paintOn(c, x, S, type, tag, plan) {
  const s = plan.stage, pixels = () => ({ data: c.data(), width: c.width, height: c.height });
  x.fillStyle = W; x.fillRect(0, 0, c.width, c.height);
  x.scale(S, S);
  paintWords(x, type, tag, plan);
  if (plan.picture) paintPicture(x, type, tag, plan);
  if (tag.inverted) {                                    // a first-timer's or a moving-up tag: white words on a black sky
    x.save();
    x.clip(skyPath(s.ground, 0));
    x.globalCompositeOperation = 'difference';
    slab(x, EDGE, tag.noPhoto ? BAR + 14 : 14, s.right - EDGE, PAPER_H, 24, W);
    x.restore();
  }
  paintGround(x, S, type, tag, plan);
  const must = s.tiles.flatMap((t) => paintTile(x, type, t, s.strip));
  for (const g of s.groundWords) type.write(x, 'info', g.size, g.text, g.x, g.y, W);
  if (s.burst) paintBurst(x, type, tag, s.burst);
  if (tag.noPhoto) { x.fillStyle = K; x.fillRect(0, 0, PAPER_W, BAR); }
  let dotsOn = pixels();
  if (![...must, plan.name.box].every((b) => printed(dotsOn, S, b))) throw new CannotDraw('a name or a safety sign came out empty');
  if (tag.test) { paintTestBand(x, type); dotsOn = pixels(); }
  return blackAndWhitePng(dotsOn);
}

/**
 * Draw one name tag. Throws when it cannot be drawn whole; the message never holds a name.
 * @param {object} input the same object generateLabel() takes, plus pictureKey and pictureNight
 * @returns {Promise<{ buffer: Buffer, buffer203: Buffer, picture: string }>} the PNG at 1200 x 600
 *   and at 812 x 406, and the name of the picture on it ('' for none)
 */
async function drawStory(input) {
  const tag = readTag(input), type = lettering(tag.clubKey);
  const plan = await arrange(tag, type);
  checkLayout(tag, plan);
  let buffer;
  try { buffer = paint(type, tag, plan, PAPER_W); } catch (e) {
    // A picture is only decoration: the tag is drawn again without it.
    if (!plan.picture || e instanceof CannotDraw) throw e;
    console.warn(`[label] The picture "${tag.picture.id}" would not draw. This name tag prints without it.`);
    plan.picture = null;
    buffer = paint(type, tag, plan, PAPER_W);
  }
  return { buffer, buffer203: paint(type, tag, plan, DOTS_203), picture: plan.picture ? tag.picture.id : '' };
}

/** Draw the club marks and one tag, so the first child of the night does not wait for them. Never throws. */
async function warmStory() {
  try { await drawStory({ firstName: 'Ivy', lastName: 'Sample', clubName: 'Sparks' }); } catch { /* and so does the first tag */ }
  for (const key of Object.keys(MARK_WIDTH)) { try { await clubMark(key); } catch { /* that club's tags fall back on their own */ } }
}

module.exports = { drawStory, warmStory, CannotDraw, PAPER_W, PAPER_H, DOTS_203 };
