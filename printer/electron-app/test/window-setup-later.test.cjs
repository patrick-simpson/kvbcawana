'use strict';
// "Set up this computer" on a computer that is set up already (static/window/page-setup.js, page-question.js):
// a list, one thing at a time, and "Saved" only when it is. And the check at the end, "Is it ready for club?".
// The page's real scripts on a made-up computer; the first time is in window-setup.test.cjs.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { setUp, answers, newComputer, computer, words, plain } = require('./window-computer.cjs');
const { told, ONE } = require('./window-states.cjs');

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

describe('later: a list, and one thing at a time', () => {
  it('lists what is set, for the jobs this computer has', async () => {
    const both = await setUp(computer());
    assert.equal(both.title(), 'Set up this computer');
    assert.deepEqual(both.page().querySelector('.rows').querySelectorAll('button').map((b) => words(b)), [
      'What it doesPrints name tags and runs a TV', 'Sign inSigned in', 'Its nameCheck-in desk', 'Label printerD450 BT', 'On the TVLobby screen',
      'Which TVLobby TV, number 2', 'Hours4:00 pm to 8:00 pm, on club nights', 'After clubThis computer stays on']);
    assert.match(both.all(), /Right now: Ready to print name tags\./);
    const print = await setUp(computer({ roles: { print: true, display: false }, signedIn: 'out', printerName: '' }));
    assert.deepEqual(print.page().querySelectorAll('[data-bad="yes"]').map((b) => words(b)), ['Sign inNot signed in', 'Label printerNone chosen yet']);
    assert.equal(print.row('tv'), undefined);
    await print.turn('hours');                            // a question about a job it does not have
    assert.equal(print.at(), 'setup');
  });

  it('a tap, a change and Done saves that one thing, says so, and is back at the list; Back and Escape save nothing', async () => {
    for (const [q, change, patch] of /** @type {[string, (w: any) => any, any][]} */ ([
      ['name', (w) => w.type('name', 'Gym'), { name: 'Gym' }],
      ['printer', (w) => w.pick('HP LaserJet 400'), { printerName: 'HP LaserJet 400' }],
      ['screen', (w) => w.pick('journey'), { screen: 'journey' }],
      ['tv', (w) => w.pick('1'), { monitorId: 1 }],
      ['hours', (w) => w.key_('to +').click(), { hours: { start: '16:00', end: '20:15' } }],
      ['off', (w) => w.pick('yes'), { offAfterClub: true }],
      ['does', (w) => w.pick('display'), { print: true, display: false }],
    ])) {
      const pc = computer();
      const w = await setUp(pc);
      await w.row(q).click();
      assert.equal(w.at(), q);
      assert.match(w.all(), /Done saves this\. Back and Close leave it as it was\./);
      assert.doesNotMatch(w.all(), /Step \d/);
      for (const leave of [() => w.press('Back'), () => w.key('Escape')]) {
        await change(w);
        assert.deepEqual(pc.saved, [], `${q} was saved before Done`);
        await leave();
        assert.deepEqual([w.at(), pc.saved.length, w.told()], ['setup', 0, null], q);
        await w.row(q).click();
      }
      await change(w);
      await w.press('Close');
      assert.deepEqual([w.at(), pc.saved.length], ['home', 0], `${q}: Close saves nothing, as the line says`);
      await w.turn('setup');
      await w.row(q).click();
      await change(w);
      await w.send();
      assert.deepEqual(plain(pc.saved), [patch]);
      assert.deepEqual([w.at(), w.told()], ['setup', { say: 'Saved.', role: 'status' }], q);
      await w.row(q).click();
      await w.send();                                     // nothing changed: nothing is saved, and nothing says so
      assert.deepEqual([w.at(), pc.saved.length, w.told()], ['setup', 1, null], q);
    }
  });

  it('what main.js did not take is said in red, and nothing says "Saved"', async () => {
    const pc = computer({ refuse: 'It could not be saved. Try again.' });
    const w = await setUp(pc, 'name', 'setup');
    await w.type('name', 'Gym');
    await w.send();
    assert.deepEqual([w.at(), w.told()], ['name', { say: pc.refuse, role: 'alert' }]);
    assert.equal(w.key_('name').value, 'Gym');
    pc.save = async () => { throw new Error('gone'); };
    await w.send();
    assert.equal(w.told().say, 'That did not work. Try again.');
  });

  it('opened from the first page, it goes back to the first page, and that says "Saved."', async () => {
    const w = await setUp(computer(), 'name');
    await w.type('name', 'Gym');
    await w.send();
    assert.deepEqual([w.at(), w.told().say], ['home', 'Saved.']);
  });

  it('taking the name tags away says what happens before anything is pressed; when main.js says no it is put back', async () => {
    const pc = computer({ refuse: 'A name tag is printing right now. Try again when it is done.' });
    const w = await setUp(pc, 'does', 'setup');
    assert.doesNotMatch(w.all(), /will not print here/);
    await w.pick('print');
    assert.match(w.all(), /Name tags will not print here any more\. The app asks once more, then it closes and opens again by itself\./);
    await w.send();
    assert.deepEqual([w.at(), w.chosen(), w.told()], ['does', ['print', 'display'], { say: pc.refuse, role: 'alert' }]);
    assert.doesNotMatch(w.all(), /will not print here/);
    pc.refuse = '';
    await w.pick('print');
    await w.send();
    assert.match(w.all(), /The app closes now and opens again by itself\./);
    assert.equal(w.page().querySelector('form').querySelectorAll('button').length, 0);
    const tv = await setUp(computer(), 'does');           // the TV going is no such thing
    await tv.pick('display');
    assert.doesNotMatch(tv.all(), /will not print here/);
  });

  it('the person\'s own no to the question is no mistake: back to the list, said quietly, and nothing else is asked', async () => {
    for (const is of [{}, { printerName: '' }]) {           // the second still has no printer, and that is not what was asked
      const pc = computer(is);
      const w = await setUp(pc, 'does', 'setup');
      pc.save = async () => ({ ok: true, say: 'Nothing was changed.', restarts: false, state: await pc.state() });
      await w.pick('print');
      await w.send();
      assert.deepEqual([w.at(), w.told()], ['setup', { say: 'Nothing was changed.', role: 'status' }]);
      assert.match(words(w.row('does')), /Prints name tags and runs a TV/);
    }
  });

  it('a job that is added still needs its printer or its TV: that question comes next', async () => {
    const w = await setUp(computer({ roles: { print: false, display: true }, printerName: '' }), 'does', 'setup');
    await w.pick('print');
    await w.send();
    assert.deepEqual([w.at(), w.told().say], ['printer', 'Saved.']);
    await w.send();
    assert.equal(w.at(), 'setup');
    const tv = await setUp(computer({ roles: { print: true, display: false }, monitorId: null }), 'does', 'setup');
    await tv.pick('display');
    await tv.send();
    assert.equal(tv.at(), 'tv');
  });

  it('a page that was left never turns the window when its answer comes at last, and two presses are one', async () => {
    let done;
    const pc = computer();
    pc.save = () => new Promise((r) => { done = r; });
    const w = await setUp(pc, 'name', 'setup');
    await w.type('name', 'Gym');
    w.send();
    w.send();
    await wait(5);
    assert.equal(w.did.saves.length, 1);
    await w.press('Close');
    done({ ok: true, say: 'Saved.', restarts: false, state: await pc.state() });
    await wait(5);
    assert.equal(w.at(), 'home');
  });

  it('a page starts from what is so now, not from what was so when the window opened; what is half typed stays', async () => {
    const pc = computer();
    const w = await setUp(pc, 'home');
    pc.is.name = 'Changed elsewhere';
    await w.turn('setup');
    assert.match(words(w.row('name')), /Changed elsewhere/);
    await w.row('name').click();
    await w.type('name', 'half typ');
    pc.is.name = 'And again';
    await w.state(told('both:printing'));
    assert.equal(w.key_('name').value, 'half typ');
    // The answer about this computer comes late, when the person is typing already.
    const { state } = pc;
    await w.turn('setup');
    let answer = () => {};
    pc.state = () => new Promise((r) => { answer = () => r({ ...structuredClone(pc.is), name: 'Late news' }); });
    await w.turn('name');
    await w.type('name', 'half typ');
    answer();
    await wait(5);
    assert.equal(w.key_('name').value, 'half typ');
    pc.state = state;
  });

  it('when nothing can be read, no page asks about nothing; and once it can, the page is there', async () => {
    const pc = computer();
    const { state } = pc;
    pc.state = async () => { throw new Error('gone'); };
    for (const page of ['setup', 'does', 'printer', 'check']) assert.match((await setUp(pc, page)).all(), /This part did not load/, page);
    const w = await setUp(pc, 'name');
    pc.state = state;
    await w.turn('name');
    assert.equal(w.key_('name').value, 'Check-in desk');
  });
});

