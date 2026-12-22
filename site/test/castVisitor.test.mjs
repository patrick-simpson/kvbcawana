// Cast for the one-time VISITOR (owner 2026-12-02: "clean and intuitive and not buggy"): the
// presenter's own timer ("My time"), the presenter view on a laptop, the PowerPoint check after
// a file is chosen, and the invite a helper sends ahead with its rehearsal. The pure helpers
// (site/cast/logic.js, site/cast/pptxcheck.js), and the pages drawn in a real browser
// (Playwright's Chromium) against a stand-in Worker: skipped where Playwright or its browser is
// missing. No sound ever plays (--mute-audio).
//
// CAST_VISITOR_SHOTS=<dir> saves the screenshots (the phone at 390 x 844, the laptop at
// 1366 x 768, the desk at 1920 x 1080 and 1366 x 768).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from './browser.mjs';
import * as R from '../../shared/classroomRemote.js';
import { crc32, deflateRawSync } from 'node:zlib';
import { BIG_PPTX_BYTES, checkPptx, checkWords, cloudHasFont, slidesWords } from '../cast/pptxcheck.js';
import {
  PRESENTER_VIEW_MIN_PX, TALK_KEY, TALK_PICKS, presenterKey, talkFrom, talkMinutes, talkView, talkWarnMs,
  INVITE_KEY, dateWords, inviteFromHash, inviteHeadWords, inviteLink, inviteMail, inviteRowWords, inviteSaved, invitesSpaceWords, mbWords, nextSunday, rehearsalSteps,
} from '../cast/logic.js';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = path.resolve(SITE, '..');
const CAST = path.join(SITE, 'cast');
const read = (...p) => readFileSync(path.join(SITE, ...p), 'utf8');
const page = read('cast', 'index.html');
const appJs = read('cast', 'app.js');
const presentJs = read('cast', 'present.js');

/* ── A. My time: the presenter's own timer ── */

test('My time: minutes 1 to 180, the quick picks, a saved timer read back safely', () => {
  assert.deepEqual(TALK_PICKS, [5, 10, 15, 20, 30]);
  assert.equal(talkMinutes('12'), 12);
  assert.equal(talkMinutes(' 30 '), 30);
  for (const bad of ['', '0', '181', '2.5', 'ten', null, undefined, -5]) assert.equal(talkMinutes(bad), 0, String(bad));
  assert.deepEqual(talkFrom(JSON.stringify({ min: 10, startedAt: 5000 })), { min: 10, startedAt: 5000 });
  assert.deepEqual(talkFrom(JSON.stringify({ min: 10 })), { min: 10, startedAt: 0 });
  assert.equal(talkFrom('{"min": 900}'), null);
  assert.equal(talkFrom('not json'), null);
  assert.equal(talkFrom(null), null);
});

test('My time: used counts up, left counts down; amber at 5 min left (or the last third), red at 0, then over', () => {
  const t = { min: 20, startedAt: 1_000_000 };
  const at = (ms) => talkView(t, t.startedAt + ms);
  assert.deepEqual([at(0).used, at(0).left, at(0).tone], ['0:00', '20:00 left', 'calm']);
  assert.deepEqual([at(192_000).used, at(192_000).left], ['3:12', '16:48 left']);
  assert.equal(at(15 * 60000 - 1000).tone, 'calm');
  assert.equal(at(15 * 60000).tone, 'amber', '5 minutes left');
  assert.deepEqual([at(20 * 60000).tone, at(20 * 60000).left], ['red', '0:00 over']);
  assert.deepEqual([at(22 * 60000 + 10_000).left, at(22 * 60000 + 10_000).line], ['2:10 over', '22:10 used · 2:10 over']);
  assert.equal(at(25 * 60000).fraction, 1);
  // A short talk turns amber at its last third (6 min: at 2 min left).
  assert.equal(talkWarnMs(6 * 60000), 2 * 60000);
  const short = { min: 6, startedAt: 0.5 };
  assert.equal(talkView({ ...short, startedAt: 1 }, 1 + 3.9 * 60000).tone, 'calm');
  assert.equal(talkView({ ...short, startedAt: 1 }, 1 + 4 * 60000).tone, 'amber');
  // Not started yet: it waits for the first thing on the TV.
  const waiting = talkView({ min: 10, startedAt: 0 }, 5);
  assert.equal(waiting.started, false);
  assert.equal(waiting.line, '10 min · starts when your first thing goes up');
  assert.equal(talkView(null, 0), null);
});

test('My time stays on this device: sessionStorage only, never a request, never on the TV', () => {
  assert.equal(TALK_KEY, 'awanaCastTalk.v1');
  assert.doesNotMatch(presentJs, /fetch\(|request\(|localStorage|XMLHttpRequest|WebSocket/);
  assert.match(presentJs, /window\.sessionStorage/);
  assert.doesNotMatch(read('cast', 'screen', 'screen.js'), /talk/i);
  assert.doesNotMatch(read('cast', 'desk', 'desk.js'), /talk|TALK_KEY/);
  // The ⋯ menu's way in, the small link once something is up, the box by the preview.
  assert.match(page, /<button class="mitem" type="button" id="btn-talk"[^>]*>My time \(a timer only you see\)<\/button>/);
  assert.match(page, /<button class="talk-set" type="button" id="talk-set"[^>]*>Set a timer<\/button>/);
  assert.match(page, /<div class="talk" id="talk" data-talk data-tone="calm" role="timer" hidden>/);
  assert.match(page, /Only you see this timer: never on the TV\./);
  // It starts when the first thing goes up; Done ends it.
  assert.match(appJs, /if \(id\) talk\.seenUp\(\);/);
  assert.match(appJs, /if \(takeDown\) talk\.set\(0\);/);
});

/* ── B. The presenter view ── */

test('the presenter view\'s keys: → Space PageDown next, ← PageUp back, B or . dark, Esc leaves; the browser\'s own shortcuts stay', () => {
  for (const key of ['ArrowRight', ' ', 'PageDown', 'ArrowDown']) assert.equal(presenterKey({ key }), 'next', key);
  for (const key of ['ArrowLeft', 'PageUp', 'ArrowUp']) assert.equal(presenterKey({ key }), 'back', key);
  for (const key of ['b', 'B', '.']) assert.equal(presenterKey({ key }), 'black', key);
  assert.equal(presenterKey({ key: 'Escape' }), 'leave');
  assert.equal(presenterKey({ key: 'a' }), null);
  assert.equal(presenterKey({ key: 'ArrowRight', ctrlKey: true }), null);
  assert.equal(presenterKey({ key: 'b', metaKey: true }), null);
  assert.equal(PRESENTER_VIEW_MIN_PX, 1000);
});

test('the presenter view is the same page laid out again: no request of its own, the Fullscreen API, chosen not forced', () => {
  assert.match(presentJs, /requestFullscreen\(\)/);
  assert.match(presentJs, /export function createPresenterView/);
  assert.match(page, /<button class="quiet pv-open" type="button" id="btn-pv" hidden>Presenter view/);
  assert.match(page, /<div class="pv-bar" id="pv-bar" hidden>/);
  assert.match(page, /\.pv-on \.up \{ display: grid !important;/);
  assert.match(appJs, /root: \$\('tv'\),/);
  assert.match(appJs, /onLayout: \(\) => ui\.refreshPreview\(\),/);
  // A Cast slide's own notes show in the notes box too (the deck's `notes`).
  assert.match(read('cast', 'controls.js'), /onSlide: \(slide\) => \{ slideNotesText = \(slide && slide\.notes\) \|\| ''; drawSlideNotes\(\); \},/);
});

/* ── A PowerPoint built here (a zip written by hand; scripts/cast/test/notes.test.mjs's idea) ── */

/** A zip of { name: text | Uint8Array }; `stored` names are written uncompressed. */
export function zip(files, stored = []) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, body] of Object.entries(files)) {
    const raw = typeof body === 'string' ? Buffer.from(body, 'utf8') : Buffer.from(body);
    const store = stored.includes(name);
    const data = store ? raw : deflateRawSync(raw);
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(store ? 0 : 8, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(store ? 0 : 8, 10);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(data.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(centrals.length / 2, 8); eocd.writeUInt16LE(centrals.length / 2, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, eocd]));
}

const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const RELS = 'xmlns="http://schemas.openxmlformats.org/package/2006/relationships"';

/**
 * A PowerPoint of `slides` [{hidden?, video?, audio?, anim?, font?, notes?}], in order. The theme's
 * fonts are `theme` {major, minor}; `embedded` adds an embedded font list.
 */
export function pptx({ slides, theme = { major: 'Calibri Light', minor: 'Calibri' }, embedded = false, extra = {} }) {
  const files = {
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    'ppt/presentation.xml': `<?xml version="1.0"?><p:presentation ${NS}><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 10}"/>`).join('')}</p:sldIdLst>${embedded ? '<p:embeddedFontLst><p:embeddedFont><p:font typeface="Montserrat"/><p:regular r:id="rId99"/></p:embeddedFont></p:embeddedFontLst>' : ''}</p:presentation>`,
    'ppt/_rels/presentation.xml.rels': `<?xml version="1.0"?><Relationships ${RELS}>${slides.map((_, i) => `<Relationship Id="rId${i + 10}" Type="${REL}/slide" Target="slides/slide${i + 1}.xml"/>`).join('')}<Relationship Id="rId2" Type="${REL}/theme" Target="theme/theme1.xml"/></Relationships>`,
    'ppt/theme/theme1.xml': `<?xml version="1.0"?><a:theme ${NS} name="Office"><a:themeElements><a:fontScheme name="x"><a:majorFont><a:latin typeface="${theme.major}"/><a:ea typeface=""/></a:majorFont><a:minorFont><a:latin typeface="${theme.minor}"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`,
    ...extra,
  };
  slides.forEach((sl, i) => {
    const n = i + 1;
    const media = [];
    if (sl.video) media.push(`<Relationship Id="rId5" Type="http://schemas.microsoft.com/office/2007/relationships/media" Target="../media/media${n}.mp4"/><Relationship Id="rId6" Type="${REL}/video" Target="../media/media${n}.mp4"/>`);
    if (sl.audio) media.push(`<Relationship Id="rId7" Type="${REL}/audio" Target="../media/media${n}.m4a"/>`);
    if (sl.notes) media.push(`<Relationship Id="rId8" Type="${REL}/notesSlide" Target="../notesSlides/notesSlide${n}.xml"/>`);
    const run = sl.font ? `<a:r><a:rPr lang="en-US"><a:latin typeface="${sl.font}"/></a:rPr><a:t>Words</a:t></a:r>` : '<a:r><a:t>Words</a:t></a:r>';
    files[`ppt/slides/slide${n}.xml`] = `<?xml version="1.0"?><p:sld ${NS}${sl.hidden ? ' show="0"' : ''}><p:cSld><p:spTree><p:sp><p:txBody><a:p>${run}</a:p></p:txBody></p:sp>${sl.video ? '<p:pic><p:nvPicPr><p:nvPr><a:videoFile r:link="rId6"/></p:nvPr></p:nvPicPr></p:pic>' : ''}</p:spTree></p:cSld>${sl.anim ? '<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" nodeType="tmRoot"><p:childTnLst><p:seq><p:cTn id="2"><p:childTnLst><p:par><p:cTn id="3" presetClass="entr" presetID="10"/></p:par></p:childTnLst></p:cTn></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>' : ''}</p:sld>`;
    files[`ppt/slides/_rels/slide${n}.xml.rels`] = `<?xml version="1.0"?><Relationships ${RELS}><Relationship Id="rId1" Type="${REL}/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>${media.join('')}</Relationships>`;
    if (sl.video) files[`ppt/media/media${n}.mp4`] = new Uint8Array(64);
    if (sl.audio) files[`ppt/media/media${n}.m4a`] = new Uint8Array(32);
    if (sl.notes) files[`ppt/notesSlides/notesSlide${n}.xml`] = `<?xml version="1.0"?><p:notes ${NS}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:txBody><a:p><a:r><a:t>${sl.notes}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>`;
  });
  return zip(files, ['ppt/presentation.xml']);
}

