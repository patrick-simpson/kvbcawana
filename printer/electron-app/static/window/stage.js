// The picture: the sky, the orange table and the things standing on it. It draws src/window-scene.js's
// scene and nothing else, and places everything from three numbers: how wide the window is, how high it is,
// and where the table's edge is (`table`, set by window.js from how much room the words need).
//
//   home    the things at the top of the window. Side by side while all is well; when something is wrong it
//           stands in the middle, big, and the others stand small behind it.
//   side    one thing on the left, beside a page of paper (Help cards, For the owner, Set up).
//   both    the printer and the TV side by side, as things to choose from ("What is this computer for?").
//   strip   a strip of sky and table over a page of paper, with nothing on it (the list of Help cards).
//
// Only `transform` and `opacity` move, for a quarter of a second, once. Nothing here has a timer.
'use strict';

const Stage = (() => {
  /** The room kept free at the top for the logo, Help, Set up and Windows' own buttons. */
  const TOP = 58;
  /** The paint behind each thing, for the thing at its own size. */
  const PAINT = { printer: [440, 312], tv: [510, 340], sheet: [430, 330], star: [400, 270], lock: [330, 250], laptop: [480, 320], clock: [360, 300] };
  /** The logo and its orange corner, with a little room around them: no sign comes in there. */
  const LOGO = { right: 296, bottom: 110 };
  /** How big each thing stands when it is the one that matters. */
  const FRONT = { printer: 1.08, tv: 1, sheet: 0.95, star: 1.2, lock: 1.32, laptop: 1.08 };
  const BEHIND = { printer: 0.52, tv: 0.46 };
  const BESIDE = { printer: 0.86, tv: 0.68, sheet: 0.76, star: 1.2, lock: 1.3, laptop: 0.78, clock: 0.98 };
  /** A thing this computer does not have yet, beside a question about it: plain, with nothing on it. */
  const PLAIN = { printer: { tone: 'none', kind: 'other', tag: 'none' }, tv: { tone: 'none', shows: 'unknown', name: '' } };

  let stage;
  const parts = {};   // for each thing: { thing, paint, drawn, look }
  const chips = {};
  const coming = [];  // what this draw puts on the table that was not there

  const between = (low, value, high) => Math.min(high, Math.max(low, value));

  function build(place) {
    stage = place;
    const sky = document.querySelector('.sky');
    const blob = (name) => `<svg class="cloud ${name}" viewBox="0 0 76.41 62.36" preserveAspectRatio="none"><path fill="currentColor" d="${SHAPES.blob}"/></svg>`;
    const star = (n) => `<svg class="star star-${n}" viewBox="0 0 12.61 12.61"><path fill="currentColor" d="${SHAPES.sparkle}"/></svg>`;
    sky.innerHTML = blob('cloud-a') + blob('cloud-b') + [1, 2, 3, 4, 5].map(star).join('');
    document.querySelector('.tab').insertAdjacentHTML('afterbegin', `<svg viewBox="0 0 205.36 132.53" preserveAspectRatio="none"><path fill="currentColor" d="${SHAPES.tab}"/></svg>`);
    for (const id of Object.keys(SIZES)) {
      const paint = drawing('div', { class: 'paint', 'data-on': 'no' }, splatArt());
      const thing = el('div', { class: 'thing', 'data-thing': id, 'data-on': 'no' });
      [paint.style.width, paint.style.height] = PAINT[id].map((n) => `${n}px`);
      [thing.style.width, thing.style.height] = SIZES[id].map((n) => `${n}px`);
      stage.prepend(paint);
      stage.append(thing);
      parts[id] = { thing, paint, drawn: '', look: '' };
    }
    for (const id of ['printer', 'tv']) { chips[id] = el('div', { class: 'chip', 'data-on': 'no' }); stage.append(chips[id]); }
  }

  /**
   * Put one part of the picture in its place. A part that was not there is seen only once it stands there
   * (`draw` ends with that; window.css moves only what can be seen), so nothing flies in from a corner.
   */
  function put(node, x, y, more = '') {
    node.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)${more}`;
    if (node.dataset.on !== 'yes') coming.push(node);
  }

  /** The drawing of one thing, made again only when something about it changed. */
  function dress(id, scene, name, clock) {
    const stopped = id === 'printer' && scene.front === 'printer' && Boolean(scene.chips.printer) && scene.chips.printer.word === 'Stopped';
    const about = { printer: [scene.printer, stopped], tv: [scene.tv], laptop: [name], clock: [clock || { from: 0, to: 0 }] }[id] || [];
    const key = JSON.stringify(about);
    const part = parts[id];
    if (part.drawn === key) return;
    // A tag that goes out is no change of the printer: a thing that stirs for every child draws the eye all evening.
    const look = JSON.stringify(about, (name, value) => (name === 'tag' ? undefined : value));
    const moves = part.look !== '' && part.look !== look;
    part.drawn = key;
    part.look = look;
    part.thing.innerHTML = { printer: printerArt, tv: tvArt, sheet: sheetArt, star: starArt, lock: lockArt, laptop: laptopArt, clock: clockArt }[id](...about);
    if (id === 'laptop' && name) part.thing.querySelector('[data-name]').textContent = name;
    // The name and the clock follow what a person is typing or pressing right now: no move for each letter.
    if (moves && part.thing.dataset.on === 'yes' && id !== 'laptop' && id !== 'clock') settle(part.thing.firstElementChild);
  }

  /** One small settling move, when a drawing changes. None for a person who asked for less motion. */
  function settle(node) {
    if (!node.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    node.animate([{ opacity: 0.3, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }], { duration: 200, easing: 'ease-out' });
  }

  /** The paint of a thing says how it is; a prop has the paint of what it means. */
  function toneOf(id, scene) {
    if (id === 'printer' || id === 'tv') return scene[id].tone;
    if (id === 'star') return 'work';
    if (id === 'lock' && scene.mood === 'look') return 'none';     // a yellow lock on yellow paint cannot be seen
    if (scene.mood === 'calm') return 'work';
    return id === 'sheet' ? 'look' : scene.mood === 'stopped' ? 'bad' : 'look';
  }

  /** Where the things stand on Home: { id: [middle, size] }. */
  function homePlaces(scene, unit, compact) {
    const three = scene.front !== 'printer' && scene.printer;                 // something stands on the left too
    // Beside the logo the wide ones are smaller, and the TV stands further off: neither may cover the printer.
    const at = compact ? { front: !three ? 0.57 : scene.front === 'tv' ? 0.7 : 0.64, left: 0.425, right: 0.86 } : { front: 0.5, left: 0.145, right: 0.86 };
    const size = three && compact ? { ...FRONT, laptop: 0.88, tv: 0.9 } : FRONT;
    if (scene.solo && scene[scene.front]) return { [scene.front]: [at.front, size[scene.front] * unit] };
    const pair = scene.printer && scene.tv && ['calm', 'unknown'].includes(scene.mood) && ['printer', 'tv'].includes(scene.front);
    if (pair && compact) return { printer: [0.5, 0.8 * unit], tv: [0.82, 0.68 * unit] };
    if (pair) return { printer: [0.36, 0.98 * unit], tv: [0.78, 0.9 * unit] };
    const places = { [scene.front]: [at.front, size[scene.front] * unit] };
    if (three) places.printer = [at.left, BEHIND.printer * unit];
    if (scene.front !== 'tv' && scene.tv) places.tv = [at.right, BEHIND.tv * unit];
    return places;
  }

  /** Where the small sign over a thing begins. */
  const signTop = (id, scale, table) => table + 6 - SIZES[id][1] * scale - chips[id].offsetHeight - 8;

  /**
   * Room for the `signed` things, once their signs are written: a sign that would lie on the orange corner takes
   * its thing further to the right. A thing alone goes to where it stands in a low window.
   */
  function clearOfLogo(places, signed, table, width) {
    for (const id of signed) {
      const place = places[id];
      const least = (LOGO.right + chips[id].offsetWidth / 2) / width;
      if (place[0] < least && signTop(id, place[1], table) < LOGO.bottom) place[0] = Math.max(least, Object.keys(places).length === 1 ? 0.57 : 0);
    }
    const { printer, tv } = places;
    if (!printer || !tv || printer[0] > tv[0]) return;
    // The two may not touch each other either.
    const enough = ((tv[0] - printer[0]) * width - 20) / ((SIZES.printer[0] * printer[1] + SIZES.tv[0] * tv[1]) / 2);
    if (enough < 1) { printer[1] *= enough; tv[1] *= enough; }
  }

  /** The small sign over a thing: its name, and one word in the thing's own tone. */
  function write(id, scene, unit) {
    const sign = scene.chips[id];
    const node = chips[id];
    const size = Math.round(between(17, 24 * unit, 28));
    const key = JSON.stringify([sign, size, scene.tv && scene.tv.name]);
    if (node.dataset.key !== key) {
      node.dataset.key = key;
      node.dataset.tone = sign.tone;
      node.replaceChildren(el('span', { class: 'chip-name' }, id === 'tv' ? scene.tv.name : 'Label printer'), el('span', { class: 'chip-word' }, sign.word));
      node.style.fontSize = `${size}px`;
    }
  }

  /**
   * @param {any} scene   src/window-scene.js
   * @param {{ layout: string, table: number, width: number, height: number, side: number, show?: string, name: string, clock?: { from: number, to: number } }} how
   *   `side`: how wide the picture beside a page is. `show`: the thing that stands there. `name`: this computer's.
   */
  function draw(real, how) {
    const { layout, table, width } = how;
    const scene = layout === 'side' || layout === 'both' ? { ...real, printer: real.printer || PLAIN.printer, tv: real.tv || PLAIN.tv } : real;
    document.body.style.setProperty('--table', `${table}px`);
    const room = table - TOP;
    const compact = layout === 'home' && table < 262;
    const signs = layout === 'home' && !compact;
    // Beside the logo there is less room across than under it; and the signs need 62 px over the things.
    const across = compact ? (width - 300) / 600 : width / 920;
    const high = layout === 'home' ? Object.entries(homePlaces(scene, 1, compact)).map(([id, [, size]]) => SIZES[id][1] * size) : [];
    const unit = between(0.28, Math.min(across, (signs ? room - 62 : room) / Math.max(262, ...high)), 1.7);
    let places = {};
    if (layout === 'home') places = homePlaces(scene, unit, compact);
    const signed = signs ? ['printer', 'tv'].filter((id) => places[id] && scene.chips[id]) : [];
    for (const id of signed) write(id, scene, unit);
    clearOfLogo(places, signed, table, width);
    if (layout === 'both') {
      const size = between(0.28, Math.min(width / 920, room / 262), 1.5);
      places = { printer: [0.27, 0.98 * size], tv: [0.73, 0.9 * size] };
    }
    if (layout === 'side') places = { [how.show]: [how.side / 2 / width, BESIDE[how.show] * between(0.4, Math.min(how.side / 336, room / 330), 1.4)] };

    for (const [id, { thing, paint }] of Object.entries(parts)) {
      const place = places[id];
      const on = Boolean(place) && (scene[id] !== null || !['printer', 'tv'].includes(id));
      if (!on) { thing.dataset.on = paint.dataset.on = 'no'; continue; }
      dress(id, scene, how.name.length > 20 ? '' : how.name, how.clock);   // a longer name would be too small to read; it is at the foot
      const [x, scale] = place;
      const [w, h] = SIZES[id];
      const [pw, ph] = PAINT[id];
      paint.dataset.tone = toneOf(id, scene);
      thing.dataset.front = id === scene.front || layout === 'side' ? 'yes' : 'no';
      put(thing, x * width - w / 2, table + 6 - h, ` scale(${scale.toFixed(3)})`);
      // The paint stays under the table's edge and below the buttons at the top.
      const splash = Math.min(scale, (room + 6) / (ph * 0.95), layout === 'side' ? (how.side * 1.06) / pw : Infinity);
      put(paint, x * width - pw / 2, table + 6 - ph * 0.95, ` scale(${splash.toFixed(3)})`);
    }
    for (const [id, node] of Object.entries(chips)) {
      if (!signed.includes(id)) { node.dataset.on = 'no'; continue; }
      put(node, between(8, places[id][0] * width - node.offsetWidth / 2, width - node.offsetWidth - 8), signTop(id, places[id][1], table));
    }
    if (coming.length === 0) return;
    void stage.offsetWidth;                                       // the browser takes the places in, still unseen
    for (const node of coming.splice(0)) node.dataset.on = 'yes';
  }

  return { build, draw, things: parts };
})();
