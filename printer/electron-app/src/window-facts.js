// The facts behind the one window (docs/rules/printer-app.md, "facts, answer, actions"): one plain
// object made from what the app ALREADY knows, read fresh each time. src/answer.js turns it into the
// one sentence a volunteer reads; src/window-feed.js decides when that is sent. Electron-free: main.js
// hands in small getter functions, one per place that knows something (test/window-facts.test.cjs).
//
// The rules of this file:
//   - A fact nobody can tell right now is the words 'not known' (NOT_KNOWN). Never a guess, never a
//     default. A getter that is missing, throws, or gives something odd is 'not known' too.
//   - Every state is a WORD, never true or false, so 'not known' can never pass for a yes.
//   - An old look is not a look: past its age limit it is 'not known' again.
//   - Nothing private comes through. Only words from the fixed lists here, numbers, times, and three
//     short names people chose themselves (this computer, the printer, the TV). Never a child's name,
//     a session, a key, an address or an error's own text, whatever a getter hands over.
//   - It asks nothing of the internet or the printer, and starts no timer. A read costs next to
//     nothing (two getters look at a small file), so src/window-feed.js may read while the window is open.
//
// Beside each fact: the file and the function that knows it. main.js hands them in where it makes
// `windowFacts` (test/main-window.test.cjs keeps that list and GETTERS the same).
'use strict';

const { zonedParts, clubNightToday, nextClubNight, DEFAULT_TIMEZONE } = require('./display/clubNight');
const { hoursMinutes, parseClock } = require('./display/settings');

const NOT_KNOWN = 'not known';

const MINUTE = 60 * 1000;
// print-server/server/spooler.js PRINTER_STATE_STALE_MS and SPOOLER_STUCK_MS (the test compares them).
const PRINTER_LOOK_MAX_MS = 3 * MINUTE;
const STUCK_MS = 90 * 1000;
// The app talks to the church service every 2 minutes on a club evening and every 15 the rest of the
// week (src/device-sync.js). Older than this, what it heard says nothing about now.
const INTERNET_MAX_MS = 20 * MINUTE;
// What this file saw by itself (since when, how often in a row) counts only while somebody keeps reading:
// src/window-feed.js reads every 2 seconds while the window is seen, and not at all while it is closed.
const WATCHED_MS = 10 * 1000;
// The last /health answer; main.js watchServer() asks once a minute.
const HEALTH_MAX_MS = 3 * MINUTE;
// A tag that failed longer ago than this says nothing about now: the service itself has dropped it by then
// (worker/src/printq.js JOB_TTL_MS, the test compares them).
const FAILED_MAX_MS = 120 * MINUTE;

// Windows' own numbers for a printer (Get-Printer, PrinterStatus). The ones that name a trouble are
// spooler.js PRINTER_STATUS_PROBLEMS plus six that it does not mention (19 = nothing left to print with,
// 20 = it could not print the page); a number in neither list is 'not known'. "ok" means Windows sees no
// trouble: Windows has no way to say that the printer is on.
const PRINTER_TROUBLE = Object.freeze({
  1: 'paused', 2: 'error', 4: 'jam', 5: 'out', 7: 'paper', 8: 'offline',
  13: 'offline', 19: 'error', 20: 'error', 21: 'error', 22: 'error', 23: 'open',
});
const PRINTER_OK = new Set([0, 6, 9, 10, 11, 14, 15, 16, 17, 18, 25]);

const SCREEN_IDS = ['lobby', 'projector', 'journey', 'classroom', 'cast'];
const SCREEN_REASONS = ['manual', 'schedule', 'hidden', 'off', 'always', 'black', 'preview'];

const isObject = (v) => v !== null && typeof v === 'object';
/** The church's date (YYYY-MM-DD) at a moment by this computer's clock: job-puller.js compares a tag's night with it. */
const churchDate = (/** @type {number} */ ms) => zonedParts(new Date(ms), DEFAULT_TIMEZONE).dateKey;
const yesNo = (v) => (v === true ? 'yes' : v === false ? 'no' : NOT_KNOWN);
const oneOf = (list, v) => (list.includes(v) ? v : NOT_KNOWN);
const count = (v) => (Number.isInteger(v) && v >= 0 ? v : NOT_KNOWN);
/** A moment as milliseconds, from a number or an ISO text. */
function moment(v) {
  const ms = typeof v === 'number' ? v : (typeof v === 'string' ? Date.parse(v) : NaN);
  return Number.isFinite(ms) && ms > 0 ? ms : NOT_KNOWN;
}
/** A short name a person chose: one line, no control characters, never long. */
function shortName(v) {
  if (typeof v !== 'string') return NOT_KNOWN;
  // eslint-disable-next-line no-control-regex
  const s = v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 60);
  return s || NOT_KNOWN;
}

// ── the label printer ────────────────────────────────────────────────────────

/** Windows' own line of waiting tags as the look found it, or null: nobody could read it. */
const lineOf = (look) => (isObject(look.spooler) && look.spooler.unknown !== true ? look.spooler : null);

/**
 * What the last look at the printer said. `look` is spooler.js cachedPrinterCheck, as it is; `before` is
 * the last line of waiting tags that could be read, {at, line}. A printer that is off often shows only
 * there, so a look that could not read the line is half a look: the line before it still counts while it
 * is not too old, and after that nobody knows.
 */
