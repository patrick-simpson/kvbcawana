'use strict';
// How main.js opens the one window and answers it (13.0.0). main.js cannot run without Electron and must never
// start a print server here, so its own pieces are run one at a time, cut out of the file, with stand-ins for
// everything around them.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createWindowFacts, tagsTodayFrom, GETTERS, NOT_KNOWN } = require('../src/window-facts');
const { createQuitQuestion } = require('../src/quit-question');
const { answer } = require('../src/answer');
const { pageFor } = require('../src/window-do');
const { trayLook, nobodyDue, CAN_WAIT } = require('../src/tray-look');
const { decide, hush, emptyMemory } = require('../src/corner-card');
const stationFace = require('../src/station');
const { facts: made } = require('./window-states.cjs');

const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
/** The text of main.js from `a` up to (not with) `b`. */
function piece(a, b) {
  const i = main.indexOf(a);
  const j = main.indexOf(b, i + a.length);
  assert.ok(i >= 0 && j > i, `${a} ... ${b}`);
  assert.equal(main.indexOf(a, i + 1), -1, `twice: ${a}`);
  return main.slice(i, j);
}
/** One function of main.js by its first line, up to the line that closes it. */
const fn = (head) => `${piece(head, '\n}\n')}\n}\n`;
function run(code, ctx, out) {
  vm.createContext(ctx);
  vm.runInContext(`${code}\nthis.__out = ${out};`, ctx);
  return ctx.__out;
}
const quiet = { log() {}, warn() {}, error() {} };

describe('what the window is made from', () => {
  const object = piece('windowFacts = createWindowFacts({', '\n  });\n').replace('windowFacts = createWindowFacts(', '(');
  const getters = (ctx) => run('', ctx, `${object}\n})`);

  it('main.js hands in each thing the facts ask for, by its name, and no other', () => {
    assert.deepEqual(Object.keys(getters({})).sort(), [...GETTERS].sort());
  });

  it('before anything has started, nothing is claimed', () => {
    const get = getters({ roles: { print: true, display: true, setupDone: true }, app: { getVersion: () => '13.0.0' }, serverState: { status: 'starting' }, serverModule: null, display: null, syncSession: null, deviceSync: null, screenBell: null, loadConfig: () => null, updateState: {}, updateReady: { at: null }, lastHealth: null, stationState: { state: 'off' } });
    const f = createWindowFacts(get).read();
    assert.deepEqual([f.signIn.tags, f.station.state, f.internet.state, f.printer.state, f.labels.today, f.screen.up, f.update.state], Array(7).fill(NOT_KNOWN));
    assert.equal(answer(f).id, 'starting');
  });

  it('the window gets the answer, the drawing and what this computer is, and a file that is missing stops the start', () => {
    const taken = ['{ answer, about }', '{ scene }'].map((what) => main.split('\n').find((line) => line.startsWith(`const ${what} = require('./src/`)));
    assert.ok(taken.every(Boolean), 'both are taken in at the top, with nothing around them');
    const windowState = run(`${taken.join('\n')}\n${fn('function windowState(facts) {')}`, { require: (file) => require(path.join('..', file)) }, 'windowState');
    const state = windowState(made());
    assert.deepEqual(Object.keys(state), ['answer', 'scene', 'about']);
    assert.deepEqual([state.answer.id, state.scene.printer.kind, state.scene.tv.shows], ['ready', 'd450', 'lobby']);
  });

  it('a good evening comes out as "Ready", and no child\'s name comes with it', () => {
    const now = Date.now();
    const NAME = 'Zebulon Testchild';
    const rows = [{ firstName: NAME, timestamp: new Date(now - 5000).toISOString(), cloudCheckin: true }, { firstName: NAME, timestamp: new Date(now - 9000).toISOString() }];
    const updateState = { upToDate: true };
    const get = getters({
      roles: { print: true, display: false, setupDone: true, name: 'Check-in desk' }, app: { getVersion: () => '13.0.0' },
      serverState: { status: 'running' }, startFailureKind: null, startRetry: { gaveUp: () => false }, healthMisses: 0,
      lastHealth: { at: now, body: { rehearsal: false, sync: { state: 'ok', checkedAt: new Date(now).toISOString() }, warnings: [] } },
      serverModule: {
        syncSignIn: () => ({ url: 'https://x.test', session: NAME }), cloudStatus: () => ({ station: true, jobs: { printed: 2, failed: 0, answeredAt: now, silentSince: 0, failedAt: 0, staleNightAt: 0, checkThePrinter: [] } }),
        printerLook: () => ({ checkedAt: new Date(now).toISOString(), printerStatus: 0, warnings: [], spooler: { count: 0, errorStatuses: [] } }),
        printerRepairStatus: () => ({ running: false, last: null }), tonightCheckins: () => ({ entries: rows, active: rows }), tagTimes: () => ({ sentAt: now - 5000, failedAt: 0, unsure: 0 }), clubNights: () => [],
      },
      syncSession: { status: () => ({ signedIn: true }) }, deviceSync: { status: () => ({ state: 'ok', at: now }) }, stationState: { state: 'ready' }, screenBell: null,
      loadConfig: () => ({ printerName: 'D450 4x2' }), printerRepairRunning: false, serverBusy: () => false, tagsTodayFrom, testTagAt: null,
      display: { facts: () => undefined, calendar: () => ({ schedule: null, feed: null }) }, updateState, updateReady: { at: null }, installInFlight: false,
    });
    const f = createWindowFacts(get).read();
    assert.equal(answer(f).id, 'ready', JSON.stringify(answer(f)));
    assert.equal(f.labels.today, 2);
    assert.doesNotMatch(JSON.stringify(f), /Zebulon/);
  });

  it('only a count and two times leave the evening\'s list', () => {
    const rows = [{ name: 'A', timestamp: 't3', cloudCheckin: true }, { name: 'B', timestamp: 't2' }, { name: 'A', timestamp: 't1' }];
    assert.deepEqual(tagsTodayFrom({ entries: rows, active: rows.slice(0, 2) }), { count: 2, lastAt: 't3', otherAt: 't2' });
    assert.deepEqual(tagsTodayFrom({ entries: [], active: [] }), { count: 0, lastAt: null, otherAt: null });
  });

  it('what the print server says is kept with its time, and only while it is ours that runs', async () => {
    for (const [status, reply, ok, kept] of [
      ['running', { ok: true, body: { rehearsal: false } }, true, true],
      ['running', { ok: true, body: null }, true, false],
      ['failed', { ok: true, body: { rehearsal: false } }, true, false], // another copy of the app, or another program
      ['running', { ok: false, body: null }, false, false],
    ]) {
      const ctx = { askHealth: async () => reply, PORT: 1, serverState: { status }, windowChanged() {}, Date };
      const probe = run(`let lastHealth = null;\n${fn('async function probeServer(')}`, ctx, '({ probe: probeServer, last: () => lastHealth })');
      assert.equal(await probe.probe(), ok);
      assert.equal(Boolean(probe.last()), kept, JSON.stringify([status, reply]));
      if (kept) assert.ok(Date.now() - probe.last().at < 5000);
    }
    assert.match(main, /probeServer\(5000\)\.catch\(\(\) => \{\}\);\n\s+\/\/ It took the watchdog/, 'asked right after the start, not at the next minute');
    assert.match(main, /lastHealth = null; {3}\/\/ what the one before it said/);
  });

  it('since when an update waits: the first time the updater said so, not the latest', () => {
    const code = piece("    if (updateReady.version !== updateState.downloaded)", '\n');
    const ctx = { updateState: { downloaded: '13.0.1' }, Date: { now: () => ctx.t }, t: 100 };
    const step = run(`let updateReady = { version: null, at: null };\nfunction step() {\n${code}\nreturn updateReady.at; }`, ctx, 'step');
    assert.equal(step(), 100);
    ctx.t = 700;
    assert.equal(step(), 100);
    ctx.updateState.downloaded = '13.0.2';
    assert.equal(step(), 700);
  });
});

