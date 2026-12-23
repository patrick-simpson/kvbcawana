// Cast's plan (KVBC Awana 12, owner 2026-11-29: the line-up becomes the evening's plan, "a plan
// with sections", every slide its own item; "clean and intuitive and not buggy"). The pure
// helpers (site/cast/logic.js), the pages' wiring by source, and the desk and the phone drawn
// in a real browser (Playwright's Chromium, the lobby computer's engine) against a stand-in
// Worker: skipped where Playwright or its browser is missing.
//
// CAST_PLAN_SHOTS=<dir> saves the review screenshots (the desk at 1920 x 1080, the phone at
// 390 x 844), to set beside the approved mock-up (cast-mockups/v12/shots/6-plan.png).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from './browser.mjs';
import * as R from '../../shared/classroomRemote.js';
import {
  deckSection, deleteSectionWords, entrySeconds, minutesWords, planAdd, planAddSection, planDeleteSection, planEntryWords, planFold,
  planMove, planMoveSection, planMoveTo, planPresentDeck, planRemove, planRename, planSplit, planView, slideTitle, resultPress,
  planReadIsOlder,
} from '../cast/logic.js';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(SITE, '..');
const CAST = path.join(SITE, 'cast');
const read = (...p) => readFileSync(path.join(SITE, ...p), 'utf8');
const SAMPLE = JSON.parse(read('cast', 'slides', 'sample-deck.json'));

/* ── The fixture: a club night's plan of three sections (the mock-up's) ── */

const slide = (id, s, title) => ({ id, item: { id, kind: 'slide', deck: SAMPLE.id, slide: s, title } });
const PLAN = R.sanitizePlan({
  rev: 4,
  sections: [
    { id: 'bsecwelcome', title: 'Welcome', entries: [
      slide('bentry00001', 'swelcome0000001', 'Welcome'),
      { id: 'bentry00002', item: { id: 'bentry00002', kind: 'video', youtube: 'dQw4w9WgXcQ', title: 'Awana theme song', length: 221 } },
      slide('bentry00003', 'stonight0000001', 'Let us pray'),
    ] },
    { id: 'bsecstore01', title: 'Store Night', entries: [
      slide('bentry00004', 'sshares0000001', 'Bring your shares'),
      { id: 'bentry00005', item: { id: 'bentry00005', kind: 'scripture', ref: 'Psalm 119:105', version: 'KJV', pages: ['[105] Thy word is a lamp unto my feet, and a light unto my path.'] } },
      slide('bentry00006', 'stonight0000001', 'Store opens at 7:15'),
      slide('bentry00007', 'sgametime00001', 'Shop with kindness'),
      { id: 'bentry00008', item: { id: 'bentry00008', kind: 'clip', file: 'fthankyouhelpers1', type: 'video/mp4', title: 'Thank you, helpers' } },
      { id: 'bentry00009', item: { id: 'bentry00009', kind: 'timer', seconds: 300, title: 'Game time in' } },
    ] },
    { id: 'bsecgame001', title: 'Game time', folded: true, entries: [
      { id: 'bentry00010', item: { id: 'bentry00010', kind: 'text', text: 'Find your team colour' } },
      { id: 'bentry00011', item: { id: 'bentry00011', kind: 'pdf', file: 'fgamerules000001', type: 'application/pdf', title: 'Game rules', to: 5 } },
      { id: 'bentry00012', item: { id: 'bentry00012', kind: 'timer', seconds: 600, title: 'Round two' } },
      { id: 'bentry00013', item: { id: 'bentry00013', kind: 'clock' } },
    ] },
  ],
  on: 'bentry00006',
  button: 'bstagebtn01',
});
const STAGE = R.sanitizeStage({ rev: 9, show: { button: { ...PLAN.sections[1].entries[2].item, id: 'bstagebtn01' }, at: 1, page: 1 } });

/* ── The pure helpers ── */

test('the plan as the pages draw it: sections, numbers across them, on the TV, up next, done, and Next', () => {
  const v = planView(PLAN, STAGE);
  assert.deepEqual(v.sections.map((s) => [s.title, s.countWords, s.minutes, s.folded]), [['Welcome', '3 items', '4 min', false], ['Store Night', '6 items', '5 min', false], ['Game time', '4 items', '10 min', true]]);
  const rows = v.sections.flatMap((s) => s.rows);
  assert.deepEqual(rows.map((r) => r.n), Array.from({ length: 13 }, (_, i) => i + 1));
  assert.deepEqual(rows.slice(0, 7).map((r) => r.state), ['done', 'done', 'done', 'done', 'done', 'on', 'next']);
  assert.equal(rows[7].state, '');
  assert.equal(v.next.title, 'Shop with kindness');
  assert.equal(v.nextWords, 'Shop with kindness');
  assert.equal(v.nextSub, 'Next in the plan · 7 of 13 · Store Night');
  // Not up any more: shown last, not on the TV.
  assert.equal(planView(PLAN, { show: null }).sections[1].rows[2].state, 'last');
  // A folded section that holds what is next says so in its header.
  const late = planView({ ...PLAN, on: 'bentry00009', button: null }, { show: null });
  assert.equal(late.sections[2].holds, 'next');
  assert.equal(late.next.title, 'Find your team colour', 'Next goes into a folded section');
  const end = planView({ ...PLAN, on: 'bentry00013', button: null }, { show: null });
  assert.equal(end.nextWords, 'End of the plan');
  assert.equal(planView(R.sanitizePlan(null), { show: null }).nextWords, 'The plan is empty');
});

test('12.1: a slide on the TV with builds still to show: Next reveals its next part first, and says so', () => {
  const built = (build) => R.sanitizeStage({ rev: 9, show: { button: { ...PLAN.sections[1].entries[2].item, id: 'bstagebtn01' }, at: 1, page: 1, builds: 2, build } });
  const v = planView(PLAN, built(1));
  assert.deepEqual(v.step, { n: 2, of: 2 });
  assert.equal(v.nextWords, 'The next part of this slide');
  assert.equal(v.nextSub, 'Build 2 of 2 · then Shop with kindness');
  assert.equal(v.nextTitle, 'Next: build 2 of 2 on this slide');
  // Every part shown: Next is the plan's next entry again.
  const all = planView(PLAN, built(2));
  assert.equal(all.step, null);
  assert.equal(all.nextWords, 'Shop with kindness');
  // At the plan's end, the last slide's builds still step.
  const end = planView({ ...PLAN, on: 'bentry00013', button: null }, built(0));
  assert.deepEqual([end.step, end.nextSub], [{ n: 1, of: 2 }, 'Build 1 of 2']);
});

