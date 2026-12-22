#!/usr/bin/env node
// The name tag with the club's picture (owner 2026-12-22, "design C"):
// label-look.js, label-render.js generateLabel, label-story.js, label-art/.
//
//   1. "Individual kids shouldn't get repeats each week": for one child in one club, two
//      club weeks closer together than the size of the set never give the same picture. Many
//      made-up children, every set, three years of Wednesdays.
//   2. A label must never fail to print: whatever stops the new look (letters our fonts do
//      not have, a missing kit, a broken picture, any error), the old look prints instead,
//      and the log says why with no name in it.
//   3. The safety signs: every allergy token draws, alone and nine together.
//   4. Both pictures of a tag (300 and 203 dots to the inch) are written, and both deleted.
//   5. The printing code asks label-look.js for every person's tag and stores no picture key.
//
// It loads only the modules that draw (never server.js), so it holds on any host's fonts.
//
// Run: node scripts/test-label-story.cjs

'use strict';

require('./print-safety.cjs');   // FIRST: no test ever prints on a real printer (owner 2026-12-11)
const fs = require('fs');
const os = require('os');
const path = require('path');

const PS = path.join(__dirname, '..', 'print-server');
process.env.AWANA_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'awana-story-'));
const art = require(path.join(PS, 'server', 'label-art', 'index.js'));
const story = require(path.join(PS, 'server', 'label-story.js'));
const { generateLabel, generateClassicLabel } = require(path.join(PS, 'server', 'label-render.js'));
const { dotsPath, dropLabelFiles, ORPHAN_TEMP_RE } = require(path.join(PS, 'server', 'images.js'));
const { ALLERGY_TOKENS } = require(path.join(PS, 'server', 'allergies.js'));
const brand = require(path.join(PS, 'brand.js'));

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) passed++;
  else { failed++; console.error(`  \u2717 ${name}${detail ? ' \u2014 ' + detail : ''}`); }
}
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// What the server logged while `fn` ran.
async function logged(fn) {
  const lines = [], real = console.warn;
  console.warn = (...a) => lines.push(a.join(' '));
  try { return { out: await fn(), lines }; } finally { console.warn = real; }
}
const size = (png) => `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`;

// ── 1. No repeats ────────────────────────────────────────────────────────────

const FIRST = ['Ivy', 'Testkid', 'Bartholomew', 'Zo\u00eb', 'Jo', 'Mary-Kate', 'Nguy\u1ec5n', '\u0414\u0438\u043c\u0430'];
const LAST = ['Sample', 'Fitzwilliam', 'O\u2019Sample', 'Sample-Smith', ''];
const CLUBS = ['Puggles', 'Cubbies', 'Sparks', 'T&T', 'Trek', 'Journey', ''];

/** `count` weeks of the same weekday from a date, as YYYY-MM-DD. */
function nights(from, count) {
  const [y, m, d] = from.split('-').map(Number);
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(y, m - 1, d + 7 * i)).toISOString().slice(0, 10));
}
const WEDNESDAYS = nights('2026-09-02', 3 * 53);

/** The first two nights fewer weeks apart than the set has pictures that show the same one, or ''. */
function repeatIn(set, key, dates) {
  const seen = dates.map((night) => ({ night, day: Date.parse(night) / 86400000, id: art.pickPicture(set, { key, night }).id }));
  for (let i = 0; i < seen.length; i++) {
    for (let j = i + 1; j < seen.length && seen[j].day - seen[i].day < set.length * 7; j++) if (seen[i].id === seen[j].id) return `${seen[i].night} and ${seen[j].night}`;
  }
  return '';
}

