// The site's security headers, written into Cloudflare Pages' _headers by
// site/build.mjs (2026-11-09).
//
// Every path (the `/*` rule):
// - X-Content-Type-Options: nosniff: a browser never guesses a file's type, so an
//   uploaded or mistyped file can never run as a script or a stylesheet.
// - Referrer-Policy: strict-origin-when-cross-origin: another site sees only
//   https://awana.kvbchurch.org, never the page's path or query.
// - Content-Security-Policy: frame-ancestors 'self': only this site may frame a
//   page. Journey (the lobby), the classroom (the lobby) and the home page's
//   showcase twins frame only pages of this same origin; nothing else frames us.

/** Every path's noindex (owner, 2026-10-16): the whole site stays out of search engines. */
export const NOINDEX_HEADERS = Object.freeze(['  X-Robots-Tag: noindex, nofollow']);

/** The `/*` rule's header lines, as _headers wants them (two spaces in). */
export const SITE_HEADERS = Object.freeze([
  '  X-Content-Type-Options: nosniff',
  '  Referrer-Policy: strict-origin-when-cross-origin',
  "  Content-Security-Policy: frame-ancestors 'self'",
]);

/**
 * Also on every path (security audit 2026-11-29): a browser that has been here once
 * always comes back over https for a year, even when someone types or is handed an
 * http:// link (a rogue Wi-Fi can no longer answer in the site's place before the redirect).
 */
export const HTTPS_HEADERS = Object.freeze(['  Strict-Transport-Security: max-age=31536000']);

// The two TV pages that hold the church session (localStorage awanaSyncSession.v1)
// AND show what a stranger with a code or a remote puts up: the Cast screen
// (/cast/screen/) and the downstairs classroom (/classroom/, its Sparks remote
// under it too). Their own Content-Security-Policy says exactly which scripts
// may run, so nothing put up on them can ever run script on the page:
// - scripts: this site, pdf.js and qrcode-generator from cdnjs (loaded with
//   their integrity fingerprints), YouTube's IFrame API (www.youtube.com), and
//   each inline script of the page by its sha256 (the classroom's configure-mode
//   line); never 'unsafe-inline' or 'unsafe-eval' (pdf.js runs with eval off);
// - pdf.js's worker from a blob: URL (fetched with its fingerprint); pictures,
//   PDFs and clips read with the session into blob: URLs;
// - frames: this site (the classroom's lobby), YouTube's players
//   (youtube-nocookie.com, youtube.com), and on Cast Facebook's plain iframe
//   player (www.facebook.com/plugins/video.php, never its SDK);
// - connections: this site and the sync service (sync.json's `${origin}/api`,
//   https and its live channel wss), and cdnjs (the worker's fetch).
// Pages joins it with the `/*` rule's frame-ancestors policy by a comma: two
// policies, each enforced, so frame-ancestors is written here too.

const CDNJS = 'https://cdnjs.cloudflare.com';

/** The sha256 source of every inline <script> in a page, as CSP wants it. @param {string} html @param {(text: string) => string} sha256b64 */
export function inlineScriptHashes(html, sha256b64) {
  const out = [];
  for (const m of html.matchAll(/<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi)) {
    const h = `'sha256-${sha256b64(m[1])}'`;
    if (!out.includes(h)) out.push(h);
  }
  return out;
}

/**
 * The TV pages' Content-Security-Policy.
 * @param {{ origin: string, scriptHashes?: string[], facebook?: boolean, images?: string[] }} o
 *   origin = the site's https origin (where sync.json points the service); images = other
 *   https origins pictures may come from (the Cast desk: YouTube's search thumbnails).
 */
