import { describe, expect, it } from 'vitest';
import {
  GP_CT_B64, GP_PAD, GP_RACERS_PER_SIGNUP, GP_SEASON_DEFAULT, addDays, checkSignup, churchDate, churchMs, closesAt,
  GP_FORWARD_WORDS, GP_NOT_ME_WORDS, csvCell, dayWords, deadlineWords, feeWords, gpMail, icsFor, isDate, leagueFor, minutesBefore, nextSteps, plainOf, purgeAt, raceAt, rangeWords,
  choiceFrom, choiceOf, leagueChoices, paysFee, sanitizeSeason, signupState, timeWords,
} from './grandPrix.js';

// The Grand Prix sign-up's rules (docs/GRAND-PRIX-SIGNUP.md).
const S = GP_SEASON_DEFAULT;

describe('Grand Prix: the season', () => {
  it('is the owner’s 2027 season', () => {
    expect(S).toMatchObject({ season: '2027', feeAge: 19, closes: { date: '2027-02-27', at: '16:00' }, build: { date: '2027-02-27', from: '14:00', to: '16:00' }, race: { date: '2027-03-20', at: '14:00', checkInMinutes: 10 } });
    expect(S.leagues).toEqual([
      { id: 'junior', name: 'Junior', clubs: 'Puggles, Cubbies, Sparks', min: 2, max: 7 },
      { id: 'senior', name: 'Senior', clubs: 'T&T and Trek', min: 8, max: 13 },
      { id: 'adult', name: 'Adult', clubs: 'Journey and adults', min: 14, max: 99 },
    ]);
    expect(Object.isFrozen(S)).toBe(true);
  });

  it('the league comes from the age', () => {
    expect(leagueFor(2, S)?.id).toBe('junior');
    expect(leagueFor('7', S)?.id).toBe('junior');
    expect(leagueFor(8, S)?.id).toBe('senior');
    expect(leagueFor(13, S)?.id).toBe('senior');
    expect(leagueFor(14, S)?.id).toBe('adult');
    expect(leagueFor(45, S)?.id).toBe('adult');
    expect(leagueFor(1, S)).toBeNull();
    expect(leagueFor(100, S)).toBeNull();
    // Kids and students race free (Journey included); 19 and up pay the adult fee.
    expect(paysFee(18, S)).toBe(false);
    expect(paysFee(19, S)).toBe(true);
    expect(feeWords(0)).toBe('');
    expect(feeWords(1)).toBe('Adults are $5. Pay at the check-in desk on a Wednesday before family race day.');
    expect(feeWords(2)).toBe('2 adults: $10. Pay at the check-in desk on a Wednesday before family race day.');
    expect(leagueFor('7.5', S)).toBeNull();
    expect(leagueFor('', S)).toBeNull();
  });

  it('cleans a season: bad dates, times and overlapping ages keep the old values; the season is the race year', () => {
    const s = sanitizeSeason({ race: { date: '2028-02-30', at: '25:00' }, build: { from: '16:00', to: '14:00' }, closes: { date: 'soon', at: '9' }, feeAge: 3, leagues: [{ id: 'junior', min: 2, max: 9 }, { id: 'senior', min: 8, max: 13 }] });
    expect(s).toEqual(sanitizeSeason(S));
    const t = sanitizeSeason({ race: { date: '2028-03-18', at: '13:30', where: '  Gym  ' }, closes: { date: '2028-03-15', at: '18:30' }, feeAge: 21, leagues: [{ id: 'junior', min: 3, max: 8 }, { id: 'senior', min: 9, max: 14 }, { id: 'adult', min: 15, max: 40 }] });
    expect(t.season).toBe('2028');
    expect(t.race).toMatchObject({ date: '2028-03-18', at: '13:30', where: 'Gym' });
    expect(t.leagues.map((l) => [l.min, l.max])).toEqual([[3, 8], [9, 14], [15, 99]]);
    expect(t.feeAge).toBe(21);
    expect(isDate('2027-02-29')).toBe(false);
    expect(isDate('2028-02-29')).toBe(true);
  });
});

