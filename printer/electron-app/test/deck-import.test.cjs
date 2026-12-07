'use strict';
// Cast slides (KVBC Awana 12): a PowerPoint imported as editable slides on the lobby computer
// (src/display/deck-import.js; docs/CAST-SLIDES-FORMAT.md section 6). The first part uses fakes
// (no PowerPoint): the script takes paths only through the environment, points become stage
// pixels, PowerPoint's BGR colours become #rrggbb, warnings, limits, the temp folder goes,
// and the bridge answers the desk window alone. The last part imports for real with this
// computer's PowerPoint, and runs only when asked: AWANA_REAL_POWERPOINT=1 (it starts
// PowerPoint, with no window and no sound; AWANA_REAL_POWERPOINT_OUT=<folder> keeps what it made).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { spawn: realSpawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const {
  createDeckImport, deckFromPowerPoint, stageScale, bgrToHex, fontHere, titleFrom, pngSize,
  IMPORT_PS, DECK_FILE_MAX, SLIDES_MAX, SLIDE_ITEMS_MAX,
} = require('../src/display/deck-import');

const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4]);
const OLE = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0]);
/** A real (tiny) PNG of w x h, one colour. */
function png(w = 2, h = 2) {
  const crcTable = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h, 0x80); for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** What the script would have read: a 16:9 deck (960 x 540 pt) by default. */
function rawDeck(over = {}) {
  return {
    width: 960, height: 540, total: 1, exportW: 1920, exportH: 1080, fonts: ['Arial', 'Calibri', 'Segoe UI Bold'],
    slides: [{ png: 'slide-001.png', hidden: 0, notes: 'Say hello\rthen go', warnings: [], shapes: [{
      left: 100, top: 50, width: 400, height: 100, rotation: 0, anchor: 3, mL: 7.2, mR: 7.2, mT: 3.6, mB: 3.6, caps: 0,
      paragraphs: [{ align: 2, within: 1, lineRule: -1, bulletType: 0, bulletChar: 0, bulletNumber: 0, size: 32, runs: [
        { text: 'Bring your ', font: 'Arial', size: 32, bold: -1, italic: 0, underline: 0, rgb: 0x0000ff },
        { text: 'shares\r', font: 'Arial', size: 32, bold: 0, italic: -1, underline: -1, rgb: 0xff0000 },
      ] }],
    }] }],
    ...over,
  };
}

/** A fake PowerShell: checks what it was given, writes what the script would, then exits. */
function fakeSpawn({ raw = rawDeck(), pngs, code = 0, lines = ['RUNNING:0', 'PID:4321', 'SLIDE:1/1', 'DONE'], hang = false } = {}) {
  const calls = [];
  const spawn = (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    const child = new EventEmitter();
    child.stdout = new EventEmitter(); child.stdout.setEncoding = () => {};
    child.stderr = new EventEmitter();
    child.killed = false;
    child.kill = () => { child.killed = true; setImmediate(() => child.emit('exit', null)); };
    setImmediate(() => {
      const env = opts.env;
      if (!hang && code === 0) {
        fs.writeFileSync(env.AWANA_DECK_JSON, JSON.stringify(raw));
        for (const s of raw.slides) fs.writeFileSync(path.join(env.AWANA_DECK_DIR, s.png), pngs ? pngs(s) : png());
      }
      for (const l of lines) child.stdout.emit('data', `${l}\r\n`);
      if (!hang) child.emit('exit', code);
    });
    return child;
  };
  return { spawn, calls };
}

const tmpRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), 'deck-import-test-'));

