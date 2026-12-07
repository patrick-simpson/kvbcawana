// A PowerPoint's speaker notes, read from the .pptx itself, for Cast's slides made on the
// lobby computer (owner 2026-11-29, slides-local.js). A CommonJS PORT of the cloud job's
// reader in scripts/cast/convert.mjs (zipEntries, notesText, notesFromPptx, sealNotes):
// the same rules and the SAME sealed format, `12-byte IV + AES-256-GCM of
// {"v":1,"notes":[...]}` with the conversion's own key, so the presenter's phone opens notes
// from either path alike (test/slides-local.test.cjs compares the two on one deck). The app
// cannot import the script (it is not packaged), so this is a copy: change both together.
//
// A small zip reader and Node's own zlib, no package: presentation.xml's slide order, each
// slide's rels to its notes slide, the body placeholder's text; hidden slides left out, as
// the PDF leaves them out.
'use strict';

const { inflateRawSync } = require('node:zlib');
const { webcrypto } = require('node:crypto');

/** One slide's notes, at most this many characters; this many slides at most. */
const NOTE_MAX = 4000;
const NOTES_SLIDES_MAX = 500;
/** The sealed notes, at most (the Worker's CAST_NOTES_MAX_BYTES, shared/classroomRemote.js). */
const NOTES_MAX_BYTES = 256 * 1024;
/** An XML part of the zip is never inflated past this (a zip bomb stops here). */
const XML_PART_MAX = 8 * 1024 * 1024;
/** All the XML one check reads together, at most (PRT2-SEC-02: many entries naming one big
 * part, or many parts, would each be inflated): past it the file is refused (linksOutside)
 * or its notes are not read (notesFromPptx). A real deck's XML is a small part of this. */
const XML_TOTAL_MAX = 64 * 1024 * 1024;
/** Zip entries the link check looks at, at most (the directory's and the local headers'
 * together, a real deck has about two per part); past it the file is refused. */
const ZIP_ENTRIES_MAX = 20000;

/**
 * The zip's entries by name: { method, size, csize, offset }. Only what a .pptx needs (no
 * zip64, no encryption); null when it is not a zip that can be read.
 * @param {Uint8Array} b
 */
function zipEntries(b) {
  const buf = Buffer.from(b.buffer, b.byteOffset, b.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  let at = buf.readUInt32LE(eocd + 16);
  /** @type {Map<string, { method: number, size: number, csize: number, offset: number }>} */
  const out = new Map();
  for (let n = 0; n < count; n += 1) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(at + 10);
    const csize = buf.readUInt32LE(at + 20);
    const size = buf.readUInt32LE(at + 24);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const offset = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString('utf8');
    out.set(name, { method, size, csize, offset });
    at += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/** One entry's bytes (stored or deflated), or null. @param {Buffer} buf */
function partBytes(buf, e) {
  if (!e || e.size > XML_PART_MAX || e.csize > buf.length) return null;
  // A stored part's bytes are its compressed size, whatever its size field says.
  if (e.method === 0 && e.csize > XML_PART_MAX) return null;
  if (e.offset + 30 > buf.length || buf.readUInt32LE(e.offset) !== 0x04034b50) return null;
  const start = e.offset + 30 + buf.readUInt16LE(e.offset + 26) + buf.readUInt16LE(e.offset + 28);
  if (start + e.csize > buf.length) return null;
  const data = buf.subarray(start, start + e.csize);
  try {
    if (e.method === 0) return data;
    if (e.method === 8) return inflateRawSync(data, { maxOutputLength: XML_PART_MAX });
  } catch { /* damaged */ }
  return null;
}

/** One entry's text (stored or deflated), or null. */
function zipText(b, entries, name) {
  const e = entries && entries.get(name);
  if (!e) return null;
  const data = partBytes(Buffer.from(b.buffer, b.byteOffset, b.byteLength), e);
  return data ? data.toString('utf8') : null;
}

const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
/** XML text to plain text. @param {string} s */
function unescapeXml(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
    }
    return XML_ENTITIES[e.toLowerCase()] || '';
  });
}

