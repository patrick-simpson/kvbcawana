import { useCallback, useEffect, useState } from 'react';
import { syncAuthed } from '../../hooks/useSync.js';
import { driveCopiesWords, statusLines } from '../../lib/grandPrixPrints.js';
import { gpLeaderPrint } from '../../../../shared/gpPrintJob.js';

// The leaders' card's print and Drive part (owner 2026-12-11; worker/src/gpjobs.js, routes.md
// 10.33): per sign-up "Printed ✓ / 1 race sheet is missing (#50) / not set up / failed" and "Saved to Drive ✓" (by car numbers,
// no names), and "Print race sheets downstairs" for the racers a leader ticks: the stack (the
// same cover) is made in THIS browser and sealed before it leaves. Mounted by the Grand Prix card
// (grandPrix.jsx): <GrandPrixPrints admin={admin} rows={rows} loadKit={loadSheetKit} onAdmin={setAdmin} />,
// `rows` the opened names (null while locked: the statuses still show), `loadKit` the card's sheet files,
// `onAdmin` takes the sign-ups as read again after a print.

const OUTCOME = {
  sent: 'Sent to the downstairs printer.',
  off: 'Printing is not set up (PRINT_DISPATCH_TOKEN, worker/README.md).',
  busy: 'Too many prints today. Try again tomorrow.',
  failed: 'That did not print. Try again.',
};

const CHANGED = 'The list has changed since you opened it. Check it before you print again.';

/** A racer as the leader ticked them: gone from the ticks once their family changes the sign-up. @param {any} r */
const pickKey = (r) => `${r.signup}/${r.i}/${r.changedAt}`;

/**
 * Is this racer still in the sign-ups as the Worker knows them for a print (gpjobs.js startLeader), and
 * their sign-up not changed since? A change may have given them another name. @param {any[]} signups @param {any} r
 */
const stillThere = (signups, r) => {
  const s = signups.find((x) => x.id === r.signup);
  return Boolean(s) && s.changedAt === r.at;
};

/** @param {{ admin: any, rows: any[] | null, loadKit: () => Promise<any>, onAdmin?: (admin: any) => void }} p */
export function GrandPrixPrints({ admin, rows, loadKit, onAdmin }) {
  const [status, setStatus] = useState(/** @type {any} */ (null));
  const [picked, setPicked] = useState(/** @type {Set<string>} */ (new Set()));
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
  const chosen = racers.filter((r) => picked.has(pickKey(r)));
  const toggle = (/** @type {string} */ k) => setPicked((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const max = status?.limits?.pages || 40;

  const print = async () => {
    const list = chosen.map((r) => ({ first: r.first, last: r.last, league: r.leagueId, pays: Boolean(r.fee), car: r.car, signup: r.signup, i: r.i, at: r.changedAt }));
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
      // The sign-ups again too: a print from an old list may have an old name on it, and is not counted for a racer without a number, so the leader hears of it.
      const fresh = await syncAuthed('/v1/grandprix/admin');
      if (fresh.ok && fresh.body?.signups) {
        if (!list.every((r) => stillThere(fresh.body.signups, r))) setNote(`${OUTCOME[out] || OUTCOME.failed} ${CHANGED}`);
        onAdmin?.(fresh.body);
      }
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
          {lines.map((l) => <li key={l.id}><b>{l.cars || 'No cars'}</b>{l.print || l.drive ? `: ${[l.print, l.drive].filter(Boolean).join(', ').replace('., ', '. ')}` : ''}</li>)}
        </ul>
      ) : <p className="hint">No sign-ups yet.</p>}
      {racers.length ? (
        <fieldset className="gp-fieldset">
          <legend>Print race sheets downstairs</legend>
          {racers.map((r, i) => (
            <label key={`${r.signup}-${r.car}-${i}`} className="gp-pick">
              <input type="checkbox" checked={picked.has(pickKey(r))} onChange={() => toggle(pickKey(r))} />
              {' '}{r.car === null ? 'At check-in' : `#${r.car}`} {r.first} {r.last}
            </label>
          ))}
          <button type="button" className="ghost section-jump" disabled={busy || !chosen.length || chosen.length > max || (status && !status.ready)} onClick={print}>
            {busy ? 'Sending…' : `Print race sheets downstairs${chosen.length ? ` (${chosen.length})` : ''}`}
          </button>
          {chosen.length > max ? <p className="hint hint--warn">At most {max} at once.</p> : null}
        </fieldset>
      ) : null}
      {note ? <p className="hint" role="status">{note}</p> : null}
    </div>
  );
}
