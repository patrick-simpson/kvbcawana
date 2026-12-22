#!/usr/bin/env node
// The pictures on the name tags (owner 2026-12-22, "a variety of club images so that things
// don't get boring"): label-art/<set>.js, and how a child gets tonight's one.
//
//   1. Every set loads, has the count it should, its pictures have names of their own, stay inside
//      their boxes, leave the pen as they found it, and are drawn in black and white only: the
//      pen is watched, so a gray, a gradient, a see-through ink or a line of text is caught, not
//      just guessed at from pixels (the printer has no gray; the edges of a shape are the only
//      in-between there is, and the printer's threshold decides those).
//   2. Nothing that could be read as an allergy, a no-photo sign or a prize is in a club's set.
//   3. pickPicture: each child walks the whole set before a picture comes back, the same one on a
//      reprint, mostly different ones across a night.
//   4. A picture that throws, or throws halfway through a drawing, is left out and the tag still
//      prints, in both sizes.
//
// It loads only the modules that draw (never server.js), so it holds on any host's fonts.
//
// Run: node scripts/test-label-pictures.cjs

'use strict';

require('./print-safety.cjs');   // FIRST: no test ever prints on a real printer (owner 2026-12-11)
const fs = require('fs');
const os = require('os');
const path = require('path');

const PS = path.join(__dirname, '..', 'print-server');
process.env.AWANA_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'awana-pictures-'));
const { createCanvas } = require(path.join(PS, 'node_modules', '@napi-rs', 'canvas'));
const art = require(path.join(PS, 'server', 'label-art', 'index.js'));
const { generateLabel } = require(path.join(PS, 'server', 'label-render.js'));
const { dotsPath, dropLabelFiles } = require(path.join(PS, 'server', 'images.js'));
const look = require('./label-story-pixels.cjs');

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) passed++;
  else { failed++; console.error(`  \u2717 ${name}${detail ? ' \u2014 ' + detail : ''}`); }
}

// How many pictures each set has. A set that shrinks changes every child's order in it
// (docs/rules/labels.md): do that between club years, and change this number with it.
const COUNTS = { puggles: 12, cubbies: 12, sparks: 12, tnt: 12, trek: 12, journey: 12, christmas: 8, birthday: 5, plain: 6, 'step-up': 2 };
const BOX = { min: 260, max: 470 };   // a picture's width and height, in its own units
const MARGIN = 40;
// A round line or a rounded corner reaches half its width past where it is aimed. A picture may
// pass its box by this much; the ones that bring their own water or ground may pass it by more,
// each by the most it does today, so one that grows is caught (the layout places a picture by
// its box, and sinks the lake's own banks into the land: label-story.js shoreOf).
const OVERHANG = 12;
const OVERHANG_MORE = { 'journey/sailboat': 22 };

// What the pen may touch: the two inks, and nothing that is not ink.
const INKS = new Set(['#000', '#000000', '#fff', '#ffffff', 'black', 'white']);

/** A context that writes down every colour, gradient, pattern and word a picture asks for. */
function watched(ctx, seen) {
  const colour = (v) => String(v).trim().toLowerCase();
  return new Proxy(ctx, {
    get(target, prop) {
      const value = target[prop];
      if (typeof value !== 'function') return value;
      if (/^create(Linear|Radial|Conic)Gradient$|^createPattern$/.test(String(prop))) seen.paints.push(String(prop));
      if (/^(fillText|strokeText)$/.test(String(prop))) seen.text++;
      return (...args) => value.apply(target, args);
    },
    set(target, prop, value) {
      if (/^(fillStyle|strokeStyle|shadowColor)$/.test(String(prop))) {
        if (typeof value === 'string') seen.colours.add(colour(value)); else seen.paints.push(String(prop));
      }
      if (prop === 'globalAlpha' && value !== 1) seen.paints.push(`globalAlpha ${value}`);
      if (prop === 'shadowBlur' && value) seen.paints.push('shadowBlur');
      target[prop] = value;
      return true;
    },
  });
}

/** Draw one picture on transparent paper with a margin; what it asked for, and what it left. */
function drawn(p, who) {
  const c = createCanvas(p.w + 2 * MARGIN, p.h + 2 * MARGIN), ctx = c.getContext('2d');
  const seen = { colours: new Set(), paints: [], text: 0 };
  ctx.translate(MARGIN, MARGIN);
  p.draw(watched(ctx, seen), who);
  const t = ctx.getTransform();
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  return { seen, data, w: c.width, h: c.height, clean: t.a === 1 && t.b === 0 && t.c === 0 && t.d === 1 && t.e === MARGIN && t.f === MARGIN };
}

