// Cast: a PowerPoint made into slides ON THE LOBBY COMPUTER (owner 2026-11-29: "PowerPoint
// is installed locally"; "yes build it like that"). Microsoft PowerPoint itself makes the
// PDF, so the slides are PowerPoint's own exact copy, in seconds, with no GitHub job. Two
// callers (display.js, through the Cast bridge, static/display/cast-preload.cjs):
//
// - The desk (convertSlides): a person at the lobby computer picked the file: a .pptx up to
//   40 MB with no link outside itself (pptx-notes.js linksOutside), the PDF handed straight
//   back to the page, which then sends it exactly as a chosen PDF. A .ppt or .odp (which
//   cannot be checked for links) or a .pptx that links out answers reason 'type', and the
//   desk sends the file to the cloud instead.
// - A phone's PowerPoint (convertRemote): the Worker keeps the presenter's scrambled upload
//   and rings the TV page, which asks the app to make it. The app reads the upload with its
//   own sign-in (GET /v1/cast/screen/convert/:id/job, the key in X-Convert-Key, memory only
//   on the Worker), opens it, accepts ONLY a .pptx with no link outside itself, makes the PDF, seals the speaker notes
//   with the same key (pptx-notes.js, the cloud job's format) and PUTs notes then PDF back.
//   Anything wrong: POST .../failed {reason: 'convert'}, and the Worker hands the job to the
//   cloud (cast-convert.yml), so a phone's slides still come.
//
// PowerPoint is driven through PowerShell and COM with a FIXED script: file paths reach it
// only through environment variables, never script text (CLAUDE.md "Security hardening").
// Macros are off (AutomationSecurity force-disable), the file opens read-only with no
// window, hidden slides are left out of the PDF (as the cloud's LibreOffice leaves them
// out, and as the notes leave them out). PowerPoint is quit afterwards ONLY when it was not
// already running: someone's open PowerPoint is never closed; on a time-out only a
// PowerPoint this conversion started is killed. One conversion at a time. The working
// folder is deleted whatever happens. The log names sizes and status codes only: never the
// key, the file's name or anything in it.
'use strict';

