import { describe, expect, it } from 'vitest';
import * as R from './classroomRemote.js';

// The shared press and stage rules (the Sparks remote's, reused by Cast). The Worker's
// own suites (worker/test/classroom.test.js, cast.test.js) and the pages' suites
// (classroom/test/, site/test/cast.test.mjs) hold the rest; this file holds what Cast
// added on 2026-11-11 (owner: "All of those sound fantastic. Let's build them").

describe('Black (Cast): the press and the stage', () => {
  it('the press says on or off outright; anything else is not a press', () => {
    expect(R.CLASSROOM_ACTIONS).toContain('black');
    expect(R.sanitizeClassroomPress('black', { on: true, extra: 'x' })).toEqual({ action: 'black', data: { on: true } });
    expect(R.sanitizeClassroomPress('black', { on: false })).toEqual({ action: 'black', data: { on: false } });
    expect(R.sanitizeClassroomPress('black', {})).toBeNull();
    expect(R.sanitizeClassroomPress('black', { on: 'yes' })).toBeNull();
    expect(R.sanitizeClassroomPress('black')).toBeNull();
  });

  it('the stage carries black only while it is on, so an older stage reads exactly as before', () => {
    expect(R.sanitizeStage(null)).toEqual({ rev: 0, show: null, preview: null, cmds: [] });
    expect(R.sanitizeStage({ rev: 3, black: false })).toEqual({ rev: 3, show: null, preview: null, cmds: [] });
    expect(R.sanitizeStage({ rev: 3, black: 'yes' }).black).toBeUndefined();
    expect(R.sanitizeStage({ rev: 3, black: true })).toEqual({ rev: 3, show: null, preview: null, cmds: [], black: true });
    // What is up stays as it is under the black.
    const up = R.sanitizeStage({ rev: 4, black: true, show: { button: { id: 'babcdefgh', kind: 'text', text: 'Welcome' }, at: 5, page: 1 } });
    expect(up.black).toBe(true);
    expect(up.show.button.text).toBe('Welcome');
  });
});

describe('the house slide (Cast): one optional line', () => {
  it('is one cleaned line of at most 60 characters; anything else is the logo alone', () => {
    expect(R.CAST_HOUSE_LINE_MAX).toBe(60);
    expect(R.sanitizeHouse({ line: '  Welcome\n to   church ' })).toEqual({ line: 'Welcome to church' });
    expect(R.sanitizeHouse({ line: 'x'.repeat(200) }).line).toHaveLength(60);
    expect(R.sanitizeHouse({ line: 'Hi', savedAt: 'x', html: '<b>' })).toEqual({ line: 'Hi' });
    for (const bad of [null, undefined, 'Welcome', 7, [], { line: 7 }, { line: null }, {}]) expect(R.sanitizeHouse(bad)).toEqual({ line: '' });
  });
});

describe('a countdown and the clock (Cast): two more items', () => {
  const timer = (over = {}) => ({ id: 'babcdefgh', kind: 'timer', seconds: 300, ...over });

  it('a countdown is 15 s to 60 min in steps of 15 s, with an optional one-line title', () => {
    expect([R.CAST_TIMER_MIN_S, R.CAST_TIMER_MAX_S, R.CAST_TIMER_STEP_S]).toEqual([15, 3600, 15]);
    expect(R.sanitizeItem(timer())).toEqual({ id: 'babcdefgh', kind: 'timer', title: '', seconds: 300 });
    expect(R.sanitizeItem(timer({ title: '  Starting\n in ', seconds: 15 }))).toEqual({ id: 'babcdefgh', kind: 'timer', title: 'Starting in', seconds: 15 });
    expect(R.sanitizeItem(timer({ seconds: 3600 })).seconds).toBe(3600);
    expect(R.sanitizeItem(timer({ title: 'x'.repeat(90) })).title).toHaveLength(60);
    for (const seconds of [0, 14, 20, 3615, 300.5, '300', null, -15, Infinity]) expect(R.sanitizeItem(timer({ seconds }))).toBeNull();
  });

  it('endsAt (the Worker\'s) is kept when it is a real time, so a stored stage reads back whole', () => {
    expect(R.sanitizeItem(timer({ endsAt: 1794000000000.4 })).endsAt).toBe(1794000000000);
    for (const endsAt of [0, -5, 'soon', NaN, Infinity, null]) expect('endsAt' in R.sanitizeItem(timer({ endsAt }))).toBe(false);
    const stage = R.sanitizeStage({ rev: 2, show: { button: timer({ endsAt: 1794000000000, title: 'Starting in' }), at: 9, page: 1 } });
    expect(stage.show.button).toEqual({ id: 'babcdefgh', kind: 'timer', title: 'Starting in', seconds: 300, endsAt: 1794000000000 });
  });

  it('the clock carries nothing but its kind', () => {
    expect(R.sanitizeItem({ id: 'babcdefgh', kind: 'clock', title: 'x', text: 'y', endsAt: 5 })).toEqual({ id: 'babcdefgh', kind: 'clock', title: '' });
  });

  it('both go up as item presses and are views the TV may report; neither is ever a Sparks button', () => {
    expect(R.sanitizeClassroomPress('item', { item: timer() }).data.item.kind).toBe('timer');
    expect(R.sanitizeClassroomPress('item', { item: { id: 'babcdefgh', kind: 'clock' } }).data.item.kind).toBe('clock');
    expect(R.sanitizeClassroomNow({ view: 'timer' })).toEqual({ view: 'timer' });
    expect(R.sanitizeClassroomNow({ view: 'clock' })).toEqual({ view: 'clock' });
    expect(R.CAST_ONLY_KINDS).toEqual(['timer', 'clock', 'slide']);
    expect(R.CLASSROOM_PLAYABLE_KINDS).not.toContain('timer');
    const list = R.sanitizeButtons({ videos: [], items: [timer(), { id: 'bclock0001', kind: 'clock' }, { id: 'btext00001', kind: 'text', text: 'Hi' }] });
    expect(list.items.map((i) => i.kind)).toEqual(['text']);
  });
});

