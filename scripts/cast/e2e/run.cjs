// Cast slides, end to end (KVBC Awana 12): the REAL Worker (wrangler dev, a local Durable
// Object), the REAL Cast site (site/dist-cast, its own _headers) on its real origin, the
// REAL Cast preload with the REAL import / PowerPoint modules behind it, and the three
// pages (the TV, the Cast control desk, a phone) signed in and driven together.
// See README.md. Run from the repo root:
//   <electron> scripts/cast/e2e/run.cjs [--shots <dir>] [--only a,b,...] [--keep]
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const arg = (name, dflt) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : dflt; };
const SITE_PORT = Number(process.env.CAST_E2E_SITE_PORT || 18443);
const WORKER_PORT = Number(process.env.CAST_E2E_WORKER_PORT || 18787);

// Before ready: cast.kvbchurch.org is THIS computer (and only that name), no sound ever.
app.commandLine.appendSwitch('host-resolver-rules', `MAP cast.kvbchurch.org 127.0.0.1:${SITE_PORT}`);
app.commandLine.appendSwitch('mute-audio');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.on('window-all-closed', () => { /* the run decides when to quit */ });

const { startWorker, signIn, caller, REPO } = require('./lib/worker.cjs');
const { startSite } = require('./lib/server.cjs');
const { createHost } = require('./lib/host.cjs');
const drive = require('./lib/drive.cjs');
const flow = require('./flow.cjs');

const TMP = path.join(os.tmpdir(), 'kvbc-cast-e2e');
const SHOTS = path.resolve(arg('--shots', process.env.CAST_E2E_SHOTS || path.join(TMP, 'shots')));
const ONLY = (arg('--only', '') || '').split(',').filter(Boolean);
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}]`, ...a);

app.whenReady().then(async () => {
  let worker = null;
  let site = null;
  let code = 1;
  try {
    fs.mkdirSync(SHOTS, { recursive: true });
    const dist = path.join(REPO, 'site', 'dist-cast');
    if (!fs.existsSync(path.join(dist, 'desk', 'slides', 'editor.js'))) throw new Error('site/dist-cast is not built: cd site && node build.mjs');
    const fixtures = path.join(TMP, 'fixtures');
    flow.makeFixtures(fixtures, log);
    worker = await startWorker({ port: WORKER_PORT, dir: path.join(TMP, 'worker-state'), log });
    site = await startSite({ root: dist, port: SITE_PORT, worker: worker.base, certDir: path.join(TMP, 'cert'), fixtures, log });
    const session = await signIn(worker.base);
    log('signed in (a church session for this computer)');
    const host = createHost({ session: () => session, workerBase: worker.base, log });
    const blocked = [];
    drive.partition('cast-e2e', blocked);
    drive.partition('cast-e2e-phone', blocked);
    const ctx = { log, drive, host, site, worker, api: caller(worker.base, session), shots: SHOTS, fixtures, errors: [], blocked, results: [], only: ONLY };
    await flow.run(ctx);
    const bad = ctx.results.filter((r) => !r.ok);
    log('');
    log('RESULTS');
    for (const r of ctx.results) log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.detail ? ` — ${r.detail}` : ''}`);
    if (blocked.length) log('requests to the church\'s real services were BLOCKED:', blocked.slice(0, 10));
    log(`${ctx.results.length - bad.length} of ${ctx.results.length} checks passed; screenshots in ${SHOTS}`);
    fs.writeFileSync(path.join(SHOTS, 'results.json'), JSON.stringify({ results: ctx.results, errors: ctx.errors, blocked }, null, 2));
    code = bad.length ? 1 : 0;
  } catch (e) {
    log('HARNESS FAILED:', e && e.stack ? e.stack : e);
  } finally {
    if (site) site.close();
    if (worker && !process.argv.includes('--keep')) worker.stop();
    app.exit(code);
  }
});
