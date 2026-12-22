'use strict';
// The black land every name tag stands on: low on the left, one hill on the right for the club's
// mark. Each club has its own kind of land.

// rise: how far the shape comes above its middle line. pad: the air a line of text keeps above it.
const LANDS = Object.freeze({
  puggle: { rise: 8, pad: 16 },                // round puddle ripples
  cubbie: { rise: 9, pad: 16 },                // a grassy hill
  spark: { rise: 14, pad: 24 },                // cloud tops
  't&t': { rise: 12, pad: 16 },                // the moon, with dips
  trek: { rise: 17, pad: 24 },                 // a far line of treetops
  journey: { rise: 9, pad: 16 },               // ridges
  plain: { rise: 7, pad: 16 },
});
const CLOUDS = [104, 72, 124, 86, 110, 70, 118, 92];
const TREES = [[30, 18], [22, 9], [36, 22], [26, 13], [20, 7], [34, 18]];
const RIDGES = [[0, 10], [0.09, -8], [0.2, 8], [0.3, -4], [0.42, 10], [0.55, -6], [0.68, 8], [0.8, -8], [0.9, 5], [1, -4]];
const CRATERS = [[210, 52], [430, 38], [640, 44]];

/**
 * @param {string} key the club's key, or anything else for plain land
 * @param {{ x0: number, x1: number, low: number, high: number, from: number, to: number, dips?: boolean }} o
 *   the land runs x0 to x1, at height `low` up to `from`, then climbs to `high` at `to`.
 *   dips: craters are allowed (no words are written in this ground)
 * @returns {{ base: (x: number) => number, points: number[][], rise: number, pad: number }}
 */
function makeGround(key, { x0, x1, low, high, from, to, dips = true }) {
  const land = LANDS[key] || LANDS.plain, points = [];
  const base = (x) => {
    const t = Math.max(0, Math.min(1, (x - from) / (to - from || 1)));
    return low + (high - low) * t * t * (3 - 2 * t);
  };
  const wave = (f) => { for (let x = x0; x <= x1; x += 4) points.push([x, base(x) + f(x)]); };
  if (key === 'spark') {
    let x = x0;
    points.push([x0, base(x0)]);
    for (let i = 0; x < x1; i++) {
      let w = CLOUDS[i % CLOUDS.length];
      if (x1 - x < w + 70) w = x1 - x;         // the last cloud takes what is left
      for (let t = 0; t <= 1.001; t += 0.05) {
        const q = x + w * t;
        points.push([q, base(q) + 8 - Math.max(0, Math.sin(Math.PI * t)) ** 0.7 * Math.min(20, w * 0.2)]);
      }
      x += w;
    }
  } else if (key === 'trek') {
    let x = x0;
    for (let i = 0; x < x1; i++) {
      const [w, h] = TREES[i % TREES.length], end = Math.min(x1, x + w), mid = Math.min(x1, x + w / 2);
      points.push([x, base(x)], [mid, base(mid) - h + 6], [end, base(end)]);
      x += w;
    }
  } else if (key === 't&t') {
    wave((x) => {
      let y = Math.sin(x / 70) * 4;
      if (!dips || base(x) < low - 4) return y;
      for (const [c, w] of CRATERS) {
        const t = Math.abs((x - c) / w);
        if (t < 1) y += Math.cos((t * Math.PI) / 2) * 15;
        else if (t < 1.8) y -= Math.sin(((t - 1) / 0.8) * Math.PI) * 7;
      }
      return y;
    });
  } else if (key === 'journey') {
    wave((x) => {
      const t = (x - x0) / (x1 - x0);
      let i = 0;
      while (i < RIDGES.length - 2 && RIDGES[i + 1][0] < t) i++;
      const [a, ya] = RIDGES[i], [b, yb] = RIDGES[i + 1];
      return ya + ((yb - ya) * (t - a)) / (b - a);
    });
  } else if (key === 'puggle') wave((x) => Math.sin(x / 44) * 7);
  else if (key === 'cubbie') wave((x) => Math.sin(x / 150 + 1) * 8);
  else wave((x) => Math.sin(x / 95) * 6);
  // Straight up and down at both ends, so the corners of the tag stay square.
  points[0] = [x0, points[0][1]];
  points.push([x1, points[points.length - 1][1]]);
  return { base, points, rise: land.rise, pad: land.pad };
}

module.exports = { makeGround, LANDS };
