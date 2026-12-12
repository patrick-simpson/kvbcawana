import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { GpReminders } from './GpReminders.jsx';

// The build-day reminder line for the leaders' Grand Prix card (worker/src/gpreminder.js).

const calls = [];
let answers = {};
vi.mock('../../hooks/useSync.js', () => ({
  syncAuthed: async (path, opts = {}) => { calls.push({ path, opts }); return answers[path]; },
}));

afterEach(() => { cleanup(); calls.length = 0; });

describe('GpReminders', () => {
  it('shows the waiting count and time, and sends a test', async () => {
    answers = {
      '/v1/grandprix/reminders': { ok: true, status: 200, body: { words: 'Build-day reminders: 3 waiting, sends Sat, Feb 27 at 10 AM', mail: true } },
      '/v1/grandprix/reminders/test': { ok: true, status: 200, body: { ok: true, to: 'awana@kvbchurch.org' } },
    };
    render(<GpReminders />);
    expect(await screen.findByText('Build-day reminders: 3 waiting, sends Sat, Feb 27 at 10 AM')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Send a build-day test to me' }));
    await waitFor(() => expect(screen.getByText('Sent to awana@kvbchurch.org.')).toBeTruthy());
    expect(calls.at(-1)).toMatchObject({ path: '/v1/grandprix/reminders/test', opts: { method: 'POST', body: { kind: 'build' } } });
  });

  it('shows the race-week line beside it, with its own test (owner 2026-12-12)', async () => {
    answers = {
      '/v1/grandprix/reminders': { ok: true, status: 200, body: { words: 'Build-day reminders: 3 waiting, sends Sat, Feb 27 at 10 AM', mail: true,
        race: { words: 'Race-week reminders: 9 waiting, sends Sat, March 13th at 10 a.m.' } } },
      '/v1/grandprix/reminders/test': { ok: true, status: 200, body: { ok: true, to: 'awana@kvbchurch.org' } },
    };
    render(<GpReminders />);
    expect(await screen.findByText('Race-week reminders: 9 waiting, sends Sat, March 13th at 10 a.m.')).toBeTruthy();
    const btn = screen.getByRole('button', { name: 'Send a race-week test to me' });
    expect(btn.textContent).toBe('Send a test to me');
    fireEvent.click(btn);
    await waitFor(() => expect(screen.getByText('Sent to awana@kvbchurch.org.')).toBeTruthy());
    expect(calls.at(-1)).toMatchObject({ path: '/v1/grandprix/reminders/test', opts: { method: 'POST', body: { kind: 'race' } } });
    expect(document.body.textContent).not.toContain(' · ');
  });

  it('shows nothing when the route cannot be read', async () => {
    answers = { '/v1/grandprix/reminders': { ok: false, status: 0, body: null } };
    const { container } = render(<GpReminders />);
    await waitFor(() => expect(calls.length).toBe(1));
    expect(container.textContent).toBe('');
  });
});
