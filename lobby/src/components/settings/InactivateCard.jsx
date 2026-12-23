import { useCallback, useEffect, useRef, useState } from 'react';
import { PanelCard } from './fields.jsx';
import { cancelInactivate, getInactivate, getInactivateCandidates, postInactivate } from '../../lib/workerClient.js';
import { inactivateButtonWords, lastSeenWords, queueWords, skippedWords } from '../../lib/inactivateWords.js';

// Inactivate children who have not come (owner 2026-12-17: "a button that inactivates
// clubbers who didn't attend before a set date"; "Settings"; "show me the list first";
// "Use our own check-in records"; "Only me"; "A few each day not Wednesday or Sunday").
// The settings page only (Tonight). The owner's code is held in this component's memory
// only (never stored); this browser's kept owner email sign-in also works. Names are held
// in React state only. Nothing here reaches the registration system: the Worker keeps the
// list, and its morning step (built after the first supervised try) does the rest.

const CONFIRM_MS = 4000;

export default function InactivateCard() {
  const [code, setCode] = useState('');
  const [typed, setTyped] = useState('');
  const [open, setOpen] = useState(false);
  const [since, setSince] = useState('');
  const [list, setList] = useState(/** @type {any} */ (null));
  const [ticked, setTicked] = useState(/** @type {Set<string>} */ (new Set()));
  const [queue, setQueue] = useState(/** @type {any} */ (null));
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const confirmTimer = useRef(/** @type {any} */ (null));

  const refused = (/** @type {any} */ a) => {
    if (a.status === 403) { setOpen(false); setCode(''); setProblem('That is not the owner’s code.'); return true; }
    return false;
  };

  const loadQueue = useCallback((/** @type {string} */ c) => getInactivate(c).then((a) => {
    if (refused(a)) return false;
    if (a.ok) { setQueue(a.body); setProblem(''); setOpen(true); return true; }
    setProblem(a.message);
    return false;
  }), []);

  // A kept owner sign-in on this browser opens the card at once.
  useEffect(() => {
    let kept = '';
    try { kept = localStorage.getItem('awanaMailToken.v1') || ''; } catch { /* no storage */ }
    if (kept) loadQueue('');
  }, [loadQueue]);
  useEffect(() => () => clearTimeout(confirmTimer.current), []);

  const unlock = async (/** @type {any} */ e) => {
    e.preventDefault();
    const c = typed.trim();
    if (!c) return;
    setBusy(true);
    setCode(c);
    setTyped('');
    if (!(await loadQueue(c))) setCode('');
    setBusy(false);
  };

  const showList = async () => {
    if (!since) { setProblem('Pick a date first.'); return; }
    setBusy(true);
    const a = await getInactivateCandidates(since, code);
    setBusy(false);
    if (refused(a)) return;
    if (!a.ok) { setProblem(a.message); return; }
    setProblem('');
    setList(a.body);
    setTicked(new Set(a.body.kids.map((/** @type {any} */ k) => k.id)));
    setConfirming(false);
  };

  const toggle = (/** @type {string} */ id, on) => {
    const next = new Set(ticked);
    if (on) next.add(id); else next.delete(id);
    setTicked(next);
    setConfirming(false);
  };

  const inactivate = async () => {
    if (!ticked.size) return;
    if (!confirming) {
      setConfirming(true);
      clearTimeout(confirmTimer.current);
      confirmTimer.current = setTimeout(() => setConfirming(false), CONFIRM_MS);
      return;
    }
    clearTimeout(confirmTimer.current);
    setConfirming(false);
    setBusy(true);
    const a = await postInactivate([...ticked], code, list.since);
    setBusy(false);
    if (refused(a)) return;
    if (!a.ok) { setProblem(a.message); return; }
    setList(null);
    setTicked(new Set());
    if (await loadQueue(code)) setProblem(skippedWords(a.body.skipped));
  };

  const takeOff = async (/** @type {string} */ id) => {
    setBusy(true);
    const a = await cancelInactivate([id], code);
    setBusy(false);
    if (refused(a)) return;
    if (!a.ok) { setProblem(a.message); return; }
    await loadQueue(code);
  };

  const waiting = queue ? queue.kids.filter((/** @type {any} */ k) => k.s === 'waiting') : [];

  return (
    <PanelCard title="Inactivate children who have not come" tab="var(--brand-hot, #F15A28)">
      <p className="hint">Pick a date. You will see every active child with no check-in in our records since then, and untick anyone to keep. Only the owner can use this.</p>
      {problem && <p className="hint hint--warn" role="status">{problem}</p>}
      {!open && (
        <form className="field" onSubmit={unlock}>
          <label htmlFor="inactivate-code">Owner’s code</label>
          <input id="inactivate-code" type="password" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
          <button type="submit" className="primary" disabled={busy || !typed.trim()}>Open</button>
        </form>
      )}
      {open && (
        <>
          <div className="field">
            <label htmlFor="inactivate-since">Not here since</label>
            <input id="inactivate-since" type="date" value={since} onChange={(e) => { setSince(e.target.value); setList(null); }} />
            <button type="button" className="secondary" disabled={busy || !since} onClick={showList}>Show the list</button>
          </div>
          {list && (
            <div data-inactivate-list>
              <p className="hint" role="status">
                {list.kids.length ? `${list.kids.length} ${list.kids.length === 1 ? 'child has' : 'children have'} not come since then.` : 'Everyone has come since then.'}
                {list.recordsFrom ? ` Our records start ${new Date(`${list.recordsFrom}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}.` : ''}
              </p>
              <ul className="inactivate-list">
                {list.kids.map((/** @type {any} */ k) => (
                  <li key={k.id}>
                    <label>
                      <input type="checkbox" checked={ticked.has(k.id)} onChange={(e) => toggle(k.id, e.target.checked)} />
                      <span><strong>{k.first} {k.last}</strong> <span className="hint">{lastSeenWords(k)}</span></span>
                    </label>
                  </li>
                ))}
              </ul>
              {list.kids.length > 0 && (
                <button type="button" className="primary" disabled={busy || !ticked.size} onClick={inactivate} data-inactivate-go>
                  {inactivateButtonWords(ticked.size, confirming)}
                </button>
              )}
            </div>
          )}
          {queue && (
            <>
              <p className="hint" role="status" data-inactivate-queue>{queueWords(queue)}</p>
              {waiting.length > 0 && (
                <ul className="inactivate-list">
                  {waiting.map((/** @type {any} */ k) => (
                    <li key={k.id}>
                      <span><strong>{k.first} {k.last}</strong> <span className="hint">{k.club}</span></span>
                      <button type="button" className="ghost small" disabled={busy} onClick={() => takeOff(k.id)}>Keep active</button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      )}
    </PanelCard>
  );
}
