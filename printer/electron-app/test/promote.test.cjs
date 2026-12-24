'use strict';
// The release can be published without moving the update feed (promote:
// false), and promote-feed.yml moves it later. The default stays true: the
// owner's standing rule is that a release goes to every computer.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..', '..', '..');
const wf = (n) => fs.readFileSync(path.join(root, '.github', 'workflows', n), 'utf8').replace(/\r\n/g, '\n');
const release = wf('release-app.yml');
const printer = wf('printer-release.yml');
const promote = wf('promote-feed.yml');

/** The text of one step, from its "- name:" line to the next step or job. */
function step(text, name) {
  // the last one: "The feed only ever moves forward" also names a check before tagging
  const at = text.lastIndexOf(`- name: ${name}`);
  assert.ok(at >= 0, `no step called ${name}`);
  const rest = text.slice(at + 3);
  const end = rest.search(/\n {6}- |\n {2}\w/);
  return rest.slice(0, end < 0 ? undefined : end);
}

describe('promote: false leaves the feed alone', () => {
  it('both workflows default to true', () => {
    assert.match(release, /promote:\n(?: {8}.*\n)*? {8}type: boolean\n(?: {8}.*\n)*? {8}default: true/);
    assert.match(printer, /promote:\n(?: {8}.*\n)*? {8}type: boolean\n(?: {8}.*\n)*? {8}default: true/);
    assert.match(printer, /promote: \$\{\{ inputs\.promote \}\}/);
  });

  it('the four feed steps run only when promote is on', () => {
    for (const name of ['The feed only ever moves forward', 'Write the update feed into the site', 'Commit the feed', 'Redeploy the site']) {
      assert.match(step(release, name), /\n\s+if: inputs\.promote\n/, name);
    }
  });

  it('the publish step does not depend on promote', () => {
    assert.doesNotMatch(step(release, 'Publish the release'), /inputs\.promote/);
  });

  it('a release that was not promoted says so in the run summary', () => {
    assert.match(step(release, 'Say that the feed was left alone'), /!inputs\.promote/);
  });
});

describe('promote-feed.yml', () => {
  it('runs only from main, only forward, only for a real release tag', () => {
    assert.match(promote, /if: github\.ref == 'refs\/heads\/main'/);
    assert.match(promote, /\^printer-v\[0-9\]\+/);
    assert.match(promote, /sort -V \| tail -1/);
    assert.match(promote, /gh release download "\$TAG"/);
    assert.match(promote, /push-main/);
    assert.match(promote, /gh workflow run ci\.yml/);
  });

  it('shares the feed writer with the release, which turns bare names into release URLs', () => {
    assert.match(release, /write-feed\.cjs/);
    assert.match(promote, /write-feed\.cjs/);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feed-'));
    try {
      const input = path.join(dir, 'in.yml');
      const output = path.join(dir, 'out.yml');
      fs.writeFileSync(input, 'version: 13.0.0\nfiles:\n  - url: KVBC-Awana-Setup.exe\n    sha512: abc==\n    size: 5\npath: KVBC-Awana-Setup.exe\nsha512: abc==\nreleaseDate: \'2027-01-01T00:00:00.000Z\'\n');
      const base = 'https://github.com/example/repo/releases/download/printer-v13.0.0';
      const r = spawnSync(process.execPath, [path.join(root, '.github', 'scripts', 'write-feed.cjs'), input, output, base], { encoding: 'utf8' });
      assert.equal(r.status, 0, r.stderr);
      const out = fs.readFileSync(output, 'utf8');
      assert.match(out, new RegExp(`- url: ${base}/KVBC-Awana-Setup\\.exe`));
      assert.match(out, new RegExp(`^path: ${base}/KVBC-Awana-Setup\\.exe$`, 'm'));
      assert.match(out, /^version: 13\.0\.0$/m);
      assert.match(out, /sha512: abc==/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
