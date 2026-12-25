'use strict';
// What the installer holds for the one window (13.0.0), and the chrome checks that used to sit in
// printer/scripts/test-dashboard-chrome.cjs for the old status window. Files are only read.
// Installed, the app is resources/app.asar (main.js, src/, static/, build/icon*.png) beside
// resources/print-server (extraResources). In development it is printer/electron-app beside
// printer/print-server: the same shape, so "../print-server/..", written from a page in
// static/window/, is the same file in both.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const APP = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8'));
const read = (...p) => fs.readFileSync(path.join(APP, ...p), 'utf8');

/** A file glob of electron-builder (`**` any depth, `*` inside a folder) as a regular expression. */
function glob(g) {
  const body = g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\//g, '\u0001').replace(/\*\*/g, '\u0002').replace(/\*/g, '[^/]*')
    .replace(/\u0001/g, '(?:.*/)?').replace(/\u0002/g, '.*');
  return new RegExp(`^${body}$`);
}
const files = pkg.build.files;
const ins = files.filter((g) => !g.startsWith('!')).map(glob);
const outs = files.filter((g) => g.startsWith('!')).map((g) => glob(g.slice(1)));
/** Is this file of the app folder (slashes, from the app's root) packed into app.asar? */
const packed = (rel) => ins.some((r) => r.test(rel)) && !outs.some((r) => r.test(rel));
const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
};
const rel = (p) => path.relative(APP, p).split(path.sep).join('/');
/** Is this file of the print server (path from its folder) copied into resources/print-server? */
function shippedWithPrintServer(inside) {
  const res = pkg.build.extraResources.find((r) => r.to === 'print-server' && r.from === '../print-server');
  return !!res && res.filter.some((g) => glob(g).test(inside));
}

