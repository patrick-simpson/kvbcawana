// Cast slides, the editor's pure helpers (site/cast/desk/slides/logic.js): the undo history,
// resize / turn / snap maths, the editing box read back as paragraphs of runs (never HTML),
// bold over part of the words, and the plain words of the Slides list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../cast/desk/slides/logic.js';
import { createSlidesApi } from '../cast/desk/slides/api.js';

/* ── A tiny stand-in for DOM nodes (what readEditable / locateOffset read) ── */
function el(name, style = {}, ...kids) {
  const n = { nodeType: 1, nodeName: name, style, childNodes: [], parentNode: null };
  for (const k of kids) { const c = typeof k === 'string' ? txt(k) : k; c.parentNode = n; n.childNodes.push(c); }
  return n;
}
function txt(s) { return { nodeType: 3, nodeName: '#text', nodeValue: s, parentNode: null }; }
const ITEM = { font: 'Jost', size: 144, color: '#f6f2ea', align: 'center' };

test('history: undo and redo walk snapshots; a new change drops the redo side', () => {
  const h = L.createHistory();
  h.reset({ d: 'a' });
  assert.equal(h.canUndo(), false);
  assert.ok(h.push({ d: 'b' }));
  assert.ok(h.push({ d: 'c' }));
  assert.equal(h.push({ d: 'c' }), false, 'no change, nothing recorded');
  assert.equal(h.undo().d, 'b');
  assert.equal(h.undo().d, 'a');
  assert.equal(h.undo(), null);
  assert.equal(h.redo().d, 'b');
  h.push({ d: 'x' });
  assert.equal(h.canRedo(), false);
  assert.equal(h.undo().d, 'b');
});

test('history: typing in one box coalesces into one step; a pause, another key or seal breaks it', () => {
  let t = 0;
  const h = L.createHistory({ coalesceMs: 1000, now: () => t });
  h.reset({ d: '' });
  for (const s of ['S', 'St', 'Sto', 'Stor']) { t += 200; h.push({ d: s }, 'type:i1'); }
  assert.equal(h.size(), 2);
  t += 2000; h.push({ d: 'Store' }, 'type:i1');
  assert.equal(h.size(), 3, 'a pause starts a new step');
  t += 100; h.push({ d: 'Store!' }, 'type:i2');
  assert.equal(h.size(), 4, 'another box is another step');
  t += 100; h.seal(); h.push({ d: 'Store!!' }, 'type:i2');
  assert.equal(h.size(), 5);
  assert.equal(h.undo().d, 'Store!');
  assert.equal(h.undo().d, 'Store');
  assert.equal(h.undo().d, 'Stor');
  assert.equal(h.undo().d, '');
});

test('history: the limit keeps the newest steps', () => {
  const h = L.createHistory({ limit: 3 });
  h.reset({ d: '0' });
  for (const d of ['1', '2', '3', '4']) h.push({ d });
  assert.equal(h.size(), 3);
  assert.equal(h.undo().d, '3');
  assert.equal(h.undo().d, '2');
  assert.equal(h.undo(), null);
});

test('resize: each handle moves its own sides, the opposite side stays', () => {
  const b = { x: 100, y: 100, w: 400, h: 200 };
  assert.deepEqual(L.resizeBox(b, 'e', 50, 30), { x: 100, y: 100, w: 450, h: 200 });
  assert.deepEqual(L.resizeBox(b, 'w', 50, 30), { x: 150, y: 100, w: 350, h: 200 });
  assert.deepEqual(L.resizeBox(b, 's', 50, 30), { x: 100, y: 100, w: 400, h: 230 });
  assert.deepEqual(L.resizeBox(b, 'nw', -20, -10), { x: 80, y: 90, w: 420, h: 210 });
  assert.deepEqual(L.resizeBox(b, 'se', -1000, -1000), { x: 100, y: 100, w: 16, h: 16 }, 'never under the minimum');
});

