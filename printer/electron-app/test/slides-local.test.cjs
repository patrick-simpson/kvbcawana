'use strict';
// Cast: a PowerPoint made into slides on the lobby computer (owner 2026-11-29: "PowerPoint
// is installed locally"; src/display/slides-local.js, src/display/pptx-notes.js). Every
// test here uses fakes (no PowerPoint, no network): the PowerShell script takes file paths
// only through the environment, PowerPoint is quit only when it was not already running, a
// time-out kills only a PowerPoint this run started, one conversion at a time, the notes are
// the cloud job's to the byte (scripts/cast/convert.mjs), the phone's upload is opened with
// its key and accepted only as a .pptx, and any failure hands the job back to the cloud.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { waitFor } = require('./expect.cjs');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { crc32, deflateRawSync } = require('node:zlib');
const { webcrypto } = require('node:crypto');
const { createSlidesLocal, openUpload, kindOf, sweepWorkDirs, EXPORT_PS, PDF_MAX } = require('../src/display/slides-local');
const notesPort = require('../src/display/pptx-notes');

const subtle = webcrypto.subtle;
const PDF = Buffer.from('%PDF-1.7\n% three pages\n');

/* ── A small .pptx, written by hand (the cloud job's notes test builds the same parts) ── */
function zip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, 'utf8');
    const data = deflateRawSync(raw);
    const nameBuf = Buffer.from(name, 'utf8');
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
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
const slide = (hidden) => `<?xml version="1.0"?><p:sld ${NS}${hidden ? ' show="0"' : ''}><p:cSld><p:spTree/></p:cSld></p:sld>`;
const slideRels = (notes) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${notes ? `<Relationship Id="rId2" Type="${REL}/notesSlide" Target="../notesSlides/${notes}"/>` : ''}</Relationships>`;
const notesSlide = (body) => `<?xml version="1.0"?><p:notes ${NS}><p:cSld><p:spTree>
<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image"/><p:cNvSpPr/><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>
<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/>${body}</p:txBody></p:sp>
<p:sp><p:nvSpPr><p:cNvPr id="4" name="Number"/><p:cNvSpPr/><p:nvPr><p:ph type="sldNum" idx="5"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:p><a:fld type="slidenum"><a:t>7</a:t></a:fld></a:p></p:txBody></p:sp>
</p:spTree></p:cSld></p:notes>`;
/** Three slides listed slide3, slide1 (hidden), slide2. */
function deck({ notes = true } = {}) {
  return zip({
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    'ppt/presentation.xml': `<?xml version="1.0"?><p:presentation ${NS}><p:sldIdLst><p:sldId id="256" r:id="rId9"/><p:sldId id="257" r:id="rId7"/><p:sldId id="258" r:id="rId8"/></p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId7" Type="${REL}/slide" Target="slides/slide1.xml"/><Relationship Id="rId8" Type="${REL}/slide" Target="slides/slide2.xml"/><Relationship Id="rId9" Type="${REL}/slide" Target="/ppt/slides/slide3.xml"/></Relationships>`,
    'ppt/slides/slide1.xml': slide(true),
    'ppt/slides/slide2.xml': slide(false),
    'ppt/slides/slide3.xml': slide(false),
    'ppt/slides/_rels/slide1.xml.rels': slideRels(notes ? 'notesSlide9.xml' : ''),
    'ppt/slides/_rels/slide2.xml.rels': slideRels(''),
    'ppt/slides/_rels/slide3.xml.rels': slideRels(notes ? 'notesSlide4.xml' : ''),
    'ppt/notesSlides/notesSlide4.xml': notesSlide('<a:p><a:r><a:t>Welcome everyone &amp; thank </a:t></a:r><a:r><a:rPr b="1"/><a:t>you</a:t></a:r></a:p><a:p/><a:p><a:r><a:t>Ask: who has been to camp?</a:t></a:r><a:br/><a:r><a:t xml:space="preserve">Pause &#8212; then John 3:16</a:t></a:r></a:p>'),
    'ppt/notesSlides/notesSlide9.xml': notesSlide('<a:p><a:r><a:t>Hidden slide words</a:t></a:r></a:p>'),
  });
}

const newKey = () => Buffer.from(webcrypto.getRandomValues(new Uint8Array(32))).toString('base64url');
/** The browser's scrambling (site/cast/controls.js): 12-byte IV + WebCrypto AES-GCM (tag at the end). */
async function scramble(bytes, key) {
  const k = await subtle.importKey('raw', Buffer.from(key, 'base64url'), 'AES-GCM', false, ['encrypt']);
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, k, bytes));
  return new Uint8Array(Buffer.concat([iv, ct]));
}
/** How the phone opens sealed notes (site/cast/logic.js openNotes). */
async function openSealed(sealed, key) {
  const k = await subtle.importKey('raw', Buffer.from(key, 'base64url'), 'AES-GCM', false, ['decrypt']);
  return JSON.parse(new TextDecoder().decode(await subtle.decrypt({ name: 'AES-GCM', iv: sealed.subarray(0, 12) }, k, sealed.subarray(12))));
}

/* ── A fake PowerShell ── */
function fakeSpawner(script = {}) {
  const runs = [];
  const spawn = (cmd, args, opts) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stdout.setEncoding = () => {};
    child.stderr = new EventEmitter();
    child.killed = false;
    child.kill = () => { child.killed = true; setImmediate(() => child.emit('exit', null)); };
    const run = { cmd, args, opts, child };
    runs.push(run);
    const behave = typeof script === 'function' ? script(run, runs.length) : script;
    setImmediate(async () => {
      if (behave.lines) child.stdout.emit('data', behave.lines.join('\n') + '\n');
      if (behave.hang) return; // until killed
      if (behave.wait) await behave.wait;
      if (behave.pdf !== null) fs.writeFileSync(opts.env.AWANA_SLIDES_OUT, behave.pdf || PDF);
      child.stdout.emit('data', 'DONE\n');
      child.emit('exit', 0);
    });
    return child;
  };
  return { spawn, runs };
}

function tempRoot() { return fs.mkdtempSync(path.join(os.tmpdir(), 'slides-test-')); }
const yes = (cmd, args, o, cb) => cb(null, 'PowerPoint.Application.16', '');

function make(more = {}) {
  const tempDir = tempRoot();
  const kills = [];
  const logs = [];
  const fake = fakeSpawner(more.script || { lines: ['RUNNING:0', 'PID:4242'] });
  const s = createSlidesLocal({
    platform: 'win32', tempDir, spawn: fake.spawn, execFile: more.execFile || yes,
    kill: (pid) => kills.push(pid), log: (...a) => logs.push(a.join(' ')), fetch: more.fetch, timeoutMs: more.timeoutMs,
  });
  return { s, tempDir, kills, logs, runs: fake.runs };
}

