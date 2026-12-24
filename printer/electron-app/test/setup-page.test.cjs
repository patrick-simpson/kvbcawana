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
