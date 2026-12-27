// THE answer (docs/rules/printer-app.md, "facts, answer, actions"): the facts of src/window-facts.js in,
// one answer out. Pure: no clock, no Electron, no memory (test/answer.test.cjs). Whatever the window
// looks like, it shows this and decides nothing itself.
//
//   { id,          which answer it is, for the look to pick a drawing
//     level,       ready | working | waiting | look | stopped
//     sentence,    the one line. small: one more line under it, or ''
//     suffers,     the jobs that are not getting done: [], ['tags'], ['screen'] or both
//     rows,        [{ job, level, text, action }], one or more lines for each job of this computer
//     button,      { action, value, label } (src/window-actions.js), or null. second: the quieter one
//     until,       what to do by hand until it is fixed: the paper way's steps, or []
//     card,        the help card (static/help.json): 'paper', a problem's id, or ''
//     looked }     "Looked at 6:14 pm.", when the printer was really looked at, or ''
//
// How it chooses:
//   - The worst thing gets the sentence: stopped, then look. Between two equally bad ones the label
//     printer comes first, then name tags, then the TV.
//   - Two things wrong at once: the worse one is the sentence and has the big button; the other keeps
//     its own row, with its own words and its own button. A job with two things wrong has two rows. Only
//     what the other one causes by itself is left out (a tag that failed in a jammed printer).
//   - With nothing wrong, a computer that prints speaks about name tags, and its TV has a row.
//   - 'not known' is "One moment. Checking.": never ready, never stopped. A doubt that no looking can end
//     (a tag failed hours ago, and none was printed since) is not that: it is "Print a test tag."
//   - The internet or the check-in website is called gone only when two asks a minute apart got no answer.
//     ("The church service" was read as Sunday worship. The website is awana.kvbchurch.org, for a TV too.)
//     One lost ask is "One moment. Checking.", however long ago it was.
//
// Every word a person reads is in WORDS and nowhere else: plain, short, calm and true. No dashes, no
// technical words. {names} are filled in below. A look may hand in its own table of the same shape.
'use strict';

const help = require('../static/help.json');
const { NOT_KNOWN, PRINTER_LOOK_MAX_MS } = require('./window-facts');
const { SCREENS } = require('./display/screens');

const LEVELS = Object.freeze(['ready', 'waiting', 'working', 'look', 'stopped']);

const MINUTE = 60 * 1000;
const GRACE_MS = MINUTE;              // a blip is not an outage
const APART_MS = 55 * 1000;           // two asks "a minute apart": a once a minute timer may come a moment early
const UPDATE_SOON_MS = 4 * MINUTE;    // a downloaded update goes in within a minute; after this, it did not
const FIX_FAILED_MS = 10 * MINUTE;    // "still not connected" is about a try just now, not last week's
const CHURCH_ZONE = 'America/New_York';

