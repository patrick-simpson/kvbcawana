// Batch mode (owner 2026-12-12, TwoTimTwo asked for far fewer requests):
// TWOTIMTWO_ACCESS = "batch". TwoTimTwo is reached only by the Tuesday and
// Thursday 5 AM batches; Wednesday checks in from Tuesday's copy and writes
// nothing to TwoTimTwo; the 6:15 file and Thursday's late file are mailed to
// the owner. Run against the stand-in TwoTimTwo (rig.js): every request it
// sees is counted.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  BATCH_REQUESTS_MAX, addDays, dueRuns, importDate, importFile, kidsFromRoster, monthlyDue, msUntilNext, rosterDue, storeEnding, storeStart, troubleOf,
} from '../src/batch.js';
import { TwoTimTwoClient, twoTimTwoBatchOnly } from '../src/twotimtwo.js';
import { rosterCsv } from './fixtures.js';
import { sealJob } from './helpers.js';
import { rig, row } from './rig.js';
import { d1Stub } from './d1stub.js';

const TUE_159AM = Date.parse('2026-10-13T08:59:00Z');   // Tuesday 2026-10-13, 4:59 am EDT (a minute before the batch)
const TUE = '2026-10-13';
const WED = '2026-10-14';
const THU = '2026-10-15';
const KIDS = [
  { id: '662', first: 'Kit', last: 'Tester', club: 'Sparks' },
  { id: '663', first: 'Lu', last: 'Tester', club: 'T&T' },
  { id: '664', first: 'Mo', last: "O'Neil, Jr", club: 'Cubbies' },
];
const ENV = { TWOTIMTWO_ACCESS: 'batch', CLOUD_CHECKIN: 'off', GP_ALERT_TO: 'owner@example.org' };

