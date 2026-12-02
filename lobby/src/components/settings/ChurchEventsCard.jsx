import { useCallback, useEffect, useId, useState } from 'react';
import { PanelCard } from './fields.jsx';
import { getChurchEvents, putChurchEvents, putChurchEventsChoice } from '../../lib/workerClient.js';
import { localDateStr } from '../../lib/calendarLogic.js';
import {
  CHURCH_EVENTS_LIMITS, CHURCH_EVENTS_MAX, addDays, christmasLookOn, churchEventsLayout, churchEventsLook, dateTile, isDateKey,
  upcomingChurchEvents,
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

const BLANK = { id: '', date: '', time: '', title: '', where: '', blurb: '' };

/** The list's one-line summary of an event. @param {any} e */
export function eventLine(e) {
  const t = dateTile(e.date);
  return `${t.weekday.slice(0, 3)} ${t.month.charAt(0)}${t.month.slice(1).toLowerCase()} ${t.day}${e.time ? `, ${e.time}` : ''}`;
}

/**
 * Words for the form's problem, or '' when it can be saved.
 * @param {typeof BLANK} f
 */
export function formProblem(f) {
  if (!isDateKey(f.date)) return 'Pick the date.';
  if (!f.title.trim()) return 'Give it a name.';
  return '';
}

/**
 * What the TV shows now.
 * @param {any[]} events @param {string} today
 */
export function onTvWords(events, today) {
  const n = upcomingChurchEvents(events, today).length;
  if (!n) return 'Nothing is coming up, so the TV leaves this screen out.';
  return `The TV shows the next ${n === 1 ? 'event' : `${n} events`} (up to ${CHURCH_EVENTS_MAX}), in turn with the other promos.`;
}

export default function ChurchEventsCard() {
  const id = useId();
  const today = localDateStr(new Date());
  const [data, setData] = useState(/** @type {{ rev: number, events: any[], layout?: string, look?: string }|null} */ (null));
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(/** @type {typeof BLANK|null} */ (null));

  const load = useCallback(() => getChurchEvents().then((a) => {
    if (a.ok) { setData(a.body); setProblem(''); } else setProblem(a.message);
  }), []);
  useEffect(() => { load(); }, [load]);

  /** @param {any[]|null} events @param {string} done @param {{ layout?: string, look?: string }} [choice] */
  const save = async (events, done, choice) => {
    if (!data) return false;
    setBusy(true);
    const a = choice ? await putChurchEventsChoice(choice, data.rev) : await putChurchEvents(events || [], data.rev);
    setBusy(false);
    if (a.ok) { setData(a.body); setProblem(''); setNote(done); return true; }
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

  const events = data ? data.events : [];
  return (
    <PanelCard title="Church events" tab="#344F3D">
      <p className="hint">The church’s upcoming events for the lobby TV’s “Church events” screen. Each change shows on every screen at once; an event leaves the TV by itself the day after.</p>
      {problem && <p className="hint hint--warn" role="status">{problem}</p>}
      {!data && !problem && <p className="hint" role="status">Reading…</p>}
      {data && (
        <>
          <p className="hint" role="status" data-church-events-status>{onTvWords(events, today)}</p>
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
              {events.map((ev) => (
                <li key={ev.id} className={ev.date < today ? 'is-past' : undefined}>
                  <span className="church-events-list__when">{eventLine(ev)}</span>
                  <span className="church-events-list__title">{ev.title}{ev.date < today ? ' (past)' : ''}</span>
                  <span className="church-events-list__acts">
                    <button type="button" className="ghost small" disabled={busy} onClick={() => { setNote(''); setProblem(''); setForm({ ...BLANK, ...ev }); }}>Edit</button>
                    <button type="button" className="ghost small" disabled={busy} aria-label={`Remove ${ev.title}`} onClick={() => remove(ev)}>Remove</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {!form && (
            <button type="button" className="primary" disabled={busy} onClick={() => { setNote(''); setProblem(''); setForm({ ...BLANK, date: addDays(today, 7) }); }}>
              Add an event
            </button>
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
                <input id={`${id}-title`} type="text" placeholder="Christmas Concert" maxLength={CHURCH_EVENTS_LIMITS.title} value={form.title} onChange={field('title')} required />
              </div>
              <div className="field">
                <label htmlFor={`${id}-where`}>Where <span className="hint">(leave empty when it is at the church)</span></label>
                <input id={`${id}-where`} type="text" placeholder="Best Western, Waterville" maxLength={CHURCH_EVENTS_LIMITS.where} value={form.where} onChange={field('where')} />
              </div>
              <div className="field">
                <label htmlFor={`${id}-blurb`}>A line about it <span className="hint">(optional, {CHURCH_EVENTS_LIMITS.blurb} letters at most)</span></label>
                <textarea id={`${id}-blurb`} rows={2} placeholder="Join us for a concert by The Hyssongs." maxLength={CHURCH_EVENTS_LIMITS.blurb} value={form.blurb} onChange={field('blurb')} />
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