const WORDS = {
  jobs: {
    tags: 'Name tags', printer: 'Label printer', internet: 'Internet', signin: 'Church sign-in', computer: 'This computer',
    lobby: 'Lobby screen', projector: 'Projector screen', journey: 'Journey screen', classroom: 'Downstairs screen', cast: 'Cast', screen: 'Screen',
  },
  // The same screens inside a sentence.
  screens: { lobby: 'the lobby screen', projector: 'the projector screen', journey: 'the Journey screen', classroom: 'the downstairs screen', cast: 'Cast', screen: 'the screen' },
  tv: 'the TV',
  looked: 'Looked at {time}.',

  // What each state says: `sentence` and `small` when it speaks, `row` on its job's line. A state
  // with no sentence never speaks: another job says it better.
  say: {
    // this computer
    hello: { sentence: 'This computer is not set up.', small: 'It asks a few short questions first.', row: 'Not set up.' },
    nojob: { sentence: 'This computer has no job yet.', small: 'Choose what it does: name tags, a TV, or both.', row: 'No job yet.' },
    updating: { sentence: 'Updating. Back in a minute.', small: 'The app opens again by itself. Leave the computer on.', row: 'A new version is going in.' },
    downloading: { row: 'A new version is on its way.' },
    updateready: { row: 'A new version is ready to go in.' },
    updateerror: { row: 'A new version did not come down. The app tries again by itself.' },
    appout: { row: 'Signed out of the settings page.' },
    shutdown: { sentence: 'This computer turns off at {time}.', small: 'It does this by itself after club.', row: 'Turns off at {time}.' },

    // name tags
    stopped: { sentence: 'Name tags are not printing.', small: 'That part of the app stopped. Press Start printing.', row: 'Stopped.' },
    blocked: { sentence: 'Name tags are not printing.', small: 'Another program is in the way. The app keeps trying.', row: 'Stopped. Another program is in the way.' },
    blockedforgood: { sentence: 'Name tags are not printing.', small: 'Another program is in the way. Restart this computer.', row: 'Stopped. Another program is in the way.' },
    broken: { sentence: 'Name tags are not printing.', small: 'Part of the app did not load. Restart this computer.', row: 'Stopped. Part of the app did not load.' },
    refused: { sentence: 'This computer cannot print name tags.', small: 'Windows cannot keep the church sign-in safe here. Tell a director.', row: 'This computer cannot print them.' },
    offline: { sentence: 'No internet. Use the paper sheet.', small: 'Name tags cannot print until it is back.', row: 'Waiting for the internet.' },
    offlineday: { sentence: 'No internet right now.', small: 'Name tags cannot print until it is back. The app keeps looking.', row: 'Waiting for the internet.' },
    service: { sentence: 'Tags from the check-in page cannot come in. Use the paper sheet.', small: 'The check-in website is not answering. The app keeps trying.', row: 'Waiting for the check-in website.' },
    serviceday: { sentence: 'The check-in website is not answering.', small: 'Tags from the check-in page cannot come in until it does. The app keeps trying.', row: 'Waiting for the check-in website.' },
    signedout: { sentence: 'This computer is signed out.', small: 'Tags from the check-in page cannot come in until someone types the church passphrase.', row: 'Waiting for someone to sign in.' },
    notready: { sentence: 'Name tags are not coming in yet.', small: 'The check-in website has not let this computer in. The app keeps trying.', row: 'Not coming in yet.' },
    wrongdate: { sentence: 'The date or time on this computer looks wrong.', small: 'It says {today}, {time}. Name tags cannot print until that is right.', row: 'Refused. The date or time here looks wrong.' },
    cannotopen: { sentence: 'Name tags are not printing.', small: 'This computer cannot open the ones sent to it. Tell a director.', row: 'They come in, but this computer cannot open them.' },
    failing: { sentence: 'Name tags are not printing.', small: 'The last one sent here did not print. Is the printer on, with labels in it?', row: 'The last one did not print.' },
    waitprinter: { row: 'Waiting for the printer.' },
    testfirst: { sentence: 'Print a test tag.', small: 'The last tag sent here had trouble. A test tag shows if they print now.', row: 'The last one had trouble. Print a test tag to see.' },
    check: { sentence: 'Check the printer.', small: 'A tag was sent, and the app cannot tell if it came out.', row: 'One tag may not have come out.' },
    checkmany: { sentence: 'Check the printer.', small: '{count} tags were sent, and the app cannot tell if they came out.', row: '{count} tags may not have come out.' },
    practice: { sentence: 'Practice is on.', small: 'Every tag says TEST, and nobody is counted.', row: 'Practice is on. Every tag says TEST.' },
    starting: { sentence: 'Starting. One moment.', small: 'The part that prints is getting ready.', row: 'Starting.' },
    checking: { sentence: 'One moment. Checking.', small: 'Looking at the printer and the internet.', row: 'Checking.' },
    printing: { sentence: 'Printing a tag.', small: '', row: 'Printing now.' },
    printingcount: { sentence: 'Printing a tag.', small: '{count} checked in here today.', row: 'Printing now. {count} checked in here today.' },
    ready: { sentence: 'Ready to print name tags.', small: '', row: 'Ready.' },

    // the label printer
    fixing: { sentence: 'Fixing the printer.', small: 'Write tags by hand until it is back.', row: 'Being fixed right now.' },
    unset: { sentence: 'No label printer is chosen.', small: 'Tags may go to the wrong printer.', row: 'None chosen.' },
    missing: { sentence: 'The label printer is not connected.', small: 'Turn it on, then press Fix it.', row: 'Windows cannot find it.' },
    off: { sentence: 'The label printer is not connected.', small: 'Turn it on, then press Fix it.', row: 'Not connected.' },
    stilloff: { sentence: 'Still not connected.', small: 'Is the printer on and charged? Until it is back, write tags by hand.', row: 'Still not connected.' },
    out: { sentence: 'The label printer is out of labels.', small: 'Put in a new roll.', row: 'Out of labels.' },
    jam: { sentence: 'The label printer is jammed.', small: 'Open it and clear the jam.', row: 'Jammed.' },
    open: { sentence: 'The label printer is open.', small: 'Close its lid.', row: 'Its lid is open.' },
    paper: { sentence: 'Look at the label printer.', small: 'Windows says something is wrong with the labels in it.', row: 'Something is wrong with the labels in it.' },
    paused: { sentence: 'The label printer is paused.', small: 'Windows is holding the tags back. Tell a director.', row: 'Paused in Windows.' },
    trouble: { sentence: 'Look at the label printer.', small: 'Windows says something is wrong with it.', row: 'Something is wrong with it.' },
    stuck: { sentence: 'Look at the label printer.', small: 'A tag was sent to it and has not printed.', row: 'A tag is stuck in line.' },
    printerchecking: { row: 'Not looked at yet.' },
    printerold: { row: 'Not looked at since {time}.' },
    printerunsure: { row: 'Windows gave no clear answer about it.' },
    printerok: { row: 'Windows sees nothing wrong with it.' },

    // the internet and the sign-in, on a computer that prints
    netgone: { row: 'Gone. The app keeps looking.' },
    netservice: { row: 'The check-in website is not answering.' },
    netchecking: { row: 'Checking.' },
    keyout: { row: 'Signed out.' },
    keychecking: { row: 'Checking.' },

    // the TV
    tvoffline: { sentence: 'No internet right now.', small: 'Nothing new can reach the TV until it is back.', row: 'Gone. The app keeps looking.' },
    tvservice: { sentence: 'The check-in website is not answering.', small: 'What the TV shows comes from there. Nothing new can reach the TV until it answers.', row: 'The check-in website is not answering.' },
    notv: { sentence: 'No TV is chosen yet.', small: '{Screen} shows in a window until you choose one.', row: 'No TV is chosen yet.' },
    tvgone: { sentence: 'The app cannot find the TV.', small: 'Is it on, and is its cable in? {Screen} shows in a window until then.', row: 'The TV is not found.' },
    page: { sentence: '{Screen} could not load.', small: 'It keeps trying by itself.', row: 'It could not load. It keeps trying.' },
    castout: { sentence: 'Cast needs this computer signed in.', small: 'A visitor cannot use the TV until then.', row: 'Waiting for someone to sign in.' },
    castoffline: { row: 'Waiting for the internet.' },
    castservice: { row: 'Waiting for the check-in website.' },
    tvchecking: { sentence: 'One moment. Checking.', small: 'Looking at the TV and the internet.', row: 'Checking.' },
    loading: { sentence: '{Screen} is loading.', small: '', row: 'Loading.' },
    caston: { sentence: 'Cast is on.', small: 'A visitor can put slides on the TV.', row: 'On. A visitor can use the TV.' },
    castaway: { sentence: 'Cast is put away.', small: '', row: 'Put away.' },
    up: { sentence: '{Screen} is up.', small: '', row: 'Up now.' },
    upuntil: { sentence: '{Screen} is up.', small: 'On {tv} until {until}.', row: 'Up now on {tv}, until {until}.' },
    black: { sentence: '{Screen} is black for now.', small: 'It lights up by itself at {from} on club nights.', row: 'Black for now. It lights up at {from} on club nights.' },
    soon: { sentence: '{Screen} comes on at {from}.', small: 'On {tv} until {until}. Club nights only.', row: 'Comes on at {from} on {tv}.' },
    darkuntil: { sentence: '{Screen} is off.', small: 'It comes on by itself {date} at {from}.', row: 'Off until {date}.' },
    dark: { sentence: '{Screen} is off.', small: 'It comes on by itself on club nights.', row: 'Off for now.' },
    putaway: { sentence: '{Screen} is put away.', small: 'It comes back by itself on the next club night.', row: 'Put away until the next club night.' },
  },

  // More about name tags when all is well: the small line, and the row.
  list: '{count} children on the list, read {date}.',
  listundated: '{count} children on the list.',
  listempty: 'The list of children has not come in yet.',
  nextnight: 'The next club night is {date}.',
  nonetoday: 'None yet today.',
  heretoday: '{count} checked in here today, the last at {time}.',
  inline: '{count} in line.',
  // On the rows of the tags and the TV while an update goes in.
  back: 'Back in a minute.',

  // The line at the foot of the window, by what the update is doing (about()). Up to date is said only when
  // the app looked and found nothing newer.
  about: {
    version: 'Version {version}',
    'up to date': 'Version {version}, up to date',
    downloading: 'Version {version}. A new version is on its way.',
    ready: 'Version {version}. A new version is ready to go in.',
    installing: 'Version {version}. A new version is going in.',
  },

  // What each button says, by its action (src/window-actions.js) or by the third word in STATES.
  buttons: {
    'open-checkin': 'Open check-in', 'print-missing-tag': 'Print a missing tag', 'print-test-tag': 'Print a test tag',
    'fix-printer': 'Fix it', 'fix-again': 'Try again', 'looked-at-printer': 'I looked at it', 'start-printing': 'Start printing',
    'sign-in': 'Sign in', 'set-up': 'Set it up', 'choose-printer': 'Choose the printer', 'look-again': 'Look again',
    'install-update': 'Put it in now', 'open-settings-page': 'Open the settings page', 'show-paper-way': 'Write tags by hand',
    'show-help': 'Show me how', 'show-screen': 'Show it now', 'hide-screen': 'Take it down', 'reload-screen': 'Load it again',
    'choose-tv': 'Choose the TV', 'keep-computer-on': 'Not tonight', 'stop-cast': 'Stop',
  },
};

