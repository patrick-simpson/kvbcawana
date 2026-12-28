// The leaders' spreadsheet rows (owner 2026-12-11): tab "Racers", A-I as below and a hidden J
// with the sign-up id. One row per racer, found again by car # + sign-up id (a racer whose number
// is given at check-in: "TBD" + their names). Pure: what to write, never how.
//
// A new sign-up writes "Signed up" rows, and so does a racer added later; a change "Changed" (a racer no longer in it "Removed",
// struck through); a cancel "Cancelled", struck through. A row is never deleted.

export const HEADERS = ['Car #', 'First name', 'Last name', 'League', 'Pays $5', 'Build day', 'Signed up', 'Status', 'Parent email', 'Sign-up id'];
export const STATUS = Object.freeze({ new: 'Signed up', changed: 'Changed', removed: 'Removed', cancelled: 'Cancelled' });
const ENDED = [STATUS.removed, STATUS.cancelled];

/** "Jan 10, 2027, 10:00 AM" Eastern. @param {string} iso */
export function signedUpWords(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d);
}

/** Every address once, in order, lower case. @param {...(string|string[]|undefined)} lists */
export function emailsJoined(...lists) {
  const out = [];
  for (const l of lists) {
    for (const raw of (Array.isArray(l) ? l : String(l || '').split(','))) {
      const e = String(raw || '').trim().toLowerCase();
      if (/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(e) && !out.includes(e)) out.push(e);
    }
  }
  return out.join(', ');
}

/** @param {any} season @param {string} id */
const leagueName = (season, id) => season?.leagues?.find((/** @type {any} */ l) => l.id === id)?.name || id;
const carCell = (/** @type {number|null} */ n) => (typeof n === 'number' ? n : 'TBD');

/**
 * Find a racer's row. @param {any[][]} rows the sheet's values from row 2 @param {string} signup
 * @param {number|null} car @param {{ first?: string, last?: string }} [names]
 * @returns {number} index into rows, -1 when none
 */
export function findRow(rows, signup, car, names = {}) {
  return rows.findIndex((r) => String(r[9] || '') === signup && (typeof car === 'number'
    ? String(r[0]) === String(car)
    : String(r[0]) === 'TBD' && String(r[1] || '') === String(names.first || '') && String(r[2] || '') === String(names.last || '')));
}

/** The row under the newest number a racer had before. @param {any[][]} rows @param {string} signup @param {any} x */
function numberRow(rows, signup, x) {
  for (const n of x.from || [x.prev]) {
    const at = typeof n === 'number' && n !== x.car ? findRow(rows, signup, n) : -1;
    if (at >= 0) return at;
  }
  return -1;
}

/**
 * The row a kept racer has under another number, -1 when none: a number they had before (`from`, newest
 * first: a change that never reached the spreadsheet leaves the one before it there), or "TBD" for one who had none (`kept`). A racer tapped from the family on file has no name in a change,
 * so their TBD row is the one no named racer has, and only when there is just one of each.
 * @param {any[][]} rows @param {string} signup @param {any} x @param {any[]} racers all of the sign-up's
 */
export function oldRow(rows, signup, x, racers) {
  const had = numberRow(rows, signup, x);
  if (had >= 0 || !x.kept) return had;
  if (x.first) return findRow(rows, signup, null, x);
  const named = racers.filter((o) => o.first).map((o) => findRow(rows, signup, null, o));
  const open = rows.map((_, i) => i).filter((i) => String(rows[i][9] || '') === signup && String(rows[i][0]) === 'TBD' && !ENDED.includes(rows[i][7]) && !named.includes(i));
  return open.length === 1 && racers.filter((o) => o.kept && !o.first && findRow(rows, signup, o.car, o) < 0 && numberRow(rows, signup, o) < 0).length === 1 ? open[0] : -1;
}

