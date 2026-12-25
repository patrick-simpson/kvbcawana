'use strict';
// waitFor (expect.cjs): the tests wait for the thing itself instead of a fixed pause.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { waitFor } = require('./expect.cjs');

describe('waitFor', () => {
  it('waits as long as the thing takes, however slow, and then returns', async () => {
    let done = false;
    setTimeout(() => { done = true; }, 120);
    await waitFor(() => done, 'the slow thing');
    assert.equal(done, true);
  });
  it('gives up with a message naming what it waited for', async () => {
    await assert.rejects(waitFor(() => false, 'a thing that never happens', 30), /a thing that never happens/);
  });
});
