import { describe, expect, it } from 'vitest';
import { carsWords, driveCopiesWords, driveWords, printWords, sheetWords, statusLines } from './grandPrixPrints.js';

describe('the Grand Prix print and Drive words', () => {
  it('Printed ✓ / not set up / failed, and Saved to Drive ✓', () => {
    expect(printWords({ print: 'sent' }, true)).toBe('Printed ✓');
    expect(printWords({ print: 'sent', short: 1 }, true)).toBe('Printed, but 1 race sheet is missing. Print it below.');
    expect(printWords({ print: 'sent', short: 2 }, true)).toBe('Printed, but 2 race sheets are missing. Print them below.');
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
    const lines = statusLines(admin, { ready: true, signups: { a: { print: 'sent', drive: 'saved', cars: [12, null], printedAt: 5 } } });
    expect(lines).toEqual([
      { id: 'a', cars: '#12, At check-in', print: 'Printed ✓', drive: 'Saved to Drive ✓' },
      { id: 'b', cars: '#50', print: 'Not printed yet', drive: '' },
    ]);
    expect(carsWords([])).toBe('');
  });

  it('names the race sheets that never printed: a racer added later, a new number, a stack that never came', () => {
    const T = Date.parse('2027-01-10T15:00:00Z');
    const printed = { print: 'sent', cars: [1, 50], printedAt: T };
    const s = (ns, changedAt = '2027-01-10T14:59:00.000Z') => ({ cars: ns.map((n) => ({ n })), changedAt });
    const later = '2027-01-12T15:00:00.000Z';
    expect(sheetWords(s([1, 50]), printed, true)).toBe('Printed ✓');
    expect(sheetWords(s([1, 50, 2], later), printed, true)).toBe('#2 not printed yet');
    expect(sheetWords(s([51], later), printed, true)).toBe('#51 not printed yet');
    // The leader prints the added one: that says so. A change after it (a name) is said too.
    expect(sheetWords(s([1, 50, 2]), printed, true, { 2: T + 1 })).toBe('Printed ✓');
    expect(sheetWords(s([1, 50], later), printed, true)).toBe('Printed ✓, changed since');
    expect(sheetWords(s([1], later), printed, true, { 1: Date.parse(later) + 1 })).toBe('Printed ✓');
    // Never printed by itself (too many that day, or the page closed too soon), or it failed.
    expect(sheetWords(s([3]), undefined, true)).toBe('Not printed yet');
    expect(sheetWords(s([3]), { print: 'failed', cars: [3], printedAt: T }, true)).toBe('Print failed');
    expect(sheetWords(s([3]), { print: 'failed', cars: [3], printedAt: T }, true, { 3: T })).toBe('Printed ✓');
    expect(sheetWords(s([3]), undefined, false)).toBe('Print: not set up');
    // No number yet: counted. Printed before the job said which cars: as before.
    expect(sheetWords(s([1, null]), { ...printed, cars: [1, null] }, true)).toBe('Printed ✓');
    expect(sheetWords(s([1, null, null]), { ...printed, cars: [1, null] }, true)).toBe('At check-in not printed yet');
    expect(sheetWords(s([1, 2], later), { print: 'sent' }, true)).toBe('Printed ✓');
    // ... and never a bare tick where the Worker counted a sheet left out (brothers and sisters until 2026-12-27).
    expect(sheetWords(s([1, 50]), { print: 'sent', short: 1 }, true)).toBe('Printed, but 1 race sheet is missing. Print it below.');
    expect(sheetWords(s([1, 50]), { ...printed, cars: [1], short: 1 }, true)).toBe('#50 not printed yet');
    expect(sheetWords(s([1]), { ...printed, print: 'sending' }, true)).toBe('Printing…');
  });

  it('the Drive copies: when they will be deleted, and when they were', () => {
    expect(driveCopiesWords({ state: 'kept', deleteOn: '2027-05-20T04:00:00.000Z', deletedAt: null })).toBe('Drive copies: will be deleted on Thu, May 20, 2027');
    expect(driveCopiesWords({ state: 'done', deleteOn: '2027-05-20T04:00:00.000Z', deletedAt: '2027-05-20T10:23:00.000Z' })).toBe('Drive copies deleted Thu, May 20, 2027');
    expect(driveCopiesWords({ state: 'sending' })).toBe('Drive copies: being deleted');
    expect(driveCopiesWords(null)).toBe('');
  });
});