describe('the PowerShell script (CLAUDE.md "Security hardening": paths only through the environment)', () => {
  it('is one fixed script: no path in it, the file and the PDF read from the environment', () => {
    assert.match(EXPORT_PS, /\$pp = New-Object -ComObject PowerPoint\.Application/);
    assert.match(EXPORT_PS, /\$pp\.AutomationSecurity = 3/, 'macros force-disabled');
    assert.match(EXPORT_PS, /\$p = \$pp\.Presentations\.Open\(\$env:AWANA_SLIDES_IN, -1, 0, 0\)/, 'read-only, not untitled, no window');
    assert.match(EXPORT_PS, /\$p\.SaveAs\(\[string\]\$env:AWANA_SLIDES_OUT, 32\)/, 'ppSaveAsPDF, hidden slides left out');
    assert.match(EXPORT_PS, /\$p\.Close\(\)/);
    assert.doesNotMatch(EXPORT_PS, /[A-Za-z]:\\|\\\\|\/tmp|\.pptx|\.pdf/i, 'no file path or name in the script');
  });
  it('quits PowerPoint ONLY when it was not already running', () => {
    assert.match(EXPORT_PS, /\$before = @\(Get-Process -Name POWERPNT -ErrorAction SilentlyContinue/);
    assert.match(EXPORT_PS, /\$wasRunning = \$before\.Count -gt 0/);
    assert.match(EXPORT_PS, /if \(-not \$wasRunning\) \{ try \{ \$pp\.Quit\(\) \} catch \{\} \}/);
    assert.equal((EXPORT_PS.match(/\.Quit\(\)/g) || []).length, 1, 'no other Quit');
    // The PIDs it reports are only PowerPoints that were not there before, and only when none was.
    assert.match(EXPORT_PS, /if \(-not \$wasRunning\) \{\n\s*foreach \(\$proc in [^\n]*\n\s*if \(\$before -notcontains \$proc\.Id\) \{ \[Console\]::Out\.WriteLine\('PID:' \+ \$proc\.Id\) \}/);
  });
  it('is run with the paths in the environment and the script encoded, never on a command line', async () => {
    const { s, tempDir, runs } = make();
    const pdf = await s.exportPdf(deck(), 'pptx');
    assert.equal(Buffer.from(pdf).toString('latin1'), PDF.toString('latin1'));
    assert.equal(runs.length, 1);
    const { cmd, args, opts } = runs[0];
    assert.equal(cmd, 'powershell.exe');
    assert.deepEqual(args.slice(0, 5), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand']);
    assert.equal(Buffer.from(args[5], 'base64').toString('utf16le'), EXPORT_PS);
    assert.equal(args.length, 6);
    assert.equal(opts.windowsHide, true);
    assert.ok(opts.env.AWANA_SLIDES_IN.startsWith(path.join(tempDir, 'kvbc-slides-')));
    assert.ok(opts.env.AWANA_SLIDES_IN.endsWith(`${path.sep}in.pptx`));
    assert.equal(opts.env.AWANA_SLIDES_OUT, path.join(path.dirname(opts.env.AWANA_SLIDES_IN), 'out.pdf'));
    for (const a of args) assert.ok(!a.includes(tempDir), 'no path among the arguments');
    assert.deepEqual(fs.readdirSync(tempDir), [], 'the working folder is deleted');
  });
});

describe('exportPdf', () => {
  it('a time-out kills only the PowerPoint this run started, and the folder still goes', async () => {
    const { s, tempDir, kills, runs } = make({ script: { lines: ['RUNNING:0', 'PID:4242'], hang: true }, timeoutMs: 50 });
    await assert.rejects(s.exportPdf(deck(), 'pptx'), (e) => e.reason === 'convert' && /too long/.test(e.message));
    assert.deepEqual(kills, [4242]);
    assert.equal(runs[0].child.killed, true, 'the PowerShell too');
    assert.deepEqual(fs.readdirSync(tempDir), []);
  });
  it('a time-out with PowerPoint already open kills no PowerPoint', async () => {
    const { s, kills, runs } = make({ script: { lines: ['RUNNING:1'], hang: true }, timeoutMs: 50 });
    await assert.rejects(s.exportPdf(deck(), 'pptx'));
    assert.deepEqual(kills, []);
    assert.equal(runs[0].child.killed, true);
  });
  it('refuses what is not a PDF, an unknown kind, and a computer without PowerPoint', async () => {
    const a = make({ script: { pdf: Buffer.from('<html>') } });
    await assert.rejects(a.s.exportPdf(deck(), 'pptx'), (e) => e.reason === 'convert');
    assert.deepEqual(fs.readdirSync(a.tempDir), []);
    const b = make();
    await assert.rejects(b.s.exportPdf(deck(), 'exe'), (e) => e.reason === 'type');
    const c = make({ execFile: (cmd, args, o, cb) => cb(new Error('not found')) });
    await assert.rejects(c.s.exportPdf(deck(), 'pptx'), (e) => e.reason === 'no-powerpoint');
    assert.equal(c.runs.length, 0);
  });
  it('a PDF over 20 MB is refused (the cloud tries smaller pictures)', async () => {
    const big = Buffer.alloc(PDF_MAX + 1, 0x20);
    PDF.copy(big);
    const { s } = make({ script: { pdf: big } });
    await assert.rejects(s.exportPdf(deck(), 'pptx'), (e) => e.reason === 'too-big');
  });
  it('one conversion at a time: the second PowerShell starts only after the first ends', async () => {
    let release;
    const first = new Promise((r) => { release = r; });
    const { s, runs } = make({ script: (run, n) => (n === 1 ? { wait: first } : {}) });
    const a = s.exportPdf(deck(), 'pptx');
    const b = s.exportPdf(deck(), 'odp');
    // Wait until the first PowerShell has really started (a busy laptop can take longer than any fixed pause),
    // then give the queue a few turns in which a wrong second start would show.
    await waitFor(() => runs.length >= 1, 'the first PowerShell to start');
    for (let i = 0; i < 20; i += 1) await new Promise((r) => setImmediate(r));
    assert.equal(runs.length, 1, 'the second waits its turn');
    release();
    await a; await b;
    assert.equal(runs.length, 2);
    assert.ok(runs[1].opts.env.AWANA_SLIDES_IN.endsWith('in.odp'));
  });
  it('a job that waits over its limit behind another is answered busy at once; its turn then does nothing', async () => {
    let release;
    const first = new Promise((r) => { release = r; });
    const { s, runs } = make({ script: (run, n) => (n === 1 ? { wait: first } : {}) });
    const a = s.exportPdf(deck(), 'pptx');
    const b = s.exportPdf(deck(), 'pptx', { maxWaitMs: 40 });
    const t0 = Date.now();
    await assert.rejects(b, (e) => e.reason === 'busy');
    assert.ok(Date.now() - t0 < 1000, 'answered long before the first job ended');
    release();
    await a;
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(runs.length, 1, 'PowerPoint is never asked for the job that was given up');
  });
  it('a job whose turn comes inside its limit runs normally', async () => {
    const { s, runs } = make();
    assert.ok((await s.exportPdf(deck(), 'pptx', { maxWaitMs: 500 })).length > 0);
    assert.equal(runs.length, 1);
  });
  it('powerPointAvailable keeps a yes but asks again after a no (a PowerPoint installed later is noticed)', async () => {
    let t = 1000;
    let installed = false;
    let calls = 0;
    const s = createSlidesLocal({ platform: 'win32', now: () => t, execFile: (c, a, o, cb) => { calls++; cb(installed ? null : new Error('none'), '', ''); } });
    assert.equal(await s.powerPointAvailable(), false);
    assert.equal(await s.powerPointAvailable(), false);
    assert.equal(calls, 1, 'a no is not asked again at once');
    installed = true;
    t += 31000;
    assert.equal(await s.powerPointAvailable(), true);
    installed = false;
    t += 600000;
    assert.equal(await s.powerPointAvailable(), true);
    assert.equal(calls, 2, 'a yes is kept');
  });
  it('powerPointAvailable reads HKCR\\PowerPoint.Application\\CurVer once; never on another system', async () => {
    const calls = [];
    const { s } = make({ execFile: (cmd, args, o, cb) => { calls.push([cmd, ...args]); cb(null, '', ''); } });
    assert.equal(await s.powerPointAvailable(), true);
    assert.equal(await s.powerPointAvailable(), true);
    assert.deepEqual(calls, [['reg', 'query', 'HKCR\\PowerPoint.Application\\CurVer']]);
    const linux = createSlidesLocal({ platform: 'linux', execFile: () => { throw new Error('asked'); } });
    assert.equal(await linux.powerPointAvailable(), false);
  });
});

describe('the desk\'s own file (convertSlides: trusted, .pptx .ppt .odp, 40 MB)', () => {
  it('makes the PDF and hands it back', async () => {
    const { s, runs } = make();
    const r = await s.convertSlides(deck(), 'Sunday deck.PPTX');
    assert.equal(r.ok, true);
    assert.ok(r.pdf instanceof Uint8Array);
    assert.ok(runs[0].opts.env.AWANA_SLIDES_IN.endsWith('in.pptx'), 'the name never reaches the disk');
  });
  it('refuses a wrong name, bytes that are not that kind, and over 40 MB, without PowerPoint', async () => {
    const { s, runs } = make();
    assert.deepEqual(await s.convertSlides(deck(), 'deck.pdf'), { ok: false, reason: 'type' });
    assert.deepEqual(await s.convertSlides(deck(), 'deck.ppt'), { ok: false, reason: 'type' }, 'a zip is not an old .ppt');
    assert.deepEqual(await s.convertSlides(new Uint8Array([1, 2, 3, 4]), 'deck.pptx'), { ok: false, reason: 'type' });
    assert.deepEqual(await s.convertSlides('nope', 'deck.pptx'), { ok: false, reason: 'type' });
    const big = new Uint8Array(40 * 1024 * 1024 + 1);
    big.set([0x50, 0x4b, 3, 4]);
    assert.deepEqual(await s.convertSlides(big, 'deck.pptx'), { ok: false, reason: 'too-big' });
    assert.equal(runs.length, 0);
    assert.equal(kindOf('a.ODP'), 'odp');
    assert.equal(kindOf('a.pptm'), '');
  });
  it('a PowerPoint failure is { ok: false, reason }', async () => {
    const { s } = make({ script: { pdf: Buffer.from('nope') } });
    assert.deepEqual(await s.convertSlides(deck(), 'a.pptx'), { ok: false, reason: 'convert' });
  });
});

describe('the speaker notes: the cloud job\'s, to the byte (scripts/cast/convert.mjs)', () => {
  it('reads the same notes as the cloud job, and seals them in its format with the same key', async () => {
    const cloud = await import('../../../scripts/cast/convert.mjs');
    for (const d of [deck(), deck({ notes: false })]) {
      assert.deepEqual(notesPort.notesFromPptx(d), cloud.notesFromPptx(d));
      assert.deepEqual([...notesPort.zipEntries(d).keys()], [...cloud.zipEntries(d).keys()]);
    }
    assert.deepEqual(notesPort.notesFromPptx(deck()), ['Welcome everyone & thank you\n\nAsk: who has been to camp?\nPause — then John 3:16', '']);
    assert.equal(notesPort.NOTES_MAX_BYTES, cloud.NOTES_MAX_BYTES);
    assert.equal(notesPort.NOTE_MAX, cloud.NOTE_MAX);
    const key = newKey();
    const notes = notesPort.notesFromPptx(deck());
    const mine = await notesPort.sealNotes(notes, key);
    const theirs = await cloud.sealNotes(notes, key);
    assert.equal(mine.length, theirs.length, 'same layout: IV + ciphertext + tag');
    assert.deepEqual(await openSealed(mine, key), await openSealed(theirs, key));
    assert.deepEqual(await openSealed(mine, key), { v: 1, notes });
    // Long notes are cut the same way to fit.
    const long = Array.from({ length: 120 }, () => 'x'.repeat(4000));
    assert.deepEqual(await openSealed(await notesPort.sealNotes(long, key), key), await openSealed(await cloud.sealNotes(long, key), key));
    assert.equal(await notesPort.sealNotes(['', ''], key), null);
    assert.equal(await notesPort.sealNotes(null, key), null);
  });

  // PRT2-SEC-02: the port reads the notes without the cloud job's regular expressions (their
  // time grows with a part's size squared, and this runs on the app's main process), yet finds
  // exactly what they find.
  it('reads exactly what the cloud job\'s expressions read, on thousands of odd fragments', async () => {
    const cloud = await import('../../../scripts/cast/convert.mjs');
    const { shapes, paragraphs, runs, slideList } = notesPort._linear;
    // The cloud job's expressions, as written there (scripts/cast/convert.mjs notesText, notesFromPptx).
    const SP = /<p:sp\b[\s\S]*?<\/p:sp>/g;
    const PARA = /<a:p\b[^>]*?(?:\/>|>[\s\S]*?<\/a:p>)/g;
    const RUN = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>|<a:t\s*\/>|<a:br\b[^>]*\/>/g;
    const LIST = /<p:sldIdLst\b[^>]*>([\s\S]*?)<\/p:sldIdLst>/;
    const TOKENS = ['<p:sp>', '<p:sp ', '</p:sp>', '<p:spPr>', '<p:ph type="body"/>', '<p:ph idx="1" type="body">', '<a:p>', '<a:p>', '<a:p/>', '<a:p ', '</a:p>', '</a:p>',
      '<a:pPr/>', '<a:t>', '<a:t>', '<a:t ', '<a:t xml:space="preserve">', '<a:t/>', '<a:t />', '</a:t>', '</a:t>', '<a:br/>', '<a:br>', '<a:br x="1"/>', '<a:tab/>', '<a:',
      '<p:sldIdLst>', '<p:sldIdLst x="1">', '</p:sldIdLst>', '<p:sldIdLstX>', '>', '/', '/>', ' ', '\n', 'x', 'Hi', 'Hi', 'words', '&amp;', '&#8212;'];
    let seed = 20261206;
    const rand = (n) => { seed = (seed * 48271) % 2147483647; return Math.floor((seed / 2147483647) * n); };
    let said = 0;
    for (let round = 0; round < 6000; round += 1) {
      let s = rand(2) ? '<p:sp><p:ph type="body"/>' : '';
      const len = rand(48);
      for (let i = 0; i < len; i += 1) s += TOKENS[rand(TOKENS.length)];
      if (rand(2)) s += '</p:sp>';
      const why = JSON.stringify(s);
      assert.deepEqual(shapes(s), [...s.matchAll(SP)].map((m) => m[0]), why);
      assert.deepEqual(paragraphs(s), [...s.matchAll(PARA)].map((m) => m[0]), why);
      assert.deepEqual(runs(s), [...s.matchAll(RUN)].map((m) => (m[0].startsWith('<a:br') ? null : (m[1] ?? ''))), why);
      assert.equal(slideList(s), LIST.exec(s)?.[1] || '', why);
      const words = notesPort.notesText(s);
      assert.equal(words, cloud.notesText(s), why);
      if (words) said += 1;
    }
    assert.ok(said > 50, `only ${said} fragments had words`);
  });
  it('a notes part of many starts and no end is read in a moment', () => {
    const body = '<p:sp><p:ph type="body"/>';
    for (const s of [
      '<p:sp>'.repeat(300000),
      `${body}${'<a:p>'.repeat(300000)}</p:sp>`,
      `${body}<a:p>${'<a:t>'.repeat(300000)}</a:p></p:sp>`,
      `${body}<a:p>${'<a:t x="1">'.repeat(200000)}</a:p></p:sp>`,
      `${body}<a:p>${'<a:br '.repeat(200000)}</a:p></p:sp>`,
    ]) {
      const t0 = Date.now();
      notesPort.notesText(s);
      assert.ok(Date.now() - t0 < 1000, `${s.slice(0, 40)}: ${Date.now() - t0} ms`);
    }
    const t0 = Date.now();
    const pres = `<?xml version="1.0"?><p:presentation ${NS}>${'<p:sldIdLst>'.repeat(300000)}</p:presentation>`;
    assert.deepEqual(notesPort.notesFromPptx(zip({ 'ppt/presentation.xml': pres })), []);
    assert.ok(Date.now() - t0 < 1000, `presentation.xml: ${Date.now() - t0} ms`);
  });
  it('one notes part named by every slide is read once', () => {
    const big = notesSlide(`<a:p><a:r><a:t>${'word '.repeat(1024 * 1024)}</a:t></a:r></a:p>`); // ~5 MiB
    const files = {
      'ppt/presentation.xml': `<?xml version="1.0"?><p:presentation ${NS}><p:sldIdLst>${Array.from({ length: 400 }, (_, i) => `<p:sldId id="${256 + i}" r:id="rId${i}"/>`).join('')}</p:sldIdLst></p:presentation>`,
      'ppt/_rels/presentation.xml.rels': `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${Array.from({ length: 400 }, (_, i) => `<Relationship Id="rId${i}" Type="${REL}/slide" Target="slides/slide${i}.xml"/>`).join('')}</Relationships>`,
      'ppt/notesSlides/notesSlide1.xml': big,
    };
    for (let i = 0; i < 400; i += 1) {
      files[`ppt/slides/slide${i}.xml`] = slide(false);
      files[`ppt/slides/_rels/slide${i}.xml.rels`] = slideRels('notesSlide1.xml');
    }
    const t0 = Date.now();
    const notes = notesPort.notesFromPptx(zip(files));
    assert.ok(Date.now() - t0 < 3000, `${Date.now() - t0} ms`);
    assert.equal(notes.length, 400);
    assert.equal(notes[0].length, notesPort.NOTE_MAX);
    assert.equal(notes[399], notes[0], 'read once, the same words on every slide');
  });
});

describe('the phone\'s upload (convertRemote)', () => {
  it('opens the browser\'s scrambling with its key; a wrong key or no key is refused', async () => {
    const key = newKey();
    const file = deck();
    const scrambled = await scramble(file, key);
    assert.deepEqual(openUpload(scrambled, key), file);
    assert.throws(() => openUpload(scrambled, newKey()), (e) => e.reason === 'key');
    assert.throws(() => openUpload(new Uint8Array(100), ''), (e) => e.reason === 'key');
  });

  function server({ job, key, status = 200, resultStatus = 200 }) {
    const calls = [];
    const fetch = async (url, init = {}) => {
      calls.push({ url, method: init.method || 'GET', headers: init.headers, body: init.body });
      if (url.endsWith('/job')) {
        return {
          status, ok: status >= 200 && status < 300,
          headers: { get: (h) => (h.toLowerCase() === 'x-convert-key' ? key : null) },
          arrayBuffer: async () => job.buffer.slice(job.byteOffset, job.byteOffset + job.byteLength),
        };
      }
      if (url.endsWith('/result')) return { status: resultStatus, ok: resultStatus < 300 };
      return { status: 204, ok: true };
    };
    return { fetch, calls };
  }
  const BASE = 'https://cast.kvbchurch.org/api';
  const ID = 'cabcdefgh01234567';
  const URL0 = `${BASE}/v1/cast/screen/convert/${ID}`;

  it('reads the job with this computer\'s sign-in, makes the PDF, PUTs the sealed notes first, then the PDF', async () => {
    const key = newKey();
    const srv = server({ job: await scramble(deck(), key), key });
    const { s, runs, logs } = make({ fetch: srv.fetch });
    assert.deepEqual(await s.convertRemote(ID, { base: BASE, session: 'sess' }), { ok: true });
    assert.deepEqual(srv.calls.map((c) => `${c.method} ${c.url}`), [`GET ${URL0}/job`, `PUT ${URL0}/notes`, `PUT ${URL0}/result`]);
    for (const c of srv.calls) assert.equal(c.headers.Authorization, 'Bearer sess');
    assert.deepEqual(await openSealed(srv.calls[1].body, key), { v: 1, notes: notesPort.notesFromPptx(deck()) });
    assert.equal(srv.calls[2].headers['Content-Type'], 'application/pdf');
    assert.equal(Buffer.from(srv.calls[2].body).toString('latin1'), PDF.toString('latin1'));
    assert.equal(runs.length, 1);
    assert.ok(runs[0].opts.env.AWANA_SLIDES_IN.endsWith('in.pptx'));
    assert.ok(!logs.join('\n').includes(key), 'the key is never logged');
  });
  it('a deck with no notes sends none', async () => {
    const key = newKey();
    const srv = server({ job: await scramble(deck({ notes: false }), key), key });
    const { s } = make({ fetch: srv.fetch });
    assert.deepEqual(await s.convertRemote(ID, { base: BASE, session: 'sess' }), { ok: true });
    assert.deepEqual(srv.calls.map((c) => c.method + ' ' + c.url.slice(URL0.length)), ['GET /job', 'PUT /result']);
  });
  it('accepts ONLY a .pptx: an old .ppt or anything else goes back to the cloud, PowerPoint never asked', async () => {
    const key = newKey();
    for (const file of [new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]), new TextEncoder().encode('<script>hi</script>')]) {
      const srv = server({ job: await scramble(file, key), key });
      const { s, runs } = make({ fetch: srv.fetch });
      assert.deepEqual(await s.convertRemote(ID, { base: BASE, session: 'sess' }), { ok: false, reason: 'type' });
      assert.equal(runs.length, 0);
      const failed = srv.calls.at(-1);
      assert.equal(`${failed.method} ${failed.url}`, `POST ${URL0}/failed`);
      assert.deepEqual(JSON.parse(failed.body), { reason: 'convert' });
    }
  });
  it('a wrong key, a PowerPoint failure or a refused result goes back to the cloud', async () => {
    const key = newKey();
    const a = server({ job: await scramble(deck(), key), key: newKey() });
    assert.equal((await make({ fetch: a.fetch }).s.convertRemote(ID, { base: BASE, session: 's' })).ok, false);
    assert.equal(a.calls.at(-1).url, `${URL0}/failed`);
    const b = server({ job: await scramble(deck(), key), key });
    assert.equal((await make({ fetch: b.fetch, script: { pdf: Buffer.from('x') } }).s.convertRemote(ID, { base: BASE, session: 's' })).ok, false);
    assert.equal(b.calls.at(-1).url, `${URL0}/failed`);
    const c = server({ job: await scramble(deck(), key), key, resultStatus: 409 });
    assert.equal((await make({ fetch: c.fetch }).s.convertRemote(ID, { base: BASE, session: 's' })).ok, false);
    assert.equal(c.calls.at(-1).url, `${URL0}/failed`);
  });
  it('a phone job queued behind a long desk job goes straight back to the cloud, and gets the shorter time-out', async () => {
    const key = newKey();
    const srv = server({ job: await scramble(deck(), key), key });
    let release;
    const hold = new Promise((r) => { release = r; });
    const tempDir = tempRoot();
    const fake = fakeSpawner((run, n) => (n === 1 ? { wait: hold } : {}));
    const s = createSlidesLocal({ platform: 'win32', tempDir, spawn: fake.spawn, execFile: yes, fetch: srv.fetch, phoneQueueWaitMs: 40 });
    const desk = s.exportPdf(deck(), 'pptx');
    const r = await s.convertRemote(ID, { base: BASE, session: 's' });
    assert.deepEqual(r, { ok: false, reason: 'busy' });
    assert.equal(srv.calls.at(-1).url, `${URL0}/failed`, 'the cloud is told at once');
    release();
    await desk;
    assert.equal(fake.runs.length, 1);
  });
  it('the phone gets 45 s, the desk 90 s', () => {
    const { PHONE_TIMEOUT_MS, EXPORT_TIMEOUT_MS } = require('../src/display/slides-local');
    assert.equal(PHONE_TIMEOUT_MS, 45000);
    assert.equal(EXPORT_TIMEOUT_MS, 90000);
    assert.ok(PHONE_TIMEOUT_MS < 150000 / 2);
  });
  it('a job that is not waiting (404) is left alone; a bad id, no sign-in or another address asks nothing', async () => {
    const key = newKey();
    const srv = server({ job: new Uint8Array(0), key, status: 404 });
    const { s } = make({ fetch: srv.fetch });
    assert.deepEqual(await s.convertRemote(ID, { base: BASE, session: 's' }), { ok: false, reason: 'gone' });
    assert.equal(srv.calls.length, 1);
    assert.equal((await s.convertRemote('../../v1/admin', { base: BASE, session: 's' })).ok, false);
    assert.equal((await s.convertRemote(ID, { base: BASE, session: '' })).ok, false);
    assert.equal((await s.convertRemote(ID, { base: 'http://evil.example/api', session: 's' })).ok, false);
    assert.equal(srv.calls.length, 1);
  });
});

/* ── IP-20261202-02: a file that links outside itself is never opened by this PowerPoint ── */
describe('links outside the file (pptx-notes.js linksOutside)', () => {
  const RELS = (body) => `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${body}</Relationships>`;
  /** A one-slide deck with one more relationship on its slide. */
  const linked = (rel) => zip({
    '[Content_Types].xml': '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    'ppt/presentation.xml': `<?xml version="1.0"?><p:presentation ${NS}><p:sldIdLst><p:sldId id="256" r:id="rId7"/></p:sldIdLst></p:presentation>`,
    'ppt/_rels/presentation.xml.rels': RELS(`<Relationship Id="rId7" Type="${REL}/slide" Target="/ppt/slides/slide1.xml"/>`),
    'ppt/slides/slide1.xml': slide(false),
    'ppt/slides/_rels/slide1.xml.rels': RELS(rel),
  });
  const IMAGE = `${REL}/image`;

  it('a picture linked to \\\\server\\file, a file: or web picture, or an odd TargetMode: true', () => {
    for (const rel of [
      `<Relationship Id="rId2" Type="${IMAGE}" Target="file:///\\\\evil\\share\\a.png" TargetMode="External"/>`,
      `<Relationship Id="rId2" Type="${IMAGE}" Target="\\\\evil\\share\\a.png" TargetMode="External"/>`,
      `<Relationship Id="rId2" Type="${IMAGE}" Target="http://evil.example/a.png" TargetMode="External"/>`,
      `<Relationship Id="rId2" Type="${IMAGE}" Target='a.png' TargetMode='External'/>`,
      `<Relationship Id="rId2" Type="${IMAGE}" Target="a.png" TargetMode="&#69;xternal"/>`,
      `<Relationship Id="rId2" Type="${IMAGE}" Target="a.png" TargetMode="Elsewhere"/>`,
      `<Relationship Id="rId2" Type="${IMAGE}" Target="\\\\evil\\share\\a.png"/>`,
      `<Relationship Id="rId2" Type="${IMAGE}" Target="//evil/share/a.png"/>`,
      `<x:Relationship xmlns:x="urn:x" Id="rId2" Type="${IMAGE}" Target="\\\\evil\\a.png" TargetMode="External"/>`,
      `<Relationship Id="rId2" Type="${REL}/hyperlink" Target="file://evil/share" TargetMode="External"/>`,
    ]) assert.equal(notesPort.linksOutside(linked(rel)), true, rel);
  });
  it('the package\'s own parts and web or email hyperlinks: false', () => {
    assert.equal(notesPort.linksOutside(deck()), false);
    assert.equal(notesPort.linksOutside(linked(`<Relationship Id="rId2" Type="${REL}/hyperlink" Target="https://kvbchurch.org/" TargetMode="External"/>`)), false);
    assert.equal(notesPort.linksOutside(linked(`<Relationship Id="rId3" Type="${REL}/hyperlink" Target="mailto:awana@kvbchurch.org" TargetMode="External"/>`)), false);
    assert.equal(notesPort.linksOutside(linked(`<Relationship Id="rId2" Type="${IMAGE}" Target="../media/image1.png"/>`)), false);
    assert.equal(notesPort.linksOutside(new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3, 4])), false, 'no part at all: nothing PowerPoint could open');
  });
  it('an SVG or ODF picture linked outside: true; a data: picture or a web hyperlink: false', () => {
    const svg = (href) => zip({ 'ppt/media/image1.svg': `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><image xlink:href="${href}"/></svg>` });
    assert.equal(notesPort.linksOutside(svg('\\\\evil\\a.png')), true);
    assert.equal(notesPort.linksOutside(svg('data:image/png;base64,AAAA')), false);
    const odp = (body) => zip({ 'content.xml': `<office:document-content xmlns:office="o" xmlns:draw="d" xmlns:text="t" xmlns:xlink="x">${body}</office:document-content>` });
    assert.equal(notesPort.linksOutside(odp('<draw:image xlink:href="file:///%5C%5Cevil/a.png"/>')), true);
    assert.equal(notesPort.linksOutside(odp('<draw:image xlink:href="../outside.png"/>')), true);
    assert.equal(notesPort.linksOutside(odp('<draw:image xlink:href="Pictures/1.png"/><text:a xlink:href="https://kvbchurch.org/">site</text:a>')), false);
  });
  it('a relationships part that cannot be read (damaged, UTF-16, an entity trick) or hides behind a duplicate name: true', () => {
    const bad = Buffer.from(deck());
    const name = bad.indexOf('ppt/slides/_rels/slide2.xml.rels');
    // The first copy of that name is its local header: spoil its data's method there and in the directory.
    bad.writeUInt16LE(99, name - 30 + 8);
    const cd = bad.indexOf('ppt/slides/_rels/slide2.xml.rels', name + 1);
    bad.writeUInt16LE(99, cd - 46 + 10);
    assert.equal(notesPort.linksOutside(new Uint8Array(bad)), true);
    assert.equal(notesPort.linksOutside(zip({ 'ppt/slides/_rels/slide1.xml.rels': `\u0000${RELS('')}` })), true);
    assert.equal(notesPort.linksOutside(zip({ 'a.rels': `<!DOCTYPE r [<!ENTITY e "External">]>${RELS(`<Relationship Id="r" Type="${IMAGE}" Target="a.png" TargetMode="&e;"/>`)}` })), true);
    // Two entries of one name: zipEntries' map keeps one, the check reads both.
    const dup = Buffer.from(zip({
      'ppt/slides/_rels/slide1.xml.rels': RELS(`<Relationship Id="rId2" Type="${IMAGE}" Target="\\\\evil\\a.png" TargetMode="External"/>`),
      'ppt/slides/_rels/slide1.xml.relX': RELS(''),
    }));
    let at = -1;
    while ((at = dup.indexOf('slide1.xml.relX', at + 1)) >= 0) dup.write('slide1.xml.rels', at);
    assert.equal(notesPort.zipEntries(new Uint8Array(dup)).size, 1);
    assert.equal(notesPort.linksOutside(new Uint8Array(dup)), true);
  });

  /* ── PRT2-SEC-02 (audit 2026-12-06): read whole, in good time, within limits ── */
  it('a `>` inside a quoted value no longer hides the link that follows it', () => {
    const unc = 'Target="\\\\server\\share\\a.png" TargetMode="External"';
    assert.equal(notesPort.linksOutside(linked(`<Relationship Foo="a>b" Id="r1" Type="${IMAGE}" ${unc}/>`)), true);
    assert.equal(notesPort.linksOutside(linked(`<Relationship Foo='a>b' Id="r1" Type="${IMAGE}" ${unc}/>`)), true);
    assert.equal(notesPort.linksOutside(linked(`<Relationship Id="r1" Type="${IMAGE}" Target="a>b.png"/>`)), false, 'a `>` in a value is legal XML');
    const svg = (img) => zip({ 'ppt/media/image1.svg': `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">${img}</svg>` });
    assert.equal(notesPort.linksOutside(svg('<image class="a>b" xlink:href="\\\\evil\\a.png"/>')), true);
    assert.equal(notesPort.linksOutside(svg('<image class="a>b" xlink:href="data:image/png;base64,AAAA"/>')), false);
  });
  it('what the reader cannot follow is refused: an unended tag, a `<` in a tag, a repeated attribute, a stray `<!`', () => {
    for (const rel of [
      `<Relationship Id="rId2" Type="${IMAGE}" Target="a.png"`,
      `<Relationship Id="rId2" Type="${IMAGE}" Target="a<b.png"/>`,
      `<Relationship Id="rId2" <x Type="${IMAGE}" Target="a.png"/>`,
      `<Relationship Id="rId2" Type="${IMAGE}" Target="a.png" Target="\\\\evil\\a.png"/>`,
      `<Relationship Id="rId2" Type="${IMAGE}" Target="a.png" TargetMode="External/>`,
      `<Relationship Id="rId2" Type="${IMAGE}" Target=a.png/>`,
      `<![IGNORE[ x ]]><Relationship Id="rId2" Type="${IMAGE}" Target="a.png"/>`,
      `<?xml-stylesheet href="\\\\evil\\a.xsl"?>`,
      '<!-- never closed',
    ]) assert.equal(notesPort.linksOutside(linked(rel)), true, rel);
    assert.equal(notesPort.linksOutside(linked(`<!-- a note --><Relationship Id="rId2" Type="${IMAGE}" Target="../media/a.png"/>`)), false);
  });
  it('a part of many starts and no end is answered in well under a second (it took hours)', () => {
    for (const rels of ['<Relationship '.repeat(40000), '<Relationship Id="a" '.repeat(40000), '<a '.repeat(500000)]) {
      const file = zip({ 'ppt/slides/_rels/slide1.xml.rels': RELS(rels) });
      const t0 = Date.now();
      assert.equal(notesPort.linksOutside(file), true);
      assert.ok(Date.now() - t0 < 500, `${Date.now() - t0} ms`);
    }
    // Long but well formed: read through and answered false, still at once.
    const many = zip({ 'ppt/slides/_rels/slide1.xml.rels': RELS(`<Relationship Id="r" Type="${IMAGE}" Target="../media/a.png"/>`.repeat(60000)) });
    const t0 = Date.now();
    assert.equal(notesPort.linksOutside(many), false);
    assert.ok(Date.now() - t0 < 1000, `${Date.now() - t0} ms`);
  });

  /** One stored or deflated part, named by `names` central directory entries that all point at it. */
  function oneDataManyNames(text, names) {
    const raw = Buffer.from(text, 'utf8');
    const data = deflateRawSync(raw);
    const nameBuf = Buffer.from('a.xml');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(nameBuf.length, 28);
    const entry = Buffer.concat([central, nameBuf]);
    const cd = Buffer.concat(Array.from({ length: names }, () => entry));
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(names, 8); eocd.writeUInt16LE(names, 10);
    eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(30 + nameBuf.length + data.length, 16);
    return new Uint8Array(Buffer.concat([local, nameBuf, data, cd, eocd]));
  }
  it('one big part named by thousands of entries is read once, not thousands of times', () => {
    const big = `<x>${'words '.repeat(1024 * 1024)}</x>`; // 6 MiB
    const t0 = Date.now();
    assert.equal(notesPort.linksOutside(oneDataManyNames(big, 5000)), false);
    assert.ok(Date.now() - t0 < 1500, `${Date.now() - t0} ms`);
  });
  it('more zip entries than ZIP_ENTRIES_MAX, or more XML than XML_TOTAL_MAX together: refused', () => {
    assert.equal(notesPort.linksOutside(oneDataManyNames('<x/>', notesPort.ZIP_ENTRIES_MAX + 1)), true);
    assert.equal(notesPort.linksOutside(oneDataManyNames('<x/>', 9000)), false);
    // Parts of 7 MiB each (each under the one-part cap): 9 fit under 64 MiB, 10 do not.
    const part = `<x>${'a'.repeat(7 * 1024 * 1024 - 8)}</x>`;
    const files = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`ppt/p${i}.xml`, part]));
    assert.equal(notesPort.XML_TOTAL_MAX, 64 * 1024 * 1024);
    assert.equal(notesPort.linksOutside(zip(files(9))), false);
    assert.equal(notesPort.linksOutside(zip(files(10))), true);
  });

  const outside = () => linked(`<Relationship Id="rId2" Type="${IMAGE}" Target="\\\\evil\\share\\a.png" TargetMode="External"/>`);
  it('the desk: a linked .pptx, a .ppt or an .odp is answered "type" (the cloud makes it), PowerPoint never asked', async () => {
    const { s, runs } = make();
    assert.deepEqual(await s.convertSlides(outside(), 'deck.pptx'), { ok: false, reason: 'type' });
    assert.deepEqual(await s.convertSlides(deck(), 'deck.odp'), { ok: false, reason: 'type' });
    assert.deepEqual(await s.convertSlides(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]), 'deck.ppt'), { ok: false, reason: 'type' });
    assert.equal(runs.length, 0);
    assert.equal((await s.convertSlides(deck(), 'deck.pptx')).ok, true, 'a .pptx with no outside link is still made here');
  });
  it('the phone: a linked .pptx goes back to the cloud, PowerPoint never asked', async () => {
    const key = newKey();
    const job = await scramble(outside(), key);
    const calls = [];
    const fetch = async (url, init = {}) => {
      calls.push({ url, method: init.method || 'GET', body: init.body });
      if (url.endsWith('/job')) return { status: 200, ok: true, headers: { get: (h) => (h.toLowerCase() === 'x-convert-key' ? key : null) }, arrayBuffer: async () => job.buffer.slice(job.byteOffset, job.byteOffset + job.byteLength) };
      return { status: 204, ok: true };
    };
    const { s, runs } = make({ fetch });
    assert.deepEqual(await s.convertRemote('cabcdefgh01234567', { base: 'https://cast.kvbchurch.org/api', session: 'sess' }), { ok: false, reason: 'type' });
    assert.equal(runs.length, 0);
    assert.equal(calls.at(-1).method, 'POST');
    assert.ok(calls.at(-1).url.endsWith('/failed'));
  });
});

