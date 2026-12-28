// The privacy policy (owner 2026-12-11): one static page at /privacy/ on both sites, also the
// privacy link of the church's Google OAuth app "KVBC Grand Prix". Pinned: it is built and
// served on both sites with a no-script policy, it carries Google's Limited Use sentence, its
// words have no " · " separators, and the quiet footer links reach it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inlineStyleHashes, staticPagePolicy } from '../lib/securityHeaders.js';
import { faqPage } from '../grandprix/render.mjs';
import { seasonTokens } from '../grandprix/logic.js';
import * as grandPrix from '../../shared/grandPrix.js';

const ROOT = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const read = (...p) => readFileSync(path.join(ROOT, ...p), 'utf8');
const page = read('site', 'privacy', 'index.html');
const words = page.replace(/<style[\s\S]*?<\/style>/, '').replace(/<!--[\s\S]*?-->/g, '');
const DIST = path.join(ROOT, 'site', 'dist');
const DIST_CAST = path.join(ROOT, 'site', 'dist-cast');
const built = existsSync(path.join(DIST, '_headers')) && existsSync(path.join(DIST_CAST, '_headers'));

const LIMITED_USE = "KVBC Grand Prix's use and transfer to any other app of information received from Google APIs will adhere to the <a href=\"https://developers.google.com/terms/api-services-user-data-policy\">Google API Services User Data Policy</a>, including the Limited Use requirements.";

test('it carries Google\'s Limited Use sentence and says what the Grand Prix app reaches', () => {
  assert.ok(page.includes(LIMITED_USE));
  assert.match(page, /drive\.file/);
  assert.match(words, /not used to train AI/);
  assert.match(words, /Effective December 28, 2026/);
});

