import { describe, it, expect } from 'vitest';
import { LAYOUT_CHOICES, LOOK_CHOICES, countWords, eventLine, formProblem, onTvWords, photoEventReady } from './ChurchEventsCard.jsx';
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
  it('counts letters, and too long waits for a shorter version (never cut)', () => {
    expect(countWords('Christmas Concert', 'title')).toEqual({ text: '17 / 50', over: false });
    expect(countWords('x'.repeat(121), 'blurb')).toEqual({ text: '121 / 120', over: true });
    expect(formProblem({ ...blank, date: '2026-12-20', title: 'Concert', blurb: 'x'.repeat(121) }))
      .toBe('The line about it is too long (121 / 120 letters). Shorten it, or tap Suggest wording.');
  });
  it('offers the spotlight first (the default), then one at a time, then all on one screen', () => {
    expect(LAYOUT_CHOICES.map((c) => c.layout)).toEqual(['spotlight', 'one', 'list']);
  });
  it('offers Automatic first (the default), then Plain and Christmas', () => {
    expect(LOOK_CHOICES.map((c) => c.look)).toEqual(['auto', 'plain', 'christmas']);
  });
  it('an event read from a photo is ready only with a date, a name and everything fitting', () => {
    expect(photoEventReady({ date: '2026-12-20', title: 'Christmas Concert', blurb: 'By The Hyssongs.' })).toBe(true);
    expect(photoEventReady({ date: '', title: 'Christmas Concert' })).toBe(false);
    expect(photoEventReady({ date: '2026-12-20', title: 'Concert', blurb: 'x'.repeat(121) })).toBe(false);
  });
  it('says what the TV shows', () => {
    expect(onTvWords(CHURCH_EVENTS_SEED, '2026-12-02')).toMatch(/next 6 events/);
    expect(onTvWords(CHURCH_EVENTS_SEED, '2026-12-31')).toMatch(/next event \(/);
    expect(onTvWords(CHURCH_EVENTS_SEED, '2027-02-01')).toMatch(/leaves this screen out/);
  });
});
