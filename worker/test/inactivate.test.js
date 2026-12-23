// Inactivate children who have not come (owner 2026-12-17): the owner's list
// and queue. No TwoTimTwo request ever comes from these routes.
import { describe, expect, it } from 'vitest';
import { candidatesFrom } from '../src/inactivate.js';
import { rosterCsv } from './fixtures.js';
import { rig, row } from './rig.js';
import { sealJob } from './helpers.js';

const OWNER = 'owner-code-123456';
const KIDS = [
  { id: '662', first: 'Kit', last: 'Tester', club: 'Sparks' },
  { id: '663', first: 'Lu', last: 'Tester', club: 'T&T' },
  { id: '664', first: 'Mo', last: 'Able', club: 'Cubbies' },
  { id: '665', first: 'Ivy', last: 'Gone', club: 'Sparks', inactive: true },
];
const ENV = { TWOTIMTWO_ACCESS: 'batch', CLOUD_CHECKIN: 'off', GP_ALERT_TO: 'owner@example.org', MAIL_OWNER_CODE: OWNER };

async function setup() {
  const t = await rig({ env: ENV, start: Date.parse('2026-10-13T08:59:00Z'), roster: () => rosterCsv(KIDS) });
  t.core.clubMail.graph = async () => ({ ok: true, status: 202, body: {} });
  // Tuesday's batch keeps the roster.
  t.clock.t = Date.parse('2026-10-13T09:00:30Z');
  for (let i = 0; i < 200; i++) {
    await t.core.alarm();
    const at = t.alarm.at;
    if (typeof at !== 'number' || at > Date.parse('2026-10-13T11:00:00Z')) break;
    if (at > t.clock.t) t.clock.t = at;
  }
  // Our records: Kit came on 10-07, Lu on 09-02, Mo never.
  t.core.recent.lastSeenOf = async (ids) => new Map([['662', '2026-10-07'], ['663', '2026-09-02']].filter(([id]) => ids.includes(id)));
  t.core.recent.firstNight = async () => '2026-08-26';
  const owner = (m, p, b) => t.call(m, p, b, { 'X-Mail-Owner': OWNER });
  return { t, owner };
}

