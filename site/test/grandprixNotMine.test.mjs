// "Not my family" on the Grand Prix sign-up's suggestions (owner 2026-12-12): the words, the one
// question before chip-added racers go, and the page wiring (a quiet link under each set of
// family chips, no inline handler). The browser flow is lobby/e2e/grandprix.spec.js ("Not my family").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NOT_MINE, emailNeeded, notMineQuestion } from '../grandprix/logic.js';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(SITE, p), 'utf8');

test('the question names how many racers go, and none is asked with none added', () => {
  assert.equal(notMineQuestion(0), '');
  assert.equal(notMineQuestion(1), 'Remove the racer added from these suggestions?');
  assert.equal(notMineQuestion(2), 'Remove the 2 racers added from these suggestions?');
  assert.equal(NOT_MINE, 'Not my family');
});

test('with the family dropped, the typed email is needed again', () => {
  assert.equal(emailNeeded({ emails: ['mad···@gmail.com'] }, []), false);
  assert.equal(emailNeeded(null, []), true);
});

test('the link sits under the brothers-and-sisters chips and both sets of parent choices', () => {
  const html = read('grandprix/index.html');
  const links = [...html.matchAll(/<button type="button" class="not-mine" data-not-mine>Not my family<\/button>/g)];
  assert.equal(links.length, 3);
  for (const box of ['sibs', 'parents', 'contacts']) {
    const at = html.indexOf(`id="${box}"`);
    const end = html.indexOf('</div>\n', html.indexOf(`id="${box}-row"`) + 1);
    const inside = html.slice(at, html.indexOf('</div>', end + 7) + 6);
    assert.match(inside, /data-not-mine/, box);
  }
  // The fourth, with a match whose chips are all gone: "Not my family" stays within reach.
  assert.match(html, /<button type="button" class="not-mine" id="not-mine-alone" data-not-mine hidden>Not my family<\/button>/);
  assert.doesNotMatch(html, /onclick=/i);
  const app = read('grandprix/app.js');
  assert.match(app, /querySelectorAll\('\[data-not-mine\]'\)\)\s*b\.addEventListener\('click', notMyFamily\)/);
  // The household token goes with the match: nothing else holds it.
  assert.match(app, /function notMyFamily\(\) \{[\s\S]*?dropMatch\(\);/);
});
