#!/usr/bin/env node
// The allergy reader (print-server/server/allergies.js): free Notes text in,
// warning-sign tokens out.
//
// A tag is a safety artifact worn in public, so this file is about two things:
//   - a real allergy must always flag (a missed one is a safety incident);
//   - nothing the parent wrote may ever come out: the Notes field can hold
//     private things, so only fixed tokens leave.
// The notes themselves are in allergy-notes.cjs. All of them, and all names here,
// are made up. Pure text in, text out; it needs no printer.
//
// Run: node scripts/test-allergies.cjs

'use strict';

require('./print-safety.cjs');   // FIRST: no test ever prints on a real printer (owner 2026-12-11)
const fs = require('fs');
const path = require('path');
const NOTES = require('./allergy-notes.cjs');
const SERVER = path.join(__dirname, '..', 'print-server', 'server');
const A = require(path.join(SERVER, 'allergies.js'));

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) passed++;
  else { failed++; console.error(`  \u2717 ${name}${detail ? ' \u2014 ' + detail : ''}`); }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// == The table ==
for (const [note, want] of NOTES) {
  const got = A.parseAllergies(note).join(' ');
  check(JSON.stringify(note) + ' \u2192 ' + (want || 'nothing'), got === want, 'got ' + (got || 'nothing'));
}
check('the whole table was read', NOTES.length >= 1500, String(NOTES.length));
check('no note stands in the table twice', new Set(NOTES.map(r => r[0])).size === NOTES.length);

// == Who says it never takes a sign away ==
// Every note of the table that prints something, again with a grown-up or a child named
// before it. (Not "but ..." or "except ...", which need the words before them.)
for (const start of ['Mom: ', 'Grandma - ', 'Per mom, ', 'Dad says ', 'Foster mom: ', 'Guardian: ', 'Ella: ']) {
  const lost = NOTES.filter(([note, want]) => want && !/^[^a-z]*(?:and|but|except)\b/i.test(note) && !/^(?:dad|mom) says/i.test(note)
    && note !== 'Hazel Walnut'      // "Mom: Hazel Walnut" is her name
    && !want.split(' ').every(t => A.parseAllergies(start + note).includes(t))).map(([note]) => start + note);
  check(JSON.stringify(start) + ' before a note loses no sign', !lost.length, lost.length + ': ' + JSON.stringify(lost.slice(0, 5)));
}

// == Every sign in every kind of sentence (X is the allergen) ==
const EACH = {
  peanuts: 'NUTS', milk: 'DAIRY', cheese: 'DAIRY', wheat: 'GLUTEN', eggs: 'EGG', 'red 40': 'DYE', fish: 'FISH', shrimp: 'SHELLFISH',
  soy: 'SOY', sesame: 'SESAME', coconut: 'COCONUT', strawberries: 'STRAWBERRY', blueberries: 'BERRIES', kiwi: 'KIWI', bananas: 'BANANA',
  peaches: 'PEACH', oranges: 'CITRUS', tomatoes: 'TOMATO', corn: 'CORN', chocolate: 'CHOCOLATE', mustard: 'MUSTARD', pork: 'PORK', beef: 'BEEF',
  bees: 'BEES', wasps: 'WASP', 'mosquito bites': 'BITES', latex: 'LATEX', pollen: 'POLLEN', grass: 'GRASS', dust: 'DUST', mold: 'MOLD',
  cats: 'CATS', dogs: 'DOGS', horses: 'HORSES', 'pet dander': 'PETS', 'band-aids': 'ADHESIVE', sunscreen: 'SUNSCREEN', nickel: 'NICKEL',
  perfume: 'PERFUME', penicillin: 'PENICILLIN', amoxicillin: 'AMOXICILLIN', sulfa: 'SULFA', antibiotics: 'ANTIBIOTICS', ibuprofen: 'IBUPROFEN',
  aspirin: 'ASPIRIN', mango: 'ALLERGY', cefdinir: 'ALLERGY',
};
const WARNS = ['X', 'Allergic to X', 'He is allergic to X and gets hives', 'Severe X allergy, EpiPen', 'Allergies: none except X',
  'No food allergies, just X', 'no allergies but X', 'X - severe', 'avoid X', 'No X', 'Do not give X', "can't be around X", 'X gives him hives',
  'Gets a rash from X', 'Reacts to X', 'X intolerance', 'sensitive to X', 'might be allergic to X', 'Loves trains, allergic to X',
  'Grandma picks up. X allergy.', 'Has a hamster and is allergic to X', 'Seasonal allergies and X', 'EpiPen for X', 'Loves X but is allergic',
  'loves X, but it makes him itch', 'Mom says he is allergic to X', '1) X 2) garlic', 'Dad is allergic to tofu, she is allergic to X',
  'Allergies\n- X', 'Allergic to garlic/X', 'not allergic to garlic but allergic to X',
  'Allergic to X can have tofu no problem', 'allergic to garlic and X which is hard to avoid', 'not allergic to garlic allergic to X', 'X makes him itch not an allergy',
  'Allergic to X and also something else', 'allergic to something else besides X',
  // The net (allergy-net.js): a food is named and the rest is not plainly quiet
  'loves X, doctor says no', 'loves X, had a scary night after', 'never again: X', 'X did a number on him', 'X and he do not mix', 'X is off the menu now, sadly',
  'he wants X, tell him no', 'X sends him to the bathroom', 'X was a disaster', 'Mom says X is ok, it is not', 'milk is fine, never X',
  // ...and a thought run on with nothing between
  'Mom is allergic to X and so is Theo shy at first', 'Dad has a X allergy and so does Ella call mom', 'loves pizza needs X free has an inhaler', 'X nearly killed him last year loves camp',
  'X ok at home but not from school loves camp', 'crazy about X but gets hives'];