describe('what the installer holds for the window', () => {
  it('every relative require of main.js and src/ is a file that is packed', () => {
    const asked = [];
    for (const f of ['main.js', ...walk(path.join(APP, 'src')).map(rel).filter((n) => n.endsWith('.js'))]) {
      const text = read(f);
      // A line comment may show a require as an example: only the code counts.
      const code = text.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
      for (const m of code.matchAll(/require\(\s*'(\.{1,2}\/[^']+)'\s*\)/g)) {
        let p = path.resolve(path.dirname(path.join(APP, f)), m[1]);
        if (!fs.existsSync(p) && fs.existsSync(`${p}.js`)) p += '.js';
        asked.push(`${f} -> ${m[1]}`);
        assert.ok(fs.existsSync(p), `${f} needs ${m[1]}, which is not there`);
        assert.ok(!rel(p).startsWith('..'), `${f} needs ${m[1]}, outside the app`);
        assert.ok(packed(rel(p)), `${f} needs ${m[1]}, which build.files leaves out`);
      }
    }
    assert.ok(asked.length > 40, `${asked.length} requires read`);
  });

  it('every file the pages load is packed, or is the print server\'s public folder (resources/print-server)', () => {
    let seen = 0;
    for (const f of walk(path.join(APP, 'static')).map(rel).filter((n) => /\.(html|css)$/.test(n))) {
      const text = read(f);
      const refs = [...text.matchAll(/(?:src|href)="([^"#]+)"|@import\s+(?:url\()?['"]([^'")]+)|url\(\s*['"]?([^'")\s]+)/g)]
        .map((m) => m[1] || m[2] || m[3]).filter((u) => u && !/^(https?:|data:|blob:|mailto:|javascript:)/.test(u));
      for (const u of refs) {
        seen += 1;
        const from = path.resolve(path.dirname(path.join(APP, f)), u.split('?')[0]);
        const r = rel(from);
        if (r.startsWith('../print-server/')) {
          assert.ok(shippedWithPrintServer(r.slice('../print-server/'.length)), `${f}: ${u} is not copied to resources/print-server`);
          assert.ok(fs.existsSync(from), `${f}: ${u} is not in the print server's folder (node ../../scripts/family-assets.mjs printer makes the brand kit)`);
        } else {
          assert.ok(!r.startsWith('..'), `${f}: ${u} leaves the app for somewhere that is not shipped`);
          assert.ok(fs.existsSync(from), `${f}: ${u} is not there`);
          assert.ok(packed(r), `${f}: ${u} is left out of build.files`);
        }
      }
    }
    assert.ok(seen >= 8, `${seen} references read`);
  });

  it('the window\'s own page reaches the brand kit three folders up, which is resources/ when installed', () => {
    const html = read('static', 'window', 'index.html');
    assert.match(html, /href="\.\.\/\.\.\/\.\.\/print-server\/public\/brand\/fonts\.css"/);
    assert.match(html, /src="\.\.\/\.\.\/\.\.\/print-server\/public\/brand\/logos\/kvbc-awana-two-line-white\.svg"/);
    // static/window -> static -> app.asar -> resources
    assert.equal(rel(path.resolve(APP, 'static', 'window', '..', '..', '..')), '..');
    assert.ok(shippedWithPrintServer('public/brand/fonts.css') && shippedWithPrintServer('public/brand/logos/kvbc-awana-two-line-white.svg'));
    // and the fonts that stylesheet names are in the kit
    const css = fs.readFileSync(path.join(APP, '..', 'print-server', 'public', 'brand', 'fonts.css'), 'utf8');
    for (const m of css.matchAll(/url\(\s*['"]?([^'")\s]+)/g)) {
      assert.ok(fs.existsSync(path.join(APP, '..', 'print-server', 'public', 'brand', m[1])), m[1]);
    }
  });

  it('the files main.js names by themselves are packed: the window\'s page and preload, the help cards, the icons, the display\'s pages', () => {
    const main = read('main.js');
    for (const f of ['static/window/index.html', 'static/window/preload.cjs', 'static/help.json', 'build/icon.png', 'build/icon-trouble-16.png',
      'build/icon-trouble-20.png', 'build/icon-trouble-24.png', 'build/icon-trouble-32.png']) {
      assert.ok(fs.existsSync(path.join(APP, f)), `${f} is not there`);
      assert.ok(packed(f), `${f} is left out of build.files`);
    }
    assert.match(main, /path\.join\(__dirname, 'static', 'window', 'preload\.cjs'\)/);
    // every static file a module names by a plain name is in static/ (display.js: staticFile, setup-wizard: identify.html)
    const display = read('src', 'display', 'display.js');
    for (const m of display.matchAll(/staticFile\('([^']+)'\)/g)) {
      assert.ok(fs.existsSync(path.join(APP, 'static', 'display', m[1])), m[1]);
    }
    assert.ok(packed('static/display/offline.html') && packed('static/identify.html'));
  });

  it('what is not packed on purpose: no build output, no old window, no tests', () => {
    assert.ok(!packed('dist/index.html') && !packed('preload.js') && !packed('renderer/index.html'));
    assert.ok(!packed('src/answer.test.js'));
    for (const gone of ['renderer', 'preload.js']) assert.ok(!fs.existsSync(path.join(APP, gone)), gone);
    assert.ok(!fs.existsSync(path.join(APP, 'static', 'setup.html')) && !fs.existsSync(path.join(APP, 'static', 'setup-preload.cjs')));
  });
});

describe('the window\'s chrome', () => {
  const css = read('static', 'window', 'window.css');
  const lum = (hex) => {
    const h = hex.replace('#', '');
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

  it('a focus ring is drawn on every kind of control, at least 2 px, and 3:1 on what it sits on', () => {
    assert.match(css, /\.btn:focus-visible, \.link:focus-visible, \.card:focus-visible, input:focus-visible \{ outline: 3px solid var\(--ink\)/);
    const color = (name) => css.match(new RegExp(`--${name}: (#[0-9A-Fa-f]{6})`))[1];
    assert.ok(ratio(color('ink'), color('paper')) >= 3, 'the ring on the paper');
    // On the sky, the buttons at the top draw a white ring: every sky must be dark enough for it.
    assert.match(css, /\.top \.btn:focus-visible \{ outline-color: #fff; \}/);
    const skies = [...css.matchAll(/--sky: (#[0-9A-Fa-f]{6})/g)].map((m) => m[1]);
    assert.ok(skies.length >= 7, `${skies.length} skies`);
    for (const sky of skies) assert.ok(ratio('#FFFFFF', sky) >= 3, `white on ${sky}`);
  });

  const tokens = fs.readFileSync(path.join(APP, '..', 'print-server', 'public', 'brand', 'tokens.css'), 'utf8');

  // The window writes the kit's colors down by its own short names.
  it('its colors are the brand kit\'s', () => {
    const one = (text, name) => {
      const found = [...text.matchAll(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})\\s*;`, 'g'))].map((m) => m[1].toUpperCase());
      assert.equal(found.length, 1, `--${name}: ${found.join()}`);
      return found[0];
    };
    for (const [ours, kits] of Object.entries({
      ink: 'brand-ink', deep: 'brand-blue-deep', orange: 'brand-orange', 'orange-deep': 'brand-orange-deep', sun: 'brand-sun',
      red: 'brand-sparks-plate', green: 'brand-tnt-plate', words: 'brand-cubbies-deep',
    })) assert.equal(one(css, ours), one(tokens, kits), `--${ours} is --${kits}`);
  });

  it('the shout face is the kit\'s, and the one the kit dropped is named nowhere', () => {
    const kit = tokens.match(/--brand-font-display:\s*'([^']+)'/)[1];
    assert.match(css, new RegExp(`--shout: '${kit}'`));
    for (const f of walk(path.join(APP, 'static', 'window')).filter((p) => /\.(css|js|html)$/.test(p))) {
      assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /galindo/i, rel(f));
    }
  });
});
