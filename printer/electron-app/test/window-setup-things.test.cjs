'use strict';
// The setup questions about things (static/window/page-devices.js, page-question.js): which printer, what goes
// on the TV, which TV, and the hours. The page's real scripts (window-world.cjs) on a made-up computer
// (window-computer.cjs). The order of the questions and the passphrase: window-setup.test.cjs.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { openWindow } = require('./window-world.cjs');
const { setUp, answers, newComputer, computer, PRINTERS, DESK, LOBBY_TV, words, plain } = require('./window-computer.cjs');
const { told } = require('./window-states.cjs');
const { WORDS } = require('../src/answer');
const { offAfterHours, settingsForScreen } = require('../src/display/settings');

describe('which printer', () => {
  it('the one that is marked likely is chosen and says so; with none or with two marked, nobody is', async () => {
    const w = await setUp(newComputer());
    await answers(w, { stop: 'printer' });
    assert.deepEqual(w.chosen(), ['D450 BT']);
    assert.match(w.all(), /D450 BTThis looks like the one\./);
    for (const likely of [[], ['D450 BT', 'Label printer 2']]) {
      const printers = [...PRINTERS, { name: 'Label printer 2', kind: 'label' }].map((p) => ({ ...p, likely: likely.includes(p.name) }));
      const none = await setUp(newComputer({ printers }));
      await answers(none, { stop: 'printer' });
      assert.deepEqual(none.chosen(), []);
    }
  });

  it('printers for paper and things that are no printer are folded away, and a warning follows the one that is tapped', async () => {
    const w = await setUp(newComputer());
    await answers(w, { stop: 'printer' });
    const others = w.page().querySelector('details');
    assert.equal(others.getAttribute('open'), null);
    assert.match(words(others), /^Other printersHP LaserJet 400Looks like a printer for sheets of paperFaxNot a printerMicrosoft Print to PDFNot a printer$/);
    assert.equal(w.page().querySelector('.careful'), null);
    await w.pick('HP LaserJet 400');
    assert.deepEqual(w.chosen(), ['HP LaserJet 400'], 'the label printer above is still chosen too');
    assert.match(w.all(), /Name tags need the label printer/);
    assert.equal(w.doc.scrolledTo, w.key_('pick HP LaserJet 400').parent, 'the warning takes room: what was tapped stays in sight');
    await w.pick('Fax');
    assert.match(w.all(), /No tag would come out of it/);
    await w.pick('D450 BT');
    assert.equal(w.page().querySelector('.careful'), null);
    // The one in use is in there: then it is not folded away.
    const paper = await setUp(computer({ printerName: 'HP LaserJet 400' }), 'printer');
    assert.equal(paper.page().querySelector('details').getAttribute('open'), '');
    assert.deepEqual(paper.chosen(), ['HP LaserJet 400']);
  });

  it('none found: turn it on, wait ten seconds, look again; and it is there', async () => {
    const pc = newComputer({ printers: PRINTERS.slice(1) });
    const w = await setUp(pc);
    await answers(w, { stop: 'printer' });
    assert.match(w.all(), /No label printer was found\.1Turn the label printer on\.2Wait ten seconds\.3Press Look again\./);
    assert.deepEqual(w.chosen(), []);
    assert.doesNotMatch(w.all(), /printer on first/, 'the same thing twice');
    await w.press('Look again');
    assert.deepEqual(w.told(), { say: 'Looked again. There is still no label printer.', role: 'alert' });
    pc.printers = PRINTERS;
    await w.press('Look again');
    assert.doesNotMatch(w.all(), /No label printer was found/);
    assert.deepEqual(w.chosen(), ['D450 BT']);
    assert.equal(w.told().role, 'status');
  });

  it('one that Windows has lost is named, and looking again never takes a choice away', async () => {
    const w = await setUp(computer({ printerName: 'Old D450' }), 'printer', 'setup');
    assert.match(w.all(), /Old D450 is the one chosen now, but Windows does not know it any more\./);
    await w.pick('HP LaserJet 400');
    await w.press('Look again');
    assert.deepEqual(w.chosen(), ['HP LaserJet 400']);
    const broken = computer();
    broken.printersNow = async () => { throw new Error('gone'); };
    const b = await setUp(broken, 'printer');
    assert.deepEqual(b.told(), { say: 'That did not work. Try again.', role: 'alert' });
    assert.doesNotMatch(b.all(), /No label printer was found/, 'the app could not look, so it does not know that');
    broken.printersNow = async () => [{ name: 'D450 BT', kind: 'label', likely: true, chosen: true }];
    await b.press('Look again');
    assert.deepEqual(b.chosen(), ['D450 BT']);
  });
});

