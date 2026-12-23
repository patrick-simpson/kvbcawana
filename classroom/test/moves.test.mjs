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
