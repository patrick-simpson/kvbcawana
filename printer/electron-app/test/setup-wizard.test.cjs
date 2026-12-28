'use strict';
// setup-wizard.js: what answers the setup pages of the one window (window.kvbc.setup). The real module on a
// stand-in computer: made-up names, a stand-in Windows, no print server and nothing over the internet.
const { afterEach, describe, it, mock } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const Module = require('node:module');
const path = require('node:path');
const { normalizeSettings, settingsForScreen } = require('../src/display/settings');
const { at, world } = require('./display-world.cjs');

const PASS = 'blue-canoe'; // made up
const TV = { id: 7, label: 'Lobby TV', bounds: { x: 1920, y: 0, width: 1920, height: 1080 } };

function load({ roles = {}, config = {}, screenId = 'lobby', monitor = TV, tagsIn = true, historyIn = true, appIn = true, answer = true, display = null } = {}) {
  const made = [];
  class FakeWin {
    constructor(o) { this.o = o; this.on_ = {}; this.destroyed = false; made.push(this); }
    on(n, f) { (this.on_[n] ||= []).push(f); }
    once(n, f) { this.on(n, f); }
    isDestroyed() { return this.destroyed; }
    destroy() { this.destroyed = true; }
    loadFile() {} showInactive() {} setAlwaysOnTop() {}
  }
  const displays = [
    { id: 1, label: 'Desk', bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 }, size: { width: 1920, height: 1080 } },
    { ...TV, workArea: TV.bounds, size: { width: 1920, height: 1080 } },
  ];
  const electron = { BrowserWindow: FakeWin, screen: { getAllDisplays: () => displays, getPrimaryDisplay: () => displays[0] } };
  const pc = {
    made, displays, log: [], done: [], passes: [],
    roles: { print: true, display: true, name: 'Check-in desk', setupDone: true, ...roles },
    config: { printerName: 'D450', checkinUrl: 'https://awana.kvbchurch.org/checkin', syncSession: 'a-secret', ...config },
    settings: normalizeSettings({ screen: screenId }),
    monitor, printing: false,
    did(what, ...more) { this.done.push([what, ...more]); },
  };
  const orig = Module._load;
  Module._load = function (req, ...rest) { return req === 'electron' ? electron : orig.call(this, req, ...rest); };
  const file = path.join(__dirname, '..', 'src', 'setup-wizard.js');
  delete require.cache[file];
  let mod;
  try { mod = require(file); } finally { Module._load = orig; }
  pc.setup = mod.createSetup({
    staticDir: '/s',
    roles: () => pc.roles,
    config: () => pc.config,
    display: () => display || ({
      info: () => ({ settings: pc.settings, monitor: pc.monitor, castReturn: 'projector' }),
      configure: (c) => { pc.did('tv', c); if (c.screen) pc.settings = settingsForScreen(pc.settings, c.screen); },
    }),
    signedIn: () => 'in',
    hostname: () => 'DESKTOP-4F2K9QL',
    printers: async () => [{ name: 'Fax' }, { name: 'D450' }, { name: 'HP LaserJet 400' }],
    printing: () => pc.printing,
    appSignIn: async (p) => { pc.passes.push(['app', p]); return typeof appIn === 'object' ? appIn : p === PASS ? { ok: true } : { ok: false, reason: 'wrong', triesLeft: 2, error: 'x' }; },
    printSignIn: async (p) => { pc.passes.push(['tags', p]); return tagsIn === true ? { ok: true } : { ok: false, reason: tagsIn }; },
    openHistory: async (p) => { pc.passes.push(['history', p]); return historyIn === true ? { ok: true } : { ok: false, reason: historyIn }; },
    signedInNow: () => pc.did('signed in'),
    applyRoles: async (next, how) => {
      if (pc.apply) return pc.apply(next, how);
      if (pc.applyFails) throw new Error('EPERM: C:\\Users\\someone');
      const relaunch = pc.roles.print && !next.print;
      pc.roles = next; pc.did('roles', next, how); return { relaunch };
    },
    saveConfig: (p) => { Object.assign(pc.config, p); pc.did('config', p); },
    ask: async (q) => { pc.did('ask', q); if (pc.whileAsked) pc.whileAsked(); return answer; },
    log: (m) => pc.log.push(m),
  });
  pc.SAY = mod.SAY;
  pc.mod = mod;
  pc.names = () => pc.done.map(([what]) => what);
  return pc;
}
const NEW = { roles: { print: false, display: false, name: '', setupDone: false }, config: { printerName: undefined, checkinUrl: undefined }, monitor: null };

