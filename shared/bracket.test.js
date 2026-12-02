import { describe, expect, it } from 'vitest';
import {
  bracketAdvance,
  bracketChampion,
  bracketFinale,
  bracketUndo,
  bracketView,
  cleanBoard,
  cleanBracket,
  emptyBoard,
  makeBracket,
  matchWords,
  roundLabel,
  seedOrder,
  shuffleTeams,
} from './scoreboard.js';

// Game brackets (owner 2026-12-02): the pure rules in shared/scoreboard.js.

const ALL = ['blue', 'red', 'yellow', 'green', 'boys', 'girls', 'leaders', 'kids'];
const make = (n, extra = {}) => makeBracket({ id: 1, club: 'tnt', teams: ALL.slice(0, n), ...extra });

/** Plays every match, the first team of each, in the order the view says; returns the bracket. */
function playOut(b0) {
  let b = b0;
  for (let guard = 0; guard < 20; guard++) {
    const v = bracketView(b);
    if (!v.current) break;
    b = bracketAdvance(b, v.current.id, v.current.a).bracket;
  }
  return b;
}

describe('seedOrder', () => {
  it('places the seeds so 1 and 2 only meet in the final', () => {
    expect(seedOrder(2)).toEqual([1, 2]);
    expect(seedOrder(4)).toEqual([1, 4, 2, 3]);
    expect(seedOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
  });
});

describe('makeBracket', () => {
  it('takes 2 to 8 different known teams', () => {
    expect(make(1)).toBeNull();
    expect(makeBracket({ id: 1, club: 'tnt', teams: [...ALL, 'blue'] })).toBeNull();
    for (let n = 2; n <= 8; n++) expect(make(n)).not.toBeNull();
    expect(makeBracket({ id: 1, club: 'tnt', teams: ['red', 'red'] })).toBeNull();
    expect(makeBracket({ id: 1, club: 'tnt', teams: ['red', 'pink'] })).toBeNull();
    expect(makeBracket({ id: 1, club: 'nope', teams: ['red', 'blue'] })).toBeNull();
  });
  it('keeps the third-place match for 4 or more teams only, off by default', () => {
    expect(make(4).third).toBe(false);
    expect(make(4, { third: true }).third).toBe(true);
    expect(make(3, { third: true }).third).toBe(false);
    expect(make(2, { third: true }).third).toBe(false);
  });
});

describe('the tree', () => {
  it('two teams are just a final', () => {
    const v = bracketView(make(2));
    expect(v.rounds.map((r) => r.label)).toEqual(['FINAL']);
    expect(v.current).toMatchObject({ id: 'r0m0', a: 'blue', b: 'red' });
  });

  it('four teams: seed 1 plays 4, 2 plays 3, then the final', () => {
    const v = bracketView(make(4));
    expect(v.rounds.map((r) => r.label)).toEqual(['SEMI-FINAL', 'FINAL']);
    expect(v.rounds[0].matches.map((m) => [m.a, m.b])).toEqual([['blue', 'green'], ['red', 'yellow']]);
    expect(v.current.id).toBe('r0m0');
    expect(v.words.now).toBe('SEMI-FINAL · BLUE vs GREEN');
  });

  it('three teams: the top seed has a bye straight to the final', () => {
    const v = bracketView(make(3));
    const [m0, m1] = v.rounds[0].matches;
    expect(m0).toMatchObject({ a: 'blue', b: null, bye: true, winner: 'blue', ready: false });
    expect(m1).toMatchObject({ a: 'red', b: 'yellow', bye: false });
    expect(v.current.id).toBe('r0m1');
    const b = bracketAdvance(make(3), 'r0m1', 'yellow').bracket;
    expect(bracketView(b).current).toMatchObject({ id: 'r1m0', a: 'blue', b: 'yellow' });
  });

  it('five to seven teams give the top seeds byes; no match ever has two empty sides', () => {
    for (let n = 5; n <= 7; n++) {
      const v = bracketView(make(n));
      expect(v.roundCount).toBe(3);
      const byes = v.rounds[0].matches.filter((m) => m.bye);
      expect(byes).toHaveLength(8 - n);
      for (const m of v.rounds[0].matches) expect(m.a !== null || m.b !== null).toBe(true);
      // bye teams are the top seeds
      expect(byes.map((m) => m.winner)).toEqual(ALL.slice(0, 8 - n));
    }
    // 5 teams: one play-in, 4 v 5
    expect(bracketView(make(5)).current).toMatchObject({ a: 'green', b: 'boys' });
  });

  it('eight teams play quarter-finals, semi-finals and a final', () => {
    const v = bracketView(make(8));
    expect(v.rounds.map((r) => r.label)).toEqual(['QUARTER-FINAL', 'SEMI-FINAL', 'FINAL']);
    expect(v.rounds.map((r) => r.matches.length)).toEqual([4, 2, 1]);
    expect(v.rounds[0].matches.map((m) => [m.a, m.b])).toEqual([
      ['blue', 'kids'], ['green', 'boys'], ['red', 'leaders'], ['yellow', 'girls'],
    ]);
  });

  it('names the rounds', () => {
    expect([0, 1, 2, 3].map((r) => roundLabel(r, 4))).toEqual(['ROUND 1', 'QUARTER-FINAL', 'SEMI-FINAL', 'FINAL']);
    expect(matchWords({ a: 'red', b: null, round: 0, third: false }, 2)).toBe('SEMI-FINAL · RED vs BYE');
    expect(matchWords({ a: 'red', b: 'blue', round: 1, third: true }, 2)).toBe('THIRD PLACE · RED vs BLUE');
  });
});

describe('advance, undo and the champion', () => {
  it('moves a winner along and finds the champion', () => {
    let b = make(4);
    b = bracketAdvance(b, 'r0m0', 'green', 111).bracket;
    expect(b.at).toBe(111);
    // the final waits for the other semi-final: it is no bye and has no winner yet
    expect(bracketView(b).rounds[1].matches[0]).toMatchObject({ a: 'green', b: null, ready: false, bye: false, winner: null });
    expect(bracketView(b).champion).toBeNull();
    expect(bracketAdvance(b, 'r1m0', 'green')).toEqual({ ok: false, reason: 'not-ready' });
    b = bracketAdvance(b, 'r0m1', 'red').bracket;
    expect(bracketView(b).current).toMatchObject({ id: 'r1m0', a: 'green', b: 'red', round: 1 });
    expect(bracketChampion(b)).toBeNull();
    b = bracketAdvance(b, 'r1m0', 'red').bracket;
    const v = bracketView(b);
    expect(v.champion).toBe('red');
    expect(v.current).toBeNull();
    expect(v.done).toBe(true);
    expect(v.words.status).toBe('RED wins the bracket');
    expect(bracketFinale(b)).toMatchObject({ club: 'tnt', teams: ['red'], champion: 'red' });
    expect(bracketFinale(b).scores.red).toBe(1);
  });

  it('refuses a tap that cannot be right, and counts a repeat once', () => {
    const b = make(4);
    expect(bracketAdvance(b, 'r1m0', 'red')).toEqual({ ok: false, reason: 'not-ready' });
    expect(bracketAdvance(b, 'r9m9', 'red')).toEqual({ ok: false, reason: 'no-match' });
    expect(bracketAdvance(b, 'r0m0', 'red')).toEqual({ ok: false, reason: 'not-in-match' });
    expect(bracketAdvance(null, 'r0m0', 'blue')).toEqual({ ok: false, reason: 'no-bracket' });
    const one = bracketAdvance(b, 'r0m0', 'blue');
    expect(one.changed).toBe(true);
    const again = bracketAdvance(one.bracket, 'r0m0', 'blue');
    expect(again).toMatchObject({ ok: true, changed: false });
    expect(again.bracket.results).toHaveLength(1);
    expect(bracketAdvance(one.bracket, 'r0m0', 'green')).toEqual({ ok: false, reason: 'decided' });
    // a bye is never tapped
    expect(bracketAdvance(make(3), 'r0m0', 'blue')).toEqual({ ok: false, reason: 'no-match' });
  });

  it('undo takes back the last tap only, and a repeated undo does nothing more', () => {
    let b = make(4);
    b = bracketAdvance(b, 'r0m0', 'blue').bracket;
    b = bracketAdvance(b, 'r0m1', 'red').bracket;
    const u = bracketUndo(b, 'r0m1', 5);
    expect(u).toMatchObject({ ok: true, changed: true });
    expect(u.bracket.results).toEqual([{ match: 'r0m0', team: 'blue' }]);
    expect(u.bracket.at).toBe(5);
    // the same undo again (a retry): the last result is now r0m0, so nothing changes
    expect(bracketUndo(u.bracket, 'r0m1')).toMatchObject({ ok: true, changed: false });
    // with no match named, the last one goes
    expect(bracketUndo(u.bracket).bracket.results).toEqual([]);
    expect(bracketUndo(make(4))).toMatchObject({ ok: true, changed: false });
    expect(bracketUndo(null)).toEqual({ ok: false, reason: 'no-bracket' });
  });

  it('undoing the final takes the champion back', () => {
    let b = playOut(make(4));
    expect(bracketChampion(b)).not.toBeNull();
    b = bracketUndo(b, 'r1m0').bracket;
    expect(bracketChampion(b)).toBeNull();
    expect(bracketView(b).current.id).toBe('r1m0');
    expect(bracketFinale(b)).toBeNull();
  });

  it('every size plays out to one champion', () => {
    for (let n = 2; n <= 8; n++) {
      const b = playOut(make(n));
      expect(bracketChampion(b)).not.toBeNull();
      expect(ALL.slice(0, n)).toContain(bracketChampion(b));
      expect(bracketView(b).done).toBe(true);
    }
  });

  it('plays the third-place match before the final, between the semi-final losers', () => {
    let b = make(4, { third: true });
    b = bracketAdvance(b, 'r0m0', 'blue').bracket;
    b = bracketAdvance(b, 'r0m1', 'red').bracket;
    const v = bracketView(b);
    expect(v.current).toMatchObject({ id: 'third', a: 'green', b: 'yellow', third: true });
    expect(v.words.now).toBe('THIRD PLACE · GREEN vs YELLOW');
    b = bracketAdvance(b, 'third', 'yellow').bracket;
    expect(bracketView(b).current.id).toBe('r1m0');
    b = bracketAdvance(b, 'r1m0', 'blue').bracket;
    const done = bracketView(b);
    expect(done.champion).toBe('blue');
    expect(done.thirdMatch.winner).toBe('yellow');
    expect(done.done).toBe(true);
  });

  it('five teams with a third-place match: the semi-final losers still meet', () => {
    let b = make(5, { third: true });
    b = bracketAdvance(b, 'r0m1', 'boys').bracket;   // 4 v 5
    const semis = bracketView(b).rounds[1].matches;
    expect(semis[0]).toMatchObject({ a: 'blue', b: 'boys' });
    b = bracketAdvance(b, 'r1m0', 'blue').bracket;
    b = bracketAdvance(b, 'r1m1', 'yellow').bracket;
    expect(bracketView(b).current).toMatchObject({ id: 'third', a: 'boys', b: 'red' });
  });
});

describe('shuffleTeams', () => {
  it('is the same for the same seed and different for another', () => {
    const teams = ALL.slice(0, 4);
    expect(shuffleTeams(teams, '2026-12-02:tnt:1')).toEqual(shuffleTeams(teams, '2026-12-02:tnt:1'));
    const seen = new Set();
    for (let i = 1; i <= 30; i++) seen.add(shuffleTeams(teams, `2026-12-02:tnt:${i}`).join());
    expect(seen.size).toBeGreaterThan(5);
  });
  it('keeps every team once and leaves the input alone', () => {
    const teams = ALL.slice(0, 8);
    const out = shuffleTeams(teams, 'x');
    expect(out.slice().sort()).toEqual(teams.slice().sort());
    expect(teams).toEqual(ALL.slice(0, 8));
  });
});

describe('cleanBracket and the board', () => {
  it('drops a bracket whose results do not replay', () => {
    const good = bracketAdvance(make(4), 'r0m0', 'blue').bracket;
    expect(cleanBracket(good)).toEqual(good);
    expect(cleanBracket({ ...good, results: [{ match: 'r1m0', team: 'blue' }] })).toBeNull();     // not ready
    expect(cleanBracket({ ...good, results: [{ match: 'r0m0', team: 'red' }] })).toBeNull();       // not in it
    expect(cleanBracket({ ...good, results: [good.results[0], good.results[0]] })).toBeNull();     // twice
    expect(cleanBracket({ ...good, teams: ['blue'] })).toBeNull();
    expect(cleanBracket({ ...good, club: 'sparks' }, 'tnt')).toBeNull();
    expect(cleanBracket('x')).toBeNull();
  });

  it('rides the board, one per club, and a night starts with none', () => {
    const fresh = emptyBoard('2026-12-02');
    expect(fresh.brackets).toEqual({ tnt: null, sparks: null, cubbies: null });
    expect(fresh.bracketSeq).toBe(0);
    const b = emptyBoard('2026-12-02');
    b.brackets.tnt = bracketAdvance(make(4), 'r0m0', 'blue').bracket;
    b.bracketSeq = 1;
    const clean = cleanBoard(JSON.parse(JSON.stringify(b)));
    expect(clean.brackets.tnt.results).toHaveLength(1);
    expect(clean.brackets.sparks).toBeNull();
    expect(clean.bracketSeq).toBe(1);
    // a board from before brackets, and one carrying junk, read as none
    const old = JSON.parse(JSON.stringify(fresh));
    delete old.brackets;
    delete old.bracketSeq;
    expect(cleanBoard(old).brackets.tnt).toBeNull();
    b.brackets.sparks = { id: 2, club: 'sparks', teams: ['red'], results: [] };
    expect(cleanBoard(JSON.parse(JSON.stringify(b))).brackets.sparks).toBeNull();
  });
});
