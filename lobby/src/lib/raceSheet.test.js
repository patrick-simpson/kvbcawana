// @vitest-environment node
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import jsQR from 'jsqr';
import { GP_SEASON_DEFAULT } from '../../../shared/grandPrix.js';
import { SHEET_QR_PT, SHEET_W, raceSheetsPdf, sheetFileName, sheetLeagueWords, sheetQr } from '../../../shared/raceSheet.js';

// The personal race sheet (owner 2026-12-11; shared/raceSheet.js): drawn with the SAME files the
// page loads (site/grandprix/sheet/), one page per racer, the fields filled in, a long name
// shrunk to fit, "given at check-in" without a number, and a QR that reads back as the link
// at the size it is printed.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SHEET = path.join(ROOT, 'site', 'grandprix', 'sheet');
const require = createRequire(import.meta.url);
const PDFLib = require(path.join(SHEET, 'pdf-lib.min.js'));
const fontkit = require(path.join(SHEET, 'fontkit.umd.min.js'));
const qrcode = require(path.join(SHEET, 'qrcode.js'));
const fonts = Object.fromEntries([['regular', 'Figtree-Regular.ttf'], ['bold', 'Figtree-Bold.ttf'], ['black', 'Figtree-Black.ttf'], ['brush', 'CaveatBrush.ttf']].map(([k, f]) => [k, readFileSync(path.join(SHEET, f))]));
const LINK = `https://awana.kvbchurch.org/grandprix/#edit=${'A'.repeat(22)}.${'b'.repeat(43)}.${'c'.repeat(43)}`;
const S = GP_SEASON_DEFAULT;

describe('the race sheet', () => {
  it('one page per racer, the name, car number and league filled in; a long name shrinks; no number says so', async () => {
    const trace = [];
    const racers = [
      { first: 'Zebulon', last: 'Racewell', league: 'junior', pays: false, car: 12 },
      { first: 'Maximiliana', last: 'Featherstonehaugh-Smythe', league: 'adult', pays: true, car: null },
    ];
    const bytes = await raceSheetsPdf({ PDFLib, fontkit, qrcode, fonts, season: S, racers, link: LINK, trace, now: new Date(0) });
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    const doc = await PDFLib.PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(2);
    const texts = trace.filter((t) => t.text).map((t) => t.text);
    expect(texts).toContain('Zebulon Racewell');
    expect(texts).toContain('#12');
    expect(texts).toContain('Junior league: Puggles, Cubbies, Sparks');
    expect(texts).toContain('You’re signed up for the');
    expect(texts).toContain('2027 Awana Grand Prix');
    expect(texts).toContain('Your sign-up');
    expect(texts).toContain('Keep this sheet. The code opens your sign-up.');
    // "Family race day" (owner 2026-12-27), its longer lines still inside their date boxes.
    expect(texts).toContain('FAMILY RACE DAY');
    expect(texts).toContain('Questions? Ask Brian Swift or Patrick Simpson.');
    const boxRoom = (SHEET_W - 50.4 - 43.2 - 2 * 8.6) / 3 - 16;
    for (const words of ['FAMILY RACE DAY', 'During club, or family race day by 1 PM.']) {
      expect(trace.find((t) => t.text === words).width, words).toBeLessThanOrEqual(boxRoom);
    }
    // The second racer: no number yet, and a long name made to fit its box.
    expect(texts).toContain('Given at');
    const long = trace.find((t) => t.text === 'Maximiliana Featherstonehaugh-Smythe');
    const box = trace.find((t) => t.nameBox);
    expect(long.size).toBeLessThan(21);
    expect(long.width).toBeLessThanOrEqual(box.nameBox);
    expect(trace.filter((t) => t.rules).length).toBe(2);   // the rules fit above the foot on every page
    expect(sheetLeagueWords(S, 'adult', false)).toBe('Adult League: Journey students');
  });

  it('embeds the real Figtree and Caveat Brush (never a fallback font)', async () => {
    const bytes = await raceSheetsPdf({ PDFLib, fontkit, qrcode, fonts, season: S, racers: [{ first: 'A', last: 'B', league: 'junior', pays: false, car: 1 }], link: LINK });
    const doc = await PDFLib.PDFDocument.load(bytes);
    // Each embedded font: its name and the size of its font file. The three Figtree weights were
    // instanced from the kit's variable font and keep its one name, so they differ by file.
    const fontsIn = [];
    for (const [, obj] of doc.context.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFLib.PDFDict) || String(obj.get(PDFLib.PDFName.of('Type'))) !== '/FontDescriptor') continue;
      const file = doc.context.lookup(obj.get(PDFLib.PDFName.of('FontFile2')));
      fontsIn.push({ name: String(obj.get(PDFLib.PDFName.of('FontName'))).replace(/^\/([A-Z]{6}\+)?/, '').replace(/-\d+$/, ''), size: file ? file.getContents().length : 0 });
    }
    expect(fontsIn.map((f) => f.name).sort()).toEqual(['CaveatBrush-Regular', 'Figtree-Light', 'Figtree-Light', 'Figtree-Light']);
    expect(fontsIn.every((f) => f.size > 1000)).toBe(true);   // the font files are really in the PDF
    expect(new Set(fontsIn.map((f) => f.size)).size).toBe(4);   // four different files: Regular, Bold, Black and the brush
    // A missing font file is an error, never a silent fallback.
    await expect(raceSheetsPdf({ PDFLib, fontkit, qrcode, fonts: { ...fonts, black: undefined }, season: S, racers: [], link: LINK })).rejects.toThrow();
  });

  it("a leader's sheet points at the sign-up page, not a family's link", async () => {
    const trace = [];
    await raceSheetsPdf({ PDFLib, fontkit, qrcode, fonts, season: S, racers: [{ first: 'A', last: 'B', league: 'senior', pays: false, car: 50 }], link: 'https://awana.kvbchurch.org/grandprix/', leader: true, trace });
    const texts = trace.filter((t) => t.text).map((t) => t.text);
    expect(texts).toContain('awana.kvbchurch.org/grandprix');
    expect(texts).not.toContain('Keep this sheet. The code opens your sign-up.');
  });

  it('the QR reads back as the private link at its printed size (300 dpi, and a 150 dpi view)', () => {
    const qr = sheetQr(qrcode, LINK);
    const n = qr.getModuleCount();
    for (const dpi of [300, 150]) {
      const px = Math.round((SHEET_QR_PT / 72) * dpi);
      const size = px + 40;
      const img = new Uint8ClampedArray(size * size * 4).fill(255);
      const m = px / (n + 4);
      for (let y = 0; y < px; y++) {
        for (let x = 0; x < px; x++) {
          const r = Math.floor(y / m) - 2; const c = Math.floor(x / m) - 2;
          if (r >= 0 && c >= 0 && r < n && c < n && qr.isDark(r, c)) img.set([0x1e, 0x1e, 0x22, 255], ((y + 20) * size + x + 20) * 4);
        }
      }
      expect(jsQR(img, size, size)?.data, `${dpi} dpi`).toBe(LINK);
    }
    expect(SHEET_QR_PT / 72).toBeGreaterThanOrEqual(1);
  });

  it('names a sheet so the files sort by car number', () => {
    expect(sheetFileName({ first: 'Zebulon', last: 'Racewell', car: 12 })).toBe('012 Racewell, Zebulon.pdf');
    expect(sheetFileName({ first: 'A/b', last: 'C:d', car: null })).toBe('TBD Cd, Ab.pdf');
  });
});