const { spawn: realSpawn, execFile: realExecFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { notesFromPptx, sealNotes, linksOutside } = require('./pptx-notes');

/** The slides PDF, at most (a Cast room's file, shared CLASSROOM_FILE_MAX_BYTES). */
const PDF_MAX = 20 * 1024 * 1024;
/** A PowerPoint the desk may hand over, at most (the Worker's CONVERT_MAX_BYTES). */
const SLIDES_MAX = 40 * 1024 * 1024;
/** The phone's scrambled upload: the file plus a 12-byte IV and a 16-byte tag. */
const UPLOAD_MAX = SLIDES_MAX + 28;
const EXPORT_TIMEOUT_MS = 90000;
/** A phone's PowerPoint gets less: the Worker gives it 150 s in all (worker/src/cast.js
 * LOCAL_DEADLINE_MS), and one that has not finished in 45 s will not finish soon. The cloud
 * starts from zero, so the sooner it is told the better. */
const PHONE_TIMEOUT_MS = 45000;
/** A phone's job that has waited this long behind another PowerPoint job (the desk's import
 * runs up to 240 s) is handed to the cloud at once instead of at the Worker's 150 s. */
const PHONE_QUEUE_WAIT_MS = 20000;
/** A 'no PowerPoint' answer is asked again after this long (a 'yes' is kept). */
const NO_POWERPOINT_RECHECK_MS = 30000;
/** After PowerShell's 'exit', how long its output may still be arriving before 'close' (a
 * grandchild holding the pipes would otherwise keep 'close' away for ever). */
const CLOSE_GRACE_MS = 250;
const FETCH_TIMEOUT_MS = 60000;
/** The Worker's conversion ids (worker/src/cast.js CONV_ID_RE) and per-job keys. */
const CONV_ID_RE = /^c[a-z0-9]{16}$/;
const KEY_RE = /^[A-Za-z0-9_-]{43}$/;
const KINDS = ['pptx', 'ppt', 'odp'];

/**
 * The one PowerShell script, the same every time. It reads ONLY the environment for what
 * changes (AWANA_SLIDES_IN, AWANA_SLIDES_OUT) and prints:
 *   RUNNING:<0|1>  whether a PowerPoint was already running
 *   PID:<n>        a PowerPoint this script started (so a time-out can stop just that)
 *   DONE           the PDF is written
 *   ERROR:<words>  what went wrong (exit 1)
 * Open(file, ReadOnly msoTrue, Untitled msoFalse, WithWindow msoFalse). SaveAs ppSaveAsPDF (32)
 * leaves hidden slides out (checked with PowerPoint 16 on a deck with a hidden slide). Not
 * ExportAsFixedFormat: PowerShell's late binding cannot call it ("Cannot convert the 0 value
 * of type int to type Object", and a type mismatch through InvokeMember).
 */
const EXPORT_PS = [
  "$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'",
  '$before = @(Get-Process -Name POWERPNT -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })',
  '$wasRunning = $before.Count -gt 0',
  "[Console]::Out.WriteLine('RUNNING:' + [int]$wasRunning)",
  '$pp = $null; $p = $null; $oldSecurity = $null',
  'try {',
  '  $pp = New-Object -ComObject PowerPoint.Application',
  '  if (-not $wasRunning) {',
  '    foreach ($proc in @(Get-Process -Name POWERPNT -ErrorAction SilentlyContinue)) {',
  "      if ($before -notcontains $proc.Id) { [Console]::Out.WriteLine('PID:' + $proc.Id) }",
  '    }',
  '  }',
  '  $oldSecurity = $pp.AutomationSecurity',
  '  $pp.AutomationSecurity = 3',
  '  $p = $pp.Presentations.Open($env:AWANA_SLIDES_IN, -1, 0, 0)',
  '  $p.SaveAs([string]$env:AWANA_SLIDES_OUT, 32)',
  "  [Console]::Out.WriteLine('DONE')",
  '} catch {',
  "  [Console]::Out.WriteLine('ERROR:' + ($_.Exception.Message -replace '\\s+', ' '))",
  '  exit 1',
  '} finally {',
  '  if ($p) { try { $p.Close() } catch {}; [void][Runtime.InteropServices.Marshal]::ReleaseComObject($p) }',
  '  if ($pp) {',
  '    if ($null -ne $oldSecurity) { try { $pp.AutomationSecurity = $oldSecurity } catch {} }',
  '    if (-not $wasRunning) { try { $pp.Quit() } catch {} }',
  '    [void][Runtime.InteropServices.Marshal]::ReleaseComObject($pp)',
  '  }',
  '  [GC]::Collect(); [GC]::WaitForPendingFinalizers()',
  '}',
].join('\n');

/**
 * The ids of the POWERPNT processes running now (Windows' tasklist, arguments as an array);
 * [] on another system, null when they cannot be listed (then no PowerPoint is ever killed).
 * @param {typeof realExecFile} execFile @param {string} platform @returns {Promise<number[] | null>}
 */
function powerPointPids(execFile, platform) {
  if (platform !== 'win32') return Promise.resolve([]);
  return new Promise((resolve) => {
    try {
      execFile('tasklist', ['/FI', 'IMAGENAME eq POWERPNT.EXE', '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 10000 }, (err, stdout) => {
        if (err) { resolve(null); return; }
        resolve([...String(stdout || '').matchAll(/^"POWERPNT\.EXE","(\d+)"/gim)].map((m) => Number(m[1])));
      });
    } catch { resolve(null); }
  });
}

/**
 * On a time-out with no PID: the PowerPoints this run must have started (IP-20261202-14). Only
 * when the script said none was running (RUNNING:0) AND none was running before it started
 * (`before` an empty list): then every POWERPNT not in `before` is killed. Anything unknown
 * (no RUNNING line, a list that failed) kills nothing.
 * @param {{ running: string, before: number[] | null, list: () => Promise<number[] | null>, kill: (pid: number) => void, log: (...a: any[]) => void, what: string }} o
 */
async function killStrays({ running, before, list, kill, log, what }) {
  if (running !== '0' || !Array.isArray(before) || before.length) return;
  let now = null;
  try { now = await list(); } catch { now = null; }
  const strays = Array.isArray(now) ? now.filter((pid) => !before.includes(pid)) : [];
  for (const pid of strays) { try { kill(pid); } catch { /* already gone */ } }
  if (strays.length) log(`${what}: stopped ${strays.length} PowerPoint that hung before it was named`);
}

/** The working folders this app makes under the temp folder: mkdtemp's name plus 6 characters
 * (slides-local.js 'kvbc-slides-', deck-import.js 'kvbc-deck-'). Nothing else matches. */
const WORK_DIR_RE = /^kvbc-(slides|deck)-[A-Za-z0-9]{6}$/;
const WORK_DIR_MAX_AGE_MS = 10 * 60 * 1000;

/**
 * A presenter's deck is unscrambled into one of those folders for PowerPoint, and removed
 * in a `finally`. A crash or an update in the middle skips that, so at the display's start
 * and at Cast off any such folder older than 10 minutes is removed (a job takes 4 minutes at
 * the very most). Exact names only, real folders only (a link is never followed), never
 * logs a name. Returns how many went. Never throws.
 * @param {string} tmpDir @param {number} [now] @param {number} [maxAgeMs]
 */
function sweepWorkDirs(tmpDir, now = Date.now(), maxAgeMs = WORK_DIR_MAX_AGE_MS) {
  let removed = 0;
  let names = [];
  try { names = fs.readdirSync(tmpDir); } catch { return 0; }
  for (const name of names) {
    if (!WORK_DIR_RE.test(name)) continue;
    const dir = path.join(tmpDir, name);
    try {
      const st = fs.lstatSync(dir);
      if (!st.isDirectory() || st.isSymbolicLink() || now - st.mtimeMs < maxAgeMs) continue;
      fs.rmSync(dir, { recursive: true, force: true });
      removed += 1;
    } catch { /* locked (PowerPoint still has the file) or gone */ }
  }
  return removed;
}

class SlidesFailure extends Error {
  /** @param {string} reason @param {string} message */
  constructor(reason, message) { super(message); this.reason = reason; }
}

/** What a file is from its first bytes: 'zip' (.pptx, .odp), 'ole' (.ppt) or ''. @param {Uint8Array} b */
function magic(b) {
  if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) return 'zip';
  if (b.length >= 8 && b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0 && b[4] === 0xa1 && b[5] === 0xb1 && b[6] === 0x1a && b[7] === 0xe1) return 'ole';
  return '';
}

