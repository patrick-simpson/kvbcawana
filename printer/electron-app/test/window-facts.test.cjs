'use strict';
// The facts behind the one window (src/window-facts.js): what is known, what is 'not known', and
// nothing private. Electron-free: every getter here is a made-up one.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createWindowFacts, nothingKnown, NOT_KNOWN, GETTERS, PHASES, PRINTER_LOOK_MAX_MS, STUCK_MS, WATCHED_MS, FAILED_MAX_MS } = require('../src/window-facts');
const { LOOK_MS } = require('../src/window-feed');

const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8').replace(/\r\n/g, '\n');
const MIN = 60 * 1000;
// Wednesday, January 6, 2027, 6:14 pm at the church.
const CLUB = Date.UTC(2027, 0, 6, 23, 14);
const at = (hhmm, day = 6) => { const [h, m] = hhmm.split(':').map(Number); return Date.UTC(2027, 0, day, h + 5, m); };
const SCHEDULE = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', 'shared', 'schedule.json'), 'utf8'));
const CLUB_NIGHTS = JSON.parse(read('../print-server/church-config.json')).clubNights;

/** What job-puller.js status() hands out on a good night. */
const PULLER = { lastLeaseAt: CLUB - 3000, printed: 12, failed: 0, dropped: 0, duplicates: 0, inFlight: 0, signedOut: false, routeMissing: false, lastError: null, checkThePrinter: [] };

/** A check-in computer with a TV on a good club night. `change` replaces getters by value. */
function facts(change = {}, now = CLUB) {
  const values = {
    roles: { print: true, display: true, name: 'Check-in desk', setupDone: true },
    version: '13.0.0',
    serverState: { status: 'running', error: null },
    startFailureKind: null,
    startGaveUp: false,
    healthMisses: 0,
    health: { at: now - 20000, body: { warnings: [], rehearsal: false, csv: { count: 84 }, sync: { state: 'ok', checkedAt: new Date(now - 5 * MIN).toISOString() } } },
    tagSignIn: true,
    appSignIn: { signedIn: true },
    device: { state: 'ok', at: new Date(now - MIN).toISOString() },
    station: { state: 'ready', error: '' },
    cloud: { station: true, jobs: PULLER, bundles: { roster: { at: now - 60 * MIN, night: '2027-01-06' } } },
    bell: { open: true },
    printerName: 'D450 label printer',
    printerLook: { warnings: [], checkedAt: now - 30000, printerStatus: 0, spooler: { unknown: false, count: 0, oldestAgeMs: null, stuck: false, errorStatuses: [] } },
    repair: { running: false, last: null },
    repairAsked: false,
    busy: false,
    tagsToday: { count: 12, lastAt: new Date(now - 2 * MIN).toISOString() },
    tagTimes: { sentAt: now - 2 * MIN, failedAt: 0, unsure: 0 },
    displayInfo: { running: true, settings: { screen: 'lobby', hours: { start: '16:00', end: '20:00' } }, monitor: { id: 2, label: 'LG TV' } },
    displayFacts: { up: true, reason: 'schedule', manualUntil: 0, tv: 'there', page: 'ok', shutdownAt: null },
    schedule: SCHEDULE,
    feed: null,
    clubNights: CLUB_NIGHTS,
    update: { upToDate: true, downloaded: null, available: null, error: null, percent: null },
    installing: false,
    ...change,
  };
  const get = {};
  for (const [k, v] of Object.entries(values)) get[k] = typeof v === 'function' ? v : () => v;
  return createWindowFacts(get, { now: () => now }).read();
}
const leaves = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? leaves(v, `${p}${k}.`) : [[`${p}${k}`, v]]));

describe('a good club night', () => {
  it('every fact is known, and each one says what is true', () => {
    const f = facts();
    const unknown = leaves(f).filter(([, v]) => v === NOT_KNOWN).map(([k]) => k);
    // Only what is not going on right now: no waiting station, outage, repair, update, Show now or shutdown.
    assert.deepEqual(unknown.sort(), ['internet.lastTry', 'internet.since', 'printer.lastFix', 'printer.lastFixAt', 'screen.shownUntil', 'screen.turnsOffAt', 'station.since', 'update.percent', 'update.since']);
    assert.deepEqual(f.computer, { setUp: 'yes', name: 'Check-in desk', tags: 'yes', screen: 'yes', version: '13.0.0' });
    assert.equal(f.server.state, 'running');
    assert.equal(f.internet.state, 'ok');
    assert.equal(f.station.state, 'taking');
    assert.equal(f.printer.state, 'ok');
    assert.equal(f.printer.ageMs, 30000);
    assert.equal(f.labels.today, 12);
    assert.equal(f.children.count, 84);
    assert.equal(f.screen.up, 'yes');
    assert.equal(f.screen.from, 16 * 60);
    assert.equal(f.night.phase, 'club');
  });

  it('no fact is ever true, false, null or undefined: a word that is not known cannot pass for a yes', () => {
    for (const f of [facts(), facts({ busy: 'odd', roles: null, cloud: 7 }), nothingKnown(CLUB)]) {
      for (const [k, v] of leaves(f)) assert.ok(typeof v === 'string' || Number.isFinite(v), `${k} is ${v}`);
    }
  });
});

describe('what is not known is said, never guessed', () => {
  it('with no getter at all only the clock is known', () => {
    const f = nothingKnown(CLUB);
    const known = leaves(f).filter(([, v]) => v !== NOT_KNOWN).map(([k]) => k);
    assert.deepEqual(known.sort(), ['at', 'night.date', 'night.minutes']);
  });

  it('a getter that is missing, throws or answers nonsense takes down its own facts and nothing else', () => {
    for (const name of GETTERS) {
      for (const bad of [undefined, null, 'x', 42, [], {}, () => { throw new Error('no'); }]) {
        let f;
        assert.doesNotThrow(() => { f = facts({ [name]: bad }); }, name);
        assert.equal(f.at, CLUB);
        if (!['serverState', 'healthMisses'].includes(name)) assert.equal(f.server.state, 'running', name);
        if (!['printerLook'].includes(name)) assert.equal(f.printer.state, 'ok', name);
      }
    }
  });

  it('the list of getters in the code is the list the reader asks', () => {
    const src = read('src/window-facts.js');
    const asked = new Set([...src.matchAll(/ask(?:Object)?\('(\w+)'\)/g)].map((m) => m[1]));
    assert.deepEqual([...asked].sort(), [...GETTERS].sort());
  });

  it('an old look at the printer is not a look', () => {
    const look = (age) => ({ warnings: [], checkedAt: CLUB - age, printerStatus: 0, spooler: { unknown: false, count: 0, errorStatuses: [], oldestAgeMs: null } });
    assert.equal(facts({ printerLook: look(PRINTER_LOOK_MAX_MS - 1000) }).printer.state, 'ok');
    const old = facts({ printerLook: look(PRINTER_LOOK_MAX_MS + 1000) });
    assert.equal(old.printer.state, NOT_KNOWN);
    assert.equal(old.printer.lookedAt, CLUB - PRINTER_LOOK_MAX_MS - 1000, 'when it was taken stays true');
    // 0 is how the print server says "look again" (after sleep, after a repair).
    assert.equal(facts({ printerLook: { ...look(0), checkedAt: 0 } }).printer.state, NOT_KNOWN);
    assert.equal(facts({ printerLook: { ...look(0), checkedAt: 0 } }).printer.lookedAt, NOT_KNOWN);
  });

  it('a number Windows never explained is not known, and never ok', () => {
    const look = (printerStatus) => facts({ printerLook: { warnings: [], checkedAt: CLUB, printerStatus, spooler: { unknown: false, count: 0, errorStatuses: [], oldestAgeMs: null } } }).printer.state;
    for (const s of [null, undefined, 3, 12, 24, 99, -1, '0', NaN]) assert.equal(look(s), NOT_KNOWN, String(s));
    assert.equal(look(11), 'ok');
    // The whole list of numbers that are no trouble: normal, manual feed, busy, printing, waiting, warming
    // up, low, saving power. A new one here has to be read up on first.
    assert.deepEqual([...Array(40).keys()].filter((s) => look(s) === 'ok'), [0, 6, 9, 10, 11, 14, 15, 16, 17, 18, 25]);
    assert.deepEqual([19, 20].map(look), ['error', 'error'], 'nothing to print with, and a page it could not print');
  });
});

