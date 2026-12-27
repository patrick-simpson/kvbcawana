// The real things, drawn: the label printer, the TV, the paper sheet, the padlock, this computer, a clock, a
// new version. Flat paper shapes with a hard shadow. Each function takes what src/window-scene.js said about
// the thing and gives an SVG string; stage.js stands them on the table.
//
// Two rules (WINDOW.md 3 and 10):
//   - A printer or a TV has its own colors only while it is KNOWN to be well (tone 'good'). In every other
//     tone it is the same thing in plain grey-blue: no lamp, no cord, nothing that says it is on or off.
//   - A label printer that is not the D450 is a plain label printer, with no name on it.
'use strict';

const svg = (w, h, inside) => `<svg class="art" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" overflow="visible">${inside}</svg>`;
const words = (x, y, size, text, fill, voice = 'shout', more = '') => `<text x="${x}" y="${y}" text-anchor="middle" class="svg-${voice}" font-size="${size}" fill="${fill}" ${more}>${text}</text>`;

/** The size each thing is drawn at. Its feet are at the bottom. */
const SIZES = Object.freeze({ printer: [320, 250], tv: [400, 280], sheet: [240, 290], star: [220, 220], lock: [160, 200], laptop: [360, 250], clock: [230, 250] });

// ── the label printer ──
const IN_COLOR = { lid: '#FFFFFF', lidShade: '#D3E1EF', body: '#E6EFF7', low: '#BFD2E5', rim: '#A9C0D9', slot: PAINTS.ink, knob: '#FFFFFF', knobInk: PAINTS.deep, feet: PAINTS.ink, word: '#2F4F8A', dots: [PAINTS.cyan, PAINTS.blue, PAINTS.red, PAINTS.green, '#047E71', '#8A649D'] };
const IN_PLAIN = { lid: '#C3D1E6', lidShade: '#ABBDD9', body: '#B4C4DE', low: '#9AAFD0', rim: '#8BA1C8', slot: '#566C98', knob: '#C3D1E6', knobInk: '#8BA1C8', feet: '#566C98', word: '#4E6591', dots: Array(6).fill('#9AAFD0') };
const D450_SHADOW = 'M52,90 L63,34 Q67,12 90,12 L230,12 Q253,12 257,34 L268,90 L282,90 Q310,90 310,118 L310,212 Q310,240 282,240 L282,250 L236,250 L236,240 L84,240 L84,250 L38,250 L38,240 Q10,240 10,212 L10,118 Q10,90 38,90 Z';
const OTHER_SHADOW = 'M36,96 Q36,30 102,30 L218,30 Q284,30 284,96 L294,96 Q310,96 310,112 L310,216 Q310,240 286,240 L286,250 L232,250 L232,240 L88,240 L88,250 L34,250 L34,240 Q10,240 10,216 L10,112 Q10,96 26,96 Z';
const base = (c) => `<rect x="38" y="236" width="46" height="14" rx="5" fill="${c.feet}"/><rect x="236" y="236" width="46" height="14" rx="5" fill="${c.feet}"/>
  <rect x="10" y="86" width="300" height="154" rx="28" fill="${c.body}"/><path d="M10,196 H310 V212 Q310,240 282,240 H38 Q10,240 10,212 Z" fill="${c.low}"/>`;
const slot = (c) => `<rect x="30" y="104" width="216" height="32" rx="16" fill="${c.rim}"/><rect x="38" y="112" width="200" height="16" rx="8" fill="${c.slot}"/>`;
const d450 = (c) => `<path d="M50,100 L63,34 Q67,12 90,12 L230,12 Q253,12 257,34 L270,100 Z" fill="${c.lid}"/><path d="M230,12 Q253,12 257,34 L270,100 L240,100 L229,30 Q227,17 218,12 Z" fill="${c.lidShade}"/>
  <rect x="112" y="24" width="84" height="11" rx="5.5" fill="${c.lidShade}"/>${c.dots.map((dot, i) => `<circle cx="${99 + i * 22}" cy="62" r="6.4" fill="${dot}"/>`).join('')}
  ${base(c)}${words(280, 225, 17, 'D450', c.word, 'label')}${slot(c)}
  <circle cx="280" cy="164" r="17" fill="${c.knob}"/><path d="M280,155 v9 M273.6,158.6 a9,9 0 1 0 12.8,0" fill="none" stroke="${c.knobInk}" stroke-width="3.2" stroke-linecap="round"/>`;
