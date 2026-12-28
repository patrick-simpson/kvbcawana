import { useCallback, useEffect, useState } from 'react';
import { syncAuthed } from '../../hooks/useSync.js';
import { driveCopiesWords, statusLines } from '../../lib/grandPrixPrints.js';
import { gpLeaderPrint } from '../../../../shared/gpPrintJob.js';

// The leaders' card's print and Drive part (owner 2026-12-11; worker/src/gpjobs.js, routes.md
// 10.33): per sign-up "Printed ✓ / #50 not printed yet / not set up / failed" and "Saved to Drive ✓" (by car numbers,
// no names), and "Print race sheets downstairs" for the racers a leader ticks: the stack (the
// same cover) is made in THIS browser and sealed before it leaves. Mounted by the Grand Prix card
// (grandPrix.jsx): <GrandPrixPrints admin={admin} rows={rows} loadKit={loadSheetKit} />, `rows`
// the opened names (null while locked: the statuses still show), `loadKit` the card's sheet files.

const OUTCOME = {
  sent: 'Sent to the downstairs printer.',
  off: 'Printing is not set up (PRINT_DISPATCH_TOKEN, worker/README.md).',
  busy: 'Too many prints today. Try again tomorrow.',
  failed: 'That did not print. Try again.',
};

/** @param {{ admin: any, rows: any[] | null, loadKit: () => Promise<any> }} p */
export function GrandPrixPrints({ admin, rows, loadKit }) {
  const [status, setStatus] = useState(/** @type {any} */ (null));
  const [picked, setPicked] = useState(/** @type {Set<number>} */ (new Set()));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const [tick, setTick] = useState(0);
  const load = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    let live = true;
    (async () => {
      const r = await syncAuthed('/v1/grandprix/jobs/status');
      if (live && r.ok) setStatus(r.body);
    })();
    return () => { live = false; };
  }, [tick, admin]);

  const lines = statusLines(admin, status);
  const racers = (rows || []).filter((r) => r.first !== '(sealed)');
  const toggle = (/** @type {number} */ i) => setPicked((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  const max = status?.limits?.pages || 40;

  const print = async () => {
    const list = racers.filter((_, i) => picked.has(i)).map((r) => ({ first: r.first, last: r.last, league: r.leagueId, pays: Boolean(r.fee), car: r.car }));
    if (!list.length) return;
    setBusy(true);
    setNote('Making the PDF…');
    try {
      const kit = await loadKit();
      const call = async (/** @type {string} */ method, /** @type {string} */ path, /** @type {any} */ body) => {
        const r = await syncAuthed(path, { method, body });
        return { status: r.status, body: r.body };
      };
      const out = await gpLeaderPrint({ call, season: admin.season, kit, racers: list });
      setNote(OUTCOME[out] || OUTCOME.failed);
      if (out === 'sent') setPicked(new Set());
      load();
    } catch {
      setNote(OUTCOME.failed);
    } finally { setBusy(false); }
  };

  return (
    <div className="gp-prints">
      <h4>Printed and saved</h4>
      {status && !status.ready ? <p className="hint">Printing is not set up yet (PRINT_DISPATCH_TOKEN).</p> : null}
      {driveCopiesWords(status?.drive) ? <p className="hint">{driveCopiesWords(status?.drive)}</p> : null}
      {lines.length ? (
        <ul className="gp-print-list">
          {lines.map((l) => <li key={l.id}><b>{l.cars || 'No cars'}</b>{l.print || l.drive ? `: ${[l.print, l.drive].filter(Boolean).join(', ')}` : ''}</li>)}
        </ul>
      ) : <p className="hint">No sign-ups yet.</p>}
      {racers.length ? <p className="hint">A racer added or changed later doesn’t print by itself. Tick them below.</p> : null}
      {racers.length ? (
        <fieldset className="gp-fieldset">
          <legend>Print race sheets downstairs</legend>
          {racers.map((r, i) => (
            <label key={`${r.signup}-${r.car}-${i}`} className="gp-pick">
              <input type="checkbox" checked={picked.has(i)} onChange={() => toggle(i)} />
              {' '}{r.car === null ? 'At check-in' : `#${r.car}`} {r.first} {r.last}
            </label>
          ))}
          <button type="button" className="ghost section-jump" disabled={busy || !picked.size || picked.size > max || (status && !status.ready)} onClick={print}>
            {busy ? 'Sending…' : `Print race sheets downstairs${picked.size ? ` (${picked.size})` : ''}`}
          </button>
          {picked.size > max ? <p className="hint hint--warn">At most {max} at once.</p> : null}
        </fieldset>
      ) : null}
      {note ? <p className="hint" role="status">{note}</p> : null}
    </div>
  );
}
