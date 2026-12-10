import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { PanelCard } from './fields.jsx';
import { eventsFromPhoto, getChurchEvents, putChurchEvents, putChurchEventsChoice } from '../../lib/workerClient.js';
import WordingHelp, { countWords as countLetters } from './WordingHelp.jsx';
import { localDateStr } from '../../lib/calendarLogic.js';
import {
  CHURCH_EVENTS_LIMITS, CHURCH_EVENTS_MAX, CHURCH_EVENTS_WINDOW_MAX, CHURCH_EVENTS_WINDOW_MIN, addDays, christmasLookOn, churchEventOnTvFrom,
  churchEventsLayout, churchEventsLook, churchEventsWindowDays, dateTile, isChurchEventsWindow, isDateKey, upcomingChurchEvents,
} from '../../../../shared/churchEvents.js';

/** How the TV shows them (owner 2026-12-02; the spotlight is the default). */
export const LAYOUT_CHOICES = [
  { layout: 'spotlight', label: 'Spotlight', hint: 'One event large on the left, every event listed on the right; the spotlight moves down the list.' },
  { layout: 'one', label: 'One at a time', hint: 'Each event fills the screen on its own, then slides to the next.' },
  { layout: 'list', label: 'All on one screen', hint: 'The next events together, in two columns like the printed sign.' },
];

/** The look (owner 2026-12-02: Christmas by default in December). */
export const LOOK_CHOICES = [
  { look: 'auto', label: 'Automatic', hint: 'Christmas colours and lights through December, the church’s plain look the rest of the year.' },
  { look: 'plain', label: 'Plain', hint: 'The church’s plain look all year.' },
  { look: 'christmas', label: 'Christmas', hint: 'Christmas colours and lights now, whatever the month.' },
];

// Church events (owner 2026-12-02: "an easy place for new events to be
// added"): the list the lobby TV's "Church events" screen shows, kept by the
// sync service (worker/src/churchevents.js, routes.md 10.26) so every screen
// has it at once. One event at a time in a small form; every Add, Save and
// Remove is saved straight away (no separate Save for the list). Past events
// leave the TV by themselves the day after, and the list two weeks later.

/** Sent on the window after the list is saved, so the other cards that show it (Calendar slides) re-read it. */
export const CHURCH_EVENTS_CHANGE_EVENT = 'awana-church-events-change';

const BLANK = { id: '', date: '', time: '', title: '', where: '', blurb: '' };

/** Typing may run past a field's limit (the count turns red and Save waits), up to this. */
const TYPED_MAX = 400;

/** "Sunday Dec 20, 11 AM" for the wording helper's context. @param {typeof BLANK} f */
function whenFor(f) {
  return isDateKey(f.date) ? eventLine(f) : '';
}

/** The list's one-line summary of an event. @param {any} e */
export function eventLine(e) {
  const t = dateTile(e.date);
  return `${t.weekday.slice(0, 3)} ${t.month.charAt(0)}${t.month.slice(1).toLowerCase()} ${t.day}${e.time ? `, ${e.time}` : ''}`;
}

/**
 * A photo, shrunk in the browser to at most `side` pixels on its long side, as
 * a JPEG data URL small enough to send (the Worker takes 900 KiB of image).
 * @param {File} file @param {number} [side]
 * @returns {Promise<string>}
 */
export async function shrinkPhoto(file, side = 1400) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    let scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
    for (let tries = 0; tries < 4; tries += 1) {
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * scale));
      c.height = Math.max(1, Math.round(img.naturalHeight * scale));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const data = c.toDataURL('image/jpeg', 0.82);
      if (data.length * 0.75 < 850 * 1024) return data;
      scale *= 0.75;
    }
    throw new Error('too-big');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Whether an event read from a photo can be added as it is: a date, a name,
 * and everything within its limit. Else the leader checks it in the form.
 * @param {any} e
 */
export function photoEventReady(e) {
  return formProblem({ ...BLANK, ...e }) === '';
}