// Each state: how bad it is, whose job suffers, its button and a second one ([action, value, the name of
// its words when they are not the action's own]), its help card, and `byHand`: tags are written by hand
// meanwhile.
const FIX = ['fix-printer'];
const BY_HAND = ['show-paper-way'];
const LOOK_AGAIN = ['look-again'];
const noTags = (more) => ({ level: 'stopped', suffers: ['tags'], second: BY_HAND, card: 'stopped', byHand: true, ...more });
const badPrinter = (more) => ({ level: 'look', suffers: ['tags'], button: FIX, second: BY_HAND, card: 'stopped', byHand: true, ...more });
const badTv = (more) => ({ level: 'look', suffers: ['screen'], card: 'tv', ...more });

const STATES = {
  hello: { level: 'look', button: ['set-up'] },
  nojob: { level: 'look', button: ['set-up'] },
  updating: { level: 'working', suffers: ['tags', 'screen'], card: 'closed' },
  downloading: { level: 'working' },
  updateready: { level: 'waiting', button: ['install-update'] },
  updateerror: { level: 'waiting' },
  appout: { level: 'waiting', button: ['sign-in'] },
  shutdown: { level: 'waiting', button: ['keep-computer-on'] },

  stopped: noTags({ button: ['start-printing'] }),
  blocked: noTags({ button: ['start-printing'] }),
  blockedforgood: noTags({ button: ['start-printing'] }),
  broken: noTags({ button: ['start-printing'] }),
  refused: noTags({ button: BY_HAND, second: null, card: 'paper' }),
  offline: noTags({ suffers: ['tags', 'screen'], button: ['show-help', 'internet'], second: LOOK_AGAIN, card: 'internet' }),
  offlineday: noTags({ suffers: ['tags', 'screen'], button: LOOK_AGAIN, second: null, card: 'internet' }),
  service: noTags({ suffers: ['tags', 'screen'], button: ['show-help', 'internet'], second: LOOK_AGAIN, card: 'internet' }),
  serviceday: noTags({ suffers: ['tags', 'screen'], button: LOOK_AGAIN, second: null, card: 'internet' }),
  signedout: noTags({ button: ['sign-in'], card: 'signedout' }),
  notready: noTags({ button: LOOK_AGAIN }),
  wrongdate: noTags({ button: BY_HAND, second: null, card: 'paper' }),
  cannotopen: noTags({ button: BY_HAND, second: null, card: 'paper' }),
  failing: noTags({ button: FIX }),
  waitprinter: { level: 'look', suffers: ['tags'] },
  testfirst: { level: 'look', button: ['print-test-tag'], second: ['open-checkin'], card: 'stopped' },
  check: { level: 'look', button: ['looked-at-printer'], second: ['print-missing-tag'], card: 'check' },
  checkmany: { level: 'look', button: ['looked-at-printer'], second: ['print-missing-tag'], card: 'check' },
  practice: { level: 'look', suffers: ['tags'], button: ['open-settings-page'] },
  starting: { level: 'working', suffers: ['tags'] },
  checking: { level: 'working', button: LOOK_AGAIN },
  printing: { level: 'working', button: ['open-checkin'], card: 'one' },
  printingcount: { level: 'working', button: ['open-checkin'], card: 'one' },
  ready: { level: 'ready', button: ['open-checkin'], second: ['print-test-tag'], card: 'one' },

  fixing: badPrinter({ level: 'working', button: BY_HAND, second: null }),
  unset: badPrinter({ button: ['set-up', null, 'choose-printer'] }),
  missing: badPrinter(),
  off: badPrinter(),
  stilloff: badPrinter({ button: ['fix-printer', null, 'fix-again'] }),
  out: badPrinter({ button: LOOK_AGAIN, card: 'hardware' }),
  jam: badPrinter({ button: LOOK_AGAIN, card: 'hardware' }),
  open: badPrinter({ button: LOOK_AGAIN, card: 'hardware' }),
  paper: badPrinter({ button: LOOK_AGAIN, card: 'hardware' }),
  paused: badPrinter({ button: LOOK_AGAIN }),
  trouble: badPrinter({ card: 'hardware' }),
  stuck: badPrinter(),
  printerchecking: { level: 'working' },
  printerold: { level: 'working' },
  printerunsure: { level: 'working' },
  printerok: { level: 'ready' },

  netgone: { level: 'stopped', button: LOOK_AGAIN },
  netservice: { level: 'stopped', button: LOOK_AGAIN },
  netchecking: { level: 'working' },
  keyout: { level: 'stopped', button: ['sign-in'] },
  keychecking: { level: 'working' },

  tvoffline: badTv({ button: LOOK_AGAIN }),
  tvservice: badTv({ button: LOOK_AGAIN }),
  notv: badTv({ button: ['choose-tv'] }),
  tvgone: badTv({ button: ['choose-tv'] }),
  page: badTv({ button: ['reload-screen'] }),
  castout: badTv({ button: ['sign-in'], card: 'signedout' }),
  castoffline: { level: 'look', suffers: ['screen'] },
  castservice: { level: 'look', suffers: ['screen'] },
  tvchecking: { level: 'working', button: LOOK_AGAIN },
  loading: { level: 'working', button: ['reload-screen'], card: 'tv' },
  caston: { level: 'ready', button: ['stop-cast'] },
  castaway: { level: 'waiting', button: ['show-screen'], second: ['stop-cast'] },
  up: { level: 'ready', button: ['hide-screen'], second: ['reload-screen'], card: 'tv' },
  upuntil: { level: 'ready', button: ['hide-screen'], second: ['reload-screen'], card: 'tv' },
  black: { level: 'waiting', card: 'tv' }, // no button: its page is black by its own clock, and nothing here lights it
  soon: { level: 'waiting', button: ['show-screen'], card: 'tv' },
  darkuntil: { level: 'waiting', button: ['show-screen'], card: 'tv' },
  dark: { level: 'waiting', button: ['show-screen'], card: 'tv' },
  putaway: { level: 'waiting', button: ['show-screen'], card: 'tv' },
};

