// What the setup pages share (docs/rules/printer-app.md, "the window's page"): what this computer is now
// (kvbc.setup.state(), WINDOW.md "The contract"), and, the first time, what was answered so far. It is kept
// here while the window is open and nowhere else; only main.js writes anything down, and it checks it all.
//
//   The first time   the questions come in order, one on a page. Nothing is saved before Finish.
//   Later            a list of what is set; a line opens its own question, and Done saves that one thing.
//
// Loaded before page-question.js (one question), page-devices.js (which printer, which TV) and
// page-setup.js (the list, checking it over, the test tag).
'use strict';

/** Times of the day: 'HH:MM' as main.js has them, minutes to count with, and words. */
const Clock = Object.freeze({
  DAY: 24 * 60,
  minutes(hhmm) { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + m; },
  hhmm: (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`,
  words: (min) => `${((Math.floor(min / 60) + 11) % 12) + 1}:${String(min % 60).padStart(2, '0')} ${min >= 720 ? 'pm' : 'am'}`,
  /** What a person typed, as minutes, or null. Club is in the evening: 5:30 is 5:30 pm unless it says am. */
  read(typed) {
    const m = /^(\d{1,2})(?:[:. ]?(\d{2}))?\s*(?:([ap])\.?\s*m?\.?)?$/i.exec(String(typed).trim());
    if (!m) return null;
    let hour = Number(m[1]);
    const minute = Number(m[2] || 0);
    if (minute > 59 || hour > 23 || (m[3] && (hour < 1 || hour > 12))) return null;
    if (m[3]) hour = (hour % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0);
    else if (hour >= 1 && hour <= 11 && m[1][0] !== '0') hour += 12;
    return hour * 60 + minute;
  },
});

const Setup = (() => {
  let now = null;       // the last kvbc.setup.state()
  let draft = null;     // the first time: the answers so far

  const NEEDS = { printer: 'print', screen: 'display', tv: 'display', hours: 'display', off: 'display' };
  /** The first time: is this question answered? */
  const ANSWERED = {
    does: (d) => d.print || d.display,
    sign: (d) => d.signed || d.skipped,
    name: (d) => d.name !== '',
    printer: (d) => d.printerName !== '',
    screen: (d) => d.screen !== '' || now.castOn,
    tv: (d) => d.monitorId !== null || d.tvLater,
    hours: (d) => d.hours !== null,
    off: (d) => d.offAfterClub !== null,
    check: () => false,
  };

  function take(state) {
    if (!state || !state.roles) return;
    now = state;
    if (!now.first) { draft = null; return; }
    if (!draft) {
      draft = { print: now.roles.print, display: now.roles.display, name: now.name, skipped: false, printerName: now.printerName, screen: '', monitorId: null, tvLater: false, hours: null, offAfterClub: null, launchOnBoot: now.launchOnBoot };
    }
    draft.signed = now.signedIn === 'in';      // main.js knows: closing the window forgets the passphrase
  }

  const first = () => Boolean(now && now.first);
  /** The questions a computer with these jobs needs, in order. */
  const trail = (jobs = draft) => Object.keys(ANSWERED).filter((q) => !NEEDS[q] || jobs[NEEDS[q]]);
  /** The first question that is still open. */
  const open = () => trail().find((q) => !ANSWERED[q](draft));

  /** What is set, in the same words for both times. */
  function data() {
    if (first()) return draft;
    return { print: now.roles.print, display: now.roles.display, name: now.name, printerName: now.printerName, screen: now.screen, monitorId: now.monitorId, hours: now.hours, offAfterClub: now.offAfterClub, signed: now.signedIn === 'in' };
  }

  /** What a screen comes with: its hours, and if its computer goes off after club. */
  const comesWith = (id) => now.screens.find((s) => s.id === id) || now;
  /** The hours to start from: the ones that are set, else what the chosen screen comes with. */
  const hours = () => data().hours || comesWith(data().screen).hours;
  /** Off after club, in the same way. */
  const off = () => data().offAfterClub ?? comesWith(data().screen).offAfterClub;
  /** When it goes off, in words. The first time the hours are not saved yet, so src/display/settings.js offAfterHours is done here too. */
  function offAt() {
    const at = Clock.minutes((first() ? comesWith(draft.screen) : now).offAt);
    const end = Clock.minutes(hours().end);
    return Clock.words(!first() || at >= end ? at : Math.min(end + 15, Clock.DAY - 1));
  }

  /**
   * The lines of the list: { q, label, value, bad }. `q` is the question a line opens.
   */
  function rows() {
    const say = SAY.setup;
    const d = data();
    const tv = now.monitors.find((m) => m.id === d.monitorId);
    const gone = first() ? d.monitorId !== null && !tv : now.monitorGone;
    const at = hours();
    const signed = first() ? (d.signed ? 'in' : 'out') : now.signedIn;
    const all = {
      does: [say.rowDoes, d.print && d.display ? say.isBoth : d.print ? say.isPrints : d.display ? say.isShows : say.isNothing, !d.print && !d.display],
      sign: [say.rowSign, { in: say.isIn, out: say.isOut }[signed] || say.isUnsure, signed === 'out' && d.print],
      name: [say.rowName, d.name || say.isNone, false],
      printer: [say.rowPrinter, d.printerName || say.isNone, !d.printerName],
      screen: [say.rowScreen, now.castOn ? fill(say.isCast, { screen: say.screens[now.screen][0] }) : (say.screens[d.screen] || [say.isNone])[0], false],
      tv: [say.rowTv, tv ? fill(say.isTv, { tv: tv.label, n: tv.n }) : gone ? say.isGone : say.isNone, !tv],
      hours: [say.rowHours, fill(say.isHours, { from: Clock.words(Clock.minutes(at.start)), to: Clock.words(Clock.minutes(at.end)) }), false],
      off: [say.rowOff, d.offAfterClub ? fill(say.isOff, { at: offAt() }) : say.isOn, false],
    };
    return Object.entries(all).filter(([q]) => !NEEDS[q] || d[NEEDS[q]]).map(([q, [label, value, bad]]) => ({ q, label, value, bad }));
  }

  return {
    get now() { return now; },
    first, trail, data, hours, off, offAt, rows,
    /** Ask main.js what is so. A lost answer keeps the last one. */
    async load(kvbc) { try { take(await kvbc.setup.state()); } catch { /* the pages say that it did not load */ } return now; },

    /**
     * The page to open instead of `name`, or ''. The first time a page opens only when every question before
     * it is answered; later, a computer has no page about a job it does not have.
     */
    turn(name) {
      if (!now) return '';
      if (!first()) return NEEDS[name] && !now.roles[NEEDS[name]] ? 'setup' : '';
      const list = trail();
      const at = list.indexOf(name);
      return at >= 0 && at <= list.indexOf(open()) ? '' : open();
    },

    // ── the first time ──
    answer(patch) {
      // Each screen comes with its own hours: another screen, and the hours are asked again. So is "off after
      // club?" when the two differ in it.
      if (patch.screen !== undefined && patch.screen !== draft.screen) {
        draft.hours = null;
        if (comesWith(patch.screen).offAfterClub !== comesWith(draft.screen).offAfterClub) draft.offAfterClub = null;
      }
      Object.assign(draft, patch);
    },
    before(name) { const list = trail(); return list[list.indexOf(name) - 1] || 'home'; },
    after(name) { const list = trail(); return list[list.indexOf(name) + 1]; },
    /** The first question that is still open: 'check' when all of them are answered. */
    get open() { return open(); },
    async finish(kvbc) {
      const d = draft;
      const choices = { print: d.print, display: d.display, name: d.name, launchOnBoot: d.launchOnBoot };
      if (d.print) Object.assign(choices, { printerName: d.printerName, checkinUrl: now.checkinUrl });
      if (d.display) {
        Object.assign(choices, { hours: hours(), offAfterClub: d.offAfterClub });
        if (!now.castOn) choices.screen = d.screen;             // Cast stays on the TV
        if (d.monitorId !== null) choices.monitorId = d.monitorId;
      }
      let answered;
      try { answered = await kvbc.setup.finish(choices); } catch { answered = null; }
      await this.load(kvbc);
      return answered || { ok: false, say: SAY.failed };
    },

    // ── later ──
    /** Save one thing. Nothing is changed here before main.js says that it is. */
    async save(kvbc, patch) {
      let answered;
      try { answered = await kvbc.setup.save(patch); } catch { answered = null; }
      if (answered) take(answered.state);
      return answered && (answered.ok || answered.say) ? answered : { ok: false, say: SAY.failed };
    },
    /** A job that was just added and still needs something chosen: that question, or ''. */
    missing() {
      if (now.roles.print && !now.printerName) return 'printer';
      return now.roles.display && now.monitorId === null && !now.monitorGone ? 'tv' : '';
    },
  };
})();

/**
 * Things to choose from: one of them ('radio') or as many as fit ('checkbox'). Each is a whole card to tap,
 * with a real radio button or box in it, so that the keyboard and a screen reader know what it is.
 * @param {'radio' | 'checkbox'} type
 * @param {Array<{ value: string, title: string, more?: string, picture?: string }>} list   `picture`: one of our own drawings
 * @param {string[]} chosen
 * @param {(box: any) => void} changed   gets the button or box that was tapped
 */
function picks(type, list, chosen, changed) {
  const boxes = list.map(({ value }) => {
    const box = el('input', { type, name: 'pick', value, 'data-key': `pick ${value}` });
    box.checked = chosen.includes(value);
    box.addEventListener('change', () => { if (type === 'radio') for (const other of boxes) other.checked = other === box; changed(box); });
    return box;
  });
  const root = el('div', { class: 'picks', role: type === 'radio' ? 'radiogroup' : 'group', 'aria-labelledby': 'title' }, list.map(({ title, more, picture }, i) => el('label', { class: 'pick' },
    boxes[i], picture && drawing('span', { class: 'mini' }, picture), el('span', { class: 'pick-words' }, el('b', {}, title), more && el('span', {}, more)))));
  return {
    root,
    /** What is chosen now. */
    get chosen() { return boxes.filter((box) => box.checked).map((box) => box.value); },
    set(values) { for (const box of boxes) box.checked = values.includes(box.value); },
  };
}

/** The setup pages start from what main.js said last. When it has something newer, and nothing was touched yet, the page opens again. */
function freshen(app, name, card, page) {
  const was = JSON.stringify(Setup.now);
  Setup.load(app.kvbc).then(() => { if (!page.gone && !page.touched && JSON.stringify(Setup.now) !== was) app.go(name, card, page.said); });
  return page;
}

/** What this computer is could not be read at all: say so instead of asking about nothing. */
function unread(app, name, card) {
  const page = { root: sheetPage(app, 'setup', SAY.setup.title, null, el('p', { class: 'see' }, SAY.owner.unread)), show: 'laptop', left() { page.gone = true; } };
  return freshen(app, name, card, page);
}