/** The visitor's talk: six slides shown (a hidden seventh), notes on each; a video on 2, animations on 3 and 6, Montserrat. */
export const TALK_NOTES = [
  'Good evening! Thank the church for praying for the trip.',
  'Lima, then eight hours by bus into the mountains.',
  'Forty children, one room. Mention Señora Rosa by name.',
  'The new roof went on in four days. Show the before and after.',
  'Two ways: pray, and the supply drive in March.',
  'Close with Philippians 1:3.',
];
export const TALK_PPTX = () => pptx({
  slides: [
    { notes: TALK_NOTES[0] }, { notes: TALK_NOTES[1], video: true }, { notes: TALK_NOTES[2], anim: true, font: 'Montserrat' },
    { hidden: true, notes: 'Hidden backup slide' }, { notes: TALK_NOTES[3] }, { notes: TALK_NOTES[4], anim: true }, { notes: TALK_NOTES[5] },
  ],
  theme: { major: 'Montserrat', minor: 'Calibri' },
});

/* ── D. The PowerPoint check ── */

test('the check reads a .pptx here: shown slides, a video inside, animations, hidden slides left out, fonts the cloud lacks', async () => {
  const r = await checkPptx(TALK_PPTX());
  assert.equal(r.slides, 6, 'the hidden one is not counted');
  assert.equal(r.hidden, 1);
  assert.deepEqual(r.videos, [2]);
  assert.deepEqual(r.audio, []);
  // Counted as the TV counts them: the hidden fourth slide is left out, so the sixth is slide 5.
  assert.deepEqual(r.animations, [3, 5]);
  assert.deepEqual(r.fonts, ['Montserrat'], 'Calibri is fine (Carlito)');
  const cloud = checkWords(r, { where: 'cloud' });
  assert.equal(cloud.head, '6 slides ready');
  assert.deepEqual(cloud.lines.map((l) => l.text), [
    'Slide 2 has a video inside the PowerPoint: it won’t play on the TV. Send the video on its own (A video → a file).',
    'Slides 3 and 5 have animations: they show as finished slides.',
    '1 hidden slide was left out.',
    'Fonts we don’t have (Montserrat) were replaced with similar ones.',
  ]);
  // Made by the lobby computer's own PowerPoint: fonts are almost always fine there, so nothing is said.
  assert.equal(checkWords(r, { where: 'lobby' }).lines.some((l) => l.kind === 'fonts'), false);
});

test('the check: sound inside, fonts saved inside, a big file, a plain deck says it all carried over; not a PowerPoint = no check', async () => {
  const r = await checkPptx(pptx({ slides: [{ audio: true }, {}, { font: 'Aptos' }], theme: { major: 'Aptos Display', minor: 'Arial' }, embedded: true }));
  assert.deepEqual(r.audio, [1]);
  assert.deepEqual(r.embedded, ['Montserrat']);
  assert.deepEqual(r.fonts, ['Aptos', 'Aptos Display']);
  const words = checkWords({ ...r, bytes: 32 * 1024 * 1024 }, { where: 'cloud' }).lines.map((l) => l.text);
  assert.deepEqual(words, [
    'Slide 1 has a sound inside the PowerPoint: it won’t play on the TV. To play it, send it as a video or share your screen.',
    'Fonts we don’t have (Aptos and Aptos Display) were replaced with similar ones.',
    'Fonts saved inside the PowerPoint (Montserrat) can’t be used here, so similar ones were used.',
    'This file is big (32 MB), so it took a while to send. Next time, Compress Pictures in PowerPoint makes it smaller.',
  ]);
  const plain = checkWords(await checkPptx(pptx({ slides: [{}, { font: 'Times New Roman' }, { font: 'Liberation Sans' }] })), { where: 'cloud' });
  assert.deepEqual([plain.head, plain.ok, plain.lines.length], ['3 slides ready', true, 0]);
  assert.equal(checkWords({ slides: 1, hidden: 0, videos: [], audio: [], animations: [], fonts: [], embedded: [], bytes: 10 }).head, '1 slide ready');
  // Not a zip, a zip with no presentation: no check (a .ppt, .odp or PDF is never read).
  assert.equal(await checkPptx(new Uint8Array([1, 2, 3])), null);
  assert.equal(await checkPptx(zip({ 'a.txt': 'hello' })), null);
  assert.deepEqual([slidesWords([4]), slidesWords([3, 7]), slidesWords([1, 2, 3, 4, 5, 6, 7, 8])], ['Slide 4', 'Slides 3 and 7', 'Slides 1, 2, 3, 4, 5, 6 and 2 more']);
  assert.equal(cloudHasFont('Calibri Light'), true);
  assert.equal(cloudHasFont('DejaVu Sans'), true);
  assert.equal(cloudHasFont('Comic Sans MS'), false);
  assert.ok(BIG_PPTX_BYTES < 40 * 1024 * 1024);
});

test('the check stops at a deck that inflates too big: one part past its cap, or the deck past its total, is not checked (CAST-SEC-05)', async () => {
  // A slide that inflates to 9 MB while every central-directory size says 10 bytes: the inflate
  // counts what it really makes, so the part stops at its cap and the deck is not checked.
  const lied = Buffer.from(pptx({ slides: [{ font: 'A'.repeat(9 * 1024 * 1024) }] }));
  const central = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
  for (let i = lied.indexOf(central); i >= 0; i = lied.indexOf(central, i + 1)) lied.writeUInt32LE(10, i + 24);
  assert.equal(await checkPptx(new Uint8Array(lied)), null, 'a part past its cap');
  // Nine slides of 7.5 MB each: every part is under its cap, but together they pass the deck's budget.
  const slides = Array.from({ length: 9 }, () => ({ font: 'A'.repeat(Math.floor(7.5 * 1024 * 1024)) }));
  assert.equal(await checkPptx(pptx({ slides })), null, 'the deck past its total');
  // A normal deck is still checked (the caps are far above any real slide).
  assert.equal((await checkPptx(pptx({ slides: [{}, {}, {}] }))).slides, 3);
});

test('the check is local: no request, no package, nothing extra uploaded; .pptx only; both control pages show the card', () => {
  const src = read('cast', 'pptxcheck.js');
  assert.doesNotMatch(src, /fetch\(|import /, 'no network, no imports');
  assert.match(src, /new DecompressionStream\('deflate-raw'\)/);
  const controls = read('cast', 'controls.js');
  assert.match(controls, /startCheck\(choice\.kind === 'pptx' \? file : null\);/);
  assert.match(controls, /\/\\\.pptx\$\/i\.test\(file\.name \|\| ''\)/);
  for (const html of [page, read('cast', 'desk', 'index.html')]) assert.match(html, /<div class="check" id="pdf-check" role="status" hidden>/);
  assert.match(read('build.mjs'), /'present\.js', 'pptxcheck\.js'[,\]]/);
});

/* ── In the browser: the presenter's page against a stand-in Worker ── */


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

export const SLIDES_FILE = 'fslides00000000001';
const pdfItem = (id = 'bstagebtn01') => ({ id, kind: 'pdf', file: SLIDES_FILE, type: 'application/pdf', title: 'Mission trip to Peru' });

/**
 * A stand-in Worker for the presenter's routes: the state, presses, files, PowerPoint
 * conversion (its notes sealed with the page's own key), the plan's show.
 */
