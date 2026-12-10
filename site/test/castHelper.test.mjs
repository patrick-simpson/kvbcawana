// The writing helper in Cast's control window (owner 2026-12-03): the invite email's parts,
// and a friendlier version used only when it keeps the presenter's link exactly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { INVITE_LINK_MARK, inviteForHelper, inviteFromHelper, inviteKeepsLink, inviteMail, inviteMailParts, inviteMailTo } from '../cast/logic.js';

test('the invite email is the same as before, built from its parts', () => {
  const o = { name: 'Mark Jones', date: '2026-12-06', link: 'https://cast.kvbchurch.org/#invite=abc' };
  const { subject, body } = inviteMailParts(o);
  assert.match(body, /^Hi Mark,/);
  assert.ok(body.includes(o.link));
  assert.equal(inviteMail(o), inviteMailTo(subject, body));
});

test('a friendlier invite is used only if it still carries the exact link', () => {
  const link = 'https://cast.kvbchurch.org/#invite=abc';
  assert.equal(inviteKeepsLink(`Hi Mark! Here is your link: ${link} See you Sunday.`, link), true);
  assert.equal(inviteKeepsLink('Hi Mark! Here is your link: https://cast.kvbchurch.org/ See you.', link), false);
  assert.equal(inviteKeepsLink('anything', ''), false);
});

test('the desk asks the helper for the house line and the invite, nothing else', () => {
  const desk = readFileSync(new URL('../cast/desk/desk.js', import.meta.url), 'utf8');
  assert.match(desk, /kind: 'cast-house'/);
  assert.match(desk, /kind: 'invite'/);
  assert.match(desk, /inviteKeepsLink\(s, link\)/);
});

test('the helper never sees the invite link: a placeholder goes out and the link comes back (IP-20261209-02)', () => {
  const o = { name: 'Mark Jones', date: '2026-12-06', link: 'https://cast.kvbchurch.org/#invite=abc' };
  const { body } = inviteMailParts(o);
  const sent = inviteForHelper(body, o.link);
  assert.ok(!sent.includes(o.link));
  assert.ok(!sent.includes('#invite='));
  assert.equal(sent.split(INVITE_LINK_MARK).length - 1, 1);
  assert.equal(sent.split('\n').length, body.split('\n').length, 'the lines stay');
  const idea = `Hi Mark!\n\nYour link for Sunday:\n${INVITE_LINK_MARK}\n\nSee you then!`;
  assert.equal(inviteKeepsLink(idea, o.link), true);
  assert.equal(inviteFromHelper(idea, o.link), `Hi Mark!\n\nYour link for Sunday:\n${o.link}\n\nSee you then!`);
  assert.equal(inviteFromHelper(sent, o.link), body);
  assert.equal(inviteKeepsLink('Hi Mark! No link here.', o.link), false);
  assert.equal(inviteKeepsLink(`${INVITE_LINK_MARK} and again ${INVITE_LINK_MARK}`, o.link), false);
  assert.equal(inviteKeepsLink(`Hi [link] there`, o.link), false);
  const desk = readFileSync(new URL('../cast/desk/desk.js', import.meta.url), 'utf8');
  assert.match(desk, /kind: 'invite', text: inviteForHelper\(body, link\)/);
  assert.match(desk, /inviteFromHelper\(s, link\)/);
});