/** Does the file look like what its name says? @param {Uint8Array} b @param {string} kind */
function looksLike(b, kind) {
  return kind === 'ppt' ? magic(b) === 'ole' : magic(b) === 'zip';
}

/** The kind from a file name ('' when it is not one PowerPoint should open). @param {unknown} name */
function kindOf(name) {
  const m = /\.([a-z]+)$/i.exec(String(name || ''));
  const k = m ? m[1].toLowerCase() : '';
  return KINDS.includes(k) ? k : '';
}

/** Bytes from the bridge (a Uint8Array, an ArrayBuffer or a Buffer), or null. @param {unknown} v */
function asBytes(v) {
  if (v instanceof Uint8Array) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  return null;
}

const isPdf = (b) => b.length >= 5 && Buffer.from(b.subarray(0, 5)).toString('latin1') === '%PDF-';

/**
 * Open the presenter's scrambling: 12-byte IV, then AES-256-GCM ciphertext with its 16-byte
 * tag at the end (the WebCrypto layout); the key is 32 bytes in base64url.
 * @param {Uint8Array} raw @param {string} key
 */
function openUpload(raw, key) {
  if (!KEY_RE.test(String(key || ''))) throw new SlidesFailure('key', 'No key for the upload.');
  if (raw.length < 12 + 16 + 1) throw new SlidesFailure('type', 'The upload is empty.');
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(key, 'base64url'), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(raw.length - 16));
    return new Uint8Array(Buffer.concat([d.update(raw.subarray(12, raw.length - 16)), d.final()]));
  } catch {
    throw new SlidesFailure('key', 'The upload could not be opened with its key.');
  }
}

/**
 * @param {{
 *   log?: (...parts: any[]) => void,
 *   tempDir?: string,
 *   platform?: string,
 *   spawn?: typeof realSpawn,
 *   execFile?: typeof realExecFile,
 *   kill?: (pid: number) => void,
 *   fetch?: typeof fetch,
 *   timeoutMs?: number,
 * }} [deps]
 */
