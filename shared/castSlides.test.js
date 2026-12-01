import { describe, expect, it } from 'vitest';
import * as S from './castSlides.js';

// Cast slides (KVBC Awana 12): the deck format's one cleaner, docs/CAST-SLIDES-FORMAT.md
// section 1. The Worker, the editor and the TV all clean with it.

/** A seeded random source, so ids are the same every run. */
function seeded(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const ID = { d: 'dabcdefghij12', s: 'sabcdefghij12', i: 'iabcdefghij12', a: 'aabcdefghij12' };
const item = (extra) => ({ id: ID.i, x: 10, y: 20, w: 300, h: 200, ...extra });
const deckOf = (items, extra = {}) => ({ v: 1, id: ID.d, title: 'Store Night', rev: 3, updatedAt: '2026-11-29T18:00:00.000Z', slides: [{ id: ID.s, background: { color: '#344F3D' }, items }], ...extra });

describe('ids', () => {
  it('a prefix letter + 10-20 of [a-z0-9], per kind', () => {
    expect(S.isId('dabcdefghij', 'deck')).toBe(true);
    expect(S.isId('d' + 'a'.repeat(20), 'deck')).toBe(true);
    expect(S.isId('d' + 'a'.repeat(21), 'deck')).toBe(false);
    expect(S.isId('dabcdefghi', 'deck')).toBe(false);
    expect(S.isId('sabcdefghij', 'deck')).toBe(false);
    expect(S.isId('dABCDEFGHIJ', 'deck')).toBe(false);
    expect(S.isId('dabc-efghij', 'deck')).toBe(false);
    expect(S.isId(42, 'item')).toBe(false);
  });

  it('new ids are pure: the same random source gives the same ids, and they are valid', () => {
    expect(S.newSlideId(seeded(7))).toBe(S.newSlideId(seeded(7)));
    for (const [fn, kind] of [[S.newDeckId, 'deck'], [S.newSlideId, 'slide'], [S.newItemId, 'item'], [S.newAssetId, 'asset']]) {
      const id = fn(seeded(3));
      expect(S.isId(id, kind)).toBe(true);
      expect(id).toHaveLength(1 + S.ID_LENGTH);
    }
    // A broken source (1, NaN, negative) still makes a valid id.
    expect(S.isId(S.newItemId(() => 1), 'item')).toBe(true);
    expect(S.isId(S.newItemId(() => NaN), 'item')).toBe(true);
    expect(S.isId(S.newItemId(() => -3), 'item')).toBe(true);
  });
});

describe('sanitizeDeck', () => {
  it('keeps a good deck as it is', () => {
    const d = deckOf([item({ kind: 'clock' })]);
    expect(S.sanitizeDeck(d)).toEqual({ ...d, slides: [{ id: ID.s, background: { color: '#344f3d' }, items: [{ id: ID.i, kind: 'clock', x: 10, y: 20, w: 300, h: 200 }] }] });
  });

  it('is not a deck without a real id or in another format version', () => {
    expect(S.sanitizeDeck(null)).toBeNull();
    expect(S.sanitizeDeck([])).toBeNull();
    expect(S.sanitizeDeck({ ...deckOf([]), id: 'nope' })).toBeNull();
    expect(S.sanitizeDeck({ ...deckOf([]), v: 2 })).toBeNull();
    expect(S.sanitizeDeck({ ...deckOf([]), v: undefined }).v).toBe(1);
  });

  it('drops unknown fields, cleans the title, rev and time', () => {
    const d = S.sanitizeDeck({ ...deckOf([]), extra: 1, title: '  Store\n\tNight  ' + 'x'.repeat(100), rev: -4, updatedAt: 'soon' });
    expect(d).not.toHaveProperty('extra');
    expect(d.title.startsWith('Store Night x')).toBe(true);
    expect(d.title).toHaveLength(S.SLIDE_TITLE_MAX);
    expect(d.rev).toBe(0);
    expect(d.updatedAt).toBe('');
    expect(S.sanitizeDeck({ ...deckOf([]), title: '' }).title).toBe('Untitled');
    expect(S.sanitizeDeck({ ...deckOf([]), rev: 2.5 }).rev).toBe(0);
  });

  it('keeps at most SLIDES_MAX slides, drops bad and repeated ones', () => {
    const slides = Array.from({ length: S.SLIDES_MAX + 5 }, (_, n) => ({ id: `s${String(n).padStart(10, '0')}`, items: [] }));
    expect(S.sanitizeDeck({ ...deckOf([]), slides }).slides).toHaveLength(S.SLIDES_MAX);
    const d = S.sanitizeDeck({ ...deckOf([]), slides: [{ id: ID.s }, { id: ID.s, hidden: true }, { id: 'bad' }, 'x', null] });
    expect(d.slides).toEqual([{ id: ID.s, background: {}, items: [] }]);
  });
});

describe('sanitizeSlide', () => {
  it('hidden is literal true, notes plain text up to the limit, background cleaned', () => {
    const s = S.sanitizeSlide({ id: ID.s, hidden: 'yes', notes: 'a\u0000b\r\nc' + 'n'.repeat(5000), background: { color: 'red', asset: ID.a, fit: 'stretch', x: 1 }, items: [] });
    expect(s).not.toHaveProperty('hidden');
    expect(s.notes.startsWith('ab\nc')).toBe(true);
    expect(s.notes).toHaveLength(S.SLIDE_NOTES_MAX);
    expect(s.background).toEqual({ asset: ID.a, fit: 'cover' });
    expect(S.sanitizeSlide({ id: ID.s, hidden: true, notes: '   ' })).toEqual({ id: ID.s, hidden: true, background: {}, items: [] });
    expect(S.sanitizeSlide({ id: ID.s, background: { color: '#ABCDEF', fit: 'contain' } }).background).toEqual({ color: '#abcdef' });
  });

  it('keeps at most SLIDE_ITEMS_MAX items, drops bad and repeated ones', () => {
    const items = Array.from({ length: S.SLIDE_ITEMS_MAX + 3 }, (_, n) => item({ id: `i${String(n).padStart(10, '0')}`, kind: 'clock' }));
    expect(S.sanitizeSlide({ id: ID.s, items }).items).toHaveLength(S.SLIDE_ITEMS_MAX);
    const s = S.sanitizeSlide({ id: ID.s, items: [item({ kind: 'clock' }), item({ kind: 'clock', x: 99 }), item({ kind: 'nope', id: 'ibbbbbbbbbbb' })] });
    expect(s.items.map((i) => i.x)).toEqual([10]);
  });

  it('is null without a real id', () => {
    expect(S.sanitizeSlide({ id: 'sX' })).toBeNull();
    expect(S.sanitizeSlide(undefined)).toBeNull();
  });
});

describe('sanitizeSlideItem: the box every kind shares', () => {
  it('is the contract name sanitizeItem too', () => {
    expect(S.sanitizeItem).toBe(S.sanitizeSlideItem);
  });

  it('an item without a real id, kind or box is dropped', () => {
    expect(S.sanitizeSlideItem(item({ kind: 'clock', id: 'xabcdefghij' }))).toBeNull();
    expect(S.sanitizeSlideItem(item({ kind: 'html' }))).toBeNull();
    expect(S.sanitizeSlideItem(item({ kind: 'clock', x: '10' }))).toBeNull();
    expect(S.sanitizeSlideItem(item({ kind: 'clock', w: NaN }))).toBeNull();
    expect(S.sanitizeSlideItem(item({ kind: 'clock', h: Infinity }))).toBeNull();
  });

  it('clamps the place, size, rotation and opacity; flags are literal true', () => {
    const it2 = S.sanitizeSlideItem(item({ kind: 'clock', x: -99999, y: 99999, w: 1, h: 1e9, rotate: 720, opacity: 7, locked: 1 }));
    expect(it2).toEqual({ id: ID.i, kind: 'clock', x: S.SLIDE_POS_MIN_X, y: S.SLIDE_POS_MAX_Y, w: 4, h: S.SLIDE_SIZE_MAX_H, rotate: 360 });
    expect(S.sanitizeSlideItem(item({ kind: 'clock', rotate: -15, opacity: -1, locked: true }))).toMatchObject({ rotate: -15, opacity: 0, locked: true });
    expect(S.sanitizeSlideItem(item({ kind: 'clock', opacity: 0.5 })).opacity).toBe(0.5);
  });
});

describe('text', () => {
  it('fills defaults, clamps every number, and keeps the runs plain', () => {
    const t = S.sanitizeSlideItem(item({
      kind: 'text', valign: 'centre', font: 'Comic"; color: red', size: 9000, weight: 450, color: 'blue', lineHeight: 0.1, letterSpacing: 5, caps: 'yes', html: '<b>',
      paragraphs: [{ align: 'middle', runs: [{ text: '<script>alert(1)</script>\u0007ok\nline 2', bold: true, italic: 1, color: '#FFFFFF', size: 2, font: 'Segoe UI', extra: 1 }, 'bad'] }, 'bad'],
    }));
    expect(t).toEqual({
      id: ID.i, kind: 'text', x: 10, y: 20, w: 300, h: 200,
      valign: 'top', font: 'Jost', size: 600, weight: 500, color: '#3a332a', lineHeight: 0.6, letterSpacing: 1,
      paragraphs: [{ align: 'left', runs: [{ text: '<script>alert(1)</script>ok\nline 2', bold: true, color: '#ffffff', size: 8, font: 'Segoe UI' }] }],
    });
  });

  it('caps paragraphs and run text', () => {
    const paragraphs = Array.from({ length: 70 }, () => ({ align: 'center', runs: [{ text: 'x'.repeat(3000) }] }));
    const t = S.sanitizeSlideItem(item({ kind: 'text', paragraphs, caps: true, weight: 900 }));
    expect(t.paragraphs).toHaveLength(S.SLIDE_PARAGRAPHS_MAX);
    expect(t.paragraphs[0].runs[0].text).toHaveLength(S.SLIDE_RUN_TEXT_MAX);
    expect(t.caps).toBe(true);
    expect(t.weight).toBe(900);
    expect(S.sanitizeSlideItem(item({ kind: 'text' })).paragraphs).toEqual([]);
  });

  it('a font is a family name only', () => {
    expect(S.cleanFont('Segoe UI Semibold')).toBe('Segoe UI Semibold');
    expect(S.cleanFont('  Times   New Roman ')).toBe('Times New Roman');
    expect(S.cleanFont('a;b')).toBeUndefined();
    expect(S.cleanFont('x'.repeat(61))).toBeUndefined();
    expect(S.cleanFont("url('x')")).toBeUndefined();
    expect(S.cleanColor('#AbCdEf')).toBe('#abcdef');
    expect(S.cleanColor('#abc')).toBeUndefined();
    expect(S.cleanColor('rgb(0,0,0)')).toBeUndefined();
  });
});

describe('image', () => {
  it('needs an asset; fit, crop, radius and border are cleaned', () => {
    expect(S.sanitizeSlideItem(item({ kind: 'image' }))).toBeNull();
    expect(S.sanitizeSlideItem(item({ kind: 'image', asset: 'https://x/y.png' }))).toBeNull();
    const im = S.sanitizeSlideItem(item({ kind: 'image', asset: ID.a, fit: 'fill', crop: { x: 0.5, y: -1, w: 0.9, h: 2 }, radius: 9999, border: { color: '#000000', width: 99 } }));
    expect(im).toMatchObject({ asset: ID.a, fit: 'cover', crop: { x: 0.5, y: 0, w: 0.5, h: 1 }, radius: 540, border: { color: '#000000', width: 40 } });
    const plainIm = S.sanitizeSlideItem(item({ kind: 'image', asset: ID.a, fit: 'contain', crop: { x: 0, y: 0, w: 1, h: 1 }, radius: 0, border: { color: 'x', width: 3 } }));
    expect(plainIm).toEqual({ id: ID.i, kind: 'image', x: 10, y: 20, w: 300, h: 200, asset: ID.a, fit: 'contain' });
    expect(S.sanitizeSlideItem(item({ kind: 'image', asset: ID.a, crop: { x: 1, y: 0, w: 1, h: 1 } }))).not.toHaveProperty('crop');
  });
});

describe('shape', () => {
  it('a known shape only; fill may be null; radius on a rect only', () => {
    expect(S.sanitizeSlideItem(item({ kind: 'shape', shape: 'star' }))).toBeNull();
    expect(S.sanitizeSlideItem(item({ kind: 'shape', shape: 'rect', fill: null, stroke: '#123456', strokeWidth: 200, radius: 30 })))
      .toMatchObject({ shape: 'rect', fill: null, stroke: '#123456', strokeWidth: 80, radius: 30 });
    const e = S.sanitizeSlideItem(item({ kind: 'shape', shape: 'ellipse', fill: 'pink', radius: 30 }));
    expect(e).not.toHaveProperty('fill');
    expect(e).not.toHaveProperty('radius');
    expect(S.sanitizeSlideItem(item({ kind: 'shape', shape: 'arrow', strokeWidth: -2 })).strokeWidth).toBe(0);
  });
});

describe('video', () => {
  it('a YouTube id or an asset (the YouTube id wins when both)', () => {
    expect(S.sanitizeSlideItem(item({ kind: 'video' }))).toBeNull();
    expect(S.sanitizeSlideItem(item({ kind: 'video', youtube: 'too-short' }))).toBeNull();
    const both = S.sanitizeSlideItem(item({ kind: 'video', youtube: 'dQw4w9WgXcQ', asset: ID.a }));
    expect(both.youtube).toBe('dQw4w9WgXcQ');
    expect(both).not.toHaveProperty('asset');
    expect(S.sanitizeSlideItem(item({ kind: 'video', asset: ID.a })).asset).toBe(ID.a);
  });

  it('start, end, volume and onEnd are cleaned; an end before the start goes', () => {
    const v = S.sanitizeSlideItem(item({ kind: 'video', youtube: 'dQw4w9WgXcQ', start: 12, end: 210, muted: true, volume: 80.4, loop: true, onEnd: 'next' }));
    expect(v).toMatchObject({ start: 12, end: 210, muted: true, volume: 80, loop: true, onEnd: 'next' });
    const w = S.sanitizeSlideItem(item({ kind: 'video', youtube: 'dQw4w9WgXcQ', start: 50, end: 10, volume: 500, onEnd: 'loop', muted: 'no' }));
    expect(w).toMatchObject({ start: 50, volume: 100, onEnd: 'stay' });
    expect(w).not.toHaveProperty('end');
    expect(w).not.toHaveProperty('muted');
  });
});

describe('scripture', () => {
  it('makes the label, keeps KJV or ESV, needs pages', () => {
    expect(S.sanitizeSlideItem(item({ kind: 'scripture', ref: 'John 3:16', pages: [] }))).toBeNull();
    expect(S.sanitizeSlideItem(item({ kind: 'scripture', ref: '', pages: ['x'] }))).toBeNull();
    const s = S.sanitizeSlideItem(item({ kind: 'scripture', ref: 'John 3:16', version: 'NIV', label: 'evil', pages: ['[16] For God so loved', '', 'x'.repeat(1000)], size: 1, color: '#FFFFFF' }));
    expect(s).toMatchObject({ ref: 'John 3:16', version: 'KJV', label: 'John 3:16 (KJV)', size: 8, color: '#ffffff' });
    expect(s.pages).toHaveLength(2);
    expect(s.pages[1]).toHaveLength(S.SLIDE_SCRIPTURE_PAGE_MAX);
    expect(S.sanitizeSlideItem(item({ kind: 'scripture', ref: 'John 3:16', version: 'ESV', pages: ['x'] })).label).toBe('John 3:16 (ESV)');
    const many = S.sanitizeSlideItem(item({ kind: 'scripture', ref: 'Ps 119', pages: Array.from({ length: 50 }, () => 'v') }));
    expect(many.pages).toHaveLength(S.SLIDE_SCRIPTURE_PAGES_MAX);
  });
});

describe('countdown and clock', () => {
  it('seconds 15..3600 in steps of 15', () => {
    const c = (seconds) => S.sanitizeSlideItem(item({ kind: 'countdown', seconds })).seconds;
    expect(c(1)).toBe(15);
    expect(c(99999)).toBe(3600);
    expect(c(301)).toBe(300);
    expect(c(308)).toBe(315);
    expect(c('5')).toBe(300);
    expect(S.sanitizeSlideItem(item({ kind: 'countdown', seconds: 60, title: ' Game\ntime in ', font: 'Jost', color: '#B9A48E', endsAt: 5 })))
      .toEqual({ id: ID.i, kind: 'countdown', x: 10, y: 20, w: 300, h: 200, seconds: 60, title: 'Game time in', font: 'Jost', color: '#b9a48e' });
    expect(S.sanitizeSlideItem(item({ kind: 'clock', font: 'bad;', color: '#000000', size: 40 })))
      .toEqual({ id: ID.i, kind: 'clock', x: 10, y: 20, w: 300, h: 200, color: '#000000' });
  });
});

describe('layouts, blank decks and sizes', () => {
  it('every layout makes a slide the cleaner keeps exactly as made', () => {
    expect(S.LAYOUTS.map((l) => l.name)).toEqual(['Title', 'Title + text', 'Picture', 'Verse', 'Video', 'Blank']);
    for (const { id } of S.LAYOUTS) {
      const slide = S.layoutSlide(id, seeded(11));
      expect(S.sanitizeSlide(slide)).toEqual(slide);
      expect(new Set(slide.items.map((i) => i.id)).size).toBe(slide.items.length);
    }
    expect(S.layoutSlide('blank', seeded(1)).items).toEqual([]);
    expect(S.layoutSlide('nope', seeded(1)).items).toEqual([]);
  });

  it('layouts wear the church look: Jost headings, Almarai body, the four colours', () => {
    const title = S.layoutSlide('title', seeded(2));
    expect(title.background.color).toBe(S.CHURCH.green);
    const texts = title.items.filter((i) => i.kind === 'text');
    expect(texts.map((t) => t.font)).toEqual(['Jost', 'Jost', 'Almarai']);
    expect(texts[0]).toMatchObject({ caps: true, color: S.CHURCH.tan });
    expect(texts[1].color).toBe(S.CHURCH.cream);
    expect(S.layoutSlide('title-text', seeded(2)).background.color).toBe(S.CHURCH.cream);
  });

  it('blankDeck is a clean deck with one Title slide', () => {
    const d = S.blankDeck('  Store Night ', seeded(5));
    expect(S.sanitizeDeck(d)).toEqual(d);
    expect(d.title).toBe('Store Night');
    expect(d.slides).toHaveLength(1);
    expect(S.blankDeck('', seeded(5)).title).toBe('Untitled');
    expect(S.blankDeck('x', seeded(5))).toEqual(S.blankDeck('x', seeded(5)));
  });

  it('deckBytes counts the JSON as UTF-8', () => {
    expect(S.deckBytes({ a: 'é' })).toBe(new TextEncoder().encode(JSON.stringify({ a: 'é' })).length);
    expect(S.deckBytes({ a: '😀 ✓' })).toBe(new TextEncoder().encode(JSON.stringify({ a: '😀 ✓' })).length);
    expect(S.deckTooBig({ a: 'x'.repeat(S.SLIDES_DECK_MAX_BYTES) })).toBe(true);
    expect(S.deckTooBig(S.blankDeck('x', seeded(1)))).toBe(false);
  });

  it('deckAssets lists every asset once', () => {
    const d = deckOf([item({ kind: 'image', asset: ID.a }), item({ id: 'izzzzzzzzzz', kind: 'video', asset: 'abbbbbbbbbbb' })]);
    d.slides[0].background = { asset: ID.a };
    expect(S.deckAssets(d).sort()).toEqual([ID.a, 'abbbbbbbbbbb'].sort());
    expect(S.deckAssets(null)).toEqual([]);
  });

  it('cleaning is idempotent on anything', () => {
    const junk = deckOf([item({ kind: 'text', paragraphs: [{ runs: [{ text: 'hi', size: 9e9 }] }], rotate: 'x' }), item({ id: 'iqqqqqqqqqq', kind: 'shape', shape: 'line', fill: 3 })]);
    const once = S.sanitizeDeck(junk);
    expect(S.sanitizeDeck(once)).toEqual(once);
  });
});

describe('motion and sound (12.1)', () => {
  const slideOf = (items, extra = {}) => S.sanitizeSlide({ id: ID.s, background: {}, items, ...extra });
  const it2 = (id, extra) => ({ id, kind: 'shape', shape: 'rect', x: 0, y: 0, w: 10, h: 10, ...extra });

  it('a transition is kept clean: a known kind, its length in 50 ms steps within 200..1500', () => {
    expect(slideOf([], { transition: { kind: 'push', ms: 730 } }).transition).toEqual({ kind: 'push', ms: 750 });
    expect(slideOf([], { transition: { kind: 'wipe', ms: 9000 } }).transition).toEqual({ kind: 'wipe', ms: 1500 });
    expect(slideOf([], { transition: { kind: 'fade', ms: 5 } }).transition).toEqual({ kind: 'fade', ms: 200 });
    expect(slideOf([], { transition: { kind: 'none' } }).transition).toEqual({ kind: 'none', ms: 400 });
    expect(slideOf([], { transition: { kind: 'spin', ms: 400 } }).transition).toBeUndefined();
    expect(slideOf([], { transition: 'fade' }).transition).toBeUndefined();
  });

  it('a slide without one comes up with the standard fade; "none" is honoured', () => {
    expect(S.slideTransition(slideOf([]))).toEqual({ kind: 'fade', ms: 400 });
    expect(S.slideTransition(slideOf([], { transition: { kind: 'none', ms: 300 } }))).toEqual({ kind: 'none', ms: 300 });
    expect(S.slideTransition(null)).toEqual(S.DEFAULT_TRANSITION);
  });

  it('a build is kept clean, and never on a sound', () => {
    const s = slideOf([
      it2('iaaaaaaaaaa1', { build: { order: 2.4, effect: 'rise' } }),
      it2('iaaaaaaaaaa2', { build: { order: 99, effect: 'zoom' } }),
      it2('iaaaaaaaaaa3', { build: { effect: 'fade' } }),
      { id: 'iaaaaaaaaaa4', kind: 'audio', asset: ID.a, x: 0, y: 0, w: 120, h: 120, build: { order: 1, effect: 'fade' } },
    ]);
    expect(s.items[0].build).toEqual({ order: 2, effect: 'rise' });
    expect(s.items[1].build).toEqual({ order: 60, effect: 'appear' });
    expect(s.items[2].build).toBeUndefined();
    expect(s.items[3].build).toBeUndefined();
  });

  it('the build steps: distinct orders, lowest first; items sharing an order come in together', () => {
    const s = slideOf([
      it2('iaaaaaaaaaa1', { build: { order: 5, effect: 'fade' } }),
      it2('iaaaaaaaaaa2'),
      it2('iaaaaaaaaaa3', { build: { order: 2, effect: 'appear' } }),
      it2('iaaaaaaaaaa4', { build: { order: 5, effect: 'rise' } }),
    ]);
    expect(S.buildSteps(s)).toEqual([2, 5]);
    expect(S.buildCount(s)).toBe(2);
    expect(s.items.map((i) => S.itemStep(s, i))).toEqual([2, 0, 1, 2]);
    expect(s.items.map((i) => S.isBuilt(s, i, 0))).toEqual([false, true, false, false]);
    expect(s.items.map((i) => S.isBuilt(s, i, 1))).toEqual([false, true, true, false]);
    expect(s.items.map((i) => S.isBuilt(s, i, 2))).toEqual([true, true, true, true]);
    expect(s.items.map((i) => S.isBuilt(s, i, undefined))).toEqual([true, true, true, true]);
    expect(S.buildCount(slideOf([it2('iaaaaaaaaaa1')]))).toBe(0);
    expect(S.buildCount(null)).toBe(0);
  });

  it('a sound: an asset, its volume, loop and keep; never without an asset', () => {
    const s = slideOf([
      { id: 'iaaaaaaaaaa1', kind: 'audio', asset: ID.a, x: 1740, y: 60, w: 120, h: 120, volume: 40.6, loop: true, keep: true, rotate: 0 },
      { id: 'iaaaaaaaaaa2', kind: 'audio', asset: ID.a, x: 0, y: 0, w: 120, h: 120, volume: 100, loop: 'yes' },
      { id: 'iaaaaaaaaaa3', kind: 'audio', x: 0, y: 0, w: 120, h: 120 },
    ]);
    expect(s.items).toEqual([
      { id: 'iaaaaaaaaaa1', kind: 'audio', asset: ID.a, x: 1740, y: 60, w: 120, h: 120, volume: 41, loop: true, keep: true },
      { id: 'iaaaaaaaaaa2', kind: 'audio', asset: ID.a, x: 0, y: 0, w: 120, h: 120 },
    ]);
    // Its file is one of the deck's assets (kept, and deleted with the last deck naming it).
    expect(S.deckAssets(deckOf(s.items))).toEqual([ID.a]);
  });
});
