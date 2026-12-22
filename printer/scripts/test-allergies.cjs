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
  // Since 2026-12-22 a plain "no nuts" is a parent asking us to keep them away, so it prints.
  ['no nuts but dairy is fine', ['NUTS', 'DAIRY']],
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
  ['Allergic to mustard seed oil and bryonia', ['MUSTARD', 'ALLERGY']],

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

  // ── the whole list prints, however it is written (each of these lost one on 2026-12-22) ──
  ['Allergies: peanuts; shrimp', ['NUTS', 'SHELLFISH']],
  ['Allergies: peanuts; bees; latex', ['NUTS', 'BEES', 'LATEX']],
  ['Allergies: peanuts\nshrimp', ['NUTS', 'SHELLFISH']],
  ['Allergies:\n- peanuts\n- bees\n- kiwi', ['NUTS', 'KIWI', 'BEES']],
  ['Allergies: Peanut. Shrimp.', ['NUTS', 'SHELLFISH']],
  ['Allergies: 1. Shrimp 2. Bees', ['SHELLFISH', 'BEES']],
  ['Allergic to eggs, also shrimp', ['EGG', 'SHELLFISH']],
  ['Allergic to eggs. Bees too', ['EGG', 'BEES']],
  ['Allergic to eggs - also bees', ['EGG', 'BEES']],
  ['Allergies: milk, severe shrimp', ['DAIRY', 'SHELLFISH']],
  ['Allergies: milk, mild strawberry', ['DAIRY', 'STRAWBERRY']],
  ['Allergies: eggs, possibly bees', ['EGG', 'BEES']],
  ['Allergies: dogs, cats, minor grass', ['GRASS', 'CATS', 'DOGS']],
  ['Allergies: milk, not eggs, shrimp', ['DAIRY', 'SHELLFISH']],
  ['Peanut allergy, also fish', ['NUTS', 'FISH']],
  ['Nut allergy. Also fish.', ['NUTS', 'FISH']],
  ['Severe peanut allergy!! Has epi. Also bees', ['NUTS', 'BEES']],
  ['Kiwi, strawberry allergy', ['STRAWBERRY', 'KIWI']],
  ['fish, shrimp allergy', ['FISH', 'SHELLFISH']],
  ['Kiwi, banana, bee allergy', ['KIWI', 'BANANA', 'BEES']],
  ['Cats, dogs, dust - allergic', ['DUST', 'CATS', 'DOGS']],
  ['Dogs, cats (allergic)', ['CATS', 'DOGS']],
  ['Fish. Anaphylaxis!', ['FISH']],
  ['Allergies: Food - shrimp; Drug - ibuprofen; Env - dust', ['SHELLFISH', 'DUST', 'IBUPROFEN']],
  ['Food allergies: strawberry, corn. Meds: ibuprofen', ['STRAWBERRY', 'CORN', 'IBUPROFEN']],
  ['Allergies: peanuts, carries an EpiPen, shrimp', ['NUTS', 'SHELLFISH']],
  // ...and stops where the note turns to something else.
  ['Allergic to peanuts. Loves dogs.', ['NUTS']],
  ['Allergies: eggs. Testkid loves the dog', ['EGG']],
  ['Allergies: peanuts, has a cat, takes Zyrtec', ['NUTS']],
  ['Asthma, peanut allergy', ['NUTS']],
  ['Allergies: none\nMedications: ibuprofen', []],

  // ── "none, except ..." ──
  ['No known allergies, except bees', ['BEES']],
  ['No allergies, but bees', ['BEES']],
  ['Allergies: none, except shrimp', ['SHELLFISH']],
  ['Allergies: none except shrimp', ['SHELLFISH']],
  ['Allergies: None, but bee stings swell', ['BEES']],
  ['Doesn\u2019t have allergies besides bees', ['BEES']],
  ['Is not allergic to bees but is to wasps', ['WASP']],
  ['Not a peanut allergy but a bee allergy', ['BEES']],
  ['No allergies except mango', ['ALLERGY']],
  ['No allergies but has a dog', []],
  ['No drug allergies. Allergic to bees', ['BEES']],
  ['No medication allergies. Food: strawberries, kiwi', ['STRAWBERRY', 'KIWI']],

  // ── the heading alone, then the list ──
  ['Allergies:\n\nShrimp\nBees', ['SHELLFISH', 'BEES']],
  ['ALLERGIES\nShrimp\nBees', ['SHELLFISH', 'BEES']],
  ['Allergies? Yes. Bees.', ['BEES']],
  ['Allergies: Y (bees)', ['BEES']],
  ['Allergies:\n\nNone', []],
  ['Allergies:\r\nShrimp\r\n\r\nBees', ['SHELLFISH', 'BEES']],

  // ── hay fever never hides the other one ──
  ['Hay fever. Anaphylactic to mango', ['SEASONAL', 'ALLERGY']],
  ['Seasonal allergies. Also allergic to mango', ['SEASONAL', 'ALLERGY']],
  ['Allergic to cefdinir, seasonal allergies', ['SEASONAL', 'ALLERGY']],
  ['Allergies: seasonal, mango', ['SEASONAL', 'ALLERGY']],
  ['Has seasonal allergies and carries an EpiPen', ['SEASONAL', 'ALLERGY']],

  // ── one we know beside one we do not ──
  ['Allergic to peanuts and mango', ['NUTS', 'ALLERGY']],
  ['Allergies: milk/mango', ['DAIRY', 'ALLERGY']],
  ['Allergy: Amoxicillin and Cefdinir', ['AMOXICILLIN', 'ALLERGY']],
  ['Mango and peanut allergy', ['NUTS', 'ALLERGY']],
  ['Allergies: milk. Mango.', ['DAIRY', 'ALLERGY']],
  ['Allergic to peanuts and gets hives', ['NUTS']],
  ['Allergic to bees (no EpiPen needed)', ['BEES']],

  // ── "no nuts" is a request ──
  ['No nuts', ['NUTS']],
  ['NO NUTS!', ['NUTS']],
  ['No peanuts', ['NUTS']],
  ['No red dye', ['DYE']],
  ['No red 40', ['DYE']],
  ['no gluten', ['GLUTEN']],
  ['No shellfish', ['SHELLFISH']],
  ['No strawberries', ['STRAWBERRY']],
  ['No eggs, no milk', ['DAIRY', 'EGG']],
  ['Diet: no strawberries', ['STRAWBERRY']],
  ['Not able to eat eggs', ['EGG']],
  ['Not allowed to have milk', ['DAIRY']],
  ['Without gluten', ['GLUTEN']],
  // ...but these say there is nothing to keep away.
  ['No nut allergy', []],
  ['No problem with milk', []],
  ['No longer allergic to milk', []],
  ['no known nut allergies', []],
  ['No pets at home', []],
  ['No restrictions', []],

  // ── said in other words, or misspelled ──
  ['Strawberries give him hives', ['STRAWBERRY']],
  ['Reacts badly to strawberries', ['STRAWBERRY']],
  ['bad reaction from fire ants', ['BITES']],
  ['Shrimp makes her throat swell', ['SHELLFISH']],
  ['Gets a rash from sunscreen', ['SUNSCREEN']],
  ['Do not give strawberries', ['STRAWBERRY']],
  ['Unable to eat fish', ['FISH']],
  ['Keep away from bees', ['BEES']],
  ['Allegic to bees', ['BEES']],
  ['allegies: bees', ['BEES']],
  ['Algeric to bees', ['BEES']],
  ['Alleric to bees', ['BEES']],
  ['allgeric to bees', ['BEES']],
  ['anaphalactic to fish', ['FISH']],
  ['Has an epi in her bag', ['ALLERGY']],
  ['EpiPen for bees', ['BEES']],
  ['Avoid Red No. 40', ['DYE']],
  ['Allergic to shell-fish', ['SHELLFISH']],
  ['shell-fish allergy', ['SHELLFISH']],
  ['Shelfish allergy', ['SHELLFISH']],
  ['peanut-butter allergy', ['NUTS']],
  ['Al\u00e9rgico a nueces', ['ALLERGY']],
  ['He is allergic to cats. Sometimes gets stung', ['BEES', 'CATS']],

  // ── a note that is nothing but the thing ──
  ['Bees', ['BEES']],
  ['Shrimp, strawberries', ['SHELLFISH', 'STRAWBERRY']],
  ['Peanuts, shrimp', ['NUTS', 'SHELLFISH']],

  // ── and nothing here is an allergy ──
  ['Wears glasses, sits near the front', []],
  ['Rides with the Samples. Bus 40.', []],
  ['Scared of dogs', []],
  ['New puppy at home', []],
  ['Allegedly tall, good at algebra', []],
  ['Speech delay', []],
  ['Itchy sweater, sore throat last week', []],
  ['Rash cream in his bag', []],
  ['Born in Algeria', []],
  ['No food allergies. Loves pizza', []],
  ['No sugar please', []],
  ['EpiPen: no', []],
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

