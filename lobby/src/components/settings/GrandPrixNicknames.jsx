import { useCallback, useEffect, useMemo, useState } from 'react';
import { syncAuthed } from '../../hooks/useSync.js';
import { grandPrixRing, historyUnlocked, unlockHistory } from '../../lib/historyCrypto.js';
import { loadSyncSession } from '../../lib/syncService.js';
import { openSibling } from '../../../../shared/gpHousehold.js';
import { CUSTOM_NICKNAMES_MAX, cleanNicknames, nicknameForm, rosterFirstForms } from '../../../../shared/nicknames.js';

// The leaders' "Nicknames" panel for the Grand Prix sibling lookup (owner 2026-12-11: "go
// through the roster and find common nicknames for every single name and auto allow those as
// replacements"; docs/GRAND-PRIX-HOUSEHOLD-LOOKUP.md section 9). Self-contained: mount it inside
// the Grand Prix card with <GrandPrixNicknames admin={admin} url={url} /> once the card has a
// Grand Prix key (admin.key).
//
// The Worker sends each rostered child only as a pick and their full name sealed to the Grand
// Prix key (GET /v1/grandprix/nicknames); the names open HERE with the passphrase (the history
// key, then the Grand Prix key), memory only. The accepted nicknames are worked out here too,
// with the same rules the Worker indexes by (shared/nicknames.js rosterFirstForms, collision
// guard included). A family's own nickname is saved with PUT {pick, names}: the Worker seals it
// and the lookup takes it at its next index build (a save asks for one).

/** Title case for a lower-case name. @param {string} n */
const shown = (n) => n.charAt(0).toUpperCase() + n.slice(1);

/**
 * The rows the panel shows, sorted by first then last name: each child with the nicknames that
 * find them (not their own, which are listed apart). Pure.
 * @param {{ pick: string, first: string, last: string, custom: string[] }[]} kids
 */
export function nicknameRows(kids) {
  const forms = rosterFirstForms(kids.map((k) => ({ first: k.first, last: k.last, custom: k.custom })));
  return kids.map((k, i) => {
    const own = cleanNicknames(k.custom);
    const accepted = [...forms[i]].filter(([n, real]) => !real && !own.includes(n)).map(([n]) => n).sort();
    return { pick: k.pick, first: k.first, last: k.last, own, accepted };
  }).sort((a, b) => a.first.localeCompare(b.first) || a.last.localeCompare(b.last));
}

/** Does a row match the search box? @param {{ first: string, last: string, own: string[], accepted: string[] }} row @param {string} q */
export function rowMatches(row, q) {
  const s = nicknameForm(q);
  if (!s) return true;
  return [nicknameForm(row.first), nicknameForm(row.last), ...row.own, ...row.accepted].some((n) => n.startsWith(s));
}

/** Read the list and open each name with the Grand Prix key. @param {any} admin */
async function openKids(admin) {
  const ring = await grandPrixRing(admin.key);
  if (!ring) return { note: 'The Grand Prix key did not open with the history key.', kids: null };
  const r = await syncAuthed('/v1/grandprix/nicknames');
  if (!r.ok || !r.body) return { note: r.status === 0 ? 'Could not reach the sync service.' : (r.body?.error || 'The list could not be read.'), kids: null };
  const kids = [];
  for (const c of r.body.children || []) {
    const sib = await openSibling(ring, c.sealed);
    if (sib) kids.push({ pick: c.pick, first: String(sib.first), last: String(sib.last), custom: Array.isArray(c.custom) ? c.custom : [] });
  }
  return { note: kids.length ? '' : 'No children yet. The list fills from the next roster read while sign-ups are open.', kids };
}

