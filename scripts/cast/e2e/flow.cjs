// The click-through itself: each step drives the pages as a person would and checks
// what the TV, the desk, the phone and the Worker's storage say afterwards.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const { REPO } = require('./lib/worker.cjs');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/* ── Fixtures: a picture, a short video, the PowerPoints ── */

function png(w, h, paint) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const rows = [];
  for (let y = 0; y < h; y += 1) { const r = [0]; for (let x = 0; x < w; x += 1) r.push(...paint(x, y)); rows.push(Buffer.from(r)); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

// An optional richer PowerPoint for the import step. Set CAST_E2E_RICH_PPTX to its path; without it
// the step uses sample.pptx alone (and says so). The repo root comes from this file's own place.
const RICH = process.env.CAST_E2E_RICH_PPTX || '';

function makeFixtures(dir, log) {
  fs.mkdirSync(dir, { recursive: true });
  const pic = path.join(dir, 'table.png');
  if (!fs.existsSync(pic)) {
    fs.writeFileSync(pic, png(800, 500, (x, y) => {
      if (y > 340) return [52, 79, 61];
      const flags = [[52, 79, 61], [201, 85, 61], [216, 168, 64], [58, 100, 160]];
      if (y < 110 && (x % 56) > (y - 30) / 2 && (x % 56) < 56 - (y - 30) / 2 && y > 30) return flags[Math.floor(x / 56) % 4];
      return [238, 227, 215];
    }));
  }
  const mp4 = path.join(dir, 'clip.mp4');
  if (!fs.existsSync(mp4)) {
    // Four seconds of a test card, H.264 + a silent AAC track (the TV plays it muted anyway).
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25:duration=4', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo',
      '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', mp4]);
  }
  const music = path.join(dir, 'music.mp3');
  if (!fs.existsSync(music)) {
    // Twenty seconds of a soft tone (12.1's background music). The harness never plays sound:
    // every window is muted (--mute-audio and setAudioMuted), so this is only ever decoded.
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=44100:duration=20', '-af', 'volume=0.05',
      '-c:a', 'libmp3lame', '-q:a', '7', music]);
  }
  fs.copyFileSync(path.join(REPO, 'scripts', 'cast', 'test', 'sample.pptx'), path.join(dir, 'sample.pptx'));
  if (RICH && !fs.existsSync(RICH)) log(`CAST_E2E_RICH_PPTX points at ${RICH}, which does not exist; running without rich.pptx.`);
  const rich = RICH && fs.existsSync(RICH) ? RICH : '';
  if (rich) fs.copyFileSync(rich, path.join(dir, 'rich.pptx'));
  log('fixtures in', dir, rich ? '(rich.pptx too)' : '(no rich.pptx: set CAST_E2E_RICH_PPTX to add one)');
}

/* ── The run ── */

