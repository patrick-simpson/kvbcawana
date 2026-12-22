#!/usr/bin/env node
// Doodles on a special night (owner 2026-12-05): Krita's ink doodles in the
// EMPTY corners of a name tag on a Christmas night (`season: 'christmas'`) or
// on Backwards Night (`backwards`). label-render.js drawDoodles, in the old look
// (generateClassicLabel): the new one has a Christmas picture instead.
//
// Decoration on a safety artifact, so every check here is about what it must
// never do, and all of them are font-independent (they compare a label with
// and without its doodles on THIS machine), so CI enforces them:
//   - every pixel the plain label drew is still exactly there;
//   - every pixel a doodle drew is pure ink (black, or white on an inverted
//     label): a 1-bit printer has no grey;
//   - every doodle pixel has clear label background all round it;
//   - a label with anything on its icon row (allergies, birthday, shares, the
//     no-photo camera, streak, new kid) gets no doodle in its bottom half;
//   - nothing within the no-photo bar's gap;
//   - no season (or an unknown one) is the plain label byte for byte;
//   - the files: every one doodles.json names exists at its exact size and
//     holds only black, white and see-through pixels.
require('./print-safety.cjs');   // FIRST: no test ever prints on a real printer (owner 2026-12-11)
const fs = require('fs');
const os = require('os');
const path = require('path');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'awana-doodles-'));
process.env.AWANA_DATA_DIR = dataDir;

const server = require(path.join(__dirname, '..', 'print-server', 'server.js'));
const render = require(path.join(__dirname, '..', 'print-server', 'server', 'label-render.js'));
const layout = require(path.join(__dirname, '..', 'print-server', 'server', 'label-layout.js'));
const { createCanvas, loadImage } = require(path.join(__dirname, '..', 'print-server', 'node_modules', '@napi-rs', 'canvas'));
const DOODLES = path.join(__dirname, '..', 'print-server', 'server', 'doodles');
const SPEC = JSON.parse(fs.readFileSync(path.join(DOODLES, 'doodles.json'), 'utf8'));

let passed = 0;
const failures = [];
const check = (name, cond, detail = '') => {
  if (cond) passed++;
  else { failures.push(name); console.error(`  x ${name}${detail ? ` (${detail})` : ''}`); }
};

const label = async (model) => {
  const r = await server.generateClassicLabel(model);
  fs.unlink(r.pngPath, () => {});
  return r;
};
const pixels = async (buf) => {
  const img = await loadImage(buf);
  const c = createCanvas(img.width, img.height);
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0);
  return { w: img.width, h: img.height, d: x.getImageData(0, 0, img.width, img.height).data };
};

const B = { firstName: 'Testkid', lastName: 'Sample', clubName: 'Sparks' };
const ICON_ROW = new Set(['allergies', 'birthday', 'shares', 'no-photo', 'streak', 'new-kid', 'torture']);
const MODELS = [
  ['plain', B],
  ['cubbies', { firstName: 'Ivy', lastName: 'Sample', clubName: 'Cubbies' }],
  ['puggles', { firstName: 'Ivy', lastName: 'Sample', clubName: 'Puggles' }],
  ['trek', { firstName: 'Ivy', lastName: 'Sample', clubName: 'Trek' }],
  ['journey', { firstName: 'Ivy', lastName: 'Sample', clubName: 'Journey' }],
  ['tnt-long', { firstName: 'Bartholomew', lastName: 'Fitzwilliam', clubName: 'T&T' }],
  ['very-long-first', { firstName: 'Maximilianagnes', lastName: 'Sample', clubName: 'Sparks' }],
  ['group', { ...B, handbookGroup: 'Flight 3:16' }],
  ['allergies', { ...B, allergyTokens: ['NUTS', 'DAIRY', 'GLUTEN', 'EGG', 'DYE'] }],
  ['birthday', { ...B, isBirthday: true, birthdayAge: 7 }],
  ['shares', { ...B, awanaShares: 12 }],
  ['no-photo', { ...B, noPhoto: true }],
  ['streak', { ...B, streakCount: 7 }],
  ['new-kid', { ...B, isNewKid: true }],
  ['visitor', { ...B, isVisitor: true }],
  ['visitor-inverted', { ...B, isVisitor: true, extras: { inverted: true } }],
  ['step-up', { ...B, stepUp: true, stepUpNextClub: 'T&T' }],
  ['footer', { ...B, footerText: 'Welcome to Awana!' }],
  ['go-to-footer', { ...B, footerText: 'KVBC Awana · Wednesdays 6:15–8:00pm', extras: { goToLine: 'Go to: Music, Rm 4' } }],
  ['no-icon', { ...B, template: { showIconPanel: false } }],
  ['leader', { ...B, isLeader: true, greeting: 'Sparks Leader', template: { showClubLine: false } }],
  ['test-banner', { firstName: 'Canary 00:00:00', lastName: '', clubName: 'Test', testBanner: true }],
  ['torture', {
    firstName: 'Bartholomew', lastName: 'Fitzwilliam', clubName: 'Sparks',
    allergyTokens: ['NUTS', 'DAIRY', 'GLUTEN', 'EGG', 'DYE'], handbookGroup: 'Flight 3:16',
    isBirthday: true, isVisitor: true, awanaShares: 99, noPhoto: true, streakCount: 12, isNewKid: true,
    nameHint: 'b. Mar', footerText: 'KVBC Awana · Wednesdays 6:15–8:00pm',
    extras: { goToLine: 'Go to: Music, Rm 4', milestoneLine: '50th club night tonight!' },
  }],
];

