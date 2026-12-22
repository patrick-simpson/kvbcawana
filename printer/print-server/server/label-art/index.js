'use strict';
// The pictures on the name tags: loading the sets, and choosing tonight's one for a child.
//
// The owner's rule (2026-12-22): "Individual kids shouldn't get repeats each week." So every
// child walks through a whole set in an order of their own, one picture a calendar week, and
// starts again in the SAME order: any two weeks closer together than the size of the set give
// two different pictures. Weeks are counted on the calendar, not by attendance, so a week the
// child or the club missed, New Year and the clocks changing make no difference.
const crypto = require('crypto');

// One file a set. `plain` is for a tag with no club, or a club we have no pictures for.
const SET_NAMES = Object.freeze(['puggles', 'cubbies', 'sparks', 'tnt', 'trek', 'journey', 'christmas', 'birthday', 'plain', 'step-up']);
// The club table's keys (clubTable.js) to the set's file.
const CLUB_SETS = Object.freeze({ puggle: 'puggles', cubbie: 'cubbies', spark: 'sparks', 't&t': 'tnt', trek: 'trek', journey: 'journey' });

// Never on the tag of a child with an allergy: beside a warning sign, a picture of food (or of
// balloons, which are latex) could be read as part of the warning. Such a child walks through the
// rest of the set.
const FOOD = new Set(['apple-tree', 'apple-basket', 'honey-pot', 'pumpkin', 'mushroom-house', 'coffee-mug', 'cake', 'cupcake', 'balloons']);

// A set that is missing or broken is an empty one: the tag prints without a picture, never not at all.
function loadSet(name) {
  try {
    const list = require('./' + name);
    if (!Array.isArray(list)) throw new Error('not a list');
    return list.filter((p) => p && typeof p.id === 'string' && p.w > 0 && p.h > 0 && typeof p.draw === 'function');
  } catch (e) {
    console.warn(`[label] The ${name} pictures did not load (${e && e.code === 'MODULE_NOT_FOUND' ? 'no file' : e && e.message}). Those name tags print without a picture.`);
    return [];
  }
}
const sets = Object.fromEntries(SET_NAMES.map((n) => [n, loadSet(n)]));

// The calendar week a night falls in (Monday first), counted from 1970, or null when `night`
// is not a YYYY-MM-DD date. The civil date only: no clock and no time zone comes into it.
function weekOf(night) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(night || ''));
  if (!m) return null;
  const days = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000;
  return Math.floor((days + 3) / 7);          // 1970-01-01 was a Thursday
}

/**
 * Tonight's picture out of a set, or null when the set is empty.
 * `key` names the child (first, last and club); it is only hashed here, never kept.
 * With no key or no night it is the set's first picture.
 * @param {Array<{ id: string }>} set
 * @param {{ key?: string, night?: string }} [who]
 */
function pickPicture(set, { key, night } = {}) {
  if (!Array.isArray(set) || !set.length) return null;
  const week = weekOf(night);
  if (!key || week === null) return set[0];
  // The child's own order: the pictures sorted by a hash of the child and the picture's name.
  const place = (p) => crypto.createHash('sha256').update(`${key}\n${p.id}`).digest('hex');
  const order = set.map((p) => ({ p, at: place(p) })).sort((a, b) => (a.at < b.at ? -1 : 1));
  return order[week % order.length].p;
}

/** The set a tag draws from: moving up, then a birthday, then Christmas, then the club's own. */
function setFor({ clubKey, stepUp, birthday, christmas, allergy }) {
  const wanted = stepUp ? 'step-up' : birthday && sets.birthday.length ? 'birthday'
    : christmas && sets.christmas.length ? 'christmas' : CLUB_SETS[clubKey] || 'plain';
  return allergy ? sets[wanted].filter((p) => !FOOD.has(p.id)) : sets[wanted];
}

module.exports = { sets, SET_NAMES, CLUB_SETS, FOOD, pickPicture, setFor, weekOf };
