import { useCallback, useEffect, useState } from 'react';
import { PanelCard } from './fields.jsx';
import { agoWords } from '../../lib/missionControl.js';
import { getStoreNight, putStoreNight } from '../../lib/workerClient.js';

// Awana store night (owner 2026-11-18, 2026-11-21): each child's share number prints on
// their name tag in a SHARES box. Automatic follows the church calendar ("store" in
// tonight's event title), On and Off override it for tonight only, then it goes back
// to Automatic (Off too since owner 2026-11-29: an Off with no end printed no SHARES
// box on every later store night; worker/src/shares.js, routes.md 10.20). Counts only: the page never sees a name or a balance.

export const STORE_MODES = [
  { mode: 'auto', label: 'Automatic', hint: 'Follows the calendar: on when tonight’s church calendar or the registration system’s own meeting says “store”.' },
  { mode: 'on', label: 'On', hint: 'On for tonight only. Share balances show on the labels whatever the calendars say, then it goes back to Automatic.' },
  { mode: 'off', label: 'Off', hint: 'Off for tonight only. No share balances on the labels whatever the calendars say, then it goes back to Automatic.' },
];

/** The TwoTimTwo top-up line (worker/src/topup.js): counts only. @param {any} t */
export function topUpWords(t) {
  if (!t) return '';
  if (t.error === 'no-permission') return 'The registration system top-up: the service’s registration system login may not open Special Share Awards. Give it that permission in the registration system.';
  const parts = [];
  if (t.given) parts.push(`${t.given} ${t.given === 1 ? 'child' : 'children'} topped up to 10 (${t.shares} shares)`);
  if (t.full) parts.push(`${t.full} already at 10`);
  if (t.waiting) parts.push(`${t.waiting} still to check`);
  if (t.unknown) parts.push(`${t.unknown} not sure it went in: look in the registration system, it is never tried twice`);
  if (t.refused) parts.push(`${t.refused} the registration system would not take`);
  if (!parts.length) return 'The registration system top-up: children under 10 are topped up after they check in.';
  const tail = t.error === 'no-meeting-tonight' ? ' The registration system’s Special Share form does not list tonight’s meeting.' : '';
  return `The registration system top-up: ${parts.join(' · ')}.${tail}`;
}

/** The status line under the buttons. @param {any} v */
export function storeNightWords(v) {
  if (!v) return '';
  const balances = v.readAt
    ? `${v.balances} balances read from the registration system ${agoWords(v.readAt)}.`
    : 'Balances are read from the registration system when club opens (about 4:30 pm).';
  if (!v.active) {
    if (v.mode === 'off') return `Off for tonight: labels show no share balances. ${balances}`;
    return `Tonight is not store night. ${balances}`;
  }
  const why = v.mode === 'on' ? 'Switched on for tonight' : v.twotimtwoSaysStore ? 'The registration system says store night' : 'The church calendar says store night';
  return `${why}. ${balances} Each label shows SHARES: the balance plus tonight’s share, never under ${v.minimum || 10}.`;
}

export default function StoreNightCard() {
  const [data, setData] = useState(/** @type {any} */ (null));
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => getStoreNight().then((a) => {
    if (a.ok) { setData(a.body); setProblem(''); } else setProblem(a.message);
  }), []);
  useEffect(() => {
    load();
    // While store night is on, the line keeps up with the reads (once a minute, visible only).
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 60000);
    return () => clearInterval(t);
  }, [load]);

  const pick = async (mode) => {
    setBusy(true);
    const a = await putStoreNight(mode);
    setBusy(false);
    if (a.ok) { setData(a.body); setProblem(''); setTimeout(load, 15000); } else setProblem(a.message);
  };

  return (
    <PanelCard title="Awana store night" tab="var(--brand-sun, #F7B917)">
      <p className="hint">On store nights each name tag shows the child’s shares in a box, and any child under 10 is topped up to 10 in the registration system after checking in. Every club night the lobby TV shows “+N SHARES!” for shares earned since last week.</p>
      {problem && <p className="hint hint--warn" role="status">{problem}</p>}
      {!data && !problem && <p className="hint" role="status">Reading…</p>}
      {data && (
        <>
          <div className="store-night-modes" role="radiogroup" aria-label="Store night">
            {STORE_MODES.map((m) => (
              <button
                key={m.mode} type="button" role="radio" aria-checked={data.mode === m.mode}
                className={data.mode === m.mode ? 'primary' : 'secondary'}
                disabled={busy} onClick={() => pick(m.mode)} title={m.hint}
              >{m.label}</button>
            ))}
          </div>
          <p className="hint">{STORE_MODES.find((m) => m.mode === data.mode)?.hint}</p>
          <p className="hint" role="status" data-store-night-status>{storeNightWords(data)}</p>
          {data.active && data.topup && <p className="hint" data-store-night-topup>{topUpWords(data.topup)}</p>}
        </>
      )}
    </PanelCard>
  );
}
