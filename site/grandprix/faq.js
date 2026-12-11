// The Grand Prix questions (awana.kvbchurch.org/grandprix/faq/): the page reads without any
// script. This only (1) opens the question a link points at (#cost, #privacy...) and keeps
// the address in step with the open question, and (2) fills every `[data-gp]` date again from
// the Worker's live season, so a date a leader changes in /settings shows without a rebuild.
import * as gp from './shared/grandPrix.js';
import { seasonTokens } from './logic.js';

function openTarget() {
  const id = decodeURIComponent(location.hash.slice(1));
  const el = id ? document.getElementById(id) : null;
  if (el && el.tagName === 'DETAILS') {
    el.open = true;
    el.scrollIntoView({ block: 'start' });
    el.querySelector('summary')?.focus({ preventScroll: true });
  }
}

for (const d of document.querySelectorAll('details.faq')) {
  d.addEventListener('toggle', () => {
    if (d.open && location.hash !== `#${d.id}`) history.replaceState(null, '', `#${d.id}`);
  });
}
window.addEventListener('hashchange', openTarget);
openTarget();

(async () => {
  try {
    const res = await fetch(`${typeof window.gpApiBase === 'string' ? window.gpApiBase : '/api'}/v1/grandprix`, { cache: 'no-store', credentials: 'omit' });
    if (!res.ok) return;
    const info = await res.json();
    const t = seasonTokens(gp.sanitizeSeason(info.season), gp);
    for (const el of document.querySelectorAll('[data-gp]')) {
      const k = el.getAttribute('data-gp');
      if (k && k in t) el.textContent = t[k];
    }
  } catch { /* the built dates stay */ }
})();
