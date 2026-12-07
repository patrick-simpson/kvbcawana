// Read/merge/write of config.json, split out of main.js so it can be tested
// without booting Electron.
//
// WHY THIS IS ITS OWN MODULE
//
// config.json has several writers with very different views of it. The print
// server owns the security and realtime keys (displayKey, syncUrl/syncSession,
// the slides token, old phonePin/lanAccess leftovers), the operator schedule, and
// assorted preferences (historyRetentionDays, connectCard,
// connectCardAutoFirstTimer, connectCardGreeting, worksheetPrinter,
// firstTimerInverted, labelFooter, labelTemplates). The Electron setup wizard
// owns exactly three:
// printerName, checkinUrl, launchOnBoot.
//
// The Electron writer used to do a bare whole-file `writeFileSync(path,
// JSON.stringify(config))` with the renderer's three-key object. So a single
// click on Save in the settings window deleted every server-owned key, and
// because the caller restarts the server immediately afterwards, the loss went
// live at once: the lobby display lost its display key and sync sign-in; and
// late arrivals stopped being routed because the schedule was gone. The
// realistic trigger is the worst possible moment — the printer jams mid-event,
// a volunteer opens Settings to pick the backup printer, and clicks Save.
//
// So: writes are always a MERGE of a patch over what is on disk, and always
// tmp + fsync + rename, so a crash mid-write cannot truncate the file either.
//
// AND A DAMAGED FILE IS RECOVERED, NOT WRITTEN OVER (7.11.1). A truncated
// config.json (a power cut mid-write, by this app or by the print server, which
// used to write it in place) read as "no config", so Save merged the three
// wizard keys over {} and the PIN, display key and sync sign-in were gone.
// Every write now keeps the file it replaces as config.json.bak; a read that
// fails restores that backup; a file that cannot be read and has no usable
// backup is moved aside (config.json.damaged-<time>), so what it held can still
// be copied back by hand.
const fs = require('fs');
const path = require('path');

const bakPath = (configPath) => `${configPath}.bak`;

function parseConfig(text) {
  const parsed = JSON.parse(text);
  // A JSON scalar or array is not a config. Treat it like a missing file
  // rather than merging a patch into it and writing something nonsensical.
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
  return parsed;
}

// The config on disk, or null when there is none to be read. A file that
// cannot be read is restored from its .bak when that parses; the restored
// config is returned. Nothing is moved aside here: reading never destroys.
function loadConfig(configPath) {
  return migrateConfig(readConfig(configPath));
}

// The file as it is on disk (loadConfig lays the check-in page move over it).
function readConfig(configPath) {
  let text;
  try { text = fs.readFileSync(configPath, 'utf8'); } catch { return null; }
  try {
    const parsed = parseConfig(text);
    if (parsed) return parsed;
  } catch { /* damaged: try the backup */ }
  try {
    const bak = parseConfig(fs.readFileSync(bakPath(configPath), 'utf8'));
    if (bak) {
      fs.copyFileSync(bakPath(configPath), configPath);
      return bak;
    }
  } catch { /* no usable backup */ }
  return null;
}

// Merge `patch` over the on-disk config and persist the result. Returns the
// merged object — callers must act on THIS, not on the patch, because the patch
// on its own is missing everything the server needs to start.
function saveConfig(configPath, patch) {
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  let base = loadConfig(configPath);
  if (base === null && fs.existsSync(configPath)) {
    // Damaged, and no backup could stand in for it: keep it, under another
    // name, rather than write the patch over whatever it still holds.
    const aside = `${configPath}.damaged-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    try { fs.renameSync(configPath, aside); } catch { /* the write below replaces it */ }
    base = {};
  }
  const merged = Object.assign({}, base || {}, patch || {});
  const tmp = `${configPath}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeSync(fd, JSON.stringify(merged, null, 2), null, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  // The file being replaced is the last good one: it becomes the backup.
  try { if (fs.existsSync(configPath)) fs.copyFileSync(configPath, bakPath(configPath)); } catch { /* best effort */ }
  fs.renameSync(tmp, configPath);
  return merged;
}

/**
 * What the setup wizard may change: its own three keys, each of the right
 * type. The renderer is a web page; whatever else it sends (PIN, sync
 * session, display key, schedule) is dropped, never merged into config.json.
 * @param {unknown} patch
 * @returns {{printerName?: string, checkinUrl?: string, launchOnBoot?: boolean}}
 */
function wizardPatch(patch) {
  const p = patch && typeof patch === 'object' ? /** @type {Record<string, unknown>} */ (patch) : {};
  const out = {};
  if (typeof p.printerName === 'string' && p.printerName.length <= 200) out.printerName = p.printerName;
  if (typeof p.checkinUrl === 'string' && p.checkinUrl.length <= 2000) out.checkinUrl = p.checkinUrl;
  if (typeof p.launchOnBoot === 'boolean') out.launchOnBoot = p.launchOnBoot;
  return out;
}

// ── The check-in page (owner 2026-11-29) ──────────────────────────────────────
// The app opens the check-in page in Chrome at start and from the tray. Until
// now its default was TwoTimTwo's own check-in page, but since KVBC Awana
// 10.0.0 check-in happens ONLY at the church's page: a child checked in on
// TwoTimTwo's page gets no label. So the default is the church's page, and a
// computer still holding TwoTimTwo's address is moved over when its config is
// read (any form of kvbchurch.twotimtwo.com/clubber/checkin, with or without
// "?#"). Any other address someone typed is left alone.
const CHECKIN_URL = 'https://awana.kvbchurch.org/checkin';
const OLD_CHECKIN = /^https?:\/\/kvbchurch\.twotimtwo\.com\/clubber\/checkin\/?\??#?$/i;

/** True for TwoTimTwo's check-in address, the app's old default. */
function isOldCheckinUrl(value) {
  return typeof value === 'string' && OLD_CHECKIN.test(value.trim());
}

/**
 * The config with TwoTimTwo's check-in address swapped for the church's. A new
 * object when something changed, the same one otherwise.
 * @template T
 * @param {T} cfg
 * @returns {T}
 */
function migrateConfig(cfg) {
  if (!cfg || typeof cfg !== 'object' || !isOldCheckinUrl(/** @type {any} */ (cfg).checkinUrl)) return cfg;
  return { ...cfg, checkinUrl: CHECKIN_URL };
}

/**
 * Called once at start: writes the move to the church's check-in page into
 * config.json (a merge, like every other write), so the print server and the
 * status window read the new address too. True when it wrote.
 * @param {string} configPath
 */
function migrateConfigFile(configPath) {
  const before = readConfig(configPath);
  if (!before || !isOldCheckinUrl(before.checkinUrl)) return false;
  saveConfig(configPath, { checkinUrl: CHECKIN_URL });
  return true;
}

/**
 * The copy of the config the status window's page may see: everything but the sign-in
 * secrets (the sync session, the display key and any other secret-looking key). The page
 * only reads the check-in address, the printer and the start-with-Windows choice.
 * @param {any} config
 */
function rendererView(config) {
  if (!config || typeof config !== 'object') return config;
  const out = {};
  for (const [k, v] of Object.entries(config)) {
    if (/session|secret|key|token|password|passphrase|^pin$/i.test(k)) continue;
    out[k] = v;
  }
  return out;
}

module.exports = { rendererView, loadConfig, saveConfig, wizardPatch, CHECKIN_URL, isOldCheckinUrl, migrateConfig, migrateConfigFile };