test('resize: keeping the shape scales both sides from a corner, about the middle from a side', () => {
  const b = { x: 0, y: 0, w: 400, h: 200 };
  assert.deepEqual(L.resizeBox(b, 'se', 100, 10, { keep: true }), { x: 0, y: 0, w: 500, h: 250 });
  assert.deepEqual(L.resizeBox(b, 'nw', -100, 0, { keep: true }), { x: -100, y: -50, w: 500, h: 250 });
  assert.deepEqual(L.resizeBox(b, 'e', 200, 0, { keep: true }), { x: 0, y: -50, w: 600, h: 300 });
  const tiny = L.resizeBox(b, 'se', -1000, -1000, { keep: true });
  assert.equal(tiny.w / tiny.h, 2, 'the shape holds at the minimum');
});

test('resize: a turned item grows along its own sides, its far corner fixed in place', () => {
  const b = { x: 0, y: 0, w: 200, h: 100, rotate: 90 };
  // Turned a quarter: its own "east" is down the screen.
  const r = L.resizeBox(b, 'e', 0, 50);
  assert.equal(Math.round(r.w), 250);
  assert.equal(Math.round(r.h), 100);
  // The west side's middle (on screen: the top middle of the turned box) has not moved.
  const westMid = (box) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 - box.w / 2 });
  assert.deepEqual([Math.round(westMid(r).x), Math.round(westMid(r).y)], [Math.round(westMid(b).x), Math.round(westMid(b).y)]);
});

test('turn: straight up is 0, quarters settle, Shift steps by 15', () => {
  assert.equal(L.turnFrom(0, 0, 0, -100), 0);
  assert.equal(L.turnFrom(0, 0, 100, 0), 90);
  assert.equal(L.turnFrom(0, 0, 100, 5), 90, 'within 4° of a quarter it settles');
  assert.equal(L.turnFrom(0, 0, -100, 0), -90);
  assert.equal(L.turnFrom(0, 0, 0, 100), 180);
  assert.equal(L.turnFrom(0, 0, 100, -60, { step: true }), 60);
});

test('snap: the middle of the slide wins within the limit and names itself', () => {
  const t = L.snapTargets([]);
  const r = L.snapMove({ x: 755, y: 300, w: 400, h: 100 }, t, 8);
  assert.equal(r.dx, 5, 'moved to centre (960 - 200 = 760)');
  assert.equal(r.dy, 0);
  assert.deepEqual(r.guides.map((g) => [g.axis, g.at, g.label]), [['x', 960, 'Middle of the slide']]);
  const far = L.snapMove({ x: 700, y: 300, w: 400, h: 100 }, t, 8);
  assert.deepEqual([far.dx, far.dy, far.guides.length], [0, 0, 0], 'too far: no snap, no guide');
});

test('snap: another item’s edge, with its name in the label; both axes at once', () => {
  const t = L.snapTargets([{ x: 160, y: 300, w: 600, h: 120, label: '“Bring your shares”' }]);
  const r = L.snapMove({ x: 1000, y: 296, w: 500, h: 300 }, t, 8);
  assert.equal(r.dy, 4);
  assert.ok(r.guides.some((g) => g.axis === 'y' && g.at === 300 && g.label === 'Lines up with “Bring your shares”'));
  assert.equal(r.guides.find((g) => g.axis === 'y').from, 160, 'the guide runs from the other item to this one');
  const both = L.snapMove({ x: -3, y: 1078 - 100, w: 200, h: 100 }, t, 8);
  assert.deepEqual([both.dx, both.dy], [3, 2]);
});

