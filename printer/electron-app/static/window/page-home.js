// Home: the answer of src/answer.js, as it is. One sentence, clearly the biggest; one line under it; the
// buttons; each job of this computer in a line of its own; and, when tags have to be written by hand, how.
//
// It is four boxes that stay where they are (window.css places them). A box is drawn again only when what
// is in it changed, so a new state never takes the keyboard, or a half typed passphrase, away from anybody.
'use strict';

/** A tag going out is a normal evening: these three look the same but for the sentence. */
const PRINTING_IS_FINE = ['ready', 'printing', 'printingcount'];
const SIGN_IN_HERE = ['signedout', 'castout'];
/** Buttons that are there, but that nobody has to press: white, not yellow. */
const NO_HURRY = ['hide-screen', 'reload-screen', 'look-again'];

/** The mark of the sentence: the answer's level, calm when the picture is calm. */
function sentenceMark({ answer, scene }) {
  if (answer.id === 'hello' || answer.id === 'nojob') return 'ask';
  if (PRINTING_IS_FINE.includes(answer.id)) return 'ready';
  if (scene.mood === 'unknown') return 'unknown';
  const front = scene[scene.front];
  return front && front.tone === 'bad' ? 'stopped' : answer.level;
}

Pages.home = {
  layout: 'home',
  open(app) {
    let state = app.state;
    let toldNow = null;      // what came of the last press
    let asking = false;      // a test tag was sent: did it come out?
    let signing = false;
    const drawn = new Map();

    const box = (name, tag = 'div') => el(tag, { class: `box ${name}` });
    const answerBox = box('answer');
    const doBox = box('do');
    const jobsBox = box('jobs');
    const untilBox = box('until');
    const foot = box('foot', 'footer');
    const root = el('main', { class: 'page home' }, el('div', { class: 'home-in' }, answerBox, el('div', { class: 'cols' }, doBox, jobsBox, untilBox)), foot);

    /** Draw one box again if `about` changed, and leave the keyboard where it was. */
    function redraw(node, about, make) {
      const key = JSON.stringify(about);
      if (drawn.get(node) === key) return;
      drawn.set(node, key);
      const on = node.contains(document.activeElement) ? document.activeElement : null;
      const onKey = on && on.getAttribute('data-key');
      node.replaceChildren(...[make()].flat().filter(Boolean));
      if (!on) return;
      const same = onKey && [...node.querySelectorAll('[data-key]')].find((x) => x.getAttribute('data-key') === onKey);
      (same || answerBox.querySelector('h1')).focus({ preventScroll: true });
    }

    async function press(action, value) {
      toldNow = null;
      const answered = await app.act(action, value);
      if (!answered) return;               // it is doing that already, or the window turned to another page
      if (action === 'print-test-tag' && answered.ok) asking = true;
      else toldNow = answered.say ? answered : null;
      draw();
    }
    /** The button for one of the answer's actions. */
    const actionButton = (a, look) => button(a.label, () => press(a.action, a.value), { look, key: a.action });
    /** "Write tags by hand" stands with the steps it is about, not with the button that ends the trouble. */
    const isByHand = (a) => Boolean(a) && a.action === 'show-paper-way' && state.answer.until.length > 0;

    // ── the passphrase, right here when that is what is wrong ──
    const passBox = el('input', { type: 'password', name: 'passphrase', autocomplete: 'off', 'data-key': 'passphrase', 'aria-describedby': 'told' });
    const form = el('form', { class: 'sign' },
      el('label', {}, el('span', {}, SAY.passphrase), passBox),
      el('button', { type: 'submit', class: 'btn main big', 'data-key': 'sign-in' }, el('span', {}, SAY.signIn)));
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (signing) return;
      const typed = passBox.value;
      if (!typed.trim()) { say({ ok: false, say: SAY.typeFirst }); passBox.focus(); return; }
      signing = true;
      form.querySelector('.btn span').textContent = SAY.signingIn;
      const answered = await app.signIn(typed);
      signing = false;
      form.querySelector('.btn span').textContent = SAY.signIn;
      passBox.value = '';                  // never kept, right or wrong
      say(answered.ok ? { ok: true, say: answered.say || SAY.signedIn } : { ok: false, say: answered.say || SAY.failed });
      if (!answered.ok) passBox.focus();
    });
    const toldPlace = el('div', { id: 'told' });
    function say(what) { toldNow = what; draw(); }

    // ── the boxes ──
    function whatToDo({ answer, scene }) {
      if (asking) {
        return [el('p', { class: 'ask' }, SAY.askTag), el('div', { class: 'btns' },
          button(SAY.yes, () => { asking = false; draw(); }, { look: 'main big' }),
          button(SAY.no, () => app.go('help', 'stopped'), { look: 'big' })), toldPlace];
      }
      const rows = [];
      const first = answer.button && actionButton(answer.button, NO_HURRY.includes(answer.button.action) && answer.level !== 'look' && answer.level !== 'stopped' ? 'big' : 'main big');
      const second = answer.second && !isByHand(answer.second) && actionButton(answer.second, '');
      const visitor = mayCast(state) && !(scene.solo && answer.rows.length === 1) && link(SAY.visitor, () => press('start-cast'), { key: 'start-cast' });
      const quiet = [
        PRINTING_IS_FINE.includes(answer.id) && link(SAY.testTag, () => press('print-test-tag'), { key: 'print-test-tag' }),
        visitor,
        castIsUp(state) && link(SAY.controls, () => press('open-cast-controls'), { key: 'open-cast-controls' }),
      ].filter(Boolean);
      if (SIGN_IN_HERE.includes(answer.id)) rows.push(form, second && el('div', { class: 'btns' }, second));
      else if (PRINTING_IS_FINE.includes(answer.id)) {
        rows.push(el('div', { class: 'btns' }, first, button(SAY.noTag, () => app.go('help', 'one'), { look: 'big' })));
      } else if (first || second) rows.push(el('div', { class: 'btns' }, first, second));
      return [...rows, quiet.length > 0 && el('div', { class: 'quiet' }, quiet), toldPlace];
    }

    function jobs({ answer, scene }) {
      // A TV with nothing wrong and nothing else to say: the place for the one thing people come to it for.
      if (answer.rows.length === 1) {
        return scene.solo && mayCast(state) ? [el('p', { class: 'ask' }, SAY.visiting), button(SAY.visitor, () => press('start-cast'), { key: 'start-cast' })] : [];
      }
      // A button that is up there already is not here again; and nothing pressed during an update would last.
      const big = [answer.button, answer.second].filter(Boolean).map((b) => b.action + b.value);
      const own = ({ level, action }, i) => {
        if (!action || answer.id === 'updating' || big.includes(action.action + action.value)) return null;
        const pressed = () => press(action.action, action.value);
        // Nothing is wrong with this job, so its button is a quiet one: nobody should take the TV down by mistake.
        return level === 'ready' ? link(action.label, pressed, { key: `row ${i}` }) : button(action.label, pressed, { look: 'small', key: `row ${i}` });
      };
      return [el('ul', {}, answer.rows.map((row, i) => jobRow(row.level, row.job, row.text, own(row, i))))];
    }

    function draw() {
      const { answer, scene, about } = state;
      const level = sentenceMark(state);
      redraw(answerBox, [level, answer.sentence, answer.small], () => [
        el('h1', { tabindex: '-1' }, mark(level), el('span', {}, answer.sentence)), answer.small && el('p', { class: 'small' }, answer.small)]);
      if (scene.mood !== 'calm') asking = false;             // trouble says enough by itself
      redraw(doBox, [asking, answer.id, answer.button, answer.second, answer.until.length, answer.rows.length, mayCast(state), castIsUp(state)], () => whatToDo(state));
      redraw(toldPlace, toldNow, () => told(toldNow));
      redraw(jobsBox, [answer.rows, answer.id, answer.button, answer.second, mayCast(state)], () => jobs(state));
      redraw(untilBox, [answer.until, answer.second], () => (answer.until.length
        ? [el('div', { class: 'until-head' }, el('h2', {}, SAY.until), isByHand(answer.second) && actionButton(answer.second, 'small')), steps(answer.until, 'compact')] : []));
      redraw(foot, [about, answer.looked], () => [el('p', {}, about.name && el('b', {}, about.name), answer.looked),
        el('p', {}, about.updateLine || (about.version && `Version ${about.version}`)), link(SAY.forOwner, () => app.go('owner'), { key: 'owner' })]);
      root.dataset.until = answer.until.length ? 'yes' : 'no';
      root.dataset.buttons = answer.button || answer.second || asking ? 'yes' : 'no';
      app.fit();
    }

    return {
      root,
      tell: say,
      changed(next) {
        // An old "that worked" or "that did not" is over once something else is true.
        if (next.answer.id !== state.answer.id) { toldNow = null; if (!PRINTING_IS_FINE.includes(next.answer.id)) asking = false; }
        state = next;
        draw();
      },
    };
  },
};

/** Cast is on the TV now, so its controls can be opened. */
const castIsUp = ({ scene }) => Boolean(scene.tv) && scene.tv.shows === 'cast';

/** Cast can be put on: this computer has a TV, nothing is wrong, and Cast is not on already. */
function mayCast({ answer, scene }) {
  return Boolean(scene.tv) && scene.mood === 'calm' && !['hello', 'nojob', 'shutdown'].includes(answer.id) && scene.tv.shows !== 'cast' && scene.tv.name !== 'Cast';
}
