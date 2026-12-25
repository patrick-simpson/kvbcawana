'use strict';
// 12.11.1 shipped a second copy of Electron inside app.asar (251 MB installer
// instead of about 125 MB). The cause was "dist/**" in build.files: dist also
// holds electron-builder's own output. These pins keep it from coming back.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
const release = fs.readFileSync(path.join(__dirname, '..', '..', '..', '.github', 'workflows', 'release-app.yml'), 'utf8');

describe('the installer stays small', () => {
  it('build.files never lists the whole dist folder', () => {
    const files = pkg.build.files;
    assert.ok(!files.includes('dist/**'));
    assert.ok(!files.some((f) => /^dist\/?(\*\*)?(\/\*\*)?$/.test(f)));
  });

  it('no build output is packed at all: no dist line, and no build step before electron-builder (13.0.0)', () => {
    assert.ok(!pkg.build.files.some((f) => /dist/.test(f)));
    assert.ok(!pkg.build.files.includes('preload.js'), 'the one window\'s preload is static/window/preload.cjs');
    for (const name of ['build', 'dist']) assert.match(pkg.scripts[name], /^electron-builder --win --x64/);
    assert.ok(!Object.keys(pkg.scripts).some((n) => /renderer/.test(n)));
    for (const dep of ['react', 'react-dom', 'vite', '@vitejs/plugin-react']) {
      assert.ok(!(pkg.dependencies || {})[dep] && !(pkg.devDependencies || {})[dep], dep);
    }
  });

  it('the app loads its page from static/window, which is packed', () => {
    const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.match(main, /path\.join\(__dirname, 'static', 'window', 'index\.html'\)/);
    assert.ok(pkg.build.files.includes('static/**') && pkg.build.files.includes('src/**'));
  });

  it('only English Chromium strings are packed', () => {
    assert.deepEqual(pkg.build.electronLanguages, ['en-US']);
  });

  it('the release fails a build whose installer or app.asar is too big', () => {
    const step = release.indexOf('name: Check the installer size');
    assert.ok(step > release.indexOf('name: Build installer'));
    assert.ok(step < release.indexOf('name: Upload installer artifact'));
    const body = release.slice(step, release.indexOf('name: Upload installer artifact'));
    assert.match(body, /-gt 167772160/);
    assert.match(body, /-gt 20971520/);
  });
});