function printerState(look, now, before) {
  if (!isObject(look)) return NOT_KNOWN;
  const at = moment(look.checkedAt);
  if (at === NOT_KNOWN || now - at > PRINTER_LOOK_MAX_MS || at - now > MINUTE) return NOT_KNOWN;
  const types = new Set((Array.isArray(look.warnings) ? look.warnings : []).map((w) => (isObject(w) ? w.type : '')));
  if (types.has('printerUnset')) return 'unset';
  if (types.has('printerNotFound')) return 'missing';
  if (types.has('printerCheckFailed')) return NOT_KNOWN;
  const status = typeof look.printerStatus === 'number' ? look.printerStatus : NaN;
  if (Object.hasOwn(PRINTER_TROUBLE, status)) return PRINTER_TROUBLE[status];
  const line = lineOf(look) || (before && now - before.at <= PRINTER_LOOK_MAX_MS && before.at <= at ? before.line : null);
  if (!line) return NOT_KNOWN;
  if (Array.isArray(line.errorStatuses) && line.errorStatuses.length) return 'stuck';
  if (typeof line.oldestAgeMs === 'number' && line.oldestAgeMs >= STUCK_MS) return 'stuck';
  return PRINTER_OK.has(status) ? 'ok' : NOT_KNOWN;
}

// ── the club night ───────────────────────────────────────────────────────────

const PHASES = ['before', 'check-in', 'club', 'pickup', 'after'];

/**
 * The marks between the parts of the evening, in minutes of the day, each from the one place that has
 * it, or null. In order: check-in opens, club starts, pickup starts, the night is over.
 */
function eveningMarks({ schedule, clubNights }, dateKey, weekday) {
  const row = Array.isArray(clubNights) ? clubNights.find((n) => isObject(n) && n.dow === weekday) : null;
  const special = isObject(schedule) && isObject(schedule.specialDates) ? schedule.specialDates[dateKey] : null;
  const ownNight = isObject(special) && Array.isArray(special.windows) && special.windows.length > 0;
  const windows = ownNight ? special.windows : (isObject(schedule) && Array.isArray(schedule.windows) ? schedule.windows : []);
  const closing = windows.find((w) => isObject(w) && w.deck === 'closing');
  // A special meeting has its own times: the usual start and the usual printing hours say nothing about it.
  const start = ownNight ? null : (isObject(schedule) && isObject(schedule.meeting) ? parseClock(schedule.meeting.start) : null);
  return [
    row && !ownNight ? parseClock(row.start) : null,
    start,
    closing ? parseClock(closing.end) : null,
    row && !ownNight ? parseClock(row.end) : null,
  ];
}

/** Which part of the evening it is: only when both marks around `minutes` are really known. */
function phaseAt(marks, minutes) {
  let last = -1;
  marks.forEach((m, i) => { if (m !== null && m <= minutes) last = i; });
  let next = marks.length;
  for (let i = marks.length - 1; i >= 0; i--) if (marks[i] !== null && marks[i] > minutes) next = i;
  return next === last + 1 ? PHASES[last + 1] : NOT_KNOWN;
}

function nightFacts({ schedule, feed, clubNights }, now) {
  const date = new Date(now);
  const sources = { schedule: isObject(schedule) ? schedule : null, feed: isObject(feed) ? feed : null };
  const zone = sources.schedule && typeof sources.schedule.timezone === 'string' ? sources.schedule.timezone : DEFAULT_TIMEZONE;
  const { dateKey, weekday, minutes } = zonedParts(date, zone);
  let today = NOT_KNOWN;
  // With the schedule, THE club-night rule decides (src/display/clubNight.js). Without it only the
  // printing hours' weekday is known: enough to say "not tonight", never enough to say "tonight" (a
  // Wednesday off is only in the calendar).
  if (sources.schedule) today = clubNightToday(date, sources) ? 'yes' : 'no';
  else if (Array.isArray(clubNights) && clubNights.length && !clubNights.some((n) => isObject(n) && n.dow === weekday)) today = 'no';
  const next = sources.schedule ? nextClubNight(date, sources) : null;
  return {
    // The date and the minute of the day on the church's clock.
    date: dateKey,
    minutes,
    // yes | no: is there club today. src/display/clubNight.js clubNightToday(), from display.js `sources`.
    today,
    // before | check-in | club | pickup | after | another day.
    phase: today === 'no' ? 'another day' : today === 'yes' ? phaseAt(eveningMarks({ schedule: sources.schedule, clubNights }, dateKey, weekday), minutes) : NOT_KNOWN,
    // The next club night, YYYY-MM-DD. src/display/clubNight.js nextClubNight().
    next: next || NOT_KNOWN,
  };
}

// ── the whole ────────────────────────────────────────────────────────────────