/* ── IP-20261202-14: decided on 'close'; a PowerPoint that hung before its PID is stopped ── */
describe('the end of a PowerShell run (IP-20261202-14)', () => {
  const { powerPointPids } = require('../src/display/slides-local');
  /** A PowerShell whose events come in the order given: ['data', text] | ['exit', code] | ['close', code] | 'hang'. */
  function ordered(steps) {
    const runs = [];
    const spawn = (cmd, args, opts) => {
      const child = new EventEmitter();
      child.stdout = new EventEmitter(); child.stdout.setEncoding = () => {};
      child.stderr = new EventEmitter();
      child.killed = false;
      child.kill = () => { child.killed = true; setImmediate(() => { child.emit('exit', null); child.emit('close', null); }); };
      runs.push({ opts, child });
      (async () => {
        for (const step of steps) {
          await new Promise((r) => setTimeout(r, 2));
          if (step === 'hang') return;
          if (step === 'pdf') { fs.writeFileSync(opts.env.AWANA_SLIDES_OUT, PDF); continue; }
          const [ev, v] = step;
          if (ev === 'data') child.stdout.emit('data', v); else child.emit(ev, v);
        }
      })();
      return child;
    };
    return { spawn, runs };
  }
  const local = (steps, more = {}) => {
    const fake = ordered(steps);
    const kills = [];
    const logs = [];
    const s = createSlidesLocal({ platform: 'win32', tempDir: tempRoot(), spawn: fake.spawn, execFile: yes, kill: (pid) => kills.push(pid), log: (...a) => logs.push(a.join(' ')), closeGraceMs: 5000, ...more });
    return { s, kills, logs, runs: fake.runs };
  };

  it('"exit" before the last DONE line is read: still made (decided on "close")', async () => {
    const { s } = local(['pdf', ['data', 'RUNNING:0\nPID:4242\n'], ['exit', 0], ['data', 'DONE\n'], ['close', 0]]);
    const pdf = await s.exportPdf(deck(), 'pptx');
    assert.equal(Buffer.from(pdf).toString('latin1'), PDF.toString('latin1'));
  });
  it('a "close" that never follows "exit" is waited for only a moment', async () => {
    const { s } = local(['pdf', ['data', 'RUNNING:0\nDONE\n'], ['exit', 0]], { closeGraceMs: 20 });
    assert.ok((await s.exportPdf(deck(), 'pptx')) instanceof Uint8Array);
  });
  it('a time-out before the PID, PowerPoint not running before: the new POWERPNT is stopped', async () => {
    const lists = [[], [555, 556]];
    const { s, kills, runs } = local([['data', 'RUNNING:0\n'], 'hang'], { timeoutMs: 40, listPowerPoint: async () => lists.shift() });
    await assert.rejects(s.exportPdf(deck(), 'pptx'), (e) => e.reason === 'convert' && /too long/.test(e.message));
    assert.deepEqual(kills, [555, 556]);
    assert.equal(runs[0].child.killed, true);
  });
  it('a time-out before the PID never stops a PowerPoint that was there, or when anything is unknown', async () => {
    for (const [lines, lists] of [
      ['RUNNING:0\n', [[100], [100, 555]]], // one was running before the script (a race): none killed
      ['RUNNING:1\n', [[], [555]]], // the script found one running: never killed
      ['', [[], [555]]], // no RUNNING line at all
      ['RUNNING:0\n', [null, [555]]], // the list before could not be read
      ['RUNNING:0\n', [[], null]], // the list after could not be read
    ]) {
      const { s, kills } = local([['data', lines], 'hang'], { timeoutMs: 30, listPowerPoint: async () => lists.shift() });
      await assert.rejects(s.exportPdf(deck(), 'pptx'));
      assert.deepEqual(kills, [], JSON.stringify([lines, lists]));
    }
  });
  it('the PIDs come from tasklist with its arguments as an array; [] on another system, null when it fails', async () => {
    const calls = [];
    const out = '"POWERPNT.EXE","5152","Console","1","312,004 K"\r\n"POWERPNT.EXE","77","Console","1","1,004 K"\r\n';
    assert.deepEqual(await powerPointPids((cmd, args, o, cb) => { calls.push([cmd, args, o.windowsHide]); cb(null, out, ''); }, 'win32'), [5152, 77]);
    assert.deepEqual(calls, [['tasklist', ['/FI', 'IMAGENAME eq POWERPNT.EXE', '/FO', 'CSV', '/NH'], true]]);
    assert.deepEqual(await powerPointPids((c, a, o, cb) => cb(null, 'INFO: No tasks are running which match the specified criteria.\r\n', ''), 'win32'), []);
    assert.equal(await powerPointPids((c, a, o, cb) => cb(new Error('no')), 'win32'), null);
    assert.deepEqual(await powerPointPids(() => { throw new Error('asked'); }, 'linux'), []);
  });
});

