'use strict';
// What each button of the one window does (src/window-do.js), with stand-ins for all of main.js. Nothing
// here starts a server, asks the network or prints.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createWindowDo, pageFor, SAY } = require('../src/window-do');
const { ACTIONS, PAGES } = require('../src/window-actions');
const { STATES } = require('../src/answer');
const { NOTICES } = require('../src/notices');
const help = require('../static/help.json');

const BOTH = { setupDone: true, print: true, display: true };

function world(over = {}) {
  const w = { calls: [], roles: BOTH, printerName: 'D450', address: true, tag: 'sent', fix: { outcome: 'fixed' }, printing: ['failed', 'starting', 'running'], start: 'started', restart: 'started', reset: { ok: true }, u: {}, feed: {}, canUpdate: true, installed: true, screen: 'lobby', up: true, shutdown: true, signedIn: true, desk: true, t: 0, install: 'now' };
  Object.assign(w, over);
  const call = (name, value) => (...args) => { w.calls.push(args.length ? [name, ...args] : name); return typeof value === 'function' ? value() : value; };
  const words = [...w.printing];
  w.act = createWindowDo({
    roles: () => w.roles,
    printerName: () => w.printerName,
    openCheckin: call('checkin', () => w.address),
    openSettingsPage: call('settings'), openLog: call('log'),
    testTag: call('testTag', () => (w.tag instanceof Error ? Promise.reject(w.tag) : Promise.resolve(w.tag))),
    testTagSent: call('testTagSent'),
    fixPrinter: call('fix', () => Promise.resolve(w.fix)),
    lookedAtPrinter: call('looked'),
    printing: () => (words.length > 1 ? words.shift() : words[0]),
    startPrinting: call('start', () => Promise.resolve(w.start)),
    restartPrinting: call('restart', () => Promise.resolve(w.restart)),
    setUpFullReset: call('reset', () => Promise.resolve(w.reset)),
    lookAgain: call('lookAgain'),
    update: () => w.u,
    canUpdate: () => w.canUpdate, lookForUpdate: call('lookForUpdate', () => { w.u = w.feed; return Promise.resolve(); }), installUpdate: call('install', () => w.install),
    startWithWindows: call('startWithWindows', () => w.installed),
    display: () => ({
      info: () => ({ settings: { screen: w.screen } }), requestShow: call('show'), hideScreen: call('hide'), followHours: call('follow'),
      configure: call('configure'), openChooser: call('chooser'), reloadScreen: call('reload', () => w.up), cancelShutdown: call('cancel', () => w.shutdown),
      openConfigurator: call('configurator'), castOn: call('castOn'), castOff: call('castOff'), openCastControls: call('desk', () => w.desk),
      askCastReset: call('askReset', () => Promise.resolve(true)), castKick: call('kick'),
    }),
    appSignedIn: () => w.signedIn,
    wait: (ms) => { w.t += ms; return Promise.resolve(); }, now: () => w.t,
    log: (m) => w.calls.push(['log', m]),
  });
  return w;
}
const press = async (over, name, value) => { const w = world(over); return { w, r: await w.act.do(name, value) }; };

