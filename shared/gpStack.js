// @ts-check
// The Grand Prix copier stack (owner 2026-12-11): after a NEW sign-up, one PDF goes to the
// downstairs Epson, a COVER (full colour, the race sheet's look: the red field, the torn black
// band, the starburst) and then one race sheet per racer (shared/raceSheet.js, the leaders' kind:
// the QR goes to the plain sign-up page, never a family's private link). The cover says where the
// stack goes, when it printed and how many sheets it holds. It NEVER names a child.
//
// ONE drawing for every place that makes a stack: the parent's browser (shared/gpPrintJob.js), a
// leader's browser (the leaders' card, "Print race sheets downstairs") and the print job in Node
// (scripts/grandprix/, which adds the sheets of brothers and sisters picked from the family on
// file). Pure, like raceSheet.js: pdf-lib, fontkit and the QR encoder come in as arguments.

import { SHEET_H, SHEET_W, raceSheetsPdf, starburst, tearPath } from './raceSheet.js';
import { GP_PAGE } from './grandPrix.js';

/** The most pages a family's stack may have: the cover and one sheet for each of 40 racers. */
export const GP_STACK_PAGES_MAX = 41;
/** The most pages a leader's stack may have (the cover and 40 sheets). */
export const GP_LEADER_PAGES_MAX = 41;
/** The cover's big words (owner 2026-12-11). */
export const COVER_HEADLINE = 'PLEASE PUT THIS STACK ON THE DESK IN THE CHILDREN’S MINISTRY OFFICE';
export const COVER_THANKS = 'Grand Prix race sheets for the leaders. Thank you!';

const RED = [0xef / 255, 0x49 / 255, 0x4a / 255];
const INK = [0x1e / 255, 0x1e / 255, 0x22 / 255];
const WHITE = [1, 1, 1];

/**
 * "Fri, Dec 11, 2026 at 8:45 PM", Eastern time, the same in every browser and in Node.
 * @param {Date} now
 */
export function printedWords(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
  }).formatToParts(now).map((p) => [p.type, p.value]));
  return `${parts.weekday}, ${parts.month} ${parts.day}, ${parts.year} at ${parts.hour}:${parts.minute} ${String(parts.dayPeriod || '').toUpperCase()}`;
}

/** The cover's words (no names: only where it goes, when, how many). @param {{ now: Date, sheets: number }} o */
export function coverWords({ now, sheets }) {
  return {
    headline: COVER_HEADLINE,
    thanks: COVER_THANKS,
    printed: `Printed ${printedWords(now)}`,
    count: `${sheets} race sheet${sheets === 1 ? '' : 's'} after this cover`,
  };
}