describe('the printer', () => {
  const state = (over) => facts({ printerLook: { warnings: [], checkedAt: CLUB, printerStatus: 0, spooler: { unknown: false, count: 0, errorStatuses: [], oldestAgeMs: null }, ...over } }).printer.state;
  it('says what Windows says, in its own word', () => {
    assert.deepEqual([1, 2, 4, 5, 7, 8].map((printerStatus) => state({ printerStatus })), ['paused', 'error', 'jam', 'out', 'paper', 'offline']);
    assert.equal(state({ warnings: [{ type: 'printerUnset' }] }), 'unset');
    assert.equal(state({ warnings: [{ type: 'printerNotFound' }], printerStatus: null }), 'missing');
    assert.equal(state({ warnings: [{ type: 'printerCheckFailed' }] }), NOT_KNOWN);
  });
  it('a tag that sits in the line is stuck; three that are on their way are not', () => {
    const line = (o) => ({ spooler: { unknown: false, count: 3, oldestAgeMs: 4000, errorStatuses: [], ...o } });
    assert.equal(state(line({})), 'ok');
    assert.equal(state(line({ oldestAgeMs: STUCK_MS })), 'stuck');
    assert.equal(state(line({ errorStatuses: ['PaperOut'] })), 'stuck');
  });
  it('a line nobody could read is a number that is not known, never zero', () => {
    const f = facts({ printerLook: { warnings: [], checkedAt: CLUB, printerStatus: 0, spooler: { unknown: true, count: null, errorStatuses: [] } } });
    assert.equal(f.labels.waiting, NOT_KNOWN);
    assert.equal(f.printer.state, NOT_KNOWN, 'half a look is not a look');
  });
  it('when the line cannot be read, what it said last still counts for three minutes, and no longer', () => {
    let now = CLUB;
    const readable = (o) => ({ warnings: [], checkedAt: now, printerStatus: 0, spooler: { unknown: false, count: 1, oldestAgeMs: null, errorStatuses: [], ...o } });
    const unreadable = (o) => ({ warnings: [{ type: 'spoolerCheckFailed' }], checkedAt: now, printerStatus: 0, spooler: { unknown: true, count: null, oldestAgeMs: null, stuck: false, errorStatuses: [] }, ...o });
    for (const [first, word] of [[{ oldestAgeMs: 2 * MIN }, 'stuck'], [{ count: 0 }, 'ok']]) {
      now = CLUB;
      let look = readable(first);
      const f = createWindowFacts({ printerLook: () => look }, { now: () => now });
      assert.equal(f.read().printer.state, word);
      now += MIN; look = unreadable();
      assert.equal(f.read().printer.state, word);
      assert.equal(f.read().labels.waiting, NOT_KNOWN);
      now += 2.5 * MIN; look = unreadable();
      assert.equal(f.read().printer.state, NOT_KNOWN);
      now += MIN; look = readable({ count: 0 });
      assert.equal(f.read().printer.state, 'ok');
      now += 1000; look = unreadable({ printerStatus: 8 });
      assert.equal(f.read().printer.state, 'offline', 'what Windows says of the printer itself still counts');
    }
  });
  it('the limits and the numbers are the print server\'s own', () => {
    const src = read('../print-server/server/spooler.js');
    assert.match(src, /const PRINTER_STATE_STALE_MS = 3 \* 60 \* 1000;/);
    assert.equal(PRINTER_LOOK_MAX_MS, 3 * 60 * 1000);
    assert.match(src, new RegExp(`const SPOOLER_STUCK_MS = ${STUCK_MS};`));
    const table = /const PRINTER_STATUS_PROBLEMS = \{([^}]*)\}/.exec(src)[1];
    for (const n of [...table.matchAll(/(\d+):/g)].map((m) => Number(m[1]))) assert.notEqual(state({ printerStatus: n }), 'ok', `status ${n}`);
    for (const t of ['printerUnset', 'printerNotFound', 'printerCheckFailed']) assert.ok(src.includes(`'${t}'`), t);
  });
});

describe('the part of the app that prints', () => {
  const state = (o) => facts(o).server.state;
  it('running, starting, hung, port taken, broken and stopped are told apart', () => {
    assert.equal(state({ serverState: { status: 'starting' } }), 'starting');
    assert.equal(state({ healthMisses: 1 }), 'hung');
    assert.equal(state({ serverState: { status: 'failed' }, startFailureKind: 'listen' }), 'port taken');
    assert.equal(state({ serverState: { status: 'failed' }, startFailureKind: 'start' }), 'broken');
    assert.equal(state({ serverState: { status: 'failed' }, startFailureKind: null }), 'stopped');
    assert.equal(state({ serverState: { status: 'odd' } }), NOT_KNOWN);
  });
});