describe('the numbers on the monitors', () => {
  it('a second look within 4 s gets its own full 4 s', () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
      const { setup, made } = load();
      setup.identify();
      assert.equal(made.length, 2); // one a monitor
      mock.timers.tick(3000);
      setup.identify();
      assert.equal(made[0].destroyed, true);
      mock.timers.tick(3000); // 6 s in: the FIRST timer would have closed the second set at 4 s
      assert.equal(made[2].destroyed, false);
      mock.timers.tick(1500);
      assert.equal(made[2].destroyed, true);
    } finally { mock.timers.reset(); }
  });
  it('they go with the window, and never take the keyboard', () => {
    const { setup, made } = load();
    setup.identify();
    assert.equal(made[0].o.focusable, false);
    setup.windowClosed();
    assert.ok(made.every((w) => w.destroyed));
  });
});

describe('what the pages start from', () => {
  it('a computer that is set up: its own choices, and nothing secret', () => {
    const { setup } = load();
    const s = setup.state();
    assert.deepEqual(s, {
      first: false, roles: { print: true, display: true }, name: 'Check-in desk', suggestedName: '', signedIn: 'in',
      printerName: 'D450', checkinUrl: 'https://awana.kvbchurch.org/checkin', screen: 'lobby', castOn: false,
      screens: ['lobby', 'projector', 'journey', 'classroom'].map((id) => ({ id, hours: { start: '16:00', end: '20:00' }, offAfterClub: id === 'classroom', offAt: id === 'classroom' ? '20:00' : '20:15' })),
      monitors: [{ id: 1, n: 1, label: 'Desk', size: '1920 x 1080', primary: true }, { id: 7, n: 2, label: 'Lobby TV', size: '1920 x 1080', primary: false }],
      monitorId: 7, monitorGone: false, hours: { start: '16:00', end: '20:00' }, offAfterClub: false, offAt: '20:15', launchOnBoot: true,
    });
    assert.ok(!JSON.stringify(s).includes('a-secret'));
  });
  it('a screen says what it comes with: exactly what choosing it sets', () => {
    for (const { id, hours, offAfterClub, offAt } of load().setup.state().screens) {
      const set = settingsForScreen({ screen: id === 'lobby' ? 'journey' : 'lobby' }, id);
      assert.deepEqual([set.hours, set.shutdown.enabled, set.shutdown.at], [hours, offAfterClub, offAt], id);
    }
  });
  it('when it goes off: the time that is set, or the one a yes would set', () => {
    const pc = load();
    const at = (settings) => { pc.settings = normalizeSettings({ screen: 'lobby', ...settings }); return pc.setup.state().offAt; };
    const late = { start: '16:00', end: '21:00' };
    assert.equal(at({ hours: late, shutdown: { enabled: false, at: '20:15' } }), '21:15');
    assert.equal(at({ hours: late, shutdown: { enabled: true, at: '21:40' } }), '21:40');
    assert.equal(at({ hours: late, shutdown: { enabled: true, at: '20:15' } }), '20:15', 'what an older version left is said as it is');
  });
  it('a new computer: nothing is chosen, and the passphrase is still to be typed', () => {
    const s = load(NEW).setup.state();
    assert.equal(s.first, true);
    assert.equal(s.printerName, '');
    assert.equal(s.signedIn, 'out');
    assert.equal(s.checkinUrl, 'https://awana.kvbchurch.org/checkin');
    assert.equal(s.monitorId, null);
  });
  it('a TV that is not there is said, and Cast keeps the screen that comes back after it', () => {
    const gone = load({ monitor: { id: 99, label: 'Old TV', bounds: { x: 5, y: 5, width: 5, height: 5 } } }).setup.state();
    assert.equal(gone.monitorId, null);
    assert.equal(gone.monitorGone, true);
    const cast = load({ screenId: 'cast' }).setup.state();
    assert.equal(cast.castOn, true);
    assert.equal(cast.screen, 'projector');
  });
  it('a computer whose TV job is off, but that last had Cast, is not told that Cast is on the TV', () => {
    const off = load({ screenId: 'cast', roles: { print: true, display: false } }).setup.state();
    assert.equal(off.castOn, false);
    assert.equal(off.screen, 'projector', 'a screen that can be chosen, and never Cast');
  });
  it('the printers: the label printer first, marked, and never one picked quietly', async () => {
    const list = await load(NEW).setup.printers();
    assert.deepEqual(list.map((p) => p.name), ['D450', 'HP LaserJet 400', 'Fax']);
    assert.ok(list.every((p) => p.chosen === false));
    assert.equal(list[0].likely, true);
  });
});