test('each row says what it is: a slide, YouTube with its length, a verse, a countdown', () => {
  const words = PLAN.sections.flatMap((s) => s.entries).map((e) => planEntryWords(e.item));
  assert.deepEqual(words.slice(0, 2), [{ kind: 'Slide', title: 'Welcome' }, { kind: 'YouTube · 3:41', title: 'Awana theme song' }]);
  assert.deepEqual(words[4], { kind: 'Scripture · KJV', title: 'Psalm 119:105' });
  assert.deepEqual(words[8], { kind: 'Countdown · 5:00', title: 'Game time in' });
  assert.deepEqual(words[10], { kind: 'Slides', title: 'Game rules · slides 1-5' });
  assert.equal(entrySeconds({ kind: 'video', length: 221, start: 21 }), 200);
  assert.equal(minutesWords(0), '');
  assert.equal(minutesWords(40), 'under a minute');
  // A search result's length comes along into the plan.
  assert.equal(resultPress({ youtube: 'dQw4w9WgXcQ', title: 'Song', seconds: 221 }, R).press.data.item.length, 221);
});

test('moving: up and down cross a section\'s edge; a drop lands where it is put; sections move', () => {
  const ids = (sections) => sections.map((s) => s.entries.map((e) => e.id));
  const s = PLAN.sections;
  // Up from the top of Store Night: the end of Welcome.
  assert.deepEqual(ids(planMove(s, 'bentry00004', -1)).slice(0, 2), [['bentry00001', 'bentry00002', 'bentry00003', 'bentry00004'], ['bentry00005', 'bentry00006', 'bentry00007', 'bentry00008', 'bentry00009']]);
  // Down from the bottom of Welcome: the start of Store Night.
  assert.deepEqual(ids(planMove(s, 'bentry00003', 1))[1].slice(0, 2), ['bentry00003', 'bentry00004']);
  assert.equal(planMove(s, 'bentry00001', -1), s, 'the first stays');
  assert.equal(planMove(s, 'bentry00013', 1), s, 'the last stays');
  // A drag: into another section at an index (counted without the one moving).
  assert.deepEqual(ids(planMoveTo(s, 'bentry00009', 'bsecwelcome', 1))[0], ['bentry00001', 'bentry00009', 'bentry00002', 'bentry00003']);
  assert.deepEqual(ids(planMoveTo(s, 'bentry00004', 'bsecstore01', 99))[1].slice(-1), ['bentry00004']);
  assert.deepEqual(planMoveSection(s, 'bsecgame001', 0).map((x) => x.id), ['bsecgame001', 'bsecwelcome', 'bsecstore01']);
  // Nothing given is changed.
  assert.deepEqual(ids(s)[0], ['bentry00001', 'bentry00002', 'bentry00003']);
});

test('sections: fold, rename, add below, delete (its things move to the section before it), remove an entry', () => {
  const s = PLAN.sections;
  assert.equal(planFold(s, 'bsecgame001', false)[2].folded, undefined);
  assert.equal(planFold(s, 'bsecwelcome', true)[0].folded, true);
  assert.equal(planRename(s, 'bsecwelcome', '  Opening  ', R).sections[0].title, 'Opening');
  assert.equal(planRename(s, 'bsecwelcome', '   ', R).ok, false);
  const added = planAddSection(s, 'bsecwelcome', 'Handbook', R, 'bsechandbk1');
  assert.deepEqual(added.sections.map((x) => x.title), ['Welcome', 'Handbook', 'Store Night', 'Game time']);
  const gone = planDeleteSection(s, 'bsecstore01');
  assert.equal(gone.ok, true);
  assert.deepEqual(gone.sections.map((x) => [x.title, x.entries.length]), [['Welcome', 9], ['Game time', 4]]);
  assert.deepEqual(planDeleteSection(s, 'bsecwelcome').sections[0].entries.slice(0, 3).map((e) => e.id), ['bentry00001', 'bentry00002', 'bentry00003'], 'the first section\'s go to the next one');
  assert.equal(planDeleteSection([s[0]], 'bsecwelcome').ok, false, 'one section stays');
  assert.equal(deleteSectionWords(s, 'bsecstore01'), 'Delete the section "Store Night"? Its 6 items move to "Welcome".');
  assert.equal(planRemove(s, 'bentry00005')[1].entries.length, 5);
  // Every new plan is one the shared rules take.
  for (const out of [added.sections, gone.sections, planMove(s, 'bentry00004', -1)]) assert.equal(R.cleanPlanSections(out).problem, '');
});

test('Add to the plan goes into the last section, or the one picked; the limits are said in words', () => {
  const e = { id: 'bnewentry01', item: { id: 'bnewentry01', kind: 'text', title: 'Hi', text: 'Hi', look: 'page' } };
  assert.deepEqual(planAdd(PLAN.sections, e, R).sections[2].entries.slice(-1)[0].id, 'bnewentry01');
  assert.deepEqual(planAdd(PLAN.sections, e, R, 'bsecwelcome').sections[0].entries.slice(-1)[0].id, 'bnewentry01');
  assert.match(planAdd(PLAN.sections, PLAN.sections[0].entries[0], R).error, /more than the plan can hold/);
  const full = [{ id: 'bsecfull001', title: 'Full', entries: Array.from({ length: R.CAST_PLAN_ENTRIES_MAX }, (_, i) => ({ id: `bfull${String(i).padStart(5, '0')}`, item: { id: `bfull${String(i).padStart(5, '0')}`, kind: 'clock', title: '' } })) }];
  assert.match(planAdd(full, e, R).error, /300 things in 30 sections at most/);
});