describe('the internet', () => {
  const ago = (ms) => new Date(CLUB - ms).toISOString();
  const quiet = { bell: null, health: null, device: { state: 'off' }, tagsToday: null };
  const state = (o) => facts({ ...quiet, ...o }).internet.state;
  it('the newest word wins', () => {
    const sync = (s, ms) => ({ at: CLUB - 1000, body: { sync: { state: s, checkedAt: ago(ms) } } });
    assert.equal(state({ device: { state: 'offline', at: ago(MIN) }, health: sync('ok', 5 * MIN) }), 'gone');
    assert.equal(state({ device: { state: 'offline', at: ago(5 * MIN) }, health: sync('ok', MIN) }), 'ok');
    assert.equal(state({ health: sync('unreachable', MIN) }), 'service');
    assert.equal(state({ device: { state: 'ok', at: ago(MIN) }, health: { at: CLUB - 5000, body: { warnings: [{ type: 'syncRelay' }] } } }), 'service');
    assert.equal(state({ station: { state: 'waiting', error: 'unreachable' } }), 'gone');
    assert.equal(state({ device: { state: 'signed-out', at: ago(MIN) } }), 'ok', 'signed out is an answer from the service');
  });
  it('a word from too long ago says nothing', () => {
    assert.equal(state({}), NOT_KNOWN);
    assert.equal(state({ device: { state: 'ok', at: ago(25 * MIN) } }), NOT_KNOWN);
    assert.equal(state({ device: { state: 'offline', at: ago(25 * MIN) } }), NOT_KNOWN);
  });
  it('that the puller asked is not proof that anyone answered', () => {
    assert.equal(state({ cloud: { station: true, jobs: { lastLeaseAt: CLUB } } }), NOT_KNOWN);
  });
  it('keeps the first ask that got no answer and the newest one, and forgets both when one is answered', () => {
    let now = CLUB; let device = { state: 'offline', at: ago(0) };
    const f = createWindowFacts({ device: () => device }, { now: () => now });
    const times = () => { const { since, lastTry } = f.read().internet; return [since, lastTry]; };
    // The window is open: it reads every two seconds.
    const next = (ms, state) => { for (const end = now + ms; now < end;) { now += 2000; f.read(); } if (state) device = { state, at: new Date(now).toISOString() }; return times(); };
    assert.deepEqual(times(), [CLUB, CLUB]);
    assert.deepEqual(next(90 * 1000), [CLUB, CLUB], 'time that passes is not a second ask');
    assert.deepEqual(next(30 * 1000, 'offline'), [CLUB, CLUB + 2 * MIN]);
    assert.deepEqual(next(MIN, 'ok'), [NOT_KNOWN, NOT_KNOWN]);
    assert.deepEqual(next(MIN, 'offline'), [now, now]);
  });
  it('an answer that is a fault (a broken service, or no more asks allowed today) is a word too, and not a good one', () => {
    const device = { state: 'error', at: ago(10 * 1000), error: 'Saying hello: HTTP 503' };
    const ok5 = { at: CLUB - 1000, body: { sync: { state: 'ok', checkedAt: ago(5 * MIN) } } };
    assert.equal(state({ device, health: ok5 }), 'service', 'the older good word does not stand');
    assert.equal(state({ device: { ...device, at: ago(6 * MIN) }, health: ok5 }), 'ok', 'a newer good word does');
    assert.equal(state({ device, health: ok5, tagsToday: { count: 1, lastAt: ago(3000) } }), 'ok', 'tags still come');
  });
  it('what it saw before the window was closed says nothing about now', () => {
    let now = CLUB; let device = { state: 'offline', at: ago(0) }; let station = { state: 'waiting', error: 'refused-by-service' };
    const f = createWindowFacts({ device: () => device, station: () => station, cloud: () => ({ station: false }) }, { now: () => now });
    f.read();
    now += 60 * MIN; device = { state: 'offline', at: new Date(now - 2000).toISOString() };
    const later = f.read();
    assert.deepEqual([later.internet.since, later.internet.lastTry], [now - 2000, now - 2000], 'a new blink, two seconds old');
    assert.equal(later.station.since, now, 'let in and out again meanwhile, for all anyone knows');
    now -= 30 * MIN;
    assert.equal(f.read().station.since, now, 'a clock set back');
    assert.ok(WATCHED_MS >= 3 * LOOK_MS, 'an open window reads far more often, so it forgets nothing');
  });
  it('while the part that prints does not run, no tag is asked for: that wait is not the service\'s', () => {
    let now = CLUB; let serverState = { status: 'failed' };
    const f = createWindowFacts({ roles: () => ({ setupDone: true, print: true }), serverState: () => serverState, startFailureKind: () => 'listen', station: () => ({ state: 'waiting' }), cloud: () => ({ station: false }) }, { now: () => now });
    for (const end = now + 10 * MIN; now < end; now += 2000) f.read();
    assert.deepEqual([f.read().station.state, f.read().station.since], ['waiting', NOT_KNOWN]);
    serverState = { status: 'starting' };
    assert.equal(f.read().station.since, NOT_KNOWN);
    // It listens again: main.js asks at once, and "The check-in website has not let this computer in." never flashes by.
    serverState = { status: 'running' };
    assert.equal(f.read().station.since, now);
  });
  it('two places that ask are two asks', () => {
    const f = facts({ ...quiet, tagsToday: null, device: { state: 'offline', at: ago(90 * 1000) }, health: { at: CLUB, body: { sync: { state: 'unreachable', checkedAt: ago(10 * 1000) } } } });
    assert.deepEqual(f.internet, { state: 'gone', since: CLUB - 90 * 1000, lastTry: CLUB - 10 * 1000 });
  });
  it('a tag that went to the printer after the lost ask came from the service, so it is there', () => {
    const lost = { device: { state: 'offline', at: ago(MIN) } };
    assert.equal(state({ ...lost, tagsToday: { count: 3, lastAt: ago(4000) } }), 'ok');
    assert.equal(state({ ...lost, tagsToday: { count: 3, lastAt: ago(2 * MIN) } }), 'gone');
  });
  it('a tag of the check-in extension went straight to this computer: no word about the church service', () => {
    const lost = { device: { state: 'offline', at: ago(MIN) } };
    assert.equal(state({ ...lost, tagsToday: { count: 3, lastAt: ago(4000), otherAt: ago(4000) } }), 'gone');
    assert.equal(state({ tagsToday: { count: 3, lastAt: ago(4000), otherAt: ago(4000) } }), NOT_KNOWN);
    assert.equal(state({ ...lost, tagsToday: { count: 3, lastAt: ago(4000), otherAt: ago(9000) } }), 'ok', 'the newest one came from the check-in page');
    assert.equal(state({ ...lost, tagsToday: { count: 3, lastAt: ago(4000), otherAt: ago(4000) }, testTagAt: CLUB - 1000 }), 'gone', 'a test tag proves nothing either');
  });
  it('a good answer between two lost ones starts the silence over', () => {
    let now = CLUB; let device = { state: 'offline', at: ago(0) }; let sync = null;
    const f = createWindowFacts({ device: () => device, health: () => (sync ? { at: now, body: { sync } } : null) }, { now: () => now });
    f.read();
    // Both happened between two reads: the print server got through, then the next hello was lost.
    now += 6000; sync = { state: 'ok', checkedAt: new Date(now - 4000).toISOString() }; device = { state: 'offline', at: new Date(now - 1000).toISOString() };
    assert.deepEqual([f.read().internet.since, f.read().internet.lastTry], [now - 1000, now - 1000]);
  });
  it('a clock set back does not turn one lost ask into two', () => {
    let now = CLUB; let device = { state: 'offline', at: ago(0) };
    const f = createWindowFacts({ device: () => device }, { now: () => now });
    f.read();
    now -= 60 * MIN; device = { state: 'offline', at: new Date(now).toISOString() };
    const { since, lastTry } = f.read().internet;
    assert.deepEqual([since, lastTry], [now, now]);
  });
  it('a /health answer older than three minutes says nothing', () => {
    const health = (ms) => facts({ health: { at: CLUB - ms, body: { warnings: [], rehearsal: false, csv: { count: 84 } } } });
    assert.deepEqual([health(3 * MIN).labels.practice, health(3 * MIN).children.count], ['no', 84]);
    assert.deepEqual([health(3 * MIN + 1).labels.practice, health(3 * MIN + 1).children.count], [NOT_KNOWN, NOT_KNOWN]);
  });
  it('the label puller settles it both ways once it says when it was answered', () => {
    const jobs = (o) => ({ cloud: { station: true, jobs: { ...PULLER, ...o } } });
    assert.equal(state({ device: { state: 'offline', at: ago(MIN) }, ...jobs({ answeredAt: CLUB - 3000, silentSince: 0 }) }), 'ok');
    const f = facts({ ...quiet, ...jobs({ answeredAt: CLUB - 90 * 1000, silentSince: CLUB - 85 * 1000 }) });
    assert.deepEqual(f.internet, { state: 'gone', since: CLUB - 85 * 1000, lastTry: CLUB - 3000 });
  });
});