const SILENT = ['crazy about X', 'Mom is allergic to X, Dad is not', 'no X allergy anymore', 'No X allergy', 'not allergic to X', 'Not allergic to garlic or X', 'no garlic, X or tofu allergies', 'Loves X', 'loves trains and X',
  'Mom is allergic to X', 'His brother is allergic to X, he is fine', 'Dad: X. Child: none', 'hates X', 'X is fine', "X doesn't bother him",
  'never had a problem with X', 'no issues with X',
  'His cousin who sits with him is allergic to X', 'Their dog is allergic to X', 'We avoid X because of his brother'];
for (const [thing, token] of Object.entries(EACH)) {
  for (const s of WARNS) { const n = s.replace('X', thing); check(n + ' \u2192 ' + token, A.parseAllergies(n).includes(token), 'got ' + A.parseAllergies(n)); }
  for (const s of SILENT) { const n = s.replace('X', thing); check(n + ' \u2192 nothing', A.parseAllergies(n).length === 0, 'got ' + A.parseAllergies(n)); }
  { const n = 'Allergic to ' + thing + ' and also something else'; check(n + ' \u2192 ALLERGY too', A.parseAllergies(n).includes('ALLERGY'), 'got ' + A.parseAllergies(n)); }
  check('column: ' + thing, same(A.parseAllergyColumn(thing), [token]), 'got ' + A.parseAllergyColumn(thing));
}

// == The Allergies column of a list typed by hand ==
// Its heading has already said "allergy", so a cell that is one bare word counts.
const COLUMN = [
  ['', ''], ['   ', ''], ['-', ''], ['none', ''], ['None.', ''], ['No', ''], ['N', ''], ['n/a', ''], ['NA', ''], ['NKDA', ''], ['None known', ''],
  ['no allergies', ''], ['No known allergies.', ''], ['not allergic to eggs', ''], ['none - loves dogs', ''],
  ['Shrimp', 'SHELLFISH'], ['Bee', 'BEES'], ['Fish', 'FISH'], ['Strawberries', 'STRAWBERRY'], ['No nuts', 'NUTS'], ['Dogs (has one at home)', 'DOGS'],
  ['kiwano', 'ALLERGY'], ['Peanuts; kiwano', 'NUTS ALLERGY'], ['peanuts and kiwano', 'NUTS ALLERGY'], ['eggs\nkiwano', 'EGG ALLERGY'],
  ['yes', 'ALLERGY'], ['unknown', 'ALLERGY'], ['?', 'ALLERGY'], ['see mom', 'ALLERGY'], ['EpiPen', 'ALLERGY'],
  ['none except bees', 'BEES'], ['shellfish, call mom', 'SHELLFISH'], ['penut, dariy', 'NUTS DAIRY'],
  ['Bees', 'BEES'], ['Fish (severe)', 'FISH'], ['Mango', 'ALLERGY'], ['Peanuts, mango', 'NUTS ALLERGY'], ['Shrimp\n\nBees', 'SHELLFISH BEES'],
  ['Nut allergy', 'NUTS'], ['nothing', ''], ['No known allergies', ''], [undefined, ''],
];
for (const [cell, want] of COLUMN) {
  for (const got of [A.parseAllergyColumn(cell).join(' '), A.allergiesFor({ Allergies: cell, Notes: '' }).join(' ')]) {
    check('the Allergies column: ' + JSON.stringify(cell) + ' \u2192 ' + (want || 'nothing'), got === want, 'got ' + (got || 'nothing'));
  }
}
check('the column and the notes are both read', same(A.allergiesFor({ Allergies: 'Shrimp', Notes: 'allergic to bees' }), ['SHELLFISH', 'BEES'])
  && same(A.allergiesFor({ Allergies: 'none', Notes: 'allergic to bees' }), ['BEES']));
