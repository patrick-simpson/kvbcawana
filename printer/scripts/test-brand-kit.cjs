#!/usr/bin/env node
// The brand kit on the label printer: the generated copy, the packaging, and
// the fail-open promise.
//
//   1. THE COPY. print-server/public/brand/ is not committed: it is a copy of
//      the one canonical kit (shared/brand/) that
//      scripts/family-assets.mjs makes before every test run, dev start and
//      packaging (npm test's pretest, print-server's prestart, electron-app's
//      predev / prebuild / predist, release-app.yml). Here it must exist and be
//      byte-identical to the canonical kit: no missing file, no extra file, no
//      changed byte, no CR line ending.
//   2. PACKAGING. The installer ships the kit because electron-builder's
//      extraResources copies print-server/public/** and print-server/*.js
//      (brand.js), and the build scripts make the copy first. If that filter
//      narrows or a script loses its copy step, the kit silently stops
//      shipping and every label falls back; this fails first.
//   3. FAIL-OPEN. A missing folder, a corrupt font, a broken mark: the kit
//      reports what failed (as data and as {type, message} warnings on
//      /health) and a label still renders, every time. A child at the door
//      always gets a label.
//
// Run: npm run test:brand   (after `npm run assets` if the copy is not there)

'use strict';

const { fakePowerShell } = require('./print-safety.cjs');   // FIRST: no test ever prints on a real printer (owner 2026-12-11)
let __suiteFinished = false;
process.on('exit', (code) => {
  if (code === 0 && !__suiteFinished) {
    console.error('✗ Test suite terminated before completing (crash swallowed?) — failing.');
    process.exitCode = 1;
  }
});

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { MIRROR_DIR, KIT_DIR, REPO, hashTree, filesWithCarriageReturns } = require('./brand-manifest.cjs');

const PORT = Number(process.env.AWANA_TEST_PORT || require('./free-port.cjs')());
const BASE = `http://127.0.0.1:${PORT}`;

let passed = 0;
let failed = 0;
function check(name, cond, detail) {
  if (cond) passed++;
  else {
    failed++;
    console.error(`  ✗ ${name}${detail ? ' — ' + detail : ''}`);
  }
}