test('snap: a resize snaps only the dragged side', () => {
  const t = L.snapTargets([]);
  const r = L.snapResize({ x: 100, y: 100, w: 857, h: 200 }, 'e', t, 8);
  assert.deepEqual(r.box, { x: 100, y: 100, w: 860, h: 200 });
  assert.equal(r.guides[0].label, 'Middle of the slide');
  const kept = L.snapResize({ x: 100, y: 100, w: 857, h: 200 }, 'se', t, 8, { keep: true, ratio: 857 / 200 });
  assert.equal(kept.box.w, 860);
  assert.equal(Math.round(kept.box.h * 857), Math.round(860 * 200), 'the shape follows');
});

test('line up: one item against the slide, several against the box around them', () => {
  assert.deepEqual(L.lineUp([{ x: 10, y: 20, w: 200, h: 100 }], 'center'), [{ x: 860, y: 20 }]);
  assert.deepEqual(L.lineUp([{ x: 10, y: 20, w: 200, h: 100 }], 'middle'), [{ x: 10, y: 490 }]);
  const two = L.lineUp([{ x: 0, y: 0, w: 100, h: 10 }, { x: 300, y: 50, w: 100, h: 10 }], 'left');
  assert.deepEqual(two.map((p) => p.x), [0, 0]);
});

test('restack, moveEntry, fitInside', () => {
  const items = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
  assert.deepEqual(L.restack(items, ['b'], 'forward').map((i) => i.id).join(''), 'acbd');
  assert.deepEqual(L.restack(items, ['b'], 'back').map((i) => i.id).join(''), 'bacd');
  assert.deepEqual(L.restack(items, ['a', 'b'], 'front').map((i) => i.id).join(''), 'cdab');
  assert.deepEqual(L.restack(items, ['d'], 'forward').map((i) => i.id).join(''), 'abcd', 'already on top');
  assert.deepEqual(L.moveEntry([1, 2, 3, 4], 0, 2), [2, 3, 1, 4]);
  assert.deepEqual(L.fitInside(4000, 3000, 960, 720), { x: 480, y: 180, w: 960, h: 720 });
});

test('copies get fresh ids; asset swaps and drops reach backgrounds and items', () => {
  let n = 0;
  const id = (p) => () => `${p}copy${String(++n).padStart(8, '0')}`;
  const slide = { id: 's1aaaaaaaaaa', background: { asset: 'aold000000001' }, items: [{ id: 'i1aaaaaaaaaa', kind: 'image', asset: 'aold000000001', x: 0, y: 0, w: 10, h: 10 }] };
  const c = L.copySlide(slide, id('s'), id('i'));
  assert.notEqual(c.id, slide.id);
  assert.notEqual(c.items[0].id, slide.items[0].id);
  assert.equal(c.items[0].asset, 'aold000000001', 'pictures are shared, not copied');
  const swapped = L.swapAssets({ slides: [slide] }, { aold000000001: 'anew000000001' });
  assert.equal(swapped.slides[0].background.asset, 'anew000000001');
  assert.equal(swapped.slides[0].items[0].asset, 'anew000000001');
  assert.equal(slide.items[0].asset, 'aold000000001', 'the original is untouched');
  const dropped = L.dropAssets({ slides: [slide] }, ['aold000000001']);
  assert.equal(dropped.slides[0].background.asset, undefined);
  assert.equal(dropped.slides[0].items.length, 0);
});

