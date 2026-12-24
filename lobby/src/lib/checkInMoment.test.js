import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  momentFor, kickerFor, sublineFor, stickerFor, nameBox, nameRoomU, nameSizeU, nameUnderKicker, COPY_LEFT_U, COPY_RIGHT_U,
  KICKER_MARGIN_U, KICKER_TRACKING, KICKER_U, NAME_LINE_HEIGHT, NAME_MARK_CLEAR_U, NAME_ROOM_U, NAME_MIN_U, NAME_SHADOW_U,
  NAME_STEPS, RUN_EXIT_MS, WAVE_EXIT, bookWords, bookLineSize, BOOK_LINE_U, BOOK_LINE_MIN_U,
  streakWords, badgeScale, BADGE_U, BADGE_MIN_SCALE, BADGE_PAD_U, BADGE_FLAME_U, HEAD_GAP_U,
  DROPS, DROPS_AT, KICKER_FOOT, TOSS_AT, TOSS_ROOM_MS, WAVE_EDGE, dropTrack, tossAt, tossPlan, waveEdge,
} from './checkInMoment.js';
import { sample, toss, track, CURVE } from '../../../shared/joy.js';
import { SHAPES, markExtents, measureEm, shoutBaseline } from './brand.js';
import { DEFAULT_HOLD_MS } from './constants.js';
import { hostClearancePx } from './embed.js';

describe('momentFor', () => {
  it('ranks birthday over first-timer over welcome-back over welcome', () => {
    expect(momentFor({ isBirthday: true, isFirstTimer: true, welcomeBack: true })).toBe('birthday');
    expect(momentFor({ isFirstTimer: true, welcomeBack: true })).toBe('first');
    expect(momentFor({ welcomeBack: true })).toBe('back');
    expect(momentFor({})).toBe('welcome');
  });

  it('a finished book (owner 2026-12-02) beats a birthday, welcome-back and welcome, but not a first-timer', () => {
    expect(momentFor({ bookDone: 'Hang Glider' })).toBe('book');
    expect(momentFor({ bookDone: 'Hang Glider', isBirthday: true })).toBe('book');
    expect(momentFor({ bookDone: 'Hang Glider', welcomeBack: true })).toBe('book');
    expect(momentFor({ bookDone: 'Hang Glider', isFirstTimer: true })).toBe('first');
    expect(momentFor({ bookDone: null, isBirthday: true })).toBe('birthday');
  });
});

describe('the streak badge (owner 2026-12-02)', () => {
  it('says N WEEKS IN A ROW! from 6 (the tag flame\'s rule), up to 520, else nothing', () => {
    expect(streakWords(6)).toBe('6 WEEKS IN A ROW!');
    expect(streakWords(10)).toBe('10 WEEKS IN A ROW!');
    expect(streakWords(520)).toBe('520 WEEKS IN A ROW!');
    for (const bad of [5, 0, -3, 521, 7.5, '10', null, undefined, NaN]) expect(streakWords(bad)).toBeNull();
  });

  it('is a badge, not a moment: no streak changes which moment it is', () => {
    expect(momentFor({ isBirthday: true, streak: 10 })).toBe('birthday');
    expect(momentFor({ streak: 10 })).toBe('welcome');
  });

  const wide = (s) => s.length * 0.6;
  it('badges keep full size when the kicker and both plates fit one line', () => {
    expect(badgeScale({ kickerU: 10, badges: [] }, wide)).toBe(1);
    expect(badgeScale({ kickerU: 10, badges: [{ text: '+2 SHARES!' }] }, wide)).toBe(1);
  });

  it('badges shrink together, measured, to hold one line; never below the floor, then the row wraps', () => {
    const both = [{ text: '+123 SHARES!' }, { text: '123 WEEKS IN A ROW!', flame: true }];
    const s = badgeScale({ kickerU: 22, badges: both }, wide);
    expect(s).toBeLessThan(1);
    expect(s).toBeGreaterThanOrEqual(BADGE_MIN_SCALE);
    const used = 22 + both.reduce((sum, b) => sum + (wide(b.text) * BADGE_U + (b.flame ? BADGE_FLAME_U : 0)) * s + BADGE_PAD_U + HEAD_GAP_U, 0);
    expect(used).toBeLessThanOrEqual(NAME_ROOM_U + 0.1);
    expect(badgeScale({ kickerU: 80, badges: both }, wide)).toBe(BADGE_MIN_SCALE);
  });
});

