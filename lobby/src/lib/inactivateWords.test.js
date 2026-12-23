import { describe, expect, it } from 'vitest';
import { dayWords, inactivateButtonWords, lastSeenWords, queueWords, skippedWords } from './inactivateWords.js';

describe('the inactivate card words', () => {
  it('days and last nights', () => {
    expect(dayWords('2026-10-07')).toBe('Oct 7, 2026');
    expect(dayWords('bad')).toBe('');
    expect(lastSeenWords({ club: 'Sparks', lastSeen: '2026-10-07' })).toBe('Sparks · last came Oct 7, 2026');
    expect(lastSeenWords({ club: 'T&T', lastSeen: null })).toBe('T&T · not in our check-in records');
  });
  it('the queue, plainly, and that nothing is changed while the step is off', () => {
    expect(queueWords({ waiting: 0, done: 0, problems: 0 })).toBe('Nobody is waiting to be inactivated.');
    expect(queueWords({ waiting: 3, done: 0, problems: 0, writes: 'off' })).toMatch(/^3 waiting\. The registration system is not changed yet/);
    expect(queueWords({ waiting: 3, done: 5, problems: 1, writes: 'on' })).toBe('3 waiting · 5 inactivated · 1 need a look in the registration system. A few each morning at 5, never Wednesday or Sunday.');
  });
  it('the button asks twice', () => {
    expect(skippedWords(0)).toBe('');
    expect(skippedWords(undefined)).toBe('');
    expect(skippedWords(1)).toBe('1 child was left off: they have come since that date, or are no longer on the active list.');
    expect(skippedWords(2)).toMatch(/^2 children were left off:/);
    expect(inactivateButtonWords(0, false)).toBe('Tick at least one child');
    expect(inactivateButtonWords(1, false)).toBe('Inactivate 1 child');
    expect(inactivateButtonWords(4, true)).toBe('Tap again to inactivate 4 children');
  });
});
