#!/usr/bin/env node
// Builds the one site into site/dist:
//
//   /            the family's one public page (printer/, built at base /): the
//                label printer, the lobby signage (#lobby) and the Journey kiosk (#journey)
//   /reel/       that page's film (printer/public/reel; its videos are streamed
//                by site/functions/reel, see "Videos" below)
//   /lobby/      the lobby signage (lobby/ build; countdown.html is the projector)
//   /settings    a redirect to /lobby/settings.html, one settings page (ROADMAP.md#settings-page)
//   /journey/    the Journey kiosk (journey/public, build-stamped)
//   /classroom/  the downstairs classroom screen (classroom/public, build-stamped)
//   /tv/         Send to a TV: the TV page (a code) and /tv/send/, the phone page (site/tv/)
//   /checkin     the ONE check-in page (phones, tablets, the desk; owner 2026-10-12), made
//                from the print app's phone page (site/checkin/checkin-page.mjs) on the
//                desk's online path: passphrase v2, the Worker's desk routes, every seal
//                made in the browser (site/checkin/desk-transport.js, the canonical
//                shared/cloud-crypto.js and clubs.js beside it); /checkin/ym for the
//                youth leaders.
//                /desk 301s to /checkin (site/lib/redirects.js).
//   /api/*       the sync Worker, through site/functions (not built here)
//
// Each app is built exactly as its own deploy built it, so nothing inside an
// app changes for being here; only where it lands. SITE_ORIGIN (a repository
// variable; https://kvbcawana.pages.dev until switch day, then
// https://awana.kvbchurch.org) is written into the lobby's shared/sync.json so
// the screens find the Worker at their own /api.
//
// Usage: node site/build.mjs   (after npm ci in lobby/ and printer/)
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { downloadRedirects } from './lib/downloads.js';
import { REPO_FOLDERS, RELEASE_FILES, mustStream, releaseBase, releaseFiles, repoPathFor } from './lib/largeFiles.js';
import { castRedirects, pageRedirects } from './lib/redirects.js';
import { HTTPS_HEADERS, SITE_HEADERS, appPagePolicy, publicPagePolicy, inlineScriptHashes, inlineStyleHashes, presenterPagePolicy, staticPagePolicy, toolPagePolicy, tvPagePolicy, tvSendPolicy } from './lib/securityHeaders.js';
import { LETTERHEAD_SVGS, letterHtml, parseLetter } from '../shared/letterhead.js';
import { buildCheckinPages, CHECKIN_MODULES } from './checkin/checkin-page.mjs';
import { faqPage, signupPage } from './grandprix/render.mjs';
import { withShareMeta } from './grandprix/share.mjs';
import { seasonTokens } from './grandprix/logic.js';
import * as grandPrix from '../shared/grandPrix.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// Scripture by reference's one folder (site/cast/bible/, owner 2026-11-11 and 2026-11-29):
// the page code and the King James text, copied where a page that looks Scripture up is
// served (the ESV comes through the Worker).
const BIBLE_CODE = Object.freeze(['reference.js', 'lookup.js', 'autocomplete.js']);
const BIBLE_VERSIONS = Object.freeze(['kjv']);
function copyBible(dest) {
  mkdirSync(dest, { recursive: true });
  for (const f of BIBLE_CODE) cpSync(path.join(ROOT, 'site', 'cast', 'bible', f), path.join(dest, f));
  for (const v of BIBLE_VERSIONS) cpSync(path.join(ROOT, 'site', 'cast', 'bible', v), path.join(dest, v), { recursive: true });
}

const OUT = path.join(ROOT, 'site', 'dist');

// A 40-hex id for a folder: every file's path and bytes, in sorted order (the
// shape of a commit SHA, which is what stamp-build.mjs and the kiosk's poll
// expect). Generated files that are never committed are left out so a build
// of the same sources is the same id.
function hashTree(dir) {
  const h = createHash('sha1');
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const p = path.join(d, name);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      if (name === 'version.json') continue;
      // The nightly lesson video is a release asset, never a committed file
      // (gitignored); a local copy must not change the kiosk's build id. The
      // pointer committed beside it (current-lesson-video.json) does.
      if (name === 'current-lesson-video.mp4') continue;
      // Forward slashes on every system: on Windows path.relative gives backslashes, and the
      // kiosk build id must match the Linux build's (SITE-BUG-09). On Linux nothing changes.
      h.update(path.relative(dir, p).split(path.sep).join('/')).update('\0').update(readFileSync(p)).update('\0');
    }
  };
  walk(dir);
  return h.digest('hex');
}
const ORIGIN = (process.env.SITE_ORIGIN || 'https://kvbcawana.pages.dev').replace(/\/+$/, '');
const BUILD_ID = process.env.GITHUB_SHA || execSync('git rev-parse HEAD', { cwd: ROOT }).toString().trim();

if (!/^https:\/\/[a-z0-9.-]+$/i.test(ORIGIN)) throw new Error(`SITE_ORIGIN must be an https origin, got ${ORIGIN}`);

const run = (cmd, cwd, env = {}) => {
  console.log(`\n$ (${path.relative(ROOT, cwd) || '.'}) ${cmd}`);
  execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, ...env } });
};

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

// The brand kit and the sync modules have one canonical copy each; the apps get theirs
// here (Journey's public/brand and public/src/shared, the print server's public/brand
// for /checkin) before anything below reads them.
// Journey's build id (hashTree below) covers them, so a kit change reloads the kiosks.
run('node scripts/family-assets.mjs all', ROOT);

// The printer's public site at the root.
run('npm run build', path.join(ROOT, 'printer'), { SITE_BASE: '/' });
cpSync(path.join(ROOT, 'printer', 'dist'), OUT, { recursive: true });

// The lobby and the projector.
run('npm run build', path.join(ROOT, 'lobby'));
cpSync(path.join(ROOT, 'lobby', 'dist'), path.join(OUT, 'lobby'), { recursive: true });
writeFileSync(path.join(OUT, 'lobby', 'shared', 'sync.json'), `${JSON.stringify({ url: `${ORIGIN}/api` }, null, 2)}\n`);

// Journey: its static public/, stamped like its own deploy stamps it.
const journeyOut = path.join(OUT, 'journey');
cpSync(path.join(ROOT, 'journey', 'public'), journeyOut, { recursive: true });
// Journey's build id is a hash of ITS OWN files, not the monorepo commit: the
// kiosk reloads itself when its build id changes, and stamped with the commit
// every push to any app (the nightly bots' feed commits included) reloaded
// every idle kiosk and dropped the embedded lobby's socket for nothing.
const journeyBuild = hashTree(path.join(ROOT, 'journey', 'public'));
run(`node scripts/stamp-build.mjs ${journeyBuild} ${JSON.stringify(journeyOut)}`, path.join(ROOT, 'journey'));
// The Journey phone remote and kiosk look Scripture up too (owner 2026-11-29): /journey/bible/.
copyBible(path.join(journeyOut, 'bible'));