describe('inactivate children who have not come', () => {
  it('lists, by last name, the children with no night on or after the date', () => {
    const kids = Object.fromEntries(KIDS.map((k) => [k.id, k]));
    const out = candidatesFrom(kids, new Map([['662', '2026-10-07'], ['663', '2026-09-02']]), {}, '2026-10-01');
    expect(out.map((k) => k.id)).toEqual(['664', '663']);
    expect(out[0].lastSeen).toBe(null);
    expect(candidatesFrom(kids, new Map(), { 664: { s: 'waiting' } }, '2026-10-01').map((k) => k.id)).toEqual(['662', '663']);
  });

  it('the owner only: the church passphrase alone is refused', async () => {
    const { t } = await setup();
    expect((await t.call('GET', '/v1/inactivate/candidates?since=2026-10-01')).status).toBe(403);
    expect((await t.call('POST', '/v1/inactivate', { ids: ['664'] })).status).toBe(403);
    expect((await t.call('GET', '/v1/inactivate', undefined, { 'X-Mail-Owner': 'wrong-code-000000' })).status).toBe(403);
  });

  it('shows the list, queues the ticked children, takes back a waiting one, and makes no TwoTimTwo request', async () => {
    const { t, owner } = await setup();
    const before = t.tt.calls.length;
    const c = await owner('GET', '/v1/inactivate/candidates?since=2026-10-01');
    expect(c.status).toBe(200);
    expect(c.body.kids.map((k) => `${k.first} ${k.last} ${k.lastSeen}`)).toEqual(['Mo Able null', 'Lu Tester 2026-09-02']);
    expect(c.body.recordsFrom).toBe('2026-08-26');
    expect((await owner('GET', '/v1/inactivate/candidates?since=bad')).status).toBe(400);

    expect((await owner('POST', '/v1/inactivate', { ids: ['664', '663', '999'] })).body.added).toBe(2);
    const s = await owner('GET', '/v1/inactivate');
    expect(s.body).toMatchObject({ waiting: 2, done: 0, writes: 'off' });
    expect(s.body.kids.map((k) => k.first)).toEqual(['Mo', 'Lu']);
    // Queued children leave the list of ones to tick.
    expect((await owner('GET', '/v1/inactivate/candidates?since=2026-10-01')).body.kids).toEqual([]);

    expect((await owner('POST', '/v1/inactivate/cancel', { ids: ['663'] })).body.removed).toBe(1);
    expect((await owner('GET', '/v1/inactivate')).body.waiting).toBe(1);
    expect(t.tt.calls.length).toBe(before);
    // Kept sealed: no name in storage.
    expect(t.storage.map.size).toBeGreaterThan(0);
    const stored = JSON.stringify([...t.storage.map.entries()]);
    expect(stored).not.toContain('Able');
  });

  it('an inactive child (owner 2026-12-17): shown at check-in marked inactive, never on the inactivate list, checks in and goes in the 6:15 file, with no request', async () => {
    const { t, owner } = await setup();
    // Already inactive: not offered again.
    expect((await owner('GET', '/v1/inactivate/candidates?since=2026-10-01')).body.kids.map((k) => k.id)).not.toContain('665');
    const before = t.tt.calls.length;
    t.clock.t = Date.parse('2026-10-14T22:00:00Z');   // Wednesday 6 pm
    const st = await t.station();
    const ros = await t.call('GET', '/v1/desk/roster');
    const ivy = ros.body.kids.find((k) => k.clubberId === '665');
    expect(ivy).toMatchObject({ first: 'Ivy', last: 'Gone', inactive: true, checkedIn: false });
    expect(ros.body.kids.find((k) => k.clubberId === '662').inactive).toBeUndefined();
    const { bundle } = await sealJob([st], { name: 'sealed' }, { night: '2026-10-14' });
    const ci = await t.call('POST', '/v1/desk/checkin', { night: '2026-10-14', clubberId: '665', items: {}, historyRow: row('checkin', '2026-10-14'), job: bundle });
    expect(ci.status).toBe(200);
    expect((await t.call('GET', '/v1/desk/roster')).body.kids.find((k) => k.clubberId === '665').checkedIn).toBe(true);
    const file = await t.core.batch.fileFor('2026-10-14', 'early');
    expect(file.csv).toContain('2026-10-14,Ivy,Gone,Sparks');
    expect(t.tt.calls.length).toBe(before);
  });

  it('a child who checks in leaves the waiting list (a check-in reactivates; IP-20261223-06)', async () => {
    const { t, owner } = await setup();
    expect((await owner('POST', '/v1/inactivate', { ids: ['664', '663'] })).body.added).toBe(2);
    // A finished entry is not the owner's to take back by a check-in.
    const q = await t.core.inactivate.queue();
    q['663'].s = 'done';
    await t.core.inactivate.save(q);
    t.clock.t = Date.parse('2026-10-14T22:00:00Z');   // Wednesday 6 pm
    await t.core.batch.recordCheckIn('664');
    await t.core.batch.recordCheckIn('663');
    const s = (await owner('GET', '/v1/inactivate')).body;
    expect(s.kids.map((k) => `${k.first} ${k.s}`)).toEqual(['Lu done']);
    // A test day's check-in changes nothing; one made on TwoTimTwo's own page counts as any other.
    expect((await owner('POST', '/v1/inactivate', { ids: ['662'] })).body.added).toBe(1);
    await t.core.batch.recordCheckIn('662', { testDay: true });
    expect((await owner('GET', '/v1/inactivate')).body.waiting).toBe(1);
    await t.core.batch.recordCheckIn('662', { ttt: true });
    expect((await owner('GET', '/v1/inactivate')).body.waiting).toBe(0);
  });

  it('a child who checked in tonight BEFORE the owner looks is not offered and not accepted (IP-20261223-06)', async () => {
    const { t, owner } = await setup();
    const before = t.tt.calls.length;
    const offered = async (since) => (await owner('GET', `/v1/inactivate/candidates?since=${since}`)).body.kids.map((k) => `${k.id} ${k.lastSeen}`);
    t.clock.t = Date.parse('2026-10-14T22:00:00Z');   // Wednesday 6 pm
    expect(await offered('2026-10-01')).toEqual(['664 null', '663 2026-09-02']);
    await t.core.batch.recordCheckIn('664');
    expect(await offered('2026-10-01')).toEqual(['663 2026-09-02']);
    expect((await owner('POST', '/v1/inactivate', { ids: ['664'], since: '2026-10-01' })).body).toMatchObject({ added: 0, skipped: 1 });
    // A page from before the card sent its date is held to the kept nights all the same.
    expect((await owner('POST', '/v1/inactivate', { ids: ['664'] })).body).toMatchObject({ added: 0, skipped: 1 });
    // Tonight is the child's last night, so a date after it still lists them.
    expect(await offered('2026-10-15')).toContain('664 2026-10-14');
    // Undone at the desk (the wrong child was tapped): not here after all.
    await t.core.batch.recordUndo('664');
    expect(await offered('2026-10-01')).toEqual(['664 null', '663 2026-09-02']);
    expect(t.tt.calls.length).toBe(before);
  });

  it('a kept night that cannot be read stops the list instead of offering a child who came', async () => {
    const { t, owner } = await setup();
    t.core.batch.keptSeen = async () => null;
    expect((await owner('GET', '/v1/inactivate/candidates?since=2026-10-01')).status).toBe(503);
    expect((await owner('POST', '/v1/inactivate', { ids: ['664'], since: '2026-10-01' })).status).toBe(503);
    expect((await owner('GET', '/v1/inactivate')).body.waiting).toBe(0);
  });

  it('only a candidate joins the list: not an inactive child, not one the page says has come since the date', async () => {
    const { t, owner } = await setup();
    const before = t.tt.calls.length;
    const a = await owner('POST', '/v1/inactivate', { ids: ['665', '999', '664'] });
    expect(a.body).toMatchObject({ added: 1, skipped: 2 });
    // The page names its date: Kit came on 10-07, so a date before that keeps Kit off, Lu (09-02) stays on.
    const b = await owner('POST', '/v1/inactivate', { ids: ['662', '663'], since: '2026-10-01' });
    expect(b.body).toMatchObject({ added: 1, skipped: 1 });
    expect((await owner('GET', '/v1/inactivate')).body.kids.map((k) => k.first)).toEqual(['Mo', 'Lu']);
    // A bad date is ignored, not trusted.
    expect((await owner('POST', '/v1/inactivate', { ids: ['662'], since: 'soon' })).body).toMatchObject({ added: 1, skipped: 0 });
    expect(t.tt.calls.length).toBe(before);
  });
});