describe('the finished-book moment (owner 2026-12-02)', () => {
  it('its kicker and sticker carry it; the sticker says BOOK DONE! over a trophy', () => {
    expect(kickerFor({}, 'book')).toBe('Congratulations');
    expect(stickerFor('book')).toEqual(['Book', 'done!']);
  });

  it('the line is FINISHED THE <BOOK> BOOK!, never saying book or the twice', () => {
    expect(bookWords('Hang Glider')).toBe('FINISHED THE HANG GLIDER BOOK!');
    expect(bookWords('the Hang Glider')).toBe('FINISHED THE HANG GLIDER BOOK!');
    expect(bookWords('Sparks Wingrunner')).toBe('FINISHED THE SPARKS WINGRUNNER BOOK!');
    expect(bookWords('T&T Ultimate Adventure Book 2')).toBe('FINISHED T&T ULTIMATE ADVENTURE BOOK 2!');
    for (const bad of [null, undefined, '', '   ', 42, {}]) expect(bookWords(bad)).toBeNull();
  });

  it('the line is fitted by measurement: the shout step, shrunk to one line, never below the floor', () => {
    const wide = (s) => s.length * 0.6;
    expect(bookLineSize('FINISHED THE HANG GLIDER BOOK!', wide)).toEqual({ size: BOOK_LINE_U, wraps: false });
    const long = 'FINISHED THE ' + 'W'.repeat(25) + ' BOOK!';
    const fit = bookLineSize(long, wide);
    expect(fit.size).toBeLessThan(BOOK_LINE_U);
    expect(fit.size).toBeGreaterThanOrEqual(BOOK_LINE_MIN_U);
    expect(fit.size * wide(long)).toBeLessThanOrEqual(NAME_ROOM_U + 0.05);
    expect(bookLineSize('X'.repeat(200), wide)).toEqual({ size: BOOK_LINE_MIN_U, wraps: true });
    expect(bookLineSize('ANY', () => 0).size).toBe(BOOK_LINE_U);
  });
});

describe('kickerFor', () => {
  it('names the kind of arrival', () => {
    expect(kickerFor({}, 'birthday')).toBe('Happy birthday');
    expect(kickerFor({}, 'first')).toBe('Welcome to Awana Clubs');
    expect(kickerFor({}, 'back')).toBe('Welcome back');
    expect(kickerFor({ presentation: 'late' }, 'welcome')).toBe('Welcome');
  });

  it('says a replayed recap is not happening now', () => {
    expect(kickerFor({ presentation: 'replay' }, 'welcome')).toBe('Also joined us tonight');
    expect(kickerFor({ presentation: 'replay' }, 'birthday')).toBe('Also joined us tonight');
  });
});

describe('sublineFor', () => {
  it('no stock tagline: a birthday with no ribbon and no phrase has no line', () => {
    expect(sublineFor('birthday')).toBeNull();
    expect(sublineFor('birthday', { ribbon: 'Birthday this Friday!' })).toBe('Birthday this Friday!');
  });

  it('first-timers and returning kids read like every arrival: the ribbon and the club phrase, or nothing', () => {
    expect(sublineFor('first')).toBeNull();
    expect(sublineFor('back')).toBeNull();
    expect(sublineFor('first', { phrase: 'Go Sparks!' })).toBe('Go Sparks!');
    expect(sublineFor('back', { ribbon: 'Birthday this Friday!' })).toBe('Birthday this Friday!');
  });

  it('never a filler line, an em dash or the old taglines', () => {
    for (const m of ['birthday', 'first', 'back', 'welcome']) {
      const line = sublineFor(m, { ribbon: null, phrase: null });
      expect(line).toBeNull();
    }
  });

  it('a plain welcome carries the ribbon and the club phrase, or nothing', () => {
    expect(sublineFor('welcome')).toBeNull();
    expect(sublineFor('welcome', { phrase: 'Go Sparks!' })).toBe('Go Sparks!');
    expect(sublineFor('welcome', { ribbon: 'Birthday this Friday!' })).toBe('Birthday this Friday!');
    expect(sublineFor('welcome', { ribbon: 'Birthday this Friday!', phrase: 'Go Sparks!' }))
      .toBe('Birthday this Friday! · Go Sparks!');
    expect(sublineFor('welcome', { phrase: '   ' })).toBeNull();
  });
});