test('slides split in their own section, as the line-up did', () => {
  const out = planSplit(PLAN.sections, 'bentry00011', 3, R);
  assert.equal(out.ok, true);
  const game = out.sections[2].entries;
  assert.deepEqual(game.slice(1, 3).map((x) => [x.item.from, x.item.to]), [[undefined, 3], [4, 5]]);
  assert.equal(planSplit(PLAN.sections, 'bentry00010', 3, R).ok, false);
});

test('present a deck: a section of its visible slides at the end, or in place of the one that holds it', () => {
  const deck = { ...SAMPLE, slides: SAMPLE.slides.map((s, i) => (i === 2 ? { ...s, hidden: true } : s)) };
  let n = 0;
  const newId = () => `bnewid${String(n += 1).padStart(5, '0')}`;
  const out = planPresentDeck(PLAN.sections, deck, R, { newId });
  assert.equal(out.ok, true);
  const sec = out.sections[3];
  assert.equal(sec.title, 'Store Night');
  assert.deepEqual(sec.entries.map((e) => e.item.slide), SAMPLE.slides.filter((_, i) => i !== 2).map((s) => s.id));
  assert.equal(out.first, sec.entries[0].id);
  assert.equal(sec.entries[0].item.title, 'Welcome, families!'); // its heading, not the 'Store Night' kicker above it
  assert.equal(deckSection(out.sections, SAMPLE.id).id, sec.id);
  // Again, replacing: the same place, the slides as they are now.
  const again = planPresentDeck(out.sections, SAMPLE, R, { replace: true, newId });
  assert.equal(again.sections.length, 4);
  assert.equal(again.sections[3].entries.length, SAMPLE.slides.length);
  assert.equal(again.replaced, true);
  // An empty plan's one section is used, not left empty above.
  const fresh = planPresentDeck(R.sanitizePlan(null).sections, SAMPLE, R, { newId });
  assert.deepEqual(fresh.sections.map((x) => [x.id, x.title]), [[R.PLAN_FIRST_SECTION, 'Store Night']]);
  assert.equal(planPresentDeck(PLAN.sections, { ...SAMPLE, slides: SAMPLE.slides.map((s) => ({ ...s, hidden: true })) }, R).ok, false);
  assert.equal(slideTitle({ items: [] }, 'Store Night', 4), 'Store Night · slide 4');
  // A Title slide is called by its heading, not the small kicker above it (the e2e click-through
  // showed a plan of "Kicker", "Kicker"); the first of two the same size wins.
  const t = (size, text) => ({ kind: 'text', size, paragraphs: [{ runs: [{ text: '' }] }, { runs: [{ text }] }] });
  assert.equal(slideTitle({ items: [t(44, 'Store night'), t(150, 'Welcome,   families!'), t(56, 'We are glad')] }, 'D', 1), 'Welcome, families!');
  assert.equal(slideTitle({ items: [t(60, 'First'), t(60, 'Second')] }, 'D', 1), 'First');
  assert.equal(slideTitle({ items: [t(40, 'Small'), { kind: 'text', size: 40, paragraphs: [{ runs: [{ text: 'Big run', size: 90 }] }] }] }, 'D', 1), 'Big run');
  // A slide with no words is called by what it shows (not "D · slide 4" for a verse).
  assert.equal(slideTitle({ items: [{ kind: 'scripture', label: 'John 3:16 (KJV)' }] }, 'D', 4), 'John 3:16 (KJV)');
  assert.equal(slideTitle({ items: [{ kind: 'countdown', seconds: 300, title: 'Starting in' }] }, 'D', 5), 'Starting in 5:00');
  assert.equal(slideTitle({ items: [{ kind: 'countdown', seconds: 90 }] }, 'D', 5), 'Countdown 1:30');
  assert.equal(slideTitle({ items: [{ kind: 'video', asset: 'a1234567890' }] }, 'Store Night', 3), 'Store Night · video');
  assert.equal(slideTitle({ items: [{ kind: 'clock' }] }, 'Store Night', 6), 'Store Night · the clock');
});

test('today\'s line-up reads as one section titled Plan, Next in order', () => {
  const lu = { rev: 2, entries: [PLAN.sections[0].entries[1], PLAN.sections[1].entries[4]], on: 'bentry00002', button: null };
  const v = planView(R.planFromLineup(lu), { show: null });
  assert.deepEqual(v.sections.map((s) => [s.title, s.count]), [['Plan', 2]]);
  assert.equal(v.next.id, 'bentry00008');
});

/* ── The pages, by source ── */

const controls = read('cast', 'controls.js');
const planJs = read('cast', 'plan.js');
const deskJs = read('cast', 'desk', 'desk.js');
const phone = read('cast', 'index.html');
const desk = read('cast', 'desk', 'index.html');