describe('the line-up (Cast): entries as an item press takes them, capped', () => {
  const text = (id, words = 'Hello') => ({ id, item: { id, kind: 'text', text: words } });

  it('an entry is {id, item}: never a shared screen, a countdown without its end', () => {
    expect(R.sanitizeLineupEntry(text('bentryone1'))).toEqual({ id: 'bentryone1', item: { id: 'bentryone1', kind: 'text', title: 'Hello', text: 'Hello', look: 'page' } });
    expect(R.sanitizeLineupEntry({ id: 'bentryone1', item: { id: 'bentryone1', kind: 'video', youtube: 'dQw4w9WgXcQ' } }).item).toMatchObject({ kind: 'video', youtube: 'dQw4w9WgXcQ', title: 'Video' });
    expect(R.sanitizeLineupEntry({ id: 'bentryone1', item: { id: 'bentryone1', kind: 'timer', seconds: 120, endsAt: 99 } }).item).toEqual({ id: 'bentryone1', kind: 'timer', title: '', seconds: 120 });
    for (const bad of [null, {}, { id: 'x', item: text('bentryone1').item }, { id: 'bentryone1', item: { id: 'bentryone1', kind: 'screen' } }, { id: 'bentryone1', item: { id: 'bentryone1', kind: 'text', text: '' } }]) {
      expect(R.sanitizeLineupEntry(bad)).toBeNull();
    }
  });

  it('an edit is all or nothing: too many, too much, a repeat or a bad entry is refused', () => {
    expect(R.CAST_LINEUP_MAX).toBe(12);
    const ok = R.cleanLineupEntries([text('bentryone1'), text('bentrytwo2')]);
    expect(ok.problem).toBe('');
    expect(ok.entries.map((e) => e.id)).toEqual(['bentryone1', 'bentrytwo2']);
    expect(R.cleanLineupEntries([]).problem).toBe('');
    expect(R.cleanLineupEntries(Array.from({ length: 13 }, (_, i) => text(`bentry${String(i).padStart(4, '0')}`))).problem).toBe('full');
    expect(R.cleanLineupEntries([text('bentryone1'), text('bentryone1')]).problem).toBe('entry');
    expect(R.cleanLineupEntries([text('bentryone1'), { id: 'nope' }]).problem).toBe('entry');
    expect(R.cleanLineupEntries('x').problem).toBe('entry');
    // Twelve of the longest text items still fit the characters cap.
    const long = 'x'.repeat(R.CLASSROOM_TEXT_MAX);
    const heavy = Array.from({ length: 12 }, (_, i) => text(`bentry${String(i).padStart(4, '0')}`, long));
    expect(R.cleanLineupEntries(heavy).problem).toBe('');
  });

  it('a read keeps what it can: bad entries dropped, `on` only when it is in the list', () => {
    const lu = R.sanitizeLineup({ rev: 4, savedAt: '2026-11-11T20:00:00Z', entries: [text('bentryone1'), { id: 'bad' }, text('bentryone1'), text('bentrytwo2')], on: 'bentrytwo2', button: 'bstagebtn01' });
    expect(lu).toEqual({ rev: 4, savedAt: '2026-11-11T20:00:00Z', entries: [R.sanitizeLineupEntry(text('bentryone1')), R.sanitizeLineupEntry(text('bentrytwo2'))], on: 'bentrytwo2', button: 'bstagebtn01' });
    expect(R.sanitizeLineup({ entries: [text('bentryone1')], on: 'bgone00001', button: 'bstagebtn01' })).toMatchObject({ on: null, button: null, rev: 0, savedAt: null });
    expect(R.sanitizeLineup(null)).toEqual({ rev: 0, savedAt: null, entries: [], on: null, button: null });
  });
});