test('changing the layout keeps the words and the other items', () => {
  const old = { id: 'sold00000000', notes: 'n', items: [
    { id: 'it1', kind: 'text', paragraphs: [{ align: 'left', runs: [{ text: 'Kick' }] }] },
    { id: 'it2', kind: 'text', paragraphs: [{ align: 'left', runs: [{ text: 'Big title', bold: true }] }] },
    { id: 'it3', kind: 'image', asset: 'a1' },
  ], background: { color: '#ffffff' } };
  const fresh = { id: 'snew00000000', background: { color: '#344f3d' }, items: [
    { id: 'n1', kind: 'text', paragraphs: [{ align: 'center', runs: [{ text: 'Kicker' }] }] },
    { id: 'n2', kind: 'shape' },
    { id: 'n3', kind: 'text', paragraphs: [{ align: 'center', runs: [{ text: 'Title' }] }] },
    { id: 'n4', kind: 'text', paragraphs: [{ align: 'center', runs: [{ text: 'Line' }] }] },
  ] };
  const out = L.changeLayout(old, fresh);
  assert.equal(out.id, 'sold00000000');
  assert.equal(out.notes, 'n');
  assert.deepEqual(out.items.map((i) => L.itemWords(i)), ['Kick', '', 'Big title', 'Line', '']);
  assert.equal(out.items[2].paragraphs[0].align, 'center', 'the new layout’s alignment');
  assert.equal(out.items[2].paragraphs[0].runs[0].bold, true, 'the runs keep their bold');
  assert.equal(out.items[4].kind, 'image');
});

test('words: names, counts, sizes, times', () => {
  assert.equal(L.itemName({ kind: 'text', paragraphs: [{ runs: [{ text: 'Bring your shares tonight please' }] }] }), '“Bring your shares…”');
  assert.equal(L.itemName({ kind: 'image' }), 'the picture');
  assert.equal(L.slidesWords(14, 1), '14 slides · 1 hidden');
  assert.equal(L.slidesWords(1), '1 slide');
  assert.equal(L.sizeWords(418 * 1024 * 1024), '418 MB');
  assert.equal(L.sizeWords(1.84 * 1024 * 1024), '1.8 MB');
  assert.equal(L.sizeWords(1024 ** 3), '1 GB');
  assert.equal(L.clockWords(210), '3:30');
  assert.equal(L.parseClock('3:30'), 210);
  assert.equal(L.parseClock('0:12'), 12);
  assert.equal(L.parseClock('1:02:03'), 3723);
  assert.equal(L.parseClock('45'), 45);
  assert.equal(L.parseClock('abc'), null);
  const now = new Date(2026, 10, 29, 20, 0).getTime();
  assert.equal(L.editedWords(new Date(2026, 10, 29, 18, 12).toISOString(), now), 'Edited today, 6:12 pm');
  assert.equal(L.editedWords(new Date(2026, 10, 28, 9, 0).toISOString(), now), 'Edited yesterday');
  assert.equal(L.editedWords(new Date(2026, 10, 25, 9, 0).toISOString(), now), 'Edited Wednesday');
  assert.equal(L.editedWords(new Date(2026, 10, 12, 9, 0).toISOString(), now), 'Edited Nov 12');
  assert.equal(L.editedWords(new Date(2025, 10, 12, 9, 0).toISOString(), now), 'Edited Nov 12, 2025');
  assert.equal(L.editedWords('', now), '');
});

/* ── The editing box read back ── */

test('the box as the renderer draws it reads back as the same paragraphs and runs', () => {
  const body = el('DIV', {},
    el('P', { textAlign: 'center' }, el('SPAN', {}, 'Store opens at '), el('SPAN', { fontWeight: '900' }, '7:15')),
    el('P', { textAlign: 'center' }, el('SPAN', { fontStyle: 'italic', color: 'rgb(185, 164, 142)' }, 'Cubbies first')));
  const { paragraphs } = L.readEditable(body, ITEM);
  assert.deepEqual(paragraphs, [
    { align: 'center', runs: [{ text: 'Store opens at ' }, { text: '7:15', bold: true }] },
    { align: 'center', runs: [{ text: 'Cubbies first', italic: true, color: '#b9a48e' }] },
  ]);
});

