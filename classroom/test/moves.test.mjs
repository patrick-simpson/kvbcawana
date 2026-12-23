// How the classroom draws the joyful moves (classroom/public/src/moves.js; owner
// 2026-12-23, docs/rules/joy.md): the sums. The moves on the page: page.test.mjs.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../public/src/moves.js';
import { chipGeometry } from '../public/src/logic.js';

describe('the number turning over', () => {
  // A face where 1 is narrow and "17" stands a little closer than its two figures alone.
  const em = (s) => [...s].reduce((w, c) => w + (c === '1' ? 0.4 : 0.6), 0) - (s.includes('17') ? 0.05 : 0);
  it('each figure stands where the chip draws it, as wide as itself', () => {
    const { value } = chipGeometry(3, em('17'));
    const [one, seven] = M.digitPlaces('17', em, value);
    const left = value.x - (em('17') * value.size) / 2;
    assert.ok(Math.abs(one.x - left) < 1e-9);
    assert.ok(Math.abs(one.w - 0.4 * value.size) < 1e-9);
    assert.ok(Math.abs(seven.x + seven.w - (value.x + (em('17') * value.size) / 2)) < 1e-9, 'the last one ends where the number ends');
    assert.equal(seven.ch, '7');
  });
});

describe('a name built letter by letter', () => {
  it('takes a name apart by its letters: accents stay on, spaces are not letters', () => {
    assert.deepEqual(M.lettersOf('Zoë!'), ['Z', 'o', 'ë', '!']);
    assert.deepEqual(M.lettersOf('Zoe\u0308!'), ['Z', 'o', 'e\u0308', '!'], 'an accent written on its own');
    assert.deepEqual(M.lettersOf('Jo & Al!'), ['J', 'o', '&', 'A', 'l', '!']);
  });
  it('the owner\'s timing: letters from 480, 115 apart, the "!" last and still after 880', () => {
    const five = M.spellTimes(5);
    assert.deepEqual([five.first, five.gap, five.bang, five.still], [480, 115, 1125, 2005]);
    assert.ok(five.ms > five.still, 'the piece outlasts its last wobble');
  });
  it('a long name shares out the time: its letters never take more than 900', () => {
    for (let n = 1; n <= 40; n += 1) assert.ok(M.spellTimes(n).gap * n <= 900.001, String(n));
    assert.equal(M.spellTimes(7).gap, 115);
    assert.ok(M.spellTimes(11).gap < 115);
  });
  it('a second child: the "!" is gone before the plate opens wide, and "& Ruth" comes up as it does', () => {
    const t = M.joinTimes(5); // & R u t h
    assert.deepEqual([t.open, t.opened, t.first], [190, 910, 640]);
    assert.ok(t.still > 2100 && t.still < 2200, `${t.still}`);
  });
});
