import { describe, expect, it } from 'vitest';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { GP_QR_ROWS, GP_SIGNUP_SHORT, GP_SIGNUP_URL, grandPrixQrPath, grandPrixSignupOpen } from './grandPrixQr.js';
import { GP_QR_CORNER, GP_QR_PLATE } from '../components/promos/GrandPrixPromo.jsx';

// The Grand Prix promo's QR code (owner 2026-12-11): fixed art for the sign-up page, regenerated
// here and compared module by module, and DECODED from a 1080p frame the size a phone camera
// across the lobby sees it, red all round, as the promo draws it (GP_QR_PLATE).

describe('the Grand Prix QR code', () => {
  it('points at the sign-up page and prints the same address', () => {
    expect(GP_SIGNUP_URL).toBe('https://awana.kvbchurch.org/grandprix/');
    expect(GP_SIGNUP_URL).toContain(GP_SIGNUP_SHORT);
  });

  it('is exactly the code the qrcode package makes for that URL', () => {
    const { modules } = QRCode.create(GP_SIGNUP_URL, { errorCorrectionLevel: 'Q' });
    expect(GP_QR_ROWS).toHaveLength(modules.size);
    for (let y = 0; y < modules.size; y += 1) {
      let row = '';
      for (let x = 0; x < modules.size; x += 1) row += modules.get(x, y) ? '1' : '0';
      expect(GP_QR_ROWS[y], `row ${y}`).toBe(row);
    }
  });

  it('draws every dark module and nothing else', () => {
    const { size, d } = grandPrixQrPath();
    let painted = 0;
    for (const m of d.matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/g)) {
      const [, x, y, w] = m.map(Number);
      expect(GP_QR_ROWS[y].slice(x, x + w)).toBe('1'.repeat(w));
      painted += w;
    }
    expect(size).toBe(GP_QR_ROWS.length);
    expect(painted).toBe(GP_QR_ROWS.join('').split('').filter((c) => c === '1').length);
  });

  it.each([
    ["the end card's plate", GP_QR_PLATE, 7, [0xef, 0x49, 0x4a]],
    ['the corner plate during the film', GP_QR_CORNER, 5, [0x23, 0x23, 0x28]],
  ])('a phone camera reads %s from a 1080p frame, scaled down to what it sees across the room', (_, PLATE, minModule, ground) => {
    const W = 1920;
    const H = 1080;
    const frame = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i += 1) frame.set([...ground, 255], i * 4);   // the red end card, or the film's black
    // The plate as the promo places it: GP_QR_PLATE in percent of the screen; the code fills its
    // width less the plate's padding, with its own two-module quiet zone in white.
    const size = GP_QR_ROWS.length;
    const plateX = Math.round(W * (1 - PLATE.right / 100 - PLATE.width / 100));
    const plateY = Math.round(H * (PLATE.top / 100));
    const plateW = Math.round(W * PLATE.width / 100);
    const pad = Math.round(plateW * PLATE.pad);
    const module = (plateW - 2 * pad) / (size + 4);
    for (let y = plateY; y < plateY + plateW; y += 1) for (let x = plateX; x < plateX + plateW; x += 1) frame.set([255, 255, 255, 255], (y * W + x) * 4);
    for (let my = 0; my < size; my += 1) {
      for (let mx = 0; mx < size; mx += 1) {
        if (GP_QR_ROWS[my][mx] !== '1') continue;
        const x0 = Math.round(plateX + pad + (mx + 2) * module);
        const y0 = Math.round(plateY + pad + (my + 2) * module);
        const x1 = Math.round(plateX + pad + (mx + 3) * module);
        const y1 = Math.round(plateY + pad + (my + 3) * module);
        for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) frame.set([0x1e, 0x1e, 0x22, 255], (y * W + x) * 4);
      }
    }
    expect(module).toBeGreaterThanOrEqual(minModule);   // px a module on a 1080p TV
    expect(jsQR(frame, W, H)?.data).toBe(GP_SIGNUP_URL);
    // Across the lobby a phone sees the TV a quarter as wide: average 4x4 blocks.
    const k = 4;
    const w = W / k;
    const h = H / k;
    const small = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        for (let c = 0; c < 4; c += 1) {
          let sum = 0;
          for (let dy = 0; dy < k; dy += 1) for (let dx = 0; dx < k; dx += 1) sum += frame[((y * k + dy) * W + x * k + dx) * 4 + c];
          small[(y * w + x) * 4 + c] = sum / (k * k);
        }
      }
    }
    expect(jsQR(small, w, h)?.data).toBe(GP_SIGNUP_URL);
  });

  it('shows only before the sign-up deadline (shared/grandPrix.js: the end of build day)', () => {
    expect(grandPrixSignupOpen(Date.parse('2027-01-06T19:00:00-05:00'))).toBe(true);
    expect(grandPrixSignupOpen(Date.parse('2027-03-06T15:59:00-05:00'))).toBe(true);
    expect(grandPrixSignupOpen(Date.parse('2027-03-06T16:00:00-05:00'))).toBe(false);
    expect(grandPrixSignupOpen(Date.parse('2027-03-20T14:00:00-04:00'))).toBe(false);
  });
});