describe('the PowerShell script (fixed text, paths only through the environment)', () => {
  it('reads the file and both outputs from AWANA_DECK_* and names no path of its own', () => {
    for (const v of ['$env:AWANA_DECK_IN', '$env:AWANA_DECK_DIR', '$env:AWANA_DECK_JSON']) assert.ok(IMPORT_PS.includes(v), v);
    assert.doesNotMatch(IMPORT_PS, /[A-Za-z]:\\\\?(Users|Windows|temp)/i);
    assert.doesNotMatch(IMPORT_PS, /\$\{/, 'nothing interpolated into it');
  });
  it('macros off, read-only with no window, closed unsaved, PowerPoint quit only when it was not running', () => {
    assert.match(IMPORT_PS, /\$pp\.AutomationSecurity = 3/);
    assert.match(IMPORT_PS, /\$pp\.Presentations\.Open\(\$env:AWANA_DECK_IN, -1, 0, 0\)/);
    assert.match(IMPORT_PS, /\$pres\.Saved = -1/);
    assert.doesNotMatch(IMPORT_PS, /\.Save(As)?\(/);
    assert.match(IMPORT_PS, /if \(-not \$wasRunning\) \{ try \{ \$pp\.Quit\(\) \} catch \{\} \}/);
    assert.match(IMPORT_PS, /\$sld\.Export\(\(Join-Path \$env:AWANA_DECK_DIR \$png\), 'PNG', \$exportW, \$exportH\)/);
  });
  it('hides a plain text box, and only empties one with a fill or an outline (its shape stays in the picture)', () => {
    assert.match(IMPORT_PS, /foreach \(\$h in \$toHide\) \{ \$h\.Visible = 0 \}/);
    assert.match(IMPORT_PS, /\$c\.TextFrame\.TextRange\.Text = ''/);
  });
  it('the limits match the module\'s', () => {
    assert.match(IMPORT_PS, new RegExp(`\\$MAX_SLIDES = ${SLIDES_MAX}; \\$MAX_ITEMS = ${SLIDE_ITEMS_MAX}`));
  });
});

describe('units, colours and words', () => {
  it('a 16:9 deck: x, y, w, h = pt x 1920 / width; font px = pt x 1080 / height', () => {
    assert.deepEqual(stageScale(960, 540), { s: 2, ox: 0, oy: 0, wide: true });
    assert.equal(stageScale(720, 405).s, 1920 / 720);
    assert.ok(Math.abs(stageScale(720, 405).s - 1080 / 405) < 1e-9);
    const four3 = stageScale(720, 540); // fitted whole, bars at the sides
    assert.equal(four3.s, 2); assert.equal(four3.ox, 240); assert.equal(four3.oy, 0); assert.equal(four3.wide, false);
  });
  it('PowerPoint\'s Color.RGB is BGR', () => {
    assert.equal(bgrToHex(0x0000ff), '#ff0000');
    assert.equal(bgrToHex(0xff0000), '#0000ff');
    assert.equal(bgrToHex(0x00ff00), '#00ff00');
    assert.equal(bgrToHex(0x336699), '#996633');
    assert.equal(bgrToHex(-1), '#000000');
    assert.equal(bgrToHex('x'), '#000000');
  });
  it('fonts: the registry\'s "Family Style" names count; Jost and Almarai always do', () => {
    const installed = new Set(['arial', 'segoe ui bold']);
    assert.equal(fontHere('Arial', installed), true);
    assert.equal(fontHere('Segoe UI', installed), true);
    assert.equal(fontHere('Jost', installed), true);
    assert.equal(fontHere('Bebas Neue', installed), false);
  });
  it('the title is the file\'s name', () => {
    assert.equal(titleFrom('Store Night.pptx'), 'Store Night');
    assert.equal(titleFrom('C:\\x\\a.b.ppt'), 'a.b');
    assert.equal(titleFrom(''), 'Imported slides');
    assert.equal(titleFrom(`${'x'.repeat(100)}.pptx`).length, 80);
  });
});

describe('deckFromPowerPoint (what the script read -> the slide format)', () => {
  it('a text box becomes a text item in place, inside its margins, with its runs', () => {
    const { deck, report } = deckFromPowerPoint(rawDeck(), { name: 'Store Night.pptx' });
    assert.equal(deck.v, 1);
    assert.equal(deck.title, 'Store Night');
    assert.equal(deck.slides.length, 1);
    const s = deck.slides[0];
    assert.deepEqual(s.background, { fit: 'cover' });
    assert.equal(s.notes, 'Say hello\nthen go');
    assert.equal(s.hidden, undefined);
    assert.deepEqual(s.items, [{
      id: '', kind: 'text', x: 214.4, y: 107.2, w: 771.2, h: 185.6, valign: 'middle',
      font: 'Arial', size: 64, weight: 400, color: '#ff0000', lineHeight: 1.2, letterSpacing: 0,
      paragraphs: [{ align: 'center', runs: [
        { text: 'Bring your ', bold: true },
        { text: 'shares', italic: true, underline: true, color: '#0000ff' },
      ] }],
    }]);
    assert.deepEqual(report, [{ slide: 1, warnings: [] }]);
  });
  it('rotation, anchors, caps, all-bold as weight 700, line breaks, bullets, joined runs, line spacing in points', () => {
    const raw = rawDeck();
    raw.slides[0].shapes = [{
      left: 0, top: 0, width: 200, height: 100, rotation: 345, anchor: 4, mL: 0, mR: 0, mT: 0, mB: 0, caps: -1,
      paragraphs: [
        { align: 3, within: 36, lineRule: 0, bulletType: 1, bulletChar: 0xa7, size: 24, runs: [
          { text: 'One', font: 'Calibri', size: 24, bold: -1, rgb: 0 }, { text: ' two\u000bthree', font: 'Calibri', size: 24, bold: -1, rgb: 0 }] },
        { align: 4, within: 1, lineRule: -1, bulletType: 2, bulletNumber: 3, size: 24, runs: [{ text: 'four', font: 'Calibri', size: 24, bold: -1, rgb: 0 }] },
      ],
    }];
    const it0 = deckFromPowerPoint(raw).deck.slides[0].items[0];
    assert.equal(it0.rotate, -15);
    assert.equal(it0.valign, 'bottom');
    assert.equal(it0.caps, true);
    assert.equal(it0.weight, 700);
    assert.equal(it0.lineHeight, 1.5);
    assert.deepEqual(it0.paragraphs, [
      { align: 'right', runs: [{ text: '• One two' }] },
      { align: 'right', runs: [{ text: 'three' }] },
      { align: 'justify', runs: [{ text: '3. four' }] },
    ]);
  });
  it('a hidden slide comes along marked hidden; an empty box is no item', () => {
    const raw = rawDeck();
    raw.slides[0].hidden = -1;
    raw.slides[0].shapes[0].paragraphs = [{ align: 1, runs: [{ text: '   \r', font: 'Arial', size: 20, rgb: 0 }] }];
    const s = deckFromPowerPoint(raw).deck.slides[0];
    assert.equal(s.hidden, true);
    assert.deepEqual(s.items, []);
  });
  it('warnings: a missing font (once a deck), groups, tables, SmartArt, video, animation, transition', () => {
    const raw = rawDeck();
    raw.slides[0].shapes[0].paragraphs[0].runs[1].font = 'Bebas Neue';
    raw.slides[0].warnings = ['group', 'table', 'smartart', 'media', 'animation', 'transition', 'group', 'nonsense'];
    raw.slides.push({ ...raw.slides[0], png: 'slide-002.png', warnings: [] });
    raw.total = 2;
    const { deck, report } = deckFromPowerPoint(raw);
    assert.deepEqual(report[0].warnings, [
      'A text box inside a group stays part of the picture (it cannot be edited).',
      'Text in a table stays part of the picture.',
      'SmartArt stays part of the picture.',
      'A video or sound on this slide stays a still picture.',
      'Animations were left out.',
      'The slide transition was left out.',
      "'Bebas Neue' is not on this computer: drawn in Jost",
    ]);
    assert.deepEqual(report[1].warnings, []);
    assert.equal(deck.slides[0].items[0].paragraphs[0].runs[1].font, 'Bebas Neue', 'the name kept: a computer that has it draws it');
  });
  it('a 4:3 deck is fitted whole: contain on black, items moved in by the bar', () => {
    const raw = rawDeck({ width: 720, height: 540 });
    const { deck, report } = deckFromPowerPoint(raw);
    assert.deepEqual(deck.slides[0].background, { color: '#000000', fit: 'contain' });
    assert.equal(deck.slides[0].items[0].x, 240 + 214.4);
    assert.match(report[0].warnings[0], /not 16:9/);
  });
  it('limits: 200 slides, 60 items a slide, 60 paragraphs a box, 2000 characters a run, notes 4000', () => {
    const shape = rawDeck().slides[0].shapes[0];
    const many = Array.from({ length: 205 }, (_, i) => ({ png: `slide-${String(i + 1).padStart(3, '0')}.png`, hidden: 0, notes: 'n'.repeat(5000), warnings: [], shapes: Array.from({ length: 61 }, () => shape) }));
    const { deck, report } = deckFromPowerPoint(rawDeck({ total: 205, slides: many }));
    assert.equal(deck.slides.length, 200);
    assert.equal(deck.slides[0].items.length, 60);
    assert.equal(deck.slides[0].notes.length, 4000);
    assert.ok(report[0].warnings.some((w) => /first 60 text boxes/.test(w)));
    assert.ok(report[199].warnings.some((w) => /first 200 slides were imported \(this file has 205\)/.test(w)));
    const long = rawDeck();
    long.slides[0].shapes[0].paragraphs = Array.from({ length: 70 }, () => ({ align: 1, runs: [{ text: 'y'.repeat(2500), font: 'Arial', size: 20, rgb: 0 }] }));
    const r = deckFromPowerPoint(long);
    const item = r.deck.slides[0].items[0];
    assert.equal(item.paragraphs.length, 60);
    assert.equal(item.paragraphs[0].runs[0].text.length, 2000);
    assert.ok(r.report[0].warnings.some((w) => /cut to fit/.test(w)));
  });
  it('sizes stay inside the format: 8..600 px, w and h at least 4', () => {
    const raw = rawDeck();
    Object.assign(raw.slides[0].shapes[0], { width: 1, height: 1 });
    raw.slides[0].shapes[0].paragraphs[0].runs = [{ text: 'a', font: 'Arial', size: 2, rgb: 0 }, { text: 'b', font: 'Arial', size: 999, rgb: 0 }];
    const item = deckFromPowerPoint(raw).deck.slides[0].items[0];
    assert.equal(item.w, 4); assert.equal(item.h, 4);
    assert.deepEqual([item.size, item.paragraphs[0].runs[1].size].sort((a, b) => a - b), [8, 600]);
  });
  it('a single slide or run the script wrote as an object (PowerShell\'s JSON) still reads', () => {
    const raw = rawDeck();
    raw.slides = raw.slides[0];
    raw.slides.shapes = raw.slides.shapes[0];
    raw.slides.shapes.paragraphs = raw.slides.shapes.paragraphs[0];
    raw.slides.shapes.paragraphs.runs = raw.slides.shapes.paragraphs.runs[0];
    assert.equal(deckFromPowerPoint(raw).deck.slides[0].items[0].paragraphs[0].runs[0].text, 'Bring your ');
  });
});

describe('importDeck (with a fake PowerShell)', () => {
  it('hands PowerShell the paths in the environment only, returns the deck and the PNGs, deletes the folder', async () => {
    const tempDir = tmpRoot();
    const { spawn, calls } = fakeSpawn({ pngs: () => png(1920, 1080) });
    const logs = [];
    const imp = createDeckImport({ spawn, tempDir, powerPointAvailable: async () => true, log: (...a) => logs.push(a.join(' ')) });
    const r = await imp.importDeck(ZIP, 'Store Night.pptx');
    assert.equal(r.ok, true);
    assert.equal(r.deck.title, 'Store Night');
    assert.equal(r.backgrounds.length, 1);
    assert.deepEqual(pngSize(r.backgrounds[0]), { width: 1920, height: 1080 });
    assert.deepEqual(r.report, [{ slide: 1, warnings: [] }]);
    const { cmd, args, opts } = calls[0];
    assert.equal(cmd, 'powershell.exe');
    assert.deepEqual(args.slice(0, 5), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand']);
    assert.equal(Buffer.from(args[5], 'base64').toString('utf16le'), IMPORT_PS, 'the fixed script, nothing added');
    assert.equal(opts.windowsHide, true);
    assert.match(opts.env.AWANA_DECK_IN, /kvbc-deck-[^\\/]+[\\/]in\.pptx$/);
    for (const a of args) assert.ok(!a.includes(opts.env.AWANA_DECK_IN) && !a.includes('Store Night'), 'no path or name on the command line');
    assert.deepEqual(fs.readdirSync(tempDir), [], 'the working folder is gone');
    assert.ok(logs.every((l) => !l.includes('Store Night')), 'the log never names the file');
  });
  it('refuses what is not a PowerPoint, too big, or no PowerPoint here, before PowerShell starts', async () => {
    const { spawn, calls } = fakeSpawn();
    const imp = createDeckImport({ spawn, tempDir: tmpRoot(), powerPointAvailable: async () => true });
    assert.deepEqual(await imp.importDeck(ZIP, 'a.pdf'), { ok: false, reason: 'type' });
    assert.deepEqual(await imp.importDeck(OLE, 'a.pptx'), { ok: false, reason: 'type' });
    assert.deepEqual(await imp.importDeck('nope', 'a.pptx'), { ok: false, reason: 'type' });
    const big = new Uint8Array(DECK_FILE_MAX + 1); big.set(ZIP);
    assert.deepEqual(await imp.importDeck(big, 'a.pptx'), { ok: false, reason: 'too-big' });
    const none = createDeckImport({ spawn, tempDir: tmpRoot(), powerPointAvailable: async () => false });
    assert.deepEqual(await none.importDeck(ZIP, 'a.pptx'), { ok: false, reason: 'no-powerpoint' });
    assert.equal(calls.length, 0);
    assert.equal(DECK_FILE_MAX, 100 * 1024 * 1024);
  });
  it('a .ppt (old binary) and an .odp are taken once the .ppt is confirmed', async () => {
    const { spawn, calls } = fakeSpawn();
    const imp = createDeckImport({ spawn, tempDir: tmpRoot(), powerPointAvailable: async () => true, confirmOldPpt: async () => true });
    assert.equal((await imp.importDeck(OLE, 'a.ppt')).ok, true);
    assert.equal((await imp.importDeck(ZIP, 'a.odp')).ok, true);
    assert.match(calls[0].opts.env.AWANA_DECK_IN, /in\.ppt$/);
    assert.match(calls[1].opts.env.AWANA_DECK_IN, /in\.odp$/);
  });
  it('an old .ppt asks first: Cancel (or no way to ask) means it is never opened', async () => {
    const asked = [];
    const { spawn, calls } = fakeSpawn();
    const base = { spawn, tempDir: tmpRoot(), powerPointAvailable: async () => true };
    const no = createDeckImport({ ...base, confirmOldPpt: async (n) => { asked.push(n); return false; } });
    assert.deepEqual(await no.importDeck(OLE, 'old.ppt'), { ok: false, reason: 'cancelled' });
    assert.deepEqual(asked, ['old.ppt']);
    const none = createDeckImport(base);
    assert.deepEqual(await none.importDeck(OLE, 'old.ppt'), { ok: false, reason: 'cancelled' });
    const boom = createDeckImport({ ...base, confirmOldPpt: async () => { throw new Error('x'); } });
    assert.deepEqual(await boom.importDeck(OLE, 'old.ppt'), { ok: false, reason: 'cancelled' });
    assert.equal(calls.length, 0);
    const yes = createDeckImport({ ...base, confirmOldPpt: async () => true });
    assert.equal((await yes.importDeck(OLE, 'old.ppt')).ok, true);
    assert.equal(calls.length, 1);
    const never = createDeckImport({ ...base, confirmOldPpt: async () => { throw new Error('asked'); } });
    assert.equal((await never.importDeck(ZIP, 'a.pptx')).ok, true);
  });
  it('PowerPoint failing, or a picture that is not a PNG: { ok: false }, the folder still deleted', async () => {
    const tempDir = tmpRoot();
    const bad = createDeckImport({ spawn: fakeSpawn({ code: 1, lines: ['RUNNING:0', 'ERROR:cannot open'] }).spawn, tempDir, powerPointAvailable: async () => true });
    assert.deepEqual(await bad.importDeck(ZIP, 'a.pptx'), { ok: false, reason: 'convert' });
    const notPng = createDeckImport({ spawn: fakeSpawn({ pngs: () => Buffer.from('GIF89a') }).spawn, tempDir, powerPointAvailable: async () => true });
    assert.deepEqual(await notPng.importDeck(ZIP, 'a.pptx'), { ok: false, reason: 'convert' });
    assert.deepEqual(fs.readdirSync(tempDir), []);
  });
  it('a time-out kills only the PowerPoint this run started', async () => {
    const killed = [];
    const { spawn } = fakeSpawn({ hang: true, lines: ['RUNNING:0', 'PID:777'] });
    const imp = createDeckImport({ spawn, tempDir: tmpRoot(), powerPointAvailable: async () => true, kill: (pid) => killed.push(pid) });
    assert.deepEqual(await imp.importDeck(ZIP, 'a.pptx', { timeoutMs: 30 }), { ok: false, reason: 'timeout' });
    assert.deepEqual(killed, [777]);
    const already = [];
    const open = createDeckImport({ spawn: fakeSpawn({ hang: true, lines: ['RUNNING:1'] }).spawn, tempDir: tmpRoot(), powerPointAvailable: async () => true, kill: (pid) => already.push(pid) });
    assert.deepEqual(await open.importDeck(ZIP, 'a.pptx', { timeoutMs: 30 }), { ok: false, reason: 'timeout' });
    assert.deepEqual(already, [], 'someone\'s open PowerPoint is never killed');
  });
  it('one PowerPoint job at a time, in the queue it is handed (slides-local\'s)', async () => {
    const order = [];
    let chain = Promise.resolve();
    const queued = (fn) => { order.push('queued'); const run = chain.then(fn, fn); chain = run.then(() => {}, () => {}); return run; };
    const { spawn, calls } = fakeSpawn();
    const imp = createDeckImport({ spawn, tempDir: tmpRoot(), powerPointAvailable: async () => true, queued });
    const [a, b] = await Promise.all([imp.importDeck(ZIP, 'a.pptx'), imp.importDeck(ZIP, 'b.pptx')]);
    assert.equal(a.ok && b.ok, true);
    assert.deepEqual(order, ['queued', 'queued']);
    assert.equal(calls.length, 2);
  });
});

describe('the bridge (awanaCastHost.importDeck, the desk window only)', () => {
  const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
  it('the preload exposes importDeck on cast:import-deck', () => {
    assert.match(read('static', 'display', 'cast-preload.cjs'), /importDeck: \(bytes, name\) => ipcRenderer\.invoke\('cast:import-deck', bytes, name\),/);
  });
  it('display.js answers the desk only, like convertSlides, and hands back plain Uint8Arrays', () => {
    const display = read('src', 'display', 'display.js');
    assert.match(display, /const IPC_HANDLES = \[[^\]]*'cast:import-deck'/);
    assert.match(display, /ipcMain\.handle\('cast:import-deck', \(event, bytes, name\) => castImportDeck\(event, bytes, name\)\);/);
    assert.match(display, /async function castImportDeck\(event, bytes, name\) \{\n\s*if \(!fromDesk\(event\)\) return \{ ok: false, reason: 'refused' \};/);
    assert.match(display, /backgrounds: r\.backgrounds\.map\(\(b\) => new Uint8Array\(b\.buffer, b\.byteOffset, b\.byteLength\)\)/);
  });
});

/* ── For real: this computer's PowerPoint (AWANA_REAL_POWERPOINT=1) ── */

/**
 * A PNG decoded to RGB (not interlaced). PowerPoint writes truecolour for busy slides and a
 * palette, down to 1 bit a pixel, for plain ones, so every colour type and depth is read.
 */
function decodePng(buf) {
  let pos = 8; let w = 0; let h = 0; let type = 0; let depth = 8; let plte = null; const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos); const t = buf.toString('latin1', pos + 4, pos + 8); const data = buf.subarray(pos + 8, pos + 8 + len);
    if (t === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; type = data[9]; assert.equal(data[12], 0, 'not interlaced'); }
    else if (t === 'PLTE') plte = data;
    else if (t === 'IDAT') idat.push(data);
    pos += 12 + len;
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  assert.ok(channels, `colour type ${type}`);
  assert.ok(depth <= 8, `${depth}-bit`);
  const bpp = Math.max(1, (channels * depth) >> 3);
  const stride = Math.ceil((w * channels * depth) / 8);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const out = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]; const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp] : 0; const b = y > 0 ? out[(y - 1) * stride + x] : 0; const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp] : 0;
      let v = line[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * stride + x] = v & 0xff;
    }
  }
  const sample = (x, y, ch) => {
    const bit = (x * channels + ch) * depth;
    const byte = out[y * stride + (bit >> 3)];
    return depth === 8 ? byte : (byte >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
  };
  const scale = (v) => (depth === 8 ? v : Math.round((v * 255) / ((1 << depth) - 1)));
  const px = (x, y) => {
    if (type === 3) { const i = sample(x, y, 0) * 3; return [plte[i], plte[i + 1], plte[i + 2]]; }
    if (type === 0 || type === 4) { const g = scale(sample(x, y, 0)); return [g, g, g]; }
    return [sample(x, y, 0), sample(x, y, 1), sample(x, y, 2)];
  };
  return { w, h, px };
}
/** How many pixels in a box differ (by more than tol on any channel) between two pictures, and of how many. */
function diffIn(a, b, box, tol = 40) {
  let n = 0; let all = 0;
  for (let y = Math.max(0, Math.round(box.y)); y < Math.min(a.h, Math.round(box.y + box.h)); y++) {
    for (let x = Math.max(0, Math.round(box.x)); x < Math.min(a.w, Math.round(box.x + box.w)); x++) {
      all++;
      const p = a.px(x, y); const q = b.px(x, y);
      if (Math.abs(p[0] - q[0]) > tol || Math.abs(p[1] - q[1]) > tol || Math.abs(p[2] - q[2]) > tol) n++;
    }
  }
  return { n, all };
}

