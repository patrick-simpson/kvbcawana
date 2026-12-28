// The window itself (docs/rules/printer-app.md, "the window's page"). It takes what window.kvbc
// (preload.cjs) sends, puts the right page up, and sends back the NAME of what was pressed. It decides
// nothing: what is wrong and what to do is src/answer.js, what may be drawn is src/window-scene.js.
// There is no timer in here: nothing happens until something is sent, pressed or resized.
'use strict';

const app = (() => {
  const kvbc = window.kvbc;
  const PAPER_WAVE = 44;            // from the table's edge down to where words may start
  const TABLE_LOW = 0.585;          // the table is never lower than this much of the window
  const TABLE_HIGH = 150;           // and never higher than this,
  const TABLE_TIGHT = 118;          // but for the few evenings when everything is wrong at once
  const main = document.getElementById('pages');
  const top = document.querySelector('.top');
  const paper = document.querySelector('.paper');

  let state = null;                 // the last { answer, scene, about }
  let at = { page: 'home', card: '' };
  let page = null;                  // what Pages[at.page].open() gave
  const going = new Set();          // the presses main.js is still busy with ("Fix it" can take two minutes)
  let said = '';

  /** The page and card to show for what was asked: anything unknown is Home. */
  const known = (name) => (Object.hasOwn(Pages, name) ? name : 'home');
  const layoutOf = ({ page: name, card }) => { const { layout } = Pages[name]; return typeof layout === 'function' ? layout(card) : layout; };

  /** Turn to a page. `answered`: what came of the press that turned here, when there is something to say. */
  function go(name, card = '', answered = null) {
    if (!state) return;
    const to = known(name);
    at = { page: known((Pages[to].turn && Pages[to].turn()) || to), card: String(card || '') };
    if (page && page.left) page.left();
    document.getElementById('alarm').replaceChildren();        // it was about the page before
    page = Pages[at.page].open(api, at.card);
    main.replaceChildren(page.root);
    document.body.dataset.page = at.page;
    document.body.dataset.layout = layoutOf(at);
    const home = at.page === 'home';
    top.replaceChildren(...(home
      ? [button(SAY.help, () => go('help'), { look: 'pill' }), button(SAY.setUp, () => go('setup'), { look: 'pill' })]
      : [button(SAY.close, () => go('home'), { look: 'pill close' })]));
    if (page.changed) page.changed(state);
    if (answered && answered.say && page.tell) page.tell(answered);
    fit();
    const keyboard = page.keyboard || main.querySelector('h1');
    if (keyboard) keyboard.focus({ preventScroll: true });
  }

  /** Make room for the words: the table stands as low as they let it, and the things as big as that allows. */
  function fit() {
    if (!state || !page) return;
    const width = window.innerWidth;
    const height = window.innerHeight;
    const layout = document.body.dataset.layout;
    let table = layout === 'side' ? Math.round(height * 0.74) : 106;
    const down = page.root.scrollTop;
    if (layout === 'home' || layout === 'both') {
      const left = () => height - PAPER_WAVE - [...page.root.children].reduce((sum, part) => sum + part.offsetHeight, 0);
      page.root.dataset.tight = page.root.dataset.scroll = 'no';   // without the scroll bar of the last draw: it makes the lines narrower, and then it never goes
      table = Math.max(TABLE_HIGH, left());
      if (left() < TABLE_HIGH) {                // smaller words and closer lines, before anybody has to scroll
        page.root.dataset.tight = 'yes';
        table = Math.max(TABLE_TIGHT, left());
      }
      page.root.dataset.scroll = left() < TABLE_TIGHT ? 'yes' : 'no';
      table = Math.round(Math.min(table, height * TABLE_LOW));
    }
    Stage.draw(page.scene ? page.scene(state.scene) : state.scene, {
      layout, table, width, height, side: paper.offsetLeft || Math.round(width * 0.365), show: page.show,
      name: (page.name === undefined ? state.about.name : page.name) || '', clock: page.clock,
    });
    if (down) page.root.scrollTop = down;       // somebody is reading further down
  }

  /**
   * Send the name of what was pressed. Gives what main.js answered, or null when there is nothing left to
   * say: the same press is still going on, or the window turned to another page. While one thing is going on,
   * everything else still works.
   */
  async function act(name, value) {
    if (name === 'show-paper-way') { go('help', 'paper'); return null; }   // these two are pages of this window
    if (name === 'show-help') { go('help', value); return null; }
    if (going.has(name)) return null;
    going.add(name);
    document.body.dataset.busy = 'yes';
    const from = page;
    let answered;
    try { answered = await (value === null || value === undefined ? kvbc.act(name) : kvbc.act(name, value)); } catch { answered = null; }
    going.delete(name);
    document.body.dataset.busy = going.size > 0 ? 'yes' : 'no';
    if (!answered) return { ok: false, say: SAY.failed };
    if (answered.page) {
      if (page === from) go(answered.page, answered.card, answered);     // never takes a page away that was opened meanwhile
      return null;
    }
    return answered;
  }

  async function signIn(passphrase) {
    try { return (await kvbc.setup.signIn(passphrase)) || { ok: false, say: '' }; } catch { return { ok: false, say: '' }; }
  }

  /** For a screen reader: the sentence, when it is a new one. Not for each tag that goes out. */
  function tell({ answer }) {
    const words = PRINTING_IS_FINE.includes(answer.id) ? 'ready' : `${answer.sentence} ${answer.small}`;
    if (words === said) return;
    const first = said === '';
    said = words;
    if (!first) aloud(`${answer.sentence} ${answer.small}`);
  }

  /** Without the quarter second of moving: the window as it opens, and while somebody drags its edge. */
  function still(work) {
    document.body.dataset.still = 'yes';
    work();
    void document.body.offsetWidth;            // the browser takes the new places in while nothing may move
    document.body.dataset.still = 'no';
  }

  function show(next) {
    const first = !state;
    state = next;
    document.body.dataset.mood = next.scene.mood;
    document.body.dataset.front = next.scene.front;
    tell(next);
    if (first) { still(() => go(at.page, at.card)); return; }
    if (page.changed) page.changed(next);
    fit();
  }

  /**
   * A click on a thing in the picture: a shortcut for a hand, never the only way (it is not for the
   * keyboard or a screen reader). A thing in trouble presses the big button, when that can do no harm;
   * any other opens its own page of Set up.
   */
  const MAY_PRESS = ['fix-printer', 'start-printing', 'look-again', 'reload-screen', 'set-up', 'choose-tv', 'show-screen'];
  function tapped(event) {
    const thing = event.target.closest('.thing');
    if (!thing) return;
    if (page.tapped) page.tapped(thing.dataset.thing);
    if (at.page !== 'home') return;
    const trouble = state.scene.mood === 'look' || state.scene.mood === 'stopped';
    const big = state.answer.button;
    if (trouble && thing.dataset.front === 'yes') {
      if (big && MAY_PRESS.includes(big.action)) main.querySelector(`[data-key="${big.action}"]`).click();
      return;
    }
    const setUp = { printer: 'printer', tv: 'screen', laptop: 'setup' }[thing.dataset.thing];
    if (setUp && Object.hasOwn(Pages, setUp)) go(setUp);
  }

  const api = { get state() { return state; }, get kvbc() { return kvbc; }, go, act, signIn, fit };

  async function start() {
    const stage = document.querySelector('.stage');
    Stage.build(stage);
    stage.addEventListener('click', tapped);
    window.addEventListener('resize', () => still(fit));
    document.addEventListener('visibilitychange', () => { if (document.hidden && page && page.away) page.away(); });
    document.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || at.page === 'home' || !page || event.defaultPrevented) return;
      if (page.back) page.back(); else go('home');
    });
    kvbc.onState(show);
    kvbc.onPage((to) => { if (!to) return; if (state) go(to.page, to.card); else at = { page: known(to.page), card: to.card || '' }; });
    // The words are measured to place the picture, so the kit's fonts come first. Without them it still opens.
    await Help.load().catch(() => { delete Pages.help; });    // in the app itself, so this cannot fail; if it does, Home still says what to do
    await Setup.load(kvbc);                                   // so that a computer that is not set up opens at its first question
    try { await Promise.all(['400 20px "Paytone One"', '400 20px "Londrina Solid"', '400 16px "Figtree"'].map((font) => document.fonts.load(font))); } catch { /* the plain fonts, then */ }
    kvbc.ready();
  }
  start();
  return api;
})();