describe('every button does something', () => {
  it('each name of src/window-actions.js is done here, and nothing else is', () => {
    assert.deepEqual([...world().act.names].sort(), Object.keys(ACTIONS).sort());
  });

  it('what it asks of the TV is what src/display/display.js really hands out', () => {
    const read = (rel) => require('fs').readFileSync(require('path').join(__dirname, '..', rel), 'utf8');
    const display = read('src/display/display.js');
    const handedOut = display.slice(display.lastIndexOf('return {'));
    const asked = new Set([...read('src/window-do.js').matchAll(/deps\.display\(\)\.(\w+)\(/g)].map((m) => m[1]));
    assert.ok(asked.size >= 12, [...asked].join());
    for (const name of asked) assert.match(handedOut, new RegExp(`\\b${name}\\b`), name);
  });

  it('each one answers with a sentence or a page of the window, whatever happens', async () => {
    for (const [name, a] of Object.entries(ACTIONS)) {
      for (const value of a.values || [undefined]) {
        const { r } = await press({}, name, value);
        assert.deepEqual(Object.keys(r).sort(), ['card', 'ok', 'page', 'say'], name);
        assert.equal(typeof r.say, 'string', name);
        assert.ok(r.page === '' || PAGES.includes(r.page), `${name} ${r.page}`);
        if (r.card) assert.ok(r.card === 'paper' || help.problems.some((p) => p.id === r.card), r.card);
      }
    }
  });

  it('a name that is no action, a wrong value, or a job this computer does not have: nothing is done', async () => {
    for (const [over, name, value] of [
      [{}, 'printTestTag'], [{}, 'constructor'], [{}, 'open-log', 'C:\\x'], [{}, 'choose-screen', 'https://x'],
      [{ roles: { setupDone: true, print: false, display: true } }, 'print-test-tag'],
      [{ roles: { setupDone: true, print: true, display: false } }, 'start-cast'],
    ]) {
      const { w, r } = await press(over, name, value);
      assert.equal(r.ok, false, name);
      assert.deepEqual(w.calls.filter((c) => c[0] !== 'log'), [], name);
    }
  });

  it('a fault is a plain sentence, and its own text goes nowhere', async () => {
    const { w, r } = await press({ tag: Object.assign(new Error('EACCES C:\\Users\\someone'), { code: 'EACCES' }) }, 'print-test-tag');
    assert.deepEqual(r, { ok: false, say: SAY.no, page: '', card: '' });
    assert.doesNotMatch(JSON.stringify(w.calls), /someone/);
  });
});

describe('name tags', () => {
  it('a test tag that went out keeps its time; one that did not, does not', async () => {
    const good = await press({}, 'print-test-tag');
    assert.deepEqual([good.r.ok, good.r.say], [true, 'A test tag was sent to the printer.']);
    assert.ok(good.w.calls.includes('testTagSent'));
    for (const tag of ['bad', 'starting', 'unsure']) {
      const { w, r } = await press({ tag }, 'print-test-tag');
      assert.equal(r.ok, false);
      assert.ok(!w.calls.includes('testTagSent'), tag);
      assert.equal(r.say, { bad: SAY.testBad, starting: SAY.testStarting, unsure: SAY.testUnsure }[tag]);
    }
  });

  it('with no label printer chosen no test tag is sent: it says so and opens the page that chooses one', async () => {
    const { w, r } = await press({ printerName: '' }, 'print-test-tag');
    assert.deepEqual(r, { ok: false, say: 'No label printer is chosen yet.', page: 'printer', card: '' });
    assert.deepEqual(w.calls, []);
  });

  it('two quick presses are one test tag', async () => {
    const w = world();
    const [a, b] = await Promise.all([w.act.do('print-test-tag'), w.act.do('print-test-tag')]);
    assert.equal(w.calls.filter((c) => c === 'testTag').length, 1);
    assert.deepEqual([a.say, b.say], [SAY.testSent, SAY.testGoing]);
    assert.equal((await w.act.do('print-test-tag')).say, SAY.testSent, 'and the next one works again');
  });

  it('the check-in page opens; without a good address the person is taken to it', async () => {
    assert.deepEqual((await press({}, 'open-checkin')).r, { ok: true, say: '', page: '', card: '' });
    assert.equal((await press({}, 'print-missing-tag')).r.say, `On the check-in page, tap ${help.names.plus.text}, then ${help.names.reprintcard.text}.`);
    const { r } = await press({ address: false }, 'open-checkin');
    assert.deepEqual([r.ok, r.say, r.page], [false, SAY.noAddress, 'owner']);
  });

  it('Fix it says what came of it, for every outcome the repair has', async () => {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'print-server', 'printer-repair.js'), 'utf8');
    const outcomes = [...src.slice(src.indexOf('const OUTCOME_WORDS = {'), src.indexOf('};', src.indexOf('const OUTCOME_WORDS = {'))).matchAll(/^ {2}'?([\w-]+)'?: /gm)].map((m) => m[1]);
    assert.ok(outcomes.length >= 12, outcomes.join());
    for (const outcome of outcomes) {
      const { r } = await press({ fix: { outcome, message: 'raw' } }, 'fix-printer');
      assert.equal(r.ok, ['fixed', 'was-fine'].includes(outcome), outcome);
      assert.ok(r.say && r.say !== 'raw', outcome);
      assert.equal(r.page, { 'not-found': 'printer', 'no-printer': 'printer', 'needs-setup': 'owner' }[outcome] || '', outcome);
      if (!['not-windows', 'error'].includes(outcome)) assert.notEqual(r.say, SAY.notFixed, outcome);
    }
    assert.deepEqual((await press({ fix: null }, 'fix-printer')).r.say, SAY.fixing);
  });

  it('Start printing waits a moment and says how it went', async () => {
    assert.equal((await press({}, 'start-printing')).r.say, SAY.running);
    // The part runs; the internet, a sign-in or the printer may still be missing. Only the window's own answer says "Ready".
    assert.doesNotMatch(`${SAY.running} ${SAY.runningAlready} ${NOTICES.back.title}`, /can print/i);
    const already = await press({ printing: ['running'] }, 'start-printing');
    assert.deepEqual([already.r.say, already.w.calls], [SAY.runningAlready, []]);
    const slow = await press({ printing: ['failed', 'starting'] }, 'start-printing');
    assert.deepEqual([slow.r.ok, slow.r.say], [true, ''], 'the window itself says Starting');
    assert.ok(slow.w.t >= 6000 && slow.w.t < 7000, String(slow.w.t));
    assert.equal((await press({ printing: ['failed'] }, 'start-printing')).r.say, SAY.notStarted);
    assert.equal((await press({ start: 'in the way' }, 'start-printing')).r.say, SAY.inTheWay);
  });

  it('Restart printing is a restart, also of a part that runs, and says how it ended', async () => {
    const good = await press({ printing: ['starting', 'starting', 'running'] }, 'restart-printing');
    assert.deepEqual([good.w.calls, good.r.ok, good.r.say], [['restart'], true, 'The part that prints is running again.']);
    const bad = await press({ printing: ['starting', 'failed'] }, 'restart-printing');
    assert.deepEqual([bad.r.ok, bad.r.say], [false, SAY.notStarted]);
    const slow = await press({ printing: ['starting'] }, 'restart-printing');
    assert.deepEqual([slow.r.ok, slow.r.say], [false, SAY.testStarting]);
    assert.ok(slow.w.t >= 25000 && slow.w.t <= 31000, `a busy port is tried for 20 s: ${slow.w.t}`);
    const tag = await press({ restart: 'busy', printing: ['running'] }, 'restart-printing');
    assert.deepEqual([tag.r.ok, tag.r.say], [false, SAY.tagFirst], 'never "can print again" for a restart that was none');
    assert.equal((await press({ restart: 'in the way' }, 'restart-printing')).r.say, SAY.inTheWay);
  });

  it('the full reset: done, not allowed, or not worked', async () => {
    assert.equal((await press({}, 'allow-full-reset')).r.say, SAY.resetReady);
    assert.equal((await press({ reset: { ok: false, outcome: 'declined' } }, 'allow-full-reset')).r.say, SAY.resetNo);
    assert.equal((await press({ reset: null }, 'allow-full-reset')).r.say, SAY.resetBad);
  });
});