describe('stickerFor', () => {
  it('only birthdays and first-timers get the hot sticker, never repeating the kicker', () => {
    expect(stickerFor('birthday').join(' ').toLowerCase()).not.toBe(kickerFor({}, 'birthday').toLowerCase());
    expect(stickerFor('birthday')).toEqual(['Birthday', 'week']);
    expect(stickerFor('first')).toEqual(['New!']);
    expect(stickerFor('back')).toBeNull();
    expect(stickerFor('welcome')).toBeNull();
  });

  it('never claims an age: no numbers on a birthday sticker', () => {
    expect(stickerFor('birthday').join(' ')).not.toMatch(/\d/);
  });
});

describe('nameSizeU', () => {
  const em = (perChar) => (t) => [...t].length * perChar;

  it('uses the catalog step for short names', () => {
    expect(nameSizeU('MAYA', em(0.7)).size).toBe(10.6);
    expect(nameSizeU('SOPHIA', em(0.7)).size).toBe(10.6);
    expect(nameSizeU('ISABELLA', em(0.7)).size).toBe(9.1);
    expect(nameSizeU('CHRISTOPHER', em(0.7)).size).toBe(7.6);
  });

  it('holds the mockup\'s cap heights: its Galindo steps (10u, 8.6u, 7.2u) times 1.057, Paytone One\'s shorter caps', () => {
    expect(NAME_STEPS.map(([, u]) => u)).toEqual([10.6, 9.1, 7.6]);
    [10, 8.6, 7.2].forEach((mock, i) => expect(Math.abs(NAME_STEPS[i][1] - mock * 1.057)).toBeLessThanOrEqual(0.05));
  });

  it('shrinks a name that would not fit the column at its step', () => {
    const { size, wraps } = nameSizeU('BARTHOLOMEW', em(1));
    expect(size).toBeCloseTo(NAME_ROOM_U / 11, 1);
    expect(size * 11).toBeLessThanOrEqual(NAME_ROOM_U + 0.01);
    expect(wraps).toBe(false);
  });

  it('never goes below the floor, and only wraps between words', () => {
    const long = 'MARY ELIZABETH ANNE-CATHERINE MARGARET';
    const r = nameSizeU(long, em(0.8));
    expect(r.size).toBe(NAME_MIN_U);
    expect(r.wraps).toBe(true);
    const oneWord = 'X'.repeat(60);
    const w = nameSizeU(oneWord, em(0.8));
    expect(w.size).toBe(NAME_MIN_U);
    expect(w.wraps).toBe(false);
  });

  it('survives a measure that reports nothing', () => {
    expect(nameSizeU('MAYA', () => 0).size).toBe(10.6);
    expect(nameSizeU('', em(1)).size).toBe(10.6);
  });
});

