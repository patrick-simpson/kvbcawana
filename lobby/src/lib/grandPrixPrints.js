// @ts-check
// The leaders' card's print and Drive words for each Grand Prix sign-up (owner 2026-12-11;
// worker/src/gpjobs.js, routes.md 10.33, GET /v1/grandprix/jobs/status). No names: a sign-up is
// shown by its car numbers. Pure.

/**
 * "Printed ✓", "Printed, but 2 race sheets are missing. Print them below.", "Printing…", "Print: not set up", "Print failed", or '' when nothing was asked.
 * @param {{ print?: string, short?: number } | undefined} st @param {boolean} ready the print token is set
 */
export function printWords(st, ready) {
  const p = st?.print;
  if (p === 'sent' && st?.short) return st.short === 1 ? 'Printed, but 1 race sheet is missing. Print it below.' : `Printed, but ${st.short} race sheets are missing. Print them below.`;
  if (p === 'sent') return 'Printed ✓';
  if (p === 'sending') return 'Printing…';
  if (p === 'failed') return 'Print failed';
  if (p === 'skipped' || !ready) return 'Print: not set up';
  return '';
}

/** "Saved to Drive ✓", "Drive: not set up", "Drive failed", or ''. @param {{ drive?: string } | undefined} st */
export function driveWords(st) {
  const d = st?.drive;
  if (d === 'saved') return 'Saved to Drive ✓';
  if (d === 'skipped') return 'Drive: not set up';
  if (d === 'failed') return 'Drive failed';
  return '';
}

/** "#12, #50" (or "At check-in") for a sign-up's cars. @param {{ n: number | null }[]} cars */
export function carsWords(cars) {
  return (cars || []).map((c) => (typeof c.n === 'number' ? `#${c.n}` : 'At check-in')).join(', ');
}

/**
 * The race sheets of one sign-up. Its stack prints once, by itself; a racer added or given a new
 * number later is not in it, and no family has a copy of its own (owner 2026-12-27), so the card
 * names what is missing: "#50 not printed yet", "Not printed yet". A sheet a leader prints counts.
 * "Printed ✓, changed since": the sign-up was changed after its sheets came out (a name, perhaps).
 * @param {{ cars: { n: number | null }[], changedAt?: string }} signup
 * @param {{ print?: string, cars?: (number | null)[], printedAt?: number } | undefined} st
 * @param {boolean} ready @param {Record<string, number>} [sheets] when a leader printed a car's sheet
 */
export function sheetWords(signup, st, ready, sheets = {}) {
  const words = printWords(st, ready);
  const own = st?.print === 'sent';
  // Still printing, or printed before the job said which cars it held: then the Worker has counted
  // what was left out (`short`, gpjobs.js repair), and printWords says so.
  if (st?.print === 'sending' || (own && !Array.isArray(st?.cars))) return words;
  const stack = own ? st?.cars || [] : [];
  const stackAt = own ? st?.printedAt || 0 : 0;
  // Racers whose number is given at check-in are only counted.
  let unnumbered = stack.filter((n) => typeof n !== 'number').length;
  /** @type {number[]} */
  const times = [];
  const missing = (signup.cars || []).filter(({ n }) => {
    const at = typeof n === 'number' ? Math.max(stack.includes(n) ? stackAt : 0, sheets[n] || 0) : (unnumbered -= 1) >= 0 ? stackAt : 0;
    if (at) times.push(at);
    return !at;
  });
  if (!times.length && !own) return words || 'Not printed yet';
  if (missing.length) return `${carsWords(missing)} not printed yet`;
  return Date.parse(signup.changedAt || '') > Math.min(...times) ? 'Printed ✓, changed since' : 'Printed ✓';
}

/**
 * One line per sign-up for the card: its cars and the two states.
 * @param {{ signups?: { id: string, cars: { n: number | null }[], changedAt?: string }[] }} admin
 * @param {{ ready?: boolean, signups?: Record<string, any>, sheets?: Record<string, number> } | null} status
 */
export function statusLines(admin, status) {
  const ready = Boolean(status?.ready);
  return (admin.signups || []).map((s) => {
    const st = status?.signups?.[s.id];
    return { id: s.id, cars: carsWords(s.cars), print: sheetWords(s, st, ready, status?.sheets), drive: driveWords(st) };
  });
}

/** "Tue, May 18, 2027", Eastern. @param {string} iso */
function dayWords(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(d);
}

/**
 * The season's Google Drive copies (the race sheet PDFs, the folder, the spreadsheet): when they
 * go to the Drive trash with the sign-ups, or that they went (gpjobs.js status `drive`).
 * @param {{ state?: string, deleteOn?: string, deletedAt?: string | null } | null | undefined} drive
 */
export function driveCopiesWords(drive) {
  if (!drive) return '';
  if (drive.state === 'done' && drive.deletedAt) return `Drive copies deleted ${dayWords(drive.deletedAt)}`;
  if (drive.state === 'failed') return 'Drive copies: deleting them did not work. Look at the job log.';
  if (drive.state === 'due' || drive.state === 'sending') return 'Drive copies: being deleted';
  return drive.deleteOn ? `Drive copies: will be deleted on ${dayWords(drive.deleteOn)}` : '';
}