/** The fields the wording helper serves, with the words used about them. */
export const WORDED = Object.freeze({ title: 'The name', where: 'Where', blurb: 'The line about it' });

/** "42 / 50" and whether it is over, for one of the event's fields. @param {string} text @param {'title'|'where'|'blurb'} k */
export function countWords(text, k) {
  return countLetters(text, CHURCH_EVENTS_LIMITS[k]);
}

/**
 * Words for the form's problem, or '' when it can be saved. Too long is a
 * problem, never cut silently: the leader shortens it (or takes a suggestion).
 * @param {typeof BLANK} f
 */
export function formProblem(f) {
  if (!isDateKey(f.date)) return 'Pick the date.';
  if (!f.title.trim()) return 'Give it a name.';
  for (const k of /** @type {Array<'title'|'where'|'blurb'>} */ (['title', 'where', 'blurb'])) {
    const c = countWords(f[k], k);
    if (c.over) return `${WORDED[k]} is too long (${c.text} letters). Shorten it, or tap Suggest wording.`;
  }
  return '';
}

/**
 * What the TV shows now.
 * @param {any[]} events @param {string} today @param {unknown} [windowDays]
 */
export function onTvWords(events, today, windowDays) {
  const n = upcomingChurchEvents(events, today, CHURCH_EVENTS_MAX, windowDays).length;
  const days = churchEventsWindowDays(windowDays);
  const within = `in the next ${days === 1 ? 'day' : `${days} days`}`;
  if (!n) return `Nothing is happening ${within}, so the TV leaves this screen out.`;
  return `The TV shows the next ${n === 1 ? 'event' : `${n} events`} (up to ${CHURCH_EVENTS_MAX}) happening ${within}, in turn with the other promos.`;
}

/**
 * The quiet mark on an event still outside the window: "Queued · on the TV
 * from Jan 19" (its date less the window), or '' when it is inside it or past.
 * @param {any} e @param {string} today @param {unknown} [windowDays]
 */
export function queuedWords(e, today, windowDays) {
  const from = churchEventOnTvFrom(e, today, windowDays);
  if (!from) return '';
  const t = dateTile(from);
  return `Queued · on the TV from ${t.month.charAt(0)}${t.month.slice(1).toLowerCase()} ${t.day}`;
}

/**
 * The days box's typed text as a window to save, or null (with the reason)
 * when it is not a whole number from 1 to 365.
 * @param {string} text
 * @returns {{ days: number|null, problem: string }}
 */
export function windowFromText(text) {
  const t = String(text ?? '').trim();
  const n = /^\d+$/.test(t) ? Number(t) : NaN;
  if (isChurchEventsWindow(n)) return { days: n, problem: '' };
  return { days: null, problem: `Days ahead must be a whole number from ${CHURCH_EVENTS_WINDOW_MIN} to ${CHURCH_EVENTS_WINDOW_MAX}.` };
}

