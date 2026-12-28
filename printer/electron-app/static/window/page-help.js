// Help: what static/help.json says, and nothing else. The list has the card for what is wrong right now
// first, then the paper way, then the rest. A card is a page of its own with numbered steps; a step that
// names one of the window's own buttons has that button beside it. The paper way is written large: it is
// read out loud, by one person to another, with children waiting.
'use strict';

let HELP = null;   // help.json, read once when the window starts (window.js)

const Help = {
  /** Read the cards. They are in the app itself, so this needs no internet. */
  async load() { HELP = await (await fetch('../help.json')).json(); },

  /**
   * A step as words and buttons. A name in [[ ]] that is a button of this window IS that button, right there
   * in the step, on a computer that has the job for it; any other name is bold words. `press` left out: words only.
   */
  text(step, state, press) {
    // "tap +" stays on one line: a + alone at the start of a line is easy to miss.
    return step.replace(' [[plus]]', '\u00a0[[plus]]').split(/(\[\[\w+\]\]\.?)/).filter(Boolean).map((part) => {
      const found = /^\[\[(\w+)\]\](\.?)$/.exec(part);
      if (!found) return whole(part);
      const name = HELP.names[found[1]];
      if (press && Help.works(name, state)) return button(name.text, () => press(name), { look: 'small', key: name.action || name.page });
      return [el('b', {}, name.text), found[2]];
    }).flat();
  },
  /** Can this computer do it, right now? */
  works(name, { answer, scene }) {
    if (name.page) return Object.hasOwn(Pages, name.page);
    if (!name.action) return false;
    if (name.action === 'sign-in') return true;                                                         // tags and Cast both need it
    if (name.action === 'looked-at-printer') return answer.id === 'check' || answer.id === 'checkmany';  // only when something asks
    return Boolean(['reload-screen', 'show-screen'].includes(name.action) ? scene.tv : scene.printer);
  },

  /** The steps of a card for this computer: one about a job it does not have is left out (help.json `needs`). */
  steps: (card, { scene }) => card.steps.filter((_, i) => {
    const job = (card.needs || {})[i + 1];
    return !job || Boolean({ tags: scene.printer, screen: scene.tv, shownow: scene.tv && scene.tv.shownow }[job]);
  }),

  /** What is wrong right now, as a card: '' while nothing is. */
  now: ({ answer, scene }) => (scene.mood === 'calm' ? '' : answer.card),

  /** The cards in the order this computer needs them. */
  order(state) {
    const all = ['paper', ...HELP.problems.map((card) => card.id)];
    const tvOnly = Boolean(state.scene.tv) && !state.scene.printer;
    const first = [Help.now(state), tvOnly && 'tv'].filter(Boolean);
    return [...new Set([...first, ...all])];
  },
  title: (id) => (id === 'paper' ? SAY.paperCard : HELP.problems.find((card) => card.id === id).title.replace(/\.$/, '')),
};

/** The answer in one line, for the top of every page that is not Home. */
const nowLine = ({ answer, scene }) => el('p', { class: 'now' }, mark(sentenceMark({ answer, scene })), el('span', {}, el('b', {}, SAY.now), ' ', answer.sentence));

/** A line of its own that follows the state: put it on a page, and call `set` with each new one. */
function followNow() {
  const place = el('div', { class: 'now-place' });
  let was = '';
  return { place, set(state) { const key = sentenceMark(state) + state.answer.sentence; if (key !== was) { was = key; place.replaceChildren(nowLine(state)); } } };
}

/** The list of cards. */
function helpList(app) {
  const now = followNow();
  const cards = el('ul', { class: 'cards' });
  let was = '';
  const root = el('main', { class: 'page help' }, el('div', { class: 'help-head' }, el('h1', { tabindex: '-1' }, SAY.whatIsWrong), now.place), cards);
  return {
    root,
    changed(state) {
      now.set(state);
      const order = Help.order(state).join();
      if (order + Help.now(state) === was) return;
      was = order + Help.now(state);
      cards.replaceChildren(...Help.order(state).map((id) => el('li', {}, el('button', { type: 'button', class: 'card', 'data-key': id, 'data-now': id === Help.now(state) ? 'yes' : 'no', click: () => app.go('help', id) },
        drawing('span', { class: 'picture' }, PICTURES[id]()), el('span', { class: 'card-title' }, id === Help.now(state) && el('em', {}, SAY.thisOne), Help.title(id))))));
    },
  };
}

/** What a page beside a picture has in common: the way back, the title, the answer in one line. */
function sheetPage(app, name, title, now, ...inside) {
  return el('main', { class: `page beside ${name}` }, el('div', { class: 'sheet-in' }, now && now.place, el('h1', { tabindex: '-1', id: 'title' }, title), ...inside));
}
const backToCards = (app) => el('div', { class: 'after' }, button(SAY.back, () => app.go('help'), { look: 'small' }));

/** The paper way: the same five steps, large. */
function paperPage(app) {
  return {
    root: el('main', { class: 'page beside paper-way' }, drawing('div', { class: 'blank-tag' }, blankTag()),
      el('div', { class: 'sheet-in' }, el('h1', { tabindex: '-1' }, HELP.paper.title), steps(HELP.paper.steps.map((step) => Help.text(step)), 'large'), backToCards(app))),
    show: 'sheet',
  };
}

/** One card. */
const STANDS_THERE = { signedout: 'lock', internet: 'sheet', closed: 'laptop', tv: 'tv' };
function helpCard(app, id) {
  const card = HELP.problems.find((one) => one.id === id);
  const { scene } = app.state;
  const now = followNow();
  const list = el('div');
  const toldPlace = el('div');
  async function press(name) {
    toldPlace.replaceChildren();
    if (name.page) { app.go(name.page); return; }
    const answered = await app.act(name.action);
    // "Sent", never "printed": the app cannot see the paper.
    tellIn(toldPlace, answered && name.action === 'print-test-tag' && answered.ok ? { ok: true, say: SAY.sentTag } : answered);
  }
  let was = '';
  const wanted = STANDS_THERE[id] || 'printer';
  return {
    root: sheetPage(app, 'help-card', card.title, now, el('p', { class: 'see' }, card.see), list, toldPlace,
      card.warning && el('p', { class: 'careful' }, mark('look'), el('span', {}, Help.text(card.warning, app.state, press))),
      card.note && el('p', { class: 'careful' }, mark('look'), el('span', {}, Help.text(card.note))), backToCards(app)),
    // A thing this computer does not have is not drawn beside its card.
    show: (wanted === 'printer' || wanted === 'tv') && !scene[wanted] ? 'laptop' : wanted,
    changed(state) {
      now.set(state);
      const key = [Help.steps(card, state).length, ...Object.values(HELP.names).map((name) => Help.works(name, state))].join();
      if (key === was) return;
      was = key;
      const on = list.contains(document.activeElement) && document.activeElement.getAttribute('data-key');
      list.replaceChildren(steps(Help.steps(card, state).map((step) => Help.text(step, state, press))));
      if (on) (list.querySelector(`[data-key="${on}"]`) || list.closest('.sheet-in').querySelector('h1')).focus({ preventScroll: true });
    },
  };
}

Pages.help = {
  layout: (card) => (Help.has(card) ? 'side' : 'strip'),
  open: (app, card) => (!Help.has(card) ? helpList(app) : card === 'paper' ? paperPage(app) : helpCard(app, card)),
};
Help.has = (card) => card === 'paper' || HELP.problems.some((one) => one.id === card);