// The downstairs classroom (classroom/public, owner 2026-10-17): static,
// stamped like Journey with a hash of its OWN files, so only its own changes
// reload the classroom PC.
const classroomOut = path.join(OUT, 'classroom');
cpSync(path.join(ROOT, 'classroom', 'public'), classroomOut, { recursive: true });
run(`node scripts/stamp-build.mjs ${hashTree(path.join(ROOT, 'classroom', 'public'))} ${JSON.stringify(classroomOut)}`, path.join(ROOT, 'classroom'));
// The Sparks remote looks Scripture up too (owner 2026-11-29): the same Bible folder as
// Cast's, at /classroom/bible/ (the remote imports ../bible/lookup.js).
copyBible(path.join(classroomOut, 'bible'));

// The check-in page (owner, 2026-10-12: ONE page at /checkin; ROADMAP.md#online-check-in):
// the print app's own phone page, with its brand kit beside it, signed in with the
// church passphrase and checking children in through the Worker's desk routes
// (claim, TwoTimTwo's post, settle; the label sealed to the print stations, the
// history row to the history key, both in the browser). It carries no roster:
// names arrive from the Worker's read of TwoTimTwo's check-in page.
{
  const checkinOut = path.join(OUT, 'checkin');
  const PHONE_PUBLIC = path.join(ROOT, 'printer', 'print-server', 'public');
  mkdirSync(checkinOut, { recursive: true });
  cpSync(path.join(PHONE_PUBLIC, 'brand'), path.join(checkinOut, 'brand'), { recursive: true });
  const { index, ym, build } = buildCheckinPages();
  writeFileSync(path.join(checkinOut, 'index.html'), index);
  // What an open page asks every few minutes (phone.html: "An out-of-date page says so"). No-cache like the page.
  writeFileSync(path.join(checkinOut, 'version.json'), JSON.stringify({ build }) + '\n');
  for (const [name, from] of Object.entries(CHECKIN_MODULES)) cpSync(from, path.join(checkinOut, name));
  // The youth leaders' page (7.10.0): Trek and Journey only, check-in only.
  mkdirSync(path.join(checkinOut, 'ym'), { recursive: true });
  writeFileSync(path.join(checkinOut, 'ym', 'index.html'), ym);
}

// /copyright: the sites' copyright page (owner 2026-11-29, Crossway's ESV terms:
// https://api.esv.org/#copyright asks for its notice on a "copyright" page). One static
// file, on both sites (the Cast site gets it in its own block below).
{
  mkdirSync(path.join(OUT, 'copyright'), { recursive: true });
  cpSync(path.join(ROOT, 'site', 'copyright', 'index.html'), path.join(OUT, 'copyright', 'index.html'));
}

// /privacy: the privacy policy for every part of this repo (owner 2026-12-11; also the privacy
// link of the church's Google OAuth app "KVBC Grand Prix"). One static file with no script,
// on both sites like /copyright (the Cast site gets it in its own block below). Pages answers
// /privacy with a redirect to /privacy/.
{
  mkdirSync(path.join(OUT, 'privacy'), { recursive: true });
  cpSync(path.join(ROOT, 'site', 'privacy', 'index.html'), path.join(OUT, 'privacy', 'index.html'));
}