async function run(ctx) {
  const { log, drive, host, results } = ctx;
  const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok), detail: String(detail) }); log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`); return Boolean(ok); };
  ctx.check = check;
  const page = (name, w, h, part) => {
    const bw = drive.open({ w, h, part, preload: host.PRELOAD, log, name, errors: ctx.errors });
    return drive.pageApi(bw, { shots: ctx.shots, log });
  };
  ctx.page = page;

  // The TV (the Cast window: 1920x1080) and the Cast control desk share the lobby's session.
  const tv = page('tv', 1920, 1080, 'cast-e2e');
  host.wins.tv = tv.bw;
  await tv.load('/screen/');
  const desk = page('desk', 1600, 900, 'cast-e2e');
  host.wins.desk = desk.bw;
  await desk.load('/desk/');
  ctx.tv = tv;
  ctx.desk = desk;

  const steps = [
    ['start', startStep],
    ...STEPS,
  ];
  for (const [name, fn] of steps) {
    if (ctx.only.length && name !== 'start' && !ctx.only.includes(name)) continue;
    log(`── ${name}`);
    try { await fn(ctx); } catch (e) { check(`${name}: ran to the end`, false, e && e.message); try { await ctx.desk.snap(`fail-${name}-desk`); await ctx.tv.snap(`fail-${name}-tv`); } catch { /* */ } }
  }
}

/** Both pages signed in, the room open, the house slide up, the desk showing the code. */
async function startStep(ctx) {
  const { tv, desk, check, api } = ctx;
  await tv.until(`document.getElementById('house') && !document.getElementById('house').hidden`, { ms: 20000, what: 'the TV house slide' }).catch(() => {});
  const code = await desk.until(`(() => { const t = document.getElementById('desk-code').textContent.replace(/\\D/g, ''); return t.length === 6 ? t : ''; })()`, { ms: 20000, what: 'the desk code' });
  ctx.code = code;
  check('start: the desk is signed in and shows the room code', /^\d{6}$/.test(code), code);
  const st = await api('GET', '/v1/cast/desk/state');
  check('start: the Worker has the room open (desk state 200)', st.status === 200 && st.body && st.body.code === code, `status ${st.status}`);
  check('start: the TV is online for the Worker', st.body && st.body.screenOnline === true);
  await tv.snap('00-tv-house');
  await desk.snap('00-desk');
}

/* ── Helpers over the editor ── */

const ED = '#slides-editor';
/** The Worker's copy of a deck. */
async function deckOf(ctx, id) {
  const r = await ctx.api('GET', `/v1/cast/desk/slides/${id}`);
  return r.status === 200 ? r.body.deck : null;
}
async function deckIndex(ctx) {
  const r = await ctx.api('GET', '/v1/cast/desk/slides');
  return r.body;
}
/** Wait until the editor says Saved (and stays saved for a moment). */
async function saved(page, ms = 20000) {
  await wait(300);
  await page.until(`(() => { const s = document.querySelector('${ED} .sl-saved'); return s && s.textContent.trim() === 'Saved' && !s.dataset.state; })()`, { ms, what: 'the editor says Saved' });
}
/** The stage box of an item on the editor's slide (screen px). */
const itemRect = (page, id) => page.rect(`${ED} .sl-stagebox .cs-item[data-item="${id}"]`);
/** More, Slideshows (12.2, the super simple screen: the slideshows wait in the title bar's More). */
async function openSlidesPlace(page) {
  await page.click('#btn-more');
  await page.until(`!document.getElementById('more-menu').hidden`, { what: 'the More menu' });
  await page.click('#more-slides');
  await page.until(`!document.getElementById('slides-lib').hidden`);
}
/** The editor's More (…): one of its items, by its words. */
async function editorMore(page, words) {
  await page.click(`${ED} .sl-top button[aria-label="More"]`);
  await page.until(`Boolean(document.querySelector('.sl-menu'))`, { what: "the editor's More menu" });
  await page.clickText('.sl-menu button', words);
}
/** The editor's full side panel (More options), for the steps that set things there. */
async function moreOptions(page) {
  if (await page.js(`document.getElementById('slides-editor').dataset.more === 'true'`)) return;
  await editorMore(page, 'More options');
  await page.until(`document.getElementById('slides-editor').dataset.more === 'true'`, { what: 'More options open' });
  await wait(300);
}
async function openDeck(page, id, { simple = false } = {}) {
  await openSlidesPlace(page);
  await page.until(`Boolean(document.querySelector('.sl-deck[data-deck="${id}"] .open'))`, { what: `the deck card ${id}` });
  await page.click(`.sl-deck[data-deck="${id}"] .open`);
  await page.until(`Boolean(document.querySelector('${ED} .sl-stagebox .cs-stage'))`, { what: 'the editor open' });
  await wait(600);
  if (!simple) await moreOptions(page);
}
async function closeEditor(page) {
  await page.click(`${ED} .sl-top .back`);
  await page.until(`!document.querySelector('${ED}')`, { what: 'the editor closed' });
}
/** Pick slide n (1-based) in the editor's rail. */
async function pickSlide(page, n) {
  const r = await page.rect(`${ED} .sl-ti:nth-child(${n}) .pick`);
  await page.realClick(r.x, r.y);
  await page.until(`document.querySelector('${ED} .sl-ti:nth-child(${n})').getAttribute('aria-current') === 'true'`);
  await wait(300);
}

/** a. A new slideshow, typed, a picture, moved / resized / snapped, undo / redo, reload: all saved. */
async function authorStep(ctx) {
  const { desk, check } = ctx;
  await openSlidesPlace(desk);
  await desk.snap('a0-slides-empty');
  const beforeIds = new Set((await deckIndex(ctx)).decks.map((d) => d.id));
  const before = beforeIds.size;
  await desk.clickText('#slides-lib button', 'New slideshow');
  await desk.until(`Boolean(document.querySelector('${ED} .sl-stagebox .cs-stage'))`, { what: 'the editor opens on the new slideshow' });
  const idx = await deckIndex(ctx);
  check('a: New slideshow is stored in the Worker at once', idx.decks.length === before + 1, `${idx.decks.length} decks`);
  const deckId = idx.decks.map((d) => d.id).find((id) => !beforeIds.has(id));
  ctx.authored = deckId;
  let deck = await deckOf(ctx, deckId);
  check('a: the new slideshow has one Title slide', deck && deck.slides.length === 1, deck && `${deck.slides.length} slides, ${deck.slides[0].items.length} items`);

  // The title: typed into the top bar's box.
  const t = await desk.rect(`${ED} .sl-title input`);
  await desk.realClick(t.x, t.y, { count: 1 });
  await desk.js(`document.querySelector('${ED} .sl-title input').select()`);
  await desk.type('Store Night E2E');
  await desk.sendKey('Enter');

  // The slide's title text: double-click, select all, type.
  const titleItem = deck.slides[0].items.find((i) => i.kind === 'text' && i.size >= 120);
  let r = await itemRect(desk, titleItem.id);
  await desk.realClick(r.x, r.y, { count: 2 });
  await desk.until(`Boolean(document.querySelector('${ED} .cs-text-body[contenteditable="true"]'))`, { what: 'typing in the title box' });
  await desk.js(`(() => { const b = document.querySelector('${ED} .cs-text-body[contenteditable="true"]'); const r = document.createRange(); r.selectNodeContents(b); getSelection().removeAllRanges(); getSelection().addRange(r); })()`);
  await desk.type('Welcome, families!');
  await desk.snap('a1-editor-typing');
  await desk.sendKey('Escape');
  await saved(desk);
  deck = await deckOf(ctx, deckId);
  const words = deck.slides[0].items.find((i) => i.id === titleItem.id).paragraphs.map((p) => p.runs.map((x) => x.text).join('')).join('\n');
  check('a: the typed title is saved', deck.title === 'Store Night E2E', deck.title);
  check('a: the typed words are saved as plain runs', words === 'Welcome, families!', JSON.stringify(words));

  // A picture from this computer (the file picker answered by the harness).
  await desk.queueFiles({ name: 'table.png', type: 'image/png' });
  await desk.clickText(`${ED} .sl-top button`, 'Picture');
  await desk.until(`Boolean(document.querySelector('${ED} .sl-stagebox .cs-item[data-kind="image"] img[src]'))`, { ms: 30000, what: 'the picture on the slide' });
  await saved(desk);
  deck = await deckOf(ctx, deckId);
  let img = deck.slides[0].items.find((i) => i.kind === 'image');
  check('a: the picture is uploaded as an asset and placed', img && /^a[a-z0-9]+$/.test(img.asset), img && img.asset);
  const asset = img && await ctx.api('GET', `/v1/cast/desk/slides/assets/${img.asset}`);
  check('a: the picture\'s bytes read back from the Worker', asset && asset.status === 200);

  // Move it: away, then back so its centre lands a few screen pixels off the slide's
  // middle across: it snaps there (up and down it may snap to the title's middle instead).
  const stage = await desk.rect(`${ED} .sl-stagebox`);
  const scale = stage.w / 1920;
  r = await itemRect(desk, img.id);
  await desk.realDrag({ x: r.x, y: r.y }, { x: r.x - 120, y: r.y + 30 }, { steps: 6 });
  await wait(200);
  const away = await desk.js(`(() => { const b = document.querySelector('${ED} .sl-stagebox .cs-item[data-item="${img.id}"]'); return { x: parseFloat(b.style.left), y: parseFloat(b.style.top) }; })()`);
  r = await itemRect(desk, img.id);
  await desk.realDrag({ x: r.x, y: r.y }, { x: stage.l + 960 * scale + 3, y: r.y - 25 }, { steps: 12 });
  await wait(300);
  const moved = await desk.js(`(() => { const b = document.querySelector('${ED} .sl-stagebox .cs-item[data-item="${img.id}"]'); return { x: parseFloat(b.style.left), y: parseFloat(b.style.top), w: parseFloat(b.style.width), h: parseFloat(b.style.height) }; })()`);
  check('a: dragging a picture near the middle snaps it to the middle', Math.abs(moved.x + moved.w / 2 - 960) <= 0.5 && away.x < img.x - 100, JSON.stringify({ away, moved }));
  // Resize from the south-east handle.
  const hd = await desk.rect(`${ED} .sl-ov .sl-hd[data-h="se"]`);
  await desk.realDrag({ x: hd.x, y: hd.y }, { x: hd.x + 80, y: hd.y + 40 }, { steps: 8 });
  await wait(300);
  const sized = await desk.js(`(() => { const b = document.querySelector('${ED} .sl-stagebox .cs-item[data-item="${img.id}"]'); return { x: parseFloat(b.style.left), y: parseFloat(b.style.top), w: parseFloat(b.style.width), h: parseFloat(b.style.height) }; })()`);
  check('a: the corner handle resizes the picture (its shape kept)', sized.w > moved.w + 50 && Math.abs(sized.w / sized.h - moved.w / moved.h) < 0.02, JSON.stringify(sized));
  await desk.snap('a2-editor-moved-resized');
  // Undo twice (the resize, the move), redo once (the move).
  await desk.js(`document.querySelector('${ED} .sl-vp').focus()`);
  await desk.sendKey('z', ['control']);
  const afterUndo1 = await desk.js(`parseFloat(document.querySelector('${ED} .sl-stagebox .cs-item[data-item="${img.id}"]').style.width)`);
  check('a: Ctrl+Z takes back the resize', Math.abs(afterUndo1 - moved.w) < 0.5, `${afterUndo1} vs ${moved.w}`);
  await desk.sendKey('z', ['control']);
  const afterUndo2 = await desk.js(`(() => { const b = document.querySelector('${ED} .sl-stagebox .cs-item[data-item="${img.id}"]'); return { x: parseFloat(b.style.left), y: parseFloat(b.style.top) }; })()`);
  check('a: Ctrl+Z again takes back the move', Math.abs(afterUndo2.x - away.x) < 0.5 && Math.abs(afterUndo2.y - away.y) < 0.5, JSON.stringify(afterUndo2));
  await desk.sendKey('y', ['control']);
  const afterRedo = await desk.js(`(() => { const b = document.querySelector('${ED} .sl-stagebox .cs-item[data-item="${img.id}"]'); return { x: parseFloat(b.style.left), y: parseFloat(b.style.top) }; })()`);
  check('a: Ctrl+Y puts the move back', Math.abs(afterRedo.x - moved.x) < 0.5 && Math.abs(afterRedo.y - moved.y) < 0.5, JSON.stringify(afterRedo));
  // Off the words: smaller from the top-left handle, then down into the bottom-right corner.
  await desk.realClick((await itemRect(desk, img.id)).x, (await itemRect(desk, img.id)).y);
  const nw = await desk.rect(`${ED} .sl-ov .sl-hd[data-h="nw"]`);
  await desk.realDrag({ x: nw.x, y: nw.y }, { x: nw.x + 760 * scale, y: nw.y + 475 * scale }, { steps: 10 });
  r = await itemRect(desk, img.id);
  await desk.realDrag({ x: r.x, y: r.y }, { x: stage.l + 1600 * scale, y: stage.t + 860 * scale }, { steps: 10 });
  await desk.snap('a2b-editor-picture-in-corner');
  // A second slide (Title + text), its text typed.
  await desk.clickText(`${ED} .sl-rail button`, 'New slide');
  await desk.until(`document.querySelectorAll('${ED} .sl-ti').length === 2`);
  await saved(desk);
  deck = await deckOf(ctx, deckId);
  const body = deck.slides[1].items.find((i) => i.kind === 'text' && i.size === 110); // the Title + text layout's title: a line that nearly fills its box
  r = await itemRect(desk, body.id);
  await desk.realClick(r.x, r.y, { count: 2 });
  await desk.until(`Boolean(document.querySelector('${ED} .cs-text-body[contenteditable="true"]'))`);
  await desk.js(`(() => { const b = document.querySelector('${ED} .cs-text-body[contenteditable="true"]'); const r = document.createRange(); r.selectNodeContents(b); getSelection().removeAllRanges(); getSelection().addRange(r); })()`);
  await desk.type('Opening · Handbook · Store');
  await desk.sendKey('Escape');
  await saved(desk);
  const final = await deckOf(ctx, deckId);
  ctx.authoredDeck = final;
  // Reload the whole desk: everything is still there, drawn the same.
  await desk.load('/desk/');
  await desk.until(`document.getElementById('desk-code').textContent.replace(/\\D/g, '').length === 6`, { ms: 20000 });
  await openDeck(desk, deckId);
  const shown = await desk.js(`(() => ({ title: document.querySelector('${ED} .sl-title input').value, slides: document.querySelectorAll('${ED} .sl-ti').length, words: document.querySelector('${ED} .sl-stagebox .cs-stage').textContent, img: Boolean(document.querySelector('${ED} .sl-stagebox .cs-item[data-kind="image"] img[src]')) }))()`);
  check('a: after a reload the slideshow opens as it was saved', shown.title === 'Store Night E2E' && shown.slides === 2 && shown.words.includes('Welcome, families!'), JSON.stringify(shown));
  await desk.until(`Boolean(document.querySelector('${ED} .sl-stagebox .cs-item[data-kind="image"] img[src]'))`, { ms: 10000 }).catch(() => {});
  const fimg = final.slides[0].items.find((i) => i.kind === 'image');
  const drawn = await desk.js(`(() => { const b = document.querySelector('${ED} .sl-stagebox .cs-item[data-kind="image"]'); return b ? { x: parseFloat(b.style.left), y: parseFloat(b.style.top), w: parseFloat(b.style.width) } : null; })()`);
  check('a: the picture is where it was left', drawn && Math.abs(drawn.x - fimg.x) < 0.5 && Math.abs(drawn.y - fimg.y) < 0.5 && Math.abs(drawn.w - fimg.w) < 0.5, JSON.stringify({ drawn, saved: { x: fimg.x, y: fimg.y, w: fimg.w } }));
  await desk.snap('a3-editor-after-reload');
  await closeEditor(desk);
}

/** b. A real PowerPoint through the real PowerPoint: backgrounds uploaded, words editable, a word changed. */
async function importOne(ctx, file) {
  const { desk, check } = ctx;
  await openSlidesPlace(desk);
  const before = new Set((await deckIndex(ctx)).decks.map((d) => d.id));
  await desk.queueFiles({ name: file, type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
  await desk.clickText('#slides-lib button', 'Import a PowerPoint');
  await desk.until(`Boolean(document.querySelector('.sl-dlg .sl-prog'))`, { what: 'the import progress card' });
  await wait(2500);
  await desk.snap(`b-${file}-1-progress`);
  const t0 = Date.now();
  const outcome = await desk.until(`(() => { const d = [...document.querySelectorAll('.sl-dlg')].pop(); if (!d) return ''; if ([...d.querySelectorAll('button')].some((b) => b.textContent.includes('Open in the editor'))) return 'ready'; if (d.querySelector('.sl-prog[data-tone="bad"]')) return 'failed: ' + d.querySelector('p[role="status"]').textContent; return ''; })()`, { ms: 240000, every: 500, what: 'the import to finish' });
  check(`b: ${file} imports with this computer's PowerPoint`, outcome === 'ready', `${outcome}, ${Math.round((Date.now() - t0) / 1000)} s`);
  if (outcome !== 'ready') return null;
  await wait(1500);
  await desk.snap(`b-${file}-2-summary`);
  const id = (await deckIndex(ctx)).decks.map((d) => d.id).find((x) => !before.has(x));
  const deck = await deckOf(ctx, id);
  const backs = deck.slides.map((s) => s.background.asset).filter(Boolean);
  check(`b: ${file}: every slide has its background uploaded as an asset`, backs.length === deck.slides.length, `${backs.length} of ${deck.slides.length}`);
  const texts = deck.slides.flatMap((s) => s.items.filter((i) => i.kind === 'text'));
  check(`b: ${file}: text boxes came in as editable text`, texts.length > 0, `${texts.length} text items`);
  const a = await ctx.api('GET', `/v1/cast/desk/slides/assets/${backs[0]}`);
  check(`b: ${file}: a background reads back`, a.status === 200 || a.status === null, `status ${a.status}`);
  await desk.clickText('.sl-dlg button', 'Open in the editor');
  await desk.until(`Boolean(document.querySelector('${ED} .sl-stagebox .cs-stage'))`, { what: 'the imported deck in the editor' });
  await desk.until(`Boolean(document.querySelector('${ED} .sl-stagebox .cs-bg[src]'))`, { ms: 20000, what: 'the background drawn' }).catch(() => {});
  await wait(800);
  await desk.snap(`b-${file}-3-editor`);
  // Edit a word on the first slide with words: double-click its first text box, put the caret at the end, type.
  const si = deck.slides.findIndex((s) => s.items.some((i) => i.kind === 'text'));
  if (si > 0) await pickSlide(desk, si + 1);
  const it = deck.slides[si].items.find((i) => i.kind === 'text');
  const r = await itemRect(desk, it.id);
  await desk.realClick(r.x, r.y, { count: 2 });
  await desk.until(`Boolean(document.querySelector('${ED} .cs-text-body[contenteditable="true"]'))`, { what: 'typing in the imported box' });
  await desk.js(`(() => { const b = document.querySelector('${ED} .cs-text-body[contenteditable="true"]'); const r = document.createRange(); r.selectNodeContents(b); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); })()`);
  await desk.type(' edited');
  await desk.sendKey('Escape');
  await saved(desk);
  const after = await deckOf(ctx, id);
  const words = after.slides[si].items.find((i) => i.id === it.id).paragraphs.map((p) => p.runs.map((x) => x.text).join('')).join('\n');
  check(`b: ${file}: a word typed into an imported box is saved`, words.endsWith(' edited'), JSON.stringify(words.slice(-60)));
  const runs0 = it.paragraphs.flatMap((p) => p.runs);
  const runs1 = after.slides[si].items.find((i) => i.id === it.id).paragraphs.flatMap((p) => p.runs);
  check(`b: ${file}: typing kept the imported runs' look (font, size, colour)`, runs1.length >= 1 && runs1.every((x) => runs0.some((y) => (y.font || '') === (x.font || '') && (y.size || 0) === (x.size || 0) && (y.color || '') === (x.color || ''))), JSON.stringify({ before: runs0.slice(0, 3), after: runs1.slice(0, 3) }));
  await desk.snap(`b-${file}-4-edited`);
  await closeEditor(desk);
  return after;
}

