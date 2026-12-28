// One question of the setup on a page of its own (docs/rules/printer-app.md, "the window's page"): the
// frame that all of them have, and six of them. "Which printer?" and "Which TV?" are in page-devices.js.
//
// The first time, Next keeps the answer in this window (setup.js) and goes to the next question. Later, Done
// saves this one thing and goes back to the list; the page says so only when main.js says so. Back and
// Escape change nothing. Enter does what the yellow button does, from the question itself too.
'use strict';

/** Above a question the first time: which one it is, and how many there are. */
function countSteps(name) {
  const place = el('div', { class: 'now-place count' });
  function show(jobs) {
    const list = Setup.trail(jobs);
    const at = list.indexOf(name);
    const known = Setup.trail(jobs).length > Setup.trail({}).length;     // until a job is chosen nobody knows how many
    place.replaceChildren(el('p', {}, known ? fill(SAY.setup.step, { n: at + 1, all: list.length }) : SAY.setup.start),
      ...(known ? [el('span', { class: 'trail', 'aria-hidden': 'true' }, list.map((_, i) => el('i', { 'data-is': i < at ? 'done' : i === at ? 'now' : 'next' })))] : []));
  }
  show();
  return { place, set() {}, show };
}

/**
 * The page of one question.
 * @param {string} name
 * @param {{ title: string, show?: string, layout?: string }} how
 * @param {(page: any) => any} ask   makes what is asked, and gives { body, note, answer, after, refused, skip, nothing }:
 *   body       what stands under the title; it scrolls when there is too much of it
 *   note       what has to stay in sight under it, such as a warning. May be left out.
 *   answer()   { patch } with what was chosen, in kvbc.setup.save's names; { say } when something is missing;
 *              { said } when it is done already (the passphrase); null for nothing. May be a promise.
 *   after      what stands under the line that says what came of a press. May be left out.
 *   refused()  main.js said no to it. May be left out.
 *   skip       a quiet way past the question: { label, more, patch }. May be left out.
 *   nothing    true when there is nothing to choose now, so nothing to save either. May be left out.
 * `page` is what window.js gets (bits.js, Pages), with { app, card, first (is it the first time?), tell, touch, count } for the question,
 * and instead(press): one other thing has to be pressed first, so the question and its Done are away until instead(null).
 */
const question = (name, { title, show, layout = 'side' }, ask) => ({
  layout,
  turn: () => Setup.turn(name),
  open(app, card) {
    if (!Setup.now) return unread(app, name, card);
    const say = SAY.setup;
    const first = Setup.first();
    const home = card === 'setup' || card === 'check' ? card : 'home';
    const top = first ? countSteps(name) : followNow();
    const place = el('div', { id: 'told' });
    const send = sendButton(first && card !== 'check' ? say.next : say.done);
    const body = el('div', { class: 'q-body' });
    const form = el('form', { class: 'q' });
    let busy = false;
    let before = null;             // what has to be pressed before this question can be answered (page.instead)

    const page = {
      app, card, first, show, send, name: Setup.data().name, said: null, gone: false, touched: false,
      changed(state) { top.set(state); if (page.watch) page.watch(state); },
      tell(answered) { page.said = answered; tellIn(place, answered); app.fit(); },
      /** Something was chosen or typed: an old "that is missing" is over. */
      touch() { page.touched = true; page.tell(null); },
      count: (jobs) => first && top.show(jobs),
      instead(other) { if (other !== before) { before = other; lay(); } },
      left() { page.gone = true; },
      back,
    };

    function back() {
      if (!first) app.go(home);
      else if (home === 'check' && Setup.open === 'check') app.go('check');
      else app.go(Setup.before(name), card);
    }
    /** On to the next question; from checking it over, back there, but for a question that is new now. */
    function onward(patch) {
      if (!Setup.first()) { app.go('setup'); return; }                            // it was finished meanwhile
      Setup.answer(patch);
      if (home === 'check') app.go(Setup.open, card);
      else app.go(Setup.after(name));
    }
    const same = (patch) => Object.entries(patch).every(([key, value]) => JSON.stringify(value) === JSON.stringify(Setup.data()[key]));

    async function done() {
      const given = await q.answer();
      if (page.gone || !given) return;
      if (given.say) { page.tell({ ok: false, say: given.say }); return; }
      if (given.said) { app.go(home, '', given.said); return; }
      if (first) { onward(given.patch); return; }
      if (same(given.patch)) { back(); return; }
      const answered = await Setup.save(app.kvbc, given.patch);
      if (page.gone) return;
      if (answered.restarts) aloud(answered.say);
      if (!answered.ok) { if (q.refused) q.refused(); page.tell(answered); return; }
      if (answered.restarts) { form.replaceChildren(told(answered)); return; }    // the app closes now: nothing is left to press
      const open = 'print' in given.patch && same(given.patch) ? Setup.missing() : ''; // a new job that still needs its printer or its TV
      app.go(open || home, open ? card : '', answered);
    }
    async function press() {
      if (busy) return;
      busy = true;
      try { await (before ? before() : done()); } finally { busy = false; }
    }

    const q = ask(page);
    body.append(...[q.body].flat(2).filter(Boolean));
    if (q.skip) body.append(el('div', { class: 'skip' }, link(q.skip.label, () => onward(q.skip.patch)), el('p', {}, q.skip.more)));
    function lay() {
      form.replaceChildren(...[!before && body, q.note, place, q.after, el('div', { class: 'q-foot' }, button(say.back, back),
        !first && !q.nothing && !before && el('p', {}, say.untilDone), !before && send)].filter(Boolean));
    }
    lay();
    form.addEventListener('submit', (event) => { event.preventDefault(); press(); });

    page.root = layout === 'both'
      ? el('main', { class: 'page setup both' }, el('div', { class: 'both-in' }, top.place, el('h1', { tabindex: '-1', id: 'title' }, title), form))
      : sheetPage(app, `setup is-${name}`, title, top, form);
    // Enter is Next, from the question itself too. A key that is held down answers one question, not all of them.
    page.root.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      if (event.repeat) event.preventDefault();
      else if (event.target === page.root.querySelector('h1')) press();
    });
    return freshen(app, name, card, page);
  },
});