/** PowerShell to make the test deck with PowerPoint itself (paths in RICH_OUT, RICH_PICTURE). */
const MAKE_RICH_PS = String.raw`$ErrorActionPreference = 'Stop'
$wasRunning = @(Get-Process -Name POWERPNT -ErrorAction SilentlyContinue).Count -gt 0
$pp = New-Object -ComObject PowerPoint.Application
$pres = $null
try {
  $pres = $pp.Presentations.Add(0)
  $pres.PageSetup.SlideWidth = 960; $pres.PageSetup.SlideHeight = 540
  $s1 = $pres.Slides.Add(1, 1)
  $s1.Shapes.Item(1).TextFrame.TextRange.Text = 'Store Night'
  $s1.Shapes.Item(2).TextFrame.TextRange.Text = 'Wednesday at the church'
  $tb = $s1.Shapes.AddTextbox(1, 100, 400, 600, 60)
  $tr = $tb.TextFrame.TextRange
  $tr.Text = 'Bring your shares'
  $tr.ParagraphFormat.Alignment = 2
  $a = $tr.Characters(1, 11); $a.Font.Name = 'Arial'; $a.Font.Size = 32; $a.Font.Bold = -1; $a.Font.Color.RGB = 255
  $b = $tr.Characters(12, 6); $b.Font.Name = 'Arial'; $b.Font.Size = 32; $b.Font.Italic = -1; $b.Font.Underline = -1; $b.Font.Color.RGB = 16711680
  $s1.NotesPage.Shapes.Placeholders.Item(2).TextFrame.TextRange.Text = 'Remember the shares jar'
  $s2 = $pres.Slides.Add(2, 12)
  $rot = $s2.Shapes.AddTextbox(1, 80, 60, 400, 80)
  $rot.TextFrame.TextRange.Text = 'Game time!'
  $rot.TextFrame.TextRange.Font.Name = 'Bebas Neue'; $rot.TextFrame.TextRange.Font.Size = 48
  $rot.Rotation = 15
  [void]$s2.Shapes.AddPicture($env:RICH_PICTURE, 0, -1, 600, 40, 300, 300)
  $box = $s2.Shapes.AddShape(1, 80, 300, 360, 140)
  $box.TextFrame.TextRange.Text = 'Filled box'
  $g1 = $s2.Shapes.AddTextbox(1, 560, 420, 160, 40); $g1.Name = 'G1'; $g1.TextFrame.TextRange.Text = 'Grouped one'
  $g2 = $s2.Shapes.AddTextbox(1, 740, 420, 160, 40); $g2.Name = 'G2'; $g2.TextFrame.TextRange.Text = 'Grouped two'
  [void]$s2.Shapes.Range([object[]]@('G1', 'G2')).Group()
  $s3 = $pres.Slides.Add(3, 12)
  $sec = $s3.Shapes.AddTextbox(1, 200, 200, 500, 80)
  $sec.TextFrame.TextRange.Text = 'Secret slide'; $sec.TextFrame.TextRange.Font.Size = 40
  [void]$s3.TimeLine.MainSequence.AddEffect($sec, 10)
  $s3.SlideShowTransition.Hidden = -1
  $s3.NotesPage.Shapes.Placeholders.Item(2).TextFrame.TextRange.Text = 'Hidden notes'
  $pres.SaveAs([string]$env:RICH_OUT, 24)
  [Console]::Out.WriteLine('DONE')
} finally {
  if ($pres) { try { $pres.Close() } catch {} }
  if (-not $wasRunning) { try { $pp.Quit() } catch {} }
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($pp)
}`;

