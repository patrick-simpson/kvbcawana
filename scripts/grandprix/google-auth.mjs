// One-time helper (owner, on the laptop): get the Google REFRESH TOKEN the Grand Prix job uses
// to save race sheets and rows AS THE OWNER (google.mjs). Steps in worker/README.md.
//
//   node scripts/grandprix/google-auth.mjs <the downloaded client_secret_....json>
//
// It reads the OAuth client (Desktop app type) from that file, opens Google's consent page in
// the browser for ONE permission (drive.file: only the files this app makes), listens on
// 127.0.0.1 for Google's answer (PKCE and a random state, as Google asks of desktop apps),
// trades the code for the tokens and prints the refresh token ONCE. It writes nothing to disk and
// sends nothing anywhere but Google. Paste the three values into the GitHub secrets.

import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SCOPE, TOKEN_URL } from './google.mjs';

export const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const WAIT_MS = 5 * 60 * 1000;

/** The client id and secret from Google's downloaded JSON (Desktop app: "installed"). @param {string} text */
export function clientFrom(text) {
  const j = JSON.parse(text);
  const c = j.installed || j.web || j;
  if (!c.client_id || !c.client_secret) throw new Error('That file has no client_id and client_secret. Download the OAuth client JSON (Desktop app).');
  return { clientId: String(c.client_id), clientSecret: String(c.client_secret) };
}

/** A PKCE pair (RFC 7636, S256). */
export function pkce() {
  const verifier = crypto.randomBytes(48).toString('base64url');
  return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') };
}

/** The consent page's address. @param {{ clientId: string, redirect: string, state: string, challenge: string }} o */
export function consentUrl({ clientId, redirect, state, challenge }) {
  return `${AUTH_URL}?${new URLSearchParams({
    client_id: clientId, redirect_uri: redirect, response_type: 'code', scope: SCOPE,
    access_type: 'offline', prompt: 'consent', state, code_challenge: challenge, code_challenge_method: 'S256',
  })}`;
}

/** Trade the code for tokens. @param {{ clientId: string, clientSecret: string, code: string, verifier: string, redirect: string }} o @param {typeof fetch} [fetchFn] */
export async function exchange({ clientId, clientSecret, code, verifier, redirect }, fetchFn = fetch) {
  const res = await fetchFn(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId, client_secret: clientSecret, code, code_verifier: verifier, redirect_uri: redirect }).toString(),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.refresh_token) throw new Error(`Google did not give a refresh token (HTTP ${res.status}${j.error ? ` ${j.error}` : ''}).`);
  if (!String(j.scope || '').split(' ').includes(SCOPE)) throw new Error('Google gave a token without the Drive permission. Run it again and tick the box.');
  return j.refresh_token;
}

/** Open a page in the default browser. @param {string} url */
function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { spawn(cmd, args, { stdio: 'ignore', detached: true }).unref(); } catch { /* the address is printed too */ }
}

async function main() {
  const file = process.argv[2];
  if (!file) { console.log('Usage: node scripts/grandprix/google-auth.mjs <client_secret_....json>'); process.exitCode = 1; return; }
  const { clientId, clientSecret } = clientFrom(fs.readFileSync(path.resolve(file), 'utf8'));
  const state = crypto.randomBytes(16).toString('hex');
  const { verifier, challenge } = pkce();
  const server = http.createServer();
  await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(null)));
  const redirect = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`;
  const done = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('No answer from Google within 5 minutes. Run it again.')), WAIT_MS);
    server.on('request', async (req, res) => {
      const u = new URL(req.url || '/', redirect);
      if (u.pathname !== '/') { res.writeHead(404).end(); return; }
      const reply = (/** @type {string} */ words) => { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(words); };
      if (u.searchParams.get('state') !== state) { reply('That answer was not for this helper. Close this tab.'); return; }
      clearTimeout(timer);
      if (u.searchParams.get('error')) { reply('Not allowed. You can close this tab.'); reject(new Error(`Google said: ${u.searchParams.get('error')}`)); return; }
      try {
        const token = await exchange({ clientId, clientSecret, code: String(u.searchParams.get('code') || ''), verifier, redirect });
        reply('Done. You can close this tab and go back to the window you started from.');
        resolve(token);
      } catch (e) {
        reply('That did not work. Look at the window you started from.');
        reject(e);
      }
    });
  });
  const url = consentUrl({ clientId, redirect, state, challenge });
  console.log('Opening Google in your browser. If nothing opens, paste this address into it:\n');
  console.log(url, '\n');
  openBrowser(url);
  try {
    const refresh = await done;
    console.log('Put these three in GitHub (Settings → Secrets and variables → Actions):\n');
    console.log(`GOOGLE_CLIENT_ID      ${clientId}`);
    console.log(`GOOGLE_CLIENT_SECRET  ${clientSecret}`);
    console.log(`GOOGLE_REFRESH_TOKEN  ${refresh}\n`);
    console.log('Then close this window. Nothing was saved on this computer.');
  } finally {
    server.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.log(`Stopped: ${e.message || e}`); process.exitCode = 1; });
}
