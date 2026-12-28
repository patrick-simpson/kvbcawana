'use strict';
// Where the things stand in the window's picture (static/window/stage.js), worked out for every size of the
// window: no sign in the logo's corner, and nothing in front of the printer. The page's real scripts run in
// window-world.cjs, where nothing has a size, so the signs get the sizes they have in the real window.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { openWindow } = require('./window-world.cjs');
const { told } = require('./window-states.cjs');

const SIGN = { 'Label printer': 129, 'Lobby screen': 128, 'Projector screen': 148, 'Downstairs screen': 162 };
const HIGH = 58;                                 // a sign: the name, and the word under it
const LOGO = { right: 284, bottom: 70 };         // where the logo's last letter ends (index.html, window.css .tab img)
const LOW = 262;                                 // a table higher than this has no signs on it (stage.js, compact)

const screen = (name, id) => { const state = told(name); state.scene.tv = { ...state.scene.tv, name: id }; return state; };

/** The picture of one state in a window of `width`, with the table's edge at `table`: where each thing and sign is. */
async function stand() {
  const w = await openWindow();
  const Stage = w.get('Stage');
  const signs = w.doc.querySelector('.stage').children.filter((n) => n.className === 'chip');
  for (const node of signs) Object.defineProperties(node, { offsetWidth: { get: () => SIGN[node.firstElementChild ? node.firstElementChild.textContent : ''] || 0 }, offsetHeight: { get: () => HIGH } });
  const at = (node) => { const [, x, y, , scale = 1] = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)( scale\(([\d.]+)\))?/.exec(node.style.transform); return [x, y, scale].map(Number); };
  return ({ scene }, width, table) => {
    Stage.draw(scene, { layout: 'home', table, width, height: Math.round(table / 0.585), side: 300, name: 'Check-in desk' });
    const things = {};
    for (const [id, { thing }] of Object.entries(Stage.things)) {
      if (thing.dataset.on !== 'yes') continue;
      const [x, y, scale] = at(thing);
      const [w0, h0] = [thing.style.width, thing.style.height].map(parseFloat);
      things[id] = { left: x + (w0 - w0 * scale) / 2, right: x + (w0 + w0 * scale) / 2, top: y + h0 - h0 * scale };
    }
    const shown = signs.filter((n) => n.dataset.on === 'yes').map((n) => { const [x, y] = at(n); return { name: n.firstElementChild.textContent, left: x, right: x + SIGN[n.firstElementChild.textContent], top: y }; });
    return { things, signs: shown };
  };
}
const every = (from, to, by) => Array.from({ length: Math.floor((to - from) / by) + 1 }, (_, i) => from + i * by);
const SIZES = every(720, 1600, 40).flatMap((width) => every(118, 500, 8).map((table) => [width, table]));

describe('where the things stand', () => {
  it('no sign comes near the logo or goes up behind the buttons, in a window of any size', async () => {
    const draw = await stand();
    const states = [told('both:ready'), told('both:printingcount'), told('both:checking'), told('print:ready'), told('print:off'), screen('tv:up', 'Projector screen'), screen('tv:tvgone', 'Downstairs screen'), told('both:off'), told('both:tvgone'), told('both:off+tvgone')];
    let seen = 0;
    for (const state of states) for (const [width, table] of SIZES) {
      const { signs } = draw(state, width, table);
      assert.equal(signs.length > 0, table >= LOW);
      for (const { name, left, top } of signs) {
        const where = `${state.answer.id}: "${name}" at ${left}, ${top} in ${width} wide, table ${table}`;
        assert.ok(left >= LOGO.right + 12 || top >= LOGO.bottom + 12, where);
        assert.ok(top >= 48, where);
        seen += 1;
      }
    }
    assert.ok(seen > 1000);
  });

  it('nothing stands in front of the printer, nor the printer in front of the TV', async () => {
    const draw = await stand();
    for (const name of ['both:ready', 'both:off', 'both:tvgone', 'both:page', 'both:off+tvgone']) for (const [width, table] of SIZES) {
      const { things: { printer, tv } } = draw(told(name), width, table);
      const [one, other] = printer.left < tv.left ? [printer, tv] : [tv, printer];
      assert.ok(other.left - one.right >= 5, `${name}, ${width} wide, table ${table}: ${one.right} and ${other.left}`);
      assert.ok(one.left >= 0 && other.right <= width, `${name}, ${width} wide, table ${table}: out of the window`);
    }
  });

  it('a tag that goes out moves nothing', async () => {
    const draw = await stand();
    for (const [width, table] of SIZES) assert.deepEqual(draw(told('both:printingcount'), width, table), draw(told('both:ready'), width, table));
  });
});
