import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';

const calls = [];
vi.mock('../../lib/workerClient.js', () => ({
  getInactivate: vi.fn(async (code) => { calls.push(['status', code]); return code === 'good-owner-code' ? { ok: true, status: 200, body: { waiting: 0, done: 0, problems: 0, writes: 'off', kids: [] } } : { ok: false, status: 403, body: null, message: 'no' }; }),
  getInactivateCandidates: vi.fn(async (since, code) => { calls.push(['list', since, code]); return { ok: true, status: 200, body: { since, recordsFrom: '2026-08-26', kids: [{ id: '664', first: 'Mo', last: 'Able', club: 'Cubbies', lastSeen: null }, { id: '663', first: 'Lu', last: 'Tester', club: 'T&T', lastSeen: '2026-09-02' }] } }; }),
  postInactivate: vi.fn(async (ids, code, since) => { calls.push(['post', ids, code, since]); return { ok: true, status: 200, body: { added: ids.length - 1, skipped: 1 } }; }),
  cancelInactivate: vi.fn(async () => ({ ok: true, status: 200, body: { removed: 1 } })),
}));

import InactivateCard from './InactivateCard.jsx';

describe('the inactivate card (owner 2026-12-17)', () => {
  beforeEach(() => { calls.length = 0; localStorage.clear(); });
  afterEach(cleanup);

  it('asks for the owner code, refuses a wrong one, and never stores it', async () => {
    render(<InactivateCard />);
    fireEvent.change(screen.getByLabelText('Owner’s code'), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByText('Open'));
    await screen.findByText('That is not the owner’s code.');
    expect(JSON.stringify({ ...localStorage })).not.toContain('wrong');
  });

  it('shows the list ticked, lets the owner untick, and asks twice before queuing', async () => {
    render(<InactivateCard />);
    fireEvent.change(screen.getByLabelText('Owner’s code'), { target: { value: 'good-owner-code' } });
    fireEvent.click(screen.getByText('Open'));
    const date = await screen.findByLabelText('Not here since');
    fireEvent.change(date, { target: { value: '2026-10-01' } });
    fireEvent.click(screen.getByText('Show the list'));
    await screen.findByText('Cubbies · not in our check-in records');
    expect(screen.getByText('T&T · last came Sep 2, 2026')).toBeTruthy();
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes.every((b) => b.checked)).toBe(true);
    fireEvent.click(boxes[1]);
    const go = screen.getByText('Inactivate 1 child');
    fireEvent.click(go);
    expect(calls.some((c) => c[0] === 'post')).toBe(false);
    fireEvent.click(screen.getByText('Tap again to inactivate 1 child'));
    await waitFor(() => expect(calls.find((c) => c[0] === 'post')).toEqual(['post', ['664'], 'good-owner-code', '2026-10-01']));   // the date the list was made for (IP-20261223-06)
    await screen.findByText(/^1 child was left off: they have come since that date/);
    expect(JSON.stringify({ ...localStorage })).not.toContain('good-owner-code');
  });
});