function standIn(o = {}) {
  const w = {
    stage: R.sanitizeStage(o.stage || null), plan: R.sanitizePlan(o.plan || null), presses: [], requests: [], uploads: [], key: '', notes: o.notes || null,
  };
  const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  w.handle = async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '');
    const m = req.method();
    w.requests.push(`${m} ${p}`);
    if (m === 'GET' && p === '/v1/cast/state') {
      const shown = w.stage.show ? w.stage.show.button : null;
      const now = shown && shown.kind === 'pdf' ? { view: 'pdf', button: shown.id, page: w.stage.show.page, pages: 6 } : null;
      return json(route, 200, { rev: 1, stage: w.stage, now, screenOnline: true, serverNow: Date.now(), plan: w.plan });
    }
    if (m === 'POST' && p === '/v1/cast/press') {
      const body = req.postDataJSON();
      w.presses.push(body);
      const rev = (w.stage.rev || 0) + 1;
      if (body.action === 'item') w.stage = R.sanitizeStage({ rev, show: { button: { ...body.data.item, id: 'bstagebtn01' }, at: Date.now(), page: 1 } });
      if (body.action === 'page' && w.stage.show) w.stage = R.sanitizeStage({ ...w.stage, rev, show: { ...w.stage.show, page: Math.max(1, Math.min(6, body.data.to || w.stage.show.page + (body.data.step || 0))) } });
      if (body.action === 'back') w.stage = R.sanitizeStage({ rev, show: null });
      if (body.action === 'black') w.stage = R.sanitizeStage({ ...w.stage, rev, black: body.data.on === true });
      return json(route, 200, { ok: true, screenOnline: true });
    }
    if (m === 'GET' && p === `/v1/cast/files/${SLIDES_FILE}`) return route.fulfill({ status: 200, contentType: 'application/pdf', body: Buffer.from('%PDF-1.4\n%%EOF\n') });
    if (m === 'GET' && p === `/v1/cast/files/${SLIDES_FILE}/notes`) {
      if (!w.key || !w.notes) return json(route, 404, { ok: false });
      const k = await crypto.subtle.importKey('raw', Buffer.from(w.key, 'base64url'), 'AES-GCM', false, ['encrypt']);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(JSON.stringify({ v: 1, notes: w.notes }))));
      return route.fulfill({ status: 200, contentType: 'application/octet-stream', body: Buffer.concat([Buffer.from(iv), Buffer.from(ct)]) });
    }
    if (m === 'POST' && p === '/v1/cast/convert') { w.uploads.push(req.postDataJSON()); return json(route, 200, { ok: true, id: 'cconvert00000001x', parts: 1, partBytes: 1 << 24 }); }
    if (m === 'PUT' && /^\/v1\/cast\/convert\/c[a-z0-9]+\/\d+$/.test(p)) return json(route, 200, { ok: true });
    if (m === 'POST' && /^\/v1\/cast\/convert\/c[a-z0-9]+\/start$/.test(p)) { w.key = req.postDataJSON().key; return json(route, 200, { ok: true, where: o.where || 'cloud' }); }
    if (m === 'GET' && /^\/v1\/cast\/convert\/c[a-z0-9]+$/.test(p)) return json(route, 200, { ok: true, status: 'done', where: o.where || 'cloud', notes: Boolean(w.notes), file: { id: SLIDES_FILE, kind: 'pdf', type: 'application/pdf', bytes: 812345, name: 'Mission trip to Peru.pdf' } });
    return json(route, 404, { ok: false, error: `stand-in: no ${m} ${p}` });
  };
  return w;
}

/** A pdf.js stand-in: six drawn slides (the real one comes from cdnjs, which the tests never reach). */
function fakePdfLib() {
  const colors = ['#344F3D', '#3A332A', '#8C7760', '#2E4A6B', '#6B2E3A', '#4A4A4A'];
  const titles = ['Mission trip to Peru', 'Where we went', 'The village school', 'What we built', 'How you can help', 'Thank you'];
  window.castPdfLib = {
    getDocument: () => ({
      promise: Promise.resolve({
        numPages: 6,
        destroy() {},
        getPage: async (n) => ({
          getViewport: ({ scale }) => ({ width: 1600 * scale, height: 900 * scale }),
          render: ({ canvasContext: c, viewport: v }) => {
            const s = v.width / 1600;
            c.fillStyle = colors[(n - 1) % 6]; c.fillRect(0, 0, v.width, v.height);
            c.fillStyle = '#F6F2EA'; c.font = `500 ${Math.round(96 * s)}px sans-serif`; c.fillText(titles[(n - 1) % 6], 110 * s, 380 * s);
            c.globalAlpha = 0.6; c.font = `${Math.round(44 * s)}px sans-serif`; c.fillText(`Slide ${n} of 6`, 110 * s, 480 * s);
            for (let i = 0; i < 3; i += 1) c.fillRect(110 * s, (580 + i * 70) * s, (900 - i * 180) * s, 22 * s);
            c.globalAlpha = 1;
            return { promise: Promise.resolve() };
          },
        }),
      }),
    }),
  };
}

let browser = null;
let server = null;
let origin = '';
let why = '';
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
});
after(async () => {
  await browser?.close();
  server?.close();
});

const shots = process.env.CAST_VISITOR_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const shot = async (pg, name, o = {}) => { if (shots) await pg.screenshot({ path: path.join(shots, name), ...o }); };

/** The presenter's page, joined (a connection kept on this device), against the stand-in. */
async function openPhone(t, o = {}, viewport = { width: 390, height: 844 }) {
  const pg = await browser.newPage({ viewport, deviceScaleFactor: viewport.width < 600 ? 2 : 1, reducedMotion: 'reduce' });
  const errors = [];
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_|i\.ytimg|cdnjs/.test(m.text())) errors.push(m.text()); });
  const w = standIn(o);
  await pg.route(`${origin}/api/**`, w.handle);
  await pg.route('https://**', (r) => r.fulfill({ status: 404, body: '' }));
  await pg.addInitScript(fakePdfLib);
  await pg.addInitScript(({ base, talk }) => {
    window.castBase = base;
    window.castTuning = { pollMs: 300 };
    localStorage.setItem('awanaCastToken.v1', JSON.stringify({ token: `t${'a'.repeat(30)}`, until: Date.now() + 3600000 }));
    if (talk) sessionStorage.setItem('awanaCastTalk.v1', JSON.stringify(talk));
  }, { base: `${origin}/api`, talk: o.talk || null });
  await pg.goto(`${origin}/`);
  await pg.waitForSelector('#present:not([hidden])');
  t.after(async () => {
    await pg.close();
    assert.deepEqual(errors, [], 'the page logged no errors');
  });
  return { page: pg, w };
}

const UP = { rev: 3, show: { button: pdfItem(), at: 1, page: 2 } };

test('My time on the phone: set from the small link, starts with what is up, amber, then red and over; nothing sent', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page: pg, w } = await openPhone(t, { stage: UP });
  await pg.waitForSelector('#present[data-view="up"]');
  await pg.waitForSelector('#talk-set:not([hidden])');
  assert.equal(await pg.isHidden('#talk'), true, 'no timer until one is asked for');
  await pg.click('#talk-set');
  await pg.waitForSelector('#talk-pick:not([hidden])');
  await shot(pg, 'A1-timer-pick-390.png');
  await pg.click('#talk-picks [data-talk-min="10"]');
  await pg.waitForSelector('#talk:not([hidden])');
  assert.equal(await pg.isHidden('#talk-pick'), true);
  assert.equal(await pg.isHidden('#talk-set'), true);
  assert.equal(await pg.getAttribute('#talk', 'data-tone'), 'calm');
  assert.match(await pg.textContent('#talk .talk-left'), /^(10:00|9:5\d) left$/);
  const saved = JSON.parse(await pg.evaluate(() => sessionStorage.getItem('awanaCastTalk.v1')));
  assert.equal(saved.min, 10);
  assert.ok(saved.startedAt > 0, 'started at once: something is already up');
  await shot(pg, 'A2-timer-calm-390.png');
  // 7 minutes into a 10-minute talk (the last third): amber. 12 minutes in: red, counting over.
  await pg.evaluate(() => { const s = JSON.parse(sessionStorage.getItem('awanaCastTalk.v1')); s.startedAt = Date.now() - 420000; sessionStorage.setItem('awanaCastTalk.v1', JSON.stringify(s)); });
  await pg.reload();
  await pg.waitForSelector('#talk[data-tone="amber"]');
  assert.match(await pg.textContent('#talk .talk-left'), /^[23]:\d\d left$/);
  await shot(pg, 'A3-timer-amber-390.png');
  await pg.evaluate(() => { const s = JSON.parse(sessionStorage.getItem('awanaCastTalk.v1')); s.startedAt = Date.now() - 730000; sessionStorage.setItem('awanaCastTalk.v1', JSON.stringify(s)); });
  await pg.reload();
  await pg.waitForSelector('#talk[data-tone="red"]');
  assert.match(await pg.textContent('#talk .talk-left'), /^2:1\d over$/);
  await shot(pg, 'A4-timer-over-390.png');
  // Typed minutes, from the ⋯ menu; then No timer.
  await pg.click('#btn-menu');
  await pg.click('#btn-talk');
  await pg.fill('#talk-min', '25');
  await pg.click('#talk-go');
  await pg.waitForFunction(() => /^2[45]:\d\d left$/.test(document.querySelector('#talk .talk-left').textContent));
  await pg.click('#talk .talk-edit');
  await pg.click('#talk-off');
  await pg.waitForSelector('#talk', { state: 'hidden' });
  assert.equal(await pg.evaluate(() => sessionStorage.getItem('awanaCastTalk.v1')), null);
  // Never a request of its own: only the state reads went out.
  assert.deepEqual([...new Set(w.requests)], ['GET /v1/cast/state', `GET /v1/cast/files/${SLIDES_FILE}`]);
});

test('My time waits for the first thing on the TV, then starts by itself (a laptop)', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page: pg, w } = await openPhone(t, { talk: { min: 15, startedAt: 0 } }, { width: 1366, height: 768 });
  await pg.waitForSelector('#present[data-view="choose"]');
  assert.equal(JSON.parse(await pg.evaluate(() => sessionStorage.getItem('awanaCastTalk.v1'))).startedAt, 0);
  w.stage = R.sanitizeStage(UP);
  await pg.waitForSelector('#present[data-view="up"]');
  await pg.waitForSelector('#talk[data-started="true"]');
  assert.ok(JSON.parse(await pg.evaluate(() => sessionStorage.getItem('awanaCastTalk.v1'))).startedAt > 0);
  await shot(pg, 'A5-timer-laptop-1366.png');
});

/* ── A first-time visitor's trouble spots (walked through 2026-12-21) ── */