test('what a browser leaves behind reads back as plain words and marks only', () => {
  // Typed text straight in a paragraph, <b>/<i>/<u> from a paste, Chrome's copied styles that
  // only repeat the item's own, a placeholder <br>, a zero-width space and a no-break space.
  const body = el('DIV', {},
    el('P', { textAlign: 'left' }, 'Hello ', el('B', {}, 'big'), ' ', el('I', {}, el('U', {}, 'world')), el('SPAN', { color: 'rgb(246, 242, 234)', fontSize: '144px' }, '!')),
    el('P', {}, el('BR', {})),
    el('DIV', {}, '​next line'),
    el('SCRIPT', {}, ''));
  const { paragraphs } = L.readEditable(body, ITEM);
  assert.deepEqual(paragraphs, [
    { align: 'left', runs: [{ text: 'Hello ' }, { text: 'big', bold: true }, { text: ' ' }, { text: 'world', italic: true, underline: true }, { text: '!' }] },
    { align: 'left', runs: [] },
    { align: 'left', runs: [{ text: 'next line' }] },
  ]);
  for (const p of paragraphs) for (const r of p.runs) assert.ok(!/[<>]/.test(r.text) || r.text === '<b>', 'words only');
});

test('a line break inside a paragraph (Shift+Enter) stays a line break; the last one is the placeholder', () => {
  const body = el('DIV', {}, el('P', {}, el('SPAN', {}, 'one'), el('BR', {}), el('SPAN', {}, 'two'), el('BR', {}), el('BR', {})));
  assert.deepEqual(L.readEditable(body, ITEM).paragraphs, [{ align: 'center', runs: [{ text: 'one\ntwo\n' }] }]);
});

test('an emptied box is one empty paragraph; text typed straight in the box is a paragraph', () => {
  assert.deepEqual(L.readEditable(el('DIV', {}), ITEM).paragraphs, [{ align: 'center', runs: [] }]);
  assert.deepEqual(L.readEditable(el('DIV', {}, 'typed'), ITEM).paragraphs, [{ align: 'center', runs: [{ text: 'typed' }] }]);
});

test('text that looks like markup stays words', () => {
  const body = el('DIV', {}, el('P', {}, el('SPAN', {}, '<img src=x onerror=alert(1)>')));
  assert.equal(L.readEditable(body, ITEM).paragraphs[0].runs[0].text, '<img src=x onerror=alert(1)>');
});

test('selection points come back as offsets, paragraph breaks counted once', () => {
  const t1 = txt('Store opens');
  const t2 = txt('​');
  const t3 = txt('at 7:15');
  const p2 = el('P', {}, t2);
  const body = el('DIV', {}, el('P', {}, el('SPAN', {}, t1)), p2, el('P', {}, el('SPAN', {}, t3)));
  const r = L.readEditable(body, ITEM, [{ node: t1, offset: 6 }, { node: t3, offset: 2 }, { node: p2, offset: 0 }, { node: t2, offset: 1 }]);
  assert.deepEqual(r.offsets, [6, 15, 12, 12]);
  assert.equal(L.offsetsText(r.paragraphs), 'Store opens\u2029\u2029at 7:15');
  // And back: offset 15 is inside "at 7:15" two characters in.
  assert.deepEqual(L.locateOffset(body, 15), { node: t3, offset: 2 });
  assert.deepEqual(L.locateOffset(body, 6), { node: t1, offset: 6 });
  assert.deepEqual(L.locateOffset(body, 12), { node: t2, offset: 1 }, 'the empty paragraph (past its zero-width space)');
  assert.deepEqual(L.locateOffset(body, 999), { node: body, offset: 3 });
});

test('bold over part of the words splits runs; again takes it off; a caret means its word', () => {
  const paras = [{ align: 'center', runs: [{ text: 'Store opens at 7:15' }] }];
  const b = L.toggleMark(paras, 15, 19, 'bold');
  assert.deepEqual(b[0].runs, [{ text: 'Store opens at ' }, { text: '7:15', bold: true }]);
  assert.deepEqual(L.toggleMark(b, 15, 19, 'bold')[0].runs, [{ text: 'Store opens at 7:15' }]);
  const word = L.toggleMark(paras, 8, 8, 'italic');
  assert.deepEqual(word[0].runs, [{ text: 'Store ' }, { text: 'opens', italic: true }, { text: ' at 7:15' }]);
  // Part already bold: the whole range becomes bold (set where any lacks it).
  const mixed = L.toggleMark(b, 12, 19, 'bold');
  assert.deepEqual(mixed[0].runs, [{ text: 'Store opens ' }, { text: 'at 7:15', bold: true }]);
});