describe('opening it', () => {
  function opener({ setupDone = true, isOpen = false, id = 'ready' } = {}) {
    const asked = [];
    const ctx = { roles: { setupDone }, appWindow: { isOpen: () => isOpen, open: (to) => asked.push(to) }, answer: () => { if (!id) throw new Error('x'); return { id }; }, windowFacts: { read: () => ({}) }, pageFor };
    const f = run(fn('function openWindow(') + fn('function openAtTrouble('), ctx, '({ openWindow, openAtTrouble })');
    return { ...f, pages: () => asked.map((a) => a.page) };
  }

  it('without a page it stays where the person is; a computer that is not set up starts at the setup', () => {
    const w = opener();
    w.openWindow(); w.openWindow('sign');
    assert.deepEqual(w.pages(), ['', 'sign']);
    const fresh = opener({ setupDone: false });
    fresh.openWindow();
    assert.deepEqual(fresh.pages(), ['setup']);
    const half = opener({ setupDone: false, isOpen: true });
    half.openWindow();
    assert.deepEqual(half.pages(), [''], 'the page somebody is typing on is not taken away');
  });

  it('a notice opens it on the page that what is wrong needs', () => {
    for (const [id, page] of [['signedout', 'sign'], ['unset', 'printer'], ['off', 'home'], ['check', 'home'], ['hello', 'setup'], [null, 'home']]) {
      const w = opener({ id });
      w.openAtTrouble();
      assert.deepEqual(w.pages(), [page], String(id));
    }
  });

  it('every notice goes through src/notices.js, so none is without its click', () => {
    assert.doesNotMatch(main, /new Notification\(/);
    assert.match(main, /const notices = createNotices\(\{ Notification, open: openAtTrouble,/);
    assert.match(main, /setOpsAlertHandler\(\(\{ title, body \}\) => notices\.tell\(\{ title, body \}\)\)/);
    assert.doesNotMatch(main, /notices\.tell\([^)]*(message|error)/i, 'never a fault\'s own text');
  });
});

describe('what the window and the rest of the app tell each other', () => {
  const object = `(${piece('appWindow = createAppWindow({', '\n  });\n').replace('appWindow = createAppWindow(', '')}\n})`;
  function hooks(over = {}) {
    const did = [];
    const call = (name, back) => (...a) => { did.push([name, ...a].join(' ')); return back; };
    const ctx = {
      userData: 'u', __dirname: 'app', path, getIconPath: () => '', console: quiet, ownerPage() {}, nothingKnown: () => 'nothing', windowState: (f) => ({ from: f }),
      windowFacts: { read: () => 'facts' }, windowDo: { do: call('do') }, setup: { windowClosed: call('closed') }, askAgain: { windowOpened: call('opened') },
      windowFailed: call('failed'), powerMonitor: { getSystemIdleTime: () => 7 }, roles: { display: true }, display: { info: () => ({ monitor: { id: 2 } }) },
      require: () => ({ screen: { getAllDisplays: () => [{ id: 1 }, { id: 2 }] } }), findDisplay: (all, saved) => all.find((d) => d.id === saved.id) || null, ...over,
    };
    return { given: run(fn('function tvMonitorId('), ctx, object), did, ctx };
  }

  it('closing it drops the typed passphrase, opening it asks the church service, and one that cannot open is told', () => {
    const { given, did } = hooks();
    given.closed(); given.opened(); given.failed(); given.act('look-again');
    assert.deepEqual(did, ['closed', 'opened', 'failed', 'do look-again']);
    assert.deepEqual([given.read(), given.broken()], [{ from: 'facts' }, { from: 'nothing' }].map((o) => ({ ...o })));
    assert.equal(given.idleSeconds(), 7);
  });

  it('it knows the monitor of the TV, and only on a computer that has one', () => {
    assert.equal(hooks().given.tvMonitor(), 2);
    assert.equal(hooks({ roles: { display: false } }).given.tvMonitor(), null);
    assert.equal(hooks({ display: { info: () => ({ monitor: { id: 9 } }) } }).given.tvMonitor(), null, 'unplugged');
  });

  it('a TV screen that comes up, and an ask of the church service that is over, are told on', () => {
    const did = [];
    const ctx = { appWindow: { keepInFront: () => did.push('front') }, askAgain: { heard: () => did.push('heard') }, refreshTray() {}, console: quiet };
    const { onShown, onStatus } = run('', ctx, `{ ${piece('onShown: () =>', '\n')}\n${piece('onStatus: (st) =>', '\n')} }`);
    onShown(); onStatus({ state: 'offline' });
    assert.deepEqual(did, ['front', 'heard']);
    // before there is a window, and before anybody asks again: nothing, and no fault
    Object.assign(ctx, { appWindow: null, askAgain: null });
    onShown(); onStatus({ state: 'offline' });
    assert.equal(did.length, 2);
  });

  it('a test tag that went well keeps its time, and the window hears of it', () => {
    let told = 0;
    const ctx = { Date, windowChanged: () => { told += 1; } };
    const { sent, at } = run(`let testTagAt = null;\nconst o = { ${piece('testTagSent: () =>', '\n')} };`, ctx, '{ sent: o.testTagSent, at: () => testTagAt }');
    assert.equal(at(), null);
    sent();
    assert.ok(Date.now() - at() < 5000);
    assert.equal(told, 1);
  });
});

describe('the small card in the corner', () => {
  /** What the card goes by. `facts`, `id` (the answer), and what this computer is. */
  function card({ id = 'off', night = 'club', up = 'no', tv = 'there', turnsOffAt = NOT_KNOWN, waiting = 0, roles = {}, seen = false, clubHours = true } = {}) {
    const ctx = {
      roles: { print: true, display: false, setupDone: true, ...roles }, answer: () => ({ id }), CAN_WAIT, nobodyDue, serverModule: { inStationWindow: () => clubHours }, appWindow: { inFront: () => seen }, updatedAt: null,
      windowFacts: { read: () => ({ night: { phase: night }, screen: { up, tv, turnsOffAt }, labels: { waiting } }) },
      require: () => ({ screen: { getAllDisplays: () => [{ id: 1 }, { id: 2 }] } }), display: { info: () => ({ monitor: { id: 2 } }) }, findDisplay: (all, saved) => all.find((d) => d.id === saved.id) || null,
    };
    return { ...run(fn('function tvMonitorId(') + fn('function inClubHours(') + fn('function cardFacts('), ctx, 'cardFacts')() };
  }

  it('hears what the window says, and each thing it has to keep out of the way of', () => {
    assert.deepEqual({ ...card(), answer: 0 }, { prints: true, answer: 0, windowSeen: false, screenUp: false, screenMonitorId: undefined, shutdownCardUp: false, night: 'club', tagsWaiting: 0, updatedAt: null });
    assert.equal(card().answer.id, 'off');
    const all = card({ seen: true, up: 'yes', turnsOffAt: 1000, waiting: 3, roles: { display: true } });
    assert.deepEqual([all.windowSeen, all.screenUp, all.shutdownCardUp, all.tagsWaiting, all.screenMonitorId], [true, true, true, 3, 2]);
  });

  it('is only for a computer that prints and is set up, and not for what can wait on a day with no club', () => {
    assert.equal(card({ roles: { print: false } }).prints, false);
    assert.equal(card({ roles: { setupDone: false } }).prints, false);
    for (const id of ['off', 'missing', 'stilloff']) {
      assert.deepEqual([card({ id, night: 'another day' }).prints, card({ id }).prints, card({ id, night: NOT_KNOWN }).prints], [false, true, true], id);
    }
    assert.equal(card({ id: 'stopped', night: 'another day' }).prints, true, 'name tags that cannot print never wait');
  });

  it('outside the club hours nobody is due: what can wait waits there too, unless it is a special meeting', () => {
    for (const night of [NOT_KNOWN, 'before', 'after']) {
      const day = card({ night, clubHours: false });
      assert.deepEqual([day.prints, day.night], [false, 'another day'], night);
      const signedOut = card({ id: 'signedout', night, clubHours: false, waiting: 1 });
      assert.deepEqual([signedOut.prints, signedOut.night, signedOut.tagsWaiting], [true, 'another day', 1], 'worth a card only for a tag that waits');
      assert.deepEqual([card({ night }).prints, card({ night }).night], [true, night]);
    }
    for (const night of ['check-in', 'club', 'pickup']) assert.deepEqual([card({ night, clubHours: false }).prints, card({ night, clubHours: false }).night], [true, night]);
    // A Saturday the calendar knows as a club day: the usual hours say nothing about it.
    assert.equal(nobodyDue({ night: { today: 'yes', phase: NOT_KNOWN } }, false), false);
    // Nobody to ask for the hours (no print server, or an older one): nothing is kept quiet.
    for (const serverModule of [null, {}, { inStationWindow: () => { throw new Error('x'); } }]) {
      assert.equal(run(fn('function inClubHours('), { serverModule }, 'inClubHours')(), true);
    }
  });

  // An 8.x check-in laptop is this kind: it only prints, so it has no calendar and cannot tell a Wednesday off.
  describe('a computer that only prints, its label printer off, and "Not now" a minute after every card', () => {
    const station = fs.readFileSync(path.join(__dirname, '..', '..', 'print-server', 'server', 'station.js'), 'utf8');
    const MIN = 60 * 1000;
    const at = (day, time) => Date.parse(`${day}T${time}:00-05:00`); // Eastern, in winter
    /** The real facts, answer, main.js and card from `from` to `to`. Returns when a card came up, and the warning sign's minutes. */
    function evening(from, to, waitingFrom = Infinity) {
      let now = from;
      const roles = { print: true, display: false, setupDone: true, name: 'Check-in desk' };
      const iso = (ms) => new Date(ms).toISOString();
      const facts = createWindowFacts({
        roles: () => roles, version: () => '13.0.0', serverState: () => ({ status: 'running' }), startGaveUp: () => false, healthMisses: () => 0,
        health: () => ({ at: now, body: { rehearsal: false, sync: { state: 'ok', checkedAt: iso(now) }, warnings: [] } }), tagSignIn: () => true, appSignIn: () => ({ signedIn: true }), device: () => ({ state: 'ok', at: now }),
        station: () => ({ state: 'ready' }), cloud: () => ({ station: true, jobs: { printed: 0, failed: 0, answeredAt: now, silentSince: 0, failedAt: 0, staleNightAt: 0, checkThePrinter: [] } }),
        printerName: () => 'D450 4x2', printerLook: () => ({ checkedAt: iso(now - 20000), printerStatus: 8, warnings: [], spooler: { count: now >= waitingFrom ? 1 : 0, errorStatuses: [] } }),
        repair: () => ({ running: false, last: null }), repairAsked: () => false, busy: () => false, tagsToday: () => ({ count: 0, lastAt: null, otherAt: null }), tagTimes: () => ({ sentAt: 0, failedAt: 0, unsure: 0 }),
        clubNights: () => [{ dow: 3, start: '17:30', end: '20:00' }], update: () => ({ upToDate: true }), installing: () => false,
      }, { now: () => now });
      const wednesday = new Date(from - 5 * 60 * MIN).getUTCDay() === 3;
      const minute = () => ((now - 5 * 60 * MIN) / MIN) % (24 * 60);
      const serverModule = { inStationWindow: () => wednesday && minute() >= 15.5 * 60 && minute() < 22 * 60 };
      const ctx = { roles, answer, CAN_WAIT, nobodyDue, trayLook, serverModule, appWindow: { inFront: () => false }, updatedAt: null, windowFacts: facts, refreshTray() {}, trayNow: { line: '', trouble: false } };
      const { cardFacts, lookForTray } = run(['tvMonitorId', 'inClubHours', 'cardFacts', 'lookForTray'].map((n) => fn(`function ${n}(`)).join(''), ctx, '({ cardFacts, lookForTray })');
      let memory = emptyMemory();
      let up = null;
      const came = [];
      let signs = 0;
      for (; now < to; now += 15 * 1000) {
        const input = cardFacts();
        const out = decide(memory, { ...input, now, monitorCount: 1, primaryId: 1 });
        memory = out.memory;
        assert.ok(out.wakeAt === null || out.wakeAt > now, 'never told to look again in the past');
        if (!out.card) up = null;
        else if (up === null) { up = now; came.push(iso(now - 5 * 60 * MIN).slice(11, 16)); }
        if (out.card && now - up >= MIN) { memory = hush(memory, out.card, now, null); up = null; }
        lookForTray();
        if (ctx.trayNow.trouble) signs += 1;
      }
      return { came, signs: signs / 4 };
    }

    it('the hours are the print server\'s own: two before club and two after', () => {
      assert.match(station, /const STATION_WINDOW_LEAD_MIN = 120;\r?\nconst STATION_WINDOW_GRACE_MIN = 120;/);
    });
    it('a day with no club: no card and no warning sign', () => {
      assert.deepEqual(evening(at('2026-12-31', '08:00'), at('2026-12-31', '20:00')), { came: [], signs: 0 });
    });
    it('a Wednesday with no club: one card, when the club hours begin, and no sign before them', () => {
      const { came, signs } = evening(at('2026-12-30', '08:00'), at('2026-12-30', '23:30'));
      assert.deepEqual(came, ['15:30']);
      assert.equal(signs, 6.5 * 60, 'the sign is there from 3:30 to 10 pm and at no other time');
    });
    it('a club Wednesday: nothing in the daytime and nothing late, and the first tag that waits brings the card back', () => {
      assert.deepEqual(evening(at('2027-01-06', '08:00'), at('2027-01-06', '15:30')).came, []);
      assert.deepEqual(evening(at('2027-01-06', '22:00'), at('2027-01-06', '23:45')).came, []);
      const { came } = evening(at('2027-01-06', '15:30'), at('2027-01-06', '18:20'), at('2027-01-06', '17:40'));
      assert.deepEqual(came, ['15:30', '17:40', '17:56', '18:12'], 'and from then on every 15 minutes, as on any club evening');
    });
  });

  it('with the printer off all week it stays away, and on a club evening it comes after 30 seconds', () => {
    const shows = (over) => {
      const input = { ...card(over), answer: { id: 'off', sentence: 'x', small: '', button: { action: 'fix-printer', label: 'Fix it' } }, monitorCount: 1, primaryId: 1 };
      let memory = emptyMemory();
      let seen = null;
      for (let now = 0; now <= 40000; now += 5000) ({ memory, card: seen } = decide(memory, { ...input, now }));
      return seen && seen.main.action;
    };
    assert.equal(shows({ night: 'another day', waiting: 2 }), null);
    assert.equal(shows({ night: 'club' }), 'fix-printer');
    assert.equal(shows({ night: 'club', up: 'yes', roles: { display: true } }), null, 'one monitor, and the screen is on it');
    // The TV's cable is out: its page is a window on the laptop, and no tag can print there either.
    assert.equal(shows({ night: 'club', up: 'yes', tv: 'gone', roles: { display: true } }), 'fix-printer', 'one monitor left, and it is not the TV');
    assert.equal(shows({ night: 'club', up: 'yes', tv: NOT_KNOWN, roles: { display: true } }), null, 'it may only have blinked');
  });

  it('a press goes the checked way of the window, and what it answers goes to the card: main.js opens nothing by itself', async () => {
    const did = [];
    const object = `(${piece('corner = createCornerCard({', '\n  });\n').replace('corner = createCornerCard(', '')}\n})`;
    let answered = { ok: true, say: '', page: 'sign', card: '' };
    const ctx = { screen: 'the screen', BrowserWindow: 'a window', cardFacts() {}, path, __dirname: 'app', console: quiet, openWindow: (...a) => did.push(['window', ...a]), windowDo: { do: async (...a) => { did.push(['do', ...a]); return answered; } } };
    const given = run('', ctx, object);
    for (const one of [answered, { ok: false, say: 'x', page: 'printer', card: '' }, { ok: false, say: 'x', page: '', card: '' }]) {
      did.length = 0;
      answered = one;
      assert.equal(await given.act('fix-printer', null), one);
      assert.deepEqual(did, [['do', 'fix-printer', null]], 'the card alone knows how late the answer is');
    }
    given.open('home', '');
    assert.deepEqual(did[1], ['window', 'home', '']);
    assert.equal(given.read, ctx.cardFacts);
    for (const file of ['card.html', 'corner-preload.cjs']) assert.ok(fs.existsSync(path.join(__dirname, '..', given.staticFile(file).replace(/^app/, ''))), file);
  });

  it('"was updated" is said by the start that the installer made, and by no other', () => {
    const at = (argv) => run(piece('const updatedAt =', '\n'), { process: { argv }, Date }, 'updatedAt');
    assert.ok(Date.now() - at(['app', '--updated']) < 5000);
    assert.equal(at(['app', '--auto-start']), null);
  });

  it('it closing, or the window, does not end the app', () => {
    let handler = null;
    const app = { isQuitting: false, on: (ev, f) => { handler = f; }, quit: () => assert.fail('it quit') };
    run(`${piece("app.on('window-all-closed'", '\n});\n')}\n});`, { app }, 'null');
    handler();
    assert.equal(app.isQuitting, false);
  });
});

describe('the tray', () => {
  function tray({ roles = {}, over = {}, config = { printerName: 'D450', checkinUrl: 'https://x.test' }, dev = { state: 'ok' }, station = { station: 'ready', history: 'ready', check: 0 } } = {}) {
    const did = [];
    const call = (name) => (...args) => { did.push(args.length ? `${name} ${args.join(' ')}` : name); return Promise.resolve(); };
    let template = null;
    const handlers = {};
    const ctx = {
      APP_NAME: 'KVBC Awana', PORT: 3456, SETTINGS_URL: 'https://s.test', process: { platform: 'win32' }, console: quiet,
      roles: { print: true, display: false, setupDone: true, name: 'Check-in desk', ...roles },
      trayPicture: (trouble) => (trouble ? 'warning sign' : 'printer'), trayNow: { line: 'Ready to print name tags.', trouble: false }, tray: null,
      Tray: class { on(ev, f) { handlers[ev] = f; } setToolTip(t) { did.tip = t; } setContextMenu() {} setImage(i) { did.image = i; } constructor(i) { did.image = i; } },
      Menu: { buildFromTemplate: (t) => { template = t; return t; } },
      serverState: { status: 'running' }, display: null, deviceSync: { status: () => dev }, deviceSession: () => null, updateState: { upToDate: true }, autoUpdater: { checkForUpdates: call('check') },
      stationFace, stationView: () => station, stationClick: call('station'), printerRepairRunning: false, fullResetState: 'ready', fullResetSettingUp: false,
      app: { isPackaged: true, getVersion: () => '13.0.0', quit: call('quit') }, autostartOn: () => true, setAutostart: call('autostart'), openTheLog: call('log'),
      openWindow: (page = '') => did.push(`window ${page}`.trim()), startPrinting: call('startPrinting'), restartFromTray: call('restart'), fixPrinterConnection: call('fix'), setUpFullPrinterReset: call('reset'), openExternalSafely: call('browser'), windowChanged: () => { did.changed = true; },
      ...over,
    };
    const build = run(piece("let trayFault = '';", '\n// Asked by every way a person can quit'), ctx, 'buildTray');
    build(config);
    const items = [];
    (function walk(list) { for (const i of list) { items.push(i); if (i.submenu) walk(i.submenu); } })(template);
    const press = (label) => { const i = items.find((x) => x.label && x.label.startsWith(label)); assert.ok(i && i.click, label); did.length = 0; i.click({ checked: true }); return did[0]; };
    return { did, template, items, press, handlers, labels: items.map((i) => i.label).filter(Boolean), again: () => { template = null; did.changed = false; build(config); return template; } };
  }

  it('a click opens the window, on a computer that prints, a TV computer and one that is not set up', () => {
    for (const roles of [{}, { print: false, display: true }, { print: false, display: false, setupDone: false }]) {
      const t = tray({ roles });
      t.did.length = 0;
      t.handlers.click();
      assert.deepEqual([...t.did], ['window']);
      assert.deepEqual(Object.keys(t.handlers), ['click']);
      assert.equal(t.template[0].label, 'Open KVBC Awana');
      assert.equal(t.press('Open KVBC Awana'), 'window');
      assert.equal(t.did.changed, true);
    }
  });

  it('a menu that cannot be made stops nothing: it stays as it was, the window is told all the same, and the log says why, once', () => {
    let bad = false;
    const faults = [];
    const tv = { isRunning: () => true, statusLine: () => 'x', menuGroups: () => { if (bad) throw new TypeError('no name'); return { status: 'Showing: x', warnings: [], settingsItem: { label: 's' }, screen: [], cast: [] }; } };
    const t = tray({ roles: { display: true }, over: { display: tv, deviceSession: () => ({}), console: { ...quiet, error: (...a) => faults.push(a.map(String).join(' ')) } } });
    bad = true;
    assert.deepEqual([t.again(), t.did.changed], [null, true]);
    t.again();
    assert.deepEqual(faults, ['[tray] The menu could not be made: TypeError: no name']);
    bad = false;
    assert.ok(t.again().length > 5, 'the next one works');
    bad = true;
    t.again();
    assert.equal(faults.length, 2, 'news again');
    // Every way to a new menu goes through the one that catches.
    assert.equal(main.split('makeTray(').length, 3);
  });

  it('what is wrong opens it on its own page', () => {
    assert.equal(tray({ roles: { setupDone: false, print: false } }).press('Set up this computer...'), 'window setup');
    assert.equal(tray().press('Set up this computer...'), 'window setup');
    assert.equal(tray({ dev: { state: 'signed-out' } }).press('⚠ This computer is signed out'), 'window sign');
    assert.equal(tray({ config: {} }).press('⚠ No label printer is chosen'), 'window printer');
    const down = tray({ over: { serverState: { status: 'failed', error: 'EADDRINUSE' } } });
    assert.equal(down.press('⚠ Name tags are not printing'), 'window home');
    assert.equal(down.press('▶ Start printing'), 'startPrinting');
    assert.match(tray().press('Restart the part that prints'), /^restart/);
    assert.ok(!down.labels.some((l) => /EADDR/.test(l)) && !/EADDR/.test(down.did.tip || ''));
  });

  it('it says what the window says, with a warning sign while something needs a person', () => {
    const good = tray();
    assert.equal(good.did.tip, 'KVBC Awana: Check-in desk\nReady to print name tags.');
    assert.equal(good.did.image, 'printer');
    assert.ok(good.labels.includes('Ready to print name tags.'));
    assert.ok(!good.labels.some((l) => l.startsWith('Printing to')), 'that said nothing about whether a tag can print');
    const bad = tray({ over: { trayNow: { line: 'No internet. Use the paper sheet.', trouble: true } } });
    assert.equal(bad.did.tip, 'KVBC Awana: Check-in desk\nNo internet. Use the paper sheet.');
    assert.equal(bad.did.image, 'warning sign');
    const tv = { isRunning: () => true, statusLine: () => 'Lobby screen until 8:00 pm', menuGroups: () => ({ status: 'Showing: x', warnings: [], settingsItem: { label: 's' }, screen: [], cast: [] }) };
    const only = (trayNow) => tray({ roles: { print: false, display: true }, over: { display: tv, trayNow, deviceSession: () => ({}) } }).did.tip.split('\n').slice(1);
    assert.deepEqual(only({ line: 'The lobby screen is up.', trouble: false }), ['Lobby screen until 8:00 pm'], 'the TV computer says it once');
    assert.deepEqual(only({ line: 'The app cannot find the TV.', trouble: true }), ['The app cannot find the TV.', 'Lobby screen until 8:00 pm']);
    assert.deepEqual(tray({ dev: { state: 'signed-out' }, over: { trayNow: { line: 'This computer is signed out.', trouble: true } } }).did.tip.split('\n').length, 2, 'said once');
  });

  it('Windows cuts a long tip at 127 characters: whole lines go, the trouble stays', () => {
    const { tip } = tray({ roles: { name: 'The computer at the check-in desk by the big front door' }, over: { trayNow: { line: 'Tags from the check-in page cannot come in. Use the paper sheet.', trouble: true }, updateState: { progressLine: 'Downloading update v13.0.1, 12 of 90 MB' } } }).did;
    assert.ok(tip.length <= 127);
    assert.match(tip, /Use the paper sheet\.$/);
  });

  it('it looks by itself and paints only what changed; a fault while looking is no news', () => {
    let painted = 0;
    let says = { id: 'ready', level: 'ready', sentence: 'Ready.' };
    let clubHours = true;
    const ctx = { windowFacts: { read: () => { if (!says) throw new Error('x'); return { night: { phase: NOT_KNOWN } }; } }, answer: () => says, trayLook, serverModule: { inStationWindow: () => clubHours }, refreshTray: () => { painted += 1; } };
    const look = run(`let trayNow = { line: '', trouble: false };\n${fn('function inClubHours(')}${fn('function lookForTray(')}`, ctx, '() => { lookForTray(); return { ...trayNow }; }');
    assert.deepEqual({ ...look() }, { line: 'Ready.', trouble: false });
    look(); look();
    assert.equal(painted, 1);
    says = { id: 'off', level: 'look', sentence: 'The label printer is not connected.' };
    assert.equal(look().trouble, true);
    assert.equal(painted, 2);
    clubHours = false;
    assert.deepEqual({ ...look() }, { line: 'The label printer is not connected.', trouble: false }, 'said, not warned about');
    says = null;
    assert.deepEqual({ ...look() }, { line: '', trouble: false });
    assert.match(main, /lookForTray\(\);\n  setInterval\(lookForTray, 5000\)/);
  });

  it('both pictures are one file in the size of the main monitor\'s scaling, and without its files the plain one stays', () => {
    const paint = ({ scaleFactor = 1, files = true, trouble = false } = {}) => {
      const image = (is) => ({ is, isEmpty: () => is === '', resize: ({ width }) => image(is && `${is} at ${width}`) });
      const set = [];
      const ctx = {
        path, __dirname: 'app', getIconPath: () => 'icon.png', trayImage: require('../src/tray-picture').trayImage, trayNow: { trouble }, tray: { setImage: (i) => set.push(i.is) },
        require: () => ({ screen: { getPrimaryDisplay: () => ({ scaleFactor }) } }),
        nativeImage: { createEmpty: () => image(''), createFromPath: (f) => image(files || !/trouble/.test(f) ? path.basename(f) : '') }, // no addRepresentation: it came out blurred
      };
      run(fn('function trayPicture(') + fn('function paintTray('), ctx, 'paintTray')();
      return set.join();
    };
    assert.deepEqual([1, 1.25, 1.5, 2].map((scaleFactor) => paint({ scaleFactor, trouble: true })), [16, 20, 24, 32].map((n) => `icon-trouble-${n}.png`));
    assert.deepEqual([1, 1.25, 1.5, 2].map((scaleFactor) => paint({ scaleFactor })), [16, 20, 24, 32].map((n) => `icon.png at ${n}`));
    assert.equal(paint({ scaleFactor: 1.5, trouble: true, files: false }), 'icon.png at 24');
  });

  it('it is painted again when the scaling changes, and nothing happens before there is one', () => {
    assert.match(main, /\n  screen\.on\('display-metrics-changed', paintTray\);\n/);
    run(fn('function paintTray('), { tray: null }, 'paintTray')();
  });

  it('Quit only asks to quit: the question is asked where every way of quitting comes by', () => {
    assert.equal(tray().press('Quit'), 'quit');
  });
});

describe('quitting', () => {
  /** Everything main.js does at 'before-quit'. `more`: what else is in main.js then. */
  function world({ isQuitting = false, print = true, ...more } = {}) {
    let handler = null;
    const did = [];
    const ctx = {
      app: { isQuitting, on: (ev, f) => { if (ev === 'before-quit') handler = f; } }, roles: { print }, quitQuestion: { asked: () => did.push('asked') }, askAgain: { stop() {} }, corner: { stop: () => did.push('card') },
      display: { beforeQuit: () => did.push('display') }, screenBell: null, serverModule: { stopListening: () => did.push('server') }, serverInstance: null, pdfWindow: null, ...more,
    };
    run(piece("app.on('before-quit'", '\n});\n') + '\n});', ctx, 'null');
    return { ctx, did, handler };
  }
  function quit(how) {
    const { ctx, did, handler } = world(how);
    let stopped = false;
    handler({ preventDefault: () => { stopped = true; } });
    return { stopped, did, isQuitting: ctx.app.isQuitting };
  }

  it('a person who answers "Quit" is asked once, and then the app really quits', async () => {
    const asked = [];
    const { ctx, did, handler } = world();
    ctx.createQuitQuestion = createQuitQuestion;
    ctx.dialog = { showMessageBox: async () => { asked.push('box'); return { response: asked.length === 1 ? 0 : 1 }; } };
    ctx.app.quit = () => {                                    // Electron asks 'before-quit' first, each time
      let stopped = false;
      handler({ preventDefault: () => { stopped = true; } });
      if (!stopped) did.push('gone');
    };
    ctx.quitQuestion = run(`${piece('const quitQuestion = createQuitQuestion({', '\n});\n').replace('const quitQuestion =', 'const real =')}\n});`, ctx, 'real');
    ctx.app.quit();
    for (let i = 0; i < 5; i++) await null;
    assert.deepEqual(asked, ['box']);
    assert.deepEqual(did, ['card', 'display', 'server', 'gone']);
  });

  it('a person on a computer that prints is asked, and until the answer nothing stops', () => {
    assert.deepEqual(quit(), { stopped: true, did: ['asked'], isQuitting: false });
  });

  it('an update, a repair, a changed job and a TV computer just quit', () => {
    assert.deepEqual(quit({ isQuitting: true }), { stopped: false, did: ['card', 'display', 'server'], isQuitting: true });
    assert.deepEqual(quit({ print: false }), { stopped: false, did: ['card', 'display', 'server'], isQuitting: true });
  });
});

describe('"Fix it"', () => {
  /** The real repairLabelPrinter() on a printer that is off; `back`: what Windows says of it afterwards. Every sentence of the window, in order. */
  async function press(outcome, { back = 0, look = null } = {}) {
    const did = [];
    const said = [];
    const now = Date.now();
    const iso = new Date(now).toISOString();
    let printer = { checkedAt: now, printerStatus: 8 };
    let last = null;
    let running = () => false;
    const facts = createWindowFacts({
      roles: () => ({ print: true, display: false, setupDone: true }), serverState: () => ({ status: 'running' }), healthMisses: () => 0, tagSignIn: () => true, busy: () => false,
      health: () => ({ at: now, body: { rehearsal: false, warnings: [], sync: { state: 'ok', checkedAt: iso } } }), device: () => ({ state: 'ok', at: iso }),
      cloud: () => ({ station: true, jobs: { printed: 0, failed: 0, answeredAt: now, silentSince: 0, failedAt: 0, staleNightAt: 0, checkThePrinter: [] } }),
      tagTimes: () => ({ sentAt: 0, failedAt: 0, unsure: 0 }),
      printerLook: () => ({ warnings: [], spooler: { unknown: false, count: 0, errorStatuses: [] }, ...printer }), repair: () => ({ running: false, last }), repairAsked: () => running(),
    });
    const window = () => { const s = answer(facts.read()).sentence; if (said.at(-1) !== s) said.push(s); };
    const later = async () => { window(); await new Promise((r) => { setImmediate(r); }); window(); };
    const ctx = {
      console: quiet, refreshTray: window, lookFullPrinterReset: later,
      serverModule: {
        repairPrinter: async () => { await later(); if (!outcome) throw new Error('x'); last = { at: new Date().toISOString(), outcome, trigger: 'manual' }; return last; },
        lookAtPrinterNow: async () => { did.push('look'); printer.checkedAt = 0; await later(); if (look) look(); printer = { checkedAt: Date.now(), printerStatus: back }; },
      },
    };
    const it = run(`let printerRepairRunning = false;\n${fn('async function repairLabelPrinter(')}`, ctx, '({ fix: repairLabelPrinter, running: () => printerRepairRunning })');
    running = it.running;
    window();
    const r = await it.fix();
    window();
    return { said, did, outcome: r.outcome, running: it.running() };
  }
  const OFF = 'The label printer is not connected.';
  const FIXING = 'Fixing the printer.';

  it('that worked goes straight to what is so: a new look is taken first, and never "not connected" again', async () => {
    for (const outcome of ['fixed', 'was-fine']) {
      assert.deepEqual(await press(outcome), { said: [OFF, FIXING, 'Ready to print name tags.'], did: ['look'], outcome, running: false });
    }
    assert.deepEqual((await press('fixed', { back: 5 })).said, [OFF, FIXING, 'The label printer is out of labels.'], 'what is so, not what the repair hoped');
  });

  it('that did not work says so at once: no new look, which could start the app\'s own repair over it', async () => {
    assert.deepEqual(await press('still-offline'), { said: [OFF, FIXING, 'Still not connected.'], did: [], outcome: 'still-offline', running: false });
    const broke = await press(null);
    assert.deepEqual([broke.outcome, broke.did, broke.running], ['error', [], false]);
  });

  it('a look that fails does not leave the button away for ever', async () => {
    const r = await press('fixed', { look: () => { throw new Error('x'); } });
    assert.deepEqual([r.outcome, r.running], ['fixed', false]);
  });

  it('the print server hands that look out', () => {
    assert.match(fs.readFileSync(path.join(__dirname, '../../print-server/server.js'), 'utf8'), /lookAtPrinterNow: \$spooler\.lookAtPrinterNow,/);
  });
});

describe('what the buttons need', () => {
  it('main.js hands in everything src/window-do.js asks for', () => {
    const asks = new Set([...fs.readFileSync(path.join(__dirname, '../src/window-do.js'), 'utf8').matchAll(/\bdeps\.(\w+)/g)].map((m) => m[1]));
    for (const own of ['now', 'wait']) asks.delete(own);
    const f = () => {};
    const ctx = { createWindowDo: (deps) => deps, openTheLog: f, sendTestTag: f, repairLabelPrinter: f, startPrinting: f, restartPrinting: f, runFullPrinterResetSetup: f, lookAgain: f, lookForUpdate: f, installFromWindow: f };
    const given = run(fn('function createDo('), ctx, 'createDo')();
    assert.ok(asks.size >= 20);
    for (const name of asks) assert.equal(typeof given[name], 'function', name);
  });
});

describe('"Put it in now"', () => {
  /** `busy`: how often the part that prints says that a tag is printing. */
  function world({ downloaded = '13.0.1', busy = [], print = true } = {}) {
    const did = [];
    const timers = [];
    const ctx = {
      roles: { print }, serverModule: { isBusy: () => busy.shift() === true }, updateState: { downloaded }, console: quiet, autoUpdater: { once: () => did.push('a listener of its own'), checkForUpdates: async () => { did.push('looks'); } },
      performQuitAndInstall: () => did.push('goes in'), setTimeout: (f, ms) => { timers.push([f, ms]); }, AUTO_INSTALL_GRACE_MS: 5000, AUTO_INSTALL_BUSY_CAP_MS: 60000, AUTO_INSTALL_POLL_MS: 1000,
    };
    const press = run(fn('function serverBusy(') + fn('function scheduleAutoInstall(') + fn('function installFromWindow('), ctx, 'installFromWindow');
    return { press, did, timers, next: () => { const [f, ms] = timers.shift(); f(); return ms; } };
  }

  it('waits for the tag that is printing, and goes in right after it', () => {
    const w = world({ busy: [true, true, true] });
    assert.equal(w.press(), 'after');
    assert.deepEqual([w.next(), w.next()], [1500, 1000]);
    assert.deepEqual(w.did, [], 'it still prints');
    w.next();
    assert.deepEqual([w.did, w.timers.length], [['goes in'], 0]);
  });

  it('with nothing printing it goes in once the window has said so, but not under a tag that began meanwhile', () => {
    const w = world();
    assert.equal(w.press(), 'now');
    assert.deepEqual(w.did, []);
    assert.equal(w.next(), 1500);
    assert.deepEqual(w.did, ['goes in']);
    const began = world({ busy: [false, true] });
    assert.equal(began.press(), 'now');
    began.next();
    assert.deepEqual(began.did, []);
    began.next();
    assert.deepEqual(began.did, ['goes in']);
    const tv = world({ print: false });
    assert.equal(tv.press(), 'now');
    assert.deepEqual([tv.next(), tv.next(), tv.did], [1500, 5000, ['goes in']]);
  });

  it('one that is not here yet is looked for, and goes in the way every update does, after a tag', () => {
    const w = world({ downloaded: '' });
    assert.equal(w.press(), 'later');
    assert.deepEqual([w.did, w.timers.length], [['looks'], 0]);
  });
});

describe('"For the owner"', () => {
  it('says whether a tag is printing right now, by the same word that "Restart printing" waits for', () => {
    for (const busy of [true, false]) {
      const ctx = {
        loadConfig: () => ({}), ownerRows: () => [], windowFacts: { read() {} }, PORT: 3456, serverState: {}, stationState: {}, stationView: () => ({}), appLog: {},
        autostartOn: () => true, fullResetState: 'ready', configStore: { CHECKIN_URL: 'x' }, serverBusy: () => busy,
      };
      assert.equal(run(fn('function ownerPage('), ctx, 'ownerPage')().tagPrinting, busy);
    }
    assert.match(fn('function restartPrinting('), /serverBusy\(\)/);
  });
});

describe('what the setup in the window is given', () => {
  const given = (ctx, more = '') => run(`${more}\nlet setup;\n${piece('  setup = createSetup({', '\n  });\n')}\n  });`, {
    createSetup: (deps) => deps, path, __dirname: 'app', os: {}, console: quiet,
    listPrinters() {}, serverBusy() {}, signPrintServerIn() {}, unlockHistoryKey() {}, signedInNow() {}, applyRoles() {}, applyConfig() {}, askInBox() {}, ...ctx,
  }, 'setup');

  it('what it saves goes to config.json and to what is running, and no second print server is started', () => {
    const did = [];
    const setup = given({
      applyConfig: undefined, roles: { print: true }, currentConfig: null, saveConfig: (p) => { did.push('saved'); return p; }, applyLoginItemSettings() {}, refreshTray() {}, startServer: () => did.push('started'),
      serverModule: { applySavedConfig: ({ printerName }) => did.push(`told ${printerName}`) },
    }, fn('function applyConfig('));
    setup.saveConfig({ printerName: 'New' });
    assert.deepEqual(did, ['saved', 'told New']);
  });

  it('"signed in" is what the app really knows, for the jobs this computer has', () => {
    const text = fs.readFileSync(path.join(__dirname, '../src/setup-wizard.js'), 'utf8');
    const at = text.indexOf('function signedInWord(');
    const signedInWord = run(text.slice(at, text.indexOf('\n}\n', at) + 3), {}, 'signedInWord');
    const word = (tags, app, { print = true, history = 'ready' } = {}) => given({ signedInWord, roles: { print }, windowFacts: { read: () => ({ signIn: { tags, app } }) }, stationView: () => ({ history }) }).signedIn();
    assert.equal(word('in', 'in'), 'in');
    assert.equal(word('out', 'in'), 'out');
    assert.equal(word('in', 'out'), 'out');
    assert.equal(word(NOT_KNOWN, 'in'), 'not known');
    assert.equal(word('in', 'in', { history: 'locked' }), 'not known');
    assert.equal(word(NOT_KNOWN, 'in', { print: false, history: 'locked' }), 'in');
  });
});

describe('what the window asks of the part that prints', () => {
  function world(over = {}) {
    const posts = [];
    const said = [];
    const ctx = {
      roles: { print: true }, serverInstance: { ready: Promise.resolve() }, serverState: { status: 'running' }, PORT: 3456, setTimeout: (f, ms) => { const t = setTimeout(f, Math.min(ms, 20)); return t; }, clearTimeout,
      postLocal: async (port, where, data) => { posts.push([port, where, data]); return ctx.reply; }, reply: { status: 200, body: { ok: false, stages: [{ stage: 'print', passed: true }, { stage: 'live channel', passed: false }] } },
      syncSession: { syncUrl: async () => 'https://sync.test' }, console: { log: (...a) => said.push(a.join(' ')), warn: (...a) => said.push(a.join(' ')) }, Promise,
      ...over,
    };
    const f = run(fn('async function printPartReady(') + fn('async function sendTestTag(') + fn('async function signPrintServerIn('), ctx, '({ sendTestTag, signPrintServerIn })');
    return { ...f, posts, said };
  }

  it('a test tag: only the printing itself decides, and no answer in time is not a no', async () => {
    const good = world();
    assert.equal(await good.sendTestTag(), 'sent', 'the live channel is another matter');
    assert.deepEqual(JSON.parse(JSON.stringify(good.posts)), [[3456, '/canary', {}]]);
    assert.equal(await world({ reply: { status: 200, body: { ok: true, stages: [{ stage: 'print', passed: false, detail: 'x' }] } } }).sendTestTag(), 'bad');
    assert.equal(await world({ reply: { status: 500, body: null } }).sendTestTag(), 'bad');
    assert.equal(await world({ reply: { status: 0, body: null } }).sendTestTag(), 'unsure');
    const maybe = { stage: 'print', passed: false, detail: 'x', outcomeUnknown: true };
    assert.equal(await world({ reply: { status: 200, body: { ok: false, stages: [maybe] } } }).sendTestTag(), 'unsure', 'it may have come out: never "did not go to the printer"');
  });

  it('nothing is sent to a part that is not running', async () => {
    for (const [over, word] of [
      [() => ({ serverState: { status: 'failed' } }), 'bad'],
      [() => ({ serverInstance: null }), 'bad'],
      [() => ({ serverState: { status: 'starting' }, serverInstance: { ready: new Promise(() => {}) } }), 'starting'],
      [() => ({ serverInstance: { ready: Promise.reject(new Error('busy')) } }), 'bad'],
    ]) {
      const w = world(over());
      assert.equal(await w.sendTestTag(), word);
      assert.deepEqual(w.posts, []);
      assert.deepEqual({ ...(await w.signPrintServerIn('correct horse')) }, { ok: false, reason: 'not-started' });
      assert.deepEqual(w.posts, []);
    }
  });

  it('its sign-in says what came of it, and the passphrase goes there and nowhere else', async () => {
    const good = world({ reply: { status: 200, body: { ok: true } } });
    assert.deepEqual({ ...(await good.signPrintServerIn('correct horse')) }, { ok: true });
    assert.deepEqual(JSON.parse(JSON.stringify(good.posts)), [[3456, '/config/sync-login', { passphrase: 'correct horse', url: 'https://sync.test' }]]);
    assert.doesNotMatch(good.said.join(), /correct horse/);
    for (const [over, reason] of [[{ reply: { status: 401, body: { error: 'correct horse' } } }, 'refused'], [{ reply: { status: 0, body: null } }, 'unreachable'], [{ syncSession: { syncUrl: async () => null } }, 'unreachable']]) {
      const w = world(over);
      assert.deepEqual({ ...(await w.signPrintServerIn('correct horse')) }, { ok: false, reason });
      assert.doesNotMatch(w.said.join(), /correct horse/);
    }
  });

  it('after a good sign-in everything that waited asks at once', () => {
    const did = [];
    const ctx = { roles: { print: true }, serverModule: { afterWake: () => did.push('tags') }, startStationLoop: () => did.push('loop'), ensureStation: async () => { did.push('station'); }, deviceSync: { start: () => did.push('settings') }, screenBell: { reopen: () => did.push('bell') }, refreshTray: () => did.push('tray') };
    run(fn('function signedInNow('), ctx, 'signedInNow')();
    assert.deepEqual(did, ['tags', 'loop', 'station', 'settings', 'bell', 'tray']);
  });

  it('a new printer is used at once, and nothing is started again', async () => {
    const did = [];
    const ctx = { roles: { print: true }, currentConfig: null, saveConfig: (p) => { did.push(['saved', { ...p }]); return { printerName: 'New', ...p }; }, applyLoginItemSettings: () => did.push('login'), serverModule: { applySavedConfig: (c) => did.push(['told', c.printerName]), afterWake: () => did.push('look') }, refreshTray() {} };
    const apply = run(fn('function applyConfig('), ctx, 'applyConfig');
    apply({ printerName: 'New' });
    assert.deepEqual(did, [['saved', { printerName: 'New' }], ['told', 'New'], 'look']);
    did.length = 0;
    apply({ launchOnBoot: false });
    assert.deepEqual(did, [['saved', { launchOnBoot: false }], 'login', ['told', 'New']]);
    assert.doesNotMatch(fn('function applyConfig('), /startServer/);
  });

  it('Start printing asks about the program in the way, also when Windows started the app by itself', async () => {
    for (const [kind, busy, word, started] of [['listen', true, 'in the way', 0], ['listen', false, 'started', 1], ['start', true, 'started', 1], [null, true, 'started', 1]]) {
      let starts = 0;
      const asked = [];
      const ctx = { startFailureKind: kind, resolvePortConflict: async (o) => { asked.push(o); return busy; }, startServer: () => { starts += 1; }, currentConfig: {}, loadConfig: () => ({}) };
      assert.equal(await run(fn('async function startPrinting('), ctx, 'startPrinting')(), word);
      assert.equal(starts, started);
      if (kind === 'listen') assert.equal(asked[0].asked, true);
    }
    assert.match(main, /if \(isAutoStart && !asked\) \{/);
  });
});
