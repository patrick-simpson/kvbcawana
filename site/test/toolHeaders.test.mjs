// Security audit 2026-11-29: https for good, and the owner's and directors' pages
// (/tools/email/, /tools/shares/) run only this site's own scripts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HTTPS_HEADERS, toolPagePolicy } from '../lib/securityHeaders.js';

const build = readFileSync(new URL('../build.mjs', import.meta.url), 'utf8');

test('every page says: https only, for a year', () => {
  assert.deepEqual([...HTTPS_HEADERS], ['  Strict-Transport-Security: max-age=31536000']);
  assert.equal(build.split('  ...SITE_HEADERS,\n  ...HTTPS_HEADERS,\n').length - 1, 2, 'on both sites');
});

test('the email and shares pages: only this site\'s scripts, never an inline one', () => {
  const csp = toolPagePolicy({ origin: 'https://awana.kvbchurch.org' });
  const d = Object.fromEntries(csp.split('; ').map((x) => [x.split(' ')[0], x.split(' ').slice(1)]));
  assert.deepEqual(d['script-src'], ["'self'"]);
  assert.deepEqual(d['default-src'], ["'self'"]);
  assert.deepEqual(d['object-src'], ["'none'"]);
  assert.deepEqual(d['base-uri'], ["'none'"]);
  assert.deepEqual(d['frame-ancestors'], ["'self'"]);
  assert.ok(!/unsafe-eval/.test(csp));
  assert.ok(!d['script-src'].includes("'unsafe-inline'"));
  assert.throws(() => toolPagePolicy({ origin: 'http://awana.kvbchurch.org' }));
  for (const page of ['email', 'shares', 'photos', 'store']) {
    assert.match(build, new RegExp(`'/tools/${page}/\\*',\\n  \`  Content-Security-Policy: \\$\\{TOOL_CSP\\}\`,`));
    // The policy only works while the page has no inline script.
    const html = readFileSync(new URL(`../tools/${page}/index.html`, import.meta.url), 'utf8');
    for (const m of html.matchAll(/<script\b([^>]*)>/g)) assert.match(m[1], /\bsrc=/, `${page}: an inline script would be blocked`);
    assert.ok(!/\son[a-z]+=/.test(html.replace(/<style[\s\S]*?<\/style>/g, '')), `${page}: an inline handler would be blocked`);
  }
});
