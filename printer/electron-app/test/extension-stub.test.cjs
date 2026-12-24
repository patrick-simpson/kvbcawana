'use strict';
// KVBC Awana 10.0.0 retires the Chrome extension: src/extension-sync.js turns
// the folder the check-in laptop's Chrome loads unpacked into a stub that does
// nothing, and main.js restarts Chrome once so the 9.x code stops running.
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { retireExtension, stubManifest, EXTENSION_NAME } = require('../src/extension-sync');

const OLD_MANIFEST = {
  manifest_version: 3,
  name: 'KVBC Kids Check-in Extension',
  version: '9.6.0',
  permissions: ['storage'],
  host_permissions: ['http://localhost:3456/*'],
  action: { default_popup: 'popup.html', default_icon: 'icon128.png' },
  background: { service_worker: 'background.js' },
  content_scripts: [{ matches: ['*://*.twotimtwo.com/*'], js: ['feeds.js', 'content.js', 'touch.js'], run_at: 'document_idle' }],
  icons: { 128: 'icon128.png' },
};

let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kvbc-ext-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

function write9x(target) {
  fs.mkdirSync(path.join(target, 'icons'), { recursive: true });
  fs.writeFileSync(path.join(target, 'manifest.json'), JSON.stringify(OLD_MANIFEST));
  for (const f of ['content.js', 'feeds.js', 'touch.js', 'background.js', 'popup.html', 'popup.js', 'options.html', 'options.js', 'icon128.png', 'README.md', 'content.js.tmp', 'icons/x.png']) {
    fs.writeFileSync(path.join(target, f), 'old code');
  }
}
const files = (target) => fs.readdirSync(target, { recursive: true }).map(String).sort();
const manifest = (target) => JSON.parse(fs.readFileSync(path.join(target, 'manifest.json'), 'utf8'));

describe('the Chrome extension stub', () => {
  it('replaces a 9.x extension with a manifest that runs nothing, and says to restart Chrome', () => {
    const target = path.join(dir, 'chrome-extension');
    write9x(target);
    const r = retireExtension({ targetDir: target, version: '10.0.0' });
    assert.equal(r.action, 'retired');
    assert.equal(r.version, '10.0.0');
    assert.deepEqual(files(target), ['manifest.json'], 'every other file and folder is gone');
    const m = manifest(target);
    assert.equal(m.manifest_version, 3);
    assert.equal(m.name, OLD_MANIFEST.name, 'the same name, so Chrome lists the same entry');
    assert.equal(m.version, '10.0.0');
    for (const key of ['content_scripts', 'host_permissions', 'background', 'permissions', 'action', 'options_ui', 'icons']) {
      assert.equal(key in m, false, key);
    }
    assert.match(m.description, /awana\.kvbchurch\.org\/checkin/);
  });

  it('runs on every launch, but restarts Chrome only once', () => {
    const target = path.join(dir, 'chrome-extension');
    write9x(target);
    assert.equal(retireExtension({ targetDir: target, version: '10.0.0' }).action, 'retired');
    assert.equal(retireExtension({ targetDir: target, version: '10.0.0' }).action, 'current');
    // A file that turns up again (an old copy, a stray .tmp) is deleted, without a restart.
    fs.writeFileSync(path.join(target, 'content.js'), 'old code');
    const again = retireExtension({ targetDir: target, version: '10.0.0' });
    assert.equal(again.action, 'cleaned');
    assert.equal(again.removed, 1);
    assert.deepEqual(files(target), ['manifest.json']);
    // A later 10.x writes its own version into the stub, still without a restart.
    const later = retireExtension({ targetDir: target, version: '10.0.1' });
    assert.equal(later.action, 'cleaned');
    assert.equal(manifest(target).version, '10.0.1');
  });

  it('never creates the folder, and a folder with no manifest gets the stub without a restart', () => {
    const missing = path.join(dir, 'never-there');
    assert.equal(retireExtension({ targetDir: missing, version: '10.0.0' }).action, 'absent');
    assert.equal(fs.existsSync(missing), false);

    const bare = path.join(dir, 'bare');
    fs.mkdirSync(bare);
    fs.writeFileSync(path.join(bare, 'content.js'), 'old code');
    const r = retireExtension({ targetDir: bare, version: '10.0.0' });
    assert.equal(r.action, 'cleaned');
    assert.deepEqual(files(bare), ['manifest.json']);
    assert.equal(manifest(bare).name, EXTENSION_NAME);
  });

  it('a damaged manifest is still replaced', () => {
    const target = path.join(dir, 'chrome-extension');
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, 'manifest.json'), '{ not json');
    fs.writeFileSync(path.join(target, 'content.js'), 'old code');
    const r = retireExtension({ targetDir: target, version: '10.0.0' });
    assert.equal(r.action, 'retired');
    assert.equal(manifest(target).name, EXTENSION_NAME);
    assert.deepEqual(files(target), ['manifest.json']);
  });

  it('a link inside the folder is removed, never followed', () => {
    const target = path.join(dir, 'chrome-extension');
    write9x(target);
    const outside = path.join(dir, 'outside');
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'keep.txt'), 'not ours');
    try { fs.symlinkSync(outside, path.join(target, 'link')); } catch { return; }   // no symlinks here (Windows without the right)
    retireExtension({ targetDir: target, version: '10.0.0' });
    assert.deepEqual(files(target), ['manifest.json']);
    assert.equal(fs.readFileSync(path.join(outside, 'keep.txt'), 'utf8'), 'not ours');
  });

  it('refuses without a folder or a version, and a file in the folder\'s place is a failure', () => {
    assert.equal(retireExtension({}).action, 'skipped');
    assert.equal(retireExtension({ targetDir: dir, version: 'dev' }).action, 'skipped');
    const file = path.join(dir, 'a-file');
    fs.writeFileSync(file, 'x');
    assert.equal(retireExtension({ targetDir: file, version: '10.0.0' }).action, 'failed');
  });

  it('the stub text is stable, so a re-run can tell it is current', () => {
    assert.equal(stubManifest({ name: 'X', version: '10.0.0' }), stubManifest({ name: 'X', version: '10.0.0' }));
  });
});

