import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { GrandPrixPrints } from './grandPrixPrints.jsx';

// "Print race sheets downstairs" from a list that is old by now: a name may have changed since, and the Worker
// does not count the sheet of a racer without a number, so the sign-ups are read again after the print and the leader is told.

const h = vi.hoisted(() => ({ fresh: /** @type {any} */ (null), printed: /** @type {any[]} */ ([]) }));
vi.mock('../../hooks/useSync.js', () => ({ syncAuthed: async (/** @type {string} */ path) => (path.endsWith('/admin') ? { ok: true, status: 200, body: h.fresh } : { ok: true, status: 200, body: { ready: true, signups: {} } }) }));
vi.mock('../../../../shared/gpPrintJob.js', () => ({ gpLeaderPrint: async (/** @type {any} */ o) => { h.printed.push(o.racers); return 'sent'; } }));

afterEach(() => { cleanup(); h.printed.length = 0; });

const admin = (/** @type {string} */ changedAt) => ({ season: {}, signups: [{ id: 'S', changedAt, cars: [{ n: 1, league: 'junior' }, { n: null, league: 'junior' }] }] });
const rowsOf = (/** @type {any} */ a) => a.signups[0].cars.map((/** @type {any} */ c, /** @type {number} */ i) => ({ first: i ? 'Jo' : 'Zebulon', last: 'Racewell', leagueId: c.league, car: c.n, signup: 'S', i, changedAt: a.signups[0].changedAt }));
function Card() {
  const [a, setA] = useState(admin('one'));
  return <GrandPrixPrints admin={a} rows={rowsOf(a)} loadKit={async () => ({})} onAdmin={setA} />;
}
const print = async (/** @type {RegExp[]} */ who) => {
  render(<Card />);
  for (const w of who) fireEvent.click(screen.getByLabelText(w));
  fireEvent.click(screen.getByRole('button', { name: /^Print race sheets downstairs/ }));
  await waitFor(() => expect(h.printed).toHaveLength(1));
  await waitFor(() => expect(screen.queryByText('Sending…')).toBeNull());   // the sign-ups read again too
};

describe('a leader\u2019s print', () => {
  it('of a racer without a number after the family changed the sign-up: the leader hears it, and the next print has the new list', async () => {
    h.fresh = admin('two');
    await print([/At check-in Jo/]);
    expect(await screen.findByText('Sent to the downstairs printer. The list has changed since you opened it. Check it before you print again.')).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/At check-in Jo/));
    fireEvent.click(screen.getByRole('button', { name: 'Print race sheets downstairs (1)' }));
    await waitFor(() => expect(h.printed).toHaveLength(2));
    expect(h.printed.map((r) => r[0].at)).toEqual(['one', 'two']);
  });

  it('nothing changed: just sent', async () => {
    h.fresh = admin('one');
    await print([/#1 Zebulon/, /At check-in Jo/]);
    expect(await screen.findByText('Sent to the downstairs printer.')).toBeTruthy();
  });

  it('of a racer known by their number too: the sheet may have the name from before the change', async () => {
    h.fresh = admin('two');
    await print([/#1 Zebulon/]);
    expect(await screen.findByText('Sent to the downstairs printer. The list has changed since you opened it. Check it before you print again.')).toBeTruthy();
  });

  it('a tick does not move to another racer when the list changes under it', async () => {
    const { rerender } = render(<GrandPrixPrints admin={admin('one')} rows={rowsOf(admin('one'))} loadKit={async () => ({})} />);
    fireEvent.click(screen.getByLabelText(/#1 Zebulon/));
    rerender(<GrandPrixPrints admin={admin('two')} rows={rowsOf(admin('two')).reverse()} loadKit={async () => ({})} />);
    expect(screen.getAllByRole('checkbox').some((c) => /** @type {HTMLInputElement} */ (c).checked)).toBe(false);
  });
});