const otherPrinter = (c) => `<path d="M36,110 V96 Q36,30 102,30 H218 Q284,30 284,96 V110 Z" fill="${c.lid}"/><path d="M218,30 Q284,30 284,96 V110 H256 V96 Q256,40 206,30 Z" fill="${c.lidShade}"/>
  <rect x="96" y="52" width="104" height="30" rx="15" fill="${c.lidShade}"/>${base(c)}${slot(c)}<rect x="262" y="112" width="26" height="16" rx="8" fill="${c.low}"/>`;

/** A tag still in the slot: it is being sent. Its bottom half is not out yet. */
const TAG_PRINTING = `<g transform="translate(52,122)"><rect x="5" y="4" width="172" height="46" fill="${PAINTS.navy}" opacity=".34"/><path d="M0,0 H172 V37 Q172,46 163,46 H9 Q0,46 0,37 Z" fill="#fff"/>
  <path d="M0,24 C16,18 30,28 48,24 C66,20 74,30 92,26 C104,23 108,14 122,12 C136,10 150,15 172,10 V37 Q172,46 163,46 H9 Q0,46 0,37 Z" fill="${PAINTS.ink}"/></g>`;
/** A tag nobody is sure about: only its outline, and a question mark. */
const TAG_ASKED = `<g transform="translate(66,126) rotate(-2)"><rect width="144" height="78" rx="9" fill="${PAINTS.cream}" stroke="${PAINTS.hotDeep}" stroke-width="4" stroke-dasharray="10 7"/>${words(72, 60, 56, '?', PAINTS.hotDeep)}</g>`;
const STOPPED_SIGN = `<path d="M92,120 L138,150 L184,120" fill="none" stroke="${PAINTS.ink}" stroke-width="4" stroke-linejoin="round"/><g transform="translate(46,148) rotate(-3 92 26)"><rect x="6" y="6" width="184" height="58" rx="10" fill="${PAINTS.navy}" opacity=".5"/><rect width="184" height="58" rx="10" fill="${PAINTS.redDeep}"/><rect x="5" y="5" width="174" height="48" rx="6" fill="none" stroke="#fff" stroke-width="2"/>${words(92, 41, 34, 'STOPPED', '#fff', 'label', 'letter-spacing="2"')}</g>`;

/** @param {{ tone: string, kind: string, tag: string }} printer   @param {boolean} stopped   hang the sign on it */
function printerArt({ tone, kind, tag }, stopped) {
  const c = tone === 'good' ? IN_COLOR : IN_PLAIN;
  return svg(320, 250, `<path d="${kind === 'd450' ? D450_SHADOW : OTHER_SHADOW}" transform="translate(9,7)" fill="${PAINTS.navy}"/>${kind === 'd450' ? d450(c) : otherPrinter(c)}
    ${tag === 'printing' ? TAG_PRINTING : ''}${tag === 'asked' ? TAG_ASKED : ''}${stopped ? STOPPED_SIGN : ''}`);
}

// ── the TV ──
const TV_SHADOW = 'M22,0 H378 Q396,0 396,18 V218 Q396,236 378,236 H224 V256 H270 Q282,256 282,268 V280 H118 V268 Q118,256 130,256 H176 V236 H22 Q4,236 4,218 V18 Q4,0 22,0 Z';

/** @param {{ tone: string, shows: string }} tv   what is on it comes from screens.js, and only while it is known */
function tvArt({ shows }) {
  const known = shows !== 'unknown';
  // Plain, it stands on plain paint: its frame and its foot are darker than that, or it hangs in the air.
  const [frame, neck, foot] = known ? [PAINTS.ink, '#3B3F52', PAINTS.ink] : ['#6E85B1', '#5F76A3', IN_PLAIN.feet];
  return svg(400, 280, `<path d="${TV_SHADOW}" transform="translate(9,7)" fill="${PAINTS.navy}"/>
    <rect x="174" y="226" width="52" height="40" fill="${neck}"/><path d="M130,254 H270 Q284,254 284,268 V280 H116 V268 Q116,254 130,254 Z" fill="${foot}"/><rect x="4" y="0" width="392" height="236" rx="18" fill="${frame}"/>
    <svg x="15" y="11" width="370" height="208" viewBox="0 0 370 208">${screenArt(shows)}</svg><rect x="12" y="8" width="376" height="214" rx="13" fill="none" stroke="${frame}" stroke-width="6"/>`);
}