/** PowerShell to export every slide whole, nothing hidden (RICH_IN, RICH_DIR): what the text looked like. */
const FULL_EXPORT_PS = String.raw`$ErrorActionPreference = 'Stop'
$wasRunning = @(Get-Process -Name POWERPNT -ErrorAction SilentlyContinue).Count -gt 0
$pp = New-Object -ComObject PowerPoint.Application
$pres = $null
try {
  $pres = $pp.Presentations.Open($env:RICH_IN, -1, 0, 0)
  for ($i = 1; $i -le $pres.Slides.Count; $i++) { $pres.Slides.Item($i).Export((Join-Path $env:RICH_DIR ('full-' + $i + '.png')), 'PNG', 1920, 1080) }
  [Console]::Out.WriteLine('DONE')
} finally {
  if ($pres) { try { $pres.Close() } catch {} }
  if (-not $wasRunning) { try { $pp.Quit() } catch {} }
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($pp)
}`;

function runPs(script, env) {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
    { windowsHide: true, env: { ...process.env, ...env }, encoding: 'utf8', timeout: 180000 });
  assert.match(r.stdout || '', /DONE/, `PowerShell: ${r.stdout} ${r.stderr}`);
}
const powerPointRunning = () => /POWERPNT/i.test(spawnSync('tasklist', ['/FI', 'IMAGENAME eq POWERPNT.EXE'], { encoding: 'utf8', windowsHide: true }).stdout || '');
/** PowerPoint takes a few seconds to leave after Quit: wait up to 20 s for it to be as it was. */
function powerPointAsBefore(wasOpen) {
  for (let i = 0; i < 40; i++) {
    if (powerPointRunning() === wasOpen) return true;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }
  return false;
}

