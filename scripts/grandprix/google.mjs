// Google Drive and Sheets for the Grand Prix job, by hand: a service account (GitHub secret
// GOOGLE_SERVICE_ACCOUNT_JSON, the key file Google gives), a small RS256 JWT signed with
// node:crypto, then the REST APIs. No Google package. Nothing personal is logged here.

import crypto from 'node:crypto';

export const TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const SCOPES = 'https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/spreadsheets';
const DRIVE = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';

/** @param {Buffer|string} b */
const b64url = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** The service account from the secret's JSON, or null. @param {string|undefined} text */
export function serviceAccount(text) {
  try {
    const sa = JSON.parse(String(text || ''));
    return sa && typeof sa.client_email === 'string' && typeof sa.private_key === 'string' && sa.private_key.includes('PRIVATE KEY') ? sa : null;
  } catch {
    return null;
  }
}

/**
 * The signed assertion Google trades for an access token (RFC 7523): RS256 over
 * base64url(header).base64url(claims), good for an hour.
 * @param {{ client_email: string, private_key: string, private_key_id?: string }} sa @param {number} nowSec
 */
export function makeJwt(sa, nowSec, scope = SCOPES) {
  const header = { alg: 'RS256', typ: 'JWT', ...(sa.private_key_id ? { kid: sa.private_key_id } : {}) };
  const claims = { iss: sa.client_email, scope, aud: TOKEN_URL, iat: nowSec, exp: nowSec + 3600 };
  const body = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const sig = crypto.sign('RSA-SHA256', Buffer.from(body), sa.private_key);
  return `${body}.${b64url(sig)}`;
}

/** A failed Google call: its status and Google's short reason (never a body with data). */
export class GoogleError extends Error {
  /** @param {string} what @param {number} status @param {string} reason */
  constructor(what, status, reason) { super(`${what}: HTTP ${status}${reason ? ` (${reason})` : ''}`); this.status = status; this.reason = reason; }
}

/** @param {Response} res @param {string} what */
async function check(res, what) {
  if (res.ok) return res.status === 204 ? null : res.json();
  let reason = '';
  try { const j = await res.json(); reason = String(j?.error?.errors?.[0]?.reason || j?.error?.status || j?.error || '').slice(0, 60); } catch { /* none */ }
  throw new GoogleError(what, res.status, reason);
}

/**
 * A signed-in client for Drive and Sheets.
 * @param {any} sa @param {{ fetchFn?: typeof fetch, now?: () => number }} [o]
 */
export async function googleClient(sa, { fetchFn = fetch, now = Date.now } = {}) {
  const res = await fetchFn(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: makeJwt(sa, Math.floor(now() / 1000)) }).toString(),
  });
  const tok = await check(res, 'Google sign-in');
  const auth = { Authorization: `Bearer ${tok.access_token}` };
  /** @param {string} url @param {RequestInit} [init] @param {string} [what] */
  const call = async (url, init = {}, what = 'Google') => check(await fetchFn(url, { ...init, headers: { ...auth, ...(init.headers || {}) } }), what);
  return {
    /** The file in the folder with this exact name, or null. @param {string} folder @param {string} name */
    async findFile(folder, name) {
      const q = `name = '${name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}' and '${folder}' in parents and trashed = false`;
      const j = await call(`${DRIVE}/files?${new URLSearchParams({ q, fields: 'files(id)', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', pageSize: '2' })}`, {}, 'Drive search');
      return j?.files?.[0]?.id || null;
    },
    /** Save a PDF in the folder under this name (replacing the content of one already there). @param {string} folder @param {string} name @param {Uint8Array} bytes */
    async savePdf(folder, name, bytes) {
      const have = await this.findFile(folder, name);
      if (have) {
        await call(`${UPLOAD}/files/${have}?uploadType=media&supportsAllDrives=true`, { method: 'PATCH', headers: { 'Content-Type': 'application/pdf' }, body: bytes }, 'Drive update');
        return { id: have, replaced: true };
      }
      const boundary = `gp${crypto.randomBytes(8).toString('hex')}`;
      const meta = JSON.stringify({ name, parents: [folder], mimeType: 'application/pdf' });
      const body = Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`),
        Buffer.from(bytes), Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      const j = await call(`${UPLOAD}/files?uploadType=multipart&supportsAllDrives=true&fields=id`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body }, 'Drive upload');
      return { id: j?.id, replaced: false };
    },
    /** The tab's sheet id (numeric), or null. @param {string} sheet @param {string} tab */
    async tabId(sheet, tab) {
      const j = await call(`${SHEETS}/${sheet}?fields=sheets.properties(sheetId,title)`, {}, 'Sheets read');
      const t = (j?.sheets || []).find((/** @type {any} */ s) => s.properties?.title === tab);
      return t ? t.properties.sheetId : null;
    },
    /** Values of a range (rows of cells). @param {string} sheet @param {string} range */
    async values(sheet, range) {
      const j = await call(`${SHEETS}/${sheet}/values/${encodeURIComponent(range)}?valueRenderOption=UNFORMATTED_VALUE`, {}, 'Sheets read');
      return j?.values || [];
    },
    /** Write several ranges. @param {string} sheet @param {{ range: string, values: any[][] }[]} data */
    async write(sheet, data) {
      if (!data.length) return;
      await call(`${SHEETS}/${sheet}/values:batchUpdate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ valueInputOption: 'RAW', data }) }, 'Sheets write');
    },
    /** Add rows at the end. @param {string} sheet @param {string} range @param {any[][]} values */
    async append(sheet, range, values) {
      if (!values.length) return;
      await call(`${SHEETS}/${sheet}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values }) }, 'Sheets append');
    },
    /** Formatting and the like. @param {string} sheet @param {any[]} requests */
    async batch(sheet, requests) {
      if (!requests.length) return;
      await call(`${SHEETS}/${sheet}:batchUpdate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requests }) }, 'Sheets format');
    },
  };
}

/** Strike a sheet row through (0-based row index on the tab). @param {number} sheetId @param {number} row */
export const strikeRequest = (sheetId, row) => ({
  repeatCell: {
    range: { sheetId, startRowIndex: row, endRowIndex: row + 1, startColumnIndex: 0, endColumnIndex: 9 },
    cell: { userEnteredFormat: { textFormat: { strikethrough: true } } },
    fields: 'userEnteredFormat.textFormat.strikethrough',
  },
});

/** Hide column J (the sign-up id). @param {number} sheetId */
export const hideIdColumn = (sheetId) => ({
  updateDimensionProperties: { range: { sheetId, dimension: 'COLUMNS', startIndex: 9, endIndex: 10 }, properties: { hiddenByUser: true }, fields: 'hiddenByUser' },
});