describe('Grand Prix: time at the church', () => {
  it('turns Eastern wall times into instants across daylight saving', () => {
    expect(new Date(raceAt(S)).toISOString()).toBe('2027-03-20T18:00:00.000Z');   // EDT
    expect(new Date(churchMs('2027-02-27', '14:00')).toISOString()).toBe('2027-02-27T19:00:00.000Z');   // EST
    expect(new Date(closesAt(S)).toISOString()).toBe('2027-02-27T21:00:00.000Z');   // the end of build day, EST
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
    expect(rangeWords('14:00', '16:00')).toBe('2 to 4 PM');
    expect(rangeWords('11:00', '13:30')).toBe('11 AM to 1:30 PM');
    expect(rangeWords('12:00', '14:00')).toBe('noon to 2 PM');
  });

  it('the deadline’s words and whether a sign-up is taken', () => {
    expect(deadlineWords(S, Date.parse('2027-01-10T15:00:00Z'))).toBe('Sign-ups close Sat, Feb 27 at 4 PM.');
    expect(deadlineWords(S, Date.parse('2027-02-26T15:00:00Z'))).toBe('Sign-ups close tomorrow at 4 PM.');
    expect(deadlineWords(S, Date.parse('2027-02-27T20:59:00Z'))).toBe('Sign-ups close today at 4 PM.');
    expect(deadlineWords(S, Date.parse('2027-02-27T21:00:00Z'))).toBe('Sign-ups are closed.');
    expect(deadlineWords(sanitizeSeason({ ...S, closes: { date: '2027-03-01', at: '20:00' } }), Date.parse('2027-01-10T15:00:00Z'))).toBe('Sign-ups close Mon, Mar 1 at 8 PM.');
    const now = Date.parse('2027-01-10T15:00:00Z');
    expect(signupState(S, { now })).toEqual({ open: true, why: '' });
    expect(signupState(S, { now, keyed: false }).why).toBe('not-set-up');
    expect(signupState(S, { now, open: false }).why).toBe('closed');
    expect(signupState(S, { now, racers: 400 }).why).toBe('full');
    expect(signupState(S, { now: closesAt(S) }).why).toBe('deadline');
  });
});