describe('this computer', () => {
  it('Look for a new version never says "newest" without an answer', async () => {
    const say = async (over) => (await press(over, 'look-for-update')).r.say;
    assert.equal(await say({ feed: { upToDate: true } }), 'You have the newest version.');
    assert.equal(await say({ feed: { upToDate: false } }), SAY.noFeed);
    assert.equal(await say({ feed: { available: '13.0.1' } }), SAY.coming);
    assert.equal(await say({ u: { downloaded: '13.0.1' } }), SAY.here);
    assert.equal(await say({ canUpdate: false }), SAY.noUpdates);
    const { w } = await press({ u: { available: '13.0.1', upToDate: false } }, 'look-for-update');
    assert.deepEqual(w.calls, [], 'one that is coming down already is not asked for again');
  });

  it('Put it in now: at once, after the tag that is printing, or when it is here', async () => {
    assert.equal((await press({}, 'install-update')).r.say, SAY.goingIn);
    assert.equal((await press({ install: 'after' }, 'install-update')).r.say, SAY.afterTag);
    assert.equal((await press({ install: 'later' }, 'install-update')).r.say, SAY.whenHere);
  });

  it('Set it up goes to the question that is open', async () => {
    const page = async (over) => (await press(over, 'set-up')).r.page;
    assert.equal(await page({ roles: { setupDone: false, print: false, display: false } }), 'setup');
    assert.equal(await page({ roles: { setupDone: true, print: false, display: false } }), 'does');
    assert.equal(await page({ printerName: '' }), 'printer');
    assert.equal(await page({}), 'setup');
    assert.equal(await page({ printerName: '', roles: { setupDone: true, print: false, display: true } }), 'setup');
  });

  it('Start with Windows says what it now does', async () => {
    const { w, r } = await press({}, 'start-with-windows', 'off');
    assert.deepEqual([w.calls, r.say], [[['startWithWindows', false]], SAY.startsOff]);
    assert.equal((await press({}, 'start-with-windows', 'on')).r.say, SAY.startsOn);
    assert.equal((await press({ installed: false }, 'start-with-windows', 'on')).r.ok, false);
  });

  it('help is a page of the window', async () => {
    assert.deepEqual((await press({}, 'show-paper-way')).r, { ok: true, say: '', page: 'help', card: 'paper' });
    assert.deepEqual((await press({}, 'show-help', 'internet')).r, { ok: true, say: '', page: 'help', card: 'internet' });
  });

  it('the page an answer needs is one of the window\'s, for every state there is', () => {
    for (const id of Object.keys(STATES)) assert.ok(PAGES.includes(pageFor(id)), id);
    assert.deepEqual(['hello', 'signedout', 'castout', 'unset', 'off', 'constructor', undefined].map(pageFor), ['setup', 'sign', 'sign', 'printer', 'home', 'home', 'home']);
  });
});

