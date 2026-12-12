// Google as the owner: the refresh token traded at run time, the app's own folder and
// spreadsheet made once and found again, Drive and Sheets calls; and the one-time helper that
// gets the refresh token. A stand-in Google: no network, no package.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { FOLDER_MIME, PROP, SCOPE, SHEET_MIME, TOKEN_URL, ensureHome, googleClient, hideIdColumn, oauthCreds, purgeSeason, strikeRequest } from '../google.mjs';
import { AUTH_URL, clientFrom, consentUrl, exchange, pkce } from '../google-auth.mjs';

const CREDS = { clientId: 'cid.apps.googleusercontent.com', clientSecret: 'csecret', refreshToken: '1//refresh' };
const CONFIG = { parentFolderId: 'AWANA', folderName: 'Grand Prix {season} race sheets', sheetName: 'Grand Prix {season} car numbers', tab: 'Racers' };

/** A stand-in Google Drive that knows which files this app made. */
function standIn({ parentRefused = false } = {}) {
  const calls = [];
  const files = [];
  const fetchFn = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, method: init.method || 'GET', headers: init.headers || {}, body: init.body });
    if (u === TOKEN_URL) {
      const p = new URLSearchParams(init.body);
      assert.equal(p.get('grant_type'), 'refresh_token');
      if (p.get('refresh_token') !== CREDS.refreshToken) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      return Response.json({ access_token: 'ya29.test', expires_in: 3599 });
    }
    if (u.includes('/upload/drive/v3/files')) return Response.json({ id: 'pdf1' });
    if (u.startsWith('https://www.googleapis.com/drive/v3/files?fields=id') && init.method === 'POST') {
      const meta = JSON.parse(init.body);
      if (parentRefused && meta.parents) return Response.json({ error: { errors: [{ reason: 'notFound' }] } }, { status: 404 });
      const id = `f${files.length + 1}`;
      files.push({ id, ...meta });
      return Response.json({ id });
    }
    const one = /^https:\/\/www\.googleapis\.com\/drive\/v3\/files\/([^?]+)\?/.exec(u);
    if (one && init.method === 'PATCH') {
      const f = files.find((x) => x.id === one[1]);
      if (!f) return Response.json({ error: { errors: [{ reason: 'notFound' }] } }, { status: 404 });
      Object.assign(f, JSON.parse(init.body));
      return Response.json({ id: f.id });
    }
    if (u.startsWith('https://www.googleapis.com/drive/v3/files?')) {
      const q = new URL(u).searchParams.get('q');
      const m = /value='([^']+)'/.exec(q);
      const hits = m ? files.filter((f) => f.appProperties?.[PROP] === m[1] && !f.trashed) : [];
      return Response.json({ files: hits.map((f) => ({ id: f.id })) });
    }
    if (u.includes('?fields=sheets.properties')) return Response.json({ sheets: [{ properties: { sheetId: 0, title: 'Sheet1' } }] });
    if (u.includes(':batchUpdate')) return Response.json({});
    throw new Error(`unexpected ${u}`);
  };
  return { calls, files, fetchFn };
}

