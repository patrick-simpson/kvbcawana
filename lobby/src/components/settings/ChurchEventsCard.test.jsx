import { afterEach, describe, it, expect, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CHURCH_EVENTS_SEED, addDays } from '../../../../shared/churchEvents.js';
import { localDateStr } from '../../lib/calendarLogic.js';

// The card talks to the Worker through workerClient.js; here a stand-in list.
const world = vi.hoisted(() => ({ puts: /** @type {any[]} */ ([]), doc: /** @type {any} */ (null) }));
vi.mock('../../lib/workerClient.js', async (importOriginal) => ({
  ...(await importOriginal()),
  getChurchEvents: async () => ({ ok: true, status: 200, body: world.doc, message: '' }),
  putChurchEvents: async (events, baseRev) => { world.puts.push({ events, baseRev }); return { ok: true, status: 200, body: { ...world.doc, events }, message: '' }; },
  putChurchEventsChoice: async (choice, baseRev) => {
    world.puts.push({ ...choice, baseRev });
    world.doc = { ...world.doc, ...choice, rev: world.doc.rev + 1 };
    return { ok: true, status: 200, body: world.doc, message: '' };
  },
}));

const {
  default: ChurchEventsCard, LAYOUT_CHOICES, LOOK_CHOICES, countWords, eventLine, formProblem, onTvWords, photoEventReady, queuedWords, windowFromText,
} = await import('./ChurchEventsCard.jsx');

afterEach(() => { cleanup(); world.puts = []; world.doc = null; });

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
  it('says what the TV shows within its window, and marks queued events quietly (owner 2026-12-09)', () => {
    expect(onTvWords(CHURCH_EVENTS_SEED, '2026-12-02', 31)).toBe('The TV shows the next 6 events (up to 6) happening in the next 31 days, in turn with the other promos.');
    expect(onTvWords(CHURCH_EVENTS_SEED, '2026-11-01', 31)).toBe('Nothing is happening in the next 31 days, so the TV leaves this screen out.');
    expect(onTvWords(CHURCH_EVENTS_SEED, '2026-12-23', 1)).toMatch(/next event \(up to 6\) happening in the next day,/);
    expect(queuedWords({ date: '2027-02-19' }, '2026-12-09', 31)).toBe('Queued · on the TV from Jan 19');
    expect(queuedWords({ date: '2027-01-09' }, '2026-12-09', 31)).toBe('');
    expect(queuedWords({ date: '2026-12-01' }, '2026-12-09', 31)).toBe('');
  });
  it('reads the days box: whole numbers 1 to 365 only', () => {
    expect(windowFromText(' 45 ')).toEqual({ days: 45, problem: '' });
    expect(windowFromText('365').days).toBe(365);
    for (const bad of ['0', '366', '2.5', '', 'ten', '-3']) expect(windowFromText(bad).days).toBeNull();
    expect(windowFromText('0').problem).toBe('Days ahead must be a whole number from 1 to 365.');
  });
});

describe('Church events card: the days ahead', () => {
  const today = localDateStr(new Date());
  const doc = () => ({
    rev: 3, layout: 'spotlight', look: 'auto', windowDays: 31,
    events: [
      { id: 'n', date: addDays(today, 3), title: 'Soon' },
      { id: 'f', date: addDays(today, 40), title: 'Later' },
    ],
  });

  it('shows the setting, marks the event outside the window, and saves a new number when the box is left', async () => {
    world.doc = doc();
    render(<ChurchEventsCard />);
    const box = /** @type {HTMLInputElement} */ (await screen.findByLabelText(/Show events happening in the next/));
    expect(box.value).toBe('31');
    const queued = document.querySelectorAll('[data-queued]');
    expect(queued).toHaveLength(1);
    expect(queued[0].closest('li')?.textContent).toMatch(/Later/);
    expect(queued[0].textContent).toMatch(/^Queued · on the TV from /);
    fireEvent.change(box, { target: { value: '45' } });
    expect(world.puts).toEqual([]);
    fireEvent.blur(box);
    await waitFor(() => expect(world.puts).toEqual([{ windowDays: 45, baseRev: 3 }]));
    await waitFor(() => expect(document.querySelectorAll('[data-queued]')).toHaveLength(0));
    expect(screen.getByText(/next 45 days/, { selector: '[data-church-events-status]' })).toBeTruthy();
  });

  it('refuses a number out of range without saving, and leaves an unchanged one alone', async () => {
    world.doc = doc();
    render(<ChurchEventsCard />);
    const box = await screen.findByLabelText(/Show events happening in the next/);
    fireEvent.change(box, { target: { value: '400' } });
    fireEvent.blur(box);
    expect(await screen.findByText('Days ahead must be a whole number from 1 to 365.')).toBeTruthy();
    fireEvent.change(box, { target: { value: '31' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await new Promise((r) => setTimeout(r, 20));
    expect(world.puts).toEqual([]);
  });
});
