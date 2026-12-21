import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const seen = vi.hoisted(() => ({ status: /** @type {any} */ (null), asked: /** @type {string[]} */ ([]), saved: /** @type {any[]} */ ([]) }));
vi.mock('../../lib/workerClient.js', () => ({
  getVisits: vi.fn(async () => ({ ok: true, status: 200, body: seen.status })),
  getImportFile: vi.fn(async (night) => { seen.asked.push(night); return { ok: true, status: 200, body: { name: `checkins-${night}-all.csv`, csv: 'x' } }; }),
}));
vi.mock('./grandPrix.jsx', () => ({ downloadText: (csv, name) => seen.saved.push([name, csv]) }));

import VisitsCard from './VisitsCard.jsx';

const RUNS = [
  { id: 'tue:2026-12-15', errors: ['signed-out'] },
  { id: 'upload:2026-12-16', errors: [] },
  { id: 'thu:2026-12-17', errors: [] },
];

describe('the registration system visits card', () => {
  afterEach(cleanup);

  it('says which visits worked and downloads the last club night’s file', async () => {
    seen.status = { on: true, runs: RUNS, owed: [] };
    render(<VisitsCard />);
    expect((await screen.findByText(/Tue, Dec 15/)).textContent).toMatch(/1 part did not work/);
    expect(screen.getByText(/Thu, Dec 17/).textContent).toMatch(/all done/);
    expect(screen.queryByText(/has not gone out/)).toBeNull();
    fireEvent.click(screen.getByText('Download Wed, Dec 16’s check-ins'));
    await waitFor(() => expect(seen.saved).toEqual([['checkins-2026-12-16-all.csv', 'x']]));
    expect(seen.asked).toEqual(['2026-12-16']);
  });

  it('says when a file is still waiting to be emailed, and shows nothing outside batch mode', async () => {
    seen.status = { on: true, runs: RUNS, owed: [{ what: 'late', night: '2026-12-16' }] };
    render(<VisitsCard />);
    await screen.findByText(/The check-in file for Wed, Dec 16 has not gone out by email yet/);
    cleanup();
    seen.status = { on: false, runs: [] };
    const { container } = render(<VisitsCard />);
    await waitFor(() => expect(container.textContent).toBe(''));
  });
});