describe('main.js and the package', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));

  // 12.10.0 (owner 2026-12-12): main.js no longer writes the stub; it installs the check-in
  // extension (tests below, "the check-in extension").

  it('ships no extension and offers no extension folder', () => {
    assert.equal(JSON.stringify(pkg.build.extraResources).includes('chrome-extension'), false);
    assert.equal(main.includes('Open Chrome extension folder'), false);
    assert.equal(main.includes('setExtensionInfo'), false);
    assert.equal(main.includes("'get-extension-info'"), false);
  });
});

// ─── 12.10.0: the check-in extension comes back (owner 2026-12-12) ────────────
const { installExtension, EXTENSION_FILES } = require('../src/extension-sync');
const SOURCE = path.join(__dirname, '..', '..', 'extension');

describe('the check-in extension (12.10.0)', () => {
  it('writes the check-in extension over a 10.x stub, with the extension\'s own version, and says to restart Chrome', () => {
    const target = path.join(dir, 'chrome-extension');
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, 'manifest.json'), stubManifest({ name: EXTENSION_NAME, version: '12.9.0' }));
    const r = installExtension({ targetDir: target, sourceDir: SOURCE });
    assert.equal(r.action, 'updated');
    assert.deepEqual(files(target), [...EXTENSION_FILES].sort());
    const m = manifest(target);
    assert.equal(m.version, JSON.parse(fs.readFileSync(path.join(SOURCE, 'manifest.json'), 'utf8')).version);
    assert.equal(m.name, 'KVBC Kids Check-in Extension');
    assert.deepEqual(m.host_permissions, ['http://localhost:3456/*']);
  });

  it('replaces a 9.x extension whole: none of its old files are left', () => {
    const target = path.join(dir, 'chrome-extension');
    write9x(target);
    const r = installExtension({ targetDir: target, sourceDir: SOURCE });
    assert.equal(r.action, 'updated');
    assert.deepEqual(files(target), [...EXTENSION_FILES].sort());
    assert.match(fs.readFileSync(path.join(target, 'content.js'), 'utf8'), /MutationObserver/);
  });

  it('a second launch finds it current and touches nothing (no Chrome restart)', () => {
    const target = path.join(dir, 'chrome-extension');
    installExtension({ targetDir: target, sourceDir: SOURCE });
    const r = installExtension({ targetDir: target, sourceDir: SOURCE });
    assert.equal(r.action, 'current');
    assert.equal(r.written, 0);
  });

  it('a laptop that never had it gets the folder (installed: no Chrome loads it yet, no restart)', () => {
    const target = path.join(dir, 'chrome-extension');
    const r = installExtension({ targetDir: target, sourceDir: SOURCE });
    assert.equal(r.action, 'installed');
    assert.deepEqual(files(target), [...EXTENSION_FILES].sort());
  });

  it('a missing bundle fails without touching the folder', () => {
    const target = path.join(dir, 'chrome-extension');
    fs.mkdirSync(target);
    fs.writeFileSync(path.join(target, 'manifest.json'), 'x');
    const r = installExtension({ targetDir: target, sourceDir: path.join(dir, 'nope') });
    assert.equal(r.action, 'failed');
    assert.equal(fs.readFileSync(path.join(target, 'manifest.json'), 'utf8'), 'x');
  });

  it('an update\'s relaunch (--updated) does not open a second check-in tab; a person or the setup still does', () => {
    const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.match(main, /else if \(!\(isAutoStart \|\| process\.argv\.includes\('--updated'\)\) \|\| fromWizard\) \{/);
    assert.match(main, /openExternalSafely\(config\.checkinUrl, fromWizard \? 'setup' : 'startup'\)/);
  });

  it('main.js installs it and restarts Chrome only when its files changed; the package ships it', () => {
    const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.match(main, /installBundledExtension\(\);/);
    assert.match(main, /extensionState\.action === 'updated'/);
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    const ship = pkg.build.extraResources.find((e) => e.to === 'extension');
    assert.ok(ship, 'printer/extension is packaged');
    assert.deepEqual([...ship.filter].sort(), [...EXTENSION_FILES].sort());
  });
});

