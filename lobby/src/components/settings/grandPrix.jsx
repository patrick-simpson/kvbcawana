import { useCallback, useEffect, useState } from 'react';
import { useSync, syncAuthed } from '../../hooks/useSync.js';
import { grandPrixRing, historyUnlocked, lockHistory, makeGrandPrixKey, unlockHistory } from '../../lib/historyCrypto.js';
import { loadSyncSession } from '../../lib/syncService.js';
import { lookupWords, racerRows, rowsCsv, seasonForm, seasonFromForm, stateWords } from '../../lib/grandPrixAdmin.js';
import { openAsLeaders } from '../../../../shared/grandPrixCrypto.js';
import { openSibling } from '../../../../shared/gpHousehold.js';
import { raceSheetsPdf } from '../../../../shared/raceSheet.js';
import { PanelCard } from './fields.jsx';
import { GpReminders } from './GpReminders.jsx';
import { GrandPrixPrints } from './grandPrixPrints.jsx';
import GrandPrixNewEmails from './GrandPrixNewEmails.jsx';
import GrandPrixBlocked from './GrandPrixBlocked.jsx';
import { GrandPrixNicknames } from './GrandPrixNicknames.jsx';
import '../../styles/history.css';

// The leaders' Grand Prix card (owner 2026-12-11; docs/GRAND-PRIX-SIGNUP.md; routes.md 10.30),
// in History, on the settings page only. Counts need only the sign-in; the names open in THIS
// browser with the passphrase (the history key, then the Grand Prix key sealed to it), memory
// only, never stored, cleared by "Lock the names". First use: "Set up Grand Prix sign-ups"
// makes the key; until then the public page says sign-ups open soon.

const TAB = '#EF494A';

/** @param {{ children?: any, warn?: boolean }} p */
function Hint({ children, warn = false }) {
  return <p className={`hint${warn ? ' hint--warn' : ''}`} role="status">{children}</p>;
}

/**
 * The race sheet files, from the sign-up page's own folder on this site (/grandprix/sheet/), loaded
 * only when a leader asks for sheets.
 */
let sheetKit = null;
function loadSheetKit() {
  if (sheetKit) return sheetKit;
  const base = '/grandprix/sheet/';
  const script = (/** @type {string} */ f) => new Promise((ok, no) => {
    const s = Object.assign(document.createElement('script'), { src: base + f, async: true });
    s.onload = ok;
    s.onerror = () => no(new Error(f));
    document.head.append(s);
  });
  const font = (/** @type {string} */ f) => fetch(base + f, { credentials: 'omit' }).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(f)))).then((b) => new Uint8Array(b));
  sheetKit = Promise.all([script('pdf-lib.min.js'), script('fontkit.umd.min.js'), script('qrcode.js'),
    font('Figtree-Regular.ttf'), font('Figtree-Bold.ttf'), font('Figtree-Black.ttf'), font('CaveatBrush.ttf')])
    .then(([, , , regular, bold, black, brush]) => {
      const w = /** @type {any} */ (window);
      return { PDFLib: w.PDFLib, fontkit: w.fontkit, qrcode: w.qrcode, fonts: { regular, bold, black, brush } };
    })
    .catch((err) => { sheetKit = null; throw err; });
  return sheetKit;
}

/** A client-side download: nothing leaves the browser. @param {string} text @param {string} name */
export function downloadText(text, name) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const FIELDS = [
  ['Build day', [['buildDate', 'Date', 'date'], ['buildFrom', 'From', 'time'], ['buildTo', 'To', 'time'], ['buildWhere', 'Where', 'text']]],
  ['Car check-in', [['checkinDate', 'Club night', 'date'], ['raceDayBy', 'Or race day by', 'time']]],
  ['Race day', [['raceDate', 'Date', 'date'], ['raceAt', 'Starts', 'time'], ['raceWhere', 'Where', 'text'], ['checkInMinutes', 'Cars checked in, minutes before', 'number']]],
  ['Leagues (ages)', [['juniorMin', 'Junior from', 'number'], ['juniorMax', 'Junior to', 'number'], ['seniorMin', 'Senior from', 'number'], ['seniorMax', 'Senior to', 'number'], ['adultMin', 'Adult League from', 'number'], ['feeAge', 'Pays $5 from age', 'number']]],
  ['Sign-ups close', [['closesDate', 'Date', 'date'], ['closesAt', 'Time', 'time']]],
  ['Reminder emails (10 a.m.)', [['reminderDaysBefore', 'Build day: days before', 'number'], ['raceReminderDaysBefore', 'Race day: days before', 'number']]],
];

