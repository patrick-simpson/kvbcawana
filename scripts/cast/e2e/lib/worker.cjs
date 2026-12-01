// The REAL sync Worker for the click-through: `wrangler dev --local` (workerd, a local
// Durable Object store in a fresh folder), and a sign-in minted against it the way every
// client signs in (passphrase v2: GET /v1/auth/params, the key derived here with the
// family's own shared/cloud-crypto.js, POST /v1/login).
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const REPO = path.resolve(__dirname, '..', '..', '..', '..');
const PASSPHRASE = 'e2e-passphrase';

/** Start wrangler dev; resolves { base, stop } once it answers. */
async function startWorker({ port = 8787, dir, log = () => {} }) {
  const bin = path.join(REPO, 'worker', 'node_modules', 'wrangler', 'bin', 'wrangler.js');
  if (!fs.existsSync(bin)) throw new Error('worker/node_modules has no wrangler: run npm ci in worker/ (or junction its node_modules)');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const vars = {
    INITIAL_PASSPHRASE: PASSPHRASE,
    // Nothing that reaches TwoTimTwo, GitHub, Microsoft or a print station.
    CLOUD_CHECKIN: 'off', CLOUD_PRINT: 'off', SINGLE_PUBLISHER: 'off', YM_CHECKOUT: 'off',
  };
  const args = [bin, 'dev', '--local', '--port', String(port), '--ip', '127.0.0.1', '--persist-to', dir, '--show-interactive-dev-session=false'];
  for (const [k, v] of Object.entries(vars)) args.push('--var', `${k}:${v}`);
  const out = fs.openSync(path.join(dir, '..', 'wrangler.log'), 'w');
  const child = spawn('node', args, { cwd: path.join(REPO, 'worker'), stdio: ['ignore', out, out], windowsHide: true, env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' } });
  const base = `http://127.0.0.1:${port}`;
  const stop = () => {
    if (child.exitCode !== null) return;
    try {
      if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      else child.kill('SIGTERM');
    } catch { /* gone */ }
  };
  for (let i = 0; i < 120; i += 1) {
    if (child.exitCode !== null) throw new Error(`wrangler dev ended (${child.exitCode}); see ${path.join(dir, '..', 'wrangler.log')}`);
    try {
      const r = await fetch(`${base}/v1/auth/params`);
      if (r.status === 200) { log('worker: wrangler dev answers on', base); return { base, stop, child }; }
    } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  stop();
  throw new Error('wrangler dev did not answer in 60 s');
}

/** A church sign-in (the session string a page keeps as awanaSyncSession.v1). */
async function signIn(base) {
  const { deriveAuthKey } = await import(pathToFileURL(path.join(REPO, 'shared', 'cloud-crypto.js')).href);
  const params = await (await fetch(`${base}/v1/auth/params`)).json();
  const authKey = await deriveAuthKey(PASSPHRASE, params.salt, params.iter);
  const body = params.upgrade ? { passphrase: PASSPHRASE, authKey } : { authKey };
  const r = await fetch(`${base}/v1/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (r.status !== 200 || !j.session) throw new Error(`sign-in failed ${r.status} ${JSON.stringify(j)}`);
  return j.session;
}

/** A call to the Worker as this computer (the harness's own checks; never a page's). */
function caller(base, session) {
  return async (method, p, body) => {
    const r = await fetch(`${base}${p}`, {
      method,
      headers: { Authorization: `Bearer ${session}`, 'Content-Type': 'application/json', Origin: 'https://cast.kvbchurch.org' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let j = null;
    try { j = await r.json(); } catch { /* not JSON */ }
    return { status: r.status, body: j };
  };
}

module.exports = { startWorker, signIn, caller, REPO };
