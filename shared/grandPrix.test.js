import { describe, expect, it } from 'vitest';
import {
  GP_ADULTS_MAX, GP_CT_B64, GP_PAD, GP_RACERS_PER_SIGNUP, GP_SEASON_DEFAULT, addDays, checkSignup, churchDate, churchMs, closesAt, countdown,
  csvCell, dayWords, deadlineWords, gpMail, icsFor, isDate, leagueFor, minutesBefore, phoneWords, plainOf, purgeAt, raceAt,
  sanitizeSeason, signupState, timeWords,
} from './grandPrix.js';

// The Grand Prix sign-up's rules (docs/GRAND-PRIX-SIGNUP.md).
const S = GP_SEASON_DEFAULT;

describe('Grand Prix: the season', () => {
  it('is the owner’s 2027 season', () => {
    expect(S).toMatchObject({ season: '2027', closes: { date: '2027-03-06', at: '14:00' }, build: { date: '2027-03-06', from: '14:00', to: '16:00' }, race: { date: '2027-03-20', at: '14:00', checkInMinutes: 10 } });
    expect(S.leagues).toEqual([{ id: 'junior', name: 'Junior', min: 2, max: 7 }, { id: 'senior', name: 'Senior', min: 8, max: 13 }]);
    expect(Object.isFrozen(S)).toBe(true);
  });

  it('the league comes from the age', () => {
    expect(leagueFor(2, S)?.id).toBe('junior');
    expect(leagueFor('7', S)?.id).toBe('junior');
    expect(leagueFor(8, S)?.id).toBe('senior');
    expect(leagueFor(13, S)?.id).toBe('senior');
    expect(leagueFor(1, S)).toBeNull();
    expect(leagueFor(14, S)).toBeNull();
    expect(leagueFor('7.5', S)).toBeNull();
    expect(leagueFor('', S)).toBeNull();
  });

  it('cleans a season: bad dates, times and overlapping ages keep the old values; the season is the race year', () => {
    const s = sanitizeSeason({ race: { date: '2028-02-30', at: '25:00' }, build: { from: '16:00', to: '14:00' }, closes: { date: 'soon', at: '9' }, leagues: [{ id: 'junior', min: 2, max: 9 }, { id: 'senior', min: 8, max: 13 }] });
    expect(s).toEqual(sanitizeSeason(S));
    const t = sanitizeSeason({ race: { date: '2028-03-18', at: '13:30', where: '  Gym  ' }, closes: { date: '2028-03-15', at: '18:30' }, leagues: [{ id: 'junior', min: 3, max: 8 }, { id: 'senior', min: 9, max: 14 }] });
    expect(t.season).toBe('2028');
    expect(t.race).toMatchObject({ date: '2028-03-18', at: '13:30', where: 'Gym' });
    expect(t.leagues.map((l) => [l.min, l.max])).toEqual([[3, 8], [9, 14]]);
    expect(isDate('2027-02-29')).toBe(false);
    expect(isDate('2028-02-29')).toBe(true);
  });
});

describe('Grand Prix: time at the church', () => {
  it('turns Eastern wall times into instants across daylight saving', () => {
    expect(new Date(raceAt(S)).toISOString()).toBe('2027-03-20T18:00:00.000Z');   // EDT
    expect(new Date(churchMs('2027-03-06', '14:00')).toISOString()).toBe('2027-03-06T19:00:00.000Z');   // EST
    expect(new Date(closesAt(S)).toISOString()).toBe('2027-03-06T19:00:00.000Z');   // build day starts, EST
    expect(churchDate(Date.parse('2027-03-18T03:59:59Z'))).toBe('2027-03-17');
    expect(addDays('2027-02-28')).toBe('2027-03-01');
    expect(new Date(purgeAt(S)).toISOString().slice(0, 10)).toBe('2027-05-20');
  });

  it('says the dates in plain words', () => {
    expect(dayWords('2027-03-20')).toBe('Saturday, March 20');
    expect(dayWords('2027-03-17', { short: true })).toBe('Wed, Mar 17');
    expect(timeWords('14:00')).toBe('2 PM');
    expect(timeWords('13:50')).toBe('1:50 PM');
    expect(timeWords('12:00')).toBe('noon');
    expect(timeWords('09:05')).toBe('9:05 AM');
    expect(minutesBefore('14:00', 10)).toBe('13:50');
  });

  it('the deadline’s words and whether a sign-up is taken', () => {
    expect(deadlineWords(S, Date.parse('2027-01-10T15:00:00Z'))).toBe('Sign-ups close Sat, Mar 6 at 2 PM, when build day starts.');
    expect(deadlineWords(S, Date.parse('2027-03-05T15:00:00Z'))).toBe('Sign-ups close tomorrow at 2 PM, when build day starts.');
    expect(deadlineWords(S, Date.parse('2027-03-06T18:59:00Z'))).toBe('Sign-ups close today at 2 PM, when build day starts.');
    expect(deadlineWords(S, Date.parse('2027-03-06T19:00:00Z'))).toBe('Sign-ups are closed.');
    expect(deadlineWords(sanitizeSeason({ ...S, closes: { date: '2027-03-01', at: '20:00' } }), Date.parse('2027-01-10T15:00:00Z'))).toBe('Sign-ups close Mon, Mar 1 at 8 PM.');
    const now = Date.parse('2027-01-10T15:00:00Z');
    expect(signupState(S, { now })).toEqual({ open: true, why: '' });
    expect(signupState(S, { now, keyed: false }).why).toBe('not-set-up');
    expect(signupState(S, { now, open: false }).why).toBe('closed');
    expect(signupState(S, { now, racers: 400 }).why).toBe('full');
    expect(signupState(S, { now: closesAt(S) }).why).toBe('deadline');
  });

  it('counts down to race day', () => {
    expect(countdown(raceAt(S) - (2 * 86400 + 3 * 3600 + 4 * 60 + 5) * 1000, raceAt(S))).toEqual({ days: 2, hours: 3, minutes: 4, seconds: 5, done: false });
    expect(countdown(raceAt(S) + 1000, raceAt(S)).done).toBe(true);
  });
});