function pictures() {
  console.log('the sets: count, names, boxes and ink');
  check('every set is one of ours', Object.keys(COUNTS).sort().join() === [...art.SET_NAMES].sort().join(), art.SET_NAMES.join());
  for (const name of art.SET_NAMES) {
    const loaded = (() => { try { return require(path.join(PS, 'server', 'label-art', name)); } catch (e) { return e; } })();
    check(`${name}: the file loads`, Array.isArray(loaded), String(loaded && loaded.message));
    if (!Array.isArray(loaded)) continue;
    check(`${name}: all ${COUNTS[name]} pictures are in what index.js loads`, art.sets[name].length === COUNTS[name] && loaded.length === COUNTS[name], `${loaded.length} on disk, ${art.sets[name].length} loaded, wanted ${COUNTS[name]}`);
    const ids = loaded.map((p) => p.id);
    check(`${name}: every picture has a name of its own`, new Set(ids).size === ids.length);
    check(`${name}: names are plain words with hyphens`, ids.every((id) => /^[a-z]+(-[a-z]+)*$/.test(id)), ids.join(' '));

    for (const p of loaded) {
      const id = `${name}/${p.id}`;
      check(`${id}: a box between ${BOX.min} and ${BOX.max}`, p.w >= BOX.min && p.w <= BOX.max && p.h >= BOX.min && p.h <= BOX.max, `${p.w}x${p.h}`);
      check(`${id}: a draw function`, typeof p.draw === 'function');
      if (typeof p.draw !== 'function') continue;
      const birthday = name === 'birthday';
      // The birthday pictures hold the child's age in the host's own font: try a short age, a long one and none.
      for (const who of birthday ? [{ age: 7 }, { age: 12 }, {}] : [{}]) {
        const tag = birthday ? `${id} (age ${who.age || 'none'})` : id;
        let d;
        try { d = drawn(p, { ...who, font: (size) => `${size}px sans-serif` }); } catch (e) { check(`${tag}: draws`, false, e.message); continue; }

        // Inside its box. The feet of a picture that stands may run 8 past the bottom, into the ground.
        let outside = 0, ink = 0;
        for (let y = 0; y < d.h; y++) {
          for (let x = 0; x < d.w; x++) {
            if (d.data[(y * d.w + x) * 4 + 3] < 128) continue;
            ink++;
            const px = x - MARGIN, py = y - MARGIN;
            const over = OVERHANG_MORE[id] || OVERHANG;
            if (px < -over || px > p.w + over || py < -over || py > p.h + over + (p.air ? 0 : 8)) outside++;
          }
        }
        check(`${tag}: stays in its box (within ${OVERHANG_MORE[id] || OVERHANG} units of its edge)`, outside === 0, `${outside} dots outside ${p.w}x${p.h}`);
        check(`${tag}: it draws something, and not a slab`, ink > p.w * p.h * 0.05 && ink < p.w * p.h * 0.9, `${(ink / (p.w * p.h)).toFixed(2)} of the box`);
        check(`${tag}: leaves the pen where it found it`, d.clean);
        check(`${tag}: only black and white`, [...d.seen.colours].every((c) => INKS.has(c)), [...d.seen.colours].join(' '));
        check(`${tag}: no gradient, no pattern, nothing see-through`, !d.seen.paints.length, d.seen.paints.join(' '));
        if (!birthday) check(`${tag}: no text and no numbers`, d.seen.text === 0, String(d.seen.text));

        // After the printer's threshold only black and white is left, and the picture is still a picture.
        const flat = createCanvas(d.w, d.h), fx = flat.getContext('2d');
        fx.fillStyle = '#fff'; fx.fillRect(0, 0, d.w, d.h);
        const over = createCanvas(d.w, d.h); over.getContext('2d').putImageData(new (require(path.join(PS, 'node_modules', '@napi-rs', 'canvas')).ImageData)(new Uint8ClampedArray(d.data), d.w, d.h), 0, 0);
        fx.drawImage(over, 0, 0);
        const im = { w: d.w, h: d.h, data: fx.getImageData(0, 0, d.w, d.h).data };
        let black = 0;
        for (let i = 0; i < im.data.length; i += 4) if (im.data[i] < 128) black++;
        const share = black / (d.w * d.h);
        check(`${tag}: after the threshold, black and white are both there`, share > 0.04 && share < 0.8, share.toFixed(2));
      }
    }
  }
}

// ── 2. What a club's picture must never look like ────────────────────────────

