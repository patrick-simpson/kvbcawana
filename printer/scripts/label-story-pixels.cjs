'use strict';
// Reading a Storybook name tag (owner 2026-12-22, design C) back out of its pixels, so the golden
// suite can hold it to what a volunteer sees on the paper rather than to the layout's own
// arithmetic: the name is big and whole, the words do not run together, and every safety sign
// is there. Pure black and white, so none of this depends on a host's fonts.
// All sizes are fractions of the paper, so one check serves the 1200x600 and the 812x406 tag.
// An image here is { w, h, data } with `data` RGBA, as label-golden's pixels() makes it.

const dark = (im, x, y) => im.data[(y * im.w + x) * 4] < 128;

/** Every pixel is pure black or pure white and opaque: what the printer is given. */
function pureBlackAndWhite(im) {
  const d = im.data;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] !== 255 || d[i] !== d[i + 1] || d[i] !== d[i + 2] || (d[i] !== 0 && d[i] !== 255)) return false;
  }
  return true;
}

/** The share of the paper that is ink. */
function inkShare(im) {
  let n = 0;
  for (let i = 0; i < im.data.length; i += 4) if (im.data[i] < 128) n++;
  return n / (im.w * im.h);
}

/** Ink anywhere in a box (fractions of the paper)? */
function inkIn(im, x0, y0, x1, y1) {
  for (let y = Math.floor(y0 * im.h); y < Math.ceil(y1 * im.h); y++) {
    for (let x = Math.floor(x0 * im.w); x < Math.ceil(x1 * im.w); x++) if (dark(im, x, y)) return true;
  }
  return false;
}

/**
 * The bands of ink, top to bottom, in the left-hand strip of the tag (where the name and the last
 * name are), each as { y0, y1 } in fractions of the paper's height. Two lines of words that touch
 * are one band, which is exactly what is wrong with them.
 */
function bands(im, from = 0.02, to = 0.25) {
  const x0 = Math.floor(from * im.w), x1 = Math.floor(to * im.w), out = [];
  let start = -1;
  for (let y = 0; y <= im.h; y++) {
    let ink = false;
    if (y < im.h) for (let x = x0; x < x1 && !ink; x++) ink = dark(im, x, y);
    if (ink && start < 0) start = y;
    if (!ink && start >= 0) { out.push({ y0: start / im.h, y1: y / im.h }); start = -1; }
  }
  return out;
}

/**
 * The signs' tiles: the white insides of the rounded boxes in the lower part of the tag. A tile's
 * inside is closed by its black border, so it is one patch of white whatever is drawn on it.
 * Returns their boxes (fractions of the paper), left to right, top to bottom.
 */
function tiles(im) {
  const { w, h } = im, seen = new Uint8Array(w * h), stack = new Int32Array(w * h), out = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || dark(im, start % w, (start / w) | 0)) continue;
    let top = 0, x0 = w, y0 = h, x1 = 0, y1 = 0, area = 0;
    stack[top++] = start; seen[start] = 1;
    while (top) {
      const p = stack[--top], x = p % w, y = (p / w) | 0;
      area++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      // The four neighbours; the arrays this used to make cost seconds on a 1200x600 tag.
      if (x > 0 && !seen[p - 1] && im.data[(p - 1) * 4] > 127) { seen[p - 1] = 1; stack[top++] = p - 1; }
      if (x < w - 1 && !seen[p + 1] && im.data[(p + 1) * 4] > 127) { seen[p + 1] = 1; stack[top++] = p + 1; }
      if (y > 0 && !seen[p - w] && im.data[(p - w) * 4] > 127) { seen[p - w] = 1; stack[top++] = p - w; }
      if (y < h - 1 && !seen[p + w] && im.data[(p + w) * 4] > 127) { seen[p + w] = 1; stack[top++] = p + w; }
    }
    const bw = (x1 - x0 + 1) / w, bh = (y1 - y0 + 1) / h;
    // A tile is a box, not a ring or a stripe: it fills most of its own box, is small, and sits low.
    if (bw >= 0.07 && bh >= 0.08 && bh <= 0.3 && y0 / h >= 0.4 && area / ((x1 - x0 + 1) * (y1 - y0 + 1)) > 0.4) {
      out.push({ x0: x0 / w, y0: y0 / h, x1: (x1 + 1) / w, y1: (y1 + 1) / h });
    }
  }
  return out.sort((a, b) => (Math.abs(a.y0 - b.y0) > 0.05 ? a.y0 - b.y0 : a.x0 - b.x0));
}

/** The longest run of ink straight above a point, in fractions of the paper's height. */
function inkAbove(im, x, y) {
  let n = 0;
  for (let yy = Math.floor(y * im.h) - 1; yy >= 0 && dark(im, Math.floor(x * im.w), yy); yy--) n++;
  return n / im.h;
}

module.exports = { pureBlackAndWhite, inkShare, inkIn, bands, tiles, inkAbove };