test('both pages: the plan and Next; the desk adds to it from every source but a shared screen; never "line-up"', () => {
  for (const src of [phone, desk]) {
    for (const id of ['plan-list', 'plan-empty', 'plan-count', 'plan-note', 'plan-next', 'plan-next-box', 'plan-next-words', 'plan-next-sub', 'pic-input-plan', 'clip-input-plan', 'pdf-input-plan', 'pdf-copy-plan']) assert.match(src, new RegExp(`id="${id}"`), id);
    for (const id of ['pic-input-plan', 'clip-input-plan', 'pdf-input-plan']) assert.match(src, new RegExp(`id="${id}" data-dest="plan"`));
    assert.doesNotMatch(src.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, ''), /line-up|lineup/i, 'the words are "the plan" now');
  }
  // The desk: every form's own "Add to the plan" (Add's one button presses it).
  assert.deepEqual([...desk.matchAll(/data-plan="([a-z]+)"/g)].map((m) => m[1]).sort(), ['clock', 'fb', 'scripture', 'text', 'timer', 'video']);
  // The visitor's phone (owner 2026-12-01: showing and stepping only, "an advanced option ... it
  // shouldn't be super front and center"): Add to the plan, the plan's pickers and Edit are there
  // for Advanced controls only (.adv-only, hidden until then).
  const advOnly = [...phone.matchAll(/<button class="([^"]*)" type="button" data-plan="([a-z]+)"/g)];
  assert.deepEqual(advOnly.map((m) => m[2]).sort(), ['clock', 'fb', 'scripture', 'text', 'timer', 'video']);
  assert.ok(advOnly.every((m) => m[1].split(' ').includes('adv-only')), 'every Add to the plan is Advanced only');
  for (const id of ['pic-input-plan', 'clip-input-plan', 'pdf-input-plan']) assert.match(phone, new RegExp(`<label class="file-pick file-pick--plan adv-only">[^<]*<input type="file" id="${id}"`));
  assert.match(phone, /<button class="quiet get-plan adv-only" type="button" id="pdf-copy-plan" data-dest="plan">/);
  assert.match(phone, /<button class="link adv-only" type="button" id="plan-edit" aria-pressed="false">Edit<\/button>/);
  assert.match(phone, /#present:not\(\[data-advanced="true"\]\) \.adv-only \{ display: none !important; \}/);
  for (const js of [controls, planJs, deskJs]) assert.doesNotMatch(js.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''), /line-up|lineup-|\/lineup/i);
  // The desk's card has Edit, Add a section and the list's menu (shown in Edit); the phone none of them.
  assert.match(desk, /id="plan-add-section"/);
  assert.match(desk, /id="plan-more"/);
  assert.match(desk, /id="plan-edit"/);
  assert.doesNotMatch(phone, /id="plan-add-section"|id="plan-more"/);
  // Edit is the one way into the list's tools; a row is one button (Show now) until then.
  assert.match(planJs, /if \(\$\('plan-edit'\)\) \$\('plan-edit'\)\.addEventListener\('click', \(\) => \{ touch\(\); setEditing\(\); \}\);/);
  assert.match(planJs, /go\.dataset\.act = 'show';/);
  // The desk's Add goes on the end, never asking which section.
  assert.match(planJs, /if \(sections\.length <= 1 \|\| conn\.addToEnd\) return Promise\.resolve\(sections\.length \? sections\[sections\.length - 1\]\.id : null\);/);
  assert.match(read('build.mjs'), /'controls\.js', 'plan\.js', 'logic\.js'/);
});