function forbidden() {
  console.log('the sets: nothing that could be read as a warning');
  // Beside a warning sign these could be read as part of it (BUILD notes, owner 2026-12-22).
  const NEVER = new Set(['nut', 'nuts', 'acorn', 'acorns', 'milk', 'cow', 'cows', 'wheat', 'bread', 'egg', 'eggs', 'chick', 'chicks', 'hen', 'hens',
    'fish', 'crab', 'crabs', 'shrimp', 'lobster', 'bee', 'bees', 'wasp', 'wasps', 'strawberry', 'strawberries', 'cat', 'cats', 'dog', 'dogs',
    'camera', 'warning', 'triangle', 'drop', 'trophy', 'medal', 'rainbow']);
  // Only a birthday has these.
  const CELEBRATION = new Set(['cake', 'cupcake', 'balloon', 'balloons', 'present', 'party', 'hat']);
  for (const name of art.SET_NAMES) {
    for (const p of art.sets[name]) {
      const parts = p.id.split('-');
      check(`${name}/${p.id}: not an allergen, a warning or a prize`, !parts.some((w) => NEVER.has(w)));
      if (name !== 'birthday') check(`${name}/${p.id}: not a birthday picture`, !parts.some((w) => CELEBRATION.has(w)));
    }
  }
  check('Sparks has no lantern (Trek keeps its own)', !art.sets.sparks.some((p) => /lantern/.test(p.id)) && art.sets.trek.some((p) => p.id === 'lantern'));
  check('the plain set has no lantern either', !art.sets.plain.some((p) => /lantern/.test(p.id)));
  // A name in FOOD that no picture has would silently keep nothing out.
  const everyId = new Set(art.SET_NAMES.flatMap((n) => art.sets[n].map((p) => p.id)));
  check('every name in FOOD is a picture', [...art.FOOD].every((id) => everyId.has(id)), [...art.FOOD].filter((id) => !everyId.has(id)).join(' '));
  for (const name of art.SET_NAMES) {
    const left = art.setFor({ clubKey: null, allergy: true }) && art.sets[name].filter((p) => !art.FOOD.has(p.id));
    check(`${name}: a child with an allergy still has pictures to choose from`, left.length >= 2 && left.length >= art.sets[name].length / 2, String(left.length));
  }
  check('a child with an allergy is never given food, through setFor', ['puggle', 'cubbie', 'spark', 't&t', 'trek', 'journey', null].every((clubKey) => (
    [{}, { christmas: true }, { birthday: true }, { stepUp: true }].every((more) => art.setFor({ clubKey, allergy: true, ...more }).every((p) => !art.FOOD.has(p.id))))));
}

// ── 3. Choosing ──────────────────────────────────────────────────────────────

const days = (from, count) => {
  const [y, m, d] = from.split('-').map(Number);
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(y, m - 1, d + 7 * i)).toISOString().slice(0, 10));
};

function choosing() {
  console.log('choosing: a whole round before a repeat, the same on a reprint, a different one next door');
  for (const name of art.SET_NAMES) {
    const set = art.sets[name], n = set.length;
    const weeks = days('2027-01-06', Math.max(n * 3, 12));
    let bad = '', seam = '', same = '';
    for (const key of ['ivy sample sparks', 'testkid sample trek', 'bartholomew fitzwilliam t&t', 'zo\u00eb o\u2019sample puggles', 'jo', 'nguy\u1ec5n']) {
      const ids = weeks.map((night) => art.pickPicture(set, { key, night }).id);
      for (let r = 0; r + n <= ids.length; r += 1) if (new Set(ids.slice(r, r + n)).size !== n && !bad) bad = `${key} from week ${r + 1}`;
      // The second round is the first, in the same order: no reshuffle at the seam.
      if (ids.slice(0, n).join() !== ids.slice(n, 2 * n).join() && !seam) seam = key;
      // A reprint, and any day of the same club week, is the same picture.
      const night = weeks[4], once = art.pickPicture(set, { key, night }).id;
      for (const again of [night, night, ...[1, 2, 3].map((k) => new Date(Date.parse(night) + k * 86400000).toISOString().slice(0, 10))]) {
        if (art.weekOf(again) === art.weekOf(night) && art.pickPicture(set, { key, night: again }).id !== once && !same) same = `${key} ${again}`;
      }
    }
    check(`${name}: any ${n} weeks in a row show ${n} different pictures`, !bad, bad);
    check(`${name}: the next round is the same order (no reshuffle at the seam)`, !seam, seam);
    check(`${name}: a reprint, and the same week, is the same picture`, !same, same);

    // A night: many children, one club week.
    const kids = Array.from({ length: 60 }, (_, i) => `child ${i} sample`);
    const night = weeks[7], picked = kids.map((key) => art.pickPicture(set, { key, night }).id);
    const counts = {};
    for (const id of picked) counts[id] = (counts[id] || 0) + 1;
    let pairs = 0, equal = 0;
    for (let i = 0; i < picked.length; i++) for (let j = i + 1; j < picked.length; j++) { pairs++; if (picked[i] === picked[j]) equal++; }
    // Two children at random match one time in `n`; allow plenty of slack, none for "everyone the same".
    check(`${name}: children on one night mostly have different pictures`, equal / pairs <= 2.2 / n, `${(equal / pairs).toFixed(3)} of pairs match, ${n} pictures`);
    check(`${name}: and most of the set is out on the night`, Object.keys(counts).length >= Math.ceil(n * 0.75), `${Object.keys(counts).length} of ${n}`);
    check(`${name}: and no picture is on most tags`, Math.max(...Object.values(counts)) <= kids.length * (2.5 / n), JSON.stringify(counts));
  }
  check('no child or no night is the first picture', art.pickPicture(art.sets.trek, {}) === art.sets.trek[0] && art.pickPicture(art.sets.trek, { key: 'x' }) === art.sets.trek[0]
    && art.pickPicture(art.sets.trek, { key: 'x', night: 'tonight' }) === art.sets.trek[0]);
  check('an empty set is no picture', art.pickPicture([], { key: 'x', night: '2027-01-06' }) === null && art.pickPicture(undefined, {}) === null);
  check('a set is not changed by choosing from it', (() => { const before = art.sets.sparks.map((p) => p.id).join(); art.pickPicture(art.sets.sparks, { key: 'x', night: '2027-03-03' }); return before === art.sets.sparks.map((p) => p.id).join(); })());
}

