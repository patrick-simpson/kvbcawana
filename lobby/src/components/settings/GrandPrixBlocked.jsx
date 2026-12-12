import { useEffect, useState } from 'react';
import { syncAuthed } from '../../hooks/useSync.js';

// "Families who said “This wasn't me”" on the leaders' Grand Prix card (worker/src/gpnotme.js,
// routes.md 10.35). A family is listed after someone tapped "This wasn't me" in their confirmation
// email: that cancelled the sign-up and the form no longer fills in their details until a leader
// unblocks it here. Masked label, cancelled cars and the date only; nothing is kept on this device.
// Mount it inside the Grand Prix card: <GrandPrixBlocked />

/** "Cars 12, 14" / "Car 12"; a car with no number yet reads in words. @param {Array<number | null>} cars */
export function carsWords(cars) {
  const list = Array.isArray(cars) ? cars : [];
  if (!list.length) return '';
  const names = list.map((n) => (n == null ? 'a car with no number yet' : String(n)));
  if (list.every((n) => n != null)) return `${list.length === 1 ? 'Car' : 'Cars'} ${names.join(', ')}`;
  return names.map((w, i) => (list[i] == null ? w : `car ${w}`)).join(', ').replace(/^./, (c) => c.toUpperCase());
}

/** The date in Eastern time. @param {string} iso */
export function dateWords(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric' });
}

/** @param {{ item: any, onGone: (id: string) => void }} props */
function Row({ item, onGone }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const unblock = async () => {
    setBusy(true);
    setNote('');
    const r = await syncAuthed(`/v1/grandprix/blocked/${encodeURIComponent(item.id)}/unblock`, { method: 'POST', body: {} });
    setBusy(false);
    // Already unblocked elsewhere: the row is gone either way.
    if (r.ok || r.status === 404) { onGone(item.id); return; }
    setAsking(false);
    setNote(r.status === 0 ? 'Could not reach the sync service.' : 'That did not work. Try again.');
  };
  const cars = carsWords(item.cars);
  const when = dateWords(item.at);
  return (
    <li className="gp-blocked__row" data-id={item.id}>
      <div className="gp-blocked__who"><b>{item.label}</b>{cars ? `: ${cars}` : ''}{when ? ` · ${when}` : ''}</div>
      {note ? <p className="hint hint--warn" role="status">{note}</p> : null}
      {asking ? (
        <div className="hist-actions">
          <span className="hint">Unblock? Their details will fill in again.</span>
          <button type="button" className="ghost section-jump" disabled={busy} onClick={unblock}>Yes</button>
          <button type="button" className="ghost section-jump" disabled={busy} onClick={() => setAsking(false)}>No</button>
        </div>
      ) : (
        <div className="hist-actions">
          <button type="button" className="ghost section-jump" onClick={() => setAsking(true)}>Unblock</button>
        </div>
      )}
    </li>
  );
}

export default function GrandPrixBlocked() {
  const [list, setList] = useState(/** @type {any[] | null} */ (null));
  const [note, setNote] = useState('');

  useEffect(() => {
    let live = true;
    (async () => {
      const r = await syncAuthed('/v1/grandprix/blocked');
      if (!live) return;
      if (!r.ok || !Array.isArray(r.body?.blocked)) { setNote(r.status === 0 ? 'Could not reach the sync service.' : 'The list could not be read.'); return; }
      setNote('');
      setList(r.body.blocked);
    })();
    return () => { live = false; };
  }, []);

  const gone = (id) => setList((l) => (l ? l.filter((i) => i.id !== id) : l));

  return (
    <section className="gp-blocked" aria-label="Families who said This wasn't me">
      <h4>Families who said “This wasn't me”</h4>
      <p className="hint">Their sign-up was cancelled and the form no longer fills in their details.</p>
      {note ? <p className="hint hint--warn" role="status">{note}</p> : null}
      {list && !list.length ? <p className="hint">None so far.</p> : null}
      {list && list.length ? <ul className="gp-blocked__list">{list.map((it) => <Row key={it.id} item={it} onGone={gone} />)}</ul> : null}
    </section>
  );
}
