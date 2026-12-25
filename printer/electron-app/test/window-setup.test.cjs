'use strict';
// Setting up this computer for the FIRST time, in the one window (static/window/: setup.js, page-question.js,
// page-devices.js, page-setup.js). The page's real scripts (window-world.cjs) on a made-up computer
// (window-computer.cjs). The printer, the TV and the hours: window-setup-things.test.cjs. Changing one thing
// later, and "Is it ready for club?": window-setup-later.test.cjs.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { setUp, answers, newComputer, computer, PRINTERS, words, plain } = require('./window-computer.cjs');

describe('the first time: one question on a page', () => {
  it('asks what this computer needs and nothing else, says how many there are, and ends at checking it over', async () => {
    for (const [jobs, list] of /** @type {[string[], string[]][]} */ ([
      [['print', 'display'], ['does', 'sign', 'name', 'printer', 'screen', 'tv', 'hours', 'off']],
      [['print'], ['does', 'sign', 'name', 'printer']],
      [['display'], ['does', 'sign', 'name', 'screen', 'tv', 'hours', 'off']],
    ])) {
      const w = await setUp(newComputer());
      assert.deepEqual(await answers(w, { jobs }), list);
      assert.equal(w.title(), 'Is this right?');
      assert.match(w.all(), new RegExp(`Step ${list.length + 1} of ${list.length + 1}`));
    }
  });

  it('the count is there on every page, and before a job is chosen no number is made up', async () => {
    const w = await setUp(newComputer());
    assert.doesNotMatch(w.all(), /Step \d/);
    await w.pick('print');
    assert.match(w.all(), /Step 1 of 5/);
    await w.pick('display');
    assert.match(w.all(), /Step 1 of 9/);
    await w.send();
    assert.match(w.all(), /Step 2 of 9/);
    assert.equal(w.page().querySelectorAll('h1').length, 1);
  });

  it('nothing is chosen for anybody, and a question without an answer says what is missing, out loud', async () => {
    const pc = newComputer({ printers: PRINTERS.map((p) => ({ ...p, likely: false })) });
    const w = await setUp(pc);
    for (const [page, missing] of [['does', 'Tap the printer, the TV, or both.'], ['sign', 'Type the passphrase first.'], ['name', 'Type a name first.'], ['printer', 'Tap the label printer first.'], ['screen', 'Tap one of the screens first.'], ['tv', 'Tap the TV first.']]) {
      await answers(w, { stop: page });
      assert.deepEqual(w.chosen().filter(Boolean), [], page);
      await w.send();
      assert.equal(w.at(), page);
      assert.deepEqual(w.told(), { say: missing, role: 'alert' });
    }
    assert.equal(pc.finished, null);
  });

  it('after club starts from what the chosen screen comes with; another screen asks again only when that differs', async () => {
    const pc = newComputer();
    const w = await setUp(pc);
    await answers(w, { stop: 'off' });
    assert.deepEqual(w.chosen(), ['no'], 'the lobby screen leaves its computer on');
    await w.pick('yes');
    await w.send();
    const change = async (screen) => { await w.row('screen').click(); await w.pick(screen); await w.send(); };
    await change('projector');
    assert.equal(w.at(), 'hours');
    await w.send();
    assert.equal(w.at(), 'check', 'the yes is still the answer');
    await change('classroom');
    await w.send();
    assert.deepEqual([w.at(), w.chosen()], ['off', ['yes']], 'the classroom turns its computer off');
    await w.send();
    await change('lobby');
    await w.send();
    assert.deepEqual([w.at(), w.chosen()], ['off', ['no']]);
    await w.send();
    await w.send();
    assert.equal(pc.finished.offAfterClub, false);
    // Later it starts from what is set, whatever the screen comes with.
    for (const [screen, offAfterClub, is] of [['classroom', false, 'no'], ['lobby', true, 'yes']]) {
      assert.deepEqual((await setUp(computer({ screen, offAfterClub }), 'off')).chosen(), [is]);
    }
  });

  it('Enter goes on from the question itself; a key held down answers one question, not all of them', async () => {
    const w = await setUp(newComputer());
    assert.equal(w.doc.activeElement, w.page().querySelector('h1'));
    await w.pick('print');
    let stopped = 0;
    await w.enter({ repeat: true, preventDefault: () => { stopped += 1; } });
    assert.deepEqual([w.at(), stopped], ['does', 1]);
    await w.enter();
    assert.equal(w.at(), 'sign');
    assert.equal(w.doc.activeElement, w.key_('passphrase'), 'the box is the question here, and has its words');
    assert.equal(w.key_('passphrase').getAttribute('aria-labelledby'), 'title');
    assert.equal(w.page().querySelector('h1').getAttribute('id'), 'title');
  });

  it('Back is always there and keeps what was answered; Escape does the same', async () => {
    const w = await setUp(newComputer());
    await answers(w, { stop: 'name' });
    await w.type('name', 'Gym');
    await w.send();
    assert.equal(w.at(), 'printer');
    await w.press('Back');
    assert.equal(w.key_('name').value, 'Gym');
    await w.key('Escape');
    assert.equal(w.at(), 'sign');
    assert.match(w.all(), /You typed the right passphrase already/);
    await w.send();                                       // and it is not asked for again
    assert.equal(w.at(), 'name');
    for (let i = 0; i < 2; i++) await w.key('Escape');
    assert.equal(w.at(), 'does');
    assert.deepEqual(w.chosen(), ['print', 'display']);
    await w.press('Back');
    assert.equal(w.at(), 'home');
  });

  it('a page that is asked for out of turn opens the first question that is still open', async () => {
    const w = await setUp(newComputer(), 'check');
    assert.equal(w.at(), 'does');
    await answers(w, { stop: 'printer' });
    for (const page of ['off', 'check', 'setup', 'printer']) { await w.turn(page); assert.equal(w.at(), 'printer', page); }
    await w.turn('sign');
    assert.equal(w.at(), 'sign');
  });

  it('nothing is saved before Finish, and then all of it at once', async () => {
    const pc = newComputer({ checkinUrl: 'https://awana.example.org/other' });
    const w = await setUp(pc);
    await answers(w);
    assert.deepEqual([pc.saved, pc.finished], [[], null]);
    w.key_('boot').checked = false;
    await w.key_('boot').press('change');
    await w.send();
    assert.deepEqual(plain(pc.finished), {
      print: true, display: true, name: 'Lobby', launchOnBoot: false, printerName: 'D450 BT', checkinUrl: 'https://awana.example.org/other',
      hours: { start: '16:00', end: '20:00' }, offAfterClub: true, screen: 'lobby', monitorId: 7,
    });
    assert.equal(w.title(), 'Is it ready for club?');
    assert.match(w.all(), /This computer is set up\./);
  });

  it('a job that was taken back is not sent, and one that was added asks its questions', async () => {
    const pc = newComputer();
    const w = await setUp(pc);
    await answers(w, { jobs: ['print'] });
    await w.row('does').click();
    await w.pick('display');
    await w.send();
    assert.equal(w.at(), 'screen');
    await w.press('Back');                                // not back to a page that is not open yet
    assert.equal(w.at(), 'printer');
    await w.send();
    assert.deepEqual(await answers(w), ['screen', 'tv', 'hours', 'off']);
    await w.row('does').click();
    await w.pick('print');
    await w.send();
    assert.equal(w.at(), 'check');
    await w.send();
    assert.deepEqual(plain(pc.finished), { print: false, display: true, name: 'Lobby', launchOnBoot: true, hours: { start: '16:00', end: '20:00' }, offAfterClub: true, screen: 'lobby', monitorId: 7 });
  });

  it('checking it over: a tap changes one answer and comes back; Back changes nothing', async () => {
    const w = await setUp(newComputer());
    await answers(w);
    await w.row('name').click();
    await w.type('name', 'Check-in desk 2');
    await w.press('Back');
    assert.equal(w.at(), 'check');
    assert.match(words(w.row('name')), /Its nameLobby/);
    await w.row('name').click();
    await w.type('name', 'Check-in desk 2');
    await w.send();
    assert.equal(w.at(), 'check');
    assert.match(words(w.row('name')), /Check-in desk 2/);
  });

  it('another screen brings its own hours, and they are asked again', async () => {
    const w = await setUp(newComputer());
    await answers(w);
    assert.match(words(w.row('hours')), /4:00 pm to 8:00 pm, on club nights/);
    await w.row('screen').click();
    await w.pick('classroom');
    await w.send();
    assert.equal(w.at(), 'hours');
    assert.equal(w.key_('from').value, '5:00 pm');
    await w.send();
    assert.equal(w.at(), 'off', 'the classroom turns its computer off, the lobby does not');
    await w.send();
    assert.equal(w.at(), 'check');
    assert.match(words(w.row('hours')), /5:00 pm to 8:00 pm/);
  });

  it('Finish that did not work says why and stays; pressing it twice is one press', async () => {
    const pc = newComputer({ refuse: 'Windows does not know that printer any more. Look at the list again.' });
    let calls = 0;
    const { finish } = pc;
    pc.finish = async (choices) => { calls += 1; await new Promise((r) => setTimeout(r, 5)); return finish(choices); };
    const w = await setUp(pc);
    await answers(w);
    w.send();
    w.send();
    assert.match(w.all(), /Setting up\. This can take a minute\./);
    await w.key('Escape');
    assert.equal(w.at(), 'check');
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(calls, 1);
    assert.equal(w.title(), 'Is this right?');
    assert.deepEqual(w.told(), { say: pc.refuse, role: 'alert' });
  });
});

