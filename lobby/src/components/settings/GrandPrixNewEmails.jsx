import { useEffect, useState } from 'react';
import { syncAuthed } from '../../hooks/useSync.js';
import { grandPrixRing, historyUnlocked } from '../../lib/historyCrypto.js';
import { openSibling } from '../../../../shared/gpHousehold.js';

// "New emails to add" on the leaders' Grand Prix card (owner 2026-12-11: "if we find a clubber
// match, but the email provided is not on file. It should be added to their profile in
// TwoTimTwo"; the owner chose leader approves, then auto-add; worker/src/gpemails.js, routes.md
// 10.34). Self-contained: mount it inside the Grand Prix card with
//   <GrandPrixNewEmails admin={admin} />
// Each row: the family (the matched child's name, opened HERE with the Grand Prix key when the
// names are unlocked, else a mask), the email (opened by the Worker for this signed-in leader),
// and "Add to TwoTimTwo" / "Not now". With the Worker's TWOTIMTWO_WRITES off, Add answers a link
// to the family's TwoTimTwo page: the leader adds it there, then taps "Done". Nothing is kept on
// this device; the emails live in this component's memory only.

/** The words for a row's state and the last answer. Pure. @param {any} item @param {any} answer */
export function rowWords(item, answer) {
  if (answer?.mode === 'on' && answer.outcome === 'added') return answer.warn ? 'Added. Check the family in the registration system: something else on it changed.' : 'Added in the registration system.';
  if (answer?.mode === 'on' && answer.outcome === 'already') return 'It was already on the family.';
  if (answer?.mode === 'on' && answer.outcome === 'refused') {
    if (answer.error === 'no-room') return 'Both email boxes on the family are full. Add it in the registration system by hand if it should replace one.';
    return 'The registration system did not take it. Add it there by hand.';
  }
  if (answer?.mode === 'look') return answer.shape?.found ? 'Test look: the form was found. Nothing was changed.' : 'Test look: no family form found. Nothing was changed.';
  if (answer?.mode === 'manual' || item.state === 'manual' || item.state === 'unsure') {
    const why = answer?.why === 'club-night' ? ' (not during club night)' : '';
    if (item.state === 'unsure' || answer?.why === 'unsure') return 'Not sure it went in. Look at the family in the registration system, then tap Done.';
    return `Add it in the registration system${why}, then tap Done.`;
  }
  return '';
}

/** One email waiting. */
function Row({ item, family, onDone }) {
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState(/** @type {any} */ (null));
  const [note, setNote] = useState('');
  const post = async (what) => {
    setBusy(true);
    setNote('');
    const r = await syncAuthed(`/v1/grandprix/new-emails/${encodeURIComponent(item.id)}/${what}`, { method: 'POST', body: {} });
    setBusy(false);
    if (!r.ok) { setNote(r.status === 0 ? 'Could not reach the sync service.' : (r.body?.error || 'That did not work.')); return null; }
    return r.body;
  };
  const add = async () => {
    const b = await post('add');
    if (!b) return;
    setAnswer(b);
    if (b.mode === 'on' && (b.outcome === 'added' || b.outcome === 'already')) onDone(item.id, 1500);
  };
  const finish = async (what) => { if (await post(what)) onDone(item.id, 0); };
  const link = answer?.link || '';
  const manual = answer?.mode === 'manual' || (answer?.mode === 'on' && answer.outcome !== 'added' && answer.outcome !== 'already') || item.state === 'manual' || item.state === 'unsure';
  const words = rowWords(item, answer);
  return (
    <li className="gp-email" data-state={item.state}>
      <div className="gp-email__who"><b>{family || item.familyMask}</b>: <span className="gp-email__address">{item.email}</span></div>
      <div className="gp-email__on-file hint">On file: {item.onFile.join(', ') || 'none'}</div>
      {item.typedBy === 'signup' && <div className="gp-email__unconfirmed hint">Typed by the person signing up. The family has not confirmed it.</div>}
      {words ? <p className="hint" role="status">{words}</p> : null}
      {link ? <p className="hint"><a href={link} target="_blank" rel="noopener noreferrer">{answer?.exact ? 'Open the family in the registration system' : 'Open the families list in the registration system'}</a></p> : null}
      {note ? <p className="hint hint--warn" role="status">{note}</p> : null}
      <div className="gp-email__buttons">
        <button type="button" className="ghost section-jump" disabled={busy} onClick={add}>{busy ? 'Working…' : 'Add to the registration system'}</button>
        {manual ? <button type="button" className="ghost section-jump" disabled={busy} onClick={() => finish('done')}>Done</button> : null}
        <button type="button" className="ghost section-jump" disabled={busy} onClick={() => finish('dismiss')}>Not now</button>
      </div>
    </li>
  );
}

/** @param {{ admin?: any }} props admin = the card's /v1/grandprix/admin answer (its `key` opens the family names) */
export default function GrandPrixNewEmails({ admin }) {
  const [list, setList] = useState(/** @type {any} */ (null));
  const [families, setFamilies] = useState(/** @type {Record<string, string>} */ ({}));
  const [note, setNote] = useState('');

  const gpKey = admin?.key || null;
  useEffect(() => {
    let live = true;
    (async () => {
      const r = await syncAuthed('/v1/grandprix/new-emails');
      if (!live) return;
      if (!r.ok || !r.body) { setNote(r.status === 0 ? 'Could not reach the sync service.' : (r.body?.error || 'The list could not be read.')); return; }
      setNote('');
      setList(r.body);
      // The family names open here only when the names are already unlocked on this page.
      if (!gpKey || !historyUnlocked()) return;
      const ring = await grandPrixRing(gpKey).catch(() => null);
      if (!ring) return;
      const out = /** @type {Record<string, string>} */ ({});
      for (const it of r.body.items || []) {
        const sib = it.family ? await openSibling(ring, it.family) : null;
        if (sib) out[it.id] = `${sib.first} ${sib.last}`.trim();
      }
      if (live) setFamilies(out);
    })();
    return () => { live = false; };
  }, [gpKey]);

  const onDone = (id, wait) => {
    const drop = () => setList((l) => (l ? { ...l, items: l.items.filter((/** @type {any} */ i) => i.id !== id) } : l));
    if (wait) setTimeout(drop, wait); else drop();
  };

  if (!list) return note ? <p className="hint hint--warn" role="status">{note}</p> : null;
  const items = list.items || [];
  return (
    <section className="gp-emails" aria-label="New emails to add">
      <h4>New emails to add</h4>
      {items.length
        ? <p className="hint">A parent who signed up typed an email that is not on the family in the registration system. Add it only if it looks right.</p>
        : <p className="hint">None waiting.</p>}
      {note ? <p className="hint hint--warn" role="status">{note}</p> : null}
      <ul className="gp-emails__list">
        {items.map((/** @type {any} */ it) => <Row key={it.id} item={it} family={families[it.id]} onDone={onDone} />)}
      </ul>
    </section>
  );
}
