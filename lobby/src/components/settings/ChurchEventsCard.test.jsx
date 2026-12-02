import { describe, it, expect } from 'vitest';
import { LAYOUT_CHOICES, LOOK_CHOICES, eventLine, formProblem, onTvWords } from './ChurchEventsCard.jsx';
import { CHURCH_EVENTS_SEED } from '../../../../shared/churchEvents.js';

const blank = { id: '', date: '', time: '', title: '', where: '', blurb: '' };

describe('Church events card words', () => {
  it('names each event by its day', () => {
    expect(eventLine({ date: '2026-12-20', time: '11 AM' })).toBe('Sun Dec 20, 11 AM');
    expect(eventLine({ date: '2026-12-31' })).toBe('Thu Dec 31');
  });
  it('needs a date and a name', () => {
    expect(formProblem({ ...blank, title: 'X' })).toBe('Pick the date.');
    expect(formProblem({ ...blank, date: '2026-12-20', title: ' ' })).toBe('Give it a name.');
    expect(formProblem({ ...blank, date: '2026-12-20', title: 'Concert' })).toBe('');
  });
  it('offers the spotlight first (the default), then one at a time, then all on one screen', () => {
    expect(LAYOUT_CHOICES.map((c) => c.layout)).toEqual(['spotlight', 'one', 'list']);
  });
  it('offers Automatic first (the default), then Plain and Christmas', () => {
    expect(LOOK_CHOICES.map((c) => c.look)).toEqual(['auto', 'plain', 'christmas']);
  });
  it('says what the TV shows', () => {
    expect(onTvWords(CHURCH_EVENTS_SEED, '2026-12-02')).toMatch(/next 6 events/);
    expect(onTvWords(CHURCH_EVENTS_SEED, '2026-12-31')).toMatch(/next event \(/);
    expect(onTvWords(CHURCH_EVENTS_SEED, '2027-02-01')).toMatch(/leaves this screen out/);
  });
});
