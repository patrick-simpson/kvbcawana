// Race-style motion for the Grand Prix sign-up (owner 2026-12-11: "satisfying race style
// animations between clicks and screen changes"). It WATCHES the page (clicks, `hidden`,
// `aria-invalid`), so app.js keeps no motion code of its own and nothing here changes what the
// page does: every state change has already happened when the motion starts, input is never
// held, each piece is transform/opacity only and at most about 650 ms. With
// prefers-reduced-motion: reduce none of it runs (gp.css switches every CSS animation off too).
// Anything that moves over the page is aria-hidden and takes no taps; content is never hidden
// from a screen reader (the car numbers' real text stays in place while they roll).

export const still = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (id) => document.getElementById(id);

/**
 * A screen change: a checkered flag (`flag`) or a speed-line swipe (`speed`) runs across the
 * screen once, over the new screen already in place. Fixed and clipped to the viewport.
 * @param {'flag' | 'speed'} kind
 */
export function wipe(kind = 'flag') {
  if (still()) return null;
  const box = document.createElement('div');
  box.className = `gp-wipe gp-wipe--${kind}`;
  box.setAttribute('aria-hidden', 'true');
  const band = document.createElement('div');
  band.className = 'gp-wipe-band';
  box.append(band);
  document.body.append(box);
  const w = window.innerWidth;
  const slant = window.innerHeight * 0.4;
  const bandW = kind === 'flag' ? 1.5 * w : 1.1 * w;
  const a = band.animate([
    { transform: `translateX(${-bandW - slant}px) skewX(-12deg)` },
    { transform: `translateX(${w + slant}px) skewX(-12deg)` },
  ], { duration: kind === 'flag' ? 600 : 480, easing: 'cubic-bezier(.55,.05,.35,1)', fill: 'forwards' });
  const done = () => box.remove();
  a.onfinish = done;
  a.oncancel = done;
  setTimeout(done, 1200);
  return a;
}

/**
 * The finish screen's car numbers slam in one after another and roll up like a scoreboard. The
 * real "#12" stays in each <b> (and in the list's label); an aria-hidden copy rolls over it.
 */