describe('the passphrase, while the part that prints is not running', () => {
  const HALF = 'The passphrase is right, but the part that prints is not running. Press Start printing, then sign in again.';
  it('the button it speaks of is the one thing to press; then the passphrase and Done are back', async () => {
    const pc = computer({ signedIn: 'not known' });
    pc.half = HALF;
    let says = { ok: false, say: 'It did not start. Restart this computer.', page: '', card: '' };
    const w = await setUp(pc, 'sign', 'setup', { act: () => says });
    await w.state(told('both:stopped'));
    const asks = () => [Boolean(w.key_('passphrase')), Boolean(w.button('Done')), /Done saves this/.test(w.all())];
    assert.equal(w.button('Start printing'), null, 'nobody has asked for it yet');
    assert.deepEqual(asks(), [true, true, true]);
    await w.type('passphrase', pc.PASS);
    await w.send();
    assert.deepEqual(w.told(), { say: HALF, role: 'alert' });
    const alone = (why) => {
      assert.deepEqual(asks(), [false, false, false], why);
      assert.deepEqual(w.page().querySelectorAll('button').map((b) => b.textContent), ['Start printing', 'Back'], why);
      assert.ok(w.button('Start printing').className.split(' ').includes('main'), why);
      assert.equal(w.doc.activeElement, w.button('Start printing'), why);
    };
    alone('a passphrase typed now could not be used');
    w.button('Back').focus();
    await w.state(told('both:stopped+tvgone'));
    assert.equal(w.doc.activeElement, w.button('Back'), 'a new state does not take the keyboard away');
    await w.press('Start printing');
    assert.deepEqual(w.did.acts, [['start-printing']]);
    assert.deepEqual(w.told(), { say: says.say, role: 'alert' });
    alone('it did not start, so it can be pressed again');
    await w.enter();                                       // Enter does what the yellow button does
    assert.deepEqual(w.did.acts, [['start-printing'], ['start-printing']]);
    says = { ok: true, say: 'It is running.', page: '', card: '' };
    pc.half = '';
    await w.press('Start printing');
    assert.deepEqual(w.told(), { say: 'It is running. Now type the passphrase again.', role: 'status' }, 'the sign-in did not go through: it is not over yet');
    assert.equal(w.button('Start printing'), null);
    assert.deepEqual(asks(), [true, true, true]);
    assert.equal(w.doc.activeElement, w.key_('passphrase'));
    assert.equal(w.key_('passphrase').getAttribute('aria-invalid'), 'false', 'it was the right one');
    await w.type('passphrase', pc.PASS);
    await w.send();
    assert.equal(w.at(), 'setup');
    // It came back by itself while they read: the button goes, and the keyboard is not lost with it.
    pc.half = HALF;
    await w.turn('sign', 'setup');
    await w.type('passphrase', pc.PASS);
    await w.send();
    w.button('Start printing').focus();
    await w.state(told('both:ready'));
    assert.equal(w.button('Start printing'), null);
    assert.equal(w.told(), null, 'the line that asked for it is over too');
    assert.deepEqual(asks(), [true, true, true]);
    assert.equal(w.doc.activeElement, w.key_('passphrase'));
    // A passphrase that is simply wrong keeps its box, whether that part runs or not.
    for (const state of ['both:ready', 'both:stopped']) {
      await w.state(told(state));
      await w.type('passphrase', 'red');
      await w.send();
      assert.equal(w.button('Start printing'), null, state);
      assert.deepEqual(asks(), [true, true, true], state);
      assert.equal(w.key_('passphrase').getAttribute('aria-invalid'), 'true', state);
    }
  });
});

describe('after club', () => {
  it('each answer says what goes off: this computer, not the TV', async () => {
    const w = await setUp(computer(), 'off', 'setup');
    assert.deepEqual(w.page().querySelectorAll('.pick').map(words), [
      'Yes, turn this computer off at 8:15 pmOnly the computer, not the TV. It says so first, and anyone can press Not tonight.',
      'No, leave this computer on']);
    assert.ok(Object.values(WORDS.buttons).includes('Not tonight'), 'the button it speaks of');
  });
});

describe('what is said out loud', () => {
  it('a change is said once, also when the list draws itself again with something newer', async () => {
    const pc = computer();
    const { save } = pc;
    pc.save = async (patch) => { const answered = await save(patch); pc.is.signedIn = 'out'; return answered; };      // the sign-in is lost at that moment
    const w = await setUp(pc, 'name', 'setup');
    let times = 0;
    const news = w.doc.getElementById('news');
    const put = news.replaceChildren;
    news.replaceChildren = (...kids) => { put.call(news, ...kids); times += words(news) === 'Saved.' ? 1 : 0; };
    await w.type('name', 'Gym');
    await w.send();
    assert.match(words(w.row('sign')), /Not signed in/, 'the list was not drawn again: this proves nothing');
    assert.deepEqual(w.told(), { say: 'Saved.', role: 'status' });
    assert.equal(times, 1);
  });
});

