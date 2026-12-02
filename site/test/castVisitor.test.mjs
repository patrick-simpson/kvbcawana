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
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as R from '../../shared/classroomRemote.js';
import { crc32, deflateRawSync } from 'node:zlib';
import { BIG_PPTX_BYTES, checkPptx, checkWords, cloudHasFont, slidesWords } from '../cast/pptxcheck.js';
import { PRESENTER_VIEW_MIN_PX, TALK_KEY, TALK_PICKS, presenterKey, talkFrom, talkMinutes, talkView, talkWarnMs } from '../cast/logic.js';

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

test('the check is local: no request, no package, nothing extra uploaded; .pptx only; both control pages show the card', () => {
  const src = read('cast', 'pptxcheck.js');
  assert.doesNotMatch(src, /fetch\(|import /, 'no network, no imports');
  assert.match(src, /new DecompressionStream\('deflate-raw'\)/);
  const controls = read('cast', 'controls.js');
  assert.match(controls, /startCheck\(choice\.kind === 'pptx' \? file : null\);/);
  assert.match(controls, /\/\\\.pptx\$\/i\.test\(file\.name \|\| ''\)/);
  for (const html of [page, read('cast', 'desk', 'index.html')]) assert.match(html, /<div class="check" id="pdf-check" role="status" hidden>/);
  assert.match(read('build.mjs'), /'present\.js', 'pptxcheck\.js'\]\) cpSync/);
});

/* ── In the browser: the presenter's page against a stand-in Worker ── */

let chromium = null;
try {
  chromium = createRequire(import.meta.url)('playwright').chromium;
} catch { /* no Playwright: the browser tests skip */ }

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

/** The presenter's page, joined (a token in this tab), against the stand-in. */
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
    sessionStorage.setItem('awanaCastToken.v1', `t${'a'.repeat(30)}`);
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