// The whole way: these setup pages, main.js's own applyRoles and the real display.js on a stand-in Electron.
describe('the TV job is turned on again on a computer whose TV last showed Cast', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const applyRoles = main.slice(main.indexOf('async function applyRoles('), main.indexOf('\n}\n', main.indexOf('async function applyRoles(')) + 2);
  const ERRORS = ['uncaughtException', 'unhandledRejection'];
  let w = null;
  let before = null;
  function computer({ setupDone = true, castReturn = 'projector', print = true } = {}) {
    before = ERRORS.map((e) => [e, new Set(process.listeners(e))]);
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: at('2026-11-12T17:00:00') });   // no club: nothing but a person ends Cast
    const casts = [];
    w = world({ state: { settings: { screen: 'cast', hours: { start: '16:00', end: '20:00' } }, castReturn }, opts: { onCast: (on) => casts.push(on) } });
    const pc = load({ roles: { print, display: false, setupDone, name: setupDone ? 'Lobby' : '' }, display: w.display });
    const ctx = vm.createContext({
      roles: pc.roles, rolesStore: { writeRoles: (_, next) => next }, app: { getPath: () => '', relaunch: () => { pc.relaunched = true; }, quit() {} }, console: { log() {} }, printRoleStarted: true, corner: { start() {} },
      display: w.display, refreshTray() {}, deviceSync: null, setTimeout: (f) => f(), process: { argv: [] },
    });
    vm.runInContext(applyRoles, ctx);
    pc.apply = async (next, how) => { const r = await ctx.applyRoles(next, how); pc.roles = ctx.roles; return r; };
    return Object.assign(pc, { casts, shows: () => (w.tv() ? new URL(w.tv().webContents.url).pathname : null) });
  }
  const PAGE = { projector: '/lobby/countdown.html', journey: '/journey/', lobby: '/lobby/' };
  const isOn = (pc, id) => assert.ok(pc.shows() && pc.shows().startsWith(PAGE[id]), `${id}: ${pc.shows()}`);
  afterEach(() => {
    if (w) w.display.stop();
    w = null;
    mock.timers.reset();
    for (const [e, was] of before) for (const f of process.listeners(e)) if (!was.has(f)) process.removeListener(e, f);
  });

  it('Done: the screen before Cast comes up, not Cast, and then another one can be chosen', async () => {
    const pc = computer();
    const r = await pc.setup.save({ print: true, display: true });
    assert.deepEqual([r.ok, r.state.castOn, r.state.screen], [true, false, 'projector']);
    isOn(pc, 'projector');
    assert.equal(w.window('Cast control'), undefined, 'no controls for a Cast that is over');
    assert.ok(!pc.casts.includes(true));
    const chosen = await pc.setup.save({ screen: 'journey' });
    assert.deepEqual([chosen.ok, chosen.state.screen, w.saved().settings.screen], [true, 'journey', 'journey']);
    isOn(pc, 'journey');
  });

  it('a computer that Windows started shows it now too, not at the next club', async () => {
    const pc = computer({ castReturn: 'journey' });   // nobody opened this app by hand: display-world's quietStart
    await pc.setup.save({ print: true, display: true });
    isOn(pc, 'journey');
  });

  it('Finish, the first time: the screen that the person picked comes up', async () => {
    const pc = computer({ setupDone: false });
    assert.deepEqual([pc.setup.state().castOn, pc.setup.state().screen], [false, 'projector']);
    const r = await pc.setup.finish({ print: true, printerName: 'D450', display: true, name: 'Lobby', screen: 'journey', hours: { start: '16:00', end: '20:00' }, offAfterClub: false });
    assert.equal(r.ok, true);
    isOn(pc, 'journey');
    assert.equal(w.saved().settings.screen, 'journey');
  });

  it('a screen nobody knows any more is the lobby, and so it is after the app closed and opened again', async () => {
    const pc = computer({ castReturn: null });
    await pc.setup.save({ print: false, display: true });
    assert.equal(pc.relaunched, true);
    assert.equal(w.display.isRunning(), false);
    assert.equal(w.saved().settings.screen, 'lobby');
    w.display.start({ firstRun: true });   // opened again by a person, not by Windows
    isOn(pc, 'lobby');
  });

  it('while the TV job is on, Cast is on: no screen is taken, and nothing else ends it', async () => {
    const pc = computer();
    pc.roles.display = true;
    w.display.start();
    assert.equal(pc.setup.state().castOn, true);
    assert.deepEqual([(await pc.setup.save({ screen: 'journey' })).say, w.saved().settings.screen], [pc.SAY.castOn, 'cast']);
    await pc.setup.save({ name: 'Lobby TV' });
    w.display.forgetCast();
    assert.equal(w.saved().settings.screen, 'cast');
  });
});