const REAL = process.platform === 'win32' && process.env.AWANA_REAL_POWERPOINT === '1';
describe('for real, with this computer\'s PowerPoint', { skip: REAL ? false : 'set AWANA_REAL_POWERPOINT=1 on a computer with PowerPoint' }, () => {
  const repo = path.join(__dirname, '..', '..', '..');
  const keep = process.env.AWANA_REAL_POWERPOINT_OUT || '';
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-import-real-'));
  const save = (name, data) => { if (keep) { fs.mkdirSync(keep, { recursive: true }); fs.writeFileSync(path.join(keep, name), data); } };
  const imp = createDeckImport({ spawn: realSpawn, log: () => {} });

  it('the sample deck (scripts/cast/test/sample.pptx)', { timeout: 240000 }, async () => {
    const wasOpen = powerPointRunning();
    const r = await imp.importDeck(fs.readFileSync(path.join(repo, 'scripts', 'cast', 'test', 'sample.pptx')), 'sample.pptx');
    assert.equal(r.ok, true, r.reason);
    assert.equal(r.deck.slides.length, r.backgrounds.length);
    for (const b of r.backgrounds) assert.deepEqual(pngSize(b), { width: 1920, height: 1080 });
    assert.ok(r.deck.slides[0].items.some((i) => i.paragraphs.some((p) => p.runs.some((x) => /Welcome/.test(x.text)))));
    save('sample.json', JSON.stringify(r, (k, v) => (k === 'backgrounds' ? `${v.length} PNGs` : v), 2));
    r.backgrounds.forEach((b, i) => save(`sample-bg-${i + 1}.png`, b));
    assert.ok(powerPointAsBefore(wasOpen), 'PowerPoint left as it was found');
  });

  it('a deck PowerPoint made: title, two coloured runs, rotation, a picture, a group, notes, a hidden slide', { timeout: 300000 }, async () => {
    const wasOpen = powerPointRunning();
    const file = path.join(work, 'rich.pptx');
    runPs(MAKE_RICH_PS, { RICH_OUT: file, RICH_PICTURE: path.join(repo, 'site', 'cast', 'church', 'kvbc-logo.png') });
    runPs(FULL_EXPORT_PS, { RICH_IN: file, RICH_DIR: work });
    save('rich.pptx', fs.readFileSync(file));
    const r = await imp.importDeck(fs.readFileSync(file), 'Store Night.pptx');
    assert.equal(r.ok, true, r.reason);
    save('rich.json', JSON.stringify(r, (k, v) => (k === 'backgrounds' ? `${v.length} PNGs` : v), 2));
    r.backgrounds.forEach((b, i) => { save(`rich-bg-${i + 1}.png`, b); save(`rich-full-${i + 1}.png`, fs.readFileSync(path.join(work, `full-${i + 1}.png`))); });
    const { deck, report } = r;
    assert.equal(deck.title, 'Store Night');
    assert.equal(deck.slides.length, 3);
    const words = (item) => item.paragraphs.map((p) => p.runs.map((x) => x.text).join('')).join('\n');
    const find = (s, re) => deck.slides[s].items.find((i) => re.test(words(i)));

    // Slide 1: title, subtitle, the two-run paragraph in place; the notes.
    assert.ok(find(0, /^Store Night$/));
    assert.ok(find(0, /^Wednesday at the church$/));
    const two = find(0, /^Bring your shares$/);
    assert.equal(two.x, 214.4); assert.equal(two.y, 807.2); // (100 + 7.2 pt margin) x 2, (400 + 3.6) x 2
    assert.equal(two.font, 'Arial'); assert.equal(two.size, 64); assert.equal(two.color, '#ff0000');
    assert.deepEqual(two.paragraphs, [{ align: 'center', runs: [{ text: 'Bring your ', bold: true }, { text: 'shares', italic: true, underline: true, color: '#0000ff' }] }]);
    assert.equal(deck.slides[0].notes, 'Remember the shares jar');

    // Slide 2: the rotated box editable, the filled box editable, the group left in the picture.
    const rot = find(1, /^Game time!$/);
    assert.equal(rot.rotate, 15);
    assert.equal(rot.size, 96);
    const filled = find(1, /^Filled box$/);
    assert.equal(filled.valign, 'middle');
    assert.equal(find(1, /Grouped/), undefined);
    assert.ok(report[1].warnings.some((w) => /group/.test(w)));

    // Slide 3: hidden, its notes, its animation dropped.
    assert.equal(deck.slides[2].hidden, true);
    assert.equal(deck.slides[2].notes, 'Hidden notes');
    assert.ok(find(2, /^Secret slide$/));
    assert.ok(report[2].warnings.includes('Animations were left out.'));

    // The pictures: the words gone from every editable box, everything else as PowerPoint drew it.
    for (let s = 0; s < 3; s++) {
      const bg = decodePng(r.backgrounds[s]);
      const full = decodePng(fs.readFileSync(path.join(work, `full-${s + 1}.png`)));
      assert.equal(bg.w, 1920); assert.equal(bg.h, 1080);
      for (const item of deck.slides[s].items) {
        const d = diffIn(bg, full, item);
        assert.ok(d.n > 300, `slide ${s + 1} "${words(item)}": its words are not in the background (${d.n} of ${d.all} pixels differ)`);
      }
      // Outside every text box (a margin around each; rotation covered), the two are the same picture.
      const pad = 60;
      let outside = 0; let total = 0;
      for (let y = 0; y < 1080; y += 4) {
        for (let x = 0; x < 1920; x += 4) {
          const inBox = deck.slides[s].items.some((i) => {
            const grow = i.rotate ? Math.max(i.w, i.h) * 0.3 : 0;
            return x >= i.x - pad - grow && x <= i.x + i.w + pad + grow && y >= i.y - pad - grow && y <= i.y + i.h + pad + grow;
          });
          if (inBox) continue;
          total++;
          const p = bg.px(x, y); const q = full.px(x, y);
          if (Math.abs(p[0] - q[0]) > 40 || Math.abs(p[1] - q[1]) > 40 || Math.abs(p[2] - q[2]) > 40) outside++;
        }
      }
      assert.ok(outside <= total * 0.001, `slide ${s + 1}: ${outside} of ${total} pixels changed outside the text boxes`);
    }
    // The filled box keeps its fill in the picture (only its words went): a corner of it is not white.
    const bg2 = decodePng(r.backgrounds[1]);
    const [cr, cg, cb] = bg2.px(Math.round((80 + 10) * 2), Math.round((300 + 10) * 2));
    assert.ok(!(cr > 240 && cg > 240 && cb > 240), `the box's fill is in the picture (${cr},${cg},${cb})`);
    // The group's words stay in the picture.
    const full2 = decodePng(fs.readFileSync(path.join(work, 'full-2.png')));
    assert.equal(diffIn(bg2, full2, { x: 560 * 2, y: 420 * 2, w: 340 * 2, h: 40 * 2 }).n, 0);
    assert.ok(powerPointAsBefore(wasOpen), 'PowerPoint left as it was found');
    fs.rmSync(work, { recursive: true, force: true });
  });
});