test('the plan rides the state read; an edit is the whole plan with its rev, made again once on a 409', () => {
  // A Worker from before 12.0 (a deploy's moment) still has its line-up drawn, as one section.
  assert.ok(controls.includes('plan: planUi.fromRead(r.body.plan !== undefined ? r.body.plan : R.planFromLineup(r.body.lineup), state && state.plan)'));
  assert.match(planJs, /request\('\/v1\/cast\/plan', \{ method: 'PUT', body: \{ baseRev: current\.rev, sections: out\.sections \} \}\)/);
  assert.match(planJs, /request\('\/v1\/cast\/plan\/show', \{ method: 'POST', body \}\)/);
  assert.match(planJs, /\$\('plan-next'\)\.addEventListener\('click', \(\) => show\(\{ next: true \}/);
  assert.match(planJs, /if \(r\.status === 409 && r\.body && r\.body\.plan\) \{ current = R\.sanitizePlan\(r\.body\.plan\);/);
  // An edit shows at once, and the 2 s read never draws an older plan over one on its way.
  assert.match(planJs, /return busy && before \? before : R\.sanitizePlan\(answer\);/);
  assert.ok(!/setInterval|setTimeout\(poll/.test(planJs), 'no timer of its own');
  assert.ok(!/innerHTML|insertAdjacentHTML/.test(planJs), 'DOM only');
  // A file chosen for the plan is added, never put up; the section is asked first.
  assert.match(controls, /if \(forPlan\) \{\n\s+setText\(note, ''\);\n\s+await addToPlan\(/);
  assert.match(controls, /const section = forPlan \? await planUi\.chooseSection\(/);
});

test('a late read never draws an older plan over an edit: an answer with an older rev keeps what is drawn', () => {
  const drawn = R.sanitizePlan({ rev: 5, sections: [{ id: 'bplansection1', title: 'Plan', entries: [] }] });
  assert.equal(planReadIsOlder({ rev: 4, sections: [] }, drawn), true, 'sent before the edit, answered after it');
  assert.equal(planReadIsOlder({ rev: 5, sections: [] }, drawn), false, 'the same rev: the Worker\'s');
  assert.equal(planReadIsOlder({ rev: 6, sections: [] }, drawn), false, 'newer: the Worker\'s');
  assert.equal(planReadIsOlder(null, drawn), false);
  assert.equal(planReadIsOlder({ rev: 4 }, null), false, 'nothing drawn yet');
  assert.equal(planReadIsOlder({ sections: [] }, drawn), false, 'no rev: the Worker\'s');
  assert.match(planJs, /if \(planReadIsOlder\(answer, before\)\) return before;/);
});

test('the desk: N, the command bar and → at a deck\'s end walk the plan; a slide\'s → and ← step it; castDesk.presentDeck for the editor', () => {
  assert.match(deskJs, /done = hit\(\$\('plan-next'\)\);/);
  assert.match(deskJs, /if \(dir > 0 && btn\.disabled && !btn\.closest\('\[hidden\]'\)\) return hit\(\$\('plan-next'\)\);/);
  assert.match(deskJs, /const src = \$\('plan-next'\);/);
  // The big Next and Back: a slide or a page of what is up first, then the plan's own.
  assert.match(deskJs, /\$\('cmd-next'\)\.addEventListener\('click', \(\) => \{ step\(1\); \}\);/);
  assert.match(deskJs, /\$\('cmd-back'\)\.addEventListener\('click', \(\) => \{ step\(-1\); \}\);/);
  assert.match(deskJs, /const PLAN_STEPPED = \['slide', 'image', 'text', 'timer', 'clock'\];/);
  assert.match(deskJs, /ui\.showPlan\(\{ prev: true \}/);
  assert.match(deskJs, /window\.castDesk = Object\.freeze\(\{/);
  assert.match(deskJs, /deskFetch\(`\/v1\/cast\/desk\/slides\/\$\{encodeURIComponent\(id\)\}`\)/);
  assert.match(deskJs, /renderSlide\(slide, \{ mode: 'thumb', assetUrl \}\)/);
  assert.match(deskJs, /planRich: true,/);
  assert.match(desk, /<link rel="stylesheet" href="\.\.\/slides\/slides\.css">/);
  assert.match(read('..', 'docs', 'CAST-SLIDES-FORMAT.md'), /window\.castDesk\.presentDeck\(deck\)/);
});

/* ── In the browser: the desk and the phone against a stand-in Worker ── */


const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ttf': 'font/ttf', '.svg': 'image/svg+xml' };
function serve() {
  const server = createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = rel.startsWith('/shared/') ? path.join(ROOT, rel) : path.join(CAST, rel.endsWith('/') ? `${rel}index.html` : rel);
    if (!file.startsWith(ROOT) || rel.includes('..')) { res.writeHead(403).end(); return; }
    try {
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(readFileSync(file));
    } catch { res.writeHead(404).end(); }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/**
 * A stand-in Worker for the plan's routes: the state (desk and presenter), PUT plan (rev
 * checked, cleaned by the shared rules), plan/show (next, prev, id), and the slides deck and
 * its pictures. `edits` records every PUT.
 */
function standIn(tvShot) {
  const w = { plan: structuredClone(PLAN), stage: structuredClone(STAGE), edits: [], shows: [], assetGets: [], failOnce: new Set() };
  const logo = readFileSync(path.join(CAST, 'church', 'kvbc-logo-white.png'));
  const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  w.handle = async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '').replace('/v1/cast/desk/', '/v1/cast/');
    const m = req.method();
    if (m === 'GET' && p === '/v1/cast/state') {
      return json(route, 200, { buttons: { videos: [], items: [] }, rev: 1, stage: w.stage, now: null, screenOnline: true, serverNow: Date.now(), code: '482913', presenter: true, house: { line: '' }, plan: w.plan, lineup: R.lineupFromPlan(w.plan) });
    }
    if (m === 'PUT' && p === '/v1/cast/plan') {
      const body = req.postDataJSON();
      const { sections, problem } = R.cleanPlanSections(body.sections);
      if (problem) return json(route, 400, { ok: false, error: 'That plan could not be read.', reason: problem });
      if (body.baseRev !== w.plan.rev) return json(route, 409, { ok: false, error: 'stale', reason: 'stale', plan: w.plan });
      w.plan = R.sanitizePlan({ ...w.plan, rev: w.plan.rev + 1, sections });
      w.edits.push(w.plan);
      return json(route, 200, { ok: true, plan: w.plan });
    }
    if (m === 'POST' && p === '/v1/cast/plan/show') {
      const body = req.postDataJSON();
      w.shows.push(body);
      const all = R.planEntries(w.plan);
      const at = all.findIndex((e) => e.id === w.plan.on);
      const i = body.next ? at + 1 : body.prev ? at - 1 : all.findIndex((e) => e.id === body.id);
      if (i < 0 || i >= all.length) return json(route, 409, { ok: false, error: 'That was the last thing in the plan.', reason: 'end' });
      const button = `bshown${String(w.shows.length).padStart(5, '0')}`;
      w.stage = R.sanitizeStage({ rev: w.stage.rev + 1, show: { button: { ...all[i].item, id: button }, at: Date.now(), page: 1 } });
      w.plan = R.sanitizePlan({ ...w.plan, on: all[i].id, button });
      return json(route, 200, { ok: true, button, rev: w.stage.rev, screenOnline: true, plan: w.plan });
    }
    const deck = /^\/v1\/cast\/slides\/(d[a-z0-9]+)$/.exec(p);
    if (m === 'GET' && deck) return deck[1] === SAMPLE.id ? json(route, 200, { ok: true, deck: SAMPLE }) : json(route, 404, { ok: false, error: 'gone' });
    if (m === 'GET' && /^\/v1\/cast\/slides\/assets\/a[a-z0-9]+$/.test(p)) {
      const asset = p.split('/').pop();
      w.assetGets.push(asset);
      if (w.failOnce.delete(asset)) return route.fulfill({ status: 503, body: '' });
      return p.endsWith('alogowhite0001') || p.endsWith('alogoink000001') ? route.fulfill({ status: 200, contentType: 'image/png', body: logo }) : route.fulfill({ status: 404, body: '' });
    }
    return json(route, 404, { ok: false, error: `stand-in: no ${m} ${p}` });
  };
  w.tvShot = tvShot;
  return w;
}

let browser = null;
let server = null;
let origin = '';
let why = '';
let tvShot = '';
before(async () => {
  if (!chromium) { why = 'Playwright is not installed'; return; }
  try {
    browser = await chromium.launch({ args: ['--mute-audio'] });
  } catch (e) {
    why = `no Chromium for Playwright (${String(e.message).split('\n')[0]})`;
    return;
  }
  server = await serve();
  origin = `http://127.0.0.1:${server.address().port}`;
  // The TV's live picture (the desk's miniature): the sample's first slide, drawn by the renderer.
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(`${origin}/slides/demo.html?only=big&slide=1`);
  await page.waitForFunction(() => window.__slidesReady);
  await page.evaluate(() => window.__slidesReady);
  const shot = await page.locator('#big .cs-stage').screenshot({ type: 'jpeg', quality: 80 });
  tvShot = `data:image/jpeg;base64,${shot.toString('base64')}`;
  await page.close();
});
after(async () => {
  await browser?.close();
  server?.close();
});

const shots = process.env.CAST_PLAN_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

async function open(t, which, viewport, tuning = {}, setup = null) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: which === 'phone' ? 2 : 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_|i\.ytimg|cdnjs/.test(m.text())) errors.push(m.text()); });
  const w = standIn(tvShot);
  if (setup) setup(w);
  await page.route(`${origin}/api/**`, w.handle);
  await page.route('https://**', (r) => r.fulfill({ status: 404, body: '' }));
  await page.addInitScript(({ which: kind, base, shot, tuning: more }) => {
    window.castBase = base;
    window.castDeskTuning = { pollMs: 400, ...more };
    if (kind === 'desk') window.awanaCastHost = { session: async () => `v1.1.1.${'a'.repeat(32)}`, preview: async () => shot };
    else localStorage.setItem('awanaCastToken.v1', JSON.stringify({ token: `t${'a'.repeat(30)}`, until: Date.now() + 3600000 }));
  }, { which, base: `${origin}/api`, shot: tvShot, tuning });
  await page.goto(`${origin}/${which === 'desk' ? 'desk/' : ''}`);
  await page.waitForSelector('#plan-list .pl-row', { state: 'attached' });
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, [], 'the page logged no errors');
  });
  return { page, w };
}

test('the desk: Coming up (super simple, mock-up v12-simple 1 and 4), thumbnails by the one renderer; Edit: drag across sections, rename, fold, delete', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page, w } = await open(t, 'desk', { width: 1920, height: 1080 });
  // Slide rows draw their slide; the others an icon or a face.
  await page.waitForFunction(() => document.querySelectorAll('#plan-list .pl-thumb .cs-stage').length >= 5);
  const info = await page.evaluate(() => ({
    heads: [...document.querySelectorAll('.pl-sec')].map((s) => [s.querySelector('.pl-sec-title').textContent, s.querySelector('.pl-sec-count')?.textContent || '', s.dataset.folded]),
    states: [...document.querySelectorAll('.pl-row')].map((r) => r.dataset.state),
    tags: [...document.querySelectorAll('.pl-row .pl-tag')].map((x) => x.textContent),
    timer: document.querySelector('.pl-row[data-id="bentry00009"] .pl-face')?.textContent,
    count: document.getElementById('plan-count').textContent,
    next: [document.getElementById('plan-next-sub').textContent, document.getElementById('plan-next-words').textContent],
    cmd: [document.getElementById('cmd-next').disabled, document.getElementById('cmd-next-sub').textContent],
    tools: [document.querySelectorAll('.pl-grip, .pl-acts, .pl-fold, .pl-sec-more').length, getComputedStyle(document.getElementById('plan-add-section')).display],
    thumbBox: (() => { const r = document.querySelector('.pl-row[data-id="bentry00006"] .pl-thumb').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })(),
  }));
  // The sections show as quiet headers (there are three); a folded one says so, its rows tucked away.
  assert.deepEqual(info.heads, [['Welcome', '', 'false'], ['Store Night', '', 'false'], ['Game time', '4 items, folded', 'true']]);
  assert.deepEqual(info.states, ['done', 'done', 'done', 'done', 'done', 'on', 'next', '', '']);
  assert.deepEqual(info.tags, ['On the TV', 'Next']);
  assert.equal(info.timer, '5:00');
  assert.equal(info.count, '13 items · drag to move');
  assert.deepEqual(info.next, ['Next in the plan · 7 of 13 · Store Night', 'Shop with kindness']);
  assert.deepEqual(info.cmd, [false, 'Shop with kindness']);
  assert.deepEqual(info.tools, [0, 'none'], 'no handles, ×, folds or menus until Edit');
  assert.deepEqual(info.thumbBox, [112, 63]);
  if (shots) await page.screenshot({ path: path.join(shots, 'desk-plan-1920.png') });
  if (shots) await page.locator('#plan').screenshot({ path: path.join(shots, 'desk-plan-card.png') });

  // A row is one button: a click puts it up.
  await page.click('.pl-row[data-id="bentry00004"]');
  await page.waitForFunction(() => document.querySelector('.pl-row[data-id="bentry00004"]')?.dataset.state === 'on');
  assert.deepEqual(w.shows.at(-1), { id: 'bentry00004' });

  // Edit: the handles, × and the sections' tools; Done puts them away again. (A taller window,
  // so the whole list is in view for the drags.)
  await page.setViewportSize({ width: 1920, height: 1600 });
  await page.click('#plan-edit');
  await page.waitForSelector('.pl-row .pl-grip');
  assert.equal(await page.textContent('#plan-edit'), 'Done');
  assert.equal(await page.locator('#plan-add-section').isVisible(), true);
  assert.equal(await page.locator('#plan-ehint').innerText(), 'Drag to move. × takes it out of tonight.');

  // Drag "Thank you, helpers" by its handle into Welcome, between the first two rows.
  const grip = page.locator('.pl-row[data-id="bentry00008"] .pl-grip');
  const target = page.locator('.pl-row[data-id="bentry00002"]');
  const g = await grip.boundingBox();
  const tb = await target.boundingBox();
  await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await page.mouse.down();
  await page.mouse.move(g.x + 20, g.y - 40, { steps: 4 });
  await page.mouse.move(tb.x + tb.width / 2, tb.y + 6, { steps: 8 });
  assert.equal(await page.locator('.pl-ghost').count(), 1, 'a ghost follows the pointer');
  assert.equal(await page.locator('.pl-drop').count(), 1, 'a line shows where it lands');
  if (shots) await page.locator('#plan').screenshot({ path: path.join(shots, 'desk-plan-dragging.png') });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('.pl-sec[data-id="bsecwelcome"] .pl-row:nth-child(2)')?.dataset.id === 'bentry00008');
  assert.deepEqual(w.edits.at(-1).sections[0].entries.map((e) => e.id), ['bentry00001', 'bentry00008', 'bentry00002', 'bentry00003']);

  // Drag a section by its handle: Game time to the top.
  const sg = await page.locator('.pl-sec[data-id="bsecgame001"] .pl-grip--section').boundingBox();
  const top = await page.locator('.pl-sec[data-id="bsecwelcome"]').boundingBox();
  await page.mouse.move(sg.x + sg.width / 2, sg.y + sg.height / 2);
  await page.mouse.down();
  await page.mouse.move(sg.x + 10, sg.y - 30, { steps: 4 });
  await page.mouse.move(top.x + 40, top.y + 4, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector('#plan-list > .pl-sec')?.dataset.id === 'bsecgame001');
  assert.deepEqual(w.edits.at(-1).sections.map((s) => s.title), ['Game time', 'Welcome', 'Store Night']);

  // Rename on a double-click; Enter saves.
  await page.dblclick('.pl-sec[data-id="bsecwelcome"] .pl-sec-title');
  await page.waitForFunction(() => document.activeElement?.classList.contains('pl-rename'));
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Opening');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.pl-sec[data-id="bsecwelcome"] .pl-sec-title')?.textContent === 'Opening');

  // Open a folded section; Next walks into it.
  await page.click('.pl-sec[data-id="bsecgame001"] .pl-fold');
  await page.waitForSelector('.pl-sec[data-id="bsecgame001"] .pl-row');
  // The section menu: Delete asks first, and its things move to the section before it.
  await page.click('.pl-sec[data-id="bsecstore01"] .pl-sec-more');
  await page.waitForSelector('.pl-pop[role="menu"]');
  if (shots) await page.screenshot({ path: path.join(shots, 'desk-plan-menu.png'), clip: { x: 1400, y: 0, width: 520, height: 1080 } });
  await page.click('.pl-pop-item:has-text("Delete section")');
  await page.waitForSelector('.pl-pop-title:has-text("Delete the section")');
  assert.match(await page.textContent('.pl-pop-title'), /Delete the section "Store Night"\? Its \d+ items move to "Opening"\./);
  await page.click('.pl-pop-item.is-danger');
  await page.waitForFunction(() => !document.querySelector('.pl-sec[data-id="bsecstore01"]'));
  assert.deepEqual(w.edits.at(-1).sections.map((s) => [s.title, s.entries.length]), [['Game time', 4], ['Opening', 9]]);
  // × takes one out.
  await page.click('.pl-row[data-id="bentry00013"] [data-act="remove"]');
  await page.waitForFunction(() => !document.querySelector('.pl-row[data-id="bentry00013"]'));

  // Done; N puts up the next thing (the keyboard, as a clicker).
  await page.click('#plan-edit');
  await page.waitForFunction(() => !document.querySelector('.pl-grip'));
  const before = w.shows.length;
  await page.locator('body').click({ position: { x: 900, y: 1050 } });
  await page.keyboard.press('n');
  await page.waitForTimeout(400);
  assert.deepEqual(w.shows.slice(before), [{ next: true }]);
});