describe('the passphrase', () => {
  it('wrong, no internet and half signed in each say their own words, and the box is empty again', async () => {
    const says = ['That is not the passphrase. 2 tries left.', 'Could not reach the check-in website, where this computer signs in. Is the internet on?', 'The passphrase is right, but the part that prints is not signed in yet. Try again in a minute.'];
    for (const make of [() => newComputer(), () => computer({ signedIn: 'out' })]) {
      for (const say of says) {
        const pc = make();
        const w = await setUp(pc, pc.is.first ? 'does' : 'sign', '', { signIn: () => ({ ok: false, say }) });
        if (pc.is.first) await answers(w, { stop: 'sign' });
        await w.type('passphrase', 'red-canoe');
        await w.send();
        assert.deepEqual(w.told(), { say, role: 'alert' });
        assert.equal(w.at(), 'sign');
        const box = w.key_('passphrase');
        assert.deepEqual([box.value, box.getAttribute('aria-invalid'), box.getAttribute('type')], ['', 'true', 'password']);
        assert.match(box.getAttribute('aria-describedby'), /\btold\b/);
        assert.equal(w.doc.activeElement, box);
        await w.type('passphrase', 'b');
        assert.equal(w.told(), null, 'the old red line is still there while the next one is typed');
      }
    }
  });

  it('a typed one is always used, also when this computer looks signed in', async () => {
    const w = await setUp(computer(), 'sign', 'setup');
    assert.match(w.all(), /This computer is signed in\. Type it again only if the passphrase has changed\./);
    await w.type('passphrase', 'blue-canoe');
    await w.send();
    assert.deepEqual(w.did.signIns, ['blue-canoe']);
    assert.equal(w.at(), 'setup');
    assert.deepEqual(w.told(), { say: 'Signed in.', role: 'status' });
    await w.turn('sign', 'setup');
    await w.send();                                       // nothing typed: nothing to do
    assert.equal(w.did.signIns.length, 1);
    assert.equal(w.at(), 'setup');
    const unsure = await setUp(computer({ signedIn: 'not known' }), 'sign');
    assert.match(unsure.all(), /cannot tell right now if this computer is signed in/);
    await unsure.send();
    assert.equal(unsure.told().say, 'Type the passphrase first.');
    // The first time too: the right one was typed, then another one on top of it.
    const again = await setUp(newComputer());
    await answers(again, { stop: 'name' });
    await again.press('Back');
    await again.type('passphrase', 'red-canoe');
    await again.send();
    assert.deepEqual([again.at(), again.did.signIns], ['sign', ['blue-canoe', 'red-canoe']]);
  });

  it('skipping it on a computer that prints says what that means, there and in red at the end, with a way to sign in', async () => {
    const w = await setUp(newComputer());
    await answers(w, { stop: 'sign' });
    assert.match(w.all(), /Skip for nowName tags will not print until someone signs in\./);
    await answers(w, { passphrase: '' });
    assert.match(words(w.page().querySelector('.alarm')), /^Name tags will not print until someone signs in\.Sign in$/);
    await w.press('Sign in');
    assert.equal(w.at(), 'sign');
    await w.type('passphrase', 'blue-canoe');
    await w.send();
    assert.equal(w.at(), 'check');
    assert.equal(w.page().querySelector('.alarm'), null);
    // Skipped to the end: the last page says it again.
    const s = await setUp(newComputer());
    await answers(s, { passphrase: '' });
    await s.send();
    assert.equal(s.title(), 'Is it ready for club?');
    assert.match(s.all(), /Sign in: Signed out\. Name tags will not print until someone signs in\./);
    assert.equal(s.page().querySelector('.job').getAttribute('data-level'), 'stopped');
    await s.press('Sign in');
    assert.equal(s.at(), 'sign');
    // A computer that only runs a TV has another reason.
    const tv = await setUp(newComputer());
    await answers(tv, { jobs: ['display'], stop: 'sign' });
    assert.match(tv.all(), /A visitor cannot use the TV until someone signs in\./);
    assert.doesNotMatch(tv.all(), /Name tags/);
  });
});