// KVBC Awana 12 (owner 2026-11-29): the line-up becomes "a plan with sections", every slide its own item.
describe('the shared button list: quotas count only what is kept (KIO-BUG-08)', () => {
  const clip = (id) => ({ id, kind: 'clip', title: 'Skit', file: 'fabcdefghijkl0003', type: 'video/mp4' });
  const esv = (id, verses) => ({
    id, kind: 'scripture', version: 'ESV', ref: 'Psalm 119', title: 'x',
    pages: [Array.from({ length: verses }, (_, i) => `[${i + 1}] a`).join(' ')],
  });

  it('a duplicate clip does not use up a clip slot', () => {
    const out = R.sanitizeButtons({ videos: [], items: [clip('bclip0001'), clip('bclip0001'), clip('bclip0002'), clip('bclip0003'), clip('bclip0004')] });
    expect(out.items.map((b) => b.id)).toEqual(['bclip0001', 'bclip0002', 'bclip0003']);
  });

  it('an ESV item refused for its verses does not use up the verses of the items after it', () => {
    // 100 kept; 30 would make 130 (refused); 20 more makes exactly 120 (kept).
    const out = R.sanitizeButtons({ videos: [], items: [esv('bverseaaaa1', 100), esv('bversebbbb1', 30), esv('bversecccc1', 20)] });
    expect(out.items.map((b) => b.id)).toEqual(['bverseaaaa1', 'bversecccc1']);
  });

  it('a list stops at its item cap, and a kept list reads as before', () => {
    const out = R.sanitizeButtons({ videos: [], items: Array.from({ length: 12 }, (_, i) => ({ id: `btext${String(i).padStart(5, '0')}`, kind: 'text', text: 'Hi' })) });
    expect(out.items).toHaveLength(R.CLASSROOM_ITEMS_MAX);
    expect(out.items[0].id).toBe('btext00000');
  });
});