// ── what else can be wrong ──
/** The paper sign-in sheet on its clipboard. */
function sheetArt() {
  const line = (y, checked, w) => `<rect x="42" y="${y}" width="20" height="20" rx="4" fill="none" stroke="${PAINTS.plain}" stroke-width="3"/>${checked ? `<path d="M46,${y + 10} l5,6 l12,-16" fill="none" stroke="${PAINTS.deep}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>` : ''}<rect x="74" y="${y + 6}" width="${w}" height="8" rx="4" fill="#BFD2E5"/>`;
  return svg(240, 290, `<rect x="19" y="29" width="210" height="268" rx="18" fill="${PAINTS.navy}"/><rect x="10" y="22" width="210" height="268" rx="18" fill="${PAINTS.orangeDeep}"/>
    <rect x="30" y="48" width="176" height="226" rx="6" fill="#A86406"/><rect x="26" y="44" width="176" height="226" rx="6" fill="#fff"/>${words(114, 88, 22, 'Sign-in sheet', PAINTS.ink)}
    ${line(104, true, 100)}${line(136, true, 78)}${line(168, true, 108)}${line(200, false, 88)}${line(232, false, 70)}
    <path d="M78,40 V26 Q78,14 92,14 H98 Q100,0 115,0 Q130,0 132,14 H138 Q152,14 152,26 V40 Z" fill="${PAINTS.ink}"/><circle cx="115" cy="15" r="6" fill="${PAINTS.orangeDeep}"/>
    <g transform="translate(196,176) rotate(28)"><rect x="6" y="5" width="22" height="104" fill="${PAINTS.navy}" opacity=".45"/><rect width="22" height="96" fill="${PAINTS.hot}"/><rect width="8" height="96" fill="#F78358"/><rect y="-16" width="22" height="16" rx="4" fill="${PAINTS.sky}"/><path d="M0,96 L11,122 L22,96 Z" fill="${PAINTS.cream}"/><path d="M7.2,113 L11,122 L14.8,113 Z" fill="${PAINTS.ink}"/></g>`);
}

/** A new version is going in. No number: the app does not always know it. */
const starArt = () => svg(220, 220, `<g transform="scale(1.432,1.447)"><path d="${SHAPES.star}" transform="translate(5,4)" fill="${PAINTS.navy}"/><path d="${SHAPES.star}" fill="${PAINTS.sun}"/></g><g transform="rotate(-6 110 110)">${words(110, 104, 46, 'NEW', PAINTS.ink)}${words(110, 140, 33, 'VERSION', PAINTS.ink, 'label', 'letter-spacing="2"')}</g>`);

const lockArt = () => svg(160, 200, `<path d="M42,104 V62 a38,38 0 0 1 76,0 V104" transform="translate(7,6)" fill="none" stroke="${PAINTS.navy}" stroke-width="22"/><path d="M42,104 V62 a38,38 0 0 1 76,0 V104" fill="none" stroke="#E6EFF7" stroke-width="22"/><path d="M42,104 V62 a38,38 0 0 1 38,-38" fill="none" stroke="#fff" stroke-width="8"/>
  <rect x="17" y="95" width="144" height="112" rx="24" fill="${PAINTS.navy}"/><rect x="8" y="88" width="144" height="112" rx="24" fill="${PAINTS.sun}"/><path d="M8,164 H152 V176 Q152,200 128,200 H32 Q8,200 8,176 Z" fill="${PAINTS.orange}"/>
  <circle cx="80" cy="132" r="15" fill="${PAINTS.ink}"/><path d="M73,136 h14 l5,34 h-24 z" fill="${PAINTS.ink}"/>`);

