// The check-in sniff (KVBC Awana 12.10.0, owner 2026-12-12): the pure rules.
//
// TwoTimTwo asked the church to make far fewer requests, and the Worker no
// longer reads the check-in page during club. When a leader checks a child in
// on TwoTimTwo's own check-in page, this extension notices it IN THIS BROWSER
// (the page marks the child's box `checked-in`), asks the print server on this
// computer to print the name tag, and the print server tells the sync service
// (its greeting), which keeps the child for the night.
//
// Owner 2026-12-12: "It should not auto refresh or anything crazy like that ...
// when she checks someone in off the site, it sniffs it, prints the label and
// reports back. If while it's doing that, it happens to see that someone else
// gets checked in, then great ... But otherwise it'll miss them and that's okay."
//
// So the rules:
//   * NEVER a request to TwoTimTwo: no fetch, no reload, no timer. Only the
//     page as the leader's own browser already has it.
//   * A child counts only when their box CHANGES from not checked in to
//     checked in while this page is open. Boxes already checked in when the
//     page loads, and boxes that appear already checked in, are remembered and
//     never printed (they were checked in somewhere else, earlier).
//   * Each child once per page load. Undo (checked-in mark taken off) prints
//     nothing.
//
// Plain script (no modules: a content script). Exposes `KvbcSniff` for
// content.js and for the tests (printer/scripts/test-extension.cjs).
'use strict';

(function (root) {
  /** "Last, First" or "First Last" -> { firstName, lastName } (the page shows either). */
  function splitName(text) {
    const s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!s) return { firstName: '', lastName: '' };
    const m = /^([^,]+),\s*([^,]+)$/.exec(s);
    if (m && !/^(jr|sr|ii|iii|iv|v)\.?$/i.test(m[2].trim())) return { firstName: m[2].trim(), lastName: m[1].trim() };
    const i = s.lastIndexOf(' ');
    return i < 0 ? { firstName: s, lastName: '' } : { firstName: s.slice(0, i), lastName: s.slice(i + 1) };
  }

  /** One child's box: id, name, club, mark. null when it is not a child's box. */
  function readBox(el) {
    if (!el || typeof el.getAttribute !== 'function') return null;
    const id = String(el.getAttribute('recid') || '').trim();
    if (!/^\d{1,12}$/.test(id)) return null;
    const nameEl = el.querySelector('.name');
    const crest = el.querySelector('.club img[alt]');
    const { firstName, lastName } = splitName(nameEl ? nameEl.textContent : '');
    return {
      clubberId: id,
      firstName,
      lastName,
      clubName: crest ? String(crest.getAttribute('alt') || '').replace(/\s+/g, ' ').trim().slice(0, 40) : '',
      checkedIn: !!(el.classList && el.classList.contains('checked-in')),
    };
  }

  /**
   * The watcher's memory: what each box looked like last time. `look(boxes)`
   * answers the children who just became checked in (each once).
   */
  function createSniffer() {
    /** @type {Map<string, boolean>} */
    const seen = new Map();
    /** @type {Set<string>} */
    const sent = new Set();
    return {
      look(boxes) {
        const out = [];
        for (const b of boxes) {
          if (!b) continue;
          const before = seen.get(b.clubberId);
          seen.set(b.clubberId, b.checkedIn);
          if (before === false && b.checkedIn && !sent.has(b.clubberId) && b.firstName) {
            sent.add(b.clubberId);
            out.push({ clubberId: b.clubberId, firstName: b.firstName, lastName: b.lastName, clubName: b.clubName });
          }
        }
        return out;
      },
      size() { return seen.size; },
    };
  }

  root.KvbcSniff = { splitName, readBox, createSniffer };
})(typeof globalThis !== 'undefined' ? globalThis : this);