/** Backwards Night's words without its doodles: the same label with the words already turned. */
const turned = (m) => ({
  ...m,
  firstName: render.backwardsWords(m.firstName), lastName: render.backwardsWords(m.lastName),
  ...(m.handbookGroup ? { handbookGroup: render.backwardsWords(m.handbookGroup) } : {}),
});

(async () => {
  // ── The files ──────────────────────────────────────────────────────────────
  for (const [set, list] of Object.entries(SPEC.sets)) {
    check(`${set}: at most one doodle per corner`, new Set(list.map((d) => d.corner)).size === list.length);
    for (const d of list) {
      check(`${set} ${d.art}: sizes largest first`, d.sizes.every((s, i) => i === 0 || s < d.sizes[i - 1]));
      for (const px of d.sizes) {
        const file = path.join(DOODLES, `${d.art}-${px}.png`);
        if (!fs.existsSync(file)) { check(`${d.art}-${px}.png exists`, false); continue; }
        const p = await pixels(fs.readFileSync(file));
        check(`${d.art}-${px}.png is ${px} px on its longest side`, Math.max(p.w, p.h) === px, `${p.w}x${p.h}`);
        let odd = 0;
        for (let i = 0; i < p.d.length; i += 4) {
          const a = p.d[i + 3];
          if (a === 0) continue;
          const v = p.d[i];
          if (a !== 255 || (v !== 0 && v !== 255) || p.d[i + 1] !== v || p.d[i + 2] !== v) odd++;
        }
        check(`${d.art}-${px}.png is pure black, white or see-through`, odd === 0, `${odd} other pixels`);
      }
    }
  }

  // ── No season, or one it does not know: the plain label, byte for byte ─────
  for (const [name, model] of MODELS.slice(0, 4)) {
    const plain = (await label(model)).buffer;
    check(`${name}: no season is the plain label`, plain.equals((await label({ ...model, season: null })).buffer));
    check(`${name}: an unknown season draws nothing`, plain.equals((await label({ ...model, season: 'fall' })).buffer));
  }
  check('a doodled label is byte-deterministic',
    (await label({ ...B, season: 'christmas' })).buffer.equals((await label({ ...B, season: 'christmas' })).buffer));

  // ── Every label: the doodles take only empty, safe space ───────────────────
  const SCALE = render.SCALE;
  const CLEAR = 12;                                       // px of background every doodle pixel keeps round it
  const barLeft = Math.floor((layout.PAGE_W - layout.NO_PHOTO_BAR_W - layout.NO_PHOTO_BAR_GAP) * SCALE);
  let christmasDrawn = 0;
  for (const [name, model] of MODELS) {
    for (const set of ['christmas', 'backwards']) {
      const base = set === 'christmas' ? model : turned(model);
      const plainR = await label(base);
      const withR = await label(set === 'christmas' ? { ...model, season: 'christmas' } : { ...model, backwards: true });
      const a = await pixels(plainR.buffer);
      const b = await pixels(withR.buffer);
      const inverted = model.stepUp || (model.extras && model.extras.inverted);
      const bg = inverted ? 0 : 255;
      const ink = inverted ? 255 : 0;
      let lost = 0, grey = 0, crowded = 0, low = 0, nearBar = 0, changed = 0;
      for (let y = 0; y < a.h; y++) {
        for (let x = 0; x < a.w; x++) {
          const i = (y * a.w + x) * 4;
          if (a.d[i] === b.d[i] && a.d[i + 1] === b.d[i + 1] && a.d[i + 2] === b.d[i + 2]) continue;
          changed++;
          // A pixel the plain label drew (anything but background) was changed.
          if (!(a.d[i] === bg && a.d[i + 1] === bg && a.d[i + 2] === bg)) { lost++; continue; }
          if (!(b.d[i] === ink && b.d[i + 1] === ink && b.d[i + 2] === ink) && !(b.d[i] === bg && b.d[i + 1] === bg && b.d[i + 2] === bg)) grey++;
          if (ICON_ROW.has(name) && y > a.h / 2) low++;
          if (model.noPhoto && x >= barLeft) nearBar++;
          if (crowded < 1) {
            for (let dy = -CLEAR; dy <= CLEAR && crowded < 1; dy += 3) {
              for (let dx = -CLEAR; dx <= CLEAR; dx += 3) {
                const xx = x + dx, yy = y + dy;
                if (xx < 0 || yy < 0 || xx >= a.w || yy >= a.h) continue;
                const j = (yy * a.w + xx) * 4;
                if (a.d[j] !== bg || a.d[j + 1] !== bg || a.d[j + 2] !== bg) { crowded++; break; }
              }
            }
          }
        }
      }
      const tag = `${set} on ${name}`;
      // The TEST band is drawn AFTER the doodles on purpose (it must cross the
      // whole label), so its edges blend over them: exempt from these two only.
      if (!model.testBanner) {
        check(`${tag}: every pixel the plain label drew is still there`, lost === 0, `${lost} changed`);
        check(`${tag}: every doodle keeps clear space round it`, crowded === 0);
      }
      check(`${tag}: doodles are pure ink, no grey`, grey === 0, `${grey} grey`);
      if (ICON_ROW.has(name)) check(`${tag}: nothing in the bottom half of a label with an icon row`, low === 0, `${low} px`);
      if (model.noPhoto) check(`${tag}: nothing in the no-photo bar's gap`, nearBar === 0, `${nearBar} px`);
      check(`${tag}: the doodles it reports are the ones it drew`, (withR.doodles.length > 0) === (changed > 0));
      if (set === 'christmas') christmasDrawn += withR.doodles.length;
    }
  }

  // ── What a few labels get ──────────────────────────────────────────────────
  const plainSet = (await label({ ...B, clubName: 'Cubbies', season: 'christmas' })).doodles;
  check('a plain Christmas tag gets all four doodles', plainSet.length === 4, plainSet.join(', '));
  const allergic = (await label({ ...B, allergyTokens: ['NUTS'], season: 'christmas' })).doodles;
  check('a tag with an allergy still gets its top doodles (never a plainer tag for that child)',
    allergic.length === 2, allergic.join(', '));
  const backwards = (await label({ ...B, backwards: true })).doodles;
  check('a Backwards Night tag gets its own doodles', backwards.includes('rewind'), backwards.join(', '));
  const both = (await label({ ...B, backwards: true, season: 'christmas' })).doodles;
  check('Backwards Night wins on a night that is both', !both.includes('star') && both.includes('rewind'), both.join(', '));
  check('most Christmas labels in this set get doodles', christmasDrawn >= MODELS.length * 2, String(christmasDrawn));
  check('drawDoodles knows no set it does not list', (await render.drawDoodles(createCanvas(10, 10).getContext('2d'), 'easter',
    { left: 0, right: 1, top: 0, bottom: 1 }, false)).length === 0);

  // ── The routes pass the night's flag through (source shape) ───────────────
  const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'print-server', 'server', f), 'utf8');
  check('/print passes awanaSeason to the check-in print', /season: body\.awanaSeason === 'christmas'/.test(src('checkin-print.js')));
  check('the check-in label is drawn with the season', /season: season === 'christmas' \? 'christmas' : null/.test(src('checkin-print.js')));
  const leaders = src('leaders.js');
  check('/print-leader passes awanaSeason', /renderLeaderLabel\(\{[^}]*season: b\.awanaSeason === 'christmas'/.test(leaders));
  check('/print-oneoff passes awanaSeason', /renderOneOffLabel\(firstName, clubName, isDemo, b\.awanaSeason === 'christmas'/.test(leaders));

  console.log(`${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