// ── times and dates, as the church says them ─────────────────────────────────

/** Minutes of the day as "6:14 pm". */
const clock = (min) => `${((Math.floor(min / 60) + 11) % 12) + 1}:${String(min % 60).padStart(2, '0')} ${min % 1440 >= 720 ? 'pm' : 'am'}`;
const inChurch = new Intl.DateTimeFormat('en-US', { timeZone: CHURCH_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** A moment on the church's clock: its date (YYYY-MM-DD) and its "6:14 pm". */
function churchTime(ms) {
  const p = Object.fromEntries(inChurch.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: clock((Number(p.hour) % 24) * 60 + Number(p.minute)) };
}
const longDate = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
/** YYYY-MM-DD as "Wednesday, January 6". */
const dateWords = (key) => longDate.format(new Date(`${key}T12:00:00Z`));

const known = (v) => v !== undefined && v !== NOT_KNOWN;
const upFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, k) => String(values[k] ?? ''));

// ── the state each job is in ─────────────────────────────────────────────────

/** Has it been so long enough to say so? */
const lasted = (f, since) => known(since) && f.at - since >= GRACE_MS;
/** Two asks in a row, a minute apart, got no good answer. */
const outage = ({ internet: n }) => ['gone', 'service'].includes(n.state) && known(n.since) && known(n.lastTry) && n.lastTry - n.since >= APART_MS;
/** No children tonight: nobody needs the paper sheet. Not known counts as a night when they do, and a
 *  computer with the wrong date does not know which day it is. */