describe('Grand Prix: the form', () => {
  const good = () => ({ racers: [{ first: ' Ada ', last: 'Lovelace', league: 'junior' }, { first: 'Ben', last: 'Lovelace', league: 'senior' }, { first: 'Pat', last: 'Lovelace', league: 'adult-pay' }, { first: 'Jo', last: 'Lovelace', league: 'adult' }], parent: { name: 'Pat', email: ' Pat@Example.org ' }, build: true });

  it('the league dropdown: four choices in plain words, from the season', () => {
    expect(leagueChoices(S).map((c) => c.label)).toEqual([
      'Junior league: Puggles, Cubbies, Sparks (ages 2 to 7)',
      'Senior league: T&T and Trek (ages 8 to 13)',
      'Adult League: Journey students (free)',
      'Adult League: adults 19 and up',
    ]);
    expect(choiceOf('adult', true)).toBe('adult-pay');
    expect(choiceOf('adult', false)).toBe('adult');
    expect(choiceOf('senior', true)).toBe('senior');
    expect(choiceFrom('nope', S)).toBeNull();
    const t = sanitizeSeason({ ...S, feeAge: 21, leagues: [{ id: 'junior', min: 3, max: 8 }, { id: 'senior', min: 9, max: 13 }, { id: 'adult', min: 14 }] });
    expect(leagueChoices(t).map((c) => c.label)[0]).toBe('Junior league: Puggles, Cubbies, Sparks (ages 3 to 8)');
    expect(leagueChoices(t).map((c) => c.label)[3]).toBe('Adult League: adults 21 and up');
  });

  it('a good sign-up is cleaned: the league and whether they pay, no age', () => {
    const r = checkSignup(good(), S);
    expect(r.ok).toBe(true);
    expect(r.record).toEqual({ v: 1, racers: [
      { first: 'Ada', last: 'Lovelace', league: 'junior', pays: false }, { first: 'Ben', last: 'Lovelace', league: 'senior', pays: false },
      { first: 'Pat', last: 'Lovelace', league: 'adult', pays: true }, { first: 'Jo', last: 'Lovelace', league: 'adult', pays: false },
    ], parent: { name: 'Pat', email: 'pat@example.org' }, build: true });
    // No phone (owner 2026-12-11): one sent anyway is dropped.
    expect(checkSignup({ ...good(), parent: { name: 'Pat', phone: '207 555 0123', email: 'pat@example.org' } }, S).record?.parent).toEqual({ name: 'Pat', email: 'pat@example.org' });
    // The parent races too, paying; a Journey student races free.
    expect(plainOf(/** @type {any} */ (r.record))).toEqual({ racers: [{ league: 'junior', fee: false }, { league: 'senior', fee: false }, { league: 'adult', fee: true }, { league: 'adult', fee: false }], build: true });
  });

  it('names each problem beside its field', () => {
    const f = good();
    f.racers[0] = { first: '', last: '', league: '' };
    f.racers[1].league = 'pro';
    f.parent = { name: '', email: 'nope' };
    const r = checkSignup(f, S);
    expect(r.ok).toBe(false);
    expect(Object.keys(r.errors).sort()).toEqual(['parent.email', 'parent.name', 'racer.0.first', 'racer.0.last', 'racer.0.league', 'racer.1.league']);
    expect(r.errors['racer.0.league']).toBe('Pick a league.');
    expect(checkSignup({ ...good(), racers: [] }, S).errors.racers).toBeTruthy();
    expect(checkSignup({ ...good(), racers: [] }, S, { others: 1 }).errors.racers).toBeUndefined();
    // The 41st racer is refused with plain words (owner 2026-12-11: 40 on one sign-up).
    expect(GP_RACERS_PER_SIGNUP).toBe(40);
    expect(checkSignup({ ...good(), racers: Array(GP_RACERS_PER_SIGNUP).fill(good().racers[0]) }, S).ok).toBe(true);
    expect(checkSignup({ ...good(), racers: Array(GP_RACERS_PER_SIGNUP + 1).fill(good().racers[0]) }, S).errors.racers).toBe('At most 40 racers on one sign-up.');
    expect(checkSignup({ ...good(), parent: { name: 'Pat', email: '' } }, S, { emailOptional: true }).ok).toBe(true);
  });

  it('the longest sign-up still fits the sealed size', () => {
    const long = 'Ŵ'.repeat(40);
    const r = checkSignup({ racers: Array(GP_RACERS_PER_SIGNUP).fill({ first: long, last: long, league: 'adult-pay' }), parent: { name: long + long, email: `${'a'.repeat(100)}@example.org` }, build: true }, S);
    expect(r.ok).toBe(true);
    expect(new TextEncoder().encode(JSON.stringify(r.record)).length).toBeLessThan(GP_PAD - 4);
    expect(GP_CT_B64).toBe(Math.ceil((GP_PAD + 16) / 3) * 4);
  });
});

