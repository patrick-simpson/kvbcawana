// Scripture by reference: turns what a person types ("John 3:16", "Ps 23",
// "1 cor 13:4-7") into a book, a chapter and a run of verses, and cuts verse
// text into pages that fit the TV.
//
// Pure module. No imports, so a plain static page can load it. It knows nothing
// about the network: the caller hands in the parsed kjv/index.json.

// The most verses sent in one go.
export const MAX_VERSES = 40;

// Each row: [name, extra names]. Names are split on "|". Matching ignores case,
// dots and spaces, so "1 Cor.", "1cor" and "I Cor" all find the same key.
// The 66 books in Protestant order.
const ROWS = [
  ['Genesis', 'gen|ge|gn'],
  ['Exodus', 'ex|exod|exo'],
  ['Leviticus', 'lev|le|lv'],
  ['Numbers', 'num|nu|nm|nb'],
  ['Deuteronomy', 'deut|dt|de'],
  ['Joshua', 'josh|jos'],
  ['Judges', 'judg|jdg|jg'],
  ['Ruth', 'ru|rth'],
  ['1 Samuel', 'samuel|sam|sm'],
  ['2 Samuel', 'samuel|sam|sm'],
  ['1 Kings', 'kings|king|kgs|ki|kin'],
  ['2 Kings', 'kings|king|kgs|ki|kin'],
  ['1 Chronicles', 'chronicles|chron|chr|ch'],
  ['2 Chronicles', 'chronicles|chron|chr|ch'],
  ['Ezra', 'ezr'],
  ['Nehemiah', 'neh|ne'],
  ['Esther', 'est|esth'],
  ['Job', 'jb'],
  ['Psalms', 'psalm|ps|psa|pss|psm|pslm'],
  ['Proverbs', 'proverb|prov|prv|pr'],
  ['Ecclesiastes', 'eccl|eccles|ecc|qoheleth'],
  ['Song of Solomon', 'song of songs|song|songs|song of sol|canticles|cant|sos'],
  ['Isaiah', 'isa|is'],
  ['Jeremiah', 'jer'],
  ['Lamentations', 'lam'],
  ['Ezekiel', 'ezek|eze|ezk'],
  ['Daniel', 'dan|dn'],
  ['Hosea', 'hos'],
  ['Joel', 'jl'],
  ['Amos', 'am'],
  ['Obadiah', 'obad|ob'],
  ['Jonah', 'jon'],
  ['Micah', 'mic'],
  ['Nahum', 'nah'],
  ['Habakkuk', 'hab'],
  ['Zephaniah', 'zeph|zep'],
  ['Haggai', 'hag'],
  ['Zechariah', 'zech|zec'],
  ['Malachi', 'mal'],
  ['Matthew', 'matt|mat|mt'],
  ['Mark', 'mk|mr'],
  ['Luke', 'lk|luk'],
  ['John', 'jn|jhn|joh'],
  ['Acts', 'act|ac'],
  ['Romans', 'rom|ro|rm'],
  ['1 Corinthians', 'corinthians|cor|co'],
  ['2 Corinthians', 'corinthians|cor|co'],
  ['Galatians', 'gal|ga'],
  ['Ephesians', 'eph|ephes'],
  ['Philippians', 'phil|php'],
  ['Colossians', 'col'],
  ['1 Thessalonians', 'thessalonians|thess|thes|th'],
  ['2 Thessalonians', 'thessalonians|thess|thes|th'],
  ['1 Timothy', 'timothy|tim|ti'],
  ['2 Timothy', 'timothy|tim|ti'],
  ['Titus', 'tit'],
  ['Philemon', 'philem|phm'],
  ['Hebrews', 'heb'],
  ['James', 'jas|jam|jm'],
  ['1 Peter', 'peter|pet|pe|pt'],
  ['2 Peter', 'peter|pet|pe|pt'],
  ['1 John', 'john|jn|jhn|joh'],
  ['2 John', 'john|jn|jhn|joh'],
  ['3 John', 'john|jn|jhn|joh'],
  ['Jude', 'jd'],
  ['Revelation', 'revelations|rev|rv|revelation of john'],
];

const slugOf = (name) => name.toLowerCase().replace(/ /g, '-');
const squash = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

// How a person may write the number in front of a book.
const PREFIXES = {
  1: ['1', 'i', '1st', 'first'],
  2: ['2', 'ii', '2nd', 'second'],
  3: ['3', 'iii', '3rd', 'third'],
};