describe('"Signed in" before anybody types', () => {
  it('only when every part of it is known to be in', () => {
    const { signedInWord } = load().mod;
    const word = (tags, app, prints = true, history = 'ready') => signedInWord({ tags, app }, prints, history);
    assert.equal(word('in', 'in'), 'in');
    assert.equal(word('in', 'in', true, 'none'), 'in', 'a church without a history key has nothing to open');
    assert.equal(word('in', 'in', true, 'locked'), 'not known');
    for (const [tags, app] of [['out', 'in'], ['in', 'out'], ['out', 'out'], ['not known', 'out']]) assert.equal(word(tags, app), 'out', `${tags} ${app}`);
    assert.equal(word('not known', 'in'), 'not known');
    assert.equal(word('in', 'not known'), 'not known');
    // A TV computer has no tags to sign in for.
    assert.deepEqual([word('out', 'in', false, 'locked'), word('in', 'out', false), word('in', 'not known', false)], ['in', 'out', 'not known']);
  });
});

describe('signing in', () => {
  it('"Signed in" only when the app and the part that prints are in, and the history key is open', async () => {
    const good = load();
    assert.deepEqual(await good.setup.signIn(PASS), { ok: true, say: 'Signed in.' });
    assert.deepEqual(good.passes, [['app', PASS], ['tags', PASS], ['history', PASS]]);
    assert.deepEqual(good.names(), ['signed in']);
    for (const [how, say] of [
      [{ tagsIn: 'unreachable' }, /right, but the part that prints is not signed in/],
      [{ tagsIn: 'not-started' }, /part that prints is not running/],
      [{ historyIn: 'unreachable' }, /Name tags can come in now\. One more part did not open/],
    ]) {
      const r = await load(how).setup.signIn(PASS);
      assert.equal(r.ok, false);
      assert.match(r.say, say);
    }
  });
  it('a church with no history key yet, and a computer that only runs a TV, are simply signed in', async () => {
    assert.equal((await load({ historyIn: 'no-history-key' }).setup.signIn(PASS)).ok, true);
    const tv = load({ roles: { print: false } });
    assert.deepEqual(await tv.setup.signIn(PASS), { ok: true, say: 'Signed in.' });
    assert.deepEqual(tv.passes.map(([who]) => who), ['app']);
  });
  it('a typed passphrase is always used, also on a computer that looks signed in', async () => {
    const pc = load();
    assert.equal(pc.setup.state().signedIn, 'in');
    const r = await pc.setup.signIn('not-it');
    assert.deepEqual(r, { ok: false, say: 'That is not the passphrase. 2 tries left.' });
    assert.deepEqual(pc.passes, [['app', 'not-it']]); // one try is one try: the part that prints is not asked too
  });
  it('each way it can fail has plain words, and never the error\'s own', async () => {
    for (const reason of ['wrong', 'locked', 'unreachable', 'keep', 'not-set-up', 'rejected', undefined]) {
      const r = await load({ appIn: { ok: false, reason, error: 'HTTP 503 sync service (worker/README.md)' } }).setup.signIn(PASS);
      assert.equal(r.ok, false);
      assert.ok(r.say && !/HTTP|sync|worker/i.test(r.say), r.say);
    }
    const pc = load();
    for (const nothing of ['', '   ', null, undefined, {}, 7]) assert.deepEqual(await pc.setup.signIn(nothing), { ok: false, say: 'Type the passphrase first.' });
    assert.deepEqual(pc.passes, []);
  });
  it('two presses are one sign-in', async () => {
    const pc = load();
    const [a, b] = await Promise.all([pc.setup.signIn(PASS), pc.setup.signIn(PASS)]);
    assert.equal(a.ok, true);
    assert.equal(b.ok, false);
    assert.equal(pc.passes.filter(([who]) => who === 'app').length, 1);
    assert.equal((await pc.setup.signIn(PASS)).ok, true); // and the next one works again
  });
  it('the passphrase is nowhere: not in the state, not in an answer, not in the log', async () => {
    const pc = load(NEW);
    const said = [await pc.setup.signIn(PASS), pc.setup.state(), pc.log, pc.done, pc.config, pc.roles];
    assert.ok(!JSON.stringify(said).includes(PASS));
  });
});