// ─── 13.0.0: the extension carries its own version (a release that did not change it leaves Chrome alone) ───
const crypto = require('crypto');

describe('the extension\'s own version', () => {
  it('a new app version over the same extension answers current: Chrome is not restarted', () => {
    const target = path.join(dir, 'chrome-extension');
    assert.equal(installExtension({ targetDir: target, sourceDir: SOURCE, version: '12.11.1' }).action, 'installed');
    for (const appVersion of ['13.0.0', '13.0.1', '14.2.3']) {
      const r = installExtension({ targetDir: target, sourceDir: SOURCE, version: appVersion });
      assert.equal(r.action, 'current', appVersion);
      assert.equal(r.written, 0);
    }
    assert.notEqual(manifest(target).version, '13.0.0', 'the app version is never written into Chrome\'s folder');
  });

  it('a real change to a script still counts as updated', () => {
    const src = path.join(dir, 'src');
    fs.mkdirSync(src);
    for (const f of EXTENSION_FILES) fs.copyFileSync(path.join(SOURCE, f), path.join(src, f));
    const target = path.join(dir, 'chrome-extension');
    installExtension({ targetDir: target, sourceDir: src });
    fs.appendFileSync(path.join(src, 'content.js'), '\n// changed\n');
    const r = installExtension({ targetDir: target, sourceDir: src });
    assert.equal(r.action, 'updated');
    assert.equal(r.written, 1);
  });

  it('a laptop that ran 12.11.1 already holds exactly this folder: 13.0.0 leaves Chrome alone', () => {
    // What 12.11.1 wrote: the bundled manifest with the APP's version, 12.11.1, stamped in.
    const target = path.join(dir, 'chrome-extension');
    fs.mkdirSync(target);
    for (const f of EXTENSION_FILES) {
      let text = fs.readFileSync(path.join(SOURCE, f), 'utf8');
      if (f === 'manifest.json') { const m = JSON.parse(text); m.version = '12.11.1'; text = JSON.stringify(m, null, 2) + '\n'; }
      fs.writeFileSync(path.join(target, f), text);
    }
    assert.equal(installExtension({ targetDir: target, sourceDir: SOURCE }).action, 'current');
  });

  it('a bundled manifest with no X.Y.Z version fails and touches nothing', () => {
    const src = path.join(dir, 'src');
    fs.mkdirSync(src);
    for (const f of EXTENSION_FILES) fs.copyFileSync(path.join(SOURCE, f), path.join(src, f));
    fs.writeFileSync(path.join(src, 'manifest.json'), JSON.stringify({ name: 'x', version: 'soon' }));
    const target = path.join(dir, 'chrome-extension');
    assert.equal(installExtension({ targetDir: target, sourceDir: src }).action, 'failed');
    assert.equal(fs.existsSync(target), false);
  });

  it('the extension\'s files are pinned: change one and this fails until the version is raised', () => {
    // Raise "version" in printer/extension/manifest.json, then put the new hash here. Chrome on every
    // check-in laptop restarts once for it, and only for it.
    const h = crypto.createHash('sha256');
    for (const f of EXTENSION_FILES) {
      let text = fs.readFileSync(path.join(SOURCE, f), 'utf8').replace(/\r\n/g, '\n'); // a Windows checkout may use CRLF
      if (f === 'manifest.json') { const m = JSON.parse(text); delete m.version; text = JSON.stringify(m); }
      h.update(f + '\0' + text + '\0');
    }
    assert.equal(h.digest('hex'), 'e84a2f0a112943a7ba6b24736756093f8ebb8afe0702041c750601bc9f6d27f1', 'the extension changed: raise its version in printer/extension/manifest.json, then update PIN');
  });

  it('main.js never hands the app version to the extension folder', () => {
    const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.match(main, /installExtension\(\{ targetDir: EXTENSION_DIR, sourceDir: EXTENSION_SOURCE \}\)/);
  });
});
