'use strict';
// What the icon near the clock says (src/tray-look.js): the window's own answer, and when it is a warning.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { trayLook, CAN_WAIT } = require('../src/tray-look');
const { STATES } = require('../src/answer');

const look = (id, level, phase = 'club', sentence = 'x', clubHours = undefined) => trayLook({ night: { phase } }, { id, level, sentence }, clubHours);

describe('the icon near the clock', () => {
  it('says the window\'s own sentence', () => {
    assert.equal(look('signedout', 'stopped', 'club', 'This computer is signed out.').line, 'This computer is signed out.');
  });

  it('a tag going out changes nothing: no new words at every check-in', () => {
    const words = look('printing', 'working', 'club', 'Printing a tag.').line;
    assert.equal(words, 'Ready to print name tags.');
    assert.equal(look('printingcount', 'working').line, words);
  });

  it('warns for what needs a person, and never while it only checks', () => {
    for (const [id, level, trouble] of [['ready', 'ready', false], ['checking', 'working', false], ['shutdown', 'waiting', false], ['off', 'look', true], ['stopped', 'stopped', true]]) {
      assert.equal(look(id, level).trouble, trouble, id);
    }
  });

  it('on a day with no club a printer that is off is said, not warned about; what is really broken still is', () => {
    for (const id of CAN_WAIT) {
      assert.ok(Object.hasOwn(STATES, id), id);
      assert.equal(look(id, STATES[id].level, 'another day').trouble, false, id);
      for (const phase of ['before', 'check-in', 'club', 'pickup', 'after', 'not known']) assert.equal(look(id, STATES[id].level, phase).trouble, true, `${id} ${phase}`);
    }
    for (const id of ['signedout', 'broken', 'unset', 'check', 'jam', 'wrongdate', 'castout']) assert.equal(look(id, STATES[id].level, 'another day').trouble, true, id);
  });

  it('the same outside the club hours: a computer that only prints cannot tell a Wednesday with no club', () => {
    for (const phase of ['not known', 'before', 'after']) {
      assert.equal(look('off', 'look', phase, 'x', false).trouble, false, phase);
      assert.equal(look('off', 'look', phase, 'x', true).trouble, true, phase);
      assert.equal(look('signedout', 'stopped', phase, 'x', false).trouble, true, phase);
    }
    for (const phase of ['check-in', 'club', 'pickup']) assert.equal(look('off', 'look', phase, 'x', false).trouble, true, phase);
  });
});