describe('one page of a computer that is set up', () => {
  it('each page touches only what it is about', async () => {
    for (const [patch, done] of [
      [{ name: '  Front   desk ' }, ['roles', { print: true, display: true, name: 'Front desk', setupDone: true }, undefined]],
      [{ printerName: 'HP LaserJet 400' }, ['config', { printerName: 'HP LaserJet 400' }]],
      [{ checkinUrl: ' https://example.org/checkin ' }, ['config', { checkinUrl: 'https://example.org/checkin' }]],
      [{ screen: 'classroom' }, ['tv', { screen: 'classroom' }]],
      [{ monitorId: 1 }, ['tv', { monitorId: 1 }]],
      [{ hours: { start: '17:00', end: '20:30' } }, ['tv', { hours: { start: '17:00', end: '20:30' } }]],
      [{ offAfterClub: true }, ['tv', { offAfterClub: true }]],
      [{ launchOnBoot: false }, ['config', { launchOnBoot: false }]],
    ]) {
      const pc = load();
      const r = await pc.setup.save(patch);
      assert.equal(r.ok, true, JSON.stringify(patch));
      assert.equal(r.say, 'Saved.');
      assert.equal(r.restarts, false);
      assert.deepEqual(r.state, JSON.parse(JSON.stringify(pc.setup.state())));
      assert.deepEqual(JSON.parse(JSON.stringify(pc.done)), JSON.parse(JSON.stringify([done])), JSON.stringify(patch));
    }
  });
  it('anything else changes nothing, whoever sent it', async () => {
    for (const patch of [
      null, undefined, 'name', [], {}, { setupDone: false }, { syncSession: 'x' }, { name: 'A', printerName: 'D450' }, { print: false }, { print: 1, display: 1 },
      { name: '' }, { name: '   ' }, { name: { a: 1 } }, { printerName: 'No such printer' }, { printerName: '' }, { printerName: ['D450'] },
      { checkinUrl: 'file:///c:/windows' }, { checkinUrl: 'javascript:alert(1)' }, { checkinUrl: `https://a.org/${'x'.repeat(2000)}` }, { checkinUrl: 7 },
      { screen: 'cast' }, { screen: '../lobby' }, { monitorId: 3 }, { monitorId: '7' }, { hours: { start: '20:00', end: '17:00' } }, { hours: { start: '5 pm', end: '20:00' } },
      { hours: { start: '17:00', end: '20:00', more: 1 } }, { offAfterClub: 'yes' }, { launchOnBoot: 1 }, JSON.parse('{"__proto__":{"name":"x"}}'),
    ]) {
      const pc = load();
      const r = await pc.setup.save(patch);
      assert.equal(r.ok, false, JSON.stringify(patch));
      assert.ok(r.say, JSON.stringify(patch));
      assert.deepEqual(pc.done, [], JSON.stringify(patch));
    }
  });
  it('both jobs off is refused; the same jobs again does nothing', async () => {
    const pc = load();
    assert.match((await pc.setup.save({ print: false, display: false })).say, /at least one/);
    assert.equal((await pc.setup.save({ print: true, display: true })).ok, true);
    assert.deepEqual(pc.done, []);
  });
  it('printing off asks first, says the app opens again by itself, and never cuts a tag off', async () => {
    const yes = load();
    const r = await yes.setup.save({ print: false, display: true });
    assert.deepEqual([r.ok, r.restarts], [true, true]);
    assert.match(r.say, /opens again by itself/);
    assert.match(yes.done[0][1].detail, /opens again by itself/);
    assert.deepEqual(yes.names(), ['ask', 'roles']);

    const no = load({ answer: false });
    const kept = await no.setup.save({ print: false, display: true });
    assert.deepEqual([kept.ok, kept.say, kept.restarts, kept.state.roles], [true, 'Nothing was changed.', false, { print: true, display: true }]);
    assert.deepEqual(no.names(), ['ask']);

    const busy = load();
    busy.printing = true;
    assert.match((await busy.setup.save({ print: false, display: true })).say, /printing right now/);
    assert.deepEqual(busy.done, []);

    const started = load(); // a tag that starts while the question is up
    started.whileAsked = () => { started.printing = true; };
    assert.match((await started.setup.save({ print: false, display: true })).say, /printing right now/);
    assert.deepEqual(started.names(), ['ask']);
  });
  it('Cast on the TV is left alone', async () => {
    const pc = load({ screenId: 'cast' });
    const r = await pc.setup.save({ screen: 'lobby' });
    assert.equal(r.ok, false);
    assert.match(r.say, /Cast is on the TV now/);
    assert.deepEqual(pc.done, []);
  });
  it('two quick changes are both saved, and a disk that says no is a plain sentence', async () => {
    const pc = load();
    const both = await Promise.all([pc.setup.save({ offAfterClub: true }), pc.setup.save({ launchOnBoot: false })]);
    assert.deepEqual(both.map((r) => r.ok), [true, true]);
    pc.applyFails = true;
    const r = await pc.setup.save({ name: 'Front desk' });
    assert.deepEqual([r.ok, r.say], [false, 'It could not be saved. Try again.']);
    assert.ok(!pc.log.join().includes('someone'));
    assert.equal((await pc.setup.save({ offAfterClub: false })).ok, true);
  });
  it('a computer that is not set up yet has no single page', async () => {
    const pc = load(NEW);
    assert.equal((await pc.setup.save({ name: 'Front desk' })).ok, false);
    assert.deepEqual(pc.done, []);
  });
});

