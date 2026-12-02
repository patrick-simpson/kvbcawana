// Crossway's ESV guidelines (https://api.esv.org/#copyright; owner 2026-11-29: "Keep in mind
// that we need to follow these guidelines"). Each rule we rely on, pinned in one place.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from '../../shared/classroomRemote.js';
import { createLookup } from '../cast/bible/lookup.js';
import { passagePages } from '../cast/bible/reference.js';

const ROOT = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const read = (...p) => readFileSync(path.join(ROOT, ...p), 'utf8');
const BIBLE = path.join(ROOT, 'site', 'cast', 'bible');
const esvAnswer = async (q) => ({ ok: true, status: 200, body: { passages: q.split('; ').map((p) => { const [a, b] = p.split(':').pop().split('-').map(Number); const v = []; for (let n = a; n <= (b || a); n += 1) v.push({ n, t: `words ${n}` }); return { verses: v }; }) } });
const lookup = () => createLookup({ base: new URL(`file://${BIBLE}/`), fetchFn: async (u) => ({ ok: true, json: async () => JSON.parse(readFileSync(new URL(u), 'utf8')) }), esv: esvAnswer });

test('a "copyright" page carries Crossway\'s notice word for word, its limit line and www.esv.org, on both sites', () => {
  const page = read('site', 'copyright', 'index.html');
  assert.ok(page.includes(R.ESV_NOTICE), 'the notice');
  assert.ok(page.includes(R.ESV_NOTICE_LIMIT), 'the 500-verse line');
  assert.match(page, /<a href="https:\/\/www\.esv\.org"/);
  const build = read('site', 'build.mjs');
  assert.match(build, /cpSync\(path\.join\(ROOT, 'site', 'copyright', 'index\.html'\), path\.join\(OUT, 'copyright', 'index\.html'\)\);/);
  assert.match(build, /cpSync\(path\.join\(ROOT, 'site', 'copyright', 'index\.html'\), path\.join\(out, 'copyright', 'index\.html'\)\);/);
});

test('every page that shows the ESV text: the notice, the limit line, a link to www.esv.org and to /copyright/', () => {
  for (const p of [['site', 'cast', 'index.html'], ['site', 'cast', 'desk', 'index.html'], ['classroom', 'public', 'remote', 'index.html'], ['journey', 'public', 'remote', 'index.html']]) {
    const src = read(...p);
    assert.ok(src.includes(R.ESV_NOTICE), `${p.join('/')}: notice`);
    assert.ok(src.includes(R.ESV_NOTICE_LIMIT), `${p.join('/')}: limit line`);
    assert.match(src, /<a href="https:\/\/www\.esv\.org" target="_blank" rel="noopener">esv\.org<\/a> · <a href="(?:\.\.\/\.\.)?\/copyright\/"/, p.join('/'));
  }
  // The TVs (no link can be clicked there) name esv.org beside the page count whenever ESV text is up.
  for (const p of [['site', 'cast', 'screen', 'screen.js'], ['classroom', 'public', 'src', 'stage.js'], ['journey', 'src', 'schedule', '33-scripture.js']]) {
    assert.match(read(...p), /version === 'ESV' \? 'esv\.org' : ''/, p.join('/'));
  }
});

test('"ESV" with each quotation: the label every surface shows', () => {
  assert.equal(R.sanitizeItem({ id: 'besv000001', kind: 'scripture', ref: 'John 3:16', version: 'ESV', pages: ['[16] words'] }).label, 'John 3:16 (ESV)');
});

test('never more than half of any book at a time, on the page and in the Worker', async () => {
  const L = lookup();
  assert.match((await L.look('Jude 1-20', 'ESV')).error, /at most half of Jude at a time \(12 verses\)/);
  assert.equal((await L.look('Jude 1-12', 'ESV')).ok, true);
  assert.equal((await L.look('Jude 1-20', 'KJV')).ok, true, 'the KJV has no such limit');
  assert.match(read('worker', 'src', 'scripture.js'), /const \{ over, total \} = checkAsk\(query\);/);
});

test('verses left out between shown ones get an ellipsis; words are never changed', async () => {
  const pages = (await lookup().look('John 3:16, 18', 'ESV')).pages;
  assert.deepEqual(pages, ['[16] words 16 … [18] words 18']);
  // Running on into the next chapter leaves nothing out: no ellipsis.
  const run = passagePages([{ book: { name: 'John' }, chapter: 3, from: 36, verses: ['a'], chapterEnd: true }, { book: { name: 'John' }, chapter: 4, from: 1, verses: ['b'] }]);
  assert.deepEqual(run, ['[36] a [4:1] b']);
});

test('ESV verses kept stay under 500: saved Sparks buttons and the Cast line-up each at most 120, slideshows 50, the Worker\'s cache 100', () => {
  assert.equal(R.ESV_SAVED_VERSES_MAX, 120);
  const esv = (id, n) => ({ id, kind: 'scripture', ref: 'Psalm 119', version: 'ESV', pages: [Array.from({ length: n }, (_, i) => `[${i + 1}] w`).join(' ')] });
  assert.equal(R.esvVerses(esv('besv000001', 40)), 40);
  assert.equal(R.esvVerses({ ...esv('bkjv000001', 40), version: 'KJV' }), 0);
  const kept = R.sanitizeButtons({ videos: [], items: [esv('besv000001', 40), esv('besv000002', 40), esv('besv000003', 40), esv('besv000004', 40)] }).items;
  assert.equal(kept.length, 3, 'the fourth ESV button would pass 120');
  assert.equal(R.cleanLineupEntries([1, 2, 3, 4].map((n) => ({ id: `bentry0000${n}`, item: esv(`bentry0000${n}`, 40) }))).problem, 'esv');
  assert.equal(R.cleanLineupEntries([1, 2, 3].map((n) => ({ id: `bentry0000${n}`, item: esv(`bentry0000${n}`, 40) }))).problem, '');
  assert.match(read('worker', 'src', 'scripture.js'), /export const ESV_CACHE_VERSES = 100;/);
  assert.equal(R.ESV_SLIDES_VERSES_MAX, 50);
  // Saved slideshows (50) and two TVs at 40 each on top: 120 + 120 + 50 + 100 + 80 = 470.
  assert.ok(120 + 120 + R.ESV_SLIDES_VERSES_MAX + 100 + 2 * 40 < 500);
});