function pictureRule() {
  console.log('pictures: no child gets the same one twice within a round');
  const clubSets = ['puggles', 'cubbies', 'sparks', 'tnt', 'trek', 'journey'];
  for (const name of clubSets) check(`${name} has at least ten pictures`, art.sets[name].length >= 10, String(art.sets[name].length));
  for (const name of art.SET_NAMES) {
    check(`${name}: every picture has a name of its own`, new Set(art.sets[name].map((p) => p.id)).size === art.sets[name].length);
  }

  // Every set, and every set as a child with an allergy sees it (no food).
  const whole = art.SET_NAMES.map((name) => [name, art.sets[name]]);
  const noFood = [...clubSets, 'plain', 'birthday', 'christmas']
    .map((name) => [`${name} without food`, art.sets[name].filter((p) => !art.FOOD.has(p.id))]);
  let children = 0;
  for (const [name, set] of [...whole, ...noFood]) {
    check(`${name}: there is something to choose from`, set.length >= 2, String(set.length));
    let bad = '';
    for (const first of FIRST) for (const last of LAST) {
      const club = CLUBS[children++ % CLUBS.length], key = `${first} ${last} ${club}`.toLowerCase();
      if (!bad) bad = repeatIn(set, key, WEDNESDAYS);
      // Weeks are counted on the calendar: one the child or the club missed changes nothing.
      if (!bad) bad = repeatIn(set, key, WEDNESDAYS.filter((_, i) => i % 3 !== 1).slice(0, 40)) && 'with weeks missed';
    }
    check(`${name}: no picture comes back before the whole set has been seen`, !bad, bad);
  }
  check('that was many made-up children', children > 700, String(children));

  // The tag's own choice of set, through a whole club year with its Christmas nights.
  const seasonOf = (night) => /-12-/.test(night);   // Christmas nights are all of December
  let twice = '';
  for (const clubKey of ['puggle', 'cubbie', 'spark', 't&t', 'trek', 'journey', null]) {
    for (const allergy of [false, true]) {
      const ids = WEDNESDAYS.map((night) => art.pickPicture(art.setFor({ clubKey, christmas: seasonOf(night), allergy }), { key: `ivy sample ${clubKey}`, night }).id);
      ids.forEach((id, i) => { if (i && id === ids[i - 1]) twice = `${clubKey} ${WEDNESDAYS[i]}`; });
    }
  }
  check('no two weeks running are the same, in and out of Christmas', !twice, twice);

  const firstWeek = new Set(FIRST.flatMap((f) => LAST.map((l) => art.pickPicture(art.sets.sparks, { key: `${f} ${l} sparks`, night: '2027-01-06' }).id)));
  check('children in one club do not all have the same picture', firstWeek.size >= 6, String(firstWeek.size));
  check('the same child and night give the same picture (a reprint)', new Set([1, 2, 3].map(() => art.pickPicture(art.sets.trek, { key: 'ivy sample trek', night: '2027-03-10' }).id)).size === 1);
  check('any day of one club week gives the same picture', new Set(['2027-03-08', '2027-03-10', '2027-03-14'].map((night) => art.pickPicture(art.sets.trek, { key: 'a', night }).id)).size === 1);
  for (const who of [undefined, {}, { key: 'ivy' }, { night: '2027-01-06' }, { key: 'ivy', night: 'soon' }]) {
    check(`no child or no night is the first picture (${JSON.stringify(who)})`, art.pickPicture(art.sets.sparks, who) === art.sets.sparks[0]);
  }
  check('an empty set is no picture', art.pickPicture([], { key: 'a', night: '2027-01-06' }) === null);
  check('a birthday set and a Christmas set are used', art.setFor({ clubKey: 'spark', birthday: true }) === art.sets.birthday && art.setFor({ clubKey: 'spark', christmas: true }) === art.sets.christmas);
}

// ── 2 to 4. The tag ──────────────────────────────────────────────────────────

const TAG = {
  firstName: 'Bartholomew', lastName: 'Fitzwilliam', clubName: 'Sparks',
  pictureKey: 'bartholomew fitzwilliam sparks', pictureNight: '2027-01-06', footerText: 'KVBC Awana Wednesdays 6:15 to 8:00pm',
};
const NAMES = /Bartholomew|Fitzwilliam|\u0393\u03b9\u03ce\u03c1\u03b3\u03bf\u03c2/i;

/** The old look came out, whole, with one reason in the log and no name. */
async function fallsBack(what, input) {
  const { out, lines } = await logged(() => generateLabel(input));
  const { out: classic } = await logged(() => generateClassicLabel(input));
  check(`${what}: the old look prints`, out.buffer.equals(classic.buffer) && !out.buffer203);
  check(`${what}: with no second picture beside it`, !fs.existsSync(dotsPath(out.pngPath)));
  check(`${what}: the log says why, with no name in it`, lines.some((l) => /could not be drawn \(.+\)/.test(l)) && !NAMES.test(lines.join()), lines.join(' | '));
  for (const r of [out, classic]) dropLabelFiles(r.pngPath);
}

const CLUB_TAGS = [['Puggles', 'puggles'], ['Cubbies', 'cubbies'], ['Sparks', 'sparks'], ['T&T', 'tnt'], ['Trek', 'trek'], ['Journey', 'journey'], ['Rocketeers', 'plain'], ['', 'plain']];

