// Playwright for the site's browser tests, from the one place that installs it: lobby/. The site
// has no package.json of its own, so a plain require('playwright') from here never found it, and
// the 76 browser tests skipped everywhere, CI included, until 2026-12-21.
//
// On a computer with no Playwright or no Chromium they still skip, saying which is missing
// (`npm ci --prefix lobby`, then `npx --prefix lobby playwright install chromium`).
// SITE_BROWSER_TESTS=required (CI's site job, which gates the deploy, and its Windows job) makes a
// missing piece a FAILURE, so they can never go quiet again.
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const REQUIRED = process.env.SITE_BROWSER_TESTS === 'required';

function load() {
  for (const from of [import.meta.url, new URL('../../lobby/package.json', import.meta.url)]) {
    try { return createRequire(from)('playwright').chromium; } catch { /* the next place */ }
  }
  return null;
}

const found = load();
if (REQUIRED && !found) throw new Error('SITE_BROWSER_TESTS=required, but Playwright is not installed: npm ci --prefix lobby');
if (REQUIRED && !existsSync(fileURLToPath(new URL('../dist-cast/_headers', import.meta.url)))) throw new Error('SITE_BROWSER_TESTS=required, but the site is not built: node site/build.mjs');

/** Playwright's Chromium (or null): `launch` as ever, but where the browser is required a failed start ends the run. */
export const chromium = found && {
  launch: async (options) => {
    try { return await found.launch(options); } catch (e) {
      if (REQUIRED) { console.error(e); process.exit(1); }
      throw e;
    }
  },
};
