// Cast slides: thumbnails, drawn by THE renderer (../../slides/render.js, mode 'thumb') and kept
// fitted to their box as it resizes (one ResizeObserver for all of them).
import { fitStage, renderSlide } from '../../slides/render.js';

const stages = new WeakMap();
const watcher = typeof ResizeObserver === 'function'
  ? new ResizeObserver((entries) => {
    for (const e of entries) {
      const st = stages.get(e.target);
      if (st && st.isConnected) fitStage(st, e.target);
    }
  })
  : null;

/**
 * Draw a slide small into `box` (an element with a size; .sl-thumb gives 16:9).
 * @param {HTMLElement} box @param {any} slide @param {(id: string) => Promise<string>} assetUrl
 */
export function drawThumb(box, slide, assetUrl) {
  const st = renderSlide(slide, { mode: 'thumb', assetUrl, autoFit: true });
  const old = stages.get(box);
  if (old && old.parentNode === box) old.replaceWith(st);
  else box.prepend(st);
  stages.set(box, st);
  if (box.clientWidth) fitStage(st, box);
  else requestAnimationFrame(() => { if (st.isConnected) fitStage(st, box); });
  if (watcher) watcher.observe(box);
  return st;
}

/** A 16:9 thumbnail box with the slide drawn in it. */
export function thumbBox(slide, assetUrl, cls = '') {
  const box = document.createElement('div');
  box.className = `sl-thumb${cls ? ` ${cls}` : ''}`;
  if (slide) drawThumb(box, slide, assetUrl);
  return box;
}