test('Back and Next are on the screen without scrolling, on a laptop and a small phone', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  for (const viewport of [{ width: 1366, height: 768 }, { width: 375, height: 667 }]) {
    const { page: pg } = await openPhone(t, { stage: UP }, viewport);
    await pg.waitForSelector('#present[data-view="up"]');
    await pg.waitForSelector('#steer:not([hidden])');
    await pg.waitForFunction(() => document.querySelectorAll('[data-slide-strip] *').length > 0);
    await pg.evaluate(() => window.scrollTo(0, 0));
    const box = await pg.locator('#steer-next').boundingBox();
    assert.ok(box.y >= 0 && box.y + box.height <= viewport.height, `Next at ${box.y} on ${viewport.width} x ${viewport.height}`);
    assert.equal(await pg.evaluate(() => document.documentElement.scrollWidth), viewport.width, 'never wider than the window');
  }
});

test('a clicker and the side arrows turn the slides on the simple page, never while typing or choosing', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page: pg, w } = await openPhone(t, { stage: UP }, { width: 1366, height: 768 });
  await pg.waitForSelector('#present[data-view="up"]');
  const label = (n) => pg.waitForFunction((x) => document.querySelector('#ctl-pdf [data-slide-label]').textContent === `Slide ${x} of 6`, n);
  await label(2);
  await pg.keyboard.press('PageDown');
  await label(3);
  await pg.keyboard.press('ArrowRight');
  await label(4);
  await pg.keyboard.press('PageUp');
  await label(3);
  // Space and B stay the browser's here: they belong to the presenter view.
  await pg.keyboard.press('b');
  await pg.click('#talk-set');
  await pg.focus('#talk-min');
  await pg.keyboard.press('ArrowRight');
  await pg.click('#talk-close');
  await pg.click('#btn-else');
  await pg.keyboard.press('PageDown');
  await pg.waitForTimeout(400);
  assert.deepEqual(w.presses.map((x) => [x.action, x.data.step]), [['page', 1], ['page', 1], ['page', -1]]);
});

test('the TV made dark: "Show the TV again" is in plain sight, not only in the small menu', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page: pg, w } = await openPhone(t, { stage: UP });
  await pg.waitForSelector('#present[data-view="up"]');
  assert.equal(await pg.isVisible('#btn-light'), false);
  await pg.click('#btn-menu');
  await pg.click('#btn-black');
  await pg.waitForSelector('#btn-light', { state: 'visible' });
  await pg.click('#btn-light');
  await pg.waitForSelector('#btn-light', { state: 'hidden' });
  assert.deepEqual(w.presses.map((x) => x.data.on), [true, false]);
});

test('the internet drops and comes back: the old "did not reach the TV" goes away', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page: pg } = await openPhone(t, { stage: UP });
  await pg.waitForSelector('#present[data-view="up"]');
  const drop = (r) => r.abort();
  await pg.route(`${origin}/api/**`, drop);
  await pg.click('#steer-next');
  await pg.waitForFunction(() => /did not reach the TV/.test(document.getElementById('press-note').textContent));
  await pg.waitForFunction(() => document.getElementById('tv-main').textContent === 'Not reaching the TV right now.');
  await pg.unroute(`${origin}/api/**`, drop);
  await pg.waitForFunction(() => document.getElementById('press-note').textContent === 'Connected again.');
});

test('the screen stays on while connected, is asked for again after the page was hidden, and is let go at Done', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page: pg } = await openPhone(t, { stage: UP });
  await pg.addInitScript(() => {
    window.locks = [];
    Object.defineProperty(navigator, 'wakeLock', { value: { request: async (kind) => {
      const lock = new EventTarget();
      lock.release = async () => { window.locks.push('off'); lock.dispatchEvent(new Event('release')); };
      window.locks.push(kind);
      window.lastLock = lock;
      return lock;
    } } });
  });
  await pg.reload();
  await pg.waitForFunction(() => window.locks.length === 1);
  await pg.waitForTimeout(700);
  assert.deepEqual(await pg.evaluate(() => window.locks), ['screen'], 'held once, not once a read');
  // The browser drops the lock when the page is hidden (a switch to another app): asked for again.
  await pg.evaluate(() => { window.lastLock.dispatchEvent(new Event('release')); document.dispatchEvent(new Event('visibilitychange')); });
  await pg.waitForFunction(() => window.locks.length === 2);
  await pg.click('#btn-code');
  await pg.click('#btn-code');
  await pg.waitForSelector('#join:not([hidden])');
  assert.deepEqual(await pg.evaluate(() => window.locks), ['screen', 'screen', 'off']);
});

test('photos: one that cannot be shown is named at the end, beside the ones that are ready', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page: pg } = await openPhone(t);
  await pg.route(`${origin}/api/v1/cast/files**`, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, id: 'fpicture0000001', parts: 1, partBytes: 1 << 20 }) }));
  await pg.route(`${origin}/api/v1/cast/files/**`, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, id: 'fpicture0000001', kind: 'image', type: 'image/png', bytes: 9 }) }));
  await pg.click('#choose .choice[aria-controls="p-pics"]');
  const png = Buffer.from('not much', 'utf8');
  await pg.setInputFiles('#pic-input', [
    { name: 'beach.heic', mimeType: 'image/heic', buffer: png },
    { name: 'village.png', mimeType: 'image/png', buffer: png },
  ]);
  await pg.waitForFunction(() => /ready/.test(document.getElementById('pic-note').textContent));
  assert.equal(await pg.textContent('#pic-note'), '1 ready. beach.heic: Choose a picture (JPEG, PNG, GIF or WebP).');
  assert.equal(await pg.locator('#thumbs .thumb').count(), 1);
});

test('a phone that slept through the wait: slides that are ready go up, never "taking too long"', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page: pg } = await openPhone(t);
  // Seven minutes pass between "start" and the first look (the phone was asleep).
  await pg.route(`${origin}/api/v1/cast/convert/*/start`, async (r) => {
    await r.fallback();
    await pg.evaluate(() => { const real = Date.now.bind(Date); setTimeout(() => { Date.now = () => real() + 7 * 60 * 1000; }, 1000); });
  });
  await sendTalk(pg);
  assert.match(await pg.textContent('#tv-main'), /Mission trip to Peru/);
});

test('leaving in the middle of a share: asked first, and the TV is not left on the last picture', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const controls = read('cast', 'controls.js');
  const gone = controls.slice(controls.indexOf("window.addEventListener('pagehide'"));
  assert.match(gone, /action: 'back'[^\n]*keepalive: true/);
  const { page: pg } = await openPhone(t);
  const asked = () => pg.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
  assert.equal(await asked(), false, 'nothing to lose: never asked');
  // A PowerPoint being made (the stand-in keeps it waiting).
  await pg.route(`${origin}/api/v1/cast/convert/*`, (r) => (r.request().method() === 'GET' ? r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"status":"converting"}' }) : r.fallback()));
  await pg.click('#choose .choice[aria-controls="p-pdf"]');
  await pg.setInputFiles('#pdf-input', { name: 'Mission trip to Peru.pptx', mimeType: '', buffer: Buffer.from(TALK_PPTX()) });
  await pg.waitForFunction(() => /Turning each slide|cloud/.test(document.getElementById('pdf-progress-line').textContent));
  assert.equal(await asked(), true);
});

/** My slides: choose the talk's PowerPoint; the stand-in makes it into slides and the page puts them up. */
async function sendTalk(pg, bytes = TALK_PPTX()) {
  await pg.click('#choose .choice[aria-controls="p-pdf"]');
  await pg.setInputFiles('#pdf-input', { name: 'Mission trip to Peru.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer: Buffer.from(bytes) });
  await pg.waitForSelector('#present[data-view="up"]', { timeout: 15000 });
}

test('the presenter view on a laptop: the slide big, the next one, the notes large, the timer, big Back / Next, keys; Esc leaves', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page: pg, w } = await openPhone(t, { notes: TALK_NOTES, talk: { min: 15, startedAt: 0 } }, { width: 1366, height: 768 });
  await sendTalk(pg);
  await pg.waitForSelector('#btn-pv:not([hidden])');
  await pg.waitForFunction(() => document.getElementById('notes-text').textContent.startsWith('Good evening'));
  await shot(pg, 'B1-laptop-before-presenter-view-1366.png');
  await pg.click('#btn-pv');
  await pg.waitForSelector('#tv.pv-on');
  await pg.waitForSelector('#pv-bar:not([hidden])');
  const box = await pg.evaluate(() => {
    const r = (sel) => { const b = document.querySelector(sel).getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)]; };
    return { now: r('#ctl-pdf .slide-now'), next: r('#ctl-pdf .slide-next'), notes: r('#slide-notes'), steer: r('#steer'), talk: r('#talk'), label: document.getElementById('pv-label').textContent, page: [document.documentElement.scrollWidth, document.documentElement.scrollHeight] };
  });
  assert.ok(box.now[2] > 750, `the slide is big (${box.now})`);
  assert.ok(box.next[0] > box.now[0] + box.now[2], 'the next slide beside it');
  assert.ok(box.notes[1] > box.next[1], 'the notes under the next slide');
  assert.ok(box.steer[1] + box.steer[3] <= 768, 'Back / Next on the screen');
  assert.equal(box.label, 'Slide 1 of 6');
  assert.deepEqual(box.page, [1366, 768], 'one screen, never a scroll');
  assert.ok(box.talk[2] > 0, 'the timer shows');
  await pg.waitForFunction(() => document.querySelector('#ctl-pdf .slide-now canvas').width > 760);
  await shot(pg, 'B2-presenter-view-1366.png');
  // Keys: → next, PageDown next, ← back, B dark (and again to show).
  await pg.keyboard.press('ArrowRight');
  await pg.waitForFunction(() => document.getElementById('pv-label').textContent === 'Slide 2 of 6');
  await pg.waitForFunction(() => document.getElementById('notes-text').textContent.startsWith('Lima'));
  await pg.keyboard.press('PageDown');
  await pg.waitForFunction(() => document.getElementById('pv-label').textContent === 'Slide 3 of 6');
  await pg.keyboard.press('ArrowLeft');
  await pg.waitForFunction(() => document.getElementById('pv-label').textContent === 'Slide 2 of 6');
  await pg.keyboard.press('b');
  await pg.waitForSelector('#pv-black[aria-pressed="true"]');
  await shot(pg, 'B3-presenter-view-dark-1366.png');
  await pg.keyboard.press('b');
  await pg.waitForSelector('#pv-black[aria-pressed="false"]');
  assert.deepEqual(w.presses.filter((x) => x.action === 'page').map((x) => x.data.step), [1, 1, -1]);
  assert.deepEqual(w.presses.filter((x) => x.action === 'black').map((x) => x.data.on), [true, false]);
  // Esc leaves; the button is there again.
  await pg.keyboard.press('Escape');
  await pg.waitForSelector('#tv:not(.pv-on)');
  await pg.waitForSelector('#btn-pv:not([hidden])');
  // Never on a narrow window: a phone has no presenter view.
  await pg.setViewportSize({ width: 900, height: 768 });
  await pg.waitForSelector('#btn-pv', { state: 'hidden' });
});

