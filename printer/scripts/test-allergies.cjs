#!/usr/bin/env node
// The allergy reader (print-server/server/allergies.js): free Notes text in,
// warning-sign tokens out.
//
// A tag is a safety artifact worn in public, so the table below is about two
// things only:
//   - a real allergy must always flag (a missed one is a safety incident), in
//     the five old codes and in the wider vocabulary, with common misspellings;
//   - nothing else may flag, and NOTHING the parent wrote may ever come out:
//     the Notes field can hold private things, so only fixed tokens leave.
// Names in the notes are made up. Pure text in, text out; it needs no printer.
//
// Run: node scripts/test-allergies.cjs

'use strict';

require('./print-safety.cjs');   // FIRST: no test ever prints on a real printer (owner 2026-12-11)
const path = require('path');
const A = require(path.join(__dirname, '..', 'print-server', 'server', 'allergies.js'));

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) passed++;
  else { failed++; console.error(`  \u2717 ${name}${detail ? ' \u2014 ' + detail : ''}`); }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// [note, expected tokens in printing order]
const TABLE = [
  // ── nothing to flag ──
  ['', []],
  ['   ', []],
  ['no allergies', []],
  ['No known allergies', []],
  ['no known food allergies', []],
  ['NKDA', []],
  ['NKA', []],
  ['none', []],
  ['None.', []],
  ['N/A', []],
  ['n/a', []],
  ['Allergies: none', []],
  ['Allergies: None known', []],
  ['Allergies? No', []],
  ['Allergy - nil', []],
  ['Has no allergies', []],
  ['doesn\u2019t have any allergies', []],
  ['not allergic to anything', []],
  ['Not allergic to peanuts', []],
  ['denies nut allergy', []],
  ['Allergies:\nNone', []],
  ['loves coloring and crafts', []],
  ['loves eggnog at Christmas', []],
  ['loves fishing with grandpa', []],
  ['has a dog named Biscuit', []],
  ['has a dog and a cat', []],
  ['likes strawberries', []],
  ['loves shrimp tacos', []],
  ['eats cheese pizza every week', []],
  ['likes corn on the cob', []],
  ['plays on the grass at recess', []],
  ['Mom brings snacks. Dad runs the van.', []],
  ['new this year, shy at first', []],
  ['grandmother picks up on Wednesdays', []],
  ['sensitive to loud noises', []],
  ['avoids loud places', []],
  ['likes bees, wants to be a beekeeper', []],
  ['Allergic to nothing', []],
  ['Peter loves donuts and doughnuts', []],
  ['butternut squash is a favorite', []],
  ['nutmeg cookies are a favorite', []],
  ['likes coconut cake', []],
  ['no homework please', []],

  // ── the old five, exactly as before ──
  ['peanut allergy', ['NUTS']],
  ['Peanut allergy, dairy intolerance, gluten sensitivity, egg allergy too', ['NUTS', 'DAIRY', 'GLUTEN', 'EGG']],
  ['tree nut allergy', ['NUTS']],
  ['allergic to nuts', ['NUTS']],
  ['nuts', ['NUTS']],
  ['allergic to milk, not eggs', ['DAIRY']],
  ['dairy-free', ['DAIRY']],
  ['lactose intolerant', ['DAIRY']],
  ['gluten allergy', ['GLUTEN']],
  ['wheat allergy', ['GLUTEN']],
  ['egg allergy', ['EGG']],
  ['red 40 sensitivity', ['DYE']],
  ['food colouring intolerance', ['DYE']],
  ['artificial coloring', ['DYE']],
  ['sensitive to dyes', ['DYE']],
  ['possible peanut allergy, unconfirmed by parent', ['NUTS']],
  ['no known allergies except peanuts', ['NUTS']],
  ['no allergies but severe peanut reaction', ['NUTS']],
  ['none other than dairy', ['DAIRY']],
  ['not allergic to nuts but is allergic to eggs', ['EGG']],
  ['no nuts but dairy is fine', ['DAIRY']],
  ['outgrew his peanut allergy', ['NUTS']],
  ['egg roll', ['EGG']],   // flags: a false alarm costs a sign, a miss costs a child

  // ── more nuts ──
  ['cashew allergy', ['NUTS']],
  ['allergic to almonds', ['NUTS']],
  ['walnuts and pecans make her sick', ['NUTS']],
  ['pistachio allergy', ['NUTS']],
  ['hazelnut allergy, Nutella too', ['NUTS']],
  ['macadamia', ['NUTS']],
  ['brazil nut allergy', ['NUTS']],
  ['allergic to penuts', ['NUTS']],
  ['alergic to peanuts', ['NUTS']],
  ['peanut butter allergy', ['NUTS']],
  ['almond milk only', ['NUTS', 'DAIRY']],

  // ── more dairy, gluten, dye ──
  ['allergic to cheese', ['DAIRY']],
  ['whey allergy', ['DAIRY']],
  ['casein allergy', ['DAIRY']],
  ['allergic to yogurt', ['DAIRY']],
  ['cannot have butter', ['DAIRY']],
  ['diary-free', ['DAIRY']],
  ['celiac', ['GLUTEN']],
  ['coeliac disease', ['GLUTEN']],
  ['allergic to red dye', ['DYE']],
  ['yellow 5 allergy', ['DYE']],
  ['allergic to blue 1', ['DYE']],
  ['food coloring allergy', ['DYE']],

  // ── the wider vocabulary ──
  ['shellfish allergy', ['SHELLFISH']],
  ['allergic to shellfish', ['SHELLFISH']],
  ['allergic to shrimp', ['SHELLFISH']],
  ['crab allergy', ['SHELLFISH']],
  ['lobster allergy', ['SHELLFISH']],
  ['fish allergy', ['FISH']],
  ['allergic to salmon', ['FISH']],
  ['allergic to fish and shellfish', ['FISH', 'SHELLFISH']],
  ['soy allergy', ['SOY']],
  ['soy-free', ['SOY']],
  ['sesame', ['SESAME']],
  ['sesame seed allergy', ['SESAME']],
  ['allergic to coconut', ['COCONUT']],
  ['strawberry allergy', ['STRAWBERRY']],
  ['allergic to strawberries', ['STRAWBERRY']],
  ['kiwi allergy', ['KIWI']],
  ['allergic to bananas', ['BANANA']],
  ['citrus allergy', ['CITRUS']],
  ['allergic to oranges', ['CITRUS']],
  ['tomato allergy', ['TOMATO']],
  ['corn allergy', ['CORN']],
  ['chocolate allergy', ['CHOCOLATE']],
  ['allergic to mustard', ['MUSTARD']],
  ['pork allergy', ['PORK']],
  ['beef allergy', ['BEEF']],
  ['bee stings', ['BEES']],
  ['allergic to bee stings', ['BEES']],
  ['allergic to bees', ['BEES']],
  ['bee sting allergy, carries EpiPen', ['BEES']],
  ['wasp allergy', ['WASP']],
  ['allergic to hornets', ['WASP']],
  ['allergic to insect bites', ['BITES']],
  ['allergic to mosquito bites', ['BITES']],
  ['latex allergy', ['LATEX']],
  ['latex', ['LATEX']],
  ['pollen allergy', ['POLLEN']],
  ['grass allergy', ['GRASS']],
  ['dust allergy', ['DUST']],
  ['allergic to dust mites', ['DUST']],
  ['mold allergy', ['MOLD']],
  ['allergic to cats', ['CATS']],
  ['cat allergy', ['CATS']],
  ['dog allergy', ['DOGS']],
  ['allergic to dogs', ['DOGS']],
  ['horse allergy', ['HORSES']],
  ['allergic to pet dander', ['PETS']],
  ['penicillin allergy', ['PENICILLIN']],
  ['penicillin', ['PENICILLIN']],
  ['amoxicillin', ['AMOXICILLIN']],
  ['sulfa drugs', ['SULFA']],
  ['allergic to antibiotics', ['ANTIBIOTICS']],
  ['ibuprofen allergy', ['IBUPROFEN']],
  ['allergic to aspirin', ['ASPIRIN']],
  ['allergic to bandages', ['ADHESIVE']],
  ['adhesive allergy', ['ADHESIVE']],
  ['sunscreen allergy', ['SUNSCREEN']],
  ['allergic to blueberries', ['BERRIES']],
  ['allergic to peaches', ['PEACH']],
  ['nickel allergy', ['NICKEL']],
  ['perfume allergy', ['PERFUME']],
  ['seasonal allergies', ['SEASONAL']],
  ['hay fever', ['SEASONAL']],
  ['Seasonal allergies, no food allergies', ['SEASONAL']],

  // ── cues in other words ──
  ['no peanuts please', ['NUTS']],
  ['no dogs please', ['DOGS']],
  ['please no dairy', ['DAIRY']],
  ['cannot eat shellfish', ['SHELLFISH']],
  ['avoid pork', ['PORK']],
  ['reaction to strawberries', ['STRAWBERRY']],
  ['intolerant to corn', ['CORN']],
  ['sensitive to citrus', ['CITRUS']],
  ['can\u2019t have chocolate', ['CHOCOLATE']],
  ['anaphylaxis to kiwi', ['KIWI']],
  ['allergic to dogs and has a hamster', ['DOGS']],
  ['allergic to peanuts, loves his dog', ['NUTS']],
  ['peanut allergy and has a dog named Rex', ['NUTS']],
  ['Allergies: peanuts, kiwi, bee stings', ['NUTS', 'KIWI', 'BEES']],
  ['Allergies:\npeanuts\nkiwi', ['NUTS', 'KIWI']],
  ['Allergies: strawberries, dogs', ['STRAWBERRY', 'DOGS']],
  ['allergic to peanuts, shellfish, sesame', ['NUTS', 'SHELLFISH', 'SESAME']],
  ['no known allergies except for strawberries', ['STRAWBERRY']],
  ['no allergies except dogs', ['DOGS']],
  ['EpiPen at the office, peanut allergy', ['NUTS']],

  // ── an allergy, but not one this reader knows: the bare sign ──
  ['allergic to xylitol', ['ALLERGY']],
  ['Has allergies', ['ALLERGY']],
  ['severe allergy, see Mom', ['ALLERGY']],
  ['carries an EpiPen', ['ALLERGY']],
  ['epinephrine auto-injector in backpack', ['ALLERGY']],
  ['Auvi-Q in her bag', ['ALLERGY']],
  ['anaphylaxis', ['ALLERGY']],
  ['allergys', ['ALLERGY']],
  ['allergic to something in the school lunch', ['ALLERGY']],
  ['Allergies: yes', ['ALLERGY']],
  ['Allergies:', ['ALLERGY']],
  ['Allergies: peanuts, xylitol', ['NUTS', 'ALLERGY']],
  ['allergic to lupine', ['ALLERGY']],
  ['intolerance, doctor says avoid it', ['ALLERGY']],
  ['Not sure if allergic', ['ALLERGY']],
  ['Allergic to mustard seed oil and bryonia', ['MUSTARD']],

  // ── a few notes the way a parent really writes them ──
  ['Ivy is shy at first. Allergic to tree nuts and sesame. EpiPen in the front office.', ['NUTS', 'SESAME']],
  ['Testkid has asthma, a dog allergy, and likes Legos', ['DOGS']],
  ['Bartholomew: no allergies, loves trains, mom is Sarah', []],
  ['seasonal allergies in spring; also allergic to penicillin', ['PENICILLIN', 'SEASONAL']],
  ['Peanut/tree nut, shellfish; carries Epi', ['NUTS', 'SHELLFISH']],
  ['Eggs, dairy & gluten free diet', ['DAIRY', 'GLUTEN', 'EGG']],
  ['Dye free please, allergic to red 40', ['DYE']],
  ['takes ibuprofen for headaches', []],
  ['Cousin of the Sample twins; allergy to bee stings and wasp stings', ['BEES', 'WASP']],
];