/** Share balances in the stand-in roster: Kit 4, Lu 15, Mo none. */
function roster() {
  const csv = rosterCsv(KIDS);
  return csv
    .replace(/("662"(?:,"[^"]*"){20}),""/, '$1,"4"')
    .replace(/("663"(?:,"[^"]*"){20}),""/, '$1,"15"');
}

const HANDBOOK = (u) => (u.searchParams.get('club_id')
  ? `<html><body>Sheet for club ${u.searchParams.get('club_id')}</body></html>`
  : '<html><body><form><input type="hidden" name="cal_id" value="368"></form></body></html>');

async function batchRig(start = TUE_159AM, extraEnv = {}) {
  const t = await rig({ env: { ...ENV, HANDBOOK_TOKEN: 'hb-token', ...extraEnv }, start, roster, handbook: HANDBOOK, households: () => '"Household ID","Active Clubbers"\r\n"1","Kit Tester, Lu Tester"\r\n' });
  t.mails = [];
  t.looks = [];
  t.troubles = [];   // "part of the visit did not work" (the stand-in has no church calendar, so every Tuesday sends one)
  t.mailDown = false;
  // The one-time look's mail (ttlook.js) is kept apart from the files' mails.
  t.core.clubMail.graph = async (method, path, body) => {
    if (t.mailDown) return { ok: false, status: 503, body: {} };
    const subject = body?.message?.subject || '';
    (/one-time look/.test(subject) ? t.looks : /did not work/.test(subject) ? t.troubles : t.mails).push({ method, path, body });
    return { ok: true, status: 202, body: {} };
  };
  return t;
}

/** TwoTimTwo requests the stand-in saw (sign-in hops included). */
const ttCalls = (t) => t.tt.calls.length;

/** Run the alarm until nothing is due, moving the clock to each alarm. */
async function runAlarms(t, untilMs) {
  for (let i = 0; i < 200; i++) {
    await t.core.alarm();
    const at = t.alarm.at;
    if (typeof at !== 'number' || at > untilMs) break;
    if (at > t.clock.t) t.clock.t = at;
  }
}

describe('batch mode: the switch and the gate', () => {
  it('is read from TWOTIMTWO_ACCESS', () => {
    expect(twoTimTwoBatchOnly({ TWOTIMTWO_ACCESS: 'batch' })).toBe(true);
    expect(twoTimTwoBatchOnly({ TWOTIMTWO_ACCESS: ' BATCH ' })).toBe(true);
    expect(twoTimTwoBatchOnly({ TWOTIMTWO_ACCESS: 'off' })).toBe(false);
  });

  it('a client whose gate says no makes no request at all', async () => {
    const asked = [];
    const c = new TwoTimTwoClient({ host: 'kvbchurch.twotimtwo.com', username: 'u', password: 'p' }, {
      fetchFn: async (url) => { asked.push(url); return new Response(''); }, gate: () => false,
    });
    expect(await c.page('/clubber/csv')).toMatchObject({ ok: false, error: 'batch-only' });
    expect(await c.login()).toMatchObject({ ok: false, error: 'batch-only' });
    expect(asked).toEqual([]);
  });

  it('every feature\'s client refuses: the watcher reads nothing, the desk families and the handbook form make no request', async () => {
    const t = await batchRig(Date.parse('2026-10-14T22:00:00Z'));
    expect(t.core.watcher.mode).toBe('off');
    await t.core.alarm();
    await t.call('GET', '/v1/print/handbook-form');
    await t.core.feeds.readRoster();
    await t.core.recent.backfill();
    expect(ttCalls(t)).toBe(0);
  });

  it('no Wednesday health check job is started in batch mode', async () => {
    const t = await rig({ env: { ...ENV, PRINT_DISPATCH_TOKEN: 'gh-token' }, start: Date.parse('2026-10-14T21:13:00Z') });
    expect(await t.core.healthCall.tick()).toEqual([]);
  });

  it('the cron reads no TwoTimTwo calendar outside a batch', async () => {
    const t = await batchRig(Date.parse('2026-10-14T22:00:00Z'));
    const res = await t.core.refreshCalendar();
    expect((await res.json()).off).toBe(true);
    expect(ttCalls(t)).toBe(0);
  });

  it('the stations are told to count the night themselves (SINGLE_PUBLISHER off, a new rev)', async () => {
    const t = await batchRig();
    const r = await t.call('GET', '/v1/church/settings');
    expect(r.body.switches.SINGLE_PUBLISHER).toBe('off');
    expect(r.body.switchesRev).toBeGreaterThanOrEqual(1000000);
  });
});

describe('batch mode: the week', () => {
  it('Tuesday 5 AM: one batch, few requests, everything kept sealed', async () => {
    const t = await batchRig();
    await t.core.alarm();
    expect(ttCalls(t)).toBe(0);   // 1:59 am: nothing yet
    t.clock.t = Date.parse('2026-10-13T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-13T11:00:00Z'));
    const status = (await t.call('GET', '/v1/batch/status')).body;
    expect(status.runs.map((r) => r.id)).toContain(`tue:${TUE}`);
    expect(status.roster).toMatchObject({ night: WED, children: 3 });
    expect(ttCalls(t)).toBeLessThanOrEqual(BATCH_REQUESTS_MAX);
    // Nothing but reads (and the sign-in post): no check-in, undo, check-out or share post.
    expect(t.tt.calls.filter((c) => c.method === 'POST' && c.path !== '/site/login')).toEqual([]);
    // Sealed: no child's name in storage in the clear.
    const raw = JSON.stringify([...t.storage.map.entries()].filter(([k]) => k.startsWith('batch:')));
    expect(raw).not.toMatch(/Kit|Tester|O'Neil/);
  });

  it('Tuesday with Grand Prix sign-ups open: the roster step reads no household export of its own (IP-20261216-06)', async () => {
    const plain = await batchRig();
    plain.clock.t = Date.parse('2026-10-13T09:00:30Z');
    await runAlarms(plain, Date.parse('2026-10-13T11:00:00Z'));
    const t = await batchRig();
    const groups = [];
    t.core.gpLookup.wantsHouseholds = async () => true;   // the Grand Prix key made, sign-ups open
    t.core.gpLookup.takeRoster = async (roster, now, g) => { groups.push(g); };
    await t.core.batch.putSealed('batch:families', { at: t.clock.t, households: [['Kit Tester', 'Lu Tester']] });   // a month's kept copy
    t.clock.t = Date.parse('2026-10-13T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-13T11:00:00Z'));
    expect(groups[0]).toEqual([{ kids: ['Kit Tester', 'Lu Tester'], emails: [] }]);   // from the kept copy
    expect(ttCalls(t)).toBeLessThanOrEqual(ttCalls(plain));
    expect(t.tt.calls.filter((c) => c.path === '/household/csv').length).toBeLessThanOrEqual(1);   // the batch's own monthly read only
    // A later roster read in batch mode builds the groups from the copy the batch kept: still no request.
    const before = ttCalls(t);
    await t.core.feeds.readRoster();
    expect(ttCalls(t)).toBe(before);
  });

  it('Wednesday: the desk checks in from Tuesday\'s copy with no TwoTimTwo request, prints, and the 6:15 file goes to the owner', async () => {
    const t = await batchRig();
    t.clock.t = Date.parse('2026-10-13T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-13T11:00:00Z'));
    const before = ttCalls(t);

    t.clock.t = Date.parse('2026-10-14T22:00:00Z');   // Wednesday 6 pm
    const st = await t.station();
    const ros = await t.call('GET', '/v1/desk/roster');
    expect(ros.status).toBe(200);
    expect(ros.body.kids.map((k) => `${k.first} ${k.last}`)).toEqual(expect.arrayContaining(['Kit Tester', 'Lu Tester']));
    const kit = ros.body.kids.find((k) => k.clubberId === '662');
    expect(kit).toMatchObject({ clubId: '2', checkedIn: false });

    const { bundle } = await sealJob([st], { name: 'sealed' }, { night: WED });
    const ci = await t.call('POST', '/v1/desk/checkin', { night: WED, clubberId: '662', items: { Bible: true }, historyRow: row('checkin', WED), job: bundle });
    expect(ci.status).toBe(200);
    expect(ci.body).toMatchObject({ ok: true, already: false });
    expect((await st.call('GET', '/v1/print/next?max=10')).body.jobs).toHaveLength(1);
    const { bundle: b2 } = await sealJob([st], { name: 'sealed' }, { night: WED });
    expect((await t.call('POST', '/v1/desk/checkin', { night: WED, clubberId: '663', items: {}, historyRow: row('checkin', WED), job: b2 })).status).toBe(200);
    const { bundle: b3 } = await sealJob([st], { name: 'sealed' }, { night: WED });
    expect((await t.call('POST', '/v1/desk/checkin', { night: WED, clubberId: '664', items: {}, historyRow: row('checkin', WED), job: b3 })).status).toBe(200);
    // Mo is undone again; check-out stays on our side.
    expect((await t.call('POST', '/v1/desk/undo', { night: WED, clubberId: '664', historyRow: row('undo', WED) })).status).toBe(200);
    expect((await t.call('POST', '/v1/desk/checkout', { night: WED, clubberId: '663', historyRow: row('checkout', WED) })).status).toBe(200);
    expect((await t.call('GET', '/v1/desk/roster')).body.kids.find((k) => k.clubberId === '662').checkedIn).toBe(true);
    expect((await t.call('GET', '/v1/desk/families')).status).toBe(200);
    expect(ttCalls(t)).toBe(before);   // not one request all evening

    // 6:15 pm: the file, mailed; still no request.
    t.clock.t = Date.parse('2026-10-14T22:15:30Z');
    await runAlarms(t, Date.parse('2026-10-14T22:30:00Z'));
    expect(ttCalls(t)).toBe(before);
    expect(t.mails).toHaveLength(1);
    const msg = t.mails[0].body.message;
    expect(msg.toRecipients[0].emailAddress.address).toBe('owner@example.org');
    const csv = atob(msg.attachments[0].contentBytes);
    expect(csv).toBe(`${WED},Kit,Tester,Sparks\r\n${WED},Lu,Tester,T&T\r\n`);

    // A late arrival after 6:15, and Mo back again.
    const { bundle: b4 } = await sealJob([st], { name: 'sealed' }, { night: WED });
    expect((await t.call('POST', '/v1/desk/checkin', { night: WED, clubberId: '664', items: {}, historyRow: row('checkin', WED), job: b4 })).status).toBe(200);
    expect(ttCalls(t)).toBe(before);

    // Thursday 2 am: the books and the late file. TwoTimTwo's report is never read (owner 2026-12-12).
    t.clock.t = Date.parse('2026-10-15T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-15T11:00:00Z'));
    const status = (await t.call('GET', '/v1/batch/status')).body;
    expect(status.runs.map((r) => r.id)).toEqual(expect.arrayContaining([`tue:${TUE}`, `upload:${WED}`, `thu:${THU}`]));
    expect(t.tt.calls.some((c) => c.path.startsWith('/clubber/checkin_report'))).toBe(false);
    expect(t.tt.calls.some((c) => c.path.startsWith('/report/completed_books'))).toBe(true);
    expect(t.tt.calls.filter((c) => c.method === 'POST' && c.path !== '/site/login')).toEqual([]);
    expect(ttCalls(t) - before).toBeLessThanOrEqual(BATCH_REQUESTS_MAX);
    const late = t.mails.at(-1).body.message;
    expect(atob(late.attachments[0].contentBytes)).toBe(`${WED},Mo,"O'Neil, Jr",Cubbies\r\n`);
  });

  it('a Wednesday whose Thursday run never came is still recorded, by the next run\'s first step, once (IP-20261223-09)', async () => {
    const db = d1Stub();
    const t = await batchRig(TUE_159AM, { HISTORY_DB: db });
    const seen = (night) => db.query('SELECT tag FROM seen_nights WHERE night = ?', night).length;
    t.clock.t = Date.parse('2026-10-13T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-13T11:00:00Z'));
    // Wednesday: two children come.
    t.clock.t = Date.parse('2026-10-14T22:00:00Z');
    await t.core.batch.recordCheckIn('662');
    await t.core.batch.recordCheckIn('663');
    // Thursday's batch is missed whole (the Worker was down from 5 AM to 11 PM); Friday finds nothing to record.
    t.clock.t = Date.parse('2026-10-16T16:00:00Z');
    await runAlarms(t, Date.parse('2026-10-16T20:00:00Z'));
    expect(seen(WED)).toBe(0);
    // Next Tuesday 5 AM: the first step of that run records Wednesday's night, with no help from a Thursday.
    t.clock.t = Date.parse('2026-10-20T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-20T09:03:00Z'));
    expect(seen(WED)).toBe(2);
    expect((await t.core.batch.openNight(WED)).attended).toBe(true);
    // Done once: a later run writes nothing more for it.
    const batches = db.batches;
    expect(await t.core.batch.seenFromNight(WED)).toBe(2);
    await t.core.batch.recordKeptNights('');
    expect(db.batches).toBe(batches);
    // Tonight (not over yet) is never recorded early.
    t.clock.t = Date.parse('2026-10-21T22:00:00Z');
    await t.core.batch.recordCheckIn('662');
    await t.core.batch.recordKeptNights('');
    expect(seen('2026-10-21')).toBe(0);
  });

  it('the store page: starts every child at least 10, takes shares off, never below zero, and tells the owner Thursday', async () => {
    const t = await batchRig();
    t.clock.t = Date.parse('2026-10-13T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-13T11:00:00Z'));
    t.clock.t = Date.parse('2026-10-14T22:00:00Z');
    const kids = (await t.call('GET', '/v1/store/kids')).body.kids;
    expect(kids.find((k) => k.id === '662')).toMatchObject({ start: 10, spent: 0, left: 10 });   // 4 + 1, shown at 10
    expect(kids.find((k) => k.id === '663')).toMatchObject({ start: 16 });
    expect((await t.call('POST', '/v1/store/spend', { night: WED, id: '662', amount: 6 })).body).toMatchObject({ spent: 6, left: 4 });
    expect((await t.call('POST', '/v1/store/spend', { night: WED, id: '662', amount: 5 })).status).toBe(409);
    expect((await t.call('POST', '/v1/store/spend', { night: WED, id: '662', amount: -7 })).status).toBe(409);
    expect((await t.call('POST', '/v1/store/spend', { night: WED, id: '662', amount: -1 })).body).toMatchObject({ spent: 5, left: 5 });
    const before = ttCalls(t);
    expect(ttCalls(t)).toBe(before);
    // One tap sent twice (its answer was lost) counts once, and also when both arrive together.
    const tap = { night: WED, id: '663', amount: 5, key: 'tap-0123456789' };
    expect((await t.call('POST', '/v1/store/spend', tap)).body).toEqual({ ok: true, id: '663', spent: 5, left: 11 });
    expect((await t.call('POST', '/v1/store/spend', tap)).body).toEqual({ ok: true, id: '663', spent: 5, left: 11, repeat: true });
    const pair = { ...tap, key: 'tap-both-at-once' };
    const both = await Promise.all([t.call('POST', '/v1/store/spend', pair), t.call('POST', '/v1/store/spend', pair)]);
    expect(both.map((r) => r.body.spent)).toEqual([10, 10]);
    expect(both.filter((r) => r.body.repeat)).toHaveLength(1);
    // A refused tap is not remembered: the same key counts once there is room.
    const late = { night: WED, id: '663', amount: 8, key: 'tap-refused-1' };
    expect((await t.call('POST', '/v1/store/spend', late)).status).toBe(409);
    expect((await t.call('POST', '/v1/store/spend', { night: WED, id: '663', amount: -10 })).body).toMatchObject({ spent: 0 });
    expect((await t.call('POST', '/v1/store/spend', late)).body).toMatchObject({ spent: 8, left: 8 });
    expect((await t.call('POST', '/v1/store/spend', { ...tap, key: 'no spaces!' })).body).toMatchObject({ reason: 'bad-key' });
    t.clock.t = Date.parse('2026-10-15T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-15T11:00:00Z'));
    const last = t.mails.at(-1).body.message.body.content;
    expect(last).toMatch(/Kit Tester \(Sparks\): spent 5, take off 4, ends at 0/);
    // STORE_WRITES is off: no share post was made.
    expect(t.tt.calls.some((c) => c.path.startsWith('/clubber/special_shekel'))).toBe(false);
  });

  it('club email\'s addresses and the handbook sheets come from Tuesday\'s batch, with no request on Wednesday', async () => {
    const t = await batchRig();
    t.clock.t = Date.parse('2026-10-13T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-13T11:00:00Z'));
    const before = ttCalls(t);
    t.clock.t = Date.parse('2026-10-14T20:00:00Z');   // Wednesday 4 pm
    const mail = await t.core.clubMail.readRoster();
    expect(mail.ok).toBe(true);
    expect(Object.keys(mail.by)).toEqual(expect.arrayContaining(['sparks', 'cubbies']));
    const res = await t.core.handle(new Request('https://sync.test/v1/print/handbook?club=sparks', { headers: { Authorization: 'Bearer hb-token' } }));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('<html><body>Sheet for club 2</body></html>');
    expect(ttCalls(t)).toBe(before);
  });

  it('the next Tuesday reads no roster, no page and no households (every other week, monthly); the one after reads the roster', async () => {
    const t = await batchRig();
    t.clock.t = Date.parse('2026-10-13T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-13T11:00:00Z'));
    const first = t.tt.calls.map((c) => c.path);
    expect(first.some((p) => p.startsWith('/clubber/csv'))).toBe(true);
    expect(first.some((p) => p.startsWith('/report/completed_books'))).toBe(false);   // books are Thursday's
    const mark = t.tt.calls.length;
    t.clock.t = Date.parse('2026-10-20T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-20T11:00:00Z'));
    const second = t.tt.calls.slice(mark).map((c) => c.path);
    expect(second.some((p) => p.startsWith('/clubber/csv'))).toBe(false);
    expect(second.some((p) => p.startsWith('/household/csv'))).toBe(false);
    expect(second.some((p) => p.startsWith('/clubber/checkin'))).toBe(false);
    expect(second.length).toBeLessThan(10);
    const mark2 = t.tt.calls.length;
    t.clock.t = Date.parse('2026-10-27T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-27T11:00:00Z'));
    expect(t.tt.calls.slice(mark2).some((c) => c.path.startsWith('/clubber/csv'))).toBe(true);
  });

  it('the one-time look (owner 2026-12-17): the first Tuesday reads the check-in page and one child\'s page once, writes nothing, mails only the shape; never again', async () => {
    const t = await batchRig();
    t.clock.t = Date.parse('2026-10-13T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-13T11:00:00Z'));
    const first = t.tt.calls;
    expect(first.filter((c) => c.path.startsWith('/clubber/update/'))).toHaveLength(1);
    expect(first.every((c) => (c.method || 'GET') === 'GET' || c.path.startsWith('/site/login'))).toBe(true);
    expect(t.looks).toHaveLength(1);
    const words = t.looks[0].body.message.body.content;
    expect(words).toMatch(/Nothing was changed/);
    for (const k of ['Kit', 'Tester', '662', '663']) expect(words).not.toContain(k);
    const mark = t.tt.calls.length;
    t.clock.t = Date.parse('2026-10-20T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-20T11:00:00Z'));
    expect(t.tt.calls.slice(mark).some((c) => c.path.startsWith('/clubber/update/'))).toBe(false);
    expect(t.looks).toHaveLength(1);
  });

  /** Microsoft refuses the look's mail while `t.refuse` is on; every try is counted. */
  const refusing = (t) => {
    const take = t.core.clubMail.graph;
    t.refuse = true;
    t.tries = 0;
    t.core.clubMail.graph = async (method, path, body) => {
      if (/one-time look/.test(body?.message?.subject || '')) { t.tries += 1; if (t.refuse) return { ok: false, status: 403, body: null }; }
      return take(method, path, body);
    };
  };
  const childReads = (t) => t.tt.calls.filter((c) => c.path.startsWith('/clubber/update/')).length;

  it('the one-time look: a mail Microsoft refuses once goes out on the retry, with no second read', async () => {
    const t = await batchRig();
    refusing(t);
    const take = t.core.clubMail.graph;
    t.core.clubMail.graph = async (...a) => { const r = await take(...a); if (t.tries === 1) t.refuse = false; return r; };
    t.clock.t = Date.parse('2026-10-13T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-13T11:00:00Z'));
    expect(t.tries).toBe(2);
    expect(t.looks).toHaveLength(1);
    expect(t.looks[0].body.message.body.content).toMatch(/One child's edit page/);
    expect(childReads(t)).toBe(1);
  });

  it('the one-time look: refused all Tuesday, the kept words are mailed by Thursday\'s batch, never read again', async () => {
    const t = await batchRig();
    refusing(t);
    t.clock.t = Date.parse('2026-10-13T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-13T11:00:00Z'));
    expect(t.tries).toBe(2);
    expect(t.looks).toHaveLength(0);
    expect(t.core.batch.statusDoc.data.runs[0].errors).toContain('mail');
    // A restart in between: only what is in storage is left.
    t.core.batch.cache.clear();
    t.refuse = false;
    t.clock.t = Date.parse('2026-10-15T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-15T11:00:00Z'));
    expect(t.looks).toHaveLength(1);
    const words = t.looks[0].body.message.body.content;
    expect(words).toMatch(/One child's edit page/);
    expect(words).not.toMatch(/Stopped part way/);
    for (const k of ['Kit', 'Tester', '662', '663']) expect(words).not.toContain(k);
    expect(childReads(t)).toBe(1);
    t.clock.t = Date.parse('2026-10-20T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-20T11:00:00Z'));
    expect(t.looks).toHaveLength(1);
    expect(childReads(t)).toBe(1);
  });

  it('the one-time look is not used up on a day no request may be made (IP-20261223-10)', async () => {
    const t = await batchRig(Date.parse('2026-10-14T04:30:00Z'));   // Tuesday's run reaching the look after midnight: Wednesday
    const run = t.core.batch.newRun(`tue:${TUE}`);
    expect(await t.core.batch.lookOnce(t.core.batch.clientFor(run))).toEqual({ ok: true, skip: true });
    expect(await t.core.batch.getSealed('batch:look')).toBe(null);
    expect(ttCalls(t)).toBe(0);
    // Next Tuesday the look still happens, once.
    t.clock.t = Date.parse('2026-10-20T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-20T11:00:00Z'));
    expect(childReads(t)).toBe(1);
    expect(t.looks).toHaveLength(1);
  });

  it('never a request on a Wednesday or a Sunday, even from a batch\'s own client', async () => {
    for (const when of ['2026-10-14T09:00:30Z', '2026-10-18T09:00:30Z']) {
      const t = await batchRig(Date.parse(when));
      const run = t.core.batch.newRun(`tue:${TUE}`);
      const c = t.core.batch.clientFor(run);
      expect(await c.page('/clubber/csv')).toMatchObject({ ok: false, error: 'batch-only' });
      expect(ttCalls(t)).toBe(0);
    }
  });

  it('a check-in made on TwoTimTwo\'s own page (the extension, through the station) is kept and never put in a file', async () => {
    const t = await batchRig();
    t.clock.t = Date.parse('2026-10-13T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-13T11:00:00Z'));
    const before = ttCalls(t);
    t.clock.t = Date.parse('2026-10-14T22:00:00Z');
    const st = await t.station();
    const ENVELOPE = { v: 1, kid: 'abcd1234', iv: 'AAAAAAAAAAAAAAAA', ct: 'Zm9vYmFyYmF6cXV4cXV1eA==' };
    const r = await st.call('POST', '/v1/publish', { event: 'checkin', payload: ENVELOPE, greet: { clubberId: '663' } });
    expect(r.status).toBe(200);
    expect((await t.call('GET', '/v1/desk/roster')).body.kids.find((k) => k.clubberId === '663').checkedIn).toBe(true);
    // Not a station: nothing is kept.
    await t.call('POST', '/v1/publish', { event: 'checkin', payload: ENVELOPE, greet: { clubberId: '664' } });
    expect((await t.call('GET', '/v1/desk/roster')).body.kids.find((k) => k.clubberId === '664').checkedIn).toBe(false);
    const { bundle } = await sealJob([st], { name: 'sealed' }, { night: WED });
    expect((await t.call('POST', '/v1/desk/checkin', { night: WED, clubberId: '662', items: {}, historyRow: row('checkin', WED), job: bundle })).status).toBe(200);
    t.clock.t = Date.parse('2026-10-14T22:15:30Z');
    await runAlarms(t, Date.parse('2026-10-14T22:30:00Z'));
    expect(atob(t.mails[0].body.message.attachments[0].contentBytes)).toBe(`${WED},Kit,Tester,Sparks\r\n`);
    expect(ttCalls(t)).toBe(before);
  });

  it('a child checked in on TwoTimTwo\'s own page and undone at the desk is named in Thursday\'s mail', async () => {
    const t = await batchRig();
    t.clock.t = Date.parse('2026-10-13T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-13T11:00:00Z'));
    t.clock.t = Date.parse('2026-10-14T22:40:00Z');
    await t.core.batch.recordCheckIn('663', { ttt: true });
    await t.core.batch.recordCheckIn('662', { ttt: true });
    await t.core.batch.recordUndo('663');
    await t.core.batch.recordUndo('662');
    await t.core.batch.recordCheckIn('662');   // back again: TwoTimTwo is right about this one
    t.clock.t = Date.parse('2026-10-15T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-15T11:00:00Z'));
    const text = t.mails.at(-1).body.message.body.content;
    expect(text).toMatch(/take these out on TwoTimTwo\):\n {2}Lu Tester/);
    expect(text).not.toMatch(/ {2}Kit Tester/);
  });

  it('a late file Microsoft will not take is owed, tried every hour, sent once, and marked on its own night', async () => {
    const t = await batchRig();
    t.clock.t = Date.parse('2026-10-13T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-13T11:00:00Z'));
    t.clock.t = Date.parse('2026-10-14T22:40:00Z');
    await t.core.batch.recordCheckIn('662');
    t.mailDown = true;
    t.clock.t = Date.parse('2026-10-15T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-15T14:00:00Z'));
    const calls = ttCalls(t);
    expect(t.mails).toHaveLength(0);
    expect((await t.call('GET', '/v1/batch/status')).body.owed).toEqual([{ what: 'late', night: WED }]);
    t.mailDown = false;
    await runAlarms(t, Date.parse('2026-10-16T14:00:00Z'));
    expect(t.mails).toHaveLength(1);
    expect(atob(t.mails[0].body.message.attachments[0].contentBytes)).toBe(`${WED},Kit,Tester,Sparks\r\n`);
    expect((await t.call('GET', '/v1/batch/status')).body.owed).toEqual([]);
    expect((await t.core.batch.openNight(WED)).sent.late).toEqual(['662']);
    const file = (await t.call('GET', `/v1/batch/import?night=${WED}&part=all&as=json`)).body;   // the settings page's button
    expect(file).toMatchObject({ name: `checkins-${WED}-all.csv`, rows: 1, csv: `${WED},Kit,Tester,Sparks\r\n` });
    expect(ttCalls(t)).toBe(calls);
  });

  it('a step that failed twice is told to the owner in words, with no child\'s name; mail steps are not', async () => {
    expect(troubleOf({ '0:books': 'http', '1:books': 'http', '2:late-file': 'mail', '3:look': 'mail', '4:roster': 'signed-out' }))
      .toEqual(['the finished books (http)', 'the list of children (signed-out)']);
    const t = await batchRig();
    t.clock.t = Date.parse('2026-10-13T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-13T11:00:00Z'));
    expect(t.troubles).toHaveLength(1);
    const m = t.troubles[0].body.message;
    expect(m.toRecipients[0].emailAddress.address).toBe('owner@example.org');
    expect(m.body.content).toMatch(/the church calendar/);
    expect(m.body.content).not.toMatch(/Kit|Tester|O'Neil|last list/);
  });

  it('with no Tuesday batch the desk says so, never reads', async () => {
    const t = await batchRig(Date.parse('2026-10-14T22:00:00Z'));
    const r = await t.call('GET', '/v1/desk/roster');
    expect(r.status).toBe(503);
    expect(r.body.reason).toBe('no-batch');
    expect(ttCalls(t)).toBe(0);
  });
});