describe('the picture beside a question', () => {
  const drawn = (w, id) => w.doc.querySelector(`[data-thing="${id}"]`);

  it('the printer and the TV are the answers to the first question: a tap on one is a tap on its words, and neither says how it is', async () => {
    const w = await setUp(newComputer());
    assert.equal(w.doc.body.getAttribute('data-layout'), 'both');
    for (const id of ['printer', 'tv']) assert.equal(drawn(w, id).getAttribute('data-on'), 'yes');
    const before = drawn(w, 'printer').html;
    await w.doc.querySelector('.stage').press('click', { target: drawn(w, 'printer') });
    assert.deepEqual(w.chosen(), ['print']);
    assert.equal(drawn(w, 'printer').html, before, 'the printer took colors, and nobody knows how it is');
    await w.doc.querySelector('.stage').press('click', { target: drawn(w, 'printer') });
    assert.deepEqual(w.chosen(), []);
  });

  it('the printer has its colors while the page is about the one in use, and is plain for any other and for none', async () => {
    const inColor = (w) => drawn(w, 'printer').html.includes(w.get('IN_COLOR').body);
    const w = await setUp(computer(), 'printer');
    assert.equal(inColor(w), true);
    await w.pick('HP LaserJet 400');
    assert.equal(inColor(w), false);
    const none = await setUp(computer({ printerName: '', printers: PRINTERS.slice(1) }), 'printer');
    assert.equal(inColor(none), false);
  });

  it('the computer wears the name that is typed, and the clock shows the hours that are set', async () => {
    const w = await setUp(computer(), 'name');
    await w.type('name', 'Gym');
    assert.equal(drawn(w, 'laptop').querySelector('[data-name]').textContent, 'Gym');
    // The first time too, on the pages after it: main.js knows no name yet.
    const f = await setUp(newComputer());
    await answers(f, { stop: 'off' });
    assert.equal(drawn(f, 'laptop').querySelector('[data-name]').textContent, 'Lobby');
    await w.turn('hours');
    const before = drawn(w, 'clock').html;
    await w.key_('to +').click();
    assert.notEqual(drawn(w, 'clock').html, before);
  });
});
