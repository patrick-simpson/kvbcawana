// "Set up this computer" (docs/rules/printer-app.md, "the window's page"): the list of what is set, where a
// tap changes one thing; and "Check it over", which is two pages in one:
//
//   the first time, before Finish   all the answers, each a tap away from being changed, and Finish
//   from then on                    is it ready for club? Signed in, the printer, the TV, and whatever else keeps
//                                   the name tags from printing; then a test tag,
//                                   which a person sends and a person answers for: nobody can see it from here
//
// Neither ever closes by itself.
'use strict';

/**
 * The lines of what is set. Each opens its own question, and comes back to `card`. `instead`: something else in
 * the place of a line, by the name of its question.
 */
const settingRows = (app, card, instead = {}) => el('ul', { class: 'rows' }, Setup.rows().map(({ q, label, value, bad }) => el('li', {}, instead[q] ||
  el('button', { type: 'button', class: 'row', 'data-key': q, 'data-bad': bad ? 'yes' : 'no', click: () => app.go(q, card) },
    el('span', { class: 'row-label' }, label), el('span', { class: 'row-value' }, bad && mark('stopped'), el('span', {}, value)), drawing('span', { class: 'go' }, '<svg viewBox="0 0 12 20"><path d="M2 2l8 8-8 8" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>')))));

Pages.setup = {
  layout: 'side',
  turn: () => Setup.turn('setup'),
  open(app, card) {
    if (!Setup.now) return unread(app, 'setup', card);
    const say = SAY.setup;
    const now = followNow();
    const place = el('div', { id: 'told' }, el('p', { class: 'see' }, say.tapLine));     // or what came of the last change
    const page = {
      root: sheetPage(app, 'setup list', say.title, now, el('div', { class: 'q' }, place, el('div', { class: 'q-body' }, settingRows(app, 'setup')),
        el('div', { class: 'q-foot' }, button(say.checkIt, () => app.go('check', 'setup'))))),
      show: 'laptop', name: Setup.data().name, said: null, gone: false,
      changed: now.set,
      tell(answered) { page.said = answered; tellIn(place, answered); },
      left() { page.gone = true; },
    };
    return freshen(app, 'setup', card, page);
  },
};

/** The first time, before Finish. */
function reviewPage(app, card) {
  const say = SAY.setup;
  const { print, signed, launchOnBoot } = Setup.data();
  const top = countSteps('check');
  const place = el('div', { id: 'told' });
  const boot = el('input', { type: 'checkbox', 'data-key': 'boot' });
  boot.checked = launchOnBoot;
  boot.addEventListener('change', () => { page.touched = true; Setup.answer({ launchOnBoot: boot.checked }); });
  const send = sendButton(say.finish);
  const back = button(say.back, () => page.back());
  const wait = el('p', { role: 'status' });
  const body = el('div', { class: 'q-body' }, el('label', { class: 'check' }, boot, el('span', {}, SAY.owner.boot)));
  // Without the passphrase nothing would print: that line is a red box, with the way to put it right in it.
  body.prepend(settingRows(app, 'check', !signed && print ? { sign: el('div', { class: 'alarm' }, mark('stopped'), el('b', {}, say.skipTags), button(SAY.signIn, () => app.go('sign', 'check'), { look: 'small' })) } : {}));
  let busy = false;
  /** While main.js is at it nothing here can be changed, and the page says so. */
  const still = (on) => { busy = body.inert = back.inert = send.inert = on; wait.textContent = on ? say.finishing : ''; };
  async function finish() {
    if (busy) return;
    still(true);
    page.touched = true;
    page.tell(null);
    const answered = await Setup.finish(app.kvbc);
    still(false);
    if (page.gone) return;
    // Set up now. When it was already (Finish pressed again after the page was left), there is nothing to say.
    if (answered.ok || !Setup.first()) { app.go('check', '', answered.ok ? answered : null); return; }
    page.tell(answered);
    send.focus();
  }
  const form = el('form', { class: 'q' }, body, place, el('div', { class: 'q-foot' }, back, wait, send));
  form.addEventListener('submit', (event) => { event.preventDefault(); finish(); });
  const page = {
    root: sheetPage(app, 'setup review', say.check, top, form), show: 'laptop', name: Setup.data().name, said: null, gone: false, touched: false,
    tell(answered) { page.said = answered; tellIn(place, answered); },
    left() { page.gone = true; },
    back: () => { if (!busy) app.go(Setup.before('check')); },
  };
  page.root.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.repeat && event.target === page.root.querySelector('h1')) finish(); });
  return freshen(app, 'check', card, page);
}

