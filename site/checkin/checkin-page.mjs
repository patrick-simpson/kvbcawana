// The check-in page's HTML (awana.kvbchurch.org/checkin and /checkin/ym), made
// from its one source: the print app's phone page
// (printer/print-server/public/phone.html), whose touch-core block (search,
// households, tile fit) is tested by printer/scripts/test-checkin-search.cjs. The page reads the
// brand kit under /checkin/brand/ and imports the modules site/build.mjs serves
// beside it (CHECKIN_MODULES). site/build.mjs and the lobby's check-in e2e both
// use these functions, so the test drives exactly the page the site serves.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..', '..');
export const PHONE_PAGE = path.join(ROOT, 'printer', 'print-server', 'public', 'phone.html');
const MARK = '<script>\n// ── Search, households, families and tile fit';

/** What the page imports at /checkin/<name>, and the one file each is served from. */
export const CHECKIN_MODULES = Object.freeze({
  'desk-transport.js': path.join(HERE, 'desk-transport.js'),
  'cloud-crypto.js': path.join(ROOT, 'shared', 'cloud-crypto.js'),
  'clubs.js': path.join(ROOT, 'shared', 'clubs.js'),
  // The joyful moves (docs/rules/joy.md). The page loads it by itself: without it the count just changes.
  'joy.js': path.join(ROOT, 'shared', 'joy.js'),
});

/**
 * The page's build id: what the open page is stamped with and /checkin/version.json says.
 * It follows the page's own text and its four modules, so a push that touches neither
 * never asks an open desk to reload. The same text gives the same id on every system.
 * @param {string} index the page text before it carries the stamp
 * @param {Record<string, string>} [modules] module name -> source file
 */
export function checkinBuildId(index, modules = CHECKIN_MODULES) {
  const h = createHash('sha1').update(index.replaceAll('\r\n', '\n'));
  for (const name of Object.keys(modules).sort()) h.update('\0').update(name).update('\0').update(readFileSync(modules[name], 'utf8').replaceAll('\r\n', '\n'));
  return h.digest('hex').slice(0, 20);
}

/**
 * @param {string} [phoneHtml] the phone page's source (default: the repo's)
 * @returns {{ index: string, ym: string, build: string }} /checkin/index.html, /checkin/ym/index.html and the build id both carry
 */
export function buildCheckinPages(phoneHtml = readFileSync(PHONE_PAGE, 'utf8')) {
  const index = phoneHtml.replaceAll('"/brand/', '"/checkin/brand/');
  if (index === phoneHtml || index.includes('"/brand/') || !index.includes(MARK)) {
    throw new Error('site/checkin: phone.html no longer has the shape /checkin expects');
  }
  for (const name of Object.keys(CHECKIN_MODULES)) {
    if (!index.includes(`import('/checkin/${name}')`)) throw new Error(`site/checkin: the page no longer imports /checkin/${name}`);
  }
  if (/AWANA_RELAY|\/v1\/relay/.test(index)) throw new Error('site/checkin: the page still relays to the laptop');
  // The youth leaders' page (7.10.0): Trek and Journey only, check-in only.
  const ym = index.replace(MARK, `<script>window.AWANA_ONLY_CLUBS = ['trek', 'journey']; window.AWANA_SIMPLE = true;</script>\n${MARK}`);
  // The stamp is a meta tag, outside the inline script, so the script's CSP hash does not move with it.
  const build = checkinBuildId(index);
  if (!index.includes('\n</head>')) throw new Error('site/checkin: phone.html has no head to stamp');
  // The four modules start downloading beside the page instead of after it has been read (checkin-code-5).
  // Same file names as the imports, so the browser reuses them; nothing is hashed or kept longer.
  const preload = Object.keys(CHECKIN_MODULES).map((name) => `<link rel="modulepreload" href="/checkin/${name}">`).join('\n');
  const stamped = (html) => html.replace('\n</head>', `\n<meta name="awana-build" content="${build}">\n${preload}\n</head>`);
  return { index: stamped(index), ym: stamped(ym), build };
}