for (const [note, want] of TABLE) {
  const got = A.parseAllergies(note);
  check(JSON.stringify(note) + ' \u2192 ' + JSON.stringify(want), same(got, want), 'got ' + JSON.stringify(got));
}
check('the table has at least 120 notes', TABLE.length >= 120, String(TABLE.length));

// ── What may leave this reader ──
const vocabulary = new Set(A.ALLERGY_TOKENS);
{
  const PRIVATE = [
    'Custody: father may not pick up. Allergic to xylitol.',
    'Mom Jessica Sample says allergic to Zorbulon dust? see Dr. Nguyen at 555-0100',
    'diagnosed with a rare condition (Fabry); allergy to glargine',
    'allergic to Mr. Fitzwilliam\u2019s cooking',
  ];
  for (const note of PRIVATE) {
    const got = A.parseAllergies(note);
    check('only fixed tokens leave: ' + JSON.stringify(note), got.every(t => vocabulary.has(t)) && got.length > 0, JSON.stringify(got));
    const text = got.join(' ') + ' ' + got.map(A.allergyWord).join(' ');
    check('none of the note\u2019s own words leave: ' + JSON.stringify(note),
      !/custody|jessica|nguyen|fabry|glargine|zorbulon|fitzwilliam|555/i.test(text), text);
  }
}
check('every token has a short word to print', A.ALLERGY_TOKENS.every(t => /^[A-Z][A-Za-z ]{1,14}$/.test(A.ALLERGY_WORD[t])),
  A.ALLERGY_TOKENS.filter(t => !/^[A-Z][A-Za-z ]{1,14}$/.test(A.ALLERGY_WORD[t])).join(','));
