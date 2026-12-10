import { describe, expect, it } from 'vitest';
import { SyncCore } from '../src/sync.js';
import { SCORE_KEY } from '../src/scoreboard.js';
import { cleanBoard, clockReading } from '../../shared/scoreboard.js';
import { memoryStore, signInV2 } from './helpers.js';

// The game time scoreboard (src/routes.md 10.17): a session each, scores per
// club per night, the winner on End or a switch, a stopwatch on the Worker's
// clock, and a doorbell carrying the board on every change.

async function setup(start = '2026-11-04T23:10:00Z') {
  const storage = memoryStore();
  const frames = [];
  let now = Date.parse(start);
  const core = new SyncCore({
    storage,
    env: { INITIAL_PASSPHRASE: 'kennebec' },
    now: () => now,
    broadcast: (text) => { frames.push(JSON.parse(text)); return 1; },
    liveScreens: () => new Set(),
  });
  const session = (await signInV2(core)).body.session;
  const call = async (method, path, body, auth = session) => {
    const res = await core.handle(new Request(`https://sync.test${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${auth}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }), '10.0.0.1');
    return { status: res.status, body: await res.json() };
  };
  const rings = () => frames.filter((f) => f.e === 'changed' && f.d.what === 'scoreboard');
  return { core, storage, call, rings, tick: (ms) => { now += ms; }, setNow: (iso) => { now = Date.parse(iso); }, now: () => now };
}

const point = (s, club, team, delta = 1) => s.call('POST', '/v1/scoreboard/point', { club, team, delta });

describe('the game time scoreboard', () => {
  it('starts empty for tonight and needs the passphrase', async () => {
    const s = await setup();
    const a = await s.call('GET', '/v1/scoreboard');
    expect(a.status).toBe(200);
    expect(a.body.board.night).toBe('2026-11-04');
    expect(a.body.board.active).toBe(null);
    expect(a.body.board.scores.tnt).toMatchObject({ blue: 0, red: 0, yellow: 0, green: 0 });
    expect(a.body.board.setups.tnt).toBe('four');
    expect(a.body.serverNow).toBe(s.now());
    for (const [m, p, b] of [['GET', '/v1/scoreboard'], ['POST', '/v1/scoreboard/club', { club: 'tnt' }], ['POST', '/v1/scoreboard/point', { club: 'tnt', team: 'red', delta: 1 }], ['POST', '/v1/scoreboard/end', {}], ['POST', '/v1/scoreboard/clock', { op: 'clear' }]]) {
      expect((await s.call(m, p, b, null)).status).toBe(401);
    }
  });

  it('scores only the club that is up, never below 0, and keeps each club its own', async () => {
    const s = await setup();
    expect((await point(s, 'tnt', 'red')).body.reason).toBe('not-active');
    await s.call('POST', '/v1/scoreboard/club', { club: 'tnt' });
    await point(s, 'tnt', 'red');
    await point(s, 'tnt', 'red');
    await point(s, 'tnt', 'blue', -1);   // already 0: no change, no ring
    const sparksMiss = await point(s, 'sparks', 'blue');
    expect(sparksMiss.status).toBe(409);
    expect(sparksMiss.body.board.active).toBe('tnt');
    const b = (await s.call('GET', '/v1/scoreboard')).body.board;
    expect(b.scores.tnt).toMatchObject({ blue: 0, red: 2, yellow: 0, green: 0 });
    expect(b.scores.sparks).toMatchObject({ blue: 0, red: 0, yellow: 0, green: 0 });
    expect((await s.storage.get(SCORE_KEY)).scores.tnt.red).toBe(2);
    expect(s.rings().length).toBe(3);   // club + two points
  });

  it('two phones tapping at once both count', async () => {
    const s = await setup();
    await s.call('POST', '/v1/scoreboard/club', { club: 'sparks' });
    await Promise.all(Array.from({ length: 25 }, () => point(s, 'sparks', 'green')));
    expect((await s.call('GET', '/v1/scoreboard')).body.board.scores.sparks.green).toBe(25);
  });

  it('a tap sent again with the same id (its answer was lost) counts once (owner 2026-11-06)', async () => {
    const s = await setup();
    await s.call('POST', '/v1/scoreboard/club', { club: 'tnt' });
    const tap = { club: 'tnt', team: 'red', delta: 1, id: 'tap-aaaa-0001' };
    await s.call('POST', '/v1/scoreboard/point', tap);
    const again = await s.call('POST', '/v1/scoreboard/point', tap);
    expect(again.status).toBe(200);
    expect(again.body.board.scores.tnt.red).toBe(1);
    await Promise.all([1, 2, 3].map(() => s.call('POST', '/v1/scoreboard/point', { ...tap, id: 'tap-bbbb-0002' })));
    expect((await s.call('GET', '/v1/scoreboard')).body.board.scores.tnt.red).toBe(2);
    // A different id is a different tap; a malformed id is ignored (the tap still counts).
    await s.call('POST', '/v1/scoreboard/point', { ...tap, id: 'tap-cccc-0003' });
    await s.call('POST', '/v1/scoreboard/point', { ...tap, id: 'x' });
    expect((await s.call('GET', '/v1/scoreboard')).body.board.scores.tnt.red).toBe(4);
  });

  it('refuses anything that is not a club, a team or a single point', async () => {
    const s = await setup();
    await s.call('POST', '/v1/scoreboard/club', { club: 'tnt' });
    expect((await s.call('POST', '/v1/scoreboard/club', { club: 'trek' })).status).toBe(400);
    expect((await point(s, 'tnt', 'purple')).body.reason).toBe('not-playing');
    expect((await s.call('POST', '/v1/scoreboard/point', { club: 'tnt', team: 7, delta: 1 })).status).toBe(400);
    expect((await point(s, 'tnt', 'red', 5)).status).toBe(400);
  });

  it('End plays the winner and leaves the projector to its schedule; a switch plays the old club\'s winner first', async () => {
    const s = await setup();
    await s.call('POST', '/v1/scoreboard/club', { club: 'tnt' });
    await point(s, 'tnt', 'yellow');
    const sw = (await s.call('POST', '/v1/scoreboard/club', { club: 'sparks' })).body.board;
    expect(sw.active).toBe('sparks');
    expect(sw.finale).toMatchObject({ club: 'tnt', scores: { blue: 0, red: 0, yellow: 1, green: 0 } });
    const firstFinale = sw.finale.id;
    await point(s, 'sparks', 'blue');
    const end = (await s.call('POST', '/v1/scoreboard/end', {})).body.board;
    expect(end.active).toBe(null);
    expect(end.finale.club).toBe('sparks');
    expect(end.finale.id).toBeGreaterThan(firstFinale);
    // Flipping back keeps T&T's scores.
    const back = (await s.call('POST', '/v1/scoreboard/club', { club: 'tnt' })).body.board;
    expect(back.scores.tnt.yellow).toBe(1);
  });

  it('no winner screen for a game nobody scored in', async () => {
    const s = await setup();
    await s.call('POST', '/v1/scoreboard/club', { club: 'cubbies' });
    const b = (await s.call('POST', '/v1/scoreboard/end', {})).body.board;
    expect(b.active).toBe(null);
    expect(b.finale).toBe(null);
  });

  it('starts over the next night', async () => {
    const s = await setup();
    await s.call('POST', '/v1/scoreboard/club', { club: 'tnt' });
    await point(s, 'tnt', 'green');
    s.setNow('2026-11-12T00:10:00Z');   // 7:10 pm Eastern, Wednesday 2026-11-11
    const b = (await s.call('GET', '/v1/scoreboard')).body.board;
    expect(b.night).toBe('2026-11-11');
    expect(b.active).toBe(null);
    expect(b.scores.tnt.green).toBe(0);
  });

  it('every change rings the doorbell with the board itself (numbers only)', async () => {
    const s = await setup();
    await s.call('POST', '/v1/scoreboard/club', { club: 'tnt' });
    await point(s, 'tnt', 'blue');
    const last = s.rings().at(-1).d;
    expect(last.rev).toBe(last.board.rev);
    expect(cleanBoard(last.board)).toEqual(last.board);
    expect(last.board.scores.tnt.blue).toBe(1);
    expect(JSON.stringify(last)).not.toMatch(/[a-z]+@|first|name/i);
  });

  it('the stopwatch runs on the Worker\'s clock, pauses and resumes exactly', async () => {
    const s = await setup();
    const start = (await s.call('POST', '/v1/scoreboard/clock', { op: 'start', kind: 'stopwatch' })).body;
    expect(start.board.clock).toMatchObject({ kind: 'stopwatch', startedAt: s.now(), elapsedMs: 0 });
    s.tick(12345);
    const paused = (await s.call('POST', '/v1/scoreboard/clock', { op: 'pause' })).body.board.clock;
    expect(paused.elapsedMs).toBe(12345);
    expect(paused.startedAt).toBe(null);
    s.tick(60000);   // paused: nothing runs
    await s.call('POST', '/v1/scoreboard/clock', { op: 'resume' });
    s.tick(655);
    const b = (await s.call('GET', '/v1/scoreboard')).body;
    expect(clockReading(b.board.clock, b.serverNow).ms).toBe(13000);
    expect((await s.call('POST', '/v1/scoreboard/clock', { op: 'clear' })).body.board.clock).toBe(null);
  });

  it('the timer counts down to 0 and stays there; a finished timer cannot resume', async () => {
    const s = await setup();
    expect((await s.call('POST', '/v1/scoreboard/clock', { op: 'start', kind: 'timer', durationMs: 500 })).status).toBe(400);
    expect((await s.call('POST', '/v1/scoreboard/clock', { op: 'start', kind: 'timer', durationMs: 61 * 60000 })).status).toBe(400);
    await s.call('POST', '/v1/scoreboard/clock', { op: 'start', kind: 'timer', durationMs: 60000 });
    s.tick(45200);
    let b = (await s.call('GET', '/v1/scoreboard')).body;
    expect(clockReading(b.board.clock, b.serverNow)).toMatchObject({ ms: 14800, running: true, done: false });
    s.tick(20000);
    b = (await s.call('GET', '/v1/scoreboard')).body;
    expect(clockReading(b.board.clock, b.serverNow)).toMatchObject({ ms: 0, running: false, done: true });
    const paused = (await s.call('POST', '/v1/scoreboard/clock', { op: 'pause' })).body.board.clock;
    expect(paused.elapsedMs).toBe(60000);   // never past its length
    const resumed = (await s.call('POST', '/v1/scoreboard/clock', { op: 'resume' })).body.board.clock;
    expect(resumed.startedAt).toBe(null);
  });

  it('a clock works with no club up (any game time)', async () => {
    const s = await setup();
    const b = (await s.call('POST', '/v1/scoreboard/clock', { op: 'start', kind: 'stopwatch' })).body.board;
    expect(b.active).toBe(null);
    expect(b.clock.kind).toBe('stopwatch');
    expect((await s.call('POST', '/v1/scoreboard/clock', { op: 'pause' })).status).toBe(200);
    expect((await s.call('POST', '/v1/scoreboard/clock', { op: 'twist' })).status).toBe(400);
  });
});

describe('team setups (owner 2026-11-05: Boys vs Girls, Red vs Green, Blue vs Yellow, Leaders vs Kids)', () => {
  it('a setup is per club, scores only its own teams, and lasts the night', async () => {
    const s = await setup();
    await s.call('POST', '/v1/scoreboard/club', { club: 'tnt' });
    const b = (await s.call('POST', '/v1/scoreboard/setup', { club: 'tnt', setup: 'boys-girls', keep: false })).body.board;
    expect(b.setups).toEqual({ tnt: 'boys-girls', sparks: 'four', cubbies: 'four' });
    expect((await point(s, 'tnt', 'boys')).status).toBe(200);
    expect((await point(s, 'tnt', 'red')).body.reason).toBe('not-playing');
    expect((await s.call('POST', '/v1/scoreboard/setup', { club: 'tnt', setup: 'pink-purple' })).status).toBe(400);
    s.setNow('2026-11-12T00:10:00Z');
    expect((await s.call('GET', '/v1/scoreboard')).body.board.setups.tnt).toBe('four');
  });

  it('a new setup at 0 plays the old game\'s winner first; keep carries matching teams over', async () => {
    const s = await setup();
    await s.call('POST', '/v1/scoreboard/club', { club: 'sparks' });
    await point(s, 'sparks', 'red');
    await point(s, 'sparks', 'red');
    await point(s, 'sparks', 'green');
    const kept = (await s.call('POST', '/v1/scoreboard/setup', { club: 'sparks', setup: 'red-green', keep: true })).body.board;
    expect(kept.finale).toBe(null);
    expect([kept.scores.sparks.red, kept.scores.sparks.green]).toEqual([2, 1]);
    const fresh = (await s.call('POST', '/v1/scoreboard/setup', { club: 'sparks', setup: 'four', keep: false })).body.board;
    expect(fresh.finale).toMatchObject({ club: 'sparks', teams: ['red', 'green'] });
    expect(fresh.finale.scores.red).toBe(2);
    expect(fresh.scores.sparks).toMatchObject({ blue: 0, red: 0, yellow: 0, green: 0 });
    expect(fresh.active).toBe('sparks');
  });

  it('End on a two-team game names those two teams', async () => {
    const s = await setup();
    await s.call('POST', '/v1/scoreboard/club', { club: 'cubbies' });
    await s.call('POST', '/v1/scoreboard/setup', { club: 'cubbies', setup: 'leaders-kids', keep: false });
    await point(s, 'cubbies', 'kids');
    const b = (await s.call('POST', '/v1/scoreboard/end', {})).body.board;
    expect(b.finale.teams).toEqual(['leaders', 'kids']);
  });
});

describe('the sound switch (owner 2026-11-05: "add the sound switch")', () => {
  it('turns the projector\'s scoreboard sounds on and off, rings, and stays on the next night', async () => {
    const s = await setup();
    expect((await s.call('GET', '/v1/scoreboard')).body.board.sounds).toBe(false);
    const on = (await s.call('POST', '/v1/scoreboard/sounds', { on: true })).body.board;
    expect(on.sounds).toBe(true);
    expect(s.rings().at(-1).d.board.sounds).toBe(true);
    expect((await s.call('POST', '/v1/scoreboard/sounds', { on: 'yes' })).status).toBe(400);
    expect((await s.call('POST', '/v1/scoreboard/sounds', { on: true }, null)).status).toBe(401);
    s.setNow('2026-11-12T00:10:00Z');
    const next = (await s.call('GET', '/v1/scoreboard')).body.board;
    expect(next.night).toBe('2026-11-11');
    expect(next.sounds).toBe(true);
    expect((await s.call('POST', '/v1/scoreboard/sounds', { on: false })).body.board.sounds).toBe(false);
  });
});

describe('game brackets (owner 2026-12-02: "live game brackets")', () => {
  const B = '/v1/scoreboard/bracket';
  const start = (s, body = {}) => s.call('POST', B, { club: 'tnt', teams: ['blue', 'red', 'yellow', 'green'], ...body });
  const win = (s, match, team, id) => s.call('POST', `${B}/win`, { club: 'tnt', match, team, ...(id ? { id } : {}) });
  const up = async (s) => { await s.call('POST', '/v1/scoreboard/club', { club: 'tnt' }); };

  it('starts for the club that is up, in the setup\'s order, from 2 or more of its teams', async () => {
    const s = await setup();
    expect((await start(s)).body.reason).toBe('not-active');
    await up(s);
    const r = await start(s, { teams: ['green', 'blue', 'red'], third: true });
    expect(r.status).toBe(200);
    const b = r.body.board.brackets.tnt;
    expect(b.teams).toEqual(['blue', 'red', 'green']);   // the setup's order, not the phone's
    expect(b.third).toBe(false);                          // 3 teams: no third-place match
    expect(r.body.board.bracketSeq).toBe(1);
    expect(s.rings().at(-1).d.board.brackets.tnt.id).toBe(1);
    expect((await start(s, { teams: ['red'] })).status).toBe(400);
    expect((await start(s, { teams: 'red' })).status).toBe(400);
    expect((await start(s, { teams: ['red', 'boys'] })).body.reason).toBe('not-playing');
    expect((await s.call('POST', B, { club: 'x', teams: ['red', 'blue'] })).status).toBe(400);
    expect((await s.call('POST', B, { club: 'tnt', teams: ['red', 'blue'] }, null)).status).toBe(401);
    expect((await start(s, { third: true })).body.board.brackets.tnt.third).toBe(true);
  });

  it('a shuffle is seeded by the night, the club and the counter, never random', async () => {
    const orders = [];
    for (let run = 0; run < 2; run++) {
      const s = await setup();
      await up(s);
      const seen = [];
      for (let i = 0; i < 6; i++) seen.push((await start(s, { shuffle: true })).body.board.brackets.tnt.teams.join());
      orders.push(seen);
    }
    expect(orders[0]).toEqual(orders[1]);                 // the same night repeats exactly
    expect(new Set(orders[0]).size).toBeGreaterThan(1);   // and the counter changes the order
  });

  it('a winner tap moves the line along, counts once by id, refuses what cannot be', async () => {
    const s = await setup();
    await up(s);
    await start(s);
    const w = await win(s, 'r0m0', 'green', 'win-aaaa-0001');
    expect(w.body.board.brackets.tnt.results).toEqual([{ match: 'r0m0', team: 'green' }]);
    const revBefore = w.body.board.rev;
    const again = await win(s, 'r0m0', 'green', 'win-aaaa-0001');
    expect(again.status).toBe(200);
    expect(again.body.board.rev).toBe(revBefore);          // no second change, no second ring
    expect((await win(s, 'r0m0', 'green')).body.board.rev).toBe(revBefore);
    const decided = await win(s, 'r0m0', 'blue');
    expect(decided.status).toBe(409);
    expect(decided.body.reason).toBe('decided');
    expect(decided.body.board.brackets.tnt).not.toBeNull();   // the board rides the refusal
    expect((await win(s, 'r1m0', 'green')).body.reason).toBe('not-ready');
    expect((await win(s, 'r0m1', 'blue')).body.reason).toBe('not-in-match');
    expect((await win(s, 'r5m5', 'blue')).body.reason).toBe('no-match');
    expect((await s.call('POST', `${B}/win`, { club: 'tnt', match: 3 })).status).toBe(400);
    expect((await s.call('POST', `${B}/win`, { club: 'sparks', match: 'r0m0', team: 'red' })).body.reason).toBe('no-bracket');
  });

  it('plays a bracket through to a champion and takes the last tap back', async () => {
    const s = await setup();
    await up(s);
    await start(s);
    await win(s, 'r0m0', 'blue');
    await win(s, 'r0m1', 'red');
    const final = await win(s, 'r1m0', 'red');
    expect(final.body.board.brackets.tnt.results).toHaveLength(3);
    const undo = await s.call('POST', `${B}/undo`, { club: 'tnt', match: 'r1m0', id: 'und-aaaa-0001' });
    expect(undo.body.board.brackets.tnt.results).toHaveLength(2);
    // the same undo sent again (id, or just the match): nothing more is taken back
    expect((await s.call('POST', `${B}/undo`, { club: 'tnt', match: 'r1m0', id: 'und-aaaa-0001' })).body.board.brackets.tnt.results).toHaveLength(2);
    expect((await s.call('POST', `${B}/undo`, { club: 'tnt', match: 'r1m0' })).body.board.brackets.tnt.results).toHaveLength(2);
    // with no match named the last one goes; with none left it is a quiet no-op
    expect((await s.call('POST', `${B}/undo`, { club: 'tnt' })).body.board.brackets.tnt.results).toHaveLength(1);
    expect((await s.call('POST', `${B}/undo`, { club: 'sparks' })).body.reason).toBe('no-bracket');
    expect((await s.call('POST', `${B}/undo`, { club: 'tnt', match: 7 })).status).toBe(400);
  });

  it('refuses a win or undo made against an earlier bracket (IP-20261209-01)', async () => {
    const s = await setup();
    await up(s);
    const first = (await start(s)).body.board.brackets.tnt.id;
    // the phone's tap for the first bracket is on its way (or its answer was lost)...
    const second = (await start(s)).body.board.brackets.tnt.id;
    expect(second).not.toBe(first);
    const revBefore = (await s.call('GET', '/v1/scoreboard')).body.board.rev;
    const ringsBefore = s.rings().length;
    // ...and lands on the new bracket, whose match has the same id: refused, final
    const stale = await s.call('POST', `${B}/win`, { club: 'tnt', match: 'r0m0', team: 'blue', id: 'win-old-00001', bracket: first });
    expect(stale.status).toBe(409);
    expect(stale.body.reason).toBe('stale');
    expect(stale.body.board.brackets.tnt.results).toEqual([]);   // the board rides the refusal
    expect(stale.body.board.rev).toBe(revBefore);
    expect(s.rings()).toHaveLength(ringsBefore);                  // the wall never hears it
    // the same tap id is not spent by the refusal, and a tap for the running bracket is taken
    const ok = await s.call('POST', `${B}/win`, { club: 'tnt', match: 'r0m0', team: 'blue', id: 'win-new-00001', bracket: second });
    expect(ok.status).toBe(200);
    expect(ok.body.board.brackets.tnt.results).toEqual([{ match: 'r0m0', team: 'blue' }]);
    // an undo for the earlier bracket never takes back the new bracket's tap
    const undo = await s.call('POST', `${B}/undo`, { club: 'tnt', match: 'r0m0', id: 'und-old-00001', bracket: first });
    expect(undo.status).toBe(409);
    expect(undo.body.reason).toBe('stale');
    expect(undo.body.board.brackets.tnt.results).toHaveLength(1);
    // a bracket id of another type is not the running one either
    expect((await s.call('POST', `${B}/win`, { club: 'tnt', match: 'r0m1', team: 'red', bracket: String(second) })).body.reason).toBe('stale');
    // an older phone sends no bracket id: taken as before
    expect((await s.call('POST', `${B}/undo`, { club: 'tnt', match: 'r0m0' })).body.board.brackets.tnt.results).toHaveLength(0);
    expect((await win(s, 'r0m1', 'red')).body.board.brackets.tnt.results).toEqual([{ match: 'r0m1', team: 'red' }]);
  });

  it('rings every change and ends on its own, on End, on a switch and on a new setup', async () => {
    const s = await setup();
    await up(s);
    await start(s);
    await win(s, 'r0m0', 'blue');
    expect(cleanBoard(s.rings().at(-1).d.board).brackets.tnt.results).toHaveLength(1);
    expect((await s.call('POST', `${B}/end`, { club: 'tnt' })).body.board.brackets.tnt).toBeNull();
    expect((await s.call('POST', `${B}/end`, { club: 'x' })).status).toBe(400);
    // End game takes the club's bracket with it (and no finale when nobody scored)
    await start(s);
    const ended = (await s.call('POST', '/v1/scoreboard/end', {})).body.board;
    expect(ended.brackets.tnt).toBeNull();
    expect(ended.finale).toBeNull();
    // a switch to another club
    await up(s);
    await start(s);
    expect((await s.call('POST', '/v1/scoreboard/club', { club: 'sparks' })).body.board.brackets.tnt).toBeNull();
    // a new setup: the old teams' bracket is over
    await s.call('POST', '/v1/scoreboard/club', { club: 'tnt' });
    await start(s);
    expect((await s.call('POST', '/v1/scoreboard/setup', { club: 'tnt', setup: 'red-green', keep: true })).body.board.brackets.tnt).toBeNull();
    // two teams are just a final
    await start(s, { teams: ['red', 'green'] });
    const two = (await win(s, 'r0m0', 'green')).body.board.brackets.tnt;
    expect(two.results).toEqual([{ match: 'r0m0', team: 'green' }]);
  });

  it('starts over the next night with no bracket and the counter at 0', async () => {
    const s = await setup();
    await up(s);
    await start(s);
    s.setNow('2026-11-06T00:10:00Z');
    const next = (await s.call('GET', '/v1/scoreboard')).body.board;
    expect(next.brackets).toEqual({ tnt: null, sparks: null, cubbies: null });
    expect(next.bracketSeq).toBe(0);
  });

  it('carries numbers and team ids only', async () => {
    const s = await setup();
    await up(s);
    await start(s);
    await win(s, 'r0m0', 'blue');
    expect(JSON.stringify(s.rings().at(-1).d.board.brackets)).toMatch(/^\{"tnt":\{"id":1,"club":"tnt","teams":\["blue","red","yellow","green"\],"third":false,"results":\[\{"match":"r0m0","team":"blue"\}\],"at":\d+\},"sparks":null,"cubbies":null\}$/);
  });
});