/**
 * @param {Record<string, () => any>} get  the getters below; every one may be missing
 * @param {{ now?: () => number }} [deps]
 *
 * What main.js hands in (the test keeps this list and the code the same):
 *   roles            main.js `roles` (src/roles.js)
 *   version          main.js app.getVersion()
 *   serverState      main.js `serverState` (startServer, watchServer)
 *   startFailureKind main.js `startFailureKind` (startServer)
 *   startGaveUp      main.js startRetry.gaveUp() (src/server-watch.js)
 *   healthMisses     main.js `healthMisses` (watchServer)
 *   health           {at, body}: the last /health answer, main.js `lastHealth` (probeServer, once a minute
 *                    and right after a start, WIRING 3)
 *   tagSignIn        yes or no only: Boolean(serverModule.syncSignIn()) (print-server/server/relay.js).
 *                    Never the session itself
 *   appSignIn        main.js syncSession.status() (src/sync-session.js)
 *   device           main.js deviceSync.status() (src/device-sync.js)
 *   station          main.js `stationState` (ensureStation)
 *   cloud            serverModule.cloudStatus() (print-server/server/station.js). Its `jobs` is
 *                    job-puller.js status(), with what WIRING 1 below adds
 *   bell             main.js screenBell.status() (print-server/station-wake.js), screen computers only
 *   printerName      main.js currentConfig.printerName
 *   printerLook      serverModule.printerLook(): print-server/server/spooler.js `cachedPrinterCheck`, as it is
 *   repair           serverModule.printerRepairStatus() (print-server/server/printer-repair.js)
 *   repairAsked      main.js `printerRepairRunning` (repairLabelPrinter)
 *   busy             main.js serverBusy()
 *   tagsToday        {count, lastAt, otherAt} and nothing else, from serverModule.tonightCheckins()
 *                    (print-server/server/tonight-count.js): how many children are in `active`, the timestamp
 *                    of the first of `entries`, and that of the first one without `cloudCheckin`: a tag printed
 *                    another way (the check-in extension, a reprint), so paper for certain. A row with it may be
 *                    a check-in on the youth page, which prints nothing. The rows hold children's names: they
 *                    never leave that getter
 *   testTagAt        main.js: when the last test tag from the window went out well, or null. On its own, never
 *                    mixed into `otherAt`: that one is also compared with `lastAt`
 *   tagTimes         {sentAt, failedAt, unsure}: serverModule.tagTimes() (print-server/tag-times.js), what became of
 *                    the last labels whoever asked for them. The label puller knows only its own jobs, so without
 *                    this a tag of the check-in extension or a test tag that failed read "Ready to print name tags."
 *   displayInfo      main.js display.info() (src/display/display.js)
 *   displayFacts     main.js display.facts() (src/display/display.js): {up, reason, manualUntil, tv, page,
 *                    shutdownAt}, see "the screen" below. All of them at once: with `tv` or `page` left out
 *                    a screen that is up reads "Checking."
 *   schedule, feed   main.js display.calendar() (src/display/display.js `sources`). A computer that only prints
 *                    has neither, and the print server only knows the weekday and its printing hours: there the
 *                    part of a club evening stays 'not known'. Nothing is asked of the internet for it
 *   clubNights       serverModule.clubNights() (print-server/server/config.js churchConfig.clubNights)
 *   update           main.js `updateState` (src/update-state.js)
 *   updateReadyAt    main.js `updateReady`: when it was downloaded (WIRING 4)
 *   installing       main.js `installInFlight` (performQuitAndInstall)
 *
 * WIRING: what the app does for these facts, and what goes wrong without it. All of it is in place (13.0.0).
 * Conditions, not wishes: without one of them a sentence comes late, or says "Checking." for longer than it should.
 *   1. print-server/job-puller.js status() hands out five times and one yes or no (test/puller-times.test.cjs).
 *      It asks every 5 s, so they settle most questions both ways.
 *        answeredAt    when the service last answered the ask for tags: a good answer (heard()).
 *                      Without it a service that refuses only this computer's row on the settings page
 *                      (its list is full) reads as 'service' between two tags, though tags come in
 *        silentSince   the first ask since then that got no answer at all (r.status 0), else 0, also once one
 *                      was answered, well or not
 *        refusedSince  the first ask since then that was answered with a fault or a refusal (500, 503, 429,
 *                      403, 404), else 0. Not 401: that is signedOut. Without it a service that answers
 *                      everything but the ask for tags reads "Ready" while no tag can come in: while one of
 *                      these two is set, no other good answer counts
 *        notLetIn      true: the last answer was 403, this computer is not on the service's list of stations
 *        failedAt      when a tag last failed here with no paper since, else 0. Not where stats.failed and
 *                      stats.printed go up: those count jobs, not paper.
 *                      now(): the print route answered 5xx (or 2xx with success false: a batch of leader
 *                      tags), or the job could not be opened, or it threw before its route was called (a full
 *                      disk). Never for a 4xx or a MALFORMED code: that is the job's own trouble.
 *                      0: a 2xx answer that sent paper: not /print-welcome, not `duplicate`, not `printed: 0`.
 *                      Without it a tag that failed is only ever 'not known', never "not printing"
 *        staleNightAt  when a check-in was last refused for its night, 0 once one of the right night came: the
 *                      puller's own variable, as it is. Not "still shown" (its ten minutes): while the date
 *                      stays the same it is as wrong as it was. Without it a reprint hides a wrong date, and
 *                      a clock put right before the window was first opened is still called wrong
 *   2. src/ask-again.js asks the church service again (deviceSync.wake()) about 20 s after deviceSync went
 *      'offline' or 'error', again a minute after that, about 20 s after the computer woke from sleep, and
 *      when the window is opened while the last ask had no good answer. By itself deviceSync asks again in
 *      2 minutes, or in 15 on another day, and one lost ask proves nothing.
 *   3. main.js asks /health right after the print server started, not only at the next once a minute call.
 *      Practice mode is known from nowhere else, so until then nothing says "Ready".
 *   4. main.js keeps the moment updateMachine.apply('downloaded') ran and hands it in as updateReadyAt.
 *      Without it a window opened later cannot know if a waiting update is a minute old or hours: then it
 *      only has its own line, and never says "Back in a minute."
 *   5. After a good sign-in main.js lets the label puller ask at once, not at the end of its minute:
 *      serverModule.afterWake() does it (in signPrintServerIn()'s good answer). Without it the window
 *      says "Checking." for up to a minute after the right passphrase.
 *   6. A test tag asked for in the window (print-test-tag) keeps the time of its own good answer and hands it
 *      in as testTagAt. The count in /health cannot say it: a test tag between two of its answers may have
 *      come before the failure, and one printed the slow way is not in it at all.
 *   7. When "Fix it" has worked, main.js takes a new look at the printer (serverModule.lookAtPrinterNow()) and
 *      hands in repairAsked until that look is in. Without it the window goes back to "not connected", with
 *      Fix it, until the next once a minute look, and a person presses it again.
 */