// /links: the unlisted volunteer page (site/links/index.html, one static file with no
// script; not linked from the home page; noindex in _headers below), and its icon
// (owner 2026-11-09: the chain link; the tab's SVG, the home screen's PNGs).
{
  const linksOut = path.join(OUT, 'links');
  mkdirSync(linksOut, { recursive: true });
  for (const f of ['index.html', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png']) {
    cpSync(path.join(ROOT, 'site', 'links', f), path.join(linksOut, f));
  }
}

// /logo: the unlisted logo sheet (site/logo/index.html, one static page; its one script
// copies the kit's SVG files; not linked from the home page; noindex in _headers below).
{
  const logoOut = path.join(OUT, 'logo');
  mkdirSync(logoOut, { recursive: true });
  cpSync(path.join(ROOT, 'site', 'logo', 'index.html'), path.join(logoOut, 'index.html'));
}

// /tv: Send to a TV (owner 2026-12-09; docs/SEND-TO-TV.md; worker/src/routes.md 10.29). The TV
// page (/tv/: a code, then the screen the phone picked) and the phone page (/tv/send/), in the
// church's look: Cast's kit (site/cast/church/) copied beside them, as this site builds no
// /cast copy. Beside them in /tv/shared/: the screens table and the passphrase sign-in modules.
// Unlisted; noindex as everything here.
{
  const tvOut = path.join(OUT, 'tv');
  mkdirSync(path.join(tvOut, 'send'), { recursive: true });
  mkdirSync(path.join(tvOut, 'shared'), { recursive: true });
  for (const f of ['index.html', 'app.js', 'logic.js']) cpSync(path.join(ROOT, 'site', 'tv', f), path.join(tvOut, f));
  for (const f of ['index.html', 'app.js', 'logic.js']) cpSync(path.join(ROOT, 'site', 'tv', 'send', f), path.join(tvOut, 'send', f));
  for (const f of ['sendToTv.js', 'sync-protocol.js', 'cloud-crypto.js']) cpSync(path.join(ROOT, 'shared', f), path.join(tvOut, 'shared', f));
  cpSync(path.join(ROOT, 'site', 'cast', 'church'), path.join(tvOut, 'church'), { recursive: true });
}

// /tools/handbook-form: an unlisted setup aid (site/tools/handbook-form/index.html, owner
// 2026-10-18): shows the form on TwoTimTwo's handbook page through the Worker's
// GET /v1/print/handbook-form (worker/src/routes.md 10.11). Never linked; noindex below.
{
  const toolOut = path.join(OUT, 'tools', 'handbook-form');
  mkdirSync(toolOut, { recursive: true });
  cpSync(path.join(ROOT, 'site', 'tools', 'handbook-form', 'index.html'), path.join(toolOut, 'index.html'));
}

// /tools/print: the print tool (site/tools/print/; owner 2026-10-28 as the letterhead maker at
// /tools/letterhead, renamed 2026-11-05, the old address 301s here), signed
// in with the church passphrase. Its page drawing is shared/letterhead.js, copied beside it
// with the two sign-in modules (the lobby's /lobby/shared/ copy carries no .js). The kit it
// draws with is the lobby's /lobby/shared/brand/. On /links (owner); noindex as /tools/* below.
{
  const toolOut = path.join(OUT, 'tools', 'print');
  mkdirSync(path.join(toolOut, 'shared'), { recursive: true });
  for (const f of ['index.html', 'app.js']) cpSync(path.join(ROOT, 'site', 'tools', 'print', f), path.join(toolOut, f));
  for (const f of ['letterhead.js', 'sync-protocol.js', 'cloud-crypto.js']) cpSync(path.join(ROOT, 'shared', f), path.join(toolOut, 'shared', f));
}

// /tools/email: club email (owner 2026-11-13; worker/src/routes.md 10.19): a director signs in
// with their own code and writes to the parents of their own club from the Awana mailbox.
// The owner's sign-in uses the passphrase, so the two sign-in modules sit beside it.
// On /links; noindex as /tools/* below.
{
  const toolOut = path.join(OUT, 'tools', 'email');
  mkdirSync(path.join(toolOut, 'shared'), { recursive: true });
  // mailhtml.js is the email's HTML (the Worker imports the same file); art/ holds each design's header picture.
  for (const f of ['index.html', 'app.js', 'logic.js', 'mailhtml.js']) cpSync(path.join(ROOT, 'site', 'tools', 'email', f), path.join(toolOut, f));
  cpSync(path.join(ROOT, 'site', 'tools', 'email', 'art'), path.join(toolOut, 'art'), { recursive: true });
  for (const f of ['sync-protocol.js', 'cloud-crypto.js']) cpSync(path.join(ROOT, 'shared', f), path.join(toolOut, 'shared', f));
}

// /tools/shares: hand out shares (owner 2026-11-23; worker/src/routes.md 10.23): tonight's
// checked-in children by club, owner only. The owner's sign-in uses the passphrase, so the two
// sign-in modules sit beside it. Unlisted; noindex as /tools/* below.
{
  const toolOut = path.join(OUT, 'tools', 'shares');
  mkdirSync(path.join(toolOut, 'shared'), { recursive: true });
  for (const f of ['index.html', 'app.js', 'logic.js']) cpSync(path.join(ROOT, 'site', 'tools', 'shares', f), path.join(toolOut, f));
  for (const f of ['sync-protocol.js', 'cloud-crypto.js']) cpSync(path.join(ROOT, 'shared', f), path.join(toolOut, 'shared', f));
}

// /tools/photos: the no-photo list (owner 2026-12-02; worker/src/routes.md 10.27): every child
// whose family said no to photos, by club, for any leader with the church passphrase. The
// passphrase sign-in modules sit beside it. On /links; noindex as /tools/* below.
{
  const toolOut = path.join(OUT, 'tools', 'photos');
  mkdirSync(path.join(toolOut, 'shared'), { recursive: true });
  for (const f of ['index.html', 'app.js', 'logic.js']) cpSync(path.join(ROOT, 'site', 'tools', 'photos', f), path.join(toolOut, f));
  for (const f of ['sync-protocol.js', 'cloud-crypto.js']) cpSync(path.join(ROOT, 'shared', f), path.join(toolOut, 'shared', f));
}

// /tools/store: the Awana store (owner 2026-12-12; worker/src/batch.js, routes.md 10.36): every
// child at the name tag's number (never under 10), store helpers take off what each spends.
// The passphrase sign-in modules sit beside it. Unlisted; noindex as /tools/* below.
{
  const toolOut = path.join(OUT, 'tools', 'store');
  mkdirSync(path.join(toolOut, 'shared'), { recursive: true });
  for (const f of ['index.html', 'app.js', 'logic.js']) cpSync(path.join(ROOT, 'site', 'tools', 'store', f), path.join(toolOut, f));
  for (const f of ['sync-protocol.js', 'cloud-crypto.js']) cpSync(path.join(ROOT, 'shared', f), path.join(toolOut, 'shared', f));
}

// /tools/tally: the poster contest vote tally (owner 2026-11-04), ARCHIVED 2026-11-05: one
// static page, no script, no call to the sync service (owner: "doesn't use any resources").
{
  const toolOut = path.join(OUT, 'tools', 'tally');
  mkdirSync(toolOut, { recursive: true });
  cpSync(path.join(ROOT, 'site', 'tools', 'tally', 'index.html'), path.join(toolOut, 'index.html'));
}

// /grandprix: the Grand Prix sign-up (owner 2026-12-11; docs/GRAND-PRIX-SIGNUP.md; routes.md 10.30), a
// PUBLIC page: anyone signs up racers, everything sealed in the browser. /grandprix/faq/ is its
// questions, drawn here from site/grandprix/content.mjs (drafts left out). The season's words are
// filled with the defaults here and again from the Worker on the page. Beside it: the rules and
// sealing modules in shared/, Figtree from the brand kit and the subset brush accent (OFL).
// /grand-prix 301s here (site/lib/redirects.js). Its own policy below: this site's scripts only.
{
  const out = path.join(OUT, 'grandprix');
  mkdirSync(path.join(out, 'shared'), { recursive: true });
  mkdirSync(path.join(out, 'fonts'), { recursive: true });
  mkdirSync(path.join(out, 'faq'), { recursive: true });
  const tokens = seasonTokens(grandPrix.GP_SEASON_DEFAULT, grandPrix);
  // The share preview (Open Graph, Twitter card) on both pages, and its pictures (site/grandprix/share.mjs).
  writeFileSync(path.join(out, 'index.html'), withShareMeta(signupPage(readFileSync(path.join(ROOT, 'site', 'grandprix', 'index.html'), 'utf8'), tokens), '/grandprix/'));
  writeFileSync(path.join(out, 'faq', 'index.html'), withShareMeta(faqPage(tokens), '/grandprix/faq/'));
  cpSync(path.join(ROOT, 'site', 'grandprix', 'share'), path.join(out, 'share'), { recursive: true });
  for (const f of ['app.js', 'logic.js', 'motion.js', 'faq.js', 'gp.css', 'car.svg']) cpSync(path.join(ROOT, 'site', 'grandprix', f), path.join(out, f));
  for (const f of ['caveat-brush-accent.woff2', 'OFL-CaveatBrush.txt']) cpSync(path.join(ROOT, 'site', 'grandprix', 'fonts', f), path.join(out, 'fonts', f));
  cpSync(path.join(ROOT, 'shared', 'brand', 'fonts', 'figtree-latin-wght-normal.woff2'), path.join(out, 'fonts', 'figtree.woff2'));
  cpSync(path.join(ROOT, 'shared', 'brand', 'fonts', 'OFL-Figtree.txt'), path.join(out, 'fonts', 'OFL-Figtree.txt'));
  // gpHousehold.js (the sibling suggestions' rules) imports cloud-crypto.js and nicknames.js beside it;
  // gpPrintJob.js (the copier stack after a sign-up, routes.md 10.33) imports gpStack.js.
  for (const f of ['cloud-crypto.js', 'grandPrix.js', 'grandPrixCrypto.js', 'gpHousehold.js', 'nicknames.js', 'raceSheet.js', 'gpStack.js', 'gpPrintJob.js']) cpSync(path.join(ROOT, 'shared', f), path.join(out, 'shared', f));
  // The race sheet's own files (pdf-lib, fontkit, the QR encoder, the fonts; README there), loaded only when a sheet is made.
  cpSync(path.join(ROOT, 'site', 'grandprix', 'sheet'), path.join(out, 'sheet'), { recursive: true });
  // "This wasn't me" (owner 2026-12-12; the confirmation email's link, routes.md 10.35): one Cancel button.
  cpSync(path.join(ROOT, 'site', 'grandprix', 'not-me'), path.join(out, 'not-me'), { recursive: true });
  writeFileSync(path.join(out, 'not-me', 'index.html'), signupPage(readFileSync(path.join(ROOT, 'site', 'grandprix', 'not-me', 'index.html'), 'utf8'), tokens));
}

// /presentation: the congregation deck (owner 2026-11-01; CLAUDE.md "Presentation",
// worker/src/routes.md 10.14). The page opens the sealed deck with the passphrase, so it
// carries the two sign-in modules beside it like the letterhead maker. Unlisted, noindex
// like every path here.
{
  const out = path.join(OUT, 'presentation');
  mkdirSync(path.join(out, 'shared'), { recursive: true });
  for (const f of ['index.html', 'app.js', 'logic.js']) cpSync(path.join(ROOT, 'site', 'presentation', f), path.join(out, f));
  for (const f of ['sync-protocol.js', 'cloud-crypto.js']) cpSync(path.join(ROOT, 'shared', f), path.join(out, 'shared', f));
}

// Cast: the lobby computer's AirServer-like screen (owner 2026-11-08; worker/src/routes.md
// 10.18), on its OWN site since 2026-11-09 (owner): https://cast.kvbchurch.org, the
// Cloudflare Pages project kvbc-cast (site/cast-site/), built here into site/dist-cast.
// The presenter's page at its root (the code on the TV is the only way in) and the TV's
// page at /screen/ (KVBC Awana's Cast screen), in the CHURCH's own look (church/: logo,
// self-hosted Jost and Almarai with their OFL licences, church.css), never Awana's kit.
// Both carry the shared rules and the screen share beside them. Unlisted, noindex.
// This site no longer carries a copy: awana.kvbchurch.org/cast/* 301s there (_redirects
// below, site/lib/redirects.js).
const CAST_ORIGIN = 'https://cast.kvbchurch.org';
const CAST_OUT = path.join(ROOT, 'site', 'dist-cast');
rmSync(CAST_OUT, { recursive: true, force: true });
/** The desk's Slides place and slide editor (site/cast/desk/slides/), every file of it. */
const DESK_SLIDES_FILES = ['library.js', 'editor.js', 'inspector.js', 'dialogs.js', 'import.js', 'api.js', 'logic.js', 'draw.js', 'ui.js', 'editor.css'];
{
  const src = path.join(ROOT, 'site', 'cast');
  const out = CAST_OUT;
  mkdirSync(path.join(out, 'shared'), { recursive: true });
  mkdirSync(path.join(out, 'screen'), { recursive: true });
  mkdirSync(path.join(out, 'desk'), { recursive: true });
  for (const f of ['index.html', 'app.js', 'controls.js', 'plan.js', 'logic.js', 'preview.js', 'qr.js', 'present.js', 'pptxcheck.js', 'invite.js']) cpSync(path.join(src, f), path.join(out, f));
  for (const f of ['index.html', 'screen.js', 'slide.js']) cpSync(path.join(src, 'screen', f), path.join(out, 'screen', f));
  // The lobby computer's Cast control (owner 2026-11-09: KVBC Awana's back-of-house window).
  for (const f of ['index.html', 'desk.js']) cpSync(path.join(src, 'desk', f), path.join(out, 'desk', f));
  // Cast slides (KVBC Awana 12): the desk's Slides place and its editor (desk/slides/).
  mkdirSync(path.join(out, 'desk', 'slides'), { recursive: true });
  for (const f of DESK_SLIDES_FILES) cpSync(path.join(src, 'desk', 'slides', f), path.join(out, 'desk', 'slides', f));
  cpSync(path.join(src, 'church'), path.join(out, 'church'), { recursive: true });
  for (const f of ['classroomRemote.js', 'screenShare.js']) cpSync(path.join(ROOT, 'shared', f), path.join(out, 'shared', f));
  // Cast slides (KVBC Awana 12, docs/CAST-SLIDES-FORMAT.md): the deck cleaner beside the
  // pages, and the ONE renderer (slides/render.js, slides.css) the editor, the phone and the
  // TV draw with. demo.html is the renderer's check page (not linked; noindex like all of
  // this site) with its sample deck.
  cpSync(path.join(ROOT, 'shared', 'castSlides.js'), path.join(out, 'shared', 'castSlides.js'));
  mkdirSync(path.join(out, 'slides'), { recursive: true });
  for (const f of ['render.js', 'motion.js', 'slides.css', 'demo.html', 'demo.js', 'sample-deck.json']) cpSync(path.join(src, 'slides', f), path.join(out, 'slides', f));
  // Scripture by reference: the parser, the lookup, the suggestions and the King James
  // text (one file a book, fetched by the page from its own origin; static files, no
  // Function, no request cost). The ESV comes through the Worker (no file here).
  copyBible(path.join(out, 'bible'));
  mkdirSync(path.join(out, 'copyright'), { recursive: true });
  cpSync(path.join(ROOT, 'site', 'copyright', 'index.html'), path.join(out, 'copyright', 'index.html'));
  mkdirSync(path.join(out, 'privacy'), { recursive: true });
  cpSync(path.join(ROOT, 'site', 'privacy', 'index.html'), path.join(out, 'privacy', 'index.html'));
}

// The showcase twins (owner, 2026-10-16: the home page plays a club night on the REAL
// screens). Each is the built page itself with site/showcase/stub.js INLINE as the first
// thing in its <head>, so it can never run without it: storage in memory, a club-night
// clock, a stand-in Worker and live socket the home page feeds, made-up names. The
// screens' code is the same bundle; only the far end differs. Never linked, noindex.
{
  const stub = readFileSync(path.join(ROOT, 'site', 'showcase', 'stub.js'), 'utf8');
  if (/<\/script/i.test(stub)) throw new Error('site/showcase/stub.js may not contain </script');
  const TWINS = [
    ['lobby/index.html', 'lobby/showcase.html', 'lobby'],
    ['lobby/countdown.html', 'lobby/countdown-showcase.html', 'projector'],
    ['lobby/settings.html', 'lobby/settings-showcase.html', 'settings'],
    ['journey/index.html', 'journey/showcase.html', 'journey'],
    ['journey/remote/index.html', 'journey/remote/showcase.html', 'remote'],
    ['checkin/index.html', 'checkin/showcase.html', 'checkin'],
  ];
  for (const [from, to, kind] of TWINS) {
    let html = readFileSync(path.join(OUT, from), 'utf8');
    const head = html.match(/<head[^>]*>/i);
    if (!head) throw new Error(`${from} has no <head> for the showcase stand-in`);
    const inject = `\n<meta name="robots" content="noindex, nofollow">\n<script>window.__SHOWCASE__ = ${JSON.stringify({ kind })};</script>\n<script>\n${stub}</script>\n`;
    // A function, not a string: a $& or $' in the stub would be read as a replacement pattern.
    html = html.replace(head[0], () => head[0] + inject);
    // Journey frames the lobby's twin, never the real lobby.
    if (kind === 'journey') {
      if (!/src="\.\.\/lobby\/"/.test(html)) throw new Error('journey/index.html no longer frames ../lobby/');
      html = html.replace(/src="\.\.\/lobby\/"/, 'src="../lobby/showcase.html"');
    }
    writeFileSync(path.join(OUT, to), html);
  }
}

// The Electron apps' auto-update feeds (site/updates/printer/latest.yml and
// site/updates/lobby/lobby.yml), written by the release workflows. Always
// present, so a missing feed is a 404 rather than a build failure.
mkdirSync(path.join(ROOT, 'site', 'updates'), { recursive: true });
cpSync(path.join(ROOT, 'site', 'updates'), path.join(OUT, 'updates'), { recursive: true });

// The Club Label Printer's release notes, for the settings page's Account & app →
// Release notes (owner, 2026-10-11): printer/changes.md as it is.
mkdirSync(path.join(OUT, 'release-notes'), { recursive: true });
cpSync(path.join(ROOT, 'printer', 'changes.md'), path.join(OUT, 'release-notes', 'printer.md'));

// Pretty addresses, and HTML / JSON never cached at the edge, so a deploy
// and a calendar change reach the screens at once (Cloudflare Pages honours
// _headers; the apps' service workers already go network-first for both).
// Stable download links (the Install Guide, the retired extension's popup, the
// signage's KVBC Awana card): the newest installer each update feed names,
// else the releases page until the first release from this repo
// (site/lib/downloads.js; /download/kvbc-awana and /download/club-label-printer
// are the same app since 9.0.0).
const RELEASES = 'https://github.com/patrick-simpson/kvbcawana/releases';
const readFeed = (feed) => {
  const file = path.join(ROOT, 'site', 'updates', feed);
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
};
writeFileSync(path.join(OUT, '_redirects'), [
  ...downloadRedirects(readFeed, RELEASES),
  // The lobby's and Journey's about pages are sections of the home page now, and
  // the desk check-in is the one check-in page.
  ...pageRedirects(),
  // Cast moved to its own site (owner 2026-11-09): every /cast address, path kept.
  ...castRedirects(),
  // Pages serves foo.html at /foo (and 308s the .html form there).
  // The one settings page for every screen (ROADMAP.md#settings-page).
  '/settings /lobby/settings 302',
  '/settings/ /lobby/settings 302',
  '',
].join('\n'));
// The whole site stays out of search engines (owner, 2026-10-16): robots.txt asks
// every crawler to keep out, and every response says noindex, nofollow, so a page
// reached some other way is still never listed.
writeFileSync(path.join(OUT, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
// The TV pages that hold the session and show what strangers put up get a policy
// that names every script they may run (site/lib/securityHeaders.js), with each
// inline script of their built pages allowed by its fingerprint.
const sha256b64 = (text) => createHash('sha256').update(text, 'utf8').digest('base64');
const builtPages = (dir) => readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith('.html')).map((f) => path.join(dir, String(f)));
const tvPolicy = (dir, facebook) => tvPagePolicy({
  origin: ORIGIN,
  facebook,
  scriptHashes: [...new Set(builtPages(dir).flatMap((f) => inlineScriptHashes(readFileSync(f, 'utf8'), sha256b64)))],
});
const CLASSROOM_CSP = tvPolicy(path.join(OUT, 'classroom'), false);
const TOOL_CSP = toolPagePolicy({ origin: ORIGIN });
const GRANDPRIX_CSP = publicPagePolicy({ origin: ORIGIN });
// The privacy policy: no script at all, its one stylesheet by fingerprint (both sites).
const PRIVACY_CSP = staticPagePolicy({ styleHashes: inlineStyleHashes(readFileSync(path.join(ROOT, 'site', 'privacy', 'index.html'), 'utf8'), sha256b64) });
// A page's inline scripts, allowed by their fingerprints (SITE-SEC-05).
const pageHashes = (dir) => [...new Set(builtPages(dir).flatMap((f) => inlineScriptHashes(readFileSync(f, 'utf8'), sha256b64)))];
// The print tool draws its preview as an unsandboxed srcdoc frame, which the page's policy
// governs too: that letter's one fit script is the same text for every letter, so its
// fingerprint is taken from a sample (a test loads the page and watches it run).
const letterFitHashes = inlineScriptHashes(letterHtml(parseLetter('Title' + String.fromCharCode(10, 10) + 'Words'), { kitUrl: '/lobby/shared/brand', svgs: Object.fromEntries(Object.keys(LETTERHEAD_SVGS).map((k) => [k, ''])) }), sha256b64);
if (letterFitHashes.length !== 1) throw new Error('the letterhead preview must have exactly one inline script');
const PRINT_CSP = appPagePolicy({ origin: ORIGIN, frames: true, scriptHashes: [...pageHashes(path.join(OUT, 'tools', 'print')), ...letterFitHashes] });
// The check-in page (/checkin/*, its Trek/Journey twin /checkin/ym/ and the home page's showcase copy):
// one inline script a page, each allowed by its fingerprint; the page's own modules load from this origin.
const CHECKIN_CSP = appPagePolicy({ origin: ORIGIN, scriptHashes: pageHashes(path.join(OUT, 'checkin')) });
const HANDBOOK_FORM_CSP = appPagePolicy({ origin: ORIGIN, scriptHashes: pageHashes(path.join(OUT, 'tools', 'handbook-form')) });
// Send to a TV (owner 2026-12-09): the TV page runs only this site's scripts (and its inline
// ones by fingerprint, none today); the phone page may also load Google's Cast sender (gstatic).
const TV_CSP = appPagePolicy({ origin: ORIGIN, scriptHashes: [...new Set([path.join(OUT, 'tv', 'index.html')].flatMap((f) => inlineScriptHashes(readFileSync(f, 'utf8'), sha256b64)))] });
const TV_SEND_CSP = tvSendPolicy({ origin: ORIGIN, scriptHashes: pageHashes(path.join(OUT, 'tv', 'send')) });
writeFileSync(path.join(OUT, '_headers'), [
  '/*',
  '  X-Robots-Tag: noindex, nofollow',
  // Security (2026-11-09): browsers never guess a file's type (a picture can never
  // run as a script); other sites see only our origin, never a page's address
  // (a code or #fragment never leaves); and no other site may frame any page
  // (Journey, the classroom and the home page's showcase twins frame only this
  // site's own pages). Pages joins a header named twice with a comma, so a path
  // below that adds its own Content-Security-Policy gets both policies, and a
  // browser enforces each (site/lib/securityHeaders.js).
  ...SITE_HEADERS,
  ...HTTPS_HEADERS,
  // Vite names every built asset by its content hash (main-DVTDSuLn.js), so a
  // changed file is a new URL and the old one can be kept for good. Pages'
  // default for them was max-age=0: every TV revalidated every script and
  // font on every load. Journey's files are not hashed (they carry ?v=) and
  // keep the default.
  '/assets/*',
  '  Cache-Control: public, max-age=31536000, immutable',
  '/lobby/assets/*',
  '  Cache-Control: public, max-age=31536000, immutable',
  '/*.html',
  '  Cache-Control: no-cache',
  '/*.json',
  '  Cache-Control: no-cache',
  '/',
  '  Cache-Control: no-cache',
  '/lobby/',
  '  Cache-Control: no-cache',
  '/journey/',
  '  Cache-Control: no-cache',
  // The downstairs classroom (classroom/public): always the newest page, never in a search engine.
  '/classroom/*',
  '  Cache-Control: no-cache',
  '  X-Robots-Tag: noindex, nofollow',
  `  Content-Security-Policy: ${CLASSROOM_CSP}`,
  // The phone remote (journey/public/remote/, owner 2026-10-13): always the newest page, never in a search engine.
  '/journey/remote/*',
  '  Cache-Control: no-cache',
  '  X-Robots-Tag: noindex, nofollow',
  '/checkin/*',
  '  Cache-Control: no-cache',
  `  Content-Security-Policy: ${CHECKIN_CSP}`,
  '/links*',
  '  Cache-Control: no-cache',
  '  X-Robots-Tag: noindex, nofollow',
  '/logo*',
  '  Cache-Control: no-cache',
  '  X-Robots-Tag: noindex, nofollow',
  // The Grand Prix sign-up (owner 2026-12-11): a PUBLIC page that seals names in the browser.
  // This site's scripts only, no inline script, no outside file; no referrer at all, and the
  // browser's camera, microphone and location are off.
  // Its files are no-cache one by one (not '/grandprix/*'), so the share pictures below can be
  // kept for good: Pages JOINS a header two rules set, and "no-cache, max-age=..." means no-cache.
  '/grandprix/*',
  `  Content-Security-Policy: ${GRANDPRIX_CSP}`,
  '  Referrer-Policy: no-referrer',
  '  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()',
  ...['/grandprix/', '/grandprix/faq/', '/grandprix/not-me/', '/grandprix/not-me/*.js', '/grandprix/*.js', '/grandprix/*.css', '/grandprix/*.svg', '/grandprix/fonts/*', '/grandprix/sheet/*']
    .flatMap((p) => [p, '  Cache-Control: no-cache']),
  // The share pictures (site/grandprix/share.mjs): a changed picture gets a new file name.
  '/grandprix/share/*',
  '  Cache-Control: public, max-age=31536000, immutable',
  '/privacy/*',
  '  Cache-Control: no-cache',
  `  Content-Security-Policy: ${PRIVACY_CSP}`,
  '/tools/*',
  '  Cache-Control: no-cache',
  '  X-Robots-Tag: noindex, nofollow',
  // The pages with a sign-in that only the owner and the directors use: only this site's
  // own scripts may run on them (site/lib/securityHeaders.js toolPagePolicy).
  '/tools/email/*',
  `  Content-Security-Policy: ${TOOL_CSP}`,
  '/tools/shares/*',
  `  Content-Security-Policy: ${TOOL_CSP}`,
  '/tools/photos/*',
  `  Content-Security-Policy: ${TOOL_CSP}`,
  '/tools/store/*',
  `  Content-Security-Policy: ${TOOL_CSP}`,
  '/tools/print/*',
  `  Content-Security-Policy: ${PRINT_CSP}`,
  '/tools/handbook-form/*',
  `  Content-Security-Policy: ${HANDBOOK_FORM_CSP}`,
  // Send to a TV (owner 2026-12-09): always the newest pages, never in a search engine. The TV
  // page holds the session it collects: this site's scripts only (appPagePolicy) (no frame-ancestors problem
  // on a Chromecast: DashCast's force: true opens it as the top page, never in a frame). The
  // phone page may also load Google's Cast sender. Exact paths, so the two never both apply.
  '/tv/*',
  '  Cache-Control: no-cache',
  '  X-Robots-Tag: noindex, nofollow',
  '/tv/',
  `  Content-Security-Policy: ${TV_CSP}`,
  '/tv/index.html',
  `  Content-Security-Policy: ${TV_CSP}`,
  '/tv/send/',
  `  Content-Security-Policy: ${TV_SEND_CSP}`,
  '/tv/send/index.html',
  `  Content-Security-Policy: ${TV_SEND_CSP}`,
  // The old home page, kept unlisted (owner, 2026-10-16): never in a search engine.
  '/classic*',
  '  Cache-Control: no-cache',
  '  X-Robots-Tag: noindex, nofollow',
  // The home page's showcase twins (site/showcase/stub.js): never in a search engine.
  '/*showcase.html',
  '  Cache-Control: no-cache',
  '  X-Robots-Tag: noindex, nofollow',
  '/updates/*',
  '  Cache-Control: no-cache',
  '/release-notes/*',
  '  Content-Type: text/markdown; charset=utf-8',
  '  Cache-Control: no-cache',
  '',
].join('\n'));

// Videos are never uploaded to Pages, whose static files ignore Range requests
// (measured 2026-10-03: every request answered 200 with the whole file), so a
// <video> could not seek or resume mid-lesson (and Safari will not play one at
// all). Functions stream them instead, on this origin, with Range passed through
// (site/lib/largeFiles.js says which, site/lib/proxyLarge.js how):
//   /journey/videos/<file>.mp4  the picker's lesson videos, from the
//                               journey-videos-v2 release (pi-encode.mjs keeps
//                               every one under 25 MiB; functions/journey);
//   /journey/current-lesson-video.mp4  this week's lesson, the asset of that
//                               name on the same release (the nightly bot
//                               replaces it; never in the tree, and a stray
//                               local copy is dropped from the upload);
//   any other journey/public video, the home page's film under /reel/
//   (printer/public/reel, functions/reel), and any file over Pages' 25 MiB
//   limit, from GitHub's copy of THIS commit, so it always matches the files
//   deployed beside it.
// Only files committed under those folders can be served that way; anything
// else that big is a build output, and fails the build rather than the deploy.
const REPO = process.env.GITHUB_REPOSITORY || 'patrick-simpson/kvbcawana';
const VIDEO_PREFIXES = { '/journey/videos/': releaseBase(REPO) };
const largeFiles = releaseFiles(REPO);
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
  d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]);