describe('the plan (Cast): sections of entries, capped, and the line-up it replaces', () => {
  const text = (id, words = 'Hello') => ({ id, item: { id, kind: 'text', text: words } });
  const section = (id, entries, extra = {}) => ({ id, title: 'Welcome', entries, ...extra });
  const slide = (id) => ({ id, item: { id, kind: 'slide', deck: 'dabcdefghij1', slide: 'sabcdefghij1', title: 'Store opens at 7:15' } });

  it('a slide is an item of its own: a deck and a slide id, Cast only', () => {
    expect(R.sanitizeItem(slide('bslide00001').item)).toEqual({ id: 'bslide00001', kind: 'slide', deck: 'dabcdefghij1', slide: 'sabcdefghij1', title: 'Store opens at 7:15' });
    expect(R.sanitizeItem({ id: 'bslide00001', kind: 'slide', deck: 'dabcdefghij1', slide: 'sabcdefghij1' }).title).toBe('Slide');
    for (const bad of [{ deck: 'x', slide: 'sabcdefghij1' }, { deck: 'dabcdefghij1', slide: 'dabcdefghij1' }, { deck: 'dABCDEFGHIJ1', slide: 'sabcdefghij1' }, {}]) {
      expect(R.sanitizeItem({ id: 'bslide00001', kind: 'slide', ...bad })).toBeNull();
    }
    expect(R.sanitizeButtons({ videos: [], items: [slide('bslide00001').item] }).items).toEqual([]);
    expect(R.sanitizeLineupEntry(slide('bslide00001'))).toEqual(R.sanitizeLineupEntry(slide('bslide00001')));
  });

  it('a YouTube video may carry its length (a search result\'s), for the plan\'s rough minutes', () => {
    expect(R.sanitizeVideo({ id: 'bvideo00001', youtube: 'dQw4w9WgXcQ', length: 221 })).toMatchObject({ length: 221 });
    for (const length of [0, -1, 2.5, 36001, '221']) expect(R.sanitizeVideo({ id: 'bvideo00001', youtube: 'dQw4w9WgXcQ', length })).not.toHaveProperty('length');
  });

  it('a section: an id, a title of 60 (Section when empty), folded only when true, its entries cleaned', () => {
    expect(R.sanitizePlanSection(section('bsection01', [text('bentryone1'), { id: 'bad' }, text('bentryone1')], { folded: true }))).toEqual({ id: 'bsection01', title: 'Welcome', folded: true, entries: [R.sanitizeLineupEntry(text('bentryone1'))] });
    expect(R.sanitizePlanSection({ id: 'bsection01', title: '  ', folded: 'yes' })).toEqual({ id: 'bsection01', title: 'Section', entries: [] });
    expect(R.sanitizePlanSection({ id: 'bsection01', title: 'x'.repeat(80) }).title).toHaveLength(R.CAST_PLAN_TITLE_MAX);
    expect(R.sanitizePlanSection({ title: 'No id' })).toBeNull();
  });

  it('an edit is all or nothing: 30 sections, 300 entries, the characters, ESV, ids once across the plan', () => {
    expect([R.CAST_PLAN_SECTIONS_MAX, R.CAST_PLAN_ENTRIES_MAX]).toEqual([30, 300]);
    const ok = R.cleanPlanSections([section('bsection01', [text('bentryone1')]), section('bsection02', [text('bentrytwo2'), slide('bslide00001')])]);
    expect(ok.problem).toBe('');
    expect(R.planEntries(ok).map((e) => e.id)).toEqual(['bentryone1', 'bentrytwo2', 'bslide00001']);
    expect(R.cleanPlanSections([]).problem).toBe('entry');
    expect(R.cleanPlanSections('x').problem).toBe('entry');
    expect(R.cleanPlanSections([section('bsection01', []), section('bsection01', [])]).problem).toBe('entry');
    expect(R.cleanPlanSections([section('bsection01', [text('bentryone1')]), section('bsection02', [text('bentryone1')])]).problem).toBe('entry');
    expect(R.cleanPlanSections([section('bsection01', [text('bentryone1'), { id: 'nope' }])]).problem).toBe('entry');
    expect(R.cleanPlanSections(Array.from({ length: 31 }, (_, i) => section(`bsec${String(i).padStart(4, '0')}`, []))).problem).toBe('full');
    const many = Array.from({ length: 301 }, (_, i) => text(`bentry${String(i).padStart(4, '0')}`));
    expect(R.cleanPlanSections([section('bsection01', many.slice(0, 300))]).problem).toBe('');
    expect(R.cleanPlanSections([section('bsection01', many.slice(0, 150)), section('bsection02', many.slice(150))]).problem).toBe('full');
    const verses = (id) => ({ id, item: { id, kind: 'scripture', version: 'ESV', ref: 'Psalm 119:1-40', pages: [Array.from({ length: 40 }, (_, i) => `[${i + 1}] a`).join(' ')] } });
    const esv = Array.from({ length: 4 }, (_, i) => verses(`besv${String(i).padStart(6, '0')}`));
    expect(R.cleanPlanSections([section('bsection01', esv)]).problem).toBe('esv');
  });

  it('a read keeps what it can, always has a section, and `on` only when it is in the plan', () => {
    const p = R.sanitizePlan({ rev: 7, savedAt: '2026-11-29T20:00:00Z', sections: [section('bsection01', [text('bentryone1')]), { id: 'bad' }, section('bsection01', []), section('bsection02', [text('bentryone1'), text('bentrytwo2')], { folded: true })], on: 'bentrytwo2', button: 'bstagebtn01' });
    expect(p.sections.map((s) => [s.id, s.entries.map((e) => e.id), Boolean(s.folded)])).toEqual([['bsection01', ['bentryone1'], false], ['bsection02', ['bentrytwo2'], true]]);
    expect(p).toMatchObject({ rev: 7, on: 'bentrytwo2', button: 'bstagebtn01' });
    expect(R.sanitizePlan(null)).toEqual({ rev: 0, savedAt: null, sections: [{ id: R.PLAN_FIRST_SECTION, title: 'Plan', entries: [] }], on: null, button: null });
    expect(R.sanitizePlan({ sections: [section('bsection01', [text('bentryone1')])], on: 'bgone00001', button: 'bstagebtn01' })).toMatchObject({ on: null, button: null });
  });

  it('today\'s line-up becomes one section titled Plan; the plan reads back as a flat line-up for an older page', () => {
    const lu = { rev: 4, savedAt: '2026-11-11T20:00:00Z', entries: [text('bentryone1'), text('bentrytwo2')], on: 'bentrytwo2', button: 'bstagebtn01' };
    const p = R.planFromLineup(lu);
    expect(p).toEqual({ rev: 4, savedAt: '2026-11-11T20:00:00Z', sections: [{ id: R.PLAN_FIRST_SECTION, title: 'Plan', entries: R.sanitizeLineup(lu).entries }], on: 'bentrytwo2', button: 'bstagebtn01' });
    expect(R.lineupFromPlan(p)).toEqual(R.sanitizeLineup(lu));
    const two = R.lineupFromPlan({ rev: 2, sections: [section('bsection01', [text('bentryone1')]), section('bsection02', [text('bentrytwo2')])] });
    expect(two.entries.map((e) => e.id)).toEqual(['bentryone1', 'bentrytwo2']);
    expect(R.planFromLineup(null).sections[0].entries).toEqual([]);
  });
});

