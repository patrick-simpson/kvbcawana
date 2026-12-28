// "Set up this computer" (docs/rules/printer-app.md, "Setup"): what answers the setup pages of the one
// window (static/window/, window.kvbc.setup). It has no window of its own since 13.0.0; src/app-window.js
// checks who asks, this file checks what is asked, as if a stranger sent it, and main.js does it.
//
//   state()          what this computer is now, for the pages to start from
//   printers()       Windows' printers, sorted (src/printer-pick.js). Nothing is picked here
//   signIn(pass)     the church passphrase: the app's own sign-in, the one of the part that prints, and the
//                    church's history key. ok only when all of them are in, and a clear word when not
//   identify()       a big number on every monitor for four seconds
//   save(patch)      ONE page of a computer that is set up: only what that page changed
//   finish(choices)  the first time: everything at once
//   windowClosed()   the passphrase is forgotten and the numbers go
//
// The passphrase: held in memory only, and only between a good sign-in of a computer that is not set up yet
// and its finish() (the part that prints does not run before that). Never written, never logged, never
// handed back to the page. Everything `say` holds is read by a person: plain, short, and true.
'use strict';

const { BrowserWindow, screen } = require('electron');
const path = require('path');
const { findDisplay } = require('./display/displays');
const { CHOOSABLE } = require('./display/screens');
const { DEFAULT_HOURS, offAfterHours, parseClock, settingsForScreen } = require('./display/settings');
const { CHECKIN_URL } = require('./config-store');
const { cleanName, checkRolesChange } = require('./roles');
const { isSafeExternalUrl } = require('./safe-url');
const { sortPrinters } = require('./printer-pick');

const IDENTIFY_MS = 4000;

const SAY = Object.freeze({
  saved: 'Saved.',
  notSaved: 'It could not be saved. Try again.',
  nothing: 'Nothing was changed.',
  oneJob: 'Choose at least one: name tags, a TV, or both.',
  printing: 'A name tag is printing right now. Try again when it is done.',
  restarts: 'Saved. The app closes now and opens again by itself.',
  noName: 'Type a name first.',
  printerGone: 'Windows does not know that printer any more. Look at the list again.',
  noPrinter: 'Choose the label printer first.',
  address: 'That is not a web address. It starts with https://',
  hours: 'The end has to be later than the start.',
  castOn: 'Cast is on the TV now. Stop Cast first, then choose the screen.',
  monitorGone: 'That TV is not connected any more. Look at the list again.',
  done: 'This computer is set up.',
  already: 'This computer is already set up.',
  // the sign-in
  empty: 'Type the passphrase first.',
  wait: 'One moment. The sign-in is still going.',
  right: 'That is the right passphrase.',
  signedIn: 'Signed in.',
  wrong: 'That is not the passphrase.',
  locked: 'Too many wrong tries. Wait 15 minutes, then try again.',
  unreachable: 'Could not reach the check-in website, where this computer signs in. Is the internet on?',
  keep: 'The passphrase is right, but this computer could not keep the sign-in. Tell a director.',
  failed: 'The sign-in did not work. Try again in a few minutes.',
  tagsOut: 'The passphrase is right, but the part that prints is not signed in yet. Try again in a minute.',
  tagsStopped: 'The passphrase is right, but the part that prints is not running. Press Start printing, then sign in again.',
  historyOut: 'Name tags can come in now. One more part did not open: type the passphrase again.',
  doneUnsigned: 'This computer is set up. Name tags cannot print until someone types the church passphrase.',
  doneTagsOut: 'This computer is set up, but the part that prints is not signed in yet. Type the church passphrase again.',
  doneHistoryOut: 'This computer is set up, and name tags can come in. One more part did not open: type the church passphrase again.',
});

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const keysOf = (v) => (isObject(v) ? Object.keys(v).sort().join() : '');
const text = (v, max) => (typeof v === 'string' && v.length <= max ? v.trim() : '');

/** Two good times of one day, the start before the end; else null. */
function goodHours(v) {
  if (keysOf(v) !== 'end,start') return null;
  const [start, end] = [parseClock(v.start), parseClock(v.end)];
  return start !== null && end !== null && start < end ? { start: v.start, end: v.end } : null;
}

/** Windows' own made-up names ("DESKTOP-4F2K9QL") tell nobody which computer it is. */
const suggestedName = (hostname) => (/^(desktop|laptop|win|pc)-[a-z0-9]+$/i.test(hostname) ? '' : cleanName(hostname));

/**
 * "Signed in" for the setup pages: only when every part of it is known to be in (src/window-facts.js `signIn`,
 * and on a computer that prints the history key: 'ready', 'locked' or 'none', the church has none yet).
 */
