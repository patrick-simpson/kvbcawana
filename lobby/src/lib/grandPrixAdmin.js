// @ts-check
// The leaders' Grand Prix card in /settings (History section; docs/GRAND-PRIX-SIGNUP.md):
// the pure part. The sign-ups arrive sealed; the card opens them in this browser with the
// Grand Prix key, itself opened with the history key the passphrase unwraps
// (historyCrypto.js). Nothing opened is stored anywhere: React state only.

import { csvCell, dayWords, timeWords } from '../../../shared/grandPrix.js';

/**
 * @typedef {{ car: number | null, first: string, last: string, age: number | '', league: string, parent: string,
 *   email: string, build: boolean, fee: boolean, signup: string, at: string, i: number, changedAt: string, leagueId: string }} GpRow
 */

/**
 * One row per racer, by car number, from the admin answer and the opened copies.
 * A sign-up whose copy did not open still lists its car numbers (names "(sealed)").
 * @param {any} admin GET /v1/grandprix/admin @param {Map<string, any>} opened id -> the opened record
 * @returns {GpRow[]}
 */
export function racerRows(admin, opened) {
  /** @type {GpRow[]} */
  const out = [];
  const leagueName = (/** @type {string} */ id) => admin.season.leagues.find((/** @type {any} */ l) => l.id === id)?.name || id;
  for (const s of admin.signups || []) {
    const rec = opened.get(s.id);
    s.cars.forEach((/** @type {any} */ c, /** @type {number} */ i) => {
      const r = rec?.racers?.[i];
      out.push({
        car: c.n,
        first: r ? String(r.first) : '(sealed)',
        last: r ? String(r.last) : '',
        // The parent picks the league now; only a brother, sister or parent on file has an age (from the roster).
        age: r && Number.isInteger(r.age) ? r.age : '',
        league: leagueName(c.league),
        leagueId: c.league,
        parent: rec ? String(rec.parent?.name || '') : '',
        email: rec ? String(rec.parent?.email || '') : '',
        build: Boolean(s.build),
        fee: Boolean(c.fee),
        signup: s.id,
        at: s.at,
        i,   // their place in the sign-up as it was changed last
        changedAt: s.changedAt,
      });
    });
  }
  // A racer with no number yet (a full league) sorts last.
  return out.sort((a, b) => (a.car ?? Infinity) - (b.car ?? Infinity));
}

/** The list as CSV (a leading = + - @ defused). @param {GpRow[]} rows */
export function rowsCsv(rows) {
  const head = ['Car', 'First name', 'Last name', 'Age', 'League', 'Pays $5', 'Parent', 'Email', 'Build day', 'Signed up'];
  const body = rows.map((r) => [r.car ?? 'at check-in', r.first, r.last, r.age, r.league, r.fee ? 'yes' : '', r.parent, r.email, r.build ? 'yes' : '', r.at ? r.at.slice(0, 10) : ''].map(csvCell).join(','));
  return `${[head.join(','), ...body].join('\r\n')}\r\n`;
}

/** Whether sign-ups are taking racers, in words. @param {any} admin */
export function stateWords(admin) {
  const c = admin.season.closes;
  const closes = `${dayWords(c.date, { short: true })} at ${timeWords(c.at)}`;
  switch (admin.state?.why) {
    case '': return `Open. Sign-ups close ${closes}.`;
    case 'not-set-up': return 'Not set up yet. The sign-up page says sign-ups open soon.';
    case 'closed': return `Paused by a leader. The deadline is ${closes}.`;
    case 'deadline': return `Closed. The deadline was ${closes}. Families can still change names or cancel.`;
    case 'full': return 'Full. Every spot is taken.';
    default: return '';
  }
}

/**
 * The season editor's fields, flat, and back. Strings in, the shape PUT /v1/grandprix/season takes out.
 * @param {any} s the season
 */
export function seasonForm(s) {
  return {
    buildDate: s.build.date, buildFrom: s.build.from, buildTo: s.build.to, buildWhere: s.build.where,
    checkinDate: s.checkin.date, raceDayBy: s.checkin.raceDayBy,
    raceDate: s.race.date, raceAt: s.race.at, raceWhere: s.race.where, checkInMinutes: String(s.race.checkInMinutes),
    juniorMin: String(s.leagues[0].min), juniorMax: String(s.leagues[0].max), seniorMin: String(s.leagues[1].min), seniorMax: String(s.leagues[1].max),
    adultMin: String(s.leagues[2].min), feeAge: String(s.feeAge),
    closesDate: s.closes.date, closesAt: s.closes.at, reminderDaysBefore: String(s.reminderDaysBefore ?? 7),
    raceReminderDaysBefore: String(s.raceReminderDaysBefore ?? 7),
  };
}

/** @param {Record<string, string>} f */
export function seasonFromForm(f) {
  const n = (/** @type {string} */ v) => Number.parseInt(v, 10);
  return {
    build: { date: f.buildDate, from: f.buildFrom, to: f.buildTo, where: f.buildWhere },
    checkin: { date: f.checkinDate, raceDayBy: f.raceDayBy },
    race: { date: f.raceDate, at: f.raceAt, where: f.raceWhere, checkInMinutes: n(f.checkInMinutes) },
    leagues: [{ id: 'junior', min: n(f.juniorMin), max: n(f.juniorMax) }, { id: 'senior', min: n(f.seniorMin), max: n(f.seniorMax) }, { id: 'adult', min: n(f.adultMin) }],
    feeAge: n(f.feeAge),
    closes: { date: f.closesDate, at: f.closesAt },
    reminderDaysBefore: n(f.reminderDaysBefore),
    raceReminderDaysBefore: n(f.raceReminderDaysBefore),
  };
}

/** "Sibling suggestions: on", with what the index holds. @param {any} l GET /v1/grandprix/lookup/status */
export function lookupWords(l) {
  if (!l.open) return 'Sibling suggestions: off while sign-ups are closed.';
  if (!l.ready || !l.index) return 'Sibling suggestions: off until the family list is read from the registration system. Tap Refresh the family list to read it now.';
  const t = l.today || {};
  return `Sibling suggestions: on. ${l.index.children} children on file. Today: ${t.lookups || 0} looked up, ${t.found || 0} found, ${t.confirms || 0} emails to families.`;
}