// ── what is this computer for? The two things on the table are the answers ──
Pages.does = question('does', { title: SAY.setup.does, layout: 'both' }, (page) => {
  const say = SAY.setup;
  const { print, display } = Setup.data();
  const now = () => ({ print: jobs.chosen.includes('print'), display: jobs.chosen.includes('display') });
  const warn = el('div', { role: 'status' });
  const jobs = picks('checkbox', [{ value: 'print', title: say.prints, more: say.printsMore }, { value: 'display', title: say.shows, more: say.showsMore }],
    [print && 'print', display && 'display'], () => pressed());
  function draw() {
    const stops = !page.first && print && !now().print;
    warn.replaceChildren(...(stops ? [el('p', { class: 'careful' }, mark('look'), el('span', {}, say.stops))] : []));
    page.count(now());
  }
  function pressed() { page.touch(); draw(); page.app.fit(); }
  draw();
  page.tapped = (thing) => {
    const job = { printer: 'print', tv: 'display' }[thing];
    if (!job) return;
    jobs.set(jobs.chosen.includes(job) ? jobs.chosen.filter((other) => other !== job) : [...jobs.chosen, job]);
    pressed();
  };
  // Chosen is the paint behind it. The things stay plain: this page does not know how they are.
  page.scene = (scene) => ({
    ...scene, chips: { printer: null, tv: null },
    printer: { tone: now().print ? 'work' : 'none', kind: scene.printer ? scene.printer.kind : 'other', tag: 'none' },
    tv: { tone: now().display ? 'work' : 'none', shows: 'unknown', name: '' },
  });
  return {
    body: [el('p', { class: 'see' }, say.tapBoth), jobs.root],
    note: warn,
    answer: () => (now().print || now().display ? { patch: now() } : { say: say.oneJob }),
    refused() { jobs.set([print && 'print', display && 'display']); draw(); page.app.fit(); },
  };
});

