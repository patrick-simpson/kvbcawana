// A warning that sends a volunteer to a button must use the button's own name.
// The print server's words and the settings page are changed by different hands:
// 13.0.0 renamed "Clear print queue" on the page while a warning still asked for it.
// Reads the sources only; nothing here starts or prints anything.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', '..', '..');
const server = path.join(root, 'printer', 'print-server', 'server');
const settings = path.join(root, 'lobby', 'src', 'components', 'settings');

const noComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1');
// The two files behind Printing, At the laptop. ci.yml runs these tests when either changes.
const page = fs.readdirSync(settings).filter((f) => /^(laptop.*|AtTheLaptop)\.jsx$/.test(f) && !/\.test\./.test(f))
  .map((f) => noComments(fs.readFileSync(path.join(settings, f), 'utf8'))).join('\n');
const files = fs.readdirSync(server).filter((f) => f.endsWith('.js'))
  .map((f) => ({ f, text: noComments(fs.readFileSync(path.join(server, f), 'utf8')) }));

/** Buttons and places a warning names: `press "X" on the settings page (A, B, C)`. */
function named(text) {
  const out = { buttons: [], places: [] };
  for (const m of text.matchAll(/(?:press|choose|pick) "([^"$]+)" on the settings page/gi)) out.buttons.push(m[1]);
  for (const m of text.matchAll(/on the settings page \(([^)$]+)\)/g)) out.places.push(...m[1].split(/,\s*/));
  return out;
}

describe('a warning names buttons and places the settings page really has', () => {
  const all = files.map(({ f, text }) => ({ f, ...named(text) }));
  it('finds the warnings it is here to read', () => {
    assert.ok(all.some((x) => x.buttons.length), 'no warning names a button any more: is this test still reading them?');
    assert.ok(all.some((x) => x.places.length));
  });
  for (const { f, buttons, places } of all) {
    for (const b of new Set(buttons)) {
      it(`${f}: the button "${b}"`, () => assert.ok(page.includes(`>${b}</button>`), `the settings page has no button called "${b}"`));
    }
    // "Printing" is the tab itself; the parts inside it are looked up.
    for (const p of new Set(places.filter((x) => x !== 'Printing'))) {
      it(`${f}: the place "${p}"`, () => assert.ok(page.includes(`title="${p}"`) || page.includes(`<summary>${p}</summary>`), `the settings page has no part called "${p}"`));
    }
  }
  it('says "the label printer" in what a person reads', () => {
    for (const { f, text } of files) assert.ok(!/name tag printer/i.test(text), `${f} still says "name tag printer"`);
  });
});