/** One child: the accepted nicknames, their own, and the box to add one. */
function Row({ row, onSave }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const save = async (names) => {
    setBusy(true);
    const msg = await onSave(row.pick, names);
    setBusy(false);
    setNote(msg);
    if (!msg) setText('');
  };
  const add = () => {
    const extra = cleanNicknames([text]);
    if (!extra.length) { setNote('Letters only, at least two.'); return; }
    if (row.own.length >= CUSTOM_NICKNAMES_MAX) { setNote(`At most ${CUSTOM_NICKNAMES_MAX} for one child.`); return; }
    save([...row.own, ...extra]);
  };
  const id = `gp-nick-${row.pick}`;
  return (
    <li className="gp-nick">
      <div className="gp-nick__name"><b>{row.first}</b> {row.last}</div>
      <div className="gp-nick__auto hint">{row.accepted.length ? `Also found as ${row.accepted.map(shown).join(', ')}` : 'No common nicknames.'}</div>
      {row.own.length ? (
        <ul className="gp-nick__own" aria-label={`${row.first}'s own nicknames`}>
          {row.own.map((n) => (
            <li key={n}>{shown(n)} <button type="button" className="ghost" disabled={busy} aria-label={`Remove ${shown(n)}`}
              onClick={() => save(row.own.filter((x) => x !== n))}>×</button></li>
          ))}
        </ul>
      ) : null}
      <form className="gp-nick__add" onSubmit={(e) => { e.preventDefault(); if (text.trim() && !busy) add(); }}>
        <input id={id} aria-label={`A nickname the family uses for ${row.first} ${row.last}`} type="text" autoComplete="off" maxLength={30} placeholder="Family’s own nickname" value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="ghost" disabled={busy || !text.trim()}>{busy ? 'Saving…' : 'Add'}</button>
      </form>
      {note ? <p className="hint hint--warn" role="status">{note}</p> : null}
    </li>
  );
}

/** @param {{ admin: any, url: string }} props */
export function GrandPrixNicknames({ admin, url }) {
  const [kids, setKids] = useState(/** @type {any[] | null} */ (null));
  const [note, setNote] = useState('');
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [saved, setSaved] = useState('');

  const load = useCallback(async () => {
    const r = await openKids(admin);
    setNote(r.note);
    if (r.kids) setKids(r.kids);
  }, [admin]);

  useEffect(() => {
    if (!historyUnlocked() || !admin?.key) return undefined;
    let live = true;
    openKids(admin).then((r) => { if (!live) return; setNote(r.note); if (r.kids) setKids(r.kids); });
    return () => { live = false; };
  }, [admin]);

  const rows = useMemo(() => (kids ? nicknameRows(kids) : []), [kids]);

  const onSave = async (/** @type {string} */ pick, /** @type {string[]} */ names) => {
    const r = await syncAuthed('/v1/grandprix/nicknames', { method: 'PUT', body: { pick, names } });
    if (!r.ok) return r.status === 0 ? 'Could not reach the sync service.' : (r.body?.error || 'Not saved. Try again.');
    setKids((list) => (list || []).map((k) => (k.pick === pick ? { ...k, custom: r.body.names } : k)));
    setSaved('Saved. The lookup uses it after the next roster read (asked for now).');
    return '';
  };

  if (!admin?.key) return null;
  if (!kids) {
    return (
      <form className="hist-unlock gp-nicknames" onSubmit={async (e) => {
        e.preventDefault();
        if (historyUnlocked()) { await load(); return; }
        if (!pass.trim() || busy) return;
        setBusy(true);
        const res = await unlockHistory(url, loadSyncSession(), pass);
        setPass('');
        if (!res.ok) { setBusy(false); setNote(res.message); return; }
        await load();
        setBusy(false);
      }}>
        {historyUnlocked() ? null : (
          <div className="field">
            <label htmlFor="gp-nick-pass">Passphrase</label>
            <input id="gp-nick-pass" type="password" autoComplete="off" value={pass} onChange={(e) => setPass(e.target.value)} />
            <span className="hint">The children’s names open in this browser only. The passphrase isn’t sent anywhere or saved.</span>
          </div>
        )}
        <button type="submit" className="ghost section-jump" disabled={busy || (!historyUnlocked() && !pass.trim())}>{busy ? 'Opening…' : 'Show the nicknames'}</button>
        {note ? <p className="hint" role="status">{note}</p> : null}
      </form>
    );
  }
  const shownRows = rows.filter((r) => rowMatches(r, q));
  return (
    <div className="gp-nicknames">
      <p className="hint">A parent can type any of these instead of the child’s first name. Add a nickname only the family uses, like Bubba for Robert.</p>
      <div className="field">
        <label htmlFor="gp-nick-find">Find a child</label>
        <input id="gp-nick-find" type="search" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {saved ? <p className="hint" role="status">{saved}</p> : null}
      {note ? <p className="hint" role="status">{note}</p> : null}
      <ul className="gp-nick-list" aria-label="Nicknames">
        {shownRows.map((row) => <Row key={row.pick} row={row} onSave={onSave} />)}
      </ul>
    </div>
  );
}