/** A relationships part: Id -> { type, target } (target resolved against `dir`). */
function rels(xml, dir) {
  /** @type {Map<string, { type: string, target: string }>} */
  const out = new Map();
  for (const m of String(xml || '').matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]*)"/.exec(m[0])?.[1];
    const type = /\bType="([^"]*)"/.exec(m[0])?.[1] || '';
    const target = /\bTarget="([^"]*)"/.exec(m[0])?.[1];
    if (!id || !target || /\bTargetMode="External"/.test(m[0])) continue;
    const parts = (target.startsWith('/') ? target.slice(1) : `${dir}/${target}`).split('/');
    const p = [];
    for (const part of parts) { if (part === '..') p.pop(); else if (part && part !== '.') p.push(part); }
    out.set(id, { type, target: p.join('/') });
  }
  return out;
}

/* ── Linear readers (PRT2-SEC-02) ──
   convert.mjs reads the notes with regular expressions such as /<p:sp\b[\s\S]*?<\/p:sp>/g. Each
   start with no end after it scans to the end of the text, so a part of many starts and no end
   takes time that grows with its size SQUARED (hours at 8 MiB), and this runs on the app's main
   process. These readers find EXACTLY what those expressions find (test-pinned against them,
   test/slides-local.test.cjs), with indexOf, never rescanning: a start after the last end is never
   a match, and every start before one `>` shares that `>`. */

const WORD = /[A-Za-z0-9_]/;
/** Is there a regex word boundary at `at`, after a word character? */
const boundaryAt = (s, at) => at >= s.length || !WORD.test(s[at]);

/** The first `>` at or after `from`, remembered (callers ask with `from` only growing). */
function gtFinder(s) {
  let at = -2;
  return (from) => {
    if (at === -1) return -1;
    if (at < from) at = s.indexOf('>', from);
    return at;
  };
}

/** What /<p:sp\b[\s\S]*?<\/p:sp>/g matches, in order. */
function shapes(s) {
  const out = [];
  const close = '</p:sp>';
  const last = s.lastIndexOf(close);
  for (let pos = 0; ;) {
    const i = s.indexOf('<p:sp', pos);
    if (i < 0 || last < i + 5) break;
    if (!boundaryAt(s, i + 5)) { pos = i + 1; continue; }
    const k = s.indexOf(close, i + 5);
    out.push(s.slice(i, k + close.length));
    pos = k + close.length;
  }
  return out;
}

/** What /<a:p\b[^>]*?(?:\/>|>[\s\S]*?<\/a:p>)/g matches, in order. */
function paragraphs(s) {
  const out = [];
  const close = '</a:p>';
  const last = s.lastIndexOf(close);
  const gt = gtFinder(s);
  for (let pos = 0; ;) {
    const i = s.indexOf('<a:p', pos);
    if (i < 0) break;
    if (!boundaryAt(s, i + 4)) { pos = i + 1; continue; }
    const j = gt(i + 4);
    if (j < 0) break; // no `>` after this start: none after any later one either
    if (j - 1 >= i + 4 && s[j - 1] === '/') { out.push(s.slice(i, j + 1)); pos = j + 1; continue; }
    if (last < j + 1) { pos = i + 1; continue; }
    const k = s.indexOf(close, j + 1);
    out.push(s.slice(i, k + close.length));
    pos = k + close.length;
  }
  return out;
}

/** What /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>|<a:t\s*\/>|<a:br\b[^>]*\/>/g matches, in order:
 * a run's words (captured text, '' for <a:t/>) or null for a line break. */
