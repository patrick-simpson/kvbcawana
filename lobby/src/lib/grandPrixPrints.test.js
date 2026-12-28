import { describe, expect, it } from 'vitest';
import { carsWords, driveCopiesWords, driveWords, printWords, statusLines } from './grandPrixPrints.js';

describe('the Grand Prix print and Drive words', () => {
  it('Printed ✓ / not set up / failed, and Saved to Drive ✓', () => {
    expect(printWords({ print: 'sent' }, true)).toBe('Printed ✓');
    expect(printWords({ print: 'sent', short: 1 }, true)).toBe('Printed, but 1 race sheet is missing. Print it below.');
    expect(printWords({ print: 'sent', short: 2 }, true)).toBe('Printed, but 2 race sheets are missing. Print them below.');
    // Race sheets a change added: on their way, and missing with no stack printed yet.
    expect(printWords({ print: 'sent', short: 1, adding: 1 }, true)).toBe('Printing…');
    expect(printWords({ short: 2 }, true)).toBe('2 race sheets are missing. Print them below.');
    expect(printWords({ print: 'none', short: 1 }, true)).toBe('1 race sheet is missing. Print it below.');
    // After a first stack that failed: the added one on its way, and whose sheets are missing.
    expect(printWords({ print: 'failed', short: 1, adding: 1 }, true)).toBe('Printing…');
    expect(printWords({ print: 'failed', short: 2, missing: [1, null] }, true)).toBe('Print failed. 2 race sheets are missing (#1, At check-in). Print them below.');
    expect(printWords({ print: 'sent', short: 1, missing: [2] }, true)).toBe('Printed, but 1 race sheet is missing (#2). Print it below.');
    // Changed after it printed, before anybody kept which sheets did.
    expect(printWords({ print: 'sent', check: 3 }, true)).toBe('Printed, then changed. Check that every race sheet is there.');
    // A name changed after its sheet printed: the paper has the old one. A missing sheet is said first.
    expect(printWords({ print: 'sent', renamed: [50] }, true)).toBe('Printed, then a name changed (#50). Print it again below.');
    expect(printWords({ print: 'sent', renamed: [50, null] }, true)).toBe('Printed, then 2 names changed (#50, At check-in). Print them again below.');
    expect(printWords({ print: 'sent', short: 1, missing: [2], renamed: [50] }, true)).toBe('Printed, but 1 race sheet is missing (#2). Print it below.');
    expect(printWords({ print: 'failed' }, true)).toBe('Print failed');
    expect(printWords({ print: 'skipped' }, true)).toBe('Print: not set up');
    expect(printWords(undefined, false)).toBe('Print: not set up');
    expect(printWords(undefined, true)).toBe('');
    expect(printWords({ print: 'sending' }, true)).toBe('Printing…');
    expect(driveWords({ drive: 'saved' })).toBe('Saved to Drive ✓');
    expect(driveWords({ drive: 'skipped' })).toBe('Drive: not set up');
    expect(driveWords({ drive: 'failed' })).toBe('Drive failed');
    expect(driveWords({})).toBe('');
  });

  it('one line per sign-up, by car numbers, never a name', () => {
    const admin = { signups: [{ id: 'a', cars: [{ n: 12 }, { n: null }] }, { id: 'b', cars: [{ n: 50 }] }] };
    const lines = statusLines(admin, { ready: true, signups: { a: { print: 'sent', drive: 'saved' } } });
    expect(lines).toEqual([
      { id: 'a', cars: '#12, At check-in', print: 'Printed ✓', drive: 'Saved to Drive ✓' },
      { id: 'b', cars: '#50', print: '', drive: '' },
    ]);
    expect(carsWords([])).toBe('');
  });

  it('the Drive copies: when they will be deleted, and when they were', () => {
    expect(driveCopiesWords({ state: 'kept', deleteOn: '2027-05-20T04:00:00.000Z', deletedAt: null })).toBe('Drive copies: will be deleted on Thu, May 20, 2027');
    expect(driveCopiesWords({ state: 'done', deleteOn: '2027-05-20T04:00:00.000Z', deletedAt: '2027-05-20T10:23:00.000Z' })).toBe('Drive copies deleted Thu, May 20, 2027');
    expect(driveCopiesWords({ state: 'sending' })).toBe('Drive copies: being deleted');
    expect(driveCopiesWords(null)).toBe('');
  });
});