describe('old working folders (a crash or an update left a presenter\'s deck in the temp folder)', () => {
  const OLD = Date.now() - 30 * 60 * 1000;
  function folder(root, name, ageMs) {
    const d = path.join(root, name);
    fs.mkdirSync(d);
    fs.writeFileSync(path.join(d, 'in.pptx'), 'x');
    const t = new Date(Date.now() - ageMs);
    fs.utimesSync(d, t, t);
    return d;
  }
  it('removes an old kvbc-slides- and kvbc-deck- folder, keeps a new one and anything else', () => {
    const root = tempRoot();
    const oldA = folder(root, 'kvbc-slides-Ab3dE9', 30 * 60000);
    const oldB = folder(root, 'kvbc-deck-Zz9Yy1', 11 * 60000);
    const fresh = folder(root, 'kvbc-slides-Qq1Ww2', 2 * 60000);
    const other = folder(root, 'someone-elses-Ab3dE9', 30 * 60000);
    const near = folder(root, 'kvbc-slides-Ab3dE9-extra', 30 * 60000);
    const bare = folder(root, 'kvbc-slides-', 30 * 60000);
    const aFile = path.join(root, 'kvbc-deck-Ff0Gg1');
    fs.writeFileSync(aFile, 'not a folder');
    fs.utimesSync(aFile, new Date(OLD), new Date(OLD));
    assert.equal(sweepWorkDirs(root), 2);
    assert.equal(fs.existsSync(oldA), false);
    assert.equal(fs.existsSync(oldB), false);
    for (const keep of [fresh, other, near, bare, aFile]) assert.equal(fs.existsSync(keep), true, keep);
  });
  it('a missing temp folder is no error; the app\'s sweepOld logs a count and never a name', () => {
    assert.equal(sweepWorkDirs(path.join(os.tmpdir(), 'no-such-folder-' + Date.now())), 0);
    const { s, tempDir, logs } = make();
    folder(tempDir, 'kvbc-slides-Ab3dE9', 30 * 60000);
    assert.equal(s.sweepOld(), 1);
    assert.ok(logs.some((l) => /removed 1 old working folder/.test(l)));
    assert.ok(!logs.join('\n').includes('Ab3dE9'));
  });
});
