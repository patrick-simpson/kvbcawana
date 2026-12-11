// @ts-check
// The Grand Prix sign-up page's pure helpers (docs/GRAND-PRIX-SIGNUP.md). No DOM, no imports:
// the season rules come in as `gp` (shared/grandPrix.js, which the page loads from ./shared/
// and the tests and site/build.mjs import from the repo), so this file runs the same in a
// browser, in node --test and at build time.

/** Where the parent's own link is kept, only if they tick "Keep my link on this phone". */
export const LINK_STORE = 'awanaGrandPrixLink.v1';

/**
 * The words that fill every `[data-gp]` span on the page and the FAQ, from the live season.
 * @param {any} season @param {any} gp shared/grandPrix.js
 * @returns {Record<string, string>}
 */
export function seasonTokens(season, gp) {
  const [j, s, a] = season.leagues;
  return {
    raceDay: gp.dayWords(season.race.date),
    raceDayShort: gp.dayWords(season.race.date, { short: true }),
    raceTime: gp.timeWords(season.race.at),
    raceWhere: season.race.where,
    checkInBy: gp.timeWords(gp.minutesBefore(season.race.at, season.race.checkInMinutes)),
    checkInMinutes: String(season.race.checkInMinutes),
    buildDay: gp.dayWords(season.build.date),
    buildDayShort: gp.dayWords(season.build.date, { short: true }),
    buildFrom: gp.timeWords(season.build.from),
    buildTo: gp.timeWords(season.build.to),
    buildWhere: season.build.where,
    checkinDay: gp.dayWords(season.checkin.date),
    checkinDayShort: gp.dayWords(season.checkin.date, { short: true }),
    raceDayBy: gp.timeWords(season.checkin.raceDayBy),
    closes: `${gp.dayWords(season.closes.date, { short: true })} at ${gp.timeWords(season.closes.at)}`,
    closesWhy: gp.closesWhy(season),
    juniorAges: `${j.min}-${j.max}`,
    seniorAges: `${s.min}-${s.max}`,
    adultAges: `${a.min} and up`,
    juniorClubs: j.clubs,
    seniorClubs: s.clubs,
    adultClubs: a.clubs,
    minAge: String(j.min),
    adultMin: String(a.min),
    feeAge: String(season.feeAge),
    fee: gp.GP_ADULT_FEE,
    feeWords: gp.GP_FEE_WORDS,
    perSignup: String(gp.GP_RACERS_PER_SIGNUP),
    purgeDays: String(gp.GP_PURGE_DAYS),
    season: season.season,
  };
}

/**
 * The league chip beside an age as it is typed ("Senior league · T&T and Trek"), or a hint;
 * `fee` when this racer pays the adult fee.
 * @param {string} ageText @param {any} season @param {any} gp
 * @returns {{ tone: 'league' | 'hint' | 'warn' | 'none', text: string, league: string, fee: boolean }}
 */
export function leagueChip(ageText, season, gp) {
  const t = String(ageText || '').trim();
  if (!t) return { tone: 'none', text: '', league: '', fee: false };
  if (!/^\d{1,2}$/.test(t)) return { tone: 'warn', text: 'Numbers only', league: '', fee: false };
  const l = gp.leagueFor(Number(t), season);
  if (l) return { tone: 'league', text: `${l.name} league · ${l.clubs}`, league: l.id, fee: gp.paysFee(Number(t), season) };
  const { min } = gp.ageRange(season);
  return { tone: 'warn', text: `${min} and up`, league: '', fee: false };
}

/**
 * Should the "brother or sister too?" card show: the LAST racer has a first and last name,
 * there is room for another, and the parent has not waved it away.
 * @param {{ first: string, last: string }[]} racers @param {number} max @param {boolean} dismissed
 */
export function siblingNudge(racers, max, dismissed) {
  if (dismissed || racers.length >= max || !racers.length) return null;
  const last = racers[racers.length - 1];
  const surname = String(last.last || '').trim();
  if (!String(last.first || '').trim() || surname.length < 2) return null;
  return { last: surname };
}

/** What the page says when it is not taking sign-ups. @param {string} why @param {string} closes words like "Sat, Mar 6 at 2 PM" */
export function closedWords(why, closes) {
  switch (why) {
    case 'not-set-up': return { title: 'Sign-ups open soon', text: 'Check back in a few days.' };
    case 'deadline': return { title: 'Sign-ups are closed', text: `Sign-ups closed ${closes}. The FAQs have the race-day times and rules.` };
    case 'full': return { title: 'Sign-ups are full', text: 'Every spot is taken this year. The FAQs have the race-day times and rules.' };
    case 'closed': return { title: 'Sign-ups are paused', text: 'Leaders have paused sign-ups for now. Check back later.' };
    default: return { title: 'We can’t reach the sign-up right now', text: 'Try again in a few minutes.' };
  }
}

/** Plain words for the Worker's refusals. @param {number} status @param {any} body */
export function problemWords(status, body) {
  const reason = body && typeof body.reason === 'string' ? body.reason : '';
  if (status === 0) return 'We couldn’t reach the church’s server. Check your connection and try again.';
  if (reason === 'busy') return 'There have been a lot of sign-ups from your network. Try again in an hour.';
  if (reason === 'locked') return 'Too many tries. Wait ten minutes, then open your link again.';
  if (reason === 'deadline') return 'Sign-ups have closed, so no racer can be added. You can still change names or cancel.';
  if (reason === 'full') return typeof body.left === 'number' && body.left > 0 ? `Only ${body.left} spot${body.left === 1 ? ' is' : 's are'} left. Remove a racer and try again.` : 'Sign-ups are full.';
  if (reason === 'closed') return 'Sign-ups are paused right now.';
  if (reason === 'not-found') return 'That link doesn’t open a sign-up. It may have been cancelled.';
  if (body && typeof body.error === 'string') return body.error;
  return 'That didn’t go through. Try again.';
}

/** The words for how the email went. @param {string} mailed */
export function mailWords(mailed) {
  if (mailed === 'sent') return 'We emailed you your car numbers, the dates and your private link.';
  if (mailed === 'off') return 'We can’t send emails yet, so save your private link below.';
  if (mailed === 'limit') return 'Saved. We didn’t send another email, since this sign-up has had a few already.';
  return 'The email didn’t go out, so save your private link below.';
}

/** "Car #4", "Cars #4 and #5", "Cars #4, #5 and #6". @param {number[]} ns */
export function carsWords(ns) {
  const tags = ns.map((n) => `#${n}`);
  if (tags.length <= 1) return `Car ${tags[0] || ''}`.trim();
  return `Cars ${tags.slice(0, -1).join(', ')} and ${tags.at(-1)}`;
}

/**
 * The racers a change sends: each kept racer names its car, a new one null (the Worker
 * gives it the next number).
 * @param {{ car?: number | null }[]} rows @param {{ league: string, fee: boolean }[]} plain
 */
export function changeRacers(rows, plain) {
  return plain.map((p, i) => ({ league: p.league, fee: p.fee, car: typeof rows[i]?.car === 'number' ? rows[i].car : null }));
}

/** The form's field ids for an error key ("racer.0.first" -> "r0-first"). @param {string} key */
export function fieldId(key) {
  const m = /^racer\.(\d+)\.(first|last|age)$/.exec(key);
  if (m) return `r${m[1]}-${m[2]}`;
  return { 'parent.name': 'p-name', 'parent.phone': 'p-phone', 'parent.email': 'p-email', racers: 'racers' }[key] || '';
}