describe('is it ready for club?', () => {
  const lines = (w) => w.page().querySelectorAll('.job').map((row) => [row.getAttribute('data-level'), words(row)]);

  it('checks the sign-in, the printer and the TV, and offers a way to put each one right', async () => {
    const good = await setUp(computer(), 'check', 'setup');
    assert.deepEqual(lines(good), [['ready', 'Sign in: Signed in.'], ['ready', 'Label printer: D450 BT is chosen.'], ['ready', 'Which TV: Lobby TV is connected.']]);
    // Windows knows the printer, and the app knows more: it is not connected.
    await good.state(told('both:off'));
    const { level, text } = told('both:off').answer.rows.find((row) => row.job === 'Label printer');
    assert.deepEqual(lines(good)[1], [level, `Label printer: ${text}Fix it`]);
    const bad = await setUp(computer({ signedIn: 'out', printerName: 'Old D450', monitorId: null, monitorGone: true }), 'check', 'setup');
    assert.deepEqual(lines(bad), [
      ['stopped', 'Sign in: Signed out. Name tags will not print until someone signs in.Sign in'],
      ['stopped', 'Label printer: Old D450 is chosen, but Windows does not know it.Choose another'],
      ['look', 'Which TV: It is not connected now. Is it on, and is its cable in?Choose another']]);
    await bad.press('Choose another');
    assert.equal(bad.at(), 'printer');
    await bad.pick('D450 BT');
    await bad.send();
    assert.equal(bad.at(), 'check');
    assert.equal(lines(bad)[1][0], 'ready');
  });

  it('never says ready for a thing it does not know', async () => {
    const wrong = await setUp(computer({ printerName: 'Fax' }), 'check');
    assert.deepEqual(lines(wrong)[1], ['look', 'Label printer: Fax is chosen, and it is not a printer.Choose another']);
    const unsure = await setUp(computer({ signedIn: 'not known' }), 'check');
    assert.deepEqual(lines(unsure)[0], ['unknown', 'Sign in: The app is still checking.']);
    // The list of printers that does not load: it says so, and it can be asked for again. It is no "still checking" that never ends.
    const pc = computer();
    const { printersNow } = pc;
    pc.printersNow = async () => { throw new Error('gone'); };
    const w = await setUp(pc, 'check');
    assert.deepEqual(lines(w)[1], ['look', 'Label printer: The list of printers did not load.Look again']);
    await w.press('Look again');
    assert.deepEqual(lines(w)[1], ['look', 'Label printer: The list of printers did not load.Look again']);
    pc.printersNow = printersNow;
    await w.press('Look again');
    assert.deepEqual(lines(w)[1], ['ready', 'Label printer: D450 BT is chosen.']);
  });

  it('a printer in trouble has the same button here as on the first page, and the test tag is not the yellow one then', async () => {
    const said = 'Fixing it now.';
    for (const [name, label, sends] of [['both:off', 'Fix it', 'fix-printer'], ['both:off+offline', 'Fix it', 'fix-printer'], ['both:stilloff', 'Try again', 'fix-printer'], ['both:jam', 'Look again', 'look-again'], ['print:out+tvgone', 'Look again', 'look-again']]) {
      const w = await setUp(computer(), 'check', '', { act: () => ({ ok: true, say: said, page: '', card: '' }) });
      const yellow = () => w.button('Print a test tag').className.split(' ').includes('main');
      assert.ok(yellow(), name);
      await w.state(told(name));
      assert.equal(yellow(), false, `${name}: no tag can come out now`);
      await w.press(label);
      assert.deepEqual(w.did.acts, [[sends]], name);
      assert.ok(w.all().includes(said), name);
      await w.state(told('both:fixing'));
      assert.deepEqual(lines(w)[1], ['working', 'Label printer: Being fixed right now.'], 'not ready, and nothing to press meanwhile');
      assert.equal(yellow(), false);
      await w.state(told('both:ready'));
      assert.deepEqual(lines(w)[1], ['ready', 'Label printer: D450 BT is chosen.'], name);
      assert.ok(yellow(), name);
    }
    // The app says none is chosen: that is the question about the printer, not the whole list.
    const none = await setUp(computer(), 'check');
    await none.state(told('both:unset'));
    await none.press('Choose the printer');
    assert.equal(none.at(), 'printer');
  });

  it('the good news of a press goes when things change, so it never stands over the same trouble come back', async () => {
    const said = 'The printer is back.';
    const w = await setUp(computer(), 'check', '', { act: () => ({ ok: true, say: said, page: '', card: '' }) });
    await w.state(told('both:off'));
    await w.press('Fix it');
    assert.ok(w.all().includes(said));
    await w.state(told('both:off'));                       // the same thing told again: nothing has changed
    assert.ok(w.all().includes(said));
    await w.state(told('both:ready'));
    await w.state(told('both:off'));
    assert.equal(w.all().includes(said), false);
    // And a new press begins with nothing said.
    let answer = { ok: true, say: said, page: '', card: '' };
    const again = await setUp(computer(), 'check', '', { act: () => answer });
    await again.state(told('both:off'));
    await again.press('Fix it');
    answer = { ok: false, say: 'It did not work.', page: '', card: '' };
    await again.press('Fix it');
    assert.equal(again.all().includes(said), false);
    assert.ok(again.all().includes('It did not work.'));
  });

  it('whatever keeps the name tags from printing has its line and its button, and the test tag is not the yellow one then', async () => {
    const well = [['ready', 'Sign in: Signed in.'], ['ready', 'Label printer: D450 BT is chosen.'], ['ready', 'Which TV: Lobby TV is connected.']];
    const yellow = (w) => w.button('Print a test tag').className.split(' ').includes('main');
    // [what is so, the answer's lines that are here too and the button in each, one press and what it sends (or the
    // help card it opens), is the test tag yellow?]
    for (const [name, more, press, sends, tag] of /** @type {[string, string[][], string, any, boolean][]} */ ([
      ['both:stopped', [['Name tags', 'Start printing']], 'Start printing', ['start-printing'], false],
      ['both:failing', [['Name tags', 'Fix it']], 'Fix it', ['fix-printer'], false],
      ['both:wrongdate', [['Name tags', 'Write tags by hand']], 'Write tags by hand', 'A child at the door always gets a tag.', false],
      ['both:offline', [['Internet', 'Look again'], ['Name tags', 'Show me how']], 'Show me how', 'The internet is down.', false],
      ['both:service', [['Internet', 'Look again'], ['Name tags', 'Show me how']], 'Look again', ['look-again'], false],
      ['both:offlineday', [['Internet', 'Look again'], ['Name tags', '']], 'Look again', ['look-again'], false],
      ['both:practice', [['Name tags', 'Open the settings page']], 'Open the settings page', ['open-settings-page'], true],
      ['both:check+practice', [['Name tags', 'I looked at it'], ['Name tags', 'Open the settings page']], 'I looked at it', ['looked-at-printer'], true],
      ['both:tvgone+practice', [['Name tags', 'Open the settings page']], 'Open the settings page', ['open-settings-page'], true],
    ])) {
      const w = await setUp(computer(), 'check');
      assert.deepEqual([lines(w), yellow(w)], [well, true]);
      await w.state(told(name));
      const { rows } = told(name).answer;
      const theirs = more.map(([job, does], i) => {
        const row = rows.filter((one) => one.job === job)[more.slice(0, i).filter(([other]) => other === job).length];
        return [row.level, `${job}: ${row.text}${does}`];
      });
      assert.deepEqual(lines(w), [well[0], well[1], ...theirs, well[2]], name);
      assert.equal(yellow(w), tag, name);
      assert.equal(/Print a test tag now, to be sure/.test(w.all()), tag, `${name}: nobody is told to do what cannot work`);
      await w.state(told('both:printing'));                 // a normal evening
      assert.deepEqual([lines(w), yellow(w)], [well, true], name);
      await w.state(told(name));
      await w.press(press);
      if (typeof sends === 'string') assert.deepEqual([w.at(), w.title(), w.did.acts], ['help', sends, []], name);
      else assert.deepEqual(w.did.acts, [sends], name);
    }
  });

  it('no state of the app leaves only green lines when no tag can come, and no button is there twice', async () => {
    for (const id of Object.keys(ONE)) for (const name of [`both:${id}`, `both:${id}+off`, `both:${id}+offlineday`]) {
      const { answer } = told(name);
      const w = await setUp(computer(), 'check');
      await w.state(told(name));
      const seen = lines(w);
      const held = answer.rows.some((row) => ['stopped', 'look'].includes(row.level) && ['Name tags', 'Label printer', 'Internet'].includes(row.job));
      if (held) assert.ok(seen.some(([level]) => level === 'stopped' || level === 'look'), `${name}: ${JSON.stringify(seen)}`);
      if (answer.rows.some((row) => row.job === 'Name tags' && row.level === 'stopped')) assert.equal(w.button('Print a test tag').className, 'btn', name);
      const buttons = w.page().querySelector('.jobs-check').querySelectorAll('button').map((b) => b.textContent);
      assert.equal(new Set(buttons).size, buttons.length, `${name}: ${buttons}`);
    }
  });

  it('a sign-in that is out says so once, and its button is the question, from this page and back to it', async () => {
    const out = await setUp(computer({ signedIn: 'out' }), 'check');
    await out.state(told('both:signedout'));
    assert.deepEqual(lines(out).slice(0, 3), [['stopped', 'Sign in: Signed out. Name tags will not print until someone signs in.Sign in'],
      ['ready', 'Label printer: D450 BT is chosen.'], ['stopped', 'Name tags: Waiting for someone to sign in.']]);
    const unsure = await setUp(computer({ signedIn: 'not known' }), 'check');
    await unsure.state(told('both:signedout'));
    assert.deepEqual(lines(unsure)[2], ['stopped', 'Name tags: Waiting for someone to sign in.Sign in']);
    await unsure.press('Sign in');
    assert.deepEqual([unsure.at(), unsure.did.acts], ['sign', []]);
    await unsure.key('Escape');
    assert.equal(unsure.at(), 'check');
  });

  it('while the app is still looking it says so, but not over the question about the test tag', async () => {
    const w = await setUp(computer(), 'check');
    await w.state(told('both:checking'));
    assert.deepEqual(lines(w).slice(2, 4), [['working', 'Internet: Checking.'], ['working', 'Name tags: Checking.']]);
    await w.press('Print a test tag');
    assert.equal(lines(w).length, 3, 'the lines over Yes and No stay where they are');
    await w.state(told('both:stopped'));
    assert.deepEqual(lines(w)[2], ['stopped', 'Name tags: Stopped.Start printing']);
  });

  it('when the app asks for a test tag itself, that button is there once; and nothing is pressed during an update', async () => {
    const ask = structuredClone(told('both:practice'));
    ask.answer.button = { action: 'print-test-tag', value: null, label: 'Print a test tag' };
    const w = await setUp(computer(), 'check');
    await w.state(ask);
    assert.equal(w.page().querySelectorAll('button').filter((b) => b.textContent === 'Print a test tag').length, 1);
    assert.ok(w.button('Print a test tag').className.includes('main'));
    await w.state(told('both:updating+off+practice'));
    assert.equal(w.page().querySelector('.jobs-check').querySelectorAll('button').length, 0);
    assert.equal(w.button('Print a test tag').className, 'btn');
  });

  it('a press that did not work says so under the list', async () => {
    const w = await setUp(computer(), 'check', '', { act: () => ({ ok: false, say: 'The app is fixing it already. Give it a minute.', page: '', card: '' }) });
    await w.state(told('both:off'));
    await w.press('Fix it');
    assert.deepEqual(w.told(), { say: 'The app is fixing it already. Give it a minute.', role: 'alert' });
  });

  it('the sign-in that comes through while the page is open is seen', async () => {
    const pc = computer({ signedIn: 'not known' });
    const w = await setUp(pc, 'check');
    pc.is.signedIn = 'in';
    await w.state(told('both:printing'));
    assert.deepEqual(lines(w)[0], ['ready', 'Sign in: Signed in.']);
  });

  it('a computer that only runs a TV has no printer to check and no tag to send', async () => {
    const tv = await setUp(computer({ roles: { print: false, display: true } }), 'check');
    assert.deepEqual(lines(tv).map(([, line]) => line), ['Sign in: Signed in.', 'Which TV: Lobby TV is connected.']);
    assert.equal(tv.button('Print a test tag'), null);
    await tv.state(told('tv:tvoffline'));
    assert.match(lines(tv)[1].join(' '), /^look Internet: .+Look again$/);
    await tv.press('Done');
    assert.equal(tv.at(), 'home');
  });

  it('a test tag is only sent when a person presses it; Yes ends it, No opens the help card', async () => {
    const w = await setUp(newComputer());
    await answers(w);
    await w.send();
    await w.enter();                                      // Enter on the title is no press on the button
    assert.deepEqual(w.did.acts, []);
    await w.press('Print a test tag');
    assert.deepEqual(w.did.acts, [['print-test-tag']]);
    assert.match(w.all(), /A test tag was sent\. Did a tag come out\?/);
    await w.state(told('both:printing'));
    assert.match(w.all(), /Did a tag come out\?/);
    await w.press('No');
    assert.equal(w.title(), 'The tags stopped coming out.');
    await w.turn('check');
    await w.press('Print a test tag');
    await w.press('Yes');
    assert.equal(w.at(), 'home');
  });

  it('the way to the check-in page is there once tags can print, in the first page\'s words, and not before', async () => {
    const w = await setUp(newComputer());
    await answers(w);
    await w.send();
    assert.equal(w.title(), 'Is it ready for club?');
    const { label } = told('both:ready').answer.button;
    for (const name of ['both:hello', 'both:off', 'both:out']) {
      await w.state(told(name));
      assert.equal(w.button(label), null, name);
      assert.equal(w.page().querySelector('.q-foot').querySelectorAll('button').length, 1, `${name}: only the way out`);
    }
    await w.state(told('both:ready'));
    assert.deepEqual(w.did.acts, [], 'nothing opens by itself');
    await w.press(label);
    assert.deepEqual(plain(w.did.acts), [['open-checkin']]);
    assert.equal(w.title(), 'Is it ready for club?', 'the test tag is still asked for');
    assert.ok(w.button('Print a test tag'));
    const tv = await setUp(computer({ roles: { print: false, display: true } }), 'check');
    assert.equal(tv.button(label), null);
    assert.equal(tv.page().querySelector('.q-foot').querySelectorAll('button').length, 1);
  });

  it('a test tag that was not sent says why, and can be tried again', async () => {
    const w = await setUp(computer(), 'check', '', { act: () => ({ ok: false, say: 'The part that prints is still starting. Try again in a minute.', page: '', card: '' }) });
    await w.press('Print a test tag');
    assert.deepEqual(w.told(), { say: 'The part that prints is still starting. Try again in a minute.', role: 'alert' });
    assert.ok(w.button('Print a test tag'));
    assert.equal(w.button('Print a test tag').closest('.q-body'), null, 'in a small window the lines scroll, and the button stays in sight');
    assert.doesNotMatch(w.all(), /Did a tag come out/);
  });

  it('right after Finish the last state is still the old one: the page does not say "not set up" over it', async () => {
    const w = await setUp(newComputer());
    const { sentence } = told('both:hello').answer;
    await w.state(told('both:hello'));
    await answers(w);
    await w.send();
    assert.equal(w.title(), 'Is it ready for club?');
    await w.state(told('both:hello'));
    assert.ok(sentence && !w.all().includes(sentence), sentence);
    await w.state(told('both:ready'));
    assert.ok(w.all().includes(told('both:ready').answer.sentence));
  });

  it('never closes by itself', async () => {
    const w = await setUp(newComputer());
    await answers(w);
    await w.send();
    await wait(1200);
    assert.equal(w.title(), 'Is it ready for club?');
    await w.press('Not now');
    assert.equal(w.at(), 'home');
  });
});