for (const file of walk(OUT)) {
  const sitePath = '/' + path.relative(OUT, file).split(path.sep).join('/');
  if (Object.prototype.hasOwnProperty.call(RELEASE_FILES, sitePath)) { rmSync(file); continue; }
  if (!mustStream(sitePath, statSync(file).size)) continue;
  const repoPath = repoPathFor(sitePath);
  if (!repoPath) throw new Error(`${sitePath} is a video or over 25 MiB, and only files committed under ${Object.values(REPO_FOLDERS).join(' or ')} can be served from the repo`);
  if (!existsSync(path.join(ROOT, repoPath))) throw new Error(`${sitePath} is a video or over 25 MiB and is not a file in the repo (${repoPath})`);
  largeFiles[sitePath] = `https://raw.githubusercontent.com/${REPO}/${BUILD_ID}/${repoPath}`;
  rmSync(file);
  console.log(`  ${sitePath} (${(statSync(path.join(ROOT, repoPath)).size / 1048576).toFixed(1)} MiB): streamed from the repo, not uploaded`);
}
// Pages invokes a Function for every request under a folder that has one
// (functions/journey, functions/api) unless _routes.json says otherwise, so
// without it every static Journey request (the page, its scripts, the brand
// kit, schedule.json) went through the Function and fell through to the file:
// an invocation counted against the daily quota and a hop added to every
// kiosk request, for nothing. Only the paths a Function actually answers are routed to
// one: the sync Worker under /api, the lesson videos, and the large files
// streamed from the repo. Everything else is a plain static file.
writeFileSync(path.join(OUT, '_routes.json'), `${JSON.stringify({
  version: 1,
  include: ['/api', '/api/*', ...Object.keys(VIDEO_PREFIXES).map((p) => `${p}*`), ...Object.keys(largeFiles).sort()],
  exclude: [],
}, null, 2)}\n`);
writeFileSync(path.join(ROOT, 'site', 'lib', 'large-files.generated.js'),
  `// Written by site/build.mjs for build ${BUILD_ID}; not committed.\nexport const LARGE_FILES = ${JSON.stringify(largeFiles, null, 2)};\nexport const LARGE_PREFIXES = ${JSON.stringify(VIDEO_PREFIXES, null, 2)};\n`);