// key (squashed name) -> index into BOOKS
const KEYS = new Map();

function addKey(key, i, name) {
  if (KEYS.has(key) && KEYS.get(key) !== i) {
    throw new Error(`reference.js: "${key}" names two books (${name})`);
  }
  KEYS.set(key, i);
}

export const BOOKS = ROWS.map(([name, extra], i) => {
  const book = { n: i + 1, name, slug: slugOf(name), names: [name] };
  const words = extra.split('|');
  if (!/^[123] /.test(name)) {
    // A plain book: its own name and the short forms.
    for (const w of [name.toLowerCase(), ...words]) addKey(squash(w), i, name);
    book.names.push(...words);
  } else {
    // A numbered book: the extras are the word after the number ("samuel", "sam").
    // Any of 1, I, 1st or First may come in front.
    for (const p of PREFIXES[Number(name[0])]) {
      for (const w of [name.slice(2).toLowerCase(), ...words]) {
        addKey(squash(p + w), i, name);
        book.names.push(`${p} ${w}`);
      }
    }
  }
  return book;
});

// The file name a book's text lives in, such as "43-john.json".
export function fileFor(book) {
  return `${String(book.n).padStart(2, '0')}-${book.slug}.json`;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// Psalms is "Psalm" once you name a chapter of it.
const refName = (book) => (book.name === 'Psalms' ? 'Psalm' : book.name);

const bad = (reason, hint) => ({ ok: false, reason, hint });

// The longest label a passage may have (the shared rules' CAST_SCRIPTURE_REF_MAX).
export const LABEL_MAX = 60;

const BOOK_START = /^(?:[123]\s*)?[a-z]/;

/** The book a part names, or null. @param {string} part lowercased, tidy */
function bookOf(part, index) {
  const m = part.match(/^((?:[123]\s*)?[a-z][a-z.\s]*?)\s*(\d[\s\S]*)?$/);
  const i = m ? KEYS.get(squash(m[1])) : undefined;
  if (i === undefined) return null;
  const entry = index.find((b) => b.n === BOOKS[i].n);
  if (!entry) return null;
  return { book: { n: entry.n, name: entry.name, slug: entry.slug, file: entry.file }, counts: entry.chapters, rest: (m[2] || '').trim() };
}

// Reads what a person typed (owner 2026-11-29: separate verses and across chapters too):
// "John 3:16", "Ps 23", "1 cor 13:4-7", "John 3:16, 18", "Romans 3:23; 6:23",
// "John 3:16-4:2", "John 3:16; Romans 6:23". `index` is the parsed index.json of the
// version (each keeps its own numbering). The answer: `segments` (one book, one chapter,
// a run of verses each, in order), the `label`, and, for the callers that read one
// passage, the first segment's `book`, `chapter`, `from`, `to`.
export function parseReference(text, index) {
  let s = String(text == null ? '' : text).toLowerCase().trim();
  if (!s) return bad('empty', 'Type a verse, like John 3:16.');
  // One kind of dash, and plain words out of the way.
  s = s.replace(/[‐-―−]/g, '-');
  s = s.replace(/\bchapter\b|\bchap\b/g, ' ');
  s = s.replace(/\bverses\b|\bverse\b|\bvv?\b\.?|\bvv?(?=\d)/g, ':');
  s = s.replace(/\band\b|&/g, ',');

  // Parts, split on ; and , keeping which one came before each.
  const parts = [];
  let sep = '';
  for (const piece of s.split(/([;,])/)) {
    if (piece === ';' || piece === ',') { sep = piece; continue; }
    parts.push({ sep, text: piece.trim() });
    sep = '';
  }

  const segments = [];
  const labels = [];
  let ctx = null; // { book, counts, chapter, mode: 'verse' | 'chapter' }
  for (const part of parts) {
    if (!part.text) return bad('verse', 'Something is missing between the commas. Try John 3:16, 18.');
    let rest = part.text;
    let newBook = false;
    if (BOOK_START.test(rest) && !/^\d+\s*[:.\-]/.test(rest) && !/^\d+$/.test(rest)) {
      const b = bookOf(rest, index);
      if (!b) return bad('book', "I don't know that book. Try a name like John, 1 Cor or Ps.");
      ctx = { book: b.book, counts: b.counts, chapter: 0, mode: 'chapter' };
      rest = b.rest;
      newBook = true;
    } else if (!ctx) {
      return bad('book', "I don't know that book. Try a name like John, 1 Cor or Ps.");
    }
    const r = readPart(rest, ctx, part.sep, newBook);
    if (!r.ok) return r;
    const sepOut = labels.length ? (part.sep === ',' && !newBook ? ', ' : '; ') : '';
    labels.push(sepOut + (newBook ? `${refName(ctx.book)}${r.label ? ' ' : ''}` : '') + r.label);
    segments.push(...r.segments);
  }

  const count = segments.reduce((n, g) => n + g.to - g.from + 1, 0);
  if (count > MAX_VERSES) {
    const one = segments.length === 1 || segments.every((g) => g.book.n === segments[0].book.n && g.chapter === segments[0].chapter);
    const g = segments[0];
    const nm = refName(g.book);
    if (one && g.from === 1 && g.to === index.find((b) => b.n === g.book.n).chapters[g.chapter - 1] && parts.length === 1 && !/:/.test(parts[0].text.replace(/^.*?\d/, ''))) {
      return bad('too-long', `Send part of it, like ${nm} ${g.chapter}:1-16.`);
    }
    return bad('too-long', `Send ${MAX_VERSES} verses or fewer at a time, like ${nm} ${g.chapter}:${g.from}-${Math.min(g.from + MAX_VERSES - 1, g.to)}.`);
  }
  const label = labels.join('');
  if (label.length > LABEL_MAX) return bad('too-long', 'That is a lot of pieces at once. Send fewer, like John 3:16, 18.');
  const first = segments[0];
  return { ok: true, book: first.book, chapter: first.chapter, from: first.from, to: first.to, label, segments, count };
}

/**
 * One part after its book: "3:16", "3:16-18", "3", "3-4", "3:16-4:2", or after a comma a
 * bare "18" / "18-20" (verses of the chapter before). One-chapter books read lone numbers
 * as verses. The segments (per chapter) and the part's label.
 */
function readPart(raw, ctx, sep, newBook) {
  const { book, counts } = ctx;
  const nameOut = refName(book);
  const oneChapter = counts.length === 1;
  // Tidy: "3 : 16 - 18", "3.16" and "3 16" all become "3:16-18".
  let rest = raw.replace(/\s*-\s*/g, '-').replace(/\s*[:.]\s*/g, ':').replace(/\s+/g, ':');
  rest = rest.replace(/:+/g, ':').replace(/^:|:$/g, '#');
  const verseHint = `I could not read the verses. Try ${nameOut} ${oneChapter ? '' : '3:'}16 or ${nameOut} ${oneChapter ? '' : '3:'}16-18.`;
  const has = (c) => c >= 1 && c <= counts.length;
  const chapterBad = () => bad('chapter', `${book.name} has ${plural(counts.length, 'chapter')}.`);
  const verseBad = (c) => bad('verse', `${oneChapter ? book.name : `${nameOut} ${c}`} has ${plural(counts[c - 1], 'verse')}.`);
  const run = (c, a, b) => {
    if (!has(c)) return chapterBad();
    if (a < 1 || a > counts[c - 1]) return verseBad(c);
    if (b < a) return bad('range', 'The second verse should come after the first.');
    if (b > counts[c - 1]) return verseBad(c);
    return { ok: true, segments: [{ book, chapter: c, from: a, to: b }] };
  };
  const done = (r, label, mode, chapter) => {
    if (!r.ok) return r;
    ctx.mode = mode;
    ctx.chapter = chapter;
    return { ok: true, segments: r.segments, label };
  };
  // A bare number (or range) after a comma, in a chapter we are already reading verses of.
  const verseContext = !newBook && sep === ',' && ctx.mode === 'verse';

  if (rest === '') {
    if (!newBook) return bad('verse', verseHint);
    if (oneChapter) return done(run(1, 1, counts[0]), '', 'chapter', 1);
    return bad('chapter', `Which chapter of ${book.name}? Try ${nameOut} 1.`);
  }
  if (/^\d+$/.test(rest)) {
    const n = Number(rest);
    if (verseContext) return done(run(ctx.chapter, n, n), `${n}`, 'verse', ctx.chapter);
    if (oneChapter) return done(run(1, n, n), newBook ? `1:${n}` : `${n}`, 'verse', 1);
    if (!has(n)) return chapterBad();
    return done(run(n, 1, counts[n - 1]), `${n}`, 'chapter', n);
  }
  if (/^\d+-\d+$/.test(rest)) {
    const [a, b] = rest.split('-').map(Number);
    if (verseContext) return done(run(ctx.chapter, a, b), `${a}-${b}`, 'verse', ctx.chapter);
    if (oneChapter) return done(run(1, a, b), newBook ? `1:${a}-${b}` : `${a}-${b}`, 'verse', 1);
    // Whole chapters, a to b.
    if (!has(a) || !has(b)) return chapterBad();
    if (b < a) return bad('range', 'The second chapter should come after the first.');
    const segs = [];
    for (let c = a; c <= b; c++) segs.push({ book, chapter: c, from: 1, to: counts[c - 1] });
    return done({ ok: true, segments: segs }, `${a}-${b}`, 'chapter', b);
  }
  if (/^\d+:\d+(-\d+)?$/.test(rest)) {
    const p = rest.split(/[:-]/).map(Number);
    const to = p.length > 2 ? p[2] : p[1];
    return done(run(p[0], p[1], to), `${p[0]}:${p[1]}${to > p[1] ? `-${to}` : ''}`, 'verse', p[0]);
  }
  if (/^\d+:\d+-\d+:\d+$/.test(rest)) {
    // Across chapters: John 3:16-4:2.
    const [c1, v1, c2, v2] = rest.split(/[:-]/).map(Number);
    if (!has(c1) || !has(c2)) return chapterBad();
    if (c2 < c1 || (c2 === c1 && v2 < v1)) return bad('range', 'The second verse should come after the first.');
    if (v1 < 1 || v1 > counts[c1 - 1]) return verseBad(c1);
    if (v2 < 1 || v2 > counts[c2 - 1]) return verseBad(c2);
    const segs = [];
    for (let c = c1; c <= c2; c++) segs.push({ book, chapter: c, from: c === c1 ? v1 : 1, to: c === c2 ? v2 : counts[c - 1] });
    return done({ ok: true, segments: segs }, `${c1}:${v1}-${c2}:${v2}`, 'verse', c2);
  }
  return bad('verse', verseHint);
}

/**
 * The passage's verses as pages for the TV (owner 2026-11-29: "Fit more per screen").
 * `parts`: the segments in order, each `{ book, chapter, from, verses, chapterEnd? }` (the
 * verse texts; `chapterEnd` = the segment runs to its chapter's last verse).
 * Each verse starts with its number in brackets: "[16]"; the first verse of a new chapter
 * "[4:1]", of another book "[Romans 6:23]". A verse a version leaves out (empty) is
 * skipped. A verse is only split when it is longer than a page by itself.
 * @param {{ book: { name: string }, chapter: number, from: number, verses: string[] }[]} parts
 * @param {{ max?: number }} [opts]
 */
export function passagePages(parts, opts) {
  const max = Math.max(40, (opts && opts.max) || 650);
  const pages = [];
  let cur = '';
  let prev = null;
  for (const part of parts || []) {
    (part.verses || []).forEach((v, i) => {
      const t = String(v == null ? '' : v).trim();
      if (!t) return;
      const n = part.from + i;
      let mark = String(n);
      if (prev && prev.book !== part.book.name) mark = `${refName(part.book)} ${part.chapter}:${n}`;
      else if (prev && prev.chapter !== part.chapter) mark = `${part.chapter}:${n}`;
      // Verses left out between two shown ones get an ellipsis (Crossway's terms: "You may
      // also omit portions ... if you include an ellipsis"; for every version alike). Running
      // on into the next chapter (3:36 then 4:1) leaves nothing out.
      const follows = prev && prev.book === part.book.name && (
        (prev.chapter === part.chapter && n === prev.n + 1) || (part.chapter === prev.chapter + 1 && n === 1 && prev.last));
      const gap = prev && !follows ? '… ' : '';
      prev = { book: part.book.name, chapter: part.chapter, n, last: Boolean(part.chapterEnd && i === part.verses.length - 1) };
      let text = `${gap}[${mark}] ${t}`;
      if (cur && cur.length + 1 + text.length <= max) { cur += ` ${text}`; return; }
      if (cur) pages.push(cur);
      cur = '';
      while (text.length > max) {
        let cut = text.lastIndexOf(' ', max);
        if (cut <= 0) cut = max;
        pages.push(text.slice(0, cut));
        text = text.slice(cut).trimStart();
      }
      cur = text;
    });
  }
  if (cur) pages.push(cur);
  return pages;
}

/**
 * Crossway's limit for the ESV (api.esv.org: no more than one half of any book at a time):
 * the first book a passage takes more than half of, with the most it may take, or null.
 * `index` gives each book's verses (the KJV's numbering stands in for the ESV's).
 * @param {{ book: { n: number, name: string }, from: number, to: number }[]} segments
 */
export function overHalfABook(segments, index) {
  const per = new Map();
  for (const g of segments || []) per.set(g.book.n, (per.get(g.book.n) || 0) + g.to - g.from + 1);
  for (const [n, count] of per) {
    const entry = index.find((b) => b.n === n);
    if (!entry) continue;
    const total = entry.chapters.reduce((a, b) => a + b, 0);
    const most = Math.floor(total / 2);
    if (count > most) return { book: entry.name, most };
  }
  return null;
}

/**
 * What to suggest while someone types (owner 2026-11-29, "Books, then chapter and verse"):
 * - still typing a book: up to 8 book names that begin with it ("jo" -> John, Job, Joel,
 *   Jonah, Joshua, 1 John...), each with what picking it puts in the box ("John ");
 * - a book and a chapter: a hint of that chapter's verses ("John 3 has 36 verses").
 * @returns {{ books: { name: string, fill: string }[], hint: string }}
 */
export function suggest(text, index) {
  const raw = String(text == null ? '' : text);
  const s = raw.toLowerCase().replace(/^\s+/, '');
  const empty = { books: [], hint: '' };
  if (!s) return empty;
  // Only the last piece matters ("John 3:16; Rom" suggests for "Rom").
  const lastSep = Math.max(raw.lastIndexOf(';'), raw.lastIndexOf(','));
  const head = lastSep >= 0 ? raw.slice(0, lastSep + 1) + ' ' : '';
  const piece = (lastSep >= 0 ? s.slice(lastSep + 1) : s).trim();
  if (!piece) return empty;
  const m = piece.match(/^((?:[123]\s*)?[a-z][a-z.\s]*?)\s*(\d[\d\s:.\-]*)?$/);
  if (!m) return empty;
  const key = squash(m[1]);
  if (!m[2]) {
    const seen = new Set();
    const books = [];
    for (const b of BOOKS) {
      const entry = index.find((e) => e.n === b.n);
      if (!entry) continue;
      // "jo" finds 1, 2 and 3 John too: a numbered book also by the name after its number.
      const hit = b.names.some((nm) => squash(nm).startsWith(key)) || (/^[a-z]/.test(key) && /^[123] /.test(b.name) && squash(b.name.slice(2)).startsWith(key));
      if (!hit || seen.has(b.n)) continue;
      seen.add(b.n);
      books.push({ name: entry.name, fill: `${head.trimStart()}${entry.name} `.replace(/\s+/g, ' ').replace(/^ /, '') });
    }
    // An exact name first ("john" -> John before 1 John).
    books.sort((a, b) => Number(squash(b.name) === key) - Number(squash(a.name) === key) || Number(squash(b.name).startsWith(key)) - Number(squash(a.name).startsWith(key)));
    return { books: books.slice(0, 8), hint: '' };
  }
  const i = KEYS.get(key);
  if (i === undefined) return empty;
  const entry = index.find((e) => e.n === BOOKS[i].n);
  if (!entry) return empty;
  const ch = Number((m[2].match(/^\d+/) || [])[0]);
  const nm = refName(entry);
  if (entry.chapters.length === 1) return { books: [], hint: `${entry.name} has ${plural(entry.chapters[0], 'verse')}.` };
  if (!ch || ch > entry.chapters.length) return { books: [], hint: `${entry.name} has ${plural(entry.chapters.length, 'chapter')}.` };
  return { books: [], hint: `${nm} ${ch} has ${plural(entry.chapters[ch - 1], 'verse')}.` };
}

// Cuts verse text into pages of at most `opts.max` characters (default 380).
// Each verse starts with its number. A verse is only split when it is longer
// than a whole page by itself; the rest of it carries on, with no number.
export function pagesFor(verses, from, opts) {
  const max = Math.max(20, (opts && opts.max) || 380);
  const pages = [];
  let cur = '';
  const flush = () => {
    if (cur) pages.push(cur);
    cur = '';
  };
  (verses || []).forEach((v, i) => {
    let text = `${from + i} ${String(v).trim()}`;
    if (cur && cur.length + 1 + text.length <= max) {
      cur += ` ${text}`;
      return;
    }
    flush();
    while (text.length > max) {
      let cut = text.lastIndexOf(' ', max);
      if (cut <= 0) cut = max;
      pages.push(text.slice(0, cut));
      text = text.slice(cut).trimStart();
    }
    cur = text;
  });
  flush();
  return pages;
}