function SeasonEditor({ admin, onSaved }) {
  const [form, setForm] = useState(() => seasonForm(admin.season));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = await syncAuthed('/v1/grandprix/season', { method: 'PUT', body: { season: seasonFromForm(form) } });
    setBusy(false);
    if (!r.ok) { setNote(r.body?.error || 'Not saved. Try again.'); return; }
    setForm(seasonForm(r.body.season));
    setNote('Saved. Anything that didn’t make sense was left as it was.');
    onSaved(r.body);
  };
  return (
    <details className="gp-season">
      <summary>Dates, ages and deadline</summary>
      {FIELDS.map(([group, fields]) => (
        <fieldset key={group} className="gp-fieldset">
          <legend>{group}</legend>
          {fields.map(([k, label, type]) => (
            <div className="field" key={k}>
              <label htmlFor={`gp-${k}`}>{label}</label>
              <input id={`gp-${k}`} type={type} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
            </div>
          ))}
        </fieldset>
      ))}
      <button type="button" className="ghost section-jump" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save the dates'}</button>
      {note ? <Hint>{note}</Hint> : null}
    </details>
  );
}

/** Open every sign-up with the Grand Prix key (needs the history key held). @param {any} admin */
async function openAll(admin) {
  const ring = await grandPrixRing(admin.key);
  if (!ring) return { note: 'The Grand Prix key did not open with the history key.', rows: [], bad: 0 };
  const opened = new Map();
  let bad = 0;
  for (const s of admin.signups) {
    const rec = s.leaders ? await openAsLeaders(ring, s.id, s.leaders) : null;
    if (!rec) { bad += 1; continue; }
    // A brother or sister picked from the family on file is sealed to this key by the Worker.
    const racers = [];
    for (const r of rec.racers || []) {
      if (!r || !r.sib) { racers.push(r); continue; }
      const sib = await openSibling(ring, r.sib);
      racers.push(sib ? { first: sib.first, last: sib.last, age: sib.age } : { first: r.mask || '(sealed)', last: '' });
    }
    // A parent or guardian picked from the family on file: the page kept only the mask.
    let parent = rec.parent;
    if (parent && parent.sib) {
      const g = await openSibling(ring, parent.sib);
      parent = { ...parent, name: g ? `${g.first} ${g.last}` : parent.mask || parent.name, email: parent.email || (g ? 'on file' : '') };
    }
    opened.set(s.id, { ...rec, racers, parent });
  }
  return { note: '', rows: racerRows(admin, opened), bad };
}