describe('slide ranges (Cast, owner 2026-11-29): a deck split in the line-up', () => {
  const pdf = (extra = {}) => ({ id: 'bslides0001', kind: 'pdf', file: 'fdeck00000001', type: 'application/pdf', title: 'Store Night', ...extra });

  it('a PDF item keeps `from` and `to` only when they make sense', () => {
    expect(R.sanitizeItem(pdf({ from: 1, to: 5 }))).toMatchObject({ from: 1, to: 5 });
    expect(R.sanitizeItem(pdf({ from: 6 }))).toMatchObject({ from: 6 });
    expect(R.sanitizeItem(pdf({ from: 6 }))).not.toHaveProperty('to');
    expect(R.sanitizeItem(pdf({ to: 3 }))).toMatchObject({ to: 3 });
    expect(R.sanitizeItem(pdf({ from: 4, to: 4 }))).toMatchObject({ from: 4, to: 4 });
    for (const bad of [{ from: 5, to: 2 }, { from: 0 }, { to: 10000 }, { from: 1.5 }, { from: '2' }, { to: -1 }]) {
      const out = R.sanitizeItem(pdf(bad));
      expect(out).not.toBeNull();
      if ('from' in bad && 'to' in bad) { expect(out).not.toHaveProperty('from'); expect(out).not.toHaveProperty('to'); }
      for (const k of Object.keys(bad)) expect(out).not.toHaveProperty(k);
    }
    // Only slides have a range: a picture never carries one.
    expect(R.sanitizeItem({ id: 'bpicture001', kind: 'image', file: 'fpic000000001', type: 'image/png', from: 1, to: 2 })).not.toHaveProperty('from');
  });

  it('the line-up entry and the stage carry the range', () => {
    expect(R.sanitizeLineupEntry({ id: 'bslides0001', item: pdf({ from: 6, to: 9 }) }).item).toMatchObject({ from: 6, to: 9 });
    const stage = R.sanitizeStage({ rev: 2, show: { button: pdf({ from: 6, to: 9 }), at: 1, page: 7 } });
    expect(stage.show).toMatchObject({ page: 7, button: { from: 6, to: 9 } });
  });

  it('an item press may name the slide to start at, slides only', () => {
    expect(R.sanitizeClassroomPress('item', { item: pdf(), page: 4 }).data).toMatchObject({ page: 4 });
    for (const page of [0, 10000, 2.5, '3']) expect(R.sanitizeClassroomPress('item', { item: pdf(), page }).data).not.toHaveProperty('page');
    expect(R.sanitizeClassroomPress('item', { item: { id: 'btext000001', kind: 'text', text: 'Hi' }, page: 2 }).data).not.toHaveProperty('page');
  });

  it('slideBounds: the range inside the deck', () => {
    expect(R.slideBounds(pdf(), 12)).toEqual({ first: 1, last: 12 });
    expect(R.slideBounds(pdf({ from: 6, to: 9 }), 12)).toEqual({ first: 6, last: 9 });
    expect(R.slideBounds(pdf({ from: 6 }), 0)).toEqual({ first: 6, last: R.CAST_SLIDE_MAX });
    expect(R.slideBounds(pdf({ from: 6, to: 20 }), 12)).toEqual({ first: 6, last: 12 });
    expect(R.slideBounds(pdf({ from: 15 }), 12)).toEqual({ first: 12, last: 12 });
    expect(R.slideBounds(null, 3)).toEqual({ first: 1, last: 3 });
  });
});

