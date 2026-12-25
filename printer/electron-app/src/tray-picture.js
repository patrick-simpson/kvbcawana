// Which tray picture Windows gets (docs/rules/printer-app.md, "the tray's second picture").
//
// Windows asks for a small icon of 16 px at 100 percent scaling, 20 at 125, 24 at 150 and 32 at 200. A
// picture with several sizes added by addRepresentation came out 16 px wide on a computer at 150 percent
// (the 24 px one was never used and Windows stretched the 16), so this picks ONE file for the main
// monitor's scale and loads that file alone. Pick again when the scale changes (screen 'display-metrics-changed').
//
//   const { trayImage } = require('./src/tray-picture');
//   tray.setImage(trayImage(nativeImage, path.join(__dirname, 'build'), screen.getPrimaryDisplay().scaleFactor, trouble));
//   screen.on('display-metrics-changed', () => tray.setImage(trayImage(...)));
//
// Pure apart from the nativeImage it is given: tested with a stand-in (test/trouble-icon.test.cjs).
'use strict';
const path = require('path');

const SIZES = Object.freeze([16, 20, 24, 32]);

/** The picture size for a scale factor: the smallest one that is at least 16 px times the scale (a hair of slack). */
function sizeFor(scaleFactor) {
  const want = 16 * (Number.isFinite(scaleFactor) && scaleFactor > 0 ? scaleFactor : 1);
  return SIZES.find((s) => s >= want - 0.5) || SIZES[SIZES.length - 1];
}

/** The file of the trouble picture for a scale factor. */
const troubleFile = (buildDir, scaleFactor) => path.join(buildDir, `icon-trouble-${sizeFor(scaleFactor)}.png`);

/**
 * The tray's picture as a nativeImage: the trouble picture is its own file of the right size; the good one
 * is the big picture made the right size (it has no files of its own).
 * @param {{ createFromPath: (p: string) => any }} nativeImage
 */
function trayImage(nativeImage, buildDir, scaleFactor, trouble) {
  if (trouble) return nativeImage.createFromPath(troubleFile(buildDir, scaleFactor));
  const size = sizeFor(scaleFactor);
  return nativeImage.createFromPath(path.join(buildDir, 'icon.png')).resize({ width: size, height: size, quality: 'best' });
}

module.exports = { sizeFor, troubleFile, trayImage, SIZES };
