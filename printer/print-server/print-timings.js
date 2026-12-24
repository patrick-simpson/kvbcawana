'use strict';
// How long a label takes (13.0.0, owner review 2026-12-24: "nothing records how long a label takes, so every
// speed decision is a guess"). The last 200 labels, NUMBERS ONLY: milliseconds to draw the label, to wait for
// its turn at the printer, to print it, and whether the warm PowerShell helper did it. No name, no job id, no
// time of day, so nothing here can say who a label was for. Kept in memory, and in one small file in the data
// folder so the numbers survive a restart; /health shows p50 and p95 (server/updates.js).
//
// It never stands in the way of a label: record() never throws, and a file that will not save or load only
// means the numbers start again.

const KEEP = 200;
const SAVE_AFTER_MS = 5000;
const FIELDS = ['draw', 'turn', 'print'];

/** A whole number of milliseconds, 0 to an hour, or null. */
function ms(v) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.min(Math.round(n), 3600 * 1000) : null;
}

/** The value at fraction `q` (0.5, 0.95) of the sorted numbers, nearest-rank. */
function percentile(sorted, q) {
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
}

/**
 * @param {{ load?: () => unknown, save?: (text: string) => void,
 *   setTimer?: (fn: () => void, ms: number) => any, keep?: number }} [o]
 */
function createPrintTimings(o = {}) {
  const keep = o.keep || KEEP;
  const setTimer = o.setTimer || ((fn, wait) => { const t = setTimeout(fn, wait); if (t.unref) t.unref(); return t; });
  /** @type {{ draw: number|null, turn: number|null, print: number|null, warm: boolean|null }[]} */
  let rows = [];
  let loaded = false;
  let timer = null;

  function ensureLoaded() {
    if (loaded) return;
    loaded = true;
    try {
      const raw = o.load ? o.load() : null;
      const list = raw && Array.isArray(raw.rows) ? raw.rows : [];
      rows = list.map(clean).filter(Boolean).slice(-keep);
    } catch { rows = []; }
  }

  function clean(r) {
    if (!r || typeof r !== 'object') return null;
    const row = { draw: ms(r.draw), turn: ms(r.turn), print: ms(r.print), warm: typeof r.warm === 'boolean' ? r.warm : null };
    return FIELDS.every((f) => row[f] === null) ? null : row;
  }

  function saveSoon() {
    if (timer || !o.save) return;
    timer = setTimer(() => {
      timer = null;
      try { o.save(JSON.stringify({ rows })); } catch { /* the numbers are only numbers */ }
    }, SAVE_AFTER_MS);
  }

  /** One finished label. @param {{ draw?: number, turn?: number, print?: number, warm?: boolean }} t */
  function record(t) {
    try {
      ensureLoaded();
      const row = clean(t);
      if (!row) return;
      rows.push(row);
      if (rows.length > keep) rows = rows.slice(-keep);
      saveSoon();
    } catch { /* never in the way of a label */ }
  }

  /** What /health shows: counts and p50, p95 of each step; numbers only. */
  function summary() {
    try {
      ensureLoaded();
      const out = { labels: rows.length, warm: rows.filter((r) => r.warm === true).length, cold: rows.filter((r) => r.warm === false).length };
      for (const f of FIELDS) {
        const sorted = rows.map((r) => r[f]).filter((v) => v !== null).sort((a, b) => a - b);
        out[f] = { p50: percentile(sorted, 0.5), p95: percentile(sorted, 0.95) };
      }
      return out;
    } catch { return { labels: 0, warm: 0, cold: 0, draw: { p50: null, p95: null }, turn: { p50: null, p95: null }, print: { p50: null, p95: null } }; }
  }

  return { record, summary, _rows: () => rows };
}

module.exports = { createPrintTimings, percentile, KEEP };
