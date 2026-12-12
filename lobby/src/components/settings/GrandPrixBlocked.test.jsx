import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import GrandPrixBlocked, { carsWords } from './GrandPrixBlocked.jsx';

// "Families who said This wasn't me" (worker/src/gpnotme.js, routes.md 10.35): the list, Unblock
// with one inline question, the empty and failed states.

const calls = [];
let answers = {};
vi.mock('../../hooks/useSync.js', () => ({
  syncAuthed: async (path, opts = {}) => {
    calls.push(`${opts.method || 'GET'} ${path}`);
    const a = answers[`${opts.method || 'GET'} ${path}`];
    return a ? { ok: true, status: 200, body: a } : { ok: false, status: 404, body: { reason: 'not-found' } };
  },
}));

const A = { id: 'aaaaaaaaaaaaaaaa', label: 'Q···r family', cars: [12, 14], at: '2027-01-09T18:00:00.000Z' };
const B = { id: 'bbbbbbbbbbbbbbbb', label: 'S···n family', cars: [12, null], at: '2027-01-10T18:00:00.000Z' };

afterEach(() => { cleanup(); calls.length = 0; answers = {}; });

describe('GrandPrixBlocked', () => {
  it('lists each family with its cars and an Eastern date', async () => {
    answers['GET /v1/grandprix/blocked'] = { blocked: [A, B] };
    render(<GrandPrixBlocked />);
    expect(await screen.findByText('Q···r family')).toBeTruthy();
    expect(screen.getByText('S···n family')).toBeTruthy();
    expect(screen.getByText(/Cars 12, 14/)).toBeTruthy();
    expect(screen.getByText(/a car with no number yet/)).toBeTruthy();
    expect(screen.getByText(/Sat, Jan 9/)).toBeTruthy();
    expect(screen.getByText('Their sign-up was cancelled and the form no longer fills in their details.')).toBeTruthy();
  });

  it('asks once, and Yes posts the unblock and removes the row', async () => {
    answers['GET /v1/grandprix/blocked'] = { blocked: [A] };
    answers[`POST /v1/grandprix/blocked/${A.id}/unblock`] = { ok: true };
    render(<GrandPrixBlocked />);
    fireEvent.click(await screen.findByText('Unblock'));
    expect(screen.getByText('Unblock? Their details will fill in again.')).toBeTruthy();
    expect(calls).not.toContain(`POST /v1/grandprix/blocked/${A.id}/unblock`);
    fireEvent.click(screen.getByText('Yes'));
    await waitFor(() => expect(screen.getByText('None so far.')).toBeTruthy());
    expect(calls).toContain(`POST /v1/grandprix/blocked/${A.id}/unblock`);
  });

  it('No keeps the row and sends nothing', async () => {
    answers['GET /v1/grandprix/blocked'] = { blocked: [A] };
    render(<GrandPrixBlocked />);
    fireEvent.click(await screen.findByText('Unblock'));
    fireEvent.click(screen.getByText('No'));
    expect(screen.getByText('Q···r family')).toBeTruthy();
    expect(screen.getByText('Unblock')).toBeTruthy();
    expect(calls).toEqual(['GET /v1/grandprix/blocked']);
  });

  it('says None so far for an empty list and one plain line when the load fails', async () => {
    answers['GET /v1/grandprix/blocked'] = { blocked: [] };
    render(<GrandPrixBlocked />);
    expect(await screen.findByText('None so far.')).toBeTruthy();
    cleanup();
    answers = {};
    render(<GrandPrixBlocked />);
    expect(await screen.findByText('The list could not be read.')).toBeTruthy();
  });

  it('words the cars', () => {
    expect(carsWords([12])).toBe('Car 12');
    expect(carsWords([12, 14])).toBe('Cars 12, 14');
    expect(carsWords([null])).toBe('A car with no number yet');
  });
});
