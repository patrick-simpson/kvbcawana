import { useState } from 'react';
import { suggestHelper } from '../../lib/workerClient.js';

// "Suggest wording" under a text field (owner 2026-12-02/03: AI to fit a
// character limit and to word things better; Cloudflare's free AI through the
// sync service, worker/src/wording.js, routes.md 10.28). The letter count, and
// a button asking for three shorter ways when the text is over `max`, three
// better ways otherwise. A tap on one hands it to `onPick`; nothing else is sent
// anywhere. Used by the Church events card, the Tonight notice and the slide
// editor.

/** "42 / 50" and whether it is over. @param {string} text @param {number} max */
export function countWords(text, max) {
  const n = String(text || '').trim().length;
  return { text: `${n} / ${max}`, over: n > max };
}

/**
 * @param {{
 *   kind: string, value: string, max: number,
 *   context?: { title?: string, when?: string },
 *   onPick: (s: string) => void,
 *   countHint?: string,
 *   showCount?: boolean,
 *   ask?: (body: any) => Promise<{ ok: boolean, body: any, message: string }>,
 * }} props
 */
export default function WordingHelp({ kind, value, max, context = {}, onPick, countHint = '', showCount = true, ask = suggestHelper }) {
  const [state, setState] = useState(/** @type {{ busy?: boolean, list?: string[], note?: string }} */ ({}));
  const c = countWords(value, max);
  const run = async () => {
    setState({ busy: true });
    const a = await ask({ kind, text: value, max, context });
    if (!a.ok) { setState({ note: a.message }); return; }
    const list = Array.isArray(a.body?.suggestions) ? a.body.suggestions : [];
    setState({ list, note: list.length ? '' : 'No suggestion fit this time. Try again, or shorten it by hand.' });
  };
  return (
    <div className="wording">
      <div className="wording__row">
        {showCount && (
          <span className={`wording__count${c.over ? ' is-over' : ''}`} aria-live="polite">
            {c.over ? `Too long: ${c.text}` : c.text}{countHint ? ` ${countHint}` : ''}
          </span>
        )}
        {value.trim() && (
          <button type="button" className="ghost small" disabled={state.busy} onClick={run}>
            {state.busy ? 'Thinking…' : c.over ? 'Suggest a shorter way' : 'Suggest wording'}
          </button>
        )}
      </div>
      {state.list && state.list.length > 0 && (
        <ul className="wording__list" aria-label="Suggestions: tap one to use it">
          {state.list.map((s) => (
            <li key={s}>
              <button type="button" className="wording__pick" onClick={() => { onPick(s); setState({}); }}>
                <span>{s}</span><span className="wording__len">{s.length}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {state.note && <p className="hint">{state.note}</p>}
    </div>
  );
}