test('the presenter view on a big laptop at 1920 x 1080 and a tablet at 1024 x 768: one screen each', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page: pg } = await openPhone(t, { notes: TALK_NOTES, talk: { min: 10, startedAt: 0 } }, { width: 1920, height: 1080 });
  await sendTalk(pg);
  await pg.click('#btn-pv');
  await pg.waitForSelector('#tv.pv-on');
  await pg.waitForFunction(() => document.getElementById('notes-text').textContent.startsWith('Good evening'));
  await pg.waitForFunction(() => document.querySelector('#ctl-pdf .slide-now canvas').width > 1100);
  await shot(pg, 'B4-presenter-view-1920.png');
  await pg.setViewportSize({ width: 1024, height: 768 });
  await pg.waitForTimeout(300);
  assert.deepEqual(await pg.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]), [1024, 768]);
  await shot(pg, 'B5-presenter-view-1024.png');
});

test('the check on the phone: the card under the timer once the slides are up (made in the cloud, so fonts are said)', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page: pg, w } = await openPhone(t, { notes: TALK_NOTES });
  await sendTalk(pg);
  await pg.waitForSelector('#pdf-check:not([hidden])');
  assert.equal(await pg.textContent('#pdf-check-head'), '6 slides ready');
  const lines = await pg.locator('#pdf-check-list li').allInnerTexts();
  assert.equal(lines.length, 4);
  assert.match(lines[0], /^Slide 2 has a video inside the PowerPoint/);
  assert.match(lines[3], /Montserrat/);
  await shot(pg, 'D1-check-phone-390.png');
  // Only the file itself went up (scrambled): nothing else was sent for the check.
  assert.deepEqual(w.requests.filter((r) => r.startsWith('POST') || r.startsWith('PUT')).map((r) => r.replace(/c[a-z0-9]{16}/, 'ID')), ['POST /v1/cast/convert', 'PUT /v1/cast/convert/ID/0', 'POST /v1/cast/convert/ID/start', 'POST /v1/cast/press']);
  await pg.click('#pdf-check-ok');
  await pg.waitForSelector('#pdf-check', { state: 'hidden' });
});

/* ── The desk (the lobby computer's Cast control) against a stand-in Worker ── */

const DESK_PLAN = R.sanitizePlan({ rev: 2, sections: [{ id: R.PLAN_FIRST_SECTION, title: 'Plan', entries: [
  { id: 'bentry00001', item: { id: 'bentry00001', kind: 'text', text: 'Welcome, everyone!' } },
] }] });

function deskStandIn(o = {}) {
  const w = { plan: structuredClone(o.plan || DESK_PLAN), stage: R.sanitizeStage(o.stage || null), presses: [], uploads: [], requests: [], invites: o.invites || [] };
  const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  let files = 0;
  w.handle = async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '');
    const m = req.method();
    w.requests.push(`${m} ${p}`);
    if (m === 'GET' && p === '/v1/cast/desk/state') return json(route, 200, { rev: 1, stage: w.stage, now: null, screenOnline: true, serverNow: Date.now(), code: '482913', presenter: false, house: { line: '' }, plan: w.plan, ...(w.ready ? { ready: w.ready } : {}) });
    if (m === 'POST' && p === '/v1/cast/desk/press') {
      const body = req.postDataJSON();
      w.presses.push(body);
      if (body.action === 'black') w.stage = R.sanitizeStage({ ...w.stage, rev: (w.stage.rev || 0) + 1, black: body.data.on === true });
      return json(route, 200, { ok: true, screenOnline: true });
    }
    if (m === 'PUT' && p === '/v1/cast/desk/plan') {
      const { sections } = R.cleanPlanSections(req.postDataJSON().sections);
      w.plan = R.sanitizePlan({ ...w.plan, rev: w.plan.rev + 1, sections });
      return json(route, 200, { ok: true, plan: w.plan });
    }
    if (m === 'POST' && p === '/v1/cast/desk/files') { files += 1; w.uploads.push(req.postDataJSON()); return json(route, 200, { ok: true, id: `fupload${String(files).padStart(10, '0')}`, parts: 1, partBytes: 1 << 24 }); }
    const part = /^\/v1\/cast\/desk\/files\/(f[a-z0-9]+)\/(\d+|done)$/.exec(p);
    if (part && m === 'PUT') return json(route, 200, { ok: true });
    if (part && m === 'POST') { const up = w.uploads.at(-1); return json(route, 200, { ok: true, id: part[1], kind: 'pdf', type: up.type, bytes: up.bytes, name: up.name }); }
    if (m === 'GET' && p === '/v1/cast/desk/slides') return json(route, 200, { ok: true, index: { decks: [], bytes: 0, max: 1e9 } });
    if (w.extra) { const done = await w.extra(route, m, p, json, req); if (done !== false) return; }
    return json(route, 404, { ok: false, error: `stand-in: no ${m} ${p}` });
  };
  return w;
}

async function openDesk(t, o = {}, viewport = { width: 1920, height: 1080 }) {
  const pg = await browser.newPage({ viewport, reducedMotion: 'reduce' });
  const errors = [];
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_|i\.ytimg|cdnjs/.test(m.text())) errors.push(m.text()); });
  const w = deskStandIn(o);
  if (o.extra) w.extra = o.extra(w);
  await pg.route(`${origin}/api/**`, w.handle);
  await pg.route('https://**', (r) => r.fulfill({ status: 404, body: '' }));
  await pg.addInitScript(({ base, host }) => {
    window.castBase = base;
    window.castDeskTuning = { pollMs: 300 };
    const pdf = new TextEncoder().encode('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
    window.__clicker = { on: false, listeners: [], calls: [] };
    window.awanaCastHost = {
      session: async () => `v1.1.1.${'a'.repeat(32)}`,
      ...(host.convert ? { convertSlides: async () => ({ ok: true, pdf }) } : {}),
      ...(host.clicker ? {
        clicker: async (on) => { window.__clicker.calls.push(on); window.__clicker.on = on === true; return { ok: true, on: on === true }; },
        onClicker: (fn) => { window.__clicker.listeners.push(fn); },
      } : {}),
    };
  }, { base: `${origin}/api`, host: { convert: o.convert !== false, clicker: Boolean(o.clicker) } });
  await pg.goto(`${origin}/desk/`);
  await pg.waitForSelector('#plan-list .pl-row');
  t.after(async () => {
    await pg.close();
    assert.deepEqual(errors, [], 'the page logged no errors');
  });
  return { page: pg, w };
}

test('the check at the desk: Add → PowerPoint made by this computer\'s own PowerPoint, so fonts are not mentioned', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page: pg } = await openDesk(t);
  await pg.click('#btn-add');
  await pg.locator('.tiles .tile', { hasText: 'PowerPoint' }).click();
  await pg.waitForSelector('#add-foot:not([hidden])');
  const chooser = pg.waitForEvent('filechooser');
  await pg.click('#add-go');
  await (await chooser).setFiles({ name: 'Mission trip to Peru.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer: Buffer.from(TALK_PPTX()) });
  await pg.waitForSelector('#pdf-check:not([hidden])', { timeout: 15000 });
  await pg.waitForSelector('#add-dlg', { state: 'hidden' });
  const lines = await pg.locator('#pdf-check-list li').allInnerTexts();
  assert.equal(lines.length, 3);
  assert.equal(lines.some((l) => /font/i.test(l)), false, 'the lobby computer\'s PowerPoint has the fonts');
  await shot(pg, 'D2-check-desk-1920.png');
  await pg.setViewportSize({ width: 1366, height: 768 });
  await shot(pg, 'D3-check-desk-1366.png');
});

/* ── C. Clicker mode (the desk; the app's side is printer/electron-app/test/cast-clicker.test.cjs) ── */

test('clicker mode at the desk: only with the app\'s bridge; the clicker\'s presses are the page\'s own Next / Back / Black; Esc stops', () => {
  const desk = read('cast', 'desk', 'desk.js');
  assert.match(desk, /const canClick = Boolean\(clickerHost && typeof clickerHost\.clicker === 'function' && typeof clickerHost\.onClicker === 'function'\);/);
  assert.match(desk, /if \(press === 'next'\) step\(1\);\n\s*else if \(press === 'back'\) step\(-1\);\n\s*else if \(press === 'black'\) hit\(\$\('btn-black'\)\);/);
  assert.match(desk, /window\.addEventListener\('pagehide', \(\) => \{ if \(clickerOn && canClick\) clickerHost\.clicker\(false\); \}\);/);
  const html = read('cast', 'desk', 'index.html');
  assert.match(html, /id="more-clicker" hidden>.*<b>Clicker mode<\/b>/);
  assert.match(html, /<p class="quietline clicker-hint" id="clicker-hint" hidden>/);
  assert.match(html, /<section class="clicker-view" id="clicker-view"/);
});

