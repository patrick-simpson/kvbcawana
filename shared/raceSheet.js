// @ts-check
// The personal Grand Prix race sheet (owner 2026-12-11): one Letter page per racer in the sign-up
// page's look, the racer's name, league and car number filled in, worded as already signed up,
// and a QR of the family's private link. ONE drawing for every place that makes one: the parent's
// browser (site/grandprix/, so a child's name never leaves the phone for this), the leaders' card
// (/settings, the QR then goes to the plain sign-up page) and Node. Pure: pdf-lib, fontkit and
// the QR encoder come in as arguments (site/grandprix/sheet/ serves the same files to browsers),
// so every place draws byte for byte the same layout.

/** Letter, in points. */
export const SHEET_W = 612;
export const SHEET_H = 792;
/** A sheet's QR is at least this many points wide (1.05 in: scans from paper). */
export const SHEET_QR_PT = 76;

const RED = [0xef / 255, 0x49 / 255, 0x4a / 255];
const INK = [0x1e / 255, 0x1e / 255, 0x22 / 255];
const BLUE = [0x2f / 255, 0x6d / 255, 0xb5 / 255];
const MIST = [0xf6 / 255, 0xf3 / 255, 0xef / 255];
const LINE = [0xe3 / 255, 0xde / 255, 0xd8 / 255];
const GREY = [0x55 / 255, 0x55 / 255, 0x55 / 255];

/**
 * The torn paper edge of the black band (a ragged diagonal), as an SVG path in a 0 0 400 300 box.
 * Seeded, so every drawing is the same (the page's header uses it too: site/grandprix/render.mjs).
 */
export function tearPath(seed = 7) {
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const pts = [];
  const n = 46;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = t * 400;
    const y = 230 - t * 190;
    const jag = (rnd() - 0.5) * 16 + (i % 2 ? 5 : -5);
    pts.push(`${x.toFixed(1)},${(y + jag).toFixed(1)}`);
  }
  return `M0,0 L400,0 L400,40 L${pts.reverse().join(' L')} L0,230 Z`;
}

/** A starburst's points (an SVG polygon in a 0 0 200 200 box). @param {number} spikes */
export function starburst(spikes = 16) {
  const out = [];
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 ? 80 : 98;
    const a = (Math.PI * i) / spikes - Math.PI / 2;
    out.push(`${(100 + r * Math.cos(a)).toFixed(1)},${(100 + r * Math.sin(a)).toFixed(1)}`);
  }
  return out.join(' ');
}

/** "Junior league: Puggles, Cubbies, Sparks" for a racer. @param {any} season @param {string} league @param {boolean} pays */
export function sheetLeagueWords(season, league, pays) {
  const l = season.leagues.find((/** @type {any} */ x) => x.id === league);
  if (league === 'adult') return pays ? `Adult League: adults ${season.feeAge} and up` : 'Adult League: Journey students';
  return l ? `${l.name} league: ${l.clubs}` : '';
}

