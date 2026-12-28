// @ts-check
// The Grand Prix sign-up page's pure helpers (docs/GRAND-PRIX-SIGNUP.md). No DOM, no imports:
// the season rules come in as `gp` (shared/grandPrix.js, which the page loads from ./shared/
// and the tests and site/build.mjs import from the repo), so this file runs the same in a
// browser, in node --test and at build time.

/** Where the parent's own link is kept on their phone (app.js finish). */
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
    buildHours: gp.rangeWords(season.build.from, season.build.to),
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
    ...Object.fromEntries(gp.leagueChoices(season).map((c) => [`choice_${c.value.replace('-', '_')}`, c.label])),
    buildSafety: gp.GP_BUILD_SAFETY,
    perSignup: String(gp.GP_RACERS_PER_SIGNUP),
    purgeDays: String(gp.GP_PURGE_DAYS),
    season: season.season,
  };
}

/** The same words with "2 PM" kept on one line (a no-break space; for the page only). @param {string} words */
export const keepTimes = (words) => String(words).replace(/(\d) (AM|PM)\b/g, '$1\u00a0$2');

/** What the page says when it is not taking sign-ups. @param {string} why @param {string} closes words like "Sat, Feb 27 at 4 PM" */
export function closedWords(why, closes) {
  switch (why) {
    case 'not-set-up': return { title: 'Sign-ups open soon', text: 'Check back in a few days.' };
    case 'deadline': return { title: 'Sign-ups are closed', text: `Sign-ups closed ${closes}. The FAQs have the times and rules.` };
    case 'full': return { title: 'Sign-ups are full', text: 'Every spot is taken this year. The FAQs have the times and rules.' };
    case 'closed': return { title: 'Sign-ups are paused', text: 'Leaders have paused sign-ups for now. Check back later.' };
    case 'link-unavailable': return { title: 'We can’t open your sign-up right now', text: 'Check your connection, then try again.' };
    default: return { title: 'We can’t reach the sign-up right now', text: 'Check your connection, then try again.' };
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

/**
 * The finish screen's one line about the email, and whether one went out. Without one the page shows
 * the private link under these words, since it is then the only way back to the sign-up.
 * @param {string} typed how the email to the typed address went @param {string[]} [onFile] the masked addresses on file it went to
 * @param {number} [cars] how many cars were signed up
 * @param {boolean} [again] a change to a sign-up whose link the family has already
 * @returns {{ sent: boolean, words: string }}
 */
export function mailWords(typed, onFile = [], cars = 2, again = false) {
  if (typed === 'sent' || onFile.length) {
    const who = onFile.length ? `${andWords([...(typed === 'sent' ? ['you'] : []), ...onFile])} ` : '';
    return { sent: true, words: `We emailed ${who}your car number${cars === 1 ? '' : 's'} and a link to make changes.` };
  }
  // Changed with no email typed (a family on file): nothing was sent, and nothing went wrong.
  if (again && typed === 'none') return { sent: true, words: 'The same link still works for changes.' };
  return { sent: false, words: `${typed === 'limit' ? 'We didn’t send another email.' : 'We couldn’t send your email.'} Save this link to make changes.` };
}

/** "Car #4", "Cars #4 and #5", "Cars #4, #5 and #6". @param {number[]} ns */
export function carsWords(ns) {
  const tags = ns.map((n) => `#${n}`);
  if (tags.length <= 1) return `Car ${tags[0] || ''}`.trim();
  return `Cars ${tags.slice(0, -1).join(', ')} and ${tags.at(-1)}`;
}

/**
 * The racers a change sends: each kept racer names its car, a new one null (the Worker
 * gives it the next number). A racer without a number ("given at check-in") is null too, so `was`
 * says their place in the sign-up before the change (null for a new one). `renamed`: that a kept
 * racer's name changed, never the name: a race sheet printed before has the old one.
 * @param {{ car?: number | null, at?: number }[]} rows @param {{ league: string, fee: boolean }[]} plain
 * @param {any[]} [before] the record's racers before the change, by their place then @param {any[]} [now] and as they are now
 */
export function changeRacers(rows, plain, before = [], now = []) {
  return plain.map((p, i) => {
    const was = before[rows[i]?.at ?? -1];
    const renamed = Boolean(was && now[i] && !now[i].sib && (was.first !== now[i].first || was.last !== now[i].last));
    return { league: p.league, fee: p.fee, ...(typeof rows[i]?.car === 'number' ? { car: rows[i].car } : { car: null, was: rows[i]?.at ?? null }), ...(renamed ? { renamed } : {}) };
  });
}

/** The line above the button while fields are marked; '' once none is. @param {number} n marked fields the parent can see */
export function checkWords(n) {
  return n > 1 ? `Check the ${n} highlighted fields.` : n === 1 ? 'Check the highlighted field.' : '';
}

/** The form's field ids for an error key ("racer.0.first" -> "r0-first"). @param {string} key */
export function fieldId(key) {
  const m = /^racer\.(\d+)\.(first|last|league)$/.exec(key);
  if (m) return `r${m[1]}-${m[2]}`;
  return { 'parent.name': 'p-name', 'parent.email': 'p-email', racers: 'racers' }[key] || '';
}

// ── brothers and sisters on file (docs/GRAND-PRIX-HOUSEHOLD-LOOKUP.md section 7) ──

/** "a", "a and b", "a, b and c". @param {string[]} list */
export function andWords(list) {
  if (list.length <= 1) return list[0] || '';
  return `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
}

/** The first and last letters a mask shows, to compare with a typed name. @param {string} name */
const ends = (name) => {
  const letters = Array.from(String(name || '').trim());
  if (!letters.length) return '';
  return letters.length <= 2 ? letters[0].toLowerCase() : `${letters[0]}${letters.at(-1)}`.toLowerCase();
};

/**
 * A sibling's own last name as the Worker sent it (owner 2026-12-11): the family name in full,
 * or a mask ("D···s") when it is another last name. An older answer without one: the family's.
 * @param {{ last?: string }} s @param {string} familyLast
 */
export const siblingLast = (s, familyLast) => (typeof s.last === 'string' && s.last.trim() ? s.last.trim() : String(familyLast || '').trim());

/** Does a typed name fit a mask or a whole name ("M···n" fits Madison)? @param {string} typed @param {string} shown */
const fits = (typed, shown) => (String(shown).includes('·')
  ? ends(typed) === String(shown).replace(/·/g, '').toLowerCase()
  : String(typed || '').trim().toLowerCase() === String(shown).trim().toLowerCase());

/**
 * The siblings to offer: each with a league (one without cannot race), not picked yet, and
 * not one the parent already typed (a typed row whose first name has the mask's first and last
 * letters and whose last name is the sibling's own, whole or masked).
 * @param {{ last: string, siblings: { name: string, last?: string, league: string | null, pick: string }[] }} match
 * @param {{ first: string, last: string }[]} typed @param {string[]} picked
 */
export function siblingsToOffer(match, typed, picked) {
  return (match.siblings || []).filter((s) => {
    if (!s.league || picked.includes(s.pick)) return false;
    const last = siblingLast(s, match.last);
    return !typed.some((t) => fits(t.last, last) && fits(t.first, s.name));
  });
}

/** A sibling's chip: "M···n Stone, Junior league", or "M···n D···s, Junior league" for another last name. @param {{ name: string, last?: string, league: string | null }} s @param {string} last @param {any} season */
export function siblingWords(s, last, season) {
  const l = season.leagues.find((/** @type {any} */ x) => x.id === s.league);
  return `${s.name} ${siblingLast(s, last)}${l ? `, ${l.name} league` : ''}`;
}

/** The question over the chips. @param {string} last */
export const siblingQuestion = (last) => `More of the ${last} family?`;

/** Where the confirmation goes, for a match: said once, in the parent section. @param {string[]} emails */
export const siblingMailWords = (emails) => (emails.length ? `We’ll email ${andWords(emails)}.` : '');

/**
 * Must the parent type an email? Not when the family's email on file gets the confirmation,
 * unless a parent picked to race has no email on file (owner 2026-12-11: then ask).
 * @param {{ emails: string[] } | null} match @param {{ email?: string }[]} pickedParents
 */
export function emailNeeded(match, pickedParents) {
  if (!match || !match.emails || !match.emails.length) return true;
  return pickedParents.some((g) => !g.email);
}

/** Shown when a typed name is already on a sign-up (the lookup's `signedUp`). */
export const SIGNED_UP_WORDS = 'You’re already signed up. Use the link in your email to make changes.';

/** "Not my family" (owner 2026-12-12): the link's words under the family's suggestions. */
export const NOT_MINE = 'Not my family';

/**
 * "Not my family": the one question asked before the racers added from the suggestions are
 * removed with them; none added = nothing to ask (''). @param {number} n racers added from the chips
 */
export function notMineQuestion(n) {
  if (!n) return '';
  return n === 1 ? 'Remove the racer added from these suggestions?' : `Remove the ${n} racers added from these suggestions?`;
}