check('the five old tokens come first, in their old order', same(A.ALLERGY_TOKENS.slice(0, 5), ['NUTS', 'DAIRY', 'GLUTEN', 'EGG', 'DYE']));
check('ALLERGY is last', A.ALLERGY_TOKENS[A.ALLERGY_TOKENS.length - 1] === 'ALLERGY');
check('an unknown token is still worded "Allergy"', A.allergyWord('SOMETHING') === 'Allergy' && A.allergyWord(null) === 'Allergy');
check('isAllergyToken knows the real ones only', A.isAllergyToken('NUTS') && A.isAllergyToken('ALLERGY') && !A.isAllergyToken('peanut') && !A.isAllergyToken('toString'));
check('non-string input never throws', same(A.parseAllergies(null), []) && same(A.parseAllergies(undefined), []) && same(A.parseAllergies(42), []) && same(A.parseAllergies({}), []));
check('the same note always gives the same answer', same(A.parseAllergies('peanut, kiwi allergy'), A.parseAllergies('peanut, kiwi allergy')));
{
  const many = A.parseAllergies('allergic to peanuts, milk, gluten, eggs, dye, shellfish, fish, soy, sesame, kiwi, bees, latex, penicillin');
  check('nothing is dropped when there are many', many.length === 13, JSON.stringify(many));
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