test('marks across paragraphs; looks (colour) over a range; all at once', () => {
  const paras = [{ align: 'left', runs: [{ text: 'ab' }] }, { align: 'right', runs: [{ text: 'cd' }] }];
  const u = L.toggleMark(paras, 1, 4, 'underline');
  assert.deepEqual(u, [{ align: 'left', runs: [{ text: 'a' }, { text: 'b', underline: true }] }, { align: 'right', runs: [{ text: 'c', underline: true }, { text: 'd' }] }]);
  const c = L.setLook(paras, 0, 2, 'color', '#344f3d');
  assert.deepEqual(c[0].runs, [{ text: 'ab', color: '#344f3d' }]);
  assert.deepEqual(L.setLookAll(c, 'color', undefined)[0].runs, [{ text: 'ab' }]);
  assert.equal(L.hasMark(L.setLookAll(paras, 'bold', true), 0, 5, 'bold'), true);
});

test('colours read from the browser’s forms', () => {
  assert.equal(L.hexColor('rgb(52, 79, 61)'), '#344f3d');
  assert.equal(L.hexColor('#FFF'), '#ffffff');
  assert.equal(L.hexColor('rgba(0, 0, 0, 0)'), '');
  assert.equal(L.hexColor('red'), '');
});

/* ── 12.1 ── */

test('12.1: sizes never read "1024 MB"; the storage bar is in the cap\'s own unit', () => {
  assert.equal(L.sizeWords(1024 ** 3 - 503 * 1024), '1 GB');
  assert.equal(L.sizeWords(1024 * 1024 - 100), '1 MB');
  assert.equal(L.sizeWords(503 * 1024), '503 KB');
  assert.deepEqual(L.storageWords(503 * 1024, 1024 ** 3), { used: '0.5 MB', max: '1 GB', free: '1 GB' });
  assert.deepEqual(L.storageWords(0, 1024 ** 3), { used: '0 MB', max: '1 GB', free: '1 GB' });
  assert.deepEqual(L.storageWords(2000, 1024 ** 3).used, '0.1 MB');
  assert.deepEqual(L.storageWords(418 * 1024 * 1024, 1024 ** 3), { used: '418 MB', max: '1 GB', free: '606 MB' });
  assert.deepEqual(L.storageWords(1024 ** 3, 1024 ** 3), { used: '1 GB', max: '1 GB', free: '0 bytes' });
});

test('12.1: a sound file\'s type, from its type or its name', () => {
  assert.equal(L.audioTypeOf({ type: 'audio/mpeg', name: 'a.mp3' }), 'audio/mpeg');
  assert.equal(L.audioTypeOf({ type: 'audio/x-m4a', name: 'song.m4a' }), 'audio/mp4');
  assert.equal(L.audioTypeOf({ type: 'audio/x-wav', name: 'x' }), 'audio/wav');
  assert.equal(L.audioTypeOf({ type: '', name: 'Welcome Music.OGG' }), 'audio/ogg');
  assert.equal(L.audioTypeOf({ type: '', name: 'tone.wav' }), 'audio/wav');
  assert.equal(L.audioTypeOf({ type: 'audio/flac', name: 'x.flac' }), '');
  assert.equal(L.audioTypeOf({ type: 'image/png', name: 'x.png' }), '');
});