/* ── IP-20261202-02: a PowerPoint that links outside itself is never opened ── */
describe('links outside the file (pptx-notes.js linksOutside)', () => {
  /** A stored (uncompressed) zip of text parts. */
  function storedZip(files) {
    const locals = []; const centrals = []; let offset = 0;
    for (const [name, text] of Object.entries(files)) {
      const data = Buffer.from(text, 'utf8'); const n = Buffer.from(name, 'utf8'); const crc = zlib.crc32(data);
      const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt32LE(crc, 14); l.writeUInt32LE(data.length, 18); l.writeUInt32LE(data.length, 22); l.writeUInt16LE(n.length, 26);
      const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(offset, 42);
      locals.push(l, n, data); centrals.push(c, n); offset += 30 + n.length + data.length;
    }
    const cd = Buffer.concat(centrals); const e = Buffer.alloc(22);
    e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(centrals.length / 2, 8); e.writeUInt16LE(centrals.length / 2, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(offset, 16);
    return new Uint8Array(Buffer.concat([...locals, cd, e]));
  }
  const rels = (target, mode = 'External') => storedZip({
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    'ppt/slides/_rels/slide1.xml.rels': `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${target}" TargetMode="${mode}"/></Relationships>`,
  });

  it('a .pptx with a picture linked to \\\\server\\file: { ok: false, reason: "linked" }, PowerShell never started', async () => {
    const { spawn, calls } = fakeSpawn();
    const logs = [];
    const imp = createDeckImport({ spawn, tempDir: tmpRoot(), powerPointAvailable: async () => true, log: (...a) => logs.push(a.join(' ')) });
    assert.deepEqual(await imp.importDeck(rels('\\\\evil\\share\\a.png'), 'Linked.pptx'), { ok: false, reason: 'linked' });
    const odp = storedZip({ 'content.xml': '<office:document-content xmlns:draw="d" xmlns:xlink="x"><draw:image xlink:href="file://evil/share/a.png"/></office:document-content>' });
    assert.deepEqual(await imp.importDeck(odp, 'Linked.odp'), { ok: false, reason: 'linked' });
    assert.equal(calls.length, 0);
    assert.ok(logs.every((l) => !l.includes('Linked') && !l.includes('evil')), 'the log never names the file or the link');
  });
  it('a .pptx whose parts all stay inside is imported as before', async () => {
    const { spawn, calls } = fakeSpawn();
    const imp = createDeckImport({ spawn, tempDir: tmpRoot(), powerPointAvailable: async () => true });
    assert.equal((await imp.importDeck(rels('../media/image1.png', 'Internal'), 'a.pptx')).ok, true);
    assert.equal(calls.length, 1);
  });
  it('the desk says why in plain words', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', '..', 'site', 'cast', 'desk', 'slides', 'import.js'), 'utf8');
    assert.match(src, /if \(\/linked\/\.test\(r\)\) return 'That PowerPoint links to pictures or files outside it/);
  });
});

/* ── IP-20261202-14: decided on 'close'; a PowerPoint that hung before its PID is stopped ── */
describe('the end of the import\'s PowerShell run (IP-20261202-14)', () => {
  /** Writes what the script would, then emits 'exit' BEFORE the last DONE line, then 'close'. */
  const exitFirst = () => (cmd, args, opts) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter(); child.stdout.setEncoding = () => {};
    child.stderr = new EventEmitter();
    child.kill = () => {};
    setImmediate(async () => {
      const raw = rawDeck();
      fs.writeFileSync(opts.env.AWANA_DECK_JSON, JSON.stringify(raw));
      for (const s of raw.slides) fs.writeFileSync(path.join(opts.env.AWANA_DECK_DIR, s.png), png());
      child.stdout.emit('data', 'RUNNING:0\r\nSLIDE:1/1\r\n');
      child.emit('exit', 0);
      await new Promise((r) => setTimeout(r, 5));
      child.stdout.emit('data', 'DONE\r\n');
      child.emit('close', 0);
    });
    return child;
  };
  it('"exit" before the last DONE line is read: still imported', async () => {
    const imp = createDeckImport({ spawn: exitFirst(), tempDir: tmpRoot(), powerPointAvailable: async () => true, closeGraceMs: 5000 });
    assert.equal((await imp.importDeck(ZIP, 'a.pptx')).ok, true);
  });
  it('a time-out before the PID, PowerPoint not running before: the new POWERPNT is stopped; one there before never', async () => {
    const killed = [];
    const lists = [[], [901]];
    const { spawn } = fakeSpawn({ hang: true, lines: ['RUNNING:0'] });
    const imp = createDeckImport({ spawn, tempDir: tmpRoot(), powerPointAvailable: async () => true, kill: (pid) => killed.push(pid), listPowerPoint: async () => lists.shift() });
    assert.deepEqual(await imp.importDeck(ZIP, 'a.pptx', { timeoutMs: 30 }), { ok: false, reason: 'timeout' });
    assert.deepEqual(killed, [901]);
    const none = [];
    const lists2 = [[42], [42, 901]];
    const open = createDeckImport({ spawn: fakeSpawn({ hang: true, lines: ['RUNNING:0'] }).spawn, tempDir: tmpRoot(), powerPointAvailable: async () => true, kill: (pid) => none.push(pid), listPowerPoint: async () => lists2.shift() });
    assert.deepEqual(await open.importDeck(ZIP, 'a.pptx', { timeoutMs: 30 }), { ok: false, reason: 'timeout' });
    assert.deepEqual(none, []);
  });
});
