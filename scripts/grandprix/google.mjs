// Google Drive and Sheets for the Grand Prix job, AS THE OWNER (owner 2026-12-11): an OAuth
// client of the owner's own Google Cloud project (Desktop app type) and a long-lived refresh
// token for the owner's account (GitHub secrets GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET,
// GOOGLE_REFRESH_TOKEN; made once on the laptop with google-auth.mjs). The job trades the refresh
// token for an hour's access token at run time. No Google package. Nothing personal is logged.
//
// SCOPE: `drive.file` only. It reaches ONLY the files this app made (or the owner opened with
// it): never the rest of the owner's Drive. So the job makes its own folder and spreadsheet on
// its first run (ensureHome) and finds them again by a private app property, not by an id kept
// anywhere. A non-sensitive scope also needs no Google review and, once the project is "In
// production", gives a refresh token that does not run out after 7 days.
// (A service account cannot do this: it has no storage of its own, so it cannot put new files in
// a personal Gmail account's My Drive.)

import crypto from 'node:crypto';

export const TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const DRIVE = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
export const FOLDER_MIME = 'application/vnd.google-apps.folder';
export const SHEET_MIME = 'application/vnd.google-apps.spreadsheet';
/** The app property every file this job makes carries (what it is, and for which season). */
export const PROP = 'kvbcGrandPrix';

/** The owner's OAuth secrets, or null when any is missing. @param {NodeJS.ProcessEnv} env */
export function oauthCreds(env) {
  const c = { clientId: String(env.GOOGLE_CLIENT_ID || '').trim(), clientSecret: String(env.GOOGLE_CLIENT_SECRET || '').trim(), refreshToken: String(env.GOOGLE_REFRESH_TOKEN || '').trim() };
  return c.clientId && c.clientSecret && c.refreshToken ? c : null;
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
  try {
    const j = await res.json();
    reason = String(j?.error?.errors?.[0]?.reason || j?.error?.status || (typeof j?.error === 'string' ? j.error : '') || '').slice(0, 60);
  } catch { /* none */ }
  throw new GoogleError(what, res.status, reason);
}

/** A Drive query string literal. @param {string} s */
const lit = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/**
 * A signed-in client for Drive and Sheets, as the owner.
 * @param {{ clientId: string, clientSecret: string, refreshToken: string }} creds @param {{ fetchFn?: typeof fetch }} [o]
 */
