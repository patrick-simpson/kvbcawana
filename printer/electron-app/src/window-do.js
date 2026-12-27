// What each button of the one window DOES (docs/rules/printer-app.md, "The window"). src/window-actions.js
// says which names there are and checks what arrives; this file does each of them, with the few functions
// main.js hands in. Electron-free (test/window-do.test.cjs).
//
//   do(name, value) -> { ok, say, page, card }
//     say         one sentence for the person, or '' where the window itself shows what happened
//     page, card  the window turns there, or '' to stay
//
//   - Every sentence is in SAY: short, plain and true. "Sent", never "printed": the app cannot see paper.
//   - What Windows, the print server or the printer answered is never handed on: only one of these sentences.
//   - A test tag goes out only from here, so only from a person's press, and only one at a time. When it went
//     to the printer, testTagSent() keeps the time (src/window-facts.js WIRING 6).
'use strict';

const { checkAction } = require('./window-actions');

const START_WAIT_MS = 6000;    // "Start printing": so long for a good start before the window says "Starting."
const RESTART_WAIT_MS = 30 * 1000;   // "Restart printing" is answered when it is over: a busy port is tried for 20 s

const SAY = Object.freeze({
  no: 'That did not work. Try again.',
  // name tags
  reprint: 'On the check-in page, tap +, then Reprint a name tag.',
  noAddress: 'The address of the check-in page does not look right. A director can change it here.',
  testSent: 'A test tag was sent to the printer.',
  testBad: 'The test tag did not go to the printer.',
  testUnsure: 'The app cannot tell if the test tag went out. Look at the printer.',
  testStarting: 'The part that prints is still starting. Try again in a minute.',
  testGoing: 'One moment. A test tag is on its way.',
  looked: 'OK.',
  running: 'The part that prints is running again.', // never that tags can print: the internet, a sign-in or the printer may still be missing
  runningAlready: 'That part of the app is running.',
  inTheWay: 'Another program is in the way. Answer the question on the screen.',
  notStarted: 'It did not start. Restart this computer.',
  tagFirst: 'A name tag is still printing, so nothing was restarted. Try again in a minute.',
  // the label printer: what came of "Fix it", by the outcome of print-server/printer-repair.js
  fixing: 'The app is fixing the printer already.',
  fixed: 'The printer is back.',
  'was-fine': 'Windows sees nothing wrong with the printer. Print a test tag to be sure.',
  'ready-labels-fail': 'The printer is connected, but tags do not come out. Is there a roll in it, and is it closed?',
  'still-offline': 'Still not connected. Turn the printer off and on, then try again.',
  'no-radio': 'This computer has no Bluetooth that the app can restart. Turn the printer off and on.',
  denied: 'Windows did not let the app restart Bluetooth. Turn the printer off and on.',
  'not-found': 'Windows does not know this printer any more. Choose the label printer again.',
  'not-bluetooth': 'This printer is not on Bluetooth. Check its cable, and that it is on.',
  'no-printer': 'No label printer is chosen yet.',
  'needs-setup': 'The quick fixes did not help. A director can set up the full reset here.',
  notFixed: 'That did not work. Turn the printer off and on, then try again.',
  resetReady: 'Done. The app can now fully reset the printer by itself.',
  resetNo: 'Windows was not given permission, so nothing changed.',
  resetBad: 'That did not work. It needs somebody who may change things on this computer.',
  // this computer
  looking: 'Looking again. This takes a few seconds.',
  newest: 'You have the newest version.',
  coming: 'A new version is on its way.',
  here: 'The new version is here. It goes in by itself in a minute.',
  noFeed: 'Could not look for a new version. Is the internet on?',
  noUpdates: 'This copy of the app does not get new versions by itself.',
  goingIn: 'The new version is going in. The app opens again by itself.',
  afterTag: 'A name tag is printing. The new version goes in right after it.',
  whenHere: 'The new version goes in as soon as it is here.',
  startsOn: 'The app now opens by itself when Windows starts.',
  startsOff: 'The app does not open by itself any more. Somebody has to open it before club.',
  startsNo: 'Only the installed app can do that.',
  // the TV
  hours: 'The TV follows its hours again.',
  castFirst: 'Cast is on the TV now. Stop Cast first, then choose the screen.',
  sameScreen: 'That screen is already chosen.',
  chooseTv: 'There is a card on every screen now. Click the one on the TV.',
  loadAgain: 'The screen is loading again.',
  nothingUp: 'Nothing is on the TV right now.',
  staysOn: 'OK. This computer stays on tonight.',
  notTurningOff: 'Nothing was about to turn this computer off.',
  castSignIn: 'Cast needs this computer signed in first.',
  castNotOn: 'Cast is not on right now.',
  controlsGone: 'The Cast controls are not open. Stop Cast, then start it again.',
  letGo: 'The visitor is disconnected. What is on the TV stays.',
});