const quietTime = (f) => (f.night.phase === 'another day' || f.night.phase === 'after') && f.labels.failing !== 'date';
/** When the printer was looked at, as "6:14 pm", if that was today; else ''. */
function lookedToday(f) {
  if (!known(f.printer.lookedAt)) return '';
  const look = churchTime(f.printer.lookedAt);
  return look.date === churchTime(f.at).date ? look.time : '';
}

const PRINTER = Object.freeze({
  ok: 'printerok', offline: 'off', missing: 'missing', unset: 'unset', out: 'out', paper: 'paper', jam: 'jam', open: 'open', paused: 'paused', error: 'trouble', stuck: 'stuck',
});

function printerState(f) {
  const p = f.printer;
  if (p.fixing === 'yes') return { id: 'fixing' };
  if (Object.hasOwn(PRINTER, p.state)) {
    const id = PRINTER[p.state];
    const failed = p.lastFix === 'failed' && known(p.lastFixAt) && f.at - p.lastFixAt < FIX_FAILED_MS;
    return { id: failed && (id === 'off' || id === 'missing') ? 'stilloff' : id };
  }
  if (known(p.ageMs) && p.ageMs <= PRINTER_LOOK_MAX_MS) return { id: 'printerunsure' }; // it was looked at just now
  const time = lookedToday(f);
  return time ? { id: 'printerold', time } : { id: 'printerchecking' };
}