test('Cast\'s connection: what the page says is what the pages and the Worker do (owner 2026-12-21)', async () => {
  assert.match(words, /Cast remembers a presenter's connection on their device/);
  assert.match(words, /after 8 hours at the most/);
  assert.doesNotMatch(words, /only until the browser tab is closed/);
  assert.equal((await import('../cast/logic.js')).TOKEN_KEEP_MS, 8 * 60 * 60 * 1000);
  assert.match(read('worker', 'src', 'cast.js'), /TOKEN_TTL_MS = 8 \* 60 \* 60 \* 1000;/);
});

// KVBC Heat (2026-12-20): the privacy link of the church's second Google OAuth app. Its code
// lives in the separate repo patrick-simpson/kvbc-hvac, so only the words are pinned here.
const LIMITED_USE_HEAT = "KVBC Heat's use and transfer to any other app of information received from Google APIs will adhere to the <a href=\"https://developers.google.com/terms/api-services-user-data-policy\">Google API Services User Data Policy</a>, including the Limited Use requirements.";

test('it carries KVBC Heat\'s Limited Use sentence and says what the heat app reaches', () => {
  assert.ok(page.includes(LIMITED_USE_HEAT));
  assert.match(words, /hvac\.kvbchurch\.org/);
  assert.match(words, /Smart Device Management \("sdm\.service"\)/);
  assert.match(words, /It does not share, sell or transfer Nest data to anyone/);
  assert.match(words, /It does not keep a history of temperatures/);
});

test('plain words: no " · " separators, no em dashes, and no script of any kind', () => {
  assert.ok(!page.includes(' · '), 'no middle-dot separators');
  assert.ok(!page.includes('—'), 'no em dashes');
  assert.ok(!/<script\b/i.test(page), 'no script');
  assert.ok(!/https?:\/\/(?!developers\.google\.com\/terms\/)[^"]*"/.test(page.replace(/<a href="mailto:[^"]+"/g, '')), 'no link or file from another host but Google\'s policy');
});

test('the facts it states match the code it describes', () => {
  assert.match(words, /60 days after family race day/);
  assert.equal(grandPrix.GP_PURGE_DAYS, 60);
  // The Drive copies go with the sign-ups (owner 2026-12-11): the purge job trashes them (gpjobs.js, google.mjs purgeSeason).
  assert.match(words, /and their copies in the church's Google Drive/);
  assert.match(words, /go to the Drive trash/);
  assert.doesNotMatch(words, /until the leaders remove them/);
  assert.match(read('scripts', 'grandprix', 'google.mjs'), /export async function purgeSeason/);
  assert.match(read('worker', 'src', 'grandprix.js'), /this\.jobs\?\.purged\(season\.season\)/);
  // No family is emailed a race sheet (owner 2026-12-27): the leaders print them and hand them out.
  assert.match(words, /Leaders print them at the church and hand them out/);
  assert.doesNotMatch(words, /your private link and your race sheets/);
  assert.match(words, /awana@kvbchurch\.org/);
  assert.match(read('worker', 'src', 'clubmail.js'), /MAIL_FROM_DEFAULT = 'awana@kvbchurch\.org'/);
  assert.match(read('scripts', 'grandprix', 'google.mjs'), /SCOPE = 'https:\/\/www\.googleapis\.com\/auth\/drive\.file'/);
  // The reminders (owner 2026-12-12): the address typed kept scrambled until the race-week reminder, the
  // ones on file until race day starts, for a change's email (gpreminder.js), deleted on cancel, at race day's start and with the season's sign-ups.
  assert.match(words, /one the week before family race day/);
  assert.match(words, /deleted once the race-week reminder is sent/);
  assert.match(words, /The addresses the club already has for your family are deleted from the sign-up when family race day begins/);
  assert.doesNotMatch(words, /whenever the sign-up is changed/);   // GP_MAILS_PER_SIGNUP: the first few
  assert.doesNotMatch(words, /if you are coming to build day, it keeps your address/);
  const reminder = read('worker', 'src', 'gpreminder.js');
  assert.match(reminder, /if \(t >= raceStartsAt\(season\)\) \{ await this\.forgetAll\(\); return 0; \}/);
  assert.match(read('worker', 'src', 'grandprix.js'), /this\.reminders\?\.forgetAll\(\)/);
  assert.match(read('worker', 'src', 'grandprix.js'), /this\.reminders\?\.forget\(id\)/);
});

test('its policy allows its one stylesheet and nothing else', () => {
  const sha = (t) => createHash('sha256').update(t, 'utf8').digest('base64');
  const hashes = inlineStyleHashes(page, sha);
  assert.equal(hashes.length, 1);
  const csp = staticPagePolicy({ styleHashes: hashes });
  assert.match(csp, /script-src 'none'/);
  assert.match(csp, /default-src 'none'/);
  assert.ok(!csp.includes('unsafe'));
});

test('the build puts it on both sites with that policy', { skip: !built && 'site not built' }, () => {
  for (const dist of [DIST, DIST_CAST]) {
    assert.equal(readFileSync(path.join(dist, 'privacy', 'index.html'), 'utf8'), page, dist);
    const headers = readFileSync(path.join(dist, '_headers'), 'utf8');
    const at = headers.indexOf('\n/privacy/*\n');
    assert.ok(at >= 0, `${dist}: a /privacy/* rule`);
    const rule = headers.slice(at + 1).split('\n').slice(1).filter((l, i, all) => all.slice(0, i + 1).every((x) => x.startsWith('  '))).join('\n');
    assert.match(rule, /Content-Security-Policy: default-src 'none'; script-src 'none'; style-src 'sha256-/);
    assert.ok(!/^\/privacy\S* /m.test(readFileSync(path.join(dist, '_redirects'), 'utf8')), 'no redirect takes it over');
  }
});

test('a quiet "Privacy" link in the /links footer and the Grand Prix FAQ footer, none on the sign-up form', () => {
  assert.match(read('site', 'links', 'index.html'), /<footer>[^<]*<a href="\/privacy\/">Privacy<\/a><\/footer>/);
  const faq = faqPage(seasonTokens(grandPrix.GP_SEASON_DEFAULT, grandPrix));
  assert.match(faq, /<footer class="foot">[\s\S]*<a href="\/privacy\/">Privacy<\/a>[\s\S]*<\/footer>/);
  assert.ok(!read('site', 'grandprix', 'index.html').includes('/privacy/'), 'the sign-up page stays as the owner left it');
});

test('a TV sent a screen keeps the church sign-in, and the page says so (IP-20261216-17)', () => {
  assert.match(words, /A TV that is sent a screen from the Send to a TV page saves the church sign-in and the key that shows first names on the screens\. It stays signed in to the church's service on that TV until it is signed out or the church passphrase changes\./);
  // True of the code: the TV page keeps both in the slots every screen reads.
  const tv = read('site', 'tv', 'logic.js') + read('site', 'tv', 'app.js');
  assert.match(tv, /awanaSyncSession\.v1/);
  assert.match(tv, /awanaDisplayKey\.v1/);
});