test('the desk: a section renamed on a busy computer keeps every letter typed, whenever the next frame comes', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page, w } = await open(t, 'desk', { width: 1920, height: 1600 });
  await page.click('#plan-edit');
  await page.waitForSelector('.pl-row .pl-grip');
  // The computer is busy: no frame comes until the test lets one.
  await page.evaluate(() => {
    const real = window.requestAnimationFrame.bind(window);
    const held = [];
    window.requestAnimationFrame = (f) => { held.push(f); return 0; };
    window.__frames = () => { window.requestAnimationFrame = real; for (const f of held) f(performance.now()); };
  });
  await page.dblclick('.pl-sec[data-id="bsecwelcome"] .pl-sec-title');
  await page.waitForFunction(() => document.activeElement?.classList.contains('pl-rename'));
  // The old name is selected already: typing replaces it.
  await page.keyboard.type('Ope');
  await page.evaluate(() => window.__frames());
  await page.keyboard.type('ni');
  // Something else goes up meanwhile and the list is drawn again: the field keeps its place.
  w.plan = R.sanitizePlan({ ...w.plan, on: 'bentry00002' });
  await page.waitForFunction(() => document.querySelector('.pl-row[data-id="bentry00002"]')?.dataset.state !== 'done');
  await page.keyboard.type('ng');
  assert.equal(await page.inputValue('.pl-rename'), 'Opening');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.pl-sec[data-id="bsecwelcome"] .pl-sec-title')?.textContent === 'Opening');
  assert.equal(w.edits.at(-1).sections[0].title, 'Opening');
});

