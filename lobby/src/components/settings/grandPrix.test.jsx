import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createHistoryKey, keyRing, unwrapPrivateKey } from '../../../../shared/cloud-crypto.js';
import { GP_SEASON_DEFAULT } from '../../../../shared/grandPrix.js';
import { createGrandPrixKey, newSignupSecrets, openGrandPrixKey, sealForLeaders } from '../../../../shared/grandPrixCrypto.js';
import { sealSibling } from '../../../../shared/gpHousehold.js';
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

// An older record may hold a phone (owner 2026-12-11: no longer asked); the leaders' view never shows it.
const record = (racers) => ({ v: 1, racers, parent: { name: 'Pat Parent', phone: '(207) 555-0142', email: '=pat@example.org' }, build: true });

beforeAll(async () => {
  history = await createHistoryKey(PASS);
  const ring = await keyRing(await unwrapPrivateKey(history.wrapped, PASS, history.pub), history.pub);
  gpKey = await createGrandPrixKey(history.pub, ring);
  expect(await openGrandPrixKey(ring, gpKey)).not.toBeNull();
  const a = newSignupSecrets();
  const b = newSignupSecrets();
  signups = [
    { id: a.id, cars: [{ n: 1, league: 'junior', fee: false }, { n: 2, league: 'senior', fee: false }], build: true, at: '2027-01-10T15:00:00.000Z', changedAt: '2027-01-10T15:00:00.000Z', leaders: await sealForLeaders(gpKey.pub, a.id, record([{ first: 'Ada', last: 'Lovelace', league: 'junior', pays: false }, { first: 'Ben', last: 'Lovelace', league: 'senior', pays: false }])) },
    { id: b.id, cars: [{ n: 3, league: 'junior', fee: false }, { n: 4, league: 'adult', fee: true }, { n: 5, league: 'senior', fee: false }], build: false, at: '2027-01-11T15:00:00.000Z', changedAt: '2027-01-11T15:00:00.000Z', leaders: await sealForLeaders(gpKey.pub, b.id, record([{ first: 'Cy', last: 'Other', league: 'junior', pays: false }, { first: 'Pat', last: 'Other', league: 'adult', pays: true }, { sib: await sealSibling(gpKey.pub, { first: 'Oliver', last: 'Other', age: 11 }), league: 'senior', pays: false, mask: 'O···r Other' }])) },
  ];
}, 60000);

afterEach(() => { cleanup(); lockHistory(); vi.unstubAllGlobals(); });

function admin({ keyed = true, list = signups } = {}) {
  return {
    season: GP_SEASON_DEFAULT, open: true, rev: 1, state: { open: keyed, why: keyed ? '' : 'not-set-up' },
    key: keyed ? { pub: gpKey.pub, kid: gpKey.kid, sealed: gpKey.sealed } : null,
    mail: { ready: true, from: 'awana@kvbchurch.org' },
    counts: { signups: 2, racers: 5, junior: 2, senior: 2, adult: 1, adults: 1, build: 1, cancelled: 0 },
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
    if (u.pathname === '/v1/grandprix/lookup/status') return answer.lookup ? json(answer.lookup) : json({}, 404);
    if (u.pathname === '/v1/history/key') return json({ pub: history.pub, kid: history.kid, wrapped: history.wrapped, prev: null });
    if (u.pathname === '/v1/grandprix/blocked') return answer.blocked ? json({ blocked: answer.blocked }) : json({}, 404);
    if (u.pathname === '/v1/grandprix/lookup/refresh') return json(answer.refresh || { asked: true });
    if (u.pathname === '/v1/grandprix/key') { answer.current = admin(); return json({ pub: 'x', kid: 'y' }, 201); }
    if (u.pathname === '/v1/grandprix/season') { answer.current = { ...answer.current, open: false, state: { open: false, why: 'closed' } }; return json(answer.current); }
    return json({}, 404);
  }));
  saveSyncSession(SESSION);
  return sent;
}