function signedInWord({ tags, app }, prints, history) {
  if (app === 'out' || (prints && tags === 'out')) return 'out';
  return app === 'in' && (!prints || (tags === 'in' && history !== 'locked')) ? 'in' : 'not known';
}

/** What a sign-in that did not work says, by the reason it gave. */
function refusal(r) {
  if (r.reason === 'wrong') return Number.isInteger(r.triesLeft) && r.triesLeft > 0 && r.triesLeft <= 3 ? `${SAY.wrong} ${r.triesLeft === 1 ? '1 try' : `${r.triesLeft} tries`} left.` : SAY.wrong;
  return { empty: SAY.empty, locked: SAY.locked, unreachable: SAY.unreachable, keep: SAY.keep }[r.reason] || SAY.failed;
}

/**
 * @param {{
 *   staticDir: string,
 *   roles: () => any,                                    main.js `roles`
 *   config: () => any,                                   config.json as it is on disk
 *   display: () => any,                                  src/display/display.js: info(), configure()
 *   signedIn: () => 'in' | 'out' | 'not known',          the facts' word (src/window-facts.js), both sign-ins together
 *   hostname: () => string,
 *   printers: () => Promise<Array<{ name: string }>>,    what Windows lists
 *   printing: () => boolean,                             a tag is printing now
 *   appSignIn: (passphrase: string) => Promise<any>,     src/sync-session.js signIn()
 *   printSignIn: (passphrase: string) => Promise<{ ok: boolean, reason?: string }>,   the part that prints
 *   openHistory: (passphrase: string) => Promise<{ ok: boolean, reason?: string }>,   the church's history key
 *   signedInNow: () => void,                             everything that waits for a sign-in tries again now
 *   applyRoles: (next: object, how?: object) => Promise<{ relaunch: boolean }>,
 *   saveConfig: (patch: object) => void,                 merged into config.json, and the running parts are told
 *   ask: (question: { message: string, detail: string, yes: string }) => Promise<boolean>,
 *   log?: (m: string) => void,
 * }} deps
 */