describe('a Cast slide (KVBC Awana 12): one slide of a deck the lobby computer keeps', () => {
  const sl = (over = {}) => ({ id: 'bslide00001', kind: 'slide', deck: 'dabcdefghij12', slide: 'sabcdefghij34', title: 'Welcome', ...over });

  it('is {id, kind, title, deck, slide}: both ids checked, the title one line, nothing else kept', () => {
    expect(R.sanitizeItem(sl({ extra: 'x', file: 'fabcdefghijkl' }))).toEqual({ id: 'bslide00001', kind: 'slide', title: 'Welcome', deck: 'dabcdefghij12', slide: 'sabcdefghij34' });
    expect(R.sanitizeItem(sl({ title: ' Store' + String.fromCharCode(10) + 'Night ' })).title).toBe('Store Night');
    expect(R.sanitizeItem(sl({ title: '' })).title).toBe('Slide');
    expect(R.sanitizeItem(sl({ title: 'x'.repeat(200) })).title).toHaveLength(R.CLASSROOM_TITLE_MAX);
    for (const bad of [{ deck: '' }, { deck: 'd123' }, { deck: 'Dabcdefghij12' }, { deck: 'sabcdefghij12' }, { deck: 7 }, { slide: 'dabcdefghij12' }, { slide: 's12' }, { slide: null }, { slide: `s${'a'.repeat(21)}` }, { id: 'nope' }]) {
      expect(R.sanitizeItem(sl(bad))).toBeNull();
    }
  });

  it('Cast only: an item press, a line-up entry and a view the TV may report, never a Sparks button', () => {
    expect(R.CAST_ONLY_KINDS).toContain('slide');
    expect(R.sanitizeClassroomPress('item', { item: sl() }).data.item).toMatchObject({ kind: 'slide', deck: 'dabcdefghij12', slide: 'sabcdefghij34' });
    expect(R.sanitizeLineupEntry({ id: 'bslide00001', item: sl() }).item.slide).toBe('sabcdefghij34');
    expect(R.sanitizeShown(sl()).kind).toBe('slide');
    expect(R.sanitizeClassroomNow({ view: 'slide' })).toEqual({ view: 'slide' });
    expect(R.CLASSROOM_PLAYABLE_KINDS).not.toContain('slide');
    expect(R.sanitizeButtons({ videos: [], items: [sl(), { id: 'btext00001', kind: 'text', text: 'Hi' }] }).items.map((i) => i.kind)).toEqual(['text']);
  });

  it('the TV reports which deck and slide it drew, and `gone` when it could not find them', () => {
    const now = { view: 'slide', button: 'bslide00001', title: 'Welcome', deck: 'dabcdefghij12', slide: 'sabcdefghij34' };
    expect(R.sanitizeClassroomNow(now)).toEqual(now);
    expect(R.sanitizeClassroomNow({ ...now, gone: true })).toEqual({ ...now, gone: true });
    expect(R.sanitizeClassroomNow({ ...now, gone: 'yes' })).toEqual(now);
    expect(R.sanitizeClassroomNow({ ...now, rev: 7 })).toEqual({ ...now, rev: 7 });
    for (const rev of [0, -1, 1.5, '7']) expect(R.sanitizeClassroomNow({ ...now, rev })).toEqual(now);
    expect(R.sanitizeClassroomNow({ ...now, rev: 7, gone: true })).toEqual({ ...now, gone: true });
    // Both ids or neither; never on another view.
    expect(R.sanitizeClassroomNow({ ...now, deck: 'd12', gone: true })).toEqual({ view: 'slide', button: 'bslide00001', title: 'Welcome' });
    expect(R.sanitizeClassroomNow({ ...now, slide: undefined })).toEqual({ view: 'slide', button: 'bslide00001', title: 'Welcome' });
    expect(R.sanitizeClassroomNow({ ...now, view: 'pdf' })).toEqual({ view: 'pdf', button: 'bslide00001', title: 'Welcome' });
  });

  it('12.1: the build state and the plan section ride the stage like `page`, each only when it says something', () => {
    const at = { button: sl(), at: 5, page: 1 };
    expect(R.sanitizeStage({ rev: 1, show: { ...at, builds: 3, build: 2, section: 'bsection001' } }).show).toEqual({ ...at, builds: 3, build: 2, section: 'bsection001' });
    expect(R.sanitizeStage({ rev: 1, show: { ...at, builds: 3, build: 9 } }).show).toEqual({ ...at, builds: 3, build: 3 });
    expect(R.sanitizeStage({ rev: 1, show: { ...at, builds: 0, build: 2 } }).show).toEqual(at);
    expect(R.sanitizeStage({ rev: 1, show: { ...at, builds: 2, build: 0 } }).show).toEqual({ ...at, builds: 2 });
    for (const bad of [-1, 1.5, '2', 61]) expect(R.sanitizeStage({ rev: 1, show: { ...at, builds: bad, build: 1 } }).show).toEqual(at);
    expect(R.sanitizeStage({ rev: 1, show: { ...at, section: 'no section' } }).show).toEqual(at);
    // Builds only on a slide; a section on anything the plan put up.
    const text = { id: 'btext00001', kind: 'text', text: 'Hi' };
    expect(R.sanitizeStage({ rev: 1, show: { button: text, at: 5, page: 1, builds: 2, build: 1, section: 'bsection001' } }).show).toEqual({ button: { ...text, title: 'Hi', look: 'page' }, at: 5, page: 1, section: 'bsection001' });
  });

  it('12.1: the build press, and an item press that shows a slide whole or names its section', () => {
    expect(R.CLASSROOM_ACTIONS).toContain('build');
    expect(R.sanitizeClassroomPress('build', { step: 1 })).toEqual({ action: 'build', data: { step: 1 } });
    expect(R.sanitizeClassroomPress('build', { step: -1 })).toEqual({ action: 'build', data: { step: -1 } });
    expect(R.sanitizeClassroomPress('build', { to: 0 })).toEqual({ action: 'build', data: { to: 0 } });
    for (const bad of [{ step: 2 }, { to: -1 }, { to: 61 }, { to: '1' }, {}]) expect(R.sanitizeClassroomPress('build', bad)).toBeNull();
    expect(R.sanitizeClassroomPress('item', { item: sl(), builtAll: true, section: 'bsection001' }).data).toEqual({ item: R.sanitizeItem(sl()), builtAll: true, section: 'bsection001' });
    expect(R.sanitizeClassroomPress('item', { item: sl(), builtAll: 'yes', section: 'x' }).data).toEqual({ item: R.sanitizeItem(sl()) });
    // `builtAll` only for a slide.
    expect(R.sanitizeClassroomPress('item', { item: { id: 'btext00001', kind: 'text', text: 'Hi' }, builtAll: true }).data.builtAll).toBeUndefined();
  });
});