describe('are the tags sent here printing', () => {
  const jobs = (o) => ({ cloud: { station: true, jobs: { ...PULLER, ...o } } });
  const word = (o) => facts(jobs(o)).labels.failing;
  const NO_ROW = 'No matching print history entry found'; // print-server/server/reprint.js, the 404

  /** An open window, read again and again. `step` lets the time go by, changes what the getters say, then gives the word. */
  function open(first = {}) {
    const w = { now: CLUB, jobs: { ...PULLER, ...first }, tagTimes: { sentAt: 0, failedAt: 0, unsure: 0 }, tagsToday: { count: 12, lastAt: new Date(CLUB - 2 * MIN).toISOString(), otherAt: null }, last: null, testTagAt: null, printed: 7, sent: 7, healthAt: CLUB };
    const f = createWindowFacts({
      cloud: () => ({ station: true, jobs: w.jobs }), tagsToday: () => w.tagsToday, repair: () => ({ running: false, last: w.last }), testTagAt: () => w.testTagAt,
      tagTimes: () => w.tagTimes,
      // main.js asks /health once a minute.
      health: () => { if (w.now - w.healthAt >= MIN) { w.healthAt = w.now; w.sent = w.printed; } return { at: w.healthAt, body: { printTiming: { labels: 200, helper: { printed: w.sent, errors: 1 } } } }; },
    }, { now: () => w.now });
    w.step = (o = {}, ms = 2000) => {
      for (const end = w.now + ms - 2000, gap = Math.max(2000, ms / 100); w.now < end;) { w.now += gap; f.read(); }
      w.now += 2000;
      w.jobs = { ...w.jobs, ...o };
      return f.read().labels.failing;
    };
    w.iso = () => new Date(w.now).toISOString();
    return w;
  }

  it('nothing failed: no. The puller has its own word for a wrong date and for a key: that one', () => {
    assert.equal(word({}), 'no');
    assert.equal(word({ failed: 0, printed: 0 }), 'no');
    assert.equal(word({ failed: 14, printed: 0, lastError: 'stale-night' }), 'date');
    assert.equal(word({ failed: 14, printed: 0, lastError: 'cannot-open' }), 'key');
  });
  it('a key or a date that was refused some time ago, with tags taken as well since: not known, now and half an hour later', () => {
    for (const lastError of ['cannot-open', 'stale-night']) {
      assert.equal(word({ failed: 1, printed: 12, lastError }), NOT_KNOWN);
      const w = open({ failed: 1, printed: 12, lastError });
      assert.equal(w.step(), NOT_KNOWN);
      assert.equal(w.step({}, 30 * MIN), NOT_KNOWN);
      // The window was closed for an hour, in which one was refused and ten were taken.
      const closed = open();
      assert.equal(closed.step(), 'no');
      closed.now += 60 * MIN;
      assert.equal(closed.step({ failed: 1, printed: 22, lastError }), NOT_KNOWN);
      // While it is open, one that is refused is said at once.
      const seen = open();
      seen.step();
      assert.equal(seen.step({ failed: 1, lastError }), lastError === 'stale-night' ? 'date' : 'key');
    }
  });
  it('from its counts alone a failure is a doubt: not known, never yes and never no', () => {
    assert.equal(word({ failed: 14, printed: 0, lastError: 'PowerShell exited 1' }), NOT_KNOWN);
    assert.equal(word({ failed: 1, printed: 30, lastError: 'HTTP 500' }), NOT_KNOWN);
    // handle() keeps an error (a full disk, say) without counting it as failed.
    assert.equal(word({ failed: 0, printed: 0, lastError: 'Error at job-puller.js:140' }), NOT_KNOWN);
    assert.equal(word({ failed: undefined }), NOT_KNOWN);
    assert.equal(facts({ cloud: { station: false } }).labels.failing, NOT_KNOWN);
  });
  it('a reprint of a tag this computer never printed is no word about the printer, five times over', () => {
    const w = open();
    assert.equal(w.step(), 'no');
    assert.equal(w.step({ failed: 5, lastError: NO_ROW }), NOT_KNOWN, 'until the puller tells the two apart');
    // And when it does: a 404 is that job's own trouble.
    const told = open({ failedAt: 0 });
    assert.equal(told.step({ failed: 5, lastError: NO_ROW }), 'no');
    assert.ok(read('../print-server/server/reprint.js').includes(`res.status(404).json({ error: '${NO_ROW}' })`));
  });
  it('a check-in on the youth page counts as printed and sends no paper: it ends nothing', () => {
    const w = open();
    w.step();
    assert.equal(w.step({ failed: 1, lastError: 'PowerShell exited 1' }), NOT_KNOWN);
    w.tagsToday = { count: 13, lastAt: w.iso(), otherAt: null };
    assert.equal(w.step({ printed: 13 }), NOT_KNOWN);
    assert.equal(w.step({}, 60 * MIN), NOT_KNOWN, 'an hour later too');
    const told = open({ failedAt: 0 });
    told.step();
    assert.equal(told.step({ failed: 1, failedAt: CLUB + 4000, lastError: 'PowerShell exited 1' }), 'yes');
    assert.equal(told.step({ printed: 13 }), 'yes');
    assert.equal(told.step({ printed: 14, failedAt: 0 }), 'no', 'a tag with paper');
  });
  for (const [how, first] of [['the puller says when it failed', { failedAt: 0 }], ['only its counts', {}]]) {
    const during = first.failedAt === 0 ? 'yes' : NOT_KNOWN;
    /** The window is open, and a tag fails. */
    const failed = () => {
      const w = open(first);
      w.step();
      assert.equal(w.step({ failed: 1, lastError: 'PowerShell exited 1', ...(first.failedAt === 0 ? { failedAt: w.now + 1000 } : {}) }), during);
      return w;
    };
    it(`a tag printed another way on this computer ends it (${how})`, () => {
      const w = failed();
      w.tagsToday = { count: 13, lastAt: w.iso(), otherAt: new Date(w.now - 5 * MIN).toISOString() };
      assert.equal(w.step(), during, 'one from before the failure does not');
      w.tagsToday = { count: 13, lastAt: w.iso(), otherAt: new Date(w.now + 60 * MIN).toISOString() };
      assert.equal(w.step(), during, 'nor one from later than now: the clock was set back');
      w.tagsToday = { count: 14, lastAt: w.iso(), otherAt: new Date(w.now + 1000).toISOString() };
      assert.equal(w.step(), 'no', 'the check-in extension');
      w.tagsToday = { count: 0, lastAt: null, otherAt: null };
      assert.equal(w.step({}, 24 * 60 * MIN), 'no', 'and it stays ended the next day');
    });
    it(`so does a test tag, which only the print server counts (${how})`, () => {
      const w = failed();
      w.printed += 1;                        // between two /health answers with the failure: before it or after it?
      assert.equal(w.step({}, 90 * 1000), during);
      w.printed += 1;
      assert.equal(w.step({}, 65 * 1000), 'no');
    });
    it(`a test tag from the window that came out well ends it at once, one from before it does not (${how})`, () => {
      const w = failed();
      w.testTagAt = w.now - 5 * MIN;
      assert.equal(w.step(), during);
      w.testTagAt = w.now + 1000;
      assert.equal(w.step(), 'no');
    });
    it(`a repair that brought the printer back ends it, one that changed nothing does not (${how})`, () => {
      const w = failed();
      const repaired = (outcome, trigger = 'automatic', ms = 0) => { w.last = { at: new Date(w.now + ms).toISOString(), outcome, trigger }; return w.step(); };
      assert.equal(repaired('fixed', 'manual', -5 * MIN), during, 'before the failure');
      assert.equal(repaired('still-offline'), during);
      assert.equal(repaired('was-fine'), during, 'by itself, and Windows had seen nothing wrong');
      assert.equal(repaired('ready-labels-fail'), during, 'Windows calls it ready, and the tag failed all the same');
      assert.equal(repaired('was-fine', 'manual'), first.failedAt === 0 ? 'unsure' : NOT_KNOWN, 'somebody pressed Fix it: only the next tag can tell');
      assert.equal(repaired('fixed'), 'no');
      assert.equal(w.step({ failed: 2, ...(first.failedAt === 0 ? { failedAt: w.now + 1000 } : {}) }), during, 'the next tag failed all the same');
    });
  }
  it('two hours later a failure says nothing about now', () => {
    const w = open({ failed: 1, failedAt: CLUB - MIN, lastError: 'HTTP 500' });
    assert.equal(w.step(), 'yes');
    assert.equal(w.step({}, FAILED_MAX_MS), 'unsure', 'only the next tag can tell');
    assert.equal(w.step({}, 24 * 60 * MIN), 'unsure', 'the next day too');
    w.testTagAt = w.now + 1000;
    assert.equal(w.step(), 'no', 'and a test tag is one');
    assert.equal(word({ failed: 1, failedAt: CLUB + 5 * MIN, lastError: 'HTTP 500' }), 'unsure', 'a clock set back');
    assert.match(read('../../worker/src/printq.js'), /JOB_TTL_MS = 2 \* 60 \* 60 \* 1000;/);
    assert.equal(FAILED_MAX_MS, 2 * 60 * MIN);
  });
  it('a key that opens nothing: until a later job was opened, whatever else came out of the printer', () => {
    const w = open();
    w.step();
    assert.equal(w.step({ failed: 1, lastError: 'cannot-open' }), 'key');
    w.tagsToday = { ...w.tagsToday, otherAt: new Date(w.now + 1000).toISOString() };
    assert.equal(w.step(), 'key', 'the check-in extension needs no key');
    assert.equal(w.step({ printed: 13 }), 'no', 'one was opened, and the printer is known to work');
    const again = open({ printed: 0 });
    again.step();
    again.step({ failed: 1, lastError: 'cannot-open' });
    assert.equal(again.step({ failed: 0, lastError: null }), NOT_KNOWN, 'the part that prints started again, with a new key perhaps');
    assert.equal(word({ failed: 3, printed: 0, failedAt: CLUB - MIN, lastError: 'no-station-key' }), 'key');
    assert.equal(word({ failed: 3, printed: 0, failedAt: CLUB - 5 * 60 * MIN, lastError: 'no-station-key' }), 'key', 'five hours mend no key');
  });
  describe('refused for its night', () => {
    const DAY = 24 * 60 * MIN;
    const refusal = (w, told) => ({ failed: 1, lastError: 'stale-night', ...(told ? { failedAt: 0, staleNightAt: w.now + 1000 } : {}) });
    for (const told of [true, false]) {
      const how = told ? 'the puller says when' : 'only its counts';
      it(`it is the date while the date stays what it was, all evening, and not one moment longer (${how})`, () => {
        for (const [change, more] of [['a clock a week behind is put right', 7 * DAY], ['a clock a day ahead is put right', -DAY], ['another day comes', DAY]]) {
          const w = open(told ? { failedAt: 0, staleNightAt: 0 } : {});
          assert.equal(w.step(), 'no');
          assert.equal(w.step(refusal(w, told)), 'date');
          assert.equal(w.step({}, 60 * MIN), 'date', 'nobody touched the clock');
          w.now += more;
          const doubt = told ? 'unsure' : NOT_KNOWN;
          assert.equal(w.step(), doubt, change);
          assert.equal(w.step({}, 20 * MIN), doubt, `${change}, 20 minutes later`);
          assert.equal(w.step({}, 5 * DAY), doubt, `${change}, five days later`);
          w.testTagAt = w.now + 1000;
          assert.equal(w.step(), 'no', `${change}, and a test tag came out`);
        }
      });
      it(`refused again with the new date: the date again (${how})`, () => {
        const w = open(told ? { failedAt: 0, staleNightAt: 0 } : {});
        w.step();
        w.step(refusal(w, told));
        w.now += DAY;
        assert.equal(w.step(), told ? 'unsure' : NOT_KNOWN);
        w.testTagAt = w.now + 1000;
        assert.equal(w.step(), 'no');
        assert.equal(w.step({ ...refusal(w, told), failed: 2 }), 'date');
      });
    }
    it('with the same date a reprint and a test tag end nothing. A tag of the right night does', () => {
      const w = open({ failedAt: 0, staleNightAt: 0 });
      w.step();
      w.step(refusal(w, true));
      w.tagsToday = { ...w.tagsToday, otherAt: new Date(w.now + 1000).toISOString() };
      assert.equal(w.step({ printed: 13 }), 'date');
      w.testTagAt = w.now + 1000;
      assert.equal(w.step(), 'date');
      w.now += DAY;
      assert.equal(w.step({ printed: 14 }), 'unsure', 'another date, and neither came out since');
      assert.equal(w.step({ printed: 15, staleNightAt: 0 }), 'no');
      assert.match(read('../print-server/job-puller.js'), /if \(CHECKIN_ROUTES\.has\(rec\.route\)\) staleNightAt = 0;/);
    });
    it('once this computer had another date the old refusal is over, also when the date goes back', () => {
      const w = open({ failedAt: 0, staleNightAt: 0 });
      w.step();
      assert.equal(w.step(refusal(w, true)), 'date');
      w.now += DAY;
      assert.equal(w.step(), 'unsure');
      w.now -= DAY;
      assert.equal(w.step(), 'unsure');
    });
    it('a refusal from later today is a clock that was set back: only the next tag can tell', () => {
      assert.equal(word({ failed: 1, failedAt: 0, staleNightAt: CLUB + 30 * MIN, lastError: 'stale-night' }), 'unsure');
      assert.equal(word({ failed: 1, failedAt: 0, staleNightAt: CLUB - 30 * MIN, lastError: 'stale-night' }), 'date');
    });
    it('a printer that fails as well is still said once the date is right', () => {
      const w = open({ failedAt: 0, staleNightAt: 0 });
      w.step();
      w.step(refusal(w, true));
      w.now += DAY;
      assert.equal(w.step({ failed: 2, failedAt: w.now + 1000, lastError: 'PowerShell exited 1' }), 'yes');
    });
  });
  describe('a label that nobody took from the service (tagTimes): the check-in extension, a test tag, the settings page', () => {
    const own = (w, o) => { w.tagTimes = { ...w.tagTimes, ...o }; return w.step(); };
    const told = () => { const w = open({ failedAt: 0, staleNightAt: 0 }); assert.equal(w.step(), 'no'); return w; };
    it('one that failed is said at once, though the label puller knows of no trouble', () => {
      const w = told();
      assert.equal(own(w, { failedAt: w.now + 1000 }), 'yes');
      assert.equal(w.step({}, 60 * MIN), 'yes', 'an hour later too');
      assert.equal(own(w, { sentAt: w.now + 1000, failedAt: 0 }), 'no', 'the next one came out');
      assert.equal(own(w, { failedAt: w.now + 1000 }), 'yes', 'and the one after that did not');
      assert.equal(w.step({}, FAILED_MAX_MS), 'unsure', 'two hours later only the next tag can tell');
    });
    it('one that went out on the backup printer did not fail', () => {
      const w = told();
      assert.equal(own(w, { sentAt: w.now + 1000 }), 'no');
      w.last = { at: w.iso(), outcome: 'ready-labels-fail', trigger: 'automatic' };
      assert.equal(w.step(), 'no', 'the app tried to mend the label printer after it: tags come out all the same');
    });
    it('one that came out ends what the label puller knows of, and a failure of its own is not one about a key', () => {
      const w = told();
      w.step({ failed: 1, failedAt: w.now + 1000, lastError: 'PowerShell exited 1' });
      assert.equal(own(w, { sentAt: w.now + 1000 }), 'no');
      const key = open({ failed: 1, failedAt: CLUB - 60 * MIN, lastError: 'cannot-open' });
      assert.equal(key.step(), 'key');
      assert.equal(own(key, { failedAt: key.now + 1000 }), 'key');
      assert.equal(own(key, { sentAt: key.now + 1000, failedAt: 0 }), 'key', 'the extension needs no key');
      assert.equal(own(key, { failedAt: key.now + 1000 }), 'key');
      assert.equal(key.step({ failedAt: 0, printed: 13 }), 'yes', 'a job was opened, and the last tag of all did not print');
    });
    it('said also while the service has not let this computer in yet', () => {
      const f = (tagTimes) => facts({ cloud: { station: false }, tagTimes }).labels;
      assert.equal(f({ sentAt: 0, failedAt: CLUB - MIN, unsure: 0 }).failing, 'yes');
      assert.equal(f({ sentAt: CLUB - MIN, failedAt: 0, unsure: 0 }).failing, NOT_KNOWN);
      assert.equal(f({ sentAt: 0, failedAt: 0, unsure: 2 }).check, 2);
      assert.equal(f({ sentAt: 0, failedAt: 0, unsure: 0 }).check, NOT_KNOWN);
      assert.equal(facts({ tagTimes: undefined }).labels.failing, NOT_KNOWN, 'nobody to ask: never "no"');
    });
    it('one that may be on the paper is counted beside the ones the label puller keeps', () => {
      const f = (jobsToCheck, unsure) => facts({ ...jobs({ checkThePrinter: jobsToCheck }), tagTimes: { sentAt: 0, failedAt: 0, unsure } }).labels.check;
      assert.deepEqual([f([], 0), f([], 1), f(['j1'], 0), f(['j1'], 2)], [0, 1, 1, 3]);
    });
    it('a repair that found the printer ready while tags fail: "no" only once a tag came out', () => {
      const w = told();
      w.last = { at: w.iso(), outcome: 'ready-labels-fail', trigger: 'manual' };
      assert.equal(w.step(), 'unsure', 'nobody knows of a tag that failed, and still');
      w.testTagAt = w.now + 1000;
      assert.equal(w.step(), 'no');
    });
    it('a clock that was set back: a test tag made after that ends it, one from a time to come does not', () => {
      const w = told();
      assert.equal(own(w, { failedAt: w.now + 1000 }), 'yes');
      w.testTagAt = w.now - 1000;                // before the failure
      w.now -= 60 * MIN;
      assert.equal(w.step(), 'unsure');
      assert.equal(w.step({}, 61 * MIN), 'yes', 'the clock has caught up, and that test tag is still from before');
      w.now -= 60 * MIN;
      w.step();
      w.testTagAt = w.now + 1000;
      assert.equal(w.step(), 'no');
    });
  });
  it('a service with no answer to the ask for tags is not a working one, whatever else it answers', () => {
    const f = facts(jobs({ routeMissing: true }));
    assert.equal(f.internet.state, 'service');
    assert.equal(facts(jobs({ routeMissing: true, signedOut: true })).internet.state, 'ok', 'signed out: it has not asked since');
  });
  it('nor is one that answers the ask for tags with a fault (503), while everything else it answers is fine', () => {
    const f = (o) => facts({ ...jobs({ answeredAt: CLUB - 4 * MIN, silentSince: 0, refusedSince: CLUB - 3 * MIN, notLetIn: false, ...o }), device: { state: 'ok', at: new Date(CLUB - 1000).toISOString() } });
    assert.deepEqual(f().internet, { state: 'service', since: CLUB - 3 * MIN, lastTry: CLUB - 3000 });
    assert.equal(f().station.state, 'taking');
    assert.equal(f({ refusedSince: 0, answeredAt: CLUB - 3000 }).internet.state, 'ok', 'over');
    assert.deepEqual([f({ refusedSince: CLUB - 3000 }).internet.since, f({ refusedSince: CLUB - 3000 }).internet.lastTry], [CLUB - 3000, CLUB - 3000], 'one refused ask is one');
    assert.equal(f({ signedOut: true }).internet.state, 'ok', 'signed out: it has not asked since');
    // It answered a moment ago, and this one ask got nothing: that is not "No internet", unless another place that asks says so.
    assert.equal(f({ silentSince: CLUB - 3000 }).internet.state, 'service');
    assert.equal(facts({ ...jobs({ refusedSince: CLUB - 3 * MIN, silentSince: CLUB - 3000 }), device: { state: 'offline', at: new Date(CLUB - 1000).toISOString() } }).internet.state, 'gone');
    // The clock was put back an hour: the refusal seems to come from later today, and it is not over.
    assert.equal(f({ refusedSince: CLUB + 60 * MIN }).internet.state, 'service');
  });
  it('nor is one that leaves the ask for tags without any answer, while the line to a TV is open or the settings page answers', () => {
    const silent = jobs({ answeredAt: CLUB - 4 * MIN, silentSince: CLUB - 3 * MIN, refusedSince: 0, notLetIn: false });
    const others = { bell: null, health: null, tagsToday: null, device: { state: 'off' } };
    const service = { state: 'service', since: CLUB - 3 * MIN, lastTry: CLUB - 3000 };
    assert.deepEqual(facts({ ...silent, ...others, bell: { open: true } }).internet, service);
    assert.deepEqual(facts({ ...silent, ...others, device: { state: 'ok', at: new Date(CLUB - MIN).toISOString() } }).internet, service);
    // Nobody was answered since: that is no internet. The same when the settings page's own ask was lost, whatever a line that is not closed yet says.
    assert.deepEqual(facts({ ...silent, ...others }).internet, { ...service, state: 'gone' });
    assert.deepEqual(facts({ ...silent, ...others, device: { state: 'ok', at: new Date(CLUB - 5 * MIN).toISOString() } }).internet, { ...service, state: 'gone' });
    assert.equal(facts({ ...silent, ...others, bell: { open: true }, device: { state: 'offline', at: new Date(CLUB - MIN).toISOString() } }).internet.state, 'gone');
  });
  it('an outage that was over before the refusal is not part of it', () => {
    const lost = { state: 'offline', at: new Date(CLUB - 5 * MIN).toISOString() };
    const f = facts({ ...jobs({ answeredAt: CLUB - 8000, refusedSince: CLUB - 3000 }), device: lost, bell: null, health: null });
    assert.deepEqual(f.internet, { state: 'service', since: CLUB - 3000, lastTry: CLUB - 3000 });
  });
  it('403: the service is there, and has not let this computer in', () => {
    const f = (o) => facts(jobs({ answeredAt: CLUB - 4 * MIN, silentSince: 0, refusedSince: CLUB - 3 * MIN, notLetIn: true, ...o }));
    assert.deepEqual([f().station, f().internet.state], [{ state: 'waiting', since: CLUB - 3 * MIN }, 'ok']);
    assert.equal(f({ signedOut: true }).station.state, 'taking', 'signed out says it already');
    assert.equal(f({ silentSince: CLUB - 3000 }).station.state, 'waiting', 'no answer does not let it in');
    assert.equal(f({ refusedSince: 0, notLetIn: false }).station.state, 'taking');
  });
});

