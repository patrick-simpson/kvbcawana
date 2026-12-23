// @ts-check
// Words for the inactivate card (owner 2026-12-17). Pure.

/** "Oct 7, 2026" from YYYY-MM-DD. @param {string|null} d */
export function dayWords(d) {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
  return new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

/** One child's line under their name. @param {{ club?: string, lastSeen?: string|null }} k */
export function lastSeenWords(k) {
  const when = k.lastSeen ? `last came ${dayWords(k.lastSeen)}` : 'not in our check-in records';
  return k.club ? `${k.club} · ${when}` : when;
}

/** The queue's line. @param {{ waiting?: number, done?: number, problems?: number, writes?: string }|null} q */
export function queueWords(q) {
  if (!q) return '';
  const parts = [];
  if (q.waiting) parts.push(`${q.waiting} waiting`);
  if (q.done) parts.push(`${q.done} inactivated`);
  if (q.problems) parts.push(`${q.problems} need a look in the registration system`);
  if (!parts.length) return 'Nobody is waiting to be inactivated.';
  const tail = q.waiting && q.writes !== 'on'
    ? ' The registration system is not changed yet: this starts after the first try with you watching.'
    : q.waiting ? ' A few each morning at 5, never Wednesday or Sunday.' : '';
  return `${parts.join(' · ')}.${tail}`;
}

/** After queuing: the ticked children the Worker left off (`skipped`), or ''. @param {number|undefined} n */
export function skippedWords(n) {
  if (!n) return '';
  return `${n} ${n === 1 ? 'child was' : 'children were'} left off: they have come since that date, or are no longer on the active list.`;
}

/** The button's words. @param {number} n @param {boolean} confirming */
export function inactivateButtonWords(n, confirming) {
  if (!n) return 'Tick at least one child';
  const who = `${n} ${n === 1 ? 'child' : 'children'}`;
  return confirming ? `Tap again to inactivate ${who}` : `Inactivate ${who}`;
}
