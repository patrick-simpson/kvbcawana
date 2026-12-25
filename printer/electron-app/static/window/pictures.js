// The small pictures on the Help cards, 200 x 116: the same drawings as the big ones, made small. They are
// pictures of a kind of trouble, not of this computer, so nothing on them is a claim about it.
'use strict';

const PICTURES = (() => {
  const small = (x, y, size, art) => `<g transform="translate(${x},${y}) scale(${size})">${art.replace(/^<svg[^>]*>|<\/svg>$/g, '')}</g>`;
  const paint = (color) => `<g transform="translate(14,2) scale(2.26,1.8)"><path d="${SHAPES.blob}" fill="${color}"/></g>`;
  const printer = (tone, stopped = false) => printerArt({ tone, kind: 'd450', tag: 'none' }, stopped);
  const tag = (x, y, turn) => `<g transform="translate(${x},${y}) rotate(${turn})"><rect x="4" y="4" width="72" height="40" rx="6" fill="${PAINTS.navy}"/><rect width="72" height="40" rx="6" fill="#fff"/><rect x="9" y="10" width="38" height="9" rx="4.5" fill="${PAINTS.ink}"/><path d="M0,28 C14,24 26,30 40,26 C52,23 60,20 72,21 V34 Q72,40 66,40 H6 Q0,40 0,34 Z" fill="${PAINTS.ink}"/></g>`;
  const CREASED = 'M52,120 H224 V150 L206,162 L222,176 L196,190 L206,212 L160,202 L140,216 L112,200 L82,214 L72,190 L50,178 L66,160 L52,148 Z';
  const jam = `<path d="${CREASED}" fill="${PAINTS.navy}" opacity=".35" transform="translate(6,6)"/><path d="${CREASED}" fill="#fff"/><path d="M84,136 L122,160 L104,186 M160,132 L146,166 L184,182 M122,160 L146,166" fill="none" stroke="#96ABCF" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/>`;
  const question = (x, y) => `<circle cx="${x + 3}" cy="${y + 3}" r="19" fill="${PAINTS.navy}"/><circle cx="${x}" cy="${y}" r="19" fill="${PAINTS.hotDeep}"/>${words(x, y + 10, 27, '?', '#fff')}`;

  const draw = {
    paper: () => paint('#BFE3CB') + small(70, 8, 0.34, sheetArt()),
    stopped: () => paint('#F6B9B9') + small(45, 13, 0.38, printer('bad', true)),
    one: () => paint('#FDDF93') + tag(24, 20, -7) + tag(104, 16, 5) + `<g transform="translate(66,64) rotate(-2)"><rect width="72" height="40" rx="6" fill="${PAINTS.cream}" stroke="${PAINTS.hotDeep}" stroke-width="3" stroke-dasharray="7 5"/>${words(36, 30, 26, '?', PAINTS.hotDeep)}</g>`,
    internet: () => paint('#FDDF93') + small(38, 14, 0.36, laptopArt('')) + `<g transform="translate(102,50)"><circle r="21" fill="${PAINTS.redDeep}"/><path d="M-8,-8 L8,8 M8,-8 L-8,8" stroke="#fff" stroke-width="6" stroke-linecap="round"/></g>`,
    check: () => paint('#FDDF93') + small(45, 13, 0.38, printer('good')) + question(148, 26),
    signedout: () => paint('#D8CBEC') + small(64, 9, 0.48, lockArt()),
    closed: () => paint('#CBD8EA') + small(38, 14, 0.36, laptopArt('')) + `<rect x="70" y="32" width="64" height="38" rx="5" fill="none" stroke="${PAINTS.deep}" stroke-width="3" stroke-dasharray="7 5"/>`,
    hardware: () => paint('#FDDF93') + small(45, 13, 0.38, printer('good')) + small(45, 13, 0.38, `<svg>${jam}</svg>`),
    tv: () => paint('#BDE6F1') + small(32, 9, 0.35, tvArt({ tone: 'none', shows: 'dark' })) + question(150, 30),
  };
  return Object.fromEntries(Object.entries(draw).map(([id, make]) => [id, () => `<svg viewBox="0 0 200 116">${make()}</svg>`]));
})();

/** A blank tag, with a line for each thing to write on it. */
const blankTag = () => svg(250, 128, `<rect x="8" y="8" width="240" height="118" rx="12" fill="${PAINTS.navy}" opacity=".55"/><rect width="240" height="118" rx="12" fill="#fff"/>
  ${[['First name', 34, 100], ['Club', 66, 54], ['Allergies', 98, 88]].map(([word, y, x]) => `<text x="16" y="${y}" class="svg-label" font-size="19" fill="${PAINTS.ink}">${word}</text><path d="M${x},${y + 2} H224" stroke="${PAINTS.plain}" stroke-width="2.5" stroke-linecap="round"/>`).join('')}`);