describe('Grand Prix: the form', () => {
  const good = () => ({ racers: [{ first: ' Ada ', last: 'Lovelace', age: '6' }, { first: 'Ben', last: 'Lovelace', age: 9 }], parent: { name: 'Pat', phone: '207 555 0123', email: ' Pat@Example.org ' }, build: true, adults: '2' });

  it('a good sign-up is cleaned', () => {
    const r = checkSignup(good(), S);
    expect(r.ok).toBe(true);
    expect(r.record).toEqual({ v: 1, racers: [{ first: 'Ada', last: 'Lovelace', age: 6 }, { first: 'Ben', last: 'Lovelace', age: 9 }], parent: { name: 'Pat', phone: '(207) 555-0123', email: 'pat@example.org' }, build: true, adults: 2 });
    expect(plainOf(/** @type {any} */ (r.record), S)).toEqual({ racers: [{ league: 'junior' }, { league: 'senior' }], build: true, adults: 2 });
  });

  it('names each problem beside its field', () => {
    const f = good();
    f.racers[0] = { first: '', last: '', age: '15' };
    f.racers[1].age = 'six';
    f.parent = { name: '', phone: '555', email: 'nope' };
    f.adults = '9';
    const r = checkSignup(f, S);
    expect(r.ok).toBe(false);
    expect(Object.keys(r.errors).sort()).toEqual(['adults', 'parent.email', 'parent.name', 'parent.phone', 'racer.0.age', 'racer.0.first', 'racer.0.last', 'racer.1.age']);
    expect(r.errors['racer.0.age']).toMatch(/13 and under/);
    expect(checkSignup({ ...good(), racers: [] }, S).errors.racers).toBeTruthy();
    expect(checkSignup({ ...good(), racers: Array(GP_RACERS_PER_SIGNUP + 1).fill(good().racers[0]) }, S).errors.racers).toBeTruthy();
    expect(checkSignup({ ...good(), adults: String(GP_ADULTS_MAX) }, S).ok).toBe(true);
    expect(phoneWords('+1 (207) 555-0123')).toBe('(207) 555-0123');
  });

  it('the longest sign-up still fits the sealed size', () => {
    const long = 'Ŵ'.repeat(40);
    const r = checkSignup({ racers: Array(GP_RACERS_PER_SIGNUP).fill({ first: long, last: long, age: '9' }), parent: { name: long + long, phone: '207-555-0123 ext 99', email: `${'a'.repeat(100)}@example.org` }, build: true, adults: '6' }, S);
    expect(r.ok).toBe(true);
    expect(new TextEncoder().encode(JSON.stringify(r.record)).length).toBeLessThan(GP_PAD - 4);
    expect(GP_CT_B64).toBe(Math.ceil((GP_PAD + 16) / 3) * 4);
  });
});

describe('Grand Prix: the calendar file and the email', () => {
  it('the .ics has race day, and build day only when ticked, no names, CRLF and folded', () => {
    const race = icsFor(S, { cars: [4, 5], now: 0 });
    expect(race).toContain('DTSTART:20270320T180000Z');
    expect(race).toContain('Cars #4\\, #5');
    expect(race).not.toContain('build day');
    const both = icsFor(S, { build: true, now: 0 });
    expect(both).toContain('SUMMARY:Awana Grand Prix build day');
    expect(both).toContain('DTSTART:20270306T190000Z');
    expect(both.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    expect(both.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(icsFor(S, { which: 'all', now: 0 })).toContain('car check-in');
  });

  it('the email has the count, the car numbers, the dates and the link, never a name', () => {
    const link = 'https://awana.kvbchurch.org/grandprix/#edit=a.b.c';
    const m = gpMail({ season: S, cars: [{ n: 7, league: 'junior' }], build: true, adults: 2, link });
    expect(m.subject).toBe("You're in! Awana Grand Prix 2027");
    expect(m.text).toContain('1 racer.');
    expect(m.text).toContain('Car #7 (Junior league)');
    expect(m.text).toContain('Build day: Saturday, March 6, 2 PM to 4 PM');
    expect(m.text).toContain('Race day: Saturday, March 20, 2 PM sharp');
    expect(m.text).toContain('Adult League: 2 interested, $5 each at check-in.');
    expect(m.text).toContain(link);
    expect(m.text).toContain('You can add racers until Sat, Mar 6 at 2 PM, when build day starts.');
    expect(m.html).toContain(link);
    expect(m.html).toContain('#7');
    const u = gpMail({ season: S, cars: [{ n: 1, league: 'junior' }, { n: 2, league: 'senior' }], build: false, link, changed: true });
    expect(u.subject).toMatch(/^Updated/);
    expect(u.text).toContain('2 racers');
    expect(u.text).not.toContain('Build day');
    expect(u.text).not.toContain('Adult League');
  });

  it('a CSV cell defuses formulas', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('+1 207')).toBe("'+1 207");
    expect(csvCell('-3')).toBe("'-3");
    expect(csvCell('@x')).toBe("'@x");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
  });
});
