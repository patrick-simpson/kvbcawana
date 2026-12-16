import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import GrandPrixNewEmails, { rowWords } from './GrandPrixNewEmails.jsx';

// "New emails to add" (worker/src/gpemails.js, routes.md 10.34): the list, Add with the switch
// off (a link to the registration system, then Done), Not now.

const calls = [];
let answers = {};
vi.mock('../../hooks/useSync.js', () => ({
  syncAuthed: async (path, opts = {}) => {
    calls.push({ path, method: opts.method || 'GET' });
    const a = answers[`${opts.method || 'GET'} ${path}`];
    return a ? { ok: true, status: 200, body: a } : { ok: false, status: 404, body: { error: 'No such email.' } };
  },
}));

const ITEM = { id: 'aaaaaaaaaaaaaaaa', at: '2027-01-09T18:00:00.000Z', signup: 's', state: 'pending', email: 'newdad@example.org', onFile: ['mad···@gmail.com'], family: null, familyMask: 'M···n Q···r' };

afterEach(() => { cleanup(); calls.length = 0; answers = {}; });

describe('GrandPrixNewEmails', () => {
  it('lists the email and, switch off, Add gives the the registration system link and then Done', async () => {
    answers['GET /v1/grandprix/new-emails'] = { writes: 'off', max: 200, items: [ITEM] };
    answers[`POST /v1/grandprix/new-emails/${ITEM.id}/add`] = { mode: 'manual', why: 'off', email: ITEM.email, link: 'https://kvbchurch.twotimtwo.com/household/update/555', exact: true };
    answers[`POST /v1/grandprix/new-emails/${ITEM.id}/done`] = { ok: true };
    render(<GrandPrixNewEmails />);
    expect(await screen.findByText('newdad@example.org')).toBeTruthy();
    expect(screen.getByText('M···n Q···r')).toBeTruthy();
    fireEvent.click(screen.getByText('Add to the registration system'));
    const a = await screen.findByText('Open the family in the registration system');
    expect(a.getAttribute('href')).toBe('https://kvbchurch.twotimtwo.com/household/update/555');
    fireEvent.click(screen.getByText('Done'));
    await waitFor(() => expect(screen.queryByText('newdad@example.org')).toBeNull());
    expect(calls.map((c) => `${c.method} ${c.path}`)).toContain(`POST /v1/grandprix/new-emails/${ITEM.id}/done`);
  });

  it('Not now dismisses it', async () => {
    answers['GET /v1/grandprix/new-emails'] = { writes: 'off', items: [ITEM] };
    answers[`POST /v1/grandprix/new-emails/${ITEM.id}/dismiss`] = { ok: true };
    render(<GrandPrixNewEmails />);
    fireEvent.click(await screen.findByText('Not now'));
    await waitFor(() => expect(screen.getByText('None waiting.')).toBeTruthy());
  });

  it('says plainly when the address was typed by the person signing up, never confirmed by the family (IP-20261216-02)', async () => {
    answers['GET /v1/grandprix/new-emails'] = { writes: 'off', items: [{ ...ITEM, typedBy: 'signup' }] };
    render(<GrandPrixNewEmails />);
    expect(await screen.findByText('Typed by the person signing up. The family has not confirmed it.')).toBeTruthy();
  });

  it('says what each answer means', () => {
    expect(rowWords(ITEM, { mode: 'on', outcome: 'added' })).toBe('Added in the registration system.');
    expect(rowWords(ITEM, { mode: 'on', outcome: 'refused', error: 'no-room' })).toMatch(/full/);
    expect(rowWords({ ...ITEM, state: 'unsure' }, null)).toMatch(/Not sure/);
    expect(rowWords(ITEM, { mode: 'manual', why: 'club-night' })).toMatch(/club night/);
    expect(rowWords(ITEM, null)).toBe('');
  });
});
