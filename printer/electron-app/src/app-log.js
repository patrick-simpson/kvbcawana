// The app's own log (13.0.0, owner review 2026-12-24: "a print computer keeps no log, so a bad night
// cannot be explained"). The installed app has no console, so every console.log, warn and error of
// the app, and of the print server it runs inside, also goes to ONE small file: awana.log in the
// app's data folder, 1 MB, with one older copy (awana.log.1). The settings page's log row and the tray's
// "Open the log" read it.
//
// Rules that are kept here, not trusted to every caller:
//   * NEVER a name. The lines that reach the console already keep names out (print-server/server/
//     log-safe.js; CLAUDE.md "Never break these"); this writer adds a second net: an error that quotes
//     a piece of a file (a SyntaxError) is written as its kind and place only, and every line passes
//     log-tail's scrub (Windows user folder, session, passphrase, token, Bearer).
//   * A full or locked disk never stops a label: every write is in a try, a failure drops that line.
//   * Nothing waits: lines are collected and written about once a second, and when the app quits.
'use strict';

const fs = require('fs');
const { scrubLine } = require('./log-tail');

const MAX_BYTES = 1024 * 1024;
const LINE_MAX = 600;
const BUFFER_MAX = 64 * 1024;
const FLUSH_MS = 1000;

/** One console argument as text. An error that quotes a file is its kind and place only. */
function partText(p) {
  if (typeof p === 'string') return p;
  if (p instanceof Error || (p && typeof p === 'object' && typeof p.stack === 'string' && typeof p.message === 'string')) {
    const frames = String(p.stack || '').split('\n').filter((l) => /^\s+at /.test(l));
    if (p.name === 'SyntaxError') return [p.name, ...frames.slice(0, 3).map((l) => l.trim())].join(' ');
    return String(p.message || p.name || 'error');
  }
  if (p === undefined) return 'undefined';
  if (typeof p === 'object' && p !== null) { try { return JSON.stringify(p).slice(0, 300); } catch { return '[object]'; } }
  return String(p);
}

/** @param {string} level @param {unknown[]} parts @param {Date} date */
function formatLine(level, parts, date) {
  const text = scrubLine(parts.map(partText).join(' ')).replace(/\s*\r?\n\s*/g, ' | ').slice(0, LINE_MAX);
  return `${date.toISOString()} ${level} ${text}\n`;
}

/**
 * @param {{ file: string, maxBytes?: number, now?: () => Date, fsImpl?: typeof fs,
 *   setTimer?: (fn: () => void, ms: number) => any }} o
 */
function createAppLog(o) {
  const f = o.fsImpl || fs;
  const max = o.maxBytes || MAX_BYTES;
  const now = o.now || (() => new Date());
  const setTimer = o.setTimer || ((fn, ms) => { const t = setTimeout(fn, ms); if (t.unref) t.unref(); return t; });
  let buf = '';
  let timer = null;
  let size = -1;   // the file's size, asked once

  function sizeNow() {
    if (size >= 0) return size;
    try { size = f.statSync(o.file).size; } catch { size = 0; }
    return size;
  }

  /** Write what is collected now. Never throws. */
  function flush() {
    if (timer) { timer = null; }
    if (!buf) return;
    const text = buf;
    buf = '';
    try {
      if (sizeNow() + text.length > max) {
        try { f.rmSync(`${o.file}.1`, { force: true }); } catch { /* gone */ }
        try { f.renameSync(o.file, `${o.file}.1`); } catch { /* nothing to move */ }
        size = 0;
      }
      f.appendFileSync(o.file, text);
      size += text.length;
    } catch { size = -1; /* disk full or locked: this lot is lost, the app goes on */ }
  }

  /** @param {string} level @param {unknown[]} parts */
  function write(level, parts) {
    try {
      buf += formatLine(level, parts, now());
      if (buf.length > BUFFER_MAX) buf = buf.slice(-BUFFER_MAX);
      if (!timer) timer = setTimer(flush, FLUSH_MS);
    } catch { /* a line that cannot be made is dropped */ }
  }

  /** Copy the console's log, info, warn and error here as well. @param {Console} c */
  function install(c) {
    for (const [name, level] of [['log', 'INFO'], ['info', 'INFO'], ['warn', 'WARN'], ['error', 'ERROR']]) {
      const original = c[name] ? c[name].bind(c) : () => {};
      c[name] = (...a) => { try { write(level, a); } catch { /* never in the way */ } original(...a); };
    }
  }

  return { write, flush, install, file: o.file };
}

module.exports = { createAppLog, formatLine, partText, MAX_BYTES };