test('clicker mode at the desk: More → Clicker mode, a calm full window; the clicker steps the plan; Esc gives the keys back', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const plan = R.sanitizePlan({ rev: 2, sections: [{ id: R.PLAN_FIRST_SECTION, title: 'Plan', entries: [
    { id: 'bentry00001', item: { id: 'bentry00001', kind: 'text', text: 'Welcome, everyone!' } },
    { id: 'bentry00002', item: { id: 'bentry00002', kind: 'timer', seconds: 300, title: 'Mission trip to Peru starts in' } },
  ] }] });
  const shows = [];
  const { page: pg, w } = await openDesk(t, {
    clicker: true,
    plan,
    extra: (w0) => async (route, m, p, json, req) => {
      if (m === 'POST' && p === '/v1/cast/desk/plan/show') {
        const body = req.postDataJSON();
        shows.push(body);
        const all = R.planEntries(w0.plan);
        const at = all.findIndex((e) => e.id === w0.plan.on);
        const i = body.next ? at + 1 : body.prev ? at - 1 : all.findIndex((e) => e.id === body.id);
        if (i < 0 || i >= all.length) return json(route, 409, { ok: false, error: 'That was the last thing in the plan.', reason: 'end' });
        w0.stage = R.sanitizeStage({ rev: (w0.stage.rev || 0) + 1, show: { button: { ...all[i].item, id: 'bshown00001' }, at: Date.now(), page: 1 } });
        w0.plan = R.sanitizePlan({ ...w0.plan, on: all[i].id, button: 'bshown00001' });
        return json(route, 200, { ok: true, plan: w0.plan, screenOnline: true });
      }
      return false;
    },
  });
  await pg.waitForSelector('#clicker-hint:not([hidden])');
  await pg.click('#btn-more');
  await pg.click('#more-clicker');
  await pg.waitForSelector('#clicker-view:not([hidden])');
  assert.deepEqual(await pg.evaluate(() => window.__clicker.calls), [true]);
  assert.equal(await pg.textContent('#clicker-next'), 'Next: Welcome, everyone!');
  await shot(pg, 'C1-clicker-mode-1920.png');
  // The app hands a press back: the page's own Next.
  await pg.evaluate(() => window.__clicker.listeners.forEach((fn) => fn('next')));
  await pg.waitForFunction(() => document.getElementById('clicker-next').textContent === 'Next: Mission trip to Peru starts in');
  assert.deepEqual(shows, [{ next: true }]);
  await pg.evaluate(() => window.__clicker.listeners.forEach((fn) => fn('black')));
  await pg.waitForSelector('#clicker-view[data-black="true"]');
  assert.deepEqual(w.presses.map((x) => x.action), ['black']);
  await pg.setViewportSize({ width: 1366, height: 768 });
  await shot(pg, 'C2-clicker-mode-black-1366.png');
  // Esc stops it, and the keys go back to the computer.
  await pg.keyboard.press('Escape');
  await pg.waitForSelector('#clicker-view', { state: 'hidden' });
  assert.deepEqual(await pg.evaluate(() => window.__clicker.calls), [true, false]);
  // Pressed after it stopped: nothing happens.
  await pg.evaluate(() => window.__clicker.listeners.forEach((fn) => fn('next')));
  await pg.waitForTimeout(300);
  assert.equal(shows.length, 1);
  await shot(pg, 'C3-desk-clicker-hint-1366.png');
});

test('clicker mode is not offered without the app\'s bridge (an older KVBC Awana, a plain browser)', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page: pg } = await openDesk(t);
  assert.equal(await pg.isHidden('#clicker-hint'), true);
  await pg.click('#btn-more');
  assert.equal(await pg.isHidden('#more-clicker'), true);
});

/* ── E. Invite a presenter (and rehearse) ── */

const TOKEN = `i${'k7'.repeat(16)}`;

test('invites: the link, the email (the helper\'s own mail app), the dates and words', () => {
  assert.equal(inviteLink(TOKEN), `https://cast.kvbchurch.org/#invite=${TOKEN}`);
  assert.equal(inviteFromHash(`#invite=${TOKEN}`), TOKEN);
  assert.equal(inviteFromHash('#invite=short'), '');
  assert.equal(inviteFromHash(`#code=123456&invite=${TOKEN}`), TOKEN);
  assert.equal(nextSunday('2026-12-02'), '2026-12-06');
  assert.equal(nextSunday('2026-12-06'), '2026-12-06', 'a Sunday is its own');
  assert.equal(dateWords('2026-12-06'), 'Sunday, December 6');
  const mail = inviteMail({ name: 'Mark Jones', date: '2026-12-06', link: inviteLink(TOKEN) });
  assert.match(mail, /^mailto:\?subject=/);
  assert.match(decodeURIComponent(mail), /Hi Mark,[\s\S]*Sunday, December 6[\s\S]*#invite=/);
  assert.deepEqual(inviteRowWords({ name: 'Mark Jones', date: '2026-12-06', items: 3, files: 2, bytes: 34 * 1048576 }, '2026-12-02'), { title: 'Mark Jones', sub: 'Sunday, December 6 · 3 things sent · 34 MB' });
  assert.equal(inviteRowWords({ name: 'Ruth', date: '2026-12-02', items: 0, files: 0, bytes: 0 }, '2026-12-02').sub, 'Tonight · Nothing sent yet');
  assert.equal(invitesSpaceWords({ bytes: 34 * 1048576, max: 500 * 1048576, invites: [{}, {}], liveMax: 5 }), '34 MB of 500 MB used by invites · 2 of 5 open');
  assert.equal(mbWords(800 * 1024), '800 KB');
  assert.deepEqual(inviteHeadWords({ name: 'Mark Jones', date: '2026-12-06', today: '2026-12-02' }).title, 'Get ready for Sunday, Mark');
  assert.match(inviteHeadWords({ name: 'Mark Jones', date: '2026-12-06', today: '2026-12-06' }).title, /today, Mark/);
  // This device's copy: the token and the keys to their own notes, nothing else.
  assert.equal(INVITE_KEY, 'awanaCastInvite.v1');
  assert.deepEqual(inviteSaved(JSON.stringify({ token: TOKEN, notes: { fslides00000000001: 'k'.repeat(43), bad: 'x' }, name: 'kept?' })), { token: TOKEN, notes: { fslides00000000001: 'k'.repeat(43) } });
  assert.equal(inviteSaved('{"token":"nope"}'), null);
  // The rehearsal's steps: every slide of a PDF, then each other thing.
  const items = [{ id: 'b1', kind: 'pdf', file: 'f1' }, { id: 'b2', kind: 'clip', file: 'f2' }, { id: 'b3', kind: 'video' }];
  assert.deepEqual(rehearsalSteps(items, { f1: 3 }), [{ item: 0, page: 1 }, { item: 0, page: 2 }, { item: 0, page: 3 }, { item: 1, page: 1 }, { item: 2, page: 1 }]);
  assert.equal(rehearsalSteps(items, {}).length, 3, 'a PDF not read yet is one step');
});

test('invites on the pages: localStorage holds the invite (and the connection, 8 hours at most); the rehearsal is local; the desk makes and cancels', () => {
  const inviteJs = read('cast', 'invite.js');
  assert.match(inviteJs, /localStorage\.setItem\(INVITE_KEY, JSON\.stringify\(v\)\)/);
  assert.doesNotMatch(read('cast', 'controls.js') + presentJs, /localStorage\./, 'nothing else on the presenter page uses localStorage');
  assert.doesNotMatch(appJs, /localStorage\.\w+\((?!TOKEN_KEY)/, 'but its own connection (cast.test.mjs, castReturn.test.mjs)');
  assert.match(inviteJs, /history\.replaceState\(null, '', location\.pathname \+ location\.search\)/);
  assert.doesNotMatch(inviteJs, /console\./);
  // The rehearsal reads only the invite's own files: it never presses, never sends to the TV.
  const rehearsal = inviteJs.slice(inviteJs.indexOf('/* ── The rehearsal'), inviteJs.indexOf('/* ── On the night'));
  assert.doesNotMatch(rehearsal, /\/v1\/cast\/(press|plan|pointer)/);
  assert.match(rehearsal, /\/v1\/cast\/invite\/files\//);
  const desk = read('cast', 'desk', 'desk.js');
  assert.match(desk, /ui\.request\('\/v1\/cast\/invites', \{ method: 'POST', body: \{ name, date \} \}\)/);
  assert.match(desk, /\$\('inv-mail'\)\.href = inviteMail\(/);
  assert.match(read('build.mjs'), /'pptxcheck\.js', 'invite\.js'\]\) cpSync/);
});

/** A stand-in Worker for an invite holder (and, on the night, the presenter's routes). */
function inviteStandIn(o = {}) {
  const w = {
    invite: { name: 'Mark Jones', date: o.date || '2026-12-06', expiresAt: Date.now() + 5 * 86400000, today: o.today || '2026-12-02', section: 'bsecinvite01', items: o.items || [], bytes: 0 },
    requests: [], key: '', ended: o.ended || '', stage: R.sanitizeStage(null), presses: [], starts: [],
  };
  const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  let n = 0;
  const view = () => ({ ok: true, invite: w.invite, limits: { files: 6, items: 10, bytes: 250 * 1048576 } });
  w.handle = async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname.replace(/^\/api/, '');
    const m = req.method();
    const h = req.headers();
    w.requests.push(`${m} ${p}${h['x-cast-invite'] === TOKEN ? ' [invite]' : ''}${h['x-cast-token'] ? ' [token]' : ''}`);
    if (p.startsWith('/v1/cast/invite') && w.ended) return json(route, 401, { ok: false, reason: w.ended, error: w.ended === 'revoked' ? 'This invite was cancelled by the church. If you still plan to present, ask them for a new link.' : 'This invite link has ended or is not complete. Ask the church for a new one.' });
    if (p.startsWith('/v1/cast/invite') && h['x-cast-invite'] !== TOKEN) return json(route, 401, { ok: false, reason: 'invite' });
    if (m === 'GET' && p === '/v1/cast/invite') return json(route, 200, view());
    if (m === 'POST' && p === '/v1/cast/invite/files') { n += 1; w.upload = req.postDataJSON(); return json(route, 200, { ok: true, id: `finvite${String(n).padStart(10, '0')}`, parts: 1, partBytes: 1 << 24 }); }
    if (m === 'PUT' && /^\/v1\/cast\/invite\/files\/f[a-z0-9]+\/\d+$/.test(p)) return json(route, 200, { ok: true });
    const done = /^\/v1\/cast\/invite\/files\/(f[a-z0-9]+)\/done$/.exec(p);
    if (m === 'POST' && done) {
      const kind = /^image/.test(w.upload.type) ? 'image' : /^video/.test(w.upload.type) ? 'clip' : 'pdf';
      w.invite.items.push({ id: `bitem${String(w.invite.items.length + 1).padStart(6, '0')}`, kind, title: w.upload.name.replace(/\.[a-z0-9]+$/i, ''), file: done[1], type: w.upload.type, bytes: w.upload.bytes });
      w.invite.bytes += w.upload.bytes;
      return json(route, 200, view());
    }
    if (m === 'POST' && p === '/v1/cast/invite/items') {
      const item = req.postDataJSON().item;
      w.invite.items.push({ id: `bitem${String(w.invite.items.length + 1).padStart(6, '0')}`, kind: item.kind, title: item.title, youtube: item.youtube, bytes: 0 });
      return json(route, 200, view());
    }
    const del = /^\/v1\/cast\/invite\/items\/(b[a-z0-9]+)$/.exec(p);
    if (m === 'DELETE' && del) { w.invite.items = w.invite.items.filter((x) => x.id !== del[1]); return json(route, 200, view()); }
    if (m === 'POST' && p === '/v1/cast/invite/convert') return json(route, 200, { ok: true, id: 'cinvite000000001x', parts: 1, partBytes: 1 << 24 });
    if (m === 'PUT' && /^\/v1\/cast\/invite\/convert\/c[a-z0-9]+\/\d+$/.test(p)) return json(route, 200, { ok: true });
    if (m === 'POST' && /^\/v1\/cast\/invite\/convert\/c[a-z0-9]+\/start$/.test(p)) { w.key = req.postDataJSON().key; return json(route, 200, { ok: true, status: 'converting', where: 'cloud' }); }
    if (m === 'GET' && /^\/v1\/cast\/invite\/convert\/c[a-z0-9]+$/.test(p)) {
      if (!w.invite.items.some((x) => x.file === SLIDES_FILE)) { w.invite.items.unshift({ id: 'bitem000000', kind: 'pdf', title: 'Mission trip to Peru', file: SLIDES_FILE, type: 'application/pdf', bytes: 812345 }); w.invite.bytes += 812345; }
      return json(route, 200, { ok: true, status: 'done', notes: true, file: { id: SLIDES_FILE, kind: 'pdf', type: 'application/pdf', bytes: 812345 } });
    }
    const file = /^\/v1\/cast\/(?:invite\/)?files\/(f[a-z0-9]+)(\/notes)?$/.exec(p);
    if (m === 'GET' && file && file[2]) {
      if (!w.key) return json(route, 404, { ok: false });
      const k = await crypto.subtle.importKey('raw', Buffer.from(w.key, 'base64url'), 'AES-GCM', false, ['encrypt']);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(JSON.stringify({ v: 1, notes: TALK_NOTES }))));
      return route.fulfill({ status: 200, contentType: 'application/octet-stream', body: Buffer.concat([Buffer.from(iv), Buffer.from(ct)]) });
    }
    if (m === 'GET' && file) {
      const it = w.invite.items.find((x) => x.file === file[1]);
      if (it && it.kind === 'image') return route.fulfill({ status: 200, contentType: 'image/png', body: readFileSync(path.join(CAST, 'church', 'kvbc-logo.png')) });
      return route.fulfill({ status: 200, contentType: 'application/pdf', body: Buffer.from('%PDF-1.4\n%%EOF\n') });
    }
    // On the night: the presenter's routes.
    if (m === 'GET' && p === '/v1/cast/state') return json(route, 200, { rev: 1, stage: w.stage, now: w.stage.show ? { view: 'pdf', button: w.stage.show.button.id, page: 1, pages: 6 } : null, screenOnline: true, serverNow: Date.now(), plan: R.sanitizePlan(null) });
    if (m === 'POST' && p === '/v1/cast/invite/start') {
      w.starts.push([h['x-cast-invite'] === TOKEN, Boolean(h['x-cast-token'])]);
      w.stage = R.sanitizeStage({ rev: 2, show: { button: { ...pdfItem(), title: 'Mission trip to Peru' }, at: Date.now(), page: 1 } });
      return json(route, 200, { ok: true, screenOnline: true });
    }
    if (m === 'POST' && p === '/v1/cast/press') { w.presses.push(req.postDataJSON()); return json(route, 200, { ok: true }); }
    return json(route, 404, { ok: false, error: `stand-in: no ${m} ${p}` });
  };
  return w;
}