function Names({ admin, url, onAdmin }) {
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [rows, setRows] = useState(/** @type {any[] | null} */ (null));
  const [unread, setUnread] = useState(0);
  const [sheetBusy, setSheetBusy] = useState(false);
  // Every racer's sheet, made in this browser. Leaders do not hold families' private links, so the QR goes to the sign-up page.
  const sheets = async () => {
    if (!rows) return;
    setSheetBusy(true);
    try {
      const kit = await loadSheetKit();
      const racers = rows.filter((r) => r.first !== '(sealed)').map((r) => ({ first: r.first, last: r.last, league: r.leagueId, pays: r.fee, car: r.car }));
      const bytes = await raceSheetsPdf({ ...kit, season: admin.season, racers, link: 'https://awana.kvbchurch.org/grandprix/', leader: true });
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `Grand Prix ${admin.season.season} race sheets.pdf` });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      setNote('');
    } catch {
      setNote('The race sheets could not be made. Try again.');
    } finally { setSheetBusy(false); }
  };

  useEffect(() => {
    if (!historyUnlocked()) return undefined;
    let live = true;
    (async () => {
      const r = await openAll(admin);
      if (!live) return;
      if (r.note) setNote(r.note); else { setUnread(r.bad); setRows(r.rows); }
    })();
    return () => { live = false; };
  }, [admin]);

  const unlock = async () => {
    setBusy(true);
    const res = await unlockHistory(url, loadSyncSession(), pass);
    setPass('');
    if (!res.ok) { setBusy(false); setNote(res.message); return; }
    const r = await openAll(admin);
    setBusy(false);
    if (r.note) { setNote(r.note); return; }
    setNote('');
    setUnread(r.bad);
    setRows(r.rows);
  };

  if (!rows) {
    return (
      <>
      <GrandPrixPrints admin={admin} rows={null} loadKit={loadSheetKit} onAdmin={onAdmin} />
      <form className="hist-unlock" onSubmit={(e) => { e.preventDefault(); if (pass.trim() && !busy) unlock(); }}>
        <div className="field">
          <label htmlFor="gp-pass">Passphrase</label>
          <input id="gp-pass" type="password" autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} />
          <span className="hint">The names are locked. The passphrase opens them in this browser only. It isn’t sent anywhere or saved.</span>
        </div>
        <button type="submit" className="ghost section-jump" disabled={busy || !pass.trim()}>{busy ? 'Opening…' : 'Open the names'}</button>
        {note ? <Hint>{note}</Hint> : null}
      </form>
      </>
    );
  }
  return (
    <div className="gp-names">
      <div className="hist-actions">
        <button type="button" className="ghost section-jump" disabled={!rows.length}
          onClick={() => downloadText(rowsCsv(rows), `grand-prix-${admin.season.season}.csv`)}>Download CSV</button>
        <button type="button" className="ghost section-jump" disabled={!rows.length || sheetBusy} onClick={sheets}>{sheetBusy ? 'Making the PDF…' : 'Race sheets (PDF)'}</button>
        <button type="button" className="ghost section-jump" onClick={() => { lockHistory(); setRows(null); }}>Lock the names</button>
      </div>
      {unread ? <Hint warn>{unread} sign-up{unread === 1 ? '' : 's'} could not be opened.</Hint> : null}
      <GrandPrixPrints admin={admin} rows={rows} loadKit={loadSheetKit} onAdmin={onAdmin} />
      <div className="hist-table-wrap">
        <table className="hist-table">
          <caption>{rows.length} racer{rows.length === 1 ? '' : 's'}</caption>
          <thead><tr>{['Car', 'Racer', 'Age', 'League', 'Pays $5', 'Parent', 'Email', 'Build day'].map((h) => <th scope="col" key={h}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.car}>
              <td>{r.car === null ? 'At check-in' : `#${r.car}`}</td><td>{r.first} {r.last}</td><td>{r.age}</td><td>{r.league}</td><td>{r.fee ? 'Yes' : ''}</td>
              <td>{r.parent}</td><td>{r.email}</td><td>{r.build ? 'Yes' : ''}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

function SetUp({ onDone, url }) {
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const go = async () => {
    setBusy(true);
    setNote('');
    if (!historyUnlocked()) {
      const res = await unlockHistory(url, loadSyncSession(), pass);
      if (!res.ok) { setBusy(false); setPass(''); setNote(res.message); return; }
    }
    setPass('');
    const key = await makeGrandPrixKey().catch(() => null);
    if (!key) { setBusy(false); setNote('That didn’t work. Try again.'); return; }
    const r = await syncAuthed('/v1/grandprix/key', { method: 'PUT', body: key });
    setBusy(false);
    if (r.status !== 201 && r.status !== 200) { setNote(r.status === 409 ? 'Another leader set it up a moment ago.' : (r.body?.error || 'Not saved. Try again.')); }
    onDone();
  };
  return (
    <form className="hist-unlock" onSubmit={(e) => { e.preventDefault(); if ((pass.trim() || historyUnlocked()) && !busy) go(); }}>
      <p className="hint">Sign-ups are locked with a key that only leaders can open with the church passphrase. Setting up makes that key.</p>
      {historyUnlocked() ? null : (
        <div className="field">
          <label htmlFor="gp-setup-pass">Passphrase</label>
          <input id="gp-setup-pass" type="password" autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} />
        </div>
      )}
      <button type="submit" className="ghost section-jump" disabled={busy || (!pass.trim() && !historyUnlocked())}>{busy ? 'Setting up…' : 'Set up Grand Prix sign-ups'}</button>
      {note ? <Hint warn>{note}</Hint> : null}
    </form>
  );
}

function Clear({ admin, onDone }) {
  const [typed, setTyped] = useState('');
  const [note, setNote] = useState('');
  const go = async () => {
    const r = await syncAuthed('/v1/grandprix/clear', { method: 'POST', body: { season: typed.trim() } });
    setNote(r.ok ? `Deleted ${r.body.cleared} sign-up${r.body.cleared === 1 ? '' : 's'}.` : (r.body?.error || 'Not cleared.'));
    if (r.ok) { setTyped(''); onDone(); }
  };
  return (
    <details className="gp-clear">
      <summary>Clear this season</summary>
      <p className="hint">Deletes every {admin.season.season} sign-up for good. They are deleted anyway on {new Date(admin.purgeAt).toLocaleDateString()}. Car numbers are never given out twice.</p>
      <div className="field">
        <label htmlFor="gp-clear">Type {admin.season.season} to clear</label>
        <input id="gp-clear" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      </div>
      <button type="button" className="ghost section-jump" disabled={typed.trim() !== admin.season.season} onClick={go}>Delete every sign-up</button>
      {note ? <Hint>{note}</Hint> : null}
    </details>
  );
}

export function GrandPrixCard() {
  const { signedIn, url } = useSync();
  const [admin, setAdmin] = useState(/** @type {any} */ (null));
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  const [lookup, setLookup] = useState(/** @type {any} */ (null));
  const [refreshed, setRefreshed] = useState('');
  const [tick, setTick] = useState(0);
  const load = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    if (!signedIn || !url) return undefined;
    let live = true;
    (async () => {
      const [r, l] = await Promise.all([syncAuthed('/v1/grandprix/admin'), syncAuthed('/v1/grandprix/lookup/status')]);
      if (!live) return;
      setLookup(l.ok && l.body ? l.body : null);
      if (r.ok && r.body) { setAdmin(r.body); setProblem(''); } else setProblem(r.status === 0 ? 'Could not reach the sync service.' : (r.body?.error || 'The sign-ups could not be read.'));
    })();
    return () => { live = false; };
  }, [signedIn, url, tick]);

  if (!signedIn || !url) return <PanelCard title="Grand Prix" tab={TAB}><Hint>Sign in under Account & app to see the Grand Prix sign-ups.</Hint></PanelCard>;
  if (!admin) return <PanelCard title="Grand Prix" tab={TAB}><Hint>{problem || 'Loading…'}</Hint></PanelCard>;
  const c = admin.counts;
  const toggle = async () => {
    setBusy(true);
    const r = await syncAuthed('/v1/grandprix/season', { method: 'PUT', body: { open: !admin.open } });
    setBusy(false);
    if (r.ok) setAdmin(r.body);
  };
  // One roster read soon, through the stations' read clock (gplookup.js askForRoster).
  const refresh = async () => {
    setBusy(true);
    const r = await syncAuthed('/v1/grandprix/lookup/refresh', { method: 'POST', body: {} });
    setBusy(false);
    // Batch mode (IP-20261216-03): nothing is read now; the list comes with Tuesday's roster.
    if (r.ok && r.body?.reason === 'batch') { setRefreshed('The family list updates with Tuesday’s roster.'); return; }
    setRefreshed(r.ok ? 'Asked for a fresh list from the registration system. Check back in a minute.' : 'That didn’t work. Try again.');
    if (r.ok) setTimeout(load, 60000);
  };
  return (
    <PanelCard title="Grand Prix" tab={TAB}>
      <p className="hint">The sign-up page: <a href="/grandprix/" target="_blank" rel="noreferrer">awana.kvbchurch.org/grandprix</a>, <a href="/grandprix/faq/" target="_blank" rel="noreferrer">FAQs</a></p>
      <p className="gp-state" role="status">{stateWords(admin)}</p>
      <ul className="gp-counts" aria-label="Sign-up counts">
        <li><b>{c.racers}</b><span>racers</span></li>
        <li><b>{c.junior}</b><span>Junior league</span></li>
        <li><b>{c.senior}</b><span>Senior league</span></li>
        <li><b>{c.adult}</b><span>Adult League</span></li>
        <li><b>{c.signups}</b><span>families</span></li>
        <li><b>{c.build}</b><span>families at build day</span></li>
      </ul>
      {(admin.full || []).map((l) => <Hint warn key={l}>{`${admin.season.leagues.find((x) => x.id === l)?.name || l} numbers are full. New ${admin.season.leagues.find((x) => x.id === l)?.name || l} racers get their number at check-in.`}</Hint>)}
      {admin.cars ? <p className="hint">Car numbers: Junior {admin.cars.ranges.junior[0]}-{admin.cars.ranges.junior[1]}, Senior {admin.cars.ranges.senior[0]}-{admin.cars.ranges.senior[1]}, Adult League {admin.cars.ranges.adult[0]} and up.</p> : null}
      <p className="gp-adults">Adults interested: {c.adults}. That’s Adult League racers {admin.season.feeAge} and up, who each pay $5 at the check-in desk on a Wednesday night before the race. Use it to decide on the special Adult League kits.</p>
      <p className="hint">{admin.mail.ready ? `Confirmation emails are sent from ${admin.mail.from}.` : 'Confirmation emails are not set up: the club email’s Microsoft app settings (MS_TENANT_ID, MS_CLIENT_ID, MS_CLIENT_SECRET) are missing. Families only see their link on the page.'}</p>
      {lookup ? <p className="hint gp-lookup" role="status">{lookupWords(lookup)}</p> : null}
      {lookup && admin.key ? (
        <div className="hist-actions">
          <button type="button" className="ghost section-jump" disabled={busy} onClick={refresh}>Refresh the family list</button>
          {refreshed ? <span className="hint" role="status">{refreshed}</span> : null}
        </div>
      ) : null}
      {lookup && lookup.mail === false ? <Hint warn>Brothers and sisters can be suggested, but their family’s email on file won’t get the confirmation until the club email is set up.</Hint> : null}
      {admin.key ? (
        <>
          <div className="hist-actions">
            <button type="button" className="ghost section-jump" disabled={busy} onClick={toggle}>{admin.open ? 'Pause sign-ups' : 'Open sign-ups'}</button>
          </div>
          <h4 className="settings-subhead">The list</h4>
          {admin.signups.length ? <Names admin={admin} url={url} onAdmin={setAdmin} /> : <Hint>No sign-ups yet.</Hint>}
          <GpReminders tick={tick} />
          <GrandPrixNewEmails admin={admin} />
          <GrandPrixBlocked />
          <GrandPrixNicknames admin={admin} url={url} />
          <SeasonEditor key={admin.rev} admin={admin} onSaved={setAdmin} />
          <Clear admin={admin} onDone={load} />
        </>
      ) : <SetUp onDone={load} url={url} />}
    </PanelCard>
  );
}