export async function googleClient(creds, { fetchFn = fetch } = {}) {
  const res = await fetchFn(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: creds.clientId, client_secret: creds.clientSecret, refresh_token: creds.refreshToken }).toString(),
  });
  const tok = await check(res, 'Google sign-in');
  const auth = { Authorization: `Bearer ${tok.access_token}` };
  /** @param {string} url @param {RequestInit} [init] @param {string} [what] */
  const call = async (url, init = {}, what = 'Google') => check(await fetchFn(url, { ...init, headers: { ...auth, ...(init.headers || {}) } }), what);
  /** @param {string} q */
  const first = async (q) => {
    const j = await call(`${DRIVE}/files?${new URLSearchParams({ q, fields: 'files(id)', pageSize: '2', orderBy: 'createdTime' })}`, {}, 'Drive search');
    return j?.files?.[0]?.id || null;
  };
  return {
    /** The app's own file carrying this property value, or null. @param {string} value */
    async findMine(value) {
      return first(`appProperties has { key=${lit(PROP)} and value=${lit(value)} } and trashed = false`);
    },
    /** Every file of this app carrying this property value (not in the trash). @param {string} value */
    async allMine(value) {
      const q = `appProperties has { key=${lit(PROP)} and value=${lit(value)} } and trashed = false`;
      const ids = [];
      let pageToken = '';
      do {
        const j = await call(`${DRIVE}/files?${new URLSearchParams({ q, fields: 'nextPageToken,files(id)', pageSize: '200', ...(pageToken ? { pageToken } : {}) })}`, {}, 'Drive search');
        for (const f of j?.files || []) ids.push(f.id);
        pageToken = j?.nextPageToken || '';
      } while (pageToken);
      return ids;
    },
    /** Move a file to the Drive trash (the owner can restore it for 30 days). @param {string} id */
    async trash(id) {
      await call(`${DRIVE}/files/${id}?fields=id`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }, 'Drive trash');
    },
    /**
     * Make a folder or a spreadsheet (by MIME type) in `parent`, or in My Drive when this app may
     * not add to `parent` (drive.file sees only its own files). @param {string} name @param {string} mimeType @param {string} parent @param {string} value
     */
    async create(name, mimeType, parent, value) {
      const make = (/** @type {string[] | undefined} */ parents) => call(`${DRIVE}/files?fields=id`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, mimeType, ...(parents ? { parents } : {}), appProperties: { [PROP]: value } }),
      }, 'Drive create');
      try {
        return { id: (await make(parent ? [parent] : undefined)).id, inParent: Boolean(parent) };
      } catch (e) {
        if (!parent || ![403, 404].includes(/** @type {any} */ (e).status)) throw e;
        return { id: (await make(undefined)).id, inParent: false };
      }
    },
    /** The file in the folder with this exact name, or null. @param {string} folder @param {string} name */
    async findFile(folder, name) {
      return first(`name = ${lit(name)} and ${lit(folder)} in parents and trashed = false`);
    },
    /**
     * Save a PDF in the folder under this name (replacing the content of one already there),
     * tagged `pdf-<season>` so the season's purge finds it. @param {string} folder @param {string} name @param {Uint8Array} bytes @param {string} [season]
     */
    async savePdf(folder, name, bytes, season = '') {
      const have = await this.findFile(folder, name);
      if (have) {
        await call(`${UPLOAD}/files/${have}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/pdf' }, body: bytes }, 'Drive update');
        return { id: have, replaced: true };
      }
      const boundary = `gp${crypto.randomBytes(8).toString('hex')}`;
      const meta = JSON.stringify({ name, parents: [folder], mimeType: 'application/pdf', ...(season ? { appProperties: { [PROP]: `pdf-${season}` } } : {}) });
      const body = Buffer.concat([
        Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`),
        Buffer.from(bytes), Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      const j = await call(`${UPLOAD}/files?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body }, 'Drive upload');
      return { id: j?.id, replaced: false };
    },
    /** The tabs: [{sheetId, title}]. @param {string} sheet */
    async tabs(sheet) {
      const j = await call(`${SHEETS}/${sheet}?fields=sheets.properties(sheetId,title)`, {}, 'Sheets read');
      return (j?.sheets || []).map((/** @type {any} */ s) => s.properties);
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

/**
 * The season's folder and spreadsheet, made by this app on its first run (in the owner's
 * "Awana" folder when it may add there, else in My Drive, where the owner can move them: moving
 * keeps the app's access), found again by their app property afterwards.
 * @param {any} google @param {string} season e.g. "2027" @param {{ parentFolderId: string, tab: string, folderName: string, sheetName: string }} config
 * @returns {Promise<{ folder: string, sheet: string, made: string[] }>}
 */
export async function ensureHome(google, season, config) {
  const name = (/** @type {string} */ t) => t.replace('{season}', season);
  const made = [];
  let folder = await google.findMine(`folder-${season}`);
  if (!folder) { folder = (await google.create(name(config.folderName), FOLDER_MIME, config.parentFolderId, `folder-${season}`)).id; made.push('folder'); }
  let sheet = await google.findMine(`sheet-${season}`);
  if (!sheet) {
    sheet = (await google.create(name(config.sheetName), SHEET_MIME, config.parentFolderId, `sheet-${season}`)).id;
    made.push('spreadsheet');
    const tabs = await google.tabs(sheet);
    if (tabs[0] && tabs[0].title !== config.tab) {
      await google.batch(sheet, [{ updateSheetProperties: { properties: { sheetId: tabs[0].sheetId, title: config.tab }, fields: 'title' } }]);
    }
  }
  return { folder, sheet, made };
}

/**
 * The season's Drive copies to the TRASH (owner 2026-12-11: with the sign-ups, 60 days after race
 * day or "Clear this season"): the PDFs tagged `pdf-<season>`, then the folder and the spreadsheet
 * tagged for that season. Never another season's, never a file this app did not make (drive.file
 * sees no other). Again = nothing more (the trash is left out of every search).
 * @param {any} google @param {string} season @returns {Promise<{ pdfs: number, folder: boolean, sheet: boolean }>}
 */
export async function purgeSeason(google, season) {
  if (!/^\d{4}$/.test(season)) throw new Error('No season to purge.');
  const pdfs = await google.allMine(`pdf-${season}`);
  for (const id of pdfs) await google.trash(id);
  const folder = await google.findMine(`folder-${season}`);
  if (folder) await google.trash(folder);
  const sheet = await google.findMine(`sheet-${season}`);
  if (sheet) await google.trash(sheet);
  return { pdfs: pdfs.length, folder: Boolean(folder), sheet: Boolean(sheet) };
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