describe('batch mode: the pure parts', () => {
  const at = (date, dow, minutes) => ({ date, dow, minutes });
  it('dueRuns: Tuesday from 5 am (owner 2026-12-17; was 2 am) until 11 pm, never caught up on Wednesday; Thursday the same day only; the file on a club day from 6:15', () => {
    const none = () => false;
    expect(dueRuns(at(TUE, 2, 299), none, false)).toEqual([]);
    expect(dueRuns(at(TUE, 2, 300), none, false)).toEqual([`tue:${TUE}`]);
    expect(dueRuns(at(TUE, 2, 23 * 60 - 1), none, false)).toEqual([`tue:${TUE}`]);
    expect(dueRuns(at(TUE, 2, 23 * 60), none, false)).toEqual([]);
    expect(dueRuns(at(WED, 3, 60), none, true)).toEqual([]);
    expect(dueRuns(at(WED, 3, 16 * 60), none, true)).toEqual([]);
    expect(dueRuns(at(WED, 3, 18 * 60 + 15), none, true)).toEqual([`upload:${WED}`]);
    expect(dueRuns(at(WED, 3, 18 * 60 + 15), none, false)).toEqual([]);
    expect(dueRuns(at(THU, 4, 301), none, false)).toEqual([`thu:${THU}`]);
    expect(dueRuns(at(THU, 4, 23 * 60), none, false)).toEqual([]);
    expect(dueRuns(at('2026-10-16', 5, 600), none, false)).toEqual([]);
    expect(dueRuns(at('2026-10-17', 6, 600), none, false)).toEqual([]);
    expect(dueRuns(at(THU, 4, 301), (id) => id === `thu:${THU}`, false)).toEqual([]);
  });

  it('the roster every other week (sooner before a store night), the page and households monthly', () => {
    expect(rosterDue(TUE, null, false)).toBe(true);
    expect(rosterDue('2026-10-20', TUE, false)).toBe(false);
    expect(rosterDue('2026-10-20', TUE, true)).toBe(true);
    expect(rosterDue('2026-10-27', TUE, false)).toBe(true);
    expect(monthlyDue('2026-10-20', null)).toBe(true);
    expect(monthlyDue('2026-10-20', TUE)).toBe(false);
    expect(monthlyDue('2026-11-03', '2026-10-27')).toBe(true);   // the first Tuesday of a month
    expect(monthlyDue('2026-11-24', '2026-10-13')).toBe(true);   // too old
  });

  it('msUntilNext finds the next batch moment', () => {
    expect(msUntilNext({ dow: 2, minutes: 299 })).toBe(60 * 1000);
    expect(msUntilNext({ dow: 3, minutes: 18 * 60 })).toBe(15 * 60 * 1000);
    expect(msUntilNext({ dow: 3, minutes: 19 * 60 })).toBe((5 * 60 + 5 * 60) * 60 * 1000);   // Thursday 5 am
  });

  it('the import file: no header, the roster\'s spelling, each child once, M/D/Y on request', () => {
    const kids = { 1: { first: 'Ann', last: 'Lee', club: 'Sparks' }, 2: { first: 'Bo', last: 'Ray, III', club: 'T&T' } };
    expect(importFile(['1', '2', '1', '9'], kids, WED)).toEqual({ csv: `${WED},Ann,Lee,Sparks\r\n${WED},Bo,"Ray, III",T&T\r\n`, rows: 2, missing: 1 });
    expect(importDate(WED, 'mdy')).toBe('10/14/2026');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('the store\'s numbers: at least 10, ending never below zero (Ava: 4, spent 6, ends at 0)', () => {
    expect(storeStart(4)).toBe(10);
    expect(storeStart(undefined)).toBe(10);
    expect(storeStart(15)).toBe(16);
    expect(storeEnding(4, 6)).toEqual({ take: 4, ending: 0 });
    expect(storeEnding(15, 6)).toEqual({ take: 6, ending: 9 });
    expect(storeEnding(4, 0)).toEqual({ take: 0, ending: 4 });
  });

  it('kidsFromRoster keeps id, names, club and balance, and keeps inactive children marked (owner 2026-12-17; until then they were left out)', () => {
    const r = { header: ['Clubber ID', 'Inactive', 'First Name', 'Last Name', 'Club', 'Share Balance'], rows: [['1', '', 'Ann', 'Lee', 'Sparks', '3'], ['2', 'Y', 'Bo', 'Ray', 'T&T', '1'], ['3', 'N', 'Cy', 'Ray', 'T&T', '']] };
    expect(kidsFromRoster(r)).toEqual({
      1: { first: 'Ann', last: 'Lee', club: 'Sparks', balance: 3 },
      2: { first: 'Bo', last: 'Ray', club: 'T&T', balance: 1, inactive: true },
      3: { first: 'Cy', last: 'Ray', club: 'T&T' },
    });
  });

  it('the deployed config: batch mode (owner 2026-12-12), the old live reading off, store writes off', () => {
    const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
    expect(toml).toMatch(/^TWOTIMTWO_ACCESS = "batch"$/m);
    expect(toml).toMatch(/^CLOUD_CHECKIN = "off"$/m);
    expect(toml).toMatch(/^TWOTIMTWO_WRITES = "off"$/m);
    expect(toml).toMatch(/^STORE_WRITES = "off"$/m);
  });
});

describe('batch mode: the store\'s writes stay under the request cap (IP-20261216-16)', () => {
  /** A special-share form for one child, as TwoTimTwo draws it. */
  const form = (id, balance) => `<html><body>Share Balance: ${balance}<form id="clubber-special-shekel-form" action="/clubber/special_shekel/${id}">
    <input type="hidden" name="YII_CSRF_TOKEN" value="tok">
    <input type="hidden" name="ClubberSpecialShekel[clubber_id]" value="${id}">
    <input type="hidden" name="ClubberSpecialShekel[profile_id]" value="9">
    <select name="ClubberSpecialShekel[calendar_id]"><option value="368">${WED} Club</option></select>
  </form></body></html>`;

  it('STORE_WRITES on, 15 children who spent: each written child costs two requests, the rest wait unmarked, none read-failed or unknown', async () => {
    const t = await rig({ env: { ...ENV, STORE_WRITES: 'on' }, start: Date.parse('2026-10-15T09:00:30Z') });
    const b = t.core.batch;
    expect(b.storeWrites()).toBe(true);
    const ids = Array.from({ length: 15 }, (_, i) => String(700 + i));
    const spent = Object.fromEntries(ids.map((id) => [id, 3]));
    const current = Object.fromEntries(ids.map((id) => [id, 10]));
    expect(await b.putSealed(`batch:store:${WED}`, { spent, current })).toBe(true);
    // A stand-in batch client with the real gate's rule: past BATCH_REQUESTS_MAX nothing is sent.
    b.requests = 0;
    const sent = [];
    const gate = () => { if (b.requests >= BATCH_REQUESTS_MAX) return false; b.requests += 1; return true; };
    const client = {
      page: async (path) => (gate() ? (sent.push(path), { ok: true, html: form(path.split('/').pop(), 10) }) : { ok: false, error: 'batch-only' }),
      giveSpecialShares: async (g) => (gate() ? (sent.push(`post ${g.clubberId}`), { outcome: 'given' }) : { outcome: 'refused', error: 'batch-only' }),
    };
    const run = {};
    expect(await b.writeStore(client, WED, run)).toEqual({ ok: true });
    expect(b.requests).toBeLessThanOrEqual(BATCH_REQUESTS_MAX);
    b.cache.delete(`batch:store:${WED}`);
    const s = await b.getSealed(`batch:store:${WED}`);
    const states = Object.values(s.written).map((w) => w.s);
    const done = Math.floor(BATCH_REQUESTS_MAX / 2);
    expect(states).toEqual(Array(done).fill('given'));
    expect(sent).toHaveLength(done * 2);
    // The children left over are unmarked: a later batch tries them.
    expect(ids.filter((id) => !s.written[id])).toHaveLength(ids.length - done);
  });

  it('a share post the batch gate refuses was never sent: refused, not unknown', async () => {
    const asked = [];
    const c = new TwoTimTwoClient({ host: 'kvbchurch.twotimtwo.com', username: 'u', password: 'p' }, {
      fetchFn: async (url) => { asked.push(url); return new Response(''); }, gate: () => false,
    });
    const r = await c.giveSpecialShares({ clubberId: '662', calendarId: '368', profileId: '9', token: 'tok', shares: -3, why: 'Spent at the Awana store', expect: 1 });
    expect(r).toEqual({ outcome: 'refused', error: 'batch-only' });
    expect(asked).toEqual([]);
  });
});

describe('batch mode: the calendar step takes its request from the batch gate (IP-20261216-17)', () => {
  it('Tuesday\'s calendar read is counted with the rest of the run', async () => {
    const t = await batchRig();
    const seen = [];
    const refresh = t.core.refreshCalendar.bind(t.core);
    t.core.refreshCalendar = async (o) => { seen.push(t.core.batch.requests); return refresh(o); };
    t.clock.t = Date.parse('2026-10-13T09:00:30Z');
    await runAlarms(t, Date.parse('2026-10-13T11:00:00Z'));
    expect(seen.length).toBeGreaterThanOrEqual(1);
    expect(seen[0]).toBe(1);   // the calendar's own request, counted before it was made
    const run = (await t.call('GET', '/v1/batch/status')).body.runs.find((r) => r.id === `tue:${TUE}`);
    expect(run.requests).toBeLessThanOrEqual(BATCH_REQUESTS_MAX);
  });

  it('past the cap, or on a Wednesday or Sunday, the calendar is not read', async () => {
    const t = await batchRig();
    const b = t.core.batch;
    let reads = 0;
    t.core.refreshCalendar = async () => { reads += 1; return new Response('{}'); };
    b.requests = BATCH_REQUESTS_MAX;
    expect(await b.readCalendar()).toEqual({ ok: false, error: 'batch-only' });
    expect(b.requests).toBe(BATCH_REQUESTS_MAX);
    for (const day of [Date.parse('2026-10-14T09:00:30Z'), Date.parse('2026-10-18T09:00:30Z')]) {
      t.clock.t = day;
      b.requests = 0;
      expect(await b.readCalendar()).toEqual({ ok: false, error: 'batch-only' });
      expect(b.requests).toBe(0);
    }
    expect(reads).toBe(0);
    t.clock.t = Date.parse('2026-10-13T09:00:30Z');
    expect(await b.readCalendar()).toEqual({ ok: true });
    expect(b.requests).toBe(1);
    expect(reads).toBe(1);
  });
});