// What is wrong with the tags that another job's row already tells.
const TOLD_ELSEWHERE = new Set(['offline', 'offlineday', 'service', 'serviceday', 'signedout', 'waitprinter']);

/** Everything there is to say about the tags, the worst first. The first is their row; the others keep one of their own. */
function tagsStates(f, printer) {
  const { server, station, signIn, internet, labels } = f;
  const wrong = [];
  if (server.state === 'port taken') wrong.push({ id: server.gaveUp === 'yes' ? 'blockedforgood' : 'blocked' });
  if (server.state === 'broken' || server.state === 'stopped') wrong.push({ id: server.state });
  if (station.state === 'refused') wrong.push({ id: 'refused' });
  if (outage(f)) wrong.push({ id: (internet.state === 'gone' ? 'offline' : 'service') + (quietTime(f) ? 'day' : '') });
  if (signIn.tags === 'out') wrong.push({ id: 'signedout' });
  // Each of those keeps this computer from being let in: worth a word only when none of them is so.
  if (!wrong.length && station.state === 'waiting' && lasted(f, station.since)) wrong.push({ id: 'notready' });
  if (labels.failing === 'date') {
    const here = churchTime(f.at);
    wrong.push({ id: 'wrongdate', today: dateWords(here.date), time: here.time });
  }
  if (labels.failing === 'key') wrong.push({ id: 'cannotopen' });
  if (printer.id === 'fixing') wrong.push({ id: 'waitprinter', level: 'working' });
  else if (STATES[printer.id].level === 'look') wrong.push({ id: 'waitprinter' });
  // Windows sees nothing wrong with the printer, and still the last tag did not print.
  else if (labels.failing === 'yes') wrong.push({ id: 'failing' });
  if (known(labels.check) && labels.check > 0) wrong.push({ id: labels.check === 1 ? 'check' : 'checkmany', count: labels.check });
  if (labels.practice === 'yes') wrong.push({ id: 'practice' });
  if (wrong.length) return wrong.filter((state, i) => i === 0 || !TOLD_ELSEWHERE.has(state.id));

  if (server.state === 'starting') return [{ id: 'starting' }];
  // Ready is said only when each thing a tag needs is KNOWN to be there.
  const allThere = server.state === 'running' && station.state === 'taking' && signIn.tags === 'in' && internet.state === 'ok' && printer.id === 'printerok'
    && labels.check === 0 && labels.practice === 'no';
  // Nothing the app could still look at tells whether the next tag prints: only a tag does, so it asks for one.
  if (allThere && labels.failing === 'unsure') return [{ id: 'testfirst' }];
  if (!allThere || labels.failing !== 'no') return [{ id: 'checking' }];
  if (labels.printing === 'yes') return known(labels.today) && labels.today > 0 ? [{ id: 'printingcount', count: labels.today }] : [{ id: 'printing' }];
  return [{ id: 'ready' }];
}

/** The same for the TV: what is wrong with it, or else the one thing it is doing. */
function screenStates(f) {
  const s = f.screen;
  const wrong = [];
  if (s.tv === 'gone') wrong.push({ id: 'tvgone' });
  if (s.tv === 'none chosen') wrong.push({ id: 'notv' });
  if (s.page === 'failed') wrong.push({ id: 'page' });
  if (s.cast === 'yes' && f.signIn.app === 'out') wrong.push({ id: 'castout' });
  // A visitor's slides come through the church service. "Put away" stays "Put away".
  if (s.cast === 'yes' && s.up !== 'no' && outage(f)) wrong.push({ id: f.internet.state === 'gone' ? 'castoffline' : 'castservice' });
  return wrong.length ? wrong : [screenDoing(f)];
}