/** Where the window turns for an answer that needs one page (a notice, the tray): home shows the rest. */
const PAGE_FOR = Object.freeze({ hello: 'setup', nojob: 'does', signedout: 'sign', castout: 'sign', unset: 'printer' });
const pageFor = (answerId) => (Object.hasOwn(PAGE_FOR, answerId) ? PAGE_FOR[answerId] : 'home');

/**
 * @param {{
 *   roles: () => any,                                    main.js `roles`
 *   printerName: () => string,                           config.json's printer, or ''
 *   openCheckin: () => boolean,                          the check-in page in the browser; false: no good address
 *   openSettingsPage: () => void, openLog: () => void,
 *   testTag: () => Promise<'sent' | 'bad' | 'starting' | 'unsure'>,   unsure: no answer in time
 *   testTagSent: () => void,
 *   fixPrinter: () => Promise<{ outcome?: string } | null>,   null: one is going on already
 *   lookedAtPrinter: () => void,
 *   printing: () => 'running' | 'starting' | 'failed',   the part that prints, right now
 *   startPrinting: () => Promise<'started' | 'in the way'>,   in the way: another program is, and the person is asked
 *   restartPrinting: () => Promise<'started' | 'in the way' | 'busy'>,   after the tag that prints; busy: one still does
 *   setUpFullReset: () => Promise<{ ok?: boolean, outcome?: string } | null>,
 *   lookAgain: () => void,
 *   update: () => any,                                   src/update-state.js's state
 *   canUpdate: () => boolean, lookForUpdate: () => Promise<void>, installUpdate: () => 'now' | 'after' | 'later',
 *   startWithWindows: (on: boolean) => boolean,          false: not the installed app
 *   display: () => any,                                  src/display/display.js
 *   appSignedIn: () => boolean,                          a sign-in Cast can use
 *   wait?: (ms: number) => Promise<void>, now?: () => number, log?: (m: string) => void,
 * }} deps
 */