/** The sheet's file name: "012 Racewell, Zebulon.pdf" (sorts by car number). @param {{ first: string, last: string, car: number | null }} r */
export function sheetFileName(r) {
  const n = typeof r.car === 'number' ? String(r.car).padStart(3, '0') : 'TBD';
  const clean = (/** @type {string} */ s) => String(s || '').replace(/[\\/:*?"<>|\p{Cc}]+/gu, '').trim();
  return `${n} ${clean(r.last)}, ${clean(r.first)}.pdf`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** "Sat, Feb 27". @param {string} date */
const shortDay = (date) => { const [y, m, d] = date.split('-').map(Number); return `${DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ${MONTHS[m - 1]} ${d}`; };
/** "2 PM", "1:50 PM". @param {string} time */
const clock = (time) => { const [h, m] = time.split(':').map(Number); return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`; };
/** @param {string} time @param {number} minutes */
const before = (time, minutes) => { const [h, m] = time.split(':').map(Number); const t = h * 60 + m - minutes; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };

/** The rules (the earlier years' race guides, condensed), with **bold**. @param {any} season */
function rules(season) {
  const ci = shortDay(season.checkin.date).replace(/^\w+, /, '');
  return {
    building: [
      'A car may weigh no more than **5 ounces** on the official scale.',
      'Use the wheels and axles that came in the kit. The pre-cut axle grooves are optional.',
      'No washers, inserts, sleeves or bearings with the wheels or axles. Nothing but the wood block may touch the inside hub of a wheel.',
      'Lubricant must be dry when the car is checked and raced. Wipe off any extra so it doesn’t get on the track.',
      'The wheels and axles on the car must be the ones from the kit.',
      'Wheels may only be trimmed, trued and polished. Any words on them must still show.',
      'On a three-wheel car, the raised wheel can be no more than ⅛ inch above the track.',
      'Every car must be built from the kit the church gives out.',
    ],
    notes: [
      `**Kits are free for kids.** Pick one up at the check-in desk on a Wednesday night. Can’t make build day? Build at home and check your car in on ${ci} or family race day.`,
      `**Pre-qualify on ${ci}.** Leave your car with Mr. Brian during club and he’ll make sure it’s ready. Parents who want to watch can come by around 6:30–7:00 PM.`,
    ],
    checkin: [
      `Cars are weighed and registered no later than ${season.race.checkInMinutes} minutes before the race.`,
      'After check-in, take your car to the staging table. It stays there until your driver is called to the pit.',
    ],
    track: [
      'Only the driver, their pit crew (parents) and race officials touch a car, and only their own. Please don’t touch anyone else’s car.',
      'Parents, please keep kids from running in the sanctuary and help younger ones with their cars.',
      'When your car number is called, get your car.',
      'Set it at the starting gate when the official says to.',
      'Then **walk** to the finish line to pick it up.',
      'After the heat, put your car back in its holder. After all four heats, return it to its spot on the staging table.',
    ],
    trophies: '**Trophies:** 1st, 2nd and 3rd for speed, and 1st, 2nd and 3rd for design.',
  };
}

/** Split "**bold** words" into words, each knowing whether it is bold. @param {string} s */
function richWords(s) {
  /** @type {{ w: string, b: boolean }[]} */
  const out = [];
  s.split(/(\*\*[^*]+\*\*)/).forEach((part) => {
    const b = part.startsWith('**');
    for (const w of part.replace(/\*\*/g, '').split(' ')) if (w) out.push({ w, b });
  });
  return out;
}

/**
 * Every racer's sheet in one PDF (one page each). `link`: the family's private link for the QR (a
 * leader's sheets: the plain sign-up page, `leader: true`). Each racer: {first, last, league, pays, car}.
 * @param {{ PDFLib: any, fontkit: any, qrcode: any, fonts: { regular: Uint8Array, bold: Uint8Array, black: Uint8Array, brush: Uint8Array },
 *   season: any, racers: { first: string, last: string, league: string, pays: boolean, car: number | null }[], link: string, leader?: boolean, now?: Date,
 *   trace?: any[] }} o  `trace`: for tests, every line of words drawn, with its size and width
 * @returns {Promise<Uint8Array>}
 */
export async function raceSheetsPdf({ PDFLib, fontkit, qrcode, fonts, season, racers, link, leader = false, now, trace }) {
  const { PDFDocument, rgb, degrees } = PDFLib;
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(`Awana Grand Prix ${season.season} race sheet${racers.length === 1 ? '' : 's'}`);
  doc.setAuthor('Kennebec Valley Baptist Church Awana');
  doc.setCreator('awana.kvbchurch.org/grandprix');
  doc.setProducer('awana.kvbchurch.org');
  if (now) { doc.setCreationDate(now); doc.setModificationDate(now); }
  const F = {
    regular: await doc.embedFont(fonts.regular, { subset: true }),
    bold: await doc.embedFont(fonts.bold, { subset: true }),
    black: await doc.embedFont(fonts.black, { subset: true }),
    brush: await doc.embedFont(fonts.brush, { subset: true }),
  };
  const c = (/** @type {number[]} */ a) => rgb(a[0], a[1], a[2]);
  const qr = sheetQr(qrcode, link);
  const R = rules(season);
  for (const racer of racers) drawSheet(doc.addPage([SHEET_W, SHEET_H]), { F, c, degrees, qr, R, season, racer, leader, trace: trace || null });
  return doc.save({ useObjectStreams: false });
}

/** The sheet's QR for a link (error correction M; the private link is long). @param {any} qrcode @param {string} link */
export function sheetQr(qrcode, link) {
  const qr = qrcode(0, 'M');
  qr.addData(link);
  qr.make();
  return qr;
}

/** Round-cornered rectangle as an SVG path (top-left origin, y down). @param {number} x @param {number} y @param {number} w @param {number} h @param {number} r */
const roundRect = (x, y, w, h, r) => `M${x + r},${y} L${x + w - r},${y} Q${x + w},${y} ${x + w},${y + r} L${x + w},${y + h - r} Q${x + w},${y + h} ${x + w - r},${y + h} L${x + r},${y + h} Q${x},${y + h} ${x},${y + h - r} L${x},${y + r} Q${x},${y} ${x + r},${y} Z`;

/**
 * One sheet. Coordinates are measured from the TOP of the page (y down), like the reference
 * design (C:/.../gp-rules-pdf.mjs); `Y(t)` turns them into PDF space.
 * @param {any} page @param {any} k
 */
function drawSheet(page, { F, c, degrees, qr, R, season, racer, leader, trace }) {
  const Y = (/** @type {number} */ t) => SHEET_H - t;
  // drawSvgPath draws with y down from its (x, y) origin: so the origin is the page's top-left.
  const svg = (/** @type {string} */ d, /** @type {any} */ o) => page.drawSvgPath(d, { x: 0, y: SHEET_H, ...o });
  const text = (/** @type {string} */ s, /** @type {number} */ x, /** @type {number} */ baseline, /** @type {any} */ o) => {
    if (trace) trace.push({ text: s, x, size: o.size, width: o.font.widthOfTextAtSize(s, o.size) });
    page.drawText(s, { x, y: Y(baseline), ...o });
  };
  const width = (/** @type {any} */ f, /** @type {string} */ s, /** @type {number} */ size) => f.widthOfTextAtSize(s, size);

  // The red field and the torn black band.
  page.drawRectangle({ x: 0, y: 0, width: SHEET_W, height: SHEET_H, color: c(RED) });
  const sx = SHEET_W / 400; const sy = 126 / 300;
  svg(tearPath().replace(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g, (_m, a, b) => `${(Number(a) * sx).toFixed(2)},${(Number(b) * sy).toFixed(2)}`), { color: c(INK) });

  // The wordmark: a checkered strip, AWANA spaced out, GRAND PRIX in heavy italic.
  const mx = 32.4;
  const gpW = width(F.black, 'GRAND PRIX', 34);
  for (let i = 0; i * 4 < gpW; i++) page.drawRectangle({ x: mx + i * 4, y: Y(i % 2 ? 21 : 23), width: 4, height: 2, color: c([1, 1, 1]) });
  let ax = mx;
  for (const ch of 'AWANA') { text(ch, ax, 36, { font: F.black, size: 10.5, color: c([1, 1, 1]), ySkew: degrees(12) }); ax += width(F.black, ch, 10.5) + 3.4; }
  text('GRAND PRIX', mx, 69, { font: F.black, size: 30, color: c([1, 1, 1]), ySkew: degrees(12) });

  // The headline: already signed up.
  text('You’re signed up for the', mx, 99, { font: F.black, size: 16, color: c([1, 1, 1]) });
  text(`${season.season} Awana Grand Prix`, mx, 125, { font: F.black, size: 26, color: c([1, 1, 1]) });
  text('Kennebec Valley Baptist Church', mx + 2, 145, { font: F.brush, size: 16, color: c([1, 1, 1]) });

  // The starburst: the car number, or RACE RULES while there is none.
  const cx = SHEET_W - 30.2 - 46.8; const cy = 20.2 + 46.8;
  const rot = (9 * Math.PI) / 180;
  const pts = starburst().split(' ').map((p) => p.split(',').map(Number)).map(([x, y]) => {
    const dx = (x - 100) * (93.6 / 200); const dy = (y - 100) * (93.6 / 200);
    return [cx + dx * Math.cos(rot) - dy * Math.sin(rot), cy + dx * Math.sin(rot) + dy * Math.cos(rot)];
  });
  svg(`M${pts.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' L')} Z`, { color: c([1, 1, 1]), borderColor: c(INK), borderWidth: 1.6 });
  const hasCar = typeof racer.car === 'number';
  // Each line centred on the burst, turned with it: (u, v) from the centre, v up, turned by -9 degrees.
  const starLines = hasCar ? [['RACER', 10.5, -7], [`#${racer.car}`, racer.car >= 100 ? 22 : 26, 19]] : [['RACE', 12.5, -3], ['RULES', 12.5, 12]];
  const th = -rot;
  starLines.forEach(([s, size, down]) => {
    const w = width(F.black, String(s), Number(size));
    const u = -w / 2; const v = -Number(down);
    page.drawText(String(s), {
      x: cx + u * Math.cos(th) - v * Math.sin(th),
      y: Y(cy) + u * Math.sin(th) + v * Math.cos(th),
      font: F.black, size: Number(size), color: c(INK), rotate: degrees(-9),
    });
  });

  // The white card.
  const cardX = 25.2; const cardY = 152.6; const cardW = SHEET_W - 50.4; const cardH = SHEET_H - 25.2 - cardY;
  svg(roundRect(cardX, cardY, cardW, cardH, 13.5), { color: c([1, 1, 1]) });
  const left = cardX + 21.6; const inner = cardW - 43.2;

  // The racer: name, car number, league, filled in.
  const colW = [210, 96, inner - 210 - 96 - 28];
  const colX = [left, left + colW[0] + 14, left + colW[0] + colW[1] + 28];
  const label = (/** @type {string} */ s, /** @type {number} */ x) => text(s.toUpperCase(), x, cardY + 24, { font: F.black, size: 7.5, color: c(RED) });
  label('Racer', colX[0]); label('Car #', colX[1]); label('League', colX[2]);
  const name = `${racer.first} ${racer.last}`.trim();
  let ns = 21;
  while (ns > 9 && width(F.black, name, ns) > colW[0]) ns -= 0.5;
  text(name, colX[0], cardY + 47, { font: F.black, size: ns, color: c(INK) });
  if (trace) trace.push({ nameBox: colW[0] });
  if (hasCar) text(`#${racer.car}`, colX[1], cardY + 48, { font: F.black, size: 26, color: c(INK) });
  else { text('Given at', colX[1], cardY + 38, { font: F.bold, size: 10, color: c(INK) }); text('check-in', colX[1], cardY + 50, { font: F.bold, size: 10, color: c(INK) }); }
  const lw = sheetLeagueWords(season, racer.league, racer.pays);
  let ls = 12;
  while (ls > 7 && width(F.bold, lw, ls) > colW[2]) ls -= 0.5;
  text(lw, colX[2], cardY + 45, { font: F.bold, size: ls, color: c(INK) });
  if (racer.pays) text('$5 at the check-in desk on a Wednesday night before the race.', colX[2], cardY + 56, { font: F.regular, size: 7, color: c(GREY) });
  page.drawLine({ start: { x: left, y: Y(cardY + 61) }, end: { x: left + inner, y: Y(cardY + 61) }, thickness: 1.5, color: c(LINE) });

  // The three dates.
  const tileTop = cardY + 72; const tileW = (inner - 2 * 8.6) / 3; const tileH = 54;
  const tiles = [
    ['BUILD DAY', shortDay(season.build.date), `${clock(season.build.from)}–${clock(season.build.to)}, ${season.build.where.toLowerCase()}.`, 'Parent-led: please stay with your kids.'],
    ['CAR CHECK-IN', shortDay(season.checkin.date), `During club, or family race day by ${clock(season.checkin.raceDayBy)}.`, ''],
    ['FAMILY RACE DAY', shortDay(season.race.date), `${clock(season.race.at)} sharp. Cars in by ${clock(before(season.race.at, season.race.checkInMinutes))}.`, ''],
  ];
  tiles.forEach(([k, d, a, b], i) => {
    const x = left + i * (tileW + 8.6);
    svg(roundRect(x, tileTop, tileW, tileH, 9), { color: c(MIST) });
    svg(roundRect(x, tileTop, tileW, 9, 4.5), { color: c(RED) });
    page.drawRectangle({ x, y: Y(tileTop + 9), width: tileW, height: 4.5, color: c(MIST) });
    text(k, x + 8, tileTop + 17, { font: F.black, size: 6.5, color: c(RED) });
    text(d, x + 8, tileTop + 31, { font: F.black, size: 12, color: c(INK) });
    text(a, x + 8, tileTop + 42, { font: F.regular, size: 7.6, color: c(INK) });
    if (b) text(b, x + 8, tileTop + 51, { font: F.bold, size: 7.6, color: c(INK) });
  });

  // The rules, in two columns, sized to fit above the foot.
  const footTop = cardY + cardH - 15 - SHEET_QR_PT - 12;
  const colsTop = tileTop + tileH + 16;
  const gap = 18.7; const lcw = (inner - gap) * 0.52; const rcw = inner - gap - lcw;
  const lx = left; const rx = left + lcw + gap;
  for (let size = 9.6; size >= 7; size -= 0.2) {
    const plan = layoutColumns(F, width, R, size, lcw, rcw);
    if (colsTop + Math.max(plan.leftH, plan.rightH) <= footTop - 6) {
      drawColumns(page, F, c, Y, plan, lx, rx, colsTop, svg);
      if (trace) trace.push({ rules: size });
      break;
    }
  }

  // The foot: the QR and what it opens.
  page.drawLine({ start: { x: left, y: Y(footTop) }, end: { x: left + inner, y: Y(footTop) }, thickness: 1.5, color: c(LINE) });
  const qTop = footTop + 8;
  const n = qr.getModuleCount();
  const quiet = 2;
  const m = SHEET_QR_PT / (n + 2 * quiet);
  page.drawRectangle({ x: left, y: Y(qTop + SHEET_QR_PT), width: SHEET_QR_PT, height: SHEET_QR_PT, color: c([1, 1, 1]) });
  for (let r = 0; r < n; r++) {
    for (let col = 0; col < n; col++) {
      if (qr.isDark(r, col)) page.drawRectangle({ x: left + (col + quiet) * m, y: Y(qTop + (r + quiet + 1) * m), width: m + 0.02, height: m + 0.02, color: c(INK) });
    }
  }
  const fx = left + SHEET_QR_PT + 14;
  if (leader) {
    text('Grand Prix sign-up', fx, qTop + 22, { font: F.black, size: 13, color: c(INK) });
    text('awana.kvbchurch.org/grandprix', fx, qTop + 37, { font: F.bold, size: 10, color: c(BLUE) });
  } else {
    text('Your sign-up', fx, qTop + 22, { font: F.black, size: 13, color: c(INK) });
    text('Scan to see or change your sign-up.', fx, qTop + 37, { font: F.bold, size: 10, color: c(BLUE) });
    text('Keep this sheet. The code opens your sign-up.', fx, qTop + 50, { font: F.regular, size: 9, color: c(INK) });
  }
  text('Questions? Ask Brian Smith or Patrick Simpson.', fx, qTop + (leader ? 50 : 63), { font: F.regular, size: 9, color: c(INK) });

  // The checkered strip at the foot.
  const sq = 7.5;
  for (let i = 0; i * sq < cardW; i++) {
    for (let j = 0; j < 2; j++) {
      if ((i + j) % 2 === 0) page.drawRectangle({ x: cardX + i * sq, y: 10 - j * 0 + (j ? 0 : 0), width: Math.min(sq, cardW - i * sq), height: 0.01, color: c(INK) });
    }
  }
  page.drawRectangle({ x: cardX, y: 4.5, width: cardW, height: 7.5, color: c([1, 1, 1]) });
  for (let i = 0; i * sq < cardW; i++) if (i % 2 === 0) page.drawRectangle({ x: cardX + i * sq, y: 4.5, width: Math.min(sq, cardW - i * sq), height: 7.5, color: c(INK) });
}

/**
 * Where every line of the two columns goes at a font size. Each block: a heading, a numbered
 * list, or a note box.
 * @param {any} F @param {any} width @param {any} R @param {number} size @param {number} lcw @param {number} rcw
 * @returns {{ left: any[], right: any[], leftH: number, rightH: number, size: number, lcw: number, rcw: number }}
 */
function layoutColumns(F, width, R, size, lcw, rcw) {
  const lh = size * 1.32;
  /** @param {string} s @param {number} w */
  const wrap = (s, w) => {
    /** @type {{ w: string, b: boolean }[][]} */
    const lines = [[]];
    let used = 0;
    for (const word of richWords(s)) {
      const f = word.b ? F.bold : F.regular;
      const ww = width(f, word.w, size);
      const sp = lines[lines.length - 1].length ? width(F.regular, ' ', size) : 0;
      if (used + sp + ww > w && lines[lines.length - 1].length) { lines.push([word]); used = ww; } else { lines[lines.length - 1].push(word); used += sp + ww; }
    }
    return lines;
  };
  /** @param {any[]} blocks @param {number} w */
  const place = (blocks, w) => {
    let h = 0;
    const out = [];
    for (const b of blocks) {
      if (b.kind === 'h') { out.push({ ...b, at: h }); h += size * 1.75 + 3; continue; }
      if (b.kind === 'ol') {
        const items = b.items.map((/** @type {string} */ s, /** @type {number} */ i) => { const lines = wrap(s, w - size * 1.5); const it = { n: i + 1, lines, at: h }; h += lines.length * lh + 2.2; return it; });
        out.push({ kind: 'ol', items });
        h += size * 0.6;
        continue;
      }
      const lines = wrap(b.text, w - 18);
      out.push({ kind: 'note', lines, at: h, h: lines.length * lh + 12 });
      h += lines.length * lh + 12 + size * 0.8;
    }
    return { out, h };
  };
  const L = place([
    { kind: 'h', a: 'Building', b: 'your car' }, { kind: 'ol', items: R.building },
    ...R.notes.map((/** @type {string} */ t) => ({ kind: 'note', text: t })),
  ], lcw);
  const Rr = place([
    { kind: 'h', a: 'Family race day', b: 'check-in' }, { kind: 'ol', items: R.checkin },
    { kind: 'h', a: 'On the', b: 'track' }, { kind: 'ol', items: R.track },
    { kind: 'note', text: R.trophies },
  ], rcw);
  return { left: L.out, right: Rr.out, leftH: L.h, rightH: Rr.h, size, lcw, rcw };
}

/**
 * Draw the planned columns.
 * @param {any} page @param {any} F @param {any} c @param {(t: number) => number} Y @param {any} plan
 * @param {number} lx @param {number} rx @param {number} top @param {any} svg
 */
function drawColumns(page, F, c, Y, plan, lx, rx, top, svg) {
  const size = plan.size;
  const lh = size * 1.32;
  const col = (/** @type {any[]} */ blocks, /** @type {number} */ x, /** @type {number} */ w) => {
    for (const b of blocks) {
      if (b.kind === 'h') {
        const hs = size * 1.55;
        page.drawText(b.a, { x, y: Y(top + b.at + hs), font: F.black, size: hs, color: c(BLUE) });
        page.drawText(b.b, { x: x + F.black.widthOfTextAtSize(`${b.a} `, hs), y: Y(top + b.at + hs), font: F.black, size: hs, color: c(RED) });
        continue;
      }
      if (b.kind === 'ol') {
        for (const it of b.items) {
          page.drawText(`${it.n}.`, { x, y: Y(top + it.at + size), font: F.black, size, color: c(RED) });
          it.lines.forEach((/** @type {any[]} */ line, /** @type {number} */ i) => drawLine(page, F, c, line, x + size * 1.5, Y(top + it.at + size + i * lh), size));
        }
        continue;
      }
      svg(roundRect(x, top + b.at, w, b.h, 8), { color: c(MIST) });
      b.lines.forEach((/** @type {any[]} */ line, /** @type {number} */ i) => drawLine(page, F, c, line, x + 9, Y(top + b.at + 6 + size + i * lh), size));
    }
  };
  col(plan.left, lx, plan.lcw);
  col(plan.right, rx, plan.rcw);
}

/**
 * One line of words, bold where marked.
 * @param {any} page @param {any} F @param {any} c @param {any[]} words @param {number} x @param {number} y @param {number} size
 */
function drawLine(page, F, c, words, x, y, size) {
  let at = x;
  words.forEach((/** @type {{ w: string, b: boolean }} */ word, /** @type {number} */ i) => {
    const f = word.b ? F.bold : F.regular;
    if (i) at += F.regular.widthOfTextAtSize(' ', size);
    page.drawText(word.w, { x: at, y, font: f, size, color: c(INK) });
    at += f.widthOfTextAtSize(word.w, size);
  });
}
