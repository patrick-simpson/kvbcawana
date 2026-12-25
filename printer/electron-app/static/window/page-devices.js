// Two questions about what is connected to this computer: which printer the name tags come out of, and
// which TV shows the screen. Both show what Windows has right now and can look again. Neither chooses for
// anybody: only a printer that main.js calls the likely one (src/printer-pick.js), or the one screen of a
// computer that only runs a TV, is chosen already, and the page says why. The frame: page-question.js.
'use strict';

// ── which one prints the name tags? ──
Pages.printer = question('printer', { title: SAY.setup.printer, show: 'printer' }, (page) => {
  const say = SAY.setup;
  const current = Setup.data().printerName;
  const place = el('div', { class: 'devices' });
  const warn = el('div', { role: 'status' });
  let list = null;          // null: not known, because the app is still looking or could not look
  let failed = false;
  let lists = [];           // the choices on the page: the label printers, and the folded others
  let picked = current;
  let looks = 0;

  const kindOf = (name) => ((list || []).find((p) => p.name === name) || { kind: '' }).kind;
  const more = (p) => [p.likely && say.likely, !page.first && p.chosen && say.inUse].filter(Boolean).join(' ') || { label: say.labelKind, sheet: say.sheetKind, other: say.otherKind }[p.kind];
  /** The picture: the real one while it is about the printer in use, else a plain one of its kind. */
  page.scene = (scene) => (scene.printer && picked && picked === current ? scene : { ...scene, printer: { tone: 'none', kind: /d450/i.test(picked) ? 'd450' : 'other', tag: 'none' } });

  function choose(name) {
    picked = name;
    for (const one of lists) one.set([name]);        // two lists on the page, and one choice
    const kind = kindOf(name);
    warn.replaceChildren(...(kind === 'sheet' || kind === 'other' ? [el('p', { class: 'careful' }, mark('look'), el('span', {}, kind === 'sheet' ? say.sheetWarn : say.otherWarn))] : []));
  }
  const lookAgain = (look) => button(say.lookAgain, () => search(true), { look, key: 'again' });

  function draw() {
    if (!list) { place.replaceChildren(failed ? el('div', { class: 'btns' }, lookAgain('')) : el('p', { class: 'see', role: 'status' }, say.looking)); return; }
    const make = (some) => {
      const one = picks('radio', some.map((p) => ({ value: p.name, title: p.name, more: more(p) })), [picked], (box) => {
        page.touch();
        choose(one.chosen[0]);
        page.app.fit();
        box.closest('.pick').scrollIntoView({ block: 'nearest' });      // a warning under the list takes room from it
      });
      lists.push(one);
      return one.root;
    };
    lists = [];
    const on = el('p', { class: 'see' }, say.printerOn);
    const labels = list.filter((p) => p.kind === 'label');
    const others = list.filter((p) => p.kind !== 'label');
    const gone = !page.first && current && !list.some((p) => p.name === current);
    place.replaceChildren(...[
      gone && el('p', { class: 'careful' }, mark('look'), el('span', {}, fill(say.printerGone, { name: current }))),
      ...(labels.length > 0
        ? [on, make(labels), el('div', { class: 'again' }, el('p', {}, say.notInList), lookAgain('small'))]
        : [el('p', { class: 'none' }, mark('stopped'), el('b', {}, say.noPrinter)), steps([say.turnOn, say.wait, say.pressLook]), el('div', { class: 'btns' }, lookAgain('')), el('p', { class: 'or' }, say.stillNot)]),
      others.length > 0 && el('details', { class: 'others', open: others.some((p) => p.name === picked) }, el('summary', {}, say.others), make(others)),
    ].filter(Boolean));
  }

  async function search(again) {
    const mine = ++looks;
    if (again) page.tell(null);
    let got;
    try { got = await page.app.kvbc.setup.printers(); } catch { got = null; }
    if (page.gone || mine !== looks) return;
    const on = place.contains(document.activeElement) && document.activeElement.getAttribute('data-key');
    failed = !Array.isArray(got);
    if (failed) page.tell({ ok: false, say: SAY.failed });
    else {
      list = got;
      if (again) page.tell(list.some((p) => p.kind === 'label') ? { ok: true, say: say.looked } : { ok: false, say: say.stillNone });
      // Nobody has chosen: the one that is in use, else the only likely one, else nothing.
      if (!list.some((p) => p.name === picked)) picked = '';
      const likely = list.filter((p) => p.likely);
      if (!picked && !page.touched && likely.length === 1) picked = likely[0].name;
    }
    draw();
    choose(picked);
    const same = on && [...place.querySelectorAll('[data-key]')].find((node) => node.getAttribute('data-key') === on);
    if (on) (same || page.root.querySelector('h1')).focus({ preventScroll: true });
    page.app.fit();
  }
  draw();
  search(false);
  return {
    body: [place],
    note: warn,
    answer: () => (picked ? { patch: { printerName: picked } } : { say: say.printerFirst }),
    refused: () => { search(false); },
  };
});

// ── which TV? The numbers on the page are the ones the real screens show for a moment ──
Pages.tv = question('tv', { title: SAY.setup.tv, show: 'tv' }, (page) => {
  const say = SAY.setup;
  const place = el('div', { class: 'devices' });
  const { print } = Setup.data();
  let list;

  function draw() {
    const { monitors, monitorGone } = Setup.now;
    const is = list ? list.chosen[0] : String(Setup.data().monitorId ?? '');
    const here = monitors.some((m) => String(m.id) === is) ? is : '';
    const only = monitors.length === 1;
    // A computer that runs a TV and has one screen: that one. At the check-in desk the one screen is its own.
    const chosen = here || (only && !print && !monitorGone ? String(monitors[0].id) : '');
    list = picks('radio', monitors.map((m) => ({ value: String(m.id), title: m.label, more: fill(m.primary && !only ? say.numberMain : say.number, { n: m.n }), picture: numberedTv(m.n) })), [chosen], () => page.touch());
    const warning = !page.first && monitorGone ? say.tvGone : only && print ? say.tvOne : '';
    place.replaceChildren(...[warning && el('p', { class: 'careful' }, mark('look'), el('span', {}, warning)), list.root].filter(Boolean));
  }
  draw();
  const numbers = () => { page.tell({ ok: true, say: say.numbersUp }); Promise.resolve(page.app.kvbc.setup.identify()).catch(() => page.tell({ ok: false, say: SAY.failed })); };
  async function again() {
    page.tell(null);
    page.touched = true;               // so that the page is not opened again under the person's hand
    await Setup.load(page.app.kvbc);
    if (page.gone) return;
    draw();
    page.tell({ ok: true, say: say.looked });
  }
  return {
    body: [el('p', { class: 'see' }, say.tvMore), place, el('div', { class: 'btns' }, button(say.numbers, numbers, { look: 'small' }), button(say.lookAgain, again, { look: 'small' }))],
    skip: page.first && { label: say.tvLater, more: Setup.now.monitors.length > 1 ? say.tvLaterMore : say.tvLaterOne, patch: { monitorId: null, tvLater: true } },
    answer: () => (list.chosen[0] ? { patch: page.first ? { monitorId: Number(list.chosen[0]), tvLater: false } : { monitorId: Number(list.chosen[0]) } } : { say: say.tvFirst }),
    refused: draw,
  };
});