/** From then on: is it ready for club? */
function readyPage(app, card) {
  const say = SAY.setup;
  const home = card === 'setup' ? 'setup' : 'home';
  const now = followNow();
  const heard = el('p', { class: 'see' });                       // what Finish said
  const list = el('ul', { class: 'jobs-check' });
  const tag = el('div', { class: 'tag-check' });
  const place = el('div', { id: 'told' });
  const desk = el('div');                                        // on to the check-in page, once tags can print
  let printers = null;
  let asking = false;
  let toldPress = false;                                         // `heard` answers a press here: it goes when things change
  let state = app.state;
  const { roles } = Setup.now;
  const change = (q, label) => button(label, () => app.go(q, 'check'), { look: 'small', key: q });

  function signedIn() {
    const { signedIn: is } = Setup.now;
    if (is === 'in') return jobRow('ready', say.rowSign, say.readyIn);
    if (is !== 'out') return jobRow('unknown', say.rowSign, say.readyWait);
    return jobRow(roles.print ? 'stopped' : 'look', say.rowSign, roles.print ? say.readyOut : say.readyOutTv, change('sign', SAY.signIn));
  }
  /** What the answer says of a job, by its name there, while that is not well. */
  const notWell = (job) => state.answer.rows.filter((row) => row.job === job && row.level !== 'ready');
  /** What the app itself knows about the printer (not connected, jammed, out of labels). */
  const trouble = () => notWell(say.rowPrinter)[0];
  /** A test tag may well come out: it is worth asking for, and the yellow button. */
  const mayPrint = () => !['fixing', 'updating'].includes(state.answer.id)
    && !notWell(say.rowPrinter).some((row) => row.level !== 'working') && !notWell(say.rowTags).some((row) => row.level === 'stopped');
  /** What Home has to press for a line of the answer. The line that Home speaks of has none of its own: then it is the big one. */
  const doesFor = ({ level, action }) => (state.answer.id === 'updating' ? null : action || (level === 'working' ? null : state.answer.button));
  /** Such a line here, with that button. A question of the setup opens from here, and comes back here. */
  function answerRow(row, key, does = doesFor(row)) {
    const q = does && { 'set-up': 'printer', 'sign-in': 'sign' }[does.action];
    return jobRow(row.level, row.job, row.text, does && (q ? change(q, does.label) : button(does.label, () => press(does), { look: 'small', key })));
  }
  /**
   * The internet and the name tags: a line only while they are not well. A tag that is printing is a normal evening,
   * and while a person looks for the test tag no line comes and goes for a short look of the app. No button twice.
   */
  function alsoWrong() {
    const isPrinting = ({ action }) => (action ? action.action === 'open-checkin' : PRINTING_IS_FINE.includes(state.answer.id));
    const same = (does) => does.action + does.value;
    const there = [trouble() && doesFor(trouble())].filter(Boolean).map(same);
    if (Setup.now.signedIn === 'out') there.push(same({ action: 'sign-in', value: null }));
    there.push(same({ action: 'print-test-tag', value: null }));       // it stands under the list
    return [...notWell(say.rowNet), ...notWell(say.rowTags)].filter((row) => row.level !== 'working' || !(asking || isPrinting(row))).map((row, i) => {
      const does = doesFor(row);
      const twice = does && there.includes(same(does));
      if (does) there.push(same(does));
      return answerRow(row, `also ${i}`, twice ? null : does);
    });
  }
  function printer() {
    const name = Setup.now.printerName;
    if (!name) return jobRow('stopped', say.rowPrinter, say.isNone, change('printer', say.choose));
    if (printers === null) return jobRow('unknown', say.rowPrinter, say.readyWait);
    if (!printers) return trouble() ? answerRow(trouble(), 'printer') : jobRow('look', say.rowPrinter, say.printersUnread, button(say.lookAgain, look, { look: 'small', key: 'printer' }));
    const found = printers.find((p) => p.name === name);
    if (!found) return jobRow('stopped', say.rowPrinter, fill(say.readyPrinterGone, { name }), change('printer', say.chooseOther));
    if (found.kind !== 'label') return jobRow('look', say.rowPrinter, fill(found.kind === 'sheet' ? say.readyPrinterPaper : say.readyPrinterOther, { name }), change('printer', say.chooseOther));
    return trouble() ? answerRow(trouble(), 'printer') : jobRow('ready', say.rowPrinter, fill(say.readyPrinter, { name }));
  }
  function tv() {
    const { monitors, monitorId, monitorGone } = Setup.now;
    const here = monitors.find((m) => m.id === monitorId);
    if (here) return jobRow('ready', say.rowTv, fill(say.readyTv, { name: here.label }));
    return jobRow('look', say.rowTv, monitorGone ? say.readyTvGone : say.isNone, change('tv', monitorGone ? say.chooseOther : say.choose));
  }

  const redraw = redrawer(() => page.root.querySelector('h1'));
  async function press({ action, value }) {
    page.tell(null);
    const answered = await app.act(action, value);
    if (!answered || page.gone) return;
    page.tell(answered);
    toldPress = answered.ok;
  }
  /** Ask Windows which printers there are, and main.js what is so. `printers`: null while it looks, false when the list did not load. */
  async function look() {
    printers = null;
    draw();
    const [got] = await Promise.all([app.kvbc.setup.printers().catch(() => null), Setup.load(app.kvbc)]);
    if (page.gone) return;
    printers = Array.isArray(got) && got;
    draw();
    app.fit();
  }
  async function sendTag() {
    page.tell(null);
    const answered = await app.act('print-test-tag');
    if (!answered || page.gone) return;
    asking = answered.ok;
    if (!answered.ok) page.tell(answered);
    draw();
    if (asking) aloud(SAY.askTag);
  }
  function draw() {
    redraw(list, [Setup.now, printers, asking, state.answer], () => [signedIn(), roles.print && printer(), ...alsoWrong(), roles.display && tv()]);
    redraw(tag, [asking, mayPrint()], () => (!roles.print ? [] : asking
      ? [el('p', { class: 'ask' }, SAY.askTag), el('div', { class: 'btns' }, button(SAY.yes, () => app.go(home), { look: 'main' }), button(SAY.no, () => app.go('help', 'stopped')))]
      : [mayPrint() && el('p', { class: 'ask' }, say.tryTag), el('div', { class: 'btns' }, button(SAY.testTag, sendTag, { look: mayPrint() ? 'main' : '', key: 'tag' }))]));
    const next = state.answer.button;                             // the first page's own button, with its words
    const ready = next && next.action === 'open-checkin' ? next.label : '';
    redraw(desk, ready, () => (ready ? [button(ready, () => app.act(next.action), { key: next.action })] : []));
  }

  const page = {
    root: sheetPage(app, 'setup ready', say.ready, now, el('div', { class: 'q' }, el('div', { class: 'q-body' }, heard, list), tag, place,
      el('div', { class: 'q-foot' }, button(roles.print ? say.notNow : say.done, () => app.go(home), { look: roles.print ? '' : 'main', key: 'leave' }), desk))),
    show: roles.print ? 'printer' : 'tv', gone: false, touched: true,          // it draws itself again, so it is never opened again
    changed(next) {
      const other = next.answer.id !== state.answer.id;
      state = next;
      if (next.answer.id !== 'hello') now.set(next);       // right after Finish the last state is still the old one: "not set up"
      if (other && toldPress) heard.textContent = '';      // "The printer is back." never stands over a printer that is off again
      draw();
      app.fit();
      if (other) Setup.load(app.kvbc).then(() => { if (!page.gone) draw(); });     // the sign-in can come through while this page is open
    },
    tell(answered) {
      if (answered && answered.ok) { heard.textContent = answered.say; aloud(answered.say); }      // main.js's own sentence: it may still have something missing
      else { if (!answered) heard.textContent = ''; tellIn(place, answered); }                     // a new press: what was said before is over
    },
    left() { page.gone = true; },
    back: () => app.go(home),
  };
  look();
  return page;
}

Pages.check = {
  layout: 'side',
  turn: () => Setup.turn('check'),
  open: (app, card) => (!Setup.now ? unread(app, 'check', card) : Setup.first() ? reviewPage(app, card) : readyPage(app, card)),
};
