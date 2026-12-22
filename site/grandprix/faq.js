// The Grand Prix questions (awana.kvbchurch.org/grandprix/faq/): the page reads without any
// script. This only (1) opens the question a link points at (#cost, #privacy...) and keeps
// the address in step with the open question, and (2) fills every `[data-gp]` date again from
// the Worker's live season, so a date a leader changes in /settings shows without a rebuild.
import * as gp from './shared/grandPrix.js';
import { keepTimes, seasonTokens } from './logic.js';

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
// A question opens and closes with a smooth height (and the checkered marker in gp.css);
// with prefers-reduced-motion: reduce it opens at once, as a plain <details>.
const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
for (const d of document.querySelectorAll('details.faq')) {
  const a = /** @type {HTMLElement | null} */ (d.querySelector('.faq-a'));
  const s = d.querySelector('summary');
  if (!a || !s) continue;
  /** @type {Animation | null} */ let anim = null;
  const settle = () => { d.classList.remove('is-moving', 'is-closing'); anim = null; };
  s.addEventListener('click', (e) => {
    if (still()) return;
    e.preventDefault();
    const from = a.getBoundingClientRect().height;
    const closing = d.open && !d.classList.contains('is-closing');
    if (anim) { anim.onfinish = null; anim.cancel(); }
    d.classList.add('is-moving');
    if (closing) {
      d.classList.add('is-closing');
      anim = a.animate([{ height: `${from}px`, opacity: 1 }, { height: '0px', opacity: 0 }], { duration: 220, easing: 'cubic-bezier(.4,0,.8,.6)' });
      anim.onfinish = () => { d.open = false; settle(); };
    } else {
      d.classList.remove('is-closing');
      d.open = true;
      anim = a.animate([{ height: `${from}px`, opacity: from ? 1 : 0 }, { height: `${a.scrollHeight}px`, opacity: 1 }], { duration: 300, easing: 'cubic-bezier(.2,.8,.2,1)' });
      anim.onfinish = settle;
    }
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
      if (k && k in t) el.textContent = keepTimes(t[k]);
    }
  } catch { /* the built dates stay */ }
})();
