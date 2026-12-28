// @ts-check
// The Grand Prix sign-up's rules (owner 2026-12-11; docs/GRAND-PRIX-SIGNUP.md, routes.md
// 10.30): the season (dates, leagues, deadline), the limits, the form's checks, the words
// for dates, the add-to-calendar file and the confirmation email. ONE copy, read by the
// sync Worker (worker/src/grandprix.js), the public page (awana.kvbchurch.org/grandprix/,
// copied beside it by site/build.mjs) and the leaders' card in /settings. Pure, no imports.
//
// PRIVACY: nothing here ever puts a child's name, an age, a phone or a parent's name into
// the email or the calendar file. `gpMail` and `icsFor` take only car numbers, leagues,
// counts, the season and the private link.

/** Racers on one sign-up (owner 2026-12-11: a family with many racers signs up in one go). */
export const GP_RACERS_PER_SIGNUP = 40;
/** Racers in one season, every sign-up together: then the page says it is full. */
export const GP_RACERS_MAX = 400;
/** A first or last name, a parent's name (characters). */
export const GP_NAME_MAX = 40;
/** An email address (characters). */
export const GP_EMAIL_MAX = 120;
/** Every sealed copy is exactly this many bytes before encryption, whatever it holds: room for 40 racers with long names. */
export const GP_PAD = 24 * 1024;
/** The pad sign-ups sealed before GP_PAD grew used (still opened, never written). */
export const GP_PAD_LEGACY = 4096;
/** A sealed copy's ct: GP_PAD plus the 16-byte tag, base64. */
export const GP_CT_B64 = Math.ceil((GP_PAD + 16) / 3) * 4;
/** The church's time zone: every date here is a wall date there. */
export const GP_TIME_ZONE = 'America/New_York';
/** The page. */
export const GP_PAGE = 'https://awana.kvbchurch.org/grandprix/';
/** The sign-ups are deleted this many days after race day (the cron, and "Clear this season"). */
export const GP_PURGE_DAYS = 60;
/** The fee for an adult racer (owner 2026-12-11), and when it is paid (no payments on race day). */
export const GP_ADULT_FEE = '$5';
/** The build-day safety note (owner 2026-12-11: build day is parent-led). */
export const GP_BUILD_SAFETY = 'Build day is led by parents. For everyone’s safety, please stay with your children the whole time, keep them from running, and watch them closely around the tools.';
/**
 * The fee where a family sees their own (the form, the finish screen, the email), once and only with
 * an adult who pays: "Adults are $5. Pay at ...", or "2 adults: $10. Pay at ...". '' for none.
 * @param {number} n racers who pay
 */
export function feeWords(n) {
  if (!n) return '';
  const each = Number(GP_ADULT_FEE.replace(/[^0-9.]/g, ''));
  return `${n === 1 ? `Adults are ${GP_ADULT_FEE}` : `${n} adults: $${each * n}`}. Pay at the check-in desk on a Wednesday before family race day.`;
}

/**
 * @typedef {{ id: 'junior' | 'senior' | 'adult', name: string, clubs: string, min: number, max: number }} League
 * @typedef {{ season: string, build: { date: string, from: string, to: string, where: string },
 *   checkin: { date: string, raceDayBy: string }, race: { date: string, at: string, where: string, checkInMinutes: number },
 *   leagues: League[], feeAge: number, closes: { date: string, at: string }, reminderDaysBefore: number, raceReminderDaysBefore: number }} Season
 */

