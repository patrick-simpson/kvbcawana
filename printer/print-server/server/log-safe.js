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

// The roster's photo answers for the log (eligibility.js rosterConsentSummary). An
// answer is shown only when every word of it is on this list ("Yes", "No", "not signed",
// "Signed 9/1/2026", "?"). Anything else may be a name, even one word, even on the rows
// of three children of one family, so it is counted as a note and not quoted. The
// settings page, behind the sign-in, still shows the spelling.
const ANSWER_WORDS = new Set(('yes y yep true t ok okay signed granted approved received consent consented allowed permitted on in file form returned ' +
  'no n nope none false f non not nothing given asked answered declined decline denied refused withheld unsigned opt opted out do does photo photos picture pictures media video release permission ' +
  'na a unknown unk pending tbd sure maybe see notes needs new and by mom dad parent parents all both please').split(' '));
const isPlainAnswer = (v) => (v.match(/[^\W\d_]+|[^\x00-\x7F]+/g) || []).every((w) => ANSWER_WORDS.has(w.toLowerCase()))
  && !/\d{3}[-. ]?\d{4}/.test(v);      // nor a phone number
const A_NOTE = '(a note)';
function consentForLog(summary) {
  const bucket = (b) => {
    const out = {};
    for (const [v, n] of Object.entries(b || {})) {
      const k = isPlainAnswer(v) ? v : A_NOTE;
      out[k] = (out[k] || 0) + n;
    }
    return out;
  };
  const medValues = bucket(summary.medValues), photoValues = bucket(summary.photoValues);
  const shown = (v) => (v in medValues || v in photoValues ? v : A_NOTE);
  return { ...summary, medValues, photoValues, unrecognized: [...new Set((summary.unrecognized || []).map(shown))] };
}

module.exports = { logId, logErrorPlace, logError, logUncaught, consentForLog };