function screenDoing(f) {
  const s = f.screen;
  // The downstairs screen's page keeps hours of its own (screens.js `lit`): in front of the TV or not, it is black
  // outside them. A look at it from the settings page (`preview`) is the one thing that lights it.
  const lit = Object.hasOwn(SCREENS, s.id) ? SCREENS[s.id].lit : undefined;
  const from = lit && known(s.from) ? Math.max(s.from, lit.from) : s.from;
  const until = lit && known(s.until) ? Math.min(s.until, lit.until) : s.until;
  if (s.up === 'yes') {
    if (s.page === 'loading') return { id: 'loading' };
    // Shown is not seen: the page has to be there, and the TV it is on.
    if (s.page !== 'ok' || s.tv !== 'there') return { id: 'tvchecking' };
    // A visitor can use it only with the church service there and this computer signed in to it.
    if (s.cast === 'yes') return { id: f.internet.state === 'ok' && f.signIn.app === 'in' ? 'caston' : 'tvchecking' };
    const { today, minutes } = f.night;
    const black = lit && (today === 'no' || (today === 'yes' && known(minutes) && !(minutes >= lit.from && minutes < lit.until)));
    if (s.why === 'black' || (black && s.why !== 'preview')) return { id: 'black', from: clock(SCREENS.classroom.lit.from) };
    if (s.why === 'manual' && known(s.shownUntil)) return { id: 'upuntil', until: churchTime(s.shownUntil).time };
    if (s.why === 'schedule' && known(until)) return { id: 'upuntil', until: clock(until) };
    return { id: 'up' };
  }
  if (s.up === 'no') {
    if (s.cast === 'yes') return { id: 'castaway' };
    if (s.why === 'hidden') return { id: 'putaway' };
    const hours = known(from) && known(until);
    if (hours && f.night.today === 'yes' && f.night.minutes < from) return { id: 'soon', from: clock(from), until: clock(until) };
    if (hours && known(f.night.next) && f.night.next !== f.night.date) return { id: 'darkuntil', from: clock(from), date: dateWords(f.night.next) };
    return { id: 'dark' };
  }
  return { id: 'tvchecking' };
}

/** What there is to say about the computer itself: nothing, one thing or more. */
function computerStates(f) {
  const out = [];
  const u = f.update;
  const goingIn = u.state === 'installing' || (u.state === 'ready' && known(u.since) && f.at - u.since < UPDATE_SOON_MS);
  if (f.computer.setUp === 'no') out.push({ id: 'hello' });
  if (goingIn) out.push({ id: 'updating', begun: u.state === 'installing' });
  if (f.computer.setUp === 'yes' && f.computer.tags === 'no' && f.computer.screen === 'no') out.push({ id: 'nojob' });
  if (known(f.screen.turnsOffAt)) out.push({ id: 'shutdown', time: churchTime(f.screen.turnsOffAt).time });
  // The app's own sign-in being over stops neither tags (theirs is `signedout`) nor a TV: a row only.
  // Cast is the one thing that needs it (`castout`).
  if (f.computer.setUp === 'yes' && f.signIn.app === 'out' && f.signIn.tags !== 'out' && f.screen.cast !== 'yes') out.push({ id: 'appout' });
  if (u.state === 'ready' && !goingIn) out.push({ id: 'updateready' });
  if (u.state === 'downloading') out.push({ id: 'downloading' });
  if (u.state === 'error') out.push({ id: 'updateerror' });
  return out;
}

// ── the answer ───────────────────────────────────────────────────────────────

/** The paper way's steps: written once, in the help cards. */
const PAPER_STEPS = Object.freeze(help.paper.steps.map((s) => s.replace(/\[\[(\w+)\]\]/g, (_, k) => help.names[k].text)));

/**
 * @param {any} f  the facts (src/window-facts.js createWindowFacts().read())
 * @param {typeof WORDS} [words]
 */
