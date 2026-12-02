// The presenter's own tools on the phone / laptop page (owner 2026-12-02, for the one-time
// visitor giving a talk on a Sunday night): "My time", a private timer. Everything here is
// THIS device's alone: nothing is ever sent to the Worker or drawn on the TV, and it makes no
// request of any kind.
//
// My time: optional, set from the ⋯ menu ("My time") or the small "Set a timer" link once
// something is up: 5, 10, 15, 20, 30 minutes or typed. It starts when the first thing goes up
// (or at once if something already is), shows time used and time left beside the preview,
// turns amber at 5 minutes left (the last third of a shorter talk) and red at 0, then counts
// over ("2:10 over"). Kept in sessionStorage (TALK_KEY) for this visit only; a one-second
// local redraw while it runs. Words pure in logic.js (talkView). Every box marked [data-talk]
// shows it (the page's, the presenter view's, the rehearsal's).

import { TALK_KEY, talkFrom, talkMinutes, talkView } from './logic.js';

/**
 * @param {{ $: (id: string) => any, isUp: () => boolean, now?: () => number, storage?: Storage | null }} o
 *   isUp = something is on the TV now (the timer waits for it); storage = sessionStorage
 */
export function createTalkTimer({ $, isUp, now = () => Date.now(), storage = safeSession() }) {
  let t = talkFrom(read());
  let tick = 0;

  function read() { try { return storage ? storage.getItem(TALK_KEY) : null; } catch { return null; } }
  function save() {
    try {
      if (!storage) return;
      if (t) storage.setItem(TALK_KEY, JSON.stringify(t)); else storage.removeItem(TALK_KEY);
    } catch { /* memory only */ }
  }

  /** Set (minutes), restart, or clear (0). @param {number} min */
  function set(min) {
    const m = talkMinutes(min);
    t = m ? { min: m, startedAt: isUp() ? now() : 0 } : null;
    save();
    draw();
  }

  function restart() {
    if (!t) return;
    t = { ...t, startedAt: isUp() ? now() : 0 };
    save();
    draw();
  }

  /** The page saw something go up: a timer waiting starts now. */
  function seenUp() {
    if (t && !t.startedAt && isUp()) { t = { ...t, startedAt: now() }; save(); draw(); }
  }

  function draw() {
    const v = talkView(t, now());
    for (const box of document.querySelectorAll('[data-talk]')) {
      box.hidden = !v;
      if (!v) continue;
      box.dataset.tone = v.tone;
      box.dataset.started = String(v.started);
      box.setAttribute('aria-label', v.label);
      const used = box.querySelector('.talk-used');
      const left = box.querySelector('.talk-left');
      const fill = box.querySelector('.talk-fill');
      if (used && used.textContent !== v.used) used.textContent = v.used;
      if (left && left.textContent !== v.left) left.textContent = v.left;
      if (fill) fill.style.width = `${Math.round(v.fraction * 1000) / 10}%`;
    }
    const setLink = $('talk-set');
    if (setLink) setLink.hidden = Boolean(t);
    const restartBtn = $('talk-restart');
    if (restartBtn) restartBtn.hidden = !t;
    const offBtn = $('talk-off');
    if (offBtn) offBtn.hidden = !t;
    for (const b of document.querySelectorAll('#talk-picks [data-talk-min]')) b.setAttribute('aria-pressed', String(Boolean(t && t.min === Number(b.dataset.talkMin))));
    const running = Boolean(v && v.started);
    if (running && !tick) tick = setInterval(draw, 1000);
    if (!running && tick) { clearInterval(tick); tick = 0; }
  }

  function openPick(open) {
    const card = $('talk-pick');
    if (!card) return;
    const show = typeof open === 'boolean' ? open : card.hidden;
    card.hidden = !show;
    for (const id of ['btn-talk', 'talk-set']) if ($(id)) $(id).setAttribute('aria-expanded', String(show));
    if (show) {
      if (t && $('talk-min')) $('talk-min').value = String(t.min);
      setText($('talk-note'), '');
      card.scrollIntoView({ block: 'nearest' });
    }
  }

  function setText(el, w) { if (el && el.textContent !== w) el.textContent = w; }

  function wire() {
    if (!$('talk-pick')) return;
    for (const id of ['btn-talk', 'talk-set']) if ($(id)) $(id).addEventListener('click', () => openPick());
    for (const b of document.querySelectorAll('[data-talk] .talk-edit')) b.addEventListener('click', () => openPick(true));
    $('talk-picks').addEventListener('click', (e) => {
      const b = e.target.closest('[data-talk-min]');
      if (!b) return;
      set(Number(b.dataset.talkMin));
      openPick(false);
    });
    $('talk-pick').addEventListener('submit', (e) => {
      e.preventDefault();
      const m = talkMinutes($('talk-min').value);
      if (!m) { setText($('talk-note'), 'Type the minutes, from 1 to 180.'); return; }
      set(m);
      openPick(false);
    });
    $('talk-restart').addEventListener('click', () => { restart(); openPick(false); });
    $('talk-off').addEventListener('click', () => { set(0); openPick(false); });
    $('talk-close').addEventListener('click', () => openPick(false));
    draw();
  }

  return { wire, draw, set, restart, seenUp, openPick, current: () => t };
}

function safeSession() {
  try { return window.sessionStorage; } catch { return null; }
}
