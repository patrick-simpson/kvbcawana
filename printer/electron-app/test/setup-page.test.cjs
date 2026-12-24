'use strict';
// The setup wizard's page itself (static/setup.html): its own script, on a stand-in browser.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { openSetup } = require('./setup-page.cjs');

const cast = { settings: { screen: 'cast', hours: { start: '16:00', end: '20:00' } }, monitorId: 2, monitorGone: false };
/** From the first question to the last one: a computer with a screen and no printer, signed in. */
async function toTheEnd(page) {
  for (const step of ['role', 'signin', 'name', 'screen']) { assert.equal(page.step(), step); await page.click('next'); }
  assert.equal(page.step(), 'done');
}

describe('setup leaves the TV alone (code-shape-4, windows-6)', () => {
  it('Cast is on: the page says so, and no screen is sent', async () => {
    const page = await openSetup({ state: { display: cast } });
    assert.deepEqual([page.$('screen').hidden, page.$('cast-on').hidden], [true, false]);
    assert.match(page.$('cast-on').textContent, /turn Cast off first/);
    await toTheEnd(page);
    assert.equal(page.summary().Screen, 'Cast (it stays on)');
    await page.click('next');
    assert.equal(page.did.finished.length, 1);
    assert.equal(page.did.finished[0].screen, undefined);
    assert.equal(page.did.finished[0].monitorId, 2);
  });

  it('Cast is not on: the screen is chosen here as before', async () => {
    const page = await openSetup();
    assert.deepEqual([page.$('screen').hidden, page.$('cast-on').hidden, page.$('screen').value], [false, true, 'lobby']);
    await page.choose('screen', 'projector');
    await toTheEnd(page);
    assert.equal(page.summary().Screen, 'Projector');
    await page.click('next');
    assert.equal(page.did.finished[0].screen, 'projector');
  });

  it('a computer whose Display role is off, but that last had Cast, chooses a screen', async () => {
    const page = await openSetup({ state: { roles: { print: true, display: false, name: '' }, display: cast } });
    assert.deepEqual([page.$('screen').hidden, page.$('screen').value], [false, 'lobby']);
  });

  it('the TV is switched off while someone signs in again: the monitor it goes on is not changed', async () => {
    const display = { ...cast, settings: { ...cast.settings, screen: 'lobby' }, monitorId: null, monitorGone: true };
    const monitors = [{ id: 1, n: 1, label: 'Laptop', size: '1920 x 1080', primary: true }];
    const page = await openSetup({ state: { display, monitors } });
    await toTheEnd(page);
    assert.equal(page.summary().Monitor, 'The same as before (not connected now)');
    await page.click('next');
    assert.equal(page.did.finished[0].monitorId, null);
    // A computer that never had a monitor chosen takes the only one there is, as before.
    const fresh = await openSetup({ state: { display: { ...display, monitorGone: false }, monitors } });
    assert.deepEqual(fresh.monitors().map((m) => m.checked), [true]);
  });
});

describe('signing in again (windows-6)', () => {
  const words = 'made up words';
  const buttons = (page) => [page.$('next').textContent, page.$('skip').hidden];

  it('a passphrase typed on a computer that looks signed in is used, with Enter and with the button', async () => {
    for (const go of ['enter', 'click']) {
      const page = await openSetup();
      await page.click('next');
      assert.deepEqual([page.step(), ...buttons(page)], ['signin', 'Next', true]);
      await page.type('pass', words);
      assert.deepEqual(buttons(page), ['Sign in', false]);
      await page[go](go === 'enter' ? 'pass' : 'next');
      assert.deepEqual([page.did.signIns, page.$('pass').value, page.step()], [[words], '', 'name']);
    }
  });

  it('nothing typed: it goes on without asking anybody', async () => {
    const page = await openSetup();
    await toTheEnd(page);
    assert.deepEqual(page.did.signIns, []);
  });

  it('a wrong one stays on the page and says so; "Sign in later" goes on and forgets it', async () => {
    const page = await openSetup({ signIn: () => ({ ok: false, error: 'That is not the passphrase.', triesLeft: 4 }) });
    await page.click('next');
    await page.type('pass', words);
    await page.click('next');
    assert.deepEqual([page.step(), page.$('sign-bad').textContent, ...buttons(page)], ['signin', 'That is not the passphrase. 4 tries left.', 'Sign in', false]);
    await page.click('skip');
    assert.deepEqual([page.step(), page.$('pass').value, page.did.signIns.length], ['name', '', 1]);
  });

  it('the small Sign in button stays on the page, and the way on is Next again', async () => {
    const page = await openSetup({ state: { sync: { signedIn: false } } });
    await page.click('next');
    assert.deepEqual(buttons(page), ['Sign in', false]);
    await page.type('pass', words);
    await page.click('sign-in');
    assert.deepEqual([page.step(), page.$('sign-ok').hidden, ...buttons(page)], ['signin', false, 'Next', true]);
  });

  it('Enter pressed twice signs in once and goes on one step', async () => {
    let answer;
    const page = await openSetup({ signIn: () => new Promise((resolve) => { answer = resolve; }) });
    await page.click('next');
    await page.type('pass', words);
    await page.enter('pass');
    await page.enter('pass');
    answer({ ok: true });
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual([page.did.signIns, page.step()], [[words], 'name']);
  });
});
