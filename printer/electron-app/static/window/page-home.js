// Home: the answer of src/answer.js, as it is. One sentence, clearly the biggest; one line under it; the
// buttons; each job of this computer in a line of its own; and, when tags have to be written by hand, how.
//
// It is four boxes that stay where they are (window.css places them). A box is drawn again only when what
// is in it changed, so a new state never takes the keyboard, or a half typed passphrase, away from anybody.
'use strict';

/**
 * A tag going out is a normal evening: these three look the same but for the sentence. Their words take the same
 * room too, whichever of them there are (data-fine, window.css), so the table and the buttons stay where they are.
 */
const PRINTING_IS_FINE = ['ready', 'printing', 'printingcount'];
/** "Did a tag come out?" stays up through these: the printer goes quiet for a moment, and the app looks again. */
const CAN_STILL_ASK = [...PRINTING_IS_FINE, 'testfirst', 'checking', 'starting'];
const SIGN_IN_HERE = ['signedout', 'castout'];
/** Buttons that are there, but that nobody has to press: white, not yellow. */
const NO_HURRY = ['hide-screen', 'reload-screen', 'look-again', 'stop-cast'];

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

    const box = (name, tag = 'div') => el(tag, { class: `box ${name}` });
    const answerBox = box('answer');
    const doBox = box('do');
    const jobsBox = box('jobs');
    const untilBox = box('until');
    const foot = box('foot', 'footer');
    const root = el('main', { class: 'page home' }, el('div', { class: 'home-in' }, answerBox, el('div', { class: 'cols' }, doBox, jobsBox, untilBox)), foot);

    const redraw = redrawer(() => answerBox.querySelector('h1'));

    async function press(action, value) {
      toldNow = null;
      const answered = await app.act(action, value);
      if (!answered) return;               // it is doing that already, or the window turned to another page
      if (action !== 'print-test-tag' || !answered.ok) { say(answered); return; }
      asking = true;
      draw();
      aloud(SAY.askTag);
    }
    /** The button for one of the answer's actions. */
    const actionButton = (a, look) => button(a.label, () => press(a.action, a.value), { look, key: a.action });
    /** "Write tags by hand" stands with the steps it is about, not with the button that ends the trouble. */
    const isByHand = (a) => Boolean(a) && a.action === 'show-paper-way' && state.answer.until.length > 0;

    // ── the passphrase, right here when that is what is wrong ──
    const passBox = el('input', { type: 'password', name: 'passphrase', autocomplete: 'off', 'data-key': 'passphrase', 'aria-describedby': 'told' });
    const form = el('form', { class: 'sign' },
      el('label', {}, el('span', {}, SAY.passphrase), passBox),
      sendButton(SAY.signIn, 'main big'));
    const send = signInWith(app, passBox, form.querySelector('.btn span'));
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const answered = await send();
      if (answered) say(answered);
    });
    const toldPlace = el('div', { id: 'told' });
    /** What came of a press. It is said each time: the same wrong passphrase twice, too. */
    function say(what) {
      toldNow = what.say ? what : null;
      draw();
      if (toldNow) aloud(what.say, what.ok);
    }

    // ── the boxes ──
    function whatToDo({ answer, scene }) {
      const rows = [];
      const first = answer.button && actionButton(answer.button, NO_HURRY.includes(answer.button.action) && answer.level !== 'look' && answer.level !== 'stopped' ? 'big' : 'main big');
      const second = answer.second && !isByHand(answer.second) && actionButton(answer.second, '');
      const visitor = mayCast(state) && !(scene.solo && answer.rows.length === 1) && link(SAY.visitor, () => press('start-cast'), { key: 'start-cast' });
      const mayStop = mayStopCast(state);
      // The longest list needs the room itself. What Cast is can wait; its button stays.
      const castSaid = mayStop && answer.rows.length < 6;
      const quiet = [
        PRINTING_IS_FINE.includes(answer.id) && link(SAY.testTag, () => press('print-test-tag'), { key: 'print-test-tag' }),
        visitor,
        castIsUp(state) && link(SAY.controls, () => press('open-cast-controls'), { key: 'open-cast-controls' }),
        mayStop && link(SAY.stopCast, () => press('stop-cast'), { key: 'stop-cast', 'aria-describedby': castSaid ? 'cast-is' : null }),
      ].filter((a) => a && (!asking || a.getAttribute('data-key') === 'stop-cast'));
      if (SIGN_IN_HERE.includes(answer.id)) rows.push(form, second && el('div', { class: 'btns' }, second));
      else if (PRINTING_IS_FINE.includes(answer.id)) {
        rows.push(el('div', { class: 'btns' }, first, button(SAY.noTag, () => app.go('help', 'one'), { look: 'big', 'aria-describedby': asking ? null : 'no-tag' })),
          !asking && el('p', { class: 'hint', id: 'no-tag' }, el('b', {}, SAY.noTag), ' ', SAY.noTagHint));
      } else if (first || second) rows.push(el('div', { class: 'btns' }, first, second));
      const offers = (action) => [answer.button, answer.second].some((a) => a && a.action === action);
      // The yellow button ends the note for good, so what has to be done before it stands over it.
      if (offers('looked-at-printer')) rows.unshift(el('p', { class: 'ask', id: 'count-first' }, SAY.countFirst));
      // This button does not print by itself: the child is picked on the check-in page.
      if (offers('print-missing-tag')) rows.push(el('p', { class: 'hint' }, SAY.missingHint));
      // The question takes the place of the small lines only: the desk's own two buttons never go away for it.
      const question = asking && el('div', { class: 'asked' }, el('p', { class: 'ask' }, SAY.askTag), el('div', { class: 'btns' },
        button(SAY.yes, () => { asking = false; draw(); }, { look: 'small' }), button(SAY.no, () => app.go('help', 'stopped'), { look: 'small' })));
      return [...rows, question, quiet.length > 0 && el('div', { class: 'quiet' }, quiet), castSaid && el('p', { class: 'hint cast-is', id: 'cast-is' }, SAY.castIs), toldPlace];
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
      const { answer, about } = state;
      const level = sentenceMark(state);
      const fine = PRINTING_IS_FINE.includes(answer.id);
      redraw(answerBox, [level, answer.sentence, answer.small, fine], () => [
        el('h1', { tabindex: '-1' }, mark(level), el('span', {}, answer.sentence)), (answer.small || fine) && el('p', { class: 'small' }, answer.small)]);
      if (!CAN_STILL_ASK.includes(answer.id)) asking = false;             // trouble says enough by itself
      redraw(doBox, [asking, answer.id, answer.button, answer.second, answer.until.length, answer.rows.length, mayCast(state), castIsUp(state), mayStopCast(state)], () => whatToDo(state));
      redraw(toldPlace, toldNow, () => told(toldNow));
      redraw(jobsBox, [answer.rows, answer.id, answer.button, answer.second, mayCast(state)], () => jobs(state));
      redraw(untilBox, [answer.until, answer.second], () => (answer.until.length
        ? [el('div', { class: 'until-head' }, el('h2', {}, SAY.until), isByHand(answer.second) && actionButton(answer.second, 'small')), steps(answer.until, 'compact')] : []));
      redraw(foot, [about, answer.looked], () => [el('p', {}, about.name && el('b', {}, about.name), answer.looked),
        el('p', {}, about.updateLine || (about.version && `Version ${about.version}`)), link(SAY.forOwner, () => app.go('owner'), { key: 'owner' })]);
      root.dataset.until = answer.until.length ? 'yes' : 'no';
      root.dataset.fine = fine ? 'yes' : 'no';
      root.dataset.buttons = answer.button || answer.second || asking ? 'yes' : 'no';
      app.fit();
    }

    return {
      root,
      tell: say,
      /** Nobody is looking any more, so nobody is going to say if that test tag came out. */
      away() { asking = false; draw(); },
      changed(next) {
        // An old "that worked" or "that did not" is over once something else is true.
        if (next.answer.id !== state.answer.id) toldNow = null;
        state = next;
        draw();
      },
    };
  },
};