const GETTERS = Object.freeze([
  'roles', 'version', 'serverState', 'startFailureKind', 'startGaveUp', 'healthMisses', 'health', 'tagSignIn',
  'appSignIn', 'device', 'station', 'cloud', 'bell', 'printerName', 'printerLook', 'repair', 'repairAsked', 'busy',
  'tagsToday', 'testTagAt', 'tagTimes', 'displayInfo', 'displayFacts', 'schedule', 'feed', 'clubNights', 'update', 'updateReadyAt', 'installing',
]);

function createWindowFacts(get, { now: clock = Date.now } = {}) {
  // Since when something has been so, for the short waits in answer.js (a blip is not an outage).
  const since = { station: null, update: null };
  // The asks that got no good answer: when the first and the newest were, with no good answer in between.
  let silence = null;
  let tagsWereOut = false; // at the last read nobody was signed in for the tags
  let tagsInSince = 0;     // and when that ended
  let readAt = null;       // when the facts were read last
  let updateBefore = NOT_KNOWN; // and what the update was doing then
  let lastLine = null;   // the last line of waiting tags that could be read, and when: {at, line}

  // Is this computer printing the tags it is given? Two places know when one failed: the label puller, for the
  // jobs it took from the service, and the print server's own tagTimes, for every label. The puller's two counts
  // cannot say it: `failed` goes up for a job that is refused for its own sake too (a reprint of a tag this
  // computer never printed), and `printed` for a check-in on the youth page, which sends no paper. So as long as
  // the puller does not say when a tag really failed (WIRING 1), a failure is 'not known', and nothing but paper
  // or a repair ends it.
  //
  // 'unsure' is a doubt that only the next tag can settle: one failed or was refused here, nothing came out
  // since, and whether the next one will, nobody can tell. A test tag settles it (src/answer.js asks for one).
  let tried = null;    // what the puller had counted at the last read: {failed, printed, error}
  let trouble = null;  // the puller's newest failure: {at, word, printed}, `word` being what is known of it by now
  let own = null;      // the newest failure in tagTimes: {at, word}
  let moved = null;    // the refusal for a wrong date after which this computer had another date, and when that was seen: {refusedAt, at}
  let sentBy = null;   // the print server's own count of tags at its last /health answer: {at, sent}
  let sentAfter = 0;   // a tag went to the printer some time after this moment, whoever sent it

  // From when on paper counts, for each of the moments it is asked about: {at, from, old, came}.
  const marks = {};
  /**
   * Did a tag come out after this moment? Once it did, that stays so. A moment later than now means that the
   * clock was set back: then a tag counts from when that was seen, and none that has a time to come already.
   */
  function paperSince(key, at, now, paper) {
    if (!marks[key] || marks[key].at !== at) marks[key] = { at, from: at, old: [], came: false };
    const m = marks[key];
    if (m.from > now) { m.from = now; m.old = [...paper]; }
    if (paper.some((p) => typeof p === 'number' && p >= m.from && p <= now && !m.old.includes(p))) m.came = true;
    return m.came;
  }

  /** What is known by now of a tag that did not print: 'no' once something ended it, `doubt` where only the next tag can tell. */
  function settle(t, key, now, paper, fix, doubt) {
    if (!['yes', doubt].includes(t.word)) return;
    const came = paperSince(key, t.at, now, paper);
    const fixed = moment(fix.at) !== NOT_KNOWN && moment(fix.at) >= marks[key].from && moment(fix.at) <= now ? fix.outcome : '';
    if (came || fixed === 'fixed') t.word = 'no';
    // Windows saw nothing wrong before the fix either: whether it helped, only the next tag can tell.
    else if (fixed === 'was-fine' && fix.trigger === 'manual') t.word = doubt;
  }
  /** A failure from hours ago, or from a time to come (the clock was set back), says nothing about now. */
  const byAge = (t, now, doubt) => (t.word === 'yes' && !(now - t.at >= 0 && now - t.at <= FAILED_MAX_MS) ? doubt : t.word);

  /** Of the jobs the label puller took from the service. */
  function pullerFailing(jobs, now, paper, fix) {
    const failed = count(jobs.failed);
    const printed = count(jobs.printed);
    if (failed === NOT_KNOWN || printed === NOT_KNOWN) return NOT_KNOWN;
    const told = typeof jobs.failedAt === 'number';
    const doubt = told ? 'unsure' : NOT_KNOWN;
    // Only which of these it is: the text itself may hold anything, and it is never cleared.
    const error = typeof jobs.lastError === 'string' ? jobs.lastError : '';
    const noKey = ['cannot-open', 'no-station-key'].includes(error);
    const before = tried && tried.failed <= failed ? tried : { failed: 0, printed: 0, error: '' }; // fewer = a new puller
    if (trouble && tried && failed < tried.failed) trouble.printed = -1;
    tried = { failed, printed, error };
    if (told) {
      if (jobs.failedAt <= 0) trouble = null;
      else if (!trouble || trouble.at !== jobs.failedAt) trouble = { at: jobs.failedAt, word: noKey ? 'key' : 'yes', printed };
    } else if (failed > before.failed || (error !== '' && error !== before.error)) {
      // Others were taken since the last read too (the window was closed): before the refusal or after it?
      const word = printed > before.printed ? NOT_KNOWN : noKey ? 'key' : error === 'stale-night' ? 'date' : NOT_KNOWN;
      trouble = { at: now, word, printed };
    }
    // A key or a date is no longer what is wrong once a later job was taken, and until then no paper ends it.
    // Nor does time: a key that opens nothing opens nothing two hours later either.
    if (trouble && ['key', 'date'].includes(trouble.word) && printed !== trouble.printed) trouble.word = doubt;
    // Refused for its night: the date is wrong for as long as it is the one this computer had then. Another date
    // is a clock put right, or another day: a tag of the right night ends it, and so does any tag that came out
    // since. A date that is still wrong is told again with the next tag that is refused.
    const refusedAt = typeof jobs.staleNightAt === 'number' ? jobs.staleNightAt : trouble && trouble.word === 'date' ? trouble.at : 0;
    if (refusedAt > 0 && !(moved && moved.refusedAt === refusedAt)) {
      if (refusedAt <= now && churchDate(refusedAt) === churchDate(now)) return 'date';
      moved = { refusedAt, at: now };
    }
    if (trouble && trouble.word === 'date') trouble.word = doubt;
    const none = refusedAt > 0 && !(told && paperSince('moved', moved.at, now, paper)) ? doubt : 'no';
    if (!trouble) return none;
    settle(trouble, 'puller', now, paper, fix, doubt);
    return trouble.word === 'no' ? none : byAge(trouble, now, doubt);
  }

  /** Of every label, whoever asked for it (tagTimes). */
  function ownFailing(times, now, paper, fix) {
    if (typeof times.failedAt !== 'number') return NOT_KNOWN;
    if (times.failedAt <= 0) own = null;
    else if (!own || own.at !== times.failedAt) own = { at: times.failedAt, word: 'yes' };
    if (!own) return 'no';
    settle(own, 'own', now, paper, fix, 'unsure');
    return byAge(own, now, 'unsure');
  }

  function failing(jobs, times, now, paper, fix) {
    const words = [pullerFailing(jobs, now, paper, fix), ownFailing(times, now, paper, fix)];
    const word = ['date', 'key', 'yes', 'unsure', NOT_KNOWN].find((w) => words.includes(w)) || 'no';
    if (word !== 'no' || fix.outcome !== 'ready-labels-fail' || moment(fix.at) === NOT_KNOWN) return word;
    // The app's own repair found the printer ready while tags fail: "no" only with a tag that came out since, or
    // with the print server's word that the last one did come out (on the backup printer, say).
    return times.sentAt > 0 || paperSince('no help', moment(fix.at), now, paper) ? 'no' : 'unsure';
  }
  /** The moments a tag went to the printer, or after which one did, that the label puller need not know of. */
  function paperSeen(otherAt, testTagAt, sentAt, health, healthAt) {
    const sent = isObject(health.printTiming) && isObject(health.printTiming.helper) ? count(health.printTiming.helper.printed) : NOT_KNOWN;
    if (sent !== NOT_KNOWN) {
      if (sentBy && sent > sentBy.sent) sentAfter = sentBy.at;
      sentBy = { at: healthAt, sent };
    }
    return [otherAt, testTagAt, sentAt, sentAfter].filter((at) => typeof at === 'number' && at > 0);
  }
  const held = (key, on, at) => {
    if (!on) { since[key] = null; return NOT_KNOWN; }
    if (since[key] === null || since[key] > at) since[key] = at;
    return since[key];
  };

  function read() {
    const now = clock();
    // Nobody read for a while (the window was closed, the computer slept): what went on is not known.
    if (readAt === null || now < readAt || now - readAt > WATCHED_MS) {
      since.station = null;
      since.update = null;
      silence = null;
      updateBefore = NOT_KNOWN;
    }
    readAt = now;
    const ask = (name) => {
      try { return typeof get[name] === 'function' ? get[name]() : undefined; } catch { return undefined; }
    };
    const askObject = (name) => { const v = ask(name); return isObject(v) ? v : {}; };

    const roles = askObject('roles');
    const setUp = yesNo(roles.setupDone);
    const cloud = askObject('cloud');
    const jobs = isObject(cloud.jobs) ? cloud.jobs : {};
    const station = askObject('station');
    const device = askObject('device');
    const tagsToday = askObject('tagsToday');
    const tagTimes = askObject('tagTimes');
    const healthAnswer = askObject('health');
    const healthAt = moment(healthAnswer.at);
    const healthFresh = healthAt !== NOT_KNOWN && now - healthAt <= HEALTH_MAX_MS && isObject(healthAnswer.body);
    const health = healthFresh ? healthAnswer.body : {};
    const healthSync = isObject(health.sync) ? health.sync : {};
    const healthTypes = new Set((Array.isArray(health.warnings) ? health.warnings : []).map((w) => (isObject(w) ? w.type : '')));

    // ── the internet: the newest word wins ──
    const heard = [];
    const hear = (word, at) => { if (at !== NOT_KNOWN && at <= now + MINUTE) heard.push({ word, at }); };
    if (device.state === 'ok' || device.state === 'signed-out') hear('ok', moment(device.at)); // "signed out" is an answer too
    if (device.state === 'offline') hear('gone', moment(device.at));
    if (device.state === 'error') hear('service', moment(device.at)); // it answered with a fault, or with "too many today"
    if (healthSync.state === 'ok') hear('ok', moment(healthSync.checkedAt));
    if (healthSync.state === 'unreachable') hear('service', moment(healthSync.checkedAt));
    if (healthTypes.has('syncRelay')) hear('service', healthAt);
    if (station.state === 'waiting' && station.error === 'unreachable') hear('gone', now - 30 * 1000); // tried every 30 s
    if (askObject('bell').open === true) hear('ok', now); // an open line answers within 70 s or is closed
    // The newest check-in came from the service, unless it was printed another way: the check-in extension
    // hands its tags straight to this computer, and that is just what a desk uses while the service is down.
    if (moment(tagsToday.lastAt) !== moment(tagsToday.otherAt)) hear('ok', moment(tagsToday.lastAt));
    hear('ok', moment(jobs.answeredAt));
    // The ask for tags itself has the last word about whether tags can come in. From the first one that got no
    // good answer on (a fault, a refusal, nothing at all), nobody else's good word counts, until one is answered
    // well. "No internet" only when nobody else was answered since either. A 403 is not the service but this
    // computer: that is `station` below.
    const lastAsk = moment(jobs.lastLeaseAt);
    const [refusedSince, silentSince] = [jobs.refusedSince, jobs.silentSince].map((v) => (jobs.signedOut === true ? NOT_KNOWN : moment(v)));
    const notLetIn = jobs.notLetIn === true && refusedSince !== NOT_KNOWN;
    const refused = !notLetIn && (refusedSince !== NOT_KNOWN || (jobs.routeMissing === true && jobs.signedOut !== true));
    let okUntil = Infinity;
    if (refused || silentSince !== NOT_KNOWN) {
      const newest = lastAsk === NOT_KNOWN ? now : lastAsk;
      const first = refused ? refusedSince : silentSince;
      okUntil = first === NOT_KNOWN ? 0 : Math.min(first, newest); // a clock set back: never later than the newest ask
      const word = refused || heard.some((h) => h.word === 'ok' && h.at > okUntil) ? 'service' : 'gone';
      hear(word, okUntil || newest);
      hear(word, newest);
    }
    const fresh = heard.filter((h) => now - h.at <= INTERNET_MAX_MS);
    const newestOk = Math.max(0, ...fresh.filter((h) => h.word === 'ok' && h.at <= okUntil).map((h) => h.at));
    const bad = fresh.filter((h) => h.word !== 'ok' && h.at >= newestOk);
    if (!bad.length || (silence && silence.from < newestOk)) silence = null;
    if (bad.length) {
      const times = bad.map((h) => h.at);
      silence = { from: Math.min(...times, silence ? silence.from : Infinity), to: Math.max(...times, silence ? silence.to : 0) };
    }
    const internet = bad.length ? (bad.some((h) => h.word === 'gone') ? 'gone' : 'service') : (newestOk ? 'ok' : NOT_KNOWN);

    // ── the tags' own sign-in, and whether this computer is taking the church's tags ──
    // The app's own sign-in can be over while the tags' one still works: once tags are being taken, only
    // the tags' own sign-in counts.
    const tagSignIn = ask('tagSignIn');
    const own = ask('appSignIn');
    if (tagSignIn === true && tagsWereOut) tagsInSince = now;
    if (typeof tagSignIn === 'boolean') tagsWereOut = !tagSignIn;
    // "Signed out" from the label puller or the station is a word from their last ask, up to a minute ago.
    // A sign-in that is newer (seen here, checked by the print server, or made in the setup window) has not
    // been tried by them yet: not known, neither out nor in.
    const saidOut = jobs.signedOut === true || (station.state === 'signed-out' && cloud.station !== true);
    const signedInAt = Math.max(tagsInSince, ...[healthSync.state === 'ok' ? healthSync.checkedAt : 0, isObject(own) ? own.at : 0].map(moment).filter((at) => at !== NOT_KNOWN && at <= now));
    const outIsOld = tagSignIn === true && (jobs.signedOut === true
      ? lastAsk === NOT_KNOWN || signedInAt > lastAsk
      : now - signedInAt < MINUTE);   // the station tries again every 30 s
    const tagsOut = tagSignIn === false || (saidOut && !outIsOld);
    const taking = cloud.station === true && !notLetIn ? 'taking'
      : station.state === 'refused' ? 'refused'
        : notLetIn || (cloud.station === false && ['waiting', 'signed-out'].includes(station.state)) || station.state === 'waiting' ? 'waiting' : NOT_KNOWN;

    // The app's own, as main.js deviceSession() has it: a print computer without one uses the tags'.
    let app = NOT_KNOWN;
    if (device.state === 'signed-out') app = 'out';
    else if (isObject(own)) app = own.signedIn === true || (roles.print === true && tagSignIn === true) ? 'in' : (roles.print === true && tagSignIn !== false ? NOT_KNOWN : 'out');

    // ── the part of the app that prints ──
    const serverState = askObject('serverState');
    const failureKind = ask('startFailureKind');
    const misses = ask('healthMisses');
    let server = NOT_KNOWN;
    if (serverState.status === 'starting') server = 'starting';
    else if (serverState.status === 'running') server = misses === 0 ? 'running' : (misses > 0 ? 'hung' : NOT_KNOWN);
    else if (serverState.status === 'failed') server = failureKind === 'listen' ? 'port taken' : failureKind === 'start' ? 'broken' : 'stopped';

    // ── the printer ──
    const look = askObject('printerLook');
    const lookedAt = moment(look.checkedAt);
    const line = lineOf(look);
    if (line && lookedAt !== NOT_KNOWN) lastLine = { at: lookedAt, line };
    const repair = askObject('repair');
    const lastFix = isObject(repair.last) ? repair.last : {};
    const asked = ask('repairAsked');
    const fixing = repair.running === true || asked === true ? 'yes' : (repair.running === false && asked !== undefined ? 'no' : NOT_KNOWN);
    const printer = printerState(look, now, lastLine);

    // ── the screen ──
    const info = askObject('displayInfo');
    const settings = isObject(info.settings) ? info.settings : {};
    const hours = isObject(settings.hours) && parseClock(settings.hours.start) !== null && parseClock(settings.hours.end) !== null
      ? hoursMinutes(settings.hours) : null;
    const shown = askObject('displayFacts');

    // ── the update ──
    const u = ask('update');
    const installing = ask('installing');
    let update = NOT_KNOWN;
    if (installing === true) update = 'installing';
    else if (isObject(u)) update = u.downloaded ? 'ready' : u.available ? 'downloading' : u.error ? 'error' : u.checking ? 'checking' : u.upToDate ? 'up to date' : NOT_KNOWN;

    // Since when it waits to go in: told, or seen by this file as it happened. Never "since the window opened".
    const goingIn = (/** @type {string} */ word) => word === 'ready' || word === 'installing';
    const readyAt = moment(ask('updateReadyAt'));
    if (!goingIn(update)) since.update = null;
    else if (readyAt !== NOT_KNOWN) since.update = readyAt;
    else if (updateBefore !== NOT_KNOWN && !goingIn(updateBefore)) since.update = now;
    updateBefore = update;

    // Labels that went to the printer and may not have come out: the puller's in its journal, all others in tagTimes.
    const inJournal = count(Array.isArray(jobs.checkThePrinter) ? jobs.checkThePrinter.length : undefined);
    const notInJournal = count(tagTimes.unsure);
    const check = notInJournal === NOT_KNOWN || notInJournal === 0 ? inJournal : (inJournal === NOT_KNOWN ? 0 : inJournal) + notInJournal;
    const paper = paperSeen(moment(tagsToday.otherAt), moment(ask('testTagAt')), moment(tagTimes.sentAt), health, healthAt);

    const roster = isObject(cloud.bundles) && isObject(cloud.bundles.roster) ? cloud.bundles.roster : {};
    const list = isObject(health.csv) ? health.csv : {};

    return {
      at: now,

      computer: {
        setUp,                                             // yes | no: main.js `roles` (src/roles.js), written by finishSetup()
        name: shortName(roles.name),                       // "Check-in desk": the same
        tags: setUp === 'no' ? 'no' : yesNo(roles.print),  // yes | no, does it print name tags: the same
        screen: setUp === 'no' ? 'no' : yesNo(roles.display), // yes | no, does it run a TV: the same
        version: shortName(ask('version')),                // main.js app.getVersion()
      },

      server: {
        // running | starting | hung | port taken | broken | stopped. main.js startServer() and watchServer().
        // hung = it says running and missed the last once-a-minute call; the second miss restarts it.
        // port taken = another program holds its place, tried again each minute; broken = its files did not load.
        state: server,
        gaveUp: yesNo(ask('startGaveUp')),                 // yes | no, the tries ran out: src/server-watch.js createStartRetry()
      },

      signIn: {
        // in | out, the sign-in that fetches the tags: print-server/server/relay.js signedInToSync(), told
        // it is over by job-puller.js tick() (a 401), relay.js checkSyncSignIn() or main.js ensureStation().
        // Just signed in again, and none of them has tried it yet: not known.
        tags: tagsOut ? 'out' : tagSignIn === true && !saidOut ? 'in' : NOT_KNOWN,
        // in | out, the app's own (the settings page and Cast): main.js deviceSession(), src/sync-session.js
        // status(), src/device-sync.js signedOut().
        app,
      },

      station: {
        // taking | waiting | refused, is this computer taking the church's tags: main.js ensureStation(),
        // print-server/server/station.js cloudStatus(). refused = Windows cannot keep the key. waiting = the
        // service has not let it in, or does so no more (job-puller.js notLetIn: taken off its list).
        state: taking,
        // The puller's own time, or when it was first seen waiting: this file. While the part that prints does not
        // run no tag is asked for (main.js ensureStation()), and that is not the service's doing: not counted.
        since: held('station', taking === 'waiting' && !['starting', 'port taken', 'broken', 'stopped'].includes(server), notLetIn ? Math.min(refusedSince, now) : now),
      },

      internet: {
        // ok | gone | service, from the newest word of: src/device-sync.js failed() (gone = nothing answered,
        // service = it answered with a fault),
        // print-server/server/relay.js checkSyncSignIn() and its breaker (service = the church service did not
        // answer), job-puller.js heard() (the ask for tags: refused, or not answered while others are, = service), main.js
        // ensureStation(), print-server/station-wake.js, and a check-in that came from the check-in page. Up to
        // 2 minutes behind on a club evening, 15 on other days, until WIRING 1 is done.
        state: internet,
        // While it is gone or service: the first ask that got no good answer, and the newest one. One lost
        // ask is the same moment twice; answer.js says it is gone only when they are a minute apart. This file.
        since: silence ? silence.from : NOT_KNOWN,
        lastTry: silence ? silence.to : NOT_KNOWN,
      },

      printer: {
        name: shortName(ask('printerName')),               // main.js currentConfig.printerName (config.json)
        // ok | offline | missing | unset | out | paper | jam | open | paused | error | stuck. The last look:
        // print-server/server/spooler.js probePrinterWarnings(), once a minute and about 20 s after a tag.
        state: printer,
        lookedAt,                                          // when that look was taken: the same
        ageMs: lookedAt === NOT_KNOWN ? NOT_KNOWN : Math.max(0, now - lookedAt), // how old it is: this file
        fixing,                                            // yes | no: main.js repairLabelPrinter(), printer-repair.js
        // worked | failed | no help, the last try to bring it back, and when: print-server/printer-repair.js
        // status().last. no help = Windows called it ready before the try and after it, and a tag had failed all
        // the same: it is connected, so never "still not connected", and that failed tag is not put right.
        lastFix: typeof lastFix.outcome !== 'string' ? NOT_KNOWN
          : ['fixed', 'was-fine'].includes(lastFix.outcome) ? 'worked' : lastFix.outcome === 'ready-labels-fail' ? 'no help' : 'failed',
        lastFixAt: moment(lastFix.at),
      },

      labels: {
        printing: yesNo(ask('busy')),                      // yes | no: main.js serverBusy(), print-server/server/http.js isBusy()
        waiting: count(line ? line.count : undefined),                        // in Windows' own line at the last look: spooler.js summarizeSpoolerJobs()
        check,                                             // sent, and nobody knows if they came out: job-puller.js status() and tag-times.js, until "I looked at it"
        // no | yes | date | key | unsure, did a tag sent here fail, with no paper since: job-puller.js (WIRING 1) and
        // tag-times.js, which also knows a test tag and a tag of the check-in extension. date =
        // refused because its night is not the date this computer had, and it still has that date; key = this computer's key
        // does not open it; yes = the printing itself; unsure = one of these, and whether it is still so only the next
        // tag can tell (two hours ago, another date since, a repair that found nothing wrong). Paper since: the puller's
        // word, a label that went out (tagTimes.sentAt), a tag printed another way (tagsToday.otherAt), a test tag
        // (testTagAt), or more tags in /health printTiming.helper.printed (up to a minute late; a tag
        // the slow way is not in it). A repair that brought the printer back ends it too (`repair`).
        failing: failing(jobs, tagTimes, now, paper, lastFix),
        today: count(tagsToday.count),                     // children checked in through this computer today, with a tag or (youth page) without: tonight-count.js tonightCheckins()
        lastAt: moment(tagsToday.lastAt),                  // when the last of those was sent: the same
        practice: yesNo(health.rehearsal),                 // yes | no, every tag says TEST: config-routes.js isRehearsalActive()
      },

      children: {
        count: count(list.count),                          // on the list: print-server/server/updates.js /health csv.count
        readAt: moment(roster.at),                         // when this app last took in the list: job-puller.js createBundleSync()
      },

      screen: {
        id: oneOf(SCREEN_IDS, settings.screen),            // which screen: src/display/display.js info()
        cast: SCREEN_IDS.includes(settings.screen) ? yesNo(settings.screen === 'cast') : NOT_KNOWN, // yes | no: the same
        from: hours ? hours.openMin : NOT_KNOWN,           // its hours, in minutes of the day: the same
        until: hours ? hours.closeMin : NOT_KNOWN,
        tvName: isObject(info.monitor) ? shortName(info.monitor.label) : NOT_KNOWN, // the TV that was chosen: the same
        up: yesNo(shown.up),                               // yes | no: display.js facts(), as the rest here; openLobby(), closeLobby()
        why: oneOf(SCREEN_REASONS, shown.reason),          // display.js evaluate(), the reason it logs (visibility.js)
        shownUntil: moment(shown.manualUntil),             // "Show now" ends then: display.js state.overrides.manualUntil
        tv: oneOf(['there', 'gone', 'none chosen'], shown.tv), // display.js place(), `placedAs` with a saved TV or none
        page: oneOf(['ok', 'loading', 'failed'], shown.page),  // display.js did-fail-load and showOffline()
        turnsOffAt: moment(shown.shutdownAt),              // the two-minute card is up: display.js `warning`.deadline
      },

      update: {
        // up to date | checking | downloading | ready | installing | error. src/update-state.js, main.js
        // performQuitAndInstall(). ready = it goes in by itself once no tag is printing (a minute at most).
        state: update,
        percent: isObject(u) ? count(u.percent) : NOT_KNOWN, // src/update-progress.js percent()
        since: since.update === null ? NOT_KNOWN : since.update, // when it was downloaded: main.js (WIRING 4), or this file if it saw it
      },

      night: nightFacts({ schedule: ask('schedule'), feed: ask('feed'), clubNights: ask('clubNights') }, now),
    };
  }

  return { read };
}

/**
 * What main.js may hand on of the print server's tonightCheckins(): a count and two times (`tagsToday` above).
 * Never one of its rows: they hold children's names.
 */
function tagsTodayFrom({ active, entries }) {
  const other = entries.find((e) => !e.cloudCheckin);
  return { count: active.length, lastAt: entries.length ? entries[0].timestamp : null, otherAt: other ? other.timestamp : null };
}

/** The facts when nothing at all can be told (a start, or a fault while reading). */
const nothingKnown = (now = Date.now()) => createWindowFacts({}, { now: () => now }).read();

module.exports = { createWindowFacts, nothingKnown, tagsTodayFrom, NOT_KNOWN, GETTERS, PHASES, PRINTER_LOOK_MAX_MS, STUCK_MS, WATCHED_MS, FAILED_MAX_MS };
