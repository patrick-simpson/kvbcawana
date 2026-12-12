import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createHistoryKey, keyRing, unwrapPrivateKey } from '../../../../shared/cloud-crypto.js';
import { createGrandPrixKey } from '../../../../shared/grandPrixCrypto.js';
import { sealSibling } from '../../../../shared/gpHousehold.js';
import { lockHistory } from '../../lib/historyCrypto.js';
import { saveSyncSession } from '../../lib/syncService.js';
import { GrandPrixNicknames, nicknameRows, rowMatches } from './GrandPrixNicknames.jsx';

// The leaders' Nicknames panel (docs/GRAND-PRIX-HOUSEHOLD-LOOKUP.md section 9): names opened in
// this browser, the accepted nicknames worked out here, a family's own saved with PUT.

configure({ asyncUtilTimeout: 10000 });

vi.mock('../../hooks/useSync.js', async () => {
  const { loadSyncSession: session, syncRequest } = await import('../../lib/syncService.js');
  return {
    useSync: () => ({ signedIn: true, url: 'https://sync.test' }),
    syncAuthed: (path, opts = {}) => syncRequest('https://sync.test', path, { ...opts, session: session() }),
  };
});

const SESSION = 'v1.1.1700000000000.settingspagesettingspagesettings';
const PASS = 'kennebec river';
const PICK_R = 'RRRRRRRRRRRRRRRRRRRRRR';
const PICK_M = 'MMMMMMMMMMMMMMMMMMMMMM';
let history;
let gpKey;
let children;

beforeAll(async () => {
  history = await createHistoryKey(PASS);
  const ring = await keyRing(await unwrapPrivateKey(history.wrapped, PASS, history.pub), history.pub);
  gpKey = await createGrandPrixKey(history.pub, ring);
  children = [
    { pick: PICK_R, sealed: await sealSibling(gpKey.pub, { first: 'Robert', last: 'Quill', age: 9 }), custom: [] },
    { pick: PICK_M, sealed: await sealSibling(gpKey.pub, { first: 'Madison', last: 'Quill', age: 7 }), custom: ['midge'] },
  ];
}, 60000);

afterEach(() => { cleanup(); lockHistory(); vi.unstubAllGlobals(); });

function stub() {
  const sent = [];
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body) : null;
    sent.push({ path: u.pathname, method: init.method || 'GET', body });
    const json = (b, status = 200) => ({ ok: status < 400, status, json: async () => b, text: async () => JSON.stringify(b) });
    if (u.pathname === '/v1/history/key') return json({ pub: history.pub, kid: history.kid, wrapped: history.wrapped, prev: null });
    if (u.pathname === '/v1/grandprix/nicknames' && body) return json({ pick: body.pick, names: body.names.map((n) => n.toLowerCase()) });
    if (u.pathname === '/v1/grandprix/nicknames') return json({ children, max: 6, longest: 20 });
    return json({}, 404);
  }));
  saveSyncSession(SESSION);
  return sent;
}

describe('the Nicknames panel', () => {
  it('rows: the accepted nicknames by the shared rules, the family\'s own apart, the guard applied', () => {
    const rows = nicknameRows([
      { pick: 'a', first: 'Madison', last: 'Smith', custom: ['midge'] },
      { pick: 'b', first: 'Maddie', last: 'Smithers', custom: [] },
    ]);
    expect(rows.map((r) => r.first)).toEqual(['Maddie', 'Madison']);
    const madison = rows[1];
    expect(madison.own).toEqual(['midge']);
    expect(madison.accepted).toContain('maddy');
    expect(madison.accepted).not.toContain('maddie');   // another child's real name, same "smi"
    expect(madison.accepted).not.toContain('midge');
    expect(rowMatches(madison, 'Midg')).toBe(true);
    expect(rowMatches(madison, 'zz')).toBe(false);
  });

  it('opens the names with the passphrase, shows the nicknames and saves a family\'s own', async () => {
    const sent = stub();
    render(<GrandPrixNicknames admin={{ key: { pub: gpKey.pub, kid: gpKey.kid, sealed: gpKey.sealed } }} url="https://sync.test" />);
    expect(screen.queryByText('Robert')).toBeNull();
    fireEvent.change(screen.getByLabelText('Passphrase'), { target: { value: PASS } });
    fireEvent.click(screen.getByRole('button', { name: 'Show the nicknames' }));
    expect(await screen.findByText('Robert')).toBeTruthy();
    expect(screen.getByText(/Also found as .*Bob/)).toBeTruthy();
    expect(screen.getByText('Midge')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('A nickname the family uses for Robert Quill'), { target: { value: 'Bubba' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Add' })[1]);
    await waitFor(() => expect(sent.some((s) => s.method === 'PUT')).toBe(true));
    expect(sent.find((s) => s.method === 'PUT').body).toEqual({ pick: PICK_R, names: ['bubba'] });
    expect(await screen.findByText('Bubba')).toBeTruthy();
    // The passphrase and the names never leave the browser.
    expect(JSON.stringify(sent)).not.toMatch(/kennebec|Robert|Madison/);
  }, 30000);
});