test('the desk: a thumbnail picture that failed once is asked again on a later redraw, never in a tight loop', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  // The Worker fails each picture's first read; the desk may ask again after 700 ms (60 s live).
  const fail = (w0) => { for (const a of ['alogowhite0001', 'alogoink000001']) w0.failOnce.add(a); };
  const { page, w } = await open(t, 'desk', { width: 1920, height: 1080 }, { assetAgainMs: 700 }, fail);
  const gets = (a) => w.assetGets.filter((x) => x === a).length;
  await page.waitForFunction(() => document.querySelectorAll('#plan-list .pl-thumb .cs-stage').length >= 5);
  await page.waitForTimeout(200);
  assert.equal(gets('alogowhite0001'), 1, 'asked once, refused');
  assert.equal(await page.locator('#plan-list .pl-thumb img[src^="blob:"]').count(), 0, 'nothing drawn yet');
  // A redraw inside the wait asks nothing.
  await page.click('.pl-row[data-id="bentry00004"]');
  await page.waitForFunction(() => document.querySelector('.pl-row[data-id="bentry00004"]')?.dataset.state === 'on');
  assert.equal(gets('alogowhite0001'), 1, 'not asked again within the wait');
  // After it, the next redraw asks again, and the picture is drawn.
  await page.waitForTimeout(900);
  await page.click('.pl-row[data-id="bentry00002"]');
  await page.waitForFunction(() => document.querySelector('#plan-list .pl-thumb img[src^="blob:"]'));
  assert.equal(gets('alogowhite0001'), 2, 'asked once more');
  await page.waitForTimeout(300);
  assert.equal(gets('alogowhite0001'), 2, 'then left alone (drawn)');
});

test('the desk: presentDeck adds a section of the deck\'s slides, asks before replacing, and shows its first slide', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page, w } = await open(t, 'desk', { width: 1920, height: 1080 });
  const deck = { ...SAMPLE, title: 'Handbook time', slides: SAMPLE.slides.slice(0, 3) };
  const out = await page.evaluate((d) => window.castDesk.presentDeck(d), deck);
  assert.equal(out.ok, true);
  const last = w.plan.sections.at(-1);
  assert.equal(last.title, 'Handbook time');
  assert.deepEqual(last.entries.map((e) => e.item.slide), SAMPLE.slides.slice(0, 3).map((s) => s.id));
  assert.deepEqual(w.shows.at(-1), { id: last.entries[0].id });
  // Again: the plan already has it, so the desk asks; Replace keeps one section.
  const again = page.evaluate((d) => window.castDesk.presentDeck(d), deck);
  await page.waitForSelector('.pl-pop-title:has-text("already has")');
  if (shots) await page.screenshot({ path: path.join(shots, 'desk-plan-present-ask.png'), clip: { x: 1440, y: 0, width: 480, height: 1080 } });
  await page.click('.pl-pop-item:has-text("Replace it")');
  assert.equal((await again).ok, true);
  assert.equal(w.plan.sections.filter((s) => s.title === 'Handbook time').length, 1);
});

