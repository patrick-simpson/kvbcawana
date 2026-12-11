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

/** Racers on one sign-up. */
export const GP_RACERS_PER_SIGNUP = 6;
/** Racers in one season, every sign-up together: then the page says it is full. */
export const GP_RACERS_MAX = 400;
/** Adults one family may say are interested in the Adult League. */
export const GP_ADULTS_MAX = 6;
/** A first or last name, a parent's name (characters). */
export const GP_NAME_MAX = 40;
/** A phone number as typed (characters). */
export const GP_PHONE_MAX = 24;
/** An email address (characters). */
export const GP_EMAIL_MAX = 120;
/** Every sealed copy is exactly this many bytes before encryption, whatever it holds. */
export const GP_PAD = 4096;
/** A sealed copy's ct: GP_PAD plus the 16-byte tag, base64. */
export const GP_CT_B64 = Math.ceil((GP_PAD + 16) / 3) * 4;
/** The church's time zone: every date here is a wall date there. */
export const GP_TIME_ZONE = 'America/New_York';
/** The page. */
export const GP_PAGE = 'https://awana.kvbchurch.org/grandprix/';
/** The sign-ups are deleted this many days after race day (the cron, and "Clear this season"). */
export const GP_PURGE_DAYS = 60;
/** The Adult League's fee, paid at the check-in desk on race day (owner 2026-12-11). */
export const GP_ADULT_FEE = '$5';

/**
 * @typedef {{ id: 'junior' | 'senior', name: string, min: number, max: number }} League
 * @typedef {{ season: string, build: { date: string, from: string, to: string, where: string },
 *   checkin: { date: string, raceDayBy: string }, race: { date: string, at: string, where: string, checkInMinutes: number },
 *   leagues: League[], closes: { date: string, at: string } }} Season
 */