describe('Scripture by reference (Cast and the Sparks remote): a reference, a version and its pages', () => {
  const sc = (over = {}) => ({ id: 'bscripture1', kind: 'scripture', ref: 'John 3:16', pages: ['[16] For God so loved the world.'], ...over });

  it('the label is made from the reference and the version, KJV when none or an unknown one is named', () => {
    expect(R.sanitizeItem(sc({ label: 'John 3:16 (NIV)', title: 'x' }))).toEqual({ id: 'bscripture1', kind: 'scripture', title: 'John 3:16 (KJV)', ref: 'John 3:16', version: 'KJV', label: 'John 3:16 (KJV)', pages: ['[16] For God so loved the world.'] });
    expect(R.sanitizeItem(sc({ version: 'NIV' })).label).toBe('John 3:16 (KJV)');
    for (const id of ['KJV', 'ESV']) expect(R.sanitizeItem(sc({ version: id })).label).toBe(`John 3:16 (${id})`);
    // Only King James and the ESV (owner 2026-11-29): anything else reads as KJV.
    for (const id of ['BSB', 'WEB', 'ASV']) expect(R.sanitizeItem(sc({ version: id })).label).toBe('John 3:16 (KJV)');
    expect(R.sanitizeItem(sc({ ref: '  Psalm\n23 ', pages: [' [1] The LORD is my shepherd; ', '[2] He maketh me'] }))).toMatchObject({ ref: 'Psalm 23', label: 'Psalm 23 (KJV)', pages: ['[1] The LORD is my shepherd;', '[2] He maketh me'] });
  });

  it('the versions: KJV first and the default, then the ESV (through the Worker); nothing else', () => {
    expect(R.SCRIPTURE_VERSIONS.map((v) => v.id)).toEqual(['KJV', 'ESV']);
    expect(R.CAST_SCRIPTURE_VERSION).toBe('KJV');
    expect(R.SCRIPTURE_VERSIONS.filter((v) => v.remote).map((v) => v.id)).toEqual(['ESV']);
    expect(R.SCRIPTURE_VERSIONS.filter((v) => !v.remote).map((v) => v.dir)).toEqual(['kjv']);
    // Crossway's own words (https://api.esv.org/#copyright), the "marked ESV" variant, and its limit line.
    expect(R.ESV_NOTICE).toBe('Scripture quotations marked “ESV” are from the ESV® Bible (The Holy Bible, English Standard Version®), © 2001 by Crossway, a publishing ministry of Good News Publishers. Used by permission. All rights reserved. The ESV text may not be quoted in any publication made available to the public by a Creative Commons license. The ESV may not be translated into any other language.');
    expect(R.ESV_NOTICE_LIMIT).toBe('Users may not copy or download more than 500 verses of the ESV Bible or more than one half of any book of the ESV Bible.');
  });

  it('caps: a reference of 60, 1 to 40 pages, each one line of 900 at most, 12,000 characters in all', () => {
    expect([R.CAST_SCRIPTURE_REF_MAX, R.CAST_SCRIPTURE_PAGE_MAX, R.CAST_SCRIPTURE_TEXT_MAX, R.CAST_SCRIPTURE_PAGES_MAX]).toEqual([60, 900, 12000, 40]);
    expect(R.sanitizeItem(sc({ pages: ['x'.repeat(1000)] })).pages[0]).toHaveLength(900);
    expect(R.sanitizeItem(sc({ pages: Array(40).fill('a') })).pages).toHaveLength(40);
    for (const bad of [{ ref: '' }, { ref: 7 }, { pages: [] }, { pages: 'text' }, { pages: ['ok', ''] }, { pages: [7] }, { pages: Array(41).fill('a') }, { pages: Array(14).fill('x'.repeat(900)) }]) {
      expect(R.sanitizeItem(sc(bad))).toBeNull();
    }
  });

  it('an item press, a line-up entry and a Sparks button (2026-11-29); a view the TV may report', () => {
    expect(R.sanitizeClassroomPress('item', { item: sc() }).data.item.kind).toBe('scripture');
    expect(R.sanitizeLineupEntry({ id: 'bscripture1', item: sc() }).item.label).toBe('John 3:16 (KJV)');
    expect(R.sanitizeButtons({ videos: [], items: [sc({ version: 'ESV' })] }).items.map((b) => b.label)).toEqual(['John 3:16 (ESV)']);
    expect(R.sanitizeClassroomNow({ view: 'scripture', page: 2, pages: 3 })).toEqual({ view: 'scripture', page: 2, pages: 3 });
    expect(R.CLASSROOM_PLAYABLE_KINDS).not.toContain('scripture');
  });

  it('pages read as runs: bracketed numbers, numerals in the words stay words, old pages still read', () => {
    expect(R.scriptureRuns('[16] He lived 130 years. [4:1] Then [Romans 6:23] For the wages')).toEqual([
      { n: '16' }, { t: 'He lived 130 years.' }, { n: '4:1' }, { t: 'Then' }, { n: 'Romans 6:23' }, { t: 'For the wages' },
    ]);
    expect(R.scriptureRuns('16 For God so loved 17 For God sent')).toEqual([{ n: '16' }, { t: 'For God so loved' }, { n: '17' }, { t: 'For God sent' }]);
    expect(R.scriptureRuns('')).toEqual([]);
  });
});

