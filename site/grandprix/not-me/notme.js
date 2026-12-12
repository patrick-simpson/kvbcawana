// "This wasn't me" page (owner 2026-12-12). The tap on Cancel is the confirmation: an email
// scanner that opens the link only ever asks what would be cancelled. The link's secrets leave
// the address bar at once and are never stored.
import { parseHash, viewFor } from './notme-logic.js';

const API = typeof window.gpApiBase === 'string' ? window.gpApiBase : '/api';
const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

const link = parseHash(location.hash);
if (location.hash) history.replaceState(null, '', location.pathname + location.search);

async function ask(cancel) {
  try {
    const res = await fetch(`${API}/v1/grandprix/not-me`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...link, ...(cancel ? { cancel: true } : {}) }),
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    return viewFor(res.status, await res.json().catch(() => null));
  } catch {
    return viewFor(0, null);
  }
}

function draw(v) {
  $('loading').hidden = true;
  const open = v.kind === 'open';
  $('question').hidden = !open;
  $('go').hidden = !open;
  $('result').hidden = open;
  $('result-title').textContent = v.kind === 'note' ? '' : v.text;
  $('result-title').hidden = v.kind !== 'cancelled';
  $('result-text').textContent = v.kind === 'cancelled' ? v.sub : v.text;
  $('cars').replaceChildren(...v.cars.map((c) => Object.assign(document.createElement('li'), { className: 'chip chip--league', textContent: c })));
  $('cars').hidden = !v.cars.length;
}

$('go').addEventListener('click', async () => {
  const b = /** @type {HTMLButtonElement} */ ($('go'));
  b.disabled = true;
  const v = await ask(true);
  if (v.kind === 'open') { b.disabled = false; v.kind = 'note'; v.text = 'That didn’t go through. Try again.'; b.hidden = false; }
  draw(v);
});

(async () => {
  if (!link) { draw(viewFor(404, null)); return; }
  draw(await ask(false));
})();