describe('the last try to bring the printer back', () => {
  const lastFix = (outcome) => facts({ repair: { running: false, last: outcome ? { at: new Date(CLUB - MIN).toISOString(), outcome, trigger: 'automatic' } : null } }).printer.lastFix;
  it('worked, failed, or no help: the printer was connected all along and tags failed all the same', () => {
    assert.deepEqual(['fixed', 'was-fine', 'ready-labels-fail', 'still-offline', 'not-found', 'needs-setup', 'error', null].map(lastFix),
      ['worked', 'worked', 'no help', 'failed', 'failed', 'failed', 'failed', NOT_KNOWN]);
  });
  it('every outcome printer-repair.js has is one of these', () => {
    const words = /const OUTCOME_WORDS = \{([\s\S]*?)\n\};/.exec(read('../print-server/printer-repair.js'))[1];
    const outcomes = [...words.matchAll(/^ {2}'?([\w-]+)'?: /gm)].map((m) => m[1]);
    assert.deepEqual(outcomes, ['fixed', 'was-fine', 'ready-labels-fail', 'still-offline', 'no-radio', 'denied', 'not-found', 'not-bluetooth', 'no-printer', 'not-windows', 'needs-setup', 'error'], 'a new outcome: say what it means in window-facts.js lastFix, and in failing()');
  });
});

