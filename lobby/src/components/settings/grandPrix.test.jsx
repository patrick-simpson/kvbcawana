import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createHistoryKey, keyRing, unwrapPrivateKey } from '../../../../shared/cloud-crypto.js';
import { GP_SEASON_DEFAULT } from '../../../../shared/grandPrix.js';
import { createGrandPrixKey, newSignupSecrets, openGrandPrixKey, sealForLeaders } from '../../../../shared/grandPrixCrypto.js';
import { lockHistory } from '../../lib/historyCrypto.js';
import { racerRows, rowsCsv, seasonForm, seasonFromForm, stateWords } from '../../lib/grandPrixAdmin.js';
import { saveSyncSession } from '../../lib/syncService.js';
import { GrandPrixCard } from './grandPrix.jsx';

// The leaders' Grand Prix card (docs/GRAND-PRIX-SIGNUP.md): counts without the passphrase, the
// names opened in this browser with it, the CSV, the first set-up, the adults total.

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
let history;
let gpKey;
let signups;

const record = (racers, adults = 0) => ({ v: 1, racers, parent: { name: 'Pat Parent', phone: '(207) 555-0142', email: '=pat@example.org' }, build: true, adults });

beforeAll(async () => {
  history = await createHistoryKey(PASS);
  const ring = await keyRing(await unwrapPrivateKey(history.wrapped, PASS, history.pub), history.pub);
  gpKey = await createGrandPrixKey(history.pub, ring);
  expect(await openGrandPrixKey(ring, gpKey)).not.toBeNull();
  const a = newSignupSecrets();
  const b = newSignupSecrets();
  signups = [
    { id: a.id, cars: [{ n: 1, league: 'junior' }, { n: 2, league: 'senior' }], build: true, adults: 2, at: '2027-01-10T15:00:00.000Z', changedAt: '2027-01-10T15:00:00.000Z', leaders: await sealForLeaders(gpKey.pub, a.id, record([{ first: 'Ada', last: 'Lovelace', age: 6 }, { first: 'Ben', last: 'Lovelace', age: 9 }], 2)) },
    { id: b.id, cars: [{ n: 3, league: 'junior' }], build: false, adults: 1, at: '2027-01-11T15:00:00.000Z', changedAt: '2027-01-11T15:00:00.000Z', leaders: await sealForLeaders(gpKey.pub, b.id, record([{ first: 'Cy', last: 'Other', age: 4 }], 1)) },
  ];
}, 60000);

afterEach(() => { cleanup(); lockHistory(); vi.unstubAllGlobals(); });

function admin({ keyed = true, list = signups } = {}) {
  return {
    season: GP_SEASON_DEFAULT, open: true, rev: 1, state: { open: keyed, why: keyed ? '' : 'not-set-up' },
    key: keyed ? { pub: gpKey.pub, kid: gpKey.kid, sealed: gpKey.sealed } : null,
    mail: { ready: true, from: 'awana@kvbchurch.org' },
    counts: { signups: 2, racers: 3, junior: 2, senior: 1, build: 1, adults: 3, adultFamilies: 2, cancelled: 0 },
    next: 4, purgeAt: '2027-05-20T04:00:00.000Z', signups: list,
  };
}