async function main() {
  // ── 1. The copy is the canonical kit ───────────────────────────────────────
  console.log('brand kit: the print server\'s copy is byte-identical to the canonical kit');
  {
    const HOW = 'run `npm run assets` (npm test does); the copy is generated from shared/brand, never edited here';
    check('the canonical kit exists', fs.existsSync(KIT_DIR), KIT_DIR);
    check('the copy exists', fs.existsSync(MIRROR_DIR), `${MIRROR_DIR} — ${HOW}`);
    const canon = fs.existsSync(KIT_DIR) ? hashTree(KIT_DIR) : [];
    const actual = fs.existsSync(MIRROR_DIR) ? hashTree(MIRROR_DIR) : [];
    const want = new Map(canon.map((e) => [e.file, e.sha256]));
    check('the canonical kit is a real kit (fonts, marks, tokens)', want.size >= 60
      && want.has('tokens.json') && want.has('fonts/PaytoneOne-Regular.ttf') && want.has('logos/sparks-black.svg'),
      `${want.size} entries`);
    const seen = new Set();
    for (const { file, sha256 } of actual) {
      seen.add(file);
      if (!want.has(file)) check(`copied file ${file} is in the canonical kit`, false, `an extra file — ${HOW}`);
      else check(`copied file ${file} matches the canonical kit`, want.get(file) === sha256, `changed — ${HOW}`);
    }
    for (const file of want.keys()) {
      if (!seen.has(file)) check(`canonical file ${file} is in the copy`, false, `missing — ${HOW}`);
    }
    // A CRLF checkout of the kit (Git for Windows' default) would be copied
    // as CRLF and agree with itself, so line endings are checked on their own:
    // the kit's text files are LF, everywhere.
    const crlf = fs.existsSync(KIT_DIR) ? filesWithCarriageReturns(KIT_DIR) : [];
    check('no text file in the kit has a CR line ending (the kit is LF only)', crlf.length === 0,
      `${crlf.slice(0, 5).join(', ')} — check shared/brand out with core.autocrlf=false`);

    // The detector: text files with a CR are listed, fonts (binary, full of
    // 0x0D bytes) never are.
    const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'awana-brand-eol-'));
    try {
      const probe = path.join(scratch, 'probe');
      fs.mkdirSync(path.join(probe, 'logos'), { recursive: true });
      fs.mkdirSync(path.join(probe, 'fonts'));
      fs.writeFileSync(path.join(probe, 'tokens.css'), ':root {\n  --a: 1;\n}\n');
      fs.writeFileSync(path.join(probe, 'logos', 'x.svg'), '<svg>\r\n</svg>\r\n');
      fs.writeFileSync(path.join(probe, 'fonts', 'x.ttf'), Buffer.from([0x00, 0x01, 0x0D, 0x0A, 0x0D]));
      const listed = filesWithCarriageReturns(probe);
      check('a CRLF SVG is caught, an LF stylesheet and a binary font are not',
        listed.length === 1 && listed[0] === 'logos/x.svg', JSON.stringify(listed));
    } finally {
      try { fs.rmSync(scratch, { recursive: true, force: true }); } catch { /* best effort */ }
    }

    // And git: the canonical kit's text types are LF in every checkout and
    // normalised on commit (shared/.gitattributes); the fonts are binary.
    // Checked only where this is a git work tree (it is in CI and in every clone).
    const files = ['shared/brand/tokens.css', 'shared/brand/logos/sparks-black.svg', 'shared/brand/fonts/PaytoneOne-Regular.ttf'];
    const attr = spawnSync('git', ['check-attr', 'text', 'eol', '--', ...files], { cwd: path.join(REPO, '..'), encoding: 'utf8' });
    if (attr.status === 0 && attr.stdout) {
      const a = (file, name) => {
        const m = attr.stdout.match(new RegExp(`^${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}: ${name}: (\\S+)$`, 'm'));
        return m ? m[1] : null;
      };
      for (const file of files.slice(0, 2)) {
        check(`git keeps ${file} LF (text, eol=lf)`, a(file, 'text') === 'set' && a(file, 'eol') === 'lf', attr.stdout);
      }
      check('git never converts a kit font (binary)', a(files[2], 'text') === 'unset', attr.stdout);
    } else {
      console.log('  (not a git work tree here: .gitattributes check skipped)');
    }
  }

  // ── 2. The installer ships it ──────────────────────────────────────────────
  console.log('brand kit: the installer packages the kit and its loader');
  {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'electron-app', 'package.json'), 'utf8'));
    const extra = ((pkg.build || {}).extraResources || []).find((r) => r && r.from === '../print-server');
    check('extraResources copies ../print-server', !!extra, JSON.stringify((pkg.build || {}).extraResources));
    const filter = (extra && extra.filter) || [];
    check('...into resources/print-server, where server.js looks for public/brand',
      extra && extra.to === 'print-server', extra && extra.to);
    check('...including public/** (the fonts and club marks)',
      filter.includes('public/**') || filter.includes('public/brand/**'), JSON.stringify(filter));
    check('...and *.js at its root (brand.js, the loader)', filter.includes('*.js'), JSON.stringify(filter));
    check('brand.js sits at the print-server root, where *.js matches it',
      fs.existsSync(path.join(REPO, 'print-server', 'brand.js')));
    // The copy is generated, so every road to a build or a run must make it first.
    const COPY = 'family-assets.mjs printer';
    const scripts = (file) => JSON.parse(fs.readFileSync(path.join(REPO, file), 'utf8')).scripts || {};
    check('npm test copies the kit first (printer pretest)', /family-assets\.mjs printer/.test(scripts('package.json').pretest || ''), COPY);
    check('electron-app copies it before the installer is built (prebuild and predist; the renderer build is gone, 13.0.0)',
      /family-assets\.mjs printer/.test(scripts('electron-app/package.json').prebuild || '')
      && /family-assets\.mjs printer/.test(scripts('electron-app/package.json').predist || ''), COPY);
    check('...before a dev start (electron-app predev)', /family-assets\.mjs printer/.test(scripts('electron-app/package.json').predev || ''), COPY);
    check('...and before a bare server start (print-server prestart)', /family-assets\.mjs printer/.test(scripts('print-server/package.json').prestart || ''), COPY);
    check('no filter excludes the kit', !filter.some((f) => /^!/.test(f) && /public|brand|\.ttf|\.svg/.test(f)),
      JSON.stringify(filter));
  }

  // ── 3. The loader ──────────────────────────────────────────────────────────
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'awana-brand-'));
  const binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'awana-brand-bin-'));
  fakePowerShell(binDir);
  fs.writeFileSync(path.join(dataDir, 'clubbers.csv'), 'FirstName,LastName\nTestkid,Sample\n');
  process.env.AWANA_DATA_DIR = dataDir;
  process.env.AWANA_PORT = String(PORT);
  process.env.AWANA_BIND_HOST = '127.0.0.1';
  const server = require(path.join(REPO, 'print-server', 'server.js'));
  const brand = require(path.join(REPO, 'print-server', 'brand.js'));
  const SHIPPED = brand.DEFAULT_BRAND_DIR;

  console.log('brand kit: the shipped kit loads whole');
  {
    const st = brand.status();
    check('all seven label fonts loaded', st.fonts.loaded.length === 7 && st.fonts.failed.length === 0, JSON.stringify(st.fonts));
    check('...by family: Paytone One, Londrina Solid (+ Black), Figtree, and the club faces Comic Neue (+ Bold), Playfair Display',
      ['Paytone One', 'Londrina Solid', 'Londrina Solid Black', 'Figtree', 'Comic Neue', 'Comic Neue Bold', 'Playfair Display']
        .every((f) => st.fonts.loaded.includes(f)));
    // The club faces (owner 2026-10-12) are the full upstream files, pinned:
    // a subset or a changed file would print a different label, and Playfair
    // Display carries a Reserved Font Name (lobby's brandKit.test.js holds it
    // to the same whole-font rule as Paytone One and Londrina Solid).
    const crypto = require('crypto');
    const PINS = {
      'ComicNeue-Regular.ttf': ['a0ee5a37c8b27c4db0700137d928598b1e23b0089e1546a8961909176b779360', 57248],
      'ComicNeue-Bold.ttf': ['3e7e5fccfd7e0788f317b43312151c1bd5cf058c9697a8d83eac3939050bd61e', 55716],
      'PlayfairDisplay-Variable.ttf': ['c40f2293766a503bc70cce9e512ef844a4ccb7cbcde792fe2ea31d191917d8d6', 300724],
    };
    for (const [file, [sha, bytes]] of Object.entries(PINS)) {
      const buf = fs.readFileSync(path.join(MIRROR_DIR, 'fonts', file));
      check(`${file} is the pinned upstream file (${bytes} bytes)`,
        buf.length === bytes && crypto.createHash('sha256').update(buf).digest('hex') === sha, `${buf.length} bytes`);
    }
    check('each club face ships with its license', ['OFL-ComicNeue.txt', 'OFL-PlayfairDisplay.txt']
      .every((f) => fs.existsSync(path.join(MIRROR_DIR, 'fonts', f))));
    check('the club faces are keyed to Puggles, Cubbies, Trek and Journey, and every family they name is registered',
      JSON.stringify(Object.keys(brand.CLUB_FACES).sort()) === JSON.stringify(['cubbie', 'journey', 'puggle', 'trek'])
      && Object.values(brand.CLUB_FACES).every((set) => ['shout', 'bold', 'regular'].every((t) => brand.FONT_FILES.some((f) => f.family === set[t].family))));
    check('...and each club face set is ready on the shipped kit', ['puggle', 'cubbie', 'trek', 'journey'].every((k) => brand.clubFaces(k))
      && brand.clubFaces('spark') === null && brand.clubFaces('t&t') === null && brand.clubFaces(null) === null);
    // The shout is named in three places that must agree: the canvas
    // registration here, the kit's tokens (what the dashboard, the phone and
    // the status window ask for) and the @font-face the pages load. A family
    // renamed in one and not the others prints the right label and draws the
    // screens in a fallback face.
    const shoutTokens = fs.readFileSync(path.join(MIRROR_DIR, 'tokens.css'), 'utf8').match(/--brand-font-display:\s*'([^']+)'/);
    const shoutJson = JSON.parse(fs.readFileSync(path.join(MIRROR_DIR, 'tokens.json'), 'utf8'));
    const shoutFaces = [...fs.readFileSync(path.join(MIRROR_DIR, 'fonts.css'), 'utf8').matchAll(/font-family:\s*'([^']+)'/g)].map((m) => m[1]);
    check('the shout the renderer registers is the shout the kit’s tokens name',
      !!shoutTokens && shoutTokens[1] === 'Paytone One' && brand.FONT_FILES[0].family === shoutTokens[1],
      `${shoutTokens && shoutTokens[1]} vs ${brand.FONT_FILES[0].family}`);
    check('...and the tokens.json family, and an @font-face the pages can load it from',
      JSON.stringify(shoutJson).includes('"Paytone One') && shoutFaces.includes(brand.FONT_FILES[0].family), shoutFaces.join(', '));
    check('...and the shout file is the kit’s TTF, the one fonts.css falls back to',
      brand.FONT_FILES[0].file === 'PaytoneOne-Regular.ttf'
      && fs.readFileSync(path.join(MIRROR_DIR, 'fonts.css'), 'utf8').includes('fonts/PaytoneOne-Regular.ttf'));
    check('nothing in the mirror still names the shout it replaced',
      !/galindo/i.test(fs.readdirSync(path.join(MIRROR_DIR, 'fonts')).join(' '))
      && !/galindo/i.test(['tokens.css', 'tokens.json', 'fonts.css'].map((f) => fs.readFileSync(path.join(MIRROR_DIR, f), 'utf8')).join('\n')));
    check('all six club marks loaded', st.marks.loaded.length === 6 && st.marks.failed.length === 0, JSON.stringify(st.marks));
    check('no brand warnings when the kit is whole', brand.warnings().length === 0, JSON.stringify(brand.warnings()));
    check('the shipped kit is the mirror', path.resolve(SHIPPED) === path.resolve(MIRROR_DIR));
  }

  console.log('brand kit: character coverage (the canvas leaves holes, it does not fall back)');
  {
    check('Paytone One draws a plain name', brand.fontCovers('Paytone One', 'Testkid'));
    check('Paytone One draws Latin-1 accents', brand.fontCovers('Paytone One', 'Zoë José Ñandú Çelik'));
    // What the swap from Galindo bought: these names used to fall back to the
    // old Windows face, and now print in the kit. The renderer (and the
    // wrapped custom-label cases in the golden suite) depend on it.
    check('Paytone One draws Vietnamese', brand.fontCovers('Paytone One', 'Thảo Nguyễn Thị Ấn Ễ Ọ'));
    check('Paytone One draws Ș and Ț (Romanian)', brand.fontCovers('Paytone One', 'Ștefan Țara șt țu'));
    check('Paytone One draws the Latin Extended-A names (Polish, Czech, Turkish, ...)',
      brand.fontCovers('Paytone One', 'Łukasz Žofie Şener Ğ İ Dvořák Ĳ'));
    // What it still lacks, and so still hands to the old face: every other
    // script. These are the strings the fail-open cases use, so they are
    // pinned to stay outside the character map.
    check('Paytone One has no Cyrillic', !brand.fontCovers('Paytone One', 'Дима') && !brand.fontCovers('Paytone One', 'Д'));
    check('Paytone One has no Greek (bar the few symbols Ω µ π)',
      !brand.fontCovers('Paytone One', 'Γιώργος') && brand.fontCovers('Paytone One', 'Ω µ π'));
    check('Paytone One has no CJK', !brand.fontCovers('Paytone One', '李明'));
    check('Paytone One has no Thai, Arabic or Devanagari',
      !brand.fontCovers('Paytone One', 'สวัสดี') && !brand.fontCovers('Paytone One', 'مرحبا') && !brand.fontCovers('Paytone One', 'नमस्ते'));
    check('one letter it lacks makes the whole string uncovered', !brand.fontCovers('Paytone One', 'Ana Дима'));
    check('a Latin letter it lacks (Ewe ɔ) is uncovered too', !brand.fontCovers('Paytone One', 'Kɔfi'));
    // The kit's Figtree has the combining accents but not the precomposed
    // Vietnamese letters, so a precomposed "Nguyễn" is NOT covered: the
    // shaper can often build the letter from parts, but a name never depends
    // on "often".
    check('a precomposed letter missing from the character map is not covered', !brand.fontCovers('Figtree', 'Nguy\u1EC5n'));
    check('a decomposed one whose parts are all there is', brand.fontCovers('Figtree', 'Nguye\u0302\u0303n'));
    // Paytone One has the combining circumflex and tilde (\u0302 \u0303) but
    // not the combining ring below (\u0325), so a base letter it draws can be
    // followed by an accent it does not: the split must take the two together.
    const nfd = brand.splitRuns('Paytone One', 'Ana\u0325 Nguye\u0302\u0303n');
    check('a run never separates a letter from its accent',
      nfd.every((r) => !/^[\u0300-\u036f]/.test(r.text)) && nfd.some((r) => !r.brand && r.text.includes('a\u0325')),
      JSON.stringify(nfd));
    check('...and a decomposed name whose accents it does have stays in the kit',
      brand.splitRuns('Paytone One', 'Nguye\u0302\u0303n').length === 1 && brand.fontCovers('Paytone One', 'Nguye\u0302\u0303n'));
    const keycap = brand.splitRuns('Figtree', 'Room 1\uFE0F\u20E3');
    check('...or a keycap digit from its selector',
      keycap.length === 2 && keycap[1].text === '1\uFE0F\u20E3' && keycap[1].brand === false, JSON.stringify(keycap));
    check('no font has an emoji', !brand.fontCovers('Figtree', '⭐'));
    check('every voice and club face has the ellipsis truncation appends',
      ['Paytone One', 'Londrina Solid', 'Londrina Solid Black', 'Figtree', 'Comic Neue', 'Comic Neue Bold', 'Playfair Display']
        .every((f) => brand.fontCovers(f, '…')));
    // The club faces' coverage, which decides what falls back on their labels
    // (each word the club face lacks goes to the stock voice, then the old
    // face). Measured from the files; pinned so a changed file says so.
    for (const f of ['Comic Neue', 'Comic Neue Bold']) {
      check(`${f} draws a plain name and Latin-1 accents`, brand.fontCovers(f, 'Testkid Zoë José Ñandú Çelik'));
      check(`${f} draws Polish and Czech (Ł Ž ř)`, brand.fontCovers(f, 'Łukasz Žofie Dvořák'));
      check(`${f} lacks Ș (it has Ț), Ğ İ, precomposed Vietnamese, Cyrillic and Greek (those words fall back)`,
        ['Ștefan', 'Ğ', 'İ', 'Thảo', 'Nguyễn', 'Дима', 'Γιώργος'].every((w) => !brand.fontCovers(f, w)));
    }
    check('Playfair Display draws Latin Extended-A, Romanian, Vietnamese and Cyrillic',
      brand.fontCovers('Playfair Display', 'Łukasz Žofie Şener Ğ İ Ştefan Ștefan Țara Thảo Nguyễn Thị Ấn Дима Добро'));
    check('Playfair Display lacks Greek and CJK (those words fall back)',
      !brand.fontCovers('Playfair Display', 'Γιώργος') && !brand.fontCovers('Playfair Display', '李明'));
    check('no club face has the Ewe ɔ or an emoji', ['Comic Neue', 'Comic Neue Bold', 'Playfair Display']
      .every((f) => !brand.fontCovers(f, 'ɔ') && !brand.fontCovers(f, '⭐')));
    const chain = brand.splitRuns(['Comic Neue', 'Paytone One'], 'Hi Ștefan Дима');
    check('a list of families: each word goes to the first that draws it, else to none',
      JSON.stringify(chain.map((r) => [r.text, r.family, r.brand])) === JSON.stringify([['Hi ', 'Comic Neue', true], ['Ștefan', 'Paytone One', true], [' ', 'Comic Neue', true], ['Дима', null, false]]),
      JSON.stringify(chain));
    const runs = brand.splitRuns('Figtree', '⭐ 10th club night tonight!');
    check('a mixed line splits into a fallback run and a brand run',
      runs.length === 2 && runs[0].brand === false && runs[0].text === '⭐' && runs[1].brand === true,
      JSON.stringify(runs));
    check('an unknown family covers nothing', !brand.fontCovers('Comic Sans MS', 'a'));
    check('readCmapRanges refuses garbage', brand.readCmapRanges(Buffer.from('not a font at all')) === null);
    check('readCmapRanges refuses a non-buffer', brand.readCmapRanges('x') === null);

    // Runs change face only BETWEEN words. Split letter by letter, a word the
    // kit face lacks one letter of prints as kit letters with an Arial letter
    // inside ("Nguy[ễ]n"), which reads as a misprint.
    const shape = (family, text) => brand.splitRuns(family, text).map((r) => (r.brand ? '' : '!') + r.text);
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const viet = shape('Paytone One', 'Chào mừng Nguyễn Thị Thảo');
    check('Vietnamese is now one run in the kit (Galindo had to hand every accented word over)',
      same(viet, ['Chào mừng Nguyễn Thị Thảo']), JSON.stringify(viet));
    const ro = shape('Paytone One', 'Bun venit, Ștefan!');
    check('...so is a Romanian name', same(ro, ['Bun venit, Ștefan!']), JSON.stringify(ro));
    const ewe = shape('Paytone One', 'Akwaaba Kɔfi Mensah');
    check('a word with a Latin letter the kit face lacks (ɔ) goes to the old face whole, its neighbours stay',
      same(ewe, ['Akwaaba ', '!Kɔfi', ' Mensah']), JSON.stringify(ewe));
    const mixed = shape('Paytone One', 'Welcome Дмитрий and Γιώργος, Anna');
    check('...and so does a word in a script the kit does not have at all',
      same(mixed, ['Welcome ', '!Дмитрий', ' and ', '!Γιώργος', ', Anna']), JSON.stringify(mixed));
    const cyr = shape('Paytone One', 'Добро пожаловать');
    check('...a line with nothing in the kit is all old face, word by word', same(cyr, ['!Добро', ' ', '!пожаловать']), JSON.stringify(cyr));
    const small = shape('Figtree', 'Gặp cô Nguyễn ở phòng 4');
    check('a small Figtree line splits at words as well',
      same(small, ['!Gặp', ' cô ', '!Nguyễn', ' ', '!ở', ' phòng 4']), JSON.stringify(small));
    const apos = shape('Figtree', 'O’Brien’s ⭐ table');
    check('an apostrophe inside a name stays in its word; an emoji is a unit of its own',
      same(apos, ['O’Brien’s ', '!⭐', ' table']), JSON.stringify(apos));
    const glued = shape('Figtree', 'Hi👋there');
    check('...even with no space around it', same(glued, ['Hi', '!👋', 'there']), JSON.stringify(glued));
  }

  // A font file that is cut short or corrupted is refused BEFORE the canvas
  // sees it. The canvas registers such a file, reports the family as present
  // and then draws every glyph empty (measured with the kit's previous shout
  // font, Galindo, cut to anywhere
  // from ~10% to ~60% of its length: the child's name printed blank while
  // /health said the fonts were fine), so a damaged face can never be let
  // through to be "used".
  console.log('brand kit: a damaged font file is refused before it is registered');
  {
    const FONT_DIR = path.join(SHIPPED, 'fonts');
    for (const { family, file } of brand.FONT_FILES) {
      const real = fs.readFileSync(path.join(FONT_DIR, file));
      check(`${family}: the shipped file is whole`, brand.fontFileProblem(real) === null, brand.fontFileProblem(real));
      const cutsLetThrough = [];
      for (let pct = 2; pct < 100; pct += 2) {
        const cut = Math.floor(real.length * pct / 100);
        if (brand.fontFileProblem(real.subarray(0, cut)) === null) cutsLetThrough.push(`${pct}%`);
      }
      if (brand.fontFileProblem(real.subarray(0, real.length - 4)) === null) cutsLetThrough.push('all but 4 bytes');
      check(`${family}: cut short anywhere, it is refused`, cutsLetThrough.length === 0, cutsLetThrough.join(', '));
      const zeroTail = Buffer.from(real);
      zeroTail.fill(0, Math.floor(real.length / 3));
      check(`${family}: full length with a zeroed tail, it is refused`, brand.fontFileProblem(zeroTail) !== null);
      // One changed byte in the middle of every table, and in the table
      // directory itself (a renamed table), is caught.
      const tables = [];
      for (let i = 0; i < real.readUInt16BE(4); i++) {
        const rec = 12 + i * 16;
        tables.push({ tag: real.toString('latin1', rec, rec + 4), rec, offset: real.readUInt32BE(rec + 8), length: real.readUInt32BE(rec + 12) });
      }
      const flipsLetThrough = [];
      for (const t of tables) {
        const bad = Buffer.from(real);
        bad[t.offset + Math.floor(t.length / 2)] ^= 0x5A;
        if (brand.fontFileProblem(bad) === null) flipsLetThrough.push(t.tag);
        const renamed = Buffer.from(real);
        renamed[t.rec] ^= 0x20;
        if (brand.fontFileProblem(renamed) === null) flipsLetThrough.push(`${t.tag} renamed`);
      }
      check(`${family}: one changed byte in any table, or a renamed table, is refused`,
        tables.length >= 10 && flipsLetThrough.length === 0, flipsLetThrough.join(', '));
    }
    check('a captive portal page is not a font file',
      brand.fontFileProblem(Buffer.from('<html>captive portal</html>')) === 'not a font file');
    check('nothing at all is not a font file', brand.fontFileProblem(Buffer.alloc(0)) === 'not a font file'
      && brand.fontFileProblem(null) === 'not a font file');
  }

  console.log('brand kit: SVG sizing for the canvas');
  {
    const sized = brand.svgAtSize('<svg xmlns="http://www.w3.org/2000/svg" width="76.375" height="24.5" viewBox="0 0 76.375 24.5"><path d="M0 0H1V1Z"/></svg>', 768);
    check('the root is re-sized to the long side, the viewBox kept',
      /<svg width="768\.000" height="246\.363"/.test(sized) && /viewBox="0 0 76\.375 24\.5"/.test(sized), sized && sized.slice(0, 120));
    const vbOnly = brand.svgAtSize('<svg viewBox="0 0 10 20"><g/></svg>', 100);
    check('a viewBox-only SVG takes its size from the viewBox', /width="50\.000" height="100\.000"/.test(vbOnly), vbOnly);
    const noVb = brand.svgAtSize('<svg width="10" height="5"></svg>', 100);
    check('an SVG without a viewBox gets one, so it scales', /viewBox="0 0 10 5"/.test(noVb) && /width="100\.000"/.test(noVb), noVb);
    check('not an SVG: null', brand.svgAtSize('<html></html>', 100) === null);
    check('an SVG with no size: null', brand.svgAtSize('<svg><g/></svg>', 100) === null);
    check('a non-string: null', brand.svgAtSize(null, 100) === null);
  }

  // Broken kits, the way installs actually break.
  const kit = (name, build) => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), `awana-brand-${name}-`));
    build(d);
    return d;
  };
  const cp = (d, sub) => fs.cpSync(path.join(SHIPPED, sub), path.join(d, sub), { recursive: true });
  const KITS = {
    missing: path.join(os.tmpdir(), `awana-brand-nowhere-${process.pid}`),
    empty: kit('empty', () => {}),
    corruptFonts: kit('corrupt-fonts', (d) => {
      cp(d, 'logos');
      fs.mkdirSync(path.join(d, 'fonts'));
      const real = fs.readFileSync(path.join(SHIPPED, 'fonts', 'PaytoneOne-Regular.ttf'));
      fs.writeFileSync(path.join(d, 'fonts', 'PaytoneOne-Regular.ttf'), real.subarray(0, 300));     // truncated download
      fs.writeFileSync(path.join(d, 'fonts', 'LondrinaSolid-Regular.ttf'), Buffer.from('<html>captive portal</html>'));
      fs.writeFileSync(path.join(d, 'fonts', 'LondrinaSolid-Black.ttf'), Buffer.alloc(0));           // empty
      fs.copyFileSync(path.join(SHIPPED, 'fonts', 'Figtree-Variable.ttf'), path.join(d, 'fonts', 'Figtree-Variable.ttf'));
    }),
    // Damaged, not missing: the files are there, their character maps read,
    // and the canvas would register them. Paytone One is cut in the middle of
    // its glyph table (32000 of its 114648 bytes; the table runs from 10200 to
    // 70102, and the cmap at 3228 is still whole, so it looks loaded), Figtree
    // cut at 40%, Londrina Solid Black corrupted inside its glyph table at
    // full length. Londrina Solid is whole.
    damagedFonts: kit('damaged-fonts', (d) => {
      cp(d, 'logos');
      fs.mkdirSync(path.join(d, 'fonts'));
      const read = (f) => fs.readFileSync(path.join(SHIPPED, 'fonts', f));
      fs.writeFileSync(path.join(d, 'fonts', 'PaytoneOne-Regular.ttf'), read('PaytoneOne-Regular.ttf').subarray(0, 32000));
      const fig = read('Figtree-Variable.ttf');
      fs.writeFileSync(path.join(d, 'fonts', 'Figtree-Variable.ttf'), fig.subarray(0, Math.floor(fig.length * 0.4)));
      const black = Buffer.from(read('LondrinaSolid-Black.ttf'));
      for (let i = 0; i < black.readUInt16BE(4); i++) {
        const rec = 12 + i * 16;
        if (black.toString('latin1', rec, rec + 4) !== 'glyf') continue;
        const at = black.readUInt32BE(rec + 8);
        const len = black.readUInt32BE(rec + 12);
        for (let k = at + Math.floor(len / 4); k < at + Math.floor(len / 2); k += 7) black[k] ^= 0x55;
      }
      fs.writeFileSync(path.join(d, 'fonts', 'LondrinaSolid-Black.ttf'), black);
      fs.copyFileSync(path.join(SHIPPED, 'fonts', 'LondrinaSolid-Regular.ttf'), path.join(d, 'fonts', 'LondrinaSolid-Regular.ttf'));
    }),
    // What every missing font prints: the marks, and no fonts at all.
    marksOnly: kit('marks-only', (d) => cp(d, 'logos')),
    brokenMarks: kit('broken-marks', (d) => {
      cp(d, 'fonts');
      fs.mkdirSync(path.join(d, 'logos'));
      fs.writeFileSync(path.join(d, 'logos', 'sparks-black.svg'), 'this is not an svg');
      // Parses as an SVG with a size, but draws nothing: only the renderer can
      // find that out, and it must fall back AND report it.
      fs.writeFileSync(path.join(d, 'logos', 'trek-black.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>');
      fs.copyFileSync(path.join(SHIPPED, 'logos', 'journey-black.svg'), path.join(d, 'logos', 'journey-black.svg'));
    }),
  };

  // `look: 'classic'` is the old drawing (owner 2026-12-22 chose the Storybook name tag): these
  // checks pin what each kit piece does to THAT drawing byte for byte, and the new look, which
  // draws with the same kit and falls back to the old one when a piece is broken, only has to
  // print. A tag leaves two files; dropLabelFiles deletes both.
  const { dropLabelFiles } = require(path.join(REPO, 'print-server', 'server', 'images.js'));
  const render = async (model, look) => {
    const r = await server.generateLabel(look ? { ...model, look } : model);
    dropLabelFiles(r.pngPath);
    return r.buffer;
  };
  const isLabelPng = (buf) => Buffer.isBuffer(buf) && buf.length > 1000 && buf[0] === 0x89 && buf[1] === 0x50
    && buf.readUInt32BE(16) === 1200 && buf.readUInt32BE(20) === 600;
  const LABELS = [
    { firstName: 'Testkid', lastName: 'Sample', clubName: 'Sparks', handbookGroup: 'Flight 3:16', allergyTokens: ['NUTS'], isBirthday: true, birthdayAge: 7, noPhoto: true },
    { firstName: 'Testkid', lastName: 'Sample', clubName: 'Trek', isVisitor: true, extras: { inverted: true, milestoneLine: '⭐ 10th club night tonight!' } },
    { firstName: 'Pat', lastName: 'Sample', clubName: 'Journey', isLeader: true, greeting: 'Journey Leader', template: { showClubLine: false } },
    { firstName: 'Testkid', lastName: 'Sample', clubName: 'Sparks', stepUp: true, stepUpNextClub: 'T&T', testBanner: true },
    { customText: 'VOLUNTEER' },
  ];

  console.log('brand kit: every broken kit still prints every kind of label');
  for (const [name, dir] of Object.entries(KITS)) {
    let st;
    try { st = brand.loadBrandKit(dir); } catch (e) { st = null; check(`${name}: loading never throws`, false, e.message); }
    if (!st) continue;
    for (const look of [undefined, 'classic']) {
      const which = look ? ' (old look)' : '';
      for (const [i, model] of LABELS.entries()) {
        let buf = null;
        try { buf = await render(model, look); } catch (e) { check(`${name}: label ${i} renders${which}`, false, e.message); continue; }
        check(`${name}: label ${i} is a real 1200x600 PNG${which}`, isLabelPng(buf));
      }
    }
    if (name === 'missing' || name === 'empty') {
      check(`${name}: every font reported failed, as "file missing"`,
        st.fonts.failed.length === 7 && Object.values(st.fonts.reasons).every((r) => r === 'file missing'), JSON.stringify(st.fonts));
      check(`${name}: every mark reported failed`, st.marks.failed.length === 6, JSON.stringify(st.marks));
    }
    if (name === 'corruptFonts') {
      check('corrupt fonts: the three bad files fail, each with a reason',
        ['Paytone One', 'Londrina Solid', 'Londrina Solid Black'].every((f) => st.fonts.failed.includes(f) && st.fonts.reasons[f]),
        JSON.stringify(st.fonts));
      check('corrupt fonts: the good one still loads', st.fonts.loaded.includes('Figtree'), JSON.stringify(st.fonts));
      check('corrupt fonts: a font that failed is never asked for', !brand.fontCovers('Paytone One', 'Testkid'));
      check('corrupt fonts: the marks are unaffected', st.marks.loaded.length === 6, JSON.stringify(st.marks));
    }
    if (name === 'damagedFonts') {
      const damaged = ['Paytone One', 'Figtree', 'Londrina Solid Black'];
      check('damaged fonts: each damaged file is reported failed, as a damaged font file',
        damaged.every((f) => st.fonts.failed.includes(f) && st.fonts.reasons[f] === 'damaged font file'), JSON.stringify(st.fonts));
      check('damaged fonts: the whole one still loads', st.fonts.loaded.includes('Londrina Solid'), JSON.stringify(st.fonts));
      check('damaged fonts: the renderer is never told a damaged face can draw a name',
        !brand.fontReady('Paytone One') && !brand.fontCovers('Paytone One', 'Testkid') && !brand.fontCovers('Figtree', 'Sample'));
      const w = brand.warnings().find((x) => x.type === 'brandFonts');
      check('damaged fonts: /health gets the fonts warning, naming them',
        !!w && damaged.every((f) => w.message.includes(`${f} (damaged font file)`)), JSON.stringify(brand.warnings()));
    }
    if (name === 'brokenMarks') {
      check('broken marks: a non-SVG fails at load', st.marks.failed.includes('spark') && /not an SVG/.test(st.marks.reasons.spark), JSON.stringify(st.marks));
      check('broken marks: a missing one fails at load', st.marks.failed.includes('puggle') && st.marks.reasons.puggle === 'file missing');
      check('broken marks: the good one loads', st.marks.loaded.includes('journey'));
      check('broken marks: the empty drawing loads (only drawing it can tell)', st.marks.loaded.includes('trek'));
      const after = brand.status();
      check('broken marks: drawing the empty mark fell back AND reported it',
        after.marks.failed.includes('trek') && /no printable ink/.test(after.marks.reasons.trek), JSON.stringify(after.marks));
    }
  }

  // A damaged font prints exactly what a missing one does: the old Windows
  // face, with real ink, never a blank name. Byte-identical to the same label
  // on a kit with no fonts at all (these labels draw nothing in Londrina
  // Solid, the one font the damaged kit still has: a drawn mark suppresses the
  // club line), so this holds on any machine's fonts.
  {
    const same = [
      ['a Sparks child', { firstName: 'Testkid', lastName: 'Sample', clubName: 'Sparks', handbookGroup: 'Flight 3:16' }],
      ['a demo label (the TEST band)', { firstName: 'Testkid', lastName: 'Sample', clubName: 'Sparks', testBanner: true }],
      ['a custom label', { customText: 'VOLUNTEER' }],
    ];
    for (const [what, model] of same) {
      brand.loadBrandKit(KITS.damagedFonts);
      const damaged = await render(model, 'classic');
      brand.loadBrandKit(KITS.marksOnly);
      const missing = await render(model, 'classic');
      check(`damaged fonts: ${what} prints exactly as with the fonts missing`,
        Buffer.isBuffer(damaged) && Buffer.compare(damaged, missing) === 0);
    }
    brand.loadBrandKit(SHIPPED);
  }

  // The monogram really is what a label without its mark gets: the Sparks
  // label on the broken kit must differ from the same label on the shipped one.
  {
    const model = { firstName: 'Testkid', lastName: 'Sample', clubName: 'Sparks' };
    brand.loadBrandKit(KITS.brokenMarks);
    const fallback = await render(model, 'classic');
    brand.loadBrandKit(SHIPPED);
    const withMark = await render(model, 'classic');
    check('a label whose mark failed is not the label with its mark', Buffer.compare(fallback, withMark) !== 0);
    check('back on the shipped kit, everything loads again',
      brand.status().fonts.failed.length === 0 && brand.status().marks.failed.length === 0, JSON.stringify(brand.status()));
  }

  // ── 4. /health says so ─────────────────────────────────────────────────────
  console.log('brand kit: /health reports it, as data and as {type, message} warnings');
  const listener = server.startListening();
  await new Promise((resolve) => { if (listener.listening) resolve(); else listener.once('listening', resolve); });
  const health = async () => {
    const res = await fetch(`${BASE}/health`);
    return { status: res.status, body: await res.json().catch(() => null) };
  };
  try {
    const ok = await health();
    check('/health answers', ok.status === 200 && ok.body && ok.body.status === 'ok', JSON.stringify(ok.body).slice(0, 200));
    const b = ok.body || {};
    check('fonts: {loaded, failed} on a whole kit',
      b.fonts && Array.isArray(b.fonts.loaded) && b.fonts.loaded.length === 7 && Array.isArray(b.fonts.failed) && b.fonts.failed.length === 0,
      JSON.stringify(b.fonts));
    check('clubMarks: all six loaded', b.clubMarks && b.clubMarks.loaded.length === 6 && b.clubMarks.failed.length === 0,
      JSON.stringify(b.clubMarks));
    check('no brand warning on a whole kit',
      !(b.warnings || []).some((w) => w && /^brand/.test(w.type)), JSON.stringify(b.warnings));

    brand.loadBrandKit(KITS.empty);
    const bad = await health();
    const bb = bad.body || {};
    check('fonts.failed names every font when the kit is gone',
      bb.fonts && bb.fonts.failed.length === 7 && bb.fonts.loaded.length === 0, JSON.stringify(bb.fonts));
    const brandWarnings = (bb.warnings || []).filter((w) => w && /^brand/.test(w.type));
    check('two brand warnings: fonts and marks',
      brandWarnings.map((w) => w.type).sort().join(',') === 'brandFonts,brandMarks', JSON.stringify(brandWarnings));
    check('every brand warning is a {type, message} object with real text',
      brandWarnings.every((w) => typeof w.type === 'string' && typeof w.message === 'string' && w.message.length > 40),
      JSON.stringify(brandWarnings));
    check('the font warning says labels still print', brandWarnings.some((w) => w.type === 'brandFonts' && /still print/.test(w.message)));
    const text = JSON.stringify({ f: bb.fonts, m: bb.clubMarks, w: brandWarnings });
    check('no file path reaches /health (it is CORS-readable; the kit sits under the Windows profile)',
      !text.includes(KITS.empty) && !text.includes(os.tmpdir()) && !text.includes(SHIPPED) && !/[\\/][a-z0-9_-]+[\\/]/i.test(text), text);

    brand.loadBrandKit(KITS.damagedFonts);
    const dmg = (await health()).body || {};
    check('/health reports damaged fonts as failed, with the reason',
      dmg.fonts && dmg.fonts.failed.includes('Paytone One') && dmg.fonts.reasons && dmg.fonts.reasons['Paytone One'] === 'damaged font file'
      && dmg.fonts.loaded.includes('Londrina Solid'), JSON.stringify(dmg.fonts));
    check('...and warns about them as a {type, message} object',
      (dmg.warnings || []).some((w) => w && w.type === 'brandFonts' && typeof w.message === 'string' && /Paytone One \(damaged font file\)/.test(w.message)),
      JSON.stringify(dmg.warnings));
    brand.loadBrandKit(KITS.empty);

    const prev = await fetch(`${BASE}/preview?firstName=Smoke&lastName=Test&clubName=Sparks`);
    const png = Buffer.from(await prev.arrayBuffer());
    check('/preview still renders with the kit gone', prev.status === 200 && isLabelPng(png), `status ${prev.status}`);
  } finally {
    brand.loadBrandKit(SHIPPED);
    listener.close();
  }

  for (const d of [KITS.empty, KITS.corruptFonts, KITS.damagedFonts, KITS.marksOnly, KITS.brokenMarks, dataDir, binDir]) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

main().then(() => {
  console.log('');
  console.log(`${passed} passed, ${failed} failed`);
  __suiteFinished = true;
  process.exit(failed > 0 ? 1 : 0);
}).catch((err) => {
  console.error('\nharness error:', err);
  process.exit(1);
});