async function importStep(ctx) {
  ctx.imported = {};
  for (const f of ['sample.pptx', 'rich.pptx']) {
    if (!fs.existsSync(path.join(ctx.fixtures, f))) { ctx.check(`b: ${f} present`, false, 'fixture missing'); continue; }
    ctx.imported[f] = await importOne(ctx, f);
  }
}

/* ── c. Present: the plan, the TV, Next, a live edit, Black, the pointer ── */

/** What the TV shows now: the slide id drawn, its words, and the layers over it. */
const tvNow = (tv) => tv.js(`(() => {
  const host = [...document.querySelectorAll('.slide-host')].pop();
  const st = host && host.querySelector('.cs-stage');
  const vis = (id) => { const e = document.getElementById(id); return Boolean(e && !e.hidden && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden' && Number(getComputedStyle(e).opacity) > 0); };
  return { slide: st ? st.dataset.slide || '' : '', words: st ? st.textContent : '', items: st ? st.children.length : 0, hosts: document.querySelectorAll('.slide-host').length, black: vis('black'), house: vis('house'), card: vis('card'), pointer: document.getElementById('pointer').classList.contains('is-on') };
})()`);
const deskState = async (ctx) => (await ctx.api('GET', '/v1/cast/desk/state')).body;
const planFlat = (plan) => plan.sections.flatMap((s) => s.entries.map((e) => ({ ...e, section: s.title })));

async function presentStep(ctx) {
  const { desk, tv, check } = ctx;
  const authored = ctx.authored ? await deckOf(ctx, ctx.authored) : null;
  if (!authored) { check('c: an authored deck to present', false); return; }
  // Present from the editor.
  await openDeck(desk, authored.id);
  await editorMore(desk, 'Present from the start');
  const first = authored.slides.find((s) => !s.hidden);
  const t0 = Date.now();
  await tv.until(`(() => { const st = [...document.querySelectorAll('.slide-host .cs-stage')].pop(); return st && st.dataset.slide === ${JSON.stringify(first.id)}; })()`, { ms: 15000, what: 'the TV drawing slide 1' });
  check('c: Present puts slide 1 on the TV, drawn natively (real text)', true, `${Date.now() - t0} ms`);
  let now = await tvNow(tv);
  check('c: the TV draws the slide\'s own words (no picture of a slide)', now.words.includes('Welcome, families!'), now.words.slice(0, 80));
  let st = await deskState(ctx);
  const sec = st.plan.sections.find((s) => s.title === authored.title);
  check('c: the deck became a plan section, one entry per visible slide', sec && sec.entries.length === authored.slides.filter((s) => !s.hidden).length && sec.entries.every((e) => e.item.kind === 'slide' && e.item.deck === authored.id), sec && JSON.stringify(sec.entries.map((e) => e.item.title)));
  await desk.until(`Boolean(document.querySelector('${ED} .sl-tvchip:not([hidden])'))`, { ms: 8000, what: 'the editor\'s LIVE chip' }).catch(() => {});
  await desk.snap('c1-editor-presenting');
  await tv.snap('c1-tv-slide1');
  await closeEditor(desk);

  // A second deck (the imported sample) presented from the Slides list: a second section.
  const sample = ctx.imported && ctx.imported['sample.pptx'];
  if (sample) {
    await openSlidesPlace(desk);
    await desk.until(`Boolean(document.querySelector('.sl-deck[data-deck="${sample.id}"]'))`);
    await desk.js(`[...document.querySelectorAll('.sl-deck[data-deck="${sample.id}"] button')].find((b) => b.textContent.trim() === 'Present').click()`);
    const s1 = sample.slides.find((s) => !s.hidden);
    await tv.until(`(() => { const st = [...document.querySelectorAll('.slide-host .cs-stage')].pop(); return st && st.dataset.slide === ${JSON.stringify(s1.id)}; })()`, { ms: 15000, what: 'the sample deck on the TV' });
    st = await deskState(ctx);
    check('c: a second deck presented from the Slides list is a second section', st.plan.sections.length >= 2, st.plan.sections.map((s) => `${s.title}(${s.entries.length})`).join(', '));
    await wait(1500);
    await tv.snap('c2-tv-imported-slide1');
  }

  // Back on "On the TV": the first entry of the plan, then N / → walk it across the sections.
  await desk.click('#place-tv');
  await wait(500);
  st = await deskState(ctx);
  const flat = planFlat(st.plan);
  await desk.js(`window.scrollTo(0, 0)`);
  // Show the plan's first entry (its row's Show now / a click on the row).
  const r0 = await ctx.api('POST', '/v1/cast/desk/plan/show', { id: flat[0].id });
  check('c: the plan\'s first entry goes up (plan/show)', r0.status === 200, `status ${r0.status}`);
  await tv.until(`(() => { const st = [...document.querySelectorAll('.slide-host .cs-stage')].pop(); return st && st.dataset.slide === ${JSON.stringify(flat[0].item.slide)}; })()`, { ms: 10000, what: 'the first entry on the TV' });
  await desk.until(`!document.getElementById('plan-next').disabled`, { ms: 8000, what: 'Next enabled on the desk' });
  const walked = [];
  for (let i = 1; i < Math.min(flat.length, 5); i += 1) {
    await desk.js(`document.activeElement && document.activeElement.blur(); document.body.focus()`);
    await desk.sendKey(i % 2 ? 'n' : 'Right');
    const want = flat[i].item.slide;
    try {
      await tv.until(`(() => { const st = [...document.querySelectorAll('.slide-host .cs-stage')].pop(); return st && st.dataset.slide === ${JSON.stringify(want)}; })()`, { ms: 10000, what: `entry ${i + 1} on the TV` });
      walked.push(`${i % 2 ? 'N' : '→'}:${flat[i].section}/${flat[i].item.title}`);
    } catch (e) { walked.push(`${i % 2 ? 'N' : '→'}: MISSED ${flat[i].item.title}`); break; }
    await desk.until(`(() => { const t = document.getElementById('plan-next'); return t && !t.disabled; })()`, { ms: 6000 }).catch(() => {});
    await wait(700); // the desk's own 2 s read and the press settle (a person's pace)
  }
  check('c: N and → walk the plan in order, across the sections', walked.length === Math.min(flat.length, 5) - 1 && !walked.some((w) => w.includes('MISSED')), walked.join(' | '));
  await desk.snap('c3-desk-plan-walk');
  await tv.snap('c3-tv-after-walk');

  // A live edit: the slide that is up is changed in the editor; the TV redraws, never blank.
  st = await deskState(ctx);
  const up = st.stage.show.button;
  const deck = await deckOf(ctx, up.deck);
  const si = deck.slides.findIndex((s) => s.id === up.slide);
  const textIt = deck.slides[si].items.find((i) => i.kind === 'text');
  await openDeck(desk, deck.id);
  if (si > 0) await pickSlide(desk, si + 1);
  // Watch the TV every 50 ms from now until the new words show.
  await tv.js(`window.__watch = { blank: 0, samples: 0, seen: 0, t0: performance.now(), stop: false };
    (function tick() { const w = window.__watch; if (w.stop) return; w.samples += 1;
      const host = [...document.querySelectorAll('.slide-host')].pop(); const st = host && host.querySelector('.cs-stage');
      const ok = st && st.children.length > 0 && !document.getElementById('black').hidden === false && getComputedStyle(host).opacity !== '0';
      if (!ok) w.blank += 1; if (st && st.textContent.includes('LIVE EDIT') && !w.seen) w.seen = performance.now() - w.t0;
      setTimeout(tick, 50); })(); 0`);
  const r = await itemRect(desk, textIt.id);
  await desk.realClick(r.x, r.y, { count: 2 });
  await desk.until(`Boolean(document.querySelector('${ED} .cs-text-body[contenteditable="true"]'))`);
  await desk.js(`(() => { const b = document.querySelector('${ED} .cs-text-body[contenteditable="true"]'); const r = document.createRange(); r.selectNodeContents(b); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); })()`);
  const typedAt = Date.now();
  await desk.type(' LIVE EDIT');
  await desk.sendKey('Escape');
  await desk.snap('c4-editor-live-edit');
  let watch = null;
  try {
    await tv.until(`window.__watch.seen > 0`, { ms: 12000, what: 'the edit on the TV' });
  } catch { /* reported below */ }
  watch = await tv.js(`(() => { window.__watch.stop = true; return window.__watch; })()`);
  check('c: an edit to the slide that is up shows on the TV within a few seconds', watch.seen > 0, watch.seen ? `${Math.round((Date.now() - typedAt) / 100) / 10} s after typing ended (save waits ~1.6 s)` : 'never');
  check('c: the TV never went blank while it redrew', watch.blank === 0, `${watch.blank} blank of ${watch.samples} samples`);
  await tv.snap('c4-tv-after-live-edit');
  await closeEditor(desk);
  await desk.click('#place-tv');

  // Black, and back.
  await desk.click('#btn-black');
  await tv.until(`!document.getElementById('black').hidden`, { ms: 8000, what: 'the TV black' });
  now = await tvNow(tv);
  check('c: Black puts the TV to black', now.black, JSON.stringify(now));
  await tv.snap('c5-tv-black');
  await desk.until(`document.getElementById('btn-black').getAttribute('aria-pressed') === 'true' || /Show again/.test(document.getElementById('btn-black').textContent)`, { ms: 5000 }).catch(() => {});
  await desk.click('#btn-black');
  await tv.until(`document.getElementById('black').hidden`, { ms: 8000, what: 'the TV back from black' });
  now = await tvNow(tv);
  check('c: Show again brings back the same slide', !now.black && now.slide === up.slide, now.slide);

  // The pointer: press and drag on the desk's live miniature of the TV.
  await desk.until(`document.getElementById('tv-mini').dataset.shot === 'true'`, { ms: 10000, what: 'the desk miniature showing the TV' });
  const m = await desk.rect('#tv-shot');
  await desk.mouse('mouseMove', m.x - m.w * 0.2, m.y);
  await desk.mouse('mouseDown', m.x - m.w * 0.2, m.y);
  let saw = false;
  for (let i = 0; i < 20 && !saw; i += 1) {
    await desk.mouse('mouseMove', m.x - m.w * 0.2 + i * 6, m.y + i * 2, { modifiers: ['leftButtonDown'] });
    await wait(60);
    saw = (await tvNow(tv)).pointer;
  }
  check('c: dragging on the desk\'s miniature moves a dot on the TV', saw);
  await tv.snap('c6-tv-pointer');
  await desk.mouse('mouseUp', m.x, m.y);
}

/* ── d + e. A video that moves the plan on; Scripture, a countdown and the clock on the TV ── */