export function rollCars(list = $('cars')) {
  if (!list || still()) return;
  [...list.children].forEach((li, i) => {
    const b = li.querySelector('b');
    if (!b) return;
    const delay = 600 + i * 220;   // after the flag has crossed
    li.animate([
      { opacity: 0, transform: 'translateY(-10px) scale(1.45)' },
      { opacity: 1, transform: 'scale(.94)', offset: 0.7 },
      { opacity: 1, transform: 'none' },
    ], { duration: 300, delay, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
    const m = /^#(\d+)$/.exec(b.textContent || '');
    if (!m) return;
    const n = Number(m[1]);
    const roll = document.createElement('i');
    roll.className = 'roll';
    roll.setAttribute('aria-hidden', 'true');
    roll.textContent = '#0';
    roll.style.top = `${b.offsetTop}px`;
    roll.style.height = `${b.offsetHeight}px`;
    li.append(roll);
    b.classList.add('is-rolling');
    const start = performance.now() + delay + 120;
    const SPIN = 420;
    let over = false;
    const land = () => {
      if (over) return;
      over = true;
      roll.textContent = `#${n}`;
      li.dataset.rolled = String(n);
      roll.remove();
      b.classList.remove('is-rolling');
      if (!still()) b.animate([{ transform: 'scale(1.35)' }, { transform: 'scale(.96)', offset: 0.6 }, { transform: 'none' }], { duration: 240, easing: 'ease-out' });
    };
    const frame = (t) => {
      if (over) return;
      const p = Math.min(1, Math.max(0, (t - start) / SPIN));
      roll.textContent = `#${Math.round(n * (1 - (1 - p) ** 3))}`;
      if (p >= 1) land(); else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    setTimeout(land, delay + 120 + SPIN + 600);   // a hidden tab pauses frames: the number still lands
  });
}

/** Squash and spring back, with a speed streak (CSS `.is-launch`). @param {Element} el */
function launch(el) {
  el.classList.remove('is-launch');
  void /** @type {HTMLElement} */ (el).offsetWidth;
  el.classList.add('is-launch');
}

/**
 * A chip tapped: the new racer card drives out of the chip into its place (FLIP).
 * @param {{ left: number, top: number, width: number, height: number }} from document coordinates
 * @param {HTMLElement} el
 */
function driveIn(from, el) {
  el.classList.remove('is-new');
  const to = el.getBoundingClientRect();
  if (!to.width || !to.height) return;
  const dx = from.left - (to.left + window.scrollX);
  const dy = from.top - (to.top + window.scrollY);
  el.classList.add('is-driving');
  const a = el.animate([
    { transformOrigin: '0 0', transform: `translate(${dx}px, ${dy}px) scale(${from.width / to.width}, ${from.height / to.height})`, opacity: 0.6 },
    { transformOrigin: '0 0', transform: 'translate(4px, 0) scale(1.01, 1)', opacity: 1, offset: 0.75 },
    { transformOrigin: '0 0', transform: 'none', opacity: 1 },
  ], { duration: 520, easing: 'cubic-bezier(.3,.7,.2,1)' });
  const end = () => el.classList.remove('is-driving');
  a.onfinish = end;
  a.oncancel = end;
}

/**
 * A removed racer: its card (already out of the list) slides off to the right as a ghost while
 * the cards under it slide up into the gap.
 */
function driveOff(rec) {
  const { li, list, top, height, followers } = rec;
  if (li.isConnected || !list.isConnected) return;
  for (const n of [li, ...li.querySelectorAll('[id]')]) n.removeAttribute('id');
  li.setAttribute('aria-hidden', 'true');
  li.inert = true;
  // No longer a racer to anything that counts racers (tests, the page): a ghost of one.
  li.className = li.classList.contains('racer--sib') ? 'racer-ghost racer-ghost--sib' : 'racer-ghost';
  li.style.top = `${top}px`;
  li.style.height = `${height}px`;
  list.append(li);
  const a = li.animate([
    { transform: 'none', opacity: 1 },
    { transform: 'translateX(115%) skewX(-10deg)', opacity: 0 },
  ], { duration: 260, easing: 'cubic-bezier(.5,0,.9,.4)', fill: 'forwards' });
  const gone = () => li.remove();
  a.onfinish = gone;
  a.oncancel = gone;
  setTimeout(gone, 800);
  for (const f of followers) {
    if (!f.el.isConnected) continue;
    const dy = f.top - (f.el.getBoundingClientRect().top + window.scrollY);
    if (Math.abs(dy) > 1) f.el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}

/** Run `fn` each time `el` goes from hidden to shown. */
function onShown(el, fn) {
  if (!el) return;
  let was = !el.hidden;
  new MutationObserver(() => {
    const now = !el.hidden;
    if (now && !was) fn();
    was = now;
  }).observe(el, { attributes: true, attributeFilter: ['hidden'] });
}

export function start() {
  let chip = null;
  let removing = null;

  // Before the page's own handlers (capture): what is where.
  document.addEventListener('click', (e) => {
    const t = /** @type {Element} */ (e.target);
    if (!(t instanceof Element)) return;
    const c = t.closest('.sib-chip');
    if (c) {
      const r = c.getBoundingClientRect();
      chip = { from: { left: r.left + window.scrollX, top: r.top + window.scrollY, width: r.width, height: r.height }, last: $('racers')?.lastElementChild || null };
    }
    const rm = t.closest('.racer-remove');
    const li = rm && rm.closest('.racer');
    const list = li && li.parentElement;
    if (li && list) {
      const lr = list.getBoundingClientRect();
      const r = li.getBoundingClientRect();
      const followers = [];
      for (let n = li.nextElementSibling; n; n = n.nextElementSibling) if (!n.classList.contains('racer-ghost')) followers.push({ el: n, top: n.getBoundingClientRect().top + window.scrollY });
      removing = { li, list, top: r.top - lr.top, height: r.height, followers };
    }
  }, true);

  // After them (bubble): what changed.
  document.addEventListener('click', (e) => {
    const t = /** @type {Element} */ (e.target);
    if (!(t instanceof Element)) return;
    const c = chip;
    const rm = removing;
    chip = null;
    removing = null;
    if (still()) return;
    if (c && t.closest('.sib-chip')) {
      const el = $('racers')?.lastElementChild;
      if (el instanceof HTMLElement && el !== c.last && !el.classList.contains('racer-ghost')) driveIn(c.from, el);
    }
    if (rm) driveOff(rm);
    const b = t.closest('.btn, .adult-toggle');
    if (b) launch(b);
  });
  document.addEventListener('animationend', (e) => {
    if (e.animationName === 'gp-launch' && e.target instanceof Element) e.target.classList.remove('is-launch');
  });

  // The league dropdown changed: it flips like a pit board.
  document.addEventListener('change', (e) => {
    const s = e.target;
    if (!(s instanceof HTMLSelectElement) || s.dataset.k !== 'league' || still()) return;
    const flip = [
      { transform: 'perspective(420px) rotateX(-90deg)', opacity: 0.3 },
      { transform: 'perspective(420px) rotateX(14deg)', opacity: 1, offset: 0.7 },
      { transform: 'none', opacity: 1 },
    ];
    for (const el of [s, s.closest('.racer')?.querySelector('.chip--league')]) if (el) el.animate(flip, { duration: 360, easing: 'ease-out' });
  });

  // A field marked wrong: a short bump.
  const form = $('form');
  if (form) {
    new MutationObserver((records) => {
      if (still()) return;
      const hit = new Set();
      for (const r of records) {
        const el = /** @type {Element} */ (r.target);
        if (el.getAttribute('aria-invalid') === 'true') hit.add(el.closest('.field') || el);
      }
      for (const el of hit) {
        el.animate([
          { transform: 'translateX(0)' }, { transform: 'translateX(-8px)' }, { transform: 'translateX(7px)' },
          { transform: 'translateX(-4px)' }, { transform: 'translateX(2px)' }, { transform: 'translateX(0)' },
        ], { duration: 340, easing: 'ease-out' });
      }
    }).observe(form, { attributes: true, subtree: true, attributeFilter: ['aria-invalid'] });
  }

  // Screen changes.
  onShown($('done'), () => { wipe('flag'); rollCars(); });
  onShown($('cancelled'), () => wipe('flag'));
  onShown(form, () => { if ($('edit-banner') && !$('edit-banner').hidden) wipe('speed'); });
}

start();
