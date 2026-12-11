// Regenerates the module matrix in src/lib/grandPrixQr.js from its GP_SIGNUP_URL.
// Run after changing the URL:  node scripts/promo/grandprix-qr.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import QRCode from 'qrcode';

const FILE = new URL('../../src/lib/grandPrixQr.js', import.meta.url);
const src = readFileSync(FILE, 'utf8');
const url = /export const GP_SIGNUP_URL = '([^']+)'/.exec(src)?.[1];
if (!url) throw new Error('grandprix-qr: no GP_SIGNUP_URL in src/lib/grandPrixQr.js');

const { modules, version } = QRCode.create(url, { errorCorrectionLevel: 'Q' });
const rows = [];
for (let y = 0; y < modules.size; y += 1) {
  let row = '';
  for (let x = 0; x < modules.size; x += 1) row += modules.get(x, y) ? '1' : '0';
  rows.push(`  '${row}',`);
}
const next = src.replace(/export const GP_QR_ROWS = Object\.freeze\(\[[\s\S]*?\]\);/, `export const GP_QR_ROWS = Object.freeze([\n${rows.join('\n')}\n]);`);
writeFileSync(FILE, next);
console.log(`grandprix-qr: ${url} -> version ${version}, ${modules.size}x${modules.size}`);