/** The 2027 season (owner 2026-12-11). Leaders change it in /settings. */
export const GP_SEASON_DEFAULT = /** @type {Season} */ (/** @type {unknown} */ (Object.freeze({
  season: '2027',
  build: Object.freeze({ date: '2027-03-06', from: '14:00', to: '16:00', where: 'Fellowship hall' }),
  checkin: Object.freeze({ date: '2027-03-17', raceDayBy: '13:00' }),
  race: Object.freeze({ date: '2027-03-20', at: '14:00', where: 'Sanctuary', checkInMinutes: 10 }),
  leagues: Object.freeze([
    Object.freeze({ id: 'junior', name: 'Junior', min: 2, max: 7 }),
    Object.freeze({ id: 'senior', name: 'Senior', min: 8, max: 13 }),
  ]),
  // Owner 2026-12-11: "Registrations should be open up until build day": sign-ups close when build day starts.
  closes: Object.freeze({ date: '2027-03-06', at: '14:00' }),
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
 * The two leagues stay junior and senior; their ages must not overlap.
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
  const age = (/** @type {any} */ x) => Number.isInteger(x) && x >= 1 && x <= 18;
  const inL = Array.isArray(s.leagues) ? s.leagues : [];
  const j = inL.find((/** @type {any} */ l) => l && l.id === 'junior') || {};
  const sn = inL.find((/** @type {any} */ l) => l && l.id === 'senior') || {};
  const bj = base.leagues[0]; const bs = base.leagues[1];
  /** @type {League[]} */
  let leagues = [
    { id: 'junior', name: bj.name, min: pick(j.min, bj.min, age), max: pick(j.max, bj.max, age) },
    { id: 'senior', name: bs.name, min: pick(sn.min, bs.min, age), max: pick(sn.max, bs.max, age) },
  ];
  if (!(leagues[0].min <= leagues[0].max && leagues[0].max < leagues[1].min && leagues[1].min <= leagues[1].max)) {
    leagues = base.leagues.map((l) => ({ ...l }));
  }
  return {
    season: race.date.slice(0, 4),
    build, checkin, race, leagues,
    closes: {
      date: pick(s.closes?.date, base.closes.date, isDate),
      at: pick(s.closes?.at, base.closes.at, isTime),
    },
  };
}

/** The league an age races in, or null (too young or too old). @param {unknown} age @param {Season} season @returns {League | null} */
export function leagueFor(age, season) {
  const n = typeof age === 'string' ? (/^\d{1,2}$/.test(age.trim()) ? Number(age.trim()) : NaN) : Number(age);
  if (!Number.isInteger(n)) return null;
  return season.leagues.find((l) => n >= l.min && n <= l.max) || null;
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

/** When sign-ups close (owner 2026-12-11: when build day starts). @param {Season} season */
export const closesAt = (season) => churchMs(season.closes.date, season.closes.at);
/** Do sign-ups close exactly when build day starts? @param {Season} season */
export const closesAtBuild = (season) => season.closes.date === season.build.date && season.closes.at === season.build.from;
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

/** The deadline in words, for the page. @param {Season} season @param {number} now */
export function deadlineWords(season, now) {
  if (now >= closesAt(season)) return 'Sign-ups are closed.';
  const today = churchDate(now);
  const { date, at } = season.closes;
  const when = today === date ? 'today' : addDays(today) === date ? 'tomorrow' : dayWords(date, { short: true });
  return `Sign-ups close ${when} at ${timeWords(at)}${closesAtBuild(season) ? ', when build day starts' : ''}.`;
}

/** Days, hours, minutes, seconds to an instant (all 0 once it has passed). @param {number} now @param {number} at */
export function countdown(now, at) {
  const s = Math.max(0, Math.floor((at - now) / 1000));
  return { days: Math.floor(s / 86400), hours: Math.floor(s / 3600) % 24, minutes: Math.floor(s / 60) % 60, seconds: s % 60, done: s === 0 };
}

// ── the form ────────────────────────────────────────────────────────────────

/** Digits of a phone; a US number keeps 10 (a leading 1 dropped). @param {unknown} v */
export function phoneDigits(v) {
  const d = String(v ?? '').replace(/\D/g, '');
  return d.length === 11 && d.startsWith('1') ? d.slice(1) : d;
}
/** (207) 555-0123 for ten digits, else as typed. @param {unknown} v */
export function phoneWords(v) {
  const d = phoneDigits(v);
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : oneLine(v, GP_PHONE_MAX);
}
const EMAIL_RE = /^[^\s@<>,;:"()[\]\\]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$/;
/** A plausible address, lower-cased, or ''. @param {unknown} v */
export function cleanEmail(v) {
  const s = String(v ?? '').trim().toLowerCase();
  return s.length <= GP_EMAIL_MAX && EMAIL_RE.test(s) ? s : '';
}

/**
 * @typedef {{ first: string, last: string, age: number }} Racer
 * @typedef {{ name: string, phone: string, email: string }} Parent
 * @typedef {{ v: 1, racers: Racer[], parent: Parent, build: boolean, adults: number }} SignupRecord
 */

/**
 * Check what the parent typed. `errors` maps a field's key ("racer.0.first", "parent.phone",
 * "adults") to plain words; `record` is the cleaned sign-up when there are none.
 * @param {{ racers?: any[], parent?: any, build?: any, adults?: any }} form @param {Season} season
 * @returns {{ ok: boolean, errors: Record<string, string>, record: SignupRecord | null }}
 */
export function checkSignup(form, season) {
  /** @type {Record<string, string>} */
  const errors = {};
  const racersIn = Array.isArray(form.racers) ? form.racers : [];
  const { min, max } = ageRange(season);
  if (!racersIn.length) errors.racers = 'Add at least one racer.';
  if (racersIn.length > GP_RACERS_PER_SIGNUP) errors.racers = `At most ${GP_RACERS_PER_SIGNUP} racers on one sign-up.`;
  const racers = racersIn.slice(0, GP_RACERS_PER_SIGNUP).map((r, i) => {
    const first = oneLine(r?.first, GP_NAME_MAX);
    const last = oneLine(r?.last, GP_NAME_MAX);
    const ageText = String(r?.age ?? '').trim();
    if (!first) errors[`racer.${i}.first`] = 'Type the racer’s first name.';
    if (!last) errors[`racer.${i}.last`] = 'Type the racer’s last name.';
    let age = NaN;
    if (!ageText) errors[`racer.${i}.age`] = 'Type the racer’s age.';
    else if (!/^\d{1,2}$/.test(ageText)) errors[`racer.${i}.age`] = 'Type the age as a number.';
    else {
      age = Number(ageText);
      if (!leagueFor(age, season)) errors[`racer.${i}.age`] = age < min ? `Racers are ${min} and up.` : `Racers are ${max} and under. Adults: see the Adult League below.`;
    }
    return { first, last, age };
  });
  const p = form.parent || {};
  const parent = { name: oneLine(p.name, GP_NAME_MAX * 2), phone: oneLine(p.phone, GP_PHONE_MAX), email: cleanEmail(p.email) };
  if (!parent.name) errors['parent.name'] = 'Type your name.';
  const digits = phoneDigits(p.phone);
  if (!digits) errors['parent.phone'] = 'Type a phone number.';
  else if (digits.length < 10 || digits.length > 15) errors['parent.phone'] = 'That phone number looks short. Include the area code.';
  if (!String(p.email ?? '').trim()) errors['parent.email'] = 'Type your email. Your car numbers and private link go there.';
  else if (!parent.email) errors['parent.email'] = 'That email doesn’t look right.';
  const adultsText = String(form.adults ?? '0').trim() || '0';
  const adults = /^\d$/.test(adultsText) ? Number(adultsText) : NaN;
  if (!Number.isInteger(adults) || adults < 0 || adults > GP_ADULTS_MAX) errors.adults = `Pick 1 to ${GP_ADULTS_MAX} adults.`;
  if (Object.keys(errors).length) return { ok: false, errors, record: null };
  parent.phone = phoneWords(parent.phone);
  return { ok: true, errors, record: { v: 1, racers, parent, build: form.build === true, adults } };
}

/**
 * The plain part of a sign-up the Worker sees: each racer's league in order (no name, no
 * age), the build-day tick and how many adults are interested.
 * @param {SignupRecord} record @param {Season} season
 */
export function plainOf(record, season) {
  return {
    racers: record.racers.map((r) => ({ league: /** @type {League} */ (leagueFor(r.age, season)).id })),
    build: record.build,
    adults: record.adults,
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
 * The calendar events for a sign-up: race day (and build day when ticked). No names.
 * @param {Season} season @param {{ build?: boolean, cars?: number[], which?: 'race' | 'build' | 'checkin' | 'all' }} [o]
 */
export function gpEvents(season, { build = false, cars = [], which } = {}) {
  const carWords = cars.length ? `Car${cars.length === 1 ? '' : 's'} ${cars.map((n) => `#${n}`).join(', ')}. ` : '';
  const race = {
    id: 'race', title: 'Awana Grand Prix race day',
    start: raceAt(season), end: raceAt(season) + 2 * 60 * 60 * 1000, where: `Kennebec Valley Baptist Church, ${season.race.where}`,
    notes: `${carWords}Cars checked in by ${timeWords(minutesBefore(season.race.at, season.race.checkInMinutes))}. Race starts ${timeWords(season.race.at)} sharp. ${GP_PAGE}`,
  };
  const bd = {
    id: 'build', title: 'Awana Grand Prix build day',
    start: churchMs(season.build.date, season.build.from), end: churchMs(season.build.date, season.build.to),
    where: `Kennebec Valley Baptist Church, ${season.build.where}`, notes: `Bring paints. ${GP_PAGE}`,
  };
  const ci = {
    id: 'checkin', title: 'Awana Grand Prix car check-in',
    start: churchMs(season.checkin.date, '18:00'), end: churchMs(season.checkin.date, '19:30'),
    where: 'Kennebec Valley Baptist Church', notes: `Leave your car at club to pre-qualify. Or check it in on race day by ${timeWords(season.checkin.raceDayBy)}. ${GP_PAGE}`,
  };
  if (which === 'race') return [race];
  if (which === 'build') return [bd];
  if (which === 'checkin') return [ci];
  if (which === 'all') return [bd, ci, race];
  return build ? [bd, race] : [race];
}

/**
 * An .ics file (CRLF lines, folded). `now` stamps it.
 * @param {Season} season @param {{ build?: boolean, cars?: number[], which?: 'race' | 'build' | 'checkin' | 'all', now?: number }} [o]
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

/**
 * The confirmation email: subject, plain text and HTML. It takes NO names: the car numbers
 * with their leagues, the build-day tick, the adults count, the season and the private link.
 * @param {{ season: Season, cars: { n: number, league: string }[], build: boolean, adults?: number, link: string, changed?: boolean }} m
 */
export function gpMail({ season, cars, build, adults = 0, link, changed = false }) {
  const league = (/** @type {string} */ id) => season.leagues.find((l) => l.id === id)?.name || '';
  const count = `${cars.length} racer${cars.length === 1 ? '' : 's'}`;
  const carLines = cars.map((c) => `Car #${c.n} (${league(c.league)} league)`);
  const checkInBy = timeWords(minutesBefore(season.race.at, season.race.checkInMinutes));
  const dates = [
    ...(build ? [`Build day: ${dayWords(season.build.date)}, ${timeWords(season.build.from)} to ${timeWords(season.build.to)}, ${season.build.where}. Bring paints.`] : []),
    `Car check-in: ${dayWords(season.checkin.date)} during club (leave your car to pre-qualify), or race day by ${timeWords(season.checkin.raceDayBy)}.`,
    `Race day: ${dayWords(season.race.date)}, ${timeWords(season.race.at)} sharp, ${season.race.where}. Cars checked in by ${checkInBy}.`,
  ];
  const closeLine = `You can add racers until ${dayWords(season.closes.date, { short: true })} at ${timeWords(season.closes.at)}${closesAtBuild(season) ? ', when build day starts' : ''}.`;
  const adultLine = adults > 0 ? `Adult League: ${adults} interested, ${GP_ADULT_FEE} each at check-in.` : '';
  const subject = changed ? `Updated: your Awana Grand Prix ${season.season} sign-up` : `You're in! Awana Grand Prix ${season.season}`;
  const lead = changed ? `Your sign-up is updated: ${count}.` : `You're signed up for the Awana Grand Prix: ${count}.`;
  const text = [
    lead, '', ...carLines, ...(adultLine ? ['', adultLine] : []), '', ...dates, '',
    'Change or cancel your sign-up with your private link:', link, closeLine, '',
    'This link is yours alone: please don’t forward this email.', 'A calendar file is attached.', '',
    'Kennebec Valley Baptist Church Awana', GP_PAGE, '',
  ].join('\n');
  const RED = '#EF494A'; const INK = '#1E1E22';
  const chips = cars.map((c) => `<td style="padding:4px"><div style="background:${INK};color:#fff;border-radius:12px;padding:10px 14px;text-align:center;font-family:Arial,Helvetica,sans-serif"><div style="font-size:12px;letter-spacing:1px">CAR</div><div style="font-size:32px;font-weight:bold;line-height:1">#${esc(c.n)}</div><div style="font-size:12px">${esc(league(c.league))}</div></div></td>`).join('');
  const html = `<!doctype html><html><body style="margin:0;background:#f4f4f4">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4"><tr><td align="center" style="padding:16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fff;border-radius:16px;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:${INK}">
<tr><td style="background:${INK};color:#fff;padding:14px 20px;font-weight:bold;font-style:italic;letter-spacing:2px;font-size:14px">AWANA GRAND PRIX ${esc(season.season)}</td></tr>
<tr><td style="background:${RED};color:#fff;padding:22px 20px"><div style="font-size:30px;font-weight:bold;line-height:1.1">${changed ? 'Sign-up updated' : 'You&#39;re in!'}</div><div style="font-size:16px;margin-top:6px">${esc(lead)}</div></td></tr>
<tr><td style="padding:16px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>${chips}</tr></table></td></tr>
${adultLine ? `<tr><td style="padding:0 20px 8px;font-size:15px">${esc(adultLine)}</td></tr>` : ''}
<tr><td style="padding:4px 20px 8px;font-size:15px;line-height:1.5">${dates.map((d) => `<p style="margin:0 0 8px">${esc(d)}</p>`).join('')}</td></tr>
<tr><td style="padding:8px 20px 4px"><a href="${esc(link)}" style="display:inline-block;background:${INK};color:#fff;text-decoration:none;font-weight:bold;padding:12px 18px;border-radius:10px">Change or cancel my sign-up</a></td></tr>
<tr><td style="padding:8px 20px 0;font-size:13px;color:#555">${esc(closeLine)}</td></tr>
<tr><td style="padding:8px 20px 20px;font-size:13px;color:#555">This link is yours alone: please don&#39;t forward this email. A calendar file is attached.<br>Kennebec Valley Baptist Church Awana &middot; <a href="${GP_PAGE}" style="color:#555">${GP_PAGE}</a></td></tr>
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