function answer(f, words = WORDS) {
  const prints = f.computer.tags === 'yes';
  const shows = f.computer.screen === 'yes';
  const noNet = outage(f);
  const levelOf = (state) => state.level || STATES[state.id].level;

  const screen = known(f.screen.id) ? f.screen.id : 'screen';
  const names = { Screen: upFirst(words.screens[screen]), tv: known(f.screen.tvName) ? `the ${f.screen.tvName}` : words.tv };
  const say = (state, which) => fill(words.say[state.id][which] || '', { ...names, ...state });
  const button = (b) => (b ? { action: b[0], value: b[1] || null, label: words.buttons[b[2] || b[0]] } : null);

  // Every job of this computer and the state it is in, in the order that decides between two equally bad.
  const jobs = [];
  const add = (job, state) => jobs.push({ job, state });
  if (prints) {
    const printer = printerState(f);
    add('printer', printer);
    for (const state of tagsStates(f, printer)) add('tags', state);
    if (noNet) add('internet', { id: f.internet.state === 'gone' ? 'netgone' : 'netservice' });
    else if (f.internet.state !== 'ok') add('internet', { id: 'netchecking' });
    if (f.signIn.tags !== 'in') add('signin', { id: f.signIn.tags === 'out' ? 'keyout' : 'keychecking' });
  }
  if (shows) {
    if (!prints && noNet) add('internet', { id: f.internet.state === 'gone' ? 'tvoffline' : 'tvservice' });
    for (const state of screenStates(f)) add(screen, state);
  }
  for (const state of computerStates(f)) add('computer', state);

  // Who speaks.
  const speakers = jobs.filter((j) => words.say[j.state.id].sentence);
  const byId = (id) => speakers.find((j) => j.state.id === id);
  const byLevel = (level) => speakers.find((j) => levelOf(j.state) === level);
  const speaker = byId('hello')
    || speakers.find((j) => j.state.begun) // the update: over in a minute, and nothing pressed now would last
    || byLevel('stopped')
    || byId('updating')               // downloaded, and about to go in
    || byId('fixing')                 // someone just pressed Fix it, or the app did: say so
    || byLevel('look')
    || byId('shutdown')               // two minutes to say "not tonight"
    || speakers.find((j) => j.job === (prints ? 'tags' : screen))
    || speakers[0]
    || { job: 'computer', state: { id: 'checking' } };
  const main = speaker.state;

  const { labels, children } = f;
  let small = say(main, 'small');
  if (main.id === 'ready') {
    if (children.count === 0) small = words.listempty;
    else if (f.night.phase === 'another day' && known(f.night.next)) small = fill(words.nextnight, { date: dateWords(f.night.next) });
    else if (known(children.count) && known(children.readAt)) small = fill(words.list, { count: children.count, date: dateWords(churchTime(children.readAt).date) });
    else if (known(children.count)) small = fill(words.listundated, { count: children.count });
  }

  // An update stops the tags and the TV for a minute: until the app is back no row is green, none is red,
  // and what was going well says that it comes back. What is wrong keeps its words: it still is.
  const updating = main.id === 'updating';
  const comesBack = ({ job, state }) => updating && (job === 'tags' || job === screen) && ['ready', 'working'].includes(levelOf(state));
  const rowText = ({ job, state }) => {
    if (comesBack({ job, state })) return words.back;
    if (state.id === 'ready' && labels.today === 0) return words.nonetoday;
    if (state.id === 'ready' && known(labels.today) && known(labels.lastAt)) return fill(words.heretoday, { count: labels.today, time: churchTime(labels.lastAt).time });
    // How many tags are in line is worth saying only when the printer is not taking them.
    if (job === 'printer' && levelOf(state) === 'look' && known(labels.waiting) && labels.waiting > 0) return `${say(state, 'row')} ${fill(words.inline, { count: labels.waiting })}`;
    return say(state, 'row');
  };
  const rows = jobs.map((j) => {
    // The one that speaks has its button big; each other job has its own in its row. Nobody can sign in
    // while the internet is gone.
    const none = j === speaker || (noNet && j.state.id === 'keyout');
    return { job: words.jobs[j.job], level: updating && j !== speaker ? 'waiting' : levelOf(j.state), text: rowText(j), action: none ? null : button(STATES[j.state.id].button) };
  });
  // Read in the order a person asks: do tags print, and if not, what is wrong?
  if (prints) rows.splice(jobs.filter((j) => j.job === 'tags').length, 0, ...rows.splice(0, 1));

  const suffers = [prints && 'tags', shows && 'screen'].filter((job) => job && jobs.some((j) => (STATES[j.state.id].suffers || []).includes(job)));
  const byHand = prints && !quietTime(f) && jobs.some((j) => STATES[j.state.id].byHand);
  const lookedAt = prints ? lookedToday(f) : '';

  return {
    id: main.id,
    level: levelOf(main),
    sentence: say(main, 'sentence'),
    small,
    suffers,
    rows,
    button: button(STATES[main.id].button),
    second: button(STATES[main.id].second),
    until: byHand ? [...PAPER_STEPS] : [],
    card: STATES[main.id].card || '',
    looked: lookedAt ? fill(words.looked, { time: lookedAt }) : '',
  };
}

/** For the foot of the window: whose computer it is, and its version. '' where that is not known. */
function about(f, words = WORDS) {
  const word = (v) => (known(v) ? v : '');
  const version = word(f.computer.version);
  const line = Object.hasOwn(words.about, f.update.state) ? words.about[f.update.state] : words.about.version;
  return { name: word(f.computer.name), version, updateLine: version ? fill(line, { version }) : '' };
}

module.exports = { answer, about, WORDS, STATES, LEVELS, PAPER_STEPS, churchTime };