// ── The Allergies column of a list typed by hand ──
// Its heading has already said "allergy", so a cell that is one bare word counts.
for (const [cell, want] of [
  ['Shrimp', ['SHELLFISH']], ['Bees', ['BEES']], ['Fish (severe)', ['FISH']], ['Mango', ['ALLERGY']], ['Peanuts, mango', ['NUTS', 'ALLERGY']],
  ['Shrimp\n\nBees', ['SHELLFISH', 'BEES']], ['Nut allergy', ['NUTS']], ['Yes', ['ALLERGY']],
  ['None', []], ['no', []], ['N/A', []], ['nothing', []], ['No known allergies', []], ['-', []], ['', []], [undefined, []],
]) {
  const got = A.allergiesFor({ Allergies: cell, Notes: '' });
  check('the Allergies column: ' + JSON.stringify(cell) + ' \u2192 ' + JSON.stringify(want), same(got, want), 'got ' + JSON.stringify(got));
}
check('the column and the notes are both read', same(A.allergiesFor({ Allergies: 'Shrimp', Notes: 'allergic to bees' }), ['SHELLFISH', 'BEES'])
  && same(A.allergiesFor({ Allergies: 'none', Notes: 'allergic to bees' }), ['BEES']));
check('a word in the notes alone is still only a word', same(A.allergiesFor({ Notes: 'likes shrimp' }), []));
check('no roster row, no signs', same(A.allergiesFor(null), []) && same(A.allergiesFor({}), []));
{
  // Every place that prints or counts asks the same way.
  const fs = require('fs'), dir = path.join(__dirname, '..', 'print-server', 'server');
  const direct = fs.readdirSync(dir).filter((f) => f.endsWith('.js') && !/^(?:allergies|eligibility)\.js$/.test(f))
    .filter((f) => /parseAllergies\(|\.Allergies\b/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
  check('nobody reads the columns on their own', direct.length === 0, direct.join(', '));
}

// ── A strange note must not hold up the line ──
for (const [what, note] of [['spaces', 'no' + ' '.repeat(50000) + 'x'], ['dashes', 'allergies' + '-'.repeat(50000) + 'x'], ['words', 'allergic to '.repeat(8000)], ['letters', 'no ' + 'a'.repeat(100000)]]) {
  const start = Date.now(); A.parseAllergies(note);
  check(`50,000 ${what} are read at once`, Date.now() - start < 1000, `${Date.now() - start} ms`);
}
check('a note too long to read whole says so', A.parseAllergies('likes trains. '.repeat(1000) + 'allergic to milk').includes('ALLERGY'));

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
