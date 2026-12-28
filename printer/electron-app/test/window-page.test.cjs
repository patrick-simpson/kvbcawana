'use strict';
// The one window's page (static/window/). Its real scripts run in window-world.cjs, on the real answers of
// src/answer.js: every sentence is up, every button sends a name the app knows, and nothing is claimed.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { openWindow, scripts, read, WINDOW } = require('./window-world.cjs');
const { told, ONE, KINDS } = require('./window-states.cjs');
const { ACTIONS, checkAction } = require('../src/window-actions');
const { STATES } = require('../src/answer');
const help = require('../static/help.json');

const FILES = fs.readdirSync(WINDOW).filter((f) => f !== 'preload.cjs');
const JS = FILES.filter((f) => f.endsWith('.js'));
const css = read('window.css');
const html = read('index.html');
const roles = ({ scene }) => ({ print: Boolean(scene.printer), display: Boolean(scene.tv) });
// Only a computer with a TV turns itself off after club.
const everyState = Object.keys(KINDS).flatMap((kind) => Object.keys(ONE).map((id) => `${kind}:${id}`)).filter((name) => name !== 'print:shutdown');
/** 'open-cast-controls' comes with the wiring (src/window-do.js); this exception can go once both are in one place. */
const taken = (action, value, has) => checkAction(action, value, has).ok || (action === 'open-cast-controls' && !Object.hasOwn(ACTIONS, action) && has.display);
const words = (node) => node.textContent.replace(/\u2060/g, '').replace(/\u00a0/g, ' ');