async function newBlankSlide(desk) {
  const n = await desk.js(`document.querySelectorAll('${ED} .sl-ti').length`);
  await desk.click(`${ED} .sl-rail button[aria-label="New slide with a layout"]`);
  await desk.until(`Boolean(document.querySelector('.sl-lp'))`);
  await desk.click('.sl-lp button[aria-label="New Blank slide"]');
  await desk.until(`document.querySelectorAll('${ED} .sl-ti').length === ${n + 1}`);
  await wait(300);
}

async function mediaStep(ctx) {
  const { desk, tv, check } = ctx;
  const id = ctx.authored;
  await openDeck(desk, id);
  await pickSlide(desk, await desk.js(`document.querySelectorAll('${ED} .sl-ti').length`));
  // 3: a video file, set to move the plan on when it ends.
  await newBlankSlide(desk);
  await desk.clickText(`${ED} .sl-top button`, 'Video');
  await desk.until(`Boolean(document.querySelector('.sl-dlg input[type="file"]'))`);
  await desk.js(`(async () => { const b = await (await fetch('/__e2e/clip.mp4')).blob(); const f = new File([b], 'clip.mp4', { type: 'video/mp4' }); const i = document.querySelector('.sl-dlg input[type="file"]'); const dt = new DataTransfer(); dt.items.add(f); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await desk.until(`Boolean(document.querySelector('${ED} .sl-stagebox .cs-item[data-kind="video"]'))`, { ms: 30000, what: 'the video on the slide' });
  await desk.until(`Boolean(document.querySelector('${ED} .sl-insp select[aria-label="When it ends"]'))`, { what: 'the video settings' });
  await desk.js(`(() => { const s = document.querySelector('${ED} .sl-insp select[aria-label="When it ends"]'); s.value = 'next'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await saved(desk);
  let deck = await deckOf(ctx, id);
  const vslide = deck.slides[deck.slides.length - 1];
  const vit = vslide.items.find((i) => i.kind === 'video');
  check('d: a video file goes up as an asset and onto a slide, set to "next"', vit && vit.asset && vit.onEnd === 'next', JSON.stringify(vit && { asset: vit.asset, onEnd: vit.onEnd }));
  await desk.snap('d1-editor-video');
  // 4: Scripture; 5: a countdown; 6: the clock.
  await newBlankSlide(desk);
  // (12.2: Scripture is in Layout's menu, with the countdown and the clock.)
  await desk.clickText(`${ED} .sl-top button`, 'Layout');
  await desk.clickText('.sl-menu button', 'Scripture');
  await desk.until(`Boolean(document.querySelector('.sl-dlg input[aria-label="Reference"]'))`);
  await desk.type('John 3:16');
  await desk.until(`(() => { const b = [...document.querySelectorAll('.sl-dlg button')].find((x) => x.textContent.includes('Add to the slide')); return b && !b.disabled; })()`, { ms: 10000, what: 'the verse looked up' });
  await desk.clickText('.sl-dlg button', 'Add to the slide');
  await desk.until(`Boolean(document.querySelector('${ED} .sl-stagebox .cs-item[data-kind="scripture"]'))`);
  await newBlankSlide(desk);
  await desk.clickText(`${ED} .sl-top button`, 'Layout');
  await desk.clickText('.sl-menu button', 'Countdown');
  await desk.until(`Boolean(document.querySelector('${ED} .sl-stagebox .cs-item[data-kind="countdown"]'))`);
  await newBlankSlide(desk);
  await desk.clickText(`${ED} .sl-top button`, 'Layout');
  await desk.clickText('.sl-menu button', 'Clock');
  await desk.until(`Boolean(document.querySelector('${ED} .sl-stagebox .cs-item[data-kind="clock"]'))`);
  await saved(desk);
  deck = await deckOf(ctx, id);
  check('e: Scripture, countdown and clock slides are saved', ['scripture', 'countdown', 'clock'].every((k) => deck.slides.some((s) => s.items.some((i) => i.kind === k))), deck.slides.map((s) => s.items.map((i) => i.kind).join('+')).join(' | '));
  await desk.snap('e1-editor-live-items');

  // Present again: the plan already holds this deck, so the desk asks (Replace it).
  await editorMore(desk, 'Present from the start');
  const pop = await desk.until(`(() => { const p = document.querySelector('.pl-pop'); if (!p) return null; const r = p.getBoundingClientRect(); const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { visible: Boolean(at && p.contains(at)), words: p.textContent.slice(0, 120) }; })()`, { ms: 8000, what: 'the Replace question' });
  check('c/d: presenting a deck already in the plan asks Replace / Add / Cancel where it can be seen (over the editor)', pop.visible, JSON.stringify(pop));
  await desk.snap('d2-present-again-question');
  await desk.clickText('.pl-pop button', 'Replace it');
  await wait(1500);
  let st = await deskState(ctx);
  const sec = st.plan.sections.find((s) => s.entries.length && s.entries.every((e) => e.item.deck === id));
  check('d: Replace keeps one section for the deck, now with every slide', sec && sec.entries.length === deck.slides.filter((s) => !s.hidden).length && st.plan.sections.filter((s) => s.entries.length && s.entries.every((e) => e.item.deck === id)).length === 1, sec && sec.entries.map((e) => e.item.title).join(' | '));
  await closeEditor(desk);
  await desk.click('#place-tv');

  // The video slide up: it plays, ends, and the plan moves on ONCE (to Scripture, not past it).
  const ve = sec.entries.find((e) => e.item.slide === vslide.id);
  const vi = sec.entries.indexOf(ve);
  const r0 = await ctx.api('POST', '/v1/cast/desk/plan/show', { id: ve.id });
  check('d: the video slide goes up', r0.status === 200, `status ${r0.status}`);
  const playing = await tv.until(`(() => { const v = document.querySelector('.slide-host video'); return v && v.currentTime > 0.3 && !v.paused ? { t: v.currentTime, muted: v.muted, w: v.videoWidth } : null; })()`, { ms: 15000, what: 'the slide video playing on the TV' }).catch((e) => ({ error: e.message }));
  check('d: the TV plays the slide\'s video file', playing && !playing.error, JSON.stringify(playing));
  await tv.snap('d3-tv-video-playing');
  const nextEntry = sec.entries[vi + 1];
  await tv.until(`(() => { const st = [...document.querySelectorAll('.slide-host .cs-stage')].pop(); return st && st.dataset.slide === ${JSON.stringify(nextEntry.item.slide)}; })()`, { ms: 15000, what: 'the plan moving on after the video' }).catch(() => {});
  await wait(4000); // long enough for a second, wrong "next" to land
  st = await deskState(ctx);
  check('d: when the video ends the plan moves on exactly once', st.plan.on === nextEntry.id, `on ${st.plan.on}, wanted ${nextEntry.id} (${nextEntry.item.title}); up: ${st.stage.show && st.stage.show.button && st.stage.show.button.title}`);
  // e: Scripture on the TV.
  let now = await tvNow(tv);
  check('e: Scripture draws on the TV (the verse\'s words)', /God so loved the world/.test(now.words), now.words.slice(0, 120));
  await wait(800);
  await tv.snap('e2-tv-scripture');
  // e: the countdown (next) runs on the TV; the clock (next) shows the time.
  await desk.js(`document.body.focus()`);
  await desk.sendKey('n');
  await tv.until(`Boolean(document.querySelector('.slide-host .cs-figures[data-live="countdown"]'))`, { ms: 10000, what: 'the countdown on the TV' });
  const c1 = await tv.js(`document.querySelector('.slide-host .cs-figures[data-live="countdown"]').dataset.text`);
  await wait(2300);
  const c2 = await tv.js(`document.querySelector('.slide-host .cs-figures[data-live="countdown"]').dataset.text`);
  check('e: the countdown counts down on the TV', c1 !== c2 && /^\d+:\d\d$/.test(c2), `${c1} -> ${c2}`);
  await tv.snap('e3-tv-countdown');
  await wait(700);
  await desk.sendKey('n');
  await tv.until(`Boolean(document.querySelector('.slide-host .cs-figures[data-live="clock"]'))`, { ms: 10000, what: 'the clock on the TV' });
  const clock = await tv.js(`document.querySelector('.slide-host .cs-figures[data-live="clock"]').dataset.text`);
  const d = new Date();
  const want = `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`;
  check('e: the clock shows this computer\'s time on the TV', clock.startsWith(want) || clock.startsWith(`${d.getHours() % 12 || 12}:`), `${clock} (now ${want})`);
  await tv.snap('e4-tv-clock');
}

/* ── f. The phone (390 x 844): the plan and a slide's preview ── */

async function phoneStep(ctx) {
  const { check, tv } = ctx;
  const st0 = await deskState(ctx);
  const phone = ctx.page('phone', 390, 844, 'cast-e2e-phone');
  ctx.phone = phone;
  await phone.load(`/#code=${st0.code}`);
  await phone.until(`!document.getElementById('present').hidden`, { ms: 20000, what: 'the phone joined' });
  // A slide up: the first slide of the authored deck.
  const sec = st0.plan.sections.find((s) => s.entries.some((e) => e.item.deck === ctx.authored));
  const first = sec.entries[0];
  await ctx.api('POST', '/v1/cast/desk/plan/show', { id: first.id });
  await tv.until(`(() => { const st = [...document.querySelectorAll('.slide-host .cs-stage')].pop(); return st && st.dataset.slide === ${JSON.stringify(first.item.slide)}; })()`, { ms: 10000 });
  const rows = await phone.until(`(() => { const r = document.querySelectorAll('#plan-list [data-plan], #plan-list li'); return r.length ? r.length : 0; })()`, { ms: 10000, what: 'the plan on the phone' });
  const heads = await phone.js(`[...document.querySelectorAll('#plan-list .pl-sec-title, #plan-list h3, #plan-list .pl-head')].map((e) => e.textContent.trim()).filter(Boolean)`);
  check('f: the phone sees the plan with its sections', rows > 0 && heads.some((h) => h.includes(ctx.authoredDeck.title)), `${rows} rows; sections: ${heads.join(' | ')}`);
  const pv = await phone.until(`(() => { const st = document.querySelector('.slide-now .cs-stage'); return st && st.dataset.slide === ${JSON.stringify(first.item.slide)} ? { slide: st.dataset.slide, words: st.textContent.slice(0, 60), w: Math.round(st.getBoundingClientRect().width) } : null; })()`, { ms: 15000, what: 'the slide preview on the phone' }).catch((e) => ({ error: e.message }));
  check('f: the phone previews the slide on the TV (drawn by the one renderer)', pv && pv.slide === first.item.slide && pv.w > 200, JSON.stringify(pv));
  const overflow = await phone.js(`document.documentElement.scrollWidth - innerWidth`);
  check('f: the phone page fits 390 px across (no sideways scroll)', overflow <= 0, `${overflow} px over`);
  const steer = await phone.until(`document.getElementById('present').dataset.view === 'up' && !document.getElementById('steer').hidden && document.getElementById('steer-next-words').textContent`, { ms: 8000, what: 'the big Back and Next' }).catch((e) => e.message);
  check('f: something up: the phone shows its preview with big Back and Next in words', /^Next/.test(steer), steer);
  await phone.snap('f1-phone-top');
  await phone.click('#btn-menu');
  await phone.snap('f1b-phone-menu');
  await phone.click('#btn-menu');
  await phone.click('#btn-else');
  await phone.until(`document.getElementById('present').dataset.view === 'choose'`);
  check('f: Show something else: the tiles, with the way back to what is up', await phone.js(`!document.getElementById('btn-back-up').hidden && document.querySelectorAll('#choose .choice').length >= 7`));
  await phone.snap('f1c-phone-choose');
  await phone.click('#btn-plan');
  await phone.until(`document.getElementById('present').dataset.view === 'plan'`, { what: "tonight's plan on the phone" });
  check('f: the phone runs the plan but never edits it (simple: no Edit showing)', await phone.js(`[...document.querySelectorAll('#plan-list .pl-acts, #plan-list .pl-grip, #plan-edit, [data-plan]')].filter((e) => e.offsetParent).length === 0`));
  await phone.snap('f2-phone-plan');
  // Next from the phone moves the TV.
  await phone.js(`document.getElementById('plan-next').scrollIntoView()`);
  await phone.click('#plan-next');
  const nx = sec.entries[1];
  const moved = await tv.until(`(() => { const st = [...document.querySelectorAll('.slide-host .cs-stage')].pop(); return st && st.dataset.slide === ${JSON.stringify(nx.item.slide)}; })()`, { ms: 10000 }).then(() => true, () => false);
  check('f: Next on the phone puts the next slide up', moved);
  await phone.until(`(() => { const st = document.querySelector('.slide-now .cs-stage'); return st && st.dataset.slide === ${JSON.stringify(nx.item.slide)}; })()`, { ms: 8000 }).catch(() => {});
  await phone.js(`window.scrollTo(0, 0)`);
  await phone.snap('f3-phone-after-next');
  // A laptop (1366 x 768): the same page, wider; the tiles with Share my screen first and biggest.
  phone.bw.setContentSize(1366, 768);
  await wait(500);
  await phone.click('#plan-close');
  await phone.click('#btn-else');
  await phone.until(`document.getElementById('present').dataset.view === 'choose'`);
  await phone.snap('f4-laptop-1366-choose');
  await phone.click('#btn-back-up');
  await phone.snap('f5-laptop-1366-up');
  // Advanced controls (owner 2026-12-01): one quiet way in (the small menu, a link at the foot); the plan with its tools.
  await phone.click('#adv-link');
  const adv = await phone.until(`document.getElementById('present').dataset.advanced === 'true' && document.getElementById('plan').offsetParent !== null && document.getElementById('plan-edit').offsetParent !== null`, { ms: 4000, what: 'Advanced controls' }).then(() => true, () => false);
  check('f: Advanced controls (a quiet link) show the plan with Edit; simple is the default', adv);
  await phone.js(`document.getElementById('plan').scrollIntoView()`);
  await phone.snap('f6-laptop-1366-advanced');
  phone.bw.setContentSize(390, 844);
  await wait(400);
  await phone.click('#plan-edit');
  await phone.js(`document.getElementById('plan').scrollIntoView()`);
  await phone.snap('f7-phone-advanced-edit');
  await phone.click('#plan-edit');
  await phone.click('#adv-link');
  check('f: Back to simple puts the advanced controls away', await phone.js(`document.getElementById('present').dataset.advanced === 'false' && document.getElementById('plan-edit').offsetParent === null`));
  await wait(300);
}

/* ── g. Cast off and on: the plan and the decks outlive the room; the room's files leave the plan ── */

async function offOnStep(ctx) {
  const { desk, tv, check, host } = ctx;
  // A room file in the plan: a picture added from the desk's Pictures ("Add to the plan").
  await desk.click('#place-tv');
  await desk.click('#btn-add');
  await desk.until(`!document.getElementById('add-dlg').hidden`, { what: 'Add' });
  await desk.click('.tiles .tile[aria-controls="p-pics"]');
  await desk.until(`document.getElementById('add-go').textContent === 'Choose pictures to add…'`, { what: "Picture's one button" });
  await desk.queueFiles({ name: 'table.png', type: 'image/png' });
  await desk.click('#add-go');
  const withPic = await ctx.api('GET', '/v1/cast/desk/state').then((r) => r.body);
  const picEntry = await (async () => {
    for (let i = 0; i < 40; i += 1) {
      const s = (await deskState(ctx));
      const e = planFlat(s.plan).find((x) => x.item.kind === 'image' || x.item.kind === 'pictures' || x.item.kind === 'picture');
      if (e) return e;
      await wait(250);
    }
    return null;
  })();
  check('g: a picture from the desk is added to the plan (a room file)', Boolean(picEntry), picEntry ? picEntry.item.kind : JSON.stringify(planFlat(withPic.plan).map((e) => e.item.kind)));
  await desk.until(`(() => { const r = [...document.querySelectorAll('#plan-list .pl-row')].pop(); return r && r.dataset.kind === 'image'; })()`, { ms: 8000, what: 'the picture at the end of Coming up' }).catch(() => {});
  check('g: Add puts the picture at the END of the list', await desk.js(`(() => { const r = [...document.querySelectorAll('#plan-list .pl-row')].pop(); return Boolean(r && r.dataset.kind === 'image'); })()`));
  await desk.js(`document.getElementById('drawer-close').click()`);
  await desk.snap('g1-desk-plan-with-picture');
  const before = await deskState(ctx);
  const decksBefore = (await deckIndex(ctx)).decks.map((d) => d.id).sort();
  // Cast off: the TV window goes (its pagehide closes the room) and the app closes it too, as main.js onCast does.
  const code0 = before.code;
  host.wins.tv = null;
  tv.bw.destroy();
  const closed = await ctx.api('POST', '/v1/cast/close', {});
  check('g: Cast off closes the room', closed.status === 200, `status ${closed.status}`);
  const mid = await deskState(ctx);
  const midDecks = (await deckIndex(ctx)).decks.map((d) => d.id).sort();
  check('g: with Cast off the decks are all still stored', JSON.stringify(midDecks) === JSON.stringify(decksBefore), `${midDecks.length} of ${decksBefore.length}`);
  const flatBefore = planFlat(before.plan).filter((e) => !['image', 'pictures', 'picture', 'pdf', 'clip'].includes(e.item.kind)).map((e) => e.id);
  const flatMid = mid && mid.plan ? planFlat(mid.plan).map((e) => e.id) : [];
  check('g: the plan outlives the room: every slide entry kept, the picture gone', JSON.stringify(flatMid) === JSON.stringify(flatBefore), `${flatMid.length} kept of ${planFlat(before.plan).length}`);
  // Cast on: a fresh TV window opens a new room.
  const tv2 = ctx.page('tv', 1920, 1080, 'cast-e2e');
  host.wins.tv = tv2.bw;
  await tv2.load('/screen/');
  ctx.tv = tv2;
  const code1 = await desk.until(`(() => { const t = document.getElementById('desk-code').textContent.replace(/\\D/g, ''); return t.length === 6 && t !== ${JSON.stringify(code0)} ? t : ''; })()`, { ms: 20000, what: 'the desk showing the new code' }).catch(() => '');
  check('g: Cast on opens a new room; the desk shows its new code by itself', /^\d{6}$/.test(code1), `${code0} -> ${code1}`);
  const after = await deskState(ctx);
  check('g: after Cast on the plan is still there', JSON.stringify(planFlat(after.plan).map((e) => e.id)) === JSON.stringify(flatBefore));
  const phoneGone = ctx.phone ? await ctx.phone.until(`document.getElementById('present').hidden`, { ms: 8000 }).then(() => true, () => false) : true;
  check('g: the phone is let go when the room closes (it shows the join screen)', phoneGone);
  // The first slide still goes up from the kept plan.
  const first = planFlat(after.plan)[0];
  await ctx.api('POST', '/v1/cast/desk/plan/show', { id: first.id });
  const up = await tv2.until(`(() => { const st = [...document.querySelectorAll('.slide-host .cs-stage')].pop(); return st && st.dataset.slide === ${JSON.stringify(first.item.slide)}; })()`, { ms: 10000 }).then(() => true, () => false);
  check('g: a slide from the kept plan goes up on the new room\'s TV', up);
  await tv2.snap('g2-tv-after-cast-on');
  await desk.snap('g2-desk-after-cast-on');
  if (ctx.phone) await ctx.phone.snap('g3-phone-after-cast-off');
}

/* ── h. Thumbnails wrap words exactly as the big slide does (after the church fonts load) ── */

/** For each text item on a stage: its words box's layout height (lines x line height, scale-free). */
const textHeights = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].map((st) => [...st.querySelectorAll(':scope > .cs-item[data-kind="text"] .cs-text-body')].map((b) => b.offsetHeight))`;

async function thumbsStep(ctx) {
  const { desk, check } = ctx;
  const id = ctx.authored;
  // A fresh page load: thumbnails drawn as the page starts, as on the lobby computer each evening.
  await desk.load('/desk/');
  await desk.until(`document.getElementById('desk-code').textContent.replace(/\\D/g, '').length === 6`, { ms: 20000 });
  await openDeck(desk, id);
  await wait(1500);
  const deck = await deckOf(ctx, id);
  const rows = [];
  for (let i = 0; i < Math.min(deck.slides.length, 2); i += 1) {
    await pickSlide(desk, i + 1);
    const big = await desk.js(`${textHeights(`${ED} .sl-stagebox .cs-stage`)}[0]`);
    const thumb = await desk.js(`${textHeights(`${ED} .sl-ti:nth-child(${i + 1}) .sl-thumb .cs-stage`)}[0]`);
    rows.push({ slide: i + 1, big, thumb });
  }
  const same = rows.every((r) => JSON.stringify(r.big) === JSON.stringify(r.thumb));
  check('h: the editor\'s slide thumbnails wrap every text box as the big slide does', same, JSON.stringify(rows));
  await desk.snap('h1-editor-thumbs');
  // The Slides list's covers, the plan's thumbnails and the TV: the same layout heights.
  await closeEditor(desk);
  await wait(1200);
  const cover = await desk.js(`${textHeights(`.sl-deck[data-deck="${id}"] .sl-thumb .cs-stage`)}[0]`);
  check('h: the Slides list cover wraps as the editor does', JSON.stringify(cover) === JSON.stringify(rows[0].big), JSON.stringify({ cover, big: rows[0].big }));
  await desk.snap('h2-slides-list');
  const st = await deskState(ctx);
  const e2 = planFlat(st.plan).find((e) => e.item.deck === id && e.item.slide === deck.slides[1].id);
  if (e2) {
    await ctx.api('POST', '/v1/cast/desk/plan/show', { id: e2.id });
    await ctx.tv.until(`(() => { const st = [...document.querySelectorAll('.slide-host .cs-stage')].pop(); return st && st.dataset.slide === ${JSON.stringify(e2.item.slide)}; })()`, { ms: 10000 });
    await wait(500);
    const tvH = await ctx.tv.js(`${textHeights('.slide-host .cs-stage')}.pop()`);
    check('h: the TV wraps slide 2 exactly as the editor does', JSON.stringify(tvH) === JSON.stringify(rows[1].big), JSON.stringify({ tv: tvH, editor: rows[1].big }));
    await ctx.tv.snap('h3-tv-slide2');
    await desk.click('#place-tv');
    await wait(1500);
    const planThumbs = await desk.js(`${textHeights('#plan-list .cs-stage')}`);
    check('h: the plan\'s thumbnails wrap as the editor does', planThumbs.some((x) => JSON.stringify(x) === JSON.stringify(rows[1].big)), JSON.stringify(planThumbs.slice(0, 3)));
    await desk.snap('h4-desk-plan-thumbs');
  }
}

async function parityStep(ctx) {
  const { desk, check } = ctx;
  // The mock-ups' own suspect: "Opening · Handbook · Store" at 150 px semibold in a 1600 px box
  // (it fits on one line in Jost, two in the fallback font), opened straight after a page load.
  const C = { cream: '#f6f2ea', charcoal: '#3a332a', tan: '#b9a48e', green: '#344f3d', sand: '#eee3d7' };
  const tx = (id, box, words, o) => ({ id, kind: 'text', ...box, valign: 'middle', font: o.font || 'Jost', size: o.size, weight: o.weight || 400, color: o.color, lineHeight: 1.15, letterSpacing: o.ls || 0, paragraphs: [{ align: 'center', runs: [{ text: words }] }] });
  const titleSlide = (sid, k, title, sub, dark) => ({ id: sid, background: { color: dark ? C.green : C.cream }, items: [
    { ...tx(`${sid}k`.replace(/^s/, 'i'), { x: 160, y: 330, w: 1600, h: 64 }, k, { size: 44, weight: 500, color: C.tan, ls: 0.2 }), caps: true },
    tx(`${sid}t`.replace(/^s/, 'i'), { x: 160, y: 450, w: 1600, h: 190 }, title, { size: 150, weight: 600, color: dark ? C.cream : C.charcoal, ls: -0.01 }),
    tx(`${sid}u`.replace(/^s/, 'i'), { x: 160, y: 650, w: 1600, h: 90 }, sub, { font: 'Almarai', size: 56, color: dark ? C.sand : C.charcoal }),
  ] });
  const mock = { v: 1, id: 'dparitymock0001', title: 'Parity', rev: 0, updatedAt: '', slides: [
    titleSlide('sparity00000001', 'Store night', 'Welcome, families!', 'We are so glad you are here.', true),
    titleSlide('sparity00000002', 'Tonight', 'Opening · Handbook · Store', 'Pickup starts at 8:00 pm.', false),
    titleSlide('sparity00000003', 'Coming up', 'Store opens at 7:15', 'Cubbies and Sparks go first.', true),
  ] };
  const made = await ctx.api('POST', '/v1/cast/desk/slides', { title: 'Parity', deck: mock });
  const pid = made.body && made.body.deck && made.body.deck.id;
  check('h: a deck POSTed whole (as an import does) is stored', made.status === 200 && pid, `status ${made.status}`);
  if (!pid) return;
  // A brand-new desk window in its own session: nothing cached, the church fonts still on their
  // way while the thumbnails are first drawn (the race the mock-ups were suspected of).
  const part = `cast-e2e-cold-${Date.now()}`;
  ctx.drive.partition(part, ctx.blocked);
  const cold = ctx.page('desk-cold', 1600, 900, part);
  ctx.host.wins.desk = cold.bw;
  try {
    await cold.load('/desk/');
    await cold.until(`document.getElementById('desk-code').textContent.replace(/\\D/g, '').length === 6`, { ms: 20000 });
    await cold.click('#place-slides');
    await cold.until(`Boolean(document.querySelector('.sl-deck[data-deck="${pid}"] .open'))`);
    await cold.click(`.sl-deck[data-deck="${pid}"] .open`);
    await cold.until(`document.querySelectorAll('${ED} .sl-ti .sl-thumb .cs-stage').length === 3`);
    await pickSlide(cold, 2);
    await cold.js('document.fonts.ready.then(() => true)');
    await wait(500);
    const big2 = await cold.js(`${textHeights(`${ED} .sl-stagebox .cs-stage`)}[0]`);
    const thumbs2 = await cold.js(`${textHeights(`${ED} .sl-ti .sl-thumb .cs-stage`)}`);
    const big1 = thumbs2[0];
    check('h: "Opening · Handbook · Store" (150 px) wraps the same in its thumbnail and on the big slide (cold window)', JSON.stringify(thumbs2[1]) === JSON.stringify(big2), JSON.stringify({ big: big2, thumb: thumbs2[1], slide1Thumb: big1 }));
    // Its title is two lines of 150 px in a box 190 px high: it spills over the line under it,
    // on the big slide and the TV alike (what the mock-up's thumbnail showed).
    const spill = await cold.js(`(() => { const b = document.querySelectorAll('${ED} .sl-stagebox .cs-stage > .cs-item[data-kind="text"]')[1]; return { box: b.offsetHeight, words: b.querySelector('.cs-text-body').offsetHeight }; })()`);
    ctx.log('  note: slide 2 title box', JSON.stringify(spill), spill.words > spill.box ? '(the words are taller than their box)' : '');
    await cold.snap('h5-editor-parity-slide2');
    const crop = await cold.rect(`${ED} .sl-ti:nth-child(2) .sl-thumb`);
    const img = await cold.capture({ x: Math.round(crop.l), y: Math.round(crop.t), width: Math.round(crop.w), height: Math.round(crop.h) });
    fs.writeFileSync(path.join(ctx.shots, 'h5b-thumb-slide2.png'), img.resize({ width: Math.round(crop.w * 3) }).toPNG());
    await closeEditor(cold);
  } finally {
    ctx.host.wins.desk = desk.bw;
    cold.bw.destroy();
  }
}

/* ── Between two slides: the TV fades through black (never the church logo, never the code) ── */

async function betweenStep(ctx) {
  const { tv, check } = ctx;
  let st = await deskState(ctx);
  let flat = planFlat(st.plan).filter((e) => e.item.kind === 'slide');
  if (flat.length < 2) {
    // Run alone: present any stored deck through the desk's own castDesk.presentDeck.
    const any = (await deckIndex(ctx)).decks.find((d) => d.slides >= 2);
    if (any) await ctx.desk.js(`window.castDesk.presentDeck(${JSON.stringify(await deckOf(ctx, any.id))}).then((r) => r.ok)`);
    st = await deskState(ctx);
    flat = planFlat(st.plan).filter((e) => e.item.kind === 'slide');
  }
  if (flat.length < 2) { check('between: two slides in the plan', false); return; }
  await ctx.api('POST', '/v1/cast/desk/plan/show', { id: flat[0].id });
  await tv.until(`(() => { const st = [...document.querySelectorAll('.slide-host .cs-stage')].pop(); return st && st.dataset.slide === ${JSON.stringify(flat[0].item.slide)}; })()`, { ms: 10000 });
  await wait(1500);
  // Sample, every frame, what shows through: the house slide (logo) or the code card.
  await tv.js(`window.__between = { house: 0, card: 0, frames: 0, stop: false };
    (function f() { const w = window.__between; if (w.stop) return; w.frames += 1;
      const op = (id) => { const e = document.getElementById(id); if (!e || e.hidden) return 0; const cs = getComputedStyle(e); return cs.display === 'none' || cs.visibility === 'hidden' ? 0 : Number(cs.opacity); };
      const layer = document.getElementById('show'); const lop = layer && !layer.hidden ? Number(getComputedStyle(layer).opacity) : 0;
      if (lop < 0.99 && op('house') > 0.01) w.house += 1;
      if (lop < 0.99 && op('card') > 0.01 && !document.getElementById('card').classList.contains('is-away')) w.card += 1;
      requestAnimationFrame(f); })(); 0`);
  const frames = [];
  const t0 = Date.now();
  await ctx.api('POST', '/v1/cast/desk/plan/show', { id: flat[1].id });
  while (Date.now() - t0 < 1400) {
    frames.push(await tv.bw.webContents.capturePage());
    await wait(40);
  }
  const seen = await tv.js(`(() => { window.__between.stop = true; return window.__between; })()`);
  check('between: changing slides never shows the church logo through the fade', seen.house === 0, JSON.stringify(seen));
  // Save the frame with the most non-black, non-slide pixels in the middle (the logo), for a look.
  frames.forEach((img, i) => { if (i % 4 === 0) fs.writeFileSync(path.join(ctx.shots, `between-${String(i).padStart(2, '0')}.png`), img.resize({ width: 480 }).toPNG()); });
}

/* ── 12.1: transitions, builds and background music, end to end ── */

/** The TV's sounds: one entry a player (#sounds audio). */
const tvSounds = (tv) => tv.js(`[...document.querySelectorAll('#sounds audio')].map((a) => ({ asset: a.dataset.asset, paused: a.paused, t: Math.round(a.currentTime * 10) / 10, loop: a.loop, muted: a.muted, mark: a.__mark || '' }))`);
/** The built items the TV shows now: "<step>:<shown|hidden>" each. */
const tvBuilds = (tv) => tv.js(`(() => { const st = [...document.querySelectorAll('.slide-host .cs-stage')].pop(); return st ? [...st.querySelectorAll(':scope > .cs-item[data-build]')].map((b) => b.dataset.build + ':' + (getComputedStyle(b).visibility === 'hidden' ? 'hidden' : 'shown')) : []; })()`);
/** Set an inspector <select> by its label, as a person would. */
const pickOption = (page, label, value) => page.js(`(() => { const s = document.querySelector('${ED} .sl-insp select[aria-label=${JSON.stringify(label)}]'); if (!s) throw new Error('no select ' + ${JSON.stringify(label)}); s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
/** Watch the TV for the next slide coming in over the one up: what its transition animated. */
const watchTurn = (tv) => tv.js(`(() => {
  window.__turn = null;
  const show = document.getElementById('show');
  const mo = new MutationObserver(() => {
    const hosts = show.querySelectorAll('.slide-host');
    if (hosts.length < 2 || window.__turn) return;
    const next = hosts[hosts.length - 1];
    const look = () => {
      if (next.style.visibility === 'hidden') { requestAnimationFrame(look); return; }
      window.__turn = { props: next.getAnimations().map((a) => Object.keys(a.effect.getKeyframes()[0]).filter((k) => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)).join()), ms: next.getAnimations().map((a) => a.effect.getTiming().duration) };
      mo.disconnect();
    };
    look();
  });
  mo.observe(show, { childList: true });
  return true;
})()`);
/** A few frames of the TV while a change plays (capturePage: never the screen). */
async function filmTv(ctx, name, ms = 900) {
  const t0 = Date.now();
  let i = 0;
  while (Date.now() - t0 < ms) {
    const img = await ctx.tv.bw.webContents.capturePage();
    if (i % 2 === 0) fs.writeFileSync(path.join(ctx.shots, `${name}-${String(i).padStart(2, '0')}.png`), img.resize({ width: 640 }).toPNG());
    i += 1;
    await wait(60);
  }
}

async function motionStep(ctx) {
  const { desk, tv, check } = ctx;
  // A new slideshow: slide 1 holds the music (kept playing through its section), slide 2 pushes
  // in with two builds, slide 3 wipes in.
  await openSlidesPlace(desk);
  const beforeIds = new Set((await deckIndex(ctx)).decks.map((d) => d.id));
  await desk.clickText('#slides-lib button', 'New slideshow');
  await desk.until(`Boolean(document.querySelector('${ED} .sl-stagebox .cs-stage'))`, { what: 'the editor on a new slideshow' });
  await desk.js(`document.querySelector('${ED} .sl-title input').select()`);
  await desk.type('Motion E2E');
  await desk.sendKey('Enter');
  await moreOptions(desk);
  const id = (await deckIndex(ctx)).decks.map((d) => d.id).find((x) => !beforeIds.has(x));
  ctx.motionDeck = id;
  // Insert > Sound... (the file picker answered by the harness).
  await desk.queueFiles({ name: 'music.mp3', type: 'audio/mpeg' });
  await desk.clickText(`${ED} .sl-top button`, 'Layout');
  await desk.clickText('.sl-menu button', 'Sound');
  await desk.until(`Boolean(document.querySelector('${ED} .sl-stagebox .cs-audio svg.cs-speaker'))`, { ms: 30000, what: 'the speaker on the slide' });
  await desk.until(`Boolean(document.querySelector('${ED} .sl-insp [aria-label="Keep playing into the next slides of this section"]'))`, { what: 'the sound\'s settings' });
  await desk.click(`${ED} .sl-insp [aria-label="Keep playing into the next slides of this section"]`);
  await desk.click(`${ED} .sl-insp [aria-label="Loop"]`);
  await saved(desk);
  let deck = await deckOf(ctx, id);
  const song = deck.slides[0].items.find((i) => i.kind === 'audio');
  check('m: a sound goes up as an asset and onto slide 1, kept playing and looping', song && /^a[a-z0-9]+$/.test(song.asset) && song.keep === true && song.loop === true, JSON.stringify(song));
  const read = song && await ctx.api('GET', `/v1/cast/desk/slides/assets/${song.asset}`);
  check('m: the Worker took the MP3 (audio/mpeg, its first bytes checked)', read && read.status === 200);
  await desk.snap('m1-editor-sound');

  // Slide 2 (Title + text): Push, and its title fades in then its words rise.
  await desk.clickText(`${ED} .sl-rail button`, 'New slide');
  await desk.until(`document.querySelectorAll('${ED} .sl-ti').length === 2`);
  await saved(desk);
  deck = await deckOf(ctx, id);
  const s2 = deck.slides[1];
  const title2 = s2.items.find((i) => i.kind === 'text' && i.size === 110);
  const body2 = s2.items.find((i) => i.kind === 'text' && i.size === 56);
  await desk.js(`document.querySelector('${ED} .sl-vp').focus()`);
  await desk.sendKey('Escape');
  await desk.until(`Boolean(document.querySelector('${ED} .sl-insp button[aria-label="Push"]'))`, { what: 'the slide\'s Transition' });
  await desk.click(`${ED} .sl-insp button[aria-label="Push"]`);
  for (const [it, effect] of [[title2, 'fade'], [body2, 'rise']]) {
    const r = await itemRect(desk, it.id);
    await desk.realClick(r.x, r.y);
    await desk.until(`Boolean(document.querySelector('${ED} .sl-insp select[aria-label="Build"]'))`, { what: 'the item\'s Build' });
    await pickOption(desk, 'Build', effect);
    await wait(250);
  }
  const badges = await desk.js(`[...document.querySelectorAll('${ED} .sl-buildno')].map((b) => b.textContent)`);
  check('m: each built item wears its step on the canvas', JSON.stringify(badges) === '["1","2"]', JSON.stringify(badges));
  // Slide 3 (Title + text): Wipe; no sound of its own.
  await desk.clickText(`${ED} .sl-rail button`, 'New slide');
  await desk.until(`document.querySelectorAll('${ED} .sl-ti').length === 3`);
  await desk.js(`document.querySelector('${ED} .sl-vp').focus()`);
  await desk.sendKey('Escape');
  await desk.until(`Boolean(document.querySelector('${ED} .sl-insp button[aria-label="Wipe"]'))`);
  await desk.click(`${ED} .sl-insp button[aria-label="Wipe"]`);
  await saved(desk);
  const notes = await desk.js(`[...document.querySelectorAll('${ED} .sl-ti')].map((li) => (li.querySelector('.motion') || {}).textContent || '')`);
  check('m: each thumbnail says its motion and sound plainly', JSON.stringify(notes) === JSON.stringify(['Sound', 'Push · 2 builds', 'Wipe']), JSON.stringify(notes));
  deck = await deckOf(ctx, id);
  check('m: the saved deck: slide 2 pushes with two builds, slide 3 wipes', deck.slides[1].transition && deck.slides[1].transition.kind === 'push' && deck.slides[1].items.filter((i) => i.build).map((i) => `${i.build.order}:${i.build.effect}`).join() === '1:fade,2:rise' && deck.slides[2].transition && deck.slides[2].transition.kind === 'wipe',
    JSON.stringify(deck.slides.map((s) => ({ t: s.transition, b: s.items.filter((i) => i.build).map((i) => i.build) }))));
  await desk.snap('m2-editor-builds');
  // Preview slide 2 in the canvas: the push from slide 1, then each build.
  await pickSlide(desk, 2);
  await editorMore(desk, 'Preview this slide');
  await desk.until(`/^Push/.test((document.querySelector('${ED} .sl-pvcap') || {}).textContent || '')`, { ms: 5000, what: 'the preview playing' });
  await desk.until(`(document.querySelector('${ED} .sl-pvcap') || {}).textContent === 'Build 1 of 2'`, { ms: 5000, what: 'the preview\'s first build' });
  await wait(300);
  const pv = await desk.capture();
  fs.writeFileSync(path.join(ctx.shots, 'm3-editor-preview-build1.png'), pv.toPNG());
  const pvDone = await desk.until(`!document.querySelector('${ED} .sl-preview')`, { ms: 8000, what: 'the preview to finish' }).then(() => true, () => false);
  check('m: Preview plays the slide\'s transition and builds in the canvas, then gets out of the way', pvDone);

  // Present: slide 1 up, its music playing (muted: this computer never plays sound).
  await editorMore(desk, 'Present from the start');
  await tv.until(`(() => { const st = [...document.querySelectorAll('.slide-host .cs-stage')].pop(); return st && st.dataset.slide === ${JSON.stringify(deck.slides[0].id)}; })()`, { ms: 15000, what: 'slide 1 on the TV' });
  const playing = await tv.until(`(() => { const a = document.querySelector('#sounds audio'); return a && !a.paused && a.currentTime > 0.3 ? a.dataset.asset : ''; })()`, { ms: 20000, what: 'the music playing on the TV' }).catch(() => '');
  check('m: slide 1\'s music plays on the TV (the window muted, as always here)', playing === song.asset, playing);
  check('m: the speaker is never drawn on the TV', await tv.js(`(() => { const b = document.querySelector('.slide-host .cs-item[data-kind="audio"]'); return !b || getComputedStyle(b).visibility === 'hidden'; })()`));
  await tv.js(`document.querySelector('#sounds audio').__mark = 'first'; true`);
  await closeEditor(desk);
  await desk.click('#place-tv');
  await wait(800);

  // N: slide 2 pushes in, its builds hidden; the music plays on (the same player, not restarted).
  const t1 = (await tvSounds(tv))[0].t;
  await watchTurn(tv);
  await desk.js(`document.activeElement && document.activeElement.blur(); document.body.focus()`);
  await desk.sendKey('n');
  await filmTv(ctx, 'm4-tv-push');
  await tv.until(`(() => { const st = [...document.querySelectorAll('.slide-host .cs-stage')]; return st.length === 1 && st[0].dataset.slide === ${JSON.stringify(deck.slides[1].id)}; })()`, { ms: 10000, what: 'slide 2 on the TV' });
  const turn = await tv.js('window.__turn');
  check('m: N brings slide 2 in with its Push (drawn over slide 1, never through black)', turn && turn.props.join() === 'transform', JSON.stringify(turn));
  let builds = await tvBuilds(tv);
  check('m: slide 2 comes up with its built items hidden', JSON.stringify(builds) === '["1:hidden","2:hidden"]', JSON.stringify(builds));
  let sounds = await tvSounds(tv);
  check('m: the music plays on into slide 2 (same section), not started over', sounds.length === 1 && sounds[0].mark === 'first' && !sounds[0].paused && sounds[0].t >= t1, JSON.stringify(sounds));
  await tv.snap('m5-tv-slide2-build0');

  // N: build 1 (the title fades in); the desk's preview of the TV shows the same; N: build 2.
  await desk.sendKey('n');
  await tv.until(`(() => { const b = [...document.querySelectorAll('.slide-host .cs-stage > .cs-item[data-build="1"]')][0]; return b && getComputedStyle(b).visibility !== 'hidden'; })()`, { ms: 8000, what: 'build 1 on the TV' });
  await filmTv(ctx, 'm6-tv-build1', 600);
  builds = await tvBuilds(tv);
  check('m: N reveals build 1 on the TV (the slide stays up)', JSON.stringify(builds) === '["1:shown","2:hidden"]', JSON.stringify(builds));
  const deskPv = await desk.until(`(() => { const b = [...document.querySelectorAll('#ctl-pdf .slide-native .cs-item[data-build]')]; return b.length === 2 && b[0].style.visibility === '' && b[1].style.visibility === 'hidden' ? 'ok' : ''; })()`, { ms: 8000, what: 'the desk\'s preview at build 1' }).catch((e) => e.message);
  check('m: the desk\'s preview of the TV shows the same build state', deskPv === 'ok', deskPv);
  const nextWords = await desk.text('#plan-next-sub');
  check('m: the plan\'s Next says it will reveal the next part', /^Build 2 of 2/.test(nextWords), nextWords);
  await desk.snap('m7-desk-build1');
  await desk.sendKey('n');
  await tv.until(`(() => { const b = [...document.querySelectorAll('.slide-host .cs-stage > .cs-item[data-build="2"]')][0]; return b && getComputedStyle(b).visibility !== 'hidden'; })()`, { ms: 8000, what: 'build 2 on the TV' });
  await tv.snap('m8-tv-slide2-build2');
  // Back (←): build 2 hides again; → shows it again.
  await desk.sendKey('Left');
  await tv.until(`(() => { const b = [...document.querySelectorAll('.slide-host .cs-stage > .cs-item[data-build="2"]')][0]; return b && getComputedStyle(b).visibility === 'hidden'; })()`, { ms: 8000, what: 'build 2 hidden by Back' });
  check('m: Back steps a build back (the slide stays up)', (await tvNow(tv)).slide === deck.slides[1].id);
  await desk.sendKey('Right');
  await tv.until(`(() => { const b = [...document.querySelectorAll('.slide-host .cs-stage > .cs-item[data-build="2"]')][0]; return b && getComputedStyle(b).visibility !== 'hidden'; })()`, { ms: 8000, what: 'build 2 shown again' });

  // N: slide 3 wipes in; the music still plays.
  await watchTurn(tv);
  await desk.sendKey('n');
  await filmTv(ctx, 'm9-tv-wipe');
  await tv.until(`(() => { const st = [...document.querySelectorAll('.slide-host .cs-stage')]; return st.length === 1 && st[0].dataset.slide === ${JSON.stringify(deck.slides[2].id)}; })()`, { ms: 10000, what: 'slide 3 on the TV' });
  const turn3 = await tv.js('window.__turn');
  check('m: N brings slide 3 in with its Wipe', turn3 && turn3.props.join() === 'clipPath', JSON.stringify(turn3));
  sounds = await tvSounds(tv);
  check('m: the music plays on into slide 3', sounds.length === 1 && sounds[0].mark === 'first' && !sounds[0].paused, JSON.stringify(sounds));

  // Back into slide 2: shown whole (every build), as PowerPoint does.
  await desk.sendKey('Left');
  await tv.until(`(() => { const st = [...document.querySelectorAll('.slide-host .cs-stage')]; return st.length === 1 && st[0].dataset.slide === ${JSON.stringify(deck.slides[1].id)}; })()`, { ms: 10000, what: 'slide 2 again' });
  builds = await tvBuilds(tv);
  check('m: Back into a slide shows it whole', JSON.stringify(builds) === '["1:shown","2:shown"]', JSON.stringify(builds));

  // Black stops the music; Show again leaves it stopped (slide 2 has no sound of its own).
  await desk.click('#btn-black');
  await tv.until(`!document.getElementById('black').hidden`, { ms: 8000 });
  await tv.until(`document.querySelectorAll('#sounds audio').length === 0`, { ms: 5000, what: 'the music stopped by Black' }).catch(() => {});
  check('m: Black stops the music', (await tvSounds(tv)).length === 0);
  await desk.click('#btn-black');
  await tv.until(`document.getElementById('black').hidden`, { ms: 8000 });

  // Slide 1 again (its music starts again), then something from ANOTHER section: the music stops.
  const st = await deskState(ctx);
  const flat = planFlat(st.plan);
  const own = flat.find((e) => e.item.deck === id && e.item.slide === deck.slides[0].id);
  await ctx.api('POST', '/v1/cast/desk/plan/show', { id: own.id });
  await tv.until(`(() => { const a = document.querySelector('#sounds audio'); return a && !a.paused; })()`, { ms: 15000, what: 'the music again with slide 1' });
  const other = flat.find((e) => e.section !== own.section);
  if (other) {
    await ctx.api('POST', '/v1/cast/desk/plan/show', { id: other.id });
    const stopped = await tv.until(`document.querySelectorAll('#sounds audio').length === 0`, { ms: 10000 }).then(() => true, () => false);
    check('m: something from another section stops the music', stopped, `${other.section} / ${other.item.title || other.item.kind}`);
  } else check('m: another section to show', false, 'only one section in the plan');
  // Take it down: silence.
  await ctx.api('POST', '/v1/cast/desk/plan/show', { id: own.id });
  await tv.until(`(() => { const a = document.querySelector('#sounds audio'); return a && !a.paused; })()`, { ms: 15000 });
  await desk.click('#btn-down');
  const quiet = await tv.until(`document.getElementById('show').hidden && document.querySelectorAll('#sounds audio').length === 0`, { ms: 10000 }).then(() => true, () => false);
  check('m: Take it down stops the music', quiet);
  await tv.snap('m10-tv-down');
}

/* ── A deck deleted while one of its slides is up ── */

async function deleteStep(ctx) {
  const { desk, check } = ctx;
  const sample = ctx.imported && ctx.imported['sample.pptx'];
  if (!sample) { check('delete: the imported sample deck to delete', false); return; }
  let st = await deskState(ctx);
  const e = planFlat(st.plan).find((x) => x.item.deck === sample.id);
  await ctx.api('POST', '/v1/cast/desk/plan/show', { id: e.id });
  await ctx.tv.until(`(() => { const st = [...document.querySelectorAll('.slide-host .cs-stage')].pop(); return st && st.dataset.slide === ${JSON.stringify(e.item.slide)}; })()`, { ms: 10000 });
  await wait(2500); // the desk's own 2 s state read hears what is up
  await openSlidesPlace(desk);
  await desk.until(`Boolean(document.querySelector('.sl-deck[data-deck="${sample.id}"]'))`);
  await desk.js(`document.querySelector('.sl-deck[data-deck="${sample.id}"] button[aria-label^="More for"]').click()`);
  await desk.clickText('.sl-menu button', 'Delete');
  await desk.until(`Boolean(document.querySelector('.sl-dlg'))`);
  const words = await desk.text('.sl-dlg');
  check('delete: deleting a deck that is on the TV says so first', /on the TV/.test(words), words.slice(0, 160));
  await desk.snap('x1-delete-question');
  await desk.js(`[...document.querySelectorAll('.sl-dlg button')].find((b) => b.textContent.trim() === 'Delete').click()`);
  const house = await ctx.tv.until(`document.getElementById('show').hidden && !document.getElementById('house').classList.contains('is-away')`, { ms: 10000 }).then(() => true, () => false);
  check('delete: the TV goes to the house slide when the deck on it is deleted', house);
  const gone = await ctx.api('GET', `/v1/cast/desk/slides/${sample.id}`);
  check('delete: the deck is gone from the Worker', gone.status === 404, `status ${gone.status}`);
  const bg = sample.slides[0].background.asset;
  const a = bg ? await ctx.api('GET', `/v1/cast/desk/slides/assets/${bg}`) : { status: 404 };
  check('delete: its background pictures are deleted with it (no other deck uses them)', a.status === 404, `status ${a.status}`);
  st = await deskState(ctx);
  const left = planFlat(st.plan).filter((x) => x.item.deck === sample.id);
  check('delete: its slides leave the plan (Next never walks into slides that are gone)', left.length === 0 && !st.plan.sections.some((x) => x.title === sample.title), `${left.length} left; sections ${st.plan.sections.map((x) => x.title).join(' | ')}`);
  await desk.click('#place-tv');
  await wait(2500);
  const rows = await desk.js(`[...document.querySelectorAll('#plan-list .cs-stage')].length`);
  check('delete: the desk\'s plan redraws without them', rows === planFlat(st.plan).filter((x) => x.item.kind === 'slide').length, `${rows} slide thumbnails`);
  await desk.snap('x2-desk-after-delete');
  await ctx.tv.snap('x2-tv-after-delete');
}

/* ── s. The super simple desk (owner 2026-12-01; mock-ups cast-mockups/v12-simple/shots): the
   main screen, Add, More, Edit, Connect a phone, a video's controls, the editor's small panel
   and More options; at 1920 x 1080 and 1366 x 768, light and dark. ── */

async function simpleStep(ctx) {
  const { desk, check } = ctx;
  const { nativeTheme } = require('electron');
  const size = async (w, h) => { desk.bw.setContentSize(w, h); await wait(600); };
  await desk.click('#place-tv');
  // Something up first (the first slide of the authored deck), so the picture is the TV's.
  const st = await deskState(ctx);
  const first = planFlat(st.plan).find((e) => e.item.kind === 'slide');
  if (first) await ctx.api('POST', '/v1/cast/desk/plan/show', { id: first.id });
  await wait(2500);
  for (const [w, h] of [[1920, 1080], [1366, 768]]) {
    for (const theme of ['light', 'dark']) {
      nativeTheme.themeSource = theme;
      await size(w, h);
      await desk.snap(`s-${w}-${theme}-1-home`);
      if (theme === 'dark') continue;
      // Add: seven tiles.
      await desk.click('#btn-add');
      await desk.until(`!document.getElementById('add-dlg').hidden`);
      const tiles = await desk.js(`[...document.querySelectorAll('.tiles .tile b')].map((b) => b.textContent)`);
      check(`s: Add asks one question with seven tiles (${w})`, tiles.join() === 'Slides,PowerPoint,Video,Verse,Picture,Countdown,Words', tiles.join(', '));
      await desk.snap(`s-${w}-light-2-add`);
      await desk.click('.tiles .tile[aria-controls="p-video"]');
      await desk.until(`!document.getElementById('add-foot').hidden`);
      await desk.snap(`s-${w}-light-3-add-video`);
      await desk.click('#drawer-close');
      // More, with the list in Edit.
      await desk.click('#plan-edit');
      await desk.click('#btn-more');
      await desk.until(`!document.getElementById('more-menu').hidden`);
      await desk.snap(`s-${w}-light-4-more-edit`);
      await desk.click('#btn-more');
      await desk.click('#plan-edit');
      // Connect a phone.
      await desk.click('#btn-connect');
      await desk.until(`!document.getElementById('conn-dlg').hidden`);
      await desk.snap(`s-${w}-light-8-connect`);
      await desk.click('#conn-close');
    }
  }
  nativeTheme.themeSource = 'light';
  await size(1920, 1080);
  // Take it down: small, beside Black, while something is up.
  const geo = await desk.js(`(() => { const b = document.getElementById('btn-black').getBoundingClientRect(); const d = document.getElementById('btn-down').getBoundingClientRect(); return { beside: Math.abs(b.top - d.top) < 2 && d.left >= b.right && d.left - b.right < 16, smaller: d.width < b.width, shown: !document.getElementById('btn-down').hidden }; })()`);
  check('s: Take it down sits small beside Black while something is up', geo.beside && geo.smaller && geo.shown, JSON.stringify(geo));
  // A video file shown now: play / pause, the time bar and volume under the picture.
  check('s: no video up, no video controls', await desk.js(`document.getElementById('ctl-video').hidden`));
  await desk.click('#btn-add');
  await desk.click('.tiles .tile[aria-controls="p-video"]');
  await desk.click('#tab-p-clip');
  await desk.js(`(() => { const c = document.getElementById('add-now'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await desk.queueFiles({ name: 'clip.mp4', type: 'video/mp4' });
  await desk.click('#add-go');
  const vid = await desk.until(`!document.getElementById('ctl-video').hidden && document.getElementById('add-dlg').hidden`, { ms: 30000, what: 'the video controls under the picture' }).then(() => true, () => false);
  check('s: a video up: play / pause and volume under the picture, and Add closed itself', vid);
  await desk.until(`!document.getElementById('tv-progress').hidden`, { ms: 8000 }).catch(() => {});
  await desk.snap('s-1920-light-video');
  await desk.click('#btn-down');
  const gone = await desk.until(`document.getElementById('ctl-video').hidden`, { ms: 8000 }).then(() => true, () => false);
  check('s: taken down: the video controls go with it', gone);
  // The editor: the small panel by a text box, then More options.
  await openDeck(desk, ctx.authored, { simple: true });
  const box = await desk.js(`(() => { const t = [...document.querySelectorAll('${ED} .sl-stagebox .cs-item')].filter((i) => i.querySelector('.cs-text-body')).sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0]; if (!t) return null; const r = t.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  if (box) await desk.realClick(box.x, box.y);
  const floaty = await desk.until(`!document.querySelector('${ED} .sl-floaty').hidden`, { ms: 4000 }).then(() => true, () => false);
  check('s: the editor: a text box picked shows the small panel beside it (size, colour, B, I, More options)', floaty);
  await desk.snap('s-1920-light-5-editor-simple');
  await desk.click(`${ED} .sl-floaty .moreo`);
  const side = await desk.until(`document.getElementById('slides-editor').dataset.more === 'true' && getComputedStyle(document.querySelector('${ED} .sl-side')).display !== 'none'`, { ms: 4000 }).then(() => true, () => false);
  check('s: More options opens the full side panel', side);
  await desk.snap('s-1920-light-6-editor-more');
  await size(1366, 768);
  await desk.snap('s-1366-light-6-editor-more');
  await desk.click(`${ED} .sl-sidehead button`);
  await desk.snap('s-1366-light-5-editor-simple');
  await closeEditor(desk);
  await desk.click('#place-tv');
  await size(1600, 900);
}

const STEPS = [
  ['author', authorStep],
  ['import', importStep],
  ['present', presentStep],
  ['media', mediaStep],
  ['phone', phoneStep],
  ['offon', offOnStep],
  ['thumbs', thumbsStep],
  ['parity', parityStep],
  ['between', betweenStep],
  ['simple', simpleStep],
  ['motion', motionStep],
  ['delete', deleteStep],
];

module.exports = { run, makeFixtures, STEPS, wait };