/** Cast is on the TV now, so its controls can be opened. */
const castIsUp = ({ scene }) => Boolean(scene.tv) && scene.tv.shows === 'cast';

/** Cast is what this TV is for right now, whether anything of it can be seen or not. */
const castIsChosen = ({ scene }) => Boolean(scene.tv) && scene.tv.name === 'Cast';

/**
 * Cast can be stopped whatever else is wrong: with a line of its own when no button does it already. One job
 * alone has no line in the list, so its button there does not count.
 */
function mayStopCast(state) {
  const { button: first, second, rows, id } = state.answer;
  const there = [first, second, ...(rows.length > 1 ? rows.map((row) => row.action) : [])];
  return castIsChosen(state) && id !== 'updating' && !there.some((a) => a && a.action === 'stop-cast');
}

/**
 * Cast can be put on: this computer has a TV with nothing wrong with it, the internet is there, Cast is not on
 * already, and nobody is writing tags by hand. A label printer that is off is no reason: on a Sunday it always is.
 */
function mayCast({ answer, scene }) {
  const noNet = answer.rows.some((row) => row.job === 'Internet' && ['stopped', 'look'].includes(row.level));
  return Boolean(scene.tv) && scene.tv.tone !== 'look' && !noNet && answer.until.length === 0
    && !['hello', 'nojob', 'shutdown', 'updating'].includes(answer.id) && scene.tv.shows !== 'cast' && scene.tv.name !== 'Cast';
}