test('12.1: the plan\'s note ("… is in the plan. The first slide is going up.") goes with the next show, or after a few seconds', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page } = await open(t, 'desk', { width: 1920, height: 1080 });
  const deck = { ...SAMPLE, title: 'Handbook time', slides: SAMPLE.slides.slice(0, 2) };
  const note = () => page.locator('#plan-note').innerText();
  assert.equal((await page.evaluate((d) => window.castDesk.presentDeck(d), deck)).ok, true);
  assert.equal(await note(), 'Handbook time is in the plan. The first slide is going up.');
  // Next: the note is over at once (it would contradict what is up).
  await page.click('#cmd-next');
  await page.waitForFunction(() => document.getElementById('plan-note').textContent === '');
  // Presented again (replaced): and this time left alone, it goes by itself after a few seconds.
  const again = page.evaluate((d) => window.castDesk.presentDeck(d), deck);
  await page.click('.pl-pop-item:has-text("Replace it")');
  await again;
  assert.equal(await note(), 'Handbook time replaced its section. The first slide is going up.');
  await page.waitForFunction(() => document.getElementById('plan-note').textContent === '', null, { timeout: 9000 });
});

test('the visitor\'s phone (owner 2026-12-01): big Back and Next with words; tonight\'s plan to show and step only, never to edit', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page, w } = await open(t, 'phone', { width: 390, height: 844 });
  // Something is up: its controls straight away, the big Next naming what comes next.
  await page.waitForFunction(() => document.getElementById('present').dataset.view === 'up');
  await page.waitForFunction(() => document.getElementById('steer-next-words').textContent === 'Next: Shop with kindness');
  assert.equal(await page.locator('#btn-else').isVisible(), true);
  assert.equal(await page.locator('#btn-code').innerText(), 'Done');
  await page.click('#steer-next');
  await page.waitForTimeout(300);
  assert.deepEqual(w.shows.at(-1), { next: true });
  // Show something else, then Run tonight's plan.
  await page.click('#btn-else');
  await page.click('#btn-plan');
  await page.waitForFunction(() => document.getElementById('present').dataset.view === 'plan');
  const info = await page.evaluate(() => ({
    heads: [...document.querySelectorAll('.pl-sec')].map((s) => s.querySelector('.pl-sec-title').textContent),
    rows: document.querySelectorAll('.pl-row').length,
    tools: [...document.querySelectorAll('.pl-grip, .pl-acts, [data-act="remove"], [data-act="up"], [data-act="down"], .pl-fold, #plan-edit, [data-plan]')].filter((e) => e.offsetParent).length,
    next: document.getElementById('plan-next-words').textContent,
    wide: document.documentElement.scrollWidth,
  }));
  assert.deepEqual(info.heads, ['Welcome', 'Store Night', 'Game time']);
  assert.equal(info.rows, 9, 'the folded section\'s rows are tucked away');
  assert.equal(info.tools, 0, 'no editing on the phone');
  assert.ok(info.wide <= 390, `nothing wider than the phone (${info.wide})`);
  if (shots) {
    await page.waitForTimeout(1200); // the page's own ease-in settles first
    await page.screenshot({ path: path.join(shots, 'phone-plan-390-view.png') });
  }
  // A tap on a row puts it up; the big Next goes on.
  await page.click('.pl-row[data-id="bentry00004"]');
  await page.waitForTimeout(300);
  assert.deepEqual(w.shows.at(-1), { id: 'bentry00004' });
  await page.click('#plan-next');
  await page.waitForTimeout(300);
  assert.deepEqual(w.shows.at(-1), { next: true });
  assert.equal(w.edits.length, 0, 'the phone never changed the plan');
});

test('the phone\'s Advanced controls (owner 2026-12-01): one quiet way in, for the visit only; the plan\'s tools and Add to the plan; Back to simple', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page, w } = await open(t, 'phone', { width: 390, height: 844 });
  await page.waitForFunction(() => document.getElementById('present').dataset.view === 'up');
  // Simple is the default: no Advanced anything showing.
  assert.equal(await page.evaluate(() => document.getElementById('present').dataset.advanced), 'false');
  assert.equal(await page.locator('#plan').isVisible(), false);
  // The way in: a quiet line in the small menu (and a link at the foot).
  await page.click('#btn-menu');
  if (shots) await page.screenshot({ path: path.join(shots, 'phone-advanced-way-in.png') });
  await page.click('#btn-advanced');
  await page.waitForFunction(() => document.getElementById('present').dataset.advanced === 'true');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('awanaCastAdvanced.v1')), '1');
  assert.equal(await page.locator('#plan').isVisible(), true, 'the plan shows with what is up');
  assert.equal(await page.textContent('#adv-link'), 'Back to simple');
  // The plan's tools: Edit, then move and remove (the plan may be changed here).
  await page.click('#plan-edit');
  await page.waitForSelector('.pl-row[data-id="bentry00004"] [data-act="up"]');
  if (shots) await page.screenshot({ path: path.join(shots, 'phone-advanced-390.png'), fullPage: true });
  await page.click('.pl-row[data-id="bentry00004"] [data-act="up"]');
  await page.waitForFunction(() => document.querySelector('.pl-sec[data-id="bsecwelcome"] .pl-row:last-child')?.dataset.id === 'bentry00004');
  assert.deepEqual(w.edits.at(-1).sections[0].entries.map((e) => e.id).slice(-1), ['bentry00004']);
  // Add to the plan beside a send.
  await page.click('#btn-else');
  await page.click('.choice[aria-controls="p-text"]');
  assert.equal(await page.locator('#p-text [data-plan="text"]').isVisible(), true);
  // A reload keeps it for the visit; Back to simple puts it all away.
  await page.reload();
  await page.waitForFunction(() => document.getElementById('present').dataset.advanced === 'true');
  await page.click('#adv-link');
  await page.waitForFunction(() => document.getElementById('present').dataset.advanced === 'false');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('awanaCastAdvanced.v1')), null);
  assert.equal(await page.locator('#plan-edit').isVisible(), false);
  // A laptop's width: the same page.
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.click('#adv-link');
  await page.waitForFunction(() => document.getElementById('present').dataset.advanced === 'true');
  if (shots) await page.screenshot({ path: path.join(shots, 'phone-advanced-1366.png') });
});