describe('the TV', () => {
  it('another screen, but never over Cast, and not the same one again', async () => {
    assert.deepEqual((await press({}, 'choose-screen', 'journey')).w.calls, [['configure', { screen: 'journey' }]]);
    const cast = await press({ screen: 'cast' }, 'choose-screen', 'journey');
    assert.deepEqual([cast.r.ok, cast.w.calls], [false, []]);
    assert.deepEqual((await press({}, 'choose-screen', 'lobby')).w.calls, []);
  });

  it('nothing on the TV, nothing to turn off: it says so', async () => {
    assert.equal((await press({ up: false }, 'reload-screen')).r.say, SAY.nothingUp);
    assert.equal((await press({ shutdown: false }, 'keep-computer-on')).r.ok, false);
    assert.equal((await press({}, 'keep-computer-on')).r.say, SAY.staysOn);
  });

  it('Cast needs a sign-in, and the rest of its buttons Cast itself', async () => {
    const out = await press({ signedIn: false }, 'start-cast');
    assert.deepEqual([out.r.ok, out.r.page, out.w.calls], [false, 'sign', []]);
    assert.deepEqual((await press({}, 'start-cast')).w.calls, ['castOn']);
    for (const name of ['clear-cast', 'disconnect-visitor', 'open-cast-controls']) {
      const { w, r } = await press({}, name);
      assert.deepEqual([r.say, w.calls], [SAY.castNotOn, []], name);
      assert.equal((await press({ screen: 'cast' }, name)).r.ok, true, name);
    }
    assert.equal((await press({ screen: 'cast', desk: false }, 'open-cast-controls')).r.say, SAY.controlsGone);
  });
});

describe('the words', () => {
  it('plain and short: no dash, no technical word, never "printed" for a tag that was sent', () => {
    for (const [key, say] of Object.entries(SAY)) {
      assert.ok(say.length <= 110, `${key}: ${say.length}`);
      assert.doesNotMatch(say, /[–—;!]| - |server|port\b|error|service|spool|token|session|https?:/i, key);
      assert.doesNotMatch(say, /printed/, key);
      assert.match(say, /[.?]$/, key);
    }
  });
});