/** The presenter's page opened from the invite link (or with it on this device, `joined` = the night). */
async function openInvite(t, o = {}, viewport = { width: 390, height: 844 }) {
  const pg = await browser.newPage({ viewport, deviceScaleFactor: viewport.width < 600 ? 2 : 1, reducedMotion: 'reduce' });
  const errors = [];
  pg.on('pageerror', (e) => errors.push(String(e)));
  pg.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_|i\.ytimg|cdnjs/.test(m.text())) errors.push(m.text()); });
  const w = inviteStandIn(o);
  await pg.route(`${origin}/api/**`, w.handle);
  await pg.route('https://**', (r) => r.fulfill({ status: 404, body: '' }));
  await pg.addInitScript(fakePdfLib);
  await pg.addInitScript(({ base, joined, saved, talk }) => {
    window.castBase = base;
    window.castTuning = { pollMs: 300 };
    if (joined) localStorage.setItem('awanaCastToken.v1', JSON.stringify({ token: `t${'a'.repeat(30)}`, until: Date.now() + 3600000 }));
    if (saved && !localStorage.getItem('awanaCastInvite.v1')) localStorage.setItem('awanaCastInvite.v1', JSON.stringify(saved));
    if (talk && !sessionStorage.getItem('awanaCastTalk.v1')) sessionStorage.setItem('awanaCastTalk.v1', JSON.stringify(talk));
  }, { base: `${origin}/api`, joined: Boolean(o.joined), saved: o.saved || null, talk: o.talk || null });
  await pg.goto(`${origin}/${o.saved ? '' : `#invite=${TOKEN}`}`);
  t.after(async () => {
    await pg.close();
    assert.deepEqual(errors, [], 'the page logged no errors');
  });
  return { page: pg, w };
}

test('the invite page: the link is kept on this device and leaves the address; send slides (checked), a video, photos and a YouTube link; remove', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page: pg, w } = await openInvite(t);
  await pg.waitForSelector('#invite:not([hidden])');
  await pg.waitForFunction(() => document.getElementById('iv-title').textContent === 'Get ready for Sunday, Mark');
  assert.equal(await pg.evaluate(() => location.hash), '', 'the token left the address bar');
  assert.equal(JSON.parse(await pg.evaluate(() => localStorage.getItem('awanaCastInvite.v1'))).token, TOKEN);
  assert.equal(await pg.textContent('#iv-when'), 'Sunday, December 6');
  assert.equal(await pg.isDisabled('#iv-rehearse'), true, 'nothing to rehearse yet');
  await shot(pg, 'E3-invite-page-empty-390.png', { fullPage: true });
  // The PowerPoint: made into slides, its report shown.
  await pg.setInputFiles('#iv-slides-input', { name: 'Mission trip to Peru.pptx', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer: Buffer.from(TALK_PPTX()) });
  await pg.waitForSelector('#iv-check:not([hidden])', { timeout: 15000 });
  assert.equal(await pg.textContent('#iv-check-head'), '6 slides ready');
  assert.ok(JSON.parse(await pg.evaluate(() => localStorage.getItem('awanaCastInvite.v1'))).notes[SLIDES_FILE], 'the key to their own notes, on this device');
  // A photo and a YouTube link.
  await pg.setInputFiles('#iv-pic-input', { name: 'The village school.png', mimeType: 'image/png', buffer: readFileSync(path.join(CAST, 'church', 'kvbc-logo.png')) });
  await pg.waitForFunction(() => document.querySelectorAll('#iv-list li').length === 2);
  await pg.fill('#iv-yt-link', 'https://youtu.be/dQw4w9WgXcQ');
  await pg.click('#iv-yt-form button[type="submit"]');
  await pg.waitForFunction(() => document.querySelectorAll('#iv-list li').length === 3);
  assert.deepEqual(await pg.locator('#iv-list li b').allInnerTexts(), ['Mission trip to Peru', 'The village school', 'YouTube video']);
  assert.equal(await pg.isDisabled('#iv-rehearse'), false);
  await shot(pg, 'E4-invite-page-sent-390.png', { fullPage: true });
  await pg.setViewportSize({ width: 1366, height: 768 });
  await shot(pg, 'E5-invite-page-sent-1366.png', { fullPage: true });
  // Remove asks a second tap.
  const rm = pg.locator('#iv-list li', { hasText: 'YouTube video' }).locator('button');
  await rm.click();
  assert.equal(w.invite.items.length, 3);
  await rm.click();
  await pg.waitForFunction(() => document.querySelectorAll('#iv-list li').length === 2);
  // Every call carried the invite, never a presenter token; nothing went to the TV.
  assert.ok(w.requests.every((r) => r.includes('[invite]') && !r.includes('[token]')), w.requests.join('\n'));
  assert.equal(w.presses.length, 0);
});

