// Writing a file so a crash or a locked file never leaves half of it: write a ".tmp" beside
// it, flush it, then rename over the target. On Windows Defender or the indexer can hold the
// target for a moment (EPERM/EBUSY/EACCES), so the rename is tried again a few times. One
// copy for the data files (server/config.js), the job journal, the secret store and the
// station keys. Synchronous, like the callers.
'use strict';

const fs = require('fs');

const RETRYABLE = ['EPERM', 'EBUSY', 'EACCES'];

/** fs.renameSync that waits a little and tries again (up to 6 times) when Windows has the file. */
function renameWithRetrySync(from, to) {
  for (let attempt = 1; ; attempt++) {
    try { fs.renameSync(from, to); return; } catch (e) {
      if (attempt >= 6 || !RETRYABLE.includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50 * attempt);
    }
  }
}

/**
 * Writes `data` (a string or Buffer) to `file` through `file.tmp`. Throws when it cannot,
 * after taking the .tmp file away: a failed save leaves the old file and no stray .tmp.
 * @param {string} file @param {string | Buffer} data
 */
function writeFileAtomicSync(file, data) {
  const tmp = `${file}.tmp`;
  try {
    const fd = fs.openSync(tmp, 'w');
    try {
      if (typeof data === 'string') fs.writeSync(fd, data, null, 'utf8'); else fs.writeSync(fd, data);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    renameWithRetrySync(tmp, file);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* nothing to remove */ }
    throw e;
  }
}

module.exports = { renameWithRetrySync, writeFileAtomicSync };