// ── the passphrase: what is typed is always used, also when this computer looks signed in ──
Pages.sign = question('sign', { title: SAY.setup.sign, show: 'lock' }, (page) => {
  const say = SAY.setup;
  const { print, signed } = Setup.data();
  const box = el('input', { type: 'password', name: 'passphrase', autocomplete: 'off', 'aria-labelledby': 'title', 'aria-describedby': 'why told', 'data-key': 'passphrase' });
  const send = signInWith(page.app, box, page.send.querySelector('span'));
  box.addEventListener('input', () => { box.setAttribute('aria-invalid', 'false'); page.touch(); });
  page.keyboard = box;
  const is = signed ? (page.first ? say.signRight : say.signIn) : !page.first && Setup.now.signedIn === 'not known' ? say.signUnsure : '';

  // The answer to a passphrase can be "Press Start printing, then sign in again." That button is the first page's.
  // Here it is too, and nothing else is until that part runs: a passphrase typed before could not be used.
  const start = el('div', { class: 'btns start' });
  let asked = '';                                             // the answer that asked for that button
  const itsButton = () => {
    const { button: first, second, rows } = page.app.state.answer;
    return [first, second, ...rows.map((row) => row.action)].find((a) => a && a.action === 'start-printing' && asked.includes(a.label));
  };
  /** After each answer: that button and the keyboard on it, or the passphrase again. */
  function next(said) {
    asked = said;
    const there = itsButton();
    if (!there) asked = '';
    start.replaceChildren(...(there ? [button(there.label, press, { look: 'main', key: there.action })] : []));
    page.instead(there ? press : null);
    box.setAttribute('aria-invalid', there || !said ? 'false' : 'true');
    (there ? start.querySelector('.btn') : box).focus();
    page.app.fit();
  }
  async function press() {
    const answered = await page.app.act('start-printing');
    if (!answered || page.gone) return;
    next(answered.ok ? '' : asked);                           // the passphrase is next, or the same button once more
    page.tell(answered.ok ? { ...answered, say: [answered.say, say.typeAgain].filter(Boolean).join(' ') } : answered);
  }
  page.watch = () => { if (asked && !itsButton()) { next(''); page.tell(null); } };      // it runs again by itself
  return {
    after: start,
    body: [el('p', { class: 'see', id: 'why' }, print ? say.signTags : say.signTv, is && el('b', { class: 'is' }, is)), box],
    skip: page.first && !signed && { label: say.skip, more: print ? say.skipTags : say.skipTv, patch: { skipped: true } },
    async answer() {
      if (signed && !box.value.trim()) return { patch: {} };
      const answered = await send();
      if (!answered) return null;
      await Setup.load(page.app.kvbc);
      if (!answered.ok) { if (!page.gone) next(answered.say); return { say: answered.say }; }
      return page.first ? { patch: { signed: true, skipped: false } } : { said: answered };
    },
  };
});

// ── its name, on the computer in the picture while it is typed ──
Pages.name = question('name', { title: SAY.setup.name, show: 'laptop' }, (page) => {
  const say = SAY.setup;
  const box = el('input', { type: 'text', name: 'name', maxlength: 60, autocomplete: 'off', spellcheck: 'false', 'aria-labelledby': 'title', 'aria-describedby': 'why told', 'data-key': 'name' });
  const put = (name) => { box.value = name; page.name = name.trim(); };
  put(Setup.data().name || (page.first ? Setup.now.suggestedName : ''));
  const typed = () => { box.setAttribute('aria-invalid', 'false'); page.name = box.value.trim(); page.touch(); page.app.fit(); };
  box.addEventListener('input', typed);
  page.keyboard = box;
  return {
    body: [el('p', { class: 'see', id: 'why' }, say.nameMore), box, el('p', { class: 'or' }, say.nameTap),
      el('div', { class: 'btns' }, say.places.map((place) => button(place, () => { put(place); typed(); }, { look: 'small' })))],
    answer() {
      if (page.name) return { patch: { name: page.name } };
      box.setAttribute('aria-invalid', 'true');
      box.focus();
      return { say: say.nameFirst };
    },
  };
});

