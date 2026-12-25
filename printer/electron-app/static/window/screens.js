// What is on the TV, in a few plain shapes: enough to know the lobby screen from Journey across the desk.
// No words, no clock and never a name: this is a small drawing of the screen, not the screen.
// `shows` is one of src/window-scene.js: lobby, projector, journey, classroom, cast, dark, unknown.
'use strict';

const GLASS = '<rect width="370" height="208" rx="9" ';
/** The kit's paint cloud, `w` by `h`, turned `r` degrees. */
const cloud = (x, y, w, h, r, fill) => `<g transform="translate(${x},${y}) rotate(${r} ${w / 2} ${h / 2}) scale(${w / 76.41},${h / 62.36})"><path d="${SHAPES.blob}" fill="${fill}"/></g>`;
const spark = (x, y, size, fill) => `<g transform="translate(${x},${y}) scale(${size})"><path d="${SHAPES.sparkle}" fill="${fill}"/></g>`;
const pill = (x, y, w, h, fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${fill}"/>`;
const waves = (back, front) => `<path d="M0,182 C60,172 110,192 190,180 C260,170 310,176 370,166 V208 H0 Z" fill="${back}"/><path d="M0,191 C60,182 110,200 190,189 C260,179 310,186 370,176 V208 H0 Z" fill="${front}"/>`;
const field = (color, light, inside) => `${GLASS} fill="${color}"/>${cloud(-30, -22, 200, 140, -8, light)}${cloud(230, 60, 180, 130, 14, light)}${inside}`;

const SCREENS = Object.freeze({
  // The church's blue, the orange corner, and a big line or two.
  lobby: () => field(PAINTS.deep, PAINTS.cloud, `<g transform="scale(.42)"><path d="${SHAPES.tab}" fill="${PAINTS.orange}"/></g>
    ${pill(135, 60, 100, 11, PAINTS.sun)}${pill(72, 84, 226, 26, '#fff')}${pill(110, 122, 150, 26, '#fff')}${waves(PAINTS.sun, PAINTS.orange)}`),
  // The gym: black, one big white line of game or countdown.
  projector: () => `${GLASS} fill="#000"/>${spark(92, 18, 1.1, PAINTS.green)}${spark(318, 50, .9, PAINTS.sky)}${spark(28, 124, .9, PAINTS.sun)}${spark(300, 160, .9, PAINTS.cyan)}
    ${pill(110, 46, 150, 13, '#fff')}${pill(68, 74, 234, 56, '#fff')}${pill(130, 148, 110, 12, PAINTS.orange)}`,
  journey: () => field('#56467F', '#665590', `${pill(130, 52, 110, 11, '#DED5EA')}${pill(76, 78, 218, 34, '#fff')}${pill(126, 124, 118, 14, '#DED5EA')}${waves('#8A649D', '#A07BB3')}`),
  classroom: () => field('#1F7391', '#2A83A3', `${pill(130, 52, 110, 11, '#D6EFF8')}${pill(84, 78, 202, 34, '#fff')}${pill(126, 124, 118, 14, '#D6EFF8')}${waves(PAINTS.greenDeep, PAINTS.green)}`),
  // A visitor's slides: some picture of theirs, nobody knows which.
  cast: () => `${GLASS} fill="#E3D6C6"/><circle cx="300" cy="48" r="24" fill="#F6F2EA"/><path d="M0,208 V146 C58,123 120,139 174,135 C250,129 308,142 370,125 V208 Z" fill="#B9A48E"/><path d="M108,208 L216,58 L256,118 L285,81 L370,200 V208 Z" fill="#344F3D"/>
    <path d="M216,58 L243,98 L230,93 L220,107 L208,90 L194,89 Z" fill="#fff"/><path d="M0,208 V170 C50,150 100,156 158,177 C231,202 289,183 370,173 V208 Z" fill="#577761"/>${pill(24, 34, 120, 16, '#3A332A')}${pill(24, 60, 86, 16, '#344F3D')}`,
  dark: () => `${GLASS} fill="#10131C"/><path d="M0,208 L146,0 H200 L54,208 Z M81,208 L227,0 H243 L97,208 Z" fill="#1A1F2C"/>`,
  // Not known, still loading, or not up: a plain thing with nothing on it.
  unknown: () => `${GLASS} fill="#C3D1E6"/>`,
});
const screenArt = (shows) => (SCREENS[shows] || SCREENS.unknown)();
