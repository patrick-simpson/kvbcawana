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
//
// The presenter view (owner 2026-12-02: a laptop or tablet at the front, like PowerPoint's
// presenter view): while slides (a PDF or a Cast slide) are up on a window at least
// PRESENTER_VIEW_MIN_PX wide, "Presenter view" turns the page into one dark full-window
// layout: the slide on the TV big, the NEXT slide, the speaker notes large, My time, "Slide 3
// of 12", big Back / Next and a Full screen button (the Fullscreen API). Keys (logic.js
// presenterKey): → / Space / PageDown next, ← / PageUp back, B or "." the TV dark, Esc leaves.
// It is the SAME page laid out again (the preview, its drawings and notes, the big Back / Next
// and the timer are the ones already there), so it costs no request beyond the state read the
// page already makes. Chosen, not the default: a laptop visitor who shares a screen or shows a
// video keeps the simple page, and slides on a small window never jump into it. It stays on
// (for this page) until left: slides that come down step it aside, the next slides bring it back.

import { PRESENTER_VIEW_MIN_PX, TALK_KEY, presenterKey, talkFrom, talkMinutes, talkView } from './logic.js';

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
    for (const id of ['talk-set', 'rh-talk']) if ($(id)) $(id).hidden = Boolean(t);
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
    for (const id of ['btn-talk', 'talk-set', 'rh-talk']) if ($(id)) $(id).setAttribute('aria-expanded', String(show));
    if (show) {
      if (t && $('talk-min')) $('talk-min').value = String(t.min);
      setText($('talk-note'), '');
      card.scrollIntoView({ block: 'nearest' });
    }
  }

  function setText(el, w) { if (el && el.textContent !== w) el.textContent = w; }

  function wire() {
    if (!$('talk-pick')) return;
    for (const id of ['btn-talk', 'talk-set', 'rh-talk']) if ($(id)) $(id).addEventListener('click', () => openPick());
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

/**
 * @param {{
 *   $: (id: string) => any, root: HTMLElement,
 *   slidesUp: () => boolean, step: (dir: number) => void, black: () => void,
 *   label: () => string, blackOn: () => boolean, onLayout?: () => void,
 *   simpleKeys?: () => boolean,
 * }} o  simpleKeys = the simple page is showing its slides (a clicker's keys work there too);
 *   root = the section laid out again; onLayout = after it changes size (the preview redraws)
 */
export function createPresenterView({ $, root, slidesUp, step, black, label, blackOn, onLayout = () => {}, simpleKeys = () => false }) {
  let wanted = false;
  const wide = window.matchMedia ? window.matchMedia(`(min-width: ${PRESENTER_VIEW_MIN_PX}px)`) : null;
  const isWide = () => (wide ? wide.matches : window.innerWidth >= PRESENTER_VIEW_MIN_PX);
  const on = () => root.classList.contains('pv-on');

  function draw() {
    const can = slidesUp() && isWide();
    const was = on();
    const now = wanted && can;
    root.classList.toggle('pv-on', now);
    document.documentElement.classList.toggle('pv-page', now);
    if ($('btn-pv')) $('btn-pv').hidden = !can || now;
    if ($('pv-bar')) $('pv-bar').hidden = !now;
    if (now) {
      const w = label();
      if ($('pv-label').textContent !== w) $('pv-label').textContent = w;
      const dark = blackOn();
      $('pv-black').setAttribute('aria-pressed', String(dark));
      const words = dark ? 'Show the TV again' : 'Make the TV dark';
      if ($('pv-black').textContent !== words) $('pv-black').textContent = words;
      $('pv-full').textContent = document.fullscreenElement ? 'Leave full screen' : 'Full screen';
    }
    if (now !== was) {
      if (!now && document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
      // The boxes changed size: the slides are drawn again for it (after the layout settles).
      requestAnimationFrame(() => onLayout());
    }
  }

  function open() { wanted = true; draw(); if (on()) $('steer-next').focus({ preventScroll: true }); }
  function leave() { wanted = false; draw(); }

  function onKey(e) {
    // Off the presenter view: only the keys a clicker sends, and only while slides are in front.
    if (!on() && !(slidesUp() && simpleKeys() && SIMPLE_KEYS.has(e.key))) return;
    const t = /** @type {HTMLElement} */ (e.target);
    if (t && (t.closest('input, textarea, select, [contenteditable="true"]') || t.closest('.talk-pick'))) return;
    const k = presenterKey(e);
    if (!k) return;
    e.preventDefault();
    if (k === 'next') step(1);
    else if (k === 'back') step(-1);
    else if (k === 'black') black();
    else if (k === 'leave' && !document.fullscreenElement) leave();
  }

  function wire() {
    if (!$('btn-pv')) return;
    $('btn-pv').addEventListener('click', open);
    $('pv-exit').addEventListener('click', leave);
    $('pv-black').addEventListener('click', black);
    $('pv-full').addEventListener('click', () => {
      if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); return; }
      if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
    });
    document.addEventListener('fullscreenchange', () => { draw(); requestAnimationFrame(() => onLayout()); });
    document.addEventListener('keydown', onKey);
    if (wide && wide.addEventListener) wide.addEventListener('change', draw);
    draw();
  }

  return { wire, draw, open, leave, isOn: on };
}

/** The keys that turn slides on the simple page: a clicker's (PageDown / PageUp) and the side arrows. */
const SIMPLE_KEYS = new Set(['PageDown', 'PageUp', 'ArrowRight', 'ArrowLeft']);

function safeSession() {
  try { return window.sessionStorage; } catch { return null; }
}