check('a word in the notes alone is still only a word', same(A.allergiesFor({ Notes: 'likes shrimp' }), []));
check('no roster row, no signs', same(A.allergiesFor(null), []) && same(A.allergiesFor(undefined), []) && same(A.allergiesFor({}), []));
{
  // Every place that prints or counts asks the same way.
  const direct = fs.readdirSync(SERVER).filter((f) => f.endsWith('.js') && !/^(?:allergies|eligibility)\.js$/.test(f))
    .filter((f) => /parseAllerg(?:ies|yColumn)\(|\.Allergies\b/.test(fs.readFileSync(path.join(SERVER, f), 'utf8')));
  check('nobody reads the columns on their own', direct.length === 0, direct.join(', '));
}

// == What may leave this reader ==
const vocabulary = new Set(A.ALLERGY_TOKENS);
for (const note of [
  'Custody: father may not pick up. Allergic to xylitol.',
  'Mom Jessica Sample says allergic to Zorbulon dust? see Dr. Nguyen at 555-0100',
  'diagnosed with a rare condition (Fabry); allergy to glargine',
  'allergic to Mr. Fitzwilliam\u2019s cooking',
]) for (const read of [A.parseAllergies, A.parseAllergyColumn]) {
  const got = read(note);
  check('only fixed tokens leave: ' + JSON.stringify(note), got.every(t => vocabulary.has(t)) && got.length > 0, JSON.stringify(got));
  const text = got.join(' ') + ' ' + got.map(A.allergyWord).join(' ');
  check('none of the note\u2019s own words leave: ' + JSON.stringify(note), !/custody|jessica|nguyen|fabry|glargine|zorbulon|fitzwilliam|555/i.test(text), text);
}
{
  // The net never copies: what it returns comes from the vocabulary's own tokens.
  const net = fs.readFileSync(path.join(SERVER, 'allergy-net.js'), 'utf8');
  check('the net logs nothing and needs nothing', !/console\.|require\(/.test(net));
}
check('every token has a short word to print', A.ALLERGY_TOKENS.every(t => /^[A-Z][A-Za-z ]{1,14}$/.test(A.ALLERGY_WORD[t])));
check('the tokens and their order are the ones the tags know', same([...A.ALLERGY_TOKENS], ('NUTS DAIRY GLUTEN EGG DYE FISH SHELLFISH SOY SESAME COCONUT ' +
  'STRAWBERRY BERRIES KIWI BANANA PEACH CITRUS TOMATO CORN CHOCOLATE MUSTARD PORK BEEF BEES WASP BITES LATEX POLLEN GRASS DUST MOLD CATS DOGS HORSES PETS ' +
  'ADHESIVE SUNSCREEN NICKEL PERFUME PENICILLIN AMOXICILLIN SULFA ANTIBIOTICS IBUPROFEN ASPIRIN SEASONAL ALLERGY').split(' ')));
check('an unknown token is still worded "Allergy"', ['SOMETHING', 'MOM HAS CUSTODY', 'constructor', null, 7].every(t => A.allergyWord(t) === 'Allergy'));
check('isAllergyToken knows the real ones only', A.isAllergyToken('NUTS') && A.isAllergyToken('ALLERGY') && !A.isAllergyToken('peanut') && !A.isAllergyToken('toString'));

// == It never throws, never logs, and answers the same way twice ==
for (const odd of [null, undefined, false, 42, {}, [], Object.create(null), Symbol('x'), { toString() { throw new Error('no'); } }]) {
  let got = null;
  try { got = A.parseAllergies(odd); } catch (e) { /* got stays null */ }
  check('odd input never throws', same(got, []), String(typeof odd));
  try { got = A.parseAllergyColumn(odd); } catch (e) { got = null; }
  check('odd column input never throws', Array.isArray(got), String(typeof odd));
}
{
  // Scrambled notes from a fixed seed, so a failure can be found again.
  let seed = 7;
  const next = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const bits = NOTES.map(r => r[0]).join(' ').split(/(\s|[,.;:()])/).concat(['\ud83e', '\u0000', '\n', '((', '--', '\u00e9', '$&', '\\']);
  const logs = [];
  const kept = { log: console.log, error: console.error };
  console.log = console.error = (...a) => logs.push(a);
  let bad = '';
  for (let i = 0; i < 3000 && !bad; i++) {
    const note = Array.from({ length: next(30) }, () => bits[next(bits.length)]).join('');
    try {
      const a = A.parseAllergies(note), b = A.parseAllergies(note);
      if (!same(a, b) || !a.every(t => vocabulary.has(t)) || new Set(a).size !== a.length) bad = note;
      A.parseAllergyColumn(note);
    } catch (e) { bad = note + ' ' + e.message; }
  }
  Object.assign(console, kept);
  check('3,000 scrambled notes: only tokens, no throw, same answer twice', !bad, JSON.stringify(bad));
  check('nothing is ever logged', logs.length === 0);
}
{
  const many = A.parseAllergies('allergic to peanuts, milk, gluten, eggs, dye, shellfish, fish, soy, sesame, kiwi, bees, latex, penicillin');
  check('nothing is dropped when there are many', many.length === 13, JSON.stringify(many));
}

// == Long notes: read in a moment, and a cut note always says ALLERGY ==
check('a note cut short adds ALLERGY', same(A.parseAllergies('Peanut allergy. ' + 'He likes trains a lot. '.repeat(400) + 'Allergic to shrimp.'), ['NUTS', 'ALLERGY']));
check('a run of dashes is not a long note', same(A.parseAllergies('Allergies ' + '-'.repeat(50000) + ' peanuts'), ['NUTS']));
check('new lines are kept when spaces are squeezed', same(A.parseAllergies('Mom allergic to cats   \n\n\n   Allergic to dogs'), ['DOGS']));
const LONG = { 'dashes': 'allergies' + '-'.repeat(1e5), 'spaces': 'no' + ' '.repeat(1e5), 'lines': '\n '.repeat(5e4), 'commas': 'a,'.repeat(5e4), 'one word': 'a'.repeat(1e5),
  'misspellings': 'alergyc '.repeat(12500), 'words': 'allergic to nuts and he is ok '.repeat(3400), 'no': 'no '.repeat(33000), 'mom': 'mom '.repeat(25000), 'brackets': '('.repeat(1e5),
  'no problem': 'allergic to nuts no problem '.repeat(4000), 'cousins': 'his cousin who sits '.repeat(5000), 'can have': 'eggs can have milk '.repeat(5000),
  'this is': 'this is eli '.repeat(8000), 'swelling': 'swell after '.repeat(8000), 'ruled out': 'ruled out '.repeat(10000), 'ages': 'ava (age 5) '.repeat(8000), 'or': 'no eggs or milk '.repeat(6000),
  'a few other': 'peanuts and a few other '.repeat(4000), 'something else': 'peanuts, something else, '.repeat(4000),
  'pets at home': 'allergic to cats we have a dog '.repeat(3300),
  'liked foods': 'loves milk, '.repeat(8000), 'dog or': 'dog or '.repeat(14000), 'his mom nuts': 'his mom nuts, '.repeat(7000), 'both': 'both '.repeat(20000),
  'brother: nuts': 'brother: nuts, '.repeat(6600), 'nuts and': 'nuts and '.repeat(11000),
  'so is': 'mom is allergic to nuts and so is ella '.repeat(2500), 'face got': 'face got '.repeat(11000), 'gives her': 'gives her a '.repeat(8000) + 'rash', 'ella nuts': 'ella nuts '.repeat(10000) };
for (const [name, note] of Object.entries(LONG)) {
  // It takes a few milliseconds; a second is for a slow CI machine.
  const start = Date.now(); A.parseAllergies(note); const ms = Date.now() - start;
  check('100,000 characters of ' + name + ' do not hold up the line', ms < 1000, ms + ' ms');
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
