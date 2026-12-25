// "For the owner": what the technician wants to see (the version, the addresses, the files, whatever
// kvbc.owner() gives) and the few things nobody needs on a club night. The one page where a technical word
// is fine. It reads its facts once, when it is opened; closing and opening it reads them again.
'use strict';

Pages.owner = {
  layout: 'side',
  open(app) {
    const own = SAY.owner;
    const facts = el('dl', { class: 'facts' });
    const more = el('div');
    const toldPlace = el('div', { class: 'told-place' });
    const say = (answered) => tellIn(toldPlace, answered);
    async function press(name, value) {
      say(null);
      const answered = await app.act(name, value);
      say(answered);
      if (name === 'allow-full-reset' && answered && answered.ok) read();   // its line says something else now
    }
    /** A restart waits for a tag that is printing, a minute at most: the page says so until the answer is here. */
    let restarting = false;
    async function restart() {
      if (restarting) return;
      restarting = true;
      say(null);
      app.kvbc.owner().then((now) => { if (restarting && now && now.tagPrinting) say({ ok: true, say: own.tagFirst }); }, () => {});
      const answered = await app.act('restart-printing');
      restarting = false;
      say(answered);
    }
    const small = (label, name, does = () => press(name)) => button(label, does, { look: 'small', key: name });
    const { scene } = app.state;

    const root = sheetPage(app, 'owner', own.title, null, el('p', { class: 'see' }, own.under), facts,
      el('div', { class: 'btns' }, scene.printer && small(own.restart, 'restart-printing', restart), small(own.update, 'look-for-update'), small(own.log, 'open-log'), small(own.settings, 'open-settings-page')),
      toldPlace, more);

    /** The check-in page's address, and a box to change it. */
    function address(url) {
      const place = el('div', { class: 'setting' });
      const show = () => place.replaceChildren(el('p', {}, el('b', {}, own.address), ' ', el('span', { class: 'mono' }, url || own.noAddress)),
        button(own.change, () => { place.replaceChildren(form); box.value = url || ''; box.focus(); }, { look: 'small', key: 'address' }));
      const box = el('input', { type: 'text', inputmode: 'url', spellcheck: 'false', autocomplete: 'off', 'aria-label': own.address });
      const form = el('form', {}, el('label', {}, el('b', {}, own.address), box), el('div', { class: 'btns' },
        sendButton(own.save, 'main small'), button(own.keep, () => { show(); place.querySelector('.btn').focus(); }, { look: 'small' })));
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        let saved;
        try { saved = await app.kvbc.setup.save({ checkinUrl: box.value.trim() }); } catch { saved = null; }
        say(saved && saved.ok ? { ok: true, say: saved.say || own.saved } : { ok: false, say: (saved && saved.say) || SAY.failed });
        if (!saved || !saved.ok) { box.focus(); return; }
        url = (saved.state && saved.state.checkinUrl) || box.value.trim();
        show();
        place.querySelector('.btn').focus();
      });
      show();
      return place;
    }

    /** Open by itself when Windows starts. The box shows what is so: it goes back when that did not work. */
    function boot(on) {
      const check = el('input', { type: 'checkbox' });
      check.checked = on;
      check.addEventListener('change', async () => {
        const wanted = check.checked;
        const answered = await app.act('start-with-windows', wanted ? 'on' : 'off');
        say(answered);
        if (!answered || !answered.ok) check.checked = !wanted;
      });
      return el('label', { class: 'setting check' }, check, el('span', {}, own.boot));
    }

    const reset = (is) => el('div', { class: 'setting' }, el('p', {}, el('b', {}, own.resetTitle), ' ', is === 'ready' ? own.resetReady : own.resetWhat),
      is !== 'ready' && button(is === 'old' ? own.resetOld : own.resetSetUp, () => press('allow-full-reset'), { look: 'small', key: 'allow-full-reset' }));

    async function read() {
      facts.replaceChildren(el('dd', {}, own.reading));
      let given;
      try { given = await app.kvbc.owner(); } catch { given = null; }
      if (!given || !Array.isArray(given.rows)) { facts.replaceChildren(el('dd', {}, own.unread)); return; }
      facts.replaceChildren(...given.rows.flatMap(([label, value]) => [el('dt', {}, label), el('dd', {}, value)]));
      more.replaceChildren(...[
        scene.printer && address(given.checkinUrl),
        boot(given.startWithWindows === 'on'),
        scene.printer && given.fullReset && reset(given.fullReset),
      ].filter(Boolean));
    }
    read();
    return { root, show: 'laptop', tell: say };
  },
};