describe('Grand Prix: the calendar file and the email', () => {
  it('the .ics has car check-in and family race day, and build day only when ticked, no names, CRLF and folded', () => {
    const race = icsFor(S, { cars: [4, 5], now: 0 });
    expect(race).toContain('DTSTART:20270320T180000Z');
    expect(race).toContain('Cars #4\\, #5');
    expect(race).toContain('SUMMARY:Awana Grand Prix car check-in');
    expect(race.replace(/\r\n /g, '')).toContain('Race starts 2 PM sharp');
    expect(race).not.toContain('build day');
    expect(race.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    const both = icsFor(S, { build: true, now: 0 });
    expect(both).toContain('SUMMARY:Awana Grand Prix build day');
    expect(both).toContain('DTSTART:20270227T190000Z');
    expect(both.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    expect(both.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(both.match(/BEGIN:VEVENT/g)).toHaveLength(3);
  });

  it('the email has the count, the car numbers, the dates and the link, never a name', () => {
    const link = 'https://awana.kvbchurch.org/grandprix/#edit=a.b.c';
    const m = gpMail({ season: S, cars: [{ n: 7, league: 'junior' }, { n: 8, league: 'adult', fee: true }], build: true, link });
    expect(m.subject).toBe("You're signed up for the Awana Grand Prix");
    expect(m.text).toContain('You signed up 2 racers for the Awana Grand Prix 2027.');
    expect(m.text).toContain('Car #7: Junior league\nCar #8: Adult league\n');
    expect((m.text.match(/\$5/g) || []).length).toBe(1);   // the fee once (owner 2026-12-11)
    expect((m.html.match(/\$5/g) || []).length).toBe(1);
    // One short line each (owner 2026-12-27), the same list as the finish screen.
    expect(nextSteps(S, { build: true }).map((s) => `${s.label}: ${s.words}`)).toEqual([
      'Car kit: Pick one up any club night.',
      'Build day: Sat, Feb 27, 2 to 4 PM, Fellowship hall',
      'Car check-in: Wed, Mar 17 at club, or family race day by 1 PM',
      'Family race day: Sat, Mar 20 at 2 PM, Sanctuary',
    ]);
    for (const s of nextSteps(S, { build: true })) { expect(m.text).toContain(`${s.label}: ${s.words}`); expect(m.html.replace(/&nbsp;/g, ' ')).toContain(`<b>${s.label}</b><br>${s.words}`); }
    expect(m.text).toContain('Adults are $5. Pay at the check-in desk on a Wednesday before family race day.');
    expect(m.text).toContain('You can add racers until Sat, Feb 27 at 4 PM.');
    expect(m.text).toContain(GP_FORWARD_WORDS);
    // The leaders print the race sheets and hand each family theirs: nothing to print, download or bring.
    for (const words of [m.text, m.html]) expect(words).not.toMatch(/race sheet|print|download|attached|PDF/i);
    expect(m.text).not.toContain(GP_NOT_ME_WORDS);
    expect(gpMail({ season: S, cars: [{ n: 7, league: 'junior' }], build: false, link, notMe: 'https://x/#n' }).html).toContain(GP_NOT_ME_WORDS);
    expect(m.text).toContain(link);
    expect(m.html).toContain(link);
    expect(m.html).toContain('#7');
    expect((m.text.match(/!/g) || []).length).toBe(0);
    const u = gpMail({ season: S, cars: [{ n: 1, league: 'junior' }, { n: 2, league: 'senior' }], build: false, link, changed: true });
    expect(u.subject).toBe('Your Grand Prix sign-up was changed');
    expect(u.text).toContain('Your sign-up now has 2 racers.');
    expect(u.text).not.toContain('Build day');
    expect(u.text).not.toContain('$5');
  });

  it('six car boxes wrap: never more than three in a row, or the email is wider than a phone', () => {
    const { html } = gpMail({ season: S, cars: [100, 101, 102, 103, 104, null].map((n) => ({ n, league: 'adult' })), build: false, link: 'https://x/#e' });
    expect(html.split('</tr>').map((r) => r.split('>CAR<').length - 1).filter(Boolean)).toEqual([3, 3]);
  });

  it('a CSV cell defuses formulas', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('+1 207')).toBe("'+1 207");
    expect(csvCell('-3')).toBe("'-3");
    expect(csvCell('@x')).toBe("'@x");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
  });
});
