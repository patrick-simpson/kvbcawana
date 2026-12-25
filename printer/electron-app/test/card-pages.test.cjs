'use strict';
// The small pages of the cards lane (static/display/shutdown.html, chooser.html, identify.html,
// static/identify.html, display/configure.html). They run in a window, so what is checked here is what
// the files say; the sizes themselves were measured in a real Electron window (see the commit messages).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'static');
const read = (rel) => fs.readFileSync(path.join(dir, rel), 'utf8').replace(/\r\n/g, '\n');

describe('the number cards (cards-9: read from across a room)', () => {
  for (const rel of ['display/chooser.html', 'display/identify.html', 'identify.html']) {
    it(`${rel}: the digit fills the drawn TV's screen, not three quarters of it`, () => {
      const html = read(rel);
      const sizes = [...html.matchAll(/<text id="(?:tvn2?|a|b)"[^>]*font-size="(\d+)"/g)].map((m) => Number(m[1]));
      assert.equal(sizes.length, 2, 'the digit and its shadow');
      // The screen is 76 units high and a digit is 0.70 em: 76 units of type would be 53 units of digit.
      for (const s of sizes) assert.ok(s >= 98 && s <= 104, `${rel}: ${s}`);
    });
  }
  it('the setup card crops the TV close and drops its foot so the digit is as tall as before', () => {
    const html = read('identify.html');
    assert.match(html, /viewBox="4 4 156 93"/);
    assert.doesNotMatch(html, /M52 105h56/);
  });
});

describe('the turning-off card (cards-6, cards-12)', () => {
  const html = read('display/shutdown.html');
  it('puts a non-breaking space before am or pm, so "pm." never falls on a line of its own', () => {
    assert.match(html, /replace\(\/ \(am\|pm\)\$\/i, '\\u00a0\$1'\)/);
    assert.match(html, /white-space: nowrap/);
  });
  it('wears the design\'s own laptop on a splat, from the same file as the small card', () => {
    assert.match(html, /<script src="\.\.\/card-art\.js"><\/script>/);
    assert.match(html, /cardArt\.svg\('laptop'\)/);
    assert.match(html, /script-src 'unsafe-inline' file:/);
    assert.doesNotMatch(html, /<rect x="8" y="9" width="28"/, 'the old generic laptop outline is gone');
    assert.ok(fs.existsSync(path.join(dir, 'card-art.js')));
  });
});

describe('the flat card (cards2-2)', () => {
  const css = read('card.css');
  it('saves its height by leaving the picture out, and never hides the small line', () => {
    assert.match(css, /\.flat \.pane \{ display: none; \}/);
    assert.match(css, /\.flat \{ grid-template-columns: 1fr; \}/);
    assert.doesNotMatch(css, /\.flat p/);
  });
});

describe('Screen settings (cards-8)', () => {
  it('lets the two time boxes shrink, so From, box, to, box fit the 360 px column', () => {
    const html = read('display/configure.html');
    const rule = html.match(/\.time input \{([^}]*)\}/)[1];
    assert.match(rule, /min-width: 0/);
    assert.match(rule, /flex: 1 1 0/);
  });
  it('keeps "PM" in the time boxes: a 15 px type and the clock button close to the time', () => {
    const html = read('display/configure.html');
    const rule = html.match(/\.time input \{([^}]*)\}/)[1];
    assert.match(rule, /font: 500 15px/);
    const pick = html.match(/\.time input::-webkit-calendar-picker-indicator \{([^}]*)\}/);
    assert.ok(pick, 'the clock button is moved in');
    assert.match(pick[1], /margin-inline-start: 2px/);
    assert.match(pick[1], /padding: 0/);
  });
});

describe('the pictures of the cards (cards-6)', () => {
  const src = read('card-art.js');
  it('draws the plain grey-blue printer only: no lamp that says on, no dark one that says off', () => {
    assert.match(src, /PLAIN = \{/);
    assert.doesNotMatch(src, /#2F8A4E|#12162A|#434F70/);
  });
  it('while it is being put right: the window\'s own calm color, and no cross', () => {
    const window = {};
    require('vm').runInNewContext(src, { window });
    const cross = 'M11 11l16 16M27 11L11 27';
    const [bad, work] = ['bad', 'work'].map((tone) => window.cardArt.svg('printer', tone, 'printer'));
    assert.ok(bad.includes('#F04A4B') && bad.includes(cross));
    assert.ok(work.includes('#1DB6D9') && !work.includes('#F04A4B') && !work.includes(cross) && !work.includes('<text'));
    assert.match(read('window/window.css'), /\.paint\[data-tone=work\] \{ color: #1DB6D9; \}/, 'the color the window wears then');
  });
  it('gives every trouble a sign besides the splat color', () => {
    assert.match(src, /sign\('\?'\)/);
    assert.match(src, /sign\('x'\)/);
  });
});
