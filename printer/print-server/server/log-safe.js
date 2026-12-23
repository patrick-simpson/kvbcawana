'use strict';
// What a line of the print server's log may say. The console goes to a file or a
// window anybody at the laptop can read, so a person's name, a child's allergies and
// their photo answer never go in it (CLAUDE.md "Never break these"). A line about one
// child names TwoTimTwo's clubber number, or nobody. Needs no other module.

// " (clubber 101)", or '' when there is no number.
function logId(clubberId) {
  const id = String(clubberId == null ? '' : clubberId).trim();
  return /^\d{1,12}$/.test(id) ? ` (clubber ${id})` : '';
}

// What went wrong while a child's row was read: the kind of error and where, never
// its message, which may quote the row.
function logErrorPlace(e) {
  const at = /([\w-]+\.js:\d+):\d+/.exec(String((e && e.stack) || ''));
  return `${(e && e.name) || 'an error'}${at ? ` in ${at[1]}` : ''}`;
}

// Any other error: its message, except when a file or an answer would not read as
// JSON. That message quotes a piece of the text, and the text may be the history.
function logError(e) {
  return e instanceof SyntaxError ? logErrorPlace(e) : String((e && e.message) || e);
}

// The same for an error nobody caught: whole, with its stack, but not the quote.
function logUncaught(e) {
  if (!(e instanceof SyntaxError)) return e;
  const frames = String(e.stack || '').split('\n').filter((l) => /^\s+at /.test(l));
  return [e.name, ...frames].join('\n');
}

// The roster's photo answers for the log (eligibility.js rosterConsentSummary): the
// spellings are what the line is for, but an answer somebody typed as a note
// ("ask Ella's dad") is counted, not quoted. One word, or the same words on three
// rows or more, is a spelling.
const A_NOTE = '(a note)';
function consentForLog(summary) {
  const bucket = (b) => {
    const out = {};
    for (const [v, n] of Object.entries(b || {})) {
      const k = !/\s/.test(v) || n >= 3 ? v : A_NOTE;
      out[k] = (out[k] || 0) + n;
    }
    return out;
  };
  const medValues = bucket(summary.medValues), photoValues = bucket(summary.photoValues);
  const shown = (v) => (v in medValues || v in photoValues ? v : A_NOTE);
  return { ...summary, medValues, photoValues, unrecognized: [...new Set((summary.unrecognized || []).map(shown))] };
}

module.exports = { logId, logErrorPlace, logError, logUncaught, consentForLog };