export default function ChurchEventsCard() {
  const id = useId();
  const today = localDateStr(new Date());
  const [data, setData] = useState(/** @type {{ rev: number, events: any[], layout?: string, look?: string, windowDays?: number }|null} */ (null));
  // The days box's text while it is being typed in (null = show the saved number).
  const [daysText, setDaysText] = useState(/** @type {string|null} */ (null));
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(/** @type {typeof BLANK|null} */ (null));
  // Events read from a photo of the sign, waiting to be added (owner 2026-12-03).
  const [found, setFound] = useState(/** @type {any[]|null} */ (null));
  const [reading, setReading] = useState(false);
  const photoInput = useRef(/** @type {HTMLInputElement|null} */ (null));

  const readPhoto = async (/** @type {File|undefined} */ file) => {
    if (!file) return;
    setNote(''); setProblem(''); setReading(true); setFound(null);
    const image = await shrinkPhoto(file).catch(() => '');
    if (!image) { setReading(false); setProblem('That photo could not be opened. Try a JPEG or PNG.'); return; }
    const a = await eventsFromPhoto(image);
    setReading(false);
    if (!a.ok) { setProblem(a.message); return; }
    const list = Array.isArray(a.body?.events) ? a.body.events : [];
    if (!list.length) { setProblem('No events could be read from that photo. Try a closer, straighter photo of the sign.'); return; }
    setFound(list.map((e, i) => ({ ...BLANK, ...e, key: `p${i}` })));
  };
  /** Add these events from the photo to the list (each saved as typed). @param {any[]} picks */
  const addFound = async (picks) => {
    if (!data || !picks.length) return;
    const next = [...data.events, ...picks.map(({ key: _key, ...e }) => ({ ...e, id: '' }))];
    if (await save(next, picks.length === 1 ? `Added “${picks[0].title}”.` : `Added ${picks.length} events. Every screen has them now.`)) {
      setFound((f) => (f ? f.filter((x) => !picks.includes(x)) : f));
    }
  };

  const load = useCallback(() => getChurchEvents().then((a) => {
    if (a.ok) { setData(a.body); setProblem(''); } else setProblem(a.message);
  }), []);
  useEffect(() => { load(); }, [load]);

  /** @param {any[]|null} events @param {string} done @param {{ layout?: string, look?: string, windowDays?: number }} [choice] */
  const save = async (events, done, choice) => {
    if (!data) return false;
    setBusy(true);
    const a = choice ? await putChurchEventsChoice(choice, data.rev) : await putChurchEvents(events || [], data.rev);
    setBusy(false);
    if (a.ok) {
      setData(a.body); setProblem(''); setNote(done);
      window.dispatchEvent(new Event(CHURCH_EVENTS_CHANGE_EVENT));
      return true;
    }
    if (a.status === 409 && a.body && Array.isArray(a.body.events)) {
      setData(a.body);
      setNote('');
      setProblem('Someone else changed the list just now. Here is theirs; make your change again.');
      return false;
    }
    setProblem(a.message);
    return false;
  };

  const field = (k) => (e) => setForm((f) => (f ? { ...f, [k]: e.target.value } : f));

  const submit = async (e) => {
    e.preventDefault();
    if (!form || !data) return;
    const why = formProblem(form);
    if (why) { setProblem(why); return; }
    const next = form.id
      ? data.events.map((x) => (x.id === form.id ? { ...form } : x))
      : [...data.events, { ...form, id: '' }];
    if (await save(next, form.id ? 'Saved. Every screen has it now.' : 'Added. Every screen has it now.')) setForm(null);
  };

  const remove = (ev) => save(data.events.filter((x) => x.id !== ev.id), `Removed “${ev.title}”.`);

  // The days box saves when it is left (or Enter), like the card's other
  // controls save at once: a changed, usable number only.
  const saveDays = async () => {
    if (!data || daysText === null) return;
    const { days, problem: why } = windowFromText(daysText);
    if (days === null) { setNote(''); setProblem(why); return; }
    if (days === churchEventsWindowDays(data.windowDays)) { setDaysText(null); return; }
    if (await save(null, `The TV now shows events happening in the next ${days === 1 ? 'day' : `${days} days`}.`, { windowDays: days })) setDaysText(null);
  };
  const windowDays = churchEventsWindowDays(data?.windowDays);

  const events = data ? data.events : [];
  return (
    <PanelCard title="Church events" tab="#344F3D">
      <p className="hint">The church’s upcoming events for the lobby TV’s “Church events” screen. Each change shows on every screen at once; an event leaves the TV by itself the day after.</p>
      {problem && <p className="hint hint--warn" role="status">{problem}</p>}
      {!data && !problem && <p className="hint" role="status">Reading…</p>}
      {data && (
        <>
          <p className="hint" role="status" data-church-events-status>{onTvWords(events, today, windowDays)}</p>
          <div className="field church-events-window">
            <label htmlFor={`${id}-days`}>
              Show events happening in the next{' '}
              <input
                id={`${id}-days`} type="number" inputMode="numeric" min={CHURCH_EVENTS_WINDOW_MIN} max={CHURCH_EVENTS_WINDOW_MAX} step={1}
                className="church-events-window__days" disabled={busy}
                value={daysText ?? String(windowDays)}
                onChange={(e) => setDaysText(e.target.value)}
                onBlur={saveDays}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveDays(); } if (e.key === 'Escape') { setDaysText(null); setProblem(''); } }}
              />{' '}days
            </label>
            <p className="hint">Later events wait in the list and come onto the TV by themselves.</p>
          </div>
          <div className="field">
            <span className="field-label" id={`${id}-layout`}>How the TV shows them</span>
            <div className="store-night-modes" role="radiogroup" aria-labelledby={`${id}-layout`}>
              {LAYOUT_CHOICES.map((c) => {
                const on = churchEventsLayout(data.layout) === c.layout;
                return (
                  <button
                    key={c.layout} type="button" role="radio" aria-checked={on}
                    className={on ? 'primary' : 'secondary'} disabled={busy} title={c.hint}
                    onClick={() => { if (!on) save(null, `Every TV now shows them as “${c.label}”.`, { layout: c.layout }); }}
                  >{c.label}</button>
                );
              })}
            </div>
            <p className="hint">{LAYOUT_CHOICES.find((c) => c.layout === churchEventsLayout(data.layout))?.hint}</p>
          </div>
          <div className="field">
            <span className="field-label" id={`${id}-look`}>Look</span>
            <div className="store-night-modes" role="radiogroup" aria-labelledby={`${id}-look`}>
              {LOOK_CHOICES.map((c) => {
                const on = churchEventsLook(data.look) === c.look;
                return (
                  <button
                    key={c.look} type="button" role="radio" aria-checked={on}
                    className={on ? 'primary' : 'secondary'} disabled={busy} title={c.hint}
                    onClick={() => { if (!on) save(null, `Look set to “${c.label}”.`, { look: c.look }); }}
                  >{c.label}</button>
                );
              })}
            </div>
            <p className="hint">
              {LOOK_CHOICES.find((c) => c.look === churchEventsLook(data.look))?.hint}
              {' '}{christmasLookOn(data.look, today) ? 'Today: Christmas.' : 'Today: plain.'}
            </p>
          </div>
          {events.length > 0 && (
            <ul className="church-events-list">
              {events.map((ev) => {
                const queued = queuedWords(ev, today, windowDays);
                return (
                <li key={ev.id} className={ev.date < today ? 'is-past' : queued ? 'is-queued' : undefined}>
                  <span className="church-events-list__when">{eventLine(ev)}</span>
                  <span className="church-events-list__title">
                    {ev.title}{ev.date < today ? ' (past)' : ''}
                    {queued && <span className="church-events-list__queued" data-queued>{queued}</span>}
                  </span>
                  <span className="church-events-list__acts">
                    <button type="button" className="ghost small" disabled={busy} onClick={() => { setNote(''); setProblem(''); setForm({ ...BLANK, ...ev }); }}>Edit</button>
                    <button type="button" className="ghost small" disabled={busy} aria-label={`Remove ${ev.title}`} onClick={() => remove(ev)}>Remove</button>
                  </span>
                </li>
                );
              })}
            </ul>
          )}
          {!form && (
            <div className="church-events-adds">
              <button type="button" className="primary" disabled={busy} onClick={() => { setNote(''); setProblem(''); setForm({ ...BLANK, date: addDays(today, 7) }); }}>
                Add an event
              </button>
              <button type="button" className="secondary" disabled={busy || reading} onClick={() => photoInput.current?.click()}>
                {reading ? 'Reading the photo…' : 'Add from a photo of the sign'}
              </button>
              <input
                ref={photoInput} type="file" accept="image/*" hidden
                onChange={(e) => { readPhoto(e.target.files?.[0]); e.target.value = ''; }}
              />
            </div>
          )}
          {!form && found && found.length > 0 && (
            <div className="church-events-found">
              <p className="hint">Read from the photo. Check each one; nothing is added until you say so.</p>
              <ul className="church-events-list">
                {found.map((e) => {
                  const ready = photoEventReady(e);
                  return (
                    <li key={e.key}>
                      <span className="church-events-list__when">{isDateKey(e.date) ? eventLine(e) : 'No date'}</span>
                      <span className="church-events-list__title">{e.title}{ready ? '' : ' (check it)'}</span>
                      <span className="church-events-list__acts">
                        {ready && <button type="button" className="ghost small" disabled={busy} onClick={() => addFound([e])}>Add</button>}
                        <button type="button" className="ghost small" disabled={busy} onClick={() => { const { key: _key, ...rest } = e; setFound((f) => (f ? f.filter((x) => x !== e) : f)); setForm({ ...BLANK, ...rest, id: '' }); }}>
                          {ready ? 'Edit first' : 'Check and add'}
                        </button>
                        <button type="button" className="ghost small" disabled={busy} aria-label={`Skip ${e.title}`} onClick={() => setFound((f) => (f ? f.filter((x) => x !== e) : f))}>Skip</button>
                      </span>
                    </li>
                  );
                })}
              </ul>
              {found.filter(photoEventReady).length > 1 && (
                <button type="button" className="primary" disabled={busy} onClick={() => addFound(found.filter(photoEventReady))}>
                  Add all {found.filter(photoEventReady).length} ready ones
                </button>
              )}
            </div>
          )}
          {form && (
            <form className="church-events-form" onSubmit={submit}>
              <h4 className="church-events-form__head">{form.id ? 'Change this event' : 'New event'}</h4>
              <div className="church-events-form__row">
                <div className="field">
                  <label htmlFor={`${id}-date`}>Date</label>
                  <input id={`${id}-date`} type="date" value={form.date} onChange={field('date')} required />
                </div>
                <div className="field">
                  <label htmlFor={`${id}-time`}>Time <span className="hint">(optional)</span></label>
                  <input id={`${id}-time`} type="text" placeholder="11 AM" maxLength={CHURCH_EVENTS_LIMITS.time} value={form.time} onChange={field('time')} />
                </div>
              </div>
              <div className="field">
                <label htmlFor={`${id}-title`}>Name of the event</label>
                <input id={`${id}-title`} type="text" placeholder="Christmas Concert" maxLength={TYPED_MAX} value={form.title} onChange={field('title')} required />
                <WordingHelp kind="event-title" max={CHURCH_EVENTS_LIMITS.title} value={form.title} context={{ when: whenFor(form) }} onPick={(s) => setForm((f) => (f ? { ...f, title: s } : f))} />
              </div>
              <div className="field">
                <label htmlFor={`${id}-where`}>Where <span className="hint">(leave empty when it is at the church)</span></label>
                <input id={`${id}-where`} type="text" placeholder="Best Western, Waterville" maxLength={TYPED_MAX} value={form.where} onChange={field('where')} />
                {countWords(form.where, 'where').over && (
                  <WordingHelp kind="event-where" max={CHURCH_EVENTS_LIMITS.where} value={form.where} context={{ title: form.title }} onPick={(s) => setForm((f) => (f ? { ...f, where: s } : f))} />
                )}
              </div>
              <div className="field">
                <label htmlFor={`${id}-blurb`}>A line about it <span className="hint">(optional, {CHURCH_EVENTS_LIMITS.blurb} letters at most)</span></label>
                <textarea id={`${id}-blurb`} rows={2} placeholder="Join us for a concert by The Hyssongs." maxLength={TYPED_MAX} value={form.blurb} onChange={field('blurb')} />
                <WordingHelp kind="event-blurb" max={CHURCH_EVENTS_LIMITS.blurb} value={form.blurb} context={{ title: form.title, when: whenFor(form) }} onPick={(s) => setForm((f) => (f ? { ...f, blurb: s } : f))} />
              </div>
              <div className="church-events-form__acts">
                <button type="submit" className="primary" disabled={busy}>{form.id ? 'Save' : 'Add'}</button>
                <button type="button" className="secondary" disabled={busy} onClick={() => { setForm(null); setProblem(''); }}>Cancel</button>
              </div>
            </form>
          )}
          {note && <p className="hint" role="status">{note}</p>}
        </>
      )}
    </PanelCard>
  );
}
