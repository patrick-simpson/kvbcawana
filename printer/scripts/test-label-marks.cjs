#!/usr/bin/env node
// Icon-zone precedence on the label in the old look (generateClassicLabel; owner decision 2026-10-12):
//   known club (Puggles, Cubbies, Sparks, T&T, Trek, Journey) -> the brand
//     kit's official one-colour mark, even when TwoTimTwo's club image is
//     supplied (its small colour pictures print distorted and dark in 1 bit);
//   unknown club -> the supplied image;
//   kit mark missing -> the supplied image, else the letter monogram;
//   orientation (owner 2026-10-12): the mark prints SIDEWAYS (brand.MARK_ROTATE)
//     for Puggles, Cubbies, Sparks, Trek, Journey, upright for T&T; image and
//     monogram fallbacks always upright.
// Rendering is byte-deterministic, so "which art was drawn" is a byte compare
// against the same label rendered with only that art available.
require('./print-safety.cjs');   // FIRST: no test ever prints on a real printer (owner 2026-12-11)
const fs = require('fs');
const os = require('os');
const path = require('path');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'awana-marks-'));
fs.writeFileSync(path.join(dataDir, 'clubbers.csv'),
  'FirstName,LastName,Birthdate,Allergies,HandbookGroup,MedRelease\nTestkid,Sample,2018-03-15,,Cubbies A,y\n');
process.env.AWANA_DATA_DIR = dataDir;

const server = require(path.join(__dirname, '..', 'print-server', 'server.js'));
const brand = require(path.join(__dirname, '..', 'print-server', 'brand.js'));
const { createCanvas, loadImage } = require(path.join(__dirname, '..', 'print-server', 'node_modules', '@napi-rs', 'canvas'));

let passed = 0;
const failures = [];
const check = (name, cond) => { if (cond) passed++; else { failures.push(name); console.error('  x ' + name); } };

// A big solid picture: unmistakable if drawn, large enough to pass the "too
// small for the icon zone" rule.
const picture = (() => {
  const c = createCanvas(400, 400);
  const x = c.getContext('2d');
  x.fillStyle = '#c0102a'; x.fillRect(40, 40, 320, 320);
  x.fillStyle = '#ffffff'; x.fillRect(160, 160, 80, 80);
  return c.toBuffer('image/png');
})();

const KIT_DIR = brand.DEFAULT_BRAND_DIR;
const noMarksKit = fs.mkdtempSync(path.join(os.tmpdir(), 'awana-marks-kit-'));
fs.cpSync(path.join(KIT_DIR, 'fonts'), path.join(noMarksKit, 'fonts'), { recursive: true });

const render = async (clubName, clubImageBuffer, more = {}) =>
  (await server.generateClassicLabel({ firstName: 'Testkid', lastName: 'Sample', clubName, clubImageBuffer, ...more })).buffer;
// Ink bounding box inside the icon panel (left 340 px, clear of the wave line).
const inkBox = async (buf) => {
  const img = await loadImage(buf);
  const c = createCanvas(340, img.height), x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  const d = x.getImageData(0, 0, 340, img.height).data;
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let py = 0; py < img.height; py++) for (let px = 0; px < 340; px++) {
    const i = (py * 340 + px) * 4;
    if (d[i] < 80 && d[i + 1] < 80 && d[i + 2] < 80) { if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py; }
  }
  return { w: x1 - x0 + 1, h: y1 - y0 + 1 };
};
const wideSolid = (() => {
  const c = createCanvas(400, 200);
  const x = c.getContext('2d');
  x.fillStyle = '#000000'; x.fillRect(0, 0, 400, 200);
  return c.toBuffer('image/png');
})();
const same = (a, b) => Buffer.compare(a, b) === 0;