describe('the page is locked to its own files, and small enough to read', () => {
  it('a strict policy, no script or style written into the page, and only files of the app', () => {
    const policy = /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
    assert.match(policy, /^default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'$/);
    assert.doesNotMatch(html, /<script(?! src=")|<style|\son\w+=|\sstyle=|https?:/);
    for (const [, file] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      const real = file.startsWith('../../../print-server/public/brand/')
        ? path.resolve(WINDOW, '../../../../shared/brand', file.slice('../../../print-server/public/brand/'.length)) : path.join(WINDOW, file);
      assert.ok(fs.existsSync(real), file);
    }
    // A style or a handler inside a drawing would be stopped by the policy, and the drawing would be wrong.
    for (const file of JS) assert.doesNotMatch(read(file).replace(/^\s*(\/\/|\*).*$/gm, ''), /\sstyle="|<style|\son(click|load|error)="|https?:|eval\(|new Function/, file);
  });

  it('every script is on the page, window.js last, and each file says at its top what it is and stays short', () => {
    assert.deepEqual([...scripts()].sort(), [...JS].sort());
    assert.equal(scripts().at(-1), 'window.js');
    for (const file of FILES) {
      assert.match(read(file), /^(\/\/|\/\*|<!doctype html>\n<!--)/, `${file} does not say what it is`);
      assert.ok(read(file).split('\n').length <= 400, `${file} is too long to read`);
    }
  });

  it('the kit\'s shapes are the kit\'s, and the logo is the two-line one', async () => {
    const { get } = await openWindow();
    const kit = (file) => / d="([^"]+)"/.exec(fs.readFileSync(path.resolve(WINDOW, '../../../../shared/brand', file), 'utf8'))[1];
    assert.deepEqual({ ...get('SHAPES') }, { blob: kit('shapes/tip-blob.svg'), tab: kit('shapes/tab-c-journey.svg'), star: kit('shapes/starburst.svg'), sparkle: kit('doodles/sparkle-4pt.svg') });
    assert.match(html, /logos\/kvbc-awana-two-line-white\.svg" alt="[^"]+" width="264"/);   // at least 260 wide (docs/rules/brand-kit.md)
    assert.doesNotMatch(FILES.map(read).join('\n'), /stacked/);
  });

  it('only transform and opacity move, a quarter of a second at most, and nothing loops or waits', () => {
    assert.doesNotMatch(css, /@keyframes|animation|infinite|will-change/);
    for (const [, list] of css.matchAll(/transition: ([^;}]+)/g)) {
      if (list === 'none !important') continue;
      for (const one of list.split(/,\s*/)) assert.match(one, /^(transform|opacity) (\d+)ms/, one);
      for (const [, ms] of list.matchAll(/(\d+)ms/g)) assert.ok(Number(ms) <= 250, list);
    }
    assert.match(css, /prefers-reduced-motion: reduce/);
    for (const file of JS) assert.doesNotMatch(read(file), /setInterval|setTimeout|\bAudio\b/, file);
    assert.match(read('stage.js'), /prefers-reduced-motion: reduce\)'\)\.matches\) return/);
  });

  it('the help cards can be read by the page in the installed app (the switch that allows it is not turned off)', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    assert.notEqual(pkg.build.electronFuses.grantFileProtocolExtraPrivileges, false, 'page-help.js reads ../help.json with fetch(), which needs it');
    assert.ok(pkg.build.files.includes('static/**'));
  });
});

describe('home shows the answer, whatever it is', () => {
  it('there is a made-up night for every answer that can be the sentence', () => {
    const seen = new Set(everyState.map((name) => told(name).answer.id));
    const { WORDS } = require('../src/answer');
    assert.deepEqual(Object.keys(STATES).filter((id) => WORDS.say[id].sentence && !seen.has(id)), []);
  });

  it('the sentence, the small line, each job, its button and the steps by hand are all there', async () => {
    const w = await openWindow();
    for (const name of [...everyState, 'both:offline+off', 'both:signedout+page', 'both:jam+check+notv', 'print:stopped+check']) {
      const state = told(name);
      const { answer } = state;
      await w.state(state);
      assert.equal(words(w.page().querySelector('h1')), answer.sentence, name);
      const all = words(w.page());
      if (answer.small) assert.ok(all.includes(answer.small), `${name}: ${answer.small}`);
      // One line that only says the sentence again is not said twice.
      if (answer.rows.length > 1) for (const row of answer.rows) assert.ok(all.includes(`${row.job}: ${row.text}`), `${name}: ${row.text}`);
      for (const step of answer.until) assert.ok(all.includes(step), `${name}: ${step}`);
      if (answer.looked) assert.ok(all.includes(answer.looked), name);
      const signHere = ['signedout', 'castout'].includes(answer.id);
      for (const b of [answer.button, answer.second, ...answer.rows.map((row) => row.action)].filter(Boolean)) {
        if (answer.id === 'updating' || (signHere && b.action === 'sign-in')) continue;
        assert.ok(w.button(b.label), `${name}: no "${b.label}"`);
      }
      assert.equal(w.page().querySelectorAll('input').length, signHere ? 1 : 0, `${name}: the passphrase box`);
    }
  });

  it('every press on it sends a name the app takes from this computer, or turns to a page', async () => {
    for (const name of [...everyState, 'both:offline+failing', 'both:off+tvgone', 'both:jam+check+notv']) {
      const state = told(name);
      const w = await openWindow();
      await w.state(state);
      const count = w.page().querySelectorAll('button').length;
      for (let i = 0; i < count; i++) {
        await w.turn('home');
        await w.page().querySelectorAll('button')[i].click();
      }
      for (const [action, value] of w.did.acts) assert.ok(taken(action, value, roles(state)), `${name}: ${action} ${value}`);
      const big = state.answer.button;
      if (big && !['show-help', 'show-paper-way', 'sign-in'].includes(big.action)) assert.ok(w.did.acts.some(([action, value]) => action === big.action && (value || null) === big.value), `${name}: ${big.action} was never sent`);
    }
  });

  it('"No tag?" is one tap away while tags print, and opens the card for one missing tag', async () => {
    for (const name of ['both:ready', 'print:ready', 'both:printing', 'both:printingcount']) {
      const w = await openWindow();
      await w.state(told(name));
      const button = w.button('No tag?');
      const hint = w.page().querySelector(`#${button.getAttribute('aria-describedby')}`);
      assert.equal(words(hint), 'No tag? shows what to do when a tag did not come out.');       // it does not print one
      await w.press('No tag?');
      assert.equal(words(w.page().querySelector('h1')), help.problems.find((p) => p.id === 'one').title);
    }
    const tv = await openWindow();
    await tv.state(told('tv:up'));
    assert.equal(tv.button('No tag?'), null);
  });

  it('while a tag prints the buttons stay the very same ones, and nothing is said to a screen reader', async () => {
    const w = await openWindow();
    await w.state(told('both:ready'));
    const before = w.page().querySelector('.do').querySelectorAll('button').map((b) => b.textContent);
    await w.state(told('both:printingcount'));
    assert.deepEqual(w.page().querySelector('.do').querySelectorAll('button').map((b) => b.textContent), before);
    assert.equal(w.doc.getElementById('news').textContent, '');
    await w.state(told('both:off'));
    assert.match(w.doc.getElementById('news').textContent, /^The label printer is not connected\./);
  });

  it('while a tag prints nothing moves: the table stands where it stood, and the printer does not stir', async () => {
    const w = await openWindow({ motion: true });
    await w.state(told('both:ready'));
    // The words as high as the stylesheet makes them at 920 x 640: a line has about 48 letters, and is 21 points high.
    const lines = (node) => Math.ceil(words(node).length / 48) * 21;
    const roomForTwo = /\[data-fine=yes\] \.job:first-child \{ min-height: calc\(2 \* 1\.32em/.test(css) && /\.home \.small \{ min-height: 1\.4em;/.test(css);
    Object.defineProperty(w.page().querySelector('.home-in'), 'offsetHeight', { get() {
      const [first, ...others] = this.querySelectorAll('.job');
      const fine = roomForTwo && this.closest('.home').getAttribute('data-fine') === 'yes';
      const small = this.querySelector('.small');
      return 90 + (small ? 30 : 0) + Math.max(lines(first), fine ? 42 : 0) + others.reduce((sum, row) => sum + lines(row), 0);
    } });
    const seen = [];
    for (const name of ['both:ready', 'both:printingcount', 'both:printing', 'both:ready']) {
      await w.state(told(name));
      seen.push(w.doc.body.style['--table']);
    }
    assert.ok(Number.parseInt(seen[0], 10) < 374, 'the words are too few to say anything about the table');
    assert.deepEqual(seen, Array(4).fill(seen[0]));
    assert.equal(w.did.moves, 0);
    await w.state(told('both:off'));                                        // something is wrong: that may be seen
    assert.ok(w.did.moves > 0);
  });

  it('the scroll bar goes when the words fit again: they are measured without it', async () => {
    // Seen in a real window 720 wide: after three things wrong at once the bar stayed, because it made the lines narrower and so longer.
    const w = await openWindow();
    w.resize(720, 640);
    await w.state(told('both:service+wrongdate+practice'));
    const home = w.page().querySelector('.home-in').parent;
    let high = 490;
    let down = 0;
    const bar = () => home.dataset.scroll === 'yes';
    Object.defineProperty(home, 'scrollTop', { get: () => down, set: (to) => { down = bar() ? to : 0; } });
    Object.defineProperty(home.querySelector('.home-in'), 'offsetHeight', { get: () => { if (!bar()) down = 0; return high + (bar() ? 40 : 0); } });
    await w.state(told('both:service+wrongdate+practice'));
    assert.equal(home.dataset.scroll, 'yes');
    home.scrollTop = 30;                                                    // somebody reads further down, and the next look finds the same
    await w.state(told('both:service+wrongdate+practice'));
    assert.deepEqual([home.dataset.scroll, home.scrollTop], ['yes', 30]);
    high = 460;                                                             // this fits without the bar, and would not with it
    await w.state(told('both:signedout'));
    assert.equal(home.dataset.scroll, 'no');
  });

  it('nothing flies in from a corner: what was not there is put in its place before it can be seen', async () => {
    const w = await openWindow();
    const stage = w.doc.querySelector('.stage');
    // What the browser knows each time the page lets it take the places in: [is it seen, where does it stand].
    const taken = [];
    Object.defineProperty(stage, 'offsetWidth', { get() { taken.push(new Map(stage.children.map((n) => [n, [n.dataset.on, n.style.transform]]))); return 920; } });
    const showing = () => stage.children.filter((n) => n.dataset.on === 'yes');
    let came = 0;
    for (const go of [() => w.state(told('both:ready')), () => w.state(told('both:signedout')), () => w.turn('help', 'paper'), () => w.turn('home'), () => w.state(told('both:off')), () => w.state(told('both:ready'))]) {
      const before = showing();
      taken.length = 0;
      await go();
      for (const n of showing().filter((x) => !before.includes(x))) {
        came += 1;
        assert.ok(taken.some((map) => map.get(n)[0] === 'no' && map.get(n)[1] === n.style.transform), `${n.className} ${n.dataset.thing || ''} was seen on its way`);
      }
    }
    assert.ok(came > 10, 'hardly anything came: this proves nothing');
    // Only what can be seen moves; and the window opens, and changes its size, with everything in its place.
    assert.match(css, /\n\.thing, \.paint, \.chip \{[^}]*transition: opacity 200ms; \}/);
    assert.doesNotMatch(read('window.js'), /requestAnimationFrame/);
  });

  it('the window opens with everything in its place, and dragging its edge moves nothing slowly', async () => {
    const w = await openWindow();
    const seen = [];
    const { body } = w.doc;
    Object.defineProperty(body, 'offsetWidth', { get() { seen.push([body.dataset.still, body.style['--table']]); return 920; } });
    await w.state(told('both:ready'));
    assert.deepEqual(seen, [['yes', body.style['--table']]]);
    assert.equal(body.dataset.still, 'no');
    await w.state(told('both:off'));
    assert.equal(seen.length, 1);                                           // anything else may take its quarter second
    w.resize(720, 560);
    assert.deepEqual(seen[1], ['yes', body.style['--table']]);
    assert.notEqual(seen[1][1], seen[0][1]);
    assert.equal(body.dataset.still, 'no');
  });

  it('what came of a press is said to a screen reader each time, in a place that was there already', async () => {
    // A line that comes with its own role is often not read, so no line has one; the two places stand in index.html.
    assert.match(html, /<div id="pages"><\/div>\n<p id="news" class="unseen" role="status" aria-live="polite"><\/p>\n<p id="alarm" class="unseen" role="alert"><\/p>/);
    const w = await openWindow({ signIn: () => ({ ok: false, say: 'That is not the passphrase. Try again.' }), act: () => ({ ok: true, say: 'Looking now.', page: '', card: '' }) });
    const [alarm, news] = ['alarm', 'news'].map((id) => w.doc.getElementById(id));
    let said = [];
    for (const place of [alarm, news]) { const put = place.replaceChildren; place.replaceChildren = (...kids) => { put.call(place, ...kids); if (words(place)) said.push(`${place.getAttribute('role')}: ${words(place)}`); }; }
    await w.state(told('both:signedout'));
    assert.deepEqual(said, [], 'the title is read when the window opens');
    for (const typed of ['red', 'blue']) {                                  // wrong twice, in the same words
      w.page().querySelector('input').value = typed;
      await w.page().querySelector('form').press('submit');
    }
    assert.deepEqual(said, Array(2).fill('alert: That is not the passphrase. Try again.'));
    assert.equal(w.page().querySelector('.told').getAttribute('role'), null);
    await w.turn('help');
    assert.equal(words(alarm), '', 'the page it was about is gone');
    await w.state(told('both:ready'));
    await w.turn('home');
    said = [];
    await w.press('Print a test tag');
    assert.deepEqual(said, ['status: A test tag was sent. Did a tag come out?']);
    await w.press('Yes');
    await w.press('Open check-in');
    await w.press('Open check-in');
    assert.deepEqual(said.slice(1), Array(2).fill('status: Looking now.'));
  });

  it('the button for a missing tag says before it is pressed that the tag is asked for on the check-in page', async () => {
    const phone = fs.readFileSync(path.resolve(__dirname, '../../print-server/public/phone.html'), 'utf8');
    assert.match(phone, /<h3>Reprint a name tag<\/h3>/);
    const says = /check-in page.*\+.*Reprint a name tag/;
    const w = await openWindow();
    await w.state(told('both:ready'));
    assert.doesNotMatch(words(w.page()), says);
    for (const name of ['both:check', 'print:checkmany']) {
      await w.state(told(name));
      assert.ok(w.page().querySelector('[data-key="print-missing-tag"]'), name);
      assert.match(words(w.page().querySelector('.do')), says, name);
      assert.equal(words(w.page().querySelector('.do').children[0]), 'Count the tags first.', 'over the button that ends the note');
      await w.turn('help', 'check');                                        // and so does the card about it
      assert.match(words(w.page().querySelector('.steps')), says);
      await w.turn('home');
    }
  });

  it('the keyboard stays where it is while the state changes around it', async () => {
    const w = await openWindow();
    await w.state(told('both:ready'));
    w.button('Open check-in').focus();
    await w.state(told('both:printingcount'));
    assert.equal(w.doc.activeElement, w.button('Open check-in'));
    await w.state(told('both:off'));                                        // that button is gone: the sentence has it
    assert.equal(w.doc.activeElement, w.page().querySelector('h1'));
  });

  it('a press says what came of it; the same press twice is one press', async () => {
    let done;
    const w = await openWindow({ act: () => new Promise((r) => { done = r; }) });
    await w.state(told('both:off'));
    w.button('Fix it').click();
    w.button('Fix it').click();
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(w.did.acts, [['fix-printer']]);
    done({ ok: false, say: 'It could not be fixed.', page: '', card: '' });
    await new Promise((r) => setTimeout(r, 5));
    const line = w.page().querySelector('.told');
    assert.equal(line.textContent, 'It could not be fixed.');
    assert.equal(words(w.doc.getElementById('alarm')), words(line));
    await w.state(told('both:ready'));
    assert.equal(w.page().querySelector('.told'), null, 'an old "did not work" stays up when all is well');
  });

  it('while the printer is being fixed the other buttons work, and nobody is taken away from the page they opened', async () => {
    let done;
    const w = await openWindow({ act: (name) => (name === 'fix-printer' ? new Promise((r) => { done = r; }) : { ok: true, say: '', page: '', card: '' }) });
    await w.state(told('both:off'));
    w.button('Fix it').click();
    await new Promise((r) => setTimeout(r, 5));
    await w.press('Take it down');
    assert.deepEqual(w.did.acts, [['fix-printer'], ['hide-screen']]);
    await w.press('Write tags by hand');
    done({ ok: false, say: 'The quick fixes did not help.', page: 'owner', card: '' });
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(w.doc.body.getAttribute('data-page'), 'help');
    assert.equal(words(w.page().querySelector('h1')), help.paper.title);
  });

  it('what came of a press is said on the page it turns to, not lost on the way', async () => {
    const w = await openWindow({ act: () => ({ ok: false, say: 'The address does not look right.', page: 'owner', card: '' }) });
    await w.state(told('both:ready'));
    await w.press('Open check-in');
    assert.equal(w.doc.body.getAttribute('data-page'), 'owner');
    assert.equal(w.page().querySelector('.told').textContent, 'The address does not look right.');
    // A setup page that is not built opens Home, and Home says it.
    const h = await openWindow({ act: () => ({ ok: false, say: 'Windows does not know this printer.', page: 'no such page', card: '' }) });
    await h.state(told('both:off'));
    await h.press('Fix it');
    assert.equal(h.page().querySelector('.told').textContent, 'Windows does not know this printer.');
  });

  it('after a test tag it asks if one came out. Yes ends it, No opens the card, trouble ends it too', async () => {
    const w = await openWindow();
    await w.state(told('print:ready'));
    await w.press('Print a test tag');
    assert.deepEqual(w.did.acts, [['print-test-tag']]);
    assert.match(words(w.page()), /A test tag was sent\. Did a tag come out\?/);
    assert.ok(w.button('Open check-in') && w.button('No tag?'), 'the desk goes on while the question stands');
    assert.equal(w.button('Print a test tag'), null, 'one question at a time');
    await w.press('Yes');
    assert.doesNotMatch(words(w.page()), /Did a tag come out/);
    assert.ok(w.button('Print a test tag'));
    await w.press('Print a test tag');
    await w.press('No');
    assert.equal(words(w.page().querySelector('h1')), 'The tags stopped coming out.');
    await w.turn('home');
    await w.press('Print a test tag');
    // The printer goes quiet for a moment while a tag comes out, and the app looks again: the question waits.
    for (const quiet of ['print:printing', 'print:checking', 'print:starting', 'print:ready']) {
      await w.state(told(quiet));
      assert.match(words(w.page()), /Did a tag come out/, quiet);
      assert.ok(w.button('No'), quiet);
    }
    for (const trouble of ['print:out', 'print:fixing', 'print:offline', 'print:shutdown']) {
      await w.state(told(trouble));
      assert.doesNotMatch(words(w.page()), /Did a tag come out/, trouble);
      await w.state(told('print:ready'));
      assert.doesNotMatch(words(w.page()), /Did a tag come out/, 'it is over, and does not come back');
      await w.press('Print a test tag');
      assert.match(words(w.page()), /Did a tag come out/);
    }
  });

  it('nobody has to answer: once the window was put away, the question about the test tag is gone', async () => {
    const w = await openWindow();
    await w.state(told('both:ready'));
    await w.press('Print a test tag');
    assert.match(words(w.page()), /Did a tag come out/);
    await w.hide();
    assert.doesNotMatch(words(w.page()), /Did a tag come out/);
    for (const label of ['Open check-in', 'No tag?', 'Print a test tag']) assert.ok(w.button(label), label);
    await w.turn('help');
    await w.hide();                                        // a page with nothing to put away
    assert.equal(w.doc.body.getAttribute('data-page'), 'help');
  });

  it('a wrong passphrase says so in red, is not kept, and what is typed is not lost to a new state', async () => {
    const w = await openWindow({ signIn: () => ({ ok: false, say: 'That is not the passphrase. Try again.' }) });
    await w.state(told('both:signedout'));
    const box = w.page().querySelector('input');
    assert.equal(box.getAttribute('type'), 'password');
    box.value = 'half typed';
    box.focus();
    await w.state(told('both:signedout+tvgone'));
    assert.equal(w.page().querySelector('input'), box);
    assert.equal(box.value, 'half typed');
    assert.equal(w.doc.activeElement, box);
    await w.page().querySelector('form').press('submit');
    assert.deepEqual(w.did.signIns, ['half typed']);
    assert.equal(box.value, '');
    assert.equal(w.page().querySelector('.told').getAttribute('data-ok'), 'no');
  });

  it('a visitor can have the TV when nothing is wrong, on both kinds of TV computer, and Cast that is on can be stopped', async () => {
    for (const name of ['tv:up', 'both:ready', 'tv:darkuntil']) {
      const w = await openWindow();
      await w.state(told(name));
      await w.press('Let a visitor use the TV');
      assert.deepEqual(w.did.acts, [['start-cast']], name);
    }
    for (const name of ['tv:caston', 'tv:tvgone', 'print:ready', 'both:off']) {
      const w = await openWindow();
      await w.state(told(name));
      assert.equal(w.button('Let a visitor use the TV'), null, name);
      assert.equal(Boolean(w.button('Open the Cast controls')), name === 'tv:caston', name);
      if (name === 'tv:caston') { await w.press('Open the Cast controls'); await w.press('Stop'); assert.deepEqual(w.did.acts, [['open-cast-controls'], ['stop-cast']]); }
    }
  });
});

describe('a visitor on a Sunday, at a computer that prints too', () => {
  const VISITOR = 'Let a visitor use the TV';
  const has = async (name) => { const w = await openWindow(); await w.state(told(name)); return w; };
  it('the label printer is off, as it always is then: the button is there all the same, once', async () => {
    // `darkuntil`: no club today, and nothing on the TV.
    for (const trouble of ['off', 'stilloff', 'missing', 'unset', 'out', 'jam', 'stopped', 'signedout', 'check', 'practice', 'downloading']) {
      const w = await has(`both:darkuntil+${trouble}`);
      assert.equal(w.page().querySelectorAll('button').filter((b) => b.textContent === VISITOR).length, 1, trouble);
      await w.press(VISITOR);
      assert.deepEqual(w.did.acts, [['start-cast']], trouble);
    }
  });
  it('but not with no internet, a TV that is not there, a new version going in, or while tags are written by hand', async () => {
    for (const name of ['both:darkuntil+offline', 'both:darkuntil+service', 'both:off+tvgone', 'both:off+notv', 'both:darkuntil+off+updating', 'both:darkuntil+shutdown', 'both:off', 'both:signedout', 'both:off+caston']) {
      const w = await has(name);
      assert.equal(w.button(VISITOR), null, name);
    }
  });
});

describe('stopping Cast', () => {
  it('is not the yellow button while a visitor has the TV, and neither is taking the TV down', async () => {
    const yellow = async (name) => { const w = await openWindow(); await w.state(told(name)); return w.page().querySelectorAll('.main').map((b) => b.textContent); };
    for (const name of ['tv:caston', 'tv:up']) assert.deepEqual(await yellow(name), [], name);
    assert.deepEqual(await yellow('tv:castaway'), ['Show it now']);
    assert.deepEqual(await yellow('both:caston'), ['Open check-in']);
  });

  it('is one press away on Home whatever else is wrong, and there is never more than one button for it', async () => {
    let seen = 0;
    for (const kind of ['both', 'tv']) for (const trouble of [...Object.keys(ONE), 'offline+off', 'jam+check+practice']) {
      const name = `${kind}:caston+${trouble}`;
      const { answer, scene } = told(name);
      if (!scene.tv || scene.tv.name !== 'Cast' || answer.id === 'updating') continue;
      const w = await openWindow();
      await w.state(told(name));
      const stops = w.page().querySelectorAll('button').filter((b) => ['Stop', 'Stop Cast'].includes(b.textContent));
      assert.equal(stops.length, 1, `${name}: ${words(w.page())}`);
      await stops[0].click();
      assert.deepEqual(w.did.acts, [['stop-cast']], name);
      if (stops[0].textContent !== 'Stop Cast') continue;
      seen += 1;
      const says = w.page().querySelector(`#${stops[0].getAttribute('aria-describedby')}`);
      assert.equal(words(says), 'Cast is how a visitor shows slides on the TV. Stop Cast ends only that.', `${name}: a word nobody knows, and what the button does`);
    }
    assert.ok(seen > 5, 'the troubles that hide the button are not here');
    // The longest list (six lines) needs the room itself, or its last line runs under the foot of the window.
    for (const [name, lines] of [['both:service+castout', 5], ['both:service+tvgone+castout', 6]]) {
      const w = await openWindow();
      await w.state(told(name));
      assert.equal(told(name).answer.rows.length, lines, name);
      assert.equal(Boolean(w.page().querySelector('#cast-is')), lines < 6, name);
      assert.equal(w.button('Stop Cast').getAttribute('aria-describedby'), lines < 6 ? 'cast-is' : null, name);
    }
    // The question about a test tag does not hide it either.
    const asked = await openWindow();
    await asked.state(told('both:castaway'));
    await asked.press('Print a test tag');
    assert.ok(asked.button('Stop Cast') && asked.button('Yes'));
    assert.equal(asked.button('Print a test tag'), null);
    // Without Cast there is nothing to stop; and nothing that is pressed during an update would last.
    for (const name of ['both:offline', 'tv:up', 'print:off', 'both:caston+updating']) {
      const w = await openWindow();
      await w.state(told(name));
      assert.equal(w.button('Stop Cast'), null, name);
      assert.equal(w.page().querySelector('#cast-is'), null, name);
    }
  });
});

describe('what comes from outside is only ever words', () => {
  it('the TV\'s name and this computer\'s name cannot become a part of the page', async () => {
    const w = await openWindow({ owner: () => ({ rows: [['TV', '<img src=x>']], startWithWindows: 'on', fullReset: '', checkinUrl: '<b>' }) });
    const state = told('both:upuntil');
    state.about.name = '<img src=x onerror=1>';
    state.answer.rows[2].text = 'Up now on the <script>.';
    await w.state(state);
    assert.ok(words(w.page()).includes('<script>'));
    assert.ok(words(w.page()).includes('<img src=x onerror=1>'));
    await w.turn('owner');
    assert.ok(words(w.page()).includes('<img src=x>'));
    // The only HTML ever set is a drawing of our own: art.js, screens.js, pictures.js, the marks and the sky.
    const sets = JS.flatMap((f) => [...read(f).matchAll(/(innerHTML|outerHTML|insertAdjacentHTML|document\.write)/g)].map((m) => `${f} ${m[1]}`));
    assert.deepEqual(sets, ['bits.js innerHTML', 'stage.js innerHTML', 'stage.js insertAdjacentHTML', 'stage.js innerHTML']);
    assert.match(read('art.js'), /data-name=""/);
    assert.match(read('stage.js'), /querySelector\('\[data-name\]'\)\.textContent = name/);
  });
});

describe('the picture draws nothing the app does not know', () => {
  it('a printer has its colors only when it is known to be well, and only a D450 has that name on it', async () => {
    const { get } = await openWindow();
    const printer = get('printerArt');
    const plain = printer({ tone: 'none', kind: 'd450', tag: 'none' }, false);
    for (const tone of ['bad', 'look', 'work']) assert.equal(printer({ tone, kind: 'd450', tag: 'none' }, false), plain, tone);
    assert.notEqual(printer({ tone: 'good', kind: 'd450', tag: 'none' }, false), plain);
    assert.match(plain, /D450/);
    for (const tone of ['good', 'none']) assert.doesNotMatch(printer({ tone, kind: 'other', tag: 'none' }, false), /<text/);
    assert.doesNotMatch(read('art.js').replace(/^\/\/.*$/gm, ''), /lamp|cord|plug/i);
  });

  it('the names over the things can be read from across the desk: no smaller than 15 points, however low the picture is', () => {
    assert.match(css, /\.chip-name \{[^}]*font-size: max\(\.62em, 15px\);/);
    const word = Number(/between\((\d+), 24 \* unit/.exec(read('stage.js'))[1]);        // the smallest the word under it can be
    assert.ok(word >= 15, String(word));
  });

  it('a TV that is not known shows nothing, and no screen has words, a number or a clock on it', async () => {
    const { get } = await openWindow();
    const { scene: { tv } } = told('both:loading');
    assert.equal(tv.shows, 'unknown');
    for (const shows of ['lobby', 'projector', 'journey', 'classroom', 'cast', 'dark', 'unknown']) assert.doesNotMatch(get('screenArt')(shows), /<text|<image/, shows);
    assert.equal(get('screenArt')('something new'), get('screenArt')('unknown'));
  });

  it('a TV nobody knows anything about still stands on the table: its frame and its foot can be told from the paint', async () => {
    const { get } = await openWindow();
    const plain = get('tvArt')({ tone: 'none', shows: 'unknown', name: '' });
    const light = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    const apart = (a, b) => { const [low, high] = [light(a), light(b)].sort((x, y) => x - y); return (high + 0.05) / (low + 0.05); };
    const paint = /\.paint\[data-tone=none\] \{ color: (#\w{6})/.exec(css)[1];
    const [, foot, frame] = [...plain.matchAll(/<(?:rect|path) [^>]*fill="(#\w{6})"/g)].slice(1).map((m) => m[1]);
    assert.ok(apart(foot, paint) >= 1.9, `foot ${foot} on ${paint}`);
    assert.ok(apart(frame, paint) >= 1.35, `frame ${frame} on ${paint}`);
  });

  it('the scene stands up for every state: the things of this computer and no others', async () => {
    const w = await openWindow();
    for (const name of everyState) {
      const state = told(name);
      await w.state(state);
      const on = (id) => w.doc.querySelector(`[data-thing="${id}"]`).getAttribute('data-on') === 'yes';
      assert.equal(on(state.scene.front), true, name);
      if (!state.scene.printer) assert.equal(on('printer'), false, name);
      if (!state.scene.tv) assert.equal(on('tv'), false, name);
      assert.equal(w.doc.body.getAttribute('data-mood'), state.scene.mood);
    }
    for (const mood of ['calm', 'working', 'look', 'stopped', 'unknown']) assert.match(css, new RegExp(`\\[data-mood=${mood}\\] \\{ --sky`));
  });
});

describe('Help', () => {
  const cards = (w) => w.page().querySelectorAll('.card').map((c) => c.getAttribute('data-key'));

  it('the card for what is wrong comes first and says so; then the paper way', async () => {
    const w = await openWindow();
    await w.state(told('both:jam'));
    await w.press('Help');
    assert.deepEqual(cards(w).slice(0, 2), ['hardware', 'paper']);
    assert.equal(cards(w).length, 9);
    assert.match(words(w.page().querySelector('[data-now="yes"]')), /^Right now/);
    assert.match(words(w.page()), /Right now: The label printer is jammed\./);
    await w.state(told('both:ready'));                                      // it was fixed while they read
    assert.equal(cards(w)[0], 'paper');
    assert.equal(w.page().querySelector('[data-now="yes"]'), null);
    assert.match(words(w.page()), /Right now: Ready to print name tags\./);
  });

  it('the card for right now never runs into the one under it: its row grows, and in a low window its sign is on the picture', () => {
    // Nothing has a size in here. Measured in a real window at 720 x 560: "The printer is jammed or out of labels" with its sign.
    assert.match(css, /\.cards \{[^}]*grid-template: repeat\(3, minmax\(min-content, 1fr\)\)/);
    assert.match(css, /\.card \{ position: relative;/);
    assert.match(/@media \(max-height: 600px\) \{([\s\S]*?)\n\}|@media \(max-height: 600px\)([\s\S]*?)\n\n/.exec(css)[0], /\.card em \{ position: absolute;/);
  });

  it('a TV computer has the TV\'s card first', async () => {
    const w = await openWindow();
    await w.state(told('tv:up'));
    await w.turn('help');
    assert.equal(cards(w)[0], 'tv');
  });

  it('every card opens from the list, says all its steps, and has a way back', async () => {
    const w = await openWindow();
    await w.state(told('both:off'));
    const plain = (step) => step.replace(/\[\[(\w+)\]\]\.?/g, (_, key) => help.names[key].text).replace(/\s+/g, ' ');
    for (const card of help.problems) {
      await w.turn('help');
      await w.page().querySelector(`[data-key="${card.id}"]`).click();
      assert.equal(words(w.page().querySelector('h1')), card.title);
      const said = words(w.page()).replace(/\./g, '');
      for (const line of [...card.steps, card.see, card.warning, card.note].filter(Boolean)) assert.ok(said.includes(plain(line).replace(/\./g, '')), `${card.id}: ${line}`);
      await w.press('All help cards');
      assert.equal(cards(w).length, 9);
    }
  });

  it('a step\'s button is there when this computer has the job, sends a name the app takes, and is bold words when it has not', async () => {
    for (const name of ['both:check', 'print:out', 'tv:up', 'both:ready']) {
      const state = told(name);
      for (const card of help.problems) {
        const w = await openWindow();
        await w.state(state);
        await w.turn('help', card.id);
        const count = w.page().querySelectorAll('.steps')[0].querySelectorAll('button').length;
        for (let i = 0; i < count; i++) {
          await w.turn('help', card.id);
          await w.page().querySelector('.steps').querySelectorAll('button')[i].click();
        }
        for (const [action, value] of w.did.acts) assert.ok(checkAction(action, value, roles(state)).ok, `${name} ${card.id}: ${action}`);
        if (name === 'tv:up' && card.id !== 'tv') assert.deepEqual(w.did.acts, card.id === 'signedout' ? [['sign-in']] : [], `${card.id} offers a printer button on a TV computer`);
        if (name === 'both:check' && card.id === 'stopped') assert.deepEqual(w.did.acts, [['fix-printer'], ['print-test-tag']]);
      }
    }
  });

  it('the last resort for old tags has a button to the settings page, and names the way from there', async () => {
    const w = await openWindow();
    await w.state(told('both:jam'));
    await w.turn('help', 'hardware');
    const warning = w.page().querySelector('.careful');
    assert.match(words(warning), /Open the settings page Then Printing, At the laptop, Clear waiting labels\./);
    await warning.querySelector('button').click();
    assert.deepEqual(w.did.acts, [['open-settings-page']]);
    await w.state(told('tv:up'));                             // no tags there, so no button either
    await w.turn('help', 'hardware');
    assert.equal(w.page().querySelector('.careful').querySelector('button'), null);
  });

  it('a computer that only runs a TV is told how to sign in for Cast, and not to write tags by hand', async () => {
    const w = await openWindow();
    await w.state(told('tv:castout'));
    await w.turn('help', 'signedout');
    assert.match(words(w.page()), /Name tags and Cast need this computer signed in/);
    assert.doesNotMatch(words(w.page()), /by hand|No tags/);
    assert.deepEqual(w.page().querySelectorAll('.steps .n').map(words), ['1', '2', '3']);
    await w.press('Sign in');
    assert.deepEqual(w.did.acts, [['sign-in']]);
    await w.state(told('both:signedout'));
    await w.turn('help', 'signedout');
    await w.press('Write tags by hand');
    assert.equal(words(w.page().querySelector('h1')), help.paper.title);
  });

  it('nobody at the desk is sent to the TV\'s computer: they ask a director, and only a TV computer has the buttons', async () => {
    for (const [name, steps, buttons] of [['print:ready', 1, []], ['both:ready', 4, ['What goes on the TV?', 'Load it again', 'Show it now']], ['tv:up', 4, ['What goes on the TV?', 'Load it again', 'Show it now']],
      // The downstairs screen is black by its own clock: "Dark? Click Show it now" would light nothing.
      ['tv:black', 3, ['What goes on the TV?', 'Load it again']], ['both:black', 3, ['What goes on the TV?', 'Load it again']]]) {
      const w = await openWindow();
      await w.state(told(name));
      await w.turn('help', 'tv');
      assert.match(words(w.page().querySelector('.steps li')), /another computer.*Ask a director/);
      assert.equal(w.page().querySelectorAll('.steps .n').length, steps, name);
      assert.deepEqual(w.page().querySelector('.steps').querySelectorAll('button').map((b) => b.textContent), buttons, name);
      if (steps !== 4) continue;
      assert.match(words(w.page()), /Show it now.? It puts the screen on the TV\. Nothing else changes\./);
      await w.press('What goes on the TV?');                  // that one question, not the list of everything that is set up
      assert.equal(w.doc.body.getAttribute('data-page'), 'screen');
      assert.equal(words(w.page().querySelector('h1')), 'What goes on the TV?');
      await w.press('Back');
      assert.equal(w.doc.body.getAttribute('data-page'), 'home');
    }
  });

  it('the paper way is one tap from the list and from each card that needs it, and is a page of its own', async () => {
    const w = await openWindow();
    await w.state(told('both:offline'));
    await w.turn('help', 'internet');
    await w.press('Write tags by hand');
    assert.equal(words(w.page().querySelector('h1')), help.paper.title);
    for (const step of help.paper.steps) assert.ok(words(w.page()).includes(step), step);
    // Nothing has a size in here. Measured in a real window at 720 x 560 and 860 x 610: all five steps and the way back, with no scrolling.
    assert.match(css, /@media \(max-height: 630px\) \{ \.steps\.large \{ [^}]*font-size: 19px; \} \}/);
    assert.match(css, /\.steps\.large \{[^}]*font-size: clamp\(22px/);
  });

  it('an unknown card is the list, an unknown page is Home, and Escape goes Home', async () => {
    const w = await openWindow();
    await w.state(told('both:off'));
    await w.turn('help', 'nothing-like-it');
    assert.equal(cards(w).length, 9);
    await w.key('Escape');
    assert.equal(w.doc.body.getAttribute('data-page'), 'home');
    await w.turn('__proto__');
    assert.equal(w.doc.body.getAttribute('data-page'), 'home');
  });
});

describe('for the owner', () => {
  const given = { rows: [['Version', '13.0.0'], ['Print server', 'http://localhost:3456']], startWithWindows: 'on', fullReset: 'old', checkinUrl: 'https://awana.example.org/checkin' };

  it('shows what it is given, and its buttons send names the app takes', async () => {
    const w = await openWindow({ owner: () => given });
    await w.state(told('both:ready'));
    await w.press('For the owner');
    for (const line of ['Version', '13.0.0', 'http://localhost:3456', 'https://awana.example.org/checkin']) assert.ok(words(w.page()).includes(line), line);
    for (const label of ['Restart printing', 'Look for an update', 'Open the log', 'Open the settings page', 'Update it']) await w.press(label);
    assert.deepEqual(w.did.acts.map(([action]) => action), ['restart-printing', 'look-for-update', 'open-log', 'open-settings-page', 'allow-full-reset']);
    for (const [action, value] of w.did.acts) assert.ok(checkAction(action, value, { print: true, display: true }).ok, action);
  });

  it('Restart printing says at once that it waits for the tag that is printing, and then how it went', async () => {
    const WAITS = 'Waiting for the tag that is printing.';
    for (const tagPrinting of [true, false]) {
      const over = [];
      const w = await openWindow({ owner: () => ({ ...given, tagPrinting }), act: () => new Promise((r) => { over.push(r); }) });
      await w.state(told('print:ready'));
      await w.turn('owner');
      const press = async () => { w.button('Restart printing').click(); await new Promise((r) => { setTimeout(r, 5); }); };   // its answer is not waited for
      await press();
      assert.equal(words(w.page()).includes(WAITS), tagPrinting, 'only when one is printing');
      await press();
      assert.deepEqual([w.did.acts.length, words(w.page()).includes(WAITS)], [1, tagPrinting], 'a second press changes nothing');
      over[0]({ ok: true, say: 'The part that prints is running again.', page: '', card: '' });
      await new Promise((r) => { setTimeout(r, 5); });
      assert.ok(words(w.page()).includes('The part that prints is running again.') && !words(w.page()).includes(WAITS));
      await press();
      assert.equal(w.did.acts.length, 2, 'and the next one works');
    }
  });

  it('starting with Windows goes back to what is so when it could not be changed', async () => {
    const w = await openWindow({ owner: () => given, act: () => ({ ok: false, say: 'Windows did not take it.', page: '', card: '' }) });
    await w.state(told('tv:up'));
    await w.turn('owner');
    const box = w.page().querySelector('input');
    assert.equal(box.checked, true);
    box.checked = false;
    await box.press('change');
    assert.deepEqual(w.did.acts, [['start-with-windows', 'off']]);
    assert.equal(box.checked, true);
    assert.ok(ACTIONS['start-with-windows'].values.includes('off'));
    assert.equal(w.button('Restart printing'), null, 'a TV computer has nothing to restart');
  });

  it('the check-in page\'s address can be changed, and is only shown as changed when it was', async () => {
    let answer = { ok: false, say: 'That is not a web address.' };
    const w = await openWindow({ owner: () => given, save: () => answer });
    await w.state(told('print:ready'));
    await w.turn('owner');
    await w.press('Change it');
    const box = w.page().querySelector('form').querySelector('input');
    assert.equal(box.value, given.checkinUrl);
    box.value = ' https://new.example.org/checkin ';
    await w.page().querySelector('form').press('submit');
    assert.equal(JSON.stringify(w.did.saves), JSON.stringify([{ checkinUrl: 'https://new.example.org/checkin' }]));
    assert.ok(w.page().querySelector('form'), 'the box closed on an address that was refused');
    answer = { ok: true, say: '' };
    await w.page().querySelector('form').press('submit');
    assert.equal(w.page().querySelector('form'), null);
    assert.ok(words(w.page()).includes('https://new.example.org/checkin'));
  });
});

describe('the window\'s own words', () => {
  it('are plain and short, promise nothing, and name no thing the app cannot know', async () => {
    const { get } = await openWindow();
    const { owner, setup, ...SAY } = get('SAY');
    // Every line of the setup, the ones in lists too, each with the name it has in words.js.
    const lines = (key, value) => (typeof value === 'string' ? [[key, value]] : Object.entries(value).flatMap(([k, v]) => lines(`${key}.${k}`, v)));
    const plain = [...Object.entries(SAY), ...lines('setup', setup)];
    const TECH = /\b(port|server|log|cache|queue|sync|worker|cloud|URL|localhost|API|HTTP|Bluetooth)\b/i;
    for (const [key, line] of [...plain, ...Object.entries(owner)]) {
      assert.doesNotMatch(line, /[\u2014\u2013]| - |!/, `${key}: ${line}`);
      for (const sentence of line.split(/(?<=[.?])\s+/)) assert.ok(sentence.split(/\s+/).length <= 18, `${key}: ${sentence}`);
      // The drawings' own wrong lines (WINDOW.md, 4) must not come back.
      assert.doesNotMatch(line, /printer is (on|off)\b|will print when|none are lost|come out by themselves|\btick\b|printed\b/i, `${key}: ${line}`);
    }
    for (const [key, line] of plain) assert.doesNotMatch(line, TECH, `${key}: ${line}`);
  });

  it('are used, every one', async () => {
    const { get } = await openWindow();
    const code = JS.filter((f) => f !== 'words.js').map(read).join('\n');
    const { owner, setup, ...SAY } = get('SAY');
    const unused = (name, words) => Object.keys(words).filter((key) => !new RegExp(`\\b${name}\\.${key}\\b`).test(code)).map((key) => `${name}.${key}`);
    assert.deepEqual([...unused('SAY', SAY), ...unused('own', owner).filter((key) => !code.includes(key.replace('own', 'SAY.owner'))), ...unused('say', setup).filter((key) => !code.includes(key.replace('say', 'SAY.setup')))], []);
  });
});

describe('the pages main.js can turn to', () => {
  it('home, help and owner are here', async () => {
    const { get } = await openWindow();
    for (const name of ['home', 'help', 'owner']) assert.ok(get('Pages')[name], name);
  });
  it('the setup pages are here', async () => {
    const { get } = await openWindow();
    for (const name of ['setup', 'does', 'sign', 'name', 'printer', 'screen', 'tv', 'hours', 'off', 'check']) assert.ok(get('Pages')[name], name);
  });
});
