import { useEffect, useState } from 'react';
import { PanelCard } from './fields.jsx';
import { downloadText } from './grandPrix.jsx';
import { getImportFile, getVisits } from '../../lib/workerClient.js';
import { downloadWords, lastNight, owedWords, runWords } from '../../lib/visitWords.js';

// The registration system visits (worker/src/batch.js): did Tuesday's and Thursday's
// go through, and the check-in file to download when its email never came. Settings
// page only. The file's names pass through this component and are never kept.
export default function VisitsCard() {
  const [data, setData] = useState(/** @type {any} */ (null));
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    getVisits().then((a) => { if (live) { if (a.ok) setData(a.body); else setProblem(a.message); } });
    return () => { live = false; };
  }, []);

  if (data && !data.on) return null;   // not in batch mode: nothing to say
  const runs = data ? [...(data.runs || [])].reverse().slice(0, 4) : [];
  const night = data ? lastNight(data.runs) : null;
  const owed = data ? owedWords(data.owed) : '';

  const download = async () => {
    setBusy(true);
    const a = await getImportFile(/** @type {string} */ (night));
    setBusy(false);
    if (!a.ok) { setProblem(a.message); return; }
    if (!a.body?.csv) { setProblem('There are no check-ins to put in a file for that night.'); return; }
    setProblem('');
    downloadText(a.body.csv, a.body.name);
  };

  return (
    <PanelCard title="Registration system visits" tab="var(--brand-journey)">
      <p className="hint panel-intro">The church’s list is picked up on Tuesday mornings. Check-ins are emailed as a file on club nights at 6:15, and the late ones on Thursday morning.</p>
      {!data && !problem && <p className="hint" role="status">Loading…</p>}
      {owed && <p className="hint hint--warn" role="status">{owed}</p>}
      {data && !runs.length && <p className="hint">No visit yet.</p>}
      {runs.map((r) => { const w = runWords(r); return <p key={r.id} className={`hint${w.warn ? ' hint--warn' : ''}`}>{w.text}</p>; })}
      {problem && <p className="hint hint--warn" role="status">{problem}</p>}
      {night && <div className="laptop-actions"><button type="button" className="ghost" disabled={busy} onClick={download}>{downloadWords(night)}</button></div>}
    </PanelCard>
  );
}
