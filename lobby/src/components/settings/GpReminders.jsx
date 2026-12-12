import { useEffect, useState } from 'react';
import { syncAuthed } from '../../hooks/useSync.js';

// The reminders' lines on the leaders' Grand Prix card (worker/src/gpreminder.js, routes.md 10.32):
// "Build-day reminders: N waiting, sends Sat, Feb 27 at 10 AM" and "Race-week reminders: N waiting,
// sends Sat, March 13th at 10 a.m.", each with "Send a test to me" (the Awana mailbox). Counts and
// times only; never an address.
// Mount it inside the Grand Prix card: <GpReminders tick={tick} /> (tick = the card's reload counter).

/** @param {{ tick?: number }} p */
export function GpReminders({ tick = 0 }) {
  const [st, setSt] = useState(/** @type {any} */ (null));
  const [note, setNote] = useState({ kind: '', words: '' });
  const [busy, setBusy] = useState('');
  useEffect(() => {
    let live = true;
    syncAuthed('/v1/grandprix/reminders').then((r) => { if (live) setSt(r.ok && r.body ? r.body : null); });
    return () => { live = false; };
  }, [tick]);
  if (!st) return null;
  const test = async (/** @type {'build' | 'race'} */ kind) => {
    setBusy(kind);
    setNote({ kind: '', words: '' });
    const r = await syncAuthed('/v1/grandprix/reminders/test', { method: 'POST', body: { kind } });
    setBusy('');
    setNote({ kind, words: r.ok ? `Sent to ${r.body.to}.` : (r.body?.error || 'Not sent. Try again.') });
  };
  const lines = [
    { kind: /** @type {const} */ ('build'), words: st.words, label: 'Send a test to me', name: 'Send a build-day test to me' },
    ...(st.race ? [{ kind: /** @type {const} */ ('race'), words: st.race.words, label: 'Send a test to me', name: 'Send a race-week test to me' }] : []),
  ];
  return (
    <div className="gp-reminders">
      {lines.map((l) => (
        <div key={l.kind} className="gp-reminders-line" data-kind={l.kind}>
          <p className="hint" role="status">{l.words}</p>
          <button type="button" className="ghost section-jump" aria-label={l.name} disabled={Boolean(busy) || st.mail === false} onClick={() => test(l.kind)}>{busy === l.kind ? 'Sending…' : l.label}</button>
          {note.kind === l.kind && note.words ? <p className="hint" role="status">{note.words}</p> : null}
        </div>
      ))}
      {st.mail === false ? <p className="hint hint--warn">The reminders can’t go until the club email is set up.</p> : null}
    </div>
  );
}