test('the secrets: all three or nothing', () => {
  assert.equal(oauthCreds({}), null);
  assert.equal(oauthCreds({ GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b' }), null);
  assert.deepEqual(oauthCreds({ GOOGLE_CLIENT_ID: ' a ', GOOGLE_CLIENT_SECRET: 'b', GOOGLE_REFRESH_TOKEN: 'c' }), { clientId: 'a', clientSecret: 'b', refreshToken: 'c' });
});

test('the refresh token is traded for an access token; a refused one says invalid_grant and nothing else', async () => {
  const g = standIn();
  await googleClient(CREDS, { fetchFn: g.fetchFn });
  const body = new URLSearchParams(g.calls[0].body);
  assert.deepEqual([body.get('client_id'), body.get('client_secret'), body.get('refresh_token')], [CREDS.clientId, CREDS.clientSecret, CREDS.refreshToken]);
  await assert.rejects(googleClient({ ...CREDS, refreshToken: 'old' }, { fetchFn: g.fetchFn }), (e) => e.status === 400 && e.reason === 'invalid_grant' && !e.message.includes('old'));
});

test('first run: the folder and the spreadsheet made in the Awana folder, the tab named Racers; the next run finds them', async () => {
  const g = standIn();
  const google = await googleClient(CREDS, { fetchFn: g.fetchFn });
  const a = await ensureHome(google, '2027', CONFIG);
  assert.deepEqual(a.made, ['folder', 'spreadsheet']);
  assert.deepEqual(g.files.map((f) => [f.name, f.mimeType, f.parents, f.appProperties]), [
    ['Grand Prix 2027 race sheets', FOLDER_MIME, ['AWANA'], { [PROP]: 'folder-2027' }],
    ['Grand Prix 2027 car numbers', SHEET_MIME, ['AWANA'], { [PROP]: 'sheet-2027' }],
  ]);
  const rename = JSON.parse(g.calls.find((c) => c.url.endsWith(':batchUpdate')).body);
  assert.deepEqual(rename.requests[0].updateSheetProperties, { properties: { sheetId: 0, title: 'Racers' }, fields: 'title' });
  const b = await ensureHome(google, '2027', CONFIG);
  assert.deepEqual(b, { folder: a.folder, sheet: a.sheet, made: [] });
  assert.equal(g.files.length, 2);
  // Another season gets its own.
  assert.deepEqual((await ensureHome(google, '2028', CONFIG)).made, ['folder', 'spreadsheet']);
});

test('when the app may not add to the Awana folder, they go in My Drive', async () => {
  const g = standIn({ parentRefused: true });
  const home = await ensureHome(await googleClient(CREDS, { fetchFn: g.fetchFn }), '2027', CONFIG);
  assert.deepEqual(home.made, ['folder', 'spreadsheet']);
  assert.ok(g.files.every((f) => !f.parents));
});

test('Drive: a new PDF goes into the folder, one there already gets new content; strike-through and the hidden id column', async () => {
  const g = standIn();
  const google = await googleClient(CREDS, { fetchFn: g.fetchFn });
  assert.deepEqual(await google.savePdf('FOLDER', "050 O'Brien, Ann.pdf", new Uint8Array([3])), { id: 'pdf1', replaced: false });
  const search = g.calls.filter((c) => c.url.includes('/drive/v3/files?q') || (c.url.includes('/drive/v3/files?') && c.method === 'GET')).pop();
  assert.equal(new URL(search.url).searchParams.get('q'), String.raw`name = '050 O\'Brien, Ann.pdf' and 'FOLDER' in parents and trashed = false`);
  const up = g.calls.find((c) => c.url.includes('uploadType=multipart'));
  assert.equal(up.headers.Authorization, 'Bearer ya29.test');
  assert.match(Buffer.from(up.body).toString('latin1'), /"parents":\["FOLDER"\]/);
  await google.batch('SHEET', [strikeRequest(0, 4), hideIdColumn(0)]);
  const fmt = JSON.parse(g.calls.filter((c) => c.url.endsWith('SHEET:batchUpdate')).pop().body);
  assert.deepEqual(fmt.requests[0].repeatCell.range, { sheetId: 0, startRowIndex: 4, endRowIndex: 5, startColumnIndex: 0, endColumnIndex: 9 });
  assert.equal(fmt.requests[0].repeatCell.cell.userEnteredFormat.textFormat.strikethrough, true);
  assert.deepEqual(fmt.requests[1].updateDimensionProperties.range, { sheetId: 0, dimension: 'COLUMNS', startIndex: 9, endIndex: 10 });
});

test('the helper: one narrow permission, offline, PKCE; the token traded once; the scope checked', async () => {
  const { verifier, challenge } = pkce();
  assert.equal(challenge, crypto.createHash('sha256').update(verifier).digest('base64url'));
  const u = new URL(consentUrl({ clientId: 'cid', redirect: 'http://127.0.0.1:5555', state: 'st', challenge }));
  assert.equal(`${u.origin}${u.pathname}`, AUTH_URL);
  const p = Object.fromEntries(u.searchParams);
  assert.deepEqual(p, { client_id: 'cid', redirect_uri: 'http://127.0.0.1:5555', response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', state: 'st', code_challenge: challenge, code_challenge_method: 'S256' });
  assert.equal(SCOPE, 'https://www.googleapis.com/auth/drive.file');
  assert.deepEqual(clientFrom(JSON.stringify({ installed: { client_id: 'a', client_secret: 'b' } })), { clientId: 'a', clientSecret: 'b' });
  assert.throws(() => clientFrom('{}'));
  let sent = null;
  const ok = async (_u, init) => { sent = new URLSearchParams(init.body); return Response.json({ refresh_token: 'R', scope: SCOPE }); };
  assert.equal(await exchange({ clientId: 'a', clientSecret: 'b', code: 'C', verifier, redirect: 'http://127.0.0.1:5555' }, ok), 'R');
  assert.equal(sent.get('code_verifier'), verifier);
  const narrow = async () => Response.json({ refresh_token: 'R', scope: 'openid' });
  await assert.rejects(exchange({ clientId: 'a', clientSecret: 'b', code: 'C', verifier, redirect: 'x' }, narrow), /Drive permission/);
});

test('the purge: only this season\'s tagged PDFs, folder and spreadsheet go to the trash; again, nothing more', async () => {
  const g = standIn();
  g.files.push(
    { id: 'p1', name: '012 A, B.pdf', appProperties: { [PROP]: 'pdf-2027' } },
    { id: 'p2', name: '050 C, D.pdf', appProperties: { [PROP]: 'pdf-2027' } },
    { id: 'p3', name: '012 E, F.pdf', appProperties: { [PROP]: 'pdf-2028' } },
    { id: 'fo', name: 'Grand Prix 2027 race sheets', appProperties: { [PROP]: 'folder-2027' } },
    { id: 'sh', name: 'Grand Prix 2027 car numbers', appProperties: { [PROP]: 'sheet-2027' } },
    { id: 'fo8', name: 'Grand Prix 2028 race sheets', appProperties: { [PROP]: 'folder-2028' } },
    { id: 'x', name: 'untagged.pdf' },
  );
  const google = await googleClient(CREDS, { fetchFn: g.fetchFn });
  assert.deepEqual(await purgeSeason(google, '2027'), { pdfs: 2, folder: true, sheet: true });
  assert.deepEqual(g.files.filter((f) => f.trashed).map((f) => f.id).sort(), ['fo', 'p1', 'p2', 'sh']);
  assert.ok(g.calls.filter((c) => c.method === 'PATCH').every((c) => JSON.parse(c.body).trashed === true));   // trash, never delete
  assert.ok(!g.calls.some((c) => c.method === 'DELETE'));
  const before = g.calls.length;
  assert.deepEqual(await purgeSeason(google, '2027'), { pdfs: 0, folder: false, sheet: false });
  assert.ok(!g.calls.slice(before).some((c) => c.method === 'PATCH'));
  await assert.rejects(purgeSeason(google, ''), /No season/);
});

test('a saved PDF is tagged with its season, so the purge finds it', async () => {
  const g = standIn();
  const google = await googleClient(CREDS, { fetchFn: g.fetchFn });
  await google.savePdf('FOLDER', '012 A, B.pdf', new Uint8Array([1]), '2027');
  const up = g.calls.find((c) => c.url.includes('uploadType=multipart'));
  assert.match(Buffer.from(up.body).toString('latin1'), /"appProperties":\{"kvbcGrandPrix":"pdf-2027"\}/);
});
