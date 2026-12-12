// The hand-rolled Google sign-in (an RS256 JWT) and the Drive / Sheets calls, against a stand-in
// Google: no network, no package.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { googleClient, hideIdColumn, makeJwt, serviceAccount, strikeRequest, SCOPES, TOKEN_URL } from '../google.mjs';

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA = { client_email: 'gp-sheets@kvbc.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), private_key_id: 'abc123' };

test('the JWT: RS256 over header.claims, verifiable with the public key, an hour long', () => {
  const jwt = makeJwt(SA, 1_800_000_000);
  const [h, c, s] = jwt.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url')), { alg: 'RS256', typ: 'JWT', kid: 'abc123' });
  assert.deepEqual(JSON.parse(Buffer.from(c, 'base64url')), { iss: SA.client_email, scope: SCOPES, aud: TOKEN_URL, iat: 1_800_000_000, exp: 1_800_003_600 });
  assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${h}.${c}`), publicKey, Buffer.from(s, 'base64url')));
  assert.ok(!/[+/=]/.test(jwt));
});

test('the secret: a key file, or nothing', () => {
  assert.equal(serviceAccount(''), null);
  assert.equal(serviceAccount('{"client_email":"x"}'), null);
  assert.equal(serviceAccount('not json'), null);
  assert.equal(serviceAccount(JSON.stringify(SA)).client_email, SA.client_email);
});

test('Drive: a new file is uploaded into the folder, one there already gets new content; Sheets: strike-through and the hidden id column', async () => {
  const calls = [];
  const fetchFn = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, method: init.method || 'GET', headers: init.headers || {}, body: init.body });
    if (u === TOKEN_URL) {
      const p = new URLSearchParams(init.body);
      assert.equal(p.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
      return Response.json({ access_token: 'ya29.test', expires_in: 3600 });
    }
    if (u.includes('/upload/drive/v3/files')) return Response.json({ id: 'new1' });
    if (u.includes('/drive/v3/files?')) {
      const q = new URL(u).searchParams.get('q');
      return Response.json({ files: q.includes("'012 Racewell, Zebulon.pdf'") ? [{ id: 'have1' }] : [] });
    }
    if (u.includes(':batchUpdate')) return Response.json({});
    throw new Error(`unexpected ${u}`);
  };
  const g = await googleClient(SA, { fetchFn, now: () => 1_800_000_000_000 });
  assert.deepEqual(await g.savePdf('FOLDER', '012 Racewell, Zebulon.pdf', new Uint8Array([1, 2])), { id: 'have1', replaced: true });
  const patch = calls.find((c) => c.method === 'PATCH');
  assert.match(patch.url, /\/upload\/drive\/v3\/files\/have1\?uploadType=media/);
  assert.equal(patch.headers.Authorization, 'Bearer ya29.test');
  assert.deepEqual(await g.savePdf('FOLDER', "050 O'Brien, Ann.pdf", new Uint8Array([3])), { id: 'new1', replaced: false });
  const search = calls.filter((c) => c.url.includes('/drive/v3/files?') && !c.url.includes('/upload/')).pop();
  assert.equal(new URL(search.url).searchParams.get('q'), String.raw`name = '050 O\'Brien, Ann.pdf' and 'FOLDER' in parents and trashed = false`);
  const up = calls.find((c) => c.method === 'POST' && c.url.includes('uploadType=multipart'));
  assert.match(up.headers['Content-Type'], /^multipart\/related; boundary=/);
  assert.match(Buffer.from(up.body).toString('latin1'), /"parents":\["FOLDER"\]/);
  await g.batch('SHEET', [strikeRequest(0, 4), hideIdColumn(0)]);
  const fmt = JSON.parse(calls.find((c) => c.url.endsWith('SHEET:batchUpdate')).body);
  assert.deepEqual(fmt.requests[0].repeatCell.range, { sheetId: 0, startRowIndex: 4, endRowIndex: 5, startColumnIndex: 0, endColumnIndex: 9 });
  assert.equal(fmt.requests[0].repeatCell.cell.userEnteredFormat.textFormat.strikethrough, true);
  assert.deepEqual(fmt.requests[1].updateDimensionProperties.range, { sheetId: 0, dimension: 'COLUMNS', startIndex: 9, endIndex: 10 });
});

test('a Google refusal names its reason, never its body', async () => {
  const fetchFn = async (url) => (String(url) === TOKEN_URL ? Response.json({ access_token: 't' })
    : Response.json({ error: { errors: [{ reason: 'storageQuotaExceeded', message: 'Zebulon Racewell' }] } }, { status: 403 }));
  const g = await googleClient(SA, { fetchFn });
  await assert.rejects(g.savePdf('F', 'x.pdf', new Uint8Array([1])), (e) => e.status === 403 && e.reason === 'storageQuotaExceeded' && !/Zebulon/.test(e.message));
});