async function theTag() {
  console.log('the tag: both sizes, the same bytes every time, and its files');
  const a = await generateLabel(TAG), b = await generateLabel(TAG);
  check('1200x600 and 812x406', size(a.buffer) === '1200x600' && size(a.buffer203) === '812x406', `${size(a.buffer)} ${size(a.buffer203)}`);
  check('the same input is the same bytes', a.buffer.equals(b.buffer) && a.buffer203.equals(b.buffer203));
  check('both pictures are on disk, the second as <name>.203.png', dotsPath(a.pngPath) === a.pngPath.replace(/\.png$/, '.203.png')
    && fs.readFileSync(a.pngPath).equals(a.buffer) && fs.readFileSync(dotsPath(a.pngPath)).equals(a.buffer203));
  check('the sweep knows both names', [a.pngPath, dotsPath(a.pngPath), 'awana-1700000000000-0a1b2c3d.203.png', 'awana-dropoff-1700000000000-0a1b2c3d.png']
    .every((p) => ORPHAN_TEMP_RE.test(path.basename(p))));
  check('the sweep leaves other files alone', !['clubbers.csv', 'awana-lobby.png', 'awana-tune-notes.203.png'].some((n) => ORPHAN_TEMP_RE.test(n)));
  for (const r of [a, b]) dropLabelFiles(r.pngPath);
  dropLabelFiles(null);
  await wait(400);
  check('dropLabelFiles deletes both', [a, b].every((r) => !fs.existsSync(r.pngPath) && !fs.existsSync(dotsPath(r.pngPath))));

  for (const [clubName, set] of CLUB_TAGS) {
    const input = { ...TAG, clubName, pictureKey: `ivy sample ${clubName}` };
    const { picture } = await story.drawStory(input);
    check(`${clubName || 'no club'}: a picture from the ${set} set`, art.sets[set].some((p) => p.id === picture), picture);
  }
  const another = await story.drawStory({ ...TAG, pictureNight: '2027-01-13' });
  check('next week it is another picture', another.picture !== a.picture, another.picture);
  const xmas = await story.drawStory({ ...TAG, season: 'christmas' }), cake = await story.drawStory({ ...TAG, isBirthday: true, birthdayAge: 7 });
  check('a Christmas night and a birthday have pictures of their own', art.sets.christmas.some((p) => p.id === xmas.picture) && art.sets.birthday.some((p) => p.id === cake.picture));

  console.log('the tag: every safety sign');
  const plain = (await story.drawStory(TAG)).buffer;
  const seen = new Set();
  for (const token of [...ALLERGY_TOKENS, 'SOMETHING NEW']) {
    let out = null;
    try { out = await story.drawStory({ ...TAG, allergyTokens: [token] }); } catch (e) { check(`${token} draws`, false, e.message); continue; }
    seen.add(out.buffer.toString('base64'));
    check(`${token}: a sign is on the tag`, !out.buffer.equals(plain));
    check(`${token}: no picture of food beside it`, !art.FOOD.has(out.picture), out.picture);
  }
  check('every allergy has its own sign or word', seen.size === ALLERGY_TOKENS.length, `${seen.size} of ${ALLERGY_TOKENS.length}`);
  // The parent's own words never reach a tag, whatever a caller passes: a word off our list is "Allergy".
  const [generic, theirs] = await Promise.all(['ALLERGY', 'MOM HAS CUSTODY'].map((t) => story.drawStory({ ...TAG, allergyTokens: [t] })));
  check('a word that is not on our list prints as "Allergy"', generic.buffer.equals(theirs.buffer));
  const many = ['NUTS', 'DAIRY', 'GLUTEN', 'EGG', 'DYE', 'SHELLFISH', 'SESAME', 'LATEX', 'BEES'];
  for (const clubName of ['Puggles', 'T&T', 'Journey', '']) {
    for (let n = 1; n <= many.length; n++) {
      let error = '';
      try { await story.drawStory({ ...TAG, clubName, allergyTokens: many.slice(0, n), noPhoto: true }); } catch (e) { error = e.message; }
      check(`${clubName || 'no club'}: ${n} allergies and the camera all fit, clear of the name`, !error, error);
    }
  }

  for (const n of [12, 18, 24]) {
    let error = '';
    try { await story.drawStory({ ...TAG, allergyTokens: ALLERGY_TOKENS.slice(0, n), noPhoto: true }); } catch (e) { error = e.message; }
    check(`${n} allergies and the camera still fit on the new tag`, !error, error);
  }

  // Owner 2026-12-22: "a variety of club images so that things don't get boring". Before the layout
  // gave a picture its worth, one plain tag in thirty came out with none at all.
  console.log('the tag: every plain one has a picture');
  const bare = [];
  for (const [i, firstName] of ['Emma', 'Liam', 'Olivia', 'Noah', 'Charlotte', 'Benjamin', 'Jackson', 'Isaiah', 'Mia', 'Abigail', 'Theodore', 'Lucy'].entries()) {
    for (const [n, [clubName]] of CLUB_TAGS.entries()) {
      const week = (i + n * 5) % 12;
      const lastName = ['Bouchard', 'Smith', 'Fitzwilliam', 'Lee', 'Thibodeau'][(i + week) % 5];
      const { picture } = await story.drawStory({ firstName, lastName, clubName, pictureKey: `${firstName} ${lastName} ${clubName}`.toLowerCase(), pictureNight: WEDNESDAYS[20 + week] });
      if (!picture) bare.push(`${firstName} ${lastName} ${clubName}`);
    }
  }
  check('no plain tag with a common name is left without its picture', !bare.length, bare.join('; '));

  // A print station is on all evening. A new canvas for each tag, read back with getImageData, held
  // on to about 9 MB a tag until Node got round to it: 1.8 GB after 200 (2026-12-22).
  console.log('the tag: a hundred of them take no more memory than ten');
  const inUse = () => Math.round(process.memoryUsage().rss / 1048576);
  const many100 = async (count) => { for (let i = 0; i < count; i++) await story.drawStory({ ...TAG, firstName: FIRST[i % 5], clubName: CLUBS[i % 6], pictureNight: WEDNESDAYS[i % 50], pictureKey: `child ${i}` }); };
  await many100(40);                                       // every club's mark and most pictures are loaded
  const early = inUse();
  await many100(100);
  check('memory stays level over 100 tags', inUse() - early < 150, `${early} MB, then ${inUse()} MB`);

  // The old look prints whenever the new one cannot, so it owes a child the same signs: each
  // allergy without an emoji of its own is the warning sign with its word (2026-12-22: the row ran
  // off the label's left edge at eight, and no sign said what it was for).
  console.log('the old look: every safety sign too');
  const classic = async (more) => { const r = await generateClassicLabel({ ...TAG, ...more }); dropLabelFiles(r.pngPath); return r.buffer; };
  for (const clubName of ['Sparks', 'Rookies', '']) {
    for (const n of [1, 3, 8, 12, 20, ALLERGY_TOKENS.length]) {
      const some = ALLERGY_TOKENS.slice(-n), full = await classic({ clubName, allergyTokens: some, noPhoto: true });
      const lost = [];
      for (const t of new Set([some[0], some[1] || some[0], some[n >> 1], some[n - 1]])) if ((await classic({ clubName, allergyTokens: some.filter((o) => o !== t), noPhoto: true })).equals(full)) lost.push(t);
      if ((await classic({ clubName, allergyTokens: some })).equals(full)) lost.push('the camera');
      check(`${clubName || 'no club'}: with ${n} allergies every sign is on the old label`, !lost.length, lost.join());
    }
  }

  console.log('the tag: whatever goes wrong, a label prints');
  const chosen = await logged(() => generateLabel({ ...TAG, look: 'classic' }));
  const old = await generateClassicLabel(TAG);
  check('look: classic is the old look, and nothing to log', chosen.out.buffer.equals(old.buffer) && !chosen.out.buffer203 && !chosen.lines.length);
  const free = await logged(() => generateLabel({ customText: 'VOLUNTEER' })), freeOld = await generateClassicLabel({ customText: 'VOLUNTEER' });
  check('a free-text label is as it was', free.out.buffer.equals(freeOld.buffer) && !free.lines.length);
  for (const r of [chosen.out, old, free.out, freeOld]) dropLabelFiles(r.pngPath);
  const [odd, clean] = [await generateLabel({ ...TAG, firstName: 'Bar\u0000tholomew', lastName: 'Fitz\u001bwilliam', extras: { goToLine: 'Gym\u0000' } }), await generateLabel({ ...TAG, extras: { goToLine: 'Gym' } })];
  check('a control character in a name is dropped, and nothing else changes', odd.buffer.equals(clean.buffer) && !!odd.buffer203);
  const [oddOld, cleanOld] = [await generateLabel({ ...TAG, look: 'classic', firstName: 'Bar\u0000tholomew' }), await generateLabel({ ...TAG, look: 'classic' })];
  check('in the old look too', oddOld.buffer.equals(cleanOld.buffer));
  for (const r of [odd, clean, oddOld, cleanOld]) dropLabelFiles(r.pngPath);
  let refused = false;
  try { await generateLabel('Bartholomew', 'Fitzwilliam'); } catch (e) { refused = e instanceof TypeError; }
  check('a call with loose arguments is still refused', refused);

  await fallsBack('letters our fonts do not have', { ...TAG, firstName: '\u0393\u03b9\u03ce\u03c1\u03b3\u03bf\u03c2' });
  await fallsBack('a blank name', { firstName: ' ', lastName: ' ', clubName: '' });
  await fallsBack('a name too long to read', { ...TAG, firstName: 'Bartholomew'.repeat(20) });
  const draw = story.drawStory;
  story.drawStory = async () => { throw new TypeError('Bartholomew Fitzwilliam broke it'); };
  await fallsBack('an error nobody expected', TAG);
  story.drawStory = draw;

  const real = art.sets.sparks.map((p) => p.draw);
  art.sets.sparks.forEach((p) => { p.draw = () => { throw new Error('Bartholomew'); }; });
  const broken = await logged(() => generateLabel(TAG));
  art.sets.sparks.forEach((p, i) => { p.draw = real[i]; });
  check('a broken picture is left out, and the new tag still prints', !!broken.out.buffer203 && !broken.out.picture && broken.lines.length === 1 && !NAMES.test(broken.lines.join()), broken.lines.join(' | '));
  dropLabelFiles(broken.out.pngPath);

  const kit = (name, change) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `awana-story-${name}-`));
    fs.cpSync(brand.DEFAULT_BRAND_DIR, dir, { recursive: true });
    change(dir);
    return dir;
  };
  const kits = {
    'no fonts': kit('fonts', (d) => fs.rmSync(path.join(d, 'fonts'), { recursive: true })),
    'no club marks': kit('marks', (d) => fs.rmSync(path.join(d, 'logos'), { recursive: true })),
    'a club mark that draws nothing': kit('blank', (d) => {
      for (const f of fs.readdirSync(path.join(d, 'logos'))) if (/^sparks/.test(f)) fs.writeFileSync(path.join(d, 'logos', f), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>');
    }),
  };
  for (const [what, dir] of Object.entries(kits)) {
    await logged(() => brand.loadBrandKit(dir));
    await fallsBack(what, TAG);
  }
  await logged(() => brand.loadBrandKit(brand.DEFAULT_BRAND_DIR));
  const back = await generateLabel(TAG);
  check('the kit is back: the new tag again, the same bytes as before', back.buffer.equals(a.buffer));
  dropLabelFiles(back.pngPath);
}

