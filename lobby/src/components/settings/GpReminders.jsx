import { useEffect, useState } from 'react';
import { syncAuthed } from '../../hooks/useSync.js';

// The build-day reminder's line on the leaders' Grand Prix card (worker/src/gpreminder.js,
// routes.md 10.32): "Build-day reminders: N waiting · sends Sat, Feb 27 at 10 AM" and
// "Send a test to me" (the Awana mailbox). Counts and a time only; never an address.
// Mount it inside the Grand Prix card: <GpReminders tick={tick} /> (tick = the card's reload counter).

/** @param {{ tick?: number }} p */
export function GpReminders({ tick = 0 }) {
  const [st, setSt] = useState(/** @type {any} */ (null));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    syncAuthed('/v1/grandprix/reminders').then((r) => { if (live) setSt(r.ok && r.body ? r.body : null); });
    return () => { live = false; };
  }, [tick]);
  if (!st) return null;
  const test = async () => {
    setBusy(true);
    setNote('');
    const r = await syncAuthed('/v1/grandprix/reminders/test', { method: 'POST', body: {} });
    setBusy(false);
    setNote(r.ok ? `Sent to ${r.body.to}.` : (r.body?.error || 'Not sent. Try again.'));
  };
  return (
    <div className="gp-reminders">
      <p className="hint" role="status">{st.words}</p>
      {st.mail === false ? <p className="hint hint--warn">The reminders can’t go until the club email is set up.</p> : null}
      <button type="button" className="ghost section-jump" disabled={busy || st.mail === false} onClick={test}>{busy ? 'Sending…' : 'Send a test to me'}</button>
      {note ? <p className="hint" role="status">{note}</p> : null}
    </div>
  );
}
