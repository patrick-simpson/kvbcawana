// Cast slides (KVBC Awana 12.1): the ONE module that moves a slide (docs/CAST-SLIDES-FORMAT.md
// sections 1 and 2, "Motion and sound"): a transition from one slide's drawing to the next,
// and a slide's builds (its items revealed one step at a time). The TV and the editor's
// Preview both play it, so what the Preview shows is what the TV does.
//
// Motion only with `prefers-reduced-motion: no-preference` (CLAUDE.md, Cast's motion rule):
// with "reduce motion" on, every change here is instant. Web Animations only (el.animate),
// so nothing here depends on a stylesheet: the element's own resting style is the end of
// every animation (an animation that is cut short leaves it exactly as it should be).

/** True when the computer asks for less motion (or cannot say). */
export function reducedMotion() {
  try {
    return typeof matchMedia !== 'function' || !matchMedia('(prefers-reduced-motion: no-preference)').matches;
  } catch {
    return true;
  }
}

/** Every running animation of `els` finished at once (a new step cut it short). @param {Element[]} els */
function settle(els) {
  for (const el of els) {
    if (!el || typeof el.getAnimations !== 'function') continue;
    for (const a of el.getAnimations()) { try { a.finish(); } catch { /* gone */ } }
  }
}

const EASE = 'cubic-bezier(0.2, 0, 0, 1)';
const EASE_IN_OUT = 'cubic-bezier(0.45, 0, 0.25, 1)';

/**
 * Play a transition from `oldHost` (the slide drawn now) to `newHost` (the next, already
 * drawn in its place ON TOP of the old one, both filling the same box). Resolves when the
 * new slide covers the box; the caller then takes the old host away. A missing old host,
 * `none`, or reduced motion = at once.
 * @param {HTMLElement | null} oldHost @param {HTMLElement} newHost
 * @param {{ kind: string, ms: number }} transition @param {{ reduced?: boolean }} [o]
 * @returns {Promise<void>}
 */
export async function playTransition(oldHost, newHost, transition, o = {}) {
  const reduced = o.reduced ?? reducedMotion();
  const kind = transition && transition.kind;
  const ms = Math.max(0, Number(transition && transition.ms) || 0);
  if (!oldHost || reduced || !ms || kind === 'none' || typeof newHost.animate !== 'function') return;
  /** @type {Animation[]} */
  const runs = [];
  if (kind === 'push') {
    runs.push(newHost.animate([{ transform: 'translateX(100%)' }, { transform: 'translateX(0)' }], { duration: ms, easing: EASE_IN_OUT }));
    runs.push(oldHost.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-100%)' }], { duration: ms, easing: EASE_IN_OUT, fill: 'forwards' }));
  } else if (kind === 'wipe') {
    runs.push(newHost.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: ms, easing: EASE_IN_OUT }));
  } else {
    // Fade (and anything unknown): the new slide cross-fades in over the old one.
    runs.push(newHost.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ms, easing: 'linear' }));
  }
  await Promise.all(runs.map((a) => a.finished.catch(() => {})));
}

/** How long each build effect takes, ms. */
export const BUILD_MS = Object.freeze({ appear: 0, fade: 500, rise: 600 });

/**
 * One item revealed with its effect (`data-effect`): appear at once, fade in, or fade in
 * rising a little. Its own opacity (a see-through item) is where a fade ends.
 * @param {HTMLElement} box @param {{ reduced?: boolean }} [o]
 */
export function revealItem(box, o = {}) {
  settle([box]);
  box.style.visibility = '';
  box.classList.remove('cs-unbuilt');
  const effect = box.dataset.effect || 'appear';
  const reduced = o.reduced ?? reducedMotion();
  if (reduced || effect === 'appear' || typeof box.animate !== 'function') return null;
  const to = box.style.opacity === '' ? 1 : Number(box.style.opacity);
  // `translate` moves the box without touching its own `transform` (a turned item stays turned).
  const frames = effect === 'rise'
    ? [{ opacity: 0, translate: '0 64px' }, { opacity: to, translate: '0 0' }]
    : [{ opacity: 0 }, { opacity: to }];
  return box.animate(frames, { duration: BUILD_MS[effect] || 500, easing: EASE });
}

/** One item hidden at once (Back steps a build back). @param {HTMLElement} box */
export function hideItem(box) {
  settle([box]);
  box.style.visibility = 'hidden';
  box.classList.add('cs-unbuilt');
}

/**
 * Bring a drawn stage to a build state: every built item (`data-build`, its step) shows when
 * its step <= `build`. With `animate`, items revealed now play their effect (together when
 * they share a step); items hidden now go at once. Returns the animations started.
 * @param {HTMLElement} stage @param {number} build @param {{ animate?: boolean, reduced?: boolean }} [o]
 */
export function applyBuild(stage, build, o = {}) {
  const out = [];
  for (const box of stage.querySelectorAll(':scope > .cs-item[data-build]')) {
    const el = /** @type {HTMLElement} */ (box);
    const step = Number(el.dataset.build) || 0;
    const shown = !el.classList.contains('cs-unbuilt');
    const want = step <= build;
    if (want && !shown) {
      if (o.animate) { const a = revealItem(el, o); if (a) out.push(a); } else { el.style.visibility = ''; el.classList.remove('cs-unbuilt'); }
    } else if (!want && shown) hideItem(el);
  }
  return out;
}

/** The build state a drawn stage shows (how many steps are showing). @param {HTMLElement} stage */
export function shownBuild(stage) {
  let n = 0;
  for (const box of stage.querySelectorAll(':scope > .cs-item[data-build]:not(.cs-unbuilt)')) n = Math.max(n, Number(/** @type {HTMLElement} */ (box).dataset.build) || 0);
  return n;
}