export function tvPagePolicy({ origin, scriptHashes = [], facebook = false, images = [] }) {
  const u = new URL(origin);
  if (u.protocol !== 'https:' || u.origin !== origin) throw new Error(`tvPagePolicy: origin must be a bare https origin, got ${origin}`);
  for (const h of scriptHashes) if (!/^'sha256-[A-Za-z0-9+/]{43}='$/.test(h)) throw new Error(`tvPagePolicy: bad script hash ${h}`);
  for (const i of images) if (!/^https:\/\/[a-z0-9.-]+$/.test(i)) throw new Error(`tvPagePolicy: images must be bare https origins, got ${i}`);
  return [
    "default-src 'self'",
    ['script-src', "'self'", CDNJS, 'https://www.youtube.com', ...scriptHashes].join(' '),
    "style-src 'self' 'unsafe-inline'",
    ['img-src', "'self'", 'data:', 'blob:', ...images].join(' '),
    "font-src 'self' data:",
    "media-src 'self' blob:",
    `connect-src 'self' ${u.origin} wss://${u.host} ${CDNJS}`,
    "worker-src 'self' blob:",
    ['frame-src', "'self'", 'https://www.youtube-nocookie.com', 'https://www.youtube.com', ...(facebook ? ['https://www.facebook.com'] : [])].join(' '),
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; ');
}

/**
 * The owner's and the directors' pages (/tools/email/, /tools/shares/; security audit
 * 2026-11-29): they hold a sign-in and one of them draws what other people typed
 * (a director's starter email), so they say which scripts may run: this site's own
 * files and nothing else, never an inline script. Nothing wrong was found on them;
 * this makes a future slip harmless. Pictures: this site, the live site's email art
 * (mailhtml.js names it by its full address) and the ones a director adds (data:, blob:).
 * @param {{ origin: string }} o origin = the site's https origin
 */
export function toolPagePolicy({ origin }) {
  const u = new URL(origin);
  if (u.protocol !== 'https:' || u.origin !== origin) throw new Error(`toolPagePolicy: origin must be a bare https origin, got ${origin}`);
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${u.origin} https://awana.kvbchurch.org`,
    "font-src 'self' data:",
    `connect-src 'self' ${u.origin}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; ');
}

/**
 * The presenter's page (Cast `/`, which holds the presenter token and the visit's invite) and
 * the renderer's check page (`/slides/*`; security review 2026-12-06, CAST-SEC-04): this
 * site's own scripts, pdf.js and qrcode-generator from cdnjs (loaded with their integrity
 * fingerprints), and never an inline script or eval (pdf.js runs with eval off). No page of
 * theirs frames anything or plays a remote script: YouTube only shows as a still picture
 * (i.ytimg.com); pdf.js's worker comes from a blob: URL; pictures, clips and sounds are read
 * into blob: URLs; the Scripture books and the Worker's /api are this origin's own.
 * @param {{ origin: string }} o origin = the site's https origin
 */
export function presenterPagePolicy({ origin }) {
  const u = new URL(origin);
  if (u.protocol !== 'https:' || u.origin !== origin) throw new Error(`presenterPagePolicy: origin must be a bare https origin, got ${origin}`);
  return [
    "default-src 'self'",
    `script-src 'self' ${CDNJS}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://i.ytimg.com",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    `connect-src 'self' ${u.origin} wss://${u.host} ${CDNJS}`,
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; ');
}

/**
 * A signed-in page of the site that talks only to this origin (security review 2026-12-06,
 * SITE-SEC-05: /tools/handbook-form/, /tools/print/, /checkin/): this site's own scripts and
 * each inline script of the built page by its sha256, never 'unsafe-inline' or eval. Pictures
 * and fonts: this site, data: and blob:. `frames` lets the page frame its own preview
 * (the print tool's srcdoc letter); no page frames another site.
 * @param {{ origin: string, scriptHashes?: string[], frames?: boolean }} o origin = the site's https origin
 */
export function appPagePolicy({ origin, scriptHashes = [], frames = false }) {
  const u = new URL(origin);
  if (u.protocol !== 'https:' || u.origin !== origin) throw new Error(`appPagePolicy: origin must be a bare https origin, got ${origin}`);
  for (const h of scriptHashes) if (!/^'sha256-[A-Za-z0-9+/]{43}='$/.test(h)) throw new Error(`appPagePolicy: bad script hash ${h}`);
  return [
    "default-src 'self'",
    ['script-src', "'self'", ...scriptHashes].join(' '),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    `connect-src 'self' ${u.origin}`,
    frames ? "frame-src 'self'" : "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; ');
}

/**
 * Where Google's Cast sender loads its scripts from (IP-20261216-17: only these paths, never
 * all of www.gstatic.com, on a page that holds the session): cast_sender.js itself
 * (`/cv/js/sender/v1/`), the framework it loads (`/cast/sdk/libs/sender/1.0/cast_framework.js`)
 * and, on Chrome for Android, its own sender (`/eureka/clank/`). Read from cast_sender.js
 * 2026-12-16; nothing there fetches or connects, so connect-src names none of them.
 */
export const CAST_SENDER_SCRIPTS = [
  'https://www.gstatic.com/cv/js/sender/',
  'https://www.gstatic.com/cast/sdk/libs/',
  'https://www.gstatic.com/eureka/clank/',
];

/**
 * The phone page that sends a screen to a TV (/tv/send/, owner 2026-12-09; docs/SEND-TO-TV.md):
 * appPagePolicy (this site's scripts and its inline ones by hash, never 'unsafe-inline' or
 * eval) plus Google's Cast sender's script paths (CAST_SENDER_SCRIPTS; Chrome's device picker
 * is the browser's own). gstatic is allowed here ONLY. The TV page itself (/tv/) takes plain
 * appPagePolicy: it holds the session it collects and runs only this site's scripts.
 * @param {{ origin: string, scriptHashes?: string[] }} o origin = the site's https origin
 */
export function tvSendPolicy({ origin, scriptHashes = [] }) {
  const GSTATIC = 'https://www.gstatic.com';
  return appPagePolicy({ origin, scriptHashes }).split('; ').map((d) => {
    const name = d.split(' ')[0];
    if (name === 'script-src') return `${d} ${CAST_SENDER_SCRIPTS.join(' ')}`;
    if (name === 'img-src') return `${d} ${GSTATIC}`;
    if (name === 'frame-src') return `frame-src ${GSTATIC}`;
    return d;
  }).join('; ');
}

/**
 * The Grand Prix sign-up (/grandprix/*, owner 2026-12-11): a PUBLIC page where families type
 * children's names, sealed in the browser before anything is sent. This site's own scripts
 * only (never inline, never eval, nothing from another host), its own styles and fonts, calls
 * to this origin only, blob: for the add-to-calendar download, no frames, no forms posted
 * anywhere (the page sends by fetch).
 * @param {{ origin: string }} o origin = the site's https origin
 */
export function publicPagePolicy({ origin }) {
  const u = new URL(origin);
  if (u.protocol !== 'https:' || u.origin !== origin) throw new Error(`publicPagePolicy: origin must be a bare https origin, got ${origin}`);
  return [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self' ${u.origin}`,
    "manifest-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join('; ');
}

/** The sha256 source of every inline <style> in a page, as CSP wants it. @param {string} html @param {(text: string) => string} sha256b64 */
export function inlineStyleHashes(html, sha256b64) {
  const out = [];
  for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    const h = `'sha256-${sha256b64(m[1])}'`;
    if (!out.includes(h)) out.push(h);
  }
  return out;
}

/**
 * A plain page with no script at all (the privacy policy, owner 2026-12-11): nothing runs,
 * nothing loads from another host, its one inline stylesheet allowed by its fingerprint.
 * @param {{ styleHashes: string[] }} o
 */
export function staticPagePolicy({ styleHashes }) {
  if (!styleHashes.length) throw new Error('staticPagePolicy: the page has no stylesheet to allow');
  return [
    "default-src 'none'",
    "script-src 'none'",
    `style-src ${styleHashes.join(' ')}`,
    "img-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join('; ');
}