function stub(answer) {
  const sent = [];
  vi.stubGlobal('fetch', vi.fn(async (url, init = {}) => {
    const u = new URL(url);
    sent.push({ path: u.pathname, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
    const json = (b, status = 200) => ({ ok: status < 400, status, json: async () => b, text: async () => JSON.stringify(b) });
    if (u.pathname === '/v1/grandprix/admin') return json(answer.current);
    if (u.pathname === '/v1/history/key') return json({ pub: history.pub, kid: history.kid, wrapped: history.wrapped, prev: null });
    if (u.pathname === '/v1/grandprix/key') { answer.current = admin(); return json({ pub: 'x', kid: 'y' }, 201); }
    if (u.pathname === '/v1/grandprix/season') { answer.current = { ...answer.current, open: false, state: { open: false, why: 'closed' } }; return json(answer.current); }
    return json({}, 404);
  }));
  saveSyncSession(SESSION);
  return sent;
}

describe('the Grand Prix card', () => {
  it('shows the counts and the adults total without the passphrase, then opens the names with it', async () => {
    stub({ current: admin() });
    render(<GrandPrixCard />);
    expect(await screen.findByText('Adults interested: 3 (2 families; $5 each at check-in). Enough of them decides the special Adult League kits.')).toBeTruthy();
    expect(screen.getByText(/^Open\. Sign-ups close Sat, Mar 6 at 2 PM\./)).toBeTruthy();
    expect(screen.getByText(/Confirmation email: set up/)).toBeTruthy();
    expect(screen.queryByText('Ada Lovelace')).toBeNull();
    fireEvent.change(screen.getByLabelText('Passphrase'), { target: { value: PASS } });
    fireEvent.click(screen.getByRole('button', { name: 'Open the names' }));
    expect(await screen.findByText('Ada Lovelace')).toBeTruthy();
    expect(screen.getByText('Cy Other')).toBeTruthy();
    expect(screen.getByText('3 racers')).toBeTruthy();
    expect(screen.getAllByText('(207) 555-0142').length).toBe(3);
  }, 30000);

  it('first use: "Set up Grand Prix sign-ups" seals a new key to the history key and sends it', async () => {
    const answer = { current: admin({ keyed: false, list: [] }) };
    const sent = stub(answer);
    render(<GrandPrixCard />);
    expect(await screen.findByText(/Not set up yet/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Passphrase'), { target: { value: PASS } });
    fireEvent.click(screen.getByRole('button', { name: 'Set up Grand Prix sign-ups' }));
    await waitFor(() => expect(sent.some((s) => s.path === '/v1/grandprix/key' && s.method === 'PUT')).toBe(true));
    const put = sent.find((s) => s.path === '/v1/grandprix/key').body;
    expect(put.sealed.kind).toBe('grandprix-key');
    expect(JSON.stringify(put)).not.toContain('"d":');
    expect(await screen.findByRole('button', { name: 'Pause sign-ups' })).toBeTruthy();
  }, 30000);

  it('pauses sign-ups', async () => {
    const sent = stub({ current: admin() });
    render(<GrandPrixCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Pause sign-ups' }));
    expect(await screen.findByRole('button', { name: 'Open sign-ups' })).toBeTruthy();
    expect(sent.find((s) => s.path === '/v1/grandprix/season').body).toEqual({ open: false });
  });
});

describe('the card’s pure part', () => {
  it('one row per racer by car, a sealed copy that did not open still listed, the CSV defused', () => {
    const a = admin();
    const opened = new Map([[signups[0].id, record([{ first: 'Ada', last: 'Lovelace', age: 6 }, { first: 'Ben', last: 'Lovelace', age: 9 }], 2)]]);
    const rows = racerRows(a, opened);
    expect(rows.map((r) => [r.car, r.first, r.league])).toEqual([[1, 'Ada', 'Junior'], [2, 'Ben', 'Senior'], [3, '(sealed)', 'Junior']]);
    const csv = rowsCsv(rows);
    expect(csv.split('\r\n')[0]).toBe('Car,First name,Last name,Age,League,Parent,Phone,Email,Build day,Adults interested,Signed up');
    expect(csv).toContain("'=pat@example.org");
    expect(csv).toContain('1,Ada,Lovelace,6,Junior,Pat Parent,(207) 555-0142');
  });

  it('the season editor round-trips, and the state is in words', () => {
    expect(seasonFromForm(seasonForm(GP_SEASON_DEFAULT))).toEqual({
      build: { ...GP_SEASON_DEFAULT.build }, checkin: { ...GP_SEASON_DEFAULT.checkin }, race: { ...GP_SEASON_DEFAULT.race },
      leagues: [{ id: 'junior', min: 2, max: 7 }, { id: 'senior', min: 8, max: 13 }], closes: { ...GP_SEASON_DEFAULT.closes },
    });
    expect(stateWords({ season: GP_SEASON_DEFAULT, state: { why: 'deadline' } })).toMatch(/^Closed/);
    expect(stateWords({ season: GP_SEASON_DEFAULT, state: { why: 'not-set-up' } })).toMatch(/open soon/);
  });
});
