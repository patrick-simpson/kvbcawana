// @ts-check
// The leaders' card's print and Drive words for each Grand Prix sign-up (owner 2026-12-11;
// worker/src/gpjobs.js, routes.md 10.33, GET /v1/grandprix/jobs/status). No names: a sign-up is
// shown by its car numbers. Pure.

/**
 * "Printed ✓", "Printing…", "Print: not set up", "Print failed", or '' when nothing was asked.
 * @param {{ print?: string } | undefined} st @param {boolean} ready the print token is set
 */
export function printWords(st, ready) {
  const p = st?.print;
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