describe('the TV', () => {
  it('while Cast is on the page says so, offers nothing, and Cast is left alone', async () => {
    const pc = computer({ castOn: true, screen: 'projector' });
    const w = await setUp(pc, 'screen', 'setup');
    assert.match(w.all(), /Cast is on the TV now, so this stays as it is\./);
    assert.match(w.all(), /Cast is how a visitor shows slides on the TV\./);
    assert.equal(w.page().querySelectorAll('input').length, 0);
    assert.doesNotMatch(w.all(), /Done saves this/, 'there is nothing to save');
    await w.send();
    assert.equal(w.at(), 'setup');
    assert.match(words(w.row('screen')), /Cast for now\. After it: Projector screen/);
    assert.deepEqual(pc.saved, []);
    // It can be stopped right there, also when nothing of it is on the TV, and then the page has the screens.
    const stopped = computer({ castOn: true, screen: 'projector' });
    let says = { ok: false, say: 'That did not work. Try again.', page: '', card: '' };
    const s = await setUp(stopped, 'screen', 'setup', { act: () => { if (says.ok) stopped.is.castOn = false; return says; } });
    await s.state(told('both:caston+tvgone'));
    assert.doesNotMatch(s.all(), /first page/, 'the button is not always there');
    await s.press('Stop Cast');
    assert.deepEqual(s.did.acts, [['stop-cast']]);
    assert.equal(s.told().say, 'That did not work. Try again.');
    assert.equal(s.page().querySelectorAll('input').length, 0);
    says = { ok: true, say: '', page: '', card: '' };
    await s.press('Stop Cast');
    assert.equal(s.at(), 'screen');
    assert.deepEqual(s.chosen(), ['projector']);
    await s.send();
    assert.equal(s.at(), 'setup');
    // It is stopped while the page is open: then there is something to choose.
    await w.state(told('both:caston'));
    await w.turn('screen');
    pc.is.castOn = false;
    await w.state(told('both:ready'));
    assert.deepEqual(w.chosen(), ['projector']);
    // The first time it is not sent either: the screen that comes back after Cast is main.js's to keep.
    const first = newComputer({ castOn: true, screen: 'projector' });
    const f = await setUp(first);
    await answers(f, { stop: 'screen' });
    await f.send();
    await answers(f);
    await f.send();
    assert.equal(first.finished.display, true);
    assert.equal('screen' in first.finished, false);
  });

  it('which TV: the numbers go up on the real ones, and one screen alone is not taken for the TV at the desk', async () => {
    const pc = newComputer({ monitors: [DESK] });
    const w = await setUp(pc);
    await answers(w, { stop: 'tv' });
    assert.deepEqual(w.chosen(), []);
    assert.match(w.all(), /Only one screen is connected\. Is the TV on, and is its cable in\?/);
    await w.press('Show the numbers');
    assert.equal(pc.identified, 1);
    pc.is.monitors = [DESK, LOBBY_TV];
    await w.press('Look again');
    assert.match(w.all(), /DeskNumber 1, the main screen of this computerLobby TVNumber 2/);
    pc.is.monitors = [DESK];
    await w.press('Look again');
    await w.press('Choose it later');
    assert.equal(w.at(), 'hours');
    await answers(w);
    assert.match(words(w.row('tv')), /None chosen yet/);
    await w.send();
    assert.equal(pc.finished.display, true);
    assert.equal('monitorId' in pc.finished, false);
    // A computer that only runs a TV has one screen, and that is the one.
    const tv = await setUp(newComputer({ monitors: [DESK] }));
    await answers(tv, { jobs: ['display'], stop: 'tv' });
    assert.deepEqual(tv.chosen(), ['1']);
  });

  it('a TV that is not there now is said, and nothing is put in its place', async () => {
    const w = await setUp(computer({ monitors: [DESK], monitorId: null, monitorGone: true, roles: { print: false, display: true } }), 'tv', 'setup');
    assert.match(w.all(), /The TV it used before is not connected now/);
    assert.deepEqual(w.chosen(), []);
  });

  it('the screens have the names they have everywhere else', async () => {
    const { get } = await openWindow();
    const { screens, rowPrinter, rowTags, rowNet } = get('SAY').setup;
    for (const [id, [name]] of Object.entries(screens)) assert.equal(name, WORDS.jobs[id]);
    assert.deepEqual([rowPrinter, rowTags, rowNet], [WORDS.jobs.printer, WORDS.jobs.tags, WORDS.jobs.internet]);   // page-setup.js finds the answer's lines by these
  });
});