function createSetup(deps) {
  const log = deps.log || (() => {});
  let pending = '';        // the passphrase of a computer that is not set up yet
  let closings = 0;        // how often the window was closed: what was typed in one that is gone is not kept
  let signing = false;
  let queue = Promise.resolve();

  // ── numbers on the monitors ──
  const identifiers = [];
  let identifyTimer = null;
  function closeIdentifiers() {
    clearTimeout(identifyTimer);
    identifyTimer = null;
    while (identifiers.length) {
      const w = identifiers.pop();
      if (!w.isDestroyed()) w.destroy();
    }
  }

  /** A big number on every monitor for a few seconds, so "Monitor 2" means something. */
  function identify() {
    closeIdentifiers();
    screen.getAllDisplays().forEach((display, i) => {
      const wa = display.workArea;
      const size = 220;
      const w = new BrowserWindow({
        x: wa.x + Math.round((wa.width - size) / 2),
        y: wa.y + Math.round((wa.height - size) / 2),
        width: size, height: size,
        frame: false, resizable: false, movable: false, focusable: false, skipTaskbar: true,
        alwaysOnTop: true, show: false, transparent: false, backgroundColor: '#FAA41D',
        webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
      });
      identifiers.push(w);
      w.loadFile(path.join(deps.staticDir, 'identify.html'), { query: { n: String(i + 1) } });
      w.once('ready-to-show', () => { if (w.isDestroyed()) return; w.setAlwaysOnTop(true, 'screen-saver'); w.showInactive(); });
    });
    identifyTimer = setTimeout(closeIdentifiers, IDENTIFY_MS);
    identifyTimer.unref?.();
    return true;
  }

  function monitors() {
    const primary = screen.getPrimaryDisplay().id;
    return screen.getAllDisplays().map((d, i) => ({
      id: d.id,
      n: i + 1,
      label: d.label || `Monitor ${i + 1}`,
      size: `${d.size.width} x ${d.size.height}`,
      primary: d.id === primary,
    }));
  }

  // ── what this computer is now ──
  function state() {
    const roles = deps.roles();
    const cfg = deps.config() || {};
    const d = deps.display().info();
    // Cast is on only while the TV job is. A computer that had Cast when that job was turned off chooses a
    // screen like any other (display.js forgetCast).
    const lastCast = d.settings.screen === 'cast';
    const castOn = lastCast && roles.display === true;
    const here = findDisplay(screen.getAllDisplays(), d.monitor);
    const { shutdown } = d.settings;
    return {
      first: roles.setupDone !== true,
      roles: { print: roles.print === true, display: roles.display === true },
      name: roles.name || '',
      suggestedName: suggestedName(deps.hostname()),
      // Before the first finish the part that prints has no sign-in of its own yet: only a passphrase typed
      // now can give it one, whatever the app kept from an earlier try.
      signedIn: roles.setupDone === true ? deps.signedIn() : (pending ? 'in' : 'out'),
      printerName: cfg.printerName || '',
      checkinUrl: cfg.checkinUrl || CHECKIN_URL,
      // With Cast: the screen that comes back after it.
      screen: !lastCast ? d.settings.screen : CHOOSABLE.some((s) => s.id === d.castReturn) ? d.castReturn : 'lobby',
      castOn,
      // What a screen comes with when it is chosen (src/display/settings.js settingsForScreen()). `offAt` is when its computer
      // goes off, if it does; the page moves it when the hours that were picked end later (static/window/setup.js offAt).
      screens: CHOOSABLE.map(({ id, defaults }) => ({ id, hours: { ...(defaults ? defaults.hours : DEFAULT_HOURS) }, offAfterClub: Boolean(defaults), offAt: settingsForScreen(d.settings, id).shutdown.at })),
      monitors: monitors(),
      monitorId: here ? here.id : null,
      monitorGone: Boolean(d.monitor && !here),
      hours: { ...d.settings.hours },
      offAfterClub: shutdown.enabled === true,
      // The time that is set, or the one a yes would set now.
      offAt: (shutdown.enabled === true ? shutdown : offAfterHours({ ...d.settings, shutdown: { ...shutdown, enabled: true } }).shutdown).at,
      launchOnBoot: cfg.launchOnBoot !== false,
    };
  }

  const printers = async () => sortPrinters(await deps.printers(), (deps.config() || {}).printerName);

  // ── signing in ──
  /** The rest of a good sign-in on a computer that is set up: the part that prints, and the history key. */
  async function restOfSignIn(passphrase) {
    if (deps.roles().print !== true) { deps.signedInNow(); return { all: true }; }
    const tags = await deps.printSignIn(passphrase);
    const history = await deps.openHistory(passphrase);
    deps.signedInNow();
    if (!tags.ok) return { all: false, say: tags.reason === 'not-started' ? SAY.tagsStopped : SAY.tagsOut };
    // A church with no history key yet has nothing to open.
    if (!history.ok && history.reason !== 'no-history-key') return { all: false, say: SAY.historyOut };
    return { all: true };
  }

  /** A typed passphrase is always used, also when this computer looks signed in: its old sign-in may be refused. */
  async function signIn(typed) {
    const passphrase = typeof typed === 'string' ? typed.slice(0, 200) : '';
    if (!passphrase.trim()) return { ok: false, say: SAY.empty };
    if (signing) return { ok: false, say: SAY.wait };
    signing = true;
    const window = closings;
    try {
      const r = await deps.appSignIn(passphrase);
      if (!r || !r.ok) return { ok: false, say: refusal(r || {}) };
      if (deps.roles().setupDone !== true) {
        if (window === closings) pending = passphrase;
        return { ok: true, say: SAY.right };
      }
      const rest = await restOfSignIn(passphrase);
      return rest.all ? { ok: true, say: SAY.signedIn } : { ok: false, say: rest.say };
    } finally { signing = false; }
  }

  // ── one page ──
  const no = (say) => ({ ok: false, say });
  const yes = (say = SAY.saved, more = {}) => ({ ok: true, say, ...more });

  /** What each page may send, and what it does. Nothing else is touched. */
  const PAGES = {
    'display,print': async ({ print, display }) => {
      if (typeof print !== 'boolean' || typeof display !== 'boolean') return no(SAY.nothing);
      if (!print && !display) return no(SAY.oneJob);
      const before = deps.roles();
      if (print === before.print && display === before.display) return yes();
      const off = before.print && !print;
      if (off && deps.printing()) return no(SAY.printing);
      if (off && !(await deps.ask({ message: 'Stop printing name tags on this computer?', detail: 'The app closes and opens again by itself. Everything else here stays as it is.', yes: 'Stop printing' }))) return yes(SAY.nothing); // their own no is no mistake
      const check = checkRolesChange(deps.roles(), { print, display }, { printing: deps.printing() });
      if (!check.ok) return no(SAY.printing); // the only refusal left: one started while the question was up
      // As Finish does: somebody who turns the TV job on here wants to see the screen come up now, not at the next club.
      const { relaunch } = await deps.applyRoles(check.roles, { fromWizard: display && !before.display });
      return relaunch ? yes(SAY.restarts, { restarts: true }) : yes();
    },
    name: async ({ name }) => {
      if (typeof name !== 'string' || !cleanName(name)) return no(SAY.noName);
      const check = checkRolesChange(deps.roles(), { name });
      if (!check.ok) return no(SAY.notSaved);
      await deps.applyRoles(check.roles);
      return yes();
    },
    printerName: async ({ printerName }) => {
      if (!(await deps.printers()).some((p) => p && p.name === printerName)) return no(SAY.printerGone);
      deps.saveConfig({ printerName });
      return yes();
    },
    checkinUrl: async ({ checkinUrl }) => {
      const url = text(checkinUrl, 2000);
      if (!isSafeExternalUrl(url)) return no(SAY.address);
      deps.saveConfig({ checkinUrl: url });
      return yes();
    },
    screen: async ({ screen: id }) => {
      if (!CHOOSABLE.some((s) => s.id === id)) return no(SAY.nothing);
      if (state().castOn) return no(SAY.castOn);
      deps.display().configure({ screen: id });
      return yes();
    },
    monitorId: async ({ monitorId }) => {
      if (!screen.getAllDisplays().some((d) => d.id === monitorId)) return no(SAY.monitorGone);
      deps.display().configure({ monitorId });
      return yes();
    },
    hours: async ({ hours }) => {
      const good = goodHours(hours);
      if (!good) return no(SAY.hours);
      deps.display().configure({ hours: good });
      return yes();
    },
    offAfterClub: async ({ offAfterClub }) => {
      if (typeof offAfterClub !== 'boolean') return no(SAY.nothing);
      deps.display().configure({ offAfterClub });
      return yes();
    },
    launchOnBoot: async ({ launchOnBoot }) => {
      if (typeof launchOnBoot !== 'boolean') return no(SAY.nothing);
      deps.saveConfig({ launchOnBoot });
      return yes();
    },
  };

  /** One after the other (two quick changes are both saved), and a fault is a plain sentence. */
  function inTurn(work) {
    const mine = queue.then(work).catch((e) => {
      log(`[setup] could not save: ${(e && (e.code || e.name)) || 'fault'}`);
      return no(SAY.notSaved);
    });
    queue = mine;
    return mine;
  }

  async function save(patch) {
    const page = keysOf(patch);
    const r = !Object.hasOwn(PAGES, page) || deps.roles().setupDone !== true ? no(SAY.nothing) : await inTurn(() => PAGES[page](patch));
    return { restarts: false, ...r, state: state() };
  }

  // ── the first time ──
  async function finish(choices) {
    const c = isObject(choices) ? choices : {};
    return inTurn(async () => {
      if (deps.roles().setupDone === true) return no(SAY.already);
      const print = c.print === true;
      const display = c.display === true;
      if (!print && !display) return no(SAY.oneJob);
      const name = typeof c.name === 'string' ? cleanName(c.name) : '';
      const config = { launchOnBoot: c.launchOnBoot !== false };
      if (print) {
        if (!(await deps.printers()).some((p) => p && p.name === c.printerName)) return no(c.printerName ? SAY.printerGone : SAY.noPrinter);
        const url = c.checkinUrl === undefined || c.checkinUrl === '' ? CHECKIN_URL : text(c.checkinUrl, 2000);
        if (!isSafeExternalUrl(url)) return no(SAY.address);
        Object.assign(config, { printerName: c.printerName, checkinUrl: url });
      }
      const tv = {};
      if (display) {
        if (CHOOSABLE.some((s) => s.id === c.screen)) tv.screen = c.screen;
        if (c.hours !== undefined) {
          tv.hours = goodHours(c.hours);
          if (!tv.hours) return no(SAY.hours);
        }
        if (Number.isInteger(c.monitorId)) tv.monitorId = c.monitorId;
        if (typeof c.offAfterClub === 'boolean') tv.offAfterClub = c.offAfterClub;
      }
      const check = checkRolesChange(deps.roles(), { print, display, name, setupDone: true });
      if (!check.ok) return no(SAY.notSaved);
      const passphrase = pending;
      deps.saveConfig(config);
      if (display) deps.display().configure(tv);
      await deps.applyRoles(check.roles, { fromWizard: true });
      pending = '';
      if (!passphrase) { deps.signedInNow(); return yes(print ? SAY.doneUnsigned : SAY.done); }
      const rest = await restOfSignIn(passphrase);
      return yes(rest.all ? SAY.done : rest.say === SAY.historyOut ? SAY.doneHistoryOut : SAY.doneTagsOut);
    });
  }

  function windowClosed() {
    pending = '';
    closings += 1;
    closeIdentifiers();
  }

  return { state, printers, signIn, identify, save, finish, windowClosed };
}

module.exports = { createSetup, signedInWord, SAY };