// ── 4. A picture that fails ──────────────────────────────────────────────────

async function failing() {
  console.log('a picture that fails: the tag still prints');
  const TAG = { firstName: 'Bartholomew', lastName: 'Fitzwilliam', clubName: 'Sparks', pictureKey: 'bartholomew fitzwilliam sparks', pictureNight: '2027-01-06' };
  const logs = [], realWarn = console.warn;
  const set = art.sets.sparks, real = set.map((p) => p.draw);
  const tagWith = async (draw, what) => {
    set.forEach((p) => { p.draw = draw; });
    logs.length = 0; console.warn = (...a) => logs.push(a.join(' '));
    let r;
    try { r = await generateLabel({ ...TAG }); } finally { console.warn = realWarn; set.forEach((p, i) => { p.draw = real[i]; }); }
    const files = [r.pngPath, dotsPath(r.pngPath)].map((f) => fs.existsSync(f));
    const big = await pixelsOf(r.buffer), small = await pixelsOf(r.buffer203);
    dropLabelFiles(r.pngPath);
    check(`${what}: the tag is still the new look, at both sizes`, !!r.buffer203 && big.w === 1200 && big.h === 600 && small.w === 812 && small.h === 406, `${big.w}x${big.h}`);
    check(`${what}: both files were written`, files.every(Boolean));
    check(`${what}: still pure black and white, with real ink`, look.pureBlackAndWhite(big) && look.pureBlackAndWhite(small) && look.inkShare(big) > 0.1 && look.inkShare(big) < 0.55);
    check(`${what}: the name is still there, big, with the last name under it`, look.bands(big).filter((b) => b.y0 < 0.85).length >= 2);
    check(`${what}: no picture is named`, !r.picture, r.picture);
    check(`${what}: one line in the log, with no name in it`, logs.length >= 1 && !/Bartholomew|Fitzwilliam/i.test(logs.join(' ')), logs.join(' | '));
    return { big, small };
  };

  await tagWith(() => { throw new Error('Bartholomew Fitzwilliam'); }, 'a picture that throws at once');
  // Halfway: it has moved the paper, clipped it and painted a slab before it fell over.
  const { big } = await tagWith((x) => {
    x.save(); x.translate(400, 300); x.scale(3, 3); x.rect(0, 0, 10, 10); x.clip();
    x.fillStyle = '#000'; x.fillRect(-1000, -1000, 4000, 4000);
    throw new Error('halfway');
  }, 'a picture that throws halfway');
  check('a picture that fell over halfway leaves no mark on the tag: the corners of the paper are white', !look.inkIn(big, 0.0, 0.0, 0.5, 0.0035));
}

async function pixelsOf(png) {
  const { loadImage } = require(path.join(PS, 'node_modules', '@napi-rs', 'canvas'));
  const img = await loadImage(png), c = createCanvas(img.width, img.height), x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  return { w: img.width, h: img.height, data: x.getImageData(0, 0, img.width, img.height).data };
}

(async () => {
  pictures();
  forbidden();
  choosing();
  await failing();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
