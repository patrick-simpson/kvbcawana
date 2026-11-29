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

/** One entry's text (stored or deflated), or null. */
function zipText(b, entries, name) {
  const e = entries && entries.get(name);
  if (!e || e.size > XML_PART_MAX) return null;
  const buf = Buffer.from(b.buffer, b.byteOffset, b.byteLength);
  if (e.offset + 30 > buf.length || buf.readUInt32LE(e.offset) !== 0x04034b50) return null;
  const start = e.offset + 30 + buf.readUInt16LE(e.offset + 26) + buf.readUInt16LE(e.offset + 28);
  const data = buf.subarray(start, start + e.csize);
  try {
    if (e.method === 0) return data.toString('utf8');
    if (e.method === 8) return inflateRawSync(data, { maxOutputLength: XML_PART_MAX }).toString('utf8');
  } catch { /* damaged */ }
  return null;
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

/** The text a notes slide carries in its notes placeholder (paragraphs on their own lines). @param {string} xml */
function notesText(xml) {
  const lines = [];
  for (const sp of String(xml).matchAll(/<p:sp\b[\s\S]*?<\/p:sp>/g)) {
    // The notes are the body placeholder (the slide picture and number are others).
    if (!/<p:ph\b[^>]*\btype="body"/.test(sp[0])) continue;
    for (const para of sp[0].matchAll(/<a:p\b[^>]*?(?:\/>|>[\s\S]*?<\/a:p>)/g)) {
      let line = '';
      for (const piece of para[0].matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>|<a:t\s*\/>|<a:br\b[^>]*\/>/g)) {
        if (piece[0].startsWith('<a:br')) line += '\n';
        else line += unescapeXml(piece[1] || '');
      }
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
  const pres = zipText(bytes, entries, 'ppt/presentation.xml');
  if (!pres) return null;
  const presRels = rels(zipText(bytes, entries, 'ppt/_rels/presentation.xml.rels'), 'ppt');
  const list = /<p:sldIdLst\b[^>]*>([\s\S]*?)<\/p:sldIdLst>/.exec(pres)?.[1] || '';
  const notes = [];
  for (const m of list.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)) {
    if (notes.length >= NOTES_SLIDES_MAX) break;
    const slide = presRels.get(m[1])?.target;
    if (!slide) continue;
    const slideXml = zipText(bytes, entries, slide) || '';
    // A hidden slide is not in the PDF: no page, so no notes either.
    if (/<p:sld\b[^>]*\bshow="(0|false)"/.test(slideXml)) continue;
    const dir = slide.slice(0, slide.lastIndexOf('/'));
    const name = slide.slice(slide.lastIndexOf('/') + 1);
    const slideRels = rels(zipText(bytes, entries, `${dir}/_rels/${name}.rels`), dir);
    const notesPart = [...slideRels.values()].find((r) => r.type.endsWith('/notesSlide'))?.target;
    const xml = notesPart ? zipText(bytes, entries, notesPart) : null;
    notes.push(xml ? notesText(xml) : '');
  }
  return notes;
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

module.exports = { NOTE_MAX, NOTES_SLIDES_MAX, NOTES_MAX_BYTES, zipEntries, notesText, notesFromPptx, sealNotes };
