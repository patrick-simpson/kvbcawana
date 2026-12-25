// The small cards' pictures, drawn as the design's "Real things" draws them (design/things/src/art.js): the
// thing as it is, standing on a paint splat in the color of the trouble, in a round-cornered card. Used by
// card.js and display/shutdown.html. It draws no words and decides nothing.
//
// The printer is always the PLAIN grey-blue one: Windows cannot tell whether a printer is on, so a dark
// "off" printer or a lit one would claim what nobody knows (WINDOW.md, "Draw nothing the app does not
// know"). The trouble is the splat's color plus a sign on the thing (a cross, or a question mark), never color alone.
// While it is being put right (tone 'work') the splat has the window's own calm color, and there is no sign.
(() => {
  'use strict';
  const C = { ink: '#231F20', deep: '#34569A', navy: '#1D3263', orange: '#FAA41D', sun: '#FCB614', red: '#F04A4B', redDeep: '#B82B32', green: '#58BD79', work: '#1DB6D9', sky: '#B3D0E7', none: '#7E97C4' };
  const BLOB = 'M58.86,61.56L57.07,61.56C56.08,61.36 55.06,61.24 54.11,60.94C52.05,60.28 50.02,59.53 47.99,58.79C45.15,57.76 42.22,57.20 39.12,57.28C36.83,57.33 34.61,57.70 32.39,58.15C29.62,58.72 26.88,59.41 24.00,59.49C21.76,59.56 19.58,59.31 17.52,58.55C14.96,57.62 13.18,55.95 11.80,53.94C9.80,51.05 8.79,47.87 8.23,44.58C7.84,42.32 6.96,40.25 5.27,38.46C4.62,37.77 3.97,37.09 3.30,36.42C1.63,34.75 0.80,32.86 1.06,30.64C1.30,28.55 2.17,26.72 4.17,25.44C5.33,24.70 6.64,24.13 7.91,23.52C9.44,22.77 11.08,22.16 12.54,21.32C15.09,19.84 16.35,17.72 16.11,15.06C15.95,13.26 15.63,11.47 15.42,9.68C15.24,8.09 15.28,6.51 16.11,5.04C17.53,2.51 19.85,1.09 23.14,0.94C26.29,0.80 28.97,1.80 31.22,3.65C33.14,5.22 35.25,6.54 37.73,7.40C41.38,8.66 44.88,8.56 48.25,6.63C50.98,5.07 54.02,4.38 57.31,4.64C59.78,4.83 61.90,5.67 63.55,7.29C64.68,8.39 65.21,9.73 65.62,11.11C66.46,13.95 68.27,16.16 71.29,17.62C72.05,17.99 72.81,18.38 73.48,18.86C74.01,19.23 74.50,19.70 74.84,20.21C75.61,21.35 75.55,22.61 75.38,23.85C75.13,25.59 74.17,27.06 72.89,28.37C71.49,29.80 70.01,31.17 68.62,32.60C66.86,34.43 65.80,36.51 65.68,38.90C65.58,40.66 65.83,42.38 66.25,44.09C66.80,46.31 67.43,48.52 67.92,50.76C68.25,52.24 68.25,53.74 67.73,55.21C66.84,57.73 64.77,59.38 62.19,60.64C61.15,61.14 60.01,61.38 58.86,61.56';
  const STAR = 'M152.76,76.02L135.88,84.53L149.70,97.43L131.10,100.82L140.70,117.11L121.90,115.11L126.54,133.44L109.05,126.25L108.35,145.15L93.61,133.31L87.59,151.23L76.78,135.72L65.97,151.23L59.95,133.31L45.20,145.14L44.51,126.25L27.02,133.44L31.66,115.11L12.86,117.10L22.46,100.82L3.86,97.43L17.68,84.53L0.80,76.02L17.68,67.51L3.86,54.61L22.46,51.21L12.86,34.93L31.66,36.92L27.02,18.59L44.51,25.78L45.21,6.89L59.95,18.72L65.97,0.80L76.78,16.32L87.59,0.80L93.61,18.72L108.36,6.89L109.06,25.78L126.54,18.60L121.90,36.93L140.70,34.93L131.10,51.22L149.70,54.61L135.88,67.51L152.76,76.02';
  const P_SIL = 'M52,90 L63,34 Q67,12 90,12 L230,12 Q253,12 257,34 L268,90 L282,90 Q310,90 310,118 L310,212 Q310,240 282,240 L282,250 L236,250 L236,240 L84,240 L84,250 L38,250 L38,240 Q10,240 10,212 L10,118 Q10,90 38,90 Z';
  const PLAIN = { lid: '#B9C9E2', lidShade: '#A5B8D7', body: '#ABBDDB', low: '#96ABCF', slotRim: '#8BA1C8', slot: '#6F88B6', btn: '#B9C9E2', btnInk: '#8BA1C8', feet: '#6F88B6', dot: '#96ABCF', lamp: '#8BA1C8' };
  const at = (x, y, s, inner) => `<g transform="translate(${x},${y}) scale(${s})">${inner}</g>`;
  const splat = (fill) => `<g transform="translate(4,6) scale(2.52,2.22)" fill="${fill}"><path d="${BLOB}"/></g>`;

  function printer() {
    const c = PLAIN;
    const dots = [0, 1, 2, 3, 4, 5].map((i) => `<circle cx="${99 + i * 22}" cy="62" r="6.4" fill="${c.dot}"/>`).join('');
    return `<path d="${P_SIL}" transform="translate(12,10)" fill="${C.navy}"/>
      <path d="M50,100 L63,34 Q67,12 90,12 L230,12 Q253,12 257,34 L270,100 Z" fill="${c.lid}"/>
      <path d="M230,12 Q253,12 257,34 L270,100 L240,100 L229,30 Q227,17 218,12 Z" fill="${c.lidShade}"/>
      <rect x="112" y="24" width="84" height="11" rx="5.5" fill="${c.lidShade}"/>${dots}
      <rect x="38" y="236" width="46" height="14" rx="5" fill="${c.feet}"/><rect x="236" y="236" width="46" height="14" rx="5" fill="${c.feet}"/>
      <rect x="10" y="86" width="300" height="154" rx="28" fill="${c.body}"/>
      <path d="M10,196 H310 V212 Q310,240 282,240 H38 Q10,240 10,212 Z" fill="${c.low}"/>
      <rect x="30" y="104" width="216" height="32" rx="16" fill="${c.slotRim}"/><rect x="38" y="112" width="200" height="16" rx="8" fill="${c.slot}"/>
      <circle cx="280" cy="164" r="17" fill="${c.btn}"/><path d="M280,155 v9 M273.6,158.6 a9,9 0 1 0 12.8,0" fill="none" stroke="${c.btnInk}" stroke-width="3.2" stroke-linecap="round"/>
      <circle cx="280" cy="120" r="8.5" fill="${c.lamp}"/>`;
  }
  // The sign on the picture, so no card is told by color alone: a cross (cannot print), a question mark (look).
  const sign = (mark) => `<g transform="translate(126,14)"><circle cx="22" cy="22" r="20" fill="${C.navy}"/><circle cx="19" cy="19" r="20" fill="${mark === '?' ? C.sun : C.redDeep}"/>`
    + (mark === '?' ? `<text x="19" y="29" text-anchor="middle" font-size="28" font-weight="800" fill="${C.ink}" font-family="'Paytone One','Segoe UI',sans-serif">?</text>`
      : `<path d="M11 11l16 16M27 11L11 27" stroke="#fff" stroke-width="5" stroke-linecap="round"/>`) + '</g>';
  function lock() {
    return `<g class="shackle"><path d="M42,104 V62 a38,38 0 0 1 76,0 V104" transform="translate(7,6)" fill="none" stroke="${C.navy}" stroke-width="22"/><path d="M42,104 V62 a38,38 0 0 1 76,0 V104" fill="none" stroke="#E6EFF7" stroke-width="22"/><path d="M42,104 V62 a38,38 0 0 1 38,-38" fill="none" stroke="#fff" stroke-width="8"/></g>
      <rect x="17" y="95" width="144" height="112" rx="24" fill="${C.navy}"/><rect x="8" y="88" width="144" height="112" rx="24" fill="${C.sun}"/><path d="M8,164 H152 V176 Q152,200 128,200 H32 Q8,200 8,176 Z" fill="${C.orange}"/>
      <circle cx="80" cy="132" r="15" fill="${C.ink}"/><path d="M73,136 h14 l5,34 h-24 z" fill="${C.ink}"/>`;
  }
  function laptop() {
    return `<path d="M60,0 H300 Q318,0 318,18 V206 H344 Q356,206 356,218 V232 Q356,250 338,250 H22 Q4,250 4,232 V218 Q4,206 16,206 H42 V18 Q42,0 60,0 Z" transform="translate(9,7)" fill="${C.navy}"/>
      <rect x="42" y="0" width="276" height="212" rx="18" fill="${C.ink}"/><rect x="54" y="12" width="252" height="188" rx="8" fill="${C.sky}"/>
      <svg x="54" y="12" width="252" height="188" viewBox="0 0 252 188"><g transform="translate(-20,-18) scale(1.8,1.5)" fill="#C9DFEF"><path d="${BLOB}"/></g><path d="M0,158 C60,148 110,168 160,156 C200,146 230,150 252,142 V188 H0 Z" fill="${C.sun}"/><path d="M0,168 C60,158 110,178 160,166 C200,156 230,160 252,152 V188 H0 Z" fill="${C.orange}"/></svg>
      <path d="M4,206 H356 V232 Q356,250 338,250 H22 Q4,250 4,232 Z" fill="#E6EFF7"/><path d="M4,226 H356 V232 Q356,250 338,250 H22 Q4,250 4,232 Z" fill="#BFD2E5"/><path d="M140,206 H220 V210 Q220,218 212,218 H148 Q140,218 140,210 Z" fill="#96ABCF"/>`;
  }
  function star() {
    return `<g transform="scale(1.432,1.447)"><path d="${STAR}" transform="translate(5,4)" fill="${C.navy}"/><path d="${STAR}" fill="${C.deep}"/></g>`;
  }

  // The picture of a card: a 200 x 150 drawing, the splat first. `look` is the tone of the card.
  function picture(name, tone, kind) {
    if (name === 'lock') return splat(C.red) + at(64, 9, 0.48, lock());
    if (name === 'laptop') return splat(C.none) + at(24, 20, 0.45, laptop());
    if (name === 'star') return splat(C.sun) + at(40, 16, 0.5, star());
    const fill = { look: C.sun, work: C.work }[tone] || C.red;
    return splat(fill) + at(38, 26, 0.4, printer()) + (tone === 'work' ? '' : kind === 'check' ? sign('?') : tone === 'bad' ? sign('x') : '');
  }
  const svg = (name, tone, kind) => `<svg viewBox="0 0 200 150" aria-hidden="true">${picture(name, tone, kind)}</svg>`;
  window.cardArt = { svg, picture };
})();