(async () => {
  for (const club of ['Puggles', 'Cubbies', 'Sparks', 'T&T', 'Trek', 'Journey']) {
    const withPic = await render(club, picture);
    const without = await render(club);
    check(`${club}: a supplied TwoTimTwo image is ignored, the kit mark is drawn`, same(withPic, without));
    brand.loadBrandKit(noMarksKit);
    const pictureOnly = await render(club, picture);
    const monogram = await render(club);
    brand.loadBrandKit(KIT_DIR);
    check(`${club}: kit mark missing -> the supplied image is drawn`, !same(pictureOnly, withPic) && !same(pictureOnly, monogram));
    check(`${club}: kit mark missing, no image -> the monogram, not the mark`, !same(monogram, without));
  }

  for (const club of ['Puggles', 'Cubbies', 'Sparks', 'Trek', 'Journey']) {
    const b = await inkBox(await render(club));
    check(`${club}: mark is sideways, taller than wide (${b.w}x${b.h})`, b.h > b.w);
    check(`${club}: sideways mark fills the panel height (${b.h}px)`, b.h >= 200);
  }
  const tnt = await inkBox(await render('T&T'));
  check(`T&T: mark stays upright, wider than tall (${tnt.w}x${tnt.h})`, tnt.w >= tnt.h);
  check('MARK_ROTATE is a per-club table: T&T off, the other five on',
    !brand.MARK_ROTATE['t&t'] && ['puggle', 'cubbie', 'spark', 'trek', 'journey'].every((k) => brand.MARK_ROTATE[k] === true));
  brand.loadBrandKit(noMarksKit);
  const fbWide = await inkBox(await render('Puggles', wideSolid));
  const fbUnknown = await inkBox(await render('Rookies', wideSolid));
  brand.loadBrandKit(KIT_DIR);
  check(`fallback supplied image stays upright for a rotating club (${fbWide.w}x${fbWide.h})`, fbWide.w > fbWide.h);
  check(`unknown club image stays upright (${fbUnknown.w}x${fbUnknown.h})`, fbUnknown.w > fbUnknown.h);

  const unknownPic = await render('Rookies', picture);
  const unknownNone = await render('Rookies');
  check('unknown club + image: the image is drawn', !same(unknownPic, unknownNone));
  check('unknown club + image is not a known club\'s kit-mark label', !same(unknownPic, await render('Puggles', picture)));

  const inv = { isVisitor: true, extras: { inverted: true } };
  check('inverted label: a known club still takes the kit mark over the image',
    same(await render('Sparks', picture, inv), await render('Sparks', undefined, inv)));

  // ── The size sniff covers every format a club image may arrive in; truncate is not quadratic ──
  {
    const { imageDimensions } = require(path.join(__dirname, '..', 'print-server', 'server', 'label-render.js'));
    const sizes = { width: 1234, height: 567 };
    const png = Buffer.alloc(33); png.writeUInt32BE(0x89504e47, 0); png.writeUInt32BE(1234, 16); png.writeUInt32BE(567, 20);
    const gif = Buffer.alloc(13); gif.write('GIF89a', 0, 'latin1'); gif.writeUInt16LE(1234, 6); gif.writeUInt16LE(567, 8);
    const bmp = Buffer.alloc(40); bmp.write('BM', 0, 'latin1'); bmp.writeUInt32LE(40, 14); bmp.writeInt32LE(1234, 18); bmp.writeInt32LE(-567, 22);
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0x37, 0x04, 0xd2, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const webpL = Buffer.alloc(30); webpL.write('RIFF', 0, 'latin1'); webpL.write('WEBP', 8, 'latin1'); webpL.write('VP8L', 12, 'latin1'); webpL[20] = 0x2f;
    webpL.writeUInt32LE((1233 & 0x3fff) | ((566 & 0x3fff) << 14), 21);
    const webpX = Buffer.alloc(30); webpX.write('RIFF', 0, 'latin1'); webpX.write('WEBP', 8, 'latin1'); webpX.write('VP8X', 12, 'latin1'); webpX.writeUIntLE(1233, 24, 3); webpX.writeUIntLE(566, 27, 3);
    const webp = Buffer.alloc(30); webp.write('RIFF', 0, 'latin1'); webp.write('WEBP', 8, 'latin1'); webp.write('VP8 ', 12, 'latin1'); webp.writeUInt16LE(1234, 26); webp.writeUInt16LE(567, 28);
    for (const [name, buf] of [['PNG', png], ['GIF', gif], ['BMP', bmp], ['JPEG', jpeg], ['WebP lossless', webpL], ['WebP extended', webpX], ['WebP lossy', webp]]) {
      const d = imageDimensions(buf);
      check('the size is read from a ' + name + ' header', d && d.width === sizes.width && d.height === sizes.height);
    }
    check('junk and short buffers have no size', imageDimensions(Buffer.from('hello')) === null && imageDimensions(null) === null);
    check('a real PNG picture is read', (() => { const d = imageDimensions(picture); return d && d.width === 400 && d.height === 400; })());

    const { labelType } = require(path.join(__dirname, '..', 'print-server', 'server', 'label-type.js'));
    const type = labelType('Cubbies');
    const c = createCanvas(600, 100), cx = c.getContext('2d');
    let calls = 0;
    const realMeasure = cx.measureText.bind(cx);
    cx.measureText = (t) => { calls += 1; return realMeasure(t); };
    const longText = 'Bartholomew-Alexander '.repeat(40);
    const out = type.truncate(cx, 'name', 40, longText, 300);
    const after = calls;
    check('truncate ends with an ellipsis and fits', out.endsWith('…') && out.length < longText.length && type.measure(cx, 'name', 40, out) <= 300);
    check('truncate measures about log2(n) times, not once per dropped letter', after < 40, String(after));
    const chars = Array.from(out.slice(0, -1));
    check('and it is the longest prefix that fits', type.measure(cx, 'name', 40, Array.from(longText).slice(0, chars.length + 1).join('') + '…') > 300);
    check('a short text comes back unchanged, an impossible width just the ellipsis', type.truncate(cx, 'name', 40, 'Liam', 500) === 'Liam' && type.truncate(cx, 'name', 40, longText, 1) === '…');
  }

  console.log(`${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
