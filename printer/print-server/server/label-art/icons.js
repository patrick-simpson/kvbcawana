'use strict';
// The small pictures that carry a meaning: the safety signs and the marks beside tonight's news.
// Every one is drawn in a box 120 x 120, black on white. The safety signs never print without
// their word beside or under them (label-story.js), so a drawing is never the only warning.
const { fill, line, both, disc, gouge, K, W, Path2D } = require('./kit');

const nutHalf = 'M0 -61C20 -61 31 -46 30 -28C29 -12 22 -8 26 2C36 12 37 24 35 34C32 52 18 62 0 62C-18 62 -32 52 -35 34C-37 24 -36 12 -26 2C-22 -8 -29 -12 -30 -28C-31 -46 -20 -61 0 -61Z';
const eggShell = 'M60 4C88 4 105 48 105 72C105 100 86 116 60 116C34 116 15 100 15 72C15 48 32 4 60 4Z';

function grain(x, cx, cy, turn) {
  x.save(); x.translate(cx, cy); x.rotate(turn);
  fill(x, 'M0 -21C15 -9 15 9 0 21C-15 9 -15 -9 0 -21Z');
  x.restore();
}

const icons = {
  // ── Safety ────────────────────────────────────────────────────────────────
  NUTS(x) {                                   // a peanut in its shell
    x.save(); x.translate(60, 60); x.rotate(0.62);
    fill(x, nutHalf);
    for (const d of ['M-10 -42V-32M10 -40V-30M0 -20V-10M-15 14V24M3 14V24M20 20V30M-8 38V48M12 42V50']) line(x, d, 8, W);
    x.restore();
  },
  DAIRY(x) {                                  // a milk carton, half full
    both(x, 'M28 46L42 18H84L96 46V112H28Z', W, 9);
    both(x, 'M42 6H84V20H42Z', K, 6);
    line(x, 'M28 46H96', 8);
    fill(x, 'M28 78Q45 62 62 78T96 78V112H28Z');
  },
  GLUTEN(x) {                                 // an ear of wheat
    line(x, 'M60 116V30', 8);
    grain(x, 60, 16, 0);
    for (const y of [36, 60, 84]) { grain(x, 36, y, -0.65); grain(x, 84, y, 0.65); }
  },
  EGG(x) {                                    // an egg, cracked round the middle
    x.save(); x.clip(new Path2D(eggShell));
    fill(x, eggShell);
    fill(x, 'M6 56L29 72L44 55L60 73L76 55L92 72L114 55V67L92 84L76 67L60 85L44 67L29 84L6 68Z', W);
    x.restore();
  },
  DYE(x) {                                    // a drop of color
    fill(x, 'M60 2C78 32 100 52 100 78C100 102 82 118 60 118C38 118 20 102 20 78C20 52 42 32 60 2Z');
    gouge(x, [[38, 74], [38, 98], [60, 102]], 11);
  },
  OTHER(x) {                                  // every allergy with no picture of its own: the warning sign
    fill(x, 'M60 6Q67 6 71 13L116 98Q121 112 107 113H13Q-1 112 4 98L49 13Q53 6 60 6Z');
    fill(x, 'M52 40H68L65 78H55Z', W);
    disc(x, 60, 94, 8.5, W);
  },
  PHOTO(x) {                                  // a camera, struck through
    both(x, 'M12 34H36L44 20H76L84 34H108Q114 34 114 40V96Q114 102 108 102H12Q6 102 6 96V40Q6 34 12 34Z', K, 6);
    disc(x, 60, 68, 25, W); disc(x, 60, 68, 14);
    line(x, 'M8 114L112 8', 26, W); line(x, 'M8 114L112 8', 12);
  },

  // ── Tonight's news ────────────────────────────────────────────────────────
  CAKE(x) {
    both(x, 'M12 112V66Q12 56 22 56H98Q108 56 108 66V112Z', W, 9);
    fill(x, 'M12 66Q12 56 22 56H98Q108 56 108 66V74C100 90 88 86 84 74C78 90 66 90 60 74C54 90 42 90 36 74C30 88 18 88 12 74Z');
    fill(x, 'M54 32H66V56H54Z');
    fill(x, 'M60 2C72 16 70 28 60 28C50 28 48 16 60 2Z');
  },
  CUP(x) {
    fill(x, 'M30 10H90V44C90 66 76 78 66 80V94H84V110H36V94H54V80C44 78 30 66 30 44Z');
    line(x, 'M30 22H12C12 44 22 54 34 56M90 22H108C108 44 98 54 86 56', 9);
  },
  FLAME(x) {
    fill(x, 'M62 4C64 30 98 44 98 78C98 102 82 116 60 116C38 116 22 102 22 78C22 60 32 52 36 38C44 44 46 50 48 56C58 44 62 24 62 4Z');
    fill(x, 'M60 66C64 80 78 84 76 98C74 108 66 110 60 110C52 110 44 106 44 96C44 84 56 80 60 66Z', W);
  },
  STAR(x) { fill(x, 'M60 4L77 42L118 46L87 73L96 114L60 93L24 114L33 73L2 46L43 42Z'); },
  ARROW(x) { fill(x, 'M4 48H60V16L116 60L60 104V72H4Z'); },
  REWIND(x) { fill(x, 'M60 24V96L6 60ZM114 24V96L60 60Z'); },   // Backwards Night
};

module.exports = icons;
