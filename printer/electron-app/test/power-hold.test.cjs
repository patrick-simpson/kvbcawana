'use strict';
// A print computer stays awake in its club window and looks again after sleep (src/power-hold.js).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createPowerHold, afterResume } = require('../src/power-hold');

const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8').replace(/\r\n/g, '\n');

function fakeBlocker() {
  const b = { started: [], stopped: [], start(t) { b.started.push(t); return b.started.length; }, stop(id) { b.stopped.push(id); } };
  return b;
}

describe('the club-window hold', () => {
  it('holds once while wanted, and lets go when the window ends', () => {
    const b = fakeBlocker();
    let want = false;
    const h = createPowerHold({ blocker: b, wanted: () => want });
    h.update();
    assert.equal(h.holding(), false);
    want = true;
    h.update(); h.update(); h.update();
    assert.deepEqual(b.started, ['prevent-app-suspension']);
    assert.equal(h.holding(), true);
    want = false;
    h.update();
    assert.deepEqual(b.stopped, [1]);
    assert.equal(h.holding(), false);
  });

  it('a rule that throws counts as not wanted, and a blocker that throws never escapes', () => {
    const b = fakeBlocker();
    const h = createPowerHold({ blocker: b, wanted: () => { throw new Error('x'); } });
    assert.doesNotThrow(() => h.update());
    const bad = { start() { throw new Error('no'); }, stop() {} };
    const h2 = createPowerHold({ blocker: bad, wanted: () => true });
    assert.doesNotThrow(() => h2.update());
    assert.equal(h2.holding(), false);
  });
});

describe('after the computer wakes', () => {
  it('looks at the printer, opens the sockets and the sign-in again, and checks the hold', () => {
    const calls = [];
    afterResume({
      server: { afterWake: () => calls.push('server') },
      bell: { reopen: () => calls.push('bell') },
      station: () => calls.push('station'),
      askAgain: { woke: () => calls.push('ask again') },
      hold: { update: () => calls.push('hold') },
    });
    assert.deepEqual(calls, ['server', 'bell', 'station', 'ask again', 'hold']);
  });

  it('one step failing does not stop the rest, and missing parts are fine (a display-only computer)', () => {
    const calls = [];
    afterResume({ server: { afterWake: () => { throw new Error('x'); } }, bell: { reopen: () => calls.push('bell') }, station: () => calls.push('station') });
    assert.deepEqual(calls, ['bell', 'station']);
    assert.doesNotThrow(() => afterResume({ server: null, bell: null }));
  });

  it('the print server answers it: a fresh printer look, the socket reopened, the puller kicked', () => {
    const st = fs.readFileSync(path.join(__dirname, '..', '..', 'print-server', 'server', 'station.js'), 'utf8').replace(/\r\n/g, '\n');
    const fn = st.slice(st.indexOf('function afterWake()'), st.indexOf('/** Add nights from sealed history'));
    assert.match(fn, /\$spooler\.lookAgain\(true\);/);
    assert.match(fn, /checkPrinterWarnings\(\)/);
    assert.match(st, /cloudNudge = \(\) => \{ wake\.reopen\(\); stopPull\.kick\(\); \};/);
    assert.match(fs.readFileSync(path.join(__dirname, '..', '..', 'print-server', 'server.js'), 'utf8'), /afterWake: \$station\.afterWake, inStationWindow: \$station\.inStationWindow/);
  });

  it('main.js holds only for the print role in its window, and listens for resume', () => {
    assert.match(main, /wanted: \(\) => !!\(roles\.print && serverModule && typeof serverModule\.inStationWindow === 'function' && serverModule\.inStationWindow\(\)\)/);
    assert.match(main, /powerMonitor\.on\('resume', \(\) => powerHold\.afterResume\(\{/);
    assert.match(main, /server: roles\.print \? serverModule : null,/);
    // The second ask of src/ask-again.js: after sleep, after a bad answer, and when the window opens.
    assert.match(main, /ensureStation\(\)\.catch\(\(\) => \{\}\); \},\n      askAgain,/);
    assert.match(main, /refreshTray\(\); if \(askAgain\) askAgain\.heard\(\); \},/);
    assert.match(main, /opened: \(\) => askAgain\.windowOpened\(\),/);
  });
});