describe('the two sign-ins are two facts', () => {
  it('the tags\' own sign-in decides about tags', () => {
    assert.equal(facts({ tagSignIn: false }).signIn.tags, 'out');
    assert.equal(facts({ cloud: { station: true, jobs: { ...PULLER, signedOut: true } } }).signIn.tags, 'out');
    assert.equal(facts({ station: { state: 'signed-out' }, cloud: { station: false } }).signIn.tags, 'out');
    // The app's own sign-in is over, the tags still come.
    const f = facts({ station: { state: 'signed-out' }, device: { state: 'signed-out', at: new Date(CLUB).toISOString() } });
    assert.deepEqual(f.signIn, { tags: 'in', app: 'out' });
    assert.equal(facts({ tagSignIn: undefined, cloud: null, station: null }).signIn.tags, NOT_KNOWN);
  });
  it('signed out, signed in again: not "signed out" while the label puller has not tried it yet', () => {
    let now = CLUB; let tagSignIn = false; let jobs = { ...PULLER, signedOut: true, lastLeaseAt: CLUB - 20 * MIN };
    const f = createWindowFacts({ tagSignIn: () => tagSignIn, cloud: () => ({ station: true, jobs }) }, { now: () => now });
    const next = (ms = 2000) => { now += ms; return f.read().signIn.tags; };
    assert.equal(next(), 'out');
    tagSignIn = true;                                         // the right passphrase
    assert.equal(next(), NOT_KNOWN);
    assert.equal(next(50 * 1000), NOT_KNOWN, 'it waits out its minute');
    jobs = { ...jobs, signedOut: false, lastLeaseAt: now + 2000 };
    assert.equal(next(), 'in');
    jobs = { ...jobs, signedOut: true, lastLeaseAt: now + 2000 }; // and this time the service said no
    assert.equal(next(), 'out');
  });
  it('the same when the window was opened after the sign-in, or the old one was never dropped', () => {
    const jobs = (ms) => ({ cloud: { station: true, jobs: { ...PULLER, signedOut: true, lastLeaseAt: CLUB - ms } } });
    const signedIn = (ms) => ({ appSignIn: { signedIn: true, at: new Date(CLUB - ms).toISOString() } });
    assert.equal(facts({ ...jobs(40 * 1000), ...signedIn(10 * 1000) }).signIn.tags, NOT_KNOWN);
    assert.equal(facts({ ...jobs(5 * 1000), ...signedIn(10 * 1000) }).signIn.tags, 'out', 'it was tried since, and refused');
    assert.equal(facts({ ...jobs(40 * 1000), ...signedIn(9 * 24 * 60 * MIN) }).signIn.tags, 'out', 'an old sign-in is no news');
    // A station that was never let in: it tries again every half minute.
    const station = { station: { state: 'signed-out' }, cloud: { station: false } };
    assert.equal(facts({ ...station, ...signedIn(10 * 1000) }).signIn.tags, NOT_KNOWN);
    assert.equal(facts({ ...station, ...signedIn(2 * MIN) }).signIn.tags, 'out');
  });
  it('a print computer with no sign-in of the app\'s own uses the tags\' one, as main.js does', () => {
    assert.equal(facts({ appSignIn: { signedIn: false } }).signIn.app, 'in');
    assert.equal(facts({ appSignIn: { signedIn: false }, roles: { print: false, display: true, setupDone: true }, tagSignIn: undefined }).signIn.app, 'out');
    assert.match(read('main.js'), /if \(own\) return \{ url: own\.url, session: own\.session \};\n {2}if \(roles\.print && syncClient\)/);
  });
});