/** The 2027 season (owner 2026-12-11). Leaders change it in /settings. */
export const GP_SEASON_DEFAULT = /** @type {Season} */ (/** @type {unknown} */ (Object.freeze({
  season: '2027',
  // Build day (owner 2026-12-27: moved from March 6).
  build: Object.freeze({ date: '2027-02-27', from: '14:00', to: '16:00', where: 'Fellowship hall' }),
  checkin: Object.freeze({ date: '2027-03-17', raceDayBy: '13:00' }),
  race: Object.freeze({ date: '2027-03-20', at: '14:00', where: 'Sanctuary', checkInMinutes: 10 }),
  // Owner 2026-12-11: one form for everyone; the parent picks the league (the ages are its words). Puggles through Sparks
  // race Junior, T&T and Trek Senior, Journey (high school) and anyone older the Adult League.
  leagues: Object.freeze([
    Object.freeze({ id: 'junior', name: 'Junior', clubs: 'Puggles, Cubbies, Sparks', min: 2, max: 7 }),
    Object.freeze({ id: 'senior', name: 'Senior', clubs: 'T&T and Trek', min: 8, max: 13 }),
    Object.freeze({ id: 'adult', name: 'Adult', clubs: 'Journey and adults', min: 14, max: 99 }),
  ]),
  // Racers this age and older pay GP_ADULT_FEE (kids and students, Journey included, race free).
  feeAge: 19,
  // Owner 2026-12-11: sign-ups close at the END of build day (owner 2026-12-27: moved from March 6 with it).
  closes: Object.freeze({ date: '2027-02-27', at: '16:00' }),
  // The build-day reminder email goes this many days before build day, 10 AM (worker/src/gpreminder.js).
  reminderDaysBefore: 7,
  // The race-week reminder email goes to every family this many days before race day, 10 AM (owner 2026-12-12).
  raceReminderDaysBefore: 7,
})));

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const B64URL = (/** @type {number} */ n) => new RegExp(`^[A-Za-z0-9_-]{${n}}$`);
const ID_RE = B64URL(22);
const SECRET_RE = B64URL(43);
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/** A real calendar date (YYYY-MM-DD). @param {unknown} v @returns {v is string} */
export function isDate(v) {
  const m = typeof v === 'string' ? DATE_RE.exec(v) : null;
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
/** @param {unknown} v @returns {v is string} */
export const isTime = (v) => typeof v === 'string' && TIME_RE.test(v);
/** A sign-up's id: 16 random bytes, base64url. @param {unknown} v @returns {v is string} */
export const isSignupId = (v) => typeof v === 'string' && ID_RE.test(v);
/** A token or a key: 32 random bytes, base64url. @param {unknown} v @returns {v is string} */
export const isSecret = (v) => typeof v === 'string' && SECRET_RE.test(v);

/** One line of plain words: control characters out, spaces squashed, cut to max. @param {unknown} v @param {number} max */
export function oneLine(v, max) {
  return String(v ?? '').replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * A season as leaders sent it, cleaned; anything missing or wrong keeps `base`'s value.
 * The three leagues stay junior, senior and adult, in that order; their ages must not overlap.
 * @param {any} v @param {Season} [base]
 * @returns {Season}
 */
export function sanitizeSeason(v, base = GP_SEASON_DEFAULT) {
  const s = v && typeof v === 'object' ? v : {};
  const pick = (/** @type {any} */ x, /** @type {any} */ dflt, /** @type {(x: any) => boolean} */ ok) => (ok(x) ? x : dflt);
  const where = (/** @type {any} */ x, /** @type {string} */ d) => (typeof x === 'string' && oneLine(x, 60) ? oneLine(x, 60) : d);
  const b = s.build || {}; const c = s.checkin || {}; const r = s.race || {};
  const race = {
    date: pick(r.date, base.race.date, isDate), at: pick(r.at, base.race.at, isTime), where: where(r.where, base.race.where),
    checkInMinutes: pick(r.checkInMinutes, base.race.checkInMinutes, (x) => Number.isInteger(x) && x >= 0 && x <= 120),
  };
  const build = { date: pick(b.date, base.build.date, isDate), from: pick(b.from, base.build.from, isTime), to: pick(b.to, base.build.to, isTime), where: where(b.where, base.build.where) };
  if (build.to <= build.from) { build.from = base.build.from; build.to = base.build.to; }
  const checkin = { date: pick(c.date, base.checkin.date, isDate), raceDayBy: pick(c.raceDayBy, base.checkin.raceDayBy, isTime) };
  const age = (/** @type {any} */ x) => Number.isInteger(x) && x >= 1 && x <= 99;
  const inL = Array.isArray(s.leagues) ? s.leagues : [];
  /** @type {League[]} */
  let leagues = base.leagues.map((b) => {
    const l = inL.find((/** @type {any} */ x) => x && x.id === b.id) || {};
    return { id: b.id, name: b.name, clubs: b.clubs, min: pick(l.min, b.min, age), max: b.id === 'adult' ? b.max : pick(l.max, b.max, age) };
  });
  const [j, sn, ad] = leagues;
  if (!(j.min <= j.max && j.max < sn.min && sn.min <= sn.max && sn.max < ad.min && ad.min <= ad.max)) {
    leagues = base.leagues.map((l) => ({ ...l }));
  }
  const feeAge = pick(s.feeAge, base.feeAge, (x) => Number.isInteger(x) && x >= leagues[2].min && x <= 99);
  return {
    season: race.date.slice(0, 4),
    build, checkin, race, leagues, feeAge,
    closes: {
      date: pick(s.closes?.date, base.closes.date, isDate),
      at: pick(s.closes?.at, base.closes.at, isTime),
    },
    reminderDaysBefore: pick(s.reminderDaysBefore, base.reminderDaysBefore ?? 7, (x) => Number.isInteger(x) && x >= 1 && x <= 21),
    raceReminderDaysBefore: pick(s.raceReminderDaysBefore, base.raceReminderDaysBefore ?? 7, (x) => Number.isInteger(x) && x >= 1 && x <= 21),
  };
}

/** The league an age races in, or null (too young or too old). @param {unknown} age @param {Season} season @returns {League | null} */
export function leagueFor(age, season) {
  const n = typeof age === 'string' ? (/^\d{1,2}$/.test(age.trim()) ? Number(age.trim()) : NaN) : Number(age);
  if (!Number.isInteger(n)) return null;
  return season.leagues.find((l) => n >= l.min && n <= l.max) || null;
}

/** Does a racer this age pay the adult fee? @param {unknown} age @param {Season} season */
export function paysFee(age, season) {
  const n = Number(age);
  return Number.isInteger(n) && n >= season.feeAge;
}

/**
 * The league dropdown (owner 2026-12-11: "instead of asking for an age, let's just ask for the
 * league with the ages and clubs"): four choices, each a league and whether the racer pays the
 * adult fee. The words come from the season, so leaders' ages show in them.
 * @param {Season} season
 * @returns {{ value: string, league: 'junior' | 'senior' | 'adult', pays: boolean, label: string }[]}
 */
export function leagueChoices(season) {
  const [j, sn] = season.leagues;
  return [
    { value: 'junior', league: 'junior', pays: false, label: `Junior league: ${j.clubs} (ages ${j.min} to ${j.max})` },
    { value: 'senior', league: 'senior', pays: false, label: `Senior league: ${sn.clubs} (ages ${sn.min} to ${sn.max})` },
    { value: 'adult', league: 'adult', pays: false, label: 'Adult League: Journey students (free)' },
    { value: 'adult-pay', league: 'adult', pays: true, label: `Adult League: adults ${season.feeAge} and up` },
  ];
}

/** The dropdown's value for a league and fee. @param {string} league @param {boolean} pays */
export const choiceOf = (league, pays) => (league === 'adult' && pays ? 'adult-pay' : league);

/** A dropdown value read back, or null. @param {unknown} value @param {Season} season */
export function choiceFrom(value, season) {
  return leagueChoices(season).find((c) => c.value === value) || null;
}

/** The youngest and oldest age that races. @param {Season} season */
export function ageRange(season) {
  return { min: Math.min(...season.leagues.map((l) => l.min)), max: Math.max(...season.leagues.map((l) => l.max)) };
}

// ── time ────────────────────────────────────────────────────────────────────

/** The zone's offset from UTC at an instant (ms; Eastern is negative). @param {number} ms */
export function zoneOffsetMs(ms) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: GP_TIME_ZONE, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** A wall date and time at the church, as an instant (ms). @param {string} date @param {string} [time] */
export function churchMs(date, time = '00:00') {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  let t = wall - zoneOffsetMs(wall);
  t = wall - zoneOffsetMs(t);
  return t;
}

/** The church's wall date for an instant. @param {number} ms */
export function churchDate(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: GP_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

/** The day after a date (YYYY-MM-DD). @param {string} date @param {number} [n] */
export function addDays(date, n = 1) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** When sign-ups close (owner 2026-12-11: the end of build day). @param {Season} season */
export const closesAt = (season) => churchMs(season.closes.date, season.closes.at);
/** Do sign-ups close exactly when build day ends? @param {Season} season */
export const closesAtBuildEnd = (season) => season.closes.date === season.build.date && season.closes.at === season.build.to;
/** ", at the end of build day" when that is when they close. @param {Season} season */
export const closesWhy = (season) => (closesAtBuildEnd(season) ? ', at the end of build day' : '');
/** When the race starts. @param {Season} season */
export const raceAt = (season) => churchMs(season.race.date, season.race.at);
/** When the season's sign-ups are deleted by themselves. @param {Season} season */
export const purgeAt = (season) => churchMs(addDays(season.race.date, GP_PURGE_DAYS + 1), '00:00');

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "Saturday, March 20". @param {string} date @param {{ short?: boolean }} [o] */
export function dayWords(date, { short = false } = {}) {
  const [y, m, d] = date.split('-').map(Number);
  const dow = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return short ? `${dow.slice(0, 3)}, ${MONTHS[m - 1].slice(0, 3)} ${d}` : `${dow}, ${MONTHS[m - 1]} ${d}`;
}

/** "2 PM", "1:50 PM", "noon". @param {string} time */
export function timeWords(time) {
  const [h, m] = time.split(':').map(Number);
  if (h === 12 && m === 0) return 'noon';
  const hh = h % 12 || 12;
  return `${hh}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "2 to 4 PM", "11 AM to 1 PM". @param {string} from @param {string} to */
export function rangeWords(from, to) {
  const a = timeWords(from); const b = timeWords(to);
  return `${a.slice(-3) === b.slice(-3) ? a.slice(0, -3) : a} to ${b}`;
}

/** A time some minutes earlier ("14:00" less 10 = "13:50"). @param {string} time @param {number} minutes */
export function minutesBefore(time, minutes) {
  const [h, m] = time.split(':').map(Number);
  const t = ((h * 60 + m - minutes) % 1440 + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

/**
 * Whether a new sign-up is taken now, and why not.
 * @param {Season} season @param {{ now: number, open?: boolean, keyed?: boolean, racers?: number }} o
 * @returns {{ open: boolean, why: '' | 'not-set-up' | 'closed' | 'deadline' | 'full' }}
 */
export function signupState(season, { now, open = true, keyed = true, racers = 0 }) {
  if (!keyed) return { open: false, why: 'not-set-up' };
  if (now >= closesAt(season)) return { open: false, why: 'deadline' };
  if (!open) return { open: false, why: 'closed' };
  if (racers >= GP_RACERS_MAX) return { open: false, why: 'full' };
  return { open: true, why: '' };
}

/**
 * What a signed-up family needs to know, one short line each (owner 2026-12-27: "way too much text"):
 * the page's finish screen and the confirmation email say the same list. Build day only when they
 * ticked it. The safety note, the 1:50 check-in and the rules are in the FAQ.
 * @param {Season} season @param {{ build?: boolean }} [o] @returns {{ id: string, label: string, words: string }[]}
 */
export function nextSteps(season, { build = false } = {}) {
  const day = (/** @type {string} */ d) => dayWords(d, { short: true });
  return [
    { id: 'kit', label: 'Car kit', words: 'Pick one up any club night.' },
    ...(build ? [{ id: 'build', label: 'Build day', words: `${day(season.build.date)}, ${rangeWords(season.build.from, season.build.to)}, ${season.build.where}` }] : []),
    { id: 'checkin', label: 'Car check-in', words: `${day(season.checkin.date)} at club, or family race day by ${timeWords(season.checkin.raceDayBy)}` },
    { id: 'race', label: 'Family race day', words: `${day(season.race.date)} at ${timeWords(season.race.at)}, ${season.race.where}` },
  ];
}

/** The deadline in words, for the page. @param {Season} season @param {number} now */
export function deadlineWords(season, now) {
  if (now >= closesAt(season)) return 'Sign-ups are closed.';
  const today = churchDate(now);
  const { date, at } = season.closes;
  const when = today === date ? 'today' : addDays(today) === date ? 'tomorrow' : dayWords(date, { short: true });
  return `Sign-ups close ${when} at ${timeWords(at)}.`;
}

// ── the form ────────────────────────────────────────────────────────────────

const EMAIL_RE = /^[^\s@<>,;:"()[\]\\]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/;
/** A plausible address, lower-cased, or ''. @param {unknown} v */
export function cleanEmail(v) {
  const s = String(v ?? '').trim().toLowerCase();
  return s.length <= GP_EMAIL_MAX && EMAIL_RE.test(s) ? s : '';
}

/**
 * @typedef {{ first: string, last: string, league: 'junior' | 'senior' | 'adult', pays: boolean }} Racer
 * @typedef {{ name: string, email: string }} Parent   (owner 2026-12-11: no phone number; an older record may still hold one)
 * @typedef {{ v: 1, racers: Racer[], parent: Parent, build: boolean }} SignupRecord
 */

/**
 * Check what the parent typed. `errors` maps a field's key ("racer.0.first", "parent.email")
 * to plain words; `record` is the cleaned sign-up when there are none. No phone (owner 2026-12-11:
 * "we shouldn't collect phone numbers. That's not needed"): a phone sent anyway is dropped.
 * `others`: racers on the sign-up besides these typed ones (brothers and sisters picked from the
 * family on file, docs/GRAND-PRIX-HOUSEHOLD-LOOKUP.md); `emailOptional`: the family's email on file
 * gets the confirmation, so the typed one may be left empty.
 * @param {{ racers?: any[], parent?: any, build?: any }} form @param {Season} season
 * @param {{ others?: number, emailOptional?: boolean }} [opts]
 * @returns {{ ok: boolean, errors: Record<string, string>, record: SignupRecord | null }}
 */
export function checkSignup(form, season, { others = 0, emailOptional = false } = {}) {
  /** @type {Record<string, string>} */
  const errors = {};
  const racersIn = Array.isArray(form.racers) ? form.racers : [];
  if (!racersIn.length && !others) errors.racers = 'Add at least one racer.';
  if (racersIn.length + others > GP_RACERS_PER_SIGNUP) errors.racers = `At most ${GP_RACERS_PER_SIGNUP} racers on one sign-up.`;
  const racers = racersIn.slice(0, GP_RACERS_PER_SIGNUP).map((r, i) => {
    const first = oneLine(r?.first, GP_NAME_MAX);
    const last = oneLine(r?.last, GP_NAME_MAX);
    if (!first) errors[`racer.${i}.first`] = 'Type the racer’s first name.';
    if (!last) errors[`racer.${i}.last`] = 'Type the racer’s last name.';
    const choice = choiceFrom(r?.league, season);
    if (!choice) errors[`racer.${i}.league`] = 'Pick a league.';
    return { first, last, league: choice ? choice.league : 'junior', pays: choice ? choice.pays : false };
  });
  const p = form.parent || {};
  const parent = { name: oneLine(p.name, GP_NAME_MAX * 2), email: cleanEmail(p.email) };
  if (!parent.name) errors['parent.name'] = 'Type your name.';
  if (!String(p.email ?? '').trim()) { if (!emailOptional) errors['parent.email'] = 'Type your email.'; }
  else if (!parent.email) errors['parent.email'] = 'That email doesn’t look right.';
  if (Object.keys(errors).length) return { ok: false, errors, record: null };
  return { ok: true, errors, record: { v: 1, racers, parent, build: form.build === true } };
}

/**
 * The plain part of a sign-up the Worker sees: each racer's league in order and whether that
 * racer pays the adult fee (no name), and the build-day tick.
 * @param {SignupRecord} record
 */
export function plainOf(record) {
  return {
    racers: record.racers.map((r) => ({ league: r.league, fee: r.league === 'adult' && r.pays === true })),
    build: record.build,
  };
}

// ── the add-to-calendar file ────────────────────────────────────────────────

/** @param {number} ms */
const icsTime = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** @param {string} s */
const icsText = (s) => s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
/** One content line folded at 75 octets (RFC 5545). @param {string} line */
function fold(line) {
  const out = [];
  let rest = line;
  let first = true;
  while (new TextEncoder().encode(rest).length > (first ? 75 : 74)) {
    let n = first ? 75 : 74;
    while (new TextEncoder().encode(rest.slice(0, n)).length > (first ? 75 : 74)) n -= 1;
    out.push((first ? '' : ' ') + rest.slice(0, n));
    rest = rest.slice(n);
    first = false;
  }
  out.push((first ? '' : ' ') + rest);
  return out.join('\r\n');
}

/**
 * The calendar events for a sign-up: car check-in and family race day (and build day when ticked).
 * No names.
 * @param {Season} season @param {{ build?: boolean, cars?: number[] }} [o]
 */
export function gpEvents(season, { build = false, cars = [] } = {}) {
  const carWords = cars.length ? `Car${cars.length === 1 ? '' : 's'} ${cars.map((n) => `#${n}`).join(', ')}. ` : '';
  const race = {
    id: 'race', title: 'Awana Grand Prix family race day',
    start: raceAt(season), end: raceAt(season) + 2 * 60 * 60 * 1000, where: `Kennebec Valley Baptist Church, ${season.race.where}`,
    notes: `${carWords}Cars checked in by ${timeWords(minutesBefore(season.race.at, season.race.checkInMinutes))}. Race starts ${timeWords(season.race.at)} sharp. ${GP_PAGE}`,
  };
  const bd = {
    id: 'build', title: 'Awana Grand Prix build day',
    start: churchMs(season.build.date, season.build.from), end: churchMs(season.build.date, season.build.to),
    where: `Kennebec Valley Baptist Church, ${season.build.where}`, notes: GP_PAGE,
  };
  const ci = {
    id: 'checkin', title: 'Awana Grand Prix car check-in',
    start: churchMs(season.checkin.date, '18:00'), end: churchMs(season.checkin.date, '19:30'),
    where: 'Kennebec Valley Baptist Church', notes: `Leave your car at club to pre-qualify. Or check it in on family race day by ${timeWords(season.checkin.raceDayBy)}. ${GP_PAGE}`,
  };
  return build ? [bd, ci, race] : [ci, race];
}

/**
 * An .ics file (CRLF lines, folded). `now` stamps it.
 * @param {Season} season @param {{ build?: boolean, cars?: number[], now?: number }} [o]
 */
export function icsFor(season, o = {}) {
  const stamp = icsTime(o.now ?? Date.now());
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//KVBC Awana//Grand Prix//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const e of gpEvents(season, o)) {
    lines.push('BEGIN:VEVENT', `UID:grandprix-${season.season}-${e.id}@awana.kvbchurch.org`, `DTSTAMP:${stamp}`,
      `DTSTART:${icsTime(e.start)}`, `DTEND:${icsTime(e.end)}`, `SUMMARY:${icsText(e.title)}`,
      `LOCATION:${icsText(e.where)}`, `DESCRIPTION:${icsText(e.notes)}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}

// ── the email ───────────────────────────────────────────────────────────────

/** @param {unknown} s */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);

const INK = '#1E1E22';
/** Car boxes side by side in an email: three with a number like #100 still fit a 360 px phone. */
const GP_CHIPS_PER_ROW = 3;
/**
 * The car boxes of every Grand Prix email, as table rows (Outlook wraps nothing else): one long row made the
 * whole email wider than the phone. @param {Season} season @param {{ n: number | null, league: string }[]} cars
 */
export function carChipRows(season, cars) {
  const league = (/** @type {string} */ id) => season.leagues.find((l) => l.id === id)?.name || '';
  const chips = cars.map((c) => `<td style="padding:4px"><div style="background:${INK};color:#fff;border-radius:12px;padding:10px 8px;min-width:48px;text-align:center;font-family:Arial,Helvetica,sans-serif"><div style="font-size:12px;letter-spacing:1px">CAR</div><div style="font-size:${typeof c.n === 'number' ? '32px' : '13px'};font-weight:bold;line-height:1">${typeof c.n === 'number' ? `#${esc(c.n)}` : 'Given at check-in'}</div><div style="font-size:12px">${esc(league(c.league))}</div></div></td>`);
  let rows = '';
  for (let i = 0; i < chips.length; i += GP_CHIPS_PER_ROW) rows += `<tr>${chips.slice(i, i + GP_CHIPS_PER_ROW).join('')}</tr>`;
  return rows;
}

/** The confirmation's not-me line (gpnotme.js, owner 2026-12-12): only in a confirmation sent to the family's address on file. */
export const GP_NOT_ME_WORDS = 'Didn’t sign up for this? Tap below to cancel it.';
/** Whoever holds the link can change the sign-up. */
export const GP_FORWARD_WORDS = 'Please don’t forward this email. The link in it can change your sign-up.';

/**
 * The confirmation email: subject, plain text and HTML, kept short (owner 2026-12-27). It takes NO
 * names: the car numbers with their leagues (and which pay the adult fee), the build-day tick, the
 * season and the link. No race sheets: the leaders print those and hand each family theirs.
 * @param {{ season: Season, cars: { n: number | null, league: string, fee?: boolean }[], build: boolean, link: string,
 *   changed?: boolean, notMe?: string, now?: number }} m
 * `notMe`: the "This wasn't me" link (gpnotme.js), only in a confirmation to the family's address on file.
 * `now`: once sign-ups have closed, nothing about adding racers.
 */
export function gpMail({ season, cars, build, link, changed = false, notMe = '', now = 0 }) {
  const league = (/** @type {string} */ id) => season.leagues.find((l) => l.id === id)?.name || '';
  const count = `${cars.length} racer${cars.length === 1 ? '' : 's'}`;
  const carNo = (/** @type {number | null} */ n) => (typeof n === 'number' ? `Car #${n}` : 'Car number given at check-in');
  const carLines = cars.map((c) => `${carNo(c.n)}: ${league(c.league)} league`);
  const fee = feeWords(cars.filter((c) => c.fee).length);
  const steps = nextSteps(season, { build });
  const closeLine = now >= closesAt(season) ? '' : `You can add racers until ${dayWords(season.closes.date, { short: true })} at ${timeWords(season.closes.at)}.`;
  const subject = changed ? 'Your Grand Prix sign-up was changed' : "You're signed up for the Awana Grand Prix";
  const lead = changed ? `Your sign-up now has ${count}.` : `You signed up ${count} for the Awana Grand Prix ${season.season}.`;
  const text = [
    lead, '', ...carLines, ...(fee ? ['', fee] : []), '', ...steps.map((s) => `${s.label}: ${s.words}`), '',
    'Change or cancel your sign-up:', link, ...(closeLine ? [closeLine] : []), '',
    ...(notMe ? [GP_NOT_ME_WORDS, notMe, ''] : []),
    GP_FORWARD_WORDS, '',
    'Kennebec Valley Baptist Church Awana', GP_PAGE, '',
  ].join('\n');
  const RED = '#EF494A';
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f4">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4"><tr><td align="center" style="padding:16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fff;border-radius:16px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:${INK}">
<tr><td style="background:${INK};color:#fff;padding:14px 20px;font-weight:bold;font-style:italic;letter-spacing:2px;font-size:14px">AWANA GRAND PRIX ${esc(season.season)}</td></tr>
<tr><td style="background:${RED};color:#fff;padding:22px 20px"><div style="font-size:28px;font-weight:bold;line-height:1.15">${esc(changed ? lead : `You signed up ${count}.`)}</div></td></tr>
<tr><td style="padding:16px"><table role="presentation" cellpadding="0" cellspacing="0">${carChipRows(season, cars)}</table></td></tr>
${fee ? `<tr><td style="padding:0 20px 8px;font-size:15px;line-height:1.4">${esc(fee)}</td></tr>` : ''}
<tr><td style="padding:4px 20px 8px;font-size:15px;line-height:1.4">${steps.map((s) => `<p style="margin:0 0 10px"><b>${esc(s.label)}</b><br>${esc(s.words).replace(/(\d) (AM|PM)\b/g, '$1&nbsp;$2')}</p>`).join('')}</td></tr>
<tr><td style="padding:8px 20px 4px"><a href="${esc(link)}" style="display:inline-block;background:${INK};color:#fff;text-decoration:none;font-weight:bold;padding:12px 18px;border-radius:10px">Change or cancel my sign-up</a></td></tr>
${closeLine ? `<tr><td style="padding:8px 20px 0;font-size:13px;color:#555">${esc(closeLine)}</td></tr>` : ''}
${notMe ? `<tr><td style="padding:14px 20px 6px"><div style="border:2px solid ${INK};border-radius:12px;padding:12px 14px;font-size:14px;line-height:1.4">${esc(GP_NOT_ME_WORDS)}<br><a href="${esc(notMe)}" style="display:inline-block;margin-top:10px;background:${RED};color:#fff;text-decoration:none;font-weight:bold;padding:10px 16px;border-radius:10px">This wasn&#39;t me</a></div></td></tr>` : ''}
<tr><td style="padding:8px 20px 20px;font-size:13px;color:#555">${esc(GP_FORWARD_WORDS)}<br><br>Kennebec Valley Baptist Church Awana<br><a href="${GP_PAGE}" style="color:#555">${GP_PAGE}</a></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}

// ── the wire ────────────────────────────────────────────────────────────────

/** A leaders' copy on the wire: {v: 1, kid, epk, iv, ct}, ct exactly GP_CT_B64 characters. @param {any} w */
export function isLeadersWire(w) {
  return Boolean(w && w.v === 1 && typeof w.kid === 'string' && /^[0-9a-f]{16}$/.test(w.kid)
    && typeof w.epk === 'string' && w.epk.length === 88 && B64_RE.test(w.epk)
    && typeof w.iv === 'string' && w.iv.length === 16 && B64_RE.test(w.iv)
    && typeof w.ct === 'string' && w.ct.length === GP_CT_B64 && B64_RE.test(w.ct)
    && Object.keys(w).length === 5);
}
/** A parent's copy on the wire: {v: 1, iv, ct}. @param {any} w */
export function isParentWire(w) {
  return Boolean(w && w.v === 1 && typeof w.iv === 'string' && w.iv.length === 16 && B64_RE.test(w.iv)
    && typeof w.ct === 'string' && w.ct.length === GP_CT_B64 && B64_RE.test(w.ct) && Object.keys(w).length === 3);
}

/** A leaders' CSV cell; a leading = + - @ is defused (History's rule). @param {unknown} v */
export function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