// ── what goes on the TV. Cast is a visitor's: while it is on, this page leaves it alone ──
Pages.screen = question('screen', { title: SAY.setup.screen, show: 'tv' }, (page) => {
  const say = SAY.setup;
  const { castOn, screens } = Setup.now;
  const was = castIsChosen(page.app.state);
  // Cast was put on or stopped while this page was open: ask again what is so.
  page.watch = (state) => { if (castIsChosen(state) !== was && !page.touched) freshen(page.app, 'screen', page.card, page); };
  if (castOn) {
    /** Stop it right here, and then this page has the screens to choose from. */
    async function stop() {
      const answered = await page.app.act('stop-cast');
      if (!answered || page.gone) return;
      if (!answered.ok) { page.tell(answered); return; }
      await Setup.load(page.app.kvbc);
      if (!page.gone) page.app.go('screen', page.card, answered);
    }
    return {
      body: [el('p', { class: 'careful' }, mark('look'), el('span', {}, el('b', {}, say.castOn), !page.first && ` ${say.castMore}`)),
        !page.first && el('div', { class: 'btns' }, button(SAY.stopCast, stop, { key: 'stop-cast', 'aria-describedby': 'cast-is' })), !page.first && el('p', { class: 'hint', id: 'cast-is' }, SAY.castIs)],
      answer: () => ({ patch: {} }), nothing: true,
    };
  }
  const list = picks('radio', screens.map(({ id }) => ({ value: id, title: say.screens[id][0], more: say.screens[id][1], picture: `<svg viewBox="0 0 370 208">${screenArt(id)}</svg>` })), [Setup.data().screen], () => page.touch());
  return { body: [list.root], answer: () => (list.chosen[0] ? { patch: { screen: list.chosen[0] } } : { say: say.screenFirst }) };
});

// ── when it is on: 15 minutes a press, or typed ──
Pages.hours = question('hours', { title: SAY.setup.hours, show: 'clock' }, (page) => {
  const say = SAY.setup;
  const heard = el('p', { class: 'unseen', role: 'status' });      // a press on + or - changes a box the keyboard is not in
  const STEP = 15;

  function time(id, which, hhmm) {
    let at = Clock.minutes(hhmm);                                  // the last good time
    const box = el('input', { type: 'text', id, autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'how told', 'data-key': id });
    const show = () => { box.value = Clock.words(at); box.setAttribute('aria-invalid', 'false'); };
    const put = (min) => { at = min; show(); page.touch(); draw(); };
    /** Take what is typed: false when it is no time. */
    function take() {
      const read = Clock.read(box.value);
      if (read === null) { box.setAttribute('aria-invalid', 'true'); return false; }
      if (read !== at) put(read); else show();
      return true;
    }
    function step(by) {
      take();
      const next = by > 0 ? Math.floor(at / STEP) * STEP + STEP : Math.ceil(at / STEP) * STEP - STEP;
      if (next >= 0 && next < Clock.DAY) put(next);
      heard.textContent = `${which}, ${Clock.words(at)}`;
    }
    box.addEventListener('input', () => page.touch());
    box.addEventListener('change', () => { if (!take()) page.tell({ ok: false, say: say.badTime }); });
    box.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      step(event.key === 'ArrowUp' ? 1 : -1);
    });
    const press = (by, sign, label) => button(sign, () => step(by), { look: 'step', key: `${id} ${sign}`, 'aria-label': fill(label, { which }) });
    show();
    return { box, take, get at() { return at; }, root: el('div', { class: 'time' }, el('label', { for: id }, which), press(-1, '\u2212', say.earlier), box, press(1, '+', say.later)) };
  }
  const { start, end } = Setup.hours();
  const from = time('from', say.from, start);
  const to = time('to', say.to, end);
  function draw() { page.clock = { from: from.at, to: to.at }; page.app.fit(); }
  page.clock = { from: from.at, to: to.at };

  const wrong = (one, words) => { one.box.setAttribute('aria-invalid', 'true'); one.box.focus(); return { say: words }; };
  return {
    body: [el('p', { class: 'see' }, say.hoursMore), from.root, to.root, el('p', { class: 'or', id: 'how' }, say.typeToo), heard],
    answer() {
      for (const one of [from, to]) if (!one.take()) return wrong(one, say.badTime);
      if (to.at <= from.at) return wrong(to, say.backwards);
      return { patch: { hours: { start: Clock.hhmm(from.at), end: Clock.hhmm(to.at) } } };
    },
  };
});

// ── after club ──
Pages.off = question('off', { title: SAY.setup.off, show: 'laptop' }, (page) => {
  const say = SAY.setup;
  const list = picks('radio', [{ value: 'yes', title: fill(say.offYes, { at: Setup.offAt() }), more: say.offMore }, { value: 'no', title: say.offNo }], [Setup.off() ? 'yes' : 'no'], () => page.touch());
  return { body: [list.root], answer: () => (list.chosen[0] ? { patch: { offAfterClub: list.chosen[0] === 'yes' } } : { say: say.offFirst }) };
});