function runs(s) {
  const out = [];
  const close = '</a:t>';
  const last = s.lastIndexOf(close);
  const gt = gtFinder(s);
  const selfClosing = /\s*\/>/y;
  for (let pos = 0; ;) {
    const i = s.indexOf('<a:', pos);
    if (i < 0) break;
    if (s.startsWith('<a:t', i)) {
      const c = s[i + 4];
      let j = -1;
      if (c === '>') j = i + 4;
      else if (c !== undefined && /\s/.test(c)) j = gt(i + 5);
      if (j >= 0 && last >= j + 1) {
        const k = s.indexOf(close, j + 1);
        out.push(s.slice(j + 1, k));
        pos = k + close.length;
        continue;
      }
      selfClosing.lastIndex = i + 4;
      if (selfClosing.test(s)) { out.push(''); pos = selfClosing.lastIndex; continue; }
    } else if (s.startsWith('<a:br', i) && boundaryAt(s, i + 5)) {
      const j = gt(i + 5);
      if (j - 1 >= i + 5 && s[j - 1] === '/') { out.push(null); pos = j + 1; continue; }
    }
    pos = i + 1;
  }
  return out;
}

/** What /<p:sldIdLst\b[^>]*>([\s\S]*?)<\/p:sldIdLst>/.exec(s)?.[1] finds, or ''. */
function slideList(s) {
  const close = '</p:sldIdLst>';
  const last = s.lastIndexOf(close);
  const gt = gtFinder(s);
  for (let pos = 0; ;) {
    const i = s.indexOf('<p:sldIdLst', pos);
    if (i < 0) return '';
    if (!boundaryAt(s, i + 11)) { pos = i + 1; continue; }
    const j = gt(i + 11);
    if (j < 0 || last < j + 1) return '';
    return s.slice(j + 1, s.indexOf(close, j + 1));
  }
}

/** The text a notes slide carries in its notes placeholder (paragraphs on their own lines). @param {string} xml */
function notesText(xml) {
  const lines = [];
  for (const sp of shapes(String(xml))) {
    // The notes are the body placeholder (the slide picture and number are others).
    if (!/<p:ph\b[^>]*\btype="body"/.test(sp)) continue;
    for (const para of paragraphs(sp)) {
      let line = '';
      for (const piece of runs(para)) line += piece === null ? '\n' : unescapeXml(piece);
      lines.push(line);
    }
  }
  return lines.join('\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, NOTE_MAX);
}

/**
 * A .pptx's speaker notes, one string per slide the PDF will have (hidden slides left out,
 * '' for a slide with none), or null when the file cannot be read as a PowerPoint.
 * @param {Uint8Array} bytes
 */
function notesFromPptx(bytes) {
  const entries = zipEntries(bytes);
  if (!entries) return null;
  // Each part read once, and all of them together at most XML_TOTAL_MAX (PRT2-SEC-02: 500
  // slides naming one 8 MiB part); a part that is not plain tags (scanTags) reads as missing,
  // so the expressions below only ever see tags that end and hold no `<`.
  const read = new Map();
  /** A notes part's words, worked out once however many slides name it. */
  const said = new Map();
  let total = 0;
  const text = (name) => {
    if (read.has(name)) return read.get(name);
    let t = total <= XML_TOTAL_MAX ? zipText(bytes, entries, name) : null;
    if (t !== null) total += t.length;
    if (t !== null && (total > XML_TOTAL_MAX || scanTags(t, () => false))) t = null;
    read.set(name, t);
    return t;
  };
  const pres = text('ppt/presentation.xml');
  if (!pres) return null;
  const presRels = rels(text('ppt/_rels/presentation.xml.rels'), 'ppt');
  const list = slideList(pres);
  const notes = [];
  for (const m of list.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)) {
    if (notes.length >= NOTES_SLIDES_MAX) break;
    const slide = presRels.get(m[1])?.target;
    if (!slide) continue;
    const slideXml = text(slide) || '';
    // A hidden slide is not in the PDF: no page, so no notes either.
    if (/<p:sld\b[^>]*\bshow="(0|false)"/.test(slideXml)) continue;
    const dir = slide.slice(0, slide.lastIndexOf('/'));
    const name = slide.slice(slide.lastIndexOf('/') + 1);
    const slideRels = rels(text(`${dir}/_rels/${name}.rels`), dir);
    const notesPart = [...slideRels.values()].find((r) => r.type.endsWith('/notesSlide'))?.target;
    if (notesPart && !said.has(notesPart)) {
      const xml = text(notesPart);
      said.set(notesPart, xml ? notesText(xml) : '');
    }
    notes.push(notesPart ? said.get(notesPart) : '');
  }
  return notes;
}

