#!/usr/bin/env node
// The family's shared files, kept once and copied where each screen needs them.
//
//   the brand kit   canonical shared/brand/       -> journey/public/brand/,
//                                                          printer/print-server/public/brand/
//   sync modules    canonical shared/sync-protocol.js and cloud-crypto.js
//                                                       -> journey/public/src/shared/ (the kiosk's
//                                                          passphrase v2 sign-in imports them, byte for byte)
//   club nights     canonical shared/clubNight.js -> journey/public/src/shared/ (the kiosk's
//                                                          Trek small group card asks it, byte for byte)
//   phone remote    canonical shared/journeyRemote.js -> journey/public/src/shared/ (the phone
//                                                          remote page cleans the Worker's answers with it)
//   club gaps       canonical shared/transitionGap.js -> journey/public/src/shared/ (the kiosk's
//                                                          black gaps and gap welcomes, byte for byte)
//   the classroom   the brand kit -> classroom/public/brand/, clubNight.js, transitionGap.js,
//                   classroomRemote.js, sync-protocol.js and cloud-crypto.js -> classroom/public/src/shared/
//                   (the downstairs classroom screen, owner 2026-10-17: its schedule asks the rule;
//                   the Sparks remote, 2026-10-18: its rules and its passphrase sign-in)
//   send to a TV    canonical shared/sendToTvButton.js -> journey/ and classroom/public/src/shared/
//                   (the phone-only "Send to a TV" button, owner 2026-12-09)
//   joyful moves    canonical shared/joy.js -> journey/ and classroom/public/src/shared/
//                   (how things move and one thing at a time, owner 2026-12-23: docs/rules/joy.md;
//                   the check-in page gets it from site/checkin/checkin-page.mjs, not from here)
//
//   committed copies  the CommonJS copies of shared/*.js the Windows app ships
//                     (printer/print-server/*.js and the display's clubNight.js; table in
//                     scripts/shared-copies.mjs). Unlike the rest these ARE committed (the
//                     installer is built from the repo): the printer run rewrites any that
//                     drifted, and CI fails when a run changed a committed file.
//
// This is the ONE command for every copy (it replaced gen-sync-protocol.mjs and
// gen-cloud-crypto.mjs, 2026-10-16): change a canonical file, run it, commit.
//
// (family.css is no longer copied: the site bundles printer/styles/family.css
// itself, and no lobby or Journey file loads it.)
//
// The copies are build output: gitignored, never edited, never committed. Each
// screen still holds a FULL local copy at runtime (the Journey kiosk, the print
// server and the Windows installer work offline; nothing fetches another app's
// files), because every build that serves or packages an app runs this first:
//
//   node scripts/family-assets.mjs <journey|classroom|printer|all>   copy (writes only what differs)
//   node scripts/family-assets.mjs --check [app ...]       verify the copies exist and match
//
// wired into each app's npm scripts (pretest, prestart), into site/build.mjs and
// into release-app.yml. Canonical files change in place; the copies follow on
// the next run.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { drift as sharedDrift, writeCopies as writeSharedCopies } from './shared-copies.mjs';

export const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const KIT = 'shared/brand';
// ES modules the Journey kiosk loads: at sign-in (public/src/sync.js), and the
// club-night rule its Trek small group card follows (src/schedule/25-trek.js);
// and the phone remote's rules (public/remote/, which also signs in with the first two);
// and the club transition gap (src/schedule/29-transition-gap.js, owner 2026-10-17);
// and the joyful moves (docs/rules/joy.md, owner 2026-12-23).
export const JOURNEY_MODULES = ['sync-protocol.js', 'cloud-crypto.js', 'clubNight.js', 'journeyRemote.js', 'transitionGap.js', 'shareBanner.js', 'sendToTvButton.js', 'joy.js'];
// What each app holds a copy of. Paths are repo-relative.
export const COPIES = {
  journey: { kit: 'journey/public/brand', modules: 'journey/public/src/shared' },
  classroom: { kit: 'classroom/public/brand', modules: 'classroom/public/src/shared', moduleList: ['clubNight.js', 'transitionGap.js', 'classroomRemote.js', 'sync-protocol.js', 'cloud-crypto.js', 'screenShare.js', 'shareBanner.js', 'sendToTvButton.js', 'joy.js'] },
  printer: { kit: 'printer/print-server/public/brand', committed: true },
};

const abs = (p) => path.join(ROOT, p);

/* Every file under dir, as sorted forward-slash paths relative to it. */
export function listFiles(dir) {
  const out = [];
  const walk = (rel) => {
    for (const name of readdirSync(path.join(dir, rel)).sort()) {
      const child = rel ? `${rel}/${name}` : name;
      if (statSync(path.join(dir, child)).isDirectory()) walk(child);
      else out.push(child);
    }
  };
  walk('');
  return out;
}

const sameBytes = (a, b) => existsSync(b) && readFileSync(a).equals(readFileSync(b));