describe('the clock and the club night', () => {
  const phase = (hhmm, o = {}, day = 6) => facts(o, at(hhmm, day)).night.phase;
  it('the parts of the evening come from the schedule and the printing hours', () => {
    assert.deepEqual(['15:00', '17:29', '17:30', '17:59', '18:00', '19:34', '19:35', '19:59', '20:00', '22:00'].map((t) => phase(t)),
      ['before', 'before', 'check-in', 'check-in', 'club', 'club', 'pickup', 'pickup', 'after', 'after']);
    assert.equal(phase('18:30', {}, 7), 'another day');
    assert.deepEqual(PHASES, ['before', 'check-in', 'club', 'pickup', 'after']);
  });
  it('a mark nobody has makes the part beside it not known, and only that', () => {
    assert.deepEqual(['15:00', '17:45', '18:30', '19:45', '21:00'].map((t) => phase(t, { clubNights: undefined })), [NOT_KNOWN, NOT_KNOWN, 'club', NOT_KNOWN, NOT_KNOWN]);
    const noClosing = { ...SCHEDULE, windows: SCHEDULE.windows.filter((w) => w.deck !== 'closing') };
    assert.deepEqual(['17:45', '18:30', '19:45', '21:00'].map((t) => phase(t, { schedule: noClosing })), ['check-in', NOT_KNOWN, NOT_KNOWN, 'after']);
  });
  it('without the schedule a Wednesday is not called a club night, but a Thursday is not one', () => {
    assert.equal(phase('18:30', { schedule: null }), NOT_KNOWN);
    assert.equal(phase('18:30', { schedule: null }, 7), 'another day');
    assert.equal(facts({ schedule: null, clubNights: null }).night.today, NOT_KNOWN);
  });
  it('a Wednesday off in the calendar is another day, and the next night is the one after it', () => {
    const feed = { generatedAt: '2027-01-05T09:00:00Z', events: [{ date: '2027-01-06', kind: 'club', isCancelled: true }, { date: '2027-01-13', kind: 'club' }] };
    const f = facts({ feed });
    assert.equal(f.night.phase, 'another day');
    assert.equal(f.night.next, '2027-01-13');
  });
  it('a special meeting does not borrow the usual times', () => {
    const special = { ...SCHEDULE, specialDates: { '2027-01-06': { windows: [{ kind: 'slideshow', deck: 'opening', start: '16:00', end: '16:05' }] } } };
    assert.equal(facts({ schedule: special }).night.today, 'yes');
    assert.equal(phase('18:30', { schedule: special }), NOT_KNOWN);
  });
});