describe('the hours', () => {
  const at = (w) => [w.key_('from').value, w.key_('to').value];

  it('a press is 15 minutes, on the quarter; the arrow keys do the same, and a screen reader hears it', async () => {
    const w = await setUp(computer({ hours: { start: '16:10', end: '20:00' } }), 'hours');
    await w.key_('from +').click();
    assert.deepEqual(at(w), ['4:15 pm', '8:00 pm']);
    await w.key_('from').press('keydown', { key: 'ArrowDown' });
    await w.key_('to').press('keydown', { key: 'ArrowUp' });
    assert.deepEqual(at(w), ['4:00 pm', '8:15 pm']);
    assert.equal(w.page().querySelector('.unseen').textContent, 'To, 8:15 pm');
  });

  it('it stops at the ends of the day', async () => {
    const w = await setUp(computer({ hours: { start: '00:00', end: '23:45' } }), 'hours');
    await w.key_('from').press('keydown', { key: 'ArrowDown' });
    await w.key_('to +').click();
    assert.deepEqual(at(w), ['12:00 am', '11:45 pm']);
  });

  it('a time is read the way people write one', async () => {
    const { get } = await openWindow();
    const read = (typed) => { const min = get('Clock').read(typed); return min === null ? null : get('Clock').hhmm(min); };
    for (const [typed, is] of [['5', '17:00'], ['5:30', '17:30'], ['530', '17:30'], ['5:30 pm', '17:30'], ['5.30PM', '17:30'], ['5:30 p.m.', '17:30'], ['17:30', '17:30'], ['9 am', '09:00'], ['12', '12:00'], ['12 am', '00:00'], ['12:15 pm', '12:15'], ['09:00', '09:00'], ['0:30', '00:30']]) assert.equal(read(typed), is, typed);
    for (const typed of ['', 'late', '25:00', '5:75', '13 pm', '0 pm', '5:3', '5 30 30', '-5']) assert.equal(read(typed), null, typed);
  });

  it('what is no time says so, and an end before the start too; typed and sent at once works', async () => {
    const pc = computer();
    const w = await setUp(pc, 'hours', 'setup');
    await w.type('from', 'soon');
    await w.key_('from').press('change');
    assert.deepEqual(w.told(), { say: 'That is not a time. Type it like 5:30 pm.', role: 'alert' });
    assert.equal(w.key_('from').getAttribute('aria-invalid'), 'true');
    await w.send();
    assert.equal(w.at(), 'hours');
    await w.type('from', '9');
    await w.send();
    assert.equal(w.told().say, 'It has to end later than it starts.');
    assert.deepEqual(pc.saved, []);
    await w.type('from', '5:30');
    await w.send();
    assert.deepEqual(plain(pc.saved), [{ hours: { start: '17:30', end: '20:00' } }]);
  });
});

describe('off after club', () => {
  /** When main.js will really turn it off, in the words of the page. */
  const really = (screen, end, words12) => words12(offAfterHours({ ...settingsForScreen({ screen: 'journey' }, screen), hours: { start: '16:00', end }, shutdown: { enabled: true, at: settingsForScreen({ screen: 'journey' }, screen).shutdown.at } }).shutdown.at);

  it('the first time: the question and the list name the time it will really be, never one inside the hours', async () => {
    for (const screen of ['lobby', 'classroom']) {
      for (const end of ['19:00', '20:00', '20:10', '20:30', '21:00', '23:50']) {
        const pc = newComputer();
        const w = await setUp(pc);
        const Clock = w.get('Clock');
        const at = really(screen, end, (hhmm) => Clock.words(Clock.minutes(hhmm)));
        await answers(w, { stop: 'screen' });
        await w.pick(screen);
        await w.send();
        await answers(w, { stop: 'hours' });
        await w.type('to', end);
        await w.send();
        assert.equal(w.at(), 'off');
        assert.match(w.all(), new RegExp(`Yes, turn this computer off at ${at}Only the computer, not the TV. It says so first`), `${screen} until ${end}`);
        await w.pick('yes');
        await w.send();
        assert.equal(words(w.row('off')), `After clubThis computer turns off at ${at}`, `${screen} until ${end}`);
      }
    }
  });

  it('later: the time that is set, and the one a yes would set', async () => {
    const w = await setUp(computer({ offAfterClub: true, offAt: '20:30' }));
    assert.equal(words(w.row('off')), 'After clubThis computer turns off at 8:30 pm');
    const pc = computer();
    const v = await setUp(pc);
    await v.row('hours').click();
    await v.type('to', '9 pm');
    await v.send();
    await v.row('off').click();
    assert.match(v.all(), /Yes, turn this computer off at 9:15 pm/);
    await v.pick('yes');
    await v.send();
    assert.equal(words(v.row('off')), 'After clubThis computer turns off at 9:15 pm');
  });
});
