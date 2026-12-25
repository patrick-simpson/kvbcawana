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
    const say = (answered) => toldPlace.replaceChildren(...[told(answered)].filter(Boolean));
    async function press(name, value) {
      say(null);
      const answered = await app.act(name, value);
      say(answered);
      if (name === 'allow-full-reset' && answered && answered.ok) read();   // its line says something else now
    }
    const small = (label, name) => button(label, () => press(name), { look: 'small', key: name });
    const { scene } = app.state;

    const root = sheetPage(app, 'owner', own.title, null, el('p', { class: 'see' }, own.under), facts,
      el('div', { class: 'btns' }, scene.printer && small(own.restart, 'start-printing'), small(own.update, 'look-for-update'), small(own.log, 'open-log'), small(own.settings, 'open-settings-page')),
      toldPlace, more);

    /** The check-in page's address, and a box to change it. */
    function address(url) {
      const place = el('div', { class: 'setting' });
      const show = () => place.replaceChildren(el('p', {}, el('b', {}, own.address), ' ', el('span', { class: 'mono' }, url || own.noAddress)),
        button(own.change, () => { place.replaceChildren(form); box.value = url || ''; box.focus(); }, { look: 'small', key: 'address' }));
      const box = el('input', { type: 'text', inputmode: 'url', spellcheck: 'false', autocomplete: 'off', 'aria-label': own.address });
      const form = el('form', {}, el('label', {}, el('b', {}, own.address), box), el('div', { class: 'btns' },
        el('button', { type: 'submit', class: 'btn main small' }, el('span', {}, own.save)), button(own.keep, () => { show(); place.querySelector('.btn').focus(); }, { look: 'small' })));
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