/**
 * The plan for one job. `racers`: every racer of the sign-up that has a name, in order, each
 * {car, prev?, from?, kept?, first?, last?, league, pays}; a racer without a name (picked from the family on
 * file, in a change) takes the names its row already has.
 * @param {{ kind: 'print'|'update'|'cancel', signup: string, season: any, entry: any, racers: any[], emails?: string[], rows: any[][] }} o
 * @returns {{ updates: { index: number, values: any[] }[], appends: any[][], strike: number[], pdfs: any[] }}
 *   index: into `rows` (sheet row = index + 2); strike: indexes to strike through (an appended
 *   row is never struck); pdfs: the racers whose sheet should be (re)saved to Drive
 */
export function planRows({ kind, signup, season, entry, racers, emails = [], rows }) {
  const updates = [];
  const appends = [];
  const strike = [];
  const pdfs = [];
  if (kind === 'cancel') {
    rows.forEach((r, index) => {
      if (String(r[9] || '') !== signup || r[7] === STATUS.cancelled) return;
      const values = [...r];
      while (values.length < 10) values.push('');
      values[7] = STATUS.cancelled;
      updates.push({ index, values });
      strike.push(index);
    });
    return { updates, appends, strike, pdfs };
  }
  const kept = new Set();
  let unknown = '';   // a racer still signed up whose row cannot be told: it is one of the 'TBD' ones, or 'any'
  for (const x of racers) {
    let at = findRow(rows, signup, x.car, x);
    const was = at >= 0 ? at : oldRow(rows, signup, x, racers);
    const old = rows[was];
    const first = x.first ?? (old ? String(old[1] || '') : '');
    const last = x.last ?? (old ? String(old[2] || '') : '');
    if (!first && !last) {
      if (!x.from && typeof x.prev === 'number') unknown = 'any';
      else if (!x.from || x.kept || typeof x.car !== 'number') unknown ||= 'TBD';
      continue;
    }
    if (at < 0 && typeof x.car !== 'number') at = findRow(rows, signup, null, { first, last });
    const league = leagueName(season, x.league);
    const values = [
      carCell(x.car), first, last, league, x.pays ? 'Yes' : 'No', entry?.build ? 'Yes' : 'No', signedUpWords(entry?.at),
      kind === 'print' ? STATUS.new : STATUS.changed, emailsJoined(emails, at >= 0 ? rows[at][8] : old?.[8]), signup,
    ];
    const racer = { first, last, league: x.league, pays: Boolean(x.pays), car: typeof x.car === 'number' ? x.car : null };
    if (at >= 0) {
      kept.add(at);
      const r = rows[at];
      // In a change, a row nothing changed in keeps its status (a change elsewhere is not this racer's).
      const same = String(r[1]) === first && String(r[2]) === last && String(r[3]) === league && String(r[4]) === values[4] && String(r[5]) === values[5];
      if (kind === 'update' && same && !ENDED.includes(r[7])) values[7] = r[7] || STATUS.new;
      updates.push({ index: at, values });
      if (kind === 'print' || String(r[1]) !== first || String(r[2]) !== last || String(r[3]) !== league) pdfs.push(racer);
    } else {
      // A row new in a change: a racer just added (or never written) is "Signed up"; only one whose number changed is "Changed".
      if (typeof x.prev === 'number' ? x.prev === x.car : was < 0) values[7] = STATUS.new;
      appends.push(values);
      pdfs.push(racer);
    }
  }
  if (kind === 'update') {
    rows.forEach((r, index) => {
      if (String(r[9] || '') !== signup || kept.has(index) || ENDED.includes(r[7])) return;
      if (unknown === 'any' || (unknown && String(r[0]) === 'TBD')) return;   // it may be theirs: never struck off by a guess
      const values = [...r];
      while (values.length < 10) values.push('');
      values[7] = STATUS.removed;
      updates.push({ index, values });
      strike.push(index);
    });
  }
  return { updates, appends, strike, pdfs };
}