describe('nothing private comes through', () => {
  it('names, sessions, keys and error texts a getter hands over are left behind', () => {
    const SECRET = 'Zebulon Testchild';
    const poison = { firstName: SECRET, session: SECRET, error: SECRET, message: SECRET, detail: SECRET, url: SECRET, label: SECRET };
    const f = facts({
      serverState: { status: 'failed', ...poison }, station: { state: 'waiting', ...poison }, device: { state: 'error', at: 'x', ...poison },
      tagSignIn: SECRET, appSignIn: { signedIn: true, ...poison }, tagsToday: { count: 3, lastAt: SECRET, entries: [poison], ...poison },
      cloud: { station: true, stationId: SECRET, jobs: { lastError: SECRET, checkThePrinter: [SECRET] }, ...poison },
      printerLook: { checkedAt: CLUB, printerStatus: 8, warnings: [{ type: SECRET, message: SECRET }], spooler: { count: 1, errorStatuses: [SECRET] } },
      repair: { running: false, last: { outcome: SECRET, message: SECRET, steps: [SECRET], at: SECRET } },
      health: { at: CLUB, body: { warnings: [poison], printer: SECRET, sync: poison, csv: poison, rehearsal: SECRET } },
      displayFacts: { up: SECRET, reason: SECRET, tv: SECRET, page: SECRET }, update: { error: SECRET, available: SECRET }, busy: SECRET, bell: poison,
    });
    assert.ok(!JSON.stringify(f).includes('Zebulon'), JSON.stringify(f));
    assert.equal(f.labels.check, 1, 'only how many');
  });
  it('a chosen name is one short line', () => {
    const f = facts({ roles: { print: true, display: false, setupDone: true, name: `  Desk\n\u0007${'x'.repeat(200)}` } });
    assert.ok(f.computer.name.length <= 60);
    // eslint-disable-next-line no-control-regex
    assert.doesNotMatch(f.computer.name, /[\u0000-\u001f]/);
  });
});

describe('the update', () => {
  it('is one word', () => {
    const state = (u, installing = false) => facts({ update: u, installing }).update.state;
    assert.equal(state({ upToDate: true }), 'up to date');
    assert.equal(state({ available: '13.0.1' }), 'downloading');
    assert.equal(state({ downloaded: '13.0.1', available: '13.0.1' }), 'ready');
    assert.equal(state({ downloaded: '13.0.1' }, true), 'installing');
    assert.equal(state({ error: 'x' }), 'error');
    assert.equal(state({}), NOT_KNOWN);
  });
  it('how long it has been ready is told, or seen as it happens, and never counted from when the window opened', () => {
    const ready = { downloaded: '13.0.1' };
    assert.equal(facts({ update: ready }).update.since, NOT_KNOWN);
    assert.equal(facts({ update: ready, updateReadyAt: CLUB - 3 * 60 * MIN }).update.since, CLUB - 3 * 60 * MIN);
    let now = CLUB; let update = { available: '13.0.1' };
    const f = createWindowFacts({ update: () => update }, { now: () => now });
    f.read();
    now += 2000; update = ready;
    assert.equal(f.read().update.since, now);
    now += 2000;
    assert.equal(f.read().update.since, now - 2000);
    now += 60 * MIN;   // the window was closed for an hour
    assert.equal(f.read().update.since, NOT_KNOWN);
  });
});

describe('the facts name places that exist', () => {
  // The comments beside the facts say who knows each one today. If one of these is renamed, the
  // wiring in main.js would quietly go 'not known': fail here instead.
  const main = read('main.js');
  const display = read('src/display/display.js');
  const server = read('../print-server/server.js');
  it('in main.js', () => {
    for (const name of ['let roles =', 'let serverState =', 'let startFailureKind =', 'let healthMisses =', 'const startRetry =', 'let stationState =',
      'let printerRepairRunning =', 'let installInFlight =', 'const updateState =', 'function serverBusy(', 'function probeServer(', 'function deviceSession(', 'let currentConfig =']) {
      assert.ok(main.includes(name), name);
    }
  });
  it('in display.js', () => {
    for (const name of ['let placedAs', 'function info()', 'let sources =', 'function evaluate(', 'function showOffline(', 'let warning =', 'state.overrides']) assert.ok(display.includes(name), name);
    assert.match(display, /return \{ running, settings: state\.settings, monitor: state\.display/);
    // Handed out for the facts (test/display-facts.test.cjs says what is in them).
    assert.match(display.slice(display.lastIndexOf('return {')), /isRunning: \(\) => running, facts, calendar,/);
  });
  it('in the print server, handed out in server.js', () => {
    for (const name of ['cloudStatus:', 'syncSignIn:', 'printerRepairStatus:', 'isBusy:', 'tonightCheckins:', 'afterWake:',
      'printerLook: () => $spooler.cachedPrinterCheck', 'clubNights: () => $config.churchConfig.clubNights']) assert.ok(server.includes(name), name);
    assert.ok(read('../print-server/server/spooler.js').includes('let cachedPrinterCheck ='));
    const updates = read('../print-server/server/updates.js');
    const puller = read('../print-server/job-puller.js');
    assert.match(puller, /printed: stats\.printed, failed: stats\.failed/);
    assert.match(puller, /signedOut: stats\.signedOut, routeMissing: stats\.routeMissing, lastError: stats\.lastError/);
    assert.match(puller, /answeredAt, silentSince, refusedSince, notLetIn: stats\.notLetIn, failedAt, staleNightAt,\n {4}\};/); // test/puller-times.test.cjs
    // What a failure is ended by: a row of another kind, and a repair that says who asked and what came of it.
    assert.ok(read('../print-server/server/history.js').includes('entry.cloudCheckin ? { cloudCheckin: true } : {}'));
    const repair = read('../print-server/printer-repair.js');
    for (const name of ["const done = () => finish(wasReady ? (failing ? 'ready-labels-fail' : 'was-fine') : 'fixed');", "trigger = 'manual'", "repair('automatic'", 'last = { at: new Date(now()).toISOString(), trigger, outcome']) assert.ok(repair.includes(name), name);
    for (const code of ["'stale-night'", "'cannot-open'", "'no-station-key'"]) assert.ok(puller.includes(code), code);
    for (const name of ['rehearsal:', 'printTiming: {', 'helper: helperCounts()', 'printed: s.printed', 'csv: {', 'warnings,', "type: 'syncRelay'", 'checkedAt:']) assert.ok(updates.includes(name), name);
  });
});
