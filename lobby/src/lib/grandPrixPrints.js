// @ts-check
// The leaders' card's print and Drive words for each Grand Prix sign-up (owner 2026-12-11;
// worker/src/gpjobs.js, routes.md 10.33, GET /v1/grandprix/jobs/status). No names: a sign-up is
// shown by its car numbers. Pure.

/**
 * "Printed ✓", "Printed, but 2 race sheets are missing (#3, #50). Print them below." (with no stack printed yet: "2 race sheets are missing ..."; a failed one: "Print failed. 1 race sheet is ..."), "Printing…", "Print: not set up", "Print failed", or '' when nothing was asked.
 * `renamed`: whose name the family changed after the sheet printed: "Printed, then a name changed (#50). Print it again below."
 * `check`: changed by the Worker of before the 2026-12-27 fix after it printed, so nobody knows if every sheet did.
 * @param {{ print?: string, short?: number, missing?: (number | null)[], check?: number, renamed?: (number | null)[], adding?: number } | undefined} st @param {boolean} ready the print token is set
 */
export function printWords(st, ready) {
  const p = st?.print;
  if (st?.adding) return 'Printing…';   // race sheets on their way, a change's too
  if (p !== 'sending' && p !== 'skipped' && st?.short) {
    const whose = st.missing?.length ? ` (${carsWords(st.missing.map((n) => ({ n })))})` : '';
    return `${p === 'sent' ? 'Printed, but ' : p === 'failed' ? 'Print failed. ' : ''}${st.short === 1 ? `1 race sheet is missing${whose}. Print it below.` : `${st.short} race sheets are missing${whose}. Print them below.`}`;
  }
  if (p !== 'failed' && st?.check) return 'Printed, then changed. Check that every race sheet is there.';
  if (p === 'sent' && st?.renamed?.length) {
    const one = st.renamed.length === 1;
    return `Printed, then ${one ? 'a name' : `${st.renamed.length} names`} changed (${carsWords(st.renamed.map((n) => ({ n })))}). Print ${one ? 'it' : 'them'} again below.`;
  }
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
 * One line per sign-up for the card: its cars and the two states.
 * @param {{ signups?: { id: string, cars: { n: number | null }[] }[] }} admin
 * @param {{ ready?: boolean, signups?: Record<string, any> } | null} status
 */
export function statusLines(admin, status) {
  const ready = Boolean(status?.ready);
  return (admin.signups || []).map((s) => {
    const st = status?.signups?.[s.id];
    return { id: s.id, cars: carsWords(s.cars), print: printWords(st, ready), drive: driveWords(st) };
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