test('12.1: a thumbnail\'s note of its motion and sound; the next build order; a text box only grows', () => {
  const count = (s) => new Set(s.items.filter((i) => i.build).map((i) => i.build.order)).size;
  const slide = (extra, items = []) => ({ id: 's1', background: {}, items, ...extra });
  assert.equal(L.motionWords(slide({}), count), '');
  assert.equal(L.motionWords(slide({ transition: { kind: 'push', ms: 600 } }), count), 'Push');
  assert.equal(L.motionWords(slide({ transition: { kind: 'none', ms: 400 } }), count), 'No transition');
  const built = [{ kind: 'shape', build: { order: 1, effect: 'fade' } }, { kind: 'shape', build: { order: 1, effect: 'rise' } }, { kind: 'text', build: { order: 4, effect: 'appear' } }, { kind: 'audio' }];
  assert.equal(L.motionWords(slide({ transition: { kind: 'fade', ms: 400 } }, built), count), 'Fade · 2 builds · Sound');
  assert.equal(L.motionWords(slide({}, built.slice(2, 3)), count), '1 build');
  assert.equal(L.nextBuildOrder(slide({}, built)), 5);
  assert.equal(L.nextBuildOrder(slide({}, [])), 1);
  assert.equal(L.nextBuildOrder(slide({}, [{ build: { order: 60 } }])), 60);
  assert.equal(L.secondsWords(400), '0.4 s');
  assert.equal(L.secondsWords(1250), '1.25 s');
  assert.equal(L.grownHeight({ h: 200 }, 180), 200, 'never shrinks');
  assert.equal(L.grownHeight({ h: 200 }, 200), 200);
  assert.equal(L.grownHeight({ h: 200 }, 200.3), 201, 'rounded up: never a hair short');
  assert.equal(L.grownHeight({ h: 200 }, 333.2), 334);
  assert.equal(L.pastTheSlide({ y: 900, h: 180 }), false);
  assert.equal(L.pastTheSlide({ y: 900, h: 181 }), true);
});

test('api.call: keepalive goes to fetch only when asked (the last try as the window closes)', async () => {
  const seen = [];
  const api = createSlidesApi({ base: '/api', headers: () => ({ Authorization: 'Bearer x' }), fetchFn: async (url, init) => { seen.push(init); return new Response('{}', { status: 200 }); } });
  await api.call('/v1/cast/desk/slides/d1', { method: 'PUT', body: { baseRev: 1 }, keepalive: true });
  await api.call('/v1/cast/desk/slides/d1', { method: 'PUT', body: { baseRev: 1 } });
  assert.equal(seen[0].keepalive, true);
  assert.equal('keepalive' in seen[1], false);
  assert.equal(seen[0].body, '{"baseRev":1}');
});

test('shorter words from the writing helper keep the first paragraph\'s alignment and the first run\'s look', () => {
  const out = L.shortenedParagraphs([
    { align: 'center', runs: [{ text: 'A long ', bold: true, color: '#fff' }, { text: 'title here' }] },
    { align: 'left', runs: [{ text: 'and more' }] },
  ], 'Short title');
  assert.deepEqual(out, [{ align: 'center', runs: [{ text: 'Short title', bold: true, color: '#fff' }] }]);
  assert.deepEqual(L.shortenedParagraphs([], 'Hi'), [{ runs: [{ text: 'Hi' }] }]);
});

test('the slides api asks the writing helper on the desk\'s own sign-in', async () => {
  const seen = [];
  const api = createSlidesApi({ base: 'https://x.example/api', headers: () => ({ Authorization: 'Bearer s' }), fetchFn: async (url, init) => { seen.push([url, init.method, JSON.parse(init.body), init.headers.Authorization]); return new Response(JSON.stringify({ suggestions: ['Short'] }), { status: 200 }); } });
  const r = await api.suggest({ kind: 'cast-words', text: 'A long line', max: 10 });
  assert.equal(r.ok, true);
  assert.deepEqual(seen, [['https://x.example/api/v1/helper/suggest', 'POST', { kind: 'cast-words', text: 'A long line', max: 10 }, 'Bearer s']]);
});