test('the rehearsal: the slides as the TV draws them, the next one, notes, My time, arrow keys into the next thing; nothing on the TV', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const items = [
    { id: 'bitem000000', kind: 'pdf', title: 'Mission trip to Peru', file: SLIDES_FILE, type: 'application/pdf', bytes: 812345 },
    { id: 'bitem000001', kind: 'image', title: 'The village school', file: 'fvillage000000001', type: 'image/png', bytes: 40000 },
  ];
  const { page: pg, w } = await openInvite(t, { items, saved: { token: TOKEN, notes: { [SLIDES_FILE]: Buffer.from(new Uint8Array(32).fill(9)).toString('base64url') } }, talk: { min: 15, startedAt: 0 } }, { width: 1366, height: 768 });
  w.key = Buffer.from(new Uint8Array(32).fill(9)).toString('base64url');
  await pg.waitForSelector('#invite:not([hidden])');
  // Count the object URLs the rehearsal makes and revokes (CAST-BUG-05).
  await pg.evaluate(() => {
    window.__urls = { made: 0, revoked: 0 };
    const make = URL.createObjectURL.bind(URL), drop = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (b) => { window.__urls.made += 1; return make(b); };
    URL.revokeObjectURL = (u) => { window.__urls.revoked += 1; return drop(u); };
  });
  await pg.click('#iv-rehearse');
  await pg.waitForSelector('#rehearse:not([hidden])');
  await pg.waitForFunction(() => document.getElementById('rh-label').textContent === 'Mission trip to Peru · slide 1 of 6');
  await pg.waitForFunction(() => document.getElementById('rh-notes-text').textContent.startsWith('Good evening'));
  await pg.waitForSelector('#rehearse .talk[data-started="true"]');
  await pg.waitForFunction(() => document.querySelector('#rh-slides .slide-now canvas').width > 700);
  const room = await pg.evaluate(() => { const r = document.getElementById('rehearse'); return [r.scrollWidth, r.scrollHeight]; });
  assert.deepEqual(room, [1366, 768], 'one screen');
  await shot(pg, 'E6-rehearsal-1366.png');
  for (let i = 0; i < 5; i += 1) await pg.keyboard.press('ArrowRight');
  await pg.waitForFunction(() => document.getElementById('rh-label').textContent === 'Mission trip to Peru · slide 6 of 6');
  assert.match(await pg.textContent('#rh-next-words'), /^Next: The village school$/);
  const beforePhoto = await pg.evaluate(() => ({ ...window.__urls }));
  await pg.keyboard.press('PageDown');
  await pg.waitForFunction(() => document.getElementById('rh-label').textContent.startsWith('The village school'));
  await pg.waitForSelector('#rh-media img');
  assert.equal((await pg.evaluate(() => window.__urls.made)) - beforePhoto.made, 1, 'the photo is read as one object URL');
  assert.equal(await pg.textContent('#rh-next-words'), 'The end');
  await shot(pg, 'E7-rehearsal-photo-1366.png');
  await pg.keyboard.press('ArrowLeft');
  await pg.waitForFunction(() => document.getElementById('rh-label').textContent === 'Mission trip to Peru · slide 6 of 6');
  // Leaving the photo for a slide revokes its URL, so nothing made stays unrevoked.
  assert.deepEqual(await pg.evaluate(() => window.__urls.revoked - window.__urls.made), 0, 'the photo\'s URL is revoked when its item is replaced');
  await pg.keyboard.press('PageDown');
  await pg.waitForSelector('#rh-media img');
  await pg.keyboard.press('Escape');
  await pg.waitForSelector('#rehearse', { state: 'hidden' });
  assert.deepEqual(await pg.evaluate(() => window.__urls.revoked - window.__urls.made), 0, 'leaving the rehearsal revokes the URL still on screen');
  assert.equal(JSON.parse(await pg.evaluate(() => sessionStorage.getItem('awanaCastTalk.v1'))).startedAt, 0, 'the timer waits again for the night');
  // A phone: the same rehearsal, stacked.
  await pg.setViewportSize({ width: 390, height: 844 });
  await pg.click('#iv-rehearse');
  await pg.waitForFunction(() => document.getElementById('rh-label').textContent === 'Mission trip to Peru · slide 1 of 6');
  await pg.waitForFunction(() => document.getElementById('rh-notes-text').textContent.startsWith('Good evening'));
  await shot(pg, 'E8-rehearsal-390.png');
  // Local only: never a press, never the plan, never a presenter token.
  assert.ok(!w.requests.some((r) => /\/v1\/cast\/(press|plan|state|pointer)/.test(r) || r.includes('[token]')), w.requests.join('\n'));
});

test('on the night: connected from the same browser, "Start my presentation" puts their first thing up (the invite and the code together)', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const items = [{ id: 'bitem000000', kind: 'pdf', title: 'Mission trip to Peru', file: SLIDES_FILE, type: 'application/pdf', bytes: 812345 }];
  const { page: pg, w } = await openInvite(t, { items, joined: true, date: '2026-12-06', today: '2026-12-06', saved: { token: TOKEN, notes: {} } });
  await pg.waitForSelector('#my-talk:not([hidden])');
  assert.equal(await pg.textContent('#my-talk-name'), 'Mark Jones · 1 thing ready');
  await shot(pg, 'E9-night-start-390.png');
  await pg.click('#my-talk-start');
  await pg.waitForSelector('#present[data-view="up"]');
  assert.deepEqual(w.starts, [[true, true]]);
  await pg.setViewportSize({ width: 1366, height: 768 });
  await shot(pg, 'E10-night-up-1366.png');
});

test('on the night, not connected yet: the invite page says it is today and leads to the code; a cancelled invite says so calmly', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const { page: pg, w } = await openInvite(t, { date: '2026-12-06', today: '2026-12-06', items: [{ id: 'bitem000001', kind: 'video', title: 'Our song', youtube: 'dQw4w9WgXcQ', bytes: 0 }] });
  await pg.waitForFunction(() => /today, Mark/.test(document.getElementById('iv-title').textContent));
  await shot(pg, 'E11-invite-today-390.png', { fullPage: true });
  await pg.click('#iv-join');
  await pg.waitForSelector('#join:not([hidden])');
  assert.match(await pg.textContent('#join-note'), /Your things are waiting there/);
  assert.equal(await pg.isVisible('#join-invite'), true);
  await pg.click('#join-invite');
  await pg.waitForSelector('#invite:not([hidden])');
  // The church cancelled it: the next read says so, and this device forgets it.
  w.ended = 'revoked';
  await pg.reload();
  await pg.waitForSelector('#join:not([hidden])');
  await pg.waitForFunction(() => /cancelled by the church/.test(document.getElementById('join-note').textContent));
  assert.equal(await pg.evaluate(() => localStorage.getItem('awanaCastInvite.v1')), null);
  assert.equal(await pg.evaluate(() => document.getElementById('join-note').classList.contains('bad')), false, 'calm, never the red of a refusal');
  await shot(pg, 'E12-invite-cancelled-390.png');
});

test('the desk: More → Invite a presenter; the link shown once with Copy and Email it; the list; Cancel asks twice; "Ready" in Coming up', async (t) => {
  if (!browser) { t.skip(why || 'no browser'); return; }
  const invites = [{ id: 'vruthlee00001', name: 'Ruth Lee', date: '2026-12-13', expiresAt: 0, items: 2, files: 2, bytes: 34 * 1048576 }];
  const made = [];
  const revoked = [];
  const { page: pg, w } = await openDesk(t, {
    extra: () => async (route, m, p, json, req) => {
      if (m === 'GET' && p === '/v1/cast/desk/invites') return json(route, 200, { ok: true, invites, bytes: invites.reduce((n, i) => n + i.bytes, 0), max: 500 * 1048576, liveMax: 5, limits: { files: 6, items: 10, bytes: 250 * 1048576 }, today: '2026-12-02' });
      if (m === 'POST' && p === '/v1/cast/desk/invites') {
        const body = req.postDataJSON();
        made.push(body);
        const inv = { id: 'vmarkjones001', name: body.name, date: body.date, expiresAt: 0, items: 0, files: 0, bytes: 0 };
        invites.push(inv);
        return json(route, 200, { ok: true, token: TOKEN, invite: inv });
      }
      const del = /^\/v1\/cast\/desk\/invites\/(v[a-z0-9]+)$/.exec(p);
      if (m === 'DELETE' && del) { revoked.push(del[1]); invites.splice(invites.findIndex((i) => i.id === del[1]), 1); return json(route, 200, { ok: true }); }
      return false;
    },
  });
  await pg.click('#btn-more');
  await pg.click('#more-invite');
  await pg.waitForSelector('#p-invite:not([hidden])');
  await pg.waitForFunction(() => document.querySelectorAll('#inv-list .inv-row').length === 1);
  assert.match(await pg.inputValue('#inv-date'), /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new Date(`${await pg.inputValue('#inv-date')}T12:00:00Z`).getUTCDay(), 0, 'next Sunday by default');
  await pg.fill('#inv-name', 'Mark Jones');
  // Another Sunday still to come (the page takes no date that has passed, so never a fixed one).
  const later = new Date(`${await pg.inputValue('#inv-date')}T12:00:00Z`);
  later.setUTCDate(later.getUTCDate() + 14);
  const day = later.toISOString().slice(0, 10);
  await pg.fill('#inv-date', day);
  await pg.click('#inv-make');
  await pg.waitForSelector('#inv-made:not([hidden])');
  assert.deepEqual(made, [{ name: 'Mark Jones', date: day }]);
  assert.equal(await pg.inputValue('#inv-link'), `https://cast.kvbchurch.org/#invite=${TOKEN}`);
  assert.match(await pg.getAttribute('#inv-mail', 'href'), /^mailto:\?subject=/);
  await pg.waitForFunction(() => document.querySelectorAll('#inv-list .inv-row').length === 2);
  assert.equal(await pg.textContent('#inv-space'), '34 MB of 500 MB used by invites · 2 of 5 open');
  await shot(pg, 'E1-desk-invite-1920.png');
  await pg.setViewportSize({ width: 1366, height: 768 });
  await shot(pg, 'E2-desk-invite-1366.png');
  // Cancel: twice.
  const cancel = pg.locator('.inv-row[data-id="vruthlee00001"] button');
  await cancel.click();
  assert.deepEqual(revoked, []);
  await cancel.click();
  await pg.waitForFunction(() => document.querySelectorAll('#inv-list .inv-row').length === 1);
  assert.deepEqual(revoked, ['vruthlee00001']);
  // The night: the state says who is ready.
  await pg.keyboard.press('Escape');
  w.ready = [{ name: 'Mark Jones', items: 3, section: 'bsecinvite01' }];
  await pg.waitForSelector('#plan-ready:not([hidden])');
  assert.equal(await pg.textContent('#plan-ready'), 'Ready: Mark Jones');
  await pg.setViewportSize({ width: 1920, height: 1080 });
  await shot(pg, 'E13-desk-ready-1920.png');
  // The token went nowhere but the answer that made it: never in a GET the desk made.
  assert.ok(!w.requests.some((r) => r.includes(TOKEN)));
});