function createSlidesLocal(deps = {}) {
  const log = deps.log || (() => {});
  const platform = deps.platform || process.platform;
  const spawn = deps.spawn || realSpawn;
  const execFile = deps.execFile || realExecFile;
  const kill = deps.kill || ((pid) => process.kill(pid));
  const tempDir = deps.tempDir || os.tmpdir();
  const fetchFn = deps.fetch || ((...a) => globalThis.fetch(...a));
  const listPowerPoint = deps.listPowerPoint || (() => powerPointPids(execFile, platform));
  const closeGraceMs = deps.closeGraceMs ?? CLOSE_GRACE_MS;
  const now = deps.now || (() => Date.now());
  const phoneQueueWaitMs = deps.phoneQueueWaitMs ?? PHONE_QUEUE_WAIT_MS;
  /** @type {Promise<boolean> | null} */
  let available = null;
  let availableYes = false;
  let availableAt = 0;
  let chain = Promise.resolve();

  /** True when Microsoft PowerPoint is installed (HKCR\\PowerPoint.Application\\CurVer). A 'yes'
   * is kept for good; a 'no' (or a registry call that timed out) is asked again after 30 s,
   * so a PowerPoint installed or repaired later is noticed without restarting the app. */
  function powerPointAvailable() {
    if (!available || (!availableYes && now() - availableAt >= NO_POWERPOINT_RECHECK_MS)) {
      availableAt = now();
      availableYes = false;
      const asked = platform !== 'win32' ? Promise.resolve(false) : new Promise((resolve) => {
        try {
          execFile('reg', ['query', 'HKCR\\PowerPoint.Application\\CurVer'], { windowsHide: true, timeout: 10000 }, (err) => resolve(!err));
        } catch { resolve(false); }
      });
      available = asked;
      asked.then((yes) => { if (available === asked) availableYes = yes === true; });
    }
    return available;
  }

  /** Run fn after every conversion before it (one PowerPoint at a time). */
  function queued(fn) {
    const run = chain.then(fn, fn);
    chain = run.then(() => {}, () => {});
    return run;
  }

  /** One PowerShell run: resolves when DONE was printed and the process ended well.
   * `before`: the POWERPNT ids running before it started (powerPointPids). */
  function runExport(env, timeoutMs, before = null) {
    return new Promise((resolve, reject) => {
      const encoded = Buffer.from(EXPORT_PS, 'utf16le').toString('base64');
      let child;
      try {
        child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
          { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } });
      } catch (err) { reject(new SlidesFailure('convert', `PowerShell could not start: ${err && err.message}`)); return; }
      const ours = new Set();
      let done = false;
      let out = '';
      let err = '';
      let running = '';
      let timedOut = false;
      let settled = false;
      let graceTimer = null;
      const timer = setTimeout(async () => {
        timedOut = true;
        // Only a PowerPoint this run started; never one that was already open.
        for (const pid of ours) { try { kill(pid); } catch { /* already gone */ } }
        if (!ours.size) await killStrays({ running, before, list: listPowerPoint, kill, log, what: 'slides' });
        try { child.kill(); } catch { /* gone */ }
      }, timeoutMs);
      child.stdout?.setEncoding?.('utf8');
      child.stdout?.on('data', (chunk) => {
        out += String(chunk);
        let nl;
        while ((nl = out.indexOf('\n')) >= 0) {
          const line = out.slice(0, nl).trim();
          out = out.slice(nl + 1);
          if (line.startsWith('PID:')) { const pid = Number(line.slice(4)); if (Number.isInteger(pid) && pid > 0) ours.add(pid); }
          else if (line === 'DONE') done = true;
          else if (line.startsWith('ERROR:') && !err) err = line.slice(6);
          else if (line.startsWith('RUNNING:')) { running = line.slice(8); log('slides: PowerPoint was', line === 'RUNNING:1' ? 'already open' : 'not open'); }
        }
      });
      child.stderr?.on('data', () => { /* PowerShell's own noise; the script prints ERROR: */ });
      child.on('error', (e) => { settled = true; clearTimeout(timer); clearTimeout(graceTimer); reject(new SlidesFailure('convert', `PowerShell failed: ${e && e.message}`)); });
      // Decided on 'close', once every line of the output is read (IP-20261202-14: 'exit' can
      // come before the last DONE line); a 'close' that never follows 'exit' waits CLOSE_GRACE_MS.
      const finish = (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearTimeout(graceTimer);
        if (out.trim() === 'DONE') done = true;
        if (timedOut) reject(new SlidesFailure('convert', 'PowerPoint took too long.'));
        else if (code === 0 && done) resolve();
        else reject(new SlidesFailure('convert', `PowerPoint could not make the PDF (exit ${code}). ${err.replace(/\s+/g, ' ').slice(0, 300)}`));
      };
      child.on('exit', (code) => { if (!settled) graceTimer = setTimeout(() => finish(code), closeGraceMs); });
      child.on('close', (code) => finish(code));
    });
  }

  /**
   * The PDF of a PowerPoint, made by PowerPoint (queued: one at a time).
   * @param {Uint8Array} bytes @param {string} ext 'pptx' | 'ppt' | 'odp'
   * @param {{ timeoutMs?: number }} [o]
   * @returns {Promise<Uint8Array>}
   */
  function exportPdf(bytes, ext, { timeoutMs = deps.timeoutMs || EXPORT_TIMEOUT_MS, maxWaitMs = 0 } = {}) {
    // maxWaitMs (a phone's job): when the job has not started after this long, because a
    // desk import or another job holds the one PowerPoint, answer 'busy' now. The Worker
    // then gives the job to the cloud at once instead of at its 150 s. The job, when its
    // turn finally comes, sees it was given up and does nothing.
    let abandoned = false;
    let started = false;
    let waitTimer = null;
    const gaveUp = maxWaitMs > 0 ? new Promise((_, reject) => {
      waitTimer = setTimeout(() => {
        if (started) return;
        abandoned = true;
        log(`slides: a job waited over ${Math.round(maxWaitMs / 1000)} s behind another PowerPoint job`);
        reject(new SlidesFailure('busy', 'PowerPoint is busy with another file.'));
      }, maxWaitMs);
    }) : null;
    if (gaveUp) gaveUp.catch(() => {});
    const run = queued(async () => {
      started = true;
      clearTimeout(waitTimer);
      if (abandoned) throw new SlidesFailure('busy', 'PowerPoint is busy with another file.');
      if (!KINDS.includes(ext)) throw new SlidesFailure('type', 'That file is not a PowerPoint.');
      if (!(await powerPointAvailable())) throw new SlidesFailure('no-powerpoint', 'PowerPoint is not installed here.');
      const dir = await fsp.mkdtemp(path.join(tempDir, 'kvbc-slides-'));
      try {
        const input = path.join(dir, `in.${ext}`);
        const output = path.join(dir, 'out.pdf');
        await fsp.writeFile(input, bytes);
        const before = await listPowerPoint();
        const started = Date.now();
        await runExport({ AWANA_SLIDES_IN: input, AWANA_SLIDES_OUT: output }, timeoutMs, before);
        const pdf = new Uint8Array(await fsp.readFile(output));
        log(`slides: PowerPoint made ${pdf.length} bytes in ${Date.now() - started} ms`);
        if (!isPdf(pdf)) throw new SlidesFailure('convert', 'PowerPoint made something that is not a PDF.');
        if (pdf.length <= PDF_MAX) return pdf;
        // Over 20 MB: the cloud's converter tries smaller pictures (both callers fall back to it).
        throw new SlidesFailure('too-big', 'The slides are over 20 MB.');
      } finally {
        await fsp.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch(() => log('slides: could not delete the working folder'));
      }
    });
    if (!gaveUp) return run;
    run.then(() => clearTimeout(waitTimer), () => clearTimeout(waitTimer));
    return Promise.race([run, gaveUp]);
  }

  /**
   * The desk's own file (trusted): { ok: true, pdf } or { ok: false, reason }.
   * @param {unknown} bytes @param {unknown} name
   */
  async function convertSlides(bytes, name) {
    const b = asBytes(bytes);
    const kind = kindOf(name);
    if (!b || !kind || !looksLike(b, kind)) return { ok: false, reason: 'type' };
    if (b.length > SLIDES_MAX) return { ok: false, reason: 'too-big' };
    // Only a .pptx can be checked for links outside it (IP-20261202-02): an old .ppt or an
    // .odp, or a .pptx that links out, is made by the cloud's sandboxed job instead.
    if (kind !== 'pptx') { log('slides: the desk\'s file is not a .pptx; the cloud makes it'); return { ok: false, reason: 'type' }; }
    if (linksOutside(b)) { log('slides: the desk\'s PowerPoint links outside itself; the cloud makes it'); return { ok: false, reason: 'type' }; }
    try {
      return { ok: true, pdf: await exportPdf(b, kind) };
    } catch (e) {
      const reason = e instanceof SlidesFailure ? e.reason : 'convert';
      log('slides: the desk\'s PowerPoint was not made:', reason, e && e.message);
      return { ok: false, reason };
    }
  }

  /**
   * A phone's PowerPoint the Worker handed to this computer (the TV page's ring).
   * @param {unknown} id @param {{ base: string, session: string | null }} where
   * @returns {Promise<{ ok: boolean, reason?: string }>}
   */
  async function convertRemote(id, { base, session } = /** @type {any} */ ({})) {
    if (!CONV_ID_RE.test(String(id || ''))) return { ok: false, reason: 'id' };
    if (typeof session !== 'string' || !session || typeof base !== 'string' || !/^https:\/\/[^\s/?#]+\/api$/.test(base)) return { ok: false, reason: 'signed-out' };
    const url = `${base}/v1/cast/screen/convert/${id}`;
    const auth = { Authorization: `Bearer ${session}` };
    const call = (p, init = {}) => fetchFn(url + p, { ...init, headers: { ...auth, ...(init.headers || {}) }, cache: 'no-store', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    let res;
    try { res = await call('/job'); } catch { log('slides: the phone\'s upload could not be read (no answer)'); return { ok: false, reason: 'unreachable' }; }
    // 404: the job is not ours (already made, gone to the cloud, or the room closed). Leave it.
    if (res.status === 404) { log('slides: the phone\'s upload is not waiting (404)'); return { ok: false, reason: 'gone' }; }
    try {
      if (!res.ok) throw new SlidesFailure('convert', `Could not read the upload (HTTP ${res.status}).`);
      const key = res.headers.get('X-Convert-Key') || '';
      const raw = new Uint8Array(await res.arrayBuffer());
      if (raw.length > UPLOAD_MAX) throw new SlidesFailure('too-big', 'The upload is too big.');
      log(`slides: the phone's upload, ${raw.length} bytes`);
      const file = openUpload(raw, key);
      // Untrusted: a .pptx only (a zip PowerPoint opens; never an old binary .ppt).
      if (magic(file) !== 'zip') throw new SlidesFailure('type', 'Not a .pptx.');
      // A picture or object linked to \\server\file would make Windows connect out while
      // PowerPoint draws it (IP-20261202-02): never opened here; the cloud's sandboxed job,
      // with no network, makes it.
      if (linksOutside(file)) throw new SlidesFailure('type', 'The PowerPoint links to files outside it.');
      const pdf = await exportPdf(file, 'pptx', { timeoutMs: deps.timeoutMs || PHONE_TIMEOUT_MS, maxWaitMs: phoneQueueWaitMs });
      // The speaker notes, sealed with the same key, BEFORE the slides (the cloud job's
      // order); optional: a notes problem never stops the slides.
      try {
        const sealed = await sealNotes(notesFromPptx(file), key);
        if (sealed) {
          const r = await call('/notes', { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: sealed });
          log(`slides: sent the notes, ${sealed.length} bytes: HTTP ${r.status}`);
        }
      } catch { log('slides: the notes could not be sent; the slides go up without them'); }
      const put = await call('/result', { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: pdf });
      log(`slides: sent the slides, ${pdf.length} bytes: HTTP ${put.status}`);
      if (!put.ok) throw new SlidesFailure('convert', `The church service did not take the PDF (HTTP ${put.status}).`);
      return { ok: true };
    } catch (e) {
      const reason = e instanceof SlidesFailure ? e.reason : 'convert';
      log('slides: the phone\'s PowerPoint was not made here:', reason, e && e.message);
      // The Worker hands it to the cloud (its own reason words stay the cloud's).
      try {
        const r = await call('/failed', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: 'convert' }) });
        log(`slides: handed to the cloud: HTTP ${r.status}`);
      } catch { log('slides: could not hand it to the cloud; the phone\'s own wait does'); }
      return { ok: false, reason };
    }
  }

  // queued is handed to deck-import.js too, so every PowerPoint job waits its turn.
  /** Remove old working folders (see sweepWorkDirs); logs only a count. */
  function sweepOld() {
    const n = sweepWorkDirs(tempDir, now());
    if (n) log(`slides: removed ${n} old working folder${n === 1 ? '' : 's'} left behind`);
    return n;
  }

  return { powerPointAvailable, exportPdf, convertSlides, convertRemote, queued, sweepOld };
}

module.exports = {
  createSlidesLocal, openUpload, kindOf, magic, powerPointPids, killStrays,
  EXPORT_PS, sweepWorkDirs, WORK_DIR_RE, CLOSE_GRACE_MS, PDF_MAX, SLIDES_MAX, EXPORT_TIMEOUT_MS, PHONE_TIMEOUT_MS, PHONE_QUEUE_WAIT_MS, CONV_ID_RE, SlidesFailure,
};