/** Break words into lines no wider than `w`. @param {any} font @param {string} s @param {number} size @param {number} w */
function wrap(font, s, size, w) {
  /** @type {string[]} */
  const lines = [];
  let line = '';
  for (const word of s.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && font.widthOfTextAtSize(next, size) > w) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Draw the cover on a new page of `doc`.
 * @param {any} doc a pdf-lib PDFDocument with fontkit registered
 * @param {{ PDFLib: any, F: { regular: any, bold: any, black: any, brush: any }, now: Date, sheets: number, trace?: any[] | null }} o
 */
export function drawCover(doc, { PDFLib, F, now, sheets, trace = null }) {
  const { rgb, degrees } = PDFLib;
  const c = (/** @type {number[]} */ a) => rgb(a[0], a[1], a[2]);
  const page = doc.addPage([SHEET_W, SHEET_H]);
  const Y = (/** @type {number} */ t) => SHEET_H - t;
  const svg = (/** @type {string} */ d, /** @type {any} */ o) => page.drawSvgPath(d, { x: 0, y: SHEET_H, ...o });
  const text = (/** @type {string} */ s, /** @type {number} */ x, /** @type {number} */ baseline, /** @type {any} */ o) => {
    if (trace) trace.push({ text: s, size: o.size, x, width: o.font.widthOfTextAtSize(s, o.size) });
    page.drawText(s, { x, y: Y(baseline), ...o });
  };
  const words = coverWords({ now, sheets });

  // The red field and the torn black band (the race sheet's own tear, taller).
  page.drawRectangle({ x: 0, y: 0, width: SHEET_W, height: SHEET_H, color: c(RED) });
  const sx = SHEET_W / 400; const sy = 150 / 300;
  svg(tearPath().replace(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g, (_m, a, b) => `${(Number(a) * sx).toFixed(2)},${(Number(b) * sy).toFixed(2)}`), { color: c(INK) });

  // The wordmark in the band.
  const mx = 36;
  let ax = mx;
  for (const ch of 'AWANA') { text(ch, ax, 40, { font: F.black, size: 12, color: c(WHITE), ySkew: degrees(12) }); ax += F.black.widthOfTextAtSize(ch, 12) + 4; }
  text('GRAND PRIX', mx, 78, { font: F.black, size: 34, color: c(WHITE), ySkew: degrees(12) });
  // The brush font is subset to the race sheet's few words (site/grandprix/sheet/README.md): no digits.
  text('Kennebec Valley Baptist Church', mx + 2, 104, { font: F.brush, size: 18, color: c(WHITE) });

  // The starburst: the number of sheets.
  const cx = SHEET_W - 96; const cy = 86; const r = 60;
  const rot = (9 * Math.PI) / 180;
  const pts = starburst(18).split(' ').map((p) => p.split(',').map(Number)).map(([x, y]) => {
    const dx = (x - 100) * (2 * r / 200); const dy = (y - 100) * (2 * r / 200);
    return [cx + dx * Math.cos(rot) - dy * Math.sin(rot), cy + dx * Math.sin(rot) + dy * Math.cos(rot)];
  });
  svg(`M${pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' L')} Z`, { color: c(WHITE), borderColor: c(INK), borderWidth: 2 });
  const burst = [[String(sheets), sheets >= 10 ? 34 : 40, 10], [sheets === 1 ? 'SHEET' : 'SHEETS', 11, 26]];
  burst.forEach(([s, size, down]) => {
    const w = F.black.widthOfTextAtSize(String(s), Number(size));
    const u = -w / 2; const v = -Number(down); const th = -rot;
    page.drawText(String(s), { x: cx + u * Math.cos(th) - v * Math.sin(th), y: Y(cy) + u * Math.sin(th) + v * Math.cos(th), font: F.black, size: Number(size), color: c(INK), rotate: degrees(-9) });
  });

  // The HUGE words: as big as fit between the band and the card.
  const left = 40; const width = SHEET_W - 80;
  const top = 196; const bottom = 560;
  let size = 72;
  let lines = wrap(F.black, words.headline, size, width);
  while (size > 30 && lines.length * size * 1.06 > bottom - top) { size -= 1; lines = wrap(F.black, words.headline, size, width); }
  if (trace) trace.push({ headlineSize: size, lines: lines.length });
  lines.forEach((line, i) => text(line, left, top + size * 0.86 + i * size * 1.06, { font: F.black, size, color: c(WHITE) }));
  const after = top + lines.length * size * 1.06 + 24;
  text(words.thanks, left, after + 20, { font: F.bold, size: 22, color: c(WHITE) });

  // The white card: when it printed and how many sheets.
  const cardY = 640; const cardH = 104;
  page.drawRectangle({ x: 30, y: Y(cardY + cardH), width: SHEET_W - 60, height: cardH, color: c(WHITE), borderColor: c(INK), borderWidth: 2 });
  text(words.printed, 52, cardY + 42, { font: F.black, size: 18, color: c(INK) });
  text(words.count, 52, cardY + 72, { font: F.bold, size: 16, color: c(INK) });
  text('awana.kvbchurch.org/grandprix', 52, cardY + 94, { font: F.regular, size: 10, color: c(INK) });

  // The checkered strip at the foot.
  const sq = 9;
  for (let i = 0; i * sq < SHEET_W; i++) {
    for (let j = 0; j < 2; j++) if ((i + j) % 2 === 0) page.drawRectangle({ x: i * sq, y: 8 + j * sq, width: sq, height: sq, color: c(INK) });
  }
  return page;
}

/** Embed the four fonts in a document. @param {any} doc @param {any} fontkit @param {{ regular: Uint8Array, bold: Uint8Array, black: Uint8Array, brush: Uint8Array }} fonts */
async function embedFonts(doc, fontkit, fonts) {
  doc.registerFontkit(fontkit);
  return {
    regular: await doc.embedFont(fonts.regular, { subset: true }),
    bold: await doc.embedFont(fonts.bold, { subset: true }),
    black: await doc.embedFont(fonts.black, { subset: true }),
    brush: await doc.embedFont(fonts.brush, { subset: true }),
  };
}

/**
 * The stack: the cover, then a leaders' race sheet per racer. `sheets` is the count the cover
 * gives (the racers here plus any the print job adds from the family on file).
 * @param {{ PDFLib: any, fontkit: any, qrcode: any, fonts: { regular: Uint8Array, bold: Uint8Array, black: Uint8Array, brush: Uint8Array },
 *   season: any, racers: { first: string, last: string, league: string, pays: boolean, car: number | null }[], sheets?: number, now: Date, trace?: any[] }} o
 * @returns {Promise<Uint8Array>}
 */
export async function stackPdf({ PDFLib, fontkit, qrcode, fonts, season, racers, sheets, now, trace }) {
  const doc = await PDFLib.PDFDocument.create();
  doc.setTitle(`Awana Grand Prix ${season.season} race sheets for the leaders`);
  doc.setAuthor('Kennebec Valley Baptist Church Awana');
  doc.setCreator('awana.kvbchurch.org/grandprix');
  doc.setProducer('awana.kvbchurch.org');
  doc.setCreationDate(now); doc.setModificationDate(now);
  const F = await embedFonts(doc, fontkit, fonts);
  drawCover(doc, { PDFLib, F, now, sheets: Math.max(sheets ?? racers.length, racers.length), trace: trace || null });
  if (racers.length) await appendPages(PDFLib, doc, await leaderSheets({ PDFLib, fontkit, qrcode, fonts, season, racers, now }));
  return doc.save({ useObjectStreams: false });
}

/** Leaders' race sheets (QR to the sign-up page), one page each. @param {any} o @returns {Promise<Uint8Array>} */
export function leaderSheets({ PDFLib, fontkit, qrcode, fonts, season, racers, now }) {
  return raceSheetsPdf({ PDFLib, fontkit, qrcode, fonts, season, racers, link: GP_PAGE, leader: true, now });
}

/** Copy every page of `bytes` onto the end of `doc`. @param {any} PDFLib @param {any} doc @param {Uint8Array} bytes */
export async function appendPages(PDFLib, doc, bytes) {
  const src = await PDFLib.PDFDocument.load(bytes);
  for (const p of await doc.copyPages(src, src.getPageIndices())) doc.addPage(p);
  return doc;
}

// ── the CANCEL CAR sheet ────────────────────────────────────────────────────
// "This wasn't me" (owner 2026-12-12; worker/src/gpnotme.js): ONE page printed downstairs when a
// family says they did not make a sign-up, so the race sheets come out of the stack. Car numbers
// and leagues only, NEVER a name ("Car numbers + league only", the owner's pick).

/** The cancel sheet's words. @param {{ cars: { n: number|null, league: string }[], season: any, now: Date }} o */
export function cancelWords({ cars, season, now }) {
  const league = (/** @type {string} */ id) => String(season?.leagues?.find((/** @type {any} */ l) => l.id === id)?.name || id);
  return {
    kicker: 'PLEASE PULL FROM THE STACK',
    cars: cars.map((c) => ({ big: typeof c.n === 'number' ? `CANCEL CAR #${c.n}` : 'CANCEL A CAR', small: `${league(c.league)} league${typeof c.n === 'number' ? '' : ', number not given yet'}` })),
    why: 'The family says they did not make this sign-up, so it was cancelled. Take these race sheets out of the stack and shred them.',
    printed: `Printed ${printedWords(now)}`,
    count: `${cars.length} car${cars.length === 1 ? '' : 's'} cancelled`,
  };
}

/**
 * Draw the cancel sheet on a new page of `doc`: a white page with a thick red frame, the torn
 * black band, then the car lines as big as fit.
 * @param {any} doc @param {{ PDFLib: any, F: { regular: any, bold: any, black: any, brush: any }, cars: { n: number|null, league: string }[], season: any, now: Date, trace?: any[] | null }} o
 */
export function drawCancelSheet(doc, { PDFLib, F, cars, season, now, trace = null }) {
  const { rgb, degrees } = PDFLib;
  const c = (/** @type {number[]} */ a) => rgb(a[0], a[1], a[2]);
  const page = doc.addPage([SHEET_W, SHEET_H]);
  const Y = (/** @type {number} */ t) => SHEET_H - t;
  const text = (/** @type {string} */ s, /** @type {number} */ x, /** @type {number} */ baseline, /** @type {any} */ o) => {
    if (trace) trace.push({ text: s, size: o.size, x, width: o.font.widthOfTextAtSize(s, o.size) });
    page.drawText(s, { x, y: Y(baseline), ...o });
  };
  const words = cancelWords({ cars, season, now });

  // White page, a thick red frame, the torn black band (the cover's, shorter).
  page.drawRectangle({ x: 0, y: 0, width: SHEET_W, height: SHEET_H, color: c(WHITE) });
  page.drawRectangle({ x: 10, y: 10, width: SHEET_W - 20, height: SHEET_H - 20, borderColor: c(RED), borderWidth: 14 });
  const sx = SHEET_W / 400; const sy = 120 / 300;
  page.drawSvgPath(tearPath().replace(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g, (_m, a, b) => `${(Number(a) * sx).toFixed(2)},${(Number(b) * sy).toFixed(2)}`), { x: 0, y: SHEET_H, color: c(INK) });
  const mx = 36;
  text('GRAND PRIX', mx, 58, { font: F.black, size: 30, color: c(WHITE), ySkew: degrees(12) });
  const kw = F.black.widthOfTextAtSize(words.kicker, 14);
  page.drawRectangle({ x: SHEET_W - mx - kw - 24, y: Y(66), width: kw + 24, height: 30, color: c(RED) });
  text(words.kicker, SHEET_W - mx - kw - 12, 56, { font: F.black, size: 14, color: c(WHITE) });

  // The car lines: as big as fit (one car = huge; forty still readable, in two columns).
  const top = 150; const bottom = 610; const left = 44; const width = SHEET_W - 88;
  const cols = cars.length > 8 ? 2 : 1;
  const colW = (width - (cols - 1) * 20) / cols;
  const rows = Math.ceil(cars.length / cols) || 1;
  const widest = words.cars.reduce((m, x) => Math.max(m, F.black.widthOfTextAtSize(x.big, 10) / 10), 0) || 1;
  const size = Math.max(9, Math.min(84, colW / widest, (bottom - top) / rows / 1.75));
  // Each car's block (the big line, the league under it) and the gap between blocks; the whole
  // run centred in the room, so one car does not leave the middle of the page empty.
  const block = size * 1.42; const gap = size * 0.33;
  const run = rows * block + (rows - 1) * gap;
  const start = top + Math.max(0, (bottom - top - run) / 2);
  if (trace) trace.push({ carSize: size, cols });
  words.cars.forEach((line, i) => {
    const x = left + Math.floor(i / rows) * (colW + 20);
    const y = start + (i % rows) * (block + gap);
    text(line.big, x, y + size * 0.9, { font: F.black, size, color: c(RED) });
    text(line.small, x + 2, y + size * 1.36, { font: F.bold, size: Math.max(7, size * 0.3), color: c(INK) });
  });

  // Why, and the card: when it printed and how many.
  let y = 632;
  for (const line of wrap(F.bold, words.why, 15, width)) { text(line, left, y, { font: F.bold, size: 15, color: c(INK) }); y += 20; }
  const cardY = Math.max(y + 6, 690); const cardH = 64;
  page.drawRectangle({ x: 30, y: Y(cardY + cardH), width: SHEET_W - 60, height: cardH, color: c(WHITE), borderColor: c(INK), borderWidth: 2 });
  text(words.printed, 48, cardY + 26, { font: F.black, size: 15, color: c(INK) });
  text(words.count, 48, cardY + 48, { font: F.bold, size: 13, color: c(INK) });
  return page;
}

/**
 * The cancel sheet as a one-page PDF (the print job, scripts/grandprix/gp-jobs.mjs).
 * @param {{ PDFLib: any, fontkit: any, fonts: { regular: Uint8Array, bold: Uint8Array, black: Uint8Array, brush: Uint8Array },
 *   season: any, cars: { n: number|null, league: string }[], now: Date, trace?: any[] }} o
 * @returns {Promise<Uint8Array>}
 */
export async function cancelSheetPdf({ PDFLib, fontkit, fonts, season, cars, now, trace }) {
  const doc = await PDFLib.PDFDocument.create();
  doc.setTitle(`Awana Grand Prix ${season?.season || ''}: cancel car${cars.length === 1 ? '' : 's'}`);
  doc.setAuthor('Kennebec Valley Baptist Church Awana');
  doc.setCreator('awana.kvbchurch.org/grandprix');
  doc.setProducer('awana.kvbchurch.org');
  doc.setCreationDate(now); doc.setModificationDate(now);
  const F = await embedFonts(doc, fontkit, fonts);
  drawCancelSheet(doc, { PDFLib, F, cars, season, now, trace: trace || null });
  return doc.save({ useObjectStreams: false });
}