describe('the Grand Prix card', () => {
  it('with no family list yet, says so and reads it from the registration system on a tap (the Olivia Simpkins fix)', async () => {
    const sent = stub({ current: admin(), lookup: { ready: false, index: null, mail: true, open: true, why: '', today: {} } });
    render(<GrandPrixCard />);
    expect(await screen.findByText('Sibling suggestions: off until the family list is read from the registration system. Tap Refresh the family list to read it now.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh the family list' }));
    expect(await screen.findByText('Asked for a fresh list from the registration system. Check back in a minute.')).toBeTruthy();
    expect(sent.some((r) => r.path === '/v1/grandprix/lookup/refresh' && r.method === 'POST')).toBe(true);
  }, 30000);

  it('in batch mode, Refresh the family list says the list updates with Tuesday’s roster (IP-20261216-03)', async () => {
    stub({ current: admin(), lookup: { ready: false, index: null, mail: true, open: true, why: '', today: {} }, refresh: { asked: false, reason: 'batch' } });
    render(<GrandPrixCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh the family list' }));
    expect(await screen.findByText('The family list updates with Tuesday’s roster.')).toBeTruthy();
  }, 30000);

  it('shows the counts and the adults total without the passphrase, then opens the names with it', async () => {
    stub({ current: admin(), lookup: { ready: true, index: { builtAt: '2027-01-10T15:00:00.000Z', children: 42, households: 30 }, mail: false, open: true, why: '', today: { lookups: 3, found: 1, confirms: 1, failed: 0 } } });
    render(<GrandPrixCard />);
    expect(await screen.findByText('Sibling suggestions: on. 42 children on file. Today: 3 looked up, 1 found, 1 emails to families.')).toBeTruthy();
    expect(screen.getByText(/family’s email on file won’t get the confirmation until the club email is set up/)).toBeTruthy();
    expect(await screen.findByText(/^Adults interested: 1\. That’s Adult League racers 19 and up, who each pay \$5 at the check-in desk on a Wednesday night before the race\./)).toBeTruthy();
    expect(screen.getByText(/^Open\. Sign-ups close Sat, Feb 27 at 4 PM\./)).toBeTruthy();
    expect(screen.getByText(/Confirmation emails are sent from awana@kvbchurch\.org/)).toBeTruthy();
    expect(screen.queryByText('Ada Lovelace')).toBeNull();
    fireEvent.change(screen.getByLabelText('Passphrase', { selector: '#gp-pass' }), { target: { value: PASS } });
    fireEvent.click(screen.getByRole('button', { name: 'Open the names' }));
    expect(await screen.findByText('Ada Lovelace')).toBeTruthy();
    expect(screen.getByText('Cy Other')).toBeTruthy();
    expect(screen.getByText('5 racers')).toBeTruthy();
    expect(screen.queryByText('(207) 555-0142')).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Phone' })).toBeNull();
    // A brother picked from the family on file: the leaders see his full name and age.
    expect(screen.getByText('Oliver Other')).toBeTruthy();
    expect(screen.getByText('Pat Other')).toBeTruthy();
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
    const opened = new Map([[signups[0].id, record([{ first: 'Ada', last: 'Lovelace', league: 'junior', pays: false }, { first: 'Ben', last: 'Lovelace', league: 'senior', pays: false }])]]);
    const rows = racerRows(a, opened);
    expect(rows.map((r) => [r.car, r.first, r.league, r.fee])).toEqual([[1, 'Ada', 'Junior', false], [2, 'Ben', 'Senior', false], [3, '(sealed)', 'Junior', false], [4, '(sealed)', 'Adult', true], [5, '(sealed)', 'Senior', false]]);
    expect(rows.slice(0, 2).map((r) => [r.signup, r.i, r.changedAt])).toEqual([[signups[0].id, 0, signups[0].changedAt], [signups[0].id, 1, signups[0].changedAt]]);   // whose sheet a leader prints
    const csv = rowsCsv(rows);
    expect(csv.split('\r\n')[0]).toBe('Car,First name,Last name,Age,League,Pays $5,Parent,Email,Build day,Signed up');
    expect(csv).toContain("'=pat@example.org");
    expect(csv).toContain("1,Ada,Lovelace,,Junior,,Pat Parent,'=pat@example.org");
    expect(csv).not.toContain('555-0142');
  });

  it('the season editor round-trips, and the state is in words', () => {
    expect(seasonFromForm(seasonForm(GP_SEASON_DEFAULT))).toEqual({
      build: { ...GP_SEASON_DEFAULT.build }, checkin: { ...GP_SEASON_DEFAULT.checkin }, race: { ...GP_SEASON_DEFAULT.race },
      leagues: [{ id: 'junior', min: 2, max: 7 }, { id: 'senior', min: 8, max: 13 }, { id: 'adult', min: 14 }], feeAge: 19, closes: { ...GP_SEASON_DEFAULT.closes }, reminderDaysBefore: 7, raceReminderDaysBefore: 7,
    });
    expect(stateWords({ season: GP_SEASON_DEFAULT, state: { why: 'deadline' } })).toMatch(/^Closed/);
    expect(stateWords({ season: GP_SEASON_DEFAULT, state: { why: 'not-set-up' } })).toMatch(/open soon/);
  });

  it('mounts the list of families who said This wasn\'t me', async () => {
    stub({ current: admin(), lookup: { ready: true, index: 3, mail: true, open: true, why: '', today: {} }, blocked: [{ id: 'aaaaaaaaaaaaaaaa', label: 'Q···r family', cars: [12], at: '2027-01-09T18:00:00.000Z' }] });
    render(<GrandPrixCard />);
    expect(await screen.findByText('Q···r family')).toBeTruthy();
    expect(screen.getByText('Unblock')).toBeTruthy();
  });
});