describe('the first time', () => {
  const all = { print: true, display: true, name: 'Check-in desk', printerName: 'D450', checkinUrl: '', screen: 'lobby', monitorId: 7, hours: { start: '16:00', end: '20:00' }, offAfterClub: false, launchOnBoot: true };

  it('everything at once, and the passphrase typed before signs the part that prints in', async () => {
    const pc = load(NEW);
    assert.deepEqual(await pc.setup.signIn(PASS), { ok: true, say: 'That is the right passphrase.' });
    assert.equal(pc.setup.state().signedIn, 'in');
    assert.deepEqual(pc.passes, [['app', PASS]]); // it does not run yet
    assert.deepEqual(await pc.setup.finish(all), { ok: true, say: 'This computer is set up.' });
    assert.deepEqual(pc.passes, [['app', PASS], ['tags', PASS], ['history', PASS]]);
    assert.deepEqual(pc.names(), ['config', 'tv', 'roles', 'signed in']);
    assert.deepEqual(pc.done[0][1], { launchOnBoot: true, printerName: 'D450', checkinUrl: 'https://awana.kvbchurch.org/checkin' });
    assert.deepEqual(pc.done[1][1], { screen: 'lobby', hours: { start: '16:00', end: '20:00' }, monitorId: 7, offAfterClub: false });
    assert.deepEqual(pc.done[2].slice(1), [{ print: true, display: true, name: 'Check-in desk', setupDone: true }, { fromWizard: true }]);
  });
  it('without a passphrase it says that no tag can print, and when only one part is in it says that', async () => {
    assert.match((await load(NEW).setup.finish(all)).say, /Name tags cannot print until someone types the church passphrase/);
    assert.deepEqual(await load(NEW).setup.finish({ ...all, print: false }), { ok: true, say: 'This computer is set up.' });
    for (const [how, say] of [[{ tagsIn: 'unreachable' }, /the part that prints is not signed in yet/], [{ historyIn: 'refused' }, /One more part did not open/]]) {
      const pc = load({ ...NEW, ...how });
      await pc.setup.signIn(PASS);
      const r = await pc.setup.finish(all);
      assert.equal(r.ok, true); // it IS set up
      assert.match(r.say, say);
    }
  });
  it('a wrong choice is said, and nothing is saved', async () => {
    for (const [bad, say] of [
      [{ print: false, display: false }, /at least one/], [{ print: 'yes', display: 1 }, /at least one/],
      [{ printerName: '' }, /Choose the label printer/], [{ printerName: 'No such printer' }, /does not know that printer/],
      [{ checkinUrl: 'file:///x' }, /not a web address/], [{ hours: { start: '20:00', end: '16:00' } }, /later than the start/],
    ]) {
      const pc = load(NEW);
      const r = await pc.setup.finish({ ...all, ...bad });
      assert.equal(r.ok, false, JSON.stringify(bad));
      assert.match(r.say, say);
      assert.deepEqual(pc.done, [], JSON.stringify(bad));
    }
    for (const nothing of [null, undefined, 'x', []]) assert.equal((await load(NEW).setup.finish(nothing)).ok, false);
  });
  it('only the first time, and only once', async () => {
    const done = load();
    assert.equal((await done.setup.finish(all)).ok, false);
    assert.deepEqual(done.done, []);
    const pc = load(NEW);
    const twice = await Promise.all([pc.setup.finish(all), pc.setup.finish(all)]);
    assert.deepEqual(twice.map((r) => r.ok), [true, false]);
    assert.equal(pc.names().filter((n) => n === 'roles').length, 1);
  });
  it('the passphrase is forgotten when the window closes, also when the sign-in answers after that', async () => {
    const pc = load(NEW);
    await pc.setup.signIn(PASS);
    pc.setup.windowClosed();
    assert.equal(pc.setup.state().signedIn, 'out');
    const late = pc.setup.signIn(PASS);
    pc.setup.windowClosed();
    await late;
    assert.equal(pc.setup.state().signedIn, 'out');
    assert.match((await pc.setup.finish(all)).say, /cannot print until someone types/);
    assert.ok(!pc.passes.some(([who]) => who === 'tags'));
  });
  it('and when setup is over', async () => {
    const pc = load(NEW);
    await pc.setup.signIn(PASS);
    await pc.setup.finish(all);
    pc.roles.setupDone = false; // as if it began again: nothing is left of the passphrase
    assert.equal(pc.setup.state().signedIn, 'out');
  });
});

describe('the words', () => {
  it('are plain: no dashes, no technical words, one or two short sentences', () => {
    for (const [key, say] of Object.entries(load().SAY)) {
      assert.ok(!/[\u2013\u2014]| - |\bserver\b|\bsync\b|\brole\b|\blocalhost\b|\blabels?\b(?! printer)/i.test(say), key);
      assert.match(say, /[.?]$|https:\/\/$/, key);
      assert.ok(say.length <= 125, `${key}: ${say.length}`);
    }
  });
});

// This check used to sit in site/test/checkin-words.test.mjs. It reads a file that belongs to the app,
// so after a way-back release the site job went red. Here it goes back with the app.
// (13.0.0: the words are the window's, static/window/words.js; the old setup.html is gone.)
describe('the window\'s passphrase words', () => {
  it('say who knows it and do not send a person to the settings page for it', () => {
    const fs = require('node:fs');
    const words = fs.readFileSync(path.join(__dirname, '..', 'static', 'window', 'words.js'), 'utf8');
    assert.ok(words.includes('Ask a director if you do not know it.'));
    assert.ok(!/can be found and changed from/.test(words));
  });
});
