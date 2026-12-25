'use strict';
// The tray's second picture, for trouble (scripts/make-trouble-icon.cjs): the four sizes are there, are
// the script's own output, and are in the installer.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { render, SIZES } = require('../scripts/make-trouble-icon.cjs');

const build = path.join(__dirname, '..', 'build');
const pkg = require('../package.json');

/** RGBA of a PNG made by the script (8 bit, filter 0 on every row). */
function decode(buf) {
  const size = buf.readUInt32BE(16);
  let at = 8; const idat = [];
  while (at < buf.length) { const len = buf.readUInt32BE(at); const type = buf.toString('latin1', at + 4, at + 8); if (type === 'IDAT') idat.push(buf.subarray(at + 8, at + 8 + len)); at += 12 + len; }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const px = (x, y) => { const o = y * (size * 4 + 1) + 1 + x * 4; return [raw[o], raw[o + 1], raw[o + 2], raw[o + 3]]; };
  return { size, px };
}

describe('the tray picture for trouble', () => {
  it('is committed at 16, 20, 24 and 32 px, exactly as the script makes it', () => {
    assert.deepEqual(SIZES, [16, 20, 24, 32]);
    for (const s of SIZES) {
      const file = fs.readFileSync(path.join(build, `icon-trouble-${s}.png`));
      assert.ok(file.equals(render(s)), `icon-trouble-${s}.png is not what the script makes: run node scripts/make-trouble-icon.cjs`);
      assert.equal(decode(file).size, s);
    }
  });

  it('is in the installer', () => {
    assert.ok(pkg.build.files.includes('build/icon-trouble-*.png'));
    assert.ok(pkg.build.files.includes('build/icon.png'));
  });

  it('differs from the good picture in shape: a triangle sign, not a round one, with a mark in it', () => {
    const { px } = decode(fs.readFileSync(path.join(build, 'icon-trouble-32.png')));
    const at = (fx, fy) => px(Math.floor(fx * 32), Math.floor(fy * 32));
    const [r, g, b] = at(0.64, 0.84);               // inside the triangle, beside the mark: yellow
    assert.ok(r > 200 && g > 140 && b < 90, `${[r, g, b]}`);
    const mark = at(0.74, 0.69);                    // the bar of the "!": ink
    assert.ok(mark[0] < 90 && mark[1] < 90 && mark[2] < 90, `${mark}`);
    // Where the good picture's round badge reaches and a triangle does not (high on the right side),
    // the picture is the orange of its own background.
    const [r2, g2, b2] = at(0.93, 0.57);
    assert.ok(r2 > 200 && g2 < 120 && b2 < 80, `${[r2, g2, b2]}`);
  });
});