// ── 5. The printing code ─────────────────────────────────────────────────────

function theCallers() {
  console.log('the printing code');
  const dir = path.join(PS, 'server');
  const src = Object.fromEntries(fs.readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]));
  let tags = 0;
  for (const [file, text] of Object.entries(src)) {
    if (file === 'label-render.js') continue;
    for (const m of text.matchAll(/generateLabel\(\{([\s\S]*?)\n?\s*\}\);/g)) {
      tags++;
      check(`${file}: a person's tag asks label-look.js for its look and picture`, /lookFor\(/.test(m[1]) || /customText|look: 'classic'/.test(m[1]), m[1].trim().slice(0, 80));
    }
    if (/\$labelRender\.generateLabel\(/.test(text)) check(`${file}: a label's files are deleted with dropLabelFiles`, /dropLabelFiles\(/.test(text));
    check(`${file}: no label picture is deleted on its own`, !/unlink\((?:\w+\.)?(?:pngPath|connectPngPath|png|leaderPng|dropPath|barfPath)\b/.test(text) || file === 'images.js');
  }
  check('every label the server draws was looked at', tags >= 9, String(tags));
  const uses = Object.keys(src).filter((f) => /pictureKey/.test(src[f]));
  check('the picture key is made for one drawing, and nothing else touches it', uses.sort().join() === 'label-look.js,label-render.js,label-story.js', uses.join());
  check('the renderer reads neither the settings nor the clock', !/\$config|Date\.now|new Date\(\)/.test(src['label-story.js']));
  // A label that failed is printed from its row in the history, and must be the same label.
  const failedRows = Object.entries(src).flatMap(([file, text]) => [...text.matchAll(/addHistoryEntry\(\{([\s\S]*?)\}\)/g)].filter((m) => /success: false/.test(m[1]) && !/isAward/.test(m[1])).map((m) => [file, m[1]]));   // an award slip is never reprinted
  check('every row for a print that failed says whether it was a Christmas night', failedRows.length >= 6 && failedRows.every(([, row]) => /christmas:/.test(row)),
    failedRows.filter(([, row]) => !/christmas:/.test(row)).map(([file]) => file).join() || String(failedRows.length));
  check('a reprint gets the first tag\u2019s night and its Christmas picture', /lookFor\(entry\.firstName, entry\.lastName, entry\.clubName, entry\.timestamp\), season/.test(src['reprint.js']));
}

(async () => {
  pictureRule();
  await theTag();
  theCallers();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
