// Makes the free versions beside the King James text (owner 2026-11-29: "allow for the most
// common versions in a drop down. Default should be kjv"): the Berean Standard Bible, the
// World English Bible and the American Standard Version, each in the same shape as kjv/
// (one file per book, `{"book","chapters":[[verse,...],...]}`, and an index.json of chapter
// verse counts). Each version keeps ITS OWN numbering (the WEB puts Romans' closing praise
// at 14:24-26), so each folder has its own index. A verse a version leaves out of its text
// (the BSB's 16, kept in its footnotes; the WEB's Romans 16:25) is an empty string: pages
// skip it.
//
// Run by hand from the repo root with the downloaded sources (README.md "Sources"):
//   node site/cast/bible/make-versions.mjs <bsb.txt> <ASV.json> <engwebp_vpl.txt>
// then: node site/cast/bible/verify.mjs
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const KJV = JSON.parse(readFileSync(path.join(HERE, 'kjv', 'index.json'), 'utf8'));
const NAMES = KJV.map((b) => b.name);

/** @param {Map<string, string>} verses "bookIndex:chapter:verse" -> text */
function write(dir, verses) {
  const out = path.join(HERE, dir);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const index = [];
  KJV.forEach((b, bi) => {
    const chapters = [];
    for (const [key, text] of verses) {
      const [kb, c, v] = key.split(':').map(Number);
      if (kb !== bi) continue;
      chapters[c - 1] = chapters[c - 1] || [];
      chapters[c - 1][v - 1] = text;
    }
    for (let c = 0; c < chapters.length; c++) {
      chapters[c] = chapters[c] || [];
      for (let v = 0; v < chapters[c].length; v++) if (typeof chapters[c][v] !== 'string') chapters[c][v] = '';
    }
    writeFileSync(path.join(out, b.file), `${JSON.stringify({ book: b.name, chapters })}\n`);
    index.push({ n: b.n, slug: b.slug, file: b.file, name: b.name, chapters: chapters.map((c) => c.length) });
  });
  writeFileSync(path.join(out, 'index.json'), `${JSON.stringify(index)}\n`);
  console.log(dir, verses.size, 'verses');
}

const clean = (s) => String(s).replace(/\s+/g, ' ').trim();

// The BSB: "Genesis 1:1<TAB>text", after a few heading lines.
function bsb(file) {
  const alias = { Psalm: 'Psalms', 'Song of Songs': 'Song of Solomon' };
  const m = new Map();
  for (const line of readFileSync(file, 'utf8').replace(/^﻿/, '').split('\n')) {
    const x = /^(.+?) (\d+):(\d+)\t(.*)$/.exec(line.replace(/\r$/, ''));
    if (!x) continue;
    const bi = NAMES.indexOf(alias[x[1]] || x[1]);
    if (bi < 0) throw new Error(`BSB: unknown book ${x[1]}`);
    m.set(`${bi}:${x[2]}:${x[3]}`, clean(x[4]));
  }
  return m;
}

// The ASV (scrollmapper's JSON): books in order. Its square brackets ("[Selah", "[Higgaion.
// Selah", the brackets around John 7:53-8:11) are taken out: pages use brackets for verse numbers.
function asv(file) {
  const m = new Map();
  JSON.parse(readFileSync(file, 'utf8')).books.forEach((b, bi) => {
    for (const c of b.chapters) for (const v of c.verses) m.set(`${bi}:${c.chapter}:${v.verse}`, clean(String(v.text).replace(/[[\]]/g, '')));
  });
  return m;
}

// The WEB, Protestant edition (ebible.org's VPL): "GEN 1:1 text", books in order.
function web(file) {
  const codes = [];
  const m = new Map();
  for (const line of readFileSync(file, 'utf8').replace(/^﻿/, '').split('\n')) {
    const x = /^(\S+) (\d+):(\d+) ?(.*)$/.exec(line.replace(/\r$/, ''));
    if (!x) continue;
    if (!codes.includes(x[1])) codes.push(x[1]);
    m.set(`${codes.indexOf(x[1])}:${x[2]}:${x[3]}`, clean(x[4]));
  }
  if (codes.length !== 66) throw new Error(`WEB: ${codes.length} books`);
  return m;
}

const [bsbFile, asvFile, webFile] = process.argv.slice(2);
if (!bsbFile || !asvFile || !webFile) { console.error('usage: make-versions.mjs <bsb.txt> <ASV.json> <engwebp_vpl.txt>'); process.exit(2); }
write('bsb', bsb(bsbFile));
write('asv', asv(asvFile));
write('web', web(webFile));