describe('nameRoomU: the column ends short of an embedding host\'s toggle', () => {
  // Inside the Journey kiosk's frame, Journey's 48px buttons float over the
  // bottom-right corner, in the rows a name sits on, and a name long
  // enough to fill the column (MAXIMILIANA WOLFESCHLEGEL, MARY KATHERINE) ran
  // under it on every screen.
  const em = (perChar) => (t) => [...t].length * perChar;
  const clearU = (vw, vh) => {
    const u = Math.min(vw / 100, (vh * 1.7778) / 100);
    return { stageU: vw / u, clear: hostClearancePx(vw) / u, u };
  };

  it('is NAME_ROOM_U standalone, on any screen', () => {
    expect(nameRoomU(100, 0)).toBe(NAME_ROOM_U);
    expect(nameRoomU(100, COPY_RIGHT_U)).toBe(NAME_ROOM_U);
    // A screen wider than 16:9 has more than 100u across: still the same column.
    expect(nameRoomU(133, 0)).toBe(NAME_ROOM_U);
  });

  it.each([[640, 480], [592, 432], [1280, 720], [1920, 1080]])(
    'embedded at %ix%i, a name that fills its room ends left of the toggle',
    (vw, vh) => {
      const { stageU, clear, u } = clearU(vw, vh);
      const room = nameRoomU(stageU, clear);
      expect(room).toBeLessThan(NAME_ROOM_U);
      // The name's right edge, in px, against the toggle's left edge.
      const nameRight = (COPY_LEFT_U + room) * u;
      const toggleLeft = vw - Math.max(0.03 * vw, 24) - 48;
      expect(nameRight).toBeLessThan(toggleLeft);
      // And a long name really is sized to it.
      const long = 'MAXIMILIANA WOLFESCHLEGEL';
      // (nameSizeU rounds the size to 0.01u, so it may run 0.005u an em
      // over, inside the air the room leaves for the shadow.)
      const width = long.length * 0.62;
      const { size } = nameSizeU(long, em(0.62), room);
      expect(size * width).toBeLessThanOrEqual(room + 0.005 * width + 1e-9);
    },
  );

  it('keeps the air NAME_ROOM_U leaves for the shadow', () => {
    const air = 100 - COPY_LEFT_U - COPY_RIGHT_U - NAME_ROOM_U;
    expect(nameRoomU(100, 12.5)).toBeCloseTo(100 - COPY_LEFT_U - 12.5 - air, 9);
  });

  it('a name that fits at its step is not touched by it', () => {
    expect(nameSizeU('BARTHOLOMEW', em(0.7), nameRoomU(100, 12.5)).size).toBe(nameSizeU('BARTHOLOMEW', em(0.7)).size);
  });

  it('its column is the stylesheet\'s .checkin__copy', () => {
    const css = readFileSync(resolve(__dirname, '../styles/app.css'), 'utf8');
    const rule = css.match(/\n\.checkin__copy \{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toContain(`left: calc(${COPY_LEFT_U} * var(--u))`);
    expect(rule).toContain(`right: calc(${COPY_RIGHT_U} * var(--u))`);
  });
});

describe('nameBox: room for a tall mark, clear of the kicker and the line', () => {
  const ink = (under, whole = under) => ({ under: markExtents(under), whole: markExtents(whole) });
  const at = { sizeU: 10.6, line: true };

  it('a plain name has none, at the plain line height', () => {
    for (const name of ['MAYA', 'BARTHOLOMEW', 'QUINN', 'JJ']) {
      expect(nameBox(ink(name), at)).toEqual({ lineHeight: NAME_LINE_HEIGHT, padTop: 0, padBottom: 0 });
    }
  });

  it('an accent under the kicker drops it clear, a stacked one further; one past its end needs nothing', () => {
    const emile = nameBox(ink('É'), at);
    const nguyen = nameBox(ink('NGUYỄ'), at);
    expect(emile.padTop).toBeGreaterThan(0.15);
    expect(emile.padBottom).toBe(0);
    expect(nguyen.padTop).toBeGreaterThan(emile.padTop);
    // JOSÉ under a short WELCOME: only JO sits under it.
    expect(nameBox(ink('JO', 'JOSÉ'), at)).toMatchObject({ padTop: 0, padBottom: 0 });
  });

  it('keeps the mark NAME_MARK_CLEAR_U off the kicker\'s letters, using its margin and foot', () => {
    // Real ink: É to 1.045em. The box's top is 0.737em up at the plain line
    // height; the kicker's caps stand KICKER_MARGIN_U + its foot above that.
    const { padTop } = nameBox({ under: { ascent: 1.045, descent: 0 }, whole: { ascent: 1.045, descent: 0 } }, at);
    const markTopU = (1.045 - 0.737 - padTop) * at.sizeU;
    expect(markTopU).toBeCloseTo(KICKER_MARGIN_U + 0.1465 * KICKER_U - NAME_MARK_CLEAR_U, 1);
  });

  it('a comma below gets room over the line under the name, and none when there is no line', () => {
    const stefan = nameBox(ink('ȘTEFAN'), at);
    expect(stefan.padTop).toBe(0);
    expect(stefan.padBottom).toBeGreaterThan(0.1);
    expect(nameBox(ink('ȘTEFAN'), { ...at, line: false }).padBottom).toBe(0);
    // Real ink: the comma and the shadow under it end exactly at the box.
    const real = nameBox({ under: { ascent: 0.7, descent: 0.351 }, whole: { ascent: 0.7, descent: 0.351 } }, at);
    expect(0.213 + real.padBottom).toBeCloseTo(0.351 + 0.45 / at.sizeU, 2);
  });

  it('finds the letters under the kicker by measuring them', () => {
    const em = (t) => [...t].length * 0.7;
    // 10u of kicker over a 10u name: a letter is 7u, so two start under it.
    expect(nameUnderKicker('ÉMILE', 10, 10, em)).toBe('ÉM');
    expect(nameUnderKicker('JOSÉ', 10, 10, em)).toBe('JO');
    expect(nameUnderKicker('JOSÉ', 30, 10, em)).toBe('JOSÉ');
    expect(nameUnderKicker('', 30, 10, em)).toBe('');
  });

  it('a name that wraps opens its rows until one row\'s marks clear the next', () => {
    const whole = markExtents('ȘTEFAN-ANDREI NGUYỄN');
    const wrapped = nameBox({ under: whole, whole }, { ...at, wraps: true });
    expect(wrapped.lineHeight).toBeGreaterThanOrEqual(whole.ascent + whole.descent + 0.1 - 1e-9);
    expect(nameBox(ink('MARY ELIZABETH'), { ...at, wraps: true }).lineHeight).toBe(NAME_LINE_HEIGHT);
  });

  it('its kicker numbers are the stylesheet\'s', () => {
    const css = readFileSync(resolve(__dirname, '../styles/app.css'), 'utf8');
    const rule = css.match(/\.checkin__kicker \{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toContain(`font-size: calc(${KICKER_U} * var(--u))`);
    expect(rule).toContain(`letter-spacing: ${KICKER_TRACKING}em`);
    expect(rule).toContain(`margin-bottom: calc(${KICKER_MARGIN_U} * var(--u))`);
    const name = css.match(/\.checkin__name \{([^}]*)\}/)?.[1] ?? '';
    expect(name).toContain(`line-height: ${NAME_LINE_HEIGHT}`);
    expect(name).toContain(`text-shadow: calc(${NAME_SHADOW_U} * var(--u)) calc(${NAME_SHADOW_U} * var(--u))`);
  });
});

describe('RUN_EXIT_MS', () => {
  it('covers the slowest wave drop, so the next run never starts its hold mid-exit', () => {
    for (const w of Object.values(WAVE_EXIT)) {
      expect(RUN_EXIT_MS).toBeGreaterThanOrEqual((w.delay + w.duration) * 1000);
    }
    // ...and not by much: the gap is dead air between two children.
    expect(RUN_EXIT_MS).toBeLessThan(1000);
  });
});

/* ── The name gets tossed and caught (joyful move 1) ─────────────── */

/** The moment on a 16:9 screen, in u, and where a name of these letters stands in it. */
const MOMENT = { width: 100, height: 29.25 };
const COPY_FOOT = 3.1;
/**
 * Lays a name out as app.css does. `widths` in em when they were measured (the
 * demo's JONAH); else the rough measure jsdom has.
 */
function laidOut(name, { widths = null, kicker = 'WELCOME', kickerW = null, badges = [], line = 0 } = {}) {
  const chars = [...name];
  const { size } = nameSizeU(name, measureEm);
  const foot = COPY_FOOT + line + (NAME_LINE_HEIGHT - shoutBaseline(NAME_LINE_HEIGHT)) * size;
  const marks = (ch) => markExtents(ch).ascent;
  const w = kickerW ?? [...kicker].length * 1.376;
  const under = nameUnderKicker(name, w, size, measureEm);
  const pad = nameBox({ under: under ? markExtents(under) : { ascent: 0, descent: 0 }, whole: markExtents(name) }, { sizeU: size, line: line > 0 }).padTop * size;
  let x = COPY_LEFT_U;
  const pieces = chars.map((ch, i) => {
    const w = (widths ? widths[i] : measureEm(ch)) * size;
    const p = { text: ch, x, w, foot, top: foot + marks(ch) * size };
    x += w;
    return p;
  });
  const boxTop = COPY_FOOT + line + NAME_LINE_HEIGHT * size + pad;
  const kFoot = boxTop + KICKER_MARGIN_U + KICKER_FOOT * KICKER_U;
  let bx = COPY_LEFT_U + w + HEAD_GAP_U;
  const plates = badges.map((bw) => { const b = { x: bx, w: bw, foot: boxTop + 1.6 - 0.8, top: boxTop + 5 }; bx += bw + HEAD_GAP_U; return b; });
  return { ...MOMENT, pieces, kicker: { x: COPY_LEFT_U, w, foot: kFoot, top: kFoot + 0.71 * KICKER_U }, badges: plates, line: line > 0 };
}
const JONAH = [86.703, 160.375, 155.5, 145.734, 157.531].map((px) => px / 203.52);
/** Where a piece's top corner is at `ms`. */
const topAt = (p, move, ms) => {
  const s = sample(move.track, ms - move.at);
  return p.foot - s.y + (p.top - p.foot) * s.scaleY * Math.cos((s.rotate * Math.PI) / 180) + (p.w / 2) * Math.sin((Math.abs(s.rotate) * Math.PI) / 180);
};
const footAt = (p, move, ms) => {
  const s = sample(move.track, ms - move.at);
  return p.foot - s.y - (p.w / 2) * Math.sin((Math.abs(s.rotate) * Math.PI) / 180);
};

describe('the toss (owner 2026-12-23, joyful move 1)', () => {
  it('waits until the name has been read, and never past the child\'s own time', () => {
    expect(TOSS_AT).toEqual({ first: 2200, flip: 3000 });
    expect(tossAt({ step: 0, holdMs: DEFAULT_HOLD_MS })).toBe(2200);
    expect(tossAt({ step: 3, holdMs: DEFAULT_HOLD_MS })).toBe(3000);
    expect(tossAt({ step: 0, holdMs: 2200 + TOSS_ROOM_MS - 1 })).toBeNull();
    expect(tossAt({ step: 1, holdMs: 3000 + TOSS_ROOM_MS - 1 })).toBeNull();
    expect(tossAt({ step: 1, holdMs: 3000 + TOSS_ROOM_MS })).toBe(3000);
  });

  it('knows the kit wave\'s own upper edge', () => {
    const nums = SHAPES.wave.d.split('L')[0].match(/-?[\d.]+/g).map(Number);
    const [, , vw, vh] = SHAPES.wave.viewBox.split(' ').map(Number);
    const line = [];
    for (let i = 2; i + 5 < nums.length; i += 6) {
      const [x0, y0, x1, y1, x2, y2, x3, y3] = nums.slice(i - 2, i + 6);
      for (let k = 0; k <= 60; k += 1) {
        const t = k / 60; const q = 1 - t;
        line.push([q ** 3 * x0 + 3 * q * q * t * x1 + 3 * q * t * t * x2 + t ** 3 * x3, q ** 3 * y0 + 3 * q * q * t * y1 + 3 * q * t * t * y2 + t ** 3 * y3]);
      }
    }
    const depth = (x) => { let i = 1; while (i < line.length - 1 && line[i][0] < x) i += 1; const [a, b] = [line[i - 1], line[i]]; return a[1] + ((b[1] - a[1]) * (x - a[0])) / ((b[0] - a[0]) || 1); };
    // The front wave fills the moment; the one behind it is mirrored and 3% wider at each side (app.css).
    const edge = (share) => 1 - Math.min(depth(share * vw), depth((1 - (share + 0.03) / 1.06) * vw)) / vh;
    WAVE_EDGE.forEach((v, i) => expect(v).toBeCloseTo(edge(i / 20), 2));
    // Between two of its places it never claims more wave than there is (a hundredth of the moment is 0.3u).
    for (let share = 0.24; share < 0.97; share += 0.01) expect(waveEdge(share, share)).toBeLessThan(edge(share) + 0.01);
    expect(waveEdge(0.6, 0.9)).toBe(0.741);
  });

  it('tosses the demo\'s name exactly as the demo did', () => {
    const plan = tossPlan(laidOut('JONAH', { widths: JONAH, kickerW: 184.812 / 19.2 }));
    expect(plan.letters.map((l) => l.up)).toEqual([4.6, 5.1, 7.2, 8, 6.9]);
    expect(plan.letters.map((l) => l.tilt)).toEqual([-6, 5, 4, 7, -6]);
    expect(plan.letters.map((l) => l.at)).toEqual([0, 45, 90, 135, 180]);
    plan.letters.forEach((l) => {
      const go = Math.sqrt(l.up / 6);
      expect(l.track).toEqual(toss({ up: l.up, dip: 0.9, tilt: l.tilt, depth: 0.16, stretch: 0.08, rebound: 0.05, rise: 300 * go, fall: 270 * go, hang: 90 }));
    });
    expect(plan.kicker.at).toBe(20);
    const welcome = toss({ up: 4.75, dip: 0.9, tilt: 4, depth: 0.12, stretch: 0.04, rebound: 0.06, rise: 285, hang: 190, fall: 270 });
    for (let ms = 0; ms <= welcome.dur; ms += 20) {
      const [a, b] = [sample(plan.kicker.track, ms), sample(welcome, ms)];
      for (const k of Object.keys(b)) expect(a[k]).toBeCloseTo(b[k], 1);
    }
    const hits = plan.letters.map((l) => l.hit);
    const last = Math.max(...hits);
    const heave = (k, lag) => track({ scaleY: [[0, 1], [lag, 1], [lag + 130, 1 - 0.05 * k, CURVE.sway], [lag + 180, 1 - 0.05 * k], [lag + 330, 1 + 0.06 * k, CURVE.rise], [lag + 640, 1 - 0.01 * k, CURVE.sway], [hits[0] + lag, 1, CURVE.sway], [last + 70 + lag, 1 - 0.022 * k, CURVE.sway], [last + 300 + lag, 1 + 0.007 * k, CURVE.sway], [last + 520 + lag, 1, CURVE.sway]] });
    expect(plan.front).toEqual(heave(1, 0));
    expect(plan.back).toEqual(heave(0.8, 70));
    expect(plan.ms).toBeLessThan(1900);
  });

  const NAMES = ['JO', 'MAYA', 'JONAH', 'RUTHIE', 'MAXIMILIANA', 'ANNE-MARIE', 'ZO\u00CB', '\u00C9LISE', 'JOS\u00C9', 'BARTHOLOMEW', 'WILLIAM', 'CHRISTOPHER', 'NGUY\u1EC4N'];
  const CASES = [
    ['under WELCOME', {}],
    ['under a long kicker', { kicker: 'WELCOME TO AWANA CLUBS' }],
    ['with both badges', { badges: [14, 22] }],
    ['with a line under it', { line: 3.2 }],
    ['with badges and a line', { badges: [14, 22], line: 3.4 }],
  ];
  for (const [words, extra] of CASES) for (const reverse of [false, true]) {
    it(`never over the wave, never into what stands over it: ${words}${reverse ? ', Backwards Night' : ''}`, () => {
      for (const name of NAMES) {
        const at = laidOut(name, extra);
        const plan = tossPlan({ ...at, reverse });
        for (let ms = 0; ms <= plan.ms; ms += 16) {
          at.pieces.forEach((p, i) => {
            const top = topAt(p, plan.letters[i], ms);
            const roof = waveEdge(p.x / 100, (p.x + p.w) / 100) * 29.25;
            expect(top, `${name} ${p.text} at ${ms}`).toBeLessThan(roof);
            for (const b of at.badges) if (p.x < b.x + b.w && p.x + p.w > b.x) expect(top, `${name} ${p.text} into a badge at ${ms}`).toBeLessThan(Math.max(b.foot, p.top + 0.45));
            if (p.x < at.kicker.x + at.kicker.w) {
              const foot = plan.kicker ? footAt(at.kicker, plan.kicker, ms) : at.kicker.foot;
              expect(top, `${name} ${p.text} into the kicker at ${ms}`).toBeLessThan(Math.max(foot + 0.1, p.top + 0.1));
            }
          });
          if (plan.kicker) expect(topAt(at.kicker, plan.kicker, ms)).toBeLessThan(waveEdge(at.kicker.x / 100, (at.kicker.x + at.kicker.w) / 100) * 29.25);
        }
      }
    });
  }

  it('leaves in reading order, all of them up within 360 ms; the last one first on Backwards Night', () => {
    for (const name of NAMES) {
      const at = laidOut(name);
      const plan = tossPlan(at);
      const starts = plan.letters.map((l) => l.at);
      expect(starts).toEqual([...starts].sort((a, b) => a - b));
      expect(Math.max(...starts) - Math.min(...starts)).toBeLessThanOrEqual(360);
      const back = tossPlan({ ...at, reverse: true }).letters.map((l) => l.at);
      expect(back).toEqual([...back].sort((a, b) => b - a));
    }
  });

  it('is caught in good time, and ends exactly where it began', () => {
    for (const [, extra] of CASES) for (const name of NAMES) {
      const plan = tossPlan(laidOut(name, extra));
      // The landings are over by then; what is left of the last wobble is under half a percent.
      expect(Math.max(...plan.letters.map((l) => l.hit))).toBeLessThan(1500);
      expect(plan.ms).toBeLessThan(2400);
      const rest = { x: 0, y: 0, rotate: 0, scaleX: 1, scaleY: 1, opacity: 1 };
      for (const t of [...plan.letters.map((l) => l.track), plan.front, plan.back, plan.knock, plan.ride(6.4), ...(plan.kicker ? [plan.kicker.track] : [])]) {
        expect(sample(t, t.dur)).toEqual(rest);
      }
      if (plan.kicker) {
        // WELCOME comes down after every letter it stood on.
        const down = plan.kicker.track.y.filter(([, v]) => v === 0)[1][0] + plan.kicker.at;
        plan.letters.filter((l) => l.under).forEach((l) => expect(down).toBeGreaterThan(l.hit));
      }
    }
  });

  it('neighbours never lean toward each other, except where a shoulder is open (A, L)', () => {
    for (const name of [...NAMES, 'OOOOO', 'NOON', 'HANNAH']) {
      const { letters } = tossPlan(laidOut(name));
      letters.slice(1).forEach((l, i) => {
        if (letters[i].tilt > 0 && l.tilt < 0) expect('AL').toContain([...name][i]);
      });
    }
  });

  it('whole words stay apart: close to half of the space between them is left at any time', () => {
    const LONG = ['ELIZABETH GRACE', 'CHRISTOPHER JOHN', 'MARY ELIZABETH ANNE', 'MARY-CATHERINE JO', 'ANNA CHRISTOPHERSON', 'WILHELMINA WINIFRED WREN'];
    for (const name of LONG) for (const [, extra] of CASES) for (const reverse of [false, true]) {
      const { size } = nameSizeU(name, measureEm);
      const space = measureEm(' ') * size;
      const base = laidOut('JO', extra);
      let x = COPY_LEFT_U;
      const all = name.split(' ').map((text) => {
        const p = { text, x, w: measureEm(text) * size, foot: base.pieces[0].foot, top: base.pieces[0].foot + 0.737 * size };
        x += p.w + space;
        return p;
      });
      // Two of them at most are thrown (nameToss.js); a third stands still beside them.
      const { letters, ms: end } = tossPlan({ ...base, pieces: all.slice(0, 2), reverse });
      letters.forEach((l) => {
        // Pressed down as deep as a letter is, only not as wide.
        expect(Math.min(...l.track.scaleY.map(([, v]) => v))).toBeCloseTo(1 - 0.16 * (Object.keys(extra).some((k) => k !== 'kicker') ? 0.55 : 1), 5);
      });
      for (let ms = 0; ms <= end; ms += 8) {
        // Each word's four corners, turned and squashed on the middle of its foot.
        const spans = all.map((p, i) => {
          const s = letters[i] ? sample(letters[i].track, ms - letters[i].at) : { x: 0, rotate: 0, scaleX: 1, scaleY: 1 };
          const a = (s.rotate * Math.PI) / 180;
          const xs = [-1, 1].flatMap((side) => [0, p.top - p.foot].map((up) => p.x + p.w / 2 + s.x + side * (p.w / 2) * s.scaleX * Math.cos(a) + up * s.scaleY * Math.sin(a)));
          return [Math.min(...xs), Math.max(...xs)];
        });
        spans.slice(1).forEach(([left], i) => expect(left - spans[i][1], `${name} after word ${i + 1} at ${ms}`).toBeGreaterThan(space * 0.45));
      }
    }
  });

  it('three drops, out of step, that start and end behind the wave', () => {
    const spans = DROPS.map((d) => [DROPS_AT + d.at, DROPS_AT + d.at + d.ms]);
    expect(spans).toEqual([[155, 795], [185, 1145], [225, 1045]]);
    for (const d of DROPS) {
      const t = dropTrack(d);
      expect(sample(t, 0).y).toBe(0);
      expect(sample(t, t.dur)).toMatchObject({ x: 0, y: 0, scaleX: 1, scaleY: 1 });
      expect(d.y + d.d / 2 + 2).toBeLessThan(waveEdge((d.x - 1) / 100, (d.x + d.over + 1) / 100) * 29.25);
    }
  });
});