// Owner 2026-11-15: "Drag on the phone's preview and a dot follows on the TV."
describe('the slides\' pointer (Cast)', () => {
  it('a place is two fractions of the slide, clamped to it, and whether the finger is down', () => {
    expect(R.sanitizePointer({ x: 0.25, y: 0.75, on: true, extra: 1 })).toEqual({ x: 0.25, y: 0.75, on: true });
    expect(R.sanitizePointer({ x: 0.123456, y: 2, on: false })).toEqual({ x: 0.1235, y: 1, on: false });
    expect(R.sanitizePointer({ x: -1, y: 0, on: true })).toEqual({ x: 0, y: 0, on: true });
    expect(R.sanitizePointer({ x: 0.5, y: 0.5 })).toBeNull();
    expect(R.sanitizePointer({ x: '0.5', y: 0.5, on: true })).toBeNull();
    expect(R.sanitizePointer({ x: Number.NaN, y: 0.5, on: true })).toBeNull();
    expect(R.sanitizePointer(null)).toBeNull();
  });

  it('about eight a second while dragging, and a cap a minute well above a real talk', () => {
    expect(R.CAST_POINTER_GAP_MS).toBe(125);
    expect(R.CAST_POINTER_PER_MIN).toBe(300);
  });
});

// Owner 2026-11-15: "The converter would pull the notes out alongside the slides, and they'd
// show only on the presenter's phone."
describe('speaker notes (Cast)', () => {
  it('one string per slide, line breaks kept, other control characters dropped, each cut to its limit', () => {
    expect(R.sanitizeNotes(['One\nTwo', '', 7, null, 'a\u0000b\tc'])).toEqual(['One\nTwo', '', '', '', 'abc']);
    expect(R.sanitizeNotes(['x'.repeat(R.CAST_NOTE_MAX + 9)])[0]).toHaveLength(R.CAST_NOTE_MAX);
    expect(R.sanitizeNotes('notes')).toBeNull();
    expect(R.CAST_NOTES_MAX_BYTES).toBe(256 * 1024);
  });
});
