'use strict';
// What became of the last labels, whoever asked for them: a check-in from the service, the check-in extension,
// a test tag, the settings page. The label puller (job-puller.js) keeps the same for its own jobs only, so without
// this the app's window said "Ready to print name tags." right after a test tag had failed (13.0.0).
// Two moments and a number, never a name; in memory only.
//
//   sentAt    when a label last went out, on the label printer or on its backup, else 0
//   failedAt  when a label last did not print at all, with none out since, else 0
//   unsure    how many may or may not have come out, until somebody looked at the printer. The label puller's
//             own ones are in its journal: it takes them out of this count (inJournal), so none is counted twice
//
// A label for some other printer than the one the name tags are printed on says nothing about that one.

/** @param {{ now?: () => number, printerName?: () => string }} [o] */
function createTagTimes({ now = Date.now, printerName = () => '' } = {}) {
  let sentAt = 0;
  let failedAt = 0;
  let unsure = 0;
  const plain = (/** @type {any} */ name) => String(name || '').trim().toLowerCase();
  const ours = (/** @type {any} */ asked) => !plain(asked) || plain(asked) === plain(printerName());
  return {
    /** @param {string} [asked] the printer it was sent to, before any backup; none = the one for name tags */
    out(asked) { if (ours(asked)) { sentAt = now(); failedAt = 0; } },
    /** @param {string} [asked] */
    failed(asked) { if (ours(asked)) failedAt = now(); },
    mayBeOut() { unsure += 1; },
    inJournal() { unsure = Math.max(0, unsure - 1); },
    /** "I looked at it". */
    looked() { unsure = 0; },
    get: () => ({ sentAt, failedAt, unsure }),
  };
}

module.exports = { createTagTimes };