function syncTree(from, to) {
  const want = listFiles(from);
  const have = existsSync(to) ? listFiles(to) : [];
  let changed = 0;
  for (const rel of have) {
    if (!want.includes(rel)) { rmSync(path.join(to, rel)); changed += 1; }
  }
  for (const rel of want) {
    const dest = path.join(to, rel);
    if (sameBytes(path.join(from, rel), dest)) continue;
    mkdirSync(path.dirname(dest), { recursive: true });
    copyFileSync(path.join(from, rel), dest);
    changed += 1;
  }
  return changed;
}

/* The .js files in an app's gitignored modules folder that the table no longer generates (a master
   removed or renamed, so its old copy lingers). Only that folder, only .js files, only names the
   table does not list. */
function staleModules(app) {
  const c = COPIES[app];
  if (!c?.modules || !existsSync(abs(c.modules))) return [];
  const listed = new Set(c.moduleList || JOURNEY_MODULES);
  return readdirSync(abs(c.modules)).filter((n) => n.endsWith('.js') && !listed.has(n) && statSync(path.join(abs(c.modules), n)).isFile()).map((n) => `${c.modules}/${n}`);
}

function pairs(apps) {
  const out = [];
  for (const app of apps) {
    const c = COPIES[app];
    if (!c) throw new Error(`family-assets: unknown app "${app}" (journey, classroom, printer or all)`);
    if (c.kit) out.push({ kind: 'dir', from: KIT, to: c.kit });
    if (c.modules) for (const name of c.moduleList || JOURNEY_MODULES) out.push({ kind: 'file', from: `shared/${name}`, to: `${c.modules}/${name}` });
  }
  return out;
}

/* Copy the shared files into the given apps; returns how many files changed. */
export function copyAssets(apps) {
  let changed = 0;
  if (apps.some((app) => COPIES[app]?.committed)) changed += writeSharedCopies();
  for (const app of apps) {
    for (const rel of staleModules(app)) { rmSync(abs(rel)); changed += 1; }
  }
  for (const p of pairs(apps)) {
    if (!existsSync(abs(p.from))) throw new Error(`family-assets: the canonical ${p.from} is missing`);
    if (p.kind === 'dir') {
      if (!existsSync(path.join(abs(p.from), 'tokens.css'))) throw new Error(`family-assets: ${p.from} is not the brand kit (no tokens.css)`);
      changed += syncTree(abs(p.from), abs(p.to));
    } else if (!sameBytes(abs(p.from), abs(p.to))) {
      mkdirSync(path.dirname(abs(p.to)), { recursive: true });
      copyFileSync(abs(p.from), abs(p.to));
      changed += 1;
    }
  }
  return changed;
}

/* Problems with the copies (empty when every one exists and matches), as lines. */
export function checkAssets(apps) {
  const problems = [];
  if (apps.some((app) => COPIES[app]?.committed)) {
    for (const d of sharedDrift()) problems.push(`${d.dest} differs from what ${d.src} generates: run node scripts/family-assets.mjs`);
  }
  for (const app of apps) {
    for (const rel of staleModules(app)) problems.push(`${rel} is a stale copy (the table no longer generates it; its master was removed or renamed): run node scripts/family-assets.mjs`);
  }
  for (const p of pairs(apps)) {
    if (p.kind === 'file') {
      if (!existsSync(abs(p.to))) problems.push(`${p.to} is missing: run node scripts/family-assets.mjs`);
      else if (!sameBytes(abs(p.from), abs(p.to))) problems.push(`${p.to} differs from ${p.from}: run node scripts/family-assets.mjs`);
      continue;
    }
    if (!existsSync(abs(p.to))) { problems.push(`${p.to}/ is missing: run node scripts/family-assets.mjs`); continue; }
    const want = listFiles(abs(p.from));
    const have = listFiles(abs(p.to));
    for (const rel of want) {
      if (!have.includes(rel)) problems.push(`${p.to}/${rel} is missing`);
      else if (!sameBytes(path.join(abs(p.from), rel), path.join(abs(p.to), rel))) problems.push(`${p.to}/${rel} differs from ${p.from}/${rel}`);
    }
    for (const rel of have) if (!want.includes(rel)) problems.push(`${p.to}/${rel} is not in the kit ${p.from}/`);
  }
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  let apps = args.filter((a) => !a.startsWith('--'));
  if (!apps.length || apps.includes('all')) apps = Object.keys(COPIES);
  try {
    if (check) {
      const problems = checkAssets(apps);
      if (problems.length) {
        console.error(`✗ ${problems.length} problem(s) with the generated copies:\n  ${problems.join('\n  ')}`);
        process.exit(1);
      }
      console.log(`✓ the brand kit and shared module copies exist and match their canonical files (${apps.join(', ')})`);
    } else {
      const n = copyAssets(apps);
      if (n) console.log(`family-assets: ${n} file(s) updated for ${apps.join(', ')}`);
    }
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
