'use strict';
// Which look a name tag gets, and what chooses its picture. The renderer
// (label-render.js) reads neither the settings nor the clock, so every caller that
// prints a person's tag asks here and spreads the answer into generateLabel().
const lazy = require('./lazy');
const $config = lazy('./config');
const $eventBuffer = lazy('./event-buffer');

/**
 * `labelLook` 'classic' is the church's choice of the old name tag (Settings, Name tags).
 * The picture is chosen by the child and the club week (label-art/index.js). The words it is
 * chosen by are the name as it is on the roster, so a Backwards Night does not change it; they
 * are used for the one drawing and never stored or logged.
 *
 * @param {string} firstName
 * @param {string} lastName
 * @param {string} clubName
 * @param {string|number|Date} [when] a reprint: when the first tag printed, so it gets the same picture
 */
function lookFor(firstName, lastName, clubName, when) {
  const asked = when == null ? new Date() : new Date(when);
  return {
    look: $config.config.labelLook === 'classic' ? 'classic' : 'storybook',
    pictureKey: [firstName, lastName, clubName].map((s) => String(s || '').trim()).join(' ').toLowerCase(),
    pictureNight: $eventBuffer.localDayISO(Number.isNaN(asked.getTime()) ? new Date() : asked),
  };
}

module.exports = { lookFor };