/** This computer. Its name goes on the paper label (stage.js sets it as text), when it has one. */
const nameSize = (name) => Math.min(30, 290 / Math.max(1, name.length)).toFixed(1);
function laptopArt(name) {
  const label = `<g transform="translate(74,48) rotate(-3 106 42)"><rect x="6" y="6" width="212" height="84" rx="10" fill="${PAINTS.navy}" opacity=".35"/><rect width="212" height="84" rx="10" fill="#fff"/><path d="M0,10 Q0,0 10,0 H202 Q212,0 212,10 V26 H0 Z" fill="${PAINTS.deep}"/>${words(106, 20, 17, 'THIS COMPUTER', '#fff', 'label', 'letter-spacing="1.6"')}${words(106, 64, nameSize(name), '', PAINTS.ink, 'shout', 'data-name=""')}</g>`;
  return svg(360, 250, `<path d="M60,0 H300 Q318,0 318,18 V206 H344 Q356,206 356,218 V232 Q356,250 338,250 H22 Q4,250 4,232 V218 Q4,206 16,206 H42 V18 Q42,0 60,0 Z" transform="translate(9,7)" fill="${PAINTS.navy}"/>
    <rect x="42" y="0" width="276" height="212" rx="18" fill="${PAINTS.ink}"/><rect x="54" y="12" width="252" height="188" rx="8" fill="${PAINTS.sky}"/>
    <svg x="54" y="12" width="252" height="188" viewBox="0 0 252 188"><g transform="translate(-20,-18) scale(1.8,1.5)" fill="#C9DFEF"><path d="${SHAPES.blob}"/></g><path d="M0,158 C60,148 110,168 160,156 C200,146 230,150 252,142 V188 H0 Z" fill="${PAINTS.sun}"/><path d="M0,168 C60,158 110,178 160,166 C200,156 230,160 252,152 V188 H0 Z" fill="${PAINTS.orange}"/></svg>
    <path d="M4,206 H356 V232 Q356,250 338,250 H22 Q4,250 4,232 Z" fill="#E6EFF7"/><path d="M4,226 H356 V232 Q356,250 338,250 H22 Q4,250 4,232 Z" fill="#BFD2E5"/><path d="M140,206 H220 V210 Q220,218 212,218 H148 Q140,218 140,210 Z" fill="#96ABCF"/>${name ? label : ''}`);
}

/** The splat of paint behind a thing. Its color is the tone (window.css). */
const splatArt = () => `<svg viewBox="0 0 76.41 62.36" preserveAspectRatio="none"><g fill="currentColor"><path d="${SHAPES.blob}"/><circle cx="6.5" cy="8.5" r="2.5"/><circle cx="71.4" cy="55" r="1.9"/><circle cx="73.6" cy="9.6" r="1.2"/></g></svg>`;

/** The hours a person picks, `from` and `to` in minutes of the day: two hour hands, and the time between them. */
function clockArt({ from, to }) {
  const angle = (min) => ((min / 60) % 12) * 30;
  const at = (deg, r) => `${(115 + r * Math.sin((deg * Math.PI) / 180)).toFixed(1)},${(116 - r * Math.cos((deg * Math.PI) / 180)).toFixed(1)}`;
  const [a, b] = [angle(from), angle(to)];
  const long = to - from >= 12 * 60;
  const between = long ? `<circle cx="115" cy="116" r="78" fill="${PAINTS.sun}"/>` : to > from ? `<path d="M115,116 L${at(a, 78)} A78,78 0 ${to - from > 6 * 60 ? 1 : 0} 1 ${at(b, 78)} Z" fill="${PAINTS.sun}"/>` : '';
  const hand = (deg, fill) => `<rect x="110" y="62" width="10" height="60" rx="5" fill="${fill}" transform="rotate(${deg} 115 116)"/>`;
  return svg(230, 250, `<rect x="46" y="212" width="30" height="38" rx="9" transform="rotate(24 61 231)" fill="${PAINTS.ink}"/><rect x="154" y="212" width="30" height="38" rx="9" transform="rotate(-24 169 231)" fill="${PAINTS.ink}"/>
    <circle cx="124" cy="123" r="110" fill="${PAINTS.navy}"/><circle cx="115" cy="116" r="110" fill="${PAINTS.hot}"/><circle cx="115" cy="116" r="90" fill="#fff"/>${between}
    ${Array.from({ length: 12 }, (_, i) => `<rect x="112" y="33" width="6" height="${i % 3 ? 10 : 18}" rx="3" fill="${PAINTS.ink}" transform="rotate(${i * 30} 115 116)"/>`).join('')}
    ${hand(a, PAINTS.ink)}${hand(b, PAINTS.deep)}<circle cx="115" cy="116" r="10" fill="${PAINTS.ink}"/>`);
}

/** A little TV with its number on it, for "Which TV?": the numbers that stand on the real ones for a moment. */
const numberedTv = (n) => `<svg viewBox="0 0 62 46"><path d="M25,34 h12 v8 h9 v4 H16 v-4 h9 z" fill="${PAINTS.ink}"/><rect width="62" height="37" rx="5" fill="${PAINTS.ink}"/><rect x="3" y="3" width="56" height="31" rx="2.5" fill="${PAINTS.sun}"/>${words(31, 28, 26, n, PAINTS.ink)}</svg>`;
