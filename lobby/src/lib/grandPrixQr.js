// @ts-check
// ─────────────────────────────────────────────────────────────
// The QR code on the Grand Prix promo (owner 2026-12-11: "The promos that we have on the
// slideshow should also have a QR code and below the QR the URL for registration"), drawn
// once and shipped as art, like the snow alerts' (alertsQr.js): no library on the TV.
//
// The module matrix the `qrcode` package makes for GP_SIGNUP_URL (error correction Q, which
// survives glare and a lobby's viewing angle). src/lib/grandPrixQr.test.js regenerates it
// with that package and fails if a single module differs (and decodes a 1080p frame of it),
// so editing the URL means regenerating this file:
//   node scripts/promo/grandprix-qr.mjs
// It is shown only while sign-ups are open: shared/grandPrix.js closesAt, the ONE deadline.
// ─────────────────────────────────────────────────────────────

import { GP_SEASON_DEFAULT, closesAt } from '../../../shared/grandPrix.js';

export const GP_SIGNUP_URL = 'https://awana.kvbchurch.org/grandprix/';

/** What the promo prints under the code, for anyone who would rather type. */
export const GP_SIGNUP_SHORT = 'awana.kvbchurch.org/grandprix';

/** One string per row, '1' for a dark module. */
export const GP_QR_ROWS = Object.freeze([
  '111111100000111011100111101111111',
  '100000101010100101000000101000001',
  '101110100101010100011100101011101',
  '101110100111011101100011101011101',
  '101110100111000110011001001011101',
  '100000100001111001001101101000001',
  '111111101010101010101010101111111',
  '000000001101111001001001100000000',
  '110000101100010010011111111000010',
  '011111011010100111010101010101010',
  '110001111101010111101100101101100',
  '001100011100011001110111011011010',
  '001010110001110111001111000111110',
  '001010010110010101100111000101101',
  '011101100110101010110100001010101',
  '111010010101100101010100111010110',
  '011001110011001100101010011110100',
  '011001001000100111110110110101000',
  '101011100110100001001101101011110',
  '001000000100101111101000110100011',
  '000001101011110011101110111101110',
  '001101000100110001011000001010000',
  '100101101111100011001110000001101',
  '000010001101010101100100101101011',
  '101000111010101110010011111110101',
  '000000001001001110001001100011010',
  '111111100000111001010000101010000',
  '100000100001111010100101100011111',
  '101110100111001110011110111111110',
  '101110100101000101111110100111010',
  '101110100111010101110101011100010',
  '100000101111011000001010000000101',
  '111111101001010111111001110111100',
]);

/**
 * The dark modules as one SVG path in a size x size box (one unit per module), merged
 * into horizontal runs so the path stays short.
 * @returns {{ size: number, d: string }}
 */
export function grandPrixQrPath() {
  const size = GP_QR_ROWS.length;
  let d = '';
  GP_QR_ROWS.forEach((row, y) => {
    for (let x = 0; x < row.length; x += 1) {
      if (row[x] !== '1') continue;
      let run = 1;
      while (row[x + run] === '1') run += 1;
      d += `M${x} ${y}h${run}v1h-${run}z`;
      x += run - 1;
    }
  });
  return { size, d };
}

/**
 * Is the sign-up open at this instant (before the deadline, shared/grandPrix.js)? The QR shows
 * only then; after it the promo plays as before.
 * @param {number} now
 */
export function grandPrixSignupOpen(now) {
  return now < closesAt(GP_SEASON_DEFAULT);
}