function createWindowDo(deps) {
  const log = deps.log || (() => {});
  const now = deps.now || Date.now;
  const wait = deps.wait || ((ms) => new Promise((r) => { setTimeout(r, ms); }));
  const done = (say = '', page = '', card = '') => ({ ok: true, say, page, card });
  const no = (say = '', page = '', card = '') => ({ ok: false, say, page, card });
  const onCast = () => deps.display().info().settings.screen === 'cast';
  let testing = false;

  /** The part that prints was started: its word once it is up or has failed, or 'starting' when the time is over. */
  const cameUp = async (ms) => {
    for (const end = now() + ms; now() < end && deps.printing() === 'starting';) await wait(250);
    return deps.printing();
  };

  const openCheckin = (say) => (deps.openCheckin() ? done(say) : no(SAY.noAddress, 'owner'));

  const DO = {
    'open-checkin': () => openCheckin(''),
    'print-missing-tag': () => openCheckin(SAY.reprint),
    'print-test-tag': async () => {
      if (!deps.printerName()) return no(SAY['no-printer'], 'printer');
      if (testing) return no(SAY.testGoing);
      testing = true;
      try {
        const went = await deps.testTag();
        if (went === 'sent') { deps.testTagSent(); return done(SAY.testSent); }
        return no({ starting: SAY.testStarting, unsure: SAY.testUnsure }[went] || SAY.testBad);
      } finally { testing = false; }
    },
    'fix-printer': async () => {
      const r = await deps.fixPrinter();
      if (!r) return no(SAY.fixing);
      const word = String(r.outcome || '');
      if (word === 'fixed' || word === 'was-fine') return done(SAY[word]);
      if (word === 'not-found' || word === 'no-printer') return no(SAY[word], 'printer');
      if (word === 'needs-setup') return no(SAY[word], 'owner');
      return no(['ready-labels-fail', 'still-offline', 'no-radio', 'denied', 'not-bluetooth'].includes(word) ? SAY[word] : SAY.notFixed);
    },
    'looked-at-printer': () => { deps.lookedAtPrinter(); return done(); },
    'start-printing': async () => {
      if (deps.printing() === 'running') return done(SAY.runningAlready);
      if (await deps.startPrinting() === 'in the way') return no(SAY.inTheWay);
      const word = await cameUp(START_WAIT_MS);
      return word === 'running' ? done(SAY.running) : word === 'starting' ? done() : no(SAY.notStarted);
    },
    'restart-printing': async () => {
      const how = await deps.restartPrinting();
      if (how === 'busy') return no(SAY.tagFirst);
      if (how === 'in the way') return no(SAY.inTheWay);
      const word = await cameUp(RESTART_WAIT_MS);
      return word === 'running' ? done(SAY.running) : no(word === 'starting' ? SAY.testStarting : SAY.notStarted);
    },
    'allow-full-reset': async () => {
      const r = await deps.setUpFullReset();
      if (r && r.ok) return done(SAY.resetReady);
      return no(r && r.outcome === 'declined' ? SAY.resetNo : SAY.resetBad);
    },

    'sign-in': () => done('', 'sign'),
    'set-up': () => {
      const roles = deps.roles();
      if (roles.setupDone === true && !roles.print && !roles.display) return done('', 'does');
      return done('', roles.setupDone === true && roles.print === true && !deps.printerName() ? 'printer' : 'setup');
    },
    'look-again': () => { deps.lookAgain(); return done(SAY.looking); },
    'install-update': () => done({ now: SAY.goingIn, after: SAY.afterTag }[deps.installUpdate()] || SAY.whenHere),
    'look-for-update': async () => {
      if (!deps.canUpdate()) return no(SAY.noUpdates);
      if (deps.update().downloaded) return done(SAY.here);
      if (!deps.update().available) await deps.lookForUpdate();
      const u = deps.update();
      if (u.downloaded) return done(SAY.here);
      return u.available ? done(SAY.coming) : u.upToDate ? done(SAY.newest) : no(SAY.noFeed);
    },
    'open-log': () => { deps.openLog(); return done(); },
    'open-settings-page': () => { deps.openSettingsPage(); return done(); },
    'start-with-windows': (value) => (deps.startWithWindows(value === 'on') ? done(value === 'on' ? SAY.startsOn : SAY.startsOff) : no(SAY.startsNo)),

    'show-paper-way': () => done('', 'help', 'paper'),
    'show-help': (value) => done('', 'help', value),

    'show-screen': () => { deps.display().requestShow(); return done(); },
    'hide-screen': () => { deps.display().hideScreen(); return done(); },
    'follow-hours': () => { deps.display().followHours(); return done(SAY.hours); },
    'choose-screen': (value) => {
      if (onCast()) return no(SAY.castFirst);
      if (deps.display().info().settings.screen === value) return done(SAY.sameScreen);
      deps.display().configure({ screen: value });
      return done();
    },
    'choose-tv': () => { deps.display().openChooser(); return done(SAY.chooseTv); },
    'reload-screen': () => (deps.display().reloadScreen() ? done(SAY.loadAgain) : no(SAY.nothingUp)),
    'keep-computer-on': () => (deps.display().cancelShutdown() ? done(SAY.staysOn) : no(SAY.notTurningOff)),
    'open-screen-settings': () => { deps.display().openConfigurator(); return done(); },
    'start-cast': () => {
      if (!deps.appSignedIn()) return no(SAY.castSignIn, 'sign');
      deps.display().castOn();
      return done();
    },
    'stop-cast': () => { deps.display().castOff(); return done(); },
    'open-cast-controls': () => {
      if (!onCast()) return no(SAY.castNotOn);
      return deps.display().openCastControls() ? done() : no(SAY.controlsGone);
    },
    'clear-cast': async () => {
      if (!onCast()) return no(SAY.castNotOn);
      await deps.display().askCastReset();
      return done();
    },
    'disconnect-visitor': () => {
      if (!onCast()) return no(SAY.castNotOn);
      deps.display().castKick();
      return done(SAY.letGo);
    },
  };

  return {
    /** What came from the window. Never throws, and never hands on a fault's own text. */
    async do(name, value) {
      const asked = checkAction(name, value, deps.roles());
      if (!asked.ok) { log('[window] refused something that is no action here'); return no(SAY.no); }
      const action = asked.name;
      try { return await DO[action](asked.value); } catch (e) {
        log(`[window] ${action} failed: ${(e && (e.code || e.name)) || 'fault'}`);
        return no(SAY.no);
      }
    },
    names: Object.keys(DO),
  };
}

module.exports = { createWindowDo, pageFor, SAY };
