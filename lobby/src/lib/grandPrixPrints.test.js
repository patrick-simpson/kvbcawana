import { describe, expect, it } from 'vitest';
import { carsWords, driveWords, printWords, statusLines } from './grandPrixPrints.js';

describe('the Grand Prix print and Drive words', () => {
  it('Printed ✓ / not set up / failed, and Saved to Drive ✓', () => {
    expect(printWords({ print: 'sent' }, true)).toBe('Printed ✓');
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
});
