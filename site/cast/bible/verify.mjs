// Checks the committed King James text. Run it from the repo root:
//   node site/cast/bible/verify.mjs
// It exits with a failure if anything is off. It prints the counts and sizes.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const problems = [];
const fail = (msg) => problems.push(msg);

// Every version (2026-11-29): KJV, plus the free BSB, WEB and ASV (make-versions.mjs).
// Each keeps its own numbering; `entries` = every verse slot, `empty` = the slots a version
// leaves out of its text (the BSB's and the ASV's 16, the WEB's 5).
const VERSIONS = {
  kjv: { entries: 31102, empty: 0 },
  bsb: { entries: 31102, empty: 16 },
  web: { entries: 31103, empty: 5 },
  asv: { entries: 31102, empty: 16 },
};

function check(ver, want) {
  const DIR = path.join(HERE, ver);
  const index = JSON.parse(readFileSync(path.join(DIR, 'index.json'), 'utf8'));
  if (index.length !== 66) fail(`${ver}: index has ${index.length} books, expected 66`);
  let chapters = 0, verses = 0, empty = 0, bytes = 0;
  const books = {};
  for (const entry of index) {
    const file = path.join(DIR, entry.file);
    const raw = readFileSync(file, 'utf8');
    bytes += statSync(file).size;
    if (raw.includes('\r')) fail(`${ver}/${entry.file} has a CR`);
    if (!raw.endsWith('\n') || raw.indexOf('\n') !== raw.length - 1) fail(`${ver}/${entry.file} should be one line ending in LF`);
    const data = JSON.parse(raw);
    books[entry.name] = data.chapters;
    if (data.book !== entry.name) fail(`${ver}/${entry.file} book name ${data.book} != ${entry.name}`);
    if (entry.file !== `${String(entry.n).padStart(2, '0')}-${entry.slug}.json`) fail(`${ver}/${entry.file} is not named for entry ${entry.n}`);
    if (JSON.stringify(entry.chapters) !== JSON.stringify(data.chapters.map((c) => c.length))) fail(`${ver}/${entry.file} chapter counts differ from the index`);
    chapters += data.chapters.length;
    data.chapters.forEach((ch, ci) => {
      verses += ch.length;
      ch.forEach((v, vi) => {
        const where = `${ver} ${entry.name} ${ci + 1}:${vi + 1}`;
        if (typeof v !== 'string') fail(`${where} is not text`);
        else if (v.length === 0) empty += 1;
        else {
          if (v !== v.trim()) fail(`${where} has outer spaces`);
          if (/[<>{}[\]]/.test(v)) fail(`${where} has markup`);
          // The KJV has no figures (old pages read bare numbers as verse numbers); the modern
          // versions write numerals ("130 years"), so only a Strong's tag counts there.
          if (ver === 'kjv' ? /\d{3,}|[GH]\d+/.test(v) : /\b[GH]\d{2,}\b/.test(v)) fail(`${where} looks like a Strong's number`);
        }
      });
    });
  }
  const files = readdirSync(DIR);
  if (files.length !== 67) fail(`${ver} folder has ${files.length} files, expected 67`);
  if (chapters !== 1189) fail(`${ver}: ${chapters} chapters, expected 1189`);
  if (verses !== want.entries) fail(`${ver}: ${verses} verse slots, expected ${want.entries}`);
  if (empty !== want.empty) fail(`${ver}: ${empty} empty verses, expected ${want.empty}`);
  if (!/God so loved the world/.test(books.John[2][15])) fail(`${ver}: John 3:16 is wrong`);
  if (!/^Jesus wept\.?$/.test(books.John[10][34])) fail(`${ver}: John 11:35 is wrong: ${books.John[10][34]}`);
  console.log(`${ver}: books ${index.length}, chapters ${chapters}, verse slots ${verses}, empty ${empty}, ${bytes} bytes`);
  return books;
}

const books = check('kjv', VERSIONS.kjv);
for (const ver of ['bsb', 'web', 'asv']) check(ver, VERSIONS[ver]);

const same = (got, want, what) => { if (got !== want) fail(`${what}: got ${JSON.stringify(got)}`); };
same(books.Genesis[0][0], 'In the beginning God created the heaven and the earth.', 'Genesis 1:1');
same(books.John[2][15], 'For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.', 'John 3:16');
same(books.Psalms[116].length, 2, 'Psalm 117 verse count');
same(books.Psalms[118].length, 176, 'Psalm 119 verse count');
same(books.John[10][34], 'Jesus wept.', 'John 11:35');
const rev = books.Revelation;
const last = rev[rev.length - 1];
if (!last[last.length - 1].startsWith('The grace of our Lord Jesus Christ')) fail('Revelation 22:21 is wrong');
same(rev.length, 22, 'Revelation chapter count');
same(last.length, 21, 'Revelation 22 verse count');
same(books['3 John'][0].length, 14, '3 John verse count');


if (problems.length) {
  console.error(problems.slice(0, 40).join('\n'));
  console.error(`${problems.length} problem(s)`);
  process.exit(1);
}
console.log('spot checks and shape checks: ok');