/* ── Links to outside the file (IP-20261202-02) ──
   A picture or object LINKED to `\\server\file` (a relationship with TargetMode="External",
   or an ODF xlink:href) makes Windows connect out over SMB while PowerPoint draws it, and hand
   over the signed-in user's password hash. Before the lobby computer's PowerPoint opens a
   file, slides-local.js and deck-import.js ask linksOutside(); a file it answers true for is
   never opened here (the phone's and the desk's slides go to the cloud's sandboxed job). */

/** Every part the zip names: the central directory's entries (duplicates too) and every
 * local header found in the bytes (what a repairing reader would find); null past
 * ZIP_ENTRIES_MAX of them. */
function allParts(buf) {
  /** @type {{ name: string, method: number, size: number, csize: number, offset: number, unsized?: boolean }[]} */
  const parts = [];
  const central = new Map();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd >= 0) {
    const count = buf.readUInt16LE(eocd + 10);
    let at = buf.readUInt32LE(eocd + 16);
    for (let n = 0; n < count; n += 1) {
      if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) break;
      const nameLen = buf.readUInt16LE(at + 28);
      const e = {
        name: buf.subarray(at + 46, at + 46 + nameLen).toString('utf8'),
        method: buf.readUInt16LE(at + 10), csize: buf.readUInt32LE(at + 20), size: buf.readUInt32LE(at + 24), offset: buf.readUInt32LE(at + 42),
      };
      if (parts.push(e) > ZIP_ENTRIES_MAX) return null;
      central.set(e.offset, e);
      at += 46 + nameLen + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
    }
  }
  for (let at = buf.indexOf(LOCAL_SIG); at >= 0; at = buf.indexOf(LOCAL_SIG, at + 4)) {
    if (at + 30 > buf.length) break;
    const nameLen = buf.readUInt16LE(at + 26);
    const name = buf.subarray(at + 30, at + 30 + nameLen).toString('utf8');
    const flags = buf.readUInt16LE(at + 6);
    const c = central.get(at);
    // Sizes after the data (flag bit 3): only the central directory knows them.
    if (c) parts.push({ ...c, name });
    else if (flags & 8) parts.push({ name, method: -1, size: 0, csize: 0, offset: at, unsized: true });
    else parts.push({ name, method: buf.readUInt16LE(at + 8), csize: buf.readUInt32LE(at + 18), size: buf.readUInt32LE(at + 22), offset: at });
    if (parts.length > ZIP_ENTRIES_MAX) return null;
  }
  return parts;
}
const LOCAL_SIG = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

/** A link that stays a link: a web page or an email address, never fetched to draw a slide. */
const PLAIN_LINK = /^\s*(https?|mailto):/i;
/** A relationship's target outside the package: a scheme (file:, http:, C:) or a UNC path
 * (a target starting with one / is a part of the package itself). */
const REL_OUTSIDE = /^\s*([a-z][a-z0-9+.-]*:|[\\/]{2}|\\)/i;
/** An href outside the file: a scheme, a UNC, root or parent path (ODF's own parts are relative). */
const HREF_OUTSIDE = /^\s*([a-z][a-z0-9+.-]*:|[\\/]|\.\.)/i;

/* Every start tag of an XML text, read once from left to right (PRT2-SEC-02). Regular
   expressions of the form <...[^>]*> stopped at a `>` inside a quoted value (legal XML), so
   `<Relationship Foo="a>b" ... TargetMode="External"/>` hid its link, and they took time that
   grew with the part's size squared. This reader takes quoted values whole and fails CLOSED:
   anything it does not understand (a DOCTYPE or ENTITY, a tag that never ends, a `<` inside a
   tag or a value, a repeated attribute) answers true, as a link outside does. */