// Cast's own site (owner 2026-11-09): https://cast.kvbchurch.org, the Cloudflare Pages
// project kvbc-cast (site/cast-site/, which holds its wrangler.toml and its one Function,
// /api through the SYNC binding, like this site's). The Cast files built above sit at its
// ROOT: the presenter page at /, the TV page at /screen/, church/ and shared/ beside
// them (their paths are relative). Its own _headers
// (noindex, the security headers, the TV policy on /screen/* with the copy's own
// inline-script fingerprints and Cast's origin), robots.txt, and a _routes.json that lets
// only /api invoke the Function, so its static files cost no requests.
writeFileSync(path.join(CAST_OUT, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
// Cast slides (KVBC Awana 12) on the TV: a slide's YouTube video shows YouTube's still under
// its player (i.ytimg.com, pictures only); a slide's own pictures and video files are read
// with the session into blob: URLs, which img-src and media-src already allow.
const CAST_TV_CSP = tvPagePolicy({
  origin: CAST_ORIGIN,
  facebook: true,
  images: ['https://i.ytimg.com'],
  scriptHashes: [...new Set(builtPages(path.join(CAST_OUT, 'screen')).flatMap((f) => inlineScriptHashes(readFileSync(f, 'utf8'), sha256b64)))],
});
// The desk (/desk/, KVBC Awana's "Cast control" window) holds the computer's sign-in too:
// the same script-limiting policy, with YouTube's search thumbnails as pictures and no
// Facebook player (the desk plays nothing itself).
const CAST_DESK_CSP = tvPagePolicy({
  origin: CAST_ORIGIN,
  images: ['https://i.ytimg.com'],
  scriptHashes: [...new Set(builtPages(path.join(CAST_OUT, 'desk')).flatMap((f) => inlineScriptHashes(readFileSync(f, 'utf8'), sha256b64)))],
});
// The presenter's page (/) and the renderer's check page (/slides/*): this site's scripts and
// pdf.js / qrcode from cdnjs only, never inline (CAST-SEC-04; both pages are free of inline script).
const CAST_PRESENTER_CSP = presenterPagePolicy({ origin: CAST_ORIGIN });
writeFileSync(path.join(CAST_OUT, '_headers'), [
  '/*',
  '  X-Robots-Tag: noindex, nofollow',
  ...SITE_HEADERS,
  ...HTTPS_HEADERS,
  '/*.html',
  '  Cache-Control: no-cache',
  '/',
  '  Cache-Control: no-cache',
  `  Content-Security-Policy: ${CAST_PRESENTER_CSP}`,
  '/slides/*',
  `  Content-Security-Policy: ${CAST_PRESENTER_CSP}`,
  '/screen/*',
  '  Cache-Control: no-cache',
  `  Content-Security-Policy: ${CAST_TV_CSP}`,
  '/desk/*',
  '  Cache-Control: no-cache',
  `  Content-Security-Policy: ${CAST_DESK_CSP}`,
  '/privacy/*',
  '  Cache-Control: no-cache',
  `  Content-Security-Policy: ${PRIVACY_CSP}`,
  // The church fonts and the King James books (CAST-PERF-01): their names never carry a
  // content hash, so they are not cached for good. A day, then the browser asks again.
  '/church/fonts/*',
  '  Cache-Control: public, max-age=86400',
  '/bible/kjv/*',
  '  Cache-Control: public, max-age=86400',
  '',
].join('\n'));
// An old link typed onto the new host (cast.kvbchurch.org/cast/...) lands on the page it meant.
// Absolute targets (SITE-SEC-01): a relative /:splat would let /cast//evil.example become an
// open redirect to another host. CAST_ORIGIN is this site's own origin.
writeFileSync(path.join(CAST_OUT, '_redirects'), [`/cast ${CAST_ORIGIN}/ 301`, `/cast/* ${CAST_ORIGIN}/:splat 301`, ''].join('\n'));
writeFileSync(path.join(CAST_OUT, '_routes.json'), `${JSON.stringify({ version: 1, include: ['/api', '/api/*'], exclude: [] }, null, 2)}\n`);
for (const must of ['index.html', 'app.js', 'controls.js', 'plan.js', 'logic.js', 'preview.js', 'qr.js', 'present.js', 'pptxcheck.js', 'invite.js', 'shared/classroomRemote.js', 'shared/screenShare.js', 'shared/castSlides.js', 'slides/render.js', 'slides/motion.js', 'slides/slides.css', 'slides/demo.html', 'screen/index.html', 'screen/screen.js', 'screen/slide.js', 'desk/index.html', 'desk/desk.js', ...DESK_SLIDES_FILES.map((f) => `desk/slides/${f}`), 'church/church.css', 'church/kvbc-logo.png', 'church/kvbc-logo-white.png', 'church/fonts/Jost-Variable.ttf', 'bible/reference.js', 'bible/lookup.js', 'bible/autocomplete.js', 'bible/kjv/index.json', 'bible/kjv/43-john.json', 'copyright/index.html', 'privacy/index.html', '_headers', '_routes.json', '_redirects', 'robots.txt']) {
  if (!existsSync(path.join(CAST_OUT, must))) throw new Error(`the Cast site build is missing ${must}`);
}

for (const must of ['index.html', 'lobby/index.html', 'lobby/countdown.html', 'lobby/settings.html', 'lobby/projector-remote.html', 'lobby/scoreboard.html', 'journey/index.html', 'journey/remote/index.html', 'classroom/index.html', 'classroom/version.json', 'classroom/src/logic.js', 'classroom/src/stage.js', 'classroom/src/shared/classroomRemote.js', 'classroom/src/shared/screenShare.js', 'classroom/remote/index.html', 'classroom/remote/remote.js', 'classroom/bible/lookup.js', 'classroom/bible/kjv/43-john.json', 'journey/remote/remote.js', 'journey/bible/lookup.js', 'journey/bible/kjv/43-john.json', 'journey/src/shared/journeyRemote.js', 'lobby/shared/sync.json', 'checkin/index.html', 'checkin/ym/index.html', 'checkin/desk-transport.js', 'checkin/cloud-crypto.js', 'checkin/clubs.js', 'checkin/brand/fonts.css', 'links/index.html', 'tv/index.html', 'tv/app.js', 'tv/logic.js', 'tv/send/index.html', 'tv/send/app.js', 'tv/send/logic.js', 'tv/shared/sendToTv.js', 'tv/shared/sync-protocol.js', 'tv/shared/cloud-crypto.js', 'tv/church/church.css', 'tv/church/kvbc-logo-white.png', 'tv/church/fonts/Jost-Variable.ttf', 'classroom/src/shared/sendToTvButton.js', 'journey/src/shared/sendToTvButton.js', 'copyright/index.html', 'privacy/index.html', 'logo/index.html', 'grandprix/index.html', 'grandprix/app.js', 'grandprix/logic.js', 'grandprix/motion.js', 'grandprix/faq.js', 'grandprix/gp.css', 'grandprix/faq/index.html', 'grandprix/not-me/index.html', 'grandprix/not-me/notme.js', 'grandprix/not-me/notme-logic.js', 'grandprix/share/grand-prix-2027-family-1200x630.jpg', 'grandprix/share/grand-prix-2027-family-1200x1200.jpg', 'grandprix/fonts/figtree.woff2', 'grandprix/shared/grandPrix.js', 'grandprix/shared/grandPrixCrypto.js', 'grandprix/shared/cloud-crypto.js', 'grandprix/shared/gpHousehold.js', 'grandprix/shared/nicknames.js', 'grandprix/shared/raceSheet.js', 'grandprix/sheet/pdf-lib.min.js', 'grandprix/sheet/fontkit.umd.min.js', 'grandprix/sheet/qrcode.js', 'grandprix/sheet/Figtree-Black.ttf', 'tools/handbook-form/index.html', 'tools/print/index.html', 'tools/email/index.html', 'tools/email/app.js', 'tools/email/logic.js', 'tools/email/mailhtml.js', 'tools/email/art/awana.png', 'tools/email/art/tnt.png', 'tools/email/shared/sync-protocol.js', 'tools/shares/index.html', 'tools/shares/app.js', 'tools/shares/shared/cloud-crypto.js', 'tools/store/index.html', 'tools/store/app.js', 'tools/store/logic.js', 'tools/store/shared/sync-protocol.js', 'tools/photos/index.html', 'tools/photos/app.js', 'tools/photos/logic.js', 'tools/photos/shared/sync-protocol.js', 'tools/photos/shared/cloud-crypto.js', 'tools/print/shared/letterhead.js', 'tools/tally/index.html', 'presentation/index.html', 'presentation/app.js', 'presentation/shared/cloud-crypto.js', 'classic.html', 'robots.txt', 'lobby/showcase.html', 'lobby/countdown-showcase.html', 'lobby/settings-showcase.html', 'journey/showcase.html', 'journey/remote/showcase.html', 'checkin/showcase.html']) {
  if (!existsSync(path.join(OUT, must))) throw new Error(`site build is missing ${must}`);
}
console.log(`\n✓ site/dist built for ${ORIGIN} (build ${BUILD_ID.slice(0, 7)})`);