const XML_SPACE = /[ \t\r\n]/;
/** A tag or attribute name runs until one of these. */
const NAME_END = /[ \t\r\n=/>"'<?]/;
const PROCESSING = /\b(href|src)\s*=/i;

/**
 * Calls onTag(name, attributes) for each start tag in order (attributes: name -> unescaped
 * value); true when onTag answered true or the text is not plain tags this reader can follow.
 * @param {string} xml @param {(name: string, attrs: Map<string, string>) => boolean} onTag
 */
function scanTags(xml, onTag) {
  const n = xml.length;
  const readName = (at) => { let e = at; while (e < n && !NAME_END.test(xml[e])) e += 1; return e; };
  for (let pos = 0; ;) {
    const i = xml.indexOf('<', pos);
    if (i < 0) return false;
    if (xml.startsWith('<!--', i)) {
      const e = xml.indexOf('-->', i + 4);
      if (e < 0) return true;
      pos = e + 3;
      continue;
    }
    if (xml.startsWith('<![CDATA[', i)) {
      const e = xml.indexOf(']]>', i + 9);
      if (e < 0) return true;
      pos = e + 3;
      continue;
    }
    if (xml[i + 1] === '!') return true; // DOCTYPE, ENTITY or anything else of the kind
    if (xml[i + 1] === '?') {
      // The XML declaration, or a processing instruction: one naming a file is refused.
      const e = xml.indexOf('?>', i + 2);
      if (e < 0) return true;
      const body = xml.slice(i + 2, e);
      if (body.includes('<') || PROCESSING.test(body)) return true;
      pos = e + 2;
      continue;
    }
    if (xml[i + 1] === '/') {
      const e = xml.indexOf('>', i + 2);
      if (e < 0) return true;
      const nameEnd = readName(i + 2);
      if (nameEnd === i + 2) return true;
      for (let k = nameEnd; k < e; k += 1) if (!XML_SPACE.test(xml[k])) return true;
      pos = e + 1;
      continue;
    }
    const nameEnd = readName(i + 1);
    if (nameEnd === i + 1) return true;
    const name = xml.slice(i + 1, nameEnd);
    const attrs = new Map();
    let at = nameEnd;
    for (;;) {
      const before = at;
      while (at < n && XML_SPACE.test(xml[at])) at += 1;
      if (at >= n) return true;
      if (xml[at] === '>') { at += 1; break; }
      if (xml[at] === '/' && xml[at + 1] === '>') { at += 2; break; }
      if (at === before) return true; // an attribute must follow white space
      const aEnd = readName(at);
      if (aEnd === at) return true;
      const aName = xml.slice(at, aEnd);
      at = aEnd;
      while (at < n && XML_SPACE.test(xml[at])) at += 1;
      if (xml[at] !== '=') return true;
      at += 1;
      while (at < n && XML_SPACE.test(xml[at])) at += 1;
      const q = xml[at];
      if (q !== '"' && q !== "'") return true;
      const vEnd = xml.indexOf(q, at + 1);
      if (vEnd < 0) return true;
      const raw = xml.slice(at + 1, vEnd);
      if (raw.includes('<') || attrs.has(aName)) return true;
      attrs.set(aName, unescapeXml(raw));
      at = vEnd + 1;
    }
    if (onTag(name, attrs)) return true;
    pos = at;
  }
}

const localName = (name) => name.slice(name.lastIndexOf(':') + 1);

/** Does a relationships part point outside the package (a web link excepted)? @param {string} xml */
function relsOutside(xml) {
  return scanTags(xml, (name, a) => {
    // <Relationship> with any prefix (never the <Relationships> around them).
    const local = localName(name);
    if (!local.startsWith('Relationship') || !boundaryAt(local, 12)) return false;
    const mode = (a.get('TargetMode') ?? 'Internal').trim().toLowerCase();
    const target = a.get('Target') ?? '';
    if (mode === 'internal' && !REL_OUTSIDE.test(target)) return false;
    if (mode !== 'internal' && mode !== 'external') return true;
    if (/\/hyperlink$/i.test(a.get('Type') || '') && PLAIN_LINK.test(target)) return false;
    return true;
  });
}

/** Does an XML, SVG or VML part link outside (an ODF xlink:href, an SVG href, a VML src)? */
function hrefsOutside(xml) {
  return scanTags(xml, (name, a) => {
    const local = localName(name).toLowerCase();
    for (const [attr, value] of a) {
      if (!/(^|:)(href|src)$/i.test(attr) || !HREF_OUTSIDE.test(value) || /^\s*data:/i.test(value)) continue;
      if (local === 'a' && PLAIN_LINK.test(value)) continue;
      return true;
    }
    return false;
  });
}

/**
 * True when a .pptx (or an .odp) links to anything outside itself that drawing it could fetch,
 * or when a part that could carry such a link cannot be read (then it is not opened either).
 * A web or email hyperlink is fine. False for bytes with no zip part at all (nothing opens them).
 * @param {Uint8Array} b
 */
function linksOutside(b) {
  const buf = Buffer.from(b.buffer, b.byteOffset, b.byteLength);
  const parts = allParts(buf);
  // Too many entries to read in good time: refused (PRT2-SEC-02).
  if (!parts) return true;
  // One look at each stretch of bytes, however many entries name it (the directory and the
  // local header name every part twice; a crafted zip can name one part thousands of times).
  /** @type {Map<string, { e: typeof parts[number], rels: boolean, xml: boolean }>} */
  const seen = new Map();
  for (const e of parts) {
    const name = e.name.replace(/\\/g, '/').toLowerCase();
    const rels = name.endsWith('.rels');
    if (!rels && !/\.(xml|svg|vml)$/.test(name)) continue;
    // Sizes only after the data: a part that cannot be read could hide a link.
    if (e.unsized) return true;
    const key = `${e.offset}:${e.method}:${e.csize}:${e.size}`;
    const s = seen.get(key) || { e, rels: false, xml: false };
    if (rels) s.rels = true; else s.xml = true;
    seen.set(key, s);
  }
  let total = 0;
  for (const { e, rels, xml } of seen.values()) {
    const data = partBytes(buf, e);
    // A part that cannot be read, or not as UTF-8, could hide a link: refuse.
    if (!data || data.includes(0)) return true;
    // All the XML together past XML_TOTAL_MAX: refused, not read on (PRT2-SEC-02).
    total += data.length;
    if (total > XML_TOTAL_MAX) return true;
    const text = data.toString('utf8');
    if (rels && relsOutside(text)) return true;
    if (xml && hrefsOutside(text)) return true;
  }
  return false;
}

/**
 * The notes sealed with the conversion's own key: 12-byte IV + AES-256-GCM of
 * `{"v":1,"notes":[...]}`. Null when there is nothing to send (no notes at all), or it
 * would not fit NOTES_MAX_BYTES even with each note cut shorter.
 * @param {string[] | null} notes @param {string} key base64url, 32 bytes
 */
async function sealNotes(notes, key) {
  if (!Array.isArray(notes) || !notes.some((n) => n)) return null;
  const subtle = webcrypto.subtle;
  const k = await subtle.importKey('raw', Buffer.from(key, 'base64url'), 'AES-GCM', false, ['encrypt']);
  for (const max of [NOTE_MAX, 1500, 500]) {
    const plain = new TextEncoder().encode(JSON.stringify({ v: 1, notes: notes.map((n) => n.slice(0, max)) }));
    if (plain.length + 28 > NOTES_MAX_BYTES) continue;
    const iv = webcrypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, k, plain));
    const out = new Uint8Array(12 + ct.length);
    out.set(iv);
    out.set(ct, 12);
    return out;
  }
  return null;
}

module.exports = { NOTE_MAX, NOTES_SLIDES_MAX, NOTES_MAX_BYTES, XML_TOTAL_MAX, ZIP_ENTRIES_MAX, zipEntries, notesText, notesFromPptx, sealNotes, linksOutside,
  /** For the tests only: the linear readers, pinned against the cloud job's expressions. */
  _linear: { shapes, paragraphs, runs, slideList } };
